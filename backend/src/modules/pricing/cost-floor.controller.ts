import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { BusinessException } from '../../common/business.exception';
import { CostFloorAdminService } from './cost-floor-admin.service';

/** `POST /admin/cost-floor/skus/:skuKey/release` (§PISO-COSTO §4). `priceCents` en centavos enteros; el rango lo valida el servicio (422 con código propio). */
export class CostFloorReleaseDto {
  @IsInt() priceCents!: number;
  @IsOptional() @IsBoolean() confirmLoss?: boolean;
  @IsString() @IsNotEmpty() @MaxLength(100) idempotencyKey!: string;
}

const MAX_PAGE = 100_000;

/**
 * §PISO-COSTO F3 — el freno por costo. SOLO `super_admin` (el dueño). El `@Roles` de clase gana a cualquier otro: un admin de tienda, 403.
 */
@Controller('admin/cost-floor')
@Roles(Role.super_admin)
export class CostFloorController {
  constructor(private readonly admin: CostFloorAdminService) {}

  @Get('skus')
  list(@Query('status') status?: string, @Query('page') page?: string) {
    const st = status === undefined || status === '' ? 'all' : status;
    if (st !== 'blocked' && st !== 'released' && st !== 'all') {
      throw BusinessException.validation('VALIDATION_ERROR', 'status must be blocked|released|all', { field: 'status' });
    }
    return this.admin.list(st, parsePage(page));
  }

  @Get('skus/:skuKey/simulate')
  simulate(@Param('skuKey') skuKey: string, @Query('priceCents') priceCents?: string) {
    return this.admin.simulate(skuKey, priceCents === undefined || priceCents === '' ? NaN : Number(priceCents));
  }

  @Post('skus/:skuKey/release')
  @HttpCode(200)
  release(@Param('skuKey') skuKey: string, @Body() dto: CostFloorReleaseDto, @CurrentUser() user: { id: string; role: Role }) {
    return this.admin.release(skuKey, dto, user);
  }

  @Post('skus/:skuKey/revoke')
  @HttpCode(200)
  revoke(@Param('skuKey') skuKey: string, @CurrentUser() user: { id: string; role: Role }) {
    return this.admin.revoke(skuKey, user);
  }
}

function parsePage(page: string | undefined): number {
  if (page === undefined || page === '') return 1;
  const n = Number(page);
  if (!Number.isInteger(n) || n < 1 || n > MAX_PAGE) throw BusinessException.validation('VALIDATION_ERROR', 'page must be an integer in [1, 100000]', { field: 'page' });
  return n;
}
