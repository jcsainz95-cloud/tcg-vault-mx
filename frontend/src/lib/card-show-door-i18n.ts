/**
 * Textos de la puerta (es/en). Los de la tabla de resultados, los botones de la portada, la cámara, «Menor de edad» y «sin
 * conexión» son LITERALES de API_CONTRACT_CARDSHOW_PUERTA §2.4: no se editan sin el anexo. Viven aquí porque `/card-show`
 * está fuera del i18n de la tienda; la paridad la comprueba `card-show-door-i18n.test.ts`.
 */
import type { MostradorLang } from './card-show-mostrador-i18n';

const es = {
  // — literales del anexo —
  scan: 'Escanear',
  searchButton: 'Buscar por nombre o número de compra',
  checkin: 'Marcar llegada',
  registerEntry: 'Registrar entrada',
  noCamera: 'No se pudo abrir la cámara. Toma una foto del QR o busca por nombre.',
  usePhoto: 'Usar foto',
  next: 'Siguiente',
  okDay: 'Pasa',
  okPass: 'PASE ANUAL · Entrada prioritaria',
  alreadyDay: (time: string) => `Ya entró a las ${time}`,
  alreadyPass: (time: string) => `Ya usó esta edición (${time})`,
  tooEarly: (time: string) => `Entra desde las ${time}`,
  usedUp: 'Pase sin entradas',
  wrongDay: (date: string) => `Es para otro día: ${date}`,
  notPaid: 'Pago sin terminar: no pasa',
  void: 'No válido',
  otherEvent: 'No es de este evento',
  unknown: 'No reconocido',
  minor: 'Menor de edad',
  offline: 'Sin conexión: usa la lista de respaldo.',
  // — propios de la pantalla —
  title: 'Puerta Card Show',
  language: 'Cambiar a inglés',
  noEventToday: 'Hoy no hay día de evento: no se busca por nombre y los escaneos no registran entrada.',
  hours: (from: string, to: string) => `De ${from} a ${to}`,
  arrived: 'Ya entraron',
  toArrive: 'Faltan',
  sold: 'Vendidos',
  passArrived: 'Pases dentro',
  back: 'Volver',
  aim: 'Apunta la cámara al QR.',
  opening: 'Abriendo la cámara…',
  photoNoQr: 'No se leyó ningún QR en la foto. Toma otra o busca por nombre.',
  checking: 'Revisando…',
  searchHint: 'Al menos 3 letras, o el número de compra.',
  searching: 'Buscando…',
  noResults: 'Sin resultados.',
  dayTicket: 'Boleto',
  passTicket: 'Pase anual',
  online: 'En línea',
  door: 'En puerta',
  used: (used: number, entries: number) => `Usadas ${used} de ${entries}`,
  retry: 'Reintentar',
  rate: 'Demasiadas operaciones seguidas. Espera un momento.',
  failed: 'No se pudo completar. Inténtalo de nuevo.',
  expiredTitle: 'Enlace vencido',
  expiredBody: 'Pide uno nuevo al encargado.',
  loading: 'Abriendo la puerta…',
};

export type DoorStrings = typeof es;

const en: DoorStrings = {
  scan: 'Scan',
  searchButton: 'Search by name or purchase number',
  checkin: 'Check in',
  registerEntry: 'Check in',
  noCamera: 'Could not open the camera. Take a photo of the QR or search by name.',
  usePhoto: 'Use a photo',
  next: 'Next',
  okDay: 'Go in',
  okPass: 'ANNUAL PASS · Priority entry',
  alreadyDay: (time) => `Already in at ${time}`,
  alreadyPass: (time) => `Already used for this edition (${time})`,
  tooEarly: (time) => `Entry from ${time}`,
  usedUp: 'No entries left on this pass',
  wrongDay: (date) => `For another day: ${date}`,
  notPaid: 'Payment not finished: no entry',
  void: 'Not valid',
  otherEvent: 'Not for this event',
  unknown: 'Not recognised',
  minor: 'Minor',
  offline: 'No connection: use the backup list.',
  title: 'Card Show door',
  language: 'Switch to Spanish',
  noEventToday: 'No event day today: there is no name search and scans will not register entry.',
  hours: (from, to) => `${from} to ${to}`,
  arrived: 'Checked in',
  toArrive: 'Still to come',
  sold: 'Sold',
  passArrived: 'Passes inside',
  back: 'Back',
  aim: 'Point the camera at the QR.',
  opening: 'Opening the camera…',
  photoNoQr: 'No QR could be read in the photo. Take another or search by name.',
  checking: 'Checking…',
  searchHint: 'At least 3 letters, or the purchase number.',
  searching: 'Searching…',
  noResults: 'No results.',
  dayTicket: 'Ticket',
  passTicket: 'Annual pass',
  online: 'Online',
  door: 'At the door',
  used: (used, entries) => `Used ${used} of ${entries}`,
  retry: 'Retry',
  rate: 'Too many operations in a row. Wait a moment.',
  failed: 'Could not complete. Try again.',
  expiredTitle: 'Link expired',
  expiredBody: 'Ask the manager for a new one.',
  loading: 'Opening the door…',
};

export const DOOR_STRINGS: Record<MostradorLang, DoorStrings> = { es, en };

const ZONE = 'America/Mexico_City';

/** Hora de 24 h en la zona del evento, no la del teléfono («9:30», «10:32»). */
export function doorTime(iso: string | null): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).format(at);
}

/** `YYYY-MM-DD` ⇒ «sábado 17 de abril» / «Saturday 17 April». El día es de calendario: no se mueve por zona. */
export function doorDate(ymd: string | null, lang: MostradorLang): string | null {
  if (!ymd) return null;
  const at = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'es-MX', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
    .format(at)
    .replace(',', '');
}

const LANG_SLOT = 'cs-mostrador-lang';

export function readDoorLang(): MostradorLang {
  try {
    const saved = window.localStorage.getItem(LANG_SLOT);
    if (saved === 'es' || saved === 'en') return saved;
  } catch {
    /* sin almacenamiento */
  }
  return navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'es';
}
export function saveDoorLang(lang: MostradorLang): void {
  try {
    window.localStorage.setItem(LANG_SLOT, lang);
  } catch {
    /* sin almacenamiento */
  }
}
