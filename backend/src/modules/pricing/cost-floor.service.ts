/**
 * cost-floor.service.ts — §PISO-COSTO F1: contexto del freno (lo que `decide` y los lectores consultan), evaluación por SKU dentro de la
 * corrida de precios y purga de mínimos vencidos. Las operaciones del dueño (liberar, revocar, simular, listar) viven en
 * `cost-floor-admin.service.ts`.
 *
 * Concurrencia: cada transición toma `pg_advisory_xact_lock(hashtext('cost_floor:' || skuKey))` EXCLUSIVO y relee el estado bajo el candado;
 * la reserva del checkout toma el mismo candado COMPARTIDO (`lockCostFloorShared`). Dinero: enteros en centavos.
 */
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { COST_FLOOR_MODE_VALUES, CostFloorMode, SETTING_DEFAULTS, SettingKey, SettingKeyType } from '../settings/settings.constants';
import { skuCostStats, SkuCostStats } from '../inventory/cost-capture';
import {
  COST_FLOOR_OFF,
  CostFloorConfig,
  CostFloorContext,
  CostFloorSkuState,
  CostFloorSource,
  CostFloorStatusT,
  evaluateCostFloor,
  ExistingCostFloorRow,
  parseSkuKey,
  skuKeyOfItem,
  CostFloorHeldException,
} from './cost-floor';
import { SaleDecisionService } from './sale-decision.service';

/** Cuántos días sin existencias se conserva el mínimo de un SKU liberado (HECHOS 2026-11-28). */
export const COST_FLOOR_PURGE_DAYS = 90;

const CONFIG_KEYS: SettingKeyType[] = [
  SettingKey.COST_FLOOR_MODE,
  SettingKey.COST_FLOOR_MIN_COST_CENTS,
  SettingKey.COST_FLOOR_MARGIN_BPS,
  SettingKey.COST_FLOOR_SUGGEST_MARGIN_BPS,
  SettingKey.COST_FLOOR_INCLUDE_FIXED,
  SettingKey.IVA_PCT,
  SettingKey.STRIPE_FEE_PCT,
  SettingKey.STRIPE_FEE_FIXED_CENTS,
];

/** Espacio de los candados por SKU del freno (forma de dos enteros: `(espacio, hash(skuKey))`; censo `sdx-d2c.label-units.spec.ts`). */
export const COST_FLOOR_NAMESPACE = 91_190_301;

/** Candado COMPARTIDO por SKU dentro de `tx` (la reserva del checkout): una transición en curso la espera, y viceversa. */
export async function lockCostFloorShared(tx: Prisma.TransactionClient, skuKey: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(${COST_FLOOR_NAMESPACE}::int, hashtext(${skuKey}))`;
}
/** Candado EXCLUSIVO por SKU dentro de `tx` (transición, liberar, revocar). */
export async function lockCostFloorExclusive(tx: Prisma.TransactionClient, skuKey: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${COST_FLOOR_NAMESPACE}::int, hashtext(${skuKey}))`;
}

const PIECE_SELECT = {
  cardId: true,
  finish: true,
  language: true,
  cardProductId: true,
  ownerType: true,
  status: true,
  productType: true,
  acquisitionCostCents: true,
  acquisitionCostIvaCents: true,
  costExplicit: true,
} satisfies Prisma.InventoryItemSelect;

type Db = Prisma.TransactionClient | PrismaService;

@Injectable()
export class CostFloorService implements OnModuleInit, CostFloorSource {
  private readonly logger = new Logger(CostFloorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    // El cuerpo único de decisión consulta esta fuente en TODOS sus llamadores (catálogo, checkout, binder, wishlist, admin): una sola puerta.
    SaleDecisionService.costFloorSource = this;
  }

  /** Los diales del freno + los de `N(P)`, UNA lectura. Un valor inválido cae al default (falla cerrado a `shadow`). */
  async config(): Promise<CostFloorConfig> {
    const raw = await this.settings.getRawMany(CONFIG_KEYS);
    const num = (k: SettingKeyType): number => {
      const v = Number(raw.has(k) ? raw.get(k) : SETTING_DEFAULTS[k]);
      return Number.isFinite(v) ? v : Number(SETTING_DEFAULTS[k]);
    };
    const m = raw.has(SettingKey.COST_FLOOR_MODE) ? raw.get(SettingKey.COST_FLOOR_MODE) : SETTING_DEFAULTS[SettingKey.COST_FLOOR_MODE];
    const mode: CostFloorMode = (COST_FLOOR_MODE_VALUES as readonly unknown[]).includes(m) ? (m as CostFloorMode) : 'shadow';
    const inc = raw.has(SettingKey.COST_FLOOR_INCLUDE_FIXED) ? raw.get(SettingKey.COST_FLOOR_INCLUDE_FIXED) : SETTING_DEFAULTS[SettingKey.COST_FLOOR_INCLUDE_FIXED];
    return {
      mode,
      minCostCents: num(SettingKey.COST_FLOOR_MIN_COST_CENTS),
      marginBps: num(SettingKey.COST_FLOOR_MARGIN_BPS),
      suggestMarginBps: num(SettingKey.COST_FLOOR_SUGGEST_MARGIN_BPS),
      includeFixed: inc !== false,
      ivaRatePct: num(SettingKey.IVA_PCT),
      stripePct: num(SettingKey.STRIPE_FEE_PCT),
      stripeFixedCents: num(SettingKey.STRIPE_FEE_FIXED_CENTS),
    };
  }

  /** El modo, sin el resto de los diales. */
  async mode(): Promise<CostFloorMode> {
    return (await this.config()).mode;
  }

  /** El contexto de estos SKU: el modo y el estado de los que tienen fila (sin fila = normal). Una lectura de la tabla (PK). */
  async contextFor(skuKeys: readonly string[], db: Db = this.prisma): Promise<CostFloorContext> {
    const keys = [...new Set(skuKeys)];
    const [raw, rows] = await Promise.all([
      this.settings.getRawMany([SettingKey.COST_FLOOR_MODE]),
      keys.length > 0
        ? db.costFloorSku.findMany({ where: { skuKey: { in: keys } }, select: { skuKey: true, status: true, minPriceCents: true } })
        : Promise.resolve([]),
    ]);
    const m = raw.has(SettingKey.COST_FLOOR_MODE) ? raw.get(SettingKey.COST_FLOOR_MODE) : SETTING_DEFAULTS[SettingKey.COST_FLOOR_MODE];
    const mode: CostFloorMode = (COST_FLOOR_MODE_VALUES as readonly unknown[]).includes(m) ? (m as CostFloorMode) : 'shadow';
    if (rows.length === 0 && mode === 'off') return COST_FLOOR_OFF;
    return { mode, skus: new Map(rows.map((r): [string, CostFloorSkuState] => [r.skuKey, { status: r.status as CostFloorStatusT, minPriceCents: r.minPriceCents }])) };
  }

  /**
   * ⭐ §PISO-COSTO F1 (§5 «Reserva (carrera)», PC-6d) — con el freno en `on`, la reserva toma el candado COMPARTIDO del SKU y relee su estado
   * DENTRO de la transacción: si una transición a `blocked` ganó la carrera, la pieza (preciada antes, fuera de la tx) NO se reserva
   * (`409 ITEM_UNAVAILABLE`). Las piezas de precio del dueño (`listPriceCents`) están exentas, como en `applyCostFloor`. Con `off`/`shadow`
   * no toma ningún candado. El modo se lee por `tx` (no abre una 2.ª conexión: v1.68.1).
   */
  async assertReservable(tx: Prisma.TransactionClient, items: readonly { id: string }[]): Promise<void> {
    const raw = await this.settings.getRawMany([SettingKey.COST_FLOOR_MODE], tx);
    const m = raw.has(SettingKey.COST_FLOOR_MODE) ? raw.get(SettingKey.COST_FLOOR_MODE) : SETTING_DEFAULTS[SettingKey.COST_FLOOR_MODE];
    if (m !== 'on' || items.length === 0) return;
    const pieces = await tx.inventoryItem.findMany({
      where: { id: { in: items.map((i) => i.id) } },
      select: { id: true, folio: true, cardId: true, finish: true, language: true, cardProductId: true, ownerType: true, productType: true, listPriceCents: true },
    });
    const keyOfItem = new Map<string, string>();
    for (const p of pieces) {
      const k = skuKeyOfItem(p);
      if (k != null && !(p.listPriceCents != null && p.listPriceCents > 0)) keyOfItem.set(p.id, k);
    }
    const keys = [...new Set(keyOfItem.values())].sort();
    for (const k of keys) await lockCostFloorShared(tx, k);
    if (keys.length === 0) return;
    const blocked = new Set((await tx.costFloorSku.findMany({ where: { skuKey: { in: keys }, status: 'blocked' }, select: { skuKey: true } })).map((r) => r.skuKey));
    for (const [id, k] of keyOfItem) {
      if (!blocked.has(k)) continue;
      this.logger.warn(`reserva rechazada: pieza ${id} en SKU frenado (cost_floor_held, ${k})`);
      throw new CostFloorHeldException(k, pieces.find((p) => p.id === id)?.folio);
    }
  }

  /** Estadística de costo por SKU (existencias `in_stock|listed` de plataforma, raw), en una consulta. */
  async statsFor(skuKeys: readonly string[], db: Db = this.prisma): Promise<Map<string, SkuCostStats>> {
    const out = new Map<string, SkuCostStats>();
    const parsed = skuKeys.flatMap((k) => {
      const p = parseSkuKey(k);
      return p ? [{ k, p }] : [];
    });
    if (parsed.length === 0) return out;
    const rows = await db.inventoryItem.findMany({
      where: {
        ownerType: 'platform',
        productType: 'raw',
        status: { in: ['in_stock', 'listed'] },
        OR: parsed.map(({ p }) => ({ cardId: p.cardId, finish: p.finish as never, language: p.language as never, cardProductId: p.cardProductId })),
      },
      select: PIECE_SELECT,
    });
    const byKey = new Map<string, typeof rows>();
    for (const r of rows) {
      const k = `${r.cardId}|raw|${r.finish}|${r.language}|${r.cardProductId ?? ''}`;
      const arr = byKey.get(k);
      if (arr) arr.push(r);
      else byKey.set(k, [r]);
    }
    for (const { k } of parsed) out.set(k, skuCostStats(byKey.get(k) ?? []));
    return out;
  }

  /**
   * Evalúa y persiste el freno de estos SKU (`Pm` por SKU, o `null` sin mercado). Con `mode = off` no hace nada. Una transición real se
   * repite bajo el candado del SKU releyendo el estado (idempotente: dos corridas a la vez dejan el mismo resultado). Devuelve cuántos
   * SKU pasaron a `blocked` y cuántos se recuperaron.
   */
  async evaluateSkus(markets: ReadonlyMap<string, number | null>, cfg: CostFloorConfig, now: Date = new Date()): Promise<{ blocked: number; recovered: number }> {
    const res = { blocked: 0, recovered: 0 };
    if (cfg.mode === 'off' || markets.size === 0) return res;
    const keys = [...markets.keys()];
    const [stats, rows] = await Promise.all([this.statsFor(keys), this.prisma.costFloorSku.findMany({ where: { skuKey: { in: keys } } })]);
    const existingOf = new Map(rows.map((r) => [r.skuKey, r as unknown as ExistingCostFloorRow]));
    for (const key of keys) {
      const pre = evaluateCostFloor({ stats: stats.get(key)!, marketPriceCents: markets.get(key) ?? null, cfg, existing: existingOf.get(key) ?? null, now });
      if (pre.action === 'none') continue;
      await this.prisma.$transaction(async (tx) => {
        await lockCostFloorExclusive(tx, key);
        const [st, cur] = await Promise.all([this.statsFor([key], tx), tx.costFloorSku.findUnique({ where: { skuKey: key } })]);
        const r = evaluateCostFloor({ stats: st.get(key)!, marketPriceCents: markets.get(key) ?? null, cfg, existing: (cur as unknown as ExistingCostFloorRow) ?? null, now });
        if (r.action === 'upsert') {
          await tx.costFloorSku.upsert({ where: { skuKey: key }, create: { skuKey: key, ...r.row }, update: r.row });
          if (r.event === 'blocked') {
            res.blocked += 1;
            await this.audit.log(
              { action: 'cost_floor.blocked', entityType: 'CostFloorSku', entityId: key, after: { avgCostNetCents: r.row.avgCostNetCents, marketPriceCents: r.row.marketPriceCents, mode: cfg.mode } },
              tx,
            );
          }
        } else if (r.action === 'delete') {
          const del = await tx.costFloorSku.deleteMany({ where: { skuKey: key } });
          if (del.count > 0) {
            res.recovered += 1;
            await this.audit.log(
              { action: 'cost_floor.recovered', entityType: 'CostFloorSku', entityId: key, before: { status: cur?.status, avgCostNetCents: cur?.avgCostNetCents }, after: { avgCostNetCents: st.get(key)?.avgCostNetCents ?? null, mode: cfg.mode } },
              tx,
            );
          }
        }
      });
    }
    return res;
  }

  /** Purga diaria: SKU sin existencias hace más de 90 días ⇒ fila borrada (el mínimo se pierde; un reabasto posterior es un SKU nuevo). */
  async purgeExpired(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - COST_FLOOR_PURGE_DAYS * 86_400_000);
    const stale = await this.prisma.costFloorSku.findMany({ where: { lastStockAt: { lt: cutoff } }, select: { skuKey: true, status: true } });
    let n = 0;
    for (const s of stale) {
      await this.prisma.$transaction(async (tx) => {
        await lockCostFloorExclusive(tx, s.skuKey);
        const st = (await this.statsFor([s.skuKey], tx)).get(s.skuKey);
        if (st && st.avgCostNetCents != null) return; // volvió a tener existencias con costo: no se purga
        const del = await tx.costFloorSku.deleteMany({ where: { skuKey: s.skuKey, lastStockAt: { lt: cutoff } } });
        if (del.count > 0) {
          n += 1;
          await this.audit.log({ action: 'cost_floor.purged', entityType: 'CostFloorSku', entityId: s.skuKey, before: { status: s.status } }, tx);
        }
      });
    }
    if (n > 0) this.logger.log(`cost-floor purga: ${n} SKU sin existencias hace más de ${COST_FLOOR_PURGE_DAYS} días.`);
    return n;
  }
}
