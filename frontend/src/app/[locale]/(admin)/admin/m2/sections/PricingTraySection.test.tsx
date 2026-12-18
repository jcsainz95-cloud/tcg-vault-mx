import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as tray from '@/lib/api/pricing-tray';
import * as exc from '@/lib/api/catalog-link-exceptions';
import { ApiClientError } from '@/lib/api-client';
import { PricingTraySection } from './PricingTraySection';
import { UnlinkedPriceFallback } from './UnlinkedPriceFallback';

const roleState = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: roleState.role, setRole: () => {}, isSuperAdmin: roleState.role === 'super_admin', canSwitchRole: false }),
}));

const QUIET = { promoRoute: 0, notInProvider: 0, noMarketWaiting: 0, casesNoStock: 0, groupsNoStock: 0, groupsNoCandidates: 0, setsFullyLinked: 0 };
const ZERO = { groupsAutoConfirmed: 0, cardsLinked: 0, cardsPriced: 0, holdsReleased: 0, premiumFloorPublished: 0, pendingClosed: 0 };
const group = (i: number, reasonCode = 'g1_split') => ({
  kind: 'group_confirm', key: `group:set-${i}`, reasonCode, valueCents: null,
  evidence: { setId: `set-${i}`, setName: `Set ${i}`, cards: 100, cardsWithProductId: 95, unlinked: 4, candidates: [], groupId: 7, groupName: 'EX Team Rocket Returns' },
  action: { code: 'confirm_group', method: 'POST', path: `/admin/catalog/link-exceptions/set-${i}/confirm`, body: { groupId: 7 } },
});
const raw = (n: number, extra: Record<string, unknown> = {}) => ({
  generatedAt: '2026-12-17T18:00:00Z', autoResolved: ZERO,
  needsOwner: Array.from({ length: n }, (_, i) => group(i)),
  moreCount: 0, quiet: QUIET, ...extra,
});
const load = (r: unknown) => vi.spyOn(tray, 'getPricingTray').mockResolvedValue(tray.readPricingTray(r as never));

beforeEach(() => { vi.restoreAllMocks(); roleState.role = 'super_admin'; });

describe('PricingTraySection (PA-1)', () => {
  it('vacío: «Nada pendiente» y nada de «se confirmó solo»', async () => {
    load(raw(0));
    renderWithProviders(<PricingTraySection />);
    expect((await screen.findByTestId('tray-empty')).textContent).toBe('Nada pendiente');
    expect(screen.getByTestId('pricing-tray').textContent).not.toMatch(/se confirm|automátic/i);
  });
  it('carga: muestra estado de carga', () => {
    vi.spyOn(tray, 'getPricingTray').mockReturnValue(new Promise(() => {}));
    renderWithProviders(<PricingTraySection />);
    expect(screen.getByTestId('tray-loading')).toBeTruthy();
  });
  it('≤ 20 filas + «y N más»; el lector recorta lo que el servidor mande de más', async () => {
    load(raw(23, { moreCount: 5 }));
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    expect(screen.getAllByTestId('tray-row')).toHaveLength(20);
    expect(screen.getByTestId('tray-more').textContent).toMatch(/y 8 más/);
    expect(screen.getByTestId('tray-count').textContent).toMatch(/28 cosas/);
  });
  it('group_confirm: set, datos, grupo sugerido, motivo en español y botón; sin precio si valueCents es null', async () => {
    load(raw(1));
    renderWithProviders(<PricingTraySection />);
    const row = await screen.findByTestId('tray-row');
    expect(row.textContent).toMatch(/Set 0/);
    expect(row.textContent).toMatch(/100 cartas en el set · 4 sin ligar · grupo sugerido: EX Team Rocket Returns/);
    expect(row.textContent).toMatch(/se reparten entre varios grupos/);
    expect(row.textContent).not.toMatch(/MX\$/);
    expect(screen.getByRole('button', { name: /Confirmar grupo: Set 0/ })).toBeTruthy();
  });
  it('shadow_pass: dice «lo habría confirmado» pero NUNCA que se confirmó', async () => {
    load(raw(0, { needsOwner: [group(1, 'shadow_pass')] }));
    renderWithProviders(<PricingTraySection />);
    const row = await screen.findByTestId('tray-row');
    expect(row.textContent).toMatch(/habría confirmado sola, pero todavía está en prueba/);
    expect(row.textContent).not.toMatch(/se confirmó|fue confirmad|confirmado automát/i);
  });
  it('high_value_veto: motivo propio y dinero formateado solo si viene', async () => {
    const v = { ...group(2, 'high_value'), kind: 'high_value_veto', key: 'veto:set-2', valueCents: 4781300 };
    load(raw(0, { needsOwner: [v] }));
    renderWithProviders(<PricingTraySection />);
    const row = await screen.findByTestId('tray-row');
    expect(row.textContent).toMatch(/Carta de alto valor/);
    expect(row.textContent).toMatch(/precio alto sin una segunda fuente/);
    expect(row.textContent).toMatch(/47,813/);
  });
  it('unlinked_on_sale: sin ligar de total y piezas a la venta, botón Actualizar este set', async () => {
    const u = { kind: 'unlinked_on_sale', key: 'unlinked:s', reasonCode: 'unlinked_with_pieces', valueCents: null, evidence: { setId: 's', setName: 'Team Rocket Returns', unlinked: 4, total: 111, pieces: 3 }, action: { code: 'update_set', method: 'POST', path: '/admin/catalog/link-repair', body: { setId: 's' } } };
    load(raw(0, { needsOwner: [u] }));
    renderWithProviders(<PricingTraySection />);
    const row = await screen.findByTestId('tray-row');
    expect(row.textContent).toMatch(/Team Rocket Returns/);
    expect(row.textContent).toMatch(/4 sin ligar de 111 · 3 piezas a la venta/);
    expect(screen.getByRole('button', { name: /Actualizar este set/ })).toBeTruthy();
  });
  it('kind reservado o desconocido y códigos desconocidos: genérico + código, la fila se conserva (nada «Motivo: no_market»)', async () => {
    const r = { kind: 'stale_no_market', key: 'x', reasonCode: 'no_market', valueCents: null, evidence: {}, action: { code: 'accion_nueva', method: 'POST', path: '/admin/x/y', body: null } };
    load(raw(0, { needsOwner: [r, group(3, 'algo_nuevo')] }));
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    const rows = screen.getAllByTestId('tray-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toMatch(/Algo necesita tu revisión \(stale_no_market\).*Motivo no reconocido: no_market.*Acción \(accion_nueva\)/);
    expect(rows[1].textContent).toMatch(/Motivo no reconocido: algo_nuevo/);
  });
  it('fila informativa (action null) sin botón; acción GET es enlace', async () => {
    const info = { ...group(4), action: null };
    const get = { kind: 'stale_no_market', key: 'g', reasonCode: 'x', evidence: {}, valueCents: null, action: { code: 'open_inventory', method: 'GET', path: '/admin/inventory', body: null } };
    load(raw(0, { needsOwner: [info, get] }));
    const act = vi.spyOn(tray, 'runTrayAction').mockResolvedValue();
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    expect(screen.getAllByTestId('tray-info')).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Ir a inventario/ })).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(act).not.toHaveBeenCalled();
  });
  it('resumen: pinta lo resuelto y sets completos, oculta contadores en 0; los A3 solo se cuentan', async () => {
    load(raw(0, { autoResolved: { ...ZERO, cardsLinked: 12, holdsReleased: 1 }, quiet: { ...QUIET, promoRoute: 6, setsFullyLinked: 90 } }));
    renderWithProviders(<PricingTraySection />);
    const res = await screen.findByTestId('tray-resolved');
    expect(res.textContent).toMatch(/12 cartas ligadas · 1 precio liberado · 90 sets completos/);
    expect(res.textContent).not.toMatch(/ 0 |pendiente/);
    expect(screen.getByTestId('tray-quiet').textContent).toMatch(/6 sets de promos siguen su propia ruta/);
    expect(screen.queryByTestId('tray-row')).toBeNull();
  });
  it('resumen todo en 0: no se pinta', async () => {
    load(raw(0));
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-empty');
    expect(screen.queryByTestId('tray-resolved')).toBeNull();
    expect(screen.queryByTestId('tray-quiet')).toBeNull();
  });
  it('error: aviso con reintento', async () => {
    vi.spyOn(tray, 'getPricingTray').mockRejectedValue(new ApiClientError(500, { code: 'INTERNAL', message: 'x' }));
    renderWithProviders(<PricingTraySection />);
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.queryByTestId('tray-empty')).toBeNull();
  });
  it('la acción llama su endpoint y recarga; rutas fuera de /admin se descartan', async () => {
    const bad = { kind: 'group_confirm', key: 'bad', reasonCode: 'g3_tie', evidence: {}, valueCents: null, action: { code: 'hack_code', method: 'POST', path: 'https://evil.test/x', body: null } };
    const get = vi.spyOn(tray, 'getPricingTray').mockResolvedValue(tray.readPricingTray(raw(0, { needsOwner: [group(0), bad] }) as never));
    const act = vi.spyOn(tray, 'runTrayAction').mockResolvedValue();
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    expect(screen.queryByText(/hack_code/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Confirmar grupo/ }));
    await waitFor(() => expect(act).toHaveBeenCalledTimes(1));
    expect(act.mock.calls[0][0].path).toBe('/admin/catalog/link-exceptions/set-0/confirm');
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(1));
  });

  const tieRow = (extra: Record<string, unknown> = {}) => ({ kind: 'group_confirm', key: 'group:t', reasonCode: 'g3_tie', valueCents: null, action: null,
    actions: [
      { code: 'confirm_group', method: 'POST', path: '/admin/catalog/link-exceptions/t/confirm', body: { groupId: 1 } },
      { code: 'confirm_group', method: 'POST', path: '/admin/catalog/link-exceptions/t-2/confirm', body: { groupId: 2 } },
    ],
    evidence: { setId: 't', setName: 'Set Empate', cards: 80, unlinked: 3, pieces: 2, groupId: null, groupName: null,
      candidates: [{ groupId: 1, name: 'Base Set (Shadowless)', publishedOn: '1999-01-09T00:00:00Z' }, { groupId: 2, name: 'Base Set', publishedOn: '1999-01-10' }] }, ...extra });
  it('PA-1 empate: un botón por elemento de actions, rotulado con su candidato; sin enlaces a /admin/m2', async () => {
    load(raw(0, { needsOwner: [tieRow()] }));
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    const btns = screen.getAllByRole('button');
    expect(btns).toHaveLength(2);
    expect(btns[0].textContent).toBe('Elegir: Base Set (Shadowless) · 1999-01-09');
    expect(btns[1].textContent).toBe('Elegir: Base Set · 1999-01-10');
    expect(new Set(btns.map((b) => b.getAttribute('aria-label'))).size).toBe(2);
    expect(btns[1].getAttribute('aria-label')).toMatch(/Set Empate/);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByTestId('pricing-tray').querySelector('a[href*="/admin/m2"]')).toBeNull();
    expect(screen.queryAllByTestId('tray-info')).toHaveLength(0);
  });
  it('PA-1 empate: pulsar el SEGUNDO hace el POST con su groupId y su path, y la fila recarga', async () => {
    const get = load(raw(0, { needsOwner: [tieRow()] }));
    const act = vi.spyOn(tray, 'runTrayAction').mockResolvedValue();
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    fireEvent.click(screen.getAllByRole('button')[1]);
    await waitFor(() => expect(act).toHaveBeenCalledTimes(1));
    expect(act.mock.calls[0][0].path).toBe('/admin/catalog/link-exceptions/t-2/confirm');
    expect(act.mock.calls[0][0].body).toEqual({ groupId: 2 });
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(1));
  });
  it('PA-1 empate: un elemento de actions con path inválido no se pinta como botón', async () => {
    const t = tieRow();
    (t.actions as Array<{ path: string }>)[1].path = 'https://evil.test/x';
    load(raw(0, { needsOwner: [t] }));
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
  it('PA1-S4: el lector recorta a 3 botones aunque el servidor mande 5 candidatos', async () => {
    const mk = (i: number) => ({ code: 'confirm_group', method: 'POST', path: `/admin/catalog/link-exceptions/t-${i}/confirm`, body: { groupId: i } });
    const t = tieRow({ actions: [1, 2, 3, 4, 5].map(mk) });
    load(raw(0, { needsOwner: [t] }));
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    expect(screen.getAllByRole('button')).toHaveLength(3);
  });
  it('PA1-menor: la fecha del botón Elegir no se parte (nowrap) y el texto sigue igual', async () => {
    load(raw(0, { needsOwner: [tieRow()] }));
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    const btn = screen.getAllByRole('button')[0];
    expect(btn.textContent).toBe('Elegir: Base Set (Shadowless) · 1999-01-09');
    const date = Array.from(btn.querySelectorAll('span.whitespace-nowrap')).find((n) => n.textContent === '1999-01-09');
    expect(date).toBeTruthy();
  });
  it('PA1-menor: el error del POST sale en español por código; desconocido ⇒ texto genérico (nunca el inglés del servidor)', async () => {
    load(raw(0, { needsOwner: [group(0)] }));
    const act = vi.spyOn(tray, 'runTrayAction').mockRejectedValueOnce(new ApiClientError(404, { code: 'NOT_FOUND', message: 'Exception not found' }))
      .mockRejectedValueOnce(new ApiClientError(500, { code: 'WEIRD_CODE', message: 'Something broke in English' }));
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    fireEvent.click(screen.getByRole('button', { name: /Confirmar grupo/ }));
    expect(await screen.findByText('Este set ya no está pendiente. Recarga la bandeja.')).toBeInTheDocument();
    expect(screen.queryByText(/Exception not found/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Confirmar grupo/ }));
    expect(await screen.findByText('No se pudo aplicar la acción. Intenta de nuevo en un momento.')).toBeInTheDocument();
    expect(screen.queryByText(/Something broke/)).toBeNull();
    expect(act).toHaveBeenCalledTimes(2);
  });
  it('PA1-menor: el motivo del empate no fija un número de grupos', async () => {
    load(raw(0, { needsOwner: [tieRow()] }));
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    expect(screen.getByTestId('tray-reason').textContent).toMatch(/varios grupos/);
    expect(screen.getByTestId('tray-reason').textContent).not.toMatch(/dos grupos/);
  });
  it('PA-1: fila sin action ni actions se tolera como informativa', async () => {
    load(raw(0, { needsOwner: [tieRow({ actions: [] })] }));
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-rows');
    expect(screen.getAllByTestId('tray-info')).toHaveLength(1);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
  it('resumen: groupsNoCandidates se pinta con frase llana y se oculta en 0', async () => {
    load(raw(0, { quiet: { ...QUIET, groupsNoCandidates: 3 } }));
    const a = renderWithProviders(<PricingTraySection />);
    expect((await screen.findByTestId('tray-quiet')).textContent).toMatch(/3 sets sin grupo todavía en la fuente de precios; se reintenta solo cada día/);
    a.unmount();
    load(raw(0));
    renderWithProviders(<PricingTraySection />);
    await screen.findByTestId('tray-empty');
    expect(screen.queryByTestId('tray-quiet')).toBeNull();
  });
  it('resumen: groupsNoStock se pinta con frase llana y se oculta en 0', async () => {
    load(raw(0, { quiet: { ...QUIET, groupsNoStock: 12 } }));
    renderWithProviders(<PricingTraySection />);
    expect((await screen.findByTestId('tray-quiet')).textContent).toMatch(/12 sets sin piezas tuyas, no necesitan nada/);
  });
  it('C3: unlinked_on_sale del set X + el mismo set en syncStatus.unlinkedPrice ⇒ exactamente 1 «Actualizar este set»; con /tray en error vuelve el aviso viejo', async () => {
    vi.spyOn(exc, 'getLinkExceptions').mockRejectedValue(new Error('offline'));
    const SID = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b';
    const u = { kind: 'unlinked_on_sale', key: `unlinked:${SID}`, reasonCode: 'unlinked_with_pieces', valueCents: null, evidence: { setId: SID, setName: 'Scarlet', unlinked: 9, total: 100, pieces: 3 }, action: { code: 'update_set', method: 'POST', path: '/admin/catalog/link-repair', body: { setId: SID } } };
    const report = { totalCards: 9, sets: [{ setId: SID, name: 'Scarlet', unlinked: 9, total: 100, collisions: null, omittedProducts: null }] } as never;
    const ui = <><PricingTraySection /><UnlinkedPriceFallback report={report} /></>;
    load(raw(0, { needsOwner: [u] }));
    const a = renderWithProviders(ui);
    await screen.findByTestId('tray-rows');
    expect(screen.getAllByRole('button', { name: /Actualizar este set/ })).toHaveLength(1);
    a.unmount();
    vi.spyOn(tray, 'getPricingTray').mockRejectedValue(new ApiClientError(500, { code: 'INTERNAL', message: 'x' }));
    renderWithProviders(ui);
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Actualizar este set/ })).toHaveLength(1));
    expect(screen.queryByTestId('tray-rows')).toBeNull();
  });
  it('otro rol: no pide ni pinta la bandeja', () => {
    roleState.role = 'operator';
    const get = load(raw(1));
    const { container } = renderWithProviders(<PricingTraySection />);
    expect(container.textContent).toBe('');
    expect(get).not.toHaveBeenCalled();
  });
});
