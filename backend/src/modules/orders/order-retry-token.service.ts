import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, hkdfSync, timingSafeEqual } from 'crypto';

/** TTL del enlace «Intentar de nuevo» (docs/API_CONTRACT_PEDIDOS_FALLIDOS.md §5). */
export const ORDER_RETRY_TOKEN_TTL_MS = 72 * 3_600_000;

/** Etiqueta de PROPÓSITO de la derivación HKDF (⛔ distinta de todo otro uso del secreto; ⛔ no es el token de seguimiento). */
const HKDF_INFO = 'tcg-hunt/order-retry/v1';
const VERSION = 'v1';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * §PEDIDOS-FALLIDOS §5 — token SIN ESTADO del enlace de reintento: `v1.<orderId>.<expEpochSec>.<HMAC-SHA256 b64url>`.
 *
 * La clave NO es un secreto nuevo: se DERIVA de `JWT_ACCESS_SECRET` con HKDF-SHA256 y la etiqueta de propósito
 * `tcg-hunt/order-retry/v1`, así que (a) no hay variable nueva en `.env.example` y (b) la clave del enlace de reintento
 * no sirve para firmar nada más ni al revés. Solo lo acepta `POST /orders/retry/resolve`; no abre el seguimiento del pedido.
 * Verificación en tiempo constante; todo fallo es `null` (el llamador responde el mismo `404`, sin oráculo).
 */
@Injectable()
export class OrderRetryTokenService {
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

  issue(orderId: string, now: Date = new Date()): string {
    const key = this.derivedKey();
    if (!key) throw new Error('JWT_ACCESS_SECRET is required to sign order retry tokens');
    const exp = Math.floor((now.getTime() + ORDER_RETRY_TOKEN_TTL_MS) / 1000);
    const payload = `${VERSION}.${orderId}.${exp}`;
    return `${payload}.${this.sign(key, payload)}`;
  }

  /** `orderId` si el token es auténtico y vigente; `null` en cualquier otro caso (forma, firma, vencido, versión). */
  verify(token: unknown, now: Date = new Date()): string | null {
    const key = this.derivedKey();
    if (!key || typeof token !== 'string' || token.length > 200) return null;
    const parts = token.split('.');
    if (parts.length !== 4) return null;
    const [version, orderId, expRaw, mac] = parts;
    if (version !== VERSION || !UUID_RE.test(orderId) || !/^\d{1,12}$/.test(expRaw)) return null;
    const expected = Buffer.from(this.sign(key, `${version}.${orderId}.${expRaw}`));
    const given = Buffer.from(mac);
    // Misma longitud primero (`timingSafeEqual` lanza si difieren); la longitud del HMAC no es secreta.
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    if (Number(expRaw) * 1000 <= now.getTime()) return null;
    return orderId;
  }
}
