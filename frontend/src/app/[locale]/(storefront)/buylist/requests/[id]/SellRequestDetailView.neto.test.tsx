/**
 * §NETO-VENDEDOR §2, NV-7 y NV-8 (`docs/API_CONTRACT_NETO_VENDEDOR.md`) · el depósito que lee el vendedor es el que
 * se le va a depositar. Importes del contrato: ofertado 50000, aceptado 40000, envío 18000 (neto ofertado 32000, nuevo
 * 22000). La pantalla NO suma ni resta: pinta `deposit` y `items[].depositCents` tal como llegan.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { SellRequestDetailView } from './SellRequestDetailView';
import * as api from '@/lib/api';
import { setStoredUser } from '@/lib/session';
import type { SellItemDTO, SellOfferPublicDTO, SellRequestDetailDTO } from '@/types/contract';

vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/buylist/requests/sr-1',
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const CARD = {
  id: 'c-1',
  externalId: 'x-1',
  name: 'Charizard VMAX',
  number: '020/189',
  rarity: 'Rare Holo',
  supertype: 'Pokémon',
  subtypes: [],
  setId: 's-1',
  setName: 'Darkness Ablaze',
  setPtcgoCode: null,
  imageSmallUrl: '',
  imageLargeUrl: '',
  availableFinishes: ['holofoil' as const],
};

/** Línea comprada a 500; `depositCents` es lo que el servidor dice que suma. */
function line(over: Partial<SellItemDTO> = {}): SellItemDTO {
  return {
    id: 'a',
    card: CARD,
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'holofoil',
    itemStatus: 'cotizada',
    offerDecision: 'buy',
    offeredPriceCents: 50000,
    quotedPriceCents: 50000,
    ...over,
  };
}

const lineB = (over: Partial<SellItemDTO> = {}) =>
  line({ id: 'b', card: { ...CARD, id: 'c-2', name: 'Snorlax V' }, offeredPriceCents: 30000, quotedPriceCents: 30000, ...over });

function offer(over: Partial<SellOfferPublicDTO> = {}): SellOfferPublicDTO {
  return {
    sentAt: '2026-08-30T18:00:00.000Z',
    grossCents: 50000,
    shippingFeeCents: 18000,
    netCents: 32000,
    acceptDeadlineAt: '2026-09-03T18:00:00.000Z',
    acceptedAt: '2026-09-01T18:00:00.000Z',
    shipDeadlineAt: null,
    sellerShippedDeclaredAt: null,
    carrier: null,
    trackingNumber: null,
    terms: { perLineConditionLabel: 'siempre que llegue en Near Mint', consequence: 'Si no llega en Near Mint no se compra.' },
    lines: [line()],
    ...over,
  };
}

function detail(over: Partial<SellRequestDetailDTO> = {}): SellRequestDetailDTO {
  return {
    sellRequestId: 'sr-1',
    status: 'verificacion',
    isTerminal: false,
    quotedTotalCents: 50000,
    ineRequired: false,
    createdAt: '2026-08-28T14:00:00.000Z',
    items: [line()],
    offer: offer(),
    ...over,
  };
}

type Deposit = NonNullable<SellRequestDetailDTO['deposit']>;
const dep = (over: Partial<Deposit> = {}): Deposit => ({
  state: 'current',
  grossCents: 40000,
  shippingFeeCents: 18000,
  netCents: 22000,
  pendingRevision: false,
  ...over,
});

const lowered = (over: Partial<SellRequestDetailDTO> = {}, d: Partial<Deposit> = {}) =>
  detail({ items: [line({ depositCents: 40000 })], deposit: dep(d), ...over });

async function show(data: SellRequestDetailDTO, locale: 'es' | 'en' = 'es') {
  vi.spyOn(api, 'getSellRequest').mockResolvedValue(data);
  const r = renderWithProviders(<SellRequestDetailView sellRequestId="sr-1" />, locale);
  await screen.findByText(data.sellRequestId);
  return r;
}

const amounts = () => screen.getByTestId('offer-amounts');
/** Las tres filas del bloque, como `[rótulo, cifra]`. */
const rows = () =>
  Array.from(amounts().querySelectorAll('dl > div')).map((d) => [
    d.querySelector('dt')!.textContent,
    d.querySelector('dd')!.textContent,
  ]);

const NOTE = 'Puede cambiar cuando revisemos tus cartas.';
const NOTE_PENDING = 'Cuenta con el nuevo precio propuesto, que aún no aceptas.';

/** Texto de la pantalla sin lo único que puede recordar la cifra vieja. */
function textWithoutHistory() {
  const body = document.body.cloneNode(true) as HTMLElement;
  body.querySelectorAll('[data-testid="deposit-offered"], [data-testid^="deposit-before-"]').forEach((n) => n.remove());
  return body.textContent ?? '';
}

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  setStoredUser({ id: 'u-1', email: 'ash@example.com', name: 'Ash', role: 'customer', locale: 'es', emailVerified: true });
});

describe('§NETO-VENDEDOR · sin cambio de cifra: el bloque de HOY, texto idéntico', () => {
  async function html(data: SellRequestDetailDTO, locale: 'es' | 'en') {
    const { unmount } = await show(data, locale);
    const out = document.body.innerHTML;
    unmount();
    cleanup();
    return out;
  }
  const same = (state: Deposit['state']) => dep({ state, grossCents: 50000, netCents: 32000 });

  it.each([
    ['ofertada (deposit null)', 'ofertada', null],
    ['aceptada sin cambio', 'aceptada', same('current')],
    ['en revisión sin cambio (estimated)', 'verificacion', same('estimated')],
  ] as const)('%s: idéntico al servidor sin el campo, es y en', async (_n, status, deposit) => {
    const base = detail({ status, offer: offer(status === 'ofertada' ? { acceptedAt: null } : {}) });
    for (const locale of ['es', 'en'] as const) {
      const today = await html(base, locale);
      const now = await html({ ...base, deposit, items: [line({ depositCents: deposit ? 50000 : null })] }, locale);
      expect(now).toBe(today);
      expect(now).toContain('MX$320.00');
      expect(now).not.toMatch(/estimad|estimate/i);
    }
  });

  it('campo ausente (API vieja) en una cerrada: como hoy', async () => {
    await show(detail({ status: 'rechazada', isTerminal: true }));
    expect(within(amounts()).getByText('Se te depositan')).toBeInTheDocument();
    expect(screen.queryByText('Lo que te ofrecimos')).toBeNull();
  });
});

describe('§NETO-VENDEDOR · cifra distinta: bloque nuevo', () => {
  it('baja pendiente: estimado 220 y aviso, sin prosa; debajo lo ofrecido', async () => {
    await show(lowered({}, { state: 'estimated', pendingRevision: true }));
    expect(rows()).toEqual([
      ['Valor de tu carta', 'MX$400.00'],
      ['Envío que ponemos nosotros', '− MX$180.00'],
      ['Se te depositarían (estimado)', 'MX$220.00'],
    ]);
    expect(screen.getByText(NOTE_PENDING)).toBeInTheDocument();
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(screen.queryByText(/tarifa fija/)).toBeNull();
    expect(screen.getByTestId('deposit-offered')).toHaveTextContent('Lo que te ofrecimosMX$320.00');
  });

  it('estimado sin baja pendiente: la nota general', async () => {
    await show(lowered({}, { state: 'estimated' }));
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(screen.queryByText(NOTE_PENDING)).toBeNull();
  });

  it.each(['verificacion', 'aprobada'] as const)(
    'baja aceptada (%s): 220; no hay «320» salvo «Lo que te ofrecimos» ni «500» salvo «Antes ofrecimos»',
    async (status) => {
      await show(
        lowered({
          status,
          items: [
            line({
              depositCents: 40000,
              revision: { state: 'accepted', proposedCents: 40000, previousCents: 50000, proposedAt: null, expiresAt: null },
            }),
          ],
        }),
      );
      expect(screen.getByTestId('offer-net')).toHaveTextContent('MX$220.00');
      expect(within(amounts()).getByText('Se te depositan')).toBeInTheDocument();
      expect(screen.getByText(/Su costo, MX\$180\.00, .*se te deposita es MX\$220\.00/)).toBeInTheDocument();
      const lines = screen.getAllByTestId('deposit-line-a'); // lista de la oferta y «Tus cartas»
      expect(lines).toHaveLength(2);
      lines.forEach((l) => expect(l).toHaveTextContent('MX$400.00'));
      screen.getAllByTestId('deposit-before-a').forEach((n) => expect(n).toHaveTextContent('Antes ofrecimos MX$500.00'));
      expect(textWithoutHistory()).not.toContain('320');
      expect(textWithoutHistory()).not.toContain('500');
    },
  );

  it.each(['declined', 'expired'] as const)(
    'baja %s: esa carta «No entra en el depósito», sin cifra',
    async (state) => {
      const items = [
        line({
          depositCents: 0,
          revision: { state, proposedCents: 40000, previousCents: 50000, proposedAt: null, expiresAt: null },
        }),
        lineB({ depositCents: 30000 }),
      ];
      await show(
        detail({
          items,
          offer: offer({ grossCents: 80000, netCents: 62000, lines: [line(), lineB()] }),
          deposit: dep({ grossCents: 30000, netCents: 12000 }),
        }),
      );
      expect(rows()[0]).toEqual(['Valor de tu carta', 'MX$300.00']);
      expect(screen.getByTestId('offer-net')).toHaveTextContent('MX$120.00');
      expect(screen.getAllByText('No entra en el depósito').length).toBeGreaterThan(0);
      expect(screen.queryByTestId('deposit-before-a')).toBeNull();
      // La otra carta, como hoy.
      expect(screen.queryByTestId('deposit-line-b')).toBeNull();
      expect(screen.getAllByText('MX$300.00').length).toBeGreaterThan(1);
      expect(textWithoutHistory()).not.toContain('MX$500.00');
    },
  );

  it('línea con importe distinto: no se pinta BuylistBreakdown (ni el de lo recibido)', async () => {
    const breakdown = {
      marketMxnCents: 90000,
      languagePenalty: { pct: 10, cents: -9000 },
      adjustedMarketCents: 81000,
      curveBp: 6000,
      cap: null,
      finalOfferCents: 50000,
    };
    const es = {
      language: 'es' as const,
      breakdown,
      receivedLanguage: 'en' as const,
      receivedVersionSet: true,
      receivedBreakdown: { ...breakdown, finalOfferCents: 40000 },
    };
    await show(lowered({ items: [line({ ...es, depositCents: 40000 })] }));
    expect(screen.queryByTestId('buylist-breakdown')).toBeNull();
  });

  it('entrega en persona: sin renglón de envío ni prosa de guía', async () => {
    await show(lowered({ deliveryMode: 'in_person' }, { shippingFeeCents: 0, netCents: 40000 }));
    expect(rows()).toEqual([
      ['Valor de tu carta', 'MX$400.00'],
      ['Se te depositan', 'MX$400.00'],
    ]);
    expect(screen.queryByText(/tarifa fija/)).toBeNull();
  });
});

describe('§NETO-VENDEDOR · pagada y cerrada', () => {
  const paid = { status: 'pagada', isTerminal: true } as const;

  it('pagada: lo sellado, «Te depositamos», sin prosa', async () => {
    await show(lowered(paid, { state: 'paid' }));
    expect(rows()[2]).toEqual(['Te depositamos', 'MX$220.00']);
    expect(screen.queryByText(/tarifa fija/)).toBeNull();
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(screen.getByTestId('deposit-offered')).toHaveTextContent('MX$320.00');
  });

  it('pagada con la cifra igual: bloque nuevo, sin «Lo que te ofrecimos»', async () => {
    await show(detail({ ...paid, deposit: dep({ state: 'paid', grossCents: 50000, netCents: 32000 }) }));
    expect(rows()[2]).toEqual(['Te depositamos', 'MX$320.00']);
    expect(screen.queryByTestId('deposit-offered')).toBeNull();
    expect(screen.queryByText(/tarifa fija/)).toBeNull();
  });

  it('pagada con totales incoherentes: solo el neto; las líneas como hoy', async () => {
    await show(
      detail({
        ...paid,
        items: [line({ depositCents: null })],
        deposit: dep({ state: 'paid', grossCents: null, shippingFeeCents: null, netCents: 22000 }),
      }),
    );
    expect(rows()).toEqual([['Te depositamos', 'MX$220.00']]);
    expect(screen.queryByTestId('deposit-line-a')).toBeNull();
  });

  it('pagada sin oferta: el bloque con lo sellado', async () => {
    await show(lowered({ ...paid, offer: null }, { state: 'paid' }));
    expect(rows().map((r) => r[1])).toEqual(['MX$400.00', '− MX$180.00', 'MX$220.00']);
    expect(screen.queryByTestId('deposit-offered')).toBeNull();
  });

  it.each(['rechazada', 'abandonada', 'expirada', 'pagada'] as const)(
    '%s sin dato (deposit null): cifras de la oferta, «Lo que te ofrecimos», sin prosa',
    async (status) => {
      await show(detail({ status, isTerminal: true, expiredReason: status === 'expirada' ? 'not_shipped' : null, deposit: null }));
      expect(rows()).toEqual([
        ['Valor de tu carta', 'MX$500.00'],
        ['Envío que ponemos nosotros', '− MX$180.00'],
        ['Lo que te ofrecimos', 'MX$320.00'],
      ]);
      expect(screen.queryByText(/tarifa fija/)).toBeNull();
      expect(screen.queryByText('Se te depositan')).toBeNull();
    },
  );
});

describe('§NETO-VENDEDOR · NV-8 y EN', () => {
  it('NV-8: bruto, envío y neto salen los tres de `deposit`', async () => {
    await show(lowered({}, { grossCents: 41000, shippingFeeCents: 17000, netCents: 24000 }));
    expect(rows().map((r) => r[1])).toEqual(['MX$410.00', '− MX$170.00', 'MX$240.00']);
  });

  it('EN: baja pendiente', async () => {
    await show(lowered({}, { state: 'estimated', pendingRevision: true }), 'en');
    expect(screen.getByText('You would receive (estimate)')).toBeInTheDocument();
    expect(screen.getByText('Includes the proposed new price, which you have not accepted yet.')).toBeInTheDocument();
    expect(screen.getByText('What we offered you')).toBeInTheDocument();
    expect(screen.getAllByTestId('deposit-before-a')[0]).toHaveTextContent('We previously offered MX$500.00');
  });

  it('EN: estimado general y carta fuera', async () => {
    await show(lowered({ items: [line({ depositCents: 0 })] }, { state: 'estimated' }), 'en');
    expect(screen.getByText('It may change once we check your cards.')).toBeInTheDocument();
    expect(screen.getAllByText('Not part of the deposit').length).toBeGreaterThan(0);
  });

  it('EN: pagada', async () => {
    await show(lowered(paid(), { state: 'paid' }), 'en');
    expect(screen.getByText('We deposited to you')).toBeInTheDocument();
  });
});

function paid() {
  return { status: 'pagada', isTerminal: true } as const;
}
