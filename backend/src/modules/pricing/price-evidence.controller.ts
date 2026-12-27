import { Controller, Get } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { BusinessException } from '../../common/business.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { OWNER_SELECT, isOwnerAccount } from '../spend-alerts/owner';
import { PriceEvidenceHealthDto, PriceEvidenceService, PriceEvidenceStatusDto } from './price-evidence.service';

/**
 * §PRECIO-EVIDENCIA PE-15 — `GET /admin/pricing/evidence/status` y §EVIDENCIA-L5 `GET /admin/pricing/evidence/health`. SOLO la cuenta del DUEÑO (`isOwnerAccount` leído de la BASE, ⛔ nunca del JWT):
 * cualquier otra cuenta, incluida otra `super_admin`, recibe 403. Enteros y fechas ISO; sin datos personales. El interruptor se cambia por el
 * `PUT /admin/settings` de siempre (claves `priceEvidenceMode` y `thinMarketSellPolicy`, solo dueño).
 */
@Controller('admin/pricing/evidence')
@Roles(Role.super_admin)
export class PriceEvidenceController {
  constructor(
    private readonly evidence: PriceEvidenceService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('status')
  async status(@CurrentUser('id') userId: string): Promise<PriceEvidenceStatusDto> {
    const actor = await this.prisma.user.findUnique({ where: { id: userId }, select: OWNER_SELECT });
    if (!isOwnerAccount(actor)) throw BusinessException.forbidden('FORBIDDEN', 'Only the owner can read the price evidence status');
    return this.evidence.status();
  }

  @Get('health')
  async health(@CurrentUser('id') userId: string): Promise<PriceEvidenceHealthDto> {
    const actor = await this.prisma.user.findUnique({ where: { id: userId }, select: OWNER_SELECT });
    if (!isOwnerAccount(actor)) throw BusinessException.forbidden('FORBIDDEN', 'Only the owner can read the price evidence health');
    return this.evidence.readHealth();
  }
}
