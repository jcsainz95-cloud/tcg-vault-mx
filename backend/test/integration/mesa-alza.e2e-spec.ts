/**
 * mesa-alza.e2e-spec.ts — 💰 §MESA-ALZA «ningún alza se aprueba sin ver la cifra ni por encima del tope de quien atiende»
 * (API_CONTRACT_MESA_ALZA), por HTTP contra Postgres REAL. Propiedad: backend.
 */
import { Prisma } from '@prisma/client';
import { ES, MesaKit, codeOf } from './helpers/mesa-alza-kit';

jest.setTimeout(240_000);

describe('E2E — §MESA-ALZA', () => {
  const k = new MesaKit('ma');
  beforeAll(() => k.setUp());
  afterAll(() => k.tearDown());
  beforeEach(async () => {
    await k.resetDials();
    k.mails.length = 0;
  });

  const reject = (itemId: string, reasonCode = 'not_received') => k.decide('admin', itemId, { decision: 'reject', reasonCode });
  /** Lo que un `403`/`409` de tope o de confirmación responde. */
  const refusedWith = (r: { status: number; body: { error?: { code: string; details?: Record<string, unknown> } } }) => [...codeOf(r), r.body.error?.details];

  /** `pay-spei` sigue frenado: la línea quedó sin veredicto. */
  async function payBlocked(id: string) {
    await k.ok('POST', `/admin/buylist/${id}/verify`, k.tokens.operator);
    const r = await k.h.api('POST', `/admin/buylist/${id}/pay-spei`, { token: k.tokens.admin, json: { speiReference: 'REF-INVENTADA', expectedNetCents: 1 } });
    expect([r.status, (r.body as { error?: { code: string } }).error?.code]).toEqual([422, 'ITEMS_NOT_DECIDED']);
  }

  // ═════════════════════════════ el tope de quien atiende (reglas 1 a 5) ═════════════════════════════
  it('1: PC-S1 — operador, tope 2000, pactado 1667 y llega 450000 ⇒ 403 con sus cifras, 0 escrituras, 0 correos y no se paga', async () => {
    await k.cap(2000);
    const m = await k.received([{ p: 1667, v: 450_000 }, { p: 333 }]);
    const before = await k.photo(m.id);
    const r = await k.approve('operator', m.items[0], ES);
    expect(refusedWith(r)).toEqual([403, 'OVER_OPERATOR_CAP', { itemId: m.items[0], grossCents: 450_333, capCents: 2000, agreedCents: 1667, approveCents: 450_000 }]);
    expect(await k.photo(m.id)).toBe(before);
    await payBlocked(m.id);
  });

  it('4: el bruto igual al tope pasa; un centavo más ⇒ 403', async () => {
    await k.cap(2500);
    const over = await k.received([{ p: 1667, v: 2168 }, { p: 333 }]);
    expect(refusedWith(await k.approve('operator', over.items[0], ES))).toEqual([403, 'OVER_OPERATOR_CAP', { itemId: over.items[0], grossCents: 2501, capCents: 2500, agreedCents: 1667, approveCents: 2168 }]);
    const edge = await k.received([{ p: 1667, v: 2167 }, { p: 333 }]);
    const r = await k.approve('operator', edge.items[0], ES);
    expect([codeOf(r), (await k.line(edge.items[0])).approvedPriceCents]).toEqual([[200, null], 2167]);
  });

  it('5: oferta ya sobre el tope — al pactado, a la baja y el rechazo pasan; un alza ⇒ 403', async () => {
    const m = await k.received([{ p: 100_000 }, { p: 100_000, v: 90_000 }, { p: 100_000, v: 100_001 }, { p: 100_000 }]);
    await k.cap(2000);
    expect(codeOf(await k.approve('operator', m.items[0], { receivedLanguage: 'en' }))).toEqual([200, null]);
    expect(codeOf(await k.approve('operator', m.items[1], ES))).toEqual([200, null]);
    expect((await k.line(m.items[1])).revisionState).toBe('pending');
    expect(codeOf(await k.decide('operator', m.items[3], { decision: 'reject', reasonCode: 'condition_mismatch' }))).toEqual([200, null]);
    const before = await k.photo(m.id);
    const r = await k.approve('operator', m.items[2], ES);
    expect([...codeOf(r), r.body.error?.details?.grossCents]).toEqual([403, 'OVER_OPERATOR_CAP', 400_001]);
    expect(await k.photo(m.id)).toBe(before);
  });

  it('6: rechazar otra carta no abre espacio: con B rechazada, subir A a 150000 ⇒ 403 (bruto 230000)', async () => {
    const m = await k.received([{ p: 70_000, v: 150_000 }, { p: 80_000 }, { p: 1 }]);
    await k.cap(200_000);
    expect(codeOf(await reject(m.items[1], 'condition_mismatch'))).toEqual([200, null]);
    const r = await k.approve('operator', m.items[0], ES);
    expect([...codeOf(r), r.body.error?.details?.grossCents]).toEqual([403, 'OVER_OPERATOR_CAP', 230_001]);
  });

  it('6: alzas de una en una que juntas pasan — la que cruza, 403', async () => {
    const m = await k.received([{ p: 70_000, v: 110_000 }, { p: 80_000, v: 100_000 }]);
    await k.cap(200_000);
    expect(codeOf(await k.approve('operator', m.items[0], ES))).toEqual([200, null]);
    const r = await k.approve('operator', m.items[1], ES);
    expect([...codeOf(r), r.body.error?.details?.grossCents]).toEqual([403, 'OVER_OPERATOR_CAP', 210_000]);
    expect((await k.line(m.items[1])).approvedPriceCents).toBeNull();
  });

  it('7: dos alzas simultáneas que caben solas y no juntas ⇒ siempre una 200 y una 403, 20/20', async () => {
    const m = await k.received([{ p: 70_000, v: 110_000 }, { p: 80_000, v: 120_000 }]);
    await k.cap(200_000);
    const rows = await k.rows(m.id);
    const svc = k.svc as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    const real = svc.assertApprovedPriceWithinCap.bind(k.svc);
    const results: string[] = [];
    for (let round = 0; round < 20; round++) {
      // Las dos llegan juntas a la puerta de su transacción.
      let n = 0;
      let open!: () => void;
      const both = new Promise<void>((res) => (open = res));
      const gate = jest.spyOn(svc, 'assertApprovedPriceWithinCap').mockImplementation(async (...a: unknown[]) => {
        await real(...a);
        if (++n === 2) open();
        await both;
      });
      try {
        const pair = await Promise.all(m.items.map((id) => k.approve('operator', id, ES)));
        results.push(pair.map((r) => r.status).sort().join('+'));
      } finally {
        gate.mockRestore();
      }
      expect((await k.rows(m.id)).filter((r) => r.approvedPriceCents != null)).toHaveLength(1);
      for (const r of rows) {
        await k.h.prisma.sellRequestItem.update({
          where: { id: r.id },
          data: { itemStatus: r.itemStatus, approvedPriceCents: null, receivedVersionSet: false, receivedLanguage: null, receivedBreakdown: Prisma.DbNull },
        });
      }
    }
    expect(results).toEqual(Array(20).fill('200+403'));
  });

  it('8: «No llegó» que llega más cara ⇒ el operador sobre tope, 403 con 0 escrituras', async () => {
    const m = await k.received([{ p: 1667, v: 450_000 }, { p: 333 }]);
    expect(codeOf(await reject(m.items[0]))).toEqual([200, null]);
    await k.cap(2000);
    const before = await k.photo(m.id);
    const r = await k.approve('operator', m.items[0], ES);
    expect([...codeOf(r), r.body.error?.details?.approveCents]).toEqual([403, 'OVER_OPERATOR_CAP', 450_000]);
    expect(await k.photo(m.id)).toBe(before);
  });

  it('8: «No llegó» que llega más barata, sin cambio: queda la baja, sin pagar', async () => {
    const m = await k.received([{ p: 1667, v: 1000 }, { p: 333 }]);
    expect(codeOf(await reject(m.items[0]))).toEqual([200, null]);
    await k.cap(1);
    expect(codeOf(await k.approve('operator', m.items[0], ES))).toEqual([200, null]);
    const l = await k.line(m.items[0]);
    expect([l.itemStatus, l.revisionState, l.revisedPriceCents, l.approvedPriceCents]).toEqual(['ajustada', 'pending', 1000, null]);
  });

  it('10: sin oferta — `approve` y `adjust` con monto sobre lo cotizado y bruto sobre el tope ⇒ 403; repetir lo aprobado por el súper-admin ⇒ 200', async () => {
    const m = await k.unoffered([{ p: 2000 }, { p: 500 }]);
    await k.cap(2500);
    for (const decision of ['approve', 'adjust']) {
      const before = await k.photo(m.id);
      const r = await k.decide('operator', m.items[0], { decision, approvedPriceCents: 3000, receivedLanguage: 'en' });
      expect(refusedWith(r)).toEqual([403, 'OVER_OPERATOR_CAP', { itemId: m.items[0], grossCents: 3500, capCents: 2500, agreedCents: 2000, approveCents: 3000 }]);
      expect(await k.photo(m.id)).toBe(before);
    }
    expect(codeOf(await k.approve('admin', m.items[0], { approvedPriceCents: 3000, receivedLanguage: 'en' }))).toEqual([200, null]);
    const again = await k.approve('operator', m.items[0], { approvedPriceCents: 3000, receivedLanguage: 'en' });
    expect([codeOf(again), (await k.line(m.items[0])).approvedPriceCents]).toEqual([[200, null], 3000]);
  });
});
