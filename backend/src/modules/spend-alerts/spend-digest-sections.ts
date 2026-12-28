/**
 * spend-digest-sections.ts — 💰 §CORREOS-RESUMEN (docs/API_CONTRACT_CORREOS_RESUMEN.md §2, §3, §5): lector de los tres bloques
 * internos del resumen de las 08:00 (A precios liberados, B vendedores del Card Show, C precios sin asentarse) y sus textos exactos.
 * También los renglones de «Falta una parte» y «Lo que faltaba», incluido el de ventas ilegibles (§3; no es un bloque: no se recupera).
 * Todo sale de la base al armar; el dinero son centavos enteros y solo se formatea con `mailMoney`. ⛔ El bloque B no trae teléfono,
 * correo ni apellido completo: la consulta ni siquiera los lee (salvo la inicial del apellido).
 */
import { Finish, ProductType } from '@prisma/client';
import { variantKey } from '../../common/variant-key';
import type { MailAttachment } from '../mail/mail.port';
import { PrismaService } from '../../prisma/prisma.service';
import { appUrl } from '../buylist/mail-shell';
import { GAME_LABEL } from '../card-show/eventos/card-show-signup.templates';
import { finishLabel } from '../pricing/price-evidence.service';
import type { PricingService } from '../pricing/pricing.service';
import { mxDaysRange, nextYmd, prevYmd } from './mx-day';
import type { BrakeCard, BrakeLists } from './spend-digest-cap';
import { AUDIT_BRAKE_FAILED, AUDIT_DIGEST_BLOCK_MISSING, AUDIT_HOLD_RELEASED, AUDIT_HOLD_STUCK } from './spend-alerts.constants';
import { mailDay, mailMoney, MailLocale } from './spend-alert-text';

export const DIGEST_BLOCK_IDS = ['A', 'B', 'C'] as const;
export type DigestBlockId = (typeof DIGEST_BLOCK_IDS)[number];

export type DigestRow = { kind: 'prose' | 'mono'; text: string } | { kind: 'link'; label: string; url: string };
export interface DigestBlock {
  id: DigestBlockId;
  title: string;
  rows: DigestRow[];
  /** Solo el C con cartas sin retener o sin revisar: dónde están sus renglones, para el tope por correo (`capBrakeLists`). */
  brake?: BrakeLists;
}
/** Lo que el correo pinta además de lo de siempre: «Falta una parte», «Lo que faltaba» y los bloques en orden. */
export interface DigestSections {
  missing: string[];
  closing: string[];
  blocks: DigestBlock[];
  /** Los CSV de los bloques C recortados (§FRENO-RETENCION «Tope»). */
  attachments?: MailAttachment[];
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

/** Lo que el bloque C consulta de `pricing` al armar el correo (§FRENO-RETENCION §2). */
export type BrakePricing = Pick<PricingService, 'vigenteReviewCases' | 'marketMovesSince'>;

/** §FRENO-RETENCION §2: la hora de México a la que sale el resumen y en la que cortan las filas del freno. */
const BRAKE_WINDOW_HOUR = 8;

/** Lee y arma un bloque del día de México `day`; `null` si no hay nada que decir. LANZA si no se puede leer (el llamador decide). */
export function readDigestBlock(prisma: PrismaService, id: DigestBlockId, day: string, pricing: () => BrakePricing): Promise<Localized<DigestBlock> | null> {
  const range = mxDaysRange(day, day);
  const createdAt = { gte: range.gte, lt: range.lt };
  if (id === 'A') return releasedBlock(prisma, createdAt);
  if (id === 'B') return vendorsBlock(prisma, createdAt);
  return stuckBlock(prisma, day, createdAt, pricing);
}

/** Las 08:00 de México del día `day`. */
const brakeHourOf = (day: string): Date => new Date(mxDaysRange(day, day).gte.getTime() + BRAKE_WINDOW_HOUR * 3_600_000);

/**
 * §FRENO-RETENCION «Inicio» (FR-19): desde dónde lee el bloque C del día `day` las filas del freno, según la corrida de D−1.
 * Salió (`sent`/`empty`) y con C leído ⇒ lo que ocurrió después de esa corrida aunque fuera antes de las 08:00 de D. Falló, sigue
 * enviando o salió sin C ⇒ D 08:00: su reintento o su recuperación releen la ventana entera de D−1. Nunca corrió ⇒ D−1 08:00.
 */
async function brakeWindowStart(prisma: PrismaService, day: string): Promise<Date> {
  const previous = prevYmd(day);
  const run = await prisma.spendDigestRun.findUnique({ where: { day: new Date(`${previous}T00:00:00.000Z`) }, select: { status: true, sentAt: true } });
  if (!run) return brakeHourOf(previous);
  const eight = brakeHourOf(day);
  if ((run.status !== 'sent' && run.status !== 'empty') || !run.sentAt || run.sentAt >= eight) return eight;
  const missed = await prisma.auditLog.count({ where: { action: AUDIT_DIGEST_BLOCK_MISSING, entityId: `${previous}:C` } });
  return missed > 0 ? eight : run.sentAt;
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

/** El rótulo de un renglón: «nombre número (set) · acabado · grado». */
function cardLabel(byId: Map<string, string>, r: { cardId: string; productType: string; gradeKey: string; finish: string }): string {
  const grade = r.productType === 'graded' ? ` · ${r.gradeKey.replace(/:/g, '').toUpperCase()}` : '';
  return `${byId.get(r.cardId) ?? r.cardId} · ${finishLabel(r.finish)}${grade}`;
}

/** El renglón «carta · acabado · mercado X → Y» (bloques A y C). Sin base conocida (`fromCents=null`) solo dice el mercado nuevo; sin mercado, «—». */
function changeLine(byId: Map<string, string>, r: { cardId: string; productType: string; gradeKey: string; finish: string; fromCents: number | null; toCents: number | null }, l: MailLocale): string {
  const from = r.fromCents == null ? '' : `${mailMoney(r.fromCents, l)} `;
  return `${cardLabel(byId, r)} · ${l === 'en' ? 'market' : 'mercado'} ${from}→ ${r.toCents == null ? '—' : mailMoney(r.toCents, l)}`;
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

/** Las cuatro columnas que identifican una variante del freno (`variantKey`). */
interface BrakeVariant {
  cardId: string;
  productType: ProductType;
  gradeKey: string;
  finish: Finish;
}
/** Una fila `pricing.brake_failed` ya leída, para UNA variante (la de tanda `run:{uuid}` da una por cada `keys`). */
interface BrakeEntry {
  state: 'held' | 'unheld' | 'run';
  at: Date;
  fromCents: number | null;
  toCents: number;
}
interface Unheld extends BrakeVariant {
  entityId: string;
  fromCents: number | null;
  toCents: number;
}
interface Unchecked extends BrakeVariant {
  entityId: string;
  /** La hora del PRIMER fallo de la variante en la ventana. */
  at: Date;
}
interface BrakeSummary {
  held: number;
  ready: number;
  unheld: Unheld[];
  run: Unchecked[];
}

const CASE_BATCH = 500;

function variantOfKey(vk: unknown): BrakeVariant | null {
  if (typeof vk !== 'string') return null;
  const [cardId, productType, gradeKey, finish, extra] = vk.split('|');
  if (extra !== undefined || !cardId || !gradeKey) return null;
  if (!(productType in ProductType) || !(finish in Finish)) return null;
  return { cardId, productType: productType as ProductType, gradeKey, finish: finish as Finish };
}

/** Las filas por variante distinta, en orden de fallo (`at`). Una fila ilegible LANZA: todo el bloque queda sin leer. */
async function brakeRows(prisma: PrismaService, createdAt: Range): Promise<Map<string, { variant: BrakeVariant; entries: BrakeEntry[] }>> {
  const audit = await prisma.auditLog.findMany({
    where: { action: AUDIT_BRAKE_FAILED, createdAt },
    select: { entityId: true, after: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const out = new Map<string, { variant: BrakeVariant; entries: BrakeEntry[] }>();
  for (const a of audit) {
    const unreadable = () => new Error(`fallo del freno ${a.entityId ?? '?'} sin datos legibles`);
    const f = a.after as { state?: unknown; at?: unknown; keys?: unknown; cardId?: unknown; productType?: unknown; gradeKey?: unknown; finish?: unknown; fromCents?: unknown; toCents?: unknown } | null;
    if (!f || (f.state !== 'held' && f.state !== 'unheld' && f.state !== 'run') || typeof f.at !== 'string') throw unreadable();
    const at = new Date(f.at);
    if (Number.isNaN(at.getTime())) throw unreadable();
    const batch = f.state === 'run' && f.keys !== undefined;
    if (batch && (!Array.isArray(f.keys) || f.keys.length === 0)) throw unreadable();
    const keys = batch ? (f.keys as unknown[]) : [`${String(f.cardId)}|${String(f.productType)}|${String(f.gradeKey)}|${String(f.finish)}`];
    if (!batch && typeof f.cardId !== 'string') throw unreadable();
    if (f.state === 'unheld' && (!Number.isSafeInteger(f.toCents) || !(f.fromCents === null || Number.isSafeInteger(f.fromCents)))) throw unreadable();
    for (const k of keys) {
      const variant = variantOfKey(k);
      if (!variant) throw unreadable();
      const vk = variantKey(variant);
      let slot = out.get(vk);
      if (!slot) out.set(vk, (slot = { variant, entries: [] }));
      slot.entries.push({ state: f.state, at, fromCents: (f.fromCents as number | null | undefined) ?? null, toCents: (f.toCents as number | undefined) ?? 0 });
    }
  }
  for (const slot of out.values()) slot.entries.sort((x, y) => x.at.getTime() - y.at.getTime());
  return out;
}

/**
 * §FRENO-RETENCION §2: cada variante cuenta UNA vez, según el caso VIGENTE al armar el correo. Con caso y solo filas `held` ⇒ `held`;
 * con caso que CUBRE todo lo que falló (`unheld`: su base es el `fromCents` de la más antigua; `run`: nació antes de su `at`) ⇒ `ready`;
 * sin caso o sin cubrir ⇒ `unheld`, si no `run`; solo `held` y sin caso ⇒ no sale.
 */
async function brakeFailures(prisma: PrismaService, createdAt: Range, pricing: () => BrakePricing): Promise<BrakeSummary> {
  const rows = await brakeRows(prisma, createdAt);
  const out: BrakeSummary = { held: 0, ready: 0, unheld: [], run: [] };
  if (rows.size === 0) return out;
  const variants = [...rows.values()].map((r) => r.variant);
  const reader = pricing();
  const cases = new Map<string, { baselineMxnCents: number | null; createdAt: Date }>();
  for (let i = 0; i < variants.length; i += CASE_BATCH) {
    for (const [k, c] of await reader.vigenteReviewCases(variants.slice(i, i + CASE_BATCH))) cases.set(k, c);
  }
  for (const [vk, { variant, entries }] of rows) {
    const unheld = entries.filter((e) => e.state === 'unheld');
    const run = entries.filter((e) => e.state === 'run');
    const c = cases.get(vk);
    if (c) {
      if (unheld.length === 0 && run.length === 0) {
        out.held += 1;
        continue;
      }
      const base = unheld.length === 0 || (unheld[0].fromCents !== null && c.baselineMxnCents === unheld[0].fromCents);
      if (base && run.every((e) => c.createdAt.getTime() < e.at.getTime())) {
        out.ready += 1;
        continue;
      }
    }
    if (unheld.length > 0) out.unheld.push({ ...variant, entityId: vk, fromCents: unheld[0].fromCents, toCents: unheld[unheld.length - 1].toCents });
    else if (run.length > 0) out.run.push({ ...variant, entityId: vk, at: run[0].at });
  }
  return out;
}

/** `{ruta}` / `{path}` del «Qué hacer» CON su aviso de IVA, comisión y precio fijo (§FRENO-RETENCION §2): uno solo para `unheld` y `run`. */
const OVERRIDE_HOW: Localized<string> = {
  es: 'Inventario (editar) → Master Set → la carta → Precios → Venta (y Compra) → «Override» → «Guardar precios» (en Venta es antes de IVA y comisión; queda fijo hasta que lo quites)',
  en: 'Inventory (edit) → Master Set → the card → Prices → Sell (and Buy) → “Override” → “Save prices” (Sell is before VAT and the payment fee; it stays until you remove it)',
};

const byEntity = (x: { entityId: string }, y: { entityId: string }): number => (x.entityId < y.entityId ? -1 : x.entityId > y.entityId ? 1 : 0);

interface Move extends BrakeVariant {
  entityId: string;
  fromCents: number | null;
  toCents: number | null;
}

/** Cambio en proporción, suba o baje (≥ 1); sin mercado anterior (o sin vigente) ⇒ 0, al final. */
const changeRatio = (m: Move): number => (m.fromCents && m.toCents ? Math.max(m.toCents / m.fromCents, m.fromCents / m.toCents) : 0);

/** Los renglones `run` con su mercado anterior (misma fuente) → vigente, de mayor a menor cambio en proporción. */
async function runMoves(run: Unchecked[], pricing: () => BrakePricing): Promise<Move[]> {
  const moves = await pricing().marketMovesSince(run.map((u) => ({ key: u, failedAt: u.at })));
  return run
    .map((u): Move => {
      const m = moves.get(u.entityId);
      return { ...u, fromCents: m?.fromMxnCents ?? null, toCents: m?.toMxnCents ?? null };
    })
    .sort((x, y) => changeRatio(y) - changeRatio(x) || byEntity(x, y));
}

async function stuckBlock(prisma: PrismaService, day: string, createdAt: Range, pricing: () => BrakePricing): Promise<Localized<DigestBlock> | null> {
  const audit = await prisma.auditLog.findMany({ where: { action: AUDIT_HOLD_STUCK, createdAt }, select: { entityId: true } });
  const n = new Set(audit.map((a) => a.entityId)).size;
  // Las filas del freno cortan a las 08:00 (por su hora de ESCRITURA: una fila que entra tarde sale en la ventana en que entró).
  const brakeAt = { gte: await brakeWindowStart(prisma, day), lt: brakeHourOf(nextYmd(day)) };
  const failed = await brakeFailures(prisma, brakeAt, pricing);
  const k = failed.held;
  const r = failed.ready;
  const m = failed.unheld.length;
  const v = failed.run.length;
  if (n === 0 && k === 0 && r === 0 && m === 0 && v === 0) return null;
  const delta = (u: Unheld) => Math.abs(u.toCents - (u.fromCents ?? 0));
  const unheld = [...failed.unheld].sort((x, y) => delta(y) - delta(x) || y.toCents - x.toCents || byEntity(x, y));
  const run = v === 0 ? [] : await runMoves(failed.run, pricing);
  const byId = await cardNames(prisma, [...unheld, ...run].map((u) => u.cardId));
  const card = (u: Unheld | Move): BrakeCard => ({ label: cardLabel(byId, u), fromCents: u.fromCents, toCents: u.toCents });
  const lists = { unheld: unheld.map(card), run: run.map(card) };
  return localized((l) => {
    const en = l === 'en';
    const rows: DigestRow[] = [];
    let unheldStart = 0;
    let runStart = 0;
    const prose = (text: string) => rows.push({ kind: 'prose', text });
    if (n > 0) prose(en ? `Held prices not settling yet: ${n}. The new price is still held.` : `Precios retenidos sin asentarse: ${n}. El precio nuevo sigue retenido.`);
    if (k === 1) {
      prose(en ? 'The review of 1 held price could not be updated. It is still held. Nothing for you to do.' : 'No se pudo actualizar la revisión de 1 precio retenido. Sigue retenido. No tienes que hacer nada.');
    } else if (k > 1) {
      prose(
        en
          ? `The review of ${k} held prices could not be updated. They are still held. Nothing for you to do.`
          : `No se pudo actualizar la revisión de ${k} precios retenidos. Siguen retenidos. No tienes que hacer nada.`,
      );
    }
    if (r === 1) {
      prose(
        en
          ? '1 price whose check failed is now held. Nothing for you to do; you can decide it under “View prices to review”.'
          : '1 precio cuya revisión falló ya está retenido. No tienes que hacer nada; puedes decidirlo en «Ver precios por revisar».',
      );
    } else if (r > 1) {
      prose(
        en
          ? `${r} prices whose check failed are now held. Nothing for you to do; you can decide them under “View prices to review”.`
          : `${r} precios cuya revisión falló ya están retenidos. No tienes que hacer nada; puedes decidirlos en «Ver precios por revisar».`,
      );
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
      prose(
        en
          ? `What to do: check each price on the list. If it is right, nothing; if not: ${OVERRIDE_HOW.en}. Do not count on it being held automatically.`
          : `Qué hacer: mira cada precio de la lista. Si está bien, nada; si no: ${OVERRIDE_HOW.es}. No cuentes con que se retenga solo.`,
      );
      unheldStart = rows.length;
      for (const u of unheld) rows.push({ kind: 'mono', text: changeLine(byId, u, l) });
    }
    if (v === 1) {
      prose(en ? 'I could not check whether 1 price changed sharply; it may be published unchecked.' : 'No pude revisar si 1 precio cambió de golpe; puede estar publicado sin revisar.');
    } else if (v > 1) {
      prose(
        en
          ? `I could not check whether ${v} prices changed sharply; they may be published unchecked.`
          : `No pude revisar si ${v} precios cambiaron de golpe; pueden estar publicados sin revisar.`,
      );
    }
    if (v > 0) {
      prose(
        en
          ? `What to do: not all will have changed. Check the top ones first: they changed the most. If one looks wrong: ${OVERRIDE_HOW.en}.`
          : `Qué hacer: no todos habrán cambiado. Mira primero los de arriba: son los que más cambiaron. Si uno no te cuadra: ${OVERRIDE_HOW.es}.`,
      );
      runStart = rows.length;
      for (const u of run) rows.push({ kind: 'mono', text: changeLine(byId, u, l) });
    }
    const base = appUrl('admin/m10', l);
    if (base) rows.push({ kind: 'link', label: en ? 'View prices to review' : 'Ver precios por revisar', url: `${base}#precios-por-revisar` });
    const inventory = m > 0 || v > 0 ? appUrl('admin/m1', l) : null;
    if (inventory) rows.push({ kind: 'link', label: en ? 'Open Inventory' : 'Abrir Inventario', url: inventory });
    const brake = m > 0 || v > 0 ? { day, unheld: { start: unheldStart, cards: lists.unheld }, run: { start: runStart, cards: lists.run } } : undefined;
    return { id: 'C' as const, title: en ? 'Price review' : 'Revisión de precios', rows, ...(brake ? { brake } : {}) };
  });
}
