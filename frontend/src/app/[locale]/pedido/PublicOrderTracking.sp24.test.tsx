import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import es from '../../../../messages/es.json';
import en from '../../../../messages/en.json';
import type { GuestOrderTrackingDTO } from '@/types/contract';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

import { PublicOrderTracking } from './PublicOrderTracking';

/** SPEI-PANTALLA SP-24: `/pedido` sin pagar nunca dice que está pagado ni deja `track.supportNote`. Literales del contrato. */
const NOTE = {
  es: {
    waiting: 'Tu pago aún no está registrado. Si ya transferiste el total, no pagues otra vez: te avisaremos por correo. Si no, usa los datos de abajo antes de que venza el plazo.',
    waitingNoBlock: 'Tu pago aún no está registrado. Si ya transferiste el total, no pagues otra vez: te avisaremos por correo. Si no, los datos están en el correo "Transferencia pendiente".',
    partial: 'Recibimos solo una parte: tu pedido aún no está pagado. Transfiere solo lo que falta antes de que venza el plazo.',
    partialNoBlock: 'Recibimos solo una parte: tu pedido aún no está pagado. Abre de nuevo el enlace de tu correo en unos minutos para ver cuánto falta.',
    lapsed: 'Si ya transferiste, revisaremos tu pago; para dudas, escríbenos con tu número de pedido.',
    cancelled: es.track.speiExpiredNote,
    pending: 'Tu pago aún no está registrado. Para dudas, escríbenos con tu número de pedido.',
    title: 'TOTAL DEL PEDIDO',
    paidTitle: 'TOTAL PAGADO',
    totalDue: 'Total a pagar',
  },
  en: {
    waiting: 'Your payment has not been recorded yet. If you already sent the full amount, do not pay again: we will email you. If not, use the details below before the deadline.',
    waitingNoBlock: 'Your payment has not been recorded yet. If you already sent the full amount, do not pay again: we will email you. If not, the details are in the "Pending transfer" email.',
    partial: 'We received only part of it: your order is not paid yet. Send only the remaining amount before the deadline.',
    partialNoBlock: 'We received only part of it: your order is not paid yet. Open the link in your email again in a few minutes to see the remaining amount.',
    lapsed: 'If you already sent it, we will review your payment; for questions, contact us with your order number.',
    cancelled: en.track.speiExpiredNote,
    pending: 'Your payment has not been recorded yet. For questions, contact us with your order number.',
    title: 'ORDER TOTAL',
    paidTitle: 'TOTAL PAID',
    totalDue: 'Total due',
  },
} as const;

const BASE: GuestOrderTrackingDTO = {
  orderNumber: 'TCG-000321',
  status: 'pendiente_pago',
  placedAt: '2026-12-11T18:20:00.000Z',
  emailMasked: 'j***@***.com',
  items: [],
  breakdown: {
    subtotalCents: 100_000, shippingFeeCents: 0, ivaCents: 0, ivaRatePct: 16, processingFeeCents: 4_500,
    totalCents: 104_500, currency: 'MXN', priceConvention: 'IVA_INCLUSIVE', ivaIncluded: true,
  } as GuestOrderTrackingDTO['breakdown'],
  shipping: { city: 'Guadalajara', state: 'Jalisco', postalCodeMasked: '', recipientNameMasked: '' },
  claim: { available: false },
  support: { evidenceContact: 'e@ejemplo.test', disputeWindowDays: 7 },
  tokenExpiresAt: new Date(Date.now() + 90 * 24 * 60 * 60_000).toISOString(),
  paymentMethod: 'spei',
  paymentExpiresAt: '2999-01-01T18:00:00.000Z',
  payment: {
    kind: 'spei', clabe: '646180000000000008', bankName: 'STP', reference: '0000321',
    amountCents: 104_500, amountRemainingCents: 104_500, expiresAt: '2999-01-01T18:00:00.000Z',
  },
};
const PAST = '2020-01-01T00:00:00.000Z';
const CASES: [string, Partial<GuestOrderTrackingDTO>, keyof (typeof NOTE)['es']][] = [
  ['esperando', {}, 'waiting'],
  ['esperando sin datos', { payment: undefined }, 'waitingNoBlock'],
  ['parcial', { speiReceivedCents: 50_000 }, 'partial'],
  ['parcial sin datos', { speiReceivedCents: 50_000, payment: undefined }, 'partialNoBlock'],
  ['vencido aún pendiente', { paymentExpiresAt: PAST }, 'lapsed'],
  ['cancelado por plazo', { status: 'cancelado', paymentExpiresAt: PAST, payment: undefined }, 'cancelled'],
  ['pendiente sin spei', { paymentMethod: 'card', paymentExpiresAt: undefined, payment: undefined }, 'pending'],
];

function show(over: Partial<GuestOrderTrackingDTO>, locale: 'es' | 'en') {
  return renderWithProviders(
    <PublicOrderTracking data={{ ...BASE, ...over }} updatedAt={new Date()} isRefreshing={false} onRefresh={vi.fn()} onResendLink={vi.fn()} />,
    locale,
  );
}

describe.each(['es', 'en'] as const)('SP-24 · /pedido sin pagar (%s)', (locale) => {
  const m = NOTE[locale];
  const track = (locale === 'es' ? es : en).track;

  it.each(CASES)('%s', (_name, over, key) => {
    const { container } = show(over, locale);
    expect(screen.getByText(m[key], { exact: true })).toBeInTheDocument();
    const text = container.textContent!;
    expect(text).not.toContain(track.supportNote);
    expect(text).not.toContain(m.paidTitle);
    // Sin renglón «Pago» (el bloque de instrucciones lleva su propio rótulo «Transferencia SPEI»).
    expect(screen.queryByRole('heading', { level: 2, name: track.paymentLabel })).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: m.title })).toBeInTheDocument();
    const noDue = key === 'lapsed' || key === 'cancelled';
    expect(screen.queryByText(m.totalDue) === null).toBe(noDue);
    expect(screen.queryByText('Total', { exact: true }) !== null).toBe(noDue);
  });

  it('pagado: sin cambio', () => {
    const { container } = show({ status: 'pagado', paidAt: '2026-12-11T20:00:00.000Z', payment: undefined }, locale);
    expect(screen.getByRole('heading', { level: 2, name: m.paidTitle })).toBeInTheDocument();
    expect(screen.getByText(track.paidWithSpei)).toBeInTheDocument();
    expect(screen.getByText(m.totalDue)).toBeInTheDocument();
    for (const k of ['waiting', 'waitingNoBlock', 'partial', 'lapsed', 'pending'] as const) expect(container.textContent).not.toContain(m[k]);
  });
});
