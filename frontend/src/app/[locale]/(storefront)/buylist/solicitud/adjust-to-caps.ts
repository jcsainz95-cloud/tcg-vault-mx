/**
 * §FOTO-STOCK §7 (FS-20): qué cambia «Ajustar mi lista» dado el cupo que mandó el servidor en el 409
 * (`cardId → maxAcceptable`). Función pura: la pantalla solo la llama al PULSAR; antes de eso no recorta nada.
 * El cupo se reparte entre las líneas de la misma carta en orden (varias versiones comparten el tope).
 * `remove` = línea sin cupo; `set` = línea que baja a `quantity`.
 */
export interface CapLine {
  id: string;
  quantity: number;
  card: { id: string };
}
export type CapOp = { kind: 'remove'; id: string } | { kind: 'set'; id: string; quantity: number };

export function adjustLinesToCaps(cart: readonly CapLine[], caps: Readonly<Record<string, number>>): CapOp[] {
  const ops: CapOp[] = [];
  for (const [cardId, max] of Object.entries(caps)) {
    let room = max;
    for (const l of cart.filter((x) => x.card.id === cardId)) {
      const keep = Math.min(l.quantity, room);
      room -= keep;
      if (keep <= 0) ops.push({ kind: 'remove', id: l.id });
      else if (keep < l.quantity) ops.push({ kind: 'set', id: l.id, quantity: keep });
    }
  }
  return ops;
}
