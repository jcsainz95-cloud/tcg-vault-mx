import { MailMessage } from '../mail/mail.port';
import { appUrl, ctaRows, eyebrowRow, headingRow, mailShell, monoRow, proseRow, spacerRow } from './mail-shell';
import { BRAND, normalizeLocale, sellRequestFooterWhy } from './buylist-mail.templates';

/**
 * §MESA-ALZA-TOTAL (docs/API_CONTRACT_MESA_ALZA_TOTAL.md) — el correo que pide la INE cuando alguien confirmó un alza y falta
 * el archivo. Asunto y cuerpo son los del contrato. ⛔ Sin cifras ni topes: el vendedor no recibe el umbral.
 */
export function sellRequestIneRequestedTemplate(params: { folio: string }, name: string, locale?: string | null): MailMessage {
  const l = normalizeLocale(locale);
  const en = l === 'en';
  const n = (name ?? '').trim();
  const greeting = en ? (n ? `Hi ${n},` : 'Hi,') : n ? `Hola ${n}:` : 'Hola:';
  const subject = en ? 'TCG HUNT — We need your ID' : 'TCG HUNT — Necesitamos tu identificación';
  const eyebrow = en ? 'YOUR IDENTITY' : 'TU IDENTIDAD';
  const title = en ? 'We need your ID' : 'Necesitamos tu identificación';
  const body = en
    ? 'To continue with your sale we need your official ID. Upload it from your account, under “Identity verification”. We still have your cards and you don\'t need to send anything else.'
    : 'Para continuar con tu venta necesitamos tu identificación oficial (INE). Súbela desde tu cuenta, en «Verificación de identidad». Tus cartas siguen con nosotros y no tienes que enviar nada más.';
  const cta = en ? 'UPLOAD MY ID' : 'SUBIR MI IDENTIFICACIÓN';
  // `account`: ahí vive «Verificación de identidad». Sin origen configurado el correo sale sin botón (nunca un enlace a medias).
  const url = appUrl('account', l);
  const blocks = [
    eyebrowRow(eyebrow, params.folio),
    headingRow(title, 22),
    spacerRow(24),
    proseRow(greeting),
    spacerRow(16),
    proseRow(body),
    spacerRow(32),
    ...(url ? [ctaRows(url, cta, 'ink'), spacerRow(16), monoRow(url)] : []),
  ];
  return {
    to: '',
    subject,
    html: mailShell({ locale: l, title, preheader: body, blocks, footerWhy: sellRequestFooterWhy(en) }),
    text: `${greeting}\n\n${eyebrow} · ${params.folio}\n\n${title}\n\n${body}\n${url ? `\n${url}\n` : ''}\n${BRAND}`,
  };
}
