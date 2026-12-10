'use client';

import { useId, useRef, useState } from 'react';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import { CARD_SHOW } from '@/content/card-show';
import { postNotify, VENDOR_GAMES, type NotifyBody, type NotifyKind, type VendorGame } from '@/lib/api/card-show-page';
import { FORM_MESSAGES, Honeypot, PrivacyCheckbox, errorField, errorMessage, focusFirstInvalid, isEmail, isPhone, useFormTokens } from '../_components/form-shared';
import { PAGE_COPY } from '@/content/card-show-page';

type Errs = Partial<Record<'kind' | 'email' | 'firstName' | 'lastName' | 'phone' | 'brand' | 'vendorGame' | 'adult' | 'consent', string>>;
/** Mismas listas blancas y topes que `card-show.dto.ts` (nombre 80; negocio 80, sin «http»). */
const PERSON_NAME_RE = /^[\p{L}\p{M} .'-]+$/u;
const BRAND_RE = /^[\p{L}\p{M}\d .,'&/-]+$/u;
const NAME_MAX = 80;
const KINDS: readonly NotifyKind[] = ['attendee', 'vendor', 'sponsor'];

/**
 * «Avísame del próximo» (`POST /card-show/notify`, §CS-RECUPERA CSR-2..4): UN formulario con selector «Soy» sin valor por defecto.
 * Asistente: solo correo. Vendedor/Patrocinador: nombre, apellidos, celular, correo y negocio (vendedor, juego opcional) + «Tengo 18 años o más».
 * Sin campo «Estado». El `202` no revela si el correo ya existía: SIEMPRE el mismo mensaje de éxito.
 * Con `preview` (vista previa del panel) el formulario se pinta pero no envía.
 */
export function NotifyForm({ preview = false }: { preview?: boolean }) {
  const c = PAGE_COPY.notify;
  const kindId = useId();
  const [kind, setKind] = useState<NotifyKind | null>(null);
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [brand, setBrand] = useState('');
  const [game, setGame] = useState<VendorGame | ''>('');
  const [adult, setAdult] = useState(false);
  const [consent, setConsent] = useState(false);
  const [hp, setHp] = useState('');
  const [status, setStatus] = useState<'idle' | 'pending' | 'done' | 'error'>('idle');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [errs, setErrs] = useState<Errs>({});
  const { prime, withToken } = useFormTokens('leads');
  const formRef = useRef<HTMLFormElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const biz = kind === 'vendor' || kind === 'sponsor';
  const clear = (k: keyof Errs) => setErrs((p) => ({ ...p, [k]: undefined }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (preview) return;
    setErrorText(null);
    const next: Errs = {};
    if (!kind) next.kind = c.needKind;
    if (!isEmail(email)) next.email = FORM_MESSAGES.needEmail;
    if (biz) {
      if (!firstName.trim()) next.firstName = c.needFirstName;
      else if (!PERSON_NAME_RE.test(firstName.trim())) next.firstName = c.badName;
      if (!lastName.trim()) next.lastName = c.needLastName;
      else if (!PERSON_NAME_RE.test(lastName.trim())) next.lastName = c.badName;
      if (!isPhone(phone)) next.phone = FORM_MESSAGES.needPhone;
      if (!brand.trim()) next.brand = c.needBrand;
      else if (brand.trim().length > NAME_MAX || !BRAND_RE.test(brand.trim()) || /http/i.test(brand)) next.brand = c.badBrand;
      if (!adult) next.adult = c.needAdult;
    }
    if (!consent) next.consent = FORM_MESSAGES.needConsent;
    setErrs(next);
    if (Object.keys(next).length > 0) {
      requestAnimationFrame(() => focusFirstInvalid(formRef.current));
      return;
    }
    setStatus('pending');
    try {
      await withToken((token) => {
        const body: NotifyBody = { email: email.trim(), consent: true, formToken: token, website: hp, kind: kind as NotifyKind };
        if (biz) {
          body.firstName = firstName.trim();
          body.lastName = lastName.trim();
          body.phone = phone.trim();
          body.brand = brand.trim();
          body.adult = true;
          if (kind === 'vendor' && game) body.vendorGame = game;
        }
        return postNotify(body);
      });
      setStatus('done');
      requestAnimationFrame(() => doneRef.current?.focus());
    } catch (err) {
      const f = errorField(err);
      const fieldMsg: Errs = { firstName: c.badName, lastName: c.badName, brand: c.badBrand, phone: FORM_MESSAGES.needPhone, email: FORM_MESSAGES.needEmail };
      if (f && f in fieldMsg) {
        setErrs({ [f]: fieldMsg[f as keyof Errs] });
        requestAnimationFrame(() => focusFirstInvalid(formRef.current));
        setErrorText(null);
      } else setErrorText(errorMessage(err));
      setStatus('error');
    }
  }

  if (status === 'done') {
    return (
      <div ref={doneRef} role="status" tabIndex={-1} className="rule-note py-3 outline-none">
        <p className="font-medium text-text">{biz ? c.doneBiz : c.done}</p>
      </div>
    );
  }

  return (
    <form ref={formRef} className="flex flex-col gap-6" onSubmit={onSubmit} onFocus={preview ? undefined : prime} noValidate>
      <fieldset className="min-w-0" aria-describedby={errs.kind ? `${kindId}-err` : undefined}>
        <legend className="eyebrow mb-2">{c.kindLabel}</legend>
        <div role="radiogroup" className="grid grid-cols-3 border border-border-strong">
          {KINDS.map((k) => (
            <label
              key={k}
              className={cn(
                'flex min-h-[48px] cursor-pointer items-center justify-center border-l border-border-strong px-2 text-center text-sm first:border-l-0',
                'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-[color:var(--color-focus-ring)]',
                kind === k ? 'bg-text text-primary-fg' : 'text-text hover:bg-surface-2',
              )}
            >
              <input
                type="radio"
                name={`${kindId}-kind`}
                value={k}
                checked={kind === k}
                className="sr-only"
                aria-invalid={errs.kind ? true : undefined}
                onChange={() => {
                  setKind(k);
                  clear('kind');
                }}
              />
              {c.kinds[k]}
            </label>
          ))}
        </div>
        {errs.kind && (
          <p id={`${kindId}-err`} className="mt-2 font-mono text-xs text-accent">
            {errs.kind}
          </p>
        )}
      </fieldset>
      <Input
        label={c.emailLabel}
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder={c.emailPlaceholder}
        value={email}
        onChange={(e) => {
          setEmail(e.target.value);
          clear('email');
        }}
        error={errs.email}
      />
      {biz && (
        <div className="flex flex-col gap-6 border-l-4 border-accent pl-4" data-testid="notify-biz">
          <Input label={c.firstName} autoComplete="given-name" value={firstName} maxLength={80} onChange={(e) => { setFirstName(e.target.value); clear('firstName'); }} error={errs.firstName} />
          <Input label={c.lastName} autoComplete="family-name" value={lastName} maxLength={80} onChange={(e) => { setLastName(e.target.value); clear('lastName'); }} error={errs.lastName} />
          <Input label={c.phone} type="tel" inputMode="tel" autoComplete="tel" placeholder={c.phonePlaceholder} value={phone} maxLength={20} onChange={(e) => { setPhone(e.target.value); clear('phone'); }} error={errs.phone} />
          <Input label={c.brand} autoComplete="organization" value={brand} maxLength={NAME_MAX} onChange={(e) => { setBrand(e.target.value); clear('brand'); }} error={errs.brand} />
          {kind === 'vendor' && (
            <Select
              label={c.vendorGame}
              value={game}
              onChange={(e) => setGame(e.target.value as VendorGame | '')}
              options={[{ value: '', label: c.vendorGameNone }, ...VENDOR_GAMES.map((g) => ({ value: g, label: c.games[g] }))]}
            />
          )}
          <PrivacyCheckbox
            checked={adult}
            onChange={(v) => {
              setAdult(v);
              clear('adult');
            }}
            error={errs.adult}
          >
            {c.adult}
          </PrivacyCheckbox>
        </div>
      )}
      <PrivacyCheckbox
        checked={consent}
        onChange={(v) => {
          setConsent(v);
          clear('consent');
        }}
        error={errs.consent}
      >
        {c.consentPre}{' '}
        <a href={CARD_SHOW.footer.privacidadUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">
          {c.consentLink}
        </a>
        . {biz ? c.bizConsent : ''} {c.consentPost}
      </PrivacyCheckbox>
      <Honeypot value={hp} onChange={setHp} />
      <div>
        <Button type="submit" variant="accent" loading={status === 'pending'}>
          {c.submit}
        </Button>
      </div>
      {errorText && (
        <p role="alert" className="text-[13px] text-accent">
          {errorText}
        </p>
      )}
    </form>
  );
}
