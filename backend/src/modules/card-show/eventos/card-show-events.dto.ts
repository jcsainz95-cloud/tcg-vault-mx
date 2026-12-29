/**
 * card-show-events.dto.ts — §CARDSHOW-EVENTOS entrega 1. Cuerpos ESTRICTOS (`StrictBodyPipe`: propiedad extra ⇒ 400
 * VALIDATION_ERROR {field}). `@IsOptional()` admite `null` (borrar un dato anulable); las propiedades que NO son
 * anulables se rechazan con `null` en el servicio.
 */
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MAX_AMOUNT_CENTS, MAX_DAYS, MAX_RULES, MAX_TABLES, MIN_PRICE_CENTS } from './card-show-events.constants';
import { ACCOUNT_LIMIT } from './card-show-order-lock.util';

const NO_ANGLE = /^[^<>\u0000]*$/; // texto plano: sin `<`/`>` (nada se pinta como HTML)
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const PAY_METHODS = ['transfer', 'cash', 'card', 'other'];
const EXPENSE_CATEGORIES = ['venue', 'prizes', 'staff', 'advertising', 'other'];
const MINORS = ['with_guardian', 'adults_only'];

export class RuleDto {
  @IsString() @IsNotEmpty() @MaxLength(200) @Matches(NO_ANGLE) q!: string;
  @IsString() @IsNotEmpty() @MaxLength(2000) @Matches(NO_ANGLE) a!: string;
  @IsBoolean() visible!: boolean;
}

abstract class EventFieldsDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120) @Matches(NO_ANGLE) name?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(40) @Matches(NO_ANGLE) shortName?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120) @Matches(NO_ANGLE) venueName?: string;
  @IsOptional() @IsString() @MaxLength(120) @Matches(NO_ANGLE) venueArea?: string | null;
  @IsOptional() @IsString() @MaxLength(240) @Matches(NO_ANGLE) venueAddress?: string | null;
  @IsOptional() @IsString() @MaxLength(60) timezone?: string;
  @IsOptional() @IsDateString() salesOpenAt?: string | null;
  @IsOptional() @IsDateString() salesCloseAt?: string | null;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(60) @Matches(NO_ANGLE) entryName?: string;
  @IsOptional() @IsString() @MaxLength(300) @Matches(NO_ANGLE) entryNote?: string | null;
  @IsOptional() @IsInt() @Min(MIN_PRICE_CENTS) @Max(MAX_AMOUNT_CENTS) entryPriceCents?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000) entryCapacity?: number | null;
  // §CARDSHOW-BOLETOS §1: Early Bird (vacío = no hay). `onlineSalesEnabled` solo en el `PATCH` (el evento nace apagado).
  @IsOptional() @IsInt() @Min(MIN_PRICE_CENTS) @Max(MAX_AMOUNT_CENTS) earlyPriceCents?: number | null;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) earlyLastDay?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(ACCOUNT_LIMIT) maxPerOrder?: number;
  @IsOptional() @IsBoolean() doorCardEnabled?: boolean;
  @IsOptional() @IsBoolean() cashEnabled?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_AMOUNT_CENTS) tablePriceCents?: number | null;
  @IsOptional() @IsArray() @ArrayMaxSize(MAX_RULES) @ValidateNested({ each: true }) @Type(() => RuleDto) rules?: RuleDto[];
}

// Los obligatorios (name, shortName, venueName) los exige el servicio con `400 {field}`: heredar `@IsOptional` y volver a exigir en la
// subclase NO funciona en class-validator (`IsOptional` gana sobre la propiedad).
export class CreateEventDto extends EventFieldsDto {
  @IsOptional() @IsString() @MaxLength(60) @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/) slug?: string;
}

export class PatchEventDto extends EventFieldsDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsDateString() announceAt?: string | null;
  @IsOptional() @IsBoolean() passEligible?: boolean; // §CARDSHOW-BOLETOS §3: «Cuenta para el Pase anual»
  @IsOptional() @IsBoolean() onlineSalesEnabled?: boolean; // §CARDSHOW-BOLETOS §11: «Venta en línea»
}

export class DuplicateEventDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120) @Matches(NO_ANGLE) name?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(40) @Matches(NO_ANGLE) shortName?: string;
}

export class DayDto {
  @IsString() @Matches(DAY_RE) date!: string;
  @IsString() @Matches(HHMM_RE) opensAt!: string;
  @IsString() @Matches(HHMM_RE) closesAt!: string;
}
export class PutDaysDto {
  @IsArray() @ArrayMaxSize(MAX_DAYS) @ValidateNested({ each: true }) @Type(() => DayDto) days!: DayDto[];
}

abstract class TournamentFieldsDto {
  @IsOptional() @IsString() dayId?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(60) @Matches(NO_ANGLE) game?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120) @Matches(NO_ANGLE) name?: string;
  @IsOptional() @IsString() @MaxLength(80) @Matches(NO_ANGLE) format?: string | null;
  @IsOptional() @IsString() @Matches(HHMM_RE) startsAt?: string;
  @IsOptional() @IsInt() @Min(MIN_PRICE_CENTS) @Max(MAX_AMOUNT_CENTS) priceCents?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000) capacity?: number | null;
  @IsOptional() @IsBoolean() requiresPlayerId?: boolean;
  @IsOptional() @IsIn(MINORS) minorsPolicy?: string;
  @IsOptional() @IsString() @MaxLength(1000) @Matches(NO_ANGLE) prizesText?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_AMOUNT_CENTS) prizePlannedCostCents?: number | null;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(10_000) sortOrder?: number;
}
export class CreateTournamentDto extends TournamentFieldsDto {} // obligatorios: dayId, game, name, startsAt, priceCents (servicio)
export class PatchTournamentDto extends TournamentFieldsDto {}

export class PutTablesDto {
  @IsInt() @Min(0) @Max(MAX_TABLES) count!: number;
  @IsInt() @Min(0) @Max(MAX_AMOUNT_CENTS) priceCents!: number;
}
export class PatchTableDto {
  @IsOptional() @IsString() @IsNotEmpty() contactId?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_AMOUNT_CENTS) priceCents?: number;
  @IsOptional() @IsBoolean() paid?: boolean;
  @IsOptional() @IsString() @Matches(DAY_RE) paidOn?: string;
  @IsOptional() @IsIn(PAY_METHODS) paymentMethod?: string | null;
}

export class CreateSponsorshipDto {
  @IsString() @IsNotEmpty() contactId!: string;
  @IsOptional() @IsString() @MaxLength(120) @Matches(NO_ANGLE) label?: string | null;
  @IsInt() @Min(0) @Max(MAX_AMOUNT_CENTS) amountCents!: number;
  @IsOptional() @IsBoolean() paid?: boolean;
  @IsOptional() @IsString() @Matches(DAY_RE) paidOn?: string;
  @IsOptional() @IsIn(PAY_METHODS) paymentMethod?: string | null;
  @IsOptional() @IsBoolean() showOnPage?: boolean;
}
export class PatchSponsorshipDto {
  @IsOptional() @IsString() @IsNotEmpty() contactId?: string;
  @IsOptional() @IsString() @MaxLength(120) @Matches(NO_ANGLE) label?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_AMOUNT_CENTS) amountCents?: number;
  @IsOptional() @IsBoolean() paid?: boolean;
  @IsOptional() @IsString() @Matches(DAY_RE) paidOn?: string;
  @IsOptional() @IsIn(PAY_METHODS) paymentMethod?: string | null;
  @IsOptional() @IsBoolean() showOnPage?: boolean;
}

export class CreateExpenseDto {
  @IsIn(EXPENSE_CATEGORIES) category!: string;
  @IsString() @IsNotEmpty() @MaxLength(200) @Matches(NO_ANGLE) detail!: string;
  @IsInt() @Min(0) @Max(MAX_AMOUNT_CENTS) plannedCents!: number;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_AMOUNT_CENTS) paidCents?: number | null;
  @IsOptional() @IsString() @Matches(DAY_RE) paidOn?: string;
}
export class PatchExpenseDto {
  @IsOptional() @IsIn(EXPENSE_CATEGORIES) category?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) @Matches(NO_ANGLE) detail?: string;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_AMOUNT_CENTS) plannedCents?: number;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_AMOUNT_CENTS) paidCents?: number | null;
  @IsOptional() @IsString() @Matches(DAY_RE) paidOn?: string;
}

export class SettingsDto {
  // `whatsapp` es obligatorio en el cuerpo (puede ser `null`); formato `^52\d{10}$` o `null`.
  @IsOptional() @Matches(/^52\d{10}$/) whatsapp!: string | null;
}
