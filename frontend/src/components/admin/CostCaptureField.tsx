'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/Input';
import { acquisitionCostFor } from '@/lib/api/inventory-cost';

/**
 * §PISO-COSTO F0b — costo obligatorio en toda alta «compra». Un solo patrón para las 4 entradas (alta rápida,
 * cajón del master set, gradeada y modal de alta): importe por pieza en MXN + casilla explícita «Fue un regalo o
 * promo (costo $0)». Sin importe y sin la casilla, el alta no se envía; el 0 solo existe marcando la casilla.
 * ⛔ No calcula dinero: convierte pesos tecleados a centavos enteros (`acquisitionCostFor`).
 */
export interface CostCaptureFieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  gift: boolean;
  onGiftChange: (v: boolean) => void;
  hint?: string;
  /** Se pinta el error de «falta el costo» solo cuando el operador ya lo intentó o tecleó algo. */
  showError?: boolean;
  onFocus?: () => void;
}

export function CostCaptureField({ label, value, onChange, gift, onGiftChange, hint, showError, onFocus }: CostCaptureFieldProps) {
  const t = useTranslations('admin.costCapture');
  const giftId = useId();
  const missing = !gift && acquisitionCostFor(value, false) == null;
  const error = showError && missing ? (value.trim() === '' ? t('required') : t('zeroNeedsGift')) : undefined;
  return (
    <div className="flex flex-col gap-2">
      <Input
        label={label}
        prefix="MX$"
        inputMode="decimal"
        value={gift ? '0' : value}
        disabled={gift}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        error={error}
        hint={gift ? t('giftHint') : hint}
      />
      <label htmlFor={giftId} className="flex cursor-pointer items-center gap-3 text-sm text-text">
        <input
          id={giftId}
          type="checkbox"
          checked={gift}
          onChange={(e) => onGiftChange(e.target.checked)}
          className="h-4 w-4 shrink-0 cursor-pointer appearance-none border border-border-strong checked:border-text checked:bg-text focus-visible:shadow-focus"
        />
        {t('giftLabel')}
      </label>
    </div>
  );
}

/** ¿El alta «compra» ya tiene costo válido (importe > 0 o regalo)? Para deshabilitar el CTA. */
export function hasAcquisitionCost(value: string, gift: boolean): boolean {
  return acquisitionCostFor(value, gift) != null;
}
