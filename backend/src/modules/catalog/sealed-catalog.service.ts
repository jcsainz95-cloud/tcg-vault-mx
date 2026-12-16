import { Injectable, Logger } from '@nestjs/common';
import { buildCardSearchWhere } from '../../common/card-search';
import { Card, CardSet, InventoryItem, Prisma, SealedCondition, SealedSubtype } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PricingService, PriceInfo, MONEY_REF_WHERE, toPublicPriceInfo } from '../pricing/pricing.service';
import { SettingsService } from '../settings/settings.service';
import { SaleDecisionService } from '../pricing/sale-decision.service';
import { liveSalesFor, ListingPriceService } from '../pricing/listing-price.service';
import { SettingKey } from '../settings/settings.constants';
import { BusinessException } from '../../common/business.exception';
import {
  PRICE_CONVENTION_OF_NEW_ROWS,
  PriceBasis,
  SEALED_SALE_PRICE_INCLUDE,
  SealedSpreadSource,
  ivaIsIncluded,
  marketDisplayCentsOf,
} from '../../common/money';
import type { IvaDials, SealedProductSaleRef } from '../../common/money';
import { sealedMarketGradeKey } from '../pricing/pricing.types';
import { CardDTO, CatalogService, ListingDTO, SitemapItem, toCardDTO } from './catalog.service';
import { sealedIdentityKey } from './sealed-restock-notify.service';
import { SEALED_CONDITION_VALUES, SEALED_SUBTYPE_VALUES } from '../../common/enum-values';
// P-89 (deuda H3): aquí vivía una copia VERBATIM del `validateEnum` de `catalog.service.ts`. El
// validador es ahora UNO, en `common/`.
import { parseEnumFilter } from '../../common/enum-filter';
import { pieceDisplayIdentityOf } from '../../common/piece-display-identity';
// v1.96⟨mkt-tienda⟩ (§MKT.A / §13.2.3): `pricedAsOf` (fecha CDMX) + `ogImageUrl` (absoluta) de la FICHA.
import { toMexicoCityDateKey } from '../../common/business-days';
import { absoluteOgImageUrl } from '../../common/og-image';
import type { MerchantFeedRaw } from './merchant-feed';
import { upgradeSealedImageUrl } from '../inventory/sealed-image-host';

// v2.1.8: DERIVADOS del schema (`common/enum-values.ts`) — ver por qué ahí. CLASE E (§0-Q punto 3).
// P-89: `readonly <Enum>[]` en vez de `Set<string>`, para que el genérico de `parseEnumFilter`
// resuelva al enum y el `where` de Prisma deje de necesitar `as never`.
const SEALED_CONDITIONS: readonly SealedCondition[] = SEALED_CONDITION_VALUES;
const SEALED_SUBTYPES: readonly SealedSubtype[] = SEALED_SUBTYPE_VALUES;
const RANGES = ['5d', '15d', '1m', '3m', '6m', '1y', 'ytd', 'all'];

/**
 * `EQ-D1` — dominio del ORDEN de `GET /catalog/sealed` (§0-Q punto 6, clase **L**: no hay enum de
 * orden en `schema.prisma`; el dominio lo declara la línea del endpoint del contrato, §2-S).
 * Antes: `?sort=zzz` caía al `else` y devolvía `newest` **sin decirlo** (clamp silencioso, prohibido
 * por §0-Q punto 6). Ahora un token fuera de dominio ⇒ `400` con `field`+`allowed`.
 */
export const SEALED_LIST_SORT_VALUES = ['newest', 'price_asc', 'price_desc'] as const;
export type SealedListSort = (typeof SEALED_LIST_SORT_VALUES)[number];
/** El default declarado por el contrato (§2-S): vacío/ausente ⇒ `newest`, nunca `400`. */
const SEALED_LIST_SORT_DEFAULT: SealedListSort = 'newest';

// 💰 v1.83 (§M11-SP.1, SP-3): con el precio del dueño del producto (`SEALED_SALE_PRICE_INCLUDE`) — obligatorio.
/** La pieza pedida de la ficha (sin el precio del dueño: en la ficha agotada no se precia nada). */
type ItemWithCardOnly = InventoryItem & { card: Card & { set?: CardSet | null } };
type ItemWithCard = InventoryItem & {
  card: Card & { set?: CardSet | null };
  sealedProduct: SealedProductSaleRef | null;
};

/**
 * `SealedGroupDTO` del contrato (§DTOs), **declarado como tipo a propósito** (v2.1.7).
 *
 * El DTO se construía como un objeto literal sin tipo, así que **omitir un campo requerido no era un
 * error de compilación**: se emitió sin `priceBasis` ni `currency` y ningún test lo vio (los mocks
 * los horneaban). Declararlo convierte esa clase de fallo en un error de `tsc` — el candado más
 * barato que existe para un contrato.
 */
/**
 * v2.1.9 (D2, contrato §DTOs `SealedGroupSummaryDTO`) — **el DTO de la REJILLA de sellado:
 * `SealedGroupDTO` MENOS las TRES señales de precio.**
 *
 * Se van `priceBasis`, `referenceValue` y —esto es lo que se pasa por alto— **`priceSource`**: en
 * sellado `priceBasis` se DERIVA de `priceSource` (`override ⇒ override`; `*_spread ⇒ market`), así
 * que dejarlo publicaría **la misma señal con otro nombre**. Es exactamente el error que v2.1.6
 * documentó al retirar `isManualOverride` y descubrir que `source` filtraba igual.
 *
 * Misma razón y mismas garantías que `GroupedListingSummaryDTO` (ver su bloque en `catalog.service`):
 * §N.7 dice «SOLO fichas», nadie lo consume en la rejilla, y **tipo propio** en vez de campos
 * opcionales para que el compilador —y no un test— sostenga la diferencia.
 */
export interface SealedGroupSummaryDTO {
  representativeItemId: string;
  /** v1.106⟨mkt-fase2-r4⟩ (§MKT.H.4, ADITIVO): `InventoryItem.sealedProductId` del representante; `null` = sin ligar. Solo identidad de medición. */
  sealedProductId: string | null;
  card: CardDTO;
  productName: string;
  imageUrl: string | null;
  sealedSubtype: SealedSubtype | null;
  sealedCondition: SealedCondition;
  availableCount: number;
  /** `P` del representante — **con el IVA DENTRO** (§M10-IVA.3). Semántica «desde». */
  fromPriceCents: number;
  /** `true` bajo `IVA_INCLUSIVE`. */
  ivaIncluded: boolean;
  /** La **TASA**, para el rótulo. ⛔ **NO es el dial** (criterio 209). */
  ivaRatePct: number;
  currency: 'MXN';
}

export interface SealedGroupDTO {
  representativeItemId: string;
  /** v1.106⟨mkt-fase2-r4⟩ (§MKT.H.4, ADITIVO): `InventoryItem.sealedProductId` del representante; `null` = sin ligar. Solo identidad de medición. */
  sealedProductId: string | null;
  card: CardDTO;
  productName: string;
  imageUrl: string | null;
  sealedSubtype: SealedSubtype | null;
  sealedCondition: SealedCondition;
  availableCount: number;
  /**
   * ⭐ **`P` del representante — `fromPriceCents` PASA A LLEVAR EL IVA DENTRO** (§M10-IVA.3).
   * ⚠️ **El nombre NO cambia y ésa es la excepción del contrato**: aquí la semántica «desde» ya era
   * la misma y el contrato lo dice explícitamente (*«`fromPriceCents` pasa a llevar el IVA dentro`»*).
   * Lo que impide que un front sin migrar pinte la mentira son los **dos campos nuevos**, que son
   * REQUERIDOS: omitirlos no compila.
   */
  fromPriceCents: number | null;
  /** `true` bajo `IVA_INCLUSIVE`. */
  ivaIncluded: boolean;
  /** La **TASA**, para el rótulo. ⛔ **NO es el dial** (criterio 209). */
  ivaRatePct: number;
  /**
   * Detalle PROPIO del sellado: qué spread aplicó. Se conserva además de `priceBasis`.
   * ⭐ v1.115⟨mkt-conv2⟩ (§MKT.A.1): `fromPriceCents` y `priceSource` son `null` **si y solo si** `availableCount = 0`
   * (ficha agotada; entonces `priceBasis = 'pending'` y sin `referenceDisplayCents`). Con existencia, ver
   * `InStockSealedGroupDTO`: el compilador sostiene que la rejilla nunca recibe un `null`.
   */
  priceSource: SealedSpreadSource | null;
  /**
   * v2.0 (P-48) — DERIVADO de `priceSource`, para que el front tenga UNA sola regla de visibilidad
   * para las dos fichas, sin ramas por tipo de producto (§N.7).
   */
  priceBasis: PriceBasis;
  referenceValue: PriceInfo;
  /**
   * v1.90⟨miv⟩ (§MIV.2, ADITIVO) — el MERCADO **con IVA**; misma regla que en `GroupedListingDTO`: presente ⇔
   * `referenceValue.referenceMxnCents` presente (⇔ `priceBasis === 'market'`), derivado del valor YA PROYECTADO.
   * ⛔ No entra en `SealedGroupSummaryDTO` (rejilla).
   */
  referenceDisplayCents?: number;
  currency: 'MXN';
  /**
   * ⭐ v1.96⟨mkt-tienda⟩ (§MKT.A / §13.2.3, A3/A4) — fecha `YYYY-MM-DD` (zona `America/Mexico_City`) en que el
   * SERVIDOR resolvió el precio de ESTA respuesta (SSR/ISR ⇒ «precio al <pricedAsOf>» honesto). ⛔ NO es
   * `now()` del cliente. Money-safe: informativo. ⛔ NO entra en `SealedGroupSummaryDTO` (rejilla).
   */
  pricedAsOf: string;
  /**
   * ⭐ v1.96⟨mkt-tienda⟩ (§MKT.A / §13.2.3) — URL **ABSOLUTA** de la imagen para `og:image`; `null` ⇒ front
   * omite `og:image` (⛔ nunca inventa arte). ⚠️ Tamaño ≥1200×630 NO garantizado (ver BACKEND_NOTES Q1). ⛔ NO
   * entra en la rejilla.
   */
  ogImageUrl: string | null;
}

/** ⭐ v1.115 (§MKT.A.1) — el grupo CON existencia (≥ 1 pieza vendible): precio y fuente siempre presentes. */
export type InStockSealedGroupDTO = SealedGroupDTO & { fromPriceCents: number; priceSource: SealedSpreadSource };

/**
 * v1.90⟨miv⟩ (§MIV.3) — `GET /catalog/sealed/:inventoryItemId/value-history`: la forma de `SetValueHistoryResponse`
 * (con `product` en vez de `set`) más el mercado CON IVA por punto y en el cambio. Los netos (`valueMxnCents`,
 * `absMxnCents`, `pct`, `direction`) siguen viajando sin cambio. ⛔ Las rutas de set no usan este tipo.
 */
export interface SealedValuePointDTO {
  date: string;
  valueMxnCents: number;
  pricedCardCount: number;
  displayValueMxnCents: number;
}
export interface SealedValueHistoryResponse {
  product: { inventoryItemId: string; tcgplayerProductId: number; name: string };
  range: string;
  points: SealedValuePointDTO[];
  change: { absMxnCents: number; pct: number | null; direction: 'up' | 'down' | 'flat'; displayAbsMxnCents: number };
}

/** Una pieza sellada con su precio de venta YA resuelto (SEC-A1) y su referencia de mercado cruda. */
interface PricedSealed {
  item: ItemWithCard;
  /** `L` (escala de lista; con precio del dueño, su `L` equivalente). */
  salePriceCents: number;
  /** 💰 v1.113⟨portada⟩ (§DYN.5.6): `P` del día (o del cuerpo único en vivo) — lo que se exhibe y se cobra. */
  displayPriceCents: number;
  /** 💰 v1.83.1 (§M11-SP.12.3): `P` fijo del dueño, o `null` (⇒ `P` se deriva de `salePriceCents`). */
  fixedDisplayCents: number | null;
  source: SealedSpreadSource;
  /**
   * v2.0 (P-48) — se deriva AQUÍ, donde vive el `SealedSpreadResult` completo, y no en el builder del
   * DTO: reconstruirlo desde `source` sería un segundo cuerpo de la misma regla.
   */
  priceBasis: PriceBasis;
  /**
   * El «valor de mercado» exhibible (TCGCSV, con el gate de su fuente ya aplicado) de la MISMA foto que el precio: la fila del
   * día o, sin fila, el lote en vivo (v1.113.3, §DYN.5.5). `pending` si no mapeado o sin mercado.
   */
  marketRef: PriceInfo;
}

/**
 * ⭐ TL-MKT5-4 — los campos de IDENTIDAD de una ficha de sellado, de UN solo sitio: la ficha con existencia
 * (`toGroupDTO`, la pieza representante) y la agotada (`soldOutGroupDTO`, la pieza pedida) los toman de aquí, así que un
 * campo nuevo de identidad llega a las dos o a ninguna. Por LISTA BLANCA: ⛔ nada de estado, dueño ni precio de la pieza
 * (CNV-B3). Money-safe: no lee ni deriva ningún precio.
 *
 * El grid pinta la identidad real del `SealedProduct` (snapshot por-pieza) y, sin nombre resoluble, «Sellado sin
 * identificar» — JAMÁS el single ancla (v1.94.1⟨sellado-display⟩, resolutor único §4.34a.2(C)). ⛔ `item.sealedProduct` del
 * join SOLO trae el precio del dueño (sin `name`/`imageUrl`) ⇒ no se pasa al resolutor (sería un peldaño vivo vacío).
 * `ogImageUrl` (v1.96⟨mkt-tienda⟩ §MKT.A): la imagen resuelta si es absoluta, si no `null`; la rejilla la recorta.
 */
function sealedIdentityFieldsOf(item: ItemWithCardOnly) {
  const display = pieceDisplayIdentityOf({
    productType: item.productType,
    card: item.card,
    sealedProductId: item.sealedProductId,
    sealedProductName: item.sealedProductName,
    sealedImageUrl: item.sealedImageUrl,
  });
  const sealedImg = upgradeSealedImageUrl(display.imageSmallUrl);
  return {
    sealedProductId: item.sealedProductId ?? null,
    card: toCardDTO(item.card),
    productName: display.name,
    imageUrl: sealedImg,
    sealedSubtype: (item.sealedSubtype ?? null) as SealedSubtype | null,
    sealedCondition: (item.sealedCondition ?? 'mint') as SealedCondition,
    ogImageUrl: absoluteOgImageUrl(sealedImg),
  };
}

/**
 * SealedCatalogService (v1.23-sealed-sales, ARCHITECTURE §4.23e/§4.23h / API_CONTRACT §2-S) —
 * ventana de tienda del PRODUCTO CERRADO: grid AGREGADO por producto+condición («N disponibles»),
 * ficha con todas las piezas del grupo, y dos endpoints FEATURE-FLAGGED (tendencia de valor y
 * «avísame cuando vuelva»). El precio se resuelve server-side por precedencia money-safe
 * (override > mercado×spread > PRICE_PENDING) reusando `computeSealedSalePrice`. Sin N+1: 1 query de
 * piezas + 1 lote de referencias + agrupación en memoria (patrón `set-value.service`).
 */
/** «A la venta» del sellado: publicado de plataforma (la MISMA lectura del sitemap y del feed). */
const SEALED_PUBLIC_WHERE = { productType: 'sealed', status: 'listed', ownerType: 'platform' } as const;

@Injectable()
export class SealedCatalogService {
  private readonly logger = new Logger('SealedCatalogService');

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly settings: SettingsService,
    private readonly catalog: CatalogService,
    // 💰 v1.113⟨portada⟩ (§DYN.5.6): el precio del día. ⛔ Sin `@Optional()` (obligatorio en la app); el `?` es por los
    // unitarios que construyen a mano (sin él, todo se precia en vivo por el cuerpo único).
    private readonly listingPrices?: ListingPriceService,
  ) {
    this.decider = new SaleDecisionService(this.pricing);
  }

  /** 💰 §DYN.5.1 — el cuerpo único (piezas sin fila) y las referencias del lote. */
  private readonly decider: SaleDecisionService;

  // ---------------------------------------------------------------------------
  // Precio del sellado en LOTE — resuelve override/mercado×spread por pieza (money-safe).
  // ---------------------------------------------------------------------------
  private async loadPricedSealed(
    where: Prisma.InventoryItemWhereInput,
    // 💰 v1.83.1: los diales que la petición YA izó (solo el cálculo en vivo de piezas sin fila y el rótulo de la tasa).
    dials: IvaDials,
  ): Promise<PricedSealed[]> {
    const items = await this.prisma.inventoryItem.findMany({
      where,
      include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
      orderBy: { createdAt: 'desc' },
    });
    if (items.length === 0) return [];

    const sealed = await this.pricing.loadSealedSpreads();
    // 💰 v1.113⟨portada⟩ (API_CONTRACT §DYN.5.6): el precio es el DEL DÍA (`ListingPrice`); sin fila ⇒ el cuerpo único en vivo
    // (resolvedor ÚNICO del sellado: precio del producto > mercado×spread > PRICE_PENDING) + `missing_row`. v1.113.3
    // (§DYN.5.5): el «Valor de mercado» viaja con el precio (`sale.reference`, ya con el gate de la fuente); ⛔ con fila no se
    // lee ninguna referencia.
    const sales = this.listingPrices
      ? await this.listingPrices.salesFor(items, dials)
      : await liveSalesFor(this.decider, items, dials, await this.decider.loadBatch(items));

    const out: PricedSealed[] = [];
    for (const item of items) {
      const sale = sales.get(item.id);
      // Solo grupos con ≥1 pieza vendible (precio resuelto > 0). Money-safe: sin precio no se lista.
      if (!sale || sale.kind !== 'priced' || sale.decision.listPriceCents <= 0) continue;
      const d = sale.decision;
      out.push({
        item,
        salePriceCents: d.listPriceCents,
        fixedDisplayCents: d.fixedDisplayCents,
        displayPriceCents: d.unitPriceCents,
        // `priceSource` (ficha): `override` con precio a mano; si no, de qué spread salió según los spreads VIGENTES (la
        // misma regla de `computeSealedSalePrice`; un cambio de spread ya disparó `dial_change`, §DYN.5.3).
        source:
          d.priceBasis === 'override'
            ? 'override'
            : item.sealedSubtype != null && sealed.spreadPctBySubtype[item.sealedSubtype] != null
              ? 'subtype_spread'
              : 'global_spread',
        priceBasis: d.priceBasis,
        marketRef: sale.reference,
      });
    }
    return out;
  }

  /**
   * Clave de grupo: mapeado → `p:<productId>:<cond>`; no mapeado → `c:<cardId>:<subtype>:<cond>`.
   * ⭐ v1.87.3⟨wishlist⟩ (B-1 de QA, API_CONTRACT §WSH.7 (f) «Invariante»): UN solo cuerpo de la regla — la ficha agrupa con la
   * MISMA función con la que el «avísame» empareja (`sealedIdentityKey`). Candado WSH-T42 (d).
   */
  private groupKey(item: InventoryItem): string {
    return sealedIdentityKey(item);
  }

  /**
   * Construye el `SealedGroupDTO` de un grupo (miembros no vacíos). Representante = pieza más barata.
   *
   * ⭐ `fromPriceCents` sale de **derivar `P` sobre el `L` del representante** con los diales que se
   * le pasan (⛔ nunca leídos aquí dentro: el grid los iza una vez por petición).
   */
  private toGroupDTO(members: PricedSealed[], dials: IvaDials): InStockSealedGroupDTO {
    // 💰 v1.83.1 (§M11-SP.12.3): el representante es el de menor **`P`** (lo que paga el cliente), ⛔ no el de menor
    // `L`: con un precio del dueño, `L` es un equivalente y comparar equivalentes contra `L` reales elegiría mal.
    const sorted = [...members].sort((a, b) => this.displayOf(a, dials) - this.displayOf(b, dials));
    const cheapest = sorted[0];
    const item = cheapest.item;
    const referenceValue: PriceInfo =
      cheapest.marketRef.status === 'priced'
        ? cheapest.marketRef
        : { status: 'pending' };
    // v2.1.9 (D2): la referencia TAL COMO SALE al cliente. ⛔ v1.90⟨miv⟩: `referenceDisplayCents` se deriva de ÉSTA,
    // nunca de la cruda de arriba — con un precio a mano la cruda trae el mercado y lo publicaría (MIV-B3).
    const publicReference = toPublicPriceInfo(referenceValue, cheapest.priceBasis);
    const projectedMarketCents = publicReference.referenceMxnCents;
    return {
      representativeItemId: item.id,
      ...sealedIdentityFieldsOf(item),
      availableCount: members.length,
      // ⭐⭐ `P = round(L × (1 + t·r))` — la MISMA función que deriva el precio de una carta y el que
      // congela el checkout. *Si el sellado tuviera su propia derivación, la vitrina y el cobro
      // podrían separarse un centavo sin que nada fallara.*
      // 💰 v1.83.1 (E-3): con precio del dueño, SU `P` tal cual (`saleDisplayCentsOf`, SP-19).
      fromPriceCents: this.displayOf(cheapest, dials),
      ivaIncluded: ivaIsIncluded(PRICE_CONVENTION_OF_NEW_ROWS),
      ivaRatePct: dials.ivaRatePct,
      priceSource: cheapest.source,
      // v2.0 (P-48, contrato §DTOs) — REQUERIDO, y se omitía. El sellado NO cambia de matemática
      // (conserva su spread por presentación, §K/§4.23a): solo DERIVA su basis de `priceSource`
      //     override                        ⇒ 'override' ⇒ NO se muestra «Valor de mercado»
      //     subtype_spread | global_spread  ⇒ 'market'   ⇒ SÍ se muestra
      // Sin esto la ficha de sellado sufría el MISMO colapso que la de single: el front compara
      // `priceBasis === 'market'` y con `undefined` la comparación es siempre falsa.
      priceBasis: cheapest.priceBasis,
      // v2.1.6 (S48-M2): superficie ANÓNIMA ⇒ sin `source` (ver `toPublicPriceInfo`).
      // v2.1.9 (D2): y el NÚMERO de mercado viaja si y solo si `priceBasis === 'market'`. Este DTO es
      // el de la FICHA (`SealedGroupDetailResponse.group`); la rejilla usa `toGroupSummaryDTO`.
      referenceValue: publicReference,
      // v1.90⟨miv⟩ (§MIV.2): el mercado CON IVA, con la tasa de la MISMA lectura de diales (`dials.ivaRatePct`, la
      // del rótulo). Clave AUSENTE sin número proyectado (override/pendiente). ⛔ Nunca `ivaTransferPct` (P-MIV-5).
      ...(projectedMarketCents !== undefined && Number.isInteger(projectedMarketCents) && projectedMarketCents >= 0
        ? { referenceDisplayCents: marketDisplayCentsOf(projectedMarketCents, dials.ivaRatePct) }
        : {}),
      // Requerido por el contrato y también se omitía.
      currency: 'MXN',
      // ⭐ v1.96⟨mkt-tienda⟩ (§MKT.A): fecha CDMX del render (con `ogImageUrl`, de `sealedIdentityFieldsOf`). ⛔ Estos dos
      // campos NO viajan a la rejilla (`toGroupSummaryDTO` los recorta por lista blanca).
      pricedAsOf: toMexicoCityDateKey(new Date()),
    };
  }

  /**
   * 💰 `P` de una pieza preciada: el del precio del día (o del cuerpo único en vivo), ya resuelto — ⛔ aquí no se deriva nada
   * (§DYN.5.6: exhibido = cobrado). `dials` se conserva en la firma por los llamantes (rótulo de la tasa).
   */
  private displayOf(p: PricedSealed, _dials: IvaDials): number {
    return p.displayPriceCents;
  }

  /**
   * ⭐ v1.115⟨mkt-conv2⟩ (API_CONTRACT §MKT.A.1) — ficha AGOTADA: el grupo sin piezas vendibles.
   *
   * Identidad (`card`, `productName`, `imageUrl`, `ogImageUrl`, `sealedSubtype`, `sealedCondition`, `sealedProductId`) y
   * `representativeItemId` = la pieza pedida (la que acepta el «avísame», §WSH.7 (f)). Precio: `fromPriceCents`/
   * `priceSource` `null`, `priceBasis 'pending'`, `referenceValue` sin número, sin `referenceDisplayCents`.
   * ⛔ Se construye por LISTA BLANCA de campos de identidad: `status`, `ownerType`, `ownerUserId`, `listPriceCents`… de la
   * pieza no se leen aquí, así que no pueden salir (CNV-B3). ⛔ No toca el cálculo de ningún precio (no hay precio).
   */
  private soldOutGroupDTO(item: ItemWithCardOnly, dials: IvaDials): SealedGroupDTO {
    return {
      representativeItemId: item.id,
      ...sealedIdentityFieldsOf(item),
      availableCount: 0,
      fromPriceCents: null,
      ivaIncluded: ivaIsIncluded(PRICE_CONVENTION_OF_NEW_ROWS),
      ivaRatePct: dials.ivaRatePct,
      priceSource: null,
      priceBasis: 'pending',
      referenceValue: { status: 'pending' },
      currency: 'MXN',
      pricedAsOf: toMexicoCityDateKey(new Date()),
    };
  }

  /**
   * v2.1.9 (D2) — proyección de REJILLA: el mismo grupo **menos** `priceBasis`, `referenceValue` y
   * `priceSource`. Se construye desde el DTO de ficha (una sola fuente de agrupación y de precio,
   * SEC-A1) por lista blanca; el tipo propio hace que emitir cualquiera de los tres aquí NO COMPILE.
   */
  private toGroupSummaryDTO(members: PricedSealed[], dials: IvaDials): SealedGroupSummaryDTO {
    const g = this.toGroupDTO(members, dials);
    return {
      representativeItemId: g.representativeItemId,
      sealedProductId: g.sealedProductId,
      card: g.card,
      productName: g.productName,
      imageUrl: g.imageUrl,
      sealedSubtype: g.sealedSubtype,
      sealedCondition: g.sealedCondition,
      availableCount: g.availableCount,
      fromPriceCents: g.fromPriceCents,
      ivaIncluded: g.ivaIncluded,
      ivaRatePct: g.ivaRatePct,
      currency: g.currency,
    };
  }

  // ---------------------------------------------------------------------------
  // GET /catalog/sealed — grid AGREGADO por producto+condición.
  // ---------------------------------------------------------------------------
  async listSealed(q: {
    setId?: string;
    sealedSubtype?: string;
    condition?: string;
    q?: string;
    page: number;
    pageSize: number;
    sort?: string;
  }) {
    // `EQ-D1` — el ORDEN se valida ANTES de la lectura: un `400` por `?sort=` no debe costar una
    // consulta. Vacío/ausente ⇒ el default declarado; token fuera de dominio ⇒ `400` (§0-Q punto 6).
    const sort = parseEnumFilter('sort', q.sort, SEALED_LIST_SORT_VALUES) ?? SEALED_LIST_SORT_DEFAULT;
    const where: Prisma.InventoryItemWhereInput = {
      productType: 'sealed',
      status: 'listed',
      ownerType: 'platform',
    };
    // P-89 — §0-Q punto 1 fila 1: `if (q.X)` dejaba pasar `' '` (truthy en JS) a validar ⇒ `400`
    // donde la norma manda `200` sin filtrar. Medido por HTTP en los DOS ejes
    // (`test/integration/catalog-enum-filters-empty.e2e-spec.ts`). `echoValue` conserva
    // `details.value`, que este endpoint público ya publicaba.
    const sealedSubtype = parseEnumFilter('sealedSubtype', q.sealedSubtype, SEALED_SUBTYPES, { echoValue: true });
    if (sealedSubtype) where.sealedSubtype = sealedSubtype;
    const condition = parseEnumFilter('condition', q.condition, SEALED_CONDITIONS, { echoValue: true });
    if (condition) where.sealedCondition = condition;
    const cardWhere: Prisma.CardWhereInput = {};
    if (q.setId) cardWhere.setId = q.setId;
    if (q.q) {
      const qWhere = await buildCardSearchWhere(this.prisma, q.q, { legacy: 'name' });
      if (qWhere) cardWhere.AND = [qWhere];
    }
    if (Object.keys(cardWhere).length) where.card = cardWhere;

    // ⭐ Los diales, UNA lectura por petición (BE-25 + §4.44.b) — antes de preciar (v1.83.1: el precio del dueño
    // los necesita para su `L` equivalente).
    const dials = await this.settings.getIvaDials();
    const priced = await this.loadPricedSealed(where, dials);

    // Agrupa en memoria (patrón set-value): una tarjeta por producto+condición.
    const groups = new Map<string, PricedSealed[]>();
    for (const p of priced) {
      const k = this.groupKey(p.item);
      const arr = groups.get(k);
      if (arr) arr.push(p);
      else groups.set(k, [p]);
    }

    // v2.1.9 (D2): la REJILLA emite `SealedGroupSummaryDTO` — sin priceBasis/referenceValue/priceSource.
    const cards = [...groups.values()].map((members) => ({
      dto: this.toGroupSummaryDTO(members, dials),
      newestAt: Math.max(...members.map((m) => m.item.createdAt.getTime())),
    }));

    if (sort === 'price_asc') cards.sort((a, b) => a.dto.fromPriceCents - b.dto.fromPriceCents);
    else if (sort === 'price_desc') cards.sort((a, b) => b.dto.fromPriceCents - a.dto.fromPriceCents);
    else cards.sort((a, b) => b.newestAt - a.newestAt); // 'newest' (default)

    const total = cards.length;
    const start = (q.page - 1) * q.pageSize;
    const data = cards.slice(start, start + q.pageSize).map((c) => c.dto);
    return { data, page: q.page, pageSize: q.pageSize, total };
  }

  /**
   * ⭐ v1.96⟨mkt-tienda⟩ (§MKT.B / §13.3, E/SEO) — entradas de SELLADO para el sitemap: **una por GRUPO a la
   * venta** (producto+condición), ⛔ no por pieza. Reusa `loadPricedSealed` + `groupKey` (la MISMA agrupación
   * y la MISMA regla de «vendible» que la rejilla/ficha), así el sitemap nunca lista un grupo sin pieza
   * comprable. El `id` es el `representativeItemId` (la pieza más barata del grupo, = la que resuelve la ficha
   * `/es/sellado/<id>`). `lastmod` = `max(updatedAt)` de las piezas del grupo (mejor disponible; ver
   * `CatalogService.sitemapCardEntries` para el porqué de `updatedAt`).
   */
  async sitemapSealedEntries(): Promise<SitemapItem[]> {
    const dials = await this.settings.getIvaDials();
    return this.sitemapFromGroups(this.sealedGroups(await this.loadPricedSealed(SEALED_PUBLIC_WHERE, dials)), dials);
  }

  private sealedGroups(priced: PricedSealed[]): Map<string, PricedSealed[]> {
    const groups = new Map<string, PricedSealed[]>();
    for (const p of priced) {
      const k = this.groupKey(p.item);
      const arr = groups.get(k);
      if (arr) arr.push(p);
      else groups.set(k, [p]);
    }
    return groups;
  }

  private sitemapFromGroups(groups: Map<string, PricedSealed[]>, dials: Awaited<ReturnType<SettingsService['getIvaDials']>>): SitemapItem[] {
    return [...groups.values()].map((members) => {
      // Representante = la pieza más barata (mismo criterio que `toGroupDTO`), la que abre la ficha.
      const rep = [...members].sort((a, b) => this.displayOf(a, dials) - this.displayOf(b, dials))[0];
      const lastmod = Math.max(...members.map((m) => m.item.updatedAt.getTime()));
      return { type: 'sealed' as const, id: rep.item.id, lastmod: new Date(lastmod).toISOString() };
    });
  }

  /**
   * §GSHOP.B — insumos del feed de Merchant para SELLADO: una fila por GRUPO a la venta (misma consulta, agrupación y regla de
   * «vendible» que `sitemapSealedEntries`/la ficha). Precio = `fromPriceCents` del grupo (el `Offer.price` de la ficha). Solo
   * identidad y precio públicos (`toGroupDTO`); ⛔ nada de estado, dueño ni `L`.
   */
  async merchantFeedSealedRows(): Promise<MerchantFeedRaw[]> {
    const dials = await this.settings.getIvaDials();
    return this.feedFromGroups(this.sealedGroups(await this.loadPricedSealed(SEALED_PUBLIC_WHERE, dials)), dials);
  }

  /** Paridad feed = sitemap: UNA lectura de sellado a la venta de la que salen las dos proyecciones. */
  async publicSealedSnapshot(): Promise<{ sitemap: SitemapItem[]; feedRows: MerchantFeedRaw[] }> {
    const dials = await this.settings.getIvaDials();
    const groups = this.sealedGroups(await this.loadPricedSealed(SEALED_PUBLIC_WHERE, dials));
    return { sitemap: this.sitemapFromGroups(groups, dials), feedRows: this.feedFromGroups(groups, dials) };
  }

  private feedFromGroups(groups: Map<string, PricedSealed[]>, dials: Awaited<ReturnType<SettingsService['getIvaDials']>>): MerchantFeedRaw[] {
    return [...groups.entries()].map(([gk, members]) => {
      const g = this.toGroupDTO(members, dials);
      const setName = g.card.setName ?? '';
      return {
        kind: 'sealed' as const,
        refId: g.representativeItemId,
        groupKey: gk,
        title: [g.productName, setName && !g.productName.includes(setName) ? setName : '', 'Pokémon TCG'].filter((x) => x).join(' · '),
        description: `${g.productName}${setName ? ` (${setName})` : ''}. Producto sellado de fábrica de Pokémon TCG. Venta en TCG HUNT con envío a todo México.`,
        imageUrl: g.ogImageUrl,
        priceCents: g.fromPriceCents,
      };
    });
  }

  // ---------------------------------------------------------------------------
  // GET /catalog/sealed/:inventoryItemId — ficha (grupo + todas las piezas del grupo).
  // ---------------------------------------------------------------------------
  async sealedDetail(inventoryItemId: string) {
    // ⭐ v1.115⟨mkt-conv2⟩ (API_CONTRACT §MKT.A.1, ARCHITECTURE §13.8 (a)): la pieza de la URL SOLO dice qué
    // producto+condición se pide. ⛔ Sin filtro de `status`/`ownerType`: vendida, en bóveda de un cliente, retirada de
    // venta o con precio pendiente ⇒ se resuelve su GRUPO. `404` SOLO si no existe o no es sellado (CNV-B4).
    // ⛔ De esta fila solo se leen la clave de grupo (abajo) y, en el caso agotado, su identidad
    // (`soldOutGroupDTO`): nada de su estado ni de su dueño llega a la respuesta (CNV-B3, oráculo de estado).
    const requested = await this.prisma.inventoryItem.findFirst({
      where: { id: inventoryItemId, productType: 'sealed' },
      include: { card: { include: { set: true } } },
    });
    if (!requested) throw BusinessException.notFound();

    // Miembros del grupo (mismo producto+condición) publicados y de plataforma: las piezas vendibles DE AHORA.
    // ⭐ TL-MKT5-5 (CNV-B5): la pertenencia al grupo la decide la MISMA regla que agrupa la rejilla y el «avísame»
    // (`groupKey` = `sealedIdentityKey`: condición `null` ≡ `'mint'`, subtipo `null` ≡ `''`). El `where` solo acota a un
    // SUPERCONJUNTO (mismo producto, sin condición/subtipo) y el filtro por clave elige; ⛔ no se reescribe la regla en
    // Prisma, que no sabe que `null` y `'mint'` son la misma condición (antes: ficha 1 pieza, teja 2).
    const groupWhere: Prisma.InventoryItemWhereInput = {
      productType: 'sealed',
      status: 'listed',
      ownerType: 'platform',
      ...(requested.tcgplayerProductId != null
        ? { tcgplayerProductId: requested.tcgplayerProductId }
        : { tcgplayerProductId: null, cardId: requested.cardId }),
    };
    const requestedKey = this.groupKey(requested);
    const dials = await this.settings.getIvaDials();
    const priced = (await this.loadPricedSealed(groupWhere, dials)).filter((p) => this.groupKey(p.item) === requestedKey);

    // Con existencia ⇒ el grupo de ahora (representante = la vendible más barata, no la pedida). Agotado ⇒ `200` con
    // `listings: []` y la forma de §MKT.A.1 (⛔ ningún «último precio»: lo no vendible no tiene precio que se cobre).
    const group: SealedGroupDTO =
      priced.length > 0 ? this.toGroupDTO(priced, dials) : this.soldOutGroupDTO(requested, dials);
    // v2.1.9 (T-2): anotado con el tipo del contrato (`SealedGroupDetailResponse.listings`). 💰 §DYN.5.6: cada pieza con SU
    // precio ya resuelto (el mismo del grupo), ⛔ sin volver a calcular.
    const listings: ListingDTO[] = [...priced]
      .sort((a, b) => this.displayOf(a, dials) - this.displayOf(b, dials))
      .map((p) =>
        this.catalog.listingDTOOf(p.item, {
          sale: {
            kind: 'priced',
            from: 'row',
            decision: {
              unitPriceCents: p.displayPriceCents,
              listPriceCents: p.salePriceCents,
              fixedDisplayCents: p.fixedDisplayCents,
              priceBasis: p.priceBasis,
              marketMxnCents: null,
              marketBracket: null,
              finish: p.item.finish,
            },
            reference: p.marketRef,
          },
          ivaDials: dials,
        }),
      );

    const trendEnabled = (await this.settings.getString(SettingKey.SEALED_VALUE_TREND)) === 'on';
    const restockEnabled = (await this.settings.getString(SettingKey.SEALED_RESTOCK_ALERTS)) === 'on';
    return { group, listings, trendEnabled, restockEnabled };
  }

  // ---------------------------------------------------------------------------
  // GET /catalog/sealed/:inventoryItemId/value-history — FEATURE-FLAGGED sealed_value_trend.
  // ---------------------------------------------------------------------------
  async sealedValueHistory(inventoryItemId: string, range: string): Promise<SealedValueHistoryResponse> {
    if ((await this.settings.getString(SettingKey.SEALED_VALUE_TREND)) !== 'on') {
      throw BusinessException.notFound('FEATURE_DISABLED', 'sealed value trend is disabled');
    }
    const item = await this.prisma.inventoryItem.findFirst({
      where: { id: inventoryItemId, productType: 'sealed' },
      include: { card: { include: { set: true } } },
    });
    // Sin pieza o sin mapeo → sin serie de mercado (los no mapeados no tienen historial TCGCSV).
    if (!item || item.tcgplayerProductId == null) throw BusinessException.notFound();

    const normalizedRange = this.normalizeRange(range);
    const from = this.rangeStart(normalizedRange);
    // PPT-22-EXEMPT: sellado: PPT-1 no escribe sellado (productType 'sealed' solo lo escribe tcgcsv), así que no hay fila PPT que filtrar.
    const rows = await this.prisma.priceReference.findMany({
      where: {
        cardId: item.cardId,
        productType: 'sealed',
        gradeKey: sealedMarketGradeKey(item.tcgplayerProductId),
        finish: 'normal',
        ...(from ? { capturedDate: { gte: from } } : {}),
        // v1.50.3-f (M-43, §4.38l.4.4A): la serie de valor del sellado es una ruta de DINERO (es lo que
        // el cliente lee como «cuánto vale mi caja»). Solo filas de MERCADO.
        ...MONEY_REF_WHERE,
      },
      orderBy: { capturedDate: 'asc' },
      select: { capturedDate: true, priceMxnCents: true },
    });

    // Un punto por día (dedupe por fecha; con orden asc, la última vista gana).
    const byDate = new Map<string, number>();
    for (const r of rows) byDate.set(r.capturedDate.toISOString().slice(0, 10), r.priceMxnCents);

    // v1.90⟨miv⟩ (§MIV.3, P-MIV-6 «sí»): el mercado CON IVA por punto. La tasa se lee AQUÍ, después del interruptor
    // (con `sealed_value_trend=off` la ruta responde 404 sin leer diales — MIV-B8), una vez por petición. ⛔ Solo
    // `ivaRatePct`; `ivaTransferPct` no entra (P-MIV-5).
    const { ivaRatePct } = await this.settings.getIvaDials();
    const points: SealedValuePointDTO[] = [...byDate.entries()].map(([date, valueMxnCents]) => ({
      date,
      valueMxnCents,
      pricedCardCount: 1,
      displayValueMxnCents: marketDisplayCentsOf(valueMxnCents, ivaRatePct),
    }));

    // `pct` y `direction` siguen sobre el NETO (criterio 861: «el porcentaje no cambia»). El cambio en pesos con IVA
    // es la RESTA DE DOS CIFRAS CON IVA (último − primero), ⛔ no `marketDisplayCentsOf(absMxnCents)`: difieren por
    // redondeo (1 → 4: displays 1 → 5 ⇒ 4; la otra cuenta da 3). Serie vacía ⇒ 0.
    const change = {
      ...this.changeOf(points.map((p) => p.valueMxnCents)),
      displayAbsMxnCents:
        points.length === 0 ? 0 : points[points.length - 1].displayValueMxnCents - points[0].displayValueMxnCents,
    };
    return {
      product: {
        inventoryItemId: item.id,
        tcgplayerProductId: item.tcgplayerProductId,
        // v1.94.2⟨sellado-display⟩ — serie de valor de UN sellado: el nombre sale del resolutor único
        // (§4.34a.2(C)), JAMÁS el `card.name` del single ancla. Sin nombre resoluble ⇒ «Sellado sin
        // identificar». `item` ya trae `productType`/`sealedProductName`/`sealedImageUrl` (sin query nueva).
        name: pieceDisplayIdentityOf(item).name,
      },
      range: normalizedRange,
      points,
      change,
    };
  }

  // ---------------------------------------------------------------------------
  // POST /catalog/sealed/restock-subscriptions — FEATURE-FLAGGED sealed_restock_alerts.
  // ---------------------------------------------------------------------------
  async subscribeRestock(dto: { email: string; inventoryItemId: string }, userId?: string): Promise<{ subscribed: true }> {
    if ((await this.settings.getString(SettingKey.SEALED_RESTOCK_ALERTS)) !== 'on') {
      throw BusinessException.notFound('FEATURE_DISABLED', 'sealed restock alerts are disabled');
    }
    // rev v1.87⟨wishlist⟩ (§WSH.7 (b)): con sesión el servidor IGNORA `dto.email` y usa el correo de la cuenta (cierra «apuntar
    // un correo ajeno» para quien tiene cuenta). Una cuenta sin correo (staff) se trata como invitado.
    const account = userId
      ? await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } })
      : null;
    const accountEmail = account?.email?.trim().toLowerCase() ?? null;
    const email = accountEmail ?? (typeof dto.email === 'string' ? dto.email.trim().toLowerCase() : '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw BusinessException.validation('VALIDATION_ERROR', 'valid email is required', { field: 'email' });
    }
    const target = { email, userId: accountEmail ? (userId as string) : null };

    // ⭐ v1.87.3⟨wishlist⟩ (B-1 de QA, §WSH.7 (f)): la identidad la DERIVA el servidor de la pieza que la persona miraba.
    // CUALQUIER `status` y CUALQUIER `ownerType`: el caso que más importa es «se vendió la última mientras miraba» (la pieza
    // ya no está `listed` y puede ser de otro dueño) y la identidad del producto no cambia. La respuesta es neutra, así que
    // aceptar cualquier pieza sellada no revela nada que el `202` no oculte ya. ⇒ `sealedIdentityKey(fila) ===
    // sealedIdentityKey(pieza)` por construcción (la clave del grupo de la ficha: `groupKey` llama a la misma función).
    const piece = await this.prisma.inventoryItem.findUnique({
      where: { id: dto.inventoryItemId },
      select: { productType: true, cardId: true, sealedSubtype: true, sealedCondition: true, tcgplayerProductId: true },
    });
    // Respuesta NEUTRA (anti-enumeración, §4-G): pieza inexistente o no sellada ⇒ 202 sin fila.
    if (!piece || piece.productType !== 'sealed') return { subscribed: true };
    const cardId = piece.cardId;
    const sealedSubtype = piece.sealedSubtype ?? null;
    const tcgplayerProductId = piece.tcgplayerProductId ?? null;
    const sealedCondition: SealedCondition = piece.sealedCondition ?? 'mint';

    // rev v1.87⟨wishlist⟩ (§WSH.7 (b), D-WSH-3 capa 1), aplicado DESPUÉS de derivar y sobre las columnas derivadas: misma
    // identidad ya pendiente para este correo ⇒ no se crea otra; y un correo con `sealed_restock_max_pending_per_email`
    // pendientes ya no gana filas. Ambas, `202` NEUTRO. La capa que cuenta es la del envío (agrupa por correo): ésta tiene carrera.
    const sameIdentity: Prisma.SealedRestockSubscriptionWhereInput =
      tcgplayerProductId != null ? { tcgplayerProductId } : { tcgplayerProductId: null, cardId, sealedSubtype };
    const already = await this.prisma.sealedRestockSubscription.count({
      where: { email: target.email, notifiedAt: null, sealedCondition, ...sameIdentity },
    });
    const pendingForEmail = await this.prisma.sealedRestockSubscription.count({ where: { email: target.email, notifiedAt: null } });
    const cap = await this.settings.getNumber(SettingKey.SEALED_RESTOCK_MAX_PENDING_PER_EMAIL);
    if (already > 0) return { subscribed: true };
    if (pendingForEmail >= cap) {
      this.logger.warn(`restock-subscriptions: tope de ${cap} pendientes alcanzado para un correo; no se crea fila (202 neutro).`);
      return { subscribed: true };
    }
    await this.prisma.sealedRestockSubscription.create({
      data: {
        email: target.email,
        userId: target.userId,
        cardId,
        sealedSubtype,
        tcgplayerProductId,
        sealedCondition,
        notifiedAt: null,
      },
    });
    return { subscribed: true };
  }

  // ---------------------------------------------------------------------------
  // Helpers de rango (mismo conjunto que la gráfica de portafolio/set).
  // ---------------------------------------------------------------------------
  private normalizeRange(range: string): string {
    return RANGES.includes(range) ? range : '1m';
  }

  private rangeStart(range: string): Date | null {
    const now = new Date();
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    switch (range) {
      case '5d': d.setUTCDate(d.getUTCDate() - 5); return d;
      case '15d': d.setUTCDate(d.getUTCDate() - 15); return d;
      case '1m': d.setUTCMonth(d.getUTCMonth() - 1); return d;
      case '3m': d.setUTCMonth(d.getUTCMonth() - 3); return d;
      case '6m': d.setUTCMonth(d.getUTCMonth() - 6); return d;
      case '1y': d.setUTCFullYear(d.getUTCFullYear() - 1); return d;
      case 'ytd': return new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
      case 'all': default: return null;
    }
  }

  private changeOf(values: number[]): { absMxnCents: number; pct: number | null; direction: 'up' | 'down' | 'flat' } {
    if (values.length === 0) return { absMxnCents: 0, pct: null, direction: 'flat' };
    const first = values[0];
    const last = values[values.length - 1];
    const absMxnCents = last - first;
    const pct = first === 0 ? null : Math.round((absMxnCents / first) * 10000) / 100;
    const direction = absMxnCents > 0 ? 'up' : absMxnCents < 0 ? 'down' : 'flat';
    return { absMxnCents, pct, direction };
  }
}
