import { randomUUID } from 'crypto';
/**
 * §PATRON-COMPRA — criterio 17 (los tres correos nombran cada versión con SU nombre) y regla 9d (DTO aditivo), por HTTP contra Postgres real.
 * API_CONTRACT_PATRON_COMPRA. Propiedad: backend.
 */
import { E2EHarness } from './helpers/e2e-app';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { BuylistService } from '../../src/modules/buylist/buylist.service';
import { BUYLIST_MAX_OPEN_KEY } from '../../src/modules/buylist/buylist-open-limit';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';

jest.setTimeout(180_000);

const CLABE = '012345678901234567';
const DIALS = [
  'buylist_spanish_enabled', 'buylist_league_enabled', 'buylist_cap_per_month_cents', 'buylist_cap_per_request_cents', 'buylist_minimum_request_cents',
  'buylist_minimum_offer_net_cents', 'buylist_shipping_fee_cents', 'buylist_operator_offer_cap_cents', 'ine_threshold_cents', BUYLIST_MAX_OPEN_KEY,
] as const;

/** Un producto de la carta: patrón (`code`) o liga (`stampType`), con SU precio de mercado en centavos. */
type Prod = { code: string; label: string; market: number } | { stampType: 'prize_pack' | 'league'; stampLabel: string; market: number };

describe('E2E — §PATRON-COMPRA la versión con patrón se nombra y se puede elegir', () => {
  let h: E2EHarness;
  let customer: string;
  let operator: string;
  let admin: string;
  let userId = '';
  let addressId = '';
  let setId = '';
  let spy: jest.SpyInstance;
  let prevLocale: 'es' | 'en' = 'es';
  const mails: MailMessage[] = [];
  const run = randomUUID().slice(0, 8);
  const prev: Record<string, unknown> = {};
  const cardIds: string[] = [];
  const srIds: string[] = [];
  let pid = 700_000_000 + Math.floor(Math.random() * 60_000_000);
  const today = () => new Date(new Date().toISOString().slice(0, 10));
  const setDial = (key: string, value: unknown) => h.prisma.configSetting.upsert({ where: { key }, update: { valueJson: value as never }, create: { key, valueJson: value as never } });

  async function newCard(base: number, prods: Prod[]) {
    const c = await h.prisma.card.create({
      data: { externalId: `pc-${run}-${cardIds.length}`, setId, name: `Eevee PC ${run} ${cardIds.length}`, number: `${cardIds.length + 1}`, rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['reverse_holo'] },
    });
    cardIds.push(c.id);
    const price = (cardProductId: string, finish: 'reverse_holo' | 'holofoil', cents: number) =>
      h.prisma.priceReference.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish, cardProductId, source: 'manual', isManualOverride: true, priceMxnCents: cents, capturedDate: today(), refKind: 'market' } });
    const b = await h.prisma.cardProduct.create({ data: { cardId: c.id, tcgplayerProductId: (pid += 1), kind: 'set_base', name: c.name, finishes: ['reverse_holo'] } });
    await price(b.id, 'reverse_holo', base);
    const ids: number[] = [];
    for (const p of prods) {
      const pattern = 'code' in p;
      const cp = await h.prisma.cardProduct.create({
        data: {
          cardId: c.id,
          tcgplayerProductId: (pid += 1),
          name: `${c.name} #${ids.length}`,
          ...(pattern
            ? { kind: 'variant' as const, finishes: ['holofoil' as const], pattern: p.code, patternLabel: p.label }
            : { kind: 'stamped' as const, finishes: ['reverse_holo' as const], stampType: p.stampType, stampLabel: p.stampLabel, sourceGroupId: 1539 }),
        },
      });
      await price(cp.id, pattern ? 'holofoil' : 'reverse_holo', p.market);
      ids.push(cp.tcgplayerProductId);
    }
    return { cardId: c.id, ids };
  }

  /** Solicitud con UNA línea declarada (`productId` o la normal) llevada hasta `verificacion`. */
  async function toVerify(cardId: string, productId: number | null) {
    const items = [{ productType: 'raw', rawCondition: 'NM', cardId, finish: 'reverse_holo', qty: 1, ...(productId != null ? { productId } : {}) }];
    const res = await h.api<any>('POST', '/buylist/requests', { token: customer, json: { items, clabe: CLABE, addressId } });
    expect([res.status, res.status === 201 ? '' : JSON.stringify(res.body)]).toEqual([201, '']);
    const srId = res.body.sellRequestId as string;
    srIds.push(srId);
    const id = (await h.api<any>('GET', `/admin/buylist/${srId}`, { token: admin })).body.items[0].id as string;
    const step = async (path: string, token: string, json: object = {}) => expect([path, (await h.api('POST', path, { token, json })).status]).toEqual([path, 200]);
    await step(`/admin/buylist/${srId}/offer`, operator, { lines: [{ itemId: id, decision: 'buy' }] });
    await step(`/buylist/requests/${srId}/offer-response`, customer, { decision: 'accept' });
    await step(`/admin/buylist/${srId}/confirm-shipment`, operator);
    await step(`/admin/buylist/${srId}/receive`, operator);
    await step(`/admin/buylist/${srId}/verify`, operator);
    return { srId, id };
  }

  const approve = (id: string, receivedProductId: number | null, expectedApprovedCents?: number) =>
    h.api<any>('PATCH', `/admin/buylist/items/${id}/decision`, { token: operator, json: { decision: 'approve', receivedLanguage: 'en', receivedProductId, expectedApprovedCents } });
  const mailsOf = (srId: string) => mails.filter((m) => `${m.text}`.includes(srId) || `${m.html}`.includes(srId)).map((m) => `${m.text}`);

  /** Recordatorio de la baja viva (C4): se barre una hora antes de que venza y se devuelve SU correo. */
  async function reminderOf(srId: string, itemId: string) {
    const row = await h.prisma.sellRequestItem.findUniqueOrThrow({ where: { id: itemId } });
    mails.length = 0;
    await h.app.get(BuylistService).sweepRevisionReminders(new Date((row.revisionProposedAt as Date).getTime() + 7 * 86_400_000 - 3_600_000));
    return mailsOf(srId);
  }

  /** Llega `received` declarando `declared` (índices en `prods`; `null` = normal). Devuelve los correos que salieron, por tipo. */
  async function arrive(base: number, prods: Prod[], declared: number | null, received: number | null, expectedApprovedCents?: number) {
    const c = await newCard(base, prods);
    const at = (i: number | null) => (i == null ? null : c.ids[i]);
    const t = await toVerify(c.cardId, at(declared));
    mails.length = 0;
    const r = await approve(t.id, at(received), expectedApprovedCents);
    expect([r.status, r.status === 200 ? '' : JSON.stringify(r.body)]).toEqual([200, '']);
    const sent = mailsOf(t.srId);
    const row = await h.prisma.sellRequestItem.findUniqueOrThrow({ where: { id: t.id } });
    const lower = row.revisionState === 'pending';
    return { sent, lower, reminder: lower ? await reminderOf(t.srId, t.id) : [], ids: c.ids };
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    customer = await h.login(E2E_USERS.customer2.email, E2E_USERS.customer2.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    const u = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer2.email } });
    userId = u.id;
    prevLocale = u.locale ?? 'es';
    addressId = (await h.prisma.address.findFirstOrThrow({ where: { userId } })).id;
    setId = (await h.prisma.cardSet.create({ data: { externalId: `pc-${run}`, name: `Set PC ${run}` } })).id;
    for (const k of DIALS) prev[k] = (await h.prisma.configSetting.findUnique({ where: { key: k } }))?.valueJson;
    await setDial('buylist_spanish_enabled', true);
    await setDial('buylist_league_enabled', true);
    await setDial(BUYLIST_MAX_OPEN_KEY, 20);
    for (const k of ['buylist_cap_per_month_cents', 'buylist_cap_per_request_cents', 'ine_threshold_cents', 'buylist_operator_offer_cap_cents']) await setDial(k, 1_000_000_000);
    for (const k of ['buylist_minimum_request_cents', 'buylist_minimum_offer_net_cents', 'buylist_shipping_fee_cents']) await setDial(k, 0);
    await h.prisma.kycProfile.upsert({
      where: { userId },
      update: { capPerMonthCentsOverride: 1_000_000_000, ineFrontKey: 'kyc/pc-front', ineBackKey: 'kyc/pc-back' },
      create: { userId, capPerMonthCentsOverride: 1_000_000_000, ineFrontKey: 'kyc/pc-front', ineBackKey: 'kyc/pc-back' },
    });
    spy = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (m: MailMessage) => {
      mails.push(m);
      return { id: 'm' } as never;
    });
  });
  /** Cada caso cierra sus solicitudes: no gastan el tope de abiertas ni dejan bajas vivas a los barridos de otras suites. */
  afterEach(async () => {
    if (expect.getState().currentTestName?.includes('9d —')) return;
    await h.prisma.sellRequest.updateMany({ where: { id: { in: srIds }, closedAt: null }, data: { closedAt: new Date() } });
  });
  afterAll(async () => {
    spy?.mockRestore();
    if (!h) return;
    await h.prisma.user.update({ where: { id: userId }, data: { locale: prevLocale } });
    await h.prisma.cardProduct.updateMany({ where: { cardId: { in: cardIds } }, data: { kind: 'other', pattern: null, patternLabel: null, stampType: null, stampLabel: null, sourceGroupId: null, name: 'PC limpieza' } });
    for (const k of DIALS) {
      if (prev[k] === undefined) await h.prisma.configSetting.deleteMany({ where: { key: k } });
      else await setDial(k, prev[k]);
    }
    await h.close();
  });

  const BASE = 3_000;
  const balls = (poke: number, master: number): Prod[] => [
    { code: 'poke_ball', label: 'Poke Ball Pattern', market: poke },
    { code: 'master_ball', label: 'Master Ball Pattern', market: master },
  ];

  /** `d`/`r` = nombres esperados. Baja ⇒ correo de baja y recordatorio con LOS DOS nombres; alza ⇒ correo de alza con el recibido. */
  async function expectNames(o: { base: number; prods: Prod[]; declared: number | null; received: number | null; lower: boolean; d: string | ((ids: number[]) => string); r: string | ((ids: number[]) => string); locale?: 'es' | 'en'; pay?: number }) {
    const locale = o.locale ?? 'es';
    await h.prisma.user.update({ where: { id: userId }, data: { locale } });
    const got = await arrive(o.base, o.prods, o.declared, o.received, o.pay);
    const d = typeof o.d === 'function' ? o.d(got.ids) : o.d;
    const r = typeof o.r === 'function' ? o.r(got.ids) : o.r;
    expect(got.lower).toBe(o.lower);
    expect(got.sent).toHaveLength(1);
    if (o.lower) {
      const phrase = locale === 'es' ? `llegó como ${r} y declaraste ${d};` : `arrived as ${r} but you declared ${d};`;
      expect(got.sent[0]).toContain(phrase);
      expect(got.reminder).toHaveLength(1);
      expect(got.reminder[0]).toContain(phrase);
    } else {
      expect(got.sent[0]).toContain(`(${r}).`);
    }
    if (o.prods.every((p) => 'code' in p)) for (const m of [...got.sent, ...got.reminder]) expect(m).not.toMatch(/De liga|League/);
  }

  describe('criterio 17 — los tres correos', () => {
    for (const lower of [true, false]) {
      const tag = lower ? 'baja + recordatorio' : 'alza';
      it(`Poké Ball → Master Ball (${tag})`, () =>
        expectNames({ base: BASE, prods: lower ? balls(30_000, 6_000) : balls(6_000, 30_000), declared: 0, received: 1, lower, d: 'Inglés · Poké Ball', r: 'Inglés · Master Ball', pay: lower ? undefined : 13_500 }));
      it(`Master Ball → Poké Ball (${tag})`, () =>
        expectNames({ base: BASE, prods: lower ? balls(6_000, 30_000) : balls(30_000, 6_000), declared: 1, received: 0, lower, d: 'Inglés · Master Ball', r: 'Inglés · Poké Ball', pay: lower ? undefined : 13_500 }));
      it(`patrón → normal (${tag})`, () =>
        expectNames({ base: lower ? 500 : 60_000, prods: balls(6_000, 30_000), declared: 0, received: null, lower, d: 'Inglés · Poké Ball', r: 'Inglés', pay: lower ? undefined : 30_000 }));
    }

    it('en inglés: Poké Ball → Master Ball', () =>
      expectNames({ base: BASE, prods: balls(30_000, 6_000), declared: 0, received: 1, lower: true, d: 'English · Poké Ball', r: 'English · Master Ball', locale: 'en' }));

    for (const lower of [true, false]) {
      const tag = lower ? 'baja + recordatorio' : 'alza';
      const [a, b] = lower ? [30_000, 6_000] : [6_000, 30_000];
      it(`código sin fila ⇒ el \`label\` del catálogo (${tag})`, () =>
        expectNames({ base: BASE, prods: [{ code: 'net_ball', label: 'Net Ball Pattern', market: a }, { code: 'constructor', label: 'Raro Pattern', market: b }], declared: 0, received: 1, lower, d: 'Inglés · Net Ball Pattern', r: 'Inglés · Raro Pattern', pay: lower ? undefined : 13_500 }));
      it(`dos patrones de igual rótulo ⇒ cada lado con su referencia (${tag})`, () =>
        expectNames({
          base: BASE,
          prods: [{ code: 'net_ball', label: 'Net Ball Pattern', market: a }, { code: 'net_ball_2', label: 'Net Ball Pattern', market: b }],
          declared: 0,
          received: 1,
          lower,
          d: (ids) => `Inglés · Net Ball Pattern (ref. ${ids[0]})`,
          r: (ids) => `Inglés · Net Ball Pattern (ref. ${ids[1]})`,
          pay: lower ? undefined : 13_500,
        }));
      it(`dos ligas distintas ⇒ tipo y rótulo del catálogo (${tag})`, () =>
        expectNames({
          base: BASE,
          prods: [{ stampType: 'prize_pack', stampLabel: 'Serie Uno', market: a }, { stampType: 'prize_pack', stampLabel: 'Serie Dos', market: b }],
          declared: 0,
          received: 1,
          lower,
          d: 'Inglés · De liga (Prize Pack) · Serie Uno',
          r: 'Inglés · De liga (Prize Pack) · Serie Dos',
          pay: lower ? undefined : 13_500,
        }));
      it(`dos ligas de igual tipo y rótulo ⇒ además la referencia (${tag})`, () =>
        expectNames({
          base: BASE,
          prods: [{ stampType: 'league', stampLabel: 'Serie Uno', market: a }, { stampType: 'league', stampLabel: 'Serie Uno', market: b }],
          declared: 0,
          received: 1,
          lower,
          d: (ids) => `Inglés · De liga (promo de la Liga) · Serie Uno (ref. ${ids[0]})`,
          r: (ids) => `Inglés · De liga (promo de la Liga) · Serie Uno (ref. ${ids[1]})`,
          pay: lower ? undefined : 13_500,
        }));
    }

    it('sin empate no se añade nada: liga → normal sigue siendo «De liga»', () =>
      expectNames({ base: 500, prods: [{ stampType: 'league', stampLabel: 'Serie Uno', market: 30_000 }], declared: 0, received: null, lower: true, d: 'Inglés · De liga', r: 'Inglés' }));
  });

  describe('9d — DTO aditivo: `pattern.productId`, `receivedPattern` y el patrón en `versions[]`/`versionOptions[]`', () => {
    let srId = '';
    let itemId = '';
    let ids: number[] = [];
    let patched: any;
    const POKE = () => ({ productId: ids[0], code: 'poke_ball', label: 'Poke Ball Pattern' });
    const MASTER = () => ({ productId: ids[1], code: 'master_ball', label: 'Master Ball Pattern' });
    const adminLine = async () => (await h.api<any>('GET', `/admin/buylist/${srId}`, { token: admin })).body.items[0];
    const sellerLine = async () => (await h.api<any>('GET', `/buylist/requests/${srId}`, { token: customer })).body.items[0];
    let before: { admin: any; seller: any };

    beforeAll(async () => {
      const c = await newCard(BASE, balls(6_000, 30_000));
      ids = c.ids;
      ({ srId, id: itemId } = await toVerify(c.cardId, ids[0]));
      before = { admin: await adminLine(), seller: await sellerLine() };
      const r = await approve(itemId, ids[1], 13_500);
      expect(r.status).toBe(200);
      patched = r.body;
    });
    const byKey = (rows: any[]) => Object.fromEntries(rows.map((v) => [v.key, v.pattern]));
    const expected = () => ({ en: null, es: null, [`en.${ids[0]}`]: POKE(), [`es.${ids[0]}`]: POKE(), [`en.${ids[1]}`]: MASTER(), [`es.${ids[1]}`]: MASTER() });

    it('`pattern` lleva `productId` (vendedor)', () => expect([before.seller.pattern, before.seller.stamp]).toEqual([POKE(), null]));
    it('`pattern` lleva `productId` (admin)', () => expect([before.admin.pattern, before.admin.stamp]).toEqual([POKE(), null]));
    it('`receivedPattern` (vendedor): `null` antes de recibir y lo recibido después', async () => {
      expect(before.seller.receivedPattern).toBeNull();
      const after = await sellerLine();
      expect([after.receivedPattern, after.receivedStamp, after.pattern]).toEqual([MASTER(), null, POKE()]);
    });
    it('`receivedPattern` (admin): `null` antes de recibir y lo recibido después', async () => {
      expect(before.admin.receivedPattern).toBeNull();
      expect((await adminLine()).receivedPattern).toEqual(MASTER());
    });
    it('`receivedPattern` en la respuesta de la decisión (admin)', () => expect([patched.pattern, patched.receivedPattern]).toEqual([POKE(), MASTER()]));
    it('`versions[].pattern` (admin), también el patrón que no se declaró ni se recibió todavía', () => {
      expect(byKey(before.admin.versions)).toEqual(expected());
      expect(before.admin.versions.every((v: any) => v.stamp === null)).toBe(true);
    });
    it('`versionOptions[].pattern` (admin)', () => expect(byKey(before.admin.versionOptions)).toEqual(expected()));
    it('la mesa (`decision-table`, admin) lleva lo mismo: `pattern`, `receivedPattern`, `versions[]` y `versionOptions[]`', async () => {
      const t = await h.api<any>('GET', `/admin/buylist/${srId}/decision-table`, { token: admin });
      expect(t.status).toBe(200);
      const line = t.body.lines.find((l: any) => l.sellRequestItemIds?.includes(itemId) || l.items?.some((i: any) => i.id === itemId)) ?? t.body.lines[0];
      expect([line.pattern, line.receivedPattern]).toEqual([POKE(), MASTER()]);
      expect(byKey(line.versions)).toEqual(expected());
      expect(byKey(line.versionOptions)).toEqual(expected());
    });
    it('el vendedor sigue sin `versions`/`versionOptions`', () => {
      expect(before.seller).not.toHaveProperty('versions');
      expect(before.seller).not.toHaveProperty('versionOptions');
    });
  });
});
