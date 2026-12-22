import { BusinessException } from '../../common/business.exception';

/** Cota compartida por `User.name`, `Address.recipientName` y `GuestAddressInput.recipientName` (contrato §1). */
export const PERSON_NAME_MAX = 120;

export type PersonNameField = 'name' | 'recipientName';

/**
 * v1.67 (contrato §1 `PATCH /users/me` y «Direcciones»; ARCHITECTURE §4.47.4/§4.47.5) — **normaliza y
 * valida un nombre de persona en UN solo sitio.** Reglas: `trim` server-side; tras el trim, **1..120**
 * caracteres.
 *
 * Quién corta qué (v1.67.1, techlead F2-6 — esto describe lo que pasa, no lo que se querría):
 *  - **Ausente o no-string** (`POST /users/me/addresses` sin `recipientName`, `{ name: 42 }`…): lo corta
 *    ANTES el `ValidationPipe` global (`@IsString()` del DTO) con `400 VALIDATION_ERROR` y `message[]`
 *    de class-validator — **sin `details.field`** (el pipe no lo emite; darle esa forma exige un
 *    `exceptionFactory` en `main.ts`, anotado en `docs/TECH_DEBT.md`). Esta función **no llega a verlo**.
 *  - **Lo que sí llega aquí**: `""`/solo espacios (el DTO recorta pero no exige longitud), `null` (un
 *    `@IsOptional()` lo deja pasar) y `>120`. Los tres ⇒ `400 VALIDATION_ERROR` **con `details.field`**
 *    (la forma que el contrato pide para que el front marque el campo).
 *
 * Vive en el servicio y no solo en el DTO porque `@IsOptional()` deja pasar `null` — y un
 * `PATCH { recipientName: null }` escribiría `NULL` en una dirección que ya tenía destinatario, justo
 * lo que el contrato prohíbe («no vaciable»)—, y porque es aquí donde se puede decir QUÉ campo falló.
 * El DTO recorta y exige string; la regla de negocio se decide aquí.
 */
export function assertPersonName(value: unknown, field: PersonNameField): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length === 0) {
    throw BusinessException.badRequest('VALIDATION_ERROR', `${field} is required (1..${PERSON_NAME_MAX} chars)`, {
      field,
    });
  }
  if (trimmed.length > PERSON_NAME_MAX) {
    throw BusinessException.badRequest(
      'VALIDATION_ERROR',
      `${field} must be at most ${PERSON_NAME_MAX} chars`,
      { field, max: PERSON_NAME_MAX },
    );
  }
  return trimmed;
}

// ───────────────────────── §NOMBRE-APELLIDO (docs/API_CONTRACT_NOMBRE_APELLIDO.md §2) ─────────────────────────
// ÚNICA fuente de la validación de nombre y apellidos. El front la refleja; el servidor manda.

export const FIRST_LAST_MIN = 2;
export const FIRST_LAST_MAX = 60;

export type FirstLastField = 'firstName' | 'lastName';
export type NameReason = 'too_short' | 'too_long' | 'bad_chars' | 'not_a_name' | 'looks_like_username' | 'repeated';

/** Lista de rechazo versionada (campo completo, sin acentos/mayúsculas). v1 = 2026-12-09. */
export const NAME_REJECT_LIST_VERSION = 1;
export const NAME_REJECT_LIST: ReadonlySet<string> = new Set([
  'test', 'prueba', 'asdf', 'qwerty', 'usuario', 'user', 'cliente', 'admin', 'nombre', 'apellido',
  'na', 'xx', 'xxx', 'ninguno', 'nada', 'sinapellido',
]);

const NAME_PATTERN = /^[\p{L}\p{M}]+([ '-][\p{L}\p{M}]+)*$/u;

const REASON_MESSAGE: Record<NameReason, string> = {
  too_short: 'Escribe tu nombre completo: cada casilla necesita al menos 2 letras',
  too_long: 'Esta casilla admite máximo 60 caracteres',
  bad_chars: 'Escribe tu nombre completo; no uses números, guiones bajos, arrobas ni símbolos',
  not_a_name: 'Escribe tu nombre real, no un texto de prueba',
  looks_like_username: 'Eso parece un usuario o correo; escribe tu nombre y apellidos reales',
  repeated: 'Escribe tu nombre real, no letras repetidas',
};

/**
 * §CONTACTO §2: BORRA (no rechaza) lo que no se ve (U+200B, U+3164, U+115F, U+180x, selectores de variación…), que
 * `\p{L}`/`\p{M}` dan por bueno. Lo usan el nombre (aquí) y la dirección de `session`.
 */
export function stripInvisibles(s: string): string {
  return s.replace(/\p{Default_Ignorable_Code_Point}/gu, '');
}

/** Borra invisibles, colapsa espacios, recorta y normaliza `’`→`'`. No-string ⇒ `''`. */
export function normalizeNamePart(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return stripInvisibles(raw).normalize('NFC').replace(/[‘’ʼ]/g, "'").replace(/\s+/g, ' ').trim();
}

/** minúsculas, sin acentos, solo letras a-z (quita dígitos y no-letras). */
export function nameLettersOnly(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z]/g, '');
}

/**
 * Partes locales de la cuenta contra las que se compara (regla 5): correo / username / correo de Google, normalizadas.
 * Solo cuenta la que, en el original, NO tiene separadores (`.`, `_`, `-`, `+`) y tiene >= 7 letras tras normalizar
 * («ana.lopez@» y «analopez@» no se comparan: son un nombre plausible).
 */
export function accountLocalParts(account?: { email?: string | null; username?: string | null }): string[] {
  const raw: string[] = [];
  const email = account?.email;
  if (typeof email === 'string' && email.includes('@')) raw.push(email.split('@')[0]);
  if (typeof account?.username === 'string') raw.push(account.username);
  return raw
    .filter((r) => !/[._+-]/.test(r))
    .map(nameLettersOnly)
    .filter((l) => l.length >= 7);
}

export interface NameCheckFail { field: FirstLastField; reason: NameReason }

function checkPart(value: string): NameReason | null {
  if (value.length < FIRST_LAST_MIN) return 'too_short';
  if (value.length > FIRST_LAST_MAX) return 'too_long';
  if (!NAME_PATTERN.test(value)) return 'bad_chars';
  // Regla 3: cuenta letras Unicode (`\p{L}`), no solo a-z («李明» es válido). La lista y la regla 5 usan a-z.
  const unicodeLetters = Array.from(value.replace(/[^\p{L}]/gu, '').toLowerCase());
  if (unicodeLetters.length < 2) return 'too_short';
  if (new Set(unicodeLetters).size === 1) return 'repeated';
  const letters = nameLettersOnly(value);
  if (NAME_REJECT_LIST.has(letters)) return 'not_a_name';
  return null;
}

export interface FirstLastOptions {
  /** Regla 5: correo/username de la cuenta. Ausente ⇒ solo reglas 1–4 (invitado, dirección). */
  account?: { email?: string | null; username?: string | null };
}

/** Versión sin excepción: devuelve el valor normalizado o la primera falla. */
export function checkFirstLastName(
  firstRaw: unknown,
  lastRaw: unknown,
  opts: FirstLastOptions = {},
): { ok: true; firstName: string; lastName: string; name: string } | ({ ok: false } & NameCheckFail) {
  const firstName = normalizeNamePart(firstRaw);
  const lastName = normalizeNamePart(lastRaw);
  const f = checkPart(firstName);
  if (f) return { ok: false, field: 'firstName', reason: f };
  const l = checkPart(lastName);
  if (l) return { ok: false, field: 'lastName', reason: l };
  const name = `${firstName} ${lastName}`;
  if (name.length > PERSON_NAME_MAX) return { ok: false, field: 'lastName', reason: 'too_long' };
  const locals = accountLocalParts(opts.account);
  if (locals.length > 0) {
    const fl = nameLettersOnly(firstName);
    const ll = nameLettersOnly(lastName);
    for (const local of locals) {
      if (fl === local) return { ok: false, field: 'firstName', reason: 'looks_like_username' };
      if (ll === local) return { ok: false, field: 'lastName', reason: 'looks_like_username' };
    }
  }
  return { ok: true, firstName, lastName, name };
}

/** §2: valida y devuelve `{firstName,lastName,name}` normalizados; inválido ⇒ 400 VALIDATION_ERROR `details:{field,reason}`. */
export function assertFirstLastName(
  firstRaw: unknown,
  lastRaw: unknown,
  opts: FirstLastOptions = {},
): { firstName: string; lastName: string; name: string } {
  const r = checkFirstLastName(firstRaw, lastRaw, opts);
  if (!r.ok) {
    throw BusinessException.badRequest('VALIDATION_ERROR', REASON_MESSAGE[r.reason], { field: r.field, reason: r.reason });
  }
  return { firstName: r.firstName, lastName: r.lastName, name: r.name };
}

export interface NameState {
  firstName?: string | null;
  lastName?: string | null;
  name?: string | null;
  nameSource?: string | null;
  email?: string | null;
  username?: string | null;
  /** Si viene y no es `customer`, nunca se exige (§5: la compuerta es solo del cliente). */
  role?: string | null;
}

/** «Incompleto» se calcula al leer (§1): faltan casillas o no pasan §2 contra la cuenta. */
export function isNameRequired(u: NameState): boolean {
  if (u.role && u.role !== 'customer') return false;
  if (!u.firstName || !u.lastName) return true;
  return !checkFirstLastName(u.firstName, u.lastName, { account: u }).ok;
}

/** Sugerencia (§3): solo si `nameRequired`; 1.ª palabra ⇒ nombre, resto ⇒ apellidos; `null` si derived o falla §2. */
export function nameSuggestionFor(u: NameState): { firstName: string; lastName: string } | null {
  if (!isNameRequired(u)) return null;
  if (u.nameSource === 'derived') return null;
  const words = normalizeNamePart(u.name ?? '').split(' ').filter(Boolean);
  if (words.length < 2) return null;
  const r = checkFirstLastName(words[0], words.slice(1).join(' '), { account: u });
  return r.ok ? { firstName: r.firstName, lastName: r.lastName } : null;
}

/** Campos que el contrato agrega a `/users/me`, login y vistas admin. */
export function nameFields(u: NameState) {
  const nameRequired = isNameRequired(u);
  return {
    firstName: u.firstName ?? null,
    lastName: u.lastName ?? null,
    nameRequired,
    nameSuggestion: nameRequired ? nameSuggestionFor(u) : null,
  };
}

/**
 * §6 (invitado y dirección): reglas 1–4 sobre cada parte (sin regla 5: no hay cuenta o el paquete puede ir a nombre de otra
 * persona). Devuelve `recipientName` unido; errores con `details.field` = `recipientFirstName` | `recipientLastName`.
 */
export function assertRecipientFirstLast(firstRaw: unknown, lastRaw: unknown): { recipientName: string } {
  const r = checkFirstLastName(firstRaw, lastRaw);
  if (!r.ok) {
    throw BusinessException.badRequest('VALIDATION_ERROR', REASON_MESSAGE[r.reason], {
      field: r.field === 'firstName' ? 'recipientFirstName' : 'recipientLastName',
      reason: r.reason,
    });
  }
  return { recipientName: r.name };
}

/**
 * NA-S3: un `name` suelto (LEGADO) en account-setup/set-password no puede dejar un nombre sin §2. Si la cuenta ya tiene el par
 * ⇒ 400 `use_first_last`; si no, se exige que 1.ª palabra + resto pasen §2 (una sola palabra ⇒ `use_first_last`).
 */
export function assertLegacyNameUsable(
  name: string,
  acct: { firstName?: string | null; lastName?: string | null; email?: string | null; username?: string | null },
): void {
  const fail = () =>
    BusinessException.badRequest('VALIDATION_ERROR', 'Use firstName and lastName', { field: 'name', reason: 'use_first_last' });
  if (acct.firstName || acct.lastName) throw fail();
  const words = normalizeNamePart(name).split(' ').filter(Boolean);
  if (words.length < 2) throw fail();
  const r = checkFirstLastName(words[0], words.slice(1).join(' '), { account: acct });
  if (!r.ok) {
    throw BusinessException.badRequest('VALIDATION_ERROR', REASON_MESSAGE[r.reason], { field: 'name', reason: r.reason });
  }
}

/** M-7: un solo campo del par ⇒ 400 `pair_required` (details.field = el que falta). */
export function assertPairTogether(firstRaw: unknown, lastRaw: unknown): void {
  if ((firstRaw === undefined) !== (lastRaw === undefined)) {
    throw BusinessException.badRequest('VALIDATION_ERROR', 'firstName and lastName must be sent together', {
      field: firstRaw === undefined ? 'firstName' : 'lastName',
      reason: 'pair_required',
    });
  }
}

/** M-8: `name` suelto ⇒ 400 `use_first_last`. */
export function rejectLooseName(): never {
  throw BusinessException.badRequest('VALIDATION_ERROR', 'Use firstName and lastName', { field: 'name', reason: 'use_first_last' });
}
