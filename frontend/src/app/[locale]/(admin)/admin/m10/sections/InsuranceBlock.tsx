'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { formatMoneyCents } from '@/lib/format';
import { centsToPesosInput, pesosToCentsOrNull } from '@/lib/money-input';
import type { AppLocale } from '@/i18n/routing';
import type { EditableSettingsPatch, SettingsDTO, ShippingInsuranceCurvePoint, ShippingInsuranceMode } from '@/types/contract';
import { Input } from '@/components/ui/Input';

/**
 * Bloque «Seguro de envío» de Ajustes → Envíos (`API_CONTRACT_SEGURO_DINAMICO.md` §3 y SD-21).
 * - Modo, paso, mínimo y tope: solo `super_admin` los edita; se capturan en pesos y viajan en centavos.
 * - La curva `shipping_insurance_curve_auto` es SOLO LECTURA (la escribe el job): ⛔ nunca entra al PUT.
 * - El ejemplo vivo es una ilustración con un monto de prueba; ⛔ no es un precio: el servidor decide el real.
 */

export const INSURANCE_DEFAULTS = { mode: 'dynamic' as ShippingInsuranceMode, stepCents: 50_000, floorCents: 50_000, capCents: 1_000_000 };
export const STEP_MIN_CENTS = 10_000;
export const STEP_MAX_CENTS = 100_000;
export const FLOOR_MIN_CENTS = 100;

export type InsuranceFieldError = {
  step?: 'invalid' | 'multiple' | 'range';
  floor?: 'invalid' | 'min';
  cap?: 'invalid' | 'belowFloor';
};

/** Rangos de §3 sobre lo capturado en pesos. */
export function insuranceErrors(v: { step: string; floor: string; cap: string }): InsuranceFieldError {
  const e: InsuranceFieldError = {};
  const step = pesosToCentsOrNull(v.step);
  const floor = pesosToCentsOrNull(v.floor);
  const cap = pesosToCentsOrNull(v.cap);
  if (step === null) e.step = 'invalid';
  else if (step % 100 !== 0) e.step = 'multiple';
  else if (step < STEP_MIN_CENTS || step > STEP_MAX_CENTS) e.step = 'range';
  if (floor === null) e.floor = 'invalid';
  else if (floor < FLOOR_MIN_CENTS) e.floor = 'min';
  if (cap === null) e.cap = 'invalid';
  else if (floor !== null && cap < floor) e.cap = 'belowFloor';
  return e;
}

/** Solo para el ejemplo: `D = max(floor, ceil(v/step)×step)` (§1). `null` ⇒ pasa del tope (sin cobertura). */
export function exampleInsured(valueCents: number, step: number, floor: number, cap: number): number | null {
  const d = Math.max(floor, Math.ceil(valueCents / step) * step);
  return d > cap ? null : d;
}

export function useInsuranceDraft(settings: SettingsDTO, canEdit: boolean) {
  const present = settings.shippingInsuranceMode !== undefined;
  const [mode, setMode] = useState<ShippingInsuranceMode>(settings.shippingInsuranceMode ?? INSURANCE_DEFAULTS.mode);
  const [step, setStep] = useState(centsToPesosInput(settings.shippingInsuranceStepCents ?? INSURANCE_DEFAULTS.stepCents));
  const [floor, setFloor] = useState(centsToPesosInput(settings.shippingInsuranceFloorCents ?? INSURANCE_DEFAULTS.floorCents));
  const [cap, setCap] = useState(centsToPesosInput(settings.shippingInsuranceCapCents ?? INSURANCE_DEFAULTS.capCents));
  const [sample, setSample] = useState('2600');
  const errors = insuranceErrors({ step, floor, cap });
  const editable = canEdit && present;
  const invalid = editable && Object.keys(errors).length > 0;
  /** Solo `super_admin` y con el servidor al día; la curva ⛔ nunca viaja. */
  const patch = (): EditableSettingsPatch =>
    editable
      ? {
          shippingInsuranceMode: mode,
          shippingInsuranceStepCents: pesosToCentsOrNull(step) ?? 0,
          shippingInsuranceFloorCents: pesosToCentsOrNull(floor) ?? 0,
          shippingInsuranceCapCents: pesosToCentsOrNull(cap) ?? 0,
        }
      : {};
  return {
    mode, setMode, step, setStep, floor, setFloor, cap, setCap, sample, setSample,
    errors, invalid, patch, canEdit: editable, curve: settings.shippingInsuranceCurveAuto ?? [],
  };
}
export type InsuranceDraft = ReturnType<typeof useInsuranceDraft>;

export function InsuranceBlock({ draft, tried }: { draft: InsuranceDraft; tried: boolean }) {
  const t = useTranslations('admin.m10.shipping.insurance');
  const locale = useLocale() as AppLocale;
  const money = (c: number) => formatMoneyCents(c, locale);
  const { errors, canEdit } = draft;
  const err = (k: 'step' | 'floor' | 'cap') => (tried && errors[k] ? t(`errors.${k}.${errors[k]}`) : undefined);

  const step = pesosToCentsOrNull(draft.step);
  const floor = pesosToCentsOrNull(draft.floor);
  const cap = pesosToCentsOrNull(draft.cap);
  const sampleCents = pesosToCentsOrNull(draft.sample);
  const live = !errors.step && !errors.floor && !errors.cap && sampleCents !== null && sampleCents > 0 && step !== null && floor !== null && cap !== null;
  const sampleC = sampleCents ?? 0;
  const capC = cap ?? 0;
  const insured = live ? exampleInsured(sampleC, step as number, floor as number, capC) : undefined;
  const last = draft.curve.reduce((m, p) => (p.measuredAt > m ? p.measuredAt : m), '').slice(0, 10);

  return (
    <fieldset className="flex flex-col gap-4 border border-border-strong p-4" data-testid="shipping-insurance">
      <legend className="px-1 text-lg font-semibold text-text">{t('title')}</legend>
      <p className="text-sm text-text">{t('intro')}</p>
      {!canEdit && (
        <p className="text-sm text-muted" data-testid="shipping-insurance-readonly">
          {t('readOnly')}
        </p>
      )}

      <div role="radiogroup" aria-label={t('modeLegend')} className="flex flex-col gap-1" data-testid="shipping-insurance-mode">
        <p className="text-base font-medium text-text">{t('modeLegend')}</p>
        {(['dynamic', 'tiers'] as const).map((m) => (
          <label key={m} className="flex min-h-[44px] items-start gap-3 py-2">
            <input type="radio" name="shipping-insurance-mode" className="mt-1" checked={draft.mode === m} disabled={!canEdit} onChange={() => draft.setMode(m)} />
            <span className="flex min-w-0 flex-col">
              <span className="text-sm text-text">{t(`mode.${m}`)}</span>
              <span className="text-sm text-muted">{t(`mode.${m}Note`)}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Input label={t('step.label')} prefix="MX$" inputMode="decimal" value={draft.step} disabled={!canEdit} hint={t('step.hint')} error={err('step')} onChange={(e) => draft.setStep(e.target.value)} />
        <Input label={t('floor.label')} prefix="MX$" inputMode="decimal" value={draft.floor} disabled={!canEdit} hint={t('floor.hint')} error={err('floor')} onChange={(e) => draft.setFloor(e.target.value)} />
        <Input label={t('cap.label')} prefix="MX$" inputMode="decimal" value={draft.cap} disabled={!canEdit} hint={t('cap.hint')} error={err('cap')} onChange={(e) => draft.setCap(e.target.value)} />
      </div>

      {/* Ejemplo vivo: se recalcula con lo capturado. Solo ilustra (el servidor decide el valor de cada pedido). */}
      <div className="flex flex-col gap-2" data-testid="shipping-insurance-example">
        <Input label={t('example.label')} prefix="MX$" inputMode="decimal" value={draft.sample} onChange={(e) => draft.setSample(e.target.value)} />
        <p className="text-sm text-text" role="status" data-testid="shipping-insurance-example-result">
          {draft.mode === 'tiers'
            ? t('example.tiers')
            : !live
              ? t('example.incomplete')
              : insured === null
                ? t('example.overCap', { value: money(sampleC), cap: money(capC) })
                : t('example.result', { value: money(sampleC), insured: money(insured as number) })}
        </p>
      </div>

      {/* Curva medida: SOLO LECTURA (nadie la captura a mano). */}
      <div className="flex flex-col gap-2" data-testid="shipping-insurance-curve">
        <p className="text-base font-medium text-text">{t('curve.title')}</p>
        <p className="text-sm text-muted">{t('curve.help')}</p>
        {draft.curve.length === 0 ? (
          <p className="text-sm text-text">{t('curve.empty')}</p>
        ) : (
          <details>
            <summary className="flex min-h-[44px] cursor-pointer items-center text-sm text-text underline underline-offset-4">
              {t('curve.summary', { count: draft.curve.length, date: last })}
            </summary>
            <ul className="flex flex-col gap-1 py-2 text-sm text-text" data-testid="shipping-insurance-curve-list">
              {draft.curve.map((p: ShippingInsuranceCurvePoint) => (
                <li key={p.coverageCents} className="break-words">
                  {t('curve.row', { coverage: money(p.coverageCents), cost: money(p.costCents), date: p.measuredAt.slice(0, 10) })}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </fieldset>
  );
}
