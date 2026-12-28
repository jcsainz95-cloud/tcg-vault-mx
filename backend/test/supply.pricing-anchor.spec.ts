import { SupplyPricingService } from '../src/modules/supply/supply-pricing.service';
import { purchaseView } from '../src/modules/supply/supply-views';

/**
 * §PROVEEDORES-ANCLA §1 — la tabla de «un número y un tope» de `SupplyPricingService`, con dobles de pricing y evidencia.
 * Criterios 9, 10, 11 y 12. Números del §5: crudo 74160, ancla 14832 (800 ¢USD × 18 × 1.03).
 */
const RAW = 74160;
const ANCHOR_USD = 800;
const FX = { rate: 18, bufferPct: 3 };

function build(o: { reader?: 'off' | 'broken' | { anchor: number | null } | null; raw?: number | null; fx?: typeof FX | null } = {}) {
  const raw = o.raw === undefined ? RAW : o.raw;
  const info = raw == null ? { status: 'pending' } : { status: 'priced', referenceMxnCents: raw };
  const pricing = {
    getReference: jest.fn(async () => info),
    getReferencesBatch: jest.fn(async () => new Map()),
    fxSnapshotSafe: jest.fn(async () => (o.fx === undefined ? FX : o.fx)),
  };
  const evidence = {
    readerForCards: jest.fn(async () => {
      if (o.reader === 'broken') throw new Error('tabla ilegible');
      if (o.reader === 'off') return null;
      const r = o.reader;
      return { variant: () => (r ? { buyAnchorUsdCents: r.anchor } : null), product: () => null };
    }),
    signalUnreadable: jest.fn(async () => undefined),
  };
  return { svc: new SupplyPricingService(pricing as never, evidence as never), pricing, evidence };
}
const q = (s: SupplyPricingService) => s.quote('c1', 'holofoil');

describe('§PROVEEDORES-ANCLA §1 — ref, cap y basis', () => {
  it('9: «Apagada»/«Vigilando» ⇒ el crudo, `market`, sin tipo de cambio ni señal', async () => {
    const { svc, pricing, evidence } = build({ reader: 'off' });
    expect(await q(svc)).toEqual({ ref: RAW, cap: RAW, basis: 'market', raw: RAW });
    expect(pricing.fxSnapshotSafe).not.toHaveBeenCalled();
    expect(evidence.signalUnreadable).not.toHaveBeenCalled();
  });

  it('ancla menor que el crudo ⇒ el ancla, `checked`', async () => {
    expect(await q(build({ reader: { anchor: ANCHOR_USD } }).svc)).toEqual({ ref: 14832, cap: 14832, basis: 'checked', raw: RAW });
  });

  it('ancla no menor que el crudo ⇒ el crudo, `market` (nunca sube)', async () => {
    for (const anchor of [4000, 9000]) {
      expect(await q(build({ reader: { anchor } }).svc)).toEqual({ ref: RAW, cap: RAW, basis: 'market', raw: RAW });
    }
  });

  it('información sin ancla ⇒ en pausa: sin ref, tope = crudo, `unchecked`', async () => {
    expect(await q(build({ reader: { anchor: null } }).svc)).toEqual({ ref: null, cap: RAW, basis: 'unchecked', raw: RAW });
  });

  it('10: «Activa» sin fila de evidencia ⇒ como hoy', async () => {
    expect(await q(build({ reader: null }).svc)).toEqual({ ref: RAW, cap: RAW, basis: 'market', raw: RAW });
  });

  it('10: crudo null con ancla ⇒ ref y cap null (precio fijo, como hoy)', async () => {
    for (const reader of [{ anchor: ANCHOR_USD }, { anchor: null }] as const) {
      expect(await q(build({ reader, raw: null }).svc)).toEqual({ ref: null, cap: null, basis: 'market', raw: null });
    }
  });

  it('11: la lectura que lanza ⇒ `unchecked`, con señal y sin error', async () => {
    const { svc, evidence } = build({ reader: 'broken' });
    expect(await q(svc)).toEqual({ ref: null, cap: RAW, basis: 'unchecked', raw: RAW });
    expect(evidence.signalUnreadable).toHaveBeenCalledWith('compra', expect.any(Error));
  });

  it('11: con ancla y sin tipo de cambio ⇒ `unchecked`, con señal', async () => {
    const { svc, evidence } = build({ reader: { anchor: ANCHOR_USD }, fx: null });
    expect(await q(svc)).toEqual({ ref: null, cap: RAW, basis: 'unchecked', raw: RAW });
    expect(evidence.signalUnreadable).toHaveBeenCalledTimes(1);
  });

  it('12: una lista de N filas llama UNA vez a `readerForCards`', async () => {
    const items = ['a', 'b', 'c', 'd'].map((cardId) => ({ cardId, finish: 'holofoil' as const }));
    const rows = build({ reader: { anchor: ANCHOR_USD } });
    const price = await rows.svc.quoteRows(items);
    expect(items.map((i) => price(i).ref)).toEqual([14832, 14832, 14832, 14832]);
    expect(rows.evidence.readerForCards).toHaveBeenCalledTimes(1);
    const batch = build({ reader: { anchor: ANCHOR_USD } });
    await batch.svc.quoteBatch(items);
    expect(batch.evidence.readerForCards).toHaveBeenCalledTimes(1);
  });

  it('el error del tope distingue el precio comprobado del mercado', () => {
    const { svc } = build();
    const codeOf = (fn: () => void) => {
      try {
        fn();
      } catch (e) {
        return (e as { getResponse(): { code?: string; error?: { code: string } } }).getResponse();
      }
      return null;
    };
    expect(JSON.stringify(codeOf(() => svc.assertWithinCap(14833, { cap: 14832, basis: 'checked' })))).toContain('ABOVE_CHECKED_CAP');
    expect(JSON.stringify(codeOf(() => svc.assertWithinCap(74161, { cap: RAW, basis: 'unchecked' })))).toContain('ABOVE_MARKET_CAP');
    expect(codeOf(() => svc.assertWithinCap(14832, { cap: 14832, basis: 'checked' }))).toBeNull();
    expect(codeOf(() => svc.assertWithinCap(99999, { cap: null, basis: 'market' }))).toBeNull();
  });
});

describe('§PROVEEDORES-ANCLA §2 — el acuerdo de la tienda no lleva el tope de hoy', () => {
  it('`capNowCents` solo en la vista de admin, aunque se le pase a la de proveedor', () => {
    const p = { id: 'p1', offerId: 'o1', finish: 'holofoil', qty: 1, agreedUnitCents: 51900, status: 'agreed', units: [], supplier: { id: 's', businessName: 'Tienda' } };
    const card = { id: 'c1', name: 'Carta', number: '1', setId: 's1', set: { name: 'Set' } };
    expect(purchaseView(p as never, card as never, 'admin', 14832)).toMatchObject({ capNowCents: 14832, agreedUnitCents: 51900 });
    expect(purchaseView(p as never, card as never, 'admin')).toMatchObject({ capNowCents: null });
    expect(Object.keys(purchaseView(p as never, card as never, 'supplier', 14832))).not.toContain('capNowCents');
  });
});
