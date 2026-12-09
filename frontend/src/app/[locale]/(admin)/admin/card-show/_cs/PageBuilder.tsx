'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { QueryState } from '@/components/ui/QueryState';
import { PublicPage, type RenderImage } from '@/app/card-show/_page/PublicPage';
import { type CsPageStage, CsPubSection, CsPubSectionTexts } from '@/lib/api/card-show-page';
import {
  IMAGE_TYPES,
  MAX_HOW_TO_ARRIVE,
  PAGE_TEXT_LIMITS,
  fetchCsAdminImage,
  getCsPageDraft,
  imageProblem,
  previewCsPage,
  publishCsPage,
  putCsPageDraft,
  uploadCsHeroImage,
  uploadCsSponsorLogo,
} from '@/lib/api/card-show-page-admin';
import { getCsEvent, type CsSponsorship } from '@/lib/api/card-show-events';
import { cn } from '@/lib/cn';
import { CheckField, H3, SaveError, SaveProvider, SavedIndicator, TextField, useSaver } from './shared';

const STAGES: readonly CsPageStage[] = ['before', 'on_sale', 'live', 'after'];

/**
 * Pestaña «Página pública» del evento (entrega 2): ocultar y reordenar secciones, textos de portada, imagen de portada y logos,
 * «ver como» las 4 etapas (vista previa desde el borrador, misma forma que la pública) y «Publicar cambios». Guardado automático
 * con aviso «Guardado». El borrador no cambia la página pública hasta publicar.
 */
export function PageBuilder({ eventId }: { eventId: string }) {
  const qc = useQueryClient();
  const draft = useQuery({ queryKey: ['cs-page', eventId], queryFn: () => getCsPageDraft(eventId), retry: false, refetchOnWindowFocus: false });
  const onFail = useCallback(() => { void qc.invalidateQueries({ queryKey: ['cs-page', eventId] }); }, [qc, eventId]);
  return (
    <SaveProvider onFail={onFail}>
      <QueryState isLoading={draft.isLoading} isError={draft.isError} error={draft.error} onRetry={() => draft.refetch()} loading={<p className="text-sm text-muted" aria-busy="true">…</p>}>
        {draft.data && <Body eventId={eventId} initial={draft.data.sections} heroImageUrl={draft.data.heroImageUrl} />}
      </QueryState>
    </SaveProvider>
  );
}

function Body({ eventId, initial, heroImageUrl }: { eventId: string; initial: CsPubSection[]; heroImageUrl: string | null }) {
  const t = useTranslations('admin.csx.pg');
  const qc = useQueryClient();
  const { track, resetKey, state } = useSaver();
  const [sections, setSections] = useState<CsPubSection[]>(initial);
  const [published, setPublished] = useState<'idle' | 'ok' | 'error'>('idle');
  const [as, setAs] = useState<CsPageStage>('on_sale');

  // Tras un error de guardado se vuelve a leer lo que sí quedó en el servidor (no se pisa lo tecleado en el camino feliz).
  const firstReset = useRef(resetKey);
  useEffect(() => {
    if (resetKey === firstReset.current) return;
    void qc.fetchQuery({ queryKey: ['cs-page', eventId], queryFn: () => getCsPageDraft(eventId) }).then((d) => setSections(d.sections), () => undefined);
  }, [resetKey, qc, eventId]);

  const save = (next: CsPubSection[]) => {
    setSections(next);
    setPublished('idle');
    void track(() => putCsPageDraft(eventId, next)).then((r) => {
      if (r) void qc.invalidateQueries({ queryKey: ['cs-page-preview', eventId] });
    });
  };
  const patch = (id: CsPubSection['id'], f: (s: CsPubSection) => CsPubSection) => save(sections.map((s) => (s.id === id ? f(s) : s)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= sections.length) return;
    const next = [...sections];
    [next[i], next[j]] = [next[j], next[i]];
    save(next);
  };
  const setTexts = (id: CsPubSection['id'], texts: CsPubSectionTexts) => patch(id, (s) => ({ ...s, texts: { ...s.texts, ...texts } }));

  const publish = () => {
    setPublished('idle');
    void track(() => publishCsPage(eventId)).then((r) => {
      setPublished(r === undefined ? 'error' : 'ok');
      if (r !== undefined) void qc.invalidateQueries({ queryKey: ['cs-page', eventId] });
    });
  };

  const hero = sections.find((s) => s.id === 'hero');
  const when = sections.find((s) => s.id === 'when');

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-[60ch] text-sm text-muted">{t('intro')}</p>
        <SavedIndicator />
      </div>
      <SaveError />
      <div className="grid grid-cols-1 gap-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="flex min-w-0 flex-col gap-8">
          <section aria-labelledby="pg-sections">
            <H3 first><span id="pg-sections">{t('sectionsTitle')}</span></H3>
            <table className="mt-3 w-full border-collapse text-left text-sm">
              <thead className="sr-only">
                <tr><th>{t('colSection')}</th><th>{t('colVisible')}</th><th>{t('colOrder')}</th></tr>
              </thead>
              <tbody>
                {sections.map((s, i) => {
                  const name = t(`section.${s.id}`);
                  return (
                    <tr key={s.id} className="border-b border-border align-middle">
                      <td className="py-2 pr-3">
                        <b className="font-medium">{name}</b>
                        <span className="block text-xs text-muted">{t(`source.${s.id}`)}</span>
                      </td>
                      <td className="px-2"><CheckField label={t('show', { name })} checked={s.visible} onChange={(v) => patch(s.id, (x) => ({ ...x, visible: v }))} /></td>
                      <td className="whitespace-nowrap text-right">
                        <button type="button" className="min-h-[44px] min-w-[44px] border border-border-strong font-mono text-sm hover:border-text disabled:opacity-40" aria-label={t('up', { name })} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>{' '}
                        <button type="button" className="min-h-[44px] min-w-[44px] border border-border-strong font-mono text-sm hover:border-text disabled:opacity-40" aria-label={t('down', { name })} disabled={i === sections.length - 1} onClick={() => move(i, 1)}>↓</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-3 text-sm text-muted">{t('note')}</p>
          </section>

          {hero && (
            <section className="flex flex-col gap-4">
              <H3 first>{t('heroTitle')}</H3>
              <TextField label={t('eyebrow')} value={hero.texts.eyebrow ?? ''} maxLength={PAGE_TEXT_LIMITS.eyebrow} onCommit={(v) => setTexts('hero', { eyebrow: v })} />
              <TextField label={t('title')} value={hero.texts.title ?? ''} maxLength={PAGE_TEXT_LIMITS.title} onCommit={(v) => setTexts('hero', { title: v })} />
              <TextField label={t('titleAccent')} value={hero.texts.titleAccent ?? ''} maxLength={PAGE_TEXT_LIMITS.titleAccent} onCommit={(v) => setTexts('hero', { titleAccent: v })} />
              <AreaField label={t('lede')} value={hero.texts.lede ?? ''} maxLength={PAGE_TEXT_LIMITS.lede} rows={3} onCommit={(v) => setTexts('hero', { lede: v })} />
              <CoverUpload eventId={eventId} url={heroImageUrl} />
            </section>
          )}

          {when && (
            <section className="flex flex-col gap-3">
              <H3 first>{t('howTitle')}</H3>
              <AreaField
                label={t('howLabel')}
                hint={t('howHint', { n: MAX_HOW_TO_ARRIVE })}
                value={(when.texts.howToArrive ?? []).join('\n')}
                maxLength={PAGE_TEXT_LIMITS.howToArrive * MAX_HOW_TO_ARRIVE}
                rows={4}
                onCommit={(v) => setTexts('when', { howToArrive: v.split('\n').map((x) => x.trim().slice(0, PAGE_TEXT_LIMITS.howToArrive)).filter(Boolean).slice(0, MAX_HOW_TO_ARRIVE) })}
              />
            </section>
          )}

          <SponsorLogos eventId={eventId} />

          <div className="flex flex-col items-start gap-3">
            <Button variant="accent" onClick={publish} loading={state === 'saving'}>{t('publish')}</Button>
            {published === 'ok' && <p role="status" className="text-sm text-text">{t('published')}</p>}
            {published === 'error' && <p role="alert" className="text-sm text-accent">{t('publishError')}</p>}
          </div>
        </div>

        <div className="min-w-0">
          <H3 first>{t('previewTitle')}</H3>
          <div role="group" aria-label={t('previewTitle')} className="mt-3 flex flex-wrap gap-2">
            {STAGES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={as === s}
                onClick={() => setAs(s)}
                className={cn('min-h-[44px] border px-4 font-mono text-[11px] uppercase tracking-[0.06em]', as === s ? 'border-text bg-text text-primary-fg' : 'border-border-strong text-text hover:border-text')}
              >
                {t(`as.${s}`)}
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">{t('previewNote')}</p>
          <Preview eventId={eventId} as={as} />
        </div>
      </div>
    </div>
  );
}

function Preview({ eventId, as }: { eventId: string; as: CsPageStage }) {
  const t = useTranslations('admin.csx.pg');
  const q = useQuery({ queryKey: ['cs-page-preview', eventId, as], queryFn: () => previewCsPage(eventId, as), retry: false, refetchOnWindowFocus: false });
  return (
    <div role="region" aria-label={t('previewRegion', { stage: t(`as.${as}`) })} className="mt-3 max-h-[720px] overflow-auto border border-border-strong">
      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()} loading={<p className="p-4 text-sm text-muted" aria-busy="true">{t('previewLoading')}</p>}>
        {q.data && <PublicPage page={q.data} embedded renderImage={renderAdminImage} />}
      </QueryState>
    </div>
  );
}

function AreaField({ label, hint, value, onCommit, maxLength, rows }: { label: string; hint?: string; value: string; onCommit: (v: string) => void; maxLength: number; rows: number }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const id = `${label}-area`.replace(/\s+/g, '-');
  return (
    <div className="flex flex-col">
      <label htmlFor={id} className="eyebrow">{label}</label>
      <textarea
        id={id}
        rows={rows}
        value={v}
        maxLength={maxLength}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => { if (v !== value) onCommit(v); }}
        className="mt-3 w-full border border-border-strong bg-transparent p-3 text-sm focus-visible:shadow-focus focus-visible:outline-none"
      />
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

/** Botón de subida accesible: el `<input type=file>` es real (sr-only) y la etiqueta es el botón; el foco se ve en la etiqueta. */
function FilePick({ label, onFile, busy }: { label: string; onFile: (f: File) => void; busy: boolean }) {
  return (
    <label className="inline-flex min-h-[44px] cursor-pointer items-center border border-border-strong px-4 font-mono text-[11px] uppercase tracking-[0.06em] hover:border-text focus-within:shadow-focus">
      <input
        type="file"
        accept={IMAGE_TYPES.join(',')}
        className="sr-only"
        disabled={busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFile(f);
        }}
      />
      {label}
    </label>
  );
}

function useImageUpload(eventId: string, send: (f: File) => Promise<unknown>) {
  const t = useTranslations('admin.csx.pg');
  const qc = useQueryClient();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (f: File) => {
    setMsg(null);
    const p = imageProblem(f);
    if (p) return setMsg({ ok: false, text: t(p === 'type' ? 'errType' : 'errSize') });
    setBusy(true);
    try {
      await send(f);
      setMsg({ ok: true, text: t('uploaded') });
      void qc.invalidateQueries({ queryKey: ['cs-page', eventId] });
      void qc.invalidateQueries({ queryKey: ['cs-page-preview', eventId] });
      void qc.invalidateQueries({ queryKey: ['cs-event', eventId] });
      void qc.invalidateQueries({ queryKey: ['cs-summary', eventId] });
    } catch {
      setMsg({ ok: false, text: t('errUpload') });
    } finally {
      setBusy(false);
    }
  };
  return { msg, busy, upload };
}

/** Imagen del evento con la sesión del panel (`/admin/card-show/images/:key`) como blob; revoca el objectURL al desmontar. */
function useAdminBlob(url: string | null | undefined): { src: string | null; failed: boolean } {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    let objectUrl: string | null = null;
    setFailed(false);
    fetchCsAdminImage(url)
      .then((blob) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setSrc(null);
    };
  }, [url]);
  return { src, failed };
}

function AdminImg({ url, alt, className, decorative }: { url: string; alt: string; className: string; decorative?: boolean }) {
  const { src } = useAdminBlob(url);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt={alt} className={className} {...(decorative ? { 'aria-hidden': true } : {})} /> : null;
}

/** La vista previa «ver como» pinta portada y logos por la ruta del panel (anexo FORMAS, regla 6), no por la pública. */
const renderAdminImage: RenderImage = ({ src, ...p }) => <AdminImg url={src} {...p} />;

function Thumb({ url, alt, empty }: { url: string | null | undefined; alt: string; empty: string }) {
  const { src, failed } = useAdminBlob(url);
  return url && src && !failed ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className="h-16 w-24 border border-border object-contain" />
  ) : (
    <span className="flex h-16 w-24 items-center justify-center border border-dashed border-border-strong px-1 text-center text-[11px] text-muted">{url && !failed ? '…' : empty}</span>
  );
}

function CoverUpload({ eventId, url }: { eventId: string; url: string | null }) {
  const t = useTranslations('admin.csx.pg');
  const { msg, busy, upload } = useImageUpload(eventId, (f) => uploadCsHeroImage(eventId, f));
  return (
    <div className="flex flex-col gap-2">
      <span className="eyebrow">{t('cover')}</span>
      <div className="flex flex-wrap items-center gap-4">
        <Thumb url={url} alt={t('coverAlt')} empty={t('coverNone')} />
        <FilePick label={url ? t('coverChange') : t('coverUpload')} onFile={upload} busy={busy} />
      </div>
      <p className="text-xs text-muted">{t('imageHint')}</p>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={cn('text-sm', msg.ok ? 'text-text' : 'text-accent')}>{msg.text}</p>}
    </div>
  );
}

function SponsorLogos({ eventId }: { eventId: string }) {
  const t = useTranslations('admin.csx.pg');
  const ev = useQuery({ queryKey: ['cs-event', eventId], queryFn: () => getCsEvent(eventId), retry: false });
  const list = (ev.data?.sponsorships ?? []).filter((s) => s.showOnPage);
  return (
    <section className="flex flex-col gap-3">
      <H3 first>{t('logosTitle')}</H3>
      {list.length === 0 && <p className="text-sm text-muted">{t('logosNone')}</p>}
      {list.map((s) => <LogoRow key={s.id} eventId={eventId} s={s} />)}
    </section>
  );
}

function LogoRow({ eventId, s }: { eventId: string; s: CsSponsorship }) {
  const t = useTranslations('admin.csx.pg');
  const name = s.contactName || s.label || '—';
  const { msg, busy, upload } = useImageUpload(eventId, (f) => uploadCsSponsorLogo(eventId, s.id, f));
  return (
    <div className="flex flex-col gap-2 border border-border p-3">
      <div className="flex flex-wrap items-center gap-4">
        <Thumb url={s.logoUrl} alt={t('logoAlt', { name })} empty={t('logoMissing')} />
        <b className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{name}</b>
        <FilePick label={t('logoUpload', { name })} onFile={upload} busy={busy} />
      </div>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={cn('text-sm', msg.ok ? 'text-text' : 'text-accent')}>{msg.text}</p>}
    </div>
  );
}

export function PageLegacyNote() {
  const t = useTranslations('admin.csx.pg');
  return <Banner variant="info">{t('legacy')}</Banner>;
}
