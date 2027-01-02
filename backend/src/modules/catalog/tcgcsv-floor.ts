/**
 * §MOTOR-CARTAS lote 1 · B5.1 — PISO de `groupId`: el menor grupo PRINCIPAL de TCGCSV entre los 10 sets más recientes (de pokemontcg.io y no promo).
 * Lo usan el paso de expansiones y el descubrimiento de promos: ningún grupo de igual o menor número se CREA. No se escribe nada en los sets.
 */
import { STAMPED_SOURCE_GROUPS } from '../../common/card-version';
import { PrismaService } from '../../prisma/prisma.service';
import { TcgcsvGroupRef } from '../pricing/pricing.types';
import { resolveTcgcsvGroupForSet } from '../pricing/providers/tcgcsv-group-match';
import { TcgcsvCatalogClient } from '../pricing/providers/tcgcsv-singles.provider';
import { withinDateWindow } from './catalog-identity';
import { isTcgcsvOrigin } from './tcgcsv-card-name';
import { expansionFloor, EXPANSION_FLOOR_SETS, FloorSet } from './tcgcsv-expansion';
import { isLivePromoSet, isRenewedPublishedOn } from './tcgcsv-group-discovery';

/** Productos de sellos/liga: cuelgan cartas de cualquier colección y no dicen cuál es el grupo del set. */
const STAMPED = new Set<number>(STAMPED_SOURCE_GROUPS);

/**
 * §MOTOR-CARTAS B5.1 — el grupo PRINCIPAL de cada uno de los 10 (a lo más uno). Vías en orden, gana la primera con candidato válido:
 * `cardGroupId`, `tcgcsvGroupId`, `pptSetId`, `SealedSetGroup` `set_main` (el mayor), el nombre (la regla del precio) y los productos ligados
 * (más de la mitad). `null` ⇒ ninguno de los 10 resolvió (`no_floor`).
 */
export async function computeExpansionFloor(
  prisma: PrismaService,
  tcgcsv: TcgcsvCatalogClient,
  groups: readonly TcgcsvGroupRef[],
): Promise<number | null> {
  const all = await prisma.cardSet.findMany({
    where: { game: 'pokemon' },
    select: {
      id: true,
      externalId: true,
      name: true,
      series: true,
      releaseDate: true,
      cardGroupId: true,
      tcgcsvGroupId: true,
      pptSetId: true,
      sealedGroups: { where: { kind: 'set_main' }, select: { tcgplayerGroupId: true } },
    },
  });
  const recent = all
    .filter((s) => !isTcgcsvOrigin(s.externalId) && !isLivePromoSet({ id: s.externalId, name: s.name, series: s.series ?? undefined }))
    .sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''))
    .slice(0, EXPANSION_FLOOR_SETS);
  const ids = recent.map((s) => s.id);
  const [products, sealed, anchored] = await Promise.all([
    prisma.cardProduct.findMany({ where: { card: { setId: { in: ids } } }, select: { sourceGroupId: true, tcgplayerProductId: true, card: { select: { setId: true } } } }),
    prisma.sealedProduct.findMany({ where: { setId: { in: ids } }, select: { setId: true, tcgplayerGroupId: true, tcgplayerProductId: true } }),
    prisma.card.findMany({ where: { setId: { in: ids }, tcgplayerId: { not: null } }, select: { setId: true, tcgplayerId: true } }),
  ]);
  const byId = new Map(groups.map((g) => [g.groupId, g]));

  const resolved: FloorSet[] = [];
  for (const s of recent) {
    /** Candidato válido: en la lista, fecha no renovada y a ±90 días del set, y no de sellos/liga. */
    const valid = (id: number | null | undefined): id is number => {
      const g = id != null ? byId.get(id) : undefined;
      return !!g && !STAMPED.has(g.groupId) && !isRenewedPublishedOn(g.publishedOn) && withinDateWindow(s.releaseDate, g.publishedOn);
    };
    const principal = async (): Promise<number | null> => {
      for (const id of [s.cardGroupId, s.tcgcsvGroupId, /^\d{1,9}$/.test(s.pptSetId ?? '') ? Number(s.pptSetId) : null]) if (valid(id)) return id;
      const mains = s.sealedGroups.map((g) => g.tcgplayerGroupId).filter(valid);
      if (mains.length > 0) return Math.max(...mains);
      const byName = await resolveTcgcsvGroupForSet({ name: s.name, pptSetId: null, externalId: s.externalId, series: s.series, releaseDate: s.releaseDate }, async () => groups);
      if (valid(byName.groupId)) return byName.groupId;

      /** Productos ligados a este set (sin los de sellos/liga) → su grupo guardado, si se sabe. */
      const linked = new Map<number, number | null>();
      const stamped = new Set<number>();
      const own = [
        ...products.filter((p) => p.card.setId === s.id).map((p) => [p.tcgplayerProductId, p.sourceGroupId] as const),
        ...sealed.filter((p) => p.setId === s.id).map((p) => [p.tcgplayerProductId, p.tcgplayerGroupId] as const),
        ...anchored.filter((c) => c.setId === s.id).map((c) => [Number(c.tcgplayerId), null] as const),
      ];
      for (const [productId, groupId] of own) {
        if (!Number.isInteger(productId) || productId <= 0) continue;
        if (groupId != null && STAMPED.has(groupId)) stamped.add(productId);
        else linked.set(productId, linked.get(productId) ?? groupId);
      }
      for (const productId of stamped) linked.delete(productId);
      if (linked.size === 0) return null;
      const majority = (n: number) => n * 2 > linked.size;
      const stored = new Map<number, number>();
      for (const groupId of linked.values()) if (groupId != null) stored.set(groupId, (stored.get(groupId) ?? 0) + 1);
      for (const [groupId, n] of stored) if (majority(n) && valid(groupId)) return groupId;
      for (const g of groups.filter((x) => valid(x.groupId))) {
        try {
          const found = (await tcgcsv.getCardProducts(g.groupId)).filter((p) => linked.has(p.productId)).length;
          if (majority(found)) return g.groupId;
        } catch {
          // un grupo ilegible no resuelve el piso; se prueba el siguiente
        }
      }
      return null;
    };
    const groupId = s.releaseDate ? await principal() : null;
    resolved.push({ releaseDate: s.releaseDate, groupIds: groupId == null ? [] : [groupId] });
  }
  return expansionFloor(resolved);
}
