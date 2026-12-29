'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { createCsPreviewLink, passPreviewUrl, type CsPreviewLink } from '@/lib/api/card-show-preview';

const until = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Mexico_City' }).format(new Date(iso));

/** «Comprar antes de abrir»: la liga se pide SOLO al pulsar y vive únicamente en esta pantalla (no en la caché de datos). */
export function PreviewLink({ kind }: { kind: 'day' | 'pass' }) {
  const t = useTranslations('admin.csx.sale.preview');
  const locale = useLocale();
  const [link, setLink] = useState<CsPreviewLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  const ask = async () => {
    setBusy(true);
    setFailed(false);
    setCopied(false);
    try {
      const made = await createCsPreviewLink();
      setLink(kind === 'pass' ? { ...made, url: passPreviewUrl(made.url) } : made);
    } catch {
      setLink(null);
      setFailed(true);
    }
    setBusy(false);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link!.url);
      setCopied(true);
    } catch {
      /* sin portapapeles: la liga sigue a la vista y se puede seleccionar */
    }
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant="secondary" size="sm" loading={busy} onClick={() => void ask()}>{t('button')}</Button>
      <p className="max-w-[60ch] text-sm text-muted">{t(kind === 'pass' ? 'ledePass' : 'ledeDay')}</p>
      {failed && <p role="alert" className="border-l-2 border-accent pl-3 text-sm text-text">{t('failed')}</p>}
      {link && (
        <div data-testid={`cs-preview-${kind}`} className="flex w-full min-w-0 flex-col gap-2 border border-border p-3">
          <Input label={t('label')} readOnly value={link.url} onFocus={(e) => e.currentTarget.select()} />
          <div className="flex flex-wrap items-center gap-4">
            <a href={link.url} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center text-sm underline underline-offset-4">{t('open')}</a>
            <Button variant="secondary" size="sm" onClick={() => void copy()}>{copied ? t('copied') : t('copy')}</Button>
          </div>
          <p className="text-sm text-text">{t('until', { date: until(link.expiresAt, locale) })}</p>
          <p className="text-sm font-medium text-text">{t('real')}</p>
        </div>
      )}
    </div>
  );
}
