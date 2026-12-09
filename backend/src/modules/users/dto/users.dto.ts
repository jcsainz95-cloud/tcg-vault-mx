import { Transform } from 'class-transformer';
import {
  KYC_INE_KEY_MAX_LENGTH,
  KYC_INE_KEY_PATTERN,
} from '../../uploads/uploads.service';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ADDRESS_LIMITS, PHONE_PATTERN, POSTAL_CODE_PATTERN } from '../address-rules';

/** Recorta espacios ANTES de validar (el contrato manda `trim` server-side para nombres). */
const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export class UpdateMeDto {
  /**
   * v1.67 (contrato §1 `PATCH /users/me`, D-CTA-2): antes `@IsString()` a secas y aceptaba `""`.
   * Ahora: trim + string; la cota **1..120** y el `details.field='name'` los impone
   * `assertPersonName` en el servicio (ver `person-name.ts`). Al escribir `name` el servicio pone
   * `nameSource='user'` SIEMPRE (una key `nameSource` en el body la descarta el `whitelist`).
   */
  @IsOptional() @trim() @IsString() name?: string;
  /** §NOMBRE-APELLIDO: par obligatorio junto (si viene uno solo ⇒ 400 `pair_required`); validación en el servicio (§2). */
  @IsOptional() firstName?: unknown;
  @IsOptional() lastName?: unknown;
  // §CELULAR: sin @IsString: vacío/null/no-string/inválido ⇒ 422 PHONE_INVALID desde el servicio (`assertValidPhone`).
  @IsOptional() phone?: unknown;
  @IsOptional() @IsIn(['es', 'en']) locale?: 'es' | 'en';
}

export class AddressDto {
  /**
   * v1.67 (M-52, contrato §1 «Direcciones»): quien recibe en ESTA dirección. **OBLIGATORIO** al
   * crear; trim + 1..120 (`assertPersonName`). Misma forma que `GuestAddressInput.recipientName`.
   * El servidor NUNCA lo deriva de `User.name` (ARCHITECTURE §4.47.4).
   */
  // §NOMBRE-APELLIDO §6: casillas separadas; las valida el servicio (reglas 1–4) y guarda `recipientName` unido.
  @IsOptional() recipientFirstName?: unknown;
  @IsOptional() recipientLastName?: unknown;
  // ⭐ v1.81 (M-64, §M4-SHIP.19.5, criterio 235): la libreta al nivel del invitado — MISMAS cotas que
  // `GuestAddressInput` (`address-rules.ts`, un juego). ⭐ v1.80.12.5 (§M4-SHIP.19.25.1): colonia, `city` y `state`
  // OBLIGATORIOS como texto (1..120); la colonia puede ser de la lista o escrita a mano. El servicio
  // (`resolveAddressGeo`) nunca rechaza por geografía: con el CP en el catálogo `city`/`state` se sobrescriben con
  // los del catálogo; con el CP fuera, se guarda lo escrito.
  @trim() @IsString() @MinLength(1) @MaxLength(ADDRESS_LIMITS.line1) line1!: string;
  @IsOptional() @trim() @IsString() @MaxLength(ADDRESS_LIMITS.line2) line2?: string;
  @trim() @IsString() @MinLength(1) @MaxLength(ADDRESS_LIMITS.neighborhood) neighborhood!: string;
  @trim() @IsString() @MinLength(1) @MaxLength(ADDRESS_LIMITS.city) city!: string;
  @trim() @IsString() @MinLength(1) @MaxLength(ADDRESS_LIMITS.state) state!: string;
  @trim() @IsString() @Matches(POSTAL_CODE_PATTERN, { message: 'postalCode must be 5 digits' }) postalCode!: string;
  @IsString() country!: string;
  @trim() @IsString() @Matches(PHONE_PATTERN, { message: 'phone must be 10 digits' }) phone!: string;
  @IsOptional() @trim() @IsString() @MaxLength(ADDRESS_LIMITS.references) references?: string;
  @IsOptional() @IsBoolean() isDefault?: boolean;
}

export class UpdateAddressDto {
  /**
   * v1.67: opcional, **no vaciable**. `@IsOptional()` deja pasar `null` a propósito: el servicio lo
   * rechaza con `400 VALIDATION_ERROR details.field='recipientName'` (igual que `""`), en vez de
   * escribir `NULL` sobre una dirección que ya tenía destinatario. Es el remedio de
   * `422 RECIPIENT_NAME_REQUIRED`.
   */
  @IsOptional() @trim() @IsString() recipientName?: string;
  @IsOptional() recipientFirstName?: unknown;
  @IsOptional() recipientLastName?: unknown;
  // ⭐ v1.81: mismas cotas que `AddressDto` cuando el campo viene. ⭐ v1.80.12.5: `postalCode` exige `neighborhood`,
  // `city` y `state` ⇒ si falta alguno, `400 {field:<el primero>, reason:'required_with_postal_code'}` (servicio).
  @IsOptional() @trim() @IsString() @MinLength(1) @MaxLength(ADDRESS_LIMITS.line1) line1?: string;
  @IsOptional() @trim() @IsString() @MaxLength(ADDRESS_LIMITS.line2) line2?: string;
  @IsOptional() @trim() @IsString() @MinLength(1) @MaxLength(ADDRESS_LIMITS.neighborhood) neighborhood?: string;
  @IsOptional() @trim() @IsString() @MinLength(1) @MaxLength(ADDRESS_LIMITS.city) city?: string;
  @IsOptional() @trim() @IsString() @MinLength(1) @MaxLength(ADDRESS_LIMITS.state) state?: string;
  @IsOptional() @trim() @IsString() @Matches(POSTAL_CODE_PATTERN, { message: 'postalCode must be 5 digits' }) postalCode?: string;
  @IsOptional() @IsString() country?: string;
  @IsOptional() @trim() @IsString() @Matches(PHONE_PATTERN, { message: 'phone must be 10 digits' }) phone?: string;
  /** `null` o `""` ⇒ borra las referencias. */
  @IsOptional() @trim() @IsString() @MaxLength(ADDRESS_LIMITS.references) references?: string | null;
  @IsOptional() @IsBoolean() isDefault?: boolean;
}

/** Recorta y pasa a MAYÚSCULAS antes de validar (RFC, régimen y uso CFDI son códigos del SAT, no texto libre). */
const trimUpper = () => Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value));

/**
 * v1.67.1 (N2, techlead 2026-09-11): antes seis `@IsString()` pelados. Cotas y formato razonables,
 * SIN cambiar la forma del error (sigue el `400 VALIDATION_ERROR` del `ValidationPipe`):
 *  - `rfc`: 12 (moral) o 13 (física) caracteres, `[A-ZÑ&]{3,4}` + 6 dígitos de fecha + 3 de homoclave;
 *    se normaliza a mayúsculas (el front puede mandarlo en minúsculas). Se cifra en reposo (§3.4).
 *  - `razonSocial`: 1..254 (trim).
 *  - `regimenFiscal`: código SAT de 3 dígitos (`601`, `612`, `626`…).
 *  - `usoCfdi`: código SAT `G01`/`G03`/`P01`/`S01`/`CP01`/`CN01`/`D01`… (`[A-Z]{1,2}\d{2}`).
 *  - `postalCode`: 5 dígitos.
 *  - `email`: formato de correo, ≤ 254.
 */
export class BillingProfileDto {
  @trimUpper() @IsString() @Matches(/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/, { message: 'rfc must be a valid RFC (12-13 chars)' })
  rfc!: string;
  @trim() @IsString() @Length(1, 254) razonSocial!: string;
  @trimUpper() @IsString() @Matches(/^\d{3}$/, { message: 'regimenFiscal must be a 3-digit SAT code' })
  regimenFiscal!: string;
  @trimUpper() @IsString() @Matches(/^[A-Z]{1,2}\d{2}$/, { message: 'usoCfdi must be a SAT code like G03' })
  usoCfdi!: string;
  @trim() @IsString() @Matches(/^\d{5}$/, { message: 'postalCode must be 5 digits' }) postalCode!: string;
  @trim() @IsEmail() @MaxLength(254) email!: string;
}

/**
 * ⭐⭐ **v1.70 (`C15` / `SEC-PII-1`) — LAS KEYS DEJAN DE SER TEXTO LIBRE.**
 *
 * Aquí decía `@IsOptional() @IsString()` **y nada más**. `seguridad` lo midió con el `ValidationPipe`
 * real: `'a'`, `'../otro/objeto'` y una key de **5.000 caracteres** daban **0 errores**, y con eso se
 * satisfacían **las dos compuertas de cumplimiento** (intake y emisión de oferta).
 *
 * ⚠️ **El `@Matches` es el PRIMER filtro, NO el control.** El control vive en
 * `UploadsService.assertOwnedIneKeys` (servicio): que la key **salga de un presign de ESTE usuario**
 * y que **el objeto exista** (`HeadObject`). Un patrón solo prueba que la cadena *parece* nuestra.
 * Por eso el 422 de negocio es `INE_UPLOAD_KEY_INVALID` y no el 400 del pipe.
 */
export class UpdateKycDto {
  @IsOptional() @IsString() @Length(18, 18) clabe?: string;
  @IsOptional() @IsString() @MaxLength(KYC_INE_KEY_MAX_LENGTH) @Matches(KYC_INE_KEY_PATTERN)
  ineFrontUploadKey?: string;
  @IsOptional() @IsString() @MaxLength(KYC_INE_KEY_MAX_LENGTH) @Matches(KYC_INE_KEY_PATTERN)
  ineBackUploadKey?: string;
}
