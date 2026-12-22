/**
 * boveda-acc-db.ts — FIXTURES de §BOVEDA-WA-ACC (docs/API_CONTRACT_BOVEDA_WA_ACC.md) contra Postgres REAL. Propiedad: backend.
 *
 * La COMPRA con cuenta (siempre a bóveda), el settle por webhook firmado, la colocación por HTTP (palomear, preparar, confirmar), el
 * retiro y los reembolsos: todo por los verbos REALES; solo se siembra con Prisma lo que el contrato no da por verbo (clientes,
 * cajón, dirección). Compone `AccDb` (catálogo de accesorios, decks) y `VaultPlacementDb` (clientes y cajones).
 * `cleanup()` deja la BD como estaba, en orden de FK (todas las relaciones nuevas son `Restrict`).
 */
import { E2EHarness, ApiResponse } from './e2e-app';
import { AccDb } from './accessories-b-db';
import { VaultPlacementDb } from './vault-placement-db';
import { E2E_USERS } from '../../../prisma/e2e-fixtures';

export interface Cust {
  user: { id: string; email: string };
  token: string;
}

export class BovedaAccDb {
  readonly acc: AccDb;
  readonly vp: VaultPlacementDb;
  readonly orders = new Set<string>();
  drawer?: { id: string };

  constructor(
    readonly h: E2EHarness,
    readonly run: string,
  ) {
    this.acc = new AccDb(h, run);
    this.vp = new VaultPlacementDb(h, run);
  }

  async init(): Promise<void> {
    await this.acc.init();
    await this.vp.init();
    this.drawer = await this.vp.mkDrawer();
  }

  /** Cliente propio con cuenta (correo verificado, celular y nombre) y su sesión. */
  async customer(tag = 'c'): Promise<Cust> {
    const user = await this.vp.mkUser(`Cliente ${tag}`, 'user', `bwa${tag}`);
    const email = user.email as string;
    await this.address(user.id); // §BOVEDA-DIRECCION: comprar a bóveda exige una dirección utilizable
    const token = await this.h.login(email, E2E_USERS.customer.password);
    return { user: { id: user.id, email }, token };
  }

  // ------------------------------------------------------------------ compra con cuenta

  quote(token: string, json: unknown): Promise<ApiResponse> {
    return this.h.api('POST', '/checkout/quote', { token, json });
  }

  async session(token: string, json: Record<string, unknown>): Promise<ApiResponse> {
    const r = await this.h.api('POST', '/checkout/session', { token, json });
    if (r.body?.orderId) this.orders.add(r.body.orderId);
    return r;
  }

  /** `payment_intent.succeeded` firmado de la sesión de cuenta. `eventId` fijo ⇒ el MISMO evento (reentrega de Stripe). */
  async settle(s: ApiResponse, eventId?: string): Promise<ApiResponse> {
    const total = s.body.breakdown.totalCents as number;
    const r = await this.h.sendStripeWebhook({
      ...(eventId ? { id: eventId } : {}),
      type: 'payment_intent.succeeded',
      data: { object: { id: s.body.stripe.paymentIntentId, object: 'payment_intent', amount: total, amount_received: total, currency: 'mxn' } },
    });
    if (r.status !== 200) throw new Error(`settle ${r.status} ${r.text}`);
    this.h.stripe.chargedByIntent.set(s.body.stripe.paymentIntentId, total);
    return r;
  }

  /** Sesión de cuenta + pago. */
  async paid(c: Cust, json: Record<string, unknown>) {
    const s = await this.session(c.token, json);
    if (s.status !== 201) throw new Error(`session ${s.status} ${s.text}`);
    await this.settle(s);
    return { s, orderId: s.body.orderId as string, total: s.body.breakdown.totalCents as number };
  }

  // ------------------------------------------------------------------ colocación

  placementOf(orderId: string) {
    return this.h.prisma.vaultPlacement.findUniqueOrThrow({ where: { orderId }, include: { accessoryItems: { orderBy: { id: 'asc' } }, items: true } });
  }

  accessoryItems(orderId: string) {
    return this.h.prisma.vaultPlacementAccessoryItem.findMany({ where: { placement: { orderId } }, orderBy: { id: 'asc' } });
  }

  /**
   * Palomea TODO (cartas y accesorios; `missing` = `{ [itemId]: missingQty }` marca esos accesorios faltantes), da por preparado y
   * confirma en el cajón. Devuelve la respuesta de `confirm`.
   */
  async place(orderId: string, missing: Record<string, number> = {}): Promise<ApiResponse> {
    const p = await this.placementOf(orderId);
    for (const it of p.items) await this.expectOk(this.vp.mark(p.id, it.id, 'picked'));
    for (const a of p.accessoryItems) {
      const q = missing[a.id];
      if (a.prepStatus === 'pending') {
        await this.expectOk(this.vp.mark(p.id, a.id, q ? { status: 'missing', missingReason: 'damaged', missingQty: q } : { status: 'picked' }));
      }
    }
    await this.expectOk(this.vp.prepare(p.id));
    return this.vp.confirm(p.id, { locationId: (this.drawer as { id: string }).id });
  }

  // ------------------------------------------------------------------ retiro

  async address(userId: string) {
    return this.h.prisma.address.create({
      data: { userId, recipientName: 'Destinatario BWA', line1: 'Calle 1', neighborhood: 'Centro', city: 'CDMX', state: 'CDMX', postalCode: '01000', country: 'MX', phone: '5500000000' },
    });
  }

  withdrawQuote(token: string, json: unknown): Promise<ApiResponse> {
    return this.h.api('POST', '/shipments/quote', { token, json });
  }

  withdraw(token: string, json: unknown): Promise<ApiResponse> {
    return this.h.api('POST', '/shipments', { token, json });
  }

  async expectOk(p: Promise<ApiResponse>): Promise<ApiResponse> {
    const r = await p;
    if (r.status >= 300) throw new Error(`fixture: ${r.status} ${r.text}`);
    return r;
  }

  // ------------------------------------------------------------------ limpieza

  async cleanup(): Promise<void> {
    const p = this.h.prisma;
    const orderIds = [...this.orders];
    const userIds = this.vp.users;
    const placements = await p.vaultPlacement.findMany({ where: { orderId: { in: orderIds } }, select: { id: true } });
    const pIds = placements.map((x) => x.id);
    const ships = await p.shipmentRequest.findMany({ where: { userId: { in: userIds } }, select: { id: true } });
    const shipIds = ships.map((s) => s.id);
    await p.paymentRefund.deleteMany({ where: { OR: [{ orderId: { in: orderIds } }, { shipmentRequestId: { in: shipIds } }] } });
    await p.shipmentVaultAccessoryLine.deleteMany({ where: { shipmentRequestId: { in: shipIds } } });
    await p.shipmentItem.deleteMany({ where: { shipmentRequestId: { in: shipIds } } });
    await p.shipmentRequest.deleteMany({ where: { id: { in: shipIds } } });
    await p.vaultPlacementAccessoryItem.deleteMany({ where: { placementId: { in: pIds } } });
    await p.auditLog.deleteMany({ where: { entityId: { in: [...pIds, ...shipIds, ...orderIds] } } });
    await p.vaultPlacementItem.deleteMany({ where: { placementId: { in: pIds } } });
    await p.vaultPlacement.deleteMany({ where: { id: { in: pIds } } });
    await p.address.deleteMany({ where: { userId: { in: userIds } } });
    // El `AccDb` borra las órdenes (y sus renglones, piezas y accesorios propios); el `VaultPlacementDb`, clientes y cajones.
    for (const id of orderIds) this.acc.orders.add(id);
    await this.acc.cleanup();
    await this.vp.limpiar();
  }
}
