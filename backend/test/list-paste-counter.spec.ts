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
