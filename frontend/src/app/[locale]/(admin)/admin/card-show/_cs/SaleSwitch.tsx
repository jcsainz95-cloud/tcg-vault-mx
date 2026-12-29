'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { cn } from '@/lib/cn';

/**
 * Interruptor de venta (§CARDSHOW-BOLETOS §11). Prender es decisión de dinero del dueño: siempre pide confirmación. `on` es
 * lo que dice el SERVIDOR; aquí no se supone nada mientras no responda.
 */
export function SaleSwitch({ label, on, openDate, onChange, busy, disabled }: {
  label: string;
  on: boolean;
  /** Fecha de apertura ya en texto; `null` = no hay. */
  openDate: string | null;
  onChange: (next: boolean) => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  const t = useTranslations('admin.csx.sale.switch');
  const [asking, setAsking] = useState<boolean | null>(null);
  const confirm = () => {
    const next = asking as boolean;
    setAsking(null);
    onChange(next);
  };
  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled || busy}
        onClick={() => setAsking(!on)}
        className="inline-flex min-h-[44px] items-center gap-3 text-sm text-text disabled:opacity-60"
      >
        <span aria-hidden className={cn('flex h-6 w-11 shrink-0 items-center border border-border-strong p-0.5', on ? 'justify-end bg-text' : 'justify-start bg-bg')}>
          <span className={cn('h-4 w-4', on ? 'bg-bg' : 'bg-text')} />
        </span>
        <span className="font-medium">{label}</span>
        <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">{on ? t('on') : t('off')}</span>
      </button>
      <Modal
        open={asking !== null}
        onClose={() => setAsking(null)}
        title={t(asking === false ? 'turnOffTitle' : 'turnOnTitle', { name: label })}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setAsking(null)}>{t('cancel')}</Button>
            <Button size="sm" onClick={confirm}>{t(asking === false ? 'turnOff' : 'turnOn')}</Button>
          </>
        }
      >
        <p className="text-sm text-text">
          {asking === false ? t('turnOffBody') : openDate ? t('turnOnBody', { date: openDate }) : t('turnOnBodyNoDate')}
        </p>
      </Modal>
    </div>
  );
}
