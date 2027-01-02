/**
 * dyn-listing-price-dials.e2e-spec.ts — 💰 DYN-B17 (API_CONTRACT §DYN.5.4, erratas v1.113.3 y v1.113.4): **candado de
 * `PRICE_AFFECTING_SETTING_KEYS` en los DOS sentidos**, contra Postgres REAL y el cuerpo único del precio de venta tal cual
 * corre en la app.
 *
 * Método: un fixture que ejercita TODAS las ramas del cuerpo (raw por mercado con DOS fuentes frescas del árbitro que
 * DISCREPAN, en USD con FX en modo `manual`; raw premium en el piso; graduada; sellado con spread por presentación y con
 * spread global). Para CADA clave de `SettingKey` se escribe un valor alternativo VÁLIDO (su propio validador lo acepta), se
 * recalcula el cuerpo —`P`, `L`, base, mercado y el «valor de mercado» exhibido de la fila (§DYN.5.5)— sobre el fixture y
 * se compara con la línea base.
 *   (a) completitud: si la salida cambia, la clave mueve el precio ⇒ TIENE que estar en la lista.
 *   (b) testigo: toda clave de la lista tiene que moverla aquí; una que no la mueve es una clave inerte (cuesta una corrida
 *       por nada) o un hueco del fixture. ⛔ SIN excepciones (v1.113.4): una clave sin testigo sale de la lista o se le hace
 *       testigo.
 * Una clave sin valor alternativo válido no se puede medir: va en `SIN_PERTURBACION`, CERRADA y VACÍA (meter una exige
 * errata del contrato).
 *
 * Mutaciones que la ponen roja: quitar de la lista una clave que mueve (a); añadir una clave inerte (b). Determinista (N=1).
 */
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { SaleDecisionService, SaleItem, isPricePending } from '../../src/modules/pricing/sale-decision.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import {
  PRICE_AFFECTING_SETTING_KEYS,
  SETTING_DEFAULTS,
  SETTING_VALIDATORS,
  SettingKey,
  SettingKeyType,
} from '../../src/modules/settings/settings.constants';
import { DecksFloorService } from '../../src/modules/pricing/decks-floor.service';
import { DECKS_FLOOR_MEMBERSHIP_KEY } from '../../src/modules/pricing/decks-floor';
import { SEALED_SALE_PRICE_INCLUDE } from '../../src/common/money';
import { DEFAULT_GRADING_COST_TIERS } from '../../src/common/graded-estimate';
import { SPEND_ALERT_CODES } from '../../src/modules/settings/shipping-dials';

/**
 * Claves cuyo validador no acepta ningún candidato genérico NI específico. Lista CERRADA y VACÍA (§DYN.5.4): meter una exige
 * errata del contrato.
 */
const SIN_PERTURBACION: Partial<Record<SettingKeyType, string>> = {};

/**
 * §SEGURO-DIN §3 (docs/API_CONTRACT_SEGURO_DINAMICO.md): claves de SOLO LECTURA — la escribe únicamente el job (L2); `PUT /admin/settings`
 * las rechaza. No tienen candidato válido por diseño; el bucle las trata aparte y exige que escribirlas se rechace.
 */
const SOLO_LECTURA: readonly SettingKeyType[] = [SettingKey.SHIPPING_INSURANCE_CURVE_AUTO];

const STRINGS = [
  'on', 'off', 'tcgcsv', 'tcgcsv_singles', 'pokemontcg_io', 'pokemonpricetracker', 'poketrace', 'manual', 'auto', 'legacy',
  'enabled', 'disabled', 'standard', 'thermal', 'cost', 'sale', 'with_iva', 'without_iva', 'median', 'mean', 'p25', 'low',
  'dryrun', '2025/06/01', '49101601', 'average', 'smart', 'skydropx', 'super_admin_only', 'operators',
  // §PRECIO-EVIDENCIA PE-7: la política de venta de piezas propias en `sin_respaldo` (no mueve el cuerpo de `decide` sobre este fixture: lo lee solo la lista de la etapa 2).
  'listado', 'alto',
];

/** Candidatos específicos de las claves con valor compuesto. */
function specific(key: SettingKeyType, v: unknown): unknown[] {
  switch (key) {
    case SettingKey.PRICING_CURVE: {
      const c = JSON.parse(JSON.stringify(v)) as { sale: { floorCents: number; points: { multiplierBp: number }[] } };
      const a = JSON.parse(JSON.stringify(c));
      a.sale.points = a.sale.points.map((p: { multiplierBp: number }) => ({ ...p, multiplierBp: p.multiplierBp + 3000 }));
      const b = JSON.parse(JSON.stringify(c));
      b.sale.floorCents = c.sale.floorCents * 3;
      return [a, b];
    }
    case SettingKey.PREMIUM_FLOOR_SALE_PUBLISH:
      return [{ mode: 'all', rarities: [] }, { mode: 'none', rarities: [] }];
    case SettingKey.SEALED_SPREAD_PCT_BY_SUBTYPE:
      return [{ ...(v as object), box: 60, etb: 60 }, {}];
    // §ENV3: dial de OBJETO con validador estricto (los 7 subtipos): `{}` no vale; esta perturbación válida demuestra que NO mueve el precio de venta.
    case SettingKey.SHIP_SEALED_WEIGHTS_G:
      return [{ ...(v as object), etb: 801 }];
    // §SEGURO-DIN §3: el modo del seguro; 'tiers' = escalones. No mueve el precio de venta (solo el seguro de la guía).
    case SettingKey.SHIPPING_INSURANCE_MODE:
      return ['tiers'];
    case SettingKey.PRICE_ARBITER_SOURCES:
      return [['tcgcsv_singles'], ['tcgdex'], ['tcgcsv_singles', 'cardmarket']];
    case SettingKey.SPEND_ALERTS_DISABLED:
      return [[SPEND_ALERT_CODES[0]]];
    case SettingKey.GRADED_ESTIMATE_HIGHLIGHT_GRADES:
      return [['9'], ['10', '9']];
    case SettingKey.GRADING_COST_TIERS:
      return [DEFAULT_GRADING_COST_TIERS.map((t) => ({ ...t, costMxnCents: t.costMxnCents * 2 }))];
    // §MOTOR-CARTAS B2: dial de texto de dos valores; cambia de dónde sale el catálogo, no lo que se exhibe.
    case SettingKey.CATALOG_SOURCE:
      return ['pokemontcg_first'];
    default:
      return [];
  }
}

function candidates(key: SettingKeyType, current: unknown): unknown[] {
  const out: unknown[] = [...specific(key, current)];
  if (typeof current === 'number') {
    out.push(current + 1, current * 2, current - 1, Math.round(current / 2), 0, 1, 2, 5, 10, 25, 50, 99, 100, 1000, 0.5, 0.05);
  } else if (typeof current === 'boolean') {
    out.push(!current);
  } else if (current === null) {
    out.push(25, 20.5, 1, 'manual', [], {});
  } else if (typeof current === 'string') {
    out.push(...STRINGS);
  } else if (Array.isArray(current)) {
    out.push([], current.slice(0, 1), current.slice(1), [...current].reverse());
  } else if (typeof current === 'object') {
    out.push({});
  }
  const same = JSON.stringify(current);
  return out.filter((c) => JSON.stringify(c) !== same && SETTING_VALIDATORS[key](c) === null);
}

describe('E2E — DYN-B17: completitud de PRICE_AFFECTING_SETTING_KEYS (§DYN.5.4)', () => {
  let h: E2EHarness;
  let decider: SaleDecisionService;
  let settings: SettingsService;
  const run = randomUUID().slice(0, 8);
  const pid = 700_000_000 + Math.floor(Math.random() * 90_000_000);
  let setId: string;
  const cardIds: string[] = [];
  const itemIds: string[] = [];
  /** Diales que el fixture fija para su línea base (y restaura al terminar). */
  const FIXTURE_DIALS: [SettingKeyType, Prisma.InputJsonValue][] = [
    // Con la fuente del sellado APAGADA los spreads no se ejercitan.
    [SettingKey.SEALED_PRICE_SOURCE, 'tcgcsv'],
    // FX en modo `manual` con una tasa que no es ni la de Banxico ni el fallback: el modo y la tasa manual eligen la tasa
    // con que se convierte el mercado en USD (`fx.service.ts` `getCurrent`), así que los dos tienen testigo.
    [SettingKey.FX_RATE_MODE, 'manual'],
    [SettingKey.FX_MANUAL_OVERRIDE_RATE, 21.37],
  ];
  const before = new Map<string, Prisma.JsonValue | undefined>();

  async function card(n: number, rarity: string) {
    const c = await h.prisma.card.create({
      data: {
        externalId: `lpd-${run}-${n}`,
        setId,
        name: `Carta Diales ${run} ${n}`,
        number: String(n),
        rarity,
        rarityCanonical: rarity,
        imageSmallUrl: `https://images.pokemontcg.io/lpd/${n}.png`,
        availableFinishes: ['normal'],
      },
    });
    cardIds.push(c.id);
    return c.id;
  }
  async function item(cardId: string, data: Partial<Prisma.InventoryItemUncheckedCreateInput>) {
    const it = await h.prisma.inventoryItem.create({
      data: {
        folio: `LPD-${run}-${itemIds.length + 1}`,
        cardId,
        productType: 'raw',
        rawCondition: 'NM',
        finish: 'normal',
        ownerType: 'platform',
        status: 'listed',
        acquisitionType: 'compra',
        acquisitionCostCents: 1000,
        ...data,
      },
    });
    itemIds.push(it.id);
  }
  const today = () => new Date(new Date().toISOString().slice(0, 10));
  const daysAgo = (n: number) => new Date(today().getTime() - n * 86_400_000);

  /** La salida del cuerpo único sobre TODO el fixture, con los diales que haya ahora en la BD. */
  async function snapshot(): Promise<string> {
    // §PISO-DECKS: el dial se escribe directo en la BD ⇒ se olvida la caché (≤ 60 s) antes de medir.
    h.app.get(DecksFloorService).invalidate();
    const dials = await settings.getIvaDials();
    const items = (await h.prisma.inventoryItem.findMany({
      where: { id: { in: itemIds } },
      include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
      orderBy: { folio: 'asc' },
    })) as SaleItem[];
    const out: unknown[] = [];
    // v1.113.3 (§DYN.5.5): el «valor de mercado» que la fila guardaría con `P`, del MISMO lote (también es salida del cálculo).
    const batch = await decider.loadBatch(items);
    const exhibited = (it: SaleItem) => decider.exhibitedReferenceOf(it, batch).referenceMxnCents;
    for (const it of items) {
      try {
        const d = await decider.decide(it, dials);
        out.push([it.folio, d.unitPriceCents, d.listPriceCents, d.priceBasis, d.marketMxnCents, exhibited(it)]);
      } catch (e) {
        if (!isPricePending(e)) throw e;
        out.push([it.folio, 'pending', exhibited(it)]);
      }
    }
    return JSON.stringify(out);
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    decider = h.app.get(SaleDecisionService);
    settings = h.app.get(SettingsService);
    const set = await h.prisma.cardSet.create({ data: { externalId: `lpd-${run}`, name: `Set Diales ${run}` } });
    setId = set.id;
    // (1) raw por MERCADO: DOS fuentes admitidas que votan el árbitro y DISCREPAN, del MISMO día (el lector solo arbitra las
    // filas de la fecha automática más reciente) y frescas con el dial de hoy (3 días ≤ 7), en USD (conversión VIVA). Así
    // las tres claves del árbitro tienen testigo: quitar una fuente o encoger la ventana mueve la mediana.
    const k1 = await card(1, 'Common');
    await item(k1, {});
    await h.prisma.priceReference.createMany({
      data: [
        { cardId: k1, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'tcgcsv_singles', priceUsdCents: 3_000, priceMxnCents: 55_000, capturedDate: daysAgo(3), refKind: 'market' },
        { cardId: k1, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'tcgdex', priceUsdCents: 4_700, priceMxnCents: 86_000, capturedDate: daysAgo(3), refKind: 'market' },
      ],
    });
    // (2) raw PREMIUM con mercado bajísimo ⇒ cae al piso ⇒ el guardarraíl de venta decide.
    const k2 = await card(2, 'Special Illustration Rare');
    await item(k2, {});
    await h.prisma.priceReference.create({
      data: { cardId: k2, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'tcgcsv_singles', priceUsdCents: 30, priceMxnCents: 550, capturedDate: today(), refKind: 'market' },
    });
    // (3) graduada PSA 10 con mercado.
    const k3 = await card(3, 'Rare');
    await item(k3, { productType: 'graded', rawCondition: null, gradingCompany: 'PSA', gradeValue: '10', certNumber: `LPD-${run}` });
    await h.prisma.priceReference.create({
      data: { cardId: k3, productType: 'graded', gradeKey: 'graded:PSA:10', finish: 'normal', source: 'tcgcsv_singles', priceUsdCents: 21_000, priceMxnCents: 400_000, capturedDate: today(), refKind: 'market' },
    });
    // (4) sellado con spread POR PRESENTACIÓN y (5) sellado con spread GLOBAL (sin presentación), mercado TCGCSV.
    const k4 = await card(4, 'Common');
    for (const [i, subtype] of [[0, 'box'], [1, null]] as const) {
      await item(k4, {
        productType: 'sealed',
        rawCondition: null,
        sealedSubtype: subtype,
        sealedCondition: 'mint',
        tcgplayerProductId: pid + i,
      });
      await h.prisma.priceReference.create({
        data: { cardId: k4, productType: 'sealed', gradeKey: `sealed:tcg:${pid + i}`, finish: 'normal', source: 'tcgcsv', priceMxnCents: 100_000, capturedDate: today(), refKind: 'market' },
      });
    }
    // (6) v1.116⟨ids⟩ (§IDS.7, IDS-B16): testigo de `spanish_market_pct` — una pieza ESPAÑOLA de la carta (1).
    await item(k1, { language: 'es' });
    // (7) §PISO-DECKS: testigo de `decks_floor_cents` — una carta barata que está en la pertenencia.
    const k7 = await card(7, 'Common');
    await item(k7, {});
    await h.prisma.priceReference.create({
      data: { cardId: k7, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'tcgcsv_singles', priceUsdCents: 30, priceMxnCents: 550, capturedDate: today(), refKind: 'market' },
    });
    const membership = { cardIds: [k7], deckCount: 1, lastGoodAt: new Date().toISOString() };
    for (const [key, value] of [...FIXTURE_DIALS, [DECKS_FLOOR_MEMBERSHIP_KEY, membership] as [string, Prisma.InputJsonValue]]) {
      before.set(key, (await h.prisma.configSetting.findUnique({ where: { key } }))?.valueJson);
      await h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value }, update: { valueJson: value } });
    }
  });

  afterAll(async () => {
    if (h) {
      for (const [key, v] of before) {
        if (v === undefined) await h.prisma.configSetting.deleteMany({ where: { key } });
        else await h.prisma.configSetting.update({ where: { key }, data: { valueJson: v as Prisma.InputJsonValue } });
      }
      await h.prisma.inventoryItem.deleteMany({ where: { id: { in: itemIds } } });
      await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
      await h.prisma.cardSet.deleteMany({ where: { id: setId } });
      h.app.get(DecksFloorService).invalidate();
      await h.close();
    }
  });

  it('el fixture ejercita las ramas: hay precio de mercado, pendiente por guardarraíl y sellado preciado', async () => {
    const s = JSON.parse(await snapshot()) as unknown[][];
    expect(s).toHaveLength(7);
    expect(s[0][3]).toBe('market');
    expect(s[1][1]).toBe('pending');
    expect(s.slice(2).every((r) => typeof r[1] === 'number')).toBe(true);
  });

  it('⭐ (a) toda clave que mueve la salida está en la lista y (b) toda clave de la lista la mueve aquí', async () => {
    const base = await snapshot();
    const mueven: string[] = [];
    const sinCandidato: string[] = [];
    for (const key of Object.values(SettingKey) as SettingKeyType[]) {
      const row = await h.prisma.configSetting.findUnique({ where: { key } });
      const current = row ? row.valueJson : SETTING_DEFAULTS[key];
      if (SOLO_LECTURA.includes(key)) {
        expect(SETTING_VALIDATORS[key](current)).not.toBeNull(); // ni su propio valor vigente se acepta por la puerta humana
        expect(() => settings.validatePayload({ shippingInsuranceCurveAuto: current })).toThrow();
        // PS-161: la curva IGUAL a la vigente se ignora en `PUT /admin/settings` (no-op, probado en seguro-din-l1); aquí, a nivel de servicio, el rechazo es absoluto y un valor DISTINTO tampoco pasa.
        expect(() => settings.validatePayload({ shippingInsuranceCurveAuto: [] })).toThrow();
        continue;
      }
      const cands = candidates(key, current);
      if (cands.length === 0) {
        sinCandidato.push(key);
        continue;
      }
      try {
        for (const c of cands) {
          await h.prisma.configSetting.upsert({
            where: { key },
            create: { key, valueJson: c as Prisma.InputJsonValue },
            update: { valueJson: c as Prisma.InputJsonValue },
          });
          if ((await snapshot()) !== base) {
            mueven.push(key);
            break;
          }
        }
      } finally {
        if (row) await h.prisma.configSetting.update({ where: { key }, data: { valueJson: row.valueJson as Prisma.InputJsonValue } });
        else await h.prisma.configSetting.deleteMany({ where: { key } });
      }
    }
    expect(await snapshot()).toBe(base); // la restauración es exacta
    // eslint-disable-next-line no-console
    console.log(`[DYN-B17] claves que mueven el precio sobre el fixture: ${mueven.sort().join(', ')}`);
    const faltan = mueven.filter((k) => !(PRICE_AFFECTING_SETTING_KEYS as readonly string[]).includes(k));
    expect(faltan).toEqual([]);
    // (b) testigo: toda clave de la lista mueve el precio o la referencia sobre el fixture. ⛔ Sin excepciones (v1.113.4).
    // §PISO-COSTO F1 (§3c): los diales del freno y el fijo de Stripe entran a la lista porque mueven la EVALUACIÓN del SKU (`N(P)`, umbral, margen) o
    // su efecto (`cost_floor_mode`), no el cuerpo `decide` sobre un fixture sin SKU frenado. Su testigo propio: `piso-costo.f1.spec.ts` (PC-24 «testigos
    // de diales») y `piso-costo-f1.e2e-spec.ts` (PC-23/PC-13). ⛔ Cualquier OTRA clave sigue exigiendo testigo aquí.
    const MUEVEN_EL_FRENO: readonly string[] = [
      SettingKey.COST_FLOOR_MODE,
      SettingKey.COST_FLOOR_MIN_COST_CENTS,
      SettingKey.COST_FLOOR_MARGIN_BPS,
      SettingKey.COST_FLOOR_SUGGEST_MARGIN_BPS,
      SettingKey.COST_FLOOR_INCLUDE_FIXED,
      SettingKey.STRIPE_FEE_FIXED_CENTS,
    ];
    const sinTestigo = PRICE_AFFECTING_SETTING_KEYS.filter((k) => !mueven.includes(k) && !MUEVEN_EL_FRENO.includes(k));
    expect(sinTestigo).toEqual([]);
    expect(sinCandidato.sort()).toEqual(Object.keys(SIN_PERTURBACION).sort());
    expect(Object.keys(SIN_PERTURBACION)).toEqual([]);
    // Control: el método VE las claves que mueven (si no, el candado sería verde por ceguera).
    expect(mueven).toEqual(expect.arrayContaining([SettingKey.IVA_PCT, SettingKey.IVA_TRANSFER_PCT, SettingKey.STRIPE_FEE_PCT, SettingKey.PRICING_CURVE]));
    // …y las claves que el fixture de v1.113.3 vino a cubrir (árbitro con dos fuentes que discrepan; FX en `manual`).
    expect(mueven).toEqual(
      expect.arrayContaining([
        SettingKey.PRICE_ARBITER_FRESHNESS_DAYS,
        SettingKey.PRICE_ARBITER_SOURCES,
        SettingKey.FX_MANUAL_OVERRIDE_RATE,
        SettingKey.FX_RATE_MODE,
        SettingKey.SPANISH_MARKET_PCT,
      ]),
    );
  }, 900_000);

  it('la lista es de claves REALES, sin repetir, e incluye `iva_transfer_pct` (que se escribe fuera de `PUT /admin/settings`)', () => {
    const all = Object.values(SettingKey) as string[];
    expect(PRICE_AFFECTING_SETTING_KEYS.filter((k) => !all.includes(k))).toEqual([]);
    expect(new Set(PRICE_AFFECTING_SETTING_KEYS).size).toBe(PRICE_AFFECTING_SETTING_KEYS.length);
    expect(PRICE_AFFECTING_SETTING_KEYS).toContain(SettingKey.IVA_TRANSFER_PCT);
  });
});
