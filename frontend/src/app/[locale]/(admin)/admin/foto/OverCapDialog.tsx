'use client';

import { useTranslations } from 'next-intl';
import { Modal } from '@/components/ui/Modal';
import { useOverCapText } from './StockLine';

export interface OverCapAsk {
  /** `null` = el conteo falló: no se asume cero y se pide la misma confirmación (FS-10). */
  total: number | null;
  requested: number;
  cap: number | null;
  /** 409 con varias cartas: una línea por carta (`label` = nombre). */
  lines?: Array<{ label: string; total: number | null; requested: number; cap: number }>;
}

/** §FOTO-STOCK (FS-7): el alta no se bloquea (la pieza ya se compró) pero exige confirmación explícita por carta. */
export function OverCapDialog({ ask, name, onAnswer }: { ask: OverCapAsk | null; name: string; onAnswer: (ok: boolean) => void }) {
  const t = useTranslations('admin.photo.stock');
  const overText = useOverCapText();
  return (
    <Modal open={ask !== null} onClose={() => onAnswer(false)} title={t('dialogTitle')}>
      {ask && (
        <div className="flex flex-col gap-4" data-testid="over-cap-dialog">
          <p className="break-words text-sm font-semibold">{name}</p>
          {ask.lines && ask.lines.length > 1 ? (
            <ul className="flex flex-col gap-2 text-sm" data-testid="over-cap-list">
              {ask.lines.map((l, i) => (
                <li key={i} className="break-words border-l-4 border-accent pl-3">
                  <span className="block font-semibold">{l.label}</span>
                  {l.total === null ? t('dialogUnknown', { count: l.requested }) : overText(l.total, l.requested, l.cap)}
                </li>
              ))}
            </ul>
          ) : (
          <p className="text-sm" data-testid="over-cap-text">
            {ask.total === null || ask.cap === null ? t('dialogUnknown', { count: ask.requested }) : overText(ask.total, ask.requested, ask.cap)}
          </p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <button type="button" data-testid="over-cap-yes" onClick={() => onAnswer(true)} className="min-h-[48px] flex-1 bg-accent px-4 text-xs uppercase tracking-[0.16em] text-accent-fg">
              {t('dialogYes')}
            </button>
            <button type="button" data-testid="over-cap-no" onClick={() => onAnswer(false)} className="min-h-[48px] flex-1 border border-text px-4 text-xs uppercase tracking-wide">
              {t('dialogNo')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
