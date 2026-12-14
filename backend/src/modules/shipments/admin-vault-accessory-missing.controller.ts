import { Controller, Get, Header, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { ShipmentsService } from './shipments.service';

/**
 * 💰 §BOVEDA-WA-ACC 2.6d (BWA-36) — panel de faltantes de accesorios de retiros de bóveda, en CUALQUIER estado del retiro.
 * Lo VE el staff (`vault_operator`, `super_admin`); el botón de reembolso (`refund-missing`) sigue siendo `@MoneyOut` de `super_admin`.
 */
@Controller('admin/vault-accessory-missing')
@Roles(Role.vault_operator, Role.super_admin)
export class AdminVaultAccessoryMissingController {
  constructor(private readonly shipments: ShipmentsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query('state') state?: string, @Query('page') page = '1', @Query('pageSize') pageSize = '20') {
    return this.shipments.adminVaultAccessoryMissing(state, Math.max(1, parseInt(page, 10) || 1), Math.min(100, Math.max(1, parseInt(pageSize, 10) || 20)));
  }
}
