/** CF-10 / BALL-30: el operador recibe `combos` SIN claves de dinero; ni se decide con ellas ni se pinta «sin precio». */
import { describe, it, expect } from 'vitest';
import type { CardVersionsResponse, VersionComboDTO } from '@/types/contract';
import { captureModel } from './ids-capture';

const PB = { code: 'poke_ball', label: 'Poke Ball Pattern' };
const noMoney = (o: Partial<VersionComboDTO>): VersionComboDTO => ({
  finish: 'reverse_holo', finishLabel: 'reverse_holo', language: 'en', stamp: null, pattern: PB, appliedMarketPct: null, unavailableReason: null, ...o,
});

describe('captureModel · combos de operador (sin previewPriceCents/baseReferenceMxnCents/buySuggestedCents)', () => {
  const data: CardVersionsResponse = { combos: [noMoney({}), noMoney({ language: 'es', appliedMarketPct: 75 })], candidates: [] };
  it('la clave ausente no bloquea el alta ni cuenta como «sin precio»; el servidor decide con `unavailableReason`', () => {
    const m = captureModel(data, ['reverse_holo'], 'reverse_holo', 'en', null, { chosenFinish: null });
    expect(m.combo?.previewPriceCents).toBeUndefined();
    expect(m.canCreate).toBe(true);
    expect(m.hasVersions).toBe(true);
  });
  it('`null` explícito (súper-admin, sin mercado) sigue bloqueando el alta de una versión no default', () => {
    const d2: CardVersionsResponse = { combos: [noMoney({ language: 'es', previewPriceCents: null, unavailableReason: 'no_market' })], candidates: [] };
    const m = captureModel(d2, ['reverse_holo'], 'reverse_holo', 'es', null, { chosenFinish: null });
    expect(m.canCreate).toBe(false);
  });
});
