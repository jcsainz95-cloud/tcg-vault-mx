import { applyDecorators } from '@nestjs/common';
import { Expose, Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsBoolean,
  IsDefined,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { GUEST_MAX_ITEMS } from '../guest-checkout.constants';
import { DISCOUNT_CODE_MAX } from './orders.dto';
import { stripInvisibles } from '../../users/person-name';
import { ADDRESS_LIMITS, POSTAL_CODE_PATTERN } from '../../users/address-rules';
import { AccessoryLineInput, AccessoryLinesField, CartNotEmpty, DeckPullInput, DeckPullsField } from './accessory-cart.dto';

/**
 * DTOs del GUEST CHECKOUT (API_CONTRACT §4-G.1/.2/.3/.4/.9). Todo lo que falla aquí sale como
 * `400 VALIDATION_ERROR` (ValidationPipe global). Las reglas de NEGOCIO (país ≠ MX, destino
 * bóveda, correo con cuenta) NO se validan aquí: viven en el servicio, porque tienen códigos
 * propios (`422 ADDRESS_NOT_MX`, `422 VAULT_REQUIRES_ACCOUNT`) o no deben validarse en absoluto
 * (anti-enumeración: el checkout JAMÁS consulta `User`).
 */
export class GuestAddressInput {
  // ⭐ v1.81 (M-64): las cotas salen de `users/address-rules.ts` (UN juego con la libreta y la corrección de la
  // dirección del envío, §M4-SHIP.19.20.1). Los valores no cambian respecto de v1.80 salvo la colonia.
  @IsString() @MaxLength(ADDRESS_LIMITS.line1) line1!: string;
  @IsOptional() @IsString() @MaxLength(ADDRESS_LIMITS.line2) line2?: string;
  /**
   * ⭐ v1.80.12.5 (§M4-SHIP.19.25.1, `HECHOS.md:57`): OBLIGATORIA como texto (1..120 tras trim), de la lista de
   * `GET /geo/postal-codes/:cp` **o escrita a mano**. El servicio (`resolveAddressGeo`) decide qué se guarda: el
   * canónico si casa con la lista, lo escrito si no; ⛔ nunca rechaza por geografía.
   */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(ADDRESS_LIMITS.neighborhood)
  neighborhood!: string;
  /**
   * ⭐ v1.80.12.5 (§M4-SHIP.19.25.1): OBLIGATORIO, 1..120 tras trim (antes aceptaba `""`). Con el CP en el catálogo
   * se sobrescribe con el municipio del catálogo (en CDMX, la alcaldía); con el CP fuera, se guarda lo escrito.
   */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(ADDRESS_LIMITS.city)
  city!: string;
  /** ⭐ v1.80.12.5: ídem `city` con el estado. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(ADDRESS_LIMITS.state)
  state!: string;
  /** CP mexicano: exactamente 5 dígitos. */
  @Matches(POSTAL_CODE_PATTERN) postalCode!: string;
  /**
   * País: se acepta CUALQUIER string en la capa de validación a propósito, para que un país
   * distinto de "MX" salga como `422 ADDRESS_NOT_MX` (código del contrato) y no como un
   * `400 VALIDATION_ERROR` genérico. Solo nacional (PROJECT §D).
   */
  @IsString() @MaxLength(2) country!: string;
  /** §CELULAR-ALTA (v2 §6.6): lo valida el servicio con `normalizeMxPhone` ⇒ 422 PHONE_INVALID (no 400). Se guarda normalizado. */
  @IsOptional() phone!: unknown;
  /**
   * §NOMBRE-APELLIDO §6: quien recibe, en casillas separadas (el invitado no tiene `User.name`). Las valida `createSession`
   * (`assertRecipientFirstLast`, reglas 1–4; 400 `details.{field,reason}`); el snapshot guarda `recipientName` unido.
   */
  @IsOptional() recipientFirstName?: unknown;
  @IsOptional() recipientLastName?: unknown;
  /** ⭐ v1.81 (§M4-SHIP.19.5): referencias para el repartidor, opcional, ≤ 70 (va a la guía). */
  @IsOptional() @IsString() @MaxLength(ADDRESS_LIMITS.references) references?: string;
}

/** §CONTACTO §2: borra los invisibles y recorta ANTES de validar y de guardar; lo que quede vacío falla como vacío. */
const CleanText = () => Transform(({ value }) => (typeof value === 'string' ? stripInvisibles(value).trim() : value));

/**
 * §CONTACTO §3.1 — la dirección de `session` (a domicilio Y al recoger): calle, colonia, ciudad y estado van limpios, y la calle
 * es 1..200. Clase aparte porque `quote` no cambia (no persiste nada).
 * ⚠️ Un validador declarado aquí ANULA los heredados de esa propiedad (class-validator): `line1` repite los suyos completos.
 * Colonia, ciudad y estado solo añaden la limpieza y conservan los de `GuestAddressInput`.
 */
export class GuestSessionAddressInput extends GuestAddressInput {
  @CleanText()
  @IsString()
  @MinLength(1)
  @MaxLength(ADDRESS_LIMITS.line1)
  declare line1: string;

  @CleanText() declare neighborhood: string;
  @CleanText() declare city: string;
  @CleanText() declare state: string;
}

/**
 * 💰 v1.86⟨accesorios⟩ (§AC.4): `inventoryItemIds` pasa a OPCIONAL (default `[]`; `@Expose` + `@Transform` lo vuelven
 * SIEMPRE un arreglo, así el validador de carrito vacío ve el objeto entero) y el carrito puede ser solo de accesorios.
 * Carrito vacío (sin piezas ni accesorios) ⇒ `400` AQUÍ, en el DTO (`CartNotEmpty`).
 */
const ItemIdsField = () =>
  applyDecorators(
    Expose(),
    Transform(({ value }) => (value === undefined || value === null ? [] : value)),
    IsArray(),
    ArrayMaxSize(GUEST_MAX_ITEMS),
    IsString({ each: true }),
    CartNotEmpty(),
  );

export class GuestQuoteDto {
  @ItemIdsField()
  inventoryItemIds!: string[];

  /** §AC.4: renglones de accesorio (≤ 20; `accessoryId` sin repetir ⇒ `400 {field:'accessoryLines'}`). ⛔ Sin precio. */
  @AccessoryLinesField() accessoryLines?: AccessoryLineInput[];

  /** §AC.4 / §AC.8: los decks del carrito (`pullToken` firmado; solo en el CUERPO). ≤ 10. */
  @DeckPullsField() deckPulls?: DeckPullInput[];

  /** Opcional en el quote (la tarifa es fija y nacional); si viene, se valida MX. */
  @IsOptional() @ValidateNested() @Type(() => GuestAddressInput) shippingAddress?: GuestAddressInput;

  /** v1.68.1 (§4-R.5): reclama la reserva PROPIA (read-only). Nunca en URL. */
  @IsOptional() @IsString() @MaxLength(200) retryOfCheckoutToken?: string;

  /** v1.68.1: OBLIGATORIO si viaja el token (regla §4-R.3); token sin correo ⇒ 400 VALIDATION_ERROR. */
  @ValidateIf((o: GuestQuoteDto) => o.retryOfCheckoutToken !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsEmail()
  @MaxLength(254)
  email?: string;

  /** 💰 v1.110⟨descuentos⟩ (§DSC.6): opcional, string ≤ 40; vacío ⇒ como ausente (lo normaliza `discounts/`). */
  @IsOptional() @IsString() @MaxLength(DISCOUNT_CODE_MAX) discountCode?: string;

  /** 💰 §ENV3: el `quoteId` de `POST /checkout/shipping-quote` (token firmado; ≤ 2048). En el quote es opcional y solo informativo. */
  @IsOptional() @IsString() @MaxLength(2048) shippingQuoteId?: string;

  /** §LAK A.2: `'pickup_lak'` ⇒ el desglose sale con envío 0 (sin cotización ni umbral). Ausente = `ship`. */
  @IsOptional() @IsIn(['ship', 'pickup_lak']) fulfillment?: 'ship' | 'pickup_lak';
}

export class GuestSessionDto {
  @ItemIdsField()
  inventoryItemIds!: string[];

  /** §AC.4 (aditivo, misma forma que en `GuestQuoteDto`). */
  @AccessoryLinesField() accessoryLines?: AccessoryLineInput[];

  @DeckPullsField() deckPulls?: DeckPullInput[];

  /**
   * OBLIGATORIO (criterio 47). Formato RFC-5322 simplificado + ≤254. El `@Transform` recorta
   * espacios ANTES de validar porque el contrato manda normalizar (trim + lowercase) server-side:
   * un correo pegado con un espacio de sobra no puede bloquear una compra legítima. El lowercase
   * lo aplica el servicio (es la clave de comparación del reclamo).
   */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsEmail()
  @MaxLength(254)
  email!: string;

  /**
   * OBLIGATORIA. `@IsDefined()` es imprescindible: `@ValidateNested()` a solas NO falla cuando el
   * valor es `undefined` (class-validator lo omite), y el pedido llegaría al servicio sin dirección.
   */
  // §CONTACTO §3.1: también al recoger en persona (nombre, celular y domicilio para coordinar; no se envía nada).
  @IsDefined()
  @ValidateNested()
  @Type(() => GuestSessionAddressInput)
  shippingAddress?: GuestSessionAddressInput;

  /** §LAK A.2: `'pickup_lak'` ⇒ envío 0, sin cotización. Ausente = `ship` (compatibilidad). */
  @IsOptional() @IsIn(['ship', 'pickup_lak']) fulfillment?: 'ship' | 'pickup_lak';

  /** §SPEI B.3: `'spei'` solo si la sesión pública dijo `speiAvailable` (si no ⇒ `409 SPEI_UNAVAILABLE`). Ausente = `card`. */
  @IsOptional() @IsIn(['card', 'spei']) paymentMethod?: 'card' | 'spei';

  @IsOptional() @IsIn(['es', 'en']) locale?: 'es' | 'en';

  /** v1.102⟨mkt-fase2⟩ (§MKT.H.2): ver `SessionDto.measurement`. ⛔ Nunca 400 por este campo. */
  @IsOptional() measurement?: unknown;
  /** §ORIGEN-VISITA (API_CONTRACT_ORIGEN.md): opcional, sin validación de forma aquí (saneador puro `common/visit-origin.ts`). ⛔ Nunca 400. */
  @IsOptional() visitOrigin?: unknown;

  /** Aceptación explícita de ventas finales + aviso de privacidad. Debe ser literalmente `true`. */
  @IsBoolean() @Equals(true) acceptedTerms!: boolean;

  /** Si se envía DEBE ser `direct_ship`; `vault` → 422 VAULT_REQUIRES_ACCOUNT (upsell, no error). */
  @IsOptional() @IsIn(['vault', 'direct_ship']) fulfillmentMode?: 'vault' | 'direct_ship';

  /**
   * v1.68 (§4-R.3): el `checkoutToken` de un intento anterior ⇒ el invitado RECUPERA su propia
   * reserva (200 reused / 201 con sustitución). Sin él, conducta de hoy, literal. Nunca en URL; solo
   * en este body. Mismo tope que `GuestTrackDto.token`.
   */
  @IsOptional() @IsString() @MaxLength(200) retryOfCheckoutToken?: string;

  /** 💰 v1.110⟨descuentos⟩ (§DSC.6): ver `GuestQuoteDto`. */
  @IsOptional() @IsString() @MaxLength(DISCOUNT_CODE_MAX) discountCode?: string;

  /** 💰 §ENV3: con `ship_v3_enabled=on` y pedido bajo el umbral es OBLIGATORIO (ausente/inválido/vencido ⇒ `409 SHIPPING_QUOTE_STALE`). */
  @IsOptional() @IsString() @MaxLength(2048) shippingQuoteId?: string;
}

export class GuestTrackDto {
  /** El token viaja en el CUERPO (nunca en la ruta): fuera de access logs, `Referer` y cachés. */
  @IsString() @MaxLength(200) token!: string;
}

/**
 * Unión discriminada `{ token }` XOR `{ email, orderNumber }`. La exclusividad se comprueba en el
 * servicio (400 VALIDATION_ERROR si vienen ambas o ninguna): `email` SOLO nunca se acepta —pedir
 * además el número de pedido lo inutiliza como oráculo de "¿este correo compró aquí?".
 */
export class GuestResendLinkDto {
  @IsOptional() @IsString() @MaxLength(200) token?: string;
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsEmail()
  @MaxLength(254)
  email?: string;
  @IsOptional() @IsString() @MaxLength(40) orderNumber?: string;
}

export class ClaimOrdersDto {
  /** §CELULAR-ALTA: opcional; solo se pide cuando ni la cuenta ni los pedidos tienen celular válido (422 PHONE_REQUIRED). */
  @IsOptional()
  phone?: unknown;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  orderIds!: string[];
}
