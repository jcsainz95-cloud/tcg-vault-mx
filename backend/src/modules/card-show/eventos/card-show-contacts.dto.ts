/**
 * card-show-contacts.dto.ts — §CARDSHOW-EVENTOS §3.2. Cuerpos estrictos del directorio de contactos.
 */
import { IsBoolean, IsEmail, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const NO_ANGLE = /^[^<>\u0000]*$/; // sin `<`/`>` ni NUL (Postgres rechaza NUL ⇒ 500)
const NO_NUL = /^[^\u0000]*$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export class CreateContactDto {
  @IsOptional() @IsString() @MaxLength(80) @Matches(NO_ANGLE) firstName?: string | null; // obligatorio en la alta (servicio)
  @IsOptional() @IsString() @MaxLength(80) @Matches(NO_ANGLE) lastName?: string | null;
  @IsOptional() @IsString() @MaxLength(80) @Matches(NO_ANGLE) brand?: string | null;
  @IsOptional() @IsString() @IsEmail() @MaxLength(254) email?: string | null;
  @IsOptional() @IsString() @MaxLength(30) phone?: string | null;
  @IsOptional() @IsBoolean() isMerchant?: boolean;
  @IsOptional() @IsBoolean() isSponsor?: boolean;
}
export class PatchContactDto extends CreateContactDto {}

export class CreateNoteDto {
  @IsString() @MaxLength(5000) @Matches(NO_NUL) text!: string; // el servicio recorta y exige 1..1000
  @IsString() @MaxLength(64) eventId!: string;
  @IsOptional() @IsString() @Matches(DAY_RE) followUpOn?: string | null;
}

/** §CS-CONTACTOS-ORDEN A1: orden de la lista y del CSV de contactos; `recent` (default) = `firstRegisteredAt` desc, `name` = A-Z. */
export const CONTACT_SORT_VALUES = ['recent', 'name'] as const;
export type ContactSort = (typeof CONTACT_SORT_VALUES)[number];
