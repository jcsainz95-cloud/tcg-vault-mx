/** card-show-tickets.dto.ts — §CARDSHOW-BOLETOS §5: cuerpos ESTRICTOS de `tickets/check` y `tickets/resend`. */
import { IsString, MaxLength, MinLength } from 'class-validator';

export class CheckTicketDto {
  /** El código del QR (22 caracteres). Cualquier otro texto ⇒ `404`, como un código alterado. */
  @IsString() @MinLength(1) @MaxLength(128) code!: string;
}
