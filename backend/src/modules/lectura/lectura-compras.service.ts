/**
 * lectura-compras.service.ts — 🔒 §LECTURA-2 lote D (§4): las LECTURAS de `compras`. Consulta propia con lista blanca de columnas (⛔ ni
 * CLABE, ni snapshots, ni textos), por lotes de 500 y sin N+1; ⛔ no escribe nada. Recalcula todo en cada llamada ⇒ toma SIEMPRE el
 * turno que comparten `inventario`, `ventas_detalle` y `demanda`. Lo puro vive en `lectura-compras.ts`.
 */
import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { SELL_REQUEST_TERMINAL_STATES } from '../../common/sell-request-states';
import { mxDayStart } from '../spend-alerts/mx-day';
import { FirstPageTurn } from './first-page-turn';
import { INVENTARIO_RETRY_AFTER_SECONDS, INVENTARIO_TURN_WAIT_MS } from './lectura-inventario.service';
import { cerradasDesdeOf, ComprasAcumulador } from './lectura-compras';

export const COMPRAS_LOTE = 500;

/** Lista blanca (§4). `id` solo pagina y `userId` solo cuenta: ninguno de los dos sale. */
const SELECT = {
  id: true,
  userId: true,
  status: true,
  createdAt: true,
  quotedTotalCents: true,
  approvedTotalCents: true,
  offerState: true,
  offerSentAt: true,
  offerGrossCents: true,
  offerNetCents: true,
  offerShippingFeeCents: true,
  offerIssueClockStartedAt: true,
  payoutNetCents: true,
  adjustmentSentAt: true,
  receivedAt: true,
  verifiedAt: true,
  approvedAt: true,
  acceptedAt: true,
  personaMarkedAt: true,
  sellerShippedDeclaredAt: true,
  guideSentAt: true,
  shipmentConfirmedAt: true,
  deliveryMode: true,
  items: {
    select: {
      id: true,
      itemStatus: true,
      rejectionCode: true,
      revisionState: true,
      revisionProposedAt: true,
      revisedPriceCents: true,
      approvedPriceCents: true,
      quotedPriceCents: true,
      marketMxnCents: true,
      offerDecision: true,
      offeredPriceCents: true,
      offerMarketMxnCents: true,
    },
  },
} satisfies Prisma.SellRequestSelect;

@Injectable()
export class LecturaComprasService {
  /** Solo las pruebas lo cambian. */
  turnWaitMs = INVENTARIO_TURN_WAIT_MS;

  constructor(
    private readonly prisma: PrismaService,
    private readonly turn: FirstPageTurn,
  ) {}

  async build(now: Date) {
    if (!(await this.turn.acquire(this.turnWaitMs))) {
      throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'reports are busy; retry shortly', { retryAfterSeconds: INVENTARIO_RETRY_AFTER_SECONDS });
    }
    try {
      return await this.compute(now);
    } catch (e) {
      // §3/D-6: el filtro global registra mensaje y traza, y un error de la BD puede arrastrar los argumentos de la consulta (ids de
      // solicitudes). Solo pasan la clase y el código.
      const { name, code } = (e ?? {}) as { name?: string; code?: unknown };
      throw new Error(`lectura compras: read failed (${name ?? 'Error'}${typeof code === 'string' ? ` ${code}` : ''})`);
    } finally {
      this.turn.release();
    }
  }

  private async compute(now: Date) {
    const acc = new ComprasAcumulador(now);
    // §1: abiertas, todas; cerradas, las creadas desde el día 1 (México) de la ventana.
    const universe: Prisma.SellRequestWhereInput = { OR: [{ status: { notIn: [...SELL_REQUEST_TERMINAL_STATES] } }, { createdAt: { gte: mxDayStart(cerradasDesdeOf(now)) } }] };
    let after: string | undefined;
    for (;;) {
      const rows = await this.prisma.sellRequest.findMany({
        where: after === undefined ? universe : { AND: [universe, { id: { gt: after } }] },
        orderBy: { id: 'asc' },
        take: COMPRAS_LOTE,
        select: SELECT,
      });
      for (const r of rows) acc.add(r);
      if (rows.length < COMPRAS_LOTE) return acc.out();
      after = rows[rows.length - 1].id;
    }
  }
}
