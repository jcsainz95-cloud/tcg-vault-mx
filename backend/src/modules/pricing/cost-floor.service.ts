/**
 * cost-floor.service.ts — §PISO-COSTO F1: contexto del freno (lo que `decide` y los lectores consultan), evaluación por SKU dentro de la
 * corrida de precios y purga de mínimos vencidos. Las operaciones del dueño (liberar, revocar, simular, listar) viven en
 * `cost-floor-admin.service.ts`.
 *
 * Concurrencia: cada transición toma `pg_advisory_xact_lock(hashtext('cost_floor:' || skuKey))` EXCLUSIVO y relee el estado bajo el candado;
 * la reserva del checkout toma el mismo candado COMPARTIDO (`lockCostFloorShared`). Dinero: enteros en centavos.
 */
import { HttpStatus, Injectable, Logger, OnModuleInit } from '@nestjs/common';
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
  ownerPieceVerdict,
  pieceMinOf,
} from './cost-floor';
import { SaleDecisionService } from './sale-decision.service';
import { errorTag } from './error-tag';
import type { VersionPiece } from './sale-decision.service';
import { hasFixedSalePrice, isRetiredRow } from './retired-row';
import { manualSaleOf, ownPieceDisplayCents } from '../../common/money';
import { BusinessException } from '../../common/business.exception';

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

const COST_CHUNK = 400;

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
    private readonly decider: SaleDecisionService,
  ) {}

  onModuleInit(): void {
    // El cuerpo único de decisión consulta esta fuente en TODOS sus llamadores (catálogo, checkout, binder, wishlist, admin): una sola puerta.
    SaleDecisionService.costFloorSource = this;
  }

  /** Los diales del freno + los de `N(P)`, UNA lectura. Un valor inválido cae al default (falla cerrado a `shadow`). */
  async config(db: Pick<Prisma.TransactionClient, 'configSetting'> = this.prisma): Promise<CostFloorConfig> {
    const raw = await this.settings.getRawMany(CONFIG_KEYS, db);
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

  /**
   * El contexto de estos SKU/piezas: el modo y el estado de los SKU con fila (sin fila = normal). Con `on` además: `C` de cada SKU con existencias
   * (en lote, UNA consulta por trozo) y las piezas con precio del dueño LIBERADAS (precio del dueño: `N(Po) < C` ⇒ `held`).
   */
  async contextFor(skuKeys: readonly string[], pieceIds: readonly string[] = [], db: Db = this.prisma): Promise<CostFloorContext> {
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
    const skus = new Map(rows.map((r): [string, CostFloorSkuState] => [r.skuKey, { status: r.status as CostFloorStatusT, minPriceCents: r.minPriceCents }]));
    if (mode !== 'on' || keys.length === 0) return { mode, skus, costs: new Map(), cfg: null, pieces: new Map() };
    const costs = new Map<string, number>();
    for (let i = 0; i < keys.length; i += COST_CHUNK) {
      for (const [k, st] of await this.statsFor(keys.slice(i, i + COST_CHUNK), db)) if (st.avgCostNetCents != null) costs.set(k, st.avgCostNetCents);
    }
    const ids = [...new Set(pieceIds)];
    const rel = ids.length > 0 ? await db.costFloorPiece.findMany({ where: { pieceId: { in: ids }, status: 'released' }, select: { pieceId: true, releasedPriceCents: true, ownPriceCents: true } }) : [];
    return { mode, skus, costs, cfg: await this.config(), pieces: new Map(rel.map((r): [string, { releasedPriceCents: number | null; ownPriceCents: number }] => [r.pieceId, { releasedPriceCents: r.releasedPriceCents, ownPriceCents: r.ownPriceCents }])) };
  }

  /**
   * ⭐ §PISO-COSTO F1 (§5 «Reserva (carrera)», PC-6d, PC-34 SC-1, PC-35 SC-2) — con el freno en `on`, la reserva toma el candado COMPARTIDO del SKU y
   * RECALCULA `decide` DENTRO de la transacción (estado releído bajo el candado):
   *  - SKU `blocked` / pieza con precio del dueño bajo costo ⇒ no se reserva (`409 ITEM_UNAVAILABLE`).
   *  - SC-1: el precio COTIZADO (`quoted`, el de la línea que se va a congelar) `<` el mínimo vigente (SKU `released` o pieza liberada; p. ej. el dueño lo
   *    subió entre cotizar y reservar) ⇒ 0 filas: el cliente recotiza (la línea sale en `unavailableItems`). Cotizado ≥ mínimo ⇒ se congela el cotizado
   *    (si el mercado bajó, no se re-precia: lo cotizado ya cumple el mínimo).
   *  - SC-2: un SKU SIN fila con `C ≥ umbral` se evalúa EN LÍNEA con `evaluateCostFloor` (la misma transición) sobre el precio cotizado como `Pm`: si la
   *    transición lo bloquearía (el costo subió y el worker aún no corre), no se reserva. La fila la escribe el worker (aviso durable, `drainQueued`).
   *  - §EVIDENCIA-L3 R9: una fila RETIRADA cuenta como sin fila y sin caché de pieza ⇒ rigen las guardas del SKU.
   * Con `off`/`shadow` no toma ningún candado. Todo se lee por `tx` (no abre una 2.ª conexión: v1.68.1, B3).
   */
  async assertReservable(tx: Prisma.TransactionClient, items: readonly { id: string }[], quoted?: ReadonlyMap<string, number>): Promise<void> {
    const raw = await this.settings.getRawMany([SettingKey.COST_FLOOR_MODE], tx);
    const m = raw.has(SettingKey.COST_FLOOR_MODE) ? raw.get(SettingKey.COST_FLOOR_MODE) : SETTING_DEFAULTS[SettingKey.COST_FLOOR_MODE];
    if (m !== 'on' || items.length === 0) return;
    const pieces = await tx.inventoryItem.findMany({
      where: { id: { in: items.map((i) => i.id) } },
      select: { id: true, folio: true, cardId: true, finish: true, language: true, cardProductId: true, ownerType: true, productType: true, listPriceCents: true, rawCondition: true, gradingCompany: true, gradeValue: true, tcgplayerProductId: true },
    });
    const keyOfItem = new Map<string, string>();
    for (const p of pieces) {
      const k = skuKeyOfItem(p);
      if (k != null) keyOfItem.set(p.id, k);
    }
    const keys = [...new Set(keyOfItem.values())].sort();
    for (const k of keys) await lockCostFloorShared(tx, k);
    if (keys.length === 0) return;
    const ids = [...keyOfItem.keys()];
    const [skuRows, pieceRows, priceRows, cfg, dials] = await Promise.all([
      tx.costFloorSku.findMany({ where: { skuKey: { in: keys } }, select: { skuKey: true, status: true, minPriceCents: true } }),
      tx.costFloorPiece.findMany({ where: { pieceId: { in: ids } }, select: { pieceId: true, status: true, ownPriceCents: true, releasedPriceCents: true } }),
      tx.listingPrice.findMany({ where: { inventoryItemId: { in: ids } }, select: { inventoryItemId: true, status: true, priceBasis: true, fixedDisplayCents: true } }),
      this.config(tx),
      this.settings.getIvaDials(tx),
    ]);
    const skuOf = new Map(skuRows.map((r) => [r.skuKey, r]));
    const pieceRow = new Map(pieceRows.map((r) => [r.pieceId, r]));
    const basisOf = new Map(priceRows.map((r) => [r.inventoryItemId, r]));
    const retired = await this.retiredAmong(tx, pieces.filter((p) => keyOfItem.has(p.id)), basisOf);
    const stats = new Map<string, SkuCostStats>();
    const statsOf = async (k: string): Promise<SkuCostStats | null> => {
      if (!stats.has(k)) {
        const st = (await this.statsFor([k], tx)).get(k);
        if (st) stats.set(k, st);
      }
      return stats.get(k) ?? null;
    };
    const held = (k: string, folio: string, why: string, id: string): never => {
      this.logger.warn(`reserva rechazada: pieza ${id} ${why} (cost_floor_held, ${k})`);
      throw new CostFloorHeldException(k, folio);
    };
    for (const p of pieces) {
      const k = keyOfItem.get(p.id);
      if (k == null) continue;
      // R9: retirada ⇒ ni su fila ni su caché de pieza (son del precio que el dueño ya quitó).
      const cache = retired.has(p.id) ? undefined : pieceRow.get(p.id);
      const rowBasis = retired.has(p.id) ? undefined : basisOf.get(p.id);
      const sku = skuOf.get(k);
      const q = quoted?.get(p.id);
      // Precio del dueño (2026-11-30): `piece` ⇒ se recalcula AQUÍ bajo el candado con su `Po` vigente (PC-26c); override/bounty ⇒ el caché que escribe
      // la evaluación en línea bajo el mismo candado; con su `Po` por la fila de precio de la pieza (la reserva congela ese precio).
      let owner = false;
      let po: number | null = null;
      if (p.listPriceCents != null && p.listPriceCents > 0) {
        owner = true;
        po = ownPieceDisplayCents(p.listPriceCents, dials);
      } else if (rowBasis != null && (rowBasis.priceBasis === 'bounty' || (rowBasis.priceBasis === 'override' && rowBasis.fixedDisplayCents == null))) {
        owner = true;
      }
      if (cache?.status === 'released' && (po == null || po === cache.ownPriceCents)) {
        // Liberada vigente: vende a `max(Pm, mínimo vigente)`; un cotizado por debajo del mínimo (lo subieron entre cotizar y reservar) no se congela.
        const min = pieceMinOf(sku ? { status: sku.status as CostFloorStatusT, minPriceCents: sku.minPriceCents } : undefined, cache.releasedPriceCents);
        if (q != null && min != null && q < min) held(k, p.folio, `cotizada a ${q} bajo el mínimo vigente ${min}`, p.id);
        continue;
      }
      if (owner) {
        let loss = cache?.status === 'held' && (po == null || po === cache.ownPriceCents);
        if (po != null) {
          const v = ownerPieceVerdict(po, (await statsOf(k))?.avgCostNetCents ?? null, cfg);
          loss = v != null && v.held;
        }
        if (loss) held(k, p.folio, 'con precio del dueño bajo costo', p.id);
        continue;
      }
      if (sku?.status === 'blocked') held(k, p.folio, 'en SKU frenado', p.id);
      if (sku?.status === 'released') {
        if (q != null && sku.minPriceCents != null && q < sku.minPriceCents) held(k, p.folio, `cotizada a ${q} bajo el mínimo vigente ${sku.minPriceCents}`, p.id);
        continue;
      }
      // SC-2: SKU sin fila. El costo pudo subir y el worker aún no escribe la fila: se evalúa EN LÍNEA con la misma transición, usando lo cotizado como `Pm`.
      if (!sku && q != null) {
        const st = await statsOf(k);
        if (st && st.avgCostNetCents != null) {
          const r = evaluateCostFloor({ stats: st, marketPriceCents: q, cfg, existing: null, now: new Date() });
          if (r.action === 'upsert') held(k, p.folio, `sin fila pero la transición la frenaría (cotizada a ${q}, C ${st.avgCostNetCents})`, p.id);
        }
      }
    }
  }

  /**
   * §EVIDENCIA-L3 R9 — las piezas cuya fila es de un precio fijo retirado: la MISMA `isRetiredRow` y el MISMO «precio fijo» que la tienda, leídos
   * por la `tx` del apartado. Solo pregunta si alguna raw sin precio a mano tiene fila `override`. Si no se puede leer, no se sabe ⇒ no se aparta
   * (`409 ITEM_UNAVAILABLE`, nunca `500`).
   */
  private async retiredAmong(
    tx: Prisma.TransactionClient,
    pieces: readonly (VersionPiece & { id: string; folio: string; listPriceCents: number | null })[],
    rows: ReadonlyMap<string, Parameters<typeof isRetiredRow>[1]>,
  ): Promise<Set<string>> {
    // Son raw (las del SKU): el precio del dueño por producto es solo del sellado.
    const items = pieces
      .map((p) => ({ ...p, sealedProduct: null }))
      .filter((p) => {
        const r = rows.get(p.id);
        return r != null && manualSaleOf(p) == null && isRetiredRow(p, r, false);
      });
    if (items.length === 0) return new Set();
    try {
      const stamps = await this.decider.stampsOf(items, tx);
      const variantOverrides = await this.decider.variantOverridesFor(items, stamps, tx);
      return new Set(items.filter((i) => isRetiredRow(i, rows.get(i.id)!, hasFixedSalePrice(this.decider, i, { stamps, variantOverrides }))).map((i) => i.id));
    } catch (e) {
      this.logger.warn(`reserva rechazada: no se pudo comprobar el precio fijo de ${items.length} piezas: ${errorTag(e)}`);
      throw new BusinessException('ITEM_UNAVAILABLE', HttpStatus.CONFLICT, `Item ${items[0].folio} unavailable`, {});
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
   * ⭐ PISO-ANTES-DE-ON (2): el reloj de la BD (`clock_timestamp()`, uno para todas las instancias) para la guarda de frescura de mercado. ⛔ `new Date()` del
   * proceso: entre instancias con relojes desfasados invertiría «la evaluación que escribió después».
   */
  async dbNow(client: Prisma.TransactionClient | PrismaService = this.prisma): Promise<Date> {
    const [{ now }] = await client.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
    return now;
  }

  /** ⭐ M8: con `joinTx` la evaluación corre DENTRO de la transacción del llamante (los candados `xact` duran hasta su commit); sin ella abre la suya. */
  private inTx<T>(joinTx: Prisma.TransactionClient | undefined, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return joinTx ? fn(joinTx) : this.prisma.$transaction(fn);
  }

  /**
   * Evalúa y persiste el freno de estos SKU (`Pm` por SKU, o `null` sin mercado). Con `mode = off` no hace nada. Una transición real se
   * repite bajo el candado del SKU releyendo el estado (idempotente: dos corridas a la vez dejan el mismo resultado). Devuelve cuántos
   * SKU pasaron a `blocked` y cuántos se recuperaron.
   */
  async evaluateSkus(markets: ReadonlyMap<string, number | null>, cfg: CostFloorConfig, now: Date = new Date(), joinTx?: Prisma.TransactionClient, marketReadAt?: Date): Promise<{ blocked: number; recovered: number; stale: string[] }> {
    const res = { blocked: 0, recovered: 0, stale: [] as string[] };
    if (cfg.mode === 'off' || markets.size === 0) return res;
    const keys = [...markets.keys()];
    const [stats, rows] = await Promise.all([this.statsFor(keys, joinTx ?? this.prisma), (joinTx ?? this.prisma).costFloorSku.findMany({ where: { skuKey: { in: keys } } })]);
    const existingOf = new Map(rows.map((r) => [r.skuKey, r as unknown as ExistingCostFloorRow]));
    for (const key of keys) {
      const pre = evaluateCostFloor({ stats: stats.get(key)!, marketPriceCents: markets.get(key) ?? null, cfg, existing: existingOf.get(key) ?? null, now });
      if (pre.action === 'none') continue;
      await this.inTx(joinTx, async (tx) => {
        await lockCostFloorExclusive(tx, key);
        const [st, cur] = await Promise.all([this.statsFor([key], tx), tx.costFloorSku.findUnique({ where: { skuKey: key } })]);
        const r = evaluateCostFloor({ stats: st.get(key)!, marketPriceCents: markets.get(key) ?? null, cfg, existing: (cur as unknown as ExistingCostFloorRow) ?? null, now });
        // ⭐ M8-3 (TOCTOU de mercado): `Pm` se leyó en `marketReadAt`, fuera del candado. Si otra evaluación escribió este SKU después, ese `Pm` puede estar
        // viejo: solo se aplica lo que FRENA (más seguro); lo que libera o refresca (borrar/recuperar, upsert sin evento) se difiere y se re-encola.
        if (marketReadAt && cur?.evaluatedAt && cur.evaluatedAt >= marketReadAt && (r.action === 'delete' || (r.action === 'upsert' && r.event !== 'blocked'))) {
          res.stale.push(key);
          return;
        }
        if (r.action === 'upsert') {
          // ⭐ PISO-ANTES-DE-ON (2): `evaluatedAt` (la marca que compara la guarda) es el reloj de la BD, tomado BAJO el candado; `now` solo gobierna la lógica de tiempos.
          r.row = { ...r.row, evaluatedAt: await this.dbNow(tx) };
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

  /**
   * ⭐ Precio del dueño (HECHOS 2026-11-30) — evalúa y persiste el caché `CostFloorPiece` de las piezas con precio del dueño de este lote:
   * `N(Po) < C` ⇒ fila `held`; si no, la fila se borra (recuperación automática: sube `Po`, baja `C`). Una fila `released` sigue mientras `Po` no
   * cambie; si cambió, caduca (se evalúa de nuevo). `owners` = las piezas del lote CON precio del dueño; `batchIds` = todas las piezas del lote
   * (las que ya no tienen precio del dueño pierden su fila). Solo con `mode = on` (en `shadow` no se escriben filas `held`: la lista usa `wouldHold`).
   * Por SKU, bajo el candado EXCLUSIVO y releyendo `C` dentro de la transacción. Devuelve las piezas que quedaron `held`.
   */
  async evaluatePieces(
    owners: readonly { pieceId: string; skuKey: string; source: 'piece' | 'override' | 'bounty'; po: number }[],
    batchIds: readonly string[],
    cfg: CostFloorConfig,
    now: Date = new Date(),
    joinTx?: Prisma.TransactionClient,
  ): Promise<Set<string>> {
    const held = new Set<string>();
    if (cfg.mode !== 'on') return held;
    const ownerIds = new Set(owners.map((o) => o.pieceId));
    const bySku = new Map<string, typeof owners[number][]>();
    for (const o of owners) bySku.set(o.skuKey, [...(bySku.get(o.skuKey) ?? []), o]);
    // Piezas del lote que ya NO tienen precio del dueño ⇒ su fila (held o liberada) se borra: «se rige por el SKU».
    const gone = batchIds.filter((id) => !ownerIds.has(id));
    if (gone.length > 0) {
      const dropped = await (joinTx ?? this.prisma).costFloorPiece.findMany({ where: { pieceId: { in: [...gone] } }, select: { pieceId: true, skuKey: true, status: true, ownPriceCents: true, avgCostNetCents: true } });
      for (const r of dropped) {
        await this.inTx(joinTx, async (tx) => {
          await lockCostFloorExclusive(tx, r.skuKey);
          const del = await tx.costFloorPiece.deleteMany({ where: { pieceId: r.pieceId } });
          if (del.count > 0) await this.audit.log({ action: r.status === 'released' ? 'cost_floor.piece_release_revoked' : 'cost_floor.piece_recovered', entityType: 'CostFloorPiece', entityId: r.pieceId, before: { status: r.status, ownPriceCents: r.ownPriceCents, avgCostNetCents: r.avgCostNetCents }, after: { reason: 'price_removed' } }, tx);
        });
      }
    }
    for (const [skuKey, list] of bySku) {
      await this.inTx(joinTx, async (tx) => {
        await lockCostFloorExclusive(tx, skuKey);
        const c = (await this.statsFor([skuKey], tx)).get(skuKey)?.avgCostNetCents ?? null;
        const rows = new Map((await tx.costFloorPiece.findMany({ where: { pieceId: { in: list.map((o) => o.pieceId) } } })).map((r) => [r.pieceId, r]));
        for (const o of list) {
          const cur = rows.get(o.pieceId);
          // Liberación vigente (mismo `Po`): se conserva (pegajosa); si `Po` cambió, caduca y se reevalúa.
          if (cur?.status === 'released' && cur.ownPriceCents === o.po) continue;
          if (cur?.status === 'released') {
            await this.audit.log({ action: 'cost_floor.piece_release_revoked', entityType: 'CostFloorPiece', entityId: o.pieceId, before: { ownPriceCents: cur.ownPriceCents, releasedPriceCents: cur.releasedPriceCents }, after: { reason: 'price_changed', ownPriceCents: o.po } }, tx);
          }
          const v = ownerPieceVerdict(o.po, c, cfg);
          if (v != null && v.held) {
            held.add(o.pieceId);
            const data = { skuKey, source: o.source, ownPriceCents: o.po, avgCostNetCents: v.costCents, netCents: v.netCents, lossCents: v.lossCents, status: 'held' as const, releasedPriceCents: null, releasedAt: null, evaluatedAt: now };
            await tx.costFloorPiece.upsert({ where: { pieceId: o.pieceId }, create: { pieceId: o.pieceId, ...data }, update: data });
            if (!cur || cur.status !== 'held') {
              await this.audit.log({ action: 'cost_floor.piece_held', entityType: 'CostFloorPiece', entityId: o.pieceId, after: { avgCostNetCents: v.costCents, ownPriceCents: o.po, netCents: v.netCents, source: o.source } }, tx);
            }
          } else if (cur) {
            await tx.costFloorPiece.deleteMany({ where: { pieceId: o.pieceId } });
            if (cur.status === 'held') {
              await this.audit.log({ action: 'cost_floor.piece_recovered', entityType: 'CostFloorPiece', entityId: o.pieceId, before: { ownPriceCents: cur.ownPriceCents, avgCostNetCents: cur.avgCostNetCents }, after: { avgCostNetCents: c, ownPriceCents: o.po } }, tx);
            }
          }
        }
      });
    }
    return held;
  }

  /** Filas de piezas que ya no están en existencias (vendidas, retiradas, no de plataforma): se borran. Las `reserved` se conservan. */
  async purgePieceRows(): Promise<number> {
    const n = await this.prisma.$executeRaw`
      DELETE FROM "CostFloorPiece" p WHERE NOT EXISTS (
        SELECT 1 FROM "InventoryItem" i WHERE i.id = p."pieceId" AND i."ownerType" = 'platform' AND i.status IN ('in_stock', 'listed', 'reserved'))`;
    return n;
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
    await this.purgePieceRows();
    if (n > 0) this.logger.log(`cost-floor purga: ${n} SKU sin existencias hace más de ${COST_FLOOR_PURGE_DAYS} días.`);
    return n;
  }
}
