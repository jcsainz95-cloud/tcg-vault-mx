import type { GuestField } from './guest-validation';

/** Campos de la dirección que el servidor puede rechazar (§CONTACTO §3.1). */
export type ServerField = Extract<
  GuestField,
  'recipientFirstName' | 'recipientLastName' | 'line1' | 'line2' | 'postalCode' | 'neighborhood' | 'city' | 'state' | 'phone' | 'references'
>;

export interface ServerRejectedField {
  field: ServerField;
  /** Motivo del nombre (`details.reason`). */
  reason?: string;
  /** Cota de longitud que manda el servidor (`details.max`). */
  max?: string;
}

const SERVER_FIELDS: readonly ServerField[] = [
  'recipientFirstName', 'recipientLastName', 'line1', 'line2', 'postalCode', 'neighborhood', 'city', 'state', 'phone', 'references',
];

function toServerField(raw: string): ServerField | null {
  const name = raw.replace(/^shippingAddress\./, '');
  const mapped = name === 'firstName' ? 'recipientFirstName' : name === 'lastName' ? 'recipientLastName' : name;
  return (SERVER_FIELDS as readonly string[]).includes(mapped) ? (mapped as ServerField) : null;
}

/**
 * §CONTACTO §3.1: a qué casilla pertenece un rechazo de la sesión. Se decide por `code` y campo, ⛔ nunca por el
 * número de estado (400 y 422 se tratan igual). Dos formas de `VALIDATION_ERROR`: la del negocio
 * (`details.field`) y la del `ValidationPipe` global (`details.message[]` = «shippingAddress.line1 …»).
 */
export function serverRejectedFields(code: string, details: Record<string, unknown> | undefined): ServerRejectedField[] {
  if (code === 'PHONE_INVALID') return [{ field: 'phone' }];
  if (code !== 'VALIDATION_ERROR' || !details) return [];
  if (typeof details.field === 'string') {
    const field = toServerField(details.field);
    if (!field) return [];
    return [
      {
        field,
        ...(typeof details.reason === 'string' ? { reason: details.reason } : {}),
        ...(typeof details.max === 'number' || typeof details.max === 'string' ? { max: String(details.max) } : {}),
      },
    ];
  }
  const messages = Array.isArray(details.message) ? details.message : [];
  const found: ServerField[] = [];
  for (const m of messages) {
    const hit = typeof m === 'string' ? /shippingAddress\.(\w+)/.exec(m) : null;
    const field = hit ? toServerField(hit[1]) : null;
    if (field && !found.includes(field)) found.push(field);
  }
  return found.map((field) => ({ field }));
}
