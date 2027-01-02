/**
 * dashboard.controller.ts — §REPORTES-TABLERO: la tira de meses y los tableros de `/admin/reports/*`. Solo lectura, sin caché.
 * Dinero: solo `super_admin` (rechazo del operador AUDITADO); `months`, inventario y operación: `staff` (operador sin importes).
 */
import { Controller, Get, Header, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { BusinessException } from '../../../common/business.exception';
import { AuditService } from '../../audit/audit.service';
import { MarketingAccessLogService } from '../../marketing/marketing-access-log.service';
import { ActorThrottlerGuard } from '../actor-throttler.guard';
import { DashboardExportService, ExportQueryInput, OPERATOR_REPORTS } from './dashboard-export.service';
import { Role } from '@prisma/client';
import { Roles } from '../../../common/decorators/roles.decorator';
import { AuditedSuperAdmin, AuditedSuperAdminGuard } from '../audited-super-admin.guard';
import { DashboardQuery, FinanceDashboardService } from './finance-dashboard.service';
import { InventoryDashboardService } from './inventory-dashboard.service';
import { OperationsDashboardService } from './operations-dashboard.service';
import { PurchasesDashboardService } from './purchases-dashboard.service';

type Q = Record<string, unknown>;

@Controller('admin/reports')
@Roles(Role.vault_operator, Role.super_admin)
export class AdminReportsDashboardController {
  constructor(
    private readonly finance: FinanceDashboardService,
    private readonly purchases: PurchasesDashboardService,
    private readonly inventory: InventoryDashboardService,
    private readonly operations: OperationsDashboardService,
    private readonly exporter: DashboardExportService,
    private readonly audit: AuditService,
    private readonly marketingLog: MarketingAccessLogService,
  ) {}

  /** §REPORTES-TABLERO-2 §7. El operador solo exporta Inventario y Operación (sin columnas de dinero); el resto ⇒ 403. */
  @Get('export.xlsx')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseGuards(ActorThrottlerGuard)
  @Header('Cache-Control', 'no-store')
  async exportXlsx(@Req() req: { user: { id: string; role: Role } }, @Res() res: Response, @Query() q: Q) {
    const { id, role } = req.user;
    const report = this.exporter.readReport(q.report);
    if (role !== Role.super_admin && !OPERATOR_REPORTS.includes(report)) {
      await this.audit.log({ actorUserId: id, actorRole: role, action: 'user.admin_action_denied', entityType: 'Report', after: { attempted: 'finance_report' } });
      throw BusinessException.forbidden('FORBIDDEN', 'Insufficient role for this action');
    }
    const out = await this.exporter.build(role, q as ExportQueryInput);
    await this.audit.log({
      actorUserId: id,
      actorRole: role,
      action: 'report.exported',
      entityType: 'Report',
      after: { report: out.report, from: out.from, to: out.to, filters: out.filters },
    });
    if (out.withMarketing) {
      await this.marketingLog.record({ actorUserId: id, tokenId: null, screen: 'reports-export', format: 'xlsx', filters: { from: out.from, to: out.to, report: out.report } });
    }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.send(out.body);
  }

  @Get('months')
  @Header('Cache-Control', 'no-store')
  months(@Req() req: { user: { role: Role } }) {
    return this.finance.months(req.user.role);
  }

  @Get('finance/dashboard')
  @AuditedSuperAdmin('finance_report')
  @UseGuards(AuditedSuperAdminGuard)
  @Header('Cache-Control', 'no-store')
  financeDashboard(@Query() q: Q) {
    return this.finance.dashboard(q as DashboardQuery);
  }

  @Get('purchases/dashboard')
  @AuditedSuperAdmin('finance_report')
  @UseGuards(AuditedSuperAdminGuard)
  @Header('Cache-Control', 'no-store')
  purchasesDashboard(@Query() q: Q) {
    return this.purchases.dashboard(q as DashboardQuery);
  }

  @Get('inventory/dashboard')
  @Header('Cache-Control', 'no-store')
  inventoryDashboard(@Req() req: { user: { role: Role } }, @Query() q: Q) {
    return this.inventory.dashboard(req.user.role, q as DashboardQuery);
  }

  @Get('operations/dashboard')
  @Header('Cache-Control', 'no-store')
  operationsDashboard(@Req() req: { user: { role: Role } }, @Query() q: Q) {
    return this.operations.dashboard(req.user.role, q as DashboardQuery);
  }
}
