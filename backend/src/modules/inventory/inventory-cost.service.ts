/**
 * inventory-cost.service.ts — §PISO-COSTO F0b «captura de costo» (API_CONTRACT_MOTOR_PRECIO §F0b).
 *
 *  - `GET /admin/inventory/missing-cost` — la lista «Piezas sin costo»: piezas de plataforma raw en existencia con costo DESCONOCIDO
 *    (`UNKNOWN_COST_WHERE`), la más antigua primero. Atajo opcional: sin captura la pieza solo queda fuera del promedio.
 *  - `PATCH /admin/inventory/:itemId/cost` — captura el costo de UNA pieza con el MISMO cálculo de neto del alta (`acquisitionCostIvaCents`
 *    congelado), idempotente por `idempotencyKey`, auditado (`inventory.cost_set`) y con `cost_change` del SKU encolado.
 *
 * Dinero: enteros en centavos, el neto se calcula en el servidor. Ninguna escritura de precio: solo el costo y su marca.
 */
import { notifyStockChange } from '../pricing/stock-change';
import { Injectable, Optional } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { ListingPriceService } from '../pricing/listing-price.service';
import { BusinessException } from '../../common/business.exception';
import { costIvaCentsOf, UNKNOWN_COST_WHERE } from './cost-capture';
import { SetItemCostDto } from './dto/inventory-cost.dto';

export const MISSING_COST_PAGE_SIZE = 50;
export const MISSING_COST_MAX_PAGE = 100_000;

export interface MissingCostItemDTO {
  itemId: string;
  card: { id: string; name: string; setName: string | null; imageUrl: string | null };
  finish: string;
  language: string;
  condition: string | null;
  acquiredAt: Date;
  source: string;
  currentCostCents: number | null;
}

export interface SetCostResultDTO {
  itemId: string;
  costCents: number;
  netCostCents: number;
  previous: { costCents: number | null; ivaCents: number; costExplicit: boolean };
}

const COST_SET_ACTION = 'inventory.cost_set';
/** Estados en que el costo aún se puede corregir: una pieza vendida/enviada ya entró al COGS del P&L y no se reescribe. */
const COST_EDITABLE_STATUSES = ['in_stock', 'listed', 'reserved'] as const;

@Injectable()
export class InventoryCostService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    @Optional() private readonly listingPrices?: ListingPriceService,
  ) {}

  async listMissingCost(page: number): Promise<{ items: MissingCostItemDTO[]; total: number }> {
    // `page` acotado: `1e20` es «entero» para JS y reventaba el `skip` de la BD con un 500.
    if (!Number.isInteger(page) || page < 1 || page > MISSING_COST_MAX_PAGE) {
      throw BusinessException.validation('VALIDATION_ERROR', `page must be an integer in [1, ${MISSING_COST_MAX_PAGE}]`, { field: 'page' });
    }
    const safePage = page;
    const [rows, total] = await Promise.all([
      this.prisma.inventoryItem.findMany({
        where: UNKNOWN_COST_WHERE,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: (safePage - 1) * MISSING_COST_PAGE_SIZE,
        take: MISSING_COST_PAGE_SIZE,
        include: { card: { include: { set: true } } },
      }),
      this.prisma.inventoryItem.count({ where: UNKNOWN_COST_WHERE }),
    ]);
    return {
      items: rows.map((r) => ({
        itemId: r.id,
        card: { id: r.card.id, name: r.card.name, setName: r.card.set?.name ?? null, imageUrl: r.card.imageSmallUrl },
        finish: r.finish,
        language: r.language,
        condition: r.rawCondition,
        acquiredAt: r.createdAt,
        source: r.acquisitionType,
        currentCostCents: r.acquisitionCostCents,
      })),
      total,
    };
  }

  async setCost(itemId: string, dto: SetCostInput, actor: { id: string; role: Role }): Promise<SetCostResultDTO> {
    const { ivaRatePct } = await this.settings.getIvaDials();
    const result = await this.prisma.$transaction(async (tx) => {
      // Serializa por pieza: la 2.ª petición con la misma llave espera aquí y, al entrar, ya ve la bitácora de la 1.ª ⇒ réplica, no 2 efectos.
      const locked = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT "id" FROM "InventoryItem" WHERE "id" = ${itemId} FOR UPDATE`);
      if (locked.length === 0) throw BusinessException.notFound();
      const item = await tx.inventoryItem.findUnique({ where: { id: itemId } });
      // Pieza de cliente (o de otro dueño): no existe para esta superficie.
      if (!item || item.ownerType !== 'platform') throw BusinessException.notFound();

      const prior = await tx.auditLog.findFirst({
        where: {
          action: COST_SET_ACTION,
          entityType: 'InventoryItem',
          entityId: itemId,
          after: { path: ['idempotencyKey'], equals: dto.idempotencyKey },
        },
        orderBy: { createdAt: 'asc' },
      });
      if (prior) {
        // PC-2: la MISMA llave con OTRO cuerpo no es una réplica: 409 (nunca devolver el resultado de otra petición).
        const sent = prior.after as unknown as { costCents: number; ivaCents: number; costExplicit: boolean };
        const sameBody =
          sent.costCents === dto.costCents &&
          (dto.ivaCents == null || sent.ivaCents === dto.ivaCents) &&
          (dto.costCents > 0 || sent.costExplicit === (dto.explicitZero === true));
        if (!sameBody) throw BusinessException.conflict('CONFLICT', 'The idempotencyKey was already used with a different body');
        // La bitácora es JSONB (reordena las llaves): se reconstruye con el orden canónico del DTO ⇒ réplica byte a byte igual al original.
        const r = (prior.after as unknown as { result: SetCostResultDTO }).result;
        const body: SetCostResultDTO = {
          itemId: r.itemId,
          costCents: r.costCents,
          netCostCents: r.netCostCents,
          previous: { costCents: r.previous.costCents, ivaCents: r.previous.ivaCents, costExplicit: r.previous.costExplicit },
        };
        return { replay: true as const, body };
      }

      if (!(COST_EDITABLE_STATUSES as readonly string[]).includes(item.status)) {
        throw BusinessException.conflict('CONFLICT', 'The cost of a sold/shipped/withdrawn piece cannot be rewritten', { status: item.status });
      }
      // El MISMO neto que el alta: aportación = costo ya neto (IVA 0); compra firme/buylist = bruto − base gravable al `iva_pct` vigente,
      // o el crédito que tecleó el operador (acotado al bruto). ⛔ Nada se deriva al leer (IVA-5): se congela aquí.
      const ivaCents = costIvaCentsOf({
        costCents: dto.costCents,
        ivaCents: dto.ivaCents,
        acquisitionType: item.acquisitionType,
        ivaRatePct,
        explicitZero: dto.explicitZero,
      });
      const costExplicit = dto.costCents > 0 || dto.explicitZero === true;
      const previous = { costCents: item.acquisitionCostCents, ivaCents: item.acquisitionCostIvaCents, costExplicit: item.costExplicit };
      // Escritura condicionada: solo si la pieza sigue siendo de plataforma y en un estado editable.
      const upd = await tx.inventoryItem.updateMany({
        where: { id: itemId, ownerType: 'platform', status: { in: [...COST_EDITABLE_STATUSES] } },
        data: { acquisitionCostCents: dto.costCents, acquisitionCostIvaCents: ivaCents, costExplicit },
      });
      if (upd.count !== 1) throw BusinessException.conflict('CONFLICT', 'The piece changed while its cost was being captured');
      const body: SetCostResultDTO = {
        itemId,
        costCents: dto.costCents,
        netCostCents: dto.costCents - ivaCents,
        previous,
      };
      await this.audit.log(
        {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: COST_SET_ACTION,
          entityType: 'InventoryItem',
          entityId: itemId,
          before: previous,
          after: { idempotencyKey: dto.idempotencyKey, costCents: dto.costCents, ivaCents, costExplicit, result: body },
        },
        tx,
      );
      // ⭐ SC-2 (PC-35): aviso DURABLE de `cost_change` en ESTA transacción (fila `queued`): si la transacción confirma, el aviso ya está aunque se pierda el de memoria.
      await notifyStockChange([itemId], tx);
      return { replay: false as const, body, sku: skuWhereOf(item) };
    });
    // `cost_change` del SKU (PISO_COSTO §3): DESPUÉS del commit, solo en el primer efecto. Nunca hace fallar ni esperar la petición.
    if (!result.replay) void this.listingPrices?.enqueueWhere('cost_change', result.sku);
    return result.body;
  }
}

export type SetCostInput = Pick<SetItemCostDto, 'costCents' | 'ivaCents' | 'explicitZero' | 'idempotencyKey'>;

/** Las piezas de plataforma del MISMO SKU (carta, raw, acabado, idioma, liga): el alcance de `cost_change`. */
function skuWhereOf(i: { cardId: string; productType: string; finish: Prisma.InventoryItemWhereInput['finish']; language: Prisma.InventoryItemWhereInput['language']; cardProductId: number | null }): Prisma.InventoryItemWhereInput {
  return {
    cardId: i.cardId,
    productType: 'raw',
    finish: i.finish,
    language: i.language,
    cardProductId: i.cardProductId,
    status: { in: ['in_stock', 'listed'] },
  };
}
