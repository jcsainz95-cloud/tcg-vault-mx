import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { M5View } from './M5View';
import es from '../../../../../../messages/es.json';
import en from '../../../../../../messages/en.json';
import * as api from '@/lib/api';
import type { AdminBuylistDTO, SellRequestStatus } from '@/types/contract';
import { mockAdminBuylistDTO as srv } from '@/lib/mock/fixtures';

/**
 * §M5-POR-PAGAR (`docs/API_CONTRACT_M5_POR_PAGAR.md`, MP-1..MP-10): «Por pagar» = lo que el servidor marca `isPayable`.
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

const OP = ['por_ofertar', 'con_vendedor', 'verificando', 'por_pagar'] as const;
type OpTab = (typeof OP)[number];

const line = (id: string, itemStatus: string) =>
  ({
    id, productType: 'raw', finish: 'normal', quotedPriceCents: 10_000, offeredPriceCents: 8_000, offerDecision: 'buy', itemStatus,
    card: { id: 'c', externalId: 'c', name: 'Alakazam', number: '1', rarity: 'Rare', supertype: 'Pokémon', subtypes: [], setId: 's', setName: 'S', imageSmallUrl: '', imageLargeUrl: '', availableFinishes: ['normal'] },
  }) as unknown as AdminBuylistDTO['items'][number];

const payout = (isFinal: boolean) => ({ grossCents: 8_000, shippingFeeCents: 1_000, netCents: 7_000, isFinal, clabeOnFile: true });

function row(id: string, status: SellRequestStatus, extra: Partial<AdminBuylistDTO> = {}): AdminBuylistDTO {
  return {
    ...srv({
      id, userId: 'u-1', seller: { id: 'u-1', name: 'Vendedor', email: 'v@example.com' }, status,
      quotedTotalCents: 10_000, createdAt: '2026-09-30T00:00:00.000Z',
      receivedAt: null, verifiedAt: null, approvedTotalCents: null, offerSentAt: null, items: [],
    }),
    ...extra,
  };
}
/** En revisión y ya pagable según el servidor. */
const ready = (id: string, status: 'verificacion' | 'aprobada' = 'verificacion') =>
  row(id, status, { isPayable: true, approvedTotalCents: 8_000, items: [line(`${id}-a`, 'aprobada')], payout: payout(true) });
/** 1 de 2 compradas decidida: ya hay total aprobado y NO es pagable. */
const half = (id: string) =>
  row(id, 'verificacion', {
    isPayable: false, approvedTotalCents: 8_000, pendingDecisionItemCount: 1,
    items: [line(`${id}-a`, 'aprobada'), line(`${id}-b`, 'recibida')], payout: payout(false),
  });

function server(rows: () => AdminBuylistDTO[]) {
  return vi.spyOn(api, 'getAdminBuylist').mockImplementation(async (f = {}) => {
    const data = rows().filter((r) => !f.userId || r.userId === f.userId);
    return { data, page: 1, pageSize: 100, total: data.length };
  });
}

const tabEl = (key: string, m: typeof es = es) => {
  const label = (m.admin.m5.tabs as Record<string, string>)[key];
  const el = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((b) => b.textContent?.startsWith(label));
  if (!el) throw new Error(`sin pestaña ${key}`);
  return el;
};
const count = (key: OpTab, m: typeof es = es) => Number(tabEl(key, m).querySelector('span')?.textContent ?? Number.NaN);
const counts = (m: typeof es = es) => OP.map((k) => count(k, m));
const loaded = (expected: number, m: typeof es = es) =>
  waitFor(() => expect(counts(m).reduce((a, b) => a + b, 0)).toBe(expected));
const openTab = (key: OpTab, m: typeof es = es) => fireEvent.click(tabEl(key, m));
const cards = () => [...document.querySelectorAll('[data-testid^="m5-request-"]')].map((e) => e.getAttribute('data-testid')!.slice('m5-request-'.length));
const card = (id: string) => screen.getByTestId(`m5-request-${id}`);
const selected = () => OP.find((k) => tabEl(k).getAttribute('aria-selected') === 'true');

/** Decide la carta que falta de `id` (acción real de la ficha) ⇒ M5 recarga la lista. */
async function decideLast(id: string) {
  fireEvent.click(within(card(id)).getByRole('button', { name: /^Rechazar todas/ }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByTestId('m5-bulk-cause-condition_mismatch'));
  fireEvent.click(within(dialog).getByTestId('m5-bulk-confirm'));
}
function decidable(rows: { current: AdminBuylistDTO[] }, id: string) {
  server(() => rows.current);
  vi.spyOn(api, 'rejectBuylistItems').mockImplementation(async () => {
    rows.current = rows.current.map((r) => (r.id === id ? ready(id) : r));
    return { requestClosed: false } as Awaited<ReturnType<typeof api.rejectBuylistItems>>;
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
  params.value = '';
});

describe('§M5-POR-PAGAR', () => {
  it('MP-1: una `verificacion` pagable está en «Por pagar» y no en «Verificando»', async () => {
    server(() => [ready('sr-v')]);
    renderWithProviders(<M5View />, 'es');
    await loaded(1);
    expect(counts()).toEqual([0, 0, 0, 1]);
    openTab('por_pagar');
    expect(cards()).toEqual(['sr-v']);
    openTab('verificando');
    expect(cards()).toEqual([]);
  });

  it('MP-2: una `aprobada` con `isPayable:false` está en «Verificando»', async () => {
    server(() => [row('sr-a', 'aprobada', { isPayable: false })]);
    renderWithProviders(<M5View />, 'es');
    await loaded(1);
    expect(counts()).toEqual([0, 0, 1, 0]);
    openTab('verificando');
    expect(cards()).toEqual(['sr-a']);
  });

  it('MP-3 y MP-9: 1 de 2 decididas está en «Verificando»; al decidir la otra pasa a «Por pagar», con aviso y sin saltar sola', async () => {
    const rows = { current: [half('sr-h')] };
    decidable(rows, 'sr-h');
    renderWithProviders(<M5View />, 'es');
    await loaded(1);
    expect(counts()).toEqual([0, 0, 1, 0]);
    expect(screen.queryByTestId('m5-ready-notice')).not.toBeInTheDocument();
    await decideLast('sr-h'); // la pestaña es la automática: el operador no pulsó ninguna
    const notice = await screen.findByTestId('m5-ready-notice');
    expect(notice).toHaveTextContent('La solicitud sr-h ya está lista para pagar.');
    expect(counts()).toEqual([0, 0, 0, 1]);
    expect(selected()).toBe('verificando');
    fireEvent.click(within(notice).getByRole('button', { name: 'Ir a «Por pagar»' }));
    expect(selected()).toBe('por_pagar');
    expect(cards()).toEqual(['sr-h']);
    expect(screen.queryByTestId('m5-ready-notice')).not.toBeInTheDocument();
  });

  it('MP-9: con «Verificando» elegida a mano, el aviso también sale', async () => {
    const rows = { current: [row('sr-c', 'cotizada'), half('sr-h')] };
    decidable(rows, 'sr-h');
    renderWithProviders(<M5View />, 'es');
    await loaded(2);
    openTab('verificando');
    await decideLast('sr-h');
    expect(await screen.findByTestId('m5-ready-notice')).toHaveTextContent('La solicitud sr-h ya está lista para pagar.');
    expect(selected()).toBe('verificando');
  });

  it.each([
    ['ausente', undefined],
    ['no booleano', 'true'],
  ])('MP-4 (%s): sin el dato se queda en «Verificando», pago apagado y «Por pagar» avisa aunque haya otras listas', async (_n, value) => {
    const unknown = { ...ready('sr-u'), isPayable: value } as unknown as AdminBuylistDTO;
    if (value === undefined) delete (unknown as Partial<AdminBuylistDTO>).isPayable;
    server(() => [unknown, ready('sr-ok', 'aprobada')]);
    renderWithProviders(<M5View />, 'es');
    await loaded(2);
    expect(counts()).toEqual([0, 0, 1, 1]);
    openTab('verificando');
    expect(cards()).toEqual(['sr-u']);
    expect(within(card('sr-u')).getByRole('button', { name: es.admin.m5.paySpei })).toBeDisabled();
    openTab('por_pagar');
    expect(cards()).toEqual(['sr-ok']);
    expect(screen.getByTestId('m5-pay-unconfirmed')).toHaveTextContent(
      'No se pudo confirmar qué está listo para pagar. Actualiza la página.',
    );
  });

  it('MP-4 (en): el aviso en inglés', async () => {
    const unknown = { ...ready('sr-u', 'aprobada') } as Partial<AdminBuylistDTO> as AdminBuylistDTO;
    delete (unknown as Partial<AdminBuylistDTO>).isPayable;
    server(() => [unknown]);
    renderWithProviders(<M5View />, 'en');
    await loaded(1, en);
    openTab('por_pagar', en);
    expect(screen.getByTestId('m5-pay-unconfirmed')).toHaveTextContent('Couldn’t confirm what is ready to pay. Refresh the page.');
  });

  it('MP-5: con `isPayable:false` y sin ausentes no hay aviso', async () => {
    server(() => [half('sr-h'), row('sr-a', 'aprobada', { isPayable: false })]);
    renderWithProviders(<M5View />, 'es');
    await loaded(2);
    openTab('por_pagar');
    expect(screen.queryByTestId('m5-pay-unconfirmed')).not.toBeInTheDocument();
  });

  it('MP-6: una `pagada` con `isPayable:true` falso no está en ninguna pestaña viva', async () => {
    server(() => [row('sr-p', 'pagada', { isPayable: true }), row('sr-c', 'cotizada')]);
    renderWithProviders(<M5View />, 'es');
    await loaded(1);
    expect(counts()).toEqual([1, 0, 0, 0]);
    for (const key of OP) {
      openTab(key);
      expect(cards()).not.toContain('sr-p');
    }
  });

  it.each([
    ['sin filtro', ''],
    ['con filtro de cliente', 'userId=u-1'],
  ])('MP-7 (%s): contadores = filas de su pestaña y suman el total', async (_n, qs) => {
    params.value = qs;
    const rows = [
      row('sr-1', 'cotizada'), row('sr-2', 'aceptada'), row('sr-3', 'recibida'), half('sr-4'),
      row('sr-5', 'aprobada', { isPayable: false }), ready('sr-6'), ready('sr-7', 'aprobada'),
    ];
    server(() => [...rows, { ...row('sr-x', 'cotizada'), userId: 'u-otro' }]);
    renderWithProviders(<M5View />, 'es');
    const mine = qs ? [['sr-1'], ['sr-2'], ['sr-3', 'sr-4', 'sr-5'], ['sr-6', 'sr-7']] : [['sr-1', 'sr-x'], ['sr-2'], ['sr-3', 'sr-4', 'sr-5'], ['sr-6', 'sr-7']];
    const total = qs ? 7 : 8;
    await loaded(total);
    expect(counts()).toEqual(mine.map((ids) => ids.length));
    OP.forEach((key, i) => {
      openTab(key);
      expect(cards()).toEqual(mine[i]);
    });
  });

  it('MP-10: toda tarjeta de «Por pagar» dice «Se deposita», nunca «(estimado)»', async () => {
    server(() => [half('sr-h'), ready('sr-1'), ready('sr-2', 'aprobada')]);
    renderWithProviders(<M5View />, 'es');
    await loaded(3);
    openTab('por_pagar');
    expect(cards()).toEqual(['sr-1', 'sr-2']);
    for (const id of cards()) {
      const bar = within(card(id));
      expect(bar.getAllByText('Se deposita').length).toBeGreaterThan(0);
      expect(card(id).textContent).not.toContain('(estimado)');
    }
  });
});
