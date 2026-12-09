'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { updateMe } from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { LocaleToggle } from '@/components/ui/LocaleToggle';
import { normalizeMxPhone } from '@/lib/phone';
import type { UserDTO } from '@/types/contract';
import { PersonNameFields, usePersonNameForm } from '@/components/domain/PersonNameFields';
import { splitRecipientName } from '@/components/domain/AddressManager';
import { SaveStatus, SectionShell } from './SectionShell';

/**
 * Lo que arranca en las casillas: lo guardado, si no la sugerencia del servidor (`nameSuggestion`, solo con `nameRequired`) y,
 * para quien aún no tiene la pareja pero sí un `name` escrito por él, ese nombre partido (1.ª palabra ⇒ nombre) para confirmar.
 * Un nombre fabricado del correo (`derived`) NUNCA se propone.
 */
function initialNameOf(user: UserDTO): { firstName: string; lastName: string } {
  if (user.firstName && user.lastName) return { firstName: user.firstName, lastName: user.lastName };
  if (user.nameSuggestion) return user.nameSuggestion;
  // `nameRequired` sin sugerencia (parece usuario o correo): casillas vacías, nunca se adivina.
  if (user.nameRequired) return { firstName: '', lastName: '' };
  if (user.nameSource === 'derived' || !user.name) return { firstName: '', lastName: '' };
  const { first, last } = splitRecipientName(user.name);
  return { firstName: first, lastName: last };
}

/**
 * a · Datos personales (`#profile`, DESIGN_SYSTEM §33.6a). Su propio formulario, «Guardar» solo
 * con cambios; el aviso de nombre derivado se decide por `user.nameSource === 'derived'` (contrato
 * v1.67 — la heurística por `authProvider` queda retirada) y va en `aria-describedby` del campo.
 */
export function ProfileSection({
  user,
  focusNameOnMount,
}: {
  user: UserDTO;
  /** Llegó por `#profile`: con nombre derivado, el campo arranca con el foco (§33.6a). */
  focusNameOnMount?: boolean;
}) {
  const t = useTranslations('account.profile');
  const tAcc = useTranslations('account');
  const qc = useQueryClient();
  // §NOMBRE-APELLIDO: casillas separadas; el servidor deriva `name` (NA-6) y nunca se escribe `name` suelto.
  const initialName = initialNameOf(user);
  const nameForm = usePersonNameForm(initialName, { email: user.email, username: user.username });
  const { set: setNamePart } = nameForm;
  const [phone, setPhone] = useState(user.phone ?? '');
  const [errors, setErrors] = useState<{ phone?: string }>({});
  const [saved, setSaved] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const derivedNoteId = useId();
  const hintId = useId();

  // Si el servidor devuelve otro valor (p. ej. tras un refetch de `me`), resincroniza los campos
  // que el usuario no está editando.
  useEffect(() => {
    setNamePart('firstName', initialName.firstName);
    setNamePart('lastName', initialName.lastName);
    setPhone(user.phone ?? '');
  }, [initialName.firstName, initialName.lastName, user.phone, setNamePart]);

  const derived = user.nameSource === 'derived';
  /**
   * tester-e2e sobre `2f136542`: `derived` también lo es la cuenta nacida en el carrito con solo el correo, que nunca
   * usó Google. «porque Google no nos dio tu nombre» solo es verdad si la cuenta la creó Google: `authProvider`
   * (`GET /users/me` lo trae siempre; el account-linking no lo cambia ni toca `nameSource`, contrato POST
   * /auth/google). Ausente o `local` ⇒ texto neutro (falla hacia lo que nunca miente).
   */
  const derivedNoteKey = user.authProvider === 'google' ? 'name.derivedFromEmail' : 'name.derivedFromEmailLocal';
  /**
   * M-3 (QA sobre `da6d910e`): una cuenta SIN correo es siempre del equipo (CHECK 2 de §M6-U.1: cliente
   * ⇒ correo). A esa cuenta no le escribimos correos, no tiene envíos y no vende (§M6-U.8 (c)): los
   * textos de cliente «Así te llamamos en los correos y en tus envíos» y «Sin celular. Lo necesitas
   * para vender.» le mienten. Se ocultan (sin copy nuevo: §42.8 no define uno para el equipo).
   */
  const withoutEmail = user.email == null;

  useEffect(() => {
    if (focusNameOnMount && derived) nameRef.current?.focus();
  }, [focusNameOnMount, derived]);

  const nameDirty = nameForm.firstName !== initialName.firstName || nameForm.lastName !== initialName.lastName;
  const dirty = nameDirty || phone !== (user.phone ?? '');
  // Con nombre derivado o incompleto el botón se habilita aunque no haya cambios: el usuario viene a confirmarlo.
  const canSave = dirty || derived || user.nameRequired === true;

  const mut = useMutation({
    mutationFn: (input: { firstName?: string; lastName?: string; phone?: string }) => updateMe(input),
    onSuccess: (me) => {
      setSaved(true);
      setErrors({});
      qc.setQueryData(['me'], me);
      qc.invalidateQueries({ queryKey: ['me'] });
    },
    onError: (err) => {
      if (err instanceof ApiClientError && err.code === 'VALIDATION_ERROR') {
        const field = err.details?.field;
        // Nombre y apellidos: el motivo exacto del servidor bajo su casilla.
        if (nameForm.applyServerError(err)) return;
        if (field === 'phone') setErrors({ phone: t('phone.invalid') });
      }
      // §CELULAR: el servidor nunca deja vaciar ni guardar un celular inválido.
      if (err instanceof ApiClientError && err.code === 'PHONE_INVALID') setErrors({ phone: t('phone.invalid') });
    },
  });

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaved(false);
    const next: { firstName?: string; lastName?: string; phone?: string } = {};
    // Solo se valida lo que cambió o hay que confirmar (una cuenta anterior sin nombre puede guardar su celular: la puerta lo pide).
    const nameNeeded = nameDirty || derived || user.nameRequired === true;
    if (nameNeeded && !nameForm.touchAll()) return;
    // §CELULAR: ya no se puede vaciar; se valida con el mismo helper que el servidor y se manda normalizado.
    const phoneNorm = normalizeMxPhone(phone);
    const phoneChanged = phone !== (user.phone ?? '');
    // Solo se valida lo que cambió: una cuenta anterior sin celular puede guardar su nombre (la puerta del layout lo pide).
    if (phoneChanged && !phoneNorm) return setErrors({ phone: t('phone.invalid') });
    setErrors({});
    // El nombre viaja siempre en pareja (uno solo ⇒ 400 `pair_required`), solo si cambió o si hay que confirmarlo.
    if (nameNeeded) Object.assign(next, nameForm.value);
    if (phoneChanged && phoneNorm) next.phone = phoneNorm;
    mut.mutate(next);
  }

  function onLocaleChange(locale: 'es' | 'en') {
    // Idioma: cambia al instante (sin «Guardar»); persiste en `User.locale`. Con temporal activa
    // el guard bloquea `PATCH /users/me` (403): no se llama para no rebotar al usuario.
    if (user.mustChangePassword) return;
    void updateMe({ locale }).catch(() => {
      /* la ruta ya cambió; el idioma persistido se reintenta en el siguiente cambio */
    });
  }

  return (
    <SectionShell id="profile" title={t('title')}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
        <div>
          <PersonNameFields
            ref={nameRef}
            form={nameForm}
            idPrefix="profile-name"
            className="grid gap-6 sm:grid-cols-2 sm:gap-5"
            firstDescribedBy={[withoutEmail ? '' : hintId, derived ? derivedNoteId : ''].filter(Boolean).join(' ') || undefined}
          />
          {!withoutEmail && (
            <p id={hintId} className="mt-2 font-mono text-xs text-muted">
              {t('name.hint')}
            </p>
          )}
          {derived && (
            <p
              id={derivedNoteId}
              data-testid="name-derived-note"
              className="mt-3 border-l-2 border-accent pl-4 text-sm leading-relaxed text-muted"
            >
              {t(derivedNoteKey)}
            </p>
          )}
        </div>

        <div>
          {phone === '' && !errors.phone && !withoutEmail && (
            <p className="mb-2 font-mono text-[11px] uppercase tracking-label text-accent">
              {t('phone.missing')}
            </p>
          )}
          <Input
            label={t('phone.label')}
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setSaved(false);
            }}
            hint={t('phone.hint')}
            error={errors.phone}
          />
        </div>

        <div className="flex flex-col">
          <span className="eyebrow" id="profile-locale-label">
            {t('locale.label')}
          </span>
          <div className="mt-3" aria-labelledby="profile-locale-label">
            <LocaleToggle onChange={onLocaleChange} />
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            loading={mut.isPending}
            disabled={!canSave}
            className="w-full sm:w-auto"
          >
            {mut.isPending ? tAcc('saving') : tAcc('save')}
          </Button>
          <SaveStatus saved={saved && !mut.isPending} error={mut.isError && !errors.phone && !nameForm.shown.firstName && !nameForm.shown.lastName ? mut.error : null} />
        </div>
      </form>
    </SectionShell>
  );
}
