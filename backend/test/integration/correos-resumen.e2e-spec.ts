/**
 * correos-resumen.e2e-spec.ts — 💰 §CORREOS-RESUMEN (docs/API_CONTRACT_CORREOS_RESUMEN.md), criterios CR-1…CR-7, CR-9 y CR-10 contra
 * Postgres REAL y la app entera: los avisos internos del dueño van DENTRO del resumen de las 08:00 de México. Correo que captura
 * (⛔ ninguno real). Datos inventados. Propiedad: backend.
 *
 * CR-8 («Precios corregidos», «Mañana cambian…», alarmas y semanal sin cambios) lo miden las suites que ya existen
 * (`price-evidence-*`, `sdx-d2g-mail`): este lote no las toca.
 */
import { randomUUID } from 'crypto';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Finish, Prisma } from '@prisma/client';
import { seedE2E } from '../../prisma/seed-e2e';
import { AuditService } from '../../src/modules/audit/audit.service';
import { CardShowMailService } from '../../src/modules/card-show/card-show-mail.service';
import { variantKey } from '../../src/common/variant-key';
import { ENV, INTERNAL_NOTICE_CC } from '../../src/modules/card-show/card-show.constants';
import { renderSignupInternal } from '../../src/modules/card-show/eventos/card-show-signup.templates';
import { PickupService } from '../../src/modules/payments/spei/pickup.service';
import { AutoLinkPriceGate } from '../../src/modules/pricing/auto-link-price-gate.service';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { PriceReviewService } from '../../src/modules/pricing/price-review.service';
import { SalesAnalyticsService } from '../../src/modules/sales-analytics/sales-analytics.service';
import { SpendDigestService } from '../../src/modules/spend-alerts/spend-digest.service';
import { createSpendWorld, SpendWorld } from './helpers/spend-db';

jest.setTimeout(240_000);

const BASE = 168_504;
const CAND = 14_000;
const RELEASED = 'pricing.hold_released';
const STUCK = 'pricing.hold_stuck';
const MISSING = 'spend_digest.block_missing';
const RECOVERED = 'spend_digest.block_recovered';
const ABANDONED = 'spend_digest.block_abandoned';

let w: SpendWorld;
let digest: SpendDigestService;
let ingest: PriceIngestService;
const run = randomUUID().slice(0, 8);
let setId: string;
const cardIds: string[] = [];
let seq = 0;

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const today = () => new Date(`${ymd(new Date())}T00:00:00.000Z`);
const daysAgo = (n: number) => new Date(today().getTime() - n * 86_400_000);
const at3h = (n: number) => new Date(daysAgo(n).getTime() + 3 * 3_600_000);
/** El instante `h:m` de México del día `day` (México = UTC−6, sin horario de verano). */
const mx = (day: string, h: number, m = 0) => new Date(new Date(`${day}T00:00:00.000Z`).getTime() + ((h + 6) * 60 + m) * 60_000);
const plus = (day: string, n: number) => ymd(new Date(new Date(`${day}T00:00:00.000Z`).getTime() + n * 86_400_000));
/** La corrida del cron de las 08:00 MX que resume `day`. */
const cronFor = (day: string, h = 8, m = 0) => digest.run({ now: mx(plus(day, 1), h, m) });
const mine = () => w.mail.sent.filter((x) => x.to === w.owner.email);
const rowOf = (day: string) => w.h.prisma.spendDigestRun.findUnique({ where: { day: new Date(`${day}T00:00:00.000Z`) } });
const audits = (action: string, entityId?: string) => w.h.prisma.auditLog.findMany({ where: { action, ...(entityId ? { entityId } : {}) }, orderBy: { createdAt: 'asc' } });

async function card(name?: string): Promise<{ id: string; name: string; number: string }> {
  seq += 1;
  const c = await w.h.prisma.card.create({
    data: {
      externalId: `cr-${run}-${seq}`,
      setId,
      name: name ?? `Carta Resumen ${run} ${seq}`,
      number: String(seq),
      rarity: 'Common',
      rarityCanonical: 'Common',
      imageSmallUrl: `https://images.pokemontcg.io/cr/${seq}.png`,
      availableFinishes: ['normal', 'holofoil'],
    },
  });
  cardIds.push(c.id);
  return { id: c.id, name: c.name, number: c.number };
}

async function quoteRow(cardId: string, cents: number, day: Date) {
  await w.h.prisma.priceReference.create({
    data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'tcgcsv_singles', priceMxnCents: cents, capturedDate: day, refKind: 'market' },
  });
}

/** Un caso retenido de `ageDays` días (mismo armado que `freno-precio`): con `proposals` estables caduca en el siguiente barrido. */
async function held(opts: { ageDays: number; proposals?: number[]; todayCents?: number }) {
  const c = await card();
  const proposals = opts.proposals ?? Array.from({ length: opts.ageDays }, () => CAND);
  for (let d = 1; d <= opts.ageDays; d += 1) await quoteRow(c.id, CAND, daysAgo(d));
  await quoteRow(c.id, opts.todayCents ?? CAND, today());
  const start = at3h(opts.ageDays);
  for (let i = 0; i < proposals.length; i += 1) {
    await w.h.prisma.priceReviewCase.create({
      data: {
        cardId: c.id,
        productType: 'raw',
        gradeKey: 'raw:NM',
        finish: 'normal',
        axis: 'sell',
        proposedMxnCents: proposals[i],
        baselineMxnCents: BASE,
        jumpFactorMilli: 12_000,
        sourceCount: 1,
        familyCount: 1,
        consensus: false,
        quotesSnapshot: [],
        status: i === proposals.length - 1 ? 'open' : 'superseded',
        createdAt: at3h(opts.ageDays - i),
        chainStartedAt: start,
      },
    });
  }
  return c.id;
}
const sweep = (cardId: string) =>
  (ingest as unknown as { runPriceCandado(k: unknown[]): Promise<void> }).runPriceCandado([{ cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal' }]);
const cases = (cardId: string) => w.h.prisma.priceReviewCase.findMany({ where: { cardId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
const openCases = async (cardId: string) => (await cases(cardId)).filter((c) => c.status === 'open' || c.status === 'kept');

/** Siembra una liberación ya registrada (el formato del §2 A del contrato). */
async function released(day: string, o: { cardId: string; from: number; to: number; h?: number; finish?: Finish; productType?: 'raw' | 'graded'; gradeKey?: string; entityId?: string }) {
  await w.h.prisma.auditLog.create({
    data: {
      action: RELEASED,
      entityType: 'PriceReviewCase',
      entityId: o.entityId ?? randomUUID(),
      createdAt: mx(day, o.h ?? 12),
      after: { cardId: o.cardId, productType: o.productType ?? 'raw', gradeKey: o.gradeKey ?? 'raw:NM', finish: o.finish ?? 'normal', fromCents: o.from, toCents: o.to, days: 3 },
    },
  });
}
async function stuckRow(day: string, nk: string, h = 12) {
  await w.h.prisma.auditLog.create({ data: { action: STUCK, entityType: 'PriceReviewCase', entityId: nk, createdAt: mx(day, h), after: { caseId: randomUUID() } } });
}

interface VendorOpts {
  firstName?: string;
  lastName?: string | null;
  brand?: string | null;
  vendorGame?: string | null;
  contactKind?: 'vendor' | 'sponsor';
  h?: number;
  m?: number;
  status?: 'queued' | 'sent' | 'skipped';
  phone?: string;
}
async function vendor(day: string, o: VendorOpts = {}) {
  seq += 1;
  const email = `cr-${run}-${seq}@vendedor.test`;
  const c = await w.h.prisma.cardShowContact.create({
    data: {
      email,
      mailboxHmac: `cr-${run}-${seq}`,
      firstName: o.firstName ?? 'Ana',
      lastName: o.lastName === undefined ? 'Zzyzxa' : o.lastName,
      nameNorm: 'x',
      phone: o.phone ?? '5500112233',
      brand: o.brand === undefined ? null : o.brand,
      vendorGame: o.vendorGame === undefined ? 'pokemon' : o.vendorGame,
      kind: o.contactKind ?? 'vendor',
    },
  });
  await w.h.prisma.cardShowSignupMail.create({
    data: { contactId: c.id, kind: 'vendor', mailType: 'internal', status: o.status ?? 'sent', createdAt: mx(day, o.h ?? 12, o.m ?? 0) },
  });
  return { email, id: c.id };
}

const ownerLocale = (locale: 'es' | 'en') => w.h.prisma.user.update({ where: { id: w.owner.id }, data: { locale } });

beforeAll(async () => {
  w = await createSpendWorld();
  await seedE2E(w.h.prisma);
  digest = w.h.app.get(SpendDigestService);
  ingest = w.h.app.get(PriceIngestService);
  setId = (await w.h.prisma.cardSet.create({ data: { externalId: `cr-${run}`, name: `Set Resumen ${run}` } })).id;
}, 240_000);

const clean = async () => {
  await w.h.prisma.auditLog.deleteMany({ where: { action: { in: [RELEASED, STUCK, MISSING, RECOVERED, ABANDONED] } } });
  await w.h.prisma.spendDigestRun.deleteMany({});
  await w.h.prisma.cardShowContact.deleteMany({ where: { email: { startsWith: `cr-${run}-` } } });
};

beforeEach(async () => {
  await clean();
  w.mail.reset();
});
afterEach(() => jest.restoreAllMocks());

afterAll(async () => {
  if (!w) return;
  await clean();
  await ownerLocale('es');
  await w.h.prisma.priceReviewCase.deleteMany({ where: { cardId: { in: cardIds } } });
  await w.h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
  await w.h.prisma.card.deleteMany({ where: { id: { in: cardIds } } }).catch(() => undefined);
  await w.h.prisma.cardSet.deleteMany({ where: { id: setId } }).catch(() => undefined);
  await w.close();
});

describe('CR-1 — 74 liberaciones en un día', () => {
  /** COR-T1: hora fija (mediodía de México). Solo se finge `Date`; la hora de las filas, que pone la base, se fija aparte. */
  const DAY = '2033-06-15';
  beforeEach(() => {
    jest.useFakeTimers({
      now: mx(DAY, 12),
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
  });
  afterEach(() => jest.useRealTimers());

  it('0 correos al liberar, 74 filas y 1 resumen con «74»', async () => {
    /** COR-Q8: la hora de la base (el reloj real, que el `Date` fingido no toca) antes y después de liberar. */
    const dbNow = async () => (await w.h.prisma.$queryRaw<{ t: Date }[]>`SELECT (clock_timestamp() AT TIME ZONE 'UTC')::timestamp(3) AS t`)[0].t.getTime();
    const before = await dbNow();
    const ids: string[] = [];
    for (let i = 0; i < 74; i += 1) ids.push(await held({ ageDays: 3 }));
    for (const id of ids) await sweep(id);
    expect(w.mail.sent).toHaveLength(0);
    const rows = await audits(RELEASED);
    expect(rows).toHaveLength(74);
    const all = await cases(ids[0]);
    const first = all[all.length - 1];
    expect(first).toMatchObject({ status: 'superseded', resolvedAction: 'auto_expire' });
    const row = rows.find((r) => r.entityId === first.id)!;
    expect(row).toMatchObject({ entityType: 'PriceReviewCase', actorUserId: null });
    expect(row.after).toEqual({ cardId: ids[0], productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', fromCents: BASE, toCents: CAND, days: 3 });

    // COR-Q8: antes de fijar la hora, cada fila lleva la de AHORA (una fechada en otro momento caería en el resumen de otro día).
    const after = await dbNow();
    expect(rows.filter((x) => x.createdAt.getTime() < before - 60_000 || x.createdAt.getTime() > after + 60_000)).toEqual([]);

    await w.h.prisma.auditLog.updateMany({ where: { action: RELEASED }, data: { createdAt: mx(DAY, 12) } });
    const r = await cronFor(DAY);
    expect(r.status).toBe('sent');
    expect(mine()).toHaveLength(1);
    expect(mine()[0].text).toContain('Se publicaron 74 precios que estaban retenidos.');
    expect(mine()[0].text).toContain('Los otros 69 también quedaron publicados.');
  });
});

describe('CR-2 — los 5 cambios más grandes', () => {
  it('7 cambios (con una baja grande) ⇒ los 5 de mayor diferencia absoluta, en orden, y «Los otros 2»', async () => {
    const day = '2034-03-10';
    const spec: [string, number, number, number][] = [
      ['Porcentaje Alto', 100, 1_000, 7], // +900 %, la menor diferencia salvo una
      ['Diminuta', 50, 90, 8],
      ['Baja Grande', 500_000, 350_000, 20], // −150 000
      ['Mayor', 1_000_000, 1_200_000, 19], // +200 000
      ['Cuarta', 200_000, 250_000, 18],
      ['Tercera', 100_000, 170_000, 17],
      ['Quinta', 90_000, 130_000, 16],
    ];
    const made: Record<string, { name: string; number: string }> = {};
    for (const [name, from, to, h] of spec) {
      const c = await card(`${name} ${run}`);
      made[name] = c;
      await released(day, { cardId: c.id, from, to, h });
    }
    expect((await cronFor(day)).status).toBe('sent');
    const text = mine()[0].text!;
    const set = `Set Resumen ${run}`;
    const ln = (n: string, a: string, b: string) => `${made[n].name} ${made[n].number} (${set}) · Normal · mercado ${a} → ${b}`;
    const block = text.slice(text.indexOf('Precios liberados'), text.indexOf('Son precios de mercado'));
    expect(block.split('\n').map((s) => s.trim()).filter(Boolean)).toEqual([
      'Precios liberados',
      'Se publicaron 7 precios que estaban retenidos.',
      'Los cambios más grandes:',
      ln('Mayor', 'MX$10,000.00', 'MX$12,000.00'),
      ln('Baja Grande', 'MX$5,000.00', 'MX$3,500.00'),
      ln('Tercera', 'MX$1,000.00', 'MX$1,700.00'),
      ln('Cuarta', 'MX$2,000.00', 'MX$2,500.00'),
      ln('Quinta', 'MX$900.00', 'MX$1,300.00'),
      'Los otros 2 también quedaron publicados.',
    ]);
    expect(text).toContain('Son precios de mercado; el de venta se calcula a partir de ellos. Si alguno no te parece: Inventario (editar) → Master Set → la carta → Precios → Venta → «Override» → «Guardar precios». Ojo: lo que escribes en «Override» es antes de IVA y comisión de cobro; según tus ajustes, el cliente puede pagar más. «Efectivo» tampoco los incluye.');
    const link = text.split('\n').find((s) => s.startsWith('Abrir Inventario: '))!;
    expect(link).toMatch(/\/es\/admin\/m1$/);
    expect(mine()[0].html).toContain('Abrir Inventario');
    expect(mine()[0].html).toContain(`href="${link.slice('Abrir Inventario: '.length)}"`);
  });

  it.each([
    ['es', '2034-03-22', 'El otro también quedó publicado.', 'Se publicaron 6 precios que estaban retenidos.', 'Los otros 1'],
    ['en', '2034-03-26', 'The other one was published too.', '6 held prices were published.', 'The other 1 '],
  ] as const)('con 6 cambios el sexto se dice en singular (%s)', async (locale, day, expected, header, wrong) => {
    const c = await card();
    for (let i = 1; i <= 6; i += 1) await released(day, { cardId: c.id, from: 1_000, to: 1_000 + i * 100 });
    await ownerLocale(locale);
    try {
      expect((await cronFor(day)).status).toBe('sent');
    } finally {
      await ownerLocale('es');
    }
    const m = mine()[0];
    const lines = m.text!.split('\n').map((s) => s.trim());
    expect(lines).toContain(header);
    expect(lines).toContain(expected);
    expect(m.html).toContain(expected);
    expect(m.text).not.toContain(wrong);
  });

  it('empate en diferencia ⇒ primero el de mayor precio nuevo, luego `entityId`; gradeada con su grado; carta no hallada ⇒ su id; 1 solo cambio en singular; inglés', async () => {
    const day = '2034-03-14';
    const a = await card(`Empate Bajo ${run}`);
    const b = await card(`Empate Alto ${run}`);
    const g = await card(`Gradeada ${run}`);
    const ghost = randomUUID();
    await released(day, { cardId: a.id, from: 1_000, to: 2_000 });
    await released(day, { cardId: b.id, from: 9_000, to: 10_000, finish: 'reverse_holo' });
    await released(day, { cardId: g.id, from: 8_000, to: 9_000, productType: 'graded', gradeKey: 'psa:10', finish: 'holofoil' });
    await released(day, { cardId: ghost, from: 900, to: 1_900, entityId: '00000000-0000-0000-0000-000000000001' });
    await ownerLocale('en');
    try {
      expect((await cronFor(day)).status).toBe('sent');
    } finally {
      await ownerLocale('es');
    }
    const text = mine()[0].text!;
    const set = `Set Resumen ${run}`;
    const order = [
      `${b.name} ${b.number} (${set}) · Reverse Holofoil · market MX$90.00 → MX$100.00`,
      `${g.name} ${g.number} (${set}) · Holofoil · PSA10 · market MX$80.00 → MX$90.00`,
      `${a.name} ${a.number} (${set}) · Normal · market MX$10.00 → MX$20.00`,
      `${ghost} · Normal · market MX$9.00 → MX$19.00`,
    ];
    const at = order.map((s) => text.indexOf(s));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
    expect(text).toContain('Released prices');
    expect(text).toContain('4 held prices were published.');
    expect(text).toContain('Biggest changes:');
    expect(text).toContain('These are market prices; the selling price is worked out from them. If you disagree with one: Inventory (edit) → Master Set → the card → Prices → Sell → “Override” → “Save prices”. Note: what you type in “Override” is before VAT and the payment fee; depending on your settings, the customer may pay more. “Effective” does not include them either.');
    const link = text.split('\n').find((s) => s.startsWith('Open Inventory: '))!;
    expect(link).toMatch(/\/en\/admin\/m1$/);
    expect(mine()[0].html).toContain('Open Inventory');
    expect(mine()[0].html).toContain(`href="${link.slice('Open Inventory: '.length)}"`);
    expect(text).not.toContain('were published too');

    const one = '2034-03-18';
    await released(one, { cardId: a.id, from: 1_000, to: 2_000 });
    w.mail.reset();
    expect((await cronFor(one)).status).toBe('sent');
    expect(mine()[0].text).toContain('Se publicó 1 precio que estaba retenido.');
    expect(mine()[0].text).toContain('El cambio:');
  });
});

describe('CR-3 — una fila por liberación, en la MISMA transacción que el cierre', () => {
  it('barrido repetido (N=10) y simultáneo (N=5) ⇒ 1 fila por liberación', async () => {
    const k = await held({ ageDays: 3 });
    for (let i = 0; i < 10; i += 1) await sweep(k);
    const many: string[] = [];
    for (let i = 0; i < 10; i += 1) many.push(await held({ ageDays: 3 }));
    await Promise.all(many.map((id) => Promise.all([0, 1, 2, 3, 4].map(() => sweep(id)))));
    for (const id of [k, ...many]) {
      const closed = (await cases(id)).filter((c) => c.resolvedAction === 'auto_expire');
      expect(closed).toHaveLength(1);
      expect(await audits(RELEASED, closed[0].id)).toHaveLength(1);
    }
    expect(await audits(RELEASED)).toHaveLength(11);
  });

  it('si falla la auditoría, el caso NO queda cerrado; al barrido siguiente se libera con su fila', async () => {
    const k = await held({ ageDays: 3 });
    const audit = w.h.app.get(AuditService);
    const real = audit.log.bind(audit);
    const spy = jest.spyOn(audit, 'log').mockImplementation(async (e, tx) => {
      if (e.action === RELEASED) throw new Error('CR-3: la bitácora no responde');
      return real(e, tx);
    });
    await sweep(k);
    expect(spy.mock.calls.some(([e]) => e.action === RELEASED)).toBe(true); // control: el doble sí corrió
    expect(await openCases(k)).toHaveLength(1);
    expect((await cases(k)).some((c) => c.resolvedAction === 'auto_expire')).toBe(false);
    spy.mockRestore();
    await sweep(k);
    expect(await openCases(k)).toHaveLength(0);
    expect(await audits(RELEASED)).toHaveLength(1);
  });

  it('«sin asentarse»: 0 correos, 1 fila por cadena+edad (también tras reiniciar) y, si no se puede escribir, el barrido siguiente reintenta', async () => {
    const review = w.h.app.get(PriceReviewService);
    const audit = w.h.app.get(AuditService);
    const k = await held({ ageDays: 3, proposals: [14_000, 20_000, 14_000], todayCents: 20_000 });
    const real = audit.log.bind(audit);
    const spy = jest.spyOn(audit, 'log').mockImplementation(async (e, tx) => {
      if (e.action === STUCK) throw new Error('CR-3: la bitácora no responde');
      return real(e, tx);
    });
    await expect(sweep(k)).resolves.toBeUndefined();
    expect(spy.mock.calls.some(([e]) => e.action === STUCK)).toBe(true);
    expect(await audits(STUCK)).toHaveLength(0);
    spy.mockRestore();
    await sweep(k);
    expect(await audits(STUCK)).toHaveLength(1); // el barrido SIGUIENTE reintenta (sin reiniciar)
    await sweep(k);
    (review as unknown as { stuckNoticed: Set<string> }).stuckNoticed.clear(); // «reinicio» del proceso
    await sweep(k);
    const rows = await audits(STUCK);
    expect(rows).toHaveLength(1);
    const [open] = await openCases(k);
    const start = open.chainStartedAt!.toISOString();
    expect(rows[0]).toMatchObject({ entityType: 'PriceReviewCase', entityId: `price-hold-stuck:${k}:raw:raw:NM:normal:${start}:3` });
    expect(rows[0].after).toEqual({ cardId: k, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', caseId: open.id, fromCents: BASE, toCents: 20_000, days: 3 });
    expect(w.mail.sent).toHaveLength(0);
  });
});

describe('CR-11 — si falla la fila de una variante, las demás reciben su freno', () => {
  const key = (cardId: string) => ({ cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'normal' as const });
  const paths: [string, (ids: string[]) => Promise<void>][] = [
    ['el barrido de precios (`runPriceCandado`)', (ids) => (ingest as unknown as { runPriceCandado(k: unknown[]): Promise<void> }).runPriceCandado(ids.map(key))],
    ['lo ya escrito (`recordWritten`)', (ids) => w.h.app.get(AutoLinkPriceGate).recordWritten(ids.map((cardId) => ({ cardId, finish: 'normal' as const })))],
  ];

  it.each(paths)('%s: la primera sigue retenida (con su clave en el error) y la segunda, con salto, tiene su caso', async (_name, sweepBoth) => {
    const first = await held({ ageDays: 3 });
    const second = (await card()).id;
    await quoteRow(second, BASE, daysAgo(1));
    await quoteRow(second, CAND, today());
    expect(await cases(second)).toHaveLength(0);
    const audit = w.h.app.get(AuditService);
    const real = audit.log.bind(audit);
    const spy = jest.spyOn(audit, 'log').mockImplementation(async (e, tx) => {
      if (e.action === RELEASED && (e.after as { cardId?: string }).cardId === first) throw new Error('CR-11: la bitácora no responde');
      return real(e, tx);
    });
    const errors = jest.spyOn(Logger.prototype, 'error');
    await expect(sweepBoth([first, second])).resolves.toBeUndefined();
    expect(spy.mock.calls.some(([e]) => e.action === RELEASED)).toBe(true); // control: el doble sí corrió
    expect(await openCases(first)).toHaveLength(1);
    expect((await cases(first)).some((c) => c.resolvedAction === 'auto_expire')).toBe(false);
    expect(await openCases(second)).toHaveLength(1);
    expect(errors.mock.calls.some(([m]) => String(m).includes(variantKey(key(first))))).toBe(true);
    // El barrido siguiente reintenta la primera.
    spy.mockRestore();
    await sweepBoth([first, second]);
    expect(await openCases(first)).toHaveLength(0);
    expect(await audits(RELEASED)).toHaveLength(1);
  });
});

describe('CR-4 — envío que falla, días atrasados y atascados', () => {
  it('falla ⇒ `failed`; el tick siguiente lo manda completo; otro tick ⇒ `skipped`', async () => {
    const day = '2034-04-02';
    const c = await card();
    await released(day, { cardId: c.id, from: 1_000, to: 2_000 });
    await vendor(day, { brand: `Puesto ${run}` });
    w.mail.failNext = 1;
    expect((await cronFor(day)).status).toBe('failed');
    expect(w.mail.sent).toHaveLength(0);
    expect((await cronFor(day, 9)).status).toBe('sent');
    expect(mine()).toHaveLength(1);
    expect(mine()[0].text).toContain('Se publicó 1 precio que estaba retenido.');
    expect(mine()[0].text).toContain(`Puesto ${run} · Pokémon`);
    expect((await cronFor(day, 10)).status).toBe('skipped');
    expect(mine()).toHaveLength(1);
    expect((await rowOf(day))!.attempts).toBe(2);
  });

  it('un `failed` de hace 3 días (y de hace 7) se recupera; uno de 8 se abandona; el resultado es el de AYER', async () => {
    const yesterday = '2034-04-20';
    const mk = (day: string) => w.h.prisma.spendDigestRun.create({ data: { day: new Date(`${day}T00:00:00.000Z`), status: 'failed', alertCount: 0, attempts: 1 } });
    const c = await card();
    for (const back of [3, 7, 8]) {
      const day = plus(yesterday, -back);
      await mk(day);
      await released(day, { cardId: c.id, from: 1_000, to: 1_000 + back });
    }
    const r = await cronFor(yesterday);
    expect(r).toEqual({ day: yesterday, status: 'empty', alertCount: 0 });
    expect((await rowOf(plus(yesterday, -3)))!.status).toBe('sent');
    expect((await rowOf(plus(yesterday, -7)))!.status).toBe('sent');
    expect((await rowOf(plus(yesterday, -8)))!.status).toBe('failed');
    expect(mine()).toHaveLength(2);
    expect(mine().map((m) => m.subject)).toEqual(['Resumen de gasto del 13 de abril', 'Resumen de gasto del 17 de abril']);
  });

  it('`sending` de 31 min se reclama; de 5 min no; sin `sentAt` no se toca; al reservar se graba la hora', async () => {
    const c = await card();
    const now = mx('2034-05-02', 9);
    const seed = async (day: string, sentAt: Date | null) => {
      await w.h.prisma.spendDigestRun.create({ data: { day: new Date(`${day}T00:00:00.000Z`), status: 'sending', alertCount: 0, attempts: 1, sentAt } });
      await released(day, { cardId: c.id, from: 1_000, to: 2_000 });
    };
    await seed('2034-05-01', new Date(now.getTime() - 5 * 60_000)); // ayer, 5 min
    expect((await digest.run({ now })).status).toBe('skipped');
    await seed('2034-04-30', new Date(now.getTime() - 31 * 60_000)); // atrasado, 31 min
    await seed('2034-04-29', new Date(now.getTime() - 5 * 60_000)); // atrasado, 5 min
    await seed('2034-04-28', null);
    await digest.run({ now });
    expect((await rowOf('2034-04-30'))!.status).toBe('sent');
    expect((await rowOf('2034-04-29'))!.status).toBe('sending');
    expect((await rowOf('2034-04-28'))!.status).toBe('sending');
    expect((await rowOf('2034-05-01'))!.status).toBe('sending');
    expect(mine()).toHaveLength(1);
    // 31 min después de su reserva, el de AYER también se reclama.
    expect((await digest.run({ now: new Date(now.getTime() + 27 * 60_000) })).status).toBe('sent');

    // La hora se graba al RESERVAR (también al insertar), antes de mandar.
    const day = '2034-05-10';
    await released(day, { cardId: c.id, from: 1_000, to: 2_000 });
    const seen: (string | null)[] = [];
    const realSend = w.mail.send.bind(w.mail);
    jest.spyOn(w.mail, 'send').mockImplementation(async (msg) => {
      const row = await rowOf(day);
      seen.push(row?.status === 'sending' ? (row.sentAt?.toISOString() ?? null) : 'otro');
      return realSend(msg);
    });
    expect((await cronFor(day)).status).toBe('sent');
    expect(seen).toEqual([mx(plus(day, 1), 8).toISOString()]);
  });
});

describe('CR-12 — tope de intentos por día resumido', () => {
  const HOURS = 8 * 24;
  const subject = (day: string) => `Resumen de gasto del ${Number(day.slice(8))} de ${new Intl.DateTimeFormat('es-MX', { month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00.000Z`))}`;
  const tick = (day: string, i: number) => new Date(mx(plus(day, 1), 8).getTime() + i * 3_600_000);

  /** El proveedor ACEPTA y la escritura posterior falla en la base (un disparador real sobre la fila de `day`). */
  async function withBrokenWrite(day: string, statuses: string[], body: () => Promise<void>) {
    const name = `cr12_${run}`;
    await w.h.prisma.$executeRawUnsafe(`CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'CR-12: la base no anota'; END $$`);
    await w.h.prisma.$executeRawUnsafe(
      `CREATE TRIGGER ${name} BEFORE UPDATE ON "SpendDigestRun" FOR EACH ROW WHEN (NEW.day = DATE '${day}' AND NEW.status::text IN (${statuses.map((s) => `'${s}'`).join(',')})) EXECUTE FUNCTION ${name}()`,
    );
    try {
      await body();
    } finally {
      await w.h.prisma.$executeRawUnsafe(`DROP TRIGGER ${name} ON "SpendDigestRun"`);
      await w.h.prisma.$executeRawUnsafe(`DROP FUNCTION ${name}()`);
    }
  }

  it.each([
    ['queda `failed`', '2035-02-02', ['sent'], 'failed'],
    ['queda atascada en `sending`', '2035-02-14', ['sent', 'failed'], 'sending'],
  ])('el proveedor acepta y `sent` nunca se anota (la fila %s), un tick por hora 8 días ⇒ 6 copias', async (_n, day, broken, status) => {
    await vendor(day, { brand: `Puesto Tope ${run}` });
    const errors = jest.spyOn(Logger.prototype, 'error');
    await withBrokenWrite(day, broken, async () => {
      for (let i = 0; i < HOURS; i += 1) await digest.run({ now: tick(day, i) }).catch(() => undefined);
    });
    expect(mine().filter((m) => m.subject === subject(day))).toHaveLength(6);
    expect((await rowOf(day))!).toMatchObject({ status, attempts: 6 });
    expect(errors.mock.calls.some(([m]) => String(m).includes(day) && String(m).includes('6 intentos'))).toBe(true);
    // El reenvío manual (`day`) no tiene tope.
    if (status === 'failed') {
      expect((await digest.run({ day, now: tick(day, HOURS) })).status).toBe('sent');
      expect((await rowOf(day))!.attempts).toBe(7);
    }
  });

  it('proveedor caído 3 intentos y sano al día siguiente ⇒ 1 copia (el 4.º espera 23 h desde el 3.º)', async () => {
    const day = '2035-03-02';
    await vendor(day, { brand: `Puesto Caído ${run}` });
    w.mail.failNext = 3;
    for (const h of [8, 9, 10]) expect((await cronFor(day, h)).status).toBe('failed');
    expect((await cronFor(day, 11)).status).toBe('skipped');
    const next = plus(day, 1);
    await digest.run({ now: mx(plus(next, 1), 8) }); // 22 h después: todavía no
    expect((await rowOf(day))!).toMatchObject({ status: 'failed', attempts: 3 });
    await digest.run({ now: mx(plus(next, 1), 9) }); // 23 h
    expect((await rowOf(day))!).toMatchObject({ status: 'sent', attempts: 4 });
    expect(mine().filter((m) => m.subject === subject(day))).toHaveLength(1);
  });

  it('una fila `failed` sin `sentAt` con 3 a 5 intentos se reclama; con 6, nunca sola', async () => {
    const day = '2035-03-12';
    await vendor(day, { brand: `Puesto Sin Hora ${run}` });
    const date = new Date(`${day}T00:00:00.000Z`);
    await w.h.prisma.spendDigestRun.create({ data: { day: date, status: 'failed', alertCount: 0, attempts: 6, sentAt: null } });
    expect((await cronFor(day)).status).toBe('skipped');
    await w.h.prisma.spendDigestRun.update({ where: { day: date }, data: { attempts: 5 } });
    expect((await cronFor(day)).status).toBe('sent');
  });
});

describe('COR-T2 — la reserva del día, con varias corridas a la vez', () => {
  it('un `failed` y 5 corridas simultáneas (10 días) ⇒ 1 copia por día y 1 solo intento más', async () => {
    for (let n = 1; n <= 10; n += 1) {
      const day = `2035-05-${String(n).padStart(2, '0')}`;
      await w.h.prisma.spendDigestRun.deleteMany({});
      await w.h.prisma.spendDigestRun.create({ data: { day: new Date(`${day}T00:00:00.000Z`), status: 'failed', alertCount: 0, attempts: 1 } });
      await vendor(day, { brand: `Puesto Reserva ${run}` });
      w.mail.reset();
      const results = await Promise.all(Array.from({ length: 5 }, () => cronFor(day)));
      expect({ day, copies: mine().length }).toEqual({ day, copies: 1 });
      expect(results.map((r) => r.status).sort()).toEqual(['sent', 'skipped', 'skipped', 'skipped', 'skipped']);
      expect((await rowOf(day))!).toMatchObject({ status: 'sent', attempts: 2 });
    }
  });
});

describe('CR-13 — el resumen atrasado', () => {
  it.each([
    ['es', '2035-04-02', 'Ventas del 2 de abril: 3 pedidos · MX$123.45 · ticket MX$41.15', 'Ventas de ayer: 3 pedidos · MX$123.45 · ticket MX$41.15', 'Ventas de ayer', 'Por recoger en persona: 2'],
    ['en', '2035-04-12', 'Sales for April 12: 3 orders · MX$123.45 · ticket MX$41.15', "Yesterday's sales: 3 orders · MX$123.45 · ticket MX$41.15", "Yesterday's sales", 'To pick up in person: 2'],
  ] as const)('dice «Ventas del {fecha}» y va sin línea operativa; el de ayer, como hoy (%s)', async (locale, day, late, fresh, freshLabel, ops) => {
    jest.spyOn(w.h.app.get(SalesAnalyticsService), 'dayFigures').mockResolvedValue({ orders: 3, chargedCents: 12_345, avgTicketCents: 4_115 } as never);
    jest.spyOn(w.h.app.get(PickupService), 'dailySummary').mockResolvedValue({ toPickUp: 2, oldestSettledAt: null, overdue: 0 } as never);
    await w.h.prisma.spendDigestRun.create({ data: { day: new Date(`${day}T00:00:00.000Z`), status: 'failed', alertCount: 0, attempts: 1 } });
    await ownerLocale(locale);
    try {
      expect((await cronFor(plus(day, 2))).status).toBe('sent');
    } finally {
      await ownerLocale('es');
    }
    expect((await rowOf(day))!.status).toBe('sent');
    expect(mine()).toHaveLength(2);
    const [current, old] = mine(); // primero ayer, después el atrasado
    const lines = (m: { text?: string }) => m.text!.split('\n').map((s) => s.trim());
    expect(lines(old)).toContain(late);
    expect(old.html).toContain(late.split(':')[0]);
    expect(old.text).not.toContain(freshLabel);
    expect(old.text).not.toContain(ops);
    expect(lines(current)).toContain(fresh);
    expect(lines(current)).toContain(ops);
  });
});

describe('CR-5 — qué basta para que salga', () => {
  it('solo vendedores, solo liberados o solo sin asentarse ⇒ `sent`; con 0 de todo ⇒ `empty`', async () => {
    await vendor('2034-06-01');
    expect((await cronFor('2034-06-01')).status).toBe('sent');
    const c = await card();
    await released('2034-06-04', { cardId: c.id, from: 1_000, to: 2_000 });
    expect((await cronFor('2034-06-04')).status).toBe('sent');
    await stuckRow('2034-06-07', 'nk-uno', 0);
    await stuckRow('2034-06-07', 'nk-uno', 23); // la misma pareja dos veces cuenta 1
    await stuckRow('2034-06-07', 'nk-dos');
    w.mail.reset();
    expect((await cronFor('2034-06-07')).status).toBe('sent');
    const m = mine()[0];
    expect(m.text).toContain('Revisión de precios');
    expect(m.text).toContain('Precios retenidos sin asentarse: 2. El precio nuevo sigue retenido.');
    expect(m.text).toContain('Ver precios por revisar: ');
    expect(m.text).toContain('/es/admin/m10#precios-por-revisar');
    expect(m.html).toContain('/es/admin/m10#precios-por-revisar');
    expect(m.text).not.toContain('Precios liberados'); // bloque sin datos ⇒ ni título
    expect(m.text).not.toContain('Vendedores del Card Show');
    expect(m.text).not.toContain('Falta una parte');
    w.mail.reset();
    expect((await cronFor('2034-06-10')).status).toBe('empty');
    expect(w.mail.sent).toHaveLength(0);
  });
});

describe('CR-6 — bloque de vendedores sin datos de contacto', () => {
  it('ni teléfono, ni correo, ni apellido completo; negocio o nombre e inicial; patrocinador; 30 renglones y «Y 2 más.»', async () => {
    const day = '2034-07-02';
    const seeded: { email: string }[] = [];
    seeded.push(await vendor(day, { firstName: 'Bruno', lastName: 'Qwertyson', brand: null, vendorGame: 'lorcana', h: 1, phone: '5598765432' }));
    seeded.push(await vendor(day, { firstName: 'Carla', lastName: 'Poiuytrez', brand: 'Cartas <Luna> & Co', contactKind: 'sponsor', h: 2, status: 'queued' }));
    seeded.push(await vendor(day, { firstName: 'Dario', lastName: null, brand: null, vendorGame: null, h: 3, status: 'queued' }));
    seeded.push(await vendor(day, { brand: `N${'e'.repeat(80)}`, vendorGame: null, h: 4, status: 'skipped' }));
    for (let i = 0; i < 28; i += 1) seeded.push(await vendor(day, { brand: `Puesto ${i}`, h: 5, m: i }));
    await vendor('2034-07-03', { brand: 'De otro día' });
    expect((await cronFor(day)).status).toBe('sent');
    const m = mine()[0];
    const text = m.text!;
    expect(text).toContain('Vendedores del Card Show');
    expect(text).toContain('32 vendedores nuevos en «Avísame del próximo»:');
    const rows = text.split('\n').map((s) => s.trim());
    expect(rows).toContain('Bruno Q. · Lorcana');
    expect(rows).toContain('Cartas <Luna> & Co · Pokémon · ya es patrocinador');
    expect(rows).toContain('Dario');
    expect(rows).toContain(`N${'e'.repeat(59)}`);
    expect(rows).toContain('Puesto 25 · Pokémon');
    expect(rows).not.toContain('Puesto 26 · Pokémon');
    expect(rows).toContain('Y 2 más.');
    expect(rows.indexOf('Bruno Q. · Lorcana')).toBeLessThan(rows.indexOf('Cartas <Luna> & Co · Pokémon · ya es patrocinador'));
    expect(text).toContain('Teléfono y correo: en Card Show, pestaña Contactos.');
    expect(text).toContain('Ver contactos: ');
    expect(text).toContain('/es/admin/card-show?tab=contactos');
    expect(text).not.toContain('tab=contacts');
    const all = `${m.subject}\n${text}\n${m.html}`;
    expect(m.html).toContain('Cartas &lt;Luna&gt; &amp; Co');
    expect(m.html).not.toContain('<Luna>');
    for (const banned of ['5598765432', '5500112233', 'Qwertyson', 'Poiuytrez', 'Zzyzxa', '@vendedor.test', 'De otro día']) expect(all).not.toContain(banned);
    for (const s of seeded) expect(all).not.toContain(s.email);
  });

  it('en inglés, 1 solo vendedor', async () => {
    const day = '2034-07-10';
    await vendor(day, { brand: 'Stall One', contactKind: 'sponsor' });
    await ownerLocale('en');
    try {
      expect((await cronFor(day)).status).toBe('sent');
    } finally {
      await ownerLocale('es');
    }
    const text = mine()[0].text!;
    expect(text).toContain('Card Show vendors');
    expect(text).toContain('1 new vendor on the notify-me list:');
    expect(text).toContain('Stall One · Pokémon · already a sponsor');
    expect(text).toContain('Phone and email: Card Show, Contacts tab.');
    expect(text).toContain('View contacts: ');
    expect(text).toContain('/en/admin/card-show?tab=contactos');
  });

  it('⛔ el bloque de vendedores no se pinta a un destinatario @jakomi.mx', async () => {
    const day = '2034-07-14';
    await vendor(day, { brand: `Puesto Oculto ${run}` });
    const c = await card();
    await released(day, { cardId: c.id, from: 1_000, to: 2_000 });
    const jk = `cr-${run}@jakomi.mx`;
    await w.h.prisma.user.update({ where: { id: w.owner.id }, data: { email: jk } });
    try {
      expect((await cronFor(day)).status).toBe('sent');
    } finally {
      await w.h.prisma.user.update({ where: { id: w.owner.id }, data: { email: w.owner.email } });
    }
    expect(w.mail.sent).toHaveLength(1);
    expect(w.mail.sent[0].to).toBe(jk);
    const all = `${w.mail.sent[0].text}\n${w.mail.sent[0].html}`;
    expect(all).toContain('Precios liberados');
    expect(all).not.toContain('Puesto Oculto');
    expect(all).not.toContain('Vendedores del Card Show');
  });
});

describe('CR-7 — el aviso suelto de vendedor va solo a la otra dirección', () => {
  const params = { firstName: 'Ana', lastName: 'Lopez', phone: '5512345678', email: 'ana@vendedor.test', brand: 'Cartas Ana', vendorGame: 'pokemon', upgraded: false, adminLink: 'http://localhost:3000/es/admin/card-show' };
  const withVar = (value: string) => {
    const cfg = w.h.app.get(ConfigService);
    const real = cfg.get.bind(cfg);
    jest.spyOn(cfg, 'get').mockImplementation(((k: string, ...r: unknown[]) => (k === ENV.INTERNAL_RECIPIENTS ? value : (real as (...a: unknown[]) => unknown)(k, ...r))) as never);
  };

  it.each([
    ['variable vacía', ''],
    ['variable con un tercer buzón', 'uno@tercero.test, dos@tercero.test'],
  ])('vendedor, %s ⇒ Para = INTERNAL_NOTICE_CC, sin copia; asunto y cuerpo iguales', async (_n, value) => {
    withVar(value);
    expect(await w.h.app.get(CardShowMailService).sendSignupInternal({ kind: 'vendor', ...params })).toBe(true);
    expect(w.mail.sent).toHaveLength(1);
    const m = w.mail.sent[0];
    expect(m.to).toBe(INTERNAL_NOTICE_CC.join(', '));
    expect(m.cc ?? []).toEqual([]);
    const r = renderSignupInternal({ kind: 'vendor', ...params });
    expect([m.subject, m.text, m.html]).toEqual([r.subject, r.text, r.html]);
  });

  it('patrocinador: igual que antes (la variable en «Para» y la copia)', async () => {
    withVar('uno@tercero.test');
    await w.h.app.get(CardShowMailService).sendSignupInternal({ kind: 'sponsor', ...params, vendorGame: null });
    expect(w.mail.sent[0].to).toBe('uno@tercero.test');
    expect(w.mail.sent[0].cc).toEqual([...INTERNAL_NOTICE_CC]);
  });
});

describe('CR-9 — un bloque que no se puede leer', () => {
  /** El bloque B lanza SIEMPRE que se le pida el día `day` (los demás días se leen bien). */
  const breakVendors = (day: string) => {
    const d = w.h.prisma.cardShowSignupMail;
    const orig = d.findMany.bind(d);
    return jest.spyOn(d, 'findMany').mockImplementation(((args: { where?: { createdAt?: { gte?: Date } } }) => {
      if (args?.where?.createdAt?.gte?.getTime() === mx(day, 0).getTime()) return Promise.reject(new Error('CR-9: bloque ilegible')) as never;
      return orig(args as Prisma.CardShowSignupMailFindManyArgs);
    }) as never);
  };
  const warning = 'No pude leer los vendedores del Card Show del 1 de agosto. Lo vuelvo a intentar cada mañana durante 7 días.';

  async function sentWithout(day: string) {
    const c = await card();
    await released(day, { cardId: c.id, from: 1_000, to: 2_000 });
    expect((await cronFor(day, 8)).status).toBe('failed');
    expect((await cronFor(day, 9)).status).toBe('failed');
    expect(w.mail.sent).toHaveLength(0);
    expect(await audits(MISSING)).toHaveLength(0);
    expect((await cronFor(day, 10)).status).toBe('sent');
  }

  it('intentos 1 y 2 ⇒ `failed`; el 3 ⇒ 1 correo con lo demás y «Falta una parte»; ya legible ⇒ sale al día siguiente, UNA vez', async () => {
    const day = '2034-08-01';
    await vendor(day, { brand: `Puesto Tardío ${run}` });
    const spy = breakVendors(day);
    await sentWithout(day);
    expect(mine()).toHaveLength(1);
    const text = mine()[0].text!;
    expect(text).toContain('Falta una parte');
    expect(text).toContain(warning);
    expect(text).toContain('Mientras tanto, están en Card Show, pestaña Contactos.');
    expect(text.indexOf('Falta una parte')).toBeLessThan(text.indexOf('Precios liberados'));
    expect(text).toContain('Se publicó 1 precio que estaba retenido.');
    expect(text).not.toContain('Vendedores del Card Show\n');
    expect((await audits(MISSING)).map((a) => a.entityId)).toEqual([`${day}:B`]);

    spy.mockRestore();
    w.mail.reset();
    expect((await cronFor(plus(day, 1))).status).toBe('sent');
    const next = mine()[0].text!;
    expect(next).toContain('Vendedores del Card Show (del 1 de agosto)');
    expect(next).toContain(`Puesto Tardío ${run} · Pokémon`);
    expect(next).not.toContain('Falta una parte');
    expect((await audits(RECOVERED)).map((a) => a.entityId)).toEqual([`${day}:B`]);
    w.mail.reset();
    expect((await cronFor(plus(day, 2))).status).toBe('empty');
    expect(w.mail.sent).toHaveLength(0);
  });

  it('el envío que falla no marca la recuperación (se repite en el siguiente tick)', async () => {
    const day = '2034-08-01';
    await vendor(day, { brand: `Puesto Tardío ${run}` });
    const spy = breakVendors(day);
    await sentWithout(day);
    spy.mockRestore();
    w.mail.reset();
    w.mail.failNext = 1;
    expect((await cronFor(plus(day, 1))).status).toBe('failed');
    expect(await audits(RECOVERED)).toHaveLength(0);
    expect((await cronFor(plus(day, 1), 9)).status).toBe('sent');
    expect(mine()[0].text).toContain('Vendedores del Card Show (del 1 de agosto)');
    expect(await audits(RECOVERED)).toHaveLength(1);
  });

  it('recuperado VACÍO ⇒ «ya pude leer… no había nada», una vez', async () => {
    const day = '2034-08-01';
    const spy = breakVendors(day);
    await sentWithout(day);
    spy.mockRestore();
    w.mail.reset();
    expect((await cronFor(plus(day, 1))).status).toBe('sent');
    expect(mine()[0].text).toContain('Lo que faltaba');
    expect(mine()[0].text).toContain('Ya pude leer los vendedores del Card Show del 1 de agosto: no había nada.');
    expect((await audits(RECOVERED)).map((a) => a.entityId)).toEqual([`${day}:B`]);
    w.mail.reset();
    expect((await cronFor(plus(day, 2))).status).toBe('empty');
    expect(w.mail.sent).toHaveLength(0);
  });

  it('sigue ilegible: calla 7 días y al pasar de 7 avisa que ya no lo intenta, una vez', async () => {
    const day = '2034-08-01';
    breakVendors(day);
    await sentWithout(day);
    w.mail.reset();
    for (let n = 1; n <= 7; n += 1) expect((await cronFor(plus(day, n))).status).toBe('empty');
    expect(w.mail.sent).toHaveLength(0);
    expect((await cronFor(plus(day, 8))).status).toBe('sent');
    expect(mine()[0].text).toContain('No pude leer los vendedores del Card Show del 1 de agosto en 7 días y ya no lo intento.');
    expect((await audits(ABANDONED)).map((a) => a.entityId)).toEqual([`${day}:B`]);
    w.mail.reset();
    expect((await cronFor(plus(day, 9))).status).toBe('empty');
    expect(w.mail.sent).toHaveLength(0);
  });

  it('A y C también son bloques con su propio `try`; en inglés', async () => {
    const day = '2034-09-01';
    const orig = w.h.prisma.auditLog.findMany.bind(w.h.prisma.auditLog);
    jest.spyOn(w.h.prisma.auditLog, 'findMany').mockImplementation(((args: { where?: { action?: unknown } }) => {
      if (args?.where?.action === RELEASED || args?.where?.action === STUCK) return Promise.reject(new Error('CR-9')) as never;
      return orig(args as Prisma.AuditLogFindManyArgs);
    }) as never);
    await vendor(day, { brand: 'Stall' });
    await ownerLocale('en');
    try {
      expect((await cronFor(day, 8)).status).toBe('failed');
      expect((await cronFor(day, 9)).status).toBe('failed');
      expect((await cronFor(day, 10)).status).toBe('sent');
    } finally {
      await ownerLocale('es');
    }
    const text = mine()[0].text!;
    expect(text).toContain('Something is missing');
    expect(text).toContain('I could not read released prices for September 1. I will retry every morning for 7 days.');
    expect(text).toContain('I could not read held prices not settling for September 1. I will retry every morning for 7 days.');
    expect(text).not.toContain('Meanwhile they are in Card Show');
    expect(text).toContain('Card Show vendors');
    jest.restoreAllMocks();
    expect((await audits(MISSING)).map((a) => a.entityId).sort()).toEqual([`${day}:A`, `${day}:C`]);
  });
});

describe('CR-10 — las ventas no se pueden leer y no hay avisos', () => {
  /** `dayFigures` lanza SIEMPRE (el MISMO singleton que inyecta el resumen). */
  const breakSales = () => jest.spyOn(w.h.app.get(SalesAnalyticsService), 'dayFigures').mockRejectedValue(new Error('CR-10: ventas ilegibles'));
  const lines = () => mine()[0].text!.split('\n').map((s) => s.trim());

  async function failsTwiceThenSends(day: string) {
    for (const h of [8, 9]) {
      expect(await cronFor(day, h)).toEqual({ day, status: 'failed', alertCount: 0 });
    }
    expect(w.mail.sent).toHaveLength(0);
    expect(await cronFor(day, 10)).toEqual({ day, status: 'sent', alertCount: 0 });
    expect((await rowOf(day))!).toMatchObject({ status: 'sent', attempts: 3 });
    expect(mine()).toHaveLength(1);
  }

  it('intentos 1 y 2 ⇒ `failed`; el 3 ⇒ 1 correo con los vendedores y el aviso de ventas, `sent`; sin marca ni recuperación', async () => {
    const day = '2034-10-02';
    await vendor(day, { brand: `Puesto Sin Ventas ${run}` });
    const spy = breakSales();
    await failsTwiceThenSends(day);
    const text = mine()[0].text!;
    const warning = 'No pude leer las ventas del 2 de octubre; este resumen va sin ellas.';
    expect(lines()).toContain('Falta una parte');
    expect(lines()).toContain(warning);
    expect(mine()[0].html).toContain(warning);
    expect(lines()).toContain(`Puesto Sin Ventas ${run} · Pokémon`);
    expect(text.indexOf(warning)).toBeLessThan(text.indexOf('Vendedores del Card Show'));
    expect(text).not.toContain('Ventas de ayer');
    expect(text).not.toContain('Lo vuelvo a intentar');
    expect(await audits(MISSING)).toHaveLength(0);

    spy.mockRestore();
    w.mail.reset();
    expect((await cronFor(plus(day, 1))).status).toBe('empty'); // nada que recuperar
    expect(w.mail.sent).toHaveLength(0);
  });

  it('sin nada más que decir ⇒ al 3.er intento sale solo con el aviso (inglés)', async () => {
    const day = '2034-10-06';
    breakSales();
    await ownerLocale('en');
    try {
      await failsTwiceThenSends(day);
    } finally {
      await ownerLocale('es');
    }
    expect(lines()).toContain('Something is missing');
    expect(lines()).toContain('I could not read sales for October 6; this summary goes without them.');
    expect(mine()[0].text).not.toContain("Yesterday's sales");
  });

  it('CONTROL: con un aviso de gasto sale al primer intento, sin la línea y sin el aviso de ventas (como antes)', async () => {
    const day = '2034-10-10';
    const dedupKey = `cr10-${run}`;
    await w.h.prisma.spendAlert.create({
      data: { kind: 'label_cap_warning', severity: 'digest', dedupKey, facts: {}, mailStatus: 'not_applicable', firstOccurredAt: mx(day, 12), lastOccurredAt: mx(day, 12) },
    });
    try {
      breakSales();
      expect(await cronFor(day, 8)).toEqual({ day, status: 'sent', alertCount: 1 });
      expect(mine()[0].text).not.toContain('Falta una parte');
      expect(mine()[0].text).not.toContain('No pude leer las ventas');
      expect(mine()[0].text).not.toContain('Ventas de ayer');
    } finally {
      await w.h.prisma.spendAlert.deleteMany({ where: { dedupKey } });
    }
  });
});
