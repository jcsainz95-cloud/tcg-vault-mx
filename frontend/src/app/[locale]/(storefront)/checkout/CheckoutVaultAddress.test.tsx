import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { setStoredUser } from '@/lib/session';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import * as fx from '@/lib/mock/fixtures';
import { resetMockDiscounts } from '@/lib/mock/discounts';
import type { AddressDTO, UserDTO } from '@/types/contract';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/checkout',
}));

// eslint-disable-next-line import/first
import { CheckoutView } from './CheckoutView';
// eslint-disable-next-line import/first
import { setCheckoutViewport } from './test-viewport';

/** §BOVEDA-DIRECCION §4 (criterios BD-7 y BD-8): dirección obligatoria en el checkout con cuenta. */

const USER: UserDTO = { id: 'u-bd', email: 'cliente@example.com', name: 'Ana López', role: 'customer', locale: 'es', emailVerified: true };

const ROW: AddressDTO = {
  id: 'bd-1',
  recipientName: 'Ana López',
  line1: 'Calle 5 de Mayo 10',
  neighborhood: 'Juárez',
  city: 'Cuauhtémoc',
  state: 'Ciudad de México',
  postalCode: '06600',
  country: 'MX',
  phone: '5512345678',
  references: null,
  isDefault: true,
  complete: true,
};

let original: AddressDTO[];
/** La libreta del simulador: `createAddress`/`updateAddress` escriben sobre ella. */
const book = (...rows: AddressDTO[]) => fx.mockAddresses.splice(0, fx.mockAddresses.length, ...rows.map((r) => ({ ...r })));

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  resetMockDiscounts();
  original = [...fx.mockAddresses];
  book();
  setStoredUser(USER);
  window.localStorage.setItem('tcg.cart', JSON.stringify({ ids: ['inv-1002'], accessories: [], deckPulls: [], updatedAt: Date.now() }));
});
afterEach(() => {
  fx.mockAddresses.splice(0, fx.mockAddresses.length, ...original);
});

const aside = () => screen.getByRole('complementary');
const payButton = () => within(aside()).getByRole('button', { name: /^(Pagar|Pay)/ });
const section = () => screen.getByTestId('vault-address');
const reasonOf = (el: HTMLElement) => document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent ?? null;
const rejection = (code: string, details: Record<string, unknown>) => new ApiClientError(422, { code, message: 'x', details });

async function renderCheckout(locale: 'es' | 'en' = 'es') {
  renderWithProviders(<CheckoutView />, locale);
  await screen.findByTestId('vault-address');
}

async function fillForm() {
  const s = within(section());
  await s.findByLabelText('Calle y número');
  const set = (label: string, value: string) => fireEvent.change(s.getByLabelText(label), { target: { value } });
  set('Nombre', 'Ana');
  set('Apellidos', 'López');
  set('Calle y número', 'Calle 5 de Mayo 10');
  set('Código postal', '06600');
  await s.findByRole('option', { name: 'Juárez' });
  fireEvent.change(s.getByRole('combobox', { name: 'Colonia' }), { target: { value: 'Juárez' } });
  set('Teléfono', '5512345678');
}

describe('checkout con cuenta · dirección para la bóveda (escritorio)', () => {
  setCheckoutViewport('desktop');

  const COPY = {
    es: ['Tu dirección', 'La pedimos para verificar tu cuenta y poder enviarte tus cartas cuando las retires. Hoy no se envía nada ni se cobra envío.', 'Agrega tu dirección para pagar.', 'Completa tu dirección para pagar.', 'Completar dirección'],
    en: ['Your address', 'We ask for it to verify your account and to ship your cards when you withdraw them. Nothing ships today and there is no shipping charge.', 'Add your address to pay.', 'Complete your address to pay.', 'Complete address'],
  } as const;

  for (const locale of ['es', 'en'] as const) {
    const [title, why, missing, incomplete, cta] = COPY[locale];

    it(`BD-7 (${locale}): sin dirección ⇒ alta en la página, sin modal, y «Pagar» apagado con su motivo`, async () => {
      await renderCheckout(locale);
      expect(await within(section()).findByText(why)).toBeInTheDocument();
      expect(within(section()).getByRole('heading', { name: title })).toBeInTheDocument();
      expect(section().querySelector('form')).not.toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(payButton()).toBeDisabled();
      expect(reasonOf(payButton())).toBe(missing);
    });

    it(`BD-8 (${locale}): incompleta ⇒ «${cta}» y «Pagar» apagado con su motivo`, async () => {
      book({ ...ROW, neighborhood: null, complete: false });
      await renderCheckout(locale);
      expect(await within(section()).findByRole('button', { name: cta })).toBeInTheDocument();
      expect(section().querySelector('form')).toBeNull();
      expect(payButton()).toBeDisabled();
      expect(reasonOf(payButton())).toBe(incomplete);
    });
  }

  it('BD-7: al guardar se enciende sin recargar, conserva carrito y código, y paga con ellos', async () => {
    const user = userEvent.setup();
    const session = vi.spyOn(api, 'createCheckoutSession');
    await renderCheckout();
    await user.click(screen.getByRole('button', { name: '¿Tienes un código?' }));
    await user.type(screen.getByLabelText('Código de descuento'), 'SEPT10');
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    await within(aside()).findByTestId('amount-breakdown-discount');
    await fillForm();
    fireEvent.click(within(section()).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(payButton()).toBeEnabled());
    expect(payButton()).not.toHaveAttribute('aria-describedby');
    expect(within(section()).getByRole('status')).toHaveTextContent('Dirección guardada. Ya puedes pagar.');
    expect(within(section()).getByRole('heading', { name: 'Tu dirección' })).toHaveFocus();
    expect(screen.getByTestId('vault-address-summary')).toHaveTextContent('Ana López · Calle 5 de Mayo 10, Juárez');
    expect(within(aside()).getByTestId('amount-breakdown-discount')).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem('tcg.cart') ?? '{}').ids).toEqual(['inv-1002']);
    await user.click(payButton());
    await waitFor(() => expect(session).toHaveBeenCalledWith(['inv-1002'], undefined, 'SEPT10'));
  });

  it('BD-8: completar la dirección incompleta enciende «Pagar»', async () => {
    book({ ...ROW, neighborhood: null, complete: false });
    await renderCheckout();
    expect(await within(section()).findByText('Dirección incompleta: falta la colonia.')).toBeInTheDocument();
    fireEvent.click(within(section()).getByRole('button', { name: 'Completar dirección' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('option', { name: 'Juárez' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Colonia' }), { target: { value: 'Juárez' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(payButton()).toBeEnabled());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('vault-address-summary')).toBeInTheDocument();
  });

  it('sin destinatario ⇒ lo nombra y ofrece «Completar dirección»', async () => {
    book({ ...ROW, recipientName: '   ' });
    await renderCheckout();
    expect(await within(section()).findByText('Falta el nombre de quien recibe')).toBeInTheDocument();
    expect(within(section()).getByRole('button', { name: 'Completar dirección' })).toBeInTheDocument();
    expect(payButton()).toBeDisabled();
  });

  it('una dirección fuera de México no cuenta: se pide el alta', async () => {
    book({ ...ROW, country: 'US' });
    await renderCheckout();
    expect(await within(section()).findByLabelText('Calle y número')).toBeInTheDocument();
    expect(payButton()).toBeDisabled();
  });

  it('utilizable (aunque la predeterminada esté incompleta): resumen, enlace a la cuenta, sin selector y «Pagar» encendido', async () => {
    book({ ...ROW, id: 'bd-old', complete: false }, { ...ROW, id: 'bd-2', line1: 'Av. Reforma 222', isDefault: false });
    await renderCheckout();
    expect(await screen.findByTestId('vault-address-summary')).toHaveTextContent('Av. Reforma 222');
    expect(within(section()).getByRole('link', { name: 'Administrar en mi cuenta' })).toHaveAttribute('href', '/account#addresses');
    expect(within(section()).queryByRole('combobox')).toBeNull();
    expect(within(section()).queryByRole('button')).toBeNull();
    await waitFor(() => expect(payButton()).toBeEnabled());
  });

  it('si la libreta no se puede leer: «Pagar» apagado con motivo y reintento', async () => {
    vi.spyOn(api, 'listAddresses').mockRejectedValueOnce(new ApiClientError(500, { code: 'INTERNAL', message: 'x' }));
    book(ROW);
    await renderCheckout();
    await waitFor(() => expect(reasonOf(payButton())).toBe('No pudimos leer tu dirección. Reintenta para pagar.'));
    expect(payButton()).toBeDisabled();
    fireEvent.click(within(section()).getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(payButton()).toBeEnabled());
  });

  describe('BD-Q4: el motivo junto a «Pagar» lleva a «Tu dirección»', () => {
    let scrolled: { el: Element; opts: unknown }[];
    beforeEach(() => {
      scrolled = [];
      Element.prototype.scrollIntoView = function (this: Element, opts?: boolean | ScrollIntoViewOptions) {
        scrolled.push({ el: this, opts });
      };
    });
    afterEach(() => {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    });
    const heading = () => within(section()).getByRole('heading', { name: 'Tu dirección' });

    it('sin dirección, con ratón: desplaza al bloque y le pone el foco, sin robarlo al cargar', async () => {
      const user = userEvent.setup();
      await renderCheckout();
      await within(section()).findByLabelText('Calle y número');
      expect(document.body).toHaveFocus();
      expect(scrolled).toHaveLength(0);
      await user.click(within(aside()).getByRole('button', { name: 'Agrega tu dirección para pagar.' }));
      expect(heading()).toHaveFocus();
      expect(scrolled).toEqual([{ el: heading(), opts: { block: 'start', behavior: 'smooth' } }]);
    });

    it('incompleta, con teclado y movimiento reducido: mismo destino, sin animación', async () => {
      const user = userEvent.setup();
      const real = window.matchMedia;
      vi.spyOn(window, 'matchMedia').mockImplementation((q) =>
        q === '(prefers-reduced-motion: reduce)' ? ({ ...real(q), matches: true } as MediaQueryList) : real(q),
      );
      book({ ...ROW, neighborhood: null, complete: false });
      await renderCheckout();
      const reason = await within(aside()).findByRole('button', { name: 'Completa tu dirección para pagar.' });
      reason.focus();
      await user.keyboard('{Enter}');
      expect(heading()).toHaveFocus();
      expect(scrolled).toEqual([{ el: heading(), opts: { block: 'start', behavior: 'auto' } }]);
    });

    it('BD-Q3: tras un `422` el aviso se trae a la vista y recibe el foco', async () => {
      book(ROW);
      vi.spyOn(api, 'createCheckoutSession').mockRejectedValueOnce(rejection('ADDRESS_INCOMPLETE', { addressId: 'bd-1', missing: ['phone'] }));
      await renderCheckout();
      await waitFor(() => expect(payButton()).toBeEnabled());
      expect(scrolled).toHaveLength(0);
      fireEvent.click(payButton());
      const alert = await within(section()).findByRole('alert');
      await waitFor(() => expect(alert).toHaveFocus());
      expect(scrolled).toEqual([{ el: alert, opts: { block: 'center', behavior: 'smooth' } }]);
    });
  });

  /** Los tres `422` del §2: la libreta local decía «utilizable», el servidor dice que no. */
  const CASES = [
    {
      code: 'ADDRESS_REQUIRED',
      details: { field: 'address' },
      server: () => book(),
      es: 'Agrega tu dirección para continuar; no se cobró nada.',
      en: 'Add your address to continue; nothing was charged.',
      then: () => expect(section().querySelector('form')).not.toBeNull(),
    },
    {
      code: 'RECIPIENT_NAME_REQUIRED',
      details: { field: 'recipientName', addressId: 'bd-1' },
      server: () => book({ ...ROW, recipientName: null }),
      es: 'Esta dirección no tiene el nombre de quien recibe. Complétalo para continuar.',
      en: 'This address has no recipient name. Add it to continue.',
      then: () => expect(within(section()).getByRole('button', { name: /Completar dirección|Complete address/ })).toBeInTheDocument(),
    },
    {
      // La relectura sigue trayendo `complete: true`: manda el servidor.
      code: 'ADDRESS_INCOMPLETE',
      details: { addressId: 'bd-1', missing: ['phone'] },
      server: () => {},
      es: 'A tu dirección le faltan datos para la guía (colonia, CP o teléfono). Complétala para continuar; no se cobró nada.',
      en: 'Your address is missing data for the label (neighborhood, postal code or phone). Complete it to continue; nothing was charged.',
      then: () => {
        expect(within(section()).getByRole('button', { name: /Completar dirección|Complete address/ })).toBeInTheDocument();
        expect(section()).toHaveTextContent(/falta un teléfono de 10 dígitos|missing a 10-digit phone/);
      },
    },
  ];

  for (const c of CASES) {
    for (const locale of ['es', 'en'] as const) {
      it(`422 ${c.code} (${locale}): se pinta en «Tu dirección», relee la libreta y no abre el cobro`, async () => {
        book(ROW);
        const list = vi.spyOn(api, 'listAddresses');
        const session = vi.spyOn(api, 'createCheckoutSession').mockImplementationOnce(async () => {
          c.server();
          throw rejection(c.code, c.details);
        });
        await renderCheckout(locale);
        await waitFor(() => expect(payButton()).toBeEnabled());
        const reads = list.mock.calls.length;
        fireEvent.click(payButton());
        expect(await within(section()).findByRole('alert')).toHaveTextContent(c[locale]);
        await waitFor(() => expect(payButton()).toBeDisabled());
        expect(session).toHaveBeenCalledTimes(1);
        expect(list.mock.calls.length).toBeGreaterThan(reads);
        expect(screen.getAllByRole('alert')).toHaveLength(1);
        expect(screen.queryByRole('dialog')).toBeNull();
        c.then();
      });
    }
  }

  it('422 ADDRESS_INCOMPLETE: completar esa fila vuelve a encender «Pagar» y retira el aviso', async () => {
    book(ROW);
    vi.spyOn(api, 'createCheckoutSession').mockRejectedValueOnce(rejection('ADDRESS_INCOMPLETE', { addressId: 'bd-1', missing: ['phone'] }));
    await renderCheckout();
    await waitFor(() => expect(payButton()).toBeEnabled());
    fireEvent.click(payButton());
    fireEvent.click(await within(section()).findByRole('button', { name: 'Completar dirección' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('option', { name: 'Juárez' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(payButton()).toBeEnabled());
    expect(within(section()).queryByRole('alert')).toBeNull();
  });
});

describe('checkout con cuenta · dirección para la bóveda (móvil, barra fija)', () => {
  setCheckoutViewport('mobile');

  it('sin dirección: la barra dice el motivo, «Pagar» lo anuncia y la salida lleva a «Tu dirección»; al guardar se enciende', async () => {
    await renderCheckout();
    await within(section()).findByLabelText('Calle y número');
    const bar = () => screen.getByTestId('checkout-pay-bar');
    const pay = () => within(bar()).getByRole('button', { name: /^Pagar/ });
    expect(pay()).toBeDisabled();
    expect(reasonOf(pay())).toBe('Agrega tu dirección para pagar.');
    fireEvent.click(within(bar()).getByRole('button', { name: 'Agregar dirección' }));
    expect(within(section()).getByRole('heading', { name: 'Tu dirección' })).toHaveFocus();
    await fillForm();
    fireEvent.click(within(section()).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(pay()).toBeEnabled());
    expect(pay()).not.toHaveAttribute('aria-describedby');
  });

  it('BD-Q3: tras un `422` desde la barra, el foco queda en el aviso y no en `body`', async () => {
    book(ROW);
    vi.spyOn(api, 'createCheckoutSession').mockRejectedValueOnce(rejection('ADDRESS_INCOMPLETE', { addressId: 'bd-1', missing: ['phone'] }));
    await renderCheckout();
    const pay = () => within(screen.getByTestId('checkout-pay-bar')).getByRole('button', { name: /^Pagar/ });
    await waitFor(() => expect(pay()).toBeEnabled());
    fireEvent.click(pay());
    const alert = await within(section()).findByRole('alert');
    await waitFor(() => expect(alert).toHaveFocus());
  });
});
