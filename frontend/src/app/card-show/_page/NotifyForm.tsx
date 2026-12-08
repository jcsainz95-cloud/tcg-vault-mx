'use client';

import { useRef, useState } from 'react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { CARD_SHOW } from '@/content/card-show';
import { postNotify } from '@/lib/api/card-show-page';
import { FORM_MESSAGES, Honeypot, PrivacyCheckbox, errorMessage, focusFirstInvalid, isEmail, useFormTokens } from '../_components/form-shared';
import { PAGE_COPY } from '@/content/card-show-page';

/**
 * «Avísame del próximo» (`POST /card-show/notify`, §3.4): correo + consentimiento + honeypot, como `/card-show/registro`.
 * El `202` no revela si el correo ya existía: SIEMPRE el mismo mensaje de éxito. No se envía ningún correo al capturar.
 * Con `preview` (vista previa del panel) el formulario se pinta pero no envía.
 */
export function NotifyForm({ preview = false }: { preview?: boolean }) {
  const c = PAGE_COPY.notify;
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [hp, setHp] = useState('');
  const [status, setStatus] = useState<'idle' | 'pending' | 'done' | 'error'>('idle');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [errs, setErrs] = useState<{ email?: string; consent?: string }>({});
  const { prime, withToken } = useFormTokens('leads');
  const formRef = useRef<HTMLFormElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (preview) return;
    setErrorText(null);
    const next: typeof errs = {};
    if (!isEmail(email)) next.email = FORM_MESSAGES.needEmail;
    if (!consent) next.consent = FORM_MESSAGES.needConsent;
    setErrs(next);
    if (Object.keys(next).length > 0) {
      requestAnimationFrame(() => focusFirstInvalid(formRef.current));
      return;
    }
    setStatus('pending');
    try {
      await withToken((token) => postNotify({ email: email.trim(), consent: true, formToken: token, website: hp }));
      setStatus('done');
      requestAnimationFrame(() => doneRef.current?.focus());
    } catch (err) {
      setErrorText(errorMessage(err));
      setStatus('error');
    }
  }

  if (status === 'done') {
    return (
      <div ref={doneRef} role="status" tabIndex={-1} className="rule-note py-3 outline-none">
        <p className="font-medium text-text">{c.done}</p>
      </div>
    );
  }

  return (
    <form ref={formRef} className="flex flex-col gap-6" onSubmit={onSubmit} onFocus={preview ? undefined : prime} noValidate>
      <Input
        label={c.emailLabel}
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder={c.emailPlaceholder}
        value={email}
        onChange={(e) => {
          setEmail(e.target.value);
          setErrs((p) => ({ ...p, email: undefined }));
        }}
        error={errs.email}
      />
      <PrivacyCheckbox
        checked={consent}
        onChange={(v) => {
          setConsent(v);
          setErrs((p) => ({ ...p, consent: undefined }));
        }}
        error={errs.consent}
      >
        {c.consentPre}{' '}
        <a href={CARD_SHOW.footer.privacidadUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">
          {c.consentLink}
        </a>
        . {c.consentPost}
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
