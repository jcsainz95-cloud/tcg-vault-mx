'use client';

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { ChevronLeft } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { useRole } from '@/lib/role';
import { useSession } from '@/lib/session';
import { getAltaBatch, postAltaBatch } from '@/lib/api/inventory-alta';
import { cn } from '@/lib/cn';
import { Banner } from '@/components/ui/Banner';
import { Toaster, useToasts } from '@/components/ui/Toast';
import type { CardDTO } from '@/types/contract';
import { AddGradedModal } from '../AddGradedModal';
import { ArmarStep } from './ArmarStep';
import { RevisarStep } from './RevisarStep';
import { ListoStep } from './ListoStep';
import { browserLock, runUpload, type UploadDeps } from './upload';
import { STALE_PRODUCT_CODES } from '../ids-capture';
import type { LineActions } from './LineControls';
import { lotStore, type LotStore } from './lot-store';
import { usePreview } from './use-preview';
import {
  addLine,
  copyFirstCost,
  isBusy,
  lineView,
  lotCardOf,
  emptyLot,
  MAX_COPIES,
  parsePct,
  pricingOf,
  resolveAuto,
  selOf,
  tapCard,
  templateOf,
  totals,
  versionText,
  withVersion,
  type LotLine,
  type LotState,
  type Step,
  type UploadJob,
} from './lot';

const STEPS: Step[] = ['armar', 'revisar', 'listo'];

/** Las pruebas cambian el reloj y las esperas; la app usa las del navegador. */
export const uploadDeps: UploadDeps = {
  send: (body) => postAltaBatch(body),
  lookup: (key) => getAltaBatch(key),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
  lock: browserLock,
};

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

  // AL-17: al entrar a «Revisar» se vuelve a pedir TODO el lote.
  const refreshPreview = preview.refresh;
  useEffect(() => {
    if (state.step === 'revisar') refreshPreview();
  }, [state.step, refreshPreview]);

  /* ── subida ── */
  const queryClient = useQueryClient();
  // AL-21 / AL-26: una tanda que quedó en vuelo (recarga, pestaña cerrada) se resuelve sola al volver.
  // También si la que subía era OTRA pestaña y se cerró: aquí se espera el candado y se toma el relevo.
  useEffect(() => {
    if (busy) void runUpload(store, uploadDeps);
  }, [store, busy]);

  const invalidateInventory = useCallback(() => {
    for (const key of ['admin-inventory', 'variant-pieces', 'pending-publish']) void queryClient.invalidateQueries({ queryKey: [key] });
  }, [queryClient]);
  const createdCount = state.done.reduce((n, d) => n + d.folios.length, 0);
  useEffect(() => {
    if (createdCount > 0) invalidateInventory();
  }, [createdCount, invalidateInventory]);

  // §ALTA-LIGA-2 §3 (AL-4): la versión manual se fusionó ⇒ se re-piden las versiones y se re-selecciona la equivalente.
  const [remapped, setRemapped] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const stale = state.lines.filter((l) => l.failure && STALE_PRODUCT_CODES.includes(l.failure.code) && !remapped.has(l.id));
    if (stale.length === 0) return;
    setRemapped((prev) => new Set([...prev, ...stale.map((l) => l.id)]));
    preview.refresh(stale.map((l) => l.card.id));
  }, [state.lines, remapped, preview]);
  useEffect(() => {
    const gone = (l: LotLine) => {
      const versions = preview.cards[l.card.id]?.versions;
      const id = l.version?.cardProductId;
      return remapped.has(l.id) && id != null && versions != null && !versions.some((v) => v.stamp?.productId === id);
    };
    if (!state.lines.some(gone)) return;
    store.update((s) => ({
      ...s,
      lines: s.lines.map((l) => {
        if (!gone(l)) return l;
        const same = preview.cards[l.card.id].versions!.filter((v) => v.language === l.language && v.finish === l.version!.finish);
        const next = same.find((v) => v.stamp) ?? same.find((v) => !v.stamp && !v.pattern);
        return next ? { ...l, version: selOf(next) } : { ...l, version: null, versionState: 'pick' };
      }),
    }));
  }, [preview.cards, state.lines, remapped, store]);

  const pctText = state.pct ?? (preview.pctDefault == null ? '' : String(preview.pctDefault));
  const pct = parsePct(pctText);
  const contribution = state.acq === 'aportacion_en_especie';
  const sendable = views.filter((v) => v.sendable);
  const pctValid = !contribution || pct != null;
  const canSubmit = !busy && !preview.error && pctValid && sendable.length > 0 && !views.some((v) => v.blocks);

  function submit() {
    if (!canSubmit) return;
    const job: UploadJob = {
      lineIds: sendable.map((v) => v.line.id),
      templates: Object.fromEntries(sendable.map((v) => [v.line.id, templateOf(v, { acq: state.acq, pct: pct ?? 0, locationId: state.locationId })])),
      labels: Object.fromEntries(sendable.map((v) => [v.line.id, versionText(v.card, v.line)])),
      total: 0,
      done: 0,
      isolate: [],
      touchedAt: 0,
    };
    void runUpload(store, uploadDeps, job);
  }

  const clearLot = useCallback(() => {
    store.update((s) => (isBusy(s) ? s : { ...emptyLot(), acq: s.acq, pct: s.pct, locationId: s.locationId, query: s.query, setId: s.setId }));
    setLimitHit(false);
  }, [store]);

  const newLot = useCallback(() => {
    // Lo que no subió (aportación sin precio) sigue en el lote.
    store.update((s) => (isBusy(s) ? s : { ...s, done: [], carry: false, notice: null, step: 'armar' }));
    window.scrollTo?.({ top: 0 });
  }, [store]);

  const fix = useCallback(
    (lineId: string) => {
      setStep('revisar');
      // Vuelve a «Revisar» EN esa línea (AL-10).
      setTimeout(() => {
        const el = document.getElementById(`lot-line-${lineId}`);
        el?.scrollIntoView?.({ block: 'center' });
        el?.focus();
      }, 0);
    },
    [setStep],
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

      {state.step === 'revisar' && (
        <RevisarStep
          views={views}
          superAdmin={isSuperAdmin}
          acq={state.acq}
          onAcq={(acq) => store.update((s) => (isBusy(s) ? s : { ...s, acq }))}
          pct={pctText}
          pctValid={pctValid}
          onPct={(v) => store.update((s) => (isBusy(s) ? s : { ...s, pct: v }))}
          locationId={state.locationId}
          onLocation={(locationId) => store.update((s) => (isBusy(s) ? s : { ...s, locationId, notice: null }))}
          job={state.job}
          uploading={busy}
          retrying={state.inflight?.unansweredAt != null}
          notice={state.notice}
          canSubmit={canSubmit}
          submitPieces={busy ? (state.job?.total ?? 0) : totals(sendable).pieces}
          actions={actions}
          onAddMore={() => setStep('armar')}
          onSubmit={submit}
          onClear={clearLot}
          onVersionsChanged={(id) => preview.refresh([id])}
        />
      )}

      {state.step === 'listo' && (
        <ListoStep
          done={state.done}
          failed={state.lines.filter((l) => l.failure)}
          superAdmin={isSuperAdmin}
          pending={state.lines.length}
          onFix={fix}
          onClear={clearLot}
          onNew={newLot}
        />
      )}

      <Toaster toasts={toasts} onDismiss={dismissToast} />
      {graded && (
        <AddGradedModal
          open
          card={null}
          onClose={() => setGraded(false)}
          onToast={pushToast}
          onCreated={() => {
            setGraded(false);
            invalidateInventory();
          }}
        />
      )}
    </div>
  );
}
