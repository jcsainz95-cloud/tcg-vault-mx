import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import { renderWithProviders } from '@/test/render';
import { M5View } from './M5View';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import type { AdminSellItemDTO } from '@/types/contract';
import esMessages from '../../../../../../messages/es.json';
import enMessages from '../../../../../../messages/en.json';

/**
 * §MESA-ALZA (docs/API_CONTRACT_MESA_ALZA.md): la mesa enseña la cifra antes de pagar de más. El spy HACE DE SERVIDOR: la
 * pantalla solo usa lo que el contrato le manda. Las líneas salen de `sr-3005` con un parche por prueba; montos inventados.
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

const BAJA = {
  state: 'pending' as const,
  proposedCents: 40000,
  previousCents: 90000,
  proposedAt: '2026-09-02T10:00:00.000Z',
  expiresAt: '2030-01-01T00:00:00.000Z',
};

type Patches = Record<string, Partial<AdminSellItemDTO>>;

async function open(patches: Patches, locale: 'es' | 'en' = 'es', request: Record<string, unknown> = {}, tab?: RegExp) {
  const real = api.getAdminBuylist;
  const read = vi.spyOn(api, 'getAdminBuylist').mockImplementation(async (params) => {
    const page = await real(params);
    return {
      ...page,
      data: page.data.map((r) => ({
        ...r,
        ...(r.id === 'sr-3005' ? request : {}),
        items: r.items.map((it) => ({ ...it, ...patches[it.id] })),
      })),
    };
  });
  renderWithProviders(<M5View />, locale);
  fireEvent.click(await screen.findByRole('tab', { name: tab ?? (locale === 'es' ? /^Verificando/ : /^Verifying/) }));
  return read;
}

const row = async (id: string) => within(await screen.findByTestId(`m5-item-${id}`));
const pickLang = async (id: string, lang: 'en' | 'es') =>
  fireEvent.click((await screen.findByTestId(`received-version-${id}`)).querySelector(`button[data-lang="${lang}"]`)!);
const approveOf = (id: string) => screen.getByTestId(`f2-approve-${id}`);

const LABEL = {
  es: { agreed: 'Aprobar al pactado', arrived: 'Aprobar lo que llegó', agreedCancels: 'Aprobar al pactado (retira la baja)', arrivedCancels: 'Aprobar lo que llegó (retira la baja)' },
  en: {
    agreed: 'Approve at agreed price',
    arrived: 'Approve what arrived',
    agreedCancels: 'Approve at agreed price (withdraws the reduction)',
    arrivedCancels: 'Approve what arrived (withdraws the reduction)',
  },
} as const;

const MISMATCH = {
  es: 'Distinto de lo declarado (Inglés): al aprobar se vuelve a valorar. Si vale menos, el vendedor decide en 7 días; si vale más, verás cuánto antes de pagarlo.',
  en: "Differs from declared (English): approving re-prices it. If it is worth less, the seller decides within 7 days; if it is worth more, you'll see how much before paying it.",
} as const;

describe('§MESA-ALZA · antes del primer toque', () => {
  it.each(['es', 'en'] as const)('%s: con otra versión el botón deja de decir «al pactado»; con la declarada, igual que siempre', async (locale) => {
    await open({}, locale);
    await pickLang('sri-cyc-1', 'en');
    expect(approveOf('sri-cyc-1').textContent).toBe(LABEL[locale].agreed);
    await pickLang('sri-cyc-1', 'es');
    expect(approveOf('sri-cyc-1').textContent).toBe(LABEL[locale].arrived);
    expect(screen.getByTestId('received-version-mismatch-sri-cyc-1').textContent).toBe(MISMATCH[locale]);
    await pickLang('sri-cyc-1', 'en');
    expect(approveOf('sri-cyc-1').textContent).toBe(LABEL[locale].agreed);
  });

  it.each(['es', 'en'] as const)('%s: con baja viva, «(retira la baja)» también cambia', async (locale) => {
    await open({ 'sri-cyc-1': { itemStatus: 'ajustada', revision: BAJA } }, locale);
    await screen.findByTestId('f2-waiting-sri-cyc-1');
    expect(approveOf('sri-cyc-1').textContent).toBe(LABEL[locale].agreedCancels);
    await pickLang('sri-cyc-1', 'es');
    expect(approveOf('sri-cyc-1').textContent).toBe(LABEL[locale].arrivedCancels);
  });
});

/** Montos inventados: pactado $900.00, la versión que llegó $1,500.00; depósito proyectado 1,620.00 − 99.00 = 1,521.00. */
const PAYOUT = { grossCents: 162000, shippingFeeCents: 9900, netCents: 152100 };
const rise = (approveCents = 150000, payout: typeof PAYOUT | null = PAYOUT, itemId = 'sri-cyc-1') =>
  new ApiClientError(409, {
    code: 'PRICE_INCREASE_NOT_CONFIRMED',
    message: 'Price increase not confirmed',
    details: { itemId, agreedCents: 90000, approveCents, payout },
  });

const COPY = {
  es: {
    notice: 'Llegó una versión que vale más: por esta carta se pagarán $1,500.00 (pactado $900.00).',
    confirm: 'Aprobar y pagar $1,500.00',
    line: 'Si apruebas el alza: $1,620.00 − $99.00 = se depositarían $1,521.00',
  },
  en: {
    notice: 'The version that arrived is worth more: this card will be paid at $1,500.00 (agreed $900.00).',
    confirm: 'Approve and pay $1,500.00',
    line: 'If you approve the increase: $1,620.00 − $99.00 = $1,521.00 would be deposited',
  },
} as const;

const money = (s: string | null | undefined) => (s ?? '').replace(/MX/g, '').replace(/\u00a0/g, ' ');
const notice = (id = 'sri-cyc-1') => screen.queryByTestId(`price-rise-${id}`);
/** Criterio 20: marcar «Leí la cifra» enciende el botón. */
const readBox = (id = 'sri-cyc-1') => within(notice(id)!).getByRole('checkbox');
const readIt = (id = 'sri-cyc-1') => fireEvent.click(readBox(id));
const barFigures = () => ['payout-gross', 'payout-shipping', 'payout-net'].map((id) => within(screen.getByTestId('payout-bar-sr-3005')).getByTestId(id).textContent);

describe('§MESA-ALZA criterio 12 · el 409 enseña la cifra y solo otro toque guarda', () => {
  it.each(['es', 'en'] as const)('%s: aviso, botón con la cifra, línea bajo la barra; el segundo toque reenvía lo mismo con la cifra', async (locale) => {
    const decide = vi.spyOn(api, 'decideBuylistItem').mockRejectedValueOnce(rise()).mockResolvedValue({ itemStatus: 'aprobada' } as never);
    await open({}, locale);
    await pickLang('sri-cyc-1', 'es');
    const before = barFigures();
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(notice()).not.toBeNull());
    expect(money(within(notice()!).getByRole('alert').textContent)).toBe(COPY[locale].notice);
    expect(money(approveOf('sri-cyc-1').textContent)).toBe(COPY[locale].confirm);
    expect(money(screen.getByTestId('increase-payout').textContent)).toBe(COPY[locale].line);
    expect(screen.getByTestId('payout-bar-sr-3005')).toContainElement(screen.getByTestId('increase-payout'));
    expect(barFigures()).toEqual(before);
    await waitFor(() => expect(notice()).toHaveFocus());
    expect(decide).toHaveBeenCalledTimes(1);
    expect(decide.mock.calls[0][1]).not.toHaveProperty('expectedApprovedCents');
    readIt();
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(decide.mock.calls[1][1]).toEqual({ ...decide.mock.calls[0][1], expectedApprovedCents: 150000 });
    await waitFor(() => expect(notice()).toBeNull());
    expect(screen.queryByTestId('increase-payout')).toBeNull();
  });

  it('cambiar la elección borra aviso, cifra y línea; el siguiente toque va SIN cifra', async () => {
    const decide = vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(rise());
    await open({});
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(notice()).not.toBeNull());
    await pickLang('sri-cyc-1', 'en');
    expect(notice()).toBeNull();
    expect(screen.queryByTestId('increase-payout')).toBeNull();
    expect(approveOf('sri-cyc-1').textContent).toBe(LABEL.es.agreed);
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(decide.mock.calls[1][1]).not.toHaveProperty('expectedApprovedCents');
  });

  it('un segundo 409 sustituye las cifras y no reenvía solo', async () => {
    const decide = vi
      .spyOn(api, 'decideBuylistItem')
      .mockRejectedValueOnce(rise())
      .mockRejectedValueOnce(rise(175000, { grossCents: 187000, shippingFeeCents: 9900, netCents: 177100 }));
    await open({});
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(notice()).not.toBeNull());
    readIt();
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(money(approveOf('sri-cyc-1').textContent)).toBe('Aprobar y pagar $1,750.00'));
    expect(money(screen.getByTestId('increase-payout').textContent)).toContain('$1,771.00');
    expect(screen.getAllByTestId('increase-payout')).toHaveLength(1);
    expect(decide).toHaveBeenCalledTimes(2);
  });

  it('otra respuesta (otra carta) borra el aviso', async () => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValueOnce(rise()).mockResolvedValue({ itemStatus: 'aprobada' } as never);
    await open({});
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(notice()).not.toBeNull());
    await pickLang('sri-cyc-2', 'en');
    fireEvent.click(approveOf('sri-cyc-2'));
    await waitFor(() => expect(notice()).toBeNull());
    expect(screen.queryByTestId('increase-payout')).toBeNull();
  });

  it('recargar la lista borra el aviso (aquí: rechazar otra carta, que solo recarga)', async () => {
    const decide = vi.spyOn(api, 'decideBuylistItem').mockRejectedValueOnce(rise()).mockResolvedValue({ itemStatus: 'rechazada' } as never);
    const read = await open({});
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(notice()).not.toBeNull());
    const reads = read.mock.calls.length;
    fireEvent.click(screen.getByTestId('f2-reject-sri-cyc-2'));
    const panel = await screen.findByTestId('f2-panel-reject-sri-cyc-2');
    fireEvent.click(within(panel).getByRole('radio', { name: 'No es la carta que declaró' }));
    await waitFor(() => expect(screen.getByTestId('f2-reject-send-sri-cyc-2')).not.toBeDisabled());
    fireEvent.click(screen.getByTestId('f2-reject-send-sri-cyc-2'));
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(reads));
    await waitFor(() => expect(notice()).toBeNull());
    expect(decide.mock.calls.filter((c) => c[1].decision === 'approve')).toHaveLength(1);
  });

  it('payout:null (sin oferta) ⇒ aviso y botón con la cifra, sin línea de depósito', async () => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(rise(150000, null));
    await open({});
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(notice()).not.toBeNull());
    expect(screen.queryByTestId('increase-payout')).toBeNull();
  });

  it('solicitud `recibida` (sin barra) ⇒ el neto va dentro del aviso', async () => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(rise());
    await open({}, 'es', { status: 'recibida', payout: null }, /^Recibidas|^En camino|^Verificando/);
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(notice()).not.toBeNull());
    expect(screen.queryByTestId('payout-bar-sr-3005')).toBeNull();
    expect(money(within(notice()!).getByTestId('increase-payout').textContent)).toBe(COPY.es.line);
  });
});

describe('§MESA-ALZA criterio 20 · el botón con la cifra espera a que se marque la casilla', () => {
  const CHECK = {
    es: /^Leí la cifra: quiero pagar (MX)?\$1,500\.00\.$/,
    en: /^I read the amount: I want to pay (MX)?\$1,500\.00\.$/,
  } as const;

  it.each(['es', 'en'] as const)('%s: apagado y sin marcar; tocarlo no envía; marcado se enciende y envía', async (locale) => {
    const decide = vi.spyOn(api, 'decideBuylistItem').mockRejectedValueOnce(rise()).mockResolvedValue({ itemStatus: 'aprobada' } as never);
    await open({}, locale);
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(notice()).not.toBeNull());
    const box = within(notice()!).getByRole('checkbox', { name: CHECK[locale] });
    expect(box).not.toBeChecked();
    expect(approveOf('sri-cyc-1')).toBeDisabled();
    // Que esté apagado no es la única pista: el botón apunta a la frase de la casilla.
    expect(approveOf('sri-cyc-1')).toHaveAccessibleDescription(CHECK[locale]);
    fireEvent.click(approveOf('sri-cyc-1'));
    fireEvent.click(box);
    expect(box).toBeChecked();
    expect(approveOf('sri-cyc-1')).not.toBeDisabled();
    expect(decide).toHaveBeenCalledTimes(1);
    fireEvent.click(box);
    expect(approveOf('sri-cyc-1')).toBeDisabled();
    fireEvent.click(box);
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(decide.mock.calls[1][1]).toMatchObject({ expectedApprovedCents: 150000 });
  });

  it('otro 409 la trae sin marcar y el botón apagado, con el foco otra vez en el aviso', async () => {
    const decide = vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(rise());
    await open({});
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(notice()).not.toBeNull());
    readIt();
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(notice()).toHaveFocus());
    expect(readBox()).not.toBeChecked();
    expect(approveOf('sri-cyc-1')).toBeDisabled();
  });

  it('cambiar la elección borra la marca con el aviso', async () => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(rise());
    await open({});
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(notice()).not.toBeNull());
    readIt();
    await pickLang('sri-cyc-1', 'en');
    await pickLang('sri-cyc-1', 'es');
    expect(approveOf('sri-cyc-1')).not.toBeDisabled();
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(notice()).not.toBeNull());
    expect(readBox()).not.toBeChecked();
    expect(approveOf('sri-cyc-1')).toBeDisabled();
  });
});

/**
 * La CI (Chromium 141) no movía la página con `scrollIntoView({ block: 'nearest' })` + `scroll-margin-bottom`: el aviso
 * quedaba dentro de la ventana y debajo de la barra fija. jsdom no maqueta: las cajas son inventadas.
 */
describe('§MESA-ALZA · el aviso queda sobre la barra sin depender de scroll-margin', () => {
  it('aviso dentro de la ventana pero bajo la barra ⇒ se desplaza justo lo que la barra tapa, más 8', async () => {
    const boxes: Record<string, [number, number]> = { 'price-rise-sri-cyc-1': [600, 720], 'payout-bar-sr-3005': [540, 844] };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const [top, bottom] = boxes[this.getAttribute('data-testid') ?? ''] ?? [0, 0];
      return { top, bottom, height: bottom - top, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(rise());
    await open({});
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(scrollBy).toHaveBeenCalledWith(0, 720 + 8 - 540));
  });
});

describe('§MESA-ALZA criterio 13 · 403 del tope del operador', () => {
  const over = () =>
    new ApiClientError(403, {
      code: 'OVER_OPERATOR_CAP',
      message: 'The gross exceeds the operator offer cap',
      details: { itemId: 'sri-cyc-1', grossCents: 162000, capCents: 150000, agreedCents: 90000, approveCents: 150000 },
    });
  it.each([
    ['es', 'Esta carta se pagaría en $1,500.00 (pactado $900.00). Para tu tope la solicitud cuenta $1,620.00 y tu límite es $1,500.00. No se guardó nada: pídele al dueño que la apruebe.'],
    ['en', 'This card would be paid at $1,500.00 (agreed $900.00). Against your limit the request counts $1,620.00 and your limit is $1,500.00. Nothing was saved: ask the owner to approve it.'],
  ] as const)('%s: aviso con las cuatro cifras, sin botón de confirmar ni de insistir', async (locale, text) => {
    const decide = vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(over());
    await open({}, locale);
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(notice()).not.toBeNull());
    expect(money(within(notice()!).getByRole('alert').textContent)).toBe(text);
    expect(within(notice()!).queryByRole('button')).toBeNull();
    expect(approveOf('sri-cyc-1')).toBeDisabled();
    expect(approveOf('sri-cyc-1').textContent).toBe(LABEL[locale].arrived);
    await waitFor(() => expect(notice()).toHaveFocus());
    expect(screen.queryByTestId('increase-payout')).toBeNull();
    expect(document.body.textContent).not.toContain('pide al dueño que la marque');
    expect(document.body.textContent).not.toContain('Pídele al dueño que la marque');
    expect(decide).toHaveBeenCalledTimes(1);
    await pickLang('sri-cyc-1', 'en');
    expect(notice()).toBeNull();
    expect(approveOf('sri-cyc-1')).not.toBeDisabled();
  });
});

describe('§MESA-ALZA criterio 14 · «No llegó» que llega más cara', () => {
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
  it.each(['es', 'en'] as const)('%s: el botón no dice «al pactado», y el 409 pide confirmar la cifra', async (locale) => {
    const decide = vi
      .spyOn(api, 'decideBuylistItem')
      .mockRejectedValueOnce(rise(150000, PAYOUT, 'sri-cyc-2'))
      .mockResolvedValue({ itemStatus: 'aprobada' } as never);
    await open({ 'sri-cyc-2': REAPPEARED }, locale);
    await pickLang('sri-cyc-2', 'es');
    expect(approveOf('sri-cyc-2').textContent).toBe(LABEL[locale].arrived);
    fireEvent.click(approveOf('sri-cyc-2'));
    await waitFor(() => expect(notice('sri-cyc-2')).not.toBeNull());
    expect(money(approveOf('sri-cyc-2').textContent)).toBe(COPY[locale].confirm);
    readIt('sri-cyc-2');
    fireEvent.click(approveOf('sri-cyc-2'));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(decide.mock.calls[1][1]).toMatchObject({ decision: 'approve', receivedLanguage: 'es', expectedApprovedCents: 150000 });
  });
});

describe('§MESA-ALZA · insignia y frases que nombraban el botón', () => {
  const APPROVED = { itemStatus: 'aprobada' as const, offeredPriceCents: 90000 };
  it.each([
    ['es', 'Aprobada por lo que llegó', 'Aprobada al pactado'],
    ['en', 'Approved for what arrived', 'Approved at agreed price'],
  ] as const)('%s: aprobada por más que lo ofrecido ⇒ «por lo que llegó»; por lo ofrecido ⇒ «al pactado»', async (locale, arrived, agreed) => {
    await open({ 'sri-cyc-1': { ...APPROVED, approvedPriceCents: 150000 }, 'sri-cyc-2': { ...APPROVED, offeredPriceCents: 12000, approvedPriceCents: 12000 } }, locale);
    expect((await screen.findByTestId('f2-approved-sri-cyc-1')).textContent).toContain(arrived);
    expect(screen.getByTestId('f2-approved-sri-cyc-2').textContent).toContain(agreed);
  });

  it.each(['es', 'en'] as const)('%s: ninguna de las dos frases sustituidas nombra el botón', (locale) => {
    const errors = (locale === 'es' ? esMessages : enMessages).admin.m5.flow.f2.revise.errors;
    expect(errors.manualNotApplicable + errors.notCheaper).not.toMatch(/al pactado|at agreed price/i);
  });
});

describe('§MESA-ALZA criterio 19 · la baja que la persona vio', () => {
  const changed = () =>
    new ApiClientError(409, { code: 'CONFLICT', message: 'modified', details: { itemId: 'sri-cyc-1', reason: 'CONCURRENT_UPDATE' } });
  const TEXT = {
    es: 'Esta carta cambió mientras la mirabas y no se guardó nada. Ya se actualizó: revísala antes de volver a decidir.',
    en: 'This card changed while you were looking at it and nothing was saved. It has been refreshed: check it before deciding again.',
  } as const;

  it('todo approve dice qué baja se vio: su fecha, o null si la fila no mostraba ninguna', async () => {
    const decide = vi.spyOn(api, 'decideBuylistItem').mockResolvedValue({ itemStatus: 'aprobada' } as never);
    await open({ 'sri-cyc-1': { itemStatus: 'ajustada', revision: BAJA } });
    await screen.findByTestId('f2-waiting-sri-cyc-1');
    await pickLang('sri-cyc-1', 'en');
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(1));
    expect(decide.mock.calls[0][1]).toHaveProperty('expectedRevisionProposedAt', BAJA.proposedAt);
    await pickLang('sri-cyc-2', 'en');
    fireEvent.click(approveOf('sri-cyc-2'));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(decide.mock.calls[1][1]).toHaveProperty('expectedRevisionProposedAt', null);
  });

  it('el toque que confirma la cifra también lo manda', async () => {
    const decide = vi.spyOn(api, 'decideBuylistItem').mockRejectedValueOnce(rise()).mockResolvedValue({ itemStatus: 'aprobada' } as never);
    await open({ 'sri-cyc-1': { itemStatus: 'ajustada', revision: BAJA } });
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(notice()).not.toBeNull());
    readIt();
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(decide.mock.calls[1][1]).toMatchObject({ expectedApprovedCents: 150000, expectedRevisionProposedAt: BAJA.proposedAt });
  });

  it.each(['es', 'en'] as const)('%s: 409 CONCURRENT_UPDATE ⇒ recarga, lo dice en la fila, muestra el monto nuevo y no reenvía solo', async (locale) => {
    const patches: Patches = { 'sri-cyc-1': { itemStatus: 'ajustada', revision: BAJA } };
    const next = { ...BAJA, proposedCents: 35000, proposedAt: '2026-09-02T11:00:00.000Z' };
    const decide = vi.spyOn(api, 'decideBuylistItem').mockImplementationOnce(async () => {
      patches['sri-cyc-1'] = { itemStatus: 'ajustada', revision: next }; // lo que hizo «la otra pestaña»
      throw changed();
    });
    decide.mockResolvedValue({ itemStatus: 'aprobada' } as never);
    const read = await open(patches, locale);
    await screen.findByTestId('f2-waiting-sri-cyc-1');
    await pickLang('sri-cyc-1', 'en');
    const reads = read.mock.calls.length;
    fireEvent.click(approveOf('sri-cyc-1'));
    const banner = await screen.findByTestId('card-changed-sri-cyc-1');
    expect(within(banner).getByRole('alert').textContent).toBe(TEXT[locale]);
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(reads));
    await waitFor(() => expect(money(screen.getByTestId('f2-waiting-sri-cyc-1').textContent)).toContain('$350.00'));
    expect(screen.getByTestId('card-changed-sri-cyc-1')).toBeInTheDocument();
    expect(screen.queryByTestId('m5-card-changed-gone')).toBeNull();
    expect(decide).toHaveBeenCalledTimes(1);
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(decide.mock.calls[1][1]).toHaveProperty('expectedRevisionProposedAt', next.proposedAt);
    await waitFor(() => expect(screen.queryByTestId('card-changed-sri-cyc-1')).toBeNull());
  });

  const GONE = {
    es: 'No se guardó nada: la carta cambió mientras la mirabas y su solicitud ya no está en esta pestaña. Revisa dónde quedó antes de volver a decidir.',
    en: 'Nothing was saved: the card changed while you were looking at it and its request is no longer on this tab. Check where it went before deciding again.',
  } as const;
  const top = () => screen.queryByTestId('m5-card-changed-gone');

  /**
   * «La otra pestaña» saca la solicitud: la recarga se retiene hasta `release()` y ya no la trae.
   * Sin `clickTab` la mesa queda en la pestaña automática y solo `sr-3005` está en «Verificando».
   */
  async function openAndLoseRequest(locale: 'es' | 'en', clickTab = true) {
    const real = api.getAdminBuylist;
    let gate: Promise<void> | null = null;
    let release = () => {};
    let lost = false;
    vi.spyOn(api, 'getAdminBuylist').mockImplementation(async (params) => {
      await gate;
      const page = await real(params);
      const auto = page.data.filter((r) => r.id === 'sr-3005' || r.status === 'pagada' || r.status === 'aprobada');
      const base = clickTab ? page.data : auto;
      if (!lost) return { ...page, data: base, total: base.length };
      const data = page.data.filter((r) => r.id !== 'sr-3005' && base.includes(r));
      return { ...page, data, total: data.length };
    });
    const decide = vi.spyOn(api, 'decideBuylistItem').mockImplementationOnce(async () => {
      lost = true;
      gate = new Promise<void>((resolve) => (release = resolve));
      throw changed();
    });
    decide.mockResolvedValue({ itemStatus: 'aprobada' } as never);
    renderWithProviders(<M5View />, locale);
    const verifying = { name: locale === 'es' ? /^Verificando/ : /^Verifying/ };
    if (clickTab) fireEvent.click(await screen.findByRole('tab', verifying));
    await pickLang('sri-cyc-1', 'en');
    expect(screen.getByRole('tab', verifying)).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(approveOf('sri-cyc-1'));
    return { decide, release: () => release() };
  }

  it.each(['es', 'en'] as const)('%s: si la solicitud ya no viene, lo advierte arriba (no en verde) y no reenvía solo', async (locale) => {
    const { decide, release } = await openAndLoseRequest(locale);
    // Con la lista todavía recargando no se da la fila por perdida.
    await screen.findByTestId('card-changed-sri-cyc-1');
    expect(top()).toBeNull();
    release();
    await waitFor(() => expect(top()).not.toBeNull());
    expect(within(top()!).getByRole('alert').textContent).toBe(GONE[locale]);
    expect(within(top()!).getByRole('alert')).toHaveAttribute('data-variant', 'warning');
    expect(screen.queryByTestId('m5-item-sri-cyc-1')).toBeNull();
    expect(screen.queryByText(TEXT[locale])).toBeNull();
    await waitFor(() => expect(top()).toHaveFocus());
    expect(decide).toHaveBeenCalledTimes(1);
  });

  it('cambiar de pestaña quita la advertencia y volver no la resucita', async () => {
    const { release } = await openAndLoseRequest('es');
    await screen.findByTestId('card-changed-sri-cyc-1');
    release();
    await waitFor(() => expect(top()).not.toBeNull());
    fireEvent.click(screen.getByRole('tab', { name: /^Por pagar/ }));
    expect(top()).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /^Verificando/ }));
    expect(top()).toBeNull();
  });

  it('en la pestaña automática, al vaciarse no salta a otra: se queda y lo advierte', async () => {
    const { release } = await openAndLoseRequest('es', false);
    await screen.findByTestId('card-changed-sri-cyc-1');
    release();
    await waitFor(() => expect(top()).not.toBeNull());
    expect(screen.getByRole('tab', { name: /^Verificando/ })).toHaveAttribute('aria-selected', 'true');
  });

  it.each([
    ['automática: buscar otro folio vuelve a saltar solo a su etapa', false, /^Por pagar/],
    ['elegida a mano: buscar no la mueve', true, /^Verificando/],
  ] as const)('tras «cambió», con la pestaña %s', async (_name, clickTab, expected) => {
    const { release } = await openAndLoseRequest('es', clickTab);
    await screen.findByTestId('card-changed-sri-cyc-1');
    release();
    await waitFor(() => expect(top()).not.toBeNull());
    fireEvent.change(screen.getByRole('textbox', { name: esMessages.admin.m5.searchLabel }), { target: { value: 'sr-3003' } });
    expect(top()).toBeNull();
    expect(screen.getByRole('tab', { name: expected })).toHaveAttribute('aria-selected', 'true');
  });

  it('la fila se mira una vez: si la solicitud sale más tarde, ya no se culpa a este 409', async () => {
    let lost = false;
    let answered = 0; // lecturas CONTESTADAS (no solo pedidas)
    const real = api.getAdminBuylist;
    vi.spyOn(api, 'getAdminBuylist').mockImplementation(async (params) => {
      const page = await real(params);
      answered += 1;
      return lost ? { ...page, data: page.data.filter((r) => r.id !== 'sr-3005') } : page;
    });
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(changed());
    renderWithProviders(<M5View />);
    fireEvent.click(await screen.findByRole('tab', { name: /^Verificando/ }));
    await pickLang('sri-cyc-1', 'en');
    const before = answered;
    fireEvent.click(approveOf('sri-cyc-1'));
    await screen.findByTestId('card-changed-sri-cyc-1');
    await waitFor(() => expect(answered).toBeGreaterThan(before));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50))); // que la lista nueva llegue a la pantalla
    lost = true;
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(screen.queryByTestId('m5-item-sri-cyc-1')).toBeNull());
    expect(top()).toBeNull();
    focusManager.setFocused(undefined);
  });

  it('con la fila a la vista, cambiar de pestaña no levanta la advertencia', async () => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(changed());
    const read = await open({});
    await pickLang('sri-cyc-1', 'en');
    const reads = read.mock.calls.length;
    fireEvent.click(approveOf('sri-cyc-1'));
    await screen.findByTestId('card-changed-sri-cyc-1');
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(reads));
    await waitFor(() => expect(approveOf('sri-cyc-1')).not.toBeDisabled());
    await waitFor(() => expect(screen.getByTestId('card-changed-sri-cyc-1')).toHaveFocus());
    expect(top()).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /^Por pagar/ }));
    expect(top()).toBeNull();
  });

  it('el 409 del alza y después «cambió»: se borran aviso y cifra', async () => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValueOnce(rise()).mockRejectedValueOnce(changed());
    await open({});
    await pickLang('sri-cyc-1', 'es');
    fireEvent.click(approveOf('sri-cyc-1'));
    await waitFor(() => expect(notice()).not.toBeNull());
    readIt();
    fireEvent.click(approveOf('sri-cyc-1'));
    await screen.findByTestId('card-changed-sri-cyc-1');
    expect(notice()).toBeNull();
    expect(screen.queryByTestId('increase-payout')).toBeNull();
    expect(approveOf('sri-cyc-1').textContent).toBe(LABEL.es.arrived);
  });
});

describe('§MESA-ALZA regla 4 · 403 del tope al AJUSTAR (sin oferta)', () => {
  it('cierra el diálogo, explica en la fila y no apaga «Aprobar» (el tope fue del monto tecleado)', async () => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(
      new ApiClientError(403, {
        code: 'OVER_OPERATOR_CAP',
        message: 'x',
        details: { itemId: 'sri-cyc-1', grossCents: 162000, capCents: 150000, agreedCents: 90000, approveCents: 150000 },
      }),
    );
    await open({ 'sri-cyc-1': { offerDecision: null, offeredPriceCents: null } });
    await pickLang('sri-cyc-1', 'en');
    fireEvent.click((await row('sri-cyc-1')).getByRole('button', { name: esMessages.admin.m5.adjust }));
    fireEvent.click(await screen.findByRole('button', { name: esMessages.admin.m5.adjustConfirm }));
    await waitFor(() => expect(notice()).not.toBeNull());
    expect(money(within(notice()!).getByRole('alert').textContent)).toContain('tu límite es $1,500.00');
    expect(screen.queryByRole('button', { name: esMessages.admin.m5.adjustConfirm })).toBeNull();
    expect(approveOf('sri-cyc-1')).not.toBeDisabled();
  });
});
