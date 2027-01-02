import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
// rev v1.87⟨wishlist⟩ (§WSH.7): sesión OPCIONAL en el alta del «avísame» y el reloj del job (mismo token que `wishlist`).
import { OptionalSessionGuard } from './optional-session.guard';
import { systemWishlistClock, WISHLIST_CLOCK } from '../wishlist/wishlist.constants';
import { CatalogService } from './catalog.service';
import { CardNameMatcherService } from './card-name-matcher.service';
import { CatalogSearchAssistService } from './catalog-search-assist.service';
import { FeaturedService } from './featured.service';
import { SetValueService } from './set-value.service';
import { SealedCatalogService } from './sealed-catalog.service';
import { MerchantFeedService } from './merchant-feed.service';
import { PublicSnapshotService } from './public-snapshot.service';
import { SealedRestockNotifyService } from './sealed-restock-notify.service';
import { CatalogController } from './catalog.controller';
import { AdminCatalogController } from './admin-catalog.controller';
// v1.44-graded-estimate (§M2 / §4.35d): diales del gancho + diagnóstico de curaduría. Vive aquí (y no en
// PricingController) porque el `/preview` compone los grupos raw publicados vía CatalogService, y
// CatalogModule ya importa PricingModule (al revés sería un ciclo).
import { GradedEstimatesController } from './graded-estimates.controller';
import { CatalogSyncService } from './catalog-sync.service';
import { PokemonTcgIoClient } from './pokemontcg-io.client';
import { PricingModule } from '../pricing/pricing.module';
import { FinishReconcilerModule } from './finish-reconciler.module';
// v1.29 (§4.27d): resolver de «1 carta ↔ N productos» desde TCGCSV + su cliente HTTP (hermano del
// provider sellado). Vive en el módulo catalog porque el paso corre dentro de `importSet`.
import { CardProductResolverService } from './card-product-resolver.service';
import { CardLinkRepairService } from './card-link-repair.service';
import { FinishSweepService } from './finish-sweep.service';
import { CatalogImageRepairService } from './catalog-image-repair.service';
import { TcgcsvSetImportService } from './tcgcsv-set-import.service';
import { TcgcsvGroupDiscoveryService } from './tcgcsv-group-discovery.service';
import { TcgcsvExpansionService } from './tcgcsv-expansion.service';
import { SetSearchKeyService } from './set-search-key.service';
import { CatalogAutoStateService } from './catalog-auto-state.service';
import { CatalogContentKeyBackfillService } from './catalog-content-key-backfill.service';
import { CatalogStaleAlertService } from './catalog-stale-alert.service';
import { CatalogAutoWatchService } from './catalog-auto-watch.service';
import { PromoCollectionLinkService } from './promo-collection-link.service';
import { PromoSetProductsService } from './promo-set-products.service';
import { TcgcsvGroupsCache } from './tcgcsv-groups-cache';
import { PatternReviewService } from './pattern-review.service';
import { PatternReviewController } from './pattern-review.controller';
import { FinishReviewService } from './finish-review.service';
import { LinkExceptionsService } from './link-exceptions.service';
import { CatalogAutoLinkService } from './catalog-auto-link.service';
import { AutoConfirmShadowService } from './auto-confirm-shadow.service';
import { PriceTrayController, PriceTrayService } from './price-tray.service';
import { CardLinkConfirmService } from './card-link-confirm.service';
import { AutoLinkAdminService } from './auto-link-admin.service';
import { TcgcsvCatalogClient } from '../pricing/providers/tcgcsv-singles.provider';
import { SetPriceSyncJobService } from '../../jobs/set-price-sync.service';
import { SetValueSnapshotJobService } from '../../jobs/set-value-snapshot.service';
import { CatalogPriceSyncJobService } from '../../jobs/catalog-price-sync.service';

/**
 * CatalogModule — Catálogo (M2) + gráfica PÚBLICA del valor de set (v1.9-set-chart). Aloja
 * `SetValueService` y los jobs `set-price-sync`/`set-value-snapshot` (dependen de PricingService/
 * SetValueService, por eso viven aquí para evitar ciclos con JobsModule, patrón portfolio-snapshot).
 */
@Module({
  imports: [PricingModule, FinishReconcilerModule, JwtModule.register({})], // SettingsModule/AuditModule/PrismaModule/ConfigModule son @Global
  providers: [
    AutoConfirmShadowService,
    PriceTrayService,
    CatalogService,
    // §BUSCADOR: matcher de nombres (una sola implementación para search-assist y demand-match) y el endpoint.
    CardNameMatcherService,
    CatalogSearchAssistService,
    // v1.113⟨portada⟩ (§DYN.2): Destacadas del día (lectura, tic, disparo manual y salud).
    FeaturedService,
    CatalogSyncService,
    PokemonTcgIoClient,
    // v1.29 (§4.27d): TCGCSV card-product resolver + su cliente HTTP (stateless).
    CardProductResolverService,
    CardLinkRepairService,
    FinishSweepService,
    CatalogImageRepairService,
    TcgcsvCatalogClient,
    // §AUTO-ENLACE fase 2: tanda diaria que liga y precia sola + caché de 24 h de `listGroups`.
    TcgcsvGroupsCache,
    CatalogAutoLinkService,
    CardLinkConfirmService,
    AutoLinkAdminService,
    LinkExceptionsService,
    FinishReviewService,
    PatternReviewService,
    // P-PROMOS (§5.12): import de cartas desde un grupo TCGCSV que pokemontcg.io no tiene.
    TcgcsvSetImportService,
    TcgcsvGroupDiscoveryService,
    // §MOTOR-CARTAS lote 1 (B5/B6): expansiones nuevas desde TCGCSV.
    TcgcsvExpansionService,
    SetSearchKeyService,
    PromoCollectionLinkService,
    CatalogAutoStateService,
    CatalogContentKeyBackfillService,
    CatalogStaleAlertService,
    CatalogAutoWatchService,
    // P-PROMOS-VIEJAS (§5.13): productos/precios de svp/swshp/smp/xyp/bwp/dpp por tabla fija.
    PromoSetProductsService,
    SetValueService,
    SealedCatalogService,
    // §GSHOP.B: feed de Google Merchant Center.
    MerchantFeedService,
    PublicSnapshotService,
    SealedRestockNotifyService,
    SetPriceSyncJobService,
    SetValueSnapshotJobService,
    // v1.12-catalog-pricing (§4.13c): vive aquí porque depende de CatalogSyncService (evita ciclos
    // con JobsModule, mismo patrón que set-price-sync).
    CatalogPriceSyncJobService,
    OptionalSessionGuard,
    { provide: WISHLIST_CLOCK, useValue: systemWishlistClock },
  ],
  controllers: [CatalogController, AdminCatalogController, GradedEstimatesController, PatternReviewController, PriceTrayController],
  exports: [
    CatalogService,
    CardNameMatcherService,
    FeaturedService,
    SetValueService,
    SealedCatalogService,
    SealedRestockNotifyService,
    SetPriceSyncJobService,
    SetValueSnapshotJobService,
    CatalogPriceSyncJobService,
    CatalogAutoWatchService,
    CatalogAutoLinkService,
    FinishSweepService,
    CatalogImageRepairService,
  ],
})
export class CatalogModule {}
