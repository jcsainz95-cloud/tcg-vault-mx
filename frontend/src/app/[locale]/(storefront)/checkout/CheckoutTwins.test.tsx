import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { setStoredUser } from '@/lib/session';
import type { GuestCheckoutQuoteResponse, GuestCheckoutSessionResponse, UserDTO } from '@/types/contract';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/checkout',
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return { ...actual, createCheckoutSession: vi.fn(), createGuestCheckoutSession: vi.fn(), getGuestCheckoutQuote: vi.fn(), getPublicShippingRule: vi.fn(actual.getPublicShippingRule), listAddresses: vi.fn(actual.listAddresses) };
});

import { createCheckoutSession, createGuestCheckoutSession, getGuestCheckoutQuote, getPublicShippingRule, listAddresses } from '@/lib/api';
import { mockListings, orderItemCard } from '@/lib/mock/fixtures';
import { ApiClientError } from '@/lib/api-client';
import { CheckoutView } from './CheckoutView';
import { TrackingPageClient } from '../../pedido/TrackingPageClient';
import { announcePruned, clearUnavailableNotice, subscribePruned } from './unavailable-notice';
import { clearAccessoryNotices } from './accessory-notice';
import { setCheckoutViewport } from './test-viewport';
import { consumeGuest3dsReturn } from './guest-3ds-return';
import { IDS_EN } from '@/test/ids-defaults';

/**
 * ─────────────────────────────────────────────────────────────────────────────────────────
 * Candado de `docs/API_CONTRACT_GEMELAS.md` (§2–§4): dos pestañas de invitado. La «otra pestaña»
 * se representa escribiendo en el `localStorage` compartido y emitiendo su evento `storage`.
 * Las llaves van escritas a mano: este archivo también debe correr contra el código SIN el arreglo.
 * ─────────────────────────────────────────────────────────────────────────────────────────
 */
setCheckoutViewport('desktop');

const PREFIX = 'tcg.guestAttempt.';
const PIECE = 'inv-1002';
const NEW = 'inv-nueva';
const ENTRY_KEYS = ['accessoryIds', 'attemptId', 'deckSlugs', 'expiresAt', 'inventoryItemIds', 'paymentIntentId', 'reservedUntil'];
const inMin = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

type Entry = { attemptId: string; inventoryItemIds: string[]; accessoryIds: string[]; deckSlugs: string[]; reservedUntil?: string; expiresAt: string };

function registry(): Entry[] {
  return Object.keys(window.localStorage)
    .filter((k) => k.startsWith(PREFIX))
    .map((k) => JSON.parse(window.localStorage.getItem(k)!) as Entry);
}
function otherTabWrites(over: Partial<Entry> = {}) {
  const e: Entry = { attemptId: 'otra', inventoryItemIds: [PIECE], accessoryIds: [], deckSlugs: [], expiresAt: inMin(70), ...over };
  window.localStorage.setItem(PREFIX + e.attemptId, JSON.stringify(e));
  window.dispatchEvent(new StorageEvent('storage', { key: PREFIX + e.attemptId }));
}
function otherTabRemoves(attemptId = 'otra') {
  window.localStorage.removeItem(PREFIX + attemptId);
  window.dispatchEvent(new StorageEvent('storage', { key: PREFIX + attemptId }));
}
function otherTabCart(record: object) {
  window.localStorage.setItem('tcg.cart', JSON.stringify({ updatedAt: Date.now(), ...record }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'tcg.cart' }));
}
const storedCart = () => JSON.parse(window.localStorage.getItem('tcg.cart')!) as { ids: string[]; accessories?: { id: string; qty: number }[] };

/** Lo que el «servidor» dice ahora mismo. */
let gone: { pieces: boolean; accessory: boolean; bundle?: 'deck_incomplete' | 'insufficient_stock' };

const money = (totalCents: number) => ({
  subtotalCents: totalCents, shippingFeeCents: totalCents ? 10_000 : 0, ivaCents: 0, ivaRatePct: 16, processingFeeCents: 0, totalCents,
  currency: 'MXN' as const, priceConvention: 'IVA_EXCLUSIVE' as const, ivaIncluded: false,
});

function quote(ids: string[], accessories: { accessoryId: string }[], pulls = 1): GuestCheckoutQuoteResponse {
  const l = mockListings.find((x) => x.inventoryItemId === PIECE)!;
  const items = gone.pieces || !ids.includes(PIECE) ? [] : [{ ...IDS_EN, inventoryItemId: PIECE, card: orderItemCard(l), unitPriceCents: 1000 }];
  if (ids.includes(NEW)) items.push({ ...IDS_EN, inventoryItemId: NEW, card: orderItemCard(mockListings[0]), unitPriceCents: 2000 });
  return {
    items,
    fulfillmentMode: 'direct_ship',
    breakdown: money(items.length ? 1000 : 0),
    vaultBreakdown: money(items.length ? 1000 : 0),
    notices: { finalSale: true, termsRequired: true },
    unavailableItems: gone.pieces && ids.includes(PIECE) ? [{ inventoryItemId: PIECE, cardName: 'Pikachu' }] : [],
    ownReservation: null,
    unavailableAccessories:
      gone.accessory && accessories.length
        ? [{ accessoryId: 'acc-sleeves', name: 'Micas', reason: 'sold_out' as const }]
        : [],
    unavailableBundles: gone.bundle && pulls > 0 ? [{ index: 0, withEnergyBundle: true, deckSlug: 'deck-x', reason: gone.bundle }] : [],
  } as unknown as GuestCheckoutQuoteResponse;
}

function session(over: Partial<GuestCheckoutSessionResponse> = {}): GuestCheckoutSessionResponse {
  return {
    orderId: 'ord-g-1',
    orderNumber: 'TCG-000123',
    breakdown: money(18660),
    checkoutToken: 'tok-secreto',
    checkoutTokenExpiresAt: inMin(120),
    stripe: { paymentIntentId: 'pi_g1', clientSecret: 'pi_g1_secret' },
    reused: false,
    reservedUntil: inMin(60),
    supersededOrderIds: [],
    ...over,
  } as GuestCheckoutSessionResponse;
}

const unavailableError = () => new ApiClientError(409, { code: 'ITEM_UNAVAILABLE', message: 'unavailable' });

const realListAddresses = vi.mocked(listAddresses).getMockImplementation()!;

beforeEach(() => {
  vi.mocked(listAddresses).mockImplementation(realListAddresses);
  window.localStorage.clear();
  window.sessionStorage.clear();
  setStoredUser(null);
  clearUnavailableNotice();
  clearAccessoryNotices();
  gone = { pieces: false, accessory: false };
  vi.mocked(createGuestCheckoutSession).mockReset();
  vi.mocked(getGuestCheckoutQuote).mockReset();
  vi.mocked(getGuestCheckoutQuote).mockImplementation(async (ids, _a, _r, extras) => quote(ids, extras?.accessoryLines ?? [], extras?.deckPulls?.length ?? 0));
  otherTabCart({ ids: [PIECE] });
});

async function fillAndPay(usr: ReturnType<typeof userEvent.setup>) {
  await usr.type(await screen.findByLabelText('Correo electrónico'), 'juan@dominio.com');
  await usr.click(screen.getByRole('checkbox', { name: /Confirmo que/ }));
  await usr.type(screen.getByLabelText('Nombre'), 'Juan');
  await usr.type(screen.getByLabelText('Apellidos'), 'Pérez');
  await usr.type(screen.getByLabelText('Calle y número'), 'Av. Reforma 123');
  await usr.type(screen.getByLabelText('Código postal'), '06600');
  await screen.findByRole('option', { name: 'Juárez' });
  await usr.selectOptions(screen.getByRole('combobox', { name: 'Colonia' }), 'Juárez');
  await usr.type(screen.getByLabelText('Teléfono'), '5512345678');
  await usr.click(screen.getByRole('checkbox', { name: /Acepto los términos/ }));
  await pay(usr);
}
async function pay(usr: ReturnType<typeof userEvent.setup>) {
  const button = () => screen.getByRole('button', { name: /^Pagar/ });
  await waitFor(() => expect(button()).toBeEnabled(), { timeout: 4000 });
  await usr.click(button());
}
const HELD = /Lo que falta está apartado por un pago que empezaste en este navegador/;
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 60)));

describe('GEMELAS §2 · el registro de intentos', () => {
  it('se escribe ANTES de la respuesta y solo lleva ids e instantes', async () => {
    const usr = userEvent.setup();
    let atPost: Entry[] = [];
    let raw = '';
    vi.mocked(createGuestCheckoutSession).mockImplementation(async () => {
      atPost = registry();
      raw = Object.keys(window.localStorage).filter((k) => k.startsWith(PREFIX)).map((k) => window.localStorage.getItem(k)).join();
      return session();
    });
    renderWithProviders(<CheckoutView />, 'es');
    await fillAndPay(usr);
    await screen.findByRole('dialog');
    expect(atPost).toHaveLength(1);
    expect(atPost[0].inventoryItemIds).toEqual([PIECE]);
    expect(Date.parse(atPost[0].expiresAt) - Date.now()).toBeGreaterThan(75 * 60_000);
    expect(Date.parse(atPost[0].expiresAt) - Date.now()).toBeLessThanOrEqual(76 * 60_000);
    for (const e of [...atPost, ...registry()]) expect(Object.keys(e).every((k) => ENTRY_KEYS.includes(k))).toBe(true);
    for (const text of [raw, JSON.stringify(registry())]) {
      expect(text).not.toMatch(/juan|dominio|tok-secreto|pi_g1_secret|TCG-000123|Reforma|18660/);
    }
  });

  it('201: guarda `reservedUntil` (+16 min) y `paymentIntentId`, y solo retira las reservas que comparten algún id', async () => {
    const usr = userEvent.setup();
    const reservedUntil = inMin(50);
    otherTabWrites({ attemptId: 'vieja', inventoryItemIds: ['inv-x', PIECE], reservedUntil: inMin(10) });
    otherTabWrites({ attemptId: 'ajena', inventoryItemIds: ['inv-w'], reservedUntil: inMin(10) });
    otherTabWrites({ attemptId: 'en-vuelo', inventoryItemIds: ['inv-y'] });
    vi.mocked(createGuestCheckoutSession).mockResolvedValue(session({ reservedUntil }));
    renderWithProviders(<CheckoutView />, 'es');
    await fillAndPay(usr);
    await screen.findByRole('dialog');
    const mine = registry().find((e) => !['vieja', 'ajena', 'en-vuelo'].includes(e.attemptId))!;
    expect((mine as Entry & { paymentIntentId?: string }).paymentIntentId).toBe('pi_g1');
    expect(mine.reservedUntil).toBe(reservedUntil);
    expect(Date.parse(mine.expiresAt)).toBe(Date.parse(reservedUntil) + 16 * 60_000);
    expect(registry().map((e) => e.attemptId).sort()).toEqual(['ajena', 'en-vuelo', mine.attemptId].sort());
  });

  it('409 propio sin otro intento: borra su entrada y poda y avisa como hoy (GI-5)', async () => {
    const usr = userEvent.setup();
    vi.mocked(createGuestCheckoutSession).mockImplementation(async () => {
      gone.pieces = true;
      throw unavailableError();
    });
    renderWithProviders(<CheckoutView />, 'es');
    await fillAndPay(usr);
    await waitFor(() => expect(storedCart().ids).toEqual([]));
    expect(screen.getByTestId('unavailable-notice')).toBeInTheDocument();
    expect(registry()).toEqual([]);
    expect(screen.queryByTestId('twin-held')).toBeNull();
  });

  it.each([
    ['sin respuesta', () => new TypeError('Failed to fetch')],
    ['500', () => new ApiClientError(500, { code: 'INTERNAL_ERROR', message: 'boom' })],
  ])('%s: la entrada propia se queda', async (_name, error) => {
    const usr = userEvent.setup();
    vi.mocked(createGuestCheckoutSession).mockRejectedValue(error());
    renderWithProviders(<CheckoutView />, 'es');
    await fillAndPay(usr);
    await settle();
    expect(registry()).toHaveLength(1);
  });

  it('503: la entrada propia se borra', async () => {
    const usr = userEvent.setup();
    vi.mocked(createGuestCheckoutSession).mockRejectedValue(new ApiClientError(503, { code: 'PAYMENT_PROVIDER_UNAVAILABLE', message: 'x' }));
    renderWithProviders(<CheckoutView />, 'es');
    await fillAndPay(usr);
    await settle();
    expect(registry()).toEqual([]);
  });

  it('al leer: descarta lo vencido y lo mal formado, acota a 76 min y a 10 entradas, y no vacía el carrito', async () => {
    window.localStorage.setItem(PREFIX + 'rota', '{no-json');
    window.localStorage.setItem(PREFIX + 'gigante', JSON.stringify({ attemptId: 'gigante', inventoryItemIds: Array(5000).fill('x'), accessoryIds: [], deckSlugs: [], expiresAt: inMin(10) }));
    otherTabWrites({ attemptId: 'vencida', expiresAt: inMin(-1) });
    otherTabWrites({ attemptId: 'eterna', expiresAt: inMin(100_000) });
    for (let i = 0; i < 14; i++) otherTabWrites({ attemptId: `n${i}`, inventoryItemIds: ['inv-z'], expiresAt: inMin(5 + i) });
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByLabelText('Correo electrónico');
    await settle();
    const left = registry();
    expect(left).toHaveLength(10);
    expect(left.map((e) => e.attemptId)).not.toContain('vencida');
    expect(Date.parse(left.find((e) => e.attemptId === 'eterna')!.expiresAt) - Date.now()).toBeLessThanOrEqual(76 * 60_000);
    expect(storedCart().ids).toEqual([PIECE]);
  });
});

describe('GEMELAS §2/§4 · lo retenido por un pago de este navegador', () => {
  it('la pestaña perdedora conserva el carrito, lee por qué, no puede pagar y no ve «se quitó» ni MX$0.00', async () => {
    gone.pieces = true;
    otherTabWrites();
    renderWithProviders(<CheckoutView />, 'es');
    expect(await screen.findByTestId('twin-held')).toHaveTextContent(HELD);
    expect(screen.getByTestId('twin-held')).toHaveTextContent('en una hora y cuarto como máximo');
    await settle();
    expect(storedCart().ids).toEqual([PIECE]);
    expect(screen.queryByTestId('unavailable-notice')).toBeNull();
    const button = screen.getByRole('button', { name: /^Pagar/ });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-describedby', 'checkout-twin-held');
    expect(document.body.textContent).not.toMatch(/MX\$0\.00|\$0\.00/);
  });

  it('con `reservedUntil` en el registro, el aviso dice la hora de Ciudad de México', async () => {
    gone.pieces = true;
    const expiresAt = inMin(40);
    otherTabWrites({ reservedUntil: inMin(24), expiresAt });
    renderWithProviders(<CheckoutView />, 'es');
    const hhmm = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Mexico_City' }).format(new Date(expiresAt));
    expect(await screen.findByTestId('twin-held')).toHaveTextContent(`a más tardar a las ${hhmm}`);
  });

  it('409 con el intento de otra pestaña anotado: borra solo la suya y no poda', async () => {
    const usr = userEvent.setup();
    vi.mocked(createGuestCheckoutSession).mockImplementation(async () => {
      otherTabWrites();
      gone.pieces = true;
      throw unavailableError();
    });
    renderWithProviders(<CheckoutView />, 'es');
    await fillAndPay(usr);
    expect(await screen.findByTestId('twin-held')).toBeInTheDocument();
    await settle();
    expect(storedCart().ids).toEqual([PIECE]);
    expect(registry().map((e) => e.attemptId)).toEqual(['otra']);
    expect(document.body.textContent).not.toMatch(/\$0\.00|El envío cambió/);
    expect(screen.queryByTestId('unavailable-notice')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('con la regla de envío por caja, retener no dice «El envío cambió a MX$0.00» (medido en el stack real)', async () => {
    const real = vi.mocked(getPublicShippingRule).getMockImplementation()!;
    vi.mocked(getPublicShippingRule).mockImplementation(async () => ({ ...(await real()), v3Enabled: false }));
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByLabelText('Correo electrónico');
    await settle();
    gone.pieces = true;
    otherTabWrites();
    act(() => otherTabCart({ ids: [PIECE, 'inv-otra'] }));
    await screen.findByTestId('twin-held');
    await settle();
    expect(document.body.textContent).not.toMatch(/\$0\.00|El envío cambió/);
    vi.mocked(getPublicShippingRule).mockImplementation(real);
  });

  it('si la otra pestaña retira su intento (a ella también la rechazaron), se recotiza y entonces sí se poda', async () => {
    gone.pieces = true;
    otherTabWrites();
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByTestId('twin-held');
    const before = vi.mocked(getGuestCheckoutQuote).mock.calls.length;
    act(() => otherTabRemoves());
    await waitFor(() => expect(storedCart().ids).toEqual([]));
    expect(screen.getByTestId('unavailable-notice')).toBeInTheDocument();
    expect(vi.mocked(getGuestCheckoutQuote).mock.calls.length).toBeGreaterThan(before);
  });

  it('al volver a la pestaña con la reserva ya liberada, se recotiza y se puede pagar sin volver a agregar (GI-7)', async () => {
    gone.pieces = true;
    otherTabWrites();
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByTestId('twin-held');
    gone.pieces = false;
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(screen.queryByTestId('twin-held')).toBeNull());
    expect(screen.getByRole('button', { name: /^Pagar/ })).toBeEnabled();
    expect(storedCart().ids).toEqual([PIECE]);
  });

  it('paquete cuyo deck quedó sin sus cartas porque las apartó ese intento (`deck_incomplete`): no se quita', async () => {
    gone = { pieces: true, accessory: false, bundle: 'deck_incomplete' };
    otherTabCart({ ids: [PIECE], accessories: [], deckPulls: [{ token: 't', slug: 'deck-x', withEnergyBundle: true }] });
    otherTabWrites({ deckSlugs: ['deck-x'] });
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByTestId('twin-held');
    await settle();
    expect(JSON.parse(window.localStorage.getItem('tcg.cart')!).deckPulls).toHaveLength(1);
  });

  it('si la OTRA pestaña poda lo que aquí estaba retenido, aquí también se avisa (GI-5 con dos pestañas)', async () => {
    gone.pieces = true;
    otherTabWrites();
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByTestId('twin-held');
    act(() => {
      const value = JSON.stringify({ items: [{ inventoryItemId: PIECE, cardName: 'Pikachu' }] });
      window.dispatchEvent(new StorageEvent('storage', { key: 'tcg.guestPruned', newValue: value }));
      otherTabCart({ ids: [] });
    });
    expect(await screen.findByTestId('unavailable-notice')).toHaveTextContent('Pikachu');
  });

  it('accesorio agotado que está en el registro: no se corrige; sin estar en el registro, como hoy', async () => {
    gone.accessory = true;
    otherTabCart({ ids: [PIECE], accessories: [{ id: 'acc-sleeves', qty: 1 }], deckPulls: [] });
    otherTabWrites({ inventoryItemIds: [], accessoryIds: ['acc-sleeves'] });
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByTestId('twin-held');
    await settle();
    expect(storedCart().accessories).toEqual([{ id: 'acc-sleeves', qty: 1 }]);
    act(() => otherTabRemoves());
    await waitFor(() => expect(storedCart().accessories).toEqual([]));
  });

  it('la sesión rechaza el accesorio por existencias y es de otro intento: ni corrige ni dice «no se cobró»', async () => {
    const usr = userEvent.setup();
    otherTabCart({ ids: [PIECE], accessories: [{ id: 'acc-sleeves', qty: 1 }], deckPulls: [] });
    vi.mocked(createGuestCheckoutSession).mockImplementation(async () => {
      otherTabWrites({ inventoryItemIds: [], accessoryIds: ['acc-sleeves'] });
      gone.accessory = true;
      throw new ApiClientError(409, { code: 'ACCESSORY_INSUFFICIENT_STOCK', message: 'x', details: { accessoryId: 'acc-sleeves', availableQty: 0 } });
    });
    renderWithProviders(<CheckoutView />, 'es');
    await fillAndPay(usr);
    await screen.findByTestId('twin-held');
    await settle();
    expect(storedCart().accessories).toEqual([{ id: 'acc-sleeves', qty: 1 }]);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('GEMELAS §2 · quitadas las cartas, el paquete sale (GEM-Q5) y lo retenido no se suelta antes (GEM-Q7)', () => {
  const PULL = { token: 't', slug: 'deck-x', withEnergyBundle: true, deckName: 'Mazo X' };
  const pulls = () => (JSON.parse(window.localStorage.getItem('tcg.cart')!) as { deckPulls: unknown[] }).deckPulls;
  /** Como el servidor: sin piezas NI accesorios no cotiza, aunque viaje un paquete. */
  const likeServer = () =>
    vi.mocked(getGuestCheckoutQuote).mockImplementation(async (ids, _a, _r, extras) => {
      if (ids.length === 0 && !extras?.accessoryLines?.length) throw new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'the cart is empty' });
      return quote(ids, extras?.accessoryLines ?? [], extras?.deckPulls?.length ?? 0);
    });
  async function expectEmptied() {
    expect(await screen.findByTestId('accessory-notices')).toHaveTextContent('El paquete de energías de Mazo X salió del carrito: ya no están todas las cartas del deck.');
    expect(screen.getByTestId('accessory-notices').querySelector('[role="status"]')).not.toBeNull();
    expect(screen.getByText('Tu carrito está vacío.')).toBeInTheDocument();
    await settle();
    expect(pulls()).toEqual([]);
    expect(screen.queryByText('Algo salió mal')).toBeNull();
  }

  it('deck solo retenido: quitar sus cartas deja carrito vacío', async () => {
    const usr = userEvent.setup();
    likeServer();
    gone = { pieces: true, accessory: false, bundle: 'deck_incomplete' };
    otherTabCart({ ids: [PIECE], accessories: [], deckPulls: [PULL] });
    otherTabWrites({ deckSlugs: ['deck-x'] });
    renderWithProviders(<CheckoutView />, 'es');
    await usr.click(await screen.findByRole('button', { name: /^Quitar Pikachu/ }));
    await expectEmptied();
  });

  it('llega con un paquete sin su deck: no pide cotización, sale con aviso y queda vacío', async () => {
    likeServer();
    otherTabCart({ ids: [], accessories: [], deckPulls: [PULL] });
    renderWithProviders(<CheckoutView />, 'es');
    await expectEmptied();
    expect(getGuestCheckoutQuote).not.toHaveBeenCalled();
    expect(createGuestCheckoutSession).not.toHaveBeenCalled();
  });

  it('con cuenta, el paquete sin su deck tampoco deja callejón', async () => {
    setStoredUser({ id: 'u1', email: 'ana@example.com', name: 'Ana', role: 'customer', locale: 'es', emailVerified: true } as UserDTO);
    otherTabCart({ ids: [], accessories: [], deckPulls: [PULL] });
    renderWithProviders(<CheckoutView />, 'es');
    await expectEmptied();
  });

  it('un deck sin paquete en un carrito sin nada más no se toca (se conserva para ofrecerlo)', async () => {
    otherTabCart({ ids: [], accessories: [], deckPulls: [{ ...PULL, withEnergyBundle: false }] });
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByText('Tu carrito está vacío.');
    await settle();
    expect(pulls()).toHaveLength(1);
    expect(screen.queryByTestId('accessory-notices')).toBeNull();
  });

  it('GEM-Q7: tras «Quitar», PAGAR sigue apagado hasta que llega la cotización NUEVA', async () => {
    const usr = userEvent.setup();
    gone = { pieces: false, accessory: false, bundle: 'insufficient_stock' };
    otherTabCart({ ids: [PIECE], accessories: [], deckPulls: [PULL] });
    otherTabWrites({ inventoryItemIds: [], deckSlugs: ['deck-x'] });
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByTestId('twin-held');
    let arrive!: () => void;
    const pending = new Promise<void>((r) => (arrive = r));
    vi.mocked(getGuestCheckoutQuote).mockImplementation(async (ids, _a, _r, extras) => {
      await pending;
      return quote(ids, extras?.accessoryLines ?? [], extras?.deckPulls?.length ?? 0);
    });
    await usr.click(screen.getByRole('button', { name: /^Quitar Mazo X/ }));
    await settle();
    expect(screen.getByRole('button', { name: /^Pagar/ })).toBeDisabled();
    act(() => arrive());
    await waitFor(() => expect(screen.getByRole('button', { name: /^Pagar/ })).toBeEnabled());
  });
});

describe('GEMELAS §2 · vuelta de 3DS', () => {
  it('saca el paquete ANTES que las piezas: otra pestaña no ve un paquete sin su deck', () => {
    otherTabWrites({ deckSlugs: ['deck-x'], paymentIntentId: 'pi_g1' } as Partial<Entry>);
    const order: string[] = [];
    consumeGuest3dsReturn(new URLSearchParams({ redirect_status: 'succeeded', payment_intent: 'pi_g1' }), {
      prune: () => order.push('piezas'),
      removeAccessory: () => order.push('accesorio'),
      removeDeckPull: () => order.push('paquete'),
    });
    expect(order).toEqual(['paquete', 'piezas']);
  });
});

describe('GEMELAS §3 · la ventana de tarjeta no se desmonta', () => {
  it('invitado: vaciar el carrito (u otra sesión iniciada) en otra pestaña no la cierra; al cerrarla, carrito vacío', async () => {
    const usr = userEvent.setup();
    vi.mocked(createGuestCheckoutSession).mockResolvedValue(session());
    renderWithProviders(<CheckoutView />, 'es');
    await fillAndPay(usr);
    await screen.findByRole('dialog');
    act(() => otherTabCart({ ids: [], accessories: [], deckPulls: [] }));
    await settle();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => setStoredUser({ id: 'u-1', email: 'c@example.com', name: 'C', role: 'customer', locale: 'es', emailVerified: true } as UserDTO));
    await settle();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => setStoredUser(null));
    await usr.click(screen.getByRole('button', { name: /Close|Cerrar/ }));
    expect(await screen.findByText(/Tu carrito está vacío/)).toBeInTheDocument();
  });

  it('con cuenta: vaciar el carrito en otra pestaña no cierra la ventana y el importe es el de la sesión', async () => {
    const usr = userEvent.setup();
    setStoredUser({ id: 'u-1', email: 'c@example.com', name: 'C', role: 'customer', locale: 'es', emailVerified: true } as UserDTO);
    vi.mocked(createCheckoutSession).mockResolvedValue({
      orderId: 'ord-1', orderNumber: 'TCG-000001', breakdown: money(777700),
      stripe: { paymentIntentId: 'pi_1', clientSecret: 'pi_1_secret' }, reused: false, reservedUntil: inMin(60), supersededOrderIds: [],
    } as never);
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByTestId('vault-address-summary');
    await pay(usr);
    await screen.findByRole('dialog');
    act(() => otherTabCart({ ids: [], accessories: [], deckPulls: [] }));
    await settle();
    expect(screen.getByRole('dialog')).toHaveTextContent('7,777.00');
  });
});

describe('GEMELAS §2 · el anuncio de poda (`tcg.guestPruned`)', () => {
  const KEY = 'tcg.guestPruned';
  const item = (i: number, cardName: string | null = `Carta ${i}`) => ({ inventoryItemId: `inv-${i}`, cardName });
  const emit = (newValue: string | null) => window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue }));
  /** 1 repetida por cada pieza y 130 piezas distintas, con un nombre de 201 caracteres al principio. */
  const excess = () => [item(999, 'x'.repeat(201)), ...Array.from({ length: 130 }, (_, i) => [item(i), item(i, 'otra vez')]).flat()];
  const first100 = () => Array.from({ length: 100 }, (_, i) => item(i));

  /** Lo que `announcePruned` manda: el valor que escribe, que es el que ve la otra pestaña. */
  function announced(items: ReturnType<typeof item>[]) {
    const set = vi.spyOn(Storage.prototype, 'setItem');
    announcePruned(items);
    const calls = set.mock.calls.filter(([k]) => k === KEY);
    set.mockRestore();
    expect(calls).toHaveLength(1);
    return (JSON.parse(calls[0][1]) as { items: unknown[] }).items;
  }
  function heard(newValue: string | null) {
    const listener = vi.fn();
    const stop = subscribePruned(listener);
    emit(newValue);
    stop();
    return listener;
  }

  it('se escribe y se BORRA enseguida: no queda guardado', () => {
    expect(announced([item(1)])).toEqual([item(1)]);
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it('al escribir: máximo 100 piezas, sin ids repetidos y sin nombres de más de 200', () => {
    expect(announced(excess())).toEqual(first100());
  });

  it('al escribir: un nombre de 200 (o sin nombre) sí viaja, y solo van id y nombre', () => {
    const extra = { ...item(1, 'n'.repeat(200)), token: 'secreto' };
    expect(announced([extra, item(2, null)])).toEqual([item(1, 'n'.repeat(200)), item(2, null)]);
  });

  it('al leer: máximo 100, sin repetidos ni nombres de más de 200', () => {
    expect(heard(JSON.stringify({ items: excess() })).mock.calls).toEqual([[first100()]]);
  });

  it('al leer: descarta lo de otro tipo y lo que sobra de cada pieza', () => {
    const items = [null, 7, 'inv-1', [], { cardName: 'sin id' }, { inventoryItemId: 5, cardName: 'a' }, { inventoryItemId: 'inv-3', cardName: 4 }, { inventoryItemId: 'inv-4' }, { ...item(5), token: 'secreto' }];
    expect(heard(JSON.stringify({ items })).mock.calls).toEqual([[[item(5)]]]);
  });

  it.each([
    ['roto', '{"items":['],
    ['null', 'null'],
    ['sin lista', '{"items":{"length":3}}'],
    ['gigante y roto', '['.repeat(2_000_000)],
    ['nombre gigante', JSON.stringify({ items: [item(1, 'x'.repeat(2_000_000))] })],
    ['borrado de la clave', null],
  ])('al leer: valor %s ⇒ no avisa ni rompe', (_label, value) => {
    expect(heard(value)).not.toHaveBeenCalled();
  });

  it('en la tienda: un anuncio gigante o roto no vacía el carrito ni pinta nada; el nombre con HTML sale como texto', async () => {
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByLabelText('Correo electrónico');
    act(() => {
      emit('['.repeat(2_000_000));
      emit(JSON.stringify({ items: [{ inventoryItemId: PIECE, cardName: 'x'.repeat(2_000_000) }] }));
      emit(null);
    });
    expect(screen.queryByTestId('unavailable-notice')).toBeNull();
    expect(storedCart().ids).toEqual([PIECE]);
    act(() => void emit(JSON.stringify({ items: [{ inventoryItemId: PIECE, cardName: '<img src=x onerror=alert(1)>' }] })));
    const notice = await screen.findByTestId('unavailable-notice');
    expect(notice).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(notice.querySelector('img')).toBeNull();
    expect(storedCart().ids).toEqual([PIECE]);
  });
});

/** Carrito con la pieza retenida y una añadida después (`inv-nueva`, cobrable). */
function heldPlusNew() {
  gone.pieces = true;
  otherTabWrites();
  otherTabCart({ ids: [PIECE, NEW] });
}
const payCta = () => screen.getByRole('button', { name: /^Pagar/ });

describe('GEMELAS §2 · salida siempre (GEM-Q1)', () => {
  it('cada retenida se lista por nombre con «Quitar»; al quitarla se paga lo demás', async () => {
    const usr = userEvent.setup();
    heldPlusNew();
    vi.mocked(createGuestCheckoutSession).mockResolvedValue(session());
    renderWithProviders(<CheckoutView />, 'es');
    const notice = await screen.findByTestId('twin-held');
    expect(notice).toHaveTextContent('Pikachu');
    expect(notice).toHaveTextContent('Para pagar lo demás ahora, quita lo apartado.');
    await settle();
    expect(payCta()).toBeDisabled();
    expect(storedCart().ids).toEqual([PIECE, NEW]);
    await usr.click(screen.getByRole('button', { name: 'Quitar Pikachu' }));
    await waitFor(() => expect(screen.queryByTestId('twin-held')).toBeNull());
    expect(storedCart().ids).toEqual([NEW]);
    expect(screen.queryByTestId('unavailable-notice')).toBeNull();
    await fillAndPay(usr);
    await screen.findByRole('dialog');
    expect(vi.mocked(createGuestCheckoutSession).mock.calls[0][0].inventoryItemIds).toEqual([NEW]);
    // lo retenido sigue anotado: el `201` de la pieza nueva no toca su entrada
    expect(registry().map((e) => e.attemptId)).toContain('otra');
  });

  it('mientras llega la cotización nueva PAGAR sigue apagado', async () => {
    const usr = userEvent.setup();
    heldPlusNew();
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByTestId('twin-held');
    await settle();
    vi.mocked(getGuestCheckoutQuote).mockImplementation(() => new Promise(() => {}));
    await usr.click(screen.getByRole('button', { name: 'Quitar Pikachu' }));
    await settle();
    expect(payCta()).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Quitar Pikachu' })).toBeNull();
  });

  it('sin nombre: «Producto apartado»; sin nada cobrable no hay frase de pagar lo demás', async () => {
    const usr = userEvent.setup();
    gone.pieces = true;
    otherTabWrites();
    vi.mocked(getGuestCheckoutQuote).mockImplementation(async (ids) => {
      const q = quote(ids, []);
      return { ...q, unavailableItems: q.unavailableItems.map((u) => ({ ...u, cardName: null })) };
    });
    renderWithProviders(<CheckoutView />, 'es');
    const notice = await screen.findByTestId('twin-held');
    expect(notice).toHaveTextContent('Producto apartado');
    expect(notice).not.toHaveTextContent('Para pagar lo demás');
    await usr.click(screen.getByRole('button', { name: 'Quitar Producto apartado' }));
    expect(await screen.findByText(/Tu carrito está vacío/)).toBeInTheDocument();
  });

  it('accesorio y paquete retenidos: «Quitar» saca la línea y el `deckPull`', async () => {
    const usr = userEvent.setup();
    gone.accessory = true;
    gone.bundle = 'insufficient_stock';
    otherTabWrites({ inventoryItemIds: [], accessoryIds: ['acc-sleeves'], deckSlugs: ['deck-x'] });
    otherTabCart({ ids: [NEW], accessories: [{ id: 'acc-sleeves', qty: 2 }], deckPulls: [{ token: 't', slug: 'deck-x', withEnergyBundle: true, deckName: 'Mazo X' }] });
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByTestId('twin-held');
    await usr.click(screen.getByRole('button', { name: 'Quitar Micas' }));
    await usr.click(await screen.findByRole('button', { name: 'Quitar Mazo X' }));
    await waitFor(() => expect(screen.queryByTestId('twin-held')).toBeNull());
    expect(storedCart().accessories).toEqual([]);
    expect((storedCart() as { deckPulls?: unknown[] }).deckPulls).toEqual([]);
  });

  it('el aviso se anuncia: la región viva ya existe antes de que aparezca', async () => {
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByLabelText('Correo electrónico');
    const region = screen.getByTestId('twin-live');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toBeEmptyDOMElement();
    gone.pieces = true;
    otherTabWrites();
    act(() => otherTabCart({ ids: [PIECE, NEW] }));
    const notice = await screen.findByTestId('twin-held');
    expect(region).toContainElement(notice);
    expect(notice).not.toHaveFocus();
  });
});

describe('GEMELAS §2 · vuelta de 3DS en el seguimiento público', () => {
  const SECRET = 'pi_g1_secret_no';
  function arrive(pi: string, status: string) {
    window.history.replaceState(null, '', `/es/pedido?token=tok&payment_intent=${pi}&payment_intent_client_secret=${SECRET}&redirect_status=${status}`);
    otherTabWrites({ attemptId: 'mio', paymentIntentId: 'pi_g1' } as Partial<Entry>);
    otherTabCart({ ids: [PIECE, NEW] });
    window.sessionStorage.setItem('tcg.guestCheckoutRetry', JSON.stringify({ token: 'tok', expiresAt: inMin(60) }));
    renderWithProviders(<TrackingPageClient />, 'es');
  }
  const retryToken = () => window.sessionStorage.getItem('tcg.guestCheckoutRetry');
  const noSecret = () => {
    expect(window.location.search).toBe('');
    expect(JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }])).not.toContain(SECRET);
  };

  it.each(['succeeded', 'processing'])('`%s` con el pago de una entrada: quita sus piezas, la entrada y el token', async (status) => {
    arrive('pi_g1', status);
    await settle();
    expect(storedCart().ids).toEqual([NEW]);
    expect(registry()).toEqual([]);
    expect(retryToken()).toBeNull();
    noSecret();
  });

  it.each([
    ['pi inventado', 'pi_otro', 'succeeded'],
    ['`failed`', 'pi_g1', 'failed'],
  ])('%s: nada cambia (y la URL se limpia)', async (_n, pi, status) => {
    arrive(pi, status);
    await settle();
    expect(storedCart().ids).toEqual([PIECE, NEW]);
    expect(registry()).toHaveLength(1);
    expect(retryToken()).not.toBeNull();
    noSecret();
  });
});

describe('GEMELAS §3 · la cuenta que abrió la ventana sale o cambia (GEM-S1)', () => {
  const user = (id: string, name: string) => ({ id, email: `${id}@example.com`, name, role: 'customer', locale: 'es', emailVerified: true }) as UserDTO;
  async function accountWindow() {
    const usr = userEvent.setup();
    const base = (await realListAddresses())[0];
    vi.mocked(listAddresses).mockResolvedValue([{ ...base, recipientName: 'Ana Anterior', isDefault: true }]);
    setStoredUser(user('u-1', 'Ana'));
    vi.mocked(createCheckoutSession).mockResolvedValue({
      orderId: 'ord-1', orderNumber: 'TCG-000001', breakdown: money(777700),
      stripe: { paymentIntentId: 'pi_1', clientSecret: 'pi_1_secret' }, reused: false, reservedUntil: inMin(60), supersededOrderIds: [],
    } as never);
    renderWithProviders(<CheckoutView />, 'es');
    await screen.findByText(/Ana Anterior/);
    await pay(usr);
    await screen.findByRole('dialog');
  }

  it('cierra sesión: la ventana se cierra y queda el checkout de invitado en limpio', async () => {
    await accountWindow();
    act(() => setStoredUser(null));
    expect(await screen.findByLabelText('Correo electrónico')).toHaveValue('');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Ana Anterior|u-1@example/);
  });

  it('cierra sesión con el carrito vaciado: nada de checkout en blanco', async () => {
    await accountWindow();
    act(() => otherTabCart({ ids: [], accessories: [], deckPulls: [] }));
    act(() => setStoredUser(null));
    expect(await screen.findByText(/Tu carrito está vacío/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('entra otra cuenta: la ventana se cierra y no se ve ni la dirección guardada de la anterior', async () => {
    await accountWindow();
    vi.mocked(listAddresses).mockImplementation(() => new Promise(() => {}));
    act(() => setStoredUser(user('u-2', 'Beto')));
    await settle();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Ana Anterior/);
  });

  it('la misma cuenta que se vuelve a leer no cierra nada', async () => {
    await accountWindow();
    act(() => setStoredUser(user('u-1', 'Ana María')));
    await settle();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
