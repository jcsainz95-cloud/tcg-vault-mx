import { dayToIso } from './event-time.util';
import { eventWindow, isCurrentEvent, StageDay, StageEvent } from './event-stage.util';

/**
 * event-page.util.ts — §CARDSHOW-EVENTOS entrega 2 (§2.1 «Página pública», §3.3). Funciones PURAS: etapa de la página pública, validación
 * y valores por omisión del constructor de secciones, y el formato de `left`. Reloj inyectado (`nowMs`) en todo.
 */
export const SECTION_IDS = ['hero', 'partners', 'when', 'entry', 'tournaments', 'vendors', 'faq'] as const;
export type SectionId = (typeof SECTION_IDS)[number];
export const PAGE_STAGES = ['before', 'on_sale', 'live', 'after'] as const;
export type PageStage = (typeof PAGE_STAGES)[number];

export const AFTER_WINDOW_MS = 30 * 24 * 3_600_000; // «el último terminó hace ≤ 30 días»
export const LEFT_EXACT_MAX = 10; // número exacto solo si ≤ 10; si no «available»

export const TEXT_LIMITS = { eyebrow: 60, title: 120, titleAccent: 120, lede: 600, howToArrive: 300 } as const;
export const MAX_HOW_TO_ARRIVE = 10;
export const MAX_WINNERS = 40;
export const WINNER_NAME_MAX = 80;

export interface PageSection {
  id: SectionId;
  visible: boolean;
  texts: { eyebrow?: string; title?: string; titleAccent?: string; lede?: string; howToArrive?: string[] };
}
export interface PageDoc {
  sections: PageSection[];
}
export interface RecapDoc {
  winners: { tournamentId: string; place: number; name: string }[];
}

export interface PageEventLite extends StageEvent {
  id: string;
  days: readonly StageDay[];
}

/** Etapa de la página pública (§2.1) y los eventos que la explican. */
export function computePageStage(events: readonly PageEventLite[], nowMs: number): { stage: PageStage; current: PageEventLite | null; last: PageEventLite | null } {
  const current = events
    .filter((e) => isCurrentEvent(e, e.days, nowMs))
    .sort((a, b) => (eventWindow(a, a.days).start ?? Infinity) - (eventWindow(b, b.days).start ?? Infinity))[0];
  if (current) {
    const { start } = eventWindow(current, current.days);
    return { stage: start !== null && nowMs >= start ? 'live' : 'on_sale', current, last: null };
  }
  let last: PageEventLite | null = null;
  let lastEnd = -Infinity;
  for (const e of events) {
    if (e.isLegacy || e.cancelledAt || !e.announceAt || e.announceAt.getTime() > nowMs) continue;
    const { end } = eventWindow(e, e.days);
    if (end !== null && end < nowMs && end > lastEnd) {
      last = e;
      lastEnd = end;
    }
  }
  if (last && nowMs - lastEnd <= AFTER_WINDOW_MS) return { stage: 'after', current: null, last };
  return { stage: 'before', current: null, last: null };
}

/** `null` sin cupo; número exacto solo si ≤ 10; si no `'available'`. Nunca negativo. */
export function formatLeft(capacity: number | null, occupied: number): number | 'available' | null {
  if (capacity === null) return null;
  const left = Math.max(0, capacity - occupied);
  return left <= LEFT_EXACT_MAX ? left : 'available';
}

export function defaultSections(eventName: string): PageDoc {
  return {
    sections: SECTION_IDS.map((id) => ({
      id,
      visible: true,
      texts: id === 'hero' ? { eyebrow: '', title: eventName, titleAccent: '', lede: '' } : id === 'when' ? { howToArrive: [] } : {},
    })),
  };
}

/** Un `pageJson`/`pageDraftJson` vacío (`{}`) o malformado ⇒ valores por omisión del evento. */
export function readPage(raw: unknown, eventName: string): PageDoc {
  const r = raw as { sections?: unknown } | null;
  if (!r || !Array.isArray(r.sections) || r.sections.length === 0) return defaultSections(eventName);
  try {
    return validatePage(r, () => new Error('stored page malformed'));
  } catch {
    return defaultSections(eventName);
  }
}

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/; // sin NUL ni controles (permite \n y \t)

function checkText(v: unknown, field: string, max: number, fail: (field: string, msg?: string) => Error): string {
  if (typeof v !== 'string') throw fail(field, 'must be a string');
  const t = v.trim();
  if (t.length > max) throw fail(field, `max ${max} characters`);
  if (CONTROL.test(t)) throw fail(field, 'control characters not allowed');
  return t;
}

/** Valida y normaliza `{sections}`; `fail` fabrica el error 400 (campo, mensaje). ⛔ `id` desconocido o repetido, texto donde no toca ⇒ error. */
export function validatePage(raw: unknown, fail: (field: string, msg?: string) => Error): PageDoc {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw fail('sections', 'object expected');
  const body = raw as Record<string, unknown>;
  if (!Array.isArray(body.sections)) throw fail('sections', 'array expected');
  if (body.sections.length > SECTION_IDS.length) throw fail('sections', 'too many sections');
  const seen = new Set<string>();
  const out: PageSection[] = [];
  body.sections.forEach((s, i) => {
    const f = `sections[${i}]`;
    if (!s || typeof s !== 'object' || Array.isArray(s)) throw fail(f, 'object expected');
    const sec = s as Record<string, unknown>;
    for (const k of Object.keys(sec)) if (!['id', 'visible', 'texts'].includes(k)) throw fail(`${f}.${k}`, 'unknown property');
    if (typeof sec.id !== 'string' || !(SECTION_IDS as readonly string[]).includes(sec.id)) throw fail(`${f}.id`, 'unknown section id');
    if (seen.has(sec.id)) throw fail(`${f}.id`, 'duplicate section id');
    seen.add(sec.id);
    if (typeof sec.visible !== 'boolean') throw fail(`${f}.visible`, 'boolean expected');
    const id = sec.id as SectionId;
    const textsRaw = sec.texts === undefined ? {} : sec.texts;
    if (!textsRaw || typeof textsRaw !== 'object' || Array.isArray(textsRaw)) throw fail(`${f}.texts`, 'object expected');
    const t = textsRaw as Record<string, unknown>;
    const texts: PageSection['texts'] = {};
    const allowed = id === 'hero' ? ['eyebrow', 'title', 'titleAccent', 'lede'] : id === 'when' ? ['howToArrive'] : [];
    for (const k of Object.keys(t)) if (!allowed.includes(k)) throw fail(`${f}.texts.${k}`, 'not allowed in this section');
    if (id === 'hero') {
      for (const k of ['eyebrow', 'title', 'titleAccent', 'lede'] as const) if (t[k] !== undefined) texts[k] = checkText(t[k], `${f}.texts.${k}`, TEXT_LIMITS[k], fail);
    }
    if (id === 'when' && t.howToArrive !== undefined) {
      if (!Array.isArray(t.howToArrive)) throw fail(`${f}.texts.howToArrive`, 'array expected');
      if (t.howToArrive.length > MAX_HOW_TO_ARRIVE) throw fail(`${f}.texts.howToArrive`, `max ${MAX_HOW_TO_ARRIVE} items`);
      texts.howToArrive = t.howToArrive.map((x, j) => checkText(x, `${f}.texts.howToArrive[${j}]`, TEXT_LIMITS.howToArrive, fail)).filter((x) => x !== '');
    }
    out.push({ id, visible: sec.visible, texts });
  });
  return { sections: out };
}

/** Valida `recap` = `{winners:[{tournamentId, place, name}]}`; `validTournamentIds` = torneos del evento. */
export function validateRecap(raw: unknown, validTournamentIds: ReadonlySet<string>, fail: (field: string, msg?: string) => Error): RecapDoc {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw fail('recap', 'object or null expected');
  const r = raw as Record<string, unknown>;
  for (const k of Object.keys(r)) if (k !== 'winners') throw fail(`recap.${k}`, 'unknown property');
  if (!Array.isArray(r.winners) || r.winners.length > MAX_WINNERS) throw fail('recap.winners', 'array expected');
  const winners = r.winners.map((w, i) => {
    const f = `recap.winners[${i}]`;
    if (!w || typeof w !== 'object' || Array.isArray(w)) throw fail(f, 'object expected');
    const x = w as Record<string, unknown>;
    for (const k of Object.keys(x)) if (!['tournamentId', 'place', 'name'].includes(k)) throw fail(`${f}.${k}`, 'unknown property');
    if (typeof x.tournamentId !== 'string' || !validTournamentIds.has(x.tournamentId)) throw fail(`${f}.tournamentId`, 'unknown tournament');
    if (typeof x.place !== 'number' || !Number.isInteger(x.place) || x.place < 1 || x.place > 8) throw fail(`${f}.place`, 'integer 1..8 expected');
    const name = checkText(x.name, `${f}.name`, WINNER_NAME_MAX, fail);
    if (name === '') throw fail(`${f}.name`, 'required');
    return { tournamentId: x.tournamentId, place: x.place, name };
  });
  return { winners };
}

export const isoDays = (days: readonly StageDay[]): string[] => [...days].map((d) => dayToIso(d.date)).sort();
