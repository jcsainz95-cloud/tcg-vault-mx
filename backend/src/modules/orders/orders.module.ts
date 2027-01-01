import { ShippingQuoteModule } from '../shipping-quote/shipping-quote.module';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { OrdersService } from './orders.service';
import { OrdersController } from './orders.controller';
import { AdminOrdersController } from './admin-orders.controller';
import { GuestCheckoutService } from './guest-checkout.service';
import { GuestOrdersController } from './guest-orders.controller';
import { SupportContactController } from './support-contact.controller';
import { OrderClaimService } from './order-claim.service';
import { OrderRefundService } from './order-refund.service';
import { OrderMirrorService } from './order-mirror.service';
import { GuestOrderTokensModule } from './guest-order-tokens.module';
import { RejectAuthenticatedGuard } from './guards/reject-authenticated.guard';
import { PricingModule } from '../pricing/pricing.module';
import { CatalogModule } from '../catalog/catalog.module';
import { GeoModule } from '../shipping-provider/geo/geo.module';
import { DecksMetaModule } from '../decks-meta/decks-meta.module';
import { DiscountsModule } from '../discounts/discounts.module';
import { StoreCreditModule } from '../store-credit/store-credit.module';
import { UsersModule } from '../users/users.module';
import { OrderRetryTokenService } from './order-retry-token.service';
import { OrderRetryService } from './order-retry.service';
import { OrderRetryController } from './order-retry.controller';
import { OrderRecoveryMailJob } from './order-recovery-mail.job';

@Module({
  // JwtModule.register({}) (sin secreto por defecto): lo usa RejectAuthenticatedGuard para
  // DETECTAR una sesión válida en los endpoints públicos de invitado; el secreto se pasa
  // explícitamente en cada verify (mismo patrón que JwtAuthGuard). No autentica a nadie.
  // ⭐ v1.81 (M-64): `GeoModule` — la colonia del invitado contra la lista del CP (§M4-SHIP.19.5).
  // 💰 v1.86⟨accesorios⟩ (§AC.19.4): `DecksMetaModule` exporta el validador de `deckPulls` que llama el checkout de invitado.
  // 💰 v1.110⟨descuentos⟩ (§DSC): `DiscountsModule` — validez, límite de intentos y uso del código en quote y sesión.
  // ⭐ v1.116 (§4-G.9c): `UsersModule` — el reclamo pasa la dirección a la libreta por `UsersService.createAddressFromClaim`.
  imports: [PricingModule, CatalogModule, GuestOrderTokensModule, JwtModule.register({}), GeoModule, DecksMetaModule, DiscountsModule, UsersModule, ShippingQuoteModule, StoreCreditModule],
  providers: [OrdersService, GuestCheckoutService, OrderClaimService, OrderRefundService, OrderMirrorService, RejectAuthenticatedGuard, OrderRetryTokenService, OrderRetryService, OrderRecoveryMailJob],
  // v1.82 PNL-1: `GET /support/contact` (público, un resolutor del buzón — `mail/support-contact.ts`).
  controllers: [OrdersController, AdminOrdersController, GuestOrdersController, SupportContactController, OrderRetryController],
  exports: [OrdersService, GuestCheckoutService, OrderRecoveryMailJob],
})
export class OrdersModule {}
