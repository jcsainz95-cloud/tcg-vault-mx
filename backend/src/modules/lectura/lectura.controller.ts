/**
 * lectura.controller.ts — 🔒 §LECTURA: API de SOLO LECTURA para el asistente del dueño (API_CONTRACT_LECTURA §2).
 *
 *   GET /lectura/ventas       → `SalesReportDTO` (el de `GET /admin/reports/sales`)
 *   GET /lectura/finanzas     → `{ pnl, fixedCosts }` (`GET /admin/finance/pnl` + desglose de gastos fijos, sin notas ni ids)
 *   GET /lectura/mas-vendido  → `{ period, sort, cards, sets, sealed }` (el bloque `top` de ventas, recortado a `limit`)
 *   GET /lectura/inventario   → §LECTURA-2 lote A: solo inventario de la tienda (filas agrupadas y totales)
 *   GET /lectura/ventas-detalle → §LECTURA-2 lote B: ventas por día y artículo (venta neta, costo, margen, lo que queda)
 *   GET /lectura/demanda      → §LECTURA-2 lote C: «Demanda sin stock» (sin el texto de lo buscado)
 *   GET /lectura/compras      → §LECTURA-2 lote D: compras a clientes, solo agregados (sin parámetros: lo que venga se ignora)
 *   GET /lectura/alertas      → §LECTURA-2 lote E: precios detenidos, ventas bajo costo y freno por costo (sin parámetros)
 *
 * `@Public()` (salta `JwtAuthGuard`) + `FinanceReaderTokenGuard` (token `finance-reader`; ni JWT ni marketing). ⛔ Ningún verbo de
 * escritura. Cada query se declara con `@Query('<nombre>')` (candado `C-EQ-1`). `no-store` + `noindex`.
 */
import { Controller, Get, Header, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { BusinessException } from '../../common/business.exception';
import { Public } from '../../common/decorators/public.decorator';
import { FinanceReaderTokenGuard, type LecturaTokenRequest } from './finance-reader-token.guard';
import { LecturaService, type LecturaReadCtx } from './lectura.service';
import { singleQuery } from './lectura-projection';

const ctxOf = (req: LecturaTokenRequest): LecturaReadCtx => ({ tokenId: req.lecturaToken!.id, ip: req.ip });

/** §6: el `429` del turno lleva `Retry-After`, igual que el del guard. */
async function withRetryAfter<T>(res: Response, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if (e instanceof BusinessException && e.code === 'RATE_LIMITED') res.setHeader('Retry-After', String(e.details.retryAfterSeconds));
    throw e;
  }
}

@Controller('lectura')
@Public()
@UseGuards(FinanceReaderTokenGuard)
export class LecturaController {
  constructor(private readonly lectura: LecturaService) {}

  @Get('ventas')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex')
  ventas(
    @Req() req: LecturaTokenRequest,
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('groupBy') groupBy?: string,
    @Query('topSort') topSort?: string,
    @Query('kind') kind?: string,
  ) {
    singleQuery(req.query);
    return this.lectura.ventas({ preset, from, to, groupBy, topSort, kind }, ctxOf(req));
  }

  @Get('finanzas')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex')
  finanzas(@Req() req: LecturaTokenRequest, @Query('from') from?: string, @Query('to') to?: string, @Query('kind') kind?: string) {
    singleQuery(req.query);
    return this.lectura.finanzas({ from, to, kind }, ctxOf(req));
  }

  @Get('mas-vendido')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex')
  masVendido(
    @Req() req: LecturaTokenRequest,
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('topSort') topSort?: string,
    @Query('limit') limit?: string,
  ) {
    singleQuery(req.query);
    return this.lectura.masVendido({ preset, from, to, topSort, limit }, ctxOf(req));
  }

  @Get('inventario')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex')
  async inventario(
    @Req() req: LecturaTokenRequest,
    @Res({ passthrough: true }) res: Response,
    @Query('tipo') tipo?: string,
    @Query('texto') texto?: string,
    @Query('sinCosto') sinCosto?: string,
    @Query('diasMin') diasMin?: string,
    @Query('disponiblesMax') disponiblesMax?: string,
    @Query('orden') orden?: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    singleQuery(req.query);
    return withRetryAfter(res, () => this.lectura.inventario({ tipo, texto, sinCosto, diasMin, disponiblesMax, orden, limit, cursor }, ctxOf(req)));
  }

  @Get('ventas-detalle')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex')
  async ventasDetalle(
    @Req() req: LecturaTokenRequest,
    @Res({ passthrough: true }) res: Response,
    @Query('preset') preset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('tipo') tipo?: string,
    @Query('texto') texto?: string,
    @Query('sinCosto') sinCosto?: string,
    @Query('orden') orden?: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    singleQuery(req.query);
    return withRetryAfter(res, () => this.lectura.ventasDetalle({ preset, from, to, tipo, texto, sinCosto, orden, limit, cursor }, ctxOf(req)));
  }

  @Get('demanda')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex')
  async demanda(
    @Req() req: LecturaTokenRequest,
    @Res({ passthrough: true }) res: Response,
    @Query('orden') orden?: string,
    @Query('direccion') direccion?: string,
    @Query('limit') limit?: string,
  ) {
    singleQuery(req.query);
    return withRetryAfter(res, () => this.lectura.demanda({ orden, direccion, limit }, ctxOf(req)));
  }

  @Get('compras')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex')
  async compras(@Req() req: LecturaTokenRequest, @Res({ passthrough: true }) res: Response) {
    return withRetryAfter(res, () => this.lectura.compras(ctxOf(req)));
  }

  @Get('alertas')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex')
  async alertas(@Req() req: LecturaTokenRequest, @Res({ passthrough: true }) res: Response) {
    return withRetryAfter(res, () => this.lectura.alertas(ctxOf(req)));
  }
}
