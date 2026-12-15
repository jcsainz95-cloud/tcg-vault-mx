import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Stripe from 'stripe';
import { PrismaService } from '../../../prisma/prisma.service';
import { SettingsService } from '../../settings/settings.service';
import { SettingKey } from '../../settings/settings.constants';
import { SpeiCapability, SpeiInstructions, StripeService, speiInstructionsOf } from '../stripe.service';
import { SPEI_CACHE, SpeiCache } from './spei-cache';
import { SpeiMailService } from './spei-mail.service';
import type { SpeiReturnReason } from './spei.templates';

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

  /** El bloque `payment` de un pedido SPEI `pending` (instrucciones frescas de Stripe, caché 30 s). `null` si no se pudo leer. */
  async paymentBlockOf(order: { id: string; status: string; paymentMethod: string; stripePaymentIntentId: string | null; totalCents: number; paymentExpiresAt: Date | null }): Promise<SpeiPaymentBlock | null> {
    if (order.paymentMethod !== 'spei' || order.status !== 'pending' || !order.stripePaymentIntentId) return null;
    const key = `spei:instr:${order.stripePaymentIntentId}`;
    try {
      const hit = await this.cache.get(key);
      if (hit) return JSON.parse(hit) as SpeiPaymentBlock;
      const read = await this.stripe.retrieveSpeiPayment(order.stripePaymentIntentId);
      if (!read.instructions) return null;
      const block = speiBlockOf(order, read.instructions);
      await this.cache.set(key, JSON.stringify(block), 30);
      return block;
    } catch (e) {
      this.logger.warn(`spei: no se pudieron leer las instrucciones de ${order.id} (${e instanceof Error ? e.name : 'error'})`);
      return null;
    }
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
      await this.quarantine({ stripeCustomerId: customerId, stripeTxnId: txn.id, amountCents: Math.abs(txn.net_amount ?? 0), reason: 'transferred_to_balance' });
      return 'quarantined';
    }
    if (txn.type && BALANCE_READ_TYPES.has(txn.type)) {
      return this.maybeReturnBalance(customerId, txn.id);
    }
    return 'ignored';
  }

  /** `cash_balance.funds_available`: nunca paga pedidos; solo dispara la regla 9 (excedente / dinero huérfano). */
  async onFundsAvailable(cb: { customer?: string | { id: string } | null }, eventId: string): Promise<string> {
    const customerId = typeof cb.customer === 'string' ? cb.customer : (cb.customer?.id ?? null);
    if (!customerId) return 'ignored';
    return this.maybeReturnBalance(customerId, `fa:${eventId}`);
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
      where: { stripeCustomerId: customerId, status: { in: ['pending', 'quarantine', 'returned'] } },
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
      if (r.status === 'pending') pendingCents += r.amountCents;
    }
    const floor = floorId !== null && frozenCents !== null ? { id: floorId, cents: frozenCents } : null;
    if (balance === null) return { frozen: false, cents: 0, inFlight: false, floor };
    return { frozen: false, cents: balance - (frozenCents ?? 0) - pendingCents, inFlight: pendingCents > 0, floor };
  }

  /**
   * Regla 9. Un Customer por pedido ⇒ el saldo de ese Customer es del cliente de ESE pedido. Si el pedido sigue esperando (PI abierto) Stripe aplica el
   * dinero al PI; en cualquier otro caso (pagado con excedente, vencido, cancelado) lo que haya en el saldo se devuelve. Idempotente por `txnKey`
   * (único) y serializado por Customer: el saldo se lee DENTRO del candado y se devuelve exactamente lo que excede lo ya congelado o en vuelo (ver {@link returnPlan}). El correo «Te devolvemos» sale cuando Stripe CONFIRMA (`mailReturned`), no al pedirla.
   */
  async maybeReturnBalance(customerId: string, txnKey: string): Promise<string> {
    const order = await this.prisma.order.findFirst({
      where: { stripeCustomerId: customerId },
      select: { id: true, orderNumber: true, userId: true, guestEmail: true, locale: true, status: true, stripePaymentIntentId: true, speiReceivedCents: true, paymentExpiresAt: true },
    });
    if (!order) return 'no_order';
    if ((await this.returnPlan(this.prisma, customerId, null)).frozen) return 'frozen';
    if (order.status === 'pending' && order.stripePaymentIntentId) {
      try {
        const read = await this.stripe.retrieveSpeiPayment(order.stripePaymentIntentId);
        if (read.status === 'requires_action' || read.status === 'processing') return 'open_pi';
      } catch {
        return 'unknown'; // ante la duda no se devuelve dinero que quizá deba pagar el pedido; la barrida diaria lo retoma
      }
    }
    const outcome = await this.prisma.$transaction(
      async (tx): Promise<{ kind: 'row'; id: string; mail: SpeiReturnMail | null } | { kind: 'none' | 'frozen' | 'nothing_to_return' | 'in_flight_or_duplicate' }> => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SPEI_RETURN_NAMESPACE}::int, hashtext(${customerId}))`;
        // El saldo se lee DENTRO del candado: lo que otro evento ya devolvió ya no está ahí, y nadie devuelve el mismo dinero dos veces.
        // Una lectura FALLIDA no es saldo 0: no devuelve nada y, sobre todo, no baja el piso congelado (I-3).
        const balance = await this.stripe.getCustomerCashBalanceCents(customerId).catch(() => null);
        if (balance === null) return { kind: 'none' };
        let plan = await this.returnPlan(tx, customerId, Math.max(0, balance));
        if (plan.frozen) return balance <= 0 ? { kind: 'none' } : { kind: 'frozen' };
        // I-3: el piso `frozenCents` nunca supera el saldo REAL leído aquí: si Stripe ya tiene menos (el saldo salió o se vació), el piso baja a ese saldo
        // y lo que llegue después por encima de él se devuelve normal. Se deja rastro en el log.
        if (plan.floor && balance < plan.floor.cents) {
          const lowered = Math.max(0, balance);
          const lowerRes = await tx.speiBalanceReturn.updateMany({ where: { id: plan.floor.id, frozenCents: { gt: lowered } }, data: { frozenCents: lowered } });
          // B-2: la bajada se audita en la MISMA transacción (valor anterior, nuevo, Customer, fila).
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
        // M-7: `frozen` solo si de verdad hay saldo congelado; sin nada que devolver, su propio nombre.
        if (plan.cents <= 0) return { kind: plan.inFlight ? 'in_flight_or_duplicate' : 'nothing_to_return' };
        const reason: SpeiReturnReason = order.status === 'settled' ? 'excess' : order.status === 'failed' ? (order.speiReceivedCents > 0 ? 'partial_expired' : 'late') : 'orphan';
        let created: { id: string };
        try {
          created = await tx.speiBalanceReturn.create({
            data: { stripeCustomerId: customerId, stripeTxnId: txnKey, amountCents: plan.cents, orderId: order.id, reason },
            select: { id: true },
          });
        } catch (e) {
          if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { kind: 'in_flight_or_duplicate' };
          throw e;
        }
        // SPEI-RACE-DEVOLUCION: la llamada a Stripe va DENTRO del mismo candado que leyó el saldo y creó la fila. Si saliera antes de soltarlo, un
        // 2.º evento leería el saldo viejo (Stripe aún no lo bajó) con la fila ya fuera de `pending` y crearía una 2.ª fila por el mismo dinero.
        // Cota de tiempo: lectura de saldo + devolución = 2 × (3 intentos × 8 s) = 48 s < `timeout` 60 s (ver `StripeService.TIMEOUT_MS`).
        const mail = await this.requestReturn(tx, created.id, new Date());
        return { kind: 'row', id: created.id, mail };
      },
      { maxWait: 10_000, timeout: 60_000 },
    );
    if (outcome.kind !== 'row') return outcome.kind;
    if (outcome.mail) await this.mailReturned(outcome.mail); // el correo sale con el candado ya soltado
    return 'returning';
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
    if (!row || row.status !== 'pending' || row.stripeRefundId) return null;
    try {
      const r = await this.stripe.createBalanceReturn({
        customerId: row.stripeCustomerId,
        amountCents: row.amountCents,
        idempotencyKey: `spei-return-${row.stripeTxnId}`,
        metadata: { speiReturnId: row.id, ...(row.orderId ? { orderId: row.orderId } : {}) },
      });
      const status = r.status === 'succeeded' ? 'returned' : r.status === 'failed' || r.status === 'canceled' ? 'quarantine' : 'pending';
      const won = await db.speiBalanceReturn.updateMany({
        where: { id: row.id, status: 'pending' },
        data: { stripeRefundId: r.id, status, ...(status === 'quarantine' ? { reason: 'refund_failed' } : {}) },
      });
      return status === 'returned' && won.count === 1 ? row : null;
    } catch (e) {
      const attempts = row.attempts + 1;
      const code = (e as { code?: unknown })?.code;
      this.logger.warn(`spei-balance-return: intento ${attempts} falló para ${row.id} (${typeof code === 'string' ? code : e instanceof Error ? e.name : 'error'})`);
      if (attempts >= SPEI_RETURN_MAX_ATTEMPTS) {
        await db.speiBalanceReturn.updateMany({ where: { id: row.id, status: 'pending' }, data: { attempts, status: 'quarantine', reason: 'retries_exhausted' } });
        this.logger.error(`spei.quarantine: devolución ${row.id} agotó ${attempts} intentos (${row.amountCents}c); devolver fuera de Stripe`);
      } else {
        const wait = SPEI_RETURN_BACKOFF_MIN[attempts - 1] * 60_000;
        await db.speiBalanceReturn.updateMany({ where: { id: row.id, status: 'pending' }, data: { attempts, nextAttemptAt: new Date(now.getTime() + wait) } });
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
      const won = await this.prisma.speiBalanceReturn.updateMany({ where: { id: row.id, status: 'pending' }, data: { status: 'returned', stripeRefundId: refund.id } });
      if (won.count === 1) await this.mailReturned(row);
    } else if (refund.status === 'failed' || refund.status === 'canceled') {
      // El dinero vuelve a NUESTRO saldo de Stripe: cuarentena visible y devolución fuera de Stripe (P-SPEI-2).
      const q = await this.prisma.speiBalanceReturn.updateMany({ where: { id: row.id, status: 'pending' }, data: { status: 'quarantine', stripeRefundId: refund.id, reason: 'refund_failed' } });
      if (q.count === 1) this.logger.error(`spei.quarantine: refund ${refund.id} ${refund.status}; devolver ${row.amountCents}c fuera de Stripe`);
    } else if (!row.stripeRefundId) {
      await this.prisma.speiBalanceReturn.updateMany({ where: { id: row.id, status: 'pending', stripeRefundId: null }, data: { stripeRefundId: refund.id } });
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

  /** Reintenta las devoluciones con backoff vencido y concilia las que esperan un `refund.updated` perdido. */
  async drainReturns(now = new Date()): Promise<{ retried: number; reconciled: number }> {
    const due = await this.prisma.speiBalanceReturn.findMany({ where: { status: 'pending', stripeRefundId: null, nextAttemptAt: { lte: now } }, orderBy: { nextAttemptAt: 'asc' }, take: 50, select: { id: true } });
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

  /** Diario 04:30 UTC: recorre los Customers SPEI recientes y dispara la regla 9 (saldo ≠ 0 sin PI abierto). */
  async dailyBalanceScan(now = new Date()): Promise<{ scanned: number; returning: number }> {
    const since = new Date(now.getTime() - 100 * 86_400_000);
    const rows = await this.prisma.order.findMany({ where: { paymentMethod: 'spei', stripeCustomerId: { not: null }, createdAt: { gte: since } }, select: { stripeCustomerId: true }, take: 500, orderBy: { createdAt: 'desc' } });
    const day = now.toISOString().slice(0, 10);
    let returning = 0;
    const seen = new Set<string>();
    for (const { stripeCustomerId } of rows) {
      if (!stripeCustomerId || seen.has(stripeCustomerId)) continue;
      seen.add(stripeCustomerId);
      try {
        if ((await this.maybeReturnBalance(stripeCustomerId, `scan:${stripeCustomerId}:${day}`)) === 'returning') returning += 1;
      } catch (e) {
        this.logger.error(`spei-balance-return: el barrido de ${stripeCustomerId} falló (${e instanceof Error ? e.name : 'error'})`);
      }
    }
    return { scanned: seen.size, returning };
  }

  /** Recordatorios a 24 h y 6 h antes de vencer. Idempotente por pedido y escalón (`OrderNotice`). */
  async sendReminders(now = new Date()): Promise<{ sent: number }> {
    const horizon = new Date(now.getTime() + SPEI_REMINDER_HOURS[0] * 3_600_000);
    const orders = await this.prisma.order.findMany({
      where: { paymentMethod: 'spei', status: 'pending', paymentExpiresAt: { gt: now, lte: horizon } },
      select: { id: true, orderNumber: true, userId: true, guestEmail: true, locale: true, paymentExpiresAt: true, stripePaymentIntentId: true, fulfillment: true },
      take: 200,
    });
    let sent = 0;
    for (const o of orders) {
      const left = (o.paymentExpiresAt as Date).getTime() - now.getTime();
      const stage: 24 | 6 = left <= 6 * 3_600_000 ? 6 : 24;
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
    await this.mail.sendExpired(order, order.speiReceivedCents);
    if (order.stripeCustomerId) await this.maybeReturnBalance(order.stripeCustomerId, `exp:${order.id}`).catch((e: unknown) => this.logger.error(`spei: devolución tras vencer falló (${e instanceof Error ? e.name : 'error'})`));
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
