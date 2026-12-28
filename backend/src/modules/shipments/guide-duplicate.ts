/**
 * guide-duplicate.ts — §RASTREO-GUIAS-FUERA §4 «Número repetido» (RGF-S2). El mismo número en otro envío no `cancelado`
 * (de cualquier origen, clase o estado, sin mirar la paquetería) ⇒ la guía hecha fuera NO aplica nada. Excepción «misma
 * caja». Se calcula cada vez (derivado): no guarda nada. ⛔ Ante la duda, es repetido.
 */
import type { Prisma } from '@prisma/client';
import { LabelSubjectRow, isOutbound } from './label-subject';

const HOUR = 3_600_000;
/** «Misma caja»: las capturas de todas, dentro de estas horas. */
const SAME_BOX_MS = 24 * HOUR;

/**
 * Lo que no distingue un número: espacios (también los duros y de ancho cero) y guiones de cualquier forma. Es la MISMA
 * clase para el número que se busca y para los guardados (se le pasa al motor como parámetro).
 */
const SEPARATORS = '[\\s\u00a0\u1680\u2000-\u200d\u2010-\u2015\u2028\u2029\u202f\u205f\u2212\u3000\ufeff-]+';
const SEPARATORS_JS = /[\s\u00a0\u1680\u2000-\u200d\u2010-\u2015\u2028\u2029\u202f\u205f\u2212\u3000\ufeff-]+/g;

interface Holder {
  id: string;
  folio: string;
  kind: LabelSubjectRow['kind'];
  userId: string | null;
  guestEmail: string | null;
  addressSnapshot: unknown;
  labelCapturedAt: Date | null;
}

function plain(v: unknown): string {
  return typeof v === 'string'
    ? v
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
    : '';
}

/** Mismo CP, calle y número (`line1` y `line2`). Sin CP o sin calle no se puede afirmar. */
function addressKey(snapshot: unknown): string | null {
  const a = (snapshot ?? {}) as Record<string, unknown>;
  const cp = plain(a.postalCode);
  const line1 = plain(a.line1);
  return cp && line1 ? `${cp}|${line1}|${plain(a.line2)}` : null;
}

/** Mismo `userId`, o dos pedidos de invitado con el mismo correo. */
function ownerKey(h: Holder): string | null {
  if (h.userId) return `u:${h.userId}`;
  const mail = h.guestEmail?.trim().toLowerCase();
  return mail ? `g:${mail}` : null;
}

function sameBox(group: readonly Holder[]): boolean {
  const owner = ownerKey(group[0]);
  const address = addressKey(group[0].addressSnapshot);
  if (!owner || !address) return false;
  const times: number[] = [];
  for (const h of group) {
    if (!isOutbound(h) || ownerKey(h) !== owner || addressKey(h.addressSnapshot) !== address || !h.labelCapturedAt) return false;
    times.push(h.labelCapturedAt.getTime());
  }
  return Math.max(...times) - Math.min(...times) <= SAME_BOX_MS;
}

/**
 * El folio de otro envío con el número de `shipmentId` cuando eso impide seguirlo; `null` si no está repetido (o es
 * «misma caja»). Lee con `db` (bajo el candado, la transacción). Texto fijo; el número viaja como parámetro.
 */
export async function duplicateGuide(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  shipmentId: string,
  trackingNumber: string | null,
): Promise<{ folio: string } | null> {
  const wanted = (trackingNumber ?? '').replace(SEPARATORS_JS, '').toUpperCase();
  if (!wanted) return null;
  const group = await db.$queryRaw<Holder[]>`
    SELECT s."id", s."folio", s."kind"::text AS "kind", COALESCE(s."userId", o."userId") AS "userId", o."guestEmail",
           s."addressSnapshot", s."labelCapturedAt"
    FROM "ShipmentRequest" s LEFT JOIN "Order" o ON o."id" = s."orderId"
    WHERE s."status"::text <> 'cancelado' AND upper(regexp_replace(s."trackingNumber", ${SEPARATORS}, '', 'g')) = ${wanted}
    ORDER BY s."requestedAt", s."id"`;
  if (!Array.isArray(group)) return null;
  const other = group.find((h) => h.id !== shipmentId);
  if (!other || sameBox(group)) return null;
  return { folio: other.folio };
}
