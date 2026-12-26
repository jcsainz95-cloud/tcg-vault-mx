import type { BuylistPatternDTO, BuylistStampDTO, CardLanguage, SellItemDTO } from '@/types/contract';

/**
 * §BUYLIST-ES F3/F4 (§4) · la «versión» de una línea = idioma × (normal | una liga | un patrón). Solo se COMPARA y se nombra;
 * ⛔ no hay dinero aquí. `stamp` y `pattern` ausentes/`null` = normal. §PATRON-COMPRA 9d: un patrón va en `pattern`, con
 * `stamp` en `null`, y la versión se compara por el `productId` de uno u otro.
 */
export interface LineVersion {
  language: CardLanguage;
  stamp: BuylistStampDTO | null;
  pattern: BuylistPatternDTO | null;
}

export function declaredVersion(l: Pick<SellItemDTO, 'language' | 'stamp' | 'pattern'>): LineVersion {
  return { language: l.language === 'es' ? 'es' : 'en', stamp: l.stamp ?? null, pattern: l.pattern ?? null };
}

/** Lo recibido; un campo ausente (servidor anterior) se lee como «igual a lo declarado», nunca como una diferencia inventada. */
export function receivedVersion(
  l: Pick<SellItemDTO, 'language' | 'stamp' | 'pattern' | 'receivedLanguage' | 'receivedStamp' | 'receivedPattern'>,
): LineVersion {
  const d = declaredVersion(l);
  const unknown = l.receivedStamp === undefined && l.receivedPattern === undefined;
  return {
    language: l.receivedLanguage ? (l.receivedLanguage === 'es' ? 'es' : 'en') : d.language,
    stamp: unknown ? d.stamp : (l.receivedStamp ?? null),
    pattern: unknown ? d.pattern : (l.receivedPattern ?? null),
  };
}

/** El producto de la versión (liga o patrón); `null` = normal. */
export function versionProductId(v: LineVersion): number | null {
  return v.stamp?.productId ?? v.pattern?.productId ?? null;
}

export function sameVersion(a: LineVersion, b: LineVersion): boolean {
  return a.language === b.language && versionProductId(a) === versionProductId(b);
}

/** `true` ⇔ la recepción ya fijó la versión Y difiere de la declarada. */
export function hasVersionMismatch(l: SellItemDTO): boolean {
  return l.receivedVersionSet === true && !sameVersion(declaredVersion(l), receivedVersion(l));
}

/**
 * Nombre legible de una versión con las claves `sellerFlujo.version.name.*`. La dimensión «Normal | liga | patrón» solo se
 * nombra si alguno de los dos lados que se comparan lleva sufijo (`withSuffix`): «Español» vs «Inglés», pero «Inglés · Poké
 * Ball» vs «Inglés · Normal». §PATRON-COMPRA 9a/9b: un patrón usa su rótulo (`usePatternLabel`), nunca «De liga».
 */
export function versionName(
  v: LineVersion,
  t: (key: 'en' | 'es' | 'normal' | 'league') => string,
  withSuffix: boolean,
  patternName: (p: BuylistPatternDTO) => string,
): string {
  const lang = t(v.language);
  if (!withSuffix) return lang;
  if (v.pattern) return `${lang} · ${patternName(v.pattern)}`;
  return `${lang} · ${v.stamp ? v.stamp.label || t('league') : t('normal')}`;
}

export interface VersionNaming {
  /** Palabras de idioma, «Normal» y «De liga» de la pantalla que pinta. */
  t: (key: 'en' | 'es' | 'normal' | 'league') => string;
  patternName: (p: BuylistPatternDTO) => string;
  /** `versionDetail.long.{type}`; `''` si el tipo no tiene texto. */
  stampLong: (type: string) => string;
}

/** §PATRON-COMPRA 9c · último recurso: la referencia del producto, igual en es y en. */
export const withRef = (name: string, productId: number): string => `${name} (ref. ${productId})`;

/**
 * §PATRON-COMPRA 9a-9c · los dos nombres de «declarado / llegó». Regla de DOS lados: productos distintos que en el correo
 * se llamarían igual (mismo idioma y ambos de liga, aunque sus rótulos difieran; o el mismo rótulo de patrón). La liga pasa
 * a «idioma · tipo largo · rótulo»; si aún empatan, cada lado suma su referencia. Sin empate, como siempre.
 */
export function versionNames(
  declared: LineVersion,
  received: LineVersion,
  n: VersionNaming,
  forceSuffix = false,
): { declared: string; received: string } {
  const dId = versionProductId(declared);
  const rId = versionProductId(received);
  const withSuffix = forceSuffix || dId != null || rId != null;
  let d = versionName(declared, n.t, withSuffix, n.patternName);
  let r = versionName(received, n.t, withSuffix, n.patternName);
  if (dId == null || rId == null || dId === rId) return { declared: d, received: r };
  const bothLeague = declared.stamp != null && received.stamp != null && declared.language === received.language;
  if (bothLeague) {
    const long = (v: LineVersion) => [n.t(v.language), n.stampLong(v.stamp!.type), v.stamp!.label].filter(Boolean).join(' · ');
    d = long(declared);
    r = long(received);
  }
  if (d !== r) return { declared: d, received: r };
  return { declared: withRef(d, dId), received: withRef(r, rId) };
}
