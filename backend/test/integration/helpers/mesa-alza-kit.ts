/**
 * mesa-alza-kit.ts — andamio de §MESA-ALZA (mesa de compra). Solicitudes por HTTP (oferta → «sí» → envío → recibida) y,
 * sobre ellas, las cifras de cada línea puestas en BD: lo pactado y lo que vale la versión en español que «llega».
 * Todo inventado. Propiedad: backend.
 */
import { E2EHarness, closeOpenSellRequests } from './e2e-app';
import { seedE2E } from '../../../prisma/seed-e2e';
import { E2E_USERS } from '../../../prisma/e2e-fixtures';
import { MAIL_PORT, MailMessage, MailPort } from '../../../src/modules/mail/mail.port';
import { PriceEvidenceService } from '../../../src/modules/pricing/price-evidence.service';
import { BuylistService } from '../../../src/modules/buylist/buylist.service';
import { FakePpt, FakeTcgcsv, Fixture, cleanup, newFixture, withFakes } from './price-evidence-kit';

export const CLABE = '012345678901234567';
export const HUGE = 2_000_000_000;
const DIALS: [string, unknown][] = [
  ['buylist_spanish_enabled', true],
  ['buylist_spanish_penalty_pct', 15],
  ['buylist_league_enabled', true],
  ['buylist_cap_per_month_cents', HUGE],
  ['buylist_cap_per_request_cents', HUGE],
  ['ine_threshold_cents', HUGE],
  ['buylist_operator_offer_cap_cents', HUGE],
  ['buylist_minimum_request_cents', 0],
  ['buylist_minimum_offer_net_cents', 0],
  ['buylist_shipping_fee_cents', 0],
];
const TOUCHED = [...DIALS.map(([k]) => k), 'price_evidence_mode'];

export type Err = { error?: { code: string; details?: Record<string, unknown> } };
export type Who = 'operator' | 'admin';
/** `p` = pactado; `v` = lo que vale la versión en español (la que «llega»). */
export interface LineSpec {
  p: number;
  v?: number;
}
export interface Made {
  id: string;
  items: string[];
}
export const ES = { receivedLanguage: 'es' as const };

export class MesaKit {
  h!: E2EHarness;
  svc!: BuylistService;
  evidence!: PriceEvidenceService;
  tokens!: { customer: string; operator: string; admin: string };
  userId!: string;
  readonly mails: MailMessage[] = [];
  private addressId!: string;
  private fx!: Fixture;
  private seq = 0;
  private pid = 960_000_000 + Math.floor(Math.random() * 20_000_000);
  private readonly cardIds: string[] = [];
  private prev: { key: string; valueJson: unknown }[] = [];
  private spy?: jest.SpyInstance;

  constructor(private readonly tag: string) {}

  async setUp(): Promise<void> {
    this.h = await E2EHarness.create(withFakes(new FakeTcgcsv(), new FakePpt()));
    const h = this.h;
    await seedE2E(h.prisma);
    this.svc = h.app.get(BuylistService);
    this.evidence = h.app.get(PriceEvidenceService);
    this.tokens = {
      customer: await h.login(E2E_USERS.customer2.email, E2E_USERS.customer2.password),
      operator: await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password),
      admin: await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password),
    };
    this.userId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer2.email } })).id;
    this.addressId = (await h.prisma.address.findFirstOrThrow({ where: { userId: this.userId } })).id;
    this.prev = await h.prisma.configSetting.findMany({ where: { key: { in: TOUCHED } }, select: { key: true, valueJson: true } });
    await this.resetDials();
    await this.kyc({ overrides: HUGE, ine: true });
    this.fx = await newFixture(h.prisma, this.tag);
    this.spy = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (m: MailMessage) => {
      this.mails.push(m);
      return { id: 'm' } as never;
    });
  }

  async tearDown(): Promise<void> {
    this.spy?.mockRestore();
    const h = this.h;
    if (!h) return;
    await closeOpenSellRequests(h.prisma);
    await h.prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: this.cardIds } } });
    await cleanup(h.prisma, [this.fx]);
    await h.prisma.configSetting.deleteMany({ where: { key: { in: TOUCHED } } });
    for (const r of this.prev) await h.prisma.configSetting.create({ data: { key: r.key, valueJson: r.valueJson as never } });
    await h.close();
  }

  async dial(key: string, value: unknown): Promise<void> {
    await this.h.prisma.configSetting.upsert({ where: { key }, update: { valueJson: value as never }, create: { key, valueJson: value as never } });
    this.evidence.resetCache();
  }
  async resetDials(): Promise<void> {
    for (const [k, v] of DIALS) await this.dial(k, v);
    await this.dial('price_evidence_mode', 'off');
  }
  cap(cents: number) {
    return this.dial('buylist_operator_offer_cap_cents', cents);
  }
  async kyc(o: { overrides: number | null; ine: boolean }): Promise<void> {
    const data = { capPerMonthCentsOverride: o.overrides, capPerRequestCentsOverride: o.overrides, ineFrontKey: o.ine ? 'kyc/ma-front' : null, ineBackKey: o.ine ? 'kyc/ma-back' : null };
    await this.h.prisma.kycProfile.upsert({ where: { userId: this.userId }, update: data, create: { userId: this.userId, ...data } });
  }

  private async card() {
    this.seq += 1;
    const c = await this.h.prisma.card.create({
      data: { externalId: `ma-${this.fx.setExternalId}-${this.seq}`, setId: this.fx.setId, name: `MA ${this.fx.setExternalId} ${this.seq}`, number: `${this.seq}`, rarity: 'Rare', rarityCanonical: 'Rare', availableFinishes: ['holofoil'] },
    });
    this.cardIds.push(c.id);
    this.fx.cardIds.push(c.id);
    await this.h.prisma.cardProduct.create({ data: { cardId: c.id, tcgplayerProductId: (this.pid += 1), kind: 'set_base', name: c.name, finishes: ['holofoil'] } });
    const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    await this.h.prisma.priceReference.create({
      data: { cardId: c.id, cardProductId: null, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: 20_000, capturedDate: today, refKind: 'market' },
    });
    return c;
  }

  async ok<T>(method: string, url: string, token: string, json: unknown = {}, status = 200): Promise<T> {
    const r = await this.h.api<T>(method, url, { token, json });
    expect([url, r.status, r.status === status ? '' : JSON.stringify(r.body)]).toEqual([url, status, '']);
    return r.body;
  }

  rows(sellRequestId: string) {
    return this.h.prisma.sellRequestItem.findMany({ where: { sellRequestId } });
  }
  line(id: string) {
    return this.h.prisma.sellRequestItem.findUniqueOrThrow({ where: { id } });
  }
  request(id: string) {
    return this.h.prisma.sellRequest.findUniqueOrThrow({ where: { id } });
  }

  private async create(lines: LineSpec[]): Promise<Made> {
    await closeOpenSellRequests(this.h.prisma);
    const cards = [];
    for (let i = 0; i < lines.length; i++) cards.push(await this.card());
    const made = await this.ok<{ sellRequestId: string }>(
      'POST',
      '/buylist/requests',
      this.tokens.customer,
      { items: cards.map((c) => ({ cardId: c.id, productType: 'raw', rawCondition: 'NM', finish: 'holofoil', qty: 1 })), clabe: CLABE, addressId: this.addressId },
      201,
    );
    const rows = await this.rows(made.sellRequestId);
    return { id: made.sellRequestId, items: cards.map((c) => rows.find((r) => r.cardId === c.id)!.id) };
  }

  /** Pone en BD las cifras de cada línea. `offer` = hay oferta enviada (el pactado es lo ofertado; si no, lo cotizado). */
  private async figures(m: Made, lines: LineSpec[], offer: boolean): Promise<void> {
    for (const [i, l] of lines.entries()) {
      await this.h.prisma.sellRequestItem.update({
        where: { id: m.items[i] },
        data: {
          ...(offer ? { offeredPriceCents: l.p } : {}),
          quotedPriceCents: l.p,
          versionOffers: l.v != null ? { en: l.p, es: l.v } : { en: l.p },
          versionMarkets: {},
        },
      });
    }
    const total = lines.reduce((a, l) => a + l.p, 0);
    await this.h.prisma.sellRequest.update({
      where: { id: m.id },
      data: { quotedTotalCents: total, ...(offer ? { offerGrossCents: total, offerNetCents: total, offerShippingFeeCents: 0 } : {}) },
    });
  }

  /** Con oferta aceptada y en camino (aún sin recibir): para `receive` con `items`. */
  async shipped(lines: LineSpec[]): Promise<Made> {
    const m = await this.create(lines);
    await this.ok('POST', `/admin/buylist/${m.id}/offer`, this.tokens.admin, { lines: m.items.map((itemId) => ({ itemId, decision: 'buy' })) });
    await this.ok('POST', `/buylist/requests/${m.id}/offer-response`, this.tokens.customer, { decision: 'accept' });
    await this.ok('POST', `/admin/buylist/${m.id}/confirm-shipment`, this.tokens.operator);
    await this.figures(m, lines, true);
    this.mails.length = 0;
    return m;
  }

  /** Con oferta, RECIBIDA. */
  async received(lines: LineSpec[]): Promise<Made> {
    const m = await this.shipped(lines);
    await this.ok('POST', `/admin/buylist/${m.id}/receive`, this.tokens.operator);
    this.mails.length = 0;
    return m;
  }

  /** Sin oferta (flujo de antes del ciclo), con la mercancía recibida. */
  async unoffered(lines: LineSpec[]): Promise<Made> {
    const m = await this.create(lines);
    await this.figures(m, lines, false);
    await this.h.prisma.sellRequest.update({ where: { id: m.id }, data: { status: 'verificacion', receivedAt: new Date(), verifiedAt: new Date() } });
    await this.h.prisma.sellRequestItem.updateMany({ where: { sellRequestId: m.id }, data: { itemStatus: 'verificacion' } });
    this.mails.length = 0;
    return m;
  }

  decide<T = Err & { itemStatus?: string; approvedPriceCents?: number | null }>(who: Who, itemId: string, body: Record<string, unknown>) {
    return this.h.api<T>('PATCH', `/admin/buylist/items/${itemId}/decision`, { token: this.tokens[who], json: body });
  }
  approve(who: Who, itemId: string, body: Record<string, unknown> = {}) {
    return this.decide(who, itemId, { decision: 'approve', ...body });
  }

  /** Foto de todo lo que un acto rechazado no puede tocar: líneas, solicitud, correos y bitácora. */
  async photo(id: string): Promise<string> {
    const items = (await this.rows(id)).sort((a, b) => a.id.localeCompare(b.id));
    const req = await this.request(id);
    // §MESA-ALZA-TOTAL «La espera» cambia «un 403/409 no escribe»: un alza frenada deja SU marca (`buylist.raise.held`, con prueba
    // propia en `mesa-alza-total`); la foto mira todo lo demás.
    const audit = await this.h.prisma.auditLog.count({ where: { entityId: { in: [id, ...items.map((i) => i.id)] }, action: { not: 'buylist.raise.held' } } });
    return JSON.stringify([items, req.status, req.approvedTotalCents, req.closedAt, this.mails.length, audit]);
  }
}

export const codeOf = (r: { status: number; body: Err }) => [r.status, r.body.error?.code ?? null];
