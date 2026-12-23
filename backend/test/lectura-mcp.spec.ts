/**
 * lectura-mcp.spec.ts — 🔒 §LECTURA-MCP: el despachador JSON-RPC PURO (sin HTTP ni BD). Lo que no puede salir de la lista
 * (LMCP-2/7/8) se mide aquí rápido; las pruebas con red y dinero real están en `integration/lectura-mcp.e2e-spec.ts`.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { BusinessException } from '../src/common/business.exception';
import { businessErrorText, handleMcpMessage, isAllowedMcpOrigin, toolList, TOOLS, type McpDeps } from '../src/modules/lectura/lectura-mcp';

const calls: Array<[string, Record<string, unknown>]> = [];
const deps: McpDeps = { callTool: async (n, a) => (calls.push([n, a]), { ok: n }) };
const msg = (method: string, params?: unknown, id: unknown = 1) => ({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });

describe('§LECTURA-MCP · despachador JSON-RPC', () => {
  beforeEach(() => (calls.length = 0));

  it('tools/list == snapshot revisado, 8 herramientas de solo lectura y sin verbos de escritura', async () => {
    const r = await handleMcpMessage(msg('tools/list'), deps);
    expect(r.status === 200 && (r.body.result as { tools: unknown }).tools).toEqual(JSON.parse(readFileSync(join(__dirname, 'integration/fixtures/lectura-mcp-tools.json'), 'utf8')).tools);
    expect(toolList().map((t) => t.name)).toEqual(['ventas', 'finanzas', 'mas_vendido', 'inventario', 'ventas_detalle', 'demanda', 'compras', 'alertas']);
    expect(toolList().every((t) => t.annotations.readOnlyHint && !t.annotations.destructiveHint)).toBe(true);
  });

  // L2B-Q1: sin estas tres frases el asistente del dueño contesta mal cifras de dinero.
  const detalle = () => toolList().find((t) => t.name === 'ventas_detalle')!.description;

  it('L2B-Q1 (a): `ventas_detalle` dice cuál es lo devuelto EN TOTAL y que `totales.reembolsoCents` no lo es', () => {
    expect(detalle()).toContain('Lo devuelto EN TOTAL es `periodo.reembolsoMercanciaCents + periodo.reembolsoEnvioCents`');
    expect(detalle()).toContain('`totales.reembolsoCents` solo cuenta la mercancía de las filas');
  });

  it('L2B-Q1 (b): las filas incluyen reembolsados y contracargos, y dónde va el total de contracargos', () => {
    expect(detalle()).toContain('Piezas, venta y margen de las filas incluyen los pedidos luego reembolsados y los contracargos');
    expect(detalle()).toContain('los contracargos no se restan en ninguna fila: su total va en `periodo.ventaNetaContracargoCents`');
  });

  it('L2B-Q1 (c): sin fechas son los últimos 7 días', () => {
    expect(detalle()).toContain('Sin fechas, son los últimos 7 días');
  });

  it('C-10 (L2B-Q2): `ventas_detalle` dice cuál es la venta TOTAL del periodo y que `totales.ventaNetaCents` no lo es (textual del contrato)', () => {
    expect(detalle()).toContain(
      'La venta TOTAL del periodo es `periodo.ventaNetaCents` (incluye accesorios e ignora los filtros); `totales.ventaNetaCents` solo suma las filas que pasan los filtros (todas las páginas), sin accesorios ni venta sin artículo.',
    );
  });

  it('C-1: `demanda` — instructions la nombra, argumentos cerrados, description de §2 y >200 KB pide un limit menor', async () => {
    const init = await handleMcpMessage(msg('initialize', { protocolVersion: '2025-06-18' }), deps);
    expect(init.status === 200 && (init.body.result as { instructions: string }).instructions).toContain('`demanda`');
    const desc = toolList().find((t) => t.name === 'demanda')?.description ?? '';
    for (const s of ['solo lo agotado', '`personas`', '`null` no es 0', 'una copia NM']) expect(desc).toContain(s);
    // §2: textual del contrato (con una fuente caída las cifras son un mínimo).
    expect(desc).toContain('Si una fuente de `fuentes` no está en `ok`, la lista y `totalFilas` están incompletas, `puntaje`, `senalBaja` y el orden son parciales y toda cifra de esa fuente es un mínimo, nunca el total; una fuente caída no es cero.');
    for (const a of [{ sort: 'score' }, { dir: 'asc' }, { cursor: 'x' }, { limit: '5' }, { orden: 2 }, { direccion: true }]) {
      const r = await handleMcpMessage(msg('tools/call', { name: 'demanda', arguments: a }), deps);
      expect([JSON.stringify(a), r.status === 200 && (r.body.error as { code: number }).code]).toEqual([JSON.stringify(a), -32602]);
    }
    expect(calls).toEqual([]);
    await handleMcpMessage(msg('tools/call', { name: 'demanda', arguments: { orden: 'mercado', direccion: 'asc', limit: 3 } }), deps);
    expect(calls).toEqual([['demanda', { orden: 'mercado', direccion: 'asc', limit: 3 }]]);
    const huge: McpDeps = { callTool: async () => ({ pad: 'x'.repeat(210 * 1024) }) };
    const big = await handleMcpMessage(msg('tools/call', { name: 'demanda', arguments: {} }), huge);
    expect(big.status === 200 && JSON.stringify(big.body.result)).toContain('smaller limit');
  });

  it('solo existen los métodos de la lista: lo demás ⇒ -32601; notificación ⇒ 202; sin id y no notificación ⇒ -32600 SIN ejecutar', async () => {
    for (const m of ['resources/list', 'prompts/list', 'tools/delete', 'logging/setLevel', 'completion/complete', '__proto__', 'constructor']) {
      const r = await handleMcpMessage(msg(m), deps);
      expect([m, r.status === 200 && (r.body.error as { code: number }).code]).toEqual([m, -32601]);
    }
    expect((await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, deps)).status).toBe(202);
    const noId = await handleMcpMessage({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'ventas' } }, deps);
    expect(noId.status === 200 && (noId.body.error as { code: number }).code).toBe(-32600);
    expect(calls).toEqual([]);
  });

  it('tools/call: valida la forma ANTES de ejecutar (propiedad extra, tipo, obligatorios) y llama con los argumentos tal cual', async () => {
    const bad: Array<[string, unknown]> = [
      ['ventas', { x: 1 }], ['ventas', { preset: 1 }], ['finanzas', { from: '2021-01-01' }], ['mas_vendido', { limit: 1.5 }], ['mas_vendido', { limit: '3' }], ['ventas', 'x'], ['nope', {}],
      ['ventas', { constructor: 'x' }], ['ventas', JSON.parse('{"__proto__":{"x":1}}')],
    ];
    for (const [n, a] of bad) {
      const r = await handleMcpMessage(msg('tools/call', { name: n, arguments: a }), deps);
      expect([n, JSON.stringify(a), r.status === 200 && (r.body.error as { code: number }).code]).toEqual([n, JSON.stringify(a), -32602]);
    }
    expect(calls).toEqual([]);
    const ok = await handleMcpMessage(msg('tools/call', { name: 'mas_vendido', arguments: { limit: 7 } }), deps);
    expect(calls).toEqual([['mas_vendido', { limit: 7 }]]);
    expect(ok.status === 200 && ok.body.result).toEqual({ content: [{ type: 'text', text: '{"ok":"mas_vendido"}' }], isError: false });
  });

  it('§LECTURA-2: initialize 1.5.0 y nombra inventario; `inventario` valida boolean/integer y pide un limit menor si se excede', async () => {
    const init = await handleMcpMessage(msg('initialize', { protocolVersion: '2025-06-18' }), deps);
    const r0 = init.status === 200 ? (init.body.result as { serverInfo: { version: string }; instructions: string }) : undefined;
    expect([r0?.serverInfo.version, r0?.instructions.includes('inventario')]).toEqual(['1.5.0', true]);
    for (const a of [{ sinCosto: 'true' }, { sinCosto: 1 }, { diasMin: '3' }, { limit: 2.5 }, { where: {} }, { ownerType: 'customer' }]) {
      const r = await handleMcpMessage(msg('tools/call', { name: 'inventario', arguments: a }), deps);
      expect([JSON.stringify(a), r.status === 200 && (r.body.error as { code: number }).code]).toEqual([JSON.stringify(a), -32602]);
    }
    expect(calls).toEqual([]);
    await handleMcpMessage(msg('tools/call', { name: 'inventario', arguments: { sinCosto: true, limit: 3 } }), deps);
    expect(calls).toEqual([['inventario', { sinCosto: true, limit: 3 }]]);
    const huge: McpDeps = { callTool: async () => ({ pad: 'x'.repeat(210 * 1024) }) };
    const big = await handleMcpMessage(msg('tools/call', { name: 'inventario', arguments: {} }), huge);
    expect(big.status === 200 && JSON.stringify(big.body.result)).toContain('smaller limit');
    // §LECTURA-2 B §2: `ventas_detalle` > 200 KB ⇒ `isError` pidiendo `limit` o periodo menor, nunca el cuerpo entero.
    const detail = await handleMcpMessage(msg('tools/call', { name: 'ventas_detalle', arguments: {} }), huge);
    const text = detail.status === 200 ? JSON.stringify(detail.body.result) : '';
    expect(text).toContain('smaller limit or a shorter period');
    expect(text.length).toBeLessThan(300);
  });

  it('un error de negocio ⇒ isError con code+message y SIN details.value; un fallo interno ⇒ -32603 genérico (sin traza)', async () => {
    const biz: McpDeps = { callTool: async () => { throw BusinessException.badRequest('VALIDATION_ERROR', 'bad preset', { field: 'preset', value: 'SECRETO-DEL-USUARIO' }); } };
    const r = await handleMcpMessage(msg('tools/call', { name: 'ventas', arguments: { preset: 'x' } }), biz);
    const res = r.status === 200 ? (r.body.result as { isError: boolean; content: Array<{ text: string }> }) : undefined;
    expect(res?.isError).toBe(true);
    expect(JSON.parse(res!.content[0].text)).toEqual({ code: 'VALIDATION_ERROR', message: 'bad preset', details: { field: 'preset' } });
    expect(res!.content[0].text).not.toContain('SECRETO');
    expect(businessErrorText(BusinessException.badRequest('VALIDATION_ERROR', 'm', { value: 1 }))).toBe('{"code":"VALIDATION_ERROR","message":"m"}');
    const seen: unknown[] = [];
    const boom: McpDeps = { callTool: async () => { throw new Error('connection string postgres://u:p@h/db'); } };
    const e = await handleMcpMessage(msg('tools/call', { name: 'ventas', arguments: {} }), boom, (x) => seen.push(x));
    expect(JSON.stringify(e)).not.toMatch(/postgres|connection/);
    expect(e.status === 200 && e.body.error).toEqual({ code: -32603, message: 'Internal error' });
    expect(seen).toHaveLength(1);
  });

  it('un resultado > ~200 KB ⇒ isError pidiendo un rango menor (nunca se devuelve entero)', async () => {
    const huge: McpDeps = { callTool: async () => ({ pad: 'x'.repeat(210 * 1024) }) };
    const r = await handleMcpMessage(msg('tools/call', { name: 'ventas', arguments: {} }), huge);
    const res = r.status === 200 ? (r.body.result as { isError: boolean; content: Array<{ text: string }> }) : undefined;
    expect(res?.isError).toBe(true);
    expect(res!.content[0].text.length).toBeLessThan(200);
  });

  it('allowlist de Origin: sin Origin ok; solo https claude.ai / claude.com / *.anthropic.com', () => {
    expect(isAllowedMcpOrigin(undefined)).toBe(true);
    for (const o of ['https://claude.ai', 'https://claude.com', 'https://mcp.anthropic.com']) expect(isAllowedMcpOrigin(o)).toBe(true);
    for (const o of ['', 'null', 'http://claude.ai', 'https://claude.ai.evil.example', 'https://evilclaude.ai', 'https://anthropic.com', 'https://x.anthropic.com.evil.example', 'https://claude.ai/', 'https://user@claude.ai', 'https://claude.ai:8443']) expect([o, isAllowedMcpOrigin(o)]).toEqual([o, false]);
    expect(TOOLS.length).toBe(8);
  });
});
