'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { Link, useRouter } from '@/i18n/navigation';
import { formatMoneyCents } from '@/lib/format';
import { PersonNameFields, usePersonNameForm } from '@/components/domain/PersonNameFields';
import { createShipment, getHoldings, getMe, getShipmentQuote, getVaultAccessories, listAddresses, updateAddress } from '@/lib/api';
import { QuantityStepper } from '@/components/domain/accessories/QuantityStepper';
import { ApiClientError } from '@/lib/api-client';
import { useSession } from '@/lib/session';
import type { AddressIncompleteField, ShipmentCreateResponse, VaultPickupDTO } from '@/types/contract';
import { AmountBreakdown } from '@/components/ui/AmountBreakdown';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import {
  accountAddressDefaults,
  AddressFormModal,
  AddressManager,
  addressIncomplete,
  addressMissingFields,
  useMissingText,
} from '@/components/domain/AddressManager';
import { StripePaymentModal } from '@/components/domain/StripePaymentModal';
import { EmailNotVerifiedNotice } from '@/components/domain/EmailNotVerifiedNotice';
import { WithdrawalBadge } from '@/components/domain/WithdrawalBadge';
import { CodeRow } from '@/components/domain/CodeRow';
import { DISCOUNT_QUOTE_GC_MS, useDiscountCode } from '@/components/domain/useDiscountCode';
import { VAULT_WITHDRAWALS_HREF, WITHDRAWAL_REQUESTED_KEY, WITHDRAWAL_SAVED_PREFIX } from '../vault/vaultTabs';
import { shipmentReturnUrl } from '@/components/domain/PendingWithdrawalActions';
import { markConfirming } from '@/lib/withdrawal-confirming';

/**
 * 6h — Selección de cartas liquidadas con casilla y folio; las no elegibles se
 * apartan tras una regla bermellón en vez de encerrarlas en una caja de color.
 *
 * WS-F · F3 — Retiro REAL: picker real de direcciones (`AddressManager`), la cotización y la
 * creación usan el `address.id` seleccionado, y "Pagar envío y solicitar" crea la `ShipmentRequest`
 * (`POST /shipments`) → cobra por Stripe con el `StripePaymentModal`. La regla MX-only sale de
 * `address.country` (el backend valida `ADDRESS_NOT_MX`). Maneja `403 EMAIL_NOT_VERIFIED` y
 * `422 ITEM_NOT_SETTLED`.
 *
 * §33.4 (Stream A): esta pantalla es SOLO «Solicitar retiro». «Mis retiros» y «Mis disputas» se
 * mudaron a la pestaña «Retiros» de la bóveda (`vault/WithdrawalsList`), y tras pagar se navega a
 * `/vault?tab=retiros` — donde el usuario va a mirar de ahora en adelante.
 *
 * §33.10b / F10 (contrato v1.67, `M-52`): ningún envío sale sin destinatario. Si la dirección
 * elegida no tiene `recipientName` (fila anterior a M-52), el CTA queda deshabilitado con motivo y
 * se captura el nombre INLINE → `PATCH /users/me/addresses/:id { recipientName }` → la cotización
 * se pide sola y el CTA se habilita. Si aun así el servidor responde `422 RECIPIENT_NAME_REQUIRED`
 * (quote o create), se abre la misma captura para ESA `addressId` y se reintenta — hermano de
 * `PHONE_REQUIRED`. ⛔ Nunca se manda `User.name` por el usuario (puede ser el fabricado).
 *
 * ⭐ v1.81 (§M4-SHIP.19.5, criterio 235): una dirección vieja con `complete: false` (sin colonia, CP que
 * no es de 5 o teléfono que no es de 10) no sirve para el retiro — el servidor responde
 * `422 ADDRESS_INCOMPLETE {addressId, missing}`. La pantalla lo dice ANTES de pagar: CTA deshabilitado
 * con motivo enlazado y «Completar dirección», que abre el formulario de la libreta sobre ESA dirección
 * (mismo formulario, misma validación de colonia por CP). Si el `422` llega igual (caché vieja), manda el
 * servidor: se marca esa dirección y se abre la misma salida.
 */
export function ShipmentsView() {
  const t = useTranslations('shipments');
  const tc = useTranslations('checkout');
  const tCommon = useTranslations('common');
  const locale = useLocale() as AppLocale;
  const getMessage = useErrorMessage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useSession();
  // VaultView "Retirar" por-pieza preselecciona el ítem vía ?item=<inventoryItemId>.
  const preselected = searchParams.get('item');
  const [selected, setSelected] = useState<string[]>(preselected ? [preselected] : []);
  const [addressId, setAddressId] = useState<string | undefined>(undefined);
  // §BOVEDA-WA-ACC 2.6: accesorios en custodia que salen en el MISMO envío (un solo cobro de envío).
  const [accQty, setAccQty] = useState<Record<string, number>>({});

  // §BOVEDA-LAK: «Enviar a domicilio» (hoy) o «Recoger en Lak (sin costo)»; sin dirección, sin guía, sin cobro.
  const [mode, setMode] = useState<'ship' | 'pickup_lak'>('ship');
  const isPickup = mode === 'pickup_lak';
  const [pickupDone, setPickupDone] = useState<VaultPickupDTO | null>(null);
  const [creating, setCreating] = useState(false);
  const [shipment, setShipment] = useState<ShipmentCreateResponse | null>(null);
  // §RETIRO-PAGO: con la confirmación del cobro en vuelo, la ventana no se cierra.
  const paying = useRef(false);
  const [emailNotVerified, setEmailNotVerified] = useState(false);
  const [reqError, setReqError] = useState<string | null>(null);

  const queryClient = useQueryClient();
  const holdingsQuery = useQuery({ queryKey: ['holdings'], queryFn: getHoldings });
  const addressesQuery = useQuery({ queryKey: ['addresses'], queryFn: listAddresses });
  const accessoriesQuery = useQuery({ queryKey: ['vault-accessories'], queryFn: getVaultAccessories });
  const accessoryRows = accessoriesQuery.data?.data ?? [];
  const accessoriesInput = useMemo(
    () => Object.entries(accQty).filter(([, q]) => q > 0).map(([accessoryId, quantity]) => ({ accessoryId, quantity })),
    [accQty],
  );
  // I-1 / 915: sin accesorios, las MISMAS llamadas de hoy (ni un argumento de más).
  const fetchQuote = (code?: string) =>
    isPickup
      ? getShipmentQuote(selected, '', undefined, accessoriesInput.length > 0 ? accessoriesInput : undefined, 'pickup_lak')
      : accessoriesInput.length > 0
      ? getShipmentQuote(selected, addressId!, code, accessoriesInput)
      : code
        ? getShipmentQuote(selected, addressId!, code)
        : getShipmentQuote(selected, addressId!);
  const hasPayload = selected.length > 0 || accessoriesInput.length > 0;
  // Paquete A (2026-11-02): el alta de dirección prellena nombre y teléfono de la CUENTA. `GET /users/me` (no la
  // sesión guardada): es la que trae `nameSource` siempre, y sin él no se sabe si el nombre es derivado.
  const meQuery = useQuery({ queryKey: ['me'], queryFn: getMe, enabled: !!user });

  // v1.17: `withdrawable` es la fuente ÚNICA de verdad (settled && sin envío activo). Un item settled
  // pero ya EN RETIRO no es seleccionable (evita el 409 ITEM_IN_ANOTHER_SHIPMENT); cae en "no elegibles".
  const settledItems = useMemo(
    () => (holdingsQuery.data?.data ?? []).filter((h) => h.withdrawable),
    [holdingsQuery.data],
  );
  const pendingItems = useMemo(
    () => (holdingsQuery.data?.data ?? []).filter((h) => !h.withdrawable),
    [holdingsQuery.data],
  );

  // Dirección seleccionada (para la regla MX-only y para pasar su id a quote/create).
  const selectedAddress = useMemo(
    () => (addressesQuery.data ?? []).find((a) => a.id === addressId),
    [addressesQuery.data, addressId],
  );
  const isMx = selectedAddress?.country === 'MX';

  // --- F10 · destinatario de la dirección elegida ---------------------------------------------
  // `serverSaysMissing` = el servidor respondió RECIPIENT_NAME_REQUIRED para ESA dirección aunque el
  // DTO local dijera otra cosa (caché vieja): manda el servidor.
  const [serverSaysMissing, setServerSaysMissing] = useState<string | null>(null);
  const recipientOnFile = (selectedAddress?.recipientName ?? '').trim();
  const recipientMissing =
    !!selectedAddress && (recipientOnFile === '' || serverSaysMissing === selectedAddress.id);
  const nameForm = usePersonNameForm();
  const { set: setNamePart } = nameForm;
  // Prellenado permitido SOLO en el front y SOLO si el nombre no es el fabricado por el sistema
  // (contrato §1 «Pre-relleno permitido»: `nameSource !== 'derived'`). Una sesión guardada sin
  // `nameSource` (anterior a v1.67) no puede saberlo ⇒ no se prellena: el usuario lo teclea.
  useEffect(() => {
    if (!recipientMissing) return;
    // M-6: prellena con firstName/lastName cuando existen, salvo que se sepa que son derivados.
    const proposable = user?.nameSource !== 'derived';
    setNamePart('firstName', proposable ? (user?.firstName ?? '') : '');
    setNamePart('lastName', proposable ? (user?.lastName ?? '') : '');
    // Solo al cambiar de dirección (o al descubrir que falta): no pisa lo que el usuario teclea.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAddress?.id, recipientMissing]);
  // --- v1.81 · dirección incompleta (colonia / CP / teléfono) ------------------------------------
  const [serverIncomplete, setServerIncomplete] = useState<{ id: string; missing: AddressIncompleteField[] } | null>(null);
  const incomplete =
    !!selectedAddress && (addressIncomplete(selectedAddress) || serverIncomplete?.id === selectedAddress.id);
  const incompleteMissing: AddressIncompleteField[] = !selectedAddress
    ? []
    : serverIncomplete?.id === selectedAddress.id && serverIncomplete.missing.length > 0
      ? serverIncomplete.missing
      : addressMissingFields(selectedAddress);
  const [completingAddress, setCompletingAddress] = useState(false);
  // §43.18h.4: tras guardar, el bloque (y su botón) desaparecen ⇒ foco al radio de la dirección elegida
  // y aviso `role="status"`. `focusRadioFor` = id de la dirección cuyo radio recibe el foco al re-pintarse.
  const [addressSaved, setAddressSaved] = useState(false);
  const [focusRadioFor, setFocusRadioFor] = useState<string | null>(null);
  const asideRef = useRef<HTMLElement>(null);
  const missingWords = useMissingText();

  const saveRecipient = useMutation({
    mutationFn: ({ id, recipientFirstName, recipientLastName }: { id: string; recipientFirstName: string; recipientLastName: string }) =>
      updateAddress(id, { recipientFirstName, recipientLastName }),
    onError: (err) => {
      nameForm.applyServerError(err);
    },
    onSuccess: (_saved, vars) => {
      setServerSaysMissing((cur) => (cur === vars.id ? null : cur));
      // El picker y `selectedAddress` se refrescan; la cotización se pide sola al habilitarse.
      void queryClient.invalidateQueries({ queryKey: ['addresses'] });
    },
  });

  // 💰 §DSC.8: el código de envío gratis viaja en quote y en `POST /shipments`; aplicar uno cotiza con `fetchQuery` sobre
  // la MISMA clave. Sin código, la petición es la de hoy (I-1).
  const [codeForQuote, setCodeForQuote] = useState<string | null>(null);
  const shipQuoteKey = (code: string | null) => ['shipment-quote', selected, isPickup ? 'pickup_lak' : addressId, code, accessoriesInput] as const;
  const quoteQuery = useQuery({
    queryKey: shipQuoteKey(codeForQuote),
    // I-1 / 915: sin código, la MISMA llamada de hoy (ni un argumento de más).
    queryFn: () => fetchQuote(codeForQuote ?? undefined),
    // No se pide una cotización que el servidor va a rechazar por falta de destinatario.
    enabled: hasPayload && (isPickup || (!!addressId && isMx && !recipientMissing)),
    retry: false,
  });
  const dsc = useDiscountCode({
    screen: 'withdrawal',
    evaluate: (code) =>
      queryClient
        .fetchQuery({ queryKey: shipQuoteKey(code), queryFn: () => fetchQuote(code), retry: false, gcTime: DISCOUNT_QUOTE_GC_MS })
        .then((r) => r.discount),
    current: quoteQuery.data?.discount,
  });
  useEffect(() => {
    setCodeForQuote(dsc.code);
  }, [dsc.code]);
  /** §DSC.8 variante (a) (P-DSC-3 = a, `HECHOS.md` 2026-10-25): con el código, total MX$0.00 y «Confirmar retiro». */
  const freeWithdrawal = !!dsc.applied && quoteQuery.data?.breakdown.totalCents === 0;
  // El servidor manda: si la cotización vuelve 422 RECIPIENT_NAME_REQUIRED, se abre la captura.
  useEffect(() => {
    const e = quoteQuery.error;
    if (e instanceof ApiClientError && e.code === 'RECIPIENT_NAME_REQUIRED' && addressId) {
      setServerSaysMissing(addressId);
    }
  }, [quoteQuery.error, addressId]);

  function toggle(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  async function requestWithdrawal() {
    if (!isPickup && !addressId) return;
    setCreating(true);
    setReqError(null);
    setEmailNotVerified(false);
    try {
      const res = isPickup
        ? await createShipment(selected, '', undefined, accessoriesInput.length > 0 ? accessoriesInput : undefined, 'pickup_lak')
        : accessoriesInput.length > 0
          ? await createShipment(selected, addressId!, dsc.code ?? undefined, accessoriesInput)
          : dsc.code
            ? await createShipment(selected, addressId!, dsc.code)
            : await createShipment(selected, addressId!);
      // §BOVEDA-LAK: el retiro de Lak no cobra; se queda en pantalla con el botón de la cita por WhatsApp.
      if (isPickup && res.pickup) {
        invalidateAfterCreate();
        setPickupDone(res.pickup);
        return;
      }
      // §DSC.8 (a): sin PaymentIntent (`stripe: null`) la solicitud ya nació en `picking`: sin pantalla de cobro.
      if (res.stripe === null) onConfirmed();
      else setShipment(res);
    } catch (e) {
      if (dsc.handleSessionError(e)) {
        // C12: no se creó nada ni se cobró; el código se quita y la cotización nueva pinta la tarifa de hoy.
      } else if (e instanceof ApiClientError && e.code === 'EMAIL_NOT_VERIFIED') {
        setEmailNotVerified(true);
      } else if (e instanceof ApiClientError && e.code === 'RECIPIENT_NAME_REQUIRED') {
        // Hermano de PHONE_REQUIRED: captura inline del destinatario de ESA dirección y reintento.
        const detailId =
          typeof e.details?.addressId === 'string' ? (e.details.addressId as string) : (addressId ?? '');
        setServerSaysMissing(detailId);
        void queryClient.invalidateQueries({ queryKey: ['addresses'] });
        setReqError(t('recipient.required'));
      } else if (e instanceof ApiClientError && e.code === 'ADDRESS_INCOMPLETE') {
        // v1.81: manda el servidor — se marca ESA dirección y se ofrece completarla (cero cobro).
        const detailId = typeof e.details?.addressId === 'string' ? (e.details.addressId as string) : (addressId ?? '');
        const missing = Array.isArray(e.details?.missing)
          ? (e.details.missing as unknown[]).filter(
              (m): m is AddressIncompleteField => m === 'neighborhood' || m === 'postalCode' || m === 'phone',
            )
          : [];
        setServerIncomplete({ id: detailId, missing });
        void queryClient.invalidateQueries({ queryKey: ['addresses'] });
        // §43.18h.2: el bloque ya dice QUÉ falta; bajo el botón solo lo que el bloque no dice.
        setReqError(t('addressIncomplete.notCharged'));
      } else if (e instanceof ApiClientError && e.code === 'SHIPMENT_NOT_PAYABLE') {
        // §RETIRO-PAGO §7: el alta perdió contra otra vía (no hay `clientSecret`); se refresca lo que quedó apartado.
        setReqError(t('pay.errors.SHIPMENT_NOT_PAYABLE'));
        void queryClient.invalidateQueries({ queryKey: ['shipments'] });
        void queryClient.invalidateQueries({ queryKey: ['holdings'] });
        void queryClient.invalidateQueries({ queryKey: ['vault-accessories'] });
      } else if (e instanceof ApiClientError && e.code === 'PICKUP_DISABLED') {
        setReqError(t('pickup.disabled'));
      } else if (e instanceof ApiClientError && e.code === 'ACCESSORY_CUSTODY_INSUFFICIENT') {
        setReqError(t('errCustody'));
      } else if (e instanceof ApiClientError && e.code === 'BUNDLE_PARTIALLY_WITHDRAWN') {
        setReqError(t('errBundleWithdrawn'));
      } else {
        // Incluye 422 ITEM_NOT_SETTLED / ADDRESS_NOT_MX / 409 ITEM_IN_ANOTHER_SHIPMENT.
        setReqError(getMessage(e));
      }
    } finally {
      setCreating(false);
    }
  }

  function invalidateAfterCreate() {
    setSelected([]);
    setAccQty({});
    void queryClient.invalidateQueries({ queryKey: ['vault-accessories'] });
    void queryClient.invalidateQueries({ queryKey: ['shipments'] });
    void queryClient.invalidateQueries({ queryKey: ['holdings'] });
  }

  function leaveForWithdrawals(mark: string) {
    setShipment(null);
    invalidateAfterCreate();
    try {
      window.sessionStorage.setItem(WITHDRAWAL_REQUESTED_KEY, mark);
    } catch {
      /* sin sessionStorage: se navega igual, sin el aviso */
    }
    router.push(VAULT_WITHDRAWALS_HREF);
  }

  /** §RETIRO-PAGO §4: cerrar sin pagar no pierde el retiro; se va a la lista, donde se paga o se cancela. */
  function closeUnpaid() {
    if (paying.current || !shipment) return;
    leaveForWithdrawals(`${WITHDRAWAL_SAVED_PREFIX}${shipment.shipmentId}`);
  }

  function onConfirmed(paidShipmentId?: string) {
    // El cobro quedó autorizado; la solicitud avanza a picking cuando el webhook liquida. §33.4: el
    // usuario aterriza en la pestaña «Retiros» de su bóveda con «Retiro solicitado. Aquí verás su
    // avance.» (marca de una sola lectura en sessionStorage).
    paying.current = false;
    if (paidShipmentId) markConfirming(paidShipmentId);
    leaveForWithdrawals('1');
  }

  const canRequest = hasPayload && (isPickup || (isMx && !!addressId && !recipientMissing && !incomplete));
  // §43.18 CA-5: las mismas palabras que la fila de la libreta (`addresses.incomplete.missing.*`).
  const missingText = missingWords(incompleteMissing);
  // §RETIRO-PAGO RP-13: el botón apagado nunca queda sin motivo. Mientras carga (o falla) lo que decide el motivo,
  // se dice eso y no un motivo que aún no se sabe.
  const itemsKnown = holdingsQuery.isSuccess && accessoriesQuery.isSuccess;
  const itemsFailed = holdingsQuery.isError || accessoriesQuery.isError;
  const addressesKnown = isPickup || addressesQuery.isSuccess;
  const addressesFailed = !isPickup && addressesQuery.isError;
  const holdings = holdingsQuery.data?.data ?? [];
  const nothingToPick = settledItems.length === 0 && accessoryRows.length === 0;
  const itemsReason =
    hasPayload || !itemsKnown
      ? null
      : !nothingToPick
        ? accessoryRows.length === 0
          ? 'pickCard'
          : settledItems.length === 0
            ? 'pickAccessory'
            : 'pickEither'
        : holdings.some((h) => h.shipmentState === 'solicitado')
          ? 'allUnpaid'
          : 'noneAvailable';
  // Sin nada que marcar, pedir además una dirección solo estorba.
  const needsAddress =
    !isPickup && addressesQuery.isSuccess && !selectedAddress && itemsReason !== 'allUnpaid' && itemsReason !== 'noneAvailable';
  const loadReason =
    !hasPayload && itemsFailed
      ? 'errorTitle'
      : addressesFailed
        ? 'errorTitle'
        : (!hasPayload && !itemsKnown) || !addressesKnown
          ? 'loading'
          : null;
  // §43.18h.3 (CA-4): el botón apagado apunta a TODOS los motivos visibles, no solo al primero.
  const disabledReasons = canRequest
    ? undefined
    : [
        loadReason ? 'withdraw-reason-load' : null,
        itemsReason ? 'withdraw-reason-items' : null,
        needsAddress ? 'withdraw-reason-address' : null,
        !isPickup && selectedAddress && !isMx ? 'address-not-mx' : null,
        !isPickup && selectedAddress && isMx && recipientMissing ? 'recipient-required' : null,
        !isPickup && selectedAddress && isMx && incomplete ? 'address-incomplete' : null,
      ]
        .filter(Boolean)
        .join(' ') || undefined;

  useEffect(() => {
    if (!focusRadioFor || incomplete || selectedAddress?.id !== focusRadioFor) return;
    const radio = Array.from(
      asideRef.current?.querySelectorAll<HTMLInputElement>('input[type="radio"][name="shipping-address"]') ?? [],
    ).find((r) => r.checked);
    if (!radio) return;
    radio.focus();
    setFocusRadioFor(null);
  }, [focusRadioFor, incomplete, selectedAddress?.id, addressesQuery.data]);
  const shipToName = recipientMissing ? '' : recipientOnFile;

  return (
    <div>
      <div className="gutter pb-6 pt-10 lg:pt-[46px]">
        {/* §33.4: se llega desde la bóveda y se vuelve a ella. */}
        <Link
          href={VAULT_WITHDRAWALS_HREF}
          className="font-mono text-[11px] uppercase tracking-label text-muted hover:text-text"
        >
          ← {t('backToVault')}
        </Link>
        <h1 className="mt-4 font-serif text-[28px] leading-[1.12] text-text lg:text-[40px]">{t('title')}</h1>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-muted">{t('subtitle')}</p>
      </div>

      <div className="grid grid-cols-1 border-t border-border lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="gutter min-w-0 border-b border-border pb-12 pt-6 lg:border-b-0 lg:border-r">
          <p className="rule-note mb-5 text-[13px] leading-[1.7] text-muted">{t('onlySettledNotice')}</p>

          <QueryState
            isLoading={holdingsQuery.isLoading}
            isError={holdingsQuery.isError}
            error={holdingsQuery.error}
            onRetry={() => holdingsQuery.refetch()}
          >
            <div>
              {settledItems.map((h) => {
                const checked = selected.includes(h.inventoryItemId);
                return (
                  <label
                    key={h.inventoryItemId}
                    className="flex cursor-pointer items-center gap-4 border-t border-border py-4 last:border-b"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(h.inventoryItemId)}
                      aria-label={`${t('selectItem')} ${h.folio}`}
                      className="h-4 w-4 shrink-0 cursor-pointer appearance-none border border-border-strong checked:border-text checked:bg-text"
                    />
                    <span className="tabular font-mono text-xs text-muted">{h.folio}</span>
                    <span className="flex-1 text-[15px] text-text" lang="en">
                      {h.card.name}
                    </span>
                    <StatusBadge domain="ownership" value={h.ownershipStatus} />
                  </label>
                );
              })}

              {accessoryRows.length > 0 && (
                <div data-testid="withdraw-accessories" className="mt-8">
                  <p className="font-mono text-[11px] font-medium uppercase tracking-label text-muted">{t('accessories.title')}</p>
                  <p className="mt-2 text-[13px] leading-[1.7] text-muted">{t('accessories.hint')}</p>
                  <ul className="mt-3 min-w-0">
                    {accessoryRows.map((a) => (
                      <li key={a.accessoryId} className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 border-t border-border py-3">
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-[15px] text-text">{a.name}</p>
                          <p className="font-mono text-[11px] text-muted">{t('accessories.available', { units: a.units })}</p>
                        </div>
                        <QuantityStepper
                          compact
                          min={0}
                          max={a.units}
                          value={accQty[a.accessoryId] ?? 0}
                          onChange={(q) => setAccQty((m) => ({ ...m, [a.accessoryId]: q }))}
                          label={t('accessories.qtyAria', { name: a.name })}
                          labelHidden
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {pendingItems.length > 0 && (
                <div className="rule-note mt-8">
                  <p className="font-mono text-[11px] font-medium uppercase tracking-label text-accent">
                    {t('ineligibleTitle')}
                  </p>
                  {pendingItems.map((h) => (
                    // §RETIRO-PAGO §4 (390/320 px): folio y nombre en un renglón; estado y liga debajo.
                    <div key={h.inventoryItemId} className="mt-4 min-w-0 text-sm text-muted">
                      <div className="flex min-w-0 items-baseline gap-3">
                        <span className="tabular shrink-0 whitespace-nowrap font-mono text-xs">{h.folio}</span>
                        <span className="min-w-0 flex-1 break-words" lang="en">
                          {h.card.name}
                        </span>
                      </div>
                      <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                        {/* v1.17: si está EN RETIRO, mostramos el badge + deep-link; si no, la titularidad. */}
                        {h.shipmentState === 'solicitado' && h.activeShipmentId ? (
                          <>
                            <WithdrawalBadge stage="solicitado" stageLabel={t('pay.ineligibleStage')} />
                            <Link
                              href={`/shipments/${h.activeShipmentId}`}
                              aria-label={`${t('pay.ineligibleLink')} · ${h.folio}`}
                              className="inline-flex min-h-11 items-center text-[13px] text-text underline underline-offset-4 hover:text-accent focus-visible:shadow-focus"
                            >
                              {t('pay.ineligibleLink')}
                            </Link>
                          </>
                        ) : h.shipmentState !== null ? (
                          <WithdrawalBadge stage={h.shipmentState} activeShipmentId={h.activeShipmentId} />
                        ) : (
                          <StatusBadge domain="ownership" value={h.ownershipStatus} />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </QueryState>
        </div>

        <aside ref={asideRef} className="gutter h-fit min-w-0 pb-12 pt-6 lg:px-10">
          {pickupDone ? (
            <div data-testid="pickup-done" className="rule-note">
              <p role="status" className="text-[15px] leading-[1.6] text-text">{t('pickup.created')}</p>
              <p className="mt-3 text-[13px] leading-[1.7] text-muted">{t('pickup.address', { address: pickupDone.address })}</p>
              <p className="mt-2 text-[13px] leading-[1.7] text-muted">{t('pickup.whatsappRule')}</p>
              <p className="mt-2 text-[13px] leading-[1.7] text-muted">{t('pickup.holdRule')}</p>
              <a
                href={pickupDone.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="pickup-whatsapp"
                className="mt-4 inline-flex min-h-11 items-center border border-text bg-text px-5 font-mono text-[11px] uppercase tracking-label text-bg focus-visible:shadow-focus"
              >
                {t('pickup.cta')}
              </a>
              <Link href={VAULT_WITHDRAWALS_HREF} className="mt-4 block font-mono text-[11px] uppercase tracking-label text-muted hover:text-text">
                ← {t('backToVault')}
              </Link>
            </div>
          ) : (
          <>
          <fieldset className="mb-6" data-testid="fulfillment-choice">
            <legend className="font-mono text-[11px] font-medium uppercase tracking-label text-muted">{t('pickup.legend')}</legend>
            {(['ship', 'pickup_lak'] as const).map((m) => (
              <label key={m} className="mt-3 flex cursor-pointer items-center gap-3 text-[15px] text-text">
                <input
                  type="radio"
                  name="fulfillment"
                  value={m}
                  checked={mode === m}
                  onChange={() => setMode(m)}
                  className="h-4 w-4 shrink-0 cursor-pointer appearance-none rounded-none border border-border-strong checked:border-text checked:bg-text focus-visible:shadow-focus"
                />
                {m === 'ship' ? t('pickup.ship') : t('pickup.lak')}
              </label>
            ))}
          </fieldset>

          {isPickup && (
            <div data-testid="pickup-info" className="rule-note mb-6">
              <p className="text-[13px] leading-[1.7] text-text">{t('pickup.lakHint')}</p>
              <p className="mt-2 text-[13px] leading-[1.7] text-text">{t('pickup.whatsappRule')}</p>
              <p className="mt-2 text-[13px] leading-[1.7] text-muted">{t('pickup.holdRule')}</p>
            </div>
          )}

          {!isPickup && (
          <>
          {/* Picker real de direcciones (contrato §1). Reemplaza el selector de país + addr-mock. */}
          <AddressManager
            selectable
            {...accountAddressDefaults(meQuery.data)}
            selectedId={addressId}
            onSelect={(id) => {
              setAddressSaved(false);
              setAddressId(id);
            }}
          />
          <p role="status" className="mt-3 text-[13px] leading-[1.7] text-text empty:mt-0" data-testid="address-saved-status">
            {addressSaved ? t('addressIncomplete.saved') : ''}
          </p>

          {selectedAddress && !isMx && (
            <p id="address-not-mx" className="rule-note mt-5 text-[13px] leading-[1.7] text-accent" role="alert">
              {getMessage(new ApiClientError(422, { code: 'ADDRESS_NOT_MX', message: '' }))}
            </p>
          )}

          {/* F10 · destinatario que falta en la dirección elegida: motivo + captura inline + PATCH. */}
          {selectedAddress && isMx && recipientMissing && (
            <div className="rule-note mt-5" data-testid="recipient-capture">
              <p id="recipient-required" className="font-mono text-[11px] leading-[1.6] text-accent">
                {t('recipient.required')}
              </p>
              <div className="mt-4">
                <PersonNameFields form={nameForm} idPrefix="recipient" />
                <p className="mt-2 text-xs leading-[1.65] text-muted">{t('recipient.hint')}</p>
                {saveRecipient.isError && !nameForm.shown.firstName && !nameForm.shown.lastName && (
                  <p className="mt-2 font-mono text-[11px] text-accent" role="alert">{getMessage(saveRecipient.error)}</p>
                )}
              </div>
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                loading={saveRecipient.isPending}
                onClick={() => {
                  if (!nameForm.touchAll() || !nameForm.value) return;
                  saveRecipient.mutate({
                    id: selectedAddress.id,
                    recipientFirstName: nameForm.value.firstName,
                    recipientLastName: nameForm.value.lastName,
                  });
                }}
              >
                {t('recipient.save')}
              </Button>
            </div>
          )}

          {/* v1.81 · dirección incompleta: motivo + «Completar dirección» (formulario de la libreta). */}
          {selectedAddress && isMx && incomplete && (
            <div className="rule-note mt-5" data-testid="address-incomplete-block">
              <p id="address-incomplete" className="font-mono text-[11px] leading-[1.6] text-accent">
                {missingText ? t('addressIncomplete.required', { missing: missingText }) : t('addressIncomplete.generic')}
              </p>
              <Button variant="secondary" size="sm" className="mt-3" onClick={() => setCompletingAddress(true)}>
                {t('addressIncomplete.cta')}
              </Button>
            </div>
          )}

          <p className="mt-5 text-xs leading-[1.65] text-muted">
            {t('flatFeeNotice')} {t('onlyMx')}
          </p>
          </>
          )}

          {canRequest && (
            <div className="mt-6 border-t border-border pt-4">
              {/* §33.10b: el mismo dato que va a la etiqueta, leído una última vez antes de pagar. */}
              {!isPickup && shipToName && selectedAddress && (
                <p className="mb-3 font-mono text-[11px] text-muted" data-testid="ship-to">
                  {t('shipTo', { name: shipToName, city: selectedAddress.city, state: selectedAddress.state })}
                </p>
              )}
              <QueryState
                isLoading={quoteQuery.isLoading}
                isError={quoteQuery.isError}
                error={quoteQuery.error}
                onRetry={() => quoteQuery.refetch()}
              >
                {quoteQuery.data && (
                  <>
                    {/* C1b (§DSC-UX.3): el retiro solo acepta códigos de envío gratis. */}
                    {!isPickup && (
                      <div className="mb-4">
                        <CodeRow variant="withdrawal" {...dsc.rowProps} />
                      </div>
                    )}
                    {/* BWA-22: un retiro SOLO de accesorios cobra el envío normal; la cifra es la del servidor. */}
                    {selected.length === 0 && accessoriesInput.length > 0 && (
                      <p data-testid="ship-accessories-only-note" className="mb-3 text-sm text-text">
                        {t('accessoriesOnlyFee')}
                      </p>
                    )}
                    {isPickup ? (
                      <p data-testid="pickup-free" className="font-mono text-sm text-text">{t('pickup.free')}</p>
                    ) : (
                      <AmountBreakdown breakdown={quoteQuery.data.breakdown} variant="shipment" discount={dsc.applied} />
                    )}
                  </>
                )}
              </QueryState>
            </div>
          )}

          {emailNotVerified && (
            <div className="mt-6">
              <EmailNotVerifiedNotice />
            </div>
          )}
          {reqError && (
            <p role="alert" className="mt-6 font-mono text-xs text-accent">
              {reqError}
            </p>
          )}

          {!canRequest && (loadReason || itemsReason || needsAddress) && (
            <div role="status" data-testid="withdraw-reasons" className="mt-6 min-w-0 text-[13px] leading-[1.7] text-text">
              {loadReason && <p id="withdraw-reason-load">{tCommon(loadReason)}</p>}
              {itemsReason && (
                <p id="withdraw-reason-items">
                  {t(`reason.${itemsReason}`)}
                  {itemsReason === 'allUnpaid' && (
                    <>
                      {' '}
                      <Link
                        href={VAULT_WITHDRAWALS_HREF}
                        className="inline-block py-1 underline underline-offset-4 hover:text-accent focus-visible:shadow-focus"
                      >
                        {t('reason.goToList')}
                      </Link>
                    </>
                  )}
                </p>
              )}
              {needsAddress && <p id="withdraw-reason-address">{t('reason.pickAddress')}</p>}
            </div>
          )}

          <Button
            variant="accent"
            loading={creating}
            disabled={!canRequest}
            // §15.9: ningún control apagado y mudo — el motivo está enlazado cuando falta el destinatario.
            aria-describedby={disabledReasons}
            onClick={requestWithdrawal}
            className="mt-6 w-full"
          >
            {isPickup ? t('pickup.confirm') : freeWithdrawal ? tc('discount.confirmWithdrawal') : t('requestWithdrawal')}
          </Button>
          </>
          )}
        </aside>
      </div>

      <AddressFormModal
        open={completingAddress && !!selectedAddress}
        address={selectedAddress}
        focusField={incompleteMissing[0] ?? 'neighborhood'}
        completeMissing={incompleteMissing}
        onClose={() => setCompletingAddress(false)}
        onSaved={(saved) => {
          setCompletingAddress(false);
          setServerIncomplete((cur) => (cur?.id === saved.id ? null : cur));
          setReqError(null);
          setAddressSaved(true);
          setFocusRadioFor(saved.id);
          void queryClient.invalidateQueries({ queryKey: ['addresses'] });
        }}
      />

      <StripePaymentModal
        open={!!shipment?.stripe}
        onClose={closeUnpaid}
        onConfirmingChange={(v) => {
          paying.current = v;
        }}
        clientSecret={shipment?.stripe?.clientSecret ?? null}
        returnUrl={shipment ? shipmentReturnUrl(locale, shipment.shipmentId) : ''}
        title={t('payTitle')}
        amountLabel={shipment ? formatMoneyCents(shipment.breakdown.totalCents, locale) : undefined}
        onConfirmed={() => onConfirmed(shipment?.shipmentId)}
      />
    </div>
  );
}
