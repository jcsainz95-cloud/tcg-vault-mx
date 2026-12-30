/**
 * card-show-orders.dto.ts — §CARDSHOW-BOLETOS §2/§5: cuerpo ESTRICTO (`StrictBodyPipe`) de `POST /card-show/orders`.
 * Del comprador y de cada persona SOLO lo del contrato: nada de nacimiento, edad, dirección ni contacto de asistentes (una
 * propiedad extra, p. ej. `tournaments`, ⇒ 400). ⛔ Ningún precio del cuerpo se usa: `expectedTotalCents` solo se COMPARA.
 * Las reglas que dependen de `kind` (días, menores, quien paga) las aplica el servicio.
 */
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, Equals, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Matches,
  Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { MAX_EMAIL_LEN, MAX_PHONE_INPUT_LEN, MAX_PLAYER_NAME_LEN } from '../card-show.constants';
import { MAX_AMOUNT_CENTS } from './card-show-events.constants';
import { PASS_CANCEL_RULES } from './card-show-boletos.dto';

export const ORDER_KINDS = ['day', 'pass'] as const;
/** Letras (unicode), espacio, apóstrofo, guion y punto; al menos una letra. Sin dígitos, `<`, `@` ni enlaces (van a correos). */
const PERSON_NAME = /^(?=.*\p{L})[\p{L}\p{M} .'-]+$/u;
const squash = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ') : value);
/** Tope de filas por cuerpo (el `maxPerOrder` efectivo, ≤ 5, lo aplica el servicio). */
const MAX_ROWS = 10;

/** La persona, sin sus días: en la puerta el día lo pone el servidor. */
export class OrderAttendeeBaseDto {
  @Transform(squash) @IsString() @MinLength(1) @MaxLength(MAX_PLAYER_NAME_LEN) @Matches(PERSON_NAME) firstName!: string;
  @Transform(squash) @IsString() @MinLength(1) @MaxLength(MAX_PLAYER_NAME_LEN) @Matches(PERSON_NAME) lastName!: string;
  @IsBoolean() isMinor!: boolean;
  @IsOptional() @IsBoolean() guardianConsent?: boolean;
}

export class OrderAttendeeDto extends OrderAttendeeBaseDto {
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_ROWS) @ArrayUnique() @IsUUID(undefined, { each: true }) dayIds?: string[];
}

/** `{attendeeIndex}` (quien paga es uno de los asistentes) **o** `{firstName, lastName}` (otra persona). */
export class OrderPayerDto {
  @IsOptional() @IsInt() @Min(0) @Max(MAX_ROWS - 1) attendeeIndex?: number;
  @IsOptional() @Transform(squash) @IsString() @MinLength(1) @MaxLength(MAX_PLAYER_NAME_LEN) @Matches(PERSON_NAME) firstName?: string;
  @IsOptional() @Transform(squash) @IsString() @MinLength(1) @MaxLength(MAX_PLAYER_NAME_LEN) @Matches(PERSON_NAME) lastName?: string;
}

export class CreateCardShowOrderDto {
  @IsIn(ORDER_KINDS) kind!: (typeof ORDER_KINDS)[number];
  @IsUUID() eventId!: string;
  @IsUUID() clientKey!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_ROWS) @ValidateNested({ each: true }) @Type(() => OrderAttendeeDto) attendees!: OrderAttendeeDto[];
  @IsObject() @ValidateNested() @Type(() => OrderPayerDto) payer!: OrderPayerDto;
  @IsString() @MaxLength(MAX_PHONE_INPUT_LEN) phone!: string;
  @IsString() @IsEmail() @MaxLength(MAX_EMAIL_LEN) email!: string;
  @IsInt() @Min(0) @Max(MAX_AMOUNT_CENTS * MAX_ROWS) expectedTotalCents!: number;
  @IsOptional() @IsIn(PASS_CANCEL_RULES) expectedOnCancel?: (typeof PASS_CANCEL_RULES)[number];
  @Equals(true) consent!: boolean;
  @IsString() @MaxLength(1024) formToken!: string;
  @IsOptional() @IsString() @MaxLength(512) website?: string;
}
