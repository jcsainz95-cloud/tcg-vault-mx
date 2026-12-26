/**
 * AL-27/AL-28 — el lote vive en `localStorage`, clave por usuario y versión de formato; sin caducidad. Cada escritura
 * relee antes (dos pestañas comparten el mismo lote). Si el navegador no deja guardar, se sigue en memoria y se avisa.
 */
import { emptyLot, type LotState } from './lot';

export const LOT_KEY_PREFIX = 'tcg.altaLote.v1.';

export interface LotStore {
  key: string;
  get: () => LotState;
  /** Relee del dispositivo (lo que otra pestaña haya escrito). */
  reload: () => LotState;
  update: (fn: (s: LotState) => LotState) => LotState;
  subscribe: (cb: () => void) => () => void;
  saveFailed: () => boolean;
}

const stores = new Map<string, LotStore>();

export function lotStore(userId: string): LotStore {
  const key = `${LOT_KEY_PREFIX}${userId}`;
  let store = stores.get(key);
  if (!store) {
    store = createStore(key);
    stores.set(key, store);
  } else store.reload();
  return store;
}

/** Solo pruebas: olvida lo que hay en memoria (simula recargar la página). */
export function resetLotStoresForTests() {
  stores.clear();
}

function createStore(key: string): LotStore {
  const listeners = new Set<() => void>();
  let failed = false;
  let raw: string | null = null;
  let state: LotState = emptyLot();

  const emit = () => listeners.forEach((cb) => cb());

  function read(): LotState {
    if (failed) return state;
    try {
      const next = window.localStorage.getItem(key);
      if (next === raw) return state;
      raw = next;
      const parsed = next ? (JSON.parse(next) as Partial<LotState>) : null;
      state = parsed?.v === 1 ? { ...emptyLot(), ...parsed } : emptyLot();
    } catch {
      /* ilegible: se conserva lo que hay en memoria */
    }
    return state;
  }

  read();

  const onStorage = (e: StorageEvent) => {
    if (e.key !== key && e.key !== null) return;
    read();
    emit();
  };

  return {
    key,
    get: () => state,
    reload: () => {
      const before = state;
      const after = read();
      if (after !== before) emit();
      return after;
    },
    update: (fn) => {
      state = fn(read());
      try {
        const next = JSON.stringify(state);
        window.localStorage.setItem(key, next);
        raw = next;
        failed = false;
      } catch {
        failed = true;
      }
      emit();
      return state;
    },
    subscribe: (cb) => {
      if (listeners.size === 0) window.addEventListener('storage', onStorage);
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
        if (listeners.size === 0) window.removeEventListener('storage', onStorage);
      };
    },
    saveFailed: () => failed,
  };
}
