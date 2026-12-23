'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { createGuestCheckoutSession, getGuestCheckoutQuote, getPublicShippingRule } from '@/lib/api';
import { PUBLIC_SHIPPING_RULE_KEY } from '../_shared/ShippingFeeHint';
import { ApiClientError } from '@/lib/api-client';
import { nameErrorText, useNameCopy } from '@/lib/person-name/copy';
import { newQuoteFromStale, SHIPPING_QUOTE_STALE, type ShippingQuoteItemInput } from '@/lib/api/shipping-quote';
import { ShippingQuoteLine } from './ShippingQuoteLine';
import { useShippingQuote } from './use-shipping-quote';
import { config } from '@/lib/config';
import { useCart } from '@/lib/cart';
import { formatMoneyCents } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { AppLocale } from '@/i18n/routing';
import type { GuestAddressInput, GuestCheckoutQuoteResponse, GuestCheckoutSessionResponse, PaymentMethodKind, UnavailableBundleDTO } from '@/types/contract';
import { Banner } from '@/components/ui/Banner';
import { AccessoryCartLines } from './AccessoryCartLines';
import { AccessoryCartNotices } from './AccessoryCartNotices';
import { AccessorySuggestions } from './AccessorySuggestions';
import { BundleOffers } from './BundleOffers';
import { pushAccessoryNotices, type AccessoryNotice } from './accessory-notice';
import type { NeighborhoodMode } from '@/hooks/useNeighborhoodMode';
import { AmountBreakdown } from '@/components/ui/AmountBreakdown';
import { Button } from '@/components/ui/Button';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import { StripePaymentModal } from '@/components/domain/StripePaymentModal';
import { trackAddPaymentInfo, trackBeginCheckout, trackPurchase } from '@/lib/measurement/ecommerce';
import { CheckoutLines } from './CheckoutLines';
import { CheckoutPayBar } from './CheckoutPayBar';
import { VaultUpsellPanel } from './VaultUpsellPanel';
import { useIsDesktop } from './use-is-desktop';
import { GuestCheckoutForm, FIELD_ID, FIELD_ORDER, type Destination } from './GuestCheckoutForm';
import { serverRejectedFields, type ServerField, type ServerRejectedField } from './guest-server-errors';
import { GuestOrderConfirmation } from './GuestOrderConfirmation';
import { GuestSpeiScreen } from './GuestSpeiScreen';
import { PaymentMethodChoice } from './PaymentMethodChoice';
import { InlineAuthPanel } from './InlineAuthPanel';
import { CodeRow } from '@/components/domain/CodeRow';
import { DISCOUNT_QUOTE_GC_MS, useDiscountCode } from '@/components/domain/useDiscountCode';
import { UnavailableItemsNotice } from './UnavailableItemsNotice';
import { PricePendingNotice } from './PricePendingNotice';
import { usePricePendingFocus } from './use-price-pending-focus';
import { pricePendingIds, rememberQuotedNames } from './price-pending';
import { announcePruned, pruneCandidates, pushUnavailableNotice, subscribePruned } from './unavailable-notice';
import {
  CheckoutRetryNotice,
  PaymentInProgressNotice,
  paymentInProgressOf,
  type CheckoutRetryOutcome,
  type PaymentInProgress,
} from './CheckoutRetryNotice';
import { clearGuestRetryToken, readGuestRetry, readGuestRetryToken, saveGuestRetryToken, type GuestRetry } from './guest-retry-token';
import {
  EMPTY_GUEST_ADDRESS,
  toAddressPayload,
  validateGuestForm,
  type GuestErrors,
  type GuestField,
  type GuestFormState,
} from './guest-validation';
import { dropGuestAttempt, dropGuestAttemptsFor, readGuestAttempts, reserveGuestAttempt, startGuestAttempt, type GuestAttempt } from './guest-attempts';
import { useTwinHold } from './use-twin-hold';
import { formatReservationTime } from './reservation-clock';
import { TrustStrip } from '../_shared/TrustStrip';

export interface GuestCheckoutViewProps {
  /** El pago quedó autorizado: el padre debe mantener esta vista montada (confirmación). */
  onPaid: () => void;
  /**
   * El invitado creó cuenta / inició sesión desde la línea T4 (CHK-MOVIL.2.1) o desde el upsell. El padre
   * (`CheckoutView`) conmuta al flujo con cuenta SIN recargar la ruta: el carrito vive en
   * localStorage y el desglose se re-cotiza, no se reinicia (criterio 46/48).
   */
  onAccountReady: (options: { fromVaultUpsell: boolean }) => void;
  /**
   * `API_CONTRACT_GEMELAS.md` §3: la ventana de tarjeta está abierta ⇒ el padre no cambia de vista
   * (ni por carrito vacío ni porque otra pestaña inició sesión).
   */
  onPaymentWindow?: (open: boolean) => void;
}

/**
 * Checkout de INVITADO (PROJECT §J, criterios 45–48b · DESIGN_SYSTEM §15.2–§15.4).
 *
 * Estructura del estado (importante para el criterio 46): el formulario de invitado vive
 * AQUÍ, por encima del panel de identidad (T4), no dentro de él. Por eso ir a "iniciar
 * sesión" y volver a "invitado" no borra el correo ni la dirección ya capturados, y el
 * carrito —que vive en localStorage— nunca se toca al cambiar de vía.
 *
 * v1.68 (§4-R.3) — el invitado recupera su reserva SOLO con `retryOfCheckoutToken`: el
 * `checkoutToken` que devolvió el intento anterior se guarda en **`sessionStorage`** (ámbito
 * pestaña, nunca `localStorage`) y viaja en el body del reintento. Con él: `200 reused` (mismo
 * pedido, mismo PI, token nuevo) o `201` con `supersededOrderIds`; `409 PAYMENT_IN_PROGRESS` bloquea
 * con explicación. Sin él (otra pestaña, token vencido) la reserva propia cuenta como ajena y la
 * respuesta es la de hoy (`ITEM_UNAVAILABLE` ⇒ poda), a propósito: un correo no es identidad.
 */
export function GuestCheckoutView({ onPaid, onAccountReady, onPaymentWindow }: GuestCheckoutViewProps) {
  const t = useTranslations('checkout');
  const locale = useLocale() as AppLocale;
  const getMessage = useErrorMessage();
  const cart = useCart();

  /**
   * CHK-MOVIL.2.1 (opción A): sin pantalla de tres vías. El invitado ve su formulario en el primer pintado y la
   * línea T4 abre `InlineAuthPanel` inline (`login`/`register`) sin tocar el formulario ni el carrito (criterio 46).
   */
  const [authPanel, setAuthPanel] = useState<'none' | 'login' | 'register'>('none');
  const isDesktop = useIsDesktop();
  /** L6: un doble toque en PAGAR crea UNA sesión. El estado `creating` llega tarde para el segundo evento del mismo tick. */
  const payInFlight = useRef(false);
  const vaultButtonRef = useRef<HTMLButtonElement>(null);
  const shipButtonRef = useRef<HTMLButtonElement>(null);
  const [form, setForm] = useState<GuestFormState>({
    email: '',
    emailConfirmed: false,
    acceptedTerms: false,
    address: EMPTY_GUEST_ADDRESS,
  });
  const [touched, setTouched] = useState<Partial<Record<GuestField, boolean>>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  /** Sube en cada clic en pagar: dispara el foco al resumen de errores (§91). */
  const [submitAttemptId, setSubmitAttemptId] = useState(0);
  const [destination, setDestination] = useState<Destination>('ship');
  /** §SPEI: método de pago elegido; solo vale `spei` mientras el servidor diga `speiAvailable`. */
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodKind>('card');
  /** §SPEI: el servidor no pudo dar las instrucciones (503 o respuesta sin `payment`): sin cobro; se ofrece reintentar o tarjeta. */
  const [speiFailed, setSpeiFailed] = useState(false);
  /** §SPEI: pedido SPEI recién creado (sin `clientSecret`): se pinta la pantalla de instrucciones. */
  const [speiOrder, setSpeiOrder] = useState<GuestCheckoutSessionResponse | null>(null);
  const [upsellOpen, setUpsellOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  /**
   * N-3 «Revisa los datos marcados arriba…»: NO es un `payError` de estado (se quedaba pintado tras corregir el
   * formulario, QA de marketing 2026-11-02). Es una bandera del intento de pago que solo se pinta mientras el
   * formulario siga inválido y se apaga sola en cuanto queda válido (ver el efecto junto a `errors`).
   */
  const [formIncompleteAttempt, setFormIncompleteAttempt] = useState(false);
  const [session, setSession] = useState<GuestCheckoutSessionResponse | null>(null);
  /** v1.68: último desenlace de la session, separado del modal (ver `CheckoutView`). */
  const [outcome, setOutcome] = useState<GuestCheckoutSessionResponse | null>(null);
  const [paymentInProgress, setPaymentInProgress] = useState<PaymentInProgress | null>(null);
  /** §AC-UX.5: error de pago por accesorios/paquete (Banner danger junto al botón). */
  const [accessoryPayError, setAccessoryPayError] = useState<string | null>(null);
  const tp = useTranslations('checkout.accessoryPayError');
  const tacc = useTranslations('checkout.accessories');
  const tsq = useTranslations('checkout.shippingQuote');
  const [paid, setPaid] = useState<GuestCheckoutSessionResponse | null>(null);
  /** Lo que llevaba la sesión cuya ventana está abierta (el carrito puede cambiar en otra pestaña). */
  const sessionAttempt = useRef<GuestAttempt | null>(null);
  const windowOpen = !!session?.stripe?.clientSecret && session.payment?.kind !== 'spei';
  useEffect(() => {
    onPaymentWindow?.(windowOpen);
  }, [windowOpen, onPaymentWindow]);
  /**
   * §CONTACTO §3.1: lo que la sesión rechazó de la dirección, ya traducido, por casilla. Se pinta bajo su campo y en
   * el aviso junto a PAGAR; se retira al tocar esa casilla. ⛔ Sin `422` geográficos (§M4-SHIP.19.25).
   */
  const [serverErrors, setServerErrors] = useState<Partial<Record<ServerField, string>>>({});
  /** Sube en cada rechazo del servidor: el aviso recibe el foco y queda a la vista (también en el teléfono). */
  const [rejectionId, setRejectionId] = useState(0);
  const rejectionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = rejectionRef.current;
    if (rejectionId === 0 || !el?.textContent) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView?.({ block: 'center' });
  }, [rejectionId]);
  /** El modo de la colonia (§43.18m.1): decide el texto del error y si municipio y estado se exigen. */
  const [geoMode, setGeoMode] = useState<NeighborhoodMode>('pending');
  const ta = useTranslations('addresses');
  const nameCopy = useNameCopy();

  /**
   * v1.68.1 (§4-R.5): el quote reconoce la reserva PROPIA solo con `retryOfCheckoutToken` + `email`.
   * El sobre (token + correo con el que se emitió) vive en sessionStorage y no es reactivo: se lee
   * al montar y tras cada session. El correo del quote es el CONFIRMADO en el formulario (§15.3) y,
   * mientras no lo haya —pestaña recargada, formulario vacío—, el guardado con el token: sin él el
   * primer quote iría sin reclamo y podaría la reserva propia. Nunca token sin correo (⇒ 400).
   */
  const [retry, setRetry] = useState<GuestRetry | null>(null);
  useEffect(() => {
    setRetry(readGuestRetry());
  }, []);
  const confirmedEmail = form.emailConfirmed ? form.email.trim().toLowerCase() : '';
  const quoteEmail = confirmedEmail || retry?.email || '';
  const quoteRetry =
    retry && quoteEmail ? { retryOfCheckoutToken: retry.token, email: quoteEmail } : undefined;
  // 💰 §AC.4: accesorios y decks del carrito v3 viajan en la cotización (⛔ sin importes; el servidor los pone).
  const accessoryLines = useMemo(() => cart.accessories.map((a) => ({ accessoryId: a.id, quantity: a.qty })), [cart.accessories]);
  const quotePulls = useMemo(
    () => cart.deckPulls.map((p) => ({ pullToken: p.token, withEnergyBundle: p.withEnergyBundle })),
    [cart.deckPulls],
  );
  // 💰 §DSC.6: el código viaja en quote y sesión. La clave lleva el código: aplicar uno cotiza con
  // `fetchQuery` sobre ESTA misma clave, así que al confirmarlo la query principal ya tiene la respuesta.
  const queryClient = useQueryClient();
  // §ENV3: cotiza el envío al capturar el CP (debounce 500 ms) y ante cada cambio de carrito. ⛔ Sin importes propios.
  const shipItems = useMemo<ShippingQuoteItemInput[]>(
    () => [
      ...cart.ids.map((inventoryItemId) => ({ inventoryItemId })),
      ...accessoryLines.map((a) => ({ accessoryId: a.accessoryId, quantity: a.quantity })),
      ...quotePulls.filter((p) => p.withEnergyBundle).map((p) => ({ pullToken: p.pullToken, withEnergyBundle: true })),
    ],
    [cart.ids, accessoryLines, quotePulls],
  );
  // §ENV3.17: el dial `ship_v3_enabled` viaja en `GET /checkout/shipping-rule`. Apagado ⇒ regla fija de hoy: sin cotización,
  // sin `shippingQuoteId` y PAGAR habilitado. Mientras la regla no llega no se cotiza ni se paga; si falla, se asume encendido
  // (el servidor manda: sin `ref` válido responde 409).
  const ruleQuery = useQuery({ queryKey: PUBLIC_SHIPPING_RULE_KEY, queryFn: getPublicShippingRule, staleTime: 60_000, retryOnMount: false });
  const ruleKnown = !ruleQuery.isPending;
  // §LAK A.2 / §SPEI B.3: las dos opciones nuevas salen SOLO de la sesión pública; sin ella (o apagadas) no se pintan.
  const pickupLak = ruleQuery.data?.pickupLak?.enabled ? ruleQuery.data.pickupLak : null;
  const speiOn = ruleQuery.data?.speiAvailable === true;
  const isPickup = destination === 'pickup';
  const useSpei = speiOn && paymentMethod === 'spei';
  // §SPEI (QA F1): si el servidor deja de ofrecer SPEI tras elegirlo, el método vuelve a tarjeta y se avisa en una línea.
  useEffect(() => {
    if (ruleQuery.data && ruleQuery.data.speiAvailable !== true && paymentMethod === 'spei') {
      setPaymentMethod('card');
      setPayError(t('paymentMethod.speiLost'));
    }
  }, [ruleQuery.data, paymentMethod, t]);
  const [quoteOff, setQuoteOff] = useState(false);
  const v3On = ruleQuery.data?.v3Enabled !== false && !quoteOff;
  const shipQuote = useShippingQuote({
    cp: form.address.postalCode,
    items: shipItems,
    enabled: destination === 'ship' && !cart.isEmpty && ruleKnown && v3On,
  });
  // M-A: 404 NOT_FOUND de shipping-quote = dial apagado aunque la regla no haya llegado ⇒ regla fija.
  useEffect(() => {
    if (shipQuote.status === 'off') setQuoteOff(true);
  }, [shipQuote.status]);
  const shippingQuoteId = destination === 'ship' && v3On ? shipQuote.quote?.quoteId : undefined;
  const [staleNoticeCents, setStaleNoticeCents] = useState<number | null>(null);
  const quoteKey = (code: string | null) =>
    ['guest-checkout-quote', cart.ids, accessoryLines, quotePulls, quoteRetry?.retryOfCheckoutToken ?? null, quoteRetry?.email ?? null, code, shippingQuoteId ?? null, isPickup] as const;
  const quoteFor = (code: string | null) => {
    const extras =
      accessoryLines.length || quotePulls.length || shippingQuoteId || isPickup
        ? {
            ...(accessoryLines.length || quotePulls.length ? { accessoryLines, deckPulls: quotePulls } : {}),
            ...(shippingQuoteId ? { shippingQuoteId } : {}),
            ...(isPickup ? { fulfillment: 'pickup_lak' as const } : {}),
          }
        : undefined;
    // I-1 / 915: sin código, la MISMA llamada de hoy (ni un argumento de más).
    return code
      ? getGuestCheckoutQuote(cart.ids, undefined, quoteRetry, extras, code)
      : getGuestCheckoutQuote(cart.ids, undefined, quoteRetry, extras);
  };
  const [codeForQuote, setCodeForQuote] = useState<string | null>(null);
  const query = useQuery({
    queryKey: quoteKey(codeForQuote),
    queryFn: () => quoteFor(codeForQuote),
    enabled: !cart.isEmpty,
    // Al aparecer el token (tras la primera session) la clave cambia: se conserva el quote anterior
    // mientras llega el nuevo para no desmontar formulario y botón en plena re-cotización.
    placeholderData: keepPreviousData,
  });
  const dsc = useDiscountCode({
    screen: 'direct_ship',
    evaluate: (code) => queryClient.fetchQuery({ queryKey: quoteKey(code), queryFn: () => quoteFor(code), gcTime: DISCOUNT_QUOTE_GC_MS }).then((r) => r.discount),
    current: query.isPlaceholderData ? undefined : query.data?.discount,
  });
  // El código confirmado entra en la clave (y con él en la sesión). Quitarlo vuelve a la cotización de hoy (I-1).
  useEffect(() => {
    setCodeForQuote(dsc.code);
  }, [dsc.code]);
  // §SPEI-PANTALLA §2: el bloqueo por transferencia vigente se quita cuando el cliente cambia cualquier dato que viaja al
  // pagar. ⛔ Fuera `shippingQuoteId`: la cotización se renueva sola y eso no es un cambio suyo.
  const speiBlockKey = JSON.stringify([
    paymentMethod,
    cart.ids,
    accessoryLines,
    quotePulls,
    destination,
    codeForQuote,
    form.email.trim(),
    toAddressPayload(form.address),
  ]);
  useEffect(() => {
    setPaymentInProgress((p) => (p?.spei ? null : p));
  }, [speiBlockKey]);

  // §MKT.H.4 v1.116 (C-F11): `begin_checkout` sale de `pay()` tras sus guardas (una vez por cotización: ids + total)
  // y `add_payment_info` al resolver la sesión (una vez por `paymentIntentId`). Con el modo `off`, no hacen nada.
  const beginCheckoutKey = useRef('');
  const paymentInfoPi = useRef('');

  /**
   * v1.21.3-quote-prune (misma mecánica que CheckoutView): las piezas muertas del
   * quote se podan del localStorage en un efecto idempotente y el aviso queda en el
   * store, que sobrevive tanto a la re-cotización como al desmonte de esta vista
   * (si TODO murió, el padre pinta EmptyState + aviso). Sin ciclo: el segundo fetch
   * trae `unavailableItems: []` y el efecto es no-op.
   */
  const unavailable = query.data?.unavailableItems;
  const quoteItems = query.data?.items;
  // PPT-28: nombres de las piezas de la última cotización buena (el carrito solo guarda ids) y piezas sin precio.
  useEffect(() => {
    if (quoteItems && !query.isPlaceholderData) rememberQuotedNames(quoteItems);
  }, [quoteItems, query.isPlaceholderData]);
  const pendingIds = pricePendingIds(query.error, cart.ids);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const armPendingFocus = usePricePendingFocus({ pendingCount: pendingIds.length, settled: !query.isFetching, headingRef: titleRef });
  const { prune, deckPulls: localPulls } = cart; // `prune` es estable (useCallback sin deps)
  const twin = useTwinHold({ quote: query.data, pulls: localPulls, refetch: query.refetch });
  const { keeper, attempts } = twin;
  const held = twin.hold.keys.size > 0;
  const heldShown = held && !creating; // §4: oculto mientras `creating`
  const heldRef = useRef<HTMLDivElement>(null);
  /** Tras un PAGAR, el aviso recibe el foco y queda a la vista (en el teléfono está lejos del botón). */
  const focusHeld = useRef(false);
  useEffect(() => {
    if (!heldShown || !focusHeld.current) return;
    focusHeld.current = false;
    heldRef.current?.focus({ preventScroll: true });
    heldRef.current?.scrollIntoView?.({ block: 'center' });
  }, [heldShown]);

  const cartIdsRef = useRef(cart.ids);
  cartIdsRef.current = cart.ids;
  useEffect(() => subscribePruned((items) => pushUnavailableNotice(items.filter((i) => cartIdsRef.current.includes(i.inventoryItemId)))), []);
  const quoteData = query.data;
  const quotedAt = query.dataUpdatedAt;
  const quoteIsPlaceholder = query.isPlaceholderData;
  useEffect(() => {
    if (!quoteData || quoteIsPlaceholder || !unavailable || unavailable.length === 0) return;
    // `API_CONTRACT_GEMELAS.md` §2: lo que apartó un pago de ESTE navegador no se poda.
    const keep = keeper(quoteData, quotedAt, localPulls);
    // v1.68.1 §4-R.5: `reservedByYou` nunca se poda (ver `CheckoutView`).
    const dead = pruneCandidates(unavailable, quoteItems).filter((u) => !keep(`piece:${u.inventoryItemId}`));
    if (dead.length === 0) return;
    pushUnavailableNotice(dead);
    announcePruned(dead); // ANTES de podar: la otra pestaña aún tiene las piezas y también lo dice
    prune(dead.map((u) => u.inventoryItemId));
    // `attempts`: la poda se reevalúa al cambiar el registro (también desde otra pestaña).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unavailable, quoteItems, prune, attempts, quotedAt, quoteIsPlaceholder, keeper]);

  /**
   * §AC-UX.5 / AC-F18 — el carrito SE CORRIGE SOLO con lo que dice el servidor, y el aviso lo cuenta. Efecto
   * idempotente (como la poda de piezas): tras corregir, la clave cambia, se re-cotiza y la respuesta nueva ya no
   * trae nada que corregir. Un `deckPull` sin paquete que se invalida se quita en silencio (no se perdió nada).
   */
  const { removeAccessory, setAccessoryQty, removeDeckPull } = cart;
  useEffect(() => {
    // Una respuesta de una clave anterior (`keepPreviousData`) no describe el carrito de ahora: sus `index` no casan.
    if (!quoteData || quoteIsPlaceholder) return;
    const keep = keeper(quoteData, quotedAt, localPulls);
    const out: AccessoryNotice[] = [];
    for (const u of quoteData.unavailableAccessories ?? []) {
      if (keep(`accessory:${u.accessoryId}`)) continue;
      if (u.reason === 'insufficient' && (u.availableQty ?? 0) > 0) {
        setAccessoryQty(u.accessoryId, u.availableQty!);
        out.push({ kind: 'insufficient', accessoryId: u.accessoryId, name: u.name, availableQty: u.availableQty! });
      } else {
        removeAccessory(u.accessoryId);
        out.push({ kind: 'removed', reason: u.reason === 'insufficient' ? 'sold_out' : u.reason, accessoryId: u.accessoryId, name: u.name });
      }
    }
    // v1.86.3 (§AC.19.4, AC-F21): cada `unavailableBundles[i].index` es la posición en los `deckPulls` que se
    // mandaron, y esos salen de `cart.deckPulls` en el mismo orden (`quotePulls`). ⛔ Sin emparejar por `deckSlug`
    // (un `invalid_token` no lo trae) ni por «el que la respuesta no nombra». El aviso lo decide el
    // `withEnergyBundle` de la respuesta: un `deckPull` sin paquete sale en silencio (no se perdió nada).
    const targets = new Map<string, { pull: (typeof localPulls)[number]; bad: UnavailableBundleDTO }>();
    for (const b of quoteData.unavailableBundles ?? []) {
      if (b.reason === 'duplicate') continue; // el carrito ya es único por deck; quitar por slug borraría el bueno
      const local = localPulls[b.index];
      if (!local || targets.has(local.slug) || keep(`bundle:${local.slug}`)) continue;
      targets.set(local.slug, { pull: local, bad: b });
    }
    for (const { pull, bad: b } of targets.values()) {
      removeDeckPull(pull.slug);
      if (b.withEnergyBundle && b.reason !== 'duplicate') {
        out.push({ kind: 'bundle', reason: b.reason, slug: pull.slug, deckName: pull.deckName ?? null });
      }
    }
    pushAccessoryNotices(out);
    // `localPulls` se lee al llegar la respuesta; no debe re-disparar la corrección por sí solo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteData, quoteIsPlaceholder, removeAccessory, setAccessoryQty, removeDeckPull, attempts, quotedAt, keeper]);

  // §AC-UX.7: «El envío cambió a {amount}…» entre dos cotizaciones; se borra en la siguiente sin cambio.
  const prevShipping = useRef<number | undefined>(undefined);
  /** §DSC-UX.2: un cambio de envío causado por aplicar/quitar un código NO lleva aviso extra (se ve en el desglose y T9). */
  const prevShippingCode = useRef<string | null>(null);
  const [shippingChangedTo, setShippingChangedTo] = useState<number | null>(null);
  useEffect(() => {
    const fee = quoteData?.breakdown.shippingFeeCents;
    if (fee === undefined) return;
    // §ENV3: con cotización por CP el envío cambia por el CP, no por el tamaño de la caja: la línea de envío ya lo dice.
    if (shippingQuoteId) {
      prevShipping.current = fee;
      setShippingChangedTo(null);
      return;
    }
    const codeChanged = prevShippingCode.current !== codeForQuote;
    prevShippingCode.current = codeForQuote;
    if (codeChanged) setShippingChangedTo(null);
    else if (prevShipping.current !== undefined && prevShipping.current !== fee) setShippingChangedTo(fee);
    else if (prevShipping.current === fee) setShippingChangedTo(null);
    prevShipping.current = fee;
    // `codeForQuote` se lee junto con la respuesta; no debe re-disparar el efecto por sí solo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteData]);

  // `API_CONTRACT_GEMELAS.md` §2: con algo retenido la cotización está incompleta; su envío no es un «cambió a» (ni MX$0.00).
  useEffect(() => {
    if (!held) return;
    setShippingChangedTo(null);
    prevShipping.current = undefined;
  }, [held, quoteData]);

  // §ENV3: el aviso de «cotización cambió» vive hasta que el cliente cambia el CP o el carrito.
  useEffect(() => {
    setStaleNoticeCents(null);
  }, [form.address.postalCode, shipItems]);

  // §DSC-UX.2: al aplicar o quitar un código, TOTAL y PAGAR vuelven a la cotización hasta que exista una sesión nueva.
  const lastCode = useRef<string | null>(null);
  useEffect(() => {
    if (lastCode.current === dsc.code) return;
    lastCode.current = dsc.code;
    setOutcome(null);
  }, [dsc.code]);

  const own = query.data?.ownReservation ?? null;
  const notice: CheckoutRetryOutcome | null =
    outcome ??
    (own
      ? { orderId: own.orderId, orderNumber: own.orderNumber, reservedUntil: own.reservedUntil, own: { expired: own.expired, spei: own.paymentMethod === 'spei' } }
      : null);

  const errors: GuestErrors = useMemo(() => validateGuestForm(form, geoMode), [form, geoMode]);
  const formHasErrors = Object.keys(errors).length > 0;
  // Formulario corregido ⇒ el aviso N-3 se apaga y no vuelve a encenderse hasta el siguiente clic en «Pagar».
  useEffect(() => {
    if (!formHasErrors) setFormIncompleteAttempt(false);
  }, [formHasErrors]);
  const formIncompleteMessage =
    formIncompleteAttempt && formHasErrors ? (isPickup ? t('pickupLak.formIncomplete') : t('guest.formIncomplete')) : null;
  // `shippingFeeLabel` sale SIEMPRE del `breakdown` de envío directo (la tarifa REAL): alimenta
  // el hint del radio «envío {amount}» y el upsell «te ahorras {amount}» — es cuánto se ahorra
  // el invitado al NO enviar, NO un dato del desglose de bóveda (N-12).
  const shippingFeeCents = query.data?.breakdown.shippingFeeCents;
  const shippingFeeLabel =
    shippingFeeCents != null ? formatMoneyCents(shippingFeeCents, locale) : undefined;

  // v1.21.4-dual-breakdown (N-12): el resumen conmuta según el destino elegido, SIN refetch —
  // ambos desgloses vienen en la misma respuesta del quote. Bóveda ⇒ `vaultBreakdown` (sin
  // envío); envío directo ⇒ `breakdown`. El total del botón «Pagar» y el `amountLabel` del
  // modal usan ESTE desglose para no contradecir el resumen. (Fallback defensivo al `breakdown`
  // por si un productor/mock parcial omitiera `vaultBreakdown`; el contrato lo garantiza.)
  const activeBreakdown = query.data
    ? destination === 'vault'
      ? query.data.vaultBreakdown ?? query.data.breakdown
      : query.data.breakdown
    : undefined;

  // Pantalla de confirmación: se pinta desde el estado de la transacción recién
  // completada, nunca desde una URL con id adivinable (§15.5).
  if (speiOrder?.payment) {
    return (
      <GuestSpeiScreen
        orderNumber={speiOrder.orderNumber}
        email={form.email.trim()}
        payment={speiOrder.payment}
        pickup={speiOrder.fulfillment === 'pickup_lak' ? pickupLak : null}
        trackToken={speiOrder.checkoutToken}
      />
    );
  }
  if (paid) {
    return (
      <GuestOrderConfirmation
        orderNumber={paid.orderNumber}
        orderId={paid.orderId}
        email={form.email.trim()}
        phone={form.address.phone}
        buyerName={{ firstName: form.address.recipientFirstName, lastName: form.address.recipientLastName }}
        pickup={paid.fulfillment === 'pickup_lak' ? pickupLak : null}
      />
    );
  }

  function patchForm(patch: Partial<GuestFormState>) {
    setForm((f) => ({ ...f, ...patch }));
  }
  function patchAddress(patch: Partial<GuestAddressInput>) {
    setForm((f) => ({ ...f, address: { ...f.address, ...patch } }));
    // Tocar un campo retira su error del servidor; el CP rellena colonia, municipio y estado, así que retira los cuatro.
    const stale = (Object.keys(serverErrors) as ServerField[]).filter(
      (f) =>
        (patch[f] !== undefined && patch[f] !== form.address[f]) ||
        (patch.postalCode !== undefined && patch.postalCode !== form.address.postalCode && ['neighborhood', 'city', 'state'].includes(f)),
    );
    if (stale.length) {
      setServerErrors((cur) => {
        const next = { ...cur };
        for (const f of stale) delete next[f];
        return next;
      });
    }
  }

  /** Lleva el foco a la casilla (motivo junto a PAGAR ⇒ campo que falta). Municipio/estado sin casilla ⇒ el CP. */
  function focusField(field: GuestField) {
    const byId = (f: GuestField) => document.getElementById(FIELD_ID[f]) as HTMLInputElement | null;
    let el = byId(field) ?? byId('postalCode');
    // La casilla de confirmar correo está apagada sin correo: se va al correo.
    if (el?.disabled) el = byId('email');
    el?.focus();
    el?.scrollIntoView?.({ block: 'center' });
  }

  function fieldLabel(field: ServerField): string {
    if (field === 'recipientFirstName') return nameCopy.firstName;
    if (field === 'recipientLastName') return nameCopy.lastName;
    if (field === 'references' && isPickup) return ta('pickup.references');
    return ta(field);
  }

  function serverFieldMessage({ field, reason, max }: ServerRejectedField): string {
    if (field === 'recipientFirstName' || field === 'recipientLastName') {
      return nameErrorText(nameCopy, field === 'recipientFirstName' ? 'firstName' : 'lastName', reason ?? 'bad_chars');
    }
    if (field === 'phone') return ta('guestPhoneInvalid');
    if (field === 'postalCode') return ta('postalCodeInvalid');
    if (max !== undefined && (field === 'neighborhood' || field === 'city' || field === 'state')) return ta('geo.tooLong', { max });
    if (field === 'neighborhood') return ta('geo.neighborhoodRequired');
    if (field === 'city') return ta('geo.cityRequired');
    if (field === 'state') return ta('geo.stateRequired');
    return t('guest.serverFieldInvalid');
  }

  function chooseDestination(next: Destination) {
    setDestination(next);
    // Criterio 48: elegir bóveda NO es un error — despliega el upsell in situ.
    setUpsellOpen(next === 'vault');
    setPayError(null);
    setFormIncompleteAttempt(false);
  }

  /** N1: la salida del bloqueo por bóveda, desde la barra o la nota del resumen: vuelve a envío y deja el foco ahí. */
  function backToShip() {
    chooseDestination('ship');
    shipButtonRef.current?.focus();
  }

  // `API_CONTRACT_GEMELAS.md` §2/§4: algo retenido ⇒ aviso y PAGAR apagado; sin nada cobrable, sin total.
  const nothingChargeable =
    held && !!query.data && query.data.items.length + (query.data.accessoryLines?.length ?? 0) + (query.data.energyBundles?.length ?? 0) === 0;
  const heldTime = twin.hold.latest?.reservedUntil ? formatReservationTime(twin.hold.latest.expiresAt, locale) : '';
  /** Bloqueos de PAGO que son CONDICIONES (no errores de campo): §15.4 y §15.9. */
  const vaultBlocked = upsellOpen || destination === 'vault';
  const payBlockedReason: string | null = held
    ? null // el motivo es el aviso de «retenido», que va aparte (no cabe en la barra móvil)
    : vaultBlocked
    ? t('guest.payBlocked.vault')
    : errors.emailConfirmed
      ? t('guest.payBlocked.email')
      : null;
  // El motivo junto a PAGAR apagado lleva a lo que falta (la bóveda, a envío; el correo, a su casilla).
  const payBlockedAction = held
    ? undefined
    : vaultBlocked
    ? { label: t('guest.payBlocked.vaultAction'), onClick: () => backToShip() }
    : errors.emailConfirmed
      ? { label: t('guest.payBlocked.emailAction'), onClick: () => focusField('emailConfirmed') }
      : undefined;
  const firstMissing = FIELD_ORDER.find((f) => errors[f]);
  const rejectedList = FIELD_ORDER.filter((f): f is ServerField => f in serverErrors);

  async function pay() {
    if (payInFlight.current || held) return;
    focusHeld.current = true;
    setSubmitAttempted(true);
    setSubmitAttemptId((n) => n + 1);
    setPayError(null);
    setServerErrors({});
    setSpeiFailed(false);
    setFormIncompleteAttempt(false);
    if (destination === 'vault') {
      setUpsellOpen(true);
      return;
    }
    // N-3: el botón ya no se queda mudo. Si faltan datos del formulario (p. ej. teléfono
    // inválido) los campos marcan su error arriba, PERO además avisamos junto al botón para
    // que no parezca que "no hace nada".
    if (formHasErrors) {
      setFormIncompleteAttempt(true);
      return;
    }
    // C-F11: pasó las guardas locales (en vuelo, destino, formulario) ⇒ `begin_checkout` ANTES de pedir la sesión.
    const quote = query.isPlaceholderData ? undefined : query.data;
    if (quote) {
      const key = `${quote.items.map((i) => i.inventoryItemId).join(',')}:${quote.breakdown.totalCents}`;
      if (key !== beginCheckoutKey.current) {
        beginCheckoutKey.current = key;
        trackBeginCheckout(quote.breakdown, quote.items);
      }
    }

    payInFlight.current = true;
    setCreating(true);
    setPaymentInProgress(null);
    setAccessoryPayError(null);
    let sentBundlePulls: typeof cart.deckPulls = [];
    let attempt: GuestAttempt | null = null;
    try {
      // §4-R.3: el token del intento anterior (si sigue vivo) es el reclamo de la reserva propia.
      const retryOfCheckoutToken = readGuestRetryToken() ?? undefined;
      // v1.86.3 (§AC.19.4): el `index` de un `422 ENERGY_BUNDLE_INVALID` es la posición en ESTA lista (solo los que
      // llevan paquete), no en el carrito: se guarda para traducirlo.
      sentBundlePulls = cart.deckPulls.filter((p) => p.withEnergyBundle);
      const sessionPulls = sentBundlePulls.map((p) => ({ pullToken: p.token, withEnergyBundle: true }));
      // `API_CONTRACT_GEMELAS.md` §2: el intento se anota ANTES de pedir la sesión (otra pestaña no debe podar).
      attempt = startGuestAttempt({
        inventoryItemIds: cart.ids,
        accessoryIds: accessoryLines.map((a) => a.accessoryId),
        deckSlugs: sentBundlePulls.map((p) => p.slug),
      });
      const res = await createGuestCheckoutSession({
        inventoryItemIds: cart.ids,
        email: form.email.trim(),
        // §CONTACTO §3.1: la dirección (con nombre y celular) viaja SIEMPRE; con `pickup_lak` no se cotiza ni se cobra envío.
        shippingAddress: toAddressPayload(form.address),
        ...(isPickup ? { fulfillment: 'pickup_lak' as const } : {}),
        ...(useSpei ? { paymentMethod: 'spei' as const } : {}),
        locale,
        acceptedTerms: true,
        fulfillmentMode: 'direct_ship',
        ...(shippingQuoteId ? { shippingQuoteId } : {}),
        ...(retryOfCheckoutToken ? { retryOfCheckoutToken } : {}),
        // 💰 §AC.4: ⛔ sin importes. Con `withEnergyBundle:false` la sesión no valida nada: solo van los paquetes.
        ...(accessoryLines.length ? { accessoryLines } : {}),
        ...(sessionPulls.length ? { deckPulls: sessionPulls } : {}),
        // 💰 §DSC.6: el código confirmado; sin él la llave no viaja (I-1).
        ...(dsc.code ? { discountCode: dsc.code } : {}),
      });
      // El token recién emitido (también en el `200` de reuso) sustituye al anterior: es la
      // llave del reintento siguiente, con su propio vencimiento.
      reserveGuestAttempt(attempt, res.reservedUntil);
      sessionAttempt.current = attempt;
      const emailUsed = form.email.trim().toLowerCase();
      saveGuestRetryToken(res.checkoutToken, res.checkoutTokenExpiresAt, emailUsed);
      setRetry({ token: res.checkoutToken, email: emailUsed });
      setOutcome(res);
      if (res.payment?.kind === 'spei') {
        // §SPEI: sin `clientSecret` no hay modal de Stripe; el pedido queda reservado esperando la transferencia.
        clearGuestRetryToken();
        setRetry(null);
        onPaid();
        cart.clear();
        dropGuestAttemptsFor(attempt); // después de vaciar: otra pestaña no debe leer «se quitaron»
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
      setSession(res);
      // C-F11: el modal de Stripe se abre ⇒ `add_payment_info` una vez por PI (el reuso §4-R no repite).
      if (res.stripe?.clientSecret && res.stripe.paymentIntentId !== paymentInfoPi.current) {
        paymentInfoPi.current = res.stripe.paymentIntentId;
        trackAddPaymentInfo(res.breakdown, (query.data ?? quote)?.items);
      }
    } catch (e) {
      // §2: rechazo del servidor (4xx, 503) ⇒ fuera SOLO la entrada propia, antes de recotizar. Sin respuesta o `500`, se queda.
      const refused = e instanceof ApiClientError && ((e.status >= 400 && e.status < 500) || e.status === 503);
      if (attempt && refused) dropGuestAttempt(attempt);
      const rejected = e instanceof ApiClientError ? serverRejectedFields(e.code, e.details) : [];
      // 💰 §DSC.6 / C12: `422 DISCOUNT_CODE_*` o `429` ⇒ la sesión no creó nada y NO se cobró. El código se quita con
      // aviso, la clave cambia y la cotización nueva pinta el total sin código antes de volver a pulsar.
      if (dsc.handleSessionError(e)) {
        // nada más: el aviso vive en el renglón y la re-cotización es automática.
      } else if (e instanceof ApiClientError && e.code === SHIPPING_QUOTE_STALE) {
        // §ENV3.7: 409 sin cobro. El formulario NO se toca; se adopta la cotización nueva (o se pide otra), el desglose
        // se re-cotiza solo con su `quoteId` y el cliente reconfirma viendo el importe nuevo.
        const fresh = newQuoteFromStale(e.details);
        if (fresh) {
          shipQuote.adopt(fresh);
          setStaleNoticeCents(fresh.shippingFeeCents);
        } else {
          shipQuote.retry();
          setStaleNoticeCents(null);
          setPayError(getMessage(e));
        }
        setOutcome(null);
      } else if (e instanceof ApiClientError && e.code === 'VAULT_REQUIRES_ACCOUNT') {
        // 422 VAULT_REQUIRES_ACCOUNT (details.upsell) NUNCA se pinta como error: es la
        // señal del upsell de bóveda (contrato §4-G.2, criterio 48).
        setDestination('vault');
        setUpsellOpen(true);
      } else if (rejected.length > 0) {
        // §CONTACTO §3.1: cada rechazo bajo su casilla y en el aviso junto a PAGAR (con `details.max`, la cota la da
        // el servidor, §43.18m.7). La sesión valida ANTES de crear nada: cero órdenes, cero cobros.
        setServerErrors(Object.fromEntries(rejected.map((r) => [r.field, serverFieldMessage(r)])));
        setRejectionId((n) => n + 1);
      } else if (e instanceof ApiClientError && (e.code === 'PICKUP_DISABLED' || e.code === 'SPEI_UNAVAILABLE' || e.code === 'SPEI_PENDING_LIMIT' || e.code === 'AMOUNT_TOO_LOW')) {
        // §LAK/§SPEI: 409/400 sin cobro. El interruptor pudo apagarse entre la sesión pública y el pago: se refresca y se explica.
        void ruleQuery.refetch();
        if (e.code === 'PICKUP_DISABLED') setDestination('ship');
        if (e.code === 'SPEI_UNAVAILABLE') setPaymentMethod('card');
        setRejectionId((n) => n + 1);
        setPayError(
          e.code === 'PICKUP_DISABLED'
            ? t('pickupLak.disabledError')
            : e.code === 'SPEI_UNAVAILABLE'
              ? t('paymentMethod.unavailable')
              : e.code === 'SPEI_PENDING_LIMIT'
                ? t('paymentMethod.pendingLimit')
                : t('paymentMethod.tooLow'),
        );
      } else if (e instanceof ApiClientError && e.code === 'SPEI_INSTRUCTIONS_UNAVAILABLE') {
        // §SPEI: 503 sin cobro y sin pedido pagable; mensaje propio y salida a tarjeta.
        setOutcome(null);
        setSpeiFailed(true);
        setPayError(t('paymentMethod.instructionsUnavailable'));
        setRejectionId((n) => n + 1);
      } else if (e instanceof ApiClientError && e.code === 'ORDER_SUPERSEDED') {
        // §BOVEDA-COBRADA R1: el intento ya no es el vigente; sin `clientSecret`. Se re-cotiza y el carrito no se toca.
        setPayError(getMessage(e));
        shipQuote.retry();
        setOutcome(null);
      } else if (e instanceof ApiClientError && e.code === 'PAYMENT_IN_PROGRESS') {
        // §4-R.2/.3: el PI del intento anterior ya está en curso o cobrado ⇒ no se abre otro. El
        // invitado no tiene `/orders/:id`: el bloqueo explica y ofrece reintentar en un momento.
        setPaymentInProgress(paymentInProgressOf(e.details));
      } else if (
        e instanceof ApiClientError &&
        (e.code === 'ACCESSORY_UNAVAILABLE' || e.code === 'ACCESSORY_INSUFFICIENT_STOCK' || e.code === 'ENERGY_BUNDLE_INVALID')
      ) {
        // 💰 §AC.4 / §AC-UX.5: la sesión valida ANTES de crear nada ⇒ «No se cobró nada» es verdad. El carrito se
        // corrige y la clave nueva re-cotiza sola.
        if (heldByThisBrowser(e, sentBundlePulls)) {
          // Lo apartó un pago de este navegador: ni se corrige el carrito ni «no se pudo»; la cotización lo dice.
          await query.refetch();
        } else {
          setAccessoryPayError(accessoryPayErrorOf(e, sentBundlePulls));
          setRejectionId((n) => n + 1);
        }
      } else if (
        e instanceof ApiClientError &&
        (e.code === 'ITEM_UNAVAILABLE' || e.code === 'NOT_FOUND')
      ) {
        // v1.21.3-F2 — carrera "pieza vendida ENTRE el quote y el pago": la session
        // sigue estricta (anti double-sell, contrato §4-G.2), así que aquí se
        // RE-COTIZA. El quote nuevo trae la pieza en `unavailableItems` y la
        // maquinaria existente (efecto de poda + UnavailableItemsNotice) poda el
        // carrito y avisa sola: el banner ES el aviso, no se pinta además el mensaje
        // genérico junto al botón (evitaría un doble mensaje contradictorio).
        // Respaldo: si la re-cotización MISMA falla, sí se muestra el mensaje.
        const requote = await query.refetch();
        if (requote.error) setPayError(getMessage(e));
      } else if (e instanceof ApiClientError && (e.code === 'VALIDATION_ERROR' || e.code === 'ADDRESS_NOT_MX')) {
        setPayError(t('guest.rejectedGeneric', { message: getMessage(e) }));
        setRejectionId((n) => n + 1);
      } else {
        setPayError(getMessage(e));
        setRejectionId((n) => n + 1);
      }
    } finally {
      payInFlight.current = false;
      setCreating(false);
    }
  }

  /**
   * §AC-UX.7 / AC-F8: con accesorios o paquetes, el panel de bóveda avisa qué NO va a la bóveda. `{n}` cuenta
   * unidades (+1 por paquete); `{amount}` es la suma de importes YA calculados por el servidor (⛔ sin precio propio).
   */
  function vaultNoticeFor(q: GuestCheckoutQuoteResponse) {
    if (!q.vaultExcludesAccessories) return undefined;
    const lines = q.accessoryLines ?? [];
    const bundles = q.energyBundles ?? [];
    const n = lines.reduce((acc, l) => acc + l.quantity, 0) + bundles.length;
    const amount = lines.reduce((acc, l) => acc + l.lineTotalCents, 0) + bundles.reduce((acc, b) => acc + b.priceCents, 0);
    return (
      <div className="mt-4 border-t border-border pt-4">
        <p className="eyebrow">{tacc('vaultEyebrow')}</p>
        <p className="mt-2 text-sm leading-relaxed text-text">{tacc('vaultNotice', { n, amount: formatMoneyCents(amount, locale) })}</p>
      </div>
    );
  }

  /** §2: ¿la falta de existencias que rechazó la sesión es de algo anotado en otro intento de este navegador? */
  function heldByThisBrowser(e: ApiClientError, sentBundlePulls: typeof cart.deckPulls): boolean {
    const d = e.details ?? {};
    const others = readGuestAttempts();
    const bundleHeld = (slug: string | undefined) => !!slug && others.some((a) => a.deckSlugs.includes(slug));
    if (e.code === 'ENERGY_BUNDLE_INVALID') {
      const byIndex = typeof d.index === 'number' ? sentBundlePulls[d.index]?.slug : undefined;
      const slug = byIndex ?? (typeof d.deckSlug === 'string' ? d.deckSlug : undefined);
      if (d.reason === 'insufficient_stock') return bundleHeld(slug);
      // Las cartas del deck apartadas por otro intento de este navegador (ver `twinHoldOf`).
      return d.reason === 'deck_incomplete' && !!slug && others.some((a) => a.deckSlugs.includes(slug) && a.inventoryItemIds.some((id) => cart.ids.includes(id)));
    }
    if (e.code !== 'ACCESSORY_INSUFFICIENT_STOCK' || typeof d.accessoryId !== 'string') return false;
    const id = d.accessoryId;
    if (others.some((a) => a.accessoryIds.includes(id))) return true;
    const owner = (query.data?.energyBundles ?? []).find((b) => b.energies.some((x) => x.accessoryId === id));
    return bundleHeld(owner?.deckSlug);
  }

  /** §AC-UX.5 «Errores al pagar»: corrige el carrito y devuelve el texto (⛔ sin cifras propias). */
  function accessoryPayErrorOf(e: ApiClientError, sentBundlePulls: typeof cart.deckPulls): string {
    const d = e.details ?? {};
    const accessoryId = typeof d.accessoryId === 'string' ? d.accessoryId : null;
    // v1.86.3 (§AC.19.4): `index` manda (con `invalid_token` el `deckSlug` es null); `deckSlug` es el respaldo de un
    // servidor anterior sin `index`.
    const byIndex = typeof d.index === 'number' ? sentBundlePulls[d.index] : undefined;
    const deckSlug = byIndex?.slug ?? (typeof d.deckSlug === 'string' ? d.deckSlug : null);
    const lines = query.data?.accessoryLines ?? [];
    const bundles = query.data?.energyBundles ?? [];
    const bundleError = (slug: string | null) => {
      const pull = slug ? cart.deckPulls.find((p) => p.slug === slug) : undefined;
      const deck = pull?.deckName ?? bundles.find((b) => b.deckSlug === slug)?.deckName ?? null;
      if (slug) cart.removeDeckPull(slug);
      return deck ? tp('bundle', { deck }) : tp('bundleNoName');
    };
    if (e.code === 'ENERGY_BUNDLE_INVALID') return bundleError(deckSlug);
    if (e.code === 'ACCESSORY_UNAVAILABLE') {
      if (accessoryId) cart.removeAccessory(accessoryId);
      return tp('unavailable');
    }
    // ACCESSORY_INSUFFICIENT_STOCK: ¿renglón suelto o componente de un paquete?
    const line = accessoryId ? lines.find((l) => l.accessoryId === accessoryId) : undefined;
    if (!line && accessoryId) {
      const owner = bundles.find((b) => b.energies.some((x) => x.accessoryId === accessoryId));
      if (owner) return bundleError(owner.deckSlug);
    }
    const n = typeof d.availableQty === 'number' ? d.availableQty : 0;
    const name = line?.name ?? null;
    if (n > 0) {
      if (accessoryId) cart.setAccessoryQty(accessoryId, n);
      return name ? tp('insufficient', { name, n }) : tp('insufficientNoName', { n });
    }
    if (accessoryId) cart.removeAccessory(accessoryId);
    return name ? tp('soldOut', { name }) : tp('soldOutNoName');
  }

  function onConfirmed(status?: 'succeeded' | 'processing') {
    // El pago quedó autorizado; el backend lo asienta por webhook (payment_intent.succeeded)
    // y ahí manda el correo con el enlace de seguimiento (criterio 49).
    const created = session;
    setSession(null);
    setOutcome(null);
    // Pedido pagado: ya no hay reserva que reintentar; el token de reintento se retira.
    clearGuestRetryToken();
    setRetry(null);
    onPaid();
    cart.clear();
    if (sessionAttempt.current) dropGuestAttemptsFor(sessionAttempt.current); // después de vaciar (ver SPEI)
    setPaid(created);
    // §MKT.H.4: `purchase` del navegador solo con `succeeded` sin redirección (id `p_<Order.id>`).
    // ⛔ AL FINAL, después de todo el estado de dinero (TL R1): la medición nunca va delante del cobro.
    if (status === 'succeeded' && created) trackPurchase(created.orderId, created.breakdown, query.data?.items);
  }

  const data = query.data;
  // 💰 F-SP-5 (AC-F9): el importe del botón es el de la SESIÓN; sin sesión, sin importe.
  const payLabel = creating
    ? t('preparing')
    : outcome && !held
      ? t('pay', { amount: formatMoneyCents(outcome.breakdown.totalCents, locale) })
      : useSpei
        ? t('paymentMethod.speiPay')
        : t('payNoAmount');
  // §ENV3.3: PAGAR espera la cotización vigente Y el desglose hecho con ella (el total mostrado = el cobrado). Con el
  // formulario incompleto no se deshabilita: el botón sigue explicando qué falta (N-3).
  const shipPending =
    destination === 'ship' && !formHasErrors && (!ruleKnown || (v3On && shipQuote.status !== 'ready') || (shippingQuoteId != null && query.isPlaceholderData));
  const payDisabled = held || !!payBlockedReason || !!paymentInProgress || shipPending;

  // §DSC-UX.2: el descuento solo se pinta con envío a domicilio (el desglose de bóveda es el de hoy).
  const shownDiscount = destination !== 'vault' ? dsc.applied : null;
  // T3a (CHK-MOVIL.4): importes del quote, ⛔ nunca del front. Con envío 0, la variante «envío gratis».
  // C11 (§DSC-UX.2): con un descuento de mercancía, la línea 1 lo dice; con un código de envío gratis se queda T3a.
  // Forma CORTA «Con descuento −MX$X» (el respaldo que §DSC-UX.2 prevé): la larga midió 123 px de barra a 360 con un
  // código de 20 caracteres e importes de 5 cifras (DL3, `e2e/discount-codes.spec.ts`, 2026-10-25); el tope es 120.
  const barLine = activeBreakdown && shownDiscount && shownDiscount.kind !== 'free_shipping'
    ? t('discount.barShort', { amount: formatMoneyCents(shownDiscount.discountCents, locale) })
    : activeBreakdown && isPickup
    ? t('pickupLak.bar')
    : activeBreakdown
    ? activeBreakdown.shippingFeeCents === 0
      ? t('bar.includesShippingFree')
      : t('bar.includesShipping', {
          shipping: formatMoneyCents(activeBreakdown.shippingFeeCents ?? 0, locale),
        })
    : '';
  // T9: con CUALQUIER clase (dueño 2026-10-25, `HECHOS.md` «Envío gratis desde MX$4,000 para CUALQUIER pedido») y
  // solo si falta algo; el número es el del backend (ENV-F1). `null` no pinta T9 —caja grande (contrato v1.109.5,
  // `boxFeeApplies`) o un servidor que mande null (fuera de contrato)—: la falta nunca se calcula aquí.
  const remaining = data?.shippingRule?.kind != null ? data.shippingRule.freeShippingRemainingCents : null;

  const breakdownNode = data && !nothingChargeable ? (
    <>
      {destination === 'ship' && v3On && ruleKnown && <ShippingQuoteLine
          state={shipQuote}
          className="mb-3"
          chargedCents={
            shownDiscount && shownDiscount.kind !== 'free_shipping' && !query.isPlaceholderData ? data.breakdown.shippingFeeCents : undefined
          }
        />}
      {destination === 'ship' && v3On && staleNoticeCents !== null && (
        <Banner variant="warning" role="status" className="mb-3">
          {tsq('changed', { amount: formatMoneyCents(staleNoticeCents, locale) })}
        </Banner>
      )}
      <AmountBreakdown
        breakdown={activeBreakdown ?? data.breakdown}
        variant="purchase"
        productsSubtotal={(data.accessoryLines?.length ?? 0) + (data.energyBundles?.length ?? 0) > 0}
        // §AC-UX.7: ⛔ ni `label` ni `code` ni `review` de la caja: solo que el envío sale de su tamaño.
        shippingNote={data.shippingBox && !isPickup ? tacc('boxHint') : undefined}
        shippingLabel={isPickup ? t('pickupLak.breakdownLabel') : undefined}
        discount={shownDiscount}
      />
    </>
  ) : null;

  // Desenlaces de pago, accesorios y reintento: en el `aside` (lg+) o en flujo sobre las notas legales (<lg).
  const notices = (
    <>
      <div role="status" aria-live="polite" className="text-xs text-muted">
        {shippingChangedTo !== null && tacc('shippingChanged', { amount: formatMoneyCents(shippingChangedTo, locale) })}
      </div>
      {/* §CONTACTO: el aviso del rechazo (foco y a la vista). Con casillas rechazadas, cada una es un salto. */}
      <div ref={rejectionRef} tabIndex={-1} data-testid="pay-rejection" className="outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
        {rejectedList.length > 0 && (
          <div role="alert" className="mt-6 border-l-2 border-accent py-1 pl-4">
            <p className="font-mono text-xs text-accent">{t('guest.rejected')}</p>
            <ul className="mt-1 flex flex-col">
              {rejectedList.map((field) => (
                <li key={field}>
                  <button type="button" onClick={() => focusField(field)} className="min-h-[44px] text-left text-sm text-text underline underline-offset-4 [overflow-wrap:anywhere] hover:text-accent">
                    {fieldLabel(field)}: {serverErrors[field]}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {payError && !held && (
          <p role="alert" className="mt-6 font-mono text-xs text-accent [overflow-wrap:anywhere]">
            {payError}
          </p>
        )}
        {accessoryPayError && !held && (
          <Banner variant="danger" role="alert" className="mt-6">
            {accessoryPayError}
          </Banner>
        )}
      </div>
      {!payError && !held && formIncompleteMessage && (
        <p role="alert" className="mt-6 font-mono text-xs text-accent [overflow-wrap:anywhere]">
          {firstMissing ? (
            <button type="button" onClick={() => focusField(firstMissing)} className="min-h-[44px] text-left underline underline-offset-4">
              {formIncompleteMessage}
            </button>
          ) : (
            formIncompleteMessage
          )}
        </p>
      )}
      {speiFailed && payError && !held && (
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
      {/* v1.68: reuso / sustitución / cuenta atrás de la reserva (§4-R.3). */}
      {/* SP-20: con el aviso del 409 de transferencia visible no se apila el de la reserva propia (mismo enlace). */}
      <CheckoutRetryNotice guest outcome={held || (paymentInProgress?.spei && notice?.own?.spei) ? null : notice} className="mt-6" />
      {paymentInProgress && (
        <PaymentInProgressNotice
          guest
          orderNumber={paymentInProgress.orderNumber}
          spei={paymentInProgress.spei}
          retrying={creating}
          onRetry={pay}
          className="mt-6"
        />
      )}
    </>
  );

  return (
    <div style={isDesktop ? undefined : { paddingBottom: 'calc(var(--sticky-bottom-h, 0px) + 16px)' }}>
      <div className="gutter pb-7 pt-10 lg:pt-[46px]">
        <h1 ref={titleRef} tabIndex={-1} className="font-serif text-[30px] leading-[1.1] text-text outline-none lg:text-[40px]">{t('title')}</h1>
        {/* MKT-CONV.4 (B2, criterio 945): franja de confianza bajo el título, sin scroll; nunca en la barra de PAGAR. */}
        <TrustStrip className="mt-1" payment={useSpei ? 'spei' : 'card'} pickup={isPickup} />
      </div>

      {/* Aviso informativo de poda (v1.21.3), FUERA de QueryState: sobrevive al estado
          de carga de la re-cotización que la propia poda dispara. */}
      <UnavailableItemsNotice className="gutter mb-6 max-w-[680px]" />
      <AccessoryCartNotices className="gutter mb-6 max-w-[680px]" />
      {/* `API_CONTRACT_GEMELAS.md` §4: por qué no se puede pagar aquí. PAGAR lo referencia (`aria-describedby`). */}
      {heldShown && (
        <div
          ref={heldRef}
          id={HELD_ID}
          tabIndex={-1}
          data-testid="twin-held"
          className="gutter mb-6 max-w-[680px] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
        >
          <Banner variant="warning" role="status">
            {heldTime ? t('twin.held', { time: heldTime }) : t('twin.heldNoTime')}
          </Banner>
        </div>
      )}

      {pendingIds.length > 0 && <PricePendingNotice ids={pendingIds} onRemove={(id) => { armPendingFocus(); cart.remove(id); }} className="gutter mb-6 max-w-[680px]" />}
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError && pendingIds.length === 0}
        error={query.error}
        onRetry={() => query.refetch()}
      >
        {data && (
          // CHK-MOVIL.1: una pista `minmax(0,1fr)` en <lg (antes, la implícita `auto` crecía al mínimo del hijo
          // más ancho: 439 px a 390, medido); los 420 px del resumen solo desde `lg`. Hijos directos `min-w-0`.
          <div className="grid grid-cols-[minmax(0,1fr)] border-t border-border lg:grid-cols-[minmax(0,1fr)_420px]">
            <div className="gutter min-w-0 border-b border-border pb-14 pt-4 lg:border-b-0 lg:border-r">
              {/* Líneas (2 + «Ver {n} más») y lo ya añadido: el motivo de la compra no desaparece. */}
              <CheckoutLines items={data.items} onRemove={(id) => cart.remove(id)} />

              {/* 💰 §AC-UX.5: accesorios y paquetes después de cartas y sellado; cifras de la cotización. */}
              <AccessoryCartLines
                lines={data.accessoryLines ?? []}
                bundles={data.energyBundles ?? []}
                qtyOf={(id) => cart.accessories.find((a) => a.id === id)?.qty}
                onQty={(id, q) => cart.setAccessoryQty(id, q)}
                onRemove={(id) => cart.removeAccessory(id)}
                onRemoveBundle={(slug) => cart.setBundle(slug, false)}
              />

              {/* T4 (CHK-MOVIL.2.1): las otras dos vías del criterio 46, a un toque, inline y sin perder nada. */}
              <div className="mt-2 border-t border-border pt-1">
                <p className="text-sm leading-relaxed text-muted">
                  {t.rich('entryLine', {
                    login: (chunks) => (
                      <button
                        type="button"
                        aria-expanded={authPanel === 'login'}
                        aria-controls="identity-panel"
                        onClick={() => setAuthPanel(authPanel === 'login' ? 'none' : 'login')}
                        className="inline-flex min-h-[44px] items-center text-text underline underline-offset-4 hover:text-accent"
                      >
                        {chunks}
                      </button>
                    ),
                    register: (chunks) => (
                      <button
                        type="button"
                        aria-expanded={authPanel === 'register'}
                        aria-controls="identity-panel"
                        onClick={() => setAuthPanel(authPanel === 'register' ? 'none' : 'register')}
                        className="inline-flex min-h-[44px] items-center text-text underline underline-offset-4 hover:text-accent"
                      >
                        {chunks}
                      </button>
                    ),
                  })}
                </p>
                <div id="identity-panel">
                  {authPanel !== 'none' && (
                    <div className="max-w-[420px] pb-8 pt-4">
                      <InlineAuthPanel
                        variant={authPanel}
                        defaultEmail={form.email}
                        phone={form.address.phone}
                        buyerName={{ firstName: form.address.recipientFirstName, lastName: form.address.recipientLastName }}
                        onSuccess={() => onAccountReady({ fromVaultUpsell: false })}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* N1 (ux-review de marketing 2026-11-03): el destino es un control de DOS opciones. CHK-MOVIL.2.3 dejaba
                  «Envío a mi domicilio» como fila de estado (un `<div>`): tras elegir la bóveda, tocarla no hacía nada y
                  la única salida quedaba bajo el panel. Ahora ambas son botones `aria-pressed` de ≥ 44 px, ANTES del
                  primer campo; la bóveda (REQUIERE CUENTA) sigue seleccionable (criterio 48): nada de `disabled`,
                  candado ni `Banner danger`; abre el `VaultUpsellPanel` (§15.4) sin cambios. */}
              <section aria-labelledby="guest-destination-group" className="mt-2 border-y border-border py-1">
                <h2 id="guest-destination-group" className="sr-only">
                  {t('destination.eyebrow')}
                </h2>
                <button
                  ref={shipButtonRef}
                  type="button"
                  aria-pressed={destination === 'ship'}
                  onClick={() => chooseDestination('ship')}
                  className="flex min-h-[44px] w-full items-center gap-3 text-left text-sm text-text"
                >
                  <DestinationMark on={destination === 'ship'} />
                  <span className="min-w-0 flex-1">
                    <span className={destinationLabelClass(destination === 'ship')}>{t('destination.ship')}</span>
                  </span>
                  {shippingFeeLabel && !isPickup && !nothingChargeable && (
                    <span className="tabular shrink-0 font-mono text-[11px] text-muted">
                      {t('destination.shipFeeHint', { amount: shippingFeeLabel })}
                    </span>
                  )}
                </button>
                {/* §LAK A.1: tercera forma de entrega, solo con `pickupLak.enabled` de la sesión pública. Gratis; pide los mismos datos que a domicilio y no envía nada. */}
                {pickupLak && (
                  <button
                    type="button"
                    data-testid="destination-pickup"
                    aria-pressed={destination === 'pickup'}
                    onClick={() => chooseDestination('pickup')}
                    className="flex min-h-[44px] w-full items-center gap-3 text-left text-sm text-text"
                  >
                    <DestinationMark on={destination === 'pickup'} />
                    <span className="min-w-0 flex-1">
                      <span className={destinationLabelClass(destination === 'pickup')}>{t('pickupLak.option')}</span>
                    </span>
                    <span className="tabular shrink-0 font-mono text-[11px] text-muted">{t('pickupLak.free')}</span>
                  </button>
                )}
                {pickupLak && destination === 'pickup' && (
                  <div data-testid="pickup-details" className="pb-3 pl-8 text-xs leading-relaxed text-muted">
                    <p className="[overflow-wrap:anywhere]">{t('pickupLak.place', { name: pickupLak.name, address: pickupLak.address })}</p>
                    <p className="mt-1">{t('pickupLak.hint')}</p>
                  </div>
                )}
                {/* §AC-UX.7: sin cartas ni sellado no hay nada que guardar ⇒ sin opción de bóveda. */}
                {data.items.length > 0 && (
                  <button
                    ref={vaultButtonRef}
                    type="button"
                    aria-pressed={destination === 'vault'}
                    aria-expanded={upsellOpen}
                    aria-controls="vault-upsell-panel"
                    onClick={() => chooseDestination('vault')}
                    className="flex min-h-[44px] w-full items-center gap-3 text-left text-sm text-text"
                  >
                    <DestinationMark on={destination === 'vault'} />
                    <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
                      <span className={destinationLabelClass(destination === 'vault')}>{t('destination.vault')}</span>
                      <span className="font-mono text-[11px] uppercase tracking-label text-muted">
                        {t('destination.vaultRequiresAccount')}
                      </span>
                    </span>
                  </button>
                )}
                <div id="vault-upsell-panel">
                  {upsellOpen && (
                    <VaultUpsellPanel
                      shippingFeeLabel={shippingFeeLabel}
                      defaultEmail={form.email}
                      phone={form.address.phone}
                      buyerName={{ firstName: form.address.recipientFirstName, lastName: form.address.recipientLastName }}
                      onDismiss={() => {
                        setUpsellOpen(false);
                        setDestination('ship');
                      }}
                      onAccountReady={() => onAccountReady({ fromVaultUpsell: true })}
                      onEscape={() => vaultButtonRef.current?.focus()}
                      notice={vaultNoticeFor(data)}
                    />
                  )}
                </div>
              </section>
              {/* T9 (§DSC-UX.2): el número es el del servidor, medido sobre la mercancía YA descontada; se anuncia. */}
              <div aria-live="polite">
                {destination === 'ship' && !nothingChargeable && remaining != null && remaining > 0 && (
                  <p data-testid="free-shipping-remaining" className="mt-2 font-mono text-xs text-muted">
                    {t('freeShippingRemaining', { remaining: formatMoneyCents(remaining, locale) })}
                  </p>
                )}
              </div>

              {/* §DSC-UX.1 variante A (dueño 2026-10-25, `HECHOS.md` «Códigos de descuento: pantallas y P-DSC-3»):
                  bajo «Envío a mi domicilio» y T9, ANTES de los datos. Solo con envío: la bóveda pide cuenta. */}
              {destination !== 'vault' && data.items.length + (data.accessoryLines?.length ?? 0) > 0 && (
                <div className="mt-3">
                  <CodeRow {...dsc.rowProps} />
                </div>
              )}

              {speiOn && !vaultBlocked && (
                <PaymentMethodChoice value={paymentMethod} onChange={setPaymentMethod} speiTtlHours={ruleQuery.data?.speiTtlHours} />
              )}

              <div className="pt-8">
                <GuestCheckoutForm
                  state={form}
                  onChange={patchForm}
                  onAddressChange={patchAddress}
                  errors={errors}
                  touched={touched}
                  onBlurField={(field) => setTouched((s) => ({ ...s, [field]: true }))}
                  submitAttempted={submitAttempted}
                  submitAttemptId={submitAttemptId}
                  serverErrors={serverErrors}
                  onGeoModeChange={setGeoMode}
                  shippingHidden={destination === 'vault'}
                  pickup={isPickup}
                />
              </div>

              {/* CHK-MOVIL.2.5: paquetes y sugerencias DESPUÉS del último campo y de la casilla de términos.
                  §AC-UX.8b y §AC-UX.6: solo con envío a domicilio; ⛔ nunca modales, nunca en el resumen. */}
              {destination === 'ship' && (
                <>
                  <BundleOffers offers={data.energyBundleOffers ?? []} onAdd={(slug) => cart.setBundle(slug, true)} />
                  <AccessorySuggestions
                    exclude={cart.accessories.map((a) => a.id)}
                    onAdd={(id) => cart.addAccessory(id, 1)}
                  />
                </>
              )}

              {/* <lg: los desenlaces de pago van en flujo, sobre las notas legales (CHK-MOVIL.2.4). */}
              {!isDesktop && <div className="mt-6">{notices}</div>}

              {/* Criterio 48b: el aviso de ventas finales con enlace a términos lo lleva la casilla de términos del
                  formulario (con T8 debajo); B4 (BRIEF_MKT §4) prohíbe repetirlo aquí — candado `final-sale-once.test.tsx`. */}
              <p className="rule-note-quiet mt-10 max-w-[620px] text-[13px] leading-[1.7] text-muted">
                {t('cfdiNotice')}
              </p>
              <p className="rule-note-quiet mt-5 max-w-[620px] text-[13px] leading-[1.7] text-muted">
                {isPickup ? t('pickupLak.afterPayment') : t('afterPaymentGuest')}
              </p>
              {config.useMocks && !isDesktop && (
                <p className="mt-4 font-mono text-[11px] leading-relaxed text-muted">{t('stripeMock')}</p>
              )}
            </div>

            {isDesktop && (
              <aside className="gutter h-fit min-w-0 pb-14 pt-8 lg:sticky lg:top-[var(--app-header-h,0px)] lg:px-10">
                {/* Artboard: cabecera «Resumen» con regla fuerte de cierre. */}
                {breakdownNode && (
                  <>
                    <h2 className="eyebrow border-b border-border-strong pb-4 text-text">{t('summary')}</h2>
                    <div className="mt-5">{breakdownNode}</div>
                  </>
                )}
                {notices}
                <Button
                  variant="accent"
                  loading={creating}
                  disabled={payDisabled}
                  aria-describedby={heldShown ? HELD_ID : payBlockedReason ? 'pay-blocked-note' : undefined}
                  onClick={pay}
                  // Menor del informe N1: apagado no solo por color — regla discontinua además del cursor (§15.9).
                  className={cn('mt-7 min-h-[54px] w-full tracking-eyebrow', payDisabled && !creating && 'border-dashed')}
                >
                  {payLabel}
                </Button>
                {/* Nunca un botón apagado y mudo: la condición se explica (§15.9). */}
                {payBlockedReason && (
                  <p id="pay-blocked-note" className="mt-4 text-xs leading-relaxed text-muted">
                    {payBlockedReason}
                  </p>
                )}
                {/* N1: el motivo lleva a lo que falta (antes, la salida quedaba bajo el panel). */}
                {payBlockedAction && (
                  <button
                    type="button"
                    onClick={payBlockedAction.onClick}
                    className="mt-1 inline-flex min-h-[44px] items-center text-xs text-text underline underline-offset-4 hover:text-accent"
                  >
                    {payBlockedAction.label}
                  </button>
                )}
                {config.useMocks && (
                  <p className="mt-4 font-mono text-[11px] leading-relaxed text-muted">{t('stripeMock')}</p>
                )}
              </aside>
            )}
          </div>
        )}
      </QueryState>

      {data && !isDesktop && (
        <CheckoutPayBar
          summaryLine={barLine}
          describedBy={heldShown ? HELD_ID : undefined}
          blockedReason={payBlockedReason}
          blockedAction={payBlockedAction}
          totalLabel={
            nothingChargeable
              ? null
              : formatMoneyCents(((held ? undefined : outcome?.breakdown) ?? activeBreakdown ?? data.breakdown).totalCents, locale)
          }
          payLabel={creating ? t('preparing') : useSpei ? t('paymentMethod.speiPay') : t('payNoAmount')}
          loading={creating}
          disabled={payDisabled}
          onPay={pay}
          breakdown={breakdownNode}
        />
      )}

      <StripePaymentModal
        open={!!session?.stripe?.clientSecret && session.payment?.kind !== 'spei'}
        onClose={() => setSession(null)}
        clientSecret={session?.stripe?.clientSecret ?? null}
        /*
         * El `return_url` de un 3DS con redirección lleva al SEGUIMIENTO PÚBLICO con el
         * `checkoutToken` que acaba de devolver el checkout (§4-G.2/§4-G.7a): tras el
         * redirect el navegador puede perder el estado y, sin sesión, es la única forma de
         * que el invitado siga viendo su pedido. La página mueve el token al body y lo
         * borra de la URL (`history.replaceState`).
         *
         * v1.21.1 — ese token dura **120 minutos**, no 90 días: es un puente para la
         * confirmación, NO el enlace duradero. El enlace de 90 días llega por correo al
         * liquidar, así que esta URL no se ofrece para guardar. Pasadas las 2 h cae en la
         * pantalla neutra, que ofrece el reenvío.
         */
        returnUrl={`${typeof window !== 'undefined' ? window.location.origin : ''}/${locale}/pedido?token=${encodeURIComponent(
          session?.checkoutToken ?? '',
        )}`}
        title={t('payTitle')}
        // 💰 F-SP-5: el modal enseña el total de la SESIÓN (lo que Stripe cobra), ⛔ nunca el de la cotización.
        amountLabel={session ? formatMoneyCents(session.breakdown.totalCents, locale) : undefined}
        // Paquete A (5): lo que el invitado ya capturó (correo y nombre de quien recibe); recortados; vacíos no viajan.
        billingDetails={{ email: form.email.trim(), name: `${form.address.recipientFirstName.trim()} ${form.address.recipientLastName.trim()}`.trim() }}
        onConfirmed={onConfirmed}
      />
    </div>
  );
}

const HELD_ID = 'checkout-twin-held';

/**
 * N1: la marca de la opción de destino (§6.4: control visual de 20 px, `primary` al marcar). Anillo vacío / anillo con
 * punto: la selección no depende del color. Redonda (`rounded-[50%]`, el tema anula `rounded-full`) como los radios
 * nativos del resto de la app: un cuadro con relleno se leería como casilla (selección múltiple). Decorativa: el estado lo dice `aria-pressed` del botón.
 */
/**
 * Rótulo de una opción de destino: UN tratamiento para la no elegida (tinta + subrayado: se puede tocar) y otro para la
 * elegida (tinta, sin subrayado), sean envío o bóveda. Tinta y no `muted` (#6E695E ≈ 4.55:1 sobre el papel, AA justo):
 * el estado lo dicen la marca y `aria-pressed`, no el color (CHK-MOVIL.2.3). Antes, envío no elegida iba en `muted`.
 */
function destinationLabelClass(chosen: boolean): string {
  return chosen ? 'text-text' : 'text-text underline underline-offset-4';
}

function DestinationMark({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      data-testid="destination-mark"
      className={cn(
        'flex h-5 w-5 shrink-0 items-center justify-center rounded-[50%] border',
        on ? 'border-primary' : 'border-border-strong',
      )}
    >
      {on && <span className="h-2.5 w-2.5 rounded-[50%] bg-primary" />}
    </span>
  );
}
