import { Controller, Get, Query } from '@nestjs/common';
import { Finish, Role } from '@prisma/client';
import { BusinessException } from '../../common/business.exception';
import { Roles } from '../../common/decorators/roles.decorator';
import { parseEnumFilter } from '../../common/enum-filter';
import { FINISH_VALUES } from '../../common/enum-values';
import { BountySuggestionsResponse, BountySuggestionsService } from './bounty-suggestions.service';

/** U+0000–001F y U+007F: Postgres no admite U+0000 y ninguno forma parte de un `cardId`. */
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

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
    // §0-Q: vacío o solo espacios ≡ ausente; fuera de enum ⇒ 400. `cardId` repetido (arreglo), desmedido o con un carácter
    // de control ⇒ 400; el control se mira ANTES de recortar (`trim` se llevaría el tabulador y el salto de línea).
    const f = parseEnumFilter<Finish>('finish', finish, FINISH_VALUES);
    if (cardId !== undefined && (typeof cardId !== 'string' || cardId.length > 200 || CONTROL_CHARS.test(cardId))) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid cardId', { field: 'cardId' });
    }
    const id = typeof cardId === 'string' && cardId.trim() !== '' ? cardId : undefined;
    return this.suggestions.list(new Date(), { cardId: id, finish: f });
  }
}
