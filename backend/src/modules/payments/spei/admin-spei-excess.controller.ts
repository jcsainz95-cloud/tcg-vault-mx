import { Body, Controller, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { MoneyOut } from '../../../common/decorators/money-out.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { parseEnumFilter } from '../../../common/enum-filter';
import { AuditService } from '../../audit/audit.service';
import { SPEI_EXCESS_REASONS, SPEI_EXCESS_STATUS_FILTERS } from './spei-excess.constants';
import { SpeiService } from './spei.service';

export class ResolveExcessDto {
  /** Cómo se resolvió por fuera (obligatoria: queda en la bitácora). */
  @IsString() @MinLength(3) @MaxLength(500) note!: string;
}

/**
 * §SPEI-NADA-SALE-SOLO (API_CONTRACT_SPEI_EXCEDENTE §3) — «Saldos a favor SPEI». Solo `super_admin`. Ningún código devuelve este dinero solo:
 * `return` es la ÚNICA puerta hacia Stripe (`@MoneyOut`, saldo leído bajo el candado, idempotente por `manual:{id}`).
 */
@Controller('admin/spei-excesses')
@Roles(Role.super_admin)
export class AdminSpeiExcessController {
  constructor(
    private readonly spei: SpeiService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query('status') status?: string, @Query('reason') reason?: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    // C-EQ-1 (clase E, §0-Q): `status` ausente/vacío ⇒ `open`, `all` explícito; `reason` ausente/vacío ⇒ sin filtro; fuera de dominio ⇒ 400 {field, allowed}.
    const parsedStatus = parseEnumFilter('status', status, SPEI_EXCESS_STATUS_FILTERS) ?? 'open';
    const parsedReason = parseEnumFilter('reason', reason, SPEI_EXCESS_REASONS);
    return this.spei.listExcesses({ status: parsedStatus, reason: parsedReason, page: page ? Number(page) || 1 : 1, pageSize: pageSize ? Number(pageSize) || 25 : 25 });
  }

  @Post(':id/return')
  @HttpCode(200)
  @MoneyOut()
  async returnBalance(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    const r = await this.spei.returnExcess(id, user.id);
    if (!r.repeated) {
      await this.audit.log({ actorUserId: user.id, actorRole: user.role, action: 'spei.excess_return', entityType: 'SpeiExcess', entityId: id, after: { returnId: r.returnId, amountCents: r.amountCents, status: r.status } });
    }
    return { id: r.id, returnId: r.returnId, status: r.status, amountCents: r.amountCents };
  }

  @Post(':id/resolve')
  @HttpCode(200)
  @MoneyOut()
  async resolve(@Param('id') id: string, @Body() dto: ResolveExcessDto, @CurrentUser() user: { id: string; role: Role }) {
    const r = await this.spei.resolveExcess(id, user.id, dto.note);
    await this.audit.log({ actorUserId: user.id, actorRole: user.role, action: 'spei.excess_resolved', entityType: 'SpeiExcess', entityId: id, after: { note: dto.note, balanceCentsAtResolve: r.balanceCentsAtResolve } });
    return { id, status: 'resolved', balanceCentsAtResolve: r.balanceCentsAtResolve };
  }
}
