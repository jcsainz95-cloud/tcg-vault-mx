'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { login, registerEmailOnly } from '@/lib/api';
import { normalizeMxPhone, normalizePhoneInput, shouldShowPhoneError } from '@/lib/phone';
import { trackSignupPhone } from '@/lib/api/google-signup';
import { ApiClientError } from '@/lib/api-client';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Banner } from '@/components/ui/Banner';
import { useErrorMessage } from '@/components/ui/QueryState';
import { useForgotPassword } from '@/hooks/useForgotPassword';
import { GoogleSignInButton } from '@/components/domain/GoogleSignInButton';
import { PersonNameFields, usePersonNameForm } from '@/components/domain/PersonNameFields';
import { validateFirstLast } from '@/lib/person-name/validate';
import { PrivacySiteNote } from '@/components/legal/PrivacyNoticeLink';
import type { Locale } from '@/types/contract';

export interface InlineAuthPanelProps {
  variant: 'login' | 'register';
  /** correo ya capturado como invitado (se preserva al cambiar de vía, criterio 46) */
  defaultEmail?: string;
  /** etiqueta del botón principal (el upsell usa "Crear cuenta y guardar en bóveda") */
  submitLabel?: string;
  /** cambio de formulario DENTRO del mismo panel (no navega, no pierde datos) */
  onSwitchVariant?: () => void;
  switchLabel?: string;
  /** el padre re-cotiza y continúa el flujo donde estaba (nunca navega) */
  onSuccess: () => void;
  /**
   * §CELULAR-ALTA §6.3: el celular del comprador ya capturado en el checkout. Con uno válido, el alta solo-correo lo usa
   * sin pedir nada; ausente o inválido ⇒ el panel de ALTA pide el celular (ninguna cuenta nace sin él).
   */
  phone?: string;
  /**
   * §NOMBRE-APELLIDO NA-3: nombre y apellidos del comprador ya capturados en el checkout. Si pasan la validación el alta
   * solo-correo los usa sin pedir nada; ausentes o inválidos ⇒ el panel de ALTA pide las dos casillas.
   */
  buyerName?: { firstName: string; lastName: string };
}

/**
 * Panel de identidad INLINE del checkout (DESIGN_SYSTEM §15.2 y §15.4).
 *
 * §CTA (API_CONTRACT §CTA.4, criterios 969/970, v1.117): «Crear cuenta» pide **solo el correo**
 * (`POST /auth/register/email-only`) más la leyenda del 504; ⛔ ni nombre, ni contraseña, ni celular. La contraseña y
 * el nombre llegan después, por el correo «Termina tu cuenta» o desde «Mi cuenta». Con `409 EMAIL_TAKEN` (P-CTA-3, el
 * dueño: se revela) se ofrece **«Ingresar a cuenta»** —la entrada de este mismo panel con el correo ya escrito: no
 * navega, así que al entrar el checkout sigue con el carrito intacto— y **«¿Olvidaste tu contraseña?»**
 * (`forgot-password` con ese correo, sin salir). ⛔ El `409` no guarda sesión (lo garantiza `registerEmailOnly`).
 *
 * Por qué NO se reusa `components/domain/AuthForm`: ese componente **navega** al terminar
 * (`router.push(destForRole(...))`) y no expone un `onSuccess`, así que dentro del checkout
 * expulsaría al usuario de `/checkout` — justo lo que §15.2 prohíbe ("se renderizan inline,
 * no navegan"). Este panel usa las MISMAS funciones de API (lib/api, contrato §1/§CTA) y el MISMO
 * `GoogleSignInButton` (§6.7); no duplica lógica de sesión: la persistencia la sigue haciendo
 * `persistSession` dentro de lib/api. Ver FRONTEND_NOTES.
 */
export function InlineAuthPanel({
  variant,
  defaultEmail,
  submitLabel,
  onSwitchVariant,
  switchLabel,
  onSuccess,
  phone,
  buyerName,
}: InlineAuthPanelProps) {
  const t = useTranslations('auth');
  const te = useTranslations('auth.emailOnly');
  const locale = useLocale() as Locale;
  const getMessage = useErrorMessage();
  const [email, setEmail] = useState(defaultEmail ?? '');
  const [password, setPassword] = useState('');
  // §CELULAR-ALTA: celular propio del panel solo cuando el checkout no trae uno válido.
  const [ownPhone, setOwnPhone] = useState('');
  const [phoneError, setPhoneError] = useState(false);
  const [phoneBlurred, setPhoneBlurred] = useState(false);
  const tp = useTranslations('auth.phoneSignup');
  const knownPhone = normalizeMxPhone(phone ?? '');
  const nameForm = usePersonNameForm(buyerName, { email });
  const knownName = buyerName ? validateFirstLast(buyerName, { email }).value : null;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { status: resetState, send: sendResetTo, reset: clearReset } = useForgotPassword();
  /**
   * N-13 · cuando el alta devuelve `409 EMAIL_TAKEN` ofrecemos entrar con el MISMO correo, sin sacar al usuario de
   * `/checkout` (§15.2). Marcamos el caso para pintar «Ingresar a cuenta» y, donde el padre NO controla la variante
   * vía `onSwitchVariant` (línea T4 del checkout de invitado y confirmación de pedido), conmutamos a login con un
   * override local. En el upsell —que ya controla la variante— delegamos en `onSwitchVariant` para no tener dos
   * switches en pugna.
   */
  const [emailTaken, setEmailTaken] = useState(false);
  const [variantOverride, setVariantOverride] = useState<'login' | 'register' | null>(null);
  const [focusPasswordOnLogin, setFocusPasswordOnLogin] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  const activeVariant = variantOverride ?? variant;
  // §CELULAR-ALTA §6.9: el alta (solo-correo) del checkout se mostró (sin el celular).
  useEffect(() => {
    if (activeVariant === 'register') trackSignupPhone('shown', 'checkout');
  }, [activeVariant]);

  // Si el padre reasigna la variante (p. ej. el switch del upsell), el override local deja
  // de mandar: así nunca conviven dos fuentes de verdad contradictorias.
  useEffect(() => {
    setVariantOverride(null);
  }, [variant]);

  // Al conmutar a login por EMAIL_TAKEN, el correo ya está escrito: enfocamos lo único que
  // falta, la contraseña.
  useEffect(() => {
    if (activeVariant === 'login' && focusPasswordOnLogin) {
      passwordRef.current?.focus();
      setFocusPasswordOnLogin(false);
    }
  }, [activeVariant, focusPasswordOnLogin]);

  function offerLogin() {
    // Conserva el correo (vive en el estado del panel) y limpia el aviso del alta fallida.
    setError(null);
    setEmailTaken(false);
    clearReset();
    setFocusPasswordOnLogin(true);
    if (onSwitchVariant) onSwitchVariant();
    else setVariantOverride('login');
  }

  /**
   * «¿Olvidaste tu contraseña?» del `409`: `forgot-password` con ese correo, sin salir (respuesta genérica). 5xx o red
   * ⇒ `Banner danger` `auth.emailOnly.resetError` y el botón sigue para reintentar (TL-CTA-9, §CTA-UX.3b).
   */
  function sendReset() {
    void sendResetTo(email.trim());
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setEmailTaken(false);
    clearReset();
    setLoading(true);
    try {
      if (activeVariant === 'login') await login({ email, password });
      else {
        const phoneToSend = knownPhone ?? normalizeMxPhone(ownPhone);
        if (!phoneToSend) {
          setPhoneError(true);
          setLoading(false);
          return;
        }
        if (!knownName && !nameForm.touchAll()) {
          setLoading(false);
          return;
        }
        const nameToSend = knownName ?? nameForm.value!;
        await registerEmailOnly({ email: email.trim(), locale, phone: phoneToSend, ...nameToSend });
        trackSignupPhone('done', 'checkout');
      }
      onSuccess();
    } catch (err) {
      // 409 EMAIL_TAKEN (970, P-CTA-3): el correo tiene cuenta ⇒ «Ingresar a cuenta» y «¿Olvidaste tu contraseña?».
      if (err instanceof ApiClientError && err.code === 'EMAIL_TAKEN' && activeVariant === 'register') {
        setError(te('taken'));
        setEmailTaken(true);
      } else if (activeVariant === 'register' && nameForm.applyServerError(err)) {
        // motivo del servidor bajo su casilla
      } else {
        setError(getMessage(err));
      }
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col">
      {error && (
        // §CTA-UX.2: el `409` es informativo (el cliente no se equivocó) ⇒ `info`; cualquier otro error, `warning`.
        <Banner variant={emailTaken ? 'info' : 'warning'} role="status" className="mb-6">
          <span data-testid="inline-auth-error">{error}</span>
          {/* 970: «Ingresar a cuenta» = login INLINE con el correo puesto (no abandona el checkout, §15.2) y
              «¿Olvidaste tu contraseña?» = `forgot-password` aquí mismo. Solo en el alta. */}
          {emailTaken && activeVariant === 'register' && (
            <span className="mt-2 flex flex-wrap items-center gap-x-6">
              <button
                type="button"
                onClick={offerLogin}
                className="inline-flex min-h-[44px] items-center text-left text-sm text-text underline underline-offset-4 hover:text-accent"
              >
                {te('login')}
              </button>
              {resetState === 'sent' ? (
                <span role="status" className="text-sm text-muted">
                  {te('resetSent')}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={sendReset}
                  disabled={resetState === 'sending'}
                  className="inline-flex min-h-[44px] items-center text-left text-sm text-text underline underline-offset-4 hover:text-accent"
                >
                  {t('forgotPassword')}
                </button>
              )}
              {resetState === 'rateLimited' && (
                // §CTA-UX.2: el tope va en tinta (contraste de `text-warning` sobre el aviso no medido).
                <span role="alert" className="block w-full text-sm text-text">
                  {te('resetRateLimited')}
                </span>
              )}
            </span>
          )}
        </Banner>
      )}
      {/* TL-CTA-9: fuera del aviso informativo (un `alert` dentro de un `status` no se anuncia bien). */}
      {emailTaken && activeVariant === 'register' && resetState === 'error' && (
        <Banner variant="danger" role="alert" className="mb-6">
          {te('resetError')}
        </Banner>
      )}

      <div className="[&>*]:mt-6 first:[&>*]:mt-0">
        <Input
          label={t('email')}
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          spellCheck={false}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          // §CTA-UX.2: sin la ayuda el cliente no sabe qué sigue tras dar solo el correo (`aria-describedby` vía `hint`).
          hint={activeVariant === 'register' ? te('hint') : undefined}
          required
        />
        {/* §NOMBRE-APELLIDO NA-3: solo si el checkout no trae un nombre y apellidos válidos. */}
        {activeVariant === 'register' && !knownName && (
          <PersonNameFields form={nameForm} idPrefix="inline-name" className="grid gap-6" />
        )}
        {/* §CELULAR-ALTA §6.3: solo si el checkout no trae un celular válido. */}
        {activeVariant === 'register' && !knownPhone && (
          <Input
            label={t('phone')}
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            prefix="+52"
            value={ownPhone}
            onChange={(e) => {
              setPhoneError(false);
              setOwnPhone(normalizePhoneInput(e.target.value));
            }}
            onBlur={() => setPhoneBlurred(true)}
            error={phoneError || shouldShowPhoneError(ownPhone, phoneBlurred) ? tp('error') : undefined}
            required
          />
        )}
        {/* 969: el alta del carrito NO pide contraseña (llega después, por el correo o desde «Mi cuenta»). */}
        {activeVariant === 'login' && (
          <Input
            ref={passwordRef}
            label={t('password')}
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        )}
      </div>

      <Button type="submit" variant="primary" loading={loading} className="mt-8 w-full">
        {loading
          ? t('loading')
          : (activeVariant === 'login' ? t('loginCta') : (submitLabel ?? t('registerCta')))}
      </Button>

      {/* 969 + 504 (LIVE-8 sitio 2a): la leyenda de Términos y Aviso, bajo «Crear cuenta» y ANTES de Google. */}
      {activeVariant === 'register' && (
        <PrivacySiteNote site="register" className="mt-4 text-[13px] leading-[1.6] text-muted" />
      )}

      {/* Divisor "o / or": Google es alternativa neutra, no compite como CTA (§6.7). */}
      <div className="mt-7 flex items-center gap-4" aria-hidden>
        <span className="h-px flex-1 bg-border-strong" />
        <span className="font-mono text-[11px] text-muted">{t('dividerOr')}</span>
        <span className="h-px flex-1 bg-border-strong" />
      </div>
      <div className="mt-5">
        <GoogleSignInButton onSuccess={() => onSuccess()} />
      </div>

      {onSwitchVariant && switchLabel && (
        <button
          type="button"
          onClick={onSwitchVariant}
          className="mt-7 self-start border-b border-accent pb-0.5 text-sm text-accent hover:border-text hover:text-text"
        >
          {switchLabel}
        </button>
      )}
    </form>
  );
}
