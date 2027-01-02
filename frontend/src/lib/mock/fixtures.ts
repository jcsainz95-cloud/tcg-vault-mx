/**
 * MOCK: pendiente de backend real.
 * Fixtures que respetan los shapes de docs/API_CONTRACT.md v1.1. Los nombres de
 * cartas y sets están en inglés (datos de catálogo NO se traducen, por diseño).
 *
 * v1.1: raw solo NM (sin LP/MP/HP/DMG), sellado como línea de venta con subtipo +
 * precio manual MXN, sets con año, facetas dinámicas y serie de tendencia de
 * portafolio. La vitrina de "Compra" (GET /catalog/cards) SOLO lista inventario
 * publicado con precio: los ítems "precio pendiente" no viven aquí.
 */
import { mockAnchorCents, mockNoAnchor } from '../api/evidence-mock';
import { mockUserPhones } from '../mock-user-phones';
import { mockUserNames, mockUserNameParts } from '../mock-user-names';
import { brandEmail } from '../brand';
import { EN_DEFAULT_VERSION, mockCardVersions, mockFinishLabelOf, mockOptionKeyOf, mockVersionOptions } from './versions';
import { setMatchesQuery } from '../setCode';
import type {
  StampDTO,
  ConfirmVaultPlacementResponse,
  CustomerDrawerRef,
  CustomerPhysicalInventoryDTO,
  PreparationItemStatus,
  PrepareVaultPlacementResponse,
  SetVaultPrepItemResponse,
  UnprepareVaultPlacementResponse,
  VaultPlacementDTO,
  VaultPlacementItemResultDTO,
  VaultPreparationItemDTO,
  VaultPreparationOrderDTO,
  VaultPreparationStateDTO,
  ClaimableOrderDTO,
  CardDTO,
  CardProductDTO,
  CardSetDTO,
  BuylistSetDTO,
  Finish,
  ListingDTO,
  HoldingDTO,
  OrderSummaryDTO,
  OrderDetailDTO,
  OrderItemCardDTO,
  SellRequestDTO,
  SellRequestDetailDTO,
  SellItemDTO,
  BuylistDecisionLineDTO,
  BuylistDecisionTableDTO,
  BuylistOfferLineInput,
  BuylistOfferResultDTO,
  BuylistGuideResultDTO,
  BuylistShipmentConfirmResultDTO,
  PendingOfferAuthorizationRowDTO,
  PendingShipmentConfirmationRowDTO,
  PendingGuideCancellationRowDTO,
  LiveSellerRowDTO,
  PendingPublishRowDTO,
  AdminSellerRef,
  Paginated,
  SellOfferPublicDTO,
  PickupAddressSnapshotDTO,
  SellRequestStatus,
  SellItemStatus,
  DashboardDTO,
  InventoryItemDTO,
  VersionDTO,
  InventoryMovementDTO,
  VaultLocationDTO,
  AdminBuylistDTO,
  AdminOrderDTO,
  AdminShipmentDTO,
  PreparationOrderDTO,
  DisputeDTO,
  ClientDisputeDTO,
  ShipmentDTO,
  AddressDTO,
  BuylistQuotePolicyDTO,
  CatalogFacetsDTO,
  PortfolioHistoryResponse,
  PortfolioPointDTO,
  PortfolioRange,
  SetValueHistoryResponse,
  SealedValueHistoryResponse,
  SealedValuePointDTO,
  SetValuePointDTO,
  SetValueRange,
  KycInfoDTO,
  KycStatus,
  FxDTO,
  FxAutomaticStatus,
  FxRateMode,
  FxModeResolvedFrom,
  FxRefreshBlock,
  FxRefreshOutcome,
  FxRefreshReason,
  PendingPriceEntryDTO,
  PendingPriceContext,
  PendingPriceQueueResponse,
  PendingPriceReason,
  PriceReviewCaseDTO,
  PriceReviewQueueResponse,
  PriceReviewStatus,
  PriceAxis,
  PriceBasis,
  PricingCurveDTO,
  RarityHealthResponse,
  RemoteSetDTO,
  RefreshVariantsAllResponse,
  RefreshVariantsStatusResponse,
  RefreshVariantsSummary,
  PriceHistoryEntryDTO,
  AdminUserSummaryDTO,
  AdminUserDetailDTO,
  AdminKycProfileDTO,
  AdminIneLinksDTO,
  UserAuditEntryDTO,
  SettingsDTO,
  EditableSettingsPatch,
  IvaTransferPositionDTO,
  IvaTransferPreviewDTO,
  IvaTransferUpdateRequest,
  IvaTransferUpdateResponse,
  MePendingsResponse,
  AuditLogDTO,
  PnlDTO,
  InventoryValueDTO,
  CustodyValueDTO,
  IvaReportDTO,
  LaunchMetricsDTO,
  MasterSetSummaryDTO,
  MasterSetSort,
  MasterSetIndexResponse,
  MasterSetCardCellDTO,
  MasterSetCellCountDTO,
  MasterSetBinderResponse,
  SetPartDTO,
  MasterSetVariantDTO,
  VaultOwnerRefDTO,
  AdminVaultSummaryDTO,
  AdminVaultSort,
  AdminVaultListResponse,
  InventoryAdjustmentRequest,
  InventoryAdjustmentResponse,
  BulkRemoveInventoryRequest,
  BulkRemoveInventoryResponse,
  BatchCreateInventoryRequest,
  BatchCreateInventoryResponse,
  BatchInventoryLineResult,
  BulkPublishRequest,
  BulkPublishResponse,
  BulkPublishLineResult,
  InventoryStatus,
  SealedSubtype,
  SealedGroupDTO,
  SealedSpreadSource,
  SealedGroupDetailResponse,
  GradedEstimateDTO,
  GradedEstimateConfigDTO,
  GradedEstimateBudgetDTO,
  FeaturedResponse,
  FeaturedListingDTO,
  GroupedListingDTO,
  GroupedListingSummaryDTO,
  GroupedListingDetailResponse,
  VaultSealedResponse,
  SealedSpreadsDTO,
} from '@/types/contract';

const IMG = 'https://images.pokemontcg.io/base1';
const SV = 'https://images.pokemontcg.io/sv8';

/** Deriva el año (para facetas/filtro de set) desde releaseDate `yyyy/MM/dd` o ISO. */
function yearOf(releaseDate?: string): number | undefined {
  if (!releaseDate) return undefined;
  const m = releaseDate.match(/(\d{4})/);
  return m ? Number(m[1]) : undefined;
}

/**
 * ⚠️ **Fila mock, NO un DTO** — misma doctrina que `MockSellRequestRow`: `mockSets` es la
 * **tabla `CardSet` del servidor falso**, y `logoUrl` es su **columna** (`CardSet.logoUrl`,
 * M-47), no un campo de respuesta. Quién la ve y quién no lo deciden las **proyecciones** de
 * abajo, igual que los `select` del backend real.
 *
 * La columna es `string | null` **requerida** (la fila siempre la tiene; el valor puede ser
 * nulo), para que ninguna fixture pueda nacer sin decidir si ese set tiene logo o no.
 */
export type MockCardSetRow = CardSetDTO & { logoUrl: string | null; ptcgoCode: string | null };

// v1.52 (M-47, ARCHITECTURE §4.41 · DESIGN_SYSTEM §24): `logoUrl` CONVIVE con `null` de forma
// PERMANENTE — hay sets que el proveedor nunca ilustra (promos, colecciones, sets viejos). El mock
// tiene que decir la verdad, así que la lista de abajo trae los DOS casos a propósito y en la misma
// página del índice: CON logo (sv08, sv06, sv1, cel25) y SIN logo (cel25c, swsh1, base1 → `null`).
// Si todos tuvieran logo, el monograma de §24.5 no se ejercitaría nunca en dev ni en Playwright y el
// hueco solo aparecería en producción (es el modo exacto en que se escapó el bug de imagen del carrito).
//
// v1.80 (P-71): `ptcgoCode` es otra COLUMNA de la fila (`CardSet.ptcgoCode`), con la misma doctrina: la
// fila siempre la tiene y el valor puede ser `null`. Los dos casos conviven a propósito: CON código
// (SSP, TWM, SVI, CEL, CLC, SSH) y SIN código (`base1` → `null`, el caso de un set que el proveedor no
// codifica). Base Set es el set del cotizador en las pruebas: así el caso `#4` (sin código) queda
// ejercitado en dev y en Playwright, y el caso «TWM 130» lo ejercitan los sets modernos.
export const mockSets: MockCardSetRow[] = [
  { id: 'sv08', name: 'Surging Sparks', series: 'Scarlet & Violet', releaseDate: '2024/11/08', year: 2024, logoUrl: 'https://images.pokemontcg.io/sv8/logo.png', ptcgoCode: 'SSP' },
  { id: 'sv06', name: 'Twilight Masquerade', series: 'Scarlet & Violet', releaseDate: '2024/05/24', year: 2024, logoUrl: 'https://images.pokemontcg.io/sv6/logo.png', ptcgoCode: 'TWM' },
  { id: 'sv1', name: 'Scarlet & Violet', series: 'Scarlet & Violet', releaseDate: '2023/03/31', year: 2023, logoUrl: 'https://images.pokemontcg.io/sv1/logo.png', ptcgoCode: 'SVI' },
  // v1.33-master-set-multipart (P-27): Celebrations es un master COMBINADO — principal `cel25`
  // (25 cartas) + subset `cel25c` "Classic Collection" (25 cartas) = 50. Ambos se importan como sets
  // REALES (el mapa es solo presentación); la numeración COLISIONA entre partes a propósito (dos "#1",
  // §4.31f) para ejercer el separador por bloque.
  { id: 'cel25', name: 'Celebrations', series: 'Sword & Shield', releaseDate: '2021/10/08', year: 2021, logoUrl: 'https://images.pokemontcg.io/cel25/logo.png', ptcgoCode: 'CEL' },
  // `logoUrl: null` (clave PRESENTE, valor nulo) = lo que manda el backend cuando el proveedor no
  // publica logo. Nunca `""`, nunca una URL de marcador: un placeholder se pintaría como si fuera
  // un logo y rompería §24.5.
  { id: 'cel25c', name: 'Celebrations: Classic Collection', series: 'Sword & Shield', releaseDate: '2021/10/08', year: 2021, logoUrl: null, ptcgoCode: 'CLC' },
  { id: 'swsh1', name: 'Sword & Shield', series: 'Sword & Shield', releaseDate: '2020/02/07', year: 2020, logoUrl: null, ptcgoCode: 'SSH' },
  { id: 'base1', name: 'Base Set', series: 'Base', releaseDate: '1999/01/09', year: 1999, logoUrl: null, ptcgoCode: null },
].map((s) => ({ ...s, year: yearOf(s.releaseDate) }));

/**
 * **Proyección de `GET /catalog/sets` — SIN `logoUrl`, y el descarte es el punto** (DT-Gd).
 *
 * §4.41.5 lista `GET /catalog/sets` en «NO entra»: el backend real **no emite la clave**. Antes
 * `getSets()` servía `mockSets` tal cual, así que en modo mock `/catalog/sets` **rendía un campo
 * que el backend nunca manda** — «el mock promete más que el backend», la clase exacta de
 * divergencia que ya costó un defecto en producción (§34). No basta con tipar la respuesta como
 * `CardSetDTO[]`: TypeScript acepta la propiedad de más en un valor no-literal, así que la clave
 * se **borra de verdad** aquí (mismo `Omit` por destructuring que `mockSellRequestDTO`).
 */
export function mockCatalogSetDTO(row: MockCardSetRow): CardSetDTO {
  // v1.80 (P-71): `GET /catalog/sets` tampoco emite `ptcgoCode` («dónde NO» del contrato).
  const { logoUrl: _logoUrl, ptcgoCode: _ptcgoCode, ...dto } = row;
  return dto;
}

/** Fixture de `GET /catalog/sets`: las filas SIN la columna del logo. */
export const mockCatalogSets: CardSetDTO[] = mockSets.map(mockCatalogSetDTO);

/**
 * **Fixture de `GET /buylist/sets`: con `logoUrl` SIEMPRE presente** (contrato «obligatorio, no
 * opcional»; §4.41.6). Es la fuente client-side de la retícula de tejas del cotizador, y el tipo
 * `BuylistSetDTO` es lo que impide que la clave se caiga sin que nada falle.
 */
export const mockBuylistSets: BuylistSetDTO[] = mockSets.map((row): BuylistSetDTO => ({ ...row }));

// ===== v1.33-master-set-multipart (P-27, §4.31a): mapa curado padre→subset (SOLO presentación) =====
// Espeja `backend/src/config/master-set-groups.ts`. NUNCA es fuente de verdad: cada Card/pieza conserva
// su set-id real; el mapa solo alimenta los read models de PRESENTACIÓN (binder/índice/dropdown).
export interface MasterSetGroup {
  primary: string;
  label: string;
  subsets: { setId: string; label: string; order: number }[];
}
export const MASTER_SET_GROUPS: MasterSetGroup[] = [
  {
    primary: 'cel25',
    label: 'Celebrations',
    subsets: [{ setId: 'cel25c', label: 'Classic Collection', order: 1 }],
  },
];

const isImportedSet = (setId: string) => mockSets.some((s) => s.id === setId);

/** Grupo cuyo PRINCIPAL es `setId` (y está importado); undefined si `setId` no es principal de un grupo. */
export function masterGroupOfPrimary(setId: string): MasterSetGroup | undefined {
  return MASTER_SET_GROUPS.find((g) => g.primary === setId);
}
/** Si `setId` es un SUBSET de un grupo, devuelve {group, subset}; undefined si no. */
export function masterGroupOfSubset(setId: string):
  | { group: MasterSetGroup; subset: { setId: string; label: string; order: number } }
  | undefined {
  for (const g of MASTER_SET_GROUPS) {
    const subset = g.subsets.find((s) => s.setId === setId);
    if (subset) return { group: g, subset };
  }
  return undefined;
}
/**
 * Set-ids REALES que agrupa `setId` como master combinado (principal + subsets IMPORTADOS), en orden de
 * bloque. Devuelve undefined cuando `setId` NO es un principal con ≥1 subset importado (set de una sola
 * parte → comportamiento previo intacto). CA-71: si el subset no está importado, no se incluye.
 */
export function masterPartSetIds(setId: string): string[] | undefined {
  const g = masterGroupOfPrimary(setId);
  if (!g) return undefined;
  const importedSubsets = g.subsets.filter((s) => isImportedSet(s.setId));
  if (importedSubsets.length === 0) return undefined;
  return [g.primary, ...importedSubsets.sort((a, b) => a.order - b.order).map((s) => s.setId)];
}
/**
 * Normaliza un `:setId` a su PRINCIPAL cuando es un subset de un grupo cuyo principal está importado
 * (CA-71: si el principal NO está importado, el subset se queda como su propio set). Devuelve el id
 * canónico y si hubo normalización (para exponer `canonicalSetId`).
 */
export function normalizeMasterSetId(setId: string): { canonicalId: string; normalized: boolean } {
  const sub = masterGroupOfSubset(setId);
  if (sub && isImportedSet(sub.group.primary)) {
    return { canonicalId: sub.group.primary, normalized: true };
  }
  return { canonicalId: setId, normalized: false };
}
/** Expansión de `GET /buylist/cards`/`GET /catalog/cards`: `setId IN partSetIds` si es master combinado. */
export function expandSetIdFilter(setId: string): string[] {
  return masterPartSetIds(setId) ?? [setId];
}
/** Etiqueta del bloque de un set-id dentro de un master combinado (principal → su nombre; subset → label). */
function partLabelOf(partSetId: string, group: MasterSetGroup): string {
  if (partSetId === group.primary) return group.label;
  return group.subsets.find((s) => s.setId === partSetId)?.label ?? partSetId;
}

/**
 * v1.33 (P-27, §4.31d): pliega un listado de sets para los dropdowns (`GET /catalog/sets`,
 * `GET /buylist/sets`): un subset de un master combinado se COLAPSA en la fila del principal
 * (Celebrations aparece UNA sola vez) y esa entrada gana `partSetIds`. CA-71: si el principal no está
 * en el listado, el subset se conserva como su propia entrada. Un set normal pasa sin cambio.
 */
export function foldSetsForDropdown<T extends CardSetDTO>(sets: T[]): T[] {
  const present = new Set(sets.map((s) => s.id));
  const droppedSubsets = new Set<string>();
  const partsByPrimary = new Map<string, string[]>();
  for (const g of MASTER_SET_GROUPS) {
    if (!present.has(g.primary)) continue; // CA-71
    const importedSubsets = g.subsets
      .filter((su) => present.has(su.setId))
      .sort((a, b) => a.order - b.order);
    if (importedSubsets.length === 0) continue;
    for (const su of importedSubsets) droppedSubsets.add(su.setId);
    partsByPrimary.set(g.primary, [g.primary, ...importedSubsets.map((s) => s.setId)]);
  }
  return sets
    .filter((s) => !droppedSubsets.has(s.id))
    .map((s) => {
      const partSetIds = partsByPrimary.get(s.id);
      return partSetIds ? { ...s, partSetIds } : s;
    });
}

/** v1.80 (P-71): `CardDTO.setPtcgoCode` sale de la MISMA fila del set que `setName` (proyección del mock). */
function ptcgoCodeOfSet(setId: string): string | null {
  return mockSets.find((s) => s.id === setId)?.ptcgoCode ?? null;
}

function card(
  id: string,
  name: string,
  number: string,
  rarity: string,
  setId: string,
  setName: string,
  supertype = 'Pokémon',
  subtypes: string[] = ['Basic'],
  img = IMG,
): CardDTO {
  return {
    id,
    externalId: id,
    name,
    number,
    rarity,
    supertype,
    subtypes,
    setId,
    setName,
    setPtcgoCode: ptcgoCodeOfSet(setId),
    imageSmallUrl: `${img}/${number}.png`,
    imageLargeUrl: `${img}/${number}_hires.png`,
    // v1.6-finish: se sobre-escribe por CARD_FINISHES abajo; default seguro ["normal"].
    availableFinishes: ['normal'],
  };
}

/**
 * v1.6-finish: acabados disponibles por carta (derivados de tcgplayer.prices al importar).
 * `normal` va primero para que el cotizador arranque en Normal por defecto. Las cartas
 * no listadas quedan en ["normal"] (sellado, o filas históricas sin re-sync).
 */
const CARD_FINISHES: Record<string, Finish[]> = {
  'c-charizard': ['normal', 'reverse_holo', 'holofoil'],
  'c-blastoise': ['normal', 'holofoil'],
  'c-pikachu': ['normal', 'reverse_holo'],
  'c-zapdos': ['normal', 'holofoil'],
  'c-eevee': ['normal', 'reverse_holo'],
  'c-machamp': ['normal', 'reverse_holo'],
  'c-pikachu-ir': ['holofoil'],
  'c-latias-sir': ['holofoil'],
  'c-milotic-fa': ['holofoil'],
  // A2 (IDS-F11 a/b/e): casilla SOLO `normal` con ligas en otros acabados (`mockCardVersions`): «Promo de Liga» en Holo
  // (un acabado ≠ casilla) y «Prize Pack» en Reverse Holo + Holo (dos, ninguno el de la casilla). Es la carta sembrada
  // «E2E League Bird» del stack real, en el simulador.
  'c-pawmi-sv08': ['normal'],
};

export const mockCards: CardDTO[] = ([
  // Base Set clásicas (raw/graded).
  card('c-charizard', 'Charizard', '4', 'Rare Holo', 'base1', 'Base Set', 'Pokémon', ['Stage 2']),
  // MOCK QA-PRM-UX: promo tcgcsv SIN precio (PRICE_PENDING) y sin stock ⇒ la ficha dice «Precio pendiente», no «Agotada».
  card('c-promo-pending', 'Pikachu ex', '107', 'Promo', 'svp', 'Promos de evento', 'Pokémon', ['Basic', 'ex']),
  card('c-blastoise', 'Blastoise', '2', 'Rare Holo', 'base1', 'Base Set', 'Pokémon', ['Stage 2']),
  card('c-pikachu', 'Pikachu', '58', 'Common', 'base1', 'Base Set'),
  card('c-zapdos', 'Zapdos', '16', 'Rare Holo', 'base1', 'Base Set'),
  // Solo la imagen apunta a Eevee (Jungle #51); el set se queda en base1 para no mover los agregados de Master Set.
  card('c-eevee', 'Eevee', '51', 'Reverse Holo', 'base1', 'Base Set', 'Pokémon', ['Basic'], 'https://images.pokemontcg.io/base2'),
  card('c-machamp', 'Machamp', '8', 'Uncommon', 'base1', 'Base Set', 'Pokémon', ['Stage 2']),
  // Rarezas modernas (Scarlet & Violet) para poblar el filtro de rareza agrupado.
  card('c-pikachu-ir', 'Pikachu ex', '238', 'Illustration Rare', 'sv08', 'Surging Sparks', 'Pokémon', ['Basic', 'ex'], SV),
  card('c-latias-sir', 'Latias ex', '242', 'Special Illustration Rare', 'sv08', 'Surging Sparks', 'Pokémon', ['Basic', 'ex'], SV),
  card('c-milotic-fa', 'Milotic ex', '213', 'Ultra Rare', 'sv08', 'Surging Sparks', 'Pokémon', ['Stage 1', 'ex'], SV),
  // A2: carta común de un solo acabado (`normal`) con productos de liga en otros acabados (ver CARD_FINISHES).
  card('c-pawmi-sv08', 'Pawmi', '74', 'Common', 'sv08', 'Surging Sparks', 'Pokémon', ['Basic'], SV),
  // Productos sellados (sin rareza ni condición; nombre = producto).
  card('c-sealed-sv08-box', 'Surging Sparks Booster Box', '', '', 'sv08', 'Surging Sparks', 'Sealed', [], SV),
  card('c-sealed-sv06-etb', 'Twilight Masquerade ETB', '', '', 'sv06', 'Twilight Masquerade', 'Sealed', [], SV),
] as CardDTO[]).map((c) => ({ ...c, availableFinishes: CARD_FINISHES[c.id] ?? ['normal'] }))
  // v1.33-master-set-multipart (P-27): 25 cartas por parte de Celebrations (holofoil-only, como el
  // set real). Se generan para que el binder COMBINADO muestre 50 y ejerza la colisión de numeración.
  .concat(celebrationsCards());

/**
 * v1.33-master-set-multipart (P-27): genera las cartas de las DOS partes de Celebrations.
 * Cada parte tiene 25 cartas holofoil numeradas "1".."25" (la numeración COLISIONA entre partes a
 * propósito: dos "#1" que el separador por bloque desambigua, §4.31f). Suman 50 = el master combinado.
 */
function celebrationsCards(): CardDTO[] {
  const CEL = 'https://images.pokemontcg.io/cel25';
  const mk = (setId: string, setName: string, n: number): CardDTO => ({
    id: `c-${setId}-${n}`,
    externalId: `${setId}-${n}`,
    name: `${setName} #${n}`,
    number: String(n),
    rarity: 'Holo Rare',
    supertype: 'Pokémon',
    subtypes: ['Basic'],
    setId,
    setName,
    setPtcgoCode: ptcgoCodeOfSet(setId),
    imageSmallUrl: `${CEL}/${n}.png`,
    imageLargeUrl: `${CEL}/${n}_hires.png`,
    availableFinishes: ['holofoil'],
  });
  return [
    ...Array.from({ length: 25 }, (_, i) => mk('cel25', 'Celebrations', i + 1)),
    ...Array.from({ length: 25 }, (_, i) => mk('cel25c', 'Classic Collection', i + 1)),
  ];
}

const cardById = (id: string) => mockCards.find((c) => c.id === id)!;

/**
 * MOCK v1.51-b — réplica del `card` que las TRES superficies de línea de compra sirven
 * (`POST /checkout/quote`, `POST /checkout/guest/quote`, `GET /orders/:orderId`):
 * `OrderItemCardDTO`, NO un `CardDTO`.
 *
 * Existe para que el simulador no vuelva a mentir. Antes el mock devolvía el `CardDTO`
 * completo del fixture y el carrito se veía impecable en `dev` y en los e2e mientras en
 * producción llegaba sin miniatura y sin sufijo de condición. Aquí se sirve EXACTAMENTE lo
 * que el backend sirve: los ocho campos congelados + `imageSmallUrl` resuelta en lectura
 * (clave siempre presente; `null` legítimo — lo modela `c-zapdos`, ver abajo).
 */
export function orderItemCard(l: ListingDTO): OrderItemCardDTO {
  return {
    cardId: l.card.id,
    name: l.card.name,
    setName: l.card.setName,
    number: l.card.number,
    productType: l.productType,
    // v1.51-c: los tres viajan como `null` con la CLAVE PRESENTE (el checkout los congela
    // tal cual salen de columnas nullables de `InventoryItem`), no omitidos. El fixture lo
    // replica: si sirviera `undefined` volvería a divergir de lo que el backend manda.
    rawCondition: l.rawCondition ?? null,
    gradingCompany: l.gradingCompany ?? null,
    gradeValue: l.gradeValue ?? null,
    // El backend la resuelve por join sobre `cardId`; en el fixture el join siempre acierta.
    // El caso `null` (fila `Card` inexistente o columna nula) lo ejercitan los tests de vista.
    imageSmallUrl: l.card.imageSmallUrl ?? null,
  };
}

/**
 * Valor de referencia de mercado por carta (MXN centavos) para el cotizador de
 * buylist. `null` = sin dato de mercado → cotización "precio pendiente" (lado
 * adquisición; el comprador nunca lo ve). Zapdos queda sin referencia a propósito.
 */
export const mockReferenceByCardId: Record<string, number | null> = {
  'c-charizard': 4850000,
  'c-blastoise': 128000,
  'c-pikachu': 9500,
  'c-zapdos': null,
  'c-eevee': 22000,
  'c-machamp': 45000,
  'c-pikachu-ir': 180000,
  'c-latias-sir': 950000,
  'c-milotic-fa': 210000,
};

// ---- M10: Config (diales). Va ANTES del catálogo porque el catálogo DERIVA de estos diales. ----
export let mockSettings: SettingsDTO = {
  // §CREDITO-TIENDA §5: semillas (nace apagado).
  storeCreditEnabled: 'off',
  storeCreditBonusPct: 10,
  storeCreditScope: ['raw'],
  // §PRECIO-EVIDENCIA: mismo valor por defecto que el servidor.
  priceEvidenceMode: 'shadow',
  // MOCK §IDS.7: seed del contrato (75). El simulador no re-precia el español al moverlo (los precios de `c-ids-*` son literales).
  spanishMarketPct: 75,
  shippingFeeCents: 17500,
  // 💰 v1.109 (§4-G.12 punto 3, MOCK con los defaults del contrato): los tres CON IVA INCLUIDO (dueño 2026-10-24).
  directShipCardsFeeCents: 10000,
  directShipSealedFeeCents: 17500,
  directShipFreeFromCents: 400000,
  // §ENV3 (MOCK, defaults del servidor): apagado hasta publicar.
  shipV3Enabled: 'off',
  shipSkydropxMaxPerMin: 60,
  shipCacheTtlS: 21600,
  // §AC.11 (MOCK): diales de accesorios con sus defaults del contrato.
  energyBundlePriceCents: 2000,
  accessorySuggestionCount: 3,
  aportacionPct: 70,
  ivaPct: 16,
  salesMarkupPct: 10,
  stripeFeePct: 3.6,
  stripeFeeFixedCents: 300,
  buylistCapPerRequestCents: 300000,
  buylistCapPerMonthCents: 1000000,
  ineThresholdCents: 300000,
  repoCapPerCardCents: 5000000,
  // §M10 «DIEZ diales» del ciclo de buylist (defaults del contrato).
  buylistOfferIssueDeadlineBusinessDays: 7,
  buylistOfferAcceptDeadlineBusinessDays: 2,
  buylistShipDeadlineBusinessDays: 3,
  buylistMinimumRequestCents: 50000,
  buylistShippingFeeCents: 18000,
  buylistMinimumOfferNetCents: 20000,
  buylistOperatorOfferCapCents: 150000,
  buylistShipmentConfirmAlertBusinessDays: 5,
  buylistOfferReissueAlertCount: 2,
  buylistVariantPositionCap: 10,
  fxBufferPct: 3,
  // Coherente con `mockFxWorld` a propósito: es **el mismo ajuste** (`fx_manual_override_rate`)
  // visto por la otra puerta (§M2-F.5). Dos superficies del simulador que discrepan sobre el mismo
  // número de dinero son la clase de mentira que ya costó un bloqueante en este panel.
  fxManualOverrideRate: 19,
  pricingProviderRaw: 'pokemontcg_io',
  pricingProviderGraded: 'pokemonpricetracker',
  pricingProviderSealed: 'manual',
  // v1.14-price-ingest: proveedor de la ingesta masiva. Seed recomendado por contrato §M10.
  priceProvider: 'pokemontcg_io',
  catalogSyncFromDate: '2024/01/01',
  // v1.51-one-dial (M-48 —era `M-46`, v1.54(1)): DIAL ÚNICO del gancho (contrato §M10; **seed real = `off`**, fail-closed,
  // y la clave es NUEVA ⇒ ningún entorno la tiene). MOCK: el fixture lo representa YA ENCENDIDO
  // —como un entorno donde el dueño lo prendió a mano— para poder ejercitar las tres superficies
  // sin backend. El gate y el interruptor son SERVER-SIDE y no se simulan: apagarlo aquí desde M10
  // no apaga las cifras del mock, y encenderlo aquí NO gasta un crédito (no hay ingest en el mock).
  gradingHookEnabled: 'on',
  // 💰 v1.80.8.5 (§M2 `M2-PF`): MOCK con el seed del contrato (decisión del dueño 2026-10-04).
  premiumFloorSalePublish: { mode: 'only', rarities: ['Double Rare', 'Rare Holo EX'] },
  // ⭐ MOCK §M4-SHIP.19.19.12 — los diales de envío con su SEED del contrato (fail-closed: Skydropx
  // apagado y compra `disabled`). Para ver la ventana de cuatro pasos en la demo se enciende en
  // «Configuración › Envíos», como lo haría el dueño.
  shippingProvider: 'off',
  shippingLabelPurchase: 'disabled',
  skydropxOriginAddressTemplateId: null,
  shippingPreferredCarriers: ['ninetynineminutes'],
  shippingDropoffPoints: {
    ninetynineminutes: {
      name: 'Punto99 · Periférico Sur 4249',
      address: 'Av. Periférico Sur 4249, Jardines de la Montaña, 14210 CDMX',
    },
  },
  shippingConsignmentNote: '49101600',
  shippingPackageRuleBoxMinCards: 60,
  // v1.80.12.9 (§19.29.8): seed MX$1,000 (`HECHOS.md:62`).
  skydropxLowBalanceCents: 100000,
  // 💰 Control del gasto (§19.29.8): seeds = `HECHOS.md:62` / `PROJECT §Z.3`.
  operatorLabelCap24hCents: 250000,
  shippingLabelReissueMaxPerShipment: 1,
  spendAlertsDisabled: [],
  spendAlertLabelCapWarnPct: 80,
  spendAlertShipmentCancelCount: 2,
  spendAlertPersonCancelCount24h: 3,
  spendAlertChargeDriftImmediateCents: 2000,
  spendAlertExtraChargeImmediateCents: 15000,
  spendAlertCancelRefundDays: 3,
  spendAlertLabelNotShippedDays: 3,
  shippingTrackingPollMinutes: 60,
  shippingExternalTrackingRegister: false,
  shippingInsuranceTiers: [
    { coverageCents: 250000, costCents: 2500, measuredAt: '2026-10-04' },
    { coverageCents: 1000000, costCents: 17000, measuredAt: '2026-10-04' },
  ],
  shippingLabelFormat: 'standard',
  // ⭐ v1.87⟨wishlist⟩ (§WSH.2). Sin interruptor: la lista de deseos siempre está activa (WSH-ON-F1).
  wishlistMaxPerAccount: 20,
  // v1.113⟨portada⟩ (§DYN.3, MOCK con los seeds de M-93): Destacadas 60/8/2/7/06:00 y tope PSA 3 000 créditos/día.
  featuredPoolSize: 60,
  featuredRandomSlots: 8,
  featuredNewArrivalSlots: 2,
  featuredNewArrivalWindowDays: 7,
  featuredRotationHour: 6,
  gradedEstimateDailyCreditCap: 3000,
  wishlistMaxIvaMode: 'with_iva',
  wishlistDailyMailCap: 3,
  wishlistMailWindowMin: 30,
  wishlistTargetMarginPct: 15,
  wishlistMarginBasis: 'cost',
  sealedRestockMaxPendingPerEmail: 5,
};
/**
 * ⭐⭐ **EL DIAL DE TRASLACIÓN, EN SU PROPIA VARIABLE Y ⛔ FUERA DE `mockSettings`** (contrato v1.75,
 * `N-IVA9-2`, candado `IVA-8(f)`).
 *
 * Vivía dentro de `mockSettings` porque el contrato decía que el dial entraba en
 * `GET /admin/settings` como solo-lectura. **Era falso** —la clave nunca estuvo en el
 * `SETTING_DTO_MAP` del backend— y v1.75 lo corrigió: su única superficie de lectura es
 * `GET /admin/settings/iva-transfer`.
 *
 * ⛔ **Que esté fuera es la mitad del candado, no un detalle de organización:** dentro de
 * `mockSettings`, `setMockSettings` —que es `PUT /admin/settings`— podía moverlo con un patch, y el
 * simulador habría ofrecido **una segunda puerta al dial** que el servidor real cierra con
 * `422 VALIDATION_ERROR`. **Seed real = 100**, y aquí igual: el mock no inventa una posición de
 * margen distinta de la sembrada.
 *
 * ⛔ **Se mueve SOLO con `applyMockIvaTransfer`**, que es `PUT /admin/settings/iva-transfer`.
 */
let mockIvaTransferPct = 100;

/**
 * ⭐⭐ **CRITERIO 196 — LA SEMILLA GUARDA `L`; `P` SE DERIVA DEL MISMO DIAL QUE EL SERVIDOR.**
 *
 * *«con el dial en un valor distinto del default, el modo mock no muestra una cifra que el sistema
 * real no produciría»*. Si estos literales fueran `displayPriceCents`, mover el dial de traslación
 * desde su propia pantalla de admin **no movería un solo precio del catálogo simulado**: la vitrina
 * diría `MX$100` mientras el checkout cobraría sobre `116`. **Parecería real y estaría mal**, que es
 * la frase exacta del criterio.
 *
 * ⇒ El fixture guarda el **precio de lista `L`** —que es lo que estos números ya eran— y
 * `deriveMockListing` calcula `P = round(L × (1 + t·r))` con **`t` y `r` leídos de `mockSettings`**,
 * la misma fila que la pantalla del dial escribe.
 */
type MockListingSeed = Omit<ListingDTO, 'displayPriceCents' | 'ivaIncluded' | 'ivaRatePct' | 'version' | 'finishLabel'> & {
  /** `L` — precio de lista, **sin IVA**. Es lo que el admin teclea y lo que el P&L recupera. */
  listPriceCents?: number;
  /** MOCK §IDS: versión de la pieza; ausente ⇒ inglés sin liga (I-1: lo existente queda `en`). */
  version?: ListingDTO['version'];
};

/**
 * D9 (`docs/specs/D9_COMISION.md` §2.1-2.2): `P = ceilPeso(M / (1 − pct × (1 + IVA)))` por unidad. Réplica del servidor
 * SOLO para el mock; el front real nunca la calcula (`frontend-never-multiplies`). Carta 10000 ⇒ 10500.
 */
export function mockCardDisplayPriceCents(marketCents: number): number {
  const divisor = 1 - (mockSettings.stripeFeePct / 100) * (1 + mockSettings.ivaPct / 100);
  return Math.ceil(marketCents / divisor / 100) * 100;
}

/**
 * `P = round(L × (1 + t·r))`, **la misma expresión que `backend/src/common/money.ts`**, con el dial
 * de traslación (`t`) y la tasa (`r`) vivos.
 *
 * ⛔ **Esto NO contradice «el frontend nunca multiplica».** Esa regla gobierna el **código de
 * producción**, que consume `displayPriceCents` tal como llega. Aquí no hay servidor: esto **es** el
 * simulador del servidor, y su trabajo es producir la cifra que el servidor produciría. La
 * alternativa —clavar `P` en el fixture— es exactamente el defecto que el criterio 196 nombra.
 */
function deriveMockListing(seed: MockListingSeed): ListingDTO {
  const { listPriceCents, version = EN_DEFAULT_VERSION, ...rest } = seed;
  const r = mockSettings.ivaPct / 100;
  const t = mockIvaTransferPct / 100;
  return {
    ...rest,
    // MOCK §IDS.5: el servidor deriva `finishLabel` con `finishLabelOf(finish, stampLabel)`.
    version,
    finishLabel: mockFinishLabelOf(rest.finish, version.stamp?.label),
    ...(listPriceCents != null
      ? { displayPriceCents: mockCardDisplayPriceCents(Math.round(listPriceCents * (1 + t * r))) }
      : {}),
    ivaIncluded: true,
    ivaRatePct: mockSettings.ivaPct,
  };
}

/**
 * Vitrina de "Compra": SOLO inventario publicado con precio de venta fijado
 * (sellable=true, `listPriceCents != null`). Nunca "precio pendiente" (v1.1).
 */
const mockListingSeeds: MockListingSeed[] = [
  {
    inventoryItemId: 'inv-1001',
    card: cardById('c-charizard'),
    productType: 'graded',
    finish: 'normal',
    gradingCompany: 'PSA',
    gradeValue: '9',
    // v1.2: gradeada identificada por empresa + grado + certNumber (verificable en la graduadora).
    certNumber: '82749163',
    referenceValue: { status: 'priced', referenceMxnCents: 4850000, source: 'pokemonpricetracker', capturedDate: '2026-08-13' },
    priceBasis: 'market' as const,
    listPriceCents: 5335000,
    sellable: true,
  },
  {
    inventoryItemId: 'inv-1002',
    card: cardById('c-blastoise'),
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'normal',
    referenceValue: { status: 'priced', referenceMxnCents: 128000, source: 'pokemontcg_io', capturedDate: '2026-08-13' },
    priceBasis: 'market' as const,
    listPriceCents: 140800,
    sellable: true,
  },
  // v1.38-grouped-listings (P-30): dos copias FÍSICAS más del MISMO Blastoise raw NM normal.
  // Comparten K = (c-blastoise, raw, raw:NM, normal) con inv-1002 ⇒ el catálogo AGRUPA las tres en
  // UNA sola publicación (stockCount=3), no tres filas. El add-to-cart sigue por-pieza (units[]).
  {
    inventoryItemId: 'inv-1002b',
    card: cardById('c-blastoise'),
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'normal',
    referenceValue: { status: 'priced', referenceMxnCents: 128000, source: 'pokemontcg_io', capturedDate: '2026-08-13' },
    priceBasis: 'market' as const,
    listPriceCents: 140800,
    sellable: true,
  },
  {
    inventoryItemId: 'inv-1002c',
    card: cardById('c-blastoise'),
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'normal',
    referenceValue: { status: 'priced', referenceMxnCents: 128000, source: 'pokemontcg_io', capturedDate: '2026-08-13' },
    // Precio manual por pieza distinto (§4.26b): el grupo muestra el más barato «desde».
    priceBasis: 'market' as const,
    listPriceCents: 145000,
    sellable: true,
  },
  {
    inventoryItemId: 'inv-1003',
    card: cardById('c-pikachu'),
    productType: 'raw',
    rawCondition: 'NM',
    // v1.6-finish: la misma carta en distinto acabado = listing separado (aquí Reverse Holo).
    finish: 'reverse_holo',
    referenceValue: { status: 'priced', referenceMxnCents: 9500, source: 'pokemontcg_io', capturedDate: '2026-08-13' },
    priceBasis: 'market' as const,
    listPriceCents: 10450,
    sellable: true,
  },
  {
    inventoryItemId: 'inv-1004',
    card: cardById('c-eevee'),
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'reverse_holo',
    referenceValue: { status: 'priced', referenceMxnCents: 22000, source: 'pokemontcg_io', capturedDate: '2026-08-13' },
    priceBasis: 'market' as const,
    listPriceCents: 24200,
    sellable: true,
  },
  {
    inventoryItemId: 'inv-1005',
    card: cardById('c-pikachu-ir'),
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'holofoil',
    referenceValue: { status: 'priced', referenceMxnCents: 180000, source: 'pokemontcg_io', capturedDate: '2026-08-13' },
    priceBasis: 'market' as const,
    listPriceCents: 198000,
    sellable: true,
  },
  {
    inventoryItemId: 'inv-1006',
    card: cardById('c-latias-sir'),
    productType: 'graded',
    finish: 'normal',
    gradingCompany: 'CGC',
    gradeValue: '9.5',
    certNumber: '01245678',
    referenceValue: { status: 'priced', referenceMxnCents: 950000, source: 'pokemonpricetracker', capturedDate: '2026-08-13' },
    priceBasis: 'market' as const,
    listPriceCents: 1045000,
    sellable: true,
  },
  {
    inventoryItemId: 'inv-1007',
    card: cardById('c-milotic-fa'),
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'holofoil',
    referenceValue: { status: 'priced', referenceMxnCents: 210000, source: 'pokemontcg_io', capturedDate: '2026-08-13' },
    // §MIV (MIV-E1 paso c, criterio 864): la carta del simulador con PRECIO A MANO. La ficha no muestra
    // mercado (ni con IVA ni sin él) aunque la referencia viaje — la UI obedece `priceBasis`.
    priceBasis: 'override' as const,
    listPriceCents: 231000,
    sellable: true,
  },
  // Sellado: precio manual del admin en MXN, sin rareza/condición (finish siempre normal).
  {
    inventoryItemId: 'inv-1008',
    card: cardById('c-sealed-sv08-box'),
    productType: 'sealed',
    sealedSubtype: 'box',
    finish: 'normal',
    referenceValue: { status: 'priced', referenceMxnCents: 320000, source: 'manual', capturedDate: '2026-08-13' },
    priceBasis: 'market' as const,
    listPriceCents: 320000,
    sellable: true,
  },
  {
    inventoryItemId: 'inv-1009',
    card: cardById('c-sealed-sv06-etb'),
    productType: 'sealed',
    sealedSubtype: 'etb',
    finish: 'normal',
    referenceValue: { status: 'priced', referenceMxnCents: 105000, source: 'manual', capturedDate: '2026-08-12' },
    priceBasis: 'market' as const,
    listPriceCents: 105000,
    sellable: true,
  },
  ...idsMockSeeds(),
  ...ballMockSeeds(),
];

/**
 * MOCK §IDS (pendiente de servidor): dos cartas con versiones, FUERA de `mockCards` para no mover binder, master set
 * ni conteos de set. `c-ids-pikachu-057` = forma 2×N (sin liga Holo + Prize Pack Holo + Prize Pack Cosmos Holo, en y
 * es); `c-ids-dedenne-084` = forma 2×2 estándar (No holo, en/es + Prize Pack en/es); `c-ids-poffin-6` = peor caso de
 * filas (sin liga + 6 de liga = 7 filas, 14 burbujas). Precios = `L` sin IVA; el
 * español ≈ 75 % del inglés (dial `spanishMarketPct`), como lo calcularía el servidor.
 */
/**
 * §BALL: `c-ball-noctowl-078` = Noctowl 78 de Prismatic Evolutions con reverse normal y dos versiones con patrón (Poké Ball,
 * Master Ball), cada una con SU precio (no el del reverse normal). Solo ficha/carrito; el resto del catálogo no cambia.
 */
function ballMockSeeds(): MockListingSeed[] {
  // UNA carta real y coherente (BALL-25): Noctowl 78 de Prismatic Evolutions (PRE). `PRE` no está en `mockSets`: se fija aquí.
  const noc = {
    ...card('c-ball-noctowl-078', 'Noctowl', '78', 'Uncommon', 'sv8pt5', 'Prismatic Evolutions', 'Pokémon', ['Stage 1'], 'https://images.pokemontcg.io/sv8pt5'),
    setPtcgoCode: 'PRE',
    availableFinishes: ['reverse_holo'] as Finish[],
  };
  const PB = { code: 'poke_ball', label: 'Poke Ball Pattern' };
  const MB = { code: 'master_ball', label: 'Master Ball Pattern' };
  const piece = (id: string, language: 'en' | 'es', pattern: { code: string; label: string } | null, listPriceCents: number): MockListingSeed => ({
    inventoryItemId: id,
    card: noc,
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'reverse_holo',
    version: {
      // Forma real del servidor (D13): `version.key` del patrón = `en.<code>`, y `optionKey` = esa misma clave (sin liga).
      key: pattern ? `${language}.${pattern.code}` : language,
      language,
      stamp: null,
      ...(pattern ? { pattern } : {}),
    },
    referenceValue: language === 'es' ? { status: 'pending', source: 'pokemontcg_io' } : { status: 'priced', referenceMxnCents: listPriceCents, source: 'pokemontcg_io', capturedDate: '2026-12-11' },
    priceBasis: 'market' as const,
    listPriceCents,
    sellable: true,
  });
  return [
    // Stock propio por versión (no se suma): base 3, Poké Ball 2, Master Ball 1.
    piece('inv-ball-n-en', 'en', null, 1600),
    piece('inv-ball-n-en-2', 'en', null, 1600),
    piece('inv-ball-n-en-3', 'en', null, 1600),
    piece('inv-ball-n-pb-en', 'en', PB, 8220),
    piece('inv-ball-n-pb-en-2', 'en', PB, 8220),
    piece('inv-ball-n-mb-en', 'en', MB, 31000),
  ];
}

function idsMockSeeds(): MockListingSeed[] {
  const pika = { ...card('c-ids-pikachu-057', 'Pikachu ex', '57', 'Double Rare', 'sv08', 'Surging Sparks', 'Pokémon', ['Basic', 'ex'], SV), availableFinishes: ['holofoil'] as Finish[] };
  const dede = { ...card('c-ids-dedenne-084', 'Dedenne', '84', 'Common', 'sv08', 'Surging Sparks', 'Pokémon', ['Basic'], SV), availableFinishes: ['normal'] as Finish[] };
  const PP = { type: 'prize_pack' as const, label: null, productId: 648703 };
  const COSMOS = { type: 'prize_pack' as const, label: 'Cosmos Holo', productId: 703900 };
  const DPP = { type: 'prize_pack' as const, label: null, productId: 648800 };
  // Peor caso de filas (IDS-F3: «2×N con 6 filas a 360 px»; máx 6 productos de liga por carta, DEVOPS_NOTES §108.1):
  // la fila sin liga (dos acabados ⇒ rótulo sin acabado) + 6 filas de liga, dos de ellas del mismo tipo y acabado
  // («Left/Right Stamp», D-IDS-6 ⇒ el rótulo añade `stamp.label`).
  const poff = { ...card('c-ids-poffin-6', 'Buddy-Buddy Poffin', '144', 'Uncommon', 'sv08', 'Surging Sparks', 'Trainer', ['Item'], SV), availableFinishes: ['normal', 'reverse_holo'] as Finish[] };
  const PF = {
    left: { type: 'prize_pack' as const, label: 'Left Stamp', productId: 650001 },
    right: { type: 'prize_pack' as const, label: 'Right Stamp', productId: 650002 },
    cosmos: { type: 'prize_pack' as const, label: 'Cosmos Holo', productId: 650003 },
    league: { type: 'league' as const, label: null, productId: 650004 },
    champ: { type: 'championship' as const, label: null, productId: 650005 },
    staff: { type: 'staff' as const, label: null, productId: 650006 },
  };
  const ref = (cents: number | undefined) =>
    cents == null
      ? ({ status: 'pending', source: 'pokemontcg_io' } as const)
      : ({ status: 'priced', referenceMxnCents: cents, source: 'pokemontcg_io', capturedDate: '2026-11-02' } as const);
  const piece = (
    id: string,
    c: CardDTO,
    finish: Finish,
    language: 'en' | 'es',
    stamp: StampDTO | null,
    listPriceCents: number,
  ): MockListingSeed => ({
    inventoryItemId: id,
    card: c,
    productType: 'raw',
    rawCondition: 'NM',
    finish,
    version: { key: stamp ? `${language}.${stamp.productId}` : language, language, stamp },
    // §IDS.2 / 959: el español nunca exhibe valor de mercado (`referenceMxnCents` null).
    referenceValue: language === 'es' ? ref(undefined) : ref(listPriceCents),
    priceBasis: 'market' as const,
    listPriceCents,
    sellable: true,
  });
  return [
    piece('inv-ids-p-en', pika, 'holofoil', 'en', null, 17240),
    piece('inv-ids-p-es', pika, 'holofoil', 'es', null, 12930),
    piece('inv-ids-p-pp-en', pika, 'holofoil', 'en', PP, 7760),
    piece('inv-ids-p-pp-es', pika, 'holofoil', 'es', PP, 5820),
    piece('inv-ids-p-cos-en', pika, 'holofoil', 'en', COSMOS, 41380),
    piece('inv-ids-p-cos-es', pika, 'holofoil', 'es', COSMOS, 31030),
    piece('inv-ids-d-en', dede, 'normal', 'en', null, 2590),
    piece('inv-ids-d-es', dede, 'normal', 'es', null, 1940),
    piece('inv-ids-d-pp-en', dede, 'normal', 'en', DPP, 4310),
    piece('inv-ids-d-pp-es', dede, 'normal', 'es', DPP, 3230),
    piece('inv-ids-f-en', poff, 'normal', 'en', null, 1500),
    piece('inv-ids-f-en-rh', poff, 'reverse_holo', 'en', null, 2200),
    piece('inv-ids-f-es', poff, 'normal', 'es', null, 1130),
    piece('inv-ids-f-l-en', poff, 'normal', 'en', PF.left, 3000),
    piece('inv-ids-f-l-es', poff, 'normal', 'es', PF.left, 2250),
    piece('inv-ids-f-r-en', poff, 'normal', 'en', PF.right, 3100),
    piece('inv-ids-f-r-es', poff, 'normal', 'es', PF.right, 2330),
    piece('inv-ids-f-lg-en', poff, 'reverse_holo', 'en', PF.league, 4000),
    piece('inv-ids-f-lg-es', poff, 'reverse_holo', 'es', PF.league, 3000),
    piece('inv-ids-f-c-en', poff, 'holofoil', 'en', PF.cosmos, 9000),
    piece('inv-ids-f-c-es', poff, 'holofoil', 'es', PF.cosmos, 6750),
    piece('inv-ids-f-ch-en', poff, 'holofoil', 'en', PF.champ, 12000),
    piece('inv-ids-f-ch-es', poff, 'holofoil', 'es', PF.champ, 9000),
    piece('inv-ids-f-st-en', poff, 'holofoil', 'en', PF.staff, 15000),
    piece('inv-ids-f-st-es', poff, 'holofoil', 'es', PF.staff, 11250),
  ];
}

/**
 * El catálogo simulado, **ya derivado**. Es un `const` con **identidad estable** —treinta y ocho
 * sitios lo importan por referencia— así que el re-derivado tras mover el dial se hace **en sitio**
 * (`refreshMockListings`), ⛔ nunca reasignando el array.
 */
export const mockListings: ListingDTO[] = mockListingSeeds.map(deriveMockListing);

/**
 * ⭐ **Re-deriva el catálogo cuando el dial se mueve.** Lo llama `applyMockIvaTransfer` (y
 * `setMockSettings`, porque `ivaPct` también entra en `P`).
 *
 * ⛔ **Muta los elementos, no la variable**: `mockListings.length = 0` + `push` mantiene la misma
 * referencia de array. Reasignar `mockListings` dejaría a todos los importadores apuntando al array
 * viejo — un fixture congelado que *parece* vivo, que es el mismo defecto del criterio 196 con otro
 * disfraz.
 */
/**
 * ⭐ **`L` (precio de LISTA, sin IVA) de una pieza del fixture** — el dato que `ListingDTO` ⛔ ya no
 * lleva, porque §M10-IVA.3 lo retiró de la superficie pública.
 *
 * Existe para las **superficies de admin del simulador**, donde `PROJECT §Q.5` dice que *«el admin
 * NO se convierte en superficie solo-con-IVA: ve base, IVA, neto, exhibido y dial»*. Sin él, el gate
 * de ROI del gancho de grading compararía un estimado de mercado (**neto**) contra el precio
 * **exhibido** (con IVA dentro) — peras y manzanas, con un 16 % de sesgo en el umbral.
 *
 * ⛔ No se recupera dividiendo `P / (1+t·r)`: **el redondeo no es invertible** y eso inventaría un
 * `L` que puede diferir en un centavo del real.
 */
export function mockListPriceCents(inventoryItemId: string): number | null {
  return mockListingSeeds.find((x) => x.inventoryItemId === inventoryItemId)?.listPriceCents ?? null;
}

export function refreshMockListings(): void {
  const derived = mockListingSeeds.map(deriveMockListing);
  mockListings.length = 0;
  mockListings.push(...derived);
}

// ===== v1.44-graded-estimate: «gancho de grading» (PROJECT §O, contrato §DTOs base) =====
// MOCK: pendiente de backend real. Reproduce lo que el SERVIDOR ya resolvió, nunca su cálculo:
//   * `mockGradedEstimatesByCardId` = lo que la FICHA recibe (`gradedEstimates`, SIN gatear).
//   * `mockGradingHighlightGrades` = los grados que el BADGE pinta (dial `highlightGrades`, hoy ["10"]).
//   * `mockGradingShowcaseCardIds` = la lista YA CURADA Y ORDENADA por el gate de ROI (teja + vitrina).
//     El orden es un dato del fixture, no un cálculo del cliente: la ganancia neta, el costo de gradeo
//     y el margen NUNCA viajan ni se derivan aquí (§22 R5 / SEC-A1).
// Cobertura deliberada de estados (§22.7):
//   - c-blastoise / c-pikachu-ir → dos grados + destacadas (bloque en ficha + badge + vitrina).
//   - c-milotic-fa → dos grados y NO destacada: ficha CON bloque y teja SIN badge. Estado NORMAL
//     (la ficha informa, la teja promueve), no un bug.
//   - c-eevee → un solo grado con dato (PROJECT §O.3(1): «se muestra el que exista»).
//   - c-pikachu → sin estimados: no se pinta nada, en ninguna superficie.
const gradedEstimate = (
  gradeValue: string,
  referenceMxnCents: number,
  capturedDate = '2026-08-22',
  finish: Finish = 'normal',
): GradedEstimateDTO => ({
  gradingCompany: 'PSA',
  gradeValue,
  gradeKey: `graded:PSA:${gradeValue}`,
  finish,
  // `source` se OMITE SIEMPRE (contrato): es lo que hace INDISTINGUIBLE la fase manual de la
  // automática para el cliente. `status` siempre "priced" — un `pending` está prohibido aquí.
  estimate: { status: 'priced', referenceMxnCents, capturedDate },
});

export const mockGradedEstimatesByCardId: Record<string, GradedEstimateDTO[]> = {
  // Orden: grado descendente (el servidor lo garantiza). El cliente NO debe depender de él.
  'c-blastoise': [gradedEstimate('10', 2_900_000), gradedEstimate('9', 1_450_000)],
  // §PSA-ACABADO: el estimado lleva el acabado PRINCIPAL de lo que la carta vende (primaryFinishOf de sus
  // listings): holofoil-only para Pikachu IR / Milotic FA; el único ejemplar de Eevee es Reverse Holo.
  'c-pikachu-ir': [gradedEstimate('10', 1_250_000, undefined, 'holofoil'), gradedEstimate('9', 620_000, undefined, 'holofoil')],
  'c-milotic-fa': [gradedEstimate('10', 980_000, undefined, 'holofoil'), gradedEstimate('9', 300_000, undefined, 'holofoil')],
  'c-eevee': [gradedEstimate('10', 145_000, undefined, 'reverse_holo')],
};

/** Dial `highlightGrades` del servidor: qué grados pinta el badge (hoy, una sola cifra). */
const mockGradingHighlightGrades = ['10'];

/**
 * MOCK del recurso de config `GET/PUT /admin/pricing/graded-estimates` (§M2). Los escalones son el
 * seed de PROJECT §O.2.1 en centavos: contiguos `[min, max)`, arrancando en 0 y con el ÚLTIMO
 * abierto (`maxValueMxnCents: null`). `enabled` es ESPEJO del dial M10 (se edita en M10, no aquí).
 */
export let mockGradedEstimateConfig: GradedEstimateConfigDTO = {
  enabled: true,
  grades: ['10', '9'],
  highlightGrades: [...mockGradingHighlightGrades],
  freshnessDays: 30,
  minUpsidePct: 30,
  // v1.50.2 — seeds del contrato: el override MANUAL no decae (`null`), la cota superior de
  // magnitud es 100×, la muestra mínima del ingest 5 y el estadístico publicado la mediana.
  // v1.50.3: el override manual SÍ caduca (criterio 109) — antes `null` («no decae»).
  manualFreshnessDays: 30,
  maxRawMultiple: 100,
  minSampleCount: 5,
  sourceStat: 'median',
  // ⛔ v1.113 (§DYN.3, I-5): sin `ingestMaxCardsPerRun` — el servidor ya no lo devuelve.
  gradingCostTiers: [
    { minValueMxnCents: 0, maxValueMxnCents: 200_000, costMxnCents: 70_000 },
    { minValueMxnCents: 200_000, maxValueMxnCents: 500_000, costMxnCents: 110_000 },
    { minValueMxnCents: 500_000, maxValueMxnCents: 1_000_000, costMxnCents: 180_000 },
    { minValueMxnCents: 1_000_000, maxValueMxnCents: 2_000_000, costMxnCents: 300_000 },
    { minValueMxnCents: 2_000_000, maxValueMxnCents: 5_000_000, costMxnCents: 600_000 },
    { minValueMxnCents: 5_000_000, maxValueMxnCents: null, costMxnCents: 1_200_000 },
  ],
};

/**
 * Aplica un PUT parcial al mock. Reproduce las dos cosas del contrato que la UI debe respetar:
 * `gradingCostTiers` se **reemplaza completo** y `enabled` se **ignora** (vive en M10). La
 * validación I1–I7 es SERVER-SIDE: el mock no la simula (el editor la previene en cliente y el
 * backend real la aplica de verdad).
 */
export function setMockGradedEstimateConfig(patch: Partial<GradedEstimateConfigDTO>) {
  const { enabled: _ignored, ...rest } = patch;
  mockGradedEstimateConfig = {
    ...mockGradedEstimateConfig,
    ...rest,
    enabled: mockSettings.gradingHookEnabled === 'on',
  };
}

/**
 * MOCK de la ESCRITURA del gancho: `POST /admin/pricing/override` con
 * `intent:"graded_estimate"` escribe **exactamente** la fila que la ficha lee. Upsert por
 * `(cardId, gradeValue)`, ordenado por grado descendente como lo garantiza el servidor.
 *
 * **Divergencia consciente del mock:** el backend real escribe UNA fila que tienen DOS lectores
 * (el estimado del storefront y `marketReferenceMxnCents` de M1 › Gradeadas); el fixture guarda dos
 * proyecciones, y solo el intent `graded_estimate` alimenta la del storefront. Alimentarla también
 * desde `market` haría que «Fijar valor» de M1 publicara un estimado en cartas con slab publicado
 * — justo el caso que INV-D obliga a OMITIR en el storefront y que este fixture no modela.
 */
export function setMockGradedEstimate(
  cardId: string,
  gradeValue: string,
  cents: number,
  finish: Finish = 'normal',
): void {
  // §PSA-ACABADO: upsert por (carta, grado, ACABADO); otro acabado no se toca.
  const list = (mockGradedEstimatesByCardId[cardId] ?? []).filter(
    (e) => !(e.gradeValue === gradeValue && e.finish === finish),
  );
  list.push(gradedEstimate(gradeValue, cents, new Date().toISOString().slice(0, 10), finish));
  list.sort((a, b) => Number(b.gradeValue) - Number(a.gradeValue));
  mockGradedEstimatesByCardId[cardId] = list;
}

/** Resultado del gate de ROI (server-side) + orden `sort=grading_showcase`, ya resuelto. */
export const mockGradingShowcaseCardIds = ['c-blastoise', 'c-pikachu-ir'];

/**
 * `gradingHighlight` de un grupo de la REJILLA: presencia ⇔ el gate de ROI **y** el de confianza se
 * cumplieron (los dos server-side; el cliente jamás ve el criterio, solo su resultado). Solo raw,
 * solo los grados del dial, y solo si esos grados tienen dato (money-safe: sin cifra no hay
 * marcador).
 */
function mockGradingHighlightFor(g: GroupedListingSummaryDTO): GradedEstimateDTO[] | undefined {
  if (g.productType !== 'raw') return undefined;
  if (!mockGradingShowcaseCardIds.includes(g.card.id)) return undefined;
  const all = mockGradedEstimatesByCardId[g.card.id] ?? [];
  // Se ITERA leyendo gradeValue (nunca por índice).
  const shown = all.filter((e) => mockGradingHighlightGrades.includes(e.gradeValue));
  return shown.length > 0 ? shown : undefined;
}

// ===== v1.38-grouped-listings (P-30): agrupación de SINGLES para GET /catalog/cards* =====
// gradeKey canónico (== gradeKeyFor del backend): "raw:NM" | "graded:PSA:9". Encapsula condición/grado.
export function gradeKeyOf(l: ListingDTO): string {
  if (l.productType === 'graded') return `graded:${l.gradingCompany ?? ''}:${l.gradeValue ?? ''}`;
  return `raw:${l.rawCondition ?? 'NM'}`;
}

/** ¿la pieza (unit) pertenece al grupo? Match por K sin gradeKey en el DTO por-pieza. */
export function unitMatchesGroup(u: ListingDTO, g: GroupedListingDTO): boolean {
  if (u.productType !== g.productType || u.finish !== g.finish) return false;
  if (g.productType === 'graded') return u.gradingCompany === g.gradingCompany && u.gradeValue === g.gradeValue;
  return (u.rawCondition ?? 'NM') === (g.rawCondition ?? 'NM');
}

/**
 * Agrupa piezas SINGLES vendibles en publicaciones únicas (K = cardId, productType, gradeKey, finish).
 * Money-safe: excluye no-vendibles, sin precio y sellado (H9). displayPriceCents del grupo = MÍNIMO;
 * representativeInventoryItemId = la pieza más barata. stockCount = nº de piezas del grupo.
 *
 * ⭐ **ESTE `filter` ES LA PARIDAD `H9` DEL MOCK, y está MEDIDA (D-EQ-3, 2026-09-13).** `mockListings`
 * SÍ trae piezas `productType:'sealed'` (`inv-1008` box, `inv-1009` etb) porque las consumen la
 * bóveda y el back-office, así que leyendo solo el fixture parece que la rejilla de Compra pintaría
 * sellado en desarrollo y nada contra el servidor. **No es así, y se comprobó renderizando:**
 * `CatalogView` con `?productType=sealed` en modo mock da **0 tejas / «Ninguna carta coincide»**,
 * igual que el servidor real (`GET /catalog/cards?productType=sealed` ⇒ `total: 0`). El mock **no**
 * miente aquí. ⛔ Quien quite este `filter` reintroduce la mentira: la rejilla pintaría en
 * desarrollo dos productos que el backend nunca devuelve.
 */
/**
 * MOCK §MIV (v1.90⟨miv⟩, `API_CONTRACT §MIV.2`) — el mercado CON IVA de la ficha de carta, **ESCRITO**, no
 * calculado: `M + round(M × 16 / 100)` hecho a mano para la tasa de fábrica del simulador (`ivaPct: 16`).
 * Indexado por la pieza representativa del grupo. Lo emite el agrupador **solo** si el grupo es
 * `market` con referencia (el `iff` de §MIV.2); una pieza que no esté aquí ⇒ clave ausente ⇒ la ficha
 * no pinta el bloque (que es exactamente lo que el contrato pide ante un servidor sin §MIV).
 *
 * ⚠️ Si se cambia `ivaPct` en el panel simulado, estas cifras NO se mueven (son literales a propósito:
 * la cuenta es del servidor, `marketDisplayCentsOf`). El criterio 862 se mide contra el backend.
 */
const MOCK_MARKET_DISPLAY_CENTS: Readonly<Record<string, number>> = {
  'inv-1001': 5626000, // 4,850,000 neto
  'inv-1002': 148480, // 128,000 neto
  'inv-1002b': 148480,
  'inv-1002c': 148480,
  'inv-1003': 11020, // 9,500 neto
  'inv-1004': 25520, // 22,000 neto
  'inv-1005': 208800, // 180,000 neto
  'inv-1006': 1102000, // 950,000 neto
  // inv-1007 (Milotic) va por precio a mano (override): sin mercado en la ficha, sin cifra aquí.
};

export function groupMockListings(items: ListingDTO[]): GroupedListingDTO[] {
  const singles = items.filter(
    (l) => l.sellable && l.displayPriceCents != null && (l.productType === 'raw' || l.productType === 'graded'),
  );
  const map = new Map<string, ListingDTO[]>();
  for (const l of singles) {
    // §IDS.5: K += (language, stampedProductId) — `version.key` los codifica a los dos.
    const key = [l.card.id, l.productType, gradeKeyOf(l), l.finish, l.version.key].join('|');
    const bucket = map.get(key);
    if (bucket) bucket.push(l);
    else map.set(key, [l]);
  }
  const groups: GroupedListingDTO[] = [];
  for (const bucket of map.values()) {
    const sorted = [...bucket].sort((a, b) => (a.displayPriceCents ?? 0) - (b.displayPriceCents ?? 0));
    const rep = sorted[0];
    const group: GroupedListingDTO = {
      representativeInventoryItemId: rep.inventoryItemId,
      card: rep.card,
      version: rep.version,
      finishLabel: rep.finishLabel,
      productType: rep.productType as 'raw' | 'graded',
      finish: rep.finish,
      rawCondition: rep.rawCondition,
      gradeKey: gradeKeyOf(rep),
      gradingCompany: rep.gradingCompany,
      gradeValue: rep.gradeValue,
      stockCount: sorted.length,
      // §M10-IVA.3 — el «desde» del grupo es el `P` del representante: **ya lleva el IVA dentro**.
      displayPriceCents: rep.displayPriceCents!,
      ivaIncluded: rep.ivaIncluded,
      ivaRatePct: rep.ivaRatePct,
      // v2.0: el basis del grupo = el del REPRESENTANTE (la pieza más barata).
      priceBasis: rep.priceBasis,
      referenceValue: rep.referenceValue,
      currency: 'MXN',
    };
    // §MIV.2: presente ⇔ basis `market` con referencia; la cifra es la ESCRITA arriba.
    const marketDisplay = MOCK_MARKET_DISPLAY_CENTS[rep.inventoryItemId];
    if (rep.priceBasis === 'market' && rep.referenceValue.referenceMxnCents != null && marketDisplay != null) {
      group.referenceDisplayCents = marketDisplay;
    }
    groups.push(group);
  }
  return groups;
}

/**
 * v1.50.2: el DTO de la REJILLA (`GroupedListingSummaryDTO`) — el de la ficha MENOS las dos señales
 * de precio de D2 (`priceBasis`, `referenceValue`) y MÁS `gradingHighlight`. Se deriva del mismo
 * agrupador para que rejilla y ficha no puedan divergir en stock, precio ni representante.
 *
 * El marcador es ADITIVO y OPCIONAL: se OMITE (nunca `[]`) cuando la carta no se promociona, sea
 * porque no pasa el gate de ROI o porque su cifra no es confiable. **Las dos causas producen la
 * misma salida a propósito** (§22.7): el motivo no viaja.
 */
export function groupMockSummaries(items: ListingDTO[]): GroupedListingSummaryDTO[] {
  return groupMockListings(items).map((g) => {
    const {
      priceBasis: _priceBasis,
      referenceValue: _referenceValue,
      referenceDisplayCents: _referenceDisplayCents, // §MIV.2: ⛔ no entra en la rejilla.
      ...rest
    } = g;
    // MOCK §IDS.5: el servidor da el `optionKey` de su entrada en la ficha (el enlace de la teja lo lleva).
    const summary: GroupedListingSummaryDTO = { ...rest, versionOptionKey: mockOptionKeyOf(rest.version, rest.finish) };
    const highlight = mockGradingHighlightFor(summary);
    if (highlight) summary.gradingHighlight = highlight;
    return summary;
  });
}

/** Ficha agrupada de una carta (GET /catalog/cards/:cardId): grupos + units por-pieza (cheapest-first). */
export function mockGroupedDetail(cardId: string): GroupedListingDetailResponse {
  const cardUnits = mockListings.filter(
    (l) =>
      l.card.id === cardId &&
      l.sellable &&
      l.displayPriceCents != null &&
      (l.productType === 'raw' || l.productType === 'graded'),
  );
  const card = cardUnits[0]?.card ?? mockCards.find((c) => c.id === cardId);
  if (!card) throw new ApiFixtureNotFound('Card not found');
  const units = [...cardUnits].sort((a, b) => (a.displayPriceCents ?? 0) - (b.displayPriceCents ?? 0));
  const listings = groupMockListings(cardUnits);
  // v1.44: `gradedEstimates` vive en la RAÍZ (nivel CARTA) y NO va gateado por el ROI. Solo se emite
  // si la carta tiene grupos RAW publicados; sin ningún grado, el campo se OMITE (nunca `[]`).
  const estimates = listings.some((l) => l.productType === 'raw')
    ? mockGradedEstimatesByCardId[card.id]
    : undefined;
  return {
    card,
    // MOCK QA-PRM-UX: sin producto en PRICE_PENDING en los mocks de ficha ⇒ agotada/normal.
    pricePending: cardId === 'c-promo-pending' && cardUnits.length === 0,
    listings,
    units,
    // MOCK §IDS.5: `versions[]` con el orden y la omisión de agotadas del servidor.
    versions: mockVersionOptions(listings),
    ...(estimates && estimates.length > 0 ? { gradedEstimates: estimates } : {}),
    // MOCK §MKT.A: fecha de resolución del precio e imagen og absoluta (la grande de pokemontcg.io).
    pricedAsOf: '2026-10-16',
    ogImageUrl: card.imageLargeUrl,
  };
}

/**
 * MOCK §MKT.B — feed de `GET /catalog/sitemap`: una entrada por ficha a la venta. Cartas: cardId
 * distinto entre los listados vendibles raw/graded; sellado: una entrada por grupo (su
 * `representativeItemId`, que abre `/sellado/<id>`). ⛔ No paginado.
 */
export function mockSitemap(): import('@/types/contract').SitemapResponse {
  const generatedAt = '2026-10-16T12:00:00.000Z';
  const cardIds = Array.from(
    new Set(
      mockListings
        .filter((l) => l.sellable && (l.productType === 'raw' || l.productType === 'graded'))
        .map((l) => l.card.id),
    ),
  );
  const items: import('@/types/contract').SitemapEntry[] = [
    ...cardIds.map((id) => ({ type: 'card' as const, id, lastmod: '2026-10-15' })),
    ...mockSealedGroups.map((g) => ({
      type: 'sealed' as const,
      id: g.representativeItemId,
      lastmod: '2026-10-15',
    })),
  ];
  return { items, generatedAt };
}

/** Facetas dinámicas de Compra (contrato GET /catalog/facets) — sobre lo publicado. */
export const mockFacets: CatalogFacetsDTO = {
  rarities: Array.from(
    new Set(mockListings.map((l) => l.card.rarity).filter((r): r is string => !!r)),
  ),
  sets: mockSets
    .filter((s) => mockListings.some((l) => l.card.setId === s.id))
    .map((s) => ({ id: s.id, name: s.name, releaseDate: s.releaseDate, year: s.year }))
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0)),
  productTypes: Array.from(new Set(mockListings.map((l) => l.productType))),
  sealedSubtypes: Array.from(
    new Set(mockListings.map((l) => l.sealedSubtype).filter((s): s is NonNullable<typeof s> => !!s)),
  ),
  // v1.6-finish: distinct de InventoryItem.finish sobre lo publicado (para el filtro de acabado).
  finishes: Array.from(new Set(mockListings.map((l) => l.finish))),
  // MOCK §IDS.5 (v1.116.2): idiomas presentes en lo publicado (orden en, es) y si hay alguna pieza de liga. Sin conteos.
  languages: (['en', 'es'] as const).filter((lang) => mockListings.some((l) => l.version.language === lang)),
  stamped: mockListings.some((l) => l.version.stamp != null),
  price: {
    minCents: Math.min(...mockListings.map((l) => l.displayPriceCents ?? 0)),
    maxCents: Math.max(...mockListings.map((l) => l.displayPriceCents ?? 0)),
    currency: 'MXN',
  },
};

export const mockHoldings: HoldingDTO[] = [
  {
    inventoryItemId: 'inv-1002',
    folio: 'INV-000102',
    card: cardById('c-blastoise'),
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'reverse_holo',
    ownershipStatus: 'settled',
    status: 'in_custody',
    referenceValue: { status: 'priced', referenceMxnCents: 128000, capturedDate: '2026-08-13' },
    // Settled y sin envío → retirable.
    shipmentState: null,
    activeShipmentId: null,
    withdrawable: true,
    withdrawableReason: null,
  },
  {
    inventoryItemId: 'inv-1006',
    folio: 'INV-000106',
    card: cardById('c-latias-sir'),
    productType: 'graded',
    finish: 'normal',
    gradingCompany: 'CGC',
    gradeValue: '9.5',
    certNumber: '01245678',
    ownershipStatus: 'pending',
    status: 'in_custody',
    referenceValue: { status: 'priced', referenceMxnCents: 950000, capturedDate: '2026-08-13' },
    // Pending → no retirable (aún no liquidada), sin envío activo. v1.80.7: el motivo viaja con el flag.
    shipmentState: null,
    activeShipmentId: null,
    withdrawable: false,
    withdrawableReason: 'pending',
  },
  {
    inventoryItemId: 'inv-1008',
    folio: 'INV-000108',
    card: cardById('c-sealed-sv08-box'),
    productType: 'sealed',
    sealedSubtype: 'box',
    // v1.42 (BLOQ-2a): identidad RESUELTA server-side — el cliente ve la CAJA sellada, no el single ancla.
    sealedProductId: 'sp-sv08-box',
    sealedProductName: 'Surging Sparks Booster Box',
    sealedImageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/590412_in_1000x1000.jpg',
    sealedCondition: 'mint',
    finish: 'normal',
    ownershipStatus: 'settled',
    status: 'in_custody',
    referenceValue: { status: 'priced', referenceMxnCents: 320000, capturedDate: '2026-08-13' },
    // v1.17: EN RETIRO — envío activo `enviado` (shp-7001 lo contiene). NO retirable (ya en un envío).
    // El badge "EN RETIRO" hace deep-link a /shipments/shp-7001.
    shipmentState: 'enviado',
    activeShipmentId: 'shp-7001',
    withdrawable: false,
    withdrawableReason: 'in_withdrawal',
  },
  {
    inventoryItemId: 'inv-1010',
    folio: 'INV-000110',
    card: cardById('c-zapdos'),
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'holofoil',
    ownershipStatus: 'settled',
    status: 'in_custody',
    // Precio pendiente en portafolio: se excluye del total (no rompe el cálculo).
    referenceValue: { status: 'pending' },
    // Settled y sin envío → retirable (aunque su precio esté pendiente).
    shipmentState: null,
    activeShipmentId: null,
    withdrawable: true,
    withdrawableReason: null,
  },
];

export const mockPortfolio = {
  totalValueMxnCents: 543200,
  pendingPriceCount: 1,
  currency: 'MXN' as const,
};

/**
 * Genera una serie de tendencia de portafolio determinista (contrato §3,
 * GET /vault/portfolio/history). Termina en el valor actual del portafolio y
 * crea un histórico suave con leve tendencia + ruido reproducible.
 */
const RANGE_DAYS: Record<PortfolioRange, number> = {
  '5d': 5,
  '15d': 15,
  '1m': 30,
  '3m': 90,
  '6m': 180,
  '1y': 365,
  ytd: 226, // 1 ene 2026 → 14 ago 2026 (aprox, para el mock)
  all: 420,
};

export function generatePortfolioHistory(range: PortfolioRange): PortfolioHistoryResponse {
  const days = RANGE_DAYS[range];
  const end = mockPortfolio.totalValueMxnCents;
  const costBasis = 400000;
  const start = Math.round(end * 0.82); // ~+22% en el rango largo; los cortos se recortan abajo
  const today = new Date('2026-08-14T00:00:00Z');
  const points: PortfolioPointDTO[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setUTCDate(today.getUTCDate() - i);
    const progress = days > 1 ? (days - 1 - i) / (days - 1) : 1;
    // ruido determinista via seno; amplitud proporcional al valor.
    const noise = Math.sin((i + range.length) * 1.3) * end * 0.02;
    const value = Math.round(start + (end - start) * progress + noise);
    points.push({
      date: d.toISOString().slice(0, 10),
      valueMxnCents: Math.max(0, value),
      costBasisMxnCents: costBasis,
    });
  }
  // Forzar el último punto al valor actual real del portafolio.
  if (points.length > 0) points[points.length - 1].valueMxnCents = end;

  const first = points[0];
  const last = points[points.length - 1];
  const absMxnCents = last.valueMxnCents - first.valueMxnCents;
  const pct = first.valueMxnCents === 0 ? null : Math.round((absMxnCents / first.valueMxnCents) * 10000) / 100;
  const direction = absMxnCents > 0 ? 'up' : absMxnCents < 0 ? 'down' : 'flat';
  return { range, points, change: { absMxnCents, pct, direction } };
}

/**
 * MOCK v1.9-set-chart: serie PÚBLICA del valor de mercado del "set destacado" para el hero
 * (contrato GET /catalog/featured-set/value-history). El set destacado lo resuelve el backend;
 * aquí devolvemos Surging Sparks como espejo del catálogo. Datos SOBRIOS: valor agregado alto
 * (suma de ~184 cartas priceadas) con una tendencia mensual leve (~+2.7%), NO un rally fabricado.
 * Termina en un valor "de hoy" determinista y crea el histórico con ruido reproducible.
 */
const FEATURED_SET_REF = {
  id: 'sv08',
  name: 'Surging Sparks',
  series: 'Scarlet & Violet',
  releaseDate: '2024/11/08',
} as const;

const SET_RANGE_DAYS: Record<SetValueRange, number> = {
  '5d': 5,
  '15d': 15,
  '1m': 30,
  '3m': 90,
  '6m': 180,
  '1y': 365,
  ytd: 226,
  all: 300, // el set salió nov-2024; la serie real solo crece desde que se sembró el snapshot
};

export function generateFeaturedSetValueHistory(range: SetValueRange): SetValueHistoryResponse {
  const days = SET_RANGE_DAYS[range];
  const end = 131920000; // MX$1,319,200 — suma de las cartas priceadas del set (referencia)
  const start = Math.round(end * 0.973); // ~+2.7% en el rango de 1m (movimiento sobrio)
  const today = new Date('2026-08-14T00:00:00Z');
  const points: SetValuePointDTO[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setUTCDate(today.getUTCDate() - i);
    const progress = days > 1 ? (days - 1 - i) / (days - 1) : 1;
    // Ruido determinista via seno; amplitud contenida (~0.4% del valor) para no simular volatilidad.
    const noise = Math.sin((i + range.length) * 1.1) * end * 0.004;
    const value = Math.round(start + (end - start) * progress + noise);
    points.push({
      date: d.toISOString().slice(0, 10),
      valueMxnCents: Math.max(0, value),
      pricedCardCount: 182 + (i % 3 === 0 ? 2 : i % 2 === 0 ? 1 : 0),
    });
  }
  if (points.length > 0) {
    points[points.length - 1].valueMxnCents = end;
    points[points.length - 1].pricedCardCount = 184;
  }
  const first = points[0];
  const last = points[points.length - 1];
  const absMxnCents = last ? last.valueMxnCents - first.valueMxnCents : 0;
  const pct =
    !first || first.valueMxnCents === 0 ? null : Math.round((absMxnCents / first.valueMxnCents) * 10000) / 100;
  const direction = absMxnCents > 0 ? 'up' : absMxnCents < 0 ? 'down' : 'flat';
  return { set: { ...FEATURED_SET_REF }, range, points, change: { absMxnCents, pct, direction } };
}

/**
 * MOCK v1.9-set-chart: serie recién sembrada — hay set pero aún NO hay historial (points: []).
 * El "estado honesto" del hero (§7.18) debe decir "Recopilando historial" en vez de fabricar curva.
 */
export const mockFeaturedSetHistoryEmpty: SetValueHistoryResponse = {
  set: { ...FEATURED_SET_REF },
  range: '1m',
  points: [],
  change: { absMxnCents: 0, pct: null, direction: 'flat' },
};

/**
 * MOCK v1.9-set-chart: no hay ningún CardSet para graficar (set: null). El hero degrada sin
 * error: se omite el bloque de gráfica y el panel anónimo cae a su forma previa.
 */
export const mockFeaturedSetHistoryNull: SetValueHistoryResponse = {
  set: null,
  range: '1m',
  points: [],
  change: { absMxnCents: 0, pct: null, direction: 'flat' },
};

export const mockOrders: OrderSummaryDTO[] = [
  // v1.68 (§4-R.5): `orderNumber` viaja SIEMPRE en `GET /orders` como `string | null`. Ya no es un
  // «MOCK: pendiente de contrato»: el contrato lo declara. `null` = pedido anterior al folio.
  { id: 'ord-9001', orderNumber: 'TCG-009001', status: 'settled', totalCents: 168520, createdAt: '2026-08-10T18:20:00Z', settledAt: '2026-08-10T18:22:00Z' },
  // `pending` con reserva viva: `reservedUntil` NO se escribe aquí — lo proyecta `api.ts` desde el
  // simulador de reservas (`lib/mock/reservation.ts`), que es quien la renueva en un `200 reused`.
  { id: 'ord-9002', orderNumber: 'TCG-009002', status: 'pending', totalCents: 58300, createdAt: '2026-08-13T09:05:00Z' },
  // v1.51-c: pedido ANTIGUO cuyo `cardSnapshot` quedó incompleto (ver `mockOrderDetailLegacy`).
  // Se sirve desde el mock para que el render degradado sea VISIBLE en `dev`/e2e, no solo en un
  // test: la grieta anterior existió justamente porque el simulador servía datos más completos
  // que el backend y todo se veía impecable en local. Sin folio (`null`): la columna cae al `id`.
  { id: 'ord-9003', orderNumber: null, status: 'settled', totalCents: 79129, createdAt: '2024-11-02T17:40:00Z', settledAt: '2024-11-02T17:41:00Z' },
];

export const mockOrderDetail: OrderDetailDTO = {
  id: 'ord-9001',
  status: 'settled',
  createdAt: '2026-08-10T18:20:00Z',
  settledAt: '2026-08-10T18:22:00Z',
  /*
   * ⭐⭐ **`IVA_EXCLUSIVE`, Y NI UNA CIFRA CAMBIA — ES EL FIXTURE DEL CRITERIO 190.**
   *
   * Este pedido se liquidó el **2026-08-10**, ⇒ **antes del corte del IVA**. *Un pedido ya cobrado
   * ⛔ no se reinterpreta solo*: sigue cumpliendo la identidad vieja
   * `total == subtotal + iva + fee` (`140800 + 22528 + 5192 == 168520`) y su renglón de IVA
   * **sí suma**, porque así se cobró.
   *
   * ⭐ **Y por eso vale como fixture, no solo como dato**: el mock sirve hoy las **dos**
   * convenciones a la vez —ésta y la `IVA_INCLUSIVE` que `computeBreakdown` produce para los
   * pedidos nuevos—, así que cualquiera puede ver en `dev` que el rótulo lo decide **la fila** y no
   * un ajuste global. Un mock con una sola convención no puede enseñar esa diferencia.
   */
  breakdown: {
    subtotalCents: 140800,
    ivaCents: 22528,
    ivaRatePct: 16,
    processingFeeCents: 5192,
    totalCents: 168520,
    currency: 'MXN',
    priceConvention: 'IVA_EXCLUSIVE',
    ivaIncluded: false,
  },
  // v1.51-b: la línea de un pedido NO trae un `CardDTO` — trae el snapshot congelado + la
  // miniatura resuelta en lectura. El mock lo replica pieza por pieza.
  items: [
    {
      inventoryItemId: 'inv-1002',
      card: orderItemCard(mockListings.find((l) => l.inventoryItemId === 'inv-1002') ?? mockListings[0]),
      unitPriceCents: 140800,
    },
  ],
  cfdiStatus: 'registrado',
  invoiceRequested: false,
};

/**
 * MOCK v1.51-c (contrato §4 «Tolerancia del histórico»; ARCHITECTURE §5.2.9) — el acta de un
 * pedido ANTIGUO cuyo `OrderItem.cardSnapshot` quedó INCOMPLETO. No es un error del backend:
 * `cardSnapshot` es una columna `Json` que PostgreSQL no valida y el blob lo escribió una
 * versión anterior de nuestro propio código. `GET /orders/:orderId` responde `200` con
 * `HistoricalOrderItemCardDTO` (todo hecho congelado opcional) y el front DEGRADA por campo.
 *
 * Las tres líneas son los tres casos que importan:
 *  1. blob COMPLETO (lo que escribe el checkout vigente, invariante de escritura intacto);
 *  2. blob PARCIAL: sin `setName` ni `productType` ⇒ el subtítulo se compone solo con `#4` y
 *     no se pinta adorno de condición (no se infiere el tipo desde qué claves llegaron);
 *  3. blob VACÍO: solo `imageSmallUrl: null` ⇒ etiqueta neutra + pozo de papel, SIN enlace a
 *     ficha (no hay `cardId`) y sin miniatura (sin `cardId` no hay join que hacer).
 *
 * El `breakdown` sale de columnas de `Order` y `unitPriceCents` de columna propia de
 * `OrderItem`: por eso los importes están INTACTOS aunque el blob no diga nada.
 */
export const mockOrderDetailLegacy: OrderDetailDTO = {
  id: 'ord-9003',
  status: 'settled',
  createdAt: '2024-11-02T17:40:00Z',
  settledAt: '2024-11-02T17:41:00Z',
  // Pedido de **2024**: `IVA_EXCLUSIVE` sin discusión (criterio **190**). `65500 + 10480 + 3149 == 79129`.
  breakdown: {
    subtotalCents: 65500,
    ivaCents: 10480,
    ivaRatePct: 16,
    processingFeeCents: 3149,
    totalCents: 79129,
    currency: 'MXN',
    priceConvention: 'IVA_EXCLUSIVE',
    ivaIncluded: false,
  },
  items: [
    {
      inventoryItemId: 'inv-legacy-1',
      card: orderItemCard(mockListings[0]),
      unitPriceCents: 45000,
    },
    {
      inventoryItemId: 'inv-legacy-2',
      card: {
        cardId: 'c-pikachu',
        name: 'Pikachu',
        number: '58',
        // sin `setName`, sin `productType`, sin condición: el acta no los registró.
        imageSmallUrl: 'https://images.pokemontcg.io/base1/58.png',
      },
      unitPriceCents: 12500,
    },
    {
      inventoryItemId: 'inv-legacy-3',
      // El peor caso del contrato: blob ausente/no-objeto ⇒ `card` SOLO con `imageSmallUrl`.
      card: { imageSmallUrl: null },
      unitPriceCents: 8000,
    },
  ],
  cfdiStatus: 'no_aplica',
  invoiceRequested: false,
};

/**
 * ⚠️ **Fila mock, NO el DTO.** `isTerminal` es **server-derived** (contrato §6/§11, v1.51): no
 * puede vivir en la fixture porque las ramas mock MUTAN el `status` en memoria (`respondSellRequest`,
 * `paySpeiBuylist`, …) y un booleano guardado se quedaría mintiendo en cuanto la solicitud cambiara
 * de estado. Lo pone la PROYECCIÓN del servidor falso, igual que el backend real.
 */
export type MockSellRequestRow = Omit<SellRequestDTO, 'isTerminal'> & {
  /**
   * ⚠️ **Columnas CONGELADAS de la oferta — viven en la FILA, no en el DTO.** Espejan
   * `SellRequest.offerState / offerSentAt / offerGrossCents / offerShippingFeeCents /
   * offerNetCents / offerAcceptDeadlineAt / acceptedAt` del backend. El cliente NUNCA ve
   * `offerState` (le filtraría el orden de magnitud de nuestro tope interno): lo consume
   * `mockSellOffer` para decidir si hay oferta, exactamente como `offerPublicDTO` en el backend.
   */
  offerState?: 'pending_authorization' | 'sent' | 'cancelled' | null;
  offerSentAt?: string | null;
  offerGrossCents?: number | null;
  offerShippingFeeCents?: number | null;
  offerNetCents?: number | null;
  offerAcceptDeadlineAt?: string | null;
  offerAcceptedAt?: string | null;
  /** v1.51.3 (D36/D37): snapshot de la dirección de ORIGEN. */
  pickupAddress?: PickupAddressSnapshotDTO | null;
  /** 💰 rev BSD-1: la guía del vendedor (`SellRequest.shipmentCarrier/shipmentTrackingNumber`), que viaja en `offer`. */
  offerCarrier?: string | null;
  offerTrackingNumber?: string | null;
};

/**
 * ⚠️ **La ÚNICA derivación del set terminal que existe en el frontend, y vive en el SERVIDOR
 * FALSO — no en una pantalla.**
 *
 * Espeja `backend/src/common/sell-request-states.ts` (`SELL_REQUEST_TERMINAL_STATES`, los CUATRO
 * de `PROJECT.md` §P.1 / criterio 113). No es la quinta copia que ARCHITECTURE §4.39c mandó
 * borrar: aquella la consultaba una VISTA para decidir qué botones ofrecer teniendo el dato del
 * servidor a mano. Ésta existe porque en modo mock **no hay servidor que lo derive**, y su único
 * consumidor son las proyecciones de abajo. **Ninguna pantalla la importa; si alguna lo hace,
 * la copia volvió.**
 */
const MOCK_TERMINAL_SELL_REQUEST_STATUSES: ReadonlySet<SellRequestStatus> = new Set([
  'pagada',
  'rechazada',
  'abandonada',
  'expirada',
]);

/**
 * Proyección del servidor falso para la **LISTA** (`GET /buylist/requests`): añade lo que el
 * backend real deriva (§4.39c sitio 9) y **descarta las columnas de la oferta**.
 *
 * ⚠️ El descarte es la parte importante: el contrato (v1.51.8) dice que `offer` y los campos de
 * estado de la oferta viajan **solo en el DETALLE**. Si el servidor falso los repartiera en la
 * lista, el frontend podría llegar a depender de algo que el backend real no manda.
 */
export function mockSellRequestDTO(row: MockSellRequestRow): SellRequestDTO {
  const {
    offerState: _offerState,
    offerSentAt: _offerSentAt,
    offerGrossCents: _offerGrossCents,
    offerShippingFeeCents: _offerShippingFeeCents,
    offerNetCents: _offerNetCents,
    offerAcceptDeadlineAt: _offerAcceptDeadlineAt,
    offerAcceptedAt: _offerAcceptedAt,
    pickupAddress: _pickupAddress,
    offerCarrier: _offerCarrier,
    offerTrackingNumber: _offerTrackingNumber,
    ...dto
  } = row;
  // 💰 Espejo de `toCustomerSellRequestDTO` (v1.51.4 §6 + errata BSD-1.4 punto 8): en `expirada` + `no_offer`/`not_continued`
  // el total y las cuatro cifras de cada línea viajan `null` EXPLÍCITO (la clave viaja, el valor no).
  if (mockMoneyRedacted(row)) {
    return {
      ...dto,
      isTerminal: true,
      quotedTotalCents: null,
      items: dto.items.map((i) => ({ ...i, quotedPriceCents: null, approvedPriceCents: null, offeredPriceCents: null, marketMxnCents: null })),
    };
  }
  return { ...dto, isTerminal: MOCK_TERMINAL_SELL_REQUEST_STATUSES.has(row.status) };
}

/** BSD-1.4 punto 8: el conjunto que redacta el servidor (`MONEY_REDACTED_EXPIRY`). */
function mockMoneyRedacted(row: Pick<MockSellRequestRow, 'status' | 'expiredReason'>): boolean {
  return row.status === 'expirada' && (row.expiredReason === 'no_offer' || row.expiredReason === 'not_continued');
}

/**
 * MOCK del `terms` que **renderiza el backend** con las MISMAS plantillas del correo
 * (`offerTermsCopy` en `backend/src/modules/buylist/buylist-mail.templates.ts`). Está aquí
 * —del lado del servidor falso— y **no** en el catálogo i18n del front a propósito: el contrato
 * manda estos dos strings como DATO precisamente para que la pantalla y el correo no puedan
 * decir cosas distintas (§23.5a). Una copia en `messages/*.json` sería la segunda plantilla que
 * rompe la identidad en el primer cambio de copy.
 */
function mockOfferTerms(locale: 'es' | 'en'): SellOfferPublicDTO['terms'] {
  return locale === 'en'
    ? {
        perLineConditionLabel: 'only if it arrives Near Mint',
        consequence:
          "If a card doesn't arrive Near Mint we don't buy it, we don't pay for it and we send it back: you have 7 days to arrange the return, at your cost, and after 30 days it is considered abandoned. Rejecting one card does NOT cancel the purchase of the others and does NOT change any price: the ones that do arrive Near Mint are paid at the price in this offer.",
      }
    : {
        perLineConditionLabel: 'siempre que llegue en Near Mint',
        consequence:
          'Si una carta no llega en Near Mint no se compra, no se paga y te la devolvemos: tienes 7 días para gestionar la devolución, a tu costo, y a los 30 días se considera abandonada. Rechazar una carta NO cancela la compra de las demás y NO cambia el precio de ninguna: las que sí lleguen en Near Mint se pagan al precio de esta oferta.',
      };
}

/**
 * Proyección del servidor falso de `SellOfferPublicDTO` — espejo de `offerPublicDTO`.
 * **`null` salvo con `offerState === 'sent'`**: una oferta que espera autorización *no existe*
 * para el vendedor (D13/D24) y una cancelada se limpió. Nunca lleva `offerState`.
 */
export function mockSellOffer(
  row: MockSellRequestRow,
  locale: 'es' | 'en' = 'es',
): SellOfferPublicDTO | null {
  if (row.offerState !== 'sent' || !row.offerSentAt || !row.offerAcceptDeadlineAt) return null;
  return {
    sentAt: row.offerSentAt,
    grossCents: row.offerGrossCents ?? 0,
    shippingFeeCents: row.offerShippingFeeCents ?? 0,
    netCents: row.offerNetCents ?? 0,
    acceptDeadlineAt: row.offerAcceptDeadlineAt,
    acceptedAt: row.offerAcceptedAt ?? null,
    shipDeadlineAt: null,
    sellerShippedDeclaredAt: null,
    carrier: row.offerCarrier ?? null,
    trackingNumber: row.offerTrackingNumber ?? null,
    terms: mockOfferTerms(locale),
    lines: row.items,
  };
}

/**
 * Proyección del servidor falso para el **DETALLE** (`GET /buylist/requests/:id`).
 * `locale` hace de `User.locale` del dueño, que es de donde el backend real saca el idioma de
 * `offer.terms`.
 */
export function mockSellRequestDetailDTO(
  row: MockSellRequestRow,
  locale: 'es' | 'en' = 'es',
): SellRequestDetailDTO {
  return {
    ...mockSellRequestDTO(row),
    // BSD-1.4 punto 8: en un cierre redactado la oferta NO viaja (sus cifras y su `terms`, que las lleva en prosa).
    offer: mockMoneyRedacted(row) ? null : mockSellOffer(row, locale),
    pickupAddress: row.pickupAddress ?? null,
    lastOfferCancelledAt: null,
  };
}

/**
 * ⚠️ **El plazo lo calcula el SERVIDOR FALSO, nunca la pantalla.** R4 (§23.0) prohíbe que el
 * cliente derive plazos; aquí estamos del lado del servidor, que es donde el backend real los
 * congela en días hábiles al emitir la oferta. Se calcula al cargar el módulo (no en una
 * constante de fecha fija) para que la fixture no nazca vencida y `OFFER_EXPIRED` solo aparezca
 * cuando de verdad corresponde.
 */
const MOCK_OFFER_DEADLINE = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();

/**
 * Estados **pagables** — espejo de `SELL_REQUEST_PAYABLE_STATES` del backend. Igual que el set
 * terminal: vive en el SERVIDOR FALSO porque en modo mock no hay backend que derive `isPayable`.
 * Ninguna pantalla lo importa.
 */
const MOCK_PAYABLE_SELL_REQUEST_STATUSES: ReadonlySet<SellRequestStatus> = new Set([
  'aprobada',
  'verificacion',
]);

/**
 * ⚠️⚠️ **LAS COLUMNAS que deciden si una fila se paga** — contrato **§M5-V.0** (v1.61), *«no se
 * paga lo que no se ha juzgado»*, que absorbe §M5-P (v1.57):
 * ```
 * isPayable ⇔ status ∈ PAYABLE ∧ receivedAt IS NOT NULL ∧ verifiedAt IS NOT NULL
 *                              ∧ approvedTotalCents IS NOT NULL
 * pay-spei  ⇔ isPayable ∧ (offerSentAt IS NULL ∨ ninguna línea COMPRADA sin veredicto)
 * ```
 * **Son columnas OBLIGATORIAS de la «tabla» del servidor falso, no opcionales**, y eso es la mitad
 * del arreglo: mientras `receivedAt` no existió en el tipo, **una fila pagable podía nacer sin
 * constancia de recepción**; mientras `approvedTotalCents` fue el campo opcional del DTO,
 * **omitirlo volvió a ser gratis** y `sr-3001` nació otra vez pagable donde el servidor responde
 * `422`. *El defecto no fue olvidar un `&&`: fue que el tipo permitía la fila que el `&&` tenía
 * que frenar.* Decir `null` es una afirmación; omitir era un olvido, y ahora no compila.
 *
 * ⚠️ **`approvedTotalCents` es `number | null` aquí y `number | undefined` en el DTO**: en la
 * «tabla» es una columna nullable —**`null` = «nadie decidió nada»; `0` = «se decidió y salió
 * cero»**, y §M5-V.0 existe porque esos dos no son el mismo número—; en el contrato es un campo
 * opcional. La proyección traduce.
 *
 * ⛔ **Las TRES ocultas no viajan en el DTO** (§M5-P: `isPayable` es lo único que el cliente ve);
 * `approvedTotalCents` sí, y por eso la lista de descarte se DERIVA del contrato (abajo) en vez de
 * escribirse a mano.
 */
export type MockPayabilityColumns = {
  /** «RECIBIMOS» — lo sella `POST …/receive`, una sola vez, y nadie lo limpia. */
  receivedAt: string | null;
  /** «y VERIFICAMOS» — lo sella `POST …/verify`. */
  verifiedAt: string | null;
  /**
   * «y APROBAMOS ALGO» (§M5-V, **V-a**, TODA fila). ⛔ **`IS NOT NULL`, JAMÁS `> 0`:** el depósito
   * de cero de D40 —`approvedTotalCents = 0` **con** líneas aprobadas, porque el envío se comió el
   * bruto— **se sigue pagando**.
   */
  approvedTotalCents: number | null;
  /**
   * «¿va por el CICLO?» (§M5-V, **V-b**, solo `offerSentAt IS NOT NULL`). Es la columna del
   * backend, no `offerState`: una oferta **cancelada** tiene `offerSentAt` sellado.
   */
  offerSentAt: string | null;
};

/**
 * Los estados que SON un veredicto de verificación (§M5-V.0: los dos desenlaces de `PROJECT.md`
 * §P.5 más el sucesor de la aprobación). Igual que el set pagable: vive en el **SERVIDOR FALSO**
 * porque en modo mock nadie más puede derivar el conteo. ⛔ **Ninguna pantalla lo importa** — el
 * contrato prohíbe expresamente que el cliente cuente `itemStatus` (§M5-V.5).
 */
const MOCK_ITEM_VERDICT_STATUSES: ReadonlySet<SellItemStatus> = new Set([
  'aprobada',
  'rechazada',
  'convertida_inventario',
]);

/**
 * **Las líneas COMPRADAS sin veredicto** — el cuerpo único del que salen las DOS cosas que §M5-V
 * pide: el término V-b de `isPayable` y el `pendingDecisionItemCount` del DTO (y los
 * `details.pendingDecisionItemIds` del `422`). *Un cuerpo, tres lectores*, igual que en el backend.
 *
 * ⚠️ **`offerDecision === 'buy'` NO es un refinamiento:** las líneas `skip` conservan su
 * `itemStatus` y **jamás pueden aprobarse** (`ITEM_NOT_OFFERED`), así que sin ese término **toda
 * oferta con cherry-pick sería impagable** — el camino normal del ciclo.
 */
export function mockPendingDecisionItemIds(row: Pick<AdminBuylistDTO, 'items'>): string[] {
  return row.items
    .filter((it) => it.offerDecision === 'buy' && !MOCK_ITEM_VERDICT_STATUSES.has(it.itemStatus))
    .map((it) => it.id);
}

/**
 * §BUYLIST-FLUJO F2c (servidor FALSO) — el neto que quedaría si el vendedor aceptara la baja de `itemId` a `revisedCents`
 * (anexo §3: bajas ajenas pendientes cuentan a su valor propuesto). Espeja `computePayoutNetCents`; solo lo usan el
 * `preview` y `netIfAcceptedCents` del mock — la pantalla jamás suma.
 */
export function mockProjectedNetCents(
  row: Pick<MockAdminBuylistRow, 'items' | 'offerShippingFeeCents'>,
  itemId: string | null,
  revisedCents = 0,
): { grossCents: number; shippingFeeCents: number; netCents: number; isFinal: boolean } {
  let gross = 0;
  let isFinal = true;
  for (const it of row.items) {
    if (it.offerDecision !== 'buy' || it.itemStatus === 'rechazada') continue; // rechazadas y `skip` fuera
    if (it.id === itemId) {
      gross += revisedCents;
      continue;
    }
    if (it.revision?.state === 'pending') {
      gross += it.revision.proposedCents ?? 0;
      isFinal = false;
    } else {
      gross += it.itemStatus === 'aprobada' || it.itemStatus === 'convertida_inventario' || it.itemStatus === 'pagada'
        ? (it.approvedPriceCents ?? it.offeredPriceCents ?? 0)
        : (it.offeredPriceCents ?? 0); // sin decidir ⇒ pactado
      if (it.itemStatus !== 'aprobada' && it.itemStatus !== 'convertida_inventario' && it.itemStatus !== 'pagada') isFinal = false;
    }
  }
  const ship = row.offerShippingFeeCents ?? 0;
  return { grossCents: gross, shippingFeeCents: ship, netCents: Math.max(0, gross - ship), isFinal };
}

/** Lo que la fórmula de §M5-V.0 mira de una fila: sus columnas, su `status` y sus líneas. */
type MockPayabilityRow = MockPayabilityColumns & Pick<AdminBuylistDTO, 'status' | 'items'>;

/**
 * ⚠️⚠️ **UN término por COLUMNA de la fórmula, y el tipo lo obliga: `Record` EXHAUSTIVO.**
 *
 * La doctrina de este proyecto es *«la copia se cura eliminando la NECESIDAD de la copia»*. Aquí
 * la copia no se puede borrar —en modo mock no hay backend que derive `isPayable`—, así que se le
 * quita lo que la hace peligrosa: **la posibilidad de quedarse corta en silencio**. Añadir una
 * columna al tipo **sin** su término es error de compilación, y quitar un término también.
 *
 * ⚠️ **Y ESO NO BASTÓ, que es la lección de v1.61.** El `Record` exhaustivo protege contra olvidar
 * el término de una columna **ya declarada**; **no** protege contra un término **NUEVO** de la
 * fórmula del backend, porque nadie obliga a declarar la columna. Por eso `approvedTotalCents`
 * —que ya existía como campo suelto del DTO— pudo entrar en la fórmula v1.61 sin que aquí se
 * pusiera nada rojo. La segunda mitad del candado vive en `payability-contract.test.ts`: **lee la
 * fórmula normativa de `docs/API_CONTRACT.md` §M5-V.0 y exige que sus términos sean EXACTAMENTE
 * las claves de esta tabla**. Un término nuevo en el contrato ⇒ rojo con su nombre.
 */
const MOCK_PAYABILITY_TERMS: {
  [K in keyof MockPayabilityColumns | 'status']: (row: MockPayabilityRow) => boolean;
} = {
  status: (row) => MOCK_PAYABLE_SELL_REQUEST_STATUSES.has(row.status),
  receivedAt: (row) => row.receivedAt != null,
  verifiedAt: (row) => row.verifiedAt != null,
  // ⛔ `!= null`, JAMÁS `> 0`: escribir `> 0` aquí rompe D40 / criterio 140 (el depósito de cero).
  approvedTotalCents: (row) => row.approvedTotalCents != null,
  // V-b entero: fuera del ciclo no aplica; dentro, ninguna línea COMPRADA sin veredicto.
  offerSentAt: (row) => row.offerSentAt == null || mockPendingDecisionItemIds(row).length === 0,
};

export type MockPayabilityTermKey = keyof typeof MOCK_PAYABILITY_TERMS;

export const MOCK_PAYABILITY_TERM_KEYS = Object.keys(
  MOCK_PAYABILITY_TERMS,
) as MockPayabilityTermKey[];

/**
 * Las columnas de pagabilidad que **NO existen en el contrato** y por tanto no pueden salir en el
 * DTO. ⚠️ **La lista se DERIVA de `AdminBuylistDTO`, no se escribe a mano:** el día que el
 * arquitecto publique `offerSentAt` en el DTO admin (petición 2 de §26.9), este `Record` deja de
 * compilar por propiedad de más y obliga a decidir — en vez de seguir borrando en silencio un
 * campo que el servidor real ya manda.
 */
type MockPayabilityHiddenKey = Exclude<keyof MockPayabilityColumns, keyof AdminBuylistDTO>;
const MOCK_PAYABILITY_HIDDEN_COLUMNS: { [K in MockPayabilityHiddenKey]: true } = {
  // `receivedAt` SALIÓ de la lista: el DTO admin ya lo publica (§BUYLIST-FLUJO F1, comprobante de envío; el backend lo
  // manda desde `toSellRequestBaseDTO`). La compuerta de arriba hizo su trabajo.
  verifiedAt: true,
  offerSentAt: true,
};
const MOCK_PAYABILITY_HIDDEN_KEYS = Object.keys(
  MOCK_PAYABILITY_HIDDEN_COLUMNS,
) as MockPayabilityHiddenKey[];

/**
 * ⚠️ Espejo de `isPayableSellRequest` + la guarda de `paySpei` del backend (**CINCO** términos
 * desde v1.61). Ningún término se escribe aquí: se recorren **todos** los de la tabla, uno por uno.
 *
 * ⚠️ §M5-V.5 obliga a que V-b entre en `isPayable`: si no, la pantalla del `super_admin` diría
 * «lista para pagar» sobre una solicitud que el servidor rechaza — *la repetición exacta del
 * defecto que §M5-P llamó ALTA*.
 */
function mockIsPayable(row: MockPayabilityRow): boolean {
  return MOCK_PAYABILITY_TERM_KEYS.every((key) => MOCK_PAYABILITY_TERMS[key](row));
}

/**
 * v1.82.3 (contrato §PNL.12.1) — **las líneas que CUENTAN para cerrar la solicitud**: `offerDecision IS NULL OR
 * offerDecision <> 'skip'`. En JS `!== 'skip'` conserva `null`/ausente (el `<>` de SQL no: por eso el backend lo escribe
 * con `OR` explícito). Pre-ciclo toda línea es `null` ⇒ toda línea cuenta ⇒ conducta idéntica a la de antes.
 */
export function mockCountingItems<T extends Pick<SellItemDTO, 'offerDecision'>>(items: T[]): T[] {
  return items.filter((it) => it.offerDecision !== 'skip');
}

/**
 * v1.82.3 (§PNL.12.1) — **Regla C**: ∃ ≥1 línea que cuenta ∧ toda línea que cuenta está `rechazada`. Una sola copia en el
 * servidor falso: la usan `isRejectable` (proyección) y la guarda de `POST …/reject` (`api.ts`).
 */
export function mockRuleC(row: Pick<AdminBuylistDTO, 'items'>): boolean {
  const counting = mockCountingItems(row.items);
  return counting.length > 0 && counting.every((it) => it.itemStatus === 'rechazada');
}

/**
 * Ídem para la proyección ADMIN (`GET /admin/buylist`, `AdminBuylistDTO`).
 *
 * ⚠️ Las columnas ocultas de pagabilidad **NO salen en el DTO**: son columnas de la «tabla» del
 * servidor falso, igual que en el backend real, y solo alimentan la derivación. Se descartan **por
 * la lista derivada**, no a mano, para que una columna nueva no se filtre al cliente por un
 * `...row` distraído.
 */
export function mockAdminBuylistDTO(row: MockAdminBuylistRow): AdminBuylistDTO {
  const dto = { ...row } as Omit<MockAdminBuylistRow, MockPayabilityHiddenKey> &
    Partial<Pick<MockPayabilityColumns, MockPayabilityHiddenKey>>;
  for (const key of MOCK_PAYABILITY_HIDDEN_KEYS) delete dto[key];
  for (const key of MOCK_FLOW_COLUMN_KEYS) delete (dto as MockFlowColumns)[key];
  return {
    ...(dto as Omit<MockAdminBuylistRow, MockPayabilityHiddenKey | 'approvedTotalCents'>),
    // `null` (columna nullable de la tabla) → `undefined` (campo opcional del contrato).
    approvedTotalCents: row.approvedTotalCents ?? undefined,
    isTerminal: MOCK_TERMINAL_SELL_REQUEST_STATUSES.has(row.status),
    isPayable: mockIsPayable(row),
    // v1.82.3 §PNL.12.1 d: `isTerminal === false ∧ Regla C`.
    isRejectable: !MOCK_TERMINAL_SELL_REQUEST_STATUSES.has(row.status) && mockRuleC(row),
    // v1.61 §M5-V.5: **el servidor manda el número**; el cliente no cuenta `itemStatus`.
    pendingDecisionItemCount: mockPendingDecisionItemIds(row).length,
    ...mockFlowFields(row),
  };
}

/**
 * §BUYLIST-FLUJO F1 (anexo §1) — el servidor FALSO deriva `payout` / `offerNet` / `statusClock` / `tracking` y
 * `agreedPriceCents` por línea. El neto es una resta con piso en 0 (misma regla que `computePayoutNetCents`); el front
 * jamás la repite: solo pinta `payout.netCents` y lo reenvía como `expectedNetCents`.
 */
function mockFlowFields(
  row: MockAdminBuylistRow,
): Pick<AdminBuylistDTO, 'payout' | 'offerNet' | 'statusClock' | 'tracking' | 'speiReference' | 'paidAt' | 'receivedAt' | 'items'> {
  const r = row as MockAdminBuylistRow & Record<string, unknown>;
  const num = (k: string): number | null => (typeof r[k] === 'number' ? (r[k] as number) : null);
  const str = (k: string): string | null => (typeof r[k] === 'string' ? (r[k] as string) : null);
  const items = row.items.map((it) => ({
    ...it,
    agreedPriceCents: it.revision?.state === 'accepted' && it.approvedPriceCents != null ? it.approvedPriceCents : (it.offeredPriceCents ?? null),
    revision:
      it.revision?.state === 'pending'
        ? { ...it.revision, netIfAcceptedCents: mockProjectedNetCents(row, it.id, it.revision.proposedCents ?? 0).netCents }
        : (it.revision ?? null),
  }));
  const gross = row.approvedTotalCents ?? num('offerGrossCents') ?? row.quotedTotalCents;
  const ship = num('offerShippingFeeCents') ?? 0;
  const payoutStates = new Set<SellRequestStatus>(['verificacion', 'aprobada', 'pagada']);
  // Base única (anexo §3.1): en `verificacion` con pendientes el neto es la proyección, rotulada `isFinal=false`.
  const proj = mockProjectedNetCents(row, null);
  const payout = payoutStates.has(row.status)
    ? row.status === 'verificacion' && !proj.isFinal
      ? { grossCents: proj.grossCents, shippingFeeCents: proj.shippingFeeCents, netCents: proj.netCents, isFinal: false, clabeOnFile: true }
      : {
          grossCents: gross,
          shippingFeeCents: ship,
          netCents: row.status === 'pagada' && num('payoutNetCents') != null ? (num('payoutNetCents') as number) : Math.max(0, gross - ship),
          isFinal: row.status === 'pagada' || mockPendingDecisionItemIds(row).length === 0,
          clabeOnFile: true,
        }
    : null;
  const offerNetCents = num('offerNetCents');
  const offerSentAt = str('offerSentAt');
  const offerNet =
    offerSentAt != null && offerNetCents != null
      ? { grossCents: num('offerGrossCents') ?? 0, shippingFeeCents: ship, netCents: offerNetCents, expiresAt: str('offerAcceptDeadlineAt') }
      : null;
  const sinceBy: Partial<Record<SellRequestStatus, string | null>> = {
    ofertada: offerSentAt,
    recibida: str('receivedAt'),
    verificacion: str('verifiedAt'),
    en_transito: str('shipmentConfirmedAt'),
    pagada: str('paidAt'),
  };
  const since = sinceBy[row.status] ?? row.createdAt;
  const dueAt = row.status === 'ofertada' ? str('offerAcceptDeadlineAt') : row.status === 'aceptada' ? str('shipDeadlineAt') : null;
  const now = Date.now();
  return {
    items,
    payout,
    offerNet,
    statusClock: {
      since,
      waitingDays: Math.max(0, Math.floor((now - new Date(since).getTime()) / 86_400_000)),
      dueAt,
      overdue: dueAt != null && now > new Date(dueAt).getTime(),
    },
    tracking:
      row.status === 'en_transito'
        ? {
            carrier: str('shipmentCarrier'),
            number: str('shipmentTrackingNumber'),
            url: str('shipmentTrackingNumber') ? `https://www.estafeta.com/rastreo/${str('shipmentTrackingNumber')}` : null,
            daysInTransit: Math.max(0, Math.floor((now - new Date(str('shipmentConfirmedAt') ?? row.createdAt).getTime()) / 86_400_000)),
          }
        : null,
    speiReference: str('speiReference'),
    paidAt: str('paidAt'),
    receivedAt: str('receivedAt'),
  };
}

export const mockSellRequests: MockSellRequestRow[] = [
  {
    sellRequestId: 'sr-3001',
    status: 'verificacion',
    quotedTotalCents: 50200,
    ineRequired: false,
    createdAt: '2026-08-12T14:00:00Z',
    items: [
      { id: 'sri-1', card: cardById('c-charizard'), productType: 'raw', rawCondition: 'NM', finish: 'holofoil', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 50000, itemStatus: 'verificacion' },
      { id: 'sri-2', card: cardById('c-pikachu'), productType: 'raw', rawCondition: 'NM', finish: 'normal', rarity: 'Common', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 50, itemStatus: 'recibida' },
      { id: 'sri-3', card: cardById('c-eevee'), productType: 'raw', rawCondition: 'NM', finish: 'reverse_holo', rarity: 'Reverse Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 150, itemStatus: 'recibida' },
    ],
  },
  // WS-F F5: solicitud con un ítem AJUSTADO (approvedPriceCents < quotedPriceCents) para ejercer el
  // bloque "Responder ajuste" (aceptar/rechazar). `ajustada` es item-level, no request-level.
  {
    sellRequestId: 'sr-3002',
    status: 'verificacion',
    quotedTotalCents: 60000,
    ineRequired: false,
    createdAt: '2026-08-13T14:00:00Z',
    items: [
      { id: 'sri-adj-1', card: cardById('c-charizard'), productType: 'raw', rawCondition: 'NM', finish: 'holofoil', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 60000, approvedPriceCents: 45000, itemStatus: 'ajustada' },
    ],
  },
  /**
   * v1.51 (M-46) — solicitud con la **OFERTA EMITIDA**, para ejercer el portal del vendedor
   * (§23.5): DOS líneas `buy` con su precio congelado y UNA `skip` **sin monto** (criterio 118:
   * el desglose tiene que decir qué NO compramos; `MX$ 0.00` está prohibido ahí).
   * Los tres montos son los del ejemplo normativo de §23.4.2: 1020 − 180 = 840.
   */
  {
    sellRequestId: 'sr-3003',
    status: 'ofertada',
    quotedTotalCents: 105000,
    ineRequired: false,
    createdAt: '2026-08-28T14:00:00Z',
    offerState: 'sent',
    offerSentAt: '2026-08-30T18:00:00Z',
    offerGrossCents: 102000,
    offerShippingFeeCents: 18000,
    offerNetCents: 84000,
    offerAcceptDeadlineAt: MOCK_OFFER_DEADLINE,
    offerAcceptedAt: null,
    pickupAddress: {
      line1: 'Av. Central 123',
      neighborhood: 'Centro',
      city: 'Ciudad de México',
      state: 'CDMX',
      postalCode: '06000',
      country: 'MX',
      phone: '5555555555',
      capturedAt: '2026-08-28T14:00:00Z',
    },
    items: [
      { id: 'sri-off-1', card: cardById('c-charizard'), productType: 'raw', rawCondition: 'NM', finish: 'holofoil', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 84000, itemStatus: 'cotizada', offerDecision: 'buy', offeredPriceCents: 84000 },
      { id: 'sri-off-2', card: cardById('c-pikachu'), productType: 'raw', rawCondition: 'NM', finish: 'normal', rarity: 'Common', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 18000, itemStatus: 'cotizada', offerDecision: 'buy', offeredPriceCents: 18000 },
      { id: 'sri-off-3', card: cardById('c-eevee'), productType: 'raw', rawCondition: 'NM', finish: 'reverse_holo', rarity: 'Reverse Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 3000, itemStatus: 'cotizada', offerDecision: 'skip', offeredPriceCents: null },
    ],
  },
  /**
   * 💰 rev BSD-1 (§BSD-UX.4b) — `aceptada` con guía de ENTRADA de Skydropx viva: `labelPdfAvailable = true` (lo DERIVA el
   * servidor; aquí es columna de la fila falsa). El portal pinta «Tu guía» y «Ventas» su enlace de descarga.
   */
  {
    sellRequestId: 'sr-3004',
    status: 'aceptada',
    quotedTotalCents: 84000,
    ineRequired: false,
    createdAt: '2026-09-28T14:00:00Z',
    offerState: 'sent',
    offerSentAt: '2026-09-29T18:00:00Z',
    offerGrossCents: 84000,
    offerShippingFeeCents: 18000,
    offerNetCents: 66000,
    offerAcceptDeadlineAt: '2026-10-02T18:00:00Z',
    offerAcceptedAt: '2026-09-30T10:00:00Z',
    offerCarrier: 'Paquetexpress',
    offerTrackingNumber: 'PQX123456789',
    labelPdfAvailable: true,
    items: [
      { id: 'sri-lbl-1', card: cardById('c-charizard'), productType: 'raw', rawCondition: 'NM', finish: 'holofoil', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 84000, itemStatus: 'cotizada', offerDecision: 'buy', offeredPriceCents: 84000 },
    ],
  },
  /**
   * 💰 rev BSD-1 (§BSD-UX.4a) — `expirada` + `not_continued`: «decidimos no continuar». La fila guarda la oferta; la
   * PROYECCIÓN la redacta como el servidor real (BSD-1.4 punto 8: `offer: null` y cifras `null`). El peor caso —un servidor
   * que no redacta— lo cubre `SellRequestDetailView.bsd.test.tsx`.
   */
  {
    sellRequestId: 'sr-3005',
    status: 'expirada',
    expiredReason: 'not_continued',
    quotedTotalCents: 84000,
    ineRequired: false,
    createdAt: '2026-09-20T14:00:00Z',
    offerState: 'sent',
    offerSentAt: '2026-09-21T18:00:00Z',
    offerGrossCents: 84000,
    offerShippingFeeCents: 18000,
    offerNetCents: 66000,
    offerAcceptDeadlineAt: '2026-09-24T18:00:00Z',
    offerAcceptedAt: '2026-09-22T10:00:00Z',
    labelPdfAvailable: false,
    items: [
      { id: 'sri-nc-1', card: cardById('c-charizard'), productType: 'raw', rawCondition: 'NM', finish: 'holofoil', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 84000, itemStatus: 'cotizada', offerDecision: 'buy', offeredPriceCents: 84000 },
    ],
  },
  /**
   * §BUYLIST-FLUJO F2 — portal del vendedor: Mewtwo con una BAJA pendiente (variante A: Aceptar/Rechazar grandes) y Eevee
   * rechazada por condición, a la espera de que elija cómo recoger (en persona / envío a su cargo). Sin `reasonCode` (solo texto).
   */
  {
    sellRequestId: 'sr-3020',
    status: 'verificacion',
    quotedTotalCents: 205_000,
    ineRequired: false,
    createdAt: '2026-11-10T14:00:00Z',
    items: [
      {
        id: 'sri-f2c-1', card: { ...cardById('c-zapdos'), id: 'c-mewtwo', name: 'Mewtwo', number: '10', imageSmallUrl: 'https://images.pokemontcg.io/base1/10.png', imageLargeUrl: 'https://images.pokemontcg.io/base1/10_hires.png' },
        productType: 'raw', rawCondition: 'NM', finish: 'normal', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 145_000, offerDecision: 'buy', offeredPriceCents: 145_000, itemStatus: 'ajustada',
        revision: { state: 'pending', proposedCents: 110_000, previousCents: 145_000, reasonText: 'La carta llegó en una condición distinta a la declarada', proposedAt: new Date(Date.now() - 1 * 86_400_000).toISOString(), expiresAt: new Date(Date.now() + 6 * 86_400_000).toISOString() },
      },
      {
        id: 'sri-f2c-2', card: cardById('c-eevee'), productType: 'raw', rawCondition: 'NM', finish: 'reverse_holo', rarity: 'Reverse Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 60_000, offerDecision: 'buy', offeredPriceCents: 60_000, itemStatus: 'rechazada',
        rejectionCode: 'condition_mismatch', rejectionReason: 'Llegó en otra condición', rejectedAt: '2026-11-20T10:00:00Z', returnDeadlineAt: '2026-11-27T10:00:00Z', abandonDeadlineAt: '2026-12-20T10:00:00Z',
        pickup: { method: null, chosenAt: null, doneAt: null, returnDeadlineAt: '2026-11-27T10:00:00Z', abandonDeadlineAt: '2026-12-20T10:00:00Z' },
      },
    ],
  },
];

/**
 * MOCK: respuesta de `GET /buylist/quote-policy` (contrato §6/§11, v1.51.4 · D43). UN entero.
 * Es el valor SEMBRADO del dial `buylist_minimum_request_cents` (MX$500) actuando como servidor
 * falso — NO es un default de la ruta real: la ruta real NUNCA inventa el mínimo (si el endpoint
 * falla, el front no pinta faltante y deja el botón vivo; el 422 del servidor trae el número).
 */
export const mockBuylistQuotePolicy: BuylistQuotePolicyDTO = {
  minimumRequestCents: 50000,
  // §BUYLIST-ES: estado real = dial APAGADO (los interruptores nacen false). Los specs que necesiten español lo encienden explícitamente.
  spanishEnabled: false,
  leagueEnabled: false,
  spanishPenaltyPct: 15,
};

/**
 * KYC del comprador (contrato GET /users/me/kyc). CLABE enmascarada; INE aún no en archivo.
 *
 * ⚠️ v1.69 (P-78, §M6-K.5): **ya no lleva ninguna cifra de tope**. El umbral vive **solo** dentro
 * de este servidor falso (`MOCK_INE_THRESHOLD_CENTS`, abajo) y su único efecto observable es el
 * booleano `ineRequiredForTotal`: el número **ni aparece ni llega**, igual que en el backend.
 *
 * Mutable en memoria: `mockApplyClientKycUpdate` lo mueve como lo movería el servidor (`PUT
 * /users/me/kyc`), para que el ciclo «subo → pending → me rechazan → vuelvo a subir» se pueda
 * recorrer entero en modo mock.
 */
export const mockKyc: KycInfoDTO = {
  kycStatus: 'none',
  clabeMasked: undefined,
  // v1.15: sin CLABE ni INE en archivo por defecto (el checklist los marca como pendientes).
  clabeOnFile: false,
  ineOnFile: false,
  // v1.80.7: clave siempre presente; `null` ⇔ fecha desconocida (o sin CLABE).
  clabeUpdatedAt: null,
};

/**
 * MOCK · el umbral de INE **del servidor falso**. ⛔ NO es un campo del DTO y no sale de aquí:
 * §M6-K.5 retiró los tres números del cliente y lo único que cruza la frontera es el veredicto.
 * (MX$3,000 = el dial M10 sembrado.)
 */
const MOCK_INE_THRESHOLD_CENTS = 300000;

/**
 * MOCK de `GET /users/me/kyc[?quotedTotalCents=N]`. La comparación la hace **el servidor falso**
 * —igual que la hará el backend— y devuelve `ineRequiredForTotal` solo cuando se le pregunta.
 * `rejectionReason` se emite **solo** en `rejected` (⛔ nunca residual de un rechazo anterior).
 */
export function mockKycFor(quotedTotalCents?: number): KycInfoDTO {
  const { rejectionReason, ...rest } = mockKyc;
  const dto: KycInfoDTO = { ...rest };
  if (mockKyc.kycStatus === 'rejected' && rejectionReason) dto.rejectionReason = rejectionReason;
  if (typeof quotedTotalCents === 'number' && Number.isFinite(quotedTotalCents)) {
    dto.ineRequiredForTotal = quotedTotalCents >= MOCK_INE_THRESHOLD_CENTS;
  }
  return dto;
}

/**
 * MOCK de `PUT /users/me/kyc` con la norma v1.69 (§1 / §M6-K.4.1), que es la que hace que «volver
 * a subir» signifique algo:
 * - `kycStatus` pasa a `pending` **si y solo si** viene al menos una key de INE;
 * - una llamada **solo con `clabe`** no toca ni el estado ni el motivo (el defecto H8 medido);
 * - al (re)subir INE, `rejectionReason` se limpia.
 */
export function mockApplyClientKycUpdate(input: {
  clabe?: string;
  ineFrontUploadKey?: string;
  ineBackUploadKey?: string;
}): KycInfoDTO {
  if (input.clabe) {
    const nextMask = `****${input.clabe.slice(-4)}`;
    // v1.80.7 (§M4-SHIP.17.3, `setClabe`): la fecha se sella SOLO cuando la CLABE cambia de verdad; repetir
    // la misma es cero escrituras (PS-46). El mock solo ve la máscara, así que compara por ella.
    if (!mockKyc.clabeOnFile || mockKyc.clabeMasked !== nextMask) mockKyc.clabeUpdatedAt = new Date().toISOString();
    mockKyc.clabeMasked = nextMask;
    mockKyc.clabeOnFile = true;
  }
  const hasIneKey = !!(input.ineFrontUploadKey || input.ineBackUploadKey);
  if (hasIneKey) {
    mockKyc.ineOnFile = !!(input.ineFrontUploadKey && input.ineBackUploadKey) || mockKyc.ineOnFile;
    mockKyc.kycStatus = 'pending';
    mockKyc.rejectionReason = undefined;
    // §R.2.0 razón 3: el lazo de extinción de la campana es ÉSTE, y ya existía. El `since` del
    // pendiente se limpia con el motivo — *un rechazo anterior no sobrevive a la corrección que lo
    // responde*. Derivando, la campana se apaga aquí sin que nadie escriba «apaga la campana».
    mockKycRejectedAt = undefined;
  }
  return mockKycFor();
}

/**
 * MOCK de `GET /me/pendings` (§R.2). **DERIVADO, igual que el backend**: no hay lista guardada que
 * mantener sincronizada, así que el simulador **no puede** mentir por desincronización — que es la
 * primera de las cinco razones por las que la campana se deriva (§R.2.0).
 *
 * ⛔⛔ **La lista blanca es la del contrato y NADA MÁS** (criterio **204**). En particular este
 * resolutor **no menciona `SellOfferState`** en ninguna dirección: con una oferta en
 * `pending_authorization` devuelve **exactamente lo mismo** que sin ella. *Si algún día aparece esa
 * referencia aquí, el candado `C-AV-8` está en rojo.*
 *
 * ⛔ `kycStatus === 'none'` **no** es un pendiente (sería fabricarle una tarea a un comprador que
 * nunca vende) y `'pending'` tampoco (su acción es esperar, y esperar es nuestro trabajo, no suyo).
 *
 * ⚠️ La cláusula (b) del predicado —`SellRequest` viva con `ineRequired ∧ ¬ineProvided`— es hoy,
 * casi con certeza, **vacía**: el intake contesta `422 INE_REQUIRED` antes de crear una fila así.
 * El simulador **no la finge**: fingirla aquí le enseñaría a la pantalla un estado que el sistema
 * real no produce.
 */
export function mockMePendings(): MePendingsResponse {
  if (mockKyc.kycStatus !== 'rejected') return { pendings: [] };
  return {
    pendings: [{ code: 'identity_action_required', since: mockKycRejectedAt ?? MOCK_KYC_REJECTED_AT_SEED }],
  };
}

/** MOCK: el `reviewedAt` del rechazo, que es el `since` del pendiente derivado (§R.2.3). */
const MOCK_KYC_REJECTED_AT_SEED = '2026-09-12T17:20:00Z';
let mockKycRejectedAt: string | undefined;

/**
 * MOCK: pone al comprador en `rejected` para poder recorrer la campana sin backend. ⛔ No es un
 * endpoint del contrato: es el equivalente de que un operador rechace desde el back-office.
 */
export function setMockKycRejected(reason: string, reviewedAt = MOCK_KYC_REJECTED_AT_SEED) {
  mockKyc.kycStatus = 'rejected';
  mockKyc.rejectionReason = reason;
  mockKycRejectedAt = reviewedAt;
}

/**
 * MOCK: libreta de direcciones del usuario (contrato §1 · GET /users/me/addresses).
 * Mutable en memoria: las ramas mock de createAddress/updateAddress/deleteAddress la modifican
 * para que el gestor de direcciones se comporte como con backend real durante la demo.
 */
export const mockAddresses: AddressDTO[] = [
  {
    id: 'addr-1',
    // v1.67 (M-52): destinatario de etiqueta. La libreta mock arranca COMPLETA para que el retiro
    // de demo no se bloquee; una fila «vieja» (recipientName: null) la siembra quien la necesite.
    recipientName: 'Ash Ketchum',
    line1: 'Av. Reforma 222',
    line2: 'Piso 3',
    neighborhood: 'Juárez',
    city: 'Ciudad de México',
    state: 'CDMX',
    postalCode: '06600',
    country: 'MX',
    phone: '5555123456',
    references: null,
    isDefault: true,
    // ⭐ v1.81: derivado por el servidor (colonia + CP de 5 + teléfono de 10).
    complete: true,
  },
  {
    // v1.67: fila ANTERIOR a M-52 (sin destinatario). La libreta pinta «Falta el nombre de quien
    // recibe» + «Completar»; el retiro con esta dirección deja el CTA deshabilitado (§33.10b).
    id: 'addr-legacy',
    recipientName: null,
    line1: 'Calle Vieja 12',
    neighborhood: 'Centro',
    city: 'Guadalajara',
    state: 'Jalisco',
    postalCode: '44100',
    country: 'MX',
    phone: '3331234567',
    references: null,
    isDefault: false,
    complete: true,
  },
];

/**
 * MOCK v1.67: pedidos de invitado reclamables con el correo de la sesión (contrato GET
 * /orders/claimable, §4-G.9). La rama mock los sirve SOLO con la bandera
 * `localStorage['tcg.mock.claimable'] === '1'`: por defecto responde `[]`, que es lo que el candado
 * CA-4 (§33.16 R10: «con [] ⇒ cero nodos») mide en los E2E de fixtures.
 * v1.116.1 (PT-CHK-1, §4-G.9c): solo pedidos cobrados alguna vez (`settledAt` presente); CLM-F2 lo vigila.
 */
export const mockClaimableOrders: ClaimableOrderDTO[] = [
  { orderId: 'ord-g-501', orderNumber: 'PED-2026-000501', status: 'settled', totalCents: 189000, itemCount: 2, createdAt: '2026-08-20T16:10:00.000Z', settledAt: '2026-08-20T16:12:00.000Z' },
  { orderId: 'ord-g-502', orderNumber: 'PED-2026-000502', status: 'refunded', totalCents: 45000, itemCount: 1, createdAt: '2026-09-02T11:30:00.000Z', settledAt: '2026-09-02T11:31:00.000Z' },
];

/** ISO de hace `n` días (para anclar la ventana de disputa a una entrega reciente). */
const daysAgoIso = (n: number): string => new Date(Date.now() - n * 24 * 3600 * 1000).toISOString();

/** Snapshot de dirección MX de ejemplo para los retiros (contrato §5 `addressSnapshot`). */
const mockShipmentAddress = {
  line1: 'Av. Reforma 222',
  line2: 'Piso 3',
  neighborhood: 'Juárez',
  city: 'Ciudad de México',
  state: 'CDMX',
  postalCode: '06600',
  country: 'MX',
} as const;

/**
 * MOCK v1.17: retiros del PROPIO usuario (contrato §5 · GET /shipments listMine / GET /shipments/:id).
 * Enriquecidos con `addressSnapshot`, montos por retiro y `finish` por ítem para la vista de rastreo.
 * shp-7001 (`enviado`) es el envío ACTIVO del holding inv-1002 (deep-link desde el badge "EN RETIRO").
 */
export const mockShipments: ShipmentDTO[] = [
  {
    id: 'shp-7001',
    status: 'enviado',
    carrier: 'Estafeta',
    trackingNumber: '1234567890',
    createdAt: '2026-08-11T10:00:00Z',
    addressSnapshot: mockShipmentAddress,
    shippingFeeCents: 17500,
    ivaCents: 2800,
    processingFeeCents: 1050,
    totalCents: 21350,
    priceConvention: 'IVA_EXCLUSIVE',
    requestedAt: '2026-08-11T10:00:00Z',
    pickingAt: '2026-08-11T15:00:00Z',
    shippedAt: '2026-08-12T09:00:00Z',
    items: [
      {
        inventoryItemId: 'inv-1008',
        folio: 'INV-000108',
        card: cardById('c-sealed-sv08-box'),
        productType: 'sealed',
        finish: 'normal',
      },
    ],
  },
  // WS-F F6: envío ENTREGADO reciente → habilita "Abrir disputa" en el ítem raw elegible; el ítem
  // graded queda fuera (el backend responde 422 NOT_RAW). deliveredAt dinámico (2d) = dentro de la
  // ventana de 7 días para que la demo/tests siempre muestren un ítem elegible.
  {
    id: 'shp-7002',
    status: 'entregado',
    carrier: 'Estafeta',
    trackingNumber: '9988776655',
    createdAt: '2026-08-09T10:00:00Z',
    addressSnapshot: mockShipmentAddress,
    shippingFeeCents: 17500,
    ivaCents: 2800,
    processingFeeCents: 1050,
    totalCents: 21350,
    priceConvention: 'IVA_EXCLUSIVE',
    requestedAt: '2026-08-09T10:00:00Z',
    pickingAt: '2026-08-09T14:00:00Z',
    shippedAt: '2026-08-10T09:00:00Z',
    deliveredAt: daysAgoIso(2),
    items: [
      {
        inventoryItemId: 'inv-1003',
        folio: 'INV-000103',
        card: cardById('c-charizard'),
        productType: 'raw',
        finish: 'holofoil',
      },
      {
        inventoryItemId: 'inv-1006',
        folio: 'INV-000106',
        card: cardById('c-latias-sir'),
        productType: 'graded',
        finish: 'normal',
      },
    ],
  },
];

// ---- Admin ----
/**
 * MOCK: cola ADMIN de envíos de CLIENTES (contrato §M4 · GET /admin/shipments).
 * Distinta de mockShipments (los envíos del PROPIO usuario en "mis envíos").
 */
export const mockAdminShipments: AdminShipmentDTO[] = [
  {
    id: 'shp-7001',
    userId: 'u-777',
    status: 'enviado',
    carrier: 'Estafeta',
    trackingNumber: '1234567890',
    requestedAt: '2026-08-11T10:00:00Z',
    items: [{ inventoryItemId: 'inv-1002' }],
  },
  {
    id: 'shp-7002',
    userId: 'u-778',
    status: 'picking',
    carrier: null,
    trackingNumber: null,
    requestedAt: '2026-08-13T09:30:00Z',
    items: [{ inventoryItemId: 'inv-1001' }, { inventoryItemId: 'inv-1008' }],
  },
  {
    // Envío DIRECTO de una orden (`fulfillmentMode='direct_ship'`): nace en `picking`, ya cobrado.
    // Es el compañero de `shp-7004` en `mockPreparationQueue` (la hoja de «Pedidos a preparar»).
    id: 'shp-7004',
    userId: 'u-780',
    status: 'picking',
    carrier: null,
    trackingNumber: null,
    requestedAt: '2026-08-13T16:45:00Z',
    items: [{ inventoryItemId: 'inv-1012' }],
  },
  {
    // Envío DIRECTO de un INVITADO (`userId: null`, contrato §M4 v1.21) con snapshot LEGADO de ocho
    // campos: sin `recipientName` ⇒ su `customer.fullName` en la cola de preparación es **null**
    // (§M4-PREP v1.78.1). Compañero de `shp-7005` en `mockPreparationQueue`.
    id: 'shp-7005',
    userId: null,
    status: 'picking',
    carrier: null,
    trackingNumber: null,
    requestedAt: '2026-08-12T08:15:00Z',
    items: [{ inventoryItemId: 'inv-1014' }],
  },
  {
    id: 'shp-7003',
    userId: 'u-779',
    status: 'solicitado',
    carrier: null,
    trackingNumber: null,
    requestedAt: '2026-08-14T12:00:00Z',
    items: [{ inventoryItemId: 'inv-1010' }],
  },
];

// MOCK §M4-SHIP: la cubeta ENVÍO de «Pedidos por preparar» (antes `mockPreparationQueue`, aquí) vive
// ahora en `mock/m4-ship.ts` como SERVIDOR FALSO con estado (marcas, `preparation`, `refund` por carta,
// casos «Por reponer», libro de reembolsos). Sus filas siguen siendo `shp-7004` (directo, Ash),
// `shp-7002` (retiro, Misty) y `shp-7005` (directo de invitado sin nombre), más `shp-7006` (retiro preparado
// con un caso abierto). `mockAdminShipments` sigue siendo la lista administrativa que las acompaña.

export const mockDashboard: DashboardDTO = {
  profitPeriodCents: 1284000,
  /*
   * §M10-IVA.7 — bruto **y** neto. Las cifras cumplen la identidad NORMATIVA del contrato, ⛔ no son
   * tres números sueltos que se parecen:
   *   `grossAmountCents ≡ netAmountCents + netShippingRevenueCents + ivaCents + processingFeeCents`
   *   `5_620_000 == 4_565_000 + 210_000 + 620_000 + 225_000`  ✅
   * ⭐ Y `netAmountCents` **coincide al centavo con `mockPnl.incomeCents`**, que es lo que el candado
   * `IVA-10(b)` asierta como igualdad entre los dos endpoints. Un fixture que los dejara distintos
   * enseñaría a leer el tablero y el P&L como dos cifras que «más o menos» cuadran.
   */
  salesPeriod: {
    count: 42,
    grossAmountCents: 1_591_998,
    netAmountCents: 1_250_000,
    ivaCents: 208_400,
    netShippingRevenueCents: 52_500,
    processingFeeCents: 81_098,
  },
  workQueue: { shipments: 3, buylist: 5, disputes: 1, pendingPrices: 7 },
  inventoryValueCents: 18500000,
  custodyValueCents: 9200000,
  buylistPeriod: { count: 12, amountCents: 340000 },
  dataHealth: {
    pendingPriceCount: 7,
    lastPriceSyncAt: '2026-08-13T06:00:00Z',
    lastFxAt: '2026-08-13T06:05:00Z',
    // v1.113⟨portada⟩ (§DYN.2.5/§DYN.5.8, MOCK): las dos al día.
    featuredRotation: { status: 'ok', servingBusinessDate: '2026-08-13', expectedBusinessDate: '2026-08-13' },
    listingPrices: { status: 'ok', lastDailyBusinessDate: '2026-08-13' },
  },
  launchProgress: { users: 58, salesSettled: 42, buylistPaid: 9, withdrawalsNoDispute: 15 },
};

export const mockLocations: VaultLocationDTO[] = [
  { id: 'loc-1', zone: 'platform_stock', box: 'C03', row: 'F02', slot: 'S15', label: 'C03-F02-S15', isActive: true, createdAt: '2026-07-01T10:00:00Z' },
  { id: 'loc-2', zone: 'platform_stock', box: 'C03', row: 'F02', slot: 'S16', label: 'C03-F02-S16', isActive: true, createdAt: '2026-07-01T10:00:00Z' },
  { id: 'loc-3', zone: 'customer_custody', box: 'C10', row: 'F01', slot: 'S01', label: 'C10-F01-S01', isActive: true, createdAt: '2026-07-01T10:00:00Z' },
  // §M4-VAULT: dos cajones de cliente más, para que la anomalía `multiple_drawers` y la elección del
  // cliente nuevo tengan de dónde escoger en modo mocks.
  { id: 'loc-4', zone: 'customer_custody', box: 'C10', row: 'F01', slot: 'S02', label: 'C10-F01-S02', isActive: true, createdAt: '2026-07-01T10:00:00Z' },
  { id: 'loc-5', zone: 'customer_custody', box: 'C11', row: 'F01', slot: 'S01', label: 'C11-F01-S01', isActive: true, createdAt: '2026-07-01T10:00:00Z' },
];

export const mockInventory: InventoryItemDTO[] = [
  {
    id: 'inv-1001',
    folio: 'INV-000101',
    card: cardById('c-charizard'),
    productType: 'graded',
    finish: 'normal',
    gradingCompany: 'PSA',
    gradeValue: '9',
    certNumber: '82749163',
    status: 'listed',
    ownerType: 'platform',
    location: { id: 'loc-1', label: 'C03-F02-S15', zone: 'platform_stock' },
    referenceValue: { status: 'priced', referenceMxnCents: 4850000, capturedDate: '2026-08-13' },
    listPriceCents: 5335000,
    acquisitionType: 'aportacion_en_especie',
    acquisitionCostCents: 3395000,
  },
  {
    id: 'inv-1008',
    folio: 'INV-000108',
    card: cardById('c-sealed-sv08-box'),
    productType: 'sealed',
    sealedSubtype: 'box',
    finish: 'normal',
    status: 'listed',
    ownerType: 'platform',
    location: { id: 'loc-2', label: 'C03-F02-S16', zone: 'platform_stock' },
    referenceValue: { status: 'priced', referenceMxnCents: 320000, capturedDate: '2026-08-13' },
    listPriceCents: 320000,
    acquisitionType: 'compra',
  },
  // v1.28 (P-25): pieza sellada SIN mapeo TCGCSV (sv06 ETB) → alimenta el badge "N SIN MAPEO",
  // el `unmappedTotal` de la cola y el caso "SIN PRECIO DE MERCADO" del detalle por set.
  {
    id: 'inv-1009',
    folio: 'INV-000109',
    card: cardById('c-sealed-sv06-etb'),
    productType: 'sealed',
    sealedSubtype: 'etb',
    sealedCondition: 'mint',
    finish: 'normal',
    status: 'in_stock',
    ownerType: 'platform',
    location: { id: 'loc-2', label: 'C03-F02-S16', zone: 'platform_stock' },
    referenceValue: { status: 'pending' },
    acquisitionType: 'compra',
    acquisitionCostCents: 180000,
  },
  {
    id: 'inv-1010',
    folio: 'INV-000110',
    card: cardById('c-zapdos'),
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'holofoil',
    status: 'in_stock',
    ownerType: 'platform',
    location: { id: 'loc-2', label: 'C03-F02-S16', zone: 'platform_stock' },
    // Precio pendiente: no se publica en Compra (regla de confianza).
    referenceValue: { status: 'pending' },
    acquisitionType: 'compra',
  },
  // v1.16-master-set: piezas extra de Charizard (base1) para que el binder muestre
  // conteos por acabado (normal:3 — gradeada inv-1001 listed + inv-2001 in_stock +
  // inv-2003 reserved — y reverse_holo:1) y una pieza en status NO publicable
  // (inv-2003 reserved → ITEM_NOT_PUBLISHABLE en bulk-publish).
  {
    id: 'inv-2001',
    folio: 'INV-000201',
    card: cardById('c-charizard'),
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'normal',
    status: 'in_stock',
    ownerType: 'platform',
    location: { id: 'loc-1', label: 'C03-F02-S15', zone: 'platform_stock' },
    referenceValue: { status: 'priced', referenceMxnCents: 4850000, capturedDate: '2026-08-13' },
    acquisitionType: 'aportacion_en_especie',
    acquisitionCostCents: 3395000,
  },
  {
    id: 'inv-2002',
    folio: 'INV-000202',
    card: cardById('c-charizard'),
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'reverse_holo',
    status: 'in_stock',
    ownerType: 'platform',
    location: { id: 'loc-1', label: 'C03-F02-S15', zone: 'platform_stock' },
    referenceValue: { status: 'priced', referenceMxnCents: 4850000, capturedDate: '2026-08-13' },
    acquisitionType: 'aportacion_en_especie',
    acquisitionCostCents: 3395000,
  },
  {
    id: 'inv-2003',
    folio: 'INV-000203',
    card: cardById('c-charizard'),
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'normal',
    status: 'reserved',
    ownerType: 'platform',
    location: { id: 'loc-1', label: 'C03-F02-S15', zone: 'platform_stock' },
    referenceValue: { status: 'priced', referenceMxnCents: 4850000, capturedDate: '2026-08-13' },
    acquisitionType: 'aportacion_en_especie',
    acquisitionCostCents: 3395000,
  },
];

// Historial de movimientos por item (contrato §M1 · GET /admin/inventory/items/:id).
// Cada item nace con su movimiento de `alta`; move/mark agregan entradas en memoria.
export const mockInventoryMovements: Record<string, InventoryMovementDTO[]> = {
  'inv-1001': [
    {
      id: 'mov-1001-1',
      toLocationId: 'loc-1',
      toStatus: 'in_stock',
      reason: 'alta',
      note: 'aportacion_en_especie',
      createdAt: '2026-08-01T10:00:00Z',
    },
    {
      id: 'mov-1001-2',
      fromStatus: 'in_stock',
      toStatus: 'listed',
      reason: 'move',
      note: 'published',
      createdAt: '2026-08-02T09:00:00Z',
    },
  ],
  'inv-1008': [
    {
      id: 'mov-1008-1',
      toLocationId: 'loc-2',
      toStatus: 'in_stock',
      reason: 'alta',
      note: 'compra',
      createdAt: '2026-08-05T12:00:00Z',
    },
  ],
  'inv-1010': [
    {
      id: 'mov-1010-1',
      toLocationId: 'loc-2',
      toStatus: 'in_stock',
      reason: 'alta',
      note: 'compra',
      createdAt: '2026-08-10T16:30:00Z',
    },
  ],
};

/** Agrega un movimiento en memoria (ramas mock de move/mark) — más reciente primero. */
export function pushMockMovement(itemId: string, movement: Omit<InventoryMovementDTO, 'id' | 'createdAt'>) {
  const list = (mockInventoryMovements[itemId] ??= []);
  list.unshift({
    ...movement,
    id: `mov-${itemId}-${list.length + 1}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
  });
}

// ===================================================================================
// v1.16-master-set (§M1): Master Set + inventario a escala (índice, binder, lote).
// MOCK: pendiente de que el backend esté enchufado; respeta los shapes del contrato
// v1.16.1 y deriva TODO de mockCards + mockInventory para ser consistente y determinista.
// ===================================================================================

// printedTotal (nº impreso de cada set) para completitud + heurística isSecretRare.
const SET_PRINTED_TOTAL: Record<string, number> = {
  base1: 102,
  swsh1: 202,
  sv1: 198,
  sv06: 167,
  sv08: 191,
  // v1.33 (P-27): cada parte de Celebrations imprime 25; el binder COMBINADO reporta Σ = 50.
  cel25: 25,
  cel25c: 25,
};

// Celdas promo/subset SINTÉTICAS por set (prefijo alfabético). Existen SOLO en la vista
// master-set (no en mockCards) para ejercitar el orden natural "promos al final" y la regla
// isSecretRare=false para subsets. Son huecos (0 piezas) salvo que el inventario diga lo contrario.
const MASTER_SET_PROMO_CELLS: Record<string, { cardId: string; number: string; name: string; rarity: string }[]> = {
  sv08: [{ cardId: 'c-sv08-tg12', number: 'TG12', name: 'Rayquaza (Trainer Gallery)', rarity: 'Trainer Gallery' }],
};

// v1.29 (§4.27) — «1 carta ↔ N productos». Productos vendibles SEPARADOS (Deck Exclusives / promo)
// por cardId: NO se fusionan en la carta base, se pintan como su PROPIO producto con su propio
// precio por acabado. Charizard (base1) trae un Deck Exclusive (holofoil, con precio) y un promo
// sin precio (money-safe: marketReferenceMxnCents=null → "—", NUNCA 0 inventado).
const MASTER_SET_SEPARATE_PRODUCTS: Record<string, CardProductDTO[]> = {
  'c-charizard': [
    {
      productId: 90001,
      kind: 'deck_exclusive',
      name: 'Charizard (Deck Exclusive)',
      finishes: ['holofoil'],
      prices: [{ finish: 'holofoil', marketReferenceMxnCents: 512000, capturedDate: '2026-08-13' }],
    },
    {
      productId: 90002,
      kind: 'promo',
      name: 'Charizard (Promo)',
      finishes: ['holofoil'],
      prices: [{ finish: 'holofoil', marketReferenceMxnCents: null }],
    },
  ],
};

/** Productos SEPARADOS (deck_exclusive/promo) de una carta por su cardId (v1.29). */
export function mockSeparateProductsForCard(cardId: string): CardProductDTO[] | undefined {
  return MASTER_SET_SEPARATE_PRODUCTS[cardId];
}

/**
 * v1.30 (§4.29): resuelve un `productId` de TCGplayer contra los productos SEPARADOS del mock.
 * - `ok`: el productId cuelga de ESTA carta → devuelve el CardProduct (para precio/acabado).
 * - `mismatch`: el productId existe pero cuelga de OTRA carta → PRODUCT_CARD_MISMATCH (jamás
 *   fusión silenciosa con el set_base del cardId enviado).
 * - `not_found`: el productId no existe en ningún producto separado → PRODUCT_NOT_FOUND.
 */
export type SeparateProductResolution =
  | { status: 'ok'; product: CardProductDTO }
  | { status: 'mismatch' }
  | { status: 'not_found' };

export function resolveSeparateProduct(cardId: string, productId: number): SeparateProductResolution {
  const onCard = (MASTER_SET_SEPARATE_PRODUCTS[cardId] ?? []).find((p) => p.productId === productId);
  if (onCard) return { status: 'ok', product: onCard };
  const existsElsewhere = Object.values(MASTER_SET_SEPARATE_PRODUCTS).some((list) =>
    list.some((p) => p.productId === productId),
  );
  return existsElsewhere ? { status: 'mismatch' } : { status: 'not_found' };
}

// on-hand = pieza de PLATAFORMA que sigue en bóveda (contrato §M1: status NOT IN
// withdrawn/shipped/delivered/lost/damaged). reserved/in_custody/picking SÍ son on-hand.
const OFF_HAND: InventoryStatus[] = ['withdrawn', 'shipped', 'delivered', 'lost', 'damaged'];
function isOnHand(i: InventoryItemDTO): boolean {
  return i.ownerType === 'platform' && !OFF_HAND.includes(i.status);
}

// Cartas NUMERADAS del catálogo de un set (el binder es una cuadrícula por número; el
// sellado — number '' — se gestiona en la pestaña "Piezas", no en el master set).
function numberedCardsOfSet(setId: string) {
  return mockCards.filter((c) => c.setId === setId && c.number.trim() !== '');
}

// Clave de orden natural (contrato v1.16.1): números puramente numéricos por valor entero
// primero; promos/subsets con prefijo alfabético (TG/GG/SV…) AL FINAL, por prefijo + sufijo.
const PROMO_SENTINEL = 1_000_000;
function isPureNumber(n: string): boolean {
  return /^[0-9]+$/.test(n);
}
function numberSortKey(number: string): number {
  if (isPureNumber(number)) return parseInt(number, 10);
  // Promo: sentinela + sufijo numérico (agrupa por prefijo vía el comparador de abajo).
  const suffix = number.replace(/\D/g, '');
  return PROMO_SENTINEL + (suffix ? parseInt(suffix, 10) : 0);
}
function alphaPrefix(number: string): string {
  return number.replace(/[0-9]/g, '');
}
// Comparador que reproduce el ORDER BY del backend (§M1): numéricas por entero; luego promos
// agrupados por prefijo alfabético y su sufijo numérico. El front NO re-ordena por número:
// el binder confía en este orden. Se aplica una sola vez al construir la respuesta mock.
function compareNatural(a: string, b: string): number {
  const an = isPureNumber(a);
  const bn = isPureNumber(b);
  if (an && bn) return parseInt(a, 10) - parseInt(b, 10);
  if (an !== bn) return an ? -1 : 1; // numéricas antes que promos
  const pa = alphaPrefix(a);
  const pb = alphaPrefix(b);
  if (pa !== pb) return pa < pb ? -1 : 1;
  return numberSortKey(a) - numberSortKey(b);
}

// ===================================================================================
// v1.20-master-set-everywhere: el MISMO shape sirve 3 vistas, cambia el ALCANCE de la
// agregación (scope platform vs user_vault). MOCK: pendiente de backend real.
// ===================================================================================

// Pieza "en el scope": proyección mínima (cardId, finish, setId) para agregar por celda.
interface ScopePiece {
  cardId: string;
  setId: string;
  number: string;
  finish: Finish;
}

// Scope del mock (espeja MasterSetQueryScope de ARCHITECTURE §4.20a). `includeBuyable`
// SOLO en la vista (iii) del propio cliente; `owner` presente solo en user_vault.
export type MockMasterSetScope =
  | { kind: 'platform' }
  | { kind: 'user_vault'; owner: VaultOwnerRefDTO; holdings: HoldingDTO[]; includeBuyable?: boolean };

// Bóveda POR USUARIO para la vista admin (ii). u-777 (Ana) = las mismas piezas que
// mockHoldings ("mi bóveda" del cliente demo); u-778 (Bruno) = bóveda chica.
export const mockVaultHoldingsByUser: Record<string, HoldingDTO[]> = {
  'u-777': mockHoldings,
  'u-778': [
    {
      inventoryItemId: 'inv-3001',
      folio: 'INV-000301',
      card: cardById('c-pikachu'),
      productType: 'raw',
      rawCondition: 'NM',
      finish: 'normal',
      ownershipStatus: 'settled',
      status: 'in_custody',
      referenceValue: { status: 'priced', referenceMxnCents: 9500, capturedDate: '2026-08-13' },
      // v1.17-withdrawal-lifecycle (stream de retiros): settled y sin retiro activo → retirable.
      shipmentState: null,
      activeShipmentId: null,
      withdrawable: true,
      withdrawableReason: null,
    },
  ],
  // §M4-VAULT v1.79.3 (H-1): cuenta con el nombre FABRICADO del correo (`nameSource='derived'`,
  // P-73) y una carta en bóveda ⇒ «Bóvedas de clientes» la sirve con `name: null`.
  'u-780': [
    {
      inventoryItemId: 'inv-3101',
      folio: 'INV-000311',
      card: cardById('c-pikachu'),
      productType: 'raw',
      rawCondition: 'NM',
      finish: 'normal',
      ownershipStatus: 'settled',
      status: 'in_custody',
      referenceValue: { status: 'priced', referenceMxnCents: 9500, capturedDate: '2026-08-13' },
      shipmentState: null,
      activeShipmentId: null,
      withdrawable: true,
      withdrawableReason: null,
    },
  ],
};

/** Dueño de la bóveda en la vista (iii) — el propio usuario, SIN email (contrato §3). */
export const mockSelfVaultOwner: VaultOwnerRefDTO = { userId: 'u-mock', name: 'Cliente Demo' };

// Piezas del scope: plataforma = mockInventory on-hand; user_vault = holdings del usuario
// que siguen "en bóveda" (status NOT IN OFF_HAND; ambas titularidades pending|settled).
function piecesOfScope(scope: MockMasterSetScope): ScopePiece[] {
  // v1.42 (BLOQ-3): el binder es la colección de SINGLES — `productType='sealed'` se EXCLUYE de los
  // conteos/completitud (el sellado vive en su propia superficie «Sellado», no anclado como single).
  if (scope.kind === 'platform') {
    return mockInventory
      .filter((i) => isOnHand(i) && i.productType !== 'sealed')
      .map((i) => ({ cardId: i.card.id, setId: i.card.setId, number: i.card.number, finish: (i.finish ?? 'normal') as Finish }));
  }
  return scope.holdings
    .filter((h) => !OFF_HAND.includes(h.status) && h.productType !== 'sealed')
    .map((h) => ({ cardId: h.card.id, setId: h.card.setId, number: h.card.number, finish: (h.finish ?? 'normal') as Finish }));
}

// countsByFinish de una carta en el scope (solo acabados con ≥1 pieza), en orden de acabado.
const FINISH_DISPLAY_ORDER: Finish[] = ['normal', 'reverse_holo', 'holofoil', 'first_edition_holofoil'];
function countsByFinishFor(cardId: string, pieces: ScopePiece[]): { counts: MasterSetCellCountDTO[]; total: number } {
  const byFinish = new Map<Finish, number>();
  for (const p of pieces) {
    if (p.cardId !== cardId) continue;
    byFinish.set(p.finish, (byFinish.get(p.finish) ?? 0) + 1);
  }
  const counts = FINISH_DISPLAY_ORDER.filter((f) => byFinish.has(f)).map((finish) => ({
    finish,
    count: byFinish.get(finish)!,
  }));
  const total = counts.reduce((s, c) => s + c.count, 0);
  return { counts, total };
}

/**
 * `buyable` de una variante FALTANTE (SOLO vista (iii)): la pieza `listed` de plataforma MÁS
 * BARATA de ese (cardId, finish), o null si no hay nada publicado (contrato §3 v1.20).
 */
function cheapestListedFor(cardId: string, finish: Finish): { inventoryItemId: string; salePriceCents: number } | null {
  const candidates = mockListings.filter(
    (l) => l.card.id === cardId && l.finish === finish && l.sellable && l.displayPriceCents != null,
  );
  if (candidates.length === 0) return null;
  const best = candidates.reduce((a, b) => ((a.displayPriceCents ?? 0) <= (b.displayPriceCents ?? 0) ? a : b));
  /*
   * ⚠️⚠️ **HUECO DE CONTRATO — `MasterSetVariantDTO.buyable` NO ESTÁ EN LA TABLA DE §M10-IVA.3.**
   *
   * Es **superficie de cliente** (el contrato lo dice: *«`buyable` SOLO scope cliente (iii)»*) y
   * **pinta un precio de compra** —el CTA «Comprar MX$X» de `CellDrawer`—, pero el arquitecto
   * enumeró seis DTOs y éste no está entre ellos. **El importe correcto es `P`** (si no, el cajón
   * del binder sería la única superficie de la tienda mostrando la base limpia mientras el resto
   * muestra el exhibido), pero **el campo se sigue llamando `salePriceCents`**, que es justo el
   * nombre que §M10-IVA.3 retiró *porque conservarlo cambiando el significado es el defecto de D54
   * un nivel más abajo*.
   *
   * ⇒ **Se manda `P` con el nombre viejo, marcado, y se pide el rename al arquitecto.** ⛔ No lo
   * renombro yo: `API_CONTRACT.md` no es mío. Anotado en `docs/FRONTEND_NOTES.md`.
   * `// MOCK: pendiente de contrato`
   */
  return { inventoryItemId: best.inventoryItemId, salePriceCents: best.displayPriceCents! };
}

/**
 * P-15 (v1.27): referencia de mercado POR VARIANTE (carta+acabado) para el binder mock. El
 * backend guarda UNA PriceReference por acabado; aquí se deriva un precio DISTINTO por acabado
 * a partir de la base por carta (premium de reverse/holo) para que la UI demuestre el fix P-15
 * (Normal ≠ Reverse, nunca el mismo precio pintado en todas las variantes). Cartas sin base
 * (Zapdos) → null en TODOS los acabados = pending honesto ("—").
 */
const MOCK_VARIANT_REF_FACTOR: Record<Finish, number> = {
  normal: 1,
  reverse_holo: 1.25,
  holofoil: 1.6,
  first_edition_holofoil: 2.5,
  first_edition: 2,
};
export function mockMarketReferenceForVariant(cardId: string, finish: Finish): number | null {
  const base = mockReferenceByCardId[cardId];
  if (base == null) return null;
  return Math.round(base * (MOCK_VARIANT_REF_FACTOR[finish] ?? 1));
}

// Variantes de una celda: EXACTAMENTE una entrada por acabado de availableFinishes (orden del
// enum Finish). Piezas con finish FUERA del universo (drift) se ven en countsByFinish pero NO
// cuentan en expected/covered. `buyable` SOLO scope cliente y SOLO cuando covered=false.
// P-15 (v1.27): cada variante trae SU marketReferenceMxnCents (+ capturedDate solo con precio).
function variantsForCell(
  cardId: string,
  availableFinishes: Finish[],
  counts: MasterSetCellCountDTO[],
  includeBuyable: boolean,
  includePricing = false,
): MasterSetVariantDTO[] {
  return FINISH_DISPLAY_ORDER.filter((f) => availableFinishes.includes(f)).map((finish) => {
    const count = counts.find((c) => c.finish === finish)?.count ?? 0;
    const covered = count > 0;
    const marketReferenceMxnCents = mockMarketReferenceForVariant(cardId, finish);
    const variant: MasterSetVariantDTO = {
      finish,
      count,
      covered,
      marketReferenceMxnCents,
      // Contrato v1.27: capturedDate presente SOLO cuando hay precio (decoración de frescura).
      ...(marketReferenceMxnCents != null ? { capturedDate: '2026-08-13' } : {}),
      // v1.28 (P-18): consola de precios SOLO en scope platform (jamás en bóvedas de cliente).
      ...(includePricing ? { pricing: mockVariantPricing(cardId, finish) } : {}),
    };
    if (includeBuyable && !covered) variant.buyable = cheapestListedFor(cardId, finish);
    return variant;
  });
}

/**
 * Índice de sets con resumen agregado (GET /admin/inventory/master-sets · scope platform,
 * GET /admin/vaults/:userId/master-sets · GET /vault/master-sets · scope user_vault).
 * v1.20: contadores por VARIANTE (universo = Card.availableFinishes) + scope/owner.
 */
export function mockMasterSetIndex(
  params: {
    q?: string;
    page?: number;
    pageSize?: number;
    sort?: MasterSetSort;
  },
  scope: MockMasterSetScope = { kind: 'platform' },
): MasterSetIndexResponse {
  const pageSize = params.pageSize ?? 20;
  const page = params.page ?? 1;
  const sort: MasterSetSort = params.sort ?? 'release_desc';
  const pieces = piecesOfScope(scope);

  let summaries: MasterSetSummaryDTO[] = mockSets.map((s) => {
    const promo = MASTER_SET_PROMO_CELLS[s.id] ?? [];
    const numbered = numberedCardsOfSet(s.id);
    const catalogCardCount = numbered.length + promo.length;
    // Universo de VARIANTES del set = Σ |availableFinishes| (promos sintéticos = 1 acabado).
    const finishesByCard = new Map<string, Finish[]>(numbered.map((c) => [c.id, c.availableFinishes]));
    for (const p of promo) finishesByCard.set(p.cardId, ['holofoil']);
    const catalogVariantCount = [...finishesByCard.values()].reduce((sum, fs) => sum + fs.length, 0);
    // Cartas y variantes distintas con ≥1 pieza del scope + total de piezas del set.
    const owned = new Set<string>();
    const ownedVariants = new Set<string>();
    let totalPieces = 0;
    for (const p of pieces) {
      if (p.setId !== s.id || p.number.trim() === '') continue;
      owned.add(p.cardId);
      totalPieces += 1;
      // Solo variantes del UNIVERSO cuentan (drift de catálogo queda fuera de covered).
      if ((finishesByCard.get(p.cardId) ?? []).includes(p.finish)) ownedVariants.add(`${p.cardId}:${p.finish}`);
    }
    const distinctCardsOwned = owned.size;
    const distinctVariantsOwned = ownedVariants.size;
    const completionPct =
      catalogCardCount === 0 ? null : Math.round((distinctCardsOwned / catalogCardCount) * 1000) / 10;
    const variantCompletionPct =
      catalogVariantCount === 0 ? null : Math.round((distinctVariantsOwned / catalogVariantCount) * 1000) / 10;
    return {
      setId: s.id,
      name: s.name,
      series: s.series,
      releaseDate: s.releaseDate,
      year: s.year,
      printedTotal: SET_PRINTED_TOTAL[s.id],
      // v1.52 (M-47): la clave va SIEMPRE. Sin `?? null` a propósito (DT-Gd): la columna
      // `MockCardSetRow.logoUrl` es `string | null` REQUERIDA, así que si desapareciera de la
      // fila esto NO compilaría — que es justo el candado que el `??` desactivaba.
      logoUrl: s.logoUrl,
      // v1.80 (P-71): misma doctrina que `logoUrl` (columna requerida de la fila, sin `??`). La fila
      // plegada de un combinado conserva el del PRINCIPAL (el pliegue de abajo no lo toca).
      ptcgoCode: s.ptcgoCode,
      catalogCardCount,
      distinctCardsOwned,
      completionPct,
      totalPieces,
      catalogVariantCount,
      distinctVariantsOwned,
      variantCompletionPct,
    };
  });

  // v1.33 (P-27, §4.31c): PLIEGA los subset en la fila del principal — suma todos los agregados sobre
  // las partes, recomputa completitud (→ 50) y excluye el subset como fila propia. CA-71: si el
  // principal NO está importado, el subset se queda como su propia fila (no se pliega). Se hace ANTES
  // del filtro user_vault/q/sort para que la fila combinada (una sola) fluya por el resto del pipeline.
  const bySetId = new Map(summaries.map((s) => [s.setId, s]));
  for (const g of MASTER_SET_GROUPS) {
    const primary = bySetId.get(g.primary);
    if (!primary) continue; // CA-71: principal no importado → el subset no se pliega.
    const importedSubsets = g.subsets
      .filter((su) => bySetId.has(su.setId))
      .sort((a, b) => a.order - b.order);
    if (importedSubsets.length === 0) continue;
    for (const su of importedSubsets) {
      const sub = bySetId.get(su.setId)!;
      primary.catalogCardCount += sub.catalogCardCount;
      primary.catalogVariantCount += sub.catalogVariantCount;
      primary.distinctCardsOwned += sub.distinctCardsOwned;
      primary.distinctVariantsOwned += sub.distinctVariantsOwned;
      primary.totalPieces += sub.totalPieces;
      if (primary.printedTotal != null && sub.printedTotal != null) {
        primary.printedTotal += sub.printedTotal;
      }
      bySetId.delete(su.setId);
    }
    primary.completionPct =
      primary.catalogCardCount === 0
        ? null
        : Math.round((primary.distinctCardsOwned / primary.catalogCardCount) * 1000) / 10;
    primary.variantCompletionPct =
      primary.catalogVariantCount === 0
        ? null
        : Math.round((primary.distinctVariantsOwned / primary.catalogVariantCount) * 1000) / 10;
    primary.partSetIds = [g.primary, ...importedSubsets.map((s) => s.setId)];
  }
  summaries = summaries.filter((s) => bySetId.has(s.setId));

  // En scope user_vault el índice devuelve SOLO los sets con ≥1 pieza del usuario (contrato §3).
  if (scope.kind === 'user_vault') summaries = summaries.filter((s) => s.totalPieces > 0);

  if (params.q) {
    const q = params.q.toLowerCase();
    // v1.80 (P-71): por nombre O por código, «contiene» sin distinguir mayúsculas (contrato §M1).
    summaries = summaries.filter((s) => setMatchesQuery(s.name, s.ptcgoCode, q));
  }
  summaries.sort((a, b) => {
    if (sort === 'completion_asc') return (a.variantCompletionPct ?? 0) - (b.variantCompletionPct ?? 0);
    if (sort === 'pieces_desc') return b.totalPieces - a.totalPieces;
    // release_desc (default): más reciente primero.
    return (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '');
  });

  const total = summaries.length;
  const start = (page - 1) * pageSize;
  return {
    data: summaries.slice(start, start + pageSize),
    page,
    pageSize,
    total,
    scope: scope.kind,
    ...(scope.kind === 'user_vault' ? { owner: scope.owner } : {}),
  };
}

/**
 * Binder del set (GET /admin/inventory/master-sets/:setId y equivalentes por scope).
 * Celdas en ORDEN NATURAL. v1.20: variants[] por acabado (universo = availableFinishes),
 * expected/coveredVariantCount, scope/owner, y buyable SOLO en la vista (iii).
 */
export function mockMasterSetBinder(
  requestedSetId: string,
  scope: MockMasterSetScope = { kind: 'platform' },
): MasterSetBinderResponse {
  // v1.33 (P-27, §4.31b.6): normaliza un subset a su principal (canonicalSetId) antes de resolver.
  const { canonicalId, normalized } = normalizeMasterSetId(requestedSetId);
  const setId = canonicalId;
  const set = mockSets.find((s) => s.id === setId);
  if (!set) {
    throw new ApiFixtureNotFound(`CardSet ${requestedSetId} not found`);
  }
  const pieces = piecesOfScope(scope);
  const includeBuyable = scope.kind === 'user_vault' && scope.includeBuyable === true;

  // v1.33 (P-27, §4.31b.1): resuelve las PARTES. Un master combinado hace fan-in sobre partSetIds
  // (principal + subsets importados); un set normal es una sola parte (comportamiento previo intacto).
  const group = masterGroupOfPrimary(setId);
  const partSetIds = masterPartSetIds(setId); // undefined si es de una sola parte
  const isCombined = partSetIds != null && group != null;
  const orderedPartIds = partSetIds ?? [setId];

  // Construye las celdas de UNA parte (fan-in por su set-id real; cada celda conserva su identidad).
  const cellsForPart = (partSetId: string): MasterSetCardCellDTO[] => {
    const partPrinted = SET_PRINTED_TOTAL[partSetId] ?? null;
    const catalogCells = numberedCardsOfSet(partSetId).map((c) => {
      const { counts, total } = countsByFinishFor(c.id, pieces);
      return {
        cardId: c.id,
        number: c.number,
        name: c.name,
        rarity: c.rarity || undefined,
        imageSmallUrl: c.imageSmallUrl,
        availableFinishes: c.availableFinishes,
        countsByFinish: counts,
        totalCount: total,
      };
    });
    const promoCells = (MASTER_SET_PROMO_CELLS[partSetId] ?? []).map((p) => ({
      cardId: p.cardId,
      number: p.number,
      name: p.name,
      rarity: p.rarity || undefined,
      imageSmallUrl: `${IMG}/${p.number}.png`,
      availableFinishes: ['holofoil'] as Finish[],
      countsByFinish: [] as MasterSetCellCountDTO[],
      totalCount: 0,
    }));
    // Orden natural DENTRO del bloque (el orden de bloques lo da la concatenación por parte).
    return [...catalogCells, ...promoCells]
      .sort((a, b) => compareNatural(a.number, b.number))
      .map((c) => {
        const variants = variantsForCell(
          c.cardId,
          c.availableFinishes,
          c.countsByFinish,
          includeBuyable,
          scope.kind === 'platform',
        );
        return {
          ...c,
          // §BALL-ASC: solo scope platform; ni bóveda del panel ni del cliente la traen.
          ...(scope.kind === 'platform' && c.cardId === 'c-cel25c-25' ? { patternReverseOnly: true as const } : {}),
          numberSort: numberSortKey(c.number),
          isSecretRare:
            partPrinted != null && isPureNumber(c.number) && parseInt(c.number, 10) > partPrinted,
          expectedVariantCount: variants.length,
          coveredVariantCount: variants.filter((v) => v.covered).length,
          variants,
          ...(MASTER_SET_SEPARATE_PRODUCTS[c.cardId]
            ? { separateProducts: MASTER_SET_SEPARATE_PRODUCTS[c.cardId] }
            : {}),
          marketReferenceMxnCents: variants[0]?.marketReferenceMxnCents ?? null,
          // v1.33 (P-27, §4.31b.4): en un master combinado cada celda se etiqueta con su parte REAL.
          ...(isCombined ? { partSetId, partLabel: partLabelOf(partSetId, group!) } : {}),
        };
      });
  };

  // Bloque del PRINCIPAL primero, luego cada subset en orden de parte (§4.31b.3).
  const cells: MasterSetCardCellDTO[] = orderedPartIds.flatMap(cellsForPart);

  // v1.33 (P-27, §4.31b.5): conteos = Σ de las partes.
  const printedTotal = isCombined
    ? orderedPartIds.reduce<number | null>((sum, id) => {
        const pt = SET_PRINTED_TOTAL[id];
        return sum == null || pt == null ? null : sum + pt;
      }, 0)
    : SET_PRINTED_TOTAL[setId] ?? null;

  // v1.33 (P-27, §DTOs): `parts` solo en masters combinados; una entrada por parte, en orden de bloque.
  const parts: SetPartDTO[] | undefined = isCombined
    ? orderedPartIds.map((id, idx) => ({
        setId: id,
        name: mockSets.find((s) => s.id === id)?.name ?? id,
        label: partLabelOf(id, group!),
        isPrimary: id === group!.primary,
        order: idx,
        catalogCardCount: numberedCardsOfSet(id).length + (MASTER_SET_PROMO_CELLS[id]?.length ?? 0),
        // v1.80 (P-71): el código de ESTA parte, no el del principal.
        ptcgoCode: mockSets.find((s) => s.id === id)?.ptcgoCode ?? null,
      }))
    : undefined;

  return {
    set: { id: set.id, name: set.name, series: set.series, releaseDate: set.releaseDate, ptcgoCode: set.ptcgoCode },
    printedTotal,
    catalogCardCount: cells.length,
    cells,
    scope: scope.kind,
    ...(scope.kind === 'user_vault' ? { owner: scope.owner } : {}),
    ...(parts ? { parts } : {}),
    // canonicalSetId SOLO cuando se pidió por un subset y se normalizó al principal (§4.31b.6).
    ...(normalized ? { canonicalSetId: setId } : {}),
  };
}

/** Owner ref de un usuario para la vista admin (ii) — CON email (contrato §M1 v1.20). */
export function mockVaultOwnerOf(userId: string): VaultOwnerRefDTO {
  const u = mockAdminUsers.find((x) => x.id === userId);
  if (!u || !(userId in mockVaultHoldingsByUser)) {
    throw new ApiFixtureNotFound(`User ${userId} has no vault`);
  }
  // Ref de CLIENTE: siempre con correo (I-STF-1, §M6-U.8 (b)); `?? ''` replica lo que emite el backend si la invariante se rompiera.
  return { userId: u.id, name: mockCustomerDisplayName(u.id, u.name), email: u.email ?? '' };
}

/**
 * Lista de clientes CON bóveda (GET /admin/vaults, `vault_operator+`). Valuación con la
 * MISMA base del portafolio (§3): referencia del acabado; pendientes excluidos y contados.
 */
export function mockAdminVaults(params: {
  q?: string;
  page?: number;
  pageSize?: number;
  sort?: AdminVaultSort;
}): AdminVaultListResponse {
  const pageSize = params.pageSize ?? 20;
  const page = params.page ?? 1;
  const sort: AdminVaultSort = params.sort ?? 'value_desc';

  let rows: AdminVaultSummaryDTO[] = Object.entries(mockVaultHoldingsByUser).map(([userId, holdings]) => {
    const user = mockAdminUsers.find((u) => u.id === userId);
    const inVault = holdings.filter((h) => !OFF_HAND.includes(h.status));
    let totalValueMxnCents = 0;
    let pendingPriceCount = 0;
    for (const h of inVault) {
      if (h.referenceValue.referenceMxnCents != null) totalValueMxnCents += h.referenceValue.referenceMxnCents;
      else pendingPriceCount += 1;
    }
    return {
      userId,
      name: user ? mockCustomerDisplayName(userId, user.name) : null,
      email: user?.email ?? '',
      pieceCount: inVault.length,
      totalValueMxnCents,
      pendingPriceCount,
    };
  });
  // §BOVEDA-COBRADA-SIN-PIEZAS: clienta SIN piezas a su nombre con un pedido pagado al que le faltan 3 cartas.
  const orphan = mockAdminUsers.find((u) => u.id === 'u-779');
  if (orphan && !(orphan.id in mockVaultHoldingsByUser)) {
    rows.push({
      userId: orphan.id,
      name: mockCustomerDisplayName(orphan.id, orphan.name),
      email: orphan.email ?? '',
      pieceCount: 0,
      totalValueMxnCents: 0,
      pendingPriceCount: 0,
      unassignedPaidOrders: [{ orderId: MOCK_UNASSIGNED_ORDER_ID, orderNumber: 'TCG-9005', missingCount: 3 }],
    });
  }

  if (params.q) {
    const q = params.q.toLowerCase();
    rows = rows.filter(
      (r) => (r.name ?? '').toLowerCase().includes(q) || r.email.toLowerCase().includes(q),
    );
  }
  rows.sort((a, b) => {
    if (sort === 'pieces_desc') return b.pieceCount - a.pieceCount;
    // v1.79.3 (H-1, prueba 28): `null` al final, y entre ellos por correo.
    if (sort === 'name_asc') {
      if (a.name === null && b.name === null) return a.email < b.email ? -1 : a.email > b.email ? 1 : 0;
      if (a.name === null) return 1;
      if (b.name === null) return -1;
      return a.name.localeCompare(b.name);
    }
    return b.totalValueMxnCents - a.totalValueMxnCents; // value_desc default
  });

  const total = rows.length;
  const start = (page - 1) * pageSize;
  return { data: rows.slice(start, start + pageSize), page, pageSize, total };
}

// Error interno del mock con el shape del contrato (404 NOT_FOUND). Se traduce a
// ApiClientError en api.ts (que sí importa ApiClientError; fixtures no debe importarlo).
export class ApiFixtureNotFound extends Error {}

// Error genérico del mock con status + errorCode del contrato (422 ITEM_NOT_ADJUSTABLE,
// 400 VALIDATION_ERROR…). api.ts lo traduce a ApiClientError.
export class ApiFixtureError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

// v1.20.1 — Idempotencia del ajuste `encontrada`: batchKey → respuesta guardada (MISMO mecanismo
// que el alta por lote / InventoryBatch M-21). Un replay NO re-crea piezas ni filas de ajuste.
const mockAdjustmentStore = new Map<string, InventoryAdjustmentResponse>();

/**
 * Ajuste de inventario por levantamiento físico (POST /admin/inventory/adjustments,
 * `vault_operator+`, auditado). Motivo OBLIGATORIO; modelo POR-PIEZA (contrato §M1 v1.20.1):
 * encontrada → CREA pieza(s) in_stock (con `batchKey?` idempotente: un replay devuelve la
 * respuesta original con idempotentReplay:true, sin re-crear); perdida|danada|error_captura →
 * status de UNA pieza existente (lost | damaged | withdrawn) con note obligatoria y SIN
 * batchKey. Solo piezas platform con status ∈ {in_stock, listed} son ajustables
 * (422 ITEM_NOT_ADJUSTABLE en el resto). Respuesta v1.20.1: `adjustmentIds` (una fila
 * InventoryAdjustment por pieza, alineada 1:1 con inventoryItemIds/folios).
 */
export function mockCreateAdjustment(req: InventoryAdjustmentRequest): InventoryAdjustmentResponse {
  if (req.reason === 'encontrada') {
    // v1.20.1 — replay idempotente por batchKey (mismo mecanismo que el alta por lote):
    // NO re-crea piezas ni filas de ajuste; devuelve la respuesta original guardada.
    if (req.batchKey) {
      const prior = mockAdjustmentStore.get(req.batchKey);
      if (prior) return { ...prior, idempotentReplay: true };
    }
    const item = req.item;
    const card = mockCards.find((c) => c.id === item.cardId);
    if (!card) throw new ApiFixtureError(404, 'NOT_FOUND', 'card not found');
    const finish = (item.finish ?? 'normal') as Finish;
    if (item.productType === 'raw' && !card.availableFinishes.includes(finish)) {
      throw new ApiFixtureError(422, 'FINISH_NOT_AVAILABLE', 'finish not available');
    }
    // acquisitionType default aportacion_en_especie → PRICE_PENDING si no hay referencia (paridad alta).
    const acq = item.acquisitionType ?? 'aportacion_en_especie';
    if (acq === 'aportacion_en_especie' && mockReferenceByCardId[card.id] == null) {
      throw new ApiFixtureError(422, 'PRICE_PENDING', 'no reference for aportacion');
    }
    const qty = item.productType === 'graded' ? 1 : item.qty ?? 1;
    const folios: string[] = [];
    const inventoryItemIds: string[] = [];
    const adjustmentIds: string[] = [];
    for (let k = 0; k < qty; k++) {
      const seq = String(mockInventory.length + 400 + k).padStart(6, '0');
      folios.push(`INV-${seq}`);
      inventoryItemIds.push(`inv-adj-${seq}`);
      // Una fila InventoryAdjustment POR PIEZA (M-24), alineada 1:1 con folios (v1.20.1).
      adjustmentIds.push(`adj-${seq}`);
    }
    const res: InventoryAdjustmentResponse = {
      adjustmentIds,
      reason: 'encontrada',
      inventoryItemIds,
      folios,
      fromStatus: null,
      toStatus: 'in_stock',
      idempotentReplay: false,
    };
    if (req.batchKey) mockAdjustmentStore.set(req.batchKey, res);
    return res;
  }

  if (!req.note?.trim()) throw new ApiFixtureError(400, 'VALIDATION_ERROR', 'note is required');
  const piece = mockInventory.find((i) => i.id === req.inventoryItemId);
  if (!piece) throw new ApiFixtureError(404, 'NOT_FOUND', 'inventory item not found');
  if (piece.ownerType !== 'platform' || (piece.status !== 'in_stock' && piece.status !== 'listed')) {
    throw new ApiFixtureError(422, 'ITEM_NOT_ADJUSTABLE', `status ${piece.status} not adjustable`);
  }
  const toStatus: InventoryStatus =
    req.reason === 'perdida' ? 'lost' : req.reason === 'danada' ? 'damaged' : 'withdrawn';
  const fromStatus = piece.status;
  piece.status = toStatus;
  pushMockMovement(piece.id, { fromStatus, toStatus, reason: 'adjustment', note: req.note });
  return {
    // Longitud 1 en motivos ≠ encontrada (una pieza existente → una fila de ajuste).
    adjustmentIds: [`adj-${Math.random().toString(36).slice(2, 8)}`],
    reason: req.reason,
    inventoryItemIds: [piece.id],
    folios: [piece.folio],
    fromStatus,
    toStatus,
    idempotentReplay: false,
  };
}

/**
 * POST /admin/inventory/items/bulk-remove (P-29, backend implementado). Da de baja N piezas
 * ajustables de UNA variante (carta + acabado, o carta + sellado) de un golpe. Selecciona piezas
 * platform con status ∈ {in_stock, listed} de esa variante y las saca por `reason` (perdida → lost;
 * danada → damaged; error_captura → withdrawn). ATÓMICO: si hay menos disponibles que `quantity`,
 * NO baja ninguna y lanza 422 INSUFFICIENT_STOCK con `{ available, requested }`.
 */
export function mockBulkRemove(req: BulkRemoveInventoryRequest): BulkRemoveInventoryResponse {
  const card = mockCards.find((c) => c.id === req.cardId);
  if (!card) throw new ApiFixtureError(404, 'NOT_FOUND', 'card not found');
  if (!Number.isInteger(req.quantity) || req.quantity < 1) {
    throw new ApiFixtureError(400, 'VALIDATION_ERROR', 'quantity must be >= 1');
  }
  // `note` es OBLIGATORIA y no-vacía (backend `@IsString() note!`): sin ella ⇒ 400 (refleja la
  // llamada real, no la enmascara).
  if (typeof req.note !== 'string' || req.note.trim() === '') {
    throw new ApiFixtureError(400, 'VALIDATION_ERROR', 'note is required');
  }
  // Idempotencia por batchKey (v1.35, kind='bulk_remove'): un replay del mismo batchKey NO re-baja;
  // devuelve la respuesta guardada con idempotentReplay:true (cierra el «encogimiento fantasma»).
  if (req.batchKey) {
    const prior = mockBulkRemoveStore.get(req.batchKey);
    if (prior) return { ...prior, idempotentReplay: true };
  }
  const productType = req.productType ?? 'raw';
  const reason = req.reason;
  const toStatus: InventoryStatus =
    reason === 'perdida' ? 'lost' : reason === 'danada' ? 'damaged' : 'withdrawn';

  if (req.versionKey != null && productType === 'sealed') {
    throw new ApiFixtureError(400, 'VALIDATION_ERROR', 'versionKey does not apply to sealed');
  }
  const adjustable = mockInventory.filter(
    (i) =>
      i.card.id === req.cardId &&
      i.ownerType === 'platform' &&
      (i.status === 'in_stock' || i.status === 'listed') &&
      i.productType === productType &&
      (productType === 'raw'
        ? (i.finish ?? 'normal') === req.finish
        : req.sealedCondition == null || (i.sealedCondition ?? 'mint') === req.sealedCondition),
  );
  // §BALL-ASC: la baja es por versión (`version.key`); con varias y sin elegir no se adivina.
  const keyOf = (i: InventoryItemDTO) => i.version?.key ?? 'en';
  if (productType === 'raw' && req.versionKey == null) {
    const versions = new Map<string, { version: VersionDTO; available: number }>();
    for (const i of adjustable) {
      const found = versions.get(keyOf(i));
      if (found) found.available += 1;
      else versions.set(keyOf(i), { version: i.version ?? { key: 'en', language: 'en', stamp: null }, available: 1 });
    }
    if (versions.size > 1) {
      throw new ApiFixtureError(422, 'VERSION_CHOICE_REQUIRED', 'choose a version', { versions: [...versions.values()] });
    }
  }
  const candidates = req.versionKey == null ? adjustable : adjustable.filter((i) => keyOf(i) === req.versionKey);
  // ATÓMICO: si no alcanzan, no se baja ninguna (money-safe, misma barrera que el backend).
  if (candidates.length < req.quantity) {
    throw new ApiFixtureError(422, 'INSUFFICIENT_STOCK', 'not enough adjustable pieces', {
      available: candidates.length,
      requested: req.quantity,
    });
  }
  const toRemove = candidates.slice(0, req.quantity);
  const folios: string[] = [];
  const inventoryItemIds: string[] = [];
  const adjustmentIds: string[] = [];
  for (const piece of toRemove) {
    const fromStatus = piece.status;
    piece.status = toStatus;
    pushMockMovement(piece.id, { fromStatus, toStatus, reason: 'adjustment', note: `bulk-remove:${reason}` });
    folios.push(piece.folio);
    inventoryItemIds.push(piece.id);
    adjustmentIds.push(`adj-${Math.random().toString(36).slice(2, 8)}`);
  }
  const res: BulkRemoveInventoryResponse = {
    ...(req.batchKey ? { batchKey: req.batchKey } : {}),
    idempotentReplay: false,
    removed: toRemove.length,
    requested: req.quantity,
    reason,
    toStatus,
    inventoryItemIds,
    folios,
    adjustmentIds,
  };
  if (req.batchKey) mockBulkRemoveStore.set(req.batchKey, res);
  return res;
}

// Idempotencia de baja rápida: batchKey → resultado guardado (replay sin re-bajar, contrato §M1 v1.35).
const mockBulkRemoveStore = new Map<string, BulkRemoveInventoryResponse>();

// Idempotencia de lote: batchKey → resultado guardado (replay sin re-crear, contrato §M1).
const mockBatchStore = new Map<string, BatchCreateInventoryResponse>();

/** Alta por LOTE (POST /admin/inventory/items/batch) — tolerante por-línea. */
export function mockBatchCreate(req: BatchCreateInventoryRequest): BatchCreateInventoryResponse {
  // MOCK (arnés E2E, `ids-quick-add.spec.ts`): en el simulador no hay red que interceptar; la última petición al lote
  // queda expuesta para que el navegador afirme el CUERPO que el alta rápida mandó (`language`, `cardProductId`).
  (globalThis as { __thMockLastBatchRequest?: BatchCreateInventoryRequest }).__thMockLastBatchRequest = req;
  const prior = mockBatchStore.get(req.batchKey);
  if (prior) return { ...prior, idempotentReplay: true };

  let createdItems = 0;
  let failedLines = 0;
  let pushed = 0;
  const results: BatchInventoryLineResult[] = req.items.map((line, index) => {
    // v1.39 (P-38): sellado por IDENTIDAD (`sealedProductId`) — el backend DERIVA la Card ancla y el
    // mercado desde el SealedProduct; el cliente NO manda cardId. Money-safe: manual solo llena el hueco.
    if (line.productType === 'sealed' && line.sealedProductId) {
      const sp = Object.values(MOCK_SEALED_PRODUCTS)
        .flat()
        .find((p) => p.id === line.sealedProductId);
      if (!sp) {
        failedLines += 1;
        return { index, ok: false, error: { code: 'SEALED_PRODUCT_NOT_FOUND', message: 'sealed product not found or inactive' } };
      }
      // v1.41 (IMP-1): el gate es sobre el mercado AUTORITATIVO GATEADO (== SealedProductDTO.
      // effectiveMarketCents), NO sobre `marketRef` (caché informativo). Con dial off ⇒ null ⇒ el
      // manual es aceptado; con mercado gateado presente ⇒ el manual → MANUAL_MARKET_NOT_ALLOWED.
      const gatedMarket = mockEffectiveMarketCents(sp);
      const manual = line.manualMarketMxnCents;
      if (manual != null) {
        if (gatedMarket != null) {
          failedLines += 1;
          return { index, ok: false, error: { code: 'MANUAL_MARKET_NOT_ALLOWED', message: 'market already resolved' } };
        }
        if (manual <= 0) {
          failedLines += 1;
          return { index, ok: false, error: { code: 'VALIDATION_ERROR', message: 'manual market must be > 0' } };
        }
      }
      const resolvedMarket = gatedMarket ?? (manual != null && manual > 0 ? manual : null);
      // Aportación sin mercado resuelto (ni vivo ni manual) → precio pendiente (money-safe, nunca 0).
      if (line.acquisitionType === 'aportacion_en_especie' && resolvedMarket == null) {
        failedLines += 1;
        return { index, ok: false, error: { code: 'PRICE_PENDING', message: 'no market for aportacion' } };
      }
      const qty = line.qty ?? 1;
      const base = mockInventory.length + createdItems + 1;
      const folios: string[] = [];
      const inventoryItemIds: string[] = [];
      for (let k = 0; k < qty; k++) {
        const seq = String(base + k).padStart(6, '0');
        folios.push(`INV-${seq}`);
        inventoryItemIds.push(`inv-batch-${seq}`);
      }
      createdItems += qty;
      return { index, ok: true, folios, inventoryItemIds };
    }
    const card = mockCards.find((c) => c.id === line.cardId);
    // Validaciones por-línea (reflejan el backend; una línea inválida NO tumba las demás).
    if (!card) {
      failedLines += 1;
      return { index, ok: false, error: { code: 'NOT_FOUND', message: 'card not found' } };
    }
    if (line.productType === 'graded' && (line.qty ?? 1) > 1) {
      failedLines += 1;
      return { index, ok: false, error: { code: 'VALIDATION_ERROR', message: 'graded qty must be 1' } };
    }
    if (line.productType === 'graded' && !line.certNumber?.trim()) {
      failedLines += 1;
      return { index, ok: false, error: { code: 'VALIDATION_ERROR', message: 'graded requires certNumber' } };
    }
    if (line.productType === 'sealed' && line.rawCondition) {
      failedLines += 1;
      return { index, ok: false, error: { code: 'VALIDATION_ERROR', message: 'sealed has no condition' } };
    }
    const finish = (line.finish ?? 'normal') as Finish;
    // MOCK §IDS.4 (v1.116.3): `cardProductId` solo un producto de liga (`stamped`) de la carta. Con liga, el acabado
    // se valida contra los acabados de ESE producto (`P.finishes`, como `inventory.service.ts:971`; TL-ALTA-2), no
    // contra `Card.availableFinishes`; sin liga, contra los de la carta, como siempre. Fuera ⇒ `FINISH_NOT_AVAILABLE`.
    const productCombos =
      line.cardProductId != null
        ? mockCardVersions(card.id, card.availableFinishes, null).combos.filter((c) => c.stamp?.productId === line.cardProductId)
        : [];
    const stamp = productCombos[0]?.stamp ?? null;
    if (line.cardProductId != null && !stamp) {
      failedLines += 1;
      return { index, ok: false, error: { code: 'VALIDATION_ERROR', message: 'cardProductId is not a stamped product of this card' } };
    }
    // §BALL-ASC: en la carta sin reverse normal, reverse solo entra con patrón.
    const patternPiece = line.pattern && finish === 'reverse_holo'
      ? mockCardVersions(card.id, card.availableFinishes, null).combos.find((c) => c.pattern?.code === line.pattern)?.pattern ?? null
      : null;
    const finishAllowed = stamp ? productCombos.some((c) => c.finish === finish) : card.availableFinishes.includes(finish) || patternPiece != null;
    if (line.productType === 'raw' && !finishAllowed) {
      failedLines += 1;
      return { index, ok: false, error: { code: 'FINISH_NOT_AVAILABLE', message: 'finish not available' } };
    }
    // Aportación en especie sin referencia → precio pendiente (cola del dueño).
    if (line.acquisitionType === 'aportacion_en_especie' && mockReferenceByCardId[card.id] == null) {
      failedLines += 1;
      return { index, ok: false, error: { code: 'PRICE_PENDING', message: 'no reference for aportacion' } };
    }
    const qty = line.productType === 'graded' ? 1 : line.qty ?? 1;
    // Las piezas raw se PERSISTEN en el simulador (abajo): el folio sigue la longitud real del inventario.
    const base = mockInventory.length - pushed + createdItems + 1;
    const folios: string[] = [];
    const inventoryItemIds: string[] = [];
    for (let k = 0; k < qty; k++) {
      const seq = String(base + k).padStart(6, '0');
      folios.push(`INV-${seq}`);
      inventoryItemIds.push(`inv-batch-${seq}`);
    }
    createdItems += qty;
    if (line.productType === 'raw') {
      // MOCK §IDS.4: la pieza nace con su versión (idioma + liga) y aparece en el cajón de la variante con sus insignias
      // (`PieceVersion`), como la devolvería `GET /admin/inventory/items`. Inglés sin liga = `EN_DEFAULT_VERSION`.
      const language = line.language ?? 'en';
      for (let k = 0; k < qty; k++) {
        mockInventory.push({
          id: inventoryItemIds[k],
          folio: folios[k],
          card,
          version: patternPiece
            ? { key: `${language}.${patternPiece.code}`, language, stamp: null, pattern: patternPiece }
            : stamp || language !== 'en' ? { key: stamp ? `${language}.${stamp.productId}` : language, language, stamp } : EN_DEFAULT_VERSION,
          ...(patternPiece ? { pattern: patternPiece } : {}),
          productType: 'raw',
          rawCondition: 'NM',
          finish,
          status: 'in_stock',
          ownerType: 'platform',
          acquisitionType: line.acquisitionType,
          ...(line.acquisitionCostCents != null ? { acquisitionCostCents: line.acquisitionCostCents } : {}),
        });
        pushed += 1;
      }
    }
    return { index, ok: true, folios, inventoryItemIds };
  });

  const res: BatchCreateInventoryResponse = {
    batchKey: req.batchKey,
    idempotentReplay: false,
    summary: { requested: req.items.length, createdItems, failedLines },
    results,
  };
  mockBatchStore.set(req.batchKey, res);
  return res;
}

/** Publicar por LOTE (POST /admin/inventory/items/bulk-publish) — tolerante por-línea. */
export function mockBulkPublish(req: BulkPublishRequest): BulkPublishResponse {
  let published = 0;
  let failedLines = 0;
  const results: BulkPublishLineResult[] = req.items.map((line, index) => {
    const item = mockInventory.find((i) => i.id === line.inventoryItemId);
    if (!item) {
      failedLines += 1;
      return { index, inventoryItemId: line.inventoryItemId, ok: false, error: { code: 'NOT_FOUND', message: 'item not found' } };
    }
    if (item.ownerType !== 'platform') {
      failedLines += 1;
      return { index, inventoryItemId: line.inventoryItemId, ok: false, error: { code: 'ITEM_NOT_PUBLISHABLE', message: 'not platform inventory' } };
    }
    // Status publicable = { in_stock, listed }; cualquier otro → ITEM_NOT_PUBLISHABLE.
    if (item.status !== 'in_stock' && item.status !== 'listed') {
      failedLines += 1;
      return { index, inventoryItemId: line.inventoryItemId, ok: false, error: { code: 'ITEM_NOT_PUBLISHABLE', message: `status ${item.status} not publishable` } };
    }
    // Precio: override manual, o derivado (regla de venta + referencia del acabado).
    let salePriceCents: number | undefined;
    let priceSource: 'manual' | 'derived' = 'derived';
    if (line.listPriceCents != null) {
      salePriceCents = line.listPriceCents;
      priceSource = 'manual';
    } else if (item.productType === 'sealed') {
      // Sellado sin precio manual y sin override → no se resuelve.
      salePriceCents = item.listPriceCents;
    } else {
      // v2.0: el precio de venta lo da la CURVA (piso incluido), no una regla por rareza.
      const ref = mockMarketReferenceForVariant(item.card.id, (item.finish ?? 'normal') as Finish);
      salePriceCents = mockDemoQuote('sale', ref).cents ?? undefined;
    }
    if (salePriceCents == null) {
      failedLines += 1;
      // v1.26 (④): la variante priceless ESCALA a la cola de pendientes; el backend devuelve el id
      // de la PendingPriceEntry escalada (deep-link a M2). El mock lo simula de forma determinista.
      return {
        index,
        inventoryItemId: line.inventoryItemId,
        ok: false,
        error: { code: 'PRICE_PENDING', message: 'price could not be resolved' },
        pendingPriceEntryId: `ppe-${line.inventoryItemId}`,
      };
    }
    // in_stock → publica; listed → no-op idempotente (igual devuelve ok:true).
    const wasListed = item.status === 'listed';
    item.status = 'listed';
    if (priceSource === 'manual') item.listPriceCents = salePriceCents;
    if (!wasListed) published += 1;
    return { index, inventoryItemId: line.inventoryItemId, ok: true, status: 'listed', salePriceCents, priceSource };
  });

  return { summary: { requested: req.items.length, published, failedLines }, results };
}

/**
 * ⚠️ Fila mock: sin los TRES campos **server-derived** (`isTerminal`, `isPayable`,
 * `pendingDecisionItemCount`), y **con** las columnas de pagabilidad, que son lo contrario —
 * columnas de la «tabla» sin las cuales la derivación no se puede hacer. Ver
 * `MockPayabilityColumns`.
 *
 * ⚠️ **Las CUATRO son OBLIGATORIAS, no opcionales, y ésa es la corrección de §M5-P + §M5-V.** Con
 * `verifiedAt?` opcional, **omitir un ancla era gratis**; con `approvedTotalCents?` heredado del
 * DTO, **omitir el término V-a también lo era** — y `sr-3001` volvió a salir pagable sin que nadie
 * decidiera nada. Ahora cada fila **declara** si la carta llegó, si se verificó, si se aprobó algo
 * y si va por el ciclo — incluido decir `null`, que es una afirmación y no un olvido.
 */
export type MockAdminBuylistRow = Omit<
  AdminBuylistDTO,
  'isTerminal' | 'isPayable' | 'isRejectable' | 'pendingDecisionItemCount' | keyof MockPayabilityColumns
> &
  MockPayabilityColumns &
  MockFlowColumns;

/** §BUYLIST-FLUJO F1: columnas del servidor falso que NO viajan en el DTO (solo alimentan `payout`/`offerNet`/`statusClock`). */
export type MockFlowColumns = Partial<{
  offerGrossCents: number;
  offerShippingFeeCents: number;
  offerNetCents: number;
  offerAcceptDeadlineAt: string;
  shipmentConfirmedAt: string;
  payoutNetCents: number;
}>;
const MOCK_FLOW_COLUMN_KEYS: (keyof MockFlowColumns)[] = [
  'offerGrossCents',
  'offerShippingFeeCents',
  'offerNetCents',
  'offerAcceptDeadlineAt',
  'shipmentConfirmedAt',
  'payoutNetCents',
];

export const mockAdminBuylist: MockAdminBuylistRow[] = [
  /**
   * ⚠️ **Una solicitud `cotizada` — «POR OFERTAR».** Sin ella el servidor falso no tenía ninguna
   * fila en el estado donde vive **la mesa de decisión**, así que el ciclo entero era
   * indemostrable en modo mock (y sin cobertura E2E).
   *
   * Sus TRES líneas están elegidas para cubrir los tres casos que la mesa existe para no
   * confundir, y que son exactamente los que `MOCK_POSITIONS` siembra:
   *  - **Charizard** → posición completa (5/1/1/2 = 9 de 10): la tira con sus cuatro sumandos.
   *  - **Pikachu**   → **un CERO REAL** (0/0/0/0): retícula y titular presentes.
   *  - **Eevee**     → **`positionUnavailable`**: no hay retícula, hay una frase. *Un cero que
   *    significa «no pude contar» se ve confiable y empuja a comprar de más.*
   */
  {
    id: 'sr-3004',
    userId: 'u-777',
    status: 'cotizada',
    quotedTotalCents: 138000,
    createdAt: '2026-08-30T14:00:00Z',
    // Nada ha llegado y nada se ha verificado: la carta sigue en casa del vendedor.
    receivedAt: null,
    verifiedAt: null,
    // Nada aprobado y ninguna oferta emitida: la mesa de decisión es justo el paso anterior.
    approvedTotalCents: null,
    offerSentAt: null,
    seller: { id: 'u-777', name: 'Ash Ketchum', email: 'ash@example.com' },
    items: [
      { id: 'sri-desk-1', card: cardById('c-charizard'), productType: 'raw', rawCondition: 'NM', finish: 'holofoil', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 90000, itemStatus: 'cotizada' },
      { id: 'sri-desk-2', card: cardById('c-pikachu'), productType: 'raw', rawCondition: 'NM', finish: 'normal', rarity: 'Common', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 45000, itemStatus: 'cotizada' },
      { id: 'sri-desk-3', card: cardById('c-eevee'), productType: 'raw', rawCondition: 'NM', finish: 'reverse_holo', rarity: 'Reverse Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 3000, itemStatus: 'cotizada' },
    ],
  },
  {
    id: 'sr-3001',
    userId: 'u-777',
    status: 'verificacion',
    quotedTotalCents: 50200,
    createdAt: '2026-08-12T14:00:00Z',
    // ⚠️ v1.51.8: el backend sella `verifiedAt` en el MISMO `verify()` que pone `verificacion`, así
    // que una fila en este estado SIN la marca no existe en producción. La fixture no la tenía y
    // eso la volvía no-pagable: no era un dato de más, era un estado imposible.
    // ⚠️ v1.57 (§M5-P): y `receivedAt` ANTES, porque el camino legítimo a `verificacion` pasa por
    // `receive`. Una fila pagable sin esta marca es el PoC del eje 2 —MX$320 pagados por mercancía
    // que nunca llegó—, no una fila de demostración.
    receivedAt: '2026-08-12T15:00:00Z',
    verifiedAt: '2026-08-12T16:00:00Z',
    // ⚠️⚠️ v1.61 (§M5-V, V-a): **NADA APROBADO TODAVÍA ⇒ NO SE PAGA.** Sus tres líneas siguen en
    // `verificacion`/`recibida`, así que `approvedTotalCents` es `null` — *«nadie decidió nada»*,
    // que no es lo mismo que `0`. Ésta es la fila exacta del hallazgo de QA: con solo los tres
    // términos de v1.57 el servidor falso la declaraba `isPayable: true` y encendía «Pagar por
    // SPEI» donde el servidor real responde `422`. Fuera del ciclo (`offerSentAt: null`), así que
    // V-b no aplica y su `pendingDecisionItemCount` es 0: el botón está apagado por V-a.
    approvedTotalCents: null,
    offerSentAt: null,
    items: mockSellRequests[0].items,
  },
  {
    id: 'sr-3002',
    userId: 'u-778',
    status: 'recibida',
    quotedTotalCents: 1200,
    createdAt: '2026-08-13T08:00:00Z',
    // `recibida` SOLO se alcanza por `receive`, que es el único escritor del ancla (§M5-P).
    receivedAt: '2026-08-13T09:00:00Z',
    verifiedAt: null,
    approvedTotalCents: null,
    offerSentAt: null,
    items: [
      { id: 'sri-9', card: cardById('c-machamp'), productType: 'raw', rawCondition: 'NM', finish: 'normal', rarity: 'Uncommon', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 1200, itemStatus: 'recibida' },
    ],
  },
  // G3: solicitud en etapa `aprobada` (pestaña "Por pagar") — muestra pago SPEI/reveal y
  // convertir a inventario habilitado, sin los botones de aprobar/ajustar/rechazar (etapa previa).
  {
    id: 'sr-3003',
    userId: 'u-779',
    status: 'aprobada',
    quotedTotalCents: 30000,
    approvedTotalCents: 28000,
    createdAt: '2026-08-14T10:00:00Z',
    // Pasó por recepción Y verificación, y su línea está APROBADA ⇒ `isPayable` (los CUATRO
    // términos escalares de §M5-V.0). Sin cualquiera de esas columnas la fila sería `aprobada`
    // PERO NO pagable, que es exactamente el caso que el servidor rechaza con 422.
    receivedAt: '2026-08-14T18:00:00Z',
    verifiedAt: '2026-08-15T10:00:00Z',
    // Fuera del ciclo: llegó por la verificación clásica (`respond(accept)`), no por M-46.
    offerSentAt: null,
    items: [
      { id: 'sri-appr', card: cardById('c-charizard'), productType: 'raw', rawCondition: 'NM', finish: 'holofoil', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 30000, approvedPriceCents: 28000, itemStatus: 'aprobada' },
    ],
  },
  /**
   * ⚠️⚠️ **EL FINAL POR DEFECTO DEL CICLO M-46** (§M5-V.3): oferta emitida, paquete recibido y
   * verificado, y **ninguna línea juzgada**. Sin §M5-V ésta se pagaba, sus cartas **nunca podían
   * convertirse a inventario** y la tarjeta del periodo reportaba MX$0 sobre dinero que salió.
   *
   * Existe para que el servidor falso pueda DEMOSTRAR las dos mitades de V-b:
   *  - `isPayable: false` con `pendingDecisionItemCount: 2` ⇒ el botón apagado **y el porqué**;
   *  - `pay-spei` ⇒ `422 ITEMS_NOT_DECIDED` con **los ids de las dos líneas `buy`**.
   * ⚠️ La línea `skip` **NO** cuenta y se queda en `verificacion` a propósito: es la mitad que un
   * predicado «ninguna línea sin veredicto» a secas rompería (toda oferta con cherry-pick).
   */
  {
    id: 'sr-3005',
    userId: 'u-781',
    status: 'verificacion',
    quotedTotalCents: 105000,
    createdAt: '2026-08-28T14:00:00Z',
    receivedAt: '2026-09-01T15:00:00Z',
    verifiedAt: '2026-09-01T16:00:00Z',
    approvedTotalCents: null,
    offerSentAt: '2026-08-29T10:00:00Z',
    offerState: 'sent',
    seller: { id: 'u-781', name: 'Misty Waterflower', email: 'misty@example.com' },
    items: [
      { id: 'sri-cyc-1', card: cardById('c-charizard'), productType: 'raw', rawCondition: 'NM', finish: 'holofoil', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 90000, offerDecision: 'buy', offeredPriceCents: 90000, itemStatus: 'verificacion' },
      { id: 'sri-cyc-2', card: cardById('c-pikachu'), productType: 'raw', rawCondition: 'NM', finish: 'normal', rarity: 'Common', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 12000, offerDecision: 'buy', offeredPriceCents: 12000, itemStatus: 'verificacion' },
      { id: 'sri-cyc-3', card: cardById('c-eevee'), productType: 'raw', rawCondition: 'NM', finish: 'reverse_holo', rarity: 'Reverse Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 3000, offerDecision: 'skip', offeredPriceCents: null, itemStatus: 'verificacion' },
    ],
  },
  /**
   * ⭐ **EL CONTRA-CASO OBLIGATORIO** (§M5-V.8, assert 2-bis), y sin él V-b se implementa mal a la
   * primera: **cherry-pick con las dos líneas `buy` YA APROBADAS y la `skip` todavía en
   * `verificacion`** ⇒ **se paga**. *La línea que no compramos no necesita veredicto.*
   * Si alguien quitara el término `offerDecision='buy'` del predicado, esta fila dejaría de ser
   * pagable — y con ella **el camino normal del ciclo**.
   */
  {
    id: 'sr-3006',
    userId: 'u-782',
    status: 'verificacion',
    quotedTotalCents: 60000,
    createdAt: '2026-08-27T14:00:00Z',
    receivedAt: '2026-09-02T15:00:00Z',
    verifiedAt: '2026-09-02T16:00:00Z',
    approvedTotalCents: 47000,
    offerSentAt: '2026-08-28T10:00:00Z',
    offerState: 'sent',
    offerGrossCents: 47000,
    offerShippingFeeCents: 18000,
    offerNetCents: 29000,
    shipmentCarrier: 'Estafeta',
    shipmentTrackingNumber: '8012 3456 7891',
    inboundShipment: { id: 'shp-in-mock', folio: 'ENV-000321', status: 'guia', labelSource: 'skydropx', labelProcessing: false, carrier: 'Estafeta', trackingNumber: '8012 3456 7891', trackingUrl: 'https://www.estafeta.com/rastreo/8012345678', costCents: 18000, costIvaCents: 2483, insuranceCostCents: 0, providerCanceledAt: null, cancelConfirmed: false },
    seller: { id: 'u-782', name: 'Brock Harrison', email: 'brock@example.com', phone: '5512345678' },
    items: [
      { id: 'sri-cp-1', card: cardById('c-blastoise'), productType: 'raw', rawCondition: 'NM', finish: 'holofoil', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 40000, offerDecision: 'buy', offeredPriceCents: 40000, approvedPriceCents: 40000, itemStatus: 'aprobada' },
      { id: 'sri-cp-2', card: cardById('c-machamp'), productType: 'raw', rawCondition: 'NM', finish: 'normal', rarity: 'Uncommon', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 7000, offerDecision: 'buy', offeredPriceCents: 7000, approvedPriceCents: 7000, itemStatus: 'aprobada' },
      { id: 'sri-cp-3', card: cardById('c-eevee'), productType: 'raw', rawCondition: 'NM', finish: 'reverse_holo', rarity: 'Reverse Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 13000, offerDecision: 'skip', offeredPriceCents: null, itemStatus: 'verificacion' },
    ],
  },
  /**
   * v1.68 (§M5-S) — **una solicitud `en_transito`: el ÚNICO estado donde M5 ofrece «Marcar
   * recibida».** Sin esta fila el servidor falso no tenía ninguna solicitud en el paso 4 del ciclo
   * (`aceptada → confirm-shipment → en_transito`), así que el botón correcto era indemostrable en
   * mock/E2E y el que existía colgaba de `cotizada` — el paso equivocado (P-58). Sin `receivedAt`
   * ni `verifiedAt`: el paquete viaja, nadie lo ha tocado.
   */
  {
    id: 'sr-3007',
    userId: 'u-783',
    status: 'en_transito',
    quotedTotalCents: 90000,
    createdAt: '2026-09-03T14:00:00Z',
    receivedAt: null,
    verifiedAt: null,
    approvedTotalCents: null,
    offerSentAt: '2026-09-04T10:00:00Z',
    offerState: 'sent',
    offerGrossCents: 90000,
    offerShippingFeeCents: 18000,
    offerNetCents: 72000,
    offerAcceptDeadlineAt: '2026-09-11T10:00:00Z',
    shipmentConfirmedAt: '2026-09-06T10:00:00Z',
    shipmentCarrier: 'Estafeta',
    shipmentTrackingNumber: '8012 3456 7890',
    seller: { id: 'u-783', name: 'Gary Oak', email: 'gary@example.com' },
    // §BUYLIST-RASTREO: la paquetería ya la entregó (la solicitud sigue `en_transito` hasta que se reciba).
    inboundCarrier: { status: 'delivered', statusAt: '2026-11-24T16:00:00Z', estimatedDeliveryAt: '2026-11-24T18:00:00Z', polledAt: '2026-11-25T10:00:00Z', deliveredAt: '2026-11-24T16:00:00Z', pollError: false },
    shipmentConfirmedBy: 'system:carrier',
    items: [
      { id: 'sri-tr-1', card: cardById('c-charizard'), productType: 'raw', rawCondition: 'NM', finish: 'holofoil', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 90000, offerDecision: 'buy', offeredPriceCents: 90000, itemStatus: 'cotizada' },
    ],
  },
  /** §BUYLIST-RASTREO — `aceptada` con guía NUESTRA (`inboundCarrier` no nulo) y sin escaneo todavía ⇒ «Aún sin movimiento». */
  {
    id: 'sr-3031',
    userId: 'u-783',
    status: 'aceptada',
    quotedTotalCents: 90000,
    createdAt: '2026-11-20T14:00:00Z',
    receivedAt: null,
    verifiedAt: null,
    approvedTotalCents: null,
    offerSentAt: '2026-11-21T10:00:00Z',
    offerState: 'sent',
    offerGrossCents: 90000,
    offerShippingFeeCents: 18000,
    offerNetCents: 72000,
    offerAcceptDeadlineAt: '2026-11-28T10:00:00Z',
    guideSentAt: '2026-11-24T10:00:00Z',
    shipDeadlineAt: '2026-12-03T18:00:00Z',
    shipmentCarrier: 'Estafeta',
    shipmentTrackingNumber: '8012 3456 0002',
    inboundCarrier: { status: null, pollError: false, stalledDays: null },
    seller: { id: 'u-783', name: 'Gary Oak', email: 'gary@example.com' },
    items: [
      { id: 'sri-id-1', card: cardById('c-charizard'), productType: 'raw', rawCondition: 'NM', finish: 'holofoil', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 90000, offerDecision: 'buy', offeredPriceCents: 90000, itemStatus: 'cotizada' },
    ],
  },
  /** §BUYLIST-RASTREO — `aceptada` con el plazo del vendedor vencido y SIN confirmación (aviso + «Confirmar envío» arriba). */
  {
    id: 'sr-3030',
    userId: 'u-783',
    status: 'aceptada',
    quotedTotalCents: 90000,
    createdAt: '2026-11-10T14:00:00Z',
    receivedAt: null,
    verifiedAt: null,
    approvedTotalCents: null,
    offerSentAt: '2026-11-11T10:00:00Z',
    offerState: 'sent',
    offerGrossCents: 90000,
    offerShippingFeeCents: 18000,
    offerNetCents: 72000,
    offerAcceptDeadlineAt: '2026-11-18T10:00:00Z',
    guideSentAt: '2026-11-15T10:00:00Z',
    shipDeadlineAt: '2026-11-24T18:00:00Z',
    shipmentCarrier: 'Estafeta',
    shipmentTrackingNumber: '8012 3456 0001',
    seller: { id: 'u-783', name: 'Gary Oak', email: 'gary@example.com' },
    items: [
      { id: 'sri-ov-1', card: cardById('c-charizard'), productType: 'raw', rawCondition: 'NM', finish: 'holofoil', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 90000, offerDecision: 'buy', offeredPriceCents: 90000, itemStatus: 'cotizada' },
    ],
  },
  /**
   * §BUYLIST-FLUJO F2 — revisión física con las cuatro acciones por carta (diseño A): Charizard ya aprobada al pactado,
   * Blastoise y Pikachu por decidir, Mewtwo con una BAJA pendiente (propuesta 6 d antes ⇒ «vence en 1 día»).
   * Cifras en centavos; el neto de la baja pendiente (`netIfAcceptedCents`) lo deriva `mockProjectedNetCents`, no la pantalla.
   */
  {
    id: 'sr-3020',
    userId: 'u-790',
    status: 'verificacion',
    quotedTotalCents: 2_653_000,
    createdAt: '2026-11-10T14:00:00Z',
    receivedAt: '2026-11-18T15:00:00Z',
    verifiedAt: '2026-11-18T16:00:00Z',
    approvedTotalCents: 1_850_000,
    offerSentAt: '2026-11-11T10:00:00Z',
    offerState: 'sent',
    offerGrossCents: 2_653_000,
    offerShippingFeeCents: 18_000,
    offerNetCents: 2_635_000,
    seller: { id: 'u-790', name: 'Mariana Torres Ruiz', email: 'mariana@example.com' },
    items: [
      { id: 'sri-f2-1', card: cardById('c-charizard'), productType: 'raw', rawCondition: 'NM', finish: 'normal', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r80_300', quotedPriceCents: 1_850_000, offerDecision: 'buy', offeredPriceCents: 1_850_000, approvedPriceCents: 1_850_000, itemStatus: 'aprobada' },
      { id: 'sri-f2-2', card: cardById('c-blastoise'), productType: 'raw', rawCondition: 'NM', finish: 'normal', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r80_300', quotedPriceCents: 620_000, offerDecision: 'buy', offeredPriceCents: 620_000, itemStatus: 'verificacion' },
      {
        id: 'sri-f2-3', card: { ...cardById('c-zapdos'), id: 'c-mewtwo', name: 'Mewtwo', number: '10', imageSmallUrl: 'https://images.pokemontcg.io/base1/10.png', imageLargeUrl: 'https://images.pokemontcg.io/base1/10_hires.png' },
        productType: 'raw', rawCondition: 'NM', finish: 'normal', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 145_000, offerDecision: 'buy', offeredPriceCents: 145_000, itemStatus: 'ajustada',
        revision: { state: 'pending', proposedCents: 110_000, previousCents: 145_000, reasonCode: 'condition_mismatch', note: null, proposedAt: new Date(Date.now() - 6 * 86_400_000).toISOString(), expiresAt: new Date(Date.now() + 1 * 86_400_000).toISOString(), respondedAt: null },
      },
      { id: 'sri-f2-4', card: cardById('c-pikachu'), productType: 'raw', rawCondition: 'NM', finish: 'normal', rarity: 'Common', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 38_000, offerDecision: 'buy', offeredPriceCents: 38_000, itemStatus: 'verificacion' },
    ],
  },
  /** §BUYLIST-FLUJO F2a — «Convertir todas»: tres líneas aprobadas listas para dar de alta + una ya rechazada por recoger. */
  {
    id: 'sr-3021',
    userId: 'u-791',
    status: 'aprobada',
    quotedTotalCents: 1_000_000,
    createdAt: '2026-11-09T14:00:00Z',
    receivedAt: '2026-11-17T15:00:00Z',
    verifiedAt: '2026-11-18T10:00:00Z',
    approvedTotalCents: 940_000,
    offerSentAt: '2026-11-10T10:00:00Z',
    offerState: 'sent',
    offerGrossCents: 1_000_000,
    offerShippingFeeCents: 18_000,
    offerNetCents: 982_000,
    seller: { id: 'u-791', name: 'Daniel Ortega', email: 'daniel@example.com' },
    items: [
      { id: 'sri-f2-5', card: cardById('c-charizard'), productType: 'raw', rawCondition: 'NM', finish: 'holofoil', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r80_300', quotedPriceCents: 600_000, offerDecision: 'buy', offeredPriceCents: 600_000, approvedPriceCents: 600_000, itemStatus: 'aprobada' },
      { id: 'sri-f2-6', card: cardById('c-blastoise'), productType: 'raw', rawCondition: 'NM', finish: 'normal', rarity: 'Rare Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 250_000, offerDecision: 'buy', offeredPriceCents: 250_000, approvedPriceCents: 250_000, itemStatus: 'aprobada' },
      { id: 'sri-f2-7', card: cardById('c-pikachu'), productType: 'raw', rawCondition: 'NM', finish: 'normal', rarity: 'Common', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 90_000, offerDecision: 'buy', offeredPriceCents: 90_000, approvedPriceCents: 90_000, itemStatus: 'aprobada' },
      {
        id: 'sri-f2-8', card: cardById('c-eevee'), productType: 'raw', rawCondition: 'NM', finish: 'reverse_holo', rarity: 'Reverse Holo', priceBasis: 'market', marketBracket: 'r25_80', quotedPriceCents: 60_000, offerDecision: 'buy', offeredPriceCents: 60_000, itemStatus: 'rechazada',
        rejectionCode: 'condition_mismatch', rejectionReason: 'Llegó en otra condición', rejectedAt: '2026-11-18T10:00:00Z', returnDeadlineAt: '2026-11-25T10:00:00Z', abandonDeadlineAt: '2026-12-18T10:00:00Z',
        pickup: { method: 'in_person', chosenAt: '2026-11-19T10:00:00Z', doneAt: null, returnDeadlineAt: '2026-11-25T10:00:00Z', abandonDeadlineAt: '2026-12-18T10:00:00Z' },
      },
    ],
  },
];

/** §BOVEDA-COBRADA-SIN-PIEZAS: pedido de ejemplo del mock con cartas sin asignar. */
export const MOCK_UNASSIGNED_ORDER_ID = 'ord-9005';

export const mockAdminOrders: AdminOrderDTO[] = [
  { id: 'ord-9001', userId: 'u-777', status: 'settled', totalCents: 168520, createdAt: '2026-08-10T18:20:00Z', settledAt: '2026-08-10T18:22:00Z', cfdiStatus: 'registrado' },
  { id: 'ord-9002', userId: 'u-778', status: 'pending', totalCents: 58300, createdAt: '2026-08-13T09:05:00Z' },
  { id: 'ord-9003', userId: 'u-779', status: 'chargeback', totalCents: 231000, createdAt: '2026-08-09T12:00:00Z' },
  // §M4-SHIP.18: compra a BÓVEDA ya reembolsada entera (por webhook) con una carta en caja y otra
  // devuelta pendiente de confirmación física — alimenta `vaultPieces`, «Reclamar» y `chargeback-inventory`.
  { id: 'ord-9004', userId: 'u-778', status: 'refunded', totalCents: 47400, createdAt: '2026-09-20T12:00:00Z', settledAt: '2026-09-20T12:02:00Z', cfdiStatus: 'registrado' },
  // §M4-SHIP.18.12 (E2E `precios-s5.spec.ts`): directos de INVITADO — `ord-5006` enviado y liquidado (reembolso total
  // CON motivo), `ord-5008` con guía sin salir (SIN motivo) y `ord-5007` reembolsado desde Stripe tras el envío sin
  // motivo («Reembolso por revisar»). Estado vivo en `lib/mock/m4-ship`.
  // §BOVEDA-COBRADA-SIN-PIEZAS: compra a BÓVEDA pagada con 2 de 3 cartas sin asignar (una repuesta, una requiere atención).
  { id: MOCK_UNASSIGNED_ORDER_ID, orderNumber: 'TCG-9005', userId: 'u-777', status: 'settled', totalCents: 84600, createdAt: '2026-11-24T23:53:00Z', settledAt: '2026-11-24T23:54:00Z', cfdiStatus: 'registrado', fulfillmentMode: 'vault', customer: { userId: 'u-777', fullName: 'Ana Torres', email: 'ana@example.com' }, unassignedItemCount: 1 },
  { id: 'ord-5006', status: 'settled', totalCents: 83886, createdAt: '2026-09-25T10:00:00Z', settledAt: '2026-09-25T10:02:00Z', isGuestOrder: true, guestEmail: 'invitado2@example.com', fulfillmentMode: 'direct_ship' },
  { id: 'ord-5008', status: 'settled', totalCents: 83886, createdAt: '2026-09-26T10:00:00Z', settledAt: '2026-09-26T10:02:00Z', isGuestOrder: true, guestEmail: 'invitado4@example.com', fulfillmentMode: 'direct_ship' },
  { id: 'ord-5007', status: 'refunded', totalCents: 83886, createdAt: '2026-09-24T10:00:00Z', settledAt: '2026-09-24T10:02:00Z', isGuestOrder: true, guestEmail: 'invitado3@example.com', fulfillmentMode: 'direct_ship' },
];

// MOCK: `evidenceContact` viene de la API (contrato §7/§M8) y la UI **renderiza el que recibe**;
// esto es solo el fallback offline del modo fixtures. Se compone sobre `common.brand.domain`
// (API_CONTRACT §0 «Datos de contacto…», cláusula 4) en vez de copiar un literal de la
// documentación: el literal anterior (`soporte@tcgvaultmx.com`) era el dominio RETIRADO en el
// rebrand, y llegó aquí precisamente por copiarlo del contrato.
const EVIDENCE_CONTACT = brandEmail('soporte');
/** Correo de soporte que devuelve el backend en el 201 de POST /disputes (contrato §7). */
export const DISPUTE_EVIDENCE_CONTACT = EVIDENCE_CONTACT;

// WS-F F6: disputas del CLIENTE (GET /disputes). Mutable: createDispute (rama mock) le hace unshift.
export const mockClientDisputes: ClientDisputeDTO[] = [
  {
    id: 'dsp-5001',
    inventoryItemId: 'inv-1002',
    type: 'condition_raw',
    status: 'en_revision',
    description: 'Corner wear on the card edge, reported after delivery.',
    deadlineAt: '2026-08-19T16:00:00Z',
    createdAt: '2026-08-12T16:00:00Z',
  },
];

export const mockDisputes: DisputeDTO[] = [
  {
    id: 'dsp-5001',
    status: 'en_revision',
    type: 'condition_raw',
    description: 'Corner wear on the card edge, reported after delivery.',
    createdAt: '2026-08-12T16:00:00Z',
    deadlineAt: '2026-08-19T16:00:00Z',
    // v1.2: la evidencia se envía por correo a soporte (sin comparador de fotos).
    evidenceContact: EVIDENCE_CONTACT,
    item: {
      inventoryItemId: 'inv-1002',
      folio: 'INV-000102',
      card: cardById('c-blastoise'),
      productType: 'raw',
    },
  },
  {
    id: 'dsp-5002',
    status: 'abierta',
    type: 'condition_sealed',
    description: 'Sealed box arrived crushed on one side.',
    createdAt: '2026-08-13T10:00:00Z',
    deadlineAt: '2026-08-20T10:00:00Z',
    evidenceContact: EVIDENCE_CONTACT,
    item: {
      inventoryItemId: 'inv-1008',
      folio: 'INV-000108',
      card: cardById('c-sealed-sv08-box'),
      productType: 'sealed',
    },
  },
];

// ---- M2: Catálogo y precios ----

/**
 * El fallback duro del servidor (`§M2-F.3`, FX-7): sin fila `FxRate` y sin tasa manual aplicable,
 * el sistema cotiza con este número **que nadie tecleó**.
 *
 * ⚠️ **v1.63.4 — deja de ser un secreto del simulador: el contrato lo PUBLICA** (`fallbackRate`,
 * regla 6 de §M2-F.3). Sigue siendo **una constante de SERVIDOR** y por eso vive en un solo sitio:
 * el simulador lo emite **en el DTO** y **en el `details` del `422`** desde aquí, que es lo que
 * hace verificable el invariante (ii) *«`details.fallbackRate === FxStateDTO.fallbackRate`,
 * siempre»*. ⛔ Ninguna pantalla lo hornea: lo lee del DTO.
 */
export const MOCK_FX_HARD_FALLBACK_RATE = 18;

/** La fecha «de hoy» del simulador (fija: un fixture que se mueve solo no es un fixture). */
const MOCK_TODAY = '2026-09-09';

/**
 * El «mundo» del tipo de cambio que simula el mock: los DOS números guardados + el MODO, que es
 * exactamente lo que el servidor tiene en la mano antes de resolver (§M2-F.1).
 *
 * ⚠️ `automaticStatus` se declara, NO se calcula: el umbral (`FX_AUTO_STALE_AFTER_DAYS`) es una
 * constante de SERVIDOR y DESIGN_SYSTEM §30.6 prohíbe expresamente derivarla en el cliente. Un
 * mock que la replicara sería la primera copia de esa regla en el navegador.
 */
export interface MockFxWorld {
  mode: FxRateMode;
  modeResolvedFrom: FxModeResolvedFrom;
  bufferPct: number;
  /** El número manual GUARDADO, rija o no. `null` = nunca se guardó ninguno. */
  manualRate: number | null;
  /** La última fila `FxRate` de origen `banxico`. `null` = nunca llegó ninguna. */
  automaticRate: number | null;
  automaticEffectiveDate: string | null;
  automaticAgeDays: number | null;
  automaticStatus: FxAutomaticStatus;
}

/**
 * Resuelve el `FxStateDTO` observable a partir del mundo, con la regla del contrato y **sólo**
 * con ella (§M2-F.1): **el MODO decide, no el valor**.
 *
 *  - `manual` + hay número  ⇒ rige el manual (`source: "manual"`)
 *  - `auto`   + hay Banxico ⇒ rige el de Banxico (`source: "banxico"`)
 *  - ⚠️ **`manual` SIN número** (estado ILEGAL por I-FX4, alcanzable sólo por SQL/migración) ⇒
 *    rige **la última fila de Banxico**; y sólo si tampoco la hay, el respaldo duro. *Entre «un
 *    número real que Banxico publicó» y «un literal del código que nadie tecleó», rige el
 *    primero* — 4ª fila de §M2-F.1 (v1.63.3), candado `FX-23`, ya implementada en el servidor.
 *    La lectura **elige mejor, no repara**: el `mode` sigue diciendo `manual`.
 *  - en cualquier otro caso ⇒ rige el fallback duro de 18 (`source: "fallback"`, FX-7)
 *
 * ⛔ Un mock que nunca puede devolver `"fallback"` no puede probar la rama que el servidor YA
 * emite — es la misma familia del hallazgo del buscador de bounties (simulador más permisivo que
 * el servidor), y es la razón por la que B-1 llegó vivo a una pantalla de dinero.
 */
export function buildMockFxState(world: MockFxWorld): FxDTO {
  const manualRules = world.mode === 'manual' && world.manualRate != null;
  const hasBanxico = world.automaticStatus !== 'missing' && world.automaticRate != null;
  // 4ª fila de §M2-F.1: en `manual` sin número, la lectura se defiende con la fila de Banxico.
  const automaticRules = !manualRules && hasBanxico && (world.mode === 'auto' || world.manualRate == null);
  const ruling: Pick<FxDTO, 'rate' | 'source' | 'effectiveDate'> = manualRules
    ? { rate: world.manualRate as number, source: 'manual', effectiveDate: MOCK_TODAY }
    : automaticRules
      ? {
          rate: world.automaticRate as number,
          source: 'banxico',
          effectiveDate: world.automaticEffectiveDate ?? MOCK_TODAY,
        }
      : { rate: MOCK_FX_HARD_FALLBACK_RATE, source: 'fallback', effectiveDate: MOCK_TODAY };
  return {
    ...ruling,
    bufferPct: world.bufferPct,
    // ⭐ v1.63.4 (regla 6): el respaldo VIAJA SIEMPRE y con el MISMO valor, esté el sistema en el
    // estado que esté. ⛔ No se emite «sólo con `status: "missing"`»: un campo que aparece y
    // desaparece obliga a ramificar por presencia **y parece estado, que no lo es**. Escrito así,
    // el invariante (i) —`source === 'fallback'` ⟹ `rate === fallbackRate`— se cumple por
    // construcción, porque la rama del respaldo usa ESTA misma constante.
    fallbackRate: MOCK_FX_HARD_FALLBACK_RATE,
    mode: world.mode,
    modeResolvedFrom: world.modeResolvedFrom,
    // ⭐ Las DOS tasas viajan SIEMPRE, rija la que rija (§M2-F.3 regla 1).
    //
    // ⚠️ v1.63.3: los dos `applied` se derivan de **`source`**, no del `mode` — la regla mecánica
    // del contrato es *«exactamente una de las dos `applied` es `true` ⟺ `source` la nombra; con
    // `source: "fallback"` las DOS son `false`»*. Escrito así (y no con las dos condiciones de
    // arriba, que hoy dan lo mismo) el simulador **no puede** emitir la combinación que el
    // contrato declara imposible, ni siquiera si mañana cambia la regla de precedencia.
    manual: { rate: world.manualRate, applied: ruling.source === 'manual' },
    automatic: {
      rate: world.automaticRate,
      effectiveDate: world.automaticEffectiveDate,
      ageDays: world.automaticAgeDays,
      status: world.automaticStatus,
      applied: ruling.source === 'banxico',
    },
  };
}

/**
 * ⭐ Estado por defecto: **el de PRODUCCIÓN, tal cual lo describe `DESIGN_SYSTEM §30`** — el dueño
 * con **19.0000 fijado a mano**, **ninguna** fila de Banxico (a este entorno nunca llegó una:
 * falta `BANXICO_SIE_TOKEN`, `D-OPS-1` / P-63) y el modo **deducido del valor** porque nadie ha
 * tocado nunca el interruptor (`modeResolvedFrom: "legacy"`, §M2-F.1).
 *
 * ⚠️ **Cambió en este pase, y no es cosmético.** El defecto anterior (`auto` + Banxico `stale` de
 * 18.42 + sin tasa manual) describía un entorno que **no existe**: si el token nunca se configuró,
 * **no hay ninguna fila `FxRate`** que pudiera estar vieja. Con el mundo real de arriba, el
 * simulador alcanza —**por actos legales de la propia pantalla, sin puerta trasera**— los tres
 * estados que esta tarjeta existe para cubrir: `MODO HEREDADO`, el **acuse** de §30.8 (pasar a
 * automática sin tasa de Banxico) y, tras confirmarlo, `SIN RESPALDO REAL`. *Un simulador cuyo
 * defecto es el estado feliz no puede poner en rojo el candado del estado grave.*
 */
export let mockFxWorld: MockFxWorld = {
  mode: 'manual',
  modeResolvedFrom: 'legacy',
  bufferPct: 3,
  manualRate: 19,
  automaticRate: null,
  automaticEffectiveDate: null,
  automaticAgeDays: null,
  automaticStatus: 'missing',
};

/** Tipo de cambio USD→MXN con colchón (contrato `GET /admin/fx`, `FxStateDTO` §M2-F.3). */
export let mockFx: FxDTO = buildMockFxState(mockFxWorld);

export function setMockFxWorld(next: MockFxWorld) {
  mockFxWorld = next;
  mockFx = buildMockFxState(next);
}

export function setMockFx(next: FxDTO) {
  mockFx = next;
}

/**
 * Lo que el mock va a contestar en el PRÓXIMO `POST /admin/fx/refresh`. Se puede pinchar a los
 * **tres** desenlaces (`updated` · `unchanged` · `failed`) y a los cuatro motivos de fallo: un
 * simulador que **siempre triunfa** no puede poner en rojo el candado de B-2.
 *
 * Por defecto `no_token`+`failed` — el caso REAL de producción hoy (`D-OPS-1` / P-63): el mock
 * miente menos si su defecto es el estado del sistema, no el estado feliz.
 */
export let mockFxRefreshPlan: { outcome: FxRefreshOutcome; reason: FxRefreshReason | null; fetchedRate: number | null } =
  { outcome: 'failed', reason: 'no_token', fetchedRate: null };

export function setMockFxRefreshPlan(next: {
  outcome: FxRefreshOutcome;
  reason?: FxRefreshReason | null;
  fetchedRate?: number | null;
}) {
  mockFxRefreshPlan = {
    outcome: next.outcome,
    reason: next.reason ?? null,
    fetchedRate: next.fetchedRate ?? null,
  };
}

/** El bloque `refresh` (§M2-F.5) del próximo refresco, ya materializado. */
export function mockFxRefreshBlock(): FxRefreshBlock {
  const plan = mockFxRefreshPlan;
  return {
    outcome: plan.outcome,
    // `reason` SÓLO viaja con `failed` (§M2-F.5); `fetchedRate` es `null` si falló.
    reason: plan.outcome === 'failed' ? (plan.reason ?? null) : null,
    fetchedRate: plan.outcome === 'failed' ? null : (plan.fetchedRate ?? mockFxWorld.automaticRate),
    at: `${MOCK_TODAY}T17:04:11Z`,
  };
}

/**
 * `PUT /admin/fx/mode` — **el interruptor** (§M2-F.2). El simulador aplica las MISMAS
 * precondiciones que el servidor, porque son las que la pantalla tiene que saber respetar:
 *
 *  - **I-FX4** — pedir `manual` sin número guardado ⇒ `422 FX_MANUAL_RATE_MISSING`, **y el modo
 *    no cambia**. (La tarjeta evita el viaje deshabilitando ese segmento, §30.4 caso 4; el `422`
 *    existe igual para la carrera real.)
 *  - **El acuse** — pasar a `auto` con `automatic.status === "missing"` **sin**
 *    `acknowledgeNoAutomaticRate: true` ⇒ `422 FX_NO_AUTOMATIC_RATE` con
 *    `details: { currentRate, fallbackRate }`, **y el modo no cambia**. ⛔ **No se pide con
 *    `stale`**: ahí hay un número real que el humano puede ver y juzgar.
 *  - **I-FX3** — ⛔ **nunca escribe `fx_manual_override_rate`**: ni para «limpiarlo», ni para
 *    «archivarlo». El número del dueño sobrevive al cambio de modo, que es la feature entera.
 *  - **Materializa el modo**: `modeResolvedFrom` pasa a `"setting"` en cuanto alguien mueve el
 *    interruptor, así que `MODO HEREDADO` desaparece solo (§30.5).
 */
export function applyMockFxMode(input: { mode: FxRateMode; acknowledgeNoAutomaticRate?: true }): FxDTO {
  const world = mockFxWorld;
  if (input.mode === 'manual' && world.manualRate == null) {
    throw new ApiFixtureError(422, 'FX_MANUAL_RATE_MISSING', 'No saved manual rate to switch to', {
      savedManualRate: null,
    });
  }
  if (input.mode === 'auto' && world.automaticStatus === 'missing' && input.acknowledgeNoAutomaticRate !== true) {
    throw new ApiFixtureError(422, 'FX_NO_AUTOMATIC_RATE', 'No Banxico rate; acknowledgement required', {
      currentRate: mockFx.rate,
      fallbackRate: MOCK_FX_HARD_FALLBACK_RATE,
    });
  }
  // ⛔ Sólo el MODO. El valor no se toca (I-FX3), ni siquiera cuando deja de regir.
  setMockFxWorld({ ...world, mode: input.mode, modeResolvedFrom: 'setting' });
  return mockFx;
}

/** Cola de precio pendiente (contrato GET /admin/pricing/pending). v1.8: POR ACABADO. */
export let mockPendingPrices: PendingPriceEntryDTO[] = [
  {
    id: 'ppe-1',
    cardId: 'c-zapdos',
    productType: 'raw',
    gradeKey: 'raw:NM',
    // El pendiente es del acabado holofoil (inv-1010): el override debe reenviar ESTE finish.
    finish: 'holofoil',
    context: 'inventory',
    status: 'open',
    // v2.0: sin dato de mercado ⇒ precio pendiente (el piso NO rellena el hueco). Lo arregla el
    // siguiente barrido, solo: no requiere que nadie lo mire.
    reason: 'no_market',
    createdAt: '2026-08-13T06:00:00Z',
    cardName: 'Zapdos',
    card: { id: 'c-zapdos', name: 'Zapdos', number: '16', setName: 'Base Set' },
  },
  {
    // v2.0 (§4.36.5): guardarraíl — rareza PREMIUM que aterrizó en el piso. Hay dato y PARECE
    // equivocado: no se publica y REQUIERE que el dueño revise su mercado o fije precio a mano.
    id: 'ppe-guardrail',
    cardId: 'c-latias-sir',
    productType: 'raw',
    gradeKey: 'raw:NM',
    finish: 'holofoil',
    context: 'inventory',
    status: 'open',
    reason: 'premium_at_floor',
    createdAt: '2026-08-24T07:30:00Z',
    cardName: 'Latias ex',
    card: { id: 'c-latias-sir', name: 'Latias ex', number: '76', setName: 'Surging Sparks' },
  },
  {
    id: 'ppe-2',
    cardId: 'c-machamp',
    productType: 'raw',
    gradeKey: 'raw:NM',
    finish: 'normal',
    context: 'buylist',
    status: 'open',
    reason: 'no_market',
    createdAt: '2026-08-13T09:15:00Z',
    cardName: 'Machamp',
    card: { id: 'c-machamp', name: 'Machamp', number: '8', setName: 'Base Set' },
  },
  // v1.42 (BLOQ-2b): dos presentaciones selladas del MISMO set (ETB vs blíster) — entradas SEPARADAS
  // por `sealedProductId` (antes colapsaban bajo el gradeKey legacy 'sealed'). El operador ve el nombre
  // del sellado, no la carta ancla; resolver el override de una NO cierra la otra.
  {
    id: 'ppe-3',
    cardId: 'c-sealed-sv08-box',
    productType: 'sealed',
    gradeKey: 'sealed:tcg:590413',
    finish: 'normal',
    context: 'inventory',
    status: 'open',
    createdAt: '2026-08-20T10:00:00Z',
    sealedProductId: 'sp-sv08-bundle',
    sealedProductName: 'Surging Sparks Booster Bundle',
    sealedSubtype: 'bundle',
    card: { id: 'c-sealed-sv08-box', name: 'Surging Sparks', number: '', setName: 'Surging Sparks' },
  },
  {
    id: 'ppe-4',
    cardId: 'c-sealed-sv08-box',
    productType: 'sealed',
    gradeKey: 'sealed:tcg:590420',
    finish: 'normal',
    context: 'inventory',
    status: 'open',
    createdAt: '2026-08-20T10:05:00Z',
    sealedProductId: 'sp-sv08-mega-blister',
    sealedProductName: 'Mega Evolution Blister',
    sealedSubtype: 'blister',
    card: { id: 'c-sealed-sv08-box', name: 'Surging Sparks', number: '', setName: 'Surging Sparks' },
  },
  // §M2-SK: sellado SIN MAPEAR (`gradeKey === 'sealed'`, la constante legada = clave de COLA, nunca de
  // precio). Es la pieza inv-1009 (sv06 ETB, sin `tcgplayerProductId`). M2 le ofrece DOS salidas —«Ligar
  // a su presentación» y «Fijar el precio de esta pieza»— y NUNCA el «Fijar precio» de mercado, que el
  // servidor (y el mock de `overridePrice`) rechaza con 422 SEALED_MARKET_KEY_REQUIRED (SK-3).
  {
    id: 'ppe-sealed-unmapped',
    cardId: 'c-sealed-sv06-etb',
    productType: 'sealed',
    gradeKey: 'sealed',
    finish: 'normal',
    context: 'inventory',
    status: 'open',
    reason: 'no_market',
    createdAt: '2026-09-20T09:00:00Z',
    sealedProductId: null,
    sealedProductName: 'Twilight Masquerade ETB',
    sealedSubtype: 'etb',
    card: { id: 'c-sealed-sv06-etb', name: 'Twilight Masquerade ETB', number: '', setName: 'Twilight Masquerade' },
  },
];
export function resolveMockPending(id: string) {
  mockPendingPrices = mockPendingPrices.filter((p) => p.id !== id);
}

/**
 * Cola de precio pendiente con sus `counts` (contrato §M2, v2.1). El mock respeta la regla
 * NORMATIVA que hace útil el encabezado: **los conteos IGNORAN `reason` (y la paginación) pero
 * RESPETAN `context`** — `reason` filtra dentro de la cola que se está triando, `context` elige qué
 * cola es. Si respetaran `reason`, al filtrar «Premium en el piso» el encabezado diría
 * `0 SIN MERCADO · 3 PREMIUM EN EL PISO`: el número mentiría justo cuando el dueño filtra para triar.
 *
 * `unknown` = filas con `reason` ausente/null (anteriores a M-41): sostiene el invariante
 * `no_market + premium_at_floor + unknown === nº de entradas open de esa cola`.
 */
export function getMockPendingQueue(
  context?: PendingPriceContext,
  reason?: PendingPriceReason,
): PendingPriceQueueResponse {
  const inQueue = mockPendingPrices.filter(
    (p) => p.status === 'open' && (!context || p.context === context),
  );
  const counts = { no_market: 0, premium_at_floor: 0, unknown: 0 };
  for (const p of inQueue) counts[p.reason ?? 'unknown'] += 1;
  return { data: inQueue.filter((p) => !reason || p.reason === reason), counts };
}

// ==== §PRE (M-75): COLA DE REVISIÓN DEL CANDADO ANTI-INFLADO ====
// Casos ilustrativos para el modo mocks (Playwright corre con mocks). El candado detiene un salto
// grande sin consenso; cada caso trae lo que el dueño necesita para decidir (criterio 876).
export const mockPriceReviewCases: PriceReviewCaseDTO[] = [
  {
    id: 'prc-1',
    card: { id: 'c-gengar', name: 'Gengar VMAX', setName: 'Fusion Strike', number: '271' },
    finish: 'holofoil',
    productType: 'raw',
    gradeKey: 'raw:NM',
    cardProductId: 'cp-gengar-nm',
    axis: 'sell',
    // Salto ×55: una sola fuente disparó, sin consenso (el caso PSA Gengar de §PRE.I).
    proposedMxnCents: 5_500_00,
    baselineMxnCents: 100_00,
    jumpFactorMilli: 55_000,
    sourceCount: 1,
    familyCount: 1,
    consensus: false,
    quotes: [
      { source: 'cardmarket', family: 'cardmarket', priceMxnCents: 5_500_00, capturedDate: '2026-10-11', stale: false },
      // Una cotización vieja que NO votó (más allá de la ventana de frescura).
      { source: 'tcgdex', family: 'tcgplayer', priceMxnCents: 98_00, capturedDate: '2026-09-20', stale: true },
    ],
    status: 'open',
    createdAt: '2026-10-11T07:30:00Z',
  },
  {
    id: 'prc-2',
    card: { id: 'c-charizard', name: 'Charizard ex', setName: 'Obsidian Flames', number: '125' },
    finish: 'normal',
    productType: 'raw',
    gradeKey: 'raw:NM',
    cardProductId: 'cp-charizard-nm',
    axis: 'buy',
    // Sin base previa: el candado no puede medir el salto, así que abre caso igualmente.
    proposedMxnCents: 1_200_00,
    baselineMxnCents: null,
    jumpFactorMilli: 0,
    sourceCount: 2,
    familyCount: 2,
    consensus: false,
    quotes: [
      { source: 'tcgdex', family: 'tcgplayer', priceMxnCents: 1_200_00, capturedDate: '2026-10-11', stale: false },
      { source: 'cardmarket', family: 'cardmarket', priceMxnCents: 640_00, capturedDate: '2026-10-11', stale: false },
    ],
    status: 'open',
    createdAt: '2026-10-11T06:10:00Z',
  },
  {
    id: 'prc-3',
    card: { id: 'c-etb-sv', name: 'Elite Trainer Box · Surging Sparks', setName: 'Surging Sparks', number: '—' },
    finish: 'normal',
    productType: 'sealed',
    gradeKey: 'sealed:tcg:etb-surging',
    sealedProductId: 'sp-etb-surging',
    axis: 'sell',
    proposedMxnCents: 4_200_00,
    baselineMxnCents: 1_350_00,
    jumpFactorMilli: 3_111,
    sourceCount: 1,
    familyCount: 1,
    consensus: false,
    quotes: [
      { source: 'tcgcsv_singles', family: 'tcgplayer', priceMxnCents: 4_200_00, capturedDate: '2026-10-10', stale: false },
    ],
    // Ya resuelto: el dueño lo conservó. Sirve para la vista de los otros estados.
    status: 'kept',
    resolvedAction: 'keep',
    resolvedBy: 'u-admin',
    resolvedAt: '2026-10-11T08:00:00Z',
    createdAt: '2026-10-10T22:00:00Z',
  },
];

// Relleno de casos `open` para que la cola supere UNA página (pageSize 50) y el smoke de navegador
// pueda PAGINAR de verdad en modo mocks (criterio 889). Con los 2 curados `open` de arriba, 49 rellenos
// ⇒ 51 abiertos: página 1 = 50 (incl. prc-1 ×55 y prc-2 sin base), página 2 = `prc-f-49`. Uno de ellos
// (`prc-f-zero`) llega con propuesto $0 para ejercer la defensa de la condición E. ⛔ No tocar los curados.
const PRICE_REVIEW_FILLER: PriceReviewCaseDTO[] = Array.from({ length: 49 }, (_, i) => {
  const n = i + 1;
  const zero = n === 25; // uno a mitad de la primera página con propuesto $0 (condición E)
  return {
    id: n === 49 ? 'prc-f-49' : zero ? 'prc-f-zero' : `prc-f-${n}`,
    card: { id: `c-f-${n}`, name: `Pikachu ${n}`, setName: 'Base Set', number: String(n) },
    finish: 'normal',
    productType: 'raw',
    gradeKey: 'raw:NM',
    cardProductId: `cp-f-${n}`,
    axis: 'sell',
    proposedMxnCents: zero ? 0 : 300_00 + n * 100,
    baselineMxnCents: 100_00,
    jumpFactorMilli: zero ? 0 : 6_000,
    sourceCount: 1,
    familyCount: 1,
    consensus: false,
    quotes: [
      { source: 'tcgdex', family: 'tcgplayer', priceMxnCents: zero ? 0 : 300_00 + n * 100, capturedDate: '2026-10-11', stale: zero },
    ],
    status: 'open',
    createdAt: '2026-10-11T05:00:00Z',
  };
});
mockPriceReviewCases.push(...PRICE_REVIEW_FILLER);

export function getMockPriceReviewQueue(
  status?: PriceReviewStatus,
  axis?: PriceAxis,
  page?: number,
  pageSize?: number,
): PriceReviewQueueResponse {
  // CLASE E (contrato §PRE.E): `status` ausente ⇒ SOLO `open` (no «todos»).
  const effectiveStatus: PriceReviewStatus = status ?? 'open';
  const filtered = mockPriceReviewCases.filter(
    (c) => c.status === effectiveStatus && (!axis || c.axis === axis),
  );
  // Paginación (errata B): default page 1, pageSize 50, cap 100; fuera de rango ⇒ default (NO 400).
  const size = Number.isInteger(pageSize) && (pageSize as number) >= 1 ? Math.min(pageSize as number, 100) : 50;
  const pg = Number.isInteger(page) && (page as number) >= 1 ? (page as number) : 1;
  const start = (pg - 1) * size;
  const data = filtered.slice(start, start + size);
  const open = mockPriceReviewCases.filter((c) => c.status === 'open').length;
  // `total` = total de filas que cumplen el filtro (NO el tamaño de página); `counts.open` ignora el filtro.
  return { data, total: filtered.length, counts: { open } };
}

/** Resuelve un caso en el mock, con la MISMA guarda de estado que el backend (409 si no está `open`). */
export function resolveMockPriceReviewCase(
  id: string,
  action: 'accept' | 'keep' | 'manual',
): PriceReviewCaseDTO {
  const c = mockPriceReviewCases.find((x) => x.id === id);
  if (!c) throw new ApiFixtureError(404, 'NOT_FOUND', 'Price review case not found');
  if (c.status !== 'open') {
    throw new ApiFixtureError(409, 'CONFLICT', 'El caso ya no está abierto', {
      status: c.status,
      resolvedAt: c.resolvedAt ?? null,
    });
  }
  c.status = action === 'accept' ? 'accepted' : action === 'keep' ? 'kept' : 'manual';
  c.resolvedAction = action;
  c.resolvedBy = 'u-admin';
  c.resolvedAt = new Date().toISOString();
  return { ...c };
}

// ==== M2: LA CURVA DE PRECIO POR VALOR DE MERCADO (v2.0, P-48) ====
// ⛔ RETIRADOS con el editor viejo: `PriceRuleSet` de compra/venta, sus rarezas y los 5 tiers +
// mapa rareza→tier. Ya no hay reglas por rareza/tier/acabado ni modos fixed/pct.
//
// Semilla = los diales iniciales de PROJECT §N.2 verbatim (piso MX$25 · 1.60× hasta $25 → 1.15× en
// $80 · bin MX$1 · 30 % hasta $25 → 40 % en $100 → 50 % en $500 · escalera $5/$10/$25).
let mockPricingCurve: PricingCurveDTO = {
  version: 1,
  sale: {
    floorCents: 2500,
    points: [
      { marketCents: 2500, multiplierBp: 16000 },
      { marketCents: 8000, multiplierBp: 11500 },
    ],
    rounding: [
      { uptoCents: 20000, stepCents: 500 },
      { uptoCents: 50000, stepCents: 1000 },
      { uptoCents: null, stepCents: 2500 },
    ],
  },
  buy: {
    binCents: 100,
    points: [
      { marketCents: 2500, pctBp: 3000 },
      { marketCents: 10000, pctBp: 4000 },
      { marketCents: 50000, pctBp: 5000 },
    ],
  },
};

export function getMockPricingCurve(): PricingCurveDTO {
  return mockPricingCurve;
}

/** El PUT reemplaza el objeto COMPLETO (semántica de reemplazo, no de patch por índice). */
export function setMockPricingCurve(next: PricingCurveDTO): PricingCurveDTO {
  mockPricingCurve = {
    version: 1,
    sale: {
      floorCents: next.sale.floorCents,
      points: [...next.sale.points].sort((a, b) => a.marketCents - b.marketCents),
      rounding: next.sale.rounding,
    },
    buy: {
      binCents: next.buy.binCents,
      points: [...next.buy.points].sort((a, b) => a.marketCents - b.marketCents),
    },
  };
  return mockPricingCurve;
}

/**
 * ⚠️ **MOCK DE DEMO — NO ES LA AUTORIDAD.** Solo se usa en el modo sin backend, para que las
 * pantallas que muestran un precio sugerido no queden vacías.
 *
 * **v2.1.7 — ahora INTERPOLA.** Antes aplicaba el valor del PRIMER punto a todo el dominio (tramo
 * plano único). QA lo midió contra el stack vivo: para un mercado de MX$1,000 el mock pagaba
 * **MX$300** y el backend **MX$500** — **67% de diferencia** con constantes idénticas, o sea
 * puramente de evaluación. Una demo puede ser una demo, pero no puede estar 67% equivocada sobre
 * dinero: alguien se la cree. Con la interpolación el eje de COMPRA queda **estructuralmente
 * completo** (`max(bin, mercado × pct(mercado))` — la compra no se redondea), así que ya no
 * diverge del real por evaluación. El eje de VENTA sigue **sin la escalera de redondeo**.
 *
 * La matemática normativa (ARCHITECTURE §4.36.1) vive en el **backend** y llega a la UI por
 * `POST /admin/pricing/curve/preview`. Duplicarla aquí sería exactamente lo que P-48 existe para
 * cerrar: calibrar contra un cálculo que no es el que cobra.
 *
 * **Por qué esto SÍ y el previsualizador NO** (la distinción, para que nadie la lea como
 * incoherencia — ver `docs/TECH_DEBT.md` F-P48-2): **rellenar una demo no es calibrar**. El
 * previsualizador existe para que el dueño **elija los puntos de la curva** mirando una cifra; si
 * esa cifra saliera de una aproximación local, elegiría contra un número que el backend no produce
 * — P-48 en espejo. Aquí, en cambio, solo se evita que una pantalla de demo quede vacía sin
 * backend; nadie toma una decisión de dinero con este número. **Consecuencia práctica: un E2E en
 * modo mock que afirme MONTOS del cotizador no verifica el precio del producto, verifica este
 * mock.** Los E2E del cotizador afirman FORMATO (`MONEY_RE`), no monto.
 */
export function mockDemoBuyQuote(refCents: number | null): { cents: number | null; basis: PriceBasis } {
  return mockDemoQuote('buy', refCents);
}

/**
 * Interpolación lineal entre puntos, con tramos PLANOS antes del primero y después del último.
 * Es la forma que el contrato documenta para `PricingCurveDTO` — sin ella, el mock aplicaba el
 * valor del PRIMER punto a todo el dominio.
 */
function mockInterpBp(points: { marketCents: number; bp: number }[], m: number): number {
  if (points.length === 0) return 0;
  const pts = [...points].sort((a, b) => a.marketCents - b.marketCents);
  if (m <= pts[0].marketCents) return pts[0].bp;
  const last = pts[pts.length - 1];
  if (m >= last.marketCents) return last.bp;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    if (m >= p0.marketCents && m < p1.marketCents) {
      const span = p1.marketCents - p0.marketCents;
      return p0.bp + Math.round(((p1.bp - p0.bp) * (m - p0.marketCents)) / span);
    }
  }
  return last.bp;
}

function mockDemoQuote(
  axis: 'sale' | 'buy',
  refCents: number | null,
): { cents: number | null; basis: PriceBasis } {
  if (refCents == null || refCents <= 0) return { cents: null, basis: 'pending' };
  if (axis === 'sale') {
    const bp = mockInterpBp(
      mockPricingCurve.sale.points.map((p) => ({ marketCents: p.marketCents, bp: p.multiplierBp })),
      refCents,
    );
    const raw = Math.round((refCents * bp) / 10000);
    const floor = mockPricingCurve.sale.floorCents;
    // ⚠️ El eje de VENTA sigue SIN redondear: la escalera vive en el backend. Por eso el precio de
    // venta del modo demo puede diferir del real hasta un escalón, y sigue sin ser apto para
    // afirmar montos de venta en un E2E.
    return floor > raw ? { cents: floor, basis: 'floor' } : { cents: raw, basis: 'market' };
  }
  const bp = mockInterpBp(
    mockPricingCurve.buy.points.map((p) => ({ marketCents: p.marketCents, bp: p.pctBp })),
    refCents,
  );
  const raw = Math.round((refCents * bp) / 10000);
  const bin = mockPricingCurve.buy.binCents;
  return bin > raw ? { cents: bin, basis: 'floor' } : { cents: raw, basis: 'market' };
}

// Rarezas premium del catálogo canónico (mock): son las que arman el guardarraíl §4.36.5 — una
// premium que aterriza en el piso/bin NO se publica ni se cotiza. Ya no eligen precio.
const MOCK_PREMIUM_RARITIES = new Set([
  'Illustration Rare',
  'Special Illustration Rare',
  'Ultra Rare',
  'Hyper Rare',
  'Mega Hyper Rare',
  'Secret Rare',
  'Rare Secret',
  'Rare Rainbow',
  'Rare ACE',
  'Amazing Rare',
  'Black White Rare',
  'Mega Attack Rare',
]);
export function isMockPremiumRarity(rarity: string): boolean {
  return MOCK_PREMIUM_RARITIES.has(rarity);
}

/**
 * Salud del catálogo de rarezas (GET /admin/pricing/rarities, RE-PROPOSITADO en v2.0): qué rarezas
 * existen, cuáles son premium y cuántas cartas hay de cada una. Sin `rule`, sin `tierId`.
 */
export function getMockRarityHealth(): RarityHealthResponse {
  const counts = new Map<string, number>();
  for (const c of mockCards) {
    if (!c.rarity) continue; // el sellado no lleva rareza
    counts.set(c.rarity, (counts.get(c.rarity) ?? 0) + 1);
  }
  const rarities = [...counts.entries()]
    .map(([canonical, cardCount]) => ({
      canonical,
      raw: canonical,
      premium: isMockPremiumRarity(canonical),
      mapped: true,
      cardCount,
    }))
    .sort((a, b) => b.cardCount - a.cardCount);
  return { rarities };
}

/** Sets remotos de pokemontcg.io con estado local (contrato GET /admin/catalog/remote-sets). */
export const mockRemoteSets: RemoteSetDTO[] = [
  { id: 'sv08', name: 'Surging Sparks', series: 'Scarlet & Violet', releaseDate: '2024/11/08', printedTotal: 191, imported: true, cardCount: 191, localSetId: '5d1e7a90-0b2c-4c3d-9e4f-6a7b8c9d0e1f', groupUsed: { groupId: 23651, name: null, via: 'auto' }, reason: null },
  { id: 'sv06', name: 'Twilight Masquerade', series: 'Scarlet & Violet', releaseDate: '2024/05/24', printedTotal: 167, imported: true, cardCount: 167, localSetId: '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b', groupUsed: { groupId: 24380, name: 'Classic Collection', via: 'auto' }, reason: 'collisions' },
  { id: 'sv05', name: 'Temporal Forces', series: 'Scarlet & Violet', releaseDate: '2024/03/22', printedTotal: 162, imported: false, cardCount: 0 },
  { id: 'sv1', name: 'Scarlet & Violet', series: 'Scarlet & Violet', releaseDate: '2023/03/31', printedTotal: 198, imported: false, cardCount: 0 },
  { id: 'base1', name: 'Base Set', series: 'Base', releaseDate: '1999/01/09', printedTotal: 102, imported: true, cardCount: 102 },
];

// ---- BATCH refresh-variants-all (modelo ASÍNCRONO): estado en memoria del barrido ----
// El POST /admin/catalog/refresh-variants-all (mock) lo arranca; GET /refresh-variants-status lo
// reporta y cada lectura avanza `done` hasta completar, momento en que apaga `running` y adjunta el
// `summary` agregado. Demo money-safe: simula UN set fallido (UPSTREAM_ERROR) y pending>0.
interface MockRefreshVariantsBatch {
  running: boolean;
  jobId: string | null;
  total: number;
  done: number;
  startedAt: string | null;
  finishedAt: string | null;
  summary: RefreshVariantsSummary | null;
}
let mockRefreshVariantsBatch: MockRefreshVariantsBatch = {
  running: false,
  jobId: null,
  total: 0,
  done: 0,
  startedAt: null,
  finishedAt: null,
  summary: null,
};

/** Calcula el resumen agregado del barrido sobre los sets importados (con 1 fallo + pending). */
function computeMockRefreshVariantsSummary(): RefreshVariantsSummary {
  const imported = mockRemoteSets.filter((s) => s.imported);
  const failures =
    imported.length > 0
      ? [
          {
            setId: imported[imported.length - 1].id,
            code: 'UPSTREAM_ERROR',
            message: 'TCGCSV no respondió para este set',
          },
        ]
      : [];
  const okSets = imported.filter((s) => !failures.some((f) => f.setId === s.id));
  const cardProductsUpserted = okSets.reduce((sum, s) => sum + Math.round((s.cardCount ?? 0) * 1.4), 0);
  // Un pendiente por set OK (TCGCSV no siempre trae todos los precios) → resultado parcial honesto.
  const pending = okSets.length;
  // §M2-CS.0/§M2-CS.2 — el reparto se CUENTA: `setsWritten` (escribió algo) vs `setsNoop`
  // (corrió, no escribió nada). ⛔ El mock NO puede modelar la mentira vieja —«todo el que no
  // reventó cuenta como bueno»—: si `setsNoop` volviera a sumarse a los buenos, el espejo
  // concordaría consigo mismo y ningún test de contrato podría cazarlo.
  // El último set OK se modela como NOOP (el set que no empareja con TCGCSV): existe de verdad y
  // es el caso que quemó al dueño.
  const noopSets = okSets.slice(-1);
  const writtenSets = okSets.slice(0, Math.max(0, okSets.length - 1));
  return {
    setsTotal: imported.length,
    setsWritten: writtenSets.length,
    setsNoop: noopSets.length,
    // ⛔ DEPRECADO (§M2-CS.2), significado CONGELADO: `setsWritten + setsNoop`. Se emite DERIVADO
    // para que no pueda desviarse de su definición. Ningún consumidor lo usa para un veredicto.
    setsOk: writtenSets.length + noopSets.length,
    setsFailed: failures.length,
    cardProductsUpserted,
    pricesUpserted: Math.max(0, cardProductsUpserted - pending),
    pending,
    failures,
  };
}

/** POST mock: arranca el barrido (202) y devuelve `{ jobId, setsQueued, remaining }`. */
export function startMockRefreshVariantsAll(): RefreshVariantsAllResponse {
  const imported = mockRemoteSets.filter((s) => s.imported);
  const jobId = `refresh-variants-all-${Math.floor(Math.random() * 9000 + 1000)}`;
  mockRefreshVariantsBatch = {
    running: true,
    jobId,
    total: imported.length,
    done: 0,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    summary: null,
  };
  return { jobId, setsQueued: imported.length, remaining: 0 };
}

/** GET mock: avanza el barrido; al completar apaga running y adjunta el summary agregado. */
export function readMockRefreshVariantsStatus(): RefreshVariantsStatusResponse {
  const b = mockRefreshVariantsBatch;
  if (b.running) {
    // Avanza el progreso; cuando alcanza el total, termina y publica el resumen.
    const nextDone = Math.min(b.total, b.done + Math.max(1, Math.ceil(b.total / 3)));
    if (nextDone >= b.total) {
      mockRefreshVariantsBatch = {
        ...b,
        running: false,
        done: b.total,
        finishedAt: new Date().toISOString(),
        summary: computeMockRefreshVariantsSummary(),
      };
    } else {
      mockRefreshVariantsBatch = { ...b, done: nextDone };
    }
  }
  return { ...mockRefreshVariantsBatch };
}

/** Historial de precios por fecha/fuente (contrato GET /admin/pricing/card/:id). SUPUESTO de shape. */
export function mockPriceHistory(cardId: string): PriceHistoryEntryDTO[] {
  const ref = mockReferenceByCardId[cardId] ?? 100000;
  return [
    { capturedDate: '2026-08-13', source: 'pokemontcg_io', gradeKey: 'raw:NM', productType: 'raw', priceMxnCents: ref, isManualOverride: false },
    { capturedDate: '2026-08-12', source: 'pokemontcg_io', gradeKey: 'raw:NM', productType: 'raw', priceMxnCents: Math.round(ref * 0.98), isManualOverride: false },
    { capturedDate: '2026-08-11', source: 'manual', gradeKey: 'raw:NM', productType: 'raw', priceMxnCents: Math.round(ref * 0.95), isManualOverride: true },
  ];
}

// ---- M6: Usuarios / KYC ----
export const mockAdminUsers: AdminUserSummaryDTO[] = [
  { id: 'u-777', email: 'ana@example.com', name: 'Ana López', role: 'customer', status: 'active', username: null, lockedUntil: null, createdAt: '2026-08-01T10:00:00Z' },
  { id: 'u-778', email: 'bruno@example.com', name: 'Bruno Díaz', role: 'customer', status: 'active', username: null, lockedUntil: null, createdAt: '2026-08-05T14:30:00Z' },
  { id: 'u-779', email: 'caro@example.com', name: 'Caro Ruiz', role: 'customer', status: 'blocked', username: null, lockedUntil: null, createdAt: '2026-08-08T09:12:00Z' },
  // P-78: el caso que motiva la pantalla — INE subida, ESPERANDO revisión, y con el nombre
  // FABRICADO del correo (`nameSource='derived'`, P-73). Es el usuario contra el que se mide que
  // el aviso de «no cotejes con este nombre» aparece.
  { id: 'u-780', email: 'jcsainz95@example.com', name: 'jcsainz95', role: 'customer', status: 'active', username: null, lockedUntil: null, createdAt: '2026-09-02T11:05:00Z' },
  { id: 'u-op1', email: brandEmail('operador'), name: 'Operador Bóveda', role: 'vault_operator', status: 'active', username: null, lockedUntil: null, createdAt: '2026-07-20T08:00:00Z' },
  // MOCK (v1.80.9, §M6-U): cuenta del equipo SIN correo — entra con su usuario. Con un candado por
  // intentos vigente para que la marca «Bloqueado por intentos hasta HH:MM» se vea en mock.
  { id: 'u-op2', email: null, username: 'luis.p', name: 'Luis Pérez', role: 'vault_operator', status: 'active', lockedUntil: new Date(Date.now() + 30 * 60_000).toISOString(), createdAt: '2026-10-04T09:00:00Z' },
];

/**
 * MOCK · estado KYC **sembrado** por usuario (el que tendría la BD antes de que nadie decida).
 * `mockAdminKycDecisions` guarda encima lo que decide la pantalla de revisión, para que el mock
 * se comporte como un servidor: lo que se rechaza sigue rechazado al recargar la ficha.
 */
const MOCK_SEEDED_KYC: Record<string, { kycStatus: KycStatus; ineOnFile: boolean }> = {
  'u-777': { kycStatus: 'verified', ineOnFile: true },
  'u-778': { kycStatus: 'none', ineOnFile: false },
  'u-779': { kycStatus: 'rejected', ineOnFile: true },
  'u-780': { kycStatus: 'pending', ineOnFile: true },
};

/** Decisiones tomadas en esta sesión de mock (PATCH /admin/users/:id/kyc). */
const mockAdminKycDecisions: Record<string, Partial<AdminKycProfileDTO>> = {
  // Sembrado: el rechazo de Caro ya trae su motivo, porque un `rejected` sin motivo no existe
  // en el contrato v1.69 y una pantalla nunca debe poder pintarlo.
  'u-779': {
    rejectionReason: 'No se alcanza a leer: la foto está borrosa, con reflejo o cortada.',
    reviewedAt: '2026-09-08T17:22:00Z',
  },
};

function mockSeededKyc(id: string): { kycStatus: KycStatus; ineOnFile: boolean } {
  return MOCK_SEEDED_KYC[id] ?? { kycStatus: 'none', ineOnFile: false };
}

/**
 * MOCK · el listado con la columna «Identidad» (petición A5 del diseño: `kycStatus` en
 * `AdminUserSummaryDTO`). ⚠️ Es **mock puro**: el contrato aún no lo declara.
 */
export function mockAdminUsersWithKyc(): AdminUserSummaryDTO[] {
  return mockAdminUsers.map((u) => {
    const seeded = mockSeededKyc(u.id);
    const decided = mockAdminKycDecisions[u.id];
    return u.role === 'customer'
      ? { ...u, kycStatus: decided?.kycStatus ?? seeded.kycStatus }
      : { ...u };
  });
}

/**
 * MOCK · el perfil KYC de la ficha, ya con lo que v1.69 añade (`rejectionReason`, `reviewedAt`,
 * `verifiedAt`) y **sin `capPerRequestCents`** (retirado de los dos DTOs de admin en v1.59/D47).
 */
function mockKycProfileFor(id: string): AdminKycProfileDTO | null {
  const base = mockAdminUsers.find((u) => u.id === id);
  if (!base || base.role !== 'customer') return null;
  const seeded = mockSeededKyc(id);
  const decided = mockAdminKycDecisions[id] ?? {};
  const kycStatus = decided.kycStatus ?? seeded.kycStatus;
  const profile: AdminKycProfileDTO = {
    kycStatus,
    clabeMasked: id === 'u-777' ? '****1234' : id === 'u-780' ? '****9087' : undefined,
    rfcMasked: id === 'u-777' ? 'XAX**********' : undefined,
    ineOnFile: decided.ineOnFile ?? seeded.ineOnFile,
    capPerMonthCents: 1000000,
  };
  // ⛔ El motivo SOLO existe en `rejected` (§M6-K.4: `verified` y `none` lo limpian).
  if (kycStatus === 'rejected' && decided.rejectionReason) profile.rejectionReason = decided.rejectionReason;
  if (decided.reviewedAt) profile.reviewedAt = decided.reviewedAt;
  if (kycStatus === 'verified') profile.verifiedAt = decided.verifiedAt ?? '2026-08-15T12:00:00Z';
  return profile;
}

/**
 * MOCK de `PATCH /admin/users/:id/kyc` (§M6-K.4) con **la limpieza cruzada**, que es lo que la
 * pantalla de revisión necesita para poder medirse sin backend:
 * - `verified` ⇒ sella `verifiedAt` y **borra** `rejectionReason`;
 * - `rejected` ⇒ escribe `rejectionReason` + `reviewedAt` y **borra** `verifiedAt`;
 * - `none` ⇒ limpia el motivo (deshacer una decisión tomada por error). ⛔ No borra imágenes.
 */
export function mockApplyAdminKycDecision(
  id: string,
  input: { kycStatus: KycStatus; capPerMonthCents?: number; rejectionReason?: string },
): AdminUserDetailDTO {
  const now = new Date().toISOString();
  const prev = mockAdminKycDecisions[id] ?? {};
  const next: Partial<AdminKycProfileDTO> = { ...prev, kycStatus: input.kycStatus };
  if (input.kycStatus === 'rejected') {
    next.rejectionReason = input.rejectionReason;
    next.reviewedAt = now;
    next.verifiedAt = undefined;
  } else {
    next.rejectionReason = undefined;
    next.reviewedAt = input.kycStatus === 'none' ? undefined : now;
    next.verifiedAt = input.kycStatus === 'verified' ? now : undefined;
  }
  mockAdminKycDecisions[id] = next;
  return mockAdminUserDetail(id);
}

/**
 * MOCK · una imagen que **se parece a una INE** (SVG en `data:`), para poder ejercer el visor sin
 * bucket: el `<img>` la decodifica de verdad, así que `naturalWidth` > 0 y el encuadre
 * `object-contain` se comporta como con la foto real. Proporción ID-1 (85.6 × 54 mm ⇒ 1.586).
 */
function mockIneImage(side: 'front' | 'back', name: string): string {
  const svg =
    side === 'front'
      ? `<svg xmlns="http://www.w3.org/2000/svg" width="856" height="540" viewBox="0 0 856 540"><rect width="856" height="540" fill="#e8ead9"/><rect x="0" y="0" width="856" height="64" fill="#1b5e20"/><text x="24" y="42" font-family="Helvetica" font-size="26" fill="#ffffff">INSTITUTO NACIONAL ELECTORAL</text><rect x="28" y="96" width="200" height="260" fill="#c9cbb8" stroke="#7a7c6a"/><text x="60" y="240" font-family="Helvetica" font-size="20" fill="#5a5c4a">FOTO</text><text x="256" y="140" font-family="Helvetica" font-size="18" fill="#4a4c3a">NOMBRE</text><text x="256" y="176" font-family="Helvetica" font-size="30" fill="#1a1a18">${name}</text><text x="256" y="228" font-family="Helvetica" font-size="18" fill="#4a4c3a">DOMICILIO</text><text x="256" y="258" font-family="Helvetica" font-size="22" fill="#1a1a18">AV. VALLARTA 1500 INT 4</text><text x="256" y="288" font-family="Helvetica" font-size="22" fill="#1a1a18">44160 GUADALAJARA, JAL.</text><text x="256" y="344" font-family="Helvetica" font-size="18" fill="#4a4c3a">CLAVE DE ELECTOR</text><text x="256" y="372" font-family="Helvetica" font-size="22" fill="#1a1a18">SNJC950412MOCK01</text><text x="28" y="420" font-family="Helvetica" font-size="18" fill="#4a4c3a">VIGENCIA 2031</text><text x="28" y="500" font-family="Helvetica" font-size="16" fill="#8a857a">MOCK — documento de demostración, no es una INE real</text></svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" width="856" height="540" viewBox="0 0 856 540"><rect width="856" height="540" fill="#e3e6d6"/><rect x="0" y="0" width="856" height="48" fill="#37474f"/><text x="24" y="34" font-family="Helvetica" font-size="22" fill="#ffffff">REVERSO</text><rect x="28" y="80" width="800" height="120" fill="#ffffff" stroke="#9a9c8a"/><text x="44" y="150" font-family="monospace" font-size="28" fill="#1a1a18">IDMEX1234567890&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</text><text x="28" y="250" font-family="Helvetica" font-size="20" fill="#4a4c3a">CURP</text><text x="28" y="282" font-family="Helvetica" font-size="26" fill="#1a1a18">SNJC950412HJCLNR09</text><text x="28" y="340" font-family="Helvetica" font-size="20" fill="#4a4c3a">VIGENCIA</text><text x="28" y="372" font-family="Helvetica" font-size="26" fill="#1a1a18">2021 - 2031</text><text x="28" y="500" font-family="Helvetica" font-size="16" fill="#8a857a">MOCK — documento de demostración, no es una INE real</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * MOCK de `GET /admin/users/:id/kyc/ine-links` (§M6-K.2): **las dos caras en una sola respuesta**
 * y un `expiresInSeconds` real. El `expiresAt` se calcula al vuelo para que la pantalla pueda
 * medir la caducidad sin esperar dos minutos de reloj.
 *
 * ⛔ Aquí **no hay object keys** —ni en mock—: la forma del mock es la forma del contrato.
 */
export function mockIneLinks(userId: string): AdminIneLinksDTO {
  const expiresInSeconds = 120;
  const expiresAt = new Date(Date.now() + expiresInSeconds * 1000).toISOString();
  const user = mockAdminUsers.find((u) => u.id === userId);
  const name = (user?.name ?? 'TITULAR').toUpperCase();
  return {
    userId,
    front: { url: mockIneImage('front', name), expiresAt },
    back: { url: mockIneImage('back', name), expiresAt },
    expiresInSeconds,
  };
}

/** §CELULAR (M6): celulares del servidor falso por usuario (10 dígitos); `PATCH /admin/users/:id/phone` los edita. */

function mockNameParts(
  id: string,
  name: string,
  role: string,
): { firstName: string | null; lastName: string | null; nameRequired: boolean } {
  const edited = mockUserNameParts[id];
  if (edited) return { ...edited, nameRequired: false };
  if (role !== 'customer' || id === 'u-780') return { firstName: null, lastName: null, nameRequired: role === 'customer' };
  const i = name.indexOf(' ');
  return { firstName: name.slice(0, i), lastName: name.slice(i + 1), nameRequired: false };
}

export function mockAdminUserDetail(id: string): AdminUserDetailDTO {
  const base = mockAdminUsers.find((u) => u.id === id) ?? mockAdminUsers[0];
  return {
    ...base,
    ...(mockUserNames[id] ? { name: mockUserNames[id], nameSource: 'user' as const } : {}),
    // §NOMBRE-APELLIDO (NA-10): la ficha trae `firstName`/`lastName`/`nameRequired`; u-780 (usuario fabricado del correo) y el
    // equipo sin apellidos quedan «pendientes». Lo editado por el super_admin gana.
    ...mockNameParts(id, base.name, base.role),
    // ⭐ v1.80.9.1 A-1: la ficha trae su `lockState` (el servidor falso siempre contesta).
    lockState: 'ok',
    locale: 'es',
    phone: mockUserPhones[id],
    phoneRequired: !mockUserPhones[id],
    authProvider: id === 'u-778' ? 'google' : 'local',
    // ⭐ v1.69 (§M6-K.3): el origen del nombre va en la ficha SIEMPRE (los dos roles).
    nameSource: id === 'u-780' ? 'derived' : id === 'u-778' ? 'google' : 'user',
    // ⭐ v1.69: últimos 5 destinatarios de sus envíos — lista blanca, ⛔ sin calle ni teléfono.
    recentShipmentRecipients:
      id === 'u-780'
        ? [
            { shipmentId: 'shp-9001', recipientName: 'Juan Carlos Sainz', city: 'Guadalajara', state: 'JAL', createdAt: '2026-09-03T18:00:00Z' },
            { shipmentId: 'shp-9002', recipientName: 'Marta Sainz', city: 'Guadalajara', state: 'JAL', createdAt: '2026-08-21T16:40:00Z' },
            // `null` = envío anterior a M-52: la línea dice «Sin destinatario» y JAMÁS el User.name.
            { shipmentId: 'shp-9003', recipientName: null, city: 'CDMX', state: 'CDMX', createdAt: '2026-07-02T12:10:00Z' },
          ]
        : id === 'u-777'
          ? [{ shipmentId: 'shp-9010', recipientName: 'Ana López', city: 'CDMX', state: 'CDMX', createdAt: '2026-08-30T10:00:00Z' }]
          : [],
    kycProfile: mockKycProfileFor(id),
    billingProfile:
      id === 'u-777'
        ? { rfcMasked: 'XAX**********', razonSocial: 'Ana López', regimenFiscal: '626', usoCfdi: 'G03', postalCode: '06700', email: 'ana@example.com' }
        : null,
    addresses:
      id === 'u-777'
        ? [{ id: 'addr-1', recipientName: 'Ana López', line1: 'Av. Reforma 100', city: 'CDMX', state: 'CDMX', postalCode: '06600', country: 'MX', phone: '5555555555', references: null, isDefault: true, complete: false }]
        : id === 'u-780'
          ? [
              { id: 'addr-80a', recipientName: 'Juan Carlos Sainz', line1: 'Av. Vallarta 1500', line2: 'Int. 4', neighborhood: 'Americana', city: 'Guadalajara', state: 'JAL', postalCode: '44160', country: 'MX', phone: '3312345678', references: null, isDefault: true, complete: true },
              // Fila anterior a M-52: sin destinatario. Se pinta «Sin destinatario», nunca el nombre.
              { id: 'addr-80b', recipientName: null, line1: 'Calle Morelos 22', city: 'Zapopan', state: 'JAL', postalCode: '45010', country: 'MX', phone: '3398765432', references: null, isDefault: false, complete: false },
            ]
          : [],
    orders: base.id === 'u-777' ? mockOrders : [],
    sellRequests:
      base.id === 'u-777'
        ? [{ id: 'sr-3001', status: 'verificacion', quotedTotalCents: 50200, createdAt: '2026-08-12T14:00:00Z' }]
        : [],
    disputes:
      base.id === 'u-777'
        ? [{ id: 'dsp-5001', status: 'en_revision', type: 'condition_raw', createdAt: '2026-08-12T16:00:00Z' }]
        : [],
    // v1.8-ronda-c (BE-10): la proyección de bóveda trae productType + finish + referenceValue
    // (por-acabado). Se incluyen un item con precio (priced) y otro sin precio del día (pending)
    // para ejercer ambos renders en preview/tests.
    ownedItems:
      base.id === 'u-777'
        ? [
            {
              inventoryItemId: 'inv-1002',
              folio: 'INV-000102',
              card: cardById('c-blastoise'),
              productType: 'raw',
              finish: 'holofoil',
              ownershipStatus: 'settled',
              referenceValue: { status: 'priced', referenceMxnCents: 128000, source: 'pokemontcg_io', capturedDate: '2026-08-13' },
            },
            {
              inventoryItemId: 'inv-1003',
              folio: 'INV-000103',
              card: cardById('c-pikachu'),
              productType: 'raw',
              finish: 'reverse_holo',
              ownershipStatus: 'pending',
              referenceValue: { status: 'pending' },
            },
          ]
        : [],
  };
}

// ---- M6 · Historial 360° por usuario (v1.7-admin-users) ----
// MOCK: pendiente de backend real. Los listados admin se filtran por userId (simetría
// con GET /admin/orders?userId=). Shipments/Disputes de fixtures no llevan userId en su
// DTO (proyección del contrato), así que el mock los asocia por convención a u-777.
export function mockUserShipments(userId: string): ShipmentDTO[] {
  return userId === 'u-777' ? mockShipments : [];
}
export function mockUserDisputes(userId: string): DisputeDTO[] {
  return userId === 'u-777' ? mockDisputes : [];
}

// MOCK: traza de AuditLog de/sobre el usuario (GET /admin/users/:id/audit). El `ip` se
// puebla como lo haría la proyección de super_admin; el DTO NUNCA lleva before/after.
export function mockUserAudit(userId: string): UserAuditEntryDTO[] {
  return [
    { id: `ua-${userId}-1`, actorUserId: 'u-admin', actorRole: 'super_admin', action: 'user.create', entityType: 'User', entityId: userId, createdAt: '2026-08-01T10:00:00Z', ip: '187.190.10.4' },
    { id: `ua-${userId}-2`, actorUserId: 'u-admin', actorRole: 'super_admin', action: 'user.kyc.update', entityType: 'User', entityId: userId, createdAt: '2026-08-10T12:00:00Z', ip: '187.190.10.4' },
    { id: `ua-${userId}-3`, actorUserId: 'u-op1', actorRole: 'vault_operator', action: 'user.status.update', entityType: 'User', entityId: userId, createdAt: '2026-08-11T09:30:00Z', ip: '201.150.22.9' },
    { id: `ua-${userId}-4`, actorUserId: userId, actorRole: 'customer', action: 'auth.email_verification_sent', entityType: 'User', entityId: userId, createdAt: '2026-08-11T09:00:00Z' },
  ];
}

// ---- M10: Config y bitácora ----
/**
 * `PUT /admin/settings` — el patch es PARCIAL y ⛔ **RECHAZA CLAVES DESCONOCIDAS**, como el servidor.
 *
 * ⭐⭐ **Por qué la validación existe además del tipo, y no es redundancia:** el `Partial<SettingsDTO>`
 * cierra la puerta **en compilación**, pero un `...patch` la deja abierta **en ejecución** —un
 * `as any`, un objeto que viene de JSON, un test con `@ts-expect-error`— y la clave **aterriza en el
 * objeto igual**. Medido: un solo `setMockSettings({ ivaTransferPct: 0 })` con el error suprimido
 * metía el dial dentro de `mockSettings`, que es exactamente lo que el candado `IVA-8(f)` asierta
 * **por ausencia** sobre `GET /admin/settings`.
 *
 * ⇒ El simulador contesta lo mismo que el servidor: **`422 VALIDATION_ERROR`, y la fila no se
 * mueve** (`IVA-8(b)`). *Un simulador que acepta lo que el servidor rechaza enseña a escribir el
 * cliente que fallará en producción.*
 */
export function setMockSettings(patch: EditableSettingsPatch) {
  const desconocidas = Object.keys(patch).filter((k) => !(k in mockSettings));
  if (desconocidas.length > 0) {
    throw new ApiFixtureError(422, 'VALIDATION_ERROR', `unknown setting key(s): ${desconocidas.join(', ')}`);
  }
  mockSettings = { ...mockSettings, ...patch };
  // `ivaPct` entra en `P = round(L × (1 + t·r))`: si cambia, el catálogo simulado tiene que
  // re-derivarse o el mock empieza a mostrar precios de una tasa que ya no rige (criterio **196**).
  refreshMockListings();
}

// ---- M10 · §M10-IVA: el dial de traslación del IVA (simulador) ----
/**
 * ⚠️ **SIMULADOR, no la fuente.** En producción **la cifra la calcula el servidor**
 * (`ARCHITECTURE §4.44.i`) y esta función **no corre**: existe para que la pantalla del dial se
 * pueda ejercitar sin backend. Reproduce **las tres filas publicadas en el contrato**
 * (§M10-IVA.2, `ivaRatePct = 16`, `samplePriceCents = 10000`, Stripe `0.036`/`300`):
 *
 * | `ivaTransferPct` | `displayPriceCents` | neto | `ivaCents` | `totalChargedCents` |
 * |---|---|---|---|---|
 * | 100 | 11600 | 10000 | 1600 | 12469 |
 * |  50 | 10800 |  9310 | 1490 | 11634 |
 * |   0 | 10000 |  8621 | 1379 | 10799 |
 *
 * ⚠️ El orden de redondeo **no es libre**: se redondea **la comisión** y luego se suma
 * (`P + round(fee)`). Redondear el total daría `11635` en la fila del 50 % — un centavo de
 * diferencia con el contrato, que es exactamente la clase de discrepancia que este proyecto no
 * acepta en una superficie de dinero.
 */
function mockIvaTransferPosition(ivaTransferPct: number, samplePriceCents: number): IvaTransferPositionDTO {
  const r = mockSettings.ivaPct / 100;
  const t = ivaTransferPct / 100;
  const displayPriceCents = Math.round(samplePriceCents * (1 + t * r));
  const taxBaseCents = Math.round(displayPriceCents / (1 + r));
  // RESIDUAL, nunca 0 (candado `IVA-8(a)`): mover el dial reduce el NETO, no el IVA registrado.
  const ivaCents = displayPriceCents - taxBaseCents;
  // D9: el total cobrado incluye la comisión (misma función que el precio exhibido). 11600 ⇒ 12200.
  const totalChargedCents = mockCardDisplayPriceCents(displayPriceCents);
  return {
    ivaTransferPct,
    displayPriceCents,
    taxBaseCents,
    ivaCents,
    netRevenueCents: taxBaseCents,
    totalChargedCents,
  };
}

export function mockIvaTransferPreview(params: {
  ivaTransferPct: number;
  samplePriceCents: number;
}): IvaTransferPreviewDTO {
  const current = mockIvaTransferPosition(mockIvaTransferPct, params.samplePriceCents);
  const proposed = mockIvaTransferPosition(params.ivaTransferPct, params.samplePriceCents);
  return {
    ivaRatePct: mockSettings.ivaPct,
    samplePriceCents: params.samplePriceCents,
    current,
    proposed,
    netDeltaPerUnitCents: proposed.netRevenueCents - current.netRevenueCents,
  };
}

/**
 * `PUT /admin/settings/iva-transfer` simulado. Aplica **las mismas tres negativas** que el
 * contrato, y en el mismo orden, porque son las que la pantalla tiene que saber manejar:
 * `422 VALIDATION_ERROR` → `422 IVA_TRANSFER_ACK_REQUIRED` → `409 IVA_TRANSFER_ACK_STALE`.
 * ⛔ Ninguna de las tres escribe.
 */
export function applyMockIvaTransfer(body: IvaTransferUpdateRequest): IvaTransferUpdateResponse {
  const next = body.ivaTransferPct;
  if (!Number.isInteger(next) || next < 0 || next > 100) {
    throw new ApiFixtureError(422, 'VALIDATION_ERROR', 'ivaTransferPct must be an integer between 0 and 100');
  }
  const changes = next !== mockIvaTransferPct;
  const ack = body.acknowledgement;
  if (changes && (!ack || typeof ack.samplePriceCents !== 'number' || typeof ack.previewedNetDeltaCents !== 'number')) {
    throw new ApiFixtureError(422, 'IVA_TRANSFER_ACK_REQUIRED', 'acknowledgement is required when the value changes');
  }
  if (changes && ack) {
    const expected = mockIvaTransferPreview({ ivaTransferPct: next, samplePriceCents: ack.samplePriceCents })
      .netDeltaPerUnitCents;
    if (expected !== ack.previewedNetDeltaCents) {
      throw new ApiFixtureError(409, 'IVA_TRANSFER_ACK_STALE', 'the acknowledged delta is stale', {
        expectedNetDeltaCents: expected,
      });
    }
  }
  mockIvaTransferPct = next;
  // ⭐ **CRITERIO 196**: mover el dial mueve los precios del catálogo simulado, igual que en el
  // sistema real. Sin esta línea la pantalla del dial diría «cediendo esto pierdes MX$6.90 por
  // unidad», se guardaría, y **no se movería un solo precio del mock** — el mismo acuse vacío que
  // §M10-IVA.9.f.3(C) describe para el sistema real.
  refreshMockListings();
  return {
    ivaTransferPct: next,
    preview: mockIvaTransferPreview({ ivaTransferPct: next, samplePriceCents: ack?.samplePriceCents ?? 10000 }),
  };
}

export const mockAuditLog: AuditLogDTO[] = [
  { id: 'al-1', actorUserId: 'u-admin', actorRole: 'super_admin', action: 'settings.update', entityType: 'ConfigSetting', entityId: 'shipping_fee_cents', createdAt: '2026-08-14T12:00:00Z' },
  { id: 'al-2', actorUserId: 'u-admin', actorRole: 'super_admin', action: 'order.refund', entityType: 'Order', entityId: 'ord-9003', createdAt: '2026-08-13T18:30:00Z' },
  { id: 'al-3', actorUserId: 'u-admin', actorRole: 'super_admin', action: 'buylist.pay_spei', entityType: 'SellRequest', entityId: 'sr-2990', createdAt: '2026-08-13T11:10:00Z' },
  { id: 'al-4', actorUserId: 'u-op1', actorRole: 'vault_operator', action: 'inventory.mark_damaged', entityType: 'InventoryItem', entityId: 'inv-1050', createdAt: '2026-08-12T15:45:00Z' },
  { id: 'al-5', actorUserId: 'u-admin', actorRole: 'super_admin', action: 'catalog.sync', entityType: 'CardSet', entityId: 'sv05', createdAt: '2026-08-12T09:00:00Z' },
  { id: 'al-6', actorUserId: 'u-admin', actorRole: 'super_admin', action: 'buylist.reveal_clabe', entityType: 'SellRequest', entityId: 'sr-2990', createdAt: '2026-08-11T16:20:00Z' },
  // §BOVEDA-COBRADA-SIN-PIEZAS: con detalle (antes/después, fechas y anidado) y sin detalle (al-1 .. al-6).
  { id: 'al-7', actorUserId: null, actorRole: null, action: 'order.settle_item_replaced', entityType: 'Order', entityId: 'ord-9005', createdAt: '2026-11-25T05:54:30Z', before: { inventoryItemId: 'inv-1002', folio: 'INV-001002', status: 'listed' }, after: { inventoryItemId: 'inv-1012', folio: 'INV-001012', status: 'in_custody', ownerUserId: 'u-777', movement: { reason: 'settle', at: '2026-11-25T05:54:30Z', note: 'repuesta por copia equivalente' }, notified: false } },
];

// ---- M7: Finanzas ----
// P&L (§M10-IVA.8 / §M4-SHIP.19.36.1): incomeCents + shippingRevenueCents − cogsCents − stripeFeesCents −
// shippingCostCents − refundsCents − refundedFeesCents − compensationsCents = profitCents.
// N-PNL-1 (DESIGN_SYSTEM §43.23.8): los cinco campos nuevos ≠ 0; ajustes y seguro MENORES que `shippingCostCents`
// (están dentro de él) para que la pantalla de dev sea una pantalla posible.
export const mockPnl: PnlDTO = {
  incomeCents: 1_250_000,
  shippingRevenueCents: 52_500,
  cogsCents: 640_000,
  stripeFeesCents: 48_300,
  // §M10-IVA.8 — **NETO** (`Σ shippingCostCents − shippingCostIvaCents`). El nombre no cambia; la
  // base sí. Antes este término era BRUTO mientras `shippingRevenueCents` era neto, y esa asimetría
  // restaba una pérdida que no existía.
  shippingCostCents: 31_800,
  // §M10-IVA.8 — envíos LIQUIDADOS del periodo con costo en `0`. **Señal para un humano**, ⛔ no un
  // importe y ⛔ no una afirmación fiscal. En el fixture va `> 0` **a propósito**: el aviso es una
  // rama de render que, con un `0` clavado, nadie vería nunca en `dev`.
  shippingCostMissingCount: 2,
  // §19.36.1 — «Incluye…» de `shippingCostCents` (⛔ no entran en la resta: ya van dentro de los 31_800).
  shippingAdjustmentsCents: 4_200,
  shippingInsuranceCents: 2_500,
  // §M10-IVA.8 (v1.80.7) — lo devuelto en el periodo; restan en la ganancia.
  refundsCents: 35_000,
  refundedFeesCents: 1_400,
  compensationsCents: 12_000,
  // 💰 rev BSD-1 (§BSD.16.2): tarifa retenida (suma) y guías para recibir cartas (resta); margen y contador informativos.
  // El margen NO es la resta de los dos (se miden en días distintos): 1 517 con 18 000 y 21 552 (BSD-B34 / UX-BSD-13).
  buylistShippingFeeRetainedCents: 18_000,
  buylistGuideCostCents: 21_552,
  buylistGuideMarginCents: 1_517,
  buylistGuideCostMissingCount: 1,
  profitCents: 1_250_000 + 52_500 - 640_000 + 18_000 - 21_552 - 48_300 - 31_800 - 35_000 - 1_400 - 12_000,
  // §CARDSHOW-BOLETOS E4 (MOCK, el servidor de E4 aún no existe): cifras inventadas que cumplen las 4 identidades de §1.
  cardShow: {
    passCents: 45_000,
    ticketsCardCents: 120_000,
    ticketsCashCents: 0,
    tablesCents: 232_000,
    sponsorshipsCents: 116_000,
    refundsCents: 5_000,
    shortfallCents: 0,
    grossCents: 508_000,
    ivaCents: 70_069,
    incomeCents: 437_931,
    expensesCents: 150_000,
    cardFeeCents: 8_200,
    cardFeeEstimatedOrders: 0,
    cardFeeEstimatedCents: 0,
    resultCents: 279_731,
  },
  withCardShow: { contributionCents: 1_250_000 + 52_500 - 640_000 + 18_000 - 21_552 - 48_300 - 31_800 - 35_000 - 1_400 - 12_000 + 279_731 },
};

// v1.28 (P-24): breakdown por tipo — campos top-level = Σ del breakdown (invariante del contrato).
export const mockInventoryValue: InventoryValueDTO = {
  atReferenceCents: 8_430_000,
  atCostCents: 5_901_000,
  pendingPriceCount: 3,
  breakdown: {
    raw: { atReferenceCents: 4_850_000, atCostCents: 3_395_000, pieceCount: 3, pendingPriceCount: 2 },
    sealed: { atReferenceCents: 320_000, atCostCents: 256_000, pieceCount: 1, pendingPriceCount: 1 },
    graded: { atReferenceCents: 3_260_000, atCostCents: 2_250_000, pieceCount: 1, pendingPriceCount: 0 },
  },
};

export const mockCustodyValue: CustodyValueDTO = {
  totalCustodyValueCents: 4_120_000,
};

export const mockIvaReport: IvaReportDTO = {
  ivaCollectedCents: 200_000,
  byOrder: [
    { orderId: 'ord-9001', ivaCents: 84_800, settledAt: '2026-08-13T18:30:00Z' },
    { orderId: 'ord-9002', ivaCents: 22_528, settledAt: '2026-08-12T10:05:00Z' },
    { orderId: 'ord-9003', ivaCents: 92_672, settledAt: '2026-08-10T14:40:00Z' },
  ],
};

// ---- M9: Reportes ----
// goals = null hasta que el humano fije las metas N/X/Y/Z (contrato §M9).
export const mockLaunchMetrics: LaunchMetricsDTO = {
  users: 42,
  salesSettled: 17,
  buylistPaid: 9,
  withdrawalsNoDispute: 6,
  goals: { N: 100, X: 50, Y: 25, Z: 20 },
};

/** MOCK: genera un CSV determinista por tipo de reporte (comparte export de M7/M9). */
export function mockCsv(report: 'pnl' | 'iva' | 'inventory'): string {
  if (report === 'iva') {
    const rows = mockIvaReport.byOrder
      .map((o) => `${o.orderId},${o.ivaCents},${o.settledAt ?? ''}`)
      .join('\n');
    return `orderId,ivaCents,settledAt\n${rows}\n`;
  }
  if (report === 'inventory') {
    return `metric,valueCents\natReferenceCents,${mockInventoryValue.atReferenceCents}\natCostCents,${mockInventoryValue.atCostCents}\npendingPriceCount,${mockInventoryValue.pendingPriceCount}\n`;
  }
  return `metric,valueCents\nincomeCents,${mockPnl.incomeCents}\nshippingRevenueCents,${mockPnl.shippingRevenueCents}\ncogsCents,${mockPnl.cogsCents}\nstripeFeesCents,${mockPnl.stripeFeesCents}\nshippingCostCents,${mockPnl.shippingCostCents}\nprofitCents,${mockPnl.profitCents}\n`;
}

// ============================================================================
// v1.23-sealed-sales: sellado / producto cerrado (contrato §2-S, §3, §M1, §M2).
// MOCK: pendiente de backend real. Respeta los shapes SealedGroupDTO / VaultSealedResponse /
// SealedSpreadsDTO del contrato. El grid agrupa piezas idénticas (producto TCGCSV + condición)
// → "N disponibles"; el precio se resuelve server-side (override > mercado×spread > pending).
// ============================================================================

const SEALED_BOX = cardById('c-sealed-sv08-box');
const SEALED_ETB = cardById('c-sealed-sv06-etb');

/**
 * MOCK: grupos A LA VENTA (la rejilla y las fichas con existencia). §MKT.A.1 (v1.115): solo la ficha agotada trae
 * `fromPriceCents`/`priceSource` en `null`; estos fixtures nunca lo son, y el tipo lo dice.
 */
export type PricedSealedGroupDTO = SealedGroupDTO & { fromPriceCents: number; priceSource: SealedSpreadSource };
export const mockSealedGroups: PricedSealedGroupDTO[] = [
  {
    representativeItemId: 'inv-1008',
    sealedProductId: 'sp-sv08-box', // v1.106: ligado ⇒ item_id s_sp-sv08-box
    card: SEALED_BOX,
    productName: SEALED_BOX.name,
    imageUrl: SEALED_BOX.imageSmallUrl,
    sealedSubtype: 'box',
    sealedCondition: 'mint',
    availableCount: 4,
    fromPriceCents: 320000,
    // §M10-IVA.3 — el sellado conserva el NOMBRE y cambia el SIGNIFICADO: con el IVA dentro.
    ivaIncluded: true,
    ivaRatePct: mockSettings.ivaPct,
    priceSource: 'subtype_spread',
    priceBasis: 'market',
    referenceValue: { status: 'priced', referenceMxnCents: 305000, source: 'tcgcsv', capturedDate: '2026-08-13' },
    // MOCK §MIV.2: el mercado CON IVA, escrito (305,000 + 16 % = 353,800), no calculado.
    referenceDisplayCents: 353800,
    // MOCK §MKT.A: fecha de resolución del precio e imagen og absoluta (la grande de pokemontcg.io).
    pricedAsOf: '2026-10-16',
    ogImageUrl: SEALED_BOX.imageLargeUrl,
    currency: 'MXN',
  },
  {
    representativeItemId: 'inv-1009',
    sealedProductId: null, // v1.106: sin ligar ⇒ item_id sc_<ancla>
    card: SEALED_ETB,
    productName: SEALED_ETB.name,
    imageUrl: SEALED_ETB.imageSmallUrl,
    sealedSubtype: 'etb',
    sealedCondition: 'mint',
    availableCount: 7,
    fromPriceCents: 105000,
    // §M10-IVA.3 — el sellado conserva el NOMBRE y cambia el SIGNIFICADO: con el IVA dentro.
    ivaIncluded: true,
    ivaRatePct: mockSettings.ivaPct,
    priceSource: 'subtype_spread',
    priceBasis: 'market',
    referenceValue: { status: 'priced', referenceMxnCents: 98000, source: 'tcgcsv', capturedDate: '2026-08-12' },
    // MOCK §MIV.2: escrito (98,000 + 16 % = 113,680).
    referenceDisplayCents: 113680,
    // MOCK §MKT.A.
    pricedAsOf: '2026-10-16',
    ogImageUrl: SEALED_ETB.imageLargeUrl,
    currency: 'MXN',
  },
  {
    // Grupo "Detalle menor en caja" — se vende por override (sin mercado TCGCSV) → referencia pending.
    representativeItemId: 'inv-1020',
    sealedProductId: 'sp-sv08-box',
    card: SEALED_BOX,
    productName: SEALED_BOX.name,
    imageUrl: SEALED_BOX.imageSmallUrl,
    sealedSubtype: 'box',
    sealedCondition: 'minor_box_damage',
    availableCount: 2,
    fromPriceCents: 298000,
    // §M10-IVA.3 — el sellado conserva el NOMBRE y cambia el SIGNIFICADO: con el IVA dentro.
    ivaIncluded: true,
    ivaRatePct: mockSettings.ivaPct,
    // Se vende por OVERRIDE manual ⇒ basis "override" ⇒ la ficha NO muestra «Valor de mercado».
    priceSource: 'override',
    priceBasis: 'override',
    referenceValue: { status: 'pending' },
    // MOCK §MKT.A: sin referencia de mercado, pero la ficha sigue teniendo precio (override) y og.
    pricedAsOf: '2026-10-16',
    ogImageUrl: SEALED_BOX.imageLargeUrl,
    currency: 'MXN',
  },
];

/** Construye las N piezas (ListingDTO) de un grupo, más baratas primero (para la ficha). */
function sealedListingsForGroup(group: PricedSealedGroupDTO): ListingDTO[] {
  return Array.from({ length: group.availableCount }).map((_, i) => ({
    inventoryItemId: i === 0 ? group.representativeItemId : `${group.representativeItemId}-p${i + 1}`,
    card: group.card,
    productType: 'sealed' as const,
    sealedSubtype: group.sealedSubtype ?? undefined,
    sealedCondition: group.sealedCondition,
    finish: 'normal' as const,
    // §IDS.5: `version`/`finishLabel` siempre viajan; el sellado es inglés sin liga (D-IDS-K: solo raw tiene versión).
    version: EN_DEFAULT_VERSION,
    finishLabel: 'non_holo' as const,
    referenceValue: group.referenceValue,
    // v2.0: el sellado DERIVA su basis de `priceSource` (override⇒override; spread⇒market).
    priceBasis: group.priceBasis,
    // Precios ascendentes desde fromPriceCents (mock de dispersión de precio dentro del grupo).
    // §M10-IVA.3: `fromPriceCents` ya lleva el IVA dentro ⇒ las piezas que se derivan de él también,
    // y heredan la convención del grupo en vez de declararla por su cuenta.
    displayPriceCents: group.fromPriceCents + i * 500,
    ivaIncluded: group.ivaIncluded,
    ivaRatePct: group.ivaRatePct,
    sellable: true,
  }));
}

/** Ficha de un producto sellado por inventoryItemId (representativo del grupo). */
export function mockSealedGroupDetail(inventoryItemId: string): SealedGroupDetailResponse {
  const group =
    mockSealedGroups.find((g) => g.representativeItemId === inventoryItemId) ??
    mockSealedGroups.find((g) => sealedListingsForGroup(g).some((l) => l.inventoryItemId === inventoryItemId));
  if (!group) {
    throw new ApiFixtureNotFound('Sealed product not found');
  }
  return {
    group,
    listings: sealedListingsForGroup(group),
    // Feature-flags (§M10): en el mock la tendencia va ENCENDIDA (hay serie TCGCSV) y el
    // "avísame cuando vuelva" APAGADO (fail-closed, seed `off`) para ejercitar ambos caminos.
    trendEnabled: true,
    restockEnabled: false,
  };
}

/** Pestaña "Sellado" de MI bóveda (GET /vault/sealed). El demo u-777 tiene 1 box en bóveda. */
export const mockVaultSealed: VaultSealedResponse = {
  data: [
    {
      card: SEALED_BOX,
      productName: SEALED_BOX.name,
      imageUrl: SEALED_BOX.imageSmallUrl,
      sealedSubtype: 'box',
      sealedCondition: 'mint',
      count: 1,
      ownership: { pending: 0, settled: 1 },
      marketValue: { status: 'priced', referenceMxnCents: 305000, source: 'tcgcsv', capturedDate: '2026-08-13' },
      totalMarketValueMxnCents: 305000,
    },
    {
      card: SEALED_ETB,
      productName: SEALED_ETB.name,
      imageUrl: SEALED_ETB.imageSmallUrl,
      sealedSubtype: 'etb',
      sealedCondition: 'mint',
      count: 2,
      ownership: { pending: 1, settled: 1 },
      // Sin mercado (no mapeado): se excluye del total y cuenta en pendingPriceCount.
      marketValue: { status: 'pending' },
      totalMarketValueMxnCents: null,
    },
  ],
  totalValueMxnCents: 305000,
  pendingPriceCount: 2,
  currency: 'MXN',
};

/** Vista admin de la bóveda sellada de un cliente (GET /admin/vaults/:userId/sealed). */
export function mockAdminVaultSealed(userId: string): VaultSealedResponse {
  const u = mockAdminUsers.find((x) => x.id === userId);
  const owner: VaultOwnerRefDTO = {
    userId,
    name: u ? mockCustomerDisplayName(userId, u.name) : null,
    email: u?.email ?? undefined,
  };
  if (userId === 'u-777') {
    return { ...mockVaultSealed, owner };
  }
  return { data: [], totalValueMxnCents: 0, pendingPriceCount: 0, currency: 'MXN', owner };
}

/** Spreads de VENTA del sellado por presentación + fallback (GET/PUT /admin/pricing/sealed-spreads). */
export const mockSealedSpreads: SealedSpreadsDTO = {
  spreadPctBySubtype: { box: 12, etb: 15, bundle: 15, tin: 20, blister: 0 },
  fallbackPct: 15,
};

/**
 * Aplica un `SealedSpreadsUpdateRequest` PARCIAL sobre el mock, con la misma semántica de tres
 * estados que norma el contrato v2.1.9 (§M2): llave ausente = no se toca · número = se fija ·
 * `null` = SE RETIRA (y el GET deja de emitirla). El mock la reproduce a propósito: si aquí
 * `null` se guardara como 0, el modo mock enseñaría un comportamiento de dinero que el backend
 * real no tiene, y esa divergencia es justo la que no se puede permitir en una perilla de precio.
 */
export function setMockSealedSpreads(
  spreadPctBySubtype: Partial<Record<SealedSubtype, number | null>> | undefined,
  fallbackPct: number | undefined,
): void {
  if (spreadPctBySubtype) {
    const next = { ...mockSealedSpreads.spreadPctBySubtype };
    for (const [sub, value] of Object.entries(spreadPctBySubtype) as [
      SealedSubtype,
      number | null | undefined,
    ][]) {
      if (value === null) delete next[sub];
      else if (value !== undefined) next[sub] = value;
    }
    mockSealedSpreads.spreadPctBySubtype = next;
  }
  if (fallbackPct !== undefined) mockSealedSpreads.fallbackPct = fallbackPct;
}

// ============================================================================
// v1.28 Stream B (P-17/P-18/P-19/P-20/P-22/P-24/P-25) — Inventario M1 operable.
// MOCK: pendiente de backend real. Respeta los shapes del contrato v1.28:
// VariantPricingDTO / VariantControls / PublishAll / SealedSets / GradedInventory / Bounties.
// ============================================================================

/** Fila mock de VariantPriceOverride (M-30), clave (cardId|productType|gradeKey|finish). */
export interface MockVariantControlsRow {
  sellOverrideCents: number | null;
  buyOverrideCents: number | null;
  bountyEnabled: boolean;
  bountyPriceCents: number | null;
  bountyTargetQty: number | null;
  bountyAcquiredQty: number;
  bountyCompletedAt: string | null;
  /**
   * ⭐ v2.2 (Q2, M-58): espejo de `VariantPriceOverride.bountyUnpublishedAt`. `!= null` ⇒ el bounty
   * se ELIMINÓ teniendo historia y está `despublicada` (§M2-B.0). Distingue `despublicada` de
   * `apagada`; sin esta columna las dos serían indistinguibles.
   */
  bountyUnpublishedAt: string | null;
  /**
   * `VariantPriceOverride.updatedAt` de la BD real: **por fila y distinto por fila**, porque es lo
   * que ordena `sort=updated_desc` y lo que desempata los otros dos órdenes de §M2-B.1. Una
   * constante compartida no es «un dato de menos»: hace que **una de las tres opciones del `<Select>`
   * no pueda distinguirse de otra** en modo mock, y eso es un rótulo que miente.
   * Toda escritura del servidor falso lo mueve a «ahora», igual que Prisma con `@updatedAt`.
   */
  updatedAt: string;
}

export const variantControlsKey = (
  cardId: string,
  productType: 'raw' | 'graded',
  gradeKey: string,
  finish: Finish,
) => `${cardId}|${productType}|${gradeKey}|${finish}`;

/** Store en memoria de controles por variante. Seed: un bounty activo (vitrina Top Bounties). */
export const mockVariantControlsStore = new Map<string, MockVariantControlsRow>([
  [
    variantControlsKey('c-pikachu-ir', 'raw', 'raw:NM', 'holofoil'),
    {
      sellOverrideCents: null,
      buyOverrideCents: null,
      bountyEnabled: true,
      bountyPriceCents: 250_000,
      bountyTargetQty: 3,
      bountyAcquiredQty: 1,
      bountyCompletedAt: null,
      bountyUnpublishedAt: null,
      updatedAt: '2026-08-29T14:00:00.000Z',
    },
  ],
  [
    /**
     * ⚠️⚠️ **EL HÉROE DE LA VITRINA PÚBLICA. Su precio tiene que estar POR ENCIMA de la tarifa.**
     *
     * Estaba en `480_000` con una tarifa de curva de `760_000` ⇒ **`rebasada`**, y desde v1.62 la
     * vitrina pública **filtra a los rebasados** (§N.6 / §M2-B.4: *«todo lo publicado es mejor que
     * la tarifa»*). El filtro es **correcto** —un bounty rebasado no se paga, así que no se
     * anuncia—; lo que estaba mal era la SEMILLA: la carta que la vitrina usa de precio héroe se
     * había quedado en el estado que la vitrina, por diseño, no publica. La demo se quedó sin
     * escaparate y el E2E de `Top Bounties` en rojo.
     *
     * ⛔ **No se arregla relajando el filtro ni degradando la demo del `rebasada`** (que es el
     * estado que justifica la consola entera): la semilla tiene que sostener **las dos**
     * demostraciones a la vez. Este es el **efectivo** (`activa`, se publica); el `rebasada` de
     * demo es `c-charizard`, más abajo, y ahí se queda.
     *
     * Candado: `admin-bounties-mock.test.ts` («la semilla sostiene las DOS demostraciones»).
     */
    variantControlsKey('c-latias-sir', 'raw', 'raw:NM', 'holofoil'),
    {
      sellOverrideCents: null,
      buyOverrideCents: null,
      bountyEnabled: true,
      // MX$8,500: por encima de la tarifa de curva (MX$7,600) y por debajo del mercado (MX$9,500),
      // que es exactamente la forma de un bounty real —se paga premium sobre la tarifa, no sobre el
      // mercado— y deja margen visible en las dos direcciones.
      bountyPriceCents: 850_000,
      bountyTargetQty: null,
      bountyAcquiredQty: 0,
      bountyCompletedAt: null,
      bountyUnpublishedAt: null,
      updatedAt: '2026-08-30T08:45:00.000Z',
    },
  ],
  // v1.62 — filas de DEMO para la consola de bounties (§28): sin ellas el modo mock solo enseña
  // el caso feliz, y la pantalla existe justo para los otros cuatro. Una por estado del enum.
  [
    // `rebasada`: encendido, con precio, pero POR DEBAJO de la tarifa que da la curva ⇒ no paga y
    // no se publica. Es la fila por la que existe la consola.
    variantControlsKey('c-charizard', 'raw', 'raw:NM', 'holofoil'),
    {
      sellOverrideCents: null,
      buyOverrideCents: null,
      bountyEnabled: true,
      bountyPriceCents: 1_000,
      bountyTargetQty: 2,
      bountyAcquiredQty: 0,
      bountyCompletedAt: null,
      bountyUnpublishedAt: null,
      updatedAt: '2026-08-25T09:00:00.000Z',
    },
  ],
  [
    // `invalida`: encendido y SIN precio utilizable (fail-safe; la guarda del `PUT` lo impide, pero
    // es representable en la BD y tiene que verse en vez de colarse dentro de `activa`).
    variantControlsKey('c-milotic-fa', 'raw', 'raw:NM', 'reverse_holo'),
    {
      sellOverrideCents: null,
      buyOverrideCents: null,
      bountyEnabled: true,
      bountyPriceCents: null,
      bountyTargetQty: 2,
      bountyAcquiredQty: 0,
      bountyCompletedAt: null,
      bountyUnpublishedAt: null,
      updatedAt: '2026-08-27T09:00:00.000Z',
    },
  ],
  [
    // `completada`: se apagó SOLO al llegar al objetivo (no lo apagó nadie).
    variantControlsKey('c-blastoise', 'raw', 'raw:NM', 'holofoil'),
    {
      sellOverrideCents: null,
      buyOverrideCents: null,
      bountyEnabled: false,
      bountyPriceCents: 120_000,
      bountyTargetQty: 2,
      bountyAcquiredQty: 2,
      bountyCompletedAt: '2026-08-30T18:00:00.000Z',
      bountyUnpublishedAt: null,
      updatedAt: '2026-09-04T11:00:00.000Z',
    },
  ],
  [
    // `apagada`: lo apagó una PERSONA. No se colapsa con `completada` — el porqué dejó de pagarse
    // es el dato que esta pantalla existe para no perder.
    variantControlsKey('c-zapdos', 'raw', 'raw:NM', 'normal'),
    {
      sellOverrideCents: null,
      buyOverrideCents: null,
      bountyEnabled: false,
      bountyPriceCents: 60_000,
      bountyTargetQty: 2,
      bountyAcquiredQty: 0,
      bountyCompletedAt: null,
      bountyUnpublishedAt: null,
      updatedAt: '2026-08-31T16:30:00.000Z',
    },
  ],
]);

/** Sugerido de COMPRA por la CURVA (v2.0) sobre la referencia del acabado. Demo: ver mockDemoQuote. */
function suggestedBuyFor(cardId: string, finish: Finish): { cents: number | null; basis: PriceBasis } {
  const ref = mockMarketReferenceForVariant(cardId, finish);
  return mockDemoQuote('buy', ref);
}

/** Sugerido de VENTA por la CURVA (v2.0): el `max` con el piso es el piso de verdad. */
function suggestedSellFor(cardId: string, finish: Finish): { cents: number | null; basis: PriceBasis } {
  const ref = mockMarketReferenceForVariant(cardId, finish);
  return mockDemoQuote('sale', ref);
}

/**
 * Guardarraíl §4.36.5 (mock): rareza premium que aterrizó en el piso/bin. Es lo que hace VISIBLE
 * el guardarraíl en el binder (`·!`) y lo que llena la cola con `reason="premium_at_floor"`.
 */
function premiumAtFloorFor(cardId: string, basis: PriceBasis): boolean {
  if (basis !== 'floor') return false;
  const card = mockCards.find((c) => c.id === cardId);
  return card?.rarity ? isMockPremiumRarity(card.rarity) : false;
}

/**
 * VariantPricingDTO resuelto con la precedencia normativa (ARCHITECTURE §4.26b):
 * COMPRA bounty > override > regla > pending · VENTA override > regla > pending.
 * `bounty` viene SOLO si existe fila de controles (paridad con el contrato).
 */
export function mockVariantPricing(
  cardId: string,
  finish: Finish,
  productType: 'raw' | 'graded' = 'raw',
  gradeKey = 'raw:NM',
): import('@/types/contract').VariantPricingDTO {
  const row = mockVariantControlsStore.get(variantControlsKey(cardId, productType, gradeKey, finish));
  const buySuggested = suggestedBuyFor(cardId, finish);
  const sellSuggested = suggestedSellFor(cardId, finish);

  // v2.0 (§N.6): un bounty por debajo (o IGUAL) de la tarifa vigente DEJA DE SER BOUNTY — no gana
  // la precedencia #1, no se publica en la vitrina y el binder lo avisa. Si la curva no resuelve
  // (`curveQuoteCents == null`), el bounty explícito SIGUE siendo efectivo.
  const curveQuoteCents = buySuggested.cents;
  const bountyEffective =
    row?.bountyEnabled === true &&
    row.bountyPriceCents != null &&
    row.bountyPriceCents > 0 &&
    (curveQuoteCents == null || row.bountyPriceCents > curveQuoteCents);

  // ⭐ v1.80 (§M2-B.11): el bounty se paga TOPADO por el mercado — `payoutCents = min(bounty, mercado)`
  // si hay mercado presente (> 0); sin mercado no hay tope y se paga el bounty (punto 2). `cappedByMarket`
  // = efectivo ∧ payout < bounty. ⭐⭐ v1.80.2 (punto 8): si además se topó, la curva cayó al bin
  // (`floor`) y la rareza es premium, el guardarraíl RETIENE la línea: `buy.source='pending'`,
  // `premiumAtFloor=true`, `payoutCents=null`, `cappedByMarket=false` (el `state` sigue `activa`).
  const marketCents = mockMarketReferenceForVariant(cardId, finish);
  // §CONSOLAS-ANCLA (perillas apagadas por defecto): precio comprobado por debajo del mercado ⇒ el tope es ése.
  const anchorCents = mockAnchorCents(cardId, marketCents);
  const capCents = anchorCents ?? marketCents;
  const rawPayout =
    bountyEffective && row?.bountyPriceCents != null
      ? capCents != null && capCents > 0
        ? Math.min(row.bountyPriceCents, capCents)
        : row.bountyPriceCents
      : null;
  const cappedRaw = rawPayout != null && row?.bountyPriceCents != null && rawPayout < row.bountyPriceCents;
  const bountyRetained = cappedRaw && premiumAtFloorFor(cardId, buySuggested.basis);
  const payoutCents = bountyRetained ? null : rawPayout;
  const cappedByMarket = bountyRetained ? false : cappedRaw;

  const buy: import('@/types/contract').VariantPricingDTO['buy'] = (() => {
    if (bountyEffective && row?.bountyPriceCents != null) {
      if (bountyRetained) {
        return {
          suggestedCents: buySuggested.cents,
          overrideCents: row.buyOverrideCents,
          effectiveCents: null,
          source: 'pending' as const,
          premiumAtFloor: true,
        };
      }
      return {
        suggestedCents: buySuggested.cents,
        overrideCents: row.buyOverrideCents,
        // Se conserva: `buy.source === 'bounty'` ⇒ `bounty.payoutCents === buy.effectiveCents`.
        effectiveCents: payoutCents,
        source: 'bounty' as const,
        premiumAtFloor: false,
      };
    }
    if (row?.buyOverrideCents != null) {
      return {
        suggestedCents: buySuggested.cents,
        overrideCents: row.buyOverrideCents,
        effectiveCents: row.buyOverrideCents,
        source: 'override' as const,
        premiumAtFloor: false,
      };
    }
    const premiumAtFloor = premiumAtFloorFor(cardId, buySuggested.basis);
    return {
      suggestedCents: buySuggested.cents,
      overrideCents: null,
      // Guardarraíl: una premium en el bin NO se cotiza (queda en precio pendiente).
      effectiveCents: premiumAtFloor ? null : buySuggested.cents,
      source: premiumAtFloor ? ('pending' as const) : buySuggested.basis,
      premiumAtFloor,
    };
  })();

  const sell: import('@/types/contract').VariantPricingDTO['sell'] = (() => {
    if (row?.sellOverrideCents != null) {
      return {
        suggestedCents: sellSuggested.cents,
        overrideCents: row.sellOverrideCents,
        effectiveCents: row.sellOverrideCents,
        source: 'override' as const,
        premiumAtFloor: false,
      };
    }
    const premiumAtFloor = premiumAtFloorFor(cardId, sellSuggested.basis);
    return {
      suggestedCents: sellSuggested.cents,
      overrideCents: null,
      effectiveCents: premiumAtFloor ? null : sellSuggested.cents,
      source: premiumAtFloor ? ('pending' as const) : sellSuggested.basis,
      premiumAtFloor,
    };
  })();

  const out: import('@/types/contract').VariantPricingDTO = {
    buy,
    sell,
    ...(row
      ? {
          bounty: {
            enabled: row.bountyEnabled,
            priceCents: row.bountyPriceCents,
            targetQty: row.bountyTargetQty,
            acquiredQty: row.bountyAcquiredQty,
            completedAt: row.bountyCompletedAt,
            effective: bountyEffective,
            curveQuoteCents,
            payoutCents,
            cappedByMarket,
            ...(cappedByMarket && anchorCents != null ? { cappedByAnchor: true as const } : {}),
          },
        }
      : {}),
  };
  // §CONSOLAS-ANCLA: sin precio comprobado la compra sale vacía o a mano, y el bounty encendido queda en pausa.
  if (productType !== 'raw' || !mockNoAnchor(cardId)) return out;
  const manual = row?.buyOverrideCents ?? null;
  return {
    sell,
    buy: {
      suggestedCents: null,
      overrideCents: manual,
      effectiveCents: manual,
      source: manual != null ? ('override' as const) : ('pending' as const),
      premiumAtFloor: false,
      noVerifiedPrice: true,
    },
    ...(out.bounty
      ? {
          bounty: {
            ...out.bounty,
            effective: false,
            curveQuoteCents: null,
            payoutCents: null,
            cappedByMarket: false,
            cappedByAnchor: undefined,
            ...(out.bounty.enabled && (out.bounty.priceCents ?? 0) > 0 ? { paused: true as const } : {}),
          },
        }
      : {}),
  };
}

/** Upsert mock de controles (PUT variant-controls) — las validaciones viven en lib/api.ts. */
export function mockUpsertVariantControls(
  cardId: string,
  finish: Finish,
  req: import('@/types/contract').VariantControlsRequest,
): import('@/types/contract').VariantControlsResponse {
  const productType = req.productType ?? 'raw';
  const gradeKey = req.gradeKey ?? (productType === 'graded' ? 'graded:PSA:10' : 'raw:NM');
  const key = variantControlsKey(cardId, productType, gradeKey, finish);
  const row: MockVariantControlsRow = mockVariantControlsStore.get(key) ?? {
    sellOverrideCents: null,
    buyOverrideCents: null,
    bountyEnabled: false,
    bountyPriceCents: null,
    bountyTargetQty: null,
    bountyAcquiredQty: 0,
    bountyCompletedAt: null,
    bountyUnpublishedAt: null,
    updatedAt: new Date().toISOString(),
  };
  // Campos omitidos NO se tocan; `null` explícito LIMPIA (contrato v1.28).
  if ('sellOverrideCents' in req) row.sellOverrideCents = req.sellOverrideCents ?? null;
  if ('buyOverrideCents' in req) row.buyOverrideCents = req.buyOverrideCents ?? null;
  if ('bounty' in req) {
    if (req.bounty === null) {
      row.bountyEnabled = false; // apagar NO borra el contador.
    } else if (req.bounty) {
      row.bountyEnabled = req.bounty.enabled;
      if (req.bounty.priceCents !== undefined) row.bountyPriceCents = req.bounty.priceCents;
      if (req.bounty.targetQty !== undefined) row.bountyTargetQty = req.bounty.targetQty;
      // ⭐ v2.2 (§M2-B.9): RE-PUBLICAR (encender) limpia `bountyUnpublishedAt` —un bounty re-encendido
      // ya no está `despublicada`— y, por el re-armado P-22, también `bountyCompletedAt`: vuelve a
      // pagar, así que conservar el sello de «objetivo alcanzado» sería incoherente. ⚠️ NO reinicia
      // `bountyAcquiredQty` (la historia de dinero se conserva, doctrina M-46).
      if (req.bounty.enabled) {
        row.bountyUnpublishedAt = null;
        row.bountyCompletedAt = null;
      }
    }
  }
  // `@updatedAt` de Prisma: toda escritura lo mueve. Es lo que hace que `sort=updated_desc` tenga
  // conducta observable en modo mock (una fila recién editada sube), en vez de ser un rótulo inerte.
  row.updatedAt = new Date().toISOString();
  mockVariantControlsStore.set(key, row);
  return { cardId, productType, gradeKey, finish, pricing: mockVariantPricing(cardId, finish, productType, gradeKey) };
}

/**
 * `remainingQty` de un bounty — **la cuenta se escribe UNA vez en este archivo**.
 *
 * El backend hizo lo mismo y por la misma razón: §M2-B.1 exige que la resta viva en un solo sitio, y
 * allí es `bounty-progress.ts` (lo consumen `buylist.service.ts` y el endpoint de la consola). Aquí
 * la tenían **tecleada dos veces** —la vitrina pública y la consola de admin—, a 130 líneas de
 * distancia, y las dos con el mismo borde delicado: **el piso en `0`**. `acquiredQty > targetQty` es
 * representable (se compraron 4 de un objetivo de 3), así que sin el `max` la vitrina publicaría un
 * *«faltan −1»*. Dos copias de un piso es la forma más barata de que una edición mueva una y no la
 * otra. ⛔ `targetQty == null` ⇒ `null`, **jamás `0`**: «sin objetivo» no es «ya no falta ninguna».
 */
function mockBountyRemainingQty(targetQty: number | null, acquiredQty: number): number | null {
  return targetQty != null ? Math.max(0, targetQty - acquiredQty) : null;
}

/** Sugerido de compra por regla (expuesto para las validaciones BOUNTY_BELOW_RULE de lib/api.ts). */
export function mockSuggestedBuyCents(cardId: string, finish: Finish): number | null {
  return suggestedBuyFor(cardId, finish).cents;
}

/** GET /buylist/bounties — bounties ACTIVOS, orden precio desc, cap 50 (solo raw NM). */
export function mockPublicBounties(): import('@/types/contract').PublicBountiesResponse {
  const data: import('@/types/contract').PublicBountyDTO[] = [];
  for (const [key, row] of mockVariantControlsStore) {
    if (!row.bountyEnabled || row.bountyPriceCents == null || row.bountyPriceCents <= 0) continue;
    const [cardId, productType, , finish] = key.split('|');
    if (productType !== 'raw') continue;
    const card = mockCards.find((c) => c.id === cardId);
    if (!card) continue;
    // v1.62 — la vitrina pública FILTRA a los rebasados por diseño (criterio 91 · §M2-B.4: «todo
    // lo publicado es mejor que la tarifa»). Sin esto el mock publicaba un bounty que el sistema
    // real ni paga ni publica, y la consola de bounties y la vitrina se contradecían en demo.
    if (!mockVariantPricing(cardId, finish as Finish).bounty?.effective) continue;
    const remaining = mockBountyRemainingQty(row.bountyTargetQty, row.bountyAcquiredQty);
    data.push({
      cardId: card.id,
      name: card.name,
      number: card.number,
      setName: card.setName,
      setPtcgoCode: card.setPtcgoCode,
      imageSmallUrl: card.imageSmallUrl,
      rarity: card.rarity || undefined,
      finish: finish as Finish,
      bountyPriceCents: row.bountyPriceCents,
      targetQty: row.bountyTargetQty,
      remainingQty: remaining,
    });
  }
  data.sort((a, b) => b.bountyPriceCents - a.bountyPriceCents);
  return { data: data.slice(0, 50) };
}

// ---- v1.62/v1.62.1 · CONSOLA DE BOUNTIES (GET /admin/pricing/bounties, §M2-B.0/.1) ----

/**
 * **Esto es el SERVIDOR simulado, no la pantalla.** El `state`, los `counts` y `truncated` los
 * deriva aquí el stand-in del backend porque el contrato dice que los deriva el backend; la vista
 * de §28 se limita a pintarlos y **jamás** los recalcula. Si alguien copia esta función a un
 * componente, ha roto la regla «el estado lo dice el servidor».
 *
 * Se sigue el ORDEN DE OPERACIONES NORMATIVO de §M2-B.1 al pie:
 * seleccionar (alcance + identidad; techo ⇒ `truncated`) → clasificar TODO → CONTAR → filtrar por
 * `state` → ordenar → paginar. ⛔ Cortar antes de clasificar es exactamente cómo un `rebasada`
 * volvería a desaparecer en la pantalla construida para verlo.
 */
const MOCK_ADMIN_BOUNTY_CAP = 1000;

/** Predicado de ALCANCE (§M2-B.0): una fila es *un bounty* si tiene historia de bounty. */
function mockBountyInScope(row: MockVariantControlsRow): boolean {
  return (
    row.bountyEnabled ||
    row.bountyPriceCents != null ||
    row.bountyCompletedAt != null ||
    row.bountyAcquiredQty > 0 ||
    // ⭐ v2.2: una fila DESPUBLICADA sigue en alcance (es un registro archivado, §M2-B.0).
    row.bountyUnpublishedAt != null
  );
}

/** Tabla de §M2-B.0, en el mismo orden en que la escribe el contrato. */
function mockDeriveBountyState(
  bounty: NonNullable<import('@/types/contract').VariantPricingDTO['bounty']>,
): import('@/types/contract').BountyState {
  if (!bounty.enabled) return bounty.completedAt != null ? 'completada' : 'apagada';
  if (!(bounty.priceCents != null && bounty.priceCents > 0)) return 'invalida';
  if (bounty.paused) return 'en_pausa';
  return bounty.effective ? 'activa' : 'rebasada';
}

/** `attention_first`: lo que está costando dinero en silencio, primero. */
const MOCK_ATTENTION_RANK: Record<import('@/types/contract').BountyState, number> = {
  rebasada: 0,
  invalida: 0,
  en_pausa: 0,
  activa: 1,
  completada: 2,
  apagada: 3,
  // ⭐ `despublicada` AL FINAL (§M2-B.1): solo aparece si se pide `?state=despublicada`.
  despublicada: 4,
};

export function mockAdminBounties(
  filters: import('@/lib/api').AdminBountyFilters = {},
): import('@/types/contract').AdminBountyListResponse {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
  const q = (filters.q ?? '').trim().toLowerCase();

  // (1) SELECCIONAR — alcance + filtros de IDENTIDAD. El techo se aplica AQUÍ y solo aquí.
  const selected: { cardId: string; finish: Finish; row: MockVariantControlsRow }[] = [];
  for (const [key, row] of mockVariantControlsStore) {
    const [cardId, productType, gradeKey, finish] = key.split('|');
    if (productType !== 'raw' || gradeKey !== 'raw:NM') continue;
    if (!mockBountyInScope(row)) continue;
    const card = mockCards.find((c) => c.id === cardId);
    if (!card) continue;
    if (filters.setId && card.setId !== filters.setId) continue;
    if (filters.finish && finish !== filters.finish) continue;
    // ⚠️⚠️ `q` busca **NOMBRE o NÚMERO de carta, y NADA MÁS** (§M2-B.1, y es lo que el `where` del
    // endpoint compone: `card.OR = [{ name contains }, { number contains }]`). ⛔ **El SET no entra.**
    // *Un mock puede ser más pobre que el servidor; nunca más permisivo ni distinto.* Cuando aquí
    // entraba `card.setName`, teclear un set funcionaba en desarrollo y en las 46 pruebas de pantalla,
    // y contra el servidor real devolvía «Ningún bounty coincide» — un **falso negativo silencioso**
    // en la única pantalla cuyo motivo de existir es que ninguna fila desaparezca sin avisar.
    // Si alguna vez se quiere buscar por set, es un cambio de `q` en §M2-B.1 y pasa por el ARQUITECTO
    // (regla 9); el filtro de set ya existe aparte y es `setId`. Candado: `admin-bounties-mock.test.ts`.
    if (q && !`${card.name} ${card.number}`.toLowerCase().includes(q)) continue;
    selected.push({ cardId, finish: finish as Finish, row });
  }
  const truncated = selected.length > MOCK_ADMIN_BOUNTY_CAP;
  const capped = selected.slice(0, MOCK_ADMIN_BOUNTY_CAP);

  // (2) CLASIFICAR todo lo seleccionado con el MISMO composer que usa el binder.
  const classified = capped.flatMap(({ cardId, finish, row }) => {
    const card = mockCards.find((c) => c.id === cardId)!;
    const pricing = mockVariantPricing(cardId, finish);
    if (!pricing.bounty) return [];
    // ⭐ `despublicada` DISCRIMINA PRIMERO (§M2-B.0), y sale de la COLUMNA `bountyUnpublishedAt`, no
    // del DTO de precio (que no la lleva). El resto lo deriva el composer, igual que el binder.
    const state: import('@/types/contract').BountyState =
      row.bountyUnpublishedAt != null ? 'despublicada' : mockDeriveBountyState(pricing.bounty);
    return [{ card, finish, row, pricing, state }];
  });

  // (3) CONTAR — sobre el conjunto clasificado ENTERO: ignora el filtro `state`, respeta identidad.
  // ⚠️ Las SEIS cubetas, `despublicada` incluida: `counts` es el SELECTOR y la reporta SIEMPRE,
  // aunque `data` la excluya por defecto (§M2-B.1).
  const counts: import('@/types/contract').AdminBountyCountsDTO = {
    activa: 0,
    rebasada: 0,
    invalida: 0,
    completada: 0,
    apagada: 0,
    despublicada: 0,
  };
  for (const c of classified) counts[c.state] = (counts[c.state] ?? 0) + 1;

  // (4) FILTRAR por `state` → (5) ORDENAR → (6) PAGINAR.
  // ⭐ v2.2: sin filtro `state`, `data` excluye `despublicada` (registros archivados fuera del
  // tablero de trabajo); solo aparecen si se piden EXPLÍCITAMENTE con `?state=despublicada` (§M2-B.1).
  const states = filters.states && filters.states.length > 0 ? filters.states : null;
  const filtered = states
    ? classified.filter((c) => states.includes(c.state))
    : classified.filter((c) => c.state !== 'despublicada');
  // ⚠️ Los TRES órdenes de §M2-B.1 están implementados, con los mismos desempates que el servidor:
  //   · `attention_first` (default) → rango de atención, precio desc, `updatedAt` desc, id asc
  //   · `price_desc`                → precio desc, `updatedAt` desc, id asc
  //   · `updated_desc`              → `updatedAt` desc, id asc
  // ⛔ **Ninguna de las tres puede quedar sin implementar mientras el `<Select>` la ofrezca**: una
  // opción que no cambia nada es un control que miente, y aquí se dejaba caer `updated_desc` en el
  // precio descendente. El último criterio es SIEMPRE la identidad, para que el orden sea total y la
  // paginación estable (dos llamadas idénticas cortan por el mismo sitio).
  const price = (c: (typeof classified)[number]) => c.pricing.bounty?.priceCents ?? -1;
  const updated = (c: (typeof classified)[number]) => Date.parse(c.row.updatedAt);
  const byId = (a: (typeof classified)[number], b: (typeof classified)[number]) =>
    `${a.card.id}|${a.finish}`.localeCompare(`${b.card.id}|${b.finish}`);
  const sort = filters.sort ?? 'attention_first';
  const sorted = [...filtered].sort((a, b) => {
    if (sort === 'updated_desc') return updated(b) - updated(a) || byId(a, b);
    if (sort === 'attention_first') {
      const rank = MOCK_ATTENTION_RANK[a.state] - MOCK_ATTENTION_RANK[b.state];
      if (rank !== 0) return rank;
    }
    return price(b) - price(a) || updated(b) - updated(a) || byId(a, b);
  });
  const total = sorted.length;
  const slice = sorted.slice((page - 1) * pageSize, page * pageSize);

  return {
    data: slice.map((c) => ({
      cardId: c.card.id,
      setId: c.card.setId,
      setName: c.card.setName,
      name: c.card.name,
      number: c.card.number,
      ...(c.card.imageSmallUrl ? { imageSmallUrl: c.card.imageSmallUrl } : {}),
      ...(c.card.rarity ? { rarity: c.card.rarity } : {}),
      productType: 'raw' as const,
      gradeKey: 'raw:NM' as const,
      finish: c.finish,
      state: c.state,
      progress: {
        targetQty: c.row.bountyTargetQty,
        acquiredQty: c.row.bountyAcquiredQty,
        remainingQty: mockBountyRemainingQty(c.row.bountyTargetQty, c.row.bountyAcquiredQty),
      },
      updatedAt: c.row.updatedAt,
      pricing: c.pricing,
    })),
    page,
    pageSize,
    total,
    counts,
    truncated,
  };
}

/**
 * ⭐ ELIMINAR un bounty (DELETE …/variant-controls/:cardId/:finish/bounty, §M2-B.9). **El SERVIDOR
 * falso ramifica por la historia de compra**, igual que el de verdad — la pantalla no decide la rama:
 *
 * - **Rama A · BORRAR** (`bountyAcquiredQty === 0 ∧ bountyCompletedAt == null`): limpia TODOS los
 *   campos de bounty; si a la fila no le quedan otros overrides (`sell`/`buy`), se **borra entera**
 *   del store. Devuelve el DTO con el bounty ausente/limpio.
 * - **Rama B · DESPUBLICAR** (`acquiredQty > 0 ∨ completedAt != null`): CONSERVA
 *   `priceCents`/`targetQty`/`acquiredQty`/`completedAt`, pone `enabled=false` y
 *   `bountyUnpublishedAt = now()`. Devuelve el DTO con la historia conservada ⇒ `state:"despublicada"`.
 *
 * ⛔ **No toca** `sellOverrideCents`/`buyOverrideCents` (§M2-B.9 / B-20). **Idempotente en la rama B**:
 * un `DELETE` sobre una fila ya `despublicada` es no-op. `BOUNTY_NOT_FOUND` si la variante no tiene
 * bounty en alcance.
 */
export function mockDeleteBounty(
  cardId: string,
  finish: Finish,
): import('@/types/contract').VariantControlsResponse {
  const key = variantControlsKey(cardId, 'raw', 'raw:NM', finish);
  const row = mockVariantControlsStore.get(key);
  if (!row || !mockBountyInScope(row)) {
    throw new ApiFixtureError(404, 'BOUNTY_NOT_FOUND', 'variant has no bounty in scope');
  }

  const hasHistory = row.bountyAcquiredQty > 0 || row.bountyCompletedAt != null;
  if (hasHistory) {
    // Rama B · DESPUBLICAR. Idempotente: si ya estaba despublicada, no se re-sella la fecha.
    row.bountyEnabled = false;
    if (row.bountyUnpublishedAt == null) row.bountyUnpublishedAt = new Date().toISOString();
    row.updatedAt = new Date().toISOString();
    mockVariantControlsStore.set(key, row);
  } else {
    // Rama A · BORRAR. Limpia el bounty; si no quedan otros overrides, la fila desaparece entera.
    row.bountyEnabled = false;
    row.bountyPriceCents = null;
    row.bountyTargetQty = null;
    row.bountyUnpublishedAt = null;
    row.updatedAt = new Date().toISOString();
    if (row.sellOverrideCents == null && row.buyOverrideCents == null) {
      mockVariantControlsStore.delete(key);
    } else {
      mockVariantControlsStore.set(key, row);
    }
  }
  return {
    cardId,
    productType: 'raw',
    gradeKey: 'raw:NM',
    finish,
    pricing: mockVariantPricing(cardId, finish, 'raw', 'raw:NM'),
  };
}

// ---- P-19: publicar todo (POST /admin/inventory/publish-all) ----
const publishAllStore = new Map<string, import('@/types/contract').PublishAllResponse>();

export function mockPublishAll(
  req: import('@/types/contract').PublishAllRequest,
): import('@/types/contract').PublishAllResponse {
  if (req.batchKey) {
    const prior = publishAllStore.get(req.batchKey);
    if (prior) return { ...prior, idempotentReplay: true };
  }
  // Selección server-side: platform + in_stock (± setId / productType).
  const selectedItems = mockInventory.filter(
    (i) =>
      i.ownerType === 'platform' &&
      i.status === 'in_stock' &&
      (!req.setId || i.card.setId === req.setId) &&
      (!req.productType || i.productType === req.productType),
  );
  const alreadyListed = mockInventory.filter(
    (i) =>
      i.ownerType === 'platform' &&
      i.status === 'listed' &&
      (!req.setId || i.card.setId === req.setId) &&
      (!req.productType || i.productType === req.productType),
  ).length;
  let published = 0;
  let pendingPrice = 0;
  let failed = 0;
  const failures: import('@/types/contract').PublishAllFailureDTO[] = [];
  for (const item of selectedItems) {
    // Pipeline por-pieza idéntico a bulk-publish (mock): resuelve precio o escala pendiente.
    const res = mockBulkPublish({ items: [{ inventoryItemId: item.id }] }).results[0];
    if (res.ok) {
      published += 1;
    } else if (res.error.code === 'PRICE_PENDING') {
      pendingPrice += 1;
      if (failures.length < 200) {
        failures.push({
          inventoryItemId: item.id,
          folio: item.folio,
          error: res.error,
          pendingPriceEntryId: res.pendingPriceEntryId,
        });
      }
    } else {
      failed += 1;
      if (failures.length < 200) {
        failures.push({ inventoryItemId: item.id, folio: item.folio, error: res.error });
      }
    }
  }
  const out: import('@/types/contract').PublishAllResponse = {
    batchKey: req.batchKey,
    idempotentReplay: false,
    summary: {
      selected: selectedItems.length + alreadyListed,
      published,
      alreadyListed,
      pendingPrice,
      failed,
    },
    failures,
  };
  if (req.batchKey) publishAllStore.set(req.batchKey, out);
  return out;
}

// ---- P-25: pestaña «Sellado» por set ----
/** Piezas selladas de plataforma agrupadas por set (índice) y por identidad §4.23 (detalle). */
function sealedPlatformPieces(): InventoryItemDTO[] {
  return mockInventory.filter((i) => i.ownerType === 'platform' && i.productType === 'sealed');
}

/** Mapeo TCGCSV mock: cardId ancla → productId (null = no mapeado, cae a la cola). */
const MOCK_SEALED_MAPPING: Record<string, number | null> = {
  'c-sealed-sv08-box': 23966,
  'c-sealed-sv06-etb': null,
};

export function mockSealedSets(params: {
  q?: string;
  page?: number;
  pageSize?: number;
}): import('@/types/contract').SealedSetsResponse {
  const pageSize = params.pageSize ?? 20;
  const page = params.page ?? 1;
  const pieces = sealedPlatformPieces();
  const bySet = new Map<string, InventoryItemDTO[]>();
  for (const p of pieces) {
    const arr = bySet.get(p.card.setId) ?? [];
    arr.push(p);
    bySet.set(p.card.setId, arr);
  }
  let data = [...bySet.entries()].map(([setId, items]) => {
    const set = mockSets.find((s) => s.id === setId);
    const mapped = items.filter((i) => MOCK_SEALED_MAPPING[i.card.id] != null);
    const unmapped = items.length - mapped.length;
    const marketValue = mapped.reduce(
      (sum, i) => sum + (i.referenceValue?.referenceMxnCents ?? 0),
      0,
    );
    return {
      set: { id: setId, name: set?.name ?? setId, series: set?.series, releaseDate: set?.releaseDate },
      pieceCount: items.length,
      listedCount: items.filter((i) => i.status === 'listed').length,
      unmappedCount: unmapped,
      marketValueMxnCents: mapped.length > 0 ? marketValue : null,
    };
  });
  if (params.q) {
    const q = params.q.toLowerCase();
    data = data.filter((s) => s.set.name.toLowerCase().includes(q));
  }
  const unmappedTotal = pieces.filter((i) => MOCK_SEALED_MAPPING[i.card.id] == null).length;
  const total = data.length;
  const start = (page - 1) * pageSize;
  return { data: data.slice(start, start + pageSize), page, pageSize, total, unmappedTotal };
}

export function mockSealedSetDetail(setId: string): import('@/types/contract').SealedSetDetailResponse {
  const set = mockSets.find((s) => s.id === setId);
  if (!set) throw new ApiFixtureNotFound(`CardSet ${setId} not found`);
  const pieces = sealedPlatformPieces().filter((i) => i.card.setId === setId);
  // Identidad de grupo §4.23: (cardId ancla, sealedSubtype, tcgplayerProductId, sealedCondition).
  const byGroup = new Map<string, InventoryItemDTO[]>();
  for (const p of pieces) {
    const key = `${p.card.id}|${p.sealedSubtype ?? ''}|${p.sealedCondition ?? 'mint'}`;
    const arr = byGroup.get(key) ?? [];
    arr.push(p);
    byGroup.set(key, arr);
  }
  const groups = [...byGroup.values()].map((items) => {
    const first = items[0];
    const productId = MOCK_SEALED_MAPPING[first.card.id] ?? null;
    const mapped = productId != null;
    const costs = items
      .map((i) => i.acquisitionCostCents)
      .filter((c): c is number => c != null);
    return {
      cardId: first.card.id,
      productName: first.card.name,
      sealedSubtype: first.sealedSubtype ?? null,
      sealedCondition: first.sealedCondition ?? ('mint' as const),
      tcgplayerProductId: productId,
      mapped,
      counts: {
        inStock: items.filter((i) => i.status === 'in_stock').length,
        listed: items.filter((i) => i.status === 'listed').length,
        other: items.filter((i) => i.status !== 'in_stock' && i.status !== 'listed').length,
      },
      ...(mapped && first.referenceValue ? { sealedMarketRef: first.referenceValue } : {}),
      totalCostCents: costs.length > 0 ? costs.reduce((a, b) => a + b, 0) : null,
    };
  });
  return {
    set: { id: set.id, name: set.name, series: set.series, releaseDate: set.releaseDate },
    groups,
  };
}

// ---- P-35: alta dedicada de sellado — catálogo de PRODUCTOS sellados por set ----
// MOCK: catálogo de producto sellado por set (fuente TCGCSV). Money-safe: `marketRef=null` cuando la
// fuente no trae precio (NUNCA 0). Sets sin grupo TCGCSV resuelto ⇒ groupResolved:false + data:[].
const MOCK_SEALED_CATALOG: Record<
  string,
  { tcgcsvGroupId: number; anchorCardId: string; products: import('@/types/contract').SealedCatalogProductDTO[] }
> = {
  sv08: {
    tcgcsvGroupId: 23966,
    anchorCardId: 'c-sealed-sv08-box',
    products: [
      {
        tcgplayerProductId: 590411,
        name: 'Surging Sparks Elite Trainer Box',
        cleanName: 'Surging Sparks Elite Trainer Box',
        sealedSubtype: 'etb',
        imageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/590411_in_1000x1000.jpg',
        marketRef: { status: 'priced', referenceMxnCents: 125_000, source: 'tcgcsv', capturedDate: '2026-08-20' },
      },
      {
        tcgplayerProductId: 590412,
        name: 'Surging Sparks Booster Box',
        cleanName: 'Surging Sparks Booster Box',
        sealedSubtype: 'box',
        imageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/590412_in_1000x1000.jpg',
        marketRef: { status: 'priced', referenceMxnCents: 320_000, source: 'tcgcsv', capturedDate: '2026-08-20' },
      },
      {
        // Sin precio en la fuente ⇒ marketRef null (money-safe): seleccionable, pero sin aportación.
        tcgplayerProductId: 590413,
        name: 'Surging Sparks Booster Bundle',
        cleanName: 'Surging Sparks Booster Bundle',
        sealedSubtype: 'bundle',
        imageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/590413_in_1000x1000.jpg',
        marketRef: null,
      },
      {
        // Sin subtipo inferible ⇒ el operador lo elige en el paso 2.
        tcgplayerProductId: 590414,
        name: 'Surging Sparks Collection',
        cleanName: 'Surging Sparks Collection',
        sealedSubtype: null,
        imageUrl: null,
        marketRef: null,
      },
    ],
  },
  sv06: {
    tcgcsvGroupId: 23821,
    anchorCardId: 'c-sealed-sv06-etb',
    products: [
      {
        tcgplayerProductId: 570123,
        name: 'Twilight Masquerade Elite Trainer Box',
        cleanName: 'Twilight Masquerade Elite Trainer Box',
        sealedSubtype: 'etb',
        imageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/570123_in_1000x1000.jpg',
        marketRef: { status: 'priced', referenceMxnCents: 110_000, source: 'tcgcsv', capturedDate: '2026-08-19' },
      },
    ],
  },
};

export function mockSealedCatalog(params: {
  setId: string;
  groupId?: number;
  q?: string;
}): import('@/types/contract').SealedCatalogResponse {
  const set = mockSets.find((s) => s.id === params.setId);
  if (!set) throw new ApiFixtureNotFound(`CardSet ${params.setId} not found`);
  // MOCK: `base1` simula la fuente TCGCSV caída (502 UPSTREAM_ERROR) para ejercer el camino de respaldo.
  if (params.setId === 'base1') {
    throw new ApiFixtureError(502, 'UPSTREAM_ERROR', 'TCGCSV upstream not available');
  }
  const setRef = { id: set.id, name: set.name, series: set.series, releaseDate: set.releaseDate };
  const entry = MOCK_SEALED_CATALOG[params.setId];
  // Sin grupo resuelto (set sin sellado ni mapeo): vacío LEGÍTIMO, no error.
  if (!entry) {
    return { set: setRef, tcgcsvGroupId: params.groupId ?? null, groupResolved: params.groupId != null, anchorCardId: `c-anchor-${set.id}`, data: [] };
  }
  let products = entry.products;
  if (params.q) {
    const q = params.q.toLowerCase();
    products = products.filter((p) => (p.cleanName ?? p.name).toLowerCase().includes(q));
  }
  return {
    set: setRef,
    tcgcsvGroupId: entry.tcgcsvGroupId,
    groupResolved: true,
    anchorCardId: entry.anchorCardId,
    data: products,
  };
}

// ---- P-38: alta dedicada de sellado — entidad `SealedProduct` PERSISTIDA por set ----
// MOCK: presentaciones selladas persistidas por set (`SealedProductDTO`). Money-safe: `marketRef=null`
// cuando la fuente no trae precio (NUNCA 0). Sets sin fila ⇒ needsSync:true (el front ofrece «Sincronizar»).
// v1.41 (IMP-1): el seed lleva `marketRef` (informativo); `effectiveMarketCents` (autoritativo, gateado
// por el dial) se DERIVA en `mockSealedProducts` — así el mock reproduce el gate real del backend.
type MockSealedProduct = Omit<import('@/types/contract').SealedProductDTO, 'effectiveMarketCents'>;
type MockSealedSetGroup = import('@/types/contract').SealedSetGroupDTO;

// v1.41 (IMP-1): estado MOCK del dial `sealedPriceSource` (§M10). Con 'tcgcsv' el mercado gateado sigue
// a `marketRef`; con 'off' TODO `effectiveMarketCents` cae a null (fail-closed) aunque `marketRef` tenga
// caché — reproduce el dead-end que IMP-1 corrige. Cambia a 'off' para ejercitar el camino manual.
const MOCK_SEALED_PRICE_SOURCE: import('@/types/contract').SealedPriceSource = 'tcgcsv';

// Deriva el mercado AUTORITATIVO gateado (money-safe: sin precio o dial off ⇒ null, NUNCA 0).
function mockEffectiveMarketCents(sp: MockSealedProduct): number | null {
  if (MOCK_SEALED_PRICE_SOURCE === 'off') return null;
  return sp.marketRef?.status === 'priced' ? sp.marketRef.referenceMxnCents ?? null : null;
}

const MOCK_SEALED_PRODUCTS: Record<string, MockSealedProduct[]> = {
  sv08: [
    {
      id: 'sp-sv08-etb',
      setId: 'sv08',
      tcgplayerProductId: 590411,
      tcgplayerGroupId: 23966,
      name: 'Surging Sparks Elite Trainer Box',
      cleanName: 'Surging Sparks Elite Trainer Box',
      subtype: 'etb',
      subtypeInferred: false,
      isPrincipal: true,
      origin: 'set_main',
      imageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/590411_in_1000x1000.jpg',
      marketRef: { status: 'priced', referenceMxnCents: 125_000, source: 'tcgcsv', capturedDate: '2026-08-20' },
    },
    {
      id: 'sp-sv08-box',
      setId: 'sv08',
      tcgplayerProductId: 590412,
      tcgplayerGroupId: 23966,
      name: 'Surging Sparks Booster Box',
      cleanName: 'Surging Sparks Booster Box',
      subtype: 'box',
      subtypeInferred: false,
      isPrincipal: true,
      origin: 'set_main',
      imageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/590412_in_1000x1000.jpg',
      marketRef: { status: 'priced', referenceMxnCents: 320_000, source: 'tcgcsv', capturedDate: '2026-08-20' },
    },
    {
      id: 'sp-sv08-upc',
      setId: 'sv08',
      tcgplayerProductId: 590410,
      tcgplayerGroupId: 23966,
      name: 'Surging Sparks Ultra Premium Collection',
      cleanName: 'Surging Sparks Ultra Premium Collection',
      subtype: 'upc',
      subtypeInferred: false,
      isPrincipal: true,
      origin: 'set_main',
      imageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/590410_in_1000x1000.jpg',
      marketRef: { status: 'priced', referenceMxnCents: 210_000, source: 'tcgcsv', capturedDate: '2026-08-20' },
    },
    {
      // Sin precio en la fuente ⇒ marketRef null (money-safe): seleccionable, pero requiere precio manual.
      id: 'sp-sv08-bundle',
      setId: 'sv08',
      tcgplayerProductId: 590413,
      tcgplayerGroupId: 23966,
      name: 'Surging Sparks Booster Bundle',
      cleanName: 'Surging Sparks Booster Bundle',
      subtype: 'bundle',
      subtypeInferred: false,
      isPrincipal: false,
      origin: 'set_main',
      imageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/590413_in_1000x1000.jpg',
      marketRef: null,
    },
    {
      // Subtipo inferido por heurística (afijo tenue en la teja) — promos/colecciones.
      id: 'sp-sv08-mega-blister',
      setId: 'sv08',
      tcgplayerProductId: 590420,
      tcgplayerGroupId: 24010,
      name: 'Mega Evolution Blister',
      cleanName: 'Mega Evolution Blister',
      subtype: 'blister',
      subtypeInferred: true,
      isPrincipal: false,
      origin: 'promo_collection',
      imageUrl: null,
      marketRef: { status: 'priced', referenceMxnCents: 18_000, source: 'tcgcsv', capturedDate: '2026-08-20' },
    },
  ],
  sv06: [
    {
      id: 'sp-sv06-etb',
      setId: 'sv06',
      tcgplayerProductId: 570123,
      tcgplayerGroupId: 23821,
      name: 'Twilight Masquerade Elite Trainer Box',
      cleanName: 'Twilight Masquerade Elite Trainer Box',
      subtype: 'etb',
      subtypeInferred: false,
      isPrincipal: true,
      origin: 'set_main',
      imageUrl: 'https://tcgplayer-cdn.tcgplayer.com/product/570123_in_1000x1000.jpg',
      marketRef: { status: 'priced', referenceMxnCents: 110_000, source: 'tcgcsv', capturedDate: '2026-08-19' },
    },
  ],
};

const MOCK_SEALED_GROUPS: Record<string, MockSealedSetGroup[]> = {
  sv08: [
    { id: 'ssg-sv08-main', setId: 'sv08', tcgplayerGroupId: 23966, kind: 'set_main', label: 'Surging Sparks' },
    { id: 'ssg-sv08-mega', setId: 'sv08', tcgplayerGroupId: 24010, kind: 'promo_collection', label: 'Mega Evolution' },
  ],
  sv06: [
    { id: 'ssg-sv06-main', setId: 'sv06', tcgplayerGroupId: 23821, kind: 'set_main', label: 'Twilight Masquerade' },
  ],
};

const SORT_ORDER: Record<import('@/types/contract').SealedSubtype, number> = {
  upc: 0,
  etb: 1,
  box: 2,
  bundle: 3,
  tin: 4,
  blister: 5,
  collection: 6,
};

function sortSealedProducts(list: MockSealedProduct[]): MockSealedProduct[] {
  return [...list].sort((a, b) => {
    if (a.isPrincipal !== b.isPrincipal) return a.isPrincipal ? -1 : 1;
    if (SORT_ORDER[a.subtype] !== SORT_ORDER[b.subtype]) return SORT_ORDER[a.subtype] - SORT_ORDER[b.subtype];
    return (a.cleanName ?? a.name).localeCompare(b.cleanName ?? b.name);
  });
}

export function mockSealedProducts(params: {
  setId: string;
  q?: string;
  origin?: import('@/types/contract').SealedGroupKind;
  principalOnly?: boolean;
}): import('@/types/contract').SealedProductListResponse {
  const set = mockSets.find((s) => s.id === params.setId);
  if (!set) throw new ApiFixtureNotFound(`CardSet ${params.setId} not found`);
  const setRef = { id: set.id, name: set.name, series: set.series, releaseDate: set.releaseDate };
  const groups = MOCK_SEALED_GROUPS[params.setId] ?? [];
  const seed = MOCK_SEALED_PRODUCTS[params.setId];
  // Set aún sin catálogo descargado ⇒ needsSync:true (el front ofrece «Sincronizar»).
  if (!seed) {
    return { set: setRef, needsSync: true, groups, sealedPriceSource: MOCK_SEALED_PRICE_SOURCE, data: [] };
  }
  let data = seed;
  if (params.origin) data = data.filter((p) => p.origin === params.origin);
  if (params.principalOnly) data = data.filter((p) => p.isPrincipal);
  if (params.q) {
    const q = params.q.toLowerCase();
    data = data.filter((p) => (p.cleanName ?? p.name).toLowerCase().includes(q));
  }
  // v1.41 (IMP-1): inyecta `effectiveMarketCents` (gateado) por producto + `sealedPriceSource` en la
  // respuesta. El front keyea la UI del alta en `effectiveMarketCents`, no en `marketRef`.
  const out = sortSealedProducts(data).map((p) => ({
    ...p,
    effectiveMarketCents: mockEffectiveMarketCents(p),
  }));
  return {
    set: setRef,
    needsSync: false,
    groups,
    sealedPriceSource: MOCK_SEALED_PRICE_SOURCE,
    data: out,
  };
}

export function mockSyncSealedProducts(
  req: import('@/types/contract').SealedSyncRequest,
): import('@/types/contract').SealedSyncResultDTO {
  const setId = req.setId;
  if (setId && setId === 'base1') {
    throw new ApiFixtureError(502, 'UPSTREAM_ERROR', 'TCGCSV upstream not available');
  }
  // MOCK: si el set no tiene seed, lo «poblamos» con una presentación mínima para que el re-list muestre datos.
  if (setId && !MOCK_SEALED_PRODUCTS[setId]) {
    const set = mockSets.find((s) => s.id === setId);
    if (!set) throw new ApiFixtureNotFound(`CardSet ${setId} not found`);
    MOCK_SEALED_PRODUCTS[setId] = [
      {
        id: `sp-${setId}-etb`,
        setId,
        tcgplayerProductId: 900000,
        tcgplayerGroupId: 99000,
        name: `${set.name} Elite Trainer Box`,
        cleanName: `${set.name} Elite Trainer Box`,
        subtype: 'etb',
        subtypeInferred: false,
        isPrincipal: true,
        origin: 'set_main',
        imageUrl: null,
        marketRef: { status: 'priced', referenceMxnCents: 120_000, source: 'tcgcsv', capturedDate: '2026-08-20' },
      },
      {
        id: `sp-${setId}-bundle`,
        setId,
        tcgplayerProductId: 900001,
        tcgplayerGroupId: 99000,
        name: `${set.name} Booster Bundle`,
        cleanName: `${set.name} Booster Bundle`,
        subtype: 'bundle',
        subtypeInferred: false,
        isPrincipal: false,
        origin: 'set_main',
        imageUrl: null,
        marketRef: null,
      },
    ];
    if (!MOCK_SEALED_GROUPS[setId]) {
      MOCK_SEALED_GROUPS[setId] = [
        { id: `ssg-${setId}-main`, setId, tcgplayerGroupId: 99000, kind: 'set_main', label: set.name },
      ];
    }
  }
  const products = setId ? MOCK_SEALED_PRODUCTS[setId] ?? [] : [];
  const priced = products.filter((p) => p.marketRef != null).length;
  return {
    setsSynced: 1,
    groupsPopulated: req.groupIds?.length ?? 0,
    productsUpserted: products.length,
    productsDeactivated: 0,
    pricedCount: priced,
    pendingPriceCount: products.length - priced,
  };
}

export function mockSealedSyncCandidates(params: {
  setId: string;
}): import('@/types/contract').SealedSyncCandidatesResponse {
  const set = mockSets.find((s) => s.id === params.setId);
  if (!set) throw new ApiFixtureNotFound(`CardSet ${params.setId} not found`);
  const setRef = { id: set.id, name: set.name, series: set.series, releaseDate: set.releaseDate };
  const linked = new Set((MOCK_SEALED_GROUPS[params.setId] ?? []).map((g) => g.tcgplayerGroupId));
  return {
    set: setRef,
    candidates: [
      { tcgplayerGroupId: 24010, name: `${set.name} Mega Evolution`, publishedOn: '2026-08-01', alreadyLinked: linked.has(24010), matchScore: 0.92 },
      { tcgplayerGroupId: 24055, name: `${set.name} Promo Blisters`, publishedOn: '2026-07-15', alreadyLinked: linked.has(24055), matchScore: 0.61 },
      { tcgplayerGroupId: 24099, name: 'Scarlet & Violet Promos', publishedOn: '2026-06-10', alreadyLinked: linked.has(24099), matchScore: 0.28 },
    ],
  };
}

export function mockLinkSealedSetGroup(
  setId: string,
  req: import('@/types/contract').SealedSetGroupLinkRequest,
): import('@/types/contract').SealedSetGroupDTO {
  const set = mockSets.find((s) => s.id === setId);
  if (!set) throw new ApiFixtureNotFound(`CardSet ${setId} not found`);
  const groups = MOCK_SEALED_GROUPS[setId] ?? (MOCK_SEALED_GROUPS[setId] = []);
  if (groups.some((g) => g.tcgplayerGroupId === req.tcgplayerGroupId)) {
    throw new ApiFixtureError(409, 'CONFLICT', 'group already linked');
  }
  const created: MockSealedSetGroup = {
    id: `ssg-${setId}-${req.tcgplayerGroupId}`,
    setId,
    tcgplayerGroupId: req.tcgplayerGroupId,
    kind: req.kind,
    label: 'Grupo enlazado',
  };
  groups.push(created);
  return created;
}

// ---- P-20: pestaña «Gradeadas» ----
/** Valor de mercado por carta+grado (PriceReference graded, típicamente MANUAL vía override M2). */
export const mockGradedMarketRefs = new Map<string, { cents: number; capturedDate: string }>([
  ['c-charizard|PSA|9', { cents: 3_260_000, capturedDate: '2026-08-13' }],
]);

export function setMockGradedMarketRef(
  cardId: string,
  company: string,
  grade: string,
  cents: number,
): void {
  mockGradedMarketRefs.set(`${cardId}|${company}|${grade}`, {
    cents,
    capturedDate: new Date().toISOString().slice(0, 10),
  });
}

/**
 * v1.50.2 (INV-D) — espejo del `publishedSlabsForGradeKey` del backend: las piezas **publicadas**
 * (plataforma, `listed`) de ese `(cardId, gradingCompany, gradeValue)` derivado del `gradeKey`.
 * Si hay al menos una, la fila `(cardId,'graded',gradeKey,'normal')` **no es un estimado**: es el
 * precio de mercado real de esas piezas. Un `gradeKey` con otra forma devuelve `[]` (no bloquea:
 * validar la forma es de la ruta, y bloquear por no-parsear daría un 409 engañoso).
 */
export function publishedSlabsForGradeKey(cardId: string, gradeKey: string): { id: string }[] {
  const parts = gradeKey.split(':');
  if (parts.length !== 3 || parts[0] !== 'graded') return [];
  const [, company, gradeValue] = parts;
  if (!company || !gradeValue) return [];
  return mockInventory
    .filter(
      (i) =>
        i.card.id === cardId &&
        i.productType === 'graded' &&
        i.ownerType === 'platform' &&
        i.status === 'listed' &&
        i.gradingCompany === company &&
        i.gradeValue === gradeValue,
    )
    .map((i) => ({ id: i.id }));
}

export function mockGradedInventory(params: {
  q?: string;
  page?: number;
  pageSize?: number;
}): import('@/types/contract').GradedInventoryResponse {
  const pageSize = params.pageSize ?? 20;
  const page = params.page ?? 1;
  const pieces = mockInventory.filter(
    (i) => i.ownerType === 'platform' && i.productType === 'graded',
  );
  const byGroup = new Map<string, InventoryItemDTO[]>();
  for (const p of pieces) {
    const key = `${p.card.id}|${p.gradingCompany ?? ''}|${p.gradeValue ?? ''}`;
    const arr = byGroup.get(key) ?? [];
    arr.push(p);
    byGroup.set(key, arr);
  }
  let data = [...byGroup.values()].map((items) => {
    const first = items[0];
    const refKey = `${first.card.id}|${first.gradingCompany}|${first.gradeValue}`;
    const ref = mockGradedMarketRefs.get(refKey);
    const costs = items.map((i) => i.acquisitionCostCents).filter((c): c is number => c != null);
    return {
      cardId: first.card.id,
      card: {
        name: first.card.name,
        number: first.card.number,
        setName: first.card.setName,
        imageSmallUrl: first.card.imageSmallUrl,
      },
      gradingCompany: first.gradingCompany!,
      gradeValue: first.gradeValue ?? '',
      count: items.length,
      marketReferenceMxnCents: ref?.cents ?? null,
      ...(ref ? { capturedDate: ref.capturedDate } : {}),
      totalCostCents: costs.length > 0 ? costs.reduce((a, b) => a + b, 0) : null,
    };
  });
  if (params.q) {
    const q = params.q.toLowerCase();
    data = data.filter((g) => g.card.name.toLowerCase().includes(q));
  }
  const total = data.length;
  const start = (page - 1) * pageSize;
  return { data: data.slice(start, start + pageSize), page, pageSize, total };
}

/**
 * MOCK del diagnóstico de curaduría (`GET /admin/pricing/graded-estimates/preview?cardId=`).
 * Reproduce el ORDEN de evaluación del servidor —dial maestro → grupo raw publicado → hay cifras →
 * frescura → coherencia de magnitud → escalón → margen— para que el `reason` que ve el operador sea
 * el mismo que daría el backend. **No calcula nada que viaje al cliente**: esta respuesta es
 * `super_admin` y se queda en el back-office (SEC-A1).
 *
 * Money-safe: todo monto no resoluble queda `null`, nunca 0.
 */
export function mockGradedEstimatePreview(
  cardId: string,
): import('@/types/contract').GradedEstimatePreviewResponse {
  const card = mockCards.find((c) => c.id === cardId);
  if (!card) throw new ApiFixtureNotFound('card not found');
  const cfg: GradedEstimateConfigDTO = {
    ...mockGradedEstimateConfig,
    enabled: mockSettings.gradingHookEnabled === 'on',
    gradingCostTiers: mockGradedEstimateConfig.gradingCostTiers.map((t) => ({ ...t })),
  };
  const estimates = mockGradedEstimatesByCardId[cardId] ?? [];
  const centsOf = (grade: string): number | null =>
    estimates.find((e) => e.gradeValue === grade)?.estimate.referenceMxnCents ?? null;
  const capturedDate =
    estimates.map((e) => e.estimate.capturedDate).filter((d): d is string => !!d).sort()[0] ?? null;
  const publishedSlabGrades = [
    ...new Set(
      mockInventory
        .filter(
          (i) =>
            i.card.id === cardId &&
            i.productType === 'graded' &&
            i.ownerType === 'platform' &&
            i.status === 'listed' &&
            i.gradeValue,
        )
        .map((i) => i.gradeValue as string),
    ),
  ];
  const ageDays = capturedDate
    ? Math.floor((Date.now() - new Date(capturedDate).getTime()) / 86_400_000)
    : null;

  const groups = groupMockListings(mockListings)
    .filter((g) => g.card.id === cardId && g.productType === 'raw')
    .map((g): import('@/types/contract').GradedEstimatePreviewDTO => {
      const psa10 = centsOf('10');
      const psa9 = centsOf('9');
      const tier =
        psa10 != null
          ? cfg.gradingCostTiers.find(
              (t) => psa10 >= t.minValueMxnCents && (t.maxValueMxnCents === null || psa10 < t.maxValueMxnCents),
            ) ?? null
          : null;
      const cost = tier?.costMxnCents ?? null;
      /*
       * ⭐ **El gate compara contra `L`, NO contra el exhibido** (§M10-IVA.3: *«en `/admin/*` viajan
       * AMBAS»*). `psa10MxnCents` es una referencia de **mercado**, que es **neta**; medirla contra
       * `displayPriceCents` —que lleva el IVA dentro— movería el umbral de ROI un 16 % y el gancho
       * dejaría de promocionar cartas que sí califican. Es la clase de defecto que el criterio 191
       * persigue: *dos convenciones mezcladas comparan mal*.
       */
      const listPriceCents = mockListPriceCents(g.representativeInventoryItemId) ?? g.displayPriceCents;
      const threshold =
        cost != null ? Math.ceil((listPriceCents + cost) * (1 + cfg.minUpsidePct / 100)) : null;
      const maxAllowed = Math.round(listPriceCents * cfg.maxRawMultiple);
      // El override MANUAL no decae cuando `manualFreshnessDays === null` (v1.50.2): en el fixture
      // todas las cifras son manuales, así que la prueba de frescura solo aplica si hay ventana.
      const stale =
        cfg.manualFreshnessDays != null && ageDays != null ? ageDays > cfg.manualFreshnessDays : false;
      const reason: import('@/types/contract').GradedEstimatePreviewReason | undefined = !cfg.enabled
        ? 'FEATURE_OFF'
        : psa10 == null
          ? 'NO_PSA10'
          : psa9 == null
            ? 'NO_PSA9'
            : stale
              ? 'STALE'
              : publishedSlabGrades.length > 0
                ? 'SLAB_PUBLISHED'
                : psa10 <= listPriceCents
                  ? 'NOT_ABOVE_RAW'
                  : psa10 > maxAllowed
                    ? 'ABOVE_MAX_MULTIPLE'
                    : psa10 < psa9
                      ? 'GRADE_ORDER_INVERTED'
                      : cost == null
                        ? 'NO_COST_TIER'
                        : threshold != null && psa9 < threshold
                          ? 'BELOW_MIN_UPSIDE'
                          : undefined;
      return {
        representativeInventoryItemId: g.representativeInventoryItemId,
        finish: g.finish,
        salePriceCents: listPriceCents,
        psa10MxnCents: psa10,
        psa9MxnCents: psa9,
        capturedDate,
        stale,
        gradingCostTier: tier ? { ...tier } : null,
        gradingCostMxnCents: cost,
        thresholdMxnCents: threshold,
        netUpsidePsa9MxnCents: psa9 != null && cost != null ? psa9 - listPriceCents - cost : null,
        maxAllowedPsa10MxnCents: maxAllowed,
        publishedSlabGrades,
        // v1.50.3-c: en el fixture TODA cifra del gancho es un override manual (la fase 2 del
        // ingest no está encendida), así que `isManual` es true siempre que haya fila. Sin fila no
        // hay origen que declarar y se emite `false` (no `null`: el contrato lo tipa booleano).
        isManual: estimates.length > 0,
        eligible: reason === undefined,
        ...(reason ? { reason } : {}),
      };
    });
  return { cardId, enabled: cfg.enabled, config: cfg, groups };
}

/**
 * MOCK de la LISTA DE REVISIÓN (`GET /admin/pricing/graded-estimates/review`, v1.50.3).
 *
 * **Misma doctrina que `mockGradingShowcaseCardIds`:** el fixture reproduce **el veredicto que el
 * servidor ya resolvió**, no su cálculo. El barrido real recorre todas las cartas con fila de
 * estimado y aplica la MISMA función pura que el `preview`; aquí se sirven filas fijas que cubren
 * los estados que la UI tiene que saber pintar:
 *  - `NOT_ABOVE_RAW` — el **error de unidades** (USD capturado como MXN): el PSA 10 queda ~19×
 *    **BAJO** el raw, así que el múltiplo máximo no lo ve; lo caza la cota inferior.
 *  - `GRADE_ORDER_INVERTED` — las dos filas capturadas **cruzadas**.
 *  - `SLAB_PUBLISHED` — **opt-in**: `c-charizard` tiene de verdad una PSA 9 publicada en estas
 *    fixtures, así que su fila de estimado es, literalmente, el precio de esa pieza (INV-D). Es
 *    también la única carta del fixture que produce el **`409` del borrado**, y debe producirlo.
 *  - `STALE` (v1.50.3-c) — **opt-in**: la cifra existió y caducó. Dos filas, porque los remedios
 *    son opuestos según `isManual` (manual ⇒ recapturar o **retirar**; automática ⇒ mirar el ingest).
 *
 * **El array es MUTABLE a propósito** (`deleteMockGradedEstimate` lo edita): retirar una cifra tiene
 * que hacer desaparecer su fila de la lista, igual que en el backend, o el flujo «encontrarla y
 * descartarla» no sería verificable de punta a punta.
 *
 * Las cartas elegidas **no** están en `mockGradedEstimatesByCardId` a propósito: ese mapa es la
 * proyección que el STOREFRONT lee, y mezclar ahí cifras rotas cambiaría lo que el gancho pinta en
 * las tres superficies —que es justo lo que los E2E del gancho fijan—.
 */
const mockReviewRows: import('@/types/contract').GradedEstimateReviewItemDTO[] = [
  {
    cardId: 'c-latias-sir',
    cardName: 'Latias ex',
    setName: 'Surging Sparks',
    number: '186',
    representativeInventoryItemId: 'inv-rev-1',
    finish: 'normal',
    salePriceCents: 128_000,
    // MX$60 «PSA 10» = USD 60 capturado como pesos. Por debajo del raw ⇒ dato roto, no oportunidad.
    psa10MxnCents: 6_000,
    psa9MxnCents: 4_000,
    capturedDate: '2026-08-20',
    stale: false,
    gradingCostTier: { minValueMxnCents: 0, maxValueMxnCents: 200_000, costMxnCents: 70_000 },
    gradingCostMxnCents: 70_000,
    thresholdMxnCents: 257_400,
    netUpsidePsa9MxnCents: null,
    maxAllowedPsa10MxnCents: 12_800_000,
    publishedSlabGrades: [],
    isManual: true,
    eligible: false,
    reason: 'NOT_ABOVE_RAW',
  },
  {
    cardId: 'c-latias-sir',
    cardName: 'Latias ex',
    setName: 'Surging Sparks',
    number: '186',
    representativeInventoryItemId: 'inv-rev-2',
    finish: 'reverse_holo',
    salePriceCents: 132_000,
    psa10MxnCents: 400_000,
    // El 9 vale más que el 10: las dos filas se capturaron cruzadas.
    psa9MxnCents: 690_000,
    capturedDate: '2026-08-21',
    stale: false,
    gradingCostTier: { minValueMxnCents: 200_000, maxValueMxnCents: 500_000, costMxnCents: 110_000 },
    gradingCostMxnCents: 110_000,
    thresholdMxnCents: 314_600,
    netUpsidePsa9MxnCents: 448_000,
    maxAllowedPsa10MxnCents: 13_200_000,
    publishedSlabGrades: [],
    isManual: true,
    eligible: false,
    reason: 'GRADE_ORDER_INVERTED',
  },
  {
    cardId: 'c-charizard',
    cardName: 'Charizard',
    setName: 'Base Set',
    number: '4',
    representativeInventoryItemId: 'inv-rev-3',
    finish: 'normal',
    salePriceCents: 4_850_000,
    psa10MxnCents: 9_800_000,
    psa9MxnCents: 3_260_000,
    capturedDate: '2026-08-19',
    stale: false,
    gradingCostTier: { minValueMxnCents: 5_000_000, maxValueMxnCents: null, costMxnCents: 1_200_000 },
    gradingCostMxnCents: 1_200_000,
    thresholdMxnCents: 7_865_000,
    netUpsidePsa9MxnCents: null,
    maxAllowedPsa10MxnCents: 485_000_000,
    publishedSlabGrades: ['9'],
    isManual: true,
    eligible: false,
    reason: 'SLAB_PUBLISHED',
  },
  // ── v1.50.3-c/-d · las dos filas CADUCADAS. Son opt-in (`?reason=STALE`) y existen aquí porque
  // son el caso central del borrado: la cifra ya no se publica en ninguna superficie, PERO sigue en
  // la tabla. Sin poder enumerarlas y retirarlas, el único gesto disponible sería capturar otra
  // cifra indeseada. `isManual` separa los dos remedios, que son OPUESTOS.
  {
    // MANUAL rancia: la afirmación del dueño expiró ⇒ recapturar o RETIRAR. Es la fila que el
    // botón «Retirar» existe para poder descartar.
    cardId: 'c-zapdos',
    cardName: 'Zapdos',
    setName: 'Base Set',
    number: '16',
    representativeInventoryItemId: 'inv-rev-4',
    finish: 'holofoil',
    salePriceCents: 210_000,
    psa10MxnCents: 1_600_000,
    psa9MxnCents: 640_000,
    capturedDate: '2026-06-02',
    stale: true,
    gradingCostTier: { minValueMxnCents: 1_000_000, maxValueMxnCents: 2_000_000, costMxnCents: 300_000 },
    gradingCostMxnCents: 300_000,
    thresholdMxnCents: 663_000,
    netUpsidePsa9MxnCents: 130_000,
    maxAllowedPsa10MxnCents: 21_000_000,
    publishedSlabGrades: [],
    isManual: true,
    eligible: false,
    reason: 'STALE',
  },
  {
    // AUTOMÁTICA rancia: el feed dejó de cubrir esa carta ⇒ el remedio es MIRAR EL INGEST, no la
    // carta. Se lista igual, pero el copy no manda a borrar: borrar aquí no arregla el proveedor.
    cardId: 'c-machamp',
    cardName: 'Machamp',
    setName: 'Base Set',
    number: '8',
    representativeInventoryItemId: 'inv-rev-5',
    finish: 'normal',
    salePriceCents: 46_000,
    psa10MxnCents: 380_000,
    psa9MxnCents: 152_000,
    capturedDate: '2026-05-18',
    stale: true,
    gradingCostTier: { minValueMxnCents: 200_000, maxValueMxnCents: 500_000, costMxnCents: 110_000 },
    gradingCostMxnCents: 110_000,
    thresholdMxnCents: 202_800,
    netUpsidePsa9MxnCents: -4_000,
    maxAllowedPsa10MxnCents: 4_600_000,
    publishedSlabGrades: [],
    isManual: false,
    eligible: false,
    reason: 'STALE',
  },
];

export function mockGradedEstimateReview(filters: {
  reason?: import('@/types/contract').GradedEstimateReviewReason[];
  page?: number;
  pageSize?: number;
}): import('@/types/contract').GradedEstimateReviewResponse {
  const reasons =
    filters.reason && filters.reason.length > 0
      ? filters.reason
      : // Default del contrato: SOLO los tres de coherencia (SLAB_PUBLISHED es opt-in).
        (['NOT_ABOVE_RAW', 'ABOVE_MAX_MULTIPLE', 'GRADE_ORDER_INVERTED'] as const);
  const filtered = mockReviewRows.filter(
    (r) => r.reason !== undefined && (reasons as readonly string[]).includes(r.reason),
  );
  // Orden determinista del contrato (paginación estable), v1.50.3-c: reason → capturedDate asc con
  // los `null` AL FINAL → cardId → representante. La fecha se intercala para que con
  // `?reason=STALE` lo más vencido vaya primero; una fila SIN fecha no es «la más vieja», y
  // encabezar con ella empujaría lo accionable fuera de la primera página.
  filtered.sort(
    (a, b) =>
      (a.reason ?? '').localeCompare(b.reason ?? '') ||
      (a.capturedDate === b.capturedDate
        ? 0
        : a.capturedDate === null
          ? 1
          : b.capturedDate === null
            ? -1
            : a.capturedDate.localeCompare(b.capturedDate)) ||
      a.cardId.localeCompare(b.cardId) ||
      a.representativeInventoryItemId.localeCompare(b.representativeInventoryItemId),
  );
  const pageSize = filters.pageSize ?? 25;
  const page = filters.page ?? 1;
  const start = (page - 1) * pageSize;
  return {
    data: filtered.slice(start, start + pageSize),
    page,
    pageSize,
    total: filtered.length,
    // La lista evalúa AUNQUE el dial esté apagado (para poder limpiar antes de encender).
    enabled: mockSettings.gradingHookEnabled === 'on',
    scannedCards: new Set(Object.keys(mockGradedEstimatesByCardId).concat(mockReviewRows.map((r) => r.cardId))).size,
    truncated: false,
    noFinishSplit: 2,
  };
}

/**
 * MOCK del BORRADO del estimado (`DELETE /admin/pricing/graded-estimates/:cardId/:gradeValue`,
 * §M2 v1.50.3-d). Replica **las tres reglas que la UI tiene que poder ejercitar de punta a punta**
 * —Playwright corre en modo mocks, así que sin esto el flujo «encontrarla y retirarla» sería
 * inverificable—:
 *
 *  1. **Grado fuera de `grades` ⇒ `400`.** Una ruta destructiva no acepta claves arbitrarias.
 *  2. **Slab publicado de ese grado ⇒ `409 GRADED_ESTIMATE_SLAB_PUBLISHED`**, la MISMA guarda INV-D
 *     que la escritura y con los mismos `details`. Con el slab publicado esa fila ya no es un
 *     estimado: es la referencia de mercado de una pieza física, y borrarla la dejaría sin sustento
 *     de precio. **Debe** disparar.
 *  3. **Nada que borrar ⇒ `404`**, nunca un `200` silencioso: responder éxito sin haber hecho nada
 *     le haría creer al operador que limpió algo que no limpió.
 *
 * **Divergencia declarada del mock:** el backend borra **todas** las filas de la clave —cualquiera
 * que sea su `capturedDate`— y puede devolver `deletedCount > 1`; el fixture guarda **una sola
 * proyección por (carta, grado)**, así que aquí `deletedCount` es 1. La UI **no** puede asumir 1:
 * pinta el número que venga.
 */
export function deleteMockGradedEstimate(
  cardId: string,
  gradeValue: string,
  finish: Finish = 'normal',
): import('@/types/contract').GradedEstimateDeleteResponse {
  if (!mockGradedEstimateConfig.grades.includes(gradeValue)) {
    throw new ApiFixtureError(
      400,
      'VALIDATION_ERROR',
      `gradeValue "${gradeValue}" no está en los grados que gobierna el gancho.`,
    );
  }
  const gradeKey = `graded:PSA:${gradeValue}`;
  const slabs = publishedSlabsForGradeKey(cardId, gradeKey);
  if (slabs.length > 0) {
    throw new ApiFixtureError(
      409,
      'GRADED_ESTIMATE_SLAB_PUBLISHED',
      `No se puede retirar el estimado PSA ${gradeValue} de esta carta: hay ${slabs.length} ` +
        `slab(s) PSA ${gradeValue} publicado(s).`,
      {
        cardId,
        gradeKey,
        publishedSlabCount: slabs.length,
        inventoryItemIds: slabs.map((i) => i.id),
      },
    );
  }

  // La clave canónica es (carta, grado): una sola fila lógica, aunque la lean dos proyecciones del
  // fixture (la del storefront y la de la lista de revisión) y aunque la lista la muestre una vez
  // por grupo raw. Por eso el conteo NO se acumula por proyección ni por fila pintada.
  const field = gradeValue === '10' ? 'psa10MxnCents' : gradeValue === '9' ? 'psa9MxnCents' : null;
  const storefront = mockGradedEstimatesByCardId[cardId] ?? [];
  const inStorefront = storefront.some((e) => e.gradeValue === gradeValue && e.finish === finish);
  const inReview =
    field !== null && mockReviewRows.some((r) => r.cardId === cardId && r.finish === finish && r[field] !== null);
  if (!inStorefront && !inReview) {
    throw new ApiFixtureNotFound(`no hay estimado PSA ${gradeValue} para ${cardId}`);
  }

  if (inStorefront) {
    mockGradedEstimatesByCardId[cardId] = storefront.filter(
      (e) => !(e.gradeValue === gradeValue && e.finish === finish),
    );
  }
  if (field !== null) {
    for (const r of mockReviewRows) if (r.cardId === cardId && r.finish === finish) r[field] = null;
    // Sin la cifra, el motivo de esas filas pasa a ser `NO_PSA10`/`NO_PSA9` — AUSENCIA de dato, que
    // esta lista no enumera (⇒ `400` si se pidiera). Así que la fila desaparece del listado, que es
    // exactamente lo que el operador debe ver tras retirar el dato.
    for (let i = mockReviewRows.length - 1; i >= 0; i--) {
      const r = mockReviewRows[i];
      if (r.cardId === cardId && r.finish === finish && (r.psa10MxnCents === null || r.psa9MxnCents === null)) {
        mockReviewRows.splice(i, 1);
      }
    }
  }
  return { cardId, gradeValue, finish, deletedCount: 1 };
}

/**
 * MOCK §MIV.3 (v1.90⟨miv⟩) — tendencia del sellado `inv-1008` (Surging Sparks Booster Box). Las cifras con
 * IVA van **ESCRITAS** (`M + round(M × 16 / 100)` hecho a mano, tasa de fábrica del simulador), no
 * calculadas: la cuenta es del servidor. Termina en el mercado de la ficha (305,000 neto ⇒ 353,800 con
 * IVA), así que la cifra grande coincide con «Valor de mercado» de la ficha simulada (criterio 861).
 * `5d` = los últimos 5 puntos; el resto de rangos, los 8 (el simulador no fabrica años de historia).
 */
const MOCK_SEALED_TREND_POINTS: SealedValuePointDTO[] = [
  { date: '2026-08-07', valueMxnCents: 296000, displayValueMxnCents: 343360, pricedCardCount: 1 },
  { date: '2026-08-08', valueMxnCents: 298500, displayValueMxnCents: 346260, pricedCardCount: 1 },
  { date: '2026-08-09', valueMxnCents: 297000, displayValueMxnCents: 344520, pricedCardCount: 1 },
  { date: '2026-08-10', valueMxnCents: 300000, displayValueMxnCents: 348000, pricedCardCount: 1 },
  { date: '2026-08-11', valueMxnCents: 301500, displayValueMxnCents: 349740, pricedCardCount: 1 },
  { date: '2026-08-12', valueMxnCents: 300500, displayValueMxnCents: 348580, pricedCardCount: 1 },
  { date: '2026-08-13', valueMxnCents: 303000, displayValueMxnCents: 351480, pricedCardCount: 1 },
  { date: '2026-08-14', valueMxnCents: 305000, displayValueMxnCents: 353800, pricedCardCount: 1 },
];

export function generateSealedValueHistory(range: SetValueRange): SealedValueHistoryResponse {
  const product = { inventoryItemId: 'inv-1008', name: SEALED_BOX.name };
  if (range === '5d') {
    return {
      product,
      range,
      points: MOCK_SEALED_TREND_POINTS.slice(-5).map((p) => ({ ...p })),
      // 300,000 → 305,000 neto; 348,000 → 353,800 con IVA. Escrito.
      change: { absMxnCents: 5000, pct: 1.67, direction: 'up', displayAbsMxnCents: 5800 },
    };
  }
  return {
    product,
    range,
    points: MOCK_SEALED_TREND_POINTS.map((p) => ({ ...p })),
    // 296,000 → 305,000 neto; 343,360 → 353,800 con IVA. Escrito.
    change: { absMxnCents: 9000, pct: 3.04, direction: 'up', displayAbsMxnCents: 10440 },
  };
}

// ---------------------------------------------------------------------------------------------
// MOCK · LA MESA DE DECISIÓN (contrato §M5 · GET /admin/buylist/:id/decision-table)
// ---------------------------------------------------------------------------------------------

/** Diales vigentes que el servidor falso reparte. Espejan `SettingKey` del backend. */
const MOCK_SHIPPING_FEE_CENTS = 18000;
const MOCK_MINIMUM_OFFER_NET_CENTS = 20000;
const MOCK_OPERATOR_CAP_CENTS = 150000;
const MOCK_VARIANT_POSITION_CAP = 10;

/**
 * Posiciones sembradas por carta. La tercera fila es **deliberada**: `null` significa
 * **«no se pudo contar»**, NO cero — es el caso de §23.7, el que la pantalla existe para no
 * confundir con un cero real. La segunda es **un cero REAL** (`stock: 0` con la tira completa),
 * que es exactamente el contraste que demuestra que el diseño funciona.
 */
const MOCK_POSITIONS: Record<
  string,
  { stock: number; verifying: number; inTransit: number; committed: number } | null
> = {
  'c-charizard': { stock: 5, verifying: 1, inTransit: 1, committed: 2 },
  'c-pikachu': { stock: 0, verifying: 0, inTransit: 0, committed: 0 },
  'c-eevee': null,
};

/**
 * Campos BUYLIST-MESA del mock (anexo API_CONTRACT_BUYLIST_MESA.md). Es un servidor FALSO: ejercita los cuatro chips
 * y la nota `sinceQuote` sembrando por posición de la línea (el cálculo real vive en backend).
 */
function mockMesaFields(
  item: SellItemDTO,
  index: number,
  derived: number | null,
  pending: boolean,
): Pick<
  BuylistDecisionLineDTO,
  'marketMxnCents' | 'standardOfferCents' | 'standardPctBp' | 'standardKind' | 'adjustment' | 'sinceQuote'
> {
  if (pending || derived == null) {
    return { marketMxnCents: null, standardOfferCents: null, standardPctBp: null, standardKind: null, adjustment: null, sinceQuote: null };
  }
  const quoted = item.quotedPriceCents ?? derived;
  // Siembra: la 2.ª línea sube (bounty), la 3.ª baja (precio fijado a mano); el resto es estándar.
  const delta = index % 4 === 1 ? Math.round(derived * 0.1) : index % 4 === 2 ? -Math.round(derived * 0.2) : 0;
  const standard = derived - delta;
  const market = Math.round(standard / 0.7);
  return {
    marketMxnCents: market,
    standardOfferCents: standard,
    standardPctBp: Math.round((standard * 10000) / market),
    standardKind: 'curve',
    adjustment:
      delta === 0
        ? null
        : delta > 0
          ? { deltaCents: delta, reasonCode: 'BOUNTY', reasonText: 'Hay un bounty que la busca.' }
          : { deltaCents: delta, reasonCode: 'MANUAL_OVERRIDE', reasonText: 'Precio fijado por el equipo: la carta se vende lento.' },
    sinceQuote:
      quoted !== derived
        ? {
            quotedCents: quoted,
            deltaCents: derived - quoted,
            reasonCode: derived - quoted > 0 ? 'MARKET_UP' : 'MARKET_DOWN',
            reasonText: '',
          }
        : null,
  };
}

function mockDecisionLine(item: SellItemDTO, index: number): BuylistDecisionLineDTO {
  const raw = MOCK_POSITIONS[item.card.id];
  const unavailable = raw === null;
  const position = raw
    ? { ...raw, total: raw.stock + raw.verifying + raw.inTransit + raw.committed }
    : null;
  // La curva VIGENTE: el mock la simula sobre el cotizado, que es lo que el backend NO hereda.
  const pending = item.itemStatus === 'precio_pendiente' || item.quotedPriceCents == null;
  const derived = pending ? null : Math.round((item.quotedPriceCents ?? 0) * 0.93);
  return {
    itemId: item.id,
    card: item.card,
    productType: item.productType,
    finish: item.finish,
    cardProductId: item.productId ?? null,
    quotedPriceCents: item.quotedPriceCents ?? null,
    derivedPriceCents: derived,
    priceBasis: pending ? 'pending' : 'market',
    // El PAR discrimina: sin precio y con motivo ⇒ el mercado se consultó y no dio nada.
    pendingReason: pending ? 'no_market' : null,
    position,
    ...mockMesaFields(item, index, derived, pending),
    ...(unavailable ? { positionUnavailable: true } : {}),
    // ⚠️ Sin conteo NO se infiere veredicto: `none`, y la UI pinta «sin sugerencia».
    suggestion: unavailable
      ? { verdict: 'none', rule: null, thresholdQty: null, bountyActive: false }
      : {
          verdict:
            (position?.total ?? 0) >= MOCK_VARIANT_POSITION_CAP ? 'do_not_buy' : 'buy',
          rule: 'variant_cap',
          thresholdQty: MOCK_VARIANT_POSITION_CAP,
          bountyActive: false,
          ...(mockVariantPricing(item.card.id, item.finish).bounty?.paused ? { bountyPaused: true } : {}),
        },
  };
}

/**
 * Proyección del servidor falso de la mesa. ⚠️ `buyableGrossCents` es **la selección POR DEFECTO**
 * —Σ de las líneas con `derivedPriceCents != null`—, no una selección recibida: este endpoint es un
 * `GET` sin cuerpo. Una línea sin precio derivable **aporta 0 y nace desmarcada**.
 */
export function mockDecisionTable(id: string): BuylistDecisionTableDTO {
  const row = mockAdminBuylist.find((r) => r.id === id);
  if (!row) throw new ApiFixtureNotFound('Sell request not found');
  const lines = row.items.map((it, i) => mockDecisionLine(it, i));
  const buyableGrossCents = lines.reduce((sum, l) => sum + (l.derivedPriceCents ?? 0), 0);
  const netCents = Math.max(0, buyableGrossCents - MOCK_SHIPPING_FEE_CENTS);
  // §BUYLIST-FLUJO F1c: `readonly` desde `ofertada` (todo lo que ya salió del ciclo de oferta); `edit` solo en `cotizada`.
  const readonlyMesa = row.status !== 'cotizada';
  return {
    sellRequestId: row.id,
    mode: readonlyMesa ? 'readonly' : 'edit',
    status: row.status,
    seller: row.seller,
    quotedTotalCents: row.quotedTotalCents,
    lines: lines.map((l, i) => {
      const it = row.items[i];
      return it?.offeredPriceCents != null
        ? { ...l, offered: { priceCents: it.offeredPriceCents, derivedAtOfferCents: null, marketAtOfferCents: l.marketMxnCents ?? null, overrideReason: null } }
        : { ...l, offered: null };
    }),
    totals: {
      buyableGrossCents,
      shippingFeeCents: MOCK_SHIPPING_FEE_CENTS,
      netCents,
      minimumOfferNetCents: MOCK_MINIMUM_OFFER_NET_CENTS,
      requiredGrossCents: MOCK_MINIMUM_OFFER_NET_CENTS + MOCK_SHIPPING_FEE_CENTS,
      netBelowMinimum: netCents < MOCK_MINIMUM_OFFER_NET_CENTS,
    },
    operatorCapCents: MOCK_OPERATOR_CAP_CENTS,
    requiresAuthorization: buyableGrossCents > MOCK_OPERATOR_CAP_CENTS,
    pickupAddressMissing: false,
  };
}

/**
 * MOCK de `POST /admin/buylist/:id/offer`. Replica **la secuencia normativa** del contrato en su
 * orden —`OFFER_LINES_MISMATCH` → precio por línea → piso de neto → tope—, porque **el orden es la
 * norma**: si el tope fuera antes que el piso, una oferta inofertable entraría a la cola de
 * autorización y el súper-admin se toparía con el `422` al autorizarla.
 */
export function mockEmitOffer(
  id: string,
  lines: BuylistOfferLineInput[],
): BuylistOfferResultDTO {
  const row = mockAdminBuylist.find((r) => r.id === id);
  if (!row) throw new ApiFixtureNotFound('Sell request not found');
  const table = mockDecisionTable(id);

  const known = new Set(table.lines.map((l) => l.itemId));
  const sent = new Set(lines.map((l) => l.itemId));
  const missingItemIds = [...known].filter((x) => !sent.has(x));
  const unknownItemIds = [...sent].filter((x) => !known.has(x));
  if (missingItemIds.length || unknownItemIds.length) {
    throw new ApiFixtureError(422, 'OFFER_LINES_MISMATCH', 'lines must cover exactly the request items', {
      missingItemIds,
      unknownItemIds,
    });
  }

  let grossCents = 0;
  const notPriceable: string[] = [];
  const needReason: string[] = [];
  for (const line of lines) {
    if (line.decision === 'skip') continue;
    const table_line = table.lines.find((l) => l.itemId === line.itemId)!;
    const derived = table_line.derivedPriceCents;
    const amount = line.overridePriceCents ?? derived;
    if (amount == null) {
      notPriceable.push(line.itemId);
      continue;
    }
    // ⚠️ Mandar EXACTAMENTE el derivado NO es override: no pide motivo (v1.51.12).
    if (amount !== derived && !(line.overrideReason ?? '').trim()) needReason.push(line.itemId);
    grossCents += amount;
  }
  if (notPriceable.length) {
    throw new ApiFixtureError(422, 'OFFER_LINE_NOT_PRICEABLE', 'a buy line has no resolvable amount', {
      itemIds: notPriceable,
    });
  }
  if (needReason.length) {
    throw new ApiFixtureError(422, 'OVERRIDE_REASON_REQUIRED', 'override requires a reason', {
      itemIds: needReason,
    });
  }

  const shippingFeeCents = MOCK_SHIPPING_FEE_CENTS;
  const netCents = Math.max(0, grossCents - shippingFeeCents);
  // El piso va ANTES del tope: nada inofertable llega a la cola de autorización.
  if (netCents < MOCK_MINIMUM_OFFER_NET_CENTS) {
    const requiredGrossCents = MOCK_MINIMUM_OFFER_NET_CENTS + shippingFeeCents;
    throw new ApiFixtureError(422, 'OFFER_NET_BELOW_MINIMUM', 'offer net is below the minimum', {
      grossCents,
      shippingFeeCents,
      netCents,
      minimumNetCents: MOCK_MINIMUM_OFFER_NET_CENTS,
      requiredGrossCents,
      grossShortfallCents: requiredGrossCents - grossCents,
    });
  }

  // El tope es INCLUSIVO: exactamente el tope sale sola.
  const needsAuth = grossCents > MOCK_OPERATOR_CAP_CENTS;
  row.status = needsAuth ? 'cotizada' : 'ofertada';
  return {
    sellRequestId: id,
    status: row.status,
    offerState: needsAuth ? 'pending_authorization' : 'sent',
    offerSentAt: needsAuth ? null : new Date().toISOString(),
    offerGrossCents: grossCents,
    offerShippingFeeCents: shippingFeeCents,
    offerNetCents: netCents,
    offerAcceptDeadlineAt: needsAuth ? null : MOCK_OFFER_DEADLINE,
    requiresAuthorization: needsAuth,
    items: row.items,
  };
}

// ---------------------------------------------------------------------------------------------
// MOCK · GUÍA, CONFIRMACIÓN Y LAS CUATRO COLAS DEL CICLO (contrato §M5)
// ---------------------------------------------------------------------------------------------

/** Dial del plazo de envío. Vive del lado del SERVIDOR falso, nunca en una pantalla. */
const MOCK_SHIP_DEADLINE_DAYS = 3;

/**
 * MOCK de `POST …/guide`. ⚠️ **NO mueve el estado** — la solicitud sigue `aceptada`. Congela
 * `shipDeadlineAt` **solo cuando está en `null`**: re-capturar para corregir un typo **no mueve una
 * fecha ya comunicada** (criterio 157), y dejarla en `null` para siempre sería una solicitud que
 * nunca puede expirar (v1.51.4).
 */
export function mockCaptureGuide(
  id: string,
  input: { carrier: string; trackingNumber: string },
): BuylistGuideResultDTO {
  const row = mockAdminBuylist.find((r) => r.id === id);
  if (!row) throw new ApiFixtureNotFound('Sell request not found');
  if (row.status !== 'aceptada') {
    throw new ApiFixtureError(409, 'GUIDE_NOT_ALLOWED', 'the guide is bought on acceptance', {
      status: row.status,
    });
  }
  const guideSentAt = new Date().toISOString();
  row.shipmentCarrier = input.carrier;
  row.shipmentTrackingNumber = input.trackingNumber;
  row.guideSentAt = guideSentAt;
  row.shipDeadlineAt =
    row.shipDeadlineAt ??
    new Date(Date.now() + MOCK_SHIP_DEADLINE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  return {
    sellRequestId: id,
    status: row.status,
    shipmentCarrier: row.shipmentCarrier ?? null,
    shipmentTrackingNumber: row.shipmentTrackingNumber ?? null,
    guideSentAt,
    shipDeadlineAt: row.shipDeadlineAt ?? null,
  };
}

/**
 * MOCK de `POST …/confirm-shipment` — **lo único que mueve a `en_transito`**.
 * ⚠️ `guideSentAt` **NO es precondición**: si el paquete llegó sin que hubiéramos capturado guía,
 * negar la confirmación **no devuelve el paquete**. Fail-visible, no fail-blocking.
 */
export function mockConfirmShipment(
  id: string,
  input: { guideActualCostCents?: number },
): BuylistShipmentConfirmResultDTO {
  const row = mockAdminBuylist.find((r) => r.id === id);
  if (!row) throw new ApiFixtureNotFound('Sell request not found');
  if (row.status !== 'aceptada') {
    throw new ApiFixtureError(409, 'NOT_ACCEPTED', 'only an accepted request can be confirmed', {
      status: row.status,
    });
  }
  row.status = 'en_transito';
  return {
    sellRequestId: id,
    status: 'en_transito',
    shipmentConfirmedAt: new Date().toISOString(),
    shipmentConfirmedBy: 'admin@tcghunt.mx',
    guideActualCostCents: input.guideActualCostCents ?? null,
  };
}

/** MOCK de `POST …/offer/authorize`: autoriza LO GUARDADO y el correo sale. */
export function mockAuthorizeOffer(id: string): BuylistOfferResultDTO {
  const row = mockAdminBuylist.find((r) => r.id === id);
  if (!row) throw new ApiFixtureNotFound('Sell request not found');
  row.status = 'ofertada';
  return {
    sellRequestId: id,
    status: 'ofertada',
    offerState: 'sent',
    offerSentAt: new Date().toISOString(),
    offerGrossCents: 200000,
    offerShippingFeeCents: MOCK_SHIPPING_FEE_CENTS,
    offerNetCents: 182000,
    offerAcceptDeadlineAt: MOCK_OFFER_DEADLINE,
    requiresAuthorization: false,
    items: row.items,
  };
}

/**
 * MOCK de `POST …/guide/cancellation-done`. Es **la única salida** de su cola: la fila se retira
 * aquí y en ningún otro sitio.
 */
export function mockGuideCancellationDone(
  id: string,
  _input: { note?: string; guideActualCostCents?: number },
): { sellRequestId: string; guideCancellationDoneAt: string } {
  const idx = mockPendingGuideCancellationRows.findIndex((r) => r.sellRequestId === id);
  if (idx === -1) {
    throw new ApiFixtureError(409, 'NO_PENDING_GUIDE_CANCELLATION', 'no pending cancellation');
  }
  mockPendingGuideCancellationRows.splice(idx, 1);
  return { sellRequestId: id, guideCancellationDoneAt: new Date().toISOString() };
}

const MOCK_SELLER: AdminSellerRef = {
  id: 'u-777',
  name: 'Ash Ketchum',
  email: 'ash@example.com',
};

/**
 * Instante que cae, **sin ambigüedad**, en el día `offsetDays` respecto de HOY en
 * `America/Mexico_City`.
 *
 * ⚠️ Sustituye a `Date.now() + 20 h`, que **dejó de ser determinista** cuando `caducityTone`
 * (`BuylistCycleQueues.tsx`) pasó de una ventana rodante de horas al **día del calendario**:
 * veinte horas caen hoy o mañana según la hora a la que corra la suite, así que el smoke E2E que
 * afirma «Caduca hoy» solo pasaba si el arranque era antes de las 04:00 de CDMX. El unitario ya
 * había resuelto esto con este mismo helper; el servidor falso se había quedado atrás — y un mock
 * que contradice al componente al que alimenta produce rojos que no son del producto.
 */
function caducityOnMxDay(offsetDays: number): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(
    new Date(Date.now()),
  );
  const day = new Date(`${today}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + offsetDays);
  // Mediodía de CDMX (UTC−6 todo el año desde 2022): lejos de cualquier borde de medianoche.
  return new Date(`${day.toISOString().slice(0, 10)}T12:00:00-06:00`).toISOString();
}

export function mockPendingOfferAuthorizations(): Paginated<PendingOfferAuthorizationRowDTO> {
  const rows: PendingOfferAuthorizationRowDTO[] = [
    {
      sellRequestId: 'sr-auth-1',
      seller: MOCK_SELLER,
      preparedBy: 'operador@tcghunt.mx',
      offerPreparedAt: '2026-08-29T15:00:00Z',
      offerGrossCents: 200000,
      operatorCapCents: MOCK_OPERATOR_CAP_CENTS,
      excessCents: 50000,
      lineCount: 4,
      buyLineCount: 3,
      // ⚠️ Se muere sola: si nadie autoriza antes de esta fecha, el barrido caduca la solicitud.
      // HOY en el calendario de CDMX — que es lo que `caducityTone` compara y lo que el rótulo
      // «Caduca hoy» significa para quien lee la cola.
      caducityAt: caducityOnMxDay(0),
    },
  ];
  return { data: rows, page: 1, pageSize: 20, total: rows.length };
}

export function mockPendingShipmentConfirmations(): Paginated<PendingShipmentConfirmationRowDTO> {
  const rows: PendingShipmentConfirmationRowDTO[] = [
    {
      sellRequestId: 'sr-conf-1',
      seller: MOCK_SELLER,
      sellerShippedDeclaredAt: '2026-08-26T18:00:00Z',
      shipDeadlineAt: '2026-09-02T18:00:00Z',
      carrier: 'Estafeta',
      trackingNumber: '7712345678',
      businessDaysWaiting: 6,
      alert: true,
    },
    {
      sellRequestId: 'sr-conf-2',
      seller: { id: 'u-778', name: 'Misty', email: 'misty@example.com' },
      sellerShippedDeclaredAt: '2026-08-31T18:00:00Z',
      shipDeadlineAt: null,
      carrier: null,
      trackingNumber: null,
      // ⚠️ El caso que el front NO puede recalcular: no se pudo contar los días hábiles. La fila
      // se degrada y la cola SE PINTA, y `alert` falla hacia `true` — «llevo demasiado» y «no sé
      // cuánto llevo» piden la MISMA acción humana.
      businessDaysWaiting: null,
      businessDaysUnavailable: true,
      alert: true,
    },
  ];
  return { data: rows, page: 1, pageSize: 20, total: rows.length };
}

/** ⚠️ Mutable: la cola **no desaparece sola**; solo la vacía `guide/cancellation-done`. */
const mockPendingGuideCancellationRows: PendingGuideCancellationRowDTO[] = [
  {
    sellRequestId: 'sr-guide-1',
    seller: MOCK_SELLER,
    carrier: 'Estafeta',
    trackingNumber: '7798765432',
    guideSentAt: '2026-08-20T18:00:00Z',
    guideCancellationPendingAt: '2026-08-28T18:00:00Z',
    closedStatus: 'expirada',
    expiredReason: 'not_shipped',
  },
];

export function mockPendingGuideCancellations(): Paginated<PendingGuideCancellationRowDTO> {
  return {
    data: [...mockPendingGuideCancellationRows],
    page: 1,
    pageSize: 20,
    total: mockPendingGuideCancellationRows.length,
  };
}

export function mockLiveSellers(): Paginated<LiveSellerRowDTO> {
  const rows: LiveSellerRowDTO[] = [
    {
      // D12: el teléfono viaja EN LA FILA para poder llamar sin ir a buscar al usuario.
      seller: { id: 'u-777', name: 'Ash Ketchum', email: 'ash@example.com', phone: '5555123456' },
      liveCount: 3,
      oldestCreatedAt: '2026-08-25T14:00:00Z',
      latestStatus: 'cotizada',
    },
    {
      // `null` en cuentas de Google / viejas: se dice, no se inventa.
      seller: { id: 'u-778', name: 'Misty', email: 'misty@example.com', phone: null },
      liveCount: 1,
      oldestCreatedAt: '2026-08-30T14:00:00Z',
      latestStatus: 'ofertada',
    },
  ];
  return { data: rows, page: 1, pageSize: 20, total: rows.length };
}

export function mockPendingPublish(): Paginated<PendingPublishRowDTO> {
  const rows: PendingPublishRowDTO[] = [
    {
      inventoryItemId: 'inv-pub-1',
      folio: 'INV-004201',
      card: cardById('c-charizard'),
      productType: 'raw',
      finish: 'holofoil',
      cardProductId: null,
      // ⭐ Errata SU-1 (`API_CONTRACT §M1-SU` SU.2): sin cajón y CON precio ya no habita la cola (se publica sola);
      // el servidor nunca emite `"location"`. Esta pieza sin cajón sigue aquí porque le falta el PRECIO.
      locationId: null,
      listPriceCents: null,
      resolvedSalePriceCents: null,
      priceBasis: null,
      pendingPriceEntryId: 'ppe-76',
      missing: ['price'],
      acquisitionType: 'buylist',
      sourceSellRequestItemId: 'sri-desk-1',
      createdAt: '2026-08-30T18:00:00Z',
    },
    {
      inventoryItemId: 'inv-pub-2',
      folio: 'INV-004202',
      card: cardById('c-eevee'),
      productType: 'raw',
      finish: 'reverse_holo',
      cardProductId: null,
      locationId: 'loc-a1',
      listPriceCents: null,
      resolvedSalePriceCents: null,
      priceBasis: null,
      // Deep-link a la cola de precio pendiente de M2: la pieza no se publica sin precio.
      pendingPriceEntryId: 'ppe-77',
      missing: ['price'],
      acquisitionType: 'buylist',
      sourceSellRequestItemId: 'sri-desk-3',
      createdAt: '2026-08-30T18:05:00Z',
    },
    {
      inventoryItemId: 'inv-pub-3',
      folio: 'INV-004203',
      card: cardById('c-pikachu'),
      productType: 'raw',
      finish: 'normal',
      cardProductId: null,
      locationId: null,
      listPriceCents: null,
      resolvedSalePriceCents: null,
      priceBasis: null,
      pendingPriceEntryId: 'ppe-78',
      // Errata SU-1: sin cajón no es motivo; solo falta el precio.
      missing: ['price'],
      acquisitionType: 'buylist',
      sourceSellRequestItemId: 'sri-desk-2',
      createdAt: '2026-08-30T18:10:00Z',
    },
    // §39.3 (b) (E2E `precios-s5.spec.ts`): carta premium retenida por la regla de M10 — el MOTIVO lo dice el
    // servidor (`pendingReason`), ⛔ la UI no lo deduce de la rareza.
    {
      inventoryItemId: 'inv-pub-4',
      folio: 'INV-004204',
      card: cardById('c-latias-sir'),
      productType: 'raw',
      finish: 'holofoil',
      cardProductId: null,
      locationId: 'loc-a1',
      listPriceCents: null,
      resolvedSalePriceCents: null,
      priceBasis: 'pending',
      pendingPriceEntryId: 'ppe-79',
      pendingReason: 'premium_at_floor',
      missing: ['price'],
      acquisitionType: 'buylist',
      sourceSellRequestItemId: null,
      createdAt: '2026-08-30T18:15:00Z',
    },
  ];
  // §39.2 (E2E `precios-s5.spec.ts`): el sellado `inv-1009` (con ubicación, sin precio automático) está en la cola
  // MIENTRAS siga `in_stock` sin precio final: «Guardar y publicar» lo saca (estado vivo de `mockInventory`).
  const sealed = mockInventory.find((i) => i.id === 'inv-1009');
  if (sealed && sealed.status === 'in_stock' && sealed.listPriceCents == null) {
    rows.push({
      inventoryItemId: sealed.id,
      folio: sealed.folio,
      card: sealed.card,
      productType: 'sealed',
      // §M11-SP.13.5: en `sealed` la clave viaja SIEMPRE (`string` = ligada, `null` = sin producto). inv-1009 es la
      // ETB sv06 sin ligar (ver `ppe-sealed-unmapped`) ⇒ `null`. Sin la clave, `sealedPieceLinkOf` da 'unknown' y la
      // fila queda en solo lectura (13.5.1, falla cerrado) — como lo manda el back (`inventory.service.ts`).
      sealedProductId: null,
      sealedProductName: sealed.card.name,
      sealedSubtype: sealed.sealedSubtype,
      finish: sealed.finish ?? 'normal',
      cardProductId: null,
      locationId: sealed.location?.id ?? null,
      listPriceCents: null,
      resolvedSalePriceCents: null,
      priceBasis: 'pending',
      pendingPriceEntryId: null,
      pendingReason: 'no_market',
      missing: ['price'],
      acquisitionType: 'compra',
      sourceSellRequestItemId: null,
      createdAt: '2026-08-30T18:20:00Z',
    });
  }
  return { data: rows, page: 1, pageSize: 20, total: rows.length };
}


// =====================================================================================
// MOCK · §M4-VAULT — «Para bóveda»: colocación, palomeo y vista «Qué debe haber» (v1.79.3)
// =====================================================================================

/**
 * MOCK de `customerDisplayName` (§M4-VAULT.3 v1.79.3): `nameSource === 'derived' ? null :
 * nullIfBlank(name)`. En los fixtures la única cuenta `derived` es `u-780` (misma regla que usa la
 * ficha 360° mock, `nameSource: id === 'u-780' ? 'derived' : …`).
 */
export function mockCustomerDisplayName(userId: string, name: string): string | null {
  if (userId === 'u-780') return null;
  const trimmed = name.trim();
  return trimmed === '' ? null : trimmed;
}

const MOCK_OPERATOR = { userId: 'u-op1', name: 'Operador Bóveda' };

const drawerAna: CustomerDrawerRef = { id: 'loc-3', label: 'C10-F01-S01', zone: 'customer_custody', customerPieceCount: 4 };
const drawerBrunoA: CustomerDrawerRef = { id: 'loc-3', label: 'C10-F01-S01', zone: 'customer_custody', customerPieceCount: 1 };
const drawerBrunoB: CustomerDrawerRef = { id: 'loc-4', label: 'C10-F01-S02', zone: 'customer_custody', customerPieceCount: 2 };

function vaultItem(
  id: string,
  over: Partial<VaultPreparationItemDTO> & Pick<VaultPreparationItemDTO, 'folio' | 'card'>,
): VaultPreparationItemDTO {
  return {
    placementItemId: id,
    orderItemId: `oi-${id}`,
    inventoryItemId: `inv-${id}`,
    quantity: 1,
    currentLocation: { kind: 'assigned', label: 'C03-F02-S15' },
    currentZone: 'platform_stock',
    prepStatus: 'pending',
    placeability: { kind: 'placeable' },
    ...over,
  };
}

/**
 * Estado de preparación CALCULADO como lo hace el servidor (§M4-VAULT.10): `pending` cuenta solo
 * colocables sin marcar; una bloqueada cuenta en `blocked` sea cual sea su marca.
 */
export function mockPreparationOf(
  items: VaultPreparationItemDTO[],
  sealed: { preparedAt: string; preparedBy: { userId: string; name: string | null } } | null,
): VaultPreparationStateDTO {
  const counts = { total: items.length, pending: 0, picked: 0, missing: 0, blocked: 0 };
  for (const i of items) {
    if (i.placeability.kind === 'blocked') counts.blocked += 1;
    else if (i.prepStatus === 'pending') counts.pending += 1;
    else if (i.prepStatus === 'picked') counts.picked += 1;
    else counts.missing += 1;
  }
  return sealed ? { status: 'prepared', ...sealed, ...counts } : { status: 'in_progress', ...counts };
}

/** Semilla de la cubeta `vault`. Deliberadamente en desorden de `requestedAt` (el mock ordena). */
function vaultPlacementSeed(): VaultPreparationOrderDTO[] {
  const ana = [
    vaultItem('vpi-8001-1', {
      folio: 'INV-000201',
      card: { name: 'Mewtwo', setName: 'Base Set', finish: 'holofoil', conditionLabel: 'NM', imageSmallUrl: 'https://images.pokemontcg.io/base1/10.png' },
      currentLocation: { kind: 'assigned', label: 'C03-F02-S16' },
      prepStatus: 'picked',
    }),
    vaultItem('vpi-8001-2', {
      folio: 'INV-000202',
      card: { name: 'Alakazam', setName: 'Base Set', finish: 'holofoil', conditionLabel: 'PSA 8', imageSmallUrl: 'https://images.pokemontcg.io/base1/1.png' },
    }),
    vaultItem('vpi-8001-3', {
      folio: 'INV-000203',
      card: { name: 'Gyarados', setName: 'Base Set', finish: 'holofoil', conditionLabel: 'NM', imageSmallUrl: null },
      placeability: { kind: 'blocked', reason: 'in_withdrawal' },
    }),
  ];
  const derived = [
    vaultItem('vpi-8002-1', {
      folio: 'INV-000204',
      card: { name: 'Dragonite', setName: 'Fossil', finish: 'holofoil', conditionLabel: 'NM', imageSmallUrl: null },
      currentLocation: { kind: 'unassigned' },
      currentZone: null,
    }),
  ];
  const brunoSealed = { preparedAt: '2026-09-24T17:20:00Z', preparedBy: MOCK_OPERATOR };
  const bruno = [
    vaultItem('vpi-8003-1', {
      folio: 'INV-000205',
      card: { name: 'Raichu', setName: 'Base Set', finish: 'holofoil', conditionLabel: 'LP', imageSmallUrl: 'https://images.pokemontcg.io/base1/14.png' },
      prepStatus: 'picked',
    }),
    vaultItem('vpi-8003-2', {
      folio: 'INV-000206',
      card: { name: 'Ninetales', setName: 'Base Set', finish: 'holofoil', conditionLabel: 'NM', imageSmallUrl: null },
      prepStatus: 'missing',
    }),
  ];
  return [
    {
      destination: 'vault',
      placementId: 'vp-8001',
      orderId: 'ord-6001',
      orderNumber: 'TCG-000201',
      requestedAt: '2026-08-12T15:00:00Z',
      customer: { userId: 'u-777', email: 'ana@example.com', lastName: 'López', fullName: 'Ana López' },
      suggestedLocation: { source: 'existing_customer_vault', location: drawerAna },
      preparation: mockPreparationOf(ana, null),
      items: ana,
    },
    {
      // Cuenta `derived` ⇒ `fullName` null (§M4-VAULT.3 v1.79.2); cliente nuevo ⇒ `source:'none'`.
      destination: 'vault',
      placementId: 'vp-8002',
      orderId: 'ord-6002',
      orderNumber: 'TCG-000202',
      requestedAt: '2026-08-14T10:00:00Z',
      customer: { userId: 'u-780', email: 'jcsainz95@example.com', lastName: null, fullName: null },
      suggestedLocation: { source: 'none' },
      preparation: mockPreparationOf(derived, null),
      items: derived,
    },
    {
      // ANOMALÍA: dos cajones; ya preparado (paso 2).
      destination: 'vault',
      placementId: 'vp-8003',
      orderId: 'ord-6003',
      orderNumber: 'TCG-000203',
      requestedAt: '2026-08-11T09:00:00Z',
      customer: { userId: 'u-778', email: 'bruno@example.com', lastName: 'Díaz', fullName: 'Bruno Díaz' },
      suggestedLocation: { source: 'multiple_drawers', locations: [drawerBrunoA, drawerBrunoB] },
      preparation: mockPreparationOf(bruno, brunoSealed),
      items: bruno,
    },
  ];
}

/** Estado vivo del servidor falso (los verbos lo mutan). Las pruebas lo reinician. */
let mockVaultPlacements: VaultPreparationOrderDTO[] = vaultPlacementSeed();
/** Sellos de colocación/cancelación de las que ya salieron de la cola (para el `409` y el idempotente). */
const mockClosedPlacements = new Map<string, VaultPlacementDTO>();

export function resetMockVaultPlacements(): void {
  mockVaultPlacements = vaultPlacementSeed();
  mockClosedPlacements.clear();
}

/** La cubeta `vault` pendiente (copia profunda: la vista nunca muta el estado del «servidor»). */
export function mockVaultPreparationQueue(): VaultPreparationOrderDTO[] {
  return structuredClone(mockVaultPlacements);
}

function placementDTOOf(o: VaultPreparationOrderDTO): VaultPlacementDTO {
  const prepared = o.preparation.status === 'prepared' ? o.preparation : null;
  return {
    id: o.placementId,
    orderId: o.orderId,
    orderNumber: o.orderNumber,
    status: 'pending',
    createdAt: o.requestedAt,
    preparedAt: prepared?.preparedAt ?? null,
    preparedBy: prepared?.preparedBy ?? null,
    placedAt: null,
    placedBy: null,
    location: null,
    cancelledAt: null,
    cancelReason: null,
  };
}

/** `409 PLACEMENT_NOT_PENDING` o `404`, según si la colocación salió de la cola o nunca existió. */
function notPendingOr404(placementId: string): never {
  const closed = mockClosedPlacements.get(placementId);
  if (!closed) throw new ApiFixtureNotFound(`VaultPlacement ${placementId} not found`);
  const details =
    closed.status === 'placed' && closed.location
      ? { status: 'placed', location: closed.location }
      : { status: 'cancelled', cancelReason: closed.cancelReason };
  throw new ApiFixtureError(409, 'PLACEMENT_NOT_PENDING', `VaultPlacement ${placementId} is ${closed.status}`, details);
}

function findPending(placementId: string): VaultPreparationOrderDTO {
  const o = mockVaultPlacements.find((p) => p.placementId === placementId);
  if (!o) notPendingOr404(placementId);
  return o;
}

/** MOCK de `PATCH …/prep-items/:placementItemId` (§M4-VAULT.10). */
export function mockSetVaultPrepItem(
  placementId: string,
  placementItemId: string,
  status: PreparationItemStatus,
): SetVaultPrepItemResponse {
  const o = findPending(placementId);
  const item = o.items.find((i) => i.placementItemId === placementItemId);
  if (!item) throw new ApiFixtureNotFound(`VaultPlacementItem ${placementItemId} not found`);
  if (o.preparation.status === 'prepared') {
    throw new ApiFixtureError(409, 'PREPARATION_CLOSED', 'Preparation is closed', {
      preparedAt: o.preparation.preparedAt,
    });
  }
  if (status !== 'pending' && item.placeability.kind === 'blocked') {
    throw new ApiFixtureError(409, 'PREP_ITEM_BLOCKED', 'Item is blocked', { reason: item.placeability.reason });
  }
  const changed = item.prepStatus !== status;
  item.prepStatus = status;
  o.preparation = mockPreparationOf(o.items, null);
  return structuredClone({ changed, item, preparation: o.preparation });
}

/** MOCK de `POST …/prepared`. */
export function mockPrepareVaultPlacement(placementId: string): PrepareVaultPlacementResponse {
  const o = findPending(placementId);
  if (o.preparation.status === 'prepared') {
    return structuredClone({ outcome: 'already_prepared', placement: placementDTOOf(o), preparation: o.preparation });
  }
  if (o.preparation.pending > 0) {
    throw new ApiFixtureError(409, 'PREPARATION_INCOMPLETE', 'Preparation incomplete', {
      pendingCount: o.preparation.pending,
    });
  }
  o.preparation = mockPreparationOf(o.items, { preparedAt: new Date().toISOString(), preparedBy: MOCK_OPERATOR });
  return structuredClone({ outcome: 'prepared', placement: placementDTOOf(o), preparation: o.preparation });
}

/** MOCK de `DELETE …/prepared` (v1.79.2). Las marcas por carta SE CONSERVAN. */
export function mockUnprepareVaultPlacement(placementId: string): UnprepareVaultPlacementResponse {
  const o = findPending(placementId);
  const outcome = o.preparation.status === 'prepared' ? 'unprepared' : 'not_prepared';
  o.preparation = mockPreparationOf(o.items, null);
  return structuredClone({ outcome, placement: placementDTOOf(o), preparation: o.preparation });
}

/** MOCK de `POST …/confirm` (§M4-VAULT.5, v1.79.3 con `locationId` opcional). */
export function mockConfirmVaultPlacement(
  placementId: string,
  body: { locationId?: string },
  locations: { id: string; label: string; zone: string; isActive?: boolean }[],
): ConfirmVaultPlacementResponse {
  if (body.locationId !== undefined && (typeof body.locationId !== 'string' || body.locationId.trim() === '')) {
    throw new ApiFixtureError(400, 'VALIDATION_ERROR', 'locationId must be a non-blank string', { field: 'locationId' });
  }
  const closed = mockClosedPlacements.get(placementId);
  if (closed?.status === 'placed' && closed.location && closed.location.id === body.locationId) {
    return structuredClone({ outcome: 'already_placed', placement: closed });
  }
  const o = findPending(placementId);
  if (o.preparation.status !== 'prepared') {
    throw new ApiFixtureError(409, 'PLACEMENT_NOT_PREPARED', 'Placement is not prepared', { preparation: o.preparation });
  }
  const now = new Date().toISOString();
  const picked = o.items.filter((i) => i.prepStatus === 'picked');
  const results: VaultPlacementItemResultDTO[] = o.items.map((i) => {
    if (i.prepStatus === 'missing') return { inventoryItemId: i.inventoryItemId, folio: i.folio, result: 'missing' };
    if (i.placeability.kind === 'blocked') {
      return { inventoryItemId: i.inventoryItemId, folio: i.folio, result: 'skipped', reason: i.placeability.reason };
    }
    if (i.prepStatus === 'pending') {
      return { inventoryItemId: i.inventoryItemId, folio: i.folio, result: 'skipped', reason: 'not_picked' };
    }
    return { inventoryItemId: i.inventoryItemId, folio: i.folio, result: 'moved' };
  });
  const base = placementDTOOf(o);
  const close = (placement: VaultPlacementDTO) => {
    mockVaultPlacements = mockVaultPlacements.filter((p) => p.placementId !== placementId);
    mockClosedPlacements.set(placementId, placement);
  };
  if (picked.length === 0) {
    const placement: VaultPlacementDTO = { ...base, status: 'cancelled', cancelledAt: now, cancelReason: 'nothing_to_place' };
    close(placement);
    return structuredClone({ outcome: 'nothing_to_place', placement, items: results });
  }
  if (!body.locationId) {
    throw new ApiFixtureError(422, 'LOCATION_NOT_AVAILABLE', 'locationId required', {
      reason: 'location_required',
      pickedCount: picked.length,
    });
  }
  const loc = locations.find((l) => l.id === body.locationId);
  if (!loc) throw new ApiFixtureError(422, 'LOCATION_NOT_AVAILABLE', 'not found', { reason: 'not_found' });
  if (loc.isActive === false) throw new ApiFixtureError(422, 'LOCATION_NOT_AVAILABLE', 'inactive', { reason: 'inactive' });
  if (loc.zone !== 'customer_custody') {
    throw new ApiFixtureError(422, 'LOCATION_NOT_AVAILABLE', 'not customer custody', { reason: 'not_customer_custody' });
  }
  const s = o.suggestedLocation;
  const drawers = s.source === 'existing_customer_vault' ? [s.location] : s.source === 'multiple_drawers' ? s.locations : [];
  if (drawers.length > 0 && !drawers.some((d) => d.id === loc.id)) {
    throw new ApiFixtureError(422, 'LOCATION_NOT_AVAILABLE', 'not customer drawer', {
      reason: 'not_customer_drawer',
      customerDrawers: drawers,
    });
  }
  const placement: VaultPlacementDTO = {
    ...base,
    status: 'placed',
    placedAt: now,
    placedBy: MOCK_OPERATOR,
    location: { id: loc.id, label: loc.label, zone: 'customer_custody' },
  };
  close(placement);
  return structuredClone({ outcome: 'placed', placement, items: results });
}

/**
 * MOCK de `GET /admin/vaults/:userId/physical-inventory` (§M4-VAULT.11). ⚠️ Estático: NO se
 * recalcula con los verbos de la cola (un servidor falso que derivara la vista de su propia cola
 * sería un segundo `physicalStateOf`; la regla es del servidor).
 */
export function mockPhysicalInventory(userId: string): CustomerPhysicalInventoryDTO {
  const u = mockAdminUsers.find((x) => x.id === userId);
  if (!u) throw new ApiFixtureNotFound(`User ${userId} not found`);
  const owner = { userId, name: mockCustomerDisplayName(userId, u.name), email: u.email ?? '' }; // ref de cliente: I-STF-1
  const card = (name: string, setName: string, conditionLabel = 'NM') => ({
    name,
    setName,
    finish: 'holofoil' as const,
    conditionLabel,
    imageSmallUrl: null,
  });
  if (userId === 'u-777') {
    return {
      owner,
      drawer: { kind: 'single', location: drawerAna },
      counts: { total: 6, inDrawer: 2, pendingPlacement: 1, missing: 1, inWithdrawal: 1, unlocated: 1 },
      items: [
        {
          inventoryItemId: 'inv-pi-1', folio: 'INV-000191', card: card('Venusaur', 'Base Set'),
          currentLocation: { kind: 'assigned', label: 'C03-F02-S15' }, currentZone: 'platform_stock',
          origin: { placementId: 'vp-7001', orderId: 'ord-5901', orderNumber: 'TCG-000181' },
          physical: { state: 'missing', placementId: 'vp-7001', markedAt: '2026-08-20T12:00:00Z', markedBy: MOCK_OPERATOR },
        },
        {
          inventoryItemId: 'inv-pi-2', folio: 'INV-000192', card: card('Clefairy', 'Base Set'),
          currentLocation: { kind: 'assigned', label: 'C03-F02-S16' }, currentZone: 'platform_stock',
          origin: null,
          physical: { state: 'unlocated', reason: 'not_in_customer_drawer' },
        },
        {
          inventoryItemId: 'inv-pi-3', folio: 'INV-000193', card: card('Charizard', 'Base Set', 'PSA 9'),
          currentLocation: { kind: 'assigned', label: 'C10-F01-S01' }, currentZone: 'customer_custody',
          origin: { placementId: 'vp-7002', orderId: 'ord-5902', orderNumber: 'TCG-000182' },
          physical: { state: 'in_drawer', drawer: { id: 'loc-3', label: 'C10-F01-S01', zone: 'customer_custody' } },
        },
        {
          inventoryItemId: 'inv-pi-4', folio: 'INV-000194', card: card('Hitmonchan', 'Base Set'),
          currentLocation: { kind: 'assigned', label: 'C10-F01-S01' }, currentZone: 'customer_custody',
          origin: { placementId: 'vp-7002', orderId: 'ord-5902', orderNumber: 'TCG-000182' },
          physical: { state: 'in_drawer', drawer: { id: 'loc-3', label: 'C10-F01-S01', zone: 'customer_custody' } },
        },
        {
          inventoryItemId: 'inv-pi-5', folio: 'INV-000202', card: card('Alakazam', 'Base Set', 'PSA 8'),
          currentLocation: { kind: 'assigned', label: 'C03-F02-S15' }, currentZone: 'platform_stock',
          origin: { placementId: 'vp-8001', orderId: 'ord-6001', orderNumber: 'TCG-000201' },
          physical: { state: 'pending_placement', placementId: 'vp-8001', prepStatus: 'pending', prepared: false },
        },
        {
          inventoryItemId: 'inv-pi-6', folio: 'INV-000203', card: card('Gyarados', 'Base Set'),
          currentLocation: { kind: 'assigned', label: 'C03-F02-S15' }, currentZone: 'platform_stock',
          origin: { placementId: 'vp-8001', orderId: 'ord-6001', orderNumber: 'TCG-000201' },
          physical: { state: 'in_withdrawal', shipmentId: 'shp-7002', shipmentStatus: 'picking' },
        },
      ],
    };
  }
  if (userId === 'u-778') {
    return {
      owner,
      drawer: { kind: 'multiple', locations: [drawerBrunoA, drawerBrunoB] },
      counts: { total: 3, inDrawer: 3, pendingPlacement: 0, missing: 0, inWithdrawal: 0, unlocated: 0 },
      items: [
        { inventoryItemId: 'inv-pi-7', folio: 'INV-000301', card: card('Pikachu', 'Base Set'),
          currentLocation: { kind: 'assigned', label: 'C10-F01-S01' }, currentZone: 'customer_custody', origin: null,
          physical: { state: 'in_drawer', drawer: { id: 'loc-3', label: 'C10-F01-S01', zone: 'customer_custody' } } },
        { inventoryItemId: 'inv-pi-8', folio: 'INV-000302', card: card('Onix', 'Base Set'),
          currentLocation: { kind: 'assigned', label: 'C10-F01-S02' }, currentZone: 'customer_custody', origin: null,
          physical: { state: 'in_drawer', drawer: { id: 'loc-4', label: 'C10-F01-S02', zone: 'customer_custody' } } },
        { inventoryItemId: 'inv-pi-9', folio: 'INV-000303', card: card('Vulpix', 'Base Set'),
          currentLocation: { kind: 'assigned', label: 'C10-F01-S02' }, currentZone: 'customer_custody', origin: null,
          physical: { state: 'in_drawer', drawer: { id: 'loc-4', label: 'C10-F01-S02', zone: 'customer_custody' } } },
      ],
    };
  }
  if (userId === 'u-780') {
    return {
      owner,
      drawer: { kind: 'none' },
      counts: { total: 1, inDrawer: 0, pendingPlacement: 1, missing: 0, inWithdrawal: 0, unlocated: 0 },
      items: [
        { inventoryItemId: 'inv-pi-10', folio: 'INV-000204', card: card('Dragonite', 'Fossil'),
          currentLocation: { kind: 'unassigned' }, currentZone: null,
          origin: { placementId: 'vp-8002', orderId: 'ord-6002', orderNumber: 'TCG-000202' },
          physical: { state: 'pending_placement', placementId: 'vp-8002', prepStatus: 'pending', prepared: false } },
      ],
    };
  }
  return {
    owner,
    drawer: { kind: 'none' },
    counts: { total: 0, inDrawer: 0, pendingPlacement: 0, missing: 0, inWithdrawal: 0, unlocated: 0 },
    items: [],
  };
}

// ===== §M11-SP — servidor falso de la hoja «Precios del sellado» y del `PUT …/sale-price` =====
// MOCK: pendiente de backend real en la demo. Las cifras de la primera fila son las del primer vector de §M11-SP.12.5
// (`P 145000`, `avg 90000` ⇒ `N 125000`, margen `35000`, `2800` bps) con `(t, r) = (100, 16)`. Este fichero es
// simulador del servidor (excepción argumentada de `frontend-never-multiplies.test.ts`): aquí SÍ se deriva `N`.
type SheetRow = import('@/types/contract').SealedPriceSheetRowDTO;
const SHEET_IVA = { ratePct: 16, transferPct: 100 };

function sheetNet(displayCents: number | null): number | null {
  if (displayCents == null) return null;
  return Math.round((displayCents * 100) / (100 + SHEET_IVA.ratePct));
}
function sheetMargin(net: number | null, avg: number | null): { cents: number; bps: number } | null {
  if (net == null || avg == null || net === 0) return null;
  const cents = net - avg;
  return { cents, bps: Math.round((cents * 10000) / net) };
}
function sheetRecompute(r: SheetRow): SheetRow {
  const displayPriceCents = r.ownerDisplayPriceCents ?? r.automaticDisplayPriceCents;
  const netPriceCents = sheetNet(displayPriceCents);
  return {
    ...r,
    effectiveOrigin: r.ownerDisplayPriceCents != null ? 'product' : r.automaticDisplayPriceCents != null ? 'automatic' : 'pending',
    displayPriceCents,
    netPriceCents,
    legacyPiecePrices: { ...r.legacyPiecePrices, shadowed: r.ownerDisplayPriceCents != null },
    margin: sheetMargin(netPriceCents, r.cost.avgCents),
  };
}

const mockSheetRows: SheetRow[] = [
  sheetRecompute({
    sealedProductId: 'sp-ssp-etb',
    name: 'Surging Sparks Elite Trainer Box',
    subtype: 'etb',
    imageUrl: null,
    active: true,
    set: { id: 'sv08', name: 'Surging Sparks' },
    pieces: { inStock: 3, listed: 3, reserved: 1 },
    cost: { avgCents: 90000, minCents: 85000, maxCents: 95000, withoutCost: 1 },
    ownerDisplayPriceCents: 145000,
    automaticListPriceCents: 118320,
    automaticDisplayPriceCents: 137251,
    automaticSource: 'subtype_spread',
    appliedSpreadPct: 16,
    effectiveOrigin: 'product',
    displayPriceCents: null,
    netPriceCents: null,
    market: { status: 'priced', referenceMxnCents: 102000, source: 'tcgcsv', capturedDate: '2026-10-03' },
    legacyPiecePrices: { count: 2, minDisplayCents: 127600, maxDisplayCents: 150800, shadowed: true },
    margin: null,
  }),
  sheetRecompute({
    sealedProductId: 'sp-pre-bundle',
    name: 'Prismatic Evolutions Booster Bundle',
    subtype: 'bundle',
    imageUrl: null,
    active: true,
    set: { id: 'sv8pt5', name: 'Prismatic Evolutions' },
    pieces: { inStock: 2, listed: 0, reserved: 0 },
    cost: { avgCents: null, minCents: null, maxCents: null, withoutCost: 2 },
    ownerDisplayPriceCents: null,
    automaticListPriceCents: null,
    automaticDisplayPriceCents: null,
    automaticSource: null,
    appliedSpreadPct: null,
    effectiveOrigin: 'pending',
    displayPriceCents: null,
    netPriceCents: null,
    market: null,
    legacyPiecePrices: { count: 0, minDisplayCents: null, maxDisplayCents: null, shadowed: false },
    margin: null,
  }),
  sheetRecompute({
    sealedProductId: 'sp-scr-box',
    name: 'Stellar Crown Booster Box',
    subtype: 'box',
    imageUrl: null,
    active: true,
    set: { id: 'sv07', name: 'Stellar Crown' },
    pieces: { inStock: 1, listed: 2, reserved: 0 },
    cost: { avgCents: 200000, minCents: 200000, maxCents: 200000, withoutCost: 0 },
    ownerDisplayPriceCents: null,
    automaticListPriceCents: 217000,
    automaticDisplayPriceCents: 251720,
    automaticSource: 'global_spread',
    appliedSpreadPct: 22,
    effectiveOrigin: 'automatic',
    displayPriceCents: null,
    netPriceCents: null,
    market: { status: 'priced', referenceMxnCents: 177869, source: 'tcgcsv', capturedDate: '2026-10-04' },
    legacyPiecePrices: { count: 2, minDisplayCents: 116000, maxDisplayCents: 139200, shadowed: false },
    margin: null,
  }),
];

export function mockSealedPriceSheet(
  params: { setId?: string; q?: string; scope?: 'on_hand' | 'all'; page?: number; pageSize?: number },
  canEdit: boolean,
): import('@/types/contract').SealedPriceSheetResponse {
  const q = params.q?.trim().toLowerCase();
  let data = mockSheetRows.filter((r) => (params.setId ? r.set.id === params.setId : true));
  if (q) data = data.filter((r) => r.name.toLowerCase().includes(q));
  if ((params.scope ?? 'on_hand') === 'on_hand') {
    data = data.filter((r) => r.pieces.inStock + r.pieces.listed + r.pieces.reserved > 0);
  }
  const pageSize = params.pageSize ?? 50;
  const page = params.page ?? 1;
  return {
    data: data.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    total: data.length,
    unlinkedCount: 3,
    canEdit,
    iva: { ...SHEET_IVA },
  };
}

export function mockSetSealedSalePrice(
  id: string,
  body: import('@/types/contract').SetSealedSalePriceRequest,
): import('@/types/contract').SetSealedSalePriceResponse {
  const idx = mockSheetRows.findIndex((r) => r.sealedProductId === id);
  if (idx < 0) throw new ApiFixtureNotFound('SealedProduct not found');
  const row = mockSheetRows[idx]!;
  const current = row.ownerDisplayPriceCents;
  const idempotent = body.displayPriceCents === current && body.expectedDisplayPriceCents === current;
  if (!idempotent && body.expectedDisplayPriceCents !== current) {
    throw new ApiFixtureError(409, 'CONFLICT', 'Sealed product price changed', { currentDisplayPriceCents: current });
  }
  const published = row.pieces.inStock;
  const next = sheetRecompute({
    ...row,
    ownerDisplayPriceCents: body.displayPriceCents,
    pieces: { ...row.pieces, inStock: 0, listed: row.pieces.listed + published },
  });
  mockSheetRows[idx] = next;
  return { data: next, autoPublish: { published, missingLocation: 0, notPublished: 0 } };
}

// ---- v1.113⟨portada⟩ (§DYN.2 / §DYN.4.6): Destacadas del día y presupuesto PSA (MOCK) ----
/**
 * MOCK de `GET /catalog/featured` (§DYN.2.1). El servidor sortea la selección del día (DYN.2.3); el mock NO la sortea ni
 * ordena por precio (I-1: ningún camino del cliente ordena Destacadas por precio): toma los primeros grupos raw/graded
 * del fixture en su orden (K asc) y marca las dos primeras como `new_arrival`, para que la demo pinte la etiqueta.
 * `localStorage['tcg.mock.featuredEmpty']='1'` simula «sin selección» (`businessDate: null, data: []`).
 */
export function mockFeatured(): FeaturedResponse {
  const empty = typeof window !== 'undefined' && window.localStorage?.getItem('tcg.mock.featuredEmpty') === '1';
  if (empty) return { businessDate: null, data: [] };
  const groups = groupMockSummaries(mockListings).filter((g) => g.productType === 'raw' || g.productType === 'graded');
  const data: FeaturedListingDTO[] = groups.slice(0, 10).map((g, i) => ({ ...g, featuredSlot: i < 2 ? 'new_arrival' : 'pool' }));
  return { businessDate: '2026-08-13', data };
}

/** MOCK de `GET /admin/pricing/graded-estimates/budget` (§DYN.4.6), coherente con el dial del mock. */
export function mockGradedEstimateBudget(): GradedEstimateBudgetDTO {
  const cap = mockSettings.gradedEstimateDailyCreditCap ?? 3000;
  const weekly = 11_200 * 2;
  return {
    hookEnabled: mockSettings.gradingHookEnabled === 'on',
    dailyCreditCap: cap,
    creditsToday: Math.min(cap, 1_240),
    creditsLast7Days: 9_870,
    creditsTodayAllMeasured: false,
    providerDailyQuota: 20_000,
    providerDailyRemaining: null,
    publishedCards: 11_200,
    cardsScannedLast7Days: 10_400,
    cardsUnmapped: 35,
    weeklyCreditsNeeded: weekly,
    cycleDays: cap === 0 ? null : Math.ceil(weekly / cap),
    capToCoverWeek: Math.ceil(weekly / 7 / 100) * 100,
  };
}

// TL-DYN3R-2 · centinela PROPIO de este módulo: un literal, no un import (si el módulo escapara al alias de
// next.config.mjs, un `import './sentinel'` resolvería vacío y el literal no viajaría). Ver sentinel.ts.
(globalThis as { __thMockBundle?: string }).__thMockBundle = 'th-mock-bundle-sentinel-5c1e';
