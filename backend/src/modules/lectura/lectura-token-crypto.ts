/**
 * lectura-token-crypto.ts — formato del token `finance-reader` (API_CONTRACT_LECTURA §3). PURO.
 * `tcghr_` + 32 bytes aleatorios en base64url (256 bits). Se entrega UNA vez; en BD solo `hashToken` (SHA-256).
 */
import { randomBytes } from 'crypto';

export const LECTURA_TOKEN_PREFIX = 'tcghr_';

export function generateLecturaToken(): string {
  return `${LECTURA_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
}
