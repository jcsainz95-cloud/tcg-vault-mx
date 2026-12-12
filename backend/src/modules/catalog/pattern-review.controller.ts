import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Equals, IsBoolean, IsInt, IsOptional, IsString, Matches, ValidateIf } from 'class-validator';
import { Role } from '@prisma/client';
import { BusinessException } from '../../common/business.exception';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PATTERN_REVIEW_MAX_LIMIT, PatternReviewService } from './pattern-review.service';

export class PatternSetDto {
  /** Código del patrón, o `null` + `confirmNormal:true` = «es reverse normal». */
  @ValidateIf((o: PatternSetDto) => o.revert !== true && o.pattern !== null) @IsString() @Matches(/^[a-z][a-z0-9_]{0,39}$/) pattern?: string | null;
  /** I1 (CB-14): `true` = deshacer lo último (acabado y producto originales de la auditoría). Excluye `pattern`. */
  @IsOptional() @Equals(true) revert?: true;
  /** `cardProductId` actual de la pieza que vio el cliente (`null` = sin versión); otro valor ⇒ 409 STALE. */
  @ValidateIf((o: PatternSetDto) => o.expectedCardProductId !== null) @IsInt() expectedCardProductId!: number | null;
  @IsOptional() @IsBoolean() confirmNormal?: boolean;
}

/** §BALL (API_CONTRACT_BALL §5): lista de revisión manual y reclasificación por pieza. Solo `super_admin`; 60 req/min. */
@Controller('admin/inventory')
@Roles(Role.super_admin)
export class PatternReviewController {
  constructor(private readonly review: PatternReviewService) {}

  @Get('pattern-review')
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  async list(@Query('setCode') setCode?: string, @Query('pattern') pattern?: string, @Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    const n = limit === undefined ? undefined : /^\d{1,6}$/.test(limit) ? Number(limit) : NaN;
    if (n !== undefined && !(Number.isInteger(n) && n >= 1 && n <= PATTERN_REVIEW_MAX_LIMIT)) throw BusinessException.validation('VALIDATION_ERROR', `limit must be an integer between 1 and ${PATTERN_REVIEW_MAX_LIMIT}`);
    if (pattern !== undefined && !/^[a-z][a-z0-9_]{0,39}$/.test(pattern)) throw BusinessException.validation('VALIDATION_ERROR', 'invalid pattern');
    if (setCode !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(setCode)) throw BusinessException.validation('VALIDATION_ERROR', 'invalid setCode');
    return this.review.list({ setCode, pattern, cursor, limit: n });
  }

  @Post('items/:id/pattern')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  async setPattern(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: PatternSetDto, @CurrentUser() user: { id: string; role: Role }) {
    return this.review.setPattern(id, { pattern: dto.pattern, revert: dto.revert, expectedCardProductId: dto.expectedCardProductId, confirmNormal: dto.confirmNormal }, user);
  }
}
