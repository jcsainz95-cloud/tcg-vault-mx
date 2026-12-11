/**
 * report-settings.service.ts — §REPORTES-A (API_CONTRACT_REPORTES_A §3): `GET/PUT /admin/reports/settings`.
 * Filas de `ConfigSetting` con defecto y validador por campo. PUT: cuerpo parcial (ausente = no cambia; `null` = defecto = borra la
 * fila), una transacción, mismos valores ⇒ 200 sin auditoría; cambio ⇒ UNA fila `report_settings.updated` con `before/after` de lo
 * cambiado. Un valor guardado inválido (fila corrupta) se lee como el defecto: un titular nunca se rompe por un ajuste.
 */
import { Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { BusinessException } from '../../../common/business.exception';
import { runSerializable } from '../../../common/serializable-retry';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import {
  REPORT_SETTING_DEFAULTS,
  REPORT_SETTING_FIELDS,
  REPORT_SETTING_KEYS,
  REPORT_SETTING_VALIDATORS,
  type ReportSettingField,
  type ReportSettings,
} from './report-settings';

const OPERATOR_FIELDS: readonly ReportSettingField[] = ['juntaSections', 'rankingSize'];
const OPERATOR_SECTIONS = ['goals', 'queues'];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

@Injectable()
export class ReportSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Los ajustes efectivos (los usa el titular) y cuándo se tocó cada uno. */
  async effective(db: Pick<PrismaService, 'configSetting'> = this.prisma): Promise<{ settings: ReportSettings; updatedAt: Record<ReportSettingField, string | null> }> {
    const rows = await db.configSetting.findMany({ where: { key: { in: Object.values(REPORT_SETTING_KEYS) } } });
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const settings = { ...REPORT_SETTING_DEFAULTS, juntaSections: [...REPORT_SETTING_DEFAULTS.juntaSections] } as Record<string, unknown>;
    const updatedAt = {} as Record<ReportSettingField, string | null>;
    for (const f of REPORT_SETTING_FIELDS) {
      const row = byKey.get(REPORT_SETTING_KEYS[f]);
      updatedAt[f] = null;
      if (row && REPORT_SETTING_VALIDATORS[f](row.valueJson) === null) {
        settings[f] = row.valueJson;
        updatedAt[f] = row.updatedAt.toISOString();
      }
    }
    return { settings: settings as unknown as ReportSettings, updatedAt };
  }

  async get(role: Role) {
    const { settings, updatedAt } = await this.effective();
    if (role === Role.super_admin) return { settings, defaults: REPORT_SETTING_DEFAULTS, updatedAt };
    const cut = (s: ReportSettings) => ({ juntaSections: s.juntaSections.filter((x) => OPERATOR_SECTIONS.includes(x)), rankingSize: s.rankingSize });
    return {
      settings: cut(settings),
      defaults: cut(REPORT_SETTING_DEFAULTS),
      updatedAt: Object.fromEntries(OPERATOR_FIELDS.map((f) => [f, updatedAt[f]])),
    };
  }

  async put(actor: { id: string; role: Role }, body: unknown) {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'body must be an object', { field: 'body' });
    }
    const b = body as Record<string, unknown>;
    for (const k of Object.keys(b)) {
      if (!Object.prototype.hasOwnProperty.call(REPORT_SETTING_KEYS, k)) {
        throw BusinessException.badRequest('VALIDATION_ERROR', `unknown setting: ${k.slice(0, 40)}`, { field: k.slice(0, 40) });
      }
    }
    // Validación completa ANTES de escribir (un 422 no deja el PUT a medias).
    const wanted: { f: ReportSettingField; value: unknown | null }[] = [];
    for (const f of REPORT_SETTING_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(b, f)) continue;
      const v = b[f];
      if (v === null) {
        wanted.push({ f, value: null });
        continue;
      }
      const err = REPORT_SETTING_VALIDATORS[f](v);
      if (err) throw BusinessException.validation('VALIDATION_ERROR', `${f} ${err}`, { field: f });
      wanted.push({ f, value: v });
    }
    await runSerializable(
      this.prisma,
      async (tx) => {
        const before: Record<string, unknown> = {};
        const after: Record<string, unknown> = {};
        const { settings: cur } = await this.effective(tx as unknown as Pick<PrismaService, 'configSetting'>);
        for (const { f, value } of wanted) {
          const key = REPORT_SETTING_KEYS[f];
          const next = value === null ? REPORT_SETTING_DEFAULTS[f] : value;
          if (same(cur[f], next)) {
            // Mismo valor efectivo: la fila no se toca (ni la auditoría). `null` sobre una fila que ya valía el defecto sí la borra,
            // sin rastro: el efecto visible es el mismo.
            if (value === null) await tx.configSetting.deleteMany({ where: { key } });
            continue;
          }
          before[f] = cur[f];
          after[f] = next;
          if (value === null) await tx.configSetting.deleteMany({ where: { key } });
          else await tx.configSetting.upsert({ where: { key }, create: { key, valueJson: value as Prisma.InputJsonValue, updatedBy: actor.id }, update: { valueJson: value as Prisma.InputJsonValue, updatedBy: actor.id } });
        }
        if (Object.keys(after).length > 0) {
          await this.audit.log({ actorUserId: actor.id, actorRole: actor.role, action: 'report_settings.updated', entityType: 'report_settings', before, after }, tx);
        }
      },
      { label: 'report-settings.put' },
    );
    return this.get(actor.role);
  }
}
