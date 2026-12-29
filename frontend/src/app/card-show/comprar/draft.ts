/**
 * Lo escrito y el `clientKey` sobreviven al doble toque y a recargar (CSB-14). Vive en `sessionStorage` (solo esta
 * pestaña) y se borra al pagar. ⛔ Aquí nunca van el token de la compra, el `clientSecret` ni los códigos.
 */
import type { Draft } from './model';

const KEY = 'cs-buy-v1';
export interface Saved { draft: Draft; clientKey: string | null; fingerprint: string | null }

export function readSaved(): Saved | null {
  try {
    const s = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as Saved | null;
    return s && Array.isArray(s.draft?.people) && s.draft.people.length > 0 ? s : null;
  } catch {
    return null;
  }
}
export function writeSaved(s: Saved): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* sin almacenamiento: la compra sigue, solo no sobrevive a recargar */
  }
}
export function clearSaved(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento */
  }
}
