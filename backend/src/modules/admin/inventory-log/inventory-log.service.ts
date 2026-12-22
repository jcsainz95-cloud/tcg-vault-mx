/**
 * §BITACORA lote 1 (API_CONTRACT_BITACORA) — `GET /admin/reports/inventory-log.csv`: un turno por proceso, tope de filas y de
 * líneas ANTES de leer, lecturas EN BLOQUE (número de consultas constante) y rastro `inventory.log_exported` antes de entregar.
 */
import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type Role } from '@prisma/client';
import { BusinessException } from '../../../common/business.exception';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { mxDaysRange } from '../../spend-alerts/mx-day';
import { buildInventoryLogCsv } from './inventory-log.csv';
import { parseInventoryLogQuery, type InventoryLogFilters } from './inventory-log.params';
import type { InventoryLogData, LogMovement } from './inventory-log.types';

export const INVENTORY_LOG_MAX_ROWS = 20_000;
export const EXPORT_BUSY_RETRY_AFTER_S = 10;

export function exportBusy(): BusinessException {
  return new BusinessException('EXPORT_BUSY', HttpStatus.TOO_MANY_REQUESTS, 'another download is in progress', {
    retryAfterSeconds: EXPORT_BUSY_RETRY_AFTER_S,
  });
}

function assertWithinCap(...counts: number[]): void {
  if (counts.some((n) => n > INVENTORY_LOG_MAX_ROWS)) {
    throw BusinessException.validation('EXPORT_TOO_LARGE', 'too many rows to export', { limit: INVENTORY_LOG_MAX_ROWS });
  }
}

/** `%`, `_` y `\` literales: el filtro insensible de Prisma es un `ILIKE`. */
const likeLiteral = (s: string) => s.replace(/[\\%_]/g, '\\$&');
const contains = (word: string) => ({ contains: likeLiteral(word), mode: 'insensitive' as const });

/** Las formas con ceros a la izquierda de un número (`58`, `058`, `0058`…). */
function numberForms(digits: string): string[] {
  const bare = digits.replace(/^0+(?=\d)/, '');
  return [...new Set([digits, ...Array.from({ length: 6 }, (_, i) => bare.padStart(i + 1, '0'))])];
}

/** Cada palabra debe estar en el nombre de la pieza (el del producto si es sellado); una de solo dígitos puede ser el número. */
function cardWhere(card: string): Prisma.InventoryItemWhereInput[] {
  return card
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => ({
      OR: [
        { productType: { not: 'sealed' }, card: { name: contains(word) } },
        { productType: 'sealed', sealedProduct: { name: contains(word) } },
        { productType: 'sealed', sealedProductId: null, sealedProductName: contains(word) },
        { productType: 'sealed', sealedProductId: null, sealedProductName: null, card: { name: contains(word) } },
        ...(/^\d+$/.test(word) ? [{ productType: { not: 'sealed' as const }, card: { number: { in: numberForms(word) } } }] : []),
      ],
    }));
}

function itemWhere(f: InventoryLogFilters): Prisma.InventoryItemWhereInput {
  return {
    AND: [
      ...(f.card ? cardWhere(f.card) : []),
      ...(f.folio ? [{ folio: { equals: likeLiteral(f.folio), mode: 'insensitive' as const } }] : []),
    ],
  };
}

const MOVEMENT_ORDER = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];
const MOVEMENT_SELECT = { itemId: true, createdAt: true, reason: true, fromStatus: true, toStatus: true, fromLocationId: true, toLocationId: true, actorUserId: true } as const;

@Injectable()
export class InventoryLogService {
  /** El turno: la memoria de UNA descarga es lo que el proceso aguanta. El servicio es único por proceso. */
  private busy = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Toma el turno y devuelve cómo soltarlo (una sola vez), o `null` si está ocupado. */
  acquireTurn(): (() => void) | null {
    if (this.busy) return null;
    this.busy = true;
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.busy = false;
    };
  }

  async export(raw: Record<string, unknown>, actor: { id: string; role: Role }): Promise<{ filename: string; body: string }> {
    const filters = parseInventoryLogQuery(raw);
    const { body, rows } = buildInventoryLogCsv(await this.load(filters));
    // Rastro OBLIGATORIO: si no se puede escribir, la excepción sale y no hay archivo.
    await this.audit.log({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: 'inventory.log_exported',
      entityType: 'InventoryReport',
      after: { from: filters.from ?? null, to: filters.to ?? null, card: filters.card ?? null, folio: filters.folio ?? null, rows },
    });
    return { filename: `historial-piezas_${filters.from ?? 'inicio'}_${filters.to ?? 'hoy'}.csv`, body };
  }

  /**
   * El alta y su autor salen del PRIMER movimiento, que puede caer fuera del rango: se lee SOLO ése por pieza (`DISTINCT ON` en la
   * base; el `distinct` de Prisma trae todo y filtra en memoria). El que cae dentro del rango ya viene en `inRange`.
   */
  private async firstMovementsOutside(ids: string[], range: { gte: Date; lt: Date }): Promise<LogMovement[]> {
    const firsts = await this.prisma.$queryRaw<LogMovement[]>`
      SELECT DISTINCT ON ("itemId") "itemId", "createdAt", "reason"::text AS "reason", "fromStatus"::text AS "fromStatus",
             "toStatus"::text AS "toStatus", "fromLocationId", "toLocationId", "actorUserId"
      FROM "InventoryMovement"
      WHERE "itemId" = ANY(${ids}::text[])
      ORDER BY "itemId", "createdAt", "id"`;
    return firsts.filter((m) => m.createdAt < range.gte || m.createdAt >= range.lt);
  }

  private async load(filters: InventoryLogFilters): Promise<InventoryLogData> {
    const range = filters.from && filters.to ? mxDaysRange(filters.from, filters.to) : undefined;
    const item = itemWhere(filters);
    const movementWhere: Prisma.InventoryMovementWhereInput = { item, ...(range ? { createdAt: range } : {}) };
    const orphanWhere: Prisma.InventoryItemWhereInput = { AND: [item, { movements: { none: {} } }, ...(range ? [{ createdAt: range }] : [])] };

    const [movementCount, orphanCount] = await Promise.all([
      this.prisma.inventoryMovement.count({ where: movementWhere }),
      this.prisma.inventoryItem.count({ where: orphanWhere }),
    ]);
    assertWithinCap(movementCount + orphanCount);

    // Ya acotado a 20,000: las piezas, por `GROUP BY` en la base, para contar sus líneas ANTES de cargar nada.
    const [withMovements, orphans] = await Promise.all([
      this.prisma.inventoryMovement.groupBy({ by: ['itemId'], where: movementWhere }),
      this.prisma.inventoryItem.findMany({ where: orphanWhere, select: { id: true } }),
    ]);
    const ids = [...withMovements.map((m) => m.itemId), ...orphans.map((o) => o.id)];
    const [ownCount, replacedCount, shipmentCount] = await Promise.all([
      this.prisma.orderItem.count({ where: { inventoryItemId: { in: ids } } }),
      this.prisma.orderItem.count({ where: { replacedInventoryItemId: { in: ids } } }),
      this.prisma.shipmentItem.count({ where: { inventoryItemId: { in: ids } } }),
    ]);
    assertWithinCap(ownCount + replacedCount, shipmentCount);

    const inRange = await this.prisma.inventoryMovement.findMany({ where: movementWhere, select: MOVEMENT_SELECT, orderBy: MOVEMENT_ORDER });
    const movements: LogMovement[] = range ? [...(await this.firstMovementsOutside(ids, range)), ...inRange] : inRange;

    const items = await this.prisma.inventoryItem.findMany({
      where: { id: { in: ids } },
      select: {
        id: true, folio: true, productType: true, rawCondition: true, sealedCondition: true, gradingCompany: true, gradeValue: true,
        finish: true, language: true, ownerType: true, status: true, createdAt: true, source: true, sourceSellRequestItemId: true,
        supplyPurchaseId: true, sealedProductName: true,
        location: { select: { label: true } },
        card: { select: { name: true, number: true, set: { select: { name: true } } } },
        sealedProduct: { select: { name: true, set: { select: { name: true } } } },
      },
    });

    const sellLineIds = items.map((i) => i.sourceSellRequestItemId).filter((x): x is string => !!x);
    const purchaseIds = [...new Set(items.map((i) => i.supplyPurchaseId).filter((x): x is string => !!x))];
    const actorIds = [...new Set(movements.map((m) => m.actorUserId).filter((x): x is string => !!x))];
    const locationIds = [...new Set(movements.flatMap((m) => [m.fromLocationId, m.toLocationId]).filter((x): x is string => !!x))];
    const lineSelect = {
      inventoryItemId: true,
      replacedInventoryItemId: true,
      unitPriceCents: true,
      order: { select: { orderNumber: true, status: true, createdAt: true, settledAt: true, priceConvention: true } },
    } as const;

    const [locations, sellLines, purchases, ownLines, replacedLines, shipmentLines, users] = await Promise.all([
      this.prisma.vaultLocation.findMany({ where: { id: { in: locationIds } }, select: { id: true, label: true } }),
      this.prisma.sellRequestItem.findMany({ where: { id: { in: sellLineIds } }, select: { id: true, sellRequestId: true, sellRequest: { select: { status: true } } } }),
      this.prisma.supplyPurchase.findMany({ where: { id: { in: purchaseIds } }, select: { id: true, status: true } }),
      this.prisma.orderItem.findMany({ where: { inventoryItemId: { in: ids } }, select: lineSelect }),
      this.prisma.orderItem.findMany({ where: { replacedInventoryItemId: { in: ids } }, select: lineSelect }),
      this.prisma.shipmentItem.findMany({
        where: { inventoryItemId: { in: ids } },
        select: { inventoryItemId: true, shipmentRequest: { select: { folio: true, status: true, requestedAt: true } } },
      }),
      this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, role: true } }),
    ]);

    // Una línea cuya copia y cuya pieza original salen en el mismo archivo viene en las DOS consultas: entra una sola vez.
    const exported = new Set(ids);
    const orderLines = [...ownLines, ...replacedLines.filter((r) => !exported.has(r.inventoryItemId))];
    return { items, movements, locations, range, sellLines, purchases, orderLines, shipmentLines, users };
  }
}
