import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { OrderRetryTokenService } from './order-retry-token.service';
import { readFrozenCardFacts } from './order-item-card';

export interface RetryLineDTO {
  /** Id de la pieza (`kind='piece'`) o del accesorio (`kind='accessory'`): lo que el carrito del front guarda. */
  productRef: string;
  kind: 'piece' | 'accessory';
  name: string;
  qty: number;
  available: boolean;
  availableQty: number;
}

/**
 * §PEDIDOS-FALLIDOS §5 — `POST /orders/retry/resolve`. Devuelve SOLO líneas (nombre, cantidad, disponibilidad AHORA):
 * ⛔ sin precios, sin correo, sin dirección, sin `orderId`. Token inválido/vencido/falsificado/de un pedido que ya no es
 * `failed` ⇒ el MISMO `404` genérico (sin oráculo). No reanuda el pedido viejo ni su PaymentIntent.
 */
@Injectable()
export class OrderRetryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: OrderRetryTokenService,
  ) {}

  async resolve(token: unknown, now: Date = new Date()): Promise<{ items: RetryLineDTO[] }> {
    const orderId = this.tokens.verify(token, now);
    if (!orderId) throw BusinessException.notFound();
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        status: true,
        items: { select: { inventoryItemId: true, cardSnapshot: true } },
        accessoryLines: { where: { kind: 'accessory', accessoryId: { not: null } }, select: { accessoryId: true, quantity: true, snapshot: true } },
      },
    });
    if (!order || order.status !== 'failed') throw BusinessException.notFound();

    const pieces = await this.prisma.inventoryItem.findMany({
      where: { id: { in: order.items.map((i) => i.inventoryItemId) } },
      select: { id: true, status: true, ownerType: true },
    });
    const pieceById = new Map(pieces.map((p) => [p.id, p]));
    const accessories = await this.prisma.accessory.findMany({
      where: { id: { in: order.accessoryLines.map((a) => a.accessoryId as string) } },
      select: { id: true, active: true, stockQty: true, reservedQty: true },
    });
    const accById = new Map(accessories.map((a) => [a.id, a]));

    const items: RetryLineDTO[] = [];
    for (const oi of order.items) {
      const facts = readFrozenCardFacts(oi.cardSnapshot as never);
      const p = pieceById.get(oi.inventoryItemId);
      // Mismo predicado que `OrdersService.isSellable` (plataforma + listed|in_stock).
      const ok = !!p && p.ownerType === 'platform' && (p.status === 'listed' || p.status === 'in_stock');
      items.push({
        productRef: oi.inventoryItemId,
        kind: 'piece',
        name: facts.sealedProductName ?? facts.name ?? '',
        qty: 1,
        available: ok,
        availableQty: ok ? 1 : 0,
      });
    }
    for (const al of order.accessoryLines) {
      const a = accById.get(al.accessoryId as string);
      const free = a && a.active ? Math.max(0, a.stockQty - a.reservedQty) : 0;
      items.push({
        productRef: al.accessoryId as string,
        kind: 'accessory',
        name: String((al.snapshot as { name?: unknown } | null)?.name ?? ''),
        qty: al.quantity,
        available: free > 0,
        availableQty: Math.min(free, al.quantity),
      });
    }
    return { items };
  }
}
