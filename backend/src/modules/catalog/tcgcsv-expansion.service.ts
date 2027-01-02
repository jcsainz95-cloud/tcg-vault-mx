import { Injectable, Logger, Optional } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { deriveNumberParts } from '../../common/card-order';
import { isRarityMapped, normalizeRarity } from '../../common/rarity-catalog';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { sanitizeSealedImageUrl, upgradeSealedImageUrl } from '../inventory/sealed-image-host';
import { deriveStructuralFinishes, TcgcsvCardProductRef, TcgcsvGroupRef, TcgcsvPriceRow } from '../pricing/pricing.types';
import { TcgcsvCatalogClient } from '../pricing/providers/tcgcsv-singles.provider';
import { SettingKey } from '../settings/settings.constants';
import { SettingsService } from '../settings/settings.service';
import { auditGroupQuarantine, cardNameFromProduct, evaluateGroupIdentity, stripEraPrefix } from './catalog-identity';
import { CardProductResolverService, normalizeCardNumber } from './card-product-resolver.service';
import { candidateSetKey } from './set-search-key.service';
import { exceedsFieldLimits, isTcgcsvOrigin, isWritableName, tcgcsvCardExternalId, tcgcsvSetExternalId } from './tcgcsv-card-name';
import {
  catalogCardName,
  contentKeyFromProduct,
  eraLetters,
  EXPANSION_MIN_NUMBERED,
  expansionFloor,
  expansionSetName,
  hasExpansionShape,
  isPromoOrSupplementName,
  MAX_NEW_EXPANSIONS_PER_RUN,
  pickBaseProduct,
  printedTotalOf,
  subtypesOf,
  supertypeOf,
  todayMx,
} from './tcgcsv-expansion';
import { isLivePromoSet, isRenewedPublishedOn, releaseDateOf } from './tcgcsv-group-discovery';
import { TCGCSV_IMPORT_LOCK_KEY, TCGCSV_TX_OPTS } from './tcgcsv-set-import.service';

export type ExpansionStatus = 'imported' | 'updated' | 'covered' | 'quarantined' | 'busy' | 'error';
/** Renglón de `summary.expansions[]`. `groupId: 0` = falló el paso entero (p. ej. TCGCSV caído). */
export interface ExpansionRow {
  groupId: number;
  status: ExpansionStatus;
  created: number;
  updated: number;
}

export type ExpansionActor = { id: string; role: Role } | { kind: 'system'; job: string; jobId?: string; attempt?: number };

export interface ExpansionRunOptions {
  actor?: ExpansionActor;
  now?: Date;
  /** Solo estos grupos (segunda pasada y `sync` de una expansión). */
  only?: ReadonlySet<number>;
}

interface LocalSet {
  externalId: string;
  name: string;
  series: string | null;
  releaseDate: string | null;
  tcgcsvKind: string | null;
  groupIds: number[];
}

/**
 * TcgcsvExpansionService (§MOTOR-CARTAS lote 1 · B5/B6) — descubre expansiones nuevas en TCGCSV, las importa y reimporta las ya creadas.
 * Ni el importador ni el resolver escriben precios (B9): tras el commit corre el MISMO `CardProductResolverService` que un set de pokemontcg.io.
 * Mismo candado por grupo y transacción todo-o-nada que `importGroup`; toda la red ANTES de escribir.
 */
@Injectable()
export class TcgcsvExpansionService {
  private readonly logger = new Logger(TcgcsvExpansionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tcgcsv: TcgcsvCatalogClient,
    private readonly settings: SettingsService,
    private readonly resolver: CardProductResolverService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  /** Una corrida. Un grupo que falla queda en `error` y no aborta a los demás; este método no lanza. */
  async run(opts: ExpansionRunOptions = {}): Promise<ExpansionRow[]> {
    const rows: ExpansionRow[] = [];
    try {
      await this.runInto(rows, opts);
    } catch (e) {
      this.logger.warn(`expansiones: el paso falló (${(e as Error).message}); no se escribió nada más.`);
      rows.push({ groupId: 0, status: 'error', created: 0, updated: 0 });
    }
    return rows;
  }

  private async localSets(): Promise<LocalSet[]> {
    const sets = await this.prisma.cardSet.findMany({
      where: { game: 'pokemon' },
      select: {
        externalId: true,
        name: true,
        series: true,
        releaseDate: true,
        tcgcsvKind: true,
        cardGroupId: true,
        tcgcsvGroupId: true,
        pptSetId: true,
        sealedGroups: { where: { kind: 'set_main' }, select: { tcgplayerGroupId: true } },
      },
    });
    return sets.map((s) => ({
      ...s,
      groupIds: [
        ...new Set(
          [s.cardGroupId, s.tcgcsvGroupId, /^\d+$/.test(s.pptSetId ?? '') ? Number(s.pptSetId) : null, ...s.sealedGroups.map((g) => g.tcgplayerGroupId)].filter(
            (n): n is number => n != null,
          ),
        ),
      ],
    }));
  }

  private async runInto(rows: ExpansionRow[], opts: ExpansionRunOptions): Promise<void> {
    const now = opts.now ?? new Date();
    const groups = await this.tcgcsv.listGroups();
    const sets = await this.localSets();
    const byExternalId = new Map(sets.map((s) => [s.externalId, s]));
    const wanted = (g: TcgcsvGroupRef) => !opts.only || opts.only.has(0) || opts.only.has(g.groupId);

    // 1) Crecimiento: cada corrida reimporta TODAS las expansiones ya creadas (cartas nuevas, imagen, rareza).
    for (const g of [...groups].sort((a, b) => a.groupId - b.groupId)) {
      const own = byExternalId.get(tcgcsvSetExternalId(g.groupId));
      if (own?.tcgcsvKind !== 'expansion' || !wanted(g)) continue;
      rows.push(await this.importRow(g, groups, sets, opts));
    }

    // 2) Expansiones nuevas (B5).
    const floor = expansionFloor(
      sets.filter((s) => !isTcgcsvOrigin(s.externalId) && !isLivePromoSet({ id: s.externalId, name: s.name, series: s.series ?? undefined })),
    );
    const from = await this.settings.getString(SettingKey.CATALOG_SYNC_FROM_DATE);
    const today = todayMx(now);
    const candidates = groups
      .filter((g) => {
        if (byExternalId.has(tcgcsvSetExternalId(g.groupId)) || !wanted(g)) return false;
        if (floor != null && g.groupId <= floor) return false;
        if (g.nameTooLong || isPromoOrSupplementName(g.name)) return false;
        const published = (g.publishedOn ?? '').slice(0, 10).replace(/-/g, '/');
        return published !== '' && published >= from && published <= today;
      })
      .sort((a, b) => a.groupId - b.groupId);
    let created = 0;
    for (const g of candidates) {
      try {
        const products = await this.tcgcsv.getCardProducts(g.groupId);
        if (!hasExpansionShape(g.name, products)) continue;
        // 20 CARTAS (números distintos): varios productos del mismo número son una carta (Mega Evolution Energies trae 20 de 16).
        if (new Set(products.filter((p) => (p.number ?? '').trim() !== '').map((p) => normalizeCardNumber(p.number!))).size < EXPANSION_MIN_NUMBERED) continue;
        let doubt: string[] | null = floor == null ? ['no_floor'] : isRenewedPublishedOn(g.publishedOn) ? ['published_on_renewed'] : null;
        if (!doubt) {
          const identity = await evaluateGroupIdentity(this.prisma, g, products);
          if (identity.verdict === 'covered') {
            rows.push({ groupId: g.groupId, status: 'covered', created: 0, updated: 0 });
            continue;
          }
          if (identity.verdict === 'quarantine') doubt = identity.reasons;
        }
        if (doubt) {
          await auditGroupQuarantine(this.prisma, this.audit, g, doubt);
          rows.push({ groupId: g.groupId, status: 'quarantined', created: 0, updated: 0 });
          continue;
        }
        if (created >= MAX_NEW_EXPANSIONS_PER_RUN) continue; // el resto, mañana
        const row = await this.importRow(g, groups, sets, opts);
        // §MOTOR-CARTAS B5: solo gasta el tope la que de verdad escribió una colección.
        if (row.created > 0) created += 1;
        rows.push(row);
      } catch (e) {
        this.logger.warn(`expansiones: grupo ${g.groupId} falló: ${(e as Error).message}`);
        rows.push({ groupId: g.groupId, status: 'error', created: 0, updated: 0 });
      }
    }
  }

  private async importRow(group: TcgcsvGroupRef, groups: TcgcsvGroupRef[], sets: LocalSet[], opts: ExpansionRunOptions): Promise<ExpansionRow> {
    const row: ExpansionRow = { groupId: group.groupId, status: 'error', created: 0, updated: 0 };
    try {
      const done = await this.importExpansion(group, groups, sets, opts.actor);
      if (done === 'busy') return { ...row, status: 'busy' };
      row.created = done.created;
      row.updated = done.updated;
      // Productos y variantes (sin precios, B9): el MISMO resolver que corre tras importar un set de pokemontcg.io.
      await this.resolver.resolveCardProductsForSet(done.setId);
      row.status = done.created > 0 ? 'imported' : 'updated';
    } catch (e) {
      this.logger.warn(`expansiones: import del grupo ${group.groupId} falló: ${(e as Error).message}`);
    }
    return row;
  }

  /** Serie: la de un set local de la misma era; si no, el nombre del grupo `XX01:` de esa era; si no, `null`. */
  private seriesFor(group: TcgcsvGroupRef, groups: TcgcsvGroupRef[], sets: LocalSet[]): string | null {
    const letters = eraLetters(group.name);
    if (!letters) return null;
    const eraGroups = new Set(groups.filter((g) => eraLetters(g.name) === letters).map((g) => g.groupId));
    const sibling = sets
      .filter((s) => s.series && !isTcgcsvOrigin(s.externalId) && s.groupIds.some((id) => eraGroups.has(id)))
      .sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''))[0];
    if (sibling) return sibling.series;
    const first = groups.find((g) => /^[A-Z]{2,5}01:\s/.test(g.name) && eraLetters(g.name) === letters);
    return first ? stripEraPrefix(first.name) : null;
  }

  private async importExpansion(
    group: TcgcsvGroupRef,
    groups: TcgcsvGroupRef[],
    sets: LocalSet[],
    actor: ExpansionActor | undefined,
  ): Promise<'busy' | { setId: string; created: number; updated: number }> {
    const groupId = group.groupId;
    // TODA la red antes de abrir la transacción.
    const [products, prices] = await Promise.all([this.tcgcsv.getCardProducts(groupId), this.tcgcsv.getPrices(groupId)]);
    const series = this.seriesFor(group, groups, sets);
    const sys = actor && 'kind' in actor ? actor : null;
    const human = actor && !('kind' in actor) ? actor : undefined;
    return this.prisma.$transaction(async (tx) => {
      const got = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext(${TCGCSV_IMPORT_LOCK_KEY}), ${groupId}::int) AS ok`;
      if (got[0]?.ok !== true) return 'busy' as const;
      const res = await this.writeExpansion(tx, group, products, prices, series);
      await this.audit?.log(
        {
          actorUserId: human?.id,
          actorRole: human?.role,
          action: 'catalog.tcgcsv_import',
          entityType: 'CardSet',
          entityId: res.setId,
          after: {
            groupId,
            created: res.created,
            updated: res.updated,
            skipped: res.skipped,
            metadata: { expansion: true, ...(sys ? { actor: 'system', job: sys.job, jobId: sys.jobId ?? null, attempt: sys.attempt ?? null } : {}) },
          },
        },
        tx,
      );
      return { setId: res.setId, created: res.created, updated: res.updated };
    }, TCGCSV_TX_OPTS);
  }

  private async writeExpansion(
    tx: Prisma.TransactionClient,
    group: TcgcsvGroupRef,
    products: TcgcsvCardProductRef[],
    prices: TcgcsvPriceRow[],
    series: string | null,
  ): Promise<{ setId: string; created: number; updated: number; skipped: { productId: number; reason: string }[] }> {
    const groupId = group.groupId;
    const externalId = tcgcsvSetExternalId(groupId);
    const releaseDate = releaseDateOf(group.publishedOn);
    const printedTotal = printedTotalOf(products.map((p) => p.number));
    const abbrKey = candidateSetKey(group.abbreviation);
    const keyTaken = abbrKey
      ? (await tx.cardSet.findFirst({ where: { ptcgoCode: { equals: abbrKey, mode: 'insensitive' }, NOT: { externalId } }, select: { id: true } })) != null
      : true;
    // No-degradación: en `update`, un dato vacío no viaja; un nombre inválido no pisa el que hay.
    const setName = expansionSetName(group.name) || group.name;
    const data = {
      name: setName,
      ...(releaseDate ? { releaseDate } : {}),
      ...(printedTotal != null ? { printedTotal } : {}),
      ...(series ? { series } : {}),
      ...(abbrKey && !keyTaken ? { ptcgoCode: abbrKey } : {}),
      pptSetId: String(groupId),
      tcgcsvGroupId: groupId,
    };
    const set = await tx.cardSet.upsert({
      where: { externalId },
      create: { externalId, tcgcsvKind: 'expansion', cardGroupId: groupId, cardGroupVia: 'auto', ...data },
      update: { ...data, ...(!group.nameInvalid && isWritableName(setName) ? {} : { name: undefined }) },
      select: { id: true },
    });
    await tx.sealedSetGroup.upsert({
      where: { setId_tcgplayerGroupId: { setId: set.id, tcgplayerGroupId: groupId } },
      create: { setId: set.id, tcgplayerGroupId: groupId, kind: 'set_main' },
      update: {},
    });

    const pricesByProduct = new Map<number, TcgcsvPriceRow[]>();
    for (const r of prices) pricesByProduct.set(r.productId, [...(pricesByProduct.get(r.productId) ?? []), r]);
    const res = { setId: set.id, created: 0, updated: 0, skipped: [] as { productId: number; reason: string }[] };
    for (const p of products) if (p.reject) res.skipped.push({ productId: p.productId, reason: p.reject });
    // Una carta por número.
    const byNumber = new Map<string, TcgcsvCardProductRef[]>();
    for (const p of products) {
      if ((p.number ?? '').trim() === '') continue;
      const n = normalizeCardNumber(p.number!);
      byNumber.set(n, [...(byNumber.get(n) ?? []), p]);
    }
    const existing = await tx.card.findMany({ where: { setId: set.id }, select: { id: true, number: true, tcgplayerId: true } });
    const existingByNumber = new Map(existing.map((c) => [normalizeCardNumber(c.number), c]));

    for (const [number, candidates] of byNumber) {
      const p = pickBaseProduct(candidates);
      const name = catalogCardName(cardNameFromProduct(p.name, p.number), p.cardType);
      if (name === '' || exceedsFieldLimits({ name, number, rarity: p.rarity })) {
        res.skipped.push({ productId: p.productId, reason: name === '' ? 'empty_name' : 'field_too_long' });
        continue;
      }
      const ownExternalId = tcgcsvCardExternalId(p.productId);
      const match =
        existingByNumber.get(number) ??
        (await tx.card.findFirst({ where: { externalId: ownExternalId, setId: set.id }, select: { id: true, number: true, tcgplayerId: true } }));
      const small = sanitizeSealedImageUrl(p.imageUrl);
      const contentKey = contentKeyFromProduct(p, name);
      const subtypes = subtypesOf(p, name);
      const fields = {
        name,
        ...(p.rarity ? { rarity: p.rarity, rarityCanonical: normalizeRarity(p.rarity) } : {}),
        supertype: supertypeOf(p),
        ...(subtypes.length > 0 ? { subtypes } : {}),
        ...(contentKey != null ? { contentKey } : {}),
        ...(small ? { imageSmallUrl: small, imageLargeUrl: upgradeSealedImageUrl(small) } : {}),
      };
      if (match) {
        // Nunca se renumera; un ancla `tcgplayerId` previa se conserva. §MOTOR-CARTAS B6: sobre un valor existente solo entra uno bueno.
        const { name: newName, rarity, rarityCanonical, ...rest } = fields;
        const safe = {
          ...rest,
          ...(isWritableName(newName) ? { name: newName } : {}),
          ...(isRarityMapped(rarity) ? { rarity, rarityCanonical } : {}),
        };
        await tx.card.update({ where: { id: match.id }, data: { ...safe, ...(match.tcgplayerId ? {} : { tcgplayerId: String(p.productId) }) } });
        res.updated += 1;
        continue;
      }
      // Un producto ya ligado a otra carta nunca se sobrescribe: se omite y se reporta.
      const linked = await tx.cardProduct.findUnique({ where: { tcgplayerProductId: p.productId }, select: { card: { select: { setId: true } } } });
      const taken = linked ?? (await tx.card.findFirst({ where: { OR: [{ tcgplayerId: String(p.productId) }, { externalId: ownExternalId }] }, select: { id: true } }));
      if (taken) {
        res.skipped.push({ productId: p.productId, reason: linked && linked.card.setId !== set.id ? 'foreign_product' : 'product_already_linked' });
        continue;
      }
      const parts = deriveNumberParts(number);
      const finishes = deriveStructuralFinishes((pricesByProduct.get(p.productId) ?? []).map((r) => r.subTypeName));
      await tx.card.create({
        data: {
          externalId: ownExternalId,
          setId: set.id,
          number,
          numberSort: parts.numberSort,
          numberPrefix: parts.prefix,
          tcgplayerId: String(p.productId),
          catalogFinishes: finishes.length > 0 ? finishes : ['normal'],
          structuralFinishes: finishes.length > 0 ? finishes : ['normal'],
          ...fields,
        },
      });
      res.created += 1;
    }
    // §MOTOR-CARTAS B5: una colección NUEVA sin una sola carta no se escribe (y no gasta el tope).
    if (res.created === 0 && (await tx.card.count({ where: { setId: set.id } })) === 0) {
      throw new Error(`grupo ${groupId}: ningún producto importable; no se escribe la colección`);
    }
    return res;
  }
}
