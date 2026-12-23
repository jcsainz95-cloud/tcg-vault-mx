/**
 * lectura-mcp.controller.ts — 🔒 §LECTURA-MCP: `POST /lectura/mcp` (Streamable HTTP SIN estado, JSON-RPC 2.0 a mano). Envoltura fina
 * de `LecturaService` (el MISMO de las rutas REST ⇒ paridad por construcción). `@Public()` + `FinanceReaderTokenGuard` (token
 * `finance-reader`, mismo throttle). `GET`/`DELETE`/`PUT`/… ⇒ 405 `Allow: POST`. ⛔ Ningún log con argumentos ni resultados.
 */
import { All, Controller, HttpCode, Logger, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { FinanceReaderTokenGuard, type LecturaTokenRequest } from './finance-reader-token.guard';
import { LecturaService, type LecturaReadCtx } from './lectura.service';
import { handleMcpMessage, JSONRPC, type ToolName } from './lectura-mcp';
import { setMcpHeaders, type McpHttpRequest } from './lectura-mcp.http';

type Req = LecturaTokenRequest & McpHttpRequest;
const str = (v: unknown) => v as string | undefined;
/** `boolean`/`integer` ya validados en forma ⇒ el mismo texto que llegaría por REST (la validación de negocio es una sola). */
const text = (v: unknown) => (v === undefined ? undefined : String(v));

@Controller('lectura/mcp')
@Public()
export class LecturaMcpController {
  private readonly logger = new Logger('LecturaMcp');
  constructor(private readonly lectura: LecturaService) {}

  @Post()
  @HttpCode(200)
  @UseGuards(FinanceReaderTokenGuard)
  async rpc(@Req() req: Req, @Res({ passthrough: true }) res: Response) {
    setMcpHeaders(res);
    const t0 = Date.now();
    if (req.mcpParseError) {
      this.logger.log('mcp method=- tool=- status=parse_error');
      return { jsonrpc: '2.0', id: null, error: { code: JSONRPC.PARSE, message: 'Parse error' } };
    }
    const ctx: LecturaReadCtx = { tokenId: req.lecturaToken!.id, ip: req.ip, canal: 'mcp' };
    const out = await handleMcpMessage(
      req.body,
      { callTool: (name, a) => this.call(name, a, ctx) },
      (e) => this.logger.error(`mcp internal error (${e instanceof Error ? e.name : 'unknown'})`),
    );
    this.logger.log(`mcp method=${out.method ?? '-'} tool=${out.tool ?? '-'} status=${out.status === 202 ? 'accepted' : 'ok'} ms=${Date.now() - t0}`);
    if (out.status === 202) {
      res.status(202);
      return;
    }
    return out.body;
  }

  /** `GET`/`DELETE`/`PUT`/`PATCH`/… ⇒ 405 `Allow: POST` (sin SSE ni sesión), con `no-store`; no exige token (no lee nada). */
  @All()
  notAllowed(@Res() res: Response) {
    setMcpHeaders(res);
    res.setHeader('Allow', 'POST');
    res.status(405).json({ jsonrpc: '2.0', id: null, error: { code: JSONRPC.INVALID_REQUEST, message: 'Method not allowed' } });
  }

  private call(name: ToolName, a: Record<string, unknown>, ctx: LecturaReadCtx): Promise<unknown> {
    switch (name) {
      case 'ventas':
        return this.lectura.ventas({ preset: str(a.preset), from: str(a.from), to: str(a.to), groupBy: str(a.groupBy), topSort: str(a.topSort), kind: str(a.kind) }, ctx);
      case 'finanzas':
        return this.lectura.finanzas({ from: str(a.from), to: str(a.to), kind: str(a.kind) }, ctx);
      case 'mas_vendido':
        return this.lectura.masVendido(
          { preset: str(a.preset), from: str(a.from), to: str(a.to), topSort: str(a.topSort), limit: text(a.limit) },
          ctx,
        );
      case 'inventario':
        return this.lectura.inventario(
          { tipo: str(a.tipo), texto: str(a.texto), sinCosto: text(a.sinCosto), diasMin: text(a.diasMin), disponiblesMax: text(a.disponiblesMax), orden: str(a.orden), limit: text(a.limit), cursor: str(a.cursor) },
          ctx,
        );
      case 'ventas_detalle':
        return this.lectura.ventasDetalle(
          { preset: str(a.preset), from: str(a.from), to: str(a.to), tipo: str(a.tipo), texto: str(a.texto), sinCosto: text(a.sinCosto), orden: str(a.orden), limit: text(a.limit), cursor: str(a.cursor) },
          ctx,
        );
      case 'demanda':
        return this.lectura.demanda({ orden: str(a.orden), direccion: str(a.direccion), limit: text(a.limit) }, ctx);
      case 'compras':
        return this.lectura.compras(ctx);
      case 'alertas':
        return this.lectura.alertas(ctx);
    }
  }
}
