import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { MoneyOut } from '../../common/decorators/money-out.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { NotSupplierTargetGuard } from '../../common/guards/not-supplier-target.guard';
import { AdjustStoreCreditDto } from './store-credit.dto';
import { StoreCreditService } from './store-credit.service';

/** `page` ≥ 1 (con techo para no desbordar el `skip`); `pageSize` default 20 acotado a [1, 100] (§M6). */
function paging(page: string | undefined, pageSize: string | undefined): [number, number] {
  return [
    Math.min(1_000_000, Math.max(1, parseInt(page ?? '1', 10) || 1)),
    Math.min(100, Math.max(1, parseInt(pageSize ?? '20', 10) || 20)),
  ];
}

@Controller('users/me/store-credit')
@Roles(Role.customer, Role.vault_operator, Role.super_admin)
export class MyStoreCreditController {
  constructor(private readonly credit: StoreCreditService) {}

  @Get()
  get(@CurrentUser('id') userId: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    return this.credit.myStatement(userId, ...paging(page, pageSize));
  }
}

/** §6 — el operador no ve saldos ni movimientos. */
@Controller('admin/users/:id/store-credit')
@Roles(Role.super_admin)
@UseGuards(NotSupplierTargetGuard)
export class AdminUserStoreCreditController {
  constructor(private readonly credit: StoreCreditService) {}

  @Get()
  get(@Param('id') id: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    return this.credit.adminStatement(id, ...paging(page, pageSize));
  }

  // «admin 💰»: el operador pasa el `RolesGuard` para que `MoneyOutGuard` lo rechace (403) Y quede auditado.
  @Post('adjust')
  @HttpCode(200)
  @Roles(Role.vault_operator, Role.super_admin)
  @MoneyOut()
  adjust(@Param('id') id: string, @Body() dto: AdjustStoreCreditDto, @CurrentUser() user: { id: string; role: Role }) {
    return this.credit.adminAdjust(id, dto, user);
  }
}

@Controller('admin/store-credit')
@Roles(Role.super_admin)
export class AdminStoreCreditController {
  constructor(private readonly credit: StoreCreditService) {}

  @Get('summary')
  summary() {
    return this.credit.summary();
  }
}
