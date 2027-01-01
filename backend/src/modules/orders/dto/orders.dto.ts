import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { applyDecorators } from '@nestjs/common';
import { Expose, Transform } from 'class-transformer';
import { BusinessException } from '../../../common/business.exception';
import { MAX_CENTS } from '../../../common/money';
import { AccessoryLineInput, AccessoryLinesField, CartNotEmpty, DeckPullInput, DeckPullsField } from './accessory-cart.dto';

/** v1.82 · PNL-6 (`R69-1`): tope del motivo del reembolso total — el de toda nota de este módulo. */
export const REFUND_REASON_MAX = 500;

/**
 * v1.82 · PNL-6 — `@MaxLength(max)` **que además nombra el campo** (`400 VALIDATION_ERROR { field, max }`).
 *
 * El `ValidationPipe` global no emite `details.field` (TECH_DEBT BE-82: haría falta un `exceptionFactory`
 * en `main.ts`, que no es de este pase), y el contrato pide `{ field: 'reason' }`. El `@Transform` corre
 * dentro de `plainToInstance`, ANTES de class-validator, y una `BusinessException` lanzada ahí sale
 * intacta por `AllExceptionsFilter` ⇒ ⛔ el servicio no llega a correr (cero filas, cero Stripe).
 * El `@MaxLength` queda como declaración (y respaldo) con **la misma cifra**: un solo número.
 * Un no-string pasa intacto al `@IsString()` de siempre.
 */
function MaxLengthWithField(field: string, max: number): PropertyDecorator {
  return applyDecorators(
    Transform(
      ({ value }) => {
        if (typeof value === 'string' && value.length > max) {
          throw BusinessException.badRequest('VALIDATION_ERROR', `${field} must be at most ${max} characters`, {
            field,
            max,
          });
        }
        return value;
      },
      { toClassOnly: true },
    ),
    MaxLength(max),
  );
}

/** 💰 v1.110⟨descuentos⟩ (§DSC.6): tope del texto del código en el request (la forma canónica la pone el CHECK de M-92). */
export const DISCOUNT_CODE_MAX = 40;

/**
 * 💰 §BOVEDA-WA-ACC (2.1): con cuenta, `inventoryItemIds` pasa a OPCIONAL (default `[]`) y el carrito puede ser SOLO de accesorios
 * (o de un paquete de energías con sus cartas). Carrito vacío (sin piezas ni accesorios) ⇒ `400` aquí (`CartNotEmpty`).
 */
const AccountItemIdsField = () =>
  applyDecorators(
    Expose(),
    Transform(({ value }) => (value === undefined || value === null ? [] : value)),
    IsArray(),
    IsString({ each: true }),
    CartNotEmpty(),
  );

export class QuoteDto {
  @AccountItemIdsField() inventoryItemIds!: string[];
  /**
   * 💰 §BOVEDA-WA-ACC (2.1, BWA-5): renglones de accesorio (§AC.4: `{accessoryId, quantity 1..99}`) y paquetes de energías
   * (`deckPulls`) de una compra con cuenta, que va SIEMPRE a bóveda. ⛔ Sin precio: lo congela el servidor.
   */
  @AccessoryLinesField() accessoryLines?: AccessoryLineInput[];
  @DeckPullsField() deckPulls?: DeckPullInput[];
  /** 💰 v1.110⟨descuentos⟩ (§DSC.6): opcional, string ≤ 40; vacío ⇒ como ausente (lo normaliza `discounts/`). */
  @IsOptional() @IsString() @MaxLength(DISCOUNT_CODE_MAX) discountCode?: string;

  /**
   * 💰 §ENV3: el `quoteId` de `POST /checkout/shipping-quote`. Se ACEPTA (el front lo manda igual en las dos sesiones) y se IGNORA: la
   * compra con cuenta es a bóveda y no cobra envío (el retiro de bóveda con motor propio es ENV3-b).
   */
  @IsOptional() @IsString() @MaxLength(2048) shippingQuoteId?: string;

  /** 💰 §CREDITO-TIENDA §6: «Usar mi crédito». */
  @IsOptional() @IsBoolean() useStoreCredit?: boolean;
}

export class SessionDto {
  @AccountItemIdsField() inventoryItemIds!: string[];
  /** §LAK A.2: con destino bóveda `pickup_lak` ⇒ `400 VALIDATION_ERROR` (lo decide el servicio). Ausente = `ship`. */
  @IsOptional() @IsIn(['ship', 'pickup_lak']) fulfillment?: 'ship' | 'pickup_lak';
  /** §SPEI B.3: `spei` solo si la sesión pública dijo `speiAvailable` (si no ⇒ `409 SPEI_UNAVAILABLE`). Ausente = `card`. */
  @IsOptional() @IsIn(['card', 'spei']) paymentMethod?: 'card' | 'spei';
  @IsOptional() @IsString() billingProfileId?: string;
  /** 💰 v1.86⟨accesorios⟩ (§AC.5): ver `QuoteDto`. */
  @AccessoryLinesField() accessoryLines?: AccessoryLineInput[];
  @DeckPullsField() deckPulls?: DeckPullInput[];
  /**
   * v1.102⟨mkt-fase2⟩ (API_CONTRACT §MKT.H.2) — opcional y SIN validación de forma aquí: lo lee campo a campo el
   * saneador puro (`measurement/measurement-input.ts`), que descarta lo que no cumple. ⛔ Nunca 400 por este campo.
   */
  @IsOptional() measurement?: unknown;
  /** §ORIGEN-VISITA (API_CONTRACT_ORIGEN.md): opcional, sin validación de forma aquí (saneador puro `common/visit-origin.ts`). ⛔ Nunca 400. */
  @IsOptional() visitOrigin?: unknown;
  /** 💰 v1.110⟨descuentos⟩ (§DSC.6): ver `QuoteDto`. */
  @IsOptional() @IsString() @MaxLength(DISCOUNT_CODE_MAX) discountCode?: string;
  /** 💰 §ENV3: ver `QuoteDto.shippingQuoteId` (aceptado e ignorado: la compra con cuenta es a bóveda, sin envío). */
  @IsOptional() @IsString() @MaxLength(2048) shippingQuoteId?: string;
  /** 💰 §CREDITO-TIENDA §6: «Usar mi crédito», y el crédito que la pantalla MOSTRÓ (obligatorio con `useStoreCredit`). */
  @IsOptional() @IsBoolean() useStoreCredit?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_CENTS) expectedCreditCents?: number;
}

export class RefundDto {
  // 🔒 v1.82 (PNL-6, `R69-1`): 0–500 caracteres; más ⇒ `400 VALIDATION_ERROR {field:'reason'}`. ⛔ Sin
  // `MinLength` (rompería a quien hoy manda `""`).
  @IsString() @MaxLengthWithField('reason', REFUND_REASON_MAX) reason!: string;
  /**
   * 💰 v1.80.5 (SEC-SHIP-B10, §M4-SHIP.18.4): en una orden `vault` con cartas ya en manos del cliente
   * (`already_withdrawn`) el reembolso total exige esta confirmación explícita ⇒ si no, `422
   * REFUND_CONFIRMATION_REQUIRED {required:['pieces_with_customer'], items}`.
   */
  @IsOptional() @IsBoolean() confirmPiecesWithCustomer?: boolean;
  /**
   * 💰 v1.80.8.6 (§M4-SHIP.18.12 (4)) — motivo CERRADO del reembolso total de un pedido YA ENVIADO
   * (`not_arrived | arrived_damaged`, clase R `ACCEPTED_SHIPPED_REFUND_REASONS`). Solo `@IsOptional` (lo conserva el
   * `whitelist`): el dominio lo valida el servicio para responder `400 {field:'shippedReason', allowed}`.
   */
  @IsOptional() shippedReason?: unknown;
}

/** 🔒 v1.80.5/.6 (§M4-SHIP.18.10) — `POST /admin/orders/:id/reclaim-vault`. */
export class ReclaimVaultDto {
  @IsString() @MinLength(3) @MaxLength(500) note!: string;
  /** «Saqué de su caja las cartas de retiros preparados o con guía». */
  @IsOptional() @IsBoolean() confirmUnpacked?: boolean;
  /** v1.80.6 (SEC-SHIP-B12): acota `confirmUnpacked` a estas piezas (1–50; solo con `confirmUnpacked:true`). */
  @IsOptional() @IsArray() @ArrayNotEmpty() @ArrayMaxSize(50) @IsString({ each: true }) inventoryItemIds?: string[];
}

/**
 * v1.21.2 (§M3) — desenlace HUMANO de una pieza congelada por un contracargo con envío vivo.
 * `note` es OBLIGATORIA (3–500): es el registro de lo que el operador vio en el estante, y lo
 * único que queda como evidencia de por qué la carta volvió (o no) al inventario.
 */
export class ChargebackInventoryDto {
  @IsIn(['recuperada', 'no_recuperada', 'reexpedir'])
  outcome!: 'recuperada' | 'no_recuperada' | 'reexpedir';

  @IsString() @MinLength(3) @MaxLength(500) note!: string;
}
