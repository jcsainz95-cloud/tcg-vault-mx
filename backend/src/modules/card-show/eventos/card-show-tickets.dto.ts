/** card-show-tickets.dto.ts — §CARDSHOW-BOLETOS §5: cuerpos ESTRICTOS de `tickets/check` y `tickets/resend`. */
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { MAX_EMAIL_LEN } from '../card-show.constants';

export class CheckTicketDto {
  /** El código del QR (22 caracteres). Cualquier otro texto ⇒ `404`, como un código alterado. */
  @IsString() @MinLength(1) @MaxLength(128) code!: string;
}

export class ResendTicketsDto {
  @IsString() @IsEmail() @MaxLength(MAX_EMAIL_LEN) email!: string;
  @IsString() @MaxLength(1024) formToken!: string;
}
