/**
 * §FOTO FT-33 (sin señal): cola local de fotos en IndexedDB (hasta 100 fotos / 80 MB) con su `clientShotId`.
 * Reintento: evento `online` o cada 30 s, espera exponencial 2-60 s, máx. 10 intentos por foto; pasados esos intentos
 * la tarjeta pide «Repetir» (la foto no se descarta sin avisar). Aquí solo hay lógica pura + el almacén; el bucle vive
 * en `usePhotoShots`.
 */
import type { PhotoKind, PhotoMode } from '@/lib/api/photo';

export const QUEUE_MAX_PHOTOS = 100;
export const QUEUE_MAX_BYTES = 80 * 1024 * 1024;
export const QUEUE_MAX_ATTEMPTS = 10;
export const QUEUE_SWEEP_MS = 30_000;

export interface QueuedShot {
  clientShotId: string;
  mode: PhotoMode;
  kindHint?: PhotoKind;
  barcode?: string;
  certNumber?: string;
  blob: Blob;
  createdAt: number;
  attempts: number;
  /** epoch ms desde el que se puede reintentar */
  nextAt: number;
}

export interface ShotStore {
  put(shot: QueuedShot): Promise<void>;
  all(): Promise<QueuedShot[]>;
  remove(clientShotId: string): Promise<void>;
}

/** Espera antes del intento `attempts + 1` (2 s, 4 s, 8 s … tope 60 s). */
export function retryDelayMs(attempts: number): number {
  return Math.min(60_000, 2_000 * 2 ** Math.max(0, attempts - 1));
}

export function canEnqueue(existing: readonly Pick<QueuedShot, 'blob'>[], incomingBytes: number): boolean {
  if (existing.length >= QUEUE_MAX_PHOTOS) return false;
  const total = existing.reduce((n, s) => n + s.blob.size, 0);
  return total + incomingBytes <= QUEUE_MAX_BYTES;
}

/** Fotos listas para reintentar ahora, en orden de captura. */
export function dueShots(shots: readonly QueuedShot[], now: number): QueuedShot[] {
  return shots
    .filter((s) => s.attempts < QUEUE_MAX_ATTEMPTS && s.nextAt <= now)
    .sort((a, b) => a.createdAt - b.createdAt);
}

export function createMemoryStore(): ShotStore {
  const map = new Map<string, QueuedShot>();
  return {
    put: async (s) => void map.set(s.clientShotId, s),
    all: async () => [...map.values()],
    remove: async (id) => void map.delete(id),
  };
}

const DB_NAME = 'tcg-photo-queue';
const STORE = 'shots';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/** IndexedDB real; si el navegador no la ofrece (modo privado antiguo) cae a memoria (la cola vive mientras la pestaña). */
export function createIdbStore(): ShotStore {
  if (typeof indexedDB === 'undefined') return createMemoryStore();
  let dbp: Promise<IDBDatabase> | null = null;
  const open = () =>
    (dbp ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'clientShotId' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  const tx = async (mode: IDBTransactionMode) => (await open()).transaction(STORE, mode).objectStore(STORE);
  return {
    put: async (s) => {
      const st = await tx('readwrite');
      await req(st.put(s));
    },
    all: async () => {
      const st = await tx('readonly');
      return (await req(st.getAll())) as QueuedShot[];
    },
    remove: async (id) => {
      const st = await tx('readwrite');
      await req(st.delete(id));
    },
  };
}
