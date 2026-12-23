/**
 * decks-floor.service.ts — §PISO-DECKS §4/§5: la lectura (con caché ≤ 60 s) del dial y de la pertenencia que consulta el cuerpo de venta,
 * y las dos puertas del dueño (`GET`/`PUT /admin/pricing/decks-floor`). El cálculo de la pertenencia vive en
 * `decks-meta/decks-floor-sync.service.ts` (usa la misma equivalencia que la página de deck).
 */
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { saleDisplayCentsOf } from '../../common/money';
import { roundUp } from '../../common/pricing-curve';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { SettingKey } from '../settings/settings.constants';
import {
  DECKS_FLOOR_DEFAULT_CENTS,
  DECKS_FLOOR_MEMBERSHIP_KEY,
  DECKS_FLOOR_SYNC_LOCK_KEY,
  DecksFloorContext,
  DecksFloorMembership,
  DecksFloorSource,
  isValidDecksFloorCents,
  parseDecksFloorMembership,
} from './decks-floor';
import { PricingService } from './pricing.service';
import { SaleDecisionService } from './sale-decision.service';

export const DECKS_FLOOR_CACHE_MS = 60_000;
/** Candado consultivo del `PUT` del dial (leer → comparar → escribir → auditar, de uno en uno). */
const DECKS_FLOOR_DIAL_LOCK_KEY = 91_190_302;

export interface DecksFloorView {
  floorCents: number;
  generalFloorShownCents: number;
  cardCount: number;
  deckCount: number;
  lastGoodAt: string | null;
}

@Injectable()
export class DecksFloorService implements OnModuleInit, DecksFloorSource {
  private readonly logger = new Logger(DecksFloorService.name);
  private cache: { at: number; ctx: DecksFloorContext } | null = null;
  private generation = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly pricing: PricingService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    // Estática como la del freno de costo: catálogo, checkout, inventario y sellado construyen su propio cuerpo de venta.
    SaleDecisionService.decksFloorSource = this;
  }

  /** Olvida la frescura (el último valor queda como respaldo si la siguiente lectura falla). */
  invalidate(): void {
    this.generation += 1;
    if (this.cache) this.cache = { at: 0, ctx: this.cache.ctx };
  }

  /** Dial + pertenencia, con caché ≤ 60 s. Lectura fallida ⇒ último valor en memoria; sin él, el error se propaga. */
  async context(now: number = Date.now()): Promise<DecksFloorContext> {
    if (this.cache && now - this.cache.at < DECKS_FLOOR_CACHE_MS) return this.cache.ctx;
    const generation = this.generation;
    try {
      const rows = await this.prisma.configSetting.findMany({
        where: { key: { in: [SettingKey.DECKS_FLOOR_CENTS, DECKS_FLOOR_MEMBERSHIP_KEY] } },
        select: { key: true, valueJson: true },
      });
      const byKey = new Map(rows.map((r) => [r.key, r.valueJson as unknown]));
      const ctx: DecksFloorContext = {
        floorCents: this.floorOf(byKey.has(SettingKey.DECKS_FLOOR_CENTS), byKey.get(SettingKey.DECKS_FLOOR_CENTS)),
        cardIds: new Set(this.membershipOf(byKey.get(DECKS_FLOOR_MEMBERSHIP_KEY))?.cardIds ?? []),
      };
      // Una invalidación mientras leíamos ⇒ lo leído puede ser anterior a la escritura: sirve a esta petición, no se guarda como fresco.
      if (generation === this.generation) this.cache = { at: now, ctx };
      return ctx;
    } catch (e) {
      if (!this.cache) throw e;
      this.logger.error(`decks-floor: lectura fallida, rige el último valor en memoria: ${(e as Error).message}`);
      return this.cache.ctx;
    }
  }

  private floorOf(present: boolean, raw: unknown): number {
    if (!present) return DECKS_FLOOR_DEFAULT_CENTS;
    if (isValidDecksFloorCents(raw)) return raw;
    this.logger.warn(`decks-floor: valor guardado inválido en ${SettingKey.DECKS_FLOOR_CENTS}; rige ${DECKS_FLOOR_DEFAULT_CENTS}`);
    return DECKS_FLOOR_DEFAULT_CENTS;
  }

  private membershipOf(raw: unknown): DecksFloorMembership | null {
    if (raw === undefined) return null;
    const m = parseDecksFloorMembership(raw);
    if (!m) this.logger.error(`decks-floor: ${DECKS_FLOOR_MEMBERSHIP_KEY} guardada con forma inválida; el próximo sync la reescribe`);
    return m;
  }

  async view(): Promise<DecksFloorView> {
    const [rows, curve, dials] = await Promise.all([
      this.prisma.configSetting.findMany({ where: { key: { in: [SettingKey.DECKS_FLOOR_CENTS, DECKS_FLOOR_MEMBERSHIP_KEY] } } }),
      this.pricing.loadPricingCurve(),
      this.settings.getIvaDials(),
    ]);
    const byKey = new Map(rows.map((r) => [r.key, r.valueJson as unknown]));
    const membership = this.membershipOf(byKey.get(DECKS_FLOOR_MEMBERSHIP_KEY));
    return {
      floorCents: this.floorOf(byKey.has(SettingKey.DECKS_FLOOR_CENTS), byKey.get(SettingKey.DECKS_FLOOR_CENTS)),
      // `P` del piso general guardado: la escalera y luego el MISMO camino a `P` que la venta.
      generalFloorShownCents: saleDisplayCentsOf({ listPriceCents: roundUp(curve.sale.floorCents, curve.sale.rounding), fixedDisplayCents: null }, dials),
      cardCount: membership?.cardIds.length ?? 0,
      deckCount: membership?.deckCount ?? 0,
      lastGoodAt: membership?.lastGoodAt ?? null,
    };
  }

  async setFloor(floorCents: unknown, actor: { id: string; role: Role }): Promise<DecksFloorView> {
    if (!isValidDecksFloorCents(floorCents)) {
      throw BusinessException.validation('VALIDATION_ERROR', 'floorCents must be 0 or a multiple of 100 between 100 and 20000 (cents)', { field: 'floorCents' });
    }
    const key = SettingKey.DECKS_FLOOR_CENTS;
    const changed = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${DECKS_FLOOR_DIAL_LOCK_KEY})`;
      const row = await tx.configSetting.findUnique({ where: { key } });
      const stored = row ? (row.valueJson as unknown) : DECKS_FLOOR_DEFAULT_CENTS;
      if (stored === floorCents) return false;
      const valueJson = floorCents as unknown as Prisma.InputJsonValue;
      await tx.configSetting.upsert({ where: { key }, create: { key, valueJson, updatedBy: actor.id }, update: { valueJson, updatedBy: actor.id } });
      // §4 «Desplome»: guardar `0` acepta lo retenido. En la MISMA transacción: reponer el piso antes de que corra el sync no lo pierde.
      // Solo marca el ancla (`ref: null`); lo guardado lo sigue escribiendo el sync, que este método dispara al avisar.
      if (floorCents === 0) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${DECKS_FLOOR_SYNC_LOCK_KEY})`;
        const where = { key: DECKS_FLOOR_MEMBERSHIP_KEY };
        const current = await tx.configSetting.findUnique({ where });
        const m = current ? parseDecksFloorMembership(current.valueJson) : null;
        if (m) await tx.configSetting.update({ where, data: { valueJson: { ...m, ref: null } as unknown as Prisma.InputJsonValue } });
      }
      await this.audit.log(
        {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'pricing.decks_floor.update',
          entityType: 'ConfigSetting',
          entityId: key,
          before: { floorCents: isValidDecksFloorCents(stored) ? stored : DECKS_FLOOR_DEFAULT_CENTS },
          after: { floorCents },
        },
        tx,
      );
      return true;
    }, { timeout: 60_000, maxWait: 10_000 }); // con `0` espera al sync que esté escribiendo
    if (changed) {
      this.invalidate();
      this.settings.notifyKeysWritten([key]);
    }
    return this.view();
  }
}
