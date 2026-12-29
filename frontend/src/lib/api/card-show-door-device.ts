/**
 * Etiqueta automática de este aparato (§CARDSHOW-PUERTA §11.4): `AP-XXXX`, viaja como `deviceLabel` al cobrar en efectivo y
 * el correo del corte desglosa por ella. Ayuda a cuadrar la caja; NO autentica a nadie (se puede falsificar).
 */
const SLOT = 'cs-door-device';
const SHAPE = /^AP-[A-HJ-NP-Z2-9]{4}$/;
/** Sin 0/O ni 1/I: se dicta en voz alta. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Solo si no hay almacenamiento (navegación privada): la etiqueta dura lo que la pestaña. */
let memory: string | null = null;

function fresh(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(4));
  return `AP-${Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')}`;
}

export function doorDeviceLabel(): string {
  try {
    const saved = window.localStorage.getItem(SLOT);
    if (saved && SHAPE.test(saved)) return saved;
    const label = memory ?? fresh();
    window.localStorage.setItem(SLOT, label);
    return label;
  } catch {
    memory ??= fresh();
    return memory;
  }
}
