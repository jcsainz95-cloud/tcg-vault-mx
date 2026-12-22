/**
 * §CONTACTO §3.2 — las dos formas del snapshot de un pedido de invitado. A domicilio, plano. Al recoger en persona, el nombre y
 * el celular van ARRIBA (los leen tarjeta, WhatsApp, búsquedas, reclamo y relleno de celular) y la dirección va ANIDADA: para
 * guía y cotización el pedido sigue «sin dirección» (falla cerrado). Fichero propio, sin dependencias de servicios.
 */
/** LA lista de claves de dirección de un pedido de invitado (CT-16): la usan las dos formas del snapshot y el reuso. */
export const ADDRESS_KEYS = ['line1', 'line2', 'neighborhood', 'city', 'state', 'postalCode', 'country', 'references'] as const;
const CONTACT_KEYS = ['recipientName', 'phone', ...ADDRESS_KEYS] as const;

const asObject = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** Plano (con `recipientName`, `phone` y la dirección) ⇒ `{ pickup:'lak', recipientName, phone, address }`. */
export function pickupSnapshotOf(flat: object): Record<string, unknown> {
  const f = flat as Record<string, unknown>;
  return {
    pickup: 'lak',
    recipientName: f.recipientName,
    phone: f.phone,
    address: Object.fromEntries(ADDRESS_KEYS.map((k) => [k, f[k] ?? null])),
  };
}

/** Inversa: `{ recipientName, phone, ...address }`. Cualquier otra forma (plana o el marcador viejo) sale tal cual. */
export function flatContactOf(snapshot: unknown): unknown {
  const s = asObject(snapshot);
  const address = asObject(s?.address);
  if (!s || s.pickup !== 'lak' || !address) return snapshot;
  return { ...address, recipientName: s.recipientName, phone: s.phone };
}

/** §3.1 «Reuso»: ¿lo guardado tiene el MISMO nombre, celular y dirección que lo enviado (campo a campo)? */
export function sameGuestContact(saved: unknown, sent: unknown): boolean {
  const a = asObject(flatContactOf(saved));
  const b = asObject(flatContactOf(sent));
  if (!a || !b) return false;
  return CONTACT_KEYS.every((k) => (a[k] ?? null) === (b[k] ?? null));
}
