/**
 * LEC-18: «Acceso de lectura» — el claro se ve UNA vez (solo estado del diálogo), copiar, lista con estado/caducidad/
 * último uso, aviso a 30 días, revocar con confirmación, accesos recientes. El operador no ve la sección.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type { LecturaToken } from '@/lib/api/lectura';

const api = vi.hoisted(() => ({
  listLecturaTokens: vi.fn(),
  issueLecturaToken: vi.fn(),
  revokeLecturaToken: vi.fn(),
  listLecturaAccesses: vi.fn(),
}));
vi.mock('@/lib/api/lectura', () => api);
const roleState = vi.hoisted(() => ({ isSuperAdmin: true }));
vi.mock('@/lib/role', () => ({ useRole: () => ({ role: 'x', setRole: () => {}, isSuperAdmin: roleState.isSuperAdmin, canSwitchRole: false }) }));
vi.mock('@/i18n/navigation', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a href="#">{children}</a> }));

import { LecturaAccessSection } from './LecturaAccessSection';
import ReportSettingsPage from './ajustes/page';

const SECRET = ['test', 'lectura', 'falsa', String(40 + 2)].join('_');
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const tok = (o: Partial<LecturaToken>): LecturaToken => ({
  id: 'a', label: 'Asistente', createdAt: '2026-01-01T12:00:00Z', expiresAt: inDays(300), revokedAt: null, lastUsedAt: null, status: 'active', ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  roleState.isSuperAdmin = true;
  api.listLecturaTokens.mockResolvedValue({ items: [tok({}), tok({ id: 'b', label: 'Viejo', status: 'revoked', revokedAt: '2026-02-01T12:00:00Z' })] });
  api.listLecturaAccesses.mockResolvedValue({ items: [{ tokenId: 'a', label: 'Asistente', route: 'ventas', period: '2026-12-01..2026-12-11', ip: '203.0.113.x', createdAt: '2026-12-11T18:00:00Z' }] });
});

describe('Acceso de lectura (LEC-18)', () => {
  it('LMCP-16: muestra la URL del conector, la copia y explica 3 pasos', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderWithProviders(<LecturaAccessSection />, 'es');
    expect(screen.getByTestId('lectura-connector-url')).toHaveTextContent('https://tcghunt.mx/api/lectura/mcp');
    fireEvent.click(screen.getByTestId('lectura-connector-copy'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://tcghunt.mx/api/lectura/mcp'));
    const steps = within(screen.getByTestId('lectura-steps')).getAllByRole('listitem');
    expect(steps).toHaveLength(3);
    expect(steps[1]).toHaveTextContent(/Add custom connector/);
    expect(steps[2]).toHaveTextContent(/API key/);
    expect(steps[2]).toHaveTextContent(/Authorization: Bearer/);
    await screen.findAllByTestId('lectura-row');
  });

  it('un acceso reciente con campos null se muestra sin romper: «Sin nombre» y ruta cruda', async () => {
    api.listLecturaAccesses.mockResolvedValue({ items: [{ tokenId: null, label: null, route: null, period: null, ip: null, createdAt: '2026-12-11T18:00:00Z' }] });
    renderWithProviders(<LecturaAccessSection />, 'es');
    const list = await screen.findByTestId('lectura-recent');
    expect(within(list).getByText(/Sin nombre/)).toBeInTheDocument();
    expect(list.textContent).not.toMatch(/null|undefined/);
  });

  it.each([['es', 'Inventario', 'ventas, finanzas e inventario'], ['en', 'Inventory', 'sales, finances and inventory']] as const)(
    '§LECTURA-2 (%s): un acceso al inventario se pinta con su etiqueta, no con la clave cruda, y la entradilla lo nombra',
    async (locale, label, lede) => {
      api.listLecturaAccesses.mockResolvedValue({ items: [{ tokenId: 'a', label: 'Asistente', route: 'inventario', period: '2026-12-22', ip: '203.0.113.x', createdAt: '2026-12-22T18:00:00Z' }] });
      renderWithProviders(<LecturaAccessSection />, locale);
      const list = await screen.findByTestId('lectura-recent');
      expect(within(list).getByText(label)).toBeInTheDocument();
      expect(within(list).queryByText('inventario')).toBeNull();
      expect(screen.getByText((text) => text.includes(lede))).toBeInTheDocument();
    },
  );

  it.each([
    ['es', 'Ventas por carta', 'ventas por carta: por cada carta o producto sellado vendido y por día, las piezas, la venta, el costo y el margen'],
    ['en', 'Sales by card', 'sales by card: for each card or sealed product sold and each day, the pieces, sales, cost and margin'],
  ] as const)(
    '§LECTURA-2B (%s): un acceso a ventas por carta se pinta con su etiqueta, no con la clave cruda, y la entradilla dice qué ve',
    async (locale, label, lede) => {
      api.listLecturaAccesses.mockResolvedValue({ items: [{ tokenId: 'a', label: 'Asistente', route: 'ventas-detalle', period: '2026-12-16..2026-12-22', ip: '203.0.113.x', createdAt: '2026-12-22T18:00:00Z' }] });
      renderWithProviders(<LecturaAccessSection />, locale);
      const list = await screen.findByTestId('lectura-recent');
      expect(within(list).getByText(label)).toBeInTheDocument();
      expect(within(list).queryByText('ventas-detalle')).toBeNull();
      expect(screen.getByText((text) => text.includes(lede))).toBeInTheDocument();
    },
  );

  it.each([
    [
      'es',
      'Demanda sin stock',
      [
        'demanda sin stock: cartas agotadas que tus clientes guardan en su lista de deseos o buscan; de las guardadas, además, el precio de mercado y el precio de compra de hoy',
        'de las búsquedas solo recibe cartas del catálogo y conteos; lo que alguien escribió y no es una carta no se muestra, solo se cuenta',
      ],
    ],
    [
      'en',
      'Demand without stock',
      [
        "demand without stock: sold-out cards your customers save to their wishlist or search for; saved ones also come with the market price and today's buy price",
        'from searches it only gets catalog cards and counts; anything typed that is not a card is not shown, only counted',
      ],
    ],
  ] as const)(
    '§LECTURA-2C (%s): un acceso a la demanda se pinta con su etiqueta, no con la clave cruda, y la entradilla dice qué ve',
    async (locale, label, phrases) => {
      api.listLecturaAccesses.mockResolvedValue({ items: [{ tokenId: 'a', label: 'Asistente', route: 'demanda', period: '2026-12-22', ip: '203.0.113.x', createdAt: '2026-12-22T18:00:00Z' }] });
      renderWithProviders(<LecturaAccessSection />, locale);
      const list = await screen.findByTestId('lectura-recent');
      expect(within(list).getByText(label)).toBeInTheDocument();
      expect(within(list).queryByText('demanda')).toBeNull();
      for (const phrase of phrases) expect(screen.getByText((text) => text.includes(phrase))).toBeInTheDocument();
    },
  );

  it.each([
    ['es', 'Compras a clientes', 'compras a clientes: solicitudes de venta por estado, montos ofrecidos y pagados, porcentaje contra mercado y antigüedad de las abiertas, sin datos de clientes ni cartas'],
    ['en', 'Customer buy-ins', 'customer buy-ins: sell requests by status, amounts offered and paid, percentage against market and age of the open ones, with no customer or card data'],
  ] as const)(
    '§LECTURA-2D (%s): un acceso a las compras se pinta con su etiqueta, no con la clave cruda, y la entradilla dice qué ve',
    async (locale, label, lede) => {
      api.listLecturaAccesses.mockResolvedValue({ items: [{ tokenId: 'a', label: 'Asistente', route: 'compras', period: '2026-12-22', ip: '203.0.113.x', createdAt: '2026-12-22T18:00:00Z' }] });
      renderWithProviders(<LecturaAccessSection />, locale);
      const list = await screen.findByTestId('lectura-recent');
      expect(within(list).getByText(label)).toBeInTheDocument();
      expect(within(list).queryByText('compras')).toBeNull();
      expect(screen.getByText((text) => text.includes(lede))).toBeInTheDocument();
    },
  );

  it.each([
    ['es', 'Alertas', 'las alertas de precios y costo de hoy: precios detenidos, ventas por debajo del costo en los últimos 30 días y lo que hay en «Frenadas por costo», sin datos de clientes'],
    ['en', 'Alerts', "today's price and cost alerts: stopped prices, sales below cost in the last 30 days and what is in “Held for cost”, with no customer data"],
  ] as const)(
    '§LECTURA-2E (%s): un acceso a las alertas se pinta con su etiqueta, no con la clave cruda, y la entradilla dice qué ve',
    async (locale, label, lede) => {
      api.listLecturaAccesses.mockResolvedValue({ items: [{ tokenId: 'a', label: 'Asistente', route: 'alertas', period: '2026-12-23', ip: '203.0.113.x', createdAt: '2026-12-23T18:00:00Z' }] });
      renderWithProviders(<LecturaAccessSection />, locale);
      const list = await screen.findByTestId('lectura-recent');
      expect(within(list).getByText(label)).toBeInTheDocument();
      expect(within(list).queryByText('alertas')).toBeNull();
      expect(screen.getByText((text) => text.includes(lede))).toBeInTheDocument();
    },
  );

  it('lista con estado, fechas y último uso; muestra accesos recientes; sin aviso si faltan >30 días', async () => {
    renderWithProviders(<LecturaAccessSection />, 'es');
    const rows = await screen.findAllByTestId('lectura-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText('Activo')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Sin usar')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Revocado')).toBeInTheDocument();
    expect(within(rows[1]!).queryByTestId('lectura-revoke')).toBeNull();
    expect(screen.queryByTestId('lectura-expires-soon')).toBeNull();
    expect(await screen.findByText('Ventas')).toBeInTheDocument();
  });

  it('avisa cuando un acceso activo caduca en 30 días o menos', async () => {
    api.listLecturaTokens.mockResolvedValue({ items: [tok({ expiresAt: inDays(12) })] });
    renderWithProviders(<LecturaAccessSection />, 'es');
    expect(await screen.findByTestId('lectura-expires-soon')).toHaveTextContent(/caduca en 1[23] días/);
  });

  it('crear: el claro aparece una vez, con copiar; «Listo» espera la casilla; al cerrar se vacía', async () => {
    api.issueLecturaToken.mockResolvedValue({ id: 'n', label: 'Nuevo', scope: 'finance-reader', expiresAt: inDays(365), token: SECRET });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderWithProviders(<LecturaAccessSection />, 'es');
    fireEvent.click(await screen.findByTestId('lectura-create'));
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Nuevo' } });
    fireEvent.click(screen.getByTestId('lectura-create-submit'));
    expect(await screen.findByDisplayValue(SECRET)).toBeInTheDocument();
    expect(screen.getByText(/TIENDA_LECTURA_TOKEN/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('lectura-new-copy'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(SECRET));
    expect(screen.getByTestId('lectura-new-done')).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByTestId('lectura-new-done'));
    await waitFor(() => expect(screen.queryByDisplayValue(SECRET)).toBeNull());
    expect(document.body.innerHTML).not.toContain(SECRET);
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
    expect(api.issueLecturaToken).toHaveBeenCalledTimes(1);
  });

  it('409 (4.º activo) muestra el aviso de máximo', async () => {
    api.issueLecturaToken.mockRejectedValue(Object.assign(new Error('x'), { status: 409, code: 'CONFLICT' }));
    renderWithProviders(<LecturaAccessSection />, 'es');
    fireEvent.click(await screen.findByTestId('lectura-create'));
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Otro' } });
    fireEvent.click(screen.getByTestId('lectura-create-submit'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('revocar pide confirmación y no llama hasta confirmar', async () => {
    api.revokeLecturaToken.mockResolvedValue(tok({ status: 'revoked' }));
    renderWithProviders(<LecturaAccessSection />, 'es');
    fireEvent.click(await screen.findByTestId('lectura-revoke'));
    expect(api.revokeLecturaToken).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId('lectura-revoke-confirm'));
    await waitFor(() => expect(api.revokeLecturaToken).toHaveBeenCalledWith('a'));
    expect(await screen.findByText('Acceso revocado. Ya no funciona.')).toBeInTheDocument();
  });

  it('el operador no ve la sección ni pide nada', async () => {
    roleState.isSuperAdmin = false;
    renderWithProviders(<ReportSettingsPage />, 'es');
    expect(screen.queryByTestId('lectura-access')).toBeNull();
    expect(screen.queryByTestId('lectura-connector-url')).toBeNull();
    expect(api.listLecturaTokens).not.toHaveBeenCalled();
  });
});
