/**
 * 🔒 v1.116 C-B16 (unitaria; API_CONTRACT §MKT.G.4 a6, §MKT.H.14 `PI_START`/`PI_START_PAID`; ARCHITECTURE §14.9) — tabla a6
 * «Pagos iniciados → pagados». El `MarketingAnalyticsService` es el REAL; `order.count` lo resuelve un evaluador en memoria del
 * `where` (rango de fechas, `not: null`, `in`) sobre pedidos sembrados, así que una consulta que cuente por `settledAt` o que no
 * exija PaymentIntent da otra cifra. La misma conducta contra Postgres: `test/integration/marketing-a6.e2e-spec.ts`.
 *
 * Semana fija 2026-W41 (lun 5 – dom 11 oct, CDMX). Sembrado: con PI creados DENTRO: pagado, `failed`, `pending`, reembolsado;
 * uno DENTRO sin PI y sin crédito (pagado); uno con PI creado la semana ANTERIOR y pagado en ésta ⇒ «Pagos iniciados» 4, «De esos, pagados» 2,
 * `pct` 50. Cifras iguales con medición `off` y `on`, y sin columnas de consentimiento.
 *
 * §CREDITO-TIENDA §14.1 (criterios 31 y 33): sin PaymentIntent cuenta SOLO el pedido cuyo crédito cubrió todo el total (> 0).
 */
import { MarketingAnalyticsService } from '../src/modules/marketing/marketing-analytics.service';
import { resolveAggregatesPeriod, resolveMarketingPeriod, type MarketingAggregatesDay } from '../src/modules/marketing/marketing-period';
import { MarketingPaidOrdersService } from '../src/modules/marketing/marketing-paid-orders.service';
import type { AggTable } from '../src/modules/marketing/marketing-aggregates.types';
import type { CellPrivacy } from '../src/modules/marketing/small-cells';

const NOW = new Date('2026-10-14T12:00:00.000Z');
const PERIOD = resolveMarketingPeriod({ week: '2026-W41' }, NOW);
/** Mediodía CDMX (UTC−6) del día dado. */
const mx = (ymd: string) => new Date(`${ymd}T18:00:00.000Z`);

interface Row {
  id: string;
  createdAt: Date;
  settledAt: Date | null;
  status: string;
  stripePaymentIntentId: string | null;
  creditAppliedCents?: number;
  totalCents?: number;
  measurementConsentAnalytics: boolean | null;
}

const A6_ORDERS: Row[] = [
  { id: 'in-paid', createdAt: mx('2026-10-06'), settledAt: mx('2026-10-06'), status: 'settled', stripePaymentIntentId: 'pi_1', measurementConsentAnalytics: true },
  { id: 'in-failed', createdAt: mx('2026-10-07'), settledAt: null, status: 'failed', stripePaymentIntentId: 'pi_2', measurementConsentAnalytics: false },
  { id: 'in-pending', createdAt: mx('2026-10-08'), settledAt: null, status: 'pending', stripePaymentIntentId: 'pi_3', measurementConsentAnalytics: null },
  { id: 'in-refunded', createdAt: mx('2026-10-11'), settledAt: mx('2026-10-11'), status: 'refunded', stripePaymentIntentId: 'pi_4', measurementConsentAnalytics: null },
  { id: 'in-no-pi', createdAt: mx('2026-10-09'), settledAt: mx('2026-10-09'), status: 'settled', stripePaymentIntentId: null, measurementConsentAnalytics: true },
  { id: 'prev-paid-now', createdAt: mx('2026-10-04'), settledAt: mx('2026-10-06'), status: 'settled', stripePaymentIntentId: 'pi_5', measurementConsentAnalytics: true },
];

/** Referencia de columna (`prisma.order.fields.totalCents`): en la prueba es un marcador. */
const TOTAL_REF = { column: 'totalCents' };

type Where = Record<string, unknown>;
/** Evaluador del `where`. Un operador que no conozca hace fallar la prueba: nunca se ignora en silencio. */
function matches(row: Record<string, unknown>, where: Where): boolean {
  return Object.entries(where).every(([k, c]) => {
    if (k === 'OR') return (c as Where[]).some((w) => matches(row, w));
    const v = k === 'creditAppliedCents' ? (row[k] ?? 0) : row[k];
    if (c === null || typeof c !== 'object') return v === c;
    return Object.entries(c as Where).every(([op, x]) => {
      if (op === 'not' && x === null) return v !== null;
      if (op === 'in') return (x as string[]).includes(v as string);
      if (op === 'equals') return v === (x === TOTAL_REF ? row.totalCents : x);
      if (op === 'gt') return (v as number) > (x as number);
      if (op !== 'gte' && op !== 'lt' && op !== 'lte') throw new Error(`operador sin evaluar: ${op}`);
      if (!(v instanceof Date)) return false;
      if (op === 'gte') return v >= (x as Date);
      return op === 'lt' ? v < (x as Date) : v <= (x as Date);
    });
  });
}

function build(mode: 'off' | 'on', rows: Row[] = A6_ORDERS) {
  const prisma = {
    order: {
      fields: { totalCents: TOTAL_REF },
      count: jest.fn(async ({ where }: { where: Where }) => rows.filter((r) => matches(r as never, where)).length),
      findMany: jest.fn(async () => []),
    },
    sellRequest: { aggregate: jest.fn(async () => ({ _count: { _all: 0 }, _sum: { quotedTotalCents: 0, payoutNetCents: 0 } })) },
    marketingBannerConsentCounter: { count: jest.fn(async () => 0) },
  };
  const sales = {
    report: jest.fn(async () => {
      const z = { orders: 0, chargedCents: 0, avgTicketCents: null, piecesPerOrder: null };
      return { totals: z, previousTotals: z, comparison: { orders: { diff: 0, pct: null }, chargedCents: { diff: 0, pct: null } } };
    }),
  };
  const annotations = { forPeriod: jest.fn(async () => []) };
  return new MarketingAnalyticsService(prisma as never, sales as never, annotations as never, { mode } as never, undefined);
}

/** Régimen exacto en prueba: cast EXPLÍCITO (D3; solo `panelPrivacy()` lo fabrica en `src/`). */
const ownerExact = (): CellPrivacy => 'exact' as CellPrivacy;
const a6Of = async (svc: MarketingAnalyticsService, privacy: CellPrivacy = 'small_cells'): Promise<AggTable> =>
  (await svc.screen('a', PERIOD, NOW, privacy)).tables.find((t) => t.id === 'a6')!;

describe('C-B16 · a6 «Pagos iniciados → pagados» (cohorte por creación, sin cookies)', () => {
  it.each(['off', 'on'] as const)('medición %s: iniciados 4, de esos pagados 2, 50 %%; medida, de BD, sin MX$', async (mode) => {
    const a6 = await a6Of(build(mode));
    expect(a6).toMatchObject({ id: 'a6', source: 'BD', measured: true });
    expect(a6.rows).toEqual([
      { paso: 'Pagos iniciados', n: 4, pct: null },
      { paso: 'De esos, pagados', n: 2, pct: 50 },
    ]);
    expect(a6.columns.some((c) => c.kind === 'money')).toBe(false);
  });

  it('total aceptado: `small_cells` y `exact` dan las mismas cifras (2 y 4 no se ocultan)', async () => {
    expect((await a6Of(build('off'), ownerExact())).rows).toEqual((await a6Of(build('off'), 'small_cells')).rows);
  });

  it('va justo después de a5 en la pantalla a', async () => {
    const ids = (await build('off').screen('a', PERIOD, NOW, 'small_cells')).tables.map((t) => t.id);
    expect(ids.slice(ids.indexOf('a5'))).toEqual(['a5', 'a6']);
  });

  it('sin columnas de consentimiento: borrarlas no cambia nada', async () => {
    const stripped = A6_ORDERS.map((r) => ({ ...r, measurementConsentAnalytics: null }));
    expect((await a6Of(build('on', stripped))).rows).toEqual((await a6Of(build('on'))).rows);
  });

  it('sin pedidos con PI ni crédito ⇒ 0 y 0 con `pct` null (⛔ nunca NaN)', async () => {
    const a6 = await a6Of(build('off', A6_ORDERS.filter((r) => r.stripePaymentIntentId === null)));
    expect(a6.rows).toEqual([
      { paso: 'Pagos iniciados', n: 0, pct: null },
      { paso: 'De esos, pagados', n: 0, pct: null },
    ]);
  });
});

const NOTE = 'Los MX$ de ventas son el valor de lo vendido, se pague como se pague (también con crédito en tienda); no son el dinero cobrado.';
/** Pedido dentro de la semana, sin PaymentIntent ni crédito salvo lo que se diga. */
const order = (o: Partial<Row>): Row => ({
  id: 'x',
  createdAt: mx('2026-10-06'),
  settledAt: mx('2026-10-06'),
  status: 'settled',
  stripePaymentIntentId: null,
  creditAppliedCents: 0,
  totalCents: 3000,
  measurementConsentAnalytics: null,
  ...o,
});

describe('§CREDITO-TIENDA §14.1 · a6 con crédito en tienda (criterios 31 y 33)', () => {
  it.each([
    ['tarjeta', { stripePaymentIntentId: 'pi_c', totalCents: 1000 }, [1, 1]],
    ['mixto con PaymentIntent', { stripePaymentIntentId: 'pi_m', totalCents: 2000, creditAppliedCents: 500 }, [1, 1]],
    ['100 % crédito pagado', { creditAppliedCents: 3000 }, [1, 1]],
    ['100 % crédito pending', { creditAppliedCents: 3000, status: 'pending', settledAt: null }, [1, 0]],
    ['100 % crédito failed', { creditAppliedCents: 3000, status: 'failed', settledAt: null }, [1, 0]],
    ['mixto SIN PaymentIntent', { creditAppliedCents: 500, status: 'failed', settledAt: null }, [0, 0]],
    ['sin PaymentIntent y crédito 0', {}, [0, 0]],
    ['total 0 y crédito 0', { totalCents: 0 }, [0, 0]],
  ] as [string, Partial<Row>, number[]][])('%s', async (_n, o, expected) => {
    expect((await a6Of(build('off', [order(o)]))).rows.map((r) => r.n)).toEqual(expected);
  });

  it('criterio 31: tarjeta 1000, mixto 2000 (crédito 500) y 100 %% crédito 3000 ⇒ 3 y 3 (100 %%)', async () => {
    const rows = [
      order({ id: 'card', stripePaymentIntentId: 'pi_c', totalCents: 1000 }),
      order({ id: 'mix', stripePaymentIntentId: 'pi_m', totalCents: 2000, creditAppliedCents: 500 }),
      order({ id: 'credit', creditAppliedCents: 3000 }),
    ];
    expect((await a6Of(build('off', rows))).rows).toEqual([
      { paso: 'Pagos iniciados', n: 3, pct: null },
      { paso: 'De esos, pagados', n: 3, pct: 100 },
    ]);
  });

  it('la nota de a6 es la literal del contrato', async () => {
    expect((await a6Of(build('off', []))).notes).toEqual([
      'Pedidos creados en el periodo que llegaron a pagar (pulsaron PAGAR: se abrió el pago o el crédito en tienda cubrió todo el total); «De esos, pagados»: los mismos pedidos que ya se pagaron, aunque sea después del periodo. Todos los compradores, sin cookies.',
    ]);
  });
});

describe('§CREDITO-TIENDA §14.2 y §14.4 · notas constantes (criterio 34)', () => {
  it.each([
    ['sin pedidos', [] as Row[]],
    ['con un pedido en crédito', [order({ creditAppliedCents: 3000 })]],
  ])('%s: a1 y a2 terminan en la nota de monto y a3 explica qué es «pagado»', async (_n, rows) => {
    const s = await build('off', rows).screen('a', PERIOD, NOW, 'small_cells');
    const notesOf = (id: string) => s.tables.find((t) => t.id === id)!.notes!;
    expect(notesOf('a1')).toHaveLength(3);
    expect(notesOf('a1')[2]).toBe(NOTE);
    expect(notesOf('a2')).toEqual([NOTE]);
    expect(notesOf('a3')[0]).toBe(
      '«MX$ ofertado» = suma de lo cotizado al enviar; «pagado» = valor neto de las solicitudes pagadas en el periodo, por transferencia o en crédito en tienda (con su extra); no es solo dinero que salió de caja.',
    );
    for (const id of ['a3', 'a6']) expect(notesOf(id)).not.toContain(NOTE);
    expect(s.notes).not.toContain(NOTE);
  });

  const day = (screen: 'a' | 'f') => resolveAggregatesPeriod({ day: '2026-10-06' }, screen, NOW) as MarketingAggregatesDay;

  it('day, pantalla a: la nota va al final de las de la respuesta y las tablas siguen sin `notes`', async () => {
    const s = await build('off').screen('a', day('a'), NOW, 'small_cells');
    expect(s.notes).toHaveLength(2);
    expect(s.notes![1]).toBe(NOTE);
    for (const t of s.tables) expect(t.notes).toBeUndefined();
  });

  it('day, pantalla f (sin montos): sin cambio', async () => {
    const s = await build('off').screen('f', day('f'), NOW, 'small_cells');
    expect(s.notes).toHaveLength(1);
    expect(s.notes).not.toContain(NOTE);
  });
});

describe('§CREDITO-TIENDA §14.3 · paid-orders `amountBasis` (criterio 34)', () => {
  it.each([
    ['sin medición', false, [] as number[]],
    ['sin pedidos', true, [] as number[]],
    ['con pedidos', true, [1000, 2000, 3000]],
  ])('%s ⇒ `sale_value`', async (_n, measured, totals) => {
    const paid = { firstUtmSource: 'instagram', firstUtmMedium: 'paid', firstUtmContent: 'x', visitUtmSource: null, visitUtmMedium: null, visitUtmContent: null, visitReferrer: null };
    const prisma = { order: { findMany: jest.fn(async () => totals.map((totalCents) => ({ ...paid, totalCents }))) } };
    const analytics = { originMeasured: jest.fn(async () => measured) };
    const r = await new MarketingPaidOrdersService(prisma as never, analytics as never).report(PERIOD as never);
    expect(r.amountBasis).toBe('sale_value');
    expect(r.totals.collectedCents).toBe(totals.reduce((n, c) => n + c, 0));
  });
});
