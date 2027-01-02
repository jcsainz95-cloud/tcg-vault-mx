'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { createCheckoutSession, getCheckoutQuote, getPublicShippingRule } from '@/lib/api';
import { PUBLIC_SHIPPING_RULE_KEY } from '../_shared/ShippingFeeHint';
import { StoreCreditSection, StoreCreditSummary } from './StoreCreditSection';
import { PaymentMethodChoice } from './PaymentMethodChoice';
import { GuestSpeiScreen } from './GuestSpeiScreen';
import { ApiClientError } from '@/lib/api-client';
import { config } from '@/lib/config';
import { useCart, type CartV3 } from '@/lib/cart';
import type { AppLocale } from '@/i18n/routing';
import type { CheckoutSessionResponse, StoreCreditSplitDTO, PaymentMethodKind } from '@/types/contract';
import { formatMoneyCents } from '@/lib/format';
import { Link } from '@/i18n/navigation';
import { AmountBreakdown } from '@/components/ui/AmountBreakdown';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import { StripePaymentModal } from '@/components/domain/StripePaymentModal';
import { trackAddAccessory, trackAddPaymentInfo, trackBeginCheckout, trackPurchase } from '@/lib/measurement/ecommerce';
import { EmailNotVerifiedNotice } from '@/components/domain/EmailNotVerifiedNotice';
import { useSession } from '@/lib/session';
import { GuestCheckoutView } from './GuestCheckoutView';
import { UnavailableItemsNotice } from './UnavailableItemsNotice';
import { PricePendingNotice } from './PricePendingNotice';
import { usePricePendingFocus } from './use-price-pending-focus';
import { pricePendingIds, rememberQuotedNames } from './price-pending';
import { clearUnavailableNotice, pruneCandidates, pushUnavailableNotice } from './unavailable-notice';
import { clearAccessoryNotices } from './accessory-notice';
import { AccessoryCartNotices } from './AccessoryCartNotices';
import { isAccessoryPayError, useAccessoryCorrections } from './use-accessory-corrections';
import { CartLock } from './CartLock';
import { Banner } from '@/components/ui/Banner';
import { AccessoryCartLines } from './AccessoryCartLines';
import { CheckoutRetryNotice, PaymentInProgressNotice, type CheckoutRetryOutcome } from './CheckoutRetryNotice';
import { PrivacySiteNote } from '@/components/legal/PrivacyNoticeLink';
import { CheckoutLines } from './CheckoutLines';
import { CheckoutPayBar } from './CheckoutPayBar';
import { AccessorySuggestions, useSuggestionVisit } from './AccessorySuggestions';
import { useIsDesktop } from './use-is-desktop';
import { VaultAddressSection, isVaultAddressError, revealAndFocus, useVaultAddress } from './VaultAddressSection';
import { CodeRow } from '@/components/domain/CodeRow';
import { DISCOUNT_QUOTE_GC_MS, useDiscountCode } from '@/components/domain/useDiscountCode';
import { TrustStrip } from '../_shared/TrustStrip';

/**
 * 6e — Los renglones del carrito a la izquierda y el desglose a la derecha, en el
 * orden del contrato: subtotal, IVA, costo de procesamiento, total. Los tres avisos
 * legales van como notas al margen con regla —bermellón el que compromete (ventas
 * finales), fina los informativos— en vez de tres cajas de color apiladas.
 *
 * WS-F · F1 — El pago pasa de un stub a Stripe REAL: `pay()` crea la sesión de checkout
 * (`POST /checkout/session`) y abre el `StripePaymentModal` con el `clientSecret`. El pago se
 * asienta por webhook (`payment_intent.succeeded`), así que tras confirmar mostramos
 * "procesando" y limpiamos el carrito. Un `403 EMAIL_NOT_VERIFIED` muestra el banner de
 * verificación (reusa el patrón existente).
 *
 * v1.21-guest-checkout — esta vista es ahora el CONMUTADOR de las dos naturalezas del
 * checkout, en la MISMA ruta `/checkout` (criterio 46):
 *  - CON sesión: exactamente el flujo de abajo, sin un solo cambio de comportamiento
 *    (`/checkout/quote` → `/checkout/session` → Stripe, destino bóveda).
 *  - SIN sesión: `GuestCheckoutView` (formulario directo + línea T4 + upsell
 *    de bóveda + `/checkout/guest/*`). Un invitado NUNCA toca un endpoint `customer` ni ve
 *    `EmailNotVerifiedNotice` (contrato §4-G.0-3 / §4-G.8, DESIGN_SYSTEM §15.3.2).
 * Al crear cuenta/iniciar sesión desde el flujo de invitado, `useSession` reacciona y esta
 * misma vista conmuta al flujo con cuenta sin recargar la ruta: el carrito (localStorage)
 * se conserva y el desglose se re-cotiza.
 *
 * v1.68 (§4-R, «la reserva tiene DUEÑO») — el REINTENTO tras un intento caído (modal cerrado,
 * 3DS abandonado, pestaña recargada): `POST /checkout/session` ya no responde `ITEM_UNAVAILABLE`
 * contra la propia reserva. Cuatro desenlaces, y los cuatro se pintan:
 *  - `200 reused` ⇒ `CheckoutRetryNotice` («mismo pedido, mismo cobro») + cuenta atrás con el
 *    `reservedUntil` del servidor;
 *  - `201` con `supersededOrderIds` ⇒ aviso «tu intento anterior se canceló; solo se cobra este»;
 *  - `409 PAYMENT_IN_PROGRESS` ⇒ `PaymentInProgressNotice`: bloqueo explicado, enlace al pedido
 *    (`details.orderId`) y «Reintentar en un momento». El botón «Pagar» se apaga mientras tanto;
 *  - `409 ITEM_UNAVAILABLE` ⇒ **otro** cliente la tiene: la poda de abajo SE CONSERVA.
 *
 * v1.68.1 (§4-R.5) — el QUOTE conoce la reserva propia: `items[].reservedByYou` **no se poda nunca**
 * (es la pieza que la sesión reutiliza) y `ownReservation` se pinta ANTES de pagar: cuenta atrás con
 * su `reservedUntil`, o «tu reserva venció: al pagar se renovará» si `expired` (la sesión sustituye).
 */
/** ¿La clave anterior era del mismo carrito? (solo cambió el código). */
function sameCart(prevIds: unknown, ids: string[]): boolean {
  return Array.isArray(prevIds) && prevIds.length === ids.length && prevIds.every((id, i) => id === ids[i]);
}

export function CheckoutView() {
  const t = useTranslations('checkout');
  const tn = useTranslations('nav');
  const tc = useTranslations('common');
  const ta = useTranslations('addresses');
  const locale = useLocale() as AppLocale;
  const getMessage = useErrorMessage();
  const cart = useCart();
  const { isAuthenticated, ready, user } = useSession();
  /** §SURTIDO SUR-3: UNA visita (seed, «No, gracias», «En el carrito») para invitado y cuenta; sobrevive al iniciar sesión. */
  const suggestionVisit = useSuggestionVisit();
  // §BOVEDA-DIRECCION §4: con cuenta se compra a bóveda y eso pide una dirección utilizable en la libreta.
  const vaultAddress = useVaultAddress(ready && isAuthenticated);
  const addressHeadingRef = useRef<HTMLHeadingElement>(null);
  const addressReasonId = useId();
  // true si la sesión nació del upsell de bóveda: el desglose se re-cotizó sin envío y hay
  // que anunciarlo (§15.4, estado "éxito" del panel).
  const [vaultUpsellDone, setVaultUpsellDone] = useState(false);
  // El invitado ya pagó: la confirmación (con su número de pedido y la oferta de cuenta)
  // debe sobrevivir tanto al vaciado del carrito como a que el reclamo cree la sesión.
  const [guestPaid, setGuestPaid] = useState(false);
  const [paid, setPaid] = useState(false);
  const [creating, setCreating] = useState(false);
  const [session, setSession] = useState<CheckoutSessionResponse | null>(null);
  /**
   * v1.68: el último desenlace de `POST /checkout/session`, SEPARADO de `session` (que es el
   * modal): al cerrar el modal la reserva sigue siendo del cliente y su cuenta atrás tiene que
   * seguir a la vista — es lo que le dice que al volver a pulsar «Pagar» recupera, no duplica.
   */
  const [outcome, setOutcome] = useState<CheckoutSessionResponse | null>(null);
  const [paymentInProgress, setPaymentInProgress] = useState<{ orderId?: string; orderNumber?: string } | null>(null);
  const [emailNotVerified, setEmailNotVerified] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [accessoryPayError, setAccessoryPayError] = useState<string | null>(null);
  /** 💰 SUR-QA-2: el carrito tal como se mandó en la última sesión: al confirmar solo se retira ESO. */
  const boughtRef = useRef<CartV3 | null>(null);
  // §LAK / §SPEI: opciones nuevas, solo con lo que diga la sesión pública (misma consulta y clave que el invitado).
  const ruleQuery = useQuery({ queryKey: PUBLIC_SHIPPING_RULE_KEY, queryFn: getPublicShippingRule, staleTime: 60_000, retryOnMount: false });
  const speiOn = ruleQuery.data?.speiAvailable === true;
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodKind>('card');
  const [speiFailed, setSpeiFailed] = useState(false);
  const [speiOrder, setSpeiOrder] = useState<CheckoutSessionResponse | null>(null);
  // §CREDITO-TIENDA: «Usar mi crédito». No se combina con código ni con SPEI (§2).
  const [useCredit, setUseCredit] = useState(false);
  const [paidWithCredit, setPaidWithCredit] = useState(false);
  /** El reparto que se mandó en la sesión en vuelo: la pantalla no cambia aunque la cotización se relea. */
  const [sentSplit, setSentSplit] = useState<StoreCreditSplitDTO | null>(null);
  const tCredit = useTranslations('storeCredit.checkout');
  const useSpei = speiOn && paymentMethod === 'spei' && !useCredit;
  // §SPEI (QA F1): si el servidor deja de ofrecer SPEI tras elegirlo, el método vuelve a tarjeta y se avisa en una línea.
  useEffect(() => {
    if (ruleQuery.data && ruleQuery.data.speiAvailable !== true && paymentMethod === 'spei') {
      setPaymentMethod('card');
      setPayError(t('paymentMethod.speiLost'));
    }
  }, [ruleQuery.data, paymentMethod, t]);
  const isDesktop = useIsDesktop();
  /** L6: un doble toque en PAGAR crea UNA sesión (el estado `creating` llega tarde para el 2.º evento del tick). */
  const payInFlight = useRef(false);

  // 💰 §DSC.6: el código confirmado va en la clave y en el cuerpo; aplicar uno cotiza con `fetchQuery` sobre la MISMA
  // clave (al confirmarlo, la query principal ya tiene la respuesta). Sin código, la petición es la de hoy (I-1).
  const queryClient = useQueryClient();
  const [codeForQuote, setCodeForQuote] = useState<string | null>(null);
  // 💰 §BOVEDA-WA-ACC 2.1: accesorios y paquetes de energías van a bóveda en el mismo pedido (⛔ sin importes).
  const accessoryLines = useMemo(() => cart.accessories.map((a) => ({ accessoryId: a.id, quantity: a.qty })), [cart.accessories]);
  const quotePulls = useMemo(() => cart.deckPulls.map((p) => ({ pullToken: p.token, withEnergyBundle: p.withEnergyBundle })), [cart.deckPulls]);
  const extras = useMemo(() => ({ accessoryLines, deckPulls: quotePulls }), [accessoryLines, quotePulls]);
  const hasExtras = accessoryLines.length > 0 || cart.deckPulls.some((p) => p.withEnergyBundle);
  // I-1 / 915: sin accesorios ni paquete, la MISMA llamada de hoy (ni un argumento de más).
  const fetchQuote = (code?: string) =>
    useCredit && !code
      ? getCheckoutQuote(cart.ids, undefined, hasExtras ? extras : undefined, true)
      : hasExtras ? getCheckoutQuote(cart.ids, code, extras) : code ? getCheckoutQuote(cart.ids, code) : getCheckoutQuote(cart.ids);
  const quoteKey = (code: string | null) =>
    ['checkout-quote', cart.ids, code, accessoryLines, quotePulls, ...(useCredit && !code ? ['credit'] : [])] as const;
  const query = useQuery({
    queryKey: quoteKey(codeForQuote),
    // I-1 / 915: sin código, la MISMA llamada de hoy (ni un argumento de más).
    queryFn: () => fetchQuote(codeForQuote ?? undefined),
    // Solo con sesión: `/checkout/quote` es `customer` y un invitado cotiza por
    // `/checkout/guest/quote` (contrato §4-G.0-3). Así no se dispara un 401 inútil.
    enabled: (cart.ids.length > 0 || hasExtras) && ready && isAuthenticated,
    // §DSC: al aplicar/quitar un código (MISMO carrito) se conserva el desglose anterior mientras llega el nuevo, para no
    // desmontar el resumen. Si cambió el carrito, la conducta de hoy (sin placeholder: la poda lee datos frescos).
    placeholderData: (prev, prevQuery) => (prevQuery && sameCart(prevQuery.queryKey[1], cart.ids) ? prev : undefined),
  });
  const dsc = useDiscountCode({
    screen: 'vault',
    evaluate: (code) =>
      queryClient.fetchQuery({ queryKey: quoteKey(code), queryFn: () => fetchQuote(code), gcTime: DISCOUNT_QUOTE_GC_MS }).then((r) => r.discount),
    current: query.isPlaceholderData ? undefined : query.data?.discount,
  });
  useEffect(() => {
    setCodeForQuote(dsc.code);
  }, [dsc.code]);

  // §CREDITO-TIENDA: `null` ⇒ sin saldo o servidor anterior ⇒ nada en pantalla.
  const credit = query.data?.storeCredit ?? null;
  const creditUpdating = useCredit && (query.isPlaceholderData || query.isFetching);
  const applyingCredit = useCredit && !creditUpdating && !!credit && credit.appliedCents > 0;
  useEffect(() => {
    if (useCredit && query.data && !query.isPlaceholderData && !query.data.storeCredit) setUseCredit(false);
  }, [useCredit, query.data, query.isPlaceholderData]);

  // §MKT.H.4 v1.116 (C-F11): `begin_checkout` sale de `pay()` (una vez por cotización: ids + total) y
  // `add_payment_info` al resolver la sesión (una vez por `paymentIntentId`; en 100 % crédito, sin PI, una vez por
  // `orderId`: §CREDITO-TIENDA §14.5). Con el modo `off`, no hacen nada.
  const beginCheckoutKey = useRef('');
  const paymentInfoKey = useRef('');

  /**
   * v1.21.3-quote-prune: si el quote trae piezas muertas, se PODAN del localStorage
   * y se registra el aviso. Efecto idempotente (nunca en render): la poda cambia
   * `cart.ids` → la queryKey cambia → se re-cotiza SOLO con ids vivos y el nuevo
   * fetch trae `unavailableItems: []` → este efecto ya no hace nada (push dedupe +
   * prune no-op), así que no hay ciclo. El aviso vive en el store para sobrevivir
   * a esa re-cotización.
   */
  const unavailable = query.data?.unavailableItems;
  const quoteItems = query.data?.items;
  // PPT-28: nombres de la última cotización buena (el carrito solo guarda ids) y piezas sin precio.
  useEffect(() => {
    if (quoteItems && !query.isPlaceholderData) rememberQuotedNames(quoteItems);
  }, [quoteItems, query.isPlaceholderData]);
  const pendingIds = pricePendingIds(query.error, cart.ids);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const armPendingFocus = usePricePendingFocus({ pendingCount: pendingIds.length, settled: !query.isFetching, headingRef: titleRef });
  const { prune } = cart; // estable (useCallback sin deps)
  useEffect(() => {
    if (!unavailable || unavailable.length === 0) return;
    // v1.68.1 §4-R.5: una pieza `reservedByYou` NUNCA se poda, aunque un servidor la listara a la
    // vez como no disponible: podarla es perder la reserva que `session` iba a reutilizar.
    const dead = pruneCandidates(unavailable, quoteItems);
    if (dead.length === 0) return;
    pushUnavailableNotice(dead);
    prune(dead.map((u) => u.inventoryItemId));
  }, [unavailable, quoteItems, prune]);

  // SUR-QA-3: accesorio agotado o paquete inválido ⇒ el carrito se corrige solo, igual que sin cuenta.
  const accessoryPayErrorOf = useAccessoryCorrections(cart, query.data, query.isPlaceholderData);

  // v1.68.1: la reserva propia que el quote reporta, pintada antes de pagar (si aún no hay desenlace).
  const own = query.data?.ownReservation ?? null;
  const notice: CheckoutRetryOutcome | null =
    outcome ??
    (own
      ? { orderId: own.orderId, orderNumber: own.orderNumber, reservedUntil: own.reservedUntil, own: { expired: own.expired } }
      : null);

  // Al salir del checkout el aviso caduca: solo lo conserva la sesión de compra actual.
  useEffect(
    () => () => {
      clearUnavailableNotice();
      clearAccessoryNotices();
    },
    [],
  );

  // §AC (carrito v3): vacío ⇔ sin piezas, sin accesorios y sin paquete (un deck sin paquete no cuenta).
  if (cart.isEmpty && !paid && !guestPaid) {
    // Carrito vacío — incluido el caso "todo el carrito murió": EmptyState + aviso,
    // NUNCA la pantalla de error genérico ni un botón de reintentar (contrato §4).
    return (
      <div className="gutter py-14">
        <UnavailableItemsNotice className="mx-auto mb-10 max-w-[620px]" />
        <AccessoryCartNotices className="mx-auto mb-10 max-w-[620px]" />
        <EmptyState
          title={t('empty')}
          action={
            <Link
              href="/catalog"
              className="inline-flex min-h-[44px] items-center bg-primary px-6 text-[11px] font-medium uppercase tracking-label text-primary-fg"
            >
              {tn('catalog')}
            </Link>
          }
        />
      </div>
    );
  }

  // Sin sesión → checkout de invitado, en la misma ruta (criterio 45/46). Mientras la
  // sesión no está resuelta (`ready=false`, SSR y primer render) no se pinta ninguna de las
  // dos naturalezas, para no hacer parpadear el flujo equivocado.
  if (!ready && !guestPaid) {
    return (
      <div className="gutter py-14" aria-busy="true">
        <p className="font-mono text-sm text-muted">{tc('loading')}</p>
      </div>
    );
  }
  // `guestPaid` manda sobre la sesión: si el invitado crea cuenta desde el reclamo
  // post-compra, la confirmación NO se desmonta a media conversión (criterios 49/54).
  if (guestPaid || !isAuthenticated) {
    return (
      <GuestCheckoutView
        suggestionVisit={suggestionVisit}
        onPaid={() => setGuestPaid(true)}
        onAccountReady={({ fromVaultUpsell }) => setVaultUpsellDone(fromVaultUpsell)}
      />
    );
  }

  if (speiOrder?.payment) {
    return (
      <GuestSpeiScreen
        orderNumber={speiOrder.orderNumber ?? ''}
        email={user?.email ?? undefined}
        payment={speiOrder.payment}
        accountOrders
      />
    );
  }

  if (paid) {
    return (
      <div className="gutter max-w-2xl py-16">
        <h1 className="font-serif text-[30px] leading-[1.1] text-text lg:text-[40px]">
          {paidWithCredit ? tCredit('paidTitle') : t('processingTitle')}
        </h1>
        <p className="rule-note mt-6 text-[15px] leading-[1.7] text-muted">
          {paidWithCredit ? tCredit('paidBody') : t('processingBody')}
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/orders"
            className="inline-flex min-h-[44px] items-center bg-primary px-6 text-[11px] font-medium uppercase tracking-label text-primary-fg"
          >
            {tn('orders')}
          </Link>
          <Link
            href="/vault"
            className="inline-flex min-h-[44px] items-center border border-text px-6 text-[11px] font-medium uppercase tracking-label text-text hover:bg-text hover:text-primary-fg"
          >
            {tn('vault')}
          </Link>
        </div>
      </div>
    );
  }

  async function pay() {
    // 💰 SUR-5: mientras se re-cotiza, lo que está en pantalla es el total viejo: no se crea sesión. Con la casilla
    // marcada tampoco mientras se relee el crédito: saldría una sesión SIN crédito (p. ej. por «Reintentar»).
    if (payInFlight.current || query.isPlaceholderData || creditUpdating) return;
    payInFlight.current = true;
    setCreating(true);
    setPayError(null);
    setAccessoryPayError(null);
    setSpeiFailed(false);
    setEmailNotVerified(false);
    setPaymentInProgress(null);
    vaultAddress.clearRejection();
    // C-F11: pasó las guardas locales ⇒ `begin_checkout` ANTES de pedir la sesión, con la cotización en pantalla.
    const quote = query.data;
    if (quote) {
      const key = `${quote.items.map((i) => i.inventoryItemId).join(',')}:${quote.breakdown.totalCents}`;
      if (key !== beginCheckoutKey.current) {
        beginCheckoutKey.current = key;
        trackBeginCheckout(quote.breakdown, quote.items, quote.accessoryLines);
      }
    }
    const bought: CartV3 = { ids: cart.ids, accessories: cart.accessories, deckPulls: cart.deckPulls };
    boughtRef.current = bought;
    setSentSplit(applyingCredit ? { appliedCents: credit.appliedCents, cardCents: credit.cardCents } : null);
    try {
      // 💰 §DSC.6: el código confirmado (sin él, el cuerpo de hoy).
      // §LAK/§SPEI: sin elegir nada nuevo, la MISMA llamada de hoy (ni un argumento de más).
      // La cuenta solo compra a bóveda: nunca envía `fulfillment` (el servidor da 400).
      const opts = useSpei || hasExtras ? { ...(useSpei ? { paymentMethod: 'spei' as const } : {}), ...(hasExtras ? extras : {}) } : undefined;
      const res = applyingCredit
        ? await createCheckoutSession(cart.ids, undefined, undefined, { ...(hasExtras ? extras : {}), expectedCreditCents: credit.appliedCents })
        : opts
        ? await createCheckoutSession(cart.ids, undefined, dsc.code ?? undefined, opts)
        : dsc.code
          ? await createCheckoutSession(cart.ids, undefined, dsc.code)
          : await createCheckoutSession(cart.ids);
      setOutcome(res);
      if (res.payment?.kind === 'spei') {
        // §SPEI: sin `clientSecret` ⇒ pantalla de instrucciones; el pedido queda reservado esperando la transferencia.
        cart.removePurchased(bought);
        setSpeiOrder(res);
        return;
      }
      if (useSpei) {
        // §SPEI: se pidió SPEI y no llegaron instrucciones: NUNCA el modal de tarjeta. Sin cobro; se puede reintentar.
        setOutcome(null);
        setSpeiFailed(true);
        setPayError(t('paymentMethod.instructionsUnavailable'));
        return;
      }
      if (res.storeCredit && res.storeCredit.cardCents === 0 && !res.stripe) {
        // §CREDITO-TIENDA: todo con crédito ⇒ el servidor ya lo liquida; sin Stripe.
        setOutcome(null);
        cart.removePurchased(bought);
        setPaidWithCredit(true);
        setPaid(true);
        // §14.5 (criterio 37): los mismos eventos que con tarjeta, o la medición delata la forma de pago.
        if (res.orderId !== paymentInfoKey.current) {
          paymentInfoKey.current = res.orderId;
          trackAddPaymentInfo(res.breakdown, quote?.items, quote?.accessoryLines);
        }
        trackPurchase(res.orderId, res.breakdown, quote?.items, quote?.accessoryLines);
        return;
      }
      setSession(res);
      // C-F11: el modal de Stripe se abre ⇒ `add_payment_info` una vez por PI (el reuso §4-R no repite).
      if (res.stripe?.clientSecret && res.stripe.paymentIntentId !== paymentInfoKey.current) {
        paymentInfoKey.current = res.stripe.paymentIntentId;
        trackAddPaymentInfo(res.breakdown, quote?.items, quote?.accessoryLines);
      }
    } catch (e) {
      if (e instanceof ApiClientError && (e.code === 'STORE_CREDIT_CHANGED' || e.code === 'STORE_CREDIT_NOT_COMBINABLE')) {
        // §CREDITO-TIENDA: sin cobro; se relee la cotización y el cliente vuelve a pagar viendo las cifras nuevas.
        setPayError(tCredit(e.code === 'STORE_CREDIT_CHANGED' ? 'changed' : 'noCode'));
        void query.refetch();
      } else if (dsc.handleSessionError(e)) {
        // C12 (§DSC-UX.4): no se cobró; el código se quita y la cotización nueva pinta el total sin él.
      } else if (isAccessoryPayError(e)) {
        // SUR-QA-3: sin cobro. Se corrige el carrito (la clave nueva re-cotiza) y se dice en el idioma del cliente.
        setAccessoryPayError(accessoryPayErrorOf(e, bought.deckPulls));
      } else if (isVaultAddressError(e)) {
        // §BOVEDA-DIRECCION §2: sin cobro ni reserva; se pinta en «Tu dirección» y se relee la libreta.
        await vaultAddress.reject(e);
      } else if (e instanceof ApiClientError && e.code === 'EMAIL_NOT_VERIFIED') {
        setEmailNotVerified(true);
      } else if (e instanceof ApiClientError && e.code === 'PAYMENT_IN_PROGRESS') {
        // §4-R.2: el PI del intento anterior ya no se puede cancelar ⇒ el servidor no crea
        // otro. `details: { orderId, orderNumber }` — se leen defensivos (sin cifra inventada).
        const d = e.details ?? {};
        setPaymentInProgress({
          orderId: typeof d.orderId === 'string' ? d.orderId : undefined,
          orderNumber: typeof d.orderNumber === 'string' ? d.orderNumber : undefined,
        });
      } else if (e instanceof ApiClientError && (e.code === 'SPEI_UNAVAILABLE' || e.code === 'SPEI_PENDING_LIMIT' || e.code === 'AMOUNT_TOO_LOW')) {
        // §LAK/§SPEI: 409/400 sin cobro; se refresca la sesión pública y se explica.
        void ruleQuery.refetch();
        if (e.code === 'SPEI_UNAVAILABLE') setPaymentMethod('card');
        setPayError(
          e.code === 'SPEI_UNAVAILABLE'
            ? t('paymentMethod.unavailable')
            : e.code === 'SPEI_PENDING_LIMIT'
              ? t('paymentMethod.pendingLimit')
              : t('paymentMethod.tooLow'),
        );
      } else if (e instanceof ApiClientError && e.code === 'SPEI_INSTRUCTIONS_UNAVAILABLE') {
        // §SPEI: 503 sin cobro; mensaje propio y salida a tarjeta.
        setOutcome(null);
        setSpeiFailed(true);
        setPayError(t('paymentMethod.instructionsUnavailable'));
      } else if (e instanceof ApiClientError && e.code === 'ORDER_SUPERSEDED') {
        // §BOVEDA-COBRADA R1: este intento ya no es el vigente (otra pestaña/petición lo sustituyó) y el servidor NO
        // entregó `clientSecret`. Mensaje llano, se re-cotiza y el carrito (localStorage) NO se toca.
        setPayError(getMessage(e));
        void query.refetch();
      } else if (
        e instanceof ApiClientError &&
        (e.code === 'ITEM_UNAVAILABLE' || e.code === 'NOT_FOUND')
      ) {
        // v1.21.3-F2 — carrera "pieza vendida ENTRE el quote y el pago": la session
        // sigue estricta (anti double-sell, contrato §4), así que aquí se RE-COTIZA.
        // El quote nuevo trae la pieza en `unavailableItems` y la maquinaria existente
        // (efecto de poda + UnavailableItemsNotice) poda el carrito y avisa sola: el
        // banner ES el aviso, no se pinta además el mensaje genérico junto al botón
        // (evitaría un doble mensaje contradictorio). Respaldo: si la re-cotización
        // MISMA falla, sí se muestra el mensaje del error original.
        const requote = await query.refetch();
        if (requote.error) setPayError(getMessage(e));
      } else {
        setPayError(getMessage(e));
      }
    } finally {
      payInFlight.current = false;
      setCreating(false);
    }
  }

  function onConfirmed(status?: 'succeeded' | 'processing') {
    const confirmed = session;
    // El pago quedó autorizado; el backend lo asienta por webhook. Limpiamos el carrito y
    // mostramos "procesando" (la titularidad pasa a settled cuando el webhook liquida).
    setSession(null);
    setOutcome(null);
    if (boughtRef.current) cart.removePurchased(boughtRef.current);
    setPaid(true);
    // §MKT.H.4: `purchase` del navegador solo con `succeeded` sin redirección; mismo id que CAPI
    // (`p_<Order.id>`). Con el modo `off` no hace nada. El servidor lo manda siempre (§14.6).
    // ⛔ AL FINAL, después de todo el estado de dinero (TL R1): la medición nunca va delante del cobro.
    if (status === 'succeeded' && confirmed) trackPurchase(confirmed.orderId, confirmed.breakdown, query.data?.items, query.data?.accessoryLines);
  }

  const data = query.data;
  // 💰 SUR-5: `keepPreviousData` deja el desglose anterior mientras llega el nuevo; «Pagar» se apaga y no lo anuncia.
  const requoting = query.isPlaceholderData;
  // 💰 SUR-QA-2: mientras se crea la sesión o está abierto el pago, el carrito no se toca.
  const cartLocked = creating || !!session;
  // 💰 §CREDITO-TIENDA: lo que se pinta es lo de la SESIÓN (abierta o en vuelo); sin sesión, lo de la cotización.
  const split: StoreCreditSplitDTO | null = session
    ? session.storeCredit && session.storeCredit.appliedCents > 0
      ? session.storeCredit
      : null
    : creating
      ? sentSplit
      : applyingCredit
        ? credit
        : null;
  const shownBreakdown = session?.breakdown ?? data?.breakdown;
  const stale = requoting && !session;
  const dueCents = split ? split.cardCents : (shownBreakdown?.totalCents ?? 0);
  const payLabel = creating
    ? t('preparing')
    : split && split.cardCents === 0
      ? tCredit('paidAll')
      : split && !stale
        ? t('pay', { amount: formatMoneyCents(split.cardCents, locale) })
        : useSpei
          ? t('paymentMethod.speiPay')
          : data && !stale
            ? t('pay', { amount: formatMoneyCents(dueCents, locale) })
            : t('payNoAmount');

  // §15.9: «Pagar» apagado hasta tener dirección, y nunca mudo (mientras se lee la libreta, lo dice).
  const addressBlocked = vaultAddress.status !== 'ready';
  const addressReason = {
    ready: null,
    loading: tc('loading'),
    error: t('address.loadFailed'),
    missing: t('address.missing'),
    incomplete: t('address.incomplete'),
  }[vaultAddress.status];
  function goToAddress() {
    revealAndFocus(addressHeadingRef.current, 'start');
  }

  // Desenlaces (verificación de correo, error, reintento, pago en curso): `aside` en lg+, en flujo en <lg.
  const notices = (
    <>
      {/* Éxito del upsell de bóveda (§15.4): el desglose se re-cotizó sin envío. */}
      {vaultUpsellDone && (
        <div role="status" aria-live="polite" className="mt-6">
          <p className="font-mono text-[11px] uppercase tracking-label text-success">{t('vaultUpsell.created')}</p>
          <p className="mt-2 text-xs leading-relaxed text-muted">{t('vaultUpsell.shippingRemoved')}</p>
        </div>
      )}
      {emailNotVerified && (
        <div className="mt-6">
          <EmailNotVerifiedNotice />
        </div>
      )}
      {payError && (
        <p role="alert" className="mt-6 font-mono text-xs text-accent [overflow-wrap:anywhere]">
          {payError}
        </p>
      )}
      {speiFailed && payError && (
        <button
          type="button"
          onClick={() => {
            setPaymentMethod('card');
            setSpeiFailed(false);
            setPayError(null);
          }}
          className="mt-3 inline-flex min-h-[44px] items-center border border-text px-4 font-mono text-xs uppercase tracking-[0.06em] text-text hover:bg-text hover:text-bg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {t('paymentMethod.switchToCard')}
        </button>
      )}
      {accessoryPayError && (
        <Banner variant="danger" role="alert" className="mt-6">
          {accessoryPayError}
        </Banner>
      )}
      {/* v1.68: reuso / sustitución / cuenta atrás de la reserva (§4-R). */}
      <CheckoutRetryNotice outcome={notice} className="mt-6" />
      {paymentInProgress && (
        <PaymentInProgressNotice
          orderId={paymentInProgress.orderId}
          orderNumber={paymentInProgress.orderNumber}
          guest={false}
          retrying={creating}
          onRetry={pay}
          className="mt-6"
        />
      )}
    </>
  );

  return (
    <div style={isDesktop || !data ? undefined : { paddingBottom: 'calc(var(--sticky-bottom-h, 0px) + 16px)' }}>
      {/* Artboard «Carrito y pago»: título + promesa de bóveda bajo el hero. CHK-MOVIL.2.6: el subtítulo es TODO
          el anuncio de la bóveda con cuenta (el bloque de 3 beneficios se retiró). */}
      <div className="gutter pb-7 pt-10 lg:pt-[46px]">
        <h1 ref={titleRef} tabIndex={-1} className="font-serif text-[30px] leading-[1.1] text-text outline-none lg:text-[40px]">{t('title')}</h1>
        <p className="mt-3.5 max-w-[560px] text-[15px] leading-[1.7] text-muted">{t('subtitle')}</p>
        {/* MKT-CONV.4 (B2, criterio 945): franja de confianza bajo el título, sin scroll; nunca en la barra de PAGAR. */}
        <TrustStrip className="mt-1" payment={useSpei ? 'spei' : 'card'} />
      </div>

      {/* Aviso informativo de poda (v1.21.3), FUERA de QueryState: sobrevive al estado
          de carga de la re-cotización que la propia poda dispara. */}
      <UnavailableItemsNotice className="gutter mb-6 max-w-[680px]" />
      <AccessoryCartNotices className="gutter mb-6 max-w-[680px]" />

      {/* §AC-UX.4 (AC-F7): carrito SOLO de accesorios con sesión ⇒ sin cotización ni botón de pago; queda el bloque. */}
      {pendingIds.length > 0 && <PricePendingNotice ids={pendingIds} onRemove={(id) => { armPendingFocus(); cart.remove(id); }} className="gutter mb-6 max-w-[680px]" />}
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError && pendingIds.length === 0}
        error={query.error}
        onRetry={() => query.refetch()}
      >
        {data && (
          // CHK-MOVIL.1: pista `minmax(0,1fr)` en <lg; los 420 px del resumen solo desde `lg`.
          <div className="grid grid-cols-[minmax(0,1fr)] border-t border-border lg:grid-cols-[minmax(0,1fr)_420px]">
            <div className="gutter min-w-0 border-b border-border pb-14 pt-4 lg:border-b-0 lg:border-r">
              {/* CHK-MOVIL.2.6 (con cuenta, sin formulario): líneas → sugerencias → notas legales → barra. */}
              <CartLock locked={cartLocked}>
                <CheckoutLines items={data.items} onRemove={(id) => cart.remove(id)} />
              </CartLock>

              {/* §DSC-UX.1 (con cuenta, sin formulario): tras las líneas. Compra a bóveda: un código de envío gratis da C13a. */}
              {!useCredit && (
                <div className="mt-4 max-w-[620px]">
                  <CodeRow {...dsc.rowProps} />
                </div>
              )}

              {credit && (
                <CartLock locked={cartLocked}>
                  <StoreCreditSection
                    credit={credit}
                    split={split}
                    checked={useCredit}
                    onChange={(on) => {
                      setUseCredit(on);
                      setPayError(null);
                    }}
                    codeApplied={!!dsc.code}
                    speiOn={speiOn}
                    updating={creditUpdating && !cartLocked}
                  />
                </CartLock>
              )}

              {speiOn && !useCredit && (
                <div className="max-w-[620px]">
                  <PaymentMethodChoice value={paymentMethod} onChange={setPaymentMethod} speiTtlHours={ruleQuery.data?.speiTtlHours} />
                </div>
              )}

              {/* §AC-UX.4 (AC-F7): los accesorios del carrito local van APARTE, no suman y ⛔ nunca se mandan. */}
              <CartLock locked={cartLocked}>
                <AccessoryCartLines
                  lines={data.accessoryLines ?? []}
                  bundles={data.energyBundles ?? []}
                  qtyOf={(id) => cart.accessories.find((a) => a.id === id)?.qty}
                  onQty={(id, q) => cart.setAccessoryQty(id, q)}
                  onRemove={(id) => cart.removeAccessory(id)}
                  onRemoveBundle={(slug) => cart.setBundle(slug, false)}
                />
              </CartLock>
              {(data.accessoryLines?.length ?? 0) + (data.energyBundles?.length ?? 0) > 0 && (
                <p data-testid="accessories-to-vault" role="note" className="mt-3 max-w-[620px] text-sm leading-relaxed text-muted">
                  {t('accessories.toVaultNote')}
                </p>
              )}

              <VaultAddressSection state={vaultAddress} user={user} headingRef={addressHeadingRef} />

              {/* §SURTIDO SUR-4: tras lo obligatorio («Tu dirección»), antes de los avisos de pago y las notas legales. */}
              <div className="max-w-[620px]">
                <CartLock locked={cartLocked}>
                  <AccessorySuggestions
                    toVault
                    busy={requoting}
                    visit={suggestionVisit}
                    exclude={cart.accessories.map((a) => a.id)}
                    // §MKT.H: se mide lo que DE VERDAD entró (0 ⇒ nada).
                    onAdd={(item) => trackAddAccessory(item, cart.addAccessory(item.id, 1))}
                  />
                </CartLock>
              </div>

              {!isDesktop && <div className="mt-6">{notices}</div>}

              {/* Los tres avisos del contrato, como notas al margen (criterio 48b). T8 junto a «ventas finales». */}
              <p className="rule-note mt-8 max-w-[620px] text-[13px] leading-[1.7] text-muted">
                <span className="font-medium text-text">{t('finalSaleNotice')}</span>{' '}
                <Link href="/terminos" className="text-accent hover:text-text">
                  {t('viewTerms')}
                </Link>
                <br />
                <span className="font-mono text-[11px]">{t('refundPromise')}</span>
              </p>
              {/* LIVE-8 · sitio 4 (DESIGN_SYSTEM §80.2, criterio 505 ii). */}
              <PrivacySiteNote
                site="checkout"
                className="rule-note-quiet mt-5 max-w-[620px] text-[13px] leading-[1.7] text-muted"
              />
              <p className="rule-note-quiet mt-5 max-w-[620px] text-[13px] leading-[1.7] text-muted">
                {t('cfdiNotice')}
              </p>
              <p className="rule-note-quiet mt-5 max-w-[620px] text-[13px] leading-[1.7] text-muted">
                {t('afterPayment')}
              </p>
              {config.useMocks && !isDesktop && (
                <p className="mt-4 font-mono text-[11px] leading-relaxed text-muted">{t('stripeMock')}</p>
              )}
            </div>

            {isDesktop && (
              <aside className="gutter h-fit min-w-0 pb-14 pt-8 lg:sticky lg:top-[var(--app-header-h,0px)] lg:px-10">
                {/* Artboard: cabecera «Resumen» con regla fuerte de cierre. */}
                <h2 className="eyebrow border-b border-border-strong pb-4 text-text">{t('summary')}</h2>
                <div className="mt-5">
                  <AmountBreakdown breakdown={shownBreakdown!} variant="purchase" discount={dsc.applied} updating={stale} />
                  {split && <StoreCreditSummary credit={split} />}
                </div>

                {/* ⛔ Sin segunda copia de `afterPayment` aquí (B-3b, gate de release s5): DESIGN_SYSTEM §15.3
                    fija TRES notas al margen («no se añade ni se quita ninguna») y PROJECT 48b exige los
                    mismos avisos que el checkout de invitado, que pinta una sola. */}
                {notices}

                {/* El motivo lleva a «Tu dirección», que puede quedar bajo el pliegue; leyendo la libreta no hay a qué ir. */}
                {addressReason &&
                  (vaultAddress.status === 'loading' ? (
                    <p id={addressReasonId} className="mt-6 font-mono text-[11px] leading-[1.6] text-muted">
                      {addressReason}
                    </p>
                  ) : (
                    <button
                      id={addressReasonId}
                      type="button"
                      onClick={goToAddress}
                      className="mt-6 block min-h-[44px] text-left font-mono text-[11px] leading-[1.6] text-text underline underline-offset-4 hover:text-accent"
                    >
                      {addressReason}
                    </button>
                  ))}

                {/* Compromiso final en rojo TCG HUNT, bloque de 54px (artboard). */}
                <Button
                  variant="accent"
                  loading={creating}
                  disabled={!!paymentInProgress || addressBlocked || creditUpdating || requoting}
                  aria-describedby={addressReason ? addressReasonId : undefined}
                  onClick={pay}
                  className="mt-7 min-h-[54px] w-full tracking-eyebrow"
                >
                  {payLabel}
                </Button>
                {config.useMocks && (
                  <p className="mt-4 font-mono text-[11px] leading-relaxed text-muted">{t('stripeMock')}</p>
                )}
              </aside>
            )}
          </div>
        )}
      </QueryState>

      {/* CHK-MOVIL.2.4 «Con sesión, la misma barra»: T3b (sin envío: la compra va a la bóveda, §4-G.12 punto 1). */}
      {data && !isDesktop && (
        <CheckoutPayBar
          summaryLine={
            // C11 sin envío (compra a bóveda): «Descuento −MX$X»; sin código, la barra no lleva línea (D9: la comisión va dentro del precio).
            dsc.applied && dsc.applied.kind !== 'free_shipping'
              ? t('discount.barVault', { amount: formatMoneyCents(dsc.applied.discountCents, locale) })
              : ''
          }
          totalLabel={stale ? t('updatingTotal') : formatMoneyCents(dueCents, locale)}
          totalCaption={split ? tCredit('card') : undefined}
          payLabel={
            creating
              ? t('preparing')
              : useSpei
                ? t('paymentMethod.speiPay')
                : split && split.cardCents === 0
                  ? tCredit('paidAll')
                  : t('payNoAmount')
          }
          loading={creating}
          disabled={!!paymentInProgress || addressBlocked || creditUpdating || requoting}
          // La lectura de la libreta no cambia la barra: solo un bloqueo que el cliente puede resolver.
          blockedReason={vaultAddress.status === 'loading' ? null : addressReason}
          blockedAction={
            vaultAddress.status === 'missing' || vaultAddress.status === 'incomplete'
              ? { label: vaultAddress.status === 'missing' ? t('address.add') : ta('incomplete.cta'), onClick: goToAddress }
              : undefined
          }
          onPay={pay}
          breakdown={
            <>
              <AmountBreakdown breakdown={shownBreakdown!} variant="purchase" discount={dsc.applied} updating={stale} />
              {split && <StoreCreditSummary credit={split} />}
            </>
          }
        />
      )}

      <StripePaymentModal
        open={!!session?.stripe?.clientSecret && session.payment?.kind !== 'spei'}
        onClose={() => setSession(null)}
        clientSecret={session?.stripe?.clientSecret ?? null}
        returnUrl={`${typeof window !== 'undefined' ? window.location.origin : ''}/${locale}/orders`}
        title={t('payTitle')}
        // 💰 SUR-QA-2: lo que Stripe cobra según la SESIÓN (con crédito, su parte de tarjeta), ⛔ nunca la cotización viva.
        amountLabel={session ? formatMoneyCents(session.storeCredit?.cardCents ?? session.breakdown.totalCents, locale) : undefined}
        // Paquete A (5): correo de la cuenta y nombre solo si lo escribió el cliente (`nameSource`, v1.67).
        billingDetails={{ email: user?.email, name: user && user.nameSource !== 'derived' ? user.name : undefined }}
        onConfirmed={onConfirmed}
      />
    </div>
  );
}
