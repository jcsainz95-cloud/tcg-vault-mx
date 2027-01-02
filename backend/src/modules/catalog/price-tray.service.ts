import { Controller, Get } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { AUTO_CONFIRM_SHADOW_ACTION } from './auto-confirm-shadow.service';
import { piecesBySet, unlinkedBySet, untryableReason } from './auto-link-stats';

/** §PRECIOS-AUTO §C (PA-1): tope de filas que el dueño ve; el resto solo cuenta en `moreCount`. */
export const TRAY_MAX_ROWS = 20;
const VERDICT_WINDOW_DAYS = 14;
const SINCE_HOURS = 24;
/** Tabla cerrada del contrato §C: `reasonCode` posibles por `kind` emitido en PA-1. */
const GROUP_REASONS = new Set(['shadow_pass', 'g1_no_product', 'g1_coverage', 'g1_split', 'g2_name_number', 'g3_date', 'g3_tie', 'g4_competitor', 'g4_collisions', 'no_candidates']);
const VETO_REASONS = new Set(['finish_mismatch', 'price_mismatch', 'high_value']);

export type TrayKind = 'group_confirm' | 'high_value_veto' | 'unlinked_on_sale';
export type TrayActionCode = 'confirm_group' | 'update_set';
export interface TrayAction {
  code: TrayActionCode;
  method: 'POST' | 'GET';
  path: string;
  body: Record<string, unknown> | null;
}
export interface TrayRow {
  kind: TrayKind;
  key: string;
  reasonCode: string;
  evidence: Record<string, unknown>;
  valueCents: number | null;
  action: TrayAction | null;
  /** Sin preselección y con candidatos: un `confirm_group` por candidato (≤ 3, orden del veredicto); entonces `action` = null. */
  actions?: TrayAction[];
}
export interface TrayResponse {
  generatedAt: string;
  since: string;
  autoResolved: { groupsAutoConfirmed: number; cardsLinked: number; cardsPriced: number; holdsReleased: number; premiumFloorPublished: number; pendingClosed: number };
  needsOwner: TrayRow[];
  moreCount: number;
  quiet: { promoRoute: number; notInProvider: number; noMarketWaiting: number; casesNoStock: number; groupsNoStock: number; groupsNoCandidates: number; setsFullyLinked: number };
}

/**
 * §PRECIOS-AUTO §C — bandeja única, SOLO LECTURA LOCAL (0 llamadas a proveedores, 0 escrituras). PA-1: filas `group_confirm`/`high_value_veto`
 * (del veredicto en sombra) y `unlinked_on_sale` (B2 filtrado aquí). Sin frases: solo códigos y datos en `evidence`.
 * Fuera de PA-1 (aún sin filas): `price_review_stuck`, `premium_floor_group`, `stale_no_market`, `finish_review`; `PendingPriceEntry` no aporta filas.
 */
@Injectable()
export class PriceTrayService {
  constructor(private readonly prisma: PrismaService) {}

  async build(now = new Date()): Promise<TrayResponse> {
    const since = new Date(now.getTime() - SINCE_HOURS * 3_600_000);
    const [unlinkedRows, pieces] = await Promise.all([unlinkedBySet(this.prisma), piecesBySet(this.prisma)]);
    const unlinked = new Map(unlinkedRows.map((r) => [r.setId, r]));

    // ---- filas de grupo: último veredicto en sombra por set, del set aún sin confirmar y que sigue esperando ----
    const verdictRows = await this.prisma.auditLog.findMany({
      where: { action: AUTO_CONFIRM_SHADOW_ACTION, createdAt: { gte: new Date(now.getTime() - VERDICT_WINDOW_DAYS * 86_400_000) } },
      orderBy: { createdAt: 'desc' },
      take: 5000,
      select: { entityId: true, createdAt: true, after: true },
    });
    const latest = new Map<string, { createdAt: Date; after: Record<string, unknown> }>();
    for (const v of verdictRows) if (v.entityId && !latest.has(v.entityId)) latest.set(v.entityId, { createdAt: v.createdAt, after: (v.after ?? {}) as Record<string, unknown> });
    const sets = latest.size
      ? await this.prisma.cardSet.findMany({ where: { id: { in: [...latest.keys()] } }, select: { id: true, name: true, externalId: true, tcgcsvKind: true, cardGroupVia: true } })
      : [];
    const rows: (TrayRow & { ageAt: number })[] = [];
    const groupSetIds = new Set<string>();
    let groupsNoStock = 0;
    let groupsNoCandidates = 0;
    for (const s of sets) {
      if (s.cardGroupVia === 'confirmed' || untryableReason(s) !== null) continue;
      const v = latest.get(s.id)!;
      const ev = (v.after.evidence ?? {}) as Record<string, unknown>;
      const reasonCode = String(v.after.reasonCode ?? '');
      const kind = VETO_REASONS.has(reasonCode) ? 'high_value_veto' : GROUP_REASONS.has(reasonCode) ? 'group_confirm' : null;
      if (kind === null) continue; // fuera de la tabla del contrato (p. ej. `g4_size` de filas viejas): no se emite; se reevalúa mañana
      if (!(unlinked.get(s.id)?.unlinked ?? 0) && ev.via !== 'b3') continue; // ya no espera
      const setPieces = pieces.get(s.id) ?? 0;
      if (setPieces === 0) { groupsNoStock += 1; groupSetIds.add(s.id); continue; } // regla única: sin piezas no hay nada que decidir (solo cuenta)
      const candidates = (Array.isArray(ev.candidates) ? (ev.candidates as Record<string, unknown>[]) : []).map((c) => ({
        groupId: c.groupId, name: c.name, publishedOn: c.publishedOn ?? null, distanceDays: c.distanceDays ?? null, g1Share: c.g1Share, g2Share: c.g2Share,
      }));
      // `g3_tie` NUNCA preselecciona (contrato §C), aunque el veredicto traiga `groupId`.
      const pick = reasonCode !== 'g3_tie' && typeof v.after.groupId === 'number' && candidates.length > 0 ? v.after.groupId : null;
      // Sin preselección, sin `update_set` y sin candidatos: nada que elegir ⇒ no sale, solo cuenta. (Sin piezas ya se contó arriba en groupsNoStock: una sola cuenta.)
      if (pick == null && reasonCode !== 'g1_no_product' && candidates.length === 0) { groupsNoCandidates += 1; groupSetIds.add(s.id); continue; }
      const pickName = pick == null ? null : (candidates.find((c) => c.groupId === pick)?.name ?? ev.groupName ?? null);
      groupSetIds.add(s.id);
      rows.push({
        kind,
        key: `${kind === 'high_value_veto' ? 'veto' : 'group'}:${s.id}`,
        reasonCode,
        evidence: {
          setId: s.id, setName: s.name, cards: ev.cards ?? null, cardsWithProductId: ev.cardsWithProductId ?? null, unlinked: unlinked.get(s.id)?.unlinked ?? 0,
          candidates, groupId: pick, groupName: pickName, pieces: setPieces,
          ...(kind === 'high_value_veto' ? { detail: ev.detail ?? {}, verdictAt: v.createdAt.toISOString() } : {}),
        },
        valueCents: null, // PA-1: el veto es por set (contrato §C)
        action: pick != null
          ? { code: 'confirm_group', method: 'POST', path: `/admin/catalog/link-exceptions/${s.id}/confirm`, body: { groupId: pick } }
          : reasonCode === 'g1_no_product'
            ? { code: 'update_set', method: 'POST', path: '/admin/catalog/link-repair', body: { setId: s.id } }
            : null,
        ...(pick == null && reasonCode !== 'g1_no_product'
          ? { actions: candidates.slice(0, 3).map((c) => ({ code: 'confirm_group' as const, method: 'POST' as const, path: `/admin/catalog/link-exceptions/${s.id}/confirm`, body: { groupId: c.groupId } })) }
          : {}),
        ageAt: v.createdAt.getTime(),
      });
    }

    // ---- B2: sets con cartas sin ligar; con piezas ⇒ fila; con 0 piezas o motivo fijo ⇒ solo cuenta ----
    let promoRoute = 0;
    let notInProvider = 0;
    for (const r of unlinkedRows) {
      const fixed = untryableReason(r);
      if (fixed === 'promo_route') promoRoute += 1;
      else if (fixed === 'not_in_provider' || fixed === 'tcgcsv_source') notInProvider += 1;
      else if (!groupSetIds.has(r.setId) && (pieces.get(r.setId) ?? 0) > 0) {
        rows.push({
          kind: 'unlinked_on_sale', key: `unlinked:${r.setId}`, reasonCode: 'unlinked_with_pieces',
          evidence: { setId: r.setId, setName: r.name, unlinked: r.unlinked, total: r.total, pieces: pieces.get(r.setId) ?? 0 },
          valueCents: null,
          action: { code: 'update_set', method: 'POST', path: '/admin/catalog/link-repair', body: { setId: r.setId } },
          ageAt: now.getTime(),
        });
      }
    }
    rows.sort((a, b) => (b.valueCents ?? -1) - (a.valueCents ?? -1) || a.ageAt - b.ageAt || (a.key < b.key ? -1 : 1));
    const needsOwner: TrayRow[] = rows.slice(0, TRAY_MAX_ROWS).map(({ ageAt: _a, ...r }) => r);

    // ---- resumen ----
    const [linkAudits, autoConfirmed, holds, pendingClosed, noMarketWaiting, noStock, fully] = await Promise.all([
      this.prisma.auditLog.findMany({ where: { action: 'catalog.auto_link', createdAt: { gte: since } }, select: { after: true } }),
      this.prisma.auditLog.count({ where: { action: 'catalog.group_autoconfirm', createdAt: { gte: since } } }),
      this.prisma.priceReviewCase.count({ where: { resolvedAction: { in: ['auto_expire', 'auto_history'] }, resolvedAt: { gte: since } } }),
      this.prisma.pendingPriceEntry.count({ where: { status: 'resolved', resolvedAt: { gte: since } } }),
      this.prisma.pendingPriceEntry.count({ where: { status: 'open', reason: 'no_market', createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } } }),
      this.prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS n FROM "PriceReviewCase" r
        WHERE r."status" IN ('open', 'kept')
          AND NOT EXISTS (SELECT 1 FROM "InventoryItem" i WHERE i."cardId" = r."cardId" AND i."status" IN ('in_stock', 'listed'))`,
      this.prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS n FROM (
          SELECT c."setId" FROM "Card" c LEFT JOIN (SELECT DISTINCT "cardId" FROM "CardProduct") l ON l."cardId" = c."id"
          GROUP BY c."setId" HAVING COUNT(*) = COUNT(l."cardId")) t`,
    ]);
    let cardsLinked = 0;
    let cardsPriced = 0;
    for (const a of linkAudits) {
      const x = (a.after ?? {}) as { linked?: unknown; priced?: unknown };
      if (typeof x.linked === 'number') cardsLinked += x.linked;
      if (typeof x.priced === 'number') cardsPriced += x.priced;
    }
    return {
      generatedAt: now.toISOString(),
      since: since.toISOString(),
      autoResolved: { groupsAutoConfirmed: autoConfirmed, cardsLinked, cardsPriced, holdsReleased: holds, premiumFloorPublished: 0, pendingClosed },
      needsOwner,
      moreCount: Math.max(0, rows.length - TRAY_MAX_ROWS),
      quiet: { promoRoute, notInProvider, noMarketWaiting, casesNoStock: noStock[0]?.n ?? 0, groupsNoStock, groupsNoCandidates, setsFullyLinked: fully[0]?.n ?? 0 },
    };
  }
}

/** `GET /admin/pricing/tray` — super_admin (como el resto de `admin/pricing`); otro rol ⇒ 403. Solo lectura. */
@Controller('admin/pricing/tray')
@Roles(Role.super_admin)
export class PriceTrayController {
  constructor(private readonly tray: PriceTrayService) {}

  @Get()
  get(): Promise<TrayResponse> {
    return this.tray.build();
  }
}
