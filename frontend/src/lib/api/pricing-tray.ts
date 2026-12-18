/**
 * §PRECIOS-AUTO C (PA-1) — `GET /admin/pricing/tray`: la bandeja única de precios del dueño.
 * Solo lectura local (super_admin). Forma del contrato: `needsOwner` ≤ 20 filas + `moreCount`, `quiet` (ruido que
 * NO se lista) y `autoResolved`. En PA-1 la autoconfirmación está en sombra: `autoResolved` no se pinta como «hecho solo».
 * Mapeo defensivo: un campo ausente es `null`, nunca un número inventado. Dinero en centavos enteros.
 */
import { apiRequest } from '../api-client';

/** `kind` emitidos en PA-1; los reservados (PA-4/PA-5) y cualquier otro llegan como `string` y se pintan genéricos. */
export const TRAY_KINDS_PA1 = ['group_confirm', 'high_value_veto', 'unlinked_on_sale'] as const;
export type TrayKind = string;

/** El servidor manda solo códigos (contrato §C «Textos»): `code` desconocido se pinta genérico + el código. */
export interface TrayAction { code: string; method: 'POST' | 'GET'; path: string; body: Record<string, unknown> | null }
export interface TrayRow {
  kind: TrayKind;
  key: string;
  reasonCode: string;
  /** Datos para redactar (setName/cardName/n/precios): nunca frases. */
  evidence: Record<string, unknown>;
  valueCents: number | null;
  /** `null` = fila informativa (sin botón) o fila con `actions`. */
  action: TrayAction | null;
  /** Sin preselección (empate): un `confirm_group` por candidato (≤ 3), mismo orden que `evidence.candidates`. Vacío si no hay. */
  actions: TrayAction[];
}
export interface TrayQuiet { promoRoute: number | null; notInProvider: number | null; noMarketWaiting: number | null; casesNoStock: number | null; groupsNoStock: number | null; groupsNoCandidates: number | null; setsFullyLinked: number | null }
export interface TrayResolved { groupsAutoConfirmed: number; cardsLinked: number; cardsPriced: number; holdsReleased: number; premiumFloorPublished: number; pendingClosed: number }
export interface PricingTray {
  generatedAt: string | null;
  autoResolved: TrayResolved;
  needsOwner: TrayRow[];
  moreCount: number;
  quiet: TrayQuiet;
}

type RawAction = { code?: string; method?: string; path?: string; body?: Record<string, unknown> | null };
interface RawTray {
  generatedAt?: string;
  needsOwner?: Array<{
    kind?: string; key?: string; reasonCode?: string; evidence?: Record<string, unknown> | null; valueCents?: number | null;
    action?: RawAction | null;
    actions?: RawAction[] | null;
  }>;
  moreCount?: number;
  autoResolved?: Partial<Record<keyof TrayResolved, number>>;
  quiet?: Partial<Record<keyof TrayQuiet, number>>;
}

const numOrNull = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const n0 = (v: unknown): number => Math.max(0, Number(v) || 0);
/** Tope del contrato: la bandeja nunca pinta más de 20 filas; el resto va en «y N más». */
export const TRAY_MAX_ROWS = 20;

/** La acción solo se acepta si apunta a un endpoint de admin existente (sin rutas externas ni relativas raras). */
function readAction(a: RawAction | null | undefined): TrayAction | null {
  const ok = a && (a.method === 'POST' || a.method === 'GET') && typeof a.code === 'string' && typeof a.path === 'string' && /^\/admin\/[A-Za-z0-9/_:.-]+$/.test(a.path) && !a.path.includes('..');
  return ok ? { code: a.code as string, method: a.method as 'POST' | 'GET', path: a.path as string, body: a.body ?? null } : null;
}

export function readPricingTray(raw: RawTray): PricingTray {
  const rows: TrayRow[] = (raw.needsOwner ?? [])
    .filter((r) => typeof r.kind === 'string' && r.kind !== '' && typeof r.key === 'string')
    .map((r) => {
      const list = Array.isArray(r.actions) ? r.actions.map(readAction).filter((x): x is TrayAction => x != null).slice(0, 3) : [];
      return {
        kind: r.kind as string,
        key: r.key as string,
        reasonCode: typeof r.reasonCode === 'string' ? r.reasonCode : '',
        evidence: r.evidence && typeof r.evidence === 'object' ? r.evidence : {},
        valueCents: numOrNull(r.valueCents),
        action: readAction(r.action),
        actions: list,
      };
    });
  const shown = rows.slice(0, TRAY_MAX_ROWS);
  const q = raw.quiet ?? {};
  return {
    generatedAt: raw.generatedAt ?? null,
    autoResolved: {
      groupsAutoConfirmed: n0(raw.autoResolved?.groupsAutoConfirmed), cardsLinked: n0(raw.autoResolved?.cardsLinked), cardsPriced: n0(raw.autoResolved?.cardsPriced),
      holdsReleased: n0(raw.autoResolved?.holdsReleased), premiumFloorPublished: n0(raw.autoResolved?.premiumFloorPublished), pendingClosed: n0(raw.autoResolved?.pendingClosed),
    },
    needsOwner: shown,
    // Si el servidor mandara de más, lo recortado se suma a «y N más».
    moreCount: Math.max(0, Number(raw.moreCount) || 0) + (rows.length - shown.length),
    quiet: {
      promoRoute: numOrNull(q.promoRoute), notInProvider: numOrNull(q.notInProvider), noMarketWaiting: numOrNull(q.noMarketWaiting),
      casesNoStock: numOrNull(q.casesNoStock), groupsNoStock: numOrNull(q.groupsNoStock), groupsNoCandidates: numOrNull(q.groupsNoCandidates), setsFullyLinked: numOrNull(q.setsFullyLinked),
    },
  };
}

export async function getPricingTray(): Promise<PricingTray> {
  return readPricingTray(await apiRequest<RawTray>('/admin/pricing/tray'));
}

/** La acción de una fila llama a un endpoint YA existente (contrato §C); aquí no hay endpoints de escritura nuevos. */
export async function runTrayAction(action: TrayAction): Promise<void> {
  if (action.method !== 'POST') return; // GET (`open_inventory`) es navegación, no se ejecuta aquí
  await apiRequest(action.path, { method: action.method, body: action.body ?? undefined });
}
