import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import Stripe from 'stripe';
import { BusinessException } from '../../../common/business.exception';
import { PrismaService } from '../../../prisma/prisma.service';
import type { PaymentsService } from '../payments.service';
import { SettingsService } from '../../settings/settings.service';
import { SettingKey } from '../../settings/settings.constants';
import { SpeiCapability, SpeiInstructions, StripeService, speiInstructionsOf } from '../stripe.service';
import { SPEI_CACHE, SpeiCache } from './spei-cache';
import { SpeiMailService } from './spei-mail.service';
import type { SpeiReturnReason } from './spei.templates';

/** Motivo de una marca `SpeiExcess` (mismo vocabulario que `SpeiReturnReason`). */
export type SpeiExcessReason = SpeiReturnReason;
/** `stripeTxnId` de las devoluciones que pulsó un humano («Devolver»): `manual:{excessId}`. */
export const MANUAL_RETURN_PREFIX = 'manual:';

/** Fila de devolución confirmada por Stripe, pendiente de avisar al cliente (el correo sale fuera del candado). */
type SpeiReturnMail = { orderId: string | null; stripeTxnId: string; amountCents: number; reason: string | null };

/**
 * El ÚNICO resultado de la prueba de capacidad (lo escribe SOLO el job `spei-capability-probe`; las peticiones públicas lo LEEN, nunca sondean).
 * Un resultado más viejo que `SPEI_PROBE_MAX_AGE_MS` (el job lleva caído mucho más que 15 min / 6 h) se trata como «sin resultado» ⇒ SPEI no se ofrece.
 */
const LAST_PROBE_TTL_S = 7 * 86_400;
export const SPEI_PROBE_ACTIVE_EVERY_MS = 6 * 3_600_000;
export const SPEI_PROBE_MAX_AGE_MS = 24 * 3_600_000;
/** Recordatorios a 24 h y 6 h de vencer (regla 7). */
export const SPEI_REMINDER_HOURS = [24, 6] as const;
/** Backoff de las devoluciones (min): tras el fallo k espera `[k-1]`; el 6.º fallo ⇒ `quarantine` (regla 9). */
export const SPEI_RETURN_BACKOFF_MIN = [10, 20, 40, 80, 160] as const;
export const SPEI_RETURN_MAX_ATTEMPTS = 6;
/** Una fila `processing` sin cerrar tras este tiempo se reconcilia (SPEI-LOCK-1). */
export const SPEI_PROCESSING_STALE_MS = 2 * 60_000;
/** Anti-abuso (regla 6): máx. pedidos SPEI pendientes por correo/Customer y por IP. */
export const SPEI_MAX_PENDING = 3;
/** Candado consultivo por hash de IP del límite de pendientes (SPEI-S2): sin carrera entre sesiones paralelas de la misma IP. */
export const SPEI_IP_GATE_NAMESPACE = 63_121_103;
/** Candado consultivo GLOBAL del tope de pendientes (I-2); valor ≠ al de los demás candados. */
export const SPEI_GLOBAL_GATE_NAMESPACE = 63_121_211;
/** Marcas de `SpeiBalanceReturn.reason` al resolver a mano: la segunda deja `frozenCents` (saldo leído) y solo lo que lo exceda se devuelve solo. */
export const SPEI_RESOLVED_VERIFIED_ZERO = 'manual_verified_zero';
export const SPEI_RESOLVED_OUTSIDE_STRIPE = 'manual_outside_stripe';
/** Espacio del candado consultivo por Customer de la devolución de saldo (PS-132: constante con nombre, valor ≠ al de los demás candados). */
export const SPEI_RETURN_NAMESPACE = 63_121_047;

/**
 * Secreto del hash de IP del límite anti-abuso: `SPEI_IP_HASH_SECRET` (propio) o, mientras devops no lo define, `JWT_ACCESS_SECRET`.
 * ⛔ Nunca una clave vacía (SPEI-S4): sin secreto ⇒ `null` y SPEI NO se ofrece (`available()` y `prepareSpei` lo comprueban).
 */
export function speiIpSecret(): string | null {
  for (const v of [process.env.SPEI_IP_HASH_SECRET, process.env.JWT_ACCESS_SECRET]) {
    const t = typeof v === 'string' ? v.trim() : '';
    if (t) return t;
  }
  return null;
}

export type SpeiCapabilityState = SpeiCapability & { checkedAt: string };
export type SpeiPanelState = { state: 'active' | 'pending_stripe' | 'off'; mode: 'auto' | 'off'; lastProbe: SpeiCapabilityState | null };

/** El bloque `payment` del checkout y de la lectura del pedido (§B.3). */
export interface SpeiPaymentBlock {
  kind: 'spei';
  clabe: string;
  bankName: string;
  reference: string;
  amountCents: number;
  amountRemainingCents: number;
  expiresAt: string;
  hostedInstructionsUrl?: string;
}

export function speiBlockOf(order: { totalCents: number; paymentExpiresAt: Date | null }, i: SpeiInstructions): SpeiPaymentBlock {
  return {
    kind: 'spei',
    clabe: i.clabe,
    bankName: i.bankName,
    reference: i.reference,
    amountCents: order.totalCents,
    amountRemainingCents: i.amountRemainingCents,
    expiresAt: (order.paymentExpiresAt ?? new Date()).toISOString(),
    ...(i.hostedInstructionsUrl ? { hostedInstructionsUrl: i.hostedInstructionsUrl } : {}),
  };
}

/** SP-30: vencido (`paymentExpiresAt ≤ ahora`) ⇒ sin bloque `payment`, aunque el barrido aún no lo haya cancelado. */
function speiExpired(order: { paymentExpiresAt: Date | null }): boolean {
  return order.paymentExpiresAt !== null && order.paymentExpiresAt.getTime() <= Date.now();
}

/** Movimientos del saldo del Customer que disparan la lectura (entradas y SALIDAS: I-3b, el piso baja antes de que llegue dinero nuevo). Tipos de la doc de Stripe (NO MEDIDO contra la doc en vivo). */
const BALANCE_READ_TYPES = new Set(['funded', 'unapplied_from_payment', 'return_canceled', 'return_initiated', 'refunded_from_payment', 'applied_to_payment', 'funding_reversed', 'adjusted_for_overdraft']);

@Injectable()
export class SpeiService {
  private readonly logger = new Logger(SpeiService.name);
  private publicMemo: { at: number; v: { speiAvailable: boolean; speiTtlHours: number } } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeService,
    private readonly settings: SettingsService,
    private readonly mail: SpeiMailService,
    @Inject(SPEI_CACHE) private readonly cache: SpeiCache,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  // ============================================================ capacidad / interruptor (regla 5)

  async mode(): Promise<'auto' | 'off'> {
    return (await this.settings.get<string>(SettingKey.SPEI_MODE)) === 'off' ? 'off' : 'auto';
  }

  async ttlHours(): Promise<number> {
    return this.settings.getNumber(SettingKey.SPEI_RESERVATION_TTL_HOURS);
  }

  /**
   * ⛔ SOLO LEE el último resultado guardado por el job (Redis): nunca llama a Stripe. Sin resultado, viejo o ilegible ⇒ `null` (SPEI no se ofrece).
   * Corre en la ruta pública (`GET /checkout/shipping-rule`, checkout): una petición pública jamás puede disparar sondeos ni latencia de Stripe.
   */
  async lastProbe(now = new Date()): Promise<SpeiCapabilityState | null> {
    let raw: string | null;
    try {
      raw = await this.cache.get('spei:lastProbe');
    } catch {
      return null;
    }
    if (!raw) return null;
    try {
      const last = JSON.parse(raw) as SpeiCapabilityState;
      const at = new Date(last.checkedAt).getTime();
      if (typeof last.available !== 'boolean' || !Number.isFinite(at) || now.getTime() - at > SPEI_PROBE_MAX_AGE_MS) return null;
      return last;
    } catch {
      return null;
    }
  }

  /** ESCRIBE el resultado: solo lo llama el job (`probe`). Nunca lanza: cualquier error ⇒ `available=false`. */
  private async measureAndStore(): Promise<SpeiCapabilityState> {
    let r: SpeiCapability;
    try {
      r = await this.stripe.speiCapability();
    } catch (e) {
      r = { available: false, source: 'error', detail: e instanceof Error ? e.name : 'error' };
    }
    const state: SpeiCapabilityState = { ...r, checkedAt: new Date().toISOString() };
    await this.cache.set('spei:lastProbe', JSON.stringify(state), LAST_PROBE_TTL_S);
    return state;
  }

  /** ¿Se ofrece SPEI? `spei_mode=auto` Y el último sondeo guardado dice que sí Y hay secreto para el hash de IP (SPEI-S4). Solo lecturas. */
  async available(): Promise<boolean> {
    if ((await this.mode()) !== 'auto') return false;
    if (!speiIpSecret()) return false;
    return (await this.lastProbe())?.available === true;
  }

  /** `speiAvailable` y `speiTtlHours` de la sesión pública (caché de 60 s). */
  async publicInfo(): Promise<{ speiAvailable: boolean; speiTtlHours: number }> {
    if (this.publicMemo && Date.now() - this.publicMemo.at < 60_000) return this.publicMemo.v;
    const v = { speiAvailable: await this.available(), speiTtlHours: await this.ttlHours() };
    this.publicMemo = { at: Date.now(), v };
    return v;
  }

  /** Solo pruebas: olvida la caché de 60 s. */
  resetPublicMemo(): void {
    this.publicMemo = null;
  }

  async panelState(): Promise<SpeiPanelState> {
    const mode = await this.mode();
    const raw = await this.cache.get('spei:lastProbe');
    let lastProbe: SpeiCapabilityState | null = null;
    try {
      lastProbe = raw ? (JSON.parse(raw) as SpeiCapabilityState) : null;
    } catch {
      lastProbe = null;
    }
    if (mode === 'off') return { state: 'off', mode, lastProbe };
    return { state: lastProbe?.available ? 'active' : 'pending_stripe', mode, lastProbe };
  }

  /** Job `spei-capability-probe` (el ÚNICO que sondea): cada 15 min mientras SPEI no esté activo, cada 6 h cuando lo está. Siempre escribe el resultado. */
  async probe(now = new Date()): Promise<SpeiCapabilityState | null> {
    const raw = await this.cache.get('spei:lastProbe');
    if (raw) {
      try {
        const last = JSON.parse(raw) as SpeiCapabilityState;
        if (last.available && now.getTime() - new Date(last.checkedAt).getTime() < SPEI_PROBE_ACTIVE_EVERY_MS) return last;
      } catch {
        /* se vuelve a medir */
      }
    }
    const state = await this.measureAndStore();
    this.publicMemo = null;
    return state;
  }

  // ============================================================ anti-abuso (regla 6)

  /** `409 SPEI_PENDING_LIMIT` se decide con esto: pedidos SPEI `pending` y vigentes del mismo correo/cuenta o de la misma IP. */
  async pendingCount(who: { guestEmail?: string | null; userId?: string | null; ipHash?: string | null }, tx: Pick<Prisma.TransactionClient, 'order'> = this.prisma): Promise<number> {
    const or: Prisma.OrderWhereInput[] = [];
    if (who.guestEmail) or.push({ guestEmail: who.guestEmail });
    if (who.userId) or.push({ userId: who.userId });
    if (who.ipHash) or.push({ speiRequestIpHash: who.ipHash });
    if (or.length === 0) return 0;
    return tx.order.count({ where: { paymentMethod: 'spei', status: 'pending', paymentExpiresAt: { gt: new Date() }, OR: or } });
  }

  /** Tope global de pedidos SPEI pendientes vigentes (`spei_max_pending_global`). */
  async maxPendingGlobal(): Promise<number> {
    return this.settings.getNumber(SettingKey.SPEI_MAX_PENDING_GLOBAL);
  }

  /** Pedidos SPEI `pending` y vigentes, de todos los clientes (para el tope global). */
  async pendingTotal(tx: Pick<Prisma.TransactionClient, 'order'> = this.prisma): Promise<number> {
    return tx.order.count({ where: { paymentMethod: 'spei', status: 'pending', paymentExpiresAt: { gt: new Date() } } });
  }

  // ============================================================ lectura de instrucciones

  /** El bloque `payment` de un pedido SPEI `pending` vigente (instrucciones de Stripe, caché 30 s; `blockForResponse` fija lo que falta). `null` si venció o no se pudo leer. */
  async paymentBlockOf(order: { id: string; status: string; paymentMethod: string; stripePaymentIntentId: string | null; totalCents: number; paymentExpiresAt: Date | null }): Promise<SpeiPaymentBlock | null> {
    if (order.paymentMethod !== 'spei' || order.status !== 'pending' || !order.stripePaymentIntentId) return null;
    if (speiExpired(order)) return null;
    const key = `spei:instr:${order.stripePaymentIntentId}`;
    try {
      const hit = await this.cache.get(key);
      if (hit) return await this.blockForResponse(order.id, JSON.parse(hit) as SpeiPaymentBlock);
      const read = await this.stripe.retrieveSpeiPayment(order.stripePaymentIntentId);
      if (!read.instructions) return null;
      const block = speiBlockOf(order, read.instructions);
      await this.cache.set(key, JSON.stringify(block), 30);
      return await this.blockForResponse(order.id, block);
    } catch (e) {
      this.logger.warn(`spei: no se pudieron leer las instrucciones de ${order.id} (${e instanceof Error ? e.name : 'error'})`);
      return null;
    }
  }

  /**
   * SP-29 / SP-30: TODO bloque `payment` (copia, lectura fresca o `reused`) pasa por aquí al responder. Lo que falta es el MENOR entre lo que dice
   * Stripe y `totalCents − speiReceivedCents` leído del pedido AHORA (la copia sola nunca decide); un pedido vencido no recibe bloque.
   */
  async blockForResponse(orderId: string, block: SpeiPaymentBlock): Promise<SpeiPaymentBlock | null> {
    const row = await this.prisma.order.findUnique({ where: { id: orderId }, select: { totalCents: true, speiReceivedCents: true, paymentExpiresAt: true } });
    if (!row || speiExpired(row)) return null;
    return { ...block, amountRemainingCents: Math.max(0, Math.min(block.amountRemainingCents, row.totalCents - row.speiReceivedCents)) };
  }

  /** Tras crear el pedido: el correo «Transferencia pendiente» (CLABE, banco, referencia, monto exacto, plazo, enlace de Stripe). Best-effort, UNO por pedido. */
  async notifyInstructions(orderId: string, instructions: SpeiInstructions | null): Promise<void> {
    try {
      if (!instructions) return;
      const o = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: { id: true, orderNumber: true, userId: true, guestEmail: true, locale: true, paymentExpiresAt: true, fulfillment: true },
      });
      if (!o) return;
      await this.mail.sendInstructions(o, instructions, o.fulfillment === 'pickup_lak');
    } catch (e) {
      this.logger.error(`spei: correo de instrucciones de ${orderId} falló (${e instanceof Error ? e.name : 'error'})`);
    }
  }

  // ============================================================ webhooks (regla 8 y 9)

  /** `payment_intent.partially_funded`: guarda lo recibido (monótono: un evento viejo no lo baja), 1 correo por monto; no libera ni extiende la reserva. */
  async onPartiallyFunded(pi: Stripe.PaymentIntent): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { stripePaymentIntentId: pi.id },
      select: { id: true, orderNumber: true, userId: true, guestEmail: true, locale: true, paymentExpiresAt: true, status: true, paymentMethod: true, fulfillment: true, totalCents: true },
    });
    if (!order || order.paymentMethod !== 'spei') return;
    let instructions = speiInstructionsOf(pi);
    if (!instructions) instructions = (await this.stripe.retrieveSpeiPayment(pi.id).catch(() => null))?.instructions ?? null;
    if (!instructions) {
      this.logger.warn(`spei: partially_funded de ${order.id} sin instrucciones; la conciliación horaria lo corrige`);
      return;
    }
    const received = Math.min(order.totalCents, Math.max(0, pi.amount - instructions.amountRemainingCents));
    if (received <= 0) return;
    const won = await this.prisma.order.updateMany({
      where: { id: order.id, status: 'pending', speiReceivedCents: { lt: received } },
      data: { speiReceivedCents: received },
    });
    if (won.count !== 1) return;
    await this.mail.sendPartial(order, received, instructions, order.fulfillment === 'pickup_lak');
  }

  /** `customer_cash_balance_transaction.created` — filtra por `type` (cada movimiento del saldo emite el evento). */
  async onCashBalanceTransaction(txn: { id?: string; type?: string; customer?: string | { id: string } | null; net_amount?: number }): Promise<string> {
    const customerId = typeof txn.customer === 'string' ? txn.customer : (txn.customer?.id ?? null);
    if (!customerId || !txn.id) return 'ignored';
    if (txn.type === 'transferred_to_balance') {
      // Stripe pasó el remanente a NUESTRO saldo (90 días): jamás es ingreso; se devuelve fuera de Stripe ⇒ cuarentena visible.
      await this.prisma.speiExcess.updateMany({ where: { stripeCustomerId: customerId, status: 'open' }, data: { status: 'transferred' } });
      await this.quarantine({ stripeCustomerId: customerId, stripeTxnId: txn.id, amountCents: Math.abs(txn.net_amount ?? 0), reason: 'transferred_to_balance' });
      return 'quarantined';
    }
    if (txn.type && BALANCE_READ_TYPES.has(txn.type)) {
      return this.markBalance(customerId, txn.id);
    }
    return 'ignored';
  }

  /** `cash_balance.funds_available`: nunca paga pedidos; solo dispara la regla 9 (excedente / dinero huérfano). */
  async onFundsAvailable(cb: { customer?: string | { id: string } | null }, eventId: string): Promise<string> {
    const customerId = typeof cb.customer === 'string' ? cb.customer : (cb.customer?.id ?? null);
    if (!customerId) return 'ignored';
    return this.markBalance(customerId, `fa:${eventId}`);
  }

  private async quarantine(p: { stripeCustomerId: string | null | undefined; stripeTxnId: string; amountCents: number; reason: string; orderId?: string | null; stripeRefundId?: string | null }): Promise<void> {
    if (p.amountCents <= 0) return;
    if (!p.stripeCustomerId) {
      // Nunca se guarda un Customer inventado (`unknown`): sin él la fila no se podría verificar ni resolver contra Stripe. Se registra y alguien lo mira.
      this.logger.error(`spei.quarantine: ${p.reason} ${p.amountCents}c sin Customer de Stripe (pedido ${p.orderId ?? '?'}, ${p.stripeTxnId}); NO se creó fila: revisar a mano en Stripe`);
      return;
    }
    try {
      await this.prisma.speiBalanceReturn.create({
        data: { stripeCustomerId: p.stripeCustomerId, stripeTxnId: p.stripeTxnId, amountCents: p.amountCents, status: 'quarantine', reason: p.reason, orderId: p.orderId ?? null, stripeRefundId: p.stripeRefundId ?? null },
      });
      this.logger.error(`spei.quarantine: ${p.reason} ${p.amountCents}c (cliente ${p.stripeCustomerId}); devolver fuera de Stripe`);
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
    }
  }

  /**
   * ¿Cuánto se puede devolver ya de este Customer? (SPEI-S1 / QA BLOQUEANTE-1, I-1, M-1)
   *  - `quarantine`: el dinero SIGUE en el saldo de Stripe hasta que el super_admin la resuelva ⇒ Customer CONGELADO (ni barrido ni webhook).
   *  - `returned` resuelta «fuera de Stripe»: el saldo leído al resolver (`frozenCents`) ya está devuelto; solo el EXCEDENTE posterior se devuelve solo.
   *    Sin `frozenCents` (fila antigua) ⇒ congelado. Dentro del candado, si el saldo leído es MENOR que ese piso, el piso baja al saldo (I-3).
   *  - `pending`: ya pedimos esa devolución y Stripe aún no la confirma ⇒ se resta (el saldo puede no haber bajado todavía). Sin plazos por reloj.
   * `balance = null` ⇒ solo lo que congela sin leer el saldo (filtro barato previo al candado).
   */
  private async returnPlan(tx: Pick<Prisma.TransactionClient, 'speiBalanceReturn'>, customerId: string, balance: number | null): Promise<{ frozen: true } | { frozen: false; cents: number; inFlight: boolean; floor: { id: string; cents: number } | null }> {
    const rows = await tx.speiBalanceReturn.findMany({
      where: { stripeCustomerId: customerId, status: { in: ['pending', 'processing', 'quarantine', 'returned'] } },
      select: { id: true, status: true, reason: true, amountCents: true, frozenCents: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    let frozenCents: number | null = null;
    let floorId: string | null = null;
    let pendingCents = 0;
    for (const r of rows) {
      if (r.status === 'quarantine') return { frozen: true };
      if (r.status === 'returned' && r.reason === SPEI_RESOLVED_OUTSIDE_STRIPE) {
        if (r.frozenCents === null) return { frozen: true };
        if (frozenCents === null) {
          frozenCents = r.frozenCents; // la más reciente
          floorId = r.id;
        }
      }
      if (r.status === 'pending' || r.status === 'processing') pendingCents += r.amountCents;
    }
    const floor = floorId !== null && frozenCents !== null ? { id: floorId, cents: frozenCents } : null;
    if (balance === null) return { frozen: false, cents: 0, inFlight: false, floor };
    return { frozen: false, cents: balance - (frozenCents ?? 0) - pendingCents, inFlight: pendingCents > 0, floor };
  }

  /**
   * §SPEI-NADA-SALE-SOLO (dueño 2026-12-15: «de spei cualquier devolución nunca es automática»). ⛔ NUNCA llama a Stripe para devolver dinero: solo
   * lee y MARCA. Un Customer por pedido (regla 3) ⇒ el saldo es del cliente de ESE pedido. Si el pedido espera (PI abierto) el PI absorbe el dinero ⇒ nada.
   * Si el PI ya está `succeeded` pero el pedido sigue sin pagar, se ejecuta el manejador del webhook (idempotente) y recién entonces se marca como `excess`;
   * si no se puede, no se hace nada (reintenta el siguiente ciclo): jamás se marca en la duda. El saldo se lee DENTRO del candado por Customer; una `SpeiExcess`
   * abierta por Customer (índice único parcial); monto = saldo leído − devoluciones aprobadas en vuelo − piso congelado − lo ya resuelto por fuera.
   * Resultado: 'marked' | 'no_order'(ya no: orphan se marca) | 'open_pi' | 'frozen' | 'unknown' | 'none' | 'nothing_to_return' | 'in_flight_or_duplicate'.
   */
  async markBalance(customerId: string, _txnKey: string): Promise<string> {
    const pick = { id: true, orderNumber: true, status: true, stripePaymentIntentId: true, speiReceivedCents: true, settledAt: true } as const;
    let order = await this.prisma.order.findFirst({ where: { stripeCustomerId: customerId }, select: pick });
    if ((await this.returnPlan(this.prisma, customerId, null)).frozen) return 'frozen';
    if (order && order.status === 'pending' && order.stripePaymentIntentId) {
      let pi: Stripe.PaymentIntent;
      try {
        pi = await this.stripe.retrievePaymentIntentRaw(order.stripePaymentIntentId);
      } catch {
        return 'unknown'; // ante la duda no se marca dinero que quizá deba pagar el pedido; la barrida diaria lo retoma
      }
      if (pi.status === 'requires_action' || pi.status === 'processing') return 'open_pi';
      if (pi.status === 'succeeded') {
        // (D) el dinero entró al PI y el webhook se perdió: el MISMO manejador lo paga; si no puede, no se marca nada.
        try {
          // Import perezoso: `payments.service` importa este fichero (ciclo); un import estático dejaría `design:paramtypes` sin resolver y Nest inyectaría `undefined`.
          // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
          const { PaymentsService: PaymentsToken } = require('../payments.service') as { PaymentsService: typeof PaymentsService };
          const payments = this.moduleRef?.get(PaymentsToken, { strict: false });
          if (!payments) return 'unknown';
          await payments.onPaymentSucceeded(pi);
        } catch {
          return 'unknown';
        }
        order = await this.prisma.order.findFirst({ where: { stripeCustomerId: customerId }, select: pick });
        if (!order || order.settledAt === null) return 'unknown';
      }
    }
    const reason: SpeiExcessReason = !order ? 'orphan' : order.settledAt !== null ? 'excess' : order.speiReceivedCents > 0 ? 'partial_expired' : 'late';
    const outcome = await this.prisma.$transaction(
      async (tx): Promise<{ kind: 'marked'; id: string; created: boolean } | { kind: 'none' | 'frozen' | 'nothing_to_return' | 'in_flight_or_duplicate' }> => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SPEI_RETURN_NAMESPACE}::int, hashtext(${customerId}))`;
        // El saldo se lee DENTRO del candado. Una lectura FALLIDA no es saldo 0: no marca nada y, sobre todo, no baja el piso congelado (I-3).
        const balance = await this.stripe.getCustomerCashBalanceCents(customerId).catch(() => null);
        if (balance === null) return { kind: 'none' };
        let plan = await this.returnPlan(tx, customerId, Math.max(0, balance));
        if (plan.frozen) return balance <= 0 ? { kind: 'none' } : { kind: 'frozen' };
        // I-3: el piso `frozenCents` nunca supera el saldo REAL leído aquí (si Stripe ya tiene menos, el piso baja y lo posterior se marca normal).
        if (plan.floor && balance < plan.floor.cents) {
          const lowered = Math.max(0, balance);
          const lowerRes = await tx.speiBalanceReturn.updateMany({ where: { id: plan.floor.id, frozenCents: { gt: lowered } }, data: { frozenCents: lowered } });
          if (lowerRes.count === 1) {
            await tx.auditLog.create({
              data: { action: 'spei.floor_lowered', entityType: 'SpeiBalanceReturn', entityId: plan.floor.id, before: { frozenCents: plan.floor.cents }, after: { frozenCents: lowered, stripeCustomerId: customerId, rowId: plan.floor.id, balanceReadCents: balance } },
            });
          }
          this.logger.warn(`spei: piso congelado de ${customerId} baja de ${plan.floor.cents}c a ${lowered}c (saldo leído ${balance}c)`);
          plan = await this.returnPlan(tx, customerId, Math.max(0, balance));
          if (plan.frozen) return { kind: 'frozen' };
        }
        if (balance <= 0) return { kind: 'none' };
        // Lo que el dueño ya marcó «resuelto» (devuelto por fuera) sigue en el saldo de Stripe: no reabre la misma fila; solo el dinero NUEVO la abre.
        const resolved = await tx.speiExcess.findFirst({ where: { stripeCustomerId: customerId, status: 'resolved', balanceCentsAtResolve: { not: null } }, orderBy: { resolvedAt: 'desc' }, select: { balanceCentsAtResolve: true } });
        const settledFloor = Math.min(resolved?.balanceCentsAtResolve ?? 0, balance);
        const cents = plan.cents - settledFloor;
        if (cents <= 0) return { kind: plan.inFlight ? 'in_flight_or_duplicate' : 'nothing_to_return' };
        const open = await tx.speiExcess.findFirst({ where: { stripeCustomerId: customerId, status: 'open' }, select: { id: true, amountCents: true } });
        if (open) {
          // Ya hay una devolución APROBADA de esta marca en vuelo: el dinero nuevo se marca cuando Stripe la confirme (la marca pasa a `returned`) en el siguiente ciclo.
          if (await tx.speiBalanceReturn.findUnique({ where: { stripeTxnId: `${MANUAL_RETURN_PREFIX}${open.id}` }, select: { id: true } })) return { kind: 'in_flight_or_duplicate' };
          if (open.amountCents !== cents) await tx.speiExcess.updateMany({ where: { id: open.id, status: 'open' }, data: { amountCents: cents } });
          return { kind: 'marked', id: open.id, created: false };
        }
        try {
          const row = await tx.speiExcess.create({ data: { stripeCustomerId: customerId, orderId: order?.id ?? null, reason, amountCents: cents }, select: { id: true } });
          return { kind: 'marked', id: row.id, created: true };
        } catch (e) {
          if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { kind: 'in_flight_or_duplicate' };
          throw e;
        }
      },
      { maxWait: 10_000, timeout: 60_000 },
    );
    if (outcome.kind !== 'marked') return outcome.kind;
    await this.noticeOwner(outcome.id, 0); // el aviso sale con el candado ya soltado; idempotente por (`excess:{id}:0`)
    return 'marked';
  }

  /**
   * Aviso al dueño (correo `excess:{id}:{step}`): `step` 0 = detección; 30/60/75 = recordatorios. Se RECLAMA con un UPDATE condicionado (`lastNoticeDays < step`),
   * así N eventos paralelos ⇒ 1 correo; si el envío falla se devuelve el escalón y el siguiente ciclo reintenta. ⛔ Nunca lanza.
   */
  async noticeOwner(excessId: string, step: 0 | 30 | 60 | 75): Promise<boolean> {
    try {
      const row = await this.prisma.speiExcess.findUnique({ where: { id: excessId } });
      if (!row || row.status !== 'open' || row.lastNoticeDays >= step) return false;
      const won = await this.prisma.speiExcess.updateMany({ where: { id: excessId, status: 'open', lastNoticeDays: { lt: step } }, data: { lastNoticeDays: step } });
      if (won.count !== 1) return false;
      const order = row.orderId ? await this.prisma.order.findUnique({ where: { id: row.orderId }, select: { orderNumber: true } }) : null;
      const ageDays = Math.floor((Date.now() - row.createdAt.getTime()) / 86_400_000);
      const sent = await this.mail.sendOwnerExcess({ id: row.id, step, reason: row.reason as SpeiExcessReason, amountCents: row.amountCents, orderNumber: order?.orderNumber ?? null, ageDays });
      if (!sent) await this.prisma.speiExcess.updateMany({ where: { id: excessId, lastNoticeDays: step }, data: { lastNoticeDays: row.lastNoticeDays } });
      return sent;
    } catch (e) {
      this.logger.error(`spei: aviso al dueño de ${excessId} falló (${e instanceof Error ? e.name : 'error'})`);
      return false;
    }
  }

  /** Recordatorios a los 30, 60 y 75 días abierto (y reintento del aviso inicial que no salió). Los dispara el barrido diario. */
  async excessReminders(now = new Date()): Promise<{ notified: number }> {
    const rows = await this.prisma.speiExcess.findMany({ where: { status: 'open' }, select: { id: true, createdAt: true, lastNoticeDays: true }, take: 500 });
    let notified = 0;
    for (const r of rows) {
      const age = Math.floor((now.getTime() - r.createdAt.getTime()) / 86_400_000);
      const step = ([75, 60, 30] as const).find((s) => age >= s) ?? 0;
      if (r.lastNoticeDays < step && (await this.noticeOwner(r.id, step))) notified += 1;
      else if (step !== 0 && r.lastNoticeDays < 0 && (await this.noticeOwner(r.id, 0))) notified += 1;
    }
    return { notified };
  }

  /**
   * SPEI-34 (cinturón): una `pending` SIN `stripeRefundId` y SIN `approvedBy` nunca llegó a Stripe ni la aprobó un humano (la dejó la versión anterior
   * durante el despliegue) ⇒ `superseded` + marca abierta (ON CONFLICT: una por Customer) + auditoría. ⛔ Sin llamadas a Stripe.
   */
  async convertLegacyPending(): Promise<{ converted: number }> {
    const rows = await this.prisma.speiBalanceReturn.findMany({ where: { status: 'pending', stripeRefundId: null, approvedBy: null }, take: 200 });
    let converted = 0;
    for (const r of rows) {
      const moved = await this.prisma.$transaction(async (tx) => {
        const won = await tx.speiBalanceReturn.updateMany({ where: { id: r.id, status: 'pending', stripeRefundId: null, approvedBy: null }, data: { status: 'superseded' } });
        if (won.count !== 1) return false;
        const reason: SpeiExcessReason = (['excess', 'partial_expired', 'late', 'orphan'] as const).find((x) => x === r.reason) ?? 'orphan';
        await tx.$executeRaw`INSERT INTO "SpeiExcess" ("id","orderId","reason","stripeCustomerId","amountCents","status") VALUES (gen_random_uuid()::text, ${r.orderId}, ${reason}, ${r.stripeCustomerId}, ${r.amountCents}, 'open') ON CONFLICT DO NOTHING`;
        await tx.auditLog.create({ data: { action: 'spei.pending_to_mark', entityType: 'SpeiBalanceReturn', entityId: r.id, after: { stripeCustomerId: r.stripeCustomerId, amountCents: r.amountCents, reason, orderId: r.orderId } } });
        return true;
      });
      if (moved) converted += 1;
    }
    return { converted };
  }

  /** La devolución humana (`manual:{excessId}`) cambió de estado ⇒ su marca la sigue: `returned` al confirmar Stripe; `returnFailed` si va a cuarentena. */
  private async syncExcess(db: Pick<Prisma.TransactionClient, 'speiExcess'>, stripeTxnId: string, to: 'returned' | 'quarantine'): Promise<void> {
    if (!stripeTxnId.startsWith(MANUAL_RETURN_PREFIX)) return;
    const id = stripeTxnId.slice(MANUAL_RETURN_PREFIX.length);
    await db.speiExcess.updateMany({ where: { id, status: 'open' }, data: to === 'returned' ? { status: 'returned', returnFailed: false } : { returnFailed: true } });
  }

  /**
   * «Devolver» (super_admin, `@MoneyOut`): ÚNICA vía por la que un saldo a favor SPEI se manda de vuelta a Stripe. Lee el saldo DENTRO del candado por Customer
   * (no el de la fila), crea la `SpeiBalanceReturn` con `approvedBy` = actor y la pide a Stripe en el mismo candado (SPEI-RACE-DEVOLUCION). Idempotente:
   * `stripeTxnId = manual:{excessId}` (único) y Stripe `spei-return-manual:{excessId}` ⇒ doble clic = 1 devolución.
   */
  async returnExcess(excessId: string, actorUserId: string): Promise<{ id: string; returnId: string; status: 'returned' | 'returning' | 'quarantine'; amountCents: number; repeated: boolean }> {
    const txnKey = `${MANUAL_RETURN_PREFIX}${excessId}`;
    const shape = (r: { id: string; status: string; amountCents: number }, repeated: boolean) => ({
      id: excessId,
      returnId: r.id,
      status: (r.status === 'returned' ? 'returned' : r.status === 'quarantine' ? 'quarantine' : 'returning') as 'returned' | 'returning' | 'quarantine',
      amountCents: r.amountCents,
      repeated,
    });
    const ex = await this.prisma.speiExcess.findUnique({ where: { id: excessId } });
    if (!ex) throw BusinessException.notFound();
    const prior = await this.prisma.speiBalanceReturn.findUnique({ where: { stripeTxnId: txnKey } });
    if (prior) return shape(prior, true);
    if (ex.status === 'transferred') throw BusinessException.conflict('SPEI_EXCESS_NOT_RETURNABLE', 'Stripe already moved this balance to our account; it can only be returned outside Stripe.');
    if (ex.status !== 'open') throw BusinessException.conflict('SPEI_EXCESS_CLOSED', 'This balance is no longer open.');
    // FASE 1 (transacción corta, con el candado): lee el saldo, calcula y CREA la fila `processing` con su llave de idempotencia. Commit ANTES de llamar a Stripe
    // (SPEI-LOCK-1): si Stripe tarda más que el timeout de la transacción o el proceso muere, el reembolso nunca queda sin fila. El candado se toma con `try`:
    // quien no lo obtiene NO espera con una conexión retenida (24 clics en paralelo con Stripe lento no agotan el pool); espera fuera de la BD a que aparezca la fila.
    const attempt = () =>
      this.prisma.$transaction(
      async (tx): Promise<{ id: string } | { kind: 'busy' } | { kind: 'repeat' }> => {
        const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${SPEI_RETURN_NAMESPACE}::int, hashtext(${ex.stripeCustomerId})) AS locked`;
        if (!locked) return { kind: 'busy' };
        if (await tx.speiBalanceReturn.findUnique({ where: { stripeTxnId: txnKey }, select: { id: true } })) return { kind: 'repeat' };
        const fresh = await tx.speiExcess.findUnique({ where: { id: excessId }, select: { status: true } });
        if (fresh?.status !== 'open') throw BusinessException.conflict('SPEI_EXCESS_CLOSED', 'This balance is no longer open.');
        let balance: number;
        try {
          balance = await this.stripe.getCustomerCashBalanceCents(ex.stripeCustomerId);
        } catch {
          throw BusinessException.retriable('PAYMENT_PROVIDER_UNAVAILABLE', 'The Stripe balance could not be read; try again.');
        }
        const plan = await this.returnPlan(tx, ex.stripeCustomerId, Math.max(0, balance));
        if (plan.frozen) throw BusinessException.conflict('SPEI_EXCESS_NOT_RETURNABLE', 'This customer has a refund in quarantine; resolve it first.');
        const resolved = await tx.speiExcess.findFirst({ where: { stripeCustomerId: ex.stripeCustomerId, status: 'resolved', balanceCentsAtResolve: { not: null } }, orderBy: { resolvedAt: 'desc' }, select: { balanceCentsAtResolve: true } });
        const cents = plan.cents - Math.min(resolved?.balanceCentsAtResolve ?? 0, Math.max(0, balance));
        if (cents <= 0) throw BusinessException.conflict('SPEI_EXCESS_NOT_RETURNABLE', 'There is no balance left to return in Stripe.');
        try {
          return await tx.speiBalanceReturn.create({
            data: { stripeCustomerId: ex.stripeCustomerId, stripeTxnId: txnKey, amountCents: cents, orderId: ex.orderId, reason: ex.reason, approvedBy: actorUserId, status: 'processing' },
            select: { id: true },
          });
        } catch (e) {
          if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { kind: 'repeat' };
          throw e;
        }
      },
      { maxWait: 10_000, timeout: 60_000 },
    );
    // Quien no obtuvo el candado espera FUERA de la BD: si aparece la fila ⇒ la devuelve (idempotente); si el dueño del candado FALLÓ (409/503 y rollback, sin fila),
    // reintenta la fase 1 y recibe ese mismo error determinista (SPEI_EXCESS_CLOSED, NOT_RETURNABLE…) en vez de un 503 genérico. Solo si tras 15 s el candado sigue ocupado ⇒ 503 «reintenta».
    const deadline = Date.now() + 15_000;
    let created = await attempt();
    while ('kind' in created) {
      const until = Math.min(deadline, Date.now() + 1_000);
      while (Date.now() < until) {
        const r = await this.prisma.speiBalanceReturn.findUnique({ where: { stripeTxnId: txnKey } });
        if (r) return shape(r, true);
        await new Promise((res) => setTimeout(res, 100));
      }
      if (Date.now() >= deadline) throw BusinessException.retriable('BUSY_TRY_AGAIN', 'Another return of this balance is in progress; retry in a few seconds.');
      created = await attempt();
    }
    // FASE 2: la llamada a Stripe, FUERA de la transacción y del candado (misma llave `spei-return-manual:{id}`); FASE 3: cierre corto con CAS (`requestReturn`).
    // Mientras tanto la fila `processing` cuenta como «en vuelo» en `returnPlan`: ningún evento/barrido marca ni devuelve ese dinero otra vez.
    const mail = await this.requestReturn(this.prisma, created.id, new Date());
    const row = await this.prisma.speiBalanceReturn.findUniqueOrThrow({ where: { id: created.id } });
    if (mail) await this.mailReturned(mail);
    return shape(row, false);
  }

  /** «Marcar como resuelto»: el dueño lo resolvió por fuera. Lee el saldo (falla ⇒ 503 y NO cierra), no toca Stripe, guarda `balanceCentsAtResolve`. */
  async resolveExcess(excessId: string, actorUserId: string, note: string): Promise<{ id: string; balanceCentsAtResolve: number }> {
    const ex = await this.prisma.speiExcess.findUnique({ where: { id: excessId } });
    if (!ex) throw BusinessException.notFound();
    if (ex.status !== 'open') throw BusinessException.conflict('SPEI_EXCESS_CLOSED', 'This balance is no longer open.');
    let balance: number;
    try {
      balance = await this.stripe.getCustomerCashBalanceCents(ex.stripeCustomerId);
    } catch {
      throw BusinessException.retriable('PAYMENT_PROVIDER_UNAVAILABLE', 'The Stripe balance could not be read; try again.');
    }
    const at = Math.max(0, balance);
    const won = await this.prisma.speiExcess.updateMany({ where: { id: excessId, status: 'open' }, data: { status: 'resolved', note, resolvedBy: actorUserId, resolvedAt: new Date(), balanceCentsAtResolve: at } });
    if (won.count !== 1) throw BusinessException.conflict('SPEI_EXCESS_CLOSED', 'This balance is no longer open.');
    return { id: excessId, balanceCentsAtResolve: at };
  }

  /** Lista «Saldos a favor SPEI» (§3): cliente, folio, motivo, monto, fecha, días abierto, estado; + total abierto. */
  async listExcesses(q: { status?: string; reason?: string; page?: number; pageSize?: number }) {
    // `status`/`reason` ya vienen validados por el controlador (C-EQ-1): aquí solo se traduce `all` ⇒ sin filtro.
    const status = q.status === 'all' ? undefined : q.status ?? 'open';
    const reason = q.reason;
    const pageSize = Math.min(100, Math.max(1, q.pageSize ?? 25));
    const page = Math.max(1, q.page ?? 1);
    const where = { ...(status ? { status } : {}), ...(reason ? { reason } : {}) };
    const [rows, total, open] = await Promise.all([
      this.prisma.speiExcess.findMany({ where, orderBy: { createdAt: 'asc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.speiExcess.count({ where }),
      this.prisma.speiExcess.aggregate({ where: { status: 'open' }, _count: { _all: true }, _sum: { amountCents: true } }),
    ]);
    const orders = await this.prisma.order.findMany({ where: { id: { in: rows.map((r) => r.orderId).filter((x): x is string => !!x) } }, select: { id: true, orderNumber: true, guestEmail: true, userId: true } });
    const users = await this.prisma.user.findMany({ where: { id: { in: orders.map((o) => o.userId).filter((x): x is string => !!x) } }, select: { id: true, name: true, email: true } });
    const now = Date.now();
    return {
      items: rows.map((r) => {
        const o = orders.find((x) => x.id === r.orderId);
        const u = o?.userId ? users.find((x) => x.id === o.userId) : undefined;
        const customer = o ? (u ? { name: u.name ?? null, email: u.email ?? null } : { name: null, email: o.guestEmail ?? null }) : null;
        return { id: r.id, orderId: r.orderId, orderRef: o?.orderNumber ?? null, stripeCustomerId: r.stripeCustomerId, customer, reason: r.reason, amountCents: r.amountCents, status: r.status, detectedAt: r.createdAt.toISOString(), ageDays: Math.floor((now - r.createdAt.getTime()) / 86_400_000), returnFailed: r.returnFailed };
      }),
      page,
      pageSize,
      total,
      open: { count: open._count._all, cents: open._sum.amountCents ?? 0 },
    };
  }

  /** Informe diario (§2 iii): «Saldos a favor SPEI abiertos: N · MX$X · el más viejo D días». */
  async excessSummary(now = new Date()): Promise<{ count: number; cents: number; oldestDays: number | null }> {
    const g = await this.prisma.speiExcess.aggregate({ where: { status: 'open' }, _count: { _all: true }, _sum: { amountCents: true }, _min: { createdAt: true } });
    return { count: g._count._all, cents: g._sum.amountCents ?? 0, oldestDays: g._min.createdAt ? Math.floor((now.getTime() - g._min.createdAt.getTime()) / 86_400_000) : null };
  }


  /** «Te devolvemos»: solo cuando Stripe confirmó la devolución (idempotente por pedido + `stripeTxnId`). Best-effort. */
  private async mailReturned(row: { orderId: string | null; stripeTxnId: string; amountCents: number; reason: string | null }): Promise<void> {
    if (!row.orderId) return;
    try {
      const order = await this.prisma.order.findUnique({ where: { id: row.orderId }, select: { id: true, orderNumber: true, userId: true, guestEmail: true, locale: true } });
      if (!order) return;
      await this.mail.sendReturn(order, row.stripeTxnId, row.amountCents, (['late', 'excess', 'partial_expired', 'orphan'].includes(row.reason ?? '') ? row.reason : 'orphan') as SpeiReturnReason);
    } catch (e) {
      this.logger.error(`spei: correo «te devolvemos» de ${row.orderId} falló (${e instanceof Error ? e.name : 'error'})`);
    }
  }

  /** Pide a Stripe la devolución del saldo; reintenta con backoff y, al 6.º fallo, `quarantine`. */
  async processReturn(rowId: string, now = new Date()): Promise<void> {
    const mail = await this.requestReturn(this.prisma, rowId, now);
    if (mail) await this.mailReturned(mail);
  }

  /** Cuerpo de {@link processReturn} sobre un cliente dado (la transacción con el candado, o `prisma`). Devuelve la fila a avisar si Stripe ya confirmó. */
  private async requestReturn(db: Prisma.TransactionClient, rowId: string, now: Date): Promise<SpeiReturnMail | null> {
    const row = await db.speiBalanceReturn.findUnique({ where: { id: rowId } });
    if (!row || (row.status !== 'pending' && row.status !== 'processing') || row.stripeRefundId) return null;
    try {
      const r = await this.stripe.createBalanceReturn({
        customerId: row.stripeCustomerId,
        amountCents: row.amountCents,
        idempotencyKey: `spei-return-${row.stripeTxnId}`,
        metadata: { speiReturnId: row.id, ...(row.orderId ? { orderId: row.orderId } : {}) },
      });
      const status = r.status === 'succeeded' ? 'returned' : r.status === 'failed' || r.status === 'canceled' ? 'quarantine' : 'pending';
      const won = await db.speiBalanceReturn.updateMany({
        where: { id: row.id, status: { in: ['pending', 'processing'] } },
        data: { stripeRefundId: r.id, status, ...(status === 'quarantine' ? { reason: 'refund_failed' } : {}) },
      });
      if (won.count === 1 && status !== 'pending') await this.syncExcess(db, row.stripeTxnId, status);
      return status === 'returned' && won.count === 1 ? row : null;
    } catch (e) {
      const attempts = row.attempts + 1;
      const code = (e as { code?: unknown })?.code;
      this.logger.warn(`spei-balance-return: intento ${attempts} falló para ${row.id} (${typeof code === 'string' ? code : e instanceof Error ? e.name : 'error'})`);
      if (attempts >= SPEI_RETURN_MAX_ATTEMPTS) {
        const q = await db.speiBalanceReturn.updateMany({ where: { id: row.id, status: { in: ['pending', 'processing'] } }, data: { attempts, status: 'quarantine', reason: 'retries_exhausted' } });
        if (q.count === 1) await this.syncExcess(db, row.stripeTxnId, 'quarantine');
        this.logger.error(`spei.quarantine: devolución ${row.id} agotó ${attempts} intentos (${row.amountCents}c); devolver fuera de Stripe`);
      } else {
        const wait = SPEI_RETURN_BACKOFF_MIN[attempts - 1] * 60_000;
        await db.speiBalanceReturn.updateMany({ where: { id: row.id, status: { in: ['pending', 'processing'] } }, data: { attempts, status: 'pending', nextAttemptAt: new Date(now.getTime() + wait) } });
      }
      return null;
    }
  }

  /** `refund.created|updated|failed` de una devolución de SALDO (sin cargo). `true` si era nuestra. */
  async onBalanceRefund(refund: { id: string; status?: string | null; metadata?: Record<string, string> | null }): Promise<boolean> {
    const speiReturnId = refund.metadata?.speiReturnId;
    const row = await this.prisma.speiBalanceReturn.findFirst({ where: { OR: [{ stripeRefundId: refund.id }, ...(speiReturnId ? [{ id: speiReturnId }] : [])] } });
    if (!row) return false;
    if (refund.status === 'succeeded') {
      const won = await this.prisma.speiBalanceReturn.updateMany({ where: { id: row.id, status: { in: ['pending', 'processing'] } }, data: { status: 'returned', stripeRefundId: refund.id } });
      if (won.count === 1) {
        await this.syncExcess(this.prisma, row.stripeTxnId, 'returned');
        await this.mailReturned(row);
      }
    } else if (refund.status === 'failed' || refund.status === 'canceled') {
      // El dinero vuelve a NUESTRO saldo de Stripe: cuarentena visible y devolución fuera de Stripe (P-SPEI-2).
      const q = await this.prisma.speiBalanceReturn.updateMany({ where: { id: row.id, status: { in: ['pending', 'processing'] } }, data: { status: 'quarantine', stripeRefundId: refund.id, reason: 'refund_failed' } });
      if (q.count === 1) await this.syncExcess(this.prisma, row.stripeTxnId, 'quarantine');
      if (q.count === 1) this.logger.error(`spei.quarantine: refund ${refund.id} ${refund.status}; devolver ${row.amountCents}c fuera de Stripe`);
    } else if (!row.stripeRefundId) {
      await this.prisma.speiBalanceReturn.updateMany({ where: { id: row.id, status: { in: ['pending', 'processing'] }, stripeRefundId: null }, data: { stripeRefundId: refund.id } });
    }
    return true;
  }

  /** `refund.failed` de un reembolso de PEDIDO pagado por SPEI: el dinero vuelve a nuestro saldo ⇒ `quarantine` visible (regla 12). */
  async onOrderRefundFailed(refund: { id: string; amount?: number | null; payment_intent?: string | Stripe.PaymentIntent | null }): Promise<void> {
    const pi = typeof refund.payment_intent === 'string' ? refund.payment_intent : refund.payment_intent?.id;
    if (!pi) return;
    const order = await this.prisma.order.findUnique({ where: { stripePaymentIntentId: pi }, select: { id: true, paymentMethod: true, stripeCustomerId: true } });
    if (!order || order.paymentMethod !== 'spei') return;
    await this.quarantine({ stripeCustomerId: order.stripeCustomerId, stripeTxnId: `refund-failed:${refund.id}`, amountCents: refund.amount ?? 0, reason: 'order_refund_failed', orderId: order.id, stripeRefundId: refund.id });
  }

  // ============================================================ jobs

  /** Reintenta las devoluciones APROBADAS por un humano con backoff vencido y concilia las que esperan un `refund.updated` perdido. */
  async drainReturns(now = new Date()): Promise<{ retried: number; reconciled: number }> {
    // SPEI-34 (cinturón): lo que la versión anterior dejó `pending` sin llegar a Stripe pasa a marca abierta; jamás se envía.
    await this.convertLegacyPending();
    // SOLO filas aprobadas por un humano (`approvedBy`): este job jamás crea ni envía una devolución nueva (SPEI-31).
    // `processing` huérfana (el proceso murió entre crear la fila y cerrar la llamada): se REPITE la llamada con la MISMA llave de idempotencia
    // (`spei-return-{stripeTxnId}`), Stripe devuelve el mismo reembolso y no paga dos veces. Pasados 2 min: ya no hay una llamada viva razonable.
    const stale = new Date(now.getTime() - SPEI_PROCESSING_STALE_MS);
    const due = await this.prisma.speiBalanceReturn.findMany({ where: { stripeRefundId: null, approvedBy: { not: null }, OR: [{ status: 'pending', nextAttemptAt: { lte: now } }, { status: 'processing', updatedAt: { lte: stale } }] }, orderBy: { nextAttemptAt: 'asc' }, take: 50, select: { id: true } });
    for (const r of due) await this.processReturn(r.id, now);
    const waiting = await this.prisma.speiBalanceReturn.findMany({ where: { status: 'pending', stripeRefundId: { not: null }, updatedAt: { lte: new Date(now.getTime() - 3_600_000) } }, take: 50 });
    let reconciled = 0;
    for (const r of waiting) {
      const st = await this.stripe.getRefundStatus(r.stripeRefundId as string);
      if (st === 'succeeded' || st === 'failed' || st === 'canceled') {
        await this.onBalanceRefund({ id: r.stripeRefundId as string, status: st });
        reconciled += 1;
      }
    }
    return { retried: due.length, reconciled };
  }

  /** Diario 04:30 UTC: recorre los Customers SPEI recientes y MARCA el saldo a favor (regla 14; saldo ≠ 0 sin PI abierto) y manda los recordatorios 30/60/75 días. */
  async dailyBalanceScan(now = new Date()): Promise<{ scanned: number; marked: number; notified: number }> {
    const since = new Date(now.getTime() - 100 * 86_400_000);
    const rows = await this.prisma.order.findMany({ where: { paymentMethod: 'spei', stripeCustomerId: { not: null }, createdAt: { gte: since } }, select: { stripeCustomerId: true }, take: 500, orderBy: { createdAt: 'desc' } });
    const day = now.toISOString().slice(0, 10);
    let marked = 0;
    const seen = new Set<string>();
    for (const { stripeCustomerId } of rows) {
      if (!stripeCustomerId || seen.has(stripeCustomerId)) continue;
      seen.add(stripeCustomerId);
      try {
        if ((await this.markBalance(stripeCustomerId, `scan:${stripeCustomerId}:${day}`)) === 'marked') marked += 1;
      } catch (e) {
        this.logger.error(`spei-balance-return: el barrido de ${stripeCustomerId} falló (${e instanceof Error ? e.name : 'error'})`);
      }
    }
    const { notified } = await this.excessReminders(now).catch(() => ({ notified: 0 }));
    return { scanned: seen.size, marked, notified };
  }

  /** Recordatorios a 24 h y 6 h antes de vencer (el de 24 h, solo si el plazo DEL PEDIDO pasa de 24 h). Idempotente por pedido y escalón (`OrderNotice`). */
  async sendReminders(now = new Date()): Promise<{ sent: number }> {
    const horizon = new Date(now.getTime() + SPEI_REMINDER_HOURS[0] * 3_600_000);
    const orders = await this.prisma.order.findMany({
      where: { paymentMethod: 'spei', status: 'pending', paymentExpiresAt: { gt: now, lte: horizon } },
      select: { id: true, orderNumber: true, userId: true, guestEmail: true, locale: true, createdAt: true, paymentExpiresAt: true, stripePaymentIntentId: true, fulfillment: true },
      take: 200,
    });
    let sent = 0;
    for (const o of orders) {
      const left = (o.paymentExpiresAt as Date).getTime() - now.getTime();
      const stage: 24 | 6 = left <= 6 * 3_600_000 ? 6 : 24;
      // SPEI-24: con un plazo de 24 h o menos, el aviso de 24 h coincidiría con «Transferencia pendiente» y se omite. Se redondea a horas
      // (el ajuste es entero) porque `createdAt` y `paymentExpiresAt` salen de dos lecturas de reloj distintas.
      const termHours = Math.round(((o.paymentExpiresAt as Date).getTime() - o.createdAt.getTime()) / 3_600_000);
      if (stage === 24 && termHours <= SPEI_REMINDER_HOURS[0]) continue;
      if (!o.stripePaymentIntentId) continue;
      const read = await this.stripe.retrieveSpeiPayment(o.stripePaymentIntentId).catch(() => null);
      if (!read?.instructions || read.status !== 'requires_action') continue;
      if (stage === 6) {
        // Si el 24 h nunca salió (caída del job), se da por vencido: no se manda un correo de 24 h con 6 h por delante.
        await this.prisma.orderNotice.upsert({ where: { orderId_kind_ref: { orderId: o.id, kind: 'spei_remind_24h', ref: '' } }, create: { orderId: o.id, kind: 'spei_remind_24h', ref: '' }, update: {} });
      }
      const before = await this.prisma.orderNotice.count({ where: { orderId: o.id, kind: `spei_remind_${stage}h` } });
      if (before > 0) continue;
      await this.mail.sendReminder(o, stage, read.instructions, o.fulfillment === 'pickup_lak');
      sent += 1;
    }
    return { sent };
  }

  /** Tras vencer y liberar (barrido): UN correo «venció» y, si quedó dinero en el saldo, su devolución. */
  async afterExpired(orderId: string): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, orderNumber: true, userId: true, guestEmail: true, locale: true, paymentMethod: true, status: true, speiReceivedCents: true, stripeCustomerId: true },
    });
    if (!order || order.paymentMethod !== 'spei' || order.status !== 'failed') return;
    // (El correo genérico de recuperación §PEDIDOS-FALLIDOS no corre para pedidos SPEI: este ya dice «venció».)
    // §SPEI-NADA-SALE-SOLO: ya no se promete una devolución automática; el dinero espera a que el dueño pulse «Devolver» (el cliente recibe «Te devolvemos» al confirmar Stripe).
    await this.mail.sendExpired(order);
    if (order.stripeCustomerId) await this.markBalance(order.stripeCustomerId, `exp:${order.id}`).catch((e: unknown) => this.logger.error(`spei: marca tras vencer falló (${e instanceof Error ? e.name : 'error'})`));
  }

  /** Lo que el informe diario / finanzas necesita: cuarentena y devoluciones por estado. */
  async returnsSummary(): Promise<{ pending: { count: number; cents: number }; returned: { count: number; cents: number }; quarantine: { count: number; cents: number } }> {
    const g = await this.prisma.speiBalanceReturn.groupBy({ by: ['status'], _count: { _all: true }, _sum: { amountCents: true } });
    const pick = (s: string) => ({ count: g.find((x) => x.status === s)?._count._all ?? 0, cents: g.find((x) => x.status === s)?._sum.amountCents ?? 0 });
    return { pending: pick('pending'), returned: pick('returned'), quarantine: pick('quarantine') };
  }

  async quarantined(): Promise<{ id: string; amountCents: number; reason: string | null; orderId: string | null; createdAt: Date }[]> {
    const rows = await this.prisma.speiBalanceReturn.findMany({ where: { status: 'quarantine' }, orderBy: { createdAt: 'asc' }, take: 200, select: { id: true, amountCents: true, reason: true, orderId: true, createdAt: true } });
    return rows.map((r) => ({ id: r.id, amountCents: r.amountCents, reason: r.reason, orderId: r.orderId, createdAt: r.createdAt }));
  }
}
