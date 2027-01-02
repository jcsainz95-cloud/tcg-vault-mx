import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { SettingsService } from '../settings/settings.service';
import { effectiveCatalogSource } from './catalog-source';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BusinessException } from '../../common/business.exception';
import { PokemonTcgIoClient } from './pokemontcg-io.client';
import { TcgcsvCatalogClient } from '../pricing/providers/tcgcsv-singles.provider';
import { sanitizeSealedImageUrl, upgradeSealedImageUrl } from '../inventory/sealed-image-host';

/** Dial en `ConfigSetting` (default `true`; `false` ⇒ el job no corre). = `SettingKey.IMAGE_REPAIR_ENABLED`. */
export const DIAL_IMAGE_REPAIR = 'image_repair_enabled';
export const IMAGE_REPAIR_ACTION = 'catalog.image_repair';
/** §IMAGENES-REPARA 2d: topes por corrida. */
export const IMAGE_REPAIR_MAX_CARDS = 500;
export const IMAGE_REPAIR_MAX_SETS = 10;
export const IMAGE_REPAIR_MANUAL_COOLDOWN_MS = 10 * 60_000;
export const IMAGE_REPAIR_LOCK_NAMESPACE = 118_125_031;
/** Páginas de 250 por set (10 000 cartas); un set que lo rebasa es dato corrupto. */
const MAX_PAGES_PER_SET = 40;
const PAGE_SIZE = 250;
const SET_ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/i;
/** Un set sin ningún avance en esta ventana se atiende DESPUÉS de los demás (evita que lo irreparable acapare el tope). */
const NO_PROGRESS_KEY = 'image_repair_no_progress';
const NO_PROGRESS_WINDOW_MS = 7 * 24 * 3_600_000;
/** M-3: cursor por set (último `Card.id` intentado) para rotar las 500 cartas del tope en vez de reintentar siempre las mismas. */
const CURSOR_KEY = 'image_repair_cursor';
/** I-2: marca de la última corrida manual intentada (independiente de la auditoría; cuenta también `upstream` y «sin faltantes»). */
export const LAST_MANUAL_KEY = 'image_repair_last_manual';

/** Fallo de la fuente externa (pokemontcg.io / TCGCSV) en UN set; cualquier otro error (BD, bug) no se disfraza de `upstream`. */
class UpstreamSetError extends Error {}

export type ImageRepairTrigger = 'daily' | 'manual';

export interface ImageRepairSetLine {
  setId: string;
  repaired: number;
  remaining: number;
}

export interface ImageRepairRun {
  missingBefore: number;
  repaired: number;
  unresolved: number;
  rejected: number;
  capped: boolean;
  sets: ImageRepairSetLine[];
}

export interface ImageRepairStatus {
  lastRunAt: string;
  imagesMissing: number;
  imagesRepaired: number;
  unresolved: number;
  rejected: number;
  capped: boolean;
  sets: { setId: string; name: string; missing: number }[];
}

export type ImageRepairResult = (ImageRepairRun & { skipped?: undefined }) | { skipped: 'disabled' | 'running' | 'upstream' };

interface MissingRow {
  setId: string;
  n: number;
}

/** `https:` de pokemontcg.io (images.pokemontcg.io); cualquier otra cosa ⇒ descartada. */
export function sanitizePtcgImage(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const h = u.hostname.toLowerCase();
    return h === 'pokemontcg.io' || h.endsWith('.pokemontcg.io') ? raw.trim() : null;
  } catch {
    return null;
  }
}

/**
 * §IMAGENES-REPARA — reparación diaria SOLO de imágenes de carta. Detección: UNA consulta agregada por set; fuente derivada del prefijo
 * del `externalId` (sin prefijo ⇒ pokemontcg.io; `tcgcsv:` ⇒ producto TCGCSV con host permitido). Escritura condicionada a «imagen aún
 * vacía», solo `imageSmallUrl`/`imageLargeUrl`. Nunca lanza hacia el job que la encadena.
 */
@Injectable()
export class CatalogImageRepairService {
  private readonly logger = new Logger(CatalogImageRepairService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ptcg: PokemonTcgIoClient,
    private readonly tcgcsv: TcgcsvCatalogClient,
    private readonly audit: AuditService,
    // §MOTOR-CARTAS B3: en modo `tcgcsv` se salta la fuente 1.
    @Optional() private readonly settings?: SettingsService,
  ) {}

  /** Dial fail-open: solo `false` (o `'false'`) lo apaga. */
  async enabled(): Promise<boolean> {
    try {
      const row = await this.prisma.configSetting.findUnique({ where: { key: DIAL_IMAGE_REPAIR } });
      return !(row?.valueJson === false || row?.valueJson === 'false');
    } catch {
      return true;
    }
  }

  /** Detección (CA-8): una sola consulta agregada, más faltantes primero. */
  private missingBySet(): Promise<MissingRow[]> {
    return this.prisma.$queryRaw<MissingRow[]>`
      SELECT "setId", count(*)::int AS n FROM "Card"
      WHERE "imageSmallUrl" IS NULL OR "imageSmallUrl" = ''
      GROUP BY "setId" ORDER BY n DESC`;
  }

  /** Cron diario (encadenado a `catalog-metadata-sync`) y botón manual (1 corrida / 10 min ⇒ 429). */
  async run(trigger: ImageRepairTrigger = 'daily', actorUserId: string | null = null): Promise<ImageRepairResult> {
    try {
      if (!(await this.enabled())) return { skipped: 'disabled' };
      if (this.running) return { skipped: 'running' };
      this.running = true;
      try {
        return await this.prisma.$transaction(
          async (tx) => {
            const got = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(${IMAGE_REPAIR_LOCK_NAMESPACE}::int, 1) AS ok`;
            if (!got[0]?.ok) return { skipped: 'running' as const };
            if (trigger === 'manual') {
              const lastRow = await tx.configSetting.findUnique({ where: { key: LAST_MANUAL_KEY } });
              const lastMs = typeof lastRow?.valueJson === 'number' ? lastRow.valueJson : 0;
              const wait = lastMs ? IMAGE_REPAIR_MANUAL_COOLDOWN_MS - (Date.now() - lastMs) : 0;
              if (wait > 0) {
                throw new BusinessException('RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, 'The image repair ran a moment ago', {
                  retryAfterSeconds: Math.max(1, Math.ceil(wait / 1000)),
                });
              }
              // Se marca ANTES de intentar y por la conexión del pool (no en `tx`): sobrevive aunque la corrida falle o no deje auditoría.
              await this.writeJson(LAST_MANUAL_KEY, Date.now());
            }
            return this.runOnce(trigger, actorUserId);
          },
          { timeout: 20 * 60_000, maxWait: 10_000 },
        );
      } finally {
        this.running = false;
      }
    } catch (e) {
      if (e instanceof BusinessException) throw e;
      // M-2: un error de BD o de código NO es «fuente caída»: se registra y falla de verdad (el job que la encadena ya lo captura).
      this.logger.error(`image-repair: error interno: ${(e as Error).message}`, (e as Error).stack);
      throw e;
    }
  }

  private async runOnce(trigger: ImageRepairTrigger, actorUserId: string | null): Promise<ImageRepairResult> {
    const rows = await this.missingBySet();
    const missingBefore = rows.reduce((n, r) => n + r.n, 0);
    if (missingBefore === 0) return { missingBefore: 0, repaired: 0, unresolved: 0, rejected: 0, capped: false, sets: [] };

    const noProgress = await this.readNoProgress();
    const now = Date.now();
    const recently = (id: string) => now - (noProgress[id] ?? 0) < NO_PROGRESS_WINDOW_MS;
    const ordered = [...rows].sort((a, b) => Number(recently(a.setId)) - Number(recently(b.setId)) || b.n - a.n);
    const sets = await this.prisma.cardSet.findMany({
      where: { id: { in: ordered.map((r) => r.setId) } },
      select: { id: true, externalId: true, cardGroupId: true, tcgcsvGroupId: true },
    });
    const setById = new Map(sets.map((s) => [s.id, s]));

    const out: ImageRepairRun = { missingBefore, repaired: 0, unresolved: 0, rejected: 0, capped: false, sets: [] };
    const cursors = await this.readMap(CURSOR_KEY);
    let budget = IMAGE_REPAIR_MAX_CARDS;
    let attempted = 0;
    let failedSets = 0;
    let okSets = 0;
    for (const [i, row] of ordered.entries()) {
      if (i >= IMAGE_REPAIR_MAX_SETS || budget <= 0) {
        out.capped = true;
        break;
      }
      const set = setById.get(row.setId);
      if (!set) continue;
      const missingWhere = { setId: row.setId, OR: [{ imageSmallUrl: null }, { imageSmallUrl: '' }] };
      const select = { id: true, externalId: true, tcgplayerId: true } as const;
      const want = Math.min(budget, row.n);
      const cursor = typeof cursors[row.setId] === 'string' ? (cursors[row.setId] as unknown as string) : null;
      let cards = await this.prisma.card.findMany({
        where: cursor ? { ...missingWhere, id: { gt: cursor } } : missingWhere,
        select,
        orderBy: { id: 'asc' },
        take: want,
      });
      if (cursor && cards.length < want) {
        cards = cards.concat(
          await this.prisma.card.findMany({ where: { ...missingWhere, id: { lte: cursor } }, select, orderBy: { id: 'asc' }, take: want - cards.length }),
        );
      }
      if (row.n > cards.length) out.capped = true;
      budget -= cards.length;
      attempted += cards.length;
      if (cards.length > 0) (cursors[row.setId] as unknown) = cards[cards.length - 1].id;
      let repaired = 0;
      try {
        const res = await this.repairSet(set, cards);
        repaired = res.repaired;
        out.repaired += res.repaired;
        out.unresolved += res.unresolved;
        out.rejected += res.rejected;
        okSets += 1;
      } catch (e) {
        if (!(e instanceof UpstreamSetError)) throw e;
        // B-1: un set caído NO corta la corrida: se cuenta, pasa al final de la cola y se sigue con el siguiente.
        this.logger.warn(`image-repair: fuente no respondió para el set ${row.setId}: ${e.message}`);
        failedSets += 1;
        out.unresolved += cards.length;
      }
      noProgress[row.setId] = repaired > 0 ? 0 : now;
      out.sets.push({ setId: row.setId, repaired, remaining: Math.max(0, row.n - repaired) });
    }
    const upstreamAll = failedSets > 0 && okSets === 0;
    const live = new Set(rows.map((r) => r.setId));
    for (const k of Object.keys(cursors)) if (!live.has(k)) delete cursors[k];
    await this.writeMap(NO_PROGRESS_KEY, noProgress, (t) => t > 0).catch(() => undefined);
    await this.writeMap(CURSOR_KEY, cursors).catch(() => undefined);
    // Toda corrida que intentó algo deja auditoría (y por tanto `lastRunAt`), también si todas las fuentes cayeron.
    await this.audit.log({
      actorUserId,
      action: IMAGE_REPAIR_ACTION,
      entityType: 'Card',
      after: { trigger, ...out, sets: out.sets.slice(0, 10), attempted, failedSets, ...(upstreamAll ? { skipped: 'upstream' } : {}) },
    });
    this.logger.log(`image-repair(${trigger}): faltaban ${missingBefore}, reparadas ${out.repaired}, sin resolver ${out.unresolved}, rechazadas ${out.rejected}, sets caídos ${failedSets}, tope ${out.capped}.`);
    if (upstreamAll) return { skipped: 'upstream' };
    return out;
  }

  private async repairSet(
    set: { id: string; externalId: string; cardGroupId: number | null; tcgcsvGroupId: number | null },
    cards: { id: string; externalId: string; tcgplayerId: string | null }[],
  ): Promise<{ repaired: number; unresolved: number; rejected: number }> {
    const res = { repaired: 0, unresolved: 0, rejected: 0 };
    const isTcgcsv = (c: { externalId: string }) => c.externalId.startsWith('tcgcsv:');
    // Fuente 1 (sin prefijo): pokemontcg.io, UNA llamada paginada por set (≤ 250 cartas por página).
    const ptcg = new Map<string, { small: string; large: string | null }>();
    let products: Map<number, string | null> | null = null;
    const usePtcg = (await effectiveCatalogSource(this.settings)) === 'pokemontcg_first';
    try {
    const wanted = new Set(usePtcg ? cards.filter((c) => !isTcgcsv(c)).map((c) => c.externalId) : []);
    if (wanted.size > 0 && SET_ID_RE.test(set.externalId) && !set.externalId.startsWith('tcgcsv:')) {
      for (let page = 1; page <= MAX_PAGES_PER_SET; page++) {
        const body = await this.ptcg.getCardsBySet(set.externalId, page, PAGE_SIZE);
        for (const rc of body.data ?? []) {
          const small = sanitizePtcgImage(rc.images?.small);
          if (small && wanted.has(rc.id)) ptcg.set(rc.id, { small, large: sanitizePtcgImage(rc.images?.large) });
        }
        if (!body.data?.length || page * PAGE_SIZE >= (body.totalCount ?? 0) || [...wanted].every((id) => ptcg.has(id))) break;
      }
    }
    // Fuente 2 (TCGCSV): productos del grupo de cartas; solo si hace falta (carta `tcgcsv:` o sin imagen en pokemontcg.io).
    const needTcgcsv = cards.some((c) => isTcgcsv(c) || !ptcg.has(c.externalId));
    const groupId = set.cardGroupId ?? set.tcgcsvGroupId;
    if (needTcgcsv && groupId != null) {
      products = new Map((await this.tcgcsv.getCardProducts(groupId)).map((p) => [p.productId, p.imageUrl]));
    }
    } catch (e) {
      throw new UpstreamSetError((e as Error).message);
    }
    for (const c of cards) {
      let small: string | null = null;
      let large: string | null = null;
      let rejected = false;
      const hit = isTcgcsv(c) ? undefined : ptcg.get(c.externalId);
      if (hit) {
        small = hit.small;
        large = hit.large ?? hit.small;
      } else if (products) {
        const pid = Number(c.tcgplayerId ?? (isTcgcsv(c) ? c.externalId.slice('tcgcsv:'.length) : ''));
        const raw = Number.isInteger(pid) ? products.get(pid) : undefined;
        if (raw) {
          small = sanitizeSealedImageUrl(raw);
          large = upgradeSealedImageUrl(small);
          rejected = small === null;
        }
      }
      if (!small) {
        if (rejected) res.rejected += 1;
        else res.unresolved += 1;
        continue;
      }
      const w = await this.prisma.card.updateMany({
        where: { id: c.id, OR: [{ imageSmallUrl: null }, { imageSmallUrl: '' }] },
        data: { imageSmallUrl: small, imageLargeUrl: large },
      });
      res.repaired += w.count;
    }
    return res;
  }

  private async readNoProgress(): Promise<Record<string, number>> {
    return this.readMap(NO_PROGRESS_KEY) as Promise<Record<string, number>>;
  }

  private async readMap(key: string): Promise<Record<string, unknown>> {
    const row = await this.prisma.configSetting.findUnique({ where: { key } }).catch(() => null);
    const v = row?.valueJson;
    return v && typeof v === 'object' && !Array.isArray(v) ? { ...(v as Record<string, unknown>) } : {};
  }

  private async writeMap(key: string, map: Record<string, unknown>, keep: (v: never) => boolean = () => true): Promise<void> {
    await this.writeJson(key, Object.fromEntries(Object.entries(map).filter(([, v]) => keep(v as never))));
  }

  /** ÚNICO método que escribe `ConfigSetting` aquí (claves de bookkeeping; ninguna mueve un precio). */
  private async writeJson(key: string, value: unknown): Promise<void> {
    await this.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value as never }, update: { valueJson: value as never } });
  }

  /** `sync-status.imageRepair` (aditivo): `null` si nunca corrió. Solo lectura local; sin secretos ni PII. */
  async lastReport(): Promise<ImageRepairStatus | null> {
    const row = await this.prisma.auditLog.findFirst({
      where: { action: IMAGE_REPAIR_ACTION },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, after: true },
    });
    if (!row) return null;
    const a = (row.after ?? {}) as Partial<ImageRepairRun>;
    const rows = await this.missingBySet();
    const top = rows.slice(0, 10);
    const names = await this.prisma.cardSet.findMany({ where: { id: { in: top.map((r) => r.setId) } }, select: { id: true, name: true } });
    const nameById = new Map(names.map((s) => [s.id, s.name]));
    return {
      lastRunAt: row.createdAt.toISOString(),
      imagesMissing: rows.reduce((n, r) => n + r.n, 0),
      imagesRepaired: a.repaired ?? 0,
      unresolved: a.unresolved ?? 0,
      rejected: a.rejected ?? 0,
      capped: a.capped ?? false,
      sets: top.map((r) => ({ setId: r.setId, name: nameById.get(r.setId) ?? r.setId, missing: r.n })),
    };
  }
}
