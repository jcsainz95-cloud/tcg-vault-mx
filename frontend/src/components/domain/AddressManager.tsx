'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import {
  listAddresses,
  createAddress,
  updateAddress,
  deleteAddress,
  type AddressInput,
} from '@/lib/api';
import type { AddressDTO, AddressIncompleteField, UserDTO } from '@/types/contract';
import { ApiClientError } from '@/lib/api-client';
import { isMxPhone, isPostalCode, LINE2_MAX, normalizeMxPhone, REFERENCES_MAX } from '@/lib/address-rules';
import { Input } from '@/components/ui/Input';
import { nameCopyFor, nameErrorText, useNameCopy, type NameCopy } from '@/lib/person-name/copy';
import { normalizeNamePart, validateNamePart } from '@/lib/person-name/validate';
import { Textarea } from '@/components/ui/Textarea';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import { EmptyState } from '@/components/ui/EmptyState';
import { PostalCodeNeighborhoodFields, type NeighborhoodMode } from './PostalCodeNeighborhoodFields';

/**
 * WS-F · F2 — Gestor de direcciones de envío (contrato §1, solo MX). Lista + alta + editar + marcar
 * predeterminada + borrar. Reutilizable: en el retiro actúa como PICKER (radio de selección,
 * `selectable`), y en «Mi cuenta» como libreta simple (DESIGN_SYSTEM §33.6c).
 *
 * v1.67 (M-52, §33.10a): la dirección gana **`recipientName`** (nombre de quien recibe — dato de
 * etiqueta, obligatorio al crear), la acción **«Editar»** (`PATCH`) y la marca **«Falta el nombre de
 * quien recibe»** + «Completar» en filas anteriores al cambio. ⛔ El destinatario NUNCA se rellena en
 * silencio con `User.name`: el prellenado lo decide quien monta (`defaultRecipientName`) y solo con
 * `nameSource !== 'derived'`.
 *
 * País fijo a MX (envío solo nacional en el MVP): el formulario no ofrece cambiarlo, así se
 * evita el `422 ADDRESS_NOT_MX` del backend en el camino feliz (que sigue existiendo como
 * guardarraíl server-side y se muestra con gracia si ocurriera).
 */
export interface AddressManagerProps {
  /** Si true, cada dirección es seleccionable (radio) para elegir destino del retiro. */
  selectable?: boolean;
  selectedId?: string;
  onSelect?: (id: string) => void;
  /** «Mi cuenta» ya pinta el `h2` de la sección: no se repite el eyebrow interno. */
  hideTitle?: boolean;
  /** Prellenado del destinatario al CREAR: nombre y apellidos de la cuenta (§NOMBRE-APELLIDO; solo si ya están confirmados). */
  defaultRecipientFirstName?: string;
  defaultRecipientLastName?: string;
  /** Prellenado del teléfono al CREAR: el de la cuenta, si existe (paquete A, 2026-11-02). Editable. */
  defaultPhone?: string;
}

/**
 * Paquete A (dueño, `HECHOS.md` 2026-11-02 «Checkout con menos captura: paquete A…» (2)): lo que la cuenta
 * prellena en el ALTA de una dirección. Nombre solo si lo escribió el cliente (`nameSource !== 'derived'`, contrato
 * v1.67) y no está en blanco; teléfono, el de la cuenta si existe. Una sola regla para «Mi cuenta» y el retiro.
 */
export function accountAddressDefaults(
  user: Pick<UserDTO, 'nameSource' | 'phone' | 'firstName' | 'lastName' | 'nameRequired'> | null | undefined,
): {
  defaultRecipientFirstName: string | undefined;
  defaultRecipientLastName: string | undefined;
  defaultPhone: string | undefined;
} {
  // §NOMBRE-APELLIDO §6: «Precarga de la dirección nueva con `firstName`/`lastName`» — solo la pareja confirmada.
  const named = !!user && user.nameRequired !== true && user.nameSource !== 'derived' && !!user.firstName?.trim() && !!user.lastName?.trim();
  const phone = user?.phone?.trim() ? user.phone : undefined;
  return {
    defaultRecipientFirstName: named ? user.firstName!.trim() : undefined,
    defaultRecipientLastName: named ? user.lastName!.trim() : undefined,
    defaultPhone: phone,
  };
}

/** `true` si la fila es anterior a M-52 (sin destinatario). Lo usa también el retiro (§33.10b). */
export function addressMissingRecipient(a: Pick<AddressDTO, 'recipientName'>): boolean {
  return a.recipientName == null || a.recipientName.trim() === '';
}

/**
 * ⭐ v1.81 (§M4-SHIP.19.5): la dirección vieja que el servidor marca `complete: false` (sin colonia, CP
 * que no es de 5 o teléfono que no es de 10) no sirve para un retiro (`422 ADDRESS_INCOMPLETE`). La
 * DECISIÓN es del servidor (`complete`); ⛔ un DTO sin el campo (caché vieja) no se marca.
 */
export function addressIncomplete(a: Pick<AddressDTO, 'complete'>): boolean {
  return a.complete === false;
}

/**
 * Qué le falta, SOLO para nombrarlo y llevar el foco al campo (la decisión de si está completa es
 * `complete`, del servidor). Mismo orden que `missing` de `422 ADDRESS_INCOMPLETE`.
 */
export function addressMissingFields(a: Pick<AddressDTO, 'neighborhood' | 'postalCode' | 'phone'>): AddressIncompleteField[] {
  const out: AddressIncompleteField[] = [];
  if (!a.neighborhood || a.neighborhood.trim() === '') out.push('neighborhood');
  if (!isPostalCode(a.postalCode ?? '')) out.push('postalCode');
  if (!isMxPhone(a.phone ?? '')) out.push('phone');
  return out;
}

/** «a, b y c» — une lo que falta con la conjunción del idioma (sin `Intl.ListFormat`: jsdom/Node varían). */
export function joinMissing(parts: string[], and: string): string {
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} ${and} ${parts[parts.length - 1]}`;
}

/**
 * §43.18 CA-5: **una sola fuente** de palabras para el mismo hueco — la fila de la libreta, el formulario en
 * modo completar y el bloque del retiro dicen lo mismo (`addresses.incomplete.missing.*` + `.and`).
 * Lista vacía ⇒ `''` (quien monta pinta el genérico: ⛔ nunca la marca sin texto, CA-3).
 */
export function useMissingText(): (missing: readonly AddressIncompleteField[]) => string {
  const t = useTranslations('addresses');
  return useCallback(
    (missing) => joinMissing(missing.map((m) => t(`incomplete.missing.${m}`)), t('incomplete.and')),
    [t],
  );
}

/** Campo al que va el foco al abrir el formulario. */
export type AddressFocusField = 'recipientName' | AddressIncompleteField;

const EMPTY_FORM: AddressInput = {
  recipientFirstName: '',
  recipientLastName: '',
  line1: '',
  line2: '',
  neighborhood: '',
  city: '',
  state: '',
  postalCode: '',
  country: 'MX',
  phone: '',
  references: '',
  isDefault: false,
};

/**
 * Direcciones guardadas antes de §NOMBRE-APELLIDO traen `recipientName` suelto: al EDITARLAS se propone 1.ª palabra ⇒
 * nombre y el resto ⇒ apellidos para confirmar o corregir (las que no se editan no se tocan; contrato §6).
 */
export function splitRecipientName(full: string | null | undefined): { first: string; last: string } {
  const v = (full ?? '').replace(/\s+/g, ' ').trim();
  const i = v.indexOf(' ');
  return i < 0 ? { first: v, last: '' } : { first: v.slice(0, i), last: v.slice(i + 1) };
}

function formFromAddress(a: AddressDTO): AddressInput {
  const { first, last } = splitRecipientName(a.recipientName);
  return {
    recipientFirstName: first,
    recipientLastName: last,
    line1: a.line1,
    line2: a.line2 ?? '',
    neighborhood: a.neighborhood ?? '',
    city: a.city,
    state: a.state,
    postalCode: a.postalCode,
    country: a.country,
    phone: a.phone,
    references: a.references ?? '',
    isDefault: !!a.isDefault,
  };
}

type EditorState =
  | { mode: 'create' }
  | { mode: 'edit'; address: AddressDTO; focusField?: AddressFocusField; completeMissing?: AddressIncompleteField[] };

export function AddressManager({
  selectable,
  selectedId,
  onSelect,
  hideTitle,
  defaultRecipientFirstName,
  defaultRecipientLastName,
  defaultPhone,
}: AddressManagerProps) {
  const t = useTranslations('addresses');
  const getMessage = useErrorMessage();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['addresses'], queryFn: listAddresses });
  const [editor, setEditor] = useState<EditorState | null>(null);

  const addresses = useMemo(() => query.data ?? [], [query.data]);

  // Auto-selección de la predeterminada (o la primera) cuando el padre no fijó selección.
  useEffect(() => {
    if (!selectable || !onSelect || selectedId || addresses.length === 0) return;
    const def = addresses.find((a) => a.isDefault) ?? addresses[0];
    onSelect(def.id);
  }, [selectable, onSelect, selectedId, addresses]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ['addresses'] });

  const setDefaultMut = useMutation({
    mutationFn: (id: string) => updateAddress(id, { isDefault: true }),
    onSuccess: invalidate,
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteAddress(id),
    onSuccess: invalidate,
  });

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        {hideTitle ? <span /> : <h3 className="eyebrow">{t('title')}</h3>}
        <Button size="sm" variant="secondary" onClick={() => setEditor({ mode: 'create' })}>
          {t('add')}
        </Button>
      </div>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
      >
        {addresses.length === 0 ? (
          <EmptyState title={t('emptyTitle')} body={t('emptyBody')} />
        ) : (
          <ul>
            {addresses.map((a) => (
              <AddressRow
                key={a.id}
                address={a}
                selectable={selectable}
                selected={selectedId === a.id}
                onSelect={onSelect}
                onSetDefault={() => setDefaultMut.mutate(a.id)}
                onEdit={() => setEditor({ mode: 'edit', address: a })}
                onComplete={() => setEditor({ mode: 'edit', address: a, focusField: 'recipientName' })}
                onCompleteAddress={() => {
                  const missing = addressMissingFields(a);
                  setEditor({ mode: 'edit', address: a, focusField: missing[0] ?? 'neighborhood', completeMissing: missing });
                }}
                onDelete={() => deleteMut.mutate(a.id)}
                busy={setDefaultMut.isPending || deleteMut.isPending}
              />
            ))}
          </ul>
        )}
        {(setDefaultMut.isError || deleteMut.isError) && (
          <p role="alert" className="mt-3 font-mono text-xs text-accent">
            {getMessage(setDefaultMut.error ?? deleteMut.error)}
          </p>
        )}
      </QueryState>

      <AddressFormModal
        open={editor !== null}
        address={editor?.mode === 'edit' ? editor.address : undefined}
        focusField={editor?.mode === 'edit' ? editor.focusField : undefined}
        completeMissing={editor?.mode === 'edit' ? editor.completeMissing : undefined}
        defaultRecipientFirstName={defaultRecipientFirstName}
        defaultRecipientLastName={defaultRecipientLastName}
        defaultPhone={defaultPhone}
        onClose={() => setEditor(null)}
        onSaved={(saved) => {
          const created = editor?.mode === 'create';
          setEditor(null);
          invalidate();
          if (selectable && created) onSelect?.(saved.id);
        }}
      />
    </div>
  );
}

function AddressRow({
  address,
  selectable,
  selected,
  onSelect,
  onSetDefault,
  onEdit,
  onComplete,
  onCompleteAddress,
  onDelete,
  busy,
}: {
  address: AddressDTO;
  selectable?: boolean;
  selected?: boolean;
  onSelect?: (id: string) => void;
  onSetDefault: () => void;
  onEdit: () => void;
  onComplete: () => void;
  onCompleteAddress: () => void;
  onDelete: () => void;
  busy: boolean;
}) {
  const t = useTranslations('addresses');
  const missingText = useMissingText();
  const lineId = useId();
  const line = [address.line1, address.line2, address.neighborhood].filter(Boolean).join(', ');
  const cityLine = `${address.city}, ${address.state} ${address.postalCode} · ${address.country}`;
  const missingRecipient = addressMissingRecipient(address);
  const incomplete = addressIncomplete(address);
  // §43.18f (CA-3): la marca ⇔ `complete === false` (servidor); el texto nombra lo que falta o es el genérico.
  const rowMissing = incomplete ? missingText(addressMissingFields(address)) : '';

  const body = (
    <>
      <div className="min-w-0 flex-1">
        {missingRecipient ? (
          <p className="flex flex-wrap items-baseline gap-x-3 font-mono text-[11px] text-accent">
            <span>{t('recipientMissing')}</span>
            <button
              type="button"
              onClick={onComplete}
              disabled={busy}
              className="font-mono text-[11px] text-text underline underline-offset-2 hover:text-accent disabled:opacity-50"
            >
              {t('complete')}
            </button>
          </p>
        ) : (
          <p className="break-words text-sm text-text">{t('recipientLine', { name: address.recipientName ?? '' })}</p>
        )}
        <p id={lineId} className="mt-0.5 break-words text-sm text-text">
          {line}
        </p>
        {incomplete && (
          <p className="mt-1 flex flex-wrap items-baseline gap-x-3 font-mono text-[11px] text-accent" data-testid="address-incomplete">
            <span>{rowMissing ? t('incomplete.rowMissing', { missing: rowMissing }) : t('incomplete.row')}</span>
            {/* §43.18f: objetivo táctil ≥ 24 px (WCAG 2.5.8) y, con varias filas incompletas, dice de cuál es. */}
            <button
              type="button"
              onClick={onCompleteAddress}
              disabled={busy}
              aria-describedby={lineId}
              className="py-1.5 font-mono text-[11px] text-text underline underline-offset-2 hover:text-accent disabled:opacity-50"
            >
              {t('incomplete.cta')}
            </button>
          </p>
        )}
        <p className="tabular mt-1 font-mono text-[11px] text-muted">{cityLine}</p>
        <p className="tabular mt-0.5 font-mono text-[11px] text-muted">{address.phone}</p>
        {address.isDefault && (
          <span className="mt-1 inline-block font-mono text-[10px] uppercase tracking-label text-success">
            {t('default')}
          </span>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        {!address.isDefault && (
          <button
            type="button"
            onClick={onSetDefault}
            disabled={busy}
            className="font-mono text-[11px] text-muted hover:text-text disabled:opacity-50"
          >
            {t('setDefault')}
          </button>
        )}
        <button
          type="button"
          onClick={onEdit}
          disabled={busy}
          className="font-mono text-[11px] text-muted hover:text-text disabled:opacity-50"
        >
          {t('edit')}
        </button>
        <button
          type="button"
          onClick={onDelete}
          disabled={busy}
          className="font-mono text-[11px] text-muted hover:text-accent disabled:opacity-50"
        >
          {t('delete')}
        </button>
      </div>
    </>
  );

  if (selectable) {
    return (
      <li>
        <label className="flex cursor-pointer items-start gap-4 border-t border-border py-4 last:border-b">
          <input
            type="radio"
            name="shipping-address"
            checked={!!selected}
            onChange={() => onSelect?.(address.id)}
            aria-label={line}
            className="mt-1 h-4 w-4 shrink-0 cursor-pointer appearance-none rounded-full border border-border-strong checked:border-[5px] checked:border-text"
          />
          {body}
        </label>
      </li>
    );
  }

  return <li className="flex items-start gap-4 border-t border-border py-4 last:border-b">{body}</li>;
}

/**
 * Estado del formulario de dirección (contrato §1 · `POST` / `PATCH /users/me/addresses`).
 *
 * Se extrae del modal —sin cambiar una sola regla— porque hay DOS presentaciones del mismo
 * formulario y una sola validación: el modal de la libreta y el alta INLINE del paso de crear la
 * solicitud de buylist (DESIGN_SYSTEM §23.3j: «si no tiene ninguna, el formulario de alta inline,
 * y queda en su libreta»). Un segundo camino de alta con su propia validación de CP se desfasaría
 * del primero — que es exactamente lo que el contrato evita al no dejar que `buylist` escriba en
 * la libreta.
 */
export interface AddressFormState {
  form: AddressInput;
  errors: Record<string, string>;
  set: <K extends keyof AddressInput>(key: K, value: AddressInput[K]) => void;
  submit: () => void;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  /** `'edit'` cuando se montó con `address` (el `submit` hace `PATCH`, no `POST`). */
  mode: 'create' | 'edit';
  /**
   * v1.80.12.5 (§M4-SHIP.19.25, §43.18m.1): el modo de la colonia que pinta el formulario. La validación
   * usa el texto de ese modo (§43.18m.7) y, en «todo a mano», exige municipio y estado.
   */
  geoMode: NeighborhoodMode;
  setGeoMode: (mode: NeighborhoodMode) => void;
  /** `true` si el error del servidor ya se pintó bajo un campo (no se repite abajo). */
  errorOnField: boolean;
}

export interface AddressFormOptions {
  /** Dirección a EDITAR (modo `PATCH`). Sin ella, alta (`POST`). */
  address?: AddressDTO;
  /** Prellenado del destinatario en alta (nunca en edición). */
  defaultRecipientFirstName?: string;
  defaultRecipientLastName?: string;
  /** Prellenado del teléfono en alta (nunca en edición). */
  defaultPhone?: string;
}

/** Campos que un `400 VALIDATION_ERROR {field}` puede señalar y que tienen control en el formulario. */
const FIELD_KEYS = new Set(['recipientName', 'recipientFirstName', 'recipientLastName', 'line1', 'line2', 'postalCode', 'neighborhood', 'city', 'state', 'phone', 'references']);

/**
 * El error del servidor que se pinta BAJO un campo. `null` ⇒ va abajo, genérico.
 * ⚠️ El `400` del `ValidationPipe` no trae `details.field` (`BACKEND_NOTES §58.2` punto 2): solo los
 * `400` del servicio (p. ej. `required_with_postal_code`) caen aquí.
 * v1.80.12.5 (§M4-SHIP.19.25.1): ⛔ ya no hay `422` geográficos (`NEIGHBORHOOD_NOT_IN_POSTAL_CODE` retirado,
 * `POSTAL_CODE_UNKNOWN` solo es el `404` del `GET`); `required_with_postal_code` puede nombrar también
 * `city`/`state`, y un `{max}` en `details` es «demasiado largo» (`geo.tooLong`, §43.18m.7).
 */
export function addressServerFieldError(
  error: unknown,
  t: (key: string, values?: Record<string, string>) => string,
  geoMode: NeighborhoodMode = 'list',
  nameCopy: NameCopy = nameCopyFor('es'),
): { field: string; message: string } | null {
  if (!(error instanceof ApiClientError)) return null;
  const d = error.details ?? {};
  if (error.code === 'VALIDATION_ERROR' && typeof d.field === 'string' && FIELD_KEYS.has(d.field)) {
    const geoField = d.field === 'neighborhood' || d.field === 'city' || d.field === 'state';
    if (geoField && (typeof d.max === 'number' || typeof d.max === 'string')) {
      return { field: d.field, message: t('geo.tooLong', { max: String(d.max) }) };
    }
    if (d.field === 'neighborhood') {
      const manual = geoMode === 'manualNeighborhood' || geoMode === 'manualAll';
      return { field: 'neighborhood', message: t(manual ? 'geo.neighborhoodTypeRequired' : 'geo.neighborhoodRequired') };
    }
    if (d.field === 'city') return { field: 'city', message: t('geo.cityRequired') };
    if (d.field === 'state') return { field: 'state', message: t('geo.stateRequired') };
    if (d.field === 'postalCode') return { field: 'postalCode', message: t('postalCodeInvalid') };
    if (d.field === 'phone') return { field: 'phone', message: t('phoneInvalid') };
    if (d.field === 'recipientFirstName' || d.field === 'recipientLastName') {
      const nameField = d.field === 'recipientFirstName' ? 'firstName' : 'lastName';
      return { field: d.field, message: nameErrorText(nameCopy, nameField, typeof d.reason === 'string' ? d.reason : undefined) };
    }
    if (d.field === 'line2') return { field: 'line2', message: t('line2TooLong', { max: String(LINE2_MAX) }) };
    if (d.field === 'references') return { field: 'references', message: t('referencesTooLong', { max: String(REFERENCES_MAX) }) };
    return { field: d.field, message: t('required') };
  }
  return null;
}

export function useAddressForm(
  onSaved: (saved: AddressDTO) => void,
  options: AddressFormOptions = {},
): AddressFormState {
  const t = useTranslations('addresses');
  const nameCopy = useNameCopy();
  const { address, defaultRecipientFirstName, defaultRecipientLastName, defaultPhone } = options;
  const blank = (): AddressInput => ({
    ...EMPTY_FORM,
    recipientFirstName: defaultRecipientFirstName ?? '',
    recipientLastName: defaultRecipientLastName ?? '',
    phone: defaultPhone ?? '',
  });
  const initial = (): AddressInput => (address ? formFromAddress(address) : blank());
  const [form, setForm] = useState<AddressInput>(initial);
  /** El cliente ya tocó el alta: lo escrito manda sobre lo que la cuenta traiga después. */
  const [touched, setTouched] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [geoMode, setGeoMode] = useState<NeighborhoodMode>('pending');
  const [errorOnField, setErrorOnField] = useState(false);

  // Si cambia la dirección que se edita (otro «Editar» sin desmontar), se rehidrata el formulario.
  // ⚠️ DURANTE el render, no en un efecto: los campos montan en el mismo pase que el `Modal` se abre, y con
  // un efecto montarían con el CP del formulario anterior y luego «verían» cambiar el CP — que es justo lo
  // que apaga CA-9 (la colonia guardada fuera de la lista abre a mano) y vacía municipio y estado.
  const addressId = address?.id;
  const [hydratedFor, setHydratedFor] = useState(addressId);
  if (hydratedFor !== addressId) {
    setHydratedFor(addressId);
    setForm(initial());
    setErrors({});
    setErrorOnField(false);
    setTouched(false);
  }
  // Paquete A: los datos de la cuenta (`GET /users/me`) pueden llegar DESPUÉS de montar (el retiro monta el modal
  // cerrado al cargar). Mismo patrón de render: si cambian y el alta sigue sin tocar, se rehidrata con ellos.
  const defaultsKey = `${defaultRecipientFirstName ?? ''}\u0000${defaultRecipientLastName ?? ''}\u0000${defaultPhone ?? ''}`;
  const [defaultsFor, setDefaultsFor] = useState(defaultsKey);
  if (defaultsFor !== defaultsKey) {
    setDefaultsFor(defaultsKey);
    if (!address && !touched) setForm(blank());
  }

  const mut = useMutation({
    mutationFn: (body: AddressInput) =>
      address ? updateAddress(address.id, body) : createAddress(body),
    onSuccess: (saved) => {
      setForm(blank());
      setTouched(false);
      setErrors({});
      setErrorOnField(false);
      onSaved(saved);
    },
    onError: (e) => {
      const onField = addressServerFieldError(e, t, geoMode, nameCopy);
      setErrorOnField(!!onField);
      if (!onField) return;
      setErrors((prev) => ({ ...prev, [onField.field]: onField.message }));
    },
  });

  function set<K extends keyof AddressInput>(key: K, value: AddressInput[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setTouched(true);
    // Tocar el campo retira su error.
    setErrors((e) => {
      if (!(key in e)) return e;
      const { [key as string]: _drop, ...rest } = e;
      return rest;
    });
  }

  function validate(): boolean {
    const e: Record<string, string> = {};
    // §NOMBRE-APELLIDO §6: reglas 1–4 sobre cada parte (sin regla 5: la dirección puede ser a nombre de otra persona).
    const firstErr = validateNamePart(form.recipientFirstName);
    if (firstErr) e.recipientFirstName = nameErrorText(nameCopy, 'firstName', firstErr);
    const lastErr = validateNamePart(form.recipientLastName);
    if (lastErr) e.recipientLastName = nameErrorText(nameCopy, 'lastName', lastErr);
    if (!form.line1.trim()) e.line1 = t('required');
    if ((form.line2 ?? '').trim().length > LINE2_MAX) e.line2 = t('line2TooLong', { max: String(LINE2_MAX) });
    if (!isPostalCode(form.postalCode)) e.postalCode = t('postalCodeInvalid');
    else {
      // §43.18m.7: el texto nombra lo que hay que hacer EN ESTE MODO (elegir de la lista o escribirla).
      const manual = geoMode === 'manualNeighborhood' || geoMode === 'manualAll';
      if (!form.neighborhood.trim()) e.neighborhood = t(manual ? 'geo.neighborhoodTypeRequired' : 'geo.neighborhoodRequired');
      if (geoMode === 'manualAll') {
        if (!form.city.trim()) e.city = t('geo.cityRequired');
        if (!form.state.trim()) e.state = t('geo.stateRequired');
      }
    }
    if (!isMxPhone(form.phone)) e.phone = t('phoneInvalid');
    if ((form.references ?? '').trim().length > REFERENCES_MAX) {
      e.references = t('referencesTooLong', { max: String(REFERENCES_MAX) });
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function submit() {
    if (!validate()) return;
    const references = (form.references ?? '').trim();
    // País fijo MX (envío solo nacional): el backend sigue siendo la puerta (422 ADDRESS_NOT_MX).
    mut.mutate({
      ...form,
      recipientFirstName: normalizeNamePart(form.recipientFirstName),
      recipientLastName: normalizeNamePart(form.recipientLastName),
      // §M4-SHIP.19.25.1: colonia de la lista o escrita, siempre texto con trim; municipio y estado SIEMPRE
      // viajan (del CP o escritos): con el CP en el catálogo el servidor los sobrescribe.
      neighborhood: form.neighborhood.trim(),
      city: form.city.trim(),
      state: form.state.trim(),
      postalCode: form.postalCode.trim(),
      phone: normalizeMxPhone(form.phone),
      // Alta: vacío ⇒ no se manda. Edición: vacío ⇒ `null` (borra la que hubiera).
      references: references !== '' ? references : address ? null : undefined,
      country: 'MX',
    });
  }

  return {
    form,
    errors,
    set,
    submit,
    isPending: mut.isPending,
    isError: mut.isError,
    error: mut.error,
    mode: address ? 'edit' : 'create',
    geoMode,
    setGeoMode,
    errorOnField,
  };
}

/** Campos del formulario de dirección. La ACCIÓN (guardar) la pone quien lo monta: el modal en su
 *  footer, el alta inline con su propio botón. `focusField`: foco inicial (acción «Completar» de una
 *  fila sin nombre, §33.10a, o de una dirección incompleta, v1.81).
 *
 *  v1.80.12.5 (§M4-SHIP.19.25, §43.18m): CP → colonia de la lista **o escrita** («Mi colonia no está») →
 *  municipio y estado del CP; sin lista (CP fuera del catálogo, catálogo vacío, consulta fallida) los tres se
 *  escriben. `references` opcional ≤ 70. */
export function AddressFormFields({
  state,
  focusField,
}: {
  state: AddressFormState;
  focusField?: AddressFocusField;
}) {
  const t = useTranslations('addresses');
  const getMessage = useErrorMessage();
  const nameCopy = useNameCopy();
  const { form, errors, set } = state;
  const recipientRef = useRef<HTMLInputElement>(null);
  const neighborhoodRef = useRef<HTMLInputElement | HTMLSelectElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!focusField) return;
    // Tras el foco inicial del `Modal` (efecto del padre, que corre DESPUÉS de éste): se difiere un tick.
    const id = window.setTimeout(() => {
      if (focusField === 'recipientName') recipientRef.current?.focus();
      else if (focusField === 'neighborhood' && neighborhoodRef.current && !neighborhoodRef.current.disabled) {
        neighborhoodRef.current.focus();
      } else {
        const target = focusField === 'neighborhood' ? 'postalCode' : focusField;
        formRef.current?.querySelector<HTMLInputElement>(`[data-field="${target}"] input`)?.focus();
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [focusField]);
  return (
    // Paquete A (4): `<form>` para el autocompletado del navegador; el envío no navega (guardar es el botón de quien
    // monta: el pie del modal o el del alta inline, ambos FUERA del formulario).
    <form ref={formRef} noValidate onSubmit={(e) => e.preventDefault()} className="flex flex-col gap-4">
      {/* v1.67: el destinatario va PRIMERO, encima de «Calle y número» (§33.10a). */}
      {/* §NOMBRE-APELLIDO §6: Nombre y Apellidos separados (la guía y el paquete llevan el nombre completo). */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          ref={recipientRef}
          label={nameCopy.firstName}
          name="recipientFirstName"
          autoComplete="shipping given-name"
          value={form.recipientFirstName}
          onChange={(e) => set('recipientFirstName', e.target.value)}
          error={errors.recipientFirstName}
          required
        />
        <Input
          label={nameCopy.lastName}
          name="recipientLastName"
          autoComplete="shipping family-name"
          value={form.recipientLastName}
          onChange={(e) => set('recipientLastName', e.target.value)}
          error={errors.recipientLastName}
          hint={errors.recipientLastName ? undefined : t('recipientNameHint')}
          required
        />
      </div>
      <Input
        label={t('line1')}
        autoComplete="shipping address-line1"
        value={form.line1}
        onChange={(e) => set('line1', e.target.value)}
        error={errors.line1}
      />
      <Input
        label={t('line2')}
        autoComplete="shipping address-line2"
        value={form.line2 ?? ''}
        onChange={(e) => set('line2', e.target.value)}
        error={errors.line2}
      />
      <div data-field="postalCode" className="flex flex-col gap-4">
        <PostalCodeNeighborhoodFields
          ref={neighborhoodRef}
          postalCode={form.postalCode}
          neighborhood={form.neighborhood}
          city={form.city}
          state={form.state}
          onPostalCode={(v) => set('postalCode', v)}
          onNeighborhood={(v) => set('neighborhood', v)}
          onCity={(v) => set('city', v)}
          onState={(v) => set('state', v)}
          onModeChange={state.setGeoMode}
          postalCodeError={errors.postalCode}
          neighborhoodError={errors.neighborhood}
          cityError={errors.city}
          stateError={errors.state}
        />
      </div>
      {/* §43.18b: las referencias acompañan al lugar (van antes que el teléfono, como §43.2b). */}
      <Textarea
        label={t('references')}
        hint={t('referencesHint', { max: String(REFERENCES_MAX) })}
        rows={2}
        counter={{ max: REFERENCES_MAX }}
        value={form.references ?? ''}
        onChange={(e) => set('references', e.target.value)}
        error={errors.references}
      />
      <div data-field="phone">
        <Input
          label={t('phone')}
          type="tel"
          inputMode="tel"
          autoComplete="shipping tel"
          value={form.phone}
          onChange={(e) => set('phone', e.target.value)}
          hint={errors.phone ? undefined : t('phoneHint')}
          error={errors.phone}
        />
      </div>
      {/* País fijo MX (envío solo nacional en el MVP). */}
      <div className="flex flex-col">
        <span className="eyebrow">{t('country')}</span>
        <p className="mt-3 border-b border-border-strong pb-3 text-base text-text">{t('countryMx')}</p>
      </div>
      <label className="flex items-center gap-3 text-sm text-text">
        <input
          type="checkbox"
          checked={!!form.isDefault}
          onChange={(e) => set('isDefault', e.target.checked)}
          className="h-4 w-4 shrink-0 cursor-pointer appearance-none border border-border-strong checked:border-text checked:bg-text"
        />
        {t('makeDefault')}
      </label>
      {state.isError && !state.errorOnField && (
        <p role="alert" className="font-mono text-xs text-accent">
          {getMessage(state.error)}
        </p>
      )}
    </form>
  );
}

/**
 * Modal de alta/edición. Exportado para que el retiro (§33.10b) pueda ofrecer «Completar» inline
 * sobre la dirección elegida sin duplicar el formulario. Con `address` es edición («Editar
 * dirección», `PATCH`); sin ella, alta («Nueva dirección», `POST`).
 */
export function AddressFormModal({
  open,
  address,
  focusField,
  completeMissing,
  defaultRecipientFirstName,
  defaultRecipientLastName,
  defaultPhone,
  onClose,
  onSaved,
}: {
  open: boolean;
  address?: AddressDTO;
  focusField?: AddressFocusField;
  /**
   * §43.18g · **modo completar** (fila «Dirección incompleta» y bloque del retiro): título «Completar
   * dirección» y, encima de los campos, qué falta y que lo guardado queda en la libreta. `[]` ⇒ genérico.
   */
  completeMissing?: AddressIncompleteField[];
  defaultRecipientFirstName?: string;
  defaultRecipientLastName?: string;
  defaultPhone?: string;
  onClose: () => void;
  onSaved: (saved: AddressDTO) => void;
}) {
  const t = useTranslations('addresses');
  const missingText = useMissingText();
  const state = useAddressForm(onSaved, { address, defaultRecipientFirstName, defaultRecipientLastName, defaultPhone });
  const completing = !!address && completeMissing !== undefined;
  const introMissing = completing ? missingText(completeMissing) : '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={completing ? t('incomplete.cta') : address ? t('editTitle') : t('newTitle')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button variant="primary" loading={state.isPending} onClick={state.submit}>
            {t('save')}
          </Button>
        </>
      }
    >
      {completing && (
        <p className="mb-4 text-sm text-text" data-testid="address-complete-intro">
          {introMissing ? t('incomplete.formIntro', { missing: introMissing }) : t('incomplete.formIntroGeneric')}
        </p>
      )}
      <AddressFormFields state={state} focusField={open ? focusField : undefined} />
    </Modal>
  );
}
