import type { FixedCostConceptDTO, FixedCostsDTO } from '@/types/reports-a';

/** Estado del servidor falso de gastos fijos (demo): lista precargada SIN montos, como la migración del contrato. */
const PRESET = ['Vercel (página)', 'Railway (servidor y base de datos)', 'Cloudflare R2 (archivos y fotos)', 'Resend (correos)', 'Dominio', 'Google Workspace'];
let seq = 0;
let concepts: FixedCostConceptDTO[] | null = null;

const ymNow = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date()).slice(0, 7);

function all(): FixedCostConceptDTO[] {
  if (!concepts) concepts = PRESET.map((name) => ({ id: `fc-${++seq}`, name, currentMonthlyCents: null, history: [] }));
  return concepts;
}
export function mockFixedCostsReset(): void {
  concepts = null;
  seq = 0;
}
export function mockFixedCosts(): FixedCostsDTO {
  const act = all().filter((c) => !c.archived);
  return {
    data: act.map((c) => ({ ...c })),
    monthTotalCents: act.reduce((s, c) => s + (c.currentMonthlyCents ?? 0), 0),
    missingCount: act.filter((c) => c.currentMonthlyCents == null).length,
  };
}
/** Resumen para el P&L demo: `configured` (con monto) / `missingCount` (sin monto) / `concepts` (activos). */
export function mockFixedSummary(): { configured: number; missingCount: number; concepts: number; monthCents: number } {
  const f = mockFixedCosts();
  return { configured: f.data.length - f.missingCount, missingCount: f.missingCount, concepts: f.data.length, monthCents: f.monthTotalCents };
}
export function mockFixedCostCreate(b: { name: string; monthlyCents: number; effectiveMonth?: string }): void {
  const key = b.name.trim().toLowerCase().replace(/\s+/g, ' ');
  if (all().some((c) => c.name.toLowerCase() === key)) throw Object.assign(new Error('FIXED_COST_NAME_TAKEN'), { status: 409 });
  all().push({ id: `fc-${++seq}`, name: b.name.trim(), currentMonthlyCents: b.monthlyCents, history: [{ effectiveMonth: `${b.effectiveMonth ?? ymNow()}-01`, monthlyCents: b.monthlyCents, createdAt: new Date().toISOString(), createdById: null }] });
}
export function mockFixedCostAmount(id: string, b: { monthlyCents: number; effectiveMonth: string }): void {
  const c = all().find((x) => x.id === id);
  if (!c) return;
  if (!Number.isInteger(b.monthlyCents) || b.monthlyCents < 0) throw Object.assign(new Error('FIXED_COST_AMOUNT_INVALID'), { status: 422 });
  c.currentMonthlyCents = b.monthlyCents;
  c.history.push({ effectiveMonth: `${b.effectiveMonth}-01`, monthlyCents: b.monthlyCents, createdAt: new Date().toISOString(), createdById: null });
}
export function mockFixedCostArchive(id: string): void {
  const c = all().find((x) => x.id === id);
  if (c) c.archived = true;
}

// TL-DYN3R-2 · centinela PROPIO de este módulo: un literal, no un import. Ver sentinel.ts.
(globalThis as { __thMockBundle?: string }).__thMockBundle = 'th-mock-bundle-sentinel-5c1e';
