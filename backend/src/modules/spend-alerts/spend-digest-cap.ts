/**
 * spend-digest-cap.ts — 💰 §FRENO-RETENCION «Tope» (FR-18; DECISIONES «Tope» y «Adjunto»): el tope de cartas del cuerpo, que es
 * por CORREO (el bloque C del día y los recuperados juntos), y la lista COMPLETA de cada bloque recortado en CSV. Los importes son centavos enteros y se escriben en pesos con 2 decimales, sin símbolo ni miles; el texto
 * pasa por el anti-fórmulas de `card-show/csv.util.ts`.
 */
import { csvDocument, withBom } from '../card-show/csv.util';
import type { MailAttachment } from '../mail/mail.port';
import type { MailLocale } from './spend-alert-text';
import type { DigestSections, Localized } from './spend-digest-sections';

/** Más de `MAIL_CAP` cartas en el correo ⇒ se recorta: 100 renglones con un bloque C; si son varios, ⌊80/b⌋ cada uno. */
const MAIL_CAP = 100;
const MANY_BLOCKS_CAP = 80;

/** Una carta de un bloque C: el rótulo del renglón (nombre, número, set, acabado, grado) y su mercado antes → ahora. */
export interface BrakeCard {
  label: string;
  fromCents: number | null;
  toCents: number | null;
}

/** Los dos grupos de un bloque C: `start` = índice de su primer renglón en `rows`; `cards` va en el orden de esos renglones. */
export interface BrakeLists {
  day: string;
  unheld: { start: number; cards: BrakeCard[] };
  run: { start: number; cards: BrakeCard[] };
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

const cutLine = (shown: number, total: number, file: string, l: MailLocale): string =>
  l === 'en'
    ? `Showing ${shown} of those ${total} prices, the ones that changed most. The full list is in the attached file “${file}”.`
    : `Aquí van ${shown} de esos ${total} precios, los de mayor cambio. La lista completa está en el archivo adjunto «${file}».`;

/**
 * Recorta los bloques C ya juntados del correo (MUTA `sections`): cada grupo recortado conserva los primeros de su orden y lo dice
 * antes de sus renglones; cada bloque recortado suma su CSV. `run` lleva `min(v, max(⌊c/5⌋, c−m))` y `unheld` el resto de `c`.
 */
export function capBrakeLists(sections: Localized<DigestSections>): void {
  for (const l of ['es', 'en'] as const) {
    const lists = sections[l].blocks.flatMap((b) => (b.brake ? [b.brake] : []));
    const total = lists.reduce((sum, x) => sum + x.unheld.cards.length + x.run.cards.length, 0);
    if (total <= MAIL_CAP) continue;
    const cap = lists.length === 1 ? MAIL_CAP : Math.floor(MANY_BLOCKS_CAP / lists.length);
    const attachments: MailAttachment[] = [];
    sections[l].blocks = sections[l].blocks.map((block) => {
      if (!block.brake) return block;
      const { day, unheld, run } = block.brake;
      const m = unheld.cards.length;
      const v = run.cards.length;
      const runShown = Math.min(v, Math.max(Math.floor(cap / 5), cap - m));
      const unheldShown = Math.min(m, cap - runShown);
      if (runShown === v && unheldShown === m) return block;
      const csv = brakeCsv(day, unheld.cards, run.cards, l);
      attachments.push(csv);
      const rows = [...block.rows];
      // Primero el grupo de abajo (`run`), para que los índices de `unheld` sigan valiendo.
      for (const [group, shown] of [[run, runShown], [unheld, unheldShown]] as const) {
        const all = group.cards.length;
        if (shown === all) continue;
        const kept = rows.slice(group.start, group.start + shown);
        rows.splice(group.start, all, { kind: 'prose', text: cutLine(shown, all, csv.filename, l) }, ...kept);
      }
      return { ...block, rows };
    });
    if (attachments.length > 0) sections[l].attachments = attachments;
  }
}
