import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { headingRow, mailShell, proseRow, spacerRow } from '../buylist/mail-shell';
import { PrismaService } from '../../prisma/prisma.service';
import { MAIL_PORT, MailPort } from '../mail/mail.port';
import { ownerRecipients } from '../spend-alerts/spend-mail.service';
import { AuditService } from '../audit/audit.service';
import { CatalogAutoStateService, CATALOG_AUTO_KEYS } from './catalog-auto-state.service';
import { claimPending, daysSince, isAnyPendingDue, PendingEntry, readPending, settlePending } from './tcgcsv-pending';

/** Spec AUTO_CATALOGO: alerta si pasan > 48 h sin un barrido del catalogo terminado sin fallos. */
export const CATALOG_STALE_AFTER_MS = 48 * 60 * 60 * 1000;

/** Lo que deja el último barrido terminado (`CatalogSyncService.syncAll`): cuántos sets fallaron y si TODOS los fallos son de la fuente. */
export interface LastSweep {
  at?: string;
  errors?: number;
  setsFailed?: number;
  setsTotal?: number;
  sourceDown?: boolean;
  /** No respondió la lista de sets de pokemontcg.io (no hay segunda pasada sobre ella). */
  listFailed?: boolean;
  /** Resultado de la segunda pasada del barrido (`skipped` ⇒ no hubo tiempo para ella). */
  retry?: { skipped?: boolean } | null;
}

/**
 * Texto llano para el dueño sobre el ÚLTIMO intento (vacío si no hubo fallos que contar). Si todos los fallos son 5xx/timeout de
 * pokemontcg.io, se dice que la causa es esa fuente externa (y no su tienda). El barrido ya hizo una segunda pasada paciente.
 */
export function sweepDetail(sweep: LastSweep | null | undefined): string {
  if (!sweep || !(Number(sweep.errors) > 0)) return '';
  const failed = Number(sweep.setsFailed) || 0;
  const total = Number(sweep.setsTotal) || 0;
  // Solo se dice «incluso después de una segunda pasada» si de verdad hubo segunda pasada (no se omitió por falta de tiempo).
  const extra = sweep.retry?.skipped ? ', y no hubo tiempo para una segunda pasada' : ', incluso despues de una segunda pasada con mas paciencia';
  const how = sweep.listFailed && failed === 0 ? 'En el ultimo intento no se pudo bajar la lista de colecciones, asi que no entraron las nuevas.' : failed > 0 ? `En el ultimo intento fallaron ${failed} de ${total} sets${extra}.` : `En el ultimo intento fallo parte de la actualizacion de promos${extra}.`;
  const why = sweep.sourceDown
    ? ' La causa es el servicio externo pokemontcg.io (de donde bajamos los datos de las cartas): esta respondiendo con errores de su lado. No es un problema de tu tienda ni de tus datos.'
    : ' Revisa el detalle en el panel de catalogo.';
  return `${how}${why}\n`;
}

export type StaleCheck = 'fresh' | 'already_alerted' | 'sent' | 'no_recipient' | 'mail_failed';
export type PendingCheck = 'nothing' | 'sent' | 'no_recipient' | 'mail_failed';

const PENDING_SUBJECT = 'TCG HUNT: una colección nueva no ha entrado a tu tienda';
/** B11: el correo lista a lo más estas (salida más reciente primero); el panel las muestra todas. */
const PENDING_MAIL_MAX = 10;
const PENDING_CLOSING = 'No tienes que hacer nada: el sistema lo vuelve a intentar cada día. Tu tienda funciona normal. Si quieres que se revise, reenvía este correo al equipo.';

/** Motivo en llano para el dueño (B11). */
export function pendingMotive(e: Pick<PendingEntry, 'reason' | 'detail'>): string {
  if (e.reason === 'too_few_cards') return 'la fuente aún trae menos de 20 cartas';
  if (e.reason === 'error') return 'la descarga falló varios días';
  if (e.reason === 'cap') return 'hay varias en fila';
  if (e.reason === 'no_importable_cards') return 'la fuente aún no trae datos que podamos usar';
  const similar = e.reason === 'quarantined' && !e.detail.some((d) => d === 'published_on_renewed' || d === 'field_too_long');
  return similar ? 'se parece a una colección que ya tienes y preferimos no duplicarla' : 'no pudimos confirmar que sea nueva';
}

/**
 * Alerta por correo al DUENO (mecanismo de spend-alerts: `ownerRecipients` + `MAIL_PORT`) cuando el catalogo lleva > 48 h sin exito.
 * UNA vez por incidente: la marca `staleAlert.since` guarda la referencia (ultimo exito) del incidente ya avisado; mientras la
 * referencia no cambie no se repite, y un nuevo exito la cambia (el siguiente incidente avisa de nuevo). Si el correo falla o no hay
 * destinatario NO se marca (se reintenta en la siguiente pasada; no es spam porque nada salio). Sin exito previo, la cuenta de 48 h
 * arranca desde la primera vez que se vigila (no alerta nada mas desplegar).
 */
@Injectable()
export class CatalogStaleAlertService {
  private readonly logger = new Logger(CatalogStaleAlertService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly state: CatalogAutoStateService,
    @Inject(MAIL_PORT) private readonly mail: MailPort,
    @Optional() private readonly audit?: AuditService,
  ) {}

  async check(now = new Date()): Promise<StaleCheck> {
    let ref = await this.state.getLastSuccessAt();
    if (!ref) {
      const w = await this.state.get<{ at?: string }>(CATALOG_AUTO_KEYS.watchSince);
      if (!w?.at) await this.state.set(CATALOG_AUTO_KEYS.watchSince, { at: now.toISOString() });
      ref = w?.at ?? now.toISOString();
    }
    const refMs = Date.parse(ref);
    if (!Number.isFinite(refMs) || now.getTime() - refMs <= CATALOG_STALE_AFTER_MS) return 'fresh';
    // `sentAt` = el incidente ya se aviso a TODOS; sin el, `sentTo` lleva los que ya recibieron (AUTO-S5: el reintento no repite).
    const sent = await this.state.get<{ since?: string; sentAt?: string; sentTo?: string[] }>(CATALOG_AUTO_KEYS.staleAlert);
    if (sent?.since === ref && sent.sentAt) return 'already_alerted';
    const alreadySent = new Set(sent?.since === ref ? (sent.sentTo ?? []) : []);
    const owners = await ownerRecipients(this.prisma);
    if (owners.length === 0) {
      this.logger.warn('catalog stale: > 48 h sin exito y no hay dueno con correo; se reintenta.');
      return 'no_recipient';
    }
    const hours = Math.floor((now.getTime() - refMs) / 3_600_000);
    const subject = 'TCG HUNT: el catalogo lleva mas de 48 horas sin actualizarse';
    const sweep = await this.state.get<LastSweep>(CATALOG_AUTO_KEYS.lastSweep).catch(() => null);
    const text =
      `El catalogo automatico no ha terminado una actualizacion sin errores en ${hours} horas (ultimo exito o inicio de vigilancia: ${ref}).\n` +
      sweepDetail(sweep) +
      'La tienda sigue funcionando con los datos que ya tenia. El sistema sigue reintentando solo cada dia; este aviso no se repite hasta que haya un nuevo exito y otro incidente.';
    const html = mailShell({
      locale: 'es',
      title: subject,
      preheader: 'La tienda sigue funcionando; el sistema reintenta solo.',
      blocks: [headingRow(subject, 22), spacerRow(24), ...text.split('\n').flatMap((t) => [proseRow(t), spacerRow(16)])],
      footerWhy: 'Recibes este aviso porque eres el dueno de la tienda.',
    });
    for (const o of owners) {
      if (alreadySent.has(o.email)) continue;
      try {
        await this.mail.send({ to: o.email, subject, html, text });
      } catch (e) {
        this.logger.warn(`catalog stale: no se pudo enviar el correo (${(e as Error).message}); se reintenta solo a los pendientes.`);
        await this.state.set(CATALOG_AUTO_KEYS.staleAlert, { since: ref, sentTo: [...alreadySent] });
        return 'mail_failed';
      }
      alreadySent.add(o.email);
      await this.state.set(CATALOG_AUTO_KEYS.staleAlert, { since: ref, sentTo: [...alreadySent] });
    }
    await this.state.set(CATALOG_AUTO_KEYS.staleAlert, { since: ref, sentTo: [...alreadySent], sentAt: now.toISOString() });
    await this.audit?.log({ action: 'catalog.stale_alert', entityType: 'CardSet', after: { since: ref, hours } }).catch(() => undefined);
    return 'sent';
  }

  /**
   * §MOTOR-CARTAS B11 — un correo con las colecciones que llevan más de 3 días sin entrar. UNA vez por (grupo, motivo) y
   * destinatario: la marca se toma ANTES de enviar; si el envío falla se libera y sale en la siguiente pasada.
   */
  async checkPendingExpansions(now = new Date()): Promise<PendingCheck> {
    if (!isAnyPendingDue(await readPending(this.state), now)) return 'nothing';
    const owners = (await ownerRecipients(this.prisma)).map((o) => o.email);
    if (owners.length === 0) {
      this.logger.warn('catalog pending: hay colecciones sin entrar y no hay dueño con correo; se reintenta.');
      return 'no_recipient';
    }
    let mailed = false;
    const completed: string[] = [];
    for (const to of owners) {
      const mine = await claimPending(this.state, to, owners, now);
      if (mine.length === 0) continue;
      mine.sort((a, b) => b.releasedOn.localeCompare(a.releasedOn) || Number(b.groupId) - Number(a.groupId));
      const lines = mine.slice(0, PENDING_MAIL_MAX).map((e) => `${e.name}: salió el ${e.releasedOn}, hace ${daysSince(e.releasedOn, now)} días. Motivo: ${pendingMotive(e)}.`);
      const more = mine.length - lines.length;
      if (more > 0) lines.push(more === 1 ? 'y 1 colección más' : `y ${more} colecciones más`);
      const html = mailShell({
        locale: 'es',
        title: PENDING_SUBJECT,
        preheader: 'Tu tienda funciona normal; el sistema reintenta solo.',
        blocks: [headingRow(PENDING_SUBJECT, 22), spacerRow(24), ...[...lines, PENDING_CLOSING].flatMap((t) => [proseRow(t), spacerRow(16)])],
        footerWhy: 'Recibes este aviso porque eres el dueno de la tienda.',
      });
      try {
        await this.mail.send({ to, subject: PENDING_SUBJECT, html, text: [...lines, PENDING_CLOSING].join('\n') });
      } catch (e) {
        this.logger.warn(`catalog pending: no se pudo enviar el correo (${(e as Error).message}); se reintenta.`);
        await settlePending(this.state, to, mine, { sent: false, owners, now });
        return 'mail_failed';
      }
      completed.push(...(await settlePending(this.state, to, mine, { sent: true, owners, now })));
      mailed = true;
    }
    if (!mailed) return 'nothing';
    await this.audit?.log({ action: 'catalog.expansions_pending_alert', entityType: 'CardSet', after: { groups: completed } }).catch(() => undefined);
    return 'sent';
  }
}
