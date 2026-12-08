import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, PipeTransform, Post, Put, Query, Res, ArgumentMetadata } from '@nestjs/common';
import type { Response } from 'express';
import { Role } from '@prisma/client';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { BusinessException } from '../../../common/business.exception';
import { StrictBodyPipe } from '../../wishlist/dto/wishlist.dto';
import { withBom } from '../csv.util';
import { CardShowEventsService } from './card-show-events.service';
import { CardShowContactsService } from './card-show-contacts.service';
import {
  CreateEventDto,
  CreateExpenseDto,
  CreateSponsorshipDto,
  CreateTournamentDto,
  DuplicateEventDto,
  PatchEventDto,
  PatchExpenseDto,
  PatchSponsorshipDto,
  PatchTableDto,
  PatchTournamentDto,
  PutDaysDto,
  PutTablesDto,
  SettingsDto,
} from './card-show-events.dto';
import { CreateContactDto, CreateNoteDto, PatchContactDto } from './card-show-contacts.dto';

/** Cuerpo opcional (POST sin cuerpo ⇒ `{}`) con la misma validación estricta cuando sí viene. */
class OptionalStrictBodyPipe<T extends object> implements PipeTransform {
  private readonly inner: StrictBodyPipe<T>;
  constructor(type: new () => T) {
    this.inner = new StrictBodyPipe(type);
  }
  transform(value: unknown, metadata: ArgumentMetadata): Promise<T> | T {
    if (value === undefined || value === null || (typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).length === 0)) return {} as T;
    return this.inner.transform(value, metadata);
  }
}

/**
 * card-show-eventos.controller.ts — §CARDSHOW-EVENTOS entrega 1 (docs/API_CONTRACT_CARDSHOW_EVENTOS.md §3.1/§3.2).
 * Panel SOLO `super_admin` (default-deny: sin `@Roles` el guard global ya rechaza; aquí es explícito). Ninguna ruta pública.
 * Orden de rutas: las literales (`contacts/export.csv`, `settings`) van antes de las paramétricas.
 */
@Controller('admin/card-show')
@Roles(Role.super_admin)
export class CardShowEventosController {
  constructor(
    private readonly events: CardShowEventsService,
    private readonly contacts: CardShowContactsService,
  ) {}

  // ── ajuste de WhatsApp ──
  @Get('settings')
  getSettings() {
    return this.events.getSettings();
  }

  @Put('settings')
  putSettings(@Body(new StrictBodyPipe(SettingsDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    return this.events.putSettings((raw as unknown as SettingsDto).whatsapp, userId);
  }

  // ── eventos ──
  @Get('events')
  listEvents() {
    return this.events.list();
  }

  @Post('events')
  createEvent(@Body(new StrictBodyPipe(CreateEventDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    return this.events.create(raw as unknown as CreateEventDto, userId);
  }

  @Get('events/:id')
  getEvent(@Param('id') id: string) {
    return this.events.get(id);
  }

  @Patch('events/:id')
  patchEvent(@Param('id') id: string, @Body(new StrictBodyPipe(PatchEventDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    return this.events.patch(id, raw as unknown as PatchEventDto, userId);
  }

  @Post('events/:id/duplicate')
  duplicateEvent(@Param('id') id: string, @Body(new OptionalStrictBodyPipe(DuplicateEventDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    return this.events.duplicate(id, raw as unknown as DuplicateEventDto, userId);
  }

  @Get('events/:id/summary')
  summary(@Param('id') id: string) {
    return this.events.summary(id);
  }

  @Put('events/:id/days')
  putDays(@Param('id') id: string, @Body(new StrictBodyPipe(PutDaysDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    return this.events.putDays(id, raw as unknown as PutDaysDto, userId);
  }

  // ── torneos ──
  @Post('events/:id/tournaments')
  createTournament(@Param('id') id: string, @Body(new StrictBodyPipe(CreateTournamentDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    return this.events.createTournament(id, raw as unknown as CreateTournamentDto, userId);
  }

  @Patch('events/:id/tournaments/:tid')
  patchTournament(@Param('id') id: string, @Param('tid') tid: string, @Body(new StrictBodyPipe(PatchTournamentDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    return this.events.patchTournament(id, tid, raw as unknown as PatchTournamentDto, userId);
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('events/:id/tournaments/:tid')
  async deleteTournament(@Param('id') id: string, @Param('tid') tid: string, @CurrentUser('id') userId: string): Promise<void> {
    await this.events.deleteTournament(id, tid, userId);
  }

  // ── mesas ──
  @Put('events/:id/tables')
  putTables(@Param('id') id: string, @Body(new StrictBodyPipe(PutTablesDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    return this.events.putTables(id, raw as unknown as PutTablesDto, userId);
  }

  @Patch('events/:id/tables/:number')
  patchTable(@Param('id') id: string, @Param('number') number: string, @Body(new StrictBodyPipe(PatchTableDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    if (!/^\d{1,4}$/.test(number)) throw BusinessException.notFound();
    return this.events.patchTable(id, Number(number), raw as unknown as PatchTableDto, userId);
  }

  // ── patrocinios ──
  @Post('events/:id/sponsorships')
  createSponsorship(@Param('id') id: string, @Body(new StrictBodyPipe(CreateSponsorshipDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    return this.events.createSponsorship(id, raw as unknown as CreateSponsorshipDto, userId);
  }

  @Patch('events/:id/sponsorships/:sid')
  patchSponsorship(@Param('id') id: string, @Param('sid') sid: string, @Body(new StrictBodyPipe(PatchSponsorshipDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    return this.events.patchSponsorship(id, sid, raw as unknown as PatchSponsorshipDto, userId);
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('events/:id/sponsorships/:sid')
  async deleteSponsorship(@Param('id') id: string, @Param('sid') sid: string, @CurrentUser('id') userId: string): Promise<void> {
    await this.events.deleteSponsorship(id, sid, userId);
  }

  // ── gastos ──
  @Post('events/:id/expenses')
  createExpense(@Param('id') id: string, @Body(new StrictBodyPipe(CreateExpenseDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    return this.events.createExpense(id, raw as unknown as CreateExpenseDto, userId);
  }

  @Patch('events/:id/expenses/:xid')
  patchExpense(@Param('id') id: string, @Param('xid') xid: string, @Body(new StrictBodyPipe(PatchExpenseDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    return this.events.patchExpense(id, xid, raw as unknown as PatchExpenseDto, userId);
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('events/:id/expenses/:xid')
  async deleteExpense(@Param('id') id: string, @Param('xid') xid: string, @CurrentUser('id') userId: string): Promise<void> {
    await this.events.deleteExpense(id, xid, userId);
  }

  // ───────────────────────────── contactos (§3.2) ─────────────────────────────
  @Get('contacts')
  listContacts(
    @Query('type') type?: string,
    @Query('eventId') eventId?: string,
    @Query('inAll') inAll?: string,
    @Query('notices') notices?: string,
    @Query('followUp') followUp?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.contacts.list({ type, eventId, inAll, notices, followUp, q, page, pageSize });
  }

  @Get('contacts/export.csv')
  async exportContacts(
    @CurrentUser('id') userId: string,
    @Res() res: Response,
    @Query('type') type?: string,
    @Query('eventId') eventId?: string,
    @Query('inAll') inAll?: string,
    @Query('notices') notices?: string,
    @Query('followUp') followUp?: string,
    @Query('q') q?: string,
    @Query('purpose') purpose?: string,
    @Query('purposeNote') purposeNote?: string,
  ): Promise<void> {
    const csv = await this.contacts.exportCsv({ type, eventId, inAll, notices, followUp, q, purpose, purposeNote }, userId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="card-show-contactos.csv"');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(withBom(csv));
  }

  @Post('contacts')
  async createContact(@Body(new StrictBodyPipe(CreateContactDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string, @Res({ passthrough: true }) res: Response) {
    const r = await this.contacts.create(raw as unknown as CreateContactDto, userId);
    res.status(r.created ? HttpStatus.CREATED : HttpStatus.OK);
    return r.contact;
  }

  @Get('contacts/:id')
  getContact(@Param('id') id: string) {
    return this.contacts.detail(id);
  }

  @Patch('contacts/:id')
  patchContact(@Param('id') id: string, @Body(new StrictBodyPipe(PatchContactDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    return this.contacts.patch(id, raw as unknown as PatchContactDto, userId);
  }

  @Post('contacts/:id/notes')
  addNote(@Param('id') id: string, @Body(new StrictBodyPipe(CreateNoteDto)) raw: Record<string, unknown>, @CurrentUser('id') userId: string) {
    return this.contacts.addNote(id, raw as unknown as CreateNoteDto, userId);
  }

  @HttpCode(HttpStatus.OK)
  @Post('contacts/:id/unsubscribe')
  unsubscribeContact(@Param('id') id: string, @CurrentUser('id') userId: string) {
    return this.contacts.unsubscribe(id, userId);
  }
}
