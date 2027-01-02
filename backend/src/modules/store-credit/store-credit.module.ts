import { Module } from '@nestjs/common';
import { AdminStoreCreditController, AdminUserStoreCreditController, MyStoreCreditController } from './store-credit.controller';
import { StoreCreditService } from './store-credit.service';

/** §CREDITO-TIENDA. `SettingsModule` y `AuditModule` son `@Global`. Quien mueva saldo importa este módulo. */
@Module({
  providers: [StoreCreditService],
  controllers: [MyStoreCreditController, AdminUserStoreCreditController, AdminStoreCreditController],
  exports: [StoreCreditService],
})
export class StoreCreditModule {}
