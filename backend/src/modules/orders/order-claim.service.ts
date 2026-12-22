import { Injectable, Logger } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { assertValidPhone, isValidMxPhone, maskPhone, normalizeMxPhone } from '../users/phone-mx';
import { BusinessException } from '../../common/business.exception';
import { OrderAccessTokenService } from './order-access-token.service';
import { normalizeEmail } from './guest-privacy';
import { UsersService } from '../users/users.service';
import { customerAddressSnapshotOf } from './order-public-status';
import { flatContactOf } from './guest-contact-snapshot';

/** Motivo por el que un pedido no se pudo reclamar (§4-G.9). Parcial-tolerante: no tumba el lote. */
export type ClaimFailureCode = 'ORDER_ALREADY_CLAIMED' | 'CLAIM_EMAIL_MISMATCH' | 'NOT_FOUND';

/**
 * OrderClaimService — reclamo del pedido de invitado (conversión a cuenta, §4-G.9 / ARCHITECTURE
 * §4.21f).
 *
 * PRUEBA DE TITULARIDAD: el **correo verificado** de la sesión. Es exactamente la misma prueba con
 * la que el invitado recibió su enlace; sin ella, registrarse con el correo de un tercero bastaría
 * para quedarse su pedido. El `emailVerified` lo exige el `EmailVerifiedGuard` en el controlador;
 * aquí se compara el correo VERIFICADO de la cuenta (leído por `id`, nunca por correo) contra
 * `Order.guestEmail`.
 *
 * El token NO es prueba alternativa: sirve para LEER, nunca para APROPIARSE.
 */
@Injectable()
export class OrderClaimService {
  private readonly logger = new Logger(OrderClaimService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly tokens: OrderAccessTokenService,
    // ⭐ v1.116 (§4-G.9c): el alta en la libreta es de `users` (⛔ `orders` no escribe `Address`).
    private readonly users: UsersService,
  ) {}

  /** Correo normalizado de la sesión, leído de BD por `id` (no del JWT, que puede ir desfasado). */
  private async sessionEmail(userId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, emailVerified: true },
    });
    // v1.80.9: una cuenta sin correo no tiene nada que reclamar (y el guard ya la paró con ACCOUNT_WITHOUT_EMAIL).
    if (!user || !user.emailVerified || !user.email) return null;
    return normalizeEmail(user.email);
  }

  /**
   * `GET /orders/claimable` — pedidos de invitado SIN reclamar cuyo `guestEmail` == el correo
   * verificado de la sesión. NO es un oráculo: solo informa sobre el correo de quien pregunta y
   * nunca acepta un correo como parámetro.
   *
   * ⭐ v1.116.1 (PT-CHK-1): solo pedidos COBRADOS alguna vez (`settledAt ≠ null`: settled, refunded, chargeback).
   * `POST /checkout/guest/session` es anónimo y acepta cualquier correo: un pedido que nunca se cobró no prueba nada y
   * era el cebo del ataque. ⛔ `POST /orders/claim` NO usa este filtro (la confirmación reclama su pedido aún sin cobro).
   */
  async listClaimable(userId: string) {
    const email = await this.sessionEmail(userId);
    if (!email) return { data: [] };
    const orders = await this.prisma.order.findMany({
      where: { guestEmail: email, userId: null, claimedAt: null, settledAt: { not: null } },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { items: true } } },
    });
    return {
      data: orders.map((o) => ({
        orderId: o.id,
        orderNumber: o.orderNumber ?? '',
        status: o.status,
        totalCents: o.totalCents,
        itemCount: o._count.items,
        createdAt: o.createdAt,
        settledAt: o.settledAt ?? undefined,
      })),
    };
  }

  /**
   * `POST /orders/claim` — vinculación EXPLÍCITA (nunca silenciosa) y de UNA SOLA VEZ.
   *
   * Ganador único por UPDATE condicional:
   *   `UPDATE Order SET userId=:me, claimedAt=now() WHERE id=:id AND userId IS NULL AND guestEmail=:mail`
   * `count===1` gana; `count===0` ⇒ ya reclamado o correo distinto. Cierra la carrera de dos
   * reclamos simultáneos (criterio 55) sin bloqueos ni transacción serializable.
   *
   * Efectos (y SOLO estos, criterio 54): `userId`, `claimedAt`, revocación de TODOS los
   * `OrderAccessToken` del pedido, `AuditLog` y, desde v1.116 (§4-G.9c), la dirección del pedido COBRADO a la
   * libreta, nunca predeterminada (v1.116.1; best-effort, tras todo lo anterior). NO cambia destino, precio, desglose, políticas,
   * estado del pedido ni el estado/propiedad de los items. Un pedido ya enviado se reclama igual.
   */
  async claim(
    actor: { id: string; role: Role },
    orderIds: string[],
    now = new Date(),
    bodyPhone?: unknown,
  ): Promise<{ claimed: string[]; failed: { orderId: string; code: ClaimFailureCode }[]; addressesSaved: number; phoneRequired: false }> {
    const email = await this.sessionEmail(actor.id);
    const claimed: string[] = [];
    const failed: { orderId: string; code: ClaimFailureCode }[] = [];

    // §CELULAR-ALTA (v2 §6.5): una cuenta sin celular válido toma el del pedido que reclama; si ni cuenta ni pedidos lo
    // tienen válido, el cuerpo debe traer `phone` (si no ⇒ 422 PHONE_REQUIRED antes de ligar NADA).
    const me = await this.prisma.user.findUnique({ where: { id: actor.id }, select: { phone: true } });
    const needsPhone = !!me && !isValidMxPhone(me.phone);
    const fallbackPhone = bodyPhone === undefined || bodyPhone === null || bodyPhone === '' ? null : assertValidPhone(bodyPhone);
    if (needsPhone && email) {
      const claimable = await this.prisma.order.findMany({
        where: { id: { in: [...new Set(orderIds)] }, userId: null, guestEmail: email },
        select: { shippingAddressSnapshot: true },
      });
      const hasOrderPhone = claimable.some((o) => normalizeMxPhone((o.shippingAddressSnapshot as { phone?: unknown } | null)?.phone) !== null);
      if (claimable.length > 0 && !hasOrderPhone && fallbackPhone === null) {
        throw BusinessException.validation('PHONE_REQUIRED', 'A valid mobile number is required to claim orders', { field: 'phone' });
      }
    }

    for (const orderId of [...new Set(orderIds)]) {
      const res = email
        ? needsPhone
          ? // La copia del celular va en la MISMA transacción que liga el pedido.
            await this.prisma.$transaction(async (tx) => {
              const r = await tx.order.updateMany({
                where: { id: orderId, userId: null, guestEmail: email },
                data: { userId: actor.id, claimedAt: now },
              });
              if (r.count === 1) await this.copyPhoneInTx(tx, actor, orderId, fallbackPhone);
              return r;
            })
          : await this.prisma.order.updateMany({
              where: { id: orderId, userId: null, guestEmail: email },
              data: { userId: actor.id, claimedAt: now },
            })
        : { count: 0 };

      if (res.count === 1) {
        claimed.push(orderId);
        // Una vez que el pedido tiene una credencial real detrás, dejar puertas sin contraseña
        // abiertas suma riesgo sin aportar nada: el enlace viejo responde 410 (reason CLAIMED).
        await this.tokens.revokeAll(orderId, now);
        await this.audit.log({
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'order.claim',
          entityType: 'Order',
          entityId: orderId,
          after: { claimedAt: now.toISOString() },
        });
        continue;
      }
      failed.push({ orderId, code: await this.failureCodeFor(orderId, email) });
    }
    // ⭐ v1.116 (§4-G.9c): SOLO los ganados, y después de revocar y auditar cada uno.
    const addressesSaved = await this.saveAddresses(actor, claimed);
    return { claimed, failed, addressesSaved, phoneRequired: false };
  }

  /** §CELULAR-ALTA: copia el celular válido del pedido (o el del cuerpo) a la cuenta SOLO si sigue inválido; auditado, enmascarado. */
  private async copyPhoneInTx(
    tx: Prisma.TransactionClient,
    actor: { id: string; role: Role },
    orderId: string,
    fallback: string | null,
  ): Promise<void> {
    const cur = await tx.user.findUnique({ where: { id: actor.id }, select: { phone: true } });
    if (!cur || isValidMxPhone(cur.phone)) return;
    const o = await tx.order.findUnique({ where: { id: orderId }, select: { shippingAddressSnapshot: true } });
    const fromOrder = normalizeMxPhone((o?.shippingAddressSnapshot as { phone?: unknown } | null)?.phone);
    const phone = fromOrder ?? fallback;
    if (!phone) return;
    const r = await tx.user.updateMany({ where: { id: actor.id, phone: cur.phone }, data: { phone } });
    if (r.count !== 1) return;
    await this.audit.log(
      {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'user.phone.backfill',
        entityType: 'User',
        entityId: actor.id,
        after: { source: fromOrder ? 'claim' : 'claim_body', masked: maskPhone(phone), previousMasked: cur.phone ? maskPhone(cur.phone) : null },
      },
      tx,
    );
  }

  /**
   * ⭐ v1.116 (§4-G.9c) — la dirección de cada pedido GANADO pasa a la libreta del usuario, ⭐ v1.116.1 (PT-CHK-1) solo si el
   * pedido está COBRADO en ese instante (`status='settled'`) y nunca como predeterminada (`createAddressFromClaim`). Un ganado
   * sin cobro (`pending`/`failed`/`refunded`/`chargeback`) se reclama igual pero su dirección no entra, ni ahora ni después
   * (D-CLM-56): solo el cobro prueba que alguien pagó por mandar algo ahí. Orden: `createdAt` desc (solo decide cuál se crea si
   * dos comparten lugar). Best-effort: un salto se registra como `ORDER_CLAIM_ADDRESS_SKIPPED reason=invalid|unsettled|error`
   * (⛔ sin la dirección ni el mensaje del error, que podría citarla) y ⛔ no revierte el reclamo ni cambia otra cosa de la
   * respuesta; no se reintenta. Devuelve las filas creadas.
   */
  private async saveAddresses(actor: { id: string; role: Role }, claimed: string[]): Promise<number> {
    if (claimed.length === 0) return 0;
    let orders: Awaited<ReturnType<OrderClaimService['claimedAddresses']>>;
    try {
      orders = await this.claimedAddresses(claimed);
    } catch (err) {
      for (const id of claimed) this.skipped(id, 'error', err);
      return 0;
    }
    let saved = 0;
    for (const o of orders) {
      // §CONTACTO §3.2: un pedido para recoger guarda la dirección anidada; a la libreta va `{recipientName, phone, ...address}`.
      const snapshot = flatContactOf(customerAddressSnapshotOf(o, o.shipmentRequests)) as Prisma.JsonValue;
      if (snapshot == null) continue; // pedido sin envío a domicilio ⇒ nada
      if (o.status !== 'settled') {
        this.skipped(o.id, 'unsettled'); // ⭐ v1.116.1 (PT-CHK-1): sin cobro no hay prueba del domicilio
        continue;
      }
      try {
        const r = await this.users.createAddressFromClaim(actor, o.id, snapshot);
        if (r.created) saved += 1;
        else if (r.reason === 'invalid') this.skipped(o.id, 'invalid');
      } catch (err) {
        this.skipped(o.id, 'error', err);
      }
    }
    return saved;
  }

  /** Pedidos ganados con lo que hace falta para leer su dirección (envíos por `requestedAt` desc, como el seguimiento). */
  private claimedAddresses(ids: string[]) {
    return this.prisma.order.findMany({
      where: { id: { in: ids } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        shippingAddressSnapshot: true,
        shipmentRequests: { orderBy: { requestedAt: 'desc' }, select: { status: true, addressSnapshot: true } },
      },
    });
  }

  /** Log del salto. ⛔ Ni el domicilio ni `err.message` (un error de Prisma puede citar valores): solo el nombre/código. */
  private skipped(orderId: string, reason: 'invalid' | 'unsettled' | 'error', err?: unknown): void {
    const e = err as { name?: unknown; code?: unknown } | undefined;
    const kind = e ? ` error=${typeof e.code === 'string' ? e.code : typeof e.name === 'string' ? e.name : 'unknown'}` : '';
    this.logger.warn(`ORDER_CLAIM_ADDRESS_SKIPPED reason=${reason} orderId=${orderId}${kind}`);
  }

  /** Diagnóstico del fallo. Solo sobre ids que el propio llamante envió (uuids no adivinables). */
  private async failureCodeFor(orderId: string, email: string | null): Promise<ClaimFailureCode> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { userId: true, guestEmail: true },
    });
    if (!order || order.guestEmail == null) return 'NOT_FOUND';
    if (order.userId != null) return 'ORDER_ALREADY_CLAIMED';
    if (email == null || order.guestEmail !== email) return 'CLAIM_EMAIL_MISMATCH';
    return 'NOT_FOUND';
  }
}
