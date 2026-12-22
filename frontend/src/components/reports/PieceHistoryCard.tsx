'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { DownloadCloud } from 'lucide-react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { usePieceHistoryDownload } from './usePieceHistoryDownload';

type FormError = 'needFilter' | 'bothDates' | 'dateOrder' | 'cardLength';
type Fields = { card: string; folio: string; from: string; to: string };

/** Máximo de días (inclusivos) cuando no hay carta ni folio (§BITACORA §2). */
const MAX_DAYS = 92;

/** Lo que el contrato §2 exige antes de pedir; el servidor sigue siendo la autoridad. */
function validate({ card, folio, from, to }: Fields): FormError | null {
  if (card && (card.length < 2 || card.length > 80)) return 'cardLength';
  if (!card && !folio) {
    const days = from && to ? (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 : 0;
    return days >= 1 && days <= MAX_DAYS ? null : 'needFilter';
  }
  if (!from !== !to) return 'bothDates';
  return from > to ? 'dateOrder' : null;
}

/** Reportes › Inventario: «Historial de piezas» (§BITACORA §4, solo súper-admin: lo decide quien la monta). */
export function PieceHistoryCard() {
  const t = useTranslations('admin.pieceHistory');
  const headingId = useId();
  const [fields, setFields] = useState<Fields>({ card: '', folio: '', from: '', to: '' });
  const [formError, setFormError] = useState<FormError | null>(null);
  const { download, isPending, busy, reset, errorText } = usePieceHistoryDownload();

  const bind = (key: keyof Fields) => ({
    value: fields[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      setFields((f) => ({ ...f, [key]: e.target.value }));
      setFormError(null);
      // Con una descarga en vuelo no se suelta: se perdería su aviso final.
      if (!busy) reset();
    },
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const v = { card: fields.card.trim(), folio: fields.folio.trim(), from: fields.from, to: fields.to };
    const invalid = validate(v);
    setFormError(invalid);
    reset();
    if (!invalid) download({ card: v.card || undefined, folio: v.folio || undefined, from: v.from || undefined, to: v.to || undefined });
  }

  const message = formError ? t(`errors.${formError}`) : errorText;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4 border border-border p-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="font-serif text-[22px]">{t('title')}</h2>
        <p className="max-w-2xl text-sm text-muted">{t('help')}</p>
      </div>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Input label={t('card')} {...bind('card')} />
          <Input label={t('folio')} {...bind('folio')} />
          <Input label={t('from')} type="date" {...bind('from')} />
          <Input label={t('to')} type="date" {...bind('to')} />
        </div>
        <div>
          <Button type="submit" variant="secondary" size="sm" loading={isPending} disabled={busy}>
            <DownloadCloud size={16} aria-hidden /> {t('download')}
          </Button>
        </div>
      </form>
      {message && <Banner variant="danger" role="alert">{message}</Banner>}
    </section>
  );
}
