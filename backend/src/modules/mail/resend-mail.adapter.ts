import { Logger } from '@nestjs/common';
import { Resend } from 'resend';
import { MailMessage, MailPort } from './mail.port';

/**
 * ResendMailAdapter — envía por Resend (POST https://api.resend.com/emails) con RESEND_API_KEY.
 * Remitente = MAIL_FROM (devops fija `MAIL_FROM="TCG HUNT <no-reply@tcghunt.mx>"`; si falta, el
 * default de código en `mail.module.ts` es `no-reply@tcghunt.mx` — dominio VIVO del negocio tras
 * el rebrand P-21, ya migrado). Se usa en no-local (staging+prod), donde RESEND_API_KEY es
 * requerida (env.validation). ARCHITECTURE §4.11.
 */
export class ResendMailAdapter implements MailPort {
  private readonly logger = new Logger(ResendMailAdapter.name);
  private readonly resend: Resend;

  constructor(
    apiKey: string,
    private readonly from: string,
  ) {
    this.resend = new Resend(apiKey);
  }

  async send(msg: MailMessage): Promise<{ id?: string }> {
    const { data, error } = await this.resend.emails.send({
      // ⭐ v1.93⟨cardshow⟩ (§CARDSHOW.9): `from` POR MENSAJE si viene (subdominio propio de la landing);
      // si no, el `from` de construcción (el cuerpo de hoy, bit a bit).
      from: msg.from && msg.from.trim().length > 0 ? msg.from : this.from,
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      // ⭐ v1.93⟨cardshow⟩ (§CARDSHOW.9): cabeceras extra (List-Unsubscribe + -Post) si vienen; si no, ninguna.
      ...(msg.headers && Object.keys(msg.headers).length > 0 ? { headers: msg.headers } : {}),
      // ⭐ CC NATIVO de Resend (copia real, no cabecera arbitraria). Solo si viene y no está vacío; si no, la
      // clave NO viaja (el cuerpo de los demás correos queda byte a byte igual).
      ...(msg.cc && (Array.isArray(msg.cc) ? msg.cc.length > 0 : msg.cc.trim().length > 0) ? { cc: msg.cc } : {}),
      // ⭐ rev BSD-1 (§BSD.8.2): el SDK fijado (`resend` 4.8.0) acepta `attachments: { filename, content: Buffer, contentType }[]`
      // (leído en sus tipos, NM-5 por lectura; el correo de prueba a una cuenta del equipo sigue NO MEDIDO). Sin adjuntos ⇒ la
      // clave no viaja (el cuerpo de hoy, bit a bit).
      ...(msg.attachments && msg.attachments.length > 0
        ? { attachments: msg.attachments.map((a) => ({ filename: a.filename, content: a.content, contentType: a.contentType })) }
        : {}),
    }, msg.idempotencyKey ? { idempotencyKey: msg.idempotencyKey } : undefined);
    if (error) {
      // El caller (AuthService) decide si el fallo aborta o es best-effort (registro/reenvío/olvido).
      this.logger.error(`Resend send failed: ${error.name}: ${error.message}`);
      throw new Error(`Resend send failed: ${error.message}`);
    }
    return { id: data?.id };
  }
}
