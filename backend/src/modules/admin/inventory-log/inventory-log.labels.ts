/**
 * §BITACORA §3 — etiquetas del archivo (siempre en español). ⭐ `Record` EXHAUSTIVO por enum: un valor nuevo sin etiqueta rompe el build.
 * Las de estado de pieza, envío, acabado, idioma y condición son las del panel; movimiento, pedido y pestaña son las del contrato.
 */
import type {
  CardLanguage,
  Finish,
  InventoryStatus,
  MovementReason,
  OrderStatus,
  OwnerType,
  PriceConvention,
  Role,
  SealedCondition,
  SellRequestStatus,
  ShipmentStatus,
  SupplyPurchaseStatus,
} from '@prisma/client';

export const FINISH_LABEL: Record<Finish, string> = {
  normal: 'Normal',
  reverse_holo: 'Reverse Holo',
  holofoil: 'Holofoil',
  first_edition_holofoil: '1st Edition',
  first_edition: '1st Edition (no holo)',
};

export const LANGUAGE_LABEL: Record<CardLanguage, string> = { en: 'Inglés', es: 'Español' };

export const SEALED_CONDITION_LABEL: Record<SealedCondition, string> = { mint: 'Como nueva', minor_box_damage: 'Detalle menor en caja' };

export const OWNER_LABEL: Record<OwnerType, string> = { platform: 'Tienda', customer: 'Cliente' };

export const INVENTORY_STATUS_LABEL: Record<InventoryStatus, string> = {
  in_stock: 'En stock',
  listed: 'Listada',
  reserved: 'Reservada',
  in_custody: 'En bóveda',
  picking: 'En picking',
  shipped: 'Enviada',
  delivered: 'Entregada',
  lost: 'Pérdida',
  damaged: 'Dañada',
  withdrawn: 'Retirada',
};

export const MOVEMENT_LABEL: Record<MovementReason, string> = {
  alta: 'Alta',
  move: 'Cambio de lugar',
  sale: 'Venta (salida de envío)',
  settle: 'Venta cobrada',
  chargeback_return: 'Regresó por contracargo',
  withdrawal: 'Retiro de bóveda',
  lost: 'Perdida',
  damaged: 'Dañada',
  buylist_convert: 'Entró por compra a cliente',
  adjustment: 'Ajuste de inventario',
  replacement: 'Reposición',
  refund_return: 'Regresó por reembolso',
  refund_release: 'Liberada por reembolso',
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending: 'pendiente',
  settled: 'pagado',
  failed: 'no pagado',
  refunded: 'reembolsado',
  chargeback: 'contracargo',
};

/** Lo que acompaña al precio de la línea: en `IVA_EXCLUSIVE` el importe no lleva el IVA dentro. */
export const PRICE_TAX_SUFFIX: Record<PriceConvention, string> = { IVA_INCLUSIVE: '', IVA_EXCLUSIVE: ' + IVA' };

export const SHIPMENT_STATUS_LABEL: Record<ShipmentStatus, string> = {
  solicitado: 'Solicitado',
  picking: 'En preparación',
  guia: 'Guía generada',
  enviado: 'En tránsito',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

/** Pestaña de «Compras a clientes» (espejo de `M5_STATUS_TAB` del panel) y el estado entre paréntesis. */
export const SELL_REQUEST_WHERE: Record<SellRequestStatus, { tab: string; status: string }> = {
  cotizada: { tab: 'Por ofertar', status: 'cotizada' },
  ofertada: { tab: 'Con el vendedor', status: 'ofertada' },
  aceptada: { tab: 'Con el vendedor', status: 'aceptada' },
  en_transito: { tab: 'Con el vendedor', status: 'en tránsito' },
  recibida: { tab: 'Verificando', status: 'recibida' },
  verificacion: { tab: 'Verificando', status: 'en verificación' },
  aprobada: { tab: 'Por pagar', status: 'aprobada' },
  pagada: { tab: 'Cerradas', status: 'pagada' },
  rechazada: { tab: 'Cerradas', status: 'rechazada' },
  abandonada: { tab: 'Cerradas', status: 'abandonada' },
  expirada: { tab: 'Cerradas', status: 'expirada' },
};

export const SUPPLY_STATUS_LABEL: Record<SupplyPurchaseStatus, string> = {
  agreed: 'Acordado: por entregar',
  collected: 'Recibido: en revisión',
  verified: 'Revisado: pago pendiente',
  paid: 'Pagado',
  cancelled: 'Cancelado',
};

/** `Quién` de quien no es personal sale sin nombre; `Rol` del personal. */
export const ROLE_LABEL: Record<Role, { role: string; showName: boolean }> = {
  super_admin: { role: 'Súper-admin', showName: true },
  vault_operator: { role: 'Operador', showName: true },
  customer: { role: 'Cliente', showName: false },
  supplier: { role: 'Tienda aliada', showName: false },
};
