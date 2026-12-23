/**
 * lectura-mcp.ts — 🔒 §LECTURA-MCP (API_CONTRACT_LECTURA_MCP): JSON-RPC 2.0 a mano para el conector de Claude (MCP, Streamable HTTP
 * SIN estado). Módulo PURO: no conoce HTTP ni Nest; recibe el mensaje ya parseado y una función `callTool` que ejecuta
 * `LecturaService` (el MISMO que las rutas REST). ⛔ Nada fuera de la lista: método desconocido ⇒ -32601; herramienta desconocida,
 * propiedad extra o tipo erróneo ⇒ -32602. ⛔ Cero escritura, cero datos personales (las proyecciones son las de §LECTURA).
 */
import { BusinessException } from '../../common/business.exception';
import { INVENTARIO_CURSOR_MAX, INVENTARIO_ORDENES, INVENTARIO_TEXTO_MAX, INVENTARIO_TIPOS } from './lectura-inventario';
import { VENTAS_DETALLE_LIMIT_MAX, VENTAS_DETALLE_ORDENES } from './lectura-ventas-detalle';
import { DEMANDA_DIRECCIONES, DEMANDA_ORDENES } from './lectura-demanda';
import { DEMAND_LIMIT_MAX } from '../demand/demand.constants';
import { PERIOD_KIND_VALUES, SALES_GROUP_BY_VALUES, SALES_PRESET_VALUES, SALES_TOP_SORT_VALUES } from '../sales-analytics/sales-period';

export const MCP_SUPPORTED_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;
export const MCP_DEFAULT_VERSION = '2025-06-18';
export const MCP_MAX_BODY_BYTES = 16 * 1024;
/** Respuesta ≤ ~200 KB: si un rango la superara ⇒ `isError:true` pidiendo uno menor. */
export const MCP_MAX_RESULT_BYTES = 200 * 1024;
export const MCP_SERVER_NAME = 'tcg-hunt-lectura';
export const MCP_SERVER_VERSION = '1.5.0';
export const MCP_INSTRUCTIONS = 'Solo lectura de ventas, ventas por carta (`ventas_detalle`), demanda sin stock (`demanda`), compras a clientes (`compras`), alertas de precios y costo (`alertas`), finanzas e inventario de TCG HUNT; dinero en centavos MXN; días de México; sin datos personales.';

export const JSONRPC = { PARSE: -32700, INVALID_REQUEST: -32600, METHOD_NOT_FOUND: -32601, INVALID_PARAMS: -32602, INTERNAL: -32603 } as const;

export type ToolName = 'ventas' | 'finanzas' | 'mas_vendido' | 'inventario' | 'ventas_detalle' | 'demanda' | 'compras' | 'alertas';
type ParamKind = 'string' | 'integer' | 'boolean';
interface ParamSpec {
  type: ParamKind;
  description: string;
  enum?: readonly string[];
  pattern?: string;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
}
interface ToolSpec {
  name: ToolName;
  description: string;
  params: Record<string, ParamSpec>;
  required: string[];
}

const YMD = '^\\d{4}-\\d{2}-\\d{2}$';
const FROM: ParamSpec = { type: 'string', pattern: YMD, description: 'Primer día (YYYY-MM-DD, día de México, inclusivo).' };
const TO: ParamSpec = { type: 'string', pattern: YMD, description: 'Último día (YYYY-MM-DD, día de México, inclusivo).' };
const PRESET: ParamSpec = { type: 'string', enum: SALES_PRESET_VALUES, description: 'Periodo predefinido; con `custom` hay que dar from y to.' };
const TOP_SORT: ParamSpec = { type: 'string', enum: SALES_TOP_SORT_VALUES, description: 'Orden del más vendido: venta neta o piezas.' };
const KIND: ParamSpec = { type: 'string', enum: PERIOD_KIND_VALUES, description: 'Tipo de periodo (para la comparación con el periodo anterior).' };

/** Las 8 herramientas (LMCP-2, §LECTURA-2 L2-2, B-1, C-1, D-1 y E-1). Las tres primeras `description` son textuales del contrato §LECTURA-MCP §4. */
export const TOOLS: readonly ToolSpec[] = [
  {
    name: 'ventas',
    description:
      'Ventas de la tienda en un periodo (días de México): pedidos, cobrado, venta neta, reembolsos, ticket promedio, comparación con el periodo anterior, más vendido y mezcla por tipo de producto. Montos en centavos MXN. Solo agregados; sin datos de clientes. Máx. 366 días.',
    params: {
      preset: PRESET,
      from: FROM,
      to: TO,
      groupBy: { type: 'string', enum: SALES_GROUP_BY_VALUES, description: 'Agrupación de la serie: día, semana o mes.' },
      topSort: TOP_SORT,
      kind: KIND,
    },
    required: [],
  },
  {
    name: 'finanzas',
    description:
      'Estado de resultados del periodo: ventas, venta neta, costo del producto, envíos, comisiones de Stripe, reembolsos, margen y utilidad, más gastos fijos prorrateados por concepto. Montos en centavos MXN. La utilidad NO resta gastos fijos; si los restas, dilo como cálculo tuyo. Máx. 400 días.',
    params: { from: FROM, to: TO, kind: KIND },
    required: ['from', 'to'],
  },
  {
    name: 'mas_vendido',
    description:
      'Cartas, sets y producto sellado más vendidos del periodo (piezas y venta neta en centavos MXN). Los accesorios no aparecen aquí, solo agregados en `ventas`. Máx. 366 días.',
    params: {
      preset: PRESET,
      from: FROM,
      to: TO,
      topSort: TOP_SORT,
      limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Cuántos de cada lista (1-50; por omisión 10).' },
    },
    required: [],
  },
  {
    name: 'inventario',
    description:
      'Inventario de la tienda hoy, una fila por artículo idéntico: disponibles y apartadas, costo, precio de venta al cliente, valor a mercado y días en stock, con totales en la primera página. Montos en centavos MXN; null = no se sabe. `costo.totalCents` y `costoCents` llevan IVA; `netoCents` y `costoNetoCents`, no. `porPagarBoveda` ya va dentro de `apartado` (y `apartadasPorPagarBoveda` dentro de `apartadas`): no lo sumes otra vez. Lo agotado no aparece y las piezas de clientes no son inventario. Sin datos de clientes.',
    params: {
      tipo: { type: 'string', enum: INVENTARIO_TIPOS, description: 'Todo, solo cartas (sin gradear y gradeadas) o solo sellado.' },
      texto: { type: 'string', maxLength: INVENTARIO_TEXTO_MAX, description: 'Parte del nombre, del set o del número.' },
      sinCosto: { type: 'boolean', description: 'Solo artículos con alguna pieza sin costo capturado.' },
      diasMin: { type: 'integer', minimum: 0, maximum: 3650, description: 'Solo artículos cuya pieza más vieja lleva al menos estos días.' },
      disponiblesMax: { type: 'integer', minimum: 0, maximum: 10000, description: 'Solo artículos con a lo más estas piezas disponibles (por reponer).' },
      orden: { type: 'string', enum: INVENTARIO_ORDENES, description: 'dias (más viejo primero, por omisión), disponibles (menos primero), costo (mayor primero) o nombre.' },
      limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Filas por página (1-100; por omisión 50).' },
      cursor: { type: 'string', maxLength: INVENTARIO_CURSOR_MAX, description: 'El `siguienteCursor` de la página anterior, con el mismo orden y filtros.' },
    },
    required: [],
  },
  {
    name: 'ventas_detalle',
    description:
      'Ventas por carta (o producto sellado): una fila por día de México y artículo idéntico, con piezas, venta neta, costo, margen, reembolsos de ese día y cuántas quedan hoy. Montos en centavos MXN enteros, sin IVA. Las piezas sin costo se cuentan aparte (`piezasSinCosto`, `ventaNetaSinCostoCents`) y no entran al margen; null = no se sabe. Piezas, venta y margen de las filas incluyen los pedidos luego reembolsados y los contracargos. Un reembolso resta aparte, el día en que se devuelve, no el de la venta (`reembolsoCents`, `margenTrasReembolsoCents`); los contracargos no se restan en ninguna fila: su total va en `periodo.ventaNetaContracargoCents`. Lo devuelto EN TOTAL es `periodo.reembolsoMercanciaCents + periodo.reembolsoEnvioCents`; `totales.reembolsoCents` solo cuenta la mercancía de las filas (sin accesorios ni lo que no tiene artículo). `reembolsoSinCostoCents` es lo devuelto de piezas sin costo: no baja `margenTrasReembolsoCents`. `quedan` y `apartadas` son de hoy y se repiten en cada día: no los sumes. Los accesorios no tienen fila: solo suman en `periodo`, que ignora los filtros. La venta TOTAL del periodo es `periodo.ventaNetaCents` (incluye accesorios e ignora los filtros); `totales.ventaNetaCents` solo suma las filas que pasan los filtros (todas las páginas), sin accesorios ni venta sin artículo. `totales` y `periodo` viajan en la primera página. Sin datos de clientes. Sin fechas, son los últimos 7 días. Máx. 366 días.',
    params: {
      preset: PRESET,
      from: FROM,
      to: TO,
      tipo: { type: 'string', enum: INVENTARIO_TIPOS, description: 'Todo, solo cartas (sin gradear y gradeadas) o solo sellado.' },
      texto: { type: 'string', maxLength: INVENTARIO_TEXTO_MAX, description: 'Parte del nombre, del set o del número.' },
      sinCosto: { type: 'boolean', description: 'Solo filas con alguna pieza vendida sin costo capturado.' },
      orden: { type: 'string', enum: VENTAS_DETALLE_ORDENES, description: 'dia (reciente primero, por omisión), venta (mayor primero), piezas (más primero) o margen (menor primero).' },
      limit: { type: 'integer', minimum: 1, maximum: VENTAS_DETALLE_LIMIT_MAX, description: 'Filas por página (1-100; por omisión 50).' },
      cursor: { type: 'string', maxLength: INVENTARIO_CURSOR_MAX, description: 'El `siguienteCursor` de la página anterior, con las mismas fechas, orden y filtros.' },
    },
    required: [],
  },
  {
    name: 'demanda',
    description:
      'Demanda sin stock hoy: solo lo agotado (cartas y Pokémon que los clientes guardan en su lista de deseos o buscan y que no tenemos a la venta). `deseos` = cuentas distintas que la guardaron; `personas` = suma de las personas que la buscaron cada día dentro de `ventanaDias` (quien vuelve otro día cuenta otra vez); `senalBaja` = pocas señales, va al final. Montos en centavos MXN; `compraHoyCents` es lo que el cotizador pagaría hoy por una copia NM de ese acabado. `null` no es 0: es no calculado o no se sabe; los precios solo se calculan si `preciosCalculados` (cartas con deseos). Si una fuente de `fuentes` no está en `ok`, la lista y `totalFilas` están incompletas, `puntaje`, `senalBaja` y el orden son parciales y toda cifra de esa fuente es un mínimo, nunca el total; una fuente caída no es cero. `terminosSinCarta` = búsquedas que no son una carta (solo se cuentan). `totalFilas` es antes de `limit`. Sin datos de clientes.',
    params: {
      orden: { type: 'string', enum: DEMANDA_ORDENES, description: 'puntaje (por omisión), deseos, busquedas o mercado (precio de referencia).' },
      direccion: { type: 'string', enum: DEMANDA_DIRECCIONES, description: 'desc (mayor primero, por omisión) o asc.' },
      limit: { type: 'integer', minimum: 1, maximum: DEMAND_LIMIT_MAX, description: 'Cuántas filas (1-200; por omisión 100).' },
    },
    required: [],
  },
  {
    name: 'compras',
    description:
      'Compras a clientes (solicitudes de venta a la tienda), solo agregados: por grupo (quién debe la respuesta, con motivo y antigüedad en días de México) y por estado, con montos en centavos MXN. Entran todas las abiertas y las cerradas creadas desde `cerradasDesde` (12 meses): creadas en la ventana, no pagadas en ella (lo pagado por día está en `ventas`). Lo que falta por pagar está en el grupo `por_pagar`, no en el estado `aprobada`, y su monto es `porPagarCents`. `cotizadoCents` es lo que dio la web al pedir; `ofrecidoBrutoCents` y `ofrecidoNetoCents` son la oferta enviada, antes de revisar las cartas; `pagadoCents` es lo transferido. `pctCotizadoBps` y `pctOfertaBps` son precio entre el mercado guardado en ese momento (4000 = 40 %); las líneas sin mercado se cuentan en `lineasSinMercado` y no entran. `null` no es 0: ahí no aplica o no hay con qué calcular. `pocosVendedores` = alguna cifra de la fila viene de solo 1 o 2 vendedores. Sin datos de clientes ni cartas. Sin parámetros.',
    params: {},
    required: [],
  },
  {
    name: 'alertas',
    description:
      'Alertas de precios y costo hoy, en tres bloques; montos en centavos MXN enteros; `null` = no se sabe o no aplica; cada lista trae máx. 50 filas y `totalFilas`, los conteos y sumas cubren todo. (1) `preciosDetenidos`: tres cosas distintas que NO se suman: `porRevisar` (saltos de precio: `casos` por revisar y `conservados`, ambos retienen; `ultimoSanoCents` es la base del freno, no siempre el precio de la tienda), `sinPrecio` (`venta` = inventario sin precio, `compra` = solo conteos) y `porEvidencia` (precios sin ventas que los respalden; `detenidos` es null si el modo no es `activa`). (2) `ventasBajoCosto`: ventas YA ocurridas en los últimos 30 días; cada renglón se juzga solo (venta neta menor que su costo neto, sin IVA, envío ni comisión); lo vendido sin costo capturado nunca entra y se cuenta aparte en `piezasSinCosto`. (3) `frenoCosto`: la pantalla «Frenadas por costo»; en `modo` `prueba` lo «frenado» SIGUE a la venta; en `apagado` solo hay modo, parámetros y piezas sin costo. Sin datos de clientes. Sin parámetros.',
    params: {},
    required: [],
  },
];

const ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

/** `tools/list`: el JSON Schema se DERIVA de la misma tabla que valida, para que lo publicado y lo aceptado no se separen. */
export function toolList() {
  return TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: {
      type: 'object',
      properties: Object.fromEntries(Object.entries(t.params).map(([k, v]) => [k, { ...v, enum: v.enum ? [...v.enum] : undefined }])),
      required: t.required,
      additionalProperties: false,
    },
    annotations: { ...ANNOTATIONS },
  }));
}

/** Validación de FORMA (tipos, propiedades extra, obligatorios). Lo de negocio (rango, enum, tope) lo decide el servicio ⇒ `isError`. */
export function validateToolArgs(tool: ToolSpec, args: unknown): { ok: true; args: Record<string, unknown> } | { ok: false; message: string } {
  if (args === undefined || args === null) args = {};
  if (typeof args !== 'object' || Array.isArray(args)) return { ok: false, message: 'arguments must be an object' };
  const a = args as Record<string, unknown>;
  for (const k of Object.keys(a)) if (!Object.prototype.hasOwnProperty.call(tool.params, k)) return { ok: false, message: `unknown argument: ${k}` };
  for (const r of tool.required) if (a[r] === undefined) return { ok: false, message: `missing required argument: ${r}` };
  for (const [k, spec] of Object.entries(tool.params)) {
    const v = a[k];
    if (v === undefined) continue;
    if (spec.type === 'string' && typeof v !== 'string') return { ok: false, message: `${k} must be a string` };
    if (spec.type === 'boolean' && typeof v !== 'boolean') return { ok: false, message: `${k} must be a boolean` };
    if (spec.type === 'integer' && !(typeof v === 'number' && Number.isInteger(v))) return { ok: false, message: `${k} must be an integer` };
  }
  return { ok: true, args: a };
}

export interface McpDeps {
  /** Ejecuta la herramienta con argumentos YA validados en forma; devuelve el cuerpo que daría la ruta REST. */
  callTool: (name: ToolName, args: Record<string, unknown>) => Promise<unknown>;
}

export type McpReply = { status: 200; body: Record<string, unknown> } | { status: 202 };

interface RpcId {
  id: string | number;
}
const rpcError = (id: string | number | null, code: number, message: string): McpReply => ({ status: 200, body: { jsonrpc: '2.0', id, error: { code, message } } });
const rpcResult = (id: string | number, result: unknown): McpReply => ({ status: 200, body: { jsonrpc: '2.0', id, result } });

/** `code`+`message` del 400 equivalente y `details` sin `value` (puede traer lo que escribió el usuario). */
export function businessErrorText(e: BusinessException): string {
  const { value: _drop, ...details } = (e.details ?? {}) as Record<string, unknown>;
  void _drop;
  return JSON.stringify({ code: e.code, message: e.message, ...(Object.keys(details).length ? { details } : {}) });
}

const toolError = (id: string | number, text: string): McpReply => rpcResult(id, { content: [{ type: 'text', text }], isError: true });

/** Una petición JSON-RPC ya parseada ⇒ la respuesta. Nunca lanza: lo inesperado es `-32603` genérico (sin traza ni argumentos). */
export async function handleMcpMessage(msg: unknown, deps: McpDeps, onInternal?: (e: unknown) => void): Promise<McpReply & { method?: string; tool?: string }> {
  if (typeof msg !== 'object' || msg === null || Array.isArray(msg)) return rpcError(null, JSONRPC.INVALID_REQUEST, 'Invalid Request');
  const m = msg as Record<string, unknown>;
  const hasId = m.id !== undefined;
  const idOk = typeof m.id === 'string' || (typeof m.id === 'number' && Number.isFinite(m.id));
  if (m.jsonrpc !== '2.0' || typeof m.method !== 'string' || (hasId && !idOk) || (m.params !== undefined && (typeof m.params !== 'object' || m.params === null || Array.isArray(m.params)))) {
    return rpcError(hasId && idOk ? (m.id as string | number) : null, JSONRPC.INVALID_REQUEST, 'Invalid Request');
  }
  const method = m.method;
  const params = (m.params ?? {}) as Record<string, unknown>;

  if (method.startsWith('notifications/')) {
    if (hasId) return rpcError(m.id as string | number, JSONRPC.INVALID_REQUEST, 'Invalid Request');
    return { status: 202, method };
  }
  // Una petición sin `id` que no es notificación no tiene a quién responder: se rechaza (nunca se ejecuta).
  if (!hasId) return rpcError(null, JSONRPC.INVALID_REQUEST, 'Invalid Request');
  const { id } = m as unknown as RpcId;

  try {
    switch (method) {
      case 'initialize': {
        const v = params.protocolVersion;
        const protocolVersion = typeof v === 'string' && (MCP_SUPPORTED_VERSIONS as readonly string[]).includes(v) ? v : MCP_DEFAULT_VERSION;
        return {
          ...rpcResult(id, {
            protocolVersion,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
            instructions: MCP_INSTRUCTIONS,
          }),
          method,
        };
      }
      case 'ping':
        return { ...rpcResult(id, {}), method };
      case 'tools/list':
        return { ...rpcResult(id, { tools: toolList() }), method };
      case 'tools/call': {
        const name = params.name;
        const tool = typeof name === 'string' ? TOOLS.find((t) => t.name === name) : undefined;
        if (!tool) return { ...rpcError(id, JSONRPC.INVALID_PARAMS, 'Unknown tool'), method };
        const extra = Object.keys(params).filter((k) => k !== 'name' && k !== 'arguments' && k !== '_meta');
        if (extra.length) return { ...rpcError(id, JSONRPC.INVALID_PARAMS, `Invalid params: unknown field ${extra[0]}`), method, tool: tool.name };
        const v = validateToolArgs(tool, params.arguments);
        if (!v.ok) return { ...rpcError(id, JSONRPC.INVALID_PARAMS, `Invalid params: ${v.message}`), method, tool: tool.name };
        try {
          const out = await deps.callTool(tool.name, v.args);
          const text = JSON.stringify(out);
          if (Buffer.byteLength(text, 'utf8') > MCP_MAX_RESULT_BYTES) {
            const ask = tool.name === 'inventario' || tool.name === 'demanda' ? 'ask for a smaller limit' : tool.name === 'ventas_detalle' ? 'ask for a smaller limit or a shorter period' : 'ask for a shorter period';
            return { ...toolError(id, JSON.stringify({ code: 'VALIDATION_ERROR', message: `result too large; ${ask}` })), method, tool: tool.name };
          }
          return { ...rpcResult(id, { content: [{ type: 'text', text }], isError: false }), method, tool: tool.name };
        } catch (e) {
          if (e instanceof BusinessException && e.getStatus() >= 400 && e.getStatus() < 500) return { ...toolError(id, businessErrorText(e)), method, tool: tool.name };
          throw e;
        }
      }
      default:
        return { ...rpcError(id, JSONRPC.METHOD_NOT_FOUND, 'Method not found'), method };
    }
  } catch (e) {
    onInternal?.(e);
    return { ...rpcError(id, JSONRPC.INTERNAL, 'Internal error'), method };
  }
}

// ── HTTP: Origin (anti DNS-rebinding) ─────────────────────────────────────────────────────────────────────────────────────────
/** Claude llama servidor a servidor y NO manda `Origin`. Si viene, solo `claude.ai`, `claude.com` o `*.anthropic.com` (https). */
export function isAllowedMcpOrigin(origin: string | undefined): boolean {
  if (origin === undefined) return true;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.port !== '' || u.origin !== origin) return false;
  const h = u.hostname.toLowerCase();
  return h === 'claude.ai' || h === 'claude.com' || h.endsWith('.anthropic.com');
}
