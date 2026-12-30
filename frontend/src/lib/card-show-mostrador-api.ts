/**
 * Tipos del registro de visitantes del Card Show (`/card-show/registro`, API_CONTRACT §card-show). El mostrador de torneos de
 * dic-2026 que vivía aquí (`search`, `arrive`, `signups`, `visitors`) se retiró con la puerta (§CARDSHOW-PUERTA §2); la
 * puerta usa `lib/api/card-show-door.ts`.
 */
import type { CardShowGame } from './card-show-api';

export interface MostradorVisitorBody {
  name: string;
  email: string;
  gameInterest: CardShowGame;
  isMinor: boolean;
  guardianConsent?: boolean;
  consent: true;
  /** Honeypot del autorregistro público: '' para personas. */
  website?: string;
}

export interface MostradorVisitorResult {
  status: 'registered' | 'already_registered';
  lead: { name: string; email: string; gameInterest: CardShowGame | null; isMinor?: boolean };
}
