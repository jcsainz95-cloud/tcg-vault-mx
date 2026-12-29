import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { CryptoModule } from '../../common/crypto/crypto.module';
import { AuditModule } from '../audit/audit.module';
import { CardShowController } from './card-show.controller';
import { CardShowRegistroController } from './card-show-registro.controller';
import { CardShowMostradorController } from './card-show-mostrador.controller';
import { CardShowMostradorService } from './card-show-mostrador.service';
import { CardShowMostradorGuard } from './card-show-mostrador.guard';
import { CardShowAdminController } from './card-show-admin.controller';
import { CardShowService } from './card-show.service';
import { CardShowTokensService } from './card-show-tokens.service';
import { CardShowThrottleService } from './card-show-throttle.service';
import { CardShowBudgetService } from './card-show-budget.service';
import { CardShowMailboxCapsService } from './card-show-mailbox-caps.service';
import { CardShowMailService, DnsMxResolver, MX_RESOLVER } from './card-show-mail.service';
import { CardShowWebhookService } from './card-show-webhook.service';
import { cardShowCounterStoreProvider } from './card-show-counter.store';
import { CardShowTournamentCountService } from './card-show-tournament-count.service';
import { CardShowEventosController } from './eventos/card-show-eventos.controller';
import { CardShowEventsService } from './eventos/card-show-events.service';
import { CardShowContactsService } from './eventos/card-show-contacts.service';
import { CardShowContactsSyncService } from './eventos/card-show-contacts-sync.service';
import { CardShowPublicController } from './card-show-public.controller';
import { CardShowPageCache } from './eventos/card-show-page.cache';
import { CardShowPageService } from './eventos/card-show-page.service';
import { CardShowBoletosService } from './eventos/card-show-boletos.service';
import { CardShowNoticesService } from './eventos/card-show-notices.service';
import { CardShowOrdersService } from './eventos/card-show-orders.service';
import { CardShowPaymentsService } from './eventos/card-show-payments.service';
import { CardShowSignupService } from './eventos/card-show-signup.service';
import { CardShowNoticeTokenService } from './eventos/card-show-notice-token.service';
import { CardShowStripePortModule } from './card-show-stripe.port';
import { CardShowSettlementService } from './eventos/card-show-settlement.service';
import { CardShowStripeEventsService } from './eventos/card-show-stripe-events.service';
import { CardShowOrderJobsService } from './eventos/card-show-order-jobs.service';
import { CardShowMailQueueService } from './eventos/card-show-mail-queue.service';
import { CardShowTicketsService } from './eventos/card-show-tickets.service';
import { CardShowGateService } from './eventos/card-show-gate.service';
import { CardShowBackupListService } from './eventos/card-show-backup-list.service';
import { CardShowCashMailService } from './eventos/card-show-cash-mail.service';
import { CardShowDoorService } from './eventos/card-show-door.service';
import { CardShowSalesService } from './eventos/card-show-sales.service';

/**
 * card-show.module.ts — v1.93⟨cardshow⟩ (API_CONTRACT §CARDSHOW). Landing del Card Show: captura
 * pública, doble opt-in y anti-abuso SIN captcha. Reusa `MAIL_PORT` (Global en MailModule),
 * `PiiCryptoService` (CryptoModule), `AuditService` (AuditModule), Redis y `@Public`.
 */
@Module({
  imports: [PrismaModule, CryptoModule, AuditModule, CardShowStripePortModule],
  controllers: [CardShowController, CardShowAdminController, CardShowMostradorController, CardShowRegistroController, CardShowEventosController, CardShowPublicController],
  providers: [
    CardShowService,
    CardShowMostradorService,
    CardShowMostradorGuard,
    CardShowTokensService,
    CardShowThrottleService,
    CardShowBudgetService,
    CardShowMailboxCapsService,
    CardShowMailService,
    CardShowWebhookService,
    CardShowTournamentCountService,
    CardShowEventsService,
    CardShowContactsService,
    CardShowContactsSyncService,
    CardShowPageCache,
    CardShowPageService,
    CardShowBoletosService,
    CardShowOrdersService,
    CardShowPaymentsService,
    CardShowSettlementService,
    CardShowStripeEventsService,
    CardShowOrderJobsService,
    CardShowMailQueueService,
    CardShowTicketsService,
    CardShowGateService,
    CardShowBackupListService,
    CardShowDoorService,
    CardShowCashMailService,
    CardShowSalesService,
    CardShowNoticesService,
    CardShowSignupService,
    CardShowNoticeTokenService,
    cardShowCounterStoreProvider,
    { provide: MX_RESOLVER, useClass: DnsMxResolver },
  ],
  exports: [CardShowContactsSyncService, CardShowNoticesService, CardShowOrderJobsService], // el scheduler programa sus trabajos de reloj
})
export class CardShowModule {}
