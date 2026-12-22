/**
 * vault-address.ts — §BOVEDA-DIRECCION (API_CONTRACT_BOVEDA_DIRECCION.md §2): comprar a bóveda exige UNA dirección utilizable en
 * la libreta del PROPIO comprador. Las reglas son las del retiro (`users/address-rules.ts`); aquí solo se elige la fila.
 * ⛔ Solo LEE: no guarda nada en el pedido (§3) y no la vuelve a mirar ni el webhook ni la liquidación.
 */
import { Prisma } from '@prisma/client';
import { BusinessException } from '../../common/business.exception';
import { addressMissing, assertAddressComplete, assertAddressRecipientName, recipientNameOf } from '../users/address-rules';

/**
 * Basta una utilizable (país MX, con destinatario y completa), sea o no la predeterminada. Sin ninguna, el `422` describe a la
 * candidata: la predeterminada MX; si no hay, la MX más reciente.
 */
export async function assertVaultPurchaseAddress(db: Pick<Prisma.TransactionClient, 'address'>, userId: string): Promise<void> {
  const rows = await db.address.findMany({
    where: { userId, country: 'MX' },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  });
  if (rows.some((a) => recipientNameOf(a) !== '' && addressMissing(a).length === 0)) return;
  if (rows.length === 0) {
    throw BusinessException.validation('ADDRESS_REQUIRED', 'Add an address to buy into the vault', { field: 'address' });
  }
  assertAddressRecipientName(rows[0]);
  assertAddressComplete(rows[0]);
}
