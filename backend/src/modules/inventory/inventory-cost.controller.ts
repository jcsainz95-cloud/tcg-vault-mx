import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { InventoryCostService } from './inventory-cost.service';
import { SetItemCostDto } from './dto/inventory-cost.dto';

/**
 * §PISO-COSTO F0b — «Piezas sin costo». SOLO `super_admin` (el dueño; mismo rol que el freno de F1): un admin de tienda recibe 403.
 * El `@Roles` de clase aquí gana a cualquier otro; esta clase NO hereda el `vault_operator+` de `InventoryController`.
 */
@Controller('admin')
@Roles(Role.super_admin)
export class InventoryCostController {
  constructor(private readonly cost: InventoryCostService) {}

  @Get('inventory/missing-cost')
  missingCost(@Query('page') page?: string) {
    return this.cost.listMissingCost(page === undefined ? 1 : Number(page));
  }

  @Patch('inventory/:itemId/cost')
  setCost(
    @Param('itemId') itemId: string,
    @Body() dto: SetItemCostDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    return this.cost.setCost(itemId, dto, user);
  }
}
