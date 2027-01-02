import { visitOriginBodyField } from '@/lib/visit-origin';
import { config } from './config';
import { measurementForRequest } from './measurement/request';
import { sortPreparationOrders } from './preparation-order';
import {
  apiRequest,
  requestBlob,
  requestText,
  type BlobResponse,
  ApiClientError,
  apiRequestMultipart,
  setToken,
  setRefreshToken,
  clearClientSession,
  getDeviceToken,
  storeDeviceToken,
} from './api-client';
import { setStoredUser, patchStoredUser, getStoredUser, markIntentionalLogout } from './session';
import { mockCardMatchesQuery } from './mock/catalog-search';
import * as fx from './mock/fixtures';
import * as mirrorMock from './mock/mirror';
import { mockEvidenceModeSaved, mockEvidenceSettings } from './api/price-evidence';
import { fetchVaultPhysicalInventory } from './api/vault-physical';
import { mockPatternAdminRows, mockPatternSellerDetail } from './api/buylist-pattern-mock';
import * as mockMesaVersion from './api/buylist-mesa-version-mock';
import * as mockMesaAlza from './api/buylist-mesa-alza-mock';
import { MOCK_LEAGUE, mockApplyLeague } from './mock/buylist-league';
import { mockUnlinkedPrice, mockLinkRepair, mockLinkExceptions, mockLinkConfirm, mockSetAutoLink, mockFinishReview, mockFinishDecision, mockSetCards, mockCardConfirm, mockAutoLinkRuns } from './mock/link-repair';
import { registerLinkRepairMock } from './api/catalog-link-repair';
import { registerLinkExceptionsMock, registerAutoLinkDialMock } from './api/catalog-link-exceptions';
import { registerBountySuggestionsMock } from './api/bounty-suggestions';
import { registerStoreCreditMock } from './api/store-credit';
import * as mockCredit from './mock/store-credit';
import { mockBountySuggestions, mockBountyPutFault, mockBountyRejection } from './mock/bounty-suggestions';
import { registerFinishReviewMock } from './api/catalog-finish-review';
import { registerLinkReviewMock } from './api/catalog-link-review';
import * as flujoMock from './mock/buylist-flujo';
import * as flujoReal from './api/buylist-flujo';
import * as mockReservation from './mock/reservation';
import * as mockDecksMeta from './mock/decks-meta';
import { runDecksMetaRefreshJob } from './api/decks-meta-jobs';
import * as mockAcc from './mock/accessories';
import * as mockDsc from './mock/discounts';
import * as mockVersions from './mock/versions';
import { mockVersionsEvidence } from './api/evidence-mock';
import {
  DIRECT_SHIP_DEFAULT_DIALS,
  directShipFeeOf,
  shippingRuleKindOf,
  type DirectShipDials,
  type DirectShipFee,
} from './mock/shipping-rule';
import type {
  Paginated,
  ListingDTO,
  GroupedListingSummaryDTO,
  GroupedListingListResponse,
  GroupedListingDetailResponse,
  CardSetDTO,
  BuylistSetDTO,
  CatalogFacetsDTO,
  HoldingsResponse,
  OrderSummaryDTO,
  OrderDetailDTO,
  CheckoutQuoteResponse,
  UnavailableCartItemDTO,
  CheckoutSessionResponse,
  AddressDTO,
  ShipmentCreateResponse,
  BuylistQuoteResponse,
  BuylistQuoteItemDTO,
  BuylistBatchQuoteResultDTO,
  BuylistBatchQuoteResponse,
  BuylistQuotePolicyDTO,
  SellRequestDTO,
  SellRequestDetailDTO,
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
  SellOfferResponseDTO,
  SellPayoutMethod,
  ShipmentDTO,
  ShipmentQuoteResponse,
  ShipmentStatus,
  ShipmentTrackingRequest,
  ShipmentTrackingResponse,
  DashboardDTO,
  InventoryItemDTO,
  AdminInventoryItemDetailDTO,
  VaultLocationDTO,
  VaultZone,
  AdminBuylistDTO,
  BuylistPickupMethod,
  OpenInboundShipmentRes,
  AdminSellerRef,
  RejectedSellItemDTO,
  AdminOrderDTO,
  OrderFailureReason,
  FulfillmentMode,
  AdminShipmentDTO,
  PreparationOrderDTO,
  PreparationItemStatus,
  SetVaultPrepItemRequest,
  SetVaultPrepItemResponse,
  PrepareVaultPlacementResponse,
  UnprepareVaultPlacementResponse,
  ConfirmVaultPlacementRequest,
  ConfirmVaultPlacementResponse,
  CustomerPhysicalInventoryDTO,
  CustomerVaultPhysicalInventoryDTO,
  PreparationDestination,
  RefundOrderResponse,
  RefundDeliveredItemRequest,
  RejectBuylistItemsRequest,
  RejectBuylistItemsResponse,
  WithdrawalDeliveredPreviewDTO,
  VaultAccessoriesResponse,
  VaultWithdrawalAccessoryInput,
  CreateWithdrawalDeliveredRefundRequest,
  CreateWithdrawalDeliveredRefundResponse,
  RefundDeliveredItemResponse,
  DeliveredRefundDTO,
  RevealClabeResponse,
  BuylistItemDecisionInput,
  ConvertToInventoryResponse,
  ResolveDisputeInput,
  SellItemDTO,
  SellItemStatus,
  SellRequestStatus,
  DisputeDTO,
  SupportContactResponse,
  ClientDisputeDTO,
  ProductType,
  RawCondition,
  SealedSubtype,
  SealedCondition,
  SealedGroupDTO,
  SealedGroupListResponse,
  SealedGroupDetailResponse,
  SitemapResponse,
  VaultSealedResponse,
  SealedSpreadsDTO,
  SealedSpreadsUpdateRequest,
  GradedEstimateConfigDTO,
  GradedEstimateConfigInput,
  GradedEstimateBudgetDTO,
  FeaturedResponse,
  GradedEstimateDeleteResponse,
  GradedEstimatePreviewResponse,
  GradedEstimateReviewReason,
  GradedEstimateReviewResponse,
  Finish,
  CardLanguage,
  CardVersionsResponse,
  GradingCompany,
  AcquisitionType,
  InventoryStatus,
  PricingCurveDTO,
  CurvePreviewRequest,
  CurvePreviewResponse,
  RarityHealthResponse,
  BreakdownDTO,
  DiscountQuoteDTO,
  DiscountCodeDTO,
  DiscountCodeListResponse,
  DiscountCodeCreateRequest,
  DiscountCodePatchRequest,
  DiscountCodeBatchCreateRequest,
  DiscountCodeBatchCreateResponse,
  DiscountCodeBatchDTO,
  DiscountCodeBatchListResponse,
  DiscountCodeStatus,
  DiscountCodeStateFilter,
  DiscountReportDTO,
  DiscountPreviewRequest,
  DiscountPreviewResponse,
  DiscountAuditResponse,
  PortfolioRange,
  PortfolioHistoryResponse,
  SetValueRange,
  SetValueHistoryResponse,
  SealedValueHistoryResponse,
  AuthResponse,
  GoogleAuthResult,
  GoogleCompleteRequest,
  GooglePendingSignup,
  VerifyEmailRequest,
  VerifyEmailResponse,
  ResendVerificationResponse,
  ForgotPasswordResponse,
  ResetPasswordSelfResponse,
  LoginRequest,
  ChangePasswordRequest,
  ChangePasswordResponse,
  RegisterEmailOnlyRequest,
  AccountSetupRequest,
  AccountSetupResponse,
  SetPasswordRequest,
  SetPasswordResponse,
  BillingProfileDTO,
  BillingProfileInput,
  Locale,
  UserDTO,
  UploadPurpose,
  UploadPresignResponse,
  IneUploadKeys,
  KycInfoDTO,
  FxDTO,
  FxRateMode,
  FxRefreshDTO,
  PriceIngestResponse,
  PendingPriceEntryDTO,
  PendingPriceQueueResponse,
  PendingPriceReason,
  PendingPriceContext,
  PriceReviewQueueResponse,
  PriceReviewCaseDTO,
  PriceReviewStatus,
  PriceAxis,
  PriceReviewResolveInput,
  RemoteSetDTO,
  PriceHistoryEntryDTO,
  CatalogSyncResponse,
  CatalogSyncAllResponse,
  RemoteSetsResponse,
  RefreshVariantsResponse,
  RefreshVariantsAllResponse,
  RefreshVariantsStatusResponse,
  CatalogSyncStatusResponse,
  PriceSyncStatusResponse,
  UnifyRaritiesResponse,
  AdminUserSummaryDTO,
  AdminUsersListResponse,
  AdminUserDetailDTO,
  AdminIneLinksDTO,
  AdminCreatedUserDTO,
  UserAuditEntryDTO,
  Role,
  ResetPasswordResponse,
  DeleteUserResponse,
  SettingsDTO,
  EditableSettingsPatch,
  IvaTransferPreviewDTO,
  IvaTransferUpdateRequest,
  IvaTransferUpdateResponse,
  MePendingsResponse,
  AuditLogDTO,
  KycStatus,
  CardDTO,
  PnlDTO,
  InventoryValueDTO,
  CustodyValueDTO,
  IvaReportDTO,
  LaunchMetricsDTO,
  MasterSetSort,
  MasterSetIndexResponse,
  MasterSetBinderResponse,
  BatchCreateInventoryRequest,
  BatchCreateInventoryResponse,
  BulkPublishRequest,
  BulkPublishResponse,
  AdminVaultSort,
  AdminVaultListResponse,
  InventoryAdjustmentRequest,
  InventoryAdjustmentResponse,
  BulkRemoveInventoryRequest,
  BulkRemoveInventoryResponse,
  // v1.28 Stream B (P-17/18/19/20/22/24/25): inventario M1 operable.
  VariantControlsRequest,
  VariantControlsResponse,
  PublishAllRequest,
  PublishAllResponse,
  SealedSetsResponse,
  SealedSetDetailResponse,
  SealedCatalogResponse,
  // §M2-SK «Ligar a su presentación»: mapeo por pieza (PUT /admin/pricing/sealed/items/:itemId/mapping).
  SealedItemMappingRequest,
  SealedItemMappingResponse,
  // v1.39 (P-38): entidad `SealedProduct` persistida — alta dedicada de sellado.
  SealedProductListResponse,
  SealedSyncRequest,
  SealedSyncResultDTO,
  SealedSyncCandidatesResponse,
  SealedSetGroupLinkRequest,
  SealedSetGroupDTO,
  SealedGroupKind,
  SealedPriceIngestResponse,
  SealedPriceStatusResponse,
  SealedPriceState,
  SealedPriceSheetResponse,
  SealedPriceSheetScope,
  SetSealedSalePriceRequest,
  SetSealedSalePriceResponse,
  SetMainGroupRequest,
  GradedInventoryResponse,
  PublicBountiesResponse,
  AdminBountyListResponse,
  AdminBountySort,
  BountyState,
  // v1.21-guest-checkout (contrato §4-G) — sección aditiva al final del archivo.
  GuestAddressInput,
  GuestCheckoutQuoteResponse,
  GuestCheckoutSessionRequest,
  AccessoryLineInput,
  DeckPullInput,
  AccessoryCategory,
  AccessoryDetailDTO,
  AccessoryListResponse,
  AccessorySuggestionsResponse,
  AccessoryStockRequest,
  AccessoryStockMovementsResponse,
  AdminAccessoryCreateRequest,
  AdminAccessoryDTO,
  AdminAccessoryListParams,
  AdminAccessoryListResponse,
  AdminAccessoryWriteFields,
  SetShipPrepAccessoryLineRequest,
  SetShipPrepAccessoryLineResponse,
  RefundAccessoryLineDeliveredRequest,
  RefundAccessoryLineDeliveredResponse,
  GuestCheckoutSessionResponse,
  LakPickupDTO,
  OrderFulfillment,
  PaymentMethodKind,
  SpeiPaymentDTO,
  GuestOrderTrackingDTO,
  GuestResendLinkRequest,
  GuestResendLinkResponse,
  ClaimableOrderDTO,
  ClaimOrdersResponse,
  // §13 Decks Meta
  DecksMetaListResponse,
  DeckMetaDetailResponse,
  DeckMetaPasteResponse,
  DecksMetaPreviewResponse,
  DecksMetaJobEnqueued,
  DecksMetaDialDTO,
  DecksMetaDialUpdateRequest,
} from '@/types/contract';
// §M4-SHIP v1.80.6 — tipos 1:1 con el contrato (bloque propio para que el diff se lea solo).
import type {
  AdminOrderDetailDTO,
  AdminRefundsFilters,
  AdminRefundsResponse,
  CaseRefundPreviewDTO,
  CaseRefundRequest,
  CaseRefundResponse,
  ChargebackInventoryRequest,
  ChargebackInventoryResponse,
  ManualRefundDTO,
  ManualRefundNoteRequest,
  ManualRefundsFilters,
  ManualRefundsResponse,
  MarkManualRefundPaidRequest,
  MissingReason,
  OperatorRefundSummaryResponse,
  PaymentRefundDTO,
  PickingListSummaryDTO,
  PrepareShipmentRequest,
  PrepareShipmentResponse,
  ReclaimVaultRequest,
  ReclaimVaultResponse,
  RefundOrderRequest,
  RecordShippedRefundReasonRequest,
  RecordShippedRefundReasonResponse,
  ReplaceCaseRequest,
  ReplaceCaseResponse,
  ReplacementCaseDTO,
  ReplacementCaseDetailDTO,
  ReplacementCasesFilters,
  RevealManualRefundClabeResponse,
  SetShipPrepItemRequest,
  SetShipPrepItemResponse,
  UnprepareShipmentResponse,
  VoidCaseRequest,
  VoidCaseResponse,
  GuestOrderPublicStatus,
  CancelShipmentLabelRes,
  CorrectShipmentAddressReq,
  CorrectShipmentAddressRes,
  DepartedResultDTO,
  DepartureBoardDTO,
  PostalCodeDTO,
  ReleaseShipmentLabelRes,
  ReleaseShipmentLabelReq,
  MarkSpendAlertsSeenRes,
  SpendAlertDTO,
  SpendAlertListFilters,
  SpendAlertListRes,
  SpendAlertSummaryDTO,
  ShipmentLabelRequest,
  ShipmentLabelResponse,
  ShipmentQuoteDTO,
  ShipmentQuoteRequest,
  ShippingBalanceDTO,
  ShippingCatalogsDTO,
  ShippingPackageDTO,
  ConsignmentNotesSearchDTO,
} from '@/types/contract';
import { mockGuestPickupQueue, mockGuestSessionReject, mockPickupGuiaRows, mockVoidPickupRowLabel } from './api/mock-contacto';
import { mockExternalTrackingFor, mockExternalTrackingRows } from './mock/external-tracking';
import * as m4ship from './mock/m4-ship';
import * as sdx from './mock/skydropx';
import * as spendMock from './mock/spend-alerts';
import { mockPnlWithComparison } from './mock/period-compare';
import { mockPnlCalendar, mockPnlReport } from './mock/pnl-lines';
import * as repA from './api/reports-a';
import type { BuylistProfitDTO, BuylistSeriesDTO, FixedCostsDTO, HeadlineDTO, InventoryAgingDTO, OperationsFlowDTO, PnlCumulativeSeriesDTO, ReportArea, ReportSettingsDTO, ReportSettingsPatch } from '@/types/reports-a';
import * as repAMock from './mock/reports-a';
import * as fixedMock from './mock/fixed-costs-store';
import { fetchPnlCalendar, fetchPnlReport, type PnlCalendarParams, type PnlReportRange } from './api/reports-pnl';
import { orderUnassignedCount, mockRemediedLines } from './api/vault-unassigned';
import { MOCK_CUSTOMER_PIECE, normalizeFolioInput, realGetInventoryByFolio, type PieceByFolioDTO } from './api/inventory-folio';
import type { PnlCalendarDTO, PnlReportDTO } from '@/types/reports-pnl';
import * as salesMock from './mock/sales';
import type { PeriodKind, SalesReportDTO, SalesReportParams, SalesTodayDTO } from '@/types/contract';
import { OWNER_ONLY_SETTING_DTO_KEYS } from '@/types/contract';
import type { PublicShippingRuleDTO } from '@/types/contract';
import { matchNeighborhood } from './address-rules';
import { isValidMxPhone, normalizeMxPhone } from './phone';
import { normalizeNamePart, validateFirstLast, validateNamePart } from './person-name/validate';
import * as wishlistMock from './mock/wishlist';
import type {
  WishlistCreateRequest,
  WishlistDemandParams,
  WishlistDemandResponse,
  WishlistItemDTO,
  WishlistMailActionRequest,
  WishlistMailActionResponse,
  WishlistMaxPct,
  WishlistPreviewResponse,
  WishlistResponse,
} from '@/types/contract';

/**
 * PERF portada (§DYN.3): literal horneado por `next.config.mjs` (`useMocksBuild`). En un build sin
 * mocks vale `false` en tiempo de compilación, el minificador pliega `(MOCKS_BUILD && config.useMocks)`
 * y poda las ramas mock de este fichero; los módulos `./mock/*` ya llegan vacíos (alias del build).
 * `config.useMocks` sigue siendo el interruptor en runtime (las pruebas lo alternan).
 */
const MOCKS_BUILD = process.env.NEXT_PUBLIC_USE_MOCKS === 'true';

// §CREDITO-TIENDA: mismo cableado que abajo.
registerStoreCreditMock(() => (MOCKS_BUILD && config.useMocks ? mockCredit.storeCreditMock : null));

// §BOUNTY-SUGERENCIAS y §AUTO-ENLACE: sus `lib/api/*` no importan `lib/mock`; el mock se cablea aquí.
registerBountySuggestionsMock((one) =>
  MOCKS_BUILD && config.useMocks
    ? new Promise((res, rej) => setTimeout(() => { try { res(mockBountySuggestions(one)); } catch (e) { rej(e); } }, 120))
    : null);
registerLinkExceptionsMock({
  list: () => (MOCKS_BUILD && config.useMocks ? new Promise((res) => setTimeout(() => res(mockLinkExceptions()), 200)) : null),
  confirm: (setId, groupId) =>
    MOCKS_BUILD && config.useMocks ? new Promise((res, rej) => setTimeout(() => { try { res(mockLinkConfirm(setId, groupId)); } catch (e) { rej(e); } }, 400)) : null,
});
registerAutoLinkDialMock((on) =>
  MOCKS_BUILD && config.useMocks ? new Promise<void>((res) => setTimeout(() => { mockSetAutoLink(on); res(); }, 200)) : null);
registerFinishReviewMock({
  list: () => (MOCKS_BUILD && config.useMocks ? new Promise((res) => setTimeout(() => res(mockFinishReview()), 200)) : null),
  decide: (id, d, f) =>
    MOCKS_BUILD && config.useMocks ? new Promise((res, rej) => setTimeout(() => { try { res(mockFinishDecision(id, d, f)); } catch (e) { rej(e); } }, 400)) : null,
});
registerLinkReviewMock({
  cards: (setId) => (MOCKS_BUILD && config.useMocks ? new Promise((res) => setTimeout(() => res(mockSetCards(setId)), 200)) : null),
  confirm: (setId, cardId, productId) =>
    MOCKS_BUILD && config.useMocks ? new Promise((res, rej) => setTimeout(() => { try { res(mockCardConfirm(setId, cardId, productId)); } catch (e) { rej(e); } }, 300)) : null,
  runs: () => (MOCKS_BUILD && config.useMocks ? new Promise((res) => setTimeout(() => res(mockAutoLinkRuns()), 200)) : null),
  unlink: () => (MOCKS_BUILD && config.useMocks ? new Promise<{ unlinked: number; pricesRemoved: number }>((res) => setTimeout(() => res({ unlinked: 30, pricesRemoved: 30 }), 300)) : null),
});
registerLinkRepairMock((setId) =>
  MOCKS_BUILD && config.useMocks ? new Promise((res, rej) => setTimeout(() => { try { res(mockLinkRepair(setId)); } catch (e) { rej(e); } }, 400)) : null);

// MOCK: pendiente de contrato/backend real — simula latencia mínima de red.
const delay = <T>(value: T, ms = 120): Promise<T> =>
  new Promise((resolve) => setTimeout(() => resolve(value), ms));

/** Parámetros de paginación comunes de las ramas mock. */
interface PageParams {
  page?: number;
  pageSize?: number;
}

/**
 * Paginación local para las ramas mock (deuda techlead Ola 1 #1: helper ÚNICO en vez de
 * slices duplicados en getAdminShipments/getAdminUsers/searchBuylistCards/getAuditLog).
 */
function paginate<T>(rows: T[], params: PageParams = {}): Paginated<T> {
  const pageSize = params.pageSize ?? 20;
  const page = params.page ?? 1;
  const start = (page - 1) * pageSize;
  return { data: rows.slice(start, start + pageSize), page, pageSize, total: rows.length };
}

/**
 * MOCK: traduce los errores internos de fixtures (que no importan ApiClientError) al
 * error del contrato, para que la UI reciba el MISMO shape con backend real o mock.
 */
function translateFixtureError(e: unknown): unknown {
  if (e instanceof fx.ApiFixtureNotFound) {
    return new ApiClientError(404, { code: 'NOT_FOUND', message: e.message });
  }
  if (e instanceof fx.ApiFixtureError) {
    return new ApiClientError(e.status, { code: e.code, message: e.message, details: e.details });
  }
  return e;
}

// MOCK (deuda techlead Ola 1 #2): generadores compartidos de ids de job y contraseñas
// temporales de las ramas mock (antes duplicados inline en 5 sitios).
function mockJobId(): string {
  return `job-${Math.floor(Math.random() * 9000 + 1000)}`;
}
function mockTempPassword(): string {
  return `Tmp-${Math.random().toString(36).slice(2, 8)}-${Math.random().toString(36).slice(2, 6)}`;
}

// ---------- Catálogo / "Compra" (contrato §2) ----------
// v1.44-graded-estimate: `grading_showcase` es un orden que RESUELVE EL SERVIDOR y cuyo nombre es
// deliberadamente neutro (no nombra el criterio). Solo es válido junto a `gradingHighlight: true`.
export type CatalogSort = 'price_asc' | 'price_desc' | 'newest' | 'grading_showcase';

/**
 * ⛔ **v1.73 (D-EQ-3, contrato §2) — `GET /catalog/cards` es la rejilla de SINGLES: `sealed` SALE
 * del dominio de `?productType=`.** No es una preferencia de UI: el backend excluye el sellado de
 * esa consulta de forma ESTRUCTURAL (guardarraíl `H9`, `singlesPublishedWhere` añade
 * `productType: { not: 'sealed' }`), así que pedirlo eran dos cláusulas contradictorias en un `AND`.
 *
 * MEDIDO POR HTTP (2026-09-13, stack nativo real, con UN sellado `box` PUBLICADO —
 * `GET /catalog/sealed` ⇒ `total: 1`): `GET /catalog/cards?productType=sealed` ⇒ **`total: 0`**;
 * `?sealedSubtype=box` ⇒ **`total: 0`**. El tipo lo hace inexpresable en vez de dejarlo
 * a la disciplina de quien escriba la próxima llamada. El sellado se pide por `getSealedGroups`
 * (§2-S).
 */
export type CatalogProductType = Exclude<ProductType, 'sealed'>;

export interface CatalogFilters {
  q?: string;
  setId?: string;
  /** una o varias rarezas crudas (valor tal cual pokemontcg.io); se manda como CSV a la API */
  rarity?: string[];
  /** ⛔ `sealed` NO: v1.73 lo sacó del dominio de este endpoint. Ver `CatalogProductType`. */
  productType?: CatalogProductType;
  condition?: RawCondition;
  /** v1.6-finish: filtra por InventoryItem.finish (normal | reverse_holo | holofoil | first_edition_holofoil). */
  finish?: Finish;
  minPriceCents?: number;
  maxPriceCents?: number;
  sort?: CatalogSort;
  page?: number;
  pageSize?: number;
  /**
   * v1.50-graded-estimate (§O.3(3)): vitrina «Joyas para gradear» del home. **Solo se acepta
   * `true`** (fail-closed: un `false` «filtrando lo no destacado» sería una superficie comercial
   * invertida). Presente ⇒ el servidor devuelve únicamente los grupos que pasan el gate de ROI.
   * `data: []` ES la señal normativa de «no renderizar la vitrina completa».
   */
  gradingHighlight?: true;
  /** §IDS.5 (v1.116⟨ids⟩): idioma de la pieza (§0-Q, `CardLanguage`). Sin filtro, todo (521). */
  language?: CardLanguage;
  /** §IDS.5: «Cartas de liga y promos». Solo se acepta `true` (sin filtro, todo). */
  stamped?: true;
}

/**
 * v1.38-grouped-listings (P-30): GET /catalog/cards devuelve el shape AGRUPADO
 * (`GroupedListingSummaryDTO[]`, v2.1.9/D2), UNA publicación por (carta, productType, gradeKey,
 * finish) con
 * `stockCount`, no una fila por copia física. `total` = nº de GRUPOS. El re-quote/cobro sigue
 * siendo por-pieza (GET /catalog/listings/:inventoryItemId, sin cambio).
 */
export async function getCatalog(
  filters: CatalogFilters = {},
  server?: ServerReadOptions,
): Promise<GroupedListingListResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const query: Record<string, string | number | undefined> = {
      q: filters.q,
      setId: filters.setId,
      // La API recibe la rareza CRUDA; multi-select se envía como CSV.
      rarity: filters.rarity && filters.rarity.length ? filters.rarity.join(',') : undefined,
      productType: filters.productType,
      condition: filters.condition,
      finish: filters.finish,
      // ⛔ v1.73: `sealedSubtype` RETIRADO del contrato de este endpoint (era estructuralmente
      // vacío por `H9`). Su sustituto EXACTO y ya conforme es `getSealedGroups` (§2-S).
      minPriceCents: filters.minPriceCents,
      maxPriceCents: filters.maxPriceCents,
      sort: filters.sort,
      page: filters.page,
      pageSize: filters.pageSize,
      // v1.50: solo se manda cuando es `true`; omitido ⇒ comportamiento idéntico a hoy.
      gradingHighlight: filters.gradingHighlight ? 'true' : undefined,
      // §IDS.5: `language` y `stamped=true` (omitidos ⇒ el cuerpo de hoy).
      language: filters.language,
      stamped: filters.stamped ? 'true' : undefined,
    };
    return apiRequest<GroupedListingListResponse>('/catalog/cards', { query, ...serverInit(server) });
  }
  // v1.50 (paridad con el contrato): `sort=grading_showcase` SIN `gradingHighlight=true` es un
  // 400 GRADING_SORT_REQUIRES_FILTER — si se aceptara, los grupos no destacados irían a la cola con
  // clave de orden indefinida y la vitrina podría pintarlos al paginar.
  if (filters.sort === 'grading_showcase' && !filters.gradingHighlight) {
    throw new ApiClientError(400, {
      code: 'GRADING_SORT_REQUIRES_FILTER',
      message: 'sort=grading_showcase requires gradingHighlight=true',
    });
  }
  // MOCK: filtra las PIEZAS publicadas (raw/graded; el sellado tiene su propio catálogo, H9) y
  // luego AGRUPA por (carta, productType, gradeKey, finish). Los filtros de precio/orden aplican
  // sobre el GRUPO (§4.9): salePriceCents del grupo = el mínimo de sus piezas.
  let pieces = [...fx.mockListings];
  if (filters.q) {
    const q = filters.q;
    pieces = pieces.filter((l) => mockCardMatchesQuery(l.card, q));
  }
  if (filters.setId) pieces = pieces.filter((l) => l.card.setId === filters.setId);
  if (filters.rarity && filters.rarity.length) {
    const set = new Set(filters.rarity);
    pieces = pieces.filter((l) => set.has(l.card.rarity));
  }
  if (filters.productType) pieces = pieces.filter((l) => l.productType === filters.productType);
  if (filters.condition) pieces = pieces.filter((l) => l.rawCondition === filters.condition);
  if (filters.finish) pieces = pieces.filter((l) => l.finish === filters.finish);
  // MOCK §IDS.5: idioma y «Cartas de liga y promos».
  if (filters.language) pieces = pieces.filter((l) => l.version.language === filters.language);
  if (filters.stamped) pieces = pieces.filter((l) => l.version.stamp != null);
  // v1.50.2: la rejilla usa el DTO del Summary (sin `priceBasis`/`referenceValue`, con el marcador
  // `gradingHighlight` ya resuelto por el servidor).
  let data = fx.groupMockSummaries(pieces);
  /*
   * ⛔ §M10-IVA.3 — el filtro y el orden de precio van contra **`displayPriceCents`**, la cifra que
   * el cliente ve. Filtrar por la base limpia haría que «hasta MX$100» dejara fuera piezas que la
   * teja rotula en MX$100 — el filtro y la vitrina discreparían **sobre el mismo número**.
   */
  if (filters.minPriceCents != null)
    data = data.filter((g) => g.displayPriceCents >= filters.minPriceCents!);
  if (filters.maxPriceCents != null)
    data = data.filter((g) => g.displayPriceCents <= filters.maxPriceCents!);
  if (filters.sort === 'price_asc') data.sort((a, b) => a.displayPriceCents - b.displayPriceCents);
  if (filters.sort === 'price_desc') data.sort((a, b) => b.displayPriceCents - a.displayPriceCents);
  // v1.50: la vitrina «Joyas para gradear» = subconjunto YA CURADO del catálogo (mismo DTO, misma
  // teja). El filtro es la PRESENCIA del marcador; el orden lo dicta el fixture (lo resolvió el
  // servidor). El cliente no reevalúa el gate ni deriva ganancia/costo alguno.
  if (filters.gradingHighlight) {
    data = data.filter((g) => !!g.gradingHighlight);
    if (filters.sort === 'grading_showcase') {
      const order = fx.mockGradingShowcaseCardIds;
      const rank = (g: GroupedListingSummaryDTO) => {
        const i = order.indexOf(g.card.id);
        return i === -1 ? Number.MAX_SAFE_INTEGER : i;
      };
      data.sort(
        (a, b) =>
          rank(a) - rank(b) ||
          a.representativeInventoryItemId.localeCompare(b.representativeInventoryItemId),
      );
    }
  }
  const pageSize = filters.pageSize ?? 20;
  // §SSR-CATALOGO: el mock pagina como el backend (una página fuera de rango sale vacía con su `total`, no repite la 1).
  const page = Math.max(1, filters.page ?? 1);
  return delay({ data: data.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: data.length });
}

/**
 * v1.113⟨portada⟩ (§DYN.6.2): opciones de una lectura PÚBLICA hecha en el servidor (la portada), para la caché de datos
 * de Next. Mismo endpoint y misma forma que en el cliente: solo cambia cuánto se cachea.
 */
export interface ServerReadOptions {
  next?: { revalidate?: number; tags?: string[] };
  /** TL-MKT2-1: la aborta el tope de SSR (`withAbortBudget`) si el backend no responde a tiempo. */
  signal?: AbortSignal;
  /** B-R2: cabeceras de la respuesta (el SSR del catálogo lee `Date`, la hora real de la lectura cacheada). */
  onHeaders?: (headers: Headers) => void;
}

/**
 * TL-MKT3-1 — las opciones de servidor viajan ENTERAS a `apiRequest` (antes cada lectura tomaba solo una parte: la ficha
 * ignoraba `next`, catálogo/portada/envío ignoraban `signal`). Se copian campo a campo, no con `...server`: una función
 * que react-query usa como `queryFn` recibe su contexto en este argumento y no debe arrastrar `queryKey`/`meta`.
 */
function serverInit(server?: ServerReadOptions): ServerReadOptions {
  if (!server) return {};
  const { next, signal, onHeaders } = server;
  return { next, signal, onHeaders };
}

/**
 * Destacadas del día (contrato `GET /catalog/featured`, §DYN.2, `@Public`). Sin parámetros: la selección es la misma
 * para todos durante el día (I-2). `data: []` es un estado correcto: el carrusel se pinta como «sin piezas» y ⛔ nunca
 * cae a «las más caras» (I-1).
 */
export async function getFeatured(server?: ServerReadOptions): Promise<FeaturedResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<FeaturedResponse>('/catalog/featured', serverInit(server));
  return delay(fx.mockFeatured());
}

/** Facetas dinámicas de Compra (contrato GET /catalog/facets, v1.1). */
export async function getCatalogFacets(): Promise<CatalogFacetsDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<CatalogFacetsDTO>('/catalog/facets');
  return delay(fx.mockFacets);
}

/**
 * Sets con inventario PUBLICADO, para el dropdown/filtro de texto de Compra
 * (contrato `GET /catalog/sets`).
 *
 * ⛔ **`CardSetDTO` NO trae `logoUrl` y es normativo** (§4.41.5 «NO entra»): esta superficie es
 * texto, no tejas. El fixture es `mockCatalogSets` —la proyección SIN la columna— y no
 * `mockSets`: servir la tabla cruda hacía que en modo mock este endpoint rindiera un campo que
 * el backend real nunca manda (DT-Gd).
 */
export async function getSets(): Promise<CardSetDTO[]> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<{ data: CardSetDTO[] }>('/catalog/sets');
    return res.data;
  }
  // v1.33 (P-27, §4.31d): el backend pliega el subset de un master combinado en el principal
  // (Celebrations una vez, con `partSetIds`). El mock reproduce ese plegado para el dropdown de Compra.
  return delay(fx.foldSetsForDropdown(fx.mockCatalogSets));
}

export async function getListing(inventoryItemId: string): Promise<ListingDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<ListingDTO>(`/catalog/listings/${inventoryItemId}`);
  const found = fx.mockListings.find((l) => l.inventoryItemId === inventoryItemId);
  if (!found) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Listing not found' });
  return delay(found);
}

/**
 * v1.38-grouped-listings (P-30): GET /catalog/cards/:cardId devuelve
 * `{ card, listings: GroupedListingDTO[], units: ListingDTO[] }`. `listings` = grupos (la grilla de
 * la ficha); `units` = piezas por-pieza (cheapest-first) para el add-to-cart por `inventoryItemId` y
 * el `certNumber` de cada slab en graded.
 */
export async function getCardDetail(cardId: string, server?: ServerReadOptions): Promise<GroupedListingDetailResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<GroupedListingDetailResponse>(`/catalog/cards/${cardId}`, serverInit(server));
  }
  try {
    return await delay(fx.mockGroupedDetail(cardId));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

// ---------- Decks Meta (§13) ----------
// El carrito sigue siendo de cliente (useCart, array de inventoryItemId): estas lecturas
// devuelven los `inventoryItemId` a agregar «de jalón»; no hay carrito servidor nuevo.

/** §13 `GET /decks-meta` — top-10 del meta publicado, ordenado por rank, con cita de fuente. */
export async function getDecksMeta(): Promise<DecksMetaListResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<DecksMetaListResponse>('/decks-meta');
  return delay(mockDecksMeta.mockDecksMetaList);
}

/** §13 `GET /decks-meta/:slug` — deck + disponibilidad por línea. `slug` desconocido ⇒ 404 DECK_NOT_FOUND. */
export async function getDeckMeta(slug: string): Promise<DeckMetaDetailResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<DeckMetaDetailResponse>(`/decks-meta/${slug}`);
  // MOCK §AC.8: `basicEnergy` por línea y `energyBundle` (con `pullToken`) en la raíz.
  return delay(mockAcc.mockDecorateDeck(mockDecksMeta.mockDeckMetaDetail(slug)));
}

/**
 * §13 `POST /decks-meta/paste` — texto (formato Limitless) → misma vista de disponibilidad que el
 * detalle. Texto vacío / sin líneas válidas ⇒ `422 DECK_LIST_UNPARSEABLE`. Rate-limited (`429`).
 */
export async function pasteDeckList(text: string): Promise<DeckMetaPasteResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<DeckMetaPasteResponse>('/decks-meta/paste', { method: 'POST', body: { text } });
  }
  // MOCK: reproduce el candado del contrato — texto vacío ⇒ 422 (mismo shape que el backend real).
  if (!text.trim()) {
    throw new ApiClientError(422, {
      code: 'DECK_LIST_UNPARSEABLE',
      message: 'El texto está vacío o no tiene ninguna línea válida.',
    });
  }
  // MOCK §AC.8 (P-EN-7): energías ligadas por línea, ⛔ sin `energyBundle` ni `pullToken`.
  const pasted = mockDecksMeta.mockDeckMetaPaste(text);
  return delay({ ...pasted, groups: mockAcc.mockDecorateGroups(pasted.groups) });
}

/**
 * §13 Fase 2 — ADMIN dry-run: `GET /admin/decks-meta/preview` (rol `vault_operator+`). Corre el
 * pipeline REAL en dry-run y devuelve el reporte INLINE sin escribir nada. ⚠️ Egress real a un
 * tercero (Limitless) ⇒ tarda ~1-2 min y puede fallar por red; el llamador muestra carga y reintento.
 */
export async function getDecksMetaPreview(
  opts: { onEnqueued?: (e: DecksMetaJobEnqueued) => void; signal?: AbortSignal } = {},
): Promise<DecksMetaPreviewResponse> {
  // §DECKS-TOP-FUENTE: el GET síncrono corre ~61 s (riesgo de timeout) ⇒ POST dryRun:true + sondeo.
  if (!(MOCKS_BUILD && config.useMocks)) return runDecksMetaRefreshJob({ dryRun: true, ...opts });
  // MOCK: el reporte de ejemplo es instantáneo (el backend real dispara el egress lento).
  return delay(mockDecksMeta.mockDecksMetaPreview, 400);
}

/**
 * §13 Fase 2 — ADMIN super_admin: dispara la publicación REAL inmediata del refresh de decks meta
 * (`POST /admin/jobs/decks-meta-refresh`, 202). Corre el pipeline en vivo RESPETANDO el dial:
 * `off` ⇒ no publica ({skipped:'DIAL_OFF'}); `on` ⇒ jala de Limitless y publica si el canary pasa.
 * Asíncrono (§DECKS-TOP-FUENTE): encola (202) y sondea cada 3 s; ~1-2 min. Mismo shape que el preview (`DecksMetaPreviewResponse`).
 */
export async function runDecksMetaPublishNow(
  opts: { onEnqueued?: (e: DecksMetaJobEnqueued) => void; signal?: AbortSignal } = {},
): Promise<DecksMetaPreviewResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return runDecksMetaRefreshJob(opts);
  return delay(mockDecksMeta.mockDecksMetaPublishNow, 500);
}

/**
 * §13 Fase 2 — ADMIN: estado ACTUAL del dial de auto-fetch (`GET /admin/decks-meta/dial`,
 * `vault_operator+`, sólo lectura). Fail-closed: keys ausentes ⇒ `{ autofetch:'off',
 * autopublish:false }`. El PUT es super_admin (encenderlo dispara egress real + publicación).
 */
export async function getDecksMetaDial(): Promise<DecksMetaDialDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<DecksMetaDialDTO>('/admin/decks-meta/dial');
  return delay(mockDecksMeta.getMockDial());
}

/**
 * §13 Fase 2 — ADMIN: escribe el dial (`PUT /admin/decks-meta/dial`, **super_admin sólo**). Patch
 * parcial; devuelve el `{ autofetch, autopublish }` nuevo. Un `vault_operator` recibe `403 FORBIDDEN`
 * (el front esconde la edición; el backend es la autoridad). `400 VALIDATION_ERROR` en enum/boolean
 * inválidos. AUDITADO server-side (old→new).
 */
export async function setDecksMetaDial(
  patch: DecksMetaDialUpdateRequest,
): Promise<DecksMetaDialDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<DecksMetaDialDTO>('/admin/decks-meta/dial', { method: 'PUT', body: patch });
  }
  return delay(mockDecksMeta.setMockDial(patch));
}

// ---------- Bóveda / portafolio ----------
export async function getHoldings(): Promise<HoldingsResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<HoldingsResponse>('/vault/holdings');
  // MOCK §3 v1.80.1/v1.80.7: `replacement` (caso «Por reponer») y `withdrawable`+`withdrawableReason` se
  // derivan del servidor falso con UN cuerpo (invariante `withdrawable === (withdrawableReason === null)`).
  const data = fx.mockHoldings.map((h) => ({ ...h, ...m4ship.mockHoldingWithdrawabilityOf(h) }));
  return delay({ data, portfolio: fx.mockPortfolio });
}

/**
 * "Mi bóveda como master set" (contrato §3 · GET /vault/master-sets, `customer`,
 * v1.20-master-set-everywhere). Mismo shape que el índice admin con scope="user_vault" y
 * owner = el propio usuario (sin email). Solo sets con ≥1 pieza del usuario.
 */
export async function getVaultMasterSets(
  filters: MasterSetIndexFilters = {},
): Promise<MasterSetIndexResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<MasterSetIndexResponse>('/vault/master-sets', {
      query: { q: filters.q, page: filters.page, pageSize: filters.pageSize, sort: filters.sort },
    });
  }
  return delay(
    fx.mockMasterSetIndex(filters, {
      kind: 'user_vault',
      owner: fx.mockSelfVaultOwner,
      holdings: fx.mockHoldings,
      includeBuyable: true,
    }),
  );
}

/**
 * Binder de MI bóveda (contrato §3 · GET /vault/master-sets/:setId, `customer`, v1.20).
 * Funciona para CUALQUIER set del catálogo (los huecos son los faltantes del usuario).
 * ÚNICA vista con `buyable` por variante faltante (pieza listed más barata o null).
 */
export async function getVaultMasterSetBinder(setId: string): Promise<MasterSetBinderResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<MasterSetBinderResponse>(`/vault/master-sets/${setId}`);
  }
  try {
    return await delay(
      fx.mockMasterSetBinder(setId, {
        kind: 'user_vault',
        owner: fx.mockSelfVaultOwner,
        holdings: fx.mockHoldings,
        includeBuyable: true,
      }),
    );
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** Serie de tendencia del portafolio (contrato GET /vault/portfolio/history, v1.1). */
export async function getPortfolioHistory(
  range: PortfolioRange = '1m',
): Promise<PortfolioHistoryResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<PortfolioHistoryResponse>('/vault/portfolio/history', { query: { range } });
  }
  return delay(fx.generatePortfolioHistory(range));
}

/**
 * Serie PÚBLICA del valor de mercado del "set destacado" para el hero de la home
 * (contrato GET /catalog/featured-set/value-history, v1.9-set-chart). El set destacado
 * lo resuelve el backend (env HOME_FEATURED_SET_ID + fallback); el front NO envía ni
 * hardcodea id. `set` puede ser null (no hay CardSet para graficar → el hero degrada).
 */
export async function getFeaturedSetValueHistory(
  range: SetValueRange = '1m',
): Promise<SetValueHistoryResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SetValueHistoryResponse>('/catalog/featured-set/value-history', {
      query: { range },
    });
  }
  return delay(fx.generateFeaturedSetValueHistory(range));
}

// ---------- Sellado / producto cerrado (contrato §2-S, §3, §M2, v1.23-sealed-sales) ----------
export type SealedSort = 'price_asc' | 'price_desc' | 'newest';

export interface SealedFilters {
  setId?: string;
  sealedSubtype?: SealedSubtype;
  condition?: SealedCondition;
  q?: string;
  sort?: SealedSort;
  page?: number;
  pageSize?: number;
}

/**
 * Grid AGREGADO del sellado publicado (contrato GET /catalog/sealed, `public`). Agrupa piezas
 * idénticas (producto TCGCSV + condición) → "N disponibles"; solo grupos con ≥1 pieza vendible.
 * La condición SEPARA grupos (una tarjeta mint, otra minor_box_damage).
 */
export async function getSealedGroups(
  filters: SealedFilters = {},
  server?: ServerReadOptions,
): Promise<SealedGroupListResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedGroupListResponse>('/catalog/sealed', {
      query: {
        setId: filters.setId,
        sealedSubtype: filters.sealedSubtype,
        condition: filters.condition,
        q: filters.q,
        sort: filters.sort,
        page: filters.page,
        pageSize: filters.pageSize,
      },
      ...serverInit(server),
    });
  }
  let data = [...fx.mockSealedGroups];
  if (filters.setId) data = data.filter((g) => g.card.setId === filters.setId);
  if (filters.sealedSubtype) data = data.filter((g) => g.sealedSubtype === filters.sealedSubtype);
  if (filters.condition) data = data.filter((g) => g.sealedCondition === filters.condition);
  if (filters.q) {
    const q = filters.q.toLowerCase();
    data = data.filter((g) => g.productName.toLowerCase().includes(q));
  }
  if (filters.sort === 'price_asc') data.sort((a, b) => a.fromPriceCents - b.fromPriceCents);
  if (filters.sort === 'price_desc') data.sort((a, b) => b.fromPriceCents - a.fromPriceCents);
  // §SSR-SELLADO: el mock pagina como el backend (una página fuera de rango sale vacía, no repite la 1).
  const pageSize = filters.pageSize ?? 20;
  const page = filters.page ?? 1;
  return delay({ data: data.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: data.length });
}

/**
 * Ficha de un producto sellado (contrato GET /catalog/sealed/:inventoryItemId, `public`). Devuelve
 * el grupo + TODAS las piezas disponibles (ListingDTO, más baratas primero) para elegir cantidad, y
 * el estado de los feature-flags (trendEnabled/restockEnabled).
 */
export async function getSealedGroupDetail(
  inventoryItemId: string,
  server?: ServerReadOptions,
): Promise<SealedGroupDetailResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedGroupDetailResponse>(`/catalog/sealed/${inventoryItemId}`, serverInit(server));
  }
  try {
    return await delay(fx.mockSealedGroupDetail(inventoryItemId));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * ⭐ v1.96⟨mkt-tienda⟩ `GET /catalog/sitemap` (`public`, contrato §MKT.B) — feed liviano de todo lo
 * indexable (una entrada por ficha a la venta: carta publicada + grupo de sellado) para que
 * `src/app/sitemap.ts` genere `sitemap.xml`. ⛔ No paginado. En modo MOCK se compone de las fixtures
 * publicadas (cartas de `mockGroupedDetail` vía listados + grupos de sellado).
 */
export async function getSitemap(): Promise<SitemapResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<SitemapResponse>('/catalog/sitemap');
  return delay(fx.mockSitemap());
}

/**
 * Tendencia de valor de mercado del producto sellado (contrato GET
 * /catalog/sealed/:inventoryItemId/value-history, FEATURE-FLAGGED `sealed_value_trend`).
 * ⭐ v1.90⟨miv⟩ (§MIV.3): tipo propio `SealedValueHistoryResponse` (con `display*`, el mercado con IVA).
 * El endpoint responde `404 FEATURE_DISABLED` si el dial está `off` (o
 * `404 NOT_FOUND` si la pieza no está mapeada → sin serie): el front oculta la gráfica limpio.
 */
export async function getSealedValueHistory(
  inventoryItemId: string,
  range: SetValueRange = '1m',
): Promise<SealedValueHistoryResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedValueHistoryResponse>(
      `/catalog/sealed/${inventoryItemId}/value-history`,
      { query: { range } },
    );
  }
  return delay(fx.generateSealedValueHistory(range));
}

/**
 * «Avísame cuando vuelva» (contrato POST /catalog/sealed/restock-subscriptions, FEATURE-FLAGGED
 * `sealed_restock_alerts`). Respuesta NEUTRA (no revela si el producto existe/está agotado). Con el
 * dial `off` responde `404 FEATURE_DISABLED` y el front oculta el CTA.
 */
// ⭐ errata v1.87.3⟨wishlist⟩ (B-1, §WSH.12): el cliente manda SOLO la pieza; el servidor deriva la identidad del
// producto (una sola regla de clave). Cuerpo estricto: los campos viejos (`cardId`/subtipo/condición) ⇒ `400`.
export interface RestockSubscriptionInput {
  email: string;
  inventoryItemId: string;
}
export async function subscribeSealedRestock(
  input: RestockSubscriptionInput,
): Promise<{ subscribed: true }> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<{ subscribed: true }>('/catalog/sealed/restock-subscriptions', {
      method: 'POST',
      body: input,
    });
  }
  // MOCK: el dial va seed `off` (fail-closed) → el endpoint respondería 404 FEATURE_DISABLED. El
  // mock lo simula para que el front ejercite el camino "flag apagado" sin backend.
  throw new ApiClientError(404, { code: 'FEATURE_DISABLED', message: 'sealed_restock_alerts is off' });
}

/** Pestaña "Sellado" de MI bóveda (contrato GET /vault/sealed, `customer`). */
export async function getVaultSealed(): Promise<VaultSealedResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<VaultSealedResponse>('/vault/sealed');
  return delay(fx.mockVaultSealed);
}

/** Pestaña "Sellado" de la bóveda de UN cliente (contrato GET /admin/vaults/:userId/sealed). */
export async function getAdminVaultSealed(userId: string): Promise<VaultSealedResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<VaultSealedResponse>(`/admin/vaults/${userId}/sealed`);
  return delay(fx.mockAdminVaultSealed(userId));
}

/** Spreads de VENTA del sellado (contrato GET /admin/pricing/sealed-spreads, `super_admin`). */
export async function getSealedSpreads(): Promise<SealedSpreadsDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<SealedSpreadsDTO>('/admin/pricing/sealed-spreads');
  return delay({
    spreadPctBySubtype: { ...fx.mockSealedSpreads.spreadPctBySubtype },
    fallbackPct: fx.mockSealedSpreads.fallbackPct,
  });
}

/**
 * Edita los spreads de venta del sellado y/o el fallback (contrato PUT
 * /admin/pricing/sealed-spreads). Semántica pct = markup ARRIBA de mercado (como ventas §4.14),
 * rango [0,1000]. Auditado. `salePriceCents = round(mercadoTCGCSV × (1 + spread/100))`.
 *
 * v2.1.9 — la petición es **PARCIAL y con tres estados** (`SealedSpreadsUpdateRequest`): se mandan
 * SOLO las llaves que el dueño tocó; `null` RETIRA la regla de esa presentación (vuelve al global).
 * No es reemplazo total a propósito: un cliente rancio que mandara «las cinco llaves de siempre»
 * borraría `upc`/`collection` en silencio, que es el bug de D3 reabierto desde el otro lado.
 */
export async function updateSealedSpreads(
  input: SealedSpreadsUpdateRequest,
): Promise<SealedSpreadsDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedSpreadsDTO>('/admin/pricing/sealed-spreads', {
      method: 'PUT',
      body: input,
    });
  }
  fx.setMockSealedSpreads(input.spreadPctBySubtype, input.fallbackPct);
  return delay({
    spreadPctBySubtype: { ...fx.mockSealedSpreads.spreadPctBySubtype },
    fallbackPct: fx.mockSealedSpreads.fallbackPct,
  });
}

// ---------- Admin M2 · config del «gancho de grading» (contrato §M2, `super_admin`) ----------
/**
 * Config completa del gancho (contrato `GET /admin/pricing/graded-estimates`). **Nada de esto viaja
 * al cliente**: es el gate de curaduría (escalones de costo + margen mínimo), la frescura y los
 * grados. `enabled` llega como **espejo read-only** del dial M10.
 */
export async function getGradedEstimateConfig(): Promise<GradedEstimateConfigDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<GradedEstimateConfigDTO>('/admin/pricing/graded-estimates');
  }
  return delay({
    ...fx.mockGradedEstimateConfig,
    gradingCostTiers: fx.mockGradedEstimateConfig.gradingCostTiers.map((t) => ({ ...t })),
  });
}

/**
 * Actualiza la config (contrato `PUT /admin/pricing/graded-estimates`). Body **parcial por campo**,
 * salvo `gradingCostTiers`, que se **reemplaza COMPLETO** cuando viene: un patch por fila no puede
 * validar contigüidad. `enabled` **no se envía nunca** (se edita en M10; el backend lo ignoraría).
 *
 * La validación I1–I7 (tabla no vacía, contigüidad sin huecos ni solapes, escalón final abierto,
 * `costMxnCents ≥ 1`…) es **server-side y fail-closed**; el editor la previene en cliente para no
 * gastar un viaje, pero **la fuente de verdad es el 422 del backend**, que se muestra tal cual.
 */
export async function updateGradedEstimateConfig(
  input: GradedEstimateConfigInput,
): Promise<GradedEstimateConfigDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<GradedEstimateConfigDTO>('/admin/pricing/graded-estimates', {
      method: 'PUT',
      body: input,
    });
  }
  // MOCK §DYN.3: el campo retirado ⇒ `422 VALIDATION_ERROR` `details.field`, antes de escribir nada (paridad con el backend).
  if ('ingestMaxCardsPerRun' in (input as Record<string, unknown>)) {
    throw new ApiClientError(422, {
      code: 'VALIDATION_ERROR',
      message: 'ingestMaxCardsPerRun was retired',
      details: { field: 'ingestMaxCardsPerRun' },
    });
  }
  fx.setMockGradedEstimateConfig(input);
  return delay({
    ...fx.mockGradedEstimateConfig,
    gradingCostTiers: fx.mockGradedEstimateConfig.gradingCostTiers.map((t) => ({ ...t })),
  });
}

/**
 * v1.113⟨portada⟩ (§DYN.4.6) — presupuesto de créditos PSA (`GET /admin/pricing/graded-estimates/budget`,
 * `super_admin`, solo lectura). Las cifras son del servidor; la pantalla no calcula ninguna.
 */
export async function getGradedEstimateBudget(): Promise<GradedEstimateBudgetDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<GradedEstimateBudgetDTO>('/admin/pricing/graded-estimates/budget');
  }
  return delay(fx.mockGradedEstimateBudget());
}

/**
 * Diagnóstico de CURADURÍA (contrato `GET /admin/pricing/graded-estimates/preview?cardId=`,
 * `super_admin`, **read-only, no toca dinero**). Responde «¿por qué esta carta no está destacada?»
 * y, sobre todo, **avisa ANTES de escribir**: `publishedSlabGrades` dice qué grados de esa carta
 * tienen slab publicado — capturar un ESTIMADO de uno de ellos devuelve `409` (INV-D, §O.8).
 *
 * Es el ÚNICO sitio donde los insumos del gate se exponen; **nunca** se pintan en el storefront.
 */
export async function getGradedEstimatePreview(
  cardId: string,
): Promise<GradedEstimatePreviewResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<GradedEstimatePreviewResponse>('/admin/pricing/graded-estimates/preview', {
      query: { cardId },
    });
  }
  return delay(fx.mockGradedEstimatePreview(cardId));
}

export interface GradedEstimateReviewFilters {
  /** Omitido ⇒ el backend aplica su default (los TRES motivos de coherencia). */
  reason?: GradedEstimateReviewReason[];
  page?: number;
  pageSize?: number;
}

/**
 * LISTA DE REVISIÓN del gancho (contrato `GET /admin/pricing/graded-estimates/review`, v1.50.3,
 * `super_admin`, read-only, paginada). **Es el criterio 111(e).**
 *
 * `preview` responde «¿por qué **esta** carta no está destacada?» y exige `cardId`: solo contesta si
 * **ya sospechabas**. Esto responde «¿de qué cartas debo sospechar?» — la pregunta que nadie podía
 * hacer. Es la **contrapartida** de no ocultar la cifra incoherente en la ficha: si la seguimos
 * mostrando, alguien tiene que enterarse.
 *
 * `reason` viaja como **CSV** (el contrato lo admite repetible o CSV; se elige CSV por ser una sola
 * clave de query y no depender del serializador de arrays).
 */
export async function getGradedEstimateReview(
  filters: GradedEstimateReviewFilters = {},
): Promise<GradedEstimateReviewResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<GradedEstimateReviewResponse>('/admin/pricing/graded-estimates/review', {
      query: {
        reason: filters.reason?.length ? filters.reason.join(',') : undefined,
        page: filters.page,
        pageSize: filters.pageSize,
      },
    });
  }
  return delay(fx.mockGradedEstimateReview(filters));
}

/**
 * **RETIRAR** el estimado de una carta y un grado (contrato `DELETE
 * /admin/pricing/graded-estimates/:cardId/:gradeValue`, §M2 v1.50.3-d, `super_admin`, **auditado**).
 *
 * **Es el otro verbo que `PROJECT.md` §O.7 pide** —«que el dueño la corrija con override **o la
 * descarte**»— y que hasta ahora no existía: el back-office solo podía **pisar** una cifra. Pisar no
 * es descartar: deja otra afirmación comercial en su lugar.
 *
 * Tres cosas que el llamador no puede reinterpretar:
 *  - **`404` = «no había nada que borrar»**, no un fallo del sistema. El contrato lo elige a
 *    propósito frente a un `200` silencioso, que le haría creer al operador que limpió algo.
 *  - **`409 GRADED_ESTIMATE_SLAB_PUBLISHED` = la guarda INV-D funcionando.** Con un slab publicado
 *    de ese grado la fila **ya no es un estimado**: es la referencia de mercado de una pieza física,
 *    y borrarla la dejaría sin sustento de precio (⇒ `PRICE_PENDING` ⇒ despublicada). El remedio es
 *    **repreciar con `intent:"market"`**, no insistir en borrar.
 *  - **`deletedCount` puede ser > 1**: el borrado se lleva TODAS las filas de la clave, sea cual sea
 *    su `capturedDate`. No se asume 1.
 */
export async function deleteGradedEstimate(
  cardId: string,
  gradeValue: string,
  finish: Finish,
): Promise<GradedEstimateDeleteResponse> {
  const path = `/admin/pricing/graded-estimates/${encodeURIComponent(cardId)}/${encodeURIComponent(gradeValue)}`;
  // §PSA-ACABADO (contrato §4, cambio rompiente): `finish` es OBLIGATORIO en query; borra solo ese acabado.
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<GradedEstimateDeleteResponse>(path, { method: 'DELETE', query: { finish } });
  }
  try {
    return await delay(fx.deleteMockGradedEstimate(cardId, gradeValue, finish));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

// ---------- Checkout / órdenes ----------
/**
 * ⭐⭐ **CRITERIO 196 — EL MOCK YA NO CONTRADICE AL SISTEMA REAL, y tenía DOS defectos, no uno.**
 *
 * El criterio lo escribe así: *«con el dial en un valor distinto del default, el modo mock no
 * muestra una cifra que el sistema real no produciría … lo que no puede es parecer real y estar
 * mal»*. Lo que había aquí parecía real y estaba mal por partida doble:
 *
 * **(1) El `16` clavado** (`const IVA_PCT = 16`, el hecho 11 de `PROJECT §Q`). Mover `ivaPct` desde
 * la pantalla de diales dejaba el checkout del mock en 16 % para siempre. **Ahora se lee de
 * `fx.mockSettings`**, que es el mismo objeto que esa pantalla escribe.
 *
 * **(2) ⭐ EL GROSS-UP NO LLEVABA EL IVA DE LA COMISIÓN, y eso NUNCA fue cierto** — ni antes del
 * corte del IVA. Medido contra `backend/src/common/money.ts:772` (`grossUpTotal`), que hace
 * `ceil((base + fixed×(1+ivaStripe)) / (1 − pct×(1+ivaStripe)))`: con base `11600` el backend cobra
 * **12469** y este mock cobraba **12345** — **124 centavos de menos por pedido**, en desarrollo y en
 * todo test que corra contra mocks. Era un defecto **preexistente** que el corte del IVA destapa,
 * ⛔ no una consecuencia de él.
 *
 * ⛔ **Y sigue sin multiplicar por su cuenta el precio de las piezas**: `displayPriceCents` llega ya
 * derivado del dial desde `fixtures.ts`. Aquí solo se **suma** y se aplica el gross-up.
 */
function mockIvaRatePct(): number {
  return fx.mockSettings.ivaPct;
}

/**
 * ⭐⭐ **EL DESGLOSE DEL MOCK, BAJO `IVA_INCLUSIVE`** (§M10-IVA.4).
 *
 * `subtotalCents` llega como **`Σ displayPriceCents`** ⇒ **ya lleva el IVA dentro**. De ahí salen
 * las dos reglas que este mock tiene que respetar para no mentir:
 *
 * - **El IVA es RESIDUAL**: `G − round(G / (1+r))` sobre el agregado `G = subtotal + envío`.
 *   ⛔ **Jamás `round(subtotal × r)`**, que es lo que había y que ahora cobraría el impuesto **dos
 *   veces** sobre un subtotal que ya lo trae.
 * - **`grossUpBase = subtotal + envío`**, ⛔ **NO `subtotal + iva`**. Esa suma es literalmente la
 *   mutación que el candado **`IVA-2`** declara roja: sobre un subtotal inclusivo produce
 *   **+13.6 % a todos los clientes, en silencio**.
 *
 * ⇒ La identidad que cumple, y que es la **(b)** del contrato:
 * `totalCents == subtotalCents + shippingFeeCents + processingFeeCents`. **El IVA no es sumando.**
 */
export function computeBreakdown(subtotalCents: number, shippingFeeCents?: number): BreakdownDTO {
  const ivaRatePct = mockIvaRatePct();
  const grossCents = subtotalCents + (shippingFeeCents ?? 0);
  const ivaCents = grossCents - Math.round(grossCents / (1 + ivaRatePct / 100));
  // D9 (2026-11-09): la comisión ya va DENTRO de cada precio exhibido ⇒ `total = subtotal + envío`, sin gross-up
  // ni renglón (`processingFeeCents = 0`, `feeConvention = FEE_INCLUDED`).
  const totalCents = grossCents;
  const processingFeeCents = 0;
  return {
    subtotalCents,
    ...(shippingFeeCents != null ? { shippingFeeCents } : {}),
    ivaCents,
    ivaRatePct,
    processingFeeCents,
    totalCents,
    currency: 'MXN',
    priceConvention: 'IVA_INCLUSIVE',
    ivaIncluded: true,
  };
}

/**
 * Breakdown en CEROS del contrato (v1.21.3): carrito 100 % no disponible ⇒ 200, nunca error.
 *
 * ⚠️ **`ivaCents: 0` aquí NO incumple `IVA-8(a)`** (*«el IVA jamás es 0»*): ese candado habla de una
 * **orden**, y esto no es una orden — es el desglose de **un carrito vacío**, donde todo vale 0
 * porque no hay nada que cobrar. La convención sí viaja, para que la pantalla no tenga que
 * adivinarla justo en el caso en que no hay cifras de las que deducirla.
 */
function zeroBreakdown(withShipping = false): BreakdownDTO {
  return {
    subtotalCents: 0,
    ivaCents: 0,
    ivaRatePct: mockIvaRatePct(),
    processingFeeCents: 0,
    totalCents: 0,
    currency: 'MXN',
    priceConvention: 'IVA_INCLUSIVE',
    ivaIncluded: true,
    ...(withShipping ? { shippingFeeCents: 0 } : {}),
  };
}

/**
 * Llaves EXACTAS de `OrderItemCardDTO` (contrato §4, v1.51-b), exportadas para el test que
 * las pinea (`api.checkout-quote.test.ts`).
 *
 * Historia, porque explica por qué este pin sigue vivo: el mock de este endpoint devolvía el
 * `CardDTO` COMPLETO del fixture, así que el carrito se veía impecable en `dev` y en los e2e
 * y llegaba a producción sin miniatura. Se corrigió a la forma que el backend servía entonces
 * (ocho campos, sin imagen) y el test se dejó fallando a propósito «hacia arriba»: cuando el
 * backend añadiera `imageSmallUrl`, el pin obligaría a mover mock y lista en el mismo commit.
 * Eso es lo que acaba de pasar (v1.51-b + backend 8c6f2ba): la novena llave ya está aquí.
 *
 * `productType` y `rawCondition` están en ESTA lista y NO al nivel del ítem — el preview es
 * `{ inventoryItemId, card, unitPriceCents }`, tres claves y ni una más.
 */
export const MOCK_QUOTE_CARD_KEYS = [
  'cardId',
  'name',
  'setName',
  'number',
  'productType',
  'rawCondition',
  'gradingCompany',
  'gradeValue',
  'imageSmallUrl',
] as const;

/**
 * MOCK §CELULAR: `@RequirePhone()` del servidor en las rutas de dinero (`POST /checkout/quote`, `/checkout/session`,
 * crear retiro `POST /shipments`, `POST /buylist/requests`): una cuenta con `phoneRequired:true` recibe
 * `422 PHONE_REQUIRED` ANTES de cualquier efecto. Sin sesión (invitado) no aplica.
 */
function mockRequirePhone(): void {
  // §NOMBRE-APELLIDO (`@RequireName()`, mismo sitio): `422 NAME_REQUIRED` antes de cualquier efecto.
  if (getStoredUser()?.nameRequired === true) {
    throw new ApiClientError(422, {
      code: 'NAME_REQUIRED',
      message: 'First and last name are required on the account',
      details: { field: 'firstName' },
    });
  }
  if (getStoredUser()?.phoneRequired === true) {
    throw new ApiClientError(422, {
      code: 'PHONE_REQUIRED',
      message: 'A mobile phone is required on the account',
      details: { field: 'phone' },
    });
  }
}

/**
 * Llaves EXACTAS de un `OrderItemPreview` (§4). El pin de que nada se cuela al nivel del ítem.
 * v1.68.1: `reservedByYou: true` es la única llave adicional posible y viaja SOLO cuando la pieza está
 * reservada por una orden propia (omitida cuando es falso) — no está aquí a propósito.
 */
export const MOCK_QUOTE_ITEM_KEYS = ['inventoryItemId', 'card', 'version', 'finishLabel', 'unitPriceCents'] as const;

export async function getCheckoutQuote(
  inventoryItemIds: string[],
  discountCode?: string,
  /** §BOVEDA-WA-ACC 2.1 (aditivo): accesorios y decks a bóveda. ⛔ Sin importes. Sin ellos, el cuerpo es el de hoy. */
  extras?: { accessoryLines?: AccessoryLineInput[]; deckPulls?: DeckPullInput[] },
  /** §CREDITO-TIENDA §6: solo viaja cuando el cliente marca «Usar mi crédito». */
  useStoreCredit?: boolean,
): Promise<CheckoutQuoteResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    // 💰 §DSC.6 / I-1: sin código el cuerpo es EXACTAMENTE el de hoy (la llave no viaja).
    return apiRequest<CheckoutQuoteResponse>('/checkout/quote', {
      method: 'POST',
      body: {
        inventoryItemIds,
        ...(extras?.accessoryLines?.length ? { accessoryLines: extras.accessoryLines } : {}),
        ...(extras?.deckPulls?.length ? { deckPulls: extras.deckPulls } : {}),
        ...discountCodeField(discountCode),
        ...(useStoreCredit ? { useStoreCredit: true } : {}),
      },
    });
  }
  mockRequirePhone();
  // MOCK v1.21.3-quote-prune: resolución POR ÍTEM. Un id que no está en los fixtures se
  // trata como pieza borrada (`cardName: null`); los fixtures no modelan el caso
  // «existe pero fuera de {listed, in_stock}» (cardName con nombre) — ese lo ejercita
  // el backend real y las pruebas de vista con el API mockeado.
  const unavailableItems: UnavailableCartItemDTO[] = inventoryItemIds
    .filter((id) => !fx.mockListings.some((l) => l.inventoryItemId === id))
    .map((id) => ({ inventoryItemId: id, cardName: null }));
  // v1.68 (§4-R): una pieza `reserved` por la orden de OTRO cliente no es vendible ⇒ el quote la
  // lista (con nombre: existe, pero está fuera de {listed, in_stock}) y la vista la poda. La
  // reserva PROPIA (v1.68.1 §4-R.5) va en `items[]` con `reservedByYou: true` y en `ownReservation`.
  const caller = mockCallerCustomer();
  const reservedByOthers = mockReservation.mockReservedByOthers(inventoryItemIds, caller);
  for (const id of reservedByOthers) {
    const listing = fx.mockListings.find((l) => l.inventoryItemId === id);
    unavailableItems.push({ inventoryItemId: id, cardName: listing?.card.name ?? null });
  }
  const reservedByYou = new Set(mockReservation.mockReservedByYou(inventoryItemIds, caller));
  const items = inventoryItemIds
    .filter((id) => !reservedByOthers.includes(id))
    .map((id) => fx.mockListings.find((l) => l.inventoryItemId === id))
    .filter((l): l is ListingDTO => !!l);
  // 422 PRICE_PENDING se evalúa DESPUÉS de la poda (solo ítems válidos), contrato §4.
  const pending = items.find((l) => !l.sellable);
  if (pending) throw new ApiClientError(422, { code: 'PRICE_PENDING', message: 'Item price pending' });
  const subtotal = items.reduce((s, l) => s + (l.displayPriceCents ?? 0), 0);
  // 💰 §DSC.4 (bóveda): `computeCartBreakdown(S')`; sin envío ⇒ un código de envío gratis da `NO_SHIPPING`.
  const dsc = mockVaultDiscount(items, discountCode, `user:${caller.kind === 'customer' ? caller.userId : 'anon'}`);
  const applied = dsc?.applied ?? null;
  return delay(mockCredit.checkoutQuote({
    // v1.51-b: `card` es un `OrderItemCardDTO` (§4) — snapshot congelado + `imageSmallUrl`
    // resuelta en lectura. Ya NO hace falta ningún `as unknown as`: el tipo del front y lo
    // que el backend sirve dicen por fin lo mismo.
    items: items.map((l) => ({
      inventoryItemId: l.inventoryItemId,
      card: fx.orderItemCard(l),
      // §IDS.5 (v1.116⟨ids⟩): la versión y el acabado de cliente de la línea, del servidor.
      version: l.version,
      finishLabel: l.finishLabel,
      // §M10-IVA.3 — `unitPriceCents` ES el `P` congelado, y §M10-IVA.4(a) exige
      // `Σ unitPriceCents == subtotalCents` EXACTO, sin deriva. §DSC I-3: con código, el COBRADO.
      ...mockUnitPrice(l.inventoryItemId, l.displayPriceCents ?? 0, applied),
      ...(reservedByYou.has(l.inventoryItemId) ? { reservedByYou: true as const } : {}),
    })),
    // MOCK: el simulador no guarda el desglose congelado de la orden; con `coversCart` el backend real
    // devuelve los precios de la orden (§4-R.5), aquí salen los del catálogo (misma cifra en fixtures).
    breakdown: items.length === 0 ? zeroBreakdown() : computeBreakdown(subtotal - (applied?.discountCents ?? 0)),
    unavailableItems,
    ownReservation: mockReservation.mockOwnReservation(inventoryItemIds, caller),
    // §DSC.6 / I-1: la llave solo existe si el request trajo código.
    ...(dsc ? { discount: dsc.dto } : {}),
  }, !!useStoreCredit));
}

/** 💰 §DSC.6 / I-1 — el campo del request: ausente (ni `null` ni `''`) cuando no hay código. */
function discountCodeField(discountCode: string | undefined): { discountCode?: string } {
  const c = discountCode?.trim();
  return c ? { discountCode: c } : {};
}

/**
 * §DSC I-3 + proyección de línea (v1.110.3): `unitPriceCents` es lo cobrado; `unitDiscountCents` y
 * `unitPriceBeforeDiscountCents` solo si la rebaja > 0 (I-1: omitidos si no). Lo arma el simulador (`mockProjectUnit`).
 */
function mockUnitPrice(
  id: string,
  priceCents: number,
  applied: { unitDiscounts: Map<string, number> } | null,
): { unitPriceCents: number; unitDiscountCents?: number; unitPriceBeforeDiscountCents?: number } {
  return mockDsc.mockProjectUnit(priceCents, applied?.unitDiscounts.get(id) ?? 0);
}

/** MOCK §DSC.4 — compra a bóveda con cuenta: líneas = piezas; `G = S'` sin envío. `null` sin código. */
function mockVaultDiscount(items: ListingDTO[], discountCode: string | undefined, customer: string | null) {
  if (!discountCode?.trim()) return null;
  return mockDsc.evaluateMockDiscount(discountCode, {
    destination: 'vault',
    customer,
    lines: items.map((l) => ({ id: l.inventoryItemId, kind: 'item' as const, scope: l.productType, priceCents: l.displayPriceCents ?? 0, quantity: 1 })),
    close: ({ subtotalCents }) => ({ ok: true, totalCents: computeBreakdown(subtotalCents).totalCents, shippingWaivedCents: 0 }),
  });
}

/** MOCK §DSC.6 — el `422`/`429` de la sesión: mismo resultado que el quote, sin escribir nada. */
function mockDiscountSessionError(dto: Exclude<DiscountQuoteDTO, { outcome: 'applied' }>): ApiClientError {
  const e = mockDsc.sessionErrorOf(dto);
  return new ApiClientError(e.status, { code: e.code, message: e.code, ...(e.details ? { details: e.details } : {}) });
}

/**
 * Genera un Idempotency-Key para los endpoints de pago (contrato §0/§4/§5). Evita crear
 * dos órdenes/envíos si el usuario re-envía por doble clic o reintento de red.
 */
function idempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * §MKT.H.2 — el objeto `measurement` de las tres peticiones que crean pedido o solicitud
 * (`/checkout/session`, `/checkout/guest/session`, `/buylist/requests`). `{}` con el modo `off`
 * horneado o sin elección del visitante: el body queda EXACTAMENTE como antes.
 */
export function measurementBodyField(): { measurement?: NonNullable<ReturnType<typeof measurementForRequest>> } {
  const m = measurementForRequest();
  return m ? { measurement: m } : {};
}

/** §CREDITO-TIENDA §6: sin crédito el cuerpo es el de siempre. */
function creditSessionField(expectedCreditCents: number | undefined) {
  return expectedCreditCents != null ? { useStoreCredit: true, expectedCreditCents } : {};
}

/**
 * Crea la sesión de checkout (contrato POST /checkout/session, §4): reserva los items, crea la
 * `Order` en `pending` y el `PaymentIntent` de Stripe. Devuelve `{ orderId, breakdown, stripe:{
 * paymentIntentId, clientSecret } }`. El `clientSecret` alimenta el `StripePaymentModal`; el pago
 * se asienta por webhook (`payment_intent.succeeded`), no por la respuesta a `confirmPayment`.
 *
 * TOCA DINERO. Errores del contrato: `403 EMAIL_NOT_VERIFIED` (correo sin verificar — el front
 * muestra el banner de verificación), `422 PRICE_PENDING`, `409 ITEM_UNAVAILABLE`.
 */
export async function createCheckoutSession(
  inventoryItemIds: string[],
  billingProfileId?: string,
  discountCode?: string,
  /** §LAK/§SPEI (aditivo): sin él, el cuerpo es el de hoy (`ship`/`card` por defecto en el servidor). */
  options?: {
    paymentMethod?: PaymentMethodKind;
    accessoryLines?: AccessoryLineInput[];
    deckPulls?: DeckPullInput[];
    /** §CREDITO-TIENDA §6: el crédito que la pantalla MOSTRÓ; si el servidor calcula otro ⇒ `409 STORE_CREDIT_CHANGED`. */
    expectedCreditCents?: number;
  },
): Promise<CheckoutSessionResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<CheckoutSessionResponse>('/checkout/session', {
      method: 'POST',
      // §MKT.H.2: `measurement` opcional; con el modo `off` (o sin elección) no viaja. §DSC.6: `discountCode` tampoco.
      body: {
        inventoryItemIds,
        billingProfileId,
        ...(options?.accessoryLines?.length ? { accessoryLines: options.accessoryLines } : {}),
        ...(options?.deckPulls?.length ? { deckPulls: options.deckPulls } : {}),
        ...(options?.paymentMethod === 'spei' ? { paymentMethod: 'spei' } : {}),
        ...creditSessionField(options?.expectedCreditCents),
        ...measurementBodyField(),
        ...visitOriginBodyField(),
        ...discountCodeField(discountCode),
      },
      headers: { 'Idempotency-Key': idempotencyKey() },
    });
  }
  mockRequirePhone();
  // MOCK: reusa el desglose del quote y devuelve un clientSecret simulado (el StripePaymentModal
  // en modo mock no llama a Stripe real). Replica el 422 PRICE_PENDING del contrato.
  const items = inventoryItemIds
    .map((id) => fx.mockListings.find((l) => l.inventoryItemId === id))
    .filter((l): l is ListingDTO => !!l);
  const pending = items.find((l) => !l.sellable);
  if (pending) throw new ApiClientError(422, { code: 'PRICE_PENDING', message: 'Item price pending' });
  const subtotal = items.reduce((s, l) => s + (l.displayPriceCents ?? 0), 0);
  const caller = mockCallerCustomer();
  // 💰 §DSC.4/§DSC.6: la sesión RECALCULA el código (precio que cambió, pausado…); si ya no aplica ⇒ 422 sin crear nada.
  const customer = `user:${caller.kind === 'customer' ? caller.userId : 'anon'}`;
  const dsc = mockVaultDiscount(items, discountCode, customer);
  if (dsc && !dsc.applied) throw mockDiscountSessionError(dsc.dto);
  // v1.68 (§4-R.2): la tabla de decisión del reintento del MISMO cliente (`lib/mock/reservation`).
  const out = mockCheckoutSessionOutcome(inventoryItemIds, caller, subtotal - (dsc?.applied?.discountCents ?? 0), null);
  if (dsc?.applied) {
    mockDsc.reserveMockDiscount({
      codeId: dsc.applied.codeId,
      customer,
      kind: 'order',
      folio: out.orderNumber ?? out.orderId,
      discountCents: dsc.applied.discountCents,
      shippingWaivedCents: 0,
      totalCents: out.breakdown.totalCents,
    });
  }
  if (options?.paymentMethod === 'spei') {
    if (!mockSpeiAvailable()) throw new ApiClientError(409, { code: 'SPEI_UNAVAILABLE', message: 'SPEI is not available' });
    const { stripe: _card, ...rest } = out;
    return delay({ ...rest, payment: mockSpeiPayment(out.breakdown.totalCents, out.orderNumber ?? 'TCG-000123'), ...(dsc?.applied ? { discount: dsc.dto } : {}) });
  }
  if (options?.expectedCreditCents != null) {
    const credit = mockCredit.checkoutQuote({ items: out.breakdown ? items.map((l) => ({ unitPriceCents: l.displayPriceCents ?? 0 })) : [], breakdown: out.breakdown, unavailableItems: [] } as unknown as CheckoutQuoteResponse, true).storeCredit;
    if (!credit || credit.appliedCents !== options.expectedCreditCents) {
      throw new ApiClientError(409, { code: 'STORE_CREDIT_CHANGED', message: 'Store credit changed', details: { appliedCents: credit?.appliedCents ?? 0, cardCents: credit?.cardCents ?? out.breakdown.totalCents } });
    }
    const split = { appliedCents: credit.appliedCents, cardCents: credit.cardCents };
    if (split.cardCents === 0) {
      const { stripe: _paid, ...noCard } = out;
      return delay({ ...noCard, storeCredit: split });
    }
    return delay({ ...out, storeCredit: split });
  }
  return delay(dsc?.applied ? { ...out, discount: dsc.dto } : out);
}

/** Identidad del llamador con cuenta para el simulador de §4-R (`userId` de la sesión mock). */
function mockCallerCustomer(): mockReservation.MockCaller {
  return { kind: 'customer', userId: getStoredUser()?.id ?? 'mock-anon' };
}

/**
 * MOCK §4-R.2/§4-R.3 — compone la respuesta de `POST /checkout[/guest]/session` a partir de la
 * decisión del simulador: `200 reused` (misma orden, mismo PI, `breakdown` **congelado** de esa
 * orden — regla 5: el reuso no re-precia), `201` (nueva, con `supersededOrderIds`), o los dos
 * `409`. `guest` trae el token recién emitido cuando la ruta es la de invitado.
 */
function mockCheckoutSessionOutcome(
  inventoryItemIds: string[],
  caller: mockReservation.MockCaller,
  subtotalCents: number,
  guest: { email: string; checkoutToken: string; shippingFeeCents: number } | null,
): CheckoutSessionResponse & { checkoutToken?: string } {
  const decision = mockReservation.decideMockSession(inventoryItemIds, caller);
  if (decision.kind === 'unavailable') {
    throw new ApiClientError(409, { code: 'ITEM_UNAVAILABLE', message: 'Item unavailable' });
  }
  if (decision.kind === 'payment_in_progress') {
    throw new ApiClientError(409, {
      code: 'PAYMENT_IN_PROGRESS',
      message: 'Previous payment can no longer be canceled',
      details: { orderId: decision.order.orderId, orderNumber: decision.order.orderNumber },
    });
  }
  const breakdown = guest
    ? computeGuestBreakdown(subtotalCents, guest.shippingFeeCents)
    : computeBreakdown(subtotalCents);
  if (decision.kind === 'reuse') {
    const renewed = mockReservation.commitMockSession(
      decision,
      guest ? { ...decision.reservation, checkoutToken: guest.checkoutToken } : null,
    );
    const r = renewed ?? decision.reservation;
    return {
      orderId: r.orderId,
      orderNumber: r.orderNumber,
      // Congelado: el simulador no guarda el desglose, pero tampoco lo recalcula con otro precio.
      breakdown,
      stripe: { paymentIntentId: r.paymentIntentId, clientSecret: `${r.paymentIntentId}_secret_mock` },
      reused: true,
      reservedUntil: r.reservedUntil,
      supersededOrderIds: [],
      ...(guest ? { checkoutToken: guest.checkoutToken } : {}),
    };
  }
  const orderId = `${guest ? 'ord-guest' : 'ord'}-${Math.floor(Math.random() * 9000 + 1000)}`;
  const orderNumber = `TCG-${String(Math.floor(Math.random() * 900000 + 100000))}`;
  const created = mockReservation.commitMockSession(decision, {
    orderId,
    orderNumber,
    inventoryItemIds: [...inventoryItemIds],
    paymentIntentId: `pi_mock_${orderId}`,
    userId: caller.kind === 'customer' ? caller.userId : null,
    checkoutToken: guest?.checkoutToken ?? null,
    guestEmail: guest?.email ?? null,
  });
  return {
    orderId,
    orderNumber,
    breakdown,
    stripe: { paymentIntentId: `pi_mock_${orderId}`, clientSecret: `pi_mock_${orderId}_secret_mock` },
    reused: false,
    reservedUntil: created?.reservedUntil ?? mockReservation.mockReservedUntil(),
    supersededOrderIds: decision.kind === 'supersede' ? decision.superseded.map((r) => r.orderId) : [],
    ...(guest ? { checkoutToken: guest.checkoutToken } : {}),
  };
}

export async function getOrders(): Promise<Paginated<OrderSummaryDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<Paginated<OrderSummaryDTO>>('/orders');
  // MOCK §M4-SHIP.16: la lista trae `publicStatus`/`fulfillmentMode` por fila (el mismo cuerpo que el invitado),
  // y el pedido DIRECTO con guía (`ord-9005`) aparece con los demás.
  const directShip: OrderSummaryDTO = {
    id: MOCK_DIRECT_SHIP_ORDER.id,
    orderNumber: MOCK_DIRECT_SHIP_ORDER.orderNumber,
    status: 'settled',
    totalCents: 99617,
    createdAt: '2026-09-25T09:58:00Z',
    settledAt: '2026-09-25T10:00:00Z',
    accessoryUnits: mirrorMock.MIRROR_ORDER_ACCESSORY_LINES.reduce((a, l) => a + l.quantity, 0), // §BOVEDA-WA-ACC_3 (BWA-75)
  };
  const data = [directShip, ...fx.mockOrders].map((o) => mockPublicStatusOf(mockProjectOrder(o)));
  return delay({ data, page: 1, pageSize: 20, total: data.length });
}

/**
 * MOCK §4-G.5 — `publicStatus` derivado de `status` (+ envío) como lo hace el servidor. `ord-9005` es el
 * pedido DIRECTO con guía que sirve el hallazgo de QA (§M4-SHIP.16: el cliente registrado ve su envío).
 */
function mockPublicStatusOf<T extends { id: string; status: OrderSummaryDTO['status'] }>(
  order: T,
): T & { publicStatus: GuestOrderPublicStatus; fulfillmentMode: 'vault' | 'direct_ship' } {
  const byStatus: Record<OrderSummaryDTO['status'], GuestOrderPublicStatus> = {
    pending: 'pendiente_pago',
    settled: 'pagado',
    failed: 'cancelado',
    refunded: 'reembolsado',
    chargeback: 'en_revision',
  };
  const fulfillmentMode = order.id === MOCK_DIRECT_SHIP_ORDER.id ? 'direct_ship' : 'vault';
  const publicStatus: GuestOrderPublicStatus =
    order.id === MOCK_DIRECT_SHIP_ORDER.id && order.status === 'settled' ? 'guia' : byStatus[order.status];
  return { ...order, publicStatus, fulfillmentMode };
}

/** MOCK §M4-SHIP.16 — el pedido de ENVÍO DIRECTO del cliente registrado, ya con guía (PO-8). */
export const MOCK_DIRECT_SHIP_ORDER = {
  id: 'ord-9005',
  orderNumber: 'TCG-009005',
  shipment: {
    id: 'shp-7008',
    status: 'guia' as const,
    carrier: 'Estafeta',
    trackingNumber: 'EST-778899001',
    requestedAt: '2026-09-25T10:00:00Z',
    pickingAt: '2026-09-25T10:00:05Z',
    shippedAt: null,
    deliveredAt: null,
    shipTo: { recipientName: 'Ash Ketchum', city: 'Ciudad de México', state: 'CDMX', postalCode: '03100' },
  },
};

/**
 * MOCK v1.68 (§4-R.5): `reservedUntil` viaja SOLO con `status: 'pending'` y sale del simulador
 * de reservas (renovado por un `200 reused`, ausente si venció); una orden SUSTITUIDA por un
 * reintento se proyecta `failed`, como la escribe el backend.
 */
function mockProjectOrder<T extends OrderSummaryDTO | OrderDetailDTO>(order: T): T {
  if (mockReservation.mockOrderSuperseded(order.id)) return { ...order, status: 'failed' };
  if (order.status !== 'pending') return order;
  const live = mockReservation.mockReservationFor(order.id, getStoredUser()?.id ?? null);
  if (!live) return order;
  return { ...order, reservedUntil: live.reservedUntil };
}

/** MOCK §DSC.6 (914): ver `MOCK_DISCOUNTED_ORDER_ID` en `lib/mock/discounts.ts`. */
function mockDiscountedOrderDetail(): OrderDetailDTO {
  const base = fx.mockOrderDetail;
  return {
    ...base,
    id: mockDsc.MOCK_DISCOUNTED_ORDER_ID,
    orderNumber: mockDsc.MOCK_DISCOUNTED_ORDER_NUMBER,
    breakdown: mockDsc.MOCK_DISCOUNTED_ORDER_BREAKDOWN,
    items: base.items.map((it) => ({
      ...it,
      ...mockDsc.mockProjectUnit(it.unitPriceCents, mockDsc.MOCK_DISCOUNTED_UNIT_DISCOUNT_CENTS),
    })),
    fulfillmentMode: 'vault',
    publicStatus: 'pagado',
    shipment: null,
    discount: mockDsc.MOCK_ORDER_DISCOUNT,
  };
}

export async function getOrder(orderId: string): Promise<OrderDetailDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<OrderDetailDTO>(`/orders/${orderId}`);
  // v1.51-c: `ord-9003` sirve el acta con `cardSnapshot` INCOMPLETO (§5.2.9). El simulador
  // tiene que poder producir lo que el backend puede producir de verdad; servir siempre el
  // blob completo es lo que dejó pasar la línea muda hasta que QA la sirvió a mano.
  if (orderId === fx.mockOrderDetailLegacy.id) return delay(fx.mockOrderDetailLegacy);
  // MOCK §DSC.6 (914): el pedido cobrado con código (`discount` + `unitDiscountCents`; `unitPriceCents` = cobrado).
  if (orderId === mockDsc.MOCK_DISCOUNTED_ORDER_ID) return delay(mockDiscountedOrderDetail());
  // MOCK §M4-SHIP.16: el pedido DIRECTO con guía y una carta que no salió («te devolvimos MX$314.58»).
  if (orderId === MOCK_DIRECT_SHIP_ORDER.id) {
    const detail: OrderDetailDTO = {
      ...fx.mockOrderDetail,
      id: orderId,
      orderNumber: MOCK_DIRECT_SHIP_ORDER.orderNumber,
      status: 'settled',
      createdAt: '2026-09-25T09:58:00Z',
      settledAt: '2026-09-25T10:00:00Z',
      fulfillmentMode: 'direct_ship',
      publicStatus: 'guia',
      shipment: MOCK_DIRECT_SHIP_ORDER.shipment,
      items: [
        { ...fx.mockOrderDetail.items[0], refund: null, lineStatus: 'ready' as const },
        {
          inventoryItemId: 'inv-1013',
          card: { cardId: 'c-pikachu', name: 'Pikachu', setName: 'Base Set', number: '58', productType: 'raw', rawCondition: 'NM', imageSmallUrl: 'https://images.pokemontcg.io/base1/58.png' },
          unitPriceCents: 30_000,
          refund: null,
          lineStatus: 'refunded' as const, // `_4` §4.1: solo el reembolso ejecutado se ve, sin razón.
          refundedCents: 31_458,
        },
      ],
      // MOCK §BOVEDA-WA-ACC_3/_4 (espejo): accesorios, envío cobrado, reembolsos con monto y estado, envío con guía.
      accessoryLines: mirrorMock.MIRROR_ORDER_ACCESSORY_LINES,
      shippingFeeCents: 17_500,
      refunds: mirrorMock.MIRROR_ORDER_REFUNDS,
      refundedCents: mirrorMock.MIRROR_ORDER_REFUNDS.reduce((a, r) => a + r.amountCents, 0),
      shipments: mirrorMock.MIRROR_ORDER_SHIPMENTS,
    };
    detail.items = [...detail.items, mirrorMock.MIRROR_REPLACED_ITEM];
    return delay(detail);
  }
  // MOCK §BOVEDA-WA-ACC_4 §4.2: pedido a bóveda con piezas, faltante con oferta y devolución SPEI a mano.
  if (orderId === mirrorMock.MIRROR_VAULT_ORDER_ID) {
    return delay({
      ...fx.mockOrderDetail,
      id: orderId,
      orderNumber: 'TCG-009006',
      status: 'settled',
      fulfillmentMode: 'vault',
      publicStatus: 'pagado',
      shipment: null,
      vaultStatus: { status: 'placed', label: 'Guardado en tu bóveda' },
      vaultPieces: mirrorMock.MIRROR_VAULT_ORDER_PIECES,
      accessoryLines: mirrorMock.MIRROR_VAULT_ORDER_ACCESSORY_LINES,
      manualRefunds: mirrorMock.MIRROR_VAULT_ORDER_MANUAL_REFUNDS,
      manualRefundedCents: 0,
    } as OrderDetailDTO);
  }
  // v1.68: el detalle hereda `status`/`orderNumber` de la fila del listado cuando existe, para que
  // un `pending` de `/orders` no aterrice en un detalle `settled` (misma fuente, misma verdad).
  const summary = fx.mockOrders.find((o) => o.id === orderId);
  const detail: OrderDetailDTO = {
    ...fx.mockOrderDetail,
    id: orderId,
    ...(summary
      ? { status: summary.status, orderNumber: summary.orderNumber ?? null, settledAt: summary.settledAt }
      : {}),
  };
  // MOCK §M4-SHIP.16: compra a BÓVEDA ⇒ `shipment: null` y el estado público del mismo cuerpo.
  return delay(mockPublicStatusOf({ ...mockProjectOrder(detail), shipment: null }));
}

// ---------- Direcciones (contrato §1 — envío, solo MX) ----------
export interface AddressInput {
  /**
   * v1.67 (M-52) + §NOMBRE-APELLIDO §6 (ASSUMED, por confirmar con backend): el destinatario viaja en dos casillas
   * (`recipientFirstName`/`recipientLastName`, §2 reglas 1–4; `400 VALIDATION_ERROR` con `details.field` y `reason`) y el
   * servidor guarda `recipientName` unido. En `PATCH` es opcional pero ⛔ no se puede vaciar.
   */
  recipientFirstName: string;
  recipientLastName: string;
  /** Solo `PATCH` inline de «Completar destinatario» en envíos (fila anterior a M-52); el alta usa las dos casillas. */
  recipientName?: string;
  line1: string;
  line2?: string;
  /**
   * v1.80.12.5 (§M4-SHIP.19.25.1, `HECHOS.md:57`): OBLIGATORIA como texto 1..120, de la lista de
   * `GET /geo/postal-codes/:cp` o escrita a mano (⛔ sin `422` geográficos). `PATCH` con `postalCode` exige
   * `neighborhood`, `city` y `state` (`400 {field, reason:'required_with_postal_code'}`).
   */
  neighborhood: string;
  /** v1.80.12.5: obligatorio 1..120; con el CP en el catálogo el servidor pone el municipio del CP. */
  city: string;
  /** v1.80.12.5: obligatorio 1..120; con el CP en el catálogo el servidor pone el estado del CP. */
  state: string;
  /** v1.81: `^\d{5}$`. */
  postalCode: string;
  country: string;
  /** v1.81: `^\d{10}$`. */
  phone: string;
  /** ⭐ v1.81: opcional, ≤ 70. En `PATCH`, `null` la borra. */
  references?: string | null;
  isDefault?: boolean;
}

/** Libreta de direcciones del usuario (contrato GET /users/me/addresses → { data }). */
export async function listAddresses(): Promise<AddressDTO[]> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<{ data: AddressDTO[] }>('/users/me/addresses');
    return res.data;
  }
  return delay([...fx.mockAddresses]);
}

/**
 * MOCK v1.80.12.5 (§M4-SHIP.19.25.1): `resolveAddressGeo` del servidor, con el MISMO catálogo que sirve
 * `getPostalCode` en mocks. ⛔ Nunca lanza por geografía: CP fuera del catálogo ⇒ lo escrito (caso 2); colonia
 * que casa ⇒ canónicos (caso 3); colonia que no casa ⇒ la escrita con municipio y estado DEL CP (caso 4).
 */
function mockCanonicalAddress(input: { postalCode: string; neighborhood: string; city: string; state: string }): { neighborhood: string; city: string; state: string } {
  if (!/^\d{5}$/.test(input.postalCode)) {
    throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'postalCode must be 5 digits' });
  }
  for (const field of ['neighborhood', 'city', 'state'] as const) {
    const v = (input[field] ?? '').trim();
    if (v.length < 1 || v.length > 120) {
      throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: `${field} must be 1..120`, details: { field } });
    }
  }
  let cp: PostalCodeDTO;
  try {
    cp = sdx.mockPostalCode(input.postalCode);
  } catch {
    return { neighborhood: input.neighborhood.trim(), city: input.city.trim(), state: input.state.trim() };
  }
  const canonical = matchNeighborhood(input.neighborhood, cp.neighborhoods);
  return { neighborhood: canonical || input.neighborhood.trim(), city: cp.municipality, state: cp.state };
}

/** MOCK: `complete` derivado como en el servidor (colonia ∧ CP de 5 ∧ teléfono de 10). */
function mockAddressComplete(a: Pick<AddressDTO, 'neighborhood' | 'postalCode' | 'phone'>): boolean {
  return !!a.neighborhood && /^\d{5}$/.test(a.postalCode) && /^\d{10}$/.test(a.phone);
}

/**
 * Alta de dirección (contrato POST /users/me/addresses). El backend valida `country="MX"`
 * (`422 ADDRESS_NOT_MX` en otro caso). Si `isDefault=true`, se marca como predeterminada
 * (y las demás dejan de serlo). v1.81: CP de 5, teléfono de 10, colonia de la lista del CP.
 */
export async function createAddress(input: AddressInput): Promise<AddressDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AddressDTO>('/users/me/addresses', { method: 'POST', body: input });
  }
  // MOCK: replica la validación MX-only del backend y el manejo de `isDefault`.
  if (input.country !== 'MX') {
    throw new ApiClientError(422, { code: 'ADDRESS_NOT_MX', message: 'Only MX addresses are allowed' });
  }
  // MOCK §NOMBRE-APELLIDO §6: reglas 1–4 de §2 sobre cada parte; el DTO guarda `recipientName` unido.
  for (const [field, value] of [
    ['recipientFirstName', input.recipientFirstName],
    ['recipientLastName', input.recipientLastName],
  ] as const) {
    const reason = validateNamePart(value ?? '');
    if (reason) {
      throw new ApiClientError(400, {
        code: 'VALIDATION_ERROR',
        message: `${field} is not a valid name`,
        details: { field, reason },
      });
    }
  }
  const { recipientFirstName, recipientLastName, ...rest } = input;
  const canonical = mockCanonicalAddress(input);
  const created: AddressDTO = {
    id: `addr-new-${fx.mockAddresses.length + 1}`,
    ...rest,
    recipientName: `${normalizeNamePart(recipientFirstName)} ${normalizeNamePart(recipientLastName)}`,
    ...canonical,
    references: input.references?.trim() || null,
    complete: false,
  };
  created.complete = mockAddressComplete(created);
  if (created.isDefault) fx.mockAddresses.forEach((a) => (a.isDefault = false));
  fx.mockAddresses.push(created);
  return delay(created);
}

/** Edita una dirección (contrato PATCH /users/me/addresses/:id). Usado p. ej. para marcar default. */
export async function updateAddress(id: string, input: Partial<AddressInput>): Promise<AddressDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AddressDTO>(`/users/me/addresses/${id}`, { method: 'PATCH', body: input });
  }
  const idx = fx.mockAddresses.findIndex((a) => a.id === id);
  if (idx < 0) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Address not found' });
  if (input.country && input.country !== 'MX') {
    throw new ApiClientError(422, { code: 'ADDRESS_NOT_MX', message: 'Only MX addresses are allowed' });
  }
  if (input.isDefault) fx.mockAddresses.forEach((a) => (a.isDefault = false));
  const prev = fx.mockAddresses[idx];
  // §NOMBRE-APELLIDO: como el servidor, `recipientName` suelto ya no existe; el par va junto.
  if (input.recipientName !== undefined) {
    throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'use recipientFirstName/recipientLastName', details: { field: 'recipientName', reason: 'use_first_last' } });
  }
  if ((input.recipientFirstName === undefined) !== (input.recipientLastName === undefined)) {
    throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'pair required', details: { field: input.recipientFirstName === undefined ? 'recipientFirstName' : 'recipientLastName', reason: 'pair_required' } });
  }
  const { recipientFirstName: pFirst, recipientLastName: pLast, ...patch } = input;
  const next: AddressDTO = {
    ...prev,
    ...patch,
    ...(pFirst !== undefined && pLast !== undefined
      ? { recipientName: `${normalizeNamePart(pFirst)} ${normalizeNamePart(pLast)}` }
      : {}),
    references: input.references === undefined ? prev.references : input.references?.trim() || null };
  // MOCK v1.80.12.5 (§M4-SHIP.19.25.1): `PATCH` con `postalCode` exige `neighborhood`, `city` y `state` (el primero
  // que falte, en ese orden); tocar CP, colonia, ciudad o estado con colonia resuelve con `resolveAddressGeo`;
  // una fila vieja SIN colonia a la que solo se cambia ciudad/estado se escribe tal cual (BACKEND_NOTES §58.2 p. 5).
  if (input.postalCode !== undefined) {
    for (const field of ['neighborhood', 'city', 'state'] as const) {
      if (input[field] === undefined) {
        throw new ApiClientError(400, {
          code: 'VALIDATION_ERROR',
          message: `${field} is required with postalCode`,
          details: { field, reason: 'required_with_postal_code' },
        });
      }
    }
  }
  const touchesGeo = [input.postalCode, input.neighborhood, input.city, input.state].some((v) => v !== undefined);
  if (touchesGeo && next.neighborhood) {
    Object.assign(next, mockCanonicalAddress({ postalCode: next.postalCode, neighborhood: next.neighborhood ?? '', city: next.city, state: next.state }));
  }
  next.complete = mockAddressComplete(next);
  fx.mockAddresses[idx] = next;
  return delay({ ...next });
}

/** Borra una dirección (contrato DELETE /users/me/addresses/:id). */
export async function deleteAddress(id: string): Promise<void> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    await apiRequest<void>(`/users/me/addresses/${id}`, { method: 'DELETE' });
    return;
  }
  const idx = fx.mockAddresses.findIndex((a) => a.id === id);
  if (idx < 0) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Address not found' });
  fx.mockAddresses.splice(idx, 1);
  await delay(undefined);
}

// ---------- Retiros / envíos ----------
/** §BOVEDA-WA-ACC 2.6: `GET /vault/accessories` — accesorios en custodia (unidades; ⛔ sin precio). */
export async function getVaultAccessories(): Promise<VaultAccessoriesResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<VaultAccessoriesResponse>('/vault/accessories');
  return delay({ data: [] });
}

export async function getShipmentQuote(
  inventoryItemIds: string[],
  addressId: string,
  discountCode?: string,
  /** §BOVEDA-WA-ACC 2.6 (aditivo): accesorios del retiro; mismo envío y un solo cobro. */
  accessories?: VaultWithdrawalAccessoryInput[],
  /** §BOVEDA-LAK 2.1 (aditivo): `pickup_lak` ⇒ sin dirección (`addressId` ignorado), envío 0. Ausente ⇒ la llamada de hoy. */
  fulfillment?: 'ship' | 'pickup_lak',
): Promise<ShipmentQuoteResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<ShipmentQuoteResponse>('/shipments/quote', {
      method: 'POST',
      // 💰 §DSC.6/§DSC.8: `discountCode` solo si hay (I-1).
      body: fulfillment === 'pickup_lak'
        ? { inventoryItemIds, fulfillment, ...(accessories?.length ? { accessories } : {}) }
        : { inventoryItemIds, addressId, ...(accessories?.length ? { accessories } : {}), ...discountCodeField(discountCode) },
    });
  }
  const SHIPPING = 17500; // MOCK: dial M10 default.
  if (fulfillment === 'pickup_lak') {
    const ok = inventoryItemIds.every((id) => fx.mockHoldings.find((h) => h.inventoryItemId === id)?.ownershipStatus === 'settled');
    return delay({ breakdown: zeroBreakdown(), eligibleItemIds: ok ? inventoryItemIds : [], ineligible: [], fulfillment: 'pickup_lak' as const });
  }
  const holdings = inventoryItemIds
    .map((id) => fx.mockHoldings.find((h) => h.inventoryItemId === id))
    .filter(Boolean);
  const eligible = holdings.filter((h) => h!.ownershipStatus === 'settled').map((h) => h!.inventoryItemId);
  const ineligible = holdings
    .filter((h) => h!.ownershipStatus !== 'settled')
    .map((h) => ({ inventoryItemId: h!.inventoryItemId, reason: 'ITEM_NOT_SETTLED' }));
  const dsc = mockWithdrawalDiscount(discountCode, SHIPPING);
  return delay({
    breakdown: dsc?.applied ? mockFreeWithdrawalBreakdown() : computeBreakdown(SHIPPING),
    eligibleItemIds: eligible,
    ineligible,
    ...(dsc ? { discount: dsc.dto } : {}),
  });
}

/**
 * MOCK §DSC.8 — retiro con código: solo envío gratis sin filtros; el `shippingWaivedCents` es la tarifa que la pantalla
 * mostraría sin código (`subtotalCents` del desglose del retiro en este mock; 20300 con los diales del backend).
 */
export function mockWithdrawalDiscount(discountCode: string | undefined, shippingCents: number) {
  if (!discountCode?.trim()) return null;
  const fee = computeBreakdown(shippingCents).subtotalCents;
  return mockDsc.evaluateMockDiscount(discountCode, {
    destination: 'withdrawal',
    customer: `user:${getStoredUser()?.id ?? 'mock-anon'}`,
    lines: [],
    // §DSC.4 (v1.110.1) «vale igual en el retiro»: con la tarifa del retiro en 0 ⇒ ALREADY_FREE_SHIPPING, sin gastar uso.
    close: () => (fee === 0 ? { ok: false, reason: 'ALREADY_FREE_SHIPPING' } : { ok: true, totalCents: 0, shippingWaivedCents: fee }),
  });
}

/** §RETIRO-PAGO (demo): el cobro se reanuda sobre el retiro que vive en fixtures (`api/shipments-pay.ts`). */
export function mockResumeShipmentPayment(id: string) {
  if (!(MOCKS_BUILD && config.useMocks)) throw new Error('solo demo');
  const found = fx.mockShipments.find((s) => s.id === id);
  return Promise.resolve({
    shipmentId: id,
    totalCents: found?.totalCents ?? 0,
    state: 'payable' as const,
    stripe: { paymentIntentId: `pi_mock_${id}`, clientSecret: `pi_mock_${id}_secret_mock` },
  });
}

/** §RETIRO-PAGO (demo): cancelar libera lo que el retiro tenía apartado, como el servidor. */
export function mockCancelShipment(id: string): void {
  if (!(MOCKS_BUILD && config.useMocks)) return;
  const found = fx.mockShipments.find((s) => s.id === id);
  if (found) found.status = 'cancelado';
  for (const h of fx.mockHoldings) {
    if (h.activeShipmentId !== id) continue;
    Object.assign(h, { shipmentState: null, activeShipmentId: null, withdrawable: true, withdrawableReason: null });
  }
}

/** §DSC.8 variante (a): el desglose del retiro gratis, en ceros (`G = 0` ⇒ IVA 0). */
function mockFreeWithdrawalBreakdown(): BreakdownDTO {
  return zeroBreakdown();
}

export async function getShipments(): Promise<ShipmentDTO[]> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<{ data: ShipmentDTO[] }>('/shipments');
    return res.data;
  }
  return delay(fx.mockShipments);
}

/**
 * Detalle de un retiro propio (contrato §5 · GET /shipments/:id, `customer`, v1.17). Mismo
 * `ClientShipmentDTO` que el listado, con `items` enriquecidos (folio/card/finish) y montos. Deep-link
 * desde el badge "EN RETIRO" de la bóveda (`HoldingDTO.activeShipmentId`). Err `404` si no existe o no
 * es del usuario.
 */
export async function getShipment(id: string): Promise<ShipmentDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<ShipmentDTO>(`/shipments/${id}`);
  const found = fx.mockShipments.find((s) => s.id === id);
  if (!found) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Shipment not found' });
  return delay(found);
}

/**
 * Crea la solicitud de retiro (contrato POST /shipments, §5): cobra la tarifa (envío + IVA + fee)
 * por Stripe ANTES de crear la `ShipmentRequest`. Devuelve `{ shipmentId, status:'solicitado',
 * breakdown, stripe:{ paymentIntentId, clientSecret } }`; el `clientSecret` alimenta el
 * `StripePaymentModal`. La solicitud solo avanza a `picking` cuando el webhook liquida el pago.
 *
 * TOCA DINERO. Errores del contrato: `403 EMAIL_NOT_VERIFIED`, `422 ITEM_NOT_SETTLED`,
 * `422 ADDRESS_NOT_MX`, `409 ITEM_IN_ANOTHER_SHIPMENT`.
 */
export async function createShipment(
  inventoryItemIds: string[],
  addressId: string,
  discountCode?: string,
  accessories?: VaultWithdrawalAccessoryInput[],
  /** §BOVEDA-LAK 2.1 (aditivo): `pickup_lak` ⇒ retiro sin cobro que nace en `picking`, sin dirección ni guía. */
  fulfillment?: 'ship' | 'pickup_lak',
): Promise<ShipmentCreateResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<ShipmentCreateResponse>('/shipments', {
      method: 'POST',
      body: fulfillment === 'pickup_lak'
        ? { inventoryItemIds, fulfillment, ...(accessories?.length ? { accessories } : {}) }
        : { inventoryItemIds, addressId, ...(accessories?.length ? { accessories } : {}), ...discountCodeField(discountCode) },
      headers: { 'Idempotency-Key': idempotencyKey() },
    });
  }
  if (fulfillment === 'pickup_lak') {
    const rows = inventoryItemIds.map((id) => fx.mockHoldings.find((h) => h.inventoryItemId === id)).filter(Boolean);
    if (rows.some((h) => h!.ownershipStatus !== 'settled')) {
      throw new ApiClientError(422, { code: 'ITEM_NOT_SETTLED', message: 'Only settled items can be picked up' });
    }
    const id = `shp-${Math.floor(Math.random() * 9000 + 1000)}`;
    const pickup = { address: 'Lak Rincón Deli, Pico de Verapaz 435, local 1, Jardines en la Montaña, Tlalpan, CDMX', whatsappUrl: `https://wa.me/525564893921?text=${encodeURIComponent(`Hola, quiero agendar mi cita para recoger mi pedido ${id} en Lak Rincón Deli.`)}` };
    fx.mockShipments.unshift({
      id,
      status: 'picking',
      createdAt: new Date().toISOString(),
      fulfillment: 'pickup_lak',
      pickup,
      items: rows.map((h) => ({ inventoryItemId: h!.inventoryItemId, folio: h!.folio, card: h!.card })),
    });
    return delay({ shipmentId: id, status: 'picking' as const, breakdown: zeroBreakdown(), stripe: null, fulfillment: 'pickup_lak' as const, pickup });
  }
  mockRequirePhone();
  // MOCK: valida settled + MX (como el backend) y devuelve el shape 201 con clientSecret simulado.
  const address = fx.mockAddresses.find((a) => a.id === addressId);
  if (!address || address.country !== 'MX') {
    throw new ApiClientError(422, { code: 'ADDRESS_NOT_MX', message: 'Only MX addresses are allowed' });
  }
  const holdings = inventoryItemIds
    .map((id) => fx.mockHoldings.find((h) => h.inventoryItemId === id))
    .filter(Boolean);
  if (holdings.some((h) => h!.ownershipStatus !== 'settled')) {
    throw new ApiClientError(422, { code: 'ITEM_NOT_SETTLED', message: 'Only settled items can be shipped' });
  }
  const SHIPPING = 17500; // MOCK: dial M10 default (MX$175).
  // 💰 §DSC.8: con código, la sesión re-valida; si no aplica ⇒ 422/429 sin crear nada.
  const dsc = mockWithdrawalDiscount(discountCode, SHIPPING);
  if (dsc && !dsc.applied) throw mockDiscountSessionError(dsc.dto);
  const shipmentId = `shp-${Math.floor(Math.random() * 9000 + 1000)}`;
  if (dsc?.applied && dsc.dto.outcome === 'applied') {
    // Variante (a): nace en `picking`, sin PaymentIntent, y el uso queda `consumed` directo.
    mockDsc.reserveMockDiscount({
      codeId: dsc.applied.codeId,
      customer: `user:${getStoredUser()?.id ?? 'mock-anon'}`,
      kind: 'withdrawal',
      folio: shipmentId,
      discountCents: 0,
      shippingWaivedCents: dsc.dto.shippingWaivedCents,
      totalCents: 0,
      consumed: true,
    });
    fx.mockShipments.unshift({
      id: shipmentId,
      status: 'picking',
      createdAt: new Date().toISOString(),
      items: holdings.map((h) => ({ inventoryItemId: h!.inventoryItemId, folio: h!.folio, card: h!.card })),
    });
    return delay({ shipmentId, status: 'picking' as const, breakdown: mockFreeWithdrawalBreakdown(), stripe: null, discount: dsc.dto });
  }
  // Refleja el nuevo envío en "mis envíos" para que reaparezca tras confirmar el pago.
  fx.mockShipments.unshift({
    id: shipmentId,
    status: 'solicitado',
    createdAt: new Date().toISOString(),
    addressSnapshot: address,
    shippingFeeCents: SHIPPING,
    ivaCents: computeBreakdown(SHIPPING).ivaCents,
    processingFeeCents: 0,
    totalCents: computeBreakdown(SHIPPING).totalCents,
    priceConvention: 'IVA_INCLUSIVE',
    items: holdings.map((h) => ({
      inventoryItemId: h!.inventoryItemId,
      folio: h!.folio,
      card: h!.card,
    })),
  });
  // §RETIRO-PAGO: las cartas quedan apartadas en el retiro sin pagar, como en el servidor.
  for (const h of holdings) {
    Object.assign(h!, { shipmentState: 'solicitado', activeShipmentId: shipmentId, withdrawable: false, withdrawableReason: 'in_withdrawal' });
  }
  return delay({
    shipmentId,
    status: 'solicitado',
    breakdown: computeBreakdown(SHIPPING),
    stripe: { paymentIntentId: `pi_mock_${shipmentId}`, clientSecret: `pi_mock_${shipmentId}_secret_mock` },
  });
}

export interface AdminShipmentsFilters {
  status?: string;
  /** v1.80 (§M4-SHIP.10): número de pedido, correo, nombre del cliente o destinatario; `id` exacto. */
  q?: string;
  /** 🔒 v1.80.12.10 (§19.30.8 S-GAS-2): igualdad exacta `^ENV-\d{6,}$` (el enlace de un aviso de retiro). */
  folio?: string;
  /** v1.80.12.13 (§19.3, §19.20.2; §0-Q clase L, dominio `true`): la UNIÓN `carrierAlert ≠ null ∨ labelAlert ≠ null`. */
  alert?: boolean;
  /** §FICHA-CLIENTE: `?userId=<uuid>` (el servidor ya lo filtra; enlace de la ficha de M6). */
  userId?: string;
  /** §ENVIOS-ARCHIVO: `skydropx` | `manual` | `in_person`; sin `view` busca en `all`. */
  labelSource?: string;
  /** §ENVIOS-ARCHIVO: `active` (defecto del servidor) | `archived` | `all`; `status` explícito manda sobre `view`. */
  view?: 'active' | 'archived' | 'all';
  page?: number;
  pageSize?: number;
}

/**
 * COLA ADMIN de envíos de CLIENTES (contrato §M4 · GET /admin/shipments, `vault_operator+`).
 * Distinta de getShipments() (los envíos del PROPIO usuario). Paginada; filtros `?status=` y `?q=`.
 */
/**
 * MOCK §M4-SHIP.10: cada fila gana `customer`, `preparedAt`, `missingCount`… del servidor falso vivo, y su `status` es
 * el vivo (el preparado puede haberla cerrado). MOCK §M4-SHIP.19.20: y las piezas de Skydropx (guía, alerta, compra
 * pendiente). ⭐ Una fuente para la lista y para `workQueue.shipping` del tablero (§19.35.5: «el MISMO cuerpo»).
 */
function mockLiveAdminShipments(): AdminShipmentDTO[] {
  return [
    ...fx.mockAdminShipments.map((s) => {
      const live = m4ship.mockShipStatusOf(s.id);
      return sdx.mockDecorateAdminShipment({ ...s, ...(m4ship.mockShipAdminAdditions(s.id) ?? {}), ...(live ? { status: live } : {}) });
    }),
    ...mockPickupGuiaRows(), // §CONTACTO §3.3 (opt-in)
    ...mockExternalTrackingRows(), // §RASTREO-GUIAS-FUERA (opt-in)
  ];
}

export async function getAdminShipments(
  filters: AdminShipmentsFilters = {},
): Promise<Paginated<AdminShipmentDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<AdminShipmentDTO>>('/admin/shipments', {
      query: {
        status: filters.status,
        q: filters.q?.trim() || undefined,
        folio: filters.folio,
        // ⛔ solo `'true'`: `false` es `400` en el servidor (dominio `true`, como `refundReview`).
        alert: filters.alert ? 'true' : undefined,
        userId: filters.userId,
        labelSource: filters.labelSource,
        view: filters.view,
        page: filters.page,
        pageSize: filters.pageSize,
      },
    });
  }
  let data = mockLiveAdminShipments();
  if (filters.status) data = data.filter((s) => s.status === filters.status);
  else if (!(!filters.view && (filters.folio || filters.userId || filters.alert || filters.labelSource || filters.q?.trim()))) {
    // MOCK §ENVIOS-ARCHIVO: sin `view` ⇒ en curso; con q/folio/userId/alert/labelSource y sin `view` ⇒ todos.
    const archived = (s: { status: string }) => s.status === 'entregado' || s.status === 'cancelado';
    if (filters.view === 'archived') data = data.filter(archived);
    else if (filters.view !== 'all') data = data.filter((s) => !archived(s));
  }
  if (filters.labelSource) data = data.filter((s) => s.labelSource === filters.labelSource);
  if (filters.folio) data = data.filter((s) => s.folio === filters.folio);
  if (filters.userId) data = data.filter((s) => (s as { userId?: string }).userId === filters.userId);
  // MOCK §19.20.2: `?alert=true` = la UNIÓN de las dos alertas, sobre las MISMAS filas decoradas que ve la lista.
  if (filters.alert) data = data.filter((s) => s.carrierAlert != null || s.labelAlert != null);
  const q = filters.q?.trim().toLowerCase();
  // MOCK v1.82 §PNL.3: el retiro ENTREGADO de demo solo entra a las BÚSQUEDAS (no a la cola de envíos).
  if (q) data = [...data, { ...m4ship.MOCK_DELIVERED_WITHDRAWAL, items: m4ship.MOCK_DELIVERED_WITHDRAWAL.items?.map(({ inventoryItemId }) => ({ inventoryItemId })) }];
  if (q) {
    data = data.filter((s) =>
      s.id === filters.q?.trim() ||
      [s.orderNumber, s.guestEmail, s.customer?.fullName, s.customer?.email, s.addressSnapshot?.recipientName]
        .some((v) => typeof v === 'string' && v.toLowerCase().includes(q)),
    );
  }
  // §ENVIOS-ARCHIVO: orden `requestedAt desc, id desc` (más nuevo primero).
  data = [...data].sort((a, b) => (b.requestedAt ?? '').localeCompare(a.requestedAt ?? '') || b.id.localeCompare(a.id));
  return delay(paginate(data, filters));
}

/**
 * 💰 `GET /admin/manual-refunds/withdrawal-delivered/preview?shipmentItemId=&amountCents=` (contrato v1.82 §PNL.3,
 * súper-admin, `no-store`): referencias y topes D-12 para la cifra que el dueño escribe. Sin `amountCents` ⇒ solo
 * referencias, `confirmation: null`.
 */
export async function previewWithdrawalDeliveredRefund(
  shipmentItemId: string,
  amountCents: number | null,
): Promise<WithdrawalDeliveredPreviewDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<WithdrawalDeliveredPreviewDTO>('/admin/manual-refunds/withdrawal-delivered/preview', {
      query: { shipmentItemId, amountCents: amountCents ?? undefined },
    });
  }
  try {
    return await delay(m4ship.mockWithdrawalDeliveredPreview(shipmentItemId, amountCents));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * 💰 `POST /admin/manual-refunds/withdrawal-delivered` (contrato v1.82 §PNL.3, `@MoneyOut`): crea la transferencia
 * SPEI de UNA carta de un retiro ENTREGADO, con el monto que CAPTURÓ el dueño. ⛔ Cero Stripe. Respuestas:
 * `201 { manualRefund }`, `409 ITEM_REFUND_NOT_AVAILABLE { reason, manualRefundId? }`,
 * `422 CASE_REFUND_CONFIRMATION_REQUIRED` / `422 CASE_REFUND_ABOVE_LIMIT`, `403`, `400 { field }`.
 */
export async function createWithdrawalDeliveredRefund(
  body: CreateWithdrawalDeliveredRefundRequest,
): Promise<CreateWithdrawalDeliveredRefundResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<CreateWithdrawalDeliveredRefundResponse>('/admin/manual-refunds/withdrawal-delivered', {
      method: 'POST',
      body,
    });
  }
  try {
    return await delay({ manualRefund: m4ship.mockCreateWithdrawalDeliveredRefund(body) });
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * **«Pedidos a preparar»** — hoja de trabajo AGRUPADA por pedido (contrato **§M4-PREP** v1.78 ·
 * `GET /admin/shipments/picking-list`). Solo envíos en `picking`.
 *
 * ⚠️ **La RUTA sigue diciendo `picking-list` a propósito** (decisión del arquitecto en §M4-PREP: se
 * conserva la ruta y solo cambia el DTO, para no mover el guard ni el ruteo). El renombrado es de
 * cara al operador. ⛔ No se acuña `…/preparation-queue`.
 *
 * `?destination=vault|ship` (CA #8, las dos cubetas): ausente ⇒ ambas. `?date=` se conserva.
 * Envelope `{ data }`, sin paginar. Orden normativo: `requestedAt` **asc** (CA #9).
 *
 * ⭐ **§M4-VAULT (v1.79):** la cubeta `vault` ya no viene vacía — cada compra a bóveda pagada nace
 * con su `VaultPlacement` pendiente, y la fila es la rama `destination:'vault'` de la unión
 * (`VaultPreparationOrderDTO`, sin `shipmentId` ni dirección).
 */
export async function getAdminPreparationQueue(
  filters: { destination?: PreparationDestination; date?: string } = {},
): Promise<PreparationOrderDTO[]> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<{ data: PreparationOrderDTO[] }>('/admin/shipments/picking-list', {
      query: { date: filters.date, destination: filters.destination },
    });
    return res.data;
  }
  // El mock hace de SERVIDOR: filtra la cubeta y devuelve el orden normativo (asc por requestedAt).
  // ⭐ Usa **el mismo comparador que la vista** (`lib/preparation-order`) en vez del suyo propio: el
  // techlead midió que había TRES fuentes para un mismo orden (servidor, vista y este `sort` escrito
  // a mano) y tres copias de una regla es la forma exacta de que dos se queden atrás sin que nadie
  // lo note. ⛔ Un servidor falso que ordena «a su manera» no puede equivocarse igual que el real.
  // MOCK §M4-VAULT: las dos fuentes (envíos + colocaciones pendientes), como el servidor.
  // MOCK §M4-SHIP: la cubeta ENVÍO sale del servidor falso VIVO (`mock/m4-ship`), con marcas,
  // `preparation` y `refund` por carta; `fixtures.mockPreparationQueue` queda como semilla de forma.
  const all: PreparationOrderDTO[] = [
    // MOCK §M4-SHIP.19.20: dirección corregida, `labelPending` y `labelAlert` del servidor falso de Skydropx.
    ...m4ship.mockShipPreparationQueue().map(sdx.mockDecoratePrep),
    ...fx.mockVaultPreparationQueue(),
    ...mockGuestPickupQueue(), // §CONTACTO (opt-in)
  ];
  return delay(
    sortPreparationOrders(all.filter((o) => !filters.destination || o.destination === filters.destination)),
  );
}

// ---------- §M4-VAULT · «Para bóveda»: palomear, preparado, colocar (operador+) ----------

/** `PATCH /admin/vault-placements/:placementId/prep-items/:placementItemId` (§M4-VAULT.10). */
export async function setVaultPrepItem(
  placementId: string,
  placementItemId: string,
  status: PreparationItemStatus,
): Promise<SetVaultPrepItemResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SetVaultPrepItemResponse>(
      `/admin/vault-placements/${placementId}/prep-items/${placementItemId}`,
      { method: 'PATCH', body: { status } satisfies SetVaultPrepItemRequest },
    );
  }
  try {
    return await delay(fx.mockSetVaultPrepItem(placementId, placementItemId, status));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** `POST /admin/vault-placements/:placementId/prepared` — dar por preparado (§M4-VAULT.10). */
export async function prepareVaultPlacement(placementId: string): Promise<PrepareVaultPlacementResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<PrepareVaultPlacementResponse>(`/admin/vault-placements/${placementId}/prepared`, {
      method: 'POST',
      body: {},
    });
  }
  try {
    return await delay(fx.mockPrepareVaultPlacement(placementId));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** `DELETE /admin/vault-placements/:placementId/prepared` — deshacer «preparado» (v1.79.2). */
export async function unprepareVaultPlacement(placementId: string): Promise<UnprepareVaultPlacementResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<UnprepareVaultPlacementResponse>(`/admin/vault-placements/${placementId}/prepared`, {
      method: 'DELETE',
    });
  }
  try {
    return await delay(fx.mockUnprepareVaultPlacement(placementId));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * `POST /admin/vault-placements/:placementId/confirm` — colocar (§M4-VAULT.5). v1.79.3 (H-4):
 * `locationId` OPCIONAL; quien llama lo omite cuando ninguna carta de `items[]` está `picked`.
 * ⛔ El cuerpo no lleva actor ni fecha.
 */
export async function confirmVaultPlacement(
  placementId: string,
  body: ConfirmVaultPlacementRequest,
): Promise<ConfirmVaultPlacementResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<ConfirmVaultPlacementResponse>(`/admin/vault-placements/${placementId}/confirm`, {
      method: 'POST',
      body,
    });
  }
  try {
    return await delay(fx.mockConfirmVaultPlacement(placementId, body, fx.mockLocations));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

const mockIsSuperAdmin = () => typeof window !== 'undefined' && window.localStorage.getItem('tcg.role') === 'super_admin';

/** `GET /vault/physical-inventory` (cliente) — «Mi bóveda» espejo de «Qué debe haber» (§BOVEDA-WA-ACC_4 §4.4). Mock = proyección del panel de `u-777`. */
export async function getVaultPhysicalInventory(): Promise<CustomerVaultPhysicalInventoryDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return fetchVaultPhysicalInventory();
  return delay(mirrorMock.projectCustomerPhysicalInventory(mirrorMock.withMirrorAccessories(fx.mockPhysicalInventory('u-777'))));
}

/** `GET /admin/vaults/:userId/physical-inventory` — «Qué debe haber» (§M4-VAULT.11, lectura pura). */
export async function getAdminVaultPhysicalInventory(userId: string): Promise<CustomerPhysicalInventoryDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<CustomerPhysicalInventoryDTO>(`/admin/vaults/${userId}/physical-inventory`);
  }
  try {
    const res = mirrorMock.withMirrorAccessories(fx.mockPhysicalInventory(userId)); // §BOVEDA-WA-ACC_3: accesorios (mock)
    // MOCK (dueño 2026-11-26): la línea pagada de `ord-9005` que quedó «Requiere atención» aparece en «Qué debe haber».
    const first = fx.mockOrderDetail.items[0];
    return await delay(
      userId === 'u-777' && first
        ? {
            ...res,
            unassignedLines: [
              {
                orderItemId: 'oi-ord-9005-inv-9053',
                orderId: fx.MOCK_UNASSIGNED_ORDER_ID,
                orderNumber: 'TCG-9005',
                folio: 'INV-009053',
                state: 'needs_attention' as const,
                fulfillmentFailedReason: 'no_equivalent_copy',
                card: { ...(first.card as unknown as Record<string, unknown>), setKey: 'base1', setCode: 'BS', setReleaseDate: '1999/01/09', numberSort: 4, numberPrefix: '', number: '4' },
                finish: 'holofoil',
                imageUrl: null,
                language: 'en',
                // MOCK §BOVEDA-REMEDIAR: vista previa «crear»; el dinero solo para súper-admin (BR-7).
                remedy: {
                  outcomePreview: 'created' as const,
                  folio: null,
                  suggestedCostCents: mockIsSuperAdmin() ? 8642 : null,
                  marketCents: mockIsSuperAdmin() ? 12345 : null,
                },
              },
            ].filter((l) => !mockRemediedLines.has(l.orderItemId)),
          }
        : res,
    );
  } catch (e) {
    throw translateFixtureError(e);
  }
}

// ---------- §M4-SHIP · cubeta ENVÍO: palomear, preparado, deshacer, reintento, contador (operador+) ----------

/** `PATCH /admin/shipments/:shipmentId/prep-items/:shipmentItemId` (§M4-SHIP.5). `missingReason` ⇔ `missing`. */
export async function setShipPrepItem(
  shipmentId: string,
  shipmentItemId: string,
  status: PreparationItemStatus,
  missingReason?: MissingReason,
): Promise<SetShipPrepItemResponse> {
  const body: SetShipPrepItemRequest = status === 'missing' ? { status, missingReason } : { status };
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SetShipPrepItemResponse>(`/admin/shipments/${shipmentId}/prep-items/${shipmentItemId}`, {
      method: 'PATCH',
      body,
    });
  }
  try {
    return await delay(m4ship.mockSetShipPrepItem(shipmentId, shipmentItemId, status, missingReason));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * `POST /admin/shipments/:shipmentId/prepared` — dar por preparado y reembolsar lo que falta (§M4-SHIP.5).
 * `expectedRefundCents` = la cifra que el operador VIO (`preparation.refundPreviewCents`), ⛔ nunca sumada aquí.
 */
export async function prepareShipment(shipmentId: string, expectedRefundCents: number): Promise<PrepareShipmentResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<PrepareShipmentResponse>(`/admin/shipments/${shipmentId}/prepared`, {
      method: 'POST',
      body: { expectedRefundCents } satisfies PrepareShipmentRequest,
    });
  }
  try {
    return await delay(m4ship.mockPrepareShipment(shipmentId, expectedRefundCents));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** `DELETE /admin/shipments/:shipmentId/prepared` — deshacer «preparado» (§M4-SHIP.5; v1.80.5: `reclaimed`). */
export async function unprepareShipment(shipmentId: string): Promise<UnprepareShipmentResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<UnprepareShipmentResponse>(`/admin/shipments/${shipmentId}/prepared`, { method: 'DELETE' });
  }
  try {
    return await delay(m4ship.mockUnprepareShipment(shipmentId));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** `POST /admin/refunds/:refundId/retry` — reintentar un reembolso atorado (§M4-SHIP.5, operador+). */
export async function retryRefund(refundId: string): Promise<PaymentRefundDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<PaymentRefundDTO>(`/admin/refunds/${refundId}/retry`, { method: 'POST', body: {} });
  }
  try {
    return await delay(m4ship.mockRetryRefund(refundId));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** `GET /admin/shipments/picking-list/summary` — el contador DERIVADO del badge (§M4-SHIP.11, `no-store`). */
export async function getPickingListSummary(): Promise<PickingListSummaryDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<PickingListSummaryDTO>('/admin/shipments/picking-list/summary');
  // MOCK S-GAS-3 (§19.30.8): `spendAlertsUnseenImmediate` con el mismo predicado que la tarjeta del tablero.
  return delay({ ...m4ship.mockPickingListSummary(fx.mockVaultPreparationQueue().length), spendAlertsUnseenImmediate: spendMock.mockSpendAlertsUnseenImmediate() });
}

// ---------- §M4-SHIP.15 · apartado «Por reponer» ----------

export async function getReplacementCases(filters: ReplacementCasesFilters = {}): Promise<Paginated<ReplacementCaseDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<ReplacementCaseDTO>>('/admin/replacement-cases', {
      query: {
        state: filters.state,
        source: filters.source,
        q: filters.q?.trim() || undefined,
        overdue: filters.overdue ? 'true' : undefined,
        page: filters.page,
      },
    });
  }
  return delay(m4ship.mockReplacementCases(filters));
}

export async function getReplacementCase(caseId: string): Promise<ReplacementCaseDetailDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<ReplacementCaseDetailDTO>(`/admin/replacement-cases/${caseId}`);
  try {
    return await delay(m4ship.mockReplacementCase(caseId));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** `POST /admin/replacement-cases/:id/replace` — reponer o «apareció» (§M4-SHIP.15.4, operador+). */
export async function replaceCase(caseId: string, body: ReplaceCaseRequest): Promise<ReplaceCaseResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<ReplaceCaseResponse>(`/admin/replacement-cases/${caseId}/replace`, { method: 'POST', body });
  }
  try {
    return await delay(m4ship.mockReplaceCase(caseId, body));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** `GET /admin/replacement-cases/:id/refund-preview?amountCents=` (§M4-SHIP.15.5, SOLO super_admin). */
export async function getCaseRefundPreview(caseId: string, amountCents: number | null): Promise<CaseRefundPreviewDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<CaseRefundPreviewDTO>(`/admin/replacement-cases/${caseId}/refund-preview`, {
      query: { amountCents: amountCents ?? undefined },
    });
  }
  try {
    return await delay(m4ship.mockCaseRefundPreview(caseId, amountCents));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** `POST /admin/replacement-cases/:id/refund` — 💰 reembolsar por el monto capturado (SOLO super_admin). */
export async function refundCase(caseId: string, body: CaseRefundRequest): Promise<CaseRefundResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<CaseRefundResponse>(`/admin/replacement-cases/${caseId}/refund`, { method: 'POST', body });
  }
  try {
    return await delay(m4ship.mockRefundCase(caseId, body));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** `POST /admin/replacement-cases/:id/void` — anular (§M4-SHIP.15.10, SOLO super_admin). */
export async function voidCase(caseId: string, body: VoidCaseRequest): Promise<VoidCaseResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<VoidCaseResponse>(`/admin/replacement-cases/${caseId}/void`, { method: 'POST', body });
  }
  try {
    return await delay(m4ship.mockVoidCase(caseId, body.note));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

// ---------- §M4-SHIP.15.13 / .17 · cubeta «Reembolsos manuales (SPEI)» — SOLO super_admin ----------

export async function getManualRefunds(filters: ManualRefundsFilters = {}): Promise<ManualRefundsResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<ManualRefundsResponse>('/admin/manual-refunds', {
      query: { status: filters.status, q: filters.q?.trim() || undefined, page: filters.page, userId: filters.userId },
    });
  }
  try {
    return await delay(m4ship.mockManualRefunds(filters));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

export async function getManualRefund(id: string): Promise<ManualRefundDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<ManualRefundDTO>(`/admin/manual-refunds/${id}`);
  try {
    return await delay(m4ship.mockManualRefund(id));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** La CLABE en claro para copiarla a la banca (auditado; solo `pending`). ⛔ Nunca se persiste en estado global. */
export async function revealManualRefundClabe(id: string): Promise<RevealManualRefundClabeResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<RevealManualRefundClabeResponse>(`/admin/manual-refunds/${id}/reveal-clabe`);
  try {
    return await delay(m4ship.mockRevealManualRefundClabe(id));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** Marcar pagada (D-11: quién y cuándo; clave de rastreo y nota opcionales). Lleva el `revealToken`. */
export async function markManualRefundPaid(id: string, body: MarkManualRefundPaidRequest): Promise<ManualRefundDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<ManualRefundDTO>(`/admin/manual-refunds/${id}/paid`, { method: 'POST', body });
  try {
    return await delay(m4ship.mockMarkManualRefundPaid(id, body));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

export async function cancelManualRefund(id: string, body: ManualRefundNoteRequest): Promise<ManualRefundDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<ManualRefundDTO>(`/admin/manual-refunds/${id}/cancel`, { method: 'POST', body });
  try {
    return await delay(m4ship.mockCancelManualRefund(id, body.note));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** `POST /admin/manual-refunds/:id/reissue` (SEC-SHIP-M4): otra igual desde una cancelada. */
export async function reissueManualRefund(id: string, body: ManualRefundNoteRequest): Promise<ManualRefundDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<ManualRefundDTO>(`/admin/manual-refunds/${id}/reissue`, { method: 'POST', body });
  try {
    return await delay(m4ship.mockReissueManualRefund(id, body.note));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** `POST /admin/refunds/:refundId/to-manual` — pasar a SPEI una fila de tarjeta que Stripe rechazó. */
export async function refundToManual(refundId: string): Promise<ManualRefundDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<ManualRefundDTO>(`/admin/refunds/${refundId}/to-manual`, { method: 'POST', body: {} });
  try {
    return await delay(m4ship.mockRefundToManual(refundId));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

// ---------- §M4-SHIP.17.5 · la vista del súper-admin sobre los reembolsos ----------

export async function getAdminRefunds(filters: AdminRefundsFilters = {}): Promise<AdminRefundsResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminRefundsResponse>('/admin/refunds', {
      query: {
        requestedByRole: filters.requestedByRole,
        actorUserId: filters.actorUserId,
        userId: filters.userId,
        kind: filters.kind,
        status: filters.status,
        from: filters.from,
        to: filters.to,
        page: filters.page,
        pageSize: filters.pageSize,
      },
    });
  }
  try {
    return await delay(m4ship.mockAdminRefunds(filters));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

export async function getOperatorRefundSummary(): Promise<OperatorRefundSummaryResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<OperatorRefundSummaryResponse>('/admin/refunds/operator-summary');
  try {
    return await delay(m4ship.mockOperatorRefundSummary());
  } catch (e) {
    throw translateFixtureError(e);
  }
}

// ---------- ⭐ Skydropx: la ventana «Capturar guía» y lo que cuelga de ella (contrato §M4-SHIP.19.19 / .19.20) ----------
// MOCK: pendiente de backend real — el cotizar/comprar de la fase D no existe todavía; las ramas mock son el
// servidor falso de `mock/skydropx.ts` (conducta del contrato, cifras medidas de PROD §4.4–§4.6).

/** MOCK: la fila admin VIVA (fixture + servidor falso de §M4-SHIP + estado vivo), sin decorar. */
function mockLiveAdminRow(shipmentId: string): AdminShipmentDTO {
  const base = fx.mockAdminShipments.find((s) => s.id === shipmentId);
  if (!base) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Shipment not found' });
  const live = m4ship.mockShipStatusOf(shipmentId);
  return { ...base, ...(m4ship.mockShipAdminAdditions(shipmentId) ?? {}), ...(live ? { status: live } : {}) };
}
async function mockSdx<T>(fn: () => T): Promise<T> {
  try {
    return await delay(fn());
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * `GET /admin/shipments/:id` (§M4, operador+). La ventana lo lee al abrir (paso 0 de §19.19.13) y para
 * RELEER tras un `5xx`/red de la compra (§19.20.5) o un `409 CONFLICT {reason:'address_changed'}`.
 * También lo usa el diálogo SPEI de retiro entregado (§60.4 b paso 2: las líneas con `id` = `shipmentItemId`,
 * folio, carta y `prepStatus`). Fusión panel+skydropx: las dos ramas declaraban esta función; queda una, con el
 * retiro entregado del mock del panel como caso propio.
 */
export async function getAdminShipment(shipmentId: string): Promise<AdminShipmentDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<AdminShipmentDTO>(`/admin/shipments/${shipmentId}`);
  if (shipmentId === m4ship.MOCK_DELIVERED_WITHDRAWAL.id) return delay(structuredClone(m4ship.MOCK_DELIVERED_WITHDRAWAL));
  return mockSdx(() => sdx.mockDecorateAdminShipment(mockLiveAdminRow(shipmentId)));
}

/** `PUT /admin/shipments/:id/address` (§19.20.1, operador+): corrige la dirección DEL ENVÍO con CAS por versión. */
export async function correctShipmentAddress(shipmentId: string, body: CorrectShipmentAddressReq): Promise<CorrectShipmentAddressRes> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<CorrectShipmentAddressRes>(`/admin/shipments/${shipmentId}/address`, { method: 'PUT', body });
  return mockSdx(() => sdx.mockCorrectAddress(mockLiveAdminRow(shipmentId), body));
}

/** `GET /geo/postal-codes/:cp` (§19.5, público): colonias, municipio y estado del CP. */
export async function getPostalCode(cp: string): Promise<PostalCodeDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<PostalCodeDTO>(`/geo/postal-codes/${encodeURIComponent(cp)}`);
  return mockSdx(() => sdx.mockPostalCode(cp));
}

/** `POST /admin/shipments/:id/quote` (§19.19.4, operador+). ⛔ Sin `declaredValueCents`: el seguro lo decide el servidor. */
export async function quoteShipment(shipmentId: string, body: ShipmentQuoteRequest = {}): Promise<ShipmentQuoteDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<ShipmentQuoteDTO>(`/admin/shipments/${shipmentId}/quote`, { method: 'POST', body });
  return mockSdx(() => sdx.mockQuote(mockLiveAdminRow(shipmentId), body));
}

/**
 * 💰 `POST /admin/shipments/:id/label` (§19.7 + §19.19.7 + §19.20.5). Manda lo que el operador VIO
 * (`expectedPriceCents`/`expectedMarginCents`); ⛔ esta función nunca reintenta (un reintento a ciegas es la
 * guía duplicada): el `5xx`/red sube tal cual y la ventana RELEE el envío.
 */
export async function purchaseShipmentLabel(shipmentId: string, body: ShipmentLabelRequest): Promise<ShipmentLabelResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<ShipmentLabelResponse>(`/admin/shipments/${shipmentId}/label`, { method: 'POST', body });
  return mockSdx(() => {
    const res = sdx.mockPurchaseLabel(mockLiveAdminRow(shipmentId), body);
    if (res.outcome === 'labeled') m4ship.mockSetShipStatus(shipmentId, 'guia');
    return res;
  });
}

/**
 * `GET /admin/shipments/:id/label.pdf` (§19.8, operador+): proxy autenticado. La sesión viaja por la cabecera
 * (`requestBlob`), así que la pantalla abre/descarga un `blob:` — ⛔ nunca la URL de Skydropx.
 */
export async function fetchShipmentLabelPdf(shipmentId: string): Promise<BlobResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return requestBlob(`/admin/shipments/${shipmentId}/label.pdf`);
  return mockSdx(() => ({ blob: new Blob(['%PDF-1.4 MOCK'], { type: 'application/pdf' }), filename: `guia-${shipmentId}.pdf` }));
}

/** `POST /admin/shipments/:id/label/cancel` (§19.8, operador+): cancelar y re-emitir (o reintentar la cancelación). */
export async function cancelShipmentLabel(shipmentId: string, reason: string): Promise<CancelShipmentLabelRes> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<CancelShipmentLabelRes>(`/admin/shipments/${shipmentId}/label/cancel`, { method: 'POST', body: { reason } });
  const pickupRow = mockVoidPickupRowLabel(shipmentId); // §CONTACTO §3.3
  if (pickupRow) return delay({ outcome: 'cancelled' as const, shipment: pickupRow });
  return mockSdx(() => {
    const res = sdx.mockCancelLabel(mockLiveAdminRow(shipmentId));
    m4ship.mockSetShipStatus(shipmentId, 'picking');
    return res;
  });
}

/**
 * `POST /admin/shipments/:id/label/release` (§19.18.4, súper-admin, `@MoneyOut`). 💰 v1.80.12.6 (§19.26.3 (b)):
 * `confirmConflict: true` SOLO si la pantalla pintó la casilla y la persona la marcó; ⛔ si no, la clave no viaja.
 */
export async function releaseShipmentLabel(shipmentId: string, note: string, confirmConflict = false): Promise<ReleaseShipmentLabelRes> {
  const body: ReleaseShipmentLabelReq = confirmConflict ? { note, confirmConflict: true } : { note };
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<ReleaseShipmentLabelRes>(`/admin/shipments/${shipmentId}/label/release`, { method: 'POST', body });
  return mockSdx(() => sdx.mockReleaseLabel(mockLiveAdminRow(shipmentId), body));
}

// ---------- 💰 Avisos de gasto (contrato §M4-SHIP.19.29.9 + §19.30; súper-admin, `@MoneyOut()` de clase) ----------
// MOCK: pendiente de backend real — `modules/spend-alerts/` (D2g) se está construyendo; las ramas mock son el
// servidor falso de `mock/spend-alerts.ts`.

/** `GET /admin/spend-alerts` — filtros en query, orden `firstOccurredAt desc`, 25 por página. */
export async function listSpendAlerts(filters: SpendAlertListFilters = {}): Promise<SpendAlertListRes> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SpendAlertListRes>('/admin/spend-alerts', {
      query: {
        kind: filters.kind,
        severity: filters.severity,
        subjectUserId: filters.subjectUserId,
        unseen: filters.unseen ? 'true' : undefined,
        muted: filters.muted === undefined ? undefined : String(filters.muted),
        from: filters.from,
        to: filters.to,
        page: filters.page,
        pageSize: filters.pageSize,
      },
    });
  }
  return mockSdx(() => spendMock.mockListSpendAlerts(filters));
}

/** `GET /admin/spend-alerts/summary?from&to` — el mismo cuerpo que el correo del resumen (GAS-4: se pinta tal cual). */
export async function getSpendAlertSummary(from: string, to: string): Promise<SpendAlertSummaryDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<SpendAlertSummaryDTO>('/admin/spend-alerts/summary', { query: { from, to } });
  return mockSdx(() => spendMock.mockSpendAlertSummary(from, to));
}

/** `GET /admin/spend-alerts/:id` (`404` si no existe). ⛔ Abrirlo NO lo marca visto (GAS-3). */
export async function getSpendAlert(id: string): Promise<SpendAlertDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<SpendAlertDTO>(`/admin/spend-alerts/${encodeURIComponent(id)}`);
  return mockSdx(() => spendMock.mockGetSpendAlert(id));
}

/** `POST /admin/spend-alerts/seen {ids}` — idempotente; ⛔ sin borrar ni «no visto». `skipped` desde v1.80.12.10. */
export async function markSpendAlertsSeen(ids: string[]): Promise<MarkSpendAlertsSeenRes> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<MarkSpendAlertsSeenRes>('/admin/spend-alerts/seen', { method: 'POST', body: { ids } });
  return mockSdx(() => spendMock.mockMarkSpendAlertsSeen(ids));
}

/** `POST /admin/shipments/:id/refresh-tracking` (§19.10, operador+, 6/min). */
export async function refreshShipmentTracking(shipmentId: string): Promise<AdminShipmentDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<AdminShipmentDTO>(`/admin/shipments/${shipmentId}/refresh-tracking`, { method: 'POST' });
  return mockSdx(() => {
    if ((fx.mockSettings.shippingProvider ?? 'off') !== 'skydropx') {
      throw new fx.ApiFixtureError(404, 'FEATURE_DISABLED', 'shipping provider off');
    }
    return sdx.mockDecorateAdminShipment(mockLiveAdminRow(shipmentId));
  });
}

/** `GET /admin/shipments/departure?date=` (§19.9, operador+). */
export async function getDepartureBoard(date?: string): Promise<DepartureBoardDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<DepartureBoardDTO>('/admin/shipments/departure', { query: { date } });
  return mockSdx(() => sdx.mockDepartureBoard((id) => m4ship.mockShipStatusOf(id)));
}

/** `POST /admin/shipments/departed` (§19.9, operador+): «Ya los dejé en la sucursal». */
export async function markShipmentsDeparted(shipmentIds: string[]): Promise<DepartedResultDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<DepartedResultDTO>('/admin/shipments/departed', { method: 'POST', body: { shipmentIds } });
  return mockSdx(() =>
    sdx.mockDeparted(shipmentIds, (id) => {
      m4ship.mockSetShipStatus(id, 'enviado');
      const i = fx.mockAdminShipments.findIndex((x) => x.id === id);
      if (i >= 0) fx.mockAdminShipments[i] = { ...fx.mockAdminShipments[i], status: 'enviado' };
    }),
  );
}

/** `GET /admin/shipping/packages` (§19.20.3: operador+). */
export async function listShippingPackages(): Promise<ShippingPackageDTO[]> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<{ packages: ShippingPackageDTO[] }>('/admin/shipping/packages');
    return res.packages;
  }
  return mockSdx(() => sdx.mockShippingPackages());
}

/** `PUT /admin/shipping/packages` (§19.13, súper-admin): reemplazo entero. */
export async function putShippingPackages(packages: ShippingPackageDTO[]): Promise<ShippingPackageDTO[]> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<{ packages: ShippingPackageDTO[] }>('/admin/shipping/packages', { method: 'PUT', body: { packages } });
    return res.packages;
  }
  return mockSdx(() => sdx.mockPutShippingPackages(packages));
}

/** `GET /admin/shipping/catalogs` (§19.19.6, súper-admin). */
export async function getShippingCatalogs(): Promise<ShippingCatalogsDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<ShippingCatalogsDTO>('/admin/shipping/catalogs');
  return mockSdx(() => sdx.mockShippingCatalogs());
}

/**
 * `GET /admin/shipping/catalogs/consignment-notes?description=` (§19.19.6 + §19.22.3, súper-admin): solo la primera
 * página; `hasMore` ⇒ la pantalla pide afinar. `description` 3..60 tras trim (si no, `400 {field:'description'}`).
 */
export async function searchConsignmentNotes(description: string): Promise<ConsignmentNotesSearchDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<ConsignmentNotesSearchDTO>('/admin/shipping/catalogs/consignment-notes', { query: { description } });
  }
  return mockSdx(() => sdx.mockSearchConsignmentNotes(description));
}

/** `GET /admin/shipping/balance` (§19.13, súper-admin; leído en vivo). */
export async function getShippingBalance(): Promise<ShippingBalanceDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<ShippingBalanceDTO>('/admin/shipping/balance');
  return mockSdx(() => sdx.mockShippingBalance());
}

/**
 * Captura de guía (M4, `vault_operator+`): asigna carrier + trackingNumber y avanza a `guia`
 * (contrato §M4 · POST /admin/shipments/:id/tracking).
 * `shippingCostCents` (v1.4-finance) es opcional (costo real en centavos MXN que la plataforma
 * paga a la paquetería); se envía solo cuando el operador lo captura. Entero ≥ 0.
 */
export async function saveShipmentTracking(
  shipmentId: string,
  input: ShipmentTrackingRequest,
): Promise<ShipmentTrackingResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<ShipmentTrackingResponse>(`/admin/shipments/${shipmentId}/tracking`, {
      method: 'POST',
      body: input,
    });
  }
  // MOCK: pendiente de backend real — actualiza el envío en memoria y lo avanza a `guia`.
  // Refleja el cambio también en la cola ADMIN (mockAdminShipments) para la vista M4.
  // MOCK §M4-SHIP.6: la guía EXIGE «preparado» (y cero casos abiertos en un retiro; origen `settled`).
  try {
    m4ship.mockAssertShipmentCanAdvance(shipmentId, 'guia');
  } catch (e) {
    throw translateFixtureError(e);
  }
  m4ship.mockSetShipStatus(shipmentId, 'guia');
  const externalTracking = mockExternalTrackingFor(input.carrier, input.trackingNumber);
  const adminIdx = fx.mockAdminShipments.findIndex((s) => s.id === shipmentId);
  if (adminIdx >= 0) {
    fx.mockAdminShipments[adminIdx] = {
      ...fx.mockAdminShipments[adminIdx],
      carrier: input.carrier,
      trackingNumber: input.trackingNumber,
      status: 'guia',
      externalTracking,
    };
  }
  const idx = fx.mockShipments.findIndex((s) => s.id === shipmentId);
  if (idx >= 0) {
    fx.mockShipments[idx] = {
      ...fx.mockShipments[idx],
      carrier: input.carrier,
      trackingNumber: input.trackingNumber,
      status: 'guia',
    };
    return delay({ ...fx.mockShipments[idx], externalTracking });
  }
  if (adminIdx >= 0) {
    return delay({
      id: shipmentId,
      status: 'guia',
      carrier: input.carrier,
      trackingNumber: input.trackingNumber,
      createdAt: fx.mockAdminShipments[adminIdx].requestedAt ?? new Date().toISOString(),
      items: [],
      externalTracking,
    });
  }
  throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Shipment not found' });
}

/**
 * Transiciones LEGALES de estado de envío — espejo EXACTO de `ShipmentsService.TRANSITIONS`
 * (backend). Fuente única para (a) validar la legalidad en la rama mock y (b) que M4View
 * ofrezca solo transiciones válidas. `solicitado→picking` es por WEBHOOK y `picking→guia` va por
 * la captura de guía; la UI decide cuáles exponer como botón MANUAL (ver M4View).
 */
export const SHIPMENT_TRANSITIONS: Record<ShipmentStatus, ShipmentStatus[]> = {
  solicitado: ['picking', 'cancelado'],
  // v1.80 (§M4-SHIP.9): un envío PAGADO no se cancela a mano (`409 PAID_SHIPMENT_NOT_CANCELLABLE`).
  picking: ['guia'],
  guia: ['enviado'],
  enviado: ['entregado'],
  entregado: [],
  cancelado: [],
};

/**
 * Cambio de estado MANUAL de un envío (contrato §M4 · PATCH /admin/shipments/:id/status,
 * `vault_operator+`). Body `{ to }`. El backend solo acepta una transición LEGAL de la tabla
 * TRANSITIONS (una ilegal → `409 CONFLICT`). Al éxito, M4 invalida `['admin-shipments']` y
 * `['admin-preparation-queue']`.
 */
export async function updateAdminShipmentStatus(
  id: string,
  to: ShipmentStatus,
): Promise<AdminShipmentDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminShipmentDTO>(`/admin/shipments/${id}/status`, {
      method: 'PATCH',
      body: { to },
    });
  }
  // MOCK: espeja la tabla TRANSITIONS del backend (transición ilegal → 409 CONFLICT).
  const idx = fx.mockAdminShipments.findIndex((s) => s.id === id);
  if (idx < 0) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Shipment not found' });
  const current = m4ship.mockShipStatusOf(id) ?? fx.mockAdminShipments[idx].status;
  // MOCK §M4-SHIP.6/.9: las guardas de guía, enviado y «cancelar pagado» van ANTES de la tabla.
  if (to !== 'solicitado' && to !== 'picking') {
    try {
      m4ship.mockAssertShipmentCanAdvance(id, to);
    } catch (e) {
      throw translateFixtureError(e);
    }
  }
  const allowed = SHIPMENT_TRANSITIONS[current] ?? [];
  if (!allowed.includes(to)) {
    throw new ApiClientError(409, {
      code: 'CONFLICT',
      message: `Invalid transition ${current} -> ${to}`,
    });
  }
  m4ship.mockSetShipStatus(id, to);
  fx.mockAdminShipments[idx] = { ...fx.mockAdminShipments[idx], status: to };
  // Espeja el estado también en "mis envíos" (mockShipments) si el mismo id existe ahí.
  const mine = fx.mockShipments.findIndex((s) => s.id === id);
  if (mine >= 0) fx.mockShipments[mine] = { ...fx.mockShipments[mine], status: to };
  return delay({ ...fx.mockAdminShipments[idx] });
}

// ---------- Buylist ----------
// ---------- Cotizador · búsqueda sobre TODO el catálogo (contrato §6, v1.3) ----------
/**
 * Sets con cartas importadas para el dropdown del cotizador (contrato GET /buylist/sets).
 * A diferencia de GET /catalog/sets (solo sets con inventario publicado), aquí aparecen
 * TODOS los sets del catálogo.
 *
 * ⚠️ Devuelve **`BuylistSetDTO`**, no `CardSetDTO`: este endpoint —y solo éste— emite
 * `logoUrl` (`string | null`, clave SIEMPRE presente) porque es la **fuente client-side de la
 * retícula de tejas del cotizador** (§4.41.5/§4.41.6). El tipo propio es el candado: con él,
 * quitar el campo de la respuesta **rompe el typecheck** de `fetchQuoterIndex` en vez de dejar
 * la única teja sin logo del producto (DT-Gd).
 */
export async function listBuylistSets(): Promise<BuylistSetDTO[]> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<{ data: BuylistSetDTO[] }>('/buylist/sets');
    return res.data;
  }
  // v1.33 (P-27, §4.31d): el subset de un master combinado se pliega en el principal (una entrada
  // combinada única en el dropdown del cotizador); esa entrada trae `partSetIds` para expandir el filtro.
  // Fixture PROPIO de este endpoint (con logo), distinto del de `/catalog/sets`.
  return delay(fx.foldSetsForDropdown(fx.mockBuylistSets));
}

export interface BuylistCardsFilters {
  setId?: string;
  q?: string;
  rarity?: string;
  page?: number;
  pageSize?: number;
}

/**
 * Búsqueda paginada sobre TODA la tabla Card para el picker del cotizador
 * (contrato GET /buylist/cards). NO filtra por inventario ni por precio: una carta
 * fuera de bóveda también se puede vender (condición de compra siempre NM).
 */
export async function searchBuylistCards(
  filters: BuylistCardsFilters = {},
  opts: { signal?: AbortSignal } = {},
): Promise<Paginated<CardDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<CardDTO>>('/buylist/cards', {
      signal: opts.signal,
      query: {
        setId: filters.setId,
        q: filters.q,
        rarity: filters.rarity,
        page: filters.page,
        pageSize: filters.pageSize,
      },
    });
  }
  // MOCK: busca sobre todo el catálogo (mockCards), no solo la vitrina de Compra.
  let data = [...fx.mockCards];
  // v1.33 (P-27, §4.31d): pedir por el principal de un master combinado EXPANDE a `setId IN partSetIds`
  // (Celebrations lista las cartas de cel25 + cel25c); un set normal filtra por su único id.
  if (filters.setId) {
    const ids = new Set(fx.expandSetIdFilter(filters.setId));
    data = data.filter((c) => ids.has(c.setId));
  }
  if (filters.q) {
    const q = filters.q.toLowerCase();
    data = data.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.number ?? '').toLowerCase().includes(q),
    );
  }
  if (filters.rarity) data = data.filter((c) => c.rarity === filters.rarity);
  // v1.29/v1.30 (§4.27/§4.29): GET /buylist/cards ecoa los productos SEPARADOS de la carta en
  // `CardDTO.separateProducts`; el cotizador (fetchQuoterBinder) los propaga a la celda y los
  // cotiza como líneas propias por `productId`. El mock los adjunta desde las fixtures.
  data = data.map((c) => {
    const sep = fx.mockSeparateProductsForCard(c.id);
    return sep ? { ...c, separateProducts: sep } : c;
  });
  return delay(paginate(data, filters));
}

export interface BuylistQuoteInput {
  cardId: string;
  /**
   * ⚠️ v1.53 (MONEY, BREAKING — contrato §6, ARCHITECTURE §4.40): `"raw"` y SOLO `"raw"`.
   * `graded`/`sealed` ⇒ `422 BUYLIST_RAW_ONLY` server-side (`PROJECT.md` §E, §K LOCKED, criterio 61).
   */
  productType: 'raw';
  rawCondition?: RawCondition;
  /** v1.6-finish: acabado a cotizar; default `normal`. Debe pertenecer a card.availableFinishes. */
  finish?: Finish;
  /**
   * v1.30 (§4.29, ADITIVO): TCGplayer `productId` de un PRODUCTO SEPARADO (deck_exclusive/promo,
   * `separateProducts`). Presente ⇒ la línea es ESE producto (acabado ∈ `CardProduct.finishes`,
   * referencia/precio PROPIOS por ese productId). Ausente ⇒ set_base por (cardId, finish).
   */
  productId?: number;
  /** §BUYLIST-ES (ADITIVO): idioma de la carta; omitido ⇒ `en`. */
  language?: CardLanguage;
}

/**
 * MOCK §BUYLIST-ES (F2): el mock hace de SERVIDOR con el dial `spanishEnabled` de `mockBuylistQuotePolicy`.
 * Con el dial apagado NO añade campo alguno (forma de siempre). Encendido: `offers.{en,es}` +
 * `spanishEligible` + `breakdown` (mercado → −idioma → ajustado → % → oferta). Es una aproximación de demo
 * sobre `mockDemoBuyQuote`; el cálculo real vive en `decideBuyLine` (backend). Jamás sube la oferta ES por
 * encima de la EN (anti-inflado, contrato §3.4).
 */
function mockApplyLanguage(base: BuylistQuoteResponse, language: CardLanguage | undefined): BuylistQuoteResponse {
  const policy = fx.mockBuylistQuotePolicy;
  if (!policy.spanishEnabled) return base;
  const ref = base.referencePrice.status === 'priced' ? (base.referencePrice.priceMxnCents ?? null) : null;
  const en = base.quote.quotedPriceCents;
  if (ref == null || en == null) return { ...base, language: 'en', spanishEligible: false, offers: { en, es: null } };
  const pct = policy.spanishPenaltyPct ?? 15;
  // Contrato §3: castigo half_up sobre el MERCADO; la curva sobre el ajustado; tope ES ≤ EN.
  const penaltyCents = Math.floor((ref * pct + 50) / 100);
  const adjusted = ref - penaltyCents;
  const curveRaw = fx.mockDemoBuyQuote(adjusted).cents;
  const es = curveRaw == null ? null : Math.min(curveRaw, en);
  const offers = { en, es };
  const enBreakdown = {
    marketMxnCents: ref, languagePenalty: null, adjustedMarketCents: ref,
    curveBp: Math.round((en * 10000) / ref), curveOfferCents: en, cap: null, source: 'curve' as const,
    finalOfferCents: en,
  };
  if (language !== 'es' || es == null || curveRaw == null) {
    return { ...base, language: 'en', spanishEligible: true, offers, breakdown: enBreakdown };
  }
  return {
    ...base,
    language: 'es',
    spanishEligible: true,
    offers,
    quote: { ...base.quote, quotedPriceCents: es },
    breakdown: {
      marketMxnCents: ref,
      languagePenalty: { pct, cents: -penaltyCents },
      adjustedMarketCents: adjusted,
      // `curveBp` es informativo (derivado del dinero ya calculado); el monto manda.
      curveBp: Math.floor((curveRaw * 10000) / adjusted + 0.5),
      curveOfferCents: curveRaw,
      cap: es < curveRaw ? { reason: 'en_offer', cents: es } : null,
      source: 'curve',
      finalOfferCents: es,
    },
  };
}

/**
 * MOCK v2.0 (P-48): cotización de COMPRA por la **curva** sobre una (acabado, referencia) ya
 * resueltas. La `rarity` viaja como dato INFORMATIVO del catálogo — el monto **no depende de
 * ella** (criterio 84) ni del acabado: el acabado solo elige DE QUÉ VARIANTE se lee el mercado.
 *
 * ⚠️ El cálculo real vive en el BACKEND (ARCHITECTURE §4.36.1); `fx.mockDemoBuyQuote` es una
 * aproximación de demo del modo sin backend, no la curva. Money-safe: **sin dato de mercado ⇒
 * PRECIO PENDIENTE** (el bin NO rellena el hueco, §4.36.0) — jamás MX$0.
 */
function mockRuleQuote(
  rarity: string,
  finish: Finish,
  refCents: number | null,
  productId?: number,
): BuylistQuoteResponse {
  const quote = fx.mockDemoBuyQuote(refCents);
  const referencePrice: BuylistQuoteResponse['referencePrice'] =
    refCents != null ? { status: 'priced', priceMxnCents: refCents } : { status: 'pending' };
  const base = {
    rarity,
    finish,
    ...(productId != null ? { productId } : {}),
    priceBasis: quote.basis,
    paymentNotice: 'PAY_AFTER_RECEIPT' as const,
  };
  if (quote.cents == null) {
    return {
      ...base,
      quote: { status: 'precio_pendiente', quotedPriceCents: null, currency: 'MXN' },
      referencePrice: { status: 'pending' },
    };
  }
  return {
    ...base,
    quote: { status: 'cotizada', quotedPriceCents: quote.cents, currency: 'MXN' },
    referencePrice,
  };
}

/** Códigos de error POR-ÍTEM del contrato (§6/§4.29/§4.40) que el mock puede emitir. */
type MockQuoteItemError =
  | 'NOT_FOUND'
  | 'FINISH_NOT_AVAILABLE'
  | 'PRODUCT_NOT_FOUND'
  | 'PRODUCT_CARD_MISMATCH'
  | 'BUYLIST_RAW_ONLY'
  | 'LANGUAGE_NOT_ELIGIBLE'
  | 'LANGUAGE_NOT_AVAILABLE'
  | 'STAMP_NOT_AVAILABLE';

/**
 * MOCK v1.30 (§4.29): resuelve UN ítem de cotización (carta BASE o PRODUCTO SEPARADO por
 * `productId`) al shape del contrato. Con `productId`: valida el acabado contra
 * `CardProduct.finishes` (default-ea al único acabado si se omite) y lee el precio PROPIO del
 * producto (money-safe: sin referencia ⇒ precio_pendiente, nunca 0); `productId` inexistente ⇒
 * PRODUCT_NOT_FOUND; que NO cuelgue del cardId ⇒ PRODUCT_CARD_MISMATCH (jamás fusión con el
 * set_base). Sin `productId`: comportamiento v1.29 (set_base por (cardId, finish)).
 */
function mockResolveQuoteItem(
  // `productType` se tipa aquí como `string` A PROPÓSITO: los DTOs ya lo estrechan a `"raw"`, pero
  // el mock hace de SERVIDOR y la guarda de v1.53 es server-side (§4.40.3.2) — tiene que poder
  // rechazar un payload que llegue fuera de tipo (JS crudo, bundle viejo en caché), igual que el
  // backend rechaza un `curl`.
  item: { cardId: string; productType?: string; finish?: Finish; productId?: number; language?: CardLanguage },
  // El batch valida el acabado base ∈ availableFinishes (SEC-A1, por-ítem); el quote por-carta NO lo
  // hacía (retrocompat de mock) — se preserva ese matiz con este flag. La whitelist del PRODUCTO
  // separado (CardProduct.finishes) SIEMPRE se valida (contrato §4.29, ambos endpoints).
  opts: { validateBaseFinish?: boolean } = {},
): { ok: true; payload: BuylistQuoteResponse } | { ok: false; code: MockQuoteItemError } {
  // v1.53 (§4.40) — el buylist compra raw y solo raw (`PROJECT.md` §E, §K LOCKED, criterio 61).
  // Se evalúa ANTES que la existencia de la carta: es una regla de negocio sobre la línea, no una
  // búsqueda. En el batch el llamador lo convierte en `ok:false` POR ÍTEM (HTTP 200); en el quote
  // por-carta y en la solicitud, en `422`.
  if (item.productType !== undefined && item.productType !== 'raw') {
    return { ok: false, code: 'BUYLIST_RAW_ONLY' };
  }
  const card = fx.mockCards.find((c) => c.id === item.cardId);
  if (!card) return { ok: false, code: 'NOT_FOUND' };
  const rarity = card.rarity ?? '';

  if (item.productId != null && MOCK_LEAGUE[item.cardId]?.productId === item.productId) {
    // §BUYLIST-ES F4: producto de liga. Dial apagado ⇒ 400 `STAMP_NOT_AVAILABLE`; encendido ⇒ se cotiza como versión propia.
    if (!fx.mockBuylistQuotePolicy.leagueEnabled) return { ok: false, code: 'STAMP_NOT_AVAILABLE' };
    const finish: Finish = item.finish ?? 'holofoil';
    const baseQ = mockApplyLanguage(mockRuleQuote(rarity, finish, fx.mockMarketReferenceForVariant(item.cardId, finish) ?? null), 'en');
    return { ok: true, payload: mockApplyLeague(baseQ, item.cardId, item.language, item.productId) };
  }
  if (item.productId != null) {
    const res = fx.resolveSeparateProduct(item.cardId, item.productId);
    if (res.status === 'not_found') return { ok: false, code: 'PRODUCT_NOT_FOUND' };
    if (res.status === 'mismatch') return { ok: false, code: 'PRODUCT_CARD_MISMATCH' };
    const product = res.product;
    // §4.29b: acabado omitido con UN solo acabado ⇒ se default-ea a ese; con >1 es obligatorio.
    const finish: Finish = item.finish ?? (product.finishes.length === 1 ? product.finishes[0] : 'normal');
    if (!product.finishes.includes(finish)) return { ok: false, code: 'FINISH_NOT_AVAILABLE' };
    const refCents = product.prices.find((p) => p.finish === finish)?.marketReferenceMxnCents ?? null;
    // §BUYLIST-ES F2: el producto separado (promo/deck_exclusive) NO es elegible para español.
    if (item.language === 'es') return { ok: false, code: 'LANGUAGE_NOT_ELIGIBLE' };
    return { ok: true, payload: mockRuleQuote(rarity, finish, refCents, item.productId) };
  }

  const finish: Finish = item.finish ?? 'normal';
  if (opts.validateBaseFinish && !card.availableFinishes.includes(finish)) {
    return { ok: false, code: 'FINISH_NOT_AVAILABLE' };
  }
  const refCents = fx.mockMarketReferenceForVariant(item.cardId, finish) ?? null;
  if (item.language === 'es' && !fx.mockBuylistQuotePolicy.spanishEnabled) {
    return { ok: false, code: 'LANGUAGE_NOT_AVAILABLE' };
  }
  return {
    ok: true,
    payload: mockApplyLeague(mockApplyLanguage(mockRuleQuote(rarity, finish, refCents), item.language), item.cardId, item.language, undefined),
  };
}

export async function getBuylistQuote(input: BuylistQuoteInput): Promise<BuylistQuoteResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<BuylistQuoteResponse>('/buylist/quote', { method: 'POST', body: input });
  }
  const res = mockResolveQuoteItem(input);
  if (!res.ok) {
    // Por-carta el error es HTTP (404 NOT_FOUND; 422 el resto, incl. PRODUCT_* de §4.29).
    throw new ApiClientError(res.code === 'NOT_FOUND' ? 404 : 422, { code: res.code, message: res.code });
  }
  return delay(mockCredit.quoteLine(res.payload));
}

/** Cap de ítems por request de POST /buylist/quote/batch (contrato §6 · BUYLIST_QUOTE_BATCH_MAX). */
export const BUYLIST_QUOTE_BATCH_MAX = 50;

/**
 * Cotización en LOTE (contrato §6 · POST /buylist/quote/batch, v1.15, `public`, READ-ONLY). Cotiza
 * N cartas en 1 request (mata el fan-out FE-12: antes N cartas = N POST /buylist/quote). NO crea
 * solicitud, NO mueve dinero, NO persiste. TOLERANTE A ERRORES POR-ÍTEM: una carta inválida sale
 * `ok:false` (NOT_FOUND / FINISH_NOT_AVAILABLE / v1.30 §4.29: PRODUCT_NOT_FOUND / PRODUCT_CARD_MISMATCH)
 * y NO tumba las demás (HTTP global 200). Cap 50 ítems (vacío/sobre-cap → 400 VALIDATION_ERROR).
 * Reusa la misma resolución de monto que el quote por-carta; con `productId` cotiza el producto
 * SEPARADO como línea propia (su acabado/referencia/precio), no el set_base.
 */
export async function batchQuote(items: BuylistQuoteItemDTO[]): Promise<BuylistBatchQuoteResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<BuylistBatchQuoteResponse>('/buylist/quote/batch', {
      method: 'POST',
      body: { items },
    });
  }
  // MOCK: espeja el contrato — cap a nivel request (vacío/>50 → 400) y errores POR-ÍTEM (200 global).
  if (items.length === 0 || items.length > BUYLIST_QUOTE_BATCH_MAX) {
    throw new ApiClientError(400, {
      code: 'VALIDATION_ERROR',
      message: `items must be between 1 and ${BUYLIST_QUOTE_BATCH_MAX}`,
    });
  }
  // Mensajes EN de fallback por código (el front los traduce por `error.code`; SEC-A1).
  const errorMessage: Record<MockQuoteItemError, string> = {
    NOT_FOUND: 'Card not found',
    FINISH_NOT_AVAILABLE: 'Finish is not available for this card',
    PRODUCT_NOT_FOUND: 'Product not found',
    PRODUCT_CARD_MISMATCH: 'Product does not belong to this card',
    BUYLIST_RAW_ONLY: 'The buylist only accepts raw cards',
    LANGUAGE_NOT_ELIGIBLE: 'This card is not eligible in Spanish',
    LANGUAGE_NOT_AVAILABLE: 'Spanish offers are not available',
    STAMP_NOT_AVAILABLE: 'League versions are not available',
  };
  const results: BuylistBatchQuoteResultDTO[] = items.map((item, index) => {
    // v1.30 (§4.29): resuelve base O producto separado por-ítem; errores por-ítem NO tumban el lote.
    // El batch SÍ valida el acabado base ∈ availableFinishes (SEC-A1, como antes).
    const res = mockResolveQuoteItem(item, { validateBaseFinish: true });
    if (!res.ok) {
      return { index, cardId: item.cardId, ok: false, error: { code: res.code, message: errorMessage[res.code] } };
    }
    return { index, cardId: item.cardId, ok: true, ...mockCredit.quoteLine(res.payload), ...(mockBuylistCardCap() === 0 ? { atCap: true } : {}) };
  });
  return delay({ results });
}

/**
 * Política pública del cotizador (contrato §6 · `GET /buylist/quote-policy`, v1.51.4 · D43).
 * `public`, READ-ONLY, cacheable (`Cache-Control: public, max-age=300`). Devuelve UN entero:
 * `minimumRequestCents`. Es lo único que el cotizador público necesita para cumplir el criterio
 * 132(a) de PROJECT.md (decir CUÁNTO FALTA con el número correcto y no dejar proceder el botón).
 *
 * ⚠️ Consumo normado por el contrato: se pide AL MONTAR el cotizador (ver `useQuotePolicy`), no
 * se guarda en un store de vida larga entre navegaciones — la caché pública es de 5 minutos.
 * ⚠️ Degradación FAIL-OPEN: si falla, el llamador NO pinta faltante, NO inventa mínimo y DEJA el
 * botón habilitado; la puerta real es el `422 BUYLIST_MINIMUM_NOT_MET` del servidor.
 */
export async function getBuylistQuotePolicy(): Promise<BuylistQuotePolicyDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<BuylistQuotePolicyDTO>('/buylist/quote-policy');
  // MOCK: el dial sembrado hace de servidor falso (fixtures), no de default del cliente.
  return delay(mockCredit.policy({ ...fx.mockBuylistQuotePolicy }));
}

export async function getSellRequests(): Promise<SellRequestDTO[]> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<{ data: SellRequestDTO[] }>('/buylist/requests');
    return res.data;
  }
  // MOCK: el servidor falso proyecta `isTerminal` (server-derived, §4.39c sitio 9) igual que
  // el backend real: la fixture guarda la FILA, nunca el campo derivado.
  return delay(fx.mockSellRequests.map(fx.mockSellRequestDTO));
}

/**
 * **DETALLE de una solicitud propia** (contrato §6 · `GET /buylist/requests/:id`, `customer`).
 *
 * Es la fuente del PORTAL DEL VENDEDOR (§23.5): trae `offer` (la oferta como la ve él, `null`
 * mientras no esté emitida), `pickupAddress`, `expiredReason`, `lastOfferCancelledAt` e
 * `isTerminal`. **Exige sesión del dueño**: una solicitud ajena responde `404` (no `403`, para
 * no confirmar que existe), así que la pantalla trata el 404 como «no encontrada» sin más.
 */
/**
 * 💰 rev BSD-1 (§BSD.4.4) — **la etiqueta del vendedor** (`GET /buylist/requests/:id/label.pdf`, el dueño). Proxy: la sesión
 * viaja en la cabecera (`requestBlob`) y la pantalla guarda un `blob:` — ⛔ nunca la URL de Skydropx. Errores tal cual:
 * `404 NOT_FOUND` / `404 LABEL_NOT_AVAILABLE`, `409 SHIPPING_PROVIDER_NOT_CONFIGURED`, `502 SHIPPING_PROVIDER_ERROR`.
 */
export async function fetchSellRequestLabelPdf(id: string): Promise<BlobResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return requestBlob(`/buylist/requests/${id}/label.pdf`);
  const req = fx.mockSellRequests.find((r) => r.sellRequestId === id);
  if (!req) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Sell request not found' });
  if (req.labelPdfAvailable !== true) throw new ApiClientError(404, { code: 'LABEL_NOT_AVAILABLE', message: 'No label' });
  return delay({ blob: new Blob(['%PDF-1.4 MOCK'], { type: 'application/pdf' }), filename: `guia-${id.slice(0, 8)}.pdf` });
}

export async function getSellRequest(id: string): Promise<SellRequestDetailDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<SellRequestDetailDTO>(`/buylist/requests/${id}`);
  // MOCK: el servidor falso proyecta lo que el backend real deriva (`isTerminal`) y adjunta la
  // oferta SOLO cuando la fila la tiene emitida — igual que `offerPublicDTO`. El `locale` que
  // alimenta `offer.terms` sale del usuario en sesión, que es el `User.locale` que lee el
  // backend real: los términos son DATO renderizado por el servidor, no copy del front.
  const req = fx.mockSellRequests.find((r) => r.sellRequestId === id);
  if (!req) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Sell request not found' });
  const ownerLocale = getStoredUser()?.locale === 'en' ? 'en' : 'es';
  return delay(mockCredit.sellDetail(mockPatternSellerDetail(fx.mockSellRequestDetailDTO(req, ownerLocale))));
}

/**
 * **RESPUESTA A LA OFERTA** (contrato §6 · `POST /buylist/requests/:id/offer-response`,
 * `customer`). Body `{ decision: 'accept' | 'reject' }` — **y nada más**.
 *
 * ⚠️ **SEC-A1: el monto NO viaja del cliente al servidor** (criterio 120). Aceptar es aceptar
 * *la oferta que está guardada*, no mandar un número: **la defensa es la forma del DTO**, no una
 * validación. Si alguna vez alguien añade aquí un campo de monto «para confirmar», habrá abierto
 * la puerta que este endpoint existe para tener cerrada.
 *
 * ⚠️ **TODO-O-NADA** (D1, criterio 118): no hay parámetro de líneas ni contraoferta. El vendedor
 * ve el desglose completo y acepta o rechaza **el paquete entero**.
 *
 * ⚠️ **NO es `respondSellRequest`.** Aquél responde a un AJUSTE de precio de una carta que ya
 * tenemos; éste responde a un CONTRATO DE COMPRA antes de gastar un peso en envío. Son dos actos
 * de negocio distintos y el contrato los mantiene en dos endpoints distintos a propósito.
 *
 * Errores: `409 OFFER_EXPIRED` (venció el plazo), `409 OFFER_NOT_PENDING` (cualquier otro
 * estado), `404 NOT_FOUND` (inexistente o de otro dueño), `400 VALIDATION_ERROR`.
 */
export async function respondToSellOffer(
  id: string,
  decision: 'accept' | 'reject',
  /** §CREDITO-TIENDA §6: solo se manda si la oferta trae crédito (sin él, el cuerpo de siempre; default `spei`). */
  payoutMethod?: SellPayoutMethod,
): Promise<SellOfferResponseDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SellOfferResponseDTO>(`/buylist/requests/${id}/offer-response`, {
      method: 'POST',
      body: { decision, ...(payoutMethod ? { payoutMethod } : {}) },
    });
  }
  if (payoutMethod) mockCredit.setMethod(id, payoutMethod);
  // MOCK: replica la TABLA DE TRANSICIÓN del contrato §6, incluidos sus dos `409`. La rama del
  // plazo vencido la decide el SERVIDOR FALSO (no la pantalla): es exactamente el reparto de
  // responsabilidades del backend real.
  const req = fx.mockSellRequests.find((r) => r.sellRequestId === id);
  if (!req) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Sell request not found' });
  const offer = fx.mockSellOffer(req, getStoredUser()?.locale === 'en' ? 'en' : 'es');
  if (req.status !== 'ofertada' || !offer) {
    throw new ApiClientError(409, {
      code: 'OFFER_NOT_PENDING',
      message: 'There is no pending offer for this request',
      details: { status: req.status },
    });
  }
  if (new Date(offer.acceptDeadlineAt).getTime() <= Date.now()) {
    throw new ApiClientError(409, {
      code: 'OFFER_EXPIRED',
      message: 'The offer deadline has passed',
      details: { offerAcceptDeadlineAt: offer.acceptDeadlineAt },
    });
  }
  const acceptedAt = new Date().toISOString();
  req.status = decision === 'accept' ? 'aceptada' : 'rechazada';
  if (decision === 'accept') req.offerAcceptedAt = acceptedAt;
  const detail = fx.mockSellRequestDetailDTO(req, getStoredUser()?.locale === 'en' ? 'en' : 'es');
  return delay({
    sellRequestId: req.sellRequestId,
    status: req.status as 'aceptada' | 'rechazada',
    ...(decision === 'accept' ? { acceptedAt } : {}),
    isTerminal: detail.isTerminal,
    // El contrato devuelve la oferta ÍNTEGRA también al rechazar: el vendedor tiene derecho al
    // registro de lo que se le ofreció.
    offer: detail.offer ?? offer,
  });
}

export interface CreateSellRequestInput {
  // v1.3.1: los items YA NO envían `category`; el backend deriva la regla server-side
  // de Card.rarity (SEC-A1). Un `category` del cliente se ignoraría.
  // v1.6-finish: cada item lleva `finish?` (default normal, validado ∈ card.availableFinishes);
  // se snapshotea en SellRequestItem.finish y se propaga al InventoryItem al convertir (M5).
  items: {
    cardId: string;
    /**
     * ⚠️ v1.53 (MONEY, BREAKING — contrato §6, ARCHITECTURE §4.40): `"raw"` y SOLO `"raw"`.
     * Aquí NO hay degradación por-ítem (a diferencia de `/quote/batch`): un item `graded`/`sealed`
     * ⇒ `422 BUYLIST_RAW_ONLY` y **la solicitud no se crea** (`createRequest` congela dinero en una
     * transacción, es todo-o-nada).
     */
    productType: 'raw';
    rawCondition?: RawCondition;
    finish?: Finish;
    // v1.30 (§4.29): TCGplayer `productId` cuando el ítem es un PRODUCTO SEPARADO
    // (deck_exclusive/promo). Se snapshotea en SellRequestItem.cardProductId server-side.
    productId?: number;
    /** §BUYLIST-ES (ADITIVO): `'es'` solo cuando la carta es en español; en inglés se OMITE (= comportamiento de hoy). */
    language?: CardLanguage;
  }[];
  /**
   * ⚠️ v1.51.3 (D36/D37) — **OBLIGATORIO**. Id de una dirección de la libreta del PROPIO vendedor
   * (`GET /users/me/addresses`): es la dirección de ORIGEN que el backend copia a
   * `SellRequest.pickupAddressSnapshot` y que va IMPRESA en la guía que ponemos nosotros (D16).
   * NO hay fallback a la dirección `isDefault` — la libreta tiene N filas y elegir por el vendedor
   * es elegir de dónde salen sus cartas. La UI PRESELECCIONA la predeterminada, pero el id viaja
   * SIEMPRE explícito en el body. Ausente ⇒ `422 PICKUP_ADDRESS_REQUIRED`; inexistente o de otro
   * usuario ⇒ `422 PICKUP_ADDRESS_NOT_FOUND` (misma respuesta a propósito, anti-IDOR).
   */
  addressId: string;
  /**
   * CLABE destino en claro (18 dígitos). v1.15: OPCIONAL. Si se OMITE, el backend hace fallback
   * server-side a la CLABE en archivo del PROPIO usuario (`clabeOnFile=true`; mismo fallback que
   * `reveal-clabe`). Sin `clabe` y sin CLABE en archivo → `422 CLABE_REQUIRED`. Con `clabe` presente
   * se valida formato (`422 CLABE_INVALID`) y nombre propio (`422 CLABE_NOT_OWN_NAME`).
   */
  clabe?: string;
  /** keys de presign del INE (contrato §6 POST /buylist/requests: ineUploadKeys?). v1.15: se OMITE
   *  si el INE ya está en archivo (`ineOnFile=true`); el backend usa el de archivo para el umbral AML. */
  ineUploadKeys?: IneUploadKeys;
}

/**
 * MOCK §FOTO-STOCK §7: `localStorage['tcg.mock.buylistCap']` = cupo por carta (entero ≥ 0) para TODAS las cartas del mock.
 * `0` ⇒ el cotizador marca `atCap` y el envío da 409; `N` ⇒ el envío acepta hasta N copias por carta. `'503'` ⇒ conteo caído.
 */
function mockBuylistCardCap(): number | 'down' | null {
  if (typeof window === 'undefined') return null;
  const v = window.localStorage.getItem('tcg.mock.buylistCap');
  if (v === null) return null;
  if (v === 'down') return 'down';
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * Crea la solicitud de venta (contrato POST /buylist/requests). Valida topes/KYC
 * en el backend; puede fallar con 422 INE_REQUIRED / CLABE_NOT_OWN_NAME /
 * BUYLIST_LIMIT_EXCEEDED. Las `ineUploadKeys` provienen del presign `kyc_ine`.
 */
export async function createSellRequest(input: CreateSellRequestInput): Promise<SellRequestDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    // v1.15: `clabe` es opcional. Cuando se omite (atajo "usar mi CLABE en archivo"), el body no la
    // lleva y el backend hace el fallback server-side a la CLABE del propio usuario (§6). Sin flags
    // de cliente: el contrato ya soporta el shape directo.
    // §MKT.H.2: `measurement` opcional; con el modo `off` (o sin elección) no viaja.
    return apiRequest<SellRequestDTO>('/buylist/requests', { method: 'POST', body: { ...input, ...measurementBodyField(), ...visitOriginBodyField() } });
  }
  mockRequirePhone();
  // MOCK v1.53 (§4.40) — el pipeline de compra es raw-only y aquí, a diferencia del batch, es
  // TODO-O-NADA: `createRequest` congela dinero en una transacción, así que un solo item no-raw
  // aborta la solicitud entera con `422 BUYLIST_RAW_ONLY` + `details: { index, productType }`
  // (contrato §6). Ninguna línea se crea. Va PRIMERO porque es la puerta de dinero: el contrato la
  // lista antes que las demás 422 y ni siquiera hay que mirar la dirección de una compra que no
  // hacemos. (El orden real lo decide el servidor; el mock solo no puede contradecir el contrato.)
  const badIndex = input.items.findIndex((it) => (it.productType as string) !== 'raw');
  if (badIndex >= 0) {
    throw new ApiClientError(422, {
      code: 'BUYLIST_RAW_ONLY',
      message: 'The buylist only accepts raw cards',
      details: { index: badIndex, productType: input.items[badIndex].productType },
    });
  }
  // MOCK · v1.51.3 (D36/D37): la dirección de ORIGEN es OBLIGATORIA y se resuelve contra la libreta
  // del PROPIO usuario. Sin `addressId` no se crea nada (hermano exacto de CLABE_REQUIRED); un id
  // inexistente o ajeno devuelve PICKUP_ADDRESS_NOT_FOUND — LA MISMA respuesta para los dos casos,
  // a propósito (anti-IDOR: no se confirma la existencia de una fila ajena).
  if (!input.addressId) {
    throw new ApiClientError(422, {
      code: 'PICKUP_ADDRESS_REQUIRED',
      message: 'A pickup address is required',
      details: { field: 'addressId' },
    });
  }
  if (!fx.mockAddresses.some((a) => a.id === input.addressId)) {
    throw new ApiClientError(422, {
      code: 'PICKUP_ADDRESS_NOT_FOUND',
      message: 'Pickup address not found',
      details: { field: 'addressId' },
    });
  }
  // MOCK §FOTO-STOCK §8 (FS-27): `localStorage['tcg.mock.buylistOpenLimit']` = N ⇒ ya hay N solicitudes abiertas (= máximo): 409 antes que el tope por carta.
  const openMax = typeof window === 'undefined' ? null : Number(window.localStorage.getItem('tcg.mock.buylistOpenLimit') ?? NaN);
  if (openMax !== null && Number.isInteger(openMax) && openMax >= 1) {
    throw new ApiClientError(409, { code: 'BUYLIST_OPEN_LIMIT', message: 'too many open sell requests', details: { open: openMax, max: openMax } });
  }
  // MOCK §FOTO-STOCK §7: tope por carta, todo-o-nada (409 con `cards[]`) o conteo caído (503, recuperable).
  const cardCap = mockBuylistCardCap();
  if (cardCap === 'down') {
    throw new ApiClientError(503, { code: 'BUYLIST_CAP_UNAVAILABLE', message: 'card cap is temporarily unavailable; retry' });
  }
  if (cardCap !== null) {
    const copies = new Map<string, number>();
    for (const it of input.items) copies.set(it.cardId, (copies.get(it.cardId) ?? 0) + 1);
    const over = [...copies].filter(([, n]) => n > cardCap).map(([cardId]) => ({ cardId, maxAcceptable: cardCap }));
    if (over.length > 0) {
      throw new ApiClientError(409, { code: 'BUYLIST_CARD_CAP', message: 'this card would exceed what we accept for now', details: { ...over[0], cards: over } });
    }
  }
  // MOCK: replica el shape de la respuesta del contrato (SellRequestDTO). El monto se resuelve por
  // la REGLA de la rareza (v1.3.1), igual que el cotizador; v1.30 (§4.29): con `productId` la línea
  // se cotiza contra el PRODUCTO SEPARADO (su acabado/referencia/precio) y se snapshotea el productId.
  const items: SellRequestDTO['items'] = input.items.map((it, i) => {
    const card = fx.mockCards.find((c) => c.id === it.cardId) ?? fx.mockCards[0];
    const res = mockResolveQuoteItem(it);
    const payload = res.ok ? res.payload : null;
    const finish: Finish = payload?.finish ?? it.finish ?? 'normal';
    const quoted = payload?.quote.quotedPriceCents ?? undefined;
    return {
      id: `sri-new-${i}`,
      card,
      productType: it.productType,
      rawCondition: it.rawCondition,
      finish,
      // v1.30 (§4.29): snapshot del productId cuando la línea es un producto separado.
      ...(it.productId != null ? { productId: it.productId } : {}),
      ...(payload?.language ? { language: payload.language, breakdown: payload.breakdown ?? null } : {}),
      rarity: card.rarity,
      // v2.0 (§N.8): instrumentación de la decisión de precio en lugar de `appliedRule`.
      priceBasis: payload?.priceBasis ?? 'pending',
      quotedPriceCents: quoted,
      itemStatus: quoted == null ? 'precio_pendiente' : 'cotizada',
    };
  });
  const quotedTotalCents = items.reduce((s, it) => s + (it.quotedPriceCents ?? 0), 0);
  // MOCK · v1.51 (D18, criterio 132(b)): la PUERTA del mínimo vive en el servidor y se juzga sobre
  // el TOTAL cotizado BRUTO, con borde INCLUSIVO (exactamente el mínimo SÍ se crea). Una línea en
  // `precio_pendiente` aporta 0 (no tiene `quotedPriceCents`). El `shortfallCents` lo calcula el
  // SERVIDOR: es el número AUTORITATIVO con el que la pantalla se repinta.
  const minimumCents = fx.mockBuylistQuotePolicy.minimumRequestCents;
  if (quotedTotalCents < minimumCents) {
    throw new ApiClientError(422, {
      code: 'BUYLIST_MINIMUM_NOT_MET',
      message: 'The request total is below the buylist minimum',
      details: {
        minimumCents,
        totalCents: quotedTotalCents,
        shortfallCents: minimumCents - quotedTotalCents,
      },
    });
  }
  return delay(
    fx.mockSellRequestDTO({
      sellRequestId: `sr-${Math.floor(Math.random() * 9000 + 1000)}`,
      status: 'cotizada',
      quotedTotalCents,
      ineRequired: !!input.ineUploadKeys,
      items,
      createdAt: new Date().toISOString(),
    }),
  );
}

/**
 * Responde a un AJUSTE de venta propuesto por el admin (contrato §6 · POST
 * /buylist/requests/:id/respond, `customer`). Body `{ decision }`. `accept` mueve los ítems
 * `ajustada → aprobada` (request → `aprobada`) y limpia el plazo de 7 días; `decline` → `rechazada`.
 * Plazo: 7 días sin respuesta → `rechazada` (job del backend). El front invalida `['sell-requests']`.
 * El backend devuelve la fila `SellRequest` actualizada (sin items); el front solo la usa para saber
 * que tuvo éxito y re-consulta la lista.
 */
export async function respondSellRequest(
  id: string,
  decision: 'accept' | 'decline',
): Promise<{ id: string; status: SellRequestStatus }> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<{ id: string; status: SellRequestStatus }>(
      `/buylist/requests/${id}/respond`,
      { method: 'POST', body: { decision } },
    );
  }
  // MOCK: espeja el efecto del backend sobre la solicitud en memoria (para que el refetch la refleje).
  const req = fx.mockSellRequests.find((r) => r.sellRequestId === id);
  if (!req) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Sell request not found' });
  if (decision === 'decline') {
    req.status = 'rechazada';
    req.items = req.items.map((it) =>
      it.itemStatus === 'ajustada' ? { ...it, itemStatus: 'rechazada' } : it,
    );
  } else {
    req.items = req.items.map((it) =>
      it.itemStatus === 'ajustada' ? { ...it, itemStatus: 'aprobada' } : it,
    );
    req.status = 'aprobada';
  }
  return delay({ id: req.sellRequestId, status: req.status });
}

// ---------- Soporte: «Escríbenos» (contrato v1.82 §PNL.1) ----------
/**
 * El buzón de soporte (contrato v1.82 §PNL.1 · `GET /support/contact`, público,
 * `Cache-Control: max-age=300`) → `200 { contact }`. Es la ÚNICA fuente del correo en pantalla;
 * `SUPPORT_CONTACT_FALLBACK` solo se usa si esta llamada falla (lo decide `useSupportContact`).
 *
 * ⛔ `createDispute` ya no existe (PNL-1: `POST /disputes` ⇒ `410 DISPUTES_DISCONTINUED`).
 */
export async function getSupportContact(): Promise<SupportContactResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SupportContactResponse>('/support/contact');
  }
  return delay({ contact: fx.DISPUTE_EVIDENCE_CONTACT });
}

// ---------- Disputas del cliente (contrato §7 — en transición, PNL-1: solo lectura) ----------
/** Lista de disputas propias del cliente (contrato §7 · GET /disputes → { data }). */
export async function getDisputes(): Promise<ClientDisputeDTO[]> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<{ data: ClientDisputeDTO[] }>('/disputes');
    return res.data;
  }
  return delay([...fx.mockClientDisputes]);
}

/** Detalle de una disputa propia (contrato §7 · GET /disputes/:id). */
export async function getDispute(id: string): Promise<ClientDisputeDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<ClientDisputeDTO>(`/disputes/${id}`);
  const found = fx.mockClientDisputes.find((d) => d.id === id);
  if (!found) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Dispute not found' });
  return delay(found);
}

// ---------- Perfil de la cuenta (contrato §1) ----------
export interface UpdateMeInput {
  /** §NOMBRE-APELLIDO: SIEMPRE juntos (uno solo ⇒ `400 pair_required`); `name` suelto ya no existe (`use_first_last`). */
  firstName?: string;
  lastName?: string;
  /** 10 dígitos MX (contrato §1 · `PATCH /users/me`). */
  phone?: string;
  locale?: Locale;
}

/**
 * Edita el perfil propio (contrato §1 · `PATCH /users/me` → `200 user`).
 *
 * **Por qué existe (D11, criterio 128(c)):** `POST /buylist/requests` rechaza con
 * `422 PHONE_REQUIRED` cuando la cuenta no tiene celular —el caso REAL de las cuentas creadas con
 * Google y las viejas, donde `User.phone` es `null`— y el contrato asigna el remedio al front:
 * *«el front debe pedir el dato en ese momento (`PATCH /users/me`) y reintentar»* (§6). Hasta aquí
 * ese remedio no existía en ninguna pantalla: el vendedor leía el inglés crudo del servidor y no
 * tenía dónde capturar el dato. La sesión local se sincroniza con `patchStoredUser` para que la
 * app no siga creyendo que la cuenta no tiene teléfono.
 */
export async function updateMe(input: UpdateMeInput): Promise<UserDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const user = await apiRequest<UserDTO>('/users/me', { method: 'PATCH', body: input });
    // v1.67: la respuesta tiene LA MISMA forma que `GET /users/me` (contrato): se sincroniza
    // entera para que `nameSource` (que el servidor pone en `'user'` al guardar `name`) y los
    // demás campos nuevos no se queden rancios en la sesión local.
    setStoredUser(user);
    return user;
  }
  // MOCK: espeja el 200 del contrato sobre la sesión local (no hay backend que consultar).
  const current = getStoredUser();
  if (!current) throw new ApiClientError(401, { code: 'UNAUTHENTICATED', message: 'No session' });
  // MOCK §NOMBRE-APELLIDO (NA-7): la pareja viaja junta y pasa §2 (con la regla 5 contra el correo de la cuenta).
  let named: Pick<UserDTO, 'name' | 'firstName' | 'lastName' | 'nameSource' | 'nameRequired' | 'nameSuggestion'> | null = null;
  if (input.firstName !== undefined || input.lastName !== undefined) {
    if (input.firstName === undefined || input.lastName === undefined) {
      throw new ApiClientError(400, {
        code: 'VALIDATION_ERROR',
        message: 'firstName and lastName go together',
        details: { field: input.firstName === undefined ? 'firstName' : 'lastName', reason: 'pair_required' },
      });
    }
    const res = validateFirstLast(
      { firstName: input.firstName, lastName: input.lastName },
      { email: current.email, username: current.username },
    );
    if (!res.value) {
      const field = res.errors.firstName ? 'firstName' : 'lastName';
      throw new ApiClientError(400, {
        code: 'VALIDATION_ERROR',
        message: `${field} is not a valid name`,
        details: { field, reason: res.errors[field] },
      });
    }
    named = {
      name: `${res.value.firstName} ${res.value.lastName}`,
      firstName: res.value.firstName,
      lastName: res.value.lastName,
      nameSource: 'user',
      nameRequired: false,
      nameSuggestion: null,
    };
  }
  const user: UserDTO = {
    ...withMeDefaults(current),
    ...(named ?? {}),
    ...(input.phone != null ? { phone: input.phone } : {}),
    ...(input.locale != null ? { locale: input.locale } : {}),
  };
  // MOCK §CELULAR: el servidor nunca anula ni acepta un celular inválido (`422 PHONE_INVALID`).
  if (input.phone !== undefined && !isValidMxPhone(input.phone)) {
    throw new ApiClientError(422, {
      code: 'PHONE_INVALID',
      message: 'phone must be a valid 10-digit MX number',
      details: { field: 'phone' },
    });
  }
  if (input.phone !== undefined) user.phoneRequired = false;
  setStoredUser(user);
  return delay(user, 200);
}

/**
 * MOCK: completa los campos v1.67 que una sesión inyectada (E2E `loginAs`) o guardada antes de
 * v1.67 puede no traer. El backend real los trae SIEMPRE en `GET /users/me`.
 */
function withMeDefaults(u: UserDTO): UserDTO {
  return {
    ...u,
    // MOCK §19.30.3: `isOwner` — el súper-admin del selector «Ver como» es el dueño (salvo `tcg.owner=false`).
    isOwner: u.isOwner ?? spendMock.mockIsOwner(),
    hasPassword: u.hasPassword ?? u.authProvider !== 'google',
    mustChangePassword: u.mustChangePassword ?? false,
    nameSource: u.nameSource ?? (u.authProvider === 'google' ? 'google' : 'user'),
    // Una sesión inyectada (E2E `loginAs`) se asume completa; Google/mocks de prueba traen la bandera explícita.
    phoneRequired: u.phoneRequired ?? false,
    nameRequired: u.nameRequired ?? false,
  };
}

/**
 * Perfil propio (contrato §1 · `GET /users/me`, v1.67: +`mustChangePassword`, +`hasPassword`,
 * +`nameSource`). **Exento** del `403 PASSWORD_CHANGE_REQUIRED`: es la única lectura que la
 * página de contraseña necesita. Sincroniza la sesión local (`tcg.user`) con la respuesta —
 * es la forma de refrescar la bandera en el cliente sin re-login.
 */
export async function getMe(): Promise<UserDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const user = await apiRequest<UserDTO>('/users/me');
    setStoredUser(user);
    return user;
  }
  const current = getStoredUser();
  if (!current) throw new ApiClientError(401, { code: 'UNAUTHENTICATED', message: 'No session' });
  return delay(withMeDefaults(current), 150);
}

/**
 * ⭐ v1.80.9 (§M6-U.5) — `POST /users/me/lock-notice/dismiss`: el titular cierra el aviso de candado
 * del panel. `204`, idempotente. ⛔ No está en la allowlist de `PASSWORD_CHANGE_REQUIRED`: con
 * temporal pendiente el aviso ni se pinta (DESIGN_SYSTEM §42.6).
 */
export async function dismissLockNotice(): Promise<void> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    await apiRequest<void>('/users/me/lock-notice/dismiss', { method: 'POST' });
    return;
  }
  // MOCK: el servidor falso acusa el cierre sin estado propio (la sesión mock no trae `lockNotice`).
  return delay(undefined, 150);
}

// ---------- Perfil de facturación CFDI (contrato §1) ----------
/**
 * `GET /users/me/billing-profile` (contrato v1.67.1 «Perfil de facturación», `BillingProfileDTO` de
 * seis campos con `rfcMasked`). **Sin perfil ⇒ `404 NOT_FOUND` ⇒ `null`**: es el vacío de §33.6d
 * («Sin datos de facturación» + «Agregar datos de facturación»), no un error de la sección.
 *
 * Tolerancia de transición (QA, 2026-09-11 · D-CTA-7): el backend anterior a v1.67.1 respondía
 * `200` con cuerpo vacío/`null`, que `api-client` convierte en `{}` — y `{}` es truthy: la sección
 * pintaba seis «—» y «Editar». Un `200` cuyo cuerpo NO es un perfil (sin `rfcMasked` string) se trata
 * como «sin perfil». ⛔ No es una lectura alternativa del contrato: el contrato dice 404; esto solo
 * evita afirmar un perfil que no existe si algún despliegue viejo aún contesta 200.
 */
export async function getBillingProfile(): Promise<BillingProfileDTO | null> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    try {
      const body = await apiRequest<BillingProfileDTO | null>('/users/me/billing-profile');
      return isBillingProfile(body) ? body : null;
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 404) return null;
      throw e;
    }
  }
  return delay(mockBillingProfile ? { ...mockBillingProfile } : null, 150);
}

/** Forma mínima que distingue un perfil real (v1.67.1) de un cuerpo vacío. */
function isBillingProfile(body: unknown): body is BillingProfileDTO {
  return !!body && typeof body === 'object' && typeof (body as { rfcMasked?: unknown }).rfcMasked === 'string';
}

/** `PUT /users/me/billing-profile` — el RFC va en claro y el backend lo cifra en reposo. */
export async function putBillingProfile(input: BillingProfileInput): Promise<BillingProfileDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<BillingProfileDTO>('/users/me/billing-profile', { method: 'PUT', body: input });
  }
  // MOCK: enmascara como el backend (los 3 primeros caracteres + asteriscos).
  const rfc = input.rfc.trim().toUpperCase();
  mockBillingProfile = {
    rfcMasked: `${rfc.slice(0, 3)}${'*'.repeat(Math.max(0, rfc.length - 3))}`,
    razonSocial: input.razonSocial,
    regimenFiscal: input.regimenFiscal,
    usoCfdi: input.usoCfdi,
    postalCode: input.postalCode,
    email: input.email,
  };
  return delay({ ...mockBillingProfile }, 200);
}
// MOCK: perfil de facturación en memoria (arranca vacío: el flujo de demo lo crea).
let mockBillingProfile: BillingProfileDTO | null = null;

// ---------- KYC (contrato §1) ----------
export interface GetKycParams {
  /**
   * ⭐ v1.69 (§M6-K.5): total COTIZADO del carrito. Si va, la respuesta trae
   * `ineRequiredForTotal` — **el veredicto del servidor**, que sustituye a la comparación contra
   * el umbral que hacía el cliente. ⛔ El umbral no viaja ni se puede reconstruir.
   */
  quotedTotalCents?: number;
}

export async function getKyc(params: GetKycParams = {}): Promise<KycInfoDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<KycInfoDTO>('/users/me/kyc', {
      query: { quotedTotalCents: params.quotedTotalCents },
    });
  }
  return delay(mockMesaAlza.mockKycWithoutFile(fx.mockKycFor(params.quotedTotalCents)));
}

export interface UpdateKycInput {
  clabe?: string;
  ineFrontUploadKey?: string;
  ineBackUploadKey?: string;
}

/** Registra CLABE / keys del INE en el KYC del usuario (contrato PUT /users/me/kyc). */
export async function updateKyc(input: UpdateKycInput): Promise<KycInfoDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<KycInfoDTO>('/users/me/kyc', { method: 'PUT', body: input });
  }
  // MOCK como SERVIDOR FALSO (contrato §1, v1.69): `kycStatus` pasa a `pending` **si y solo si**
  // la llamada trae al menos una key de INE; una llamada solo-CLABE no toca ni el estado ni el
  // motivo. Al (re)subir INE se limpia `rejectionReason`.
  return delay(fx.mockApplyClientKycUpdate(input));
}

// ---------- §R.2 · LA CAMPANA: pendientes VIVOS del usuario, DERIVADOS ----------
/**
 * `GET /api/v1/me/pendings` (contrato §R.2.1). `customer+`; ⛔ **sin sesión ⇒ `401`**, y ⛔ no
 * existe variante tokenizada para el invitado (§R.2.2, criterio **203**): el único pendiente del
 * corte es la identidad, y la identidad **exige cuenta**, así que para el invitado el pendiente
 * **no existe** — no es que se le esconda.
 *
 * ⛔ **NO declara ningún parámetro de query, y es deliberado.** Añadirle uno es cambio de contrato
 * y pasa por el arquitecto (regla 9).
 *
 * ⛔ **No pagina y no trae `total`**: el dominio es una **lista blanca cerrada** que no puede
 * crecer sin que el arquitecto escriba una fila.
 *
 * ⭐ **`{ pendings: [] }` es la respuesta normal**, ⛔ no un `204` ni un `404`. El front **no pinta
 * campana** con la lista vacía (criterio **202(c)**).
 *
 * ⛔ **Este `GET` no escribe nada**: no marca leído, no sella, no audita. *Un `GET` que muta es la
 * vía por la que un prefetch del navegador despacha un aviso que el cliente nunca vio.*
 */
export async function getMePendings(): Promise<MePendingsResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<MePendingsResponse>('/me/pendings');
  return delay(fx.mockMePendings());
}

// ---------- Uploads (contrato §8 — SOLO INE de KYC / kyc_ine) ----------
/** Límite de tamaño (bytes) del presign de `kyc_ine` en la rama mock (≈10 MB). */
const MOCK_PRESIGN_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Pide un presign para subir la imagen del INE (contrato POST /uploads/presign).
 * El contrato SOLO admite `purpose="kyc_ine"`; cualquier otro devuelve 422.
 * `contentType` debe ser el MIME real de la imagen (el backend endurece a `image/*`).
 * `contentLength` (bytes del archivo) es opcional en el contrato: cuando llega, el
 * backend lo fija en la firma (`ContentLength`) para que R2/S3 rechace cuerpos de
 * otro tamaño (residuo de endurecimiento S-B3, end-to-end).
 */
export async function presignUpload(input: {
  purpose: UploadPurpose;
  contentType: string;
  contentLength?: number;
}): Promise<UploadPresignResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<UploadPresignResponse>('/uploads/presign', { method: 'POST', body: input });
  }
  // MOCK: uploadUrl `mock://` para que uploadToPresignedUrl haga corto-circuito sin red.
  const rand = Math.random().toString(36).slice(2, 10);
  return delay({
    uploadKey: `kyc_ine/${rand}.img`,
    uploadUrl: `mock://storage/kyc_ine/${rand}`,
    method: 'PUT',
    headers: {},
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    maxBytes: MOCK_PRESIGN_MAX_BYTES,
  });
}

/**
 * Sube el archivo directo al object storage privado con el presign (PUT). Envía el
 * `Content-Type` de imagen correcto y NO adjunta el token de sesión (URL firmada).
 * Mapea 413 a un error de tamaño para reflejar el límite del backend.
 */
export async function uploadToPresignedUrl(
  presign: UploadPresignResponse,
  file: File,
): Promise<void> {
  if ((MOCKS_BUILD && config.useMocks) && presign.uploadUrl.startsWith('mock://')) {
    await delay(undefined, 200);
    return;
  }
  const res = await fetch(presign.uploadUrl, {
    method: presign.method,
    headers: { 'Content-Type': file.type, ...presign.headers },
    body: file,
  });
  if (!res.ok) {
    const code = res.status === 413 ? 'FILE_TOO_LARGE' : 'UPLOAD_FAILED';
    throw new ApiClientError(res.status, { code, message: 'Upload to storage failed' });
  }
}

// ---------- Auth (contrato §1) ----------
function persistSession(res: AuthResponse): AuthResponse {
  setToken(res.accessToken);
  // WS-B: persistimos también el refresh token (contrato §1 lo devuelve en cada
  // login/register/google/refresh). Sin esto, al vencer el access token (15m) toda
  // request daba 401 y la sesión se caía a media corrida; el interceptor de api-client
  // lo canjea por un TokenPair nuevo (POST /auth/refresh) y reintenta.
  setRefreshToken(res.refreshToken);
  // v1.80 (C7): `login` y `google` traen el `deviceToken` («dispositivo conocido»); `register` no.
  // Vive aparte de la sesión: ni `logout` ni `clearClientSession` lo borran.
  storeDeviceToken(res.deviceToken);
  // Además del token, guardamos el usuario para que el header (y demás UI) pueda
  // reflejar la sesión de forma reactiva sin re-consultar al backend.
  setStoredUser(res.user);
  return res;
}

/**
 * Cierra la sesión (contrato POST /auth/logout → 204): invalida el refresh token
 * server-side y limpia la sesión local (token + user). Aunque el backend falle,
 * el cliente queda deslogueado. En modo mock solo limpia el estado local.
 */
export async function logout(): Promise<void> {
  // QA2-1: la señal va ANTES de la red y del vaciado, para que el guard que vea la sesión vacía no
  // imponga `/login?next=<ruta recién cerrada>` por encima del destino del llamador.
  markIntentionalLogout();
  try {
    if (!(MOCKS_BUILD && config.useMocks)) await apiRequest<void>('/auth/logout', { method: 'POST' });
  } finally {
    // WS-B: una sola fuente de limpieza de sesión (access token + refresh token + user). Delega en
    // clearClientSession (api-client) para no duplicar los tres removeItem: así no queda huérfana la
    // credencial de larga vida (refresh, 30d) en localStorage y ambos caminos limpian idéntico.
    clearClientSession();
  }
}

// MOCK: usuario de ejemplo cuando no hay backend (respeta el shape de AuthResponse).
function mockAuthResponse(over: Partial<AuthResponse['user']> = {}): AuthResponse {
  return {
    user: {
      id: 'u-mock',
      email: 'cliente@example.com',
      name: 'Cliente Demo',
      role: 'customer',
      locale: 'es',
      status: 'active',
      authProvider: 'local',
      emailVerified: true,
      // MOCK §CELULAR: por defecto con celular válido; Google nace sin él (`phone:null` ⇒ `phoneRequired:true`).
      phone: '5512345678',
      phoneRequired: false,
      firstName: 'Cliente',
      lastName: 'Demo',
      nameRequired: false,
      nameSuggestion: null,
      ...over,
    },
    accessToken: 'mock.session.token',
    refreshToken: 'mock.refresh.token',
    // MOCK: el backend real firma un JWT de 90 días (contrato §1 v1.80); aquí basta un marcador.
    deviceToken: 'mock.device.token',
  };
}

/**
 * MOCK v1.67: cuentas de demo con CONTRASEÑA TEMPORAL (`mustChangePassword: true`), para poder
 * recorrer el bloqueo de §33.8 sin backend. El correo decide el rol; cualquier contraseña vale.
 *   `temporal@example.com`          → customer con temporal
 *   `operador.temporal@example.com` → vault_operator con temporal
 */
export const MOCK_TEMP_PASSWORD_EMAILS: Record<string, Role> = {
  'temporal@example.com': 'customer',
  'operador.temporal@example.com': 'vault_operator',
};

/**
 * ⭐ MOCK v1.80.9 (§M6-U.2): cuentas del EQUIPO SIN CORREO, para recorrer en mock el ciclo de
 * STF-17-E2E (entrar con usuario → «Mi cuenta» → «Cambiar contraseña»). Lo tecleado SIN `@` que
 * esté aquí entra como esa cuenta: `email: null`, `username`, y —como todo alta de staff (P-STF-6)—
 * con la temporal pendiente. Cualquier contraseña vale (el mock no guarda contraseñas). Nombres
 * tomados de los ejemplos del contrato (`ana`, `jefa`, §M6-U.9).
 */
export const MOCK_STAFF_USERNAMES: Record<string, Role> = {
  ana: 'vault_operator',
  jefa: 'super_admin',
};

export async function login(input: { email: string; password: string }): Promise<AuthResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    // v1.80 (C7): cada login manda el último `deviceToken` de este navegador, si hay. Uno ajeno,
    // caducado o mal firmado el backend lo ignora sin error; sin él se usa el contador de la cuenta.
    const deviceToken = getDeviceToken();
    const body: LoginRequest = deviceToken ? { ...input, deviceToken } : { ...input };
    return persistSession(await apiRequest<AuthResponse>('/auth/login', { method: 'POST', body }));
  }
  const typed = input.email.trim().toLowerCase();
  const staffRole = typed.includes('@') ? undefined : MOCK_STAFF_USERNAMES[typed];
  if (staffRole) {
    return delay(
      persistSession(
        mockAuthResponse({
          id: `u-mock-${typed}`,
          email: null,
          username: typed,
          role: staffRole,
          name: staffRole === 'super_admin' ? 'Jefa Sin Correo' : 'Ana Operadora',
          emailVerified: false,
          mustChangePassword: true,
          hasPassword: true,
          nameSource: 'user',
        }),
      ),
      400,
    );
  }
  const tempRole = MOCK_TEMP_PASSWORD_EMAILS[input.email.toLowerCase()];
  if (tempRole) {
    return delay(
      persistSession(
        mockAuthResponse({
          email: input.email,
          role: tempRole,
          name: tempRole === 'customer' ? 'Cliente Temporal' : 'Operador Temporal',
          mustChangePassword: true,
          hasPassword: true,
          nameSource: 'user',
        }),
      ),
      400,
    );
  }
  return delay(persistSession(mockAuthResponse({ email: input.email })), 400);
}

export async function register(input: {
  email: string;
  password: string;
  /** §NOMBRE-APELLIDO NA-3: casillas separadas; el servidor deriva `name`. */
  firstName: string;
  lastName: string;
  phone?: string;
  locale?: Locale;
}): Promise<AuthResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return persistSession(await apiRequest<AuthResponse>('/auth/register', { method: 'POST', body: input }));
  }
  return delay(
    persistSession(
      mockAuthResponse({
        email: input.email,
        name: `${input.firstName.trim()} ${input.lastName.trim()}`,
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
      }),
    ),
    400,
  );
}

/**
 * Login/registro con Google (contrato POST /auth/google, v1.1). El front obtiene
 * el `idToken` de Google Identity Services y lo canjea por los JWT propios;
 * la sesión resultante es idéntica a la de email/contraseña.
 */
export async function loginWithGoogle(idToken: string): Promise<GoogleAuthResult> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<GoogleAuthResult>('/auth/google', { method: 'POST', body: { idToken } });
    // §CELULAR-ALTA §6.2: correo sin cuenta ⇒ `{ pendingSignup }` sin sesión: NO se persiste nada.
    return isGooglePending(res) ? res : persistSession(res);
  }
  // MOCK §CELULAR-ALTA: `tcg.mock.googleExisting=1` simula una cuenta Google existente (entra directo); si no, correo nuevo
  // ⇒ paso «Completa tu cuenta». El doble no verifica firma; sólo demo.
  if (!(typeof window !== 'undefined' && window.localStorage.getItem('tcg.mock.googleExisting') === '1')) {
    return delay<GoogleAuthResult>(
      {
        pendingSignup: {
          signupToken: 'mock-signup-token',
          email: 'google.user@gmail.com',
          name: 'Google User',
          // NA-8: Google trae `given_name`/`family_name` solo si pasan §2; la bandera de mock `tcg.mock.googleNoNames=1` los quita.
          ...(typeof window !== 'undefined' && window.localStorage.getItem('tcg.mock.googleNoNames') === '1'
            ? {}
            : { firstName: 'Gloria', lastName: 'Méndez' }),
        },
      },
      500,
    );
  }
  return delay(
    persistSession(
      mockAuthResponse({
        email: 'google.user@gmail.com',
        name: 'Google User',
        authProvider: 'google',
        emailVerified: true,
        avatarUrl: undefined,
        phone: undefined,
        phoneRequired: true,
        // NA-4/5: cuenta existente con nombre incompleto ⇒ la puerta pide ambas casillas con la sugerencia del `name`.
        firstName: null,
        lastName: null,
        nameRequired: true,
        nameSuggestion: { firstName: 'Gloria', lastName: 'Méndez' },
      }),
    ),
    500,
  );
}

function isGooglePending(r: GoogleAuthResult): r is GooglePendingSignup {
  return typeof r === 'object' && r !== null && 'pendingSignup' in r;
}

/**
 * §CELULAR-ALTA (contrato §6.2, `POST /auth/google/complete`, público): crea la cuenta Google con el celular y da sesión.
 * `401 SIGNUP_EXPIRED` (token de 15 min vencido o inválido) ⇒ el llamador reinicia Google; `422 PHONE_INVALID`.
 * Idempotente en el servidor (si la cuenta ya existe responde como login). ⛔ El celular no sale a medición.
 */
export async function completeGoogleSignup(input: GoogleCompleteRequest): Promise<AuthResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return persistSession(await apiRequest<AuthResponse>('/auth/google/complete', { method: 'POST', body: input }));
  }
  if (input.signupToken !== 'mock-signup-token') {
    throw new ApiClientError(401, { code: 'SIGNUP_EXPIRED', message: 'Signup token expired' });
  }
  if (!isValidMxPhone(input.phone)) {
    throw new ApiClientError(422, { code: 'PHONE_INVALID', message: 'Invalid phone', details: { field: 'phone' } });
  }
  const gname = validateFirstLast({ firstName: input.firstName ?? 'Gloria', lastName: input.lastName ?? 'Méndez' }, { email: 'google.user@gmail.com' });
  if (!gname.value) {
    const field = gname.errors.firstName ? 'firstName' : 'lastName';
    throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'Invalid name', details: { field, reason: gname.errors[field] } });
  }
  return delay(
    persistSession(
      mockAuthResponse({
        email: 'google.user@gmail.com',
        name: `${gname.value.firstName} ${gname.value.lastName}`,
        firstName: gname.value.firstName,
        lastName: gname.value.lastName,
        authProvider: 'google',
        emailVerified: true,
        phone: normalizeMxPhone(input.phone) ?? input.phone,
        phoneRequired: false,
      }),
    ),
    400,
  );
}

// ---------- Verificación de correo + recuperación self-service (contrato §1, v1.5) ----------
/**
 * Canjea el enlace de verificación (contrato §1 `POST /auth/verify-email`, `public`, v1.117.2 · D-CTA-12). El cuerpo
 * lleva EXACTAMENTE una de las dos pruebas de la credencial: `{ token, password }` (la actual) o
 * `{ token, newPassword }` (fija una nueva y revoca sesiones). ⛔ Nunca `{ token }` solo y nunca al cargar la página
 * (PT-CTA-8, CTA-F9): la llama el envío del formulario de `/verify-email`.
 * - `password` ⇒ `200 { verified: true }`; si hay sesión local se re-lee `GET /users/me` (TL-CTA-17: el token puede
 *   ser de otra cuenta, así que no se parchea `emailVerified`). `tokenVersion` no cambia: la sesión sigue viva.
 * - `newPassword` ⇒ `200 { verified: true, deviceToken }` SIN sesión: se guarda el `deviceToken` (como `reset-password`)
 *   y NO se toca la sesión local (el servidor acaba de revocar las de esa cuenta).
 */
export async function verifyEmail(input: VerifyEmailRequest): Promise<VerifyEmailResponse> {
  // El cuerpo se arma campo a campo: exactamente uno de los dos, aunque el llamador mande de más.
  const body: { token: string; password: string } | { token: string; newPassword: string } =
    typeof input.newPassword === 'string'
      ? { token: input.token, newPassword: input.newPassword }
      : { token: input.token, password: input.password ?? '' };
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<VerifyEmailResponse>('/auth/verify-email', { method: 'POST', body });
    if ('newPassword' in body) {
      if (res.deviceToken) storeDeviceToken(res.deviceToken);
    } else if (getStoredUser()) {
      // TL-CTA-17: el token puede ser de OTRA cuenta que la de la sesión local; no se parchea `emailVerified`,
      // se re-lee `GET /users/me` (que sincroniza `tcg.user`). Si la relectura falla, la verificación ya ocurrió
      // en el servidor: no se convierte en error y la sesión local se queda como estaba.
      await getMe().catch(() => undefined);
    }
    return res;
  }
  // MOCK (simulador de mocks; espeja el contrato): token vacío o con "invalid/expired/bad/used" ⇒ 422; contraseña
  // "wrong…" ⇒ 401 INVALID_CREDENTIALS; "locked…" ⇒ 429 TOO_MANY_PASSWORD_ATTEMPTS; el resto verifica.
  await delay(undefined, 300);
  if (!body.token || /invalid|expired|bad|used/i.test(body.token)) {
    throw new ApiClientError(422, { code: 'EMAIL_VERIFY_TOKEN_INVALID', message: 'Verification token invalid or expired' });
  }
  if ('password' in body) {
    if (/^wrong/i.test(body.password)) {
      throw new ApiClientError(401, { code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' });
    }
    if (/^locked/i.test(body.password)) {
      throw new ApiClientError(429, {
        code: 'TOO_MANY_PASSWORD_ATTEMPTS',
        message: 'Too many attempts',
        details: { retryAfterSeconds: 600 },
      });
    }
    patchStoredUser({ emailVerified: true });
    return { verified: true };
  }
  return { verified: true, deviceToken: 'mock.device.token' };
}

/**
 * Reenvía el correo de verificación al email de la SESIÓN (contrato
 * POST /auth/verify-email/resend, `customer+`, sin body → cero enumeración).
 * Si el usuario ya está verificado responde no-op { ok: true }. 429 si excede el
 * rate-limit (3/hora por usuario).
 */
export async function resendVerificationEmail(): Promise<ResendVerificationResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<ResendVerificationResponse>('/auth/verify-email/resend', {
      method: 'POST',
      body: {},
    });
  }
  return delay({ ok: true }, 400);
}

/**
 * Solicita el link de restablecimiento (contrato POST /auth/forgot-password, `public`).
 * SIEMPRE responde { ok: true } exista o no el email (anti-enumeración): el front muestra
 * el mismo mensaje genérico sin revelar existencia. 429 si excede el rate-limit.
 */
export async function forgotPassword(email: string): Promise<ForgotPasswordResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<ForgotPasswordResponse>('/auth/forgot-password', {
      method: 'POST',
      body: { email },
    });
  }
  return delay({ ok: true }, 400);
}

/**
 * Consume el token de reset y fija la nueva contraseña (contrato POST /auth/reset-password,
 * `public`). NO devuelve tokens: el backend revoca sesiones (incrementa tokenVersion) y el
 * usuario re-inicia sesión. Error → 422 RESET_TOKEN_INVALID (inválido/expirado/usado) o
 * 400 VALIDATION_ERROR (contraseña débil; MinLength 8, misma política que register).
 */
export async function resetPassword(input: {
  token: string;
  password: string;
}): Promise<ResetPasswordSelfResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<ResetPasswordSelfResponse>('/auth/reset-password', {
      method: 'POST',
      body: input,
    });
    // v1.80 (C7): quien completó el reset probó control del buzón; con este token su próximo login
    // no queda atrapado por un atacante que siga golpeando la cuenta.
    storeDeviceToken(res.deviceToken);
    return res;
  }
  // MOCK: token vacío o con "invalid"/"expired" → 422 del contrato; si no, éxito.
  await delay(undefined, 400);
  if (!input.token || /invalid|expired|bad/i.test(input.token)) {
    throw new ApiClientError(422, {
      code: 'RESET_TOKEN_INVALID',
      message: 'Reset token invalid or expired',
    });
  }
  return { ok: true, deviceToken: 'mock.device.token' };
}

/**
 * Cambia la propia contraseña probando la actual (contrato §1 · `POST /auth/change-password`,
 * v1.67; autenticado, cualquier rol; **exento** del `403 PASSWORD_CHANGE_REQUIRED`).
 *
 * Al `200` el servidor ya hizo `tokenVersion +1` y devuelve un par NUEVO: los dos tokens
 * almacenados se REEMPLAZAN (los viejos ya no valen en ningún sitio) y la sesión local pasa a
 * `mustChangePassword: false, hasPassword: true` — ANTES de que la pantalla ofrezca continuar,
 * porque los guards (§33.8 paso 3) leen esa bandera y devolverían al usuario aquí.
 *
 * Errores del contrato (todos `422`, ninguno cierra sesión — es `422` y no `401` a propósito):
 * `PASSWORD_NOT_SET` (solo-Google), `CURRENT_PASSWORD_INCORRECT` (`details.field='currentPassword'`),
 * `PASSWORD_SAME_AS_CURRENT` (`details.field='newPassword'`); `400 VALIDATION_ERROR` (corta),
 * `429 RATE_LIMITED` (5/min/IP).
 */
export async function changePassword(input: ChangePasswordRequest): Promise<ChangePasswordResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<ChangePasswordResponse>('/auth/change-password', {
      method: 'POST',
      body: input,
    });
    setToken(res.accessToken);
    setRefreshToken(res.refreshToken);
    patchStoredUser({ mustChangePassword: false, hasPassword: true });
    return res;
  }
  // MOCK: replica el orden NORMATIVO de evaluación del contrato (pasos 2→4).
  await delay(undefined, 400);
  const current = getStoredUser();
  if (!current) throw new ApiClientError(401, { code: 'UNAUTHENTICATED', message: 'No session' });
  if (withMeDefaults(current).hasPassword === false) {
    throw new ApiClientError(422, { code: 'PASSWORD_NOT_SET', message: 'Account has no password' });
  }
  // MOCK: la contraseña «actual» de cualquier cuenta de demo es cualquiera que NO sea `wrong-…`.
  if (/^wrong/i.test(input.currentPassword)) {
    throw new ApiClientError(422, {
      code: 'CURRENT_PASSWORD_INCORRECT',
      message: 'Current password is incorrect',
      details: { field: 'currentPassword' },
    });
  }
  if (input.newPassword.length < 8) {
    throw new ApiClientError(400, {
      code: 'VALIDATION_ERROR',
      message: 'newPassword too short',
      details: { field: 'newPassword' },
    });
  }
  if (input.newPassword === input.currentPassword) {
    throw new ApiClientError(422, {
      code: 'PASSWORD_SAME_AS_CURRENT',
      message: 'New password must differ',
      details: { field: 'newPassword' },
    });
  }
  const res: ChangePasswordResponse = {
    ok: true,
    accessToken: 'mock.session.token.rotated',
    refreshToken: 'mock.refresh.token.rotated',
  };
  setToken(res.accessToken);
  setRefreshToken(res.refreshToken);
  patchStoredUser({ mustChangePassword: false, hasPassword: true });
  return res;
}

// ---------- §CTA (v1.117): cuenta con solo el correo ----------
/**
 * MOCK: correos que el simulador trata como «ya tienen cuenta» (`409 EMAIL_TAKEN`), para recorrer el
 * «Ingresar a cuenta» sin backend. El servidor real decide por su tabla de usuarios.
 */
export const MOCK_TAKEN_EMAIL_RE = /^(taken|existe)[^@]*@/i;

/**
 * Alta con SOLO el correo (contrato §CTA.4 · `POST /auth/register/email-only`, `public`). `201` ⇒ la misma forma
 * que `register` (sesión iniciada, `emailVerified: false`) y se persiste igual. `409 EMAIL_TAKEN` ⇒ se lanza ANTES
 * de tocar la sesión: ⛔ nunca se guarda nada de una cuenta existente (970, I-1).
 */
export async function registerEmailOnly(input: RegisterEmailOnlyRequest): Promise<AuthResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    // El `user` del alta trae la forma de `register` (sin `hasPassword` ni `accountSetupPending`): «Mi cuenta» los
    // lee de `GET /users/me`, que los trae siempre. ⛔ No se deducen aquí.
    return persistSession(
      await apiRequest<AuthResponse>('/auth/register/email-only', { method: 'POST', body: input }),
    );
  }
  await delay(undefined, 300);
  const email = input.email.trim().toLowerCase();
  if (MOCK_TAKEN_EMAIL_RE.test(email)) {
    throw new ApiClientError(409, { code: 'EMAIL_TAKEN', message: 'Email already registered' });
  }
  return persistSession(
    mockAuthResponse({
      email,
      name: `${input.firstName.trim()} ${input.lastName.trim()}`,
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      emailVerified: false,
      hasPassword: false,
      accountSetupPending: true,
      nameSource: 'user',
    }),
  );
}

/**
 * «Termina tu cuenta» (contrato §CTA.4 · `POST /auth/account-setup`, `public`): nombre y contraseña con el token del
 * correo. `200 { ok, deviceToken }` SIN sesión (como `reset-password`): el cliente entra después con correo y
 * contraseña. `422 ACCOUNT_SETUP_TOKEN_INVALID` (usado, caducado, inválido), `400 VALIDATION_ERROR`, `403 USER_BLOCKED`.
 */
export async function accountSetup(input: AccountSetupRequest): Promise<AccountSetupResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<AccountSetupResponse>('/auth/account-setup', { method: 'POST', body: input });
    storeDeviceToken(res.deviceToken);
    return res;
  }
  await delay(undefined, 300);
  // §NOMBRE-APELLIDO: como el servidor, `name` suelto ya no existe.
  if ((input as { name?: string }).name !== undefined) {
    throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'use firstName/lastName', details: { field: 'name', reason: 'use_first_last' } });
  }
  if (!input.token || /invalid|expired|bad|used/i.test(input.token)) {
    throw new ApiClientError(422, { code: 'ACCOUNT_SETUP_TOKEN_INVALID', message: 'Account setup token invalid' });
  }
  return { ok: true, deviceToken: 'mock.device.token' };
}

/**
 * Contraseña desde la sesión SIN la actual (contrato §CTA.4 · `POST /auth/set-password`, `customer`), solo con
 * `accountSetupPending`. `200` trae un par NUEVO (las demás sesiones mueren): se reemplazan los dos tokens y la
 * sesión local pasa a `hasPassword: true, accountSetupPending: false` (y el nombre, si se mandó).
 */
export async function setPassword(input: SetPasswordRequest): Promise<SetPasswordResponse> {
  const first = input.firstName?.trim();
  const last = input.lastName?.trim();
  const named = first && last ? { firstName: first, lastName: last } : undefined;
  const body: SetPasswordRequest = named ? { newPassword: input.newPassword, ...named } : { newPassword: input.newPassword };
  let res: SetPasswordResponse;
  if (!(MOCKS_BUILD && config.useMocks)) {
    res = await apiRequest<SetPasswordResponse>('/auth/set-password', { method: 'POST', body });
  } else {
    await delay(undefined, 300);
    const current = getStoredUser();
    if (!current) throw new ApiClientError(401, { code: 'UNAUTHENTICATED', message: 'No session' });
    if (current.accountSetupPending !== true) {
      throw new ApiClientError(422, { code: 'ACCOUNT_SETUP_NOT_PENDING', message: 'Account setup not pending' });
    }
    if ((input as { name?: string }).name !== undefined) {
      throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'use firstName/lastName', details: { field: 'name', reason: 'use_first_last' } });
    }
    if (input.newPassword.length < 8) {
      throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'newPassword too short', details: { field: 'newPassword' } });
    }
    res = { ok: true, accessToken: 'mock.session.token.set', refreshToken: 'mock.refresh.token.set' };
  }
  setToken(res.accessToken);
  setRefreshToken(res.refreshToken);
  patchStoredUser({
    hasPassword: true,
    accountSetupPending: false,
    ...(named
      ? { name: `${named.firstName} ${named.lastName}`, firstName: named.firstName, lastName: named.lastName, nameSource: 'user' as const, nameRequired: false }
      : {}),
  });
  return res;
}

/**
 * Corrige el correo de una cuenta `accountSetupPending` sin verificar (contrato §CTA.4 · `PATCH /users/me/email`).
 * `200` ⇒ la forma de `GET /users/me` (se sincroniza la sesión). `409 EMAIL_TAKEN`, `422 ACCOUNT_SETUP_NOT_PENDING`,
 * `429 RATE_LIMITED` (tope de correos por cuenta), `400 VALIDATION_ERROR`.
 */
export async function updateMyEmail(email: string): Promise<UserDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const user = await apiRequest<UserDTO>('/users/me/email', { method: 'PATCH', body: { email } });
    setStoredUser(user);
    return user;
  }
  await delay(undefined, 300);
  const current = getStoredUser();
  if (!current) throw new ApiClientError(401, { code: 'UNAUTHENTICATED', message: 'No session' });
  if (current.accountSetupPending !== true || current.emailVerified !== false) {
    throw new ApiClientError(422, { code: 'ACCOUNT_SETUP_NOT_PENDING', message: 'Account setup not pending' });
  }
  const normalized = email.trim().toLowerCase();
  if (MOCK_TAKEN_EMAIL_RE.test(normalized)) {
    throw new ApiClientError(409, { code: 'EMAIL_TAKEN', message: 'Email already registered' });
  }
  const user: UserDTO = { ...withMeDefaults(current), email: normalized };
  setStoredUser(user);
  return user;
}

// ---------- Admin ----------
function mockShippingWorkQueue(): NonNullable<DashboardDTO['workQueue']['shipping']> {
  const rows = mockLiveAdminShipments();
  return {
    lowBalance: sdx.mockShippingBalance().lowBalance,
    withCarrierAlert: rows.filter((r) => r.carrierAlert != null).length,
    withLabelAlert: rows.filter((r) => r.labelAlert != null).length,
    labelProcessing: rows.filter((r) => r.labelPending != null).length,
  };
}

export async function getDashboard(): Promise<DashboardDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<DashboardDTO>('/admin/dashboard');
  // MOCK §M4-SHIP.11/.17.5: `toPrepare` (con bóveda y «Por reponer»), `manualRefunds` y
  // `operatorRefunds` salen del MISMO cuerpo que el `summary`; los dos últimos son `null` para el operador.
  const summary = m4ship.mockPickingListSummary(fx.mockVaultPreparationQueue().length);
  const isSuper = m4ship.mockCallerRole() === 'super_admin';
  const pending = isSuper ? m4ship.mockManualRefunds({ status: 'pending' }) : null;
  const ops = isSuper ? m4ship.mockOperatorRefundSummary().operators[0] : null;
  return delay({
    ...fx.mockDashboard,
    workQueue: {
      ...fx.mockDashboard.workQueue,
      toPrepare: { ship: summary.ship, vault: summary.vault, toReplace: summary.toReplace, toReplaceOverdue: summary.toReplaceOverdue },
      stuckRefunds: summary.stuckRefunds,
      manualRefunds: pending
        ? { pending: pending.total, pendingCents: pending.pendingCents, oldestCreatedAt: pending.data[0]?.createdAt ?? null }
        : null,
      operatorRefunds: ops
        ? { last24hCount: ops.refunds.last24h.count, last24hCents: ops.refunds.last24h.cents, last30dCents: ops.refunds.last30d.cents }
        : null,
      // MOCK §M4-SHIP.18.12 (7): «Reembolso por revisar» (`null` para el operador).
      refundReviews: m4ship.mockRefundReviewsCounter(),
      // MOCK §BOVEDA-COBRADA-SIN-PIEZAS: pedidos pagados con cartas sin asignar (1 ⇒ la tarjeta existe).
      vaultOrdersWithUnassignedItems: fx.mockAdminOrders.filter((o) => orderUnassignedCount(o) > 0).length,
      // MOCK §19.29.9 (D2f): «Control del gasto» (`null` para el operador ⇒ la tarjeta no existe, GAS-1).
      spendControl: spendMock.mockSpendControl(),
      // MOCK §19.13 + §19.35.5 (D2f/B-3): «Alertas de envíos», los dos roles; cuenta sobre las MISMAS filas que
      // `GET /admin/shipments` (⛔ ningún umbral propio). `lowBalance` sin la cifra (T.11).
      shipping: mockShippingWorkQueue(),
    },
  });
}

export interface AdminInventoryFilters {
  /** búsqueda por folio (backend: `folio contains q`, case-insensitive). */
  q?: string;
  status?: InventoryStatus;
  zone?: VaultZone;
  locationId?: string;
  cardId?: string;
  ownerType?: 'platform' | 'customer';
  // v1.28 (P-17, ADITIVOS): con cardId+finish sirven el drill-down de copias por variante desde
  // el Master Set; con cardId+productType=sealed|graded, los drill-downs de esas pestañas.
  finish?: Finish;
  productType?: ProductType;
  /** §IDS.4 (v1.116⟨ids⟩): idioma de la pieza (§0-Q). */
  language?: CardLanguage;
  /** §IDS.4: `'true'` = con versión de liga; `'false'` = sin ella. */
  stamped?: 'true' | 'false';
  /** §BALL-14: `<code>` de patrón o `'none'` (sin patrón). */
  pattern?: string;
  page?: number;
  pageSize?: number;
}

/**
 * Tabla de inventario del back-office (contrato §M1 · GET /admin/inventory/items,
 * query `?status=&cardId=&ownerType=&locationId=&zone=&q=&page=&pageSize=`, `vault_operator+`).
 * Ola 2: ahora manda los filtros + paginación reales (antes iba sin query y quedaba
 * capada a los 20 primeros items).
 */
export async function getAdminInventory(
  filters: AdminInventoryFilters = {},
): Promise<Paginated<InventoryItemDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<InventoryItemDTO>>('/admin/inventory/items', {
      query: {
        q: filters.q,
        status: filters.status,
        zone: filters.zone,
        locationId: filters.locationId,
        cardId: filters.cardId,
        ownerType: filters.ownerType,
        finish: filters.finish,
        productType: filters.productType,
        language: filters.language,
        stamped: filters.stamped,
        pattern: filters.pattern,
        page: filters.page,
        pageSize: filters.pageSize,
      },
    });
  }
  let data = [...fx.mockInventory];
  // MOCK §IDS.4: sin `version` la pieza es inglés sin liga (I-1).
  if (filters.language) data = data.filter((i) => (i.version?.language ?? 'en') === filters.language);
  if (filters.stamped) data = data.filter((i) => (i.version?.stamp != null) === (filters.stamped === 'true'));
  if (filters.pattern) data = data.filter((i) => (filters.pattern === 'none' ? !i.pattern : i.pattern?.code === filters.pattern));
  if (filters.q) {
    const q = filters.q.toLowerCase();
    data = data.filter((i) => i.folio.toLowerCase().includes(q));
  }
  if (filters.status) data = data.filter((i) => i.status === filters.status);
  if (filters.zone) data = data.filter((i) => i.location?.zone === filters.zone);
  if (filters.locationId) data = data.filter((i) => i.location?.id === filters.locationId);
  if (filters.cardId) data = data.filter((i) => i.card.id === filters.cardId);
  if (filters.ownerType) data = data.filter((i) => i.ownerType === filters.ownerType);
  // v1.28 (P-17): filtros del drill-down por variante / pestañas Sellado y Gradeadas.
  if (filters.finish) data = data.filter((i) => (i.finish ?? 'normal') === filters.finish);
  if (filters.productType) data = data.filter((i) => i.productType === filters.productType);
  return delay(paginate(data, filters));
}

// MOCK: localiza el item en fixtures o 404 (mismo shape de error del contrato).
function mockFindInventoryItem(id: string): InventoryItemDTO {
  const item = fx.mockInventory.find((i) => i.id === id);
  if (!item) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Inventory item not found' });
  return item;
}

/**
 * Detalle por pieza + historial de movimientos (contrato §M1 ·
 * GET /admin/inventory/items/:id, `vault_operator+`).
 */
export async function getAdminInventoryItem(id: string): Promise<AdminInventoryItemDetailDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminInventoryItemDetailDTO>(`/admin/inventory/items/${id}`);
  }
  const item = mockFindInventoryItem(id);
  // §M11-SP.13.6: el detalle trae `sealedProductId` en toda fila (raw/graded `null`).
  return delay({
    ...item,
    sealedProductId: item.sealedProductId ?? null,
    movements: [...(fx.mockInventoryMovements[id] ?? [])],
  });
}

export interface UpdateInventoryItemInput {
  /** Publicar (`listed`) / despublicar (`in_stock`). El backend solo acepta esos dos aquí. */
  status?: 'in_stock' | 'listed';
  /** Precio de venta MANUAL en centavos MXN (obligatorio para publicar sellado). */
  listPriceCents?: number;
  certNumber?: string;
  gradeValue?: string;
  sealedSubtype?: SealedSubtype;
}

/**
 * Edición/publicación del item (contrato §M1 · PATCH /admin/inventory/items/:id).
 * Publicar una gradeada sin certNumber devuelve 422 VALIDATION_ERROR (invariante v1.2,
 * revalidada server-side sobre el estado RESULTANTE del PATCH). `listPriceCents` es el
 * precio de venta MANUAL del operador (no se deriva en el cliente — SEC-A1 intacto).
 */
export async function updateInventoryItem(
  id: string,
  input: UpdateInventoryItemInput,
): Promise<InventoryItemDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<InventoryItemDTO>(`/admin/inventory/items/${id}`, {
      method: 'PATCH',
      body: input,
    });
  }
  const item = mockFindInventoryItem(id);
  // MOCK: replica la invariante v1.2 del backend (gradeada publicada exige certNumber).
  const resultingStatus = input.status ?? item.status;
  const resultingCert = input.certNumber !== undefined ? input.certNumber : item.certNumber;
  if (item.productType === 'graded' && resultingStatus === 'listed' && !resultingCert?.trim()) {
    throw new ApiClientError(422, {
      code: 'VALIDATION_ERROR',
      message: 'graded items require certNumber to be published',
    });
  }
  Object.assign(item, {
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.listPriceCents !== undefined ? { listPriceCents: input.listPriceCents } : {}),
    ...(input.certNumber !== undefined ? { certNumber: input.certNumber } : {}),
    ...(input.gradeValue !== undefined ? { gradeValue: input.gradeValue } : {}),
    ...(input.sealedSubtype !== undefined ? { sealedSubtype: input.sealedSubtype } : {}),
  });
  return delay({ ...item });
}

/**
 * Mueve el item a otra ubicación de bóveda (contrato §M1 ·
 * POST /admin/inventory/items/:id/move, req `{ toLocationId, note? }`).
 * Registra un InventoryMovement con reason=move.
 */
export async function moveInventoryItem(
  id: string,
  input: { toLocationId: string; note?: string },
): Promise<InventoryItemDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<InventoryItemDTO>(`/admin/inventory/items/${id}/move`, {
      method: 'POST',
      body: input,
    });
  }
  const item = mockFindInventoryItem(id);
  const to = fx.mockLocations.find((l) => l.id === input.toLocationId);
  if (!to) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Location not found' });
  fx.pushMockMovement(id, {
    fromLocationId: item.location?.id,
    toLocationId: to.id,
    fromStatus: item.status,
    toStatus: item.status,
    reason: 'move',
    note: input.note,
  });
  item.location = { id: to.id, label: to.label, zone: to.zone };
  return delay({ ...item });
}

/**
 * Marca el item como perdida/dañada (contrato §M1 ·
 * POST /admin/inventory/items/:id/mark, req `{ mark: "lost"|"damaged", note }` — la nota
 * es OBLIGATORIA). Cambia `status` y registra el movimiento; queda disponible para
 * reposición (M7/tope M10).
 */
export async function markInventoryItem(
  id: string,
  input: { mark: 'lost' | 'damaged'; note: string },
): Promise<InventoryItemDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<InventoryItemDTO>(`/admin/inventory/items/${id}/mark`, {
      method: 'POST',
      body: input,
    });
  }
  const item = mockFindInventoryItem(id);
  const next: InventoryStatus = input.mark === 'lost' ? 'lost' : 'damaged';
  fx.pushMockMovement(id, {
    fromStatus: item.status,
    toStatus: next,
    reason: input.mark,
    note: input.note,
  });
  item.status = next;
  return delay({ ...item });
}

export interface CreateInventoryItemInput {
  /** id del CardDTO del catálogo real elegido en el picker (contrato §M1). */
  cardId: string;
  productType: ProductType;
  rawCondition?: RawCondition;
  /** v1.6-finish: acabado de la copia física; validado server-side ∈ Card.availableFinishes. */
  finish?: Finish;
  sealedSubtype?: SealedSubtype;
  /** v1.23-sealed-sales: condición del sellado (default `mint`; solo productType='sealed'). */
  sealedCondition?: SealedCondition;
  gradingCompany?: GradingCompany;
  gradeValue?: string;
  certNumber?: string;
  locationId?: string;
  acquisitionType: AcquisitionType;
  acquisitionPct?: number;
  // v1.28 (P-19): costo capturado para acquisitionType="compra" (documentado en el contrato).
  acquisitionCostCents?: number;
  listPriceCents?: number;
  /** v1.51 (M-46) / §IDS.4: producto de la pieza; con un producto `stamped` es la versión de liga. */
  cardProductId?: number;
  /** §IDS.4 (v1.116⟨ids⟩): idioma de la pieza (default `en`; se omite en inglés: el cuerpo de hoy). */
  language?: CardLanguage;
}

export interface CreateInventoryItemResponse {
  id: string;
  folio: string;
  status: InventoryStatus;
  acquisitionCostCents: number;
}

/**
 * Alta de item de inventario (contrato POST /admin/inventory/items, §M1). El `cardId`
 * proviene del CardDTO del catálogo real (buylist/cards), NO de fixtures. El backend
 * deriva costo/referencia y valida `finish` ∈ Card.availableFinishes (422 FINISH_NOT_AVAILABLE).
 */
/**
 * §IDS.4 (v1.116⟨ids⟩) `GET /admin/inventory/cards/:cardId/versions` (`vault_operator+`): combinaciones acabado ×
 * idioma × versión de liga con su precio de vista previa (cuerpo único del servidor) y las candidatas ambiguas.
 */
export async function getCardVersions(card: Pick<CardDTO, 'id' | 'availableFinishes'>): Promise<CardVersionsResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<CardVersionsResponse>(`/admin/inventory/cards/${encodeURIComponent(card.id)}/versions`);
  }
  // MOCK: pendiente de servidor (§IDS.4). Precio base = el de la pieza publicada de la carta, si la hay.
  const base = fx.mockListings.find((l) => l.card.id === card.id && l.productType === 'raw')?.displayPriceCents ?? null;
  const res = mockVersions.mockCardVersions(card.id, card.availableFinishes, base);
  return delay(mockVersionsEvidence(card.id, res, (finish) => fx.mockVariantPricing(card.id, finish).buy.overrideCents));
}

/**
 * §IDS.4 `POST /admin/inventory/stamped-candidates/:tcgplayerProductId/attach` `{ cardId }`: quien tiene la carta en la
 * mano elige la IDENTIDAD de un producto de liga ambiguo (nunca su precio). `200` = el `GET …/versions` nuevo;
 * `404 NOT_FOUND` sin la candidata; `409 STAMPED_PRODUCT_TAKEN` si ya está colgado.
 */
export async function attachStampedCandidate(
  tcgplayerProductId: number,
  card: Pick<CardDTO, 'id' | 'availableFinishes'>,
): Promise<CardVersionsResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<CardVersionsResponse>(`/admin/inventory/stamped-candidates/${tcgplayerProductId}/attach`, {
      method: 'POST',
      body: { cardId: card.id },
    });
  }
  if (!mockVersions.mockAttachCandidate(tcgplayerProductId, card.id)) {
    throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Candidate not found' });
  }
  return getCardVersions(card);
}

export async function createInventoryItem(
  input: CreateInventoryItemInput,
): Promise<CreateInventoryItemResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<CreateInventoryItemResponse>('/admin/inventory/items', {
      method: 'POST',
      body: input,
    });
  }
  // MOCK: pendiente de backend real — devuelve el shape 201 del contrato con folio simulado.
  // §M1-SU SU.8.3: `status` es el estado RESULTANTE del alta (el disparo publica si hay precio). El mock lo aproxima
  // para poder ver las dos variantes del aviso (§SU-UX.6 (f)): `listed` si el alta trae `listPriceCents > 0` o si la
  // carta ya tiene referencia de mercado en los fixtures (precio que resuelve); si no, `in_stock`.
  const seq = String(fx.mockInventory.length + 1).padStart(6, '0');
  const resolvesPrice =
    (input.listPriceCents ?? 0) > 0 ||
    (input.productType !== 'sealed' &&
      fx.mockInventory.some((i) => i.card.id === input.cardId && i.referenceValue?.status === 'priced'));
  return delay({
    id: `inv-new-${seq}`,
    folio: `INV-${seq}`,
    status: resolvesPrice ? 'listed' : 'in_stock',
    acquisitionCostCents: 0,
  });
}

// ============================================================================
// v1.16-master-set (§M1): Master Set + captura/publicación por LOTE.
// ============================================================================

export interface MasterSetIndexFilters {
  q?: string;
  page?: number;
  pageSize?: number;
  sort?: MasterSetSort;
}

/**
 * Índice de sets con resumen agregado para inventariar (contrato §M1 ·
 * GET /admin/inventory/master-sets, `vault_operator+`). SOLO inventario de plataforma.
 */
export async function getMasterSets(
  filters: MasterSetIndexFilters = {},
): Promise<MasterSetIndexResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<MasterSetIndexResponse>('/admin/inventory/master-sets', {
      query: {
        q: filters.q,
        page: filters.page,
        pageSize: filters.pageSize,
        sort: filters.sort,
      },
    });
  }
  return delay(fx.mockMasterSetIndex(filters));
}

/**
 * Binder del set: una celda por carta del catálogo (contrato §M1 ·
 * GET /admin/inventory/master-sets/:setId). `cells` viene en ORDEN NATURAL por número
 * (numéricos por valor entero primero; promos/subsets al final): el front NO re-ordena.
 */
export async function getMasterSetBinder(setId: string): Promise<MasterSetBinderResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<MasterSetBinderResponse>(`/admin/inventory/master-sets/${setId}`);
  }
  try {
    return await delay(fx.mockMasterSetBinder(setId));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * Alta por LOTE / carrito de captura (contrato §M1 · POST /admin/inventory/items/batch,
 * `vault_operator+`). Manda `batchKey` en el body Y como header `Idempotency-Key`
 * (equivalentes). Respuesta tolerante por-línea: una línea inválida trae su error y NO
 * tumba las demás (HTTP 200). Un replay del mismo `batchKey` no duplica (idempotentReplay).
 */
export async function batchCreateItems(
  payload: BatchCreateInventoryRequest,
): Promise<BatchCreateInventoryResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<BatchCreateInventoryResponse>('/admin/inventory/items/batch', {
      method: 'POST',
      body: payload,
      headers: { 'Idempotency-Key': payload.batchKey },
    });
  }
  return delay(fx.mockBatchCreate(payload));
}

/**
 * Publicar por LOTE (contrato §M1 · POST /admin/inventory/items/bulk-publish,
 * `vault_operator+`). Varias piezas → `listed` en 1 request. Tolerante por-línea:
 * `ITEM_NOT_PUBLISHABLE` (status de origen no publicable) y `PRICE_PENDING` (sin precio
 * resoluble) son errores POR-LÍNEA que no tumban el resto. Publicar una pieza ya `listed`
 * es no-op idempotente (ok:true). El precio se DERIVA server-side salvo override manual.
 *
 * v1.26 (P-7): `payload.repriceFresh?` (opcional, default `false` = ausente) pide al backend
 * REFRESCAR la PriceReference con un fetch on-demand por carta ANTES de precio+publicar (sobre
 * inventario `in_stock` no publicado). Hereda el gate ④: una variante aún priceless tras el
 * refresh ESCALA a la cola de precios pendientes (línea `ok:false` code `PRICE_PENDING`, con
 * `pendingPriceEntryId?`) y NO se publica. Omitirlo deja el comportamiento previo intacto.
 */
export async function bulkPublishItems(
  payload: BulkPublishRequest,
): Promise<BulkPublishResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<BulkPublishResponse>('/admin/inventory/items/bulk-publish', {
      method: 'POST',
      body: payload,
    });
  }
  return delay(fx.mockBulkPublish(payload));
}

// ============================================================================
// v1.28 Stream B (§M1/§M2/§6): inventario M1 operable — consola de precios,
// publicar-todo, pestañas Sellado/Gradeadas y Top Bounties.
// ============================================================================

/**
 * Consola de precios por (carta, variante[, grado]) (contrato §M2 v1.28 ·
 * PUT /admin/pricing/variant-controls/:cardId/:finish, `super_admin`, auditado).
 * Upsert de VariantPriceOverride (M-30): `sellOverrideCents` PISA el precio publicado del
 * storefront; `buyOverrideCents`/bounty PISAN la oferta del cotizador público. Campos omitidos
 * no se tocan; `null` explícito LIMPIA (la cara vuelve a su regla al instante).
 */
export async function putVariantControls(
  cardId: string,
  finish: Finish,
  req: VariantControlsRequest,
): Promise<VariantControlsResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<VariantControlsResponse>(
      `/admin/pricing/variant-controls/${cardId}/${finish}`,
      { method: 'PUT', body: req },
    );
  }
  // MOCK: replica las validaciones server-side del contrato (422 con código propio).
  const card = fx.mockCards.find((c) => c.id === cardId);
  if (!card) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'card not found' });
  const productType = req.productType ?? 'raw';
  if (productType === 'raw' && !card.availableFinishes.includes(finish)) {
    throw new ApiClientError(422, {
      code: 'FINISH_NOT_AVAILABLE',
      message: 'finish not in availableFinishes',
    });
  }
  const positiveOrNull = (v: number | null | undefined) => v == null || (Number.isInteger(v) && v > 0);
  if (!positiveOrNull(req.sellOverrideCents) || !positiveOrNull(req.buyOverrideCents)) {
    throw new ApiClientError(422, { code: 'VALIDATION_ERROR', message: 'cents must be > 0' });
  }
  const rejected = mockBountyRejection(cardId, finish, req);
  if (rejected) throw rejected;
  const saved = fx.mockUpsertVariantControls(cardId, finish, req);
  const fault = mockBountyPutFault();
  if (fault) return delay(null).then(() => Promise.reject(fault));
  return delay(saved);
}

/**
 * Publicar TODO el inventario (o un filtro) de golpe (contrato §M1 v1.28 ·
 * POST /admin/inventory/publish-all, `vault_operator+`). Selección server-side (sin cap),
 * pipeline por-pieza idéntico a bulk-publish, tolerante por-ítem; `PRICE_PENDING` escala a la
 * cola (context=inventory) y NO publica. Idempotente por `batchKey` (replay = resultado guardado).
 */
export async function publishAllInventory(payload: PublishAllRequest): Promise<PublishAllResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<PublishAllResponse>('/admin/inventory/publish-all', {
      method: 'POST',
      body: payload,
    });
  }
  return delay(fx.mockPublishAll(payload));
}

/**
 * Índice de la pestaña «Sellado» (contrato §M1 v1.28 · GET /admin/inventory/sealed-sets,
 * `vault_operator+`): sets con ≥1 pieza sellada de plataforma + `unmappedTotal` global.
 */
export async function getSealedInventorySets(
  params: { q?: string; page?: number; pageSize?: number } = {},
): Promise<SealedSetsResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedSetsResponse>('/admin/inventory/sealed-sets', {
      query: { q: params.q, page: params.page, pageSize: params.pageSize },
    });
  }
  return delay(fx.mockSealedSets(params));
}

/**
 * Detalle por set de la pestaña «Sellado» (contrato §M1 v1.28 ·
 * GET /admin/inventory/sealed-sets/:setId): grupos por identidad §4.23 con conteos,
 * `sealedMarketRef` y costo agregado.
 */
export async function getSealedInventorySet(setId: string): Promise<SealedSetDetailResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedSetDetailResponse>(`/admin/inventory/sealed-sets/${setId}`);
  }
  try {
    return await delay(fx.mockSealedSetDetail(setId));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * Catálogo de PRODUCTOS SELLADOS de un set para el alta dedicada (contrato §M1 v1.36 ·
 * GET /admin/inventory/sealed-catalog, `vault_operator+`): lista los productos sellados (ETB,
 * booster box, bundle, tin, blíster) del set desde la fuente TCGCSV — NO singles. Reemplaza la
 * reutilización del buscador de CARTAS (defecto P-35). Money-safe: `marketRef=null` (nunca 0) si
 * la fuente no trae precio. `groupResolved=false` ⇒ data:[] y el front ofrece el camino de respaldo.
 * Puede fallar con 502 UPSTREAM_ERROR si la fuente TCGCSV no responde.
 */
export async function getSealedCatalog(params: {
  setId: string;
  groupId?: number;
  q?: string;
}): Promise<SealedCatalogResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedCatalogResponse>('/admin/inventory/sealed-catalog', {
      query: { setId: params.setId, groupId: params.groupId, q: params.q },
    });
  }
  try {
    return await delay(fx.mockSealedCatalog(params));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * Presentaciones selladas PERSISTIDAS de un set (contrato §M1 v1.39 · P-38 ·
 * GET /admin/inventory/sealed-products, `vault_operator+`) — la FUENTE del alta dedicada. Lee la
 * entidad `SealedProduct` (identidad propia, no anclada a un single). El front particiona `data`
 * en DOS secciones por `origin` («Del set» / «Promos/colecciones»). Money-safe: `marketRef=null`
 * (nunca 0). `needsSync=true` ⇒ catálogo vacío (el front ofrece «Sincronizar», super_admin).
 */
export async function listSealedProducts(params: {
  setId: string;
  q?: string;
  origin?: SealedGroupKind;
  principalOnly?: boolean;
}): Promise<SealedProductListResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedProductListResponse>('/admin/inventory/sealed-products', {
      query: {
        setId: params.setId,
        q: params.q,
        origin: params.origin,
        principalOnly: params.principalOnly ? 'true' : undefined,
      },
    });
  }
  try {
    return await delay(fx.mockSealedProducts(params));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * Sincronizar el catálogo de sellado de un set (contrato §M1 v1.39 · P-38 ·
 * POST /admin/inventory/sealed-products/sync, `super_admin`). Descarga las presentaciones desde
 * TCGCSV y las persiste como `SealedProduct`. Money-safe: nunca fabrica precio ni toca inventario.
 * Devuelve `SealedSyncResultDTO` con el resumen HONESTO (con precio / pendientes de precio).
 */
export async function syncSealedProducts(
  req: SealedSyncRequest,
): Promise<SealedSyncResultDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedSyncResultDTO>('/admin/inventory/sealed-products/sync', {
      method: 'POST',
      body: req,
    });
  }
  try {
    return await delay(fx.mockSyncSealedProducts(req));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * Grupos TCGCSV candidatos por name-match (contrato §M1 v1.39 · P-38 ·
 * GET /admin/inventory/sealed-products/sync/candidates, `super_admin`) — curación de grupos
 * promo/colección. Cada candidato trae `matchScore` (confianza) y `alreadyLinked`.
 */
export async function getSealedSyncCandidates(params: {
  setId: string;
}): Promise<SealedSyncCandidatesResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedSyncCandidatesResponse>(
      '/admin/inventory/sealed-products/sync/candidates',
      { query: { setId: params.setId } },
    );
  }
  try {
    return await delay(fx.mockSealedSyncCandidates(params));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * Enlazar un grupo TCGCSV extra (promo/colección) a un set (contrato §M1 v1.39 · P-38 ·
 * POST /admin/inventory/sealed-sets/:setId/groups, `super_admin`). 1 set → N grupos.
 */
export async function linkSealedSetGroup(
  setId: string,
  req: SealedSetGroupLinkRequest,
): Promise<SealedSetGroupDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedSetGroupDTO>(
      `/admin/inventory/sealed-sets/${encodeURIComponent(setId)}/groups`,
      { method: 'POST', body: req },
    );
  }
  try {
    return await delay(fx.mockLinkSealedSetGroup(setId, req));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * §M2-SK «Ligar a su presentación» — mapeo de UNA pieza sellada a su producto TCGCSV (contrato §M2
 * v1.23-sealed · `PUT /admin/pricing/sealed/items/:itemId/mapping`, `super_admin`, auditado).
 * Es la CURA DE RAÍZ del sellado sin mapear: con mapeo, la pieza pasa a valuarse bajo
 * `sealed:tcg:<productId>` en el siguiente barrido. `applyToSiblings:true` copia el mapeo a las demás
 * piezas sin mapeo del mismo `(cardId, sealedSubtype)` — nunca pisa un mapeo existente. Money-safe:
 * mapear JAMÁS fija ni cambia un precio.
 */
export async function updateSealedItemMapping(
  itemId: string,
  req: SealedItemMappingRequest,
): Promise<SealedItemMappingResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedItemMappingResponse>(
      `/admin/pricing/sealed/items/${encodeURIComponent(itemId)}/mapping`,
      { method: 'PUT', body: req },
    );
  }
  // MOCK: las MISMAS validaciones que el servidor (contrato §M2): item sellado; `tcgplayerGroupId`
  // obligatorio con `productId`; ambos enteros positivos; `null` desmapea y limpia el grupo.
  const item = mockFindInventoryItem(itemId);
  const isPosInt = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n > 0;
  if (item.productType !== 'sealed') {
    throw new ApiClientError(422, { code: 'VALIDATION_ERROR', message: 'item is not sealed' });
  }
  if (req.tcgplayerProductId !== null) {
    if (!isPosInt(req.tcgplayerProductId) || !isPosInt(req.tcgplayerGroupId)) {
      throw new ApiClientError(422, {
        code: 'VALIDATION_ERROR',
        message: 'tcgplayerProductId and tcgplayerGroupId must be positive integers',
      });
    }
  }
  const productId = req.tcgplayerProductId;
  const groupId = productId === null ? null : (req.tcgplayerGroupId as number);
  const apply = (target: InventoryItemDTO) => {
    if (productId === null) {
      delete target.tcgplayerProductId;
      delete target.tcgplayerGroupId;
    } else {
      target.tcgplayerProductId = productId;
      target.tcgplayerGroupId = groupId;
    }
  };
  apply(item);
  let siblingsUpdated = 0;
  if (req.applyToSiblings && productId !== null) {
    for (const other of fx.mockInventory) {
      if (other.id === item.id || other.productType !== 'sealed') continue;
      if (other.card.id !== item.card.id || other.sealedSubtype !== item.sealedSubtype) continue;
      if (other.tcgplayerProductId != null) continue; // nunca pisa un mapeo existente
      apply(other);
      siblingsUpdated += 1;
    }
  }
  return delay({
    inventoryItemId: item.id,
    tcgplayerProductId: productId,
    tcgplayerGroupId: groupId,
    siblingsUpdated,
  });
}

/**
 * M11 §9 — Dispara la ingesta de la referencia de mercado del sellado (contrato §M10-ops ·
 * `POST /admin/jobs/sealed-price-ingest`, `super_admin`, `202`). NO fija precio: pide al backend
 * consultar TCGCSV y upsertear `PriceReference` para los sellados MAPEADOS. `groupId?` acota a un
 * grupo (§11.iv); sin body = «traer todo». Fail-closed por el dial maestro (`SEALED_PRICE_SOURCE_OFF`)
 * y single-flight (`enqueued:false` sin `reason`). El endpoint es AWAITED: al resolver, la corrida
 * ya terminó. Auditado a nombre del super-admin por el propio endpoint (no añade auditoría nueva).
 */
export async function triggerSealedPriceIngest(
  groupId?: number,
): Promise<SealedPriceIngestResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedPriceIngestResponse>('/admin/jobs/sealed-price-ingest', {
      method: 'POST',
      body: groupId != null ? { groupId } : {},
    });
  }
  // MOCK: la ingesta real solo corre en prod (egress a tcgcsv.com bloqueado aquí, O-17). El demo
  // devuelve un `202 enqueued` benigno; los tests espían esta función directamente.
  return delay({ job: 'sealed-price-ingest', enqueued: true, jobId: 'mock-job', groupId });
}

/**
 * M11 §10 — Estado de precio/mapeo del sellado POR SET (contrato §M11 · `GET
 * /admin/inventory/sealed-price-status`, `vault_operator+`). READ-ONLY, sin red externa (lee estado
 * persistido → O-17 safe). Clasifica cada set en `priced | mapped_unpriced | unmapped` con el MISMO
 * gate que el alta (I-2/I-6): no fabrica precio, solo refleja lo que el motor valuaría.
 */
export async function getSealedPriceStatus(
  params: { q?: string; state?: SealedPriceState; page?: number; pageSize?: number } = {},
): Promise<SealedPriceStatusResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedPriceStatusResponse>('/admin/inventory/sealed-price-status', {
      query: {
        q: params.q,
        state: params.state,
        page: params.page,
        pageSize: params.pageSize,
      },
    });
  }
  // MOCK: sin fixtures reales de estado persistido; los tests espían esta función. Demo → vacío.
  return delay({ sealedPriceSource: 'off', data: [], page: 1, pageSize: 20, total: 0 });
}

/**
 * §M11-SP.5 (+ 12.4, 13.7) — la hoja «Precios del sellado» (`GET /admin/inventory/sealed-price-sheet`,
 * `vault_operator+`). Un precio por PRODUCTO, con IVA. `canEdit` lo calcula el servidor; `iva.ratePct` alimenta el
 * margen en vivo del editor. `q` busca en el nombre del producto; `pageSize` ≤ 100 (la hoja usa 50).
 */
export async function getSealedPriceSheet(
  params: { setId?: string; q?: string; scope?: SealedPriceSheetScope; page?: number; pageSize?: number } = {},
): Promise<SealedPriceSheetResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedPriceSheetResponse>('/admin/inventory/sealed-price-sheet', {
      query: {
        setId: params.setId,
        q: params.q,
        scope: params.scope,
        page: params.page,
        pageSize: params.pageSize,
      },
    });
  }
  // MOCK: servidor falso de la hoja (fixtures), con `canEdit` por el rol del dial de demo.
  return delay(fx.mockSealedPriceSheet(params, mockRoleIsOwner()));
}

/**
 * 💰 §M11-SP.2 + 12.4 + 13.7 — el dueño fija el precio CON IVA del producto (`PUT
 * /admin/inventory/sealed-products/:id/sale-price`). Cuerpo con los DOS campos obligatorios: `displayPriceCents` = lo
 * tecleado, exacto (⛔ ninguna derivación en el cliente, F-SP-7); `expectedDisplayPriceCents` = el
 * `ownerDisplayPriceCents` que la pantalla pintó (`null` = no tenía). `409 CONFLICT { currentDisplayPriceCents }`.
 * `200 { data, autoPublish }`; `autoPublish: null` ⇔ el intento de publicar lanzó (el precio SÍ se guardó).
 */
export async function setSealedProductSalePrice(
  sealedProductId: string,
  body: SetSealedSalePriceRequest,
): Promise<SetSealedSalePriceResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SetSealedSalePriceResponse>(
      `/admin/inventory/sealed-products/${encodeURIComponent(sealedProductId)}/sale-price`,
      { method: 'PUT', body },
    );
  }
  if (!mockRoleIsOwner()) {
    throw new ApiClientError(403, { code: 'FORBIDDEN', message: 'Only the owner sets sealed prices' });
  }
  try {
    return await delay(fx.mockSetSealedSalePrice(sealedProductId, body));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** MOCK: el rol del dial de demo (`tcg.role`) — el servidor falso decide `canEdit`/`403` como el real (SP.3). */
function mockRoleIsOwner(): boolean {
  if (typeof window === 'undefined') return true;
  const stored = window.localStorage.getItem('tcg.role');
  return stored == null || stored === 'super_admin';
}

/**
 * M11 §11 — Fija/REEMPLAZA el grupo `set_main` de un set (contrato §M11 · `PUT
 * /admin/inventory/sealed-sets/:setId/set-main-group`, `super_admin`). A diferencia de `linkGroup`
 * (que solo escribe `CardSet.tcgcsvGroupId` si es null), ESTE lo reescribe aunque ya haya uno —es el
 * escape de P-46: corregir un mapeo equivocado sin esperar al matcher automático. Auditado con
 * `before/after`. NO fabrica precio (solo dice de qué grupo saldrá; el precio lo trae §9).
 */
export async function setSealedSetMainGroup(
  setId: string,
  req: SetMainGroupRequest,
): Promise<SealedSetGroupDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SealedSetGroupDTO>(
      `/admin/inventory/sealed-sets/${encodeURIComponent(setId)}/set-main-group`,
      { method: 'PUT', body: req },
    );
  }
  // MOCK: los tests espían esta función. Demo → devuelve el enlace resultante.
  return delay({
    id: 'mock-group',
    setId,
    tcgplayerGroupId: req.tcgplayerGroupId,
    kind: 'set_main',
  });
}

/**
 * M11 §11 — Desenlaza un grupo mal asignado de un set (contrato §M11 · `DELETE
 * /admin/inventory/sealed-sets/:setId/groups/:groupId`, `super_admin`). Si era el `set_main`, deja
 * `CardSet.tcgcsvGroupId` en null (el set vuelve a «SIN emparejar», honesto). NO borra las
 * `PriceReference` ya escritas (quedan stale/inocuas); solo cambia de dónde saldrá el próximo precio.
 */
export async function deleteSealedSetGroup(setId: string, groupId: number): Promise<void> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    await apiRequest<void>(
      `/admin/inventory/sealed-sets/${encodeURIComponent(setId)}/groups/${groupId}`,
      { method: 'DELETE' },
    );
    return;
  }
  // MOCK: los tests espían esta función. Demo → no-op.
  await delay(undefined as unknown as void);
}

/**
 * Pestaña «Gradeadas» (contrato §M1 v1.28 · GET /admin/inventory/graded, `vault_operator+`):
 * inventario PSA/CGC agregado por (carta, empresa, grado) con valor de mercado por grado
 * (típicamente MANUAL, fijado con POST /admin/pricing/override productType="graded").
 */
export async function getGradedInventory(
  params: { q?: string; page?: number; pageSize?: number } = {},
): Promise<GradedInventoryResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<GradedInventoryResponse>('/admin/inventory/graded', {
      query: { q: params.q, page: params.page, pageSize: params.pageSize },
    });
  }
  return delay(fx.mockGradedInventory(params));
}

/**
 * «Top Bounties» de la página Vender (contrato §6 v1.28 · GET /buylist/bounties, público,
 * READ-ONLY): bounties activos, orden precio desc, cap 50. Errores NO bloquean el flujo de
 * venta (la vitrina se oculta).
 */
export async function getPublicBounties(): Promise<PublicBountiesResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<PublicBountiesResponse>('/buylist/bounties');
  }
  return delay(mockCredit.bounties(fx.mockPublicBounties()));
}

// ---------- v1.62/v1.62.1 · CONSOLA DE BOUNTIES (M2 › Bounties, §M2-B / §28) ----------

export interface AdminBountyFilters {
  /**
   * Repetible. Omitido/vacío ⇒ **todos MENOS `despublicada`** (§M2-B.1, v2.2): los registros
   * archivados no ensucian el tablero de trabajo. Para verlos se piden **explícitamente**
   * (`states: ['despublicada']`, combinable). Es la única asimetría del filtro y es deliberada.
   */
  states?: BountyState[];
  setId?: string;
  finish?: Finish;
  q?: string;
  page?: number;
  pageSize?: number;
  sort?: AdminBountySort;
}

/**
 * Lista consolidada de bounties (contrato §M2-B.1 · `GET /admin/pricing/bounties`,
 * `super_admin`, **READ-ONLY**). Es la ÚNICA superficie donde se ve un bounty `rebasada` —la
 * vitrina pública lo filtra por diseño y la cotización se lo salta—, y por eso el `state`, los
 * `counts` y `truncated` viajan como los manda el servidor y **no se recalculan aquí**.
 *
 * ⛔ **No hay escritura bajo esta ruta** (§M2-B.2: cero endpoints nuevos). La edición de una fila
 * reusa `putVariantControls` —una variante por petición, por un gesto del humano sobre UNA fila—
 * y no existe ninguna variante «bulk» de esta función.
 */
export async function getAdminBounties(
  filters: AdminBountyFilters = {},
): Promise<AdminBountyListResponse> {
  const query = {
    // `[]` no emite nada: «sin filtro» ⇒ el default del contrato (todos menos `despublicada`, que
    // hay que pedir explícitamente con `states: ['despublicada']`).
    ...(filters.states && filters.states.length > 0 ? { state: filters.states } : {}),
    setId: filters.setId,
    finish: filters.finish,
    q: filters.q,
    page: filters.page,
    pageSize: filters.pageSize,
    sort: filters.sort,
  };
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminBountyListResponse>('/admin/pricing/bounties', { query });
  }
  return delay(fx.mockAdminBounties(filters));
}

/**
 * ⭐ ELIMINAR el bounty de una variante (contrato §M2-B.9 · `DELETE
 * /admin/pricing/variant-controls/:cardId/:finish/bounty`, `super_admin`, AUDITADO).
 *
 * **La rama la decide el SERVIDOR por la historia de compra, no el cliente:**
 * - **sin compras** (`bountyAcquiredQty === 0 ∧ bountyCompletedAt == null`) ⇒ **BORRA** los campos
 *   de bounty (la fila puede desaparecer entera si no le quedan otros overrides);
 * - **con compras** (`acquiredQty > 0 ∨ completedAt != null`) ⇒ **DESPUBLICA** (estado
 *   `despublicada`, §M2-B.0): conserva `priceCents`/`targetQty`/`acquiredQty`/`completedAt` y solo
 *   pone `enabled=false` + `bountyUnpublishedAt`.
 *
 * ⛔ **Es un verbo dedicado, NO `remove:true` en el `PUT`** (§M2-B.9 / B-20). ⛔ **No toca**
 * `sellOverrideCents`/`buyOverrideCents` de la variante. La respuesta es el `VariantControlsResponse`
 * resultante (mismo DTO que el `PUT`), para que la UI refleje «borrado» vs «despublicado» **sin una
 * segunda lectura**: rama A devuelve el bounty limpio/ausente, rama B lo devuelve conservado.
 * Idempotente en la rama B (un `DELETE` sobre una fila ya `despublicada` es no-op y responde `200`).
 */
export async function deleteBounty(
  cardId: string,
  finish: Finish,
): Promise<VariantControlsResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<VariantControlsResponse>(
      `/admin/pricing/variant-controls/${cardId}/${finish}/bounty`,
      { method: 'DELETE' },
    );
  }
  // MOCK: replica las guardas de identidad del contrato antes de ramificar en el store.
  const card = fx.mockCards.find((c) => c.id === cardId);
  if (!card) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'card not found' });
  if (!card.availableFinishes.includes(finish)) {
    throw new ApiClientError(422, {
      code: 'FINISH_NOT_AVAILABLE',
      message: 'finish not in availableFinishes',
    });
  }
  try {
    return await delay(fx.mockDeleteBounty(cardId, finish));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

// ---------- Master set en todas partes (v1.20) · admin vaults + ajustes ----------

export interface AdminVaultFilters {
  q?: string;
  page?: number;
  pageSize?: number;
  sort?: AdminVaultSort;
}

/**
 * Lista de clientes CON bóveda (contrato §M1 v1.20 · GET /admin/vaults, `vault_operator+`).
 * Valuación con la MISMA base del portafolio (§3); sort default `value_desc`.
 */
export async function getAdminVaults(filters: AdminVaultFilters = {}): Promise<AdminVaultListResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminVaultListResponse>('/admin/vaults', {
      query: { q: filters.q, page: filters.page, pageSize: filters.pageSize, sort: filters.sort },
    });
  }
  return delay(fx.mockAdminVaults(filters));
}

/**
 * Vista (ii): índice master set de la bóveda de UN cliente (contrato §M1 v1.20 ·
 * GET /admin/vaults/:userId/master-sets, `vault_operator+`). Mismo shape que el índice M1
 * con scope="user_vault" y owner CON email. Solo sets con ≥1 pieza del cliente.
 */
export async function getAdminVaultMasterSets(
  userId: string,
  filters: MasterSetIndexFilters = {},
): Promise<MasterSetIndexResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<MasterSetIndexResponse>(`/admin/vaults/${userId}/master-sets`, {
      query: { q: filters.q, page: filters.page, pageSize: filters.pageSize, sort: filters.sort },
    });
  }
  try {
    return await delay(
      fx.mockMasterSetIndex(filters, {
        kind: 'user_vault',
        owner: fx.mockVaultOwnerOf(userId),
        holdings: fx.mockVaultHoldingsByUser[userId] ?? [],
      }),
    );
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * Vista (ii): binder de la bóveda del cliente (contrato §M1 v1.20 ·
 * GET /admin/vaults/:userId/master-sets/:setId). SIN `buyable` y SIN acciones: lectura pura
 * para soporte/operación.
 */
export async function getAdminVaultMasterSetBinder(
  userId: string,
  setId: string,
): Promise<MasterSetBinderResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<MasterSetBinderResponse>(`/admin/vaults/${userId}/master-sets/${setId}`);
  }
  try {
    return await delay(
      fx.mockMasterSetBinder(setId, {
        kind: 'user_vault',
        owner: fx.mockVaultOwnerOf(userId),
        holdings: fx.mockVaultHoldingsByUser[userId] ?? [],
      }),
    );
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * Ajuste de inventario por levantamiento físico desde la celda del binder M1 (contrato
 * §M1 v1.20.1 · POST /admin/inventory/adjustments, `vault_operator+`, auditado). Motivo
 * OBLIGATORIO (encontrada | perdida | danada | error_captura). Con `encontrada` el caller
 * DEBE mandar `batchKey` (idempotencia: mismo batchKey → replay de la respuesta guardada
 * con `idempotentReplay:true`, sin re-crear piezas); los otros motivos no lo llevan (su
 * replay cae en 422 ITEM_NOT_ADJUSTABLE). Respuesta v1.20.1: `adjustmentIds: string[]`
 * alineado 1:1 con `inventoryItemIds`/`folios` (sin el singular `adjustmentId`). NO hay
 * venta directa manual desde el binder: toda salida de venta pasa por órdenes (checkout/M3).
 */
export async function createInventoryAdjustment(
  payload: InventoryAdjustmentRequest,
): Promise<InventoryAdjustmentResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<InventoryAdjustmentResponse>('/admin/inventory/adjustments', {
      method: 'POST',
      body: payload,
    });
  }
  try {
    return await delay(fx.mockCreateAdjustment(payload));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * P-29 «baja rápida»: da de baja N piezas de UNA variante de un golpe (atajo simétrico al alta
 * rápida por lote). Consume `POST /admin/inventory/items/bulk-remove` (backend implementado). La
 * baja es ATÓMICA: o baja las `quantity` completas o ninguna (422 INSUFFICIENT_STOCK con
 * `{ available, requested }`); `reason` (enum) y `note` (texto libre no-vacío) son OBLIGATORIOS.
 * `batchKey?` (v1.35): idempotencia por intento — mismo batchKey tras un reintento → replay de la
 * respuesta guardada (`idempotentReplay:true`), cierra el «encogimiento fantasma». El front además
 * valida contra el conteo visible (barrera de UI).
 */
export async function bulkRemoveInventory(
  payload: BulkRemoveInventoryRequest,
): Promise<BulkRemoveInventoryResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<BulkRemoveInventoryResponse>('/admin/inventory/items/bulk-remove', {
      method: 'POST',
      body: payload,
    });
  }
  try {
    return await delay(fx.mockBulkRemove(payload));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * P-31 «Exportar a Excel»: descarga el .xlsx del inventario M1 con el filtro/set actual (si
 * aplica). Consume `GET /admin/inventory/export.xlsx` (backend implementado): binario xlsx con
 * `Content-Disposition: attachment; filename="inventario-YYYY-MM-DD.xlsx"`. Devuelve el Blob + el
 * `filename` sugerido (o null); el caller dispara la descarga usando ese nombre o el suyo propio.
 */
export interface InventoryExportFilters {
  setId?: string;
  status?: InventoryStatus;
  productType?: ProductType;
  finish?: Finish;
  q?: string;
}
export async function exportAdminInventoryXlsx(
  filters: InventoryExportFilters = {},
): Promise<BlobResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return requestBlob('/admin/inventory/export.xlsx', {
      query: {
        setId: filters.setId,
        status: filters.status,
        productType: filters.productType,
        finish: filters.finish,
        q: filters.q,
      },
    });
  }
  // MOCK: genera un Blob con el tipo MIME de xlsx para que el front ejercite la ruta blob →
  // descarga sin backend (el contenido NO es un xlsx válido: es demo). Sin Content-Disposition en
  // el mock ⇒ `filename: null` ⇒ el caller cae a su propio nombre.
  const rows = fx.mockInventory
    .filter((i) => (filters.setId ? i.card.setId === filters.setId : true))
    .filter((i) => (filters.status ? i.status === filters.status : true))
    .filter((i) => (filters.productType ? i.productType === filters.productType : true))
    .map((i) => `${i.folio}\t${i.card.name}\t${i.productType}\t${i.status}`);
  const body = ['folio\tcarta\ttipo\testado', ...rows].join('\n');
  return delay(
    {
      blob: new Blob([body], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      filename: null,
    },
    150,
  );
}

export async function getLocations(): Promise<VaultLocationDTO[]> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<{ data: VaultLocationDTO[] }>('/admin/locations');
    return res.data;
  }
  return delay(fx.mockLocations);
}

export interface CreateLocationInput {
  zone: VaultZone;
  box: string;
  row: string;
  slot: string;
}

/**
 * Alta de ubicación de bóveda (contrato §M1 · POST /admin/locations,
 * req `{ zone, box, row, slot }`, `vault_operator+`). El backend deriva
 * `label = box-row-slot`. Ola 2: sin esto el dropdown de ubicación del alta
 * quedaba vacío en una BD limpia.
 */
export async function createLocation(input: CreateLocationInput): Promise<VaultLocationDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<VaultLocationDTO>('/admin/locations', { method: 'POST', body: input });
  }
  const created: VaultLocationDTO = {
    id: `loc-new-${fx.mockLocations.length + 1}`,
    ...input,
    label: `${input.box}-${input.row}-${input.slot}`,
    isActive: true,
    createdAt: new Date().toISOString(),
  };
  fx.mockLocations.push(created);
  return delay(created);
}

// MOCK: identidad legible del vendedor (AdminSellerRef, v1.18) para las filas de
// fixtures que solo traen userId. En rama real el join lo hace el backend.
const MOCK_SELLERS: Record<string, AdminSellerRef> = {
  'u-777': { id: 'u-777', name: 'Diana Olvera', email: 'diana.olvera@example.mx', phone: '5512345678' },
  'u-778': { id: 'u-778', name: 'Marco Peña', email: 'marco.pena@example.mx', phone: '+52 1 33 1234 5678' },
  'u-779': { id: 'u-779', name: 'Sofía Lara', email: 'sofia.lara@example.mx' },
};
function mockSellerFor(userId: string): AdminSellerRef {
  return MOCK_SELLERS[userId] ?? { id: userId, name: userId, email: `${userId}@example.mx` };
}

/**
 * Filtros server-side de la cola admin de buylist (contrato §M5 · GET /admin/buylist).
 * v1.25-buylist-orders-pagination: TODOS opcionales y ADITIVOS — omitirlos = comportamiento
 * de HOY. `status` acepta LISTA CSV (p. ej. `pagada,rechazada,abandonada` para la pestaña
 * «Cerradas»); `q` (folio/vendedor) sustituye el buscador client-side; `from`/`to` (createdAt),
 * `minCents`/`maxCents` (sobre `quotedTotalCents`). `pageSize` que pide el front = 25.
 */
export interface AdminBuylistFilters {
  /** v1.25: uno o varios `SellRequestStatus` en CSV (`IN (...)`); un solo valor = como HOY. */
  status?: string;
  /**
   * v1.51.8 (BL-18) — **la contraparte server-side de `isTerminal`**. `live=false` filtra los
   * terminales; `live=true`, todo lo que NO lo es.
   *
   * ⚠️ **Se implementa POR EXCLUSIÓN sobre el set terminal del backend** (criterio 129), así que
   * un estado nuevo entra a la vista **solo**. Es lo que permite que «Cerradas» deje de mandar un
   * CSV que **enumera** los cuatro terminales — la última copia de esa enumeración que quedaba
   * viva en el cliente después de retirarla de los otros cinco sitios.
   *
   * Se **intersecta** con `status` (no lo pisa); si se contradicen, el resultado es **vacío, no
   * un error**.
   */
  live?: boolean;
  userId?: string;
  q?: string;
  from?: string;
  to?: string;
  minCents?: number;
  maxCents?: number;
  page?: number;
  pageSize?: number;
  /**
   * 💰 rev BSD-1 (errata BSD-1.3 punto 4): solo las solicitudes cuya guía de ENTRADA tiene `labelAlert ≠ null` (clase L,
   * se intersecta con los demás). Solo `true` filtra; ausente ⇒ no viaja.
   */
  inboundLabelAlert?: boolean;
}

/**
 * Cola admin de buylist paginada (contrato §M5 · GET /admin/buylist → `{ data, page, pageSize,
 * total }`). v1.25: acepta el objeto de filtros y lo serializa a query string (los vacíos se
 * omiten en `apiRequest`). Sin args = página 1 con los defaults del server (comportamiento previo,
 * la vista solo consumía `.data`). El server ordena `createdAt desc` (NORMA v1.18); no re-ordenar.
 */
export async function getAdminBuylist(
  filters: AdminBuylistFilters = {},
): Promise<Paginated<AdminBuylistDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<AdminBuylistDTO>>('/admin/buylist', {
      query: {
        status: filters.status,
        // Mismo patrón que `guest`/`needsManual` en M3 (§M3): el booleano se serializa AQUÍ, no en
        // `api-client`, y `false` viaja como `live=false` en vez de omitirse — que es justo lo que
        // esta pestaña necesita pedir.
        live: filters.live === undefined ? undefined : String(filters.live),
        userId: filters.userId,
        q: filters.q,
        from: filters.from,
        to: filters.to,
        minCents: filters.minCents,
        maxCents: filters.maxCents,
        page: filters.page,
        pageSize: filters.pageSize,
        inboundLabelAlert: filters.inboundLabelAlert === true ? 'true' : undefined,
      },
    });
  }
  // MOCK: espeja los filtros server-side v1.25 en memoria.
  mockMesaVersion.mockMesaVersionSeed(fx.mockAdminBuylist);
  mockMesaAlza.mockMesaAlzaSeed(fx.mockAdminBuylist);
  let data = mockPatternAdminRows(
    fx.mockAdminBuylist.map((r) => mockCredit.adminRow(fx.mockAdminBuylistDTO({ ...r, seller: r.seller ?? mockSellerFor(r.userId) }))),
  );
  if (filters.status) {
    const set = new Set(filters.status.split(',').map((s) => s.trim()).filter(Boolean));
    data = data.filter((r) => set.has(r.status));
  }
  // MOCK: espeja `live` POR EXCLUSIÓN sobre `isTerminal` —el campo que el servidor falso acaba de
  // derivar—, no contra una lista de estados vivos. Se intersecta con `status`, igual que el real.
  if (filters.live !== undefined) data = data.filter((r) => r.isTerminal !== filters.live);
  if (filters.userId) data = data.filter((r) => r.userId === filters.userId);
  // MOCK: `?inboundLabelAlert=true` — el veredicto ya viene en la fila (`inboundShipment.labelAlert`), como en el real.
  if (filters.inboundLabelAlert === true) data = data.filter((r) => !!r.inboundShipment?.labelAlert);
  const q = filters.q?.trim().toLowerCase();
  if (q) {
    data = data.filter(
      (r) =>
        r.id.toLowerCase().includes(q) ||
        (r.seller?.name.toLowerCase().includes(q) ?? false) ||
        (r.seller?.email.toLowerCase().includes(q) ?? false),
    );
  }
  // Rango sobre createdAt (comparación por fecha YYYY-MM-DD; el backend real usa gte/lte ISO).
  if (filters.from) data = data.filter((r) => r.createdAt.slice(0, 10) >= filters.from!);
  if (filters.to) data = data.filter((r) => r.createdAt.slice(0, 10) <= filters.to!);
  // Rango sobre quotedTotalCents (contrato v1.25: NO approvedTotalCents — ver §M5).
  if (filters.minCents != null) data = data.filter((r) => r.quotedTotalCents >= filters.minCents!);
  if (filters.maxCents != null) data = data.filter((r) => r.quotedTotalCents <= filters.maxCents!);
  // El ORDEN (`createdAt desc`, NORMA v1.18) lo aplica el server; el mock respeta el orden de los
  // fixtures (no re-ordena) igual que antes de v1.25.
  return delay(paginate(data, filters));
}

// ---- Admin M5 · acciones de buylist (contrato §M5) ----
// MOCK: helpers en memoria para reflejar las transiciones en fixtures.
// ⚠️ Devuelven la FILA mutable en memoria, no el DTO: `isTerminal` lo pone la proyección
// (`fx.mockAdminBuylistDTO`) en el momento de responder, para que nunca contradiga al `status`
// que estas mismas ramas acaban de mover.
function mockFindBuylistRequest(id: string): fx.MockAdminBuylistRow {
  const req = fx.mockAdminBuylist.find((r) => r.id === id);
  if (!req) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Sell request not found' });
  return req;
}
function mockFindBuylistItem(itemId: string): { req: fx.MockAdminBuylistRow; item: SellItemDTO } {
  for (const req of fx.mockAdminBuylist) {
    const item = req.items.find((it) => it.id === itemId);
    if (item) return { req, item };
  }
  throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Sell request item not found' });
}

/**
 * **LA MESA DE DECISIÓN** (contrato §M5 · `GET /admin/buylist/:id/decision-table`, `vault_operator+`).
 *
 * Es la petición original del humano: *«el admin no debería decidir una compra sin saber cuánto de
 * eso ya tiene»*. Trae, por línea, qué pidió vender, cuánto se le cotizó, **el precio de la curva
 * VIGENTE AHORA**, los **cuatro sumandos** de la posición y una sugerencia legible; y, arriba, los
 * totales de la previsualización con **los veredictos ya resueltos por el servidor**
 * (`netBelowMinimum`, `requiresAuthorization`, `pickupAddressMissing`).
 *
 * ⚠️ **Nada de esto se recalcula en el cliente.** Los diales se editan sin redeploy: una constante
 * aquí quedaría desincronizada **en silencio**, y en una pantalla de dinero eso es un aviso que
 * aparece cuando no toca o que no aparece cuando sí.
 */
export async function getBuylistDecisionTable(id: string): Promise<BuylistDecisionTableDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<BuylistDecisionTableDTO>(`/admin/buylist/${id}/decision-table`);
  }
  try {
    return delay(fx.mockDecisionTable(id));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * **EMITIR (o PREPARAR) LA OFERTA** (contrato §M5 · `POST /admin/buylist/:id/offer`).
 *
 * ⚠️ **DOS DESENLACES DE ÉXITO, y la UI tiene que distinguirlos:** con el bruto **dentro** del tope
 * del operador (o siendo súper-admin) la oferta **SALE** —`offerState='sent'`, `status='ofertada'`,
 * **el correo se manda**—; **por encima** del tope queda **`pending_authorization`**, **`status`
 * sigue `cotizada`** y **el correo NO se manda**. Una oferta pendiente **no existe para el
 * vendedor**: la pantalla no puede sugerir lo contrario.
 *
 * ⚠️ **El código HTTP es dinámico** (`200` vs `202`) y **no se lee**: se lee `offerState`, que dice
 * el mismo hecho sin depender del transporte.
 *
 * ⚠️ **`lines` debe cubrir EXACTAMENTE los ítems** (ni faltar ni sobrar) ⇒ si no,
 * `422 OFFER_LINES_MISMATCH`. Sin eso, una línea olvidada saldría del correo **sin que nadie
 * hubiera decidido nada sobre ella**.
 *
 * ⚠️ **`overrideReason` es obligatorio ⇔ el monto DIFIERE del derivado** (delta ≠ 0, aunque sea un
 * centavo). Mandar **exactamente** el derivado **no es un override** y no pide motivo — el borde de
 * la igualdad está ratificado en el contrato (v1.51.12). *Lo auditable es la desviación, no la
 * pulsación.*
 */
export async function emitBuylistOffer(
  id: string,
  lines: BuylistOfferLineInput[],
): Promise<BuylistOfferResultDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<BuylistOfferResultDTO>(`/admin/buylist/${id}/offer`, {
      method: 'POST',
      body: { lines },
    });
  }
  try {
    return delay(fx.mockEmitOffer(id, lines));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * **CAPTURAR LA GUÍA** (contrato §M5 · `POST /admin/buylist/:id/guide`, D19/D21/D22).
 *
 * ⚠️ **NO mueve el estado.** La solicitud sigue `aceptada`. Lo único que hace es **congelar el
 * plazo de envío**, y el reloj arranca **con la entrega de la guía, no con la aceptación**: una
 * guía entregada dos días después de aceptar corre el vencimiento dos días. *Sería injusto correrle
 * el reloj al vendedor mientras espera una etiqueta que depende de nosotros.*
 *
 * ⚠️ **No hay integración con paquetería, y es alcance cerrado (D19):** sin compra automática, sin
 * tarifas, sin rastreo en vivo y **sin validar el número contra el transportista**. *El sistema
 * solo guarda y muestra.* El número es visible para **las dos partes**: al vendedor para usarlo, al
 * operador para conciliar al recibir.
 *
 * **Re-capturar corrige un typo** pero **no re-congela** una fecha ya comunicada (criterio 157).
 */
export async function captureBuylistGuide(
  id: string,
  input: { carrier: string; trackingNumber: string },
): Promise<BuylistGuideResultDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<BuylistGuideResultDTO>(`/admin/buylist/${id}/guide`, {
      method: 'POST',
      body: input,
    });
  }
  try {
    return delay(fx.mockCaptureGuide(id, input));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * **CONFIRMAR EL ENVÍO** (contrato §M5 · `POST /admin/buylist/:id/confirm-shipment`, D20).
 *
 * ⚠️ **Es lo ÚNICO que mueve a `en_transito`.** Ni comprar la guía, ni el «ya lo mandé» del
 * vendedor mueven este estado. Y **solo desde aquí** la línea empieza a sumar a la cifra de «en
 * camino» de la mesa de decisión de otras solicitudes.
 *
 * ⚠️ **`guideActualCostCents` es OPCIONAL y NO ENTRA JAMÁS en lo que se le deposita al vendedor**:
 * a él se le descuenta **la tarifa congelada que aceptó**, cueste lo que cueste la etiqueta real.
 * Es insumo **de reporte** (M7). *Escrito para que nadie «mejore» el pago con el costo real.*
 */
export async function confirmBuylistShipment(
  id: string,
  input: { guideActualCostCents?: number } = {},
): Promise<BuylistShipmentConfirmResultDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<BuylistShipmentConfirmResultDTO>(`/admin/buylist/${id}/confirm-shipment`, {
      method: 'POST',
      body: input,
    });
  }
  try {
    return delay(fx.mockConfirmShipment(id, input));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * **AUTORIZAR una oferta preparada** (`POST /admin/buylist/:id/offer/authorize`, **`super_admin`**).
 * ⚠️ **No acepta líneas ni montos: autoriza LO GUARDADO.** Aceptar cambios aquí convertiría la
 * autorización en una segunda edición y el «quién preparó / quién autorizó» dejaría de significar
 * nada. Al autorizar **sale el correo** y el plazo del vendedor **se congela en ese instante**.
 */
export async function authorizeBuylistOffer(id: string): Promise<BuylistOfferResultDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<BuylistOfferResultDTO>(`/admin/buylist/${id}/offer/authorize`, {
      method: 'POST',
      body: {},
    });
  }
  try {
    return delay(fx.mockAuthorizeOffer(id));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * **MARCAR LA GUÍA COMO CANCELADA** (`POST /admin/buylist/:id/guide/cancellation-done`, D22).
 *
 * ⚠️ **Es la ÚNICA salida de la cola «guías por cancelar»** (criterio 139): esa cola **no
 * desaparece sola**. Sin esta llamada, la fila se queda ahí para siempre — y las dos mitades de
 * D22 van juntas: *una etiqueta comprada y olvidada es dinero tirado que nadie ve*.
 *
 * `guideActualCostCents` es **el único momento en que se conoce el costo final de una etiqueta
 * cancelada** (`0` si la paquetería la reembolsó). Misma frontera money-safe: **no toca lo que se
 * le deposita al vendedor**.
 */
export async function markBuylistGuideCancellationDone(
  id: string,
  input: { note?: string; guideActualCostCents?: number } = {},
): Promise<{ sellRequestId: string; guideCancellationDoneAt: string }> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest(`/admin/buylist/${id}/guide/cancellation-done`, {
      method: 'POST',
      body: input,
    });
  }
  try {
    return delay(fx.mockGuideCancellationDone(id, input));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** Cola «ofertas por autorizar» (`GET /admin/buylist/offers/pending-authorization`). */
export async function getPendingOfferAuthorizations(): Promise<
  Paginated<PendingOfferAuthorizationRowDTO>
> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<PendingOfferAuthorizationRowDTO>>(
      '/admin/buylist/offers/pending-authorization',
    );
  }
  return delay(fx.mockPendingOfferAuthorizations());
}

/** Cola «por confirmar envío» (`GET /admin/buylist/pending-shipment-confirmation`). */
export async function getPendingShipmentConfirmations(): Promise<
  Paginated<PendingShipmentConfirmationRowDTO>
> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<PendingShipmentConfirmationRowDTO>>(
      '/admin/buylist/pending-shipment-confirmation',
    );
  }
  return delay(fx.mockPendingShipmentConfirmations());
}

/** Cola «guías por cancelar» (`GET /admin/buylist/guides/pending-cancellation`). */
export async function getPendingGuideCancellations(): Promise<
  Paginated<PendingGuideCancellationRowDTO>
> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<PendingGuideCancellationRowDTO>>(
      '/admin/buylist/guides/pending-cancellation',
    );
  }
  return delay(fx.mockPendingGuideCancellations());
}

/** Cola «vendedores con solicitudes vivas» (`GET /admin/buylist/live-sellers`, D12). */
export async function getLiveSellers(): Promise<Paginated<LiveSellerRowDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<LiveSellerRowDTO>>('/admin/buylist/live-sellers');
  }
  return delay(fx.mockLiveSellers());
}

/**
 * Cola «listas para publicar» (`GET /admin/inventory/pending-publish`, fase 8).
 * ⚠️ **Es la RED del disparo de auto-publicación**: la publicación se intenta best-effort en tres
 * momentos, y **un disparo perdido deja la pieza EN ESTA COLA** en vez de invisible. Por eso la
 * cola no se estrecha ni se «optimiza».
 */
export async function getPendingPublish(
  params: { productType?: ProductType } = {},
): Promise<Paginated<PendingPublishRowDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<PendingPublishRowDTO>>('/admin/inventory/pending-publish', {
      // §diseño §iii · el endpoint ya acepta `?productType=` (contrato §M1): M11 filtra a `sealed`.
      // Omitido ⇒ la cola entera (comportamiento de M1, sin cambios).
      query: { productType: params.productType },
    });
  }
  const all = fx.mockPendingPublish();
  if (!params.productType) return delay(all);
  return delay({
    ...all,
    data: all.data.filter((r) => r.productType === params.productType),
    total: all.data.filter((r) => r.productType === params.productType).length,
  });
}

/**
 * MOCK §M5-S (v1.68) — **INVARIANTE S: `receive` y `verify` exigen el PASO CORRECTO.**
 * ```
 * receive : allowedFrom = { en_transito }   idempotentOn = recibida
 * verify  : allowedFrom = { recibida }      idempotentOn = verificacion
 * ```
 * Terminal o cerrada ⇒ `409 CONFLICT` `{ status, closedAt }` (§M5-T; **T gana**); otro estado vivo ⇒
 * `409 INVALID_TRANSITION` `{ verb, from, allowedFrom, idempotentOn }`. **Cero escritura** en ambos.
 * El llamador ya sabe que `status === idempotentOn` es un `200` sin re-sellar (`??=`).
 */
const MOCK_TRANSITIONS = {
  receive: { allowedFrom: ['en_transito'], idempotentOn: 'recibida' },
  verify: { allowedFrom: ['recibida'], idempotentOn: 'verificacion' },
} as const satisfies Record<string, { allowedFrom: readonly SellRequestStatus[]; idempotentOn: SellRequestStatus }>;

function mockAssertTransition(req: fx.MockAdminBuylistRow, verb: keyof typeof MOCK_TRANSITIONS): void {
  // La fila mock no modela `closedAt` (se sella junto con el estado terminal): `isTerminal` de la
  // proyección del servidor falso es el término T disponible aquí.
  const dto = fx.mockAdminBuylistDTO(req);
  if (dto.isTerminal) {
    throw new ApiClientError(409, {
      code: 'CONFLICT',
      message: 'Sell request is terminal or closed',
      details: { status: req.status, closedAt: null },
    });
  }
  const rule = MOCK_TRANSITIONS[verb];
  if (req.status === rule.idempotentOn || (rule.allowedFrom as readonly string[]).includes(req.status)) return;
  throw new ApiClientError(409, {
    code: 'INVALID_TRANSITION',
    message: `${verb} is not allowed from ${req.status}`,
    details: { verb, from: req.status, allowedFrom: [...rule.allowedFrom], idempotentOn: rule.idempotentOn },
  });
}

/** Marca recepción física de la solicitud → `recibida` (contrato POST /admin/buylist/:id/receive). */
export async function receiveBuylistRequest(id: string, opts?: { inPerson?: boolean; idChecked?: boolean }): Promise<AdminBuylistDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    // §BUYLIST-PERSONA §1.6: en una solicitud marcada «en persona» el cuerpo suma `receivedVia` e `idChecked` (INE cotejada;
    // sin ella el servidor responde 422 `PERSONA_ID_CHECK_REQUIRED`). Sin `opts`, el cuerpo de siempre.
    const body = opts?.inPerson ? { receivedVia: 'in_person', idChecked: opts.idChecked === true } : {};
    return apiRequest<AdminBuylistDTO>(`/admin/buylist/${id}/receive`, { method: 'POST', body });
  }
  const req = mockFindBuylistRequest(id);
  mockAssertTransition(req, 'receive');
  req.status = 'recibida';
  // ⚠️ v1.57 (§M5-P): `receive` es el ÚNICO escritor de `receivedAt` —uno de los términos
  // escalares de `isPayable`, §M5-V.0— y **sella una sola vez**: el re-sellado no es cosmético (mueve el reloj del
  // abandono a 30 días y el `max(...)` de la purga del INE), así que la rama mock es idempotente
  // igual que el `where` del backend (`[field]: null`).
  req.receivedAt ??= new Date().toISOString();
  for (const it of req.items) {
    if (it.itemStatus === 'cotizada' || it.itemStatus === 'precio_pendiente') it.itemStatus = 'recibida';
  }
  return delay(fx.mockAdminBuylistDTO({ ...req }));
}

/** Inicia/registra la verificación → `verificacion` (contrato POST /admin/buylist/:id/verify). */
export async function verifyBuylistRequest(id: string): Promise<AdminBuylistDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminBuylistDTO>(`/admin/buylist/${id}/verify`, { method: 'POST', body: {} });
  }
  const req = mockFindBuylistRequest(id);
  mockAssertTransition(req, 'verify');
  req.status = 'verificacion';
  // v1.51.8: el backend sella `verifiedAt` AQUÍ, y es **uno de los términos escalares** de
  // `isPayable` (§M5-V.0 — el otro hecho de la misma pareja es `receivedAt`, que sella `receive`).
  // Sin esta línea el servidor falso dejaría toda solicitud como no-pagable para siempre.
  //
  // ⛔ **Aquí NO se escribe cuántos términos son.** La cuenta vive en §M5-V.0 y ya caducó dos
  // veces en esta misma línea (v1.57 y v1.61); lo que la vigila es `payability-contract.test.ts`.
  //
  // ⚠️ **Y `verify` NO sella `receivedAt`, ni siquiera «porque ya viene de recibir».** Ése es
  // exactamente el eje 2 de `BL-35`: `verify` es llamable desde cualquier estado vivo, así que
  // dejarle sellar la recepción volvería pagable una solicitud cuya carta nunca llegó. *«Recibir»
  // es un acto declarativo con actor y bitácora, no un efecto lateral de verificar.*
  req.verifiedAt ??= new Date().toISOString();
  for (const it of req.items) if (it.itemStatus === 'recibida') it.itemStatus = 'verificacion';
  return delay(fx.mockAdminBuylistDTO({ ...req }));
}

/**
 * Cierre EXPLÍCITO de una solicitud a `rechazada` (contrato §M5 · POST /admin/buylist/:id/reject,
 * v1.24-buylist-request-reject). Botón «Rechazar solicitud» de M5: cierra el hueco de estado a
 * nivel solicitud (bug P-4) para las solicitudes ya atoradas en `verificacion` cuyos ítems fueron
 * rechazados antes del fix. Semántica SEGURA y mínima: `reason` es OPCIONAL (0–500, motivo interno
 * al AuditLog, NO PII, sin correo); NO mueve dinero ni reevalúa montos.
 *  - Guard de precondición: cierra SÓLO si TODOS los ítems ya son `rechazada`; si queda algún ítem
 *    vivo → `422 REQUEST_HAS_NON_REJECTED_ITEMS` (`details.nonRejectedItemStatuses`).
 *  - Idempotente: solicitud ya `rechazada` → `200` con el estado actual (no re-sella).
 *  - Otro estado terminal (`pagada`/`abandonada`) → `409 CONFLICT` (no pisa terminal).
 *
 * Retorno (hallazgo QA de P-4): la Res 200 es la SOLICITUD actualizada, «mismo shape que
 * `GET /admin/buylist/:id`» (contrato §M5) — el DETALLE admin con `id`/`userId`/`seller`/`status`/
 * `items` con sus campos de rechazo. En este front ese detalle SE MODELA con `AdminBuylistDTO`; NO
 * con el DTO de CLIENTE `SellRequestDTO` (`sellRequestId`/`ineRequired`, sin `seller`), que sería
 * incorrecto para un endpoint de back-office. Por eso el tipo correcto del detalle es `AdminBuylistDTO`.
 *
 * ⚠️ **CORRECCIÓN 2026-09-06 (medida, techlead).** Este bloque afirmaba que ése es «idéntico shape
 * que devuelven `receive`/`verify`/`paySpei`». **No lo es hoy:** los tres responden desde un
 * `findUnique` **sin `include`**, o sea **sin `items`, sin `seller` y sin `pickupAddress`**; el que
 * sí cumple es este `reject`, que devuelve `adminGet(id)`. Su tipado `AdminBuylistDTO` se mantiene
 * **porque lo manda el contrato**, no porque se haya observado en la respuesta — quien está desviado
 * es el backend (deuda suya, D5). Ver `docs/FRONTEND_NOTES.md` §49.
 */
export async function rejectBuylistRequest(
  id: string,
  input: { reason?: string } = {},
): Promise<AdminBuylistDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminBuylistDTO>(`/admin/buylist/${id}/reject`, {
      method: 'POST',
      body: input.reason && input.reason.trim() !== '' ? { reason: input.reason.trim() } : {},
    });
  }
  const req = mockFindBuylistRequest(id);
  // Idempotencia: ya rechazada → no-op (200 con el estado actual).
  if (req.status === 'rechazada') return delay(fx.mockAdminBuylistDTO({ ...req }));
  // No pisar otros estados terminales (contrato: 409 CONFLICT).
  if (req.status === 'pagada' || req.status === 'abandonada') {
    throw new ApiClientError(409, {
      code: 'CONFLICT',
      message: 'Sell request is already in a terminal state',
      details: { status: req.status },
    });
  }
  // Guard de precondición (v1.82.3 §PNL.12.1 b): la Regla C — las `skip` NO cuentan. `details` lista solo los estados de
  // las líneas que cuentan; si no hay ninguna, los de todas (fail-closed). Las `skip` no se escriben.
  const counting = fx.mockCountingItems(req.items);
  const nonRejected = counting.length > 0 ? counting.filter((it) => it.itemStatus !== 'rechazada') : req.items;
  if (!fx.mockRuleC(req)) {
    throw new ApiClientError(422, {
      code: 'REQUEST_HAS_NON_REJECTED_ITEMS',
      message: 'The sell request still has non-rejected items',
      details: { nonRejectedItemStatuses: nonRejected.map((it) => it.itemStatus) },
    });
  }
  req.status = 'rechazada';
  return delay(fx.mockAdminBuylistDTO({ ...req }));
}

/** Cuerpo de los dos verbos con motivo interno opcional (0–500, va al `AuditLog`, ⛔ nunca al vendedor). */
function internalReasonBody(reason: string | undefined): { reason?: string } {
  const r = reason?.trim();
  return r ? { reason: r } : {};
}

/**
 * **«Declinar ahora»** (contrato §M5 · `POST /admin/buylist/:id/decline`, v1.51.3 D39; `vault_operator` y
 * `super_admin`). Cierra de inmediato una `cotizada` abierta: `status → expirada`, `expiredReason → no_offer`,
 * correo 4 al vendedor y anula la oferta `pending_authorization` viva. Fuera de `cotizada ∧ closedAt IS NULL`
 * ⇒ **`409 DECLINE_NOT_ALLOWED`** (`details: { status, offerState }`) — ⛔ sin `200` idempotente.
 */
export async function declineBuylistRequest(id: string, input: { reason?: string } = {}): Promise<AdminBuylistDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminBuylistDTO>(`/admin/buylist/${id}/decline`, {
      method: 'POST',
      body: internalReasonBody(input.reason),
    });
  }
  const req = mockFindBuylistRequest(id);
  if (req.status !== 'cotizada') {
    throw new ApiClientError(409, {
      code: 'DECLINE_NOT_ALLOWED',
      message: 'Sell request cannot be declined in its current state',
      details: { status: req.status, offerState: req.status === 'ofertada' ? 'sent' : null },
    });
  }
  req.status = 'expirada';
  req.expiredReason = 'no_offer';
  return delay(fx.mockAdminBuylistDTO({ ...req }));
}

/**
 * 💰 rev BSD-1 (§BSD.5) — **detalle admin de una solicitud** (`GET /admin/buylist/:id`, operador+). Es la única fuente de
 * `inboundLabelOptions` (por actor; la lista no lo trae) y de la ficha de una `aceptada` en M5.
 */
export async function getAdminBuylistRequest(id: string): Promise<AdminBuylistDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<AdminBuylistDTO>(`/admin/buylist/${id}`);
  const req = mockFindBuylistRequest(id);
  // MOCK: sin Skydropx en el servidor falso ⇒ `provider:'off'` (la ficha ofrece solo la captura a mano).
  return delay({
    ...fx.mockAdminBuylistDTO({ ...req, seller: req.seller ?? mockSellerFor(req.userId) }),
    inboundLabelOptions: req.inboundLabelOptions ?? { provider: 'off', purchase: 'disabled', canPurchase: false },
  });
}

/**
 * 💰 rev BSD-1 (§BSD.4.1) — **abrir (o recuperar) la guía de ENTRADA** (`POST /admin/buylist/:id/inbound-shipment`,
 * operador+, sin cuerpo, idempotente). Devuelve la fila de `ShipmentRequest` (`kind='buylist_inbound'`) que la ventana
 * «Capturar guía» abre con `GET /admin/shipments/:id`. ⛔ No gasta: la compra es `POST /admin/shipments/:id/label`.
 * Errores: `404 FEATURE_DISABLED`, `409 GUIDE_NOT_ALLOWED {status, reason}`, `409 SHIPMENT_ALREADY_LABELED
 * {labelSource:'manual'}`, `422 PICKUP_ADDRESS_MISSING`.
 */
export async function openBuylistInboundShipment(id: string): Promise<OpenInboundShipmentRes> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<OpenInboundShipmentRes>(`/admin/buylist/${id}/inbound-shipment`, { method: 'POST', body: {} });
  // MOCK: el servidor falso no tiene Skydropx (ver `getAdminBuylistRequest`).
  mockFindBuylistRequest(id);
  throw new ApiClientError(404, { code: 'FEATURE_DISABLED', message: 'Skydropx is off (mock)' });
}

/**
 * 💰 rev BSD-1 (§BSD.6) — **«Declinar» en «Aceptada»** (`POST /admin/buylist/:id/decline-accepted`, operador+). `reason`
 * OBLIGATORIO (3–500 tras `trim`, interno: va a la bitácora, ⛔ nunca al vendedor). ⇒ `expirada` + `not_continued` y
 * correo BSD-M1. ⛔ Sin `200` idempotente (segundo intento ⇒ `409 DECLINE_NOT_ALLOWED {status, reason}`). ⛔ Esta
 * función NO reintenta: ante `5xx`/red la pantalla RELEE la solicitud (§BSD-UX.6b).
 */
export async function declineAcceptedBuylistRequest(id: string, input: { reason: string }): Promise<AdminBuylistDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminBuylistDTO>(`/admin/buylist/${id}/decline-accepted`, { method: 'POST', body: { reason: input.reason.trim() } });
  }
  const req = mockFindBuylistRequest(id);
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 500) {
    throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'reason', details: { field: 'reason' } });
  }
  if (req.status !== 'aceptada' || req.sellerShippedDeclaredAt) {
    throw new ApiClientError(409, {
      code: 'DECLINE_NOT_ALLOWED',
      message: 'Sell request cannot be declined in its current state',
      details: { status: req.status, reason: req.status !== 'aceptada' ? 'status' : 'seller_declared_shipped' },
    });
  }
  req.status = 'expirada';
  req.expiredReason = 'not_continued';
  return delay(fx.mockAdminBuylistDTO({ ...req }));
}

/**
 * **Cancelar la oferta** (contrato §M5 · `POST /admin/buylist/:id/offer/cancel`, criterio 145). La única vía para
 * corregir una oferta ya emitida: la solicitud **vuelve a `cotizada`** (correo 3 al vendedor si la oferta había
 * salido; D38 repone el reloj de emisión). Sin oferta viva o ya `aceptada` ⇒ **`409 OFFER_NOT_CANCELLABLE`**.
 */
export async function cancelBuylistOffer(id: string, input: { reason?: string } = {}): Promise<AdminBuylistDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminBuylistDTO>(`/admin/buylist/${id}/offer/cancel`, {
      method: 'POST',
      body: internalReasonBody(input.reason),
    });
  }
  const req = mockFindBuylistRequest(id);
  if (req.status !== 'ofertada') {
    throw new ApiClientError(409, {
      code: 'OFFER_NOT_CANCELLABLE',
      message: 'There is no live offer to cancel',
      details: { status: req.status },
    });
  }
  // `offerSentAt` sigue sellado: una oferta cancelada lo conserva (contrato §M5-V, V-b).
  req.status = 'cotizada';
  return delay(fx.mockAdminBuylistDTO({ ...req }));
}

/** Plazos del ítem rechazado en la rama MOCK (espeja las constantes 7d/30d del backend). */
const DAY_MS = 24 * 3600 * 1000;
function mockRejectDeadlines(rejectedAtIso: string): {
  returnDeadlineAt: string;
  abandonDeadlineAt: string;
} {
  const t0 = new Date(rejectedAtIso).getTime();
  return {
    returnDeadlineAt: new Date(t0 + 7 * DAY_MS).toISOString(),
    abandonDeadlineAt: new Date(t0 + 30 * DAY_MS).toISOString(),
  };
}

/**
 * Cherry-pick por carta (contrato PATCH /admin/buylist/items/:itemId/decision).
 * `adjust` exige `approvedPriceCents`; el backend valida el tope B-4/AML y puede responder
 * 422 APPROVED_PRICE_CAP_EXCEEDED (se muestra el mensaje real al operador).
 * v1.18-buylist-rejects: `reject` exige `reason` (3–500 chars → 400 VALIDATION_ERROR si
 * falta); fija rejectedAt y anula approvedPriceCents (el backend recomputa el total
 * excluyendo rechazadas — la UI nunca suma dinero, SEC-A1).
 */
export async function decideBuylistItem(
  itemId: string,
  input: BuylistItemDecisionInput,
): Promise<SellItemDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SellItemDTO>(`/admin/buylist/items/${itemId}/decision`, {
      method: 'PATCH',
      body: input,
    });
  }
  const { req, item } = mockFindBuylistItem(itemId);
  // Espeja el peldaño de §PNL.10.2 (E-2, v1.82.1): carta ya inventario o ya pagada ⇒ `409 CONFLICT {reason:'ITEM_FINAL'}`,
  // cero escrituras, para los TRES verbos.
  if (item.itemStatus === 'convertida_inventario' || item.itemStatus === 'pagada') {
    throw new ApiClientError(409, {
      code: 'CONFLICT',
      message: 'Sell request item is final',
      details: { itemId, itemStatus: item.itemStatus, reason: 'ITEM_FINAL' },
    });
  }
  const next: Record<BuylistItemDecisionInput['decision'], SellItemStatus> = {
    approve: 'aprobada',
    adjust: 'ajustada',
    reject: 'rechazada',
  };
  if (input.decision === 'reject') {
    // Espeja la validación del backend (400 VALIDATION_ERROR, contrato §M5).
    // §BUYLIST-FLUJO F2b: `reasonCode` OBLIGATORIO (400 `field:'reasonCode'`); `other` exige `reason` 3–500.
    if (!input.reasonCode) {
      throw new ApiClientError(400, {
        code: 'VALIDATION_ERROR',
        message: 'reasonCode is required for reject',
        details: { field: 'reasonCode' },
      });
    }
    const reason = input.reason?.trim() ?? '';
    if (input.reasonCode === 'other' && (reason.length < 3 || reason.length > 500)) {
      throw new ApiClientError(400, {
        code: 'VALIDATION_ERROR',
        message: 'reason is required for reject (3-500 chars)',
        details: { field: 'reason' },
      });
    }
    if (input.reasonCode === 'not_received' && req.status !== 'recibida' && req.status !== 'verificacion') {
      throw new ApiClientError(422, { code: 'REQUEST_NOT_RECEIVED', message: 'Request not received yet' });
    }
    const rejectedAt = new Date().toISOString();
    mockCancelPendingRevision(item); // anexo §3.2: rechazar con baja pendiente la RETIRA, sin 409
    item.rejectionCode = input.reasonCode;
    item.itemStatus = 'rechazada';
    item.approvedPriceCents = undefined; // invariante: fuera del total aprobado
    item.rejectionReason = reason || null;
    item.rejectedAt = rejectedAt;
    const deadlines = mockRejectDeadlines(rejectedAt);
    item.returnDeadlineAt = deadlines.returnDeadlineAt;
    item.abandonDeadlineAt = deadlines.abandonDeadlineAt;
    item.pickup =
      input.reasonCode === 'not_received'
        ? null
        : { method: null, chosenAt: null, doneAt: null, ...deadlines };
    return delay({ ...item });
  }
  const alza = mockMesaAlza.mockMesaAlzaDecide(req, item, input, fx.mockProjectedNetCents);
  if (alza) return delay(alza);
  const mesa = mockMesaVersion.mockMesaVersionDecide(item, input);
  if (mesa) return delay(mesa);
  const hadPendingBaja = item.revision?.state === 'pending';
  // §BUYLIST-ES F3 (§4.1; servidor FALSO, ADITIVO): `receivedLanguage` ≠ declarado ⇒ la versión se fija UNA vez y paga según §4.
  // EN→ES (vale menos): propuesta de baja a la oferta española del mock; ES→EN (vale más): se paga lo ofertado en inglés (≤ referencia);
  // sin mercado ⇒ `422 VERSION_PRICE_UNAVAILABLE`. El mock reparte cifras de demostración; los montos reales los fija el servidor.
  if (input.decision === 'approve' && input.receivedLanguage && !item.receivedVersionSet) {
    const declared = item.language === 'es' ? 'es' : 'en';
    if (input.receivedLanguage !== declared) {
      if (item.marketMxnCents == null) {
        throw new ApiClientError(422, { code: 'VERSION_PRICE_UNAVAILABLE', message: 'No price for the received version' });
      }
      const penalty = Math.round(item.marketMxnCents * 0.15);
      const adjusted = item.marketMxnCents - penalty;
      const offer = Math.min(Math.round(adjusted * 0.5), item.quotedPriceCents ?? Number.MAX_SAFE_INTEGER);
      item.receivedLanguage = input.receivedLanguage;
      item.receivedVersionSet = true;
      if (input.receivedLanguage === 'es') {
        item.receivedBreakdown = {
          marketMxnCents: item.marketMxnCents,
          languagePenalty: { pct: 15, cents: -penalty },
          adjustedMarketCents: adjusted,
          curveBp: 5000,
          curveOfferCents: offer,
          cap: null,
          source: 'received',
          finalOfferCents: offer,
        };
        item.revision = {
          state: 'pending',
          proposedCents: offer,
          previousCents: item.offeredPriceCents ?? item.quotedPriceCents ?? null,
          reasonCode: 'version_mismatch',
          note: null,
          proposedAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
          respondedAt: null,
        };
        item.itemStatus = 'ajustada'; // la baja NO aprueba: decide el vendedor
        return delay({ ...item });
      }
      item.receivedBreakdown = {
        marketMxnCents: item.marketMxnCents,
        languagePenalty: null,
        adjustedMarketCents: item.marketMxnCents,
        curveBp: null,
        curveOfferCents: null,
        cap: null,
        source: 'received',
        finalOfferCents: item.offeredPriceCents ?? item.quotedPriceCents ?? null,
      };
    } else item.receivedVersionSet = true;
  }
  if (input.decision === 'approve') mockCancelPendingRevision(item); // aprobar = retirar la baja y pagar lo pactado
  item.itemStatus = next[input.decision];
  item.approvedPriceCents =
    input.approvedPriceCents ?? (hadPendingBaja ? (item.offeredPriceCents ?? item.quotedPriceCents ?? 0) : (item.quotedPriceCents ?? 0));
  // Espeja el recálculo del total aprobado del backend: sin él el servidor falso nunca volvía pagable lo decidido aquí.
  req.approvedTotalCents = req.items.reduce((sum, i) => sum + (i.itemStatus === 'rechazada' ? 0 : (i.approvedPriceCents ?? 0)), 0);
  return delay({ ...item });
}

/** Servidor FALSO (anexo §3.2): la decisión del dueño sobre una carta con baja `pending` la deja `cancelled`. */
function mockCancelPendingRevision(item: SellItemDTO): void {
  if (item.revision?.state === 'pending') item.revision = { ...item.revision, state: 'cancelled', respondedAt: new Date().toISOString() };
}

/**
 * Rechazar VARIAS cartas de una solicitud en verificación con UN motivo y UN correo (contrato v1.82 §PNL.4 ·
 * `POST /admin/buylist/:id/reject-items`, operador+, ⛔ no es dinero saliente). Todo o nada. Respuestas: `200`
 * (la proyección de la decisión por carta), `422 ITEM_NOT_OFFERED { itemIds }`, `409 CONFLICT { itemIds }` (o
 * sin `itemIds` si la solicitud cerró), `409 INVALID_TRANSITION { from, allowedFrom }`, `404`, `400`.
 */
export async function rejectBuylistItems(
  requestId: string,
  body: RejectBuylistItemsRequest,
): Promise<RejectBuylistItemsResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<RejectBuylistItemsResponse>(`/admin/buylist/${requestId}/reject-items`, { method: 'POST', body });
  }
  // MOCK: espeja las guardas de §PNL.4 (en ese orden) sobre la solicitud en memoria.
  const req = fx.mockAdminBuylist.find((r) => r.id === requestId);
  if (!req) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Sell request not found' });
  const reason = body.reason?.trim() ?? '';
  // §BUYLIST-FLUJO (anexo §3.2): `reasonCode` OBLIGATORIO; `other` exige `reason` 3–500.
  if (!body.reasonCode) {
    throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'reasonCode required', details: { field: 'reasonCode' } });
  }
  if (body.reasonCode === 'other' && (reason.length < 3 || reason.length > 500)) {
    throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'reason 3-500', details: { field: 'reason' } });
  }
  if (new Set(body.itemIds).size !== body.itemIds.length) {
    throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'duplicates', details: { field: 'itemIds', rule: 'duplicates' } });
  }
  if (fx.mockAdminBuylistDTO(req).isTerminal) throw new ApiClientError(409, { code: 'CONFLICT', message: 'closed', details: { status: req.status } });
  if (req.status !== 'verificacion') {
    throw new ApiClientError(409, {
      code: 'INVALID_TRANSITION',
      message: 'not in verification',
      details: { verb: 'rejectItems', from: req.status, allowedFrom: ['verificacion'] },
    });
  }
  const items = body.itemIds.map((id) => req.items.find((it) => it.id === id));
  if (items.some((it) => !it)) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'item not in request' });
  const skip = items.filter((it) => it!.offerDecision === 'skip').map((it) => it!.id);
  if (skip.length > 0) throw new ApiClientError(422, { code: 'ITEM_NOT_OFFERED', message: 'not offered', details: { itemIds: skip } });
  const stuck = items.filter((it) => it!.itemStatus === 'rechazada' || it!.itemStatus === 'pagada' || it!.itemStatus === 'convertida_inventario').map((it) => it!.id);
  if (stuck.length > 0) throw new ApiClientError(409, { code: 'CONFLICT', message: 'not rejectable', details: { itemIds: stuck } });
  const rejectedAt = new Date().toISOString();
  const deadlines = mockRejectDeadlines(rejectedAt);
  for (const it of items) {
    mockCancelPendingRevision(it!);
    it!.rejectionCode = body.reasonCode;
    it!.pickup = body.reasonCode === 'not_received' ? null : { method: null, chosenAt: null, doneAt: null, ...deadlines };
    it!.itemStatus = 'rechazada';
    it!.approvedPriceCents = undefined;
    it!.rejectionReason = reason || null;
    it!.rejectedAt = rejectedAt;
    it!.returnDeadlineAt = deadlines.returnDeadlineAt;
    it!.abandonDeadlineAt = deadlines.abandonDeadlineAt;
  }
  // Auto-transición (§M5 «(1)»): si no queda ninguna carta de la compra sin rechazar, la solicitud se cierra sola.
  // v1.82.3 §PNL.12.1 a: la misma Regla C que `isRejectable` y `POST …/reject` (una copia en el servidor falso).
  const closed = fx.mockRuleC(req);
  if (closed) req.status = 'rechazada';
  return delay({ items: items.map((it) => ({ ...it! })), requestClosed: closed });
}

/**
 * Pestaña «Piezas rechazadas» de M5 (contrato §M5 · GET /admin/buylist/rejected-items,
 * v1.18-buylist-rejects). Listado paginado TRANSVERSAL (todas las solicitudes) de ítems
 * `itemStatus="rechazada"`, orden `rejectedAt` desc (legacy sin fecha al final); el
 * server deriva los plazos (+7d/+30d) y la UI solo deriva la FASE de now vs las fechas.
 */
export async function getAdminRejectedBuylistItems(
  params: PageParams & { userId?: string } = {},
): Promise<Paginated<RejectedSellItemDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<RejectedSellItemDTO>>('/admin/buylist/rejected-items', {
      query: { page: params.page, pageSize: params.pageSize, userId: params.userId },
    });
  }
  // MOCK: se derivan de los fixtures en memoria (los rechazos hechos en esta sesión
  // aparecen aquí), espejando la proyección RejectedSellItemDTO del backend.
  const rows: RejectedSellItemDTO[] = fx.mockAdminBuylist.flatMap((req) =>
    req.items
      // §BUYLIST-FLUJO F2b: «No llegó» no tiene qué recoger ⇒ no sale en esta cola.
      .filter((it) => it.itemStatus === 'rechazada' && it.rejectionCode !== 'not_received')
      .map((it) => ({
        id: it.id,
        rejectionCode: it.rejectionCode ?? null,
        pickup: it.pickup ?? null,
        sellRequestId: req.id,
        seller: req.seller ?? mockSellerFor(req.userId),
        card: it.card,
        productType: it.productType,
        finish: it.finish,
        quotedPriceCents: it.quotedPriceCents ?? undefined,
        reason: it.rejectionReason ?? null,
        rejectedAt: it.rejectedAt ?? null,
        returnDeadlineAt: it.returnDeadlineAt ?? null,
        abandonDeadlineAt: it.abandonDeadlineAt ?? null,
      })),
  );
  const filtered = params.userId ? rows.filter((r) => r.seller?.id === params.userId) : rows;
  // Orden del contrato: rejectedAt desc, legacy (null) al final.
  filtered.sort((a, b) => {
    if (!a.rejectedAt) return b.rejectedAt ? 1 : 0;
    if (!b.rejectedAt) return -1;
    return b.rejectedAt.localeCompare(a.rejectedAt);
  });
  return delay(paginate(filtered, params));
}

/**
 * Conversión a inventario en un clic (contrato POST /admin/buylist/items/:itemId/convert-to-inventory).
 * Solo un item `aprobada` es convertible (422 ITEM_NOT_APPROVED); idempotente si ya se convirtió.
 */
export async function convertBuylistItemToInventory(
  itemId: string,
): Promise<ConvertToInventoryResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<ConvertToInventoryResponse>(
      `/admin/buylist/items/${itemId}/convert-to-inventory`,
      { method: 'POST', body: {} },
    );
  }
  const { item } = mockFindBuylistItem(itemId);
  if (item.itemStatus === 'convertida_inventario') {
    return delay({ inventoryItemId: item.inventoryItemId, alreadyConverted: true });
  }
  if (item.itemStatus !== 'aprobada') {
    throw new ApiClientError(422, {
      code: 'ITEM_NOT_APPROVED',
      message: 'Only an approved sell item can be converted to sellable inventory',
    });
  }
  const seq = String(fx.mockInventory.length + 20).padStart(6, '0');
  item.itemStatus = 'convertida_inventario';
  item.inventoryItemId = `inv-new-${seq}`;
  return delay({ inventoryItemId: item.inventoryItemId, folio: `INV-${seq}` });
}

/**
 * Reveal ON-DEMAND de la CLABE completa (contrato GET /admin/buylist/:id/reveal-clabe,
 * `super_admin`, money-out, AUDITADO). La CLABE en claro NO debe persistirse en estado
 * global ni cachearse (usar mutation, no query): se muestra solo al pedirla.
 */
export async function revealBuylistClabe(id: string): Promise<RevealClabeResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<RevealClabeResponse>(`/admin/buylist/${id}/reveal-clabe`);
  }
  mockFindBuylistRequest(id);
  return delay({ sellRequestId: id, clabe: '002010077777777771', holderName: mockFindBuylistRequest(id).seller?.name ?? 'Ash Ketchum' });
}

/**
 * Registra el pago SPEI manual → `pagada` (contrato POST /admin/buylist/:id/pay-spei,
 * `super_admin`, money-out, Idempotency-Key). Precondición backend: aprobada + verificada.
 */
export async function paySpeiBuylist(
  id: string,
  speiReference: string,
  /**
   * §BUYLIST-FLUJO F1-1 (seguridad): el neto que la pantalla MOSTRÓ (`payout.netCents`). Difiere del que sellaría el
   * servidor ⇒ `409 PAYOUT_CHANGED` sin efectos. La UI lo manda SIEMPRE; opcional solo para llamadores heredados.
   */
  expectedNetCents?: number,
): Promise<AdminBuylistDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminBuylistDTO>(`/admin/buylist/${id}/pay-spei`, {
      method: 'POST',
      body: expectedNetCents == null ? { speiReference } : { speiReference, expectedNetCents },
      // Clave estable por solicitud: un reintento del mismo pago no duplica el asiento.
      headers: { 'Idempotency-Key': `pay-spei-${id}` },
    });
  }
  const req = mockFindBuylistRequest(id);
  if (expectedNetCents != null) {
    const current = fx.mockAdminBuylistDTO(req).payout?.netCents;
    if (current != null && current !== expectedNetCents) {
      throw new ApiClientError(409, {
        code: 'PAYOUT_CHANGED',
        message: 'The amount to deposit changed',
        details: { expectedNetCents, currentNetCents: current },
      });
    }
  }
  // MOCK · §M5-V.0 (v1.61): la precondición son **CINCO** términos y se pregunta por la MISMA vía
  // que el DTO (`isPayable`), no por una tercera lista de estados. Por eso esta guarda **ha
  // heredado el tercero (v1.57) y los dos de v1.61 sin tocarse**: es la propiedad que hace que
  // «tres lectores, una regla» sea verificable y no una intención.
  //
  // ⚠️ **LA ESCALERA ES NORMATIVA** (§M5-V.6): `ITEMS_NOT_DECIDED` va **ARRIBA** de la genérica
  // aunque V-a también falle, y no es cosmética — cuando faltan veredictos, **decidirlos es el
  // acto que satisface los dos términos**; el mensaje genérico mandaría al operador a revisar el
  // estado y la recepción, que están bien, en vez de a la pantalla donde está el trabajo.
  // §BUYLIST-FLUJO F2c: una baja pendiente bloquea el pago ANTES de `ITEMS_NOT_DECIDED` (anexo §2).
  const pendingRevisionIds = req.items.filter((it) => it.revision?.state === 'pending').map((it) => it.id);
  if (pendingRevisionIds.length > 0) {
    throw new ApiClientError(409, { code: 'REVISION_PENDING', message: 'A price revision is waiting for the seller', details: { itemIds: pendingRevisionIds } });
  }
  const pendingDecisionItemIds = fx.mockPendingDecisionItemIds(req);
  if (req.offerSentAt != null && pendingDecisionItemIds.length > 0) {
    throw new ApiClientError(422, {
      code: 'ITEMS_NOT_DECIDED',
      message: 'Payment requires a verification verdict on every purchased line',
      details: { sellRequestId: id, pendingDecisionItemIds },
    });
  }
  if (!fx.mockAdminBuylistDTO(req).isPayable) {
    throw new ApiClientError(422, {
      code: 'VALIDATION_ERROR',
      message: 'Payment allowed only after receipt/verification and approval',
    });
  }
  req.status = 'pagada';
  for (const it of req.items) if (it.itemStatus === 'aprobada') it.itemStatus = 'pagada';
  return delay(fx.mockAdminBuylistDTO({ ...req }));
}

/**
 * Filtros server-side de la cola admin de órdenes (contrato §M3 · GET /admin/orders).
 * v1.25-buylist-orders-pagination: en paridad con buylist. `q` (folio `orderNumber` /
 * comprador — HOY NO existía buscador en M3), `from`/`to` (createdAt), `minCents`/`maxCents`
 * (sobre `totalCents`, total canónico). `status`, `userId`, `guest`, `needsManual` ya existían.
 * `pageSize` que pide el front = 25.
 */
export interface AdminOrdersFilters {
  status?: string;
  userId?: string;
  q?: string;
  from?: string;
  to?: string;
  minCents?: number;
  maxCents?: number;
  guest?: boolean;
  needsManual?: boolean;
  /**
   * 💰 v1.80.8.6 (§M4-SHIP.18.12 (7)): «Reembolso por revisar». Clase L, UN solo valor; cualquier otro ⇒ `400`,
   * así que la pantalla nunca manda otro (`parseRefundReview`).
   */
  refundReview?: 'pending';
  /** §BOVEDA-COBRADA-SIN-PIEZAS: «Compra a bóveda» / «Envío a domicilio». */
  fulfillmentMode?: FulfillmentMode;
  /** §BOVEDA-COBRADA-SIN-PIEZAS: «Con cartas sin asignar». Solo se manda `true`. */
  mismatch?: boolean;
  /** §PEDIDOS-FALLIDOS (PF-5): clase E de C-EQ-1; vacío ⇒ sin filtro. Combinable con `status`. */
  failureReason?: OrderFailureReason;
  page?: number;
  pageSize?: number;
}

/**
 * Cola admin de órdenes paginada (contrato §M3 · GET /admin/orders → `{ data, page, pageSize,
 * total }`). v1.25: acepta el objeto de filtros y lo serializa a query string (vacíos omitidos).
 * Sin args = página 1 con defaults del server. Orden `createdAt desc` (recientes primero).
 */
export async function getAdminOrders(
  filters: AdminOrdersFilters = {},
): Promise<Paginated<AdminOrderDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<AdminOrderDTO>>('/admin/orders', {
      query: {
        status: filters.status,
        userId: filters.userId,
        q: filters.q,
        from: filters.from,
        to: filters.to,
        minCents: filters.minCents,
        maxCents: filters.maxCents,
        guest: filters.guest === undefined ? undefined : String(filters.guest),
        needsManual: filters.needsManual === undefined ? undefined : String(filters.needsManual),
        refundReview: filters.refundReview,
        fulfillmentMode: filters.fulfillmentMode,
        mismatch: filters.mismatch ? 'true' : undefined,
        failureReason: filters.failureReason,
        page: filters.page,
        pageSize: filters.pageSize,
      },
    });
  }
  // MOCK: espeja los filtros server-side v1.25 en memoria.
  let data = [...fx.mockAdminOrders];
  if (filters.status) {
    const set = new Set(filters.status.split(',').map((s) => s.trim()).filter(Boolean));
    data = data.filter((o) => set.has(o.status));
  }
  if (filters.userId) data = data.filter((o) => o.userId === filters.userId);
  const q = filters.q?.trim().toLowerCase();
  if (q) {
    // Fidelidad con el backend real (contrato §M3): `q` busca sobre `orderNumber` (parcial),
    // `guestEmail` (parcial), `userId` (EXACTO) y `user.name`/`user.email` (parcial) — NO un
    // `includes` sobre el UUID de usuario, que daba falsos verdes en tests de UI. El fixture usa
    // `id` como folio visible de la orden (análogo de `orderNumber`); los demás campos se leen de
    // forma defensiva por si el fixture/join los aporta.
    data = data.filter((o) => {
      const ord = o as AdminOrderDTO & {
        orderNumber?: string;
        guestEmail?: string | null;
        user?: { name?: string; email?: string } | null;
      };
      return (
        (ord.orderNumber ?? ord.id).toLowerCase().includes(q) ||
        (ord.guestEmail?.toLowerCase().includes(q) ?? false) ||
        ord.userId?.toLowerCase() === q ||
        (ord.user?.name?.toLowerCase().includes(q) ?? false) ||
        (ord.user?.email?.toLowerCase().includes(q) ?? false)
      );
    });
  }
  if (filters.from) data = data.filter((o) => o.createdAt.slice(0, 10) >= filters.from!);
  if (filters.to) data = data.filter((o) => o.createdAt.slice(0, 10) <= filters.to!);
  if (filters.minCents != null) data = data.filter((o) => o.totalCents >= filters.minCents!);
  if (filters.maxCents != null) data = data.filter((o) => o.totalCents <= filters.maxCents!);
  // El ORDEN (`createdAt desc`, recientes primero) lo aplica el server; el mock respeta el orden
  // de los fixtures (no re-ordena).
  // MOCK §M4-SHIP.10: cada fila gana `customer` y `refundedCents` (y su estado vivo) del servidor falso.
  // (`definedOnly`: una orden SIN origen en `m4-ship` no debe pisar su `status` con `undefined` — FRONTEND_NOTES §84.)
  let rows = data.map((o) => ({ ...o, ...definedOnly(m4ship.mockAdminOrderRowAdditions(o.id)) }) as AdminOrderDTO);
  // MOCK §M4-SHIP.18.12 (7): `?refundReview=pending` filtra por el predicado del servidor.
  if (filters.refundReview === 'pending') rows = rows.filter((o) => o.refundReviewPending === true);
  // MOCK §BOVEDA-COBRADA-SIN-PIEZAS: filtros de lectura `fulfillmentMode` y `mismatch`.
  if (filters.fulfillmentMode) rows = rows.filter((o) => o.fulfillmentMode === filters.fulfillmentMode);
  if (filters.mismatch) rows = rows.filter((o) => orderUnassignedCount(o) > 0);
  if (filters.failureReason) rows = rows.filter((o) => o.failureReason === filters.failureReason);
  return delay(paginate(rows, filters));
}

/**
 * Reembolso EXCEPCIONAL de una orden liquidada (contrato POST /admin/orders/:id/refund,
 * `super_admin`, money-out, Idempotency-Key). Política VENTAS FINALES: solo por error de
 * la plataforma; NO re-agrega el item al inventario. Err 403 MONEY_OUT_FORBIDDEN.
 */
export async function refundOrder(orderId: string, body: RefundOrderRequest): Promise<RefundOrderResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<RefundOrderResponse>(`/admin/orders/${orderId}/refund`, {
      method: 'POST',
      body,
      // Clave estable por orden: reintentos del mismo refund no duplican el movimiento. v1.80: el
      // backend la sigue aceptando y ya no la usa (la idempotencia es la llave del libro).
      headers: { 'Idempotency-Key': `refund-${orderId}` },
    });
  }
  const order = fx.mockAdminOrders.find((o) => o.id === orderId);
  if (!order) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Order not found' });
  // MOCK §M3 v1.80.4/.5: precondiciones de bóveda (`409 VAULT_PIECE_IN_PACKED_WITHDRAWAL`,
  // `422 REFUND_CONFIRMATION_REQUIRED`), el remanente y el reclamo al confirmar.
  try {
    const res = m4ship.mockRefundOrderTotal(orderId, body);
    order.status = 'refunded';
    return await delay(res);
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** Detalle M3 (`GET /admin/orders/:id`), v1.80: identidad, reembolsos, envíos y `vaultPieces` (§M4-SHIP.10/.18.6). */
export async function getAdminOrder(orderId: string): Promise<AdminOrderDetailDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<AdminOrderDetailDTO>(`/admin/orders/${orderId}`);
  // MOCK §DSC.6 (914): el pedido cobrado con código, en Ventas (fila «Código» y «Descuento (CÓDIGO)»).
  if (orderId === mockDsc.MOCK_DISCOUNTED_ORDER_ID) {
    const d = mockDiscountedOrderDetail();
    return delay<AdminOrderDetailDTO>({
      id: d.id,
      userId: 'u-777',
      orderNumber: d.orderNumber ?? null,
      status: d.status,
      breakdown: d.breakdown,
      cfdiStatus: d.cfdiStatus,
      fulfillmentMode: 'vault',
      isGuestOrder: false,
      customer: { userId: 'u-777', fullName: 'Ana Torres', email: 'ana@example.com' },
      refundedCents: 0,
      createdAt: d.createdAt,
      settledAt: d.settledAt ?? null,
      items: d.items.map(({ refund: _r, ...it }) => {
        void _r;
        return { ...it, refund: null, orderItemId: `oi-${d.id}-${it.inventoryItemId}`, deliveredRefund: { kind: 'not_refundable', reason: 'not_direct_ship' } };
      }),
      discount: d.discount,
    });
  }
  const order = fx.mockAdminOrders.find((o) => o.id === orderId);
  if (!order) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Order not found' });
  const additions = m4ship.mockAdminOrderDetailAdditions(orderId);
  const items: AdminOrderDetailDTO['items'] = fx.mockOrderDetail.items.map(({ refund: _r, ...it }) => {
    void _r;
    const done = mockDeliveredRefunds.get(`${orderId}:${it.inventoryItemId}`) ?? null;
    return {
      ...it,
      refund: done,
      orderItemId: `oi-${orderId}-${it.inventoryItemId}`,
      deliveredRefund: done ? null : mockDeliveredRefundOf(orderId, it.unitPriceCents),
    };
  });
  // v1.80.8.7 (A-1): `settledAt` SIEMPRE presente en el detalle (`null` ⇔ nunca liquidada).
  const settledAt = order.settledAt ?? (order.status === 'pending' || order.status === 'failed' ? null : order.createdAt);
  // ⛔ Proyección EXPLÍCITA a la forma del contrato (§11 `AdminOrderDetailDTO`), no `...order`: la fila del listado
  // trae `totalCents` en la raíz y el detalle real NO (vive en `breakdown`). Esparcir la fila hacía que el mock
  // pintara bien lo que producción pintaba «MX$NaN» (QA s5 IMPORTANTE-1).
  // MOCK §BOVEDA-COBRADA-SIN-PIEZAS: tres líneas — en su bóveda, repuesta (INV-X → INV-Y) y «requiere atención».
  const unassignedItems: AdminOrderDetailDTO['items'] =
    orderId === fx.MOCK_UNASSIGNED_ORDER_ID
      ? [
          { ...items![0]!, inventoryItemId: 'inv-9051', folio: 'INV-009051', fulfillmentState: 'assigned', remedy: { outcome: 'created', folio: 'INV-009051', operatorName: 'Operador Demo', at: '2026-12-10T16:30:00Z' }, deliveredRefund: null },
          { ...items![0]!, inventoryItemId: 'inv-9052', folio: 'INV-009052', fulfillmentState: 'replaced', replacedInventoryItemId: 'inv-9042', replacedFolio: 'INV-009042', deliveredRefund: null },
          { ...items![0]!, inventoryItemId: 'inv-9053', fulfillmentState: 'needs_attention', fulfillmentFailedAt: '2026-11-24T23:54:05Z', fulfillmentFailedReason: 'no_equivalent_copy', deliveredRefund: null },
        ]
      : undefined;
  const detail: AdminOrderDetailDTO = {
    id: orderId,
    userId: order.userId ?? null,
    orderNumber: order.orderNumber ?? null,
    status: order.status,
    breakdown: order.breakdown ?? fx.mockOrderDetail.breakdown,
    cfdiStatus: order.cfdiStatus,
    fulfillmentMode: order.fulfillmentMode,
    isGuestOrder: order.isGuestOrder,
    guestEmail: order.guestEmail,
    customer: order.customer,
    refundedCents: order.refundedCents,
    chargebackNeedsManual: order.chargebackNeedsManual,
    refundReviewPending: order.refundReviewPending,
    createdAt: order.createdAt,
    items: unassignedItems ?? items,
    ...definedOnly(additions),
    settledAt,
  };
  return delay(detail);
}

/**
 * MOCK (§PNL.2): `deliveredRefund` por línea. El importe real lo calcula el SERVIDOR (`A = P + floor(F×P/G)`); el mock
 * usa el precio de la línea para no reimplementar dinero en el cliente. Reembolsable ⇔ directo `settled` con algún
 * envío de la orden `entregado` (las filas de envío del propio mock, `m4ship`).
 */
const mockDeliveredRefunds = new Map<string, NonNullable<AdminOrderDetailDTO['items']>[number]['refund']>();
function mockDeliveredRefundOf(orderId: string, unitPriceCents: number): DeliveredRefundDTO {
  const row = fx.mockAdminOrders.find((o) => o.id === orderId);
  const add = m4ship.mockAdminOrderDetailAdditions(orderId);
  const mode = add.fulfillmentMode ?? row?.fulfillmentMode;
  const status = add.status ?? row?.status;
  if (mode !== 'direct_ship') return { kind: 'not_refundable', reason: 'not_direct_ship' };
  if (status !== 'settled') return { kind: 'not_refundable', reason: 'order_not_settled' };
  if (!(add.shipments ?? []).some((sh) => sh.status === 'entregado')) return { kind: 'not_refundable', reason: 'not_delivered' };
  return { kind: 'refundable', amountCents: unitPriceCents };
}

/**
 * 💰 `POST /admin/orders/:id/items/:orderItemId/refund-delivered` (contrato v1.82 §PNL.2, `@MoneyOut`). Reembolsa UNA
 * carta de un pedido directo ENTREGADO. El cuerpo lleva `expectedRefundCents` (la cifra que el súper-admin VIO) y
 * ⛔ nunca `amountCents`. Respuestas: `201 { refund }`, `409 REFUND_PREVIEW_STALE { refundCents }`,
 * `409 ITEM_REFUND_NOT_AVAILABLE { reason }`, `403 MONEY_OUT_FORBIDDEN`, `400 VALIDATION_ERROR { field }`, `409 CONFLICT`.
 */
export async function refundDeliveredItem(
  orderId: string,
  orderItemId: string,
  body: RefundDeliveredItemRequest,
): Promise<RefundDeliveredItemResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<RefundDeliveredItemResponse>(
      `/admin/orders/${orderId}/items/${orderItemId}/refund-delivered`,
      { method: 'POST', body, headers: { 'Idempotency-Key': `item-delivered:${orderItemId}` } },
    );
  }
  if (m4ship.mockCallerRole() !== 'super_admin') {
    throw new ApiClientError(403, { code: 'MONEY_OUT_FORBIDDEN', message: 'Super admin only' });
  }
  const order = fx.mockAdminOrders.find((o) => o.id === orderId);
  const prefix = `oi-${orderId}-`;
  const item = fx.mockOrderDetail.items.find((it) => `${prefix}${it.inventoryItemId}` === orderItemId);
  if (!order || !item) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Order item not found' });
  const key = `${orderId}:${item.inventoryItemId}`;
  if (mockDeliveredRefunds.has(key)) {
    throw new ApiClientError(409, { code: 'ITEM_REFUND_NOT_AVAILABLE', message: 'already refunded', details: { reason: 'already_refunded' } });
  }
  const view = mockDeliveredRefundOf(orderId, item.unitPriceCents);
  if (view.kind === 'not_refundable') {
    throw new ApiClientError(409, { code: 'ITEM_REFUND_NOT_AVAILABLE', message: 'not available', details: { reason: view.reason } });
  }
  if (body.expectedRefundCents !== view.amountCents) {
    throw new ApiClientError(409, { code: 'REFUND_PREVIEW_STALE', message: 'stale', details: { refundCents: view.amountCents } });
  }
  const now = new Date().toISOString();
  const refund = {
    id: `pr-del-${Math.floor(Math.random() * 9000 + 1000)}`,
    kind: 'item_delivered' as const,
    status: 'requested' as const,
    amountCents: view.amountCents,
    missingReason: null,
    deliveredReason: body.reason,
    requestedAt: now,
    requestedBy: { userId: 'u-admin', name: 'Admin', role: 'super_admin' as const },
    submittedAt: null,
    succeededAt: null,
    failedAt: null,
    failureCode: null,
  };
  mockDeliveredRefunds.set(key, refund);
  return delay({ refund });
}

/** MOCK: quita las claves `undefined` de un parcial antes de esparcirlo (no pisa lo que la fila sí sabe). */
function definedOnly<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/**
 * 💰 `POST /admin/orders/:id/shipped-refund-reason` (§M4-SHIP.18.12 (6), v1.80.8.6). `@MoneyOut` ⇒ el operador
 * recibe `403 MONEY_OUT_FORBIDDEN` auditado. Registro FINAL: `409 …ALREADY_SET {reason}` si ya hay otro motivo,
 * `409 …NOT_APPLICABLE` si el pedido no había salido. ⛔ No mueve dinero, cartas ni correos.
 */
export async function recordShippedRefundReason(
  orderId: string,
  body: RecordShippedRefundReasonRequest,
): Promise<RecordShippedRefundReasonResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<RecordShippedRefundReasonResponse>(`/admin/orders/${orderId}/shipped-refund-reason`, {
      method: 'POST',
      body,
    });
  }
  try {
    return await delay(m4ship.mockRecordShippedRefundReason(orderId, body));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** `POST /admin/orders/:id/chargeback-inventory` (§M3, operador+; v1.80.4: también `vault` `refunded`). */
export async function chargebackInventory(orderId: string, body: ChargebackInventoryRequest): Promise<ChargebackInventoryResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<ChargebackInventoryResponse>(`/admin/orders/${orderId}/chargeback-inventory`, { method: 'POST', body });
  }
  try {
    return await delay(m4ship.mockChargebackInventory(orderId, body));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** `POST /admin/orders/:id/reclaim-vault` (§M4-SHIP.18.10, SOLO super_admin; custodia, ⛔ no dinero). */
export async function reclaimVault(orderId: string, body: ReclaimVaultRequest): Promise<ReclaimVaultResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<ReclaimVaultResponse>(`/admin/orders/${orderId}/reclaim-vault`, { method: 'POST', body });
  }
  try {
    return await delay(m4ship.mockReclaimVault(orderId, body));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

export async function getAdminDisputes(): Promise<DisputeDTO[]> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<Paginated<DisputeDTO>>('/admin/disputes');
    return res.data;
  }
  return delay(fx.mockDisputes);
}

export async function getAdminDispute(id: string): Promise<DisputeDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<DisputeDTO>(`/admin/disputes/${id}`);
  const found = fx.mockDisputes.find((d) => d.id === id) ?? fx.mockDisputes[0];
  return delay(found);
}

/**
 * Resolución de disputa (contrato POST /admin/disputes/:id/resolve). `repurchase` es
 * dinero saliente (recompra al precio pagado, `super_admin`; el cliente conserva la carta
 * y NO se re-agrega al inventario); `reject` la rechaza. `note` es obligatoria (bitácora).
 */
export async function resolveDispute(id: string, input: ResolveDisputeInput): Promise<DisputeDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<DisputeDTO>(`/admin/disputes/${id}/resolve`, { method: 'POST', body: input });
  }
  const dispute = fx.mockDisputes.find((d) => d.id === id);
  if (!dispute) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Dispute not found' });
  if (dispute.status === 'resuelta_recompra' || dispute.status === 'rechazada') {
    throw new ApiClientError(409, { code: 'CONFLICT', message: 'Dispute already resolved' });
  }
  dispute.status = input.resolution === 'repurchase' ? 'resuelta_recompra' : 'rechazada';
  return delay({ ...dispute });
}

// ---------- Admin M2 · Catálogo y precios (contrato §M2) ----------
/**
 * Unifica las rarezas canónicas del catálogo (contrato POST /admin/catalog/unify-rarities; §19.5 /
 * BACKEND_NOTES §0-ter). Backfill LOCAL de `Card.rarityCanonical`: money-safe, síncrono e idempotente.
 * NUNCA llama a pokemontcg.io/TCGCSV y NO modifica precios ni reglas — solo colapsa duplicados/variantes
 * de escritura para que el editor de reglas por rareza muestre una fila por rareza real. Devuelve un
 * resumen honesto (cuántas cartas procesó/actualizó, cuántas canónicas distintas quedaron y la lista de
 * rarezas `unmapped` sin entrada en el catálogo canónico, para que el operador sepa cuáles añadir).
 */
export async function unifyRarities(): Promise<UnifyRaritiesResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<UnifyRaritiesResponse>('/admin/catalog/unify-rarities', { method: 'POST' });
  }
  // MOCK: simula una primera pasada que corrige duplicados y deja una rareza cruda sin mapear, para
  // ejercitar el resumen honesto (cartas actualizadas + lista de `unmapped` accionable).
  return delay({
    ok: true,
    cardsProcessed: 12000,
    cardsUpdated: 3400,
    distinctCanonical: 21,
    unmapped: [{ raw: 'Galaxy Foil', canonical: 'Galaxy Foil', count: 40 }],
  });
}

/**
 * Cola de precio pendiente (contrato GET /admin/pricing/pending).
 * v1.26 (P-6, dos buckets): `context?` opcional filtra la cola por origen — `inventory` = VENTA
 * (fijable por override), `buylist` = COMPRA (READ-ONLY). Omitirlo trae todos (retro-compatible).
 */
export async function getPendingPrices(
  context?: PendingPriceContext,
  reason?: PendingPriceReason,
): Promise<PendingPriceQueueResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    // v2.1 (P-48): la respuesta trae `data` + `counts` en el MISMO cuerpo. Encabezado y lista se
    // pintan del mismo snapshot, así que no pueden contradecirse.
    return apiRequest<PendingPriceQueueResponse>('/admin/pricing/pending', {
      // v2.0 (P-48): `?reason=` distingue las dos causas de la cola — `no_market` lo arregla el
      // siguiente barrido solo; `premium_at_floor` (guardarraíl) REQUIERE que alguien la mire.
      // Los `counts` IGNORAN este filtro y la paginación, pero RESPETAN `context` (contrato §M2).
      query: { context, reason },
    });
  }
  return delay(fx.getMockPendingQueue(context, reason));
}

interface PricingOverrideBase {
  cardId: string;
  gradeKey: string;
  /**
   * v1.6-finish/v1.8: acabado a resolver (default backend `normal`). La cola de pendientes
   * es POR ACABADO: omitirlo resolvería el pendiente de `normal` y dejaría abierto el real.
   */
  finish?: Finish;
  priceMxnCents: number;
}

/**
 * Body de `POST /admin/pricing/override`.
 *
 * **UNIÓN DISCRIMINADA POR `productType` (contrato v1.50.2, BREAKING chico).** Con
 * `productType:"graded"` el backend **exige** `intent` y responde `422 GRADED_INTENT_REQUIRED` si
 * falta. Se modela como unión —y no como `intent?: PricingOverrideIntent`— por la misma razón por la
 * que el backend no le pone default: **que el compilador obligue al llamador a declararlo**. Un
 * campo opcional deja el 422 latente hasta que alguien lo dispara en producción sobre una fila de
 * dinero; con la unión, olvidarlo **no compila**. Misma técnica que `VariantPriceConsoleProps` usa
 * para exigir `gradeKey` en graded.
 *
 * En `raw`/`sealed` el contrato dice que `intent` «se ignora si viene»: el tipo lo **prohíbe**
 * (`never`) para que nadie escriba una intención que el servidor va a tirar en silencio.
 */
export type PricingOverrideInput = PricingOverrideBase &
  (
    // §PSA-ACABADO (contrato §4, cambio rompiente): `graded_estimate` exige `finish` (sin él ⇒ 400).
    | { productType: 'graded'; intent: 'market' }
    | { productType: 'graded'; intent: 'graded_estimate'; finish: Finish }
    | { productType: 'raw' | 'sealed'; intent?: never }
  );

/** Override manual de precio; resuelve el PendingPriceEntry DE ESE ACABADO (contrato POST /admin/pricing/override). */
export async function overridePrice(input: PricingOverrideInput): Promise<{ ok: true }> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    await apiRequest<unknown>('/admin/pricing/override', { method: 'POST', body: input });
    return { ok: true };
  }
  // MOCK: la MISMA guarda de escritura que el backend (INV-D, contrato v1.50.2). Se replica aquí
  // a propósito: Playwright corre en modo mocks, así que sin esto el bloqueo de §O.8 —el que impide
  // que una cifra ilustrativa mueva el precio de un slab real— sería inverificable de punta a punta.
  if (input.productType === 'graded' && input.intent === 'graded_estimate') {
    const slabs = fx.publishedSlabsForGradeKey(input.cardId, input.gradeKey);
    if (slabs.length > 0) {
      const grade = input.gradeKey.split(':')[2] ?? '';
      throw translateFixtureError(
        new fx.ApiFixtureError(
          409,
          'GRADED_ESTIMATE_SLAB_PUBLISHED',
          `No se puede fijar un valor ESTIMADO de PSA ${grade} para esta carta: hay ${slabs.length} ` +
            `slab(s) PSA ${grade} publicado(s).`,
          {
            cardId: input.cardId,
            gradeKey: input.gradeKey,
            publishedSlabCount: slabs.length,
            inventoryItemIds: slabs.map((i) => i.id),
          },
        ),
      );
    }
  }
  // MOCK: §M2-SK SK-3 — el servidor EXIGE clave de mercado para un override de sellado. `gradeKey:
  // 'sealed'` (la constante legada) es una pieza SIN mapeo: escribir dinero bajo esa llave no lo lee
  // nadie y no distingue un producto de otro. Se replica aquí para que Playwright (modo mocks) vea el
  // mismo rechazo que el backend si la pantalla ofreciera el botón equivocado.
  if (input.productType === 'sealed' && input.gradeKey === 'sealed') {
    throw translateFixtureError(
      new fx.ApiFixtureError(
        422,
        'SEALED_MARKET_KEY_REQUIRED',
        'sealed override requires a market key: map the piece to its presentation or price the piece itself',
        { gradeKey: 'sealed', remedy: 'map_or_price_the_piece' },
      ),
    );
  }
  // MOCK: resuelve la entrada pendiente asociada a esa carta/gradeKey/acabado.
  const finish = input.finish ?? 'normal';
  const entry = fx.mockPendingPrices.find(
    (p) => p.cardId === input.cardId && p.gradeKey === input.gradeKey && p.finish === finish,
  );
  if (entry) fx.resolveMockPending(entry.id);
  // v1.28 (P-20): con productType="graded" + gradeKey "graded:<company>:<grade>" es la vía
  // NORMATIVA para fijar el valor de mercado por carta+grado (pestaña Gradeadas de M1).
  if (input.productType === 'graded') {
    const m = input.gradeKey.match(/^graded:([^:]+):(.+)$/);
    if (m) {
      fx.setMockGradedMarketRef(input.cardId, m[1], m[2], input.priceMxnCents);
      // v1.50.2 (§O.6): con `graded_estimate` esta misma llamada escribe la fila que el storefront
      // lee para el gancho — «no se construye ningún mecanismo de captura nuevo».
      if (input.intent === 'graded_estimate') {
        fx.setMockGradedEstimate(input.cardId, m[2], input.priceMxnCents, finish);
      }
    }
  }
  return delay({ ok: true });
}

/**
 * Cola de revisión del candado anti-inflado (contrato §PRE.E, `GET /admin/pricing/review-queue`,
 * `super_admin`, read-only, paginado). CLASE E: `status` ausente ⇒ SOLO los casos `open` (no «todos»);
 * `axis` opcional filtra por eje que disparó. Paginación (errata B): `page` (≥1, default 1) y `pageSize`
 * (≥1, default 50, cap 100; fuera de rango ⇒ default, NO 400). La respuesta trae `{ data, total,
 * counts: { open } }`, donde `total` es el total de filas que cumplen el filtro (no el tamaño de la
 * página) ⇒ el frontend pagina con `ceil(total/pageSize)`; `counts.open` es independiente del filtro.
 */
export async function getPriceReviewQueue(
  params: { status?: PriceReviewStatus; axis?: PriceAxis; page?: number; pageSize?: number } = {},
): Promise<PriceReviewQueueResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<PriceReviewQueueResponse>('/admin/pricing/review-queue', {
      query: { status: params.status, axis: params.axis, page: params.page, pageSize: params.pageSize },
    });
  }
  return delay(fx.getMockPriceReviewQueue(params.status, params.axis, params.page, params.pageSize));
}

/**
 * Resuelve un caso de revisión (contrato §PRE.F, `POST /admin/pricing/review-queue/:id/resolve`,
 * `super_admin`, auditado). `accept` publica el propuesto, `keep` conserva el último sano, `manual`
 * delega en el override manual (EXIGE `manualPriceMxnCents` entero > 0). Errores a manejar:
 * `409 CONFLICT` (el caso ya no está `open` ⇒ refrescar), `422 VALIDATION_ERROR` /
 * `422 PRICE_REVIEW_INVALID_ACTION`.
 */
export async function resolvePriceReviewCase(
  id: string,
  input: PriceReviewResolveInput,
): Promise<PriceReviewCaseDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<PriceReviewCaseDTO>(`/admin/pricing/review-queue/${id}/resolve`, {
      method: 'POST',
      body: input,
    });
  }
  // MOCK: misma guarda de estado que el backend (409 si el caso ya no está `open`). Playwright corre
  // en modo mocks, así que el candado de la doble resolución tiene que ser verificable de punta a punta.
  try {
    return await delay(fx.resolveMockPriceReviewCase(id, input.action));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/** Historial de precios por fecha/fuente (contrato GET /admin/pricing/card/:cardId). */
export async function getPriceHistory(cardId: string): Promise<PriceHistoryEntryDTO[]> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<{ data: PriceHistoryEntryDTO[] }>(`/admin/pricing/card/${cardId}`);
    return res.data;
  }
  return delay(fx.mockPriceHistory(cardId));
}

/** Tipo de cambio USD→MXN con colchón (contrato GET /admin/fx). */
export async function getFx(): Promise<FxDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<FxDTO>('/admin/fx');
  return delay(fx.mockFx);
}

/**
 * Fija override manual de FX (contrato PUT /admin/fx). v1.14-price-ingest (#13): `rate` es
 * OPCIONAL — si se omite, actualiza SOLO el colchón (`bufferPct`) y NO pinnea un override
 * manual de tasa (conserva la tasa vigente de Banxico). Al menos uno de los dos debe venir.
 */
export async function updateFx(input: { rate?: number; bufferPct?: number }): Promise<FxDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<FxDTO>('/admin/fx', { method: 'PUT', body: input });
  // MOCK (§M2-F.5 regla 1 · I-FX2): el número se GUARDA en `manual.rate`, pero ⛔ **guardar una
  // tasa NO enciende el manual**: el modo lo decide `fx_rate_mode`, no el valor. En `auto`, la
  // tasa que rige sigue siendo la de Banxico y `manual.applied` sigue en `false`.
  // (Antes este mock ponía `source: 'manual'` al fijar un número: era la conducta v1.62.2, la
  //  que el interruptor vino a derogar, y dejaba al simulador mintiendo distinto que el server.)
  fx.setMockFxWorld({
    ...fx.mockFxWorld,
    manualRate: input.rate ?? fx.mockFxWorld.manualRate,
    bufferPct: input.bufferPct ?? fx.mockFxWorld.bufferPct,
  });
  return delay(fx.mockFx);
}

/**
 * ⭐ **EL INTERRUPTOR** — `PUT /admin/fx/mode` (contrato §M2-F.2, `super_admin`, DINERO).
 *
 * Cambia **el MODO**, y sólo el modo: ⛔ no acepta `rate` y ⛔ no escribe la tasa manual (I-FX3).
 * Poner una tasa **y** activarla son **dos llamadas**, en este orden: `updateFx({ rate })` (guarda,
 * no aplica) → `setFxMode({ mode: 'manual' })` (aplica). *Ese orden es money-safe por
 * construcción: el paso intermedio no mueve un peso.*
 *
 * `acknowledgeNoAutomaticRate` **NO es una tasa: es un ACUSE** (§M2-F.3 regla 5). Sólo se manda
 * cuando el humano confirmó el diálogo de §30.8 —pasar a automática **sin ninguna fila de
 * Banxico**, que lleva a regir el valor de respaldo—; sin él, el servidor contesta
 * `422 FX_NO_AUTOMATIC_RATE` y **el modo no cambia**.
 */
export async function setFxMode(input: {
  mode: FxRateMode;
  acknowledgeNoAutomaticRate?: true;
}): Promise<FxDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<FxDTO>('/admin/fx/mode', { method: 'PUT', body: input });
  try {
    return await delay(fx.applyMockFxMode(input));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

/**
 * Fuerza el fetch de FX a Banxico (contrato `POST /admin/fx/refresh`, §M2-F.5).
 *
 * ⚠️ Devuelve `FxRefreshDTO` = el `FxStateDTO` **+ el bloque `refresh`**, que es el que dice si
 * el fetch OCURRIÓ. La firma anterior (`Promise<FxDTO>`) omitía ese bloque, así que ninguna
 * pantalla ni ningún test podían distinguir un refresco fallido de uno bueno: es la mitad
 * tipada del bloqueante B-2.
 *
 * El mock reproduce los TRES desenlaces (ver `setMockFxRefreshPlan`) y respeta las dos reglas
 * del contrato: con `failed` **no se toca nada** del estado, y un refresco **no cambia el modo**
 * ni la tasa manual — en `manual` sólo refresca la cifra de comparación.
 */
export async function refreshFx(): Promise<FxRefreshDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<FxRefreshDTO>('/admin/fx/refresh', { method: 'POST' });
  const refresh = fx.mockFxRefreshBlock();
  if (refresh.outcome === 'updated' && refresh.fetchedRate != null) {
    fx.setMockFxWorld({
      ...fx.mockFxWorld,
      automaticRate: refresh.fetchedRate,
      automaticEffectiveDate: refresh.at.slice(0, 10),
      automaticAgeDays: 0,
      automaticStatus: 'fresh',
    });
  }
  return delay({ ...fx.mockFx, refresh });
}

/**
 * Dispara la ingesta MASIVA de precios (contrato §M10-ops · POST /admin/jobs/price-ingest,
 * `super_admin`, auditado, single-flight, v1.14-price-ingest). Fan-out BullMQ un job por set.
 * `setId?` (ÚNICA excepción al body-vacío de la familia admin/jobs/*) ingesta UN solo set para
 * verificar el esquema del proveedor en la 1ª corrida; omitirlo ingesta TODO el catálogo.
 * Res `202`: `{ job, enqueued, jobId? }` (`enqueued=false` si ya había un pase en curso).
 */
export async function triggerPriceIngest(
  input: { setId?: string } = {},
): Promise<PriceIngestResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const body = input.setId ? { setId: input.setId } : {};
    return apiRequest<PriceIngestResponse>('/admin/jobs/price-ingest', { method: 'POST', body });
  }
  const res: PriceIngestResponse = input.setId
    ? { job: 'price-ingest', enqueued: true, jobId: mockJobId(), scope: 'set', setId: input.setId }
    : { job: 'price-ingest', enqueued: true, jobId: mockJobId() };
  return delay(res);
}

/**
 * P-33: `getPriceProvider`/`updatePriceProvider` (dial del proveedor de respaldo) se retiraron
 * junto con su UI (PriceProviderSection). El setting `priceProvider` sigue existiendo en el
 * backend (SettingsDTO.priceProvider) con PPT fijo como respaldo, sin control desde el frontend.
 */

// ==== M2: LA CURVA DE PRECIO POR VALOR DE MERCADO (v2.0, P-48; contrato §M2) ====
// ⛔ RETIRADOS con el editor viejo: getBuylistRarities / getBuylistRules / updateBuylistRules /
// getSalesRarities / getSalesRules / updateSalesRules / getPricingTiers / updatePricingTiers /
// getPricingTierMap / updatePricingTierMap. Sus endpoints YA NO EXISTEN (contrato §M2 «RETIRADOS
// por la curva»). El eje rareza NO se edita: salió del pricing.

/**
 * La curva completa (piso + puntos de venta + escalera de redondeo + bin + puntos de compra) —
 * contrato GET /admin/pricing/curve, `super_admin`, read-only.
 */
export async function getPricingCurve(): Promise<PricingCurveDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<PricingCurveDTO>('/admin/pricing/curve');
  return delay(fx.getMockPricingCurve());
}

/**
 * Reemplaza el objeto COMPLETO (contrato PUT /admin/pricing/curve — semántica de reemplazo, no de
 * patch por índice). Los puntos pueden ir desordenados: el server ordena por `marketCents` y rechaza
 * duplicados. Validación money-safe al GUARDAR (422 con `details` que dice QUÉ PUNTO lo rompe):
 * CURVE_EMPTY · DUPLICATE_BREAKPOINT · SALE_BELOW_MARKET · SALE_CURVE_NOT_MONOTONIC · BUY_ABOVE_SALE
 * · BIN_ABOVE_FLOOR · ROUNDING_LADDER_INVALID. Auditado (M10). Surte efecto sin redeploy: el precio
 * de venta se resuelve en LECTURA, así que NO hay «publicar de nuevo».
 */
export async function updatePricingCurve(input: PricingCurveDTO): Promise<PricingCurveDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<PricingCurveDTO>('/admin/pricing/curve', { method: 'PUT', body: input });
  }
  return delay(fx.setMockPricingCurve(input));
}

/**
 * DRY-RUN de la curva (contrato POST /admin/pricing/curve/preview, v2.1; ARCHITECTURE §4.36.8a).
 * Es la ÚNICA fuente de los números del previsualizador: la matemática de §4.36.1 NO se
 * reimplementa en el cliente — si el dueño calibrara contra un cálculo que no es el que va a
 * cobrar, sería el bug de P-48 en espejo.
 *
 * Request = SOLO el borrador + las sondas: la columna VIGENTE la calcula el servidor con SU curva
 * almacenada (un cliente rancio pintaría una «vigente» que no lo es). Un `200` con `violations: []`
 * NO autoriza nada: el PUT re-valida desde cero y es la única autoridad del dinero (SEC-A1).
 *
 * SIN mock local a propósito (money-safe): fingir el cálculo en el cliente sería exactamente la
 * duplicación que este endpoint existe para matar. Sin backend, el previsualizador muestra su
 * estado de error honesto en vez de cifras inventadas.
 */
export async function previewPricingCurve(
  input: CurvePreviewRequest,
): Promise<CurvePreviewResponse> {
  return apiRequest<CurvePreviewResponse>('/admin/pricing/curve/preview', {
    method: 'POST',
    body: input,
  });
}

/**
 * Salud del catálogo de rarezas (contrato GET /admin/pricing/rarities — RE-PROPOSITADO en v2.0).
 * Ya NO es un editor de precios: qué rarezas existen, cuáles son `premium` y cuántas cartas hay de
 * cada una. Es la vista que RESPALDA el guardarraíl (§4.36.5), no una tabla de reglas.
 */
export async function getRarityHealth(): Promise<RarityHealthResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<RarityHealthResponse>('/admin/pricing/rarities');
  return delay(fx.getMockRarityHealth());
}

/** Sets remotos de pokemontcg.io con estado local (contrato GET /admin/catalog/remote-sets). */
export async function getRemoteSets(): Promise<RemoteSetsResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    // `degraded:true` (pokemontcg.io caído ⇒ solo sets locales) se CONSERVA: la pantalla lo avisa.
    return apiRequest<RemoteSetsResponse>('/admin/catalog/remote-sets');
  }
  return delay({ data: fx.mockRemoteSets, degraded: false, source: 'remote' as const });
}

/**
 * Importa/actualiza cartas de catálogo (contrato POST /admin/catalog/sync).
 * v1.27 (P-12): `force:true` corre además el resolver estructural TCGCSV para cada set procesado
 * (refresca variantes/availableFinishes aunque el set ya esté importado; best-effort, money-safe).
 * ⚠️ Este endpoint NO toca precios (§4.15g): para el «sync completo» de un set se encadena
 * `syncCatalog({ setId, force: true })` + `triggerPriceIngest({ setId })` (acción por fila de M2).
 */
export async function syncCatalog(input: {
  setId?: string;
  fromReleaseDate?: string;
  force?: boolean;
} = {}): Promise<CatalogSyncResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<CatalogSyncResponse>('/admin/catalog/sync', { method: 'POST', body: input });
  }
  // MOCK (§M2-CS.0): el reparto se CUENTA, no se afirma. `setsQueued` es eco de `setsWritten`.
  const written = input.setId ? 1 : fx.mockRemoteSets.filter((s) => !s.imported).length;
  const alreadyThere = input.setId
    ? (fx.mockRemoteSets.find((s) => s.id === input.setId)?.imported ?? false)
    : false;
  return delay({
    jobId: mockJobId(),
    setsQueued: written,
    setsWritten: written,
    setsImported: alreadyThere ? 0 : written,
    setsRefreshed: alreadyThere ? written : 0,
    setsNoop: 0,
    cardsUpserted: written * 12,
    mode: input.setId ? 'single' : 'from_date',
  });
}

/**
 * Importa TODO el catálogo (contrato POST /admin/catalog/sync-all, v1.3). Puede no
 * existir aún en backend; el front lo usa condicionalmente y trata 404/405 como
 * "no disponible" (fallback al sync por set / backfill).
 *
 * `force` (v1.6-finish, contrato §M2): default `false` mantiene el comportamiento
 * actual (salta sets ya importados). `force=true` reprocesa TODO el catálogo
 * (incluidos los sets ya importados) para repoblar `availableFinishes`/precios por
 * acabado tras la migración M-18. Aditivo y retrocompatible: sin el flag el body
 * va vacío como antes.
 */
export async function syncAllCatalog(
  input: { force?: boolean } = {},
): Promise<CatalogSyncAllResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    // Solo se incluye `force` en el body cuando es true (retrocompatible: omitirlo
    // preserva el contrato/semántica previos, contrato §M2 v1.6-finish).
    const body = input.force ? { force: true } : {};
    return apiRequest<CatalogSyncAllResponse>('/admin/catalog/sync-all', { method: 'POST', body });
  }
  // force=true no filtra los sets ya importados: encola TODOS para repoblar.
  const sets = input.force
    ? fx.mockRemoteSets.length
    : fx.mockRemoteSets.filter((s) => !s.imported).length;
  return delay({
    jobId: mockJobId(),
    setsQueued: sets,
    remaining: 0,
    // Eco de la SELECCIÓN que rigió la corrida (§M2-CS.4). ⛔ No es una cifra de escritura.
    fromReleaseDate: '2024/01/01',
    setsSkippedOutOfRange: fx.mockRemoteSets
      .filter((s) => s.releaseDate != null && s.releaseDate < '2024/01/01').length,
    // ⭐ Los remotos SIN fecha NO caen en `setsSkippedOutOfRange` (que compara fechas): tienen su
    // propia cuenta, que es justo la decisión de §M2-CS.4 —«no entra, pero se CUENTA»—. El espejo
    // la modela aparte a propósito: si el mock los sumara al otro cubo, ningún test podría cazar
    // que la pantalla los está callando.
    setsSkippedUnknownDate: fx.mockRemoteSets.filter((s) => s.releaseDate == null).length,
  });
}

/**
 * Refresca variantes + precios de UN set existente usando SOLO TCGCSV, sin pokemontcg.io
 * (contrato POST /admin/catalog/refresh-variants { setId, force? }). NO re-importa cartas: opera
 * sobre las cartas ya en BD. Es SÍNCRONO y devuelve un resumen del trabajo (cartas procesadas,
 * productos/variantes upsertados, precios encolados, pendientes sin precio, alcance de TCGCSV),
 * para poder arreglar el "fantasma" de un set ya importado aunque pokemontcg.io esté caído.
 * Errores del contrato: `SET_NOT_IMPORTED` (el set no está en BD) · `UPSTREAM_ERROR` (502, TCGCSV
 * no disponible). El llamador los muestra legibles (i18n) sin romper la pantalla.
 */
export async function refreshVariants(input: {
  setId: string;
  force?: boolean;
}): Promise<RefreshVariantsResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    // `force` solo se manda cuando es true (retrocompatible: body mínimo por defecto).
    const body = input.force ? { setId: input.setId, force: true } : { setId: input.setId };
    return apiRequest<RefreshVariantsResponse>('/admin/catalog/refresh-variants', {
      method: 'POST',
      body,
    });
  }
  // MOCK (shape del contrato): simula un refresh del set con un producto sin precio (pending=1)
  // para ejercitar el reflejo money-safe honesto (no todo queda con precio).
  const set = fx.mockRemoteSets.find((s) => s.id === input.setId);
  const cardsInSet = set?.cardCount ?? 0;
  const products = Math.round(cardsInSet * 1.4);
  return delay({
    ok: true,
    setId: input.setId,
    // ⭐ D2 — `cardsProcessed` es «cartas que ESTA corrida tocó», NO el total del set: ése viaja
    // en `cardsInSet` y es contexto. El mock lo modela así a propósito: si volviera a ser el
    // total, el espejo concordaría consigo mismo y ningún test podría cazar la mentira.
    cardsProcessed: cardsInSet,
    cardsInSet,
    cardProductsUpserted: products,
    pricesUpserted: Math.max(0, products - 1),
    pending: cardsInSet > 0 ? 1 : 0,
    tcgcsvReachable: true,
  });
}

/**
 * BATCH de refresh-variants (contrato POST /admin/catalog/refresh-variants-all { force? }): corre el
 * mismo trabajo que `refreshVariants` por-set (repuebla variantes/acabados + precios desde TCGCSV,
 * SIN re-importar cartas y SIN pokemontcg.io) sobre TODOS los sets ya importados. Es ASÍNCRONO
 * (fire-and-forget): responde 202 con `{ jobId, setsQueued, remaining }` y SOLO arranca el barrido.
 * El progreso y el RESUMEN se leen aparte por `getRefreshVariantsStatus` (poll).
 */
export async function refreshVariantsAll(
  input: { force?: boolean } = {},
): Promise<RefreshVariantsAllResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    // `force` solo se manda cuando es true (retrocompatible: body mínimo por defecto).
    const body = input.force ? { force: true } : {};
    return apiRequest<RefreshVariantsAllResponse>('/admin/catalog/refresh-variants-all', {
      method: 'POST',
      body,
    });
  }
  // MOCK (modelo async): arranca el barrido en el estado en memoria de fixtures y devuelve el 202.
  return delay(fx.startMockRefreshVariantsAll());
}

/**
 * Progreso + resumen del batch refresh-variants-all (contrato GET /admin/catalog/refresh-variants-status).
 * Endpoint STATUS PROPIO del batch (NO el `sync-status` de sync-all). Se POLLEA desde M2 hasta
 * `running=false`; al terminar trae el `summary` agregado (sets ok/fallidos, productos, precios,
 * pendientes, lista de `failures`). No llama a TCGCSV/pokemontcg.io, así que pollearlo no cuesta.
 */
export async function getRefreshVariantsStatus(): Promise<RefreshVariantsStatusResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<RefreshVariantsStatusResponse>('/admin/catalog/refresh-variants-status');
  }
  // MOCK (modelo async): cada lectura avanza el barrido; al completarlo apaga running y adjunta el
  // summary agregado (con UN set fallido y pending>0 para ejercitar el reflejo money-safe honesto).
  return delay(fx.readMockRefreshVariantsStatus());
}

/**
 * Progreso del barrido `sync-all` (contrato GET /admin/catalog/sync-status). Pensado para
 * POLLING desde M2: da done/total en sets y el momento en que termina, sin llamar a
 * pokemontcg.io. Puede no existir aún en backend (v1.11): el llamador trata 404/405 como
 * "no disponible" y simplemente no pinta la barra.
 */
export async function getSyncStatus(): Promise<CatalogSyncStatusResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<CatalogSyncStatusResponse>('/admin/catalog/sync-status');
  }
  // Mock: nunca hay un barrido corriendo (el estado vive en memoria del backend real).
  // `summary: null` = «no lo medí» ⇒ NO SE SABE + «—» (§M2-CS.1). ⛔ Jamás un summary en ceros
  // de relleno: un objeto lleno de `0` afirma que se contó.
  return delay({
    running: false,
    jobId: null,
    total: 0,
    done: 0,
    startedAt: null,
    finishedAt: null,
    summary: null,
    // §PRECIO-SIN-ENLACE / §AUTO-ENLACE: ejemplo con groupUsed/reason (ver `lib/mock/link-repair.ts`).
    unlinkedPrice: mockUnlinkedPrice,
    imageRepair: {
      lastRunAt: '2026-12-02T06:00:00Z',
      imagesMissing: 12,
      imagesRepaired: 30,
      unresolved: 12,
      rejected: 0,
      capped: false,
      sets: [{ setId: '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b', name: 'Temporal Forces', missing: 9 }],
    },
  });
}

/**
 * Progreso del barrido MASIVO de precios (contrato GET /admin/pricing/sync-status, `super_admin`,
 * N-11). Calca getSyncStatus (catálogo) para POLLING desde M2: da done/total en sets y el momento en
 * que termina, sin llamar al proveedor. Añade el presupuesto diario del proveedor de paga
 * (`dailyRemaining` / `dailyLimited` / `pending`) para avisar cuando se pausó por límite diario.
 */
export async function getPriceSyncStatus(): Promise<PriceSyncStatusResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<PriceSyncStatusResponse>('/admin/pricing/sync-status');
  }
  // Mock: nunca hay un barrido corriendo (el estado vive en memoria del backend real).
  return delay({
    running: false,
    jobId: null,
    total: 0,
    done: 0,
    startedAt: null,
    finishedAt: null,
    lastError: null,
    dailyRemaining: null,
    dailyLimited: false,
    pending: 0,
    provider: null,
  });
}

// ---------- Admin M6 · Usuarios / KYC (contrato §M6) ----------
export interface AdminUsersFilters {
  q?: string;
  status?: 'active' | 'blocked';
  /**
   * MOCK: pendiente de contrato — **petición A5** (`DESIGN_SYSTEM §34.15`, §34.10 punto 2). El
   * filtro de la cola de revisión. Contra backend real que no lo soporte, el servidor lo ignora
   * (query desconocida) y la lista vuelve sin filtrar: ⛔ **no se filtra en el cliente** para no
   * fabricar una cola parcial sobre una página paginada.
   */
  kycStatus?: KycStatus;
  page?: number;
  pageSize?: number;
}

/**
 * Listado paginado de usuarios con filtros q + status (contrato GET /admin/users).
 * ⭐ v1.80.9 (§M6-U.7): `q` también busca por `username` (en el servidor); cada fila trae
 * `email | null`, `username | null`, `lockedUntil | null`, y la raíz `lockState`.
 */
export async function getAdminUsers(filters: AdminUsersFilters = {}): Promise<AdminUsersListResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminUsersListResponse>('/admin/users', {
      query: {
        q: filters.q,
        status: filters.status,
        kycStatus: filters.kycStatus,
        page: filters.page,
        pageSize: filters.pageSize,
      },
    });
  }
  let data = fx.mockAdminUsersWithKyc();
  if (filters.q) {
    const q = filters.q.toLowerCase();
    data = data.filter(
      (u) =>
        (u.email ?? '').toLowerCase().includes(q) ||
        (u.username ?? '').includes(q.trim()) ||
        u.name.toLowerCase().includes(q),
    );
  }
  if (filters.status) data = data.filter((u) => u.status === filters.status);
  // MOCK: el filtro de identidad lo resuelve aquí el servidor falso (petición A5).
  if (filters.kycStatus) data = data.filter((u) => u.kycStatus === filters.kycStatus);
  return delay({ ...paginate(data, filters), lockState: 'ok' as const });
}

/** Ficha 360° del usuario (contrato GET /admin/users/:id). CLABE/RFC enmascarados. */
export async function getAdminUser(id: string): Promise<AdminUserDetailDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<AdminUserDetailDTO>(`/admin/users/${id}`);
  return delay(fx.mockAdminUserDetail(id));
}

export interface UpdateUserKycInput {
  kycStatus: KycStatus;
  capPerMonthCents?: number;
  /**
   * ⭐ v1.69 (§M6-K.4): **obligatorio si y solo si `kycStatus === 'rejected'`** (3–500 tras
   * `trim()`). Enviarlo con otro estado ⇒ `422 VALIDATION_ERROR`: ⛔ el servidor **no lo ignora en
   * silencio**, así que el cliente tampoco lo manda «por si acaso».
   */
  rejectionReason?: string;
}

/** Actualiza el KYC del usuario (contrato PATCH /admin/users/:id/kyc, super_admin). */
export async function updateUserKyc(id: string, input: UpdateUserKycInput): Promise<AdminUserDetailDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminUserDetailDTO>(`/admin/users/${id}/kyc`, { method: 'PATCH', body: input });
  }
  // MOCK como SERVIDOR FALSO: sella `reviewedAt`/`verifiedAt` y hace la limpieza cruzada de
  // `rejectionReason` que manda §M6-K.4, para que la pantalla de revisión se pueda medir en mock.
  return delay(fx.mockApplyAdminKycDecision(id, input));
}

/**
 * ⭐ Los DOS enlaces prefirmados de la INE (contrato §M6-K.2 · `GET /admin/users/:id/kyc/ine-links`,
 * **super_admin**, TTL 120 s, 10/min, auditado con **fallo cerrado**).
 *
 * ⛔ **Una llamada = una fila de bitácora** (`user.kyc.reveal_ine`): ⛔ no se cachea en React Query
 * con `refetchInterval`, ⛔ no se re-pide al recuperar el foco, ⛔ no se guarda en estado
 * persistente ni en un `href` compartible. La re-petición **es un acto del revisor** (§34.3c).
 * ⛔ Un solo endpoint para las dos caras: pedirlas por separado sería **dos filas para un acto**.
 */
export async function getAdminUserIneLinks(id: string): Promise<AdminIneLinksDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<AdminIneLinksDTO>(`/admin/users/${id}/kyc/ine-links`);
  return delay(fx.mockIneLinks(id), 300);
}

/** Bloquea/activa la cuenta (contrato PATCH /admin/users/:id/status, super_admin). */
export async function updateUserStatus(
  id: string,
  status: 'active' | 'blocked',
): Promise<AdminUserDetailDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminUserDetailDTO>(`/admin/users/${id}/status`, { method: 'PATCH', body: { status } });
  }
  return delay({ ...fx.mockAdminUserDetail(id), status });
}

/**
 * Restablece la contraseña del usuario (contrato POST /admin/users/:id/reset-password,
 * super_admin, auditado). Devuelve la contraseña temporal EN CLARO una única vez; el
 * front la muestra al admin para compartirla y NO la re-consulta.
 */
export async function resetUserPassword(id: string): Promise<ResetPasswordResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<ResetPasswordResponse>(`/admin/users/${id}/reset-password`, { method: 'POST', body: {} });
  }
  // MOCK: contraseña temporal aleatoria de alta entropía (simulada).
  const tempPassword = mockTempPassword();
  return delay({ userId: id, tempPassword, mustChangePassword: true });
}

/**
 * Elimina el usuario (contrato DELETE /admin/users/:id, super_admin, auditado). El backend
 * decide `hard` (borrado total, sin historial económico) o `soft` (anonimizado, conserva
 * historial). El front muestra el `mode` resultante. 409 CANNOT_DELETE_SELF si es uno mismo.
 */
export async function deleteUser(id: string, opts?: { forfeitStoreCredit?: boolean }): Promise<DeleteUserResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<DeleteUserResponse>(`/admin/users/${id}${opts?.forfeitStoreCredit ? '?forfeitStoreCredit=true' : ''}`, { method: 'DELETE' });
  }
  // MOCK: un usuario con historial económico (órdenes/buylist) cae en soft; el resto hard.
  const detail = fx.mockAdminUserDetail(id);
  const hasHistory =
    (detail.orders?.length ?? 0) > 0 ||
    (detail.sellRequests?.length ?? 0) > 0 ||
    (detail.disputes?.length ?? 0) > 0 ||
    (detail.ownedItems?.length ?? 0) > 0;
  return delay({ userId: id, mode: hasHistory ? 'soft' : 'hard' });
}

interface CreateAdminUserBase {
  /** Si se omite, el backend autogenera una temporal de alta entropía y la devuelve UNA vez. */
  password?: string;
  /** §CELULAR: obligatorio para TODOS los roles (cliente y equipo); falta/ inválido ⇒ 422 PHONE_INVALID. */
  phone: string;
  locale?: Locale;
}
/**
 * ⭐ v1.80.9 (§M6-U.6): el cuerpo se arma POR TIPO. Cliente ⇒ `email` y ⛔ nunca `username`;
 * equipo ⇒ `username` y ⛔ nunca la clave `email` (aun vacía sería `422 staff_without_email`).
 * La unión lo hace imposible de escribir mal desde el tipo.
 */
export type CreateAdminUserInput =
  // §NOMBRE-APELLIDO: el alta de CLIENTE manda el par (`name` suelto ⇒ 400 use_first_last); el de equipo sigue con `name`.
  | (CreateAdminUserBase & { role: 'customer'; email: string; username?: never; firstName: string; lastName: string; name?: never })
  | (CreateAdminUserBase & { role: 'vault_operator' | 'super_admin'; username: string; email?: never; name: string; firstName?: never; lastName?: never });

/** Reglas del usuario en el orden NORMATIVO del servidor (§M6-U.6 paso 3). Solo las usa el mock. */
const MOCK_USERNAME_RULES: { rule: 'required' | 'length' | 'charset' | 'start'; fails: (u: string) => boolean }[] = [
  { rule: 'required', fails: (u) => u.length === 0 },
  { rule: 'length', fails: (u) => u.length < 3 || u.length > 30 },
  { rule: 'charset', fails: (u) => !/^[a-z0-9._-]+$/.test(u) },
  { rule: 'start', fails: (u) => !/^[a-z]/.test(u) },
];

/**
 * Alta de usuario por rol desde back-office (contrato §M6 · POST /admin/users, v1.7-admin-users,
 * super_admin, auditado `user.create`, NO money-out). Si `password` se omite el backend autogenera
 * una temporal y la devuelve UNA sola vez en `tempPassword` (patrón reset M-15). El email se
 * lowercasea server-side. Errores: 409 EMAIL_TAKEN, 422 VALIDATION_ERROR, 403 FORBIDDEN.
 */
export async function createAdminUser(input: CreateAdminUserInput): Promise<AdminCreatedUserDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminCreatedUserDTO>('/admin/users', { method: 'POST', body: input });
  }
  // MOCK: pendiente de backend real — replica el shape 201 del contrato. Autogenera la
  // temporal solo cuando el admin no envía password; simula 409 si el email/usuario ya existe.
  // MOCK §CELULAR: igual que el servidor, el celular falta o es inválido ⇒ 422 PHONE_INVALID (antes que nada más).
  if (!isValidMxPhone(input.phone)) {
    throw new ApiClientError(422, { code: 'PHONE_INVALID', message: 'Invalid phone', details: { field: 'phone' } });
  }
  if (input.role === 'customer' && (input as { name?: string }).name !== undefined) {
    throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'use firstName/lastName', details: { field: 'name', reason: 'use_first_last' } });
  }
  const autogenerated = !input.password;
  const tempPassword = autogenerated ? mockTempPassword() : undefined;
  const seq = Math.floor(Math.random() * 9000 + 1000);
  const common = {
    id: `u-new-${seq}`,
    name: input.role === 'customer' ? `${input.firstName.trim()} ${input.lastName.trim()}` : input.name,
    locale: input.locale ?? ('es' as const),
    status: 'active' as const,
    authProvider: 'local' as const,
    createdAt: new Date().toISOString(),
  };
  if (input.role !== 'customer') {
    // MOCK (v1.80.9 §M6-U.6): servidor falso del alta de equipo — mismo orden de reglas y mismo
    // `details`; `mustChangePassword: true` SIEMPRE (P-STF-6); `email: null`, `emailVerified: false`.
    const username = input.username.trim().toLowerCase();
    const failed = MOCK_USERNAME_RULES.find((r) => r.fails(username));
    if (failed) {
      throw new ApiClientError(422, {
        code: 'VALIDATION_ERROR',
        message: 'Invalid username',
        details: { field: 'username', rule: failed.rule },
      });
    }
    if (fx.mockAdminUsers.some((u) => u.username === username)) {
      // TD-5 (techlead sobre da6d910e): el servidor real manda `details.field` en este 409
      // (`admin.service.ts`, rama `P2002` de `username`); el falso no lo traía y ya divergía.
      throw new ApiClientError(409, {
        code: 'USERNAME_TAKEN',
        message: 'Username already taken',
        details: { field: 'username' },
      });
    }
    return delay({
      user: { ...common, email: null, username, role: input.role, emailVerified: false },
      tempPassword,
      mustChangePassword: true,
    });
  }
  const email = input.email.trim().toLowerCase();
  if (fx.mockAdminUsers.some((u) => (u.email ?? '').toLowerCase() === email)) {
    throw new ApiClientError(409, { code: 'EMAIL_TAKEN', message: 'Email already registered' });
  }
  return delay({
    user: { ...common, email, username: null, role: input.role, emailVerified: true },
    tempPassword,
    mustChangePassword: autogenerated,
  });
}

// ---- M6 · Historial 360° por usuario (contrato §M6, v1.7-admin-users) ----
// El historial NO engorda getUser: se arma por REUSO de los listados admin ya paginados
// filtrando por ?userId= (simetría con GET /admin/orders) + GET /admin/users/:id/audit.
export interface UserHistoryParams {
  page?: number;
  pageSize?: number;
}
export type UserAuditScope = 'target' | 'actor' | 'both';

/** Compras del usuario (contrato §M3 · GET /admin/orders?userId=). Paginado. */
export async function getAdminUserOrders(
  userId: string,
  params: UserHistoryParams = {},
): Promise<Paginated<AdminOrderDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<AdminOrderDTO>>('/admin/orders', {
      query: { userId, page: params.page, pageSize: params.pageSize },
    });
  }
  return delay(paginate(fx.mockAdminOrders.filter((o) => o.userId === userId), params));
}

/** Ventas/buylist del usuario (contrato §M5 · GET /admin/buylist?userId=). Paginado. */
export async function getAdminUserBuylist(
  userId: string,
  params: UserHistoryParams = {},
): Promise<Paginated<AdminBuylistDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<AdminBuylistDTO>>('/admin/buylist', {
      query: { userId, page: params.page, pageSize: params.pageSize },
    });
  }
  return delay(
    paginate(
      fx.mockAdminBuylist.filter((b) => b.userId === userId).map(fx.mockAdminBuylistDTO),
      params,
    ),
  );
}

/** Envíos del usuario (contrato §M4 · GET /admin/shipments?userId=, NUEVO v1.7). Paginado. */
export async function getAdminUserShipments(
  userId: string,
  params: UserHistoryParams = {},
): Promise<Paginated<ShipmentDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<ShipmentDTO>>('/admin/shipments', {
      query: { userId, page: params.page, pageSize: params.pageSize },
    });
  }
  return delay(paginate(fx.mockUserShipments(userId), params));
}

/** Disputas del usuario (contrato §M8 · GET /admin/disputes?userId=). Paginado. */
export async function getAdminUserDisputes(
  userId: string,
  params: UserHistoryParams = {},
): Promise<Paginated<DisputeDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<DisputeDTO>>('/admin/disputes', {
      query: { userId, page: params.page, pageSize: params.pageSize },
    });
  }
  return delay(paginate(fx.mockUserDisputes(userId), params));
}

/**
 * Actividad / auditoría del usuario (contrato §M6 · GET /admin/users/:id/audit, NUEVO v1.7).
 * `scope` default `target` (acciones SOBRE el usuario). `ip` solo lo puebla el backend para
 * super_admin; el front lo muestra únicamente si viene (respeta la proyección por rol).
 */
export async function getAdminUserAudit(
  userId: string,
  params: { scope?: UserAuditScope } & UserHistoryParams = {},
): Promise<Paginated<UserAuditEntryDTO>> {
  const scope: UserAuditScope = params.scope ?? 'target';
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<Paginated<UserAuditEntryDTO>>(`/admin/users/${userId}/audit`, {
      query: { scope, page: params.page, pageSize: params.pageSize },
    });
  }
  return delay(paginate(fx.mockUserAudit(userId), params));
}

// ---------- Admin M10 · Config (diales) y bitácora (contrato §M10) ----------
/** Todos los diales (contrato GET /admin/settings). */
export async function getSettings(): Promise<SettingsDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<SettingsDTO>('/admin/settings');
  return delay(await mockEvidenceSettings(fx.mockSettings));
}

/**
 * Edición de diales (contrato PUT /admin/settings). El body es PARCIAL (solo las
 * keys a cambiar); NO existe PATCH /admin/settings/:key.
 */
export async function updateSettings(patch: EditableSettingsPatch): Promise<SettingsDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<SettingsDTO>('/admin/settings', { method: 'PUT', body: patch });
  // MOCK 🔒 v1.80.12.10 (§19.30.2 (1)): un no dueño que MUEVE una clave del dueño ⇒ `403 OWNER_ONLY_SETTING {keys}` y
  // nada se escribe; si las manda IGUALES a lo vigente, se quitan del cuerpo antes de escribir.
  const body: EditableSettingsPatch = { ...patch };
  if (!spendMock.mockIsOwner()) {
    const current = fx.mockSettings as unknown as Record<string, unknown>;
    const moved = OWNER_ONLY_SETTING_DTO_KEYS.filter((k) => k in body && JSON.stringify(body[k]) !== JSON.stringify(current[k])).sort();
    if (moved.length) throw new ApiClientError(403, { code: 'OWNER_ONLY_SETTING', message: 'owner only', details: { keys: moved } });
    for (const k of OWNER_ONLY_SETTING_DTO_KEYS) delete body[k];
  }
  fx.setMockSettings(body);
  mockEvidenceModeSaved(patch.priceEvidenceMode);
  return delay(fx.mockSettings);
}

// ---------- Admin M10 · EL DIAL DE TRASLACIÓN DEL IVA (contrato §M10-IVA.2) ----------
/**
 * `GET /admin/settings/iva-transfer/preview` — `super_admin`, **READ-ONLY y sin efectos**.
 *
 * ⭐ **La cifra en pesos la calcula el SERVIDOR** (`ARCHITECTURE §4.44.i`). El front manda la
 * posición propuesta y el precio de ejemplo, y recibe las **dos** posiciones y el delta. ⛔ El
 * front **no multiplica**: si lo hiciera, el acuse de `updateIvaTransfer` probaría que el front
 * sabe multiplicar, no que el dueño vio el costo real.
 *
 * `samplePriceCents` es el `L` de ejemplo; el contrato le da `10000` por defecto y aquí se manda
 * **siempre explícito** porque es la mitad del acuse: el servidor recalcula el delta **para ese
 * mismo `samplePriceCents`**, y omitirlo dejaría el acuse colgando de un default.
 */
export async function getIvaTransferPreview(params: {
  ivaTransferPct: number;
  samplePriceCents: number;
}): Promise<IvaTransferPreviewDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<IvaTransferPreviewDTO>('/admin/settings/iva-transfer/preview', {
      query: { ivaTransferPct: params.ivaTransferPct, samplePriceCents: params.samplePriceCents },
    });
  }
  return delay(fx.mockIvaTransferPreview(params));
}

/**
 * `PUT /admin/settings/iva-transfer` — `super_admin`, **auditado y transaccional**. ⭐ **La ÚNICA
 * puerta del dial** (§M10-IVA.2): `PUT /admin/settings { ivaTransferPct }` es `422` por clave
 * desconocida, y por eso `EditableSettingsPatch` ni siquiera deja escribirlo.
 *
 * El `acknowledgement` **no es un dato de negocio: es la prueba de que el costo se mostró antes de
 * guardar** (criterio **213**, que hereda el **188**). Se manda **tal cual lo devolvió el
 * `preview`** — recomponerlo a mano es reinventar el número que el acuse existe para fijar.
 * - falta y el valor CAMBIA ⇒ `422 IVA_TRANSFER_ACK_REQUIRED`, **no escribe**.
 * - no cuadra con lo que el servidor recalcula ⇒ `409 IVA_TRANSFER_ACK_STALE`
 *   (`details: { expectedNetDeltaCents }`), **no escribe**.
 * - el valor NO cambia ⇒ idempotente, y el acuse no se exige (no hay margen que ceder).
 */
export async function updateIvaTransfer(
  body: IvaTransferUpdateRequest,
): Promise<IvaTransferUpdateResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<IvaTransferUpdateResponse>('/admin/settings/iva-transfer', {
      method: 'PUT',
      body,
    });
  }
  try {
    return await delay(fx.applyMockIvaTransfer(body));
  } catch (e) {
    throw translateFixtureError(e);
  }
}

export interface AuditLogFilters {
  actorUserId?: string;
  action?: string;
  entityType?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

/** Bitácora global paginada (contrato GET /admin/audit-log). */
export async function getAuditLog(filters: AuditLogFilters = {}): Promise<Paginated<AuditLogDTO>> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    // El contrato devuelve { data }; se normaliza a Paginated para la UI.
    const res = await apiRequest<{ data: AuditLogDTO[]; page?: number; pageSize?: number; total?: number }>(
      '/admin/audit-log',
      {
        query: {
          actorUserId: filters.actorUserId,
          action: filters.action,
          entityType: filters.entityType,
          from: filters.from,
          to: filters.to,
          page: filters.page,
          pageSize: filters.pageSize,
        },
      },
    );
    return {
      data: res.data,
      page: res.page ?? filters.page ?? 1,
      pageSize: res.pageSize ?? filters.pageSize ?? 20,
      total: res.total ?? res.data.length,
    };
  }
  let data = [...fx.mockAuditLog];
  if (filters.action) data = data.filter((a) => a.action.includes(filters.action!));
  if (filters.actorUserId) data = data.filter((a) => a.actorUserId === filters.actorUserId);
  if (filters.entityType) data = data.filter((a) => a.entityType === filters.entityType);
  return delay(paginate(data, filters));
}

// ---------- Admin M7 · Finanzas (contrato §M7) ----------
export interface FinanceRange {
  from?: string;
  to?: string;
  /** §REPORTES-CEO F2a: forma del periodo (el servidor elige el MISMO tramo anterior). Solo lo usa el P&L. */
  kind?: PeriodKind;
}

/** P&L por rango (contrato GET /admin/finance/pnl). */
export async function getPnl(range: FinanceRange = {}): Promise<PnlDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<PnlDTO>('/admin/finance/pnl', { query: { from: range.from, to: range.to, kind: range.from && range.to ? range.kind : undefined } });
  }
  // Modo demo (F2a): servidor falso con `period/previousPeriod/comparison` del MISMO tramo (`mock/period-compare.ts`).
  return delay(mockCredit.pnl(mockPnlWithComparison(fx.mockPnl, range)));
}

/**
 * §REPORTES-CEO F2b — `GET /admin/reports/finance/pnl`: resultado por línea de negocio (Sellado, Cartas raw, Gradeadas,
 * Accesorios y «Sin línea»; la suma de las cinco es el total, al centavo). Solo `super_admin`. La pantalla no calcula nada.
 * El cliente real vive en `lib/api/reports-pnl.ts`; el servidor falso (`mock/pnl-lines.ts`) solo existe en un build de mocks.
 */
export async function getPnlReport(range: PnlReportRange = {}): Promise<PnlReportDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return fetchPnlReport(range);
  return delay(mockPnlReport(range));
}

/** §REPORTES-CEO F2b (§3b) — consolidados: últimos periodos COMPLETOS + el en curso, por mes/trimestre/semestre/año. */
export async function getPnlCalendar(params: PnlCalendarParams): Promise<PnlCalendarDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return fetchPnlCalendar(params);
  return delay(mockPnlCalendar(params));
}

/** Valor de inventario a referencia y a costo (contrato GET /admin/finance/inventory-value). */
export async function getInventoryValue(): Promise<InventoryValueDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<InventoryValueDTO>('/admin/finance/inventory-value');
  return delay({ ...fx.mockInventoryValue, potentialCents: fx.mockInventoryValue.atReferenceCents - fx.mockInventoryValue.atCostCents });
}

/** Valor en custodia de clientes (contrato GET /admin/finance/custody-value). */
export async function getCustodyValue(): Promise<CustodyValueDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<CustodyValueDTO>('/admin/finance/custody-value');
  return delay(fx.mockCustodyValue);
}

/** IVA cobrado por rango, para conciliación/CFDI (contrato GET /admin/finance/iva). */
export async function getIvaReport(range: FinanceRange = {}): Promise<IvaReportDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<IvaReportDTO>('/admin/finance/iva', { query: { from: range.from, to: range.to } });
  }
  return delay(fx.mockIvaReport);
}

export type FinanceCsvReport = 'pnl' | 'iva' | 'inventory';

/**
 * Descarga el CSV de finanzas/reportes (contrato GET /admin/finance/export.csv y
 * GET /admin/reports/export.csv — comparten el mismo `exportCsv`). Devuelve el TEXTO
 * del CSV; el componente lo materializa como archivo (ver lib/download). Lee texto (no JSON):
 * va por `requestText`, con el mismo refresh de sesión que `apiRequest` (FE-15).
 */
export async function exportFinanceCsv(input: {
  report: FinanceCsvReport;
  from?: string;
  to?: string;
  /** origen del endpoint: M7 (finance, default) o M9 (reports). Mismo CSV. */
  source?: 'finance' | 'reports';
}): Promise<string> {
  const path =
    input.source === 'reports' ? '/admin/reports/export.csv' : '/admin/finance/export.csv';
  if (!(MOCKS_BUILD && config.useMocks)) {
    // FE-15: por el núcleo de sesión (401 → refresh → reintento), no con un `fetch` propio.
    return requestText(path, { query: { report: input.report, from: input.from, to: input.to } });
  }
  return delay(fx.mockCsv(input.report));
}

// ---------- Admin M9 · Reportes (contrato §M9) ----------
/** Métricas de lanzamiento vs metas N/X/Y/Z (contrato GET /admin/reports/launch-metrics). */
export async function getLaunchMetrics(range: FinanceRange = {}): Promise<LaunchMetricsDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<LaunchMetricsDTO>('/admin/reports/launch-metrics', {
      query: { from: range.from, to: range.to },
    });
  }
  return delay(fx.mockLaunchMetrics);
}

// ---------- Admin M9 · Ventas del dueño (contrato §15, rev v1.85⟨ventas⟩ + AN-1.1) ----------
// Los tres endpoints son SOLO super_admin (operador ⇒ 403). El front pide lo que el contrato define y pinta el DTO
// tal cual (DESIGN_SYSTEM §AN-UX AN-1). ⛔ Ninguna fecha del periodo se resuelve en el navegador (AN-5).

/** Query de §15.2: con `from`/`to` va `preset=custom`; sin ellos, el preset (o nada ⇒ default del servidor). */
function salesQuery(p: SalesReportParams): Record<string, string | undefined> {
  const custom = !!(p.from && p.to);
  return {
    kind: custom ? p.kind : undefined,
    preset: custom ? 'custom' : p.preset,
    from: custom ? p.from : undefined,
    to: custom ? p.to : undefined,
    groupBy: p.groupBy,
    topSort: p.topSort,
  };
}

/** `GET /admin/reports/sales` — pestaña «Ventas» de Reportes. */
export async function getSalesReport(params: SalesReportParams = {}): Promise<SalesReportDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<SalesReportDTO>('/admin/reports/sales', { query: salesQuery(params) });
  // Modo demo: servidor falso `mock/sales.ts`.
  return mockSdx(() => salesMock.mockSalesReport(params));
}

/**
 * `GET /admin/reports/sales/export.csv` (§15.7) con el MISMO periodo y agrupación que la pantalla. ⛔ `topSort` no viaja
 * (lo más vendido no se exporta). El nombre lo da `Content-Disposition` (`ventas_<from>_<to>_<groupBy>.csv`).
 */
export async function exportSalesCsv(params: SalesReportParams = {}): Promise<BlobResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return requestBlob('/admin/reports/sales/export.csv', { query: salesQuery({ ...params, topSort: undefined, kind: undefined }) });
  }
  return mockSdx(() => {
    const { text, filename } = salesMock.mockSalesCsv(params);
    return { blob: new Blob([text], { type: 'text/csv;charset=utf-8' }), filename };
  });
}

/** `GET /admin/reports/sales/today` — tarjeta «Ventas de hoy» del tablero (solo se pide con súper-admin). */
export async function getSalesToday(): Promise<SalesTodayDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<SalesTodayDTO>('/admin/reports/sales/today');
  return mockSdx(() => salesMock.mockSalesToday());
}

// ============================================================================
// Guest checkout — comprar sin cuenta (contrato §4-G, v1.21.1-guest-checkout-fixes)
// ----------------------------------------------------------------------------
// Sección ADITIVA: ninguna función anterior cambia. Reglas del contrato que se
// respetan aquí y que NO deben "mejorarse" desde el front:
//  - Los endpoints /checkout/guest/* y /orders/guest/* son públicos y RECHAZAN una
//    sesión válida (409 ALREADY_AUTHENTICATED): por eso NO se les manda Bearer (el
//    apiRequest solo añade Authorization si hay token; el flujo de invitado se
//    renderiza únicamente sin sesión).
//  - El token de seguimiento viaja en el BODY de un POST, jamás en la URL de la API.
//  - `checkoutToken` (v1.21.1; antes `trackingToken`) es la ÚNICA respuesta con un token
//    en claro (§4-G.0-5): no se persiste en localStorage ni se loguea. Vive 120 MINUTOS y
//    solo sirve para la confirmación post-3DS; el enlace de seguimiento de 90 días lo emite
//    el webhook del settle y llega SOLO por correo (§4-G.7a).
// ============================================================================

/**
 * 💰 v1.109 (§4-G.12, MOCK): la tarifa del envío directo ya no es una constante. Sale de los tres diales de
 * `fx.mockSettings` (los que M10 escribe), CON IVA INCLUIDO (dueño 2026-10-24), con la MISMA regla que el servidor
 * (`lib/mock/shipping-rule.ts`, paridad en `shipping-rule.parity.test.ts`). El valor real viaja en el
 * `BreakdownDTO` y en `shippingRule`.
 */
function mockDirectShipDials(): DirectShipDials {
  const s = fx.mockSettings;
  return {
    cardsFeeCents: s.directShipCardsFeeCents ?? DIRECT_SHIP_DEFAULT_DIALS.cardsFeeCents,
    sealedFeeCents: s.directShipSealedFeeCents ?? DIRECT_SHIP_DEFAULT_DIALS.sealedFeeCents,
    freeFromCents: s.directShipFreeFromCents ?? DIRECT_SHIP_DEFAULT_DIALS.freeFromCents,
  };
}

/** MOCK §4-G.12 pasos 1-3 sobre las piezas y los accesorios del carrito (sin cajas: `shippingBox: null`). */
function mockGuestDirectShip(listings: ListingDTO[], accessoryCount: number, subtotalCents: number): DirectShipFee {
  const kind = shippingRuleKindOf({ productTypes: listings.map((l) => l.productType), accessoryCount });
  return directShipFeeOf(kind, subtotalCents, mockDirectShipDials());
}

/** MOCK §LAK: la misma forma que expone la sesión pública (`LAK_PICKUP` del backend). */
const MOCK_PICKUP_LAK: LakPickupDTO = {
  enabled: true,
  name: 'Lak Rincón Deli',
  address: 'Pico de Verapaz 435, local 1, Jardines en la Montaña, Tlalpan, CDMX',
};
/** MOCK §SPEI: el interruptor `spei_mode=off` se simula con `localStorage['mock-spei']='off'` (pruebas y capturas). */
function mockSpeiAvailable(): boolean {
  try {
    return typeof window === 'undefined' || window.localStorage.getItem('mock-spei') !== 'off';
  } catch {
    return true;
  }
}
/** MOCK §SPEI B.3: instrucciones de transferencia con datos de relleno claramente de prueba. */
function mockSpeiPayment(totalCents: number, folio: string): SpeiPaymentDTO {
  return {
    kind: 'spei',
    clabe: '646180000000000008',
    bankName: 'STP (mock)',
    reference: folio.replace(/\D/g, '').padStart(7, '0'),
    amountCents: totalCents,
    amountRemainingCents: totalCents,
    expiresAt: new Date(Date.now() + 72 * 3_600_000).toISOString(),
    hostedInstructionsUrl: 'https://payments.stripe.com/mock/instructions',
  };
}

/**
 * `GET /checkout/shipping-rule` (§4-G.12 punto 5) — `public`, cacheable 5 min. Las `E` ya derivadas; informativo
 * (lo cobrado lo decide `session`). Sin Bearer: es público y no rechaza una sesión, pero no la necesita.
 */
export async function getPublicShippingRule(): Promise<PublicShippingRuleDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<PublicShippingRuleDTO>('/checkout/shipping-rule');
  const d = mockDirectShipDials();
  return delay({
    // Diales con IVA incluido (dueño 2026-10-24): la `E` exhibida ES el valor del dial.
    cardsOnlyFeeCents: d.cardsFeeCents,
    sealedFeeCents: d.sealedFeeCents,
    freeFromCents: d.freeFromCents,
    currency: 'MXN' as const,
    ivaIncluded: true as const,
    // §LAK A.2 / §SPEI B.3 (mock): el servidor real manda estos tres.
    pickupLak: MOCK_PICKUP_LAK,
    speiAvailable: mockSpeiAvailable(),
    speiTtlHours: 72,
  });
}

/**
 * C5 (BRIEF_MKT Ola 2) — la MISMA lectura de `GET /checkout/shipping-rule`, para el SERVIDOR (el `shippingDetails` del
 * JSON-LD de las fichas), con la caché de datos de Next que se le pase (el contrato la declara cacheable 5 min).
 * Función aparte y no un parámetro de `getPublicShippingRule`: esa va como `queryFn` y react-query le pasa su contexto.
 */
export async function getPublicShippingRuleForServer(server?: ServerReadOptions): Promise<PublicShippingRuleDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<PublicShippingRuleDTO>('/checkout/shipping-rule', serverInit(server));
  }
  return getPublicShippingRule();
}

/**
 * MOCK: réplica local de `computeDirectShipBreakdown` (contrato §4-G / ARCHITECTURE §5.1).
 *
 * ⭐ **Ya no tiene fórmula propia: delega en `computeBreakdown` con la línea de envío.** Tener dos
 * copias de la misma aritmética de dinero es cómo se consigue que una se arregle y la otra no —
 * y es justo lo que pasó aquí con el gross-up sin IVA de la comisión.
 *
 * ⚠️ **§M10-IVA.4 — bajo `IVA_INCLUSIVE` el envío TAMBIÉN lleva su IVA dentro**: `shippingFeeCents` llega
 * aquí YA exhibido (`E`, v1.109 con los diales con IVA incluido: `17500` sellado, `10000` solo cartas).
 */
function computeGuestBreakdown(subtotalCents: number, shippingFeeCents: number): BreakdownDTO {
  return computeBreakdown(subtotalCents, shippingFeeCents);
}

/**
 * Desglose del carrito de invitado (contrato POST /checkout/guest/quote, §4-G.1).
 * Read-only: NO reserva inventario. `shippingAddress` es opcional (la tarifa es fija y
 * nacional); si se envía, el backend valida MX (422 ADDRESS_NOT_MX).
 * Errores: 422 PRICE_PENDING, 409 ITEM_UNAVAILABLE, 422 ADDRESS_NOT_MX,
 * 400 VALIDATION_ERROR (carrito vacío o > 20 items), 409 ALREADY_AUTHENTICATED, 429.
 */
export async function getGuestCheckoutQuote(
  inventoryItemIds: string[],
  shippingAddress?: GuestAddressInput,
  /**
   * v1.68.1 (§4-R.5): el `checkoutToken` del intento anterior + el correo con el que se creó. Solo
   * con los dos válidos el quote reconoce la reserva PROPIA (`reservedByYou`, `ownReservation`);
   * token sin `email` ⇒ `400`, así que aquí viajan juntos o no viaja ninguno.
   */
  retry?: { retryOfCheckoutToken: string; email: string },
  /**
   * 💰 §AC.4 (aditivo): accesorios y decks del carrito v3. ⛔ Sin importes: el servidor pone precio, envío y
   * paquete (I-AC-3). El `pullToken` viaja SOLO aquí, en el cuerpo (§AC.8).
   */
  extras?: { accessoryLines?: AccessoryLineInput[]; deckPulls?: DeckPullInput[]; shippingQuoteId?: string; fulfillment?: OrderFulfillment },
  /** 💰 §DSC.6 (aditivo): el código del renglón «¿Tienes un código?». Sin él, el cuerpo es el de hoy (I-1). */
  discountCode?: string,
): Promise<GuestCheckoutQuoteResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<GuestCheckoutQuoteResponse>('/checkout/guest/quote', {
      method: 'POST',
      body: {
        inventoryItemIds,
        shippingAddress,
        ...(retry ? { retryOfCheckoutToken: retry.retryOfCheckoutToken, email: retry.email } : {}),
        ...(extras?.accessoryLines?.length ? { accessoryLines: extras.accessoryLines } : {}),
        ...(extras?.deckPulls?.length ? { deckPulls: extras.deckPulls } : {}),
        // §ENV3: con la cotización congelada, el desglose lleva SU envío (API_CONTRACT).
        ...(extras?.shippingQuoteId ? { shippingQuoteId: extras.shippingQuoteId } : {}),
        // §LAK A.2: con `pickup_lak` el desglose va con envío 0 (el servidor lo calcula; ⛔ el front no resta nada).
        ...(extras?.fulfillment === 'pickup_lak' ? { fulfillment: 'pickup_lak' } : {}),
        ...discountCodeField(discountCode),
      },
    });
  }
  // MOCK v1.21.3-quote-prune: MISMA poda por ítem que getCheckoutQuote (§4-G.1 comparte
  // la norma con §4). Carrito 100 % muerto ⇒ breakdown en CEROS con shippingFeeCents: 0.
  const unavailableItems: UnavailableCartItemDTO[] = inventoryItemIds
    .filter((id) => !fx.mockListings.some((l) => l.inventoryItemId === id))
    .map((id) => ({ inventoryItemId: id, cardName: null }));
  // v1.68.1 (§4-R.5): la reserva PROPIA se reconoce SOLO con `retryOfCheckoutToken` + `email`
  // válidos; sin ellos (token perdido / otra pestaña) es «ajena» y va a `unavailableItems` (R-7).
  const guestCaller: mockReservation.MockCaller = {
    kind: 'guest',
    email: retry?.email.trim().toLowerCase() ?? '',
    retryOfCheckoutToken: retry?.retryOfCheckoutToken,
  };
  const reservedByOthers = mockReservation.mockReservedByOthers(inventoryItemIds, guestCaller);
  for (const id of reservedByOthers) {
    const listing = fx.mockListings.find((l) => l.inventoryItemId === id);
    unavailableItems.push({ inventoryItemId: id, cardName: listing?.card.name ?? null });
  }
  const reservedByYou = new Set(mockReservation.mockReservedByYou(inventoryItemIds, guestCaller));
  const items = inventoryItemIds
    .filter((id) => !reservedByOthers.includes(id))
    .map((id) => fx.mockListings.find((l) => l.inventoryItemId === id))
    .filter((l): l is ListingDTO => !!l);
  // MOCK PPT-28: `localStorage['tcg.mock.pricePending']` = JSON de ids ⇒ esas piezas están en «precio pendiente»
  // (como el servidor: 422 con `details.items`, sin cotizar parcial). Sin la llave, solo `sellable: false`.
  const pendingIds: string[] = (() => {
    try {
      const raw = typeof window === 'undefined' ? null : window.localStorage.getItem('tcg.mock.pricePending');
      const v: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  })();
  const pending = items.find((l) => !l.sellable || pendingIds.includes(l.inventoryItemId));
  if (pending) {
    throw new ApiClientError(422, {
      code: 'PRICE_PENDING',
      message: 'Item price pending',
      details: { items: [{ inventoryItemId: pending.inventoryItemId, version: pending.version }] },
    });
  }
  const cardsSubtotal = items.reduce((s, l) => s + (l.displayPriceCents ?? 0), 0);
  // MOCK §AC.4: renglones de accesorio y paquetes (I-AC-1: el subtotal los incluye; envío de hoy, I-AC-5).
  const acc = mockAcc.mockQuoteAccessories(
    items.map((l) => l.inventoryItemId),
    extras?.accessoryLines,
    extras?.deckPulls,
    (slug) => (mockDecksMeta.mockDecksMetaList.data.some((d) => d.slug === slug) ? mockDecksMeta.mockDeckMetaDetail(slug) : null),
  );
  const subtotal = cardsSubtotal + acc.extraSubtotalCents;
  const nothing = items.length === 0 && acc.accessoryLines.length === 0;
  // 💰 v1.109 (§4-G.12): energía y paquetes cuentan como accesorio (D-ENV-3) ⇒ regla del sellado. TL-R2: un
  // `deckPull` cuenta SOLO si su paquete quedó aceptado (`acc.energyBundles`), igual que el backend
  // (`guest-checkout.service.ts`, `energyBundleCount: acc.energyBundles.length`); un pull sin paquete no es accesorio.
  // 💰 §DSC.4: con código, el descuento va ANTES de la regla de envío (umbral sobre `S'`, [D2]). Sin código, la de hoy.
  const priced = mockGuestPricing(items, acc, nothing, discountCode, retry ? `email:${retry.email.trim().toLowerCase()}` : null);
  // MOCK §LAK: recoger en Lak ⇒ envío 0 (el backend real lo calcula).
  const ship = extras?.fulfillment === 'pickup_lak' ? { ...priced.ship, feeCents: 0 } : priced.ship;
  const applied = priced.dsc?.applied ?? null;
  return delay({
    // v1.51-b: MISMA forma que §4 — `OrderItemCardDTO`, no el `CardDTO` del fixture. El
    // checkout de invitado pintaba el mismo hueco gris por la misma causa.
    items: items.map((l) => ({
      inventoryItemId: l.inventoryItemId,
      card: fx.orderItemCard(l),
      // §IDS.5 (v1.116⟨ids⟩): la versión y el acabado de cliente de la línea, del servidor.
      version: l.version,
      finishLabel: l.finishLabel,
      // §M10-IVA.3 — `unitPriceCents` ES el `P` congelado, y §M10-IVA.4(a) exige
      // `Σ unitPriceCents == subtotalCents` EXACTO, sin deriva. §DSC I-3: con código, el COBRADO.
      ...mockUnitPrice(l.inventoryItemId, l.displayPriceCents ?? 0, applied),
      ...(reservedByYou.has(l.inventoryItemId) ? { reservedByYou: true as const } : {}),
    })),
    fulfillmentMode: 'direct_ship' as const,
    ownReservation: mockReservation.mockOwnReservation(inventoryItemIds, guestCaller),
    breakdown: nothing ? zeroBreakdown(true) : computeGuestBreakdown(subtotal - (applied?.discountCents ?? 0), ship.feeCents),
    // v1.21.4-dual-breakdown (§4-G.1, N-12): SEGUNDO desglose para el destino BÓVEDA — solo
    // cartas, SIN envío (IVA solo sobre subtotal, gross-up sobre la base menor). Es EXACTAMENTE
    // computeCartBreakdown, que aquí es `computeBreakdown(subtotal)` (la réplica local que ya
    // existe). El backend real lo computa con el StripeFeeConfig real; el front no lo puede
    // derivar del `breakdown` de envío (fee no invertible), por eso viaja precomputado. Carrito
    // 100 % podado ⇒ ceros SIN `shippingFeeCents`.
    // §AC.4: `vaultBreakdown` = solo cartas, como hoy.
    vaultBreakdown: items.length === 0 ? zeroBreakdown() : computeBreakdown(cardsSubtotal),
    notices: { finalSale: true, invoiceByEmail: true, termsRequired: true },
    unavailableItems,
    accessoryLines: mockDiscountedAccessoryLines(acc.accessoryLines, applied),
    energyBundles: acc.energyBundles,
    energyBundleOffers: acc.energyBundleOffers,
    unavailableAccessories: acc.unavailableAccessories,
    unavailableBundles: acc.unavailableBundles,
    // MOCK: sin cajas con tarifa ⇒ tarifa de hoy (§AC.7, `null`).
    shippingBox: null,
    vaultExcludesAccessories: acc.accessoryLines.length + acc.energyBundles.length > 0,
    shippingRule: ship.rule,
    ...(priced.dsc ? { discount: priced.dsc.dto } : {}),
  });
}

/**
 * §DSC I-3 + proyección de línea (v1.110.3) — renglón de accesorio con código: `unitPriceCents` cobrado,
 * `lineTotalCents = q × cobrado`, y los «antes del descuento» que pinta la pantalla (`mockProjectAccessoryLine`).
 */
function mockDiscountedAccessoryLines<L extends { accessoryId: string; unitPriceCents: number; quantity: number; lineTotalCents: number }>(
  lines: L[],
  applied: { unitDiscounts: Map<string, number> } | null,
): L[] {
  return lines.map((l) => mockDsc.mockProjectAccessoryLine(l, applied?.unitDiscounts.get(l.accessoryId) ?? 0));
}

/**
 * MOCK §DSC.4 — pedido de invitado (envío directo): pasos 1-2 descuento ⇒ `S'`; 3 clase; 4 umbral sobre `S'`; 5 caja
 * (el mock no tiene cajas: `shippingBox: null`); 6 desglose sobre `S' + E`. Envío gratis (tipo c): no aplica con
 * `S ≥ T` (`ALREADY_FREE_SHIPPING`) ni con caja grande (`LARGE_BOX`); aplicado ⇒ `E = 0`, `shippingWaivedCents = E_clase`,
 * `freeShippingApplied: true`, `freeShippingRemainingCents: null`. Sin código ⇒ `mockGuestDirectShip` de hoy, intacto.
 */
function mockGuestPricing(
  items: ListingDTO[],
  acc: { accessoryLines: { accessoryId: string; unitPriceCents: number; quantity: number }[]; energyBundles: { deckSlug: string; priceCents: number }[] },
  nothing: boolean,
  discountCode: string | undefined,
  customer: string | null,
): { ship: DirectShipFee; dsc: ReturnType<typeof mockDsc.evaluateMockDiscount> | null } {
  const accessoryCount = nothing ? 0 : acc.accessoryLines.length + acc.energyBundles.length;
  const lines: mockDsc.DiscountLine[] = [
    ...items.map((l) => ({ id: l.inventoryItemId, kind: 'item' as const, scope: l.productType, priceCents: l.displayPriceCents ?? 0, quantity: 1 })),
    ...acc.accessoryLines.map((a) => ({ id: a.accessoryId, kind: 'accessory' as const, scope: 'accessory' as const, priceCents: a.unitPriceCents, quantity: a.quantity })),
    ...acc.energyBundles.map((b) => ({ id: b.deckSlug, kind: 'energy_bundle' as const, scope: null, priceCents: b.priceCents, quantity: 1 })),
  ];
  const S = lines.reduce((s, l) => s + l.priceCents * l.quantity, 0);
  if (!discountCode?.trim() || nothing) return { ship: mockGuestDirectShip(items, accessoryCount, S), dsc: null };
  return mockDiscountedDirectShip(lines, S, shippingRuleKindOf({ productTypes: items.map((l) => l.productType), accessoryCount }), discountCode, customer);
}

/**
 * MOCK §DSC.4 pasos 2-7 sobre unas líneas ya armadas (exportada para la paridad con las cifras del contrato, que dan
 * `S` y clase sin carrito). `box` = la caja de §AC.7 (`null` en el mock de hoy).
 */
export function mockDiscountedDirectShip(
  lines: mockDsc.DiscountLine[],
  S: number,
  kind: ReturnType<typeof shippingRuleKindOf>,
  discountCode: string,
  customer: string | null,
  box: { customerFeeCents: number } | null = null,
): { ship: DirectShipFee; dsc: ReturnType<typeof mockDsc.evaluateMockDiscount> } {
  const dials = mockDirectShipDials();
  let ship: DirectShipFee = directShipFeeOf(kind, S, dials, box);
  const dsc = mockDsc.evaluateMockDiscount(discountCode, {
    destination: 'direct_ship',
    customer,
    lines,
    close: ({ subtotalCents, freeShipping }) => {
      if (!freeShipping) {
        const s = directShipFeeOf(kind, subtotalCents, dials, box);
        return { ok: true, totalCents: computeGuestBreakdown(subtotalCents, s.feeCents).totalCents, shippingWaivedCents: 0 };
      }
      // Orden de §DSC.4 (v1.110.1): bóveda ⇒ NO_SHIPPING (lo decide `discountOf`) → caja grande ⇒ LARGE_BOX (se
      // cobra completa) → `E` sin código ya es 0 (`S ≥ T` o dial de la clase en 0) ⇒ ALREADY_FREE_SHIPPING: nunca se
      // gasta un uso con `shippingWaivedCents = 0`.
      if (box !== null && box.customerFeeCents > dials.sealedFeeCents) return { ok: false, reason: 'LARGE_BOX' };
      const eNoCode = directShipFeeOf(kind, S, dials, null).feeCents;
      if (eNoCode === 0) return { ok: false, reason: 'ALREADY_FREE_SHIPPING' };
      return { ok: true, totalCents: computeGuestBreakdown(subtotalCents, 0).totalCents, shippingWaivedCents: eNoCode };
    },
  });
  if (dsc.applied) {
    ship = dsc.applied.freeShipping
      ? {
          feeCents: 0,
          rule: { kind, freeFromCents: kind ? dials.freeFromCents : null, freeShippingRemainingCents: null, freeShippingApplied: true, boxFeeApplies: false },
        }
      : directShipFeeOf(kind, S - dsc.applied.discountCents, dials, box);
  }
  return { ship, dsc };
}

/**
 * Crea el pedido de invitado (contrato POST /checkout/guest/session, §4-G.2): reserva los
 * items, crea la Order (userId=null, guestEmail, direct_ship) y UN solo PaymentIntent por
 * cartas + envío + IVA + fee. TOCA DINERO.
 *
 * Devuelve `checkoutToken` + `checkoutTokenExpiresAt` (v1.21.1, §4-G.7a): token de VIDA
 * CORTA (120 min) para el `return_url` del 3DS y la confirmación. NO es el enlace de
 * seguimiento —ese lo manda el correo del settle y dura 90 días—, así que el front no debe
 * invitar a guardarlo ni a marcarlo como favorito. Pasadas las 2 h, esa URL cae en la
 * pantalla neutra, desde donde se puede pedir un enlace nuevo (§4-G.4).
 *
 * `fulfillmentMode: "vault"` → **422 VAULT_REQUIRES_ACCOUNT** con `details.upsell=true`:
 * el front lo trata como UPSELL (crear cuenta sin salir del checkout), NUNCA como error.
 * Otros errores: 400 VALIDATION_ERROR, 422 ADDRESS_NOT_MX, 422 PRICE_PENDING,
 * 409 ITEM_UNAVAILABLE, 409 ALREADY_AUTHENTICATED, 429, 503 PAYMENT_PROVIDER_UNAVAILABLE.
 * NO aplica 403 EMAIL_NOT_VERIFIED (no hay cuenta que verificar).
 */
export async function createGuestCheckoutSession(
  input: GuestCheckoutSessionRequest,
): Promise<GuestCheckoutSessionResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<GuestCheckoutSessionResponse>('/checkout/guest/session', {
      method: 'POST',
      // §MKT.H.2: `measurement` opcional; con el modo `off` (o sin elección) no viaja.
      body: { ...input, ...measurementBodyField(), ...visitOriginBodyField() },
      headers: { 'Idempotency-Key': idempotencyKey() },
    });
  }
  // MOCK: replica los rechazos del contrato que el front debe saber manejar.
  if (input.fulfillmentMode === 'vault') {
    throw new ApiClientError(422, {
      code: 'VAULT_REQUIRES_ACCOUNT',
      message: 'Vault requires an account',
      details: { upsell: true, reason: 'VAULT_REQUIRES_ACCOUNT' },
    });
  }
  const reject = mockGuestSessionReject();
  if (reject) throw new ApiClientError(400, { ...reject, message: reject.code });
  const pickupLak = input.fulfillment === 'pickup_lak';
  // §CONTACTO §3.1: la dirección es obligatoria también para recoger en persona.
  if (input.shippingAddress?.country !== 'MX') {
    throw new ApiClientError(422, { code: 'ADDRESS_NOT_MX', message: 'Address must be in Mexico' });
  }
  if (input.paymentMethod === 'spei' && !mockSpeiAvailable()) {
    throw new ApiClientError(409, { code: 'SPEI_UNAVAILABLE', message: 'SPEI is not available' });
  }
  const items = input.inventoryItemIds
    .map((id) => fx.mockListings.find((l) => l.inventoryItemId === id))
    .filter((l): l is ListingDTO => !!l);
  const pending = items.find((l) => !l.sellable);
  if (pending) throw new ApiClientError(422, { code: 'PRICE_PENDING', message: 'Item price pending' });
  // MOCK §AC.4: la sesión es ESTRICTA (nunca poda): accesorio no disponible ⇒ 409 antes de crear nada.
  try {
    mockAcc.mockAssertSessionAccessories(input.accessoryLines);
  } catch (e) {
    throw mockAccError(e);
  }
  const accSession = mockAcc.mockQuoteAccessories(
    input.inventoryItemIds,
    input.accessoryLines,
    input.deckPulls?.filter((p) => p.withEnergyBundle),
    (slug) => (mockDecksMeta.mockDecksMetaList.data.some((d) => d.slug === slug) ? mockDecksMeta.mockDeckMetaDetail(slug) : null),
  );
  const badBundle = accSession.unavailableBundles[0];
  if (badBundle) {
    throw new ApiClientError(422, { code: 'ENERGY_BUNDLE_INVALID', message: 'bundle', details: { index: badBundle.index, deckSlug: badBundle.deckSlug, reason: badBundle.reason } });
  }
  const subtotal = items.reduce((s, l) => s + (l.displayPriceCents ?? 0), 0) + accSession.extraSubtotalCents;
  // ENV-3: la sesión cobra con la MISMA función que el quote.
  // TL-R2: como el quote y el backend (`part.bundles.length`): solo los paquetes aceptados, no todo `deckPulls`.
  // 💰 §DSC.4/§DSC.6: la MISMA composición que el quote, con el cliente conocido (correo normalizado); si el código ya no
  // aplica ⇒ 422/429 ANTES de crear nada.
  const sessionEmail = input.email.trim().toLowerCase();
  const priced = mockGuestPricing(items, accSession, false, input.discountCode, `email:${sessionEmail}`);
  if (priced.dsc && !priced.dsc.applied) throw mockDiscountSessionError(priced.dsc.dto);
  const ship = pickupLak ? { ...priced.ship, feeCents: 0 } : priced.ship;
  const discountedSubtotal = subtotal - (priced.dsc?.applied?.discountCents ?? 0);
  // v1.68 (§4-R.3): la reserva propia existe SOLO con `retryOfCheckoutToken` válido y el mismo
  // correo; sin él, conducta de hoy (una reserva viva suya cuenta como ajena ⇒ ITEM_UNAVAILABLE).
  const email = input.email.trim().toLowerCase();
  // MOCK: en real son 32 bytes base64url; el prefijo `mock-` lo reconoce el track mock. El reuso
  // también emite uno nuevo (`rotate: false`), así que se acuña antes de decidir.
  const checkoutToken = `mock-guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-checkout-token`;
  const outcome = mockCheckoutSessionOutcome(
    input.inventoryItemIds,
    { kind: 'guest', email, retryOfCheckoutToken: input.retryOfCheckoutToken },
    discountedSubtotal,
    { email, checkoutToken, shippingFeeCents: ship.feeCents },
  );
  const dscApplied = priced.dsc?.applied && priced.dsc.dto.outcome === 'applied' ? { applied: priced.dsc.applied, dto: priced.dsc.dto } : null;
  if (dscApplied) {
    mockDsc.reserveMockDiscount({
      codeId: dscApplied.applied.codeId,
      customer: `email:${sessionEmail}`,
      kind: 'order',
      folio: outcome.orderNumber ?? outcome.orderId,
      discountCents: dscApplied.applied.discountCents,
      shippingWaivedCents: dscApplied.dto.shippingWaivedCents,
      totalCents: outcome.breakdown.totalCents,
    });
  }
  return delay({
    orderId: outcome.orderId,
    orderNumber: outcome.orderNumber ?? 'TCG-000123',
    breakdown: outcome.breakdown,
    checkoutToken,
    // MOCK: TTL corto del contrato (GUEST_CHECKOUT_TOKEN_TTL_MIN = 120 min).
    checkoutTokenExpiresAt: new Date(Date.now() + 120 * 60_000).toISOString(),
    // §SPEI B.3: con `spei` NO hay `clientSecret`; viene el bloque `payment` con la CLABE.
    ...(input.paymentMethod === 'spei'
      ? { payment: mockSpeiPayment(outcome.breakdown.totalCents, outcome.orderNumber ?? 'TCG-000123') }
      : { stripe: outcome.stripe }),
    ...(pickupLak ? { fulfillment: 'pickup_lak' as const } : {}),
    reused: outcome.reused,
    reservedUntil: outcome.reservedUntil,
    supersededOrderIds: outcome.supersededOrderIds,
    ...(dscApplied ? { discount: dscApplied.dto } : {}),
  });
}

/**
 * Vista pública de seguimiento (contrato POST /orders/guest/track, §4-G.3). Es un POST a
 * propósito: el token va en el CUERPO para que no aparezca en access logs, `Referer`,
 * historial ni cachés.
 *
 * Errores NEUTROS para la UI: 404 INVALID_TOKEN, 410 TOKEN_EXPIRED, 410 TOKEN_REVOKED,
 * 429 RATE_LIMITED. La pantalla es LA MISMA para todos (criterio 52/53): el front no
 * ramifica el mensaje por código.
 */
export async function trackGuestOrder(token: string): Promise<GuestOrderTrackingDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<GuestOrderTrackingDTO>('/orders/guest/track', { method: 'POST', body: { token } });
  }
  // MOCK determinista (para demo y E2E sin backend):
  //   token con "expired"/"revoked" → 410; token que empieza con "mock" → pedido demo;
  //   cualquier otro → 404 INVALID_TOKEN. El BACKEND es la autoridad real.
  if (token.includes('expired')) {
    throw new ApiClientError(410, { code: 'TOKEN_EXPIRED', message: 'Link expired' });
  }
  if (token.includes('revoked')) {
    throw new ApiClientError(410, {
      code: 'TOKEN_REVOKED',
      message: 'Link revoked',
      details: { reason: 'CLAIMED' },
    });
  }
  if (!token.startsWith('mock')) {
    throw new ApiClientError(404, { code: 'INVALID_TOKEN', message: 'Invalid link' });
  }
  const listings = fx.mockListings.filter((l) => l.sellable).slice(0, 2);
  // MOCK §DSC.6 (914): un token `mock…discount…` sirve el mismo pedido cobrado con `SEPT10`, calculado por `discountOf`
  // del simulador (TL-DSC-6: ⛔ ninguna fórmula propia aquí): `unitPriceCents` = cobrado, `unitDiscountCents` = la rebaja,
  // `unitPriceBeforeDiscountCents` el exhibido, `subtotalCents` = Σ cobrado (I-3). Sin esa marca, nada de eso (I-1).
  const withCode = token.includes('discount');
  const S = listings.reduce((s, l) => s + (l.displayPriceCents ?? 0), 0);
  const dscLines: mockDsc.DiscountLine[] = listings.map((l) => ({
    id: l.inventoryItemId,
    kind: 'item',
    scope: l.productType,
    priceCents: l.displayPriceCents ?? 0,
    quantity: 1,
  }));
  const dsc = withCode ? mockDsc.discountOf(dscLines, mockDsc.MOCK_SEPT10_RULE, 'direct_ship') : null;
  const applied = dsc?.ok ? dsc : null;
  const unitDiscount = (l: (typeof listings)[number]) => applied?.unitDiscounts.get(l.inventoryItemId) ?? 0;
  const discountCents = applied?.discountCents ?? 0;
  const subtotal = S - discountCents;
  const shipped = token.includes('shipped');
  return delay<GuestOrderTrackingDTO>({
    orderNumber: 'TCG-000123',
    status: shipped ? 'enviado' : 'preparando',
    placedAt: '2026-08-16T18:20:00.000Z',
    paidAt: '2026-08-16T18:21:10.000Z',
    emailMasked: 'j***@***.com',
    items: listings.map((l) => ({
      name: l.card.name,
      setName: l.card.setName,
      number: l.card.number,
      finish: l.finish,
      productType: l.productType,
      rawCondition: l.rawCondition,
      sealedSubtype: l.sealedSubtype,
      gradingCompany: l.gradingCompany,
      gradeValue: l.gradeValue,
      imageSmallUrl: l.card.imageSmallUrl,
      // §M10-IVA.3 — `unitPriceCents` ES el `P` congelado, y §M10-IVA.4(a) exige
      // `Σ unitPriceCents == subtotalCents` EXACTO, sin deriva.
      ...mockDsc.mockProjectUnit(l.displayPriceCents ?? 0, unitDiscount(l)),
    })),
    ...(applied
      ? { discount: { code: 'SEPT10', kind: 'percent' as const, merchandiseBeforeDiscountCents: S, discountCents, shippingWaivedCents: 0 } }
      : {}),
    // Pedido demo de solo cartas: la tarifa con la que se cobró (§4-G.12 punto 6: congelada; aquí, la regla vigente).
    breakdown: computeGuestBreakdown(subtotal, mockGuestDirectShip(listings, 0, subtotal).feeCents),
    shipping: {
      city: 'Guadalajara',
      state: 'Jalisco',
      postalCodeMasked: '***45',
      recipientNameMasked: 'Juan P.',
      carrier: shipped ? 'Estafeta' : undefined,
      trackingNumber: shipped ? '7712 4498 0021' : undefined,
      shippedAt: shipped ? '2026-08-17T15:00:00.000Z' : undefined,
    },
    payment: { brand: 'visa', last4: '4242' },
    claim: { available: true },
    support: { evidenceContact: 'soporte@tcghunt.mx', disputeWindowDays: 7 },
    // Relativo al reloj (enlace de correo = 90 días): una fecha fija caducaba sola y encendía el aviso de enlace temporal.
    tokenExpiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
  });
}

/**
 * Reenvía al correo DEL PEDIDO (nunca a otro) un enlace nuevo, rotando los anteriores
 * (contrato POST /orders/guest/resend-link, §4-G.4).
 *
 * Responde SIEMPRE `202 { status: "ACCEPTED" }`, exista o no el pedido/correo/token: es
 * anti-oráculo (criterio 53). El front debe pintar el MISMO mensaje neutro siempre,
 * incluido el 429. `email` a secas nunca se acepta: va junto con `orderNumber`.
 */
export async function resendGuestTrackingLink(
  input: GuestResendLinkRequest,
): Promise<GuestResendLinkResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<GuestResendLinkResponse>('/orders/guest/resend-link', {
      method: 'POST',
      body: input,
    });
  }
  return delay<GuestResendLinkResponse>({ status: 'ACCEPTED' }, 400);
}

/**
 * Pedidos de invitado sin reclamar cuyo `guestEmail` == correo VERIFICADO de la sesión
 * (contrato GET /orders/claimable, §4-G.9). Nunca acepta un correo como parámetro (no es
 * oráculo). Err: 401, 403 EMAIL_NOT_VERIFIED.
 */
export async function getClaimableOrders(): Promise<ClaimableOrderDTO[]> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const res = await apiRequest<{ data: ClaimableOrderDTO[] }>('/orders/claimable');
    return res.data;
  }
  // MOCK v1.67: `[]` por defecto (candado CA-4: cero nodos). Con la bandera
  // `localStorage['tcg.mock.claimable']='1'` sirve los pedidos del fixture que AÚN no se reclamaron
  // en esta sesión (los reclamados se anotan en `tcg.mock.claimed` y no vuelven tras recargar).
  return delay<ClaimableOrderDTO[]>(mockClaimablePool());
}

const MOCK_CLAIMABLE_FLAG = 'tcg.mock.claimable';
const MOCK_CLAIMED_KEY = 'tcg.mock.claimed';

function mockClaimedIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(MOCK_CLAIMED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function mockClaimablePool(): ClaimableOrderDTO[] {
  if (typeof window === 'undefined') return [];
  if (window.localStorage.getItem(MOCK_CLAIMABLE_FLAG) !== '1') return [];
  const claimed = new Set(mockClaimedIds());
  return fx.mockClaimableOrders.filter((o) => !claimed.has(o.orderId)).map((o) => ({ ...o }));
}

/**
 * Vincula pedidos de invitado a la cuenta en sesión (contrato POST /orders/claim, §4-G.9).
 * Exige `emailVerified` (403 EMAIL_NOT_VERIFIED). Es PARCIAL-TOLERANTE: HTTP 200 con
 * `failed[]` por pedido (`ORDER_ALREADY_CLAIMED` | `CLAIM_EMAIL_MISMATCH` | `NOT_FOUND`).
 * El reclamo NO cambia destino, precio, políticas ni estado del pedido (criterio 54).
 */
export async function claimGuestOrders(orderIds: string[], phone?: string): Promise<ClaimOrdersResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    // §CELULAR-ALTA §6.5: `phone` opcional; el servidor lo pide (422 `PHONE_REQUIRED`) solo si ni cuenta ni pedido lo traen.
    return apiRequest<ClaimOrdersResponse>('/orders/claim', {
      method: 'POST',
      body: phone ? { orderIds, phone } : { orderIds },
    });
  }
  // MOCK: `tcg.mock.claimNeedsPhone=1` ⇒ la cuenta y el pedido no traen celular ⇒ 422 hasta que llegue uno válido.
  if (typeof window !== 'undefined' && window.localStorage.getItem('tcg.mock.claimNeedsPhone') === '1' && !isValidMxPhone(phone)) {
    throw new ApiClientError(422, { code: 'PHONE_REQUIRED', message: 'Phone required', details: { field: 'phone' } });
  }
  // MOCK: parcial-tolerante como el contrato — los ids que no están en el pool vienen en `failed`
  // (`NOT_FOUND`); los reclamados se vacían del pool (la siguiente consulta viene sin ellos).
  const pool = new Set(mockClaimablePool().map((o) => o.orderId));
  const claimed = orderIds.filter((id) => pool.has(id));
  const failed = orderIds.filter((id) => !pool.has(id)).map((orderId) => ({ orderId, code: 'NOT_FOUND' as const }));
  if (typeof window !== 'undefined' && claimed.length > 0) {
    window.localStorage.setItem(MOCK_CLAIMED_KEY, JSON.stringify([...mockClaimedIds(), ...claimed]));
  }
  // MOCK: el doble no tiene libreta de servidor que llenar (§4-G.9c lo hace el backend) ⇒ 0 direcciones.
  return delay<ClaimOrdersResponse>({ claimed, failed, addressesSaved: 0 }, 400);
}

// ──────────────────────────────────────────────────────────────────────────────────────────────
// 💰 §AC — ACCESORIOS, ENERGÍAS Y PAQUETE (API_CONTRACT §AC.3/.9/.10/.11; FRONTEND_NOTES §107).
// ⛔ Ningún cuerpo lleva importes de compra. Las respuestas que el contrato NO especifica (PATCH/POST del
// panel, stock, activar, PATCH de palomeo) se tipan `unknown`/`void` y la pantalla RE-LEE el recurso.
// ──────────────────────────────────────────────────────────────────────────────────────────────

/** Traduce el error del simulador de accesorios al `ApiClientError` del contrato. */
function mockAccError(e: unknown): unknown {
  if (e instanceof mockAcc.MockAccessoryError) {
    return new ApiClientError(e.status, { code: e.code, message: e.code, details: e.details });
  }
  return e;
}
async function mockAccCall<T>(fn: () => T): Promise<T> {
  try {
    return await delay(fn());
  } catch (e) {
    throw mockAccError(e);
  }
}

/** `GET /accessories` (§AC.3, público). `pageSize` 24 (§AC-UX.2). */
export async function getAccessories(
  params: {
    category?: AccessoryCategory;
    q?: string;
    page?: number;
    pageSize?: number;
  },
  server?: ServerReadOptions,
): Promise<AccessoryListResponse> {
  const query = { category: params.category, q: params.q, page: params.page ?? 1, pageSize: params.pageSize ?? 24 };
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<AccessoryListResponse>('/accessories', { query, ...serverInit(server) });
  return mockAccCall(() => mockAcc.mockListAccessories(query));
}

/** `GET /accessories/:id` (§AC.3). Inexistente o inactivo ⇒ `404 ACCESSORY_NOT_FOUND`. */
export async function getAccessory(id: string): Promise<AccessoryDetailDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<AccessoryDetailDTO>(`/accessories/${encodeURIComponent(id)}`);
  return mockAccCall(() => mockAcc.mockGetAccessory(id));
}

/** `GET /accessories/suggestions?exclude=<id>,<id>&seed=` (§SURTIDO). ⛔ Nunca energías (las filtra el servidor). */
export async function getAccessorySuggestions(exclude: string[], seed?: number): Promise<AccessorySuggestionsResponse> {
  const ids = exclude.slice(0, 50);
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AccessorySuggestionsResponse>('/accessories/suggestions', {
      query: { exclude: ids.length ? ids.join(',') : undefined, seed },
    });
  }
  return mockAccCall(() => ({ items: mockAcc.mockSuggestions(ids, fx.mockSettings.accessorySuggestionCount ?? 3, seed) }));
}

/** `GET /admin/accessories` (§AC.11, operador+). */
export async function listAdminAccessories(params: AdminAccessoryListParams = {}): Promise<AdminAccessoryListResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AdminAccessoryListResponse>('/admin/accessories', {
      query: {
        category: params.category,
        q: params.q,
        active: params.active === undefined ? undefined : String(params.active),
        soldOut: params.soldOut ? 'true' : undefined,
        page: params.page,
      },
    });
  }
  return mockAccCall(() => mockAcc.mockAdminList(params));
}

/** `GET /admin/accessories/:id` (§AC.11). `unitCostCents` AUSENTE para el operador. */
export async function getAdminAccessory(id: string): Promise<AdminAccessoryDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<AdminAccessoryDTO>(`/admin/accessories/${encodeURIComponent(id)}`);
  return mockAccCall(() => {
    const a = mockAcc.mockAdminGet(id);
    if (getStoredUser()?.role === 'vault_operator' || mockRoleIsOperator()) delete a.unitCostCents;
    return a;
  });
}

/** MOCK: el rol del simulador (dial «Ver como» de `RoleProvider`). */
function mockRoleIsOperator(): boolean {
  return typeof window !== 'undefined' && window.localStorage.getItem('tcg.role') === 'vault_operator';
}

/** `POST /admin/accessories` (§AC.11). Nace inactivo. Operador con campo ★ ⇒ `403 FORBIDDEN_FIELD`. `201 AdminAccessoryDTO`. */
export async function createAdminAccessory(body: AdminAccessoryCreateRequest): Promise<AdminAccessoryDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<AdminAccessoryDTO>('/admin/accessories', { method: 'POST', body });
  return mockAccCall(() => mockAcc.mockAdminCreate(body, !mockRoleIsOperator()));
}

/** `PATCH /admin/accessories/:id` (§AC.11). v1.86.3 (§AC.19.2): `200 AdminAccessoryDTO` (sin cambios ⇒ la fila tal cual). */
export async function updateAdminAccessory(id: string, body: AdminAccessoryWriteFields): Promise<AdminAccessoryDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<AdminAccessoryDTO>(`/admin/accessories/${encodeURIComponent(id)}`, { method: 'PATCH', body });
  return mockAccCall(() => mockAcc.mockAdminPatch(id, body, !mockRoleIsOperator()));
}

/**
 * `POST /admin/accessories/:id/activate` (★). `422 ACCESSORY_NOT_ACTIVATABLE {missing}` · `409 ENERGY_TYPE_TAKEN`.
 * v1.86.3 (§AC.19.2): `200 AdminAccessoryDTO` (ya activo ⇒ idempotente).
 */
export async function activateAdminAccessory(id: string): Promise<AdminAccessoryDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<AdminAccessoryDTO>(`/admin/accessories/${encodeURIComponent(id)}/activate`, { method: 'POST' });
  return mockAccCall(() => mockAcc.mockAdminActivate(id, true));
}

/** `POST /admin/accessories/:id/deactivate` (★). Siempre. v1.86.3 (§AC.19.2): `200 AdminAccessoryDTO`. */
export async function deactivateAdminAccessory(id: string): Promise<AdminAccessoryDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<AdminAccessoryDTO>(`/admin/accessories/${encodeURIComponent(id)}/deactivate`, { method: 'POST' });
  return mockAccCall(() => mockAcc.mockAdminActivate(id, false));
}

/** `DELETE /admin/accessories/:id` (★). Con ventas ⇒ `409 ACCESSORY_HAS_SALES`; si no ⇒ `204`. */
export async function deleteAdminAccessory(id: string): Promise<void> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<void>(`/admin/accessories/${encodeURIComponent(id)}`, { method: 'DELETE' });
  return mockAccCall(() => mockAcc.mockAdminDelete(id));
}

/** `POST /admin/accessories/:id/photo` (operador+): `multipart/form-data`, campo `file`. `200 AdminAccessoryDTO`. */
export async function uploadAccessoryPhoto(id: string, file: File): Promise<AdminAccessoryDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    const form = new FormData();
    form.append('file', file);
    return apiRequestMultipart<AdminAccessoryDTO>(`/admin/accessories/${encodeURIComponent(id)}/photo`, form);
  }
  return mockAccCall(() => mockAcc.mockAdminPhoto(id, file));
}

/** `POST /admin/accessories/:id/stock` (operador+). v1.86.3 (§AC.19.2): `200 AdminAccessoryDTO`. */
export async function postAccessoryStock(id: string, body: AccessoryStockRequest): Promise<AdminAccessoryDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<AdminAccessoryDTO>(`/admin/accessories/${encodeURIComponent(id)}/stock`, { method: 'POST', body });
  return mockAccCall(() => mockAcc.mockAdminStock(id, body, getStoredUser()?.name ?? null));
}

/** `GET /admin/accessories/:id/stock-movements?page=` (operador+). */
export async function listAccessoryStockMovements(id: string, page = 1): Promise<AccessoryStockMovementsResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<AccessoryStockMovementsResponse>(`/admin/accessories/${encodeURIComponent(id)}/stock-movements`, { query: { page } });
  }
  return mockAccCall(() => mockAcc.mockAdminMovements(id, page));
}

/**
 * `PATCH /admin/shipments/:id/prep-accessory-lines/:lineId` (§AC.9, operador+). ⛔ No mueve dinero ni
 * existencias. v1.86.3 (§AC.19.5): `200 {changed, line, preparation}` — la tarjeta aplica lo devuelto.
 */
export async function setShipPrepAccessoryLine(
  shipmentId: string,
  lineId: string,
  body: SetShipPrepAccessoryLineRequest,
): Promise<SetShipPrepAccessoryLineResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<SetShipPrepAccessoryLineResponse>(`/admin/shipments/${shipmentId}/prep-accessory-lines/${lineId}`, {
      method: 'PATCH',
      body,
    });
  }
  // MOCK: el simulador de preparación no modela renglones de accesorio (la cola mock no trae ninguno), así que
  // ningún renglón existe: `404`, como respondería el servidor con una línea que no es de ese envío (§AC.19.5 paso 2).
  return delay(undefined).then(() => {
    throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Accessory line not found' });
  });
}

/**
 * 💰 `POST /admin/orders/:id/accessory-lines/:lineId/refund-delivered` (§AC.10 (2), `@MoneyOut`, súper-admin).
 * Cuerpo `{ quantity, reason, note? }` — ⛔ sin importe: lo calcula el servidor.
 */
export async function refundAccessoryLineDelivered(
  orderId: string,
  lineId: string,
  body: RefundAccessoryLineDeliveredRequest,
): Promise<RefundAccessoryLineDeliveredResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<RefundAccessoryLineDeliveredResponse>(`/admin/orders/${orderId}/accessory-lines/${lineId}/refund-delivered`, {
      method: 'POST',
      body,
    });
  }
  // MOCK: sin simulador de reembolsos de accesorio; el detalle se re-lee.
  return delay({ refund: undefined as never });
}

// ============================================================================
// ⭐ v1.87⟨wishlist⟩ + errata v1.87.1 — §WSH Lista de deseos (API_CONTRACT §WSH.4, §WSH.6, §WSH.8).
// Rama mock: `mock/wishlist.ts` (servidor falso con las cifras del contrato). ⛔ El front no calcula pesos.
// ============================================================================

/** `GET /wishlist` — `401`. */
export async function getWishlist(): Promise<WishlistResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<WishlistResponse>('/wishlist');
  return delay(null).then(() => wishlistMock.mockGetWishlist());
}

/** ⭐ v1.87.1 `GET /wishlist/preview?cardId=` — pesos de cada % antes de guardar (0 escrituras). */
export async function getWishlistPreview(cardId: string): Promise<WishlistPreviewResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<WishlistPreviewResponse>('/wishlist/preview', { query: { cardId } });
  return delay(null).then(() => wishlistMock.mockGetWishlistPreview(cardId));
}

/** `POST /wishlist` — `409 WISHLIST_DUPLICATE {wishlistItemId,maxPct}`, `422 WISHLIST_LIMIT_REACHED {limit,count}`, `422 FINISH_NOT_AVAILABLE`. */
export async function addWishlistItem(body: WishlistCreateRequest): Promise<WishlistItemDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<WishlistItemDTO>('/wishlist', { method: 'POST', body });
  return delay(null).then(() => wishlistMock.mockAddWishlistItem(body));
}

/** `PATCH /wishlist/:id { maxPct }` — `404` si no es de la cuenta. */
export async function updateWishlistItem(id: string, maxPct: WishlistMaxPct): Promise<WishlistItemDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<WishlistItemDTO>(`/wishlist/${encodeURIComponent(id)}`, { method: 'PATCH', body: { maxPct } });
  }
  return delay(null).then(() => wishlistMock.mockUpdateWishlistItem(id, maxPct));
}

/** `DELETE /wishlist/:id` — `204`; `404` si no es de la cuenta. */
export async function removeWishlistItem(id: string): Promise<void> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    await apiRequest<void>(`/wishlist/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return;
  }
  return delay(null).then(() => wishlistMock.mockRemoveWishlistItem(id));
}

/** `PUT /wishlist/alerts { paused }`. */
export async function setWishlistAlertsPaused(paused: boolean): Promise<{ alertsPaused: boolean }> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<{ alertsPaused: boolean }>('/wishlist/alerts', { method: 'PUT', body: { paused } });
  }
  return delay(null).then(() => wishlistMock.mockSetWishlistAlerts(paused));
}

/**
 * `POST /wishlist/mail-actions` (`@Public`, 10/min por IP). ⭐ v1.87.1: NO depende del dial. `404 WISHLIST_LINK_INVALID`
 * no dice por qué. ⛔ Nunca se llama al cargar la página: solo con el clic de confirmación (WSH-UX-7).
 */
export async function postWishlistMailAction(body: WishlistMailActionRequest): Promise<WishlistMailActionResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<WishlistMailActionResponse>('/wishlist/mail-actions', { method: 'POST', body });
  }
  return delay(null).then(() => wishlistMock.mockWishlistMailAction(body));
}

/** `GET /admin/reports/wishlist-demand` (`super_admin`). Solo `sort`/`dir` viajan (v1.87.1: filtros en el navegador). */
export async function getWishlistDemand(params: WishlistDemandParams = {}): Promise<WishlistDemandResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<WishlistDemandResponse>('/admin/reports/wishlist-demand', {
      query: { sort: params.sort, dir: params.sort ? params.dir : undefined },
    });
  }
  return delay(null).then(() => {
    const body = wishlistMock.mockWishlistDemand(params);
    // MOCK: el simulador no expone su dial de traslación; la lista de compra no lo pinta (solo viaja en el DTO admin).
    return { ...body, dials: { ...body.dials, ivaTransferPct: 100 } };
  });
}

/** `GET /admin/reports/wishlist-demand/export.csv` — mismas filas y orden que el JSON (criterio 822), siempre completo. */
export async function exportWishlistDemandCsv(params: WishlistDemandParams = {}): Promise<BlobResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return requestBlob('/admin/reports/wishlist-demand/export.csv', {
      query: { sort: params.sort, dir: params.sort ? params.dir : undefined },
    });
  }
  return delay(null).then(() => ({
    blob: new Blob([wishlistMock.mockWishlistDemandCsv(params)], { type: 'text/csv;charset=utf-8' }),
    filename: null,
  }));
}


// ---------------------------------------------------------------------------------------------------------------
// 💰 §DSC.7 (v1.110) — panel «Códigos de descuento», solo `super_admin` (operador ⇒ `403 FORBIDDEN`).
// El mock replica el `403` con el rol de demo (`tcg.role`), los `409` de bloqueo y la paginación (50, tope 100).
// ---------------------------------------------------------------------------------------------------------------

function mockDscCall<T>(fn: () => T): Promise<T> {
  return delay(null).then(() => {
    if (!mockRoleIsOwner()) throw new ApiClientError(403, { code: 'FORBIDDEN', message: 'Super admin only' });
    try {
      return fn();
    } catch (e) {
      if (e instanceof mockDsc.MockDiscountError) {
        throw new ApiClientError(e.status, { code: e.code, message: e.code, ...(e.details ? { details: e.details } : {}) });
      }
      throw e;
    }
  });
}

export interface DiscountCodeListParams {
  status?: DiscountCodeStatus;
  state?: DiscountCodeStateFilter;
  batchId?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

/** `GET /admin/discount-codes` — sin `batchId` excluye los códigos de lote (la lista los pinta plegados por lote). */
export async function listDiscountCodes(params: DiscountCodeListParams = {}): Promise<DiscountCodeListResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<DiscountCodeListResponse>('/admin/discount-codes', {
      query: { status: params.status, state: params.state, batchId: params.batchId, q: params.q, page: params.page, pageSize: params.pageSize },
    });
  }
  return mockDscCall(() => {
    const all = mockDsc.mockListCodes(params);
    const page = params.page ?? 1;
    const pageSize = Math.min(params.pageSize ?? 50, 100);
    return { data: all.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: all.length };
  });
}

export async function getDiscountCode(id: string): Promise<DiscountCodeDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<DiscountCodeDTO>(`/admin/discount-codes/${encodeURIComponent(id)}`);
  return mockDscCall(() => mockDsc.mockGetCode(id));
}

/** `POST /admin/discount-codes` — `409 DISCOUNT_CODE_TAKEN` · `422 VALIDATION_ERROR`. */
export async function createDiscountCode(body: DiscountCodeCreateRequest): Promise<DiscountCodeDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<DiscountCodeDTO>('/admin/discount-codes', { method: 'POST', body });
  return mockDscCall(() => mockDsc.mockCreateCode(body));
}

/** `PATCH /admin/discount-codes/:id` — `409 DISCOUNT_CODE_LOCKED { lockedFields }` · `409 …LIMIT_BELOW_USES { inUse }`. */
export async function patchDiscountCode(id: string, body: DiscountCodePatchRequest): Promise<DiscountCodeDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<DiscountCodeDTO>(`/admin/discount-codes/${encodeURIComponent(id)}`, { method: 'PATCH', body });
  }
  return mockDscCall(() => mockDsc.mockPatchCode(id, body));
}

/** `POST /admin/discount-codes/:id/pause|resume` — idempotente. */
export async function setDiscountCodePaused(id: string, paused: boolean): Promise<DiscountCodeDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<DiscountCodeDTO>(`/admin/discount-codes/${encodeURIComponent(id)}/${paused ? 'pause' : 'resume'}`, { method: 'POST' });
  }
  return mockDscCall(() => mockDsc.mockSetCodeStatus(id, paused ? 'paused' : 'active'));
}

/** `GET /admin/discount-code-batches`. */
export async function listDiscountCodeBatches(page = 1): Promise<DiscountCodeBatchListResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<DiscountCodeBatchListResponse>('/admin/discount-code-batches', { query: { page } });
  return mockDscCall(() => {
    const all = mockDsc.mockListBatches();
    return { data: all.slice((page - 1) * 50, page * 50), page, pageSize: 50, total: all.length };
  });
}

export async function getDiscountCodeBatch(id: string): Promise<DiscountCodeBatchDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<DiscountCodeBatchDTO>(`/admin/discount-code-batches/${encodeURIComponent(id)}`);
  return mockDscCall(() => mockDsc.mockGetBatch(id));
}

/** `POST /admin/discount-code-batches` — `201 { batch, codesCsvPath }`. */
export async function createDiscountCodeBatch(body: DiscountCodeBatchCreateRequest): Promise<DiscountCodeBatchCreateResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<DiscountCodeBatchCreateResponse>('/admin/discount-code-batches', { method: 'POST', body });
  }
  return mockDscCall(() => mockDsc.mockCreateBatch(body));
}

/** `POST /admin/discount-code-batches/:id/pause|resume` — los N en una sola transacción (911). */
export async function setDiscountCodeBatchPaused(id: string, paused: boolean): Promise<DiscountCodeBatchDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<DiscountCodeBatchDTO>(`/admin/discount-code-batches/${encodeURIComponent(id)}/${paused ? 'pause' : 'resume'}`, {
      method: 'POST',
    });
  }
  return mockDscCall(() => mockDsc.mockSetBatchStatus(id, paused ? 'paused' : 'active'));
}

/** `GET /admin/discount-code-batches/:id/codes.csv` (auditado: reparte códigos). */
export async function downloadDiscountCodeBatchCsv(id: string): Promise<BlobResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return requestBlob(`/admin/discount-code-batches/${encodeURIComponent(id)}/codes.csv`);
  return mockDscCall(() => {
    const csv = mockDsc.mockBatchCsv(id);
    mockDsc.mockAuditExport('DiscountCodeBatch', id, 'discount.batch.codes_exported', csv.trim().split('\n').length - 1);
    return { blob: new Blob([csv], { type: 'text/csv;charset=utf-8' }), filename: null };
  });
}

/** `GET /admin/discount-codes/:id/report` · `GET /admin/discount-code-batches/:id/report` — `?from=&to=` (día México). */
export async function getDiscountReport(
  target: { kind: 'code' | 'batch'; id: string },
  range: { from?: string; to?: string } = {},
): Promise<DiscountReportDTO> {
  const base = target.kind === 'code' ? '/admin/discount-codes' : '/admin/discount-code-batches';
  if (!(MOCKS_BUILD && config.useMocks)) {
    return apiRequest<DiscountReportDTO>(`${base}/${encodeURIComponent(target.id)}/report`, { query: { from: range.from, to: range.to } });
  }
  return mockDscCall(() => (target.kind === 'code' ? mockDsc.mockCodeReport(target.id) : mockDsc.mockBatchReport(target.id)));
}

/**
 * `POST /admin/discount-codes/preview` (v1.110.1) — «Así lo verá el cliente»: el servidor corre `discountOf`/
 * `allocateDiscount` sobre el carrito de ejemplo. Cero escrituras. ⛔ El front no hace ninguna cuenta con esto.
 */
export async function previewDiscountCode(body: DiscountPreviewRequest): Promise<DiscountPreviewResponse> {
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<DiscountPreviewResponse>('/admin/discount-codes/preview', { method: 'POST', body });
  return mockDscCall(() => mockDsc.mockPreview(body));
}

/** `GET /admin/discount-codes/:id/audit` · `GET /admin/discount-code-batches/:id/audit` (v1.110.1) — antes → después. */
export async function getDiscountAudit(target: { kind: 'code' | 'batch'; id: string }, page = 1): Promise<DiscountAuditResponse> {
  const base = target.kind === 'code' ? '/admin/discount-codes' : '/admin/discount-code-batches';
  if (!(MOCKS_BUILD && config.useMocks)) return apiRequest<DiscountAuditResponse>(`${base}/${encodeURIComponent(target.id)}/audit`, { query: { page } });
  return mockDscCall(() => {
    const all = mockDsc.mockAudit(target.kind === 'code' ? 'DiscountCode' : 'DiscountCodeBatch', target.id);
    return { data: all.slice((page - 1) * 50, page * 50), page, pageSize: 50, total: all.length };
  });
}

/** `GET …/report.csv` — mismas filas que el JSON. */
export async function downloadDiscountReportCsv(
  target: { kind: 'code' | 'batch'; id: string },
  range: { from?: string; to?: string } = {},
): Promise<BlobResponse> {
  const base = target.kind === 'code' ? '/admin/discount-codes' : '/admin/discount-code-batches';
  if (!(MOCKS_BUILD && config.useMocks)) {
    return requestBlob(`${base}/${encodeURIComponent(target.id)}/report.csv`, { query: { from: range.from, to: range.to } });
  }
  return mockDscCall(() => {
    const r = target.kind === 'code' ? mockDsc.mockCodeReport(target.id) : mockDsc.mockBatchReport(target.id);
    if (target.kind === 'code') mockDsc.mockAuditExport('DiscountCode', target.id, 'discount.code.report_exported', r.rows.length);
    else mockDsc.mockAuditExport('DiscountCodeBatch', target.id, 'discount.batch.report_exported', r.rows.length);
    return { blob: new Blob([mockDsc.mockReportCsv(r)], { type: 'text/csv;charset=utf-8' }), filename: null };
  });
}

/* ------------------------------------------------------------------------------------------------
 * §BUYLIST-FLUJO F2 (anexo §3–§6) — las llamadas reales viven en `api/buylist-flujo.ts` y el servidor falso en
 * `mock/buylist-flujo.ts`; aquí solo se decide entre los dos (regla R1: nadie más importa `lib/mock`).
 * ------------------------------------------------------------------------------------------------ */
export type { RevisePriceInput } from './api/buylist-flujo';
export async function reviseBuylistItemPrice(itemId: string, input: flujoReal.RevisePriceInput) {
  if (!(MOCKS_BUILD && config.useMocks)) return flujoReal.reviseBuylistItemPrice(itemId, input);
  const { req, item } = mockFindBuylistItem(itemId);
  mockMesaVersion.mockMesaVersionAssertManual(item, input.manualPrice);
  if (mockMesaVersion.mockMesaVersionReviseReappeared(item, input.revisedPriceCents, input.receivedLanguage)) {
    return delay(fx.mockAdminBuylistDTO(req));
  }
  const dto = await flujoMock.mockReviseBuylistItemPrice(itemId, input);
  mockMesaVersion.mockMesaVersionAfterRevise(item, input.revisedPriceCents, input.receivedLanguage);
  return dto;
}
export async function previewBuylistRevision(itemId: string, revisedPriceCents: number) {
  if (!(MOCKS_BUILD && config.useMocks)) return flujoReal.previewBuylistRevision(itemId, revisedPriceCents);
  const { req, item } = mockFindBuylistItem(itemId);
  if (mockMesaVersion.mockMesaVersionPreviews(item)) {
    const offeredPriceCents = item.offeredPriceCents as number;
    return delay({ itemId, offeredPriceCents, revisedPriceCents, payout: fx.mockProjectedNetCents(req, itemId, revisedPriceCents) });
  }
  return flujoMock.mockPreviewBuylistRevision(itemId, revisedPriceCents);
}
export async function markBuylistPickupDone(itemId: string) {
  if (!(MOCKS_BUILD && config.useMocks)) return flujoReal.markBuylistPickupDone(itemId);
  return flujoMock.mockMarkBuylistPickupDone(itemId);
}
export async function convertAllBuylist(requestId: string, locationId?: string) {
  if (!(MOCKS_BUILD && config.useMocks)) return flujoReal.convertAllBuylist(requestId, locationId);
  return flujoMock.mockConvertAllBuylist(requestId, locationId);
}
export async function respondBuylistRevision(
  requestId: string,
  itemId: string,
  decision: 'accept' | 'decline',
  expectedRevisedPriceCents?: number,
): Promise<SellRequestDetailDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return flujoReal.respondBuylistRevision(requestId, itemId, decision, expectedRevisedPriceCents);
  await flujoMock.mockRespondBuylistRevision(requestId, itemId, decision, expectedRevisedPriceCents);
  return getSellRequest(requestId); // la solicitud completa, como el servidor real
}
export async function chooseBuylistPickup(requestId: string, itemId: string, method: BuylistPickupMethod): Promise<SellRequestDetailDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return flujoReal.chooseBuylistPickup(requestId, itemId, method);
  await flujoMock.mockChooseBuylistPickup(requestId, itemId, method);
  return getSellRequest(requestId);
}


/** `GET /admin/inventory/by-folio/:folio` (§BUSCADOR-CARTAS, folio): ver `lib/api/inventory-folio.ts`. 400 ⇒ forma inválida; 404 ⇒ no existe. */
export async function getInventoryByFolio(raw: string): Promise<PieceByFolioDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return realGetInventoryByFolio(raw);
  const folio = normalizeFolioInput(raw);
  if (!/^INV-\d{1,12}$/i.test(folio)) throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'folio must look like INV-000123', details: { field: 'folio' } });
  await delay(undefined, 150);
  if (folio.toUpperCase() === MOCK_CUSTOMER_PIECE.folio) return { ...MOCK_CUSTOMER_PIECE };
  const it = fx.mockInventory.find((i) => i.folio.toLowerCase() === folio.toLowerCase());
  if (!it) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'Not found' });
  return {
    id: it.id, folio: it.folio, status: it.status, productType: it.productType, finish: (it.finish ?? null) as PieceByFolioDTO['finish'], language: null,
    rawCondition: it.rawCondition ?? null, gradingCompany: it.gradingCompany ?? null, gradeValue: it.gradeValue ?? null,
    owner: { type: 'platform' }, location: null,
    card: { id: it.card.id, name: it.card.name, number: it.card.number ?? null, setName: it.card.setName ?? null, setKey: it.card.setPtcgoCode ?? null, imageSmallUrl: it.card.imageSmallUrl ?? null, imageUrl: it.card.imageLargeUrl ?? null },
  };
}

// ---------- §REPORTES-A · «Informe de una página» (`docs/API_CONTRACT_REPORTES_A.md`; cliente real en `lib/api/reports-a.ts`) ----------
type RepRange = repA.ReportRange;
type RepSeries = RepRange & { groupBy: 'day' | 'week' };
export async function getReportHeadline(area: ReportArea, r: RepRange = {}): Promise<HeadlineDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return repA.fetchHeadline(area, r);
  return delay(repAMock.mockHeadline(area, r, mockRoleIsOperator()));
}
export async function getReportSettings(): Promise<ReportSettingsDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return repA.fetchReportSettings();
  return delay(repAMock.mockReportSettings());
}
export async function putReportSettings(patch: ReportSettingsPatch): Promise<ReportSettingsDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return repA.putReportSettings(patch);
  return delay(repAMock.mockPutReportSettings(patch));
}
export async function getBuylistProfit(r: RepRange = {}): Promise<BuylistProfitDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return repA.fetchBuylistProfit(r);
  return delay(repAMock.mockBuylistProfit(r));
}
export async function getInventoryAging(): Promise<InventoryAgingDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return repA.fetchInventoryAging();
  return delay(repAMock.mockInventoryAging());
}
export async function getBuylistSeries(r: RepSeries): Promise<BuylistSeriesDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return repA.fetchBuylistSeries(r);
  return delay(repAMock.mockBuylistSeries(r));
}
export async function getOperationsFlow(r: RepRange = {}): Promise<OperationsFlowDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return repA.fetchOperationsFlow(r);
  return delay(repAMock.mockOperationsFlow(r));
}
export async function getPnlCumulative(r: RepSeries): Promise<PnlCumulativeSeriesDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return repA.fetchPnlCumulative(r);
  return delay(repAMock.mockPnlCumulative(r));
}
export async function getFixedCosts(): Promise<FixedCostsDTO> {
  if (!(MOCKS_BUILD && config.useMocks)) return repA.fetchFixedCosts();
  return delay(fixedMock.mockFixedCosts());
}
export async function createFixedCost(b: { name: string; monthlyCents: number; effectiveMonth?: string }): Promise<void> {
  if (!(MOCKS_BUILD && config.useMocks)) return void (await repA.createFixedCost(b));
  fixedMock.mockFixedCostCreate(b);
}
export async function setFixedCostAmount(id: string, b: { monthlyCents: number; effectiveMonth: string }): Promise<void> {
  if (!(MOCKS_BUILD && config.useMocks)) return void (await repA.setFixedCostAmount(id, b));
  fixedMock.mockFixedCostAmount(id, b);
}
export async function archiveFixedCost(id: string): Promise<void> {
  if (!(MOCKS_BUILD && config.useMocks)) return void (await repA.archiveFixedCost(id));
  fixedMock.mockFixedCostArchive(id);
}
