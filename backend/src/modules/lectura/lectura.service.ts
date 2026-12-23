/**
 * lectura.service.ts — 🔒 §LECTURA (API_CONTRACT_LECTURA §2). Solo LLAMA a los servicios del panel (⛔ ninguna fórmula nueva):
 * `SalesAnalyticsService.report` (ventas y más vendido), `AdminService.pnlReport` + `FixedCostsService.breakdown` (finanzas),
 * `LecturaInventarioService` (inventario, §LECTURA-2), `LecturaVentasDetalleService` (ventas por carta, §LECTURA-2 lote B),
 * `LecturaDemandaService` (demanda sin stock, §LECTURA-2 lote C), `LecturaComprasService` (compras a clientes, lote D) y
 * `LecturaAlertasService` (precios detenidos, ventas bajo costo y freno por costo, lote E).
 * Cada lectura exitosa deja `lectura.read` en `AuditLog` (tokenId, ruta, periodo, filas, ip); ⛔ nunca el claro, el hash ni la cabecera.
 */
import { Inject, Injectable } from '@nestjs/common';
import { SalesAnalyticsService } from '../sales-analytics/sales-analytics.service';
import { AdminService } from '../admin/admin.service';
import { FixedCostsService } from '../admin/reports-a/fixed-costs.service';
import { readRequiredPeriod } from '../admin/reports-a/period';
import { AuditService } from '../audit/audit.service';
import { parseEnumFilter } from '../../common/enum-filter';
import { PERIOD_KIND_VALUES } from '../sales-analytics/sales-period';
import { assertRangeCap, parseTopLimit, projectFixedCosts, projectTop } from './lectura-projection';
import { BusinessException } from '../../common/business.exception';
import { LecturaInventarioService } from './lectura-inventario.service';
import { parseInventarioQuery, type InventarioRawQuery } from './lectura-inventario';
import { LecturaVentasDetalleService } from './lectura-ventas-detalle.service';
import { parseVentasDetalleQuery, type VentasDetalleRawQuery } from './lectura-ventas-detalle';
import { LecturaDemandaService } from './lectura-demanda.service';
import type { DemandaRawQuery } from './lectura-demanda';
import { LecturaComprasService } from './lectura-compras.service';
import { toMexicoCityDateKey } from '../../common/business-days';
import { LecturaAlertasService } from './lectura-alertas.service';

export interface LecturaReadCtx {
  tokenId: string;
  ip?: string;
  /** §LECTURA-MCP (LMCP-11): `'mcp'` cuando la lectura llega por `POST /lectura/mcp`; las rutas REST no lo ponen (su `after` no cambia). */
  canal?: 'mcp';
}

@Injectable()
export class LecturaService {
  constructor(
    private readonly sales: SalesAnalyticsService,
    private readonly admin: AdminService,
    private readonly fixedCosts: FixedCostsService,
    private readonly audit: AuditService,
    private readonly stock: LecturaInventarioService,
    private readonly detail: LecturaVentasDetalleService,
    private readonly demand: LecturaDemandaService,
    private readonly buyIns: LecturaComprasService,
  ) {}

  /** Inyectado por propiedad: la lista del constructor la arma por posición `test/lectura-inventario.spec.ts`. */
  @Inject(LecturaAlertasService)
  private readonly alerts!: LecturaAlertasService;

  private async record(ctx: LecturaReadCtx, route: string, period: string, rows: number): Promise<void> {
    await this.audit.log({
      action: 'lectura.read',
      entityType: 'MarketingApiToken',
      entityId: ctx.tokenId,
      after: ctx.canal ? { route, period, rows, canal: ctx.canal } : { route, period, rows },
      ip: ctx.ip,
    });
  }

  // §LECTURA-MCP: UN solo punto de validación para REST y MCP (tope de días LEC-S3 y `limit`); ⛔ no se copia en los controladores.
  /** `GET /lectura/ventas` ≡ `GET /admin/reports/sales` (mismo `report`, mismo `SalesReportDTO`). */
  async ventas(q: { preset?: string; from?: string; to?: string; groupBy?: string; topSort?: string; kind?: string }, ctx: LecturaReadCtx, now = new Date()) {
    assertRangeCap(q.from, q.to);
    const report = await this.sales.report(q, now);
    await this.record(ctx, 'ventas', `${report.period.from}..${report.period.to}`, report.rows.length);
    return report;
  }

  /** `GET /lectura/finanzas` → `{ pnl, fixedCosts }`. `pnl` ≡ `GET /admin/finance/pnl`; `fixedCosts` ≡ `breakdown` proyectado. */
  async finanzas(q: { from?: string; to?: string; kind?: string }, ctx: LecturaReadCtx) {
    assertRangeCap(q.from, q.to);
    const per = readRequiredPeriod(q.from, q.to);
    const kind = parseEnumFilter('kind', q.kind, PERIOD_KIND_VALUES);
    const [pnl, breakdown] = await Promise.all([this.admin.pnlReport(per.from, per.to, kind), this.fixedCosts.breakdown(per.from, per.to)]);
    const fixedCosts = projectFixedCosts(breakdown);
    await this.record(ctx, 'finanzas', `${per.from}..${per.to}`, fixedCosts.concepts.length);
    return { pnl, fixedCosts };
  }

  /** `GET /lectura/mas-vendido`: el bloque `top` de la MISMA llamada a `report()`, recortado a `limit`. */
  async masVendido(q: { preset?: string; from?: string; to?: string; topSort?: string; limit?: string }, ctx: LecturaReadCtx, now = new Date()) {
    assertRangeCap(q.from, q.to);
    const limit = parseTopLimit(q.limit);
    if (limit === null) throw BusinessException.badRequest('VALIDATION_ERROR', 'limit must be an integer between 1 and 50', { field: 'limit' });
    const report = await this.sales.report({ preset: q.preset, from: q.from, to: q.to, topSort: q.topSort }, now, { topLimit: limit });
    const out = projectTop(report.period, report.top, limit);
    await this.record(ctx, 'mas-vendido', `${report.period.from}..${report.period.to}`, out.cards.length + out.sets.length + out.sealed.length);
    return out;
  }

  /** `GET /lectura/inventario` (§LECTURA-2 lote A): solo inventario de la tienda; `period` = día de México, `rows` = filas devueltas. */
  async inventario(q: InventarioRawQuery, ctx: LecturaReadCtx, now = new Date()) {
    const out = await this.stock.build(parseInventarioQuery(q), now);
    await this.record(ctx, 'inventario', out.dia, out.filas.length);
    return out;
  }

  /** `GET /lectura/ventas-detalle` (§LECTURA-2 lote B): por día y artículo; `period` = `desde..hasta`, `rows` = filas devueltas. */
  async ventasDetalle(q: VentasDetalleRawQuery, ctx: LecturaReadCtx, now = new Date()) {
    const out = await this.detail.build(parseVentasDetalleQuery(q, now), now);
    await this.record(ctx, 'ventas-detalle', `${out.desde}..${out.hasta}`, out.filas.length);
    return out;
  }

  /** `GET /lectura/demanda` (§LECTURA-2 lote C): «Demanda sin stock» sin términos; `period` = día de México, `rows` = filas devueltas. */
  async demanda(q: DemandaRawQuery, ctx: LecturaReadCtx, now = new Date()) {
    const out = await this.demand.build(q, now);
    await this.record(ctx, 'demanda', toMexicoCityDateKey(now), out.filas.length);
    return out;
  }

  /** `GET /lectura/compras` (§LECTURA-2 lote D): solicitudes de venta agregadas; `period` = día de México, `rows` = grupos. */
  async compras(ctx: LecturaReadCtx, now = new Date()) {
    const out = await this.buyIns.build(now);
    await this.record(ctx, 'compras', toMexicoCityDateKey(now), out.grupos.length);
    return out;
  }

  /** `GET /lectura/alertas` (§LECTURA-2 lote E): `period` = día de México, `rows` = filas devueltas en sus cuatro listas. */
  async alertas(ctx: LecturaReadCtx, now = new Date()) {
    const out = await this.alerts.build(now);
    const { porRevisar, sinPrecio } = out.preciosDetenidos;
    const rows = porRevisar.filas.length + sinPrecio.venta.filas.length + out.ventasBajoCosto.filas.length + out.frenoCosto.filas.length;
    await this.record(ctx, 'alertas', out.dia, rows);
    return out;
  }
}
