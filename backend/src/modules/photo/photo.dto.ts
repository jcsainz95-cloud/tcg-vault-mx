import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, Min, ValidateIf } from 'class-validator';
import { CARD_LANGUAGE_VALUES, FINISH_VALUES, GRADING_COMPANY_VALUES } from '../../common/enum-values';
import { PHOTO_KINDS, PHOTO_MODES } from './photo.types';

/** Campos de texto del multipart de `POST /admin/photo/recognize` (la imagen va aparte). Vacío ⇒ ausente. */
const emptyToUndef = ({ value }: { value: unknown }) => (value === '' || value === null ? undefined : value);

export class RecognizeDto {
  @IsUUID('4') clientShotId!: string;
  @IsIn(PHOTO_MODES as readonly string[]) mode!: 'alta' | 'quote';
  @Transform(emptyToUndef) @IsOptional() @IsIn(PHOTO_KINDS as readonly string[]) kindHint?: 'single' | 'slab' | 'sealed';
  @Transform(emptyToUndef) @IsOptional() @Matches(/^\d{8,14}$/) barcode?: string;
  @Transform(emptyToUndef) @IsOptional() @Matches(/^\d{6,12}$/) certNumber?: string;
}

export class QuoteDto {
  /** FT-24: obligatorio solo si `kind='single'`; slab/sellado no lo llevan. */
  @ValidateIf((o: QuoteDto) => o.kind === 'single') @IsString() cardId?: string;
  @IsIn(FINISH_VALUES) finish!: 'normal' | 'reverse_holo' | 'holofoil' | 'first_edition_holofoil' | 'first_edition';
  @IsIn(CARD_LANGUAGE_VALUES as readonly string[]) language!: 'en' | 'es';
  @IsOptional() @IsInt() cardProductId?: number;
  @IsIn(['NM']) condition!: 'NM';
  @IsIn(PHOTO_KINDS as readonly string[]) kind!: 'single' | 'slab' | 'sealed';
  @IsOptional() @IsIn(GRADING_COMPANY_VALUES) gradingCompany?: 'PSA' | 'CGC';
  @IsOptional() @IsString() gradeValue?: string;
  @IsOptional() @IsString() sealedProductId?: string;
}

/** `PATCH /admin/photo/settings` (súper-admin): enteros y rangos (FT-15/28/29/31); los dos precios son decimales ≥ 0. */
export class PhotoSettingsDto {
  @IsOptional() @IsInt() @Min(1) @Max(100) photo_match_confidence?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) photo_retake_confidence?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100_000) photo_daily_cap_user?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000) photo_daily_cap_global?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) photo_cost_alert_cents?: number;
  @IsOptional() @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0) @Max(1000) photo_price_in_usd_per_mtok?: number;
  @IsOptional() @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0) @Max(1000) photo_price_out_usd_per_mtok?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10_000) photo_psa_daily_cap?: number;
  @IsOptional() @IsInt() @Min(1) @Max(1000) photo_max_copies_per_card?: number;
  @IsOptional() @IsInt() @Min(1) @Max(20) buylist_max_open_requests?: number;
}

