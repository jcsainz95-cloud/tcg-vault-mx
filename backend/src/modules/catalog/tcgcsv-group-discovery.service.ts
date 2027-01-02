import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { normalizeMatchText } from '../../common/card-version';
import { TcgcsvCatalogClient } from '../pricing/providers/tcgcsv-singles.provider';
import { CatalogAutoStateService } from './catalog-auto-state.service';
import { AuditService } from '../audit/audit.service';
import { normalizeCardNumber } from './card-product-resolver.service';

/** §MOTOR-CARTAS B4: un promo NUEVO con esta fracción de sus (nombre+número) en un set local, de cualquier fecha, ya está cubierto. */
const PROMO_COPY_FRACTION = 0.8;
import { auditGroupQuarantine, bestContentOverlap, cardNameFromProduct, identityKey } from './catalog-identity';
import { isTcgcsvOrigin, tcgcsvSetExternalId } from './tcgcsv-card-name';
import { computeExpansionFloor } from './tcgcsv-floor';
import { TCGCSV_IMPORTABLE_GROUPS } from './tcgcsv-importable-groups';
import { parseTcgcsvCardName } from './tcgcsv-card-name';
import { evaluateDiscoveryGroup, isLivePromoSet, isRenewedPublishedOn, MAX_NEW_GROUPS_PER_RUN, PROMO_NAME_PATTERN } from './tcgcsv-group-discovery';

interface LiveSet {
  id: string;
  localId: string;
  name: string;
  series?: string;
}

export interface DiscoveryRun {
  /** grupos elegibles a importar en ESTA corrida (tope de nuevos ya aplicado), sin la semilla. */
  eligible: { groupId: number; name: string }[];
  quarantined: { groupId: number; name: string; reasons: string[] }[];
  summary: { scanned: number; eligible: number; quarantined: number; ignored: number };
}

/**
 * TcgcsvGroupDiscoveryService (AUTO-F, docs/specs/AUTO_CATALOGO.md §F) - descubre grupos de promos de TCGCSV que el catalogo
 * local no cubre. SIN estado: se reevalua cada corrida. §MOTOR-CARTAS B3: los sets «vivos» y sus cartas salen de la base (sets no
 * `tcgcsv:`), sin red a pokemontcg.io. Fail-closed: base sin ningun set vivo => 0 descubrimientos.
 * Nunca escribe cartas; solo decide. La importacion la hace el MISMO `TcgcsvSetImportService` (guardia, lock, todo-o-nada).
 */
@Injectable()
export class TcgcsvGroupDiscoveryService {
  private readonly logger = new Logger(TcgcsvGroupDiscoveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tcgcsv: TcgcsvCatalogClient,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly autoState?: CatalogAutoStateService,
  ) {}

  private static numKey(raw: string | null | undefined): string {
    const n = normalizeCardNumber(raw ?? '');
    return n.replace(/^[A-Z]+(?=\d)/, '').replace(/^0+(?=\d)/, '');
  }
  private static cardKey(name: string, number: string | null | undefined): string {
    return `${normalizeMatchText(name)}|${TcgcsvGroupDiscoveryService.numKey(number)}`;
  }

  /** `evaluate(groupId)` del contrato: veredicto de UN grupo contra los sets locales. */
  async evaluate(groupId: number, now = new Date()) {
    const liveSets = await this.liveSets();
    const groups = await this.tcgcsv.listGroups();
    const firstSeen = await this.seen(groups, now);
    const group = groups.find((g) => g.groupId === groupId);
    if (!group) return { verdict: 'ignore' as const, reasons: ['group_unknown'] };
    return this.evaluateGroup(group, liveSets, now, firstSeen);
  }

  /** Sets Pokémon de la base que NO nacieron de TCGCSV. */
  private async liveSets(): Promise<LiveSet[]> {
    const rows = await this.prisma.cardSet.findMany({ where: { game: 'pokemon' }, select: { id: true, externalId: true, name: true, series: true } });
    return rows.filter((r) => !isTcgcsvOrigin(r.externalId)).map((r) => ({ id: r.externalId, localId: r.id, name: r.name, series: r.series ?? undefined }));
  }

  private async evaluateGroup(group: { groupId: number; name: string; publishedOn?: string }, liveSets: LiveSet[], now: Date, firstSeen?: Record<string, string>) {
    const products = await this.tcgcsv.getCardProducts(group.groupId);
    const maxContentMatch = await this.maxContentMatch(products, liveSets);
    const result = evaluateDiscoveryGroup({
      group,
      products: products.map((p) => ({ name: p.name, number: p.number })),
      liveSets,
      maxContentMatch,
      now,
      firstSeenAt: firstSeen?.[String(group.groupId)] ?? null,
    });
    if (result.verdict !== 'ignore' && (await this.copyOfLocalSet(products))) return { verdict: 'ignore' as const, reasons: ['content_covered'] };
    return result;
  }

  private async copyOfLocalSet(products: { name: string; number: string | null }[]): Promise<boolean> {
    const keys = products.filter((p) => (p.number ?? '').trim() !== '').map((p) => identityKey(cardNameFromProduct(p.name, p.number), p.number!));
    if (keys.length === 0) return false;
    const sets = await this.prisma.cardSet.findMany({ where: { game: 'pokemon' }, select: { id: true } });
    return (await bestContentOverlap(this.prisma, sets.map((s) => s.id), keys)) >= PROMO_COPY_FRACTION;
  }

  /** Persiste (best-effort) la primera vez que vimos cada grupo con `publishedOn` renovado; sin estado inyectado => sin senal. */
  private async seen(groups: { groupId: number; publishedOn?: string }[], now: Date): Promise<Record<string, string> | undefined> {
    if (!this.autoState) return undefined;
    try {
      return await this.autoState.recordFirstSeen(groups.filter((g) => isRenewedPublishedOn(g.publishedOn)).map((g) => g.groupId), now);
    } catch (e) {
      this.logger.warn(`discovery: no se pudo persistir firstSeen (${(e as Error).message}).`);
      return undefined;
    }
  }

  /**
   * Mayor fraccion de productos con numero cuyo (nombre+numero) coincide con las cartas de UN set promo local de origen pokemontcg.io
   * (NO con lo importado de TCGCSV).
   */
  private async maxContentMatch(products: { name: string; number: string | null }[], liveSets: LiveSet[]): Promise<number> {
    const numbered = products.filter((p) => (p.number ?? '').trim() !== '');
    if (numbered.length === 0) return 0;
    const keys = numbered.map((p) => {
      const parsed = parseTcgcsvCardName(p.name, p.number);
      return TcgcsvGroupDiscoveryService.cardKey(parsed.ok ? parsed.name : p.name, p.number);
    });
    let best = 0;
    for (const set of liveSets.filter(isLivePromoSet)) {
      const cards = await this.prisma.card.findMany({ where: { setId: set.localId }, select: { name: true, number: true } });
      const live = new Set(cards.map((c) => TcgcsvGroupDiscoveryService.cardKey(c.name, c.number)));
      best = Math.max(best, keys.filter((k) => live.has(k)).length / numbered.length);
    }
    return best;
  }

  async discover(now = new Date()): Promise<DiscoveryRun> {
    const run: DiscoveryRun = { eligible: [], quarantined: [], summary: { scanned: 0, eligible: 0, quarantined: 0, ignored: 0 } };
    const liveSets = await this.liveSets();
    if (liveSets.length === 0) return run; // fail-closed
    const groups = await this.tcgcsv.listGroups();
    run.summary.scanned = groups.length;
    const firstSeen = await this.seen(groups, now);
    const seedIds = new Set(TCGCSV_IMPORTABLE_GROUPS.map((g) => g.groupId));
    // §MOTOR-CARTAS B6: lo ya creado lo decide lo GUARDADO (`tcgcsvKind`), no el nombre actual del grupo.
    const local = await this.prisma.cardSet.findMany({
      where: { externalId: { in: groups.map((g) => tcgcsvSetExternalId(g.groupId)) } },
      select: { externalId: true, tcgcsvKind: true },
    });
    const kindOf = new Map(local.map((s) => [s.externalId, s.tcgcsvKind]));
    const own = groups.filter((g) => !seedIds.has(g.groupId) && kindOf.has(tcgcsvSetExternalId(g.groupId)) && kindOf.get(tcgcsvSetExternalId(g.groupId)) !== 'expansion');
    const candidates = groups.filter((g) => !seedIds.has(g.groupId) && !kindOf.has(tcgcsvSetExternalId(g.groupId)) && !g.nameTooLong && PROMO_NAME_PATTERN.test(g.name));
    run.summary.ignored = groups.filter((g) => !seedIds.has(g.groupId)).length - candidates.length - own.length;
    // §MOTOR-CARTAS B3: solo se CREAN grupos por encima del piso.
    const floor = candidates.length > 0 ? await computeExpansionFloor(this.prisma, this.tcgcsv, groups) : null;
    const eligibleAll: { groupId: number; name: string }[] = [];
    for (const g of candidates) {
      if (floor != null && g.groupId <= floor) {
        run.summary.ignored += 1;
        continue;
      }
      try {
        const r = await this.evaluateGroup(g, liveSets, now, firstSeen);
        if (r.verdict === 'eligible' && floor == null) {
          run.quarantined.push({ groupId: g.groupId, name: g.name, reasons: ['no_floor'] });
          await auditGroupQuarantine(this.prisma, this.audit, g, ['no_floor']);
        } else if (r.verdict === 'eligible') eligibleAll.push({ groupId: g.groupId, name: g.name });
        else if (r.verdict === 'quarantine') {
          run.quarantined.push({ groupId: g.groupId, name: g.name, reasons: r.reasons });
          await auditGroupQuarantine(this.prisma, this.audit, g, r.reasons);
        } else run.summary.ignored += 1;
      } catch (e) {
        run.summary.ignored += 1; // grupo ilegible o demasiado grande: no se importa, no aborta
        this.logger.warn(`discovery: grupo ${g.groupId} no evaluable (${(e as Error).message}); se ignora.`);
      }
    }
    // Tope de seguridad: maximo N grupos NUEVOS por corrida (los ya importados se siguen actualizando).
    run.eligible = [...own.map((g) => ({ groupId: g.groupId, name: g.name })), ...eligibleAll.slice(0, MAX_NEW_GROUPS_PER_RUN)];
    run.summary.eligible = own.length + eligibleAll.length;
    run.summary.quarantined = run.quarantined.length;
    return run;
  }
}
