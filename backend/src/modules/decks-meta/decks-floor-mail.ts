/**
 * decks-floor-mail.ts — §PISO-DECKS §4 «Desplome»: el correo al dueño (retenido / ya aplicado). Texto llano, sin datos de clientes.
 * Función PURA.
 */
import { headingRow, mailShell, proseRow, spacerRow } from '../buylist/mail-shell';
import { DECKS_FLOOR_HOLD_APPLY_MS } from '../pricing/decks-floor';

/** Cuántas cartas se nombran como ejemplo. */
export const DECKS_FLOOR_MAIL_SAMPLE = 5;

const PANEL = '«Catálogo y precios» › «Curva de precio» › «Piso para cartas de decks»';

export type DecksFloorMailInput = { floorCents: number; count: number; sample: string[] } & (
  | { kind: 'held'; since: string; readySince: string | null }
  | { kind: 'applied'; at: string; byOwner: boolean }
);

const day = (ms: number) => new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'America/Mexico_City' }).format(ms);
const pesos = (cents: number) => `MX$${(cents / 100).toLocaleString('es-MX')}`;

export function decksFloorMail(input: DecksFloorMailInput): { subject: string; text: string; html: string } {
  const { count, floorCents } = input;
  const one = count === 1;
  const cards = one ? '1 carta' : `${count.toLocaleString('es-MX')} cartas`;
  const examples = input.sample.length ? `${count > input.sample.length ? 'Algunas de ellas' : one ? 'Es' : 'Son'}: ${input.sample.join('; ')}.` : '';
  let subject: string;
  let lines: string[];
  if (input.kind === 'held') {
    subject = `TCG HUNT: detuve la salida de ${cards} del piso de decks`;
    lines = [
      `Desde el ${day(Date.parse(input.since))}, ${cards} con el precio mínimo de decks (${pesos(floorCents)}) ya no ${one ? 'aparece' : 'aparecen'} en tus decks publicados.`,
      examples,
      `Como tus decks cambiaron mucho de golpe, no ${one ? 'la' : 'las'} bajé: en tu tienda ${one ? 'sigue' : 'siguen'} a no menos de ${pesos(floorCents)}. Las cartas nuevas de tus decks sí entran.`,
      input.readySince
        ? `Si tus decks siguen así, el cambio entra solo el ${day(Date.parse(input.readySince) + DECKS_FLOOR_HOLD_APPLY_MS)}.`
        : `No entra solo: ${one ? 'esa carta seguirá' : 'esas cartas seguirán'} con el precio mínimo hasta que tú lo confirmes o vuelvan a tus decks.`,
      `Para confirmarlo ya: en tu panel entra a ${PANEL}, escribe 0 y guarda; después vuelve a escribir ${pesos(floorCents)} y guarda. Hazlo de corrido: mientras esté en 0, ninguna carta de deck tiene precio mínimo.`,
      'Si no esperabas este cambio, revisa en tu panel qué decks están publicados o en pausa. Mientras siga así, te lo recordaré cada 7 días.',
    ];
  } else {
    subject = `TCG HUNT: ${cards} ${one ? 'salió' : 'salieron'} del piso de decks`;
    lines = [
      `El ${day(Date.parse(input.at))}, ${cards} ${one ? 'salió' : 'salieron'} del precio mínimo de decks y ${one ? 'volvió' : 'volvieron'} a su precio normal.`,
      examples,
      input.byOwner
        ? 'El cambio se aplicó porque lo confirmaste desde el panel.'
        : 'Tus decks llevaban 14 días seguidos con otras cartas en lugar de las anteriores, así que apliqué el cambio.',
      floorCents === 0 ? `Tu piso de decks está en 0 (apagado). Para volver a ponerlo entra a ${PANEL}.` : '',
    ];
  }
  lines = lines.filter(Boolean);
  const html = mailShell({
    locale: 'es',
    title: subject,
    preheader: input.kind === 'held' ? 'Tus precios no bajaron; aquí está qué cambió y cómo confirmarlo.' : 'El cambio de tus decks ya se aplicó.',
    blocks: [headingRow(subject, 22), spacerRow(24), ...lines.flatMap((t) => [proseRow(t), spacerRow(16)])],
    footerWhy: 'Recibes este aviso porque eres el dueño de la tienda.',
  });
  return { subject, text: lines.join('\n\n'), html };
}
