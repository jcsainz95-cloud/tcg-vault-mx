/**
 * settings.constants.ts — Diales M10 (ConfigSetting). ARCHITECTURE §3.2, §5.1.
 * Los valores viven en DB (editables sin redeploy). Aquí solo las KEYS y los DEFAULTS.
 */
// MERGE v1.50.2: se BORRA `import { TIER_IDS, isTierId } from '../../common/pricing-tiers'` — P-48
// (§4.36.2) retiró `pricing_tier_map` y con él `common/pricing-tiers.ts`. Sus únicos usos en este
// archivo eran el validador de esa clave retirada.
// v1.50-graded-estimate (M-42, §4.38): seeds + validadores del «gancho de grading» viven en la zona
// compartida `common/graded-estimate.ts` (pura, sin infra), igual que `pricing-curve.ts`. Aquí solo se
// cablean como diales.
import { SealedSubtype } from '@prisma/client';
import { REPORT_SETTING_DEFAULTS, REPORT_SETTING_KEYS, REPORT_SETTING_VALIDATORS } from '../admin/reports-a/report-settings';
import { validateSpanishMarketPct } from '../../common/card-version';
import { STORE_CREDIT_BONUS_PCT_MAX, validateStoreCreditScope } from '../../common/store-credit';
import {
  DEFAULT_GRADED_ESTIMATE_FRESHNESS_DAYS,
  DEFAULT_GRADED_ESTIMATE_GRADES,
  DEFAULT_GRADED_ESTIMATE_HIGHLIGHT_GRADES,
  DEFAULT_GRADED_ESTIMATE_MANUAL_FRESHNESS_DAYS,
  DEFAULT_GRADED_ESTIMATE_MAX_RAW_MULTIPLE,
  DEFAULT_GRADED_ESTIMATE_MIN_SAMPLE_COUNT,
  DEFAULT_GRADED_ESTIMATE_SOURCE_STAT,
  DEFAULT_GRADING_COST_TIERS,
  DEFAULT_GRADING_MIN_UPSIDE_PCT,
  GRADED_ESTIMATE_FRESHNESS_DAYS_MAX,
  GRADED_ESTIMATE_FRESHNESS_DAYS_MIN,
  GRADED_ESTIMATE_GRADE_VALUES,
  GRADING_MIN_UPSIDE_PCT_MAX,
  validateGradedEstimateManualFreshnessDays,
  validateGradedEstimateMaxRawMultiple,
  validateGradedEstimateMinSampleCount,
  validateGradedEstimateSourceStat,
  validateGradingCostTiers,
} from '../../common/graded-estimate';
// v2.0 (P-48, §4.36.2): la CURVA vive en `common/` (zona compartida, sin infra) para que el seed, las
// migraciones y los tests la compartan con el runtime. Aquí solo se declara su KEY, su DEFAULT y su
// validador de puerta; la matemática y los invariantes V1–V8 NO se duplican.
import {
  DEFAULT_PRICING_CURVE,
  DEFAULT_SALE_PREMIUM_FLOOR_POLICY,
  validatePremiumFloorSalePublish,
  validatePricingCurve,
} from '../../common/pricing-curve';
// v1.63 (§M2-F.1, §4.43c): la regla de resolución del MODO de la FX vive en `common/` (mismo motivo
// que la curva: la comparten `FxService` y este módulo, y `FxService` ya depende de éste). Aquí solo
// se declaran su KEY, su DEFAULT (el sentinel) y su validador de puerta.
// v1.63.4 (§M2-F.8, `FX-24`): y la BANDA de la tasa viene del mismo sitio, por la misma razón
// elevada al cuadrado — la comparten las DOS puertas de escritura (esta y el parser de la SIE), así
// que aquí ⛔ NO se escribe ningún literal `1` ni `1000`.
import {
  FX_RATE_BAND_TEXT,
  FX_RATE_MAX,
  FX_RATE_MIN,
  FX_RATE_MODE_LEGACY,
  FX_RATE_MODE_STORED_VALUES,
  isFxRateInBand,
} from '../../common/fx-mode';
import { SEALED_SUBTYPE_VALUES } from '../../common/enum-values';
import { MAX_CENTS } from '../../common/money';
// v1.91⟨precios⟩ (M-75, §PRE.G): los seeds y validadores de los CINCO diales del árbitro viven en la zona
// compartida `common/robust-market.ts` (pura), igual que la curva y el FX. Aquí solo se cablean.
import {
  DEFAULT_PRICE_ARBITER_FRESHNESS_DAYS,
  DEFAULT_PRICE_ARBITER_SOURCES,
  DEFAULT_PRICE_CONSENSUS_TOLERANCE_PCT,
  DEFAULT_PRICE_JUMP_FACTOR,
  DEFAULT_PRICE_JUMP_FACTOR_BUY,
  validatePriceArbiterFreshnessDays,
  validatePriceArbiterSources,
  validatePriceConsensusTolerancePct,
  validatePriceJumpFactor,
} from '../../common/robust-market';
// ⭐💰 v1.81 (M-66 = `M-SDX-D`, §M4-SHIP.19.19.12): los diales de Skydropx — seeds y validadores PUROS en su fichero.
import {
  DEFAULT_SHIPPING_DROPOFF_POINTS,
  DEFAULT_SHIPPING_INSURANCE_CAP_CENTS,
  DEFAULT_SHIPPING_INSURANCE_CURVE_AUTO,
  DEFAULT_SHIPPING_INSURANCE_FLOOR_CENTS,
  DEFAULT_SHIPPING_INSURANCE_MODE,
  DEFAULT_SHIPPING_INSURANCE_STEP_CENTS,
  DEFAULT_SHIPPING_INSURANCE_TIERS,
  rejectInsuranceCurveWrite,
  validateInsuranceCap,
  validateInsuranceFloor,
  validateInsuranceMode,
  validateInsuranceStep,
  validateConsignmentNote,
  validateDropoffPoints,
  validateInsuranceTiers,
  validateIntRange,
  validateOriginSnapshot,
  validateOriginTemplateId,
  validatePreferredCarriers,
  validateShippingLabelFormat,
  validateShippingLabelPurchase,
  validateShippingProvider,
  validateNonNegIntCents,
  validateSpendAlertsDisabled,
} from './shipping-dials';
import { DECKS_FLOOR_DEFAULT_CENTS, isValidDecksFloorCents } from '../pricing/decks-floor';
export const SettingKey = {
  SHIPPING_FEE_CENTS: 'shipping_fee_cents',
  APORTACION_PCT: 'aportacion_pct',
  IVA_PCT: 'iva_pct',
  // ⭐⭐ v1.64-iva-inclusive (M-50, `ARCHITECTURE §4.44.g` / `API_CONTRACT §M10-IVA.1`) — EL DIAL DE
  // TRASLACIÓN. Es una **FRACCIÓN DE TRASLACIÓN** en puntos porcentuales enteros `[0,100]`,
  // ⛔ **NO son puntos de IVA** y ⛔ **NO es la tasa**: `iva_pct` sigue siendo la TASA y la fuente
  // ÚNICA del IVA de la comisión de Stripe. **Son dos filas independientes y ninguna deriva de la
  // otra** — `getStripeFee()` ⛔ NUNCA lee esta clave (candado `IVA-7`): si el dial de traslación
  // entrara ahí, **mover un precio movería una comisión**.
  //
  // ⚠️ **NO está en `SETTING_DTO_MAP`, y eso SIGUE VIGENTE**: no se puede escribir por
  // `PUT /admin/settings` (que valida contra ese mapa con `hasOwnProperty` ⇒ `422` clave desconocida;
  // mismo precedente exacto que `stripeFeeIvaPct` desde v1.40 y que `fxRateMode`). Su **única**
  // puerta es `PUT /admin/settings/iva-transfer` **con acuse del costo en pesos**
  // (§M10-IVA.2, candado `IVA-8(b)/(c)`). *Un dial que gobierna dinero y cuyo único guardián es una
  // pantalla no tiene guardián.*
  //
  // ⛔⛔ **DEROGADO (v1.74 / D56 / `API_CONTRACT §M10-IVA.9.b`, `ARCHITECTURE §4.55.2`, 2026-09-14):**
  // este párrafo decía *«…y esa puerta abre en el **DEPLOY 2**»* y decía, en presente, *«DEPLOY 1: la
  // fila existe pero NADIE la lee»*. **No hay deploy 2**: el dueño decidió UN SOLO despliegue
  // (pregunta 82) porque *«la tienda no ha procesado ninguna venta real»* (`HECHOS.md` 2026-09-14) y
  // **una cautela que protege un conjunto vacío no protege nada**. ⇒ **La puerta abre AQUÍ**, y este
  // dial **SÍ se lee**: `GET /admin/settings/iva-transfer` y `PUT /admin/settings/iva-transfer`
  // (`settings.controller.ts`, `modules/settings/iva-transfer.ts`).
  //
  // ⛔ **La derogación es de UNA frase y de ninguna más** (`§M10-IVA.9.b`, tabla fila a fila):
  // siguen **vigentes e intactos** «no está en `SETTING_DTO_MAP` a propósito», «su única puerta es
  // `PUT /admin/settings/iva-transfer`» y «con acuse del costo en pesos» —`422
  // IVA_TRANSFER_ACK_REQUIRED` y `409 IVA_TRANSFER_ACK_STALE` **no se aflojan** por adelantar la
  // puerta—. *Un comentario que contradice al contrato en el fichero que gobierna un dial de dinero
  // es una trampa de diagnóstico, y este proyecto ya pagó una (`ARCHITECTURE §4.35a`).*
  IVA_TRANSFER_PCT: 'iva_transfer_pct',
  SALES_MARKUP_PCT: 'sales_markup_pct',
  STRIPE_FEE_PCT: 'stripe_fee_pct',
  // §REPORTES-CEO F2b (§3b): mes (1..12) en que empieza el año de los consolidados. NO afecta precios. Ausente o inválido ⇒ 1.
  FISCAL_YEAR_START_MONTH: 'fiscal_year_start_month',
  // §REPORTES-A (API_CONTRACT_REPORTES_A §3): ajustes de los reportes. ⛔ NO están en `SETTING_DTO_MAP`: su única puerta es
  // `GET/PUT /admin/reports/settings` (`PUT /admin/settings` con estas claves ⇒ 422; `GET /admin/settings` no las lista).
  REPORTS_ATTENTION_BPS: REPORT_SETTING_KEYS.attentionBps,
  REPORTS_MARGIN_DROP_BPS: REPORT_SETTING_KEYS.marginDropBps,
  REPORTS_MIN_MARGIN_BPS: REPORT_SETTING_KEYS.minMarginBps,
  REPORTS_SALES_GOAL_MONTH_CENTS: REPORT_SETTING_KEYS.monthlyGoalCents,
  REPORTS_IDLE_DAYS: REPORT_SETTING_KEYS.idleDays,
  REPORTS_JUNTA_SECTIONS: REPORT_SETTING_KEYS.juntaSections,
  REPORTS_RANKING_SIZE: REPORT_SETTING_KEYS.rankingSize,
  STRIPE_FEE_FIXED_CENTS: 'stripe_fee_fixed_cents',
  // v1.40 (Enmienda A, P-37): el dial `STRIPE_FEE_IVA_PCT` se RETIRA. El IVA que Stripe MX cobra
  // sobre su comisión se deriva ahora de `IVA_PCT` (fuente única; ver settings.service.getStripeFee).
  // La clave de BD `stripe_fee_iva_pct` queda deprecada e inerte (nadie la lee); sin migración.
  BUYLIST_CAP_PER_REQUEST_CENTS: 'buylist_cap_per_request_cents',
  BUYLIST_CAP_PER_MONTH_CENTS: 'buylist_cap_per_month_cents',
  INE_THRESHOLD_CENTS: 'ine_threshold_cents',
  REPO_CAP_PER_CARD_CENTS: 'repo_cap_per_card_cents',
  FX_BUFFER_PCT: 'fx_buffer_pct',
  FX_MANUAL_OVERRIDE_RATE: 'fx_manual_override_rate',
  // ⭐ v1.63 (§M2-F.1 / §4.43) — EL MODO del tipo de cambio, **separado del VALOR**. Hasta v1.62.2 el
  // modo se INFERÍA de si `fx_manual_override_rate` estaba o no estaba, así que «apagar el manual»
  // significaba BORRAR el número. Esa inferencia ERA el defecto.
  // ⛔ NO está en `SETTING_DTO_MAP`: no se lee ni se edita por `PUT /admin/settings` (enviarlo cae en
  // 422 «unknown setting key», igual que `pricing_curve` o `sealed_spread_*`). Su ÚNICA puerta es
  // `PUT /admin/fx/mode`, que es la que impone las precondiciones y la bitácora dedicada.
  FX_RATE_MODE: 'fx_rate_mode',
  PRICING_PROVIDER_RAW: 'pricing_provider_raw',
  PRICING_PROVIDER_GRADED: 'pricing_provider_graded',
  PRICING_PROVIDER_SEALED: 'pricing_provider_sealed',
  // Proveedor de la INGESTA MASIVA de precios (`BulkPriceProvider`), distinto de los
  // `pricing_provider_*` per-carta de arriba. ⚠️ v1.65 (D-PP-1): enum, semántica, seed y rollback los
  // fija `API_CONTRACT §M10-PP` (`I-PP1`…`I-PP5`); aquí se CITA y no se transcribe (§0-B.3 regla 8).
  // *El texto anterior describía el seed y el flip previsto, y fue una de las cinco copias del
  // literal que produjeron la contradicción de `ARCHITECTURE §4.35a(a)`.*
  PRICE_PROVIDER: 'price_provider',
  // v1.19-sealed-tcgcsv (§4.19e): dial FAIL-CLOSED de la ingesta de la referencia de mercado
  // del SELLADO vía TCGCSV (job `sealed-price-ingest`). Valores `tcgcsv | off`, seed `off`:
  // al desplegar NO se ingiere nada hasta que devops valide el esquema real en staging y
  // flipee el dial (mismo patrón de rollout money-safe que `price_provider`). Rollback = `off`
  // (los PriceReference ya escritos permanecen, informativos e inertes).
  SEALED_PRICE_SOURCE: 'sealed_price_source',
  // v2.0 (P-48, §4.36.2/§4.36.9b) — RETIRADAS: `buylist_price_rules`, `buylist_price_fallback_pct`,
  // `sales_price_rules`, `sales_price_fallback_pct` y `pricing_tier_map`. Las cinco las reemplaza UNA
  // sola clave, `pricing_curve` (abajo). Ya no se leen, ni se escriben, ni se siembran; sus filas
  // quedan huérfanas e inertes en `ConfigSetting` A PROPÓSITO (no se borran en la migración: borrar
  // config en el mismo paso que cambia la matemática elimina la vía de diagnóstico y el rollback
  // barato). Mismo precedente que `rarity_map` (v1.32).
  // v2.0 (P-48, §4.36.2, M-41.7): LA CURVA — UNA sola clave que reemplaza a las CINCO de arriba
  // (`sales_price_rules`, `sales_price_fallback_pct`, `buylist_price_rules`,
  // `buylist_price_fallback_pct`, `pricing_tier_map`). Es UNA y no dos (venta/compra) a propósito: el
  // invariante «la compra queda por debajo de la venta en todo el dominio» es CRUZADO (depende de las
  // dos curvas + piso + bin a la vez); con dos claves, dos PUT sucesivos abren una ventana en la que se
  // compra por encima de lo que se vende. Con una, la validación es ATÓMICA por construcción.
  // Editable SOLO por `GET/PUT /admin/pricing/curve` (como los spreads del sellado): NO se expone en
  // `SETTING_DTO_MAP`, así que `PUT /admin/settings` no la toca.
  PRICING_CURVE: 'pricing_curve',
  // ⭐ v1.80.8.5 (API_CONTRACT §M2 `M2-PF`, ARCHITECTURE §4.36.5 c-ter, MONEY) — el dial del guardarraíl
  // «premium en el piso» del eje de VENTA: `{ mode: 'all'|'none'|'only', rarities }`. Seed y valor sin
  // fila = `{ mode:'only', rarities:['Double Rare','Rare Holo EX'] }` (decisión del dueño, HECHOS
  // 2026-10-04). Se expone en `GET/PUT /admin/settings` (`premiumFloorSalePublish`). ⛔ La COMPRA no lo
  // lee: usa la constante `BUY_PREMIUM_FLOOR_POLICY`. Lector único: `PricingService.loadSalePremiumFloorPolicy`.
  PREMIUM_FLOOR_SALE_PUBLISH: 'premium_floor_sale_publish',
  // v1.23-sealed-sales (§4.23c): spreads de VENTA del SELLADO por presentación + fallback global.
  // Mecanismo INDEPENDIENTE de la curva de precios (v2.0, §4.36): el sellado no interpola, usa
  // `pct` = markup ARRIBA de mercado por SealedSubtype (NO % de la referencia como en buylist).
  // Editables por endpoints M2 dedicados (GET/PUT /admin/pricing/sealed-spreads), NO por
  // PUT /admin/settings. money.computeSealedSalePrice.
  SEALED_SPREAD_PCT_BY_SUBTYPE: 'sealed_spread_pct_by_subtype',
  SEALED_SPREAD_FALLBACK_PCT: 'sealed_spread_fallback_pct',
  // v1.23-sealed-sales (§4.23h): feature flags (seed off) de los endpoints §2-S. Con off el
  // endpoint responde 404 FEATURE_DISABLED. Expuestos en el DTO de M10 (sealedValueTrend/
  // sealedRestockAlerts) y editables por PUT /admin/settings (a diferencia de los spreads).
  SEALED_VALUE_TREND: 'sealed_value_trend',
  SEALED_RESTOCK_ALERTS: 'sealed_restock_alerts',
  // Retención de INE (días desde el cierre/pago de la solicitud) antes de purgar imágenes.
  // Dial interno (LFPDPPP): NO se expone en el DTO de M10 hasta que el arquitecto lo
  // formalice en el contrato (ver docs/BACKEND_NOTES.md).
  INE_RETENTION_DAYS: 'ine_retention_days',
  // v1.44-graded-estimate (M-41, §4.38d) + v1.51 (M-46, §4.38r): «gancho de grading» — ONCE claves,
  // DATA/seed (sin DDL): **10 de M2** + **1 de M10** (el dial único, abajo).
  // Las de M2 se editan en M2 (GET/PUT /admin/pricing/graded-estimates), NO por
  // PUT /admin/settings (mismo criterio que los spreads del sellado). `grading_cost_tiers` y
  // `grading_min_upside_pct` gobiernan EXCLUSIVAMENTE la CURADURÍA (teja/vitrina): subir el umbral vacía
  // la vitrina pero la FICHA sigue mostrando sus estimados (partición §4.38-0).
  GRADED_ESTIMATE_GRADES: 'graded_estimate_grades',
  GRADED_ESTIMATE_HIGHLIGHT_GRADES: 'graded_estimate_highlight_grades',
  GRADED_ESTIMATE_FRESHNESS_DAYS: 'graded_estimate_freshness_days',
  GRADING_COST_TIERS: 'grading_cost_tiers',
  GRADING_MIN_UPSIDE_PCT: 'grading_min_upside_pct',
  // ⛔ v1.51 (M-46, §4.38r): `graded_estimates_enabled` RETIRADA — la sustituye `grading_hook_enabled`.
  // ===== v1.50.2 (§4.38k/h) — las 5 claves de M2 del gate de confianza y del ingest =====
  // Se editan en `PUT /admin/pricing/graded-estimates` (NO aquí, igual que las otras cinco de arriba):
  // el recurso dedicado es el único que puede validar invariantes ENTRE filas.
  GRADED_ESTIMATE_MANUAL_FRESHNESS_DAYS: 'graded_estimate_manual_freshness_days',
  GRADED_ESTIMATE_MAX_RAW_MULTIPLE: 'graded_estimate_max_raw_multiple',
  GRADED_ESTIMATE_MIN_SAMPLE_COUNT: 'graded_estimate_min_sample_count',
  GRADED_ESTIMATE_SOURCE_STAT: 'graded_estimate_source_stat',
  // ⛔ v1.113⟨portada⟩ (M-93, §DYN.3): `graded_estimate_ingest_max_cards_per_run` RETIRADA — el corte por corrida deja de
  // existir; lo sustituye el tope de créditos por día CDMX (`graded_estimate_daily_credit_cap`, abajo). Ver RETIRED_SETTING_KEYS.
  // ⛔ v1.51 (M-46, §4.38r): `graded_estimate_ingest_enabled` RETIRADA — absorbida por el dial único.
  //
  // ===== v1.51 (M-46, §4.38r) — EL DIAL DEL GANCHO, uno solo. DATA/seed, SIN DDL =====
  // Gobierna las DOS cosas: la EXHIBICIÓN (ficha/teja/vitrina) y la OBTENCIÓN (créditos + escrituras
  // del ingest de fase 2). Seed `off` FAIL-CLOSED; expuesto en el DTO de M10 y editable por
  // PUT /admin/settings (patrón `sealedValueTrend`), auditado y sin redeploy.
  //
  // ⚠️ Encenderlo es un ACTO DE DINERO, no un ajuste de vitrina (§4.38r.3): publica una afirmación
  // comercial **y** arranca el consumo de créditos de un proveedor de paga **y** empieza a escribir
  // precios. Precondiciones del primer `off → on` de un entorno en §4.38(r.3.1).
  //
  // ⚠️ Por qué la clave es NUEVA y no se reusó `graded_estimates_enabled` (§4.38r.1 — es LA decisión
  // de seguridad de M-46): producción tiene esa fila en `"on"`. Reusarla habría ENSANCHADO el
  // significado de un valor ya almacenado («publica» → «publica y gasta y escribe precios») y el
  // siguiente tick del cron (2×/día, ≤12 h, sin humano) habría sido la primera factura del dueño. Con
  // clave nueva, NINGÚN valor guardado en NINGÚN entorno puede armar el dial: todos aterrizan en `off`
  // y existe exactamente UNA forma de encenderlo — un `PUT` humano desde el back-office.
  GRADING_HOOK_ENABLED: 'grading_hook_enabled',
  // v1.1 (M-9): frontera por defecto del sync de catálogo (POST /admin/catalog/sync sin setId).
  // Formato pokemontcg.io `yyyy/MM/dd`. ConfigSetting de primera clase: expuesto en el DTO de
  // M10 (`catalogSyncFromDate`), legible y editable por GET/PUT /admin/settings.
  CATALOG_SYNC_FROM_DATE: 'catalog_sync_from_date',
  // §MOTOR-CARTAS lote 1 (B2): `tcgcsv` (default) | `pokemontcg_first` (reversa sin publicar, solo antes del apagón).
  CATALOG_SOURCE: 'catalog_source',
  // v1.80 (§M4-SHIP.8, D-3): tope de reembolsos de 24 h por OPERADOR (`vault_operator`); el súper-admin no tiene.
  OPERATOR_REFUND_CAP_24H_CENTS: 'operator_refund_cap_24h_cents',
  // v1.80.2 (§M4-SHIP.15.5, D-12): múltiplo `k` de la referencia por encima del cual un reembolso de caso se BLOQUEA.
  CASE_REFUND_HARD_MULTIPLIER: 'case_refund_hard_multiplier',
  // ===== v1.91⟨precios⟩ (M-75, §PRE.G / ARCHITECTURE §4.PRE / criterio 882) — LOS CINCO DIALES DEL ÁRBITRO =====
  // DATA/seed (sin DDL), expuestos en `GET/PUT /admin/settings` (el dueño los mueve sin redeploy). Un
  // valor inválido ⇒ `422 VALIDATION_ERROR` como cualquier dial. Los lee `resolveRobustMarket()`/el candado.
  // Dial del CANDADO en VENTA: factor de salto N (seed ×5, P-RP-1). Número ≥ 1.
  PRICE_JUMP_FACTOR: 'price_jump_factor',
  // Dial hermano del candado en COMPRA (seed ×5 = igual que venta, P-RP-1; existe por si el dueño endurece
  // la compra después, criterio 874/875). Número ≥ 1.
  PRICE_JUMP_FACTOR_BUY: 'price_jump_factor_buy',
  // Ventana de obsolescencia del árbitro (seed 7 días, P-RP-5, criterio 881). SEPARADO de los
  // `freshnessDays` de graded (30) para no moverlos. Entero ≥ 1.
  PRICE_ARBITER_FRESHNESS_DAYS: 'price_arbiter_freshness_days',
  // Tolerancia de consenso ±pct alrededor de la mediana (seed 25, P-RP). Entero [0,100].
  PRICE_CONSENSUS_TOLERANCE_PCT: 'price_consensus_tolerance_pct',
  // Fuentes ADMITIDAS que votan el árbitro, en orden de prioridad (seed `['tcgcsv_singles','tcgdex',
  // 'cardmarket']`). Lista de `PriceSource` arbitro-elegibles; ⛔ `pokemontcg_io`/`pokemonpricetracker`
  // NUNCA (aplanan, criterio 883) y `manual` es tier 0 (no vota).
  PRICE_ARBITER_SOURCES: 'price_arbiter_sources',
  // ===== v1.51 (M-46, §4.39l / API_CONTRACT §M10) — LOS DIEZ DIALES DEL CICLO DE ADQUISICIÓN =====
  // `PROJECT.md` §P.10 es el ORIGEN ÚNICO de estos números. Todos viven en `ConfigSetting`, se editan
  // SIN REDEPLOY, quedan AUDITADOS y aplican a solicitudes NUEVAS. Los DIEZ se exponen en el DTO de
  // M10 y se editan por `PUT /admin/settings` (a diferencia de los spreads y del gancho de grading,
  // que tienen recursos M2 propios).
  //
  // ⚠️ CONTEO, para que nadie recuente mal: nueve (3ª ronda) → OCHO (D30 retira el «recorte
  // material») → OCHO (D31 saca el umbral de guía, D33 mete el plazo de emisión) → NUEVE (D34 añade
  // el piso de neto) → DIEZ (v1.51.4 añade la alerta de re-emisión).
  //
  // ⚠️ DOS DIALES RETIRADOS QUE **NO EXISTEN** — verificable POR LO NEGATIVO (criterio 127):
  //   · `buylist_material_haircut_pct` («recorte material», 20%, D28): D30 lo dejó SIN OBJETO.
  //   · `buylist_shipping_threshold_cents` («umbral de guía», D31): con UNA sola banda no hay umbral.
  //   Ninguno se siembra, ninguno se apaga y ninguno queda en 0: **dejan de existir**. Buscarlos en
  //   M10 debe dar NADA, y ninguna conducta del sistema debe depender de ellos. *Un dial que se queda
  //   «por si acaso» es una banda que alguien va a reactivar sin querer, y esa banda mueve dinero.*
  //
  // ⚠️ DOS CLASES DE DIAL (criterio 157), y confundirlas produce columnas que nadie lee:
  //   · Se CONGELAN por solicitud (se COMUNICAN al vendedor y se releerían después): **1, 2 y 7**.
  //   · Son GATES o política interna (se evalúan UNA vez, no se releen, NADA que congelar y NINGUNA
  //     columna): **3, 4, 5, 6, 8, 9 y 10**.
  //     El **10** no es excepción aunque su alerta se lea contra una columna: lo que se persiste es el
  //     CONTEO (`offerReissueCount`, un HECHO), no el UMBRAL (el dial, una POLÍTICA). *El hecho se
  //     guarda; la política se relee* ⇒ mover el dial reevalúa la alerta de todas las filas vivas.
  //
  // Dial 1 — plazo del VENDEDOR para aceptar. Sin respuesta ⇒ `rechazada` (§P.3). Se CONGELA.
  BUYLIST_OFFER_ACCEPT_DEADLINE_BUSINESS_DAYS: 'buylist_offer_accept_deadline_business_days',
  // Dial 2 — plazo del VENDEDOR para enviar tras recibir la guía. Sin envío ⇒ `expirada` (§P.4).
  // Se CONGELA (al entregar la guía, no al aceptar — D31).
  BUYLIST_SHIP_DEADLINE_BUSINESS_DAYS: 'buylist_ship_deadline_business_days',
  // Dial 3 — mínimo de COMPRA sobre el BRUTO cotizado, al CREAR la solicitud (§P.12). Borde
  // INCLUSIVO a favor del VENDEDOR (criterio 158(a)): `quotedTotalCents >= mínimo` CREA. Entra a la
  // validación CRUZADA de abajo. ⚠️ Es el ÚNICO de los diez con superficie PÚBLICA
  // (`GET /buylist/quote-policy`, D43): lo exige el criterio 132(a) («cuánto falta, con el número
  // correcto»), que el 422 server-side NO cubre porque si el botón no procede no se manda nada.
  BUYLIST_MINIMUM_REQUEST_CENTS: 'buylist_minimum_request_cents',
  // Dial 4 — plazo NUESTRO para emitir la oferta (D33). Al vencer, la solicitud CADUCA
  // (`expirada`/`no_offer`) CON CORREO. ⚠️ D38: se cuenta desde `offerIssueClockStartedAt ??
  // createdAt` — cancelar una oferta ENVIADA lo repone ENTERO. De los tres plazos, SOLO el nuestro se
  // repone: los del vendedor ya están por escrito y moverlos sería moverle una fecha prometida.
  BUYLIST_OFFER_ISSUE_DEADLINE_BUSINESS_DAYS: 'buylist_offer_issue_deadline_business_days',
  // Dial 5 — tope del OPERADOR sobre el BRUTO (§P.2, criterio 147). Borde INCLUSIVO a favor del
  // OPERADOR: `offerGrossCents <= tope` sale SOLA. Por encima, la autoriza el súper-admin.
  BUYLIST_OPERATOR_OFFER_CAP_CENTS: 'buylist_operator_offer_cap_cents',
  // Dial 6 — posición por variante que dispara «no comprar» en cartas SIN bounty (§P.2).
  // ⚠️ NUNCA BLOQUEA: es una sugerencia de la mesa de decisión, no una guarda.
  BUYLIST_VARIANT_POSITION_CAP: 'buylist_variant_position_cap',
  // Dial 7 — el ENVÍO que se descuenta y que el correo anuncia; se CONGELA al ofertar (D25).
  // ⚠️ DISTINTO de `shipping_fee_cents` (MX$175, RETIRO al comprador). Se parecen y NO son el mismo
  // número: uno es lo que le COBRAMOS al comprador por mandarle su carta; éste es lo que NOS
  // DESCONTAMOS por traer la del vendedor. Mover uno NO mueve el otro (criterio 127, última línea);
  // unificarlos «porque se parecen» rompería dos flujos a la vez. Entra a la validación CRUZADA.
  BUYLIST_SHIPPING_FEE_CENTS: 'buylist_shipping_fee_cents',
  // Dial 8 — alerta de «ya lo mandé» sin confirmar (§P.13). NO expira nada.
  BUYLIST_SHIPMENT_CONFIRM_ALERT_BUSINESS_DAYS: 'buylist_shipment_confirm_alert_business_days',
  // Dial 9 — NETO mínimo para poder EMITIR una oferta (D34). Estrictamente por debajo ⇒
  // `422 OFFER_NET_BELOW_MINIMUM`; el neto IGUAL al piso SE EMITE (D40). NO gatea el pago ni la
  // aceptación. Entra a la validación CRUZADA. ⚠️ El `0` NO es legal — ver `validateBuylistMinimumOfferNetCents`.
  BUYLIST_MINIMUM_OFFER_NET_CENTS: 'buylist_minimum_offer_net_cents',
  // Dial 10 — a partir de cuántas cancelaciones de oferta ENVIADA la cola de M5 marca ALERTA
  // (v1.51.4, §4.39u). Es la alerta que (o.19) prometió EN VEZ de un tope: NO bloquea, NO expira, NO
  // mueve ningún estado y NO aparece en ningún correo.
  // ⚠️ NO entra en la validación cruzada, y no es un descuido: cuenta ACTOS, no centavos, así que no
  // hay identidad aritmética que preservar. *Meterlo «por simetría» sería inventar una relación entre
  // un número de veces y un monto.*
  BUYLIST_OFFER_REISSUE_ALERT_COUNT: 'buylist_offer_reissue_alert_count',
  // 💰 rev BSD-1 (API_CONTRACT §BSD.9, §BSD.7 reglas 8 y 9): el cierre de una `aceptada` SIN guía a N días NATURALES
  // desde `coalesce(inboundGuideClockStartedAt, acceptedAt)`, y el aviso AG-23 al dueño `warn` días antes. Aplican a las
  // solicitudes EN CURSO (el barrido las lee en cada pasada). Claves nuevas ⇒ basta el default de abajo.
  BUYLIST_GUIDE_CLOSE_CALENDAR_DAYS: 'buylist_guide_close_calendar_days',
  BUYLIST_GUIDE_WARN_DAYS_BEFORE_CLOSE: 'buylist_guide_warn_days_before_close',
  // §BUYLIST-PERSONA (Q2): plazo para entregar en persona, desde el último entre aceptación y marca; vencido ⇒ cierre `persona_no_delivery`.
  BUYLIST_PERSONA_DEADLINE_DAYS: 'buylist_persona_deadline_days',

  // ===========================================================================================
  // ⚠️⚠️ NO ES EL DIAL 11. Es el INTERRUPTOR DEL PASO 6 DE M-46 (B-4).
  // ===========================================================================================
  // La migración de M-46 declara **en mayúsculas** que el CENSO Y TRIAGE HUMANO de las `cotizada`
  // vivas va ANTES de habilitar la regla 7 del barrido, que **NO ES OPCIONAL**, y que sin él «la
  // primera corrida del barrido manda correos reales a vendedores con solicitudes viejas».
  //
  // Hasta v1.51.22 **lo único que separaba el deploy de esos correos era ese comentario en un
  // `.sql`**: `expireUnofferedRequests` no tenía flag, ni gate, ni kill switch, y corre con el cron
  // `'0 8 * * *'` **la primera mañana después del deploy**. Un paso operativo obligatorio cuyo
  // incumplimiento manda correo vinculante a terceros **no puede vivir en prosa**: necesita un
  // mecanismo, y el mecanismo barato ya existía en este archivo (los feature flags `on|off`).
  //
  // **Semántica FAIL-CLOSED, y por eso el default es `off`:** la regla 7 CIERRA solicitudes en
  // TERMINAL y manda correo. Un dial ausente, `null`, `true`, `'ON'` o basura ⇒ **APAGADO**. Solo el
  // string `'on'` enciende. El orden correcto de despliegue es: deploy → censo/triage (paso 6) →
  // `UPDATE "ConfigSetting" SET "valueJson" = '"on"' WHERE key = 'buylist_no_offer_expiry_enabled'`.
  //
  // ⚠️ **NO SE EXPONE EN `SETTING_DTO_MAP`, Y ES DELIBERADO.** §M10 del contrato fija DIEZ diales del
  // ciclo y hay un test-ancla que rompe con el onceavo «para que haya que decidirlo a propósito».
  // Éste **no es un dial de política de negocio**: es un gate de despliegue de una sola vez, del
  // mismo género que `sealed_spread_*` (que tampoco está en el mapa). Exponerlo en M10 sería un
  // cambio de contrato ⇒ **lo decide el arquitecto, no el backend** (regla 9). Se opera por fila de
  // `ConfigSetting`, igual que el paso 6 se opera a mano.
  BUYLIST_NO_OFFER_EXPIRY_ENABLED: 'buylist_no_offer_expiry_enabled',

  // ===== ⭐💰 v1.81 (M-66 = `M-SDX-D`, API_CONTRACT §M4-SHIP.19.19.12) — LOS DOCE DIALES DE SKYDROPX =====
  // Todos `super_admin`, auditados, en `SETTING_DTO_MAP`. Seeds y validadores: `shipping-dials.ts`.
  // ⛔ `shipping_declared_value_cap_cents` (de §19.2) está RETIRADO (§19.19.5) y nunca se construyó: no existe.
  // ⛔ Las credenciales y la URL base NO son diales (env, `C-SDX-1`).
  // Interruptor del proveedor (patrón `sealed_price_source`). Seed `off`: FAIL-CLOSED.
  SHIPPING_PROVIDER: 'shipping_provider',
  // §19.19.7 — la primera llave de la puerta de compra. Seed `disabled`: «arranca apagado y lo enciende el dueño»
  // (`HECHOS.md:58`). Los tres modos, `operators` incluido («también el personal», `HECHOS.md:58`; errata v1.80.12.6,
  // §19.26.6): solo el súper-admin gira el dial (`PUT /admin/settings` es `@Roles(super_admin)`).
  SHIPPING_LABEL_PURCHASE: 'shipping_label_purchase',
  SKYDROPX_ORIGIN_ADDRESS_TEMPLATE_ID: 'skydropx_origin_address_template_id',
  SKYDROPX_ORIGIN_SNAPSHOT: 'skydropx_origin_snapshot',
  SHIPPING_PREFERRED_CARRIERS: 'shipping_preferred_carriers',
  SHIPPING_DROPOFF_POINTS: 'shipping_dropoff_points',
  // Carta Porte SAT del contenido. Seed '49101600' «Coleccionables» (`HECHOS.md:48`).
  SHIPPING_CONSIGNMENT_NOTE: 'shipping_consignment_note',
  SHIPPING_PACKAGE_RULE_BOX_MIN_CARDS: 'shipping_package_rule_box_min_cards',
  SKYDROPX_LOW_BALANCE_CENTS: 'skydropx_low_balance_cents',
  SHIPPING_TRACKING_POLL_MINUTES: 'shipping_tracking_poll_minutes',
  // §RASTREO-GUIAS-FUERA §6: dar de alta en la cuenta de Skydropx las guías hechas fuera (puede costar, NO MEDIDO).
  SHIPPING_EXTERNAL_TRACKING_REGISTER: 'shipping_external_tracking_register',
  // §BUYLIST-RASTREO — cada cuántos minutos se sondea la guía de ENTRADA de una solicitud aceptada.
  BUYLIST_INBOUND_TRACKING_POLL_MINUTES: 'buylist_inbound_tracking_poll_minutes',
  // §BUYLIST-RASTREO G3-3 — días sin escaneo nuevo de una `en_transito` antes de la alerta «Sin movimiento de la paquetería».
  BUYLIST_INBOUND_STALLED_DAYS: 'buylist_inbound_stalled_days',
  // §19.19.5 — escalones de seguro (regla `HECHOS.md:48`: «siempre se asegura, el escalón que cubra»).
  SHIPPING_INSURANCE_TIERS: 'shipping_insurance_tiers',
  // §SEGURO-DIN §3 (API_CONTRACT_SEGURO_DINAMICO.md): el seguro sigue el valor real (regla D). Solo `super_admin`, auditados;
  // `curve_auto` la escribe SOLO el job (L2): `PUT /admin/settings` la rechaza (422) y solo se lee.
  SHIPPING_INSURANCE_MODE: 'shipping_insurance_mode',
  SHIPPING_INSURANCE_STEP_CENTS: 'shipping_insurance_step_cents',
  SHIPPING_INSURANCE_FLOOR_CENTS: 'shipping_insurance_floor_cents',
  SHIPPING_INSURANCE_CAP_CENTS: 'shipping_insurance_cap_cents',
  SHIPPING_INSURANCE_CURVE_AUTO: 'shipping_insurance_curve_auto',
  SHIPPING_LABEL_FORMAT: 'shipping_label_format',

  // ===== 💰 v1.80.12.9 (§M4-SHIP.19.29.8, `HECHOS.md:62` «Control del gasto — límites aceptados») — topes y avisos =====
  // Cableados en D2a (cuatro tablas); su SEMBRADO en BD es de M-68 (D2g) y sus lectores (TG-1/TG-2, AG-n) de D2c/D2g.
  // ⚠️ D2g además cambia `SettingsController` a `@Roles(vault_operator, super_admin)` + `@MoneyOut()` (no hecho aquí).
  OPERATOR_LABEL_CAP_24H_CENTS: 'operator_label_cap_24h_cents', // TG-1
  SHIPPING_LABEL_REISSUE_MAX_PER_SHIPMENT: 'shipping_label_reissue_max_per_shipment', // TG-2
  SPEND_ALERTS_DISABLED: 'spend_alerts_disabled',
  SPEND_ALERT_LABEL_CAP_WARN_PCT: 'spend_alert_label_cap_warn_pct', // AG-2
  SPEND_ALERT_SHIPMENT_CANCEL_COUNT: 'spend_alert_shipment_cancel_count', // AG-4
  SPEND_ALERT_PERSON_CANCEL_COUNT_24H: 'spend_alert_person_cancel_count_24h', // AG-4
  SPEND_ALERT_CHARGE_DRIFT_IMMEDIATE_CENTS: 'spend_alert_charge_drift_immediate_cents', // AG-5
  SPEND_ALERT_EXTRA_CHARGE_IMMEDIATE_CENTS: 'spend_alert_extra_charge_immediate_cents', // AG-6
  SPEND_ALERT_CANCEL_REFUND_DAYS: 'spend_alert_cancel_refund_days', // AG-8 (b)
  SPEND_ALERT_LABEL_NOT_SHIPPED_DAYS: 'spend_alert_label_not_shipped_days', // AG-10
  // §PISO-COSTO F1 (API_CONTRACT_PISO_COSTO §4): el freno de venta bajo costo. Nace en `shadow` (mide y llena la lista, no oculta).
  COST_FLOOR_MODE: 'cost_floor_mode',
  // §PRECIO-EVIDENCIA (API_CONTRACT_PRECIO_EVIDENCIA PE-7/PE-12/PE-14/PE-15): el interruptor de la regla de evidencia (nace `shadow`), la política de
  // venta de piezas PROPIAS en `sin_respaldo` y los dos topes internos (NO se exponen en el DTO de ajustes).
  PRICE_EVIDENCE_MODE: 'price_evidence_mode',
  THIN_MARKET_SELL_POLICY: 'thin_market_sell_policy',
  PPT_EVIDENCE_DAILY_CREDITS: 'ppt_evidence_daily_credits',
  PRICE_EVIDENCE_MAX_SUSPECTS: 'price_evidence_max_suspects',
  /** §PRECIO-EVIDENCIA: `true` cuando el DUEÑO cambió el modo (solo lo escribe el servidor; NO se expone ni se fija por el PUT). La autopromoción solo corre con `false`. */
  PRICE_EVIDENCE_OWNER_SET: 'price_evidence_owner_set',
  COST_FLOOR_MIN_COST_CENTS: 'cost_floor_min_cost_cents',
  COST_FLOOR_MARGIN_BPS: 'cost_floor_margin_bps',
  COST_FLOOR_SUGGEST_MARGIN_BPS: 'cost_floor_suggest_margin_bps',
  COST_FLOOR_INCLUDE_FIXED: 'cost_floor_include_fixed',

  // ===== 💰 v1.86⟨accesorios⟩ (§AC.2 (2), §AC.3, §AC.11) — sin semilla en BD: el default de código manda hasta el primer PUT =====
  // Precio del paquete de energías del deck, IVA dentro (F1/F2: MX$20). Lo LEE la sesión (stream B) y lo congela.
  ENERGY_BUNDLE_PRICE_CENTS: 'energy_bundle_price_cents',
  // Cuántas sugerencias da «¿Te falta algo?» (0 apaga el recuadro).
  ACCESSORY_SUGGESTION_COUNT: 'accessory_suggestion_count',

  // ===== 💰 v1.109⟨envio-v2⟩ (API_CONTRACT §4-G.12 punto 3) — la regla de envío del ENVÍO DIRECTO =====
  // `HECHOS.md` 2026-10-24 «Regla de envío nueva…» (+ P-ENV-1 cerrada, v1.109.1). Solo `super_admin` (clase `@MoneyOut` de M10).
  // Los TRES son EXHIBIDOS (IVA dentro): las dos tarifas son lo que paga el cliente y el umbral se compara con `S`. ⛔ A
  // diferencia de `shipping_fee_cents` (NETO, solo retiro desde bóveda), que el envío directo ya no lee. Lector: `orders/shipping-rule.ts`.
  DIRECT_SHIP_CARDS_FEE_CENTS: 'direct_ship_cards_fee_cents',
  DIRECT_SHIP_SEALED_FEE_CENTS: 'direct_ship_sealed_fee_cents',
  DIRECT_SHIP_FREE_FROM_CENTS: 'direct_ship_free_from_cents',

  // ===== 💰 §ENV3 (DECISIONES punto 13) — envío por CP y carrito. `super_admin` (clase `@MoneyOut`), ⛔ no son diales del dueño. =====
  /** `'on' | 'off'`. `off` (default hasta publicar) ⇒ la regla fija de arriba, bit a bit; `on` ⇒ cotización por CP (`shippingQuoteId` obligatorio bajo el umbral). */
  SHIP_V3_ENABLED: 'ship_v3_enabled',
  SHIP_MARGIN_CENTS: 'ship_margin_cents',
  SHIP_ENVELOPE_MAX_CARDS: 'ship_envelope_max_cards',
  SHIP_QUOTE_TTL_S: 'ship_quote_ttl_s',
  SHIP_QUOTE_TIMEOUT_MS: 'ship_quote_timeout_ms',
  /** Códigos `provider_service_code` en orden de preferencia (el primero que cotice). */
  SHIP_SERVICE_ORDER: 'ship_service_order',
  SHIP_COST_OVER_QUOTE_CENTS: 'ship_cost_over_quote_cents',
  /** Tope GLOBAL de llamadas vivas a Skydropx por minuto (Redis; DECISIONES §ENV3 punto 17(6)). */
  SHIP_SKYDROPX_MAX_PER_MIN: 'ship_skydropx_max_per_min',
  /** TTL (s) de la caché de cotizaciones por (CP, perfil). */
  SHIP_CACHE_TTL_S: 'ship_cache_ttl_s',
  /** Gramos por unidad de sellado, por `SealedSubtype` (sin ficha de peso en el catálogo; NO MEDIDOS físicamente). */
  SHIP_SEALED_WEIGHTS_G: 'ship_sealed_weights_g',

  // ===== 💰 v1.110⟨descuentos⟩ (API_CONTRACT §DSC.1 «Diales», §DSC.6) — límite de intentos FALLIDOS de código =====
  // Sin semilla en BD: el default de código manda hasta el primer PUT. Enteros ≥ 1. Lector: `discounts/discounts.service.ts`.
  DISCOUNT_CODE_MAX_FAILURES: 'discount_code_max_failures',
  DISCOUNT_CODE_FAILURE_WINDOW_MIN: 'discount_code_failure_window_min',
  DISCOUNT_CODE_BLOCK_MIN: 'discount_code_block_min',

  // ===== §PRICE-PATTERN (docs/DECISIONES.md punto 4/4b) — job `pattern-reclassify` =====
  // `pattern_classify_enabled`: `on|off` (default `on`); `off` = reversa funcional: el job reclasifica `variant → set_base` y la lectura vuelve al
  // comportamiento previo. (v2, DECISIONES §PRICE-PATTERN 6.2: el dial `pattern_correction_cap` se RETIRÓ; el freno es la constante `PATTERN_RUN_MAX`.)
  PATTERN_CLASSIFY_ENABLED: 'pattern_classify_enabled',
  // §AUTO-ENLACE fase 2: `on|off`; dueño 2026-11-27 «La reparación automática prendida» ⇒ NACE `on` (default); super_admin lo apaga con PUT /admin/settings.
  AUTO_LINK_ENABLED: 'auto_link_enabled',
  // §PRECIOS-AUTO B1 (PA-1): `off|shadow|on`. NACE `shadow` (calcula y graba el veredicto, 0 efecto). En PA-1 `on` se comporta como `shadow` (PA-2 lo activa).
  AUTO_CONFIRM_MODE: 'auto_confirm_mode',
  // §PRECIOS-AUTO B1 C3: centavos MXN; una fila provisional >= esto sin eco que la corrobore veta la autoconfirmación (default MX$3,000).
  AUTO_CONFIRM_HIGH_VALUE_CENTS: 'auto_confirm_high_value_cents',

  // ===== rev v1.87⟨wishlist⟩ (M-74, API_CONTRACT §WSH.2) — los SIETE diales de la lista de deseos (siempre activa: sin interruptor) =====
  // `GET/PUT /admin/settings` (`super_admin`; operador ⇒ 403 MONEY_OUT_FORBIDDEN). Mover un dial no reescribe nada guardado:
  // los máximos se calculan al leer (criterio 808). Seeds: la tabla de §WSH.2 (y el INSERT de M-74, mismo valor).
  WISHLIST_MAX_PER_ACCOUNT: 'wishlist_max_per_account', // HECHOS 2026-10-07 «…P-WSH-4 cerrada»: «20 por cuenta»
  WISHLIST_MAX_IVA_MODE: 'wishlist_max_iva_mode', // HECHOS 2026-10-07 «Respuestas…»: «Con IVA pero déjame flexible»
  WISHLIST_DAILY_MAIL_CAP: 'wishlist_daily_mail_cap',
  WISHLIST_MAIL_WINDOW_MIN: 'wishlist_mail_window_min', // también la ventana del «avísame» de sellados (§WSH.7 (d))
  WISHLIST_TARGET_MARGIN_PCT: 'wishlist_target_margin_pct', // P-WSH-7 (a)
  WISHLIST_MARGIN_BASIS: 'wishlist_margin_basis', // P-WSH-7: cost | sale
  SEALED_RESTOCK_MAX_PENDING_PER_EMAIL: 'sealed_restock_max_pending_per_email', // anti-abuso §WSH.7 (b)

  // ===== §DEMANDA (API_CONTRACT_DEMANDA §1) — los tres diales de «Demanda sin stock» (`super_admin`; solo ordenan, no mueven dinero) =====
  DEMAND_W_WISHLIST: 'demand_w_wishlist',
  DEMAND_W_SEARCH: 'demand_w_search',
  DEMAND_SEARCH_WINDOW_DAYS: 'demand_search_window_days',

  // ===== v1.113⟨portada⟩ (M-93, API_CONTRACT §DYN.3) — los SEIS diales sin dinero de la portada dinámica =====
  // `super_admin`, auditados (M10). Los cinco `featured_*` rigen la SIGUIENTE selección (nunca la ya escrita, criterio 926);
  // reglas de combinación en `validateFeaturedCombination` (abajo). Seeds = INSERT de M-93 (candado `test/dyn.settings.spec.ts`).
  FEATURED_POOL_SIZE: 'featured_pool_size',
  FEATURED_RANDOM_SLOTS: 'featured_random_slots',
  FEATURED_NEW_ARRIVAL_SLOTS: 'featured_new_arrival_slots',
  FEATURED_NEW_ARRIVAL_WINDOW_DAYS: 'featured_new_arrival_window_days',
  FEATURED_ROTATION_HOUR: 'featured_rotation_hour', // hora CDMX del cambio diario
  // Tope de créditos PSA por día CDMX (§DYN.4.3); 0 = no se pide nada. Sustituye al corte por corrida retirado.
  GRADED_ESTIMATE_DAILY_CREDIT_CAP: 'graded_estimate_daily_credit_cap',
  // 💰 v1.116⟨ids⟩ (API_CONTRACT §IDS.7, M-95): mercado del ESPAÑOL = mercado del inglés × este % (entero [1, 200], seed 75).
  SPANISH_MARKET_PCT: 'spanish_market_pct',
  // §BUYLIST-ES F1 (API_CONTRACT_BUYLIST_ES §1): castigo de idioma de la COMPRA (entero [0,90], seed 15) y los dos interruptores
  // (se siembran APAGADOS; F3 enciende el español y F4 la liga). `super_admin`; no son diales del dueño ni mueven precios de venta.
  BUYLIST_SPANISH_PENALTY_PCT: 'buylist_spanish_penalty_pct',
  BUYLIST_SPANISH_ENABLED: 'buylist_spanish_enabled',
  BUYLIST_LEAGUE_ENABLED: 'buylist_league_enabled',
  // §DECKS-NOMBRE / §ACABADO-CORRIGE: diales booleanos (fail-open a `true`); los lee su servicio, aquí solo se hacen editables.
  DECKS_NAME_EQUIV_ENABLED: 'decks_name_equiv_enabled',
  // §PISO-DECKS (API_CONTRACT_PISO_DECKS §5): piso de venta (`P`, centavos) de las cartas de decks. ⛔ NO está en `SETTING_DTO_MAP`:
  // su única puerta es `PUT /admin/pricing/decks-floor` (super_admin), así que `PUT /admin/settings` la rechaza con 422.
  DECKS_FLOOR_CENTS: 'decks_floor_cents',
  FINISH_SWEEP_ENABLED: 'finish_sweep_enabled',
  // §IMAGENES-REPARA: `true|false` (default `true`, fail-open); `false` ⇒ el job `image-repair` no corre (reversa).
  IMAGE_REPAIR_ENABLED: 'image_repair_enabled',
  // §PEDIDOS-FALLIDOS (§6): `true|false`, default `true` (ON si no hay fila); `false` ⇒ el job `order-recovery-mail` no envía. Atajo de apagado.
  ORDER_RECOVERY_EMAIL_ENABLED: 'order_recovery_email_enabled',
  // §LAK / §SPEI (API_CONTRACT_LAK_SPEI): interruptores de emergencia y plazo de reserva SPEI (`super_admin`, @MoneyOut).
  LAK_PICKUP_ENABLED: 'lak_pickup_enabled',
  SPEI_MODE: 'spei_mode',
  SPEI_RESERVATION_TTL_HOURS: 'spei_reservation_ttl_hours',
  SPEI_MAX_PENDING_GLOBAL: 'spei_max_pending_global',
  // §CS-RECUPERA CSR-15: `true|false`, default `true`; `false` ⇒ la página pública de /card-show no muestra a Jakomi (`brand.jakomi=false`).
  CARD_SHOW_JAKOMI_COLLAB: 'card_show_jakomi_collab',
  // §CREDITO-TIENDA §5: crédito en tienda para quien nos vende. Sin semilla en BD: manda el default de código.
  STORE_CREDIT_ENABLED: 'store_credit_enabled',
  STORE_CREDIT_BONUS_PCT: 'store_credit_bonus_pct',
  STORE_CREDIT_SCOPE: 'store_credit_scope',
} as const;

export type SettingKeyType = (typeof SettingKey)[keyof typeof SettingKey];

/** Defaults iniciales (ARCHITECTURE §3.2). Montos en centavos MXN. */
export const SETTING_DEFAULTS: Record<SettingKeyType, unknown> = {
  [SettingKey.SHIPPING_FEE_CENTS]: 17500, // MX$175
  [SettingKey.APORTACION_PCT]: 70,
  [SettingKey.IVA_PCT]: 16,
  // ⭐ v1.64 (M-50, §4.44.g) — seed **100**: EL NEUTRO. Con el dial ahí, la fórmula de §4.44.a
  // reproduce el cobro de hoy AL CENTAVO. ⛔ Sin lógica y sin sentinel: a diferencia del
  // FX (`FX-6`), aquí «ausente» y «100» significan **lo mismo** —en instalación limpia porque es el
  // valor que el dueño eligió, y en producción antes del backfill porque es el neutro—, así que no
  // hay ninguna decisión que perder por caer al default. Candado `IVA-8(e)`.
  [SettingKey.IVA_TRANSFER_PCT]: 100,
  [SettingKey.SALES_MARKUP_PCT]: 15, // markup de venta configurable
  [SettingKey.STRIPE_FEE_PCT]: 0.036, // 3.6% tarifa MX Stripe (fracción)
  [SettingKey.FISCAL_YEAR_START_MONTH]: 1, // §REPORTES-CEO F2b: año calendario
  [SettingKey.REPORTS_ATTENTION_BPS]: REPORT_SETTING_DEFAULTS.attentionBps,
  [SettingKey.REPORTS_MARGIN_DROP_BPS]: REPORT_SETTING_DEFAULTS.marginDropBps,
  [SettingKey.REPORTS_MIN_MARGIN_BPS]: REPORT_SETTING_DEFAULTS.minMarginBps,
  [SettingKey.REPORTS_SALES_GOAL_MONTH_CENTS]: REPORT_SETTING_DEFAULTS.monthlyGoalCents,
  [SettingKey.REPORTS_IDLE_DAYS]: REPORT_SETTING_DEFAULTS.idleDays,
  [SettingKey.REPORTS_JUNTA_SECTIONS]: REPORT_SETTING_DEFAULTS.juntaSections,
  [SettingKey.REPORTS_RANKING_SIZE]: REPORT_SETTING_DEFAULTS.rankingSize,
  [SettingKey.STRIPE_FEE_FIXED_CENTS]: 300, // MX$3.00 fija
  // v1.40 (P-37): STRIPE_FEE_IVA_PCT retirado — el IVA de la comisión Stripe deriva de IVA_PCT (16 ⇒ 0.16).
  [SettingKey.BUYLIST_CAP_PER_REQUEST_CENTS]: 300000, // MX$3,000
  [SettingKey.BUYLIST_CAP_PER_MONTH_CENTS]: 1000000, // MX$10,000
  [SettingKey.INE_THRESHOLD_CENTS]: 300000, // = tope por solicitud
  [SettingKey.REPO_CAP_PER_CARD_CENTS]: 5000000, // tope de reposición por carta (editable)
  [SettingKey.FX_BUFFER_PCT]: 3, // colchón FX (%)
  [SettingKey.FX_MANUAL_OVERRIDE_RATE]: null, // sin override por defecto
  // ⭐⭐ v1.63.1 (§4.43g, candado FX-6(c)) — el default es el SENTINEL `"legacy"`, y ⛔ JAMÁS `"auto"`
  // ni `"manual"`. Un default de código se aplica en la PRIMERA LECTURA, antes de que corra ningún
  // seed (hecho F4): sembrar `"auto"` sería, literalmente, el mecanismo por el que producción —que
  // hoy tiene un override de 19.0000 vivo— se pasaría sola a Banxico al desplegar. Con `"legacy"`
  // NO EXISTE NINGÚN VALOR DE ESTE MAPA QUE PUEDA CAMBIAR LA CONDUCTA DE PRODUCCIÓN: significa
  // «resuelve como lo hacía v1.62.2». Y por tener default, la clave ENTRA en el inventario de
  // arranque (§11.0) ⇒ un valor corrupto SÍ se grita (sin default, `logConfigInventory` la saltaría).
  [SettingKey.FX_RATE_MODE]: FX_RATE_MODE_LEGACY,
  [SettingKey.PRICING_PROVIDER_RAW]: 'pokemontcg_io',
  [SettingKey.PRICING_PROVIDER_GRADED]: 'pokemonpricetracker',
  [SettingKey.PRICING_PROVIDER_SEALED]: 'pokemonpricetracker',
  // ⚠️⚠️ v1.65 (D-PP-1) — **SEED DEL PROVEEDOR DE PRECIO. NORMA: `API_CONTRACT §M10-PP`, invariante
  // `I-PP1` («el seed ES el primario»); razón entera en `ARCHITECTURE §4.35a`.**
  //
  // ⛔ Este comentario **CITA y no transcribe** (§0-B.3 regla 8): no repite el enum, ni la semántica de
  // cada valor, ni afirma qué valor corre en ningún entorno (eso es `I-PP2`: el VIGENTE se LEE de
  // `GET /admin/settings`, no de un comentario). La línea de abajo **es** el literal del seed — el
  // único sitio del proyecto donde ese literal vive (§M10-PP, hecho 2).
  //
  // Lo que este comentario SÍ debe dejar dicho, porque es la corrección que motivó el cambio: la
  // versión anterior sembraba el proveedor LEGACY y lo llamaba *«money-safe»*, y eso **era falso**. Un
  // seed money-safe tiene que ser **INERTE** (no escribe dinero — como `SEALED_PRICE_SOURCE: 'off'`,
  // unas líneas más abajo) **o el PRIMARIO validado**. El legacy no es ninguno de los dos: **corre el
  // barrido y ESCRIBE `PriceReference` con un `market` aplanado** (un precio por carta, invariante al
  // printing) ⇒ `reverse_holo` y `holofoil` quedaban al precio de la `normal`. Es la regresión exacta
  // que cerró P-47, y por `PROJECT §N.0` cae del lado irrecuperable del sesgo de error.
  // ⇒ El seed legacy no era el candado money-safe: era el riesgo con el nombre del candado.
  //
  // ⚠️ Cambiar esta línea NO es un rollback y un rollback NO cambia esta línea (`I-PP3`): la palanca de
  // rollback es `PUT /admin/settings { "priceProvider": … }` (super_admin, auditado, sin redeploy), y
  // mueve el VIGENTE de UN entorno. Este `DEFAULT` sólo se consulta cuando **no existe la fila**
  // `ConfigSetting.price_provider` ⇒ no puede alterar un entorno ya sembrado.
  [SettingKey.PRICE_PROVIDER]: 'tcgcsv_singles',
  // v1.19-sealed-tcgcsv (§4.19e / §4.23e / API_CONTRACT §M10): SEED `off` (FAIL-CLOSED, por contrato).
  // Un seed FRESCO (BD nueva: CI/dev/prod) arranca con el autoprecio del sellado APAGADO — la ingesta
  // TCGCSV no corre hasta que devops valide el esquema real en staging (§4.23f) y flipee el dial. El
  // AUTOPRECIO que pidió el PO se enciende EN RUNTIME (no por seed): PUT /admin/settings
  // { "sealedPriceSource": "tcgcsv" } (super_admin, auditado) tras la validación-en-staging. Ese PUT es
  // el mecanismo money-safe; rollback = mismo PUT con "off". NO cambiar este seed a `tcgcsv` (violaría el
  // contrato y removería el candado money-safe del que depende la deuda §BE-44(c) de TECH_DEBT.md).
  [SettingKey.SEALED_PRICE_SOURCE]: 'off',
  [SettingKey.INE_RETENTION_DAYS]: 180, // 6 meses por defecto (ajustable por el negocio/legal)
  [SettingKey.CATALOG_SYNC_FROM_DATE]: '2024/01/01', // v1.1: sets de 2024 en adelante
  [SettingKey.CATALOG_SOURCE]: 'tcgcsv',
  [SettingKey.OPERATOR_REFUND_CAP_24H_CENTS]: 500000, // MX$5,000 — decisión del dueño D-3 (2026-09-29)
  [SettingKey.CASE_REFUND_HARD_MULTIPLIER]: 5, // 5× la referencia ⇒ bloqueado — D-12 («Sí, así»)
  // v1.91⟨precios⟩ (M-75, §PRE.G, criterio 882) — los CINCO diales del árbitro. Seeds de P-RP.
  [SettingKey.PRICE_JUMP_FACTOR]: DEFAULT_PRICE_JUMP_FACTOR, // ×5 (venta)
  [SettingKey.PRICE_JUMP_FACTOR_BUY]: DEFAULT_PRICE_JUMP_FACTOR_BUY, // ×5 (compra, igual que venta por ahora)
  [SettingKey.PRICE_ARBITER_FRESHNESS_DAYS]: DEFAULT_PRICE_ARBITER_FRESHNESS_DAYS, // 7 días
  [SettingKey.PRICE_CONSENSUS_TOLERANCE_PCT]: DEFAULT_PRICE_CONSENSUS_TOLERANCE_PCT, // ±25 %
  [SettingKey.PRICE_ARBITER_SOURCES]: [...DEFAULT_PRICE_ARBITER_SOURCES], // copia mutable (el DTO serializa)
  // v2.0 (P-48, §4.36.2 / M-41.7): SEED = los diales de PROJECT §N.2 VERBATIM. NO se DERIVA de las
  // reglas viejas: la forma vieja (modos excluyentes por rareza/tier/acabado) y la nueva (una función
  // del mercado) son INCONMENSURABLES — cualquier «conversión» sería una interpretación inventada, y el
  // negocio NO está en vivo, así que no hay comportamiento que preservar. Son DIALES: el súper-admin los
  // mueve desde M2 sin redeploy (el upsert del seed no pisa un valor ya editado).
  [SettingKey.PRICING_CURVE]: DEFAULT_PRICING_CURVE,
  // v1.80.8.5 (`M2-PF`): seed = respuesta del dueño a P-PRE-2 («solo ex y double rare»). Copia mutable
  // (el `upsert` del seed y el DTO serializan el objeto; la constante de `common/` está congelada).
  [SettingKey.PREMIUM_FLOOR_SALE_PUBLISH]: {
    mode: DEFAULT_SALE_PREMIUM_FLOOR_POLICY.mode,
    rarities: [...DEFAULT_SALE_PREMIUM_FLOOR_POLICY.rarities],
  },
  // v1.23-sealed-sales (§4.23c, SUP-6): seed confirmado por el PO — markup % arriba de mercado por
  // presentación (ítems chicos → % mayor) y fallback global 25 para piezas sin subtype o subtype
  // sin regla. Editables en M2 (GET/PUT /admin/pricing/sealed-spreads).
  //
  // v2.1.9 — `upc: 18` y `collection: 22`, **elegidos por el dueño** (2026-08-24). El criterio es el
  // que la tabla ya venía usando: **ítem más chico ⇒ % mayor** (box 18 · etb 22 · bundle 25 · tin 30 ·
  // blister 35). Un **UPC** (Ultra Premium Collection) es la pieza **más grande y cara** del catálogo,
  // así que va con **box**; una **collection** es comparable a un **ETB**. Hasta ahora las dos caían al
  // `SEALED_SPREAD_FALLBACK_PCT: 25` — un número que **nadie eligió** para la pieza más cara que
  // vendemos, y que era el síntoma exacto del que salió todo el hilo del enum en v2.1.8.
  //
  // ⚠️ **Es SEMILLA, no migración.** `prisma/seed.ts` upserta con `update: {}` (no pisa lo que el admin
  // ya editó), así que esta fila **sólo aplica a instalaciones LIMPIAS**. Una BD ya sembrada —la local
  // viva y producción cuando exista— conserva su fila de cinco llaves. Llevarlo a un entorno existente
  // es un **paso de runbook operativo**, no un despliegue: `PUT /admin/pricing/sealed-spreads`
  // (`super_admin`, auditado, sin redeploy). Ver `docs/BACKEND_NOTES.md` › «semilla ≠ migración».
  [SettingKey.SEALED_SPREAD_PCT_BY_SUBTYPE]: {
    box: 18,
    etb: 22,
    bundle: 25,
    tin: 30,
    blister: 35,
    upc: 18, // pieza más grande y cara del catálogo ⇒ mismo % que box
    collection: 22, // comparable a un ETB
  },
  [SettingKey.SEALED_SPREAD_FALLBACK_PCT]: 25,
  // v1.23-sealed-sales (§4.23h): feature flags cableados pero APAGADOS (seed off). El front llega
  // después; el súper-admin los enciende sin redeploy (PUT /admin/settings).
  [SettingKey.SEALED_VALUE_TREND]: 'off',
  [SettingKey.SEALED_RESTOCK_ALERTS]: 'off',
  // v1.44-graded-estimate (M-41, §4.38d): seed del «gancho de grading». La tabla de escalones y los
  // umbrales viven en `common/graded-estimate.ts` (pura, sin infra) para que seed, validadores y gate
  // compartan UNA sola fuente. El DIAL (`grading_hook_enabled`, v1.51) arranca en **off**
  // (fail-closed): el código se despliega INVISIBLE hasta que el humano dé el visto bueno al
  // disclaimer (§N.5) — y desde v1.51 encenderlo además GASTA, así que menos que nunca es decisión de
  // devops (§4.38r.3).
  [SettingKey.GRADED_ESTIMATE_GRADES]: DEFAULT_GRADED_ESTIMATE_GRADES,
  [SettingKey.GRADED_ESTIMATE_HIGHLIGHT_GRADES]: DEFAULT_GRADED_ESTIMATE_HIGHLIGHT_GRADES,
  [SettingKey.GRADED_ESTIMATE_FRESHNESS_DAYS]: DEFAULT_GRADED_ESTIMATE_FRESHNESS_DAYS,
  [SettingKey.GRADING_COST_TIERS]: DEFAULT_GRADING_COST_TIERS,
  [SettingKey.GRADING_MIN_UPSIDE_PCT]: DEFAULT_GRADING_MIN_UPSIDE_PCT,
  // v1.50.3 (§4.38m, GU-A16) — `manualFreshnessDays` arranca en **30**, NO en `null`. El seed de
  // v1.50.2 (`null` = «el override manual NUNCA caduca») desactivaba el criterio 109 para la vía
  // manual. `null` sigue siendo EXPRESABLE (es una decisión legítima del dueño) pero ya no es el
  // default, y elegirlo emite `warn` al izar la config (I8-bis).
  //
  // ⚠️ §11.0 — cambiar este seed **NO cambia ninguna base ya sembrada** (`prisma/seed.ts` hace
  // `upsert` con `update: {}`, que es correcto y no se toca: impide que un deploy pise el ajuste
  // deliberado de un operador). Un seed es una CONDICIÓN INICIAL, no un estado deseado, así que
  // esto sirve **solo a entornos nuevos**; los existentes se propagan por el paso de despliegue
  // explícito de §4.38(p) (`PUT /admin/pricing/graded-estimates`, auditado y validado). Lo mismo
  // vale para `minSampleCount` (3 → 5) y `maxRawMultiple` (50 → 100), abajo.
  [SettingKey.GRADED_ESTIMATE_MANUAL_FRESHNESS_DAYS]: DEFAULT_GRADED_ESTIMATE_MANUAL_FRESHNESS_DAYS,
  [SettingKey.GRADED_ESTIMATE_MAX_RAW_MULTIPLE]: DEFAULT_GRADED_ESTIMATE_MAX_RAW_MULTIPLE,
  [SettingKey.GRADED_ESTIMATE_MIN_SAMPLE_COUNT]: DEFAULT_GRADED_ESTIMATE_MIN_SAMPLE_COUNT,
  [SettingKey.GRADED_ESTIMATE_SOURCE_STAT]: DEFAULT_GRADED_ESTIMATE_SOURCE_STAT,
  // v1.51 (M-46, §4.38r) — EL dial del gancho, seed `off` FAIL-CLOSED. Clave NUEVA: no existe en
  // ningún entorno, así que el deploy del colapso deja el gancho OSCURO por construcción y **no puede
  // empezar a gastar solo**. Encenderlo es un `PUT` humano, auditado, desde M10.
  //
  // ⚠️ FUSIÓN (rama del ciclo de adquisición ← main): en esta rama aquí se sembraba
  // `graded_estimate_ingest_enabled: 'off'`. NO sobrevive, y no es una pérdida: M-46 RETIRÓ esa
  // clave de `SettingKey` (la absorbe el dial único de arriba), así que sembrarla no compilaría. Su
  // fila histórica en entornos ya sembrados sigue inventariada en `RETIRED_SETTING_KEYS`, abajo.
  [SettingKey.GRADING_HOOK_ENABLED]: 'off',
  // ===== v1.51 (M-46, §4.39l) — seeds de los DIEZ diales del ciclo de adquisición =====
  // ⚠️ §11.0 NO APLICA y se dice para que devops no monte un paso de despliegue que no hace falta:
  // la disciplina de dos artefactos rige el cambio de un seed EXISTENTE. Estas diez son claves
  // NUEVAS, así que el `upsert` con `update:{}` de `seed.ts` SÍ las crea en entornos ya sembrados.
  //
  // ⚠️ LA SECUENCIA DE PLAZOS SE LEE SOLA, y por eso el dial 4 se llama así:
  //     emitir (7)  →  aceptar (2)  →  enviar (3),   todos en DÍAS HÁBILES.
  //   Se nombran por QUIÉN DEBE ACTUAR: el primero es NUESTRO, los otros dos del vendedor.
  //
  // ⚠️ Y LA SECUENCIA DE MONTOS TAMBIÉN:
  //     MX$500  mínimo de COTIZAR   (dial 3, sobre el BRUTO cotizado, al CREAR la solicitud)
  //     MX$180  lo que se DESCUENTA (dial 7, siempre, congelado al ofertar)
  //     MX$200  mínimo de COBRAR    (dial 9, sobre el NETO, al EMITIR la oferta)
  //     ─────
  //     MX$380  bruto mínimo OFERTABLE = dial 9 + dial 7   ⚠️ DERIVADO, NO ES UN DÉCIMO DIAL.
  //   `requiredGrossCents` SE CALCULA, no se configura: dos fuentes para el mismo número es la
  //   primera versión del bug (el día que alguien mueva la tarifa sin moverlo, el sistema bloquearía
  //   ofertas por una aritmética que ya no cuadra — el mismo error que costó cerrar `stripe_fee_iva_pct`).
  [SettingKey.BUYLIST_OFFER_ACCEPT_DEADLINE_BUSINESS_DAYS]: 2,
  [SettingKey.BUYLIST_SHIP_DEADLINE_BUSINESS_DAYS]: 3,
  [SettingKey.BUYLIST_MINIMUM_REQUEST_CENTS]: 50000, // MX$500, borde INCLUSIVO (criterio 158(a))
  [SettingKey.BUYLIST_OFFER_ISSUE_DEADLINE_BUSINESS_DAYS]: 7,
  [SettingKey.BUYLIST_OPERATOR_OFFER_CAP_CENTS]: 150000, // MX$1,500, borde INCLUSIVO (criterio 147)
  [SettingKey.BUYLIST_VARIANT_POSITION_CAP]: 10,
  [SettingKey.BUYLIST_SHIPPING_FEE_CENTS]: 18000, // MX$180 — ⚠️ NO es `shipping_fee_cents` (MX$175)
  [SettingKey.BUYLIST_SHIPMENT_CONFIRM_ALERT_BUSINESS_DAYS]: 5,
  [SettingKey.BUYLIST_MINIMUM_OFFER_NET_CENTS]: 20000, // MX$200, borde INCLUSIVO (D34/D40)
  // Por qué el default es 2: *reponer el reloj UNA vez es corregir un error —justo lo que D38 vino a
  // permitir sin castigar al vendedor—; hacerlo DOS veces sobre la misma persona ya es una CONDUCTA,
  // y una conducta se mira.* Es dial y no constante porque (o.19) dejó que N lo fije el humano, y un
  // número que el humano mueve no puede exigir un redeploy. *Una alerta de más cuesta un vistazo;
  // una de menos cuesta un vendedor.*
  [SettingKey.BUYLIST_OFFER_REISSUE_ALERT_COUNT]: 2,
  // rev BSD-1 (§BSD.9): 7 días naturales (`HECHOS.md` 2026-10-06) y aviso el día 5 (P-BSD-1 ⇒ 2 días antes).
  [SettingKey.BUYLIST_GUIDE_CLOSE_CALENDAR_DAYS]: 7,
  [SettingKey.BUYLIST_GUIDE_WARN_DAYS_BEFORE_CLOSE]: 2,
  [SettingKey.BUYLIST_PERSONA_DEADLINE_DAYS]: 7, // Q2 A (B = 14: cambiar este número o el dial)
  // ⚠️ B-4 — el interruptor del PASO 6 de M-46 nace **APAGADO**, y ése ES el mecanismo. Un entorno
  // recién desplegado NO caduca ninguna `cotizada` ni manda un solo correo de «no procederemos»
  // hasta que un humano haya hecho el censo/triage y encienda esta fila a mano.
  [SettingKey.BUYLIST_NO_OFFER_EXPIRY_ENABLED]: 'off',
  // ⭐💰 v1.81 (M-66, §19.19.12). ⚠️ La migración M-66 siembra EXACTAMENTE estos valores (`ON CONFLICT DO NOTHING`);
  // candado de paridad: `test/sdx-d.dials.spec.ts`.
  [SettingKey.SHIPPING_PROVIDER]: 'off',
  [SettingKey.SHIPPING_LABEL_PURCHASE]: 'disabled', // HECHOS.md:58 — arranca apagado; lo enciende el dueño
  [SettingKey.SKYDROPX_ORIGIN_ADDRESS_TEMPLATE_ID]: null,
  [SettingKey.SKYDROPX_ORIGIN_SNAPSHOT]: null,
  [SettingKey.SHIPPING_PREFERRED_CARRIERS]: ['ninetynineminutes'],
  [SettingKey.SHIPPING_DROPOFF_POINTS]: DEFAULT_SHIPPING_DROPOFF_POINTS,
  [SettingKey.SHIPPING_CONSIGNMENT_NOTE]: '49101600', // HECHOS.md:48 — «son coleccionables»
  [SettingKey.SHIPPING_PACKAGE_RULE_BOX_MIN_CARDS]: 60,
  [SettingKey.SKYDROPX_LOW_BALANCE_CENTS]: 100000, // MX$1,000 — HECHOS.md:62 (v1.80.12.9, §19.29.2; antes 50000)
  [SettingKey.SHIPPING_TRACKING_POLL_MINUTES]: 60,
  [SettingKey.SHIPPING_EXTERNAL_TRACKING_REGISTER]: false, // nace APAGADO (§0: sin medición)
  [SettingKey.BUYLIST_INBOUND_TRACKING_POLL_MINUTES]: 60,
  [SettingKey.BUYLIST_INBOUND_STALLED_DAYS]: 10,
  [SettingKey.SHIPPING_INSURANCE_TIERS]: DEFAULT_SHIPPING_INSURANCE_TIERS, // HECHOS.md:48 — $2,500 ⇒ $25; $10,000 ⇒ $170
  [SettingKey.SHIPPING_INSURANCE_MODE]: DEFAULT_SHIPPING_INSURANCE_MODE, // §SEGURO-DIN §3: 'dynamic' desde el despliegue; 'tiers' = reversión
  [SettingKey.SHIPPING_INSURANCE_STEP_CENTS]: DEFAULT_SHIPPING_INSURANCE_STEP_CENTS,
  [SettingKey.SHIPPING_INSURANCE_FLOOR_CENTS]: DEFAULT_SHIPPING_INSURANCE_FLOOR_CENTS,
  [SettingKey.SHIPPING_INSURANCE_CAP_CENTS]: DEFAULT_SHIPPING_INSURANCE_CAP_CENTS,
  [SettingKey.SHIPPING_INSURANCE_CURVE_AUTO]: DEFAULT_SHIPPING_INSURANCE_CURVE_AUTO,
  [SettingKey.SHIPPING_LABEL_FORMAT]: 'standard',
  // 💰 v1.80.12.9 (§19.29.8; seeds = HECHOS.md:62 / PROJECT §Z.3 aceptado entero por el dueño)
  [SettingKey.OPERATOR_LABEL_CAP_24H_CENTS]: 250000, // MX$2,500 por operador en 24 h
  [SettingKey.SHIPPING_LABEL_REISSUE_MAX_PER_SHIPMENT]: 1,
  [SettingKey.SPEND_ALERTS_DISABLED]: [],
  [SettingKey.SPEND_ALERT_LABEL_CAP_WARN_PCT]: 80,
  [SettingKey.SPEND_ALERT_SHIPMENT_CANCEL_COUNT]: 2,
  [SettingKey.SPEND_ALERT_PERSON_CANCEL_COUNT_24H]: 3,
  [SettingKey.SPEND_ALERT_CHARGE_DRIFT_IMMEDIATE_CENTS]: 2000,
  [SettingKey.SPEND_ALERT_EXTRA_CHARGE_IMMEDIATE_CENTS]: 15000,
  [SettingKey.SPEND_ALERT_CANCEL_REFUND_DAYS]: 3,
  [SettingKey.SPEND_ALERT_LABEL_NOT_SHIPPED_DAYS]: 3,
  [SettingKey.COST_FLOOR_MODE]: 'shadow',
  [SettingKey.PRICE_EVIDENCE_MODE]: 'shadow',
  [SettingKey.THIN_MARKET_SELL_POLICY]: 'listado',
  [SettingKey.PPT_EVIDENCE_DAILY_CREDITS]: 900,
  [SettingKey.PRICE_EVIDENCE_MAX_SUSPECTS]: 150,
  [SettingKey.PRICE_EVIDENCE_OWNER_SET]: false,
  [SettingKey.COST_FLOOR_MIN_COST_CENTS]: 5000,
  [SettingKey.COST_FLOOR_MARGIN_BPS]: 200,
  [SettingKey.COST_FLOOR_SUGGEST_MARGIN_BPS]: 1000,
  [SettingKey.COST_FLOOR_INCLUDE_FIXED]: true,
  [SettingKey.ENERGY_BUNDLE_PRICE_CENTS]: 2000, // MX$20 (F1/F2)
  [SettingKey.ACCESSORY_SUGGESTION_COUNT]: 3,
  // 💰 v1.109.1 (§4-G.12, P-ENV-1 cerrada): EXHIBIDOS, IVA dentro — lo que paga el cliente. ⚠️ Idénticos al INSERT de M-91.
  [SettingKey.DIRECT_SHIP_CARDS_FEE_CENTS]: 10000, // MX$100 final (base 8621 + IVA 1379 con r=16)
  [SettingKey.DIRECT_SHIP_SEALED_FEE_CENTS]: 17500, // MX$175 final (base 15086 + IVA 2414)
  [SettingKey.DIRECT_SHIP_FREE_FROM_CENTS]: 400000, // MX$4,000 exhibido, contra `S`
  [SettingKey.SHIP_V3_ENABLED]: 'off',
  [SettingKey.SHIP_MARGIN_CENTS]: 2000, // MX$20 (HECHOS 2026-11-19)
  [SettingKey.SHIP_ENVELOPE_MAX_CARDS]: 200,
  [SettingKey.SHIP_QUOTE_TTL_S]: 1800, // 30 min
  [SettingKey.SHIP_QUOTE_TIMEOUT_MS]: 6000, // medido p50 2.5 s / p95 5.8 s (ENVIO-CP)
  [SettingKey.SHIP_SERVICE_ORDER]: ['standard_overnight', 'fedex_express_saver'],
  [SettingKey.SHIP_COST_OVER_QUOTE_CENTS]: 1000, // AG-26: MX$10 de tolerancia
  [SettingKey.SHIP_SKYDROPX_MAX_PER_MIN]: 60,
  [SettingKey.SHIP_CACHE_TTL_S]: 21_600, // 6 h
  [SettingKey.SHIP_SEALED_WEIGHTS_G]: { etb: 800, bundle: 400, box: 1200, tin: 450, blister: 150, upc: 3000, collection: 1500 },
  // 💰 v1.110⟨descuentos⟩ (§DSC.1): 10 intentos fallidos en 15 min ⇒ 15 min de bloqueo (supuesto del PO, §DSC.12).
  [SettingKey.DISCOUNT_CODE_MAX_FAILURES]: 10,
  [SettingKey.DISCOUNT_CODE_FAILURE_WINDOW_MIN]: 15,
  [SettingKey.DISCOUNT_CODE_BLOCK_MIN]: 15,
  [SettingKey.PATTERN_CLASSIFY_ENABLED]: 'on',
  [SettingKey.AUTO_LINK_ENABLED]: 'on',
  [SettingKey.AUTO_CONFIRM_MODE]: 'shadow',
  [SettingKey.AUTO_CONFIRM_HIGH_VALUE_CENTS]: 300_000,
  // rev v1.87⟨wishlist⟩ (§WSH.2). ⚠️ Idénticos al INSERT de M-74 (candado: test/wishlist.settings.spec.ts).
  [SettingKey.WISHLIST_MAX_PER_ACCOUNT]: 20,
  [SettingKey.WISHLIST_MAX_IVA_MODE]: 'with_iva',
  [SettingKey.WISHLIST_DAILY_MAIL_CAP]: 3,
  [SettingKey.WISHLIST_MAIL_WINDOW_MIN]: 30,
  [SettingKey.WISHLIST_TARGET_MARGIN_PCT]: 15,
  [SettingKey.WISHLIST_MARGIN_BASIS]: 'cost',
  [SettingKey.SEALED_RESTOCK_MAX_PENDING_PER_EMAIL]: 5,
  // §DEMANDA (API_CONTRACT_DEMANDA §1)
  [SettingKey.DEMAND_W_WISHLIST]: 3,
  [SettingKey.DEMAND_W_SEARCH]: 1,
  [SettingKey.DEMAND_SEARCH_WINDOW_DAYS]: 30,
  // v1.113⟨portada⟩ (§DYN.3)
  [SettingKey.FEATURED_POOL_SIZE]: 60,
  [SettingKey.FEATURED_RANDOM_SLOTS]: 8,
  [SettingKey.FEATURED_NEW_ARRIVAL_SLOTS]: 2,
  [SettingKey.FEATURED_NEW_ARRIVAL_WINDOW_DAYS]: 7,
  [SettingKey.FEATURED_ROTATION_HOUR]: 6,
  [SettingKey.GRADED_ESTIMATE_DAILY_CREDIT_CAP]: 3000,
  // v1.116⟨ids⟩ (§IDS.7): sin fila ⇒ 75 (IDS-B4). Decisión del dueño, HECHOS 2026-10-30 «Español y sellos (§IDS)…».
  [SettingKey.SPANISH_MARKET_PCT]: 75,
  [SettingKey.BUYLIST_SPANISH_PENALTY_PCT]: 15,
  [SettingKey.BUYLIST_SPANISH_ENABLED]: false,
  [SettingKey.BUYLIST_LEAGUE_ENABLED]: false,
  [SettingKey.DECKS_NAME_EQUIV_ENABLED]: true,
  [SettingKey.DECKS_FLOOR_CENTS]: DECKS_FLOOR_DEFAULT_CENTS,
  [SettingKey.FINISH_SWEEP_ENABLED]: true,
  [SettingKey.IMAGE_REPAIR_ENABLED]: true,
  [SettingKey.ORDER_RECOVERY_EMAIL_ENABLED]: true,
  [SettingKey.LAK_PICKUP_ENABLED]: true,
  [SettingKey.SPEI_MODE]: 'auto',
  [SettingKey.SPEI_RESERVATION_TTL_HOURS]: 72,
  [SettingKey.SPEI_MAX_PENDING_GLOBAL]: 30,
  [SettingKey.CARD_SHOW_JAKOMI_COLLAB]: true,
  // 💰 §CREDITO-TIENDA: NACE APAGADO (§11: no se enciende sin el contador); +10 % sobre el efectivo (dueño).
  [SettingKey.STORE_CREDIT_ENABLED]: 'off',
  [SettingKey.STORE_CREDIT_BONUS_PCT]: 10,
  [SettingKey.STORE_CREDIT_SCOPE]: ['raw'],
};

/**
 * v1.51 (M-46, §4.38r.1) — **claves RETIRADAS que SIGUEN EN LA TABLA de entornos ya sembrados.**
 *
 * No se borran, y es deliberado: (1) borrar filas de `ConfigSetting` en producción sería *escribir en
 * la configuración* para conseguir **cero** efecto de comportamiento —el código nuevo ya no las lee— y
 * §11.0 punto 4 lo prohíbe; (2) si el deploy se revierte, **la fila es lo que mantiene fail-closed al
 * código viejo** (encuentra `off` y no gasta), así que el rollback es seguro y completo.
 *
 * El coste de dejarlas es que **mienten a quien lea la tabla a pelo**, y por eso existe esta lista: el
 * inventario de arranque (§11.0, `SettingsService.logConfigInventory`) las imprime bajo el rótulo
 * «claves RETIRADAS presentes». Sin ese rótulo son una **trampa de diagnóstico**: el día del incidente
 * alguien lee `graded_estimate_ingest_enabled = off` y concluye que el ingest está apagado **mientras
 * gasta**.
 *
 * Solo lleva las dos de M-46 a propósito: son las únicas cuyo nombre AFIRMA algo sobre el gasto vivo.
 * Otras retiradas históricas (`stripe_fee_iva_pct`, `rarity_map`, las cinco de `pricing_curve`) son
 * inertes y mudas — listarlas cada arranque sería el ruido que este inventario existe para no tener.
 */
export const RETIRED_SETTING_KEYS = [
  'graded_estimates_enabled',
  'graded_estimate_ingest_enabled',
  // v1.113⟨portada⟩ (M-93, §DYN.3): su nombre AFIRMA un tope de gasto que ya no existe (el tope vivo es por día CDMX).
  'graded_estimate_ingest_max_cards_per_run',
  // §PRICE-PATTERN v2 (6.2): el freno es una constante de código (`PATTERN_RUN_MAX = 150`); `PUT` con esta clave ⇒ 422 (clave desconocida).
  'pattern_correction_cap',
] as const;

/**
 * 💰 v1.113⟨portada⟩ (API_CONTRACT §DYN.5.4) — **las claves cuyo cambio mueve el precio de venta** (la salida del cuerpo único
 * `SaleDecisionService.decide`). Escribir cualquiera de ellas, por la puerta que sea (`PUT /admin/settings`,
 * `PUT /admin/settings/iva-transfer`, `PUT /admin/pricing/curve`, `PUT /admin/pricing/sealed-spreads`, `PUT /admin/fx`,
 * `PUT /admin/fx/mode`), dispara el cálculo `dial_change` del precio del día al instante.
 *
 * Candado DYN-B17 (`test/integration/dyn-listing-price-dials.e2e-spec.ts`), en los dos sentidos y sin excepciones
 * (v1.113.4): toda clave de `SettingKey` cuyo cambio altere la salida del cuerpo sobre el fixture DEBE estar aquí, y toda clave
 * de aquí DEBE moverla. ⛔ Quitar una que mueve ⇒ rojo; añadir una inerte ⇒ rojo.
 */
export const PRICE_AFFECTING_SETTING_KEYS: readonly SettingKeyType[] = [
  // Los dos diales que derivan `P` desde `L` (§M10-IVA.3).
  SettingKey.IVA_PCT,
  SettingKey.IVA_TRANSFER_PCT,
  // §D9: la comisión de plataforma (3.6 % de Stripe) va DENTRO de `P`. ⛔ `stripe_fee_fixed_cents` NO: el fijo lo absorbe la tienda y no entra al precio.
  SettingKey.STRIPE_FEE_PCT,
  // §PISO-COSTO F1: entran al neto `N(P)` del freno (el fijo y los 4 diales del freno; el IVA de la comisión sale de `iva_pct`, ya arriba).
  SettingKey.STRIPE_FEE_FIXED_CENTS,
  SettingKey.COST_FLOOR_MODE,
  SettingKey.COST_FLOOR_MIN_COST_CENTS,
  SettingKey.COST_FLOOR_MARGIN_BPS,
  SettingKey.COST_FLOOR_SUGGEST_MARGIN_BPS,
  SettingKey.COST_FLOOR_INCLUDE_FIXED,
  // La curva y el guardarraíl de venta (§4.36).
  SettingKey.PRICING_CURVE,
  SettingKey.PREMIUM_FLOOR_SALE_PUBLISH,
  // El sellado: spreads por presentación y la fuente de su mercado (§4.23a).
  SettingKey.SEALED_SPREAD_PCT_BY_SUBTYPE,
  SettingKey.SEALED_SPREAD_FALLBACK_PCT,
  SettingKey.SEALED_PRICE_SOURCE,
  // El tipo de cambio con que se convierte el mercado en USD AL VALUAR (§M2-F, conversión viva).
  SettingKey.FX_BUFFER_PCT,
  SettingKey.FX_MANUAL_OVERRIDE_RATE,
  SettingKey.FX_RATE_MODE,
  // El árbitro de mediana del mercado (§PRE.B). ⛔ `price_consensus_tolerance_pct` NO (v1.113.4): solo decide el booleano
  // `consensus`, que lee el candado del barrido (`decideLock`), no el cuerpo; lo que el barrido cambia (el caso, §DYN.5.9)
  // llega en el siguiente `daily` o por `review_open`.
  SettingKey.PRICE_ARBITER_FRESHNESS_DAYS,
  SettingKey.PRICE_ARBITER_SOURCES,
  // v1.116⟨ids⟩ (§IDS.2/.7): X del español ⇒ mueve `P` de toda pieza `es` (con y sin liga).
  SettingKey.SPANISH_MARKET_PCT,
  // §PISO-DECKS §5: el piso de las cartas de decks.
  SettingKey.DECKS_FLOOR_CENTS,
];

const PROVIDER_VALUES = ['pokemontcg_io', 'pokemonpricetracker', 'poketrace', 'manual'];

/**
 * Valores válidos del dial `price_provider` (`BulkPriceProvider` del ingest MASIVO; NO `poketrace`/
 * `manual`, que son del pricing per-carta).
 *
 * ⚠️⚠️ **v1.65 — el ENUM y la SEMÁNTICA de cada valor los fija `API_CONTRACT §M10-PP`**
 * (`<!-- CANON: proveedor-de-precio -->`). Este bloque lo **CITA y no lo transcribe** (§0-B.3 regla 8):
 * ni describe qué hace cada proveedor, ni cuál es el seed (eso es `I-PP1` y su literal vive en
 * `SETTING_DEFAULTS`, arriba — §M10-PP lo nombra `DEFAULT_SETTINGS`, mismo mapa), ni qué valor corre
 * en ningún entorno (`I-PP2`: el VIGENTE se LEE).
 * La versión anterior de este comentario afirmaba un seed, y ésa fue una de las cinco copias que
 * produjeron la contradicción medida en `ARCHITECTURE §4.35a(a)`.
 *
 * ⛔ **Nada se retira de esta lista sin pasar por el arquitecto** (regla 9): `pokemontcg_io` sigue aquí
 * porque es la palanca de rollback operativo (`I-PP3`), y el contenido EXACTO está pineado contra el
 * contrato en `test/settings.validation.spec.ts`.
 */
export const PRICE_PROVIDER_VALUES = ['pokemontcg_io', 'pokemonpricetracker', 'tcgcsv_singles'];

/** §MOTOR-CARTAS B2: valores del dial `catalog_source`. */
export const CATALOG_SOURCE_VALUES = ['tcgcsv', 'pokemontcg_first'];

/**
 * v1.19-sealed-tcgcsv (§4.19e): valores válidos del dial `sealed_price_source` (enum de
 * contrato `SealedPriceSource`; NO es enum de BD). `off` = fail-closed (no se ingiere nada).
 */
export const SEALED_PRICE_SOURCE_VALUES = ['tcgcsv', 'off'];
/** §PISO-COSTO F1: modos del freno. `off` = nada; `shadow` = mide y llena la lista sin ocultar; `on` = oculta/aplica mínimo. */
export const COST_FLOOR_MODE_VALUES = ['off', 'shadow', 'on'] as const;
export type CostFloorMode = (typeof COST_FLOOR_MODE_VALUES)[number];
/** §PRECIO-EVIDENCIA PE-15: `off` = idéntico a hoy; `shadow` = mide y registra sin escribir distinto; `on` = aplica la regla. */
export const PRICE_EVIDENCE_MODE_VALUES = ['off', 'shadow', 'on'] as const;
export type PriceEvidenceMode = (typeof PRICE_EVIDENCE_MODE_VALUES)[number];
/** §PRECIO-EVIDENCIA PE-7: ancla de venta de las piezas PROPIAS en `sin_respaldo` (`listado` = mid; `alto` = max(mid, venta NM más alta), tope market). */
export const THIN_MARKET_SELL_POLICY_VALUES = ['listado', 'alto'] as const;
export type ThinMarketSellPolicy = (typeof THIN_MARKET_SELL_POLICY_VALUES)[number];

function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && Number.isFinite(v);
}
function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}








/**
 * v2.0 (P-48, §4.36.3) — validador de PUERTA del dial `pricing_curve`. Delega en el ÚNICO validador
 * (`common/pricing-curve.validatePricingCurve`, invariantes V1–V8) y aplana su resultado estructurado al
 * `string | null` que espera `SETTING_VALIDATORS`. El endpoint dedicado `PUT /admin/pricing/curve` usa la
 * forma ESTRUCTURADA para emitir el `422` con su código propio y el `details` que señala QUÉ PUNTO lo
 * rompe (criterio 87); aquí se conserva el mensaje para que ninguna puerta quede más permisiva que la
 * otra (misma doctrina que `validateFxManualOverrideRate`, FX-B2).
 */
export function validatePricingCurveSetting(v: unknown): string | null {
  const problem = validatePricingCurve(v);
  if (problem == null) return null;
  const where =
    problem.details.axis != null && problem.details.index != null
      ? ` [${problem.details.axis}.points[${problem.details.index}]]`
      : problem.details.axis != null
        ? ` [${problem.details.axis}]`
        : '';
  return `${problem.code}: ${problem.message}${where}`;
}






/**
 * v1.23-sealed-sales (§4.23c): tope del spread de venta del sellado. Mismo criterio que el pct de
 * venta (markup arriba de mercado): puede superar 100% (una promo/pieza rara), tope 1000% evita typos.
 * SUP-8: el validador PERMITE `>= 0` (un spread 0 vende a mercado sin margen; el editor M2 lo advierte);
 * no se fuerza `> 0` para no bloquear una promo deliberada.
 */
export const SEALED_SPREAD_PCT_MAX = 1000;

/** Subtipos válidos del sellado (llaves de `sealed_spread_pct_by_subtype`). */
// v2.1.8: DERIVADO del schema. Con la lista de cinco a mano, `PUT /admin/pricing/sealed-spreads`
// devolvía 422 para `upc`/`collection`, así que el dueño NO podía calibrarles spread y salían al
// fallback del 25 % — un UPC es pieza grande, comparable a una box (18 %) o un ETB (22 %).
export const SEALED_SUBTYPE_KEYS: string[] = [...SEALED_SUBTYPE_VALUES];

/**
 * Valida el mapa `sealed_spread_pct_by_subtype`: objeto, cada clave ∈ `SEALED_SUBTYPE_KEYS`, cada
 * value número en `[0, SEALED_SPREAD_PCT_MAX]`. API_CONTRACT §M2 (GET/PUT /admin/pricing/sealed-spreads).
 *
 * ### v2.1.9 (D3-b) — `null` es el SENTINEL DE RETIRO, y NO es `0`
 * Un valor `null` significa **«quita la regla propia de esta presentación; usa `fallbackPct`»** y por
 * eso se ACEPTA aquí (el `PUT` lo traduce a borrar la llave del mapa persistido). Es el mismo sentinel
 * que este §M2 ya usa para el mismo gesto: `tcgplayerProductId: null` **desmapea** un item sellado.
 *
 * ⚠️ **`null` ≠ `0`, y confundirlos es un bug de DINERO.** `0` es un spread **legítimo** (§SUP-8) y
 * significa **vender AL mercado, sin markup**; `null` significa «no tengo regla, usa el global» (hoy
 * 25 %). Un campo VACIADO en la pantalla viaja como `null`, **jamás** como `0` — que pondría esa
 * presentación a precio de mercado sin margen sin que nadie lo pidiera.
 *
 * Se usa para VALIDAR el REQUEST (`SealedSpreadsUpdateRequest`), donde `null` es legal, y también
 * como validador del setting persistido — donde no habrá `null` nunca, porque el `PUT` los consume
 * borrando la llave. Aceptarlo en los dos lados es inocuo y evita un segundo cuerpo de la misma regla.
 */
export function validateSealedSpreads(v: unknown): string | null {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    return 'must be an object map { [subtype]: number }';
  }
  for (const [subtype, value] of Object.entries(v as Record<string, unknown>)) {
    if (!SEALED_SUBTYPE_KEYS.includes(subtype)) {
      return `invalid subtype "${subtype}": must be one of ${SEALED_SUBTYPE_KEYS.join('|')}`;
    }
    // D3-b: `null` = RETIRO de la regla (el PUT borra la llave). Legal y distinto de `0`.
    if (value === null) continue;
    if (!(isNum(value) && value >= 0 && value <= SEALED_SPREAD_PCT_MAX)) {
      return `invalid spread for "${subtype}": must be a number in [0, ${SEALED_SPREAD_PCT_MAX}], or null to remove the rule`;
    }
  }
  return null;
}

/**
 * Valida el fallback `sealed_spread_fallback_pct` (número en `[0, SEALED_SPREAD_PCT_MAX]`).
 *
 * v2.1.9 (D3-b) — **`null` NO se acepta aquí, a diferencia del mapa por presentación.** El global es
 * el respaldo del que dependen TODAS las presentaciones sin regla propia: retirarlo las dejaría sin
 * dónde derivar precio ⇒ `PRICE_PENDING` ⇒ **fuera de la vitrina**. Es una consecuencia de dinero
 * para un gesto que parece de limpieza, así que se corta con un mensaje que dice qué hacer en su
 * lugar: para «no aplicar markup global» el valor correcto es **`0`**, no la ausencia.
 */
export function validateSealedSpreadFallback(v: unknown): string | null {
  if (v === null) {
    return `fallbackPct cannot be removed: it is the fallback every presentation without its own rule depends on (removing it would leave them PRICE_PENDING, i.e. unpublished). Use 0 for "no global markup"`;
  }
  return isNum(v) && v >= 0 && v <= SEALED_SPREAD_PCT_MAX
    ? null
    : `must be a number in [0, ${SEALED_SPREAD_PCT_MAX}]`;
}

/**
 * FX-B1: cota SUPERIOR del override manual `fx_manual_override_rate`.
 *
 * ⚠️ **v1.63.4 (`FX-24`, §M2-F.8): ES UN ALIAS, no una segunda definición.** La banda de la tasa
 * —piso **y** techo— vive en **un solo sitio**, `common/fx-mode.ts` ({@link FX_RATE_MIN},
 * {@link FX_RATE_MAX}, {@link isFxRateInBand}), porque la comparten las **dos** puertas de escritura
 * y *dos literales en dos ficheros son dos bandas esperando a divergir*. Este nombre se conserva
 * porque hay citas vivas (specs, `pricing.controller`) y renombrarlo no aporta nada.
 */
export const MAX_FX_MANUAL_OVERRIDE_RATE = FX_RATE_MAX;

/**
 * FX-B2: validador ÚNICO del dial `fx_manual_override_rate`, compartido por las DOS puertas que lo
 * escriben (`PUT /admin/settings` vía SETTING_VALIDATORS y `PUT /admin/fx` vía FxController).
 *
 * ### ⭐⭐ v1.63.4 (`FX-24`, §M2-F.8) — LA BANDA GANA PISO: `(0, 1000]` → **`[1, 1000]`**
 * Regla: `null` (borra el override) **o** un número FINITO en la banda `[1, 1000]`, **extremos
 * incluidos**. Fraccional es válido porque `FxRate.rate` es `Decimal(12,6)`.
 *
 * **El veredicto lo da {@link isFxRateInBand}, que es el MISMO cuerpo que aplica el parser de la
 * SIE** ({@link parseBanxicoRate}): ninguna puerta queda más permisiva que la otra **en ninguno de
 * los dos extremos**, y la paridad se asierta como **identidad** (`FX-24(b)`), no como dos copias de
 * la misma lista. *El peso nunca ha valido más que el dólar: por debajo de `1` el número no es el
 * par, es su inversa, un error de escala o basura truncada.*
 *
 * ⚠️ El `message` **nombra los DOS extremos** (`FX-24(d)`): hasta v1.63.3 sólo nombraba el techo, así
 * que quien tecleaba `0.05` recibía un error que no explicaba nada de lo que acababa de pasar.
 */
export function validateFxManualOverrideRate(v: unknown): string | null {
  return v === null || (isNum(v) && isFxRateInBand(v))
    ? null
    : `must be null or a number in ${FX_RATE_BAND_TEXT} (USD→MXN is quoted in pesos per dollar: ` +
        `below ${FX_RATE_MIN} the number is not the pair — it is its inverse, a scale error or truncated garbage)`;
}

/** v1.23-sealed-sales (§4.23h): valores válidos de los feature flags del sellado (on|off). */
export const FEATURE_FLAG_VALUES = ['on', 'off'];

/**
 * v1.44-graded-estimate (I7, §4.38d) — valida una LISTA de grados (`grades` / `highlightGrades`):
 * array de strings ⊆ `{"10","9"}`, NO vacío y sin duplicados. Lista cerrada a propósito: otros grados
 * (PSA <= 8) y otras graduadoras quedan fuera de alcance (§O.1 — era §N.1 antes de que el merge de
 * pricing v2 desplazara el bloque del gancho), y una key desconocida sembraría un
 * grado que el resolver nunca podría leer.
 */
export function validateGradeList(v: unknown): string | null {
  if (!Array.isArray(v) || v.length === 0) {
    return `must be a non-empty array of grades (${GRADED_ESTIMATE_GRADE_VALUES.join('|')})`;
  }
  const seen = new Set<string>();
  for (const g of v) {
    if (typeof g !== 'string' || !GRADED_ESTIMATE_GRADE_VALUES.includes(g)) {
      return `invalid grade "${String(g)}": must be one of ${GRADED_ESTIMATE_GRADE_VALUES.join('|')}`;
    }
    if (seen.has(g)) return `duplicate grade "${g}"`;
    seen.add(g);
  }
  return null;
}

/** v1.44 (I6): `grading_min_upside_pct` = número en [0, 1000] (% de upside exigido por la curaduría). */
export function validateGradingMinUpsidePct(v: unknown): string | null {
  return isNum(v) && v >= 0 && v <= GRADING_MIN_UPSIDE_PCT_MAX
    ? null
    : `must be a number in [0, ${GRADING_MIN_UPSIDE_PCT_MAX}]`;
}

/**
 * ⭐⭐ **`iva_pct` — ENTERO en [0, 100], y el «entero» NO es gusto: es la COLUMNA.**
 *
 * **El defecto que cierra (medido, no supuesto).** El validador anterior era `isNum(v) && 0 <= v <= 100`
 * — `typeof v === 'number'`, o sea **decimales incluidos**. Pero la tasa que este dial fija se **congela
 * por orden** en `Order.ivaRatePct`, que es **`Int`** (`prisma/schema.prisma`). Medido contra Postgres 16
 * real con `prisma.order.create`: **`8.5` no revienta — se TRUNCA en silencio a `8`** (y `8.9`→`8`,
 * `15.999`→`15`, `0.5`→`0`: truncamiento hacia cero, no redondeo). No hay excepción, no hay aviso, no hay
 * fila de bitácora que lo diga.
 *
 * **Por qué eso es dinero y no cosmética.** El truncamiento ocurre **solo en la fila**, no en la
 * aritmética: `computeCartBreakdown` (`common/money.ts`) calcula `ivaCents` con el **float vivo**. Con el
 * dial en `8.5` y un subtotal de MX$100.00 se cobran **850 centavos** de IVA y se archiva `ivaRatePct = 8`
 * — una fila que dice *«cobré 8 %»* junto a un importe que es **8.5 %**. Esa fila es la que viaja al DTO
 * de la orden y la que sostiene el desglose fiscal: la orden **miente sobre la tasa con la que se cobró**,
 * y miente **hacia abajo**, que es el lado que le interesa a quien audite.
 *
 * **Por qué NO es un caso de laboratorio.** El **8 %** es una tasa de IVA **real** en México (zona
 * fronteriza norte). Un `8.5` no es un fat-finger exótico: es lo que teclea alguien que está en medio de
 * ese cambio y se equivoca por medio punto. Y el dial lo edita un `super_admin` **sin redeploy**.
 *
 * **Por qué se cierra AQUÍ y no en el esquema.** La cura barata sería volver la columna decimal; **no se
 * hace**: `Order.ivaRatePct` es zona compartida y su tipo es decisión del arquitecto.
 * ✅ **v1.64 (`D-IVA-4`) — esa decisión YA ESTÁ TOMADA y este comentario decía lo contrario.** D54 fue
 * **APROBADA el 2026-09-09** y `PROJECT §Q` es **alcance vigente**; llamarla *«borrador NO vigente»*
 * mandaba a quien leyera el fichero que gobierna dos diales de dinero a buscar una decisión pendiente
 * que ya no existe. **`ARCHITECTURE §4.44.g` la fija: la columna SIGUE siendo `Int` y el rango SIGUE
 * siendo entero**, también para el dial nuevo `iva_transfer_pct`. ⇒ **el razonamiento de abajo no
 * cambia ni una línea de lógica; lo que cambia es que ya no espera a nadie.**
 * El validador, en cambio, solo tiene que **dejar de aceptar lo que la columna no puede
 * representar**: un `422` explícito es estrictamente mejor que un truncamiento mudo en una tasa de
 * impuestos. **Nada legítimo se pierde**: las tres tasas mexicanas vigentes —`0`, `8` y `16`— son enteras.
 *
 * ⚠️ **Si algún día el negocio necesita una tasa fraccionaria, este validador NO es el sitio donde
 * relajarlo**: primero cambia la columna (decisión del arquitecto), después este rango. Relajarlo solo
 * aquí devuelve el truncamiento silencioso tal cual.
 */
export function validateIvaPct(v: unknown): string | null {
  return isInt(v) && v >= 0 && v <= 100
    ? null
    : 'must be an integer in [0, 100] (percent). Decimals are rejected because the rate is frozen ' +
        'per order in the integer column `Order.ivaRatePct`, where a value like 8.5 would be ' +
        'silently truncated to 8 while the charged IVA still used 8.5';
}

/**
 * ⭐⭐ **`iva_transfer_pct` — LA FRACCIÓN DE IVA QUE SE TRASLADA AL PRECIO EXHIBIDO. ENTERO en [0, 100].**
 * (v1.64-iva-inclusive, `ARCHITECTURE §4.44.g`, `API_CONTRACT §M10-IVA.1`, D54 aprobada 2026-09-09.)
 *
 * ⛔ **NO son puntos de IVA y NO es la tasa.** `t = 100` significa *«traslado el IVA entero»* (el
 * neutro: reproduce el cobro de hoy al centavo); `t = 0` significa *«lo absorbo entero»*. Bajar el
 * dial **⛔ no baja el impuesto: baja el precio exhibido**, y esa diferencia **sale del margen**. Es
 * un **dial de margen**, y por eso su puerta —`PUT /admin/settings/iva-transfer`, ABIERTA desde
 * v1.74/D56— exige que el servidor haya mostrado el costo en pesos antes de guardar (criterio 188).
 *
 * **Por qué ENTERO, con la misma razón exacta que `iva_pct` y `aportacion_pct`: es la COLUMNA.**
 * `Order.ivaTransferPct` es `Int` (M-50). Un `37.5` **no revienta: se TRUNCA en silencio a `37`**
 * mientras el precio exhibido se calculó con `37.5` — una fila que dice *«trasladé 37 %»* junto a un
 * importe que es de 37.5 %. Es literalmente el defecto que `TD-IVA-1`/`TD-IVA-2` cerraron.
 * El criterio **187** exige poder guardar `0`, `37`, `50` y `100`: los cuatro son enteros.
 *
 * ⚠️ **Si algún día el negocio necesita medio punto de traslación, este validador NO es el sitio donde
 * relajarlo.** El orden es: (1) la COLUMNA —decisión del arquitecto—, (2) después este rango. Al revés
 * devuelve el truncamiento mudo tal cual.
 *
 * *(El `message` nombra LOS DOS EXTREMOS a propósito: lo exige `API_CONTRACT §M10-IVA.5`, candado
 * `IVA-8(d)`.)*
 */
export function validateIvaTransferPct(v: unknown): string | null {
  return isInt(v) && v >= 0 && v <= 100
    ? null
    : 'must be an integer in [0, 100] (percentage points of IVA TRANSFERRED to the displayed ' +
        'price; 0 = absorbed, 100 = fully passed through). Decimals are rejected because the value ' +
        'is frozen per order in the integer column `Order.ivaTransferPct`, where 37.5 would be ' +
        'silently truncated to 37 while the displayed price still used 37.5';
}

/**
 * ⭐⭐ **`aportacion_pct` — ENTERO en [0, 100]. Mismo defecto que `iva_pct`, otro dial, otra columna.**
 *
 * **El defecto que cierra (medido contra Postgres 16 real, no deducido del tipo).** El validador
 * anterior era `isNum(v) && 0 <= v <= 100` — `typeof v === 'number'`, o sea **decimales incluidos**.
 * Pero el porcentaje se **congela por pieza** en `InventoryItem.acquisitionPct`, que es **`Int`**
 * (`prisma/schema.prisma`). Medido con `prisma.inventoryItem.create`: **`70.5` no revienta — se
 * TRUNCA en silencio a `70`** (`70.9`→`70`, `99.999`→`99`, `0.5`→`0`: truncamiento hacia cero, no
 * redondeo). Sin excepción, sin aviso, sin bitácora.
 *
 * **El agravante, que es el que convierte esto en dinero.** El truncamiento ocurre **solo en la
 * fila**, no en la aritmética. En `inventory.service.ts` el costo se calcula con el **float vivo**
 * (`computeAportacionCostCents(referenceCents, pct)`) y la MISMA variable se escribe en la columna
 * `Int`. Con el dial en `70.5` y una referencia de MX$1,000.00 la pieza archiva
 * `acquisitionCostCents = 70500` junto a `acquisitionPct = 70`, y **el 70 % de MX$1,000.00 son
 * 70,000 centavos, no 70,500**: *el porcentaje guardado NO reproduce el costo guardado*, y falla
 * **500 centavos por cada MX$1,000 de referencia** (con `70.9`, 900; con `99.999`, 999).
 *
 * **Por qué duele más que en el IVA.** `acquisitionCostCents` es **lo que la pieza dice que costó**:
 * la base del P&L y del margen, y —en aportación en especie— lo que se le acredita a quien aportó.
 * Quien audite y recalcule el costo desde el porcentaje archivado obtiene **menos costo del real**
 * ⇒ **margen inflado**. La fila no se contradice con un reporte externo: se contradice **consigo
 * misma**, y las dos mitades de la contradicción viajan juntas en el mismo DTO de inventario.
 *
 * **No es un valor de laboratorio.** `70` es el default y `100` lo manda el alta rápida; un `70.5`
 * es el medio punto de quien afina la política de aportación. El dial lo edita un `super_admin`
 * **sin redeploy**, y el camino del DTO (`acquisitionPct` con `@IsInt()`) **ya está blindado**: este
 * era el ÚNICO hueco por el que entraba un decimal.
 *
 * **Por qué se cierra AQUÍ y no en el esquema.** `InventoryItem.acquisitionPct` vive en
 * `prisma/schema.prisma`, **zona compartida**; su tipo es decisión del arquitecto.
 * ✅ **v1.64 (`D-IVA-4`) — el «cambio de contrato en vuelo» que decía esta línea era D54, y ATERRIZÓ:
 * aprobada 2026-09-09, `PROJECT §Q` es alcance vigente y `ARCHITECTURE §4.44.g` ratifica el criterio
 * entero (columna `Int` ⇒ rango entero).** No queda nada en vuelo que justifique esperar aquí.
 * El validador, en cambio, solo tiene que **dejar de aceptar lo que la
 * columna no puede representar**: un `422` explícito es estrictamente mejor que un truncamiento mudo
 * en la base del costo. **Nada legítimo se pierde**: los porcentajes de aportación que el negocio usa
 * hoy —`70` (default del formulario) y `100` (alta rápida, §4.39 del contrato)— son enteros.
 *
 * ⚠️ **Si algún día el negocio necesita una aportación fraccionaria (p. ej. 72.5 %), este validador
 * NO es el sitio donde relajarlo. El orden es: (1) la COLUMNA —decisión del arquitecto: decimal o
 * escalada en enteros—, (2) DESPUÉS este rango.** Relajarlo solo aquí devuelve, tal cual, el
 * truncamiento silencioso y la fila que se contradice a sí misma.
 */
export function validateAportacionPct(v: unknown): string | null {
  return isInt(v) && v >= 0 && v <= 100
    ? null
    : 'must be an integer in [0, 100] (percent). Decimals are rejected because the percentage is ' +
        'frozen per piece in the integer column `InventoryItem.acquisitionPct`, where a value like ' +
        '70.5 would be silently truncated to 70 while the acquisition cost was still computed with ' +
        '70.5 — the stored percentage would no longer reproduce the stored cost';
}

/** v1.44 (I6): `graded_estimate_freshness_days` = entero en [1, 365]. */
export function validateGradedEstimateFreshnessDays(v: unknown): string | null {
  return isInt(v) && v >= GRADED_ESTIMATE_FRESHNESS_DAYS_MIN && v <= GRADED_ESTIMATE_FRESHNESS_DAYS_MAX
    ? null
    : `must be an integer in [${GRADED_ESTIMATE_FRESHNESS_DAYS_MIN}, ${GRADED_ESTIMATE_FRESHNESS_DAYS_MAX}] (days)`;
}

/**
 * ============================ v1.51 (M-46, §4.39l) — LOS DIEZ DIALES DEL CICLO ============================
 * Validadores de los diez, y la **validación CRUZADA BLOQUEANTE** entre tres de ellos.
 */

/** Plazos del ciclo (diales 1, 2, 4) y umbrales de alerta/posición (6, 8, 10): **entero ≥ 1**. */
export function validatePositiveIntDial(unit: string): (v: unknown) => string | null {
  return (v) => (isInt(v) && v >= 1 ? null : `must be an integer >= 1 (${unit})`);
}

/**
 * **Dial 9 — `buylist_minimum_offer_net_cents`: el `0` NO es un valor legal, y NO es pedantería.**
 *
 * Con el piso en `0` la guarda de emisión `net < 0` **nunca dispara** y vuelve a ser emitible **la
 * oferta que anuncia MX$0** — el agujero exacto que (o.12) cerró. Con el piso en su **valor mínimo
 * legal (1 centavo)** la regla degenera **EXACTAMENTE** en la de v1.51.1 (`net < 1` ⇔ `net <= 0`):
 * **la guarda vieja no se perdió, se convirtió en el suelo del dial**, y por eso el suelo no puede
 * bajar más. *Poner este dial en 0 sería el «apagar un dial en vez de retirarlo» que la arquitectura
 * prohíbe en tres sitios distintos.*
 */
export function validateBuylistMinimumOfferNetCents(v: unknown): string | null {
  return isInt(v) && v >= 1
    ? null
    : 'must be an integer >= 1 (cents). 0 is NOT legal: with the floor at 0 the `net < floor` guard ' +
        'never fires and an offer announcing MX$0 becomes issuable again';
}

/**
 * **Nombre de la regla cruzada, en el `details` del 422.** ⚠️ **CAMBIA POR SEGUNDA VEZ**
 * (`…_lt_threshold` → `…_lt_minimum` → **`…_fee_plus_min_net_le_min_request`**): los nombres
 * anteriores describen relaciones de **dos** términos que **ya no son la regla**, y *un
 * `details.rule` que miente es peor que uno ausente*.
 */
export const BUYLIST_CROSS_DIAL_RULE = 'buylist_fee_plus_min_net_le_min_request';

/** Los tres diales que participan en la validación cruzada. El **10 NO está**, y es a propósito. */
export interface BuylistCrossDialValues {
  shippingFeeCents: number;
  minimumOfferNetCents: number;
  minimumRequestCents: number;
}

export interface BuylistCrossDialProblem {
  rule: typeof BUYLIST_CROSS_DIAL_RULE;
  message: string;
  shippingFeeCents: number;
  minimumOfferNetCents: number;
  minimumRequestCents: number;
}

/**
 * **VALIDACIÓN CRUZADA BLOQUEANTE ENTRE TRES DIALES (criterio 127) — tercera reformulación (D34).**
 *
 * ```
 * ⛔ v1.51   (SUPERSEDED):  buylistShippingFeeCents                               <  buylistShippingThresholdCents
 * ⛔ v1.51.1 (SUPERSEDED):  buylistShippingFeeCents                               <  buylistMinimumRequestCents
 * ✅ v1.51.2 (VIGENTE):     buylistShippingFeeCents + buylistMinimumOfferNetCents <= buylistMinimumRequestCents
 *                           //  18000 + 20000 = 38000  <=  50000   ⇒  guarda (defaults, $120 de holgura)
 * ```
 *
 * **En una frase: _el bruto mínimo OFERTABLE nunca puede superar el mínimo de COMPRA_.** O sea:
 * **nunca prometemos comprar desde una cifra que el sistema después no podría ofertar.**
 *
 * ### Por qué gana un término (y la propiedad sube un escalón en la misma dirección)
 * La versión de v1.51.1 impedía que «la solicitud más chica que el sistema acepta crear, aprobada
 * entera y al precio cotizado, depositara **MX$0**». Con el piso de D34 aparece un fallo **peor y
 * hasta ahora imposible**: que esa misma solicitud **no se pueda ni EMITIR**. Ocurre exactamente
 * cuando `tarifa + piso > mínimo`, y **los tres diales pueden ser legales por separado**: con
 * `tarifa=$200, piso=$350, mínimo=$500` la regla vieja pasa ($200 < $500) y sin embargo un vendedor
 * que cotiza **exactamente $500** —la cifra que le prometimos— crea su solicitud, espera **7 días
 * hábiles** y recibe un *«no procederemos»* **que no decidió ninguna persona**: lo decidió una
 * combinación de diales. *Un trato que no le paga nada a quien cumplió perfecto era una **oferta
 * rota**; un trato que ni siquiera se puede formular es una **promesa rota**.*
 *
 * ### SUSTITUYE a la de v1.51.1, no se apila
 * Con `piso >= 1`, `tarifa + piso <= mínimo` **implica** `tarifa < mínimo`. Conservar las dos dejaría
 * una regla **que no puede disparar nunca**, y una regla que no dispara es la que el primer refactor
 * borra *«porque no hace nada»*. **La vieja queda CONTENIDA en la nueva**, y el borde
 * `(49999, 1, 50000)` lo demuestra.
 *
 * ### Por qué `<=` y no `<`
 * Con `tarifa + piso = mínimo`, la solicitud mínima aprobada entera produce un neto **exactamente
 * igual al piso**, y la guarda de emisión es `net < piso` ⇒ **la oferta SALE**. Rechazar la igualdad
 * prohibiría una configuración que funciona.
 *
 * ### Lo que esta validación SIGUE SIN garantizar, dicho en voz alta
 * El mínimo se juzga **al crear la solicitud** sobre el **total cotizado** y **NO se re-aplica a la
 * oferta** (criterio 158(c)): el **bruto ofertado** puede quedar por debajo de `requiredGrossCents`
 * tras un cherry-pick. **Ese caso NO lo cubre ningún dial** —los diales no ven el recorte— y por eso
 * se cubre **donde sí se ve: en la emisión** (`422 OFFER_NET_BELOW_MINIMUM`). **Dos guardas, dos
 * bases, cero solapamiento:** M10 protege del **dial mal puesto**; la emisión, de la **oferta mal
 * armada**.
 *
 * ⚠️ **Es BLOQUEANTE, no una advertencia**, y aplica **en los TRES sentidos**: subir la tarifa,
 * subir el piso o bajar el mínimo de compra se rechazan **igual**.
 */
export function validateBuylistCrossDials(
  v: BuylistCrossDialValues,
): BuylistCrossDialProblem | null {
  const { shippingFeeCents, minimumOfferNetCents, minimumRequestCents } = v;
  if (shippingFeeCents + minimumOfferNetCents <= minimumRequestCents) return null;
  return {
    rule: BUYLIST_CROSS_DIAL_RULE,
    message:
      `buylistShippingFeeCents (${shippingFeeCents}) + buylistMinimumOfferNetCents ` +
      `(${minimumOfferNetCents}) = ${shippingFeeCents + minimumOfferNetCents} exceeds ` +
      `buylistMinimumRequestCents (${minimumRequestCents}). The minimum OFFERABLE gross must never ` +
      'be above the minimum PURCHASE amount: otherwise the smallest request the system accepts to ' +
      'create could not even be offered, and a seller who quoted exactly the amount we promised ' +
      'would wait the full issue deadline only to be told "we will not proceed" — a decision no ' +
      'person made. Lower the shipping fee or the net floor, or raise the purchase minimum.',
    shippingFeeCents,
    minimumOfferNetCents,
    minimumRequestCents,
  };
}

/**
 * Validadores por dial (fix correctness #2). Cada uno devuelve un mensaje de error o
 * `null` si es válido. Rangos coherentes con la matemática de `money.ts` para que un
 * dial mal escrito NO rompa el checkout (NaN / división por cero / negativos).
 */
export const SETTING_VALIDATORS: Record<SettingKeyType, (v: unknown) => string | null> = {
  [SettingKey.SHIPPING_FEE_CENTS]: (v) => (isInt(v) && v >= 0 ? null : 'must be an integer >= 0 (cents)'),
  // ⭐ ENTERO, no «número»: el pct se congela en la columna `Int` `InventoryItem.acquisitionPct` y un
  // `70.5` se truncaba a `70` EN SILENCIO mientras el COSTO se calculaba con 70.5 — la fila dejaba de
  // reproducir su propio costo. Ver el docblock de `validateAportacionPct`.
  [SettingKey.APORTACION_PCT]: validateAportacionPct,
  // ⭐ ENTERO, no «número»: la tasa se congela en la columna `Int` `Order.ivaRatePct` y un `8.5` se
  // truncaba a `8` EN SILENCIO mientras el cobro usaba 8.5. Ver el docblock de `validateIvaPct`.
  [SettingKey.IVA_PCT]: validateIvaPct,
  // ⭐ ENTERO en [0,100], y el «entero» NO es gusto: es la COLUMNA `Order.ivaTransferPct` (`Int`,
  // M-50). Un `37.5` se truncaría en silencio a `37` mientras el precio se calculó con `37.5` — el
  // MISMO defecto que cerraron `validateIvaPct` y `validateAportacionPct`. Ver `validateIvaTransferPct`.
  [SettingKey.IVA_TRANSFER_PCT]: validateIvaTransferPct,
  [SettingKey.SALES_MARKUP_PCT]: (v) => (isNum(v) && v >= 0 ? null : 'must be a number >= 0'),
  // §D9 8.4: stripe_fee_pct es una FRACCIÓN en [0, 0.10] (Stripe MX cobra ~3.6 %); la condición cruzada con el IVA
  // (`pct × (1+IVA) ≤ 0.25`) se valida al guardar `stripe_fee_pct` o `iva_pct` (`validateStripeFeeCombination`).
  [SettingKey.STRIPE_FEE_PCT]: (v) => (isNum(v) && v >= 0 && v <= 0.1 ? null : 'must be a fraction in [0, 0.10]'),
  [SettingKey.FISCAL_YEAR_START_MONTH]: (v) => (isInt(v) && v >= 1 && v <= 12 ? null : 'must be an integer in [1, 12]'),
  [SettingKey.REPORTS_ATTENTION_BPS]: REPORT_SETTING_VALIDATORS.attentionBps,
  [SettingKey.REPORTS_MARGIN_DROP_BPS]: REPORT_SETTING_VALIDATORS.marginDropBps,
  [SettingKey.REPORTS_MIN_MARGIN_BPS]: REPORT_SETTING_VALIDATORS.minMarginBps,
  [SettingKey.REPORTS_SALES_GOAL_MONTH_CENTS]: REPORT_SETTING_VALIDATORS.monthlyGoalCents,
  [SettingKey.REPORTS_IDLE_DAYS]: REPORT_SETTING_VALIDATORS.idleDays,
  [SettingKey.REPORTS_JUNTA_SECTIONS]: REPORT_SETTING_VALIDATORS.juntaSections,
  [SettingKey.REPORTS_RANKING_SIZE]: REPORT_SETTING_VALIDATORS.rankingSize,
  [SettingKey.STRIPE_FEE_FIXED_CENTS]: (v) => (isInt(v) && v >= 0 ? null : 'must be an integer >= 0 (cents)'),
  // v1.40 (P-37): STRIPE_FEE_IVA_PCT retirado (deriva de IVA_PCT); ya no hay validador para esa key.
  [SettingKey.BUYLIST_CAP_PER_REQUEST_CENTS]: (v) => (isInt(v) && v >= 0 ? null : 'must be an integer >= 0 (cents)'),
  [SettingKey.BUYLIST_CAP_PER_MONTH_CENTS]: (v) => (isInt(v) && v >= 0 ? null : 'must be an integer >= 0 (cents)'),
  [SettingKey.INE_THRESHOLD_CENTS]: (v) => (isInt(v) && v >= 0 ? null : 'must be an integer >= 0 (cents)'),
  [SettingKey.REPO_CAP_PER_CARD_CENTS]: (v) => (isInt(v) && v >= 0 ? null : 'must be an integer >= 0 (cents)'),
  [SettingKey.FX_BUFFER_PCT]: (v) => (isNum(v) && v >= 0 && v <= 100 ? null : 'must be a number in [0, 100]'),
  // override de FX: null (sin override) o un tipo de cambio en (0, MAX] (FX-B1/FX-B2, validador
  // compartido con PUT /admin/fx para que ambas puertas apliquen el mismo rango).
  [SettingKey.FX_MANUAL_OVERRIDE_RATE]: validateFxManualOverrideRate,
  // v1.63.1 (§4.43g punto 3): acepta los TRES valores ALMACENABLES y nada más. `"legacy"` es el
  // seed, NO un modo de API. Un `true` o un `"AUTO"` en esta fila no puede quedar guardado
  // pareciendo un modo — y si aparece por escritura directa a la BD, `resolveFxMode()` lo trata
  // como legacy (no cambia lo que está pasando) y el inventario de arranque lo grita.
  [SettingKey.FX_RATE_MODE]: (v) =>
    typeof v === 'string' && (FX_RATE_MODE_STORED_VALUES as readonly string[]).includes(v)
      ? null
      : `must be one of ${FX_RATE_MODE_STORED_VALUES.join('|')}`,
  [SettingKey.PRICING_PROVIDER_RAW]: (v) =>
    typeof v === 'string' && PROVIDER_VALUES.includes(v) ? null : `must be one of ${PROVIDER_VALUES.join('|')}`,
  [SettingKey.PRICING_PROVIDER_GRADED]: (v) =>
    typeof v === 'string' && PROVIDER_VALUES.includes(v) ? null : `must be one of ${PROVIDER_VALUES.join('|')}`,
  [SettingKey.PRICING_PROVIDER_SEALED]: (v) =>
    typeof v === 'string' && PROVIDER_VALUES.includes(v) ? null : `must be one of ${PROVIDER_VALUES.join('|')}`,
  // Fuera del enum de `API_CONTRACT §M10-PP` ⇒ `422 VALIDATION_ERROR`. La lista vive en
  // `PRICE_PROVIDER_VALUES` (arriba) y NO se re-escribe aquí: este comentario llegó a transcribir un
  // enum de DOS valores que ya no era el del contrato (§0-B.3 regla 8).
  [SettingKey.PRICE_PROVIDER]: (v) =>
    typeof v === 'string' && PRICE_PROVIDER_VALUES.includes(v)
      ? null
      : `must be one of ${PRICE_PROVIDER_VALUES.join('|')}`,
  // v1.19-sealed-tcgcsv (§4.19e): IsIn(['tcgcsv','off']) → 422 VALIDATION_ERROR si otro valor.
  [SettingKey.SEALED_PRICE_SOURCE]: (v) =>
    typeof v === 'string' && SEALED_PRICE_SOURCE_VALUES.includes(v)
      ? null
      : `must be one of ${SEALED_PRICE_SOURCE_VALUES.join('|')}`,
  // v2.0 (P-48, §4.36.3): la CURVA. Editable SOLO por PUT /admin/pricing/curve (no está en
  // SETTING_DTO_MAP), pero se valida igual en esta puerta: V1–V8 money-safe, sin excepción.
  [SettingKey.PRICING_CURVE]: validatePricingCurveSetting,
  // v1.80.8.5 (`M2-PF`): MISMO validador que aplica el loader en lectura (fila inválida ⇒ `none` + log).
  [SettingKey.PREMIUM_FLOOR_SALE_PUBLISH]: validatePremiumFloorSalePublish,
  // v1.23-sealed-sales (§4.23c/§4.23h): spreads del sellado (editados por M2, no por PUT settings,
  // pero se validan igual) + feature flags on|off.
  [SettingKey.SEALED_SPREAD_PCT_BY_SUBTYPE]: validateSealedSpreads,
  [SettingKey.SEALED_SPREAD_FALLBACK_PCT]: validateSealedSpreadFallback,
  [SettingKey.SEALED_VALUE_TREND]: (v) =>
    typeof v === 'string' && FEATURE_FLAG_VALUES.includes(v) ? null : `must be one of ${FEATURE_FLAG_VALUES.join('|')}`,
  [SettingKey.SEALED_RESTOCK_ALERTS]: (v) =>
    typeof v === 'string' && FEATURE_FLAG_VALUES.includes(v) ? null : `must be one of ${FEATURE_FLAG_VALUES.join('|')}`,
  // v1.44-graded-estimate (M-41, §4.38d): los cinco diales de M2 se editan por
  // GET/PUT /admin/pricing/graded-estimates (no por PUT /admin/settings), pero se validan igual —
  // misma doctrina que los spreads del sellado. `grading_cost_tiers` usa el validador COMPARTIDO
  // I1–I5 de `common/graded-estimate.ts` (el mismo que aplica el PUT y la lectura fail-closed).
  [SettingKey.GRADED_ESTIMATE_GRADES]: validateGradeList,
  [SettingKey.GRADED_ESTIMATE_HIGHLIGHT_GRADES]: validateGradeList,
  [SettingKey.GRADED_ESTIMATE_FRESHNESS_DAYS]: validateGradedEstimateFreshnessDays,
  [SettingKey.GRADING_COST_TIERS]: (v) => validateGradingCostTiers(v)?.message ?? null,
  [SettingKey.GRADING_MIN_UPSIDE_PCT]: validateGradingMinUpsidePct,
  // v1.50.2 (I8/I9) — MISMOS validadores compartidos que aplica el `PUT` de M2 y la lectura fail-closed
  // del resolver. Una sola verdad por invariante: si divergieran, el `422` y el apagado on-read dirían
  // cosas distintas sobre el mismo valor.
  [SettingKey.GRADED_ESTIMATE_MANUAL_FRESHNESS_DAYS]: validateGradedEstimateManualFreshnessDays,
  [SettingKey.GRADED_ESTIMATE_MAX_RAW_MULTIPLE]: validateGradedEstimateMaxRawMultiple,
  [SettingKey.GRADED_ESTIMATE_MIN_SAMPLE_COUNT]: validateGradedEstimateMinSampleCount,
  [SettingKey.GRADED_ESTIMATE_SOURCE_STAT]: validateGradedEstimateSourceStat,
  // v1.51 (M-46) — EL dial del gancho (M10, seed `off`): on|off, editable por PUT /admin/settings.
  // SOLO el string `'on'` enciende en la LECTURA (`gradingHookEnabledFrom`); aquí se rechaza todo lo
  // que no sea `on|off` para que un `true` o un `'ON'` no queden guardados pareciendo encendidos.
  [SettingKey.GRADING_HOOK_ENABLED]: (v) =>
    typeof v === 'string' && FEATURE_FLAG_VALUES.includes(v) ? null : `must be one of ${FEATURE_FLAG_VALUES.join('|')}`,
  [SettingKey.INE_RETENTION_DAYS]: (v) => (isInt(v) && v >= 0 ? null : 'must be an integer >= 0 (days)'),
  // ===== v1.51 (M-46, §4.39l) — los DIEZ diales del ciclo de adquisición =====
  // ⚠️ Estos validadores son POR DIAL. La relación ENTRE tres de ellos (`tarifa + piso <= mínimo`) NO
  // se puede expresar aquí —un validador por clave solo ve su propio valor— y por eso vive en
  // `SettingsService.update`, que es el único punto que conoce el ESTADO RESULTANTE. Ver
  // `validateBuylistCrossDials`.
  [SettingKey.BUYLIST_OFFER_ACCEPT_DEADLINE_BUSINESS_DAYS]: validatePositiveIntDial('business days'),
  [SettingKey.BUYLIST_SHIP_DEADLINE_BUSINESS_DAYS]: validatePositiveIntDial('business days'),
  // Dial 3: `>= 0` (un mínimo de 0 significa «sin mínimo», que es una política legítima). Su cota
  // superior efectiva la impone la validación CRUZADA, no este validador.
  [SettingKey.BUYLIST_MINIMUM_REQUEST_CENTS]: (v) =>
    isInt(v) && v >= 0 ? null : 'must be an integer >= 0 (cents)',
  [SettingKey.BUYLIST_OFFER_ISSUE_DEADLINE_BUSINESS_DAYS]: validatePositiveIntDial('business days'),
  [SettingKey.BUYLIST_OPERATOR_OFFER_CAP_CENTS]: (v) =>
    isInt(v) && v >= 0 ? null : 'must be an integer >= 0 (cents)',
  [SettingKey.BUYLIST_VARIANT_POSITION_CAP]: validatePositiveIntDial('pieces'),
  [SettingKey.BUYLIST_SHIPPING_FEE_CENTS]: (v) =>
    isInt(v) && v >= 0 ? null : 'must be an integer >= 0 (cents)',
  [SettingKey.BUYLIST_SHIPMENT_CONFIRM_ALERT_BUSINESS_DAYS]: validatePositiveIntDial('business days'),
  // ⚠️ Dial 9: `>= 1`. El `0` NO es legal — ver el docblock del validador.
  [SettingKey.BUYLIST_MINIMUM_OFFER_NET_CENTS]: validateBuylistMinimumOfferNetCents,
  [SettingKey.BUYLIST_OFFER_REISSUE_ALERT_COUNT]: validatePositiveIntDial('cancellations'),
  // rev BSD-1 (§BSD.9): 1..60 y 0..30. El efectivo del aviso es `min(warn, close − 1)` (lo aplica `guide-clock.ts`, no aquí:
  // un validador por clave no ve la otra).
  [SettingKey.BUYLIST_GUIDE_CLOSE_CALENDAR_DAYS]: (v) => (isInt(v) && v >= 1 && v <= 60 ? null : 'must be an integer 1..60 (calendar days)'),
  [SettingKey.BUYLIST_GUIDE_WARN_DAYS_BEFORE_CLOSE]: (v) => (isInt(v) && v >= 0 && v <= 30 ? null : 'must be an integer 0..30 (days)'),
  [SettingKey.BUYLIST_PERSONA_DEADLINE_DAYS]: (v) => (isInt(v) && v >= 3 && v <= 30 ? null : 'must be an integer 3..30 (calendar days)'),
  // ⚠️ B-4 — interruptor del paso 6 (NO es el dial 11). `on|off` estricto, por el mismo motivo que
  // `grading_hook_enabled`: que un `true` o un `'ON'` no queden guardados **pareciendo encendidos**
  // en la fila que decide si se mandan correos terminales a vendedores reales.
  [SettingKey.BUYLIST_NO_OFFER_EXPIRY_ENABLED]: (v) =>
    typeof v === 'string' && FEATURE_FLAG_VALUES.includes(v) ? null : `must be one of ${FEATURE_FLAG_VALUES.join('|')}`,
  // Fecha `yyyy/MM/dd` (formato pokemontcg.io) para la frontera del sync de catálogo.
  [SettingKey.CATALOG_SOURCE]: (v) => (typeof v === 'string' && CATALOG_SOURCE_VALUES.includes(v) ? null : `must be one of ${CATALOG_SOURCE_VALUES.join('|')}`),
  [SettingKey.CATALOG_SYNC_FROM_DATE]: (v) =>
    typeof v === 'string' && /^\d{4}\/\d{2}\/\d{2}$/.test(v) ? null : 'must be a date string yyyy/MM/dd',
  [SettingKey.OPERATOR_REFUND_CAP_24H_CENTS]: (v) => (isInt(v) && v >= 0 ? null : 'must be an integer >= 0 (cents)'),
  [SettingKey.CASE_REFUND_HARD_MULTIPLIER]: (v) => (isInt(v) && v >= 2 && v <= 50 ? null : 'must be an integer in [2, 50]'),
  // v1.91⟨precios⟩ (M-75, §PRE.G): los CINCO diales del árbitro. Validadores PUROS en `common/robust-market.ts`.
  [SettingKey.PRICE_JUMP_FACTOR]: validatePriceJumpFactor,
  [SettingKey.PRICE_JUMP_FACTOR_BUY]: validatePriceJumpFactor,
  [SettingKey.PRICE_ARBITER_FRESHNESS_DAYS]: validatePriceArbiterFreshnessDays,
  [SettingKey.PRICE_CONSENSUS_TOLERANCE_PCT]: validatePriceConsensusTolerancePct,
  [SettingKey.PRICE_ARBITER_SOURCES]: validatePriceArbiterSources,
  // ⭐💰 v1.81 (M-66, §19.19.12) — los doce de Skydropx (`shipping-dials.ts`).
  [SettingKey.SHIPPING_PROVIDER]: validateShippingProvider,
  [SettingKey.SHIPPING_LABEL_PURCHASE]: validateShippingLabelPurchase,
  [SettingKey.SKYDROPX_ORIGIN_ADDRESS_TEMPLATE_ID]: validateOriginTemplateId,
  [SettingKey.SKYDROPX_ORIGIN_SNAPSHOT]: validateOriginSnapshot,
  [SettingKey.SHIPPING_PREFERRED_CARRIERS]: validatePreferredCarriers,
  [SettingKey.SHIPPING_DROPOFF_POINTS]: validateDropoffPoints,
  [SettingKey.SHIPPING_CONSIGNMENT_NOTE]: validateConsignmentNote,
  [SettingKey.SHIPPING_PACKAGE_RULE_BOX_MIN_CARDS]: validateIntRange(1, 500),
  [SettingKey.SKYDROPX_LOW_BALANCE_CENTS]: (v) => (isInt(v) && v >= 0 ? null : 'must be an integer >= 0 (cents)'),
  [SettingKey.SHIPPING_TRACKING_POLL_MINUTES]: validateIntRange(5, 1440),
  [SettingKey.SHIPPING_EXTERNAL_TRACKING_REGISTER]: (v) => (typeof v === 'boolean' ? null : 'must be a boolean'),
  [SettingKey.BUYLIST_INBOUND_TRACKING_POLL_MINUTES]: validateIntRange(15, 1440),
  [SettingKey.BUYLIST_INBOUND_STALLED_DAYS]: validateIntRange(2, 90),
  [SettingKey.SHIPPING_INSURANCE_TIERS]: validateInsuranceTiers,
  [SettingKey.SHIPPING_INSURANCE_MODE]: validateInsuranceMode,
  [SettingKey.SHIPPING_INSURANCE_STEP_CENTS]: validateInsuranceStep,
  [SettingKey.SHIPPING_INSURANCE_FLOOR_CENTS]: validateInsuranceFloor,
  [SettingKey.SHIPPING_INSURANCE_CAP_CENTS]: validateInsuranceCap,
  [SettingKey.SHIPPING_INSURANCE_CURVE_AUTO]: rejectInsuranceCurveWrite,
  [SettingKey.SHIPPING_LABEL_FORMAT]: validateShippingLabelFormat,
  // 💰 v1.80.12.9 (§19.29.8). ⛔ El tope en 0 NO es legal (criterio 319: para cerrar compras está el interruptor).
  [SettingKey.OPERATOR_LABEL_CAP_24H_CENTS]: validateIntRange(100, 100000000),
  [SettingKey.SHIPPING_LABEL_REISSUE_MAX_PER_SHIPMENT]: validateIntRange(0, 10),
  [SettingKey.SPEND_ALERTS_DISABLED]: validateSpendAlertsDisabled,
  [SettingKey.SPEND_ALERT_LABEL_CAP_WARN_PCT]: validateIntRange(1, 99),
  [SettingKey.SPEND_ALERT_SHIPMENT_CANCEL_COUNT]: validateIntRange(1, 10),
  [SettingKey.SPEND_ALERT_PERSON_CANCEL_COUNT_24H]: validateIntRange(1, 50),
  [SettingKey.SPEND_ALERT_CHARGE_DRIFT_IMMEDIATE_CENTS]: validateNonNegIntCents,
  [SettingKey.SPEND_ALERT_EXTRA_CHARGE_IMMEDIATE_CENTS]: validateNonNegIntCents,
  [SettingKey.SPEND_ALERT_CANCEL_REFUND_DAYS]: validateIntRange(1, 30),
  [SettingKey.SPEND_ALERT_LABEL_NOT_SHIPPED_DAYS]: validateIntRange(1, 30),
  [SettingKey.COST_FLOOR_MODE]: (v) => (typeof v === 'string' && (COST_FLOOR_MODE_VALUES as readonly string[]).includes(v) ? null : `must be one of ${COST_FLOOR_MODE_VALUES.join('|')}`),
  [SettingKey.PRICE_EVIDENCE_MODE]: (v) => (typeof v === 'string' && (PRICE_EVIDENCE_MODE_VALUES as readonly string[]).includes(v) ? null : `must be one of ${PRICE_EVIDENCE_MODE_VALUES.join('|')}`),
  [SettingKey.THIN_MARKET_SELL_POLICY]: (v) => (typeof v === 'string' && (THIN_MARKET_SELL_POLICY_VALUES as readonly string[]).includes(v) ? null : `must be one of ${THIN_MARKET_SELL_POLICY_VALUES.join('|')}`),
  [SettingKey.PPT_EVIDENCE_DAILY_CREDITS]: validateIntRange(0, 5000),
  [SettingKey.PRICE_EVIDENCE_MAX_SUSPECTS]: validateIntRange(1, 5000),
  [SettingKey.PRICE_EVIDENCE_OWNER_SET]: (v) => (typeof v === 'boolean' ? null : 'must be a boolean'),
  [SettingKey.COST_FLOOR_MIN_COST_CENTS]: validateIntRange(0, 100_000_000),
  [SettingKey.COST_FLOOR_MARGIN_BPS]: validateIntRange(0, 2000),
  [SettingKey.COST_FLOOR_SUGGEST_MARGIN_BPS]: validateIntRange(0, 10_000),
  [SettingKey.COST_FLOOR_INCLUDE_FIXED]: (v) => (typeof v === 'boolean' ? null : 'must be a boolean'),
  // 💰 v1.86⟨accesorios⟩ (§AC.11): rangos del contrato.
  [SettingKey.ENERGY_BUNDLE_PRICE_CENTS]: validateIntRange(1, 100_000),
  [SettingKey.ACCESSORY_SUGGESTION_COUNT]: validateIntRange(0, 6),
  // 💰 v1.109 (§4-G.12): `F` entero 0..MAX_CENTS (TL-ENV-4: sin tope, un dial > Int32 no cabe en `Order.shippingFeeCents`);
  // el umbral entero 1..MAX_CENTS (0 regalaría el envío de todo pedido, de cualquier clase; v1.109.3).
  [SettingKey.DIRECT_SHIP_CARDS_FEE_CENTS]: validateIntRange(0, MAX_CENTS),
  [SettingKey.DIRECT_SHIP_SEALED_FEE_CENTS]: validateIntRange(0, MAX_CENTS),
  [SettingKey.DIRECT_SHIP_FREE_FROM_CENTS]: validateIntRange(1, MAX_CENTS),
  [SettingKey.SHIP_V3_ENABLED]: (v) => (v === 'on' || v === 'off' ? null : "must be 'on' or 'off'"),
  [SettingKey.SHIP_MARGIN_CENTS]: validateIntRange(0, 1_000_000),
  [SettingKey.SHIP_ENVELOPE_MAX_CARDS]: validateIntRange(1, 1000),
  [SettingKey.SHIP_QUOTE_TTL_S]: validateIntRange(60, 86_400),
  [SettingKey.SHIP_QUOTE_TIMEOUT_MS]: validateIntRange(500, 30_000),
  [SettingKey.SHIP_SERVICE_ORDER]: (v) =>
    Array.isArray(v) && v.length > 0 && v.length <= 6 && new Set(v).size === v.length && v.every((c) => typeof c === 'string' && /^[a-z0-9_]{2,60}$/.test(c))
      ? null
      : 'must be a non-empty array (≤ 6) of distinct provider service codes',
  [SettingKey.SHIP_COST_OVER_QUOTE_CENTS]: validateIntRange(0, 1_000_000),
  [SettingKey.SHIP_SKYDROPX_MAX_PER_MIN]: validateIntRange(1, 600),
  [SettingKey.SHIP_CACHE_TTL_S]: validateIntRange(60, 86_400),
  [SettingKey.SHIP_SEALED_WEIGHTS_G]: (v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return 'must be an object { subtype: grams }';
    const o = v as Record<string, unknown>;
    for (const k of Object.values(SealedSubtype)) {
      const g = o[k];
      if (typeof g !== 'number' || !Number.isInteger(g) || g < 1 || g > 30_000) return `${k}: must be an integer 1..30000 (grams)`;
    }
    return Object.keys(o).length === Object.values(SealedSubtype).length ? null : 'unknown subtype key';
  },
  // 💰 v1.110⟨descuentos⟩ (§DSC.1): enteros ≥ 1 o `422 VALIDATION_ERROR`.
  [SettingKey.DISCOUNT_CODE_MAX_FAILURES]: validatePositiveIntDial('failures'),
  [SettingKey.DISCOUNT_CODE_FAILURE_WINDOW_MIN]: validatePositiveIntDial('minutes'),
  [SettingKey.DISCOUNT_CODE_BLOCK_MIN]: validatePositiveIntDial('minutes'),
  [SettingKey.PATTERN_CLASSIFY_ENABLED]: (v) =>
    typeof v === 'string' && FEATURE_FLAG_VALUES.includes(v) ? null : `must be one of ${FEATURE_FLAG_VALUES.join('|')}`,
  [SettingKey.AUTO_LINK_ENABLED]: (v) =>
    typeof v === 'string' && FEATURE_FLAG_VALUES.includes(v) ? null : `must be one of ${FEATURE_FLAG_VALUES.join('|')}`,
  [SettingKey.AUTO_CONFIRM_MODE]: (v) =>
    // §PRECIOS-AUTO B1: `on` se rechaza al escribir hasta PA-2 (el job trata todo valor ≠ `off` como `shadow`).
    typeof v === 'string' && ['off', 'shadow'].includes(v) ? null : 'must be one of off|shadow (on is not accepted until PA-2)',
  [SettingKey.AUTO_CONFIRM_HIGH_VALUE_CENTS]: validateIntRange(10_000, 100_000_000),
  // rev v1.87⟨wishlist⟩ (§WSH.2): dominios de la tabla; `on|off` estricto (un `true` o `'ON'` no queda «pareciendo encendido»).
  [SettingKey.WISHLIST_MAX_PER_ACCOUNT]: validateIntRange(1, 200),
  [SettingKey.WISHLIST_MAX_IVA_MODE]: (v) =>
    v === 'with_iva' || v === 'without_iva' ? null : 'must be one of with_iva|without_iva',
  [SettingKey.WISHLIST_DAILY_MAIL_CAP]: validateIntRange(1, 20),
  [SettingKey.WISHLIST_MAIL_WINDOW_MIN]: validateIntRange(0, 720),
  [SettingKey.WISHLIST_TARGET_MARGIN_PCT]: validateIntRange(0, 100),
  [SettingKey.WISHLIST_MARGIN_BASIS]: (v) => (v === 'cost' || v === 'sale' ? null : 'must be one of cost|sale'),
  [SettingKey.SEALED_RESTOCK_MAX_PENDING_PER_EMAIL]: validateIntRange(1, 50),
  // §DEMANDA: pesos del score y ventana de búsquedas (contrato: ventana 7..90).
  [SettingKey.DEMAND_W_WISHLIST]: validateIntRange(0, 100),
  [SettingKey.DEMAND_W_SEARCH]: validateIntRange(0, 100),
  [SettingKey.DEMAND_SEARCH_WINDOW_DAYS]: validateIntRange(7, 90),
  // v1.113⟨portada⟩ (§DYN.3): rangos enteros de la tabla del contrato. Combinaciones: `validateFeaturedCombination`.
  [SettingKey.FEATURED_POOL_SIZE]: validateIntRange(1, 500),
  [SettingKey.FEATURED_RANDOM_SLOTS]: validateIntRange(0, 20),
  [SettingKey.FEATURED_NEW_ARRIVAL_SLOTS]: validateIntRange(0, 4),
  [SettingKey.FEATURED_NEW_ARRIVAL_WINDOW_DAYS]: validateIntRange(1, 30),
  [SettingKey.FEATURED_ROTATION_HOUR]: validateIntRange(0, 23),
  [SettingKey.GRADED_ESTIMATE_DAILY_CREDIT_CAP]: validateIntRange(0, 20000),
  // v1.116⟨ids⟩ (§IDS.7): entero [1, 200]; vacío, 0, negativo, decimal o fuera ⇒ 422.
  [SettingKey.SPANISH_MARKET_PCT]: validateSpanishMarketPct,
  [SettingKey.BUYLIST_SPANISH_PENALTY_PCT]: (v) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 90 ? null : 'must be an integer in [0, 90] (percent)',
  [SettingKey.BUYLIST_SPANISH_ENABLED]: (v) => (typeof v === 'boolean' ? null : 'must be a boolean'),
  [SettingKey.BUYLIST_LEAGUE_ENABLED]: (v) => (typeof v === 'boolean' ? null : 'must be a boolean'),
  [SettingKey.DECKS_NAME_EQUIV_ENABLED]: (v) => (typeof v === 'boolean' ? null : 'must be a boolean'),
  [SettingKey.DECKS_FLOOR_CENTS]: (v) => (isValidDecksFloorCents(v) ? null : 'must be 0 or a multiple of 100 between 100 and 20000'),
  [SettingKey.FINISH_SWEEP_ENABLED]: (v) => (typeof v === 'boolean' ? null : 'must be a boolean'),
  [SettingKey.IMAGE_REPAIR_ENABLED]: (v) => (typeof v === 'boolean' ? null : 'must be a boolean'),
  [SettingKey.ORDER_RECOVERY_EMAIL_ENABLED]: (v) => (typeof v === 'boolean' ? null : 'must be a boolean'),
  [SettingKey.LAK_PICKUP_ENABLED]: (v) => (typeof v === 'boolean' ? null : 'must be a boolean'),
  [SettingKey.SPEI_MODE]: (v) => (v === 'auto' || v === 'off' ? null : "must be 'auto' or 'off'"),
  [SettingKey.SPEI_RESERVATION_TTL_HOURS]: (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 24 && v <= 168 ? null : 'must be an integer between 24 and 168'),
  [SettingKey.SPEI_MAX_PENDING_GLOBAL]: (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1000 ? null : 'must be an integer between 1 and 1000'),
  [SettingKey.CARD_SHOW_JAKOMI_COLLAB]: (v) => (typeof v === 'boolean' ? null : 'must be a boolean'),
  // 💰 §CREDITO-TIENDA §5: `on|off` estricto, entero 0..50 y subconjunto de los cuatro tipos.
  [SettingKey.STORE_CREDIT_ENABLED]: (v) => (v === 'on' || v === 'off' ? null : "must be 'on' or 'off'"),
  [SettingKey.STORE_CREDIT_BONUS_PCT]: validateIntRange(0, STORE_CREDIT_BONUS_PCT_MAX),
  [SettingKey.STORE_CREDIT_SCOPE]: validateStoreCreditScope,
};

/** Mapea las keys de DB a los nombres camelCase del DTO de M10 (API_CONTRACT §M10). */
export const SETTING_DTO_MAP: Record<string, SettingKeyType> = {
  shippingFeeCents: SettingKey.SHIPPING_FEE_CENTS,
  aportacionPct: SettingKey.APORTACION_PCT,
  ivaPct: SettingKey.IVA_PCT,
  salesMarkupPct: SettingKey.SALES_MARKUP_PCT,
  stripeFeePct: SettingKey.STRIPE_FEE_PCT,
  stripeFeeFixedCents: SettingKey.STRIPE_FEE_FIXED_CENTS,
  // v1.40 (Enmienda A, P-37): `stripeFeeIvaPct` se RETIRA del DTO de §M10. Ya no se expone en GET ni
  // se acepta en PUT (una key `stripeFeeIvaPct` en el body cae en 422 como cualquier key desconocida).
  buylistCapPerRequestCents: SettingKey.BUYLIST_CAP_PER_REQUEST_CENTS,
  buylistCapPerMonthCents: SettingKey.BUYLIST_CAP_PER_MONTH_CENTS,
  ineThresholdCents: SettingKey.INE_THRESHOLD_CENTS,
  repoCapPerCardCents: SettingKey.REPO_CAP_PER_CARD_CENTS,
  fxBufferPct: SettingKey.FX_BUFFER_PCT,
  fxManualOverrideRate: SettingKey.FX_MANUAL_OVERRIDE_RATE,
  pricingProviderRaw: SettingKey.PRICING_PROVIDER_RAW,
  pricingProviderGraded: SettingKey.PRICING_PROVIDER_GRADED,
  pricingProviderSealed: SettingKey.PRICING_PROVIDER_SEALED,
  // v1.14-price-ingest (WS-A, §M10): dial del proveedor de la ingesta masiva de precios.
  priceProvider: SettingKey.PRICE_PROVIDER,
  // v1.19-sealed-tcgcsv (§M10): dial fail-closed de la referencia de mercado del SELLADO.
  sealedPriceSource: SettingKey.SEALED_PRICE_SOURCE,
  // v1.23-sealed-sales (§M10): feature flags del sellado. Los SPREADS (sealed_spread_*) NO se
  // exponen aquí ni se editan por PUT /admin/settings: solo por GET/PUT /admin/pricing/sealed-spreads.
  sealedValueTrend: SettingKey.SEALED_VALUE_TREND,
  sealedRestockAlerts: SettingKey.SEALED_RESTOCK_ALERTS,
  // v1.51 (M-46, §M10, §4.38r): EL dial del gancho de grading — uno solo, gobierna exhibición Y
  // obtención (seed `off`). El RESTO de la config del gancho (escalones, minUpsidePct, frescura,
  // grados) NO se expone aquí: vive en los endpoints M2 dedicados GET/PUT
  // /admin/pricing/graded-estimates (como los spreads del sellado).
  //
  // ⛔ `gradedEstimatesEnabled` y `gradedEstimateIngestEnabled` quedan RETIRADAS de este mapa, y con
  // eso del `GET` y del `PUT`: `update()` valida contra esta lista blanca con `hasOwnProperty`, así
  // que enviarlas cae en `422 VALIDATION_ERROR` («unknown setting key») — mismo precedente que
  // `stripeFeeIvaPct` desde v1.40. No hace falta código de rechazo: hace falta NO estar aquí.
  gradingHookEnabled: SettingKey.GRADING_HOOK_ENABLED,
  // v1.1: frontera por defecto del sync de catálogo M2 (API_CONTRACT §M10).
  // ConfigSetting de primera clase: legible por GET y editable por PUT (validador yyyy/MM/dd).
  catalogSyncFromDate: SettingKey.CATALOG_SYNC_FROM_DATE,
  catalogSource: SettingKey.CATALOG_SOURCE,
  operatorRefundCap24hCents: SettingKey.OPERATOR_REFUND_CAP_24H_CENTS,
  caseRefundHardMultiplier: SettingKey.CASE_REFUND_HARD_MULTIPLIER,
  // v1.91⟨precios⟩ (M-75, §PRE.G, criterio 882): los CINCO diales del árbitro, expuestos en GET y editables por PUT.
  priceJumpFactor: SettingKey.PRICE_JUMP_FACTOR,
  priceJumpFactorBuy: SettingKey.PRICE_JUMP_FACTOR_BUY,
  priceArbiterFreshnessDays: SettingKey.PRICE_ARBITER_FRESHNESS_DAYS,
  priceConsensusTolerancePct: SettingKey.PRICE_CONSENSUS_TOLERANCE_PCT,
  priceArbiterSources: SettingKey.PRICE_ARBITER_SOURCES,
  // v1.80.8.5 (`M2-PF`, MONEY): el dial de VENTA «premium en el piso» — editable sin redeploy, auditado.
  premiumFloorSalePublish: SettingKey.PREMIUM_FLOOR_SALE_PUBLISH,
  // v1.51 (M-46, §M10): los DIEZ diales del ciclo de adquisición del buylist. Se exponen en el GET y
  // se editan por este PUT (mismo patrón que el resto de `ConfigSetting`): sin redeploy y auditados.
  // ⚠️ NO se expone ninguno de los DOS retirados (`buylistShippingThresholdCents` de D31 y el
  // «recorte material» de D28): no existen, y buscarlos en M10 debe dar NADA.
  buylistOfferAcceptDeadlineBusinessDays: SettingKey.BUYLIST_OFFER_ACCEPT_DEADLINE_BUSINESS_DAYS,
  buylistShipDeadlineBusinessDays: SettingKey.BUYLIST_SHIP_DEADLINE_BUSINESS_DAYS,
  buylistMinimumRequestCents: SettingKey.BUYLIST_MINIMUM_REQUEST_CENTS,
  buylistOfferIssueDeadlineBusinessDays: SettingKey.BUYLIST_OFFER_ISSUE_DEADLINE_BUSINESS_DAYS,
  buylistOperatorOfferCapCents: SettingKey.BUYLIST_OPERATOR_OFFER_CAP_CENTS,
  buylistVariantPositionCap: SettingKey.BUYLIST_VARIANT_POSITION_CAP,
  buylistShippingFeeCents: SettingKey.BUYLIST_SHIPPING_FEE_CENTS,
  buylistShipmentConfirmAlertBusinessDays: SettingKey.BUYLIST_SHIPMENT_CONFIRM_ALERT_BUSINESS_DAYS,
  buylistMinimumOfferNetCents: SettingKey.BUYLIST_MINIMUM_OFFER_NET_CENTS,
  buylistOfferReissueAlertCount: SettingKey.BUYLIST_OFFER_REISSUE_ALERT_COUNT,
  // rev BSD-1 (§BSD.9): los dos diales del cierre sin guía (M10, `super_admin`).
  buylistGuideCloseCalendarDays: SettingKey.BUYLIST_GUIDE_CLOSE_CALENDAR_DAYS,
  buylistGuideWarnDaysBeforeClose: SettingKey.BUYLIST_GUIDE_WARN_DAYS_BEFORE_CLOSE,
  buylistPersonaDeadlineDays: SettingKey.BUYLIST_PERSONA_DEADLINE_DAYS,
  // ⭐💰 v1.81 (M-66, §19.13 + §19.19.12): los doce de Skydropx. `shippingLabelPurchase`, `shippingInsuranceTiers` y
  // `shippingLabelFormat` entran (v1.80.11); `shippingDeclaredValueCapCents` NO existe (retirado, §19.19.5).
  shippingProvider: SettingKey.SHIPPING_PROVIDER,
  shippingLabelPurchase: SettingKey.SHIPPING_LABEL_PURCHASE,
  skydropxOriginAddressTemplateId: SettingKey.SKYDROPX_ORIGIN_ADDRESS_TEMPLATE_ID,
  skydropxOriginSnapshot: SettingKey.SKYDROPX_ORIGIN_SNAPSHOT,
  shippingPreferredCarriers: SettingKey.SHIPPING_PREFERRED_CARRIERS,
  shippingDropoffPoints: SettingKey.SHIPPING_DROPOFF_POINTS,
  shippingConsignmentNote: SettingKey.SHIPPING_CONSIGNMENT_NOTE,
  shippingPackageRuleBoxMinCards: SettingKey.SHIPPING_PACKAGE_RULE_BOX_MIN_CARDS,
  skydropxLowBalanceCents: SettingKey.SKYDROPX_LOW_BALANCE_CENTS,
  shippingTrackingPollMinutes: SettingKey.SHIPPING_TRACKING_POLL_MINUTES,
  shippingExternalTrackingRegister: SettingKey.SHIPPING_EXTERNAL_TRACKING_REGISTER,
  shippingInsuranceTiers: SettingKey.SHIPPING_INSURANCE_TIERS,
  shippingInsuranceMode: SettingKey.SHIPPING_INSURANCE_MODE,
  shippingInsuranceStepCents: SettingKey.SHIPPING_INSURANCE_STEP_CENTS,
  shippingInsuranceFloorCents: SettingKey.SHIPPING_INSURANCE_FLOOR_CENTS,
  shippingInsuranceCapCents: SettingKey.SHIPPING_INSURANCE_CAP_CENTS,
  shippingInsuranceCurveAuto: SettingKey.SHIPPING_INSURANCE_CURVE_AUTO,
  shippingLabelFormat: SettingKey.SHIPPING_LABEL_FORMAT,
  // 💰 v1.80.12.9 (§19.29.8): topes y avisos del gasto en guías.
  operatorLabelCap24hCents: SettingKey.OPERATOR_LABEL_CAP_24H_CENTS,
  shippingLabelReissueMaxPerShipment: SettingKey.SHIPPING_LABEL_REISSUE_MAX_PER_SHIPMENT,
  spendAlertsDisabled: SettingKey.SPEND_ALERTS_DISABLED,
  spendAlertLabelCapWarnPct: SettingKey.SPEND_ALERT_LABEL_CAP_WARN_PCT,
  spendAlertShipmentCancelCount: SettingKey.SPEND_ALERT_SHIPMENT_CANCEL_COUNT,
  spendAlertPersonCancelCount24h: SettingKey.SPEND_ALERT_PERSON_CANCEL_COUNT_24H,
  spendAlertChargeDriftImmediateCents: SettingKey.SPEND_ALERT_CHARGE_DRIFT_IMMEDIATE_CENTS,
  spendAlertExtraChargeImmediateCents: SettingKey.SPEND_ALERT_EXTRA_CHARGE_IMMEDIATE_CENTS,
  spendAlertCancelRefundDays: SettingKey.SPEND_ALERT_CANCEL_REFUND_DAYS,
  spendAlertLabelNotShippedDays: SettingKey.SPEND_ALERT_LABEL_NOT_SHIPPED_DAYS,
  costFloorMode: SettingKey.COST_FLOOR_MODE,
  // §PRECIO-EVIDENCIA PE-15: solo estos dos se exponen; `ppt_evidence_daily_credits` y `price_evidence_max_suspects` NO (no son del dueño).
  priceEvidenceMode: SettingKey.PRICE_EVIDENCE_MODE,
  thinMarketSellPolicy: SettingKey.THIN_MARKET_SELL_POLICY,
  costFloorMinCostCents: SettingKey.COST_FLOOR_MIN_COST_CENTS,
  costFloorMarginBps: SettingKey.COST_FLOOR_MARGIN_BPS,
  costFloorSuggestMarginBps: SettingKey.COST_FLOOR_SUGGEST_MARGIN_BPS,
  costFloorIncludeFixed: SettingKey.COST_FLOOR_INCLUDE_FIXED,
  // 💰 v1.86⟨accesorios⟩ (§AC.11): los edita el súper-admin; ⛔ NO son diales del dueño (no van a OWNER_ONLY_SETTING_KEYS).
  energyBundlePriceCents: SettingKey.ENERGY_BUNDLE_PRICE_CENTS,
  accessorySuggestionCount: SettingKey.ACCESSORY_SUGGESTION_COUNT,
  // 💰 v1.109 (§4-G.12): los tres de la regla de envío directo (⛔ no son diales del dueño: `super_admin` como el resto).
  directShipCardsFeeCents: SettingKey.DIRECT_SHIP_CARDS_FEE_CENTS,
  directShipSealedFeeCents: SettingKey.DIRECT_SHIP_SEALED_FEE_CENTS,
  directShipFreeFromCents: SettingKey.DIRECT_SHIP_FREE_FROM_CENTS,
  // 💰 §ENV3: envío por CP y carrito (`super_admin`; ⛔ no son diales del dueño).
  shipV3Enabled: SettingKey.SHIP_V3_ENABLED,
  shipMarginCents: SettingKey.SHIP_MARGIN_CENTS,
  shipEnvelopeMaxCards: SettingKey.SHIP_ENVELOPE_MAX_CARDS,
  shipQuoteTtlS: SettingKey.SHIP_QUOTE_TTL_S,
  shipQuoteTimeoutMs: SettingKey.SHIP_QUOTE_TIMEOUT_MS,
  shipServiceOrder: SettingKey.SHIP_SERVICE_ORDER,
  shipCostOverQuoteCents: SettingKey.SHIP_COST_OVER_QUOTE_CENTS,
  shipSkydropxMaxPerMin: SettingKey.SHIP_SKYDROPX_MAX_PER_MIN,
  shipCacheTtlS: SettingKey.SHIP_CACHE_TTL_S,
  shipSealedWeightsG: SettingKey.SHIP_SEALED_WEIGHTS_G,
  // 💰 v1.110⟨descuentos⟩ (§DSC.1): `super_admin`, auditados (⛔ no son diales del dueño de §Z).
  discountCodeMaxFailures: SettingKey.DISCOUNT_CODE_MAX_FAILURES,
  discountCodeFailureWindowMin: SettingKey.DISCOUNT_CODE_FAILURE_WINDOW_MIN,
  discountCodeBlockMin: SettingKey.DISCOUNT_CODE_BLOCK_MIN,
  // §PRICE-PATTERN: `super_admin` (⛔ no son diales del dueño de §Z).
  patternClassifyEnabled: SettingKey.PATTERN_CLASSIFY_ENABLED,
  autoLinkEnabled: SettingKey.AUTO_LINK_ENABLED,
  autoConfirmMode: SettingKey.AUTO_CONFIRM_MODE,
  autoConfirmHighValueCents: SettingKey.AUTO_CONFIRM_HIGH_VALUE_CENTS,
  // rev v1.87⟨wishlist⟩ (§WSH.2): los ocho de la lista de deseos (incluido el tope anti-abuso del «avísame» de sellados).
  wishlistMaxPerAccount: SettingKey.WISHLIST_MAX_PER_ACCOUNT,
  wishlistMaxIvaMode: SettingKey.WISHLIST_MAX_IVA_MODE,
  wishlistDailyMailCap: SettingKey.WISHLIST_DAILY_MAIL_CAP,
  wishlistMailWindowMin: SettingKey.WISHLIST_MAIL_WINDOW_MIN,
  wishlistTargetMarginPct: SettingKey.WISHLIST_TARGET_MARGIN_PCT,
  wishlistMarginBasis: SettingKey.WISHLIST_MARGIN_BASIS,
  sealedRestockMaxPendingPerEmail: SettingKey.SEALED_RESTOCK_MAX_PENDING_PER_EMAIL,
  // §DEMANDA (API_CONTRACT_DEMANDA §1): `super_admin` (⛔ no son diales del dueño de §Z).
  demandWWishlist: SettingKey.DEMAND_W_WISHLIST,
  demandWSearch: SettingKey.DEMAND_W_SEARCH,
  demandSearchWindowDays: SettingKey.DEMAND_SEARCH_WINDOW_DAYS,
  // v1.113⟨portada⟩ (§DYN.3): los seis sin dinero (⛔ no son diales del dueño de §Z: `super_admin` como el resto).
  featuredPoolSize: SettingKey.FEATURED_POOL_SIZE,
  featuredRandomSlots: SettingKey.FEATURED_RANDOM_SLOTS,
  featuredNewArrivalSlots: SettingKey.FEATURED_NEW_ARRIVAL_SLOTS,
  featuredNewArrivalWindowDays: SettingKey.FEATURED_NEW_ARRIVAL_WINDOW_DAYS,
  featuredRotationHour: SettingKey.FEATURED_ROTATION_HOUR,
  gradedEstimateDailyCreditCap: SettingKey.GRADED_ESTIMATE_DAILY_CREDIT_CAP,
  // 💰 v1.116⟨ids⟩ (§IDS.7): el dial del español; mismo rol que `PUT /admin/pricing/curve` (IDS-B10), auditado.
  spanishMarketPct: SettingKey.SPANISH_MARKET_PCT,
  // §BUYLIST-ES F1: castigo de idioma e interruptores de la compra (`super_admin`).
  buylistSpanishPenaltyPct: SettingKey.BUYLIST_SPANISH_PENALTY_PCT,
  buylistSpanishEnabled: SettingKey.BUYLIST_SPANISH_ENABLED,
  buylistLeagueEnabled: SettingKey.BUYLIST_LEAGUE_ENABLED,
  decksNameEquivEnabled: SettingKey.DECKS_NAME_EQUIV_ENABLED,
  finishSweepEnabled: SettingKey.FINISH_SWEEP_ENABLED,
  imageRepairEnabled: SettingKey.IMAGE_REPAIR_ENABLED,
  orderRecoveryEmailEnabled: SettingKey.ORDER_RECOVERY_EMAIL_ENABLED,
  lakPickupEnabled: SettingKey.LAK_PICKUP_ENABLED,
  speiMode: SettingKey.SPEI_MODE,
  speiReservationTtlHours: SettingKey.SPEI_RESERVATION_TTL_HOURS,
  speiMaxPendingGlobal: SettingKey.SPEI_MAX_PENDING_GLOBAL,
  cardShowJakomiCollab: SettingKey.CARD_SHOW_JAKOMI_COLLAB,
  // 💰 §CREDITO-TIENDA: `super_admin`, auditados.
  storeCreditEnabled: SettingKey.STORE_CREDIT_ENABLED,
  storeCreditBonusPct: SettingKey.STORE_CREDIT_BONUS_PCT,
  storeCreditScope: SettingKey.STORE_CREDIT_SCOPE,
};

/**
 * PEN-DYN-2 — las claves con regla CRUZADA (buylist §4.39l y Destacadas §DYN.3). Un `PUT` que toca alguna toma
 * `SETTINGS_CROSS_RULES_LOCK_KEY` dentro de su transacción y evalúa las reglas releyendo por `tx`; un candado para las dos
 * familias (los `PUT` de diales son raros: serializarlos no cuesta nada medible).
 */
export const CROSS_RULE_KEYS = [
  // §D9 8.4: comisión × (1+IVA) ≤ 0.25 (el divisor de `P` no baja de 0.75): se evalúa al guardar CUALQUIERA de las dos.
  SettingKey.STRIPE_FEE_PCT,
  SettingKey.IVA_PCT,
  SettingKey.BUYLIST_SHIPPING_FEE_CENTS,
  SettingKey.BUYLIST_MINIMUM_OFFER_NET_CENTS,
  SettingKey.BUYLIST_MINIMUM_REQUEST_CENTS,
  SettingKey.FEATURED_POOL_SIZE,
  SettingKey.FEATURED_RANDOM_SLOTS,
  SettingKey.FEATURED_NEW_ARRIVAL_SLOTS,
  // §SEGURO-DIN §3: `cap ≥ floor` sobre el valor RESULTANTE.
  SettingKey.SHIPPING_INSURANCE_FLOOR_CENTS,
  SettingKey.SHIPPING_INSURANCE_CAP_CENTS,
] as const;
/** Candado consultivo de las reglas cruzadas de diales (PEN-DYN-2). Clave propia (censo: `test/lock-keys.census.spec.ts`). */
export const SETTINGS_CROSS_RULES_LOCK_KEY = 64_440_960;

/**
 * §D9 8.4 (i) — `stripe_fee_pct × (1 + iva_pct/100) ≤ 0.25` sobre el valor RESULTANTE del `PUT`. `null` = cumple.
 * Mensaje en lenguaje llano; el valor anterior queda intacto (la transacción revierte).
 */
export function validateStripeFeeCombination(v: { stripePct: number; ivaPct: number }): { message: string } | null {
  const eff = v.stripePct * (1 + v.ivaPct / 100);
  if (eff <= 0.25 + 1e-12) return null;
  return {
    message:
      'La comisión de Stripe más su IVA no puede pasar de 25 % del precio: con estos valores el precio se dispararía. ' +
      'Baja la comisión o revisa el IVA.',
  };
}

/**
 * v1.113⟨portada⟩ (API_CONTRACT §DYN.3) — las DOS reglas de combinación de Destacadas, sobre el valor RESULTANTE del `PUT`
 * parcial: `featuredRandomSlots + featuredNewArrivalSlots ∈ [1, 20]` y `featuredPoolSize ≥ featuredRandomSlots`.
 * `null` = cumple; si no, el `details.rule` del `422`.
 */
export function validateFeaturedCombination(v: {
  poolSize: number;
  randomSlots: number;
  newArrivalSlots: number;
}): { rule: 'featured_slots_total' | 'featured_pool_lt_random'; message: string } | null {
  const total = v.randomSlots + v.newArrivalSlots;
  if (total < 1 || total > 20) {
    return {
      rule: 'featured_slots_total',
      message: `featuredRandomSlots (${v.randomSlots}) + featuredNewArrivalSlots (${v.newArrivalSlots}) = ${total} must be in [1, 20]`,
    };
  }
  if (v.poolSize < v.randomSlots) {
    return {
      rule: 'featured_pool_lt_random',
      message: `featuredPoolSize (${v.poolSize}) must be >= featuredRandomSlots (${v.randomSlots})`,
    };
  }
  return null;
}

/**
 * 🔒💰 D2g (API_CONTRACT §M4-SHIP.19.30.2 (1), C-21 (a), SDX-Z-2) — **los diales del DUEÑO.** Las 11 claves de §19.29.8
 * (incluido `skydropx_low_balance_cents`) + `shipping_label_purchase` (`HECHOS.md:58`: «lo enciende el dueño»).
 *
 * Un no dueño (`!isOwnerAccount(actor)`, leído de la BASE) que manda una de estas claves con un valor DISTINTO del vigente
 * recibe `403 OWNER_ONLY_SETTING {keys}` y NADA se escribe; si la manda IGUAL, se quita del cuerpo (⛔ un no dueño nunca
 * escribe una de estas claves: un formulario viejo no pisa un cambio reciente del dueño). Regla: **todo dial de §Z es del
 * dueño** — el censo PS-165 (`test/sdx-d2g.units.spec.ts`) pone rojo un dial de §Z que no esté aquí.
 * ⚠️ `operator_refund_cap_24h_cents` (v1.80.7) NO entra: lo decide su stream con AG-14 (§19.30.11).
 */
export const OWNER_ONLY_SETTING_KEYS: readonly SettingKeyType[] = [
  SettingKey.SHIPPING_LABEL_PURCHASE,
  SettingKey.SKYDROPX_LOW_BALANCE_CENTS,
  SettingKey.OPERATOR_LABEL_CAP_24H_CENTS,
  SettingKey.SHIPPING_LABEL_REISSUE_MAX_PER_SHIPMENT,
  SettingKey.SPEND_ALERTS_DISABLED,
  SettingKey.SPEND_ALERT_LABEL_CAP_WARN_PCT,
  SettingKey.SPEND_ALERT_SHIPMENT_CANCEL_COUNT,
  SettingKey.SPEND_ALERT_PERSON_CANCEL_COUNT_24H,
  SettingKey.SPEND_ALERT_CHARGE_DRIFT_IMMEDIATE_CENTS,
  SettingKey.SPEND_ALERT_EXTRA_CHARGE_IMMEDIATE_CENTS,
  SettingKey.SPEND_ALERT_CANCEL_REFUND_DAYS,
  SettingKey.SPEND_ALERT_LABEL_NOT_SHIPPED_DAYS,
  SettingKey.PRICE_EVIDENCE_MODE,
  SettingKey.THIN_MARKET_SELL_POLICY,
  SettingKey.COST_FLOOR_MODE,
  SettingKey.COST_FLOOR_MIN_COST_CENTS,
  SettingKey.COST_FLOOR_MARGIN_BPS,
  SettingKey.COST_FLOOR_SUGGEST_MARGIN_BPS,
  SettingKey.COST_FLOOR_INCLUDE_FIXED,
  // §BUYLIST-PERSONA M5 (criterio 12): el plazo de las entregas en persona lo cambia solo el dueño.
  SettingKey.BUYLIST_PERSONA_DEADLINE_DAYS,
];

/** Los nombres del DTO (camelCase) de `OWNER_ONLY_SETTING_KEYS`, ordenados: la MISMA lista de `403 {keys}` y de AG-22 `facts.keys` (S-GAS-9). */
export function ownerOnlyDtoKey(dtoKey: string): boolean {
  return (
    Object.prototype.hasOwnProperty.call(SETTING_DTO_MAP, dtoKey) && OWNER_ONLY_SETTING_KEYS.includes(SETTING_DTO_MAP[dtoKey])
  );
}
