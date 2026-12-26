import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { M5View } from './M5View';
import { isReappearedLine } from './ReceivedVersion';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import type { AdminSellItemDTO } from '@/types/contract';

/**
 * §MESA-VERSION criterios 8 (monto tecleado) y 16 («No llegó» que sí llega). El spy HACE DE SERVIDOR: la pantalla solo puede
 * usar las señales escritas en el contrato. Las líneas salen de `sr-3005` con un parche por prueba.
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

beforeEach(() => {
  vi.restoreAllMocks();
});

const REAPPEARED: Partial<AdminSellItemDTO> = {
  itemStatus: 'rechazada',
  rejectionCode: 'not_received',
  offerDecision: 'buy',
  offeredPriceCents: 12000,
  receivedVersionSet: true,
  receivedLanguage: 'en',
  pickup: null,
  revision: null,
};

async function open(patches: Record<string, Partial<AdminSellItemDTO>>, locale: 'es' | 'en' = 'es') {
  const real = api.getAdminBuylist;
  vi.spyOn(api, 'getAdminBuylist').mockImplementation(async (params) => {
    const page = await real(params);
    return { ...page, data: page.data.map((r) => ({ ...r, items: r.items.map((it) => ({ ...it, ...patches[it.id] })) })) };
  });
  renderWithProviders(<M5View />, locale);
  fireEvent.click(await screen.findByRole('tab', { name: locale === 'es' ? /^Verificando/ : /^Verifying/ }));
}

const row = async (id: string) => within(await screen.findByTestId(`m5-item-${id}`));
const pickLang = async (id: string, lang: 'en' | 'es') =>
  fireEvent.click((await screen.findByTestId(`received-version-${id}`)).querySelector(`button[data-lang="${lang}"]`)!);
const noPrice = (marked: boolean) =>
  new ApiClientError(422, {
    code: 'VERSION_PRICE_UNAVAILABLE',
    message: 'x',
    details: { reason: 'no_price', itemId: 'sri-cyc-1', receivedKey: 'es', ...(marked ? { manualPriceAllowed: true } : {}) },
  });

const TEXT = {
  es: {
    banner:
      'No hay precio para la versión que llegó. Si es la misma carta en otra versión, usa «Bajar precio»: escribe lo que pagas por ella y el vendedor decide. Si es otra carta, usa «Carta distinta».',
    ceiling: 'Lo que envíes queda como tope de esta carta: después solo se puede bajar.',
    reappeared: 'Marcada «No llegó»: confirma qué llegó.',
    final: 'Esta carta está rechazada y lo que llegó vale menos: desde aquí no se puede pagar. No la apruebes como la declarada ni la transfieras; avisa.',
    approve: 'Aprobar al pactado',
    arrived: 'Aprobar lo que llegó',
    send: 'Enviar propuesta al vendedor',
  },
  en: {
    banner:
      "No price for the version that arrived. If it's the same card in another version, use “Lower price”: enter what you'll pay and the seller decides. If it's a different card, use “Different card”.",
    ceiling: "What you send becomes this card's ceiling: it can only go lower afterwards.",
    reappeared: 'Marked “Not received”: confirm what arrived.',
    final: "This card is rejected and what arrived is worth less: it can't be paid from here. Don't approve it as declared or transfer for it; report it.",
    approve: 'Approve at agreed price',
    arrived: 'Approve what arrived',
    send: 'Send proposal to the seller',
  },
} as const;

describe('§MESA-VERSION criterio 8 · monto tecleado', () => {
  it.each(['es', 'en'] as const)('%s: 422 con marca ⇒ aviso con «Bajar precio», frase del tope y envío con la misma elección', async (locale) => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(noPrice(true));
    const revise = vi.spyOn(api, 'reviseBuylistItemPrice').mockResolvedValue({} as never);
    await open({}, locale);
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click((await row('sri-cyc-1')).getByRole('button', { name: TEXT[locale].arrived }));
    const banner = await screen.findByTestId('version-unavailable-sri-cyc-1');
    expect(banner.textContent).toContain(TEXT[locale].banner);
    expect(screen.queryByTestId('f2-revise-ceiling-sri-cyc-1')).toBeNull();
    fireEvent.click(within(banner).getByTestId('version-lower-price-sri-cyc-1'));
    expect((await screen.findByTestId('f2-revise-ceiling-sri-cyc-1')).textContent).toBe(TEXT[locale].ceiling);
    fireEvent.change(screen.getByTestId('f2-revise-amount-sri-cyc-1'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: TEXT[locale].send }));
    await waitFor(() => expect(revise).toHaveBeenCalled());
    expect(revise.mock.calls[0]).toEqual(['sri-cyc-1', { revisedPriceCents: 3000, reasonCode: 'condition_mismatch', receivedLanguage: 'es', manualPrice: true }]);
    await waitFor(() => expect(screen.queryByTestId('version-unavailable-sri-cyc-1')).toBeNull());
  });

  it('sin la marca: el texto de hoy, sin «Bajar precio» en el aviso y sin frase del tope', async () => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(noPrice(false));
    await open({});
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click((await row('sri-cyc-1')).getByRole('button', { name: TEXT.es.arrived }));
    const banner = await screen.findByTestId('version-unavailable-sri-cyc-1');
    expect(banner.textContent).toContain('No hay precio para la versión que llegó. Si no es la carta que declaró, usa «Carta distinta».');
    expect(screen.queryByTestId('version-lower-price-sri-cyc-1')).toBeNull();
    fireEvent.click((await row('sri-cyc-1')).getByTestId('f2-reduce-sri-cyc-1'));
    await screen.findByTestId('f2-panel-reduce-sri-cyc-1');
    expect(screen.queryByTestId('f2-revise-ceiling-sri-cyc-1')).toBeNull();
  });

  it('con una baja viva la fila no trae «Bajar precio»: el botón del aviso abre el panel', async () => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(noPrice(true));
    await open({
      'sri-cyc-1': {
        itemStatus: 'ajustada',
        revision: { state: 'pending', proposedCents: 40000, previousCents: 90000, proposedAt: null, expiresAt: null },
      },
    });
    expect(screen.queryByTestId('f2-reduce-sri-cyc-1')).toBeNull();
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click((await row('sri-cyc-1')).getByTestId('f2-approve-sri-cyc-1'));
    fireEvent.click(await screen.findByTestId('version-lower-price-sri-cyc-1'));
    expect(await screen.findByTestId('f2-revise-ceiling-sri-cyc-1')).toBeInTheDocument();
  });

  it('cambiar la elección borra la marca (aviso y frase del tope)', async () => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(noPrice(true));
    await open({});
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click((await row('sri-cyc-1')).getByRole('button', { name: TEXT.es.arrived }));
    fireEvent.click(await screen.findByTestId('version-lower-price-sri-cyc-1'));
    await screen.findByTestId('f2-revise-ceiling-sri-cyc-1');
    await pickLang('sri-cyc-1', 'en');
    expect(screen.queryByTestId('version-unavailable-sri-cyc-1')).toBeNull();
    expect(screen.queryByTestId('f2-revise-ceiling-sri-cyc-1')).toBeNull();
  });
});

describe('§MESA-VERSION · panel «Bajar precio» con la marca', () => {
  const PANEL = {
    es: { reason: 'Motivo: llegó otra versión. Así se le dirá al vendedor.', note: 'Nota para el vendedor (opcional)', why: 'Por qué baja' },
    en: { reason: "Reason: a different version arrived. That's what the seller will be told.", note: 'Note to the seller (optional)', why: 'Why lower' },
  } as const;
  const send = () => screen.getByTestId('f2-revise-send-sri-cyc-1');
  const amount = () => fireEvent.change(screen.getByTestId('f2-revise-amount-sri-cyc-1'), { target: { value: '30' } });

  async function openMarked(locale: 'es' | 'en' = 'es') {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(noPrice(true));
    const revise = vi.spyOn(api, 'reviseBuylistItemPrice').mockResolvedValue({} as never);
    await open({}, locale);
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click((await row('sri-cyc-1')).getByRole('button', { name: TEXT[locale].arrived }));
    fireEvent.click(await screen.findByTestId('version-lower-price-sri-cyc-1'));
    const panel = await screen.findByTestId('f2-panel-reduce-sri-cyc-1');
    return { revise, panel };
  }

  it.each(['es', 'en'] as const)('%s: sin desplegable; texto fijo y nota opcional a la vista', async (locale) => {
    const { panel } = await openMarked(locale);
    expect(screen.queryByTestId('f2-revise-reason-sri-cyc-1')).toBeNull();
    expect(within(panel).queryByRole('combobox')).toBeNull();
    expect(within(panel).getByTestId('f2-revise-fixed-reason-sri-cyc-1').textContent).toBe(PANEL[locale].reason);
    expect(within(panel).getByRole('textbox', { name: PANEL[locale].note })).toBeInTheDocument();
  });

  it.each(['es', 'en'] as const)('%s: la nota va ANTES de «Cancelar» y «Enviar propuesta» (orden de lectura y de teclado)', async (locale) => {
    const { panel } = await openMarked(locale);
    const note = within(panel).getByRole('textbox', { name: PANEL[locale].note });
    const buttons = within(panel).getAllByRole('button').slice(-2);
    expect(buttons[1]).toBe(send());
    for (const b of buttons) expect(note.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('envía condition_mismatch aunque antes se hubiera elegido «Otra razón» en el mismo panel', async () => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(noPrice(true));
    const revise = vi.spyOn(api, 'reviseBuylistItemPrice').mockResolvedValue({} as never);
    await open({});
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click((await row('sri-cyc-1')).getByTestId('f2-reduce-sri-cyc-1'));
    fireEvent.change(await screen.findByTestId('f2-revise-reason-sri-cyc-1'), { target: { value: 'other' } });
    fireEvent.click((await row('sri-cyc-1')).getByRole('button', { name: TEXT.es.arrived }));
    await screen.findByTestId('f2-revise-fixed-reason-sri-cyc-1');
    amount();
    fireEvent.click(send());
    await waitFor(() => expect(revise).toHaveBeenCalled());
    expect(revise.mock.calls[0][1]).toEqual({ revisedPriceCents: 3000, reasonCode: 'condition_mismatch', receivedLanguage: 'es', manualPrice: true });
  });

  it('nota: vacía deja enviar; 1 o 2 caracteres no; 3 sí, y viaja', async () => {
    const { revise, panel } = await openMarked();
    amount();
    const note = within(panel).getByRole('textbox', { name: PANEL.es.note });
    expect(send()).toBeEnabled();
    for (const short of ['a', 'ab', '  ab  ']) {
      fireEvent.change(note, { target: { value: short } });
      expect(send()).toBeDisabled();
      expect(within(panel).getByText('Escribe entre 3 y 500 caracteres.')).toBeInTheDocument();
    }
    fireEvent.change(note, { target: { value: '' } });
    expect(send()).toBeEnabled();
    fireEvent.change(note, { target: { value: 'abc' } });
    fireEvent.click(send());
    await waitFor(() => expect(revise).toHaveBeenCalled());
    expect(revise.mock.calls[0][1]).toEqual({ revisedPriceCents: 3000, reasonCode: 'condition_mismatch', note: 'abc', receivedLanguage: 'es', manualPrice: true });
  });

  it('nota escrita con la marca no viaja oculta si cambiar la elección borra la marca', async () => {
    const { revise, panel } = await openMarked();
    amount();
    fireEvent.change(within(panel).getByRole('textbox', { name: PANEL.es.note }), { target: { value: 'ab' } });
    await pickLang('sri-cyc-1', 'en');
    expect(screen.queryByTestId('f2-revise-fixed-reason-sri-cyc-1')).toBeNull();
    fireEvent.click(send());
    await waitFor(() => expect(revise).toHaveBeenCalled());
    expect(revise.mock.calls[0][1]).toEqual({ revisedPriceCents: 3000, reasonCode: 'condition_mismatch', receivedLanguage: 'en' });
  });

  it('sin la marca, el panel de hoy: desplegable, nota solo con «otro» y obligatoria, y viaja el motivo elegido', async () => {
    const revise = vi.spyOn(api, 'reviseBuylistItemPrice').mockResolvedValue({} as never);
    await open({});
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click((await row('sri-cyc-1')).getByTestId('f2-reduce-sri-cyc-1'));
    const panel = await screen.findByTestId('f2-panel-reduce-sri-cyc-1');
    const reason = within(panel).getByRole('combobox', { name: PANEL.es.why });
    expect(within(panel).queryByTestId('f2-revise-fixed-reason-sri-cyc-1')).toBeNull();
    expect(within(panel).queryByRole('textbox', { name: PANEL.es.note })).toBeNull();
    expect(panel.querySelector('textarea')).toBeNull();
    amount();
    expect(send()).toBeEnabled();
    fireEvent.change(reason, { target: { value: 'other' } });
    expect(send()).toBeDisabled();
    fireEvent.change(within(panel).getByRole('textbox', { name: 'Explica la razón (3 a 500 caracteres)' }), { target: { value: 'doblada' } });
    fireEvent.click(send());
    await waitFor(() => expect(revise).toHaveBeenCalled());
    expect(revise.mock.calls[0][1]).toEqual({ revisedPriceCents: 3000, reasonCode: 'other', note: 'doblada', receivedLanguage: 'es' });
  });
});

describe('§MESA-VERSION criterio 16 · «No llegó» que sí llega', () => {
  it.each(['es', 'en'] as const)('%s: selector aunque haya versión escrita, sin default; no aprueba sin elegir y envía lo elegido', async (locale) => {
    const decide = vi.spyOn(api, 'decideBuylistItem').mockResolvedValue({ itemStatus: 'ajustada' } as never);
    await open({ 'sri-cyc-2': REAPPEARED }, locale);
    expect((await screen.findByTestId('version-reappeared-sri-cyc-2')).textContent).toBe(TEXT[locale].reappeared);
    const selector = screen.getByTestId('received-version-sri-cyc-2');
    for (const b of Array.from(selector.querySelectorAll('button'))) expect(b).toHaveAttribute('aria-pressed', 'false');
    const approve = (await row('sri-cyc-2')).getByRole('button', { name: TEXT[locale].approve });
    expect(approve).toBeDisabled();
    await pickLang('sri-cyc-2', 'es');
    fireEvent.click((await row('sri-cyc-2')).getByRole('button', { name: TEXT[locale].arrived }));
    await waitFor(() => expect(decide).toHaveBeenCalled());
    expect(decide.mock.calls[0][1]).toMatchObject({ decision: 'approve', receivedLanguage: 'es' });
    expect(await screen.findByText(locale === 'es' ? /La baja se envió al vendedor/ : /The decrease was sent/)).toBeInTheDocument();
  });

  it('panel «Bajar precio»: no deja enviar sin la elección y la envía', async () => {
    const revise = vi.spyOn(api, 'reviseBuylistItemPrice').mockResolvedValue({} as never);
    await open({ 'sri-cyc-2': REAPPEARED });
    fireEvent.click((await row('sri-cyc-2')).getByTestId('f2-reduce-sri-cyc-2'));
    fireEvent.change(await screen.findByTestId('f2-revise-amount-sri-cyc-2'), { target: { value: '50' } });
    expect(screen.getByTestId('f2-revise-send-sri-cyc-2')).toBeDisabled();
    await pickLang('sri-cyc-2', 'es');
    fireEvent.click(screen.getByTestId('f2-revise-send-sri-cyc-2'));
    await waitFor(() => expect(revise).toHaveBeenCalled());
    expect(revise.mock.calls[0][1]).toMatchObject({ revisedPriceCents: 5000, receivedLanguage: 'es' });
  });

  it.each([
    [new ApiClientError(409, { code: 'REVISION_ALREADY_RESOLVED', message: 'x', details: { itemStatus: 'rechazada' } }), /^No se propuso ninguna baja\. Recarga la solicitud\./],
    [new ApiClientError(422, { code: 'OVER_VERSION_CAP', message: 'x', details: { capCents: 4000 } }), /no puede pasar de la oferta de la versión recibida \(MX\$40\.00\)/],
    [new ApiClientError(422, { code: 'REVISION_NOT_LOWER', message: 'x' }), /menor al pactado \(MX\$120\.00\)/],
  ])('panel: cada respuesta tiene su texto claro (%#)', async (error, text) => {
    vi.spyOn(api, 'reviseBuylistItemPrice').mockRejectedValue(error);
    await open({ 'sri-cyc-2': REAPPEARED });
    await pickLang('sri-cyc-2', 'es');
    fireEvent.click((await row('sri-cyc-2')).getByTestId('f2-reduce-sri-cyc-2'));
    fireEvent.change(await screen.findByTestId('f2-revise-amount-sri-cyc-2'), { target: { value: '50' } });
    fireEvent.click(screen.getByTestId('f2-revise-send-sri-cyc-2'));
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('409 VERSION_ALREADY_SET al aprobar: texto de versión ya fijada', async () => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(new ApiClientError(409, { code: 'VERSION_ALREADY_SET', message: 'x' }));
    await open({ 'sri-cyc-2': REAPPEARED });
    await pickLang('sri-cyc-2', 'es');
    fireEvent.click((await row('sri-cyc-2')).getByRole('button', { name: TEXT.es.arrived }));
    expect(await screen.findByText(/La versión de esta carta ya se fijó/)).toBeInTheDocument();
  });

  it.each(['es', 'en'] as const)('%s: 409 ITEM_FINAL con itemStatus «rechazada» no dice que ya entró al inventario', async (locale) => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(
      new ApiClientError(409, { code: 'CONFLICT', message: 'x', details: { reason: 'ITEM_FINAL', itemStatus: 'rechazada' } }),
    );
    await open({ 'sri-cyc-2': { ...REAPPEARED, rejectionCode: 'other', receivedVersionSet: false } }, locale);
    expect(screen.queryByTestId('version-reappeared-sri-cyc-2')).toBeNull();
    await pickLang('sri-cyc-2', 'es');
    fireEvent.click((await row('sri-cyc-2')).getByRole('button', { name: TEXT[locale].arrived }));
    expect(await screen.findByText(TEXT[locale].final)).toBeInTheDocument();
  });

  it('la señal es exactamente la del contrato', () => {
    const base = { itemStatus: 'rechazada', rejectionCode: 'not_received', offerDecision: 'buy', revision: null, pickup: null } as const;
    expect(isReappearedLine('verificacion', base)).toBe(true);
    expect(isReappearedLine('recibida', { ...base, revision: { state: 'cancelled' } as never })).toBe(true);
    expect(isReappearedLine('aprobada', base)).toBe(false);
    expect(isReappearedLine('verificacion', { ...base, rejectionCode: 'other' })).toBe(false);
    expect(isReappearedLine('verificacion', { ...base, offerDecision: null })).toBe(false);
    expect(isReappearedLine('verificacion', { ...base, revision: { state: 'accepted' } as never })).toBe(false);
    expect(isReappearedLine('verificacion', { ...base, pickup: {} as never })).toBe(false);
  });
});

/** §MESA-VERSION regla 9 (criterio 17, parte de pantalla): lo enviado con la marca se declara a mano; si ya no aplica, se dice. */
describe('§MESA-VERSION regla 9 · «el precio escrito a mano ya no aplica»', () => {
  const NOT_APPLICABLE = {
    es: 'No se envió nada: el precio escrito a mano ya no aplica a esta carta. Cancela y usa «Aprobar al pactado» otra vez.',
    en: 'Nothing was sent: a hand-entered price no longer applies to this card. Cancel and use “Approve at agreed price” again.',
  } as const;

  it.each(['es', 'en'] as const)('%s: 409 ⇒ quita la marca, recarga, el panel queda abierto con la frase y nada se reenvía', async (locale) => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(noPrice(true));
    const revise = vi.spyOn(api, 'reviseBuylistItemPrice').mockRejectedValue(
      new ApiClientError(409, { code: 'CONFLICT', message: 'x', details: { reason: 'MANUAL_PRICE_NOT_APPLICABLE', itemId: 'sri-cyc-1' } }),
    );
    await open({}, locale);
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click((await row('sri-cyc-1')).getByRole('button', { name: TEXT[locale].arrived }));
    fireEvent.click(await screen.findByTestId('version-lower-price-sri-cyc-1'));
    fireEvent.change(await screen.findByTestId('f2-revise-amount-sri-cyc-1'), { target: { value: '30' } });
    const reloads = vi.mocked(api.getAdminBuylist).mock.calls.length;
    fireEvent.click(screen.getByTestId('f2-revise-send-sri-cyc-1'));
    const panel = screen.getByTestId('f2-panel-reduce-sri-cyc-1');
    await waitFor(() => expect(within(panel).getByRole('alert').textContent).toBe(NOT_APPLICABLE[locale]));
    expect(screen.getByTestId('f2-revise-reason-sri-cyc-1')).toBeInTheDocument();
    expect(screen.queryByTestId('f2-revise-fixed-reason-sri-cyc-1')).toBeNull();
    expect(screen.queryByTestId('f2-revise-ceiling-sri-cyc-1')).toBeNull();
    expect(screen.queryByTestId('version-unavailable-sri-cyc-1')).toBeNull();
    await waitFor(() => expect(vi.mocked(api.getAdminBuylist).mock.calls.length).toBeGreaterThan(reloads));
    expect(revise).toHaveBeenCalledTimes(1);
  });

  /** Regla 11 (criterio 19): llega hasta el `409` de la regla 9 y deja el panel montado. */
  async function rejected(locale: 'es' | 'en') {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(noPrice(true));
    const revise = vi.spyOn(api, 'reviseBuylistItemPrice').mockRejectedValue(
      new ApiClientError(409, { code: 'CONFLICT', message: 'x', details: { reason: 'MANUAL_PRICE_NOT_APPLICABLE', itemId: 'sri-cyc-1' } }),
    );
    await open({}, locale);
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click((await row('sri-cyc-1')).getByRole('button', { name: TEXT[locale].arrived }));
    fireEvent.click(await screen.findByTestId('version-lower-price-sri-cyc-1'));
    fireEvent.change(await screen.findByTestId('f2-revise-amount-sri-cyc-1'), { target: { value: '30' } });
    fireEvent.click(screen.getByTestId('f2-revise-send-sri-cyc-1'));
    const panel = within(screen.getByTestId('f2-panel-reduce-sri-cyc-1'));
    await waitFor(() => expect(panel.getByRole('alert').textContent).toBe(NOT_APPLICABLE[locale]));
    return { revise, panel };
  }

  it.each(['es', 'en'] as const)('%s: regla 11 · tras el 409 «Enviar» queda deshabilitado y un segundo toque no manda nada', async (locale) => {
    const { revise } = await rejected(locale);
    const send = screen.getByTestId('f2-revise-send-sri-cyc-1');
    await waitFor(() => expect(send).not.toHaveAttribute('aria-busy', 'true'));
    expect(send).toBeDisabled();
    fireEvent.click(send);
    await new Promise((r) => setTimeout(r, 20));
    expect(revise).toHaveBeenCalledTimes(1);
  });

  it.each(['es', 'en'] as const)('%s: regla 11 · cambiar monto, motivo, nota o versión no reactiva ni borra la frase', async (locale) => {
    const { revise, panel } = await rejected(locale);
    const still = () => {
      expect(panel.getByRole('alert').textContent).toBe(NOT_APPLICABLE[locale]);
      expect(screen.getByTestId('f2-revise-send-sri-cyc-1')).toBeDisabled();
    };
    fireEvent.change(screen.getByTestId('f2-revise-amount-sri-cyc-1'), { target: { value: '25' } });
    still();
    fireEvent.change(screen.getByTestId('f2-revise-reason-sri-cyc-1'), { target: { value: 'other' } });
    still();
    fireEvent.change(panel.getByRole('textbox', { name: /^(Explica la razón|Explain the reason)/ }), { target: { value: 'nota inventada de prueba' } });
    still();
    await pickLang('sri-cyc-1', 'en');
    still();
    expect(revise).toHaveBeenCalledTimes(1);
  });

  it.each(['es', 'en'] as const)('%s: regla 11 · «Cancelar» cierra y «Bajar precio» reabre el panel normal, que envía sin la marca', async (locale) => {
    const { revise, panel } = await rejected(locale);
    revise.mockResolvedValue({} as never);
    fireEvent.click(panel.getByRole('button', { name: locale === 'es' ? 'Cancelar' : 'Cancel' }));
    expect(screen.queryByTestId('f2-panel-reduce-sri-cyc-1')).toBeNull();
    fireEvent.click((await row('sri-cyc-1')).getByTestId('f2-reduce-sri-cyc-1'));
    const again = within(await screen.findByTestId('f2-panel-reduce-sri-cyc-1'));
    expect(again.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('f2-revise-reason-sri-cyc-1')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('f2-revise-amount-sri-cyc-1'), { target: { value: '30' } });
    fireEvent.click(screen.getByTestId('f2-revise-send-sri-cyc-1'));
    await waitFor(() => expect(revise).toHaveBeenCalledTimes(2));
    expect('manualPrice' in revise.mock.calls[1][1]).toBe(false);
  });

  it('sin la marca el cuerpo no lleva el campo', async () => {
    const revise = vi.spyOn(api, 'reviseBuylistItemPrice').mockResolvedValue({} as never);
    await open({});
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click((await row('sri-cyc-1')).getByTestId('f2-reduce-sri-cyc-1'));
    fireEvent.change(await screen.findByTestId('f2-revise-amount-sri-cyc-1'), { target: { value: '30' } });
    fireEvent.click(screen.getByTestId('f2-revise-send-sri-cyc-1'));
    await waitFor(() => expect(revise).toHaveBeenCalled());
    expect('manualPrice' in revise.mock.calls[0][1]).toBe(false);
  });
});

/** §MESA-VERSION regla 10 (criterio 18): la baja hecha desde «Por pagar» saca la solicitud de la pestaña; se anuncia fuera. */
describe('§MESA-VERSION regla 10 · baja desde «Por pagar»', () => {
  const NOTICE = {
    es: 'Solicitud sr-3005: la baja se envió al vendedor, que decide en 7 días. La solicitud volvió a «Verificando».',
    en: 'Request sr-3005: the decrease was sent to the seller, who decides within 7 days. The request is back in “Verifying”.',
  } as const;
  const GO = { es: 'Ir a «Verificando»', en: 'Go to “Verifying”' } as const;
  const PAY = { es: /^Por pagar/, en: /^To pay/ } as const;
  const VERIFY = { es: /^Verificando/, en: /^Verifying/ } as const;

  /** El spy hace de servidor: `sr-3005` es pagable hasta que sale una baja (entonces vuelve a «Verificando»). */
  async function server(locale: 'es' | 'en', startIn: 'por_pagar' | 'auto' | 'verificando') {
    const real = api.getAdminBuylist;
    const state = { payable: startIn !== 'verificando' };
    vi.spyOn(api, 'getAdminBuylist').mockImplementation(async (params) => {
      const page = await real(params);
      const data = page.data
        .filter((r) => r.id === 'sr-3005')
        .map((r) => ({
          ...r,
          isPayable: state.payable,
          items: r.items.map((it) => (it.id === 'sri-cyc-2' ? { ...it, ...REAPPEARED } : it)),
        }));
      return { ...page, data, total: data.length };
    });
    const decide = vi.spyOn(api, 'decideBuylistItem').mockImplementation(async () => {
      state.payable = false;
      return { itemStatus: 'ajustada' } as never;
    });
    const revise = vi.spyOn(api, 'reviseBuylistItemPrice').mockImplementation(async () => {
      state.payable = false;
      return {} as never;
    });
    renderWithProviders(<M5View />, locale);
    const tabName = startIn === 'verificando' ? VERIFY[locale] : PAY[locale];
    const tab = await screen.findByRole('tab', { name: tabName });
    if (startIn !== 'auto') fireEvent.click(tab);
    await screen.findByTestId('m5-item-sri-cyc-2');
    expect(screen.getByRole('tab', { name: tabName })).toHaveAttribute('aria-selected', 'true');
    return { decide, revise };
  }
  async function byApprove(locale: 'es' | 'en') {
    await pickLang('sri-cyc-2', 'es');
    fireEvent.click((await row('sri-cyc-2')).getByRole('button', { name: TEXT[locale].arrived }));
  }
  async function byPanel(locale: 'es' | 'en') {
    await pickLang('sri-cyc-2', 'es');
    fireEvent.click((await row('sri-cyc-2')).getByTestId('f2-reduce-sri-cyc-2'));
    fireEvent.change(await screen.findByTestId('f2-revise-amount-sri-cyc-2'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: TEXT[locale].send }));
  }

  it.each([
    ['es', 'por_pagar', 'aprobar', byApprove],
    ['en', 'por_pagar', 'aprobar', byApprove],
    ['es', 'por_pagar', 'panel', byPanel],
    ['en', 'por_pagar', 'panel', byPanel],
    ['es', 'auto', 'aprobar', byApprove],
    ['es', 'auto', 'panel', byPanel],
  ] as const)('%s, pestaña %s, por %s: aviso de página con folio, la pestaña no cambia y el botón lleva', async (locale, startIn, _path, act) => {
    await server(locale, startIn);
    await act(locale);
    await waitFor(() => expect(screen.queryByTestId('m5-request-sr-3005')).toBeNull());
    const notice = screen.getByTestId('m5-page-notice');
    expect(within(notice).getByRole('status').textContent).toContain(NOTICE[locale]);
    expect(screen.getByRole('tab', { name: PAY[locale] })).toHaveAttribute('aria-selected', 'true');
    expect(notice).toHaveFocus();
    fireEvent.click(within(notice).getByRole('button', { name: GO[locale] }));
    expect(screen.getByRole('tab', { name: VERIFY[locale] })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByTestId('m5-request-sr-3005')).toBeInTheDocument();
  });

  it.each([
    ['aprobar', byApprove],
    ['panel', byPanel],
  ] as const)('desde «Verificando», por %s: como hoy (sin aviso de página)', async (path, act) => {
    const { decide, revise } = await server('es', 'verificando');
    await act('es');
    await waitFor(() => expect(path === 'aprobar' ? decide : revise).toHaveBeenCalled());
    const card = await screen.findByTestId('m5-request-sr-3005');
    await waitFor(() => expect(within(card).queryAllByRole('status').length).toBeGreaterThan(0));
    expect(screen.queryByTestId('m5-page-notice')).toBeNull();
  });
});
