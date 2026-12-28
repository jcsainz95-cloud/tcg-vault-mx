/**
 * correos-resumen.scheduler.spec.ts — §CORREOS-RESUMEN §3 (CR-4): el reintento solo del resumen, `spend-digest-retry`, cada hora
 * de 09:00 a 23:00 de México, sin variable nueva; `spend-digest` queda igual. BullMQ e ioredis MOCKEADOS. Propiedad: backend.
 */
import { ConfigService } from '@nestjs/config';

const addMock = jest.fn().mockResolvedValue(undefined);
let workerProcessor: ((job: { name: string; data?: unknown }) => unknown) | undefined;

jest.mock('bullmq', () => ({
  Queue: jest.fn().mockImplementation(() => ({ add: addMock, close: jest.fn().mockResolvedValue(undefined), on: jest.fn(), removeRepeatable: jest.fn().mockResolvedValue(true) })),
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
const catalog = { run: jest.fn(), runMetadataImport: jest.fn() } as never;

function build(env: Record<string, string>) {
  const watch = { run: jest.fn().mockResolvedValue({ owner: {} }) };
  const digest = { run: jest.fn().mockResolvedValue({ day: '2026-10-04', status: 'empty', alertCount: 0 }) };
  const svc = new SchedulerService(
    new ConfigService({ REDIS_URL: 'redis://localhost:6379', ...env }),
    stub(), stub(), stub(), stub(), stub(), stub(), stub(), stub(), stub(), catalog, priceIngest, stub(), stub(), stub(),
    stub(), stub(), stub(),
    ...([watch, digest] as never[]),
  );
  return { svc, digest };
}

describe('§CORREOS-RESUMEN — `spend-digest-retry` en el planificador', () => {
  it('cron fijo `0 9-23 * * *` de México (⛔ no lo mueve `SPEND_DIGEST_CRON`) y corre el MISMO `run({})`', async () => {
    const { svc, digest } = build({ SPEND_DIGEST_CRON: '30 10 * * *' });
    await svc.onModuleInit();
    await svc.setupDone;
    const by = Object.fromEntries(addMock.mock.calls.map((c) => [c[0], { repeat: c[2]?.repeat, jobId: c[2]?.jobId }]));
    expect(by['spend-digest-retry']).toEqual({ repeat: { pattern: '0 9-23 * * *', tz: 'America/Mexico_City' }, jobId: 'spend-digest-retry-daily' });
    expect(by['spend-digest'].repeat).toEqual({ pattern: '30 10 * * *', tz: 'America/Mexico_City' });
    await workerProcessor!({ name: 'spend-digest-retry' });
    expect(digest.run).toHaveBeenCalledTimes(1);
    expect(digest.run).toHaveBeenCalledWith({});
    await svc.onModuleDestroy();
  });
});
