import { ctaRows, headingRow, mailShell, proseRow, smallLinkRow, spacerRow } from '../../buylist/mail-shell';

/**
 * card-show-notice.templates.ts — §CARDSHOW-EVENTOS entrega 2 (§H «Avisos del próximo evento»). Correo de ANUNCIO: fecha, sede y un
 * enlace a la página del evento. ⛔ Sin precios (ni propios ni de terceros), sin «IVA», «gratis» ni «confirma tu correo». Cada correo
 * lleva la baja de un clic: cabeceras `List-Unsubscribe` + `List-Unsubscribe-Post` (RFC 8058) y un enlace visible en el cuerpo.
 */
export interface AnnounceNoticeParams {
  to: string;
  eventName: string;
  /** Fechas ya formateadas («sábado 20 de febrero de 2027»). */
  dates: string[];
  venue: string;
  /** ¿La venta ya está abierta? Si no: «La venta abre pronto». */
  salesOpen: boolean;
  eventUrl: string;
  /** Enlace visible del cuerpo: página del front `{FRONT}/card-show/avisos/baja?t=` (botón; un escáner de enlaces nunca da de baja). */
  unsubscribeUrl: string;
  /** Cabeceras RFC 8058: POST de la API `{API}/card-show/notices/unsubscribe?t=` (el GET no tiene efecto). */
  listUnsubscribeUrl: string;
  /** Clave de idempotencia del envío (evento, contacto): un reintento tras timeout del proveedor no duplica el correo. */
  idempotencyKey?: string;
}

const FOOTER_WHY = 'Recibes este correo porque pediste que te avisáramos de los próximos Card Show de TCG HUNT (o porque participaste en uno).';

export function renderAnnounceNotice(p: AnnounceNoticeParams): { to: string; subject: string; html: string; text: string; headers: Record<string, string> } {
  const subject = `Ya hay fecha: ${p.eventName}`;
  const when = p.dates.join(' · ');
  const lines = [`Ya está anunciado el próximo Card Show: ${p.eventName}.`, `Cuándo: ${when}`, `Dónde: ${p.venue}`, p.salesOpen ? 'Los boletos ya están a la venta.' : 'La venta abre pronto.'];
  const unsubLabel = 'Darme de baja de estos avisos';
  return {
    to: p.to,
    subject,
    html: mailShell({
      locale: 'es',
      title: subject,
      preheader: `${p.eventName} · ${when}`.slice(0, 90),
      blocks: [headingRow('Ya hay fecha para el próximo Card Show'), ...lines.map(proseRow), spacerRow(8), ctaRows(p.eventUrl, 'Ver el evento', 'accent'), spacerRow(16), smallLinkRow(p.unsubscribeUrl, unsubLabel)],
      footerWhy: FOOTER_WHY,
    }),
    text: `${lines.join('\n\n')}\n\nVer el evento: ${p.eventUrl}\n\n${unsubLabel}: ${p.unsubscribeUrl}\n`,
    headers: { 'List-Unsubscribe': `<${p.listUnsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}
