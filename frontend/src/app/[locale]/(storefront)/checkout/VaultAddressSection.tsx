'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { listAddresses } from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import type { AddressDTO, AddressIncompleteField, UserDTO } from '@/types/contract';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/Button';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import {
  AddressFormFields,
  AddressFormModal,
  accountAddressDefaults,
  addressIncomplete,
  addressMissingFields,
  addressMissingRecipient,
  useAddressForm,
  useMissingText,
} from '@/components/domain/AddressManager';
import { pickupAddressSummary } from '@/components/domain/BuylistPickupAddressField';

/** Misma clave que la libreta (`AddressManager`): lo que se guarde en un lado se ve en el otro. */
const ADDRESSES_KEY = ['addresses'] as const;

/** Los tres `422` de `POST /checkout/session` (API_CONTRACT_BOVEDA_DIRECCION §2). */
const ADDRESS_ERROR_CODES = ['ADDRESS_REQUIRED', 'RECIPIENT_NAME_REQUIRED', 'ADDRESS_INCOMPLETE'];

export function isVaultAddressError(e: unknown): e is ApiClientError {
  return e instanceof ApiClientError && ADDRESS_ERROR_CODES.includes(e.code);
}

interface ServerRejection {
  error: ApiClientError;
  /** Fila que el servidor rechazó (`details.addressId`): no cuenta como utilizable hasta guardarla de nuevo. */
  addressId: string | null;
  missing: AddressIncompleteField[];
}

/** Desplaza y deja el foco en `el` (ya enfocable); con `prefers-reduced-motion`, sin animación. */
export function revealAndFocus(el: HTMLElement | null, block: ScrollLogicalPosition) {
  if (!el) return;
  const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView?.({ block, behavior: reduced ? 'auto' : 'smooth' });
  el.focus({ preventScroll: true });
}

export type VaultAddressStatus = 'loading' | 'error' | 'missing' | 'incomplete' | 'ready';

/**
 * §BOVEDA-DIRECCION §4: ¿hay en la libreta una dirección con la que se pueda comprar a bóveda? La DECISIÓN de fondo
 * es del servidor (`complete`, y sus `422`); aquí solo se lee la libreta (`GET /users/me/addresses`).
 */
export function useVaultAddress(enabled: boolean) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ADDRESSES_KEY, queryFn: listAddresses, enabled });
  const [rejection, setRejection] = useState<ServerRejection | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  const mx = (query.data ?? []).filter((a) => a.country === 'MX');
  const usable = (a: AddressDTO) => !addressIncomplete(a) && !addressMissingRecipient(a) && a.id !== rejection?.addressId;
  const address = mx.find((a) => a.isDefault && usable(a)) ?? mx.find(usable);
  // Candidata a completar: la que señaló el servidor; si no, la predeterminada; si no, la última de la lista
  // (el DTO no trae fecha).
  const candidate = address
    ? undefined
    : (mx.find((a) => a.id === rejection?.addressId) ?? mx.find((a) => a.isDefault) ?? mx[mx.length - 1]);
  const missingFields: AddressIncompleteField[] = !candidate
    ? []
    : rejection?.addressId === candidate.id && rejection.missing.length > 0
      ? rejection.missing
      : addressMissingFields(candidate);
  const status: VaultAddressStatus = !query.data
    ? query.isError
      ? 'error'
      : 'loading'
    : address
      ? 'ready'
      : candidate
        ? 'incomplete'
        : 'missing';

  /** Un `422` de dirección en la sesión: se recuerda lo que dijo el servidor y se vuelve a leer la libreta. */
  async function reject(error: ApiClientError) {
    const d = error.details ?? {};
    setJustSaved(false);
    setRejection({
      error,
      addressId: typeof d.addressId === 'string' ? d.addressId : null,
      missing: Array.isArray(d.missing)
        ? (d.missing as unknown[]).filter(
            (m): m is AddressIncompleteField => m === 'neighborhood' || m === 'postalCode' || m === 'phone',
          )
        : [],
    });
    await qc.invalidateQueries({ queryKey: ADDRESSES_KEY });
  }

  /** La fila guardada entra a la caché al momento (sin recargar) y luego se relee del servidor. */
  function saved(row: AddressDTO) {
    setRejection(null);
    setJustSaved(true);
    qc.setQueryData<AddressDTO[]>(ADDRESSES_KEY, (list = []) =>
      list.some((a) => a.id === row.id) ? list.map((a) => (a.id === row.id ? row : a)) : [...list, row],
    );
    void qc.invalidateQueries({ queryKey: ADDRESSES_KEY });
  }

  return {
    status,
    address,
    candidate,
    missingFields,
    rejection,
    justSaved,
    query,
    reject,
    clearRejection: () => setRejection(null),
    saved,
  };
}

export type VaultAddress = ReturnType<typeof useVaultAddress>;

/**
 * «Tu dirección» en el checkout con cuenta. Sin dirección: alta EN LA PÁGINA; incompleta: «Completar dirección»;
 * utilizable: una línea y enlace a la cuenta (sin selector: la elección no se guardaría).
 */
export function VaultAddressSection({
  state,
  user,
  headingRef,
}: {
  state: VaultAddress;
  user: UserDTO | null | undefined;
  /** Destino del foco: el motivo junto a «Pagar» (o la salida de la barra móvil) y el «ya guardé» (el formulario se desmonta). */
  headingRef: React.RefObject<HTMLHeadingElement>;
}) {
  const t = useTranslations('checkout.address');
  const tAddr = useTranslations('addresses');
  const getMessage = useErrorMessage();
  const missingText = useMissingText();
  const [completing, setCompleting] = useState(false);
  const { status, address, candidate, missingFields, rejection, justSaved, query } = state;
  const noName = !!candidate && addressMissingRecipient(candidate);
  const words = missingText(missingFields);

  const savedOnce = useRef(justSaved);
  useEffect(() => {
    if (justSaved && !savedOnce.current) headingRef.current?.focus();
    savedOnce.current = justSaved;
  }, [justSaved, headingRef]);

  // Tras un `422` («no se cobró nada») el aviso queda a la vista y con el foco; en la carga normal no hay rechazo.
  const alertRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (rejection) revealAndFocus(alertRef.current, 'center');
  }, [rejection]);

  return (
    <section aria-labelledby="vault-address-title" data-testid="vault-address" className="mt-8 max-w-[620px] border-t border-border-strong pt-5">
      <h2 id="vault-address-title" ref={headingRef} tabIndex={-1} className="eyebrow scroll-mt-[calc(var(--app-header-h,0px)+16px)] text-text">
        {t('title')}
      </h2>
      <p role="status" className={justSaved && status === 'ready' ? 'mt-3 font-mono text-[11px] text-success' : 'sr-only'}>
        {justSaved && status === 'ready' ? t('saved') : ''}
      </p>
      {rejection && (
        <p ref={alertRef} tabIndex={-1} role="alert" className="mt-3 font-mono text-[11px] leading-[1.6] text-accent">
          {/* `ADDRESS_REQUIRED` solo ocurre aquí: su texto vive en `checkout` para no pesar en el `error` de la portada. */}
          {rejection.error.code === 'ADDRESS_REQUIRED' ? t('required') : getMessage(rejection.error)}
        </p>
      )}

      <QueryState isLoading={status === 'loading'} isError={status === 'error'} error={query.error} onRetry={() => query.refetch()}>
        {status === 'ready' && address && (
          <>
            <p className="mt-3 text-sm leading-[1.7] text-text [overflow-wrap:anywhere]" data-testid="vault-address-summary">
              {address.recipientName} · {pickupAddressSummary(address)}
            </p>
            <Link
              href="/account#addresses"
              className="inline-flex min-h-[44px] items-center text-sm text-text underline underline-offset-4 hover:text-accent"
            >
              {t('account')}
            </Link>
          </>
        )}
        {(status === 'missing' || status === 'incomplete') && (
          <p className="mt-3 text-sm leading-[1.7] text-text">{t('why')}</p>
        )}
        {status === 'missing' && <InlineCapture user={user} onSaved={state.saved} />}
        {status === 'incomplete' && candidate && (
          <div className="rule-note mt-4">
            <p className="text-sm leading-[1.7] text-text [overflow-wrap:anywhere]">{pickupAddressSummary(candidate)}</p>
            {noName && <p className="mt-2 font-mono text-[11px] text-accent">{tAddr('recipientMissing')}</p>}
            {(words || !noName) && (
              <p className="mt-2 font-mono text-[11px] leading-[1.6] text-accent">
                {words ? tAddr('incomplete.rowMissing', { missing: words }) : tAddr('incomplete.row')}
              </p>
            )}
            <Button variant="secondary" size="sm" className="mt-3 min-h-[44px]" onClick={() => setCompleting(true)}>
              {tAddr('incomplete.cta')}
            </Button>
          </div>
        )}
      </QueryState>

      <AddressFormModal
        open={completing && status === 'incomplete' && !!candidate}
        address={candidate}
        focusField={noName ? 'recipientName' : (missingFields[0] ?? 'neighborhood')}
        completeMissing={missingFields}
        onClose={() => setCompleting(false)}
        onSaved={(row) => {
          setCompleting(false);
          state.saved(row);
        }}
      />
    </section>
  );
}

/** Alta en la página (patrón de `BuylistPickupAddressField`): mismo formulario y validación que la libreta. */
function InlineCapture({ user, onSaved }: { user: UserDTO | null | undefined; onSaved: (row: AddressDTO) => void }) {
  const tAddr = useTranslations('addresses');
  const form = useAddressForm(onSaved, accountAddressDefaults(user));
  return (
    <div className="mt-4 flex flex-col gap-4">
      <AddressFormFields state={form} />
      <Button variant="secondary" className="min-h-[44px] self-start" loading={form.isPending} onClick={form.submit}>
        {tAddr('save')}
      </Button>
    </div>
  );
}
