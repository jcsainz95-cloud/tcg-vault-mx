/**
 * buy-reference.ts — §CONSOLAS-ANCLA regla 1, «un lector»: la referencia de COMPRA (mercado topado por el ancla de `PriceEvidence`) que leen la
 * compra a clientes (`buylist`) y los paneles del dueño (`pricing`, `inventory`). Movido de `buylist.service.ts` con el mismo cuerpo.
 */
import type { Finish } from '@prisma/client';
import { usdToMxnCents } from '../../common/money';
import type { EvidenceInfo, PriceEvidenceService } from './price-evidence.service';
import type { PricingService } from './pricing.service';

export interface BuyReferenceDeps {
  /** Ausente solo en los unitarios que construyen a mano: sin él, todo queda como antes de la evidencia. */
  evidence?: PriceEvidenceService;
  pricing: Pick<PricingService, 'fxSnapshotSafe'>;
}

/** §EVIDENCIA-L4: la evidencia de compra de una petición, leída en lote. `read` lanza si la lectura falló; `fx` se resuelve una sola vez. */
export interface BuyEvidence {
  read(cardId: string, finish: Finish, cardProductId: string | null): EvidenceInfo | null;
  fx(): Promise<{ rate: number; bufferPct: number } | null>;
  /** Regla 7: esta lectura rigió en `on` (hubo lector, o fallar lanza en cada `read`). Lo dice el lector, no el modo vigente. */
  anchored: boolean;
}

export interface BuyRef {
  referenceMxnCents: number | null;
  /** La evidencia no se pudo comprobar (ilegible o sin tipo de cambio). */
  unpriceable: boolean;
  /** Sin referencia comprobada: el llamador apaga el bounty (sin mercado se pagaría entero). */
  bountyPaused: boolean;
}

/**
 * §PRECIO-EVIDENCIA PE-5/PE-6 — la referencia de compra de una fila `sin_respaldo`/`sin_verificar` (modo `on`) nunca pasa del ANCLA DE COMPRA
 * (min(mid, mediana de ventas NM 90 d si hay ≥ 3)), y sin señal creíble (sin mid y < 3 ventas) NO hay oferta (`null` ⇒ sin cotización). Las demás filas, intactas.
 * §EVIDENCIA-FALLA PE-16: evidencia ilegible, o con evidencia y sin tipo de cambio ⇒ referencia `null` y `unpriceable`: no se toca la cola de precios
 * pendientes. §EVIDENCIA-L4 4b: evidencia legible sin ancla ⇒ referencia `null` (no `unpriceable`). En ambos casos `bountyPaused`: el llamador apaga el
 * bounty (sin mercado se pagaría entero). El precio de compra a mano sí se ofrece.
 */
export async function evidenceBuyRef(
  deps: BuyReferenceDeps,
  evidence: BuyEvidence,
  card: { id: string },
  f: Finish,
  cardProductId: string | null,
  productType: string,
  referenceMxnCents: number | null,
): Promise<BuyRef> {
  const asIs = { referenceMxnCents, unpriceable: false, bountyPaused: false };
  if (!deps.evidence || productType !== 'raw') return asIs;
  const unpriceable = { referenceMxnCents: null, unpriceable: true, bountyPaused: true };
  try {
    const info = evidence.read(card.id, f, cardProductId);
    if (!info) return asIs;
    if (info.buyAnchorUsdCents == null) return { referenceMxnCents: null, unpriceable: false, bountyPaused: true };
    const fx = await evidence.fx();
    if (!fx) return unpriceable;
    const anchorMxn = usdToMxnCents(info.buyAnchorUsdCents, fx.rate, fx.bufferPct);
    return { referenceMxnCents: referenceMxnCents == null ? anchorMxn : Math.min(referenceMxnCents, anchorMxn), unpriceable: false, bountyPaused: false };
  } catch (e) {
    await deps.evidence.signalUnreadable('compra', e);
    return unpriceable;
  }
}

/**
 * §EVIDENCIA-L4 — UNA lectura de evidencia por petición para todas las líneas, versiones y bounties de estas cartas. Fuera de `on` no lee nada. Si la
 * lectura falla, el error se guarda y lo lanza cada `read`: toda la petición falla cerrada (PE-16).
 */
export async function loadBuyEvidence(deps: BuyReferenceDeps, cardIds: readonly string[]): Promise<BuyEvidence> {
  let fx: Promise<{ rate: number; bufferPct: number } | null> | undefined;
  const fxOnce = () => (fx ??= deps.pricing.fxSnapshotSafe());
  const none: BuyEvidence = { read: () => null, fx: fxOnce, anchored: false };
  if (!deps.evidence) return none;
  try {
    const reader = await deps.evidence.readerForCards(cardIds);
    if (!reader) return none;
    return { read: (cardId, finish, cardProductId) => (cardProductId != null ? reader.product(cardProductId, finish) : reader.variant(cardId, finish)), fx: fxOnce, anchored: true };
  } catch (e) {
    return {
      read: () => {
        throw e;
      },
      fx: fxOnce,
      anchored: true,
    };
  }
}

/** §CONSOLAS-ANCLA regla 2: la referencia de compra de UNA variante para la cara de compra de un panel. */
export interface ConsoleBuyRef {
  referenceMxnCents: number | null;
  /** Sin precio comprobado (sin ancla, ilegible o sin tipo de cambio): compra sin mercado y bounty en pausa. */
  paused: boolean;
}

export type ConsoleBuyRefOf = ((
  variant: { cardId: string; finish: Finish; productType: string; cardProductId?: string | null },
  market: { status: string; referenceMxnCents?: number | null } | null | undefined,
) => Promise<ConsoleBuyRef | undefined>) & {
  /** Esta lectura rige (`on`). Fuera de `on`, cada llamada devuelve `undefined`. */
  active: boolean;
};

/**
 * §CONSOLAS-ANCLA regla 4 — UNA lectura en lote por petición para un panel. `undefined` = fuera de `on`: el panel compone como antes
 * (mismas cifras y mismas claves). Misma llave y mismo cuerpo que la cotización (`evidenceBuyRef`); `cardProductId` = producto interno.
 */
export async function loadConsoleBuyRefs(deps: BuyReferenceDeps, cardIds: readonly string[]): Promise<ConsoleBuyRefOf> {
  const evidence = await loadBuyEvidence(deps, cardIds);
  const refOf = async (v: Parameters<ConsoleBuyRefOf>[0], market: Parameters<ConsoleBuyRefOf>[1]): Promise<ConsoleBuyRef | undefined> => {
    if (!evidence.anchored) return undefined;
    const raw = market?.status === 'priced' && market.referenceMxnCents != null ? market.referenceMxnCents : null;
    const r = await evidenceBuyRef(deps, evidence, { id: v.cardId }, v.finish, v.cardProductId ?? null, v.productType, raw);
    return { referenceMxnCents: r.referenceMxnCents, paused: r.bountyPaused };
  };
  return Object.assign(refOf, { active: evidence.anchored });
}
