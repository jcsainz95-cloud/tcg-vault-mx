import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested, IsISO8601 } from 'class-validator';
import { Type } from 'class-transformer';
import { CardLanguage, Finish, ProductType, RawCondition } from '@prisma/client';
import { CARD_LANGUAGE_VALUES, FINISH_VALUES, PRODUCT_TYPE_VALUES } from '../../../common/enum-values';
// v2.1.9 (D4, §4.37): `rawCondition` es CLASE R — se declara literal, NO se deriva. PROJECT §E:
// «Solo compramos cartas en Near Mint (NM); si al recibir/verificar no está en NM, no se compra.»
// El literal `['NM']` que estaba inline en los tres DTOs de abajo era CORRECTO; ahora es además
// ÚNICO y con su cita al lado (`common/business-rules.ts`).
import { ACCEPTED_RAW_CONDITIONS } from '../../../common/business-rules';
// v1.70 (C15): la forma de una key de INE la declara quien la EMITE (`UploadsService`), para que no
// existan dos definiciones del mismo hecho en dos módulos.
import {
  KYC_INE_KEY_MAX_LENGTH,
  KYC_INE_KEY_PATTERN,
} from '../../uploads/uploads.service';

// v2.1.8: DERIVADO del schema (`common/enum-values.ts`) — un enum se declara UNA vez.
const FINISHES = FINISH_VALUES;

/**
 * v1.15 (ARCHITECTURE §4.16b) — cap de ítems por request del batch quote
 * (`POST /buylist/quote/batch`). Constante de servidor: cubre el `pageSize` 20 del grid del
 * cotizador con holgura sin ser vector de abuso. Vacío o sobre-cap → 400 VALIDATION_ERROR.
 */
export const BUYLIST_QUOTE_BATCH_MAX = 50;

/**
 * B-4 / S-B5 (pentest): cota dura de sanidad sobre `approvedPriceCents` en la decisión
 * carta-por-carta. Es la **primera línea** (rechazo 400 en el ValidationPipe) contra un
 * monto absurdo tipo el PoC `99999999` (MX$999,999). Fijada a **MX$10,000 = 1,000,000c**,
 * que coincide con el tope AML mensual por defecto (`buylist_cap_per_month_cents`): ningún
 * ítem individual puede aprobar más que el tope mensual completo. La cota fina y relativa
 * (≤ `quotedPriceCents` × factor, y ≤ tope por solicitud) se valida server-side en
 * `buylist.service.ts` (`itemDecision`).
 */
export const MAX_APPROVED_PRICE_CENTS = 1_000_000;

export class PublicQuoteDto {
  @IsString() cardId!: string;
  @IsIn(PRODUCT_TYPE_VALUES) productType!: ProductType;
  @IsOptional() @IsIn(ACCEPTED_RAW_CONDITIONS) rawCondition?: RawCondition;
  // v1.6-finish: acabado cotizado (default normal). Se valida server-side contra
  // card.availableFinishes (SEC-A1); fuera de la lista → 422 FINISH_NOT_AVAILABLE.
  @IsOptional() @IsIn(FINISHES) finish?: Finish;
  // v1.30 (§4.29): `productId` OPCIONAL/ADITIVO = TCGplayer productId (== CardProduct.tcgplayerProductId,
  // el MISMO que el front recibió en CardProductDTO.productId / separateProducts), NO el UUID interno.
  // Presente ⇒ la línea es ESE producto separado (acabado ∈ CardProduct.finishes; referencia por su
  // cardProductId). Ausente ⇒ set_base por (cardId, finish). productId inexistente → 422 PRODUCT_NOT_FOUND;
  // que no cuelga del cardId → 422 PRODUCT_CARD_MISMATCH (se resuelven server-side). Entero positivo.
  @IsOptional() @IsInt() @Min(1) productId?: number;
  // §BUYLIST-ES F1: idioma DECLARADO de la carta (default `en`). `es` con el interruptor apagado o en una línea no elegible ⇒ 400.
  @IsOptional() @IsIn(CARD_LANGUAGE_VALUES) language?: CardLanguage;
}

/**
 * v1.15 (BuylistQuoteItemDTO del contrato §6) — un ítem del batch quote. Espeja EXACTAMENTE los
 * campos del quote por-carta (`PublicQuoteDto`); SIN `qty` (el modelo es una línea por carta
 * física, ARCHITECTURE §4.16b). El `finish` se valida por-ítem server-side (SEC-A1).
 */
export class BuylistQuoteItemDto {
  @IsString() cardId!: string;
  @IsIn(PRODUCT_TYPE_VALUES) productType!: ProductType;
  @IsOptional() @IsIn(ACCEPTED_RAW_CONDITIONS) rawCondition?: RawCondition;
  @IsOptional() @IsIn(FINISHES) finish?: Finish;
  // v1.30 (§4.29): productId OPCIONAL por-ítem (misma semántica que el quote por-carta). Presente ⇒ la
  // línea es ESE CardProduct separado; errores por-ítem PRODUCT_NOT_FOUND / PRODUCT_CARD_MISMATCH (ok:false).
  @IsOptional() @IsInt() @Min(1) productId?: number;
  // §BUYLIST-ES F1: idioma DECLARADO de la carta (default `en`). `es` con el interruptor apagado o en una línea no elegible ⇒ 400.
  @IsOptional() @IsIn(CARD_LANGUAGE_VALUES) language?: CardLanguage;
}

/**
 * v1.15 (§4.16b) — `POST /buylist/quote/batch`. `items` no vacío (`@ArrayNotEmpty`) y con tope
 * `BUYLIST_QUOTE_BATCH_MAX` (`@ArrayMaxSize`). Vacío o sobre-cap → 400 VALIDATION_ERROR (nivel
 * request). Los errores de cada carta (NOT_FOUND / FINISH_NOT_AVAILABLE) son POR-ÍTEM (HTTP 200).
 */
export class BatchQuoteDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(BUYLIST_QUOTE_BATCH_MAX)
  @ValidateNested({ each: true })
  @Type(() => BuylistQuoteItemDto)
  items!: BuylistQuoteItemDto[];
}

export class RequestItemDto {
  @IsString() cardId!: string;
  @IsIn(PRODUCT_TYPE_VALUES) productType!: ProductType;
  @IsOptional() @IsIn(ACCEPTED_RAW_CONDITIONS) rawCondition?: RawCondition;
  // v1.6-finish: acabado del item (default normal), validado contra card.availableFinishes.
  @IsOptional() @IsIn(FINISHES) finish?: Finish;
  // v1.30 (§4.29): productId OPCIONAL/ADITIVO. Presente ⇒ la línea es ESE CardProduct separado — se
  // snapshotea en SellRequestItem.cardProductId (== productId TCGplayer).
  // ⚠️ CORREGIDO en v1.51 (M-46, §4.39d): este comentario decía «y al convertir a inventario la pieza
  // queda ligada a ese producto», y era **FALSO desde v1.30** — `InventoryItem` NO tenía columna
  // `cardProductId` y `convertToInventory` no la propagaba ni podía. **M-46 crea la columna y la
  // propagación**, así que ahora sí: al convertir, la pieza queda ligada a **ESE** producto vía
  // `InventoryItem.cardProductId`. Deuda documental registrada en `docs/TECH_DEBT.md` (INV-D7).
  // Dos ítems con mismo (cardId, finish) y distinto productId son
  // líneas físicas DISTINTAS. productId inexistente → 422 PRODUCT_NOT_FOUND; que no cuelga → 422
  // PRODUCT_CARD_MISMATCH. Entero positivo.
  @IsOptional() @IsInt() @Min(1) productId?: number;
  // §BUYLIST-ES F1: idioma DECLARADO de la carta (default `en`). `es` con el interruptor apagado o en una línea no elegible ⇒ 400.
  @IsOptional() @IsIn(CARD_LANGUAGE_VALUES) language?: CardLanguage;
  // v1.3.1: `category` REMOVIDO. El backend deriva la regla server-side de Card.rarity (SEC-A1);
  // un `category` que envíe el cliente lo descarta el ValidationPipe (whitelist).
}

/**
 * v1.70 (`C15`) — las DOS caras, con la MISMA forma exacta que emite `presign`. `@IsNotEmpty` no
 * basta: el patrón anclado es lo que descarta `'a'`, `'../otro/objeto'` y la cadena de 5.000
 * caracteres **sin tocar la red**.
 */
export class IneUploadKeysDto {
  @IsString() @MaxLength(KYC_INE_KEY_MAX_LENGTH) @Matches(KYC_INE_KEY_PATTERN) front!: string;
  @IsString() @MaxLength(KYC_INE_KEY_MAX_LENGTH) @Matches(KYC_INE_KEY_PATTERN) back!: string;
}

export class CreateRequestDto {
  @IsArray() @ArrayNotEmpty() @ValidateNested({ each: true }) @Type(() => RequestItemDto)
  items!: RequestItemDto[];
  /**
   * ⚠️ v1.51.3 (D36/D37, §6 · ARCHITECTURE §4.39q) — **LA DIRECCIÓN DE ORIGEN. OBLIGATORIA.**
   *
   * Es el único campo obligatorio nuevo de todo el ciclo. Sin domicilio de remitente **no se imprime
   * una etiqueta**, y D16 («la guía la ponemos nosotros») deja de ser ejecutable: el backend copia la
   * fila de la libreta a `SellRequest.pickupAddressSnapshot` en la MISMA transacción que crea la
   * solicitud.
   *
   * ### ⚠️ Por qué `@IsOptional()` aquí y el `422` en el servicio — es deliberado, no un olvido
   * El contrato exige **`422 PICKUP_ADDRESS_REQUIRED`** (`details: { field: "addressId" }`) cuando
   * falta, **no un `400 VALIDATION_ERROR`**: es un requisito **de negocio con remedio nombrado**
   * (capturar una dirección y reintentar), igual que `CLABE_REQUIRED`, del que es hermano exacto.
   * Si el pipe lo rechazara, el cliente recibiría el código genérico y **el front no sabría qué
   * pantalla abrir**. El pipe valida **forma**; el servicio valida **la puerta**.
   *
   * ⚠️ **BL-1 (el defecto que esta línea cierra):** este campo **no existía en el DTO** y el
   * `ValidationPipe` con `whitelist` **lo descartaba en silencio** — el frontend lo mandaba, la
   * solicitud nacía sin snapshot y **quedaba inofertable** (`422 PICKUP_ADDRESS_MISSING`) desde su
   * primer instante. *Un campo ausente de un DTO con whitelist no da error: da un dato perdido.*
   *
   * ⛔ **NO se acepta un domicilio suelto** (SEC-A1 aplicado a un dato que no es dinero): el cliente
   * manda **un identificador de su propia libreta** y el servidor resuelve. La defensa es la FORMA
   * del DTO — no hay campo de dirección que manipular.
   */
  @IsOptional() @IsString() addressId?: string;
  // v1.15 (ARCHITECTURE §4.16a, PII): `clabe` OPCIONAL. Si se omite, el backend resuelve la CLABE
  // del PROPIO usuario en archivo (KycProfile.clabeEnc, desencriptada — misma fuente que
  // reveal-clabe); si tampoco hay en archivo → 422 CLABE_REQUIRED. Con `clabe` presente el flujo
  // no cambia (formato 18 dígitos → CLABE_INVALID; nombre propio por blind index → CLABE_NOT_OWN_NAME).
  @IsOptional() @IsString() clabe?: string;
  /**
   * ⭐⭐ **v1.70 (`C15` / `SEC-PII-1`) — deja de ser un `@IsObject()` pelado.**
   * `seguridad` lo midió con el `ValidationPipe` real: `{front:'a', back:'b'}` daba **0 errores** y
   * los valores **sobrevivían al `whitelist`** ⇒ el intake daba `ineProvided = true` y el vendedor
   * pasaba **la compuerta AML** sin haber subido nada. Ahora la forma se valida como objeto anidado
   * (`@ValidateNested` + `@Type`), y el CONTROL —que la key salga de un presign de ESE usuario y que
   * el objeto exista— lo aplica `UploadsService.assertOwnedIneKeys` en el servicio.
   */
  @IsOptional() @ValidateNested() @Type(() => IneUploadKeysDto) ineUploadKeys?: IneUploadKeysDto;
  /** v1.102⟨mkt-fase2⟩ (API_CONTRACT §MKT.H.2): ver `SessionDto.measurement`. ⛔ Nunca 400 por este campo. */
  @IsOptional() measurement?: unknown;
  /** §ORIGEN-VISITA (API_CONTRACT_ORIGEN.md): opcional, sin validación de forma aquí (saneador puro `common/visit-origin.ts`). ⛔ Nunca 400. */
  @IsOptional() visitOrigin?: unknown;
}

export class RespondDto {
  @IsIn(['accept', 'decline']) decision!: 'accept' | 'decline';
}

/**
 * v1.51.3 (§6, D36/D37 · ARCHITECTURE §4.39q.4) — `PATCH /buylist/requests/:id/pickup-address`.
 *
 * **`{ addressId }` y NADA MÁS.** El servidor **re-resuelve y re-congela** el snapshot contra la
 * libreta del propio usuario; **no acepta campos de domicilio sueltos**. Misma forma —y la misma
 * razón— que `AdminPickupAddressDto`: *no existe «inyectar un domicilio que no es tuyo» porque no
 * hay dónde escribirlo.*
 *
 * Aquí el `addressId` **sí** es obligatorio de forma (`400 VALIDATION_ERROR` si falta): a diferencia
 * de `POST /buylist/requests`, este endpoint **no tiene otro trabajo** — una llamada sin `addressId`
 * no es «una solicitud a la que le falta un dato», es una petición vacía.
 */
export class PickupAddressDto {
  @IsString() @IsNotEmpty() addressId!: string;
}

/**
 * v1.51 (§M5, §4.39h) — UNA LÍNEA del cherry-pick al ofertar (D26, criterio 148).
 *
 * ⚠️ **SEC-A1: el monto DERIVADO no viaja aquí.** Lo calcula el servidor con `decideBuyLine` y la
 * curva vigente. Lo único que el cliente puede mandar es un **override explícito** — y **con motivo**,
 * que es lo que lo convierte en una decisión revisable en vez de una cifra huérfana.
 */
export class OfferLineDto {
  @IsString() @IsNotEmpty() itemId!: string;
  @IsIn(['buy', 'skip']) decision!: 'buy' | 'skip';
  // Cota dura de sanidad (la misma que `approvedPriceCents`); la cota FINA —el tope del operador
  // sobre el bruto resultante— la impone el servicio. `0` es un monto legal de override: nunca se
  // ofertaría, pero el DTO no es el sitio donde se decide eso (lo frena el piso de neto).
  @IsOptional() @IsInt() @Min(0) @Max(MAX_APPROVED_PRICE_CENTS) overridePriceCents?: number;
  // OBLIGATORIO ⇔ el override difiere del derivado — condición que **solo el servidor puede
  // evaluar** (necesita el derivado). Por eso aquí es opcional y el `422 OVERRIDE_REASON_REQUIRED`
  // sale del servicio, no del pipe. El pipe sí impone la LONGITUD cuando viene.
  @IsOptional() @IsString() @Length(3, 500) overrideReason?: string;
  // MESA-1: el derivado que la mesa mostró; si el servidor recalcula otro ⇒ 409 OFFER_PRICE_CHANGED.
  @IsOptional() @IsInt() @Min(0) @Max(MAX_APPROVED_PRICE_CENTS) expectedDerivedCents?: number;
}

/**
 * v1.51 (§M5) — `POST /admin/buylist/:id/offer`. **Las líneas deben cubrir EXACTAMENTE los ítems de
 * la solicitud** (ni faltar ni sobrar); eso lo valida el servicio con `422 OFFER_LINES_MISMATCH`,
 * porque el pipe no conoce la solicitud.
 */
export class OfferDto {
  @IsArray() @ArrayNotEmpty() @ValidateNested({ each: true }) @Type(() => OfferLineDto)
  lines!: OfferLineDto[];
}

/** v1.51 (§M5) — `POST /admin/buylist/:id/offer/cancel`. Motivo INTERNO (no PII), va al AuditLog. */
export class OfferCancelDto {
  @IsOptional() @IsString() @Length(0, 500) reason?: string;
}

/**
 * v1.51 (§6) — `POST /buylist/requests/:id/offer-response`. **`{ decision }` y NADA MÁS.**
 *
 * ⚠️ **SEC-A1 (criterio 120): la defensa es LA FORMA DEL DTO, no una validación.** No hay campo de
 * monto que manipular, así que una petición manipulada **no puede cambiar lo ofertado**; todo campo
 * extra lo descarta el `ValidationPipe` (whitelist). **Todo-o-nada** (D1): no existe vía para aceptar
 * solo algunas líneas ni para contraofertar.
 */
export class OfferResponseDto {
  @IsIn(['accept', 'reject']) decision!: 'accept' | 'reject';
  /** §CREDITO-TIENDA §6: cómo quiere que se le pague (omitido ⇒ `spei`). */
  @IsOptional() @IsIn(['spei', 'store_credit']) payoutMethod?: 'spei' | 'store_credit';
}

/** §CREDITO-TIENDA §6: body de `POST /buylist/requests/:id/payout-method`. */
export class PayoutMethodDto {
  @IsIn(['spei', 'store_credit']) payoutMethod!: 'spei' | 'store_credit';
}

/** §CREDITO-TIENDA §6: body de `POST /admin/buylist/:id/pay-credit`. */
export class PayCreditDto {
  /** `storeCredit.netCents` mostrado. Difiere del que se abonaría ⇒ 409 PAYOUT_CHANGED sin efectos. */
  @IsInt() @Min(0) expectedNetCents!: number;
}

/**
 * v1.51 (§M5, D19) — `POST /admin/buylist/:id/guide`.
 *
 * ⚠️ **NO HAY INTEGRACIÓN CON PAQUETERÍA, y es alcance CERRADO:** sin compra automática, sin
 * cotización de tarifas, sin rastreo en vivo y **sin validación del número contra el transportista**.
 * **El sistema solo guarda y muestra.** Por eso el DTO valida forma (longitud, trim) y nada más:
 * fingir una validación de guía sería prometer una verificación que no existe.
 */
export class GuideDto {
  @IsString() @Length(1, 100) carrier!: string;
  @IsString() @Length(1, 100) trackingNumber!: string;
}

/**
 * v1.51.1 (§M5) — `POST /admin/buylist/:id/confirm-shipment`. El costo REAL de la etiqueta es
 * **OPCIONAL** (fallback a la tarifa congelada).
 *
 * ⚠️ **FRONTERA MONEY-SAFE: este número NO ENTRA JAMÁS en `payoutNetCents`.** Al vendedor se le
 * descuenta **la tarifa congelada que aceptó**, cueste lo que cueste la etiqueta real (D25/criterio
 * 157). Es insumo **de reporte**, no de pago.
 */
export class ConfirmShipmentDto {
  @IsOptional() @IsInt() @Min(0) guideActualCostCents?: number;
}

/** v1.51.1 (§M5, D22) — `POST /admin/buylist/:id/guide/cancellation-done`. Misma frontera money-safe. */
export class GuideCancellationDoneDto {
  @IsOptional() @IsString() @Length(0, 500) note?: string;
  @IsOptional() @IsInt() @Min(0) guideActualCostCents?: number;
}

/**
 * v1.51.3 (§M5, D39) — `POST /admin/buylist/:id/decline`. Body vacío `{}` es válido.
 *
 * ⚠️ El `reason` es **motivo INTERNO, NO PII**: va al `AuditLog` y **NUNCA se le muestra al
 * vendedor ni entra al correo** — el correo 4 tiene **prohibido** explicar por qué no ofertamos.
 * **No lleva columna**: `declinedBy` + `closedAt` + la bitácora ya guardan el acto entero.
 */
export class DeclineDto {
  @IsOptional() @IsString() @Length(0, 500) reason?: string;
}

/**
 * v1.51.4 (§M5, BL-13) — `PATCH /admin/buylist/:id/pickup-address`.
 *
 * ⚠️ **NI EL CLIENTE NI EL ADMIN ESCRIBEN UN DOMICILIO: los dos ELIGEN una fila** de la libreta del
 * vendedor. *La defensa es la forma del DTO: no hay campo de dirección que manipular.* Si el vendedor
 * no tiene la buena en su libreta, **la añade ÉL** y el operador la selecciona — para eso el operador
 * tiene su teléfono (D12). ⛔ Prohibido teclearla, copiarla de un pedido o derivarla del KYC.
 */
export class AdminPickupAddressDto {
  @IsString() @IsNotEmpty() addressId!: string;
}

export class ItemDecisionDto {
  @IsIn(['approve', 'adjust', 'reject']) decision!: 'approve' | 'adjust' | 'reject';
  // B-4: cota dura de sanidad (MX$10,000). La cota fina (≤ quoted × factor y ≤ tope por
  // solicitud) la impone `BuylistService.itemDecision` server-side.
  @IsOptional() @IsInt() @Min(0) @Max(MAX_APPROVED_PRICE_CENTS) approvedPriceCents?: number;
  // v1.18-buylist-rejects (§M5): motivo del rechazo — OBLIGATORIO con decision:"reject"
  // (3–500 chars; falta/vacío → 400 VALIDATION_ERROR vía ValidationPipe). Para approve/adjust se
  // IGNORA (no se valida ni se persiste). El servicio re-valida (defensa en profundidad, con trim).
  // §BUYLIST-FLUJO F2b: con causa distinta de `other` la nota es opcional; la longitud 3–500 la impone el servicio segun la causa
  // (con `other`, o sin causa en la llamada legacy, sigue siendo obligatoria ⇒ 400 `field:'reason'`).
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
  /** §BUYLIST-FLUJO F2b: causa estructurada del rechazo (obligatoria con `reject`; la exige el controlador ⇒ 400 `field:'reasonCode'`). */
  @IsOptional()
  @IsIn(['not_received', 'condition_mismatch', 'wrong_card', 'other'])
  reasonCode?: 'not_received' | 'condition_mismatch' | 'wrong_card' | 'other';
  /** §BUYLIST-ES F3 §4.1: idioma recibido (default = el declarado) y producto de liga recibido (`null` = normal; ausente = el declarado). */
  // BES-9: `null` NO es «igual a lo declarado» (§4.7 exige un valor): se valida SI viene (ValidateIf sobre `undefined`), así `null` ⇒ 400.
  @ValidateIf((_o, v) => v !== undefined) @IsIn(CARD_LANGUAGE_VALUES) receivedLanguage?: CardLanguage;
  @IsOptional() @IsInt() @Min(1) @Max(2147483647) receivedProductId?: number | null;
  /** §MESA-ALZA regla 6: la cifra que la persona vio y confirma. Obligatoria cuando `approve` guardaría más que lo pactado (la exige el servicio). */
  @IsOptional() @IsInt() @Min(0) @Max(2147483647) expectedApprovedCents?: number;
  /** §MESA-ALZA-TOTAL regla 5: el total de la solicitud que el súper-admin confirma cuando pasa del tope por solicitud. */
  @IsOptional() @IsInt() @Min(0) @Max(2147483647) expectedRequestGrossCents?: number;
  /** §MESA-ALZA regla 11: el `revision.proposedAt` de la baja viva que la pantalla mostraba; `null` = no mostraba ninguna; ausente = como antes. */
  @IsOptional() @IsISO8601({ strict: true }) expectedRevisionProposedAt?: string | null;
}

/** §BUYLIST-ES F3 §4.1: lo recibido de UNA línea en `POST /admin/buylist/:id/receive`. */
export class ReceiveItemVersionDto {
  @IsString() @IsNotEmpty() @MaxLength(64) itemId!: string;
  // BES-9: `null` NO es «igual a lo declarado» (§4.7 exige un valor): se valida SI viene (ValidateIf sobre `undefined`), así `null` ⇒ 400.
  @ValidateIf((_o, v) => v !== undefined) @IsIn(CARD_LANGUAGE_VALUES) receivedLanguage?: CardLanguage;
  @IsOptional() @IsInt() @Min(1) @Max(2147483647) receivedProductId?: number | null;
}

/** `POST /admin/buylist/:id/receive`: cuerpo OPCIONAL (sin él, la recepción de siempre). */
export class ReceiveRequestDto {
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ReceiveItemVersionDto) items?: ReceiveItemVersionDto[];
  /** §BUYLIST-PERSONA: cómo llegó. En una solicitud marcada se asume `in_person` si falta. */
  @IsOptional() @IsIn(['ship', 'in_person']) receivedVia?: 'ship' | 'in_person';
  /** §BUYLIST-PERSONA: INE original cotejada contra el KYC; OBLIGATORIO `true` en una solicitud marcada. */
  @IsOptional() @IsBoolean() idChecked?: boolean;
}

/**
 * v1.18-buylist-rejects (§M5): query de `GET /admin/buylist/rejected-items`. Paginación inválida
 * (no entera, <1, pageSize>100) → 400 VALIDATION_ERROR (norma del contrato, a diferencia del
 * clamp del listado legacy). `userId?` filtra por vendedor (simetría F1).
 */
export class RejectedItemsQueryDto {
  @IsOptional() @IsString() userId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

export class PaySpeiDto {
  @IsString() speiReference!: string;
  /** §BUYLIST-FLUJO F1a: `payout.netCents` mostrado. Difiere del que se sellaria => 409 PAYOUT_CHANGED sin efectos. */
  @IsInt() @Min(0) expectedNetCents!: number;
}

/**
 * v1.24-buylist-request-reject (§M5): body de `POST /admin/buylist/:id/reject` (botón «Rechazar
 * solicitud»). `reason` OPCIONAL (0–500 chars) — motivo INTERNO del cierre a nivel solicitud, NO
 * PII, va al AuditLog (`after`); no se expone al cliente ni a correo (no hay correo en este flujo).
 * Body vacío `{}` es válido.
 */
export class RejectRequestDto {
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

/**
 * v1.51.18 (fase 8, §M5 · ARCHITECTURE §4.39m.3) — body de
 * `POST /admin/buylist/items/:itemId/convert-to-inventory`.
 *
 * ⚠️ **`locationId` es OPCIONAL y es el ÚNICO campo.** Se **ofrece** para no obligar a un segundo
 * viaje, pero **no se exige**: *bloquear la conversión por falta de ubicación atoraría el flujo de
 * pago, y el pago al vendedor no puede depender de que ya sepamos en qué caja va la carta* (criterio
 * 125). La pieza sin ubicación **sale SEÑALADA** en `pending-publish`, no bloqueada.
 *
 * ⛔ **NO existe `listPriceCents` aquí, y no es un olvido** (D10, criterio 126): *en todo el ciclo de
 * buylist **no existe** ningún campo para capturar el **precio de venta***, ni se «hereda» el precio
 * de compra como precio de venta. Lo fija la curva (§N.1) con su precedencia money-safe. **La defensa
 * es la FORMA DEL DTO**, no una validación: no hay campo que manipular (el `ValidationPipe` con
 * whitelist descarta cualquier extra).
 */
/**
 * §BUYLIST-FLUJO F2c (anexo §3): `POST /admin/buylist/items/:itemId/revise-price`. `revisedPriceCents` es entero; que sea menor que
 * lo ofertado y mayor que 0 lo decide el servicio (422 `REVISION_NOT_LOWER`). `note` obligatoria con `other` (el servicio, 400 `field:'note'`).
 */
export class ReviseItemPriceDto {
  @IsInt() revisedPriceCents!: number;
  /** §BUYLIST-ES F3 §4.1 punto 4: idioma/versión recibida junto con la baja por condición (el monto revisado se topa en la oferta congelada de lo recibido). */
  // BES-9: `null` NO es «igual a lo declarado» (§4.7 exige un valor): se valida SI viene (ValidateIf sobre `undefined`), así `null` ⇒ 400.
  @ValidateIf((_o, v) => v !== undefined) @IsIn(CARD_LANGUAGE_VALUES) receivedLanguage?: CardLanguage;
  @IsOptional() @IsInt() @Min(1) @Max(2147483647) receivedProductId?: number | null;
  @IsIn(['condition_mismatch', 'wrong_card', 'other']) reasonCode!: 'condition_mismatch' | 'wrong_card' | 'other';
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** §MESA-VERSION regla 9: la pantalla lo envía solo con la marca. `true` ⇒ salida a mano o 409; si viene y no es booleano (`null` incluido) ⇒ 400. */
  @ValidateIf((_o, v) => v !== undefined) @IsBoolean() manualPrice?: boolean;
}

/**
 * §BUYLIST-FLUJO F2c (anexo §3): `POST /buylist/requests/:id/items/:itemId/revision-response`. `accept` EXIGE `expectedRevisedPriceCents`
 * (la propuesta que el vendedor vio; el servidor la compara ⇒ 409 `REVISION_CHANGED`); `decline` no lleva monto (declinar es seguro).
 */
export class RevisionResponseDto {
  @IsIn(['accept', 'decline']) decision!: 'accept' | 'decline';
  /** Sin `@IsInt/@Min`: el `ValidationPipe` global no emite `details.field`; el servicio valida (entero > 0) y da 400 con `field`. */
  @IsOptional()
  expectedRevisedPriceCents?: number;
}

/** §BUYLIST-FLUJO F2c (anexo §5): `POST /buylist/requests/:id/items/:itemId/pickup`. */
export class PickupChoiceDto {
  @IsIn(['in_person', 'ship_back']) method!: 'in_person' | 'ship_back';
}

/** §BUYLIST-FLUJO F2a: body de `POST /admin/buylist/:id/convert-all` (misma forma que el de una linea; `locationId` opcional). */
export class ConvertAllDto {
  @IsOptional() @IsString() locationId?: string;
}

export class ConvertToInventoryDto {
  @IsOptional() @IsString() locationId?: string;
}
