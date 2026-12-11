/**
 * fixed-costs.service.ts — 💰 §REPORTES-A (API_CONTRACT_REPORTES_A §6.4 + API_CONTRACT_REPORTES §4): gastos fijos que captura el dueño.
 * Solo se INSERTAN filas (historia inmutable). Escrituras en transacción `Serializable` con reintento, auditadas (`fixed_cost.*`).
 * El cálculo del periodo vive en `fixed-costs-model.ts` (puro) y lo usa el P&L (`resultCents`).
 */
import { Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { BusinessException } from '../../../common/business.exception';
import { toMexicoCityDateKey } from '../../../common/business-days';
import { runSerializable } from '../../../common/serializable-retry';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { todayMx, type Ymd } from '../../sales-analytics/sales-period';
import { FixedCostModel, type FixedCostConceptRow } from './fixed-costs-model';

const NAME_MAX = 80;
const AMOUNT_MAX = 2_000_000_000; // cabe en `Int` de Postgres con holgura
export const nameKeyOf = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();
const monthDate = (ym: string): Date => new Date(`${ym}-01T00:00:00.000Z`);
const ymOfDate = (d: Date): string => d.toISOString().slice(0, 7);

export function readMonth(raw: unknown, field: string): string {
  if (typeof raw !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) {
    throw BusinessException.validation('VALIDATION_ERROR', `${field} must be YYYY-MM`, { field });
  }
  const y = Number(raw.slice(0, 4));
  if (y < 2020 || y > 2100) throw BusinessException.validation('VALIDATION_ERROR', `${field} year out of range`, { field });
  return raw;
}

function readAmount(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > AMOUNT_MAX) {
    throw BusinessException.validation('FIXED_COST_AMOUNT_INVALID', 'monthlyCents must be an integer >= 0', { field: 'monthlyCents' });
  }
  return raw;
}

type Actor = { id: string; role: Role };

@Injectable()
export class FixedCostsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** El modelo puro con TODOS los conceptos (archivados incluidos: su historia cuenta en periodos pasados). */
  async loadModel(): Promise<FixedCostModel> {
    const rows = await this.prisma.fixedCostConcept.findMany({ include: { amounts: { orderBy: { effectiveMonth: 'asc' } } }, orderBy: { createdAt: 'asc' } });
    return new FixedCostModel(rows.map((c) => this.rowOf(c)));
  }

  private rowOf(c: { id: string; name: string; presetKey: string | null; archivedAt: Date | null; amounts: { effectiveMonth: Date; monthlyCents: number }[] }): FixedCostConceptRow {
    return {
      id: c.id,
      name: c.name,
      presetKey: c.presetKey,
      archivedMonth: c.archivedAt ? toMexicoCityDateKey(c.archivedAt).slice(0, 7) : null,
      amounts: c.amounts.map((a) => ({ month: ymOfDate(a.effectiveMonth), monthlyCents: a.monthlyCents })),
    };
  }

  private view(c: Parameters<FixedCostsService['rowOf']>[0] & { createdAt?: Date }, curMonth: string) {
    const row = this.rowOf(c);
    return {
      id: c.id,
      name: c.name,
      presetKey: c.presetKey,
      archived: c.archivedAt !== null,
      archivedAt: c.archivedAt,
      // Sin ningún monto vigente (ni anterior) = «por capturar» ⇒ null (no 0).
      currentMonthlyCents: row.amounts.some((a) => a.month <= curMonth) ? FixedCostModel.monthlyOf(row, curMonth) : null,
      history: (c.amounts as { effectiveMonth: Date; monthlyCents: number; createdAt?: Date; createdById?: string | null }[]).map((a) => ({
        effectiveMonth: ymOfDate(a.effectiveMonth),
        monthlyCents: a.monthlyCents,
        createdAt: a.createdAt ?? null,
        createdById: a.createdById ?? null,
      })),
    };
  }

  /** `GET /admin/fixed-costs`. */
  async list(opts: { includeArchived: boolean }, now: Date = new Date()) {
    const cur = todayMx(now).slice(0, 7);
    const rows = await this.prisma.fixedCostConcept.findMany({
      where: opts.includeArchived ? {} : { archivedAt: null },
      include: { amounts: { orderBy: { effectiveMonth: 'asc' } } },
      orderBy: [{ createdAt: 'asc' }, { name: 'asc' }],
    });
    const data = rows.map((c) => this.view(c, cur));
    const active = data.filter((d) => !d.archived);
    return {
      data,
      monthTotalCents: active.reduce((s, d) => s + (d.currentMonthlyCents ?? 0), 0),
      missingCount: active.filter((d) => d.history.length === 0 || !d.history.some((h) => h.effectiveMonth <= cur)).length,
      configured: active.filter((d) => d.history.some((h) => h.effectiveMonth <= cur)).length,
    };
  }

  /** `POST /admin/fixed-costs`. */
  async create(actor: Actor, body: { name?: unknown; monthlyCents?: unknown; effectiveMonth?: unknown }, now: Date = new Date()) {
    if (typeof body.name !== 'string' || body.name.trim().length === 0 || body.name.trim().length > NAME_MAX) {
      throw BusinessException.validation('VALIDATION_ERROR', `name must be 1..${NAME_MAX} characters`, { field: 'name' });
    }
    const name = body.name.trim().replace(/\s+/g, ' ');
    const cents = readAmount(body.monthlyCents);
    const cur = todayMx(now).slice(0, 7);
    const month = body.effectiveMonth === undefined || body.effectiveMonth === null ? cur : readMonth(body.effectiveMonth, 'effectiveMonth');
    const key = nameKeyOf(name);
    const created = await runSerializable(
      this.prisma,
      async (tx) => {
        if (await tx.fixedCostConcept.findUnique({ where: { nameKey: key }, select: { id: true } })) {
          throw BusinessException.conflict('FIXED_COST_NAME_TAKEN', 'A fixed cost with that name already exists', { field: 'name' });
        }
        const c = await tx.fixedCostConcept.create({
          data: { name, nameKey: key, createdById: actor.id, amounts: { create: { effectiveMonth: monthDate(month), monthlyCents: cents, createdById: actor.id } } },
          include: { amounts: { orderBy: { effectiveMonth: 'asc' } } },
        });
        await this.audit.log({ actorUserId: actor.id, actorRole: actor.role, action: 'fixed_cost.created', entityType: 'FixedCost', entityId: c.id, after: { name, monthlyCents: cents, effectiveMonth: month } }, tx);
        return c;
      },
      { label: 'fixed-cost.create' },
    ).catch((e: unknown) => {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw BusinessException.conflict('FIXED_COST_NAME_TAKEN', 'A fixed cost with that name already exists', { field: 'name' });
      }
      throw e;
    });
    return this.view(created, cur);
  }

  /** `POST /admin/fixed-costs/:id/amounts` → `{ created:boolean, concept }` (201 si creó, 200 si ya estaba igual). */
  async setAmount(actor: Actor, id: string, body: { monthlyCents?: unknown; effectiveMonth?: unknown }, now: Date = new Date()) {
    const cents = readAmount(body.monthlyCents);
    const month = readMonth(body.effectiveMonth, 'effectiveMonth');
    const cur = todayMx(now).slice(0, 7);
    const out = await runSerializable(
      this.prisma,
      async (tx) => {
        const c = await tx.fixedCostConcept.findUnique({ where: { id }, include: { amounts: { orderBy: { effectiveMonth: 'asc' } } } });
        if (!c) throw BusinessException.notFound('NOT_FOUND', 'Fixed cost not found');
        const same = c.amounts.find((a) => ymOfDate(a.effectiveMonth) === month);
        if (same) {
          if (same.monthlyCents === cents) return { created: false, concept: c };
          throw BusinessException.conflict('FIXED_COST_MONTH_TAKEN', 'That month already has a different amount', { effectiveMonth: month });
        }
        if (c.archivedAt) throw BusinessException.conflict('FIXED_COST_ARCHIVED', 'The fixed cost is archived');
        const last = c.amounts.length ? ymOfDate(c.amounts[c.amounts.length - 1].effectiveMonth) : null;
        if (last !== null && (month < last || month < cur)) {
          throw BusinessException.validation('FIXED_COST_MONTH_LOCKED', 'The month is before the last amount or the current month', { effectiveMonth: month, lastEffectiveMonth: last, currentMonth: cur });
        }
        const before = FixedCostModel.monthlyOf(this.rowOf(c), month);
        await tx.fixedCostAmount.create({ data: { conceptId: id, effectiveMonth: monthDate(month), monthlyCents: cents, createdById: actor.id } });
        await this.audit.log(
          { actorUserId: actor.id, actorRole: actor.role, action: 'fixed_cost.amount_set', entityType: 'FixedCost', entityId: id, before: { monthlyCents: before }, after: { monthlyCents: cents, effectiveMonth: month } },
          tx,
        );
        const fresh = await tx.fixedCostConcept.findUniqueOrThrow({ where: { id }, include: { amounts: { orderBy: { effectiveMonth: 'asc' } } } });
        return { created: true, concept: fresh };
      },
      { label: 'fixed-cost.amount' },
    );
    return { created: out.created, concept: this.view(out.concept, cur) };
  }

  /** `DELETE /admin/fixed-costs/:id` — archiva (idempotente). */
  async archive(actor: Actor, id: string, now: Date = new Date()) {
    const cur = todayMx(now).slice(0, 7);
    const c = await runSerializable(
      this.prisma,
      async (tx) => {
        const row = await tx.fixedCostConcept.findUnique({ where: { id }, include: { amounts: { orderBy: { effectiveMonth: 'asc' } } } });
        if (!row) throw BusinessException.notFound('NOT_FOUND', 'Fixed cost not found');
        if (row.archivedAt) return row;
        const upd = await tx.fixedCostConcept.update({ where: { id }, data: { archivedAt: now }, include: { amounts: { orderBy: { effectiveMonth: 'asc' } } } });
        await this.audit.log({ actorUserId: actor.id, actorRole: actor.role, action: 'fixed_cost.archived', entityType: 'FixedCost', entityId: id, before: { archived: false, name: row.name }, after: { archived: true } }, tx);
        return upd;
      },
      { label: 'fixed-cost.archive' },
    );
    return this.view(c, cur);
  }

  /** `GET /admin/reports/finance/fixed-costs?from&to` — desglose por concepto del periodo. */
  async breakdown(from: Ymd, to: Ymd) {
    const model = await this.loadModel();
    const concepts = model.byConcept(from, to).filter((c) => c.cents !== 0);
    const s = model.summary(to);
    return { period: { from, to }, concepts, totalCents: concepts.reduce((t, c) => t + c.cents, 0), configured: s.configured, missingCount: s.missingCount, conceptsCount: s.concepts };
  }
}
