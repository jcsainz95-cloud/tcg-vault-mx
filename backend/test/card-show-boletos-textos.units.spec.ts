/**
 * card-show-boletos-textos.units.spec.ts — §CARDSHOW-BOLETOS §3/§6: lo que dicen los correos de dinero. La devolución se
 * promete SOLO con el texto aceptado en la compra (las tres reglas del pase), los montos salen de centavos enteros y un nombre
 * no inyecta marcado en el HTML.
 */
import { formatMxn, passTerms, renderTicketMail } from '../src/modules/card-show/eventos/card-show-ticket.templates';
import { shortName, ticketState } from '../src/modules/card-show/eventos/card-show-tickets.service';

describe('§CARDSHOW-BOLETOS — textos de los correos', () => {
  it('montos desde centavos, sin redondeos', () => {
    expect([formatMxn(5000), formatMxn(105), formatMxn(123456789)]).toEqual(['MX$50.00', 'MX$1.05', 'MX$1,234,567.89']);
  });

  it('el pase repite el texto que se aceptó, según su regla congelada', () => {
    const head = 'Sin devoluciones. Si una edición se cancela o no se realiza y te deja sin fecha para una de tus entradas, ';
    expect(passTerms('share', 5000)).toBe(`${head}te devolvemos MX$50.00 por esa entrada.`);
    expect(passTerms('all', 5000)).toBe(`${head}te devolvemos lo que no se te haya devuelto del pase y deja de valer.`);
    expect(passTerms('none', 5000)).toBe('Sin devoluciones, aunque una edición se cancele o no se realice.');
  });

  it('nombre abreviado por el servidor y estado cerrado', () => {
    expect([shortName('Ana María', 'ledesma ruiz'), shortName('Ana', 'Ñandú'), shortName('Ana', ' ')]).toEqual(['Ana María L.', 'Ana Ñ.', 'Ana']);
    expect([ticketState('valid', 'paid', false), ticketState('valid', 'paid', true), ticketState('valid', 'pending', false)]).toEqual(['paid', 'void', 'void']);
  });

  it('un nombre o una sede con marcado llegan escapados al HTML; el asunto no lleva la liga', () => {
    const mail = renderTicketMail({
      number: 'CS-000001',
      totalCents: 6000,
      kind: 'day',
      ordersUrl: 'https://tcghunt.mx/card-show/boletos?o=x#t=secreto',
      qrs: [{ attendee: '<img src=x>', detail: 'día' }],
      event: { name: 'Evento', venueName: '<script>alert(1)</script>' },
      terms: ['Sin devoluciones, salvo que el evento se cancele.'],
    });
    expect(mail.html).not.toContain('<img src=x>');
    expect(mail.html).not.toContain('<script>');
    expect(mail.subject).toBe('Card Show: tus boletos (compra CS-000001)');
  });

  it('CSB-54: boletos del día y Pase anual, con o sin QR legible, dicen en HTML y en texto cómo entrar sin QR, tras la explicación del QR', () => {
    const phrase = 'Si tu QR no se lee en la puerta, di tu nombre o tu número de compra.';
    for (const kind of ['day', 'pass'] as const) {
      const mail = renderTicketMail({ number: 'CS-000002', totalCents: 6000, kind, ordersUrl: 'https://tcghunt.mx/x', qrs: [{ attendee: 'Ana', detail: 'día' }], terms: ['t'] });
      for (const body of [mail.text, mail.html]) expect(body).toContain(`así que no lo publiques. ${phrase}`);
    }
  });
});
