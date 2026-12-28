import { applyDecorators } from '@nestjs/common';
import { Expose, Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, Validate, ValidateIf, ValidateNested, ValidationArguments, ValidatorConstraint, ValidatorConstraintInterface } from 'class-validator';
import { BusinessException } from '../../../common/business.exception';
import { ACCESSORY_LINES_MAX, AccessoryLineInput } from '../../orders/dto/accessory-cart.dto';
import { DISCOUNT_CODE_MAX } from '../../orders/dto/orders.dto';
import { ShipmentStatus } from '@prisma/client';
import { CARRIER_TEXT_MAX, TRACKING_NUMBER_MAX } from '../guide-follow';

// SEC-C2: cota superior de `shippingCostCents`. Un valor absurdo distorsiona el P&L (M7) en
// silencio y, por encima de 2^31−1, desborda el `Int` de Postgres. Tope = MX$100,000 (en cents),
// holgado para el costo real de UN envío de paquetería y muy por debajo del Int32 máx.
export const SHIPPING_COST_MAX_CENTS = 100_000_00;

/** «Retiro vacío» = sin cartas NI accesorios (§BOVEDA-WA-ACC 2.6): se valida en el DTO. */
@ValidatorConstraint({ name: 'withdrawalNotEmpty', async: false })
export class WithdrawalNotEmptyConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const o = args.object as { inventoryItemIds?: unknown; accessories?: unknown };
    return (Array.isArray(o.inventoryItemIds) ? o.inventoryItemIds.length : 0) + (Array.isArray(o.accessories) ? o.accessories.length : 0) > 0;
  }
  defaultMessage(): string {
    return 'the withdrawal is empty (no cards and no accessories)';
  }
}

/** `inventoryItemIds` pasa a OPCIONAL (default `[]`): un retiro puede ser SOLO de accesorios. */
const WithdrawalItemIdsField = () =>
  applyDecorators(
    Expose(),
    Transform(({ value }) => (value === undefined || value === null ? [] : value)),
    IsArray(),
    IsString({ each: true }),
    Validate(WithdrawalNotEmptyConstraint),
  );

/** §BOVEDA-WA-ACC (2.6): `accessories: { accessoryId, quantity 1..99 }[]` (≤ 20, sin repetir `accessoryId`). ⛔ Sin precio ni envío propios. */
const WithdrawalAccessoriesField = () =>
  applyDecorators(
    IsOptional(),
    Transform(
      ({ value }) => {
        if (Array.isArray(value)) {
          const seen = new Set<unknown>();
          for (const l of value) {
            const id = l && typeof l === 'object' ? (l as { accessoryId?: unknown }).accessoryId : undefined;
            if (id !== undefined && seen.has(id)) throw BusinessException.badRequest('VALIDATION_ERROR', 'accessoryId must not repeat', { field: 'accessories' });
            seen.add(id);
          }
        }
        return value;
      },
      { toClassOnly: true },
    ),
    IsArray(),
    ArrayMaxSize(ACCESSORY_LINES_MAX),
    ValidateNested({ each: true }),
    Type(() => AccessoryLineInput),
  );

export class ShipmentQuoteDto {
  @WithdrawalItemIdsField() inventoryItemIds!: string[];
  /** §BOVEDA-WA-ACC (2.6): accesorios en custodia que viajan en el MISMO envío que las cartas. */
  @WithdrawalAccessoriesField() accessories?: AccessoryLineInput[];
  /** §BOVEDA-LAK (2.1): con `fulfillment='pickup_lak'` NO se pide ni se lee; sin el campo es obligatoria como hoy (con `ship` explícito y sin dirección ⇒ el servicio responde `400 VALIDATION_ERROR {field:'fulfillment'}`). */
  @ValidateIf((o: { fulfillment?: unknown }) => o.fulfillment === undefined) @IsString() addressId?: string;
  /** §BOVEDA-LAK (2.1): `pickup_lak` ⇒ recoger en Lak con cita por WhatsApp (envío 0, sin guía). Ausente = `ship`. */
  @IsOptional() @IsIn(['ship', 'pickup_lak']) fulfillment?: 'ship' | 'pickup_lak';
  /** 💰 v1.110⟨descuentos⟩ (§DSC.6/§DSC.8): opcional, string ≤ 40; solo un código de envío gratis aplica al retiro. */
  @IsOptional() @IsString() @MaxLength(DISCOUNT_CODE_MAX) discountCode?: string;
}

export class CreateShipmentDto {
  @WithdrawalItemIdsField() inventoryItemIds!: string[];
  /** §BOVEDA-WA-ACC (2.6): ver `ShipmentQuoteDto.accessories`. */
  @WithdrawalAccessoriesField() accessories?: AccessoryLineInput[];
  /** §BOVEDA-LAK (2.1): ver `ShipmentQuoteDto.addressId`. */
  @ValidateIf((o: { fulfillment?: unknown }) => o.fulfillment === undefined) @IsString() addressId?: string;
  /** §BOVEDA-LAK (2.1): ver `ShipmentQuoteDto.fulfillment`. */
  @IsOptional() @IsIn(['ship', 'pickup_lak']) fulfillment?: 'ship' | 'pickup_lak';
  /** 💰 v1.110⟨descuentos⟩ (§DSC.8): ver `ShipmentQuoteDto`. */
  @IsOptional() @IsString() @MaxLength(DISCOUNT_CODE_MAX) discountCode?: string;
}

export class UpdateStatusDto {
  @IsIn(['solicitado', 'picking', 'guia', 'enviado', 'entregado', 'cancelado'])
  to!: ShipmentStatus;
}

export class TrackingDto {
  // §RASTREO-GUIAS-FUERA §2 «Largos» (RGF-S1).
  @IsString() @MaxLength(CARRIER_TEXT_MAX) carrier!: string;
  @IsString() @MaxLength(TRACKING_NUMBER_MAX) trackingNumber!: string;
  // v1.4-finance: costo real MXN (centavos) que la plataforma paga al carrier. Opcional,
  // editable, entero >= 0. Interno de costo; NO se expone al cliente (API_CONTRACT §M4).
  // SEC-C2: cota superior para evitar distorsión silenciosa del P&L y overflow Int32.
  @IsOptional() @IsInt() @Min(0) @Max(SHIPPING_COST_MAX_CENTS) shippingCostCents?: number;
  /**
   * ⭐ **v1.64(4) / D55(c) (`API_CONTRACT §M10-IVA.8`, `ARCHITECTURE §4.44.f-ter`) — el IVA
   * ACREDITABLE de esa factura, CONGELADO al capturar.**
   *
   * `shippingCostCents` es **BRUTO** —el importe TOTAL de la factura de la paquetería, IVA
   * incluido, que es la cifra que trae el papel— y esto es su acompañante. El neto es una **RESTA**
   * (`shippingCostCents − shippingCostIvaCents`), ⛔ **nunca** una división por `(1+r)`:
   * `ShipmentRequest` **no tiene `ivaRatePct`**, así que derivarlo obligaría a leer el **dial vivo**
   * y un P&L histórico cambiaría al mover `iva_pct` — incumpliendo `IVA-5`.
   *
   * ⛔ **Se CAPTURA, no se deriva** (`IVA-11(c)`). Omitirlo deja la columna como estaba (`0` en las
   * filas históricas ⇒ `neto = bruto`, la dirección **conservadora**: subestima la ganancia, no la
   * infla). ⛔ Y **no se backfillea a `costo × 16/116`**: sería inventar un crédito fiscal que nadie
   * verificó.
   *
   * Misma cota que el bruto: un crédito absurdo distorsiona el P&L en silencio igual que el costo.
   */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(SHIPPING_COST_MAX_CENTS)
  shippingCostIvaCents?: number;
}
