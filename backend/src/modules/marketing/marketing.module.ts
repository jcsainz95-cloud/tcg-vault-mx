/**
 * MarketingModule — Panel de Marketing Fase 0 (ARCHITECTURE §13.4/§13.5; API_CONTRACT §MKT.D/E).
 * Compone `SalesAnalyticsModule` para las cifras de dinero (⛔ no lo modifica). Exporta
 * `MarketingQuoteCounterService` para que `buylist` enganche el conteo anónimo d4 SIN acoplarse al
 * resto del panel. Prisma es @Global ⇒ sin ciclo con buylist.
 */
import { Module } from '@nestjs/common';
import { SalesAnalyticsModule } from '../sales-analytics/sales-analytics.module';
// §GSHOP.A: el universo de la revisión de indexación sale del mismo sitemap (`CatalogService`/`SealedCatalogService`).
import { CatalogModule } from '../catalog/catalog.module';
import { DemandCoreModule } from '../demand/demand-core.module';
import { IndexInspectionService } from './index-inspection.service';
import { MarketingController } from './marketing.controller';
import { MarketingAnnotationsController } from './marketing-annotations.controller';
import { MarketingAnalyticsService } from './marketing-analytics.service';
import { MarketingAnnotationsService } from './marketing-annotations.service';
import { MarketingTokenService } from './marketing-token.service';
import { MarketingTokenAdminService } from './marketing-token-admin.service';
import { MarketingTokensController } from './marketing-tokens.controller';
import { MarketingAccessLogService } from './marketing-access-log.service';
import { MarketingPaidOrdersService } from './marketing-paid-orders.service';
import { MarketingQuoteCounterService } from './marketing-quote-counter.service';
import { MarketingSearchMissController } from './marketing-search-miss.controller';
import { MarketingSearchMissService } from './marketing-search-miss.service';
import { MarketingSearchVocabulary } from './marketing-search-vocabulary';
import { MarketingWeeklyDigestService } from './marketing-weekly-digest.service';
import { MarketingDashboardController } from './marketing-dashboard.controller';
import { MarketingDashboardService } from './marketing-dashboard.service';
import { MarketingExportService } from './export/marketing-export.service';
// v1.102⟨mkt-fase2⟩ (§MKT.H.9): lectura de GA4 Data API / Search Console (fail-closed sin credenciales).
import { GOOGLE_READ_PORT, MarketingExternalSources, googleAuthReadPort } from './marketing-external-sources';

@Module({
  imports: [SalesAnalyticsModule, CatalogModule, DemandCoreModule],
  controllers: [MarketingController, MarketingAnnotationsController, MarketingTokensController, MarketingSearchMissController, MarketingDashboardController],
  providers: [
    MarketingAnalyticsService,
    MarketingAnnotationsService,
    MarketingTokenService,
    MarketingTokenAdminService,
    MarketingAccessLogService,
    MarketingPaidOrdersService,
    MarketingQuoteCounterService,
    MarketingSearchMissService,
    MarketingSearchVocabulary,
    MarketingWeeklyDigestService,
    MarketingExportService,
    MarketingDashboardService,
    MarketingExternalSources,
    IndexInspectionService,
    { provide: GOOGLE_READ_PORT, useValue: googleAuthReadPort },
  ],
  // `MarketingQuoteCounterService` lo usa el controller de buylist (d4); `MarketingAccessLogService` lo usa el
  // planificador (retención de 12 meses, §13.4.4); el resto es interno.
  // `MarketingTokenService`: lo reutiliza `LecturaModule` (§LECTURA) con otro alcance, sin duplicar la puerta.
  exports: [MarketingExportService, MarketingExternalSources, MarketingTokenService, MarketingAnalyticsService, MarketingQuoteCounterService, MarketingAccessLogService, MarketingSearchMissService, MarketingWeeklyDigestService, IndexInspectionService],
})
export class MarketingModule {}
