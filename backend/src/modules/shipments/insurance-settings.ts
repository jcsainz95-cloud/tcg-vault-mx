/**
 * insurance-settings.ts — §SEGURO-DIN §3: lee los ajustes del seguro (una sola puerta para la guía y la cotización del cliente).
 * Sin fila ⇒ el defecto (`dynamic`, paso/mínimo/tope, curva semilla), vía `SettingsService.get`.
 */
import { SettingKey } from '../settings/settings.constants';
import { InsuranceCurvePoint, InsuranceTier, ShippingInsuranceMode } from '../settings/shipping-dials';
import { InsuranceSettings } from './insurance';

export interface InsuranceSettingsReader {
  get<T = unknown>(key: (typeof SettingKey)[keyof typeof SettingKey]): Promise<T>;
}

export async function loadInsuranceSettings(settings: InsuranceSettingsReader): Promise<InsuranceSettings> {
  const [mode, stepCents, floorCents, capCents, tiers, curve] = await Promise.all([
    settings.get<ShippingInsuranceMode>(SettingKey.SHIPPING_INSURANCE_MODE),
    settings.get<number>(SettingKey.SHIPPING_INSURANCE_STEP_CENTS),
    settings.get<number>(SettingKey.SHIPPING_INSURANCE_FLOOR_CENTS),
    settings.get<number>(SettingKey.SHIPPING_INSURANCE_CAP_CENTS),
    settings.get<InsuranceTier[]>(SettingKey.SHIPPING_INSURANCE_TIERS),
    settings.get<InsuranceCurvePoint[]>(SettingKey.SHIPPING_INSURANCE_CURVE_AUTO),
  ]);
  return { mode: mode === 'tiers' ? 'tiers' : 'dynamic', stepCents: Number(stepCents), floorCents: Number(floorCents), capCents: Number(capCents), tiers, curve: Array.isArray(curve) ? curve : [] };
}
