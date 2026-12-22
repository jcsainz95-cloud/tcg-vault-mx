/**
 * §BUSCADOR-CARTAS (folio) — `GET /admin/inventory/by-folio/:folio` (staff, lectura, sin precios). `400` si no tiene forma de
 * folio, `404` si no existe. Un solo punto de mapeo; el servidor decide (el front solo normaliza el texto tecleado).
 */
import { apiRequest } from '../api-client';
import type { Finish, OrderFailureReason, ProductType, Role } from '@/types/contract';

/** §FOLIO-FICHA §1 (`docs/API_CONTRACT_FOLIO_FICHA.md`): quién hizo algo. `name` solo viene para personal. */
export interface PieceActorDTO {
  role: Role | 'system' | 'unknown';
  name: string | null;
}

export type PieceOriginHow = 'buylist' | 'supplier' | 'found' | 'paid_order_no_piece' | 'photo' | 'manual' | 'unknown';

export interface PieceOriginDTO {
  how: PieceOriginHow;
  createdAt: string;
  /** Solo a `super_admin`. */
  createdBy?: PieceActorDTO;
  purchase: { type: 'buylist' | 'supplier'; ref: string | null; status: string | null } | null;
}

export interface PieceMovementDTO {
  at: string;
  reason: string;
  fromStatus: string | null;
  toStatus: string | null;
  /** Etiqueta del cajón, nunca id. */
  fromLocation: string | null;
  toLocation: string | null;
  /** Solo a `super_admin`. */
  by?: PieceActorDTO;
}

export interface PieceHistoryDTO {
  /** Las tres listas vienen recientes primero y cortadas a 50; los totales cuentan todo (envíos: folios distintos). */
  total: number;
  ordersTotal: number;
  shipmentsTotal: number;
  movements: PieceMovementDTO[];
  orders: {
    orderNumber: string | null;
    status: string;
    /** Solo con `status: 'failed'`. */
    failureReason: OrderFailureReason | null;
    date: string;
    paid: boolean;
    replaced: boolean;
  }[];
  shipments: { folio: string; status: string }[];
}

export interface PieceByFolioDTO {
  id: string;
  folio: string;
  status: string;
  productType: ProductType;
  finish: Finish | null;
  language: string | null;
  rawCondition: string | null;
  gradingCompany: string | null;
  gradeValue: string | null;
  owner: { type: 'platform' | 'customer'; userId?: string | null };
  location: { id: string; label: string; zone: string } | null;
  card: { id: string; name: string; number: string | null; setName: string | null; setKey: string | null; imageSmallUrl: string | null; imageUrl: string | null };
  origin: PieceOriginDTO;
  history: PieceHistoryDTO;
}

/** MOCK: como el servidor, `createdBy` y `by` solo viajan a `super_admin`. */
export function withoutActors(piece: PieceByFolioDTO): PieceByFolioDTO {
  const { createdBy: _createdBy, ...origin } = piece.origin;
  return { ...piece, origin, history: { ...piece.history, movements: piece.history.movements.map(({ by: _by, ...m }) => m) } };
}

/** `inv 1306` ⇒ `INV-1306`; lo que no parece folio se manda tal cual (el servidor responde 400). */
export function normalizeFolioInput(raw: string): string {
  const m = /^\s*INV[-\s]?(\d+)\s*$/i.exec(raw);
  return m ? `INV-${m[1]}` : raw.trim();
}

/** Pieza del MOCK de un CLIENTE (`INV-001306`): solo lectura. La arma `api.ts` (los módulos de `lib/api/` no importan `lib/mock`). */
export const MOCK_CUSTOMER_PIECE: PieceByFolioDTO = {
  id: 'inv-mock-1306', folio: 'INV-001306', status: 'in_custody', productType: 'raw', finish: 'reverse_holo', language: 'es', rawCondition: 'NM',
  gradingCompany: null, gradeValue: null, owner: { type: 'customer' }, location: { id: 'loc-1', label: 'C-04', zone: 'customer_custody' },
  card: { id: 'c-mock', name: 'Umbreon ex', number: '161', setName: 'Prismatic Evolutions', setKey: 'PRE', imageSmallUrl: null, imageUrl: null },
  origin: {
    how: 'buylist', createdAt: '2026-11-03T18:20:00.000Z', createdBy: { role: 'vault_operator', name: 'Operador de prueba' },
    purchase: { type: 'buylist', ref: '3f2a9c41-7b1e-4a55-9d0c-5e8b2a7c1d90', status: 'pagada' },
  },
  history: {
    total: 3,
    ordersTotal: 2,
    shipmentsTotal: 0,
    movements: [
      { at: '2026-11-12T17:05:00.000Z', reason: 'settle', fromStatus: 'listed', toStatus: 'in_custody', fromLocation: 'C03-F02-S16', toLocation: 'C-04', by: { role: 'system', name: null } },
      { at: '2026-11-05T16:40:00.000Z', reason: 'move', fromStatus: 'in_stock', toStatus: 'listed', fromLocation: null, toLocation: 'C03-F02-S16', by: { role: 'super_admin', name: 'Admin de prueba' } },
      { at: '2026-11-03T18:20:00.000Z', reason: 'buylist_convert', fromStatus: null, toStatus: 'in_stock', fromLocation: null, toLocation: null, by: { role: 'vault_operator', name: 'Operador de prueba' } },
    ],
    orders: [
      { orderNumber: 'TCG-000214', status: 'settled', failureReason: null, date: '2026-11-12T17:05:00.000Z', paid: true, replaced: false },
      { orderNumber: 'TCG-000198', status: 'failed', failureReason: 'canceled', date: '2026-11-09T15:30:00.000Z', paid: false, replaced: false },
    ],
    shipments: [],
  },
};

export function realGetInventoryByFolio(raw: string): Promise<PieceByFolioDTO> {
  return apiRequest<PieceByFolioDTO>(`/admin/inventory/by-folio/${encodeURIComponent(normalizeFolioInput(raw))}`);
}
