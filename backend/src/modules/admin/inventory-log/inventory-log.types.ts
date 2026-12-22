import type {
  CardLanguage,
  Finish,
  GradingCompany,
  InventoryStatus,
  MovementReason,
  OrderFailureReason,
  OrderStatus,
  OwnerType,
  PriceConvention,
  ProductType,
  RawCondition,
  Role,
  SealedCondition,
  SellRequestStatus,
  ShipmentStatus,
  SupplyPurchaseStatus,
} from '@prisma/client';

export interface LogItem {
  id: string;
  folio: string;
  productType: ProductType;
  rawCondition: RawCondition | null;
  sealedCondition: SealedCondition | null;
  gradingCompany: GradingCompany | null;
  gradeValue: string | null;
  finish: Finish;
  language: CardLanguage;
  ownerType: OwnerType;
  status: InventoryStatus;
  createdAt: Date;
  source: string | null;
  sourceSellRequestItemId: string | null;
  supplyPurchaseId: string | null;
  sealedProductName: string | null;
  card: { name: string; number: string; set: { name: string } };
  sealedProduct: { name: string; set: { name: string } } | null;
  location: { label: string } | null;
}

export interface LogMovement {
  itemId: string;
  createdAt: Date;
  reason: MovementReason;
  fromStatus: InventoryStatus | null;
  toStatus: InventoryStatus | null;
  fromLocationId: string | null;
  toLocationId: string | null;
  actorUserId: string | null;
}

export interface LogOrderLine {
  inventoryItemId: string;
  replacedInventoryItemId: string | null;
  unitPriceCents: number;
  order: { orderNumber: string | null; status: OrderStatus; failureReason?: OrderFailureReason | null; createdAt: Date; settledAt: Date | null; priceConvention: PriceConvention };
}

export interface InventoryLogData {
  items: LogItem[];
  /** TODOS los movimientos de `items` (el alta y su autor no dependen del rango). */
  movements: LogMovement[];
  /** Cajones citados por `from/toLocationId` (sin relación Prisma en esos campos). */
  locations: { id: string; label: string }[];
  /** `[gte, lt)` sobre la fecha del movimiento (o del alta, si la pieza no tiene movimientos). */
  range?: { gte: Date; lt: Date };
  sellLines: { id: string; sellRequestId: string; sellRequest: { status: SellRequestStatus } }[];
  purchases: { id: string; status: SupplyPurchaseStatus }[];
  orderLines: LogOrderLine[];
  shipmentLines: { inventoryItemId: string; shipmentRequest: { folio: string; status: ShipmentStatus; requestedAt: Date } }[];
  users: { id: string; name: string; role: Role }[];
}
