/**
 * §PATRON-COMPRA regla 9 (API_CONTRACT_PATRON_COMPRA) — cómo se NOMBRA, en los correos de la compra, lo declarado y lo recibido.
 * Dos versiones distintas nunca llevan el mismo nombre: el «sí» del vendedor es el candado del dinero. Sin I/O y sin dinero.
 */
import type { CardLanguage } from '@prisma/client';
import type { StampRef } from '../../common/card-version';
import { MAIL_VERSION_TEXT, mailPatternLabelOf } from '../orders/mail/order-notice.templates';

export interface BuyVersionSide {
  language: CardLanguage;
  /** `CardProduct.tcgplayerProductId`; `null` = normal. Es lo que dice si los dos lados son el MISMO producto. */
  productId: number | null;
  /** Liga o patrón según el catálogo (`findStampedProducts`); `null` = normal (o producto separado sin sufijo). */
  ref: Pick<StampRef, 'type' | 'label' | 'pattern'> | null;
}

export function buyVersionNamesOf(declared: BuyVersionSide, received: BuyVersionSide, locale: string | null | undefined): { declared: string; received: string } {
  const loc: 'es' | 'en' = (locale ?? 'es').toLowerCase().startsWith('en') ? 'en' : 'es';
  const langOf = (l: CardLanguage) => (l === 'es' ? (loc === 'en' ? 'Spanish' : 'Español') : loc === 'en' ? 'English' : 'Inglés');
  // 9a/9b: patrón ⇒ su rótulo (nunca «De liga»); liga ⇒ «De liga»; normal ⇒ solo el idioma.
  const short = (s: BuyVersionSide) => {
    if (s.ref?.pattern) return `${langOf(s.language)} · ${mailPatternLabelOf(s.ref.pattern.code, s.ref.pattern.label, loc)}`;
    return s.ref ? `${langOf(s.language)} · ${loc === 'en' ? 'League' : 'De liga'}` : langOf(s.language);
  };
  let d = short(declared);
  let r = short(received);
  if (declared.productId === received.productId || d !== r) return { declared: d, received: r };
  // 9c, empate: la liga suma tipo y rótulo del catálogo…
  const long = (s: BuyVersionSide, name: string) =>
    s.ref && !s.ref.pattern ? [langOf(s.language), MAIL_VERSION_TEXT[loc].stampLong[s.ref.type], s.ref.label].filter(Boolean).join(' · ') : name;
  d = long(declared, d);
  r = long(received, r);
  if (d !== r) return { declared: d, received: r };
  // …y si aún empatan, cada lado con producto suma su referencia.
  const withRef = (s: BuyVersionSide, name: string) => (s.productId != null ? `${name} (ref. ${s.productId})` : name);
  return { declared: withRef(declared, d), received: withRef(received, r) };
}
