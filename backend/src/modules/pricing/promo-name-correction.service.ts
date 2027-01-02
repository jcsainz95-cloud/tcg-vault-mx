import { Injectable, Logger, Optional } from '@nestjs/common';
import { CardProductKind, Finish, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { runSerializable } from '../../common/serializable-retry';
import { isTcgcsvPromoSet } from '../catalog/tcgcsv-card-name';
import { promoGroupFor } from '../catalog/promo-set-groups';
import { FinishReconciler } from '../catalog/finish-reconciler.service';
import { AuditService } from '../audit/audit.service';
import { ListingPriceService } from './listing-price.service';
import { classifyCardProductKind } from './providers/tcgcsv-singles.provider';

/** Las tres palabras que SÍ son parte del nombre propio de alguna carta («promo»/«prerelease» siguen marcando en cualquier posición). */
const PROPER_NAME_WORDS = ['league', 'staff', 'jumbo'] as const;
const BASE_KINDS: CardProductKind[] = ['set_base', 'other'];

/**
 * §PROMO-NOMBRE — corrige lo ya guardado: productos de una carta de set que quedaron `promo` por una palabra de su PROPIO nombre
 * («Pokemon League Headquarters»). Ningún sync programado reclasifica un producto existente, así que corre con `pattern-reclassify`
 * (al desplegar y diario). Solo cambia `CardProduct.kind` (`promo → set_base`) y recompone `availableFinishes`: las `PriceReference`
 * del producto ya existen (por `cardProductId`) y vuelven a contar como las de la carta. Idempotente, con auditoría por producto.
 *
 * Fuera de alcance (se quedan como están): productos con `sourceGroupId` (importadores de promos/liga, que fijan su propio `kind`),
 * sets `tcgcsv:` y los de `PTCG_PROMO_GROUPS`, y cartas que ya tienen OTRO producto de set (ambigüedad: no se adivina).
 */
@Injectable()
export class PromoNameCorrectionService {
  private readonly logger = new Logger(PromoNameCorrectionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly finishReconciler: FinishReconciler,
    @Optional() private readonly listingPrices?: ListingPriceService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  async run(): Promise<{ corrected: number }> {
    const rows = await this.prisma.cardProduct.findMany({
      where: { kind: 'promo', sourceGroupId: null, OR: PROPER_NAME_WORDS.map((w) => ({ name: { contains: w, mode: 'insensitive' as const } })) },
      select: { id: true, cardId: true, tcgplayerProductId: true, name: true, card: { select: { set: { select: { externalId: true, tcgcsvKind: true } } } } },
      orderBy: { tcgplayerProductId: 'asc' },
    });
    const candidates = rows.filter(
      (r) => classifyCardProductKind(r.name) === 'set_base' && !isTcgcsvPromoSet(r.card.set) && !promoGroupFor(r.card.set.externalId),
    );
    const cardIds: string[] = [];
    for (const c of candidates) {
      try {
        if (await this.correct(c)) cardIds.push(c.cardId);
      } catch (e) {
        this.logger.warn(`promo-name-correction: producto ${c.tcgplayerProductId} no se corrigió (se reintenta en la siguiente corrida): ${(e as Error).message}`);
      }
    }
    if (cardIds.length > 0) {
      await this.reprice(cardIds);
      this.logger.log(`promo-name-correction: ${cardIds.length} producto(s) devueltos a la carta de set.`);
    }
    return { corrected: cardIds.length };
  }

  /** Un producto, en UNA transacción: escritura condicionada a que siga `promo`, acabados de la carta y bitácora. */
  private correct(c: { id: string; cardId: string; tcgplayerProductId: number }): Promise<boolean> {
    return runSerializable(
      this.prisma,
      async (tx) => {
        const others = await tx.cardProduct.count({ where: { cardId: c.cardId, id: { not: c.id }, kind: { in: BASE_KINDS } } });
        if (others > 0) return false;
        const before = await this.finishesOf(tx, c.cardId);
        const done = await tx.cardProduct.updateMany({ where: { id: c.id, kind: 'promo' }, data: { kind: 'set_base' } });
        if (done.count !== 1) return false;
        await this.finishReconciler.reconcile([c.cardId], tx);
        await this.audit?.log(
          {
            action: 'catalog.product_kind_corrected',
            entityType: 'CardProduct',
            entityId: c.id,
            before: { kind: 'promo', availableFinishes: before },
            after: { kind: 'set_base', cardId: c.cardId, productId: c.tcgplayerProductId, availableFinishes: await this.finishesOf(tx, c.cardId) },
          },
          tx,
        );
        return true;
      },
      { label: 'promo-name-correction', logger: this.logger },
    );
  }

  private async finishesOf(tx: Prisma.TransactionClient, cardId: string): Promise<Finish[]> {
    return (await tx.card.findUniqueOrThrow({ where: { id: cardId }, select: { availableFinishes: true } })).availableFinishes;
  }

  /** Precio publicado de las piezas de plataforma ya capturadas de esas cartas (best-effort: el barrido diario lo rehace). */
  private async reprice(cardIds: string[]): Promise<void> {
    if (!this.listingPrices) return;
    try {
      const combos = await this.prisma.inventoryItem.findMany({
        where: { cardId: { in: cardIds }, ownerType: 'platform', productType: 'raw' },
        select: { cardId: true, finish: true },
        distinct: ['cardId', 'finish'],
      });
      for (const v of combos) void this.listingPrices.enqueueVariant('manual_price', { cardId: v.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: v.finish });
      await this.listingPrices.idle();
    } catch (e) {
      this.logger.warn(`promo-name-correction: no se pudo recalcular el precio publicado (lo hace el barrido diario): ${(e as Error).message}`);
    }
  }
}
