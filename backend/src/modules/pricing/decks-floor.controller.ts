import { Body, Controller, Get, Put } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Allow } from 'class-validator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { DecksFloorService } from './decks-floor.service';

/** `@Allow`: el rango lo valida el servicio para responder SIEMPRE `422 VALIDATION_ERROR` con `details.field` (§PISO-DECKS §5). */
export class DecksFloorPutDto {
  @Allow() floorCents?: unknown;
}

/** §PISO-DECKS §5 — SOLO `super_admin`. */
@Controller('admin/pricing/decks-floor')
@Roles(Role.super_admin)
export class DecksFloorController {
  constructor(private readonly decksFloor: DecksFloorService) {}

  @Get()
  get() {
    return this.decksFloor.view();
  }

  @Put()
  put(@Body() dto: DecksFloorPutDto, @CurrentUser() user: { id: string; role: Role }) {
    return this.decksFloor.setFloor(dto?.floorCents, user);
  }
}
