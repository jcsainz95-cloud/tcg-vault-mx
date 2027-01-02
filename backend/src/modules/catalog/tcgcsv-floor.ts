/**
 * §MOTOR-CARTAS lote 1 · B5.1 — PISO de `groupId`: el menor grupo de TCGCSV entre los 10 sets más recientes (de pokemontcg.io y no promo).
 * Lo usan el paso de expansiones y el descubrimiento de promos: ningún grupo de igual o menor número se CREA. No se escribe nada en los sets.
 */
import { PrismaService } from '../../prisma/prisma.service';
import { TcgcsvGroupRef } from '../pricing/pricing.types';
import { resolveTcgcsvGroupForSet } from '../pricing/providers/tcgcsv-group-match';
import { TcgcsvCatalogClient } from '../pricing/providers/tcgcsv-singles.provider';
import { withinDateWindow } from './catalog-identity';
import { isTcgcsvOrigin } from './tcgcsv-card-name';
import { expansionFloor, EXPANSION_FLOOR_SETS, FloorSet } from './tcgcsv-expansion';
import { isLivePromoSet, isRenewedPublishedOn } from './tcgcsv-group-discovery';

const LINKED_FRACTION = 0.3;

/**
 * El `groupId` de cada uno de los 10 sale, en este orden (el primero que dé algo):
 * 1) lo ya guardado (set, sellado y productos); 2) el nombre, con la misma regla que usa el precio, y `publishedOn` a ±90 días;
 * 3) entre los grupos a ±90 días, el que contiene >= 30 % de los productos ya ligados. `null` ⇒ ninguno resolvió (`no_floor`).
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
  const [products, sealed] = await Promise.all([
    prisma.cardProduct.findMany({ where: { card: { setId: { in: ids } } }, select: { sourceGroupId: true, tcgplayerProductId: true, card: { select: { setId: true } } } }),
    prisma.sealedProduct.findMany({ where: { setId: { in: ids } }, select: { setId: true, tcgplayerGroupId: true } }),
  ]);

  const resolved: FloorSet[] = [];
  for (const s of recent) {
    let groupIds = [
      s.cardGroupId,
      s.tcgcsvGroupId,
      /^\d{1,9}$/.test(s.pptSetId ?? '') ? Number(s.pptSetId) : null,
      ...s.sealedGroups.map((g) => g.tcgplayerGroupId),
      ...products.filter((p) => p.card.setId === s.id).map((p) => p.sourceGroupId),
      ...sealed.filter((p) => p.setId === s.id).map((p) => p.tcgplayerGroupId),
    ].filter((n): n is number => n != null && n > 0);
    if (groupIds.length === 0) {
      const byName = await resolveTcgcsvGroupForSet({ name: s.name, pptSetId: null, externalId: s.externalId, series: s.series, releaseDate: s.releaseDate }, async () => groups);
      const g = byName.groupId != null ? groups.find((x) => x.groupId === byName.groupId) : undefined;
      if (g && !isRenewedPublishedOn(g.publishedOn) && withinDateWindow(s.releaseDate, g.publishedOn)) groupIds = [g.groupId];
    }
    if (groupIds.length === 0) {
      const anchored = await prisma.card.findMany({ where: { setId: s.id, tcgplayerId: { not: null } }, select: { tcgplayerId: true } });
      const linked = new Set<number>([
        ...products.filter((p) => p.card.setId === s.id).map((p) => p.tcgplayerProductId),
        ...anchored.map((c) => Number(c.tcgplayerId)).filter((n) => Number.isInteger(n) && n > 0),
      ]);
      if (linked.size > 0) {
        for (const g of groups.filter((x) => !isRenewedPublishedOn(x.publishedOn) && withinDateWindow(s.releaseDate, x.publishedOn))) {
          try {
            const found = (await tcgcsv.getCardProducts(g.groupId)).filter((p) => linked.has(p.productId)).length;
            if (found / linked.size >= LINKED_FRACTION) {
              groupIds = [g.groupId];
              break;
            }
          } catch {
            // un grupo ilegible no resuelve el piso; se prueba el siguiente
          }
        }
      }
    }
    resolved.push({ releaseDate: s.releaseDate, groupIds });
  }
  return expansionFloor(resolved);
}
