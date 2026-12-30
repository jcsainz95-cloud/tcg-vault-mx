/**
 * card-show-internal.templates.ts — v1.93⟨cardshow⟩ (API_CONTRACT §CARDSHOW.9 internos; §CARDSHOW.11).
 *
 * Correos INTERNOS del Card Show (a buzones del PROPIO equipo, no a público):
 *  - **AVISO** al confirmar un `merchant`/`sponsor` (copy verbatim del dueño, 16-oct).
 *  - **RESUMEN DIARIO** de visitantes.
 *
 * ⛔ **NO** están sujetos a la restricción de enlaces de C3 (van al equipo): pueden llevar los datos
 * operativos que el equipo necesite. Siguen acotados por ≤ 10/h (§CARDSHOW.11), que lo gobierna el
 * servicio (`reserveInternalNotice`). Van sobre el esqueleto de marca (`mailShell`, audiencia `staff`
 * ⇒ sin fila de aviso de privacidad, porque el destinatario es personal, PRIV-6).
 *
 * ⛔ **Ningún `playerName`** (el aviso es de LEADS, que ni siquiera lo tienen) y ⛔ ningún nombre de
 * patrocinador (el aviso lleva el NOMBRE DE CONTACTO del lead o su correo, nunca un patrocinador).
 */

import { escapeHtml, INK, mailShell, MONO, PAPER, SANS } from '../buylist/mail-shell';

const LH = 'mso-line-height-rule:exactly';
const PAD = 32;

function cell(bg: string, style: string, content: string, attrs = ''): string {
  return `<td${attrs ? ` ${attrs}` : ''} bgcolor="${bg}" style="background-color:${bg};${style}">${content}</td>`;
}
function presTable(inner: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${inner}</table>`;
}
function proseRow(text: string): string {
  return `<tr>${cell(PAPER, `padding:0 ${PAD}px`, presTable(`<tr>${cell(PAPER, `font-family:${SANS};font-size:15px;line-height:1.55;${LH};color:${INK}`, escapeHtml(text))}</tr>`), 'class="px"')}</tr>`;
}
function monoRow(text: string): string {
  return `<tr>${cell(PAPER, `padding:0 ${PAD}px`, presTable(`<tr>${cell(PAPER, `font-family:${MONO};font-size:12px;line-height:1.5;${LH};color:${INK};word-break:break-all`, escapeHtml(text))}</tr>`), 'class="px"')}</tr>`;
}

/** Fecha+hora legible en America/Mexico_City para el cuerpo del aviso. */
export function cdmxDateTime(d: Date): string {
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

/** Fecha corta (YYYY-MM-DD) en America/Mexico_City para el asunto del resumen. */
export function cdmxDate(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

const TIPO_LABEL: Record<'merchant' | 'sponsor', string> = { merchant: 'Vendedor', sponsor: 'Patrocinador' };

export interface InternalNoticeParams {
  type: 'merchant' | 'sponsor';
  /** ⭐M-84 nombre o MARCA del lead (desde M-84 SÍ se persiste y es obligatorio ⇒ se muestra el real). ⛔ nunca `playerName`. */
  name?: string | null;
  /** ⭐M-84 teléfono MX del lead (obligatorio merchant/sponsor; «—» si faltara). Correo INTERNO al staff ⇒ puede llevarlo. */
  phone?: string | null;
  email: string;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  createdAt: Date;
  /** Enlace al panel «Card Show · Prospectos» (dominio propio; enlace libre por ser interno). */
  adminLink: string;
}

/** Aviso interno al confirmar vendedor/patrocinador (copy verbatim del dueño). */
export function renderInternalNotice(p: InternalNoticeParams): { subject: string; html: string; text: string } {
  const tipo = TIPO_LABEL[p.type];
  const nombre = (p.name ?? '').trim() || '—';
  const telefono = (p.phone ?? '').trim() || '—';
  const quien = (p.name ?? '').trim() || p.email;
  const fuente = `${p.utmSource ?? '—'}/${p.utmMedium ?? '—'}/${p.utmCampaign ?? '—'}`;
  const fecha = cdmxDateTime(p.createdAt);
  const subject = `[Card Show] Nuevo ${tipo.toLowerCase()}: ${quien}`;
  const cuerpo =
    `Nuevo registro en la landing del Card Show. Tipo: ${tipo} · Nombre: ${nombre} · Teléfono: ${telefono} · Correo: ${p.email} · ` +
    `Fuente: ${fuente} · Fecha: ${fecha} · Ver en el admin: ${p.adminLink}`;
  const html = mailShell({
    locale: 'es',
    title: subject,
    preheader: `Nuevo ${tipo.toLowerCase()} en la landing del Card Show.`,
    blocks: [proseRow(cuerpo)],
    footerWhy: 'Aviso interno del equipo TCG HUNT (landing del Card Show).',
    audience: 'staff',
  });
  return { subject, html, text: `${cuerpo}\n` };
}

export interface DailySummaryVisitor {
  name?: string | null; // los leads no persisten nombre ⇒ «—»
  email: string;
  utmSource?: string | null;
}

export interface DailySummaryParams {
  /** Fecha del resumen (se formatea a YYYY-MM-DD CDMX para el asunto). */
  date: Date;
  /** Visitantes NUEVOS (confirmados) del día. */
  nuevos: DailySummaryVisitor[];
  /** Total acumulado de visitantes confirmados a la fecha. */
  totalAcumulado: number;
}

/** Resumen diario de visitantes (interno). */
export function renderVisitorDailySummary(p: DailySummaryParams): { subject: string; html: string; text: string } {
  const fecha = cdmxDate(p.date);
  const n = p.nuevos.length;
  const subject = `[Card Show] Visitantes del ${fecha}: ${n} nuevos`;
  const encabezado = `Visitantes nuevos del ${fecha}: ${n}. Total acumulado de visitantes confirmados: ${p.totalAcumulado}.`;
  const listaLineas = p.nuevos.map((v) => `${(v.name ?? '').trim() || '—'} · ${v.email} · ${v.utmSource ?? '—'}`);
  const blocks = [proseRow(encabezado), ...(listaLineas.length ? listaLineas.map(monoRow) : [proseRow('Sin visitantes nuevos este día.')])];
  const html = mailShell({
    locale: 'es',
    title: subject,
    preheader: `${n} visitantes nuevos del Card Show el ${fecha}.`,
    blocks,
    footerWhy: 'Resumen diario interno del equipo TCG HUNT (landing del Card Show).',
    audience: 'staff',
  });
  const text = `${encabezado}\n\n${listaLineas.length ? listaLineas.join('\n') : 'Sin visitantes nuevos este día.'}\n`;
  return { subject, html, text };
}

// ───────────────────────────── ⭐M-84 Correo-resumen periódico (§CARDSHOW.15) ─────────────────────────────

/**
 * Conteos AGREGADOS de una ventana temporal. ⛔ 0 PII: solo cifras (nunca `name`/`phone`/`email`/`playerName`).
 */
export interface SummaryWindowCounts {
  leadsByType: Record<string, number>; // merchant/sponsor/visitor
  gameInterest: Record<string, number>; // juego de interés de visitantes
  raffleOptIns: number; // visitantes con raffleOptIn=true
  playersByGame: Record<string, number>;
  playersByDay: Record<string, number>; // sat/sun
  leadsTotal: number;
  playersTotal: number;
}

export interface LeadsSummaryParams {
  generatedAt: Date;
  today: SummaryWindowCounts;
  last7d: SummaryWindowCounts;
  total: SummaryWindowCounts;
  /** Enlace de descarga AUTENTICADO (detrás de sesión super_admin) al export de leads. ⛔ NO se adjunta CSV. */
  leadsCsvUrl: string;
  /** Enlace de descarga AUTENTICADO al export del torneo (contiene PII de posibles menores ⇒ nunca en el cuerpo). */
  playersCsvUrl: string;
}

/** Representa un objeto de conteos `{clave: n}` como `clave=a: 1 · clave=b: 2` (orden estable). */
function countsLine(label: string, counts: Record<string, number>): string {
  const keys = Object.keys(counts).sort();
  const body = keys.length ? keys.map((k) => `${k}: ${counts[k]}`).join(' · ') : '—';
  return `${label}: ${body}`;
}

function windowBlock(title: string, w: SummaryWindowCounts): string[] {
  return [
    `— ${title} —`,
    `Leads confirmados: ${w.leadsTotal}`,
    countsLine('  por tipo', w.leadsByType),
    countsLine('  interés de juego (visitantes)', w.gameInterest),
    `  opt-ins de rifa: ${w.raffleOptIns}`,
    `Preinscripciones confirmadas: ${w.playersTotal}`,
    countsLine('  por juego', w.playersByGame),
    countsLine('  por día', w.playersByDay),
  ];
}

/**
 * ⭐M-84 (§CARDSHOW.15, ARCHITECTURE §4.CARDSHOW.q) — Resumen periódico INTERNO: SOLO conteos + enlaces de
 * descarga autenticados. ⛔ 0 PII en el cuerpo (ni `name`/`phone`/`email`/`playerName`/`playerId`) — el CSV de
 * players contiene nombres de posibles MENORES, que §CARDSHOW.12 prohíbe enviar a terceros: por eso ⛔ no se
 * adjunta y la PII solo se materializa tras autenticarse. Solo filas CONFIRMADAS (⛔ sin PENDING), sin IP.
 */
export function renderLeadsSummary(p: LeadsSummaryParams): { subject: string; html: string; text: string } {
  const fecha = cdmxDate(p.generatedAt);
  const subject = `[Card Show] Resumen ${fecha}: ${p.today.leadsTotal} leads + ${p.today.playersTotal} preinscritos hoy`;
  const lineas = [
    ...windowBlock('Hoy', p.today),
    '',
    ...windowBlock('Últimos 7 días', p.last7d),
    '',
    ...windowBlock('Total acumulado', p.total),
    '',
    `Descargar CSV de leads (requiere sesión): ${p.leadsCsvUrl}`,
    `Descargar CSV del torneo (requiere sesión): ${p.playersCsvUrl}`,
  ];
  const blocks = [proseRow('Resumen del Card Show (solo confirmados). Los datos personales viven tras tu sesión del panel: descárgalos con los enlaces de abajo.'), ...lineas.map((l) => (l === '' ? proseRow(' ') : monoRow(l)))];
  const html = mailShell({
    locale: 'es',
    title: subject,
    preheader: `Resumen del Card Show al ${fecha} (solo conteos; PII tras autenticación).`,
    blocks,
    footerWhy: 'Resumen periódico interno del equipo TCG HUNT (landing del Card Show).',
    audience: 'staff',
  });
  const text = `${lineas.join('\n')}\n`;
  return { subject, html, text };
}

/** §CARDSHOW-BOLETOS §7 — alerta interna: en la puerta se leyó un boleto sin día (una fila que no debería existir). Sin PII. */
export function renderTicketWithoutDayAlert(ticketId: string, orderNumber: string): { subject: string; html: string; text: string } {
  const subject = `[Card Show] Boleto sin día en la puerta (${orderNumber})`;
  const prose = 'Se leyó en la puerta un boleto sin día asignado. La pantalla dijo «No reconocido» y no registró nada. Revísalo en la compra.';
  const lineas = [`Compra: ${orderNumber}`, `Boleto: ${ticketId}`];
  const html = mailShell({
    locale: 'es',
    title: subject,
    preheader: prose,
    blocks: [proseRow(prose), ...lineas.map(monoRow)],
    footerWhy: 'Alerta interna del equipo TCG HUNT (puerta del Card Show).',
  });
  return { subject, html, text: `${prose}\n${lineas.join('\n')}\n` };
}

export interface BackupListParams {
  dayId: string;
  date: string;
  eventName: string;
  rows: { attendee: string; number: string; kind: 'day' | 'pass'; isMinor: boolean }[];
}

/** §11.7: lo más que pesa cada correo de la lista (HTML + texto); arriba de ~102 KB Gmail lo recorta. */
export const BACKUP_LIST_MAX_BYTES = 90_000;

type Mail = { subject: string; html: string; text: string };

/** §CARDSHOW-PUERTA §2.3 — lista de respaldo del día: nombre abreviado, número de compra y tipo. ⛔ Nunca apellido, correo ni celular. */
function renderBackupList(p: BackupListParams, rows: BackupListParams['rows'], part: string): Mail {
  const subject = `[Card Show] Lista de respaldo ${p.date} — ${p.eventName}${part ? ` (${part})` : ''}`;
  const notice = 'Lo vendido después de este correo no aparece.';
  const prose = `Para la puerta si no hay internet. ${p.eventName}, ${p.date}: ${p.rows.length} en la lista.${part ? ` Parte ${part}.` : ''}`;
  const lineas = rows.length
    ? rows.map((r) => [r.attendee, r.number, r.kind === 'pass' ? 'Pase' : 'Boleto', ...(r.isMinor ? ['menor'] : [])].join(' · '))
    : ['Sin boletos ni pases por ahora.'];
  const html = mailShell({
    locale: 'es',
    title: subject,
    preheader: notice,
    blocks: [proseRow(prose), proseRow(notice), ...lineas.map(monoRow)],
    footerWhy: 'Lista interna del equipo TCG HUNT (puerta del Card Show).',
  });
  return { subject, html, text: `${[prose, notice, '', ...lineas].join('\n')}\n` };
}

/** §11.7: un correo si cabe; si no, los menos posibles «1 de N», cada fila en una sola parte y en el mismo orden. */
export function renderBackupListParts(p: BackupListParams): Mail[] {
  const fits = (m: Mail): boolean => Buffer.byteLength(m.html) + Buffer.byteLength(m.text) < BACKUP_LIST_MAX_BYTES;
  const whole = renderBackupList(p, p.rows, '');
  if (fits(whole)) return [whole];
  const bytes = Buffer.byteLength(whole.html) + Buffer.byteLength(whole.text);
  for (let count = Math.ceil(bytes / BACKUP_LIST_MAX_BYTES); ; count++) {
    const perPart = Math.ceil(p.rows.length / count);
    const parts = Array.from({ length: count }, (_, i) => renderBackupList(p, p.rows.slice(i * perPart, (i + 1) * perPart), `${i + 1} de ${count}`));
    if (parts.every(fits) || perPart === 1) return parts;
  }
}

export interface CashCutParams {
  cutId: string;
  date: string;
  eventName: string;
  seq: number;
  expectedCents: number;
  countedCents: number;
  diffCents: number;
  closedByName: string;
  note: string | null;
  /** §11.4: el efectivo de ese corte por etiqueta de aparato (`null` = sin etiqueta). Ayuda a cuadrar; no autentica. */
  byDevice: { label: string | null; cents: number; orders: number }[];
}

export interface CashCutOpenParams {
  dayId: string;
  date: string;
  eventName: string;
  expectedCents: number;
  cashOrders: number;
}

const pesos = (cents: number): string => `$${(Math.abs(cents) / 100).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function cashMail(subject: string, lines: string[]): { subject: string; html: string; text: string } {
  const html = mailShell({ locale: 'es', title: subject, preheader: lines[0], blocks: lines.map(proseRow), footerWhy: 'Aviso interno del equipo TCG HUNT (caja de la puerta del Card Show).' });
  return { subject, html, text: `${lines.join('\n')}\n` };
}

/** §CARDSHOW-PUERTA §3.1 — el corte que se acaba de cerrar. ⛔ Sin datos de clientes. */
export function renderCashCut(p: CashCutParams): { subject: string; html: string; text: string } {
  const balance = p.diffCents === 0 ? 'Cuadra' : p.diffCents < 0 ? `Faltan ${pesos(p.diffCents)}` : `Sobran ${pesos(p.diffCents)}`;
  return cashMail(`[Card Show] Corte de caja ${p.date} #${p.seq} — ${p.eventName}`, [
    `${p.eventName}, ${p.date}. Corte ${p.seq}, cerrado por ${p.closedByName}.`,
    `Debía haber ${pesos(p.expectedCents)}. Contado ${pesos(p.countedCents)}. ${balance}.`,
    ...(p.note ? [`Nota: ${p.note}`] : []),
    ...p.byDevice.map((d) => `${d.label ?? 'Sin etiqueta'}: ${pesos(d.cents)} en ${d.orders} ${d.orders === 1 ? 'cobro' : 'cobros'}.`),
  ]);
}

/** §CARDSHOW-PUERTA §3.1 — 2 h después del cierre queda efectivo sin cortar. */
export function renderCashCutOpen(p: CashCutOpenParams): { subject: string; html: string; text: string } {
  return cashMail(`[Card Show] Corte sin cerrar ${p.date} — ${p.eventName}`, [
    `${p.eventName}, ${p.date}: corte sin cerrar.`,
    `Debía haber ${pesos(p.expectedCents)} en efectivo de ${p.cashOrders} cobros. Ciérralo desde el enlace del mostrador.`,
  ]);
}
