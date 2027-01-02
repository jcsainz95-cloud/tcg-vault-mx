import { Module } from '@nestjs/common';
import { AdminService } from './admin.service';
import { AdminReportsDashboardController } from './reports-dashboard/dashboard.controller';
import { DashboardExportService } from './reports-dashboard/dashboard-export.service';
import { FinanceDashboardService } from './reports-dashboard/finance-dashboard.service';
import { InventoryDashboardService } from './reports-dashboard/inventory-dashboard.service';
import { OperationsDashboardService } from './reports-dashboard/operations-dashboard.service';
import { PurchasesDashboardService } from './reports-dashboard/purchases-dashboard.service';
import { DemandModule } from '../demand/demand.module';
import { AdminReportsFinanceController } from './reports-finance.controller';
import { ReportsFinanceService } from './reports-finance.service';
import { AdminReportsAController } from './reports-a/reports-a.controller';
import { FixedCostsController } from './reports-a/fixed-costs.controller';
import { FixedCostsService } from './reports-a/fixed-costs.service';
import { HeadlineService } from './reports-a/headline.service';
import { ReportSettingsService } from './reports-a/report-settings.service';
import { ReportsAService } from './reports-a/reports-a.service';
import { MarketingModule } from '../marketing/marketing.module';
import {
  AdminDashboardController,
  AdminFinanceController,
  AdminReportsController,
  AdminUsersController,
} from './admin.controller';
import { PricingModule } from '../pricing/pricing.module';
import { UploadsModule } from '../uploads/uploads.module';
import { AuthModule } from '../auth/auth.module';
import { ShipmentsModule } from '../shipments/shipments.module';
import { UsersModule } from '../users/users.module';
import { SpendAlertsModule } from '../spend-alerts/spend-alerts.module';
import { ShippingProviderModule } from '../shipping-provider/shipping-provider.module';
import { AdminCustomerFileController } from './customer-file.controller';
import { CustomerNotesService } from './customer-notes.service';
import { CustomerOverviewService } from './customer-overview.service';
import { AdminShippingController } from './admin-shipping.controller';
import { ShippingConfigService } from './shipping-config.service';
import { DashboardShippingService } from './dashboard-shipping.service';
import { SalesAnalyticsModule } from '../sales-analytics/sales-analytics.module';
// v1.113⟨portada⟩ (§DYN.2.5): `dataHealth.featuredRotation` lee `FeaturedService`.
import { CatalogModule } from '../catalog/catalog.module';
import { StoreCreditModule } from '../store-credit/store-credit.module';

@Module({
  // UploadsModule provee UploadsService para purgar la imagen de INE al borrar un usuario (M6).
  // AuthModule (v1.80, C7): provee `PasswordAttemptsService` — el reset por admin levanta el candado.
  // v1.80 (§M4-SHIP.11): `ShipmentsModule` para `workQueue.toPrepare` (el mismo cuerpo que el `summary` de la cola).
  // v1.80.7 (punto 19): `UsersModule` para `UsersService.eraseClabe` (`C-CLABE-1`).
  // 🔒 D2g (§19.30.2 (3)): `SpendAlertsModule` para AG-22 (actos de un no dueño sobre cuentas de personal).
  // 💰 D2f (§19.13, §19.29.9): M10 «Envíos» (`AdminShippingController`: empaques, catálogos, saldo) con el puerto del
  // proveedor (`ShippingProviderModule`, solo `import`); `SpendAlertsModule` da además la lectura de saldo cacheada del tablero.
  // 💰 §AN (API_CONTRACT §15): `SalesAnalyticsModule` para las rutas `admin/reports/sales*`.
  imports: [PricingModule, UploadsModule, AuthModule, ShipmentsModule, UsersModule, SpendAlertsModule, ShippingProviderModule, SalesAnalyticsModule, CatalogModule, MarketingModule, StoreCreditModule, DemandModule],
  providers: [AdminService, ReportsFinanceService, FixedCostsService, ReportSettingsService, ReportsAService, HeadlineService, FinanceDashboardService, PurchasesDashboardService, InventoryDashboardService, OperationsDashboardService, DashboardExportService, ShippingConfigService, DashboardShippingService, CustomerNotesService, CustomerOverviewService],
  // §LECTURA: `LecturaModule` llama a los MISMOS servicios del panel (paridad por construcción).
  exports: [AdminService, FixedCostsService],
  controllers: [
    AdminReportsFinanceController,
    AdminReportsAController,
    AdminReportsDashboardController,
    FixedCostsController,
    AdminUsersController,
    AdminCustomerFileController,
    AdminFinanceController,
    AdminReportsController,
    AdminDashboardController,
    AdminShippingController,
  ],
})
export class AdminModule {}
