import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { validateEnv } from './config/env.validation';
import { PrismaModule } from './prisma/prisma.module';
import { CryptoModule } from './common/crypto/crypto.module';
import { AuditModule } from './modules/audit/audit.module';
import { SupplyModule } from './modules/supply/supply.module';
import { SettingsModule } from './modules/settings/settings.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { StoreCreditModule } from './modules/store-credit/store-credit.module';
import { PricingModule } from './modules/pricing/pricing.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { InventoryModule } from './modules/inventory/inventory.module';
// v1.51 (M-46, §4.39f): módulo @Global que provee SOLO `INVENTORY_POSITION_PORT` (solo lectura, en
// lote). Existe para que `buylist` lea la posición de inventario SIN importar `InventoryModule`:
// los dos viven en streams distintos y tienen que poder mergear por separado.
import { InventoryPositionModule } from './modules/inventory/inventory-position.module';
// v1.51.18 (BL-25, §4.39m.5): puerto de DISPARO de publicación. @Global, exporta SOLO el token.
import { InventoryPublishModule } from './modules/inventory/inventory-publish.module';
import { OrdersModule } from './modules/orders/orders.module';
import { VaultModule } from './modules/vault/vault.module';
import { PhotoModule } from './modules/photo/photo.module';
import { ShipmentsModule } from './modules/shipments/shipments.module';
import { BuylistModule } from './modules/buylist/buylist.module';
import { DisputesModule } from './modules/disputes/disputes.module';
import { UploadsModule } from './modules/uploads/uploads.module';
import { AdminModule } from './modules/admin/admin.module';
import { HealthModule } from './modules/health/health.module';
import { DecksMetaModule } from './modules/decks-meta/decks-meta.module';
import { AccessoriesModule } from './modules/accessories/accessories.module';
import { JobsModule } from './jobs/jobs.module';
// rev v1.87⟨wishlist⟩ (API_CONTRACT §WSH): lista de deseos, aviso «ya la tenemos» y lista de compra del dueño.
import { WishlistModule } from './modules/wishlist/wishlist.module';
// rev v1.96⟨mkt-tienda⟩ (API_CONTRACT §MKT.D/E): Panel de Marketing Fase 0 (agregados, exports, token lector).
import { MarketingModule } from './modules/marketing/marketing.module';
import { LecturaModule } from './modules/lectura/lectura.module';
import { DemandModule } from './modules/demand/demand.module';
import { BountySuggestionsModule } from './modules/pricing/bounty-suggestions.module';
// v1.93⟨cardshow⟩ (API_CONTRACT §CARDSHOW): landing del Card Show — captura pública, doble opt-in y anti-abuso.
import { CardShowModule } from './modules/card-show/card-show.module';
// v1.102⟨mkt-fase2⟩ (API_CONTRACT §MKT.H): medición con consentimiento (GA4 MP / Meta CAPI), construida APAGADA.
import { MeasurementModule } from './modules/measurement/measurement.module';
import { APP_THROTTLERS } from './common/throttle/signup-throttle';
import { AppThrottlerGuard } from './common/guards/app-throttler.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PasswordChangeRequiredGuard } from './common/guards/password-change-required.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { PermissionGuard } from './common/guards/permission.guard';
import { EmailVerifiedGuard } from './common/guards/email-verified.guard';
import { PhoneRequiredGuard } from './common/guards/phone-required.guard';
import { NameRequiredGuard } from './common/guards/name-required.guard';
import { MoneyOutGuard } from './common/guards/money-out.guard';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    // SEC-C1: rate-limiting global (defensa contra fuerza bruta / DoS de app).
    // Límite general holgado; los endpoints de auth sensibles lo endurecen con @Throttle.
    // Storage in-memory (por instancia). En despliegue multi-instancia devops debe
    // añadir storage compartido (Redis) y `trust proxy` en el borde (ver DEVOPS_NOTES).
    // v1.117 (§CTA.4): + `signup` (5/min compartido register|email-only) y `signup-day` (30/24 h, email-only), que se
    // saltan en toda ruta sin `@SignupThrottle(...)`. `default` sigue en 300/min. Fuente única: `signup-throttle.ts`.
    ThrottlerModule.forRoot(APP_THROTTLERS),
    PrismaModule,
    CryptoModule,
    AuditModule,
    SupplyModule,
    SettingsModule,
    PaymentsModule,
    AuthModule,
    UsersModule,
    StoreCreditModule,
    PricingModule,
    CatalogModule,
    InventoryModule,
    InventoryPositionModule,
    InventoryPublishModule,
    OrdersModule,
    VaultModule,
    PhotoModule,
    ShipmentsModule,
    BuylistModule,
    DisputesModule,
    UploadsModule,
    AdminModule,
    HealthModule,
    DecksMetaModule,
    AccessoriesModule,
    JobsModule,
    WishlistModule,
    MarketingModule,
    LecturaModule,
    DemandModule,
    BountySuggestionsModule,
    CardShowModule,
    MeasurementModule,
  ],
  providers: [
    // Orden: rate-limit → autenticación → contraseña temporal → rol → correo verificado → dinero
    // saliente. (APP_GUARD respeta el orden.) El throttling corre antes que la autenticación para
    // frenar fuerza bruta en /auth/login. EmailVerifiedGuard (v1.5) corre tras JwtAuthGuard/RolesGuard,
    // usando `req.user.emailVerified` para gatear las acciones sensibles marcadas.
    // AppThrottlerGuard = ThrottlerGuard + skip SOLO bajo NODE_ENV=test (ver config/test-env.ts).
    // Los límites (global 300/min y los @Throttle por handler) NO cambian en entornos reales.
    // v1.67 (contrato §1 «Contraseña temporal obligatoria», ARCHITECTURE §4.47.2):
    // PasswordChangeRequiredGuard va INMEDIATAMENTE después de JwtAuthGuard y antes de RolesGuard:
    // lee `req.user.mustChangePassword` (mismo select del Jwt, cero consultas extra) y responde
    // 403 PASSWORD_CHANGE_REQUIRED en toda ruta autenticada, de cualquier rol, salvo la allowlist
    // (`@AllowPasswordChangeRequired()`). Las @Public() no tienen `req.user` ⇒ pasan.
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PasswordChangeRequiredGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    // v1.96⟨mkt-tienda⟩ (§13.4.1): permiso fino `@RequirePermission`, tras RolesGuard. Sin la
    // metadata, pasa (no opina). El panel de marketing lo usa en vez de @Roles para delegación futura.
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_GUARD, useClass: EmailVerifiedGuard },
    // §CELULAR: tras EmailVerifiedGuard; 422 PHONE_REQUIRED en las rutas de dinero marcadas con @RequirePhone().
    { provide: APP_GUARD, useClass: PhoneRequiredGuard },
    // §NOMBRE-APELLIDO: 422 NAME_REQUIRED en las mismas rutas de dinero que @RequirePhone(), con @RequireName().
    { provide: APP_GUARD, useClass: NameRequiredGuard },
    { provide: APP_GUARD, useClass: MoneyOutGuard },
  ],
})
export class AppModule {}
