import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BuylistModule } from '../buylist/buylist.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PricingModule } from '../pricing/pricing.module';
import { PhotoConfigService } from './photo-config.service';
import { PhotoCounterService } from './photo-counter.service';
import { PHOTO_ERROR_STORE, S3PhotoErrorStore } from './photo-error-store';
import { PhotoMatchService } from './photo-match.service';
import { PhotoController } from './photo.controller';
import { PhotoService } from './photo.service';
import { HttpPsaClient, PSA_CLIENT } from './psa.client';
import { AnthropicVisionProvider, VISION_PROVIDER } from './vision.provider';

/**
 * PhotoModule — §FOTO (alta y cotizador desde el celular con foto). Dinero ⇒ gates qa + seguridad-lead.
 * Proveedor de visión, cliente PSA y almacén de errores van por token para que las pruebas los SIMULEN (jamás se llama a la API real en CI).
 */
@Module({
  imports: [InventoryModule, BuylistModule, PricingModule],
  controllers: [PhotoController],
  providers: [
    PhotoService,
    PhotoConfigService,
    PhotoCounterService,
    PhotoMatchService,
    { provide: VISION_PROVIDER, useFactory: () => new AnthropicVisionProvider() },
    { provide: PSA_CLIENT, useFactory: () => new HttpPsaClient() },
    { provide: PHOTO_ERROR_STORE, useFactory: (c: ConfigService) => new S3PhotoErrorStore(c), inject: [ConfigService] },
  ],
})
export class PhotoModule {}
