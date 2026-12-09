'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { PAGE_COPY } from '@/content/card-show-page';
import { postNoticeUnsubscribe } from '@/lib/api/card-show-page';

/** Confirma la baja con un clic. `POST /card-show/notices/unsubscribe?t=` responde 200 siempre: un token alterado se ve igual. */
export function UnsubscribeNotices({ token }: { token?: string }) {
  const c = PAGE_COPY.unsub;
  const [state, setState] = useState<'idle' | 'pending' | 'done' | 'error'>('idle');

  async function go() {
    if (!token) return;
    setState('pending');
    try {
      await postNoticeUnsubscribe(token);
      setState('done');
    } catch {
      setState('error');
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 p-6">
      <h1 className="font-serif text-3xl text-text">{c.title}</h1>
      {!token ? (
        <p role="alert" className="text-sm text-muted">{c.noToken}</p>
      ) : state === 'done' ? (
        <p role="status" className="rule-note py-3 font-medium text-text">{c.done}</p>
      ) : (
        <>
          <p className="text-sm text-muted">{c.lede}</p>
          <div>
            <Button type="button" variant="accent" loading={state === 'pending'} onClick={go}>
              {state === 'pending' ? c.pending : c.button}
            </Button>
          </div>
          {state === 'error' && <p role="alert" className="text-[13px] text-accent">{c.error}</p>}
        </>
      )}
      <Link href="/card-show" className="font-mono text-xs uppercase tracking-label text-text underline underline-offset-4">
        {c.back}
      </Link>
    </main>
  );
}
