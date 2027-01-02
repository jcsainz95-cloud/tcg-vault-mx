'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { markBuylistInPerson, unmarkBuylistInPerson } from '@/lib/api/buylist-persona';
import { ApiClientError } from '@/lib/api-client';
import { formatDateTimeMx, formatMoneyCents } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { AppLocale } from '@/i18n/routing';
import type { AdminBuylistDTO } from '@/types/contract';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useStoreCreditError } from '@/components/domain/store-credit/useStoreCreditError';

/** Estados en los que el dueño puede marcar o quitar la marca (contrato PERSONA §1.2); el servidor manda con su 409. */
const MARKABLE = new Set(['ofertada', 'aceptada']);

/** `cotizada` con oferta `pending_authorization` también admite marcar y quitar (contrato PERSONA §1.2 / criterio 10). */
function canMark(r: AdminBuylistDTO): boolean {
  return MARKABLE.has(r.status) || (r.status === 'cotizada' && r.offerState === 'pending_authorization');
}

/** §BUYLIST-PERSONA — «En persona» en versalita mono; ⇔ `deliveryMode === 'in_person'` (lo dice el servidor). */
export function InPersonTag({ deliveryMode, className }: { deliveryMode?: string | null; className?: string }) {
  const t = useTranslations('admin.m5.persona');
  if (deliveryMode !== 'in_person') return null;
  return (
    <span className={cn('border border-text px-1.5 font-mono text-[11px] uppercase tracking-[0.06em] text-text', className)} data-testid="in-person-tag">
      {t('tag')}
    </span>
  );
}

/** Mensaje de un error de la función: copy propio por código; si no, el catálogo de siempre. */
export function usePersonaError() {
  const t = useTranslations('admin.m5.persona.errors');
  const getError = useStoreCreditError('operator');
  return (e: unknown): string => {
    const code = e instanceof ApiClientError ? e.code : null;
    return code && t.has(code) ? t(code) : getError(e);
  };
}

function hasLiveGuide(r: AdminBuylistDTO): boolean {
  return r.inboundShipment?.status === 'guia' || !!r.shipmentTrackingNumber;
}

/**
 * Botón «Entrega en persona» / «Quitar entrega en persona» con confirmación que dice qué cambia. El neto que se muestra
 * es el del servidor (`offerNet.grossCents`: en `ofertada`/`aceptada` el servidor manda `payout: null`; con envío 0 tras marcar neto = bruto): ⛔ aquí no se resta ni se suma nada.
 */
export function InPersonControl({ req, onDone }: { req: AdminBuylistDTO; onDone?: (text: string) => void }) {
  const t = useTranslations('admin.m5.persona');
  const tc = useTranslations('common');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const errText = usePersonaError();
  const [open, setOpen] = useState(false);
  const inPerson = req.deliveryMode === 'in_person';

  const m = useMutation({
    mutationFn: () => (inPerson ? unmarkBuylistInPerson(req.id) : markBuylistInPerson(req.id)),
    onSuccess: () => {
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ['admin-buylist'] });
      onDone?.(t(inPerson ? 'unmarked' : 'marked', { id: req.id }));
    },
  });

  if (!canMark(req) || (!inPerson && !!req.sellerShippedDeclaredAt)) return null;
  const gross = req.offerNet?.grossCents ?? req.payout?.grossCents;

  function close() {
    setOpen(false);
    m.reset();
  }

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)} data-testid={`in-person-toggle-${req.id}`}>
        {inPerson ? t('unmarkAction') : t('markAction')}
      </Button>
      <Modal
        open={open}
        onClose={close}
        title={inPerson ? t('unmarkTitle') : t('markTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              {tc('cancel')}
            </Button>
            <Button loading={m.isPending} onClick={() => m.mutate()} data-testid="in-person-confirm">
              {inPerson ? t('unmarkConfirm') : t('markConfirm')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2 text-sm" data-testid="in-person-confirm-body">
          {inPerson ? (
            <>
              <p>{t('unmarkBody1')}</p>
              <p>{t('unmarkBody2')}</p>
            </>
          ) : (
            <>
              <p>{t('markBody1')}</p>
              <p>
                {typeof gross === 'number' ? t('markNet', { gross: formatMoneyCents(gross, locale) }) : t('markNetNoFigure')}
              </p>
              {hasLiveGuide(req) && (
                <p className="text-accent" data-testid="in-person-guide-warning">
                  {t('markGuide')}
                </p>
              )}
              <p className="text-muted">{t('markBody2')}</p>
            </>
          )}
          {m.isError && (
            <Banner variant="danger" role="alert">
              {errText(m.error)}
            </Banner>
          )}
        </div>
      </Modal>
    </>
  );
}

/** Línea de plazo del servidor (`personaDueAt`) en la ficha de una solicitud marcada. Sin fecha ⇒ nada. */
export function InPersonDue({ req }: { req: Pick<AdminBuylistDTO, 'deliveryMode' | 'personaDueAt'> }) {
  const t = useTranslations('admin.m5.persona');
  const locale = useLocale() as AppLocale;
  if (req.deliveryMode !== 'in_person' || !req.personaDueAt) return null;
  return (
    <p className="text-sm text-muted" data-testid="in-person-due">
      {t('due', { datetime: formatDateTimeMx(req.personaDueAt, locale) })}
    </p>
  );
}

/** «INE cotejada» + «Marcar recibida» para una solicitud en persona (el paso de recepción exige la casilla; el servidor responde 422 si falta). */
export function InPersonReceive({
  req,
  checked,
  onChecked,
  loading,
  onReceive,
}: {
  req: Pick<AdminBuylistDTO, 'id'>;
  checked: boolean;
  onChecked: (v: boolean) => void;
  loading: boolean;
  onReceive: () => void;
}) {
  const t = useTranslations('admin.m5.persona');
  const tm = useTranslations('admin.m5');
  return (
    <span className="flex flex-wrap items-center gap-3" data-testid={`in-person-receive-${req.id}`}>
      <label className="flex min-h-[44px] items-center gap-2 text-sm focus-within:shadow-focus">
        <input type="checkbox" checked={checked} onChange={(e) => onChecked(e.target.checked)} data-testid={`in-person-id-checked-${req.id}`} />
        {t('idChecked')}
      </label>
      <Button size="sm" variant="primary" loading={loading} disabled={!checked} onClick={onReceive}>
        {tm('receive')}
      </Button>
    </span>
  );
}
