'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { DECKS_FLOOR_KEY, getDecksFloor, isValidDecksFloorCents, updateDecksFloor } from '@/lib/api/decks-floor';
import { asApiError } from '@/lib/api-client';
import { centsToPesosInput, pesosToCentsOrNull } from '@/lib/money-input';
import { formatMoneyCents } from '@/lib/format';
import { useRole } from '@/lib/role';
import type { AppLocale } from '@/i18n/routing';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import { sanitizeDecimal } from './curve-draft';

/**
 * §PISO-DECKS §5 — piso para las cartas de los decks publicados. Bloque propio del editor de la curva, con su
 * guardado y su confirmación; solo `super_admin` (autoriza el servidor). `0` = apagado. Los montos y conteos son del
 * servidor; lo único del cliente es convertir los pesos tecleados a centavos.
 */
export function DecksFloorSection() {
  const t = useTranslations('admin.m2.curve.decksFloor');
  const tc = useTranslations('common');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const getError = useErrorMessage('operator');
  const { isSuperAdmin } = useRole();
  /** `null` = sin editar: el campo muestra lo guardado en el servidor. */
  const [raw, setRaw] = useState<string | null>(null);
  /** Centavos pendientes de confirmar. */
  const [confirmCents, setConfirmCents] = useState<number | null>(null);

  const current = useQuery({
    queryKey: DECKS_FLOOR_KEY,
    queryFn: getDecksFloor,
    enabled: isSuperAdmin,
  });

  const save = useMutation({
    mutationFn: updateDecksFloor,
    onSuccess: (res) => {
      setConfirmCents(null);
      setRaw(null);
      qc.setQueryData(DECKS_FLOOR_KEY, res);
      void qc.invalidateQueries({ queryKey: ['master-set-binder'] });
      void qc.invalidateQueries({ queryKey: ['master-sets'] });
    },
    onError: () => setConfirmCents(null),
  });

  if (!isSuperAdmin) return null;

  const data = current.data;
  const value = raw ?? (data ? centsToPesosInput(data.floorCents) : '');
  const cents = pesosToCentsOrNull(value);
  const valid = cents !== null && isValidDecksFloorCents(cents);
  const dirty = data !== undefined && raw !== null && cents !== data.floorCents;
  const rejected =
    save.isError &&
    asApiError(save.error)?.code === 'VALIDATION_ERROR' &&
    asApiError(save.error)?.details?.field === 'floorCents';

  return (
    <section
      className="flex flex-col gap-3 border border-border p-4"
      aria-labelledby="decks-floor-title"
      data-testid="decks-floor-section"
    >
      <h4 id="decks-floor-title" className="eyebrow">
        {t('title')}
      </h4>
      <p id="decks-floor-hint" className="text-xs text-muted">
        {t('hint')}
      </p>
      <QueryState
        isLoading={current.isLoading}
        isError={current.isError}
        error={current.error}
        onRetry={() => current.refetch()}
      >
        {data && (
          <form
            className="flex flex-col gap-3"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!dirty || !valid || cents === null) return;
              save.reset();
              setConfirmCents(cents);
            }}
          >
            <div className="flex flex-wrap items-center gap-4">
              <span
                className={`flex items-baseline gap-1.5 border-b pb-1 focus-within:shadow-focus ${
                  valid ? 'border-border-strong' : 'border-accent'
                }`}
              >
                <span className="shrink-0 font-mono text-[11px] text-muted">MX$</span>
                <input
                  id="decks-floor-input"
                  aria-labelledby="decks-floor-title"
                  aria-describedby="decks-floor-hint"
                  aria-invalid={valid ? undefined : true}
                  className="tabular-nums w-28 bg-transparent font-mono text-[13px] text-text outline-none"
                  inputMode="decimal"
                  value={value}
                  onChange={(e) => {
                    save.reset();
                    setRaw(sanitizeDecimal(e.target.value));
                  }}
                />
              </span>
              <Button type="submit" disabled={!dirty || !valid} loading={save.isPending} data-testid="decks-floor-save">
                {t('save')}
              </Button>
              {raw !== null && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    save.reset();
                    setRaw(null);
                  }}
                >
                  {tc('cancel')}
                </Button>
              )}
            </div>
            {!valid && (
              <span className="text-xs text-accent" role="alert">
                {t('invalid')}
              </span>
            )}
            {/* PD-11: apagado (lo GUARDADO, no lo tecleado) no aplica a ninguna carta. */}
            {data.floorCents > 0 && (
              <p className="text-xs text-muted" data-testid="decks-floor-applies">
                {data.lastGoodAt === null
                  ? t('neverComputed')
                  : t('applies', { cards: data.cardCount, decks: data.deckCount })}
              </p>
            )}
            {save.isSuccess && (
              <Banner variant="success" role="status">
                {t('saved')}
              </Banner>
            )}
            {save.isError && (
              <Banner variant="danger" role="alert">
                {rejected ? t('rejected') : getError(save.error)}
              </Banner>
            )}
          </form>
        )}
      </QueryState>

      <Modal
        open={confirmCents !== null}
        onClose={() => setConfirmCents(null)}
        title={t('title')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmCents(null)}>
              {tc('cancel')}
            </Button>
            <Button
              loading={save.isPending}
              onClick={() => confirmCents !== null && save.mutate(confirmCents)}
              data-testid="decks-floor-confirm"
            >
              {t('save')}
            </Button>
          </>
        }
      >
        {confirmCents !== null && (
          <p className="text-sm" data-testid="decks-floor-confirm-body">
            {confirmCents === 0
              ? t('confirmOff')
              : t('confirm', { amount: formatMoneyCents(confirmCents, locale) })}
          </p>
        )}
      </Modal>
    </section>
  );
}
