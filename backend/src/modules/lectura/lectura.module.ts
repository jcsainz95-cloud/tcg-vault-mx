/**
 * LecturaModule — 🔒 §LECTURA (API_CONTRACT_LECTURA): API de solo lectura para el asistente del dueño. Compone los servicios del
 * panel (`SalesAnalyticsModule`, `AdminModule`) y la puerta de tokens de marketing (`MarketingModule`) sin duplicarlos. ⛔ No toca
 * `orders`/`payments`. `AdminModule` no importa este módulo ⇒ sin ciclo.
 */
import { Module } from '@nestjs/common';
import { SalesAnalyticsModule } from '../sales-analytics/sales-analytics.module';
import { AdminModule } from '../admin/admin.module';
import { MarketingModule } from '../marketing/marketing.module';
import { LecturaController } from './lectura.controller';
import { LecturaMcpController } from './lectura-mcp.controller';
import { LecturaAdminController } from './lectura-admin.controller';
import { LecturaService } from './lectura.service';
import { LecturaInventarioService } from './lectura-inventario.service';
import { LecturaVentasDetalleService } from './lectura-ventas-detalle.service';
import { FirstPageTurn } from './first-page-turn';
import { PricingModule } from '../pricing/pricing.module';
import { DemandModule } from '../demand/demand.module';
import { LecturaDemandaService } from './lectura-demanda.service';
import { LecturaComprasService } from './lectura-compras.service';
import { LecturaAlertasService } from './lectura-alertas.service';
import { SettingsModule } from '../settings/settings.module';
import { LecturaTokenAdminService } from './lectura-token-admin.service';
import { FinanceReaderTokenGuard } from './finance-reader-token.guard';

@Module({
  imports: [SalesAnalyticsModule, AdminModule, MarketingModule, PricingModule, SettingsModule, DemandModule],
  controllers: [LecturaController, LecturaMcpController, LecturaAdminController],
  providers: [LecturaService, FirstPageTurn, LecturaInventarioService, LecturaVentasDetalleService, LecturaDemandaService, LecturaComprasService, LecturaAlertasService, LecturaTokenAdminService, FinanceReaderTokenGuard],
})
export class LecturaModule {}
