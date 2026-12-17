import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { MAIL_PORT, MailPort } from '../mail/mail.port';
import { ctaRows, eyebrowRow, headingRow, mailShell, proseRow, spacerRow, appUrl } from '../buylist/mail-shell';
import { OWNER_SELECT, isOwnerAccount } from '../spend-alerts/owner';

/**
 * §PPT-25 (apagón visible) — estado PERSISTIDO de la fuente PokemonPriceTracker (no en memoria: sobrevive al reinicio y
 * no lo tapa el `hasRecentIngest` global de tcgcsv). Vive en `ConfigSetting` (clave/valor ya existente) ⇒ SIN migración.
 * Los contadores del día se reinician al cambiar el día UTC; `lastCaptureAt` se conserva.
 */
export const PPT_SYNC_STATE_KEY = 'ppt_sync_state';
/** Candado asesor (transacción) que serializa el leer-sumar-escribir del estado entre jobs de sets en paralelo. */
export const PPT_SYNC_LOCK_KEY = 72_450_911;

export interface PptSyncState {
  day: string;
  entries: number;
  unlinked: number;
  nonNm: number;
  badId: number;
  badPrice: number;
  condMissing: number;
  noFinish: number;
  noMarket: number;
  ambiguousFinish: number;
  persistFailed: number;
  captured: number;
  setsFallidos: number;
  pendingByPpt22: number;
  publishedSeen: number;
  lastCaptureAt: string | null;
  /** Primer día UTC en que el barrido vio a PPT como fuente activa (base de «nunca capturó»). */
  since: string | null;
}

export type PptSyncDelta = Partial<Omit<PptSyncState, 'day' | 'lastCaptureAt' | 'since'>>;

export const PPT_ALARM_MIN_ENTRIES = 100;
export const PPT_ALARM_UNLINKED_RATIO = 0.2;
export const PPT_ALARM_NO_CAPTURE_DAYS = 2;
export const PPT_ALARM_PENDING_PIECES = 50;
export const PPT_ALARM_PENDING_RATIO = 0.01;

const NUM_KEYS = ['entries', 'unlinked', 'nonNm', 'badId', 'badPrice', 'condMissing', 'noFinish', 'noMarket', 'ambiguousFinish', 'persistFailed', 'captured', 'setsFallidos', 'pendingByPpt22', 'publishedSeen'] as const;

const utcDay = (d: Date): string => d.toISOString().slice(0, 10);
const dayDiff = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

function emptyState(day: string, lastCaptureAt: string | null = null, since: string | null = null): PptSyncState {
  return { day, entries: 0, unlinked: 0, nonNm: 0, badId: 0, badPrice: 0, condMissing: 0, noFinish: 0, noMarket: 0, ambiguousFinish: 0, persistFailed: 0, captured: 0, setsFallidos: 0, pendingByPpt22: 0, publishedSeen: 0, lastCaptureAt, since };
}

@Injectable()
export class PptSyncStateService {
  private readonly logger = new Logger(PptSyncStateService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(MAIL_PORT) private readonly mail?: MailPort,
  ) {}

  async get(now: Date = new Date()): Promise<PptSyncState | null> {
    const row = await this.prisma.configSetting.findUnique({ where: { key: PPT_SYNC_STATE_KEY } });
    return row ? this.normalize(row.valueJson, now, false) : null;
  }

  private normalize(raw: unknown, now: Date, rollDay: boolean): PptSyncState {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const day = typeof o.day === 'string' ? o.day : utcDay(now);
    const last = typeof o.lastCaptureAt === 'string' ? o.lastCaptureAt : null;
    const since = typeof o.since === 'string' ? o.since : null;
    const st = emptyState(day, last, since);
    for (const k of NUM_KEYS) st[k] = Number.isFinite(o[k]) ? (o[k] as number) : 0;
    if (rollDay && day !== utcDay(now)) return emptyState(utcDay(now), last, since);
    return st;
  }

  /** Suma `delta` a los contadores del día (lectura-modificación-escritura bajo candado asesor: jobs de sets en paralelo). Nunca lanza. */
  async record(delta: PptSyncDelta, opts: { captured?: boolean; now?: Date } = {}): Promise<void> {
    const now = opts.now ?? new Date();
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PPT_SYNC_LOCK_KEY})`;
        const row = await tx.configSetting.findUnique({ where: { key: PPT_SYNC_STATE_KEY } });
        const st = this.normalize(row?.valueJson, now, true);
        for (const k of NUM_KEYS) st[k] += Math.max(0, Math.trunc(delta[k] ?? 0));
        if (opts.captured) st.lastCaptureAt = now.toISOString();
        st.since ??= utcDay(now);
        await tx.configSetting.upsert({
          where: { key: PPT_SYNC_STATE_KEY },
          create: { key: PPT_SYNC_STATE_KEY, valueJson: st as never },
          update: { valueJson: st as never },
        });
      });
    } catch (e) {
      this.logger.warn(`ppt-sync-state: no se pudo persistir (${(e as Error).message})`);
    }
  }

  /** Tipos de alarma vigentes para un estado (puro, testeable). */
  static alarmsFor(st: PptSyncState | null, now: Date): { type: string; text: string }[] {
    if (!st) return [];
    const out: { type: string; text: string }[] = [];
    if (st.day === utcDay(now) && st.entries >= PPT_ALARM_MIN_ENTRIES && st.unlinked / st.entries > PPT_ALARM_UNLINKED_RATIO) {
      out.push({ type: 'sin-enlace', text: `Hoy ${st.unlinked} de ${st.entries} entradas de PokemonPriceTracker llegaron sin enlace a tu catálogo; esas cartas no se precian con esa fuente.` });
    }
    // «Sin captura»: medida por la propia fuente. Si NUNCA capturó, cuenta desde el primer día que se la vio activa (`since`).
    const lastDay = st.lastCaptureAt ? utcDay(new Date(st.lastCaptureAt)) : st.since;
    if (lastDay && dayDiff(lastDay, utcDay(now)) > PPT_ALARM_NO_CAPTURE_DAYS) {
      out.push({ type: 'sin-captura', text: st.lastCaptureAt ? `PokemonPriceTracker no ha capturado precios desde el ${lastDay}.` : `PokemonPriceTracker no ha capturado ningún precio desde que se activó (${lastDay}).` });
    }
    if (st.day === utcDay(now) && st.pendingByPpt22 > 0 && (st.pendingByPpt22 >= PPT_ALARM_PENDING_PIECES || (st.publishedSeen > 0 && st.pendingByPpt22 / st.publishedSeen >= PPT_ALARM_PENDING_RATIO))) {
      out.push({ type: 'pendientes', text: `Hoy ${st.pendingByPpt22} piezas publicadas pasaron a «precio pendiente» porque su precio de PokemonPriceTracker no tiene enlace o está vencido.` });
    }
    return out;
  }

  /** Si PPT está activa pero aún no hay estado, lo crea con `since` = hoy (para detectar «nunca capturó»). Nunca lanza. */
  private async ensureSince(now: Date): Promise<void> {
    try {
      const row = await this.prisma.configSetting.findUnique({ where: { key: PPT_SYNC_STATE_KEY } });
      const st = this.normalize(row?.valueJson, now, false);
      if (row && st.since) return;
      await this.record({}, { now });
    } catch {
      /* best-effort */
    }
  }

  /** 1 correo por tipo y día UTC (`ppt-alarm:<tipo>:<fecha>`; idempotente en el puerto de correo). Nunca lanza. */
  async evaluateAlarms(now: Date = new Date()): Promise<string[]> {
    const sent: string[] = [];
    try {
      await this.ensureSince(now);
      const alarms = PptSyncStateService.alarmsFor(await this.get(now), now);
      if (alarms.length === 0 || !this.mail) return sent;
      const owners = (await this.prisma.user.findMany({ where: { isOwner: true }, select: OWNER_SELECT })).filter((u) => isOwnerAccount(u));
      if (owners.length === 0) {
        this.logger.error('ppt-alarm: sin cuenta de dueño con correo a quién avisar');
        return sent;
      }
      for (const a of alarms) {
        const idempotencyKey = `ppt-alarm:${a.type}:${utcDay(now)}`;
        // Marca durable «ya avisado hoy»: la CREACIÓN falla por clave única si otro barrido/réplica ya envió ⇒ 1 correo por tipo y día.
        try {
          await this.prisma.configSetting.create({ data: { key: idempotencyKey, valueJson: { at: now.toISOString() } as never } });
        } catch {
          continue;
        }
        const subject = 'Aviso de precios: PokemonPriceTracker';
        const url = appUrl('admin/m10', 'es');
        const html = mailShell({
          locale: 'es',
          title: subject,
          preheader: a.text.slice(0, 90),
          blocks: [eyebrowRow('PRECIOS', null), headingRow(subject, 22), spacerRow(24), proseRow(a.text), ...(url ? [spacerRow(16), ctaRows(url, 'Ver precios')] : [])],
          footerWhy: 'Aviso interno para el dueño de la tienda.',
        });
        try {
          for (const o of owners) await this.mail.send({ to: o.email as string, subject, html, text: a.text, idempotencyKey: `${idempotencyKey}:${o.email}` });
        } catch (e) {
          // Envío fallido ⇒ se SUELTA la marca para que el siguiente barrido reintente (la clave de idempotencia evita duplicar en el proveedor).
          await this.prisma.configSetting.deleteMany({ where: { key: idempotencyKey } }).catch(() => undefined);
          this.logger.error(`ppt-alarm: envío falló (${e instanceof Error ? e.name : 'error'}); se reintenta en el siguiente barrido`);
          continue;
        }
        sent.push(idempotencyKey);
      }
    } catch (e) {
      this.logger.error(`ppt-alarm: falló (${e instanceof Error ? e.name : 'error'})`);
    }
    return sent;
  }
}
