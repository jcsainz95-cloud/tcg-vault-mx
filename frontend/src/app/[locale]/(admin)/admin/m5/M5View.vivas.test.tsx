import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { M5View, M5_STATUS_TAB, m5TabOf } from './M5View';
import es from '../../../../../../messages/es.json';
import en from '../../../../../../messages/en.json';
import * as api from '@/lib/api';
import type { AdminBuylistDTO, SellRequestStatus } from '@/types/contract';
import { mockAdminBuylistDTO as srv } from '@/lib/mock/fixtures';

/**
 * §M5-VIVAS (`docs/API_CONTRACT_M5_VIVAS.md`, MV-1..MV-9): las pestañas operativas salen de TODAS las solicitudes vivas.
 * El servidor falso pagina como el real (20 por defecto, `createdAt desc`, `live`/`userId`/`inboundLabelAlert`).
 */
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
const params = { value: '' };
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams(params.value),
}));

const TAB = es.admin.m5.tabs as Record<string, string>;
const OP = ['por_ofertar', 'con_vendedor', 'verificando', 'por_pagar'] as const;

/** `n` = antigüedad: 0 es la más NUEVA. */
function row(n: number, status: SellRequestStatus, extra: Partial<AdminBuylistDTO> = {}): AdminBuylistDTO {
  const id = `sr-${String(n).padStart(4, '0')}`;
  return {
    ...srv({
      id, userId: `u-${n}`, seller: { id: `u-${n}`, name: `Vendedor ${String(n).padStart(4, '0')}`, email: `v${n}@example.com` },
      status, quotedTotalCents: 10_000, createdAt: new Date(Date.UTC(2026, 8, 30) - n * 60_000).toISOString(),
      receivedAt: null, verifiedAt: null, approvedTotalCents: null, offerSentAt: null, items: [],
    }),
    ...extra,
  };
}

type Filters = NonNullable<Parameters<typeof api.getAdminBuylist>[0]>;
function server(rows: () => AdminBuylistDTO[], hook?: (f: Filters, call: number) => void) {
  let call = 0;
  return vi.spyOn(api, 'getAdminBuylist').mockImplementation(async (f: Filters = {}) => {
    hook?.(f, ++call);
    let data = rows();
    if (f.live !== undefined) data = data.filter((r) => r.isTerminal !== f.live);
    if (f.userId) data = data.filter((r) => r.userId === f.userId);
    if (f.inboundLabelAlert) data = data.filter((r) => !!r.inboundShipment?.labelAlert);
    const page = f.page ?? 1;
    const pageSize = f.pageSize ?? 20;
    return { data: data.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: data.length };
  });
}

// Por el DOM y no por `getByRole`: con cientos de fichas pintadas, la consulta por rol tarda segundos en jsdom.
const tabEl = (key: string, labels: Record<string, string> = TAB) => {
  const el = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((b) => b.textContent?.startsWith(labels[key]));
  if (!el) throw new Error(`sin pestaña ${key}`);
  return el;
};
const count = (key: string) => Number(tabEl(key).querySelector('span')?.textContent ?? Number.NaN);
const counts = () => OP.map(count);
async function loaded(expected: number) {
  await waitFor(() => expect(counts().reduce((a, b) => a + b, 0)).toBe(expected), { timeout: 8000 });
}
const openTab = (key: string) => fireEvent.click(tabEl(key));
// También por el DOM: `getByLabelText` sobre ~12 000 nodos no termina en minutos.
const search = (text: string) =>
  fireEvent.change(document.querySelector(`input[placeholder="${es.admin.searchGlobal}"]`)!, { target: { value: text } });

/** §M5-POR-PAGAR: «Por pagar» sale de `isPayable` (servidor), no del estado. */
const payable = { isPayable: true } as const;
/** 24 cotizadas nuevas + la más antigua en `aprobada` pagable. */
const twentyFive = () => [...Array.from({ length: 24 }, (_, i) => row(i, 'cotizada')), row(24, 'aprobada', payable)];

beforeEach(() => {
  vi.restoreAllMocks();
  params.value = '';
});

describe('§M5-VIVAS', () => {
  it('MV-1: con 25 solicitudes, la más antigua en `aprobada` pagable aparece en «Por pagar»', async () => {
    server(twentyFive);
    renderWithProviders(<M5View />, 'es');
    await loaded(25);
    openTab('por_pagar');
    expect(await screen.findByText('sr-0024')).toBeInTheDocument();
    expect(count('por_pagar')).toBe(1);
  });

  it('MV-2: el buscador la encuentra por id completo y por nombre del vendedor', async () => {
    server(twentyFive);
    renderWithProviders(<M5View />, 'es');
    await loaded(25);
    openTab('por_pagar');
    for (const term of ['sr-0024', 'Vendedor 0024']) {
      search(term);
      expect(await screen.findByText('sr-0024')).toBeInTheDocument();
      expect(counts()).toEqual([0, 0, 0, 1]);
    }
  });

  it('MV-3: con 230 vivas se piden 3 páginas de 100 y están las 230', async () => {
    const rows = [row(0, 'cotizada'), ...Array.from({ length: 229 }, (_, i) => row(i + 1, 'aceptada'))];
    const spy = server(() => rows);
    renderWithProviders(<M5View />, 'es');
    await loaded(230);
    expect(spy.mock.calls.map((c) => c[0])).toEqual([1, 2, 3].map((page) => ({ live: true, page, pageSize: 100 })));
    search('sr-0229');
    expect(counts()).toEqual([0, 1, 0, 0]);
  }, 20_000);

  it('MV-4: la suma de los cuatro contadores es el `total` de `live=true`', async () => {
    // Los 11 del contrato, derivados del mapa total (`Record<SellRequestStatus, …>`): aquí no se transcribe ninguna lista.
    const statuses = Object.keys(M5_STATUS_TAB) as SellRequestStatus[];
    expect(statuses).toHaveLength(11);
    const rows = Array.from({ length: 44 }, (_, i) => row(i, statuses[i % statuses.length]));
    server(() => rows);
    renderWithProviders(<M5View />, 'es');
    await loaded(28);
    const live = rows.filter((r) => !r.isTerminal);
    expect(counts()).toEqual(OP.map((tab) => live.filter((r) => m5TabOf(r) === tab).length));
  });

  it('MV-5: cerradas más nuevas que una viva no la desplazan', async () => {
    const rows = [...Array.from({ length: 30 }, (_, i) => row(i, 'pagada')), row(30, 'aprobada', payable)];
    server(() => rows);
    renderWithProviders(<M5View />, 'es');
    await loaded(1);
    openTab('por_pagar');
    expect(await screen.findByText('sr-0030')).toBeInTheDocument();
  });

  it('MV-6: si falla la página 2 hay error y no se pintan contadores; reintentar lee todo', async () => {
    const rows = Array.from({ length: 130 }, (_, i) => row(i, i === 0 ? 'cotizada' : 'aceptada'));
    let broken = true;
    server(() => rows, (f) => {
      if (broken && f.page === 2) throw new Error('boom');
    });
    renderWithProviders(<M5View />, 'es');
    expect(await screen.findByRole('alert')).toHaveTextContent(es.common.errorTitle);
    for (const key of OP) expect(tabEl(key).textContent).toBe(TAB[key]);
    expect(screen.queryByText('sr-0000')).not.toBeInTheDocument();
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: es.common.retry }));
    await loaded(130);
  }, 20_000);

  it.each(['alta', 'cierre'] as const)(
    'MV-7: un %s entre páginas se relee una vez, sin duplicados, omisiones ni aviso',
    async (kind) => {
      let rows = Array.from({ length: 130 }, (_, i) => row(i + 1, i === 0 ? 'cotizada' : 'aceptada'));
      const spy = server(() => rows, (_f, call) => {
        if (call !== 2) return;
        rows = kind === 'alta' ? [row(0, 'cotizada'), ...rows] : rows.filter((_, i) => i !== 1);
      });
      renderWithProviders(<M5View />, 'es');
      await loaded(kind === 'alta' ? 131 : 129);
      expect(spy).toHaveBeenCalledTimes(4);
      expect(screen.queryByTestId('m5-list-changed')).not.toBeInTheDocument();
      // La que el corrimiento habría saltado (la fila 101 de la primera lectura) está.
      search('sr-0101');
      expect(counts()).toEqual([0, 1, 0, 0]);
    },
    20_000,
  );

  it.each(['es', 'en'] as const)('MV-7 (%s): si el desajuste persiste, se muestra lo leído CON el aviso', async (locale) => {
    const rows = Array.from({ length: 130 }, (_, i) => row(i, i === 0 ? 'cotizada' : 'aceptada'));
    // La página 2 repite la última fila de la 1 en las dos lecturas: mismo total, un repetido y una omisión.
    const spy = vi.spyOn(api, 'getAdminBuylist').mockImplementation(async (f: Filters = {}) => {
      const page = f.page ?? 1;
      return { data: page === 1 ? rows.slice(0, 100) : rows.slice(99, 129), page, pageSize: 100, total: 130 };
    });
    renderWithProviders(<M5View />, locale);
    const notice = await screen.findByTestId('m5-list-changed', {}, { timeout: 8000 });
    expect(notice).toHaveTextContent(
      locale === 'es'
        ? 'La lista cambió mientras se cargaba. Actualiza la página.'
        : 'The list changed while loading. Refresh the page.',
    );
    expect(spy).toHaveBeenCalledTimes(4);
    const m = locale === 'es' ? es : en;
    const n = (key: (typeof OP)[number]) => tabEl(key, m.admin.m5.tabs).querySelector('span')?.textContent;
    expect(OP.map(n)).toEqual(['1', '128', '0', '0']);
  }, 20_000);

  it('MV-8: con filtro de cliente salen las que pasan de la fila 100', async () => {
    params.value = 'userId=u-cliente';
    const mine = Array.from({ length: 130 }, (_, i) => row(i, i === 129 ? 'aprobada' : i === 0 ? 'cotizada' : 'aceptada', { userId: 'u-cliente', ...(i === 129 ? payable : {}) }));
    const spy = server(() => [row(500, 'cotizada'), ...mine]);
    renderWithProviders(<M5View />, 'es');
    await loaded(130);
    expect(spy).toHaveBeenCalledWith({ userId: 'u-cliente', live: true, page: 2, pageSize: 100 });
    openTab('por_pagar');
    expect(await screen.findByText('sr-0129')).toBeInTheDocument();
  }, 20_000);

  it('MV-8: con filtro de alerta de guía salen las que pasan de la fila 100', async () => {
    const alerted = { inboundShipment: { labelAlert: { since: '2026-09-01T00:00:00.000Z' } } } as unknown as Partial<AdminBuylistDTO>;
    // La alerta es solo un dato de filtro aquí: la fila no la pinta (sin `inboundShipment` en la respuesta).
    const rows = Array.from({ length: 130 }, (_, i) => row(i, i === 129 ? 'aprobada' : i === 0 ? 'cotizada' : 'aceptada', i === 129 ? payable : {}));
    const spy = vi.spyOn(api, 'getAdminBuylist').mockImplementation(async (f: Filters = {}) => {
      const data = f.inboundLabelAlert ? rows : rows.slice(0, 1).map((r) => ({ ...r, ...alerted, inboundShipment: null }));
      const page = f.page ?? 1;
      const pageSize = f.pageSize ?? 20;
      return { data: data.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: data.length };
    });
    renderWithProviders(<M5View />, 'es');
    await loaded(1);
    fireEvent.click(screen.getByRole('checkbox', { name: es.admin.m5.inbound.alertFilter }));
    await loaded(130);
    expect(spy).toHaveBeenCalledWith({ inboundLabelAlert: true, live: true, page: 2, pageSize: 100 });
    openTab('por_pagar');
    expect(await screen.findByText('sr-0129')).toBeInTheDocument();
  }, 20_000);

  it.each([
    ['la respuesta dice `requestClosed`', true],
    ['sin `requestClosed`, su ausencia en la lista recargada entera', undefined],
  ] as const)('regla 6: el cierre se confirma porque %s', async (_name, requestClosed) => {
    const line = {
      id: 'it-a', productType: 'raw', finish: 'normal', quotedPriceCents: 10_000, offeredPriceCents: 8_000, offerDecision: 'buy',
      itemStatus: 'recibida',
      card: { id: 'c', externalId: 'c', name: 'Alakazam', number: '1', rarity: 'Rare', supertype: 'Pokémon', subtypes: [], setId: 's', setName: 'S', imageSmallUrl: '', imageLargeUrl: '', availableFinishes: ['normal'] },
    } as unknown as AdminBuylistDTO['items'][number];
    let rows = [row(0, 'verificacion', { items: [line] })];
    server(() => rows);
    vi.spyOn(api, 'rejectBuylistItems').mockImplementation(async () => {
      rows = [{ ...rows[0], status: 'rechazada', isTerminal: true }];
      return { requestClosed } as Awaited<ReturnType<typeof api.rejectBuylistItems>>;
    });
    renderWithProviders(<M5View />, 'es');
    await loaded(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Rechazar todas (1)' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByTestId('m5-bulk-cause-condition_mismatch'));
    fireEvent.click(within(dialog).getByTestId('m5-bulk-confirm'));
    expect(await screen.findByTestId('m5-page-notice')).toHaveTextContent(es.admin.m5.bulkReject.closed);
    await loaded(0);
    expect(screen.queryByText('sr-0000')).not.toBeInTheDocument();
  });

  it.each([
    ['el servidor dice `requestClosed: false` aunque ya no esté', false, 'ok'],
    ['falta `requestClosed` y la recarga quedó incompleta (lista que se movió)', undefined, 'changed'],
    ['falta `requestClosed` y la recarga falló', undefined, 'error'],
  ] as const)('regla 6: NO se anuncia el cierre si %s', async (_name, requestClosed, reload) => {
    const line = {
      id: 'it-a', productType: 'raw', finish: 'normal', quotedPriceCents: 10_000, offeredPriceCents: 8_000, offerDecision: 'buy',
      itemStatus: 'recibida',
      card: { id: 'c', externalId: 'c', name: 'Alakazam', number: '1', rarity: 'Rare', supertype: 'Pokémon', subtypes: [], setId: 's', setName: 'S', imageSmallUrl: '', imageLargeUrl: '', availableFinishes: ['normal'] },
    } as unknown as AdminBuylistDTO['items'][number];
    const rows = [row(0, 'verificacion', { items: [line] })];
    let after = false;
    vi.spyOn(api, 'getAdminBuylist').mockImplementation(async (f: Filters = {}) => {
      if (after && reload === 'error') throw new Error('boom');
      const data = after ? [] : rows;
      return { data, page: f.page ?? 1, pageSize: 100, total: after && reload === 'changed' ? 1 : data.length };
    });
    vi.spyOn(api, 'rejectBuylistItems').mockImplementation(async () => {
      after = true;
      return { requestClosed } as Awaited<ReturnType<typeof api.rejectBuylistItems>>;
    });
    renderWithProviders(<M5View />, 'es');
    await loaded(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Rechazar todas (1)' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByTestId('m5-bulk-cause-condition_mismatch'));
    fireEvent.click(within(dialog).getByTestId('m5-bulk-confirm'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 80));
    expect(screen.queryByTestId('m5-page-notice')).not.toBeInTheDocument();
  });

  it('MV-9: «Cerradas» pide y muestra lo mismo que hoy (paginada de 25, live=false)', async () => {
    const rows = [...Array.from({ length: 30 }, (_, i) => row(i, 'pagada')), row(30, 'aprobada')];
    const spy = server(() => rows);
    renderWithProviders(<M5View />, 'es');
    fireEvent.click(screen.getByRole('tab', { name: new RegExp(`^${TAB.cerradas}`) }));
    expect(await screen.findByText('sr-0024')).toBeInTheDocument();
    expect(screen.queryByText('sr-0025')).not.toBeInTheDocument();
    expect(count('cerradas')).toBe(30);
    const closed = spy.mock.calls.map((c) => c[0]).filter((f) => f?.live === false);
    expect(closed).toEqual([
      { live: false, page: 1, pageSize: 25, q: undefined, from: undefined, to: undefined, minCents: undefined, maxCents: undefined, userId: undefined },
    ]);
  });

  it('la rama de mocks de `getAdminBuylist` respeta `live=true` y pagina', async () => {
    const all = await api.getAdminBuylist({ pageSize: 100 });
    const live = await api.getAdminBuylist({ live: true, page: 1, pageSize: 100 });
    expect(live.total).toBe(all.data.filter((r) => !r.isTerminal).length);
    expect(live.data.every((r) => !r.isTerminal)).toBe(true);
  });
});
