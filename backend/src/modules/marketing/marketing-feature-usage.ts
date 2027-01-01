/**
 * marketing-feature-usage.ts — tabla c10 «Uso de funciones» (`docs/API_CONTRACT_USO_FUNCIONES.md`). Solo lectura.
 * Cuatro filas, cuatro poblaciones distintas: no se suman ni se cruzan, sin «Otros».
 *
 * ⛔ El correo y los ids solo se usan para contar en memoria: no se publican ni se registran.
 */
import type { PrismaService } from '../../prisma/prisma.service';
import { mxRange } from '../sales-analytics/sales-period';
import { toMexicoCityDateKey } from '../../common/business-days';
import { OUTBOUND_ONLY } from '../shipments/label-subject';
import { weeksTouchingMonth, type DayRange, type MarketingPeriod } from './marketing-period';
import { SMALL_CELL_HIDDEN, SMALL_CELL_SENTINEL, SMALL_CELL_THRESHOLD, type CellPrivacy } from './small-cells';
import type { AggTable, Cell } from './marketing-aggregates.types';

export const C10_PASTE = 'Pegaron una lista de cartas';
export const C10_WISH = 'Pidieron aviso de una carta (lista de deseos)';
export const C10_SEALED = 'Pidieron aviso de un producto sellado';
export const C10_PICKUP = 'Recogieron en persona';
export const C10_NO_PEOPLE = 'No se mide';
export const C10_NOT_MEASURED = 'No medido';
/** §5 (USO-S1): las altas totales de deseos menos las filas visibles de d3 despejan celdas «< 5» ⇒ solo en `exact`. */
export const C10_OWNER_ONLY = 'Solo panel del dueño';

const NOTES = [
  'Cada renglón se cuenta aparte: una misma persona puede estar en varios; no se suman.',
  'Lista de deseos: lo que el cliente quitó o ya compró, y las cuentas borradas, dejan de contar; una semana pasada puede bajar.',
  'Sellado: se cuenta por correo. Repetir un aviso que sigue pendiente no cuenta; las cuentas borradas y los duplicados que la tienda limpia desaparecen.',
  'En persona: envíos y retiros de bóveda marcados «entregado en persona», por fecha de entrega. No es «Recogida en persona» de la tabla por estado.',
  'Listas pegadas: veces que la página dio resultado, sin saber quién; incluye repeticiones y pruebas del equipo; robots fuera.',
];
export const C10_SMALL_NOTE = `Con menos de ${SMALL_CELL_THRESHOLD} personas el renglón sale «< ${SMALL_CELL_THRESHOLD}» y sus veces se ocultan (§5.2). Las veces de lista de deseos solo se ven en el panel del dueño.`;

type PeopleRow = 'wish' | 'sealed' | 'pickup';
interface Usage {
  people: number;
  times: number;
}

/** Envío saliente recogido en mano (§3): lo que se recogió, no lo que se iba a recoger (⛔ no `isPickupShipment`). */
const PICKED_UP = { status: 'entregado', labelSource: 'in_person' } as const;

const fromGroups = (groups: { _count: { _all: number } }[]): Usage => ({
  people: groups.length,
  times: groups.reduce((n, g) => n + g._count._all, 0),
});

async function wishUsage(prisma: PrismaService, p: DayRange): Promise<Usage> {
  const groups = await prisma.wishlistItem.groupBy({ by: ['userId'], where: { createdAt: mxRange(p.from, p.to) }, _count: { _all: true } });
  return fromGroups(groups);
}

async function sealedUsage(prisma: PrismaService, p: DayRange): Promise<Usage> {
  const groups = await prisma.sealedRestockSubscription.groupBy({ by: ['email'], where: { createdAt: mxRange(p.from, p.to) }, _count: { _all: true } });
  return fromGroups(groups);
}

async function pickupUsage(prisma: PrismaService, p: DayRange): Promise<Usage> {
  const rows = await prisma.shipmentRequest.findMany({
    where: { ...OUTBOUND_ONLY, ...PICKED_UP, deliveredAt: mxRange(p.from, p.to) },
    select: {
      id: true,
      userId: true,
      orderId: true,
      user: { select: { email: true } },
      order: { select: { userId: true, guestEmail: true, user: { select: { email: true } } } },
    },
  });
  // Persona: correo de la cuenta (la del envío; si no, la del pedido); si no, correo de invitado; si no, el id que haya.
  const people = new Set(
    rows.map((s) => {
      const email = s.user?.email ?? s.order?.user?.email ?? s.order?.guestEmail;
      if (email) return `e:${email.trim().toLowerCase()}`;
      const userId = s.userId ?? s.order?.userId;
      if (userId) return `u:${userId}`;
      return s.orderId ? `o:${s.orderId}` : `s:${s.id}`;
    }),
  );
  return { people: people.size, times: rows.length };
}

const USAGE: Record<PeopleRow, (prisma: PrismaService, p: DayRange) => Promise<Usage>> = { wish: wishUsage, sealed: sealedUsage, pickup: pickupUsage };

const dayRange = (p: DayRange): { gte: Date; lte: Date } => ({ gte: new Date(`${p.from}T00:00:00.000Z`), lte: new Date(`${p.to}T00:00:00.000Z`) });

/** Primer dato de cada fila (día CDMX), derivado de la base; `null` ⇒ la fila no tiene ningún dato. */
async function firstDays(prisma: PrismaService): Promise<Record<PeopleRow | 'paste', string | null>> {
  const [paste, wish, sealed, pickup] = await Promise.all([
    prisma.listPasteDailyCount.aggregate({ _min: { day: true } }),
    prisma.wishlistItem.aggregate({ _min: { createdAt: true } }),
    prisma.sealedRestockSubscription.aggregate({ _min: { createdAt: true } }),
    prisma.shipmentRequest.aggregate({ where: { ...OUTBOUND_ONLY, ...PICKED_UP }, _min: { deliveredAt: true } }),
  ]);
  const mx = (d: Date | null): string | null => (d ? toMexicoCityDateKey(d) : null);
  return {
    // `day` es `@db.Date` (medianoche UTC): ya es el día CDMX, no se convierte.
    paste: paste._min.day ? paste._min.day.toISOString().slice(0, 10) : null,
    wish: mx(wish._min.createdAt),
    sealed: mx(sealed._min.createdAt),
    pickup: mx(pickup._min.deliveredAt),
  };
}

const small = (n: number): boolean => n > 0 && n < SMALL_CELL_THRESHOLD;
const ddmmyyyy = (ymd: string): string => ymd.split('-').reverse().join('/');

/**
 * @param exactNote nota del régimen exacto (la del resto del panel).
 */
export async function c10FeatureUsage(prisma: PrismaService, period: MarketingPeriod, privacy: CellPrivacy, exactNote: string): Promise<AggTable> {
  const first = await firstDays(prisma);
  /** El periodo terminó antes del primer dato de la fila (o aún no hay ninguno). */
  const notMeasured = (row: PeopleRow | 'paste'): boolean => first[row] === null || period.to < (first[row] as string);

  const pasted = notMeasured('paste')
    ? null
    : ((await prisma.listPasteDailyCount.aggregate({ where: { day: dayRange(period) }, _sum: { count: true } }))._sum.count ?? 0);

  const peopleRow = async (row: PeopleRow, label: string): Promise<{ funcion: string; personas: Cell; veces: Cell }> => {
    if (notMeasured(row)) return { funcion: label, personas: C10_NOT_MEASURED, veces: C10_NOT_MEASURED };
    const u = await USAGE[row](prisma, period);
    if (privacy !== 'exact') {
      // Deseos: el texto fijo no depende de la cifra (0, «< 5», mes oculto o ≥ 5).
      const hiddenTimes: Cell = row === 'wish' ? C10_OWNER_ONLY : SMALL_CELL_HIDDEN;
      if (small(u.people)) return { funcion: label, personas: SMALL_CELL_SENTINEL, veces: hiddenTimes };
      // §MKT.G.10: oculta en alguna semana que toca el mes ⇒ oculta en el mes.
      if (period.kind === 'month') {
        for (const week of weeksTouchingMonth(period)) {
          if (small((await USAGE[row](prisma, week)).people)) return { funcion: label, personas: SMALL_CELL_HIDDEN, veces: hiddenTimes };
        }
      }
      if (row === 'wish') return { funcion: label, personas: u.people, veces: C10_OWNER_ONLY };
    }
    return { funcion: label, personas: u.people, veces: u.times };
  };

  const rows = [
    { funcion: C10_PASTE, personas: C10_NO_PEOPLE as Cell, veces: (pasted ?? C10_NOT_MEASURED) as Cell },
    await peopleRow('wish', C10_WISH),
    await peopleRow('sealed', C10_SEALED),
    await peopleRow('pickup', C10_PICKUP),
  ];
  const startsHere = first.paste !== null && first.paste >= period.from && first.paste <= period.to;
  return {
    id: 'c10',
    title: 'Uso de funciones',
    source: 'mixed',
    columns: [
      { key: 'funcion', labelEs: 'Función', kind: 'text' },
      { key: 'personas', labelEs: 'Personas', kind: 'count' },
      { key: 'veces', labelEs: 'Veces', kind: 'count' },
    ],
    rows,
    measured: true,
    notes: [
      ...NOTES,
      ...(startsHere ? [`Listas pegadas: se cuentan desde el ${ddmmyyyy(first.paste as string)}; este periodo está incompleto.`] : []),
      privacy === 'exact' ? exactNote : C10_SMALL_NOTE,
    ],
  };
}
