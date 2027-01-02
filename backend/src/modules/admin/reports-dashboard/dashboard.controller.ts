/**
 * dashboard.controller.ts — §REPORTES-TABLERO: la tira de meses y los tableros de `/admin/reports/*`. Solo lectura, sin caché.
 * Dinero: solo `super_admin` (rechazo del operador AUDITADO); `months`, inventario y operación: `staff` (operador sin importes).
 */
import { Controller, Get, Header, Query, Req, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../../../common/decorators/roles.decorator';
import { AuditedSuperAdmin, AuditedSuperAdminGuard } from '../audited-super-admin.guard';
import { DashboardQuery, FinanceDashboardService } from './finance-dashboard.service';

type Q = Record<string, unknown>;

@Controller('admin/reports')
@Roles(Role.vault_operator, Role.super_admin)
export class AdminReportsDashboardController {
  constructor(private readonly finance: FinanceDashboardService) {}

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
}
