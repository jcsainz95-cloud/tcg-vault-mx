/**
 * card-show-door.dto.ts — §CARDSHOW-PUERTA §3: cuerpos ESTRICTOS de la venta en la puerta. El servidor pone evento, día,
 * canal y precio: del cuerpo solo se COMPARA `expectedTotalCents`. ⛔ El cobro en efectivo no acepta monto.
 */
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, Equals, IsArray, IsEmail, IsInt, IsObject, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { MAX_EMAIL_LEN, MAX_PHONE_INPUT_LEN } from '../card-show.constants';
import { MAX_AMOUNT_CENTS } from './card-show-events.constants';
import { OrderAttendeeBaseDto, OrderPayerDto } from './card-show-orders.dto';

/** §3: 1 a 10 personas por compra (tope técnico). */
export const DOOR_MAX_PEOPLE = 10;

export class CreateCardShowDoorOrderDto {
  @IsUUID() clientKey!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(DOOR_MAX_PEOPLE) @ValidateNested({ each: true }) @Type(() => OrderAttendeeBaseDto) attendees!: OrderAttendeeBaseDto[];
  @IsObject() @ValidateNested() @Type(() => OrderPayerDto) payer!: OrderPayerDto;
  @IsString() @MaxLength(MAX_PHONE_INPUT_LEN) phone!: string;
  @IsString() @IsEmail() @MaxLength(MAX_EMAIL_LEN) email!: string;
  @IsInt() @Min(0) @Max(MAX_AMOUNT_CENTS * DOOR_MAX_PEOPLE) expectedTotalCents!: number;
  @Equals(true) consent!: boolean;
}

const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Tope de `INTEGER` en la base: solo evita un desborde; el contado real lo teclea la persona. */
const MAX_COUNTED_CENTS = 2_000_000_000;

/** §3: el efectivo NO lleva monto: cobra lo congelado en la compra. */
export class DoorCashDto {
  @IsOptional() @Transform(trimmed) @IsString() @MaxLength(40) deviceLabel?: string;
}

/** §3.1: el corte de caja de un día. */
export class DoorCutDto {
  @IsUUID() dayId!: string;
  /** §11.3: el «Debía haber» que estaba en la pantalla al cerrar. */
  @IsInt() @Min(0) @Max(MAX_COUNTED_CENTS) seenExpectedCents!: number;
  @IsInt() @Min(0) @Max(MAX_COUNTED_CENTS) countedCents!: number;
  @Transform(trimmed) @IsString() @MinLength(1) @MaxLength(80) closedByName!: string;
  @IsOptional() @Transform(trimmed) @IsString() @MaxLength(500) note?: string;
  @IsUUID() clientKey!: string;
}
