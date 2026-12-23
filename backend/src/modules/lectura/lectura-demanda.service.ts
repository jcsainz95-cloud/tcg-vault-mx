/**
 * lectura-demanda.service.ts — 🔒 §LECTURA-2 lote C: las LECTURAS de `demanda`. El reporte es el del panel (`DemandGapsService`),
 * pedido en modo solo lectura (⛔ ni escribe ni encola precios, §4). Cada llamada recalcula todo ⇒ toma SIEMPRE el turno que
 * comparten `inventario` y `ventas_detalle`. Lo puro vive en `lectura-demanda.ts`.
 */
import { HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { DemandGapsService } from '../demand/demand-gaps.service';
import { FirstPageTurn } from './first-page-turn';
import { INVENTARIO_RETRY_AFTER_SECONDS, INVENTARIO_TURN_WAIT_MS } from './lectura-inventario.service';
import { demandaOut, parseDemandaOrder, selectDemandaRows, type DemandaRawQuery } from './lectura-demanda';

@Injectable()
export class LecturaDemandaService {
  /** Solo las pruebas lo cambian. */
  turnWaitMs = INVENTARIO_TURN_WAIT_MS;

  constructor(
    private readonly prisma: PrismaService,
    private readonly gaps: DemandGapsService,
    private readonly turn: FirstPageTurn,
  ) {}

  async build(q: DemandaRawQuery, now: Date) {
    // Un parámetro inválido es `400` ANTES de esperar turno o leer nada.
    const order = parseDemandaOrder(q);
    const { limit } = this.gaps.parseQuery({ limit: q.limit });
    if (!(await this.turn.acquire(this.turnWaitMs))) {
      throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'reports are busy; retry shortly', { retryAfterSeconds: INVENTARIO_RETRY_AFTER_SECONDS });
    }
    try {
      return await this.compute(order, limit, now);
    } finally {
      this.turn.release();
    }
  }

  private async compute(order: ReturnType<typeof parseDemandaOrder>, limit: number, now: Date) {
    const report = await this.gaps.allRowsReadOnly({ sort: order.sort, dir: order.direccion }, now);
    const selected = selectDemandaRows(report.rows, limit);
    // El panel no trae el número de carta: sale del catálogo, solo de las filas que se entregan.
    const ids = selected.page.flatMap((r) => (r.cardId == null ? [] : [r.cardId]));
    const cards = ids.length === 0 ? [] : await this.prisma.card.findMany({ where: { id: { in: ids } }, select: { id: true, number: true } });
    return demandaOut(report, order, selected, new Map(cards.map((c) => [c.id, c.number])));
  }
}
