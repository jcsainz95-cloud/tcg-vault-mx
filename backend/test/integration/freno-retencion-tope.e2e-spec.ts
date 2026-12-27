/**
 * E2E — §FRENO-RETENCION «Tope» (FR-18): con muchas cartas el correo de las 08:00 se recorta por CORREO y la lista completa de cada
 * bloque recortado viaja en un CSV. Filas `pricing.brake_failed` → `SpendDigestService.run` → doble de correo.
 */
import { randomUUID } from 'crypto';
import { seedE2E } from '../../prisma/seed-e2e';
import { MailMessage } from '../../src/modules/mail/mail.port';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { SpendDigestService } from '../../src/modules/spend-alerts/spend-digest.service';
import { createSpendWorld, SpendWorld } from './helpers/spend-db';

const BRAKE = 'pricing.brake_failed';
const MISSING = 'spend_digest.block_missing';

const cut = {
  es: (x: number, t: number, file: string) => `Aquí van ${x} de esos ${t} precios, los de mayor cambio. La lista completa está en el archivo adjunto «${file}».`,
  en: (x: number, t: number, file: string) => `Showing ${x} of those ${t} prices, the ones that changed most. The full list is in the attached file “${file}”.`,
};
const fileOf = { es: (day: string) => `precios-por-revisar-${day}.csv`, en: (day: string) => `prices-to-review-${day}.csv` };

describe('E2E — §FRENO-RETENCION: el tope del correo (FR-18)', () => {
  let w: SpendWorld;
  let digest: SpendDigestService;
  const run = randomUUID().slice(0, 8);
  let setId: string;
  type Card = { id: string; vk: string; label: string };
  let pool: Card[] = [];

  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const mx = (day: string, h: number) => new Date(new Date(`${day}T00:00:00.000Z`).getTime() + (h + 6) * 3_600_000);
  const plus = (day: string, n: number) => ymd(new Date(new Date(`${day}T00:00:00.000Z`).getTime() + n * 86_400_000));
  const cronFor = (day: string) => digest.run({ now: mx(plus(day, 1), 8) });
  const mine = () => w.mail.sent.filter((x) => x.to === w.owner.email);
  const ownerLocale = (locale: 'es' | 'en') => w.h.prisma.user.update({ where: { id: w.owner.id }, data: { locale } });
  const clean = async () => {
    await w.h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.' } } });
    await w.h.prisma.auditLog.deleteMany({ where: { entityType: 'SpendDigestRun' } });
    await w.h.prisma.spendDigestRun.deleteMany({});
  };

  const dims = (c: Card) => ({ cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal' });
  /** `unheld` con un cambio distinto por carta (la primera, el más chico) y una sola fila de tanda con las `run`. */
  async function brake(day: string, unheld: Card[], runCards: Card[]) {
    const at = mx(day, 12);
    await w.h.prisma.auditLog.createMany({
      data: [
        ...unheld.map((c, i) => ({ action: BRAKE, entityType: 'PriceBrake', entityId: c.vk, createdAt: at, after: { state: 'unheld', ...dims(c), fromCents: 10_000, toCents: 30_000 + i * 100, at: at.toISOString() } })),
        ...(runCards.length > 0 ? [{ action: BRAKE, entityType: 'PriceBrake', entityId: `run:${randomUUID()}`, createdAt: at, after: { state: 'run', keys: runCards.map((c) => c.vk), at: at.toISOString() } }] : []),
      ],
    });
  }
  /** Un día que salió sin el bloque C (como queda en la base): fila `sent` y su marca. */
  async function missedDay(day: string) {
    await w.h.prisma.spendDigestRun.create({ data: { day: new Date(`${day}T00:00:00.000Z`), status: 'sent', alertCount: 0, attempts: 3, sentAt: mx(plus(day, 1), 10) } });
    await w.h.prisma.auditLog.create({ data: { action: MISSING, entityType: 'SpendDigestRun', entityId: `${day}:C` } });
  }

  const cardLines = (m: MailMessage) => m.text.split('\n').filter((l) => l.includes(`Carta Tope ${run}`));
  const csvRows = (m: MailMessage, name: string): string[] => {
    const a = (m.attachments ?? []).find((x) => x.filename === name);
    if (!a) throw new Error(`sin adjunto ${name}`);
    return a.content.toString('utf8').trimEnd().split('\n').slice(1);
  };
  const htmlBytes = (m: MailMessage) => Buffer.byteLength(m.html, 'utf8');

  beforeAll(async () => {
    w = await createSpendWorld();
    await seedE2E(w.h.prisma);
    digest = w.h.app.get(SpendDigestService);
    setId = (await w.h.prisma.cardSet.create({ data: { externalId: `frt-${run}`, name: `Set Tope ${run}` } })).id;
    const ids = Array.from({ length: 3_200 }, () => randomUUID());
    await w.h.prisma.card.createMany({
      data: ids.map((id, i) => ({ id, externalId: `frt-${run}-${i}`, setId, name: `Carta Tope ${run} ${i}`, number: String(i), rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal' as const] })),
    });
    pool = ids.map((id, i) => ({ id, vk: `${id}|raw|raw:NM|normal`, label: `Carta Tope ${run} ${i} ${i} (Set Tope ${run}) · Normal` }));
  }, 240_000);

  beforeEach(async () => {
    await clean();
    w.mail.reset();
    await ownerLocale('es');
  });
  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    if (!w) return;
    await clean();
    await ownerLocale('es');
    await w.h.prisma.card.deleteMany({ where: { setId } }).catch(() => undefined);
    await w.h.prisma.cardSet.deleteMany({ where: { id: setId } }).catch(() => undefined);
    await w.close();
  });

  it.each(['es', 'en'] as const)('(%s) 7 `unheld` + `run` de 3000 ⇒ 100 renglones (7+93), aviso, CSV de 3007 y HTML < 90 000 bytes', async (l) => {
    await ownerLocale(l);
    const day = '2036-03-02';
    const unheld = pool.slice(0, 7);
    const runCards = pool.slice(7, 3_007);
    await brake(day, unheld, runCards);
    expect((await cronFor(day)).status).toBe('sent');
    const m = mine()[0];
    const lines = cardLines(m);
    expect(lines).toHaveLength(100);
    for (const c of unheld) expect(lines.slice(0, 7).some((x) => x.startsWith(c.label))).toBe(true);
    const file = fileOf[l](day);
    expect(m.text).toContain(cut[l](93, 3_000, file));
    expect(m.text).not.toContain(cut[l](7, 7, file)); // el grupo entero no avisa
    // el aviso va tras el «Qué hacer» del grupo y antes de sus renglones
    const at = m.text.indexOf(cut[l](93, 3_000, file));
    expect(at).toBeGreaterThan(m.text.indexOf(l === 'es' ? 'Qué hacer: no todos' : 'What to do: not all'));
    expect(at).toBeLessThan(m.text.indexOf(lines[7]));
    expect(htmlBytes(m)).toBeLessThan(90_000);

    expect(m.attachments?.map((a) => [a.filename, a.contentType])).toEqual([[file, 'text/csv']]);
    const rows = csvRows(m, file);
    expect(rows).toHaveLength(3_007);
    // mismo orden que el correo: los renglones del cuerpo son los primeros de cada grupo del CSV
    const inCsv = [...rows.slice(0, 7), ...rows.slice(7, 100)].map((r) => r.split(',')[1]);
    expect(lines.map((x) => x.split(l === 'es' ? ' · mercado ' : ' · market ')[0])).toEqual(inCsv);
    expect(rows[0]).toBe(`${l === 'es' ? 'Sin retener' : 'Not held'},${unheld[6].label},100.00,306.00`);
    expect(rows[7].startsWith(l === 'es' ? 'Sin revisar,' : 'Unchecked,')).toBe(true);
  }, 120_000);

  it('100 cartas en total ⇒ todas en el cuerpo, sin aviso ni CSV; con 101 ya se recorta', async () => {
    const day = '2036-04-02';
    await brake(day, pool.slice(0, 7), pool.slice(7, 100));
    expect((await cronFor(day)).status).toBe('sent');
    expect(cardLines(mine()[0])).toHaveLength(100);
    expect(mine()[0].text).not.toContain('Aquí van');
    expect(mine()[0].attachments).toBeUndefined();
    w.mail.reset();
    await brake(plus(day, 2), pool.slice(0, 7), pool.slice(7, 101));
    expect((await cronFor(plus(day, 2))).status).toBe('sent');
    expect(cardLines(mine()[0])).toHaveLength(100);
    expect(csvRows(mine()[0], fileOf.es(plus(day, 2)))).toHaveLength(101);
  });

  it('2 bloques C que suman 100 cartas justas ⇒ todas en el cuerpo, sin aviso ni CSV; con 101 ya se recortan los dos (40 + 40)', async () => {
    /** El día y uno recuperado, cada uno 7 `unheld` + su `run`: con 2 bloques, cada uno pasa de los 40 que le tocarían al recortar. */
    async function twoBlocks(day: string, runToday: number) {
      const before = plus(day, -1);
      await brake(before, pool.slice(0, 7), pool.slice(7, 50));
      await brake(day, pool.slice(50, 57), pool.slice(57, 57 + runToday));
      await missedDay(before);
      expect((await cronFor(day)).status).toBe('sent');
      return { before, m: mine()[0] };
    }

    const exact = await twoBlocks('2036-04-12', 43);
    expect(exact.m.text).toContain('(del '); // el segundo bloque es el recuperado
    expect(cardLines(exact.m)).toHaveLength(100);
    expect(exact.m.text).not.toContain('Aquí van');
    expect(exact.m.attachments).toBeUndefined();

    await clean();
    w.mail.reset();
    const day = '2036-04-22';
    const over = await twoBlocks(day, 44);
    expect(cardLines(over.m)).toHaveLength(80);
    expect(over.m.text).toContain(cut.es(33, 43, fileOf.es(over.before)));
    expect(over.m.text).toContain(cut.es(33, 44, fileOf.es(day)));
    expect(csvRows(over.m, fileOf.es(over.before))).toHaveLength(50);
    expect(csvRows(over.m, fileOf.es(day))).toHaveLength(51);
  });

  it.each([
    // [unheld, run, renglones de unheld, renglones de run]
    [120, 5, 95, 5],
    [200, 200, 80, 20],
  ])('más de 80 `unheld` (%i) con `run` de %i ⇒ %i + %i: ningún grupo se queda sin renglones', async (m, v, mShown, vShown) => {
    const day = '2036-05-02';
    await brake(day, pool.slice(0, m), pool.slice(m, m + v));
    expect((await cronFor(day)).status).toBe('sent');
    const mail = mine()[0];
    const lines = cardLines(mail);
    expect(lines).toHaveLength(mShown + vShown);
    const unheldLines = lines.filter((x) => x.includes('mercado MX$100.00 →'));
    expect(unheldLines).toHaveLength(mShown);
    expect(mail.text).toContain(cut.es(mShown, m, fileOf.es(day)));
    if (vShown < v) expect(mail.text).toContain(cut.es(vShown, v, fileOf.es(day)));
    else expect(mail.text).not.toContain(cut.es(vShown, v, fileOf.es(day)));
    expect(csvRows(mail, fileOf.es(day))).toHaveLength(m + v);
  });

  it('día + 7 recuperados, cada uno 7 + 3000 ⇒ 10 renglones por bloque, 8 CSV y HTML < 102 000 bytes', async () => {
    const day = '2036-06-20';
    const days = Array.from({ length: 8 }, (_, i) => plus(day, -i));
    for (const d of days) await brake(d, pool.slice(0, 7), pool.slice(7, 3_007));
    for (const d of days.slice(1)) await missedDay(d);
    expect((await cronFor(day)).status).toBe('sent');
    const m = mine()[0];
    expect(cardLines(m)).toHaveLength(80);
    expect(m.attachments?.map((a) => a.filename).sort()).toEqual(days.map(fileOf.es).sort());
    for (const d of days) {
      expect(m.text).toContain(cut.es(3, 3_000, fileOf.es(d)));
      expect(csvRows(m, fileOf.es(d))).toHaveLength(3_007);
    }
    expect(htmlBytes(m)).toBeLessThan(102_000);
  }, 180_000);

  it('un bloque chico junto a uno grande: el chico sale entero y sin CSV', async () => {
    const day = '2036-07-10';
    const before = plus(day, -1);
    const small = pool.slice(3_100, 3_105);
    await brake(day, small.slice(0, 2), small.slice(2));
    await brake(before, pool.slice(0, 7), pool.slice(7, 307));
    await missedDay(before);
    expect((await cronFor(day)).status).toBe('sent');
    const m = mine()[0];
    for (const c of small) expect(cardLines(m).filter((x) => x.startsWith(c.label))).toHaveLength(1);
    expect(cardLines(m)).toHaveLength(5 + 40); // b = 2 ⇒ c = 40
    expect(m.text).toContain(cut.es(33, 300, fileOf.es(before)));
    expect(m.attachments?.map((a) => a.filename)).toEqual([fileOf.es(before)]);
  });

  it('el adjunto viaja en cada intento del mismo día', async () => {
    const day = '2036-08-02';
    await brake(day, pool.slice(0, 7), pool.slice(7, 207));
    const tried: MailMessage[] = [];
    const send = w.mail.send.bind(w.mail);
    jest.spyOn(w.mail, 'send').mockImplementation(async (msg) => {
      tried.push(msg);
      return send(msg);
    });
    w.mail.failNext = 1;
    expect((await cronFor(day)).status).toBe('failed');
    expect((await digest.run({ day, now: mx(plus(day, 1), 9) })).status).toBe('sent');
    const attempts = tried.filter((x) => x.to === w.owner.email);
    expect(attempts).toHaveLength(2);
    for (const a of attempts) expect(csvRows(a, fileOf.es(day))).toHaveLength(207);
  });

  it('al 3.er intento «sin el bloque» no hay CSV; el bloque recuperado trae el suyo con SU día', async () => {
    const day = '2036-09-02';
    await brake(day, pool.slice(0, 7), pool.slice(7, 207));
    const spy = jest.spyOn(w.h.app.get(PricingService), 'vigenteReviewCases').mockRejectedValue(new Error('consulta caída'));
    expect((await cronFor(day)).status).toBe('failed');
    expect((await digest.run({ day, now: mx(plus(day, 1), 9) })).status).toBe('failed');
    expect((await digest.run({ day, now: mx(plus(day, 1), 10) })).status).toBe('sent');
    expect(mine()[0].attachments).toBeUndefined();
    spy.mockRestore();
    w.mail.reset();
    expect((await cronFor(plus(day, 1))).status).toBe('sent');
    expect(mine()[0].text).toContain('(del ');
    expect(csvRows(mine()[0], fileOf.es(day))).toHaveLength(207);
    expect(mine()[0].attachments).toHaveLength(1);
  });
});
