/**
 * card-show-boletos.dto.ts — §CARDSHOW-BOLETOS §5. Cuerpo ESTRICTO (`StrictBodyPipe`) de la temporada del Pase anual.
 * `onlineSalesEnabled` (§11): ausente ⇒ se conserva lo guardado. `entries` y `earlyMinutes` no se editan.
 */
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, Matches, Max, Min, ValidateIf } from 'class-validator';
import { MAX_AMOUNT_CENTS, MIN_PRICE_CENTS } from './card-show-events.constants';

export const PASS_CANCEL_RULES = ['share', 'all', 'none'] as const;

export class PutPassSeasonDto {
  @IsInt() @Min(MIN_PRICE_CENTS) @Max(MAX_AMOUNT_CENTS) priceCents!: number;
  @IsInt() @Min(1) @Max(100_000) capacity!: number;
  @IsOptional() @IsDateString() salesOpenAt?: string | null;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) salesLastDay?: string | null;
  @IsIn(PASS_CANCEL_RULES) onCancel!: (typeof PASS_CANCEL_RULES)[number];
  @ValidateIf((o: PutPassSeasonDto) => o.onlineSalesEnabled !== undefined) @IsBoolean() onlineSalesEnabled?: boolean;
}
