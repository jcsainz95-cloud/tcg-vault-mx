import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { randomUUID } from 'crypto';

/**
 * photo-error-store.ts — §FOTO FT-27. Guarda, en almacenamiento PRIVADO (sin URL pública), la imagen REDUCIDA (sin EXIF, sin id de usuario
 * ni metadatos) de un `retake`/`not_found` tras el segundo intento, SOLO para calibrar umbrales. Borrado a 7 días = regla de ciclo de
 * vida del bucket sobre el prefijo `photo-errors/` (devops; no es un cron propio, FT-41). Se apaga con `PHOTO_KEEP_ERRORS=false`.
 * Best-effort: un fallo aquí jamás afecta la respuesta.
 */
export const PHOTO_ERROR_STORE = Symbol('PHOTO_ERROR_STORE');
export interface PhotoErrorStore {
  readonly enabled: boolean;
  keep(jpeg: Buffer): Promise<void>;
}

export const PHOTO_ERRORS_PREFIX = 'photo-errors/';

@Injectable()
export class S3PhotoErrorStore implements PhotoErrorStore {
  private readonly logger = new Logger(S3PhotoErrorStore.name);
  private client?: S3Client;

  constructor(private readonly config: ConfigService) {}

  get enabled(): boolean {
    return (this.config.get<string>('PHOTO_KEEP_ERRORS') ?? process.env.PHOTO_KEEP_ERRORS ?? 'true').toLowerCase() !== 'false';
  }

  private get s3(): S3Client {
    this.client ??= new S3Client({
      region: this.config.get<string>('S3_REGION') ?? 'us-east-1',
      endpoint: this.config.get<string>('S3_ENDPOINT'),
      forcePathStyle: (this.config.get<string>('S3_FORCE_PATH_STYLE') ?? 'true') === 'true',
      credentials: {
        accessKeyId: this.config.get<string>('S3_ACCESS_KEY_ID') ?? 'minioadmin',
        secretAccessKey: this.config.get<string>('S3_SECRET_ACCESS_KEY') ?? 'minioadmin',
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
    });
    return this.client;
  }

  async keep(jpeg: Buffer): Promise<void> {
    if (!this.enabled) return;
    try {
      await this.s3.send(
        new PutObjectCommand({
          Bucket: this.config.get<string>('S3_BUCKET') ?? 'tcg-photos',
          Key: `${PHOTO_ERRORS_PREFIX}${new Date().toISOString().slice(0, 10)}/${randomUUID()}.jpg`,
          Body: jpeg,
          ContentType: 'image/jpeg',
          CacheControl: 'no-store',
        }),
      );
    } catch (e) {
      this.logger.warn(`photo-errors: no se pudo guardar (${(e as Error)?.name ?? 'error'})`);
    }
  }
}
