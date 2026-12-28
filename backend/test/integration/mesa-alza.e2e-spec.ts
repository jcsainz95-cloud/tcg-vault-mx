/**
 * mesa-alza.e2e-spec.ts — 💰 §MESA-ALZA «ningún alza se aprueba sin ver la cifra ni por encima del tope de quien atiende»
 * (API_CONTRACT_MESA_ALZA), por HTTP contra Postgres REAL. Propiedad: backend.
 */
import { Prisma } from '@prisma/client';
import { ES, HUGE, MesaKit, codeOf } from './helpers/mesa-alza-kit';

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
    const r = await k.approve('operator', edge.items[0], { ...ES, expectedApprovedCents: 2167 });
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
    expect(codeOf(await k.approve('operator', m.items[0], { ...ES, expectedApprovedCents: 110_000 }))).toEqual([200, null]);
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
        const pair = await Promise.all(m.items.map((id, i) => k.approve('operator', id, { ...ES, expectedApprovedCents: [110_000, 120_000][i] })));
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

  // ═════════════════════════════ la confirmación de la cifra (regla 6) ═════════════════════════════
  it.each(['off', 'shadow', 'on'])('2 (`%s`): súper-admin sin la cifra o con otra ⇒ 409 con el neto y 0 escrituras; con la cifra ⇒ 200 `aprobada`', async (mode) => {
    await k.cap(2000);
    const m = await k.received([{ p: 1667, v: 450_000 }, { p: 333 }]);
    await k.h.prisma.sellRequest.update({ where: { id: m.id }, data: { offerShippingFeeCents: 100 } });
    await k.dial('price_evidence_mode', mode);
    const before = await k.photo(m.id);
    const details = { itemId: m.items[0], agreedCents: 1667, approveCents: 450_000, payout: { grossCents: 450_333, shippingFeeCents: 100, netCents: 450_233 }, ineMissing: null, overRequestCap: null };
    // Ausente, otro número y `null`. (Con oferta, mandar `approvedPriceCents` es `422 OFFER_PRICE_IMMUTABLE`: no hay forma de eximirse.)
    for (const extra of [{}, { expectedApprovedCents: 449_999 }, { expectedApprovedCents: null }]) {
      expect(refusedWith(await k.approve('admin', m.items[0], { ...ES, ...extra }))).toEqual([409, 'PRICE_INCREASE_NOT_CONFIRMED', details]);
    }
    expect(await k.photo(m.id)).toBe(before);
    const r = await k.approve('admin', m.items[0], { ...ES, expectedApprovedCents: 450_000 });
    expect([codeOf(r), r.body.itemStatus, (await k.line(m.items[0])).approvedPriceCents]).toEqual([[200, null], 'aprobada', 450_000]);
  });

  it('3: tope 150000, pactado 2080, llega 30000 — el operador recibe el 409 y luego 200; repetirlo ya no pide la cifra', async () => {
    await k.cap(150_000);
    const m = await k.received([{ p: 2080, v: 30_000 }, { p: 500 }]);
    const r = await k.approve('operator', m.items[0], ES);
    expect([...codeOf(r), r.body.error?.details?.approveCents]).toEqual([409, 'PRICE_INCREASE_NOT_CONFIRMED', 30_000]);
    expect((await k.line(m.items[0])).approvedPriceCents).toBeNull();
    expect(codeOf(await k.approve('operator', m.items[0], { ...ES, expectedApprovedCents: 30_000 }))).toEqual([200, null]);
    expect(codeOf(await k.approve('operator', m.items[0], ES))).toEqual([200, null]);
    expect((await k.line(m.items[0])).approvedPriceCents).toBe(30_000);
  });

  it('8: «No llegó» que llega más cara ⇒ súper-admin 409 sin escribir y 200 con la cifra', async () => {
    const m = await k.received([{ p: 1667, v: 450_000 }, { p: 333 }]);
    expect(codeOf(await reject(m.items[0]))).toEqual([200, null]);
    const before = await k.photo(m.id);
    for (const extra of [{}, { expectedApprovedCents: 1667 }]) {
      expect(codeOf(await k.approve('admin', m.items[0], { ...ES, ...extra }))).toEqual([409, 'PRICE_INCREASE_NOT_CONFIRMED']);
    }
    expect(await k.photo(m.id)).toBe(before);
    expect(codeOf(await k.approve('admin', m.items[0], { ...ES, expectedApprovedCents: 450_000 }))).toEqual([200, null]);
    expect((await k.line(m.items[0])).approvedPriceCents).toBe(450_000);
  });

  // ═════════════════════════════ con la carrera (regla 10) ═════════════════════════════
  /** Ejecuta `act`; cuando ya leyó la línea y todavía no abre su transacción, ejecuta `meanwhile`. */
  async function between<T>(act: () => Promise<T>, meanwhile: () => Promise<unknown>): Promise<T> {
    const svc = k.svc as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    const real = svc.assertApprovedPriceWithinCap.bind(k.svc);
    let fired = false;
    const gate = jest.spyOn(svc, 'assertApprovedPriceWithinCap').mockImplementation(async (...a: unknown[]) => {
      await real(...a);
      if (!fired) {
        fired = true;
        await meanwhile();
      }
    });
    try {
      return await act();
    } finally {
      gate.mockRestore();
    }
  }

  it.each([
    ['con la cifra', 'admin', { expectedApprovedCents: 450_000 }, undefined],
    ['sin la cifra', 'admin', {}, undefined],
    ['de operador sobre tope', 'operator', { expectedApprovedCents: 450_000 }, 2000],
  ] as const)('15: un alza lee, «Bajar precio» cambia la línea, el `approve` escribe (%s) ⇒ 409 `CONCURRENT_UPDATE`, línea intacta', async (_n, who, body, cap) => {
    const m = await k.shipped([{ p: 1667, v: 450_000 }, { p: 333 }]);
    await k.ok('POST', `/admin/buylist/${m.id}/receive`, k.tokens.admin, { items: [{ itemId: m.items[0], receivedLanguage: 'es' }] });
    if (cap != null) await k.cap(cap);
    let after = '';
    let mails = 0;
    const r = await between(
      () => k.approve(who, m.items[0], body),
      async () => {
        await k.ok('POST', `/admin/buylist/items/${m.items[0]}/revise-price`, k.tokens.admin, { revisedPriceCents: 1000, reasonCode: 'other', note: 'llego marcada' });
        after = JSON.stringify(await k.line(m.items[0]));
        mails = k.mails.length;
      },
    );
    expect(codeOf(r)).toEqual([409, 'CONFLICT']);
    expect(r.body.error?.details?.reason).toBe('CONCURRENT_UPDATE');
    expect([JSON.stringify(await k.line(m.items[0])), k.mails.length]).toEqual([after, mails]);
  });

  it('16(a): toda 200 en alza guarda exactamente la cifra confirmada', async () => {
    const m = await k.received([{ p: 1667, v: 2000 }, { p: 70_000, v: 70_001 }, { p: 2080, v: 30_000 }]);
    for (const [i, cents] of [2000, 70_001, 30_000].entries()) {
      expect(codeOf(await k.approve('admin', m.items[i], { ...ES, expectedApprovedCents: cents }))).toEqual([200, null]);
      expect((await k.line(m.items[i])).approvedPriceCents).toBe(cents);
    }
    expect((await k.request(m.id)).approvedTotalCents).toBe(102_001);
  });

  it('16(b): sin oferta — el operador repite 4000, el súper-admin la deja antes en 3000 ⇒ 403 (ya es un alza)', async () => {
    const m = await k.unoffered([{ p: 2000 }, { p: 500 }]);
    const en = { receivedLanguage: 'en' };
    expect(codeOf(await k.approve('admin', m.items[0], { ...en, approvedPriceCents: 4000 }))).toEqual([200, null]);
    await k.cap(2500);
    const r = await between(
      () => k.approve('operator', m.items[0], { ...en, approvedPriceCents: 4000 }),
      async () => expect(codeOf(await k.approve('admin', m.items[0], { ...en, approvedPriceCents: 3000 }))).toEqual([200, null]),
    );
    expect([...codeOf(r), r.body.error?.details?.approveCents]).toEqual([403, 'OVER_OPERATOR_CAP', 4000]);
    expect((await k.line(m.items[0])).approvedPriceCents).toBe(3000);
  });

  // ═════════════════════════════ recibir con versiones (regla 4) ═════════════════════════════
  const receive = (who: 'operator' | 'admin', id: string, items: string[]) =>
    k.h.api<{ error?: { code: string; details?: Record<string, unknown> } }>('POST', `/admin/buylist/${id}/receive`, { token: k.tokens[who], json: { items: items.map((itemId) => ({ itemId, receivedLanguage: 'es' })) } });
  const twoHigher = async () => {
    const m = await k.shipped([{ p: 70_000, v: 110_000 }, { p: 80_000, v: 100_000 }]);
    await k.cap(200_000);
    return m;
  };

  it('9(a): un `receive` con las dos — cada una cabe sola, juntas no ⇒ 403, sin transición, versiones ni correo', async () => {
    const m = await twoHigher();
    const before = await k.photo(m.id);
    const r = await receive('operator', m.id, m.items);
    expect(refusedWith(r)).toEqual([403, 'OVER_OPERATOR_CAP', { itemId: m.items[0], grossCents: 210_000, capCents: 200_000, agreedCents: 70_000, approveCents: 110_000 }]);
    expect(await k.photo(m.id)).toBe(before);
    expect((await k.request(m.id)).status).toBe('en_transito');
    // El súper-admin no tiene tope y al recibir no se le pide confirmar nada.
    expect(codeOf(await receive('admin', m.id, m.items))).toEqual([200, null]);
  });

  it('9(b): `receive` solo de A ⇒ 200; después aprobar B con su versión ⇒ 403 (la versión escrita de A cuenta)', async () => {
    const m = await twoHigher();
    expect(codeOf(await receive('operator', m.id, [m.items[0]]))).toEqual([200, null]);
    const r = await k.approve('operator', m.items[1], ES);
    expect([...codeOf(r), r.body.error?.details?.grossCents]).toEqual([403, 'OVER_OPERATOR_CAP', 210_000]);
    expect((await k.line(m.items[1])).approvedPriceCents).toBeNull();
  });

  it('9 × 7: `receive` de A contra `approve` de B a la vez ⇒ siempre una 200 y una 403, 20/20', async () => {
    const m = await k.received([{ p: 70_000, v: 110_000 }, { p: 80_000, v: 120_000 }]);
    await k.cap(200_000);
    const rows = await k.rows(m.id);
    const results: string[] = [];
    for (let round = 0; round < 20; round++) {
      const both = [
        () => receive('operator', m.id, [m.items[0]]),
        () => k.approve('operator', m.items[1], { ...ES, expectedApprovedCents: 120_000 }),
      ];
      // Se alterna cuál sale primero.
      const pair = await Promise.all((round % 2 ? [...both].reverse() : both).map((act) => act()));
      results.push(pair.map((r) => r.status).sort().join('+'));
      for (const r of rows) {
        await k.h.prisma.sellRequestItem.update({
          where: { id: r.id },
          data: { itemStatus: r.itemStatus, approvedPriceCents: null, receivedVersionSet: false, receivedLanguage: null, receivedBreakdown: Prisma.DbNull },
        });
      }
    }
    expect(results).toEqual(Array(20).fill('200+403'));
  });

  it('9: recibir sin nada que suba no mira el tope, aunque la oferta ya lo pase', async () => {
    const m = await k.shipped([{ p: 100_000, v: 90_000 }, { p: 100_000 }]);
    await k.cap(2000);
    expect(codeOf(await receive('operator', m.id, m.items.slice(0, 1)))).toEqual([200, null]);
    expect((await k.line(m.items[0])).revisionState).toBe('pending');
  });

  // ═════════════════════════════ bitácora (criterios 11 y 18) ═════════════════════════════
  const lastAudit = async (itemId: string, action: string) =>
    (await k.h.prisma.auditLog.findFirstOrThrow({ where: { entityId: itemId, action }, orderBy: { createdAt: 'desc' } })).after;
  const base = (m: { id: string }, over: Record<string, unknown>) => ({
    sellRequestId: m.id, itemStatus: 'aprobada', declaredKey: 'en', receivedKey: null, offeredPriceCents: 1667, quotedPriceCents: 1667,
    approvedPriceCents: 1667, revisedPriceCents: null, increaseCents: 0, requestGrossCents: null, operatorCapCents: null, requestCapCents: null, overRequestCap: null, ...over,
  });

  it('11: al pactado y en alza, `after` lleva lo GUARDADO', async () => {
    await k.cap(600_000);
    const m = await k.received([{ p: 1667 }, { p: 1667, v: 450_000 }]);
    expect(codeOf(await k.approve('operator', m.items[0], { receivedLanguage: 'en' }))).toEqual([200, null]);
    expect(await lastAudit(m.items[0], 'buylist.item.approve')).toEqual(base(m, { receivedKey: 'en' }));
    expect(codeOf(await k.approve('admin', m.items[1], { ...ES, expectedApprovedCents: 450_000 }))).toEqual([200, null]);
    expect(await lastAudit(m.items[1], 'buylist.item.approve')).toEqual(
      base(m, { receivedKey: 'es', approvedPriceCents: 450_000, increaseCents: 448_333, requestGrossCents: 451_667, operatorCapCents: 600_000, requestCapCents: HUGE, overRequestCap: false }),
    );
  });

  it('11: `adjust` sin oferta, en alza', async () => {
    await k.cap(600_000);
    const m = await k.unoffered([{ p: 2000 }, { p: 500 }]);
    expect(codeOf(await k.decide('operator', m.items[0], { decision: 'adjust', approvedPriceCents: 3000, receivedLanguage: 'en' }))).toEqual([200, null]);
    expect(await lastAudit(m.items[0], 'buylist.item.adjust')).toEqual(
      base(m, { itemStatus: 'ajustada', receivedKey: 'en', offeredPriceCents: null, quotedPriceCents: 2000, approvedPriceCents: 3000, increaseCents: 1000, requestGrossCents: 3500, operatorCapCents: 600_000, requestCapCents: HUGE, overRequestCap: false }),
    );
  });

  it.each([
    ['reaparecida que vale menos (reabre como baja)', true],
    ['llega una versión que vale menos (baja automática)', false],
  ])('11 (MV-S9): %s ⇒ `after` no queda vacío', async (_n, reappeared) => {
    const m = await k.received([{ p: 1667, v: 1000 }, { p: 333 }]);
    if (reappeared) expect(codeOf(await reject(m.items[0]))).toEqual([200, null]);
    expect(codeOf(await k.approve('operator', m.items[0], ES))).toEqual([200, null]);
    expect(await lastAudit(m.items[0], 'buylist.item.approve')).toEqual(base(m, { itemStatus: 'ajustada', receivedKey: 'es', approvedPriceCents: null, revisedPriceCents: 1000 }));
  });

  it('11: solo se escribe la versión de una línea ya aprobada ⇒ también con sus claves', async () => {
    await k.dial('buylist_spanish_enabled', false);
    const m = await k.received([{ p: 1667 }, { p: 333 }]);
    expect(codeOf(await k.approve('operator', m.items[0]))).toEqual([200, null]);
    await k.dial('buylist_spanish_enabled', true);
    expect(codeOf(await k.approve('operator', m.items[0], { receivedLanguage: 'en' }))).toEqual([200, null]);
    expect((await k.line(m.items[0])).receivedVersionSet).toBe(true);
    expect(await lastAudit(m.items[0], 'buylist.item.approve')).toEqual(base(m, { receivedKey: 'en' }));
  });

  const revise = (itemId: string, json: Record<string, unknown>) =>
    k.h.api<{ error?: { code: string } }>('POST', `/admin/buylist/items/${itemId}/revise-price`, { token: k.tokens.operator, json });

  it('18: «Bajar precio» a mano enviando `condition_mismatch` ⇒ la bitácora dice `version_mismatch` y el monto de la línea; repetirlo, igual', async () => {
    const m = await k.received([{ p: 1667 }, { p: 333 }]);
    await k.h.prisma.sellRequestItem.update({ where: { id: m.items[0] }, data: { versionOffers: { en: 1667, es: null } } });
    await k.dial('price_evidence_mode', 'on'); // la salida a mano solo existe en «Activa»
    const body = { revisedPriceCents: 900, reasonCode: 'condition_mismatch', receivedLanguage: 'es', manualPrice: true };
    for (const round of [1, 2]) {
      expect([round, ...codeOf(await revise(m.items[0], body))]).toEqual([round, 200, null]);
      expect((await k.line(m.items[0])).revisionReasonCode).toBe('version_mismatch');
      expect(await lastAudit(m.items[0], 'buylist.item.revise_price')).toEqual({ revisedPriceCents: 900, reasonCode: 'version_mismatch', receivedLanguage: 'es' });
    }
  });

  it('18: la reaparecida vuelta a proponer a mano también anota lo guardado', async () => {
    const m = await k.received([{ p: 1667 }, { p: 333 }]);
    await k.h.prisma.sellRequestItem.update({ where: { id: m.items[0] }, data: { versionOffers: { en: 1667, es: null } } });
    await k.dial('price_evidence_mode', 'on'); // la salida a mano solo existe en «Activa»
    expect(codeOf(await reject(m.items[0]))).toEqual([200, null]);
    expect(codeOf(await revise(m.items[0], { revisedPriceCents: 900, reasonCode: 'condition_mismatch', receivedLanguage: 'es', manualPrice: true }))).toEqual([200, null]);
    expect(await lastAudit(m.items[0], 'buylist.item.revise_price')).toEqual({ revisedPriceCents: 900, reasonCode: 'version_mismatch', receivedLanguage: 'es' });
  });

  // ═════════════════════════════ la baja que la persona vio (criterio 17) ═════════════════════════════
  const en = { receivedLanguage: 'en' };
  const propose = async (itemId: string, cents: number, reasonCode = 'other') => {
    await k.ok('POST', `/admin/buylist/items/${itemId}/revise-price`, k.tokens.operator, { revisedPriceCents: cents, reasonCode, note: 'llego marcada', ...en });
    return (await k.line(itemId)).revisionProposedAt!.toISOString();
  };
  const liveBaja = async () => {
    const m = await k.received([{ p: 1667 }, { p: 333 }]);
    const at = await propose(m.items[0], 1000);
    return { ...m, item: m.items[0], at };
  };
  const stale = async (itemId: string, id: string, at: string | null) => {
    const before = await k.photo(id);
    const r = await k.approve('operator', itemId, { ...en, expectedRevisionProposedAt: at });
    expect([...codeOf(r), r.body.error?.details?.reason]).toEqual([409, 'CONFLICT', 'CONCURRENT_UPDATE']);
    expect(await k.photo(id)).toBe(before);
    expect((await k.line(itemId)).revisionState).not.toBe('cancelled');
  };

  it('17: `null` con baja viva ⇒ 409; la fecha vigente ⇒ 200 y repetirlo ⇒ 200; sin el campo, como antes', async () => {
    const s = await liveBaja();
    await stale(s.item, s.id, null);
    for (const round of [1, 2]) {
      expect([round, ...codeOf(await k.approve('operator', s.item, { ...en, expectedRevisionProposedAt: s.at }))]).toEqual([round, 200, null]);
    }
    const l = await k.line(s.item);
    expect([l.itemStatus, l.revisionState, l.approvedPriceCents]).toEqual(['aprobada', 'cancelled', 1667]);
    const old = await liveBaja();
    expect(codeOf(await k.approve('operator', old.item, en))).toEqual([200, null]);
    // Sin baja a la vista y sin baja en la línea: se aprueba.
    const clean = await k.received([{ p: 1667 }, { p: 333 }]);
    expect(codeOf(await k.approve('operator', clean.items[0], { ...en, expectedRevisionProposedAt: null }))).toEqual([200, null]);
  });

  it.each([
    ['solo el monto', 900, 'other'],
    ['solo el motivo', 1000, 'condition_mismatch'],
  ])('17: otro cambia %s de la baja (sin cruce) ⇒ la fecha vieja es 409 y la baja sigue viva', async (_n, cents, reason) => {
    const s = await liveBaja();
    // Mismo monto y otro motivo: el retorno idempotente no reescribe, así que se re-propone pasando por otro monto.
    if (cents === 1000) await propose(s.item, 999);
    await propose(s.item, cents, reason);
    await stale(s.item, s.id, s.at);
  });

  it('17: baja ya aceptada y fecha vieja ⇒ 409', async () => {
    const s = await liveBaja();
    await propose(s.item, 900);
    await k.ok('POST', `/buylist/requests/${s.id}/items/${s.item}/revision-response`, k.tokens.customer, { decision: 'accept', expectedRevisedPriceCents: 900 });
    const before = await k.photo(s.id);
    const r = await k.approve('operator', s.item, { ...en, expectedRevisionProposedAt: s.at });
    expect([...codeOf(r), r.body.error?.details?.reason]).toEqual([409, 'CONFLICT', 'CONCURRENT_UPDATE']);
    expect(await k.photo(s.id)).toBe(before);
  });

  it('17: cruce — entre la lectura y la escritura la baja se vuelve a proponer con el mismo monto y motivo ⇒ 409 y sigue viva', async () => {
    const s = await liveBaja();
    let after = '';
    const r = await between(
      () => k.approve('operator', s.item, { ...en, expectedRevisionProposedAt: s.at }),
      async () => {
        await propose(s.item, 900);
        await propose(s.item, 1000);
        after = JSON.stringify(await k.line(s.item));
      },
    );
    expect([...codeOf(r), r.body.error?.details?.reason]).toEqual([409, 'CONFLICT', 'CONCURRENT_UPDATE']);
    expect(JSON.stringify(await k.line(s.item))).toBe(after);
  });

  it('17: una fecha que no es fecha ⇒ 400 y nada escrito', async () => {
    const s = await liveBaja();
    const before = await k.photo(s.id);
    expect(codeOf(await k.approve('operator', s.item, { ...en, expectedRevisionProposedAt: 'ayer' }))).toEqual([400, 'VALIDATION_ERROR']);
    expect(await k.photo(s.id)).toBe(before);
  });
});
