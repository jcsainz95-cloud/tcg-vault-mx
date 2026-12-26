'use client';

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ChevronLeft } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { useRole } from '@/lib/role';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/cn';
import { Banner } from '@/components/ui/Banner';
import { Toaster, useToasts } from '@/components/ui/Toast';
import type { CardDTO } from '@/types/contract';
import { AddGradedModal } from '../AddGradedModal';
import { ArmarStep } from './ArmarStep';
import type { LineActions } from './LineControls';
import { lotStore, type LotStore } from './lot-store';
import { usePreview } from './use-preview';
import {
  addLine,
  copyFirstCost,
  isBusy,
  lineView,
  lotCardOf,
  MAX_COPIES,
  pricingOf,
  resolveAuto,
  tapCard,
  withVersion,
  type LotLine,
  type LotState,
  type Step,
} from './lot';

const STEPS: Step[] = ['armar', 'revisar', 'listo'];

/** §ALTA-LOTE — «Alta por lote» en página completa (operador y súper-admin). */
export function AltaView() {
  const { user, ready } = useSession();
  const [store, setStore] = useState<LotStore | null>(null);
  const searchParams = useSearchParams();
  const q = searchParams?.get('q')?.trim().slice(0, 60) || null;

  useEffect(() => {
    if (!ready) return;
    const next = lotStore(user?.id ?? 'anon');
    // `?q=` (el enlace «Buscar en inventario») llena el buscador y lleva al paso «Armar».
    if (q) next.update((s) => ({ ...s, query: q, step: isBusy(s) ? s.step : 'armar' }));
    setStore(next);
  }, [ready, user?.id, q]);

  if (!store) return <div aria-busy="true" />;
  return <Lot key={store.key} store={store} />;
}

function Lot({ store }: { store: LotStore }) {
  const t = useTranslations('admin.lot');
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  const { isSuperAdmin } = useRole();
  const { toasts, push: pushToast, dismiss: dismissToast } = useToasts();
  const [limitHit, setLimitHit] = useState(false);
  const [graded, setGraded] = useState(false);

  const preview = usePreview(
    state.lines.map((l) => l.card.id),
    'full',
  );
  const busy = isBusy(state);

  // AL-6: con la consulta en la mano, cada línea recién nacida toma su versión (o «Elige versión»).
  useEffect(() => {
    if (!state.lines.some((l) => l.versionState === 'auto' && preview.cards[l.card.id]?.versions)) return;
    store.update((s) => ({
      ...s,
      lines: s.lines.map((l) => (preview.cards[l.card.id] ? resolveAuto(l, preview.cards[l.card.id]) : l)),
    }));
  }, [state.lines, preview.cards, store]);

  const views = useMemo(
    () => state.lines.map((l) => lineView(l, preview.cards[l.card.id], state.acq, isSuperAdmin)),
    [state.lines, state.acq, preview.cards, isSuperAdmin],
  );

  const editLine = useCallback(
    (id: string, fn: (l: LotLine) => LotLine) => {
      store.update((s) => (isBusy(s) ? s : { ...s, lines: s.lines.map((l) => (l.id === id && !l.apart ? fn(l) : l)) }));
    },
    [store],
  );

  const actions: LineActions = useMemo(
    () => ({
      version: (id, v) => editLine(id, (l) => withVersion(l, { version: v })),
      language: (id, language) => editLine(id, (l) => withVersion(l, { language })),
      qty: (id, delta) =>
        store.update((s) => {
          if (isBusy(s)) return s;
          const lines = s.lines.flatMap((l) => {
            if (l.id !== id) return [l];
            const qty = Math.min(MAX_COPIES, l.qty + delta);
            // «−» con una sola copia quita la línea (maqueta).
            return qty < 1 ? [] : [{ ...l, qty, failure: undefined }];
          });
          return { ...s, lines };
        }),
      cost: (id, cost) => editLine(id, (l) => ({ ...l, cost, costTouched: true, failure: undefined })),
      gift: (id, gift) => editLine(id, (l) => ({ ...l, gift, failure: undefined })),
      remove: (id) => store.update((s) => (isBusy(s) ? s : { ...s, lines: s.lines.filter((l) => l.id !== id) })),
      another: (id) => {
        const line = store.get().lines.find((l) => l.id === id);
        if (!line || isBusy(store.get())) return;
        const res = addLine(store.get().lines, line.card);
        setLimitHit(res.full);
        store.update((s) => ({ ...s, lines: addLine(s.lines, line.card).lines }));
      },
      keepDuplicate: (id) => editLine(id, (l) => ({ ...l, keepDuplicate: true })),
    }),
    [editLine, store],
  );

  const tap = useCallback(
    (card: CardDTO) => {
      store.update((s) => {
        if (isBusy(s)) return s;
        const res = tapCard(s.lines, lotCardOf(card));
        setLimitHit(res.full);
        return { ...s, lines: res.lines };
      });
    },
    [store],
  );

  const setStep = useCallback(
    (step: Step) => {
      store.update((s) => ({ ...s, step, notice: null }));
      if (typeof window !== 'undefined') window.scrollTo?.({ top: 0 });
    },
    [store],
  );

  const onQuery = useCallback((query: string) => store.update((s) => (s.query === query ? s : { ...s, query })), [store]);

  return (
    <div className="flex flex-col gap-4 [container-type:inline-size]">
      <Link href="/admin/m1" className="inline-flex min-h-11 items-center gap-1 self-start text-sm text-text underline-offset-4 hover:underline focus-visible:shadow-focus focus-visible:outline-none">
        <ChevronLeft size={16} aria-hidden />
        {t('back')}
      </Link>
      <header className="flex flex-wrap items-end justify-between gap-2 border-b border-border-strong pb-3">
        <h1 className="font-serif text-2xl text-text">{t('title')}</h1>
        <ol aria-label={t('stepsLabel')} className="flex gap-4 text-sm">
          {STEPS.map((s) => (
            <li key={s} aria-current={state.step === s ? 'step' : undefined} className={cn(state.step === s ? 'border-b-2 border-accent font-bold text-text' : 'text-muted')}>
              {t(`step.${s}`)}
            </li>
          ))}
        </ol>
      </header>

      {store.saveFailed() && (
        <Banner variant="danger" role="alert">
          {t('saveFailed')}
        </Banner>
      )}
      {preview.error && (
        <Banner
          variant="danger"
          role="alert"
          action={
            <button type="button" className="min-h-11 text-sm underline underline-offset-4" onClick={preview.retry}>
              {t('retry')}
            </button>
          }
        >
          {t('previewError')}
        </Banner>
      )}

      {state.step === 'armar' && (
        <ArmarStep
          query={state.query}
          setId={state.setId}
          onQuery={onQuery}
          onSet={(setId) => store.update((s) => ({ ...s, setId }))}
          views={views}
          contribution={state.acq === 'aportacion_en_especie'}
          busy={busy}
          limitHit={limitHit}
          actions={actions}
          onTap={tap}
          onCopyFirst={() =>
            store.update((s: LotState) => {
              const first = s.lines[0];
              if (!first || isBusy(s)) return s;
              return { ...s, lines: copyFirstCost(s.lines, pricingOf(preview.cards[first.card.id], first, isSuperAdmin).suggested) };
            })
          }
          onReview={() => setStep('revisar')}
          onAddGraded={() => setGraded(true)}
          onVersionsChanged={(id) => preview.refresh([id])}
        />
      )}

      <Toaster toasts={toasts} onDismiss={dismissToast} />
      {graded && <AddGradedModal open card={null} onClose={() => setGraded(false)} onToast={pushToast} />}
    </div>
  );
}
