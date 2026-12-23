/**
 * §NOMBRE-APELLIDO · espejo de `backend/src/modules/users/person-name.ts` (`docs/API_CONTRACT_NOMBRE_APELLIDO.md` §2).
 * El servidor manda: esto solo adelanta el mensaje amable antes de enviar. Cualquier `reason` que devuelva el servidor se
 * traduce con `copy.ts`. Sin red, sin estado: funciones puras.
 */
export type NameReason =
  | 'empty'
  | 'too_short'
  | 'too_long'
  | 'too_long_total'
  | 'bad_chars'
  | 'not_a_name'
  | 'looks_like_username'
  | 'repeated'
  | 'pair_required'
  | 'use_first_last';

export type NameField = 'firstName' | 'lastName';

export const NAME_PART_MIN = 2;
export const NAME_PART_MAX = 60;
/** Tope del nombre completo («nombre apellidos», con el espacio): igual que `PERSON_NAME_MAX` del servidor. */
export const NAME_TOTAL_MAX = 120;

/** Lista de rechazo (campo completo, sin acentos ni mayúsculas) — misma del servidor, versionada allí. */
export const NAME_REJECT_LIST: readonly string[] = [
  'test', 'prueba', 'asdf', 'qwerty', 'usuario', 'user', 'cliente', 'admin', 'nombre', 'apellido', 'na', 'xx', 'xxx',
  'ninguno', 'nada', 'sinapellido',
];

const PATTERN = /^[\p{L}\p{M}]+(?:[ '-][\p{L}\p{M}]+)*$/u;

/** §CONTACTO §2: caracteres invisibles (U+200B, U+3164, U+115F, selectores de variación…): se BORRAN, no se rechazan. */
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;

/** sin invisibles + trim + espacios colapsados + `’`→`'`. Es lo que se guarda y lo que se envía. */
export function normalizeNamePart(raw: string): string {
  return raw.replace(INVISIBLE, '').normalize('NFC').replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ').trim();
}

/** minúsculas, sin acentos, solo letras a–z (para comparar). */
function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z]/g, '');
}

/** Reglas 1–4 de §2 sobre una sola parte. `null` = pasa. */
export function validateNamePart(raw: string): NameReason | null {
  const v = normalizeNamePart(raw);
  if (v === '') return 'empty';
  if (v.length > NAME_PART_MAX) return 'too_long';
  if (v.length < NAME_PART_MIN) return 'too_short';
  if (!PATTERN.test(v)) return 'bad_chars';
  const letters = Array.from(v.replace(/[^\p{L}]/gu, '').toLowerCase());
  if (letters.length < 2) return 'too_short';
  if (new Set(letters).size === 1) return 'repeated';
  const folded = fold(v);
  if (NAME_REJECT_LIST.includes(folded)) return 'not_a_name';
  return null;
}

export interface NameAccountContext {
  /** Correo de la cuenta (o del que se está tecleando). */
  email?: string | null;
  /** Usuario del equipo. */
  username?: string | null;
}

function localParts(ctx: NameAccountContext | undefined): string[] {
  const out: string[] = [];
  const email = ctx?.email?.trim();
  if (email) out.push(email.split('@')[0] ?? '');
  const username = ctx?.username?.trim();
  if (username) out.push(username);
  // Regla 5: solo partes locales sin separadores (. _ - +) y con ≥ 7 letras.
  return out.filter((p) => !/[._+-]/.test(p)).map(fold).filter((p) => p.length >= 7);
}

export interface NamePairErrors {
  firstName?: NameReason;
  lastName?: NameReason;
}

export interface NamePairResult {
  ok: boolean;
  errors: NamePairErrors;
  /** Valores normalizados (lo que se enviaría); `null` si no pasa. */
  value: { firstName: string; lastName: string } | null;
}

/** Regla 5 incluida cuando hay `ctx`. Un campo individual que iguala la parte local (≥ 7 letras, sin separadores) falla; nunca la suma nombre+apellido. */
export function validateFirstLast(
  input: { firstName: string; lastName: string },
  ctx?: NameAccountContext,
): NamePairResult {
  const firstName = normalizeNamePart(input.firstName);
  const lastName = normalizeNamePart(input.lastName);
  const errors: NamePairErrors = {};
  const e1 = validateNamePart(firstName);
  const e2 = validateNamePart(lastName);
  if (e1) errors.firstName = e1;
  if (e2) errors.lastName = e2;
  if (!e1 && !e2 && `${firstName} ${lastName}`.length > NAME_TOTAL_MAX) errors.lastName = 'too_long_total';
  if (!e1 && !e2 && !errors.lastName) {
    const f = fold(firstName);
    const l = fold(lastName);
    for (const local of localParts(ctx)) {
      if (f === local) errors.firstName = 'looks_like_username';
      if (l === local) errors.lastName = 'looks_like_username';
    }
  }
  const ok = !errors.firstName && !errors.lastName;
  return { ok, errors, value: ok ? { firstName, lastName } : null };
}

/** Presentación: «maría josé» → «María José» (solo para mostrar; lo guardado no cambia). */
export function displayNamePart(v: string): string {
  return v.replace(/(^|[ '-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toLocaleUpperCase());
}

/** Lo que se muestra de un usuario: «nombre apellidos» si existen, si no el `name` heredado. */
export function fullNameOf(u: { name: string; firstName?: string | null; lastName?: string | null }): string {
  return u.firstName && u.lastName ? `${u.firstName} ${u.lastName}` : u.name;
}
