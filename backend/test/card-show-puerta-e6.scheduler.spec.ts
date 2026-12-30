/**
 * card-show-puerta-e6.scheduler.spec.ts — §CARDSHOW-PUERTA §2.3 (unit): la lista de respaldo corre cada 5 min y `process()`
 * la enruta. BullMQ e ioredis MOCKEADOS.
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

describe('§CARDSHOW-PUERTA §2.3 — la lista de respaldo en el planificador', () => {
  it('cada 5 min, y el worker la enruta', async () => {
    const jobs = { expireOrders: jest.fn(), reconcile: jest.fn(), sendMail: jest.fn(), sendBackupLists: jest.fn().mockResolvedValue({}) };
    // `cardShowOrders` es el penúltimo parámetro; `inventory`, el último.
    const args: unknown[] = [new ConfigService({ REDIS_URL: 'redis://localhost:6379' }), ...Array.from({ length: SchedulerService.length - 3 }, () => undefined), jobs, undefined];
    for (let i = 1; i <= 20; i++) args[i] = stub();
    args[10] = { run: jest.fn(), runMetadataImport: jest.fn() };
    args[11] = priceIngest;
    const svc = new (SchedulerService as unknown as new (...a: unknown[]) => SchedulerService)(...args);
    await svc.onModuleInit();
    await svc.setupDone;
    const call = addMock.mock.calls.find((c) => c[0] === 'card-show-backup-list');
    expect([call?.[2]?.repeat, call?.[2]?.jobId]).toEqual([{ pattern: '*/5 * * * *' }, 'card-show-backup-list-cron']);
    await workerProcessor!({ name: 'card-show-backup-list' });
    expect(jobs.sendBackupLists.mock.calls.length).toBe(1);
    await svc.onModuleDestroy();
  });
});
