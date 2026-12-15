import { Body, Controller, Get, HttpCode, Param, Post, Query, Header } from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { BusinessException } from '../../../common/business.exception';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { MoneyOut } from '../../../common/decorators/money-out.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { parseAdminListFilters } from '../../../common/admin-list-filters';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { PickupService } from './pickup.service';
import { StripeService } from '../stripe.service';
import { MANUAL_RETURN_PREFIX, SPEI_RESOLVED_OUTSIDE_STRIPE, SPEI_RESOLVED_VERIFIED_ZERO, SpeiService } from './spei.service';

export class ResolveReturnDto {
  /** Cómo se devolvió fuera de Stripe (obligatoria: queda en la bitácora). */
  @IsString() @MinLength(3) @MaxLength(500) note!: string;
  @IsOptional() @IsString() @MaxLength(100) reference?: string;
  /**
   * Cierra aunque el Customer AÚN tenga saldo en Stripe: el dinero se devolvió fuera de Stripe (banco). Ese saldo queda marcado y el barrido
   * NUNCA lo vuelve a devolver solo. Sin este indicador, un saldo ≠ 0 ⇒ `409 SPEI_BALANCE_NOT_ZERO`.
   */
  @IsOptional() @IsBoolean() returnedOutsideStripe?: boolean;
}

/**
 * §SPEI B.3/B.4 — superficie del panel: «SPEI: activo / pendiente en Stripe / apagado», el último sondeo, la cuarentena y las cifras de
 * finanzas por método de pago. Solo `super_admin`. El interruptor `spei_mode` vive en `PUT /admin/settings` (no se duplica aquí).
 */
@Controller('admin/spei')
@Roles(Role.super_admin)
export class AdminSpeiController {
  constructor(
    private readonly spei: SpeiService,
    private readonly pickup: PickupService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly stripe: StripeService,
  ) {}

  @Get('status')
  @Header('Cache-Control', 'no-store')
  async status() {
    const [panel, returns, quarantine, pickup, excess] = await Promise.all([this.spei.panelState(), this.spei.returnsSummary(), this.spei.quarantined(), this.pickup.dailySummary(), this.spei.excessSummary()]);
    return {
      state: panel.state,
      mode: panel.mode,
      lastProbe: panel.lastProbe,
      ttlHours: await this.spei.ttlHours(),
      returns,
      // §SPEI-NADA-SALE-SOLO: «Saldos a favor SPEI abiertos: N · MX$X · el más viejo D días» (informe diario).
      excess,
      quarantine: quarantine.map((r) => ({ id: r.id, amountCents: r.amountCents, reason: r.reason, orderId: r.orderId, createdAt: r.createdAt.toISOString() })),
      // Informe diario (LAK A.4): por recoger y el más antiguo; a 30 días sin recoger ⇒ `pickupOverdue`.
      pickup: { toPickUp: pickup.toPickUp, oldestSettledAt: pickup.oldestSettledAt?.toISOString() ?? null, pickupOverdue: pickup.overdue },
    };
  }

  /** Finanzas por método de pago (centavos): tarjeta y SPEI por separado; SPEI cobrado / pendiente / parcial / devuelto / cuarentena; comisión tal cual la dio Stripe. */
  @Get('finance')
  @Header('Cache-Control', 'no-store')
  async finance(@Query('from') from?: string, @Query('to') to?: string) {
    const f = parseAdminListFilters({ page: '1', pageSize: '1', from, to });
    const created = f.dateRange ? { createdAt: f.dateRange } : {};
    const [card, speiPaid, speiPending, partial, returns] = await Promise.all([
      this.prisma.order.aggregate({ where: { paymentMethod: 'card', status: 'settled', ...created }, _sum: { totalCents: true, stripeFeeCents: true }, _count: { _all: true } }),
      this.prisma.order.aggregate({ where: { paymentMethod: 'spei', status: 'settled', ...created }, _sum: { totalCents: true, stripeFeeCents: true }, _count: { _all: true } }),
      this.prisma.order.aggregate({ where: { paymentMethod: 'spei', status: 'pending', ...created }, _sum: { totalCents: true }, _count: { _all: true } }),
      this.prisma.order.aggregate({ where: { paymentMethod: 'spei', status: 'pending', speiReceivedCents: { gt: 0 }, ...created }, _sum: { speiReceivedCents: true }, _count: { _all: true } }),
      this.spei.returnsSummary(),
    ]);
    return {
      card: { orders: card._count._all, collectedCents: card._sum.totalCents ?? 0, stripeFeeCents: card._sum.stripeFeeCents ?? 0 },
      spei: {
        collected: { orders: speiPaid._count._all, cents: speiPaid._sum.totalCents ?? 0 },
        // La comisión sale de `balance_transaction` (NO se asume tarifa): `null` ⇒ aún no leída; 0 ⇒ Stripe dijo 0.
        stripeFeeCents: speiPaid._sum.stripeFeeCents ?? null,
        pending: { orders: speiPending._count._all, cents: speiPending._sum.totalCents ?? 0 },
        partial: { orders: partial._count._all, receivedCents: partial._sum.speiReceivedCents ?? 0 },
        returned: returns.returned,
        returning: returns.pending,
        quarantine: returns.quarantine,
      },
    };
  }

  /**
   * Cierra una devolución en cuarentena (SPEI-S1). Antes de cerrar LEE el saldo del Customer en Stripe y lo guarda en la auditoría:
   * saldo 0 ⇒ cierra; saldo ≠ 0 ⇒ `409 SPEI_BALANCE_NOT_ZERO` (el dinero sigue en Stripe: otra devolución automática lo pagaría dos veces);
   * sin lectura del saldo (también con `returnedOutsideStripe:true`) ⇒ `503 PAYMENT_PROVIDER_UNAVAILABLE`, no cierra nada y la fila sigue congelada; excepción: `returnedOutsideStripe:true` cierra y guarda ese saldo como `frozenCents` (fila y auditoría): solo lo que lo EXCEDA después se devuelve solo. Idempotente y auditada.
   */
  @Post('returns/:id/resolve')
  @HttpCode(200)
  @MoneyOut()
  async resolve(@Param('id') id: string, @Body() dto: ResolveReturnDto, @CurrentUser() user: { id: string; role: Role }) {
    const row = await this.prisma.speiBalanceReturn.findUnique({ where: { id } });
    if (!row) throw BusinessException.notFound();
    if (row.status !== 'quarantine') return { id, status: row.status, changed: false };
    const outside = dto.returnedOutsideStripe === true;
    // B-1: la lectura del saldo es OBLIGATORIA también con `returnedOutsideStripe`: sin lectura real no se cierra nada ni se guarda `frozenCents`
    // (guardar 0 haría que el barrido devolviera por Stripe lo que el admin ya pagó por banco). La fila sigue en cuarentena, congelada.
    let balanceCents: number;
    try {
      balanceCents = await this.stripe.getCustomerCashBalanceCents(row.stripeCustomerId);
    } catch {
      throw BusinessException.retriable('PAYMENT_PROVIDER_UNAVAILABLE', 'The Stripe balance could not be read; try again.');
    }
    if (!outside && balanceCents !== 0) {
      throw BusinessException.conflict('SPEI_BALANCE_NOT_ZERO', 'The customer still has a balance in Stripe: refund it from Stripe, or resolve with returnedOutsideStripe=true once it was returned elsewhere.', { balanceCents });
    }
    const won = await this.prisma.speiBalanceReturn.updateMany({ where: { id, status: 'quarantine' }, data: { status: 'returned', reason: outside ? SPEI_RESOLVED_OUTSIDE_STRIPE : SPEI_RESOLVED_VERIFIED_ZERO, ...(outside ? { frozenCents: Math.max(0, balanceCents) } : {}) } });
    if (won.count === 1 && row.stripeTxnId.startsWith(MANUAL_RETURN_PREFIX)) {
      // La devolución humana que se atascó ya está resuelta: su marca se cierra (el saldo por fuera lo cubre el piso `frozenCents` de esta fila) y el dinero NUEVO abre otra.
      await this.prisma.speiExcess.updateMany({ where: { id: row.stripeTxnId.slice(MANUAL_RETURN_PREFIX.length), status: 'open' }, data: { status: 'resolved', note: dto.note, resolvedBy: user.id, resolvedAt: new Date() } });
    }
    if (won.count === 1) {
      await this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'spei.return_resolved',
        entityType: 'SpeiBalanceReturn',
        entityId: id,
        after: { note: dto.note, reference: dto.reference ?? null, amountCents: row.amountCents, stripeBalanceCents: balanceCents, frozenCents: outside ? Math.max(0, balanceCents) : null, returnedOutsideStripe: outside, previousReason: row.reason },
      });
    }
    return { id, status: 'returned', changed: won.count === 1 };
  }
}
