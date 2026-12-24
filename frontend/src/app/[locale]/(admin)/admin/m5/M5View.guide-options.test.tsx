import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { M5View } from './M5View';
import es from '../../../../../../messages/es.json';
import en from '../../../../../../messages/en.json';
import * as api from '@/lib/api';
import type { AdminBuylistDTO, AdminInboundShipmentDTO, LabelOptionsDTO } from '@/types/contract';
import { mockAdminBuylistDTO as srv } from '@/lib/mock/fixtures';

/** §M5-VIVAS regla 8 (MV-10, MV-11): el detalle de una `aceptada` se pide bajo demanda, una ficha a la vez. */
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

const SDX: LabelOptionsDTO = { provider: 'skydropx', purchase: 'operators', canPurchase: true };
const OPTIONS = 'Opciones de guía';
const GENERATE = 'Generar guía con Skydropx';

function row(n: number, over: Partial<AdminBuylistDTO> = {}): AdminBuylistDTO {
  const id = `sr-${String(n).padStart(4, '0')}`;
  return {
    ...srv({
      id, userId: `u-${n}`, seller: { id: `u-${n}`, name: `Vendedor ${n}`, email: `v${n}@example.com` }, status: 'aceptada',
      quotedTotalCents: 10_000, createdAt: new Date(Date.UTC(2026, 8, 30) - n * 60_000).toISOString(),
      receivedAt: null, verifiedAt: null, approvedTotalCents: null, offerSentAt: '2026-09-01T10:00:00.000Z', items: [],
    }),
    inboundShipment: null,
    declineAcceptedAllowed: true,
    ...over,
  };
}
function guide(tracking: string, canRelease: boolean, alert = true): AdminInboundShipmentDTO {
  return {
    id: 'shp-in-1', folio: 'ENV-000099', status: 'guia', labelSource: 'skydropx', labelProcessing: false, carrier: 'Paquetexpress',
    trackingNumber: tracking, trackingUrl: null, costCents: 25_000, costIvaCents: 3_448, insuranceCostCents: 1_000,
    providerCanceledAt: null, cancelConfirmed: false,
    labelAlert: alert ? { kind: 'label_unknown', since: '2026-09-01T00:00:00.000Z', canRelease } : null,
  } as unknown as AdminInboundShipmentDTO;
}
const list = (rows: () => AdminBuylistDTO[]) =>
  vi.spyOn(api, 'getAdminBuylist').mockImplementation(async (f = {}) => {
    const page = f.page ?? 1;
    const size = f.pageSize ?? 20;
    return { data: rows().slice((page - 1) * size, page * size), page, pageSize: size, total: rows().length };
  });

const card = (id: string) => screen.getByTestId(`m5-request-${id}`);
// Por el DOM y no por `getByRole`: con 130 fichas pintadas, las consultas por rol multiplican el tiempo de la prueba.
const button = (id: string, text: string) =>
  [...card(id).querySelectorAll('button')].find((b) => b.textContent === text) ?? null;
const optionsButton = (id: string) => button(id, OPTIONS)!;
const generate = (id: string) => button(id, GENERATE);
const tick = () => new Promise((r) => setTimeout(r, 60));

/** Una acción cualquiera de la ficha que recarga el conjunto: capturar la guía a mano. */
async function captureGuide(id: string, listSpy: ReturnType<typeof list>) {
  const [carrier, tracking] = card(id).querySelectorAll<HTMLInputElement>('[data-testid="shipment-actions"] input:not([type])');
  fireEvent.change(carrier, { target: { value: 'DHL' } });
  fireEvent.change(tracking, { target: { value: 'T-1' } });
  const before = listSpy.mock.calls.length;
  fireEvent.click(button(id, es.admin.m5.shipment.captureCta) ?? button(id, es.admin.m5.shipment.recaptureCta)!);
  await waitFor(() => expect(listSpy.mock.calls.length).toBeGreaterThan(before));
  await tick();
}

beforeEach(() => vi.restoreAllMocks());

describe('§M5-VIVAS regla 8 · detalle bajo demanda', () => {
  it('MV-10: 130 `aceptada` ⇒ 0 detalles al abrir la pestaña; una ficha, 1; otra, 1 más y cierra la anterior; cada acción, como mucho 1', async () => {
    const rows = Array.from({ length: 130 }, (_, i) => row(i));
    const listSpy = list(() => rows);
    const detail = vi
      .spyOn(api, 'getAdminBuylistRequest')
      .mockImplementation(async (id) => ({ ...rows.find((r) => r.id === id)!, inboundLabelOptions: SDX }));
    vi.spyOn(api, 'captureBuylistGuide').mockResolvedValue({} as never);
    renderWithProviders(<M5View />, 'es');
    await waitFor(() => expect(card('sr-0129')).toBeInTheDocument(), { timeout: 8000 });
    await tick();
    expect(detail).toHaveBeenCalledTimes(0);
    await captureGuide('sr-0002', listSpy);
    expect(detail).toHaveBeenCalledTimes(0);

    fireEvent.click(optionsButton('sr-0000'));
    await waitFor(() => expect(generate('sr-0000')).not.toBeNull());
    expect(detail.mock.calls).toEqual([['sr-0000']]);
    expect(optionsButton('sr-0000')).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(optionsButton('sr-0001'));
    await waitFor(() => expect(generate('sr-0001')).not.toBeNull());
    expect(detail.mock.calls).toEqual([['sr-0000'], ['sr-0001']]);
    expect(generate('sr-0000')).toBeNull();
    expect(optionsButton('sr-0000')).toHaveAttribute('aria-expanded', 'false');

    await captureGuide('sr-0002', listSpy);
    expect(detail).toHaveBeenCalledTimes(3);
    expect(detail.mock.calls[2]).toEqual(['sr-0001']);

    // Cerrada no se guarda ni se repide; al reabrir se pide de nuevo.
    fireEvent.click(optionsButton('sr-0001'));
    expect(generate('sr-0001')).toBeNull();
    await captureGuide('sr-0002', listSpy);
    expect(detail).toHaveBeenCalledTimes(3);
    fireEvent.click(optionsButton('sr-0001'));
    expect(generate('sr-0001')).toBeNull(); // nada de lo anterior mientras llega lo nuevo
    await waitFor(() => expect(generate('sr-0001')).not.toBeNull());
    expect(detail).toHaveBeenCalledTimes(4);
  }, 30_000);

  it('MV-11: con ficha abierta manda la lista (guía y estado); del detalle solo `canRelease`', async () => {
    let rows = [row(0, { inboundShipment: guide('LISTA-1', false) }), row(1)];
    const listSpy = list(() => rows);
    vi.spyOn(api, 'captureBuylistGuide').mockResolvedValue({} as never);
    // El detalle trae OTRA guía y otro estado (lectura vieja o adelantada): no puede pisar la fila.
    const detail = vi.spyOn(api, 'getAdminBuylistRequest').mockResolvedValue({
      ...rows[0], status: 'en_transito', declineAcceptedAllowed: false, inboundShipment: guide('DETALLE-9', true), inboundLabelOptions: SDX,
    });
    renderWithProviders(<M5View />, 'es');
    await screen.findByText('sr-0000');
    const release = es.admin.m4.label.release.cta;
    const hasRelease = () => within(card('sr-0000')).queryByRole('button', { name: release }) != null;
    const open = () => {
      const b = within(card('sr-0000')).queryByRole('button', { name: OPTIONS });
      if (b) fireEvent.click(b);
    };
    open();
    await waitFor(() => expect(hasRelease()).toBe(true));
    expect(detail).toHaveBeenCalledTimes(1);
    expect(card('sr-0000').textContent).toContain('LISTA-1');
    expect(card('sr-0000').textContent).not.toContain('DETALLE-9');

    expect(screen.getByTestId('m5-decline-accepted-sr-0000')).toBeInTheDocument(); // el detalle decía que no

    // La lista trae otra guía; la recarga la provoca una acción en OTRA ficha (la abierta sigue montada).
    rows = [{ ...rows[0], inboundShipment: guide('LISTA-2', false) }, rows[1]];
    await captureGuide('sr-0001', listSpy);
    await waitFor(() => expect(card('sr-0000').textContent).toContain('LISTA-2'));
    expect(card('sr-0000').textContent).not.toContain('DETALLE-9');
  });

  it.each([
    ['es', es.admin.m5.inbound],
    ['en', en.admin.m5.inbound],
  ] as const)('botón y aviso sin Skydropx en %s', async (locale, m) => {
    list(() => [row(0)]);
    vi.spyOn(api, 'getAdminBuylistRequest').mockResolvedValue({
      ...row(0), inboundLabelOptions: { provider: 'off', purchase: 'disabled', canPurchase: false } as LabelOptionsDTO,
    });
    renderWithProviders(<M5View />, locale);
    const name = locale === 'es' ? OPTIONS : 'Label options';
    fireEvent.click(await screen.findByRole('button', { name }));
    expect(await screen.findByText((m as Record<string, string>).noOptions)).toBeInTheDocument();
  });

  it.each([
    ['es', es, true],
    ['es', es, false],
    ['en', en, true],
    ['en', en, false],
  ] as const)('MV-12 (%s): `label_unknown` no dice quién libera hasta cargar el detalle (caso %#)', async (locale, m, canRelease) => {
    const rows = [row(0, { inboundShipment: guide('LISTA-1', false) })]; // la lista SIEMPRE manda `canRelease:false`
    list(() => rows);
    let answer!: (r: AdminBuylistDTO) => void;
    vi.spyOn(api, 'getAdminBuylistRequest').mockImplementation(() => new Promise((res) => (answer = res)));
    renderWithProviders(<M5View />, locale);
    await screen.findByText('sr-0000');
    const check = (m.admin.m5.inbound as Record<string, string>).releaseCheck;
    const superOnly = m.admin.m4.labelAlert.unknown.superAdminOnly;
    const releaseCta = m.admin.m4.label.release.cta;
    const name = locale === 'es' ? OPTIONS : 'Label options';
    const text = () => card('sr-0000').textContent;
    const nothingYet = () => {
      expect(text()).toContain(check);
      expect(text()).not.toContain(superOnly);
      expect(button('sr-0000', releaseCta)).toBeNull();
    };
    expect(check).toBe(locale === 'es' ? 'Abre «Opciones de guía» para ver si puedes liberarla.' : 'Open “Label options” to see if you can release it.');
    nothingYet(); // antes del clic
    fireEvent.click(button('sr-0000', name)!);
    nothingYet(); // cargando
    answer({ ...rows[0], inboundShipment: guide('LISTA-1', canRelease), inboundLabelOptions: SDX });
    await waitFor(() => expect(text()).not.toContain(check));
    if (canRelease) {
      expect(button('sr-0000', releaseCta)).not.toBeNull();
      expect(text()).not.toContain(superOnly);
    } else {
      expect(button('sr-0000', releaseCta)).toBeNull();
      expect(text()).toContain(superOnly);
    }
  });

  it('MV-12: con el detalle en error sigue sin decir quién libera', async () => {
    list(() => [row(0, { inboundShipment: guide('LISTA-1', false) })]);
    vi.spyOn(api, 'getAdminBuylistRequest').mockRejectedValue(new Error('boom'));
    renderWithProviders(<M5View />, 'es');
    await screen.findByText('sr-0000');
    fireEvent.click(optionsButton('sr-0000'));
    await screen.findByTestId('m5-accepted-detail-error-sr-0000');
    expect(card('sr-0000').textContent).toContain('para ver si puedes liberarla');
    expect(card('sr-0000').textContent).not.toContain(es.admin.m4.labelAlert.unknown.superAdminOnly);
  });

  it('sin botón si ya hay guía sin alerta, compra en curso o envío declarado', async () => {
    list(() => [
      row(0, { inboundShipment: guide('G-1', false, false) }),
      row(1, { inboundShipment: { ...guide('G-2', false, false), labelProcessing: true, trackingNumber: null } }),
      row(2, { sellerShippedDeclaredAt: '2026-09-02T00:00:00.000Z' }),
      row(3, { shipmentTrackingNumber: 'MANUAL', shipmentCarrier: 'DHL' }),
      row(4),
    ]);
    renderWithProviders(<M5View />, 'es');
    await screen.findByText('sr-0004');
    expect(screen.getAllByRole('button', { name: OPTIONS })).toHaveLength(1);
    expect(optionsButton('sr-0004')).toBeInTheDocument();
  });
});
