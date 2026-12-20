/**
 * price-evidence.spec.ts — §PRECIO-EVIDENCIA (PE-2/4/5/6/7/8/14), reglas PURAS con las cifras reales medidas (centavos USD).
 * Datos mínimos congelados (sin respuestas crudas de PPT): Umbreon H29, Gyarados LC (holofoil y reverse), Mewtwo `pgo-31`.
 */
import {
  brakeDecision,
  buyAnchor,
  classifyLocal,
  effectiveClass,
  requiredSales,
  emittedReference,
  fuseTripped,
  isBigChange,
  memoryHolds,
  parsePptEvidence,
  salesFromHistory,
  sellOwnAnchor,
  summarizeSales,
  usableMid,
  verdictFromSales,
} from './price-evidence';

const UMBREON = { marketCents: 385_000, lowCents: 74_940, midCents: 74_940, highCents: 74_940 };
const GYARADOS_HOLO = { marketCents: 5_148, lowCents: 3_608, midCents: 7_480, highCents: 30_100 };
const GYARADOS_REVERSE = { marketCents: 52_289, lowCents: 199_900, midCents: 219_999, highCents: 299_900 };
const MEWTWO = { marketCents: 790, lowCents: 500, midCents: 926, highCents: 19_999 };

describe('PE-2 clase local (0 créditos)', () => {
  it('Umbreon H29 holofoil: market 3850 > 1.5 × high 749.40 ⇒ sospechosa', () => {
    expect(classifyLocal(UMBREON)).toBe('sospechosa');
  });
  it('Gyarados LC holofoil y Mewtwo pgo-31 son coherentes (0 centavos de cambio)', () => {
    expect(classifyLocal(GYARADOS_HOLO)).toBe('coherente');
    expect(classifyLocal(MEWTWO)).toBe('coherente');
  });
  it('Gyarados LC reverse: market < low ⇒ mercado_bajo (no se toca)', () => {
    expect(classifyLocal(GYARADOS_REVERSE)).toBe('mercado_bajo');
  });
  it('sin high (null o 0) no contradice al market ⇒ coherente; sin market ⇒ clase D', () => {
    expect(classifyLocal({ marketCents: 5000, lowCents: null, midCents: null, highCents: null })).toBe('coherente');
    expect(classifyLocal({ marketCents: 5000, lowCents: 0, midCents: 0, highCents: 0 })).toBe('coherente');
    expect(classifyLocal({ marketCents: null, lowCents: 100, midCents: 200, highCents: 300 })).toBe('clase_d');
  });
  it('el borde es exacto en enteros: market = 1.5 × high es coherente; 1 centavo más, sospechosa', () => {
    expect(classifyLocal({ marketCents: 1500, lowCents: 100, midCents: 800, highCents: 1000 })).toBe('coherente');
    expect(classifyLocal({ marketCents: 1501, lowCents: 100, midCents: 800, highCents: 1000 })).toBe('sospechosa');
  });
});

describe('PE-4 veredicto por ventas NM de 90 días', () => {
  it('3 ventas dentro de 0.67-1.5× del market ⇒ respaldada; 2 ⇒ sin_respaldo («una venta no hace mercado»)', () => {
    expect(verdictFromSales(10_000, 5_000, [9_000, 10_500, 11_000])).toBe('respaldada');
    expect(verdictFromSales(10_000, 5_000, [9_000, 10_500])).toBe('sin_respaldo');
  });
  it('ventas fuera de la banda no cuentan (Umbreon: 3850 y 2120 contra market 3850 ⇒ solo 1 dentro)', () => {
    expect(verdictFromSales(385_000, 74_940, [385_000, 212_000])).toBe('sin_respaldo');
  });
  it('market/high ≥ 5 exige 5 ventas', () => {
    expect(verdictFromSales(100_000, 20_000, [100_000, 100_000, 100_000, 100_000])).toBe('sin_respaldo');
    expect(verdictFromSales(100_000, 20_000, [100_000, 100_000, 100_000, 100_000, 100_000])).toBe('respaldada');
  });
});

describe('PE-5/6/7 las tres cifras', () => {
  const umb = (policy: 'listado' | 'alto') => ({
    buy: buyAnchor({ verdict: 'sin_respaldo', marketCents: 385_000, midCents: 74_940, sales: summarizeSales([385_000, 212_000]) }),
    sell: sellOwnAnchor({ verdict: 'sin_respaldo', marketCents: 385_000, midCents: 74_940, sales: summarizeSales([385_000, 212_000]) }, policy),
  });
  it('A1 Umbreon: referencia = mid; compra ≤ mid; venta propia 749.40 con listado y 3850 con alto (tope market)', () => {
    expect(emittedReference('sin_respaldo', 385_000, 74_940)).toBe(74_940);
    expect(umb('listado').buy).toBe(74_940); // 2 ventas < 3 ⇒ sin mediana ⇒ mid
    expect(umb('listado').sell).toBe(74_940);
    expect(umb('alto').sell).toBe(385_000);
  });
  it('compra = min(mid, mediana de ventas) con ≥ 3 ventas; nunca el market descartado', () => {
    expect(buyAnchor({ verdict: 'sin_respaldo', marketCents: 385_000, midCents: 74_940, sales: summarizeSales([20_000, 30_000, 40_000]) })).toBe(30_000);
    expect(buyAnchor({ verdict: 'sin_respaldo', marketCents: 385_000, midCents: 74_940, sales: summarizeSales([90_000, 91_000, 92_000]) })).toBe(74_940);
  });
  it('las demás veredictos: las tres cifras son el market', () => {
    for (const v of ['coherente', 'respaldada', 'mercado_bajo'] as const) {
      expect(emittedReference(v, 12_345, 999)).toBe(12_345);
      expect(buyAnchor({ verdict: v, marketCents: 12_345, midCents: 999, sales: summarizeSales([]) })).toBe(12_345);
      expect(sellOwnAnchor({ verdict: v, marketCents: 12_345, midCents: 999, sales: summarizeSales([]) }, 'listado')).toBe(12_345);
    }
  });
  it('sin_verificar: referencia y compra = mid, pero la pieza propia NO se reprecia (ancla null)', () => {
    expect(emittedReference('sin_verificar', 385_000, 74_940)).toBe(74_940);
    expect(buyAnchor({ verdict: 'sin_verificar', marketCents: 385_000, midCents: 74_940, sales: summarizeSales([]) })).toBe(74_940);
    expect(sellOwnAnchor({ verdict: 'sin_verificar', marketCents: 385_000, midCents: 74_940, sales: summarizeSales([]) }, 'alto')).toBeNull();
  });
  it('A5 sin señal (sin mid y < 3 ventas) ⇒ sin oferta de compra y la pieza propia conserva su precio', () => {
    expect(emittedReference('sin_respaldo', 385_000, null)).toBeNull();
    expect(buyAnchor({ verdict: 'sin_respaldo', marketCents: 385_000, midCents: null, sales: summarizeSales([100, 200]) })).toBeNull();
    expect(sellOwnAnchor({ verdict: 'sin_respaldo', marketCents: 385_000, midCents: null, sales: summarizeSales([100, 200]) }, 'listado')).toBeNull();
  });
  it('el ancla de venta nunca supera el market', () => {
    expect(sellOwnAnchor({ verdict: 'sin_respaldo', marketCents: 1_000, midCents: 5_000, sales: summarizeSales([]) }, 'listado')).toBe(1_000);
  });
});

describe('PE-4 memoria de 14 días', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const prev = (days: number, verified = 100_000) => ({ verdict: 'respaldada', verifiedMarketUsdCents: verified, pptCheckedAt: new Date(now.getTime() - days * 86_400_000) });
  it('respaldada ≤ 14 días con el market a ±10 % ⇒ se conserva sin reconsultar', () => {
    expect(memoryHolds(prev(13), 109_000, now)).toBe(true);
    expect(memoryHolds(prev(13), 91_000, now)).toBe(true);
  });
  it('caduca a los 15 días o si el market se movió más de 10 %', () => {
    expect(memoryHolds(prev(15), 100_000, now)).toBe(false);
    expect(memoryHolds(prev(1), 111_000, now)).toBe(false);
  });
  it('solo la respaldada tiene memoria', () => {
    expect(memoryHolds({ ...prev(1), verdict: 'sin_respaldo' }, 100_000, now)).toBe(false);
    expect(memoryHolds(null, 100_000, now)).toBe(false);
  });
});

describe('PE-14 fusible', () => {
  const ok = { low: { had: 100, has: 100 }, mid: { had: 100, has: 100 }, high: { had: 100, has: 100 } };
  it('más sospechosas que el tope ⇒ salta', () => {
    expect(fuseTripped({ suspects: 151, maxSuspects: 150, arrival: ok })).toEqual({ tripped: true, reason: 'suspects' });
    expect(fuseTripped({ suspects: 150, maxSuspects: 150, arrival: ok }).tripped).toBe(false);
  });
  it('A12: high llega en 0 % de las filas que ayer lo traían ⇒ salta; 90 % exacto no salta, 89 % sí', () => {
    expect(fuseTripped({ suspects: 0, maxSuspects: 150, arrival: { ...ok, high: { had: 100, has: 0 } } }).reason).toBe('arrival');
    expect(fuseTripped({ suspects: 0, maxSuspects: 150, arrival: { ...ok, high: { had: 100, has: 90 } } }).tripped).toBe(false);
    expect(fuseTripped({ suspects: 0, maxSuspects: 150, arrival: { ...ok, mid: { had: 100, has: 89 } } }).tripped).toBe(true);
  });
});

describe('PE-8 freno de la fila cuya referencia es el mid', () => {
  it('(a) bajada: mid < publicado ⇒ publica sin retención (Umbreon: 3850 publicado, mid 749.40)', () => {
    expect(brakeDecision(74_940, 385_000, false)).toBe('publish_cut');
  });
  it('(a2) subida ≥ 1.5× se retiene (Umbreon retenido 208.8 → mid 749.40); con consenso de ≥ 2 familias, sigue normal', () => {
    expect(brakeDecision(74_940, 20_880, false)).toBe('hold');
    expect(brakeDecision(74_940, 20_880, true)).toBe('normal');
  });
  it('subida menor a 1.5× o sin base ⇒ árbol normal', () => {
    expect(brakeDecision(14_000, 10_000, false)).toBe('normal');
    expect(brakeDecision(14_000, null, false)).toBe('normal');
  });
  it('isBigChange: borde exacto 1.5×', () => {
    expect(isBigChange(1000, 1500)).toBe(true);
    expect(isBigChange(1000, 1499)).toBe(false);
  });
});

describe('PE-3/PE-13 lectura de la historia de PPT (forma mínima, sin datos crudos)', () => {
  const now = new Date('2026-12-19T12:00:00Z');
  const body = (variants: unknown) => ({ data: { tcgPlayerId: '1', priceHistory: { variants } } });
  it('solo cuentan las ventas NM del mismo acabado dentro de 90 días (cada punto aporta `volume` ventas)', () => {
    const hist = [
      { date: '2026-12-01T00:00:00.000Z', market: 38.5, volume: 1 },
      { date: '2026-11-01T00:00:00.000Z', market: 21.2, volume: 2 },
      { date: '2026-08-01T00:00:00.000Z', market: 99, volume: 5 }, // fuera de 90 días
      { date: '2026-12-02T00:00:00.000Z', market: 50, volume: null },
    ];
    const a = parsePptEvidence(body({ Holofoil: { 'Near Mint': { history: hist } }, 'Reverse Holofoil': { 'Near Mint': { history: [{ date: '2026-12-01T00:00:00.000Z', market: 1, volume: 9 }] } } }), 'holofoil', now);
    expect(a).toEqual({ kind: 'answered', salesCents: [{ cents: 3850, n: 1 }, { cents: 2120, n: 2 }] });
  });
  it('subtipo con historia NM vacía ⇒ respuesta real «0 ventas»; subtipo ausente ⇒ no_variant; sin priceHistory ⇒ failed', () => {
    expect(parsePptEvidence(body({ Holofoil: { 'Near Mint': { history: [] } } }), 'holofoil', now)).toEqual({ kind: 'answered', salesCents: [] });
    expect(parsePptEvidence(body({ Normal: {} }), 'holofoil', now)).toEqual({ kind: 'no_variant' });
    expect(parsePptEvidence({ data: {} }, 'holofoil', now)).toEqual({ kind: 'failed', reason: 'shape' });
  });
  it('un `volume` absurdo se topa (no infla el conteo)', () => {
    expect(salesFromHistory([{ date: '2026-12-10T00:00:00.000Z', market: 1, volume: 1e9 }], now)).toEqual([{ cents: 100, n: 1000 }]);
  });
  it('EV-S3: 200 puntos × volumen 1000 no revienta (estadísticos ponderados, sin expandir) y coincide con el cálculo expandido', () => {
    const hist = Array.from({ length: 200 }, (_, i) => ({ date: '2026-12-10T00:00:00.000Z', market: 10 + i, volume: 1000 }));
    const pts = salesFromHistory(hist, now);
    expect(pts).toHaveLength(200);
    const s = summarizeSales(pts);
    expect(s).toEqual({ n: 200_000, medianCents: 10_950, maxCents: 20_900 }); // expandido: mediana de 1000..2099 → (10950+10950)/2
    expect(verdictFromSales(15_000, 5_000, pts)).toBe('respaldada');
  });
  it('EV-S3: precio fuera de (0, 10^8] centavos (30 M USD) se descarta; tope de puntos leídos', () => {
    expect(salesFromHistory([{ date: '2026-12-10T00:00:00.000Z', market: 30_000_000, volume: 1 }], now)).toEqual([]);
    const many = Array.from({ length: 5000 }, () => ({ date: '2026-12-10T00:00:00.000Z', market: 5, volume: 1 }));
    expect(salesFromHistory(many, now)).toHaveLength(400);
    expect(summarizeSales([{ cents: 3_000_000_000, n: 1 }, 500])).toEqual({ n: 1, medianCents: 500, maxCents: 500 });
  });
  it('mediana ponderada = mediana de la lista expandida (par e impar)', () => {
    const exp = (pts: { cents: number; n: number }[]) => pts.flatMap((p) => Array.from({ length: p.n }, () => p.cents));
    const med = (l: number[]) => { const s = [...l].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.floor((s[m - 1] + s[m]) / 2); };
    for (const pts of [[{ cents: 100, n: 3 }, { cents: 900, n: 2 }], [{ cents: 100, n: 2 }, { cents: 900, n: 2 }], [{ cents: 5, n: 1 }]]) expect(summarizeSales(pts).medianCents).toBe(med(exp(pts)));
  });
});

describe('A17 tope y coherencia (PE-5/PE-6)', () => {
  it('feed incoherente: mid > market ⇒ la referencia se topa en el market; low > mid o mid > high ⇒ el mid no es señal', () => {
    expect(emittedReference('sin_respaldo', 10_000, 40_000)).toBe(10_000);
    expect(usableMid(100, 400, 50)).toBeNull(); // high 50 < mid 400
    expect(usableMid(500, 400, 900)).toBeNull(); // low > mid
    expect(usableMid(null, 0, 10)).toBeNull();
    expect(usableMid(100, 400, 900)).toBe(400);
    expect(usableMid(null, 400, null)).toBe(400);
  });

  it('propiedad: para cualquier entrada, la referencia y las dos anclas son ≤ market (2000 casos pseudoaleatorios)', () => {
    let seed = 12345;
    const rnd = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const pick = (): number | null => (rnd() < 0.1 ? null : Math.floor(rnd() * 1_000_000) - (rnd() < 0.1 ? 1000 : 0));
    const verdicts = ['coherente', 'sospechosa', 'respaldada', 'sin_respaldo', 'sin_verificar', 'mercado_bajo'] as const;
    for (let i = 0; i < 2000; i += 1) {
      const market = 1 + Math.floor(rnd() * 500_000);
      const mid = usableMid(pick(), pick(), pick());
      const verdict = verdicts[Math.floor(rnd() * verdicts.length)];
      const n = Math.floor(rnd() * 6);
      const sales = { n, medianCents: n ? 1 + Math.floor(rnd() * 2_000_000) : null, maxCents: null };
      const ref = emittedReference(verdict, market, mid);
      if (ref != null) expect(ref).toBeLessThanOrEqual(market);
      for (const policy of ['listado', 'alto'] as const) {
        const a = sellOwnAnchor({ verdict, marketCents: market, midCents: mid, sales }, policy);
        if (a != null) expect(a).toBeLessThanOrEqual(market);
      }
      const b = buyAnchor({ verdict, marketCents: market, midCents: mid, sales });
      if (b != null) expect(b).toBeLessThanOrEqual(market);
    }
  });
});

describe('A22 clase efectiva (PE-2) y umbral sin high (PE-4)', () => {
  const noHigh = { marketCents: 500_000, lowCents: 6000, midCents: 6000, highCents: null };
  it('sin high y veredicto guardado de corte/sospechosa/respaldada ⇒ sospechosa (no absuelve); coherente/mercado_bajo/sin fila ⇒ la clase local', () => {
    for (const v of ['sin_respaldo', 'sin_verificar', 'sospechosa', 'respaldada']) expect(effectiveClass(noHigh, v)).toBe('sospechosa');
    for (const v of ['coherente', 'mercado_bajo', null, undefined]) expect(effectiveClass(noHigh, v)).toBe('coherente');
    expect(effectiveClass({ ...noHigh, highCents: 0 }, 'sin_respaldo')).toBe('sospechosa');
  });
  it('con high manda la clase local (vuelve high y market ≤ 1.5×high ⇒ coherente); sin market ⇒ clase D', () => {
    expect(effectiveClass({ ...noHigh, highCents: 400_000 }, 'sin_respaldo')).toBe('coherente');
    expect(effectiveClass({ ...noHigh, highCents: 100_000 }, 'sin_respaldo')).toBe('sospechosa');
    expect(effectiveClass({ ...noHigh, marketCents: 0 }, 'sin_respaldo')).toBe('clase_d');
    expect(effectiveClass({ ...noHigh, marketCents: null }, 'sin_respaldo')).toBe('clase_d');
  });
  it('requiredSales: sin high (null/0/undefined) ⇒ 5 explícito; con high, 3 o 5 según market/high', () => {
    expect(requiredSales(500_000, null)).toBe(5);
    expect(requiredSales(500_000, undefined)).toBe(5);
    expect(requiredSales(500_000, 0)).toBe(5);
    expect(requiredSales(500, 400)).toBe(3);
    expect(requiredSales(500, 100)).toBe(5);
  });
});
