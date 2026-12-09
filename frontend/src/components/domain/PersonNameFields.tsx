'use client';

import { forwardRef, useCallback, useState } from 'react';
import { Input } from '@/components/ui/Input';
import { ApiClientError } from '@/lib/api-client';
import { nameErrorText, useNameCopy } from '@/lib/person-name/copy';
import {
  validateFirstLast,
  type NameAccountContext,
  type NameField,
  type NamePairErrors,
  type NameReason,
} from '@/lib/person-name/validate';

/**
 * §NOMBRE-APELLIDO · estado + validación de las dos casillas (Nombre / Apellidos). Refleja `assertFirstLastName` del
 * servidor; el servidor manda: un `400 VALIDATION_ERROR` con `details.field/reason` se pinta en su casilla.
 * Los errores locales solo salen tras tocar la casilla (blur) o al intentar enviar, no mientras se teclea por primera vez.
 */
export function usePersonNameForm(initial?: { firstName?: string; lastName?: string }, ctx?: NameAccountContext) {
  const [firstName, setFirst] = useState(initial?.firstName ?? '');
  const [lastName, setLast] = useState(initial?.lastName ?? '');
  const [touched, setTouched] = useState<Record<NameField, boolean>>({ firstName: false, lastName: false });
  const [server, setServer] = useState<NamePairErrors>({});

  const result = validateFirstLast({ firstName, lastName }, ctx);

  const set = useCallback((field: NameField, v: string) => {
    (field === 'firstName' ? setFirst : setLast)(v);
    setServer((s) => (s[field] ? { ...s, [field]: undefined } : s));
  }, []);
  /** Vuelve al estado inicial vacío (reabrir un diálogo): valores, `touched` y errores del servidor. */
  const reset = useCallback(() => {
    setFirst('');
    setLast('');
    setTouched({ firstName: false, lastName: false });
    setServer({});
  }, []);
  const blur = useCallback((field: NameField) => setTouched((t) => ({ ...t, [field]: true })), []);
  /** Llamar al enviar: marca ambas casillas y dice si se puede enviar. */
  const touchAll = useCallback(() => {
    setTouched({ firstName: true, lastName: true });
    return result.ok;
  }, [result.ok]);
  /** `true` si el error era de nombre y ya quedó pintado en su casilla. */
  const applyServerError = useCallback((err: unknown): boolean => {
    if (!(err instanceof ApiClientError)) return false;
    const raw = err.details?.field;
    // Retiros: el servidor etiqueta `recipientFirstName` / `recipientLastName`.
    const field: NameField | undefined =
      raw === 'firstName' || raw === 'recipientFirstName' ? 'firstName' : raw === 'lastName' || raw === 'recipientLastName' ? 'lastName' : undefined;
    if ((err.code === 'VALIDATION_ERROR' || err.code === 'NAME_REQUIRED') && field) {
      setTouched({ firstName: true, lastName: true });
      setServer({ [field]: (err.details?.reason as NameReason | undefined) ?? 'bad_chars' });
      return true;
    }
    return false;
  }, []);

  const shown: NamePairErrors = {
    firstName: server.firstName ?? (touched.firstName ? result.errors.firstName : undefined),
    lastName: server.lastName ?? (touched.lastName ? result.errors.lastName : undefined),
  };
  return {
    firstName,
    lastName,
    set,
    reset,
    blur,
    touchAll,
    applyServerError,
    shown,
    ok: result.ok,
    value: result.value,
  };
}

export type PersonNameForm = ReturnType<typeof usePersonNameForm>;

/** Las dos casillas separadas. `ref` recibe el foco inicial cuando se quiere (puerta). */
export const PersonNameFields = forwardRef<
  HTMLInputElement,
  { form: PersonNameForm; idPrefix?: string; hints?: boolean; className?: string; firstDescribedBy?: string; audience?: 'self' | 'admin' }
>(function PersonNameFields({ form, idPrefix = 'person', hints = false, className, firstDescribedBy, audience = 'self' }, firstRef) {
  const copy = useNameCopy();
  return (
    <div className={className ?? 'grid gap-8 sm:grid-cols-2 sm:gap-5'} data-testid="person-name-fields">
      <Input
        ref={firstRef}
        id={`${idPrefix}-first`}
        label={copy.firstName}
        name="firstName"
        autoComplete="given-name"
        {...(firstDescribedBy && !form.shown.firstName ? { 'aria-describedby': firstDescribedBy } : {})}
        maxLength={80}
        aria-required="true"
        hint={hints ? copy.firstNameHint : undefined}
        value={form.firstName}
        onChange={(e) => form.set('firstName', e.target.value)}
        onBlur={() => form.blur('firstName')}
        error={form.shown.firstName ? nameErrorText(copy, 'firstName', form.shown.firstName, audience) : undefined}
      />
      <Input
        id={`${idPrefix}-last`}
        label={copy.lastName}
        name="lastName"
        autoComplete="family-name"
        maxLength={80}
        aria-required="true"
        hint={hints ? copy.lastNameHint : undefined}
        value={form.lastName}
        onChange={(e) => form.set('lastName', e.target.value)}
        onBlur={() => form.blur('lastName')}
        error={form.shown.lastName ? nameErrorText(copy, 'lastName', form.shown.lastName, audience) : undefined}
      />
    </div>
  );
});
