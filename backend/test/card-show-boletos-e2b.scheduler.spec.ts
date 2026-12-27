/**
 * card-show-boletos-e2b.scheduler.spec.ts — §CARDSHOW-BOLETOS §6 (unit): el planificador registra los dos relojes de las compras
 * (cada minuto y cada 5 min) y `process()` los enruta. BullMQ e ioredis MOCKEADOS.
 */
import { ConfigService } from '@nestjs/config';

const addMock = jest.fn().mockResolvedValue(undefined);
let workerProcessor: ((job: { name: string; data?: unknown }) => unknown) | undefined;

jest.mock('bullmq', () => ({
  Queue: jest.fn().mockImplementation(() => ({
    add: addMock,
    close: jest.fn().mockResolvedValue(undefined),
    on: jest.fn(),
    removeRepeatable: jest.fn().mockResolvedValue(true),
  })),
  Worker: jest.fn().mockImplementation((_name: string, processor: any) => {
    workerProcessor = processor;
    return { on: jest.fn(), close: jest.fn().mockResolvedValue(undefined) };
  }),
}));
jest.mock('ioredis', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({ on: jest.fn(), quit: jest.fn().mockResolvedValue(undefined), disconnect: jest.fn(), status: 'ready' })),
}));

import { SchedulerService } from '../src/jobs/scheduler.service';

beforeAll(() => {
  process.env.E2E_ENABLE_SCHEDULER = 'true';
});
afterAll(() => {
  delete process.env.E2E_ENABLE_SCHEDULER;
});

const stub = () => ({ run: jest.fn().mockResolvedValue({}) }) as never;
const priceIngest = { setQueue: jest.fn(), run: jest.fn().mockResolvedValue({}), runChild: jest.fn(), catchUpIfStale: jest.fn().mockResolvedValue({ enqueued: false }) } as never;

describe('§CARDSHOW-BOLETOS §6 — relojes de las compras en el planificador', () => {
  it('vencidas cada minuto y conciliación cada 5 min, y el worker los enruta', async () => {
    const jobs = { expireOrders: jest.fn().mockResolvedValue({}), reconcile: jest.fn().mockResolvedValue({}) };
    // `cardShowOrders` es el penúltimo parámetro; `inventory`, el último.
    const args: unknown[] = [new ConfigService({ REDIS_URL: 'redis://localhost:6379' }), ...Array.from({ length: SchedulerService.length - 3 }, () => undefined), jobs, undefined];
    for (let i = 1; i <= 20; i++) args[i] = stub();
    args[10] = { run: jest.fn(), runMetadataImport: jest.fn() };
    args[11] = priceIngest;
    const svc = new (SchedulerService as unknown as new (...a: unknown[]) => SchedulerService)(...args);
    await svc.onModuleInit();
    await svc.setupDone;
    const of = (name: string) => {
      const call = addMock.mock.calls.find((c) => c[0] === name);
      return { repeat: call?.[2]?.repeat, jobId: call?.[2]?.jobId };
    };
    expect(of('card-show-order-expiry')).toEqual({ repeat: { pattern: '* * * * *' }, jobId: 'card-show-order-expiry-cron' });
    expect(of('card-show-order-reconcile')).toEqual({ repeat: { pattern: '*/5 * * * *' }, jobId: 'card-show-order-reconcile-cron' });
    await workerProcessor!({ name: 'card-show-order-expiry' });
    await workerProcessor!({ name: 'card-show-order-reconcile' });
    expect([jobs.expireOrders.mock.calls.length, jobs.reconcile.mock.calls.length]).toEqual([1, 1]);
    await svc.onModuleDestroy();
  });
});

describe('§CARDSHOW-BOLETOS §6 — la cola de correos en el planificador', () => {
  it('cada minuto, y el worker la enruta', async () => {
    addMock.mockClear();
    const jobs = { expireOrders: jest.fn(), reconcile: jest.fn(), sendMail: jest.fn().mockResolvedValue({}) };
    const args: unknown[] = [new ConfigService({ REDIS_URL: 'redis://localhost:6379' }), ...Array.from({ length: SchedulerService.length - 3 }, () => undefined), jobs, undefined];
    for (let i = 1; i <= 20; i++) args[i] = stub();
    args[10] = { run: jest.fn(), runMetadataImport: jest.fn() };
    args[11] = priceIngest;
    const svc = new (SchedulerService as unknown as new (...a: unknown[]) => SchedulerService)(...args);
    await svc.onModuleInit();
    await svc.setupDone;
    const call = addMock.mock.calls.find((c) => c[0] === 'card-show-order-mail');
    expect([call?.[2]?.repeat, call?.[2]?.jobId]).toEqual([{ pattern: '* * * * *' }, 'card-show-order-mail-cron']);
    await workerProcessor!({ name: 'card-show-order-mail' });
    expect(jobs.sendMail.mock.calls.length).toBe(1);
    await svc.onModuleDestroy();
  });
});
