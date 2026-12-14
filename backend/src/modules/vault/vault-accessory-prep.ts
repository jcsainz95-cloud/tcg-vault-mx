/**
 * vault-accessory-prep.ts — los ACCESORIOS en la colocación de bóveda (docs/API_CONTRACT_BOVEDA_WA_ACC.md §2.4).
 *
 * - `VaultAccessoryPrepItemDTO`: lo que la tarjeta de colocación muestra por cada fila de custodia (suelto o COMPONENTE de un
 *   paquete). El importe del reembolso del faltante lo calcula el SERVIDOR con el MISMO cuerpo que el plan de `confirm`
 *   (`itemMissingRefundComponents(order, k × P)`), ⛔ la pantalla no calcula.
 * - `ACCESSORY_PREP_ITEM_INCLUDE`: el `include` de una consulta por colocación (⛔ N+1).
 * - `missingRefundPlan`: el plan de reembolsos de los faltantes (un cuerpo para la vista y para `confirm`).
 *
 * 💰 `unitPriceCents` del renglón ES lo cobrado (ya descontada la rebaja, `unitDiscountCents` solo la documenta): el reembolso
 * del faltante es `k × unitPriceCents`. (El contrato §2.4 escribe `unitPriceCents − unitDiscountCents`: restarla otra vez
 * reembolsaría de MENOS con un código aplicado; se sigue el código y el §AC.9, ver STATUS.)
 */
import { EnergyType, MissingReason, PreparationItemStatus, Prisma } from '@prisma/client';
import { itemMissingRefundComponents, RefundComponents } from '../../common/money';
import { AccessoryPhotoDTO, photoDTO } from '../accessories/accessory-dto';
import { AccessoryRefundOrderMoney, accessoryAmountByQtyCents, accessoryLineNameOf } from '../orders/accessory-lines-view';

export const ACCESSORY_PREP_ITEM_INCLUDE = {
  accessory: { select: { id: true, name: true, category: true, energyType: true, photoVersion: true } },
  orderAccessoryLine: {
    select: { id: true, kind: true, quantity: true, unitPriceCents: true, unitDiscountCents: true, settledWithoutStock: true, deckName: true, refundedQty: true, snapshot: true },
  },
  bundleComponent: { select: { id: true, energyType: true } },
  refund: { select: { id: true, status: true, amountCents: true } },
} satisfies Prisma.VaultPlacementAccessoryItemInclude;

export type AccessoryPrepRow = Prisma.VaultPlacementAccessoryItemGetPayload<{ include: typeof ACCESSORY_PREP_ITEM_INCLUDE }>;

export interface VaultAccessoryPrepItemDTO {
  kind: 'accessory';
  /** Id de la fila de custodia (`VaultPlacementAccessoryItem`): el que viaja en `PATCH …/prep-items/:placementItemId`. */
  placementItemId: string;
  orderAccessoryLineId: string;
  /** `energy_bundle_component` ⇒ una de las energías de un paquete (el deck va en `deckName`). */
  lineKind: 'accessory' | 'energy_bundle_component';
  accessoryId: string;
  name: string;
  category: string;
  energyType: EnergyType | null;
  photo: AccessoryPhotoDTO | null;
  deckName: string | null;
  quantity: number;
  prepStatus: PreparationItemStatus;
  missingQty: number;
  missingReason: MissingReason | null;
  /** Liquidado tarde sin existencias (§AC.6 (4)): nace marcado `missing` y su reembolso es automático al colocar. */
  settledWithoutStock: boolean;
  /** Unidades HOY en el cajón del cliente (0 hasta confirmar la colocación). */
  custodyQty: number;
  /** `refund.amountByQtyCents[k − 1]` = lo que se reembolsa si faltan k (suelto). Paquete ⇒ `bundleRefundCents` (todo o nada). */
  refund: { amountByQtyCents: number[] } | null;
  bundleRefundCents: number | null;
  refunded: boolean;
}

export function toVaultAccessoryPrepItem(r: AccessoryPrepRow, order: AccessoryRefundOrderMoney): VaultAccessoryPrepItemDTO {
  const line = r.orderAccessoryLine;
  const isComponent = r.bundleComponentId !== null;
  const bundleRefund = isComponent ? itemMissingRefundComponents(order, line.unitPriceCents).amountCents : null;
  return {
    kind: 'accessory',
    placementItemId: r.id,
    orderAccessoryLineId: r.orderAccessoryLineId,
    lineKind: isComponent ? 'energy_bundle_component' : 'accessory',
    accessoryId: r.accessoryId,
    name: isComponent ? r.accessory.name : accessoryLineNameOf({ kind: 'accessory', snapshot: line.snapshot, deckName: null }) || r.accessory.name,
    category: r.accessory.category,
    energyType: r.accessory.energyType,
    photo: r.accessory.photoVersion ? photoDTO(r.accessory.id, r.accessory.photoVersion) : null,
    deckName: isComponent ? line.deckName : null,
    quantity: r.quantity,
    prepStatus: r.prepStatus,
    missingQty: r.missingQty,
    missingReason: r.missingReason,
    settledWithoutStock: line.settledWithoutStock,
    custodyQty: r.custodyQty,
    refund: isComponent ? null : { amountByQtyCents: accessoryAmountByQtyCents(order, line.unitPriceCents, r.quantity) },
    bundleRefundCents: bundleRefund,
    refunded: r.refund !== null && r.refund.status !== 'failed',
  };
}

export interface MissingRefundPlanRow {
  itemId: string;
  orderAccessoryLineId: string;
  idempotencyKey: string;
  accessoryQty: number;
  missingReason: MissingReason;
  components: RefundComponents;
}

/**
 * Los reembolsos del faltante al CONFIRMAR (§2.4), uno por fila `missing` sin reembolso:
 *  - suelto: `vacc-missing:<itemId>:<missingQty>`, importe `itemMissingRefundComponents(order, missingQty × P)`;
 *  - paquete (todo o nada, P-AC-3): cuando TODOS los componentes de su renglón están `missing` por entero, UNA fila
 *    `vacc-missing:<lineId>:bundle` por el precio del paquete, ligada al primer componente. Con faltante PARCIAL del paquete,
 *    `bundlePartial` lista el renglón (el preparado lo rechaza antes, `BUNDLE_PARTIAL_MISSING`).
 */
export function missingRefundPlan(rows: readonly AccessoryPrepRow[], order: AccessoryRefundOrderMoney): { rows: MissingRefundPlanRow[]; bundlePartial: string[] } {
  const out: MissingRefundPlanRow[] = [];
  const bundlePartial: string[] = [];
  const byLine = new Map<string, AccessoryPrepRow[]>();
  for (const r of rows) {
    if (r.bundleComponentId !== null) {
      byLine.set(r.orderAccessoryLineId, [...(byLine.get(r.orderAccessoryLineId) ?? []), r]);
      continue;
    }
    if (r.prepStatus !== 'missing' || r.refund) continue;
    out.push({
      itemId: r.id,
      orderAccessoryLineId: r.orderAccessoryLineId,
      idempotencyKey: `vacc-missing:${r.id}:${r.missingQty}`,
      accessoryQty: r.missingQty,
      missingReason: r.missingReason as MissingReason,
      components: itemMissingRefundComponents(order, r.missingQty * r.orderAccessoryLine.unitPriceCents),
    });
  }
  for (const [lineId, comps] of byLine) {
    const missing = comps.filter((c) => c.prepStatus === 'missing');
    if (missing.length === 0) continue;
    const whole = missing.length === comps.length && comps.every((c) => c.missingQty === c.quantity);
    if (!whole) {
      bundlePartial.push(lineId);
      continue;
    }
    if (comps.some((c) => c.refund)) continue;
    const first = [...comps].sort((a, b) => (a.id < b.id ? -1 : 1))[0];
    out.push({
      itemId: first.id,
      orderAccessoryLineId: lineId,
      idempotencyKey: `vacc-missing:${lineId}:bundle`,
      accessoryQty: 1,
      missingReason: first.missingReason as MissingReason,
      components: itemMissingRefundComponents(order, first.orderAccessoryLine.unitPriceCents),
    });
  }
  return { rows: out, bundlePartial };
}
