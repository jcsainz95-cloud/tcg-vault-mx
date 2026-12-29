/**
 * La compra como datos: qué se puede vender según `offer`, qué falta por llenar y el cuerpo de `POST /card-show/orders`.
 * Ningún precio se inventa: cada renglón lleva el `unitCents` que mandó el servidor y aquí solo se SUMAN para enseñarlos.
 */
import type { CsOffer, CsOfferDay, CsOrderBody } from '@/lib/api/card-show-orders';
import { BUY_COPY as C } from '@/content/card-show-buy';
import { isEmail, isPhone } from '../_components/form-shared';

export type Kind = 'day' | 'pass';
export interface Person { id: string; firstName: string; lastName: string; isMinor: boolean; guardian: boolean; dayIds: string[] }
export interface Draft {
  kind: Kind;
  people: Person[];
  /** id de la persona que paga, o `other`. */
  payer: string;
  payerFirst: string;
  payerLast: string;
  phone: string;
  email: string;
  consent: boolean;
  /** El texto de devoluciones que se veía al marcar: la casilla vale solo para ese (§3, CSB-25). */
  consentText: string;
}
export type Errors = Record<string, string>;

export const newPerson = (dayIds: string[] = []): Person => ({ id: globalThis.crypto.randomUUID(), firstName: '', lastName: '', isMinor: false, guardian: false, dayIds });
export const emptyDraft = (kind: Kind = 'day'): Draft => {
  const p = newPerson();
  return { kind, people: [p], payer: p.id, payerFirst: '', payerLast: '', phone: '', email: '', consent: false, consentText: '' };
};

export const dayOpen = (d: CsOfferDay): boolean => d.buyable && d.left !== 0 && d.unitCents !== null;
export const dayAvailable = (o: CsOffer): boolean => o.selling && o.eventId !== null && o.days.some(dayOpen);
export function passAvailable(o: CsOffer): boolean {
  const p = o.pass;
  // Regla `share` sin el monto del servidor: no se puede enseñar lo que se acepta ⇒ no se vende (nunca se calcula aquí).
  return !!p && p.selling && p.unitCents !== null && p.left !== 0 && p.eventId !== null && (p.onCancel !== 'share' || p.shareCents !== null);
}

/** La persona que paga: la elegida si sigue y es mayor; si no, la primera mayor; si no hay, otra persona. */
export function payerId(d: Draft): string {
  if (d.payer === 'other') return 'other';
  const chosen = d.people.find((p) => p.id === d.payer && !p.isMinor);
  return chosen?.id ?? d.people.find((p) => !p.isMinor)?.id ?? 'other';
}

export interface Line { key: string; name: string; date: string | null; cents: number }
export function lines(d: Draft, o: CsOffer): Line[] {
  const name = (p: Person, i: number) => `${p.firstName} ${p.lastName}`.trim() || C.person(i + 1);
  if (d.kind === 'pass') {
    const cents = o.pass?.unitCents;
    return cents === null || cents === undefined ? [] : d.people.map((p, i) => ({ key: p.id, name: name(p, i), date: null, cents }));
  }
  return d.people.flatMap((p, i) =>
    o.days.flatMap((day) =>
      p.dayIds.includes(day.dayId) && dayOpen(day) && day.unitCents !== null ? [{ key: `${p.id}:${day.dayId}`, name: name(p, i), date: day.date, cents: day.unitCents }] : [],
    ),
  );
}
export const sumCents = (ls: readonly Line[]): number => ls.reduce((acc, l) => acc + l.cents, 0);
/** Cuántos boletos (persona × día) o pases lleva la compra: es lo que topa `maxPerOrder`. */
export const units = (d: Draft, o: CsOffer): number => (d.kind === 'pass' ? d.people.length : lines(d, o).length);

/** Mismas reglas de nombre que el servidor: letras, espacio, apóstrofo, guion y punto; al menos una letra. */
const PERSON_NAME = /^(?=.*\p{L})[\p{L}\p{M} .'-]+$/u;
const squash = (v: string) => v.normalize('NFC').trim().replace(/\s+/g, ' ');
const isName = (v: string) => squash(v).length <= 80 && PERSON_NAME.test(squash(v));

export function validate(d: Draft, o: CsOffer): Errors {
  const e: Errors = {};
  for (const p of d.people) {
    if (!isName(p.firstName)) e[`${p.id}.firstName`] = C.errors.firstName;
    if (!isName(p.lastName)) e[`${p.id}.lastName`] = C.errors.lastName;
    if (p.isMinor && !p.guardian) e[`${p.id}.guardian`] = C.errors.guardian;
    if (d.kind === 'day' && !o.days.some((day) => dayOpen(day) && p.dayIds.includes(day.dayId))) e[`${p.id}.days`] = C.errors.days;
  }
  if (payerId(d) === 'other') {
    if (!isName(d.payerFirst)) e.payerFirst = C.errors.firstName;
    if (!isName(d.payerLast)) e.payerLast = C.errors.lastName;
  }
  if (!isPhone(d.phone)) e.phone = C.errors.phone;
  if (!isEmail(d.email.trim())) e.email = C.errors.email;
  if (!d.consent) e.consent = C.errors.consent;
  if (units(d, o) > o.maxPerOrder) e.tooMany = C.errors.tooMany(o.maxPerOrder);
  return e;
}

export type BodyWithoutKey = Omit<CsOrderBody, 'clientKey' | 'formToken'>;

export function orderBody(d: Draft, o: CsOffer): BodyWithoutKey {
  const pass = d.kind === 'pass' ? o.pass : null;
  const who = payerId(d);
  return {
    kind: d.kind,
    eventId: (pass ? pass.eventId : o.eventId) as string,
    attendees: d.people.map((p) => ({
      firstName: squash(p.firstName),
      lastName: squash(p.lastName),
      isMinor: p.isMinor,
      ...(p.isMinor ? { guardianConsent: p.guardian } : {}),
      ...(d.kind === 'day' ? { dayIds: o.days.filter((day) => dayOpen(day) && p.dayIds.includes(day.dayId)).map((day) => day.dayId) } : {}),
    })),
    payer: who === 'other' ? { firstName: squash(d.payerFirst), lastName: squash(d.payerLast) } : { attendeeIndex: d.people.findIndex((p) => p.id === who) },
    phone: d.phone.trim(),
    email: d.email.trim(),
    expectedTotalCents: sumCents(lines(d, o)),
    ...(pass ? { expectedOnCancel: pass.onCancel } : {}),
    consent: true,
  };
}
