/**
 * batch-publish-retry.scheduler.spec.ts — §ALTA-LOTE AL-23 (unit): el planificador registra `batch-publish-retry` cada 5 min y
 * `process()` lo enruta a `InventoryService.retryBatchPublications`. BullMQ e ioredis MOCKEADOS (patrón de `wishlist.scheduler.spec.ts`).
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
const priceIngest = {
  setQueue: jest.fn(),
  run: jest.fn().mockResolvedValue({}),
  runChild: jest.fn(),
  catchUpIfStale: jest.fn().mockResolvedValue({ enqueued: false }),
} as never;
const catalog = { run: jest.fn(), runMetadataImport: jest.fn() } as never;

function build() {
  const inventory = { retryBatchPublications: jest.fn().mockResolvedValue({ lots: 0 }) };
  // `inventory` es el ÚLTIMO parámetro del constructor (listas posicionales).
  const args: unknown[] = [new ConfigService({ REDIS_URL: 'redis://localhost:6379' }), ...Array.from({ length: SchedulerService.length - 2 }, () => undefined), inventory];
  for (let i = 1; i <= 20; i++) args[i] = stub();
  args[10] = catalog;
  args[11] = priceIngest;
  const svc = new (SchedulerService as unknown as new (...a: unknown[]) => SchedulerService)(...args);
  return { svc, inventory };
}

describe('§ALTA-LOTE AL-23 — `batch-publish-retry` en el planificador', () => {
  it('se programa cada 5 min y el worker lo enruta al reintento', async () => {
    const { svc, inventory } = build();
    await svc.onModuleInit();
    await svc.setupDone;
    const call = addMock.mock.calls.find((c) => c[0] === 'batch-publish-retry');
    expect({ repeat: call?.[2]?.repeat, jobId: call?.[2]?.jobId }).toEqual({ repeat: { pattern: '*/5 * * * *' }, jobId: 'batch-publish-retry-cron' });
    await workerProcessor!({ name: 'batch-publish-retry' });
    expect(inventory.retryBatchPublications).toHaveBeenCalledTimes(1);
    await svc.onModuleDestroy();
  });
});
