/**
 * lectura-admin.controller.ts — 🔒 gestión del acceso de lectura (API_CONTRACT_LECTURA §3). SOLO `super_admin`; el operador ⇒ 403
 * AUDITADO (⛔ sin `@Roles` de clase: el `RolesGuard` global rechazaría ANTES, sin fila; `AuditedSuperAdminGuard` hace ambas cosas) (`user.admin_action_denied`, `attempted:'lectura_token'`). ⛔ No `@Public()`: el token `finance-reader` no es JWT ⇒ 401 aquí.
 *
 *   POST /admin/lectura/tokens            {label} → 201 {id,label,scope,expiresAt,token}  (el claro, UNA vez; no-store)
 *   GET  /admin/lectura/tokens            → 200 {items}
 *   POST /admin/lectura/tokens/:id/revoke → 200 vista (idempotente; 404 si no existe)
 *   GET  /admin/lectura/accesos?limit=    → 200 {items} (1-200, def. 50)
 */
import { Allow } from 'class-validator';
import { applyDecorators, Body, Controller, Get, Header, HttpCode, Ip, Param, Post, Query, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { BusinessException } from '../../common/business.exception';
import { AuditedSuperAdmin, AuditedSuperAdminGuard } from '../admin/audited-super-admin.guard';
import { LecturaTokenAdminService, type LecturaAccessView, type LecturaTokenIssued, type LecturaTokenView } from './lectura-token-admin.service';

/** Body del POST. La FORMA la valida el servicio (⇒ 422 con `details.field`). */
export class IssueLecturaTokenDto {
  @Allow()
  label?: unknown;
}

type Actor = { id: string; role?: Role };

/** `no-store` + rechazo AUDITADO del no dueño (`AuditedSuperAdminGuard` lee la marca del handler). */
const Guarded = () => applyDecorators(AuditedSuperAdmin('lectura_token'), Header('Cache-Control', 'no-store'));

@Controller('admin/lectura')
@UseGuards(AuditedSuperAdminGuard)
export class LecturaAdminController {
  constructor(private readonly tokens: LecturaTokenAdminService) {}

  @Get('tokens')
  @Guarded()
  async list(): Promise<{ items: LecturaTokenView[] }> {
    return { items: await this.tokens.list() };
  }

  @Post('tokens')
  @Guarded()
  @HttpCode(201)
  issue(@CurrentUser() user: Actor, @Body() body: IssueLecturaTokenDto, @Ip() ip: string): Promise<LecturaTokenIssued> {
    return this.tokens.issue(body?.label, user, ip);
  }

  @Post('tokens/:id/revoke')
  @Guarded()
  @HttpCode(200)
  revoke(@CurrentUser() user: Actor, @Param('id') id: string, @Ip() ip: string): Promise<LecturaTokenView> {
    return this.tokens.revoke(id, user, ip);
  }

  @Get('accesos')
  @Guarded()
  async accesses(@Query('limit') limit?: string): Promise<{ items: LecturaAccessView[] }> {
    let n = 50;
    if (limit !== undefined && limit.trim() !== '') {
      if (!/^\d{1,4}$/.test(limit.trim()) || Number(limit) < 1 || Number(limit) > 200) {
        throw BusinessException.badRequest('VALIDATION_ERROR', 'limit must be an integer between 1 and 200', { field: 'limit' });
      }
      n = Number(limit);
    }
    return { items: await this.tokens.accesses(n) };
  }
}
