/**
 * money.ts — Funciones puras de dinero (centavos MXN). Sin dependencias de infra.
 * Fuente de verdad: ARCHITECTURE.md §5.1 (checkout, IVA, fee gross-up) y §10.1 (markup).
 *
 * Toda cantidad es un entero de centavos MXN. No se usan floats para persistir dinero.
 */
// v2.0 (P-48, §4.36): LA CURVA. La matemática pura (interpolación, redondeo, invariantes, guardarraíl
// y predicado de bounty) vive en `common/pricing-curve.ts`; aquí solo se le aplican las PRECEDENCIAS
// de §4.36.6 y el clamp de persistencia (BE-27). Dirección de dependencia ÚNICA: money.ts →
// pricing-curve.ts (nunca al revés), para que no haya ciclo.
import {
  PricingCurve,
  resolveBuyFromCurve,
  resolveSaleFromCurve,
  isBountyEffective,
} from './pricing-curve';
import type { PriceBasis } from './pricing-curve';
// v1.64-iva-inclusive (§4.44.j): SOLO el tipo del enum de Prisma. `import type` ⇒ no hay import en
// runtime ⇒ `money.ts` sigue siendo funciones puras sin dependencias de infra. Se importa en vez de
// re-declarar la unión de strings A PROPÓSITO: así, el día que el enum del esquema cambie, esto no
// compila en vez de aceptar en silencio un valor que la columna ya no admite.
import type { FeeConvention, PriceConvention } from '@prisma/client';

/**
 * §4.36.7a — los CINCO valores LOCKED de PROJECT §N.7. Se DEFINE en `pricing-curve.ts` (que no importa
 * nada de aquí) y se re-exporta desde `money.ts` porque es el tipo de retorno de las dos funciones de
 * dinero. UNA sola definición, dos puertas de importación.
 */
export type { PriceBasis };

/**
 * BE-27 (money-safety): techo Int32 de Postgres. Toda columna `*Cents` persistible es `Int`, cuyo
 * máximo es 2_147_483_647. Un importe calculado por encima (p. ej. `pct × market` con un market/rate
 * enorme, o un `fixed` grande que se coló) desbordaría la columna y lanzaría al persistir (excepción
 * Prisma = DoS). `clampCents` ACOTA el valor FINAL ya calculado a [?, MAX_CENTS] SIN cambiar la
 * matemática ni el redondeo previos; `null` se respeta tal cual (pendiente, no se clava a 0).
 */
export const MAX_CENTS = 2_147_483_647;

/**
 * Acota un importe UNITARIO en centavos al techo Int32 (BE-27). No toca el redondeo; solo la cota
 * superior.
 *
 * MS-3 (decisión, Opción A): esta función se queda PURA a propósito — `money.ts` es "sin dependencias
 * de infra", así que NO lleva logging. La SEÑAL FUERTE de un importe fuera de rango vive en dos lugares
 * visibles y accionables: (1) los validadores de settings rechazan `fixed > FIXED_CENTS_MAX` en la
 * puerta de configuración, y (2) `grossUpTotal` **LANZA** cuando el AGREGADO excede `MAX_CENTS`
 * (mapeado a `AMOUNT_TOO_LARGE`). Con config legítima este clamp unitario NO debería dispararse nunca;
 * es una red de última instancia para que un unitario aberrante no desborde por sí solo antes de que el
 * agregado lo delate. Si en el futuro se quiere telemetría del recorte, la emite el caller que persiste
 * (fuera de este módulo puro), no `clampCents`.
 */
export function clampCents(n: number): number {
  return n > MAX_CENTS ? MAX_CENTS : n;
}

export interface StripeFeeConfig {
  /** Tarifa porcentual de Stripe como fracción (ej. 0.036 = 3.6%). */
  stripePct: number;
  /** Tarifa fija de Stripe en centavos (ej. 300 = MX$3.00). */
  stripeFixedCents: number;
  /**
   * C1: IVA (fracción) que Stripe MX cobra SOBRE su comisión (ej. 0.16 = 16%).
   * En México Stripe factura su comisión con IVA, así que la deducción real es
   * `(1 + stripeFeeIvaPct) × (pct × total + fija)`. El gross-up debe cubrirlo para
   * que la plataforma netee íntegro `base`. Dial `stripe_fee_iva_pct` (default 0.16).
   */
  stripeFeeIvaPct: number;
}

/**
 * @deprecated v1.13-sales-pricing (§4.14d): reemplazada por `computeSalePriceForRarity` (precio de
 * venta por rareza). Se conserva como palanca de ROLLBACK del markup GLOBAL único; el retiro
 * definitivo (junto con el dial SALES_MARKUP_PCT) es follow-up del humano (decisión abierta v1.13-3).
 *
 * Precio de venta = round(referencia × (1 + markup%)). ARCHITECTURE §10.1.
 * El "valor de mercado" mostrado sigue siendo la referencia; esto es el precio cobrado.
 */
export function computeSalePriceCents(referenceMxnCents: number, salesMarkupPct: number): number {
  return clampCents(Math.round(referenceMxnCents * (1 + salesMarkupPct / 100)));
}

/**
 * Costo de aportación en especie = round(referencia × pct/100). PROJECT criterio 28.
 */
export function computeAportacionCostCents(referenceMxnCents: number, aportacionPct: number): number {
  return clampCents(Math.round(referenceMxnCents * (aportacionPct / 100)));
}

/**
 * v2.0 (P-48, §4.36.4) — **BLOQUE DE REGLAS RETIRADO SIN RESIDUOS** (criterio 96).
 *
 * Aquí vivían `quoteAcquisition`, `quoteAcquisitionForFinish`, `computeSalePriceForRarity`,
 * `applyRule`, `resolveRuleForFinish`, `resolveTwoAxisRule`, `ruleKeyCandidates`, `finishRuleFor`,
 * `lookupRarityRule`, `toPriceRuleSet`, `buildEffectiveRuleSet`, `isPriceRuleSet`, `isTieredRuleSet`,
 * `isHoloRarity`, `isPremiumRarity` y los tipos `BuylistRule`/`SalesRule`/`PriceRuleSet`/
 * `TieredRuleSet` con sus modos `fixed`/`pct`.
 *
 * **Se retiran del todo**, no se deprecan: el `mode:'fixed'` documentado como PISO pero implementado
 * como PRECIO ABSOLUTO fue la causa raíz de P-48 (cartas publicadas a MX$1.31 con un piso de MX$15), y
 * el eje de ACABADO que no consultaba la regla de la rareza fue la otra mitad. Dejarlos «por si acaso»
 * sería dejar en pie la complejidad que produjo el error. Los sustituye **UNA curva por eje**
 * (`computeSalePriceFromCurve` / `quoteAcquisitionFromCurve`, abajo), donde no hay reglas que
 * resolver, no hay ejes que se pisen y no hay rarezas sin mapear.
 *
 * `VariantPriceControls` SOBREVIVE (la fila M-30 sigue siendo el peldaño de override/bounty).
 */

/**
 * v1.6-finish — el ACABADO sigue siendo la IDENTIDAD de la variante (§4.36.10): inventario,
 * overrides, bounties, `availableFinishes`, ficha y bóveda siguen siendo por acabado, y sigue
 * eligiendo DE QUÉ VARIANTE se lee el mercado. Lo ÚNICO que perdió en v2.0 es tener regla de precio
 * propia.
 */
export type Finish = 'normal' | 'reverse_holo' | 'holofoil' | 'first_edition_holofoil' | 'first_edition';

/**
 * **H-1, EL PREDICADO** (v2.1.4, §4.36.6 / E5-bis) — «presente ⇔ `> 0`», en UN solo cuerpo.
 *
 * La doctrina existía desde v1.24 y estaba bien resuelta para los overrides de **variante** (M-30) y
 * para el **sellado**… pero el **peldaño 1** de la precedencia —el `listPriceCents` POR PIEZA— no la
 * heredó, y el `> 0` se repetía a mano seam por seam. Resultado: `orders` exigía `> 0` y otros cinco
 * sitios solo `!= null`, así que un `listPriceCents = 0` se comportaba **distinto en cada superficie**
 * (el checkout cobraba la curva; storefront, binder y publicación lo daban por presente y resolvían a
 * `0` ⇒ no vendible). **Repetir el `> 0` a mano en seis sitios es literalmente cómo se llegó al
 * hueco**, así que ahora hay un predicado y los seis lo llaman.
 */
export function isPresentAmount(cents: number | null | undefined): cents is number {
  return cents != null && cents > 0;
}

/**
 * H-1 en el **peldaño 1** de la precedencia de venta: ¿esta pieza trae override manual POR PIEZA?
 *
 * `<= 0` ⇒ **AUSENTE** ⇒ cae al siguiente peldaño (variante → curva), que es lo que `orders` ya hacía
 * y lo que H-1 dice para los otros dos niveles. La alternativa («`0` = presente e inválido ⇒
 * `PRICE_PENDING`») se DESCARTA: escondría inventario por un accidente de captura. Con §N.0: que una
 * pieza quede priceada por curva —quizá más cara de lo que alguien tecleó— es el error RECUPERABLE;
 * que quede invisible o se venda en `0` es el irrecuperable.
 */
export function hasManualPrice<T extends { listPriceCents?: number | null }>(
  item: T,
): item is T & { listPriceCents: number } {
  return isPresentAmount(item.listPriceCents);
}

/**
 * Primer monto PRESENTE (H-1) de una cadena de candidatos, o `null` si ninguno lo está. Es el `??` de
 * la precedencia, pero con la semántica correcta: `??` solo salta `null`/`undefined`, así que un `0`
 * lo cortocircuitaba y **enmascaraba el siguiente peldaño** (ese era el bug de `inventory:2211`, donde
 * un `listPriceCents = 0` tapaba el `sellOverrideCents` de la variante).
 */
export function firstPresentAmount(...candidates: (number | null | undefined)[]): number | null {
  for (const c of candidates) if (isPresentAmount(c)) return c;
  return null;
}

/**
 * v1.28 (P-18/P-22, §4.26a/M-30) — CONTROLES por variante para los resolvers de precedencia. Es la
 * proyección relevante de una fila `VariantPriceOverride` (o `null`/omitido = SIN fila).
 *
 * REGLA money-safe de presencia (misma doctrina H-1 del sellado): un override/bounty se considera
 * PRESENTE solo si su monto es `> 0`. Un `<= 0` es input degenerado (las validaciones del write lo
 * rechazan; si se coló, se trata como AUSENTE — jamás se cobra/ofrece $0 por un dato corrupto).
 */
export interface VariantPriceControls {
  sellOverrideCents?: number | null;
  buyOverrideCents?: number | null;
  bountyEnabled?: boolean;
  bountyPriceCents?: number | null;
}


// ============================================================================
// v2.0 (P-48, §4.36.2/§4.36.6) — PRECIO PURO POR VALOR DE MERCADO: las DOS funciones de dinero.
//
// SUSTITUYEN (en E8 se BORRA lo viejo): applyRule, resolveRuleForFinish, resolveTwoAxisRule,
// ruleKeyCandidates, finishRuleFor, lookupRarityRule, toPriceRuleSet, buildEffectiveRuleSet,
// isPriceRuleSet, isTieredRuleSet, quoteAcquisitionForFinish, computeSalePriceForRarity e
// isPremiumRarity/PREMIUM_RARITY_PATTERNS.
//
// NI `rarity` NI `finish` SON PARÁMETROS — es el criterio 84 hecho tipo: *no se puede* consultar la
// rareza desde el pricing porque NO ESTÁ EN LA FIRMA. El acabado sigue determinando DE QUÉ VARIANTE se
// lee el mercado (`getReference(cardId, productType, gradeKey, finish)`), pero eso ocurre ANTES, en la
// capa de servicio.
// ============================================================================

/** Resultado de dinero de la curva, con la señal server-side de QUÉ lo determinó. */
export interface CurvePriceResult {
  /** `null` ⇔ `basis === 'pending'`. JAMÁS MX$0 ni un precio inventado. */
  priceCents: number | null;
  basis: PriceBasis;
  /**
   * El mercado que ENTRÓ al cálculo, CRUDO en centavos (instrumentación §4.36.7c). Es passthrough
   * honesto del insumo: `null` cuando no había referencia (aunque un override/bounty haya fijado el
   * monto). Jamás un 0 inventado.
   */
  marketMxnCents: number | null;
  /**
   * Lo que da LA CURVA hoy para ese mercado, INDEPENDIENTEMENTE de qué peldaño ganó. Dos consumidores
   * lo necesitan y por eso se devuelve en vez de recalcularse: (1) la REVALIDACIÓN DEL BOUNTY
   * (§4.36.6 — un bounty por debajo o igual de esto deja de ser bounty) y (2) el `suggestedCents` de
   * la consola del binder. `null` = la curva no resuelve (sin mercado).
   */
  curveQuoteCents: number | null;
}

/**
 * VENTA (§4.36.6). Precedencia NORMATIVA:
 *   1. `InventoryItem.listPriceCents` (POR PIEZA) → la aplican los CALLERS antes de llamar aquí
 *      (la intención más específica gana); su basis también es `override`.
 *   2. `sellOverrideCents` (variante, M-30) → `override`. **ABSOLUTO**: puede quedar POR DEBAJO de la
 *      curva —decisión deliberada del admin— y NO se convierte en piso. PROHIBIDO envolverlo en un
 *      `max(...)` con la curva: sería reintroducir en espejo el bug que este cambio cierra.
 *   3. CURVA `redondeo↑(max(piso, mercado × markup(mercado)))` → `market` | `floor`.
 *   4. sin resolver → `pending` (no se publica; el guardarraíl y la cola los aplica el servicio).
 */
export function computeSalePriceFromCurve(
  marketMxnCents: number | null,
  curve: PricingCurve,
  controls?: VariantPriceControls | null,
): CurvePriceResult {
  const fromCurve = resolveSaleFromCurve(marketMxnCents, curve);
  const curveQuoteCents = fromCurve.cents == null ? null : clampCents(fromCurve.cents);
  // 2. Override de venta de la variante. Regla de presencia H-1: presente ⇔ > 0 (un <= 0 es input
  //    degenerado y se trata como AUSENTE — jamás se vende gratis por un dato corrupto).
  if (controls?.sellOverrideCents != null && controls.sellOverrideCents > 0) {
    return {
      priceCents: clampCents(controls.sellOverrideCents),
      basis: 'override',
      marketMxnCents,
      curveQuoteCents,
    };
  }
  // 3./4. La curva (o pendiente).
  return { priceCents: curveQuoteCents, basis: fromCurve.basis, marketMxnCents, curveQuoteCents };
}

/**
 * v1.80 (API_CONTRACT §M2-B.11, ARCHITECTURE §4.36.6e; decisión del dueño 2026-09-28, `HECHOS.md`) —
 * **TOPE DE PAGO DEL BOUNTY: se paga el menor entre el bounty y el mercado.** «El bounty nunca paga
 * más que el precio de mercado.» Un solo cuerpo: lo llaman el peldaño 1 de `quoteAcquisitionFromCurve`
 * (⇒ cotización, lote, solicitud, oferta derivada y consola), la vitrina pública y el composer de la
 * consola. ⛔ Prohibido un `Math.min(bounty…, mercado…)` fuera de aquí (candado BC-9).
 *
 * - **Mercado** = la MISMA referencia `priced` de la variante que ya entra a la curva y a
 *   `isBountyEffective`; no se resuelve otro.
 * - **Presencia H-1:** mercado presente ⇔ `> 0`. Un `0`/negativo es dato degenerado ⇒ AUSENTE ⇒ se
 *   paga el bounty (jamás topar a MX$0 por un dato corrupto).
 * - **Sin mercado ⇒ el bounty completo** (decisión del dueño, 2026-09-28).
 * - **Sin piso en la tarifa normal:** si la curva/bin paga más que el mercado, un bounty efectivo paga
 *   el mercado igualmente (dueño: «mercado $5, tarifa $7, bounty $8 ⇒ se pagan $5»).
 * - Enteros de centavos ⇒ el mínimo es entero; ⛔ ningún redondeo.
 *
 * PRECONDICIÓN: se llama solo con un bounty ya EFECTIVO (`bountyPriceCents > 0`); quién es efectivo lo
 * decide `isBountyEffective`, que este tope NO toca.
 */
export function bountyPayoutCents(bountyPriceCents: number, marketMxnCents: number | null): number {
  return isPresentAmount(marketMxnCents) ? Math.min(bountyPriceCents, marketMxnCents) : bountyPriceCents;
}

/**
 * COMPRA (§4.36.6). Precedencia NORMATIVA:
 *   1. **bounty EFECTIVO** → `bounty`. Quién es efectivo lo decide `isBountyEffective` (§M2-B.8, Q1):
 *      habilitado, `priceCents > 0` y **ESTRICTAMENTE MAYOR** que la curva vigente, **o** `>=` al
 *      mercado (el piso efectivo es `min(curva, mercado)`). Un bounty rebasado DEJA DE SER BOUNTY: se
 *      salta este peldaño. **Lo que PAGA** un bounty efectivo es `bountyPayoutCents(bounty, mercado)` =
 *      `min(bounty, mercado)` (v1.80, §M2-B.11): el mercado es TECHO del pago además de piso de la
 *      efectividad; sin mercado se paga el bounty. `basis` sigue siendo `bounty` aunque se tope.
 *      *(Antes de v1.80 este docblock decía «el bounty NUNCA se compara contra el mercado»: dejó de ser
 *      cierto con Q1 —el mercado ya entraba como piso— y con v1.80 entra también como techo.)*
 *   2. `buyOverrideCents` (variante, M-30) → `override`. **ABSOLUTO**, igual que en venta.
 *   3. CURVA `max(bin, mercado × pct(mercado))` (SIN redondeo) → `market` | `floor`.
 *   4. sin resolver → `pending`.
 *
 * Este es el ÚNICO cuerpo de la precedencia de compra: quote público, quote batch, createRequest y la
 * vitrina `/buylist/bounties` DEBEN pasar por aquí — prohibido duplicarlo.
 */
export function quoteAcquisitionFromCurve(
  marketMxnCents: number | null,
  curve: PricingCurve,
  controls?: VariantPriceControls | null,
): CurvePriceResult {
  const fromCurve = resolveBuyFromCurve(marketMxnCents, curve);
  const curveQuoteCents = fromCurve.cents == null ? null : clampCents(fromCurve.cents);
  // 1. Bounty, REVALIDADO contra el piso efectivo `min(curva, mercado)` (Q1, §M2-B.8): no solo al
  //    crear, también aquí al cotizar. `marketMxnCents` ya está en mano — es la entrada de la curva.
  //    v1.80 (§M2-B.11): lo que se PAGA es `min(bounty, mercado)` — ÚNICO cambio de la función; ni
  //    `basis` ni `marketMxnCents`/`curveQuoteCents` cambian. El override (peldaño 2) NO se topa.
  if (controls?.bountyEnabled && isBountyEffective(controls.bountyPriceCents ?? null, curveQuoteCents, marketMxnCents)) {
    return {
      priceCents: clampCents(bountyPayoutCents(controls.bountyPriceCents as number, marketMxnCents)),
      basis: 'bounty',
      marketMxnCents,
      curveQuoteCents,
    };
  }
  // 2. Override manual de compra (ABSOLUTO; puede quedar por debajo de la curva a propósito).
  if (controls?.buyOverrideCents != null && controls.buyOverrideCents > 0) {
    return {
      priceCents: clampCents(controls.buyOverrideCents),
      basis: 'override',
      marketMxnCents,
      curveQuoteCents,
    };
  }
  // 3./4. La curva (o pendiente).
  return { priceCents: curveQuoteCents, basis: fromCurve.basis, marketMxnCents, curveQuoteCents };
}

/**
 * v1.80.2 (API_CONTRACT §M2-B.11 punto 8, ancla `M2-B11-8`; ARCHITECTURE §4.36.5(a), §4.36.6e) —
 * **QUÉ `basis` VE EL GUARDARRAÍL PREMIUM cuando el bounty ganó el peldaño 1.**
 *
 * La exención del guardarraíl para `bounty` existía porque el monto ERA la decisión del admin. Con el
 * tope (v1.80) un bounty **topado** paga el MERCADO — justo el dato en el que el guardarraíl existe para
 * no confiar. En esa esquina el guardarraíl ve el basis **de la curva** de la variante; en cualquier
 * otro caso (sin tope, empate, sin mercado / mercado `<= 0` por H-1) ve `'bounty'` y la exención sigue.
 *
 * Devuelve un BASIS, no un monto, y ⛔ NO recibe rareza ⇒ criterio 84 intacto: la rareza la sigue
 * poniendo `premiumFloorGuard`. «Topado» se decide con `bountyPayoutCents` (el ÚNICO tope, BC-9), no con
 * una comparación a mano.
 */
export function bountyGuardBasis(
  bountyPriceCents: number,
  marketMxnCents: number | null,
  curveBasis: PriceBasis,
): PriceBasis {
  return bountyPayoutCents(bountyPriceCents, marketMxnCents) < bountyPriceCents ? curveBasis : 'bounty';
}

/** Resultado de COMPRA con el basis que debe ver el guardarraíl. `guardBasis` es INTERNO: ⛔ no viaja en DTO. */
export interface AcquisitionQuoteResult extends CurvePriceResult {
  /**
   * Lo que se pasa a `premiumFloorGuard` / `resolvePendingReason` en TODO llamador de COMPRA (en vez de
   * `basis`). Peldaño 1 (bounty) ⇒ `bountyGuardBasis(bounty, mercado, <basis de la curva>)`; peldaños
   * 2–4 ⇒ `= basis`.
   */
  guardBasis: PriceBasis;
}

/**
 * v1.80.2 — `quoteAcquisitionFromCurve` + `guardBasis`. Es la puerta que usan TODOS los llamadores de
 * COMPRA que pasan controles (quote, batch, createRequest y la oferta derivada vía `decideBuyLine`, y la
 * consola/binder vía `composeVariantPricing`); un candado de forma prohíbe llamar a
 * `quoteAcquisitionFromCurve` con controles fuera de este fichero.
 *
 * ⚠️ Por qué es una función hermana y no un campo más del resultado de `quoteAcquisitionFromCurve`
 * (que es lo que dibuja el contrato): BC-5 afirma con `toEqual` la forma EXACTA de ese resultado
 * (`{priceCents, basis, marketMxnCents, curveQuoteCents}`) y el contrato exige que BC-1…BC-12 sigan
 * verdes SIN editarse; un campo nuevo la pone roja. La precedencia sigue viviendo en UN solo cuerpo
 * (`quoteAcquisitionFromCurve`); aquí solo se deriva el basis del guardarraíl. Discrepancia reportada al
 * arquitecto (BACKEND_NOTES §0.57).
 *
 * El basis de la curva está a mano: es `resolveBuyFromCurve(mercado, curva).basis`, la MISMA resolución
 * pura que el peldaño 3 (determinista; se re-evalúa aquí en vez de exponer un campo más).
 */
export function quoteAcquisitionWithGuard(
  marketMxnCents: number | null,
  curve: PricingCurve,
  controls?: VariantPriceControls | null,
): AcquisitionQuoteResult {
  const q = quoteAcquisitionFromCurve(marketMxnCents, curve, controls);
  const guardBasis =
    q.basis === 'bounty'
      ? bountyGuardBasis(
          controls?.bountyPriceCents as number,
          marketMxnCents,
          resolveBuyFromCurve(marketMxnCents, curve).basis,
        )
      : q.basis;
  return { ...q, guardBasis };
}

/**
 * v1.23-sealed-sales (§4.23b) — precio de VENTA del SELLADO por PRESENTACIÓN. Hermana de
 * `computeSalePriceForRarity`, keyeada por `SealedSubtype` en vez de rareza+acabado.
 * `source` = de dónde salió el precio (SealedSpreadSource del contrato).
 */
export type SealedSpreadSource = 'override' | 'subtype_spread' | 'global_spread';

/**
 * 💰 v1.83 (`API_CONTRACT §M11-SP.1`, unión de CLASE L, ADMIN-ONLY) — de QUÉ peldaño salió el precio de venta
 * de una pieza sellada: `product` = `SealedProduct.ownerDisplayPriceCents` (el dueño, por producto) · `piece` =
 * `InventoryItem.listPriceCents` (legado por pieza) · `automatic` = mercado × spread · `pending` = sin precio.
 * ⛔ Nunca viaja a `/catalog/*` (la cara pública sigue diciendo `override`).
 */
export type SealedPriceOrigin = 'product' | 'piece' | 'automatic' | 'pending';

export interface SealedSpreadResult {
  /**
   * **`L`** — escala de `listPriceCents` (antes de IVA). Con precio del dueño (`origin='product'`) es el **`L`
   * equivalente** de su `P` con los diales de la petición (`listEquivalentCentsOf`): sirve a las reglas «`> 0` /
   * vendible» y a la instrumentación; ⛔ NUNCA se re-deriva `P` desde él (`P → L → P` no es identidad, §M11-SP.12.1).
   */
  salePriceCents: number | null;
  status: 'priced' | 'pending';
  source: SealedSpreadSource;
  /** null cuando source='override'. */
  appliedSpreadPct: number | null;
  /** v1.83 — de qué peldaño salió (interno/admin). */
  origin: SealedPriceOrigin;
  /**
   * v1.83.1 (§M11-SP.12.3) — **`P` fijo del dueño** (lo que paga el cliente, IVA dentro), `≠ null ⇔ origin='product'`.
   * Los sitios de venta lo pasan a `saleDisplayCentsOf`, que lo cobra TAL CUAL.
   */
  fixedDisplayCents: number | null;
}

/**
 * Precedencia money-safe (SEC-A1, todo server-side — ARCHITECTURE §4.23a):
 *   override (InventoryItem.listPriceCents), SI es > 0            ← gana SIEMPRE si presente y positivo
 *     > mercado × (1 + spread_de_su_presentación/100)             ← si hay market y su SealedSubtype tiene spread
 *     > mercado × (1 + spread_global/100)                         ← si hay market pero sin spread de presentación
 *     > (sin precio) ⇒ PRICE_PENDING ⇒ NO se publica              ← sin mercado y sin override, NUNCA se inventa
 *
 * REGLA ÚNICA DE OVERRIDE (H-1, v1.24): un override se considera presente SOLO si `overrideCents > 0`.
 * Un override `<= 0` (0 o negativo) es INPUT DEGENERADO y se trata como AUSENTE — el precio cae a
 * mercado×spread (y a PRICE_PENDING si tampoco hay mercado). Elección money-safe: nunca se cobra un
 * sellado GRATIS ni por DEBAJO de mercado por un override mal capturado; para descontar una caja con
 * detalle el admin fija un override POSITIVO por debajo de mercado (deliberado), no un 0. Esta regla
 * es la MISMA en catálogo, Compra (orders), grid y bulk-publish (todos vía `resolveSealedSalePrice`).
 *
 * La condición NO altera el precio (el spread es por presentación). `pct` = markup ARRIBA de mercado
 * (como ventas §4.14, NO «% de la referencia» del buylist). `subtype`/`market`/`override` salen de BD;
 * los spreads de ConfigSetting. Nada viene del DTO del cliente.
 */
export function computeSealedSalePrice(
  overrideCents: number | null,
  sealedSubtype: string | null,
  marketMxnCents: number | null,
  spreadPctBySubtype: Record<string, number>,
  fallbackPct: number,
): SealedSpreadResult {
  // H-1: override presente ⇔ > 0 (un 0/negativo es degenerado ⇒ se ignora, cae a mercado×spread).
  if (overrideCents != null && overrideCents > 0) {
    // BE-27: clamp final del override (persistible en `*Cents`, Int32).
    return {
      salePriceCents: clampCents(overrideCents),
      status: 'priced',
      source: 'override',
      appliedSpreadPct: null,
      // v1.83: el override de ESTA función es el de la PIEZA (peldaño 2). El del producto lo resuelve
      // `computeSealedSaleOf` antes de llegar aquí.
      origin: 'piece',
      fixedDisplayCents: null,
    };
  }
  const hasSubtypeSpread = sealedSubtype != null && spreadPctBySubtype[sealedSubtype] != null;
  const spread = hasSubtypeSpread ? spreadPctBySubtype[sealedSubtype as string] : fallbackPct;
  const source: SealedSpreadSource = hasSubtypeSpread ? 'subtype_spread' : 'global_spread';
  if (marketMxnCents == null) {
    // Sin mercado y sin override → pendiente (no publicable). NUNCA se inventa un precio.
    return { salePriceCents: null, status: 'pending', source, appliedSpreadPct: spread, origin: 'pending', fixedDisplayCents: null };
  }
  return {
    salePriceCents: clampCents(Math.round(marketMxnCents * (1 + spread / 100))),
    status: 'priced',
    source,
    appliedSpreadPct: spread,
    origin: 'automatic',
    fixedDisplayCents: null,
  };
}

/**
 * 💰 v1.83.1 (`API_CONTRACT §M11-SP.1` + `§M11-SP.12.3`) — **la proyección del precio del dueño que TODO lector
 * de una pieza tiene que traer.** Es un `include` de Prisma (sin importar Prisma: objeto plano `as const`).
 */
export const SEALED_SALE_PRICE_INCLUDE = {
  sealedProduct: { select: { ownerDisplayPriceCents: true } },
} as const;

/** El precio del dueño del producto de una pieza (la proyección de `SEALED_SALE_PRICE_INCLUDE`). */
export interface SealedProductSaleRef {
  ownerDisplayPriceCents: number | null;
}

/**
 * Lo que una pieza necesita para decidir su precio MANUAL de venta. ⚠️ `sealedProduct` es **obligatoria** (puede ser
 * `null`, no puede faltar): un `findMany` que olvide `SEALED_SALE_PRICE_INCLUDE` **no compila** al llegar aquí
 * (SP-3). Así una lectura nueva no puede decidir un precio sin ver el del producto.
 */
export interface ManualSaleInput {
  productType: string;
  listPriceCents: number | null;
  sealedProduct: SealedProductSaleRef | null;
}

/** El precio manual de venta: del producto (`P`, con IVA) o de la pieza (`L`, sin IVA). Escalas distintas a propósito. */
export type ManualSale =
  | { origin: 'product'; displayCents: number }
  | { origin: 'piece'; listCents: number };

/**
 * 💰 v1.83.1 (`§M11-SP.1`, `§M11-SP.12.3`) — **EL ÚNICO predicado de «esta pieza tiene precio de venta a mano»**.
 *
 * - **Sellado:** producto (`SealedProduct.ownerDisplayPriceCents > 0`, peldaño 1) **>** pieza (`listPriceCents > 0`,
 *   legado, peldaño 2) **>** `null`.
 * - **Raw / graded:** solo la pieza (⛔ jamás lee `sealedProduct`, aunque viniera poblado — P-PRE-1).
 *
 * H-1: `<= 0` cuenta como AUSENTE en los dos peldaños. Sustituye a `hasManualPrice(item)` en toda decisión de venta.
 */
export function manualSaleOf(item: ManualSaleInput): ManualSale | null {
  if (item.productType === 'sealed') {
    const p = item.sealedProduct?.ownerDisplayPriceCents ?? null;
    if (isPresentAmount(p)) return { origin: 'product', displayCents: p };
  }
  if (isPresentAmount(item.listPriceCents)) return { origin: 'piece', listCents: item.listPriceCents };
  return null;
}

/**
 * 💰 v1.83.1 — **el precio de venta del sellado con los cuatro peldaños** (`§M11-SP.1` tabla, `§M11-SP.12.3`):
 * producto (`P` del dueño) > pieza (`L` legado) > mercado × spread > pendiente.
 *
 * Peldaño 1: `fixedDisplayCents = P` (se cobra tal cual) y `salePriceCents = listEquivalentCentsOf(P, dials)` (`L`
 * equivalente, para las reglas sobre `L`). Peldaños 2–4: el cuerpo de siempre (`computeSealedSalePrice`). ⛔ Ninguna
 * segunda fórmula: los diales llegan IZADOS por el llamador (una lectura por petición).
 */
export function computeSealedSaleOf(
  manual: ManualSale | null,
  sealedSubtype: string | null,
  marketMxnCents: number | null,
  spreadPctBySubtype: Record<string, number>,
  fallbackPct: number,
  dials: IvaDials,
): SealedSpreadResult {
  if (manual?.origin === 'product') {
    return {
      salePriceCents: listEquivalentCentsOf(manual.displayCents, dials),
      status: 'priced',
      source: 'override',
      appliedSpreadPct: null,
      origin: 'product',
      fixedDisplayCents: manual.displayCents,
    };
  }
  return computeSealedSalePrice(
    manual?.origin === 'piece' ? manual.listCents : null,
    sealedSubtype,
    marketMxnCents,
    spreadPctBySubtype,
    fallbackPct,
  );
}

/**
 * v2.0 (P-48, §4.36.7a) — `priceBasis` DERIVADO del sellado. **La matemática del sellado NO cambia**
 * (§4.23/§K: `override > mercado × spread por presentación > mercado × spread global > PRICE_PENDING`,
 * con sus semillas box 18 / etb 22 / bundle 25 / tin 30 / blister 35 / global 25). Lo único que gana es
 * esta señal, para que el front tenga UNA SOLA regla de visibilidad del «Valor de mercado» en las dos
 * fichas (carta y sellado), sin ramas por tipo de producto:
 *
 *   `override`                       ⇒ `override` ⇒ NO se muestra
 *   `subtype_spread | global_spread` ⇒ `market`   ⇒ SÍ se muestra
 *   sin precio (PRICE_PENDING)       ⇒ `pending`  ⇒ NO se muestra
 *
 * Verificable: el PRECIO de un sellado antes y después de v2.0 es IDÉNTICO (criterio 85).
 */
export function sealedPriceBasisOf(result: SealedSpreadResult): PriceBasis {
  if (result.status === 'pending' || result.salePriceCents == null) return 'pending';
  return result.source === 'override' ? 'override' : 'market';
}

export interface BreakdownDTO {
  /**
   * ⚠️⚠️ **Bajo `IVA_INCLUSIVE` esto es `Σ displayPriceCents` ⇒ YA LLEVA EL IVA DENTRO**
   * (`API_CONTRACT §M10-IVA.4`). Bajo `IVA_EXCLUSIVE` (filas anteriores al corte D56) es la base
   * limpia de siempre. **La diferencia la dice `priceConvention`, nunca el nombre del campo.**
   */
  subtotalCents: number;
  /**
   * **RESIDUAL** del agregado `G = subtotal + envío`: `G − round(G/(1+r))`. ⛔ **Jamás 0**, ni con
   * el dial de traslación en 0 % (`IVA-8(a)`): mover el dial reduce el NETO, nunca el impuesto.
   */
  ivaCents: number;
  ivaRatePct: number;
  processingFeeCents: number;
  totalCents: number;
  currency: 'MXN';
  /**
   * ⭐⭐ v1.64/D56 (`API_CONTRACT §M10-IVA.4`, ADITIVO y NORMATIVO) — **la convención de ESTE
   * desglose**. Sin ella, `subtotalCents` es un número sin interpretación: el mismo entero significa
   * «base limpia» o «precio con IVA dentro» según con qué regla se cobró, y **ninguna de las dos
   * lecturas revienta**. *Un importe cuya convención no viaja con él se lee mal en silencio.*
   */
  priceConvention: PriceConvention;
  /** `= (priceConvention === 'IVA_INCLUSIVE')`. La señal que el front pinta («IVA 16 % incluido»). */
  ivaIncluded: boolean;
}

/**
 * v1.21-guest-checkout — `BreakdownDTO` + la línea de envío cobrada DENTRO de la misma orden
 * (`direct_ship`). Aditivo: un `DirectShipBreakdownDTO` ES un `BreakdownDTO` válido.
 */
export interface DirectShipBreakdownDTO extends BreakdownDTO {
  /** Tarifa de envío `E` (regla v2 de API_CONTRACT §4-G.12, `orders/shipping-rule.ts`) cobrada en el MISMO PaymentIntent. */
  shippingFeeCents: number;
}

/**
 * ⭐⭐ **`P` — EL PRECIO EXHIBIDO, en aritmética ENTERA** (`ARCHITECTURE §4.44.b/.c`, regla **R1**).
 *
 * `P = round(L × (1 + t·r))`, evaluado como **`L + round(L × t × r / 10000)`** con `t` (fracción de
 * traslación) y `r` (TASA) enteros en `[0,100]`.
 *
 * ### Por qué entera y no `L × 1.16`
 * Es **la misma cifra** —`round(L × (1+t·r)) = L + round(L × t·r)` porque sumar un entero conmuta
 * con el redondeo (§4.44.c.1-ter punto 1)— pero evita meter `1.16`, que **no es representable en
 * binario**, en una multiplicación que decide dinero. Cota: `L × t × r ≤ MAX_CENTS × 100 × 100 ≈
 * 2.1e13`, muy por debajo de `Number.MAX_SAFE_INTEGER` ⇒ el producto intermedio es **exacto**.
 *
 * ### La regla madre, dicha en una línea
 * **`L` no cambia nunca. `P` se deriva. El dial mueve `P`, jamás `L`.** Con `t = 100` (el neutro)
 * reproduce **al centavo** el `L × (1+r)` de hoy: es lo que sostiene el criterio **185** y `IVA-1`.
 *
 * ⚠️ **Vive en `common/money.ts` y no en `modules/settings/`** para que el catálogo y el checkout no
 * tengan que importar del módulo del dial para derivar un precio. *La aritmética del dinero es del
 * núcleo; la puerta del dial es de settings.*
 */
export function displayPriceCentsOf(
  listPriceCents: number,
  ivaTransferPct: number,
  ivaRatePct: number,
): number {
  return listPriceCents + Math.round((listPriceCents * ivaTransferPct * ivaRatePct) / 10_000);
}

/**
 * 💰 v1.90⟨miv⟩ (`API_CONTRACT §MIV.1`, `ARCHITECTURE §4.MIV`) — **el VALOR DE MERCADO con IVA**, solo para pintar en
 * la tienda junto a la nota «incluye IVA». `M + round(M × r / 100)` ≡ `displayPriceCentsOf(M, 100, r)`.
 *
 * - **Recibe la TASA (`iva_pct`), ⛔ nunca `IvaDials`:** el mercado lleva SIEMPRE el IVA completo (P-MIV-5 por
 *   defecto). El dial de traslación no puede entrar sin cambiar esta firma — y eso es el candado.
 * - ⛔ **Presentación pura.** No entra en ningún importe, gate, valuación ni cotización: `referenceValue` sigue
 *   neto. Censo de llamadores en `test/miv.market-display.spec.ts` (MIV-B9): solo las dos fichas del catálogo.
 * - Cota: misma que `displayPriceCentsOf` (`M ≤ MAX_CENTS`, `r ≤ 100` ⇒ producto intermedio exacto).
 */
export function marketDisplayCentsOf(marketMxnCents: number, ivaRatePct: number): number {
  return displayPriceCentsOf(marketMxnCents, 100, ivaRatePct);
}

/**
 * 💰 v1.83.1 (`§M11-SP.12.1`) — **`L` equivalente de un `P` FIJO con ESTOS diales** (lo que el resto del sistema llama
 * «antes de IVA»): `round(P × 10000 / (10000 + t·r))`, en aritmética entera (mitad hacia arriba sobre positivos).
 *
 * - `L → P → L` es **exacto** para todo `L ≥ 1` y todo `(t, r)` enteros en `[0,100]` (SP-15).
 * - `P → L → P` **NO** es identidad (con 100/16, MX$7.00 ⇒ `L` 603 ⇒ 699). ⛔ Por eso **nunca** se re-deriva un `P`
 *   desde este valor: con precio del dueño, `P` sale de la columna (`saleDisplayCentsOf`).
 * - `≥ 1` si `P ≥ 1` (`t·r ≤ 10⁴`). Cota: `P·10⁴ ≤ 10¹² < 2⁵³` ⇒ el producto intermedio es exacto.
 */
export function listEquivalentCentsOf(displayCents: number, d: IvaDials): number {
  return Math.round((displayCents * 10_000) / (10_000 + d.ivaTransferPct * d.ivaRatePct));
}

/**
 * 💰 v1.83.1 (`§M11-SP.12.1`, E-3) — **EL camino a `P` de una decisión de VENTA.** Precio del dueño ⇒ el suyo, tal
 * cual; si no ⇒ la derivación de siempre (`displayPriceCentsOf`). Los tres sitios de venta (checkout, catálogo,
 * sellado) y las proyecciones admin de `P` pasan por aquí — candado SP-19.
 */
export function saleDisplayCentsOf(
  s: { listPriceCents: number; fixedDisplayCents: number | null },
  d: IvaDials,
): number {
  // §D9: SOLO el precio calculado lleva la comisión dentro; el precio final del dueño (`fixedDisplayCents`) vale lo que escribió.
  if (s.fixedDisplayCents != null) return s.fixedDisplayCents;
  // §D9 8.4 (ii): FALLA CERRADO. Sin `stripeFeePct` (o no finito, o con divisor < 0.75) no se inventa un precio sin comisión.
  assertFeeFormulaDials(d);
  const withIva = displayPriceCentsOf(s.listPriceCents, d.ivaTransferPct, d.ivaRatePct);
  return feeIncludedPriceCentsOf(withIva, d.stripeFeePct, d.ivaRatePct);
}

/** `Po` (P final con IVA y comisión) de una pieza con precio del dueño `listPriceCents` (el `P` que `decide` da al precio de la pieza); lo usa la reserva del freno. */
export function ownPieceDisplayCents(listPriceCents: number, dials: IvaDials): number {
  return saleDisplayCentsOf({ listPriceCents, fixedDisplayCents: null }, dials);
}

/** Divisor mínimo de la fórmula de `P` (1 − pct×(1+IVA)): por debajo, el precio se dispararía ⇒ no se calcula. */
export const FEE_FORMULA_MIN_DIVISOR = 0.75;

/** Error tipado de la fórmula de `P` con la comisión dentro (§D9 8.4). El job de precios aborta y conserva las filas previas. */
export class FeeFormulaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FeeFormulaError';
  }
}

export function assertFeeFormulaDials(d: { stripeFeePct?: number | null; ivaRatePct: number }): void {
  const pct = d.stripeFeePct;
  if (pct == null || typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0) {
    throw new FeeFormulaError('stripeFeePct falta, no es finito o es negativo: no se calcula P (falla cerrado)');
  }
  if (1 - pct * (1 + d.ivaRatePct / 100) < FEE_FORMULA_MIN_DIVISOR) {
    throw new FeeFormulaError('el divisor de la comisión (1 − pct×(1+IVA)) es < 0.75: no se calcula P (falla cerrado)');
  }
}

/**
 * ⭐ **Los DOS diales que derivan `P`, juntos.** (`SettingsService.getIvaDials`.)
 *
 * ⛔ **Son dos filas `ConfigSetting` INDEPENDIENTES y ninguna deriva de la otra** (`IVA-7`).
 * Que viajen en el mismo objeto ⛔ **no las acopla**: es que `P = round(L × (1 + t·r))` necesita las
 * dos **a la vez y del mismo instante**, para que dos líneas del mismo carrito no se deriven con
 * posiciones distintas del dial.
 */
export interface IvaDials {
  /** `t` — **FRACCIÓN DE TRASLACIÓN**, entero `[0,100]`. ⛔ **No son puntos de IVA.** */
  ivaTransferPct: number;
  /** `r` — la **TASA** del impuesto, entero `[0,100]`. ⛔ **No es el dial.** */
  ivaRatePct: number;
  /**
   * §D9 — `stripe_fee_pct` (fracción, 0.036): la comisión de plataforma que `saleDisplayCentsOf` mete DENTRO del precio calculado.
   * `getIvaDials()` SIEMPRE lo trae; `undefined` ⇒ sin comisión (solo fixtures de prueba y la vista previa del dial de IVA).
   */
  stripeFeePct: number;
}

/**
 * ⭐ **`E` — LA TARIFA DE ENVÍO EXHIBIDA: el envío entra en la regla madre COMO UN `L` MÁS**
 * (`ARCHITECTURE §4.44.f`, criterio **189**, candado **`IVA-6`**).
 *
 * `E = round(F × (1 + t·r))`, con `F` = el dial `shipping_fee_cents`, que **sigue siendo NETO y no
 * cambia de valor**.
 *
 * ⚠️ **Money-neutral por construcción con el dial en 100 %:** `round(17500 × 1.16) = 20300`, que es
 * **exactamente** lo que hoy aportan `17500 + round(17500 × 0.16) = 17500 + 2800`. **Ni un centavo.**
 *
 * **Por qué existe como función propia en vez de llamar a `displayPriceCentsOf` a pelo:** para que
 * el sitio donde se decide *«el envío lleva su IVA dentro»* sea **nombrable y único**. Es la decisión
 * que el criterio 189 obliga (*«ningún importe de IVA sumado después del precio exhibido»*) y la que
 * `IVA-6` pone en rojo si alguien vuelve a apilar `round(E × r)` detrás de la tarifa.
 */
export function shippingFeeDisplayCentsOf(
  shippingFeeNetCents: number,
  dials: IvaDials,
): number {
  return displayPriceCentsOf(shippingFeeNetCents, dials.ivaTransferPct, dials.ivaRatePct);
}

/**
 * ⭐ **La BASE GRAVABLE a partir de un importe que YA lleva el IVA dentro: `round(G / (1 + r))`**,
 * en aritmética entera (`round(G × 100 / (100 + r))`).
 *
 * ⛔ **El IVA se saca por RESTA (`G − taxBase`), nunca por `round(G × r)`**: es la regla **R2** de
 * `ARCHITECTURE §4.44.c`, y es lo que hace de `taxBase + iva ≡ G` una **identidad** en vez de una
 * coincidencia que se descuadra un centavo (`IVA-4(b)`).
 *
 * ⛔ **Y la flecha va en UN SOLO SENTIDO (regla R3): precio → desglose.** Prohibido reconstruir `P`
 * desde `taxBase` (`taxBase × (1+r)` puede diferir un centavo, y esa dirección convierte un desglose
 * en un **recobro**).
 */
export function taxBaseCentsOf(grossAmountCents: number, ivaRatePct: number): number {
  return Math.round((grossAmountCents * 100) / (100 + ivaRatePct));
}

/**
 * ⭐⭐ **EL ÚNICO `switch` SOBRE `PriceConvention` DE TODO `backend/src`** — el **lector** que
 * `IVA-12(b)` nombra en singular y que `IVA-3` exige conservar.
 *
 * ### Por qué UNO y no uno por helper
 * Cada `case 'IVA_EXCLUSIVE'` extra es un sitio donde la decisión puede divergir **y** una fila más
 * en el censo de `IVA-12`. Con un solo switch, `netRevenueCents`, `netShippingRevenueCents` y el
 * desglose comparten literalmente la misma rama: **no pueden interpretarse distinto la misma fila**.
 *
 * ### ⚠️⚠️ EL `default` LANZA, Y ESO ES LA FUNCIONALIDAD, no una paranoia
 * Un `?? false` o un `: 'IVA_EXCLUSIVE'` de cortesía es **exactamente la mutación que `IVA-3` mata**:
 * haría que una fila sin convención —la que un camino de escritura olvidó etiquetar— se interprete en
 * silencio bajo la convención que ese día sea mayoría. La columna es `NOT NULL` **y sin default de
 * BD** justamente para que ese estado no exista; si aun así llega aquí (mock incompleto, fila
 * sembrada a mano, `select` que olvidó la columna) **es un error de programación y tiene que sonar**,
 * no producir una cifra plausible.
 */
export function ivaIsIncluded(priceConvention: PriceConvention): boolean {
  switch (priceConvention) {
    // El IVA se cobró APARTE: el subtotal es base limpia. Es la convención de toda fila cobrada
    // antes de D56, y ⛔ NO se borra — `IVA-3`: una orden ya cobrada no se reinterpreta sola.
    case 'IVA_EXCLUSIVE':
      return false;
    // El IVA viaja DENTRO del precio exhibido (la convención con la que se cobra desde D56).
    case 'IVA_INCLUSIVE':
      return true;
    default:
      throw new Error(
        `ivaIsIncluded: unknown priceConvention ${JSON.stringify(priceConvention)} — ` +
          'a money row without a convention has no interpretation and MUST NOT be guessed ' +
          '(ARCHITECTURE §4.44.e/§4.44.j, candado IVA-3)',
      );
  }
}

/**
 * ⭐⭐ **LA CONVENCIÓN CON LA QUE NACE TODA FILA DE DINERO NUEVA** (D56, criterio **214**).
 *
 * ⛔ **No es un default de cortesía y no sustituye a la columna**: la columna sigue siendo `NOT NULL`
 * **sin `DEFAULT` de BD** (`IVA-3(c)`), así que un camino de escritura que olvide estamparla sigue
 * reventando con violación de `NOT NULL`. Lo que esta constante hace es que los **cinco** escritores
 * digan lo mismo **desde una sola fuente**: antes eran cinco literales, y `ARCHITECTURE §4.35a` ya
 * documenta lo que cuesta que una decisión de dinero viva copiada en cinco sitios.
 */
export const PRICE_CONVENTION_OF_NEW_ROWS: PriceConvention = 'IVA_INCLUSIVE';

/**
 * ⭐⭐ §D9 — **LA CONVENCIÓN DE COMISIÓN CON LA QUE NACE TODA FILA DE DINERO NUEVA** (`Order`, `ShipmentRequest`).
 * `FEE_INCLUDED`: la comisión de plataforma va DENTRO de `P`, `processingFeeCents = 0`, `total = subtotal + envío`.
 * `FEE_ON_TOP` solo existe en filas migradas (m100). La columna es NOT NULL SIN default de BD (como `priceConvention`):
 * esta constante es la fuente única de los escritores, no un default.
 */
export const FEE_CONVENTION_OF_NEW_ROWS: FeeConvention = 'FEE_INCLUDED';

/**
 * ⭐⭐ §D9 (P1-A, P2-A) — **EL PRECIO EXHIBIDO CON LA COMISIÓN DE PLATAFORMA DENTRO.**
 * `P = ceilPeso( M / (1 − pct × (1 + r)) )` con `M` el precio con IVA de siempre (`displayPriceCentsOf`) y `pct` la tarifa
 * porcentual de Stripe (`stripe_fee_pct`, fracción). El fijo de Stripe NO entra: lo absorbe la tienda. Redondeo AL PESO hacia
 * arriba, una vez POR UNIDAD (`ΣP` es suma exacta de enteros).
 *
 * Aritmética entera (sin `1.16` ni `0.036` en binario sobre dinero): `pct` se lleva a millonésimas, `r` es entero
 * ⇒ divisor `D = 10⁸ − pctμ·(100 + r)` y `P = ceil(M·10⁶ / D) × 100`. Cota: `M·10⁶ ≤ 2.2·10¹⁵ < 2⁵³`.
 * `10000` con 3.6 % / 16 % ⇒ `D = 95 824 000` ⇒ `ceil(104.36) = 105` ⇒ `10500` (criterio C1).
 */
export function feeIncludedPriceCentsOf(displayCents: number, stripePct: number, ivaRatePct: number): number {
  if (!Number.isFinite(stripePct) || stripePct < 0) throw new Error('stripePct must be a finite number >= 0');
  if (displayCents <= 0) return displayCents;
  const pctMicro = Math.round(stripePct * 1_000_000);
  // Comisión 0 ⇒ nada que absorber: P es el exhibido con IVA tal cual (sin el redondeo al peso que existe para cubrir la comisión).
  if (pctMicro === 0) return displayCents;
  const divisor = 100_000_000 - pctMicro * (100 + ivaRatePct);
  if (divisor <= 0) throw new Error('effective stripe pct (stripePct × (1 + iva)) must be in [0, 1)');
  const num = displayCents * 1_000_000;
  // techo entero exacto: el cociente flotante se corrige con productos enteros (exactos bajo 2^53).
  let pesos = Math.floor(num / divisor);
  while (pesos * divisor < num) pesos++;
  while (pesos > 0 && (pesos - 1) * divisor >= num) pesos--;
  return clampCents(pesos * 100);
}

/**
 * ⭐⭐ **EL CUERPO ÚNICO DE LOS TRES DESGLOSES** (`ARCHITECTURE §4.44.c`, `API_CONTRACT §M10-IVA.4`).
 *
 * ```
 * G        = S + E                       // (4) BASE DEL GROSS-UP  ⚠️⚠️ NO es `S + E + iva`
 * taxBase  = round( G / (1 + r) )        // (5) base gravable, UNA sola vez, sobre el AGREGADO
 * iva      = G − taxBase                 // (6) RESIDUAL. Jamás se calcula por su cuenta
 * total    = grossUpTotal(G, fee)        // (7) sin cambio
 * fee      = total − G                   // (8) sin cambio
 * ```
 *
 * ⚠️⚠️ **LA LÍNEA DE MAYOR RIESGO DE TODO EL CAMBIO, y por eso vive en UN solo sitio: `G = S + E`.**
 * Bajo `IVA_INCLUSIVE` el IVA **ya está dentro de `S`**; sumarlo otra vez a la base del gross-up lo
 * **cobra dos veces**: con el fixture de `IVA-1` (`S = 11600`) daría `G = 13200` ⇒ `totalCents =
 * 14164` en vez de `12469` — **+13.6 % a TODOS los clientes, en silencio, sin log**. Candado
 * **`IVA-2`**. *Tres copias de esta línea eran tres sitios donde reintroducir el mismo defecto.*
 *
 * ⛔ **Norma de nombres, obligatoria porque el nombre ERA el defecto** (§4.44.d): la base del
 * gross-up se llama **`grossUpBaseCents`** y la gravable **`taxBaseCents`**. **Prohibido que
 * sobreviva un identificador `baseCents` a secas**, que es como se alimentaba `subtotal + iva`.
 */
function inclusiveBreakdown(
  subtotalCents: number,
  shippingFeeCents: number,
  ivaRatePct: number,
): {
  ivaCents: number;
  processingFeeCents: number;
  totalCents: number;
  priceConvention: PriceConvention;
  ivaIncluded: boolean;
} {
  const grossUpBaseCents = subtotalCents + shippingFeeCents;
  const taxBaseCents = taxBaseCentsOf(grossUpBaseCents, ivaRatePct);
  // §D9 (docs/specs/D9_COMISION.md §2.3): la comisión de plataforma YA VA DENTRO de cada `P`. Se cobra lo que el cliente vio:
  // `total = ΣP + envío`, sin gross-up encima (`processingFeeCents` siempre 0 en filas nuevas, `FEE_INCLUDED`).
  // MS-2 (BE-27): agregado no representable en Int32 ⇒ se RECHAZA (nunca se clampa: recortar = subcobro).
  if (grossUpBaseCents > MAX_CENTS) {
    throw new Error('total exceeds MAX_CENTS (Int32) — order amount not representable');
  }
  return {
    // RESIDUAL (R2/R3): el redondeo lo absorbe el IVA, jamás el precio exhibido.
    ivaCents: grossUpBaseCents - taxBaseCents,
    processingFeeCents: 0,
    totalCents: grossUpBaseCents,
    // ⭐⭐ D56 / criterio **214**: toda fila NUEVA nace bajo la convención nueva. Es la MISMA
    // decisión que toman los cinco escritores, tomada una vez y en el sitio donde se hace el dinero.
    priceConvention: PRICE_CONVENTION_OF_NEW_ROWS,
    ivaIncluded: ivaIsIncluded(PRICE_CONVENTION_OF_NEW_ROWS),
  };
}

/**
 * Desglose de compra de cartas (bóveda). `ARCHITECTURE §4.44.c`, `API_CONTRACT §M10-IVA.4`.
 *
 * ⚠️ `subtotalCents` entra **YA DERIVADO**: es `Σ P` (`Σ displayPriceCents`), no `Σ L`. Quien lo
 * suma es el checkout, que congela cada `P` por línea (regla **R1**: se redondea una vez POR UNIDAD,
 * y el subtotal es **suma exacta de enteros** ⇒ el criterio **194** se cumple por construcción).
 */
export function computeCartBreakdown(
  subtotalCents: number,
  ivaPct: number,
): BreakdownDTO {
  return {
    subtotalCents,
    ivaRatePct: ivaPct,
    currency: 'MXN',
    ...inclusiveBreakdown(subtotalCents, 0, ivaPct),
  };
}

/**
 * Desglose de retiro/envío de bóveda. En el DTO, `subtotalCents` = **la tarifa de envío exhibida**
 * `E` (ver `API_CONTRACT §5`), que bajo `IVA_INCLUSIVE` **ya lleva su IVA dentro**
 * (`E = round(F × (1+t·r))`, §4.44.f).
 *
 * ⚠️ **Money-neutral con el dial en 100 %**: `round(17500 × 1.16) = 20300`, que es **exactamente** lo
 * que hoy aportan `17500 + 2800`. Candado `IVA-6`.
 */
export function computeShipmentBreakdown(
  shippingFeeCents: number,
  ivaPct: number,
): BreakdownDTO {
  return {
    subtotalCents: shippingFeeCents,
    ivaRatePct: ivaPct,
    currency: 'MXN',
    // El «subtotal» de esta fila ES la tarifa ⇒ el agregado `G` es la tarifa sola. Se pasa por el
    // primer parámetro (y `0` de envío) para que `G` sea `E` y no `2E`.
    ...inclusiveBreakdown(shippingFeeCents, 0, ivaPct),
  };
}

/**
 * v1.21-guest-checkout (§4-G.1/§4-G.2) — desglose de una compra con **ENVÍO DIRECTO**
 * (`direct_ship`): el envío se cobra en el MISMO PaymentIntent que las cartas.
 *
 * ⚠️⚠️ **Aquí es donde el criterio 189 se gana o se pierde.** Hasta D56 esta función apilaba
 * `round((S+E) × r)` **después** del precio exhibido. Ahora `S` y `E` llevan su IVA dentro y el total
 * es `grossUpTotal(S + E)` — **ningún importe de IVA sumado después del precio exhibido**, que es
 * literalmente lo que el criterio exige. Candados `IVA-2(b)` y `IVA-6`.
 */
export function computeDirectShipBreakdown(
  subtotalCents: number,
  shippingFeeCents: number,
  ivaPct: number,
): DirectShipBreakdownDTO {
  return {
    subtotalCents,
    shippingFeeCents,
    ivaRatePct: ivaPct,
    currency: 'MXN',
    ...inclusiveBreakdown(subtotalCents, shippingFeeCents, ivaPct),
  };
}

/**
 * ⭐⭐ **`netRevenueCents` — EL INGRESO PROPIO DE MERCANCÍA DE UNA FILA DE DINERO, y el ÚNICO lugar
 * donde vive esa decisión** (`ARCHITECTURE §4.44.j`, criterio **191**).
 *
 * **El defecto que existe para evitar.** `admin.service.ts` hacía `incomeCents += o.subtotalCents`.
 * Con `subtotalCents` llevando el IVA dentro, ese reporte **no revienta: MIENTE**, contando el
 * impuesto que se le debe al SAT como ingreso propio. *Un reporte que revienta se arregla; uno que
 * miente se cree.*
 *
 * ⭐⭐ **LA FÓRMULA ES `round(S/(1+r))`, ⛔ NO `S − ivaCents`, y la diferencia es de 2 800 por pedido
 * con envío.** Bajo `IVA_INCLUSIVE`, `Order.ivaCents` es el residual del **AGREGADO** `G = S + E`
 * (regla R2) ⇒ **incluye el IVA del envío**; restarlo entero del subtotal **le quita a la mercancía
 * un IVA que no es suyo**. Con el caso real (`S = 11600`, `E = 20300`, `ivaCents = 4400`) daría
 * **`7200`** donde son **`10000`**. Es el defecto que `ARCHITECTURE §9 · D-IVA-10` corrigió y que
 * `IVA-9(b)` pone en rojo.
 *
 * ⛔ **Se deriva SOLO de columnas PERSISTIDAS de ESA fila.** ⛔ Nunca del dial vivo, ⛔ nunca de
 * `ivaTransferPct`, ⛔ nunca recalculando desde el precio de lista. Por eso una orden de hace un año
 * sigue aportando **exactamente** lo que aportaba, y por eso mover el dial **no puede** cambiar ni un
 * centavo de un periodo ya cerrado (criterio **190**, candado `IVA-5` ⭐⭐).
 */
export function netRevenueCents(row: {
  subtotalCents: number;
  ivaRatePct: number;
  priceConvention: PriceConvention;
}): number {
  // El IVA se cobró APARTE ⇒ el subtotal YA es el ingreso propio. Bit a bit lo de antes de D56.
  // El IVA viaja DENTRO ⇒ el ingreso propio es la BASE GRAVABLE de la mercancía, por su propia base.
  return ivaIsIncluded(row.priceConvention)
    ? taxBaseCentsOf(row.subtotalCents, row.ivaRatePct)
    : row.subtotalCents;
}

/**
 * ⭐⭐ **`netShippingRevenueCents` — EL IVA DEL ENVÍO ES «EL RESIDUAL DEL RESIDUAL»**
 * (`ARCHITECTURE §4.44.j.1`, candado **`IVA-9`**).
 *
 * ```
 * ivaMercanciaCents = S − round(S / (1+r))         // el IVA de la mercancía, por su propia base
 * ivaEnvioCents     = ivaCents − ivaMercanciaCents // ⭐ EL ENVÍO ABSORBE EL RESIDUO
 * netShipping       = E − ivaEnvioCents
 * ```
 *
 * ⭐ **La identidad, y es EXACTA — cero centavos de deriva:**
 * `netRevenueCents + netShippingRevenueCents + ivaCents ≡ subtotalCents + shippingFeeCents`
 * (`10000 + 17500 + 4400 = 31900 = 11600 + 20300`). **`IVA-9(a)` la asierta con ±0.**
 *
 * **Por qué el ENVÍO absorbe el centavo y no la mercancía:** (1) la mercancía ya tiene fórmula
 * canónica y publicada (criterio 191) y es la cifra grande y auditada; (2) el envío es, por decisión
 * del dueño (§4.44.f-bis), *«costo operativo trasladado, no una venta»* ⇒ es el sitio correcto para
 * aparcar un centavo de asignación; (3) es **R3** un nivel más abajo: *el residual absorbe el
 * redondeo, jamás la cifra autoritativa*.
 *
 * ⛔⛔ **PROHIBIDO RECALCULAR `Order.ivaCents` A PARTIR DE LAS PARTES.** La flecha va
 * `ivaCents → partes`, **nunca** `partes → ivaCents`: `ivaCents` es **fiscal** y es la única fuente
 * de la factura manual (criterio 192). `IVA-9(d)` lo mide alterando `ivaCents` a pelo en la BD y
 * exigiendo que **esta** cifra se mueva y aquélla no.
 *
 * ⛔ **Y NO es `round(E/(1+r))`**, que es la mutación que `IVA-9` declara roja: repartir el IVA del
 * envío por su cuenta puede diferir del residual agregado en ±1 centavo y rompe la identidad.
 */
export function netShippingRevenueCents(o: {
  subtotalCents: number;
  shippingFeeCents: number;
  ivaCents: number;
  ivaRatePct: number;
  priceConvention: PriceConvention;
}): number {
  // Bajo `IVA_EXCLUSIVE` la tarifa persistida YA es neta (el IVA se apiló aparte, en `ivaCents`).
  if (!ivaIsIncluded(o.priceConvention)) return o.shippingFeeCents;
  const ivaMercanciaCents = o.subtotalCents - taxBaseCentsOf(o.subtotalCents, o.ivaRatePct);
  const ivaEnvioCents = o.ivaCents - ivaMercanciaCents;
  return o.shippingFeeCents - ivaEnvioCents;
}

/**
 * ⭐ **El ingreso neto de una `ShipmentRequest` (retiro de bóveda), y por qué NO puede usar
 * {@link netRevenueCents}.**
 *
 * **`ShipmentRequest` NO TIENE `ivaRatePct`** (medido: `schema.prisma`; solo `Order` lo tiene), así
 * que `round(E/(1+r))` obligaría a leer **el dial VIVO** y entonces **un P&L histórico cambiaría el
 * día que alguien mueva `iva_pct`** — que es exactamente lo que `IVA-5` prohíbe.
 *
 * ⇒ Se netea **por RESTA de columnas persistidas**: en esta fila `subtotalCents ≡ shippingFeeCents`
 * (así lo escribe `computeShipmentBreakdown`) y por tanto `G = E` ⇒ `ivaCents` **es** el IVA del
 * envío, entero, sin reparto que hacer. **`net = E − ivaCents = round(E/(1+r))`, exacto y sin leer
 * ningún dial.** *El dato primario manda; la tasa se queda donde está congelada.*
 *
 * Las filas de **fulfillment** de `direct_ship` llevan `shippingFeeCents = 0` e `ivaCents = 0` a
 * propósito (el ingreso vive en `Order.shippingFeeCents`) ⇒ aportan `0` bajo las dos convenciones.
 */
export function shipmentNetRevenueCents(s: {
  shippingFeeCents: number;
  ivaCents: number;
  priceConvention: PriceConvention;
}): number {
  return ivaIsIncluded(s.priceConvention) ? s.shippingFeeCents - s.ivaCents : s.shippingFeeCents;
}

/**
 * ⭐ **El COSTO NETO del envío: una RESTA, ⛔ jamás una división** (`API_CONTRACT §M10-IVA.8`,
 * `ARCHITECTURE §4.44.f-ter`, candado **`IVA-11(c)`**).
 *
 * `shippingCostCents` es **BRUTO** —el importe TOTAL de la factura de la paquetería, IVA incluido, que
 * es la cifra que trae el papel— y `shippingCostIvaCents` es el **IVA acreditable CONGELADO al
 * capturar**. ⛔ Nunca `costo/(1+r)`: `ShipmentRequest` no tiene `ivaRatePct` y derivarlo haría que un
 * P&L histórico cambiara al mover el dial (incumple `IVA-5`).
 *
 * **Filas históricas:** `shippingCostIvaCents = 0` ⇒ `neto = bruto`. Es la dirección **conservadora**
 * (subestima la ganancia, no la infla) y dice la verdad: *«no consta crédito»*. ⛔ Sin backfill.
 */
export function netShippingCostCents(s: {
  shippingCostCents: number;
  shippingCostIvaCents: number;
}): number {
  return s.shippingCostCents - s.shippingCostIvaCents;
}

/**
 * Gross-up del total para que, tras la comisión Stripe (pct + fija) MÁS el IVA que
 * Stripe MX cobra sobre esa comisión, la plataforma reciba íntegro `grossUpBaseCents`.
 *
 * C1: la deducción real de Stripe es `(1 + ivaFee) × (pct × total + fija)`. Resolviendo
 * `total − (1+ivaFee)(pct·total + fija) = base`:
 *   total = ceil((base + (1+ivaFee)·fija) / (1 − (1+ivaFee)·pct)).
 *
 * MS-2 (BE-27): CHOKE POINT del overflow de AGREGADOS. Todo breakdown (cart/shipment/direct-ship)
 * deriva su `totalCents` aquí, y `total >= base >= subtotal` (y `>= iva`, `>= processingFee`), así
 * que un total representable garantiza que TODOS los `*Cents` persistidos en `Order` caben en Int32.
 * Un agregado NO se puede CLAMPAR en silencio (recortar el total = subcobro): si excede `MAX_CENTS`
 * se **LANZA** (mismo patrón de `throw` de las guardias de fee de arriba) en vez de reventar al
 * persistir la Order (excepción Postgres = DoS del checkout). El caller de negocio (orders/checkout)
 * lo traduce a `AMOUNT_TOO_LARGE` (422). El clamp UNITARIO de `clampCents` es red de última instancia
 * aparte; el agregado es la señal fuerte y visible (ver nota MS-3 en `clampCents`).
 */
export function grossUpTotal(grossUpBaseCents: number, fee: StripeFeeConfig): number {
  const ivaMul = 1 + fee.stripeFeeIvaPct;
  if (fee.stripeFeeIvaPct < 0 || !Number.isFinite(fee.stripeFeeIvaPct)) {
    throw new Error('stripeFeeIvaPct must be a finite number >= 0');
  }
  const effectivePct = fee.stripePct * ivaMul;
  if (effectivePct < 0 || effectivePct >= 1) {
    throw new Error('effective stripe pct (stripePct × (1 + stripeFeeIvaPct)) must be in [0, 1)');
  }
  const effectiveFixed = fee.stripeFixedCents * ivaMul;
  const total = Math.ceil((grossUpBaseCents + effectiveFixed) / (1 - effectivePct));
  // MS-2: agregado no representable en Int32 → se RECHAZA (nunca se clampa: recortar = subcobro).
  if (total > MAX_CENTS) {
    throw new Error('total exceeds MAX_CENTS (Int32) — order amount not representable');
  }
  return total;
}

/** Precio MXN desde USD con FX + colchón. ARCHITECTURE §3.2 FxRate. */
export function usdToMxnCents(priceUsdCents: number, rate: number, bufferPct: number): number {
  return clampCents(Math.round(priceUsdCents * rate * (1 + bufferPct / 100)));
}

// =====================================================================================================
// §M4-SHIP.4 (v1.80) / §M4-SHIP.15.5 (v1.80.2) — 💰 EL IMPORTE EXACTO DE UN REEMBOLSO (lo calcula el
// servidor; ⛔ jamás llega en el cuerpo). Sobre las columnas PERSISTIDAS de la orden de origen (⛔ nunca el
// dial vivo, ⛔ nunca el precio de lista de hoy). Solo filas `IVA_INCLUSIVE` (`ivaIsIncluded`): la identidad
// `amount = merchandise + shipping + processingFee + compensation` solo es exacta con el IVA DENTRO.
// =====================================================================================================

/** Los componentes CONGELADOS de una fila del libro `PaymentRefund` (identidad del CHECK de M-61). */
export interface RefundComponents {
  amountCents: number;
  merchandiseCents: number;
  merchandiseIvaCents: number;
  shippingCents: number;
  shippingIvaCents: number;
  processingFeeCents: number;
  compensationCents: number;
}

/**
 * §D9 (docs/specs/D9_COMISION.md §3) — el costo de Stripe ESTIMADO con los diales, para una fila `FEE_INCLUDED` cuyo costo real
 * (`stripeFeeCents`) aún no se leyó: `round( round(total × pct) + fijo ) × (1 + IVA)`. Solo el P&L la usa, y solo de respaldo.
 * `total = 20500` ⇒ `round(738 + 300) × 1.16 = 1204` (C2).
 */
export function estimateStripeFeeCents(totalCents: number, fee: StripeFeeConfig): number {
  return Math.round((Math.round(totalCents * fee.stripePct) + fee.stripeFixedCents) * (1 + fee.stripeFeeIvaPct));
}

/** Las columnas de `Order` que la fórmula lee. `S`, `E`, `F`, `r`, `total`, `ivaCents`. */
export interface RefundOrderMoney {
  subtotalCents: number;
  shippingFeeCents: number;
  processingFeeCents: number;
  ivaCents: number;
  ivaRatePct: number;
  totalCents: number;
  priceConvention: PriceConvention;
}

/** `Σ floor(F·Pᵢ/G) ≤ F` ⇒ la suma de reembolsos por carta nunca excede lo cobrado (⛔ nunca `ceil`). */
export function itemFeeShareCents(o: Pick<RefundOrderMoney, 'subtotalCents' | 'shippingFeeCents' | 'processingFeeCents'>, unitPriceCents: number): number {
  const G = o.subtotalCents + o.shippingFeeCents;
  if (G <= 0 || unitPriceCents <= 0) return 0;
  return Math.floor((o.processingFeeCents * unitPriceCents) / G);
}

/**
 * `item_missing` (§M4-SHIP.4): UNA carta ⇒ `P + floor(F × P / G)`. Mercancía `P` (IVA dentro), IVA de
 * mercancía `P − taxBaseCentsOf(P, r)`, envío `0`, comisión `floor(F × P / G)`.
 * Ejemplo del dueño (D-1): `S=80000, E=15000, F=4617, P=30000` ⇒ `30000 + 1458 = 31458` (MX$314.58).
 */
export function itemMissingRefundComponents(o: RefundOrderMoney, unitPriceCents: number): RefundComponents {
  const fee = itemFeeShareCents(o, unitPriceCents);
  const merchandise = unitPriceCents;
  return {
    amountCents: merchandise + fee,
    merchandiseCents: merchandise,
    merchandiseIvaCents: merchandise - taxBaseCentsOf(merchandise, o.ivaRatePct),
    shippingCents: 0,
    shippingIvaCents: 0,
    processingFeeCents: fee,
    compensationCents: 0,
  };
}

/**
 * 💰 v1.82 (§PNL.2) — «la carta más su parte de la comisión» (D-1 del dueño, `HECHOS.md:30`) para UNA línea de orden:
 * el MISMO cuerpo de `item_missing` (⛔ ninguna segunda fórmula). Lo usan el reembolso de una carta YA ENTREGADA
 * (`item_delivered`: el verbo y el `deliveredRefund` de M3), con el mismo importe y componentes que si hubiera faltado
 * al preparar (envío `0`).
 */
export function itemRefundComponents(o: RefundOrderMoney, orderItem: { unitPriceCents: number }): RefundComponents {
  return itemMissingRefundComponents(o, orderItem.unitPriceCents);
}

/**
 * 💰 v1.95⟨pnl-finanzas⟩ (§M4-SHIP.20 B1) — `stripe_dashboard`: un reembolso hecho DIRECTO en el panel de Stripe,
 * del que Stripe SOLO da el BRUTO (`refund.amount`). Se atribuye ENTERO a mercancía y se le deriva el IVA con la
 * convención **CONGELADA de la orden** (`ivaRatePct`), ⛔ nunca del dial vivo. Bajo `IVA_INCLUSIVE`:
 * `merchandiseCents = G`, `merchandiseIvaCents = G − taxBaseCentsOf(G, r)` (IVA por RESTA, R2), envío y
 * compensación `0`. ⛔ `processingFeeCents = 0`: Stripe NO devuelve su comisión en un reembolso (ya es costo
 * hundido en `stripeFeesCents`). `amountCents = G` ⇒ `amount = merch + ship + fee + comp` (identidad PS-3).
 */
export function stripeDashboardRefundComponents(grossAmountCents: number, ivaRatePct: number): RefundComponents {
  const merchandise = grossAmountCents;
  return {
    amountCents: merchandise,
    merchandiseCents: merchandise,
    merchandiseIvaCents: merchandise - taxBaseCentsOf(merchandise, ivaRatePct),
    shippingCents: 0,
    shippingIvaCents: 0,
    processingFeeCents: 0,
    compensationCents: 0,
  };
}

/**
 * `order_remaining` (§M4-SHIP.4): un DIRECTO del que NO sale ninguna carta ⇒ `totalCents − Σ amountCents`
 * de las filas no fallidas. Mercancía `0` · envío `E` · IVA de envío = el RESIDUAL `ivaCents − Σ
 * merchandiseIvaCents` (§4.44.j.1: el envío absorbe el centavo) · comisión `amount − E`.
 * Identidad exacta al cerrar: `Σ amountCents = totalCents` y `Σ IVA = ivaCents`, ±0 (PS-3).
 *
 * 💰 v1.109 (API_CONTRACT §4-G.12 punto 7) — **envío gratis (`E = 0`)**: no hay envío que absorba el centavo, así que la
 * fila lleva sus tres IVA/envío en `0` (el residuo `ivaCents − Σ merchandiseIvaCents` puede ser NEGATIVO —dos sellados de
 * 208906: Σ por pieza 57630, agregado 57629 ⇒ −1— y el CHECK `shippingIvaCents ≥ 0` de M-61 tumbaría el reembolso con
 * `23514`). `Σ amountCents = totalCents` sigue exacta; el desvío `|Σ IVA − ivaCents|` queda acotado por el redondeo por
 * renglón (≤ ⌈n/2⌉, PS-3). El remanente `0` (`total = Σ`) no escribe fila: lo decide quien llama (`amountCents > 0`).
 */
export function orderRemainingRefundComponents(
  o: RefundOrderMoney,
  nonFailedRows: { amountCents: number; merchandiseIvaCents: number }[],
): RefundComponents {
  const refunded = nonFailedRows.reduce((a, r) => a + r.amountCents, 0);
  const refundedIva = nonFailedRows.reduce((a, r) => a + r.merchandiseIvaCents, 0);
  const amount = o.totalCents - refunded;
  const shipping = o.shippingFeeCents;
  return {
    amountCents: amount,
    merchandiseCents: 0,
    merchandiseIvaCents: 0,
    shippingCents: shipping,
    shippingIvaCents: shipping === 0 ? 0 : o.ivaCents - refundedIva,
    processingFeeCents: amount - shipping,
    compensationCents: 0,
  };
}

/** `shipment_fee` (§M4-SHIP.4): el cobro PROPIO de un RETIRO cuando no sale ninguna carta. */
export function shipmentFeeRefundComponents(s: {
  totalCents: number;
  shippingFeeCents: number;
  ivaCents: number;
  processingFeeCents: number;
}): RefundComponents {
  return {
    amountCents: s.totalCents,
    merchandiseCents: 0,
    merchandiseIvaCents: 0,
    shippingCents: s.shippingFeeCents,
    shippingIvaCents: s.ivaCents,
    processingFeeCents: s.processingFeeCents,
    compensationCents: 0,
  };
}

/**
 * `order_full` (§M3 v1.80, §M4-SHIP.4): el REMANENTE de la orden ⇒ `totalCents − Σ` no fallidas, con el
 * remanente de cada componente. Para `IVA_EXCLUSIVE` el IVA persistido se reparte proporcionalmente y se
 * mete DENTRO de mercancía y envío, así la identidad del CHECK se cumple igual (una prueba por convención).
 * El remanente de mercancía absorbe lo que no es envío ni comisión (p. ej. compensaciones ya pagadas).
 */
export function orderFullRefundComponents(
  o: RefundOrderMoney,
  nonFailedRows: { amountCents: number; shippingCents: number; processingFeeCents: number }[],
): RefundComponents {
  const refunded = nonFailedRows.reduce((a, r) => a + r.amountCents, 0);
  const refundedShipping = nonFailedRows.reduce((a, r) => a + r.shippingCents, 0);
  const refundedFee = nonFailedRows.reduce((a, r) => a + r.processingFeeCents, 0);
  const amount = o.totalCents - refunded;
  const inclusive = ivaIsIncluded(o.priceConvention);
  const G = o.subtotalCents + o.shippingFeeCents;
  // Envío BRUTO (IVA dentro): en inclusiva ya lo lleva; en exclusiva se le suma su parte del IVA persistido.
  const grossShipping = inclusive
    ? o.shippingFeeCents
    : o.shippingFeeCents + (G > 0 ? Math.round((o.ivaCents * o.shippingFeeCents) / G) : 0);
  const shipping = Math.max(0, Math.min(amount, grossShipping - refundedShipping));
  const fee = Math.max(0, Math.min(amount - shipping, o.processingFeeCents - refundedFee));
  const merchandise = amount - shipping - fee;
  return {
    amountCents: amount,
    merchandiseCents: merchandise,
    merchandiseIvaCents: merchandise - taxBaseCentsOf(merchandise, o.ivaRatePct),
    shippingCents: shipping,
    shippingIvaCents: shipping - taxBaseCentsOf(shipping, o.ivaRatePct),
    processingFeeCents: fee,
    compensationCents: 0,
  };
}

/** Lo que el súper-admin ve al capturar un reembolso de caso: `Q = P + floor(F·P/G)` («lo pagado»). */
export interface CaseRefundContext {
  /** `OrderItem.unitPriceCents` de la carta. */
  unitPriceCents: number;
  /** `Q`: lo pagado por la carta (la fórmula de `item_missing`, un cuerpo). */
  paidCents: number;
  /** `fQ = floor(F·P/G)`. */
  feeShareCents: number;
  ivaRatePct: number;
}

export function caseRefundContextOf(o: RefundOrderMoney, unitPriceCents: number): CaseRefundContext {
  const fQ = itemFeeShareCents(o, unitPriceCents);
  return { unitPriceCents, paidCents: unitPriceCents + fQ, feeShareCents: fQ, ivaRatePct: o.ivaRatePct };
}

/**
 * `caseRefundComponents(X)` (§M4-SHIP.15.5), UN cuerpo, MONÓTONO en cada componente:
 *  - `X ≤ Q` (devolución de venta, total o parcial): `fee = floor(X × fQ / Q)`, `merchandise = X − fee`,
 *    `merchandiseIva = merchandise − taxBase(merchandise, r)`, `compensation = 0`.
 *  - `X > Q`: los componentes EXACTOS de `item_missing` sobre `P` + `compensation = X − Q` (sin IVA de venta).
 * La fila SPEI = `caseRefundComponents(A) − caseRefundComponents(stripe)` componente a componente: como la
 * función es monótona, ningún componente de la fila SPEI es negativo y la suma es `caseRefundComponents(A)` ±0.
 */
export function caseRefundComponents(x: number, ctx: CaseRefundContext): RefundComponents {
  if (x <= 0) {
    return { amountCents: 0, merchandiseCents: 0, merchandiseIvaCents: 0, shippingCents: 0, shippingIvaCents: 0, processingFeeCents: 0, compensationCents: 0 };
  }
  const Q = ctx.paidCents;
  if (x <= Q) {
    const fee = Q > 0 ? Math.floor((x * ctx.feeShareCents) / Q) : 0;
    const merchandise = x - fee;
    return {
      amountCents: x,
      merchandiseCents: merchandise,
      merchandiseIvaCents: merchandise - taxBaseCentsOf(merchandise, ctx.ivaRatePct),
      shippingCents: 0,
      shippingIvaCents: 0,
      processingFeeCents: fee,
      compensationCents: 0,
    };
  }
  const P = ctx.unitPriceCents;
  return {
    amountCents: x,
    merchandiseCents: P,
    merchandiseIvaCents: P - taxBaseCentsOf(P, ctx.ivaRatePct),
    shippingCents: 0,
    shippingIvaCents: 0,
    processingFeeCents: ctx.feeShareCents,
    compensationCents: x - Q,
  };
}

/** `a − b` componente a componente (la fila SPEI de un reembolso de caso, §M4-SHIP.15.5). */
export function subtractRefundComponents(a: RefundComponents, b: RefundComponents): RefundComponents {
  return {
    amountCents: a.amountCents - b.amountCents,
    merchandiseCents: a.merchandiseCents - b.merchandiseCents,
    merchandiseIvaCents: a.merchandiseIvaCents - b.merchandiseIvaCents,
    shippingCents: a.shippingCents - b.shippingCents,
    shippingIvaCents: a.shippingIvaCents - b.shippingIvaCents,
    processingFeeCents: a.processingFeeCents - b.processingFeeCents,
    compensationCents: a.compensationCents - b.compensationCents,
  };
}

/**
 * ⭐💰 v1.81 (API_CONTRACT §M4-SHIP.19.11, §19.19.4) — el IVA del COSTO de una guía de Skydropx cuando el proveedor no
 * da la línea (`vat_fee: null`) o el total de la compra derivó del cotizado: **16/116** de `(total − tarifa de gestión)`.
 * Es la regla que el panel MIDIÓ (levantamiento M1; PROD §4.3: `vat_fee = 16 % × (amount + extras)`), ⛔ NO el dial
 * `iva_pct`: el P&L histórico no cambia si el dial se mueve (`IVA-5`). Fracción entera, sin coma flotante en el divisor.
 */
export const SKYDROPX_IVA_FRACTION = { numerator: 16, denominator: 116 } as const;

/** `round(taxableCents × 16/116)` en aritmética entera (half-up de `Math.round` sobre el cociente exacto). */
export function skydropxComputedIvaCents(taxableCents: number): number {
  return Math.round((taxableCents * SKYDROPX_IVA_FRACTION.numerator) / SKYDROPX_IVA_FRACTION.denominator);
}

// ================================================================================================================
// 💰 v1.110⟨descuentos⟩ (API_CONTRACT §DSC.2–§DSC.3) — CÓDIGOS DE DESCUENTO: elegibilidad, monto nominal y reparto.
// PURO (sin BD ni reloj). El orden del cálculo completo (descuento → umbral → caja → IVA y comisión) lo arma
// `modules/discounts/discount-pricing.ts` llamando a ESTAS dos y a los desgloses de siempre (I-2: misma llamada).
// ================================================================================================================

/** El tipo de una línea para el filtro `productScopes` (accesorio y energía suelta = `accessory`; el paquete, aparte). */
export type DiscountLineType = 'raw' | 'graded' | 'sealed' | 'accessory' | 'energy_bundle';

/**
 * Una línea cobrable del carrito, con su precio EXHIBIDO por unidad `P` (IVA dentro) y su cantidad. `group` fija el orden
 * canónico del reparto (§DSC.3: piezas por `id` asc, luego accesorios por `id` asc); el paquete nunca reparte.
 */
export interface DiscountCartLine {
  id: string;
  group: 'piece' | 'accessory' | 'bundle';
  type: DiscountLineType;
  unitPriceCents: number;
  quantity: number;
}

/** Los términos del código que la aritmética mira (el resto —vigencia, usos— lo decide `discounts/`). */
export interface DiscountTerms {
  kind: 'percent' | 'fixed_amount' | 'free_shipping';
  percentPct: number | null;
  amountCents: number | null;
  maxDiscountCents: number | null;
  minSubtotalCents: number | null;
  /** `[]` = todos los tipos. */
  productScopes: readonly string[];
  /** `[]` = ambos destinos; el retiro cuenta como `direct_ship`. */
  destinations: readonly string[];
}

export type DiscountOfResult =
  | {
      ok: true;
      eligible: DiscountCartLine[];
      /** `B` = Σ P·q de las elegibles. */
      eligibleSubtotalCents: number;
      /** `D0` ya recortado a `B − U` (I-4: cada unidad elegible conserva ≥ 1 centavo). `free_shipping` ⇒ 0. */
      nominalCents: number;
      /**
       * v1.110.3 (§DSC.2, DCO-B21) — «llegó al tope que fijaste»: `percent ∧ maxDiscountCents ≠ null ∧ floor(B·pct/100) >
       * maxDiscountCents`, en BigInt. ⛔ El recorte por `B`, por I-4 o por el residuo de §DSC.3 NO es `capped`. Nadie lo
       * recalcula fuera de aquí (la vista previa lo reenvía, TL-DSC-1).
       */
      capped: boolean;
    }
  | { ok: false; reason: 'DESTINATION' | 'NO_ELIGIBLE_ITEMS' | 'MIN_SUBTOTAL'; details: Record<string, number | string[]> };

/**
 * §DSC.2 — línea elegible ⇔ no es paquete de energías [D9] ∧ su tipo cabe en `productScopes` ∧ el destino cabe en
 * `destinations`. Mínimo [D7] sobre `B` ANTES del descuento, inclusivo. Nominal: `percent` ⇒ `floor(B·pct/100)` con tope
 * opcional; `fixed_amount` ⇒ `min(amount, B)`; `free_shipping` ⇒ 0. Luego `D0 = min(D0, B − U)` (I-4).
 * Aritmética en BigInt: `B × pct` no cabe en un `number` exacto para carritos enormes.
 */
export function discountOf(
  lines: readonly DiscountCartLine[],
  terms: DiscountTerms,
  ctx: { destination: 'vault' | 'direct_ship' },
): DiscountOfResult {
  if (terms.destinations.length > 0 && !terms.destinations.includes(ctx.destination)) {
    // v1.110.3 (§DSC.6 `details` mínimos, pentest DSC-1): `DESTINATION` se pinta por pantalla ⇒ `{}`.
    return { ok: false, reason: 'DESTINATION', details: {} };
  }
  const eligible = lines.filter(
    (l) => l.type !== 'energy_bundle' && l.quantity > 0 && (terms.productScopes.length === 0 || terms.productScopes.includes(l.type)),
  );
  if (eligible.length === 0) {
    return { ok: false, reason: 'NO_ELIGIBLE_ITEMS', details: { productScopes: [...terms.productScopes] } };
  }
  let B = 0n;
  let U = 0n;
  for (const l of eligible) {
    B += BigInt(l.unitPriceCents) * BigInt(l.quantity);
    U += BigInt(l.quantity);
  }
  if (terms.minSubtotalCents !== null && B < BigInt(terms.minSubtotalCents)) {
    return {
      ok: false,
      reason: 'MIN_SUBTOTAL',
      // v1.110.3 (§DSC.6): solo lo que el texto usa («te faltan $X»); ⛔ ni `minSubtotalCents`.
      details: { missingCents: Number(BigInt(terms.minSubtotalCents) - B) },
    };
  }
  let D0 = 0n;
  let capped = false;
  if (terms.kind === 'percent') {
    D0 = (B * BigInt(terms.percentPct ?? 0)) / 100n; // la división de BigInt trunca = floor para no negativos
    if (terms.maxDiscountCents !== null && D0 > BigInt(terms.maxDiscountCents)) {
      D0 = BigInt(terms.maxDiscountCents);
      capped = true;
    }
  } else if (terms.kind === 'fixed_amount') {
    const amount = BigInt(terms.amountCents ?? 0);
    D0 = amount < B ? amount : B;
  }
  if (D0 > B - U) D0 = B - U;
  return { ok: true, eligible, eligibleSubtotalCents: Number(B), nominalCents: Number(D0), capped };
}

const DISCOUNT_GROUP_ORDER: Record<DiscountCartLine['group'], number> = { piece: 0, accessory: 1, bundle: 2 };

/**
 * §DSC.3 — reparto POR UNIDAD al centavo, residuo por MAYOR RESTO, cada unidad conserva ≥ 1 centavo.
 * `uᵢ = floor(D0·Pᵢ/B)`, `restᵢ = (D0·Pᵢ) mod B`, `R = D0 − Σ qᵢ·uᵢ`; pasadas por (`restᵢ` desc, `i` asc) dando +1 a toda
 * línea con `qᵢ ≤ R` y `uᵢ + 1 ≤ Pᵢ − 1`, mientras alguna tome. Devuelve `D = D0 − R` (exacto: `Σ qᵢ·uᵢ = D`) y `uᵢ` por id.
 * ⛔ La pantalla y el cobro usan `D`, nunca `D0` (puede quedar `R > 0` con líneas de `q ≥ 2`).
 */
export function allocateDiscount(
  eligible: readonly DiscountCartLine[],
  nominalCents: number,
): { discountCents: number; unitDiscountCents: Map<string, number> } {
  const ordered = eligible
    .map((l, idx) => ({ l, idx }))
    .sort(
      (a, b) =>
        DISCOUNT_GROUP_ORDER[a.l.group] - DISCOUNT_GROUP_ORDER[b.l.group] ||
        (a.l.id < b.l.id ? -1 : a.l.id > b.l.id ? 1 : a.idx - b.idx),
    )
    .map((x) => x.l);
  const out = new Map<string, number>();
  const D0 = BigInt(nominalCents);
  if (ordered.length === 0 || D0 <= 0n) {
    for (const l of ordered) out.set(l.id, 0);
    return { discountCents: 0, unitDiscountCents: out };
  }
  let B = 0n;
  let U = 0n;
  for (const l of ordered) {
    B += BigInt(l.unitPriceCents) * BigInt(l.quantity);
    U += BigInt(l.quantity);
  }
  if (D0 > B - U) throw new Error('allocateDiscount: nominal above B − U (I-4)');
  const rows = ordered.map((l, i) => {
    const P = BigInt(l.unitPriceCents);
    return { i, l, P, q: BigInt(l.quantity), u: (D0 * P) / B, rest: (D0 * P) % B };
  });
  let R = D0;
  for (const r of rows) R -= r.q * r.u;
  const byRest = [...rows].sort((a, b) => (a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1));
  for (let took = true; took && R > 0n; ) {
    took = false;
    for (const r of byRest) {
      if (r.q <= R && r.u + 1n <= r.P - 1n) {
        r.u += 1n;
        R -= r.q;
        took = true;
      }
    }
  }
  for (const r of rows) out.set(r.l.id, Number(r.u));
  return { discountCents: Number(D0 - R), unitDiscountCents: out };
}

// ═════════════════════════════ §PISO-COSTO F1 (API_CONTRACT_PISO_COSTO §1) ═════════════════════════════

/** Lo que `netOfSaleCents` lee de los diales: `iva_pct` (entero), comisión (fracción), fijo (¢) y si el fijo entra (P1 = sí). */
export interface NetOfSaleConfig {
  ivaRatePct: number;
  stripePct: number;
  stripeFixedCents: number;
  includeFixed: boolean;
}

/**
 * ⭐ Neto de venta de UNA pieza vendida a `P` (IVA dentro), UNA función para el freno, el panel y el reporte:
 * `N(P) = taxBase(P) − round(round(P·pct)·(1+fr)) − fijoParte`, con `fr = iva_pct/100` (el IVA de la comisión sale de `iva_pct`, v1.40)
 * y `fijoParte = round(fijo·(1+fr))` (0 si `includeFixed=false`). Enteros; mismo redondeo (`Math.round`) que `estimateStripeFeeCents`.
 */
export function netOfSaleCents(priceCents: number, cfg: NetOfSaleConfig): number {
  const feeIva = 1 + cfg.ivaRatePct / 100;
  const fee = Math.round(Math.round(priceCents * cfg.stripePct) * feeIva);
  const fixed = cfg.includeFixed ? Math.round(cfg.stripeFixedCents * feeIva) : 0;
  return taxBaseCentsOf(priceCents, cfg.ivaRatePct) - fee - fixed;
}

/** Margen de vender a `P` con costo neto `C`: `marginCents = N(P) − C`, `marginBps = round(marginCents·10000 / C)`. */
export function marginOfCents(priceCents: number, costCents: number, cfg: NetOfSaleConfig): { netCents: number; marginCents: number; marginBps: number } {
  const netCents = netOfSaleCents(priceCents, cfg);
  const marginCents = netCents - costCents;
  return { netCents, marginCents, marginBps: costCents > 0 ? Math.round((marginCents * 10_000) / costCents) : 0 };
}

const PRICE_SEARCH_MAX_STEPS = 20_000;

/**
 * El MENOR `P` en pesos enteros (múltiplo de 100, ≥ 100) que cumple `ok(P)`: arranque cerrado desde `targetNetCents` y ajuste de pesos
 * en ambos sentidos hasta `ok(P) ∧ ¬ok(P−100)` (el redondeo puede romper la monotonía por 1 ¢; aquí se corrige, PC-16).
 */
function smallestPesoPrice(targetNetCents: number, cfg: NetOfSaleConfig, ok: (p: number) => boolean): number {
  const feeIva = 1 + cfg.ivaRatePct / 100;
  const perCent = 100 / (100 + cfg.ivaRatePct) - cfg.stripePct * feeIva;
  const fixed = cfg.includeFixed ? Math.round(cfg.stripeFixedCents * feeIva) : 0;
  let p = perCent > 0 ? Math.ceil((targetNetCents + fixed) / perCent / 100) * 100 : 100;
  p = Math.max(100, p);
  for (let i = 0; i < PRICE_SEARCH_MAX_STEPS && !ok(p); i++) p += 100;
  for (let i = 0; i < PRICE_SEARCH_MAX_STEPS && p - 100 >= 100 && ok(p - 100); i++) p -= 100;
  return p;
}

/** Equilibrio `Be`: menor `P` en pesos con `N(P) ≥ C`. */
export function breakevenPriceCents(costCents: number, cfg: NetOfSaleConfig): number {
  return smallestPesoPrice(costCents, cfg, (p) => netOfSaleCents(p, cfg) >= costCents);
}

/** Sugerido `Ps`: menor `P` en pesos con `marginBps ≥ suggestBps` (PC-17/PC-21). */
export function suggestedPriceCents(costCents: number, suggestBps: number, cfg: NetOfSaleConfig): number {
  const target = Math.ceil((costCents * (10_000 + suggestBps)) / 10_000);
  return smallestPesoPrice(target, cfg, (p) => marginOfCents(p, costCents, cfg).marginBps >= suggestBps);
}
