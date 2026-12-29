/** card-show-gate.dto.ts — §CARDSHOW-PUERTA §2.1: cuerpos ESTRICTOS de `mostrador/scan` y `mostrador/checkin`. */
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export class ScanDto {
  /** Lo que va tras `#` en la URL del QR. Texto que no sea un código emitido ⇒ `200 {result:'unknown'}`. */
  @IsString() @MinLength(1) @MaxLength(64) code!: string;
}

export class CheckinDto {
  @IsIn(['day', 'pass']) kind!: 'day' | 'pass';
  @IsString() @MinLength(1) @MaxLength(64) id!: string;
}
