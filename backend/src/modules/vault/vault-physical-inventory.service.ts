import { Injectable, Optional } from '@nestjs/common';
import { Role } from '@prisma/client';
import { VaultRemedyService, RemedyPreview } from './vault-remedy.service';
import { adminLineImageUrl } from '../../common/admin-line-image';
import { customerEmailOrBlank } from '../../common/customer-email';
import { MissingReason, PreparationItemStatus, ReplacementCaseSource, VaultZone } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { findUnassignedLines } from '../payments/vault-orphans';
import { readFrozenCardFacts } from '../orders/order-item-card';
import { BusinessException } from '../../common/business.exception';
import {
  LocationView,
  PreparationCardDTO,
  locationViewOf,
  nullIfBlank,
  preparationCardOf,
  printedTotalOf,
} from '../shipments/preparation-view';
import { compareBySetThenNumber } from '../../common/set-order';
import { deriveNumberParts } from '../../common/card-order';
import { customerDisplayName } from './customer-display-name';
import {
  CustomerDrawerRef,
  activeWithdrawalsOf,
  codeUnits,
  customerCustodyWhere,
  customerDrawersOf,
} from './vault-placement.rules';
import { operatorNamesOf } from './vault-preparation.view';
import { MyPhysicalInventoryDTO, myPhysicalInventoryOf } from './vault-physical-mirror';
import { AccessoryCounts, PhysicalAccessoryItemDTO, accessoryCountsOf, accessoryItemsOf, loadAccessoryCustodyRows } from './vault-physical-accessories';

export type PhysicalState =
  | { state: 'in_drawer'; drawer: { id: string; label: string; zone: 'customer_custody' } }
  | { state: 'pending_placement'; placementId: string; prepStatus: PreparationItemStatus; prepared: boolean }
  | { state: 'missing'; placementId: string; markedAt: string; markedBy: { userId: string; name: string | null } }
  | { state: 'in_withdrawal'; shipmentId: string; shipmentStatus: 'picking' | 'guia' | 'enviado' }
  | { state: 'unlocated'; reason: 'no_location' | 'not_in_customer_drawer' }
  // ⭐ v1.80.1 (§M4-SHIP.15.8): pieza del cliente con caso «Por reponer» ABIERTO (está `lost|damaged`, NO en el cajón).
  | { state: 'to_replace'; caseId: string; reason: MissingReason; source: ReplacementCaseSource; openedAt: string };

export interface PhysicalInventoryItemDTO {
  inventoryItemId: string;
  folio: string;
  card: PreparationCardDTO;
  currentLocation: LocationView;
  currentZone: VaultZone | null;
  origin: { placementId: string; orderId: string; orderNumber: string | null } | null;
  physical: PhysicalState;
}

/** §BOVEDA-COBRADA-SIN-PIEZAS (aditivo): línea PAGADA del cliente sin pieza suya («requiere atención» o aún sin asignar). Sin importes. */
export interface UnassignedPaidLineDTO {
  orderId: string;
  orderNumber: string | null;
  orderItemId: string;
  folio: string;
  state: 'needs_attention' | 'unassigned';
  card: {
    name: string | null;
    setName: string | null;
    setKey: string | null;
    /** Código legible del set (`CardSet.ptcgoCode`; null si no hay). `setKey` solo agrupa. */
    setCode?: string | null;
    /** §BOVEDA-DETALLE (aditivos): foto grande y total impreso del set; null si no hay y en sellado. */
    imageLargeUrl?: string | null;
    setPrintedTotal?: number | null;
    /** §ORDEN-SET §2 bis (opcionales, calculados en el servidor; el cliente no deriva los suyos). */
    setReleaseDate?: string | null;
    number: string | null;
    numberSort?: number | null;
    numberPrefix?: string | null;
    productType: string | null;
    rawCondition: string | null;
    gradingCompany: string | null;
    gradeValue: string | null;
  };
  finish: string | null;
  language: string | null;
  imageUrl: string | null;
  fulfillmentFailedReason: string | null;
  fulfillmentFailedAt: string | null;
  /** §BOVEDA-REMEDIAR: vista previa del botón; `null` ⇒ sin botón (`double_charge`, identidad incompleta). Dinero solo súper-admin. */
  remedy?: RemedyPreview | null;
}

export interface CustomerPhysicalInventoryDTO {
  /** Líneas pagadas sin asignar de ESTE cliente (misma consulta que el contador del panel). */
  unassignedLines: UnassignedPaidLineDTO[];
  owner: { userId: string; name: string | null; email: string; /** §BOVEDA-WA (BWA-3): solo staff. */ phone: string | null };
  drawer:
    | { kind: 'none' }
    | { kind: 'single'; location: CustomerDrawerRef }
    | { kind: 'multiple'; locations: CustomerDrawerRef[] };
  counts: {
    total: number;
    inDrawer: number;
    pendingPlacement: number;
    missing: number;
    inWithdrawal: number;
    unlocated: number;
    /** ⭐ v1.80.1: casos «Por reponer» abiertos del cliente. ⛔ NO entra en `total` (esa carta es justo la que NO está). */
    toReplace: number;
    /** §BOVEDA-WA-ACC_3 §3.1: la parte de ACCESORIOS (unidades) YA incluida en total|inDrawer|pendingPlacement|missing|inWithdrawal; cartas = contador − esto. */
    accessories: AccessoryCounts;
  };
  items: PhysicalInventoryItemDTO[];
  /** §BOVEDA-WA-ACC_3 §3.1: una fila por accesorio (el paquete de energías se lista por energía). Siempre presente. */
  accessoryItems: PhysicalAccessoryItemDTO[];
}

/** Rango de orden de §M4-VAULT.11: anomalías primero (missing, unlocated), luego in_drawer, pending, withdrawal. */
const STATE_RANK: Record<PhysicalState['state'], number> = {
  // ⭐ v1.80.1: «por reponer» va PRIMERO (antes que `missing`): la anomalía con dueño y trabajo pendiente.
  to_replace: -1,
  missing: 0,
  unlocated: 1,
  in_drawer: 2,
  pending_placement: 3,
  in_withdrawal: 4,
};

/**
 * ⭐ `GET /admin/vaults/:userId/physical-inventory` — API_CONTRACT §M4-VAULT.11 (v1.79.1).
 *
 * *«El cliente X, su cajón Y, y estas cartas deben estar ahí»*: el conjunto es el de
 * `customerCustodyWhere` (el MISMO que alimenta la propuesta de cajón) y cada carta sale con su estado
 * físico por `physicalStateOf` (gana la PRIMERA regla que aplica). ⛔ Sin precios. ⛔ Lectura pura.
 * Carga sin N+1: piezas (con carta y ubicación) · marcas por pieza · retiros activos · `customerDrawers`
 * · nombres de quien marcó faltante.
 */
@Injectable()
export class VaultPhysicalInventoryService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly remedy?: VaultRemedyService,
  ) {}

  /** `GET /vault/physical-inventory` (cliente): MISMO cálculo que el panel, otra proyección (lista blanca, §BOVEDA-WA-ACC_4 §4.4). El `userId` sale de la sesión. */
  async forSelf(userId: string): Promise<MyPhysicalInventoryDTO> {
    return myPhysicalInventoryOf(await this.forCustomer(userId));
  }

  async forCustomer(userId: string, role?: Role): Promise<CustomerPhysicalInventoryDTO> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, nameSource: true, email: true, phone: true },
    });
    if (!user) throw BusinessException.notFound('NOT_FOUND', 'User not found');

    const pieces = await this.prisma.inventoryItem.findMany({
      where: customerCustodyWhere(userId),
      include: { card: { include: { set: true } }, location: true },
    });
    const ids = pieces.map((p) => p.id);
    // ⭐ v1.80.1 (§M4-VAULT.11): las piezas `lost|damaged` del cliente con caso ABIERTO — una consulta más.
    const openCases = await this.prisma.replacementCase.findMany({
      where: { customerUserId: userId, status: 'open', originalInventoryItem: { ownerType: 'customer', ownerUserId: userId, status: { in: ['lost', 'damaged'] } } },
      include: { originalInventoryItem: { include: { card: { include: { set: true } }, location: true } } },
    });
    const marks = ids.length
      ? await this.prisma.vaultPlacementItem.findMany({
          where: { inventoryItemId: { in: ids } },
          include: {
            placement: {
              select: {
                id: true,
                status: true,
                createdAt: true,
                preparedAt: true,
                orderId: true,
                order: { select: { orderNumber: true } },
              },
            },
          },
        })
      : [];
    // La marca MÁS RECIENTE de cada pieza: por `VaultPlacement.createdAt` desc, desempate `id` desc.
    const latest = new Map<string, (typeof marks)[number]>();
    for (const m of marks) {
      const cur = latest.get(m.inventoryItemId);
      if (
        !cur ||
        m.placement.createdAt > cur.placement.createdAt ||
        (m.placement.createdAt.getTime() === cur.placement.createdAt.getTime() &&
          codeUnits(m.placement.id, cur.placement.id) > 0)
      ) {
        latest.set(m.inventoryItemId, m);
      }
    }
    const withdrawals = await activeWithdrawalsOf(this.prisma, ids);
    const drawers = (await customerDrawersOf(this.prisma, [userId])).get(userId) ?? [];
    const markers = await operatorNamesOf(
      this.prisma,
      [...latest.values()].filter((m) => m.prepStatus === 'missing').map((m) => m.prepMarkedByUserId),
    );

    const toReplaceItems: (PhysicalInventoryItemDTO & { _placementCreatedAt: number | null })[] = openCases.map((c) => {
      const p = c.originalInventoryItem;
      const mark = latest.get(p.id);
      const currentLocation = locationViewOf(p.location);
      return {
        inventoryItemId: p.id,
        folio: p.folio,
        card: preparationCardOf(p),
        currentLocation,
        currentZone: currentLocation.kind === 'unassigned' ? null : p.location!.zone,
        origin: mark
          ? { placementId: mark.placement.id, orderId: mark.placement.orderId, orderNumber: nullIfBlank(mark.placement.order.orderNumber) }
          : null,
        physical: { state: 'to_replace', caseId: c.id, reason: c.missingReason, source: c.source, openedAt: c.openedAt.toISOString() },
        _placementCreatedAt: null,
      };
    });
    const items: (PhysicalInventoryItemDTO & { _placementCreatedAt: number | null })[] = pieces.map((p) => {
      const mark = latest.get(p.id);
      const currentLocation = locationViewOf(p.location);
      return {
        inventoryItemId: p.id,
        folio: p.folio,
        card: preparationCardOf(p),
        currentLocation,
        currentZone: currentLocation.kind === 'unassigned' ? null : p.location!.zone,
        origin: mark
          ? {
              placementId: mark.placement.id,
              orderId: mark.placement.orderId,
              orderNumber: nullIfBlank(mark.placement.order.orderNumber),
            }
          : null,
        physical: physicalStateOf(p, mark, withdrawals.get(p.id), markers),
        _placementCreatedAt: mark ? mark.placement.createdAt.getTime() : null,
      };
    });

    items.push(...toReplaceItems);
    // §ORDEN-SET — los grupos de estado conservan su rango; dentro de cada grupo, por set y número.
    items.sort((a, b) => STATE_RANK[a.physical.state] - STATE_RANK[b.physical.state] || compareBySetThenNumber(a, b));

    const counts = { total: pieces.length, needsAttention: 0, inDrawer: 0, pendingPlacement: 0, missing: 0, inWithdrawal: 0, unlocated: 0, toReplace: 0 };
    for (const it of items) {
      if (it.physical.state === 'to_replace') counts.toReplace += 1;
      else if (it.physical.state === 'in_drawer') counts.inDrawer += 1;
      else if (it.physical.state === 'pending_placement') counts.pendingPlacement += 1;
      else if (it.physical.state === 'missing') counts.missing += 1;
      else if (it.physical.state === 'in_withdrawal') counts.inWithdrawal += 1;
      else counts.unlocated += 1;
    }

    // §BOVEDA-WA-ACC_3 §3.1: los accesorios suman UNIDADES en los mismos contadores (`unlocated` no: no tienen ubicación individual).
    const accessoryItems = accessoryItemsOf(await loadAccessoryCustodyRows(this.prisma, userId));
    const accessories = accessoryCountsOf(accessoryItems);
    counts.total += accessories.total;
    counts.inDrawer += accessories.inDrawer;
    counts.pendingPlacement += accessories.pendingPlacement;
    counts.missing += accessories.missing;
    counts.inWithdrawal += accessories.inWithdrawal;

    const unassigned = await findUnassignedLines(this.prisma, { userId });
    let unassignedLines: UnassignedPaidLineDTO[] = [];
    if (unassigned.length > 0) {
      const oiRows = await this.prisma.orderItem.findMany({
        where: { id: { in: unassigned.map((l) => l.orderItemId) } },
        select: { id: true, finish: true, language: true, cardSnapshot: true, inventoryItem: { select: { cardId: true, productType: true, rawCondition: true, gradingCompany: true, gradeValue: true, sealedImageUrl: true, sealedProductName: true, sealedProduct: { select: { name: true, imageUrl: true } } } } },
      });
      const oiById = new Map(oiRows.map((r) => [r.id, r]));
      const cards = await this.prisma.card.findMany({
        where: { id: { in: [...new Set(oiRows.map((r) => r.inventoryItem?.cardId).filter((x): x is string => !!x))] } },
        select: { id: true, name: true, number: true, imageLargeUrl: true, imageSmallUrl: true, set: { select: { name: true, externalId: true, ptcgoCode: true, releaseDate: true, printedTotal: true } } },
      });
      const cardById = new Map(cards.map((c) => [c.id, c]));
      const remedies = this.remedy ? await this.remedy.previews(unassigned.map((l) => l.orderItemId), role) : new Map<string, RemedyPreview | null>();
      unassignedLines = unassigned.map((l) => {
        const oi = oiById.get(l.orderItemId);
        const f = readFrozenCardFacts(oi?.cardSnapshot ?? null);
        const c = oi?.inventoryItem?.cardId ? cardById.get(oi.inventoryItem.cardId) : undefined;
        const isSealedLine = (f.productType ?? oi?.inventoryItem?.productType ?? null) === 'sealed';
        // §BOVEDA-DETALLE BD-8: el sellado no tiene número ni código de colección (la carta ancla no es su número).
        const number = isSealedLine ? null : (f.number ?? c?.number ?? null);
        const parts = number !== null && number.trim() !== '' ? deriveNumberParts(number) : null; // UNA vez por línea (OS-3)
        return {
          orderId: l.orderId,
          orderNumber: l.orderNumber,
          orderItemId: l.orderItemId,
          folio: l.folio,
          state: l.fulfillmentFailedAt ? 'needs_attention' : 'unassigned',
          card: {
            name: f.name ?? c?.name ?? null,
            setName: f.setName ?? c?.set.name ?? null,
            setKey: c?.set.externalId ?? null,
            setCode: !isSealedLine && c?.set.ptcgoCode?.trim() ? c.set.ptcgoCode : null,
            imageLargeUrl: isSealedLine ? null : nullIfBlank(c?.imageLargeUrl),
            setPrintedTotal: isSealedLine ? null : printedTotalOf(c?.set.printedTotal),
            setReleaseDate: c?.set.releaseDate?.trim() ? c.set.releaseDate : null,
            number,
            numberSort: parts ? parts.numberSort : null,
            numberPrefix: parts ? parts.prefix : null,
            productType: f.productType ?? oi?.inventoryItem?.productType ?? null,
            rawCondition: f.rawCondition ?? oi?.inventoryItem?.rawCondition ?? null,
            gradingCompany: f.gradingCompany ?? oi?.inventoryItem?.gradingCompany ?? null,
            gradeValue: f.gradeValue ?? oi?.inventoryItem?.gradeValue ?? null,
          },
          finish: oi?.finish ?? null,
          language: oi?.language ?? null,
          imageUrl: oi?.inventoryItem ? adminLineImageUrl(oi.inventoryItem, c) : (c?.imageLargeUrl ?? c?.imageSmallUrl ?? null),
          fulfillmentFailedReason: l.fulfillmentFailedReason,
          fulfillmentFailedAt: l.fulfillmentFailedAt ? l.fulfillmentFailedAt.toISOString() : null,
          ...(this.remedy ? { remedy: remedies.get(l.orderItemId) ?? null } : {}),
        };
      });
      // §ORDEN-SET (CA 7, §2 bis) — misma regla que las demás pantallas; las claves ya vienen calculadas en cada línea.
      const key = (u: UnassignedPaidLineDTO) => {
        const { name, number, setKey, setReleaseDate, numberSort, numberPrefix } = u.card;
        return {
          inventoryItemId: u.orderItemId,
          folio: u.folio,
          card: { name: name ?? '', finish: u.finish ?? '', setKey, setReleaseDate, number, numberSort, numberPrefix, language: u.language },
        };
      };
      const keyed = unassignedLines.map((u) => ({ u, k: key(u) }));
      keyed.sort((x, y) => compareBySetThenNumber(x.k, y.k));
      unassignedLines = keyed.map((x) => x.u);
    }

    counts.needsAttention = unassigned.length; // TODAS las líneas pagadas sin asignar (fallidas + `unassigned`)

    return {
      unassignedLines,
      owner: { userId: user.id, name: customerDisplayName(user), email: customerEmailOrBlank(user.email, 'VaultPhysical.owner', user.id), phone: user.phone ?? null },
      drawer:
        drawers.length === 0
          ? { kind: 'none' }
          : drawers.length === 1
            ? { kind: 'single', location: drawers[0] }
            : { kind: 'multiple', locations: drawers },
      counts: { ...counts, accessories },
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      items: items.map(({ _placementCreatedAt, ...rest }) => rest),
      accessoryItems,
    };
  }
}

/**
 * ⭐ `physicalStateOf` — UNA función; gana la PRIMERA regla que aplica (§M4-VAULT.11):
 * 1. `missing` (su marca más reciente lo dice: si el operador dijo que no está, nada lo desmiente)
 * 2. `in_withdrawal` (retiro cobrado: `picking|guia|enviado`; `solicitado` no cuenta)
 * 3. `pending_placement` (su marca más reciente es de una colocación `pending`)
 * 4. `in_drawer` (`zone = customer_custody`)
 * 5. `unlocated` — sin ubicación ⇒ `no_location`; en `platform_stock` ⇒ `not_in_customer_drawer`.
 */
export function physicalStateOf(
  piece: { location: { id: string; label: string; zone: VaultZone } | null },
  mark:
    | {
        prepStatus: PreparationItemStatus;
        prepMarkedAt: Date | null;
        prepMarkedByUserId: string | null;
        placement: { id: string; status: string; preparedAt: Date | null };
      }
    | undefined,
  withdrawal: { shipmentId: string; status: 'picking' | 'guia' | 'enviado' } | undefined,
  markers: Map<string, string | null>,
): PhysicalState {
  if (mark && mark.prepStatus === 'missing') {
    const by = mark.prepMarkedByUserId as string;
    return {
      state: 'missing',
      placementId: mark.placement.id,
      markedAt: (mark.prepMarkedAt as Date).toISOString(),
      markedBy: { userId: by, name: markers.get(by) ?? null },
    };
  }
  if (withdrawal) {
    return { state: 'in_withdrawal', shipmentId: withdrawal.shipmentId, shipmentStatus: withdrawal.status };
  }
  if (mark && mark.placement.status === 'pending') {
    return {
      state: 'pending_placement',
      placementId: mark.placement.id,
      prepStatus: mark.prepStatus,
      prepared: mark.placement.preparedAt !== null,
    };
  }
  if (piece.location && piece.location.zone === 'customer_custody') {
    return {
      state: 'in_drawer',
      drawer: { id: piece.location.id, label: piece.location.label, zone: 'customer_custody' },
    };
  }
  return {
    state: 'unlocated',
    reason: piece.location === null ? 'no_location' : 'not_in_customer_drawer',
  };
}
