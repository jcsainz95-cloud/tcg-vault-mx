import { dayToIso } from './event-time.util';
import { FollowUpState } from './card-show-events.constants';

/**
 * contact.util.ts — §CARDSHOW-EVENTOS §2.2/§2.3. Funciones PURAS del directorio de contactos: normalización de nombre
 * (minúsculas, sin acentos), enmascarado de correo, etiqueta y seguimiento derivado (nunca se guarda).
 */

/** Minúsculas, sin acentos ni marcas (`Kōbō` ⇒ `kobo`), espacios colapsados. */
export function normText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function nameNormOf(firstName: string, lastName: string | null | undefined): string {
  return normText(`${firstName} ${lastName ?? ''}`);
}

/** `juan@gmail.com` ⇒ `j***@g***.com` (contacto con baja: la lista no muestra el correo). */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return '***';
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf('.');
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : '';
  return `${Array.from(local)[0]}***@${Array.from(host)[0] ?? ''}***${tld}`;
}

export function contactLabel(c: { firstName: string; lastName: string | null; brand: string | null }): string {
  const person = [c.firstName, c.lastName].filter(Boolean).join(' ');
  return c.brand && c.brand !== person ? `${c.brand}${person ? ` · ${person}` : ''}` : person;
}

export interface FollowUpNote {
  followUpOn: Date | null;
  createdAt: Date;
}
export interface FollowUp {
  state: FollowUpState;
  status: FollowUpState; // alias de `state` (el panel lo lee así)
  closedBy: 'table' | 'sponsorship' | null;
  due: boolean;
  lastNoteAt: string | null;
  followUpOn: string | null;
}

/**
 * §2.2: `closed` si hay mesa o patrocinio con `paidAt` en ese evento; si no, `contacted` si hay alguna nota de ese evento;
 * si no, `none`. `due` = la ÚLTIMA nota trae `followUpOn ≤ hoy` y no está `closed`. `notes` en orden ascendente de creación.
 */
export function computeFollowUp(notes: readonly FollowUpNote[], closed: boolean | 'table' | 'sponsorship', todayIso: string): FollowUp {
  const last = notes.length ? notes[notes.length - 1] : null;
  const isClosed = !!closed;
  const state: FollowUpState = isClosed ? 'closed' : last ? 'contacted' : 'none';
  const on = last?.followUpOn ? dayToIso(last.followUpOn) : null;
  return { state, status: state, closedBy: typeof closed === 'string' ? closed : null, due: !isClosed && on !== null && on <= todayIso, lastNoteAt: last ? last.createdAt.toISOString() : null, followUpOn: on };
}
