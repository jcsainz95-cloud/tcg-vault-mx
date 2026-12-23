import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type { GuestOrderTrackingDTO } from '@/types/contract';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { PublicOrderTracking } from './PublicOrderTracking';

/** §SPEI B.3 / §LAK A.2 en la vista pública: estados derivados («esperando transferencia», «pago parcial») y recogida en Lak. */
const BASE: GuestOrderTrackingDTO = {
  orderNumber: 'TCG-000321',
  status: 'pendiente_pago',
  placedAt: '2026-12-11T18:20:00.000Z',
  emailMasked: 'j***@***.com',
  items: [],
  breakdown: {
    subtotalCents: 100_000,
    shippingFeeCents: 0,
    ivaCents: 0,
    ivaRatePct: 16,
    processingFeeCents: 4_500,
    totalCents: 104_500,
    currency: 'MXN',
    priceConvention: 'IVA_INCLUSIVE',
    ivaIncluded: true,
  } as GuestOrderTrackingDTO['breakdown'],
  shipping: { city: '', state: '', postalCodeMasked: '', recipientNameMasked: '' },
  claim: { available: false },
  support: { evidenceContact: 'e@ejemplo.test', disputeWindowDays: 7 },
  tokenExpiresAt: new Date(Date.now() + 90 * 24 * 60 * 60_000).toISOString(),
  paymentMethod: 'spei',
  payment: {
    kind: 'spei',
    clabe: '646180000000000008',
    bankName: 'STP',
    reference: '0000321',
    amountCents: 104_500,
    amountRemainingCents: 104_500,
    expiresAt: '2999-01-01T18:00:00.000Z',
  },
  fulfillment: 'pickup_lak',
};

function renderTracking(over: Partial<GuestOrderTrackingDTO>, locale: 'es' | 'en' = 'es') {
  return renderWithProviders(
    <PublicOrderTracking data={{ ...BASE, ...over }} updatedAt={new Date('2026-12-11T19:00:00.000Z')} isRefreshing={false} onRefresh={vi.fn()} onResendLink={vi.fn()} />,
    locale,
  );
}

describe('PublicOrderTracking · SPEI y Lak', () => {
  it('esperando transferencia: etiqueta, instrucciones y sin cita hasta pagar', () => {
    renderTracking({});
    expect(screen.getByTestId('tracking-status-label')).toHaveTextContent('ESPERANDO TRANSFERENCIA');
    expect(screen.getByTestId('spei-clabe')).toHaveTextContent('646180000000000008');
    expect(screen.queryByTestId('lak-whatsapp')).not.toBeInTheDocument();
    expect(screen.queryByText(/Envío a/)).not.toBeInTheDocument();
  });

  it('SP-4: plazo vencido y aún pendiente ⇒ «no transfieras», sin CLABE ni «Copiar»', () => {
    renderTracking({ paymentExpiresAt: '2020-01-01T00:00:00.000Z' });
    expect(screen.getByTestId('tracking-status-label')).toHaveTextContent('VENCIÓ');
    expect(screen.getByTestId('spei-lapsed')).toHaveTextContent('El plazo venció: no transfieras');
    expect(screen.queryByTestId('spei-clabe')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copiar CLABE' })).not.toBeInTheDocument();
  });

  it('pago parcial: etiqueta y faltante del servidor', () => {
    renderTracking({ speiReceivedCents: 50_000, payment: { ...BASE.payment!, amountRemainingCents: 54_500 } });
    expect(screen.getByTestId('tracking-status-label')).toHaveTextContent('PAGO PARCIAL');
    expect(screen.getByTestId('spei-partial')).toHaveTextContent('545.00');
  });

  it('pagado y por recoger: método SPEI, botón de cita con folio y sin guía ni envío', () => {
    renderTracking({
      status: 'pagado',
      paidAt: '2026-12-11T20:00:00.000Z',
      payment: undefined,
      pickup: { address: 'Pico de Verapaz 435, local 1, Jardines en la Montaña, Tlalpan, CDMX', whatsappUrl: 'https://wa.me/x' },
    });
    expect(screen.getByTestId('tracking-status-label')).toHaveTextContent('PAGADO');
    expect(screen.queryByTestId('spei-clabe')).not.toBeInTheDocument();
    expect(screen.getByText('TRANSFERENCIA SPEI')).toBeInTheDocument();
    expect(screen.getByTestId('lak-place')).toHaveTextContent('Pico de Verapaz 435');
    expect(decodeURIComponent(screen.getByTestId('lak-whatsapp').getAttribute('href')!)).toContain('TCG-000321');
    expect(screen.queryByText('GUÍA')).not.toBeInTheDocument();
  });

  it('en inglés: etiquetas en inglés', () => {
    renderTracking({}, 'en');
    expect(screen.getByTestId('tracking-status-label')).toHaveTextContent('WAITING FOR TRANSFER');
  });

  it('SPEI vencido: «Venció», explicación de devolución y sin CLABE', () => {
    renderTracking({ status: 'cancelado', paymentExpiresAt: '2026-12-10T18:00:00.000Z' });
    expect(screen.getByTestId('tracking-status-label')).toHaveTextContent('VENCIÓ');
    expect(screen.getByTestId('tracking-spei-expired')).toHaveTextContent(
      'El plazo venció y liberamos las piezas. No transfieras. Si ya transferiste, revisaremos tu pago y te devolveremos el dinero; para dudas, escríbenos a e@ejemplo.test con tu número de pedido.',
    );
    expect(screen.getByTestId('tracking-spei-expired')).not.toHaveTextContent('automáticamente');
    expect(screen.queryByTestId('spei-clabe')).not.toBeInTheDocument();
  });

  it('cancelado con SPEI aún vigente o con tarjeta: sigue «CANCELADO»', () => {
    renderTracking({ status: 'cancelado', paymentExpiresAt: '2999-01-01T00:00:00.000Z' });
    expect(screen.getByTestId('tracking-status-label')).toHaveTextContent('CANCELADO');
    renderTracking({ status: 'cancelado', paymentMethod: 'card', paymentExpiresAt: '2026-12-10T18:00:00.000Z' });
    expect(screen.getAllByTestId('tracking-status-label')[1]).toHaveTextContent('CANCELADO');
  });
});
