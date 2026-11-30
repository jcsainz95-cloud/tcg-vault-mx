import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { MAX_LIST_PRICE_CENTS } from './inventory.dto';

/** `PATCH /admin/inventory/:itemId/cost` (§PISO-COSTO F0b). Dinero en centavos enteros; `0` solo cuenta como regalo con `explicitZero`. */
export class SetItemCostDto {
  @IsInt() @Min(0) @Max(MAX_LIST_PRICE_CENTS) costCents!: number;
  /** IVA acreditable del costo (centavos). Ausente ⇒ el mismo cálculo del alta con el `iva_pct` vigente. */
  @IsOptional() @IsInt() @Min(0) @Max(MAX_LIST_PRICE_CENTS) ivaCents?: number;
  /** `true` con `costCents = 0` ⇒ regalo/promo confirmado (sale de «Piezas sin costo»). */
  @IsOptional() @IsBoolean() explicitZero?: boolean;
  @IsString() @IsNotEmpty() @MaxLength(100) idempotencyKey!: string;
}
