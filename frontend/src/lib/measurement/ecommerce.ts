/**
 * Eventos de comercio de §MKT.H.4 armados desde las formas del contrato (cotización y sesión de
 * checkout). Solo ids canónicos (`measurementItemOf`, `Order.id`), nombre, categoría y montos en pesos con IVA.
 * ⛔ Nunca `orderNumber` (folio que el cliente comparte), correo ni dirección.
 */

import type { BreakdownDTO, OrderItemPreview, QuoteAccessoryLineDTO } from '@/types/contract';
import { centsToValue, neverThrow, track, type TrackItem } from './track';
import { measurementAccessoryItemOf, measurementItemOf } from './item';

/**
 * Identidad canónica (§MKT.H.4, `measurementItemOf`); una línea sin identidad no viaja. §MKT.H: los renglones de
 * accesorios (`accessoryLines`) van con su cantidad. ⛔ El paquete de energías (`m_`) solo lo manda el servidor.
 */
export function itemsFromQuote(
  items: readonly OrderItemPreview[] | undefined,
  accessoryLines?: readonly QuoteAccessoryLineDTO[],
): TrackItem[] {
  const out: TrackItem[] = [];
  for (const it of items ?? []) {
    const id = measurementItemOf(it.card);
    if (id) out.push({ ...id, price: centsToValue(it.unitPriceCents) });
  }
  for (const l of accessoryLines ?? []) {
    const id = measurementAccessoryItemOf(l.accessoryId, l.name);
    if (id) out.push({ ...id, price: centsToValue(l.unitPriceCents), quantity: l.quantity });
  }
  return out;
}

/** El accesorio tal como lo da el servidor (teja, ficha o energía de un mazo). */
export interface AccessoryFacts {
  id: string;
  name: string;
  priceCents: number;
}

/** §MKT.H `view_item` de la ficha de accesorio. */
export function trackViewAccessory(accessory: AccessoryFacts): void {
  if (process.env.NEXT_PUBLIC_MEASUREMENT_MODE !== 'on') return;
  neverThrow(undefined, () => {
    const id = measurementAccessoryItemOf(accessory.id, accessory.name);
    if (!id) return;
    const price = centsToValue(accessory.priceCents);
    track('view_item', { items: [{ ...id, price, quantity: 1 }], value: price, currency: 'MXN' });
  });
}

/** §MKT.H `add_to_cart` de un accesorio. `quantity` = lo que DE VERDAD entró al carrito; 0 ⇒ nada. */
export function trackAddAccessory(accessory: AccessoryFacts, quantity: number): void {
  if (process.env.NEXT_PUBLIC_MEASUREMENT_MODE !== 'on') return;
  neverThrow(undefined, () => {
    const id = measurementAccessoryItemOf(accessory.id, accessory.name);
    if (!id || quantity < 1) return;
    track('add_to_cart', {
      items: [{ ...id, price: centsToValue(accessory.priceCents), quantity }],
      value: centsToValue(accessory.priceCents * quantity),
      currency: 'MXN',
    });
  });
}

/** Una pieza de carta que acaba de entrar al carrito desde un mazo. `name` = el del catálogo, ⛔ nunca `rawName`. */
export interface DeckCardFacts {
  cardId: string;
  name: string;
  setName?: string | null;
  priceCents: number;
}

/** §MKT.H `add_to_cart` de cartas de un mazo: UN evento por pulsación; las piezas iguales suman `quantity`. */
export function trackAddDeckCards(cards: readonly DeckCardFacts[]): void {
  if (process.env.NEXT_PUBLIC_MEASUREMENT_MODE !== 'on') return;
  neverThrow(undefined, () => {
    const lines = new Map<string, TrackItem>();
    let totalCents = 0;
    for (const c of cards) {
      const id = measurementItemOf({ cardId: c.cardId, name: c.name, setName: c.setName, productType: 'raw' });
      if (!id) continue;
      totalCents += c.priceCents;
      const key = `${id.item_id}:${c.priceCents}`;
      const line = lines.get(key);
      if (line) line.quantity = (line.quantity ?? 1) + 1;
      else lines.set(key, { ...id, price: centsToValue(c.priceCents), quantity: 1 });
    }
    if (lines.size === 0) return;
    track('add_to_cart', { items: [...lines.values()], value: centsToValue(totalCents), currency: 'MXN' });
  });
}

/**
 * `purchase` del navegador: SOLO cuando `confirmPayment` vuelve `succeeded` sin redirección.
 * TL-MKT2b-a (2026-10-19): se llama en el `onConfirmed` de un cobro YA HECHO. Con `off` sale antes de leer
 * nada (ni `items` ni `breakdown`); con `on`, TODO (también `itemsFromQuote`/`centsToValue`) va dentro de la
 * barrera: una línea con `card: null` no puede convertirse en un rechazo sin capturar del pago.
 */
export function trackPurchase(
  orderId: string,
  breakdown: BreakdownDTO,
  items: readonly OrderItemPreview[] | undefined,
  accessoryLines?: readonly QuoteAccessoryLineDTO[],
): void {
  if (process.env.NEXT_PUBLIC_MEASUREMENT_MODE !== 'on') return;
  neverThrow(undefined, () =>
    track('purchase', {
      transaction_id: orderId,
      items: itemsFromQuote(items, accessoryLines),
      value: centsToValue(breakdown.totalCents),
      currency: 'MXN',
      ...(typeof breakdown.shippingFeeCents === 'number' ? { shipping_cents: breakdown.shippingFeeCents } : {}),
    }),
  );
}

/**
 * `begin_checkout` (v1.116, C-F11): al PULSAR PAGAR, tras las guardas locales y antes de pedir la sesión; datos de la
 * cotización vigente. ⛔ Ya no al recibir la cotización. Misma barrera que `trackPurchase` (TL-MKT2b-a).
 */
export function trackBeginCheckout(
  breakdown: BreakdownDTO,
  items: readonly OrderItemPreview[] | undefined,
  accessoryLines?: readonly QuoteAccessoryLineDTO[],
): void {
  if (process.env.NEXT_PUBLIC_MEASUREMENT_MODE !== 'on') return;
  neverThrow(undefined, () => {
    const list = itemsFromQuote(items, accessoryLines);
    track('begin_checkout', {
      items: list,
      value: centsToValue(breakdown.totalCents),
      currency: 'MXN',
      n_items: list.reduce((n, i) => n + (i.quantity ?? 1), 0),
      ...(typeof breakdown.shippingFeeCents === 'number' ? { shipping_cents: breakdown.shippingFeeCents } : {}),
    });
  });
}

/**
 * `add_payment_info` (v1.116, C-F11): la sesión respondió con `clientSecret` y se abre el modal de Stripe, o el crédito
 * en tienda cubrió todo y no hay modal (§CREDITO-TIENDA §14.5). `value` = total de la SESIÓN, `items` de la cotización.
 * ⛔ Sin `payment_type` ni dato alguno que indique la forma de pago. Quien llama garantiza «una vez por
 * `paymentIntentId`» (100 % crédito: por `orderId`). Misma barrera que `trackPurchase`.
 */
export function trackAddPaymentInfo(
  sessionBreakdown: BreakdownDTO,
  items: readonly OrderItemPreview[] | undefined,
  accessoryLines?: readonly QuoteAccessoryLineDTO[],
): void {
  if (process.env.NEXT_PUBLIC_MEASUREMENT_MODE !== 'on') return;
  neverThrow(undefined, () =>
    track('add_payment_info', {
      items: itemsFromQuote(items, accessoryLines),
      value: centsToValue(sessionBreakdown.totalCents),
      currency: 'MXN',
    }),
  );
}
