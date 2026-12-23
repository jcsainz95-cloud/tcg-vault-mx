/**
 * lectura-compras.ts — 🔒 §LECTURA-2 lote D (API_CONTRACT_LECTURA_2D §2-§3): lo PURO de `compras`. Clasifica cada solicitud de venta
 * en UN grupo y motivo, y acumula montos por grupo y por estado. Las reglas de dinero son las del panel (`isPayableSellRequestWithItems`,
 * `projectPayoutNetCents`, `hasLivePendingRevision`, `agreedPriceCentsOf`): aquí no se copia ninguna. ⛔ Nada de lo que sale identifica a
 * nadie: `userId` solo se usa para contar vendedores distintos (`pocosVendedores`).
 */
import { SellRequestStatus, type BuyDecision, type SellDeliveryMode, type SellItemRejectionCode, type SellItemRevisionState, type SellItemStatus, type SellOfferState } from '@prisma/client';
import { toMexicoCityDateKey } from '../../common/business-days';
import { isPayableSellRequestWithItems, isTerminalSellRequestStatus } from '../../common/sell-request-states';
import { agreedPriceCentsOf } from '../buylist/buylist-flujo-dto';
import { hasLivePendingRevision, projectPayoutNetCents } from '../buylist/buylist-payout';

export interface ComprasLine {
  id: string;
  itemStatus: SellItemStatus;
  rejectionCode: SellItemRejectionCode | null;
  revisionState: SellItemRevisionState | null;
  revisionProposedAt: Date | null;
  revisedPriceCents: number | null;
  approvedPriceCents: number | null;
  quotedPriceCents: number | null;
  marketMxnCents: number | null;
  offerDecision: BuyDecision | null;
  offeredPriceCents: number | null;
  offerMarketMxnCents: number | null;
}

export interface ComprasRequest {
  userId: string;
  status: SellRequestStatus;
  createdAt: Date;
  quotedTotalCents: number;
  approvedTotalCents: number | null;
  offerState: SellOfferState | null;
  offerSentAt: Date | null;
  offerGrossCents: number | null;
  offerNetCents: number | null;
  offerShippingFeeCents: number | null;
  offerIssueClockStartedAt: Date | null;
  payoutNetCents: number | null;
  adjustmentSentAt: Date | null;
  receivedAt: Date | null;
  verifiedAt: Date | null;
  approvedAt: Date | null;
  acceptedAt: Date | null;
  personaMarkedAt: Date | null;
  sellerShippedDeclaredAt: Date | null;
  guideSentAt: Date | null;
  shipmentConfirmedAt: Date | null;
  deliveryMode: SellDeliveryMode;
  items: ComprasLine[];
}

/** Los 6 grupos con sus motivos, en el orden en que salen. */
export const COMPRAS_GRUPOS = {
  sin_compra: ['rechazada', 'abandonada', 'expirada'],
  pagadas: ['pagada'],
  cliente: ['por_responder_cambio', 'por_aceptar', 'por_entregar_en_persona', 'por_enviar'],
  por_pagar: ['por_pagar'],
  tienda: ['por_ofertar', 'por_mandar_guia', 'por_revisar'],
  en_camino: ['aviso_de_envio', 'en_transito'],
} as const;
export type ComprasGrupo = keyof typeof COMPRAS_GRUPOS;
export type ComprasMotivo = (typeof COMPRAS_GRUPOS)[ComprasGrupo][number];
/** Motivos cerrados: sin antigüedad. */
const CERRADOS: readonly ComprasGrupo[] = ['sin_compra', 'pagadas'];

/** Primer día (México) de la ventana de cerradas: día 1 de hace 11 meses (12 meses con el actual). */
export function cerradasDesdeOf(now: Date): string {
  const [y, m] = toMexicoCityDateKey(now).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 - 11, 1)).toISOString().slice(0, 10);
}

interface Clase {
  grupo: ComprasGrupo;
  motivo: ComprasMotivo;
  /** Desde cuándo se debe la respuesta; `null` = motivo cerrado. */
  desde: Date | null;
}

/** §2: gana la primera fila que case. Fecha ausente ⇒ `createdAt`. */
export function classifyCompra(r: ComprasRequest): Clase {
  const open = (grupo: ComprasGrupo, motivo: ComprasMotivo, since: Date | null): Clase => ({ grupo, motivo, desde: since ?? r.createdAt });
  if (r.status === 'pagada') return { grupo: 'pagadas', motivo: 'pagada', desde: null };
  if (isTerminalSellRequestStatus(r.status)) return { grupo: 'sin_compra', motivo: r.status as ComprasMotivo, desde: null };

  const live = r.items.filter(hasLivePendingRevision);
  const adjust = r.status === 'verificacion' || r.status === 'aprobada' ? r.adjustmentSentAt : null;
  if (live.length > 0 || adjust != null) {
    const proposals = [adjust, ...live.map((i) => i.revisionProposedAt)].filter((d): d is Date => d != null);
    return open('cliente', 'por_responder_cambio', proposals.length ? new Date(Math.min(...proposals.map((d) => d.getTime()))) : null);
  }
  if (r.status === 'aprobada' || isPayableSellRequestWithItems(r, r.items)) return open('por_pagar', 'por_pagar', r.approvedAt ?? r.verifiedAt);
  if (r.status === 'cotizada') return open('tienda', 'por_ofertar', r.offerIssueClockStartedAt);
  if (r.status === 'ofertada') return open('cliente', 'por_aceptar', r.offerSentAt);
  if (r.status === 'aceptada') {
    if (r.deliveryMode === 'in_person') {
      const marks = [r.acceptedAt, r.personaMarkedAt].filter((d): d is Date => d != null);
      return open('cliente', 'por_entregar_en_persona', marks.length ? new Date(Math.max(...marks.map((d) => d.getTime()))) : null);
    }
    if (r.sellerShippedDeclaredAt != null) return open('en_camino', 'aviso_de_envio', r.sellerShippedDeclaredAt);
    if (r.guideSentAt == null) return open('tienda', 'por_mandar_guia', r.acceptedAt);
    return open('cliente', 'por_enviar', r.guideSentAt);
  }
  if (r.status === 'en_transito') return open('en_camino', 'en_transito', r.shipmentConfirmedAt);
  // `recibida`, y `verificacion` NO pagable.
  return open('tienda', 'por_revisar', r.receivedAt);
}

/** Cifras de UNA solicitud, listas para sumar a su grupo y a su estado. */
interface Cifras {
  userId: string;
  cotizado: number;
  oferta: { bruto: number; neto: number } | null;
  porPagar: number | null;
  pagado: number | null;
  pagadaSinMonto: boolean;
  razonCotizado: { precio: number; mercado: number };
  razonOferta: { precio: number; mercado: number };
  lineasSinMercado: number;
}

/** Una línea entra a una razón solo con precio y mercado > 0 de ESA razón. Devuelve `true` si tiene precio y le falta el mercado. */
function addRazon(into: { precio: number; mercado: number }, price: number | null, market: number | null): boolean {
  if (price == null || price <= 0) return false;
  if (market == null || market <= 0) return true;
  into.precio += price;
  into.mercado += market;
  return false;
}

function cifrasOf(r: ComprasRequest, grupo: ComprasGrupo): Cifras {
  const oferta = r.offerState === 'sent' && r.offerGrossCents != null ? { bruto: r.offerGrossCents, neto: r.offerNetCents ?? 0 } : null;
  const pagada = r.status === 'pagada';
  const razonCotizado = { precio: 0, mercado: 0 };
  const razonOferta = { precio: 0, mercado: 0 };
  let lineasSinMercado = 0;
  for (const i of r.items) {
    const sinCotizado = addRazon(razonCotizado, i.quotedPriceCents, i.marketMxnCents);
    let sinOferta = false;
    const accepted = i.itemStatus !== 'rechazada' && i.rejectionCode !== 'not_received';
    if (oferta && i.offerDecision === 'buy' && (!pagada || accepted)) {
      sinOferta = addRazon(razonOferta, pagada ? agreedPriceCentsOf(i) : i.offeredPriceCents, i.offerMarketMxnCents);
    }
    if (sinCotizado || sinOferta) lineasSinMercado += 1;
  }
  return {
    userId: r.userId,
    cotizado: r.quotedTotalCents,
    oferta,
    porPagar: grupo === 'por_pagar' ? projectPayoutNetCents({ lines: r.items, offerShippingFeeCents: r.offerShippingFeeCents, legacy: r }).netCents : null,
    pagado: pagada ? r.payoutNetCents : null,
    pagadaSinMonto: pagada && r.payoutNetCents == null,
    razonCotizado,
    razonOferta,
    lineasSinMercado,
  };
}

const FIGURAS = ['fila', 'cotizado', 'oferta', 'porPagar', 'pagado', 'sinMonto', 'pctCotizado', 'pctOferta', 'sinMercado'] as const;
type Figura = (typeof FIGURAS)[number];

/** El bloque `…dinero` de una fila. `conPorPagar`/`conPagado`: en las filas donde el campo no aplica sale `null`. */
class Dinero {
  solicitudes = 0;
  private cotizado = 0;
  private conOferta = 0;
  private bruto = 0;
  private neto = 0;
  private porPagar = 0;
  private pagado = 0;
  private sinMonto = 0;
  private readonly qt = { precio: 0, mercado: 0 };
  private readonly of = { precio: 0, mercado: 0 };
  private sinMercado = 0;
  /** Vendedores distintos detrás de cada cifra; basta saber si son 0, 1-2 o más. */
  private readonly vendedores = new Map<Figura, Set<string>>(FIGURAS.map((f) => [f, new Set<string>()]));

  constructor(
    private readonly conPorPagar: boolean,
    private readonly conPagado: boolean,
  ) {}

  private seen(f: Figura, userId: string) {
    const set = this.vendedores.get(f)!;
    if (set.size < 3) set.add(userId);
  }

  add(c: Cifras) {
    this.solicitudes += 1;
    this.seen('fila', c.userId);
    this.cotizado += c.cotizado;
    if (c.cotizado > 0) this.seen('cotizado', c.userId);
    if (c.oferta) {
      this.conOferta += 1;
      this.bruto += c.oferta.bruto;
      this.neto += c.oferta.neto;
      this.seen('oferta', c.userId);
    }
    if (c.porPagar != null) {
      this.porPagar += c.porPagar;
      if (c.porPagar > 0) this.seen('porPagar', c.userId);
    }
    if (c.pagado != null) {
      this.pagado += c.pagado;
      if (c.pagado > 0) this.seen('pagado', c.userId);
    }
    if (c.pagadaSinMonto) {
      this.sinMonto += 1;
      this.seen('sinMonto', c.userId);
    }
    for (const [from, into, f] of [[c.razonCotizado, this.qt, 'pctCotizado'], [c.razonOferta, this.of, 'pctOferta']] as const) {
      into.precio += from.precio;
      into.mercado += from.mercado;
      if (from.mercado > 0) this.seen(f, c.userId);
    }
    this.sinMercado += c.lineasSinMercado;
    if (c.lineasSinMercado > 0) this.seen('sinMercado', c.userId);
  }

  out() {
    const bps = (r: { precio: number; mercado: number }) => (r.mercado > 0 ? Math.round((r.precio * 10_000) / r.mercado) : null);
    return {
      cotizadoCents: this.cotizado,
      conOferta: this.conOferta,
      ofrecidoBrutoCents: this.bruto,
      ofrecidoNetoCents: this.neto,
      porPagarCents: this.conPorPagar ? this.porPagar : null,
      pagadoCents: this.conPagado ? this.pagado : null,
      pagadasSinMonto: this.sinMonto,
      pctCotizadoBps: bps(this.qt),
      pctOfertaBps: bps(this.of),
      lineasSinMercado: this.sinMercado,
      pocosVendedores: [...this.vendedores.values()].some((s) => s.size === 1 || s.size === 2),
    };
  }
}

const tramo = (dias: number) => (dias <= 2 ? 'd0a2' : dias <= 7 ? 'd3a7' : dias <= 14 ? 'd8a14' : 'd15omas');
const dayNumber = (d: Date) => Date.parse(`${toMexicoCityDateKey(d)}T00:00:00.000Z`) / 86_400_000;

/** Acumula solicitud por solicitud (se leen por lotes) y arma la salida de §2. */
export class ComprasAcumulador {
  private readonly hoy: number;
  private readonly grupos = new Map<ComprasGrupo, Dinero>();
  private readonly estados = new Map<SellRequestStatus, Dinero>();
  private readonly motivos = new Map<ComprasMotivo, { solicitudes: number; antiguedad: { d0a2: number; d3a7: number; d8a14: number; d15omas: number } }>();

  constructor(private readonly now: Date) {
    this.hoy = dayNumber(now);
    for (const [g, motivos] of Object.entries(COMPRAS_GRUPOS) as [ComprasGrupo, readonly ComprasMotivo[]][]) {
      this.grupos.set(g, new Dinero(g === 'por_pagar', g === 'pagadas'));
      for (const m of motivos) this.motivos.set(m, { solicitudes: 0, antiguedad: { d0a2: 0, d3a7: 0, d8a14: 0, d15omas: 0 } });
    }
    for (const s of Object.values(SellRequestStatus)) this.estados.set(s, new Dinero(s === 'verificacion' || s === 'aprobada', s === 'pagada'));
  }

  add(r: ComprasRequest) {
    const { grupo, motivo, desde } = classifyCompra(r);
    const cifras = cifrasOf(r, grupo);
    this.grupos.get(grupo)!.add(cifras);
    this.estados.get(r.status)!.add(cifras);
    const m = this.motivos.get(motivo)!;
    m.solicitudes += 1;
    if (desde) m.antiguedad[tramo(Math.max(0, this.hoy - dayNumber(desde)))] += 1;
  }

  out() {
    return {
      calculadoEn: this.now.toISOString(),
      cerradasDesde: cerradasDesdeOf(this.now),
      grupos: [...this.grupos].map(([grupo, d]) => ({
        grupo,
        solicitudes: d.solicitudes,
        motivos: COMPRAS_GRUPOS[grupo].map((motivo: ComprasMotivo) => {
          const m = this.motivos.get(motivo)!;
          return { motivo, solicitudes: m.solicitudes, ...(CERRADOS.includes(grupo) ? {} : { antiguedad: m.antiguedad }) };
        }),
        ...d.out(),
      })),
      porEstado: [...this.estados].map(([estado, d]) => ({ estado, solicitudes: d.solicitudes, ...d.out() })),
    };
  }
}
