/**
 * Alta/actualización de un set nacido de TCGCSV, común a los dos importadores (promos y expansiones): llave `tcgcsv:<groupId>`,
 * grupo guardado y clave impresa = `abbreviation` del grupo solo si ningún otro set la usa (§BUSCADOR-CARTAS §3).
 */
import { Prisma } from '@prisma/client';
import { candidateSetKey } from './set-search-key.service';
import { tcgcsvSetExternalId } from './tcgcsv-card-name';

export async function upsertTcgcsvSet(
  tx: Prisma.TransactionClient,
  group: { groupId: number; abbreviation?: string | null },
  data: {
    create: Omit<Prisma.CardSetUncheckedCreateInput, 'externalId' | 'pptSetId' | 'tcgcsvGroupId' | 'ptcgoCode'>;
    update: Prisma.CardSetUncheckedUpdateInput;
    /** La clave impresa también se escribe al actualizar (si está libre). */
    keyOnUpdate?: boolean;
  },
): Promise<{ id: string }> {
  const externalId = tcgcsvSetExternalId(group.groupId);
  const key = candidateSetKey(group.abbreviation);
  const taken = key
    ? (await tx.cardSet.findFirst({ where: { ptcgoCode: { equals: key, mode: 'insensitive' }, NOT: { externalId } }, select: { id: true } })) != null
    : true;
  const code = key && !taken ? { ptcgoCode: key } : {};
  const stored = { pptSetId: String(group.groupId), tcgcsvGroupId: group.groupId };
  return tx.cardSet.upsert({
    where: { externalId },
    create: { ...code, ...stored, ...data.create, externalId },
    update: { ...(data.keyOnUpdate ? code : {}), ...stored, ...data.update },
    select: { id: true },
  });
}
