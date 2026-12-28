import { Module } from '@nestjs/common';
import { PricingService } from './pricing.service';
// v1.91⟨precios⟩ (M-75, §PRE.D/E/F): la cola de revisión del candado anti-inflado.
import { PriceReviewService } from './price-review.service';
// v1.28 (P-18/P-22, §4.26): consola de controles de precio por variante (M-30).
import { VariantControlsService } from './variant-controls.service';
// v1.62 (§4.42 / §M2-B): consola de BOUNTIES — UNA lectura nueva, cero superficie de escritura.
import { AdminBountiesService } from './admin-bounties.service';
import { AdminBountiesController } from './admin-bounties.controller';
import { FxService } from './fx.service';
import { PricingController, FxController } from './pricing.controller';
import { CostFloorService } from './cost-floor.service';
import { CostFloorAdminService } from './cost-floor-admin.service';
import { CostFloorController } from './cost-floor.controller';
import { PokemonTcgIoProvider } from './providers/pokemontcg-io.provider';
import {
  PokeTraceProvider,
  PokemonPriceTrackerProvider,
} from './providers/graded-sealed.providers';
import { PriceSyncJobService } from '../../jobs/price-sync.service';
import { FxRefreshJobService } from '../../jobs/fx-refresh.service';
// WS-A (v1.14-price-ingest, §4.15): ingesta MASIVA de precios (BulkPriceProvider + PriceIngest).
import { PokemonTcgIoClient } from '../catalog/pokemontcg-io.client';
import { PokemonPriceTrackerBulkProvider } from './providers/pokemonpricetracker-bulk.provider';
import { PokemonTcgIoBulkProvider } from './providers/pokemontcg-io-bulk.provider';
// v1.44 (P-47, §4.35): PRIMARIO del barrido de singles por-acabado desde TCGCSV `tcgcsv_singles`.
// Reusa `TcgcsvCatalogClient` (cliente anti-SSRF compartido; stateless, instancia propia como el
// resto de clientes de este módulo — no crea ciclo con CatalogModule).
import { TcgcsvCatalogClient } from './providers/tcgcsv-singles.provider';
import { TcgcsvSinglesBulkPriceProvider } from './providers/tcgcsv-singles-bulk.provider';
// v1.91⟨precios⟩ (M-75, §PRE.A): provider REAL de TCGdex (tcgdex USD + cardmarket EUR) + su cliente HTTP.
import { TcgdexHttpClient } from './providers/tcgdex-http.client';
import { TcgdexBulkProvider } from './providers/tcgdex-bulk.provider';
// WS-A fix-ppt (2026-08-19): cliente HTTP con throttle + resolvedor de `CardSet.pptSetId`.
import { PptApiClient } from './providers/ppt-api.client';
import { PptSetMapper } from './ppt-set-mapper.service';
import { PriceIngestService } from './price-ingest.service';
import { PriceEvidenceService } from './price-evidence.service';
import { PriceEvidenceController } from './price-evidence.controller';
import { PptSyncStateService } from './ppt-sync-state.service';
import { GradedBudgetService } from './graded-budget.service';
import { SaleDecisionService } from './sale-decision.service';
import { PatrimonyValuationService } from './patrimony-valuation.service';
import { AutoLinkPriceGate } from './auto-link-price-gate.service';
import { StampedIngestService } from './stamped-ingest.service';
import { ManualVersionMergeService } from './manual-version-merge.service';
import { PatternReclassifyService } from './pattern-reclassify.service';
import { PromoNameCorrectionService } from './promo-name-correction.service';
import { ListingPriceService } from './listing-price.service';
import { DecksFloorService } from './decks-floor.service';
import { DecksFloorController } from './decks-floor.controller';
import { PriceIngestJobService } from '../../jobs/price-ingest.service';
// v1.19-sealed-tcgcsv (§4.19): referencia de mercado del SELLADO vía TCGCSV.
import { TcgcsvSealedBulkProvider } from './providers/tcgcsv-sealed.provider';
import { SealedPriceIngestService } from './sealed-price-ingest.service';
import { SealedMappingService } from './sealed-mapping.service';
import { SealedPricingController } from './sealed-pricing.controller';
import { SealedPriceIngestJobService } from '../../jobs/sealed-price-ingest.service';
// v1.22-1 (§4.22g/§4.22h): `price-ingest` escribe `pricedFinishesSnapshot` y LLAMA al ÚNICO escritor
// de `availableFinishes`. Se importa el módulo del reconciliador (compartido con CatalogModule sin ciclo).
import { FinishReconcilerModule } from '../catalog/finish-reconciler.module';
// v1.113⟨portada⟩ (§DYN.4.5): el ingest graded abre/cierra AG-24. Sin ciclo: SpendAlertsModule no importa PricingModule.
import { SpendAlertsModule } from '../spend-alerts/spend-alerts.module';

import { PriceReferenceRetentionService } from './price-reference-retention.service';
/**
 * PricingModule — M2. Providers intercambiables, FxService, PricingService y los
 * jobs price-sync/fx-refresh (que dependen de PricingService/FxService y por eso
 * viven aquí para evitar ciclos con JobsModule).
 *
 * WS-A: aloja además la ingesta masiva de precios (§4.15): los dos `BulkPriceProvider`, el
 * `PriceIngestService` y su `PriceIngestJobService` (fan-out BullMQ / secuencial). Se proveen y
 * exportan aquí (patrón price-sync/fx-refresh) para que JobsModule/SchedulerService/AdminJobs los
 * inyecten sin ciclos. `PokemonTcgIoClient` es stateless (solo ConfigService) → se provee también
 * aquí para el bulk legacy (instancia propia; NO crea ciclo con CatalogModule).
 */
@Module({
  imports: [FinishReconcilerModule, SpendAlertsModule],
  providers: [
    PricingService,
    PriceEvidenceService,
    PriceReviewService,
    VariantControlsService,
    AdminBountiesService,
    FxService,
    PokemonTcgIoProvider,
    PokemonPriceTrackerProvider,
    PokeTraceProvider,
    PriceSyncJobService,
    FxRefreshJobService,
    PokemonTcgIoClient,
    PptApiClient,
    PptSetMapper,
    PokemonPriceTrackerBulkProvider,
    PokemonTcgIoBulkProvider,
    // v1.44 (P-47, §4.35): provider primario de singles por-acabado + su cliente TCGCSV.
    TcgcsvCatalogClient,
    TcgcsvSinglesBulkPriceProvider,
    // v1.91⟨precios⟩ (M-75, §PRE.A): TCGdex (árbitro de mediana — familias tcgplayer + cardmarket).
    TcgdexHttpClient,
    TcgdexBulkProvider,
    PriceIngestService,
    PptSyncStateService,
    PriceIngestJobService,
    // v1.113⟨portada⟩ (§DYN.4.6): panel de presupuesto PSA.
    GradedBudgetService,
    // 💰 v1.113⟨portada⟩ (§DYN.5): el cuerpo único del precio de venta y el precio del día.
    SaleDecisionService,
    PatrimonyValuationService,
    ListingPriceService,
    // §PISO-DECKS: dial y pertenencia del piso de decks.
    DecksFloorService,
    // §PISO-COSTO F1-F3: el freno por costo (contexto/evaluación, y las operaciones del dueño).
    CostFloorService,
    CostFloorAdminService,
    // v1.116⟨ids⟩ (§IDS.3): paso de productos de liga del barrido diario.
    StampedIngestService,
    // §14.2: candado de precios (price_jump + freno de cordura) compartido por catálogo y por el refresco de liga en sets B3.
    AutoLinkPriceGate,
    // §ALTA-LIGA-2: fusión de versiones de liga manuales con el producto real (disparadores + job diario).
    ManualVersionMergeService,
    // §PRICE-PATTERN: job `pattern-reclassify` (versiones alternas «Pattern/Ball» fuera del precio base).
    PatternReclassifyService,
    // §PROMO-NOMBRE: productos `promo` por su propio nombre vuelven a la carta de set (corre con `pattern-reclassify`).
    PromoNameCorrectionService,
    // v1.19-sealed-tcgcsv (§4.19): adapter + ingest + curación del mapeo + su job (mismo
    // patrón price-ingest: viven aquí para que JobsModule/Scheduler los inyecten sin ciclos).
    TcgcsvSealedBulkProvider,
    SealedPriceIngestService,
    SealedMappingService,
    SealedPriceIngestJobService,
    // §PRECIOS-RETENCION: job `price-reference-retention`.
    PriceReferenceRetentionService,
  ],
  controllers: [
    PricingController,
    PriceEvidenceController,
    FxController,
    SealedPricingController,
    // §M2-B.1/§M2-B.2: READ-ONLY — este controller expone SOLO `@Get` (candado en
    // `test/admin-bounties.routes.spec.ts`).
    AdminBountiesController,
    // §PISO-COSTO F3: `super_admin`.
    CostFloorController,
    // §PISO-DECKS §5: `super_admin`.
    DecksFloorController,
  ],
  exports: [
    PricingService,
    PriceEvidenceService,
    PriceReviewService,
    FxService,
    PriceSyncJobService,
    FxRefreshJobService,
    PriceIngestService,
    PriceIngestJobService,
    GradedBudgetService,
    SaleDecisionService,
    PatrimonyValuationService,
    ListingPriceService,
    DecksFloorService,
    CostFloorService,
    StampedIngestService,
    AutoLinkPriceGate,
    ManualVersionMergeService,
    PatternReclassifyService,
    PromoNameCorrectionService,
    SealedPriceIngestService,
    SealedPriceIngestJobService,
    PriceReferenceRetentionService,
    // v1.36-sealed-alta (M-37, P-35): el proxy read-only de TCGCSV lo REUSA el alta dedicada de
    // sellado de M1 (`SealedCatalogAdminService`, stream «Inventario y vault») sin duplicar el
    // cliente anti-SSRF. Solo lectura de catálogo; la curación de mapeo sigue en M2.
    TcgcsvSealedBulkProvider,
  ],
})
export class PricingModule {}
