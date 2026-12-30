'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { CARD_SHOW } from '@/content/card-show';
import { formatDateTimeMx } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import { createMostradorLink, getMostradorLink, revokeMostradorLink } from '@/lib/card-show-admin-api';
import { MOSTRADOR_STRINGS } from '@/lib/card-show-mostrador-i18n';

/**
 * §CARDSHOW-PUERTA §2.4: el enlace y la liga del QR (`CARD_SHOW.homeUrl`) deben ser del MISMO origen, o el teléfono no
 * encuentra el enlace guardado al abrir un boleto (p. ej. panel abierto en `www.`). En desarrollo, el origen local.
 */
export function doorOrigin(origin: string = window.location.origin): string {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ? origin : CARD_SHOW.homeUrl;
}

/**
 * §CARDSHOW-MOSTRADOR: interruptor «Modo Card Show». Encender genera el enlace secreto (se muestra UNA vez);
 * apagar lo revoca. No hay librería de QR en package.json: se muestra el enlace grande con «Copiar».
 */
export function MostradorModeCard() {
  const locale = useLocale() as AppLocale;
  const s = MOSTRADOR_STRINGS[locale === 'en' ? 'en' : 'es'];
  const qc = useQueryClient();
  const state = useQuery({ queryKey: ['card-show', 'mostrador-link'], queryFn: getMostradorLink });
  const [created, setCreated] = useState<{ token: string; expiresAt: string } | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const [copied, setCopied] = useState(false);

  const on = useMutation({
    mutationFn: createMostradorLink,
    onSuccess: (r) => {
      setCreated(r);
      void qc.invalidateQueries({ queryKey: ['card-show', 'mostrador-link'] });
    },
  });
  const off = useMutation({
    mutationFn: revokeMostradorLink,
    onSuccess: () => {
      setCreated(null);
      setConfirmOff(false);
      void qc.invalidateQueries({ queryKey: ['card-show', 'mostrador-link'] });
    },
  });

  const active = state.data?.active === true || created !== null;
  const expiresAt = created?.expiresAt ?? state.data?.expiresAt ?? null;
  const url = created ? `${doorOrigin()}/card-show/mostrador/${created.token}` : null;
  const busy = on.isPending || off.isPending;

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section aria-labelledby="mostrador-title" className="flex flex-col gap-4 border border-border-strong p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="mostrador-title" className="font-serif text-xl text-text">
            {s.adminTitle}
          </h2>
          <p className="text-sm text-muted">{s.adminIntro}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={active}
          aria-label={s.adminSwitch}
          disabled={busy || state.isLoading}
          onClick={() => (active ? setConfirmOff(true) : on.mutate())}
          className={`min-h-[44px] min-w-[120px] border px-4 font-mono text-[11px] uppercase tracking-[0.06em] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${
            active ? 'border-text bg-text text-primary-fg' : 'border-border-strong text-text'
          }`}
        >
          {active ? s.adminOn : s.adminOff}
        </button>
      </div>

      {(on.isError || off.isError || state.isError) && <Banner variant="danger">{s.adminError}</Banner>}

      {confirmOff && (
        <div role="alertdialog" aria-label={s.adminConfirmOff} className="flex flex-col gap-3 border border-accent p-3">
          <p className="text-sm text-text">{s.adminConfirmOff}</p>
          <div className="flex gap-2">
            <Button variant="accent" size="sm" loading={off.isPending} onClick={() => off.mutate()}>
              {s.adminConfirmYes}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setConfirmOff(false)}>
              {s.adminConfirmNo}
            </Button>
          </div>
        </div>
      )}

      {url && (
        <div className="flex flex-col gap-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">{s.adminLinkLabel}</p>
          <p data-testid="mostrador-url" className="break-all border border-text p-3 font-mono text-lg text-text select-all">
            {url}
          </p>
          <div className="flex items-center gap-3">
            <Button variant="primary" size="sm" onClick={copy}>
              {copied ? s.adminCopied : s.adminCopy}
            </Button>
            <span className="text-sm text-muted">{s.adminNoQr}</span>
          </div>
          <p className="text-sm font-medium text-accent">{s.adminOnce}</p>
        </div>
      )}
      {active && !url && <p className="text-sm text-muted">{s.adminActiveHidden}</p>}
      {active && expiresAt && (
        <p className="font-mono text-xs text-muted">
          {s.adminExpires} {formatDateTimeMx(expiresAt, locale)}
        </p>
      )}
    </section>
  );
}
