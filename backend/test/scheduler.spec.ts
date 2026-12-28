import { ConfigService } from '@nestjs/config';
import { PriceSyncJobService } from '../src/jobs/price-sync.service';
import { FxRefreshJobService } from '../src/jobs/fx-refresh.service';
import { PortfolioSnapshotJobService } from '../src/jobs/portfolio-snapshot.service';
import { IneRetentionJobService } from '../src/jobs/ine-retention.service';
import { BuylistSweepJobService } from '../src/jobs/buylist-sweep.service';
import { DisputeDeadlineJobService } from '../src/jobs/dispute-deadline.service';
import { AuthTokenSweepJobService } from '../src/jobs/auth-token-sweep.service';
import { SetPriceSyncJobService } from '../src/jobs/set-price-sync.service';
import { SetValueSnapshotJobService } from '../src/jobs/set-value-snapshot.service';
import { CatalogPriceSyncJobService } from '../src/jobs/catalog-price-sync.service';
import { PriceIngestJobService } from '../src/jobs/price-ingest.service';
import { SealedPriceIngestJobService } from '../src/jobs/sealed-price-ingest.service';
import { OrderReservationSweepJobService } from '../src/jobs/order-reservation-sweep.service';

// BullMQ + ioredis mockeados: capturamos qué jobs se programan sin infra real (Redis).
const addMock = jest.fn().mockResolvedValue(undefined);
const queueCloseMock = jest.fn().mockResolvedValue(undefined);
const queueOnMock = jest.fn();
const workerOnMock = jest.fn();
const workerCloseMock = jest.fn().mockResolvedValue(undefined);
let workerProcessor: ((job: { name: string }) => unknown) | undefined;

jest.mock('bullmq', () => ({
  Queue: jest
    .fn()
    .mockImplementation(() => ({
      add: addMock,
      close: queueCloseMock,
      on: queueOnMock,
      // v1.68: el scheduler retira (best-effort) el repetible viejo `guest-order-sweep`.
      removeRepeatable: jest.fn().mockResolvedValue(true),
    })),
  Worker: jest.fn().mockImplementation((_name: string, processor: any) => {
    workerProcessor = processor;
    return { on: workerOnMock, close: workerCloseMock };
  }),
}));

// Auditoría 2026-08-17: la conexión ahora registra listeners ('error'/'ready') y el destroy
// consulta `status` (quit solo con conexión lista; si no, disconnect duro).
const redisOnMock = jest.fn();
const redisQuitMock = jest.fn().mockResolvedValue(undefined);
const redisDisconnectMock = jest.fn();
const redisCtorMock = jest.fn();

jest.mock('ioredis', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation((...args: unknown[]) => {
    redisCtorMock(...args);
    return {
      on: redisOnMock,
      quit: redisQuitMock,
      disconnect: redisDisconnectMock,
      status: 'ready',
    };
  }),
}));

// Import DESPUÉS de los mocks para que el servicio use las clases mockeadas.
import { SchedulerService } from '../src/jobs/scheduler.service';

// El scheduler NO arranca bajo `NODE_ENV=test` (config/test-env.ts, arreglo CI 2026-08-18):
// cada harness E2E levantaba crons + worker reales y el catch-up de price-ingest colgaba el
// teardown. Estas pruebas SÍ quieren ejercitar el wiring → lo re-activan explícitamente.
// El gating en sí se prueba en el describe «deshabilitado bajo NODE_ENV=test» del final.
beforeAll(() => {
  process.env.E2E_ENABLE_SCHEDULER = 'true';
});
afterAll(() => {
  delete process.env.E2E_ENABLE_SCHEDULER;
});

const jobs = {} as PriceSyncJobService;
const fx = {} as FxRefreshJobService;
const snap = {} as PortfolioSnapshotJobService;
const ine = { run: jest.fn().mockResolvedValue({ purged: 0, scanned: 0 }) } as unknown as IneRetentionJobService;
const sweep = { run: jest.fn().mockResolvedValue({ rejected: 0, abandoned: 0 }) } as unknown as BuylistSweepJobService;
const dispute = { run: jest.fn().mockResolvedValue({ expired: 0 }) } as unknown as DisputeDeadlineJobService;
const tokens = { run: jest.fn().mockResolvedValue({ deleted: 0 }) } as unknown as AuthTokenSweepJobService;
const setPrice = {
  run: jest.fn().mockResolvedValue({ setId: 's1', priced: 10, total: 10 }),
} as unknown as SetPriceSyncJobService;
const setSnap = {
  run: jest.fn().mockResolvedValue({ setId: 's1', totalValueMxnCents: 0, pricedCardCount: 0, totalCardCount: 0 }),
} as unknown as SetValueSnapshotJobService;
const catalogPrice = {
  run: jest.fn().mockResolvedValue({ jobId: 'catalog-sync-all-1', setsQueued: 0, remaining: 0 }),
  runMetadataImport: jest.fn().mockResolvedValue({ jobId: 'catalog-sync-all-2', setsQueued: 0, remaining: 0 }),
} as unknown as CatalogPriceSyncJobService;
const priceIngest = {
  setQueue: jest.fn(),
  run: jest.fn().mockResolvedValue({ job: 'price-ingest', enqueued: true }),
  runChild: jest.fn().mockResolvedValue(undefined),
  catchUpIfStale: jest.fn().mockResolvedValue({ enqueued: false, reason: 'recent' }),
} as unknown as PriceIngestJobService;
// v1.19-sealed-tcgcsv: job de la referencia de mercado del sellado (secuencial, sin fan-out).
const sealedPriceIngest = {
  run: jest.fn().mockResolvedValue({ job: 'sealed-price-ingest', enqueued: true }),
} as unknown as SealedPriceIngestJobService;
// v1.68 (§4-R.4): barrido ÚNICO de reservas vencidas (bóveda e invitado); sustituye a guest-order-sweep.
const orderReservationSweep = {
  run: jest.fn().mockResolvedValue({ swept: 0, skipped: 0, legacySwept: 0 }),
} as unknown as OrderReservationSweepJobService;
// DECKS-META Fase 2 (§7): refresh semanal de decks meta (fail-closed por dial).
const decksMetaRefresh = {
  run: jest.fn().mockResolvedValue({ skipped: true, reason: 'DIAL_OFF', mode: 'off' }),
} as unknown as import('../src/modules/decks-meta/decks-meta-refresh.service').DecksMetaRefreshService;

function build(config: ConfigService) {
  return new SchedulerService(
    config, jobs, fx, snap, ine, sweep, dispute, tokens, setPrice, setSnap, catalogPrice, priceIngest,
    sealedPriceIngest, orderReservationSweep, decksMetaRefresh,
  );
}

/**
 * BE-5 / v15-D1 — El scheduler BullMQ solo se activa con REDIS_URL. Sin él queda DESHABILITADO
 * y NO abre conexiones (así el arranque local/tests/CI sin infra no se rompe). Con REDIS_URL,
 * programa los 7 jobs diarios (3 de pricing + 4 de barrido) y los enruta en el worker.
 */
describe('SchedulerService — gating por REDIS_URL', () => {
  // ConfigService.get('REDIS_URL') cae a process.env, que en CI SÍ define REDIS_URL.
  // Lo removemos para que el caso "sin REDIS_URL" observe realmente su ausencia.
  let prevRedisUrl: string | undefined;
  beforeEach(() => {
    prevRedisUrl = process.env.REDIS_URL;
    delete process.env.REDIS_URL;
  });
  afterEach(() => {
    if (prevRedisUrl !== undefined) process.env.REDIS_URL = prevRedisUrl;
    else delete process.env.REDIS_URL;
  });

  it('sin REDIS_URL: onModuleInit es no-op y onModuleDestroy no falla', async () => {
    const config = new ConfigService({}); // sin REDIS_URL
    const svc = build(config);
    await expect(svc.onModuleInit()).resolves.toBeUndefined();
    await expect(svc.onModuleDestroy()).resolves.toBeUndefined();
    expect(addMock).not.toHaveBeenCalled();
  });
});

describe('SchedulerService — con REDIS_URL programa los diarios + price-ingest 2×/día + metadata', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    workerProcessor = undefined;
  });

  it('programa fx/price/snapshot + barridos + price-ingest (default) + metadata, y los enruta', async () => {
    const config = new ConfigService({ REDIS_URL: 'redis://localhost:6379' });
    const svc = build(config);
    await svc.onModuleInit();
    await svc.setupDone; // el wiring BullMQ corre en background (no bloquea el boot)

    const scheduled = addMock.mock.calls.map((c) => ({ name: c[0], pattern: c[2]?.repeat?.pattern }));
    const byName = Object.fromEntries(scheduled.map((s) => [s.name, s.pattern]));
    expect(byName).toEqual({
      'fx-refresh': '0 6 * * *',
      'price-sync': '15 6 * * *',
      // v1.9-set-chart: orden duro FX → set-price-sync (30 6) → set-value-snapshot (15 7).
      'set-price-sync': '30 6 * * *',
      'portfolio-snapshot': '0 7 * * *',
      'set-value-snapshot': '15 7 * * *',
      'ine-retention': '30 7 * * *',
      'dispute-deadline': '45 7 * * *',
      'buylist-sweep': '0 8 * * *',
      'auth-token-sweep': '15 8 * * *',
      // WS-A: price-ingest 2×/día POR DEFECTO (reemplaza el barrido pesado catalog-price-sync).
      'price-ingest-1': '0 0 * * *',
      'price-ingest-2': '0 12 * * *',
      // v1.19-sealed-tcgcsv: referencia del sellado 1×/día tras la actualización TCGCSV (~20:00
      // UTC) y tras fx-refresh (orden suave). Fail-closed por dial (seed off).
      'sealed-price-ingest': '30 21 * * *',
      // WS-A: metadata (sets nuevos, force:false) — cadencia ligera diaria (01:00 UTC).
      'catalog-metadata-sync': '0 1 * * *',
      // v1.68 (§4-R.4): NO es diario — una reserva sin pagar bloquea piezas únicas 60 min, así
      // que barre cada 15 min. Sustituye a `guest-order-sweep`.
      'order-reservation-sweep': '*/15 * * * *',
      // DECKS-META Fase 2 (§7): refresh SEMANAL de decks meta (lunes 09:00 UTC). Fail-closed por dial.
      'decks-meta-refresh': '0 9 * * 1',
    });
    // El barrido pesado catalog-price-sync YA NO se auto-programa (su rol de pricing lo tomó price-ingest).
    expect(byName['catalog-price-sync-1']).toBeUndefined();
    expect(byName['catalog-price-sync-2']).toBeUndefined();

    // El worker enruta cada barrido a su servicio (single-flight vía jobId + removeOnComplete).
    expect(workerProcessor).toBeDefined();
    await workerProcessor!({ name: 'ine-retention' });
    await workerProcessor!({ name: 'buylist-sweep' });
    await workerProcessor!({ name: 'dispute-deadline' });
    await workerProcessor!({ name: 'auth-token-sweep' });
    await workerProcessor!({ name: 'set-price-sync' });
    await workerProcessor!({ name: 'set-value-snapshot' });
    // WS-A: metadata cron → import de sets nuevos (force:false), NO el barrido pesado.
    await workerProcessor!({ name: 'catalog-metadata-sync' });
    expect(ine.run).toHaveBeenCalled();
    expect(sweep.run).toHaveBeenCalled();
    expect(dispute.run).toHaveBeenCalled();
    expect(tokens.run).toHaveBeenCalled();
    expect(setPrice.run).toHaveBeenCalled();
    expect(setSnap.run).toHaveBeenCalled();
    expect(catalogPrice.runMetadataImport).toHaveBeenCalledTimes(1);
    // El barrido pesado force:true (run) NO lo dispara el scheduler (solo el disparo manual de ops).
    expect(catalogPrice.run).not.toHaveBeenCalled();

    // WS-A (v1.14-price-ingest): la cola se ENTREGA al ingest para el fan-out por set, y el worker
    // enruta el parent (`price-ingest` → run) y el child (`price-ingest-set` → runChild).
    expect(priceIngest.setQueue).toHaveBeenCalled();
    await workerProcessor!({ name: 'price-ingest-1' });
    await workerProcessor!({ name: 'price-ingest-set', data: { setId: 's1', fx: { rate: 18, bufferPct: 0 } } } as any);
    expect(priceIngest.run).toHaveBeenCalled();
    expect(priceIngest.runChild).toHaveBeenCalledWith({ setId: 's1', fx: { rate: 18, bufferPct: 0 } });

    // v1.19-sealed-tcgcsv: el worker enruta sealed-price-ingest a su servicio (secuencial AWAITED).
    await workerProcessor!({ name: 'sealed-price-ingest' });
    expect(sealedPriceIngest.run).toHaveBeenCalledTimes(1);

    // v1.68 (§4-R.4): el worker enruta order-reservation-sweep a su servicio, y acepta el nombre
    // viejo `guest-order-sweep` como alias un release (repetible que pudo quedar en Redis).
    await workerProcessor!({ name: 'order-reservation-sweep' });
    expect(orderReservationSweep.run).toHaveBeenCalledTimes(1);
    await workerProcessor!({ name: 'guest-order-sweep' });
    expect(orderReservationSweep.run).toHaveBeenCalledTimes(2);

    // DECKS-META Fase 2 (§7): el worker enruta el refresh semanal a su servicio.
    await workerProcessor!({ name: 'decks-meta-refresh' });
    expect(decksMetaRefresh.run).toHaveBeenCalledTimes(1);

    await svc.onModuleDestroy();
  });

  it('los crons de price-ingest/metadata son overridables por env (devops)', async () => {
    const config = new ConfigService({
      REDIS_URL: 'redis://localhost:6379',
      PRICE_INGEST_CRON_1: '0 3 * * *',
      PRICE_INGEST_CRON_2: '0 15 * * *',
      SEALED_PRICE_INGEST_CRON: '45 22 * * *',
      CATALOG_METADATA_SYNC_CRON: '0 2 * * 0',
      GUEST_ORDER_SWEEP_CRON: '*/30 * * * *',
    });
    const svc = build(config);
    await svc.onModuleInit();
    await svc.setupDone;

    const byName = Object.fromEntries(addMock.mock.calls.map((c) => [c[0], c[2]?.repeat?.pattern]));
    expect(byName['price-ingest-1']).toBe('0 3 * * *');
    expect(byName['price-ingest-2']).toBe('0 15 * * *');
    expect(byName['sealed-price-ingest']).toBe('45 22 * * *');
    expect(byName['catalog-metadata-sync']).toBe('0 2 * * 0');
    // v1.68: la env `GUEST_ORDER_SWEEP_CRON` se conserva por compatibilidad y gobierna el barrido único.
    expect(byName['order-reservation-sweep']).toBe('*/30 * * * *');

    await svc.onModuleDestroy();
  });
});

/**
 * Auditoría de precios (2026-08-17) — robustez de la conexión y visibilidad de fallos:
 *  - `family: 0` por default (Railway private networking = IPv6-only; el default IPv4 de
 *    ioredis dejaba la conexión reintentando PARA SIEMPRE en silencio y los crons no corrían).
 *  - Overrides: env `REDIS_FAMILY` gana; `?family=` en la URL se respeta (no se pisa).
 *  - Listeners: conexión ('error'/'ready'), cola ('error') y worker ('failed'/'error'/'completed').
 *  - Catch-up al boot: sin ingesta reciente → se encola un price-ingest inmediato (dedup por día).
 */
describe('SchedulerService — conexión Redis robusta (Railway IPv6) + visibilidad + catch-up', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    workerProcessor = undefined;
  });

  it('crea IORedis con family:0 (dual-stack) y maxRetriesPerRequest:null por default', async () => {
    const svc = build(new ConfigService({ REDIS_URL: 'redis://redis.railway.internal:6379' }));
    await svc.onModuleInit();
    await svc.setupDone;

    expect(redisCtorMock).toHaveBeenCalledWith('redis://redis.railway.internal:6379', {
      maxRetriesPerRequest: null,
      family: 0,
    });
    await svc.onModuleDestroy();
  });

  it('REDIS_FAMILY=6 (env) hace override del default', async () => {
    const svc = build(
      new ConfigService({ REDIS_URL: 'redis://redis.railway.internal:6379', REDIS_FAMILY: '6' }),
    );
    await svc.onModuleInit();
    await svc.setupDone;

    expect(redisCtorMock).toHaveBeenCalledWith(
      'redis://redis.railway.internal:6379',
      expect.objectContaining({ family: 6 }),
    );
    await svc.onModuleDestroy();
  });

  it('si la URL trae ?family=, NO se pisa con la opción explícita (la URL manda)', async () => {
    const svc = build(
      new ConfigService({ REDIS_URL: 'redis://redis.railway.internal:6379?family=0' }),
    );
    await svc.onModuleInit();
    await svc.setupDone;

    const opts = redisCtorMock.mock.calls[0][1];
    expect(opts).toEqual({ maxRetriesPerRequest: null }); // sin `family` explícito
    await svc.onModuleDestroy();
  });

  it('registra listeners de error/ready en la conexión, error en la cola y failed/error/completed en el worker', async () => {
    const svc = build(new ConfigService({ REDIS_URL: 'redis://localhost:6379' }));
    await svc.onModuleInit();
    await svc.setupDone;

    const connEvents = redisOnMock.mock.calls.map((c) => c[0]);
    expect(connEvents).toEqual(expect.arrayContaining(['error', 'ready']));
    expect(queueOnMock).toHaveBeenCalledWith('error', expect.any(Function));
    const workerEvents = workerOnMock.mock.calls.map((c) => c[0]);
    expect(workerEvents).toEqual(expect.arrayContaining(['failed', 'error', 'completed']));
    await svc.onModuleDestroy();
  });

  it('al terminar el wiring dispara el catch-up de price-ingest (precios se pueblan solos tras deploy)', async () => {
    const svc = build(new ConfigService({ REDIS_URL: 'redis://localhost:6379' }));
    await svc.onModuleInit();
    await svc.setupDone;

    expect(priceIngest.catchUpIfStale).toHaveBeenCalledTimes(1);
    await svc.onModuleDestroy();
  });

  it('un fallo del wiring NO revienta el boot: setupDone resuelve y el error queda loggeado', async () => {
    (priceIngest.catchUpIfStale as jest.Mock).mockRejectedValueOnce(new Error('db down'));
    const svc = build(new ConfigService({ REDIS_URL: 'redis://localhost:6379' }));
    await expect(svc.onModuleInit()).resolves.toBeUndefined();
    await expect(svc.setupDone).resolves.toBeUndefined(); // catch interno, nunca unhandled
    await svc.onModuleDestroy();
  });

  it('onModuleDestroy con conexión NO lista: disconnect() duro (quit() colgaría offline)', async () => {
    // La conexión mockeada reporta status 'connecting' para este caso.
    const ioredis = jest.requireMock('ioredis').default as jest.Mock;
    ioredis.mockImplementationOnce((...args: unknown[]) => {
      redisCtorMock(...args);
      return {
        on: redisOnMock,
        quit: redisQuitMock,
        disconnect: redisDisconnectMock,
        status: 'connecting',
      };
    });
    const svc = build(new ConfigService({ REDIS_URL: 'redis://localhost:6379' }));
    await svc.onModuleInit();
    await svc.setupDone;

    await svc.onModuleDestroy();
    expect(redisQuitMock).not.toHaveBeenCalled();
    expect(redisDisconnectMock).toHaveBeenCalledTimes(1);
  });
});

/**
 * Arreglo CI 2026-08-18 (run 32080601928): bajo la suite automatizada el scheduler queda
 * DESHABILITADO — no abre conexiones ni encola nada — porque cada spec E2E levanta el
 * AppModule completo y el catch-up de `price-ingest` disparaba ingesta real (worker.close()
 * esperándola → `afterAll` colgado + handles abiertos). Ver `src/config/test-env.ts`.
 */
describe('SchedulerService — deshabilitado bajo NODE_ENV=test', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.E2E_ENABLE_SCHEDULER;
  });
  afterEach(() => {
    process.env.E2E_ENABLE_SCHEDULER = 'true';
  });

  it('con REDIS_URL pero NODE_ENV=test: no crea conexión ni programa jobs', async () => {
    expect(process.env.NODE_ENV).toBe('test');
    const svc = build(new ConfigService({ REDIS_URL: 'redis://localhost:6379' }));
    await svc.onModuleInit();
    await svc.setupDone;

    expect(redisCtorMock).not.toHaveBeenCalled();
    expect(addMock).not.toHaveBeenCalled();
    expect(priceIngest.catchUpIfStale).not.toHaveBeenCalled();
    await expect(svc.onModuleDestroy()).resolves.toBeUndefined();
  });
});

/**
 * Shutdown ACOTADO (mismo arreglo): `worker.close()` sin force espera a que TERMINE el job en
 * vuelo; con un `price-ingest` largo el apagado se colgaba (30 s de timeout en el hook E2E y
 * "Jest did not exit"). Ahora cada etapa del destroy tiene plazo máximo y, vencido, se sigue.
 */
describe('SchedulerService — el shutdown nunca se cuelga', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    workerProcessor = undefined;
  });

  it('worker.close() que nunca resuelve NO cuelga onModuleDestroy', async () => {
    workerCloseMock.mockImplementationOnce(() => new Promise(() => undefined)); // jamás resuelve
    const svc = build(
      new ConfigService({ REDIS_URL: 'redis://localhost:6379', SCHEDULER_SHUTDOWN_TIMEOUT_MS: '50' }),
    );
    await svc.onModuleInit();
    await svc.setupDone;

    const started = Date.now();
    await expect(svc.onModuleDestroy()).resolves.toBeUndefined();
    expect(Date.now() - started).toBeLessThan(5000);
    // Pese al worker colgado, la cola y la conexión SÍ se cierran (no quedan handles vivos).
    expect(queueCloseMock).toHaveBeenCalled();
    expect(redisQuitMock).toHaveBeenCalled();
  });

  it('si el destroy llega durante el wiring, NO se crea el worker (handle huérfano)', async () => {
    // catch-up lento: el wiring sigue en background cuando entra el shutdown.
    const svc = build(new ConfigService({ REDIS_URL: 'redis://localhost:6379' }));
    const { Worker } = jest.requireMock('bullmq') as { Worker: jest.Mock };
    (Worker as jest.Mock).mockClear();
    addMock.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    await svc.onModuleInit();
    await svc.onModuleDestroy(); // entra ANTES de que el wiring termine
    await svc.setupDone;
    addMock.mockResolvedValue(undefined);

    expect(Worker).not.toHaveBeenCalled();
  });
});

describe('§PRECIOS-RETENCION — `price-reference-retention`', () => {
  it('se programa 10:20 UTC con 3 intentos y espera exponencial desde 60 s, sin corrida de arranque; el worker la enruta a `run()` sin límites', async () => {
    jest.clearAllMocks();
    const retention = { run: jest.fn().mockResolvedValue({ deleted: 0 }) };
    const svc = build(new ConfigService({ REDIS_URL: 'redis://localhost:6379' }));
    (svc as unknown as { priceReferenceRetention: unknown }).priceReferenceRetention = retention;
    await svc.onModuleInit();
    await svc.setupDone;
    const added = addMock.mock.calls.filter((c) => c[0] === 'price-reference-retention');
    expect(added).toHaveLength(1);
    expect(added[0][2]).toMatchObject({ repeat: { pattern: '20 10 * * *' }, jobId: 'price-reference-retention-daily', attempts: 3, backoff: { type: 'exponential', delay: 60_000 } });
    expect(added[0][2].repeat.tz).toBeUndefined();
    expect(retention.run).not.toHaveBeenCalled();
    await workerProcessor!({ name: 'price-reference-retention' });
    expect(retention.run).toHaveBeenCalledWith();
    await svc.onModuleDestroy();
  });
});

describe('CS-3 — el barrido de catálogo tiene su propia cola y su propio worker', () => {
  it('crea `tcg-catalog` + worker (concurrency 1), programa ahí catalog-metadata-sync y retira el repetible viejo de tcg-daily', async () => {
    const { Queue, Worker } = jest.requireMock('bullmq') as { Queue: jest.Mock; Worker: jest.Mock };
    Queue.mockClear();
    Worker.mockClear();
    const removeByKey = jest.fn().mockResolvedValue(true);
    const mainAdd = jest.fn().mockResolvedValue(undefined);
    const catAdd = jest.fn().mockResolvedValue(undefined);
    Queue.mockImplementationOnce(() => ({
      add: mainAdd, close: queueCloseMock, on: queueOnMock, removeRepeatable: jest.fn().mockResolvedValue(true),
      getRepeatableJobs: jest.fn().mockResolvedValue([{ name: 'catalog-metadata-sync', key: 'old-key' }, { name: 'fx-refresh', key: 'fx' }]),
      removeRepeatableByKey: removeByKey,
    }));
    Queue.mockImplementationOnce(() => ({ add: catAdd, close: queueCloseMock, on: queueOnMock }));
    const svc = build(new ConfigService({ REDIS_URL: 'redis://localhost:6379' }));
    await svc.onModuleInit();
    await svc.setupDone;
    expect(Queue.mock.calls.map((c) => c[0])).toEqual(['tcg-daily', 'tcg-catalog']);
    expect(Worker.mock.calls.map((c) => c[0])).toEqual(['tcg-daily', 'tcg-catalog']);
    expect(Worker.mock.calls[1][2]).toMatchObject({ concurrency: 1 });
    // el catálogo se programa en SU cola y NUNCA en la compartida
    expect(catAdd.mock.calls.map((c) => c[0])).toEqual(['catalog-metadata-sync']);
    expect(mainAdd.mock.calls.map((c) => c[0])).not.toContain('catalog-metadata-sync');
    expect(removeByKey).toHaveBeenCalledTimes(1);
    expect(removeByKey).toHaveBeenCalledWith('old-key'); // solo el del catálogo, no los demás
    await svc.onModuleDestroy();
  });
});
