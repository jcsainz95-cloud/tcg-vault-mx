/**
 * §PISO-DECKS §4 «Desplome» (PD-S1) — API_CONTRACT_PISO_DECKS: PD-13, PD-14, PD-15.
 * Ancla de 100 cartas en dos decks: `one` (1 carta) y `big` (99). El reloj del sync se pasa a mano (`sync(now)`).
 */
import { createWshWorld, WshWorld } from './helpers/wishlist-db';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { DecksFloorService } from '../../src/modules/pricing/decks-floor.service';
import { DecksFloorSyncService } from '../../src/modules/decks-meta/decks-floor-sync.service';
import { DecksMetaService } from '../../src/modules/decks-meta/decks-meta.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { Prisma } from '@prisma/client';

let w: WshWorld;
let lp: ListingPriceService;
let floor: DecksFloorService;
let sync: DecksFloorSyncService;

const F = 2300;
const DAY = 24 * 3_600_000;
const HOUR = 3_600_000;
const OWNER = 'admin@e2e.local';
const KEYS = ['pricing_curve', 'decks_floor_cents', 'decks_floor_membership', 'decks_name_equiv_enabled'];

/** 0..99 = el ancla; 100..199 = relevo. */
const cards: string[] = [];
const pieces: string[] = [];
let oneDeck: string;
let bigDeck: string;
let t0: number;
let ownerId: string;
let prevOwnerId: string | null = null;
const before = new Map<string, Prisma.JsonValue | undefined>();
const unpublishedForTest: string[] = [];

interface Row {
  cardIds: string[];
  deckCount: number;
  lastGoodAt: string;
  ref?: { cardIds: string[]; at: string } | null;
  hold?: { since: string; readySince: string | null; mailedAt: string | null };
  notice?: { at: string; removedIds: string[]; byOwner: boolean };
  lastHeldMailAt?: string;
}

const stored = async () =>
  (await w.h.prisma.configSetting.findUnique({ where: { key: 'decks_floor_membership' } }))?.valueJson as unknown as Row;
const at = (ms: number) => new Date(t0 + ms);
/** Un tic del sync y sus avisos (el correo va aparte del sync). */
async function tick(when: Date) {
  const out = await sync.sync(when);
  await sync.mailsSettled();
  return out;
}
const api = (method: 'GET' | 'PUT', url: string, token?: string, json?: unknown) => w.h.api(method, url, { ...(token ? { token } : {}), ...(json !== undefined ? { json } : {}) });
const putFloor = (floorCents: number, token = w.adminToken) => api('PUT', '/admin/pricing/decks-floor', token, { floorCents });
const mails = () => w.mailsTo(OWNER).filter((m) => /piso/i.test(m.subject));
const range = (a: number, b: number) => cards.slice(a, b);
const applied = () => mails().filter((m) => m.subject.includes('salieron'));
const held = () => mails().filter((m) => m.subject.includes('detuve'));
const pauseBig = async (pausedByOperator: boolean) =>
  expect((await api('PUT', `/admin/decks-meta/${bigDeck}`, w.operatorToken, { pausedByOperator })).status).toBe(200);

/** El PRIMER envío queda colgado hasta `release()`; los siguientes salen normal. */
function hangFirstSend() {
  let release!: () => void;
  const hang = new Promise<{ id?: string }>((ok) => (release = () => ok({})));
  const send = jest.spyOn(w.mail, 'send').mockImplementationOnce(() => hang);
  const started = async () => {
    for (let i = 0; i < 250 && send.mock.calls.length === 0; i += 1) await new Promise((ok) => setTimeout(ok, 20));
    expect(send).toHaveBeenCalledTimes(1);
  };
  return { send, release: () => release(), started };
}
const sorted = (x: string[]) => [...x].sort();

async function setList(deckId: string, cardIds: string[]) {
  const d = await w.h.prisma.metaDeck.findUniqueOrThrow({ where: { id: deckId } });
  await w.h.prisma.metaDeckCard.deleteMany({ where: { listId: d.currentListId! } });
  await w.h.prisma.metaDeckCard.createMany({
    data: cardIds.map((id, i) => ({ listId: d.currentListId!, rawName: `l${i}`, rawSetCode: 'PDK', rawNumber: `${i}`, quantity: 1, group: 'pokemon' as const, matchStatus: 'matched' as const, matchedCardId: id })),
  });
}

async function mkDeck(slug: string) {
  const deck = await w.h.prisma.metaDeck.create({ data: { slug, name: slug, published: true, rank: 1 } });
  const list = await w.h.prisma.metaDeckList.create({ data: { deckId: deck.id, formatLabel: 'Standard', activeMarksSnapshot: [] } });
  await w.h.prisma.metaDeck.update({ where: { id: deck.id }, data: { currentListId: list.id } });
  return deck.id;
}

/** Cartas en decks = `one` (card 0) + lo que se le ponga a `big`. */
const big = (cardIds: string[]) => setList(bigDeck, cardIds);

/** Ancla nueva de 100 (cards 0..99), sin retención, con el dial puesto. */
async function reset() {
  await tick(at(0));
  await w.h.prisma.metaDeck.updateMany({ where: { id: { in: [oneDeck, bigDeck] } }, data: { published: true, pausedByOperator: false } });
  await setList(oneDeck, range(0, 1));
  await big(range(1, 100));
  await w.h.prisma.configSetting.deleteMany({ where: { key: 'decks_floor_membership' } });
  await w.setDial('decks_floor_cents', F);
  floor.invalidate();
  await tick(at(0));
  await lp.idle();
  w.mail.sent.length = 0;
}

/** Cuántas de las 100 piezas del ancla quedan exactamente al piso tras una corrida completa sobre ellas. */
async function piecesAtFloor() {
  floor.invalidate();
  await lp.idle();
  await lp.run('dial_change', pieces);
  return w.h.prisma.listingPrice.count({ where: { inventoryItemId: { in: pieces }, unitPriceCents: F } });
}

const expectHeld = async (guardadas: number) => {
  const r = await stored();
  expect(r.hold).toBeDefined();
  expect(r.cardIds).toHaveLength(guardadas);
  expect(sorted(r.ref!.cardIds)).toEqual(sorted(range(0, 100)));
};

beforeAll(async () => {
  w = await createWshWorld();
  lp = w.h.app.get(ListingPriceService);
  floor = w.h.app.get(DecksFloorService);
  sync = w.h.app.get(DecksFloorSyncService);
  for (const key of KEYS) before.set(key, (await w.h.prisma.configSetting.findUnique({ where: { key } }))?.valueJson);
  await w.h.prisma.configSetting.deleteMany({ where: { key: { in: ['decks_floor_cents', 'decks_floor_membership', 'decks_name_equiv_enabled'] } } });
  const curve = (await api('GET', '/admin/pricing/curve', w.adminToken)).body;
  curve.sale.floorCents = 500;
  curve.buy.binCents = 100;
  await w.setDial('pricing_curve', curve);
  const others = await w.h.prisma.metaDeck.findMany({ where: { published: true }, select: { id: true } });
  unpublishedForTest.push(...others.map((d) => d.id));
  await w.h.prisma.metaDeck.updateMany({ where: { id: { in: unpublishedForTest } }, data: { published: false } });
  prevOwnerId = (await w.h.prisma.user.findFirst({ where: { isOwner: true }, select: { id: true } }))?.id ?? null;
  await w.h.prisma.user.updateMany({ where: { isOwner: true }, data: { isOwner: false } });
  ownerId = (await w.h.prisma.user.update({ where: { email: OWNER }, data: { isOwner: true }, select: { id: true } })).id;

  for (let i = 0; i < 200; i += 1) {
    const c = await w.card({ finishes: ['normal'] });
    cards.push(c.id);
    if (i < 100) {
      await w.market(c.id, 'normal', 200);
      pieces.push(await w.piece(c.id, { listCents: null }));
    }
  }
  oneDeck = await mkDeck(`pds-one-${w.run}`);
  bigDeck = await mkDeck(`pds-big-${w.run}`);
  t0 = Date.now();
}, 120_000);

afterAll(async () => {
  if (!w) return;
  await lp.idle();
  const ids = [oneDeck, bigDeck];
  await w.h.prisma.metaDeckCard.deleteMany({ where: { list: { deckId: { in: ids } } } });
  await w.h.prisma.metaDeck.updateMany({ where: { id: { in: ids } }, data: { currentListId: null, published: false } });
  await w.h.prisma.metaDeckList.deleteMany({ where: { deckId: { in: ids } } });
  await w.h.prisma.metaDeck.deleteMany({ where: { id: { in: ids } } });
  await w.h.prisma.metaDeck.updateMany({ where: { id: { in: unpublishedForTest } }, data: { published: true } });
  await w.h.prisma.user.update({ where: { id: ownerId }, data: { isOwner: false } });
  if (prevOwnerId) await w.h.prisma.user.update({ where: { id: prevOwnerId }, data: { isOwner: true } });
  for (const [key, v] of before) {
    if (v === undefined) await w.h.prisma.configSetting.deleteMany({ where: { key } });
    else await w.setDial(key, v);
  }
  floor.invalidate();
  await w.close();
});

describe('§PISO-DECKS §4 — desplome de la pertenencia (PD-S1)', () => {
  it('PD-13: una pertenencia que se desploma se conserva y alerta (panel: pausas; quedan 1 y 0; también a los 29 días)', async () => {
    await reset();
    expect(await piecesAtFloor()).toBe(100);
    const paused = await api('PUT', `/admin/decks-meta/${bigDeck}`, w.operatorToken, { pausedByOperator: true });
    expect(paused.status).toBe(200); // el operador recibe la respuesta de siempre
    expect((await w.h.prisma.metaDeck.findUniqueOrThrow({ where: { id: bigDeck } })).pausedByOperator).toBe(true);
    await tick(at(1000));
    await expectHeld(100);
    expect(await piecesAtFloor()).toBe(100);
    expect((await api('GET', `/catalog/listings/${pieces[50]}`)).body.displayPriceCents).toBe(F);
    expect(mails()).toHaveLength(1);
    const m = mails()[0];
    expect(m.text).toContain('99 cartas');
    expect(m.text).toContain('«Catálogo y precios» › «Curva de precio» › «Piso para cartas de decks»');
    expect(m.text).toContain('No entra solo');

    // El GET no engaña: cardCount = las cartas que de verdad tienen piso; deckCount = decks que hoy cuentan.
    const view = (await api('GET', '/admin/pricing/decks-floor', w.adminToken)).body;
    expect([view.cardCount, view.deckCount]).toEqual([100, 1]);

    expect((await api('PUT', `/admin/decks-meta/${oneDeck}`, w.operatorToken, { pausedByOperator: true })).status).toBe(200);
    await tick(at(2000));
    await expectHeld(100);
    expect((await stored()).deckCount).toBe(0);
    expect(mails()).toHaveLength(1); // no repite antes de 7 días

    await tick(at(29 * DAY));
    await expectHeld(100);
    const boom = jest.spyOn(w.h.app.get(DecksMetaService), 'equivalentsOf').mockRejectedValue(new Error('catálogo caído'));
    try {
      expect((await tick(at(60 * DAY))).status).toBe('failed'); // el fusible NO vacía una pertenencia retenida
    } finally {
      boom.mockRestore();
    }
    await expectHeld(100);
    expect(await piecesAtFloor()).toBe(100);
  });

  it('PD-13: una pertenencia que se desploma se conserva y alerta (fuente: la lista queda en una carta); lo nuevo entra', async () => {
    await reset();
    await big(range(150, 151));
    await tick(at(1000));
    await expectHeld(101);
    expect((await stored()).cardIds).toContain(cards[150]);
    expect(await piecesAtFloor()).toBe(100);
    expect(mails()).toHaveLength(1);
  });

  it('PD-13: quedan 70 de 100 ⇒ se aplica; quedan 69 ⇒ retiene', async () => {
    await reset();
    await big(range(1, 70));
    await tick(at(1000));
    expect((await stored()).hold).toBeUndefined();
    expect((await stored()).cardIds).toHaveLength(70);
    expect(await piecesAtFloor()).toBe(70);
    expect(mails()).toHaveLength(0);

    await reset();
    await big(range(1, 69));
    await tick(at(1000));
    await expectHeld(100);
    expect(mails()).toHaveLength(1);
    expect(mails()[0].text).toContain('31 cartas');
  });

  it('PD-14: recortes en pasos chicos retienen al bajar de 70 del ancla, no de la anterior', async () => {
    await reset();
    let t = 0;
    for (const n of [90, 80, 71, 70]) {
      await big(range(1, n));
      await tick(at((t += DAY)));
      const r = await stored();
      expect([n, r.hold, r.cardIds.length, r.ref!.cardIds.length]).toEqual([n, undefined, n, 100]);
    }
    await big(range(1, 69));
    await tick(at((t += DAY)));
    const r = await stored();
    expect(r.hold).toBeDefined();
    expect(r.cardIds).toHaveLength(70); // la guardada (70): nada más sale
    expect(mails()).toHaveLength(1);
    expect(mails()[0].text).not.toContain('de golpe'); // PD-Q6: aquí el cambio fue en pasos chicos
  });

  it('PD-14: el ancla solo se mueve con ≥ 28 días Y ≥ 80 % de ella', async () => {
    await reset();
    await big(range(1, 80));
    await tick(at(28 * DAY - 1000));
    expect((await stored()).ref!.cardIds).toHaveLength(100); // antes de tiempo
    await big(range(1, 79));
    await tick(at(29 * DAY));
    expect((await stored()).ref!.cardIds).toHaveLength(100); // vieja pero bajo 80 %
    await big(range(1, 80));
    await tick(at(30 * DAY));
    const r = await stored();
    expect(r.ref).toEqual({ cardIds: sorted(range(0, 80)), at: at(30 * DAY).toISOString() });
  });

  it('PD-14: una fila de antes, sin ancla, se lee y su ancla es la guardada', async () => {
    await reset();
    await w.setDial('decks_floor_membership', { cardIds: sorted(range(0, 100)), deckCount: 2, lastGoodAt: at(0).toISOString() });
    await big(range(1, 60));
    await tick(at(1000));
    await expectHeld(100);
  });

  it('PD-15: rotación — todas en 2300 hasta los 14 días; entonces salen las viejas, con correo, y no vuelve a retener', async () => {
    await reset();
    await big([...range(1, 50), ...range(100, 150)]); // 100 cartas, 50 comunes
    await tick(at(0));
    await expectHeld(150);
    expect(await piecesAtFloor()).toBe(100);
    expect(mails()).toHaveLength(1);
    const since = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'America/Mexico_City' });
    expect(mails()[0].text).toContain(`entra solo el ${since.format(at(14 * DAY))}`);
    expect((await api('GET', '/admin/pricing/decks-floor', w.adminToken)).body.cardCount).toBe(150);

    await tick(at(14 * DAY - 1000));
    await expectHeld(150);
    w.mail.sent.length = 0;
    const out = await tick(at(14 * DAY));
    expect(sorted(out.changedCardIds)).toEqual(sorted(range(50, 100)));
    const r = await stored();
    const c = sorted([...range(0, 50), ...range(100, 150)]);
    expect([r.hold, r.cardIds, r.ref!.cardIds]).toEqual([undefined, c, c]);
    expect(await piecesAtFloor()).toBe(50);
    expect(mails()).toHaveLength(1);
    expect(mails()[0].subject).toContain('salieron');
    expect(mails()[0].text).not.toContain('en 0'); // entró solo, con el piso puesto
    expect(mails()[0].text).toContain('50 cartas');

    await tick(at(14 * DAY + 2 * HOUR));
    expect((await stored()).hold).toBeUndefined();
    expect(mails()).toHaveLength(1);
  });

  it('PD-15: los 14 días son seguidos (si encoge se reinicia la cuenta); si solo encoge, nunca entra solo', async () => {
    await reset();
    const rotated = [...range(1, 50), ...range(100, 150)];
    await big(rotated);
    await tick(at(0));
    await big(range(1, 40)); // encoge
    await tick(at(10 * DAY));
    expect((await stored()).hold!.readySince).toBeNull();
    await tick(at(200 * DAY));
    expect((await stored()).hold).toBeDefined();
    await big(rotated);
    await tick(at(201 * DAY));
    await tick(at(214 * DAY));
    expect((await stored()).hold).toBeDefined();
    await tick(at(215 * DAY));
    expect((await stored()).hold).toBeUndefined();
  });

  it('PD-15: poner el piso en 0 la aplica ya (aunque se reponga al instante)', async () => {
    await reset();
    await big([...range(1, 50), ...range(100, 150)]);
    await tick(at(1000));
    await expectHeld(150);
    w.mail.sent.length = 0;
    // El dueño repone el piso ANTES de que corra ningún sync: la aceptación no puede depender de que el sync vea el 0.
    const late = jest.spyOn(sync, 'sync').mockResolvedValue({ status: 'unchanged', changedCardIds: [] });
    try {
      expect((await putFloor(0)).status).toBe(200);
      expect((await putFloor(F)).status).toBe(200);
      expect(late).toHaveBeenCalledTimes(2); // el dial del piso también dispara el sync
    } finally {
      late.mockRestore();
    }
    await tick(at(2000));
    const r = await stored();
    expect([r.hold, r.cardIds.length, r.ref!.cardIds.length]).toEqual([undefined, 100, 100]);
    expect(await piecesAtFloor()).toBe(50);
    expect(mails()).toHaveLength(1);
  });

  it('desplome: el piso en 0 sigue apagando todo y, apagado, lo calculado entra sin retener ni avisar', async () => {
    await reset();
    await putFloor(0);
    await tick(at(1000));
    await big(range(1, 10));
    await tick(at(2000));
    expect([(await stored()).hold, (await stored()).cardIds.length]).toEqual([undefined, 10]);
    expect(await piecesAtFloor()).toBe(0);
    expect(mails()).toHaveLength(0);
    await putFloor(F);
    await tick(at(3000));
    expect(await piecesAtFloor()).toBe(10);
  });

  it('desplome: cambiar `decks_name_equiv_enabled` la aplica; volver a ≥ 70 % del ancla la cierra', async () => {
    await reset();
    await big(range(1, 40));
    await tick(at(1000));
    await expectHeld(100);
    await big(range(1, 75));
    await tick(at(2000));
    expect([(await stored()).hold, (await stored()).cardIds.length, (await stored()).ref!.cardIds.length]).toEqual([undefined, 75, 100]);

    await big(range(1, 40));
    await tick(at(3000));
    expect((await stored()).hold).toBeDefined();
    expect((await api('PUT', '/admin/settings', w.adminToken, { decksNameEquivEnabled: false })).status).toBe(200);
    await tick(at(4000));
    expect([(await stored()).hold, (await stored()).cardIds.length]).toEqual([undefined, 40]);
    await api('PUT', '/admin/settings', w.adminToken, { decksNameEquivEnabled: true });
  });

  it('⭐ candado: solo `super_admin` acepta — el operador recibe 403 por las dos puertas y la retención sigue', async () => {
    await reset();
    await w.setDial('decks_name_equiv_enabled', true);
    await big(range(1, 40));
    await tick(at(1000));
    await expectHeld(100);
    for (const floorCents of [0, 100]) expect((await putFloor(floorCents, w.operatorToken)).status).toBe(403);
    for (const body of [{ decksNameEquivEnabled: false }, { decks_floor_cents: 0 }, { decks_floor_membership: { cardIds: [] } }]) {
      expect((await api('PUT', '/admin/settings', w.operatorToken, body)).status).toBe(403);
    }
    await tick(at(2000));
    await expectHeld(100);
  });

  it('correo: un envío colgado no retrasa la respuesta de quien pausa un deck', async () => {
    await reset();
    let release!: () => void;
    const hang = new Promise<{ id?: string }>((ok) => (release = () => ok({})));
    const send = jest.spyOn(w.mail, 'send').mockImplementationOnce(() => hang);
    try {
      expect((await api('PUT', `/admin/decks-meta/${bigDeck}`, w.operatorToken, { pausedByOperator: true })).status).toBe(200);
      await expectHeld(100);
    } finally {
      release();
      await sync.mailsSettled();
      send.mockRestore();
    }
  }, 15_000);

  it('correo: si falla se reintenta en el siguiente tic; con la retención abierta, cada 7 días; sin dueño no se marca', async () => {
    await reset();
    await big(range(1, 40));
    await w.h.prisma.user.update({ where: { id: ownerId }, data: { isOwner: false } });
    await tick(at(0));
    expect((await stored()).hold!.mailedAt).toBeNull();
    await w.h.prisma.user.update({ where: { id: ownerId }, data: { isOwner: true } });
    const send = jest.spyOn(w.mail, 'send').mockRejectedValueOnce(new Error('smtp caído'));
    try {
      await tick(at(HOUR));
      expect(send).toHaveBeenCalledTimes(1);
      expect((await stored()).hold!.mailedAt).toBeNull();
      await tick(at(2 * HOUR));
      expect(mails()).toHaveLength(1);
      expect((await stored()).hold!.mailedAt).toBe(at(2 * HOUR).toISOString());
      await tick(at(2 * HOUR + 7 * DAY - 1000));
      expect(mails()).toHaveLength(1);
      await tick(at(2 * HOUR + 7 * DAY));
      expect(mails()).toHaveLength(2);

      // El aviso de «ya se aplicó» también se reintenta.
      send.mockRejectedValueOnce(new Error('smtp caído'));
      await putFloor(0);
      await tick(at(8 * DAY));
      expect((await stored()).hold).toBeUndefined();
      await tick(at(8 * DAY + 2 * HOUR));
      await tick(at(8 * DAY + 4 * HOUR));
      expect(mails().filter((m) => m.subject.includes('salieron'))).toHaveLength(1);
      expect((await stored()).notice).toBeUndefined();
    } finally {
      send.mockRestore();
      await putFloor(F);
    }
  });

  it('PD-16: N ciclos retener/cerrar ⇒ 1 correo al día; a las 24 h, retenida sin aviso ⇒ otro', async () => {
    await reset();
    for (let i = 0; i < 10; i += 1) {
      await pauseBig(true);
      await sync.mailsSettled();
      await pauseBig(false);
      await sync.mailsSettled();
    }
    expect(mails()).toHaveLength(1);
    const closed = await stored();
    expect(closed.hold).toBeUndefined();
    const last = Date.parse(closed.lastHeldMailAt!); // la marca sobrevive al cierre

    await pauseBig(true);
    await sync.mailsSettled();
    await tick(new Date(last + DAY - 1000));
    expect((await stored()).hold!.mailedAt).toBeNull();
    expect(mails()).toHaveLength(1);
    await tick(new Date(last + DAY));
    expect(mails()).toHaveLength(2);
    const r = await stored();
    expect([r.hold!.mailedAt, r.lastHeldMailAt]).toEqual([new Date(last + DAY).toISOString(), new Date(last + DAY).toISOString()]);
  });

  it('PD-16: si la retención se cierra mientras sale el correo, la marca de las 24 h se escribe igual', async () => {
    await reset();
    const { send, release, started } = hangFirstSend();
    try {
      await pauseBig(true);
      await started();
      await pauseBig(false);
      release();
      await sync.mailsSettled();
      expect((await stored()).hold).toBeUndefined();
      expect((await stored()).lastHeldMailAt).toBeDefined();
      await pauseBig(true);
      await sync.mailsSettled();
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      release();
      await sync.mailsSettled();
      send.mockRestore();
    }
  }, 30_000);

  it('PD-16: un «aplicado» sin enviar llega aunque haya otra retención, y no cuenta para el tope', async () => {
    await reset();
    await big(range(1, 40));
    await tick(at(0));
    expect(held()).toHaveLength(1);
    const send = jest.spyOn(w.mail, 'send').mockRejectedValue(new Error('smtp caído'));
    try {
      await putFloor(0); // aceptado: salen 60; el aviso no puede salir
      await tick(at(HOUR));
      await putFloor(F);
      await big(range(1, 10)); // otra retención antes de enviarlo
      await tick(at(2 * HOUR));
      const r = await stored();
      expect(r.hold).toBeDefined();
      expect(r.notice!.removedIds).toHaveLength(60);
    } finally {
      send.mockRestore();
    }
    await tick(at(3 * HOUR));
    expect(applied()).toHaveLength(1);
    expect(applied()[0].text).toContain('60 cartas');
    expect(held()).toHaveLength(1); // la retención nueva espera a las 24 h
    expect((await stored()).lastHeldMailAt).toBe(at(0).toISOString());
    await tick(at(DAY));
    expect(held()).toHaveLength(2);
    expect(applied()).toHaveLength(1);
  });

  it('PD-16: dos avisos de «aplicado» que se juntan suman sus cartas', async () => {
    await reset();
    await big(range(1, 40));
    await tick(at(0));
    const send = jest.spyOn(w.mail, 'send').mockRejectedValue(new Error('smtp caído'));
    try {
      await putFloor(0); // salen 60
      await tick(at(HOUR));
      await putFloor(F);
      await big(range(1, 10));
      await tick(at(2 * HOUR));
      await putFloor(0); // salen 30 más
      await tick(at(3 * HOUR));
      expect((await stored()).notice!.removedIds).toHaveLength(90);
    } finally {
      send.mockRestore();
    }
    await tick(at(4 * HOUR));
    expect(applied()).toHaveLength(1);
    expect(applied()[0].text).toContain('90 cartas');
    expect((await stored()).notice).toBeUndefined();
    await putFloor(F);
  });

  it('PD-16: al vaciar por el fusible no se pierden la marca ni el «aplicado» pendiente', async () => {
    await reset();
    const notice = { at: at(0).toISOString(), removedIds: [cards[150]], byOwner: true };
    const lastHeldMailAt = at(0).toISOString();
    await w.setDial('decks_floor_membership', { cardIds: sorted(range(0, 100)), deckCount: 2, lastGoodAt: at(0).toISOString(), notice, lastHeldMailAt });
    const boom = jest.spyOn(w.h.app.get(DecksMetaService), 'equivalentsOf').mockRejectedValue(new Error('catálogo caído'));
    try {
      expect((await tick(at(29 * DAY))).status).toBe('expired');
    } finally {
      boom.mockRestore();
    }
    const r = await stored();
    expect([r.cardIds, r.notice, r.lastHeldMailAt]).toEqual([[], notice, lastHeldMailAt]);
  });

  it('correo: dos instancias con el mismo aviso a la vez ⇒ un solo envío (candado)', async () => {
    await reset();
    await big(range(1, 40));
    const other = new DecksFloorSyncService(
      w.h.app.get(PrismaService),
      w.h.app.get(DecksMetaService),
      floor,
      lp,
      w.h.app.get(SettingsService),
      w.mail,
    );
    const { send, release, started } = hangFirstSend();
    try {
      await sync.sync(at(0));
      await started();
      await other.sync(at(0));
      await other.mailsSettled();
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      release();
      await sync.mailsSettled();
      send.mockRestore();
    }
  }, 30_000);

  it('PD-Q5: 0, sync, 2300 ⇒ el correo no dice que el piso está apagado; si se deja en 0, dice cómo reponerlo', async () => {
    await reset();
    await big(range(1, 40));
    await tick(at(0));
    w.mail.sent.length = 0;
    await putFloor(0);
    await tick(at(HOUR)); // el «aplicado» se arma con el piso todavía en 0
    await putFloor(F); // y el dueño lo lee con el piso ya repuesto
    await sync.mailsSettled();
    expect(applied()).toHaveLength(1);
    const { text, html } = applied()[0];
    for (const body of [text, html!]) {
      expect(body).not.toMatch(/piso de decks está/);
      expect(body).toContain('Cuando preparé este aviso, tu piso de decks estaba en 0 (apagado).');
      expect(body).toContain('Si ya volviste a escribir tu precio mínimo, no tienes que hacer nada más');
      expect(body).toContain('«Catálogo y precios» › «Curva de precio» › «Piso para cartas de decks» y vuelve a ponerlo.');
    }
  });
});
