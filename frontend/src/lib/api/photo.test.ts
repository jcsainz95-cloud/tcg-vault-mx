import { describe, expect, it } from 'vitest';
import { buildPhotoBatchItem, buildPhotoConfirmBody, isRetryableShotError, type PhotoCandidate } from './photo';

const single: PhotoCandidate = {
  rank: 1, kind: 'single', cardId: 'c1', name: 'Umbreon ex', setName: 'PRE', setCode: 'PRE', number: '161', language: 'en', finish: 'holofoil',
  stampType: null, imageUrl: '', confidence: 90,
};

describe('§FOTO FT-23 · línea de items/batch', () => {
  it('operador: sin costo (el servidor aplica el 70 %), NM, source=photo', () => {
    const it = buildPhotoBatchItem({ clientShotId: 'u', candidate: single, quantity: 2, language: 'en', finish: 'holofoil' });
    expect(it).toMatchObject({ productType: 'raw', rawCondition: 'NM', qty: 2, source: 'photo', finish: 'holofoil' });
    expect('acquisitionCostCents' in it).toBe(false);
    expect('language' in it).toBe(false); // inglés se omite
  });

  it('español y liga viajan; costo solo si lo tecleó el súper-admin', () => {
    const it = buildPhotoBatchItem({ clientShotId: 'u', candidate: { ...single, cardProductId: 7 }, quantity: 1, language: 'es', finish: 'normal', cardProductId: 7, costCents: 50000, confirmAboveMarket: true });
    expect(it).toMatchObject({ language: 'es', cardProductId: 7, acquisitionCostCents: 50000, confirmAboveMarket: true });
  });

  it('nunca manda acquisitionType (el servidor lo fija) y el certificado tecleado gana al leído', () => {
    const it = buildPhotoBatchItem({ clientShotId: 'u', candidate: single, quantity: 1, language: 'en', finish: 'holofoil' });
    expect('acquisitionType' in it).toBe(false);
    const slab = buildPhotoBatchItem({ clientShotId: 'u', candidate: { ...single, kind: 'slab', cert: '111' }, quantity: 1, language: 'en', finish: 'holofoil', certNumber: '222' });
    expect(slab.certNumber).toBe('222');
    expect('certNumber' in buildPhotoBatchItem({ clientShotId: 'u', candidate: { ...single, kind: 'slab' }, quantity: 1, language: 'en', finish: 'holofoil' })).toBe(false);
    // vaciar el campo = sin certificado: no se reenvía el que leyó la IA
    expect('certNumber' in buildPhotoBatchItem({ clientShotId: 'u', candidate: { ...single, kind: 'slab', cert: '84051234' }, quantity: 1, language: 'en', finish: 'holofoil', certNumber: undefined })).toBe(false);
    // ES + Liga viajan juntos
    expect(buildPhotoBatchItem({ clientShotId: 'u', candidate: single, quantity: 1, language: 'es', finish: 'holofoil', cardProductId: 9 })).toMatchObject({ language: 'es', cardProductId: 9 });
  });

  it('slab y sellado', () => {
    expect(buildPhotoBatchItem({ clientShotId: 'u', candidate: { ...single, kind: 'slab', cert: '123456', gradingCompany: 'PSA', gradeValue: '9' }, quantity: 1, language: 'en', finish: 'holofoil', gradingCompany: 'PSA', gradeValue: '9', certNumber: '123456' }))
      .toMatchObject({ productType: 'graded', gradingCompany: 'PSA', gradeValue: '9', certNumber: '123456' });
    expect(buildPhotoBatchItem({ clientShotId: 'u', candidate: { ...single, kind: 'sealed', cardId: undefined, sealedProductId: 'sp1' }, quantity: 1, language: 'en', finish: 'normal' }))
      .toMatchObject({ productType: 'sealed', sealedProductId: 'sp1' });
  });
});

describe('§FOTO FT-33 · qué se encola', () => {
  it('503/429/red sí; 400/403 no', () => {
    expect(isRetryableShotError({ status: 503 })).toBe(true);
    expect(isRetryableShotError({ status: 429 })).toBe(true);
    expect(isRetryableShotError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isRetryableShotError({ status: 400 })).toBe(false);
    expect(isRetryableShotError({ status: 403 })).toBe(false);
  });
});

describe('§FOTO-STOCK · confirmOverCap', () => {
  it('va en el cuerpo (no en la línea) y solo cuando es true', () => {
    const on = buildPhotoConfirmBody({ clientShotId: 'u', candidate: single, quantity: 3, language: 'en', finish: 'holofoil', confirmOverCap: true });
    const off = buildPhotoConfirmBody({ clientShotId: 'v', candidate: single, quantity: 1, language: 'en', finish: 'holofoil' });
    expect(on.confirmOverCap).toBe(true);
    expect('confirmOverCap' in on.items[0]).toBe(false);
    expect('confirmOverCap' in off).toBe(false);
  });
});
