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
import { AUDIT_BRAKE_FAILED, AUDIT_HOLD_RELEASED, AUDIT_HOLD_STUCK } from './spend-alerts.constants';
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

async function cardNames(prisma: PrismaService, ids: string[]): Promise<Map<string, string>> {
  const cards = await prisma.card.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, number: true, set: { select: { name: true } } } });
  return new Map(cards.map((c) => [c.id, `${c.name} ${c.number} (${c.set.name})`]));
}

/** El renglón «carta · acabado · mercado X → Y» (bloques A y C). Sin base conocida (`fromCents=null`) solo dice el mercado nuevo. */
function changeLine(byId: Map<string, string>, r: { cardId: string; productType: string; gradeKey: string; finish: string; fromCents: number | null; toCents: number }, l: MailLocale): string {
  const grade = r.productType === 'graded' ? ` · ${r.gradeKey.replace(/:/g, '').toUpperCase()}` : '';
  const from = r.fromCents == null ? '' : `${mailMoney(r.fromCents, l)} `;
  return `${byId.get(r.cardId) ?? r.cardId} · ${finishLabel(r.finish)}${grade} · ${l === 'en' ? 'market' : 'mercado'} ${from}→ ${mailMoney(r.toCents, l)}`;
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
  const byId = await cardNames(prisma, top.map((r) => r.cardId));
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
      ...top.map((r): DigestRow => ({ kind: 'mono', text: changeLine(byId, r, l) })),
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

interface Unheld {
  entityId: string;
  cardId: string;
  productType: string;
  gradeKey: string;
  finish: string;
  fromCents: number | null;
  toCents: number;
}

/** §FRENO-RETENCION §2: las filas `pricing.brake_failed` del día, por `entityId` distinto: cada uno cuenta una vez (`unheld` > `run` > `held`). */
async function brakeFailures(prisma: PrismaService, createdAt: Range): Promise<{ held: number; unheld: Unheld[]; run: number }> {
  const audit = await prisma.auditLog.findMany({
    where: { action: AUDIT_BRAKE_FAILED, createdAt },
    select: { entityId: true, after: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const held = new Set<string>();
  const unheld = new Map<string, Unheld>();
  const run = new Map<string, number>();
  for (const a of audit) {
    const id = a.entityId ?? '';
    const f = a.after as (Partial<Unheld> & { state?: string; keys?: unknown }) | null;
    if (f?.state === 'run') run.set(id, Array.isArray(f.keys) ? f.keys.length : Number.isSafeInteger((f as { variants?: unknown }).variants) ? ((f as { variants: number }).variants) : 1);
    else if (f?.state === 'held') held.add(id);
    else if (f?.state === 'unheld' && typeof f.cardId === 'string' && Number.isSafeInteger(f.toCents)) unheld.set(id, { ...(f as Unheld), entityId: id });
    else throw new Error(`fallo del freno ${id || '?'} sin datos legibles`);
  }
  // La fila `run:{uuid}` de tanda no dice variantes: su id no choca con ninguna y se suma aparte.
  for (const id of unheld.keys()) {
    held.delete(id);
    run.delete(id);
  }
  for (const id of run.keys()) held.delete(id);
  return { held: held.size, unheld: [...unheld.values()], run: [...run.values()].reduce((s, v) => s + v, 0) };
}

async function stuckBlock(prisma: PrismaService, createdAt: Range): Promise<Localized<DigestBlock> | null> {
  const audit = await prisma.auditLog.findMany({ where: { action: AUDIT_HOLD_STUCK, createdAt }, select: { entityId: true } });
  const n = new Set(audit.map((a) => a.entityId)).size;
  const failed = await brakeFailures(prisma, createdAt);
  const k = failed.held;
  const m = failed.unheld.length;
  const v = failed.run;
  if (n === 0 && k === 0 && m === 0 && v === 0) return null;
  const delta = (u: Unheld) => Math.abs(u.toCents - (u.fromCents ?? 0));
  const top = [...failed.unheld]
    .sort((x, y) => delta(y) - delta(x) || y.toCents - x.toCents || (x.entityId < y.entityId ? -1 : x.entityId > y.entityId ? 1 : 0))
    .slice(0, TOP_CHANGES);
  const byId = top.length > 0 ? await cardNames(prisma, top.map((u) => u.cardId)) : new Map<string, string>();
  return localized((l) => {
    const en = l === 'en';
    const rows: DigestRow[] = [];
    const prose = (text: string) => rows.push({ kind: 'prose', text });
    if (n > 0) prose(en ? `Held prices not settling yet: ${n}. The new price is still held.` : `Precios retenidos sin asentarse: ${n}. El precio nuevo sigue retenido.`);
    if (k === 1) prose(en ? 'The review of 1 held price could not be updated. It is still held.' : 'No se pudo actualizar la revisión de 1 precio retenido. Sigue retenido.');
    else if (k > 1) {
      prose(en ? `The review of ${k} held prices could not be updated. They are still held.` : `No se pudo actualizar la revisión de ${k} precios retenidos. Siguen retenidos.`);
    }
    if (m > 0) {
      if (m === 1) {
        prose(
          en
            ? '1 price with a big change could not be held; it may be published at the new price:'
            : 'No se pudo retener 1 precio con un cambio grande; puede estar publicado con el precio nuevo:',
        );
      } else {
        prose(
          en
            ? `${m} prices with a big change could not be held; they may be published at the new price:`
            : `No se pudieron retener ${m} precios con un cambio grande; pueden estar publicados con el precio nuevo:`,
        );
      }
      for (const u of top) rows.push({ kind: 'mono', text: changeLine(byId, u, l) });
      if (m > TOP_CHANGES) prose(en ? `And ${m - TOP_CHANGES} more.` : `Y ${m - TOP_CHANGES} más.`);
    }
    if (v === 1) {
      prose(en ? 'The big-change check could not run for 1 price; it may be published unchecked.' : 'La revisión de cambios grandes no pudo correr para 1 precio; puede estar publicado sin revisar.');
    } else if (v > 1) {
      prose(
        en
          ? `The big-change check could not run for ${v} prices; some may be published unchecked.`
          : `La revisión de cambios grandes no pudo correr para ${v} precios; alguno puede estar publicado sin revisar.`,
      );
    }
    const base = appUrl('admin/m10', l);
    if (base) rows.push({ kind: 'link', label: en ? 'View prices to review' : 'Ver precios por revisar', url: `${base}#precios-por-revisar` });
    const inventory = m > 0 ? appUrl('admin/m1', l) : null;
    if (inventory) rows.push({ kind: 'link', label: en ? 'Open Inventory' : 'Abrir Inventario', url: inventory });
    return { id: 'C' as const, title: en ? 'Price review' : 'Revisión de precios', rows };
  });
}
