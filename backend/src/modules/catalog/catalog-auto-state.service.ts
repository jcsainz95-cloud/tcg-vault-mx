import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/** Claves de `ConfigSetting` del catalogo automatico (estado persistido; sobrevive a un reinicio). Sin valor de negocio: solo bookkeeping. */
export const CATALOG_AUTO_KEYS = {
  lastSuccessAt: 'catalog.auto.lastSuccessAt',
  watchSince: 'catalog.auto.watchSince',
  staleAlert: 'catalog.auto.staleAlert',
  contentKeyBackfill: 'catalog.auto.contentKeyBackfill',
  tcgcsvFirstSeen: 'catalog.auto.tcgcsvFirstSeen',
  /** Compuerta Black Star (backtest ciego): `{open,n,k,expansions}`. Escribe SOLO `PromoCollectionLinkService.recompute`. */
  promoGate: 'catalog.auto.promoGate',
  /** Resumen del ÚLTIMO barrido terminado (éxito o no): lo lee la alerta de 48 h para decirle al dueño qué falló y de quién es la causa. */
  lastSweep: 'catalog.auto.lastSweep',
  /** §MOTOR-CARTAS B11: colecciones que no han entrado y a quién se le avisó (`tcgcsv-pending.ts`). */
  expansionsPending: 'catalog.auto.expansionsPending',
} as const;

/** Candado consultivo de las lecturas-escrituras de estado (`mutate`). */
export const CATALOG_AUTO_STATE_LOCK_KEY = 91_210_102;

/** Lectura/escritura minima del estado AUTO en `ConfigSetting` (tabla existente: sin migracion). */
@Injectable()
export class CatalogAutoStateService {
  constructor(private readonly prisma: PrismaService) {}

  async get<T>(key: string): Promise<T | null> {
    const row = await this.prisma.configSetting.findUnique({ where: { key } });
    return row ? (row.valueJson as unknown as T) : null;
  }

  async set(key: string, value: unknown): Promise<void> {
    const valueJson = value as never;
    await this.prisma.configSetting.upsert({
      where: { key },
      create: { key, valueJson, updatedBy: 'system:catalog-auto' },
      update: { valueJson, updatedBy: 'system:catalog-auto' },
    });
  }

  /**
   * Lectura-escritura de UNA clave bajo el candado del estado (transacción con `pg_advisory_xact_lock`): dos procesos no se pisan.
   * `change` modifica el valor en el sitio y devuelve si hay que guardarlo, más su resultado. Sin red dentro.
   */
  async mutate<T, R>(key: string, fallback: T, change: (value: T) => { dirty: boolean; result: R }): Promise<R> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CATALOG_AUTO_STATE_LOCK_KEY})`;
        const row = await tx.configSetting.findUnique({ where: { key } });
        const value = row ? (row.valueJson as unknown as T) : fallback;
        const { dirty, result } = change(value);
        if (dirty) {
          const valueJson = value as never;
          await tx.configSetting.upsert({ where: { key }, create: { key, valueJson, updatedBy: 'system:catalog-auto' }, update: { valueJson, updatedBy: 'system:catalog-auto' } });
        }
        return result;
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
  }

  async getLastSuccessAt(): Promise<string | null> {
    const v = await this.get<{ at?: string }>(CATALOG_AUTO_KEYS.lastSuccessAt);
    return typeof v?.at === 'string' ? v.at : null;
  }

  async setLastSuccessAt(iso: string): Promise<void> {
    await this.set(CATALOG_AUTO_KEYS.lastSuccessAt, { at: iso });
  }

  /**
   * Primera vez que NOSOTROS vimos cada grupo de TCGCSV (persistido). Devuelve el mapa `groupId -> ISO` ya con los ids nuevos
   * sellados con `now`. Idempotente: un id ya visto conserva su fecha.
   */
  async recordFirstSeen(groupIds: number[], now: Date): Promise<Record<string, string>> {
    const cur = (await this.get<Record<string, string>>(CATALOG_AUTO_KEYS.tcgcsvFirstSeen)) ?? {};
    let dirty = false;
    for (const id of groupIds) {
      if (cur[String(id)] === undefined) {
        cur[String(id)] = now.toISOString();
        dirty = true;
      }
    }
    if (dirty) await this.set(CATALOG_AUTO_KEYS.tcgcsvFirstSeen, cur);
    return cur;
  }
}
