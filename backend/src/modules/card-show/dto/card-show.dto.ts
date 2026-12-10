/**
 * card-show.dto.ts — v1.93⟨cardshow⟩ (API_CONTRACT §CARDSHOW.3/.5/.11/.12). Cuerpos ESTRICTOS: se
 * validan con `StrictBodyPipe` (`whitelist + forbidNonWhitelisted`), así que un campo desconocido ⇒
 * `400 VALIDATION_ERROR {field}`. Validación de FORMA ⇒ 400/413 (⛔ no silenciosa, §CARDSHOW.11.v).
 *
 * El honeypot (`website`) es un campo OCULTO: con valor ⇒ respuesta neutra 0/0 (⛔ no 400) — por eso
 * es un string OPCIONAL permitido aquí y el servicio decide el descarte silencioso.
 */
import { Transform } from 'class-transformer';
import { Equals, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength } from 'class-validator';
import {
  CARD_SHOW_GAME_VALUES,
  CARD_SHOW_LEAD_SOURCE_VALUES,
  CARD_SHOW_LEAD_TYPE_VALUES,
} from '../../../common/enum-values';
import { MAX_EMAIL_LEN, MAX_NAME_LEN, MAX_PHONE_INPUT_LEN, MAX_PLAYER_NAME_LEN, MAX_RAFFLE_TERMS_LEN, MAX_SELLS_WHAT_LEN } from '../card-show.constants';

/** Sin `<`/`>` (corta `<script>` en utm/referrer, §CARDSHOW.11). */
const NO_ANGLE = /^[^<>]*$/;
/** Lista blanca de `playerName`: letras (unicode), espacio, apóstrofo, guion, punto. ⛔ dígitos/@/</http. */
const PLAYER_NAME_WHITELIST = /^[\p{L}\p{M} .'-]+$/u;
/**
 * ⭐M-84 `NAME_WHITELIST` (§CARDSHOW.1b): `name` es «nombre **o marca**», más laxa que `playerName` **a
 * propósito** — una marca lleva dígitos y `&` (`Tienda 3D & Cartas`). Letras unicode + dígitos + espacio +
 * `. , ' & / -`. Conserva la propiedad que importa: ⛔ sin `<`, `>`, `@` ni `http` (corta inyección de
 * script/enlace en los correos internos). `http` se descarta aparte (no es un carácter).
 */
const NAME_WHITELIST = /^[\p{L}\p{M}\d .,'&/-]+$/u;
/** ⛔ `name`/`sellsWhat` nunca contienen la subcadena `http` (corta enlaces en correos internos). */
const NO_HTTP = /^(?!.*http).*$/i;
/** Player ID: SOLO dígitos, 1..12 (13 dígitos ⇒ 400). */
const PLAYER_ID = /^\d{1,12}$/;

const LEAD_TYPES = CARD_SHOW_LEAD_TYPE_VALUES as unknown as string[];
// `notify_next` es el origen de POST /card-show/notify (§CARDSHOW-EVENTOS E2): ⛔ no es aceptable en POST /card-show/leads.
const LEAD_SOURCES = (CARD_SHOW_LEAD_SOURCE_VALUES as unknown as string[]).filter((v) => v !== 'notify_next');
const GAMES = CARD_SHOW_GAME_VALUES as unknown as string[];

/**
 * ⭐M-84 — DTO ÚNICO con validación condicional por `type` en el SERVICIO (§CARDSHOW.1b). Aquí solo va la
 * forma INDEPENDIENTE del tipo (talla, lista blanca, dominio de enum); las reglas «este campo es
 * obligatorio/prohibido para este tipo» ⇒ `400 {field}` las aplica `CardShowService.validateLeadFields`.
 * ⛔ `mesaInteres` RETIRADO del DTO (§CARDSHOW.1a-bis): con `StrictBodyPipe` un `mesaInteres` en el cuerpo ⇒
 * `400` (campo desconocido).
 */
export class CreateLeadDto {
  @IsIn(LEAD_TYPES) type!: string; // merchant | sponsor | visitor (ADMIN/MERCHANT mayúscula ⇒ 400)
  @IsString() @MinLength(1) @MaxLength(MAX_NAME_LEN) @Matches(NAME_WHITELIST) @Matches(NO_HTTP) name!: string; // nombre o marca (todos los tipos)
  @IsOptional() @IsString() @MaxLength(MAX_PHONE_INPUT_LEN) phone?: string; // normaliza/valida MX en el servicio
  @IsString() @IsEmail() @MaxLength(MAX_EMAIL_LEN) email!: string;
  @IsOptional() @IsIn(GAMES) gameInterest?: string; // fuera de dominio ⇒ 400; prohibido merchant/sponsor (servicio)
  @IsOptional() @IsBoolean() raffleOptIn?: boolean; // default false; prohibido merchant/sponsor (servicio)
  @IsOptional() @IsString() @MaxLength(MAX_RAFFLE_TERMS_LEN) raffleTermsVersion?: string; // ⇔ raffleOptIn=true (servicio)
  @IsOptional() @IsString() @MaxLength(MAX_SELLS_WHAT_LEN) @Matches(NO_ANGLE) sellsWhat?: string; // opcional merchant/sponsor
  @IsIn(LEAD_SOURCES) source!: string;
  @Equals(true) consent!: boolean; // false/ausente ⇒ 400 y 0 filas
  @IsString() @MaxLength(1024) formToken!: string;

  // Honeypot (⛔ no 400 con valor: el servicio descarta en silencio).
  @IsOptional() @IsString() @MaxLength(512) website?: string;

  @IsOptional() @IsString() @MaxLength(256) @Matches(NO_ANGLE) utmSource?: string;
  @IsOptional() @IsString() @MaxLength(256) @Matches(NO_ANGLE) utmMedium?: string;
  @IsOptional() @IsString() @MaxLength(256) @Matches(NO_ANGLE) utmCampaign?: string;
  @IsOptional() @IsString() @MaxLength(256) @Matches(NO_ANGLE) utmContent?: string;
  @IsOptional() @IsString() @MaxLength(256) @Matches(NO_ANGLE) referrerHost?: string;
}

/**
 * ⭐M-84 — `game` obligatorio; `playerId` pasa a OPCIONAL en el DTO (su obligatoriedad depende del juego:
 * pokemon⇒obligatorio, resto⇒prohibido). Esa regla condicional la aplica `CardShowService.validatePlayerFields`
 * ⇒ `400 {field:'playerId'}` (§CARDSHOW.12).
 */
export class CreatePlayerDto {
  @IsIn(GAMES) game!: string; // CARD_SHOW_GAME_VALUES (⭐M-90 incl. magic); POKEMON/MAGIC mayúscula ⇒ 400
  @IsIn(['sat', 'sun', 'both']) day!: 'sat' | 'sun' | 'both'; // «los dos» = DOS filas, 1 envío
  @IsString() @MaxLength(MAX_PLAYER_NAME_LEN) @Matches(PLAYER_NAME_WHITELIST) playerName!: string;
  @IsOptional() @IsString() @Matches(PLAYER_ID) playerId?: string;
  @IsString() @IsEmail() @MaxLength(MAX_EMAIL_LEN) email!: string;
  @IsBoolean() isMinor!: boolean;
  @IsOptional() @IsBoolean() guardianConsent?: boolean; // obligatorio ⇔ isMinor (lo exige el servicio)
  // Nombre del tutor: se captura para el aviso legal pero el modelo (contrato) ⛔ no lo persiste.
  @IsOptional() @IsString() @MaxLength(MAX_PLAYER_NAME_LEN) @Matches(PLAYER_NAME_WHITELIST) guardianName?: string;
  @Equals(true) consent!: boolean;
  @IsString() @MaxLength(1024) formToken!: string;

  @IsOptional() @IsString() @MaxLength(512) website?: string;
  @IsOptional() @IsString() @MaxLength(256) @Matches(NO_ANGLE) utmSource?: string;
  @IsOptional() @IsString() @MaxLength(256) @Matches(NO_ANGLE) utmMedium?: string;
  @IsOptional() @IsString() @MaxLength(256) @Matches(NO_ANGLE) utmCampaign?: string;
  @IsOptional() @IsString() @MaxLength(256) @Matches(NO_ANGLE) utmContent?: string;
}

/**
 * §CARDSHOW-MOSTRADOR — alta en el mostrador: `CreatePlayerDto` SIN `formToken`/`website`/`guardianName`/utm (el StrictBodyPipe
 * los rechaza con 400), `day` solo `sat|sun` (⛔ `both`), `email` OBLIGATORIO. Las reglas condicionales (playerId por juego,
 * tutor del menor) las aplica `CardShowMostradorService` con las mismas funciones que la preinscripción pública.
 */
export class MostradorPlayerDto {
  @IsIn(GAMES) game!: string;
  @IsIn(['sat', 'sun']) day!: 'sat' | 'sun';
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) // M-2: recorta; solo espacios ⇒ '' ⇒ 400
  @IsString() @MaxLength(MAX_PLAYER_NAME_LEN) @Matches(PLAYER_NAME_WHITELIST) @Matches(/[\p{L}\p{M}]/u) playerName!: string;
  @IsOptional() @IsString() @Matches(PLAYER_ID) playerId?: string;
  @IsString() @IsEmail() @MaxLength(MAX_EMAIL_LEN) email!: string;
  @IsBoolean() isMinor!: boolean;
  @IsOptional() @IsBoolean() guardianConsent?: boolean;
  @Equals(true) consent!: boolean;
}

/**
 * §CARDSHOW-MOSTRADOR — alta de VISITANTE (lead `visitor`) en el mostrador o por autorregistro QR. Sin día, sin Player ID, sin
 * formToken/utm/teléfono. `gameInterest` opcional. Menor ⇒ `guardianConsent` (lo exige el servicio).
 */
export class MostradorVisitorDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MinLength(1) @MaxLength(MAX_NAME_LEN) @Matches(NAME_WHITELIST) @Matches(NO_HTTP) @Matches(/[\p{L}\p{M}]/u) name!: string;
  @IsString() @IsEmail() @MaxLength(MAX_EMAIL_LEN) email!: string;
  @IsOptional() @IsIn(GAMES) gameInterest?: string;
  @IsBoolean() isMinor!: boolean;
  @IsOptional() @IsBoolean() guardianConsent?: boolean;
  @Equals(true) consent!: boolean;
}

/** Autorregistro público: igual + honeypot `website` (con valor ⇒ respuesta fingida, 0 filas). */
export class PublicVisitorDto extends MostradorVisitorDto {
  @IsOptional() @IsString() @MaxLength(512) website?: string;
}

/** Cuerpo del cambio de estado (confirmar/cancelar/baja): SOLO el token de un solo uso (§CARDSHOW.6). */
export class LinkActionDto {
  @IsString() @MaxLength(2048) token!: string;
}

/** Contador de clics vía `sendBeacon` (§CARDSHOW.13). ⛔ sin cookie/IP/user-agent. */
export class ClickDto {
  @IsString() @MaxLength(128) @Matches(NO_ANGLE) destino!: string;
  @IsOptional() @IsInt() @Min(1) mesa?: number;
  @IsOptional() @IsString() @MaxLength(256) @Matches(NO_ANGLE) utmSource?: string;
  @IsOptional() @IsString() @MaxLength(256) @Matches(NO_ANGLE) utmContent?: string;
}

/** §CARDSHOW-EVENTOS E2 — `POST /card-show/notify`. `consent` debe ser `true`; `website` es el honeypot. El `formToken` es el de `purpose=leads`. */
export class NotifyDto {
  @IsString() @IsEmail() @MaxLength(MAX_EMAIL_LEN) email!: string;
  @Equals(true) consent!: boolean;
  @IsString() @MaxLength(1024) formToken!: string;
  @IsOptional() @IsString() @MaxLength(512) website?: string;

  // §CS-RECUPERA CSR-3/4: tipo (default `attendee`) y campos de vendedor/patrocinador. La obligatoriedad por tipo la aplica
  // `parseTypedNotify` (400 {field} si falta uno de su tipo o llega uno de otro tipo).
  @IsOptional() @IsIn(['attendee', 'vendor', 'sponsor']) kind?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(MAX_NAME_LEN) @Matches(PLAYER_NAME_WHITELIST) firstName?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(MAX_NAME_LEN) @Matches(PLAYER_NAME_WHITELIST) lastName?: string;
  @IsOptional() @IsString() @MaxLength(MAX_PHONE_INPUT_LEN) phone?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(MAX_NAME_LEN) @Matches(NAME_WHITELIST) @Matches(NO_HTTP) brand?: string;
  @IsOptional() @IsIn(['pokemon', 'riftbound', 'lorcana', 'shardbugs', 'magic', 'other']) vendorGame?: string;
  // CSR-22: «Tengo 18 años o más». Obligatorio `true` para vendor/sponsor (lo aplica `parseTypedNotify`); en attendee se ignora. Nunca se guarda.
  @IsOptional() @IsBoolean() adult?: boolean;
}
