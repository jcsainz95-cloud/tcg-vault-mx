/**
 * spend-digest-cap.ts — 💰 §FRENO-RETENCION «Tope» (FR-18; DECISIONES «Tope» y «Adjunto»): la lista COMPLETA de un bloque C
 * recortado, en CSV. Los importes son centavos enteros y se escriben en pesos con 2 decimales, sin símbolo ni miles; el texto
 * pasa por el anti-fórmulas de `card-show/csv.util.ts`.
 */
import { csvDocument, withBom } from '../card-show/csv.util';
import type { MailAttachment } from '../mail/mail.port';
import type { MailLocale } from './spend-alert-text';

/** Una carta de un bloque C: el rótulo del renglón (nombre, número, set, acabado, grado) y su mercado antes → ahora. */
export interface BrakeCard {
  label: string;
  fromCents: number | null;
  toCents: number | null;
}

export const brakeCsvName = (day: string, l: MailLocale): string => `${l === 'en' ? 'prices-to-review' : 'precios-por-revisar'}-${day}.csv`;

const pesos = (cents: number | null): string => (cents === null ? '' : `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, '0')}`);

/** TODAS las `unheld` y `run` del bloque del día `day`, en el orden del correo. */
export function brakeCsv(day: string, unheld: readonly BrakeCard[], run: readonly BrakeCard[], l: MailLocale): MailAttachment {
  const en = l === 'en';
  const header = en ? ['Group', 'Card', 'Market before (MXN)', 'Market now (MXN)'] : ['Grupo', 'Carta', 'Mercado antes (MXN)', 'Mercado ahora (MXN)'];
  const of = (group: string, cards: readonly BrakeCard[]) => cards.map((c) => [group, c.label, pesos(c.fromCents), pesos(c.toCents)]);
  const rows = [...of(en ? 'Not held' : 'Sin retener', unheld), ...of(en ? 'Unchecked' : 'Sin revisar', run)];
  return { filename: brakeCsvName(day, l), content: Buffer.from(withBom(csvDocument(header, rows)), 'utf8'), contentType: 'text/csv' };
}
