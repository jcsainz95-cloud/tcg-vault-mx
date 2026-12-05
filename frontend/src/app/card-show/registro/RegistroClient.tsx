'use client';

import { useEffect, useState } from 'react';
import { RegistroApiError, createRegistroVisitor, getRegistroEstado } from '@/lib/card-show-registro-api';
import type { MostradorVisitorBody, MostradorVisitorResult } from '@/lib/card-show-mostrador-api';
import { MOSTRADOR_STRINGS, type MostradorLang } from '@/lib/card-show-mostrador-i18n';
import { NewPlayerForm, VisitorSummary } from '../mostrador/VisitorForm';

export function RegistroClient() {
  const [lang, setLang] = useState<MostradorLang>('es');
  const s = MOSTRADOR_STRINGS[lang];
  const [state, setState] = useState<'loading' | 'open' | 'closed'>('loading');
  const [summary, setSummary] = useState<MostradorVisitorResult | null>(null);

  useEffect(() => {
    if (navigator.language?.toLowerCase().startsWith('en')) setLang('en');
  }, []);

  useEffect(() => {
    let alive = true;
    getRegistroEstado()
      .then((r) => alive && setState(r.open ? 'open' : 'closed'))
      .catch(() => alive && setState('closed'));
    return () => {
      alive = false;
    };
  }, []);

  async function send(body: MostradorVisitorBody): Promise<MostradorVisitorResult> {
    try {
      return await createRegistroVisitor(body);
    } catch (e) {
      if (e instanceof RegistroApiError && e.status === 403 && e.code === 'REGISTRO_CERRADO') setState('closed');
      throw e;
    }
  }

  function errText(e: unknown): string {
    if (e instanceof RegistroApiError && e.status === 429) return s.regWait;
    if (e instanceof RegistroApiError && e.status === 400) {
      if (e.field === 'name') return s.needName;
      if (e.field === 'email') return s.needEmail;
      if (e.field === 'gameInterest') return s.needGame;
      if (e.field === 'guardianConsent') return s.needGuardian;
      if (e.field === 'consent') return s.needConsent;
    }
    return s.generic;
  }

  if (state === 'loading') {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center p-6" aria-busy="true">
        <p className="text-sm text-muted">{s.searching}</p>
      </main>
    );
  }
  if (state === 'closed') {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center p-6" role="status">
        <h1 className="font-serif text-3xl text-text">{s.regClosed}</h1>
      </main>
    );
  }
  if (summary) {
    return <VisitorSummary s={s} result={summary} title={s.regDoneTitle} newLabel={s.regAnother} onNew={() => setSummary(null)} />;
  }
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-5 p-4 pb-16">
      <header className="flex items-center justify-between gap-3">
        <h1 className="font-serif text-2xl text-text">{s.regTitle}</h1>
        <button type="button" className="min-h-[44px] min-w-[44px] font-mono text-xs uppercase text-muted underline" onClick={() => setLang(lang === 'es' ? 'en' : 'es')} aria-label="Language">
          {lang === 'es' ? 'EN' : 'ES'}
        </button>
      </header>
      <NewPlayerForm s={s} honeypot submit={send} onError={errText} onDone={setSummary} />
    </main>
  );
}
