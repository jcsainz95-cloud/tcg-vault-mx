import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { promises as dns } from 'dns';
import { createHash } from 'crypto';
import { MAIL_PORT, MailAttachment, MailPort } from '../mail/mail.port';
import { ctaRows, headingRow, mailShell, proseRow, smallLinkRow, spacerRow } from '../buylist/mail-shell';
import {
  CONFIRM_SUBJECT,
  DEFAULT_INTERNAL_TO,
  DEFAULT_MAIL_FROM,
  DEFAULT_MAIL_REPLY_TO,
  ENV,
  INTERNAL_NOTICE_CC,
  LinkKind,
} from './card-show.constants';
import { emailDomain } from './mailbox.util';
import { renderWelcome, WelcomeParams } from './card-show-welcome.templates';
import { AnnounceNoticeParams, renderAnnounceNotice } from './eventos/card-show-notice.templates';
import { renderSignupConfirm, renderSignupInternal, SignupConfirmParams, SignupInternalParams } from './eventos/card-show-signup.templates';
import {
  DailySummaryParams,
  InternalNoticeParams,
  LeadsSummaryParams,
  renderInternalNotice,
  renderLeadsSummary,
  renderVisitorDailySummary,
  renderTicketWithoutDayAlert,
  renderBackupListParts,
  BackupListParams,
  renderCashCut,
  renderCashCutOpen,
  CashCutParams,
  CashCutOpenParams,
} from './card-show-internal.templates';
import { BuyerRefundParams, MoneyAlert, renderBuyerRefund, renderMoneyAlert, renderTicketMail, TicketMailParams } from './eventos/card-show-ticket.templates';

/**
 * card-show-mail.service.ts — v1.93⟨cardshow⟩ (API_CONTRACT §CARDSHOW.9, C3; §CARDSHOW.11 MX).
 *
 * El correo de confirmación de PLANTILLA y ASUNTO FIJOS:
 *  - ⛔ NINGÚN valor tecleado (Player ID solo «terminado en NNNN»; ⛔ nunca `playerName`).
 *  - ⛔ NINGÚN enlace de marketing (ni `wa.me`, `mailto`, la tienda ni `utm_*`); ⛔ sin imágenes remotas.
 *  - Los ÚNICOS enlaces son del dominio propio: confirmar, «No fui yo», aviso de privacidad.
 *  - Cabeceras `List-Unsubscribe` + `List-Unsubscribe-Post` (RFC 8058).
 *  - `From` en el SUBDOMINIO de envío propio — **de variable de entorno** (`CARD_SHOW_MAIL_FROM`),
 *    ⛔ nunca hardcodeado. Lo prepara devops (SPF/DKIM/DMARC).
 *
 * El transporte real es `MAIL_PORT` (Resend en no-local; Noop en dev/CI, que SOLO cuenta/loguea).
 * ⛔ Nunca envíos reales en CI. La validación MX corre ANTES de enviar (dominio sin MX ni A ⇒ 0 envío).
 */

/** Resolución MX/A de un dominio (inyectable para pruebas). */
export interface MxResolver {
  /** `true` si el dominio tiene registro MX o, en su defecto, A/AAAA (§CARDSHOW.11). */
  hasMailExchange(domain: string): Promise<boolean>;
}

export const MX_RESOLVER = Symbol('CARD_SHOW_MX_RESOLVER');

/** Resolución real vía DNS. Errores/timeout ⇒ `false` (fail-closed: sin DNS no se envía). */
export class DnsMxResolver implements MxResolver {
  async hasMailExchange(domain: string): Promise<boolean> {
    if (!domain) return false;
    try {
      const mx = await dns.resolveMx(domain);
      if (mx && mx.length > 0) return true;
    } catch {
      /* sigue a A/AAAA */
    }
    try {
      const a = await dns.resolve(domain);
      if (a && a.length > 0) return true;
    } catch {
      /* no hay A */
    }
    try {
      const aaaa = await dns.resolve6(domain);
      return !!aaaa && aaaa.length > 0;
    } catch {
      return false;
    }
  }
}

export interface ConfirmMailParams {
  to: string;
  kind: LinkKind;
  confirmUrl: string;
  notMeUrl: string;
  unsubscribeOneClickUrl: string;
  privacyUrl: string;
  /** Solo para el torneo: los últimos dígitos del Player ID para «terminado en NNNN». ⛔ nunca el completo. */
  playerIdLast4?: string;
}

@Injectable()
export class CardShowMailService {
  private readonly logger = new Logger(CardShowMailService.name);

  constructor(
    @Inject(MAIL_PORT) private readonly mail: MailPort,
    @Inject(MX_RESOLVER) private readonly mx: MxResolver,
    private readonly config: ConfigService,
  ) {}

  /** ¿El dominio del correo puede recibir? (MX o A/AAAA). */
  async domainCanReceive(email: string): Promise<boolean> {
    return this.mx.hasMailExchange(emailDomain(email));
  }

  /** `From` del subdominio de envío propio — de entorno. Fallback al `MAIL_FROM` general y, al final, al default del dueño. */
  private from(): string {
    const own = (this.config.get<string>(ENV.MAIL_FROM) ?? '').trim();
    if (own) return own;
    const general = (this.config.get<string>('MAIL_FROM') ?? '').trim();
    return general || DEFAULT_MAIL_FROM;
  }

  /** `Reply-To` de los correos de la landing (decisión del dueño: jsainz@tcghunt.mx). De entorno, con default. */
  private replyTo(): string {
    return (this.config.get<string>(ENV.MAIL_REPLY_TO) ?? '').trim() || DEFAULT_MAIL_REPLY_TO;
  }

  /** Destinatario interno principal (To) del aviso al staff / resumen diario. */
  private internalTo(): string {
    return (this.config.get<string>(ENV.INTERNAL_RECIPIENTS) ?? '').trim() || DEFAULT_INTERNAL_TO;
  }

  /**
   * Envía el correo de confirmación de plantilla fija. Devuelve `true` si el transporte lo aceptó.
   * ⛔ El llamador ya validó MX, presupuesto y topes: aquí solo se renderiza y se manda.
   */
  async sendConfirmation(params: ConfirmMailParams): Promise<boolean> {
    const r = this.renderConfirmation(params);
    try {
      await this.mail.send({
        to: r.to,
        subject: r.subject,
        html: r.html,
        text: r.text,
        from: this.from(),
        headers: r.headers,
      });
      return true;
    } catch (e) {
      this.logger.error(`Card Show: envío de confirmación falló (${e instanceof Error ? e.message : String(e)}).`);
      return false;
    }
  }

  /**
   * Renderiza el correo. Público para que las pruebas afirmen el invariante C3 (asunto fijo, 0 valores
   * tecleados, solo enlaces del dominio propio, 0 imágenes/utm, List-Unsubscribe).
   */
  renderConfirmation(params: ConfirmMailParams): {
    to: string;
    subject: string;
    html: string;
    text: string;
    headers: Record<string, string>;
  } {
    const idLine =
      params.kind === 'signup' && params.playerIdLast4
        ? `Tu preinscripción (Player ID terminado en ${params.playerIdLast4}) está casi lista.`
        : '';

    // HTML a través del esqueleto de marca compartido (`mailShell`, §31 / PRIV-4): emite la marca y el
    // PIE con el aviso de privacidad (legalmente requerido). ⛔ El cuerpo NO lleva valores tecleados
    // (solo «terminado en NNNN»), ⛔ ni enlaces de marketing: los ÚNICOS enlaces de ACCIÓN son del
    // dominio propio (confirmar, «No fui yo»). El aviso de privacidad lo pone el propio pie del shell.
    const blocks = [
      headingRow('Confirma tu registro', 22),
      proseRow('Gracias por registrarte en TCG HUNT.'),
      ...(idLine ? [proseRow(idLine)] : []),
      spacerRow(8),
      ctaRows(params.confirmUrl, 'Confirmar mi registro', 'accent'),
      spacerRow(8),
      smallLinkRow(params.notMeUrl, 'No fui yo'),
    ];
    const html = mailShell({
      locale: 'es',
      title: CONFIRM_SUBJECT,
      preheader: 'Confirma tu registro para el Card Show de TCG HUNT.',
      blocks,
      footerWhy: 'Recibes este correo porque alguien usó tu dirección para registrarse en TCG HUNT.',
    });

    const text =
      'Gracias por registrarte en TCG HUNT.\n' +
      (idLine ? `\n${idLine}\n` : '') +
      '\nConfirma tu registro aquí:\n' +
      `${params.confirmUrl}\n` +
      '\n¿No fuiste tú? Dínoslo y no volveremos a escribirte:\n' +
      `${params.notMeUrl}\n` +
      `\nAviso de privacidad: ${params.privacyUrl}\n`;

    return {
      to: params.to,
      subject: CONFIRM_SUBJECT, // asunto FIJO (C3)
      html,
      text,
      headers: {
        'List-Unsubscribe': `<${params.unsubscribeOneClickUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    };
  }

  // ───────────────────────────── C3-W: bienvenida RICA (tras confirmar un lead) ─────────────────────────────

  /**
   * Envía el correo de BIENVENIDA (C3-W) a un buzón YA confirmado. Rico (wa.me/utm/Drive/mailto/.ics/Maps).
   * El llamador (CardShowService) ya decidió que toca enviar (una sola vez, tras PENDING→`new`, con topes/
   * presupuesto reservados). Devuelve `true` si el transporte lo aceptó. ⛔ Nunca a una fila PENDING.
   */
  async sendWelcome(params: WelcomeParams): Promise<boolean> {
    const r = renderWelcome(params);
    try {
      await this.mail.send({
        to: r.to,
        subject: r.subject,
        html: r.html,
        text: r.text,
        from: this.from(),
        headers: { ...r.headers, 'Reply-To': this.replyTo() },
      });
      return true;
    } catch (e) {
      this.logger.error(`Card Show: envío de bienvenida (C3-W) falló (${e instanceof Error ? e.message : String(e)}).`);
      return false;
    }
  }

  /**
   * §CARDSHOW-EVENTOS E2: correo de ANUNCIO del próximo evento (con baja de un clic). El llamador (trabajo `card-show-announce-notice`)
   * ya decidió que toca enviar a este contacto. `true` si el transporte lo aceptó; `false` ⇒ el trabajo reintenta con espera exponencial.
   */
  async sendAnnounceNotice(params: AnnounceNoticeParams): Promise<boolean> {
    const r = renderAnnounceNotice(params);
    try {
      await this.mail.send({ to: r.to, subject: r.subject, html: r.html, text: r.text, from: this.from(), headers: { ...r.headers, 'Reply-To': this.replyTo() }, ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}) });
      return true;
    } catch (e) {
      this.logger.error(`Card Show: envío del aviso de anuncio falló (${e instanceof Error ? e.message : String(e)}).`);
      return false;
    }
  }

  /** Expuesto para pruebas: render de la bienvenida C3-W (variante por tipo, enlaces ricos, 0 `playerName`). */
  renderWelcome(params: WelcomeParams): { to: string; subject: string; html: string; text: string; headers: Record<string, string> } {
    return renderWelcome(params);
  }

  // ───────────────────────────── correos INTERNOS (no sujetos a C3; ≤10/h lo gobierna el servicio) ─────────────────────────────

  /**
   * Envía el AVISO INTERNO al confirmar vendedor/patrocinador (copy del dueño). Lleva nombre+teléfono
   * REALES del lead ⇒ es correo CON PII. To = destinatario interno principal (jsainz@tcghunt.mx); CC =
   * SOLO buzones de TCG HUNT (`INTERNAL_NOTICE_CC` = scarranza@tcghunt.mx) vía el `cc` de PRIMERA CLASE
   * del puerto → parámetro `cc` nativo de Resend. ⭐M-89 (cierra L2-SEG-01): `cardshow@jakomi.mx` (tercero)
   * ⛔ NUNCA va en To/CC/BCC de este correo — Jakomi solo recibe el resumen agregado (0 PII).
   */
  async sendInternalNotice(params: InternalNoticeParams): Promise<boolean> {
    const r = renderInternalNotice(params);
    try {
      await this.mail.send({
        to: this.internalTo(),
        subject: r.subject,
        html: r.html,
        text: r.text,
        from: this.from(),
        headers: { 'Reply-To': this.replyTo() },
        cc: [...INTERNAL_NOTICE_CC],
      });
      return true;
    } catch (e) {
      this.logger.error(`Card Show: aviso interno falló (${e instanceof Error ? e.message : String(e)}).`);
      return false;
    }
  }

  /**
   * §CS-RECUPERA CSR-9: aviso INTERNO por cada alta/subida de tipo vendedor/patrocinador en «Avísame» (con PII). Patrocinador: mismos
   * destinatarios que `sendInternalNotice`; cualquier buzón `@jakomi.mx` se descarta SIEMPRE (To y CC), aunque una variable lo pusiera.
   * §CORREOS-RESUMEN §4: el de VENDEDOR va solo a `INTERNAL_NOTICE_CC`, sin copia (no lee la variable ni el de omisión): el dueño lo
   * recibe dentro del resumen de las 08:00.
   */
  async sendSignupInternal(params: SignupInternalParams): Promise<boolean> {
    const r = renderSignupInternal(params);
    const notJakomi = (a: string): boolean => !/@(?:[a-z0-9-]+\.)*jakomi\.mx\s*>?\s*$/i.test(a);
    let to: string;
    let cc: string[] | undefined;
    if (params.kind === 'vendor') {
      to = INTERNAL_NOTICE_CC.filter(notJakomi).join(', ');
    } else {
      const toList = this.internalTo().split(',').map((a) => a.trim()).filter((a) => a !== '' && notJakomi(a));
      to = toList.length ? toList.join(', ') : DEFAULT_INTERNAL_TO;
      cc = INTERNAL_NOTICE_CC.filter(notJakomi);
    }
    try {
      await this.mail.send({ to, subject: r.subject, html: r.html, text: r.text, from: this.from(), headers: { 'Reply-To': this.replyTo() }, ...(cc ? { cc } : {}) });
      return true;
    } catch (e) {
      this.logger.error(`Card Show: aviso interno de «Avísame» falló (${e instanceof Error ? e.message : String(e)}).`);
      return false;
    }
  }

  /** §CS-RECUPERA CSR-9: confirmación genérica al solicitante (sin precios, sin promesas, sin Jakomi), con baja de un clic. */
  async sendSignupConfirm(params: SignupConfirmParams): Promise<boolean> {
    const r = renderSignupConfirm(params);
    try {
      await this.mail.send({ to: r.to, subject: r.subject, html: r.html, text: r.text, from: this.from(), headers: { ...r.headers, 'Reply-To': this.replyTo() }, ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}) });
      return true;
    } catch (e) {
      this.logger.error(`Card Show: confirmación de «Avísame» falló (${e instanceof Error ? e.message : String(e)}).`);
      return false;
    }
  }

  /** Expuesto para pruebas: render del aviso interno. */
  renderInternalNotice(params: InternalNoticeParams): { subject: string; html: string; text: string } {
    return renderInternalNotice(params);
  }

  /** Envía el RESUMEN DIARIO de visitantes (interno). To = destinatario interno principal. */
  async sendVisitorDailySummary(params: DailySummaryParams): Promise<boolean> {
    const r = renderVisitorDailySummary(params);
    try {
      await this.mail.send({
        to: this.internalTo(),
        subject: r.subject,
        html: r.html,
        text: r.text,
        from: this.from(),
        headers: { 'Reply-To': this.replyTo() },
      });
      return true;
    } catch (e) {
      this.logger.error(`Card Show: resumen diario falló (${e instanceof Error ? e.message : String(e)}).`);
      return false;
    }
  }

  /** Expuesto para pruebas: render del resumen diario. */
  renderVisitorDailySummary(params: DailySummaryParams): { subject: string; html: string; text: string } {
    return renderVisitorDailySummary(params);
  }

  /** ⭐M-84 Envía el RESUMEN PERIÓDICO (interno): solo conteos + enlaces autenticados. ⛔ 0 PII en el cuerpo. */
  async sendLeadsSummary(params: LeadsSummaryParams): Promise<boolean> {
    const r = renderLeadsSummary(params);
    try {
      await this.mail.send({
        to: this.internalTo(),
        subject: r.subject,
        html: r.html,
        text: r.text,
        from: this.from(),
        headers: { 'Reply-To': this.replyTo() },
      });
      return true;
    } catch (e) {
      this.logger.error(`Card Show: resumen periódico falló (${e instanceof Error ? e.message : String(e)}).`);
      return false;
    }
  }

  /** Expuesto para pruebas: render del resumen periódico. */
  renderLeadsSummary(params: LeadsSummaryParams): { subject: string; html: string; text: string } {
    return renderLeadsSummary(params);
  }

  // ───────────────────────────── §CARDSHOW-BOLETOS §6: boletos, devoluciones y alertas de dinero ─────────────────────────────

  /** El correo de boletos, con los QR adjuntos. El cuerpo lleva la liga con token: fuera del log. */
  async sendTickets(to: string, params: TicketMailParams, attachments: MailAttachment[]): Promise<boolean> {
    const r = renderTicketMail(params);
    return this.deliver('boletos', { to, ...r, from: this.from(), headers: { 'Reply-To': this.replyTo() }, attachments, redactBody: true });
  }

  /** Aviso a quien pagó de que se le devuelve dinero. */
  async sendBuyerRefund(to: string, params: BuyerRefundParams, idempotencyKey: string): Promise<boolean> {
    const r = renderBuyerRefund(params);
    return this.deliver('aviso de devolución', { to, ...r, from: this.from(), headers: { 'Reply-To': this.replyTo() }, idempotencyKey });
  }

  /** Alerta interna de dinero: a `internalTo()`, SIN copia; un buzón `@jakomi.mx` (tercero) se descarta siempre. */
  async sendMoneyAlert(alert: MoneyAlert, idempotencyKey: string): Promise<boolean> {
    const r = renderMoneyAlert(alert);
    const own = this.internalTo().split(',').map((a) => a.trim()).filter((a) => a !== '' && !/@(?:[a-z0-9-]+\.)*jakomi\.mx\s*>?\s*$/i.test(a));
    const to = own.length ? own.join(', ') : DEFAULT_INTERNAL_TO;
    return this.deliver('alerta de dinero', { to, ...r, from: this.from(), idempotencyKey });
  }

  /** §CARDSHOW-BOLETOS §7: boleto sin día leído en la puerta. Mismos destinatarios que la alerta de dinero. */
  async sendTicketWithoutDayAlert(ticketId: string, orderNumber: string): Promise<boolean> {
    const r = renderTicketWithoutDayAlert(ticketId, orderNumber);
    const own = this.internalTo().split(',').map((a) => a.trim()).filter((a) => a !== '' && !/@(?:[a-z0-9-]+\.)*jakomi\.mx\s*>?\s*$/i.test(a));
    const to = own.length ? own.join(', ') : DEFAULT_INTERNAL_TO;
    return this.deliver('alerta de boleto sin día', { to, ...r, from: this.from(), idempotencyKey: `cs-noday-${ticketId}` });
  }

  /** §CARDSHOW-PUERTA §2.3: a `internalTo()` sin copia, con el filtro de `sendSignupInternal` (nunca un buzón `@jakomi.mx`). */
  async sendBackupList(params: BackupListParams): Promise<boolean> {
    const own = this.internalTo().split(',').map((a) => a.trim()).filter((a) => a !== '' && !/@(?:[a-z0-9-]+\.)*jakomi\.mx\s*>?\s*$/i.test(a));
    const to = own.length ? own.join(', ') : DEFAULT_INTERNAL_TO;
    const parts = renderBackupListParts(params);
    // §11.7: en orden; al primer fallo se deja todo para la siguiente vuelta. La clave lleva el contenido: repetir una parte
    // igual no la duplica, y una que cambió (ventas nuevas) no choca con la que ya salió.
    for (const [i, part] of parts.entries()) {
      const digest = createHash('sha256').update(part.text).digest('hex').slice(0, 16);
      const idempotencyKey = `cs-backup-${params.dayId}-${i + 1}de${parts.length}-${digest}`;
      if (!(await this.deliver('lista de respaldo', { to, ...part, from: this.from(), idempotencyKey, redactBody: true }))) return false;
    }
    return true;
  }

  /** `true` si el transporte lo aceptó. El fallo se anota solo con el tipo de error (el mensaje puede traer la dirección). */
  /** §CARDSHOW-PUERTA §3.1: correos de caja, al buzón interno sin copia (nunca un `@jakomi.mx`). */
  async sendCashCut(params: CashCutParams): Promise<boolean> {
    return this.deliver('corte de caja', { to: this.ownInbox(), ...renderCashCut(params), from: this.from(), idempotencyKey: `cs-cut-${params.cutId}`, redactBody: true });
  }

  async sendCashCutOpen(params: CashCutOpenParams): Promise<boolean> {
    return this.deliver('corte sin cerrar', { to: this.ownInbox(), ...renderCashCutOpen(params), from: this.from(), idempotencyKey: `cs-cut-open-${params.dayId}` });
  }

  private ownInbox(): string {
    const own = this.internalTo().split(',').map((a) => a.trim()).filter((a) => a !== '' && !/@(?:[a-z0-9-]+\.)*jakomi\.mx\s*>?\s*$/i.test(a));
    return own.length ? own.join(', ') : DEFAULT_INTERNAL_TO;
  }

  private async deliver(what: string, msg: Parameters<MailPort['send']>[0]): Promise<boolean> {
    try {
      await this.mail.send(msg);
      return true;
    } catch (e) {
      this.logger.error(`Card Show: envío de ${what} falló (${e instanceof Error ? e.name : 'error'}); se reintenta.`);
      return false;
    }
  }

  from_(): string {
    return this.from();
  }
}
