import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { MoneyOut } from '../../common/decorators/money-out.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { BusinessException } from '../../common/business.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { AllowPasswordChangeRequired } from '../../common/decorators/allow-password-change-required.decorator';
import {
  AcceptInviteDto, AdminRespondDto, ChangeSupplierPasswordDto, CreateSupplyOfferDto, CreateSupplyRequestDto, InviteSupplierDto, PatchSupplierDto,
  PatchSupplyRequestDto, PatchSupplySettingsDto, PayDto, PublishSuggestionDto, ReceiveDto, SupplierRespondDto, VerifyDto,
} from './supply.dto';
import { SUPPLY_SETTINGS_ID } from './supply.constants';
import { SupplierAccessService } from './supplier-access.service';
import { SupplyRequestService } from './supply-request.service';
import { SupplyOfferService } from './supply-offer.service';
import { SupplyPurchaseService } from './supply-purchase.service';
import { SupplySuggestService } from './supply-suggest.service';

type S = string | undefined;
const idemKey = (h?: string) => (h && h.trim() ? h.trim().slice(0, 200) : undefined);

/** POST /auth/supplier/accept-invite — público (la invitación es el control de acceso); no hay registro abierto. */
@Controller('auth/supplier')
export class SupplierAuthController {
  constructor(private readonly access: SupplierAccessService) {}

  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Public()
  @Post('accept-invite')
  @HttpCode(200)
  accept(@Body() dto: AcceptInviteDto) {
    return this.access.acceptInvite(dto);
  }
}

/** Todo `/supplier/*`. `supplierId` sale SIEMPRE del token (userId → Supplier), jamás de ruta ni cuerpo. */
@Roles(Role.supplier)
@Controller('supplier')
export class SupplierPortalController {
  constructor(
    private readonly access: SupplierAccessService,
    private readonly requests: SupplyRequestService,
    private readonly offers: SupplyOfferService,
    private readonly purchases: SupplyPurchaseService,
  ) {}

  private sid(userId: string): Promise<string> {
    return this.access.supplierIdOfUser(userId);
  }

  @Get('me') me(@CurrentUser('id') uid: string) { return this.access.me(uid); }

  // Única ruta permitida con `mustChangePassword` (sesión restringida): por eso lleva AllowPasswordChangeRequired.
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @AllowPasswordChangeRequired()
  @Post('me/password')
  @HttpCode(204)
  async password(@CurrentUser('id') uid: string, @Body() dto: ChangeSupplierPasswordDto): Promise<void> {
    await this.access.changePassword(uid, dto);
  }

  @Get('requests') async listRequests(@CurrentUser('id') uid: string, @Query('q') q?: S, @Query('page') page?: S, @Query('pageSize') pageSize?: S) { return this.requests.listForSupplier(await this.sid(uid), { q, page, pageSize }); }
  @Get('requests/:id') async getRequest(@CurrentUser('id') uid: string, @Param('id') id: string) { return this.requests.getForSupplier(await this.sid(uid), id); }

  @Post('requests/:id/offers')
  create(@CurrentUser('id') uid: string, @Param('id') id: string, @Body() dto: CreateSupplyOfferDto, @Headers('idempotency-key') key?: string) {
    return this.offers.create(uid, id, dto, idemKey(key));
  }

  @Get('offers') listOffers(@CurrentUser('id') uid: string, @Query('status') status?: S, @Query('page') page?: S, @Query('pageSize') pageSize?: S) { return this.offers.listForSupplier(uid, { status, page, pageSize }); }
  @Get('offers/:id') getOffer(@CurrentUser('id') uid: string, @Param('id') id: string) { return this.offers.getForSupplier(uid, id); }
  @Post('offers/:id/respond') @HttpCode(200)
  respond(@CurrentUser('id') uid: string, @Param('id') id: string, @Body() dto: SupplierRespondDto) { return this.offers.supplierRespond(uid, id, dto); }

  @Get('purchases') listPurchases(@CurrentUser('id') uid: string, @Query('page') page?: S, @Query('pageSize') pageSize?: S) { return this.purchases.listSupplier(uid, { page, pageSize }); }
  @Get('purchases/:id') getPurchase(@CurrentUser('id') uid: string, @Param('id') id: string) { return this.purchases.getSupplier(uid, id); }
}

const STAFF = [Role.vault_operator, Role.super_admin] as const;

@Controller('admin')
export class AdminSupplyController {
  constructor(
    private readonly access: SupplierAccessService,
    private readonly requests: SupplyRequestService,
    private readonly offers: SupplyOfferService,
    private readonly purchases: SupplyPurchaseService,
    private readonly prisma: PrismaService,
    private readonly suggest: SupplySuggestService,
  ) {}

  // ---- proveedores ----
  @Roles(Role.super_admin) @Post('suppliers/invite')
  async invite(@CurrentUser('id') uid: string, @Body() dto: InviteSupplierDto, @Res({ passthrough: true }) res: Response) {
    const r = await this.access.invite(dto, uid);
    res.status(r.created ? 201 : 200);
    return r.body;
  }
  @Roles(...STAFF) @Get('suppliers') listSuppliers(@Query('q') q?: S, @Query('status') status?: S, @Query('page') page?: S, @Query('pageSize') pageSize?: S) { return this.access.list({ q, status, page, pageSize }); }
  @Roles(Role.super_admin) @Patch('suppliers/:id') patchSupplier(@CurrentUser('id') uid: string, @Param('id') id: string, @Body() dto: PatchSupplierDto) { return this.access.patch(id, dto, uid); }

  // ---- solicitudes ----
  @Roles(...STAFF) @Get('supply-requests/market-check')
  marketCheck(@Query('cardId') cardId?: S, @Query('finish') finish?: S) {
    if (!cardId || !finish) throw BusinessException.badRequest('VALIDATION_ERROR', 'cardId and finish are required');
    return this.requests.marketCheck(cardId, finish);
  }
  @Roles(Role.super_admin) @Post('supply-requests') create(@CurrentUser('id') uid: string, @Body() dto: CreateSupplyRequestDto) { return this.requests.create(dto, uid); }
  @Roles(Role.super_admin) @Patch('supply-requests/:id') patchRequest(@Param('id') id: string, @Body() dto: PatchSupplyRequestDto) { return this.requests.patch(id, dto); }
  @Roles(...STAFF) @Get('supply-requests') listRequests(@Query('q') q?: S, @Query('status') status?: S, @Query('page') page?: S, @Query('pageSize') pageSize?: S) { return this.requests.listAdmin({ q, status, page, pageSize }); }
  @Roles(...STAFF) @Get('supply-requests/:id')
  async getRequest(@Param('id') id: string) {
    const r = await this.requests.getAdmin(id);
    // Las ofertas son de la misma carta/acabado: se reutiliza el precio ya leído (una lectura de evidencia por petición).
    return { ...r, offers: await this.offers.offersOfRequest(id, { ref: r.marketCents, cap: r.capCents, basis: r.priceBasis }) };
  }

  // ---- ofertas ----
  @Roles(...STAFF) @Get('supply-offers') listOffers(@Query('status') status?: S, @Query('requestId') requestId?: S, @Query('supplierId') supplierId?: S, @Query('page') page?: S, @Query('pageSize') pageSize?: S) { return this.offers.listAdmin({ status, requestId, supplierId, page, pageSize }); }
  @Roles(Role.super_admin) @Post('supply-offers/:id/respond') @HttpCode(200)
  respond(@CurrentUser('id') uid: string, @Param('id') id: string, @Body() dto: AdminRespondDto) { return this.offers.adminRespond(id, dto, uid); }

  // ---- acuerdos ----
  @Roles(...STAFF) @Get('supply-purchases') listPurchases(@Query('status') status?: S, @Query('supplierId') supplierId?: S, @Query('page') page?: S, @Query('pageSize') pageSize?: S) { return this.purchases.listAdmin({ status, supplierId, page, pageSize }); }
  @Roles(...STAFF) @Get('supply-purchases/:id') getPurchase(@Param('id') id: string) { return this.purchases.getAdmin(id); }
  @Roles(...STAFF) @Post('supply-purchases/:id/receive') @HttpCode(200)
  receive(@CurrentUser() u: { id: string; role: Role }, @Param('id') id: string, @Body() dto: ReceiveDto, @Headers('idempotency-key') key?: string) { return this.purchases.receive(id, dto, idemKey(key), u.id, u.role); }
  @Roles(...STAFF) @Post('supply-purchases/:id/verify') @HttpCode(200)
  verify(@CurrentUser() u: { id: string; role: Role }, @Param('id') id: string, @Body() dto: VerifyDto, @Headers('idempotency-key') key?: string) { return this.purchases.verify(id, dto, idemKey(key), u.id, u.role); }
  @MoneyOut() @Roles(Role.super_admin) @Post('supply-purchases/:id/pay') @HttpCode(200)
  pay(@CurrentUser('id') uid: string, @Param('id') id: string, @Body() dto: PayDto, @Headers('idempotency-key') key?: string) { return this.purchases.pay(id, dto, idemKey(key), uid); }

  // ---- §PROV-F4: sugeridas (el job `supply-suggest` las genera; publicar/saltar a mano es solo un atajo) ----
  @Roles(...STAFF) @Get('supply-suggestions') listSuggestions(@Query('status') status?: S, @Query('page') page?: S, @Query('pageSize') pageSize?: S) { return this.suggest.list({ status, page, pageSize }); }
  @Roles(Role.super_admin) @Post('supply-suggestions/:id/publish')
  async publishSuggestion(@CurrentUser('id') uid: string, @Param('id') id: string, @Body() dto: PublishSuggestionDto, @Headers('idempotency-key') key?: string) {
    const k = idemKey(key);
    if (!k) throw BusinessException.badRequest('VALIDATION_ERROR', 'Idempotency-Key header is required');
    const { requestId, price } = await this.suggest.publish(id, dto, k, uid);
    return this.requests.getAdmin(requestId, price);
  }
  @Roles(Role.super_admin) @Post('supply-suggestions/:id/skip') @HttpCode(204)
  async skipSuggestion(@Param('id') id: string): Promise<void> { await this.suggest.skip(id); }

  // ---- interruptores. `autoPublish` lo enciende el dueño tras los gates; `autoAccept` sigue APAGADO e INERTE (comprar exige aceptar la oferta). ----
  @Roles(Role.super_admin) @Get('supply-settings')
  async settings() {
    const s = await this.prisma.supplySettings.findUniqueOrThrow({ where: { id: SUPPLY_SETTINGS_ID } });
    return { autoPublish: s.autoPublish, autoAccept: false, defaultPctBps: s.defaultPctBps, openBudgetCents: s.openBudgetCents, ...(await this.suggest.settingsReadout()) };
  }
  @Roles(Role.super_admin) @Patch('supply-settings')
  async patchSettings(@Body() dto: PatchSupplySettingsDto, @Req() req: { body?: Record<string, unknown> }) {
    // El whitelist global recorta en silencio; aquí una clave fuera de lista (p. ej. `weeklyBudgetCents`) es 400 VALIDATION_ERROR (DECISIONES §PROV-F4).
    const extra = Object.keys(req.body ?? {}).filter((k) => !['autoPublish', 'defaultPctBps', 'openBudgetCents'].includes(k));
    if (extra.length) throw BusinessException.badRequest('VALIDATION_ERROR', `unknown field(s): ${extra.join(', ')}`, { fields: extra });
    const { autoPublish, defaultPctBps, openBudgetCents } = dto;
    const s = await this.prisma.supplySettings.update({ where: { id: SUPPLY_SETTINGS_ID }, data: { autoPublish, defaultPctBps, openBudgetCents } });
    return { autoPublish: s.autoPublish, autoAccept: false, defaultPctBps: s.defaultPctBps, openBudgetCents: s.openBudgetCents };
  }
}
