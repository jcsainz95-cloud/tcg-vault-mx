/**
 * freno-precio.e2e-spec.ts — 💰 FRENO-1…9 (API_CONTRACT_FRENO_PRECIO, dueño 2026-12-14) contra Postgres REAL y la app: **el freno de
 * saltos retiene la base como máximo 3 días.** Con un caso vigente (`open`/`kept`) de edad ≥ 3 días UTC y un candidato estable
 * (capturas diarias ±10 % de su mediana, ≥ 2 días) el barrido publica el candidato (cierra `superseded/auto_expire`, libera venta y
 * compra) y avisa al dueño. El precio a mano gana siempre. El «barrido» es el paso real del candado (`runPriceCandado`).
 * FRENO-10…14 (pestañas de «Precios por revisar») NO van aquí.
 */
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { Finish, PriceReviewStatus, Role } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { markOwner } from './helpers/spend-db';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { SaleDecisionService, SaleItem, isPricePending } from '../../src/modules/pricing/sale-decision.service';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { SEALED_SALE_PRICE_INCLUDE } from '../../src/common/money';
import { PrismaService } from '../../src/prisma/prisma.service';

jest.setTimeout(120_000);

const BASE = 168_504; // la base retenida del Mewtwo (PENDIENTES PRECIO-MEWTWO-PGO31)
const CAND = 14_000; // el mercado nuevo, estable
const last = <T>(a: T[]): T => a[a.length - 1];

describe('E2E — §FRENO-CADUCA: el freno retiene máximo 3 días (FRENO-1…9)', () => {
  let h: E2EHarness;
  let admin: string;
  let ownerId: string;
  let prevOwnerId: string | null;
  let lp: ListingPriceService;
  let decider: SaleDecisionService;
  let ingest: PriceIngestService;
  const run = randomUUID().slice(0, 8);
  let setId: string;
  const cardIds: string[] = [];
  const sent: MailMessage[] = [];
  let seq = 0;
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const today = () => new Date(`${ymd(new Date())}T00:00:00.000Z`);
  const daysAgo = (n: number) => new Date(today().getTime() - n * 86_400_000);
  const at3h = (n: number) => new Date(daysAgo(n).getTime() + 3 * 3_600_000);

  async function card(): Promise<string> {
    seq += 1;
    const c = await h.prisma.card.create({
      data: {
        externalId: `fr-${run}-${seq}`,
        setId,
        name: `Carta Freno ${run} ${seq}`,
        number: String(seq),
        rarity: 'Common',
        rarityCanonical: 'Common',
        imageSmallUrl: `https://images.pokemontcg.io/fr/${seq}.png`,
        availableFinishes: ['normal', 'holofoil', 'reverse_holo'],
      },
    });
    cardIds.push(c.id);
    return c.id;
  }
  async function item(cardId: string, finish: Finish = 'normal', listPriceCents?: number): Promise<string> {
    seq += 1;
    return (
      await h.prisma.inventoryItem.create({
        data: {
          folio: `FR-${run}-${seq}`,
          cardId,
          productType: 'raw',
          rawCondition: 'NM',
          finish,
          ownerType: 'platform',
          status: 'listed',
          acquisitionType: 'compra',
          acquisitionCostCents: 1000,
          firstListedAt: new Date(),
          ...(listPriceCents ? { listPriceCents } : {}),
        },
      })
    ).id;
  }
  async function quoteRow(cardId: string, finish: Finish, cents: number, day: Date) {
    const where = { cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish, source: 'tcgcsv_singles' as const, capturedDate: day, cardProductId: null };
    const n = await h.prisma.priceReference.updateMany({ where, data: { priceMxnCents: cents } });
    if (n.count === 0) {
      await h.prisma.priceReference.create({
        data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish, source: 'tcgcsv_singles', priceMxnCents: cents, capturedDate: day, refKind: 'market' },
      });
    }
  }
  const keyOf = (cardId: string, finish: Finish) => ({ cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish });
  const sweep = (cardId: string, finish: Finish = 'normal') =>
    (ingest as unknown as { runPriceCandado(k: ReturnType<typeof keyOf>[]): Promise<void> }).runPriceCandado([keyOf(cardId, finish)]);
  const cases = (cardId: string, finish: Finish = 'normal') =>
    h.prisma.priceReviewCase.findMany({ where: { cardId, finish }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const mailsOf = (cardId: string) => sent.filter((m) => m.subject && m.text.includes(`Carta Freno ${run} ${cardNumber.get(cardId)} `));
  const cardNumber = new Map<string, number>();
  /** §CORREOS-RESUMEN: lo que antes era un correo suelto es ahora una fila de bitácora por carta. */
  const rowsOf = (cardId: string) =>
    h.prisma.auditLog.findMany({ where: { action: { in: ['pricing.hold_released', 'pricing.hold_stuck'] }, after: { path: ['cardId'], equals: cardId } }, orderBy: { createdAt: 'asc' } });

  /**
   * Un caso retenido de edad `ageDays` con un caso por día (`proposals[i]` = captura del día `ageDays - i`, la última del ayer),
   * el último vigente (`status`), todos con la misma cadena. Cotizaciones del día: `todayCents` (hoy) y `CAND` los días previos.
   */
  async function held(opts: { ageDays: number; proposals?: number[]; status?: PriceReviewStatus; todayCents?: number; baseline?: number | null; finish?: Finish }) {
    const finish = opts.finish ?? 'normal';
    const k = await card();
    cardNumber.set(k, seq);
    const proposals = opts.proposals ?? Array.from({ length: opts.ageDays }, () => CAND);
    for (let d = 1; d <= opts.ageDays; d += 1) await quoteRow(k, finish, CAND, daysAgo(d));
    await quoteRow(k, finish, opts.todayCents ?? CAND, today());
    const start = at3h(opts.ageDays);
    for (let i = 0; i < proposals.length; i += 1) {
      const last = i === proposals.length - 1;
      await h.prisma.priceReviewCase.create({
        data: {
          cardId: k,
          productType: 'raw',
          gradeKey: 'raw:NM',
          finish,
          axis: 'sell',
          proposedMxnCents: proposals[i],
          baselineMxnCents: opts.baseline === undefined ? BASE : opts.baseline,
          jumpFactorMilli: 12_000,
          sourceCount: 1,
          familyCount: 1,
          consensus: false,
          quotesSnapshot: [],
          status: last ? (opts.status ?? 'open') : 'superseded',
          createdAt: at3h(opts.ageDays - i),
          chainStartedAt: start,
        },
      });
    }
    return k;
  }
  async function live(id: string): Promise<number | 'pending'> {
    const it = (await h.prisma.inventoryItem.findUniqueOrThrow({
      where: { id },
      include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
    })) as SaleItem;
    try {
      return (await decider.decide(it, await h.app.get(SettingsService).getIvaDials())).unitPriceCents;
    } catch (e) {
      if (isPricePending(e)) return 'pending';
      throw e;
    }
  }
  /** El `P` que daría una referencia dada (variante de control limpia). */
  async function priceAt(cents: number): Promise<number> {
    const k = await card();
    await quoteRow(k, 'normal', cents, today());
    const id = await item(k);
    const p = await live(id);
    await h.prisma.inventoryItem.delete({ where: { id } });
    if (p === 'pending') throw new Error('control sin precio');
    return p;
  }
  const buyQuote = (cardId: string, finish: Finish) =>
    h.api<{ referencePrice: { status: string } }>('POST', '/buylist/quote', { json: { cardId, productType: 'raw', rawCondition: 'NM', finish } });

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    lp = h.app.get(ListingPriceService);
    decider = h.app.get(SaleDecisionService);
    ingest = h.app.get(PriceIngestService);
    const set = await h.prisma.cardSet.create({ data: { externalId: `fr-${run}`, name: `Set Freno ${run}` } });
    setId = set.id;
    const owner = await h.prisma.user.create({
      data: { role: Role.super_admin, name: `Dueño Freno ${run}`, firstName: 'Dueño', lastName: 'Freno', email: `freno-owner-${run}@e2e.local`, emailVerified: true, phone: '5512340000', locale: 'es' },
    });
    ownerId = owner.id;
    prevOwnerId = (await h.prisma.user.findFirst({ where: { isOwner: true }, select: { id: true } }))?.id ?? null;
    await markOwner(h, ownerId);
    const port = h.app.get<MailPort>(MAIL_PORT);
    jest.spyOn(port, 'send').mockImplementation(async (msg: MailMessage) => {
      sent.push(msg);
      return {};
    });
  }, 180_000);

  afterAll(async () => {
    if (h) {
      await lp?.idle();
      await markOwner(h, prevOwnerId);
      const items = await h.prisma.inventoryItem.findMany({ where: { folio: { startsWith: `FR-${run}-` } }, select: { id: true } });
      const ids = items.map((i) => i.id);
      await h.prisma.inventoryMovement.deleteMany({ where: { itemId: { in: ids } } });
      await h.prisma.inventoryItem.deleteMany({ where: { id: { in: ids } } }).catch(() => undefined);
      await h.prisma.priceReviewCase.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
      await h.prisma.variantPriceOverride.deleteMany({ where: { cardId: { in: cardIds } } }).catch(() => undefined);
      await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } }).catch(() => undefined);
      await h.prisma.cardSet.deleteMany({ where: { id: setId } }).catch(() => undefined);
      await h.prisma.user.deleteMany({ where: { id: ownerId } }).catch(() => undefined);
      await h.close();
    }
  });

  it('FRENO-1 (prueba roja Mewtwo): base 168504, candidato ≈14000 estable 3 días ⇒ publica ≈14000, caso auto_expire y 1 correo', async () => {
    const k = await held({ ageDays: 3, proposals: [14_100, 13_900, 14_000], todayCents: 14_050 });
    const A = await item(k);
    await lp.run('manual_price', [A]);
    const P_BASE = await priceAt(BASE);
    const P_CAND = await priceAt(14_050);
    expect(await live(A)).toBe(P_BASE); // retenida a 168504 antes del barrido
    await sweep(k);
    await lp.idle();
    const cs = await cases(k);
    expect(last(cs)).toMatchObject({ status: 'superseded', resolvedAction: 'auto_expire' });
    expect(cs.filter((c) => c.status === 'open' || c.status === 'kept')).toHaveLength(0);
    expect(await live(A)).toBe(P_CAND); // publica el mercado nuevo, no la base
    const rows = await rowsOf(k);
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe('pricing.hold_released');
    expect(rows[0].after).toMatchObject({ fromCents: BASE, toCents: 14_050 });
  });

  it('FRENO-2: la cadena conserva la fecha del primero (N=10 variantes, 4 renovaciones) y el relleno da la racha correcta', async () => {
    for (let v = 0; v < 10; v += 1) {
      const k = await card();
      await quoteRow(k, 'normal', 1_000, daysAgo(1));
      for (let r = 0; r < 5; r += 1) {
        await quoteRow(k, 'normal', 20_000 + r * 1_000, today());
        await sweep(k);
      }
      const cs = await cases(k);
      expect(cs).toHaveLength(5);
      const starts = new Set(cs.map((c) => c.chainStartedAt?.toISOString()));
      expect(starts.size).toBe(1);
      expect(cs[0].chainStartedAt?.getTime()).toBe(cs[0].createdAt.getTime());
    }
    // Relleno: la sentencia de la migración sobre filas sin cadena. Racha A: días 10-9-8; hueco de 3 días; racha B: 5-4.
    const k = await card();
    const mk = (n: number) =>
      h.prisma.priceReviewCase.create({
        data: { cardId: k, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', axis: 'sell', proposedMxnCents: 100, baselineMxnCents: 50, jumpFactorMilli: 1000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [], status: 'superseded', createdAt: at3h(n) },
      });
    for (const n of [10, 9, 8, 5, 4]) await mk(n);
    const sql = fs.readFileSync(path.join(__dirname, '../../prisma/migrations/20270113000000_price_review_chain_started_at/migration.sql'), 'utf8');
    await h.prisma.$executeRawUnsafe(sql.slice(sql.indexOf('WITH ordered')));
    const got = (await cases(k)).map((c) => ymd(c.chainStartedAt as Date));
    expect(got).toEqual([ymd(daysAgo(10)), ymd(daysAgo(10)), ymd(daysAgo(10)), ymd(daysAgo(5)), ymd(daysAgo(5))]);
  });

  it('FRENO-3: edad 2 días ⇒ sigue la base, 0 correos', async () => {
    const k = await held({ ageDays: 2 });
    const A = await item(k);
    await lp.run('manual_price', [A]);
    const P_BASE = await priceAt(BASE);
    await sweep(k);
    await lp.idle();
    expect(last(await cases(k))?.status).toBe('open');
    expect(await live(A)).toBe(P_BASE);
    expect(mailsOf(k)).toHaveLength(0);
    expect(await rowsOf(k)).toHaveLength(0);
  });

  it('FRENO-4: capturas fuera de ±10 % ⇒ no publica; 1 correo «sin asentarse» a los 3 días y 1 a los 7; sin repetir el mismo día', async () => {
    const k3 = await held({ ageDays: 3, proposals: [14_000, 20_000, 14_000], todayCents: 20_000 });
    await sweep(k3);
    await sweep(k3);
    expect((await cases(k3)).filter((c) => c.status === 'open' || c.status === 'kept')).toHaveLength(1);
    expect((await cases(k3)).some((c) => c.resolvedAction === 'auto_expire')).toBe(false);
    expect(await rowsOf(k3)).toHaveLength(1);
    expect((await rowsOf(k3))[0].action).toBe('pricing.hold_stuck');
    // FRENO-16: la fila apunta al caso VIGENTE (open/kept) de la cadena, nunca al superseded; montos en centavos.
    const vigentes = (await cases(k3)).filter((c) => c.status === 'open' || c.status === 'kept');
    const after = (await rowsOf(k3))[0].after as { caseId: string; fromCents: number; toCents: number };
    expect(after.caseId).toBe(vigentes[0].id);
    for (const c of (await cases(k3)).filter((x) => x.status === 'superseded')) expect(after.caseId).not.toBe(c.id);
    expect(after.fromCents).toBe(BASE);
    expect(after.toCents).toBe(20_000);
    const k7 = await held({ ageDays: 7, proposals: [14_000, 20_000, 14_000, 20_000, 14_000, 20_000, 14_000], todayCents: 20_000 });
    await sweep(k7);
    expect(await rowsOf(k7)).toHaveLength(1);
    const k5 = await held({ ageDays: 5, proposals: [14_000, 20_000, 14_000, 20_000, 14_000], todayCents: 20_000 });
    await sweep(k5);
    expect(mailsOf(k5)).toHaveLength(0); // ni día 3 ni día 7
    expect(await rowsOf(k5)).toHaveLength(0);
    // Una sola captura (o ninguna variación medible) nunca es «estable».
    const { isStableCapture } = await import('../../src/common/robust-market');
    expect(isStableCapture([14_000])).toBe(false);
    expect(isStableCapture([14_000, 14_000])).toBe(true);
    expect(isStableCapture([14_000, 20_000])).toBe(false);
  });

  it('FRENO-15: una captura atípica el día 0 y 8 días estables ⇒ publica a más tardar el día 4 (ventana de 3 días)', async () => {
    const k = await held({ ageDays: 4, proposals: [40_000, CAND, CAND, CAND] });
    await sweep(k);
    expect(last(await cases(k))).toMatchObject({ status: 'superseded', resolvedAction: 'auto_expire' });
    expect(await rowsOf(k)).toHaveLength(1);
    expect((await rowsOf(k))[0].action).toBe('pricing.hold_released');
    // Con atípica DENTRO de la ventana sigue sin publicar.
    const j = await held({ ageDays: 4, proposals: [CAND, CAND, 40_000, CAND], todayCents: CAND });
    await sweep(j);
    expect((await cases(j)).some((c) => c.resolvedAction === 'auto_expire')).toBe(false);
  });

  it('FRENO-17: mercado plano (un solo caso nacido el día 0, candidato constante) ⇒ no publica el día 2 y sí el día 3, con 1 correo', async () => {
    const early = await held({ ageDays: 2, proposals: [CAND] });
    await sweep(early);
    expect((await cases(early)).some((c) => c.resolvedAction === 'auto_expire')).toBe(false);
    expect(mailsOf(early).filter((m) => m.subject.includes('liberado'))).toHaveLength(0);
    expect(await rowsOf(early)).toHaveLength(0);
    const k = await held({ ageDays: 3, proposals: [CAND] });
    await sweep(k);
    expect(last(await cases(k))).toMatchObject({ status: 'superseded', resolvedAction: 'auto_expire' });
    expect(await rowsOf(k)).toHaveLength(1);
    expect((await rowsOf(k))[0].action).toBe('pricing.hold_released');
    // Un pico de 1 día dentro de la ventana (caso nacido ayer con otro valor) sigue sin publicar.
    const j = await held({ ageDays: 3, proposals: [CAND, 40_000], todayCents: CAND });
    await sweep(j);
    expect((await cases(j)).some((c) => c.resolvedAction === 'auto_expire')).toBe(false);
  });

  it('FRENO-5: precio a mano vigente con mercado sin asentarse ⇒ 0 correos (ni «sin asentarse»)', async () => {
    const k = await held({ ageDays: 3, proposals: [14_000, 20_000, 14_000], todayCents: 20_000 });
    await h.prisma.variantPriceOverride.create({ data: { cardId: k, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', sellOverrideCents: 99_900 } });
    await sweep(k);
    expect(mailsOf(k)).toHaveLength(0);
    expect(await rowsOf(k)).toHaveLength(0);
  });

  it('FRENO-7 (carrera determinista): el dueño acepta entre la lectura del barrido y su cierre ⇒ 0 reaperturas', async () => {
    const prisma = h.app.get(PrismaService);
    for (let i = 0; i < 5; i += 1) {
      const k = await held({ ageDays: 1, proposals: [20_000], todayCents: CAND });
      const orig = prisma.priceReviewCase.findFirst.bind(prisma.priceReviewCase);
      const spy = jest.spyOn(prisma.priceReviewCase, 'findFirst').mockImplementationOnce(((args: never) =>
        (orig(args) as unknown as Promise<{ id: string } | null>).then(async (row) => {
          if (row) await h.api('POST', `/admin/pricing/review-queue/${row.id}/resolve`, { token: admin, json: { action: 'accept' } });
          return row;
        })) as never);
      await sweep(k);
      spy.mockRestore();
      expect((await cases(k)).filter((c) => c.status === 'open' || c.status === 'kept')).toHaveLength(0);
    }
  });

  describe('FRENO-5: el precio a mano gana siempre', () => {
    const intact = async (k: string) => {
      const cs = await cases(k);
      expect(cs).toHaveLength(3);
      expect(last(cs)).toMatchObject({ status: 'open', resolvedAction: null });
      expect(mailsOf(k)).toHaveLength(0);
      expect(await rowsOf(k)).toHaveLength(0);
    };
    it('override tier 0 de la referencia', async () => {
      const k = await held({ ageDays: 3 });
      await h.app.get(PricingService).applyManualOverride({ cardId: k, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', priceMxnCents: 50_000 });
      await sweep(k);
      await intact(k);
    });
    it('override de venta de la variante (M-30)', async () => {
      const k = await held({ ageDays: 3 });
      await h.prisma.variantPriceOverride.create({ data: { cardId: k, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', sellOverrideCents: 99_900 } });
      await sweep(k);
      await intact(k);
    });
    it('precio por pieza', async () => {
      const k = await held({ ageDays: 3 });
      await item(k, 'normal', 88_800);
      await sweep(k);
      await intact(k);
    });
  });

  it('FRENO-6: un caso `kept` de 3 días caduca igual; «Conservar» no reinicia la cadena', async () => {
    const k = await held({ ageDays: 3, status: 'kept' });
    await sweep(k);
    expect(last(await cases(k))).toMatchObject({ status: 'superseded', resolvedAction: 'auto_expire' });
    expect(await rowsOf(k)).toHaveLength(1);
    // Conservar un `open` joven no toca `chainStartedAt`; un candidato nuevo hereda la cadena.
    const j = await held({ ageDays: 1, proposals: [14_000] });
    const before = (await cases(j))[0];
    const res = await h.api('POST', `/admin/pricing/review-queue/${before.id}/resolve`, { token: admin, json: { action: 'keep' } });
    expect(res.status).toBe(200);
    const kept = await h.prisma.priceReviewCase.findUniqueOrThrow({ where: { id: before.id } });
    expect(kept.status).toBe('kept');
    expect(kept.chainStartedAt?.getTime()).toBe(before.chainStartedAt?.getTime());
    await quoteRow(j, 'normal', 30_000, today());
    await sweep(j);
    const cs = await cases(j);
    expect(last(cs)?.status).toBe('open');
    expect(last(cs)?.chainStartedAt?.getTime()).toBe(before.chainStartedAt?.getTime());
  });

  it('FRENO-7: barrido repetido N=10 ⇒ 1 correo; carrera dueño vs. barrido N=30 ⇒ 1 ganador, 0 doble publicación', async () => {
    const k = await held({ ageDays: 3 });
    for (let i = 0; i < 10; i += 1) await sweep(k);
    expect((await cases(k)).filter((c) => c.resolvedAction === 'auto_expire')).toHaveLength(1);
    expect((await cases(k)).filter((c) => c.status === 'open' || c.status === 'kept')).toHaveLength(0);
    expect(await rowsOf(k)).toHaveLength(1);

    let sweepWins = 0;
    let humanWins = 0;
    const ks: string[] = [];
    for (let i = 0; i < 30; i += 1) ks.push(await held({ ageDays: 3 }));
    await Promise.all(
      ks.map(async (v) => {
        const open = last(await cases(v))!;
        const [, r] = await Promise.all([
          sweep(v),
          h.api('POST', `/admin/pricing/review-queue/${open.id}/resolve`, { token: admin, json: { action: 'accept' } }),
        ]);
        if (r.status === 200) humanWins += 1;
        else expect(r.status).toBe(409);
      }),
    );
    for (const v of ks) {
      const all = await cases(v);
      const tail = all.filter((c) => c.status !== 'superseded' || c.resolvedAction === 'auto_expire');
      expect(all.filter((c) => c.status === 'open' || c.status === 'kept')).toHaveLength(0); // 0 reaperturas
      expect(all).toHaveLength(3); // ningún caso nuevo
      const closed = last(await cases(v))!;
      if (closed.status === 'accepted') {
        expect(mailsOf(v)).toHaveLength(0);
        expect(await rowsOf(v)).toHaveLength(0);
      } else {
        sweepWins += 1;
        expect(closed).toMatchObject({ status: 'superseded', resolvedAction: 'auto_expire' });
        expect(await rowsOf(v)).toHaveLength(1);
      }
      expect(tail).toHaveLength(1); // exactamente un cierre ganador
    }
    expect(sweepWins + humanWins).toBe(30);
    expect(humanWins).toBeLessThanOrEqual(30);
  });

  it('FRENO-8: con caducidad la compra deja de estar bloqueada y cotiza sobre el precio publicado', async () => {
    const k = await held({ ageDays: 3 });
    expect((await buyQuote(k, 'normal')).body.referencePrice.status).toBe('pending');
    await sweep(k);
    const after = await buyQuote(k, 'normal');
    expect(after.status).toBe(200);
    expect(after.body.referencePrice.status).toBe('priced');
  });

  it('FRENO-9: sin base (`baselineMxnCents=null`) ⇒ sin cambio (mínimo fresco, el caso sigue)', async () => {
    const k = await held({ ageDays: 4, baseline: null });
    await sweep(k);
    const cs = await cases(k);
    expect(last(cs)).toMatchObject({ status: 'open', resolvedAction: null });
    expect(mailsOf(k)).toHaveLength(0);
    expect(await rowsOf(k)).toHaveLength(0);
  });
});
