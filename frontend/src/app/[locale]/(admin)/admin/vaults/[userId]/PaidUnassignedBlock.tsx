'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ApiClientError } from '@/lib/api-client';
import { useIdemKey } from '@/lib/api/use-idem-key';
import { parseCostPesos } from '@/lib/api/inventory-cost';
import { useRole } from '@/lib/role';
import { Link } from '@/i18n/navigation';
import { CardNumberCollection, CardPhotoViewer, type CardIdentity } from '@/components/domain/CardInfoDetail';
import { cn } from '@/lib/cn';
import { useFinishLabel } from '@/lib/finish-label';
import { canRemedy, lineCardFacts, reasonKey, remedyUnassignedLine, type PaidUnassignedLine, type RemedyOutcome } from '@/lib/api/vault-unassigned';
import { sortPreparationItems } from '@/lib/preparation-order';
import type { Finish } from '@/types/contract';
import { SetGroupedList } from '../../m4/prep-shared';

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

const raw = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** §ORDEN-SET: mismo comparador que el servidor; clave de set, fecha, número y prefijo vienen del servidor dentro de `card` (no se derivan aquí). */
export function orderedBySet(lines: PaidUnassignedLine[]) {
  return sortPreparationItems(
    lines.map((line) => {
      const c = (line.card ?? {}) as Record<string, unknown>;
      return {
        line,
        inventoryItemId: line.orderItemId,
        folio: line.folio ?? '',
        card: {
          // Comparador: valores TAL CUAL del servidor (sin recortar); el único trim es la regla «tiene número» del comparador.
          name: raw(c.name) ?? '',
          finish: raw(line.finish) as Finish | null,
          setKey: raw(c.setKey),
          setName: raw(c.setName),
          number: raw(c.number),
          setReleaseDate: str(c.setReleaseDate),
          numberSort: typeof c.numberSort === 'number' ? c.numberSort : null,
          numberPrefix: typeof c.numberPrefix === 'string' ? c.numberPrefix : null,
          language: line.language,
        },
      };
    }),
  );
}

/** Código de idioma del servidor («en», «ja») ⇒ nombre legible en el idioma de la pantalla; si no se reconoce, se omite (nunca el código crudo). */
export function languageName(code: string | null | undefined, locale: string): string | null {
  if (!code) return null;
  try {
    const n = new Intl.DisplayNames([locale], { type: 'language' }).of(code);
    return n && n.toLowerCase() !== code.toLowerCase() ? n : null;
  } catch {
    return null;
  }
}

const TAG = 'font-mono text-[11px] uppercase tracking-[0.06em]';

/**
 * Dueño 2026-11-26: «Pagadas sin asignar (k)» en «Qué debe haber»: las cartas que el cliente PAGÓ y siguen «Requiere
 * atención» (sin copia igual) no son piezas a su nombre, así que ningún otro grupo las mostraba. Una fila por línea: foto,
 * nombre, set (nombre y clave), número, condición, folio original, pedido (enlace a su detalle) y motivo en frase llana.
 * Datos: `paidUnassigned` de la lectura física del cliente (ASSUMED; ver `PaidUnassignedLine`).
 */
export function PaidUnassignedBlock({ lines, userId, ownerName }: { lines: PaidUnassignedLine[]; userId?: string; ownerName?: string | null }) {
  const t = useTranslations('admin.vaults.physical.paidUnassigned');
  const tr = useTranslations('admin.m3.fulfillment');
  const finishLabel = useFinishLabel();
  const locale = useLocale();
  if (lines.length === 0) return null;
  return (
    <section aria-labelledby="paid-unassigned-block" data-testid="paid-unassigned-block" className="flex flex-col gap-3">
      <h3 id="paid-unassigned-block" className={cn(TAG, 'text-accent')}>
        {t('title', { count: lines.length })}
      </h3>
      <p className="text-sm text-muted">{t('help')}</p>
      <SetGroupedList
        testId="paid-unassigned-items"
        items={orderedBySet(lines)}
        keyOf={(r) => r.inventoryItemId}
        render={({ line: l }) => {
          const f = lineCardFacts({ card: l.card, folio: l.folio, imageUrl: l.imageUrl, finish: l.finish });
          // Código legible (ptcgoCode) = `card.setCode` del servidor; null ⇒ sin código (⛔ no usar `setKey`).
          const c = (l.card ?? {}) as Record<string, unknown>;
          const identity: CardIdentity = {
            name: f.name ?? '—',
            sealed: f.isSealed,
            number: f.number,
            setName: f.setName,
            setCode: str(c.setCode),
            setPrintedTotal: typeof c.setPrintedTotal === 'number' ? c.setPrintedTotal : null,
            imageSmallUrl: f.imageUrl,
            imageLargeUrl: str(c.imageLargeUrl),
          };
          return (
            <li key={l.orderItemId} className="flex items-start gap-3 border-l-2 border-l-accent pl-3 text-sm text-text" data-testid={`paid-unassigned-${l.orderItemId}`}>
              <CardPhotoViewer
                card={identity}
                thumbClassName="w-[72px] shrink-0 self-start sm:w-16"
                testId={`paid-unassigned-photo-${l.orderItemId}`}
              />
              <div className="flex min-w-0 flex-col gap-1">
                <span lang="en" className="font-medium">{f.name ?? '—'}</span>
                <CardNumberCollection card={identity} testIdPrefix={`paid-unassigned-${l.orderItemId}`} />
                <span className="font-mono text-xs text-muted">
                  {[f.condition, finishLabel(f.finish), f.folio].filter(Boolean).join(' · ')}
                </span>
                <span className="text-xs text-accent">{tr('attention', { reason: tr(`reason.${reasonKey(l.reason)}`) })}</span>
                <Link
                  href={`/admin/m3/${l.orderId}`}
                  className="inline-flex min-h-[44px] items-center self-start text-xs text-text underline underline-offset-4 hover:text-accent focus-visible:shadow-focus focus-visible:outline-none"
                >
                  {t('order', { n: l.orderNumber ?? l.orderId })}
                </Link>
                {userId &&
                  (canRemedy(l) ? (
                    <RemedyAction userId={userId} line={l} cardLabel={[f.name ?? '—', finishLabel(f.finish), languageName(l.language, locale), f.condition].filter(Boolean).join(' · ')} ownerName={ownerName ?? null} />
                  ) : (
                    <p className="text-xs text-muted" data-testid={`remedy-blocked-${l.orderItemId}`}>{t('remedy.doubleCharge')}</p>
                  ))}
              </div>
            </li>
          );
        }}
      />
    </section>
  );
}

type Err = { kind: 'costRequired' } | { kind: 'costOutOfRange' } | { kind: 'generic' } | { kind: 'ineligible' } | { kind: 'changed'; outcome: RemedyOutcome | null };

/** §BOVEDA-REMEDIAR BR-10: UN botón por línea + confirmación de un paso. Dinero (costo) solo para súper-admin (BR-7). */
function RemedyAction({ userId, line, cardLabel, ownerName }: { userId: string; line: PaidUnassignedLine; cardLabel: string; ownerName: string | null }) {
  const t = useTranslations('admin.vaults.physical.paidUnassigned.remedy');
  const { isSuperAdmin } = useRole();
  const qc = useQueryClient();
  const idem = useIdemKey();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<Err | null>(null);
  const [outcome, setOutcome] = useState<RemedyOutcome | null>(line.remedy?.outcomePreview ?? null);
  const [folio, setFolio] = useState<string | null>(line.remedy?.folio ?? null);
  const [cost, setCost] = useState('');
  const [costTouched, setCostTouched] = useState(false);
  const suggested = line.remedy?.suggestedCostCents ?? null;
  const costValue = costTouched ? cost : suggested != null ? (suggested / 100).toFixed(2) : cost;
  const costCents = parseCostPesos(costValue);
  const showCost = isSuperAdmin && (outcome === 'created' || err?.kind === 'costRequired' || err?.kind === 'costOutOfRange');

  const m = useMutation({
    mutationFn: () =>
      remedyUnassignedLine(userId, line.orderItemId, {
        idempotencyKey: idem.get(),
        ...(outcome ? { confirmOutcome: outcome } : {}),
        ...(isSuperAdmin && showCost && costCents != null ? { costCents } : {}),
      }),
    onSuccess: async () => {
      idem.renew();
      setOpen(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin-vault-physical', userId] }),
        qc.invalidateQueries({ queryKey: ['admin-vaults'] }),
      ]);
    },
    onError: (e) => {
      if (e instanceof ApiClientError) {
        if (e.status === 422 && e.code === 'COST_REQUIRED') return setErr({ kind: 'costRequired' });
        if (e.status === 422 && e.code === 'COST_OUT_OF_RANGE') return setErr({ kind: 'costOutOfRange' });
        if (e.status === 409 && e.code === 'REMEDY_OUTCOME_CHANGED') {
          const d = (e.details ?? {}) as Record<string, unknown>;
          const next = d.outcome === 'assigned' || d.outcome === 'replaced' || d.outcome === 'created' ? d.outcome : null;
          idem.renew();
          setOutcome(next);
          if (typeof d.folio === 'string') setFolio(d.folio);
          // Si ahora hay que «crear»: el costo se prellena con el 70 % que manda el servidor (vista previa refrescada); nunca se calcula aquí.
          setCostTouched(false);
          setCost('');
          void qc.invalidateQueries({ queryKey: ['admin-vault-physical', userId] });
          return setErr({ kind: 'changed', outcome: next });
        }
        if (e.status === 409 || e.status === 404) {
          idem.renew();
          void qc.invalidateQueries({ queryKey: ['admin-vault-physical', userId] });
          return setErr({ kind: 'ineligible' });
        }
      }
      setErr({ kind: 'generic' });
    },
  });

  const close = () => {
    if (m.isPending) return;
    setOpen(false);
    setErr(null);
  };
  const confirm = () => {
    if (m.isPending) return; // doble clic: la misma clave, un solo envío en vuelo
    if (showCost && costCents == null) return setErr({ kind: 'costRequired' });
    setErr(null);
    m.mutate();
  };
  const what = outcome
    ? t(`what.${outcome}`, { folio: folio ?? '—' })
    : t('what.unknown');

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="min-h-[44px] self-start"
        data-testid={`remedy-btn-${line.orderItemId}`}
        onClick={() => {
          setErr(null);
          setOpen(true);
        }}
      >
        {t('button')}
      </Button>
      <Modal
        open={open}
        onClose={close}
        title={t('title')}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={close} disabled={m.isPending} data-testid={`remedy-cancel-${line.orderItemId}`}>
              {t('cancel')}
            </Button>
            {err?.kind !== 'ineligible' && (
              <Button type="button" loading={m.isPending} onClick={confirm} data-testid={`remedy-confirm-${line.orderItemId}`}>
                {t('confirm')}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-3" data-testid={`remedy-modal-${line.orderItemId}`}>
          <p>{t('intro', { owner: ownerName ?? t('ownerFallback') })}</p>
          <p className="font-medium" lang="en">{cardLabel}</p>
          <p data-testid={`remedy-what-${line.orderItemId}`}>{what}</p>
          {showCost && (
            <Input
              label={t('cost')}
              hint={t('costHint')}
              inputMode="decimal"
              prefix="MX$"
              value={costValue}
              onChange={(e) => {
                setCost(e.target.value);
                setCostTouched(true);
              }}
              error={err?.kind === 'costRequired' ? t('error.costRequired') : err?.kind === 'costOutOfRange' ? t('error.costOutOfRange') : undefined}
              data-testid={`remedy-cost-${line.orderItemId}`}
            />
          )}
          {err && err.kind !== 'costRequired' && !(err.kind === 'costOutOfRange' && showCost) && (
            <p role="alert" className="text-accent" data-testid={`remedy-error-${line.orderItemId}`}>
              {err.kind === 'changed' ? t('error.changed') : t(`error.${err.kind}`)}
            </p>
          )}
          {err?.kind === 'costRequired' && !isSuperAdmin && (
            <p role="alert" className="text-accent">{t('error.costRequiredOperator')}</p>
          )}
        </div>
      </Modal>
    </>
  );
}
