/**
 * E2E — §FRENO-RETENCION «Inicio» (FR-19): un disparo a mano del resumen antes de las 08:00 no pierde ni duplica filas del freno.
 * `X` = el día de calendario del disparo (a las 07:00 resume X−1) y de la fila de las 07:30, que cae en la ventana de X−1.
 */
import { randomUUID } from 'crypto';
import { seedE2E } from '../../prisma/seed-e2e';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { SpendDigestService } from '../../src/modules/spend-alerts/spend-digest.service';
import { createSpendWorld, SpendWorld } from './helpers/spend-db';

const BRAKE = 'pricing.brake_failed';

describe('E2E — §FRENO-RETENCION: el inicio de la ventana tras un disparo anticipado (FR-19)', () => {
  let w: SpendWorld;
  let digest: SpendDigestService;
  const run = randomUUID().slice(0, 8);
  let setId: string;
  let seq = 0;

  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const mx = (day: string, h: number, m = 0) => new Date(new Date(`${day}T00:00:00.000Z`).getTime() + ((h + 6) * 60 + m) * 60_000);
  const plus = (day: string, n: number) => ymd(new Date(new Date(`${day}T00:00:00.000Z`).getTime() + n * 86_400_000));
  /** El disparo sin `day` (job o botón) en el día `today` a la hora `h`: resume `today − 1`. */
  const runAt = (today: string, h: number) => digest.run({ now: mx(today, h) });
  const mine = () => w.mail.sent.filter((x) => x.to === w.owner.email);
  const statusOf = async (day: string) => (await w.h.prisma.spendDigestRun.findUnique({ where: { day: new Date(`${day}T00:00:00.000Z`) } }))?.status;
  const clean = async () => {
    await w.h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.' } } });
    await w.h.prisma.auditLog.deleteMany({ where: { entityType: 'SpendDigestRun' } });
    await w.h.prisma.spendDigestRun.deleteMany({});
  };

  type Card = { id: string; vk: string; label: string };
  async function card(): Promise<Card> {
    seq += 1;
    const c = await w.h.prisma.card.create({
      data: { externalId: `fri-${run}-${seq}`, setId, name: `Carta Inicio ${run} ${seq}`, number: String(seq), rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal'] },
    });
    return { id: c.id, vk: `${c.id}|raw|raw:NM|normal`, label: `Carta Inicio ${run} ${seq} ${seq} (Set Inicio ${run})` };
  }
  async function unheld(c: Card, written: Date) {
    await w.h.prisma.auditLog.create({
      data: { action: BRAKE, entityType: 'PriceBrake', entityId: c.vk, createdAt: written, after: { state: 'unheld', cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', fromCents: 10_000, toCents: 90_000, at: written.toISOString() } },
    });
  }
  /** En cuántos correos del dueño (y cuántas veces) sale nombrada la carta. */
  const times = (c: Card) => mine().reduce((n, m) => n + m.text.split('\n').filter((l) => l.includes(c.label)).length, 0);

  beforeAll(async () => {
    w = await createSpendWorld();
    await seedE2E(w.h.prisma);
    digest = w.h.app.get(SpendDigestService);
    setId = (await w.h.prisma.cardSet.create({ data: { externalId: `fri-${run}`, name: `Set Inicio ${run}` } })).id;
  }, 240_000);

  beforeEach(async () => {
    await clean();
    w.mail.reset();
    await w.h.prisma.user.update({ where: { id: w.owner.id }, data: { locale: 'es' } });
  });
  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    if (!w) return;
    await clean();
    await w.h.prisma.card.deleteMany({ where: { setId } }).catch(() => undefined);
    await w.h.prisma.cardSet.deleteMany({ where: { id: setId } }).catch(() => undefined);
    await w.close();
  });

  it('D−1 `sent` a las 07:00 ⇒ la fila de las 07:30 sale UNA vez, en el resumen de D; la de las 06:00 no se repite', async () => {
    const x = '2036-03-10';
    const [early, late] = [await card(), await card()];
    await unheld(early, mx(x, 6));
    expect((await runAt(x, 7)).status).toBe('sent');
    await unheld(late, mx(x, 7, 30));
    expect((await runAt(x, 8)).status).toBe('skipped'); // el cron de hoy ya no resume X−1
    expect((await runAt(plus(x, 1), 8)).status).toBe('sent');
    expect(times(early)).toBe(1);
    expect(times(late)).toBe(1);
  });

  it('D−1 `empty` a las 07:00 ⇒ la fila de las 07:30 sale UNA vez', async () => {
    const x = '2036-04-10';
    const late = await card();
    expect((await runAt(x, 7)).status).toBe('empty');
    await unheld(late, mx(x, 7, 30));
    await runAt(x, 8);
    expect((await runAt(plus(x, 1), 8)).status).toBe('sent');
    expect(times(late)).toBe(1);
  });

  it.each([
    ['el cron de las 08:00 de X vuelve a fallar', true, '2036-05-10'],
    ['el cron de las 08:00 de X no llegó a correr (`sentAt` se queda en las 07:00)', false, '2036-05-20'],
  ] as const)('D−1 `failed` y %s ⇒ sale con el cron siguiente y la fila de las 07:30, UNA vez', async (_name, eightRuns, x) => {
    const [early, late] = [await card(), await card()];
    await unheld(early, mx(x, 6));
    w.mail.failNext = 1;
    expect((await runAt(x, 7)).status).toBe('failed');
    await unheld(late, mx(x, 7, 30));
    if (eightRuns) {
      w.mail.failNext = 1;
      expect((await runAt(x, 8)).status).toBe('failed');
    }
    // El cron de X+1 resume X con X−1 todavía `failed`, y en la misma corrida reintenta X−1.
    await runAt(plus(x, 1), 8);
    expect(await statusOf(plus(x, -1))).toBe('sent');
    expect(times(early)).toBe(1);
    expect(times(late)).toBe(1);
  });

  it('D−1 salió sin C (marca) antes de las 08:00 ⇒ al recuperarlo, la fila de las 07:30 sale UNA vez', async () => {
    const x = '2036-06-10';
    const previous = plus(x, -1);
    const [early, late] = [await card(), await card()];
    await unheld(early, mx(x, 5));
    const spy = jest.spyOn(w.h.app.get(PricingService), 'vigenteReviewCases').mockRejectedValue(new Error('consulta caída'));
    expect((await runAt(x, 7)).status).toBe('failed');
    expect((await digest.run({ day: previous, now: mx(x, 7, 5) })).status).toBe('failed');
    expect((await digest.run({ day: previous, now: mx(x, 7, 10) })).status).toBe('sent');
    spy.mockRestore();
    w.mail.reset();
    await unheld(late, mx(x, 7, 30));
    expect((await runAt(plus(x, 1), 8)).status).toBe('sent');
    expect(times(early)).toBe(1);
    expect(times(late)).toBe(1);
  });

  it('sin fila de D−1 ⇒ las filas de su ventana salen en D (una vez)', async () => {
    const d = '2036-07-10';
    const [late, before] = [await card(), await card()];
    await unheld(late, mx(d, 7, 30)); // ventana de D−1, que nunca corrió
    await unheld(before, mx(plus(d, -1), 7, 30)); // anterior a D−1 08:00: ventana de D−2, se pierde (límite escrito)
    expect((await runAt(plus(d, 1), 8)).status).toBe('sent');
    expect(times(late)).toBe(1);
    expect(times(before)).toBe(0);
  });

  it('con el cron a su hora (D−1 `sent` a las 08:00 o después) no cambia nada: ninguna fila se repite', async () => {
    const x = '2036-08-10';
    const [a, b] = [await card(), await card()];
    await unheld(a, mx(x, 7, 59));
    expect((await runAt(x, 8)).status).toBe('sent');
    await unheld(b, mx(x, 8, 15));
    expect((await runAt(plus(x, 1), 8)).status).toBe('sent');
    expect(times(a)).toBe(1);
    expect(times(b)).toBe(1);
  });
});
