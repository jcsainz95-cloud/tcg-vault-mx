import { describe, expect, it } from 'vitest';
import es from '../../messages/es.json';
import en from '../../messages/en.json';

/** §PROVEEDORES-ANCLA §4 (`docs/API_CONTRACT_PROVEEDORES_ANCLA.md`): los textos van EXACTOS, en es y en. */
const TEXTS: [key: string, es: string, en: string][] = [
  ["admin.suppliers.lead", "Compra a tiendas aliadas: solicitudes, ofertas, recogida, revisión y pago. Nunca se paga más del mercado del día; si «Precios con evidencia» está en «Activa» y el precio comprobado es menor, ese es el tope.", "Buying from partner stores: requests, offers, pickup, review and payment. We never pay more than the day's market price; with price evidence set to Active and a lower verified price, that is the cap."],
  ["admin.suppliers.suggest.settings.defaultPct", "% por defecto", "Default %"],
  ["admin.suppliers.requests.pctCheckedLabel", "{pct} % del precio comprobado", "{pct}% of verified price"],
  ["admin.suppliers.offers.pctOfChecked", "{pct} % del precio comprobado", "{pct}% of verified price"],
  ["admin.suppliers.requests.checkedLabel", "precio comprobado {price}", "verified price {price}"],
  ["admin.suppliers.requests.uncheckedLabel", "sin precio comprobado", "no verified price"],
  ["admin.suppliers.requests.aboveCheckedWarn", "Este precio rebasa el precio comprobado ({cap}). Las tiendas ya no la ven ni se aceptan ofertas hasta que lo bajes. Las ofertas arriba del tope no reviven.", "This price is above the verified price ({cap}). Stores no longer see it and offers cannot be accepted until you lower it. Offers above the cap stay blocked."],
  ["admin.suppliers.requests.pctChecked", "Porcentaje del precio comprobado", "Percent of verified price"],
  ["admin.suppliers.create.pctChecked", "Porcentaje del precio comprobado", "Percent of verified price"],
  ["admin.suppliers.requests.backToPctChecked", "Si escribes un porcentaje, la solicitud vuelve a calcularse sobre el precio comprobado en vez del precio fijo.", "If you enter a percent, the request is priced on the verified price again instead of the fixed price."],
  ["admin.suppliers.requests.aboveCheckedCap", "No puede pasar del precio comprobado ({cap}).", "It cannot exceed the verified price ({cap})."],
  ["admin.suppliers.create.checked", "Precio comprobado {price} · tope {cap}", "Verified price {price} · cap {cap}"],
  ["admin.suppliers.create.unchecked", "Esta carta no tiene precio comprobado: solo se puede publicar con un precio fijo en pesos. Tope: mercado sin comprobar {cap}.", "This card has no verified price: it can only be published with a fixed peso price. Cap: unverified market {cap}."],
  ["admin.suppliers.create.modePctChecked", "Porcentaje del precio comprobado (normal {pct} %)", "Percent of verified price (default {pct}%)"],
  ["admin.suppliers.create.aboveCheckedCap", "No puede pasar del precio comprobado ({cap}). Es un tope que nadie puede saltar.", "It cannot exceed the verified price ({cap}). This cap cannot be overridden."],
  ["admin.suppliers.offers.aboveCheckedWarn", "Rebasa el precio comprobado ({cap}): no se puede aceptar. La oferta vence sola y la tienda puede volver a ofertar.", "Above the verified price ({cap}): it cannot be accepted. The offer expires on its own and the store can offer again."],
  ["admin.suppliers.purchases.capNow", "Hoy el tope de esta carta sería {cap} por pieza. Se paga lo acordado.", "Today's cap for this card would be {cap} per piece. The agreed amount is paid."],
  ["admin.suppliers.suggest.list.checked", "precio comprobado", "verified price"],
  ["admin.suppliers.suggest.list.atPublish", "referencia al publicar", "reference when published"],
  ["admin.suppliers.suggest.skip.unverified", "Sin precio comprobado; se revisa solo mañana", "No verified price; reviewed again tomorrow"],
  ["supplier.errors.ABOVE_CHECKED_CAP", "Ese precio rebasa el precio comprobado de la carta. No se permite pagar más.", "That price is above the card's verified price. Paying more is not allowed."],
  ["admin.suppliers.suggest.errors.ABOVE_CHECKED_CAP", "Ese precio rebasa el precio comprobado de la carta. No se permite pagar más.", "That price is above the card's verified price. Paying more is not allowed."],
  ["supplier.errors.NO_CHECKED_PRICE", "Esta carta no tiene precio comprobado: solo vale un precio fijo en pesos.", "This card has no verified price: only a fixed peso price applies."],
  ["admin.suppliers.requests.aboveCapWarn", "El mercado bajó: este precio rebasa el mercado de hoy ({cap}). Las tiendas ya no la ven ni se aceptan ofertas hasta que lo bajes. Las ofertas arriba del tope no reviven.", "The market dropped: this price is above today market ({cap}). Stores no longer see it and offers cannot be accepted until you lower it. Offers above the cap stay blocked."],
  ["admin.suppliers.requests.priceAbove", "Tu precio {price} c/u", "Your price {price} each"],
  ["admin.suppliers.offers.aboveCapWarn", "Rebasa el mercado de hoy ({cap}): no se puede aceptar.", "Above today market ({cap}): it cannot be accepted."],
  ["admin.suppliers.offers.pausedUnchecked", "En pausa: la solicitud va por porcentaje y la carta no tiene precio comprobado. Si no aparece, la oferta vence sola. Para comprar ya, pon un precio fijo en «Solicitudes»: al aceptar se paga ese, no el de la oferta.", "On hold: the request is percent-based and the card has no verified price. If none appears, the offer expires on its own. To buy now, set a fixed price in Requests: accepting pays that, not the offer price."],
  ["admin.suppliers.offers.pausedNoMarket", "En pausa: la solicitud va por porcentaje y la carta no tiene precio de mercado. Si no aparece, la oferta vence sola. Para comprar ya, pon un precio fijo en «Solicitudes»: al aceptar se paga ese, no el de la oferta.", "On hold: the request is percent-based and the card has no market price. If none appears, the offer expires on its own. To buy now, set a fixed price in Requests: accepting pays that, not the offer price."],
  ["admin.suppliers.offers.uncheckedNote", "Carta sin precio comprobado: tu tope es el mercado sin comprobar ({cap}).", "No verified price for this card: your cap is the unverified market price ({cap})."],
  ["admin.suppliers.offers.acceptFor", "Aceptar por {total}", "Accept for {total}"],
  ["admin.suppliers.offers.payDiffers", "La tienda ofreció {offered}; pagarás {pay} c/u (tu precio de hoy).", "The store offered {offered}; you pay {pay} each (your price today)."],
  ["admin.suppliers.offers.requestAboveCap", "Tu solicitud está en {price}, arriba del tope ({cap}). Bájala en «Solicitudes» para aceptar.", "Your request is at {price}, above the cap ({cap}). Lower it in Requests to accept."],
  ["admin.suppliers.offers.coveredWarn", "La solicitud ya no tiene piezas suficientes para esta oferta. Puedes rechazarla; si no, vence sola.", "The request no longer has enough open quantity for this offer. You can reject it; otherwise it expires on its own."],
  ["admin.suppliers.offers.goneWarn", "La solicitud o la oferta ya no está vigente. No tienes que hacer nada: se cierra sola.", "The request or the offer is no longer active. There is nothing to do: it closes on its own."],
  ["supplier.errors.SUPPLY_PRICE_CHANGED", "El precio cambió. Revisa el nuevo y vuelve a aceptar.", "The price changed. Check the new one and accept again."],
];

const at = (messages: unknown, key: string) => key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], messages);

describe('§PROVEEDORES-ANCLA · textos', () => {
  it.each(TEXTS)('%s', (key, esText, enText) => {
    expect(at(es, key)).toBe(esText);
    expect(at(en, key)).toBe(enText);
  });
});
