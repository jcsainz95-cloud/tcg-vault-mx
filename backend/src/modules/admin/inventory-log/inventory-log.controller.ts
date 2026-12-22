/**
 * §BITACORA lote 1 (API_CONTRACT_BITACORA §2) — `GET /admin/reports/inventory-log.csv`. Solo `super_admin`;
 * 5 por minuto por usuario; sin caché. UNA descarga a la vez en el proceso (`429 EXPORT_BUSY` + `Retry-After`): el turno se toma
 * antes de leer y se suelta al cerrarse la respuesta o al fallar.
 */
import { Controller, Get, Header, Query, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import type { Response } from 'express';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { ActorThrottlerGuard } from '../actor-throttler.guard';
import { parseInventoryLogQuery } from './inventory-log.params';
import { EXPORT_BUSY_RETRY_AFTER_S, exportBusy, InventoryLogService } from './inventory-log.service';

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
    const query = { from, to, card, folio };
    parseInventoryLogQuery(query); // lo inválido es 400 aunque el turno esté tomado
    const release = this.log.acquireTurn();
    if (!release) {
      res.setHeader('Retry-After', String(EXPORT_BUSY_RETRY_AFTER_S));
      throw exportBusy();
    }
    try {
      const csv = await this.log.export(query, user);
      // Si el cliente ya cortó, `close` no volverá a sonar: se suelta aquí. ⛔ Nunca ANTES de terminar de armar el archivo.
      if (res.closed || res.destroyed) return release();
      res.once('finish', release);
      res.once('close', release);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${csv.filename}"`);
      res.send(csv.body);
    } catch (e) {
      release();
      throw e;
    }
  }
}
