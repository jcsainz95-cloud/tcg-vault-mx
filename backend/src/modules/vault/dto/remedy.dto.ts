/** §BOVEDA-REMEDIAR — cuerpo de `POST /admin/vaults/:userId/unassigned-lines/:orderItemId/remedy` (anexo BR). `whitelist` descarta llaves extra. */
import { IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';

export class RemedyDto {
  @IsString() @Length(8, 64) idempotencyKey!: string;
  /** Solo el súper-admin (el operador recibe 403). Entero en centavos, 0…mercado (el servidor aplica rango: <0 o >mercado ⇒ 422 COST_OUT_OF_RANGE). */
  @IsOptional() @IsInt() @Min(-2147483647) @Max(2147483647) costCents?: number;
  @IsOptional() @IsIn(['assigned', 'replaced', 'created']) confirmOutcome?: 'assigned' | 'replaced' | 'created';
}
