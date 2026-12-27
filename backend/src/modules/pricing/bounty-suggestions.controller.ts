import { Controller, Get, Query } from '@nestjs/common';
import { Finish, Role } from '@prisma/client';
import { BusinessException } from '../../common/business.exception';
import { Roles } from '../../common/decorators/roles.decorator';
import { parseEnumFilter } from '../../common/enum-filter';
import { FINISH_VALUES } from '../../common/enum-values';
import { BountySuggestionsResponse, BountySuggestionsService } from './bounty-suggestions.service';

/**
 * §BOUNTY-SUGERENCIAS §3 — `GET /api/v1/admin/pricing/bounty-suggestions[?cardId=&finish=]`, `super_admin` (igual que «Bounties»),
 * ⛔ SOLO `@Get`: el alta la confirma el dueño con el `PUT variant-controls` de siempre.
 */
@Controller('admin/pricing/bounty-suggestions')
@Roles(Role.super_admin)
export class BountySuggestionsController {
  constructor(private readonly suggestions: BountySuggestionsService) {}

  @Get()
  async list(@Query('cardId') cardId?: unknown, @Query('finish') finish?: unknown): Promise<BountySuggestionsResponse> {
    // §0-Q: vacío o solo espacios ≡ ausente; fuera de enum ⇒ 400. `cardId` repetido (arreglo) o desmedido ⇒ 400.
    const f = parseEnumFilter<Finish>('finish', finish, FINISH_VALUES);
    if (cardId !== undefined && (typeof cardId !== 'string' || cardId.length > 200)) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid cardId', { field: 'cardId' });
    }
    const id = typeof cardId === 'string' && cardId.trim() !== '' ? cardId : undefined;
    if ((id === undefined) !== (f === undefined)) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'cardId and finish go together', { field: id === undefined ? 'cardId' : 'finish' });
    }
    return this.suggestions.list(new Date(), id !== undefined && f !== undefined ? { cardId: id, finish: f } : undefined);
  }
}
