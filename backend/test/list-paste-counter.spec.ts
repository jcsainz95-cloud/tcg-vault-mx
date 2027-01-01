/**
 * §USO-FUNCIONES §4 (criterios 2, 3 y 4) — contador anónimo de listas pegadas, sin infraestructura. El recorrido HTTP y la
 * tabla contra Postgres están en `test/integration/marketing-c10.e2e-spec.ts`.
 * Determinista (reloj inyectado, sin azar): N=1.
 */
import { Logger } from '@nestjs/common';
import { ListPasteCounterService } from '../src/modules/decks-meta/list-paste-counter.service';
import { DecksMetaController } from '../src/modules/decks-meta/decks-meta.controller';

const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36';
const make = (upsert: jest.Mock) => new ListPasteCounterService({ listPasteDailyCount: { upsert } } as never);

describe('ListPasteCounterService', () => {
  it('suma 1 al día CDMX: a las 23:59 de México cuenta en ese día, no en el día UTC', async () => {
    const upsert = jest.fn(async () => ({}));
    // 2027-03-10 23:59 CDMX = 2027-03-11 05:59 UTC.
    await make(upsert).record(BROWSER, new Date('2027-03-11T05:59:00.000Z'));
    const day = new Date('2027-03-10T00:00:00.000Z');
    expect(upsert).toHaveBeenCalledWith({ where: { day }, create: { day, count: 1 }, update: { count: { increment: 1 } } });
  });

  it.each([[''], ['   '], [undefined], ['Googlebot/2.1'], ['curl/8.5.0'], ['python-requests/2.31']])('robot o User-Agent vacío (%p) ⇒ no suma', async (ua) => {
    const upsert = jest.fn(async () => ({}));
    await make(upsert).record(ua);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('un fallo del contador no lanza: solo deja `warn`, sin reintento', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const upsert = jest.fn(async () => {
      throw new Error('db down');
    });
    await expect(make(upsert).record(BROWSER)).resolves.toBeUndefined();
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

/** Doble de `upsert` que se queda atorado hasta `release()`; anota cada escritura y cuántas hay a la vez. */
function stuck() {
  const writes: { day: string; create: number; increment: number }[] = [];
  const state = { open: 0, maxOpen: 0 };
  const held: (() => void)[] = [];
  let released = false;
  const upsert = jest.fn(async (a: { where: { day: Date }; create: { count: number }; update: { count: { increment: number } } }) => {
    writes.push({ day: a.where.day.toISOString().slice(0, 10), create: a.create.count, increment: a.update.count.increment });
    state.maxOpen = Math.max(state.maxOpen, ++state.open);
    if (!released) await new Promise<void>((r) => held.push(r));
    state.open--;
  });
  const release = () => {
    released = true;
    held.splice(0).forEach((r) => r());
  };
  return { upsert: upsert as unknown as jest.Mock, writes, state, release };
}
const tick = () => new Promise((r) => setImmediate(r));
const D1 = new Date('2027-03-10T18:00:00.000Z');
const D2 = new Date('2027-03-11T18:00:00.000Z');

describe('ListPasteCounterService · una sola escritura en curso (C10-Q1 / USO-S3)', () => {
  it('con la escritura atorada, 50 listas no abren más de una; al soltarse se suman las 50', async () => {
    const db = stuck();
    const svc = make(db.upsert);
    const done = [svc.record(BROWSER, D1)];
    await tick();
    for (let i = 1; i < 50; i++) done.push(svc.record(BROWSER, D1));
    await tick();
    expect(db.upsert).toHaveBeenCalledTimes(1);
    db.release();
    await Promise.all(done);
    expect(db.state.maxOpen).toBe(1);
    expect(db.writes).toEqual([
      { day: '2027-03-10', create: 1, increment: 1 },
      { day: '2027-03-10', create: 49, increment: 49 },
    ]);
  });

  it('el día CDMX cambia con acumulado pendiente: cada lista va a su día', async () => {
    const db = stuck();
    const svc = make(db.upsert);
    const first = svc.record(BROWSER, D1);
    await tick();
    for (const now of [D1, D1, D1, D2, D2]) void svc.record(BROWSER, now);
    db.release();
    await first;
    expect(db.writes.map((w) => [w.day, w.increment])).toEqual([['2027-03-10', 1], ['2027-03-10', 3], ['2027-03-11', 2]]);
    // Terminada la tanda, la siguiente lista vuelve a escribir.
    await svc.record(BROWSER, D2);
    expect(db.writes).toHaveLength(4);
  });

  it('si una escritura falla se pierde SOLO ese lote: lo acumulado después se escribe', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const upsert = jest.fn(async () => ({})).mockImplementationOnce(() => {
      throw new Error('db down'); // también un lanzamiento SÍNCRONO
    });
    const svc = make(upsert);
    await svc.record(BROWSER, D1);
    await svc.record(BROWSER, D1);
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe('DecksMetaController.paste · conteo', () => {
  it('no espera al contador: la respuesta sale aunque la escritura no termine', async () => {
    const result = { groups: [] };
    const record = jest.fn(() => new Promise<void>(() => undefined));
    const ctrl = new DecksMetaController({ paste: jest.fn(async () => result) } as never, { record } as never);
    await expect(ctrl.paste({ text: '4 Dragapult ex TWM 130' }, BROWSER)).resolves.toBe(result);
    expect(record).toHaveBeenCalledWith(BROWSER);
  });

  it('si calcular la respuesta falla (422) no se cuenta', async () => {
    const record = jest.fn();
    const ctrl = new DecksMetaController(
      {
        paste: jest.fn(async () => {
          throw new Error('DECK_LIST_UNPARSEABLE');
        }),
      } as never,
      { record } as never,
    );
    await expect(ctrl.paste({ text: 'x' }, BROWSER)).rejects.toThrow('DECK_LIST_UNPARSEABLE');
    expect(record).not.toHaveBeenCalled();
  });
});
