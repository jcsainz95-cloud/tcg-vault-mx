'use client';

/**
 * «Reenviar mis boletos» (§CARDSHOW-BOLETOS §5). El servidor responde siempre `202`: la pantalla dice lo mismo haya o no
 * boletos con ese correo. El correo viaja solo en el cuerpo y no se guarda en el navegador.
 */
import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { CardShowApiError } from '@/lib/card-show-api';
import { resendCsTickets } from '@/lib/api/card-show-tickets';
import { RESEND_COPY as C } from '@/content/card-show-ticket';
import { isEmail, useFormTokens } from '../_components/form-shared';
import { SecretShell } from '../_components/SecretShell';

function failureText(e: unknown): string {
  if (!(e instanceof CardShowApiError)) return C.failed;
  // §5: el único `429` es el de IP y trae `Retry-After`. No hay aviso por buzón: daría pista de quién compró.
  if (e.status === 429 && e.retryAfter) return C.tooMany(Math.ceil(e.retryAfter / 60));
  return e.code === 'FORM_EXPIRED' ? C.formExpired : C.failed;
}

export function ResendClient() {
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string>();
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const busy = useRef(false);
  const { prime, withToken } = useFormTokens('leads');

  async function send(ev: FormEvent) {
    ev.preventDefault();
    if (busy.current) return;
    const to = email.trim();
    setNotice(null);
    setFieldError(isEmail(to) ? undefined : C.invalidEmail);
    if (!isEmail(to)) return;
    busy.current = true;
    setSending(true);
    try {
      await withToken(async (formToken) => {
        try {
          await resendCsTickets(to, formToken);
        } catch (e) {
          // Token rechazado = caducado: se pide otro y se reintenta solo.
          if (e instanceof CardShowApiError && e.status === 400 && e.details?.field === 'formToken') {
            throw new CardShowApiError(400, 'FORM_EXPIRED', 'form token', e.details);
          }
          throw e;
        }
      });
      setDone(true);
    } catch (e) {
      setNotice(failureText(e));
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  return (
    <SecretShell>
      <h1 className="mb-4 font-serif text-3xl">{C.title}</h1>
      {done ? (
        <div className="flex flex-col items-start gap-5">
          <p role="status" className="border-2 border-text p-5">{C.done}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setEmail('');
              setDone(false);
            }}
          >
            {C.another}
          </Button>
        </div>
      ) : (
        <form noValidate onSubmit={(e) => void send(e)} onFocus={prime} className="flex flex-col gap-5">
          <p className="text-sm">{C.lead}</p>
          <Input label={C.email} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} value={email} error={fieldError} onChange={(e) => setEmail(e.target.value)} />
          {notice && <p role="alert" className="border border-accent p-4 text-sm">{notice}</p>}
          <Button type="submit" variant="accent" className="w-full" loading={sending}>
            {sending ? C.sending : C.send}
          </Button>
        </form>
      )}
    </SecretShell>
  );
}
