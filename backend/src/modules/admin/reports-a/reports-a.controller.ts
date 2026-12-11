/**
 * reports-a.controller.ts — §REPORTES-A (API_CONTRACT_REPORTES_A): titular, ajustes y los cuatro datos nuevos bajo `/admin/reports/*`.
 * Clase = staff (el `customer` queda fuera con 403 sin fila). Dinero (`profit`, `buylist/series`, PUT de ajustes) = solo `super_admin`
 * con el 403 del operador AUDITADO (`user.admin_action_denied`); `headline`, `settings`, `inventory/aging` y `operations/flow` son staff
 * y el SERVIDOR recorta a conteos para el operador. Lectura, sin caché.
 */
import { Body, Controller, Get, Header, Put, Query } from '@nestjs/common';
import { UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { parseEnumFilter } from '../../../common/enum-filter';
import { PERIOD_KIND_VALUES } from '../../sales-analytics/sales-period';
import { AuditedSuperAdmin, AuditedSuperAdminGuard } from '../audited-super-admin.guard';
import { HEADLINE_AREAS, HeadlineService } from './headline.service';
import { ReportSettingsService } from './report-settings.service';
import { ReportsAService } from './reports-a.service';

export const BUYLIST_SERIES_GROUP_BY_VALUES = ['day', 'week'] as const;

type User = { id: string; role: Role };

@Controller('admin/reports')
@Roles(Role.vault_operator, Role.super_admin)
export class AdminReportsAController {
  constructor(
    private readonly headline: HeadlineService,
    private readonly settings: ReportSettingsService,
    private readonly reports: ReportsAService,
  ) {}

  /** `area` ausente ⇒ `junta`. Marketing usa la semana cerrada del panel (`week|weekStart|month`, como `GET /admin/marketing/panel`). */
  @Get('headline')
  @Header('Cache-Control', 'no-store')
  getHeadline(
    @CurrentUser() user: User,
    @Query('area') area?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('kind') kind?: string,
    @Query('week') week?: string,
    @Query('weekStart') weekStart?: string,
    @Query('month') month?: string,
  ) {
    return this.headline.headline(user, {
      area: parseEnumFilter('area', area, HEADLINE_AREAS) ?? 'junta',
      from,
      to,
      kind: parseEnumFilter('kind', kind, PERIOD_KIND_VALUES),
      week,
      weekStart,
      month,
    });
  }

  @Get('settings')
  @Header('Cache-Control', 'no-store')
  getSettings(@CurrentUser() user: User) {
    return this.settings.get(user.role);
  }

  @Put('settings')
  @AuditedSuperAdmin('finance_report')
  @UseGuards(AuditedSuperAdminGuard)
  @Header('Cache-Control', 'no-store')
  putSettings(@CurrentUser() user: User, @Body() body: unknown) {
    return this.settings.put(user, body);
  }

  @Get('buylist/profit')
  @AuditedSuperAdmin('finance_report')
  @UseGuards(AuditedSuperAdminGuard)
  @Header('Cache-Control', 'no-store')
  buylistProfit(@Query('from') from?: string, @Query('to') to?: string, @Query('kind') kind?: string) {
    return this.reports.profit({ from, to, kind: parseEnumFilter('kind', kind, PERIOD_KIND_VALUES) });
  }

  @Get('buylist/series')
  @AuditedSuperAdmin('finance_report')
  @UseGuards(AuditedSuperAdminGuard)
  @Header('Cache-Control', 'no-store')
  buylistSeries(@Query('from') from?: string, @Query('to') to?: string, @Query('groupBy') groupBy?: string) {
    return this.reports.buylistSeries({ from, to, groupBy: parseEnumFilter('groupBy', groupBy, BUYLIST_SERIES_GROUP_BY_VALUES) });
  }

  @Get('inventory/aging')
  @Header('Cache-Control', 'no-store')
  inventoryAging(@CurrentUser() user: User) {
    return this.reports.aging(user.role);
  }

  @Get('operations/flow')
  @Header('Cache-Control', 'no-store')
  operationsFlow(@Query('from') from?: string, @Query('to') to?: string, @Query('fulfillment') fulfillment?: string) {
    return this.reports.operationsFlow({ from, to, fulfillment });
  }
}
