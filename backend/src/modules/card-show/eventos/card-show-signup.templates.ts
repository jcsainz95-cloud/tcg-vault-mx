import { headingRow, mailShell, proseRow, smallLinkRow, spacerRow } from '../../buylist/mail-shell';

/**
 * card-show-signup.templates.ts — §CS-RECUPERA CSR-9. Dos correos de «Avísame» con tipo vendedor/patrocinador:
 *  - INTERNO al dueño (con PII: nombre, celular, correo, negocio, juego). Solo buzones de TCG HUNT (lo decide el servicio de correo).
 *  - CONFIRMACIÓN al solicitante: genérica («Recibimos tus datos, te contactamos»). ⛔ sin precios, sin prometer mesa, sin datos
 *    tecleados y sin mención de Jakomi. Lleva baja de un clic (enlace visible + cabeceras RFC 8058).
 */
export type SignupKind = 'vendor' | 'sponsor';

const KIND_UPPER: Record<SignupKind, string> = { vendor: 'VENDEDOR', sponsor: 'PATROCINADOR' };
const KIND_LOWER: Record<SignupKind, string> = { vendor: 'vendedor', sponsor: 'patrocinador' };
export const GAME_LABEL: Record<string, string> = { pokemon: 'Pokémon', riftbound: 'Riftbound', lorcana: 'Lorcana', shardbugs: 'Shardbugs', magic: 'Magic', other: 'Otro' };

export interface SignupInternalParams {
  kind: SignupKind;
  firstName: string;
  lastName: string | null;
  phone: string | null;
  email: string;
  brand: string | null;
  vendorGame: string | null;
  /** `true` cuando el contacto ya existía y SUBIÓ de tipo. */
  upgraded: boolean;
  /** M-6: pidió mesa siendo ya patrocinador (asunto «VENDEDOR (ya patrocinador)»). */
  alsoSponsor?: boolean;
  adminLink: string;
}

export function renderSignupInternal(p: SignupInternalParams): { subject: string; html: string; text: string } {
  const nombre = [p.firstName, p.lastName].filter(Boolean).join(' ') || '—';
  const subject = `Nuevo ${KIND_UPPER[p.kind]}${p.alsoSponsor ? ' (ya patrocinador)' : ''} en Avísame del Card Show${p.upgraded ? ' (subió de tipo)' : ''}: ${p.brand?.trim() || nombre}`;
  const lines = [
    `Tipo: ${KIND_LOWER[p.kind]}${p.upgraded ? ' (ya estaba en la lista; subió de tipo)' : ''}`,
    `Nombre: ${nombre}`,
    `Celular: ${p.phone?.trim() || '—'}`,
    `Correo: ${p.email}`,
    `Negocio: ${p.brand?.trim() || '—'}`,
    `Juego: ${p.kind === 'vendor' ? (p.vendorGame ? (GAME_LABEL[p.vendorGame] ?? p.vendorGame) : '—') : '—'}`,
    `Ver en el panel: ${p.adminLink}`,
  ];
  const html = mailShell({
    locale: 'es',
    title: subject,
    preheader: `Nuevo ${KIND_LOWER[p.kind]} en «Avísame del próximo».`,
    blocks: [headingRow(`Nuevo ${KIND_LOWER[p.kind]}`, 22), ...lines.map(proseRow)],
    footerWhy: 'Aviso interno del equipo TCG HUNT («Avísame del próximo», Card Show).',
    audience: 'staff',
  });
  return { subject, html, text: `${lines.join('\n')}\n` };
}

export interface SignupConfirmParams {
  to: string;
  unsubscribeUrl: string;
  listUnsubscribeUrl: string;
  idempotencyKey?: string;
}

const CONFIRM_SUBJECT = 'Recibimos tus datos';
const CONFIRM_LINES = ['Recibimos tus datos para el Card Show de TCG HUNT.', 'Te contactamos pronto.'];
const CONFIRM_WHY = 'Recibes este correo porque dejaste tus datos en «Avísame del próximo» del Card Show de TCG HUNT.';

export function renderSignupConfirm(p: SignupConfirmParams): { to: string; subject: string; html: string; text: string; headers: Record<string, string> } {
  const unsubLabel = 'Darme de baja de estos avisos';
  return {
    to: p.to,
    subject: CONFIRM_SUBJECT,
    html: mailShell({
      locale: 'es',
      title: CONFIRM_SUBJECT,
      preheader: 'Te contactamos pronto.',
      blocks: [headingRow('Recibimos tus datos'), ...CONFIRM_LINES.map(proseRow), spacerRow(16), smallLinkRow(p.unsubscribeUrl, unsubLabel)],
      footerWhy: CONFIRM_WHY,
    }),
    text: `${CONFIRM_LINES.join('\n\n')}\n\n${unsubLabel}: ${p.unsubscribeUrl}\n`,
    headers: { 'List-Unsubscribe': `<${p.listUnsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}
