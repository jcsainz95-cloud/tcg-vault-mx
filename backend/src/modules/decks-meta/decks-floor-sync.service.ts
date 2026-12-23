/**
 * decks-floor-sync.service.ts — §PISO-DECKS §2/§4: el job `decks-floor-sync`. Calcula qué cartas están «en decks», lo guarda en
 * `ConfigSetting.decks_floor_membership` y, si el conjunto cambió, recalcula SOLO las piezas de las cartas que entraron o salieron.
 * Disparos: arranque, cada hora (scheduler), refresco de decks aplicado y cambios de decks/dial en admin.
 */
import { Injectable, Logger, OnApplicationBootstrap, OnModuleInit } from '@nestjs/common';
import { MetaMatchStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { isSchedulerDisabled } from '../../config/test-env';
import { SettingsService } from '../settings/settings.service';
import { SettingKey } from '../settings/settings.constants';
import { ListingPriceService } from '../pricing/listing-price.service';
import { DecksFloorService } from '../pricing/decks-floor.service';
import { DECKS_FLOOR_FUSE_MS, DECKS_FLOOR_MEMBERSHIP_KEY, parseDecksFloorMembership } from '../pricing/decks-floor';
import { DecksMetaService } from './decks-meta.service';

/** Candado consultivo: un solo ejecutor entre instancias (quien espera recalcula con lo que ya está confirmado). */
export const DECKS_FLOOR_SYNC_LOCK_KEY = 91_190_303;
/** `lastGoodAt` se refresca como mucho cada hora: dos syncs seguidos sin cambios no escriben. */
export const DECKS_FLOOR_HEARTBEAT_MS = 3_600_000;

export interface DecksFloorSyncResult {
  status: 'unchanged' | 'written' | 'fused' | 'expired' | 'failed';
  changedCardIds: string[];
}

interface Computed {
  cardIds: string[];
  deckCount: number;
}

@Injectable()
export class DecksFloorSyncService implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger(DecksFloorSyncService.name);
  /** Las corridas de esta instancia se encadenan (una conexión con candado a la vez). */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaService,
    private readonly decks: DecksMetaService,
    private readonly floor: DecksFloorService,
    private readonly listingPrices: ListingPriceService,
    private readonly settings: SettingsService,
  ) {}

  onModuleInit(): void {
    this.settings.onKeysWritten((keys) => {
      if (keys.includes(SettingKey.DECKS_NAME_EQUIV_ENABLED)) void this.sync();
    });
  }

  onApplicationBootstrap(): void {
    if (isSchedulerDisabled()) return;
    void this.sync();
  }

  /** Nunca lanza: un fallo se loguea y lo reintenta el siguiente tic. */
  sync(now: Date = new Date()): Promise<DecksFloorSyncResult> {
    const p = this.chain.then(() => this.syncOnce(now));
    this.chain = p.catch(() => undefined);
    return p;
  }

  private async syncOnce(now: Date): Promise<DecksFloorSyncResult> {
    try {
      let out: DecksFloorSyncResult;
      try {
        out = await this.locked((tx) => this.compute(tx).then((c) => this.apply(tx, c, now)));
      } catch (e) {
        // §4 (c): el cálculo falló. La pertenencia guardada rige hasta el fusible; aquí solo se mira si venció.
        this.logger.error(`decks-floor-sync: el cálculo falló: ${(e as Error).message}`);
        const expired = await this.locked((tx) => this.apply(tx, null, now));
        out = expired.status === 'expired' ? expired : { status: 'failed', changedCardIds: [] };
      }
      if (out.status !== 'unchanged' && out.status !== 'fused' && out.status !== 'failed') this.floor.invalidate();
      if (out.changedCardIds.length > 0) await this.reprice(out.changedCardIds);
      return out;
    } catch (e) {
      this.logger.error(`decks-floor-sync: falló y se reintenta en el siguiente tic: ${(e as Error).message}`);
      return { status: 'failed', changedCardIds: [] };
    }
  }

  private locked<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${DECKS_FLOOR_SYNC_LOCK_KEY})`;
        return fn(tx);
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
  }

  /** §2: las cartas en decks. Entrenadores y energías especiales, además sus equivalentes (la MISMA función que la página de deck). */
  private async compute(tx: Prisma.TransactionClient): Promise<Computed> {
    const decks = await tx.metaDeck.findMany({
      where: { published: true, pausedByOperator: false, currentListId: { not: null } },
      select: {
        currentList: {
          select: { cards: { where: { matchStatus: MetaMatchStatus.matched }, select: { matchedCard: { include: { set: true } } } } },
        },
      },
    });
    type Matched = NonNullable<NonNullable<(typeof decks)[number]['currentList']>['cards'][number]['matchedCard']>;
    const cards = new Map<string, Matched>();
    for (const d of decks) {
      for (const line of d.currentList?.cards ?? []) {
        const c = line.matchedCard;
        if (!c) continue;
        // Energía sin subtipo `Special` (incluye las básicas): fuera, aunque case.
        if (c.supertype === 'Energy' && !(Array.isArray(c.subtypes) && c.subtypes.includes('Special'))) continue;
        cards.set(c.id, c);
      }
    }
    const ids = new Set(cards.keys());
    for (const eq of (await this.decks.equivalentsOf([...cards.values()], tx)).values()) for (const c of eq) ids.add(c.id);
    return { cardIds: [...ids].sort(), deckCount: decks.length };
  }

  /** Escribe (o no) la pertenencia. `computed` `null` o vacío ⇒ fusible de 28 días desde `lastGoodAt`. */
  private async apply(tx: Prisma.TransactionClient, computed: Computed | null, now: Date): Promise<DecksFloorSyncResult> {
    const key = DECKS_FLOOR_MEMBERSHIP_KEY;
    const row = await tx.configSetting.findUnique({ where: { key } });
    const stored = row ? parseDecksFloorMembership(row.valueJson) : null;
    const write = async (value: { cardIds: string[]; deckCount: number; lastGoodAt: string }) => {
      const valueJson = value as unknown as Prisma.InputJsonValue;
      await tx.configSetting.upsert({ where: { key }, create: { key, valueJson }, update: { valueJson } });
    };

    if (!computed || computed.deckCount === 0 || computed.cardIds.length === 0) {
      if (!stored || stored.cardIds.length === 0) return { status: 'unchanged', changedCardIds: [] };
      if (now.getTime() - Date.parse(stored.lastGoodAt) <= DECKS_FLOOR_FUSE_MS) {
        this.logger.warn(`decks-floor-sync: cálculo vacío o fallido; se conserva la pertenencia del ${stored.lastGoodAt}`);
        return { status: 'fused', changedCardIds: [] };
      }
      await write({ cardIds: [], deckCount: 0, lastGoodAt: stored.lastGoodAt });
      this.logger.error(`decks-floor-sync: sin pertenencia buena desde ${stored.lastGoodAt} (más de 28 días); se VACÍA: el piso de decks deja de aplicar`);
      return { status: 'expired', changedCardIds: stored.cardIds };
    }

    const before = new Set(stored?.cardIds ?? []);
    const after = new Set(computed.cardIds);
    const changedCardIds = [...computed.cardIds.filter((c) => !before.has(c)), ...[...before].filter((c) => !after.has(c))];
    const fresh = stored != null && now.getTime() - Date.parse(stored.lastGoodAt) < DECKS_FLOOR_HEARTBEAT_MS;
    if (fresh && changedCardIds.length === 0 && stored.deckCount === computed.deckCount) return { status: 'unchanged', changedCardIds };
    await write({ cardIds: computed.cardIds, deckCount: computed.deckCount, lastGoodAt: now.toISOString() });
    return { status: 'written', changedCardIds };
  }

  /** Tras el commit: `dial_change` SOLO de las piezas de las cartas que entraron o salieron. */
  private async reprice(cardIds: string[]): Promise<void> {
    const items = await this.prisma.inventoryItem.findMany({
      where: { ownerType: 'platform', productType: 'raw', cardId: { in: cardIds } },
      select: { id: true },
    });
    void this.listingPrices.enqueue('dial_change', items.map((i) => i.id));
  }
}
