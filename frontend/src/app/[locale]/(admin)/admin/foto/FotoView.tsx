'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/cn';
import { useRole } from '@/lib/role';
import { Banner } from '@/components/ui/Banner';
import { usePhotoShots, type NewShot } from '@/lib/photo/use-photo-shots';
import { getPhotoUsage, type PhotoMode } from '@/lib/api/photo';
import { formatMoneyCents } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import { PhotoCamera } from './PhotoCamera';
import { overCapOf, requestedForCard } from '@/lib/photo/stock';
import { AltaCard } from './AltaCard';
import { OverCapDialog, type OverCapAsk } from './OverCapDialog';
import { QuoteCard } from './QuoteCard';

const MODES: PhotoMode[] = ['alta', 'quote'];

/**
 * §FOTO (`docs/API_CONTRACT_FOTO.md` §1): dos pantallas con color y título distintos y selector fijo arriba.
 * «Dar de alta» (bermellón) sube a inventario; «Cotizar» (ámbar) es SOLO una calculadora: sin botón de compra, sin
 * vendedor, sin lote. Celular primero (una columna, sin desborde a 390 px).
 */
export function FotoView() {
  const t = useTranslations('admin.photo');
  const tModules = useTranslations('admin.modules');
  const { isSuperAdmin } = useRole();
  const [mode, setMode] = useState<PhotoMode>('alta');
  const [retakeId, setRetakeId] = useState<string | null>(null);
  const [queueFull, setQueueFull] = useState(false);
  const ps = usePhotoShots(mode, { isSuperAdmin });
  const mine = ps.shots.filter((s) => s.mode === mode);
  const tone = mode;

  const onShot = useCallback(
    (n: NewShot) => {
      // FT-33: tope de la cola del dispositivo (100 fotos / 80 MB): se avisa, no se traga la foto en silencio.
      if (!ps.queueHasRoom(n.blob.size)) {
        setQueueFull(true);
        return undefined;
      }
      setQueueFull(false);
      const id = ps.addShot({ ...n, replaceId: retakeId ?? undefined });
      setRetakeId(null);
      return id;
    },
    [ps, retakeId],
  );

  // §FOTO-STOCK: copias de la tanda por carta (alta: las «copias» de cada tarjeta por confirmar; cotizador: 1 por tarjeta lista).
  const qtyOf = (s: (typeof mine)[number]) => (s.status !== 'ready' || s.confirm.state === 'done' ? 0 : mode === 'alta' ? (s.edits?.quantity ?? 1) : 1);
  const tandaRows = mine.map((s) => ({ chosen: s.chosen, qty: qtyOf(s) }));
  const requestedOf = (cardId: string | undefined) => requestedForCard(tandaRows, cardId);

  // Diálogo de tope (FS-7): una promesa por pregunta, así «Confirmar todas» pregunta carta por carta sin saltarse ninguna.
  const [ask, setAsk] = useState<(OverCapAsk & { name: string }) | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const shotsRef = useRef(ps.shots);
  useEffect(() => {
    shotsRef.current = ps.shots;
  });
  const askOverCap = useCallback(
    (a: OverCapAsk & { name: string }) =>
      new Promise<boolean>((resolve) => {
        resolver.current = resolve;
        setAsk(a);
      }),
    [],
  );
  function answer(ok: boolean) {
    setAsk(null);
    resolver.current?.(ok);
    resolver.current = null;
  }

  async function confirmOne(id: string, opts: { aboveMarketOk?: boolean } = {}) {
    const s = shotsRef.current.find((x) => x.id === id);
    if (!s || !s.chosen) return;
    const live = shotsRef.current.filter((x) => x.mode === 'alta').map((x) => ({ chosen: x.chosen, qty: x.status !== 'ready' || x.confirm.state === 'done' ? 0 : (x.edits?.quantity ?? 1) }));
    const info = overCapOf(s.chosen, requestedForCard(live, s.chosen.cardId));
    let ok = false;
    if (info) {
      if (!(await askOverCap({ total: info.unknown ? null : info.total, requested: info.requested, cap: info.unknown ? null : info.cap, name: s.chosen.name }))) return;
      ok = true;
    }
    const r = await ps.confirm(id, { ...opts, overCapOk: ok });
    // El servidor revalida (FS-8): si aun así pasa el tope, se pregunta con SUS cifras y se reintenta con la confirmación.
    const nameOf = (cardId: string | null) => shotsRef.current.find((x) => x.chosen?.cardId === cardId)?.chosen?.name ?? s.chosen!.name;
    const lines = r?.cards.map((c) => ({ label: nameOf(c.cardId), total: c.total, requested: c.requested, cap: c.cap }));
    if (r?.overCap && (await askOverCap({ ...r.overCap, name: s.chosen.name, lines }))) await ps.confirm(id, { ...opts, overCapOk: true });
  }

  const readyAlta = mode === 'alta' ? mine.filter((s) => s.status === 'ready' && s.confirm.state !== 'saving' && canConfirm(s, isSuperAdmin)) : [];

  async function confirmAll() {
    for (const s of readyAlta) await confirmOne(s.id);
  }

  return (
    <div className="flex flex-col gap-4 pb-24" data-mode={mode}>
      <div className="sticky top-16 z-20 -mx-5 flex flex-col gap-2 bg-bg px-5 pb-2 pt-1 lg:-mx-10 lg:px-10">
        {/* §37.2: el h1 es el rótulo del menú; el título que distingue cada pantalla es el h2 con el color del modo. */}
        <h1 className="font-mono text-xs uppercase tracking-wide text-muted">{tModules('photo')}</h1>
        <h2 className={cn('text-h1 font-bold', mode === 'quote' ? 'text-quote' : 'text-text')} data-testid="photo-title">
          {mode === 'alta' ? t('altaTitle') : t('quoteTitle')}
        </h2>
        <div role="tablist" aria-label={t('modeLabel')} className="grid grid-cols-2 border-2 border-text">
          {MODES.map((m) => (
            <button
              key={m}
              role="tab"
              type="button"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setRetakeId(null);
              }}
              className={cn(
                'min-h-[48px] text-xs font-semibold uppercase tracking-[0.14em]',
                mode === m ? (m === 'quote' ? 'bg-quote text-primary-fg' : 'bg-accent text-accent-fg') : 'text-text hover:bg-surface-2',
              )}
            >
              {m === 'alta' ? t('modeAlta') : t('modeQuote')}
            </button>
          ))}
        </div>
        {mode === 'quote' ? (
          <p className="border-l-4 border-quote pl-3 text-sm font-medium text-quote" data-testid="quote-banner">{t('quoteBanner')}</p>
        ) : (
          <p className="border-l-4 border-accent pl-3 text-sm text-muted">{t('altaLead')}</p>
        )}
      </div>

      {!ps.online && (
        <Banner variant="warning" role="status">
          {t('offlineBanner')}
        </Banner>
      )}

      {(queueFull || ps.storageError) && (
        <Banner variant="warning" role="alert">
          {queueFull ? t('queueFull') : t('storageError')}
        </Banner>
      )}

      <PhotoCamera
        key={mode}
        tone={tone}
        count={mine.length}
        retaking={retakeId !== null}
        onShot={onShot}
        onDiscard={ps.remove}
        onCancelRetake={() => setRetakeId(null)}
      />

      {mode === 'alta' && readyAlta.length > 1 && (
        <button
          type="button"
          onClick={confirmAll}
          disabled={!ps.online}
          data-testid="confirm-all"
          className="min-h-[48px] bg-accent px-4 text-xs uppercase tracking-[0.16em] text-accent-fg disabled:bg-surface disabled:text-muted"
        >
          {ps.online ? t('confirmAll', { count: readyAlta.length }) : t('noSignal')}
        </button>
      )}

      <ul className="flex flex-col gap-3" aria-label={t('stripLabel')}>
        {mine.map((s) =>
          mode === 'alta' ? (
            <AltaCard
              key={s.id}
              shot={s}
              isSuperAdmin={isSuperAdmin}
              online={ps.online}
              onRetake={() => setRetakeId(s.id)}
              onChoose={(c) => ps.choose(s.id, c)}
              onEdits={(e) => ps.setEdits(s.id, e)}
              onToggleManual={(on) => ps.toggleManual(s.id, on)}
              onConfirm={(o) => void confirmOne(s.id, o)}
              requested={requestedOf(s.chosen?.cardId)}
              onRemove={() => ps.remove(s.id)}
            />
          ) : (
            <QuoteCard
              key={s.id}
              shot={s}
              isSuperAdmin={isSuperAdmin}
              online={ps.online}
              onRetake={() => setRetakeId(s.id)}
              onChoose={(c) => ps.choose(s.id, c)}
              onToggleManual={(on) => ps.toggleManual(s.id, on)}
              onRemove={() => ps.remove(s.id)}
              requested={requestedOf(s.chosen?.cardId)}
            />
          ),
        )}
      </ul>

      <OverCapDialog ask={ask} name={ask?.name ?? ''} onAnswer={answer} />

      {isSuperAdmin && <UsageToday />}
    </div>
  );
}

/** Una tarjeta lista se puede confirmar en lote si el costo no exige que el súper-admin lo teclee. */
function canConfirm(s: { chosen: { prefill?: { marketCents: number | null } } | null; edits: { costInput: string | null } | null }, isSuperAdmin: boolean): boolean {
  if (!isSuperAdmin) return true;
  const p = s.chosen?.prefill;
  return !(p && p.marketCents === null && s.edits?.costInput === null);
}

/** FT-30: el número de hoy a la vista sin pedirlo (solo súper-admin); si no carga, no estorba. */
function UsageToday() {
  const t = useTranslations('admin.photo');
  const locale = useLocale() as AppLocale;
  const q = useQuery({ queryKey: ['photo-usage'], queryFn: () => getPhotoUsage(), retry: false });
  const todayKey = mexicoDateKey(new Date());
  const today = q.data?.days.find((d) => d.date === todayKey);
  return (
    <p className="text-sm text-muted" data-testid="usage-today">
      {today ? t('usageToday', { shots: today.shots, cost: today.costUnknown ? t('usage.costUnknown') : formatMoneyCents(today.costCentsMxn, locale) }) : null}{' '}
      <Link href="/admin/foto/uso" className="underline">
        {t('usageLink')}
      </Link>
      {' · '}
      <Link href="/admin/foto/settings" className="underline" data-testid="settings-link">
        {t('stock.settingsLink')}
      </Link>
    </p>
  );
}

/** Día calendario de hoy en México (YYYY-MM-DD), el mismo huso con que el servidor agrupa `days[].date`. */
export function mexicoDateKey(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
