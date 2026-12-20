/**
 * insurance.ts — 💰 el seguro por escalones (API_CONTRACT §M4-SHIP.19.19.5; `HECHOS.md:48`, 2026-10-04: «para el seguro
 * haz una regla de pagar el que aplique… si es un pedido de menos de 2500 el 25 y así»). UN cuerpo, puro.
 *
 * `coverageCents = min{ t.coverageCents : t.coverageCents ≥ insuredValueCents }` — con `≥`: un pedido de exactamente
 * $2,500 va en el escalón de $2,500. Sin escalón que cubra ⇒ `null` (el llamador responde `409 …NOT_CONFIGURED
 * {missing:['insurance_tier'], insuredValueCents, maxCoverageCents}` con CERO llamadas al proveedor). ⛔ Nunca se recorta a
 * un escalón menor: «siempre asegurado» con el escalón que CUBRA.
 */
import { InsuranceCurvePoint, InsuranceTier, ShippingInsuranceMode } from '../settings/shipping-dials';

export interface InsuranceCoverage {
  coverageCents: number;
  /** El costo del escalón (la tabla). La cotización manda si su eco coincide (§19.19.4). */
  costCents: number;
}

export function insuranceCoverageFor(insuredValueCents: number, tiers: readonly InsuranceTier[]): InsuranceCoverage | null {
  let best: InsuranceTier | null = null;
  for (const t of tiers) {
    if (t.coverageCents >= insuredValueCents && (best === null || t.coverageCents < best.coverageCents)) best = t;
  }
  return best ? { coverageCents: best.coverageCents, costCents: best.costCents } : null;
}

/** El mayor escalón configurado (para `maxCoverageCents` del `409`); `0` con la tabla vacía. */
export function maxCoverageCentsOf(tiers: readonly InsuranceTier[]): number {
  return tiers.reduce((m, t) => Math.max(m, t.coverageCents), 0);
}

// ── §SEGURO-DIN (API_CONTRACT_SEGURO_DINAMICO.md §1–§2): el valor declarado D sigue el valor real ─────────────────────────────

export interface InsuranceRuleDials {
  stepCents: number;
  floorCents: number;
  capCents: number;
}

/** Los ajustes de seguro ya leídos (§3): lo que consumen la guía y la cotización del cliente. */
export interface InsuranceSettings extends InsuranceRuleDials {
  mode: ShippingInsuranceMode;
  tiers: readonly InsuranceTier[];
  curve: readonly InsuranceCurvePoint[];
}

/** `D = max(floor, ceil(v/step)·step)` SIN tope (el checkout estima aun sobre el tope). Siempre `D ≥ valueCents`; ⛔ nunca hacia abajo. */
export function insuranceDeclaredUncappedFor(valueCents: number, d: Pick<InsuranceRuleDials, 'stepCents' | 'floorCents'>): number {
  const v = Math.max(0, Math.trunc(valueCents));
  return Math.max(d.floorCents, Math.ceil(v / d.stepCents) * d.stepCents);
}

/** §1 — el cuerpo puro. `D`, o `null` si `D > cap` (sin cobertura: guía ⇒ 409 `insurance_tier`). */
export function insuranceDeclaredFor(valueCents: number, d: InsuranceRuleDials): number | null {
  const declared = insuranceDeclaredUncappedFor(valueCents, d);
  return declared > d.capCents ? null : declared;
}

/**
 * §2.2 — anclas del respaldo: curva automática ∪ tabla manual (la tabla gana en la misma cobertura), orden por cobertura.
 */
export function insuranceAnchorsOf(curve: readonly InsuranceCurvePoint[], tiers: readonly InsuranceTier[]): InsuranceTier[] {
  const byCoverage = new Map<number, InsuranceTier>();
  for (const p of curve) byCoverage.set(p.coverageCents, p);
  for (const t of tiers) byCoverage.set(t.coverageCents, t);
  return [...byCoverage.values()].sort((a, b) => a.coverageCents - b.coverageCents);
}

/**
 * §2.2 — costo de respaldo de `declaredCents`: el del MENOR ancla con cobertura ≥ D (por arriba, nunca por debajo); sobre la última
 * ancla, proporcional sobre ella (`ceil`, nunca 0). Sin anclas ⇒ 0.
 */
export function insuranceBackupCostFor(declaredCents: number, anchors: readonly { coverageCents: number; costCents: number }[]): number {
  let fit: { coverageCents: number; costCents: number } | null = null;
  let top: { coverageCents: number; costCents: number } | null = null;
  for (const a of anchors) {
    if (a.coverageCents >= declaredCents && (fit === null || a.coverageCents < fit.coverageCents)) fit = a;
    if (top === null || a.coverageCents > top.coverageCents) top = a;
  }
  if (fit) return fit.costCents;
  return top ? Math.ceil((declaredCents * top.costCents) / top.coverageCents) : 0;
}

/**
 * La cobertura de la GUÍA para `valueCents` (valor de la caja): modo `tiers` ⇒ la regla de hoy (`insuranceCoverageFor`, exacta);
 * `dynamic` ⇒ `D` y su costo de respaldo. `null` ⇒ sin cobertura (⇒ 409).
 */
export function insuranceCoverageForSettings(valueCents: number, s: InsuranceSettings): InsuranceCoverage | null {
  if (s.mode === 'tiers') return insuranceCoverageFor(valueCents, s.tiers);
  const declared = insuranceDeclaredFor(valueCents, s);
  if (declared === null) return null;
  return { coverageCents: declared, costCents: insuranceBackupCostFor(declared, insuranceAnchorsOf(s.curve, s.tiers)) };
}

/** `maxCoverageCents` del 409: el tope en `dynamic`; el mayor escalón en `tiers`. */
export function maxCoverageCentsOfSettings(s: InsuranceSettings): number {
  return s.mode === 'tiers' ? maxCoverageCentsOf(s.tiers) : s.capCents;
}
