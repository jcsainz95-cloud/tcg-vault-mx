/**
 * card-show.order-gate.spec.ts — §CARDSHOW-BOLETOS §12.4 (CSB-75): el turno en memoria antes de crear una compra.
 */
import { CardShowOrderGate } from '../src/modules/card-show/eventos/card-show-order-gate';

const deferred = () => {
  let done!: () => void;
  const promise = new Promise<void>((r) => (done = r));
  return { promise, done };
};
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string; getStatus?: () => number }) => `${e.getStatus?.()} ${e.code}`);
const tick = () => jest.advanceTimersByTimeAsync(0);

describe('CardShowOrderGate', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const occupy = (gate: CardShowOrderGate, n: number) => {
    const started: number[] = [];
    const items = Array.from({ length: n }, (_, i) => {
      const d = deferred();
      return { d, result: code(gate.run(async () => (started.push(i), d.promise))) };
    });
    return { started, items };
  };

  it('2 a la vez y en orden de llegada; 100 en espera; el 103.º no espera: 503 CS_BUSY', async () => {
    const gate = new CardShowOrderGate();
    const { started, items } = occupy(gate, 102);
    await tick();
    expect(started).toEqual([0, 1]);
    expect(await code(gate.run(async () => undefined))).toBe('503 CS_BUSY');
    items[1].d.done();
    await tick();
    expect(started).toEqual([0, 1, 2]);
    for (const it of items) it.d.done();
    await tick();
    expect(await Promise.all(items.map((x) => x.result))).toEqual(Array(102).fill('ok'));
    expect(await code(gate.run(async () => undefined))).toBe('ok');
  });

  it('quien espera más de 10 s sale con 503 CS_BUSY y no corre; el lugar no se pierde', async () => {
    const gate = new CardShowOrderGate();
    const { started, items } = occupy(gate, 3);
    let third: string | undefined;
    void items[2].result.then((v) => (third = v));
    await jest.advanceTimersByTimeAsync(9_999);
    expect(third).toBeUndefined();
    await jest.advanceTimersByTimeAsync(1);
    expect(third).toBe('503 CS_BUSY');
    items[0].d.done();
    items[1].d.done();
    await tick();
    expect(started).toEqual([0, 1]);
    const after = occupy(gate, 2);
    await tick();
    expect(after.started).toEqual([0, 1]);
    for (const it of after.items) it.d.done();
  });

  it('si el trabajo falla, el turno se libera y el error sale tal cual', async () => {
    const gate = new CardShowOrderGate();
    for (let i = 0; i < 3; i++) await expect(gate.run(async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(await code(gate.run(async () => undefined))).toBe('ok');
  });
});
