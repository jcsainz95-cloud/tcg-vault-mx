/**
 * decks-floor-sync.service.ts — §PISO-DECKS §2/§4: el job `decks-floor-sync`. Calcula qué cartas están «en decks», lo guarda en
 * `ConfigSetting.decks_floor_membership` y, si el conjunto cambió, recalcula SOLO las piezas de las cartas que entraron o salieron.
 * Disparos: arranque, cada hora (scheduler), refresco de decks aplicado y cambios de decks/dial en admin.
 * §4 «Desplome»: si el cálculo pierde más del 30 % del ancla se retiene (regla pura en `pricing/decks-floor.ts`) y se avisa al dueño.
 */
import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleInit } from '@nestjs/common';
import { MetaMatchStatus, Prisma } from '@prisma/client';
import { isDeepStrictEqual } from 'util';
import { PrismaService } from '../../prisma/prisma.service';
import { isSchedulerDisabled } from '../../config/test-env';
import { SettingsService } from '../settings/settings.service';
import { SettingKey } from '../settings/settings.constants';
import { ListingPriceService } from '../pricing/listing-price.service';
import { DecksFloorService } from '../pricing/decks-floor.service';
import {
  decideDecksFloorMembership,
  DECKS_FLOOR_DEFAULT_CENTS,
  DECKS_FLOOR_FUSE_MS,
  DECKS_FLOOR_MEMBERSHIP_KEY,
  DECKS_FLOOR_SYNC_LOCK_KEY,
  DecksFloorMembership,
  isValidDecksFloorCents,
  parseDecksFloorMembership,
} from '../pricing/decks-floor';
import { MAIL_PORT, MailPort } from '../mail/mail.port';
import { ownerRecipients } from '../spend-alerts/spend-mail.service';
import { DECKS_FLOOR_MAIL_SAMPLE, decksFloorMail } from './decks-floor-mail';
import { DecksMetaService } from './decks-meta.service';

export { DECKS_FLOOR_SYNC_LOCK_KEY };
/** Candado del correo: dos instancias no envían a la vez el mismo aviso (quien no lo gana lo deja al que lo tiene). */
const DECKS_FLOOR_MAIL_LOCK_KEY = 91_190_304;
/** Con la retención abierta, el aviso se repite cada 7 días. */
export const DECKS_FLOOR_REMINDER_MS = 7 * 24 * 3_600_000;
/** §4 «Desplome», tope (PD-S6): como mucho un correo de retención o recordatorio cada 24 h. El de «aplicado» no cuenta. */
export const DECKS_FLOOR_HELD_MAIL_MIN_GAP_MS = 24 * 3_600_000;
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
  /** Los avisos van en SU cadena: un correo lento no retrasa la respuesta de quien pausó o editó un deck. */
  private mailChain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaService,
    private readonly decks: DecksMetaService,
    private readonly floor: DecksFloorService,
    private readonly listingPrices: ListingPriceService,
    private readonly settings: SettingsService,
    @Inject(MAIL_PORT) private readonly mail: MailPort,
  ) {}

  onModuleInit(): void {
    this.settings.onKeysWritten((keys) => {
      // §4 «Desplome»: cambiar el dial de nombre acepta lo retenido; el dial del piso solo dispara (su `0` marca al guardarse).
      if (keys.includes(SettingKey.DECKS_NAME_EQUIV_ENABLED)) void this.sync(new Date(), { accept: true });
      else if (keys.includes(SettingKey.DECKS_FLOOR_CENTS)) void this.sync();
    });
  }

  onApplicationBootstrap(): void {
    if (isSchedulerDisabled()) return;
    void this.sync();
  }

  /** Nunca lanza: un fallo se loguea y lo reintenta el siguiente tic. */
  sync(now: Date = new Date(), opts: { accept?: boolean } = {}): Promise<DecksFloorSyncResult> {
    const p = this.chain.then(() => this.syncOnce(now, opts.accept === true));
    this.chain = p.catch(() => undefined);
    return p;
  }

  /** Espera a que terminen los avisos ya encolados (lo usan las pruebas). */
  mailsSettled(): Promise<unknown> {
    return this.mailChain;
  }

  private async syncOnce(now: Date, accept: boolean): Promise<DecksFloorSyncResult> {
    try {
      let out: DecksFloorSyncResult;
      let computed: Computed | null = null;
      try {
        // La aceptación se guarda APARTE y antes: si el cálculo falla, queda pendiente para el siguiente tic.
        if (accept) await this.locked((tx) => this.markAccepted(tx));
        out = await this.locked(async (tx) => {
          computed = await this.compute(tx);
          return this.apply(tx, computed, now);
        });
      } catch (e) {
        // §4 (c): el cálculo falló. La pertenencia guardada rige hasta el fusible; aquí solo se mira si venció.
        this.logger.error(`decks-floor-sync: el cálculo falló: ${(e as Error).message}`);
        const expired = await this.locked((tx) => this.apply(tx, null, now));
        out = expired.status === 'expired' ? expired : { status: 'failed', changedCardIds: [] };
      }
      if (out.status !== 'unchanged' && out.status !== 'fused' && out.status !== 'failed') this.floor.invalidate();
      if (out.changedCardIds.length > 0) await this.reprice(out.changedCardIds);
      // Después del commit y sin esperarlo. Si falla, nada se marca y sale en el siguiente tic.
      const seen: Computed | null = computed;
      if (seen) this.mailChain = this.mailChain.then(() => this.notifyOwner(seen, now));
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

  private async readMembership(tx: Prisma.TransactionClient): Promise<DecksFloorMembership | null> {
    const row = await tx.configSetting.findUnique({ where: { key: DECKS_FLOOR_MEMBERSHIP_KEY } });
    return row ? parseDecksFloorMembership(row.valueJson) : null;
  }

  private async writeMembership(tx: Prisma.TransactionClient, value: DecksFloorMembership): Promise<void> {
    const key = DECKS_FLOOR_MEMBERSHIP_KEY;
    const valueJson = value as unknown as Prisma.InputJsonValue;
    await tx.configSetting.upsert({ where: { key }, create: { key, valueJson }, update: { valueJson } });
  }

  /** §4 «Desplome»: el dueño aceptó ⇒ `ref: null` (el siguiente cálculo bueno entra tal cual). */
  private async markAccepted(tx: Prisma.TransactionClient): Promise<void> {
    const stored = await this.readMembership(tx);
    if (stored) await this.writeMembership(tx, { ...stored, ref: null });
  }

  private async floorCents(tx: Prisma.TransactionClient): Promise<number> {
    const row = await tx.configSetting.findUnique({ where: { key: SettingKey.DECKS_FLOOR_CENTS } });
    return row && isValidDecksFloorCents(row.valueJson) ? row.valueJson : DECKS_FLOOR_DEFAULT_CENTS;
  }

  /** Escribe (o no) la pertenencia. `computed` `null` (el cálculo falló) ⇒ fusible de 28 días desde `lastGoodAt`. */
  private async apply(tx: Prisma.TransactionClient, computed: Computed | null, now: Date): Promise<DecksFloorSyncResult> {
    const stored = await this.readMembership(tx);

    if (!computed) {
      if (!stored || stored.cardIds.length === 0) return { status: 'unchanged', changedCardIds: [] };
      // ⛔ Una pertenencia retenida no caduca.
      if (stored.hold || now.getTime() - Date.parse(stored.lastGoodAt) <= DECKS_FLOOR_FUSE_MS) {
        this.logger.warn(`decks-floor-sync: cálculo fallido; se conserva la pertenencia del ${stored.lastGoodAt}`);
        return { status: 'fused', changedCardIds: [] };
      }
      const { notice, lastHeldMailAt } = stored;
      await this.writeMembership(tx, {
        cardIds: [],
        deckCount: 0,
        lastGoodAt: stored.lastGoodAt,
        ...(notice ? { notice } : {}),
        ...(lastHeldMailAt ? { lastHeldMailAt } : {}),
      });
      this.logger.error(`decks-floor-sync: sin pertenencia buena desde ${stored.lastGoodAt} (más de 28 días); se VACÍA: el piso de decks deja de aplicar`);
      return { status: 'expired', changedCardIds: stored.cardIds };
    }

    const next = decideDecksFloorMembership(stored, computed, now, (await this.floorCents(tx)) === 0);
    if (!next) return { status: 'unchanged', changedCardIds: [] };
    const before = new Set(stored?.cardIds ?? []);
    const after = new Set(next.cardIds);
    const changedCardIds = [...next.cardIds.filter((c) => !before.has(c)), ...[...before].filter((c) => !after.has(c))];
    const fresh = stored != null && now.getTime() - Date.parse(stored.lastGoodAt) < DECKS_FLOOR_HEARTBEAT_MS;
    if (fresh && changedCardIds.length === 0 && isDeepStrictEqual({ ...stored, lastGoodAt: next.lastGoodAt }, next)) {
      return { status: 'unchanged', changedCardIds };
    }
    if (next.hold && !stored?.hold) {
      this.logger.warn(`decks-floor-sync: la pertenencia se desploma (${computed.cardIds.length} calculadas); se RETIENEN ${next.cardIds.length}`);
    }
    await this.writeMembership(tx, next);
    return { status: 'written', changedCardIds };
  }

  /**
   * §4 «Desplome»: correo al dueño al retener, cada 7 días y al aplicarse (patrón de `CatalogStaleAlertService`: se marca solo si
   * salió). Los de retención y recordatorio, además, como mucho uno cada 24 h. Nunca lanza.
   */
  private async notifyOwner(computed: Computed, now: Date): Promise<void> {
    try {
      await this.prisma.$transaction(
        async (tx) => {
          const [{ ok }] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(${DECKS_FLOOR_MAIL_LOCK_KEY}) AS ok`;
          if (!ok) return;
          const m = await this.readMembership(tx);
          if (!m) return;
          const { hold, notice, lastHeldMailAt } = m;
          const capped = lastHeldMailAt !== undefined && now.getTime() - Date.parse(lastHeldMailAt) < DECKS_FLOOR_HELD_MAIL_MIN_GAP_MS;
          const due = !capped && hold && (hold.mailedAt === null || now.getTime() - Date.parse(hold.mailedAt) >= DECKS_FLOOR_REMINDER_MS);
          if (!notice && !due) return;
          const inComputed = new Set(computed.cardIds);
          const ids = notice ? notice.removedIds : m.cardIds.filter((c) => !inComputed.has(c));
          if (ids.length === 0) return;
          const owners = await ownerRecipients(tx);
          if (owners.length === 0) {
            this.logger.warn('decks-floor-sync: hay un aviso del piso de decks y no hay dueño con correo; se reintenta.');
            return;
          }
          const sample = await tx.card.findMany({
            where: { id: { in: ids } },
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
            take: DECKS_FLOOR_MAIL_SAMPLE,
            select: { name: true, number: true, set: { select: { name: true } } },
          });
          const message = decksFloorMail({
            floorCents: await this.floorCents(tx),
            count: ids.length,
            sample: sample.map((c) => `${c.name} (${c.set.name}, ${c.number})`),
            ...(notice ? { kind: 'applied' as const, at: notice.at, byOwner: notice.byOwner } : { kind: 'held' as const, since: hold!.since, readySince: hold!.readySince }),
          });
          for (const o of owners) await this.mail.send({ to: o.email, ...message });

          // Marca bajo el candado de la pertenencia y sobre la fila VIGENTE (pudo cambiar mientras salía el correo).
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${DECKS_FLOOR_SYNC_LOCK_KEY})`;
          const current = await this.readMembership(tx);
          if (!current) return;
          if (notice && current.notice?.at === notice.at) {
            const { notice: _sent, ...rest } = current;
            await this.writeMembership(tx, rest);
          } else if (!notice) {
            // La marca del tope se escribe AUNQUE la retención ya se haya cerrado; la de ESTA retención, solo si sigue abierta.
            const sentAt = now.toISOString();
            const same = current.hold?.since === hold!.since;
            await this.writeMembership(tx, { ...current, lastHeldMailAt: sentAt, ...(same ? { hold: { ...current.hold!, mailedAt: sentAt } } : {}) });
          }
        },
        { timeout: 60_000, maxWait: 10_000 },
      );
    } catch (e) {
      this.logger.warn(`decks-floor-sync: no se pudo enviar el aviso al dueño (${(e as Error).message}); sale en el siguiente tic.`);
    }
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
