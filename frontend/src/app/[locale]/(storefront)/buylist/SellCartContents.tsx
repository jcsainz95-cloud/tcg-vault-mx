'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import type { BuylistQuoteResponse, CardLanguage, StampType } from '@/types/contract';
import type { SellRequirements } from '@/hooks/useSellRequirements';
import { formatMoneyCents } from '@/lib/format';
import { visibleMarketCents } from '@/lib/sell-market';
import { Button } from '@/components/ui/Button';
import { CardImage, SELL_CART_EAGER_LINES } from '@/components/ui/CardImage';
import { Link } from '@/i18n/navigation';
import { FinishMark } from '@/components/domain/FinishMark';
import { SellRequirementsPanel } from '@/components/domain/SellRequirementsPanel';
import { BuylistShippingNote } from '@/components/domain/BuylistShippingNote';
import { BuylistCardCapNote } from '@/components/domain/BuylistCardCapNote';
import { BuylistMinimumShortfall } from '@/components/domain/BuylistMinimumShortfall';
import {
  BuylistPendingLineLabel,
  BuylistPendingLinesNote,
} from '@/components/domain/BuylistPendingLinesNote';
import type { CartLine, SpanishBulkResult } from './useSellCart';
import { MAX_LINE_QUANTITY, lineLanguage, lineOffersSpanish, lineOffersStamp, linePattern, lineStamp } from './useSellCart';
import { PatternBadge } from '@/components/domain/PatternField';
import { StampSegment } from '@/components/domain/StampSegment';
import { LanguageSegment } from '@/components/domain/LanguageSegment';
import { LanguageChip, StampChip } from '@/components/domain/VersionChip';
import { minimumShortfallCents } from './useQuotePolicy';
import { CartTotalFigure } from './CartTotalFigure';
import { CartLineCredit } from './CartLineCredit';
import { CreditBanner } from '@/components/domain/store-credit/CreditQuoteLine';
import { CardCode } from '@/components/domain/CardCode';
import { displaySetCode } from '@/lib/setCode';

/**
 * Renglón de detalle: concepto a la izquierda, dato a la derecha.
 * `lang` va en el propio contenedor del dato (los nombres y rarezas de catálogo son EN).
 */
function QuoteRow({
  label,
  lang,
  children,
}: {
  label: string;
  lang?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border py-2.5 text-[12px] text-muted last:border-b-0">
      <span>{label}</span>
      <span lang={lang} className="text-right text-text">
        {children}
      </span>
    </div>
  );
}

export interface SellCartContentsProps {
  cart: CartLine[];
  /** Gating de cuenta (sesión / correo / CLABE / INE) — ver useSellRequirements. */
  sellReq: SellRequirements;
  expandedLines: Record<string, boolean>;
  totalEstimatedCents: number;
  pendingCardCount: number;
  /** Piezas totales (suma de cantidades), para el CTA «Enviar solicitud (N)». */
  cartCount: number;
  /**
   * Mínimo de compra del servidor (`GET /buylist/quote-policy`). `undefined` mientras carga y
   * también si la llamada FALLÓ: los dos casos degradan igual —sin faltante y con el CTA vivo—
   * porque la puerta real es el `422` del servidor (fail-open, contrato §6).
   */
  minimumRequestCents?: number;
  /**
   * §BUYLIST-ES: dial `spanishEnabled` de `quote-policy`. `false`/`undefined` ⇒ NO se pinta nada de idioma
   * (ni segmento, ni «Todas en español», ni chip de líneas nuevas): el carrito queda exactamente como hoy.
   */
  spanishEnabled?: boolean;
  /** Solo para el texto de ayuda; el monto ya viene calculado por el servidor. */
  spanishPenaltyPct?: number;
  onSetLanguage?: (lineId: string, language: CardLanguage) => void;
  /** §BUYLIST-ES F4: dial `leagueEnabled` de `quote-policy` y el cambio «Normal | De liga» de una línea (`null` = normal). */
  leagueEnabled?: boolean;
  onSetStamp?: (lineId: string, stampProductId: number | null) => void;
  onAllSpanish?: () => SpanishBulkResult;
  onSetQuantity: (lineId: string, quantity: number) => void;
  onRemoveLine: (lineId: string) => void;
  onToggleLineDetail: (lineId: string) => void;
  onClearCart: () => void;
  /** CTA «Enviar solicitud»: el dueño cierra el drawer y abre el modal de solicitud (§18.4b). */
  onSubmit: () => void;
  /**
   * ¿Le toca a ESTE bloque pintar la nota de servicio del envío? (§23.3g-bis, v2.3.8).
   *
   * ⚠️ **La decisión NO se toma aquí y es deliberado:** la regla es *«exactamente una nota
   * visible por pantalla»*, y eso solo se puede decidir donde se conoce **el layout completo** —
   * si el cajón está abierto, si el modal de crear está encima—.
   * Un componente que decidiera por su cuenta volvería a producir el caso de v2.3.7: dos párrafos
   * idénticos a 600px de distancia, que el vendedor no lee como énfasis sino como *«esta página
   * está rota»*. `BuylistView` es el único que ve la pantalla entera; aquí solo se obedece.
   */
  showShippingNote?: boolean;
  /**
   * §33.11 (P-55): el carrito restaurado se está RE-COTIZANDO. Mientras tanto el total se pinta
   * «—» (lo desconocido no se afirma, §32.4) y el CTA queda `disabled` + `aria-busy`: nunca se
   * envía una solicitud con estimados que la pantalla no haya vuelto a pedir (regla 7 de §33.0).
   */
  requoting?: boolean;
  /** La re-cotización falló entera (red): motivo mono rojo + «Reintentar»; el CTA sigue apagado. */
  requoteFailed?: boolean;
  onRetryRequote?: () => void;
  /** §CREDITO-TIENDA: `storeCredit` de `quote-policy`; `null`/ausente ⇒ la lista de siempre. */
  storeCredit?: { bonusPct: number } | null;
}

/**
 * Contenido del drawer del carrito de venta (TL-C3/FE-13: extracción MECÁNICA de BuylistView,
 * sin cambio de comportamiento). Es el bloque que vive ENTRE `<SellCartDrawer>` y
 * `</SellCartDrawer>`: requisitos → líneas → total → CTA → vaciar. No sabe de drawer ni de
 * modal: recibe el carrito y handlers, y delega el submit al dueño.
 */
export function SellCartContents({
  cart,
  sellReq,
  expandedLines,
  totalEstimatedCents,
  pendingCardCount,
  cartCount,
  minimumRequestCents,
  spanishEnabled = false,
  spanishPenaltyPct,
  onSetLanguage,
  leagueEnabled = false,
  onSetStamp,
  onAllSpanish,
  onSetQuantity,
  onRemoveLine,
  onToggleLineDetail,
  onClearCart,
  onSubmit,
  showShippingNote = true,
  requoting = false,
  requoteFailed = false,
  onRetryRequote,
  storeCredit = null,
}: SellCartContentsProps) {
  const t = useTranslations('buylist');
  const tSellPrice = useTranslations('buylist.sellPrice');
  const tSellCart = useTranslations('sellCart');
  /**
   * §33.11.2: «sin cotización fresca no hay cifra» y «no se envía con precios que la pantalla no
   * volvió a pedir» son EL MISMO predicado (techlead N6): líneas, total y CTA lo leen de aquí.
   */
  const noFreshPrice = requoting || requoteFailed;
  const tFinish = useTranslations('finish');
  const locale = useLocale() as AppLocale;

  // Faltante del mínimo (criterio 132a). `null` = no hay faltante que pintar: o el mínimo ya se
  // alcanzó (borde INCLUSIVO) o NO se conoce (la política no llegó) — y en ese segundo caso el
  // CTA sigue habilitado a propósito: fail-open, la puerta es el `422` del servidor.
  const shortfallCents =
    cart.length > 0 ? minimumShortfallCents(minimumRequestCents, totalEstimatedCents) : null;
  const belowMinimum = shortfallCents != null;

  // §BUYLIST-ES · «Todas en español»: visible solo con el dial encendido y si queda alguna carta por pasar.
  const [bulkMsg, setBulkMsg] = useState('');
  const canBulkSpanish =
    spanishEnabled &&
    !!onAllSpanish &&
    cart.some((l) => lineLanguage(l) === 'en' && lineOffersSpanish(l, spanishEnabled));

  // §23.10 · el CRUCE del mínimo se anuncia una vez con `aria-live="polite"`, y el anuncio ya no
  // menciona envío ni neto. Solo la TRANSICIÓN debajo→arriba habla: un carrito que nace por
  // encima del mínimo no dispara nada (sería ruido), y la nota de servicio jamás entra aquí.
  const [minimumAnnounce, setMinimumAnnounce] = useState('');
  const wasBelowRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (minimumRequestCents == null || cart.length === 0) {
      wasBelowRef.current = null;
      setMinimumAnnounce('');
      return;
    }
    const below = totalEstimatedCents < minimumRequestCents;
    if (wasBelowRef.current === true && !below) {
      setMinimumAnnounce(
        t('quote.minimum.reachedAnnounce', { amount: formatMoneyCents(minimumRequestCents, locale) }),
      );
    } else if (below) {
      setMinimumAnnounce('');
    }
    wasBelowRef.current = below;
  }, [minimumRequestCents, totalEstimatedCents, cart.length, locale, t]);

  return (
    <>
      {/* Requisitos de cuenta SIEMPRE visibles (aun con carrito vacío — §18.6: el
          drawer vacío es útil): el usuario sabe QUÉ le falta antes de llenar todo
          (sesión / correo / CLABE / INE). */}
      <SellRequirementsPanel req={sellReq} />

      {cart.length === 0 ? (
        <>
          <p className="mt-5 text-[13px] leading-[1.7] text-muted">{t('cartEmpty')}</p>
          {/* §23.9: el cotizador vacío TAMBIÉN explica el trato del envío. Que se lea antes de
              agregar nada es el punto: cambiar de opinión todavía no cuesta nada. */}
          {showShippingNote && <BuylistShippingNote surface="cart-money" className="mt-4" />}
        </>
      ) : (
        <>
          {/* §33.11.2 (v4.1.2): «sin cotización fresca no hay cifra» aplica POR LÍNEA, no solo al total.
              Mientras se recotiza (`requoting`) o si la recotización falló (`requoteFailed`), los dos
              huecos de precio de cada línea pintan «—» (`text-muted`, `tabular`, mismo tamaño: no se
              mueve la geometría). Una línea `precio_pendiente` conserva su versalita. Un solo anuncio
              a11y: el `aria-label` vive en el total; aquí solo `aria-busy` mientras dura la recotización. */}
          {canBulkSpanish && (
            <div className="mt-4" data-testid="sell-cart-bulk-spanish">
              <Button
                size="sm"
                variant="secondary"
                disabled={noFreshPrice}
                onClick={() => {
                  const r = onAllSpanish!();
                  setBulkMsg(
                    r.switched === 0
                      ? t('lang.allSpanishNone')
                      : [
                          t('lang.allSpanishDone', { switched: r.switched }),
                          r.skipped > 0 ? t('lang.allSpanishSkipped', { skipped: r.skipped }) : '',
                        ]
                          .filter(Boolean)
                          .join(' '),
                  );
                }}
              >
                {t('lang.allSpanish')}
              </Button>
              {spanishPenaltyPct != null && (
                <p className="mt-2 text-[12px] leading-[1.6] text-muted">
                  {t('lang.penaltyHint', { pct: spanishPenaltyPct })}
                </p>
              )}
            </div>
          )}
          {(canBulkSpanish || bulkMsg) && (
            <p role="status" className="mt-2 text-[12px] leading-[1.6] text-text" data-testid="sell-cart-bulk-status">
              {bulkMsg}
            </p>
          )}
          <ul className="mt-4" aria-busy={requoting || undefined} data-testid="sell-cart-lines">
            {cart.map((l, idx) => {
              const pending = l.quote.quote.status === 'precio_pendiente';
              const unitCents = l.quote.quote.quotedPriceCents ?? 0;
              const detailOpen = !!expandedLines[l.id];
              // §BMK.3: la MISMA regla que la teja. Sobre la cotización guardada decide si la fila
              // EXISTE; si no hay cotización fresca (§33.11.2), la fila se queda pero pinta «—»
              // (DESIGN_SYSTEM §BMK.5) — ⛔ nunca la cifra vieja.
              // §IDS.2: el español no exhibe «valor de mercado» (la oferta ya lleva el ajuste de idioma).
              const isSpanish = lineLanguage(l) === 'es';
              const marketCents = isSpanish ? null : visibleMarketCents(l.quote);
              return (
                <li key={l.id} className="border-b border-border py-3">
                  {/* FE-IMG: miniatura de la carta. El dato YA viajaba en la línea del carrito
                      (`useSellCart.CartLine.card.imageSmallUrl`, poblado desde el binder y el
                      picker de BuylistView): este era el único listado de piezas de la app que lo
                      tenía y no lo pintaba. Mismo patrón que el checkout de compra (CheckoutView):
                      columna fija a la izquierda y contenido en `min-w-0 flex-1` para que el nombre
                      siga truncando en el ancho del drawer (400px).
                      La columna se pinta SIEMPRE, también sin miniatura (`QuoterCardRef.
                      imageSmallUrl` es OPCIONAL: el binder de Master Set puede no traerla). Antes se
                      omitía entera, y la razón que lo justificaba —«un `CardImage` sin `src` deja el
                      esqueleto pulsando para siempre»— dejó de ser cierta en `6396edb`: el
                      esqueleto ya solo pulsa mientras hay una imagen EN VUELO, y sin `src` queda el
                      pozo de papel quieto, que ES el placeholder del sistema. Omitirla dejaba dos
                      geometrías de fila distintas en el mismo drawer (y distintas del checkout)
                      según un dato que el usuario no controla. */}
                  <div className="flex gap-3">
                    <div className="w-12 shrink-0">
                      <CardImage src={l.card.imageSmallUrl} alt={l.card.name} className="p-1" eager={idx < SELL_CART_EAGER_LINES} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <p lang="en" className="min-w-0 truncate text-sm text-text">
                          {l.card.name}
                        </p>
                        <span className="tabular shrink-0 text-sm font-medium text-text">
                          {/* Honesto: una línea pendiente NO muestra MX$0.00 — cero es un precio y
                              aquí no hay precio (§23.3h). La versalita ocupa el sitio de la cifra. */}
                          {pending ? (
                            <BuylistPendingLineLabel />
                          ) : noFreshPrice ? (
                            <span className="tabular text-muted" data-testid="sell-cart-line-subtotal-dash">
                              —
                            </span>
                          ) : (
                            formatMoneyCents(unitCents * l.quantity, locale)
                          )}
                        </span>
                      </div>
                      {l.quote.atCap && <BuylistCardCapNote maxAcceptable={0} className="mt-1" />}
                      <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5 font-mono text-[10px] text-muted">
                        {/* v1.80 (P-71, §37.3c): «TWM 130» primero, solo si hay código (sin código la
                            línea queda como antes: el número no se pintaba aquí). */}
                        {displaySetCode(l.card.setPtcgoCode) && (
                          <>
                            <CardCode code={l.card.setPtcgoCode} number={l.card.number} />
                            <span aria-hidden>·</span>
                          </>
                        )}
                        {/* P-14 (§18.5): FinishMark compartido (banda 3px + etiqueta mono)
                            en vez del texto plano del acabado — mismo lenguaje que la teja. */}
                        <FinishMark finish={l.finish} className="translate-y-[1px]" />
                        {isSpanish && <LanguageChip language="es" size="tile" />}
                        {lineStamp(l) && <StampChip type={lineStamp(l)!.type as StampType} size="tile" neutral />}
                        {linePattern(l) && <PatternBadge pattern={linePattern(l)!} />}
                        <span aria-hidden>·</span>
                        <span>
                          ×<span className="tabular">{l.quantity}</span>
                        </span>
                      </p>
                      {/* §BMK.5 (DESIGN_SYSTEM): «Valor de mercado c/u» y «Te pagamos c/u» A LA VISTA,
                          debajo de los metadatos (sustituyen a «Estimado c/u» y a la fila «Valor de
                          referencia» de «Detalle»: un dato, un nombre, un sitio). Cifras a la derecha,
                          en la columna del subtotal. ⛔ Nada compara ni combina las dos (§BMK.5). */}
                      <dl data-testid="sell-cart-line-prices">
                        {marketCents != null && (
                          <div className="mt-1.5 flex items-baseline justify-between gap-3">
                            <dt className="font-mono text-[10px] uppercase tracking-label text-muted">
                              {tSellPrice('marketEach')}
                            </dt>
                            <dd className="tabular whitespace-nowrap font-mono text-[12px] text-muted">
                              {noFreshPrice ? (
                                <span data-testid="sell-cart-line-market-dash">—</span>
                              ) : (
                                formatMoneyCents(marketCents, locale)
                              )}
                            </dd>
                          </div>
                        )}
                        <div
                          className={
                            marketCents != null
                              ? 'flex items-baseline justify-between gap-3'
                              : 'mt-1.5 flex items-baseline justify-between gap-3'
                          }
                        >
                          <dt className="font-mono text-[10px] uppercase tracking-label text-muted">
                            {tSellPrice('wePayEach')}
                          </dt>
                          <dd className="tabular whitespace-nowrap font-mono text-[12px] text-text">
                            {pending ? (
                              <BuylistPendingLineLabel className="text-[10px]" />
                            ) : noFreshPrice ? (
                              <span className="text-muted" data-testid="sell-cart-line-unit-dash">
                                —
                              </span>
                            ) : (
                              formatMoneyCents(unitCents, locale)
                            )}
                          </dd>
                        </div>
                      </dl>
                      {storeCredit && !pending && !noFreshPrice && <CartLineCredit cart={cart} line={l} />}
                      {/* §BUYLIST-ES: segmento Inglés | Español con el monto de cada opción (sin red). */}
                      {onSetLanguage && lineOffersSpanish(l, spanishEnabled) && (
                        <LanguageSegment
                          name={l.card.name}
                          language={lineLanguage(l)}
                          offers={l.quote.offers}
                          disabled={noFreshPrice}
                          onChange={(lang) => onSetLanguage(l.id, lang)}
                        />
                      )}
                      {/* §BUYLIST-ES F4: segmento «Normal | De liga» (fichas por liga); se combina con el de idioma, sin red. */}
                      {onSetStamp && lineOffersStamp(l, leagueEnabled) && (
                        <StampSegment
                          name={l.card.name}
                          language={lineLanguage(l)}
                          stampOptions={leagueEnabled ? l.quote.stampOptions ?? [] : []}
                          patternOptions={l.quote.patternOptions ?? []}
                          versions={l.quote.versions ?? []}
                          selectedProductId={lineStamp(l)?.productId ?? linePattern(l)?.productId ?? null}
                          disabled={noFreshPrice}
                          onChange={(productId) => onSetStamp(l.id, productId)}
                        />
                      )}
                      <div className="mt-2 flex items-center gap-4">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            aria-label={t('decreaseQty')}
                            disabled={l.quantity <= 1}
                            onClick={() => onSetQuantity(l.id, l.quantity - 1)}
                            className="font-mono text-sm text-muted hover:text-text disabled:opacity-40"
                          >
                            −
                          </button>
                          {/* Cantidad con input numérico: vender 20 iguales sin 20 clics. */}
                          <input
                            type="number"
                            min={1}
                            max={MAX_LINE_QUANTITY}
                            inputMode="numeric"
                            aria-label={t('quantityFor', { name: l.card.name })}
                            value={l.quantity}
                            // IMP-A: onSetQuantity clampa a [1, MAX_LINE_QUANTITY]; un valor
                            // gigante ya no llega a `Array.from({ length })` ni revienta la página.
                            onChange={(e) => onSetQuantity(l.id, Number.parseInt(e.target.value, 10))}
                            className="w-14 border-b border-border-strong bg-transparent py-0.5 text-center font-mono text-xs text-text outline-none focus-visible:shadow-focus"
                          />
                          <button
                            type="button"
                            aria-label={t('increaseQty')}
                            onClick={() => onSetQuantity(l.id, l.quantity + 1)}
                            className="font-mono text-sm text-muted hover:text-text"
                          >
                            +
                          </button>
                        </div>
                        {/* Detalle expandible: rareza, acabado y la nota de precio pendiente (§BMK.5:
                            el mercado ya no vive aquí, va a la vista). */}
                        <button
                          type="button"
                          aria-expanded={detailOpen}
                          onClick={() => onToggleLineDetail(l.id)}
                          className="font-mono text-[10px] uppercase tracking-[0.06em] text-muted hover:text-accent"
                        >
                          {detailOpen ? t('lineDetailHide') : t('lineDetailShow')}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveLine(l.id)}
                          className="ml-auto font-mono text-[10px] uppercase tracking-[0.06em] text-muted hover:text-accent"
                        >
                          {t('removeLine')}
                        </button>
                      </div>
                    </div>
                  </div>
                  {detailOpen && (
                    <div className="mt-3 border-l border-border-strong pl-4">
                      {l.quote.rarity && (
                        <QuoteRow label={t('rarityLabel')} lang="en">
                          {l.quote.rarity}
                        </QuoteRow>
                      )}
                      <QuoteRow label={tFinish('label')}>{tFinish(l.quote.finish)}</QuoteRow>
                      {/* §BMK.4: la fila «Valor de referencia» SE RETIRÓ (pintaba el mercado mirando
                          solo `referencePrice.status`, también en líneas en precio pendiente —
                          desviación (f)1 de ARCHITECTURE §4.BMK). El mercado vive a la vista, arriba. */}
                      {/* v2.0 (P-48): la fila «Regla aplicada» SE RETIRA — no hay reglas por
                          rareza/acabado, hay una curva. El monto lo deriva el backend (SEC-A1) y
                          esta superficie es del cliente: un rótulo interno de `priceBasis` aquí
                          explicaría menos que el propio importe. */}
                      {pending && (
                        <p className="rule-note mt-3 text-[12px] leading-[1.7] text-muted">
                          {t('pricePendingNotice')}
                        </p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {/* Bloque de dinero del cotizador (§23.3c, D43): UN SOLO MONTO, rotulado por lo que es
              —«Valor de tus cartas»—, el faltante del mínimo si lo hay, y la nota de servicio del
              envío. ⛔ NO hay línea de envío, NO hay resta, NO hay neto estimado y el bloque NO
              reserva altura para ellos: esas líneas no existen en ningún estado, así que un hueco
              con forma de monto solo prometería una cifra que jamás va a llegar. */}
          <div className="py-5" data-testid="sell-cart-money">
            {/* Artboard 2b: etiqueta mono en versalitas y cifra héroe (26px) del total. */}
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-mono text-[11px] font-medium uppercase tracking-eyebrow text-text">
                {t('quote.money.cardsValue')}
              </span>
              {/* Si TODO el carrito está pendiente, el total NO es MX$0.00: es la versalita
                  (§23.3h) — «un total de cero que significa todavía no lo he calculado no es un
                  cero». El porqué se explica debajo, en `BuylistPendingLinesNote`. */}
              {/* §37.1b (P-61): las tres ramas —«—» recotizando/fallida · versalita si TODO está
                  pendiente · importe— viven en `CartTotalFigure`, la MISMA función que pinta la
                  barra de escritorio. §33.11.2: «—», no la cifra vieja, con el mismo predicado
                  que apaga el CTA. */}
              <CartTotalFigure
                noFreshPrice={noFreshPrice}
                totalEstimatedCents={totalEstimatedCents}
                pendingCardCount={pendingCardCount}
                size="hero"
                testIdScope="sell-cart"
              />
            </div>

            {/* Faltante (criterio 132a): cuánto falta, con el número del servidor. Al cruzar el
                mínimo lo ÚNICO que cambia es que este bloque desaparece. */}
            {belowMinimum && minimumRequestCents != null && (
              <BuylistMinimumShortfall
                id="sell-cart-minimum"
                shortfallCents={shortfallCents}
                minimumCents={minimumRequestCents}
                // §23.3f-bis: con líneas sin precio, «Agrega otra carta» es una cinta de correr.
                hasPendingLines={pendingCardCount > 0}
                className="mt-3"
              />
            )}

            {/* §23.3h: la explicación del total va DENTRO del bloque de dinero y UNA sola vez,
                con el conteo interpolado. Antes vivía fuera, en mono muted de 11px, diciendo algo
                distinto («cuando las recibimos») — bajo el ciclo de oferta esas cartas se cotizan
                a mano AL OFERTAR, no al recibirlas. */}
            <BuylistPendingLinesNote count={pendingCardCount} className="mt-3" />
            {/* §CREDITO-TIENDA: el servidor no manda el total en crédito de la lista (§6); se dice el porcentaje. */}
            <CreditBanner storeCredit={storeCredit} kind="total" className="mt-3" />

            {/* La nota de servicio: aire, no regla ni caja (§23.3c). Misma frase por encima y por
                debajo del mínimo — al no llevar cifras no depende de ningún estado. */}
            {showShippingNote && <BuylistShippingNote surface="cart-money" className="mt-3" />}

            {/* El cruce del mínimo se anuncia una sola vez; la nota NUNCA entra en la live region. */}
            <p aria-live="polite" className="sr-only">
              {minimumAnnounce}
            </p>
          </div>
          {/* El total es un ESTIMADO — y v2.3.2 corrigió POR QUÉ (§23.14.4a). El texto viejo
              decía que «el monto final lo confirma la plataforma cuando recibimos y verificamos
              tus cartas»: eso implica REPRECIADO, y bajo D2/D9 el precio ofertado es vinculante
              desde que sale el correo y verificar solo tiene dos desenlaces (llega en NM y se
              paga lo ofertado, o no llega en NM y se rechaza). Ahora dice lo que sí es cierto:
              los precios se mueven y puede que no compremos todas las líneas.
              ⚠ No cierra con «antes de que aceptes» a propósito: `shippingNote`, en este mismo
              bloque, ya termina así, y dos frases con la misma cola se leen como plantilla.
              Nota al margen con regla roja (artboard 2b), no un renglón mono suelto. */}
          <p className="rule-note text-[13px] leading-[1.6] text-muted">{t('estimateNote')}</p>

          {sellReq.ready && !sellReq.isAuthenticated ? (
            /* Sin sesión: el envío se sustituye por el CTA de entrar/crear cuenta
               (el guard devolvería 401/403; mejor decirlo aquí). */
            <div className="mt-5 flex flex-col gap-3">
              {/* §33.11: el carrito persiste; `?next=/buylist` devuelve al cotizador tras entrar. */}
              <Link
                href="/login?next=/buylist"
                className="inline-flex min-h-[44px] w-full items-center justify-center bg-primary px-6 text-[11px] font-medium uppercase tracking-label text-primary-fg"
              >
                {t('loginCta')}
              </Link>
              <Link
                href="/register?next=/buylist"
                className="inline-flex min-h-[44px] w-full items-center justify-center border border-border-strong px-6 text-[11px] font-medium uppercase tracking-label text-text hover:border-text"
              >
                {t('registerCta')}
              </Link>
            </div>
          ) : (
            <>
              {/* Artboard 2b: «Enviar solicitud» es un bloque de TINTA (negro, 54px);
                  el rojo queda reservado para el compromiso de pago del checkout. */}
              <Button
                variant="primary"
                className="mt-5 min-h-[54px] w-full tracking-eyebrow"
                // El gate del mínimo SOLO existe cuando el mínimo se conoce (`belowMinimum` es
                // false si la política no llegó): apagar el botón por un error de red sería
                // fail-closed y bloquearía a un vendedor legítimo.
                disabled={
                  cart.length === 0 || !sellReq.canSubmit || belowMinimum || noFreshPrice
                }
                // §33.11: recotizando ⇒ ocupado (no un «no puedes»: un «espera»).
                aria-busy={requoting || undefined}
                // §15.9/§23.10: ningún control apagado y mudo — el motivo y su remedio siempre
                // están enlazados (el faltante dice cuánto falta y qué hacer).
                aria-describedby={
                  [
                    sellReq.emailBlocked ? 'sell-blocked-reason' : null,
                    belowMinimum ? 'sell-cart-minimum' : null,
                    requoteFailed ? 'sell-cart-requote-failed' : null,
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                onClick={onSubmit}
              >
                {t('sendRequestCta', { count: cartCount })}
              </Button>
              {requoteFailed && (
                /* §33.11.5: fallo de red al recotizar — la lista se conserva, el envío no. */
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <p
                    id="sell-cart-requote-failed"
                    role="alert"
                    className="font-mono text-[11px] leading-[1.6] text-accent"
                  >
                    {tSellCart('requoteFailed')}
                  </p>
                  <Button size="sm" variant="secondary" onClick={onRetryRequote}>
                    {tSellCart('retry')}
                  </Button>
                </div>
              )}
              {sellReq.emailBlocked && (
                /* Explica POR QUÉ el botón está deshabilitado (el reenvío vive en el panel). */
                <p
                  id="sell-blocked-reason"
                  className="mt-3 font-mono text-[11px] leading-[1.6] text-accent"
                >
                  {t('submitBlockedEmail')}
                </p>
              )}
            </>
          )}
          {/* «Vaciar la lista»: acción terciaria como texto mono centrado (artboard 2b). */}
          <button
            type="button"
            onClick={onClearCart}
            className="mt-4 block min-h-[44px] w-full text-center font-mono text-[10px] uppercase tracking-[0.1em] text-muted hover:text-accent"
          >
            {t('clearCart')}
          </button>

          {/* Pie del carrito: cuándo y cómo se paga (mono en versalitas, artboard 2b). */}
          <p className="mt-6 border-t border-border pt-4 font-mono text-[10px] uppercase leading-[1.7] tracking-[0.12em] text-muted">
            {t('cartFooterNote')}
          </p>
        </>
      )}
    </>
  );
}
