import { Prisma } from '@prisma/client';

/** La colocación de bóveda / el envío de ESTE pedido reflejan las piezas que ahora respaldan cada línea asignada. */
export async function syncFulfillmentRows(
  tx: Prisma.TransactionClient,
  order: { id: string; fulfillmentMode: 'vault' | 'direct_ship'; settledAt: Date | null },
  assigned: { orderItemId: string; inventoryItemId: string }[],
  attention: string[] = [],
): Promise<void> {
  if (order.fulfillmentMode === 'vault' && attention.length > 0) {
    // Una línea «requiere atención» ⇒ no hay pieza que colocar: sale de «Para bóveda» (solo si nadie la ha marcado ni tiene caso).
    await tx.vaultPlacementItem.deleteMany({ where: { orderItemId: { in: attention }, prepStatus: 'pending', replacementCase: null } });
    const placement = await tx.vaultPlacement.findUnique({ where: { orderId: order.id }, select: { id: true, status: true, preparedAt: true, _count: { select: { items: true } } } });
    if (placement && placement._count.items === 0 && placement.status === 'pending' && placement.preparedAt === null) {
      await tx.vaultPlacement.delete({ where: { id: placement.id } });
    }
  }
  if (assigned.length === 0) return;
  if (order.fulfillmentMode === 'vault') {
    await tx.vaultPlacement.createMany({ data: [{ orderId: order.id, createdAt: order.settledAt ?? new Date() }], skipDuplicates: true });
    const { id: placementId } = await tx.vaultPlacement.findUniqueOrThrow({ where: { orderId: order.id }, select: { id: true } });
    await tx.vaultPlacementItem.createMany({
      data: assigned.map((a) => ({ placementId, orderItemId: a.orderItemId, inventoryItemId: a.inventoryItemId })),
      skipDuplicates: true,
    });
    for (const a of assigned) {
      await tx.vaultPlacementItem.updateMany({ where: { orderItemId: a.orderItemId }, data: { inventoryItemId: a.inventoryItemId } });
    }
    return;
  }
  const shipment = await tx.shipmentRequest.findFirst({ where: { orderId: order.id, status: { not: 'cancelado' } }, select: { id: true } });
  if (!shipment) return;
  for (const a of assigned) {
    const has = await tx.shipmentItem.count({ where: { shipmentRequestId: shipment.id, inventoryItemId: a.inventoryItemId } });
    if (has === 0) await tx.shipmentItem.create({ data: { shipmentRequestId: shipment.id, inventoryItemId: a.inventoryItemId } });
  }
}
