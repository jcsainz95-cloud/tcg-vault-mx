import { Body, Controller, Get, HttpCode, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { Role } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { Request, Response } from 'express';
import { BusinessException } from '../../common/business.exception';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuditService } from '../audit/audit.service';
import { PhotoConfigService, PHOTO_SETTING_KEYS } from './photo-config.service';
import { PhotoSettingsDto, QuoteDto, RecognizeDto } from './photo.dto';
import { PhotoService } from './photo.service';
import { PHOTO_MAX_BYTES } from './photo.types';

// multer 2 no trae tipos y `@types/multer` no está instalado: se usa por `require` con la forma mínima que se toca (igual que card-show/accesorios).
// eslint-disable-next-line @typescript-eslint/no-var-requires
const multer = require('multer') as {
  (opts: unknown): { single(field: string): (req: Request, res: Response, cb: (err?: unknown) => void) => void };
  memoryStorage(): unknown;
};
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: PHOTO_MAX_BYTES, files: 1, fields: 8, parts: 10 } }).single('image');

function readUpload(req: Request, res: Response): Promise<void> {
  return new Promise((resolve, reject) => {
    upload(req, res, (err?: unknown) => {
      if (!err) return resolve();
      const tooLarge = (err as { code?: string }).code === 'LIMIT_FILE_SIZE';
      const fieldMessage = tooLarge ? 'image too large (max 1.5 MB)' : 'invalid multipart body';
      reject(BusinessException.badRequest('VALIDATION_ERROR', fieldMessage, { fields: [{ field: 'image', message: fieldMessage }] }));
    });
  });
}

/** JPEG por firma de bytes (⛔ nunca por extensión ni por el `Content-Type` que dice el cliente). */
const isJpeg = (b: Buffer) => b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/**
 * §FOTO (docs/API_CONTRACT_FOTO.md §2/§3/§4/§8). Operador + súper-admin; `usage` y `settings` solo súper-admin. Cliente/anónimo/proveedor ⇒ 401/403 (guards globales).
 */
@Controller('admin/photo')
@Roles(Role.vault_operator, Role.super_admin)
export class PhotoController {
  constructor(
    private readonly photo: PhotoService,
    private readonly config: PhotoConfigService,
    private readonly audit: AuditService,
  ) {}

  @Post('recognize')
  @HttpCode(200)
  async recognize(@Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentUser() user: { id: string; role: Role }) {
    await readUpload(req, res);
    const file = (req as Request & { file?: { buffer?: Buffer } }).file;
    if (!file?.buffer || !isJpeg(file.buffer)) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'image must be a JPEG', { fields: [{ field: 'image', message: 'image must be a JPEG' }] });
    }
    const dto = plainToInstance(RecognizeDto, req.body ?? {});
    const errs = validateSync(dto as object, { whitelist: true });
    if (errs.length > 0) throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid fields', { fields: errs.map((e) => ({ field: e.property, message: Object.values(e.constraints ?? {})[0] ?? 'invalid' })) });
    try {
      return await this.photo.recognize(user, {
        image: file.buffer,
        clientShotId: dto.clientShotId.toLowerCase(),
        mode: dto.mode,
        kindHint: dto.kindHint,
        barcode: dto.barcode,
        certNumber: dto.certNumber,
      });
    } catch (e) {
      const ra = (e as BusinessException)?.details?.retryAfterSeconds;
      if (typeof ra === 'number') res.setHeader('Retry-After', String(ra));
      throw e;
    }
  }

  @Post('quote')
  @HttpCode(200)
  quote(@Body() dto: QuoteDto, @CurrentUser() user: { id: string; role: Role }) {
    return this.photo.quote(user.role, dto);
  }

  @Get('usage')
  @Roles(Role.super_admin)
  usage(@Query('from') from?: string, @Query('to') to?: string) {
    return this.photo.usage(from, to);
  }

  @Get('settings')
  @Roles(Role.super_admin)
  getSettings() {
    return this.config.get();
  }

  @Patch('settings')
  @Roles(Role.super_admin)
  async patchSettings(@Body() dto: PhotoSettingsDto, @CurrentUser() user: { id: string; role: Role }) {
    const patch: Record<string, number> = {};
    for (const k of PHOTO_SETTING_KEYS) {
      const v = (dto as unknown as Record<string, unknown>)[k];
      if (typeof v === 'number') patch[k] = v;
    }
    if (Object.keys(patch).length === 0) throw BusinessException.badRequest('VALIDATION_ERROR', 'no valid setting in the body');
    const before = await this.config.get();
    const after = await this.config.set(patch, user.id);
    await this.audit.log({ actorUserId: user.id, actorRole: user.role, action: 'photo.settings_update', entityType: 'ConfigSetting', entityId: 'photo', before, after });
    return after;
  }
}
