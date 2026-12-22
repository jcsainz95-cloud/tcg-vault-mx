/**
 * §BOVEDA-DIRECCION — siembra de UNA dirección utilizable para quien compra a bóveda en una prueba: `POST /checkout/session`
 * la exige (`422 ADDRESS_REQUIRED`). Propiedad: backend. Idempotente (hay compradores que sobreviven entre corridas). Los datos
 * son los de `test/helpers/usable-address.ts` (sintéticos).
 */
import { PrismaClient } from '@prisma/client';
import { USABLE_ADDRESS_FIELDS } from '../../helpers/usable-address';

export async function seedUsableAddress(prisma: PrismaClient, userId: string): Promise<string> {
  const { recipientName, line1 } = USABLE_ADDRESS_FIELDS;
  const existing = await prisma.address.findFirst({ where: { userId, recipientName, line1 } });
  if (existing) return existing.id;
  return (await prisma.address.create({ data: { userId, ...USABLE_ADDRESS_FIELDS } })).id;
}
