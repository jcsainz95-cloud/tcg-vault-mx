import { Transform } from 'class-transformer';
import { IsInt, IsString, IsUUID, Length, Max, Min, NotEquals } from 'class-validator';
import { MAX_CENTS } from '../../common/money';

/** `POST /admin/users/:id/store-credit/adjust` (§6). */
export class AdjustStoreCreditDto {
  @IsInt() @NotEquals(0) @Min(-MAX_CENTS) @Max(MAX_CENTS)
  amountCents!: number;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(3, 500)
  reason!: string;

  @IsUUID()
  clientRequestId!: string;
}
