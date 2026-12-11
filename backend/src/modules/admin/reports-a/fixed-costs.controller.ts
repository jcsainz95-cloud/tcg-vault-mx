/**
 * fixed-costs.controller.ts — §REPORTES-A (API_CONTRACT_REPORTES §4 + API_CONTRACT_REPORTES_A §6.4): captura de gastos fijos.
 * SOLO `super_admin` (el operador recibe 403 auditado). La captura es la ÚNICA entrada manual del anexo.
 */
import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { Response } from 'express';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { AuditedSuperAdmin, AuditedSuperAdminGuard } from '../audited-super-admin.guard';
import { FixedCostsService } from './fixed-costs.service';

type User = { id: string; role: Role };

@Controller('admin/fixed-costs')
@Roles(Role.vault_operator, Role.super_admin)
@UseGuards(AuditedSuperAdminGuard)
export class FixedCostsController {
  constructor(private readonly svc: FixedCostsService) {}

  @AuditedSuperAdmin('finance_report')
  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query('includeArchived') includeArchived?: string) {
    return this.svc.list({ includeArchived: includeArchived === '1' || includeArchived === 'true' });
  }

  @AuditedSuperAdmin('finance_report')
  @Post()
  create(@CurrentUser() user: User, @Body() body: { name?: unknown; monthlyCents?: unknown; effectiveMonth?: unknown }) {
    return this.svc.create(user, body ?? {});
  }

  /** 201 si insertó la fila; 200 si el mismo mes ya tenía el mismo monto (idempotente). */
  @AuditedSuperAdmin('finance_report')
  @Post(':id/amounts')
  @HttpCode(201)
  async setAmount(@CurrentUser() user: User, @Param('id') id: string, @Body() body: { monthlyCents?: unknown; effectiveMonth?: unknown }, @Res({ passthrough: true }) res: Response) {
    const out = await this.svc.setAmount(user, id, body ?? {});
    if (!out.created) res.status(200);
    return out.concept;
  }

  @AuditedSuperAdmin('finance_report')
  @Delete(':id')
  @HttpCode(200)
  archive(@CurrentUser() user: User, @Param('id') id: string) {
    return this.svc.archive(user, id);
  }
}
