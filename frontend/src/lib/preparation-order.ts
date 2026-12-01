import { compareCardNumber } from '@/lib/cardOrder';
import { FINISH_ORDER } from '@/lib/finish';
import type { Finish, PreparationOrderDTO } from '@/types/contract';

/**
 * **Orden de «Pedidos a preparar»** (contrato **§M4-PREP**, `DESIGN_SYSTEM §35.2/§35.4`).
 *
 * ⭐ **Vive en `lib/` y no dentro de la vista por una razón medida, no por gusto.** El techlead
 * contó **tres** fuentes para un mismo orden: el backend (`shipments.service.ts`), estas funciones
 * dentro del componente, y **un tercer comparador escrito a mano en la rama mock de
 * `getAdminPreparationQueue`**. Tres copias de una regla es la forma exacta de que dos se queden
 * atrás sin que nadie lo note. Aquí quedan **dos**: el servidor —que es quien manda— y **una sola**
 * copia de cliente que usan **la vista y el servidor falso**, así que el mock ya no puede
 * «equivocarse mejor» que el código que sirve.
 *
 * ⚠️ **Por qué el cliente ordena, si el servidor ya ordena** (decisión aprobada por el techlead y
 * ratificada por ux-ui en §35.13): el orden *lo más viejo primero* es un **criterio de aceptación de
 * producto** (CA #9), y anclarlo donde el operador lo ve es lo que lo hace verificable en la
 * pantalla. Ordenar una lista **completa** es idempotente: aplicarlo sobre datos ya ordenados no
 * cambia nada.
 *
 * 🔴 **Y ahí está su única condición de validez, que hoy NO está en el código: esto es correcto
 * SOLO mientras la cola NO pagine.** Sobre una página, ordenar en el cliente **destruye el orden
 * global** (el mismo `DESIGN_SYSTEM` lo prohíbe para una pantalla paginada, §28.2a). Si alguien
 * pagina `GET /admin/shipments/picking-list`, **estas funciones se retiran** — ver `M4P-SORT` en
 * `docs/TECH_DEBT.md`.
 */

/**
 * Orden NORMATIVO de los pedidos: `requestedAt` **asc** — lo más viejo primero (CA #9).
 * Una `requestedAt` inválida va **al final**: una fecha que no se puede leer no es «la más vieja».
 *
 * ⭐ **§M4-VAULT.3 (v1.79) — el EMPATE exacto ya no se deja al orden del motor:** con la cola
 * mezclada, `ship` va antes que `vault`, y dentro de la misma cubeta por `shipmentId`/`placementId`
 * en **unidades de código** (la regla de §M4P-ORDER). Es la misma regla que el servidor.
 */
export function sortPreparationOrders(orders: PreparationOrderDTO[]): PreparationOrderDTO[] {
  const at = (o: PreparationOrderDTO) => {
    const ms = Date.parse(o.requestedAt);
    return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
  };
  const rank = (o: PreparationOrderDTO) => (o.destination === 'ship' ? 0 : 1);
  const ref = (o: PreparationOrderDTO) => (o.destination === 'ship' ? o.shipmentId : o.placementId);
  return orders.slice().sort((a, b) => {
    const ta = at(a);
    const tb = at(b);
    if (ta !== tb) return ta < tb ? -1 : 1;
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    const ra = ref(a);
    const rb = ref(b);
    // ⛔ NO `localeCompare`: unidades de código UTF-16 (§M4P-ORDER).
    if (ra < rb) return -1;
    if (ra > rb) return 1;
    return 0;
  });
}

/**
 * Cartas del pedido por SET (§ORDEN-SET, `docs/API_CONTRACT_ORDEN_SET.md` §3; dueño 2026-12-01):
 * set más nuevo primero, dentro por número de carta. El cajón se sigue pintando en cada carta pero
 * YA NO manda el orden.
 *
 * Clave (todo por unidades de código UTF-16 o enteros; ⛔ `localeCompare`, ⛔ `Intl`, §M4P-ORDER):
 * 1. set: con fecha primero, `setReleaseDate` desc, empate `setKey` asc; set sin fecha tras los
 *    fechados; sin `setKey` («Sin set») al final.
 * 2. número: `compareCardNumber` (prefijo asc, número entero asc); sin número, al final del set.
 * 3. nombre → idioma → acabado (`FINISH_ORDER`) → folio → `inventoryItemId`: orden total.
 * Campos ausentes (servidor anterior) se leen como null.
 */
export interface SetOrderable {
  inventoryItemId: string;
  folio: string;
  card: {
    name: string;
    finish: Finish | null;
    setName?: string | null;
    setKey?: string | null;
    setReleaseDate?: string | null;
    number?: string | null;
    numberSort?: number | null;
    numberPrefix?: string | null;
    language?: string | null;
  };
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function setRank(c: SetOrderable['card']): number {
  if (!c.setKey) return 2;
  return c.setReleaseDate ? 0 : 1;
}

export function compareBySetThenNumber(a: SetOrderable, b: SetOrderable): number {
  const ca = a.card;
  const cb = b.card;
  const ra = setRank(ca);
  const rb = setRank(cb);
  if (ra !== rb) return ra - rb;
  if (ra === 0 && ca.setReleaseDate !== cb.setReleaseDate) return cmp(cb.setReleaseDate ?? '', ca.setReleaseDate ?? '');
  if (ra !== 2 && ca.setKey !== cb.setKey) return cmp(ca.setKey ?? '', cb.setKey ?? '');
  // «Tiene número» = cadena `number` no vacía tras trim (misma regla que el servidor); sin número, al final del set.
  const ha = (ca.number ?? '').trim() !== '';
  const hb = (cb.number ?? '').trim() !== '';
  if (ha !== hb) return ha ? -1 : 1;
  if (ha) {
    const na = ca.number as string;
    const nb = cb.number as string;
    const byNumber = compareCardNumber(
      { number: na, numberSort: ca.numberSort ?? undefined, numberPrefix: ca.numberPrefix ?? undefined },
      { number: nb, numberSort: cb.numberSort ?? undefined, numberPrefix: cb.numberPrefix ?? undefined },
    );
    if (byNumber !== 0) return byNumber;
  }
  return (
    cmp(ca.name, cb.name) ||
    cmp(ca.language ?? '', cb.language ?? '') ||
    FINISH_ORDER.indexOf((ca.finish ?? '') as Finish) - FINISH_ORDER.indexOf((cb.finish ?? '') as Finish) ||
    cmp(a.folio, b.folio) ||
    cmp(a.inventoryItemId, b.inventoryItemId)
  );
}

export function sortPreparationItems<T extends SetOrderable>(items: T[]): T[] {
  return items.slice().sort(compareBySetThenNumber);
}

/** Filas consecutivas del mismo set → un grupo con título. `title === null` ⇒ «Sin set». */
export interface SetGroup<T> {
  key: string;
  title: string | null;
  items: T[];
}

export function groupBySet<T extends SetOrderable>(sorted: T[]): SetGroup<T>[] {
  const groups: SetGroup<T>[] = [];
  for (const it of sorted) {
    const key = it.card.setKey || '';
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(it);
    else groups.push({ key, title: key ? it.card.setName?.trim() || key : null, items: [it] });
  }
  return groups;
}
