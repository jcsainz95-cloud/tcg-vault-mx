/**
 * §CARDSHOW-BOLETOS §5 «Sin venta» (CSB-40) y enmienda 4-bis: el texto sale del MOTIVO del servidor (`entry.reason`,
 * `pass.reason`), no de `left`. Sin motivo, ventana cerrada o `switchOff` nunca dicen «abre pronto».
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { parseCardShowPage } from '@/lib/api/card-show-page';
import { RAW_EVENT, RAW_ON_SALE_SOON, RAW_PASS } from '@/lib/api/card-show-page.fixtures';
import { cardShowEventJsonLd } from './event-jsonld';
import { PublicPage } from './PublicPage';

vi.mock('next/link', () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
afterEach(cleanup);

const SOON = 'La venta abre pronto';
const OFF = 'La venta en línea no está disponible por ahora';
const show = (entry: object, pass: unknown = null, event: object = {}, now = new Date('2027-01-20T12:00:00Z')) =>
  render(
    <PublicPage
      page={parseCardShowPage({ ...RAW_ON_SALE_SOON, event: { ...RAW_EVENT, tournaments: [], ...event, entry: { name: 'Entrada general', priceCents: 6000, left: null, ...entry } }, pass })}
      now={now}
    />,
  );
const part = (c: HTMLElement, id: string) => (c.querySelector(id) as HTMLElement).textContent ?? '';

describe('boleto del día: el texto sigue a `entry.reason`', () => {
  it.each([
    ['notOpenYet', SOON],
    ['noDates', SOON],
    ['noPrice', SOON],
    ['closed', 'La venta ya cerró'],
    ['ended', 'La venta ya cerró'],
    ['soldOut', 'Agotado'],
    ['switchOff', OFF],
    ['cancelled', OFF],
    ['noEdition', OFF],
    [undefined, OFF],
  ])('%s ⇒ «%s», sin botón', (reason, text) => {
    const { container, queryByRole } = show({ reason });
    expect(part(container, '#entradas')).toContain(text);
    if (text !== SOON) expect(container.textContent).not.toContain('abre pronto');
    expect(queryByRole('link', { name: /Comprar/ })).toBeNull();
  });

  it('`left` 0 manda «Agotado» aunque no venga motivo; con la venta abierta y sin lugar no hay botón', () => {
    expect(part(show({ left: 0 }).container, '#entradas')).toContain('Agotado');
    cleanup();
    const { queryByRole } = show({ left: 0 }, null, { onSale: true });
    expect(queryByRole('link', { name: 'Comprar entradas' })).toBeNull();
  });
});

describe('Pase anual: el texto sigue a `pass.reason`', () => {
  it.each([
    ['notOpenYet', SOON],
    ['noDates', SOON],
    ['closed', 'La venta del pase ya cerró'],
    ['soldOut', 'Agotado'],
    ['switchOff', OFF],
    ['noEdition', OFF],
    [null, OFF],
  ])('%s ⇒ «%s»', (reason, text) => {
    const { container } = show({ reason: 'notOpenYet' }, { ...RAW_PASS, reason });
    expect(part(container, '#pase')).toContain(text);
    if (text !== SOON) expect(part(container, '#pase')).not.toContain('abre pronto');
  });

  it('4-bis: primera edición cancelada (`noEdition`) no dice ni «abre pronto» ni «ya cerró», tampoco por fecha', () => {
    const { container } = show({ reason: 'notOpenYet' }, { ...RAW_PASS, reason: 'noEdition', lastSaleDay: '2027-01-19' });
    expect(part(container, '#pase')).toContain(OFF);
    expect(part(container, '#pase')).not.toMatch(/abre pronto|ya cerró/);
  });

  it('con el pase a la venta hay botón propio, aunque los días no se vendan', () => {
    const { container } = show({ reason: 'soldOut', left: 0 }, { ...RAW_PASS, selling: true, reason: undefined });
    expect((container.querySelector('#pase a') as HTMLAnchorElement).getAttribute('href')).toBe('/card-show/comprar?pase');
  });
});

describe('CSB-78 `pending`: «Sin lugares por ahora», nunca «Agotado»', () => {
  const NOW = 'Sin lugares por ahora';
  it.each([true, false])('boleto del día y pase, venta abierta=%s: sin botón', (onSale) => {
    const { container, queryByRole } = show(
      { left: 0, pending: true, reason: onSale ? undefined : 'soldOut' },
      { ...RAW_PASS, selling: false, reason: 'soldOut', left: 0, pending: true },
      { onSale },
    );
    expect(part(container, '#entradas')).toContain(NOW);
    expect(part(container, '#pase')).toContain(NOW);
    expect(container.textContent).not.toContain('Agotado');
    expect(queryByRole('link', { name: /Comprar/ })).toBeNull();
  });

  it('los datos para buscadores tampoco dicen «agotado» con `pending`', () => {
    const ld = (pending: boolean) => {
      const raw = { ...RAW_ON_SALE_SOON, stage: 'on_sale', event: { ...RAW_EVENT, onSale: true, entry: { name: 'Entrada general', priceCents: 6000, left: 0, pending } } };
      return (cardShowEventJsonLd(parseCardShowPage(raw)) as { offers: { availability: string } }).offers.availability;
    };
    expect(ld(true)).toBe('https://schema.org/LimitedAvailability');
    expect(ld(false)).toBe('https://schema.org/SoldOut');
  });

  it('`pending:false` con 0 lugares sigue siendo «Agotado»', () => {
    const { container } = show({ left: 0, pending: false }, { ...RAW_PASS, left: 0, pending: false });
    expect(part(container, '#entradas')).toContain('Agotado');
    expect(part(container, '#pase')).toContain('Agotado');
    expect(container.textContent).not.toContain(NOW);
  });
});
