/**
 * §BOUNTY-SUGERENCIAS (API_CONTRACT_BOUNTY_SUGERENCIAS) — módulo aparte de `PricingModule` porque junta precios con «Demanda sin
 * stock» (`DemandModule`, que no puede ser importado por `PricingModule`). Nadie lo importa salvo `AppModule`: sin ciclo.
 */
import { Module } from '@nestjs/common';
import { DemandModule } from '../demand/demand.module';
import { PricingModule } from './pricing.module';
import { BountySuggestionsController } from './bounty-suggestions.controller';
import { BountySuggestionsService } from './bounty-suggestions.service';

@Module({
  imports: [PricingModule, DemandModule],
  providers: [BountySuggestionsService],
  controllers: [BountySuggestionsController],
})
export class BountySuggestionsModule {}
