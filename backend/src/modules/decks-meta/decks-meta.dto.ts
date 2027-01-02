import { VersionDTO } from '../../common/card-version';
import { EnergyType, MetaCardGroup, MetaMatchStatus } from '@prisma/client';
import type { AccessoryPhotoDTO, EnergyBundleOfferReason } from './energy-bundle';

/**
 * DECKS-META §13 (Fase 1) — DTOs PÚBLICOS. Las FORMAS son contrato: el frontend de Fase 1 (ya
 * entregado en `origin/claude/fe-decksmeta-f1`) las consume al pie de la letra. NO cambiar sin pasar
 * por el arquitecto (CLAUDE.md regla 9). Referencia: `docs/API_CONTRACT.md §13`.
 */

/** Carta casada, mínima para pintar la línea. `null` cuando la línea no casó. */
export interface MetaLineCardDTO {
  cardId: string;
  name: string;
  imageUrl: string | null;
}

/** El sustituto legal (Fase 3). En Fase 1 el campo se OMITE; se contempla su FORMA aquí. */
export interface MetaSubstituteDTO {
  cardId: string;
  name: string;
  setCode: string | null;
  number: string | null;
  availableQty: number;
  unitPriceMxnCents: number | null;
  unitInventoryItemIds: string[];
}

/** Una línea del deck con su disponibilidad. `API_CONTRACT §13 MetaDeckLineDTO`. */
export interface MetaDeckLineDTO {
  rawName: string;
  setCode: string | null;
  number: string | null;
  quantity: number;
  group: MetaCardGroup;
  matchStatus: MetaMatchStatus;
  /** `null` si no casó (NUNCA se inventa). */
  card: MetaLineCardDTO | null;
  /** `min(quantity, stockNM)`; `0` si falta o no es ofrecible. */
  availableQty: number;
  /** «desde» de la carta (`displayPriceCents`, con IVA); `null` si pending/faltante/no ofrecible. */
  unitPriceMxnCents: number | null;
  /** hasta `availableQty`, cheapest-first — el add-to-cart «de jalón». Vacío si no es ofrecible. */
  unitInventoryItemIds: string[];
  /**
   * 💰 v1.116⟨ids⟩ (API_CONTRACT §IDS.6): partición de `unitInventoryItemIds` EN SU ORDEN, un tramo por versión (sin liga
   * primero). `unitPriceMxnCents` del tramo = el de su primera pieza. Vacío si no es ofrecible.
   */
  units: MetaDeckUnitTrancheDTO[];
  /** OPCIONAL (Fase 3): otra impresión LEGAL de la misma carta en stock. Ausente en Fase 1. */
  substitute?: MetaSubstituteDTO;
  /**
   * §DECKS-NOMBRE.7 (aditivo): ediciones ALTERNAS (mismo nombre) que completan la línea. Ausente (no `[]`) si no se usó
   * ninguna. `Σ alternates.qty + exactas = availableQty`.
   */
  alternates?: MetaDeckAlternateDTO[];
  /**
   * 💰 §AC.8 (v1.86, aditivo): la energía básica ligada a su producto «Energía <tipo>». No nulo ⇔
   * `matchStatus = unmatched_basic_energy` ∧ `energyTypeOf(rawName) ≠ null` ∧ hay producto ACTIVO de ese tipo. El
   * servidor lo manda `null` en toda otra línea. ⛔ No toca `unitInventoryItemIds`/`availableQty`/`unitPriceMxnCents`.
   */
  basicEnergy?: MetaBasicEnergyDTO | null;
}

/** v1.116⟨ids⟩ (§IDS.6) — un tramo de piezas de la MISMA versión dentro de una línea de deck. */
export interface MetaDeckUnitTrancheDTO {
  version: VersionDTO;
  qty: number;
  unitPriceMxnCents: number | null;
  inventoryItemIds: string[];
  /** §DECKS-NOMBRE.7 (aditivo): presente solo en tramos de una edición ALTERNA (id de esa carta); ausente en la exacta. */
  cardId?: string;
}

/** §DECKS-NOMBRE.7 (aditivo) — un bloque por edición alterna usada; `inventoryItemIds` ⊂ `unitInventoryItemIds`. */
export interface MetaDeckAlternateDTO {
  cardId: string;
  name: string;
  setCode: string | null;
  number: string | null;
  setName: string;
  qty: number;
  unitPriceMxnCents: number | null;
  inventoryItemIds: string[];
}

/** §AC.8 — la energía suelta que se puede agregar por línea. */
export interface MetaBasicEnergyDTO {
  energyType: EnergyType;
  accessoryId: string;
  /** Nombre del catálogo, sin traducir (§MKT.H: `item_name` de la medición). */
  name: string;
  unitPriceCents: number;
  soldOut: boolean;
  photo: AccessoryPhotoDTO;
}

/** §AC.8 — el paquete de energías del deck (solo en `GET /decks-meta/:slug`; ⛔ nunca en `paste`). */
export interface MetaEnergyBundleDTO {
  offered: boolean;
  /** `null` ⇔ `offered`. */
  reason: EnergyBundleOfferReason | null;
  priceCents: number;
  looseTotalCents: number;
  energies: { energyType: EnergyType; quantity: number; accessoryId: string | null }[];
  /** SIEMPRE presente: firma la unión que «Agregar de jalón» mete HOY. ⛔ Nunca en URL. */
  pullToken: string;
}

export interface MetaDeckGroupsDTO {
  pokemon: MetaDeckLineDTO[];
  trainer: MetaDeckLineDTO[];
  energy: MetaDeckLineDTO[];
}

/** Detalle: `GET /decks-meta/:slug`. */
export interface MetaDeckDetailDTO {
  slug: string;
  name: string;
  rank: number | null;
  sharePct: number | null;
  trend: number | null;
  source: string;
  sourceUrl?: string;
  sourceTournament?: string;
  groups: MetaDeckGroupsDTO;
  /** 💰 §AC.8 (v1.86, aditivo, en la raíz). */
  energyBundle: MetaEnergyBundleDTO;
}

/** Teja del top-N (20): `GET /decks-meta` (envelope `data[]`). */
export interface MetaDeckCardTileDTO {
  slug: string;
  name: string;
  rank: number | null;
  sharePct?: number;
  trend?: number;
  fromPriceMxnCents?: number;
  availableCount: number;
  totalCount: number;
  imageUrl: string | null;
}

export interface MetaDeckListResponseDTO {
  data: MetaDeckCardTileDTO[];
  updatedAt: string | null;
  source: string;
}

/** `POST /decks-meta/paste` — misma forma de `groups` que el detalle. */
export interface MetaPasteResponseDTO {
  groups: MetaDeckGroupsDTO;
  /** §PEGAR-LISTA 4.3 (aditivo, siempre presentes): las primeras 50 líneas que no se leyeron y el total real. */
  skippedLines: { line: number; text: string }[];
  skippedCount: number;
}
