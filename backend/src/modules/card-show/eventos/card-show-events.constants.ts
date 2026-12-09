/**
 * card-show-events.constants.ts — §CARDSHOW-EVENTOS (docs/API_CONTRACT_CARDSHOW_EVENTOS.md §1). Topes y claves.
 * Dinero siempre en centavos enteros MXN.
 */
export const MAX_AMOUNT_CENTS = 100_000_000; // «Montos capturados: entero 0..100_000_000»
export const MIN_PRICE_CENTS = 1000; // `priceCents` de entrada y torneos ≥ 1000
export const MAX_TABLES = 500;
export const MAX_DAYS = 14;
export const MAX_RULES = 40;
export const NOTE_MAX = 1000;
export const CONTACTS_PAGE_SIZE_DEFAULT = 50;
export const CONTACTS_PAGE_SIZE_MAX = 200;
export const CONTACTS_EXPORT_PER_HOUR = 10; // «10 descargas/h» (por usuario del panel)
export const CONTACT_SETTINGS_KEY = 'card_show.contact'; // ConfigSetting: {whatsapp}
export const WHATSAPP_RE = /^52\d{10}$/;
export const LEGACY_EVENT_SLUG = '2026-12';

export const CONTACT_TYPES = ['attendee', 'merchant', 'sponsor'] as const;
export type ContactType = (typeof CONTACT_TYPES)[number];
/** CSR-8: filtro por tipo de «Avísame»; `none` = «Sin tipo» (contactos anteriores, `kind` NULL). */
export const KIND_FILTER_VALUES = ['attendee', 'vendor', 'sponsor', 'none'] as const;
export const KIND_LABEL_ES: Record<string, string> = { attendee: 'Asistente', vendor: 'Vendedor', sponsor: 'Patrocinador', none: 'Sin tipo' };
export const NOTICES_FILTER_VALUES = ['yes', 'no'] as const;
export const FOLLOW_UP_FILTER_VALUES = ['none', 'contacted', 'closed', 'due'] as const;
export const EXPORT_PURPOSES = ['notices', 'vendor_followup', 'event_logistics', 'other'] as const;
export type ExportPurpose = (typeof EXPORT_PURPOSES)[number];

/** Estado de seguimiento derivado (§2.2): nunca se guarda. */
export type FollowUpState = 'none' | 'contacted' | 'closed';
