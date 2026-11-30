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

/** `POST /admin/cost-floor/pieces/:pieceId/release`: `priceCents` solo si el SKU no está liberado (el servicio lo decide). */
export class CostFloorPieceReleaseDto {
  @IsOptional() @IsInt() priceCents?: number;
  @IsOptional() @IsBoolean() confirmLoss?: boolean;
  @IsString() @IsNotEmpty() @MaxLength(100) idempotencyKey!: string;
}

const MAX_PAGE = 100_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const COST_FLOOR_STATUS_FILTERS = ['blocked', 'released', 'all'] as const;
export const COST_FLOOR_KIND_FILTERS = ['sku', 'piece', 'all'] as const;

/**
 * Eje de clase L del listado (dominio literal, no enum Prisma): vacío o solo espacios ≡ ausente ⇒ `all`; fuera del dominio ⇒ `400 VALIDATION_ERROR` con
 * `details.field` y `details.allowed` (sin `value`). §0-Q manda 400 en ejes de query (transversal, sin excepción de código; el arquitecto lo cerró 2026-11-30).
 */
function literalAxis<T extends string>(field: string, raw: string | undefined, allowed: readonly T[]): T {
  if (raw === undefined || raw.trim() === '') return 'all' as T;
  if (!(allowed as readonly string[]).includes(raw)) {
    throw BusinessException.badRequest('VALIDATION_ERROR', `${field} must be ${allowed.join('|')}`, { field, allowed: [...allowed] });
  }
  return raw as T;
}

/**
 * §PISO-COSTO F3 — el freno por costo. SOLO `super_admin` (el dueño). El `@Roles` de clase gana a cualquier otro: un admin de tienda, 403.
 */
@Controller('admin/cost-floor')
@Roles(Role.super_admin)
export class CostFloorController {
  constructor(private readonly admin: CostFloorAdminService) {}

  @Get('skus')
  list(@Query('status') status?: string, @Query('page') page?: string, @Query('kind') kind?: string) {
    // Clase L (§0-Q, `enum-query-axes`): unión de literales, no enum Prisma. Vacío ≡ ausente ⇒ `all`; otro valor ⇒ 400 con `field` y `allowed` (§0-Q).
    const st = literalAxis('status', status, COST_FLOOR_STATUS_FILTERS);
    const kd = literalAxis('kind', kind, COST_FLOOR_KIND_FILTERS);
    return this.admin.list(st, parsePage(page), kd);
  }

  /** PC-37: lo que pinta la insignia del menú (solo conteos, sin `estLoss*` ni páginas). Mismos números que `totals` del listado. */
  @Get('count')
  count() {
    return this.admin.count();
  }

  @Get('skus/:skuKey/simulate')
  simulate(@Param('skuKey') skuKey: string, @Query('priceCents') priceCents?: string, @Query('pieceId') pieceId?: string) {
    // `priceCents`: entero `^\d{1,9}$` (centavos tecleados; `1e3`, `0x10`, `12.5` no son enteros de la API). Ausente/ilegible ⇒ NaN ⇒ 422 `COST_FLOOR_PRICE_INVALID`.
    const price = priceCents !== undefined && /^\d{1,9}$/.test(priceCents) ? Number(priceCents) : NaN;
    if (pieceId !== undefined && pieceId !== '' && !UUID_RE.test(pieceId)) {
      throw BusinessException.validation('VALIDATION_ERROR', 'pieceId must be a uuid', { field: 'pieceId' });
    }
    return this.admin.simulate(skuKey, price, pieceId || undefined);
  }

  @Post('skus/:skuKey/release')
  @HttpCode(200)
  release(@Param('skuKey') skuKey: string, @Body() dto: CostFloorReleaseDto, @CurrentUser() user: { id: string; role: Role }) {
    return this.admin.release(skuKey, dto, user);
  }

  @Post('pieces/:pieceId/release')
  @HttpCode(200)
  releasePiece(@Param('pieceId') pieceId: string, @Body() dto: CostFloorPieceReleaseDto, @CurrentUser() user: { id: string; role: Role }) {
    return this.admin.releasePiece(pieceId, dto, user);
  }

  @Post('pieces/:pieceId/revoke')
  @HttpCode(200)
  revokePiece(@Param('pieceId') pieceId: string, @CurrentUser() user: { id: string; role: Role }) {
    return this.admin.revokePiece(pieceId, user);
  }

  @Post('skus/:skuKey/revoke')
  @HttpCode(200)
  revoke(@Param('skuKey') skuKey: string, @CurrentUser() user: { id: string; role: Role }) {
    return this.admin.revoke(skuKey, user);
  }
}

function parsePage(page: string | undefined): number {
  if (page === undefined || page === '') return 1;
  // Solo dígitos decimales: `Number()` aceptaría `1.0`, `0x2` y `1e1` como enteros válidos.
  const n = /^\d{1,6}$/.test(page) ? Number(page) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > MAX_PAGE) throw BusinessException.badRequest('VALIDATION_ERROR', 'page must be an integer in [1, 100000]', { field: 'page' });
  return n;
}
