/**
 * §REPORTES-A (RA-5, RA-9) — prorrateo exacto por día: mes completo = monto exacto; Σ de CUALQUIER partición = la suma (0 centavos);
 * gastos fijos: un cambio de monto no altera meses pasados; archivado; rótulos del servidor.
 */
import { dayCostCents, daysInMonth, monthsOfRange, prorateRange, spanCostCents } from '../src/modules/admin/reports-a/proration';
import { FIXED_COSTS_LABEL_ES, FixedCostModel, type FixedCostConceptRow } from '../src/modules/admin/reports-a/fixed-costs-model';

/** PRNG determinista (mulberry32). */
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const addDay = (ymd: string, n: number) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) + n)).toISOString().slice(0, 10);

describe('proration (RA-5/RA-9)', () => {
  it('días por mes (bisiesto incluido)', () => {
    expect(daysInMonth('2028-02')).toBe(29);
    expect(daysInMonth('2027-02')).toBe(28);
    expect(daysInMonth('2026-12')).toBe(31);
  });

  it('mes completo = monto EXACTO para 400 montos y los 12 meses', () => {
    const r = rng(7);
    for (let i = 0; i < 400; i++) {
      const m = Math.floor(r() * 5_000_000_00);
      const ym = `2026-${String((i % 12) + 1).padStart(2, '0')}`;
      const n = daysInMonth(ym);
      expect(prorateRange(`${ym}-01`, `${ym}-${String(n).padStart(2, '0')}`, () => m)).toBe(m);
    }
  });

  it('el costo del día d suma el tramo: Σ días = spanCostCents', () => {
    const m = 123457;
    let acc = 0;
    for (let d = 1; d <= 31; d++) acc += dayCostCents(m, d, 31);
    expect(acc).toBe(m);
    expect(spanCostCents(m, 5, 17, 31)).toBe(Array.from({ length: 13 }, (_, i) => dayCostCents(m, 5 + i, 31)).reduce((a, b) => a + b, 0));
  });

  it('Σ de cualquier partición de un rango = el rango entero (N = 300 rangos × particiones al azar, 0 centavos)', () => {
    const r = rng(42);
    for (let i = 0; i < 300; i++) {
      const start = addDay('2026-01-01', Math.floor(r() * 700));
      const len = 1 + Math.floor(r() * 120);
      const end = addDay(start, len - 1);
      // monto distinto por mes (cambia con el mes): determinista por `ym`
      const monthly = (ym: string) => 1000 + ((+ym.slice(0, 4) * 31 + +ym.slice(5, 7) * 7919) % 90_000_00);
      const whole = prorateRange(start, end, monthly);
      // parte en 1..4 cortes
      const cuts = Array.from({ length: Math.floor(r() * 4) }, () => 1 + Math.floor(r() * (len - 1))).sort((a, b) => a - b);
      let from = start;
      let sum = 0;
      for (const c of [...cuts, len]) {
        const to = addDay(start, c - 1);
        if (to >= from) {
          sum += prorateRange(from, to, monthly);
          from = addDay(to, 1);
        }
      }
      expect(sum).toBe(whole);
    }
  });

  it('trimestre, semestre y año completos = suma EXACTA de sus meses', () => {
    const monthly = () => 99_999;
    expect(prorateRange('2026-01-01', '2026-03-31', monthly)).toBe(3 * 99_999);
    expect(prorateRange('2026-01-01', '2026-06-30', monthly)).toBe(6 * 99_999);
    expect(prorateRange('2026-01-01', '2026-12-31', monthly)).toBe(12 * 99_999);
  });

  it('monthsOfRange cruza el año', () => {
    expect(monthsOfRange('2026-11-15', '2027-02-01')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });
});

const concept = (id: string, amounts: [string, number][], archivedMonth: string | null = null): FixedCostConceptRow => ({
  id,
  name: id,
  presetKey: null,
  archivedMonth,
  amounts: amounts.map(([month, monthlyCents]) => ({ month, monthlyCents })),
});

describe('FixedCostModel (RA-9)', () => {
  it('monto del mes = última fila con effectiveMonth <= mes; 0 sin fila', () => {
    const c = concept('a', [['2026-03', 1000], ['2026-07', 2000]]);
    expect(FixedCostModel.monthlyOf(c, '2026-02')).toBe(0);
    expect(FixedCostModel.monthlyOf(c, '2026-03')).toBe(1000);
    expect(FixedCostModel.monthlyOf(c, '2026-06')).toBe(1000);
    expect(FixedCostModel.monthlyOf(c, '2026-07')).toBe(2000);
    expect(FixedCostModel.monthlyOf(c, '2027-01')).toBe(2000);
  });

  it('un cambio de monto NO altera meses pasados', () => {
    const before = new FixedCostModel([concept('a', [['2026-03', 1000]])]);
    const after = new FixedCostModel([concept('a', [['2026-03', 1000], ['2026-09', 5000]])]);
    expect(after.centsFor('2026-03-01', '2026-08-31')).toBe(before.centsFor('2026-03-01', '2026-08-31'));
    expect(after.centsFor('2026-09-01', '2026-09-30')).toBe(5000);
  });

  it('archivado deja de contar desde SU mes y conserva la historia anterior', () => {
    const m = new FixedCostModel([concept('a', [['2026-01', 1000]], '2026-06')]);
    expect(m.centsFor('2026-01-01', '2026-05-31')).toBe(5000);
    expect(m.centsFor('2026-06-01', '2026-12-31')).toBe(0);
    expect(m.summary('2026-12-31')).toMatchObject({ concepts: 0 });
    expect(m.summary('2026-04-30')).toMatchObject({ configured: 1, concepts: 1 });
  });

  it('mes de archivado: summary lo excluye en SU mes y lo cuenta el mes anterior', () => {
    const m = new FixedCostModel([concept('a', [['2026-01', 1000]], '2026-06')]);
    expect(m.summary('2026-06-30')).toMatchObject({ concepts: 0 });
    expect(m.summary('2026-05-31')).toMatchObject({ concepts: 1 });
  });

  it('los rótulos: configured=0 «antes»; missing=0 «Resultado»; missing>0 «parcial» (N ≥ 200 combinaciones)', () => {
    for (let conf = 0; conf < 15; conf++) {
      for (let miss = 0; miss < 15; miss++) {
        const rows = [
          ...Array.from({ length: conf }, (_, i) => concept(`c${i}`, [['2026-01', 100]])),
          ...Array.from({ length: miss }, (_, i) => concept(`m${i}`, [])),
        ];
        const s = new FixedCostModel(rows).summary('2026-06-30');
        expect(s).toMatchObject({ configured: conf, missingCount: miss, concepts: conf + miss });
        expect(s.labelKey).toBe(conf === 0 ? 'beforeFixed' : miss === 0 ? 'result' : 'partial');
      }
    }
    expect(FIXED_COSTS_LABEL_ES.partial(3)).toBe('Resultado (parcial: faltan 3 gastos fijos por capturar)');
    expect(FIXED_COSTS_LABEL_ES.beforeFixed).toBe('Resultado antes de gastos fijos');
    expect(FIXED_COSTS_LABEL_ES.result).toBe('Resultado');
  });

  it('byConcept suma = centsFor y un concepto sin monto cuenta 0', () => {
    const m = new FixedCostModel([concept('a', [['2026-01', 31_000]]), concept('b', [])]);
    const by = m.byConcept('2026-01-10', '2026-02-20');
    expect(by.map((c) => c.cents).reduce((x, y) => x + y, 0)).toBe(m.centsFor('2026-01-10', '2026-02-20'));
    expect(by.find((c) => c.id === 'b')?.cents).toBe(0);
  });
});
