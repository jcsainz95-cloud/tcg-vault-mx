import { Injectable, Logger } from '@nestjs/common';
import { CardProductKind, Finish, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { deriveAvailableFinishesFromProducts, orderFinishes } from '../../common/card-order';
import { loadEffectiveVariantRows, restrictEffectiveToLivePieces } from '../pricing/effective-variant';
import { effectiveVariantKeys } from '../../common/variant-product';

/**
 * FinishReconciler (v1.29, ARCHITECTURE §4.27c) — ÚNICO ESCRITOR de `Card.availableFinishes`.
 *
 * v1.29 DEROGA la unión heurística `composeAvailableFinishes(structural ∪ snapshot − {normal|premium})`.
 * La lista blanca SEC-A1 se DERIVA DIRECTO de los productos de la carta, sin heurística:
 *
 *   availableFinishes := orderFinishes( ⋃ { p.finishes : p ∈ CardProduct(card),
 *                                            p.kind ∈ {set_base, other} } ) || ['normal']
 *
 * Los `deck_exclusive`/`promo` NO componen la carta de set (son productos vendibles aparte, §4.27e), y
 * como los acabados se leen EXACTO por `productId` (nunca unidos con otro producto), el `normal`
 * fantasma es imposible por construcción — la energía especial queda en 2 casillas, no 3.
 *
 * Money-safe: una carta SIN `CardProduct` (legacy aún no resuelta por el `--force`) CONSERVA su
 * `availableFinishes` previo (no se clobbea). La escritura es idempotente (si el valor recomputado ya
 * coincide, no se escribe). `structuralFinishes`/`pricedFinishesSnapshot` quedan MUERTAS (no se leen).
 */
@Injectable()
export class FinishReconciler {
  private readonly logger = new Logger(FinishReconciler.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Recomputa y persiste `availableFinishes` de las cartas indicadas desde sus `CardProduct`. Devuelve
   * cuántas filas CAMBIARON (observabilidad). Deduplica los ids de entrada.
   */
  async reconcile(cardIds: string[], db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<number> {
    const ids = [...new Set(cardIds)];
    if (ids.length === 0) return 0;

    const cards = await db.card.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        availableFinishes: true,
        cardProducts: { select: { kind: true, finishes: true } },
      },
    });

    // §PRICE-PATTERN v2 (6.1): acabados en que un patrón ÚNICO con precio es la base (misma función que la lectura de precio y el job).
    const withVariant = cards.filter((c) => (c.cardProducts as { kind: CardProductKind }[]).some((p) => p.kind === 'variant')).map((c) => c.id);
    const effRows = withVariant.length > 0 ? await loadEffectiveVariantRows(db, withVariant, { productTypes: ['raw'], gradeKeys: ['raw:NM'] }) : [];
    const effByCard = new Map<string, Finish[]>();
    const cardOfProduct = new Map<string, string>(); // O(n): antes un `find` por clave (O(n²))
    for (const r of effRows) if (r.cardProductId != null) cardOfProduct.set(r.cardProductId, r.cardId);
    // §BALL (3.3): sin piezas vivas «disfrazadas» el patrón ya NO inventa un acabado (la versión se ofrece como versión, no como Holofoil).
    for (const k of await restrictEffectiveToLivePieces(db, effRows, effectiveVariantKeys(effRows))) {
      const [cpId, , , finish] = k.split('|');
      const cardId = cardOfProduct.get(cpId);
      if (cardId) effByCard.set(cardId, [...(effByCard.get(cardId) ?? []), finish as Finish]);
    }

    let changed = 0;
    let conservedNoProducts = 0;
    for (const c of cards) {
      const products = c.cardProducts as { kind: CardProductKind; finishes: Finish[] }[];
      // Money-safe: sin CardProduct (legacy no resuelta) ⇒ conserva su valor previo (no clobbea).
      if (products.length === 0) {
        conservedNoProducts += 1;
        continue;
      }
      const next = deriveAvailableFinishesFromProducts(products, effByCard.get(c.id) ?? []);
      if (sameFinishes(next, c.availableFinishes as Finish[])) continue; // idempotente
      await db.card.update({ where: { id: c.id }, data: { availableFinishes: next } });
      changed += 1;
    }

    if (conservedNoProducts > 0) {
      this.logger.debug(
        `FinishReconciler: ${conservedNoProducts} carta(s) sin CardProduct (legacy) conservaron su ` +
          `availableFinishes previo (money-safe; el re-sync por set las resuelve).`,
      );
    }
    if (changed > 0) {
      this.logger.log(
        `FinishReconciler: availableFinishes recomputado desde CardProduct para ${changed}/${cards.length} carta(s).`,
      );
    }
    return changed;
  }
}

/**
 * §AUTO-ENLACE §9.5 — SOLO UNIÓN: añade acabados a `Card.availableFinishes` (nunca quita ni reordena lo existente más allá del orden canónico).
 * Sigue siendo ESTE servicio el único escritor de la columna. Devuelve `true` si cambió.
 */
export async function unionAvailableFinishes(db: Prisma.TransactionClient | PrismaService, cardId: string, add: readonly Finish[]): Promise<boolean> {
  const c = await db.card.findUnique({ where: { id: cardId }, select: { availableFinishes: true } });
  if (!c) return false;
  const next = orderFinishes([...(c.availableFinishes as Finish[]), ...add]);
  if (sameFinishes(next, c.availableFinishes as Finish[])) return false;
  await db.card.update({ where: { id: cardId }, data: { availableFinishes: next } });
  return true;
}

/** Igualdad de dos listas de acabados YA en orden canónico (misma longitud, mismos elementos). */
function sameFinishes(a: Finish[], b: Finish[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
