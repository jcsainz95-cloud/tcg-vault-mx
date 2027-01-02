/**
 * marketing-dashboard.controller.ts — §REPORTES-TABLERO-2 §4. SOLO `super_admin` (cifras exactas): operador, `marketing:read`
 * sin ser dueño y cliente ⇒ 403; el token del lector no es JWT ⇒ 401. Deja fila en `MarketingAccessLog`.
 */
import { Controller, Get, Header, Query, Req, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuditedSuperAdmin, AuditedSuperAdminGuard } from '../admin/audited-super-admin.guard';
import { MarketingAccessLogService } from './marketing-access-log.service';
import { MarketingDashboardService } from './marketing-dashboard.service';

@Controller('admin/reports/marketing')
@Roles(Role.vault_operator, Role.super_admin)
export class MarketingDashboardController {
  constructor(
    private readonly svc: MarketingDashboardService,
    private readonly accessLog: MarketingAccessLogService,
  ) {}

  @Get('dashboard')
  @AuditedSuperAdmin('finance_report')
  @UseGuards(AuditedSuperAdminGuard)
  @Header('Cache-Control', 'no-store')
  async dashboard(
    @Req() req: { user: { id: string } },
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('groupBy') groupBy?: string,
    @Query('compare') compare?: string,
    @Query('origin') origin?: string,
  ) {
    const body = await this.svc.dashboard({ from, to, groupBy, compare, origin });
    await this.accessLog.record({
      actorUserId: req.user.id,
      tokenId: null,
      screen: 'dashboard',
      format: 'json',
      filters: { from: body.period.from, to: body.period.to, origin: body.filters.origin, surface: 'reports' },
      rowCount: body.buckets.length,
    });
    return body;
  }
}
