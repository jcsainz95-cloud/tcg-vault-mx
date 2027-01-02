'use client';

import type { CellSetDetail } from './CellDrawer';
import { upgradeTcgplayerThumb } from '@/lib/tcgplayerImage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { setRateLimitWait, useRateLimitWaitUntil, withRateLimitRetry } from '@/lib/api/rate-limit-retry';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronLeft } from 'lucide-react';
import {
  getMasterSetBinder,
  getAdminVaultMasterSetBinder,
  getVaultMasterSetBinder,
  searchBuylistCards,
  batchQuote,
  BUYLIST_QUOTE_BATCH_MAX,
} from '@/lib/api';
import type {
  BuylistQuoteItemDTO,
  BuylistQuoteResponse,
  BuylistBatchQuoteResultDTO,
  CardLanguage,
  CardProductDTO,
  Finish,
  MasterSetBinderResponse,
  MasterSetCardCellDTO,
  MasterSetSummaryDTO,
  MasterSetVariantDTO,
  SetPartDTO,
} from '@/types/contract';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import { composeVariantQuote } from '@/lib/api/buylist-variant-quote';
import { CostCellBadge } from './CostView';
import { visibleMarketCents } from '@/lib/sell-market';
import { compareCardNumber, deriveNumberParts } from '@/lib/cardOrder';
import { Select } from '@/components/ui/Select';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { CardImage, QUOTER_EAGER_TILES } from '@/components/ui/CardImage';
import { CardSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { QueryState } from '@/components/ui/QueryState';
import { FINISH_ORDER, displayFinishesOf, displayedVariants, normalizePromoCell } from '@/lib/finish';
import { FinishBand } from '@/components/domain/FinishMark';
import { RarityLabel } from '@/components/domain/RarityLabel';
import { CardDetailModal } from '@/components/domain/CardDetailModal';
import { CardCode } from '@/components/domain/CardCode';
import { CreditQuoteLine } from '@/components/domain/store-credit/CreditQuoteLine';
import { SetCode } from '@/components/domain/SetCode';
import { cn } from '@/lib/cn';
import { HuntMarkMicro } from '@/components/domain/LogoTcgHunt';
import { VariantPricingCompact } from './VariantPriceConsole';
import { SetPlate } from './SetPlate';
import { QuoterPickButtons, hasTwoPrices } from './QuoterPickButtons';
import { VersionBubbles, versionsFor, defaultCountFor } from './VersionBubbles';
import type { MasterSetViewMode } from './mode';

type PieceFilter = 'all' | 'with' | 'gaps';

/**
 * v1.29 (§4.27): la rejilla plana mezcla DOS clases de teja:
 * - `variant`: una impresión (carta+acabado) del set base (universo `variants[]`).
 * - `product`: un producto vendible SEPARADO (Deck Exclusive/promo) de la carta, con su PROPIO
 *   precio por acabado. NO se fusiona en la carta base; NO cuenta para la completitud del set.
 */
type BinderTileItem =
  | { kind: 'variant'; cell: MasterSetCardCellDTO; variant: MasterSetVariantDTO }
  | {
      kind: 'product';
      cell: MasterSetCardCellDTO;
      product: CardProductDTO;
      finish: Finish;
      priceCents: number | null;
      // v1.30 (§4.29, SOLO quoter): cotización de buylist de ESTE producto separado por su
      // `productId` (composición client-side, como variant.quote). `ok:false` ⇒ error por-línea
      // (PRODUCT_NOT_FOUND / PRODUCT_CARD_MISMATCH); undefined en modos no-quoter (presentación).
      quoteResult?: BuylistBatchQuoteResultDTO;
    };

/**
 * v1.30 (§4.29): el quoter compone las cotizaciones de los productos SEPARADOS (por `productId`)
 * 100% client-side, igual que `variant.quote`. Se guardan en un mapa por `${cardId}:${productId}:${finish}`
 * anexado a la respuesta del binder (campo client-only, NO viaja del backend en ningún endpoint).
 */
interface QuoterBinderResponse extends MasterSetBinderResponse {
  separateProductQuotes?: Record<string, BuylistBatchQuoteResultDTO>;
  // P-43 (client-only, SOLO quoter): imagen GRANDE por carta para el pop-up de detalle. El binder
  // Master Set (MasterSetCardCellDTO) solo lleva `imageSmallUrl`, pero el cotizador compone las
  // celdas desde `GET /buylist/cards` (CardDTO SÍ trae `imageLargeUrl`), así que la propagamos por
  // este mapa aparte sin tocar el DTO del contrato. Ausente en modos no-quoter (el detalle usa la
  // imagen chica como fallback).
  imageLargeByCardId?: Record<string, string>;
}
const separateQuoteKey = (cardId: string, productId: number, finish: Finish) =>
  `${cardId}:${productId}:${finish}`;

interface Props {
  mode: MasterSetViewMode;
  /** §BUYLIST-BUSCAR-CARTA: valor inicial de «Buscar carta» (solo quoter; lo pone el grupo «Cartas» del índice). */
  initialNameFilter?: string;
  /** Requerido en `user_vault_admin`. */
  userId?: string;
  set: MasterSetSummaryDTO;
  onBack: () => void;
  /**
   * §BOVEDA-DETALLE (B-1): en un master COMBINADO el 2º argumento trae la colección de la PARTE de la celda
   * (nombre/código/total de la parte; nunca el total sumado). En un set normal es `undefined`.
   */
  onOpenCell: (cell: MasterSetCardCellDTO, detail?: CellSetDetail) => void;
  /** Solo modo `quoter`: clic en una casilla de acabado agrega esa combinación al carrito de venta. */
  /** v1.80 (P-71): `setPtcgoCode` = el código del set (o de la parte) de esa celda, para la línea del carrito. */
  onAddVariant?: (
    cell: MasterSetCardCellDTO,
    variant: MasterSetVariantDTO,
    setPtcgoCode: string | null,
    language?: CardLanguage,
  ) => void;
  /**
   * §BUYLIST-ES-VISIBLE · solo `quoter`: dials del servidor. Con `spanishEnabled` una carta con español muestra DOS botones con
   * precio (Inglés / Español, sin idioma por defecto); con `leagueEnabled` una carta con liga lleva la etiqueta «También con sello
   * de liga». Apagados ⇒ la teja de siempre.
   */
  spanishEnabled?: boolean;
  leagueEnabled?: boolean;
  /** Abre el carrito de venta (donde ya se elige la liga). */
  onOpenCart?: (opener: HTMLElement | null) => void;
  /**
   * v1.30 (§4.29) · Solo modo `quoter`: clic en «Agregar» de un PRODUCTO SEPARADO
   * (deck_exclusive/promo) agrega ESE producto al carrito de venta como LÍNEA PROPIA por su
   * `productId` (precio propio, no fusionado con la carta base). `quote` es la cotización ya
   * resuelta server-side (eco de `productId`).
   */
  onAddProduct?: (
    cell: MasterSetCardCellDTO,
    product: CardProductDTO,
    finish: Finish,
    quote: BuylistQuoteResponse,
    setPtcgoCode: string | null,
  ) => void;
  /**
   * v1.28 (P-17, solo M1): si viene, el clic en una casilla abre el DRILL-DOWN de ESA variante
   * (VariantDrawer) en lugar del drawer por-carta. El dueño (M1View) monta el panel.
   */
  onOpenVariant?: (cell: MasterSetCardCellDTO, variant: MasterSetVariantDTO) => void;
  /**
   * v1.33 (P-27, §4.31b.6): cuando el binder se pidió por un SUBSET de un master combinado, el backend
   * lo normaliza a su principal y devuelve `canonicalSetId`. El binder lo notifica para que el dueño
   * actualice la selección/URL al set canónico (evita el binder roto de 25 al abrir un subset).
   */
  onCanonicalResolved?: (canonical: { setId: string; name: string }) => void;
  /**
   * P-42 · SOLO modo `quoter`: ¿esta (carta, acabado) ya está en el carrito de venta? Si viene, la
   * teja del cotizador se SOMBREA/destaca como «ya está en el carro». La identidad la maneja el
   * carrito (useSellCart) — el binder solo consulta. `productId` distingue productos separados.
   */
  isInCart?: (cardId: string, finish: Finish, productId?: number) => boolean;
  /** Idioma de la línea del carrito para (carta, acabado); null si no está. */
  cartLanguage?: (cardId: string, finish: Finish) => CardLanguage | null;
}

/**
 * mode="quoter" (cotizador): SIN endpoint de binder propio — se compone client-side con los
 * MISMOS endpoints públicos del cotizador (`GET /buylist/cards` + `POST /buylist/quote/batch`,
 * SIN cambio de contrato). `GET /buylist/cards` pagina a 20: se acumulan TODAS las páginas del
 * set (patrón de M1View "Cargar más") ANTES de resolver, para que el binder muestre el set
 * COMPLETO (bug P-4a del cotizador: sets >20 cartas quedaban cortados sin control). Cada
 * variante trae su cotización (`variants[].quote`, v. types/contract.ts) resuelta con
 * `POST /buylist/quote/batch` en TROCEADO de ≤`BUYLIST_QUOTE_BATCH_MAX` ítems.
 */
type RetryOpts = { onWait?: (until: number | null) => void; signal?: AbortSignal };

async function fetchQuoterBinder(
  set: MasterSetSummaryDTO,
  retry?: RetryOpts,
): Promise<QuoterBinderResponse> {
  const PAGE_SIZE = 50;
  const cards: import('@/types/contract').CardDTO[] = [];
  let page = 1;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const res = await withRateLimitRetry(() => searchBuylistCards({ setId: set.setId, page, pageSize: PAGE_SIZE }), retry);
    cards.push(...res.data);
    if (cards.length >= res.total || res.data.length === 0) break;
    page += 1;
  }

  // v1.30 (§4.29): el lote incluye DOS clases de línea — el set_base por (carta, acabado) y CADA
  // producto SEPARADO por (carta, productId, acabado). El `index` del batch no basta para
  // correlacionar (base holofoil y producto holofoil de la MISMA carta comparten cardId+finish), así
  // que se lleva un arreglo PARALELO de llaves con el productId incluido.
  const items: BuylistQuoteItemDTO[] = [];
  const keys: string[] = [];
  for (const c of cards) {
    for (const f of FINISH_ORDER.filter((ff) => c.availableFinishes.includes(ff))) {
      items.push({ cardId: c.id, productType: 'raw', rawCondition: 'NM', finish: f });
      keys.push(`${c.id}:${f}`);
    }
    for (const p of c.separateProducts ?? []) {
      for (const f of FINISH_ORDER.filter((ff) => p.finishes.includes(ff))) {
        items.push({ cardId: c.id, productType: 'raw', rawCondition: 'NM', finish: f, productId: p.productId });
        keys.push(separateQuoteKey(c.id, p.productId, f));
      }
    }
  }
  const quoteByKey = new Map<string, BuylistBatchQuoteResultDTO>();
  for (let i = 0; i < items.length; i += BUYLIST_QUOTE_BATCH_MAX) {
    retry?.signal?.throwIfAborted();
    const chunk = items.slice(i, i + BUYLIST_QUOTE_BATCH_MAX);
    const chunkKeys = keys.slice(i, i + BUYLIST_QUOTE_BATCH_MAX);
    // §BUYLIST-429: lotes EN SERIE; un 429 espera `Retry-After` y reintenta el MISMO lote (lo ya cotizado se conserva).
    const res = await withRateLimitRetry(() => batchQuote(chunk), retry);
    res.results.forEach((r) => {
      const key = chunkKeys[r.index];
      if (key) quoteByKey.set(key, r);
    });
  }

  // Mapa de cotizaciones de productos separados por (cardId:productId:finish) para el render de sus
  // tejas (precio propio + botón Agregar / error por-línea). Money-safe: sin precio ⇒ precio_pendiente.
  const separateProductQuotes: Record<string, BuylistBatchQuoteResultDTO> = {};
  for (const c of cards) {
    for (const p of c.separateProducts ?? []) {
      for (const f of FINISH_ORDER.filter((ff) => p.finishes.includes(ff))) {
        const key = separateQuoteKey(c.id, p.productId, f);
        const r = quoteByKey.get(key);
        if (r) separateProductQuotes[key] = r;
      }
    }
  }

  const cells: MasterSetCardCellDTO[] = cards.map((c) => {
    // v1.22: `availableFinishes` YA llega en orden canónico y nunca vacío (garantía normativa del
    // contrato). Se filtra por FINISH_ORDER solo como red de seguridad ante datos históricos; NO
    // se rellena con acabados que la carta no tiene.
    const availableFinishes = FINISH_ORDER.filter((f) => c.availableFinishes.includes(f));
    // v1.22-2 (N-15): displayFinishes del CardDTO (o fallback a availableFinishes) manda QUÉ se pinta;
    // el render plano (N-16) usa `variant.displayed` para expandir la celda en una tarjeta por acabado.
    const display = displayFinishesOf(c);
    const variants: MasterSetVariantDTO[] = availableFinishes.map((f) => {
      const r = quoteByKey.get(`${c.id}:${f}`);
      const quote = composeVariantQuote(r);
      return { finish: f, count: 0, covered: quote != null, buyable: undefined, quote, displayed: display.includes(f) };
    });
    // v1.22: las claves de orden vienen del CardDTO (columnas de `Card`, M-26). Si el backend aún
    // no las expone, se derivan con la regla del contrato — NUNCA con el índice del arreglo.
    const orderKeys = deriveNumberParts(c.number);
    return {
      cardId: c.id,
      number: c.number,
      numberSort: typeof c.numberSort === 'number' ? c.numberSort : orderKeys.numberSort,
      numberPrefix: typeof c.numberPrefix === 'string' ? c.numberPrefix : orderKeys.numberPrefix,
      name: c.name,
      rarity: c.rarity,
      imageSmallUrl: c.imageSmallUrl,
      availableFinishes,
      displayFinishes: display,
      countsByFinish: [],
      totalCount: 0,
      isSecretRare: false,
      // Completitud: sobre availableFinishes (N-16: las variantes no mostradas SÍ cuentan).
      expectedVariantCount: availableFinishes.length,
      coveredVariantCount: variants.filter((v) => v.covered).length,
      variants,
      // v1.29 (§4.27): productos vendibles SEPARADOS (Deck Exclusives/promo) — el cotizador los
      // propaga tal cual del CardDTO; se pintan como su propio producto con su propio precio.
      ...(c.separateProducts && c.separateProducts.length > 0
        ? { separateProducts: c.separateProducts }
        : {}),
    };
  });

  // P-43: imagen grande por carta para el pop-up de detalle (client-only, ver QuoterBinderResponse).
  const imageLargeByCardId: Record<string, string> = {};
  for (const c of cards) {
    if (c.imageLargeUrl) imageLargeByCardId[c.id] = c.imageLargeUrl;
  }

  return {
    // v1.80 (P-71): la cabecera del binder del cotizador toma el código de la teja del índice, que
    // a su vez lo mapeó de `BuylistSetDTO.ptcgoCode` (P71-F2: olvidarlo ⇒ rojo en `quoter`).
    set: { id: set.setId, name: set.name, series: set.series, releaseDate: set.releaseDate, ptcgoCode: set.ptcgoCode },
    printedTotal: set.printedTotal ?? null,
    catalogCardCount: cells.length,
    cells,
    scope: 'platform',
    separateProductQuotes,
    imageLargeByCardId,
  };
}

/** Endpoint por modo (contrato v1.20: mismo shape de binder, distinto scope). */
function fetchBinder(
  mode: MasterSetViewMode,
  userId: string | undefined,
  set: MasterSetSummaryDTO,
  retry?: RetryOpts,
): Promise<QuoterBinderResponse> {
  if (mode === 'quoter') return fetchQuoterBinder(set, retry);
  if (mode === 'user_vault_self') return getVaultMasterSetBinder(set.setId);
  if (mode === 'user_vault_admin') return getAdminVaultMasterSetBinder(userId ?? '', set.setId);
  return getMasterSetBinder(set.setId);
}

/**
 * Binder COMPARTIDO del set (§4.20f): cuadrícula por número. El ORDEN NATURAL lo da el backend
 * (numéricos primero, promos al final, ordenado en SQL antes de paginar); los filtros (acabado,
 * con/sin huecos, secret rares, nombre) son LOCALES y, tras filtrar, se re-ordena con las claves
 * del propio DTO `(numberPrefix, numberSort, number)` — contrato v1.22, `@/lib/cardOrder`.
 * v1.22: cada celda pinta UNA CASILLA DE IMAGEN POR VARIANTE REAL (variants[] = universo exacto
 * `availableFinishes`, orden canónico: normal a la izquierda, reverse holo a la derecha); el
 * contador «X/Y» cuenta variantes. Prohibida la casilla de relleno.
 */
export function MasterSetBinder({ mode, initialNameFilter, userId, set, onBack, onOpenCell, onAddVariant, onAddProduct, onOpenVariant, onCanonicalResolved, isInCart, cartLanguage, spanishEnabled, leagueEnabled, onOpenCart }: Props) {
  const t = useTranslations('masterSet');
  const tFinish = useTranslations('finish');
  const isQuoter = mode === 'quoter';
  const [finishFilter, setFinishFilter] = useState<'' | Finish>('');
  const [pieceFilter, setPieceFilter] = useState<PieceFilter>('all');
  const [onlySecret, setOnlySecret] = useState(false);
  // "Buscar carta" (SOLO quoter): el cotizador busca por nombre/número DENTRO del set elegido
  // (el índice de sets ya cubre "Filtrar por set"; ver mode.ts).
  const [nameFilter, setNameFilter] = useState(initialNameFilter ?? '');
  // §BUYLIST-429 (I-1): la espera vive FUERA del componente, por modo+set, y sobrevive al remontaje.
  const waitKey = `${mode}:${set.setId}`;
  const waitUntil = useRateLimitWaitUntil(waitKey);

  const binder = useQuery({
    queryKey: ['master-set-binder', mode, userId ?? null, set.setId],
    queryFn: ({ signal }) =>
      fetchBinder(mode, userId, set, {
        signal,
        onWait: (until) => setRateLimitWait(waitKey, until),
      }),
    // §BUYLIST-429: SOLO el cotizador (lectura pública con límite por IP) cachea 10 min y reintenta por su
    // cuenta; platform / bóveda / inventario conservan los defaults de la base (B-1).
    ...(isQuoter
      ? { staleTime: 10 * 60_000, gcTime: 30 * 60_000, refetchOnReconnect: false, retry: false }
      : {}),
  });

  // N-16 REJILLA PLANA: el grid ya NO es una casilla por carta con sub-acabados, sino UNA TARJETA
  // por impresión (carta+acabado). Se expande cada celda con `displayedVariants` (una entrada por
  // `displayFinish`, orden FINISH_ORDER) y el resultado es un flujo plano de `{cell, variant}`.
  // v1.33 (P-27): orden de bloque de un master combinado (partSetId → order del `parts`).
  const partOrder = useMemo(() => {
    const m = new Map<string, number>();
    (binder.data?.parts ?? []).forEach((p) => m.set(p.setId, p.order));
    return m;
  }, [binder.data]);

  const tiles = useMemo(() => {
    const all = binder.data?.cells ?? [];
    // v1.30 (§4.29, solo quoter): cotizaciones de productos separados por (cardId:productId:finish).
    const quoteMap = binder.data?.separateProductQuotes;
    const name = nameFilter.trim().toLowerCase();
    // El orden de CARTAS lo da el backend (SQL, antes de paginar); al filtrar en cliente se REPRODUCE
    // con las claves del DTO (numberPrefix, numberSort, number) — contrato v1.22. Dentro de una carta,
    // el orden de acabados lo fija FINISH_ORDER (garantizado por displayedVariants).
    const cellMatches = (c: MasterSetCardCellDTO) => {
      if (!isQuoter && onlySecret && !c.isSecretRare) return false;
      if (name && !c.name.toLowerCase().includes(name) && !c.number.toLowerCase().includes(name)) return false;
      return true;
    };
    // v1.33 (P-27, §4.31b.3): en un master combinado se ordena por (parte, orden natural) para que los
    // bloques NO se intercalen al re-ordenar en cliente (la colisión de numeración entre partes queda
    // separada por bloque). En un set normal (sin `parts`) es el orden natural de siempre.
    const byPartThenNumber = (a: MasterSetCardCellDTO, b: MasterSetCardCellDTO) => {
      if (partOrder.size > 0) {
        const oa = partOrder.get(a.partSetId ?? '') ?? 0;
        const ob = partOrder.get(b.partSetId ?? '') ?? 0;
        if (oa !== ob) return oa - ob;
      }
      return compareCardNumber(a, b);
    };
    const sortedCells = [...all.filter(cellMatches)].sort(byPartThenNumber);
    const out: BinderTileItem[] = [];
    for (const cell of sortedCells) {
      // §BALL-ASC: en M1 las cartas sin reverse normal suman la casilla «Reverse · patrón».
      const slot = mode === 'platform' ? patternSlotOf(cell) : null;
      const painted = displayedVariants(cell);
      if (slot) {
        painted.push(slot);
        painted.sort((a, b) => FINISH_ORDER.indexOf(a.finish) - FINISH_ORDER.indexOf(b.finish));
      }
      for (const variant of painted) {
        // Filtros por TARJETA (acabado): con/sin huecos y acabado ahora deciden a nivel impresión.
        if (finishFilter && variant.finish !== finishFilter) continue;
        if (!isQuoter && pieceFilter === 'with' && !variant.covered) continue;
        // §BALL-ASC: la casilla de patrón vacía no es un faltante.
        if (!isQuoter && pieceFilter === 'gaps' && (variant.covered || variant === slot)) continue;
        out.push({ kind: 'variant', cell, variant });
      }
      // v1.29 (§4.27): los productos SEPARADOS (Deck Exclusives/promo) de la carta son productos
      // vendibles PROPIOS (NO se fusionan en la carta base). Se pintan como tejas aparte, una por
      // (producto, acabado), con su propio precio. No participan de la completitud (expected/covered)
      // ni del filtro con/sin huecos (no son variantes de inventario), así que solo se listan cuando
      // el filtro de piezas es "todos"; el filtro de acabado SÍ aplica.
      for (const product of cell.separateProducts ?? []) {
        if (!isQuoter && pieceFilter !== 'all') continue;
        for (const finish of FINISH_ORDER.filter((f) => product.finishes.includes(f))) {
          if (finishFilter && finish !== finishFilter) continue;
          const priceCents =
            product.prices.find((p) => p.finish === finish)?.marketReferenceMxnCents ?? null;
          // v1.30 (§4.29, solo quoter): adjunta la cotización de buylist del producto (por productId)
          // para que su teja pinte el estimado propio + botón Agregar / error por-línea.
          const quoteResult = quoteMap?.[separateQuoteKey(cell.cardId, product.productId, finish)];
          out.push({ kind: 'product', cell, product, finish, priceCents, quoteResult });
        }
      }
    }
    return out;
  }, [binder.data, partOrder, finishFilter, pieceFilter, onlySecret, isQuoter, nameFilter, mode]);

  // v1.33 (P-27, §4.31b.4): agrupa las tejas por PARTE para pintar el separador/etiqueta por bloque.
  // Un set de una sola parte (sin `parts`) es UNA sección sin encabezado (render idéntico a hoy).
  const sections = useMemo(() => {
    const parts = binder.data?.parts;
    if (!parts || parts.length === 0) return [{ part: null as SetPartDTO | null, tiles }];
    return parts
      .map((part) => ({ part, tiles: tiles.filter((tl) => tl.cell.partSetId === part.setId) }))
      .filter((sec) => sec.tiles.length > 0);
  }, [binder.data, tiles]);

  /**
   * v1.80 (P-71, §37.3c): las celdas NO traen código propio — lo heredan del `set` o, en un master
   * combinado, de SU parte (`partSetId` → `parts[].ptcgoCode`: Classic Collection es `CLC`, no `CEL`).
   */
  const detailOfCell = useCallback(
    (cell: MasterSetCardCellDTO): CellSetDetail | undefined => {
      const parts = binder.data?.parts;
      if (!parts || parts.length < 2) return undefined;
      const part = cell.partSetId ? parts.find((p) => p.setId === cell.partSetId) : undefined;
      return {
        setName: part?.name ?? null,
        setCode: part?.ptcgoCode ?? null,
        setPrintedTotal: typeof part?.printedTotal === 'number' ? part.printedTotal : null,
      };
    },
    [binder.data?.parts],
  );

  const codeOfCell = useCallback(
    (cell: MasterSetCardCellDTO): string | null => {
      const data = binder.data;
      if (!data) return null;
      if (cell.partSetId && data.parts) {
        const part = data.parts.find((p) => p.setId === cell.partSetId);
        if (part) return part.ptcgoCode;
      }
      return data.set.ptcgoCode;
    },
    [binder.data],
  );

  // v1.20: contador del set POR VARIANTE, derivado del binder (suma de expected/covered).
  const variantTotals = useMemo(() => {
    const all = binder.data?.cells ?? [];
    const expected = all.reduce((s, c) => s + c.expectedVariantCount, 0);
    const covered = all.reduce((s, c) => s + c.coveredVariantCount, 0);
    const pct = expected === 0 ? 0 : Math.round((covered / expected) * 1000) / 10;
    return { expected, covered, pct };
  }, [binder.data]);

  // §AUTO/PROMOS: apartado «Promos de la colección» (después del Master Set, solo organización). Se arma
  // APARTE de `tiles` y de `variantTotals`: no entra en el conteo, el % ni el valor del set. En el
  // cotizador no aplica (no hay fuente de promos en `GET /buylist/cards`; no se inventa).
  const promos = isQuoter ? undefined : binder.data?.collectionPromos;
  const promoTiles = useMemo(() => {
    const out: { cell: MasterSetCardCellDTO; variant: MasterSetVariantDTO }[] = [];
    for (const cell of [...(promos?.items ?? [])].map(normalizePromoCell).sort(compareCardNumber)) {
      for (const variant of displayedVariants(cell)) out.push({ cell, variant });
    }
    return out;
  }, [promos]);
  const showPromos = !!promos && (promoTiles.length > 0 || (promos.total ?? 0) > 0);

  const owner = binder.data?.owner;

  // v1.33 (P-27, §4.31b.6): si el binder se pidió por un subset, el backend normaliza al principal y
  // devuelve `canonicalSetId`; notifica al dueño para canonizar la selección/URL (no más binder de 25).
  const canonicalSetId = binder.data?.canonicalSetId;
  const canonicalName = binder.data?.set.name;
  useEffect(() => {
    if (canonicalSetId && canonicalSetId !== set.setId) {
      onCanonicalResolved?.({ setId: canonicalSetId, name: canonicalName ?? set.name });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canonicalSetId, set.setId]);

  // Título del master: el NOMBRE del principal (SetRefDTO de la respuesta) manda sobre el del prop,
  // así abrir un subset ya muestra "Celebrations" y no la etiqueta del subset.
  const title = canonicalName ?? set.name;
  // v1.80 (P-71): el código del master. La respuesta manda (en un combinado es el del PRINCIPAL);
  // mientras carga, el de la teja del índice que se abrió.
  const headerCode = binder.data ? binder.data.set.ptcgoCode : set.ptcgoCode;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onBack} aria-label={t('backToIndex')}>
            <ChevronLeft size={18} /> {t('backToIndex')}
          </Button>
          {/* §24.10 (DT-Ga) — el «destacado» de la referencia NO va arriba del índice (allí no hay
              set actual: en cuanto eliges, te vas); su traducción correcta es la CONFIRMACIÓN de lo
              que elegiste, aquí, a la izquierda del título. Mismo `SetPlate` y mismo acabado de
              §24.2.d en tamaño `sm` (112×64, aire 8px, SIN repisa, oculto por debajo de `sm`).
              `alt=""` + `aria-hidden` van dentro del componente: el nombre accesible es el título.
              El `key` por logo remonta el pozo si un re-sync cambia la URL del mismo set (si no, un
              `failed` previo se quedaría pegado en monograma). */}
          <div className="flex items-center gap-4">
            <SetPlate key={set.logoUrl ?? 'no-logo'} name={title} logoUrl={set.logoUrl} size="sm" />
            {/* v1.80 (P-71, §37.3c): el código junto al nombre, en la MISMA línea base, 12 px de aire
                (sin «·»), mono 13 px muted — nunca más grande que el nombre. Sin código, nada. */}
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h2 lang="en" className="text-h2">
                {title}
              </h2>
              <SetCode code={headerCode} className="text-[13px]" testId="binder-set-code" />
            </div>
          </div>
        </div>
        {binder.data && !isQuoter && (
          <span className="font-mono tabular-nums text-xs text-muted">
            {t('completionValue', {
              owned: variantTotals.covered,
              total: variantTotals.expected,
              pct: variantTotals.pct,
            })}
          </span>
        )}
        {/* Quoter: sin completitud (no hay bóveda que agregar) — solo el total de cartas del set. */}
        {binder.data && isQuoter && (
          <span className="font-mono tabular-nums text-xs text-muted">
            {t('quoterCardCount', { count: binder.data.cells.length })}
          </span>
        )}
      </div>

      {/* Dueño de la bóveda (scope user_vault; email solo en la vista admin). */}
      {mode === 'user_vault_admin' && owner && (
        <p className="font-mono text-xs text-muted">
          {/* §M4-VAULT.3 v1.79.3 (H-1): `name === null` (nombre fabricado del correo o en blanco) ⇒
              ausencia con nombre (§36.4), ⛔ nunca el prefijo del correo presentado como nombre. */}
          {owner.name?.trim() ? t('ownerVault', { name: owner.name.trim() }) : t('ownerVaultNoName')}
          {owner.email ? ` · ${owner.email}` : ''}
        </p>
      )}

      {/* Filtros LOCALES (no vuelven a pegarle al backend). En quoter se vuelven STICKY en
          ≥lg (§18.1, P-16): en sets de 200+ tejas grandes el usuario no debe scrollear de
          vuelta para filtrar. Fondo papel + regla inferior; z-10 por debajo del drawer del
          carrito (z-50) y del FAB (z-40). En <lg scroll natural (sticky + teclado móvil
          estorban más de lo que ayudan).
          TL-C1: el offset sale de `--app-header-h` (altura REAL del header sticky del
          layout, expuesta por StorefrontHeader) con fallback 0px — nunca un top-[72px]
          hardcodeado aquí: este componente es compartido y no sabe qué shell lo monta. */}
      <div
        className={cn(
          'flex flex-wrap items-end gap-3',
          isQuoter &&
            'lg:sticky lg:top-[var(--app-header-h,0px)] lg:z-10 lg:border-b lg:border-border lg:bg-bg lg:pb-3',
        )}
      >
        {/* "Buscar carta" (quoter): nombre/número DENTRO de este set. */}
        {isQuoter && (
          <Input
            label={t('quoterSearchCard')}
            className="w-56"
            placeholder={t('quoterSearchCardPlaceholder')}
            value={nameFilter}
            onChange={(e) => setNameFilter(e.target.value)}
          />
        )}
        <Select
          label={t('filterFinish')}
          className="w-44"
          options={[
            { value: '', label: t('filterAll') },
            ...FINISH_ORDER.map((f) => ({ value: f, label: tFinish(f) })),
          ]}
          value={finishFilter}
          onChange={(e) => setFinishFilter(e.target.value as '' | Finish)}
        />
        {/* Con/sin huecos y secret rare son conceptos de INVENTARIO — no aplican en quoter
            (todas las variantes del universo son siempre cotizables). */}
        {!isQuoter && (
          <>
            <Select
              label={t('filterPieces')}
              className="w-48"
              options={[
                { value: 'all', label: t('filterAll') },
                { value: 'with', label: t('filterWithPieces') },
                { value: 'gaps', label: t('filterGaps') },
              ]}
              value={pieceFilter}
              onChange={(e) => setPieceFilter(e.target.value as PieceFilter)}
            />
            <label className="flex items-center gap-2 pb-3 text-sm">
              <input
                type="checkbox"
                checked={onlySecret}
                onChange={(e) => setOnlySecret(e.target.checked)}
                className="h-5 w-5 accent-[color:var(--color-accent)]"
              />
              {t('filterSecretRares')}
            </label>
          </>
        )}
      </div>

      {/* §BMK.7 (DESIGN_SYSTEM): el tono de «Te pagamos» se dice UNA vez por set, aquí, entre los
          filtros y la grilla — no en cada teja. No sticky. Solo en el cotizador (BMK-UX-6). */}
      {isQuoter && (
        <p className="mt-2 max-w-prose text-xs leading-relaxed text-muted">{t('quoterPriceNote')}</p>
      )}
      {/* §BUYLIST-ES-VISIBLE: una sola vez por set, solo si alguna carta ofrece los dos precios. */}
      {isQuoter && binder.data?.cells.some((c) => c.variants.some((v) => hasTwoPrices(v.quote, spanishEnabled))) && (
        <p className="max-w-prose text-[15px] leading-snug text-text" data-testid="quoter-pick-hint">
          {t.rich('quoterPickHint', { b: (chunks) => <strong>{chunks}</strong> })}
        </p>
      )}

      {waitUntil != null && binder.isLoading && <RateLimitWaitNotice until={waitUntil} />}

      <QueryState
        isLoading={binder.isLoading}
        isError={binder.isError}
        error={binder.error}
        onRetry={() => binder.refetch()}
        /* §18.6: skeletons con la MISMA retícula final (teja 5:7 + 2 líneas + botón),
           sin spinner de página. Misma escala de columnas que el grid real. */
        loading={
          <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {Array.from({ length: 10 }, (_, i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        }
      >
        {binder.data &&
          (tiles.length === 0 ? (
            <EmptyState title={t('emptyBinderTitle')} body={t('emptyBinderBody')} />
          ) : (
            /* v1.33 (P-27): un master combinado se pinta como bloques (principal primero, luego cada
               subset etiquetado); un set de una sola parte es UNA sección sin encabezado (idéntico a hoy). */
            sections.map((section, sectionIdx) => (
              <div key={section.part?.setId ?? '__single__'} className="flex flex-col gap-4">
                {section.part && (
                  <PartSeparator part={section.part} tileCount={section.tiles.length} />
                )}
                <ul
                  className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
                  aria-label={
                    section.part
                      ? t('partGridLabel', { part: section.part.label ?? section.part.name })
                      : t('binderGridLabel')
                  }
                >
                  {section.tiles.map((tile, tileIdx) =>
                    tile.kind === 'product' ? (
                      <li
                        key={`${tile.cell.cardId}:sp:${tile.product.productId}:${tile.finish}`}
                        className="min-w-0"
                      >
                        <SeparateProductTile
                          eager={isQuoter && sectionIdx === 0 && tileIdx < QUOTER_EAGER_TILES}
                          cell={tile.cell}
                          product={tile.product}
                          finish={tile.finish}
                          priceCents={tile.priceCents}
                          isQuoter={isQuoter}
                          quoteResult={tile.quoteResult}
                          // P-42: MISMA identidad que las tejas de variante base, pero con
                          // `productId` (un producto separado es una LÍNEA propia del carrito). Así el
                          // sombreado «En el carrito» es consistente en TODAS las tejas del cotizador.
                          inCart={isInCart?.(tile.cell.cardId, tile.finish, tile.product.productId)}
                          setCode={codeOfCell(tile.cell)}
                          onAdd={
                            onAddProduct
                              ? (quote) =>
                                  onAddProduct(tile.cell, tile.product, tile.finish, quote, codeOfCell(tile.cell))
                              : undefined
                          }
                        />
                      </li>
                    ) : (
                      <li key={`${tile.cell.cardId}:${tile.variant.finish}`} className="min-w-0">
                        {isQuoter ? (
                          <QuoterTile
                            eager={isQuoter && sectionIdx === 0 && tileIdx < QUOTER_EAGER_TILES}
                            cell={tile.cell}
                            variant={tile.variant}
                            imageLargeUrl={binder.data?.imageLargeByCardId?.[tile.cell.cardId]}
                            inCart={isInCart?.(tile.cell.cardId, tile.variant.finish)}
                            setCode={codeOfCell(tile.cell)}
                            onAdd={(language) =>
                              language
                                ? onAddVariant?.(tile.cell, tile.variant, codeOfCell(tile.cell), language)
                                : onAddVariant?.(tile.cell, tile.variant, codeOfCell(tile.cell))
                            }
                            spanishEnabled={spanishEnabled}
                            leagueEnabled={leagueEnabled}
                            onOpenCart={onOpenCart}
                            cartLanguage={cartLanguage?.(tile.cell.cardId, tile.variant.finish) ?? null}
                          />
                        ) : (
                          <BinderTile
                            cell={tile.cell}
                            variant={tile.variant}
                            patternSlot={mode === 'platform' && !!tile.cell.patternReverseOnly && tile.variant.finish === 'reverse_holo'}
                            setCode={codeOfCell(tile.cell)}
                            showCost={mode === 'platform'}
                            onOpen={() =>
                              onOpenVariant
                                ? onOpenVariant(tile.cell, tile.variant)
                                : onOpenCell(tile.cell, detailOfCell(tile.cell))
                            }
                          />
                        )}
                      </li>
                    ),
                  )}
                </ul>
              </div>
            ))
          ))}
      </QueryState>

      {showPromos && promos && (
        <section
          className="flex flex-col gap-3 border-t border-border pt-4"
          aria-labelledby="collection-promos-title"
          data-testid="collection-promos"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="collection-promos-title" className="text-h3">
              {t('collectionPromosTitle')}
            </h3>
            {typeof promos.total === 'number' && (
              <span className="font-mono tabular-nums text-xs text-muted" data-testid="collection-promos-progress">
                {typeof promos.owned === 'number'
                  ? t('collectionPromosProgress', { owned: promos.owned, total: promos.total })
                  : t('collectionPromosTotalOnly', { total: promos.total })}
              </span>
            )}
          </div>
          <p className="max-w-prose text-xs leading-relaxed text-muted">{t('collectionPromosLead')}</p>
          <ul
            className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
            aria-label={t('collectionPromosGridLabel')}
          >
            {promoTiles.map(({ cell, variant }) => (
              <li key={`promo:${cell.cardProductId ?? cell.cardId}:${variant.finish}`} className="min-w-0">
                <BinderTile
                  cell={cell}
                  variant={variant}
                  setCode={null}
                  // Celda de SELLO (§4 ID): ni el drawer de M1 ni la bóveda reciben `cardProductId`, así que es
                  // SOLO LECTURA (precio del sello) y jamás cae a la ficha/alta de la carta lisa.
                  readOnly={cell.cardProductId != null}
                  onOpen={() => (onOpenVariant ? onOpenVariant(cell, variant) : onOpenCell(cell, detailOfCell(cell)))}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}


/**
 * v1.33 (P-27, §4.31b.4): separador/etiqueta de un BLOQUE de un master combinado. Sobre papel, un
 * único canal visual: etiqueta mono en versalitas + la regla del sistema (§2.2, `--rule`, el único
 * separador permitido) + el subtotal de cartas del bloque. El bloque del principal lleva el nombre del
 * master ("Celebrations"); cada subset lleva su etiqueta ("Classic Collection").
 */
function PartSeparator({ part, tileCount }: { part: SetPartDTO; tileCount: number }) {
  const t = useTranslations('masterSet');
  return (
    <div className="flex items-center gap-3">
      <h3
        lang="en"
        className="font-mono text-xs uppercase tracking-wide text-muted"
        data-part-set-id={part.setId}
      >
        {part.label ?? part.name}
      </h3>
      {/* v1.80 (P-71, §37.3c): el código de ESTA parte, a la escala del separador. */}
      <SetCode code={part.ptcgoCode} className="text-xs" testId="part-set-code" />
      <span className="h-px flex-1 bg-border" aria-hidden />
      <span className="font-mono tabular-nums text-[10px] uppercase tracking-wide text-muted">
        {t('partCardCount', { count: part.catalogCardCount })}
      </span>
    </div>
  );
}

/**
 * Cabecera COMPARTIDA de una tarjeta de impresión (N-16): arte de catálogo + nombre (serif) +
 * "#número · Acabado" (mono). Todas las tarjetas de una MISMA carta comparten la imagen
 * (`cell.imageSmallUrl`); lo que las distingue es el acabado. Reusa `CardImage` (el mismo
 * componente de arte de la tienda / `ListingCard`), no la casilla de master-set con sub-celdas.
 */
function TileHeader({
  cell,
  finish,
  finishLabel,
  dimmed,
  dashed,
  showFinishCount,
  onImageClick,
  imageAriaLabel,
  setCode,
  eager,
}: {
  cell: MasterSetCardCellDTO;
  /**
   * Acabado de ESTA teja (una teja = una impresión carta+acabado). Sirve para leer el conteo on-hand
   * de ESE acabado en `cell.countsByFinish`. Ausente en tejas sin badge de conteo (cotizador).
   */
  finish?: Finish;
  finishLabel: string;
  dimmed?: boolean;
  dashed?: boolean;
  /**
   * INV-2: pinta el on-hand como un badge discreto sobre el arte. La cifra es POR ACABADO (la de la
   * teja, `countsByFinish[finish]`), NO la suma de todos los acabados de la carta. El on-hand no
   * aplica al cotizador → allí NO se pasa este flag.
   */
  showFinishCount?: boolean;
  /**
   * P-43 (SOLO cotizador): click en la IMAGEN abre el pop-up de detalle. Cuando viene, el arte se
   * envuelve en un `<button>` (el binder admin NO lo pasa: allí la teja ENTERA ya es un botón y
   * anidar botones sería HTML inválido). AGREGAR sigue siendo su propia acción, aparte de este click.
   */
  onImageClick?: () => void;
  imageAriaLabel?: string;
  /** Paso 1 de fotos (2026-11-06): teja del primer viewport ⇒ la foto se pide ya (`loading="eager"`). */
  eager?: boolean;
  /** v1.80 (P-71): código del set de la celda; `null` ⇒ se queda `#130`. */
  setCode: string | null;
}) {
  const t = useTranslations('masterSet');
  // BUG-FIX (regresión de IMP-2): el badge on-hand es POR ACABADO, no por carta. Cada teja del binder
  // es UNA impresión (carta, acabado); su badge debe reflejar el conteo de ESE acabado —
  // `countsByFinish[finish]`—, NUNCA la suma de todos los acabados de la carta. IMP-2 sumaba
  // `countsByFinish` y pintaba el total de la carta en TODAS las tejas: una carta con 2 NORMAL y 0
  // REVERSE HOLO pintaba «2» también sobre la teja REVERSE HOLO (0 piezas). Ahora se lee el conteo del
  // acabado propio de la teja; si es 0 la teja no lleva badge (ya se muestra como «HUECO»). Se conserva
  // la caída a 0 en vivo de IMP-2 (misma fuente `countsByFinish` de la respuesta), pero por acabado.
  // §BURBUJAS: con `versionsByFinish[finish]` la cifra única es el TOTAL de todas las versiones.
  const finishCount = finish
    ? versionsFor(cell, finish)?.total ?? defaultCountFor(cell, finish)
    : 0;
  const hasBubbles = !!showFinishCount && !!finish && versionsFor(cell, finish) != null;
  const hasCount = !!showFinishCount && finishCount > 0;
  const art = cell.imageSmallUrl ? (
    <CardImage
      src={upgradeTcgplayerThumb(cell.imageSmallUrl)}
      alt={`${cell.name} · ${finishLabel}`}
      eager={eager}
      className={`${dashed ? 'border border-dashed border-border-strong' : ''} ${dimmed ? 'opacity-40' : ''}`}
    />
  ) : (
    // §IMAGENES-REPARA: sin imagen ⇒ recuadro con nombre y número, no una teja en blanco.
    <span
      role="img"
      aria-label={t('noImageCell', { name: cell.name, number: cell.number })}
      data-testid="card-no-image"
      className={`flex aspect-[5/7] w-full flex-col items-center justify-center gap-1 border border-dashed border-border-strong bg-surface-2 p-1 text-center ${dimmed ? 'opacity-40' : ''}`}
    >
      <span className="line-clamp-3 text-[11px] font-semibold leading-tight text-text">{cell.name}</span>
      <span className="font-mono text-[11px] text-muted">{cell.number}</span>
      <span className="text-[10px] uppercase tracking-wide text-muted">{t('noImage')}</span>
    </span>
  );
  return (
    <>
      <span className="relative block">
        {onImageClick ? (
          <button
            type="button"
            onClick={onImageClick}
            aria-label={imageAriaLabel}
            className="block w-full focus-visible:shadow-focus focus-visible:outline-none"
          >
            {art}
          </button>
        ) : (
          art
        )}
        {/* Badge secret rare (solo display) con scrim de tinta (§7.2b). */}
        {cell.isSecretRare && (
          <span className="absolute right-1 top-1 bg-[color:var(--color-ink)] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-[color:var(--color-on-ink)]">
            {t('secretRare')}
          </span>
        )}
        {/* INV-2: on-hand del ACABADO de ESTA teja ("tengo N de este acabado") — badge discreto
            arriba-izquierda (decisión del dueño 2026-12-21: se queda donde estaba). El desglose por versión
            va aparte, abajo-derecha (VersionBubbles). */}
        {hasCount && (
          <span
            className="absolute left-1 top-1 bg-[color:var(--color-ink)] px-1.5 py-0.5 font-mono tabular-nums text-[10px] uppercase tracking-wide text-[color:var(--color-on-ink)]"
            title={t('finishOnHandCountAria', { count: finishCount })}
          >
            {t('finishOnHandCount', { count: finishCount })}
          </span>
        )}
        {hasBubbles && finish && <VersionBubbles cell={cell} finish={finish} />}
      </span>
      <p lang="en" className="mt-2.5 line-clamp-2 font-serif text-[15px] leading-tight text-text">
        {cell.name}
      </p>
      {/* El acabado es el DISCRIMINADOR de la tarjeta: en mono, junto al número. */}
      <p className="mt-1 font-mono text-[10px] uppercase leading-snug tracking-wide text-muted">
        {/* v1.80 (P-71, §37.3c): «TWM 130» sustituye a `#130` cuando hay código; mismo color. */}
        <CardCode code={setCode} number={cell.number} />
        <span aria-hidden> · </span>
        <span className="text-text">{finishLabel}</span>
      </p>
      {/* P-44: rareza junto al acabado (Illustration Rare, Full Art, Hyper Rare…). Discreta,
          mono muted; se omite sola sin rareza. Comparte teja con el binder admin M1 y las bóvedas. */}
      <RarityLabel rarity={cell.rarity} className="mt-1" />
    </>
  );
}

/**
 * §BALL-ASC · casilla derivada de una carta sin reverse normal y con versiones de patrón. No entra en `variants[]` (ni en el
 * conteo del set): solo se pinta. La cifra es el total de piezas reverse que ya manda el servidor.
 */
function patternSlotOf(cell: MasterSetCardCellDTO): MasterSetVariantDTO | null {
  if (!cell.patternReverseOnly || displayedVariants(cell).some((v) => v.finish === 'reverse_holo')) return null;
  const count = versionsFor(cell, 'reverse_holo')?.total ?? defaultCountFor(cell, 'reverse_holo');
  return { finish: 'reverse_holo', count, covered: count > 0 };
}

/**
 * Tarjeta de impresión del BINDER (M1 / bóveda cliente / bóveda admin) — N-16: una tarjeta por
 * (carta, acabado a pintar). Muestra el conteo de ESE acabado (cubierto) o "HUECO"; el clic abre el
 * drawer de la carta (detalle por acabado, alta/publicación/ajuste en M1, compra de faltantes en la
 * bóveda del propio cliente). Los contadores de completitud «X/Y» del encabezado siguen contando
 * sobre availableFinishes (variantes no mostradas cuentan pero no se pintan).
 */
function BinderTile({
  cell,
  variant,
  onOpen,
  setCode,
  readOnly = false,
  showCost = false,
  patternSlot = false,
}: {
  cell: MasterSetCardCellDTO;
  variant: MasterSetVariantDTO;
  onOpen: () => void;
  setCode: string | null;
  readOnly?: boolean;
  /** §MS: solo `platform` (M1); aun así, la clave `costView` solo existe para `super_admin`. */
  showCost?: boolean;
  /** §BALL-ASC: casilla «Reverse · patrón»; sin precios, sin «Hueco» y sin «Falta inglés sin liga». */
  patternSlot?: boolean;
}) {
  const t = useTranslations('masterSet');
  const tStamp = useTranslations('version.chip');
  const tFinish = useTranslations('finish');
  const tStatus = useTranslations('status.bounty');
  // §CONSOLAS-ANCLA: textos de `admin.bounty` por el traductor raíz — solo se piden con `pricing` (M1); la vitrina no
  // carga `admin` y sus mensajes no engordan.
  const tRootMsg = useTranslations();
  const locale = useLocale() as AppLocale;
  const finishLabel = patternSlot ? t('patternSlot') : tFinish(variant.finish);
  const isGap = !variant.covered;
  // §BURBUJAS: con otra versión en mano la casilla enseña el TOTAL; «Falta inglés sin liga» sustituye a
  // «HUECO» cuando no hay inglesa sin liga (el estilo de hueco y el filtro siguen por `covered`).
  const versions = versionsFor(cell, variant.finish);
  const shownCount = versions ? versions.total : variant.count;
  const missingDefault = !patternSlot && !!versions && defaultCountFor(cell, variant.finish) === 0;
  // P-15 (v1.27): precio de MERCADO POR VARIANTE — cada tarjeta lee la referencia de SU acabado
  // (`variant.marketReferenceMxnCents`), no la de la celda (el bug P-15: Normal y Reverse pintaban
  // el mismo precio del acabado base). Fallback TEMPORAL al campo de celda DEPRECADO solo cuando la
  // variante NO trae el campo (`undefined` = backend rezagado durante el deploy); `null` explícito
  // de la variante = pending honesto → "—". NUNCA $0 inventado (money-safe, bug P-1).
  const marketRef =
    variant.marketReferenceMxnCents !== undefined
      ? variant.marketReferenceMxnCents
      : cell.marketReferenceMxnCents; // DEPRECATED v1.27: retirar junto con el campo de celda.
  const marketPrice = marketRef != null ? formatMoneyCents(marketRef, locale) : null;
  // v1.28 (P-18): con `pricing` (SOLO scope platform) la teja pinta la consola compacta de tres
  // precios (MERCADO/COMPRA/VENTA con marcador de origen) en lugar del renglón único P-15.
  const pricing = variant.pricing;
  const bountyOn = pricing?.bounty?.enabled === true;
  // §21.9c-1: el badge tiene DOS estados de texto. El TEXTO es el portador (§2.4): los dos
  // comparten el rojo de atención y se distinguen por la palabra, igual que PENDIENTE vs RECHAZADA.
  // La ausencia del glifo de mira es el refuerzo, no el canal: un bounty rebasado ya no es una caza
  // activa. `effective === false` ⇔ la tarifa vigente paga más que la oferta.
  // §CONSOLAS-ANCLA: «En pausa» manda sobre «rebasado» (sin precio comprobado no hay tarifa que lo rebase).
  const bountyPaused = bountyOn && pricing?.bounty?.paused === true;
  const bountyOutbid = bountyOn && !bountyPaused && pricing?.bounty?.effective === false;
  const Wrapper = readOnly ? 'div' : 'button';
  const stampText = cell.stampType ? tStamp(cell.stampType) : null;
  return (
    <Wrapper
      {...(readOnly
        ? { 'data-testid': 'stamp-cell', 'data-card-product-id': cell.cardProductId }
        : { type: 'button' as const, onClick: onOpen, 'aria-haspopup': 'dialog' as const })}
      className="flex h-full w-full flex-col text-left transition-colors focus-visible:shadow-focus focus-visible:outline-none"
    >
      {/* FinishMark (§16.6): banda superior de 3px — canal de color; el texto lo porta la
          etiqueta de acabado del TileHeader (doble canal, nunca banda sin texto). */}
      <FinishBand finish={variant.finish} />
      <TileHeader
        cell={cell}
        finish={variant.finish}
        finishLabel={finishLabel}
        dimmed={isGap}
        dashed={isGap}
        showFinishCount
        setCode={setCode}
      />
      {stampText && (
        <span className="mt-1 font-mono text-[10px] uppercase tracking-wide text-muted" data-testid="stamp-type">
          {stampText}
          {cell.stampLabel ? <span lang="en"> · {cell.stampLabel}</span> : null}
        </span>
      )}
      {versions && pricing && (
        <span className="mt-2 font-mono text-[10px] uppercase tracking-wide text-muted">{t('versions.priceOfDefault')}</span>
      )}
      {patternSlot ? null : pricing ? (
        <VariantPricingCompact pricing={pricing} marketRefCents={marketRef} />
      ) : (
        /* P-15: precio de mercado de ESTA variante (subtitulado "Mercado"), o affordance de pendiente. */
        <span className="mt-2 flex items-baseline gap-1.5 font-mono text-[10px] uppercase tracking-wide text-muted">
          <span>{versions ? t('versions.marketOfDefault') : t('marketLabel')}</span>
          {marketPrice != null ? (
            <span className="tabular-nums normal-case tracking-normal text-text">{marketPrice}</span>
          ) : (
            <span className="text-accent" title={t('marketPending')}>
              {t('marketPendingShort')}
            </span>
          )}
        </span>
      )}
      {showCost && <CostCellBadge costView={variant.costView} />}
      <span className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-2">
        {isGap && !versions && !patternSlot ? (
          <span className="font-mono text-[10px] uppercase tracking-wide text-accent">{t('gap')}</span>
        ) : (
          <span className="font-mono tabular-nums text-xs text-text">
            {t('totalCount', { count: shownCount })}
          </span>
        )}
        {isGap && missingDefault && (
          <span className="font-mono text-[10px] uppercase tracking-wide text-accent">{t('versions.missingDefault')}</span>
        )}
        {/* Badge bounty (P-22, §16.7b + enmienda §21.9c-1): mono en accent + glifo micro oficial de
            la mira TCG HUNT (§17.1d). Rebasado ⇒ se RETIRA el glifo y cambia la palabra; en
            columnas estrechas la etiqueta ENVUELVE a dos líneas antes que truncarse (§9.4). */}
        {bountyOn && (
          <span
            className="flex items-center gap-1 font-mono text-[10px] uppercase leading-tight tracking-[0.06em] text-accent"
            aria-label={bountyPaused ? tRootMsg('admin.bounty.en_pausaAria') : bountyOutbid ? t('bountyOutbidAria') : undefined}
          >
            {!bountyOutbid && !bountyPaused && <HuntMarkMicro size={14} />}
            {bountyPaused ? tRootMsg('admin.bounty.paused') : bountyOutbid ? tStatus('outbid') : tStatus('active')}
          </span>
        )}
      </span>
    </Wrapper>
  );
}

/**
 * §BMK.2 (DESIGN_SYSTEM) — bloque de dinero de una teja del COTIZADOR (`QuoterTile` y
 * `SeparateProductTile` en modo cotizador). Un `<dl>` apilado: «Valor de mercado» (secundaria, 13 px,
 * muted) ANTES de «Te pagamos» (héroe, 15 px, tinta, como la cifra de siempre).
 *
 * - `market` llega YA decidido por `visibleMarketCents` y formateado; `null` ⇒ el par NO existe en el
 *   DOM (ni «—», ni «MX$0.00», ni hueco oculto — API_CONTRACT §BMK.3).
 * - ⛔ Nada visual relaciona las dos cifras (§BMK.1 punto 2): las clases NO dependen de cuál es mayor,
 *   sin tachado, flecha ni color de comparación. Este componente ni siquiera recibe números.
 * - `fallback` (no disponible / error de producto aparte): no hay oferta que rotular ⇒ la línea de hoy,
 *   sin rótulos.
 * - `min-h` fijo: la llegada del lote de cotizaciones no empuja la grilla y una teja sin mercado no
 *   queda más corta que sus vecinas.
 */
function SellPriceBlock({
  market,
  price,
  pending,
  fallback,
  labelOnly,
  creditCents,
}: {
  market: string | null;
  price: string | null;
  pending: boolean;
  fallback: string | null;
  /** §CREDITO-TIENDA: ausente/`null` ⇒ la teja de siempre. */
  creditCents?: number | null;
  /** §BUYLIST-ES-VISIBLE: los precios van en los dos botones de abajo; aquí solo el rótulo «Te pagamos». */
  labelOnly?: boolean;
}) {
  const t = useTranslations('masterSet');
  const tSell = useTranslations('buylist.sellPrice');
  if (fallback != null) {
    return (
      <div className="mt-2 min-h-[4.5rem]">
        <p className="font-mono tabular-nums text-[15px] text-text">
          <span className="text-accent">{fallback}</span>
        </p>
      </div>
    );
  }
  const dt = 'font-mono text-[10px] uppercase leading-tight tracking-label text-muted';
  return (
    <dl className={cn('mt-2', !labelOnly && 'min-h-[4.5rem]')} data-testid="sell-price-block">
      {market != null && (
        <>
          <dt className={dt}>{tSell('market')}</dt>
          <dd className="mt-0 whitespace-nowrap font-mono tabular-nums text-[13px] text-muted">{market}</dd>
        </>
      )}
      <dt className={cn(dt, market != null && 'mt-1.5')}>{tSell('wePay')}</dt>
      {!labelOnly && (
        <dd className="mt-0 whitespace-nowrap font-mono tabular-nums text-[15px] text-text">
          {pending ? <span className="text-accent">{t('quoterPending')}</span> : price}
          <CreditQuoteLine cents={creditCents} className="whitespace-normal" />
        </dd>
      )}
    </dl>
  );
}

/**
 * Tarjeta de impresión del COTIZADOR (mode="quoter") — N-16: una tarjeta por (carta, acabado a
 * pintar) con su propio precio cotizado y su propio botón "Agregar" (agrega esa combinación al
 * carrito de venta con el precio ya cotizado server-side). Una variante SIN precio se SIGUE
 * mostrando en "precio pendiente" (el universo de acabados sale de displayFinishes, no de los precios).
 */
function QuoterTile({
  cell,
  variant,
  onAdd,
  imageLargeUrl,
  inCart,
  setCode,
  eager,
  spanishEnabled,
  leagueEnabled,
  onOpenCart,
  cartLanguage,
}: {
  cell: MasterSetCardCellDTO;
  variant: MasterSetVariantDTO;
  /** Idioma con el que la carta ya está en el carrito (null si no está o no hay dial). */
  cartLanguage?: CardLanguage | null;
  eager?: boolean;
  onAdd: (language?: CardLanguage) => void;
  spanishEnabled?: boolean;
  leagueEnabled?: boolean;
  onOpenCart?: (opener: HTMLElement | null) => void;
  /** P-43: imagen grande (client-only del cotizador) para el pop-up de detalle; fallback a la chica. */
  imageLargeUrl?: string;
  /** P-42: ¿esta (carta, acabado) ya está en el carrito? → teja sombreada/destacada. */
  inCart?: boolean;
  setCode: string | null;
}) {
  const t = useTranslations('masterSet');
  const tFinish = useTranslations('finish');
  const locale = useLocale() as AppLocale;
  const [detailOpen, setDetailOpen] = useState(false);
  const finishLabel = tFinish(variant.finish);
  const pending = variant.quote?.status === 'precio_pendiente';
  const price =
    variant.quote?.quotedPriceCents != null ? formatMoneyCents(variant.quote.quotedPriceCents, locale) : null;
  // §BMK.3: UNA regla (`visibleMarketCents`) y UNA fuente (`variant.quote.referencePrice`). El mismo
  // número va a la teja, al `aria-label` de «Agregar» y a la ventana de detalle.
  // (`variant.quote` es la forma plana del binder: su `status` ES el `quote.status` de la cotización.)
  const marketCents = visibleMarketCents(
    variant.quote ? { quote: { status: variant.quote.status }, referencePrice: variant.quote.referencePrice } : null,
  );
  const market = marketCents != null ? formatMoneyCents(marketCents, locale) : null;
  // §BUYLIST-ES-VISIBLE: dos botones solo si el dial está encendido, el servidor dice que la carta es elegible y trae las dos cifras.
  // Todas las cifras son del servidor (`quotedPriceCents` = inglés, `offers.es` = español); el cliente no calcula dinero.
  const esCents = variant.quote?.offers?.es ?? null;
  const twoPrices = hasTwoPrices(variant.quote, spanishEnabled) && !pending && price != null;
  const esPrice = esCents != null ? formatMoneyCents(esCents, locale) : null;
  const hasLeague = leagueEnabled === true && (variant.quote?.stampOptions?.length ?? 0) > 0;
  const priceBlock = (
    <SellPriceBlock
      market={market}
      price={price}
      pending={pending}
      fallback={!pending && price == null ? t('quoterUnavailable') : null}
      labelOnly={twoPrices}
      // §CREDITO-TIENDA: con dos precios el servidor solo manda el crédito del inglés: no se pinta.
      creditCents={twoPrices || pending || price == null ? null : variant.quote?.creditPriceCents}
    />
  );
  // P-42: marca textual «En el carrito» (doble canal del sombreado); con dos precios dice en qué idioma quedó (M-2).
  const inCartMark = inCart ? (
    <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.06em] text-success">
      {twoPrices && cartLanguage
        ? t('quoterInCartLang', { lang: cartLanguage === 'es' ? t('quoterPickEs') : t('quoterPickEn') })
        : t('quoterInCart')}
    </p>
  ) : null;
  const leagueClass = 'mt-1 font-mono text-[10px] uppercase leading-tight tracking-[0.06em] text-muted';
  // I-1: ya en el carrito la etiqueta abre el carrito (ahí se elige «De liga»); fuera, solo informa: sin callejón sin salida.
  const leagueTag = !hasLeague ? null : inCart && onOpenCart ? (
    <button
      type="button"
      data-testid="league-tag"
      className={cn(leagueClass, 'text-left underline underline-offset-2')}
      aria-label={t('quoterLeagueTagAria', { name: cell.name })}
      onClick={(e) => onOpenCart(e.currentTarget)}
    >
      {t('quoterLeagueTag')}
    </button>
  ) : (
    <p data-testid="league-tag" className={leagueClass}>
      {t('quoterLeagueTag')}
    </p>
  );
  return (
    <div
      // P-42: sombreado «ya está en el carro» — pozo de papel + regla de tinta discreta. Doble canal:
      // la banda visual la acompaña la etiqueta textual de abajo (data-in-cart para pruebas).
      data-in-cart={inCart ? 'true' : undefined}
      className={cn(
        'flex h-full flex-col',
        inCart && 'bg-surface-2 shadow-[inset_0_0_0_1px_var(--color-border-strong)]',
      )}
    >
      {/* P-14 (§18.3): el quoter adopta el FinishMark/FinishBand de §16.6 EXACTAMENTE como
          BinderTile — banda de 3px (canal color, decorativa); el texto lo porta la etiqueta
          de acabado del TileHeader (doble canal, nunca banda sin texto). */}
      <FinishBand finish={variant.finish} />
      {/* §18.2 / §BMK.2: «Te pagamos» es la cifra héroe secundaria (15px, mono, TINTA — el verde
          «Pagamos» queda exclusivo del BountyCard §16.7c). Sigue siendo un estimado y no una promesa
          (la cifra firme va en la oferta): eso se dice UNA vez por set con `quoterPriceNote`
          (DESIGN_SYSTEM §BMK.7), no en cada teja.
          P-43: el arte es clickeable → pop-up de detalle (imagen grande + datos). */}
      <TileHeader
        cell={cell}
        finishLabel={finishLabel}
        setCode={setCode}
        eager={eager}
        onImageClick={() => setDetailOpen(true)}
        imageAriaLabel={t('quoterDetailAria', { name: cell.name, finish: finishLabel })}
      />
      {/* M-1 (mockup B): con dos precios, «Te pagamos» y los botones viajan juntos al pie de la teja. */}
      {twoPrices ? (
        <>
          {inCartMark}
          {leagueTag}
          <div className="mt-auto">
            {priceBlock}
            <div className="pt-2.5">
              <QuoterPickButtons
                name={cell.name}
                finishLabel={finishLabel}
                enPrice={price ?? ''}
                esPrice={esPrice ?? ''}
                selected={inCart ? (cartLanguage ?? null) : null}
                onAdd={onAdd}
              />
            </div>
          </div>
        </>
      ) : (
        <>
          {priceBlock}
          {inCartMark}
          {leagueTag}
          <div className="mt-auto pt-2.5">
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              disabled={!variant.quote}
              onClick={() => onAdd()}
              // §BMK.4 (criterio 858): el botón anuncia lo que la teja enseña, con los mismos rótulos. La
              // variante la elige el ESTADO de la teja, nunca una comparación de cifras.
              aria-label={
                !pending && price != null && market != null
                  ? t('quoterAddAriaMarket', { name: cell.name, finish: finishLabel, market, price })
                  : !pending && price != null
                    ? t('quoterAddAriaPay', { name: cell.name, finish: finishLabel, price })
                    : t('quoterAddAria', {
                        name: cell.name,
                        finish: finishLabel,
                        price: pending ? t('quoterPending') : t('quoterUnavailable'),
                      })
              }
            >
              {t('quoterAdd')}
            </Button>
          </div>
        </>
      )}

      <CardDetailModal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        card={{
          name: cell.name,
          number: cell.number,
          setPtcgoCode: setCode,
          rarity: cell.rarity,
          productType: 'raw',
          imageLargeUrl,
          imageSmallUrl: cell.imageSmallUrl,
        }}
        finish={variant.finish}
        priceCents={variant.quote?.quotedPriceCents ?? undefined}
        pricePending={pending}
        marketCents={marketCents}
      />
    </div>
  );
}

/**
 * v1.29 (§4.27) / v1.30 (§4.29) — teja de un PRODUCTO SEPARADO (Deck Exclusive/promo) de la carta.
 * Es un producto vendible PROPIO con su propio `productId` y su propio precio por acabado: NO se
 * fusiona en la carta base ni cuenta para la completitud del set. Comparte la imagen de la carta
 * pero se rotula con su tipo de producto (Deck Exclusive / Promo). Money-safe: precio ausente → "—"
 * (nunca $0).
 *
 * - Modos de INVENTARIO (M1 / bóveda): PRESENTACIÓN — pinta el precio de MERCADO propio del producto.
 * - Modo COTIZADOR (`isQuoter`): v1.30 (§4.29) el producto es COTIZABLE como línea propia — pinta el
 *   ESTIMADO de buylist (cotizado server-side por `productId`) y un botón «Agregar» que lo manda al
 *   carrito de venta como su propia línea. Errores del contrato (`PRODUCT_NOT_FOUND`,
 *   `PRODUCT_CARD_MISMATCH`, `FINISH_NOT_AVAILABLE`) se muestran por-línea sin romper el binder.
 */
function SeparateProductTile({
  cell,
  product,
  finish,
  priceCents,
  isQuoter,
  quoteResult,
  inCart,
  onAdd,
  setCode,
  eager,
}: {
  cell: MasterSetCardCellDTO;
  product: CardProductDTO;
  eager?: boolean;
  finish: Finish;
  priceCents: number | null;
  isQuoter?: boolean;
  quoteResult?: BuylistBatchQuoteResultDTO;
  /** P-42 (SOLO quoter): ¿este producto separado (por su `productId`) ya está en el carrito? → teja sombreada. */
  inCart?: boolean;
  onAdd?: (quote: BuylistQuoteResponse) => void;
  setCode: string | null;
}) {
  const t = useTranslations('masterSet');
  const tFinish = useTranslations('finish');
  const locale = useLocale() as AppLocale;
  const finishLabel = tFinish(finish);
  const kindLabel = t(`productKind.${product.kind}`);
  const marketPrice = priceCents != null ? formatMoneyCents(priceCents, locale) : null;

  // v1.30 (§4.29): en el cotizador el ESTIMADO de buylist manda (cotizado server-side por productId).
  const quoteOk = quoteResult?.ok ? quoteResult : null;
  const quoteError = quoteResult && !quoteResult.ok ? quoteResult.error.code : null;
  const pending = quoteOk?.quote.status === 'precio_pendiente';
  const quotedPrice =
    quoteOk?.quote.quotedPriceCents != null ? formatMoneyCents(quoteOk.quote.quotedPriceCents, locale) : null;
  // §BMK.3/§BMK.4 (ARCHITECTURE §4.BMK (d)): en el cotizador el mercado sale SOLO de la cotización
  // (`quoteOk.referencePrice`, el que entró a la cifra). ⛔ Nunca `priceCents` (de
  // `CardProductDTO.prices[]`), que sigue sirviendo solo a los modos de inventario.
  const quoteMarketCents = isQuoter ? visibleMarketCents(quoteOk) : null;
  const quoteMarket = quoteMarketCents != null ? formatMoneyCents(quoteMarketCents, locale) : null;
  const quoterFallback = quoteError
    ? t('separateProductError')
    : !pending && quotedPrice == null
      ? t('quoterUnavailable')
      : null;
  // §BMK.4: rótulo accesible por ESTADO de la teja (con mercado / sin mercado / sin cifra).
  const ariaArgs = { name: product.name, kind: kindLabel, finish: finishLabel };
  const offerShown = !quoteError && !pending && quotedPrice != null;
  const quoterNoFigure = quoteError
    ? t('separateProductError')
    : pending
      ? t('quoterPending')
      : t('quoterUnavailable');
  const containerAria = !isQuoter
    ? // Modos de inventario: SIN cambio (mercado de catálogo del producto).
      t('separateProductAria', { ...ariaArgs, price: marketPrice ?? t('marketPending') })
    : offerShown && quoteMarket != null
      ? t('separateProductAriaMarket', { ...ariaArgs, market: quoteMarket, price: quotedPrice })
      : offerShown
        ? t('separateProductAriaPay', { ...ariaArgs, price: quotedPrice })
        : t('separateProductAria', { ...ariaArgs, price: quoterNoFigure });
  const addAria =
    offerShown && quoteMarket != null
      ? t('separateProductAddAriaMarket', { ...ariaArgs, market: quoteMarket, price: quotedPrice })
      : offerShown
        ? t('separateProductAddAriaPay', { ...ariaArgs, price: quotedPrice })
        : t('separateProductAddAria', { ...ariaArgs, price: quoterNoFigure });

  return (
    <div
      // P-42: sombreado «ya está en el carro» IDÉNTICO al de QuoterTile (pozo de papel + regla de
      // tinta discreta). Doble canal: la banda visual la acompaña la etiqueta textual de abajo
      // (`data-in-cart` para pruebas). Solo aplica en quoter (fuera del quoter `inCart` es undefined).
      data-in-cart={inCart ? 'true' : undefined}
      className={cn(
        'flex h-full flex-col',
        inCart && 'bg-surface-2 shadow-[inset_0_0_0_1px_var(--color-border-strong)]',
      )}
      aria-label={containerAria}
    >
      {/* FinishBand (§16.6): banda superior de 3px — canal de color; el texto lo porta la etiqueta. */}
      <FinishBand finish={finish} />
      <span className="relative block">
        <CardImage src={upgradeTcgplayerThumb(cell.imageSmallUrl)} alt={`${product.name} · ${finishLabel}`} eager={eager} />
        {/* Distintivo de PRODUCTO APARTE con scrim de tinta (§7.2b): separa visualmente del set base. */}
        <span className="absolute left-1 top-1 bg-[color:var(--color-ink)] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-[color:var(--color-on-ink)]">
          {kindLabel}
        </span>
      </span>
      <p lang="en" className="mt-2.5 line-clamp-2 font-serif text-[15px] leading-tight text-text">
        {product.name}
      </p>
      <p className="mt-1 font-mono text-[10px] uppercase leading-snug tracking-wide text-muted">
        <CardCode code={setCode} number={cell.number} />
        <span aria-hidden> · </span>
        <span className="text-text">{kindLabel}</span>
        <span aria-hidden> · </span>
        <span className="text-text">{finishLabel}</span>
      </p>

      {isQuoter ? (
        // COTIZADOR (§4.29): estimado de buylist PROPIO del producto + botón Agregar / error por-línea.
        <>
          {/* §BMK.2: el MISMO bloque de dinero que QuoterTile, con el mercado de la cotización. */}
          <SellPriceBlock market={quoteMarket} price={quotedPrice} pending={pending} fallback={quoterFallback} />
          {/* Error legible del contrato (productId inexistente / no cuelga del cardId) — no rompe el lote. */}
          {quoteError && (
            <p role="alert" className="mt-1 font-mono text-[10px] leading-snug text-accent">
              {t(`separateProductErrorCode.${quoteError}`)}
            </p>
          )}
          {/* P-42: marca textual «En el carrito» (doble canal del sombreado), idéntica a QuoterTile. */}
          {inCart && (
            <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.06em] text-success">
              {t('quoterInCart')}
            </p>
          )}
          <div className="mt-auto pt-2.5">
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              // Money-safe: sin cotización OK no se puede agregar como línea pagable (nunca $0). Una
              // línea en precio_pendiente SÍ es agregable (el backend fija su monto al recibir).
              disabled={!quoteOk || !onAdd}
              onClick={() => {
                if (!quoteOk || !onAdd) return;
                onAdd({
                  rarity: quoteOk.rarity ?? '',
                  finish: quoteOk.finish,
                  productId: quoteOk.productId ?? product.productId,
                  priceBasis: quoteOk.priceBasis,
                  quote: quoteOk.quote,
                  referencePrice: quoteOk.referencePrice,
                  paymentNotice: 'PAY_AFTER_RECEIPT',
                });
              }}
              aria-label={addAria}
            >
              {t('quoterAdd')}
            </Button>
          </div>
        </>
      ) : (
        // INVENTARIO/BÓVEDA: presentación del precio de MERCADO propio (money-safe: "—" sin precio).
        <span className="mt-2 flex items-baseline gap-1.5 font-mono text-[10px] uppercase tracking-wide text-muted">
          <span>{t('marketLabel')}</span>
          {marketPrice != null ? (
            <span className="tabular-nums normal-case tracking-normal text-text">{marketPrice}</span>
          ) : (
            <span className="text-accent" title={t('marketPending')}>
              {t('marketPendingShort')}
            </span>
          )}
        </span>
      )}
    </div>
  );
}

/**
 * §BUYLIST-429 (I-2): aviso de espera por 429 con cuenta atrás. El texto visible baja cada segundo
 * (`aria-hidden`); el lector de pantalla recibe un `role="status"` educado que solo cambia cada 10 s.
 */
function RateLimitWaitNotice({ until }: { until: number }) {
  const t = useTranslations('masterSet');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(1, Math.ceil((until - now) / 1000));
  const announced = Math.ceil(left / 10) * 10;
  return (
    <div className="mt-3">
      <p aria-hidden="true" className="text-sm text-muted">
        {t('quoterRateLimitWait', { seconds: left })}
      </p>
      <p role="status" aria-live="polite" className="sr-only">
        {t('quoterRateLimitWait', { seconds: announced })}
      </p>
    </div>
  );
}
