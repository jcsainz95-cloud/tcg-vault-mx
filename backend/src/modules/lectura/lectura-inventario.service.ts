/**
 * lectura-inventario.service.ts — 🔒💰 §LECTURA-2 lote A: las LECTURAS de `inventario`. ⛔ Cero escrituras y cero encolados
 * (`salesFor(…, { readOnly: true })`), ⛔ ninguna fórmula propia de precio o de valor: `ListingPriceService.salesFor` (lo que
 * exhibe y cobra la tienda), `PatrimonyValuationService.valuePieces` (la valuación del panel) y el renglón del pedido.
 * Consultas por LOTE (≤ 500 piezas), nunca por pieza. Lo puro vive en `lectura-inventario.ts`.
 */
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hkdfSync, randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ListingPriceService } from '../pricing/listing-price.service';
import { PatrimonyValuationService } from '../pricing/patrimony-valuation.service';
import type { SaleItem } from '../pricing/sale-decision.service';
import { SEALED_SALE_PRICE_INCLUDE } from '../../common/money';
import { BusinessException } from '../../common/business.exception';
import { todayMx } from '../sales-analytics/sales-period';
import { FirstPageTurn } from './first-page-turn';
import {
  bucketOf,
  buildGroups,
  compareSortPos,
  decodeCursor,
  encodeCursor,
  filterGroups,
  Group,
  INVENTARIO_BATCH,
  INVENTARIO_WHERE,
  InventarioQuery,
  LIGHT_SELECT,
  LightPiece,
  PieceFacts,
  rowOf,
  SortPos,
  sortPosOf,
  totalsOf,
} from './lectura-inventario';

const chunks = <T>(items: readonly T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += INVENTARIO_BATCH) out.push(items.slice(i, i + INVENTARIO_BATCH));
  return out;
};

/** §6: cuánto espera su turno una petición de `inventario`, y lo que se le pide esperar si no llega. */
export const INVENTARIO_TURN_WAIT_MS = 10_000;
export const INVENTARIO_RETRY_AFTER_SECONDS = 5;

@Injectable()
export class LecturaInventarioService {
  private readonly cursorKey: Buffer;
  /** Un solo `inventario` calculándose a la vez (por proceso), con o sin cursor: lee TODO el inventario y comparte proceso con el checkout. */
  private readonly turn = new FirstPageTurn();
  /** Solo las pruebas lo cambian. */
  turnWaitMs = INVENTARIO_TURN_WAIT_MS;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly listingPrices: ListingPriceService,
    private readonly patrimony: PatrimonyValuationService,
    config: ConfigService,
  ) {
    // Clave DERIVADA (no un secreto nuevo); sin secreto configurado, una por proceso (los cursores no sobreviven al reinicio).
    const secret = (config.get<string>('JWT_ACCESS_SECRET') ?? '').trim() || randomBytes(32).toString('hex');
    this.cursorKey = Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), 'tcg-hunt/lectura-inventario-cursor/v1', 32));
  }

  async build(q: InventarioQuery, now: Date) {
    // El cursor se verifica ANTES de leer nada y sin esperar turno (inválido ⇒ 400).
    const after = q.cursor == null ? null : decodeCursor(this.cursorKey, q, q.cursor);
    // Toda página, con o sin cursor, lee el inventario completo: turno ANTES de la primera lectura; se libera también si falla.
    if (!(await this.turn.acquire(this.turnWaitMs))) {
      throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'inventory is busy; retry shortly', { retryAfterSeconds: INVENTARIO_RETRY_AFTER_SECONDS });
    }
    try {
      return await this.compute(q, after, now);
    } finally {
      this.turn.release();
    }
  }

  private async compute(q: InventarioQuery, after: SortPos | null, now: Date) {
    const dia = todayMx(now);
    const light = await this.prisma.inventoryItem.findMany({ where: INVENTARIO_WHERE, select: LIGHT_SELECT });
    const filtered = filterGroups(buildGroups(light, dia), q)
      .map((g) => ({ g, pos: sortPosOf(g, q.orden) }))
      .sort((a, b) => compareSortPos(a.pos, b.pos, q.orden));
    const rest = after == null ? filtered : filtered.filter((x) => compareSortPos(x.pos, after, q.orden) > 0);
    const page = rest.slice(0, q.limit);
    const siguienteCursor = rest.length > page.length ? encodeCursor(this.cursorKey, q, page[page.length - 1].pos) : null;
    // §6: en la 1.ª página se precia todo lo filtrado (para `totales`); después, solo la página.
    const first = after == null;
    const priced: Group[] = (first ? filtered : page).map((x) => x.g);
    const facts = await this.factsOf(priced.flatMap((g) => g.pieces));
    return {
      calculadoEn: now.toISOString(),
      dia,
      orden: q.orden,
      totalFilas: filtered.length,
      siguienteCursor,
      filas: page.map(({ g }) => rowOf(g, facts)),
      totales: first ? totalsOf(priced, facts) : null,
    };
  }

  private async factsOf(pieces: readonly LightPiece[]): Promise<Map<string, PieceFacts>> {
    const out = new Map<string, PieceFacts>();
    if (pieces.length === 0) return out;
    const dials = await this.settings.getIvaDials();
    for (const batch of chunks(pieces)) {
      // La fila completa solo de este lote: la que piden las puertas de precio y de valor. No sale de aquí.
      const items = (await this.prisma.inventoryItem.findMany({
        where: { id: { in: batch.map((p) => p.id) } },
        include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
      })) as SaleItem[];
      const available = new Set(batch.filter((p) => bucketOf(p) === 'disponible').map((p) => p.id));
      const reserved = batch.filter((p) => bucketOf(p) === 'apartada' && p.reservedByOrderId != null);
      const [sales, values, lines] = await Promise.all([
        this.listingPrices.salesFor(items.filter((i) => available.has(i.id)), dials, { readOnly: true }),
        this.patrimony.valuePieces(items),
        reserved.length === 0
          ? Promise.resolve([])
          : this.prisma.orderItem.findMany({
              where: { inventoryItemId: { in: reserved.map((p) => p.id) }, orderId: { in: [...new Set(reserved.map((p) => p.reservedByOrderId!))] } },
              select: { orderId: true, inventoryItemId: true, unitPriceCents: true },
            }),
      ]);
      const committed = new Map(lines.map((l) => [`${l.orderId}|${l.inventoryItemId}`, l.unitPriceCents]));
      for (const p of batch) {
        const v = values.get(p.id);
        out.set(p.id, {
          sale: sales.get(p.id),
          committedCents: p.reservedByOrderId == null ? undefined : committed.get(`${p.reservedByOrderId}|${p.id}`),
          market: v?.status === 'priced' && v.referenceMxnCents != null ? { cents: v.referenceMxnCents, fecha: v.capturedDate ?? null } : null,
        });
      }
    }
    return out;
  }
}
