/**
 * Lo único de un error que va al registro: su clase y, si lo trae, el código (`code` de Prisma; `errorCode` al no poder conectar).
 * ⛔ Nunca `message` ni `meta`: pueden llevar valores de la consulta.
 */
export function errorTag(e: unknown): string {
  const { name, code, errorCode } = (e ?? {}) as { name?: string; code?: unknown; errorCode?: unknown };
  const c = code ?? errorCode;
  return typeof c === 'string' ? `${name} ${c}` : `${name}`;
}
