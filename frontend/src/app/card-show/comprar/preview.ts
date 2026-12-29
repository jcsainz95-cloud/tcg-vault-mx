/**
 * La liga de prueba «Comprar antes de abrir» (§CARDSHOW-BOLETOS §11): el token llega en `#preview=`, sale de la
 * dirección en cuanto se lee (antes de medir) y se guarda solo para esta pestaña. Es un secreto de 24 h: ⛔ no va a
 * mediciones, registros ni a otra petición que no sea `offer` y crear la compra.
 */
const KEY = 'cs-preview';
/** Respaldo cuando `sessionStorage` lanza (Safari privado): la compra de prueba sigue en esta pestaña. */
let memory: string | null = null;

export function forgetPreviewToken(): void {
  memory = null;
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento */
  }
}

/** Toma el token del fragmento, lo guarda y limpia la dirección. `true` si había uno. */
export function takePreviewFromUrl(): boolean {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('preview');
  if (token === null) return false;
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
  if (token === '') return false;
  memory = token;
  try {
    window.sessionStorage.setItem(KEY, token);
  } catch {
    /* sin almacenamiento: queda en memoria */
  }
  return true;
}

export function previewToken(): string | null {
  if (memory) return memory;
  try {
    return window.sessionStorage.getItem(KEY) || null;
  } catch {
    return null;
  }
}
