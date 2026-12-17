import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { SettingKey } from '../settings/settings.constants';
import { FxService } from '../pricing/fx.service';
import { TcgcsvCatalogClient } from '../pricing/providers/tcgcsv-singles.provider';
import type { TcgcsvGroupRef } from '../pricing/pricing.types';
import { resolveTcgcsvGroupForSet, scoreGroupCandidates } from '../pricing/providers/tcgcsv-group-match';
import { TcgcsvCallBudget } from './tcgcsv-call-budget';
import { isTcgcsvOrigin } from './tcgcsv-card-name';
import { unlinkedBySet, untryableReason, utcDayStart } from './auto-link-stats';
import { AC_ECHO_MAX_AGE_DAYS, AC_HIGH_VALUE_DEFAULT_CENTS, evaluateAutoConfirm, type AcEcho, type AcGroupData, type AcVerdict } from './auto-confirm-verdict';

/** Acción de bitácora del veredicto del modo `shadow` (PA-1). PA-2 añadirá `catalog.group_autoconfirm` (la real). */
export const AUTO_CONFIRM_SHADOW_ACTION = 'catalog.group_autoconfirm_shadow';
/** Topes de UNA corrida de sombra (propios; no consumen los de la tanda principal). */
export const AUTO_CONFIRM_SHADOW_MAX_SETS = 6;
export const AUTO_CONFIRM_SHADOW_MAX_CALLS = 24;
export const AUTO_CONFIRM_SHADOW_MAX_CANDIDATES = 5;

export type AutoConfirmMode = 'off' | 'shadow';

export interface ShadowRunResult {
  mode: AutoConfirmMode;
  evaluated: number;
  pass: number;
  no: number;
  errors: number;
  tcgcsvCalls: number;
  skipped?: 'off' | 'no_groups';
}

/**
 * Cuerpo de la fila de AuditLog (contrato §B1): `{setId, groupId, reasonCode, evidence}`. `groupId` = ganador, o el mejor candidato si no hubo
 * (null sin candidatos). `evidence` ya trae lo que la bandeja pinta (+ `via` y `detail`, que la bandeja filtra por `kind`).
 */
export function shadowAuditAfter(
  set: { id: string; name: string },
  v: AcVerdict,
  ctx: { unlinked?: number; via?: string | null },
): { setId: string; groupId: number | null; reasonCode: string; evidence: Record<string, unknown> } {
  const best = v.candidates.length ? [...v.candidates].sort((a, b) => b.g1Share - a.g1Share || b.g2Share - a.g2Share)[0] : null;
  const groupId = v.groupId ?? best?.groupId ?? null;
  const groupName = v.groupName ?? best?.name ?? null;
  return {
    setId: set.id,
    groupId,
    reasonCode: v.code === 'ok' ? 'shadow_pass' : v.code,
    evidence: {
      setId: set.id, setName: set.name, cards: v.cards, cardsWithProductId: v.cardsWithProductId, unlinked: ctx.unlinked ?? 0,
      groupId, groupName, candidates: v.candidates, via: ctx.via ?? null, detail: v.detail,
    },
  };
}

/** Dial `auto_confirm_mode` (nace `shadow`). Lectura fallida ⇒ `off` (dinero ante la duda). En PA-1 todo valor ≠ `off` (incluido `on`) es `shadow`. */
export async function autoConfirmMode(settings?: Pick<SettingsService, 'getString'>): Promise<AutoConfirmMode> {
  if (!settings) return 'off';
  try {
    const v = await settings.getString(SettingKey.AUTO_CONFIRM_MODE);
    return v === 'off' ? 'off' : 'shadow';
  } catch {
    return 'off';
  }
}

/**
 * §PRECIOS-AUTO B1 (PA-1 «Sombra y silencio») — evalúa G-1…G-5 de los sets con grupo sin confirmar y GRABA el veredicto en `AuditLog`
 * (`catalog.group_autoconfirm_shadow`). 0 efecto: no escribe `CardSet`, `PriceReference`, `PendingPriceEntry` ni `CardProduct`.
 * Llamadas a TCGCSV: solo `getProducts` de ≤5 grupos candidatos + `getPrices` del ganador, con su propio tope; el `productId` de pokemontcg.io ya
 * está en BD (`Card.tcgplayerId`, 0 llamadas). 1 veredicto por (set, día UTC): repetir la corrida el mismo día = 0 escrituras y 0 llamadas.
 */
@Injectable()
export class AutoConfirmShadowService {
  private readonly logger = new Logger(AutoConfirmShadowService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly tcgcsv: TcgcsvCatalogClient,
    private readonly fx: FxService,
    @Optional() private readonly settings?: SettingsService,
  ) {}

  private async highValueCents(): Promise<number> {
    try {
      const v = await this.settings?.getRaw(SettingKey.AUTO_CONFIRM_HIGH_VALUE_CENTS);
      if (typeof v === 'number' && Number.isInteger(v) && v > 0) return v;
    } catch {
      /* default */
    }
    return AC_HIGH_VALUE_DEFAULT_CENTS;
  }

  /** Sets que esperan al dueño: grupo sin confirmar, ligables por el job y con cartas sin ligar o grupo por B3. Sin veredicto de hoy; los más viejos primero. */
  async pickSets(groups: readonly TcgcsvGroupRef[], limit: number, onlySetIds?: readonly string[], at = new Date()): Promise<{ id: string; unlinked: number; via: string | null }[]> {
    const only = onlySetIds ? new Set(onlySetIds) : null;
    const sets = await this.prisma.cardSet.findMany({
      where: { OR: [{ cardGroupVia: null }, { cardGroupVia: { not: 'confirmed' } }] },
      select: { id: true, name: true, externalId: true, pptSetId: true, series: true, releaseDate: true, cardGroupId: true, cardGroupVia: true },
    });
    const cand = sets.filter((s) => !isTcgcsvOrigin(s.externalId) && untryableReason(s) === null && (!only || only.has(s.id)));
    if (cand.length === 0) return [];
    const unl = new Map((await unlinkedBySet(this.prisma)).map((r) => [r.setId, r.unlinked]));
    const waiting: { id: string; unlinked: number; via: string | null }[] = [];
    for (const s of cand) {
      const unlinked = unl.get(s.id) ?? 0;
      let via: string | null = null;
      if (unlinked === 0) {
        const r = await resolveTcgcsvGroupForSet(s, async () => groups).catch(() => null);
        via = r && r.groupId != null ? r.via : null;
        if (via !== 'b3') continue;
      }
      waiting.push({ id: s.id, unlinked, via });
    }
    if (waiting.length === 0) return [];
    const ids = waiting.map((w) => w.id);
    const rows = await this.prisma.auditLog.groupBy({ by: ['entityId'], where: { action: AUTO_CONFIRM_SHADOW_ACTION, entityId: { in: ids } }, _max: { createdAt: true } });
    const last = new Map(rows.map((r) => [r.entityId, r._max.createdAt?.getTime() ?? -1]));
    const today = utcDayStart(at).getTime();
    return waiting
      .filter((w) => (last.get(w.id) ?? -1) < today)
      .sort((a, b) => (last.get(a.id) ?? -1) - (last.get(b.id) ?? -1) || (a.id < b.id ? -1 : 1))
      .slice(0, limit);
  }

  /** Corrida de sombra. Nunca lanza; sin `groups` (la tanda principal no los trajo y no hay caché) se salta sin llamar a nadie. */
  async run(groups: readonly TcgcsvGroupRef[] | null, opts: { onlySetIds?: readonly string[]; runId?: string; maxSets?: number; maxCalls?: number; retryDelayMs?: number; now?: () => number } = {}): Promise<ShadowRunResult> {
    const out: ShadowRunResult = { mode: 'shadow', evaluated: 0, pass: 0, no: 0, errors: 0, tcgcsvCalls: 0 };
    try {
      out.mode = await autoConfirmMode(this.settings);
      if (out.mode === 'off') return { ...out, skipped: 'off' };
      if (!groups) return { ...out, skipped: 'no_groups' };
      const budget = new TcgcsvCallBudget({ max: opts.maxCalls ?? AUTO_CONFIRM_SHADOW_MAX_CALLS, retryDelayMs: opts.retryDelayMs, now: opts.now });
      const picked = await this.pickSets(groups, opts.maxSets ?? AUTO_CONFIRM_SHADOW_MAX_SETS, opts.onlySetIds);
      for (const s of picked) {
        if (budget.tripped || budget.remaining < 3) break;
        try {
          const v = await this.evaluateSet(s.id, groups, budget, { unlinked: s.unlinked, via: s.via });
          out.evaluated += 1;
          if (v.outcome === 'pass') out.pass += 1;
          else out.no += 1;
        } catch (e) {
          out.errors += 1; // fallo de proveedor: 0 escrituras del set, se reevalúa mañana
          this.logger.warn(`auto-confirm shadow: set ${s.id}: ${(e as Error).message}`);
        }
      }
      out.tcgcsvCalls = budget.used;
      this.logger.log(`auto-confirm shadow: evaluados=${out.evaluated} pasan=${out.pass} no=${out.no} errores=${out.errors} llamadas=${out.tcgcsvCalls}.`);
    } catch (e) {
      out.errors += 1;
      this.logger.warn(`auto-confirm shadow abortada: ${(e as Error).message}`);
    }
    return out;
  }

  /**
   * PA-1a — réplica SOLO LECTURA sobre los sets que el dueño ya confirmó (`cardGroupVia='confirmed'`): ¿la regla elige SU grupo? No graba nada.
   * `k` = la regla eligió el grupo del dueño; `differ` lista los demás con el código. Llama a TCGCSV (con tope): correr con el catálogo de producción.
   */
  async replayConfirmed(groups: readonly TcgcsvGroupRef[], opts: { maxCalls?: number; retryDelayMs?: number } = {}): Promise<{ n: number; k: number; evaluated: number; errors: number; differ: { setId: string; name: string; ownerGroupId: number | null; ruleGroupId: number | null; code: string }[] }> {
    const budget = new TcgcsvCallBudget({ max: opts.maxCalls ?? 1000, retryDelayMs: opts.retryDelayMs });
    const sets = await this.prisma.cardSet.findMany({ where: { cardGroupVia: 'confirmed', cardGroupId: { not: null } }, select: { id: true, name: true, cardGroupId: true }, orderBy: { id: 'asc' } });
    const out = { n: sets.length, k: 0, evaluated: 0, errors: 0, differ: [] as { setId: string; name: string; ownerGroupId: number | null; ruleGroupId: number | null; code: string }[] };
    for (const s of sets) {
      try {
        const v = await this.evaluateSet(s.id, groups, budget, { record: false });
        out.evaluated += 1;
        if (v.outcome === 'pass' && v.groupId === s.cardGroupId) out.k += 1;
        else out.differ.push({ setId: s.id, name: s.name, ownerGroupId: s.cardGroupId, ruleGroupId: v.groupId, code: v.code });
      } catch {
        out.errors += 1;
      }
    }
    return out;
  }

  /** Evalúa UN set y graba el veredicto (salvo `record:false`). Lanza si un proveedor falla (entonces NO graba nada). */
  async evaluateSet(setId: string, groups: readonly TcgcsvGroupRef[], budget: TcgcsvCallBudget, ctx: { unlinked?: number; via?: string | null; record?: boolean } = {}): Promise<AcVerdict> {
    const set = await this.prisma.cardSet.findUniqueOrThrow({
      where: { id: setId },
      select: { id: true, name: true, externalId: true, pptSetId: true, series: true, releaseDate: true, cardGroupId: true, cardGroupVia: true, cards: { select: { id: true, name: true, number: true, tcgplayerId: true, availableFinishes: true } } },
    });
    const ids = new Set<number>(scoreGroupCandidates(set, groups, AUTO_CONFIRM_SHADOW_MAX_CANDIDATES).map((c) => c.groupId));
    if (set.cardGroupId != null) ids.add(set.cardGroupId);
    const r = await resolveTcgcsvGroupForSet(set, async () => groups).catch(() => null);
    if (r && r.groupId != null) ids.add(r.groupId);
    const byId = new Map(groups.map((g) => [g.groupId, g]));
    const data: AcGroupData[] = [];
    // Sin productId en ninguna carta el veredicto es `g1_no_product` sin llamar a nadie.
    const anyPid = set.cards.some((c) => c.tcgplayerId != null);
    for (const gid of anyPid ? [...ids].slice(0, AUTO_CONFIRM_SHADOW_MAX_CANDIDATES) : []) {
      const g = byId.get(gid);
      if (!g) continue;
      const products = await budget.call(() => this.tcgcsv.getProducts(gid));
      data.push({ groupId: gid, name: g.name, publishedOn: g.publishedOn ?? null, products, prices: [] });
    }
    const highValueCents = await this.highValueCents();
    const fx = await this.fx.getCurrent();
    const echo = await this.loadEcho(set.cards.map((c) => c.id));
    const input = { set: { releaseDate: set.releaseDate }, cards: set.cards, groups: data, echo, fx: { rate: fx.rate, bufferPct: fx.bufferPct }, highValueCents };
    let verdict = evaluateAutoConfirm(input);
    if (verdict.outcome === 'pass' && verdict.groupId != null) {
      // Pasó G-1…G-4: ahora sí el precio provisional del grupo ganador (G-5), antes de decidir.
      const winner = data.find((d) => d.groupId === verdict.groupId)!;
      const prices = await budget.call(() => this.tcgcsv.getPrices(winner.groupId));
      winner.prices = prices;
      verdict = evaluateAutoConfirm(input);
    }
    if (ctx.record === false) return verdict;
    await this.audit.log({
      actorUserId: null,
      action: AUTO_CONFIRM_SHADOW_ACTION,
      entityType: 'CardSet',
      entityId: setId,
      after: shadowAuditAfter(set, verdict, ctx),
    });
    return verdict;
  }

  /** Eco de TCGplayer ya en BD (`pokemontcg_io`/`tcgdex`), ≤ 7 días, por (carta, acabado). Solo lectura local. */
  private async loadEcho(cardIds: string[]): Promise<AcEcho[]> {
    if (cardIds.length === 0) return [];
    const since = new Date(utcDayStart().getTime() - AC_ECHO_MAX_AGE_DAYS * 86_400_000);
    // MONEY-REF-EXEMPT: lectura de comparación para el veredicto en sombra; no publica ni cobra nada.
    const rows = await this.prisma.priceReference.findMany({
      where: { cardId: { in: cardIds }, source: { in: ['pokemontcg_io', 'tcgdex'] }, productType: 'raw', gradeKey: 'raw:NM', capturedDate: { gte: since } },
      select: { cardId: true, finish: true, priceMxnCents: true, capturedDate: true },
    });
    const today = utcDayStart().getTime();
    return rows.map((r) => ({ cardId: r.cardId, finish: r.finish, mxnCents: r.priceMxnCents, ageDays: Math.max(0, Math.round((today - r.capturedDate.getTime()) / 86_400_000)) }));
  }
}
