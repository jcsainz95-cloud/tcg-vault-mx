/**
 * card-show-door.dto.ts — §CARDSHOW-PUERTA §3: cuerpos ESTRICTOS de la venta en la puerta. El servidor pone evento, día,
 * canal y precio: del cuerpo solo se COMPARA `expectedTotalCents`. ⛔ El cobro en efectivo no acepta monto.
 */
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, Equals, IsArray, IsEmail, IsInt, IsObject, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';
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
