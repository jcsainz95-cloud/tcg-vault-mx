import { Logger, Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import IORedis from 'ioredis';
import { resolveRedisFamily } from '../../../jobs/redis-connection.util';
import { MemoryShipQuoteCache, RedisShipQuoteCache, ShipQuoteCache } from '../../shipping-quote/ship-quote-cache';

/** Caché de cadenas (Redis, o memoria sin `REDIS_URL`) del sondeo de capacidad SPEI (10 min) y del último resultado. */
export const SPEI_CACHE = Symbol('SPEI_CACHE');
export type SpeiCache = ShipQuoteCache;

export const speiCacheProvider: Provider = {
  provide: SPEI_CACHE,
  inject: [ConfigService],
  useFactory: (config: ConfigService): SpeiCache => {
    const url = config.get<string>('REDIS_URL');
    if (!url) {
      new Logger('SpeiCache').warn('REDIS_URL ausente → caché de SPEI en MEMORIA (solo dev/CI).');
      return new MemoryShipQuoteCache();
    }
    const family = resolveRedisFamily(url, config.get<string>('REDIS_FAMILY'));
    const client = new IORedis(url, { commandTimeout: 250, maxRetriesPerRequest: 1, enableOfflineQueue: false, ...(family !== undefined ? { family } : {}) });
    client.on('error', () => undefined);
    return new RedisShipQuoteCache(client);
  },
};
