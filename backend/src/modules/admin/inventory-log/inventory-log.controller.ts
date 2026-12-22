/**
 * §BITACORA lote 1 (API_CONTRACT_BITACORA §2) — `GET /admin/reports/inventory-log.csv`. Solo `super_admin`;
 * 5 por minuto por usuario; sin caché.
 */
import { Controller, Get, Header, Query, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import type { Response } from 'express';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { ActorThrottlerGuard } from '../actor-throttler.guard';
import { InventoryLogService } from './inventory-log.service';

@Controller('admin/reports')
@Roles(Role.super_admin)
export class InventoryLogController {
  constructor(private readonly log: InventoryLogService) {}

  @Get('inventory-log.csv')
  @UseGuards(ActorThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Header('Cache-Control', 'no-store')
  async download(
    @Res() res: Response,
    @CurrentUser() user: { id: string; role: Role },
    @Query('from') from?: unknown,
    @Query('to') to?: unknown,
    @Query('card') card?: unknown,
    @Query('folio') folio?: unknown,
  ) {
    const csv = await this.log.export({ from, to, card, folio }, user);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${csv.filename}"`);
    res.send(csv.body);
  }
}
