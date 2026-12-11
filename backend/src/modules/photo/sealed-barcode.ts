import { Logger } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

/**
 * sealed-barcode.ts — §FOTO FT-19/FT-20. Escritura/lectura de `SealedBarcode` (UPC → producto sellado), sin trabajo manual:
 *  (1) el job diario de TCGCSV guarda el UPC de cada producto que lo traiga (`source='tcgcsv'`);
 *  (2) autoaprendizaje: la pieza confirmada tras una lectura por IA con `barcode` guarda `upc → producto` (`source='learned'`);
 *  (3) un UPC que ya apunta a OTRO producto ⇒ la fila nueva queda en CUARENTENA (`quarantined=true`, no se usa) y se registra.
 * Función pura sobre un cliente Prisma (o transacción); sin estado.
 */
type Db = Pick<PrismaClient, 'sealedBarcode'> | Prisma.TransactionClient;

const logger = new Logger('SealedBarcode');

export const UPC_RE = /^\d{8,14}$/;

/** TCGplayer a veces trae UPC con espacios/guiones o ceros de más: se deja solo dígitos. */
export function normalizeUpc(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const d = String(raw).replace(/\D/g, '');
  return UPC_RE.test(d) ? d : null;
}

export type RecordOutcome = 'created' | 'exists' | 'quarantined' | 'invalid';

export async function recordSealedBarcode(
  db: Db,
  p: { upc: unknown; sealedProductId: string; source: 'tcgcsv' | 'learned' },
): Promise<RecordOutcome> {
  const upc = normalizeUpc(p.upc);
  if (!upc) return 'invalid';
  const decide = async (): Promise<RecordOutcome> => {
    const active = await db.sealedBarcode.findFirst({ where: { upc, quarantined: false } });
    if (active) {
      if (active.sealedProductId === p.sealedProductId) return 'exists';
      // FO-S1: el UPC oficial de TCGCSV manda sobre uno aprendido por personal: la fila aprendida pasa a cuarentena y la oficial queda activa.
      if (p.source === 'tcgcsv' && active.source === 'learned') {
        await db.sealedBarcode.update({ where: { id: active.id }, data: { quarantined: true } });
        const own = await db.sealedBarcode.findFirst({ where: { upc, sealedProductId: p.sealedProductId, quarantined: true } });
        if (own) await db.sealedBarcode.update({ where: { id: own.id }, data: { quarantined: false, source: 'tcgcsv' } });
        else await db.sealedBarcode.create({ data: { upc, sealedProductId: p.sealedProductId, source: 'tcgcsv' } });
        logger.warn(`UPC ${upc}: el oficial de TCGCSV (${p.sealedProductId}) reemplaza al aprendido de ${active.sealedProductId}, que queda en cuarentena`);
        return 'created';
      }
      const dup = await db.sealedBarcode.findFirst({ where: { upc, sealedProductId: p.sealedProductId, quarantined: true } });
      if (!dup) await db.sealedBarcode.create({ data: { upc, sealedProductId: p.sealedProductId, source: p.source, quarantined: true } });
      logger.warn(`UPC ${upc} ya apunta a otro producto: la fila de ${p.sealedProductId} (${p.source}) queda en cuarentena`);
      return 'quarantined';
    }
    await db.sealedBarcode.create({ data: { upc, sealedProductId: p.sealedProductId, source: p.source } });
    return 'created';
  };
  try {
    return await decide();
  } catch (e) {
    // Carrera: otra corrida insertó el mismo UPC activo entre el findFirst y el create (índice parcial único) ⇒ se reevalúa una vez.
    if ((e as { code?: string })?.code === 'P2002') return decide();
    throw e;
  }
}

/** Producto del UPC (solo filas NO en cuarentena; el producto debe seguir activo). */
export async function lookupSealedBarcode(db: Db, upcRaw: string): Promise<{ sealedProductId: string } | null> {
  const upc = normalizeUpc(upcRaw);
  if (!upc) return null;
  const row = await db.sealedBarcode.findFirst({ where: { upc, quarantined: false, sealedProduct: { active: true } } });
  return row ? { sealedProductId: row.sealedProductId } : null;
}
