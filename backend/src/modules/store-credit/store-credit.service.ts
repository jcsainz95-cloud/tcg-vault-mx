/**
 * StoreCreditService — 💰 EL ÚNICO que mueve el saldo de crédito en tienda (docs/API_CONTRACT_CREDITO_TIENDA.md §2-§5).
 *
 * ## Cómo se usa (B1-B3)
 * Importa `StoreCreditModule` e inyecta este servicio. Todo método que MUEVE saldo recibe como primer argumento la `tx` del
 * llamador (`prisma.$transaction(async (tx) => …)` o `runSerializable`); pasarle el `PrismaService` lanza. El movimiento
 * commitea o revierte junto con lo que lo causó. ⛔ Ningún otro código escribe `StoreCreditAccount`, `StoreCreditHold`,
 * `StoreCreditEntry` ni `Order.creditAppliedCents`.
 *
 * | Método    | Cuándo                                              | Saldo | Entrada      | Llave                                  |
 * |-----------|-----------------------------------------------------|-------|--------------|----------------------------------------|
 * | `grant`   | pagar una solicitud de venta en crédito (§3)        |  +X   | `abono`      | `buylist:<sellRequestId>`              |
 * | `hold`    | crear la sesión de checkout (§2.1)                  |  −X   | `apartado`   | `hold:<orderId>`                       |
 * | `consume` | liquidar la orden / contracargo                     |   0   | `consumo`    | `consume:<orderId>`                    |
 * | `release` | `pending → failed`, reembolso de orden sin liquidar |  +X   | `liberacion` | `release:<orderId>:<n>`                |
 * | `rehold`  | pago tardío con apartado `released`                 |  −X   | `apartado`   | `rehold:<orderId>:<n>`                 |
 * | `refund`  | reembolso (§4)                                      |  +X   | `devolucion` | la da el llamador (`storeCreditKeys`)  |
 * | `adjust`  | ajuste del súper-admin / baja de cuenta             |  ±X   | `ajuste`     | `adjust:<clientRequestId>`             |
 *
 * ## Garantías
 * - **Saldo nunca negativo**: candado de fila de la cuenta (`FOR UPDATE`) + `updateMany` condicionado + CHECK en BD.
 * - **Idempotente**: la llave se comprueba YA con el candado; repetirla devuelve `applied: false` sin mover nada. La misma
 *   llave con otro usuario o tipo (o, en `adjust`, otro importe) ⇒ `409 IDEMPOTENCY_CONFLICT`.
 * - **Orden de candados**: primero las filas del llamador (`Order`, `SellRequest`…), DESPUÉS la cuenta.
 * - Los rechazos son excepciones (`BusinessException`): revierten la `tx` entera del llamador.
 *   `422 STORE_CREDIT_INSUFFICIENT {balanceCents, amountCents}` · `422 STORE_CREDIT_UNAVAILABLE {reason:'frozen'}`.
 * - `frozenAt` impide GASTAR (`hold`, `rehold`); abonos, liberaciones, devoluciones y ajustes siguen entrando.
 *
 * El dinero que se calcula (línea, neto, reparto, mínimo de tarjeta) vive en `common/store-credit.ts`, no aquí.
 */
import { Injectable, Logger } from '@nestjs/common';
import { Prisma, Role, StoreCreditEntry, StoreCreditEntryKind } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { MAX_CENTS } from '../../common/money';
import { runSerializable } from '../../common/serializable-retry';
import { parseStoreCreditConfig, StoreCreditConfig } from '../../common/store-credit';
import { AuditService } from '../audit/audit.service';
import { SettingKey } from '../settings/settings.constants';
import { SettingsService } from '../settings/settings.service';

type Tx = Prisma.TransactionClient;

/** Las llaves de las devoluciones (§4). `mrefund` lleva el id de la PRIMERA manual (la re-emisión hereda). */
export const storeCreditKeys = {
  paymentRefund: (paymentRefundId: string): string => `refund:${paymentRefundId}`,
  manualRefund: (firstManualRefundId: string): string => `mrefund:${firstManualRefundId}`,
  manualRefundReversal: (cancelledManualRefundId: string): string => `mrefund-reversal:${cancelledManualRefundId}`,
  orderRefunded: (orderId: string): string => `order-refunded:${orderId}`,
};

export interface StoreCreditMovement {
  /** `false` ⇒ no se movió nada (llave repetida, estado ya alcanzado o importe 0). */
  applied: boolean;
  entry: StoreCreditEntry | null;
}

export interface StoreCreditHoldMovement extends StoreCreditMovement {
  amountCents: number;
}

export type ConsumeStatus = 'consumed' | 'already_consumed' | 'released' | 'no_hold';

export interface StoreCreditBalance {
  balanceCents: number;
  reservedCents: number;
  frozen: boolean;
}

interface LockedAccount {
  userId: string;
  balanceCents: number;
  frozenAt: Date | null;
}

interface EntryData {
  kind: StoreCreditEntryKind;
  amountCents: number;
  idempotencyKey: string;
  orderId?: string | null;
  sellRequestId?: string | null;
  paymentRefundId?: string | null;
  manualRefundId?: string | null;
  reason?: string | null;
  actorUserId?: string | null;
}

@Injectable()
export class StoreCreditService {
  private readonly logger = new Logger(StoreCreditService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  /** Los tres diales (§5), cerrando en falso. Pasa la `tx` para leer dentro de la transacción que decide. */
  async getConfig(db?: Tx): Promise<StoreCreditConfig> {
    const [enabled, bonusPct, scope] = await Promise.all([
      this.settings.get(SettingKey.STORE_CREDIT_ENABLED, db),
      this.settings.get(SettingKey.STORE_CREDIT_BONUS_PCT, db),
      this.settings.get(SettingKey.STORE_CREDIT_SCOPE, db),
    ]);
    return parseStoreCreditConfig({ enabled, bonusPct, scope });
  }

  // ── Movimientos (siempre dentro de la tx del llamador) ──────────────────────────────────────────────

  /** §3 — abona lo de una solicitud pagada en crédito. Neto 0 ⇒ sin entrada. */
  async grant(
    tx: Tx,
    input: { userId: string; sellRequestId: string; amountCents: number; actorUserId: string },
  ): Promise<StoreCreditMovement> {
    this.assertAmount(tx, input.amountCents, { allowZero: true });
    if (input.amountCents === 0) return { applied: false, entry: null };
    const account = await this.lockAccount(tx, input.userId);
    const key = `buylist:${input.sellRequestId}`;
    const prior = await this.priorEntry(tx, key, input.userId, 'abono');
    if (prior) return { applied: false, entry: prior };
    const entry = await this.move(tx, account, {
      kind: 'abono',
      amountCents: input.amountCents,
      idempotencyKey: key,
      sellRequestId: input.sellRequestId,
      actorUserId: input.actorUserId,
    });
    return { applied: true, entry };
  }

  /**
   * §2.1 — aparta `amountCents` para una orden YA insertada en esta `tx` y escribe `Order.creditAppliedCents`.
   * Repetir con el mismo importe y apartado vigente ⇒ `applied:false`; con otro importe o estado ⇒ `409`.
   */
  async hold(tx: Tx, input: { userId: string; orderId: string; amountCents: number }): Promise<StoreCreditHoldMovement> {
    const { userId, orderId, amountCents } = input;
    this.assertAmount(tx, amountCents, { positive: true });
    const account = await this.lockAccount(tx, userId);
    const existing = await tx.storeCreditHold.findUnique({ where: { orderId } });
    if (existing) {
      if (existing.userId === userId && existing.amountCents === amountCents && existing.status === 'reserved') {
        return { applied: false, entry: null, amountCents };
      }
      throw BusinessException.conflict('IDEMPOTENCY_CONFLICT', 'This order already has a different store credit hold');
    }
    this.assertSpendable(account, amountCents);
    const { count } = await tx.order.updateMany({
      where: { id: orderId, userId, creditAppliedCents: { in: [0, amountCents] } },
      data: { creditAppliedCents: amountCents },
    });
    if (count !== 1) throw BusinessException.conflict('IDEMPOTENCY_CONFLICT', 'The order does not accept this store credit hold');
    await tx.storeCreditHold.create({ data: { orderId, userId, amountCents } });
    const entry = await this.move(tx, account, { kind: 'apartado', amountCents: -amountCents, idempotencyKey: `hold:${orderId}`, orderId });
    return { applied: true, entry, amountCents };
  }

  /**
   * §2.1 — `reserved → consumed` (settle; y contracargo de un apartado vivo). No toca el saldo.
   * ⚠️ `released` significa PAGO TARDÍO: el llamador debe `rehold` y volver a `consume` en la misma `tx`.
   */
  async consume(tx: Tx, input: { orderId: string }): Promise<{ status: ConsumeStatus; amountCents: number }> {
    const locked = await this.lockHold(tx, input.orderId);
    if (!locked) return { status: 'no_hold', amountCents: 0 };
    const { hold, account } = locked;
    if (hold.status === 'consumed') return { status: 'already_consumed', amountCents: hold.amountCents };
    if (hold.status === 'released') return { status: 'released', amountCents: hold.amountCents };
    await this.flipHold(tx, input.orderId, 'reserved', { status: 'consumed', consumedAt: new Date() });
    await this.move(tx, account, { kind: 'consumo', amountCents: 0, idempotencyKey: `consume:${input.orderId}`, orderId: input.orderId });
    return { status: 'consumed', amountCents: hold.amountCents };
  }

  /**
   * §2.1 — `reserved → released` y devuelve el importe al saldo. Sin apartado, o ya liberado o consumido ⇒ `applied:false`.
   * `Order.creditAppliedCents` NO se borra (registro de lo que pidió la orden; `rehold` lo usa).
   */
  async release(tx: Tx, input: { orderId: string }): Promise<StoreCreditHoldMovement> {
    const locked = await this.lockHold(tx, input.orderId);
    if (!locked) return { applied: false, entry: null, amountCents: 0 };
    const { hold, account } = locked;
    if (hold.status !== 'reserved') return { applied: false, entry: null, amountCents: hold.amountCents };
    await this.flipHold(tx, input.orderId, 'reserved', { status: 'released', releasedAt: new Date() });
    const entry = await this.move(tx, account, {
      kind: 'liberacion',
      amountCents: hold.amountCents,
      idempotencyKey: `release:${input.orderId}:${await this.releaseCount(tx, input.orderId)}`,
      orderId: input.orderId,
    });
    return { applied: true, entry, amountCents: hold.amountCents };
  }

  /**
   * §2.1 — pago tardío: `released → reserved` por el mismo importe. Sin saldo (o congelada) LANZA: la `tx` del settle
   * revierte, la orden sigue `failed` y el llamador devuelve sola la parte de tarjeta. Ya `reserved` ⇒ `applied:false`.
   */
  async rehold(tx: Tx, input: { orderId: string }): Promise<StoreCreditHoldMovement> {
    const locked = await this.lockHold(tx, input.orderId);
    if (!locked) return { applied: false, entry: null, amountCents: 0 };
    const { hold, account } = locked;
    if (hold.status !== 'released') return { applied: false, entry: null, amountCents: hold.amountCents };
    this.assertSpendable(account, hold.amountCents);
    await this.flipHold(tx, input.orderId, 'released', { status: 'reserved', releasedAt: null });
    const entry = await this.move(tx, account, {
      kind: 'apartado',
      amountCents: -hold.amountCents,
      idempotencyKey: `rehold:${input.orderId}:${await this.releaseCount(tx, input.orderId)}`,
      orderId: input.orderId,
    });
    return { applied: true, entry, amountCents: hold.amountCents };
  }

  /**
   * §4 — devuelve crédito por un reembolso. El importe es el `creditCents` que dio `splitRefundCents`; 0 ⇒ sin entrada.
   * ⛔ No topa contra lo consumido (la compensación de «Por reponer» lo supera): el tope es del reparto.
   */
  async refund(
    tx: Tx,
    input: {
      userId: string;
      amountCents: number;
      idempotencyKey: string;
      orderId?: string | null;
      paymentRefundId?: string | null;
      manualRefundId?: string | null;
      actorUserId?: string | null;
    },
  ): Promise<StoreCreditMovement> {
    this.assertAmount(tx, input.amountCents, { allowZero: true });
    if (input.amountCents === 0) return { applied: false, entry: null };
    const account = await this.lockAccount(tx, input.userId);
    const prior = await this.priorEntry(tx, input.idempotencyKey, input.userId, 'devolucion');
    if (prior) return { applied: false, entry: prior };
    if (input.orderId) {
      const order = await tx.order.findUnique({ where: { id: input.orderId }, select: { userId: true } });
      if (order?.userId !== input.userId) throw new Error(`store-credit: la orden ${input.orderId} no es de la cuenta a la que se devuelve`);
    }
    const entry = await this.move(tx, account, {
      kind: 'devolucion',
      amountCents: input.amountCents,
      idempotencyKey: input.idempotencyKey,
      orderId: input.orderId ?? null,
      paymentRefundId: input.paymentRefundId ?? null,
      manualRefundId: input.manualRefundId ?? null,
      actorUserId: input.actorUserId ?? null,
    });
    return { applied: true, entry };
  }

  /**
   * SC-4 — retira el crédito que abonó una devolución manual que se cancela: entrada `devolucion` NEGATIVA. Si el saldo
   * disponible no alcanza ⇒ `409 STORE_CREDIT_ALREADY_SPENT` (revierte la cancelación entera).
   */
  async reverseRefund(
    tx: Tx,
    input: { userId: string; amountCents: number; manualRefundId: string; orderId: string; paymentRefundId?: string | null; actorUserId: string },
  ): Promise<StoreCreditMovement> {
    this.assertAmount(tx, input.amountCents, { allowZero: true });
    if (input.amountCents === 0) return { applied: false, entry: null };
    const account = await this.lockAccount(tx, input.userId);
    const key = storeCreditKeys.manualRefundReversal(input.manualRefundId);
    const prior = await this.priorEntry(tx, key, input.userId, 'devolucion');
    if (prior) return { applied: false, entry: prior };
    if (account.balanceCents < input.amountCents) {
      throw BusinessException.conflict('STORE_CREDIT_ALREADY_SPENT', 'The store credit of this refund was already used', {
        creditCents: input.amountCents,
        balanceCents: account.balanceCents,
      });
    }
    const entry = await this.move(tx, account, {
      kind: 'devolucion',
      amountCents: -input.amountCents,
      idempotencyKey: key,
      orderId: input.orderId,
      paymentRefundId: input.paymentRefundId ?? null,
      manualRefundId: input.manualRefundId,
      actorUserId: input.actorUserId,
    });
    return { applied: true, entry };
  }

  /** Ajuste manual (±). Nunca deja saldo negativo. */
  async adjust(
    tx: Tx,
    input: { userId: string; amountCents: number; reason: string; clientRequestId: string; actorUserId: string },
  ): Promise<StoreCreditMovement> {
    this.assertAmount(tx, input.amountCents, { nonZero: true });
    const account = await this.lockAccount(tx, input.userId);
    const key = `adjust:${input.clientRequestId.toLowerCase()}`;
    const prior = await this.priorEntry(tx, key, input.userId, 'ajuste', input.amountCents);
    if (prior) return { applied: false, entry: prior };
    if (account.balanceCents + input.amountCents < 0) this.insufficient(account, -input.amountCents);
    const entry = await this.move(tx, account, {
      kind: 'ajuste',
      amountCents: input.amountCents,
      idempotencyKey: key,
      reason: input.reason,
      actorUserId: input.actorUserId,
    });
    return { applied: true, entry };
  }

  /**
   * §2.2 (a)/(c) — cuadra cada saldo con el libro. Manda el libro; si su suma fuera negativa la cuenta se congela (no gasta).
   * Deja bitácora y `logger.error` por cada descuadre.
   */
  async reconcileAccounts(now = new Date()): Promise<{ corrected: number; frozen: number }> {
    const off = await this.prisma.$queryRaw<{ userId: string }[]>`
      SELECT a."userId" FROM "StoreCreditAccount" a
      LEFT JOIN (SELECT "userId", SUM("amountCents") AS s FROM "StoreCreditEntry" GROUP BY "userId") e ON e."userId" = a."userId"
      WHERE a."balanceCents" <> COALESCE(e.s, 0)`;
    let corrected = 0;
    let frozen = 0;
    for (const { userId } of off) {
      await this.prisma.$transaction(async (tx) => {
        const account = await this.lockAccount(tx, userId);
        const sum = (await tx.storeCreditEntry.aggregate({ where: { userId }, _sum: { amountCents: true } }))._sum.amountCents ?? 0;
        if (sum === account.balanceCents || (sum < 0 && account.frozenAt && account.balanceCents === 0)) return;
        const data = sum < 0 ? { balanceCents: 0, frozenAt: account.frozenAt ?? now } : { balanceCents: sum };
        await tx.storeCreditAccount.update({ where: { userId }, data });
        if (sum < 0) frozen += 1;
        else corrected += 1;
        this.logger.error(`store-credit: descuadre de la cuenta ${userId} (saldo ${account.balanceCents}, libro ${sum})${sum < 0 ? '; CONGELADA' : '; corregido al libro'}`);
        await this.audit.log(
          { actorUserId: null, actorRole: null, action: 'store_credit.reconcile_mismatch', entityType: 'User', entityId: userId, after: { balanceCents: account.balanceCents, ledgerCents: sum } },
          tx,
        );
      });
    }
    return { corrected, frozen };
  }

  // ── Baja de cuenta (§7) ─────────────────────────────────────────────────────────────────────────────

  /** `409 STORE_CREDIT_BALANCE_PRESENT` si hay apartado vivo, o saldo sin renuncia. */
  assertClosable(balance: { balanceCents: number; reservedCents: number }, forfeit: boolean): void {
    const { balanceCents, reservedCents } = balance;
    if (reservedCents > 0 || (balanceCents > 0 && !forfeit)) {
      throw BusinessException.conflict('STORE_CREDIT_BALANCE_PRESENT', 'The account still has store credit', { balanceCents, reservedCents });
    }
  }

  /** En la tx de la baja: candado de la cuenta, relectura y, con renuncia, `ajuste` a 0 (auditado). */
  async closeForDeletion(tx: Tx, input: { userId: string; actorUserId: string; forfeit: boolean }): Promise<void> {
    this.assertAmount(tx, 0, { allowZero: true });
    const account = await this.lockAccount(tx, input.userId);
    const { reservedCents } = await this.getBalance(input.userId, tx);
    this.assertClosable({ balanceCents: account.balanceCents, reservedCents }, input.forfeit);
    if (account.balanceCents === 0) return;
    await this.move(tx, account, {
      kind: 'ajuste',
      amountCents: -account.balanceCents,
      idempotencyKey: `adjust:account-deletion:${input.userId}`,
      reason: 'baja de cuenta',
      actorUserId: input.actorUserId,
    });
    await this.audit.log(
      {
        actorUserId: input.actorUserId,
        actorRole: Role.super_admin,
        action: 'user.store_credit.adjust',
        entityType: 'User',
        entityId: input.userId,
        after: { amountCents: -account.balanceCents, balanceCents: 0, reason: 'baja de cuenta' },
      },
      tx,
    );
  }

  // ── Lecturas y endpoints (§6) ───────────────────────────────────────────────────────────────────────

  async getBalance(userId: string, db: Tx = this.prisma): Promise<StoreCreditBalance> {
    const [account, held] = await Promise.all([
      db.storeCreditAccount.findUnique({ where: { userId }, select: { balanceCents: true, frozenAt: true } }),
      db.storeCreditHold.aggregate({ where: { userId, status: 'reserved' }, _sum: { amountCents: true } }),
    ]);
    return {
      balanceCents: account?.balanceCents ?? 0,
      reservedCents: held._sum.amountCents ?? 0,
      frozen: account?.frozenAt != null,
    };
  }

  /** `GET /users/me/store-credit`: sin motivo ni actor. */
  async myStatement(userId: string, page: number, pageSize: number) {
    const { balance, rows, total } = await this.statement(userId, page, pageSize);
    return {
      ...balance,
      data: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        amountCents: r.amountCents,
        createdAt: r.createdAt,
        orderNumber: r.order?.orderNumber ?? null,
        sellRequestId: r.sellRequestId,
      })),
      page,
      pageSize,
      total,
    };
  }

  /** `GET /admin/users/:id/store-credit`: con motivo y actor. `404` si no existe la cuenta de usuario. */
  async adminStatement(userId: string, page: number, pageSize: number) {
    await this.requireUser(userId, this.prisma);
    const { balance, rows, total } = await this.statement(userId, page, pageSize);
    return { ...balance, data: await this.adminRows(rows), page, pageSize, total };
  }

  async adminAdjust(
    userId: string,
    input: { amountCents: number; reason: string; clientRequestId: string },
    actor: { id: string; role: Role },
  ) {
    const res = await runSerializable(
      this.prisma,
      async (tx) => {
        const user = await this.requireUser(userId, tx);
        // A una cuenta dada de baja solo se le puede quitar saldo.
        if (user.status === 'deleted' && input.amountCents > 0) throw BusinessException.notFound();
        const movement = await this.adjust(tx, { userId, actorUserId: actor.id, ...input });
        if (movement.applied) {
          await this.audit.log(
            {
              actorUserId: actor.id,
              actorRole: actor.role,
              action: 'user.store_credit.adjust',
              entityType: 'User',
              entityId: userId,
              after: { amountCents: input.amountCents, balanceCents: movement.entry?.balanceAfterCents, reason: input.reason },
            },
            tx,
          );
        }
        return { movement, balance: await this.getBalance(userId, tx) };
      },
      { label: 'store-credit.adjust' },
    );
    const [entry] = await this.adminRows([{ ...res.movement.entry!, order: null }]);
    return { ...res.balance, applied: res.movement.applied, entry };
  }

  /** `GET /admin/store-credit/summary`. `outstanding` = disponible + apartado (la deuda de la tienda). */
  async summary() {
    const [accounts, frozenAccounts, available, reserved] = await this.prisma.$transaction(
      [
        this.prisma.storeCreditAccount.count(),
        this.prisma.storeCreditAccount.count({ where: { frozenAt: { not: null } } }),
        this.prisma.storeCreditAccount.aggregate({ _sum: { balanceCents: true } }),
        this.prisma.storeCreditHold.aggregate({ where: { status: 'reserved' }, _sum: { amountCents: true } }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    const availableCents = available._sum.balanceCents ?? 0;
    const reservedCents = reserved._sum.amountCents ?? 0;
    return { outstandingCents: availableCents + reservedCents, availableCents, reservedCents, accounts, frozenAccounts };
  }

  // ── Internos ────────────────────────────────────────────────────────────────────────────────────────

  private async statement(userId: string, page: number, pageSize: number) {
    const [balance, rows, total] = await Promise.all([
      this.getBalance(userId),
      this.prisma.storeCreditEntry.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { order: { select: { orderNumber: true } } },
      }),
      this.prisma.storeCreditEntry.count({ where: { userId } }),
    ]);
    return { balance, rows, total };
  }

  private async adminRows(rows: (StoreCreditEntry & { order: { orderNumber: string | null } | null })[]) {
    const ids = [...new Set(rows.map((r) => r.actorUserId).filter((x): x is string => x != null))];
    const actors = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const names = new Map(actors.map((a) => [a.id, a.name]));
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      amountCents: r.amountCents,
      balanceAfterCents: r.balanceAfterCents,
      createdAt: r.createdAt,
      orderNumber: r.order?.orderNumber ?? null,
      sellRequestId: r.sellRequestId,
      reason: r.reason,
      actor: r.actorUserId ? { userId: r.actorUserId, name: names.get(r.actorUserId) ?? null } : null,
    }));
  }

  private async requireUser(userId: string, db: Tx) {
    const user = await db.user.findUnique({ where: { id: userId }, select: { status: true, role: true } });
    if (!user || user.role === Role.supplier) throw BusinessException.notFound();
    return user;
  }

  private assertAmount(tx: Tx, amount: number, rule: { positive?: boolean; allowZero?: boolean; nonZero?: boolean }): void {
    // Fuera de una transacción el candado de la cuenta se soltaría al instante: es un defecto del llamador.
    if (typeof (tx as unknown as { $transaction?: unknown }).$transaction === 'function') {
      throw new Error('store-credit: se requiere la transacción del llamador, no el cliente de Prisma');
    }
    const ok =
      Number.isInteger(amount) &&
      Math.abs(amount) <= MAX_CENTS &&
      (rule.nonZero ? amount !== 0 : rule.positive ? amount > 0 : amount >= 0);
    if (!ok) throw new Error(`store-credit: importe inválido (${amount})`);
  }

  /** Crea la cuenta si falta y toma su candado de fila: serializa todos los movimientos de un usuario. */
  private async lockAccount(tx: Tx, userId: string): Promise<LockedAccount> {
    await tx.storeCreditAccount.createMany({ data: [{ userId }], skipDuplicates: true });
    const rows = await tx.$queryRaw<LockedAccount[]>`
      SELECT "userId", "balanceCents", "frozenAt" FROM "StoreCreditAccount" WHERE "userId" = ${userId} FOR UPDATE`;
    return rows[0];
  }

  /** El apartado de la orden, leído YA con el candado de su cuenta. */
  private async lockHold(tx: Tx, orderId: string) {
    this.assertAmount(tx, 0, { allowZero: true });
    const found = await tx.storeCreditHold.findUnique({ where: { orderId }, select: { userId: true } });
    if (!found) return null;
    const account = await this.lockAccount(tx, found.userId);
    const hold = await tx.storeCreditHold.findUniqueOrThrow({ where: { orderId } });
    return { hold, account };
  }

  private async flipHold(tx: Tx, orderId: string, from: 'reserved' | 'released', data: Prisma.StoreCreditHoldUpdateManyMutationInput) {
    const { count } = await tx.storeCreditHold.updateMany({ where: { orderId, status: from }, data });
    if (count !== 1) throw BusinessException.conflict('CONFLICT', 'The store credit hold changed, try again');
  }

  /** Ciclos de liberación ya escritos de la orden: distingue las llaves de un apartado que se libera y se reaparta. */
  private releaseCount(tx: Tx, orderId: string): Promise<number> {
    return tx.storeCreditEntry.count({ where: { orderId, kind: 'liberacion' } });
  }

  private async priorEntry(tx: Tx, key: string, userId: string, kind: StoreCreditEntryKind, amountCents?: number) {
    const prior = await tx.storeCreditEntry.findUnique({ where: { idempotencyKey: key } });
    if (!prior) return null;
    if (prior.userId !== userId || prior.kind !== kind || (amountCents !== undefined && prior.amountCents !== amountCents)) {
      throw BusinessException.conflict('IDEMPOTENCY_CONFLICT', 'This key was already used for a different store credit movement');
    }
    return prior;
  }

  private insufficient(account: LockedAccount, amountCents: number): never {
    throw BusinessException.validation('STORE_CREDIT_INSUFFICIENT', 'Not enough store credit', {
      balanceCents: account.balanceCents,
      amountCents,
    });
  }

  private assertSpendable(account: LockedAccount, amountCents: number): void {
    if (account.frozenAt) {
      throw BusinessException.validation('STORE_CREDIT_UNAVAILABLE', 'Store credit is frozen for this account', { reason: 'frozen' });
    }
    if (account.balanceCents < amountCents) this.insufficient(account, amountCents);
  }

  /** Mueve el saldo (escritura condicionada) y asienta la entrada. Se llama con la cuenta YA candada. */
  private async move(tx: Tx, account: LockedAccount, data: EntryData): Promise<StoreCreditEntry> {
    const delta = data.amountCents;
    const after = account.balanceCents + delta;
    if (after > MAX_CENTS) throw BusinessException.validation('AMOUNT_TOO_LARGE', 'Store credit balance would be too large');
    if (delta !== 0) {
      const { count } = await tx.storeCreditAccount.updateMany({
        where: { userId: account.userId, balanceCents: delta < 0 ? { gte: -delta } : { lte: MAX_CENTS - delta } },
        data: { balanceCents: { increment: delta } },
      });
      if (count !== 1) this.insufficient(account, Math.abs(delta));
    }
    // PROJECTION-EXEMPT: fila interna para el llamador (B1-B3); los endpoints la proyectan (`myStatement`, `adminRows`).
    return tx.storeCreditEntry.create({ data: { ...data, userId: account.userId, balanceAfterCents: after } });
  }
}

/** Los movimientos solo usan la `tx` del llamador: esta instancia sirve a las funciones puras de transacción (sin DI). */
const txOnly = new StoreCreditService(undefined as unknown as PrismaService, undefined as unknown as SettingsService, undefined as unknown as AuditService);

/**
 * §2.1 «Liberar» — para quien no tiene DI (`failPendingOrder`, el único escritor de `pending → failed`). Mismo patrón que
 * `releaseOrderRedemption`: los dobles unitarios sin el delegado no tienen apartado que soltar.
 */
export async function releaseOrderStoreCredit(tx: unknown, orderId: string): Promise<void> {
  const db = tx as Partial<Tx>;
  if (!db.storeCreditHold) return;
  await txOnly.release(db as Tx, { orderId });
}
