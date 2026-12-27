/**
 * spend-digest-sections.ts — 💰 §CORREOS-RESUMEN (docs/API_CONTRACT_CORREOS_RESUMEN.md §2, §3, §5): lector de los tres bloques
 * internos del resumen de las 08:00 (A precios liberados, B vendedores del Card Show, C precios sin asentarse) y sus textos exactos.
 * También los renglones de «Falta una parte» y «Lo que faltaba», incluido el de ventas ilegibles (§3; no es un bloque: no se recupera).
 * Todo sale de la base al armar; el dinero son centavos enteros y solo se formatea con `mailMoney`. ⛔ El bloque B no trae teléfono,
 * correo ni apellido completo: la consulta ni siquiera los lee (salvo la inicial del apellido).
 */
import { PrismaService } from '../../prisma/prisma.service';
import { appUrl } from '../buylist/mail-shell';
import { GAME_LABEL } from '../card-show/eventos/card-show-signup.templates';
import { finishLabel } from '../pricing/price-evidence.service';
import { mxDaysRange } from './mx-day';
import { AUDIT_HOLD_RELEASED, AUDIT_HOLD_STUCK } from './spend-alerts.constants';
import { mailDay, mailMoney, MailLocale } from './spend-alert-text';

export const DIGEST_BLOCK_IDS = ['A', 'B', 'C'] as const;
export type DigestBlockId = (typeof DIGEST_BLOCK_IDS)[number];

export type DigestRow = { kind: 'prose' | 'mono'; text: string } | { kind: 'link'; label: string; url: string };
export interface DigestBlock {
  id: DigestBlockId;
  title: string;
  rows: DigestRow[];
}
/** Lo que el correo pinta además de lo de siempre: «Falta una parte», «Lo que faltaba» y los bloques en orden. */
export interface DigestSections {
  missing: string[];
  closing: string[];
  blocks: DigestBlock[];
}
export type Localized<T> = Record<MailLocale, T>;

const localized = <T>(f: (l: MailLocale) => T): Localized<T> => ({ es: f('es'), en: f('en') });

const TOP_CHANGES = 5;
const MAX_VENDORS = 30;
const WHO_MAX = 60;

const PART_NAME: Record<DigestBlockId, Localized<string>> = {
  A: { es: 'los precios liberados', en: 'released prices' },
  B: { es: 'los vendedores del Card Show', en: 'Card Show vendors' },
  C: { es: 'los precios sin asentarse', en: 'held prices not settling' },
};

export const missingTitle = (l: MailLocale): string => (l === 'en' ? 'Something is missing' : 'Falta una parte');
export const closingTitle = (l: MailLocale): string => (l === 'en' ? 'What was missing' : 'Lo que faltaba');

export function missingLines(id: DigestBlockId, day: string): Localized<string> {
  const contacts: Localized<string> = { es: ' Mientras tanto, están en Card Show, pestaña Contactos.', en: ' Meanwhile they are in Card Show, Contacts tab.' };
  return localized((l) => {
    const base =
      l === 'en'
        ? `I could not read ${PART_NAME[id].en} for ${mailDay(day, l)}. I will retry every morning for 7 days.`
        : `No pude leer ${PART_NAME[id].es} del ${mailDay(day, l)}. Lo vuelvo a intentar cada mañana durante 7 días.`;
    return id === 'B' ? base + contacts[l] : base;
  });
}

/** §3 «Ventas ilegibles»: el renglón de «Falta una parte» cuando el resumen sale sin las ventas (sin marca ni recuperación). */
export const salesUnreadableLine = (day: string): Localized<string> =>
  localized((l) =>
    l === 'en'
      ? `I could not read sales for ${mailDay(day, l)}; this summary goes without them.`
      : `No pude leer las ventas del ${mailDay(day, l)}; este resumen va sin ellas.`,
  );

export const recoveredEmptyLine = (id: DigestBlockId, day: string): Localized<string> =>
  localized((l) =>
    l === 'en'
      ? `I can now read ${PART_NAME[id].en} for ${mailDay(day, l)}: there was nothing.`
      : `Ya pude leer ${PART_NAME[id].es} del ${mailDay(day, l)}: no había nada.`,
  );

export const abandonedLine = (id: DigestBlockId, day: string): Localized<string> =>
  localized((l) =>
    l === 'en'
      ? `I could not read ${PART_NAME[id].en} for ${mailDay(day, l)} in 7 days and have stopped trying.`
      : `No pude leer ${PART_NAME[id].es} del ${mailDay(day, l)} en 7 días y ya no lo intento.`,
  );

/** El título de un bloque recuperado de otro día lleva la fecha. */
export const datedBlock = (b: DigestBlock, day: string, l: MailLocale): DigestBlock => ({
  ...b,
  title: `${b.title} (${l === 'en' ? 'for' : 'del'} ${mailDay(day, l)})`,
});

/** Lee y arma un bloque del día de México `day`; `null` si no hay nada que decir. LANZA si no se puede leer (el llamador decide). */
export function readDigestBlock(prisma: PrismaService, id: DigestBlockId, day: string): Promise<Localized<DigestBlock> | null> {
  const range = mxDaysRange(day, day);
  const createdAt = { gte: range.gte, lt: range.lt };
  if (id === 'A') return releasedBlock(prisma, createdAt);
  if (id === 'B') return vendorsBlock(prisma, createdAt);
  return stuckBlock(prisma, createdAt);
}

type Range = { gte: Date; lt: Date };

interface Release {
  entityId: string;
  cardId: string;
  productType: string;
  gradeKey: string;
  finish: string;
  fromCents: number;
  toCents: number;
}

async function releasedBlock(prisma: PrismaService, createdAt: Range): Promise<Localized<DigestBlock> | null> {
  const audit = await prisma.auditLog.findMany({
    where: { action: AUDIT_HOLD_RELEASED, createdAt },
    select: { entityId: true, after: true },
  });
  if (audit.length === 0) return null;
  const releases: Release[] = audit.map((a) => {
    const f = a.after as Partial<Release> | null;
    if (!f || typeof f.cardId !== 'string' || !Number.isSafeInteger(f.fromCents) || !Number.isSafeInteger(f.toCents)) {
      throw new Error(`liberación ${a.entityId ?? '?'} sin datos legibles`);
    }
    return { ...(f as Release), entityId: a.entityId ?? '' };
  });
  releases.sort(
    (x, y) => Math.abs(y.toCents - y.fromCents) - Math.abs(x.toCents - x.fromCents) || y.toCents - x.toCents || (x.entityId < y.entityId ? -1 : x.entityId > y.entityId ? 1 : 0),
  );
  const top = releases.slice(0, TOP_CHANGES);
  const cards = await prisma.card.findMany({
    where: { id: { in: top.map((r) => r.cardId) } },
    select: { id: true, name: true, number: true, set: { select: { name: true } } },
  });
  const byId = new Map(cards.map((c) => [c.id, `${c.name} ${c.number} (${c.set.name})`]));
  const n = releases.length;
  return localized((l) => {
    const en = l === 'en';
    const rows: DigestRow[] = [
      {
        kind: 'prose',
        text: en
          ? n === 1
            ? '1 held price was published.'
            : `${n} held prices were published.`
          : n === 1
            ? 'Se publicó 1 precio que estaba retenido.'
            : `Se publicaron ${n} precios que estaban retenidos.`,
      },
      { kind: 'prose', text: en ? (n === 1 ? 'The change:' : 'Biggest changes:') : n === 1 ? 'El cambio:' : 'Los cambios más grandes:' },
      ...top.map((r): DigestRow => {
        const grade = r.productType === 'graded' ? ` · ${r.gradeKey.replace(/:/g, '').toUpperCase()}` : '';
        return {
          kind: 'mono',
          text: `${byId.get(r.cardId) ?? r.cardId} · ${finishLabel(r.finish)}${grade} · ${en ? 'market' : 'mercado'} ${mailMoney(r.fromCents, l)} → ${mailMoney(r.toCents, l)}`,
        };
      }),
    ];
    const rest = n - TOP_CHANGES;
    if (rest === 1) {
      rows.push({ kind: 'prose', text: en ? 'The other one was published too.' : 'El otro también quedó publicado.' });
    } else if (rest > 1) {
      rows.push({ kind: 'prose', text: en ? `The other ${rest} were published too.` : `Los otros ${rest} también quedaron publicados.` });
    }
    rows.push({
      kind: 'prose',
      text: en
        ? 'These are market prices; the selling price is worked out from them. If you disagree with one: Inventory (edit) → Master Set → the card → Prices → Sell → “Override” → “Save prices”. Note: what you type in “Override” is before VAT and the payment fee; depending on your settings, the customer may pay more. “Effective” does not include them either.'
        : 'Son precios de mercado; el de venta se calcula a partir de ellos. Si alguno no te parece: Inventario (editar) → Master Set → la carta → Precios → Venta → «Override» → «Guardar precios». Ojo: lo que escribes en «Override» es antes de IVA y comisión de cobro; según tus ajustes, el cliente puede pagar más. «Efectivo» tampoco los incluye.',
    });
    const url = appUrl('admin/m1', l);
    if (url) rows.push({ kind: 'link', label: en ? 'Open Inventory' : 'Abrir Inventario', url });
    return { id: 'A' as const, title: en ? 'Released prices' : 'Precios liberados', rows };
  });
}

const oneLine = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

async function vendorsBlock(prisma: PrismaService, createdAt: Range): Promise<Localized<DigestBlock> | null> {
  const mails = await prisma.cardShowSignupMail.findMany({
    where: { kind: 'vendor', mailType: 'internal', createdAt },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { contact: { select: { firstName: true, lastName: true, brand: true, vendorGame: true, kind: true } } },
  });
  if (mails.length === 0) return null;
  const vendors = mails.map(({ contact: c }) => {
    const initial = Array.from(oneLine(c.lastName))[0];
    const who = oneLine(c.brand) || [oneLine(c.firstName), initial ? `${initial}.` : ''].filter(Boolean).join(' ');
    return {
      who: Array.from(who).slice(0, WHO_MAX).join(''),
      game: c.vendorGame ? (GAME_LABEL[c.vendorGame] ?? c.vendorGame) : null,
      sponsor: c.kind === 'sponsor',
    };
  });
  const n = vendors.length;
  return localized((l) => {
    const en = l === 'en';
    const rows: DigestRow[] = [
      {
        kind: 'prose',
        text: en
          ? `${n} new ${n === 1 ? 'vendor' : 'vendors'} on the notify-me list:`
          : `${n} ${n === 1 ? 'vendedor nuevo' : 'vendedores nuevos'} en «Avísame del próximo»:`,
      },
      ...vendors.slice(0, MAX_VENDORS).map(
        (v): DigestRow => ({
          kind: 'mono',
          text: [v.who, v.game, v.sponsor ? (en ? 'already a sponsor' : 'ya es patrocinador') : null].filter(Boolean).join(' · '),
        }),
      ),
    ];
    if (n > MAX_VENDORS) rows.push({ kind: 'prose', text: en ? `And ${n - MAX_VENDORS} more.` : `Y ${n - MAX_VENDORS} más.` });
    rows.push({ kind: 'prose', text: en ? 'Phone and email: Card Show, Contacts tab.' : 'Teléfono y correo: en Card Show, pestaña Contactos.' });
    const url = appUrl('admin/card-show?tab=contactos', l);
    if (url) rows.push({ kind: 'link', label: en ? 'View contacts' : 'Ver contactos', url });
    return { id: 'B' as const, title: en ? 'Card Show vendors' : 'Vendedores del Card Show', rows };
  });
}

async function stuckBlock(prisma: PrismaService, createdAt: Range): Promise<Localized<DigestBlock> | null> {
  const audit = await prisma.auditLog.findMany({ where: { action: AUDIT_HOLD_STUCK, createdAt }, select: { entityId: true } });
  const n = new Set(audit.map((a) => a.entityId)).size;
  if (n === 0) return null;
  return localized((l) => {
    const en = l === 'en';
    const rows: DigestRow[] = [
      {
        kind: 'prose',
        text: en ? `Held prices not settling yet: ${n}. The new price is still held.` : `Precios retenidos sin asentarse: ${n}. El precio nuevo sigue retenido.`,
      },
    ];
    const base = appUrl('admin/m10', l);
    if (base) rows.push({ kind: 'link', label: en ? 'View prices to review' : 'Ver precios por revisar', url: `${base}#precios-por-revisar` });
    return { id: 'C' as const, title: en ? 'Price review' : 'Revisión de precios', rows };
  });
}
