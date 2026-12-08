import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, hkdfSync, timingSafeEqual } from 'crypto';

/** Etiqueta de PROPÓSITO de la derivación HKDF (⛔ distinta de todo otro uso del secreto, p. ej. `tcg-hunt/order-retry/v1`). */
const HKDF_INFO = 'tcg-hunt/card-show-notice-unsub/v1';
const VERSION = 'v1';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * card-show-notice-token.service.ts — §CARDSHOW-EVENTOS entrega 2 (§3.4 «token firmado, sin caducidad»). Token SIN ESTADO de la baja de
 * avisos: `v1.<contactId>.<HMAC-SHA256 b64url>`. La clave NO es un secreto nuevo: se DERIVA de `JWT_ACCESS_SECRET` con HKDF-SHA256 y la
 * etiqueta propia de arriba (misma técnica que el enlace de pedidos fallidos), así que no sirve para firmar nada más ni al revés.
 * Verificación en tiempo constante; todo fallo es `null` (el llamador responde `200` sin efecto, sin oráculo).
 */
@Injectable()
export class CardShowNoticeTokenService {
  private key?: Buffer;

  constructor(private readonly config: ConfigService) {}

  private derivedKey(): Buffer | null {
    if (this.key) return this.key;
    const secret = (this.config.get<string>('JWT_ACCESS_SECRET') ?? '').trim();
    if (secret.length === 0) return null;
    this.key = Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), HKDF_INFO, 32));
    return this.key;
  }

  private sign(key: Buffer, payload: string): string {
    return createHmac('sha256', key).update(payload).digest('base64url');
  }

  issue(contactId: string): string {
    const key = this.derivedKey();
    if (!key) throw new Error('JWT_ACCESS_SECRET is required to sign notice unsubscribe tokens');
    const payload = `${VERSION}.${contactId}`;
    return `${payload}.${this.sign(key, payload)}`;
  }

  /** `contactId` si el token es auténtico; `null` en cualquier otro caso (forma, firma, versión). */
  verify(token: unknown): string | null {
    const key = this.derivedKey();
    if (!key || typeof token !== 'string' || token.length > 200) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [version, contactId, mac] = parts;
    if (version !== VERSION || !UUID_RE.test(contactId)) return null;
    const expected = Buffer.from(this.sign(key, `${version}.${contactId}`));
    const given = Buffer.from(mac);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    return contactId;
  }
}
