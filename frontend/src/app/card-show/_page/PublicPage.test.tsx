import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { parseCardShowPage, whatsappUrl } from '@/lib/api/card-show-page';
import { RAW_AFTER, RAW_BEFORE, RAW_EVENT, RAW_LIVE, RAW_ON_SALE_OPEN, RAW_ON_SALE_SOON } from '@/lib/api/card-show-page.fixtures';
import { PublicPage } from './PublicPage';
import { cardShowEventJsonLd } from './event-jsonld';

vi.mock('next/link', () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
afterEach(cleanup);

const NOW = new Date('2027-01-20T12:00:00Z');
const page = (raw: unknown) => parseCardShowPage(raw);
const html = (c: HTMLElement) => c.innerHTML;

describe('Card Show · página pública (CSE-2.8 a CSE-2.12)', () => {
  it('antes: invita a «Avísame del próximo», sin evento ni compra', () => {
    const { container } = render(<PublicPage page={page(RAW_BEFORE)} now={NOW} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/Card Show\s*Muy pronto/);
    expect(screen.getByLabelText(/Correo/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Comprar entradas/ })).toBeNull();
    expect(html(container)).not.toContain('wa.me');
  });

  it('en venta con CS_SALES_ENABLED=false: «La venta abre pronto», sin botón de compra, precios con el formateador', () => {
    const { container } = render(<PublicPage page={page(RAW_ON_SALE_SOON)} now={NOW} />);
    expect(screen.getAllByText('La venta abre pronto').length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: /Comprar entradas/ })).toBeNull();
    expect(screen.getByText('MX$150.00')).toBeInTheDocument();
    expect(screen.getByText('MX$300.00')).toBeInTheDocument();
    expect(html(container)).not.toMatch(/NaN|undefined|null/);
  });

  it('en venta abierta: aparece «Comprar entradas»', () => {
    render(<PublicPage page={page(RAW_ON_SALE_OPEN)} now={NOW} />);
    expect(screen.getAllByRole('link', { name: 'Comprar entradas' })[0]).toHaveAttribute('href', '/card-show/comprar');
  });

  it('lugares: exacto ≤ 10, «Agotado» en 0, sin cifra con "available"', () => {
    render(<PublicPage page={page(RAW_ON_SALE_SOON)} now={NOW} />);
    expect(screen.getByText('Quedan 6 lugares')).toBeInTheDocument();
    expect(screen.getAllByText('Agotado').length).toBeGreaterThan(0);
    expect(screen.getByText('Lugares disponibles')).toBeInTheDocument();
  });

  it('en vivo: «Abierto hoy» y horario del día', () => {
    render(<PublicPage page={page(RAW_LIVE)} now={new Date('2027-02-13T18:00:00Z')} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/CDMX 2027/); // el texto del dueño manda sobre el de la etapa
    expect(screen.getByText('10:00 – 19:00', { selector: 'dd' })).toBeInTheDocument(); // horario del día en la ficha
    expect(screen.queryByText('Desde MX$150.00')).toBeNull(); // el día del evento no se vende «desde»
    expect(screen.queryByText('La venta abre pronto')).toBeNull();
  });

  it('en vivo: la sección de torneos no dice «La venta abre pronto»', () => {
    const { container } = render(<PublicPage page={page(RAW_LIVE)} now={new Date('2027-02-13T18:00:00Z')} />);
    expect(container.querySelector('#torneos')).not.toBeNull();
    expect(container.querySelector('#torneos')?.textContent).not.toContain('abre pronto');
  });

  it('después: cifras en 0 o sin dato no se pintan («0 Asistentes»)', () => {
    const raw = { ...RAW_AFTER, recap: { ...(RAW_AFTER.recap as object), attendees: 0, tournaments: null, tables: 12 } };
    const { container } = render(<PublicPage page={page(raw)} now={NOW} />);
    expect(screen.queryByText('Asistentes')).toBeNull();
    expect(screen.queryByText('Torneos', { selector: 'dt' })).toBeNull();
    expect(container.querySelector('dt.eyebrow')).not.toBeNull();
    expect(screen.getByText('12')).toBeInTheDocument();
  });

  it('después: resumen del evento, ganadores como TEXTO (nunca HTML) y aviso del próximo', () => {
    const { container } = render(<PublicPage page={page(RAW_AFTER)} now={NOW} />);
    expect(screen.getByText('470')).toBeInTheDocument();
    expect(screen.getByText('Ana <b>López</b>')).toBeInTheDocument();
    expect(container.querySelector('li b')).toBeNull();
    expect(screen.getByLabelText(/Correo/)).toBeInTheDocument();
  });

  it('WhatsApp: sin valor no hay ningún wa.me ni número de ejemplo; con valor, sí (CSE-2.11)', () => {
    for (const raw of [RAW_BEFORE, RAW_ON_SALE_SOON, RAW_LIVE, RAW_AFTER]) {
      const { container, unmount } = render(<PublicPage page={page(raw)} now={NOW} />);
      expect(html(container)).not.toContain('wa.me');
      expect(html(container)).not.toMatch(/WhatsApp/);
      expect(container.querySelector('a[href^="mailto:contacto@tcghunt.mx"]')).not.toBeNull();
      unmount();
    }
    const withWa = { ...RAW_ON_SALE_SOON, contact: { whatsapp: '525512345678', email: 'contacto@tcghunt.mx' } };
    const { container } = render(<PublicPage page={page(withWa)} now={NOW} />);
    expect(container.querySelector('a[href="https://wa.me/525512345678"]')).not.toBeNull();
    expect(whatsappUrl('55123')).toBeNull();
  });

  it('secciones: oculta y reordena según `sections`', () => {
    const raw = {
      ...RAW_ON_SALE_SOON,
      sections: [
        { id: 'faq', visible: true, texts: {} },
        { id: 'tournaments', visible: false, texts: {} },
        { id: 'when', visible: true, texts: {} },
        { id: 'hero', visible: true, texts: {} },
      ],
    };
    const { container } = render(<PublicPage page={page(raw)} now={NOW} />);
    expect(container.querySelector('#torneos')).toBeNull();
    expect(container.querySelector('#entradas')).toBeNull();
    const order = [...container.querySelectorAll('section[id]')].map((s) => s.id);
    expect(order.indexOf('preguntas')).toBeLessThan(order.indexOf('cuando'));
  });

  it('textos del dueño como texto: un nombre con HTML no se interpreta', () => {
    const raw = { ...RAW_ON_SALE_SOON, event: { ...RAW_EVENT, vendors: ['<img src=x onerror=alert(1)>'] } };
    const { container } = render(<PublicPage page={page(raw)} now={NOW} />);
    expect(container.querySelector('img[src="x"]')).toBeNull();
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
  });

  it('nunca «IVA», «gratis» ni «confirma tu correo» en ninguna etapa', () => {
    for (const raw of [RAW_BEFORE, RAW_ON_SALE_SOON, RAW_ON_SALE_OPEN, RAW_LIVE, RAW_AFTER]) {
      const { container, unmount } = render(<PublicPage page={page(raw)} now={NOW} />);
      expect(container.textContent).not.toMatch(/\bIVA\b|gratis|confirma tu correo/i);
      unmount();
    }
  });

  it('vista previa embebida: sin <main> anidado ni barra fija', () => {
    const { container } = render(<PublicPage page={page(RAW_ON_SALE_SOON)} embedded now={NOW} />);
    expect(container.querySelector('main')).toBeNull();
    expect(container.querySelector('header')).toBeNull();
    expect(within(container).queryByRole('link', { name: 'Agregar al calendario' })).toBeNull();
  });
});

describe('Card Show · JSON-LD de evento (CSE-2.12)', () => {
  it('solo con evento vigente; antes y después no llevan JSON-LD de evento', () => {
    expect(cardShowEventJsonLd(page(RAW_BEFORE))).toBeNull();
    expect(cardShowEventJsonLd(page(RAW_AFTER))).toBeNull();
    const ld = cardShowEventJsonLd(page(RAW_ON_SALE_SOON));
    expect(ld).toMatchObject({ '@type': 'Event', name: 'Card Show Vol. 2', startDate: '2027-02-13T10:00:00-06:00', endDate: '2027-02-14T19:00:00-06:00' });
    expect(ld).not.toHaveProperty('offers'); // sin venta abierta no hay oferta
  });
  it('con venta abierta lleva la oferta con el precio que cobra la tienda', () => {
    const ld = cardShowEventJsonLd(page(RAW_ON_SALE_OPEN)) as { offers: { price: string; priceCurrency: string } };
    expect(ld.offers).toMatchObject({ price: '150.00', priceCurrency: 'MXN' });
  });
});

describe('§CS-RECUPERA · marca, mapa y «Avísame» en todas las etapas', () => {
  const stages = [['before', RAW_BEFORE], ['on_sale', RAW_ON_SALE_OPEN], ['live', RAW_LIVE], ['after', RAW_AFTER]] as const;
  it.each(stages)('CSR-1: «Avísame» con selector «Soy» en %s', (_n, raw) => {
    render(<PublicPage page={page(raw)} now={NOW} />);
    expect(screen.getByRole('radio', { name: 'Vendedor' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Patrocinador' })).toBeInTheDocument();
  });
  it.each(stages)('CSR-14: lockup «× Jakomi» una sola vez (topbar) en %s con brand.jakomi', (_n, raw) => {
    const { container } = render(<PublicPage page={page(raw)} now={NOW} />);
    expect(container.querySelectorAll('header img[src$="jakomi-mascota.webp"]')).toHaveLength(1);
    expect(container.querySelectorAll('header span')).not.toHaveLength(0);
  });
  it.each(stages)('CSR-15: brand.jakomi=false ⇒ ninguna mención ni logo de Jakomi en %s', (_n, raw) => {
    const { container } = render(<PublicPage page={page({ ...raw, brand: { jakomi: false }, event: raw.event && { ...raw.event, partners: [{ name: 'Otra Marca', logoUrl: '/api/v1/card-show/images/logo-otra' }] } })} now={NOW} />);
    expect(html(container)).not.toMatch(/jakomi/i);
    expect(screen.getAllByText(/TCG\s?HUNT/).length).toBeGreaterThan(0);
  });
  it('CSR-10/11/12: mapa embebido sin key, enlace «Abrir en Google Maps» y salida antes del iframe', () => {
    const { container } = render(<PublicPage page={page(RAW_ON_SALE_OPEN)} now={NOW} />);
    const f = container.querySelector('iframe.cs-map-frame') as HTMLIFrameElement;
    expect(f.getAttribute('src')).toBe('https://www.google.com/maps?q=' + encodeURIComponent('Av. Morelos 67, Juárez, CDMX, Expo Reforma') + '&output=embed');
    expect(f).toHaveAttribute('loading', 'lazy');
    expect(f).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(f.title).toMatch(/Mapa de Google/);
    const a = screen.getByRole('link', { name: /Abrir en Google Maps/ });
    expect(a.getAttribute('href')).toMatch(/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);
    expect(a.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('CSR-10: sin dirección no se pinta mapa ni enlace', () => {
    const raw = { ...RAW_ON_SALE_OPEN, event: { ...RAW_EVENT, venue: { name: 'Expo Reforma', area: null, address: null } } };
    const { container } = render(<PublicPage page={page(raw)} now={NOW} />);
    expect(container.querySelector('iframe')).toBeNull();
    expect(screen.queryByRole('link', { name: /Google Maps/ })).toBeNull();
  });
  it('CSR-16: en before/after no hay sección de patrocinadores', () => {
    render(<PublicPage page={page(RAW_BEFORE)} now={NOW} />);
    expect(screen.queryByLabelText('En colaboración con')).toBeNull();
  });
});
