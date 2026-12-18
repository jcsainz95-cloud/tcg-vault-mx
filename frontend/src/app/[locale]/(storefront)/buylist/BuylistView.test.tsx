import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { minWidthQuery } from '@/lib/breakpoints';
import { BuylistView } from './BuylistView';
import { SellRequestStepView } from './solicitud/SellRequestStepView';
import * as api from '@/lib/api';
import { setStoredUser } from '@/lib/session';
import type { KycInfoDTO, UserDTO, CardDTO, BuylistQuoteItemDTO } from '@/types/contract';
// ⚠️ El spy HACE DE SERVIDOR: `isTerminal` es **server-derived** (contrato §6 · v1.51). Se
// proyecta con la MISMA función que el mock en vez de escribir el booleano a mano, para no
// reintroducir en las pruebas la copia local del set terminal.
import { mockSellRequestDTO as srv } from '@/lib/mock/fixtures';

// El gating de venta usa Link de next-intl (login/registro); se mockea el router
// de Next para aislar la vista (mismo patrón que StorefrontHeader.test).
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

/**
 * v1.109 (ARCHITECTURE §14.4, D-MKT2-8): «Enviar solicitud» ya no abre un modal: hace NAVEGACIÓN DURA a
 * `/buylist/solicitud` (`request-step.ts`). jsdom no navega, así que la prueba sustituye la navegación por el
 * cambio de documento que el navegador haría: desmonta `BuylistView` y monta `SellRequestStepView`, que
 * rehidrata el carrito desde `localStorage` (lo único que cruza documentos) y lo recotiza. Así los casos de
 * punta a punta (cotizar → enviar → CLABE/INE → `POST /buylist/requests`) siguen midiendo lo mismo.
 */
const nav = vi.hoisted(() => ({ go: null as null | ((locale: string) => void), calls: [] as string[] }));
vi.mock('./request-step', async (importOriginal) => {
  const real = await importOriginal<typeof import('./request-step')>();
  return {
    ...real,
    goToSellRequestStep: (locale: string) => {
      nav.calls.push(real.sellRequestStepHref(locale));
      nav.go?.(locale);
    },
  };
});

/** El «navegador» de la prueba: un documento a la vez, el cotizador o el paso de crear. */
function SellFlow() {
  const [step, setStep] = useState(false);
  nav.go = () => setStep(true);
  return step ? <SellRequestStepView /> : <BuylistView />;
}

/** El paso de crear (antes `role="dialog"`), ahora una sección con nombre. */
async function findRequestStep(name = 'Crear solicitud de venta') {
  return screen.findByRole('region', { name });
}

const BASE_KYC: KycInfoDTO = {
  kycStatus: 'none',
  clabeMasked: undefined,
  clabeOnFile: false,
  ineOnFile: false,
  clabeUpdatedAt: null,
};

/** Sesión de cliente verificada (requisito para VENDER; el cotizador es público). */
function asVerifiedCustomer(overrides: Partial<UserDTO> = {}, kyc: Partial<KycInfoDTO> = {}) {
  setStoredUser({
    id: 'u-777',
    email: 'ash@example.com',
    name: 'Ash Ketchum',
    role: 'customer',
    locale: 'es',
    emailVerified: true,
    ...overrides,
  });
  // KYC determinista (GET /users/me/kyc) para el checklist de requisitos.
  vi.spyOn(api, 'getKyc').mockResolvedValue({ ...BASE_KYC, ...kyc });
}

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  nav.calls.length = 0;
});

/**
 * v1.21-cotizador-master-set: en `raw` (default de BuylistView) el grid YA NO es un buscador
 * plano — es el binder COMPARTIDO de Master Set (mode="quoter", §4.20f): primero se elige un
 * set ("Buscar set", MasterSetIndex) y luego se ve su binder con una CASILLA de imagen por
 * acabado real de la carta (nunca un chip de texto). `openBaseSet` navega hasta "Base Set"
 * (donde viven los fixtures Charizard/Pikachu/Zapdos/Eevee); es un no-op si el binder ya
 * está abierto (permite encadenar `addCard` sin re-navegar).
 */
async function openBaseSet() {
  const searchSet = screen.queryByLabelText('Buscar set o carta');
  if (!searchSet) return; // el binder ya está abierto (índice ya no está en pantalla).
  fireEvent.change(searchSet, { target: { value: 'Base' } });
  fireEvent.click(await screen.findByRole('button', { name: /Base Set/ }));
}

/**
 * Agrega una carta al carrito clicando su CASILLA de acabado en el binder Master Set
 * (rediseño v1.21: el clic en la casilla agrega DIRECTO al carrito, mismo espíritu que el
 * grid anterior — sin panel intermedio). La casilla queda habilitada cuando su cotización
 * (batch client-side de MasterSetBinder) resuelve.
 */
/**
 * v1.51.3 (D36/D37): crear la solicitud exige `addressId`. La libreta mock trae una dirección
 * predeterminada, así que el modal la PRESELECCIONA — pero llega por red: los tests esperan al
 * `Select` antes de confirmar. (Que el id viaje explícito lo verifica BuylistKycForm.test.)
 */
async function pickAddress() {
  const select = (await screen.findByLabelText('Dirección de origen')) as HTMLSelectElement;
  await waitFor(() => expect(select.value).toBe('addr-1'));
}

async function addCard(name: string, finish = 'Normal') {
  await openBaseSet();
  const btn = await screen.findByRole('button', {
    name: new RegExp(`^Agregar ${name} \\(${finish}\\) a la venta`),
  });
  await waitFor(() => expect(btn).toBeEnabled());
  fireEvent.click(btn);
}

/**
 * v1.29 Stream C (P-16, §18.4): el carrito YA NO es columna lateral siempre visible — vive
 * en un DRAWER flotante disparado por el FAB. Agregar desde la grilla NO lo abre (no
 * interrumpe el flujo de seguir cotizando); los asserts sobre el contenido del carrito
 * (líneas, total, CTA de enviar, requisitos de venta) deben abrirlo primero.
 */
function openCart() {
  fireEvent.click(screen.getByTestId('sell-cart-fab'));
}

describe('BuylistView · raw = binder Master Set (mode="quoter", v1.21)', () => {
  it('sin elegir set, el binder invita a buscar uno (grid vacío honesto)', () => {
    renderWithProviders(<SellFlow />, 'es');
    expect(screen.getByLabelText('Buscar set o carta')).toBeInTheDocument();
  });

  it('cada carta lista SUS casillas de acabado (una por finish real), cada una con su estimado', async () => {
    renderWithProviders(<SellFlow />, 'es');
    await openBaseSet();

    // Charizard existe en normal / reverse holo / holofoil: una casilla agregable por acabado.
    const normal = await screen.findByRole('button', { name: /^Agregar Charizard \(Normal\) a la venta/ });
    expect(
      screen.getByRole('button', { name: /^Agregar Charizard \(Reverse Holo\) a la venta/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Agregar Charizard \(Holofoil\) a la venta/ }),
    ).toBeInTheDocument();
    // Estimado del acabado normal: la CURVA de compra sobre el mercado del acabado. El mercado
    // (MX$48,500) queda por encima del último punto ⇒ tramo plano final 50% ⇒ MX$24,250.00.
    // La rareza NO interviene en el monto (criterio 84).
    // N-16 rejilla plana: el botón "Agregar" es su propia acción; el precio va en su etiqueta
    // accesible (aria-label) y en el renglón mono de la tarjeta, no dentro del texto del botón.
    await waitFor(() => expect(normal).toBeEnabled());
    expect(normal.getAttribute('aria-label')).toContain('MX$24,250.00');
  });

  it('clic en una casilla agrega la carta DIRECTO al carrito con su estimado', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');

    // §18.4a: agregar desde la grilla NO abre el drawer; anuncia por role="status" y
    // el contador del FAB cambia.
    expect(screen.getByText('Charizard (Normal) agregada al carrito.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('sell-cart-fab')).toHaveAttribute(
      'aria-label',
      'Carrito de venta, 1 carta(s)',
    );

    openCart();
    // §37.1b: la barra de escritorio también rotula «Valor de tus cartas» (oculta por CSS en
    // `< lg`, presente en jsdom) — el bloque de dinero se busca DENTRO del cajón.
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText('Valor de tus cartas')).toBeInTheDocument();
    // §BMK.5: «Estimado c/u» se retiró; la línea pinta «Valor de mercado c/u» y «Te pagamos c/u».
    expect(within(drawer).getByText('Te pagamos c/u')).toBeInTheDocument();
    expect(within(drawer).getByText('Valor de mercado c/u')).toBeInTheDocument();
    expect(within(drawer).queryByText(/Estimado c\/u/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Enviar solicitud (1)' })).toBeEnabled();
  });

  it('P-14 (§18.5): la línea del carrito y el resumen del modal pintan el FinishMark (banda + etiqueta)', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard', 'Reverse Holo');
    openCart();

    const drawer = screen.getByRole('dialog', { name: 'Carrito de venta (1)' });
    // Banda decorativa + etiqueta mono del componente COMPARTIDO (§16.6), no texto plano.
    expect(within(drawer).getByTestId('finish-band')).toHaveAttribute('data-finish', 'reverse_holo');
    expect(within(drawer).getByText('Reverse')).toHaveAttribute('aria-label', 'Reverse Holo');

    // Mismo lenguaje en el resumen del paso de crear (v1.109: otra ruta, `/buylist/solicitud`).
    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (1)' }));
    const modal = await findRequestStep();
    await within(modal).findByText('Resumen de tu venta');
    expect(within(modal).getByTestId('finish-band')).toHaveAttribute('data-finish', 'reverse_holo');
    expect(within(modal).getByText('Reverse')).toBeInTheDocument();
  });

  it('una carta sin referencia (Zapdos) muestra "Precio pendiente" en su casilla y sigue siendo agregable', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Zapdos', 'Holofoil');
    openCart();

    // §23.3h (v2.3.8): en el COTIZADOR la línea sin precio se rotula con la versalita
    // `SIN PRECIO` —no con el rótulo largo— y el total lo explica UNA vez, con el conteo.
    expect(screen.getAllByTestId('buylist-pending-label').length).toBeGreaterThan(0);
    expect(screen.getByTestId('buylist-pending-note')).toHaveTextContent(
      '1 carta todavía no tiene precio, así que no suma al total',
    );
    expect(screen.queryByText('MX$0.00')).not.toBeInTheDocument();
  });

  it('una carta con un solo acabado muestra SOLO esa casilla (sin hueco vacío para los que no tiene)', async () => {
    renderWithProviders(<SellFlow />, 'es');
    // Pikachu ex (sv08, fixtures) tiene un único acabado disponible (holofoil).
    fireEvent.change(screen.getByLabelText('Buscar set o carta'), { target: { value: 'Surging Sparks' } });
    fireEvent.click(await screen.findByRole('button', { name: /Surging Sparks/ }));

    // v1.28 (P-22): "Pikachu ex" también aparece en la vitrina Top Bounties de arriba, así que
    // se espera directo a la CASILLA agregable del binder (no al primer texto que coincida).
    await screen.findByRole('button', { name: /^Agregar Pikachu ex \(Holofoil\)/ });
    const shownFinishes = ['Normal', 'Reverse Holo', 'Holofoil'].filter((f) =>
      screen.queryByRole('button', { name: new RegExp(`^Agregar Pikachu ex \\(${f}\\)`) }),
    );
    expect(shownFinishes).toEqual(['Holofoil']);
  });

  it('P-16 (§18.4): el carrito vive en un DRAWER flotante tras el FAB (no columna lateral)', () => {
    renderWithProviders(<SellFlow />, 'es');

    // Cerrado por defecto; ya no existe el toggle textual «Ocultar/Mostrar carrito».
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ocultar carrito|Mostrar carrito/ })).not.toBeInTheDocument();

    // FAB vacío: sin badge, con aria-label «…, vacío» (acceso al panel de requisitos).
    const fab = screen.getByTestId('sell-cart-fab');
    expect(fab).toHaveAttribute('aria-label', 'Carrito de venta, vacío');
    expect(screen.queryByTestId('sell-cart-fab-badge')).not.toBeInTheDocument();

    // Abrir: drawer vacío ÚTIL (§18.6) — copy de carrito vacío dentro del diálogo.
    fireEvent.click(fab);
    const drawer = screen.getByRole('dialog', { name: 'Carrito de venta (0)' });
    expect(
      within(drawer).getByText('Tu carrito está vacío. Elige una carta del catálogo para agregarla.'),
    ).toBeInTheDocument();

    // Cerrar con el botón: el diálogo desaparece y el foco regresa al FAB.
    fireEvent.click(within(drawer).getByRole('button', { name: 'Cerrar carrito' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fab).toHaveFocus();
  });
});

/**
 * Transparencia por línea: el detalle expandible del carrito muestra rareza / acabado / nota de
 * pendiente. §BMK.4–§BMK.5: el mercado salió de «Detalle» y va A LA VISTA en el renglón
 * («Valor de mercado c/u»); la fila «Valor de referencia» se retiró (un dato, un nombre, un sitio).
 */
describe('BuylistView · detalle expandible por línea', () => {
  it('§BMK: el mercado está a la vista sin expandir; al expandir hay rareza + acabado y NINGÚN «Valor de referencia»', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    // P-44: la rareza ahora también se pinta en las tejas del binder → se acota el assert de
    // «Rare Holo» al diálogo del carrito (el detalle de la línea) para no chocar con las tejas.
    const cartDialog = screen.getByRole('dialog', { name: 'Carrito de venta (1)' });
    // §BMK.5: el mercado de la cotización (MX$48,500.00) a la vista, ANTES de abrir «Detalle».
    expect(within(cartDialog).getByText('Valor de mercado c/u')).toBeInTheDocument();
    expect(within(cartDialog).getByText('MX$48,500.00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Detalle del estimado' }));
    expect(within(cartDialog).queryByText('Valor de referencia')).toBeNull();
    // Una sola aparición del mercado: no se repite dentro de «Detalle».
    expect(within(cartDialog).getAllByText('MX$48,500.00')).toHaveLength(1);
    // v2.0 (P-48): la fila «Regla aplicada» SE RETIRÓ — no hay reglas por rareza/acabado que
    // rotular, y dejarla habría sido texto falso (la clase de bug que P-48 existe para cerrar).
    expect(within(cartDialog).queryByText('Regla aplicada')).toBeNull();
    expect(within(cartDialog).queryByText('40% de referencia')).toBeNull();
    // La rareza SÍ sigue: es dato informativo del catálogo (ya no decide el monto).
    expect(within(cartDialog).getByText('Rare Holo')).toBeInTheDocument();

    // El toggle colapsa de vuelta; el mercado sigue a la vista.
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar detalle' }));
    expect(within(cartDialog).queryByText('Rare Holo')).toBeNull();
    expect(within(cartDialog).getByText('MX$48,500.00')).toBeInTheDocument();
  });

  it('una línea pendiente explica el "precio pendiente" en su detalle', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Zapdos', 'Holofoil');
    openCart();

    fireEvent.click(screen.getByRole('button', { name: 'Detalle del estimado' }));
    expect(
      screen.getByText(
        'Esta carta no tiene precio de referencia; entrará a la cola de precio pendiente y la cotizaremos a mano.',
      ),
    ).toBeInTheDocument();
  });
});

/**
 * Carrito de venta: varias cartas en UNA sola solicitud. La cantidad por línea
 * se expande a N entradas de `items` al enviar (1 item por carta física).
 * Enviar requiere sesión con correo verificado (gating, contrato §6).
 */
describe('BuylistView · carrito de venta', () => {
  it('parte con el carrito vacío y sin poder enviar', () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    openCart();
    expect(
      screen.getByText('Tu carrito está vacío. Elige una carta del catálogo para agregarla.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enviar solicitud/ })).not.toBeInTheDocument();
  });

  it('la cantidad por línea suma al total y expande los items al enviar', async () => {
    asVerifiedCustomer();
    const spy = vi.spyOn(api, 'createSellRequest');
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    // Sube la cantidad de la línea a 3 (alguien vende 3 iguales).
    const inc = screen.getByRole('button', { name: 'Aumentar cantidad' });
    fireEvent.click(inc);
    fireEvent.click(inc);
    expect(screen.getByRole('button', { name: 'Enviar solicitud (3)' })).toBeInTheDocument();

    // Enviar → abre el KYC/CLABE; se completa y se crea con 3 items expandidos.
    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (3)' }));
    fireEvent.change(await screen.findByLabelText(/CLABE/), {
      target: { value: '002010077777777771' },
    });
    // a11y (hallazgo QA): el submit del modal KYC tiene una etiqueta DISTINTA del CTA del carrito.
    await pickAddress();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y enviar' }));

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const payload = spy.mock.calls[0][0];
    expect(payload.items).toHaveLength(3);
    expect(payload.items.every((i) => i.cardId === 'c-charizard' && i.rawCondition === 'NM')).toBe(
      true,
    );
  });

  it('la cantidad también se captura con input NUMÉRICO (no solo −/+ de 1 en 1)', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    fireEvent.change(screen.getByLabelText('Cantidad de Charizard'), { target: { value: '12' } });
    expect(screen.getByRole('button', { name: 'Enviar solicitud (12)' })).toBeInTheDocument();

    // Un valor inválido (< 1) se normaliza a 1.
    fireEvent.change(screen.getByLabelText('Cantidad de Charizard'), { target: { value: '0' } });
    expect(screen.getByRole('button', { name: 'Enviar solicitud (1)' })).toBeInTheDocument();
  });

  // IMP-A (regresión): un número absurdo en el stepper reventaba TODA la página con
  // `RangeError: Invalid array length` (Array.from({ length }) en requestItems). Ahora la
  // cantidad se clampa a MAX_LINE_QUANTITY (999) y la vista sigue viva.
  it('una cantidad gigante en el stepper NO crashea: se clampa al tope (999)', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    expect(() =>
      fireEvent.change(screen.getByLabelText('Cantidad de Charizard'), {
        target: { value: '646180157000000004' },
      }),
    ).not.toThrow();

    // La página sigue montada (no «Application error») y la cantidad quedó topada en 999.
    expect(screen.getByRole('button', { name: 'Enviar solicitud (999)' })).toBeInTheDocument();
    expect(screen.getByLabelText('Cantidad de Charizard')).toHaveValue(999);
  });

  it('agrega varias cartas distintas y las envía en una sola solicitud', async () => {
    asVerifiedCustomer();
    const spy = vi.spyOn(api, 'createSellRequest');
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    await addCard('Pikachu');
    openCart();

    expect(screen.getByRole('button', { name: 'Enviar solicitud (2)' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (2)' }));
    fireEvent.change(await screen.findByLabelText(/CLABE/), {
      target: { value: '002010077777777771' },
    });
    await pickAddress();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y enviar' }));

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const ids = spy.mock.calls[0][0].items.map((i) => i.cardId);
    expect(ids).toContain('c-charizard');
    expect(ids).toContain('c-pikachu');
  });

  it('quitar una línea la elimina del carrito', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();
    expect(screen.getByRole('button', { name: 'Enviar solicitud (1)' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }));
    expect(
      screen.getByText('Tu carrito está vacío. Elige una carta del catálogo para agregarla.'),
    ).toBeInTheDocument();
  });

  it('TL-C2: quitar la ÚNICA línea con el foco en «Quitar» deja el foco DENTRO del diálogo (el trap no se desengancha)', async () => {
    // Regresión del hallazgo: al desmontarse el botón enfocado, el foco caía a <body> y Tab
    // se escapaba detrás del scrim con el drawer abierto (el trap vivía solo en onKeyDown).
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    const remove = screen.getByRole('button', { name: 'Quitar' });
    remove.focus();
    fireEvent.click(remove);

    const dialog = screen.getByRole('dialog', { name: 'Carrito de venta (0)' });
    expect(
      screen.getByText('Tu carrito está vacío. Elige una carta del catálogo para agregarla.'),
    ).toBeInTheDocument();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('TL-C2: «Vaciar la lista» con el foco en el botón también deja el foco DENTRO del diálogo', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    const clear = screen.getByRole('button', { name: /Vaciar la lista/ });
    clear.focus();
    fireEvent.click(clear);

    const dialog = screen.getByRole('dialog', { name: 'Carrito de venta (0)' });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('vaciar el carrito lo deja vacío', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();
    fireEvent.click(screen.getByRole('button', { name: /Vaciar la lista/ }));
    expect(
      screen.getByText('Tu carrito está vacío. Elige una carta del catálogo para agregarla.'),
    ).toBeInTheDocument();
  });

  it('el modal final muestra el RESUMEN de la venta (cartas + total + vigencia) antes de confirmar', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    // §18.4b: abrir el modal de solicitud CIERRA el drawer (un solo focus trap activo).
    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (1)' }));
    expect(await screen.findByText('Resumen de tu venta')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Carrito de venta (1)' })).not.toBeInTheDocument();
    // El total estimado aparece en el modal: línea (unitario × cantidad) + total.
    expect(screen.getAllByText('MX$24,250.00').length).toBeGreaterThan(1);
    // Aviso de vigencia del estimado, en el resumen del paso de crear.
    expect(screen.getAllByText(/estimado con los precios de hoy/).length).toBeGreaterThanOrEqual(1);
  });
});

/**
 * ⚠️ v1.53 (MONEY — contrato §6, ARCHITECTURE §4.40): EL COTIZADOR ES RAW-ONLY.
 *
 * Lo que se retiró (y por qué estos tests lo AFIRMAN en negativo): el selector «Tipo de producto»
 * ofrecía `raw | graded | sealed`, pero ningún DTO de buylist tuvo nunca dónde capturar QUÉ grado
 * es un slab — el backend caía a `graded:PSA:10`, el grado más caro, y cotizaba cualquier graduada
 * a ese precio. `PROJECT.md` §E, §K LOCKED y el criterio 61 nunca autorizaron esa compra. Con el
 * selector se fueron el grid plano de graded/sealed, su barra de filtros (set + texto) y el bulk.
 *
 * Estos casos son el CANDADO: si alguien vuelve a montar el selector (o el grid plano), se ponen
 * rojos. La guarda que manda sigue siendo server-side (`422 BUYLIST_RAW_ONLY`); esto es la UI.
 */
describe('BuylistView · v1.53 el cotizador compra RAW y solo raw (§4.40)', () => {
  it('NO existe selector de tipo de producto (con una sola opción, el control sobra)', async () => {
    renderWithProviders(<SellFlow />, 'es');
    await screen.findByLabelText('Buscar set o carta');
    expect(screen.queryByLabelText('Tipo de producto')).not.toBeInTheDocument();
    // Y ninguna de sus opciones queda suelta en la página (ni la de sueltas).
    expect(screen.queryByRole('option', { name: 'Gradeada' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Sellado' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Suelta (raw)' })).not.toBeInTheDocument();
  });

  it('NO existe la barra de filtros del grid plano: la búsqueda es la del binder', async () => {
    renderWithProviders(<SellFlow />, 'es');
    // La que SÍ existe: «Buscar set» del índice de Master Set (mode="quoter").
    expect(await screen.findByLabelText('Buscar set o carta')).toBeInTheDocument();
    // Las que se fueron con el grid plano de graded/sealed.
    expect(screen.queryByLabelText('Filtrar por set')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Buscar carta')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buscar' })).not.toBeInTheDocument();
  });

  it('todo item de la solicitud creada viaja con productType "raw" (nunca graded/sealed)', async () => {
    asVerifiedCustomer();
    const spy = vi.spyOn(api, 'createSellRequest');
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    await addCard('Pikachu');
    openCart();

    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (2)' }));
    fireEvent.change(await screen.findByLabelText(/CLABE/), {
      target: { value: '002010077777777771' },
    });
    // v1.51.3 (D36/D37): crear exige `addressId` — se espera a que la libreta preseleccione.
    await pickAddress();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y enviar' }));

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const items = spy.mock.calls[0][0].items;
    expect(items).toHaveLength(2);
    expect(items.every((i) => i.productType === 'raw')).toBe(true);
  });

  it('BUYLIST_RAW_ONLY es error POR ÍTEM: una línea caída no tumba las cotizaciones vivas', async () => {
    asVerifiedCustomer();
    // El backend degrada por-ítem (HTTP 200): la línea de Charizard sale ok:false con el código
    // nuevo y TODAS las demás cotizan. Si el front lo tratara como fallo global, el binder se
    // quedaría sin una sola teja agregable — que es justo la razón por la que el contrato lo puso
    // por-ítem (§4.40.3.3: un lote de 50 con una mala debe dar 49 cotizaciones vivas).
    vi.spyOn(api, 'batchQuote').mockImplementation(async (items: BuylistQuoteItemDTO[]) => ({
      results: items.map((it, index) =>
        it.cardId === 'c-charizard'
          ? {
              index,
              cardId: it.cardId,
              ok: false as const,
              error: {
                code: 'BUYLIST_RAW_ONLY' as const,
                message: 'The buylist only accepts raw cards',
              },
            }
          : {
              index,
              cardId: it.cardId,
              ok: true as const,
              rarity: 'Rare Holo',
              finish: it.finish ?? ('normal' as const),
              priceBasis: 'market' as const,
              quote: { status: 'cotizada' as const, quotedPriceCents: 1940000, currency: 'MXN' as const },
              referencePrice: { status: 'priced' as const, priceMxnCents: 4850000 },
              paymentNotice: 'PAY_AFTER_RECEIPT' as const,
            },
      ),
    }));
    renderWithProviders(<SellFlow />, 'es');
    await openBaseSet();

    // La teja viva se cotiza y se puede agregar…
    const pikachu = await screen.findByRole('button', {
      name: /^Agregar Pikachu \(Normal\) a la venta/,
    });
    await waitFor(() => expect(pikachu).toBeEnabled());
    fireEvent.click(pikachu);
    openCart();
    expect(screen.getByRole('button', { name: 'Enviar solicitud (1)' })).toBeInTheDocument();

    // …y la caída se marca SOLO a sí misma: su teja queda inhábil, sin precio inventado.
    expect(
      screen.getByRole('button', { name: /^Agregar Charizard \(Normal\) a la venta/ }),
    ).toBeDisabled();
    expect(screen.getAllByText('No disponible').length).toBeGreaterThan(0);
  });
});

/**
 * v1.6-finish: acabados por carta (una casilla agregable por acabado, binder Master Set) y
 * dedup del carrito por (cardId + finish).
 */
describe('BuylistView · acabado (finish, raw)', () => {
  it('dedup: agregar la MISMA (carta, tipo, acabado) incrementa la cantidad, no duplica la línea', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard'); // finish normal
    // Segundo clic en la misma casilla de acabado: suma cantidad.
    fireEvent.click(screen.getByRole('button', { name: /^Agregar Charizard \(Normal\) a la venta/ }));

    // El contador del FAB suma PIEZAS (2), aunque sea una sola línea.
    expect(screen.getByTestId('sell-cart-fab')).toHaveAttribute(
      'aria-label',
      'Carrito de venta, 2 carta(s)',
    );
    openCart();
    expect(screen.getByRole('button', { name: 'Enviar solicitud (2)' })).toBeInTheDocument();
    // Una sola línea en el carrito (un único botón "Quitar").
    expect(screen.getAllByRole('button', { name: 'Quitar' })).toHaveLength(1);
  });

  it('dedup: la MISMA carta en DISTINTO acabado es una línea separada', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard'); // normal
    // El acabado Reverse Holo es otra casilla de LA MISMA carta → línea distinta del carrito.
    fireEvent.click(screen.getByRole('button', { name: /^Agregar Charizard \(Reverse Holo\) a la venta/ }));
    openCart();

    expect(screen.getByRole('button', { name: 'Enviar solicitud (2)' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Quitar' })).toHaveLength(2);
  });

  it('el finish elegido viaja en los items de la solicitud creada', async () => {
    asVerifiedCustomer();
    const spy = vi.spyOn(api, 'createSellRequest');
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard', 'Holofoil');
    openCart();

    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (1)' }));
    fireEvent.change(await screen.findByLabelText(/CLABE/), {
      target: { value: '002010077777777771' },
    });
    await pickAddress();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y enviar' }));

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0][0].items.every((i) => i.finish === 'holofoil')).toBe(true);
  });
});

/**
 * §33.3 (Stream A): «Mis solicitudes» se MUDÓ a la pestaña Ventas de «Compras y ventas». En
 * /buylist queda UNA línea con sesión y, sin sesión, la invitación neutra de siempre — que
 * NUNCA consulta el endpoint ni muestra error. El enlace de entrar lleva `?next=/buylist`
 * (§33.11): el carrito de venta persiste y el usuario vuelve al cotizador.
 */
describe('BuylistView · Mis solicitudes (enlace a Ventas)', () => {
  it('sin sesión: invita a iniciar sesión con next=/buylist, NO consulta el endpoint y NO muestra error', async () => {
    const spy = vi.spyOn(api, 'getSellRequests').mockRejectedValue(new Error('401'));
    renderWithProviders(<SellFlow />, 'es');

    expect(
      await screen.findByText('Inicia sesión para ver el estado de tus solicitudes de venta.'),
    ).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // El primer «Iniciar sesión» es el de la invitación (el del carrito vive en el drawer).
    const invite = screen
      .getAllByRole('link', { name: 'Iniciar sesión' })
      .find((a) => a.getAttribute('href') === '/login?next=/buylist');
    expect(invite).toBeDefined();
  });

  it('con sesión: NO lista solicitudes aquí; enlaza «Ver el estado de mis solicitudes» → /orders?tab=ventas', async () => {
    asVerifiedCustomer();
    const spy = vi.spyOn(api, 'getSellRequests').mockResolvedValue([]);
    renderWithProviders(<SellFlow />, 'es');

    const link = await screen.findByRole('link', { name: /Ver el estado de mis solicitudes/ });
    expect(link).toHaveAttribute('href', '/orders?tab=ventas');
    expect(screen.queryByRole('heading', { name: 'Mis solicitudes' })).not.toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });
});

/**
 * §33.11 / ARCHITECTURE §4.47.6 (P-55): el carrito de venta sobrevive al login y, al restaurarlo,
 * SUS PRECIOS SE VUELVEN A PEDIR. El precio persistido NO es autoridad («nunca inventes un
 * precio»): hasta que el batch vuelve, el total es «—» y el CTA está apagado con `aria-busy`.
 */
describe('BuylistView · carrito de venta restaurado (P-55)', () => {
  const storedLine = (cents: number) => ({
    id: 'line-1',
    card: { id: 'c-charizard', name: 'Charizard', number: '4' },
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'normal',
    quote: {
      rarity: 'Rare Holo',
      finish: 'normal',
      priceBasis: 'market',
      quote: { status: 'cotizada', quotedPriceCents: cents, currency: 'MXN' },
      referencePrice: { status: 'priced', priceMxnCents: cents * 2 },
      paymentNotice: 'PAY_AFTER_RECEIPT',
    },
    quantity: 1,
  });

  function batchWith(cents: number, gate?: Promise<void>) {
    return vi.spyOn(api, 'batchQuote').mockImplementation(async (items: BuylistQuoteItemDTO[]) => {
      if (gate) await gate;
      return {
        results: items.map((it, index) => ({
          index,
          cardId: it.cardId,
          ok: true as const,
          rarity: 'Rare Holo',
          finish: it.finish ?? ('normal' as const),
          priceBasis: 'market' as const,
          quote: { status: 'cotizada' as const, quotedPriceCents: cents, currency: 'MXN' as const },
          referencePrice: { status: 'priced' as const, priceMxnCents: cents * 2 },
          paymentNotice: 'PAY_AFTER_RECEIPT' as const,
        })),
      };
    });
  }

  it('mientras recotiza: «se conservó», total «—», CTA deshabilitado con aria-busy; luego el precio es el NUEVO', async () => {
    asVerifiedCustomer();
    window.localStorage.setItem(
      'tcg.sellCart',
      JSON.stringify({ lines: [storedLine(100000)], updatedAt: Date.now() - 1000 }),
    );
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const batch = batchWith(125000, gate);
    renderWithProviders(<SellFlow />, 'es');

    expect(await screen.findByText('Tu lista de venta se conservó: 1 carta(s).')).toBeInTheDocument();
    await waitFor(() => expect(batch).toHaveBeenCalled());
    openCart();
    // Lo desconocido no se afirma: «—», no la cifra vieja (MX$1,000.00 no aparece como total).
    expect(screen.getByTestId('sell-cart-total-requoting')).toHaveTextContent('—');
    // §33.11.2 (v4.1.2): tampoco POR LÍNEA — subtotal y «Te pagamos c/u» (§BMK.5) son «—», el <ul> está aria-busy,
    // y la cifra persistida no aparece en NINGÚN sitio del drawer. Un solo aria-label (en el total).
    const lines = screen.getByTestId('sell-cart-lines');
    expect(lines).toHaveAttribute('aria-busy', 'true');
    expect(within(lines).getByTestId('sell-cart-line-subtotal-dash')).toHaveTextContent('—');
    expect(within(lines).getByTestId('sell-cart-line-unit-dash')).toHaveTextContent('—');
    expect(lines).not.toHaveTextContent('MX$');
    // Un solo aria-label DENTRO del cajón (el total, no las líneas). La barra de escritorio pinta
    // su propio «—» con la misma función (§37.1b), fuera del diálogo.
    expect(within(screen.getByRole('dialog')).getAllByLabelText('Actualizando los precios de tu lista')).toHaveLength(1);
    const cta = screen.getByRole('button', { name: 'Enviar solicitud (1)' });
    expect(cta).toBeDisabled();
    expect(cta).toHaveAttribute('aria-busy', 'true');

    release();
    // Al volver el batch: el total es el precio de HOY (1,250.00), el CTA vive y se explica el cambio.
    await waitFor(() => expect(screen.queryByTestId('sell-cart-total-requoting')).not.toBeInTheDocument());
    const money = screen.getByTestId('sell-cart-money');
    expect(money).toHaveTextContent('MX$1,250.00');
    // Las líneas vuelven a pintar cifra (la de hoy) y el <ul> deja de estar ocupado.
    expect(lines).toHaveTextContent('MX$1,250.00');
    expect(lines).not.toHaveAttribute('aria-busy');
    expect(within(lines).queryByTestId('sell-cart-line-subtotal-dash')).not.toBeInTheDocument();
    expect(money).not.toHaveTextContent('MX$1,000.00');
    await waitFor(() => expect(cta).toBeEnabled());
    expect(cta).not.toHaveAttribute('aria-busy');
    expect(
      screen.getByText('Actualizamos tu lista con los precios de hoy: antes MX$1,000.00, ahora MX$1,250.00.'),
    ).toBeInTheDocument();
  });

  it('el batch se pide con las MISMAS (cardId, finish) guardadas y una línea caída se quita con aviso', async () => {
    asVerifiedCustomer();
    window.localStorage.setItem(
      'tcg.sellCart',
      JSON.stringify({
        lines: [storedLine(100000), { ...storedLine(3000), id: 'line-2', card: { id: 'c-gone', name: 'Missingno', number: '0' } }],
        updatedAt: Date.now() - 1000,
      }),
    );
    const batch = vi.spyOn(api, 'batchQuote').mockImplementation(async (items: BuylistQuoteItemDTO[]) => ({
      results: items.map((it, index) =>
        it.cardId === 'c-gone'
          ? { index, cardId: it.cardId, ok: false as const, error: { code: 'NOT_FOUND' as const, message: 'nope' } }
          : {
              index,
              cardId: it.cardId,
              ok: true as const,
              rarity: 'Rare Holo',
              finish: it.finish ?? ('normal' as const),
              priceBasis: 'market' as const,
              quote: { status: 'cotizada' as const, quotedPriceCents: 100000, currency: 'MXN' as const },
              referencePrice: { status: 'priced' as const, priceMxnCents: 200000 },
              paymentNotice: 'PAY_AFTER_RECEIPT' as const,
            },
      ),
    }));
    renderWithProviders(<SellFlow />, 'es');

    expect(await screen.findByText('Quitamos 1 carta(s) que ya no podemos cotizar.')).toBeInTheDocument();
    expect(batch).toHaveBeenCalledWith([
      { cardId: 'c-charizard', productType: 'raw', rawCondition: 'NM', finish: 'normal' },
      { cardId: 'c-gone', productType: 'raw', rawCondition: 'NM', finish: 'normal' },
    ]);
    openCart();
    expect(screen.getByRole('button', { name: 'Enviar solicitud (1)' })).toBeInTheDocument();
    expect(screen.queryByText('Missingno')).not.toBeInTheDocument();
  });

  it('si el batch falla: la lista se conserva, el CTA sigue apagado con motivo y «Reintentar» lo recupera', async () => {
    asVerifiedCustomer();
    window.localStorage.setItem(
      'tcg.sellCart',
      JSON.stringify({ lines: [storedLine(100000)], updatedAt: Date.now() - 1000 }),
    );
    const batch = vi.spyOn(api, 'batchQuote').mockRejectedValueOnce(new Error('network'));
    renderWithProviders(<SellFlow />, 'es');
    await screen.findByText('Tu lista de venta se conservó: 1 carta(s).');
    openCart();

    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos actualizar los precios. Reintenta.');
    const cta = screen.getByRole('button', { name: 'Enviar solicitud (1)' });
    expect(cta).toBeDisabled();
    expect(cta.getAttribute('aria-describedby')).toContain('sell-cart-requote-failed');
    expect(screen.getByText('Charizard')).toBeInTheDocument();
    // §33.11.2 caso 5: la lista se conserva en memoria, pero NO se pinta ninguna cifra (total ni líneas)
    // hasta que «Reintentar» traiga precios frescos. El <ul> no está aria-busy (nada en vuelo).
    expect(screen.getByTestId('sell-cart-total-requoting')).toHaveTextContent('—');
    const lines = screen.getByTestId('sell-cart-lines');
    expect(lines).not.toHaveAttribute('aria-busy');
    expect(within(lines).getByTestId('sell-cart-line-subtotal-dash')).toHaveTextContent('—');
    expect(within(lines).getByTestId('sell-cart-line-unit-dash')).toHaveTextContent('—');
    expect(lines).not.toHaveTextContent('MX$');

    batch.mockRestore();
    batchWith(100000);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(cta).toBeEnabled());
    expect(lines).toHaveTextContent('MX$1,000.00');
    expect(screen.queryByTestId('sell-cart-total-requoting')).not.toBeInTheDocument();
  });

  it('caducada (> 30 días): se vacía y lo dice; sin batch', async () => {
    asVerifiedCustomer();
    window.localStorage.setItem(
      'tcg.sellCart',
      JSON.stringify({ lines: [storedLine(100000)], updatedAt: Date.now() - 31 * 24 * 3600 * 1000 }),
    );
    const batch = vi.spyOn(api, 'batchQuote');
    renderWithProviders(<SellFlow />, 'es');
    expect(
      await screen.findByText('Tu lista de venta caducó y la vaciamos. Vuelve a cotizar tus cartas.'),
    ).toBeInTheDocument();
    expect(batch).not.toHaveBeenCalled();
    openCart();
    expect(screen.queryByRole('button', { name: /Enviar solicitud/ })).not.toBeInTheDocument();
  });

  it('los CTAs sin sesión del carrito llevan ?next=/buylist', async () => {
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();
    const links = screen.getAllByRole('link', { name: 'Iniciar sesión' }).map((a) => a.getAttribute('href'));
    expect(links).toContain('/login?next=/buylist');
    const registers = screen.getAllByRole('link', { name: 'Crear cuenta' }).map((a) => a.getAttribute('href'));
    expect(registers).toContain('/register?next=/buylist');
  });
});

/**
 * Gating de requisitos de cuenta para VENDER (guards del contrato §6: JwtAuthGuard →
 * RolesGuard → EmailVerifiedGuard). El usuario debe saber QUÉ le falta ANTES de llenar
 * todo; el bloqueo autoritativo sigue siendo server-side. (P-11)
 */
describe('BuylistView · gating de requisitos de cuenta (vender)', () => {
  it('sin sesión: cotizar/agregar es libre, pero el envío se sustituye por CTA de iniciar sesión / crear cuenta', async () => {
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    // Aviso claro en el drawer (panel de requisitos) + CTAs de login/registro; NO hay botón de enviar.
    expect(screen.getByText('Inicia sesión o crea cuenta para vender')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enviar solicitud/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Iniciar sesión' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Crear cuenta' }).length).toBeGreaterThan(0);
  });

  it('correo no verificado: aviso con CTA de reenvío y el botón de enviar queda deshabilitado con motivo', async () => {
    asVerifiedCustomer({ emailVerified: false });
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    const send = screen.getByRole('button', { name: /Enviar solicitud/ });
    expect(send).toBeDisabled();
    // El motivo del bloqueo es visible y el botón lo referencia (aria-describedby).
    expect(screen.getByText('Verifica tu correo para enviar tu solicitud.')).toBeInTheDocument();
    expect(send).toHaveAttribute('aria-describedby', 'sell-blocked-reason');
    // El panel muestra el aviso claro con el CTA de reenviar verificación.
    expect(screen.getByText('Verifica tu correo para completar esta acción')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Reenviar correo de verificación' }),
    ).toBeInTheDocument();
  });

  it('correo no verificado: el CTA de reenviar llama a POST /auth/verify-email/resend', async () => {
    asVerifiedCustomer({ emailVerified: false });
    const spy = vi.spyOn(api, 'resendVerificationEmail').mockResolvedValue({ ok: true });
    renderWithProviders(<SellFlow />, 'es');
    openCart();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Reenviar correo de verificación' }),
    );
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Te enviamos un nuevo correo de verificación.')).toBeInTheDocument();
  });

  it('sin CLABE registrada: el checklist la marca como requisito pendiente desde el inicio', async () => {
    asVerifiedCustomer({}, { clabeMasked: undefined });
    renderWithProviders(<SellFlow />, 'es');
    openCart();

    expect(await screen.findByText('Requisitos para cobrar')).toBeInTheDocument();
    expect(
      await screen.findByText(/CLABE a tu nombre \(18 dígitos\): requisito/),
    ).toBeInTheDocument();
  });

  it('sin CLABE: el modal exige capturarla y NO llama al backend si va vacía', async () => {
    asVerifiedCustomer({}, { clabeMasked: undefined });
    const spy = vi.spyOn(api, 'createSellRequest');
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (1)' }));
    await pickAddress();
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar y enviar' }));

    expect(screen.getByText('La CLABE debe tener 18 dígitos.')).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it('con CLABE registrada: el checklist la muestra cumplida (enmascarada)', async () => {
    asVerifiedCustomer({}, { clabeMasked: '****1234', clabeOnFile: true, kycStatus: 'pending' });
    renderWithProviders(<SellFlow />, 'es');
    openCart();

    expect(await screen.findByText('CLABE registrada (****1234)')).toBeInTheDocument();
    expect(screen.getByText('Correo verificado')).toBeInTheDocument();
  });

  it('con CLABE registrada: el modal ofrece "Usar mi CLABE" en un clic (sin reteclear)', async () => {
    // v1.15: el atajo se gatea por el booleano REAL clabeOnFile (GET /users/me/kyc).
    asVerifiedCustomer({}, { clabeMasked: '****1234', clabeOnFile: true });
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (1)' }));
    expect(
      await screen.findByText('El pago irá a tu CLABE registrada (****1234).'),
    ).toBeInTheDocument();
    // No hay que reteclear los 18 dígitos: el input queda oculto salvo que pida otra CLABE.
    expect(screen.queryByLabelText(/CLABE \(18 dígitos/)).not.toBeInTheDocument();
  });

  it('el SERVIDOR dice que hace falta INE: avisa ANTES de enviar y el modal la pide de entrada', async () => {
    // ⭐ v1.69 (§M6-K.5): ya no hay tope que comparar en el navegador — el servidor contesta
    // `ineRequiredForTotal` y el front solo lo obedece (`useSellRequirements`).
    asVerifiedCustomer({}, { ineRequiredForTotal: true });
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    expect(await screen.findByText(/supera nuestro límite: se pedirá tu INE/)).toBeInTheDocument();

    // Al abrir el modal, la petición de INE ya está visible (no espera al 422).
    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (1)' }));
    expect(
      await screen.findByText('Esta venta supera nuestro límite: sube tu INE (frente y reverso) para continuar.'),
    ).toBeInTheDocument();
  });
});

/**
 * v1.15 — CLABE en un clic REAL (omite `clabe`, fallback server-side) e INE en archivo (no re-pide),
 * cableados de useSellRequirements (GET /users/me/kyc) → BuylistKycForm de punta a punta.
 */
describe('BuylistView · v1.15 CLABE/INE en archivo', () => {
  it('con CLABE en archivo, enviar la solicitud OMITE `clabe` (el backend hace el fallback)', async () => {
    asVerifiedCustomer({}, { clabeMasked: '****1234', clabeOnFile: true });
    const spy = vi.spyOn(api, 'createSellRequest');
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (1)' }));
    // El modal arranca en modo "usar mi CLABE": se confirma sin teclear los 18 dígitos.
    await pickAddress();
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar y enviar' }));

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0][0].clabe).toBeUndefined();
  });

  it('con INE en archivo, el modal NO re-pide el INE (oculta los uploaders)', async () => {
    asVerifiedCustomer({}, { clabeMasked: '****1234', clabeOnFile: true, ineOnFile: true });
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (1)' }));
    expect(
      await screen.findByText('Tu INE ya está en archivo; no necesitas volver a subirlo.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('INE (anverso)')).not.toBeInTheDocument();
  });
});

/**
 * v1.30 (§4.29): productos SEPARADOS (deck_exclusive/promo) cotizables como LÍNEA PROPIA por
 * `productId`. Charizard (base1) trae en fixtures un Deck Exclusive holofoil (productId 90001).
 * El binder del cotizador lo pinta como su propia teja con botón «Agregar».
 */
describe('BuylistView · productos SEPARADOS por productId (v1.30 §4.29)', () => {
  /** Agrega un producto separado clicando su botón «Agregar» en el binder del cotizador. */
  async function addSeparateProduct(re: RegExp) {
    await openBaseSet();
    const btn = await screen.findByRole('button', { name: re });
    await waitFor(() => expect(btn).toBeEnabled());
    fireEvent.click(btn);
  }

  const DECK_EXCLUSIVE_RE = /^Agregar Charizard \(Deck Exclusive\) \(Deck Exclusive, Holofoil\) a la venta/;

  it('agregar un producto separado manda su productId a POST /buylist/requests', async () => {
    asVerifiedCustomer();
    const spy = vi.spyOn(api, 'createSellRequest');
    renderWithProviders(<SellFlow />, 'es');
    await addSeparateProduct(DECK_EXCLUSIVE_RE);
    openCart();

    // La línea del carrito usa el NOMBRE del producto (no el de la carta base).
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Charizard (Deck Exclusive)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (1)' }));
    fireEvent.change(await screen.findByLabelText(/CLABE/), {
      target: { value: '002010077777777771' },
    });
    await pickAddress();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y enviar' }));

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const items = spy.mock.calls[0][0].items;
    expect(items).toHaveLength(1);
    expect(items[0].cardId).toBe('c-charizard');
    expect(items[0].productId).toBe(90001);
  });

  it('dos líneas con el mismo (cardId, finish) pero distinto productId son DISTINTAS (no se fusionan)', async () => {
    asVerifiedCustomer();
    const spy = vi.spyOn(api, 'createSellRequest');
    renderWithProviders(<SellFlow />, 'es');
    // Set_base Charizard holofoil (sin productId) + Deck Exclusive holofoil (productId 90001).
    await addCard('Charizard', 'Holofoil');
    await addSeparateProduct(DECK_EXCLUSIVE_RE);
    openCart();

    // NO se fusionan en una sola línea con ×2: son DOS líneas → dos piezas.
    expect(screen.getByRole('button', { name: 'Enviar solicitud (2)' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (2)' }));
    fireEvent.change(await screen.findByLabelText(/CLABE/), {
      target: { value: '002010077777777771' },
    });
    await pickAddress();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y enviar' }));

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const items = spy.mock.calls[0][0].items;
    expect(items).toHaveLength(2);
    // Una línea es el set_base (sin productId) y la otra el producto separado (productId 90001).
    expect(items.filter((i) => i.productId == null)).toHaveLength(1);
    expect(items.filter((i) => i.productId === 90001)).toHaveLength(1);
    // Ambas comparten (cardId, finish) — la distinción es SOLO el productId.
    expect(items.every((i) => i.cardId === 'c-charizard' && i.finish === 'holofoil')).toBe(true);
  });

  it('una carta base (sin productId) sigue viajando SIN productId (retrocompatible)', async () => {
    asVerifiedCustomer();
    const spy = vi.spyOn(api, 'createSellRequest');
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (1)' }));
    fireEvent.change(await screen.findByLabelText(/CLABE/), {
      target: { value: '002010077777777771' },
    });
    await pickAddress();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y enviar' }));

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const items = spy.mock.calls[0][0].items;
    expect(items).toHaveLength(1);
    expect(items[0].productId).toBeUndefined();
  });
});

/**
 * §37.1 (P-61) · VENDER EN COMPUTADORA — el catálogo a todo el ancho y el carrito bajo demanda.
 *
 * P-42 hacía del carrito un PANEL FIJO de 360 px en `≥ lg`, elegido con `useMediaQuery`: el binder
 * perdía un tercio del ancho (tejas de ≈144 px a 1280). Ahora hay UN solo `SellCartDrawer` para
 * todos los tamaños, y los dos disparadores (FAB `lg:hidden`, `SellCartBar` `hidden lg:flex`) se
 * montan SIEMPRE y los esconde el CSS. jsdom no aplica CSS: por eso aquí FAB y barra conviven en
 * el DOM, y por eso el «escritorio» se simula forzando `matchMedia` — para demostrar que el
 * resultado NO depende de él (nada decide el contenedor por JS).
 *
 * El ancho de la teja (≥ 200 px) y la visibilidad real por breakpoint los mide Playwright
 * (`e2e/buylist-desktop-cart.spec.ts`), que sí pinta CSS.
 */
describe('BuylistView · P-61 carrito bajo demanda en escritorio (§37.1)', () => {
  /** Simula `≥ lg`. `vi.spyOn` (no asignación): el `restoreAllMocks` del `beforeEach` lo deshace. */
  function forceDesktop() {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query === minWidthQuery('lg'),
          media: query,
          onchange: null,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
          dispatchEvent: () => false,
        }) as unknown as MediaQueryList,
    );
  }

  const NOTE_SELECTOR = '[data-testid="buylist-shipping-note"]';

  it('P61-1 · en escritorio no hay panel fijo: ni `aside` de carrito ni la columna de 360 px; FAB y barra montados, un solo cajón', async () => {
    forceDesktop();
    asVerifiedCustomer();
    const { container } = renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');

    expect(container.querySelector('aside')).toBeNull();
    expect(container.innerHTML).not.toContain('lg:grid-cols-[minmax(0,1fr)_360px]');
    // El contenedor lo decide el CSS: los dos disparadores existen aun con `matchMedia` de
    // escritorio, cada uno con su clase de breakpoint.
    const fab = screen.getByTestId('sell-cart-fab');
    const bar = screen.getByTestId('sell-cart-bar');
    expect(fab.className).toMatch(/(^|\s)lg:hidden(\s|$)/);
    expect(bar.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(bar.className).toMatch(/(^|\s)lg:flex(\s|$)/);
    // Cerrado: no hay diálogo; el total NO se ve sin abrir el cajón salvo en la barra.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enviar solicitud/ })).not.toBeInTheDocument();
    // Abierto desde la barra: exactamente UN diálogo y UN bloque de dinero.
    fireEvent.click(within(bar).getByRole('button', { name: 'Ver lista' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getAllByTestId('sell-cart-money')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Enviar solicitud (1)' })).toBeEnabled();
  });

  it('P61-1 · la barra: conteo + «Valor de tus cartas» + cifra; vacía, la frase y SIN cifra; «Ver lista» siempre activo con aria de diálogo', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    const bar = screen.getByRole('region', { name: 'Resumen de tu lista de venta' });
    // Vacía: la frase, ninguna cifra (⛔ MX$0.00 con la lista vacía).
    expect(within(bar).getByText('Vacía. Elige cartas del catálogo para agregarlas.')).toBeInTheDocument();
    expect(bar.textContent).not.toMatch(/MX\$/);
    const open = within(bar).getByRole('button', { name: 'Ver lista' });
    expect(open).toBeEnabled();
    expect(open).toHaveAttribute('aria-haspopup', 'dialog');
    expect(open).toHaveAttribute('aria-expanded', 'false');
    // Sin aria-live en la barra: el anuncio al agregar es el `role="status"` de addedLine.
    expect(bar.querySelector('[aria-live]')).toBeNull();

    await addCard('Charizard');
    expect(within(bar).getByText('Tu lista')).toBeInTheDocument();
    expect(within(bar).getByText('1 carta(s)')).toBeInTheDocument();
    expect(within(bar).getByText('Valor de tus cartas')).toBeInTheDocument();
    expect(within(bar).getByTestId('sell-cart-bar-total')).toHaveTextContent('MX$24,250.00');
    // ⛔ La barra no pinta faltante, ni nota de la guía, ni «Enviar solicitud».
    expect(within(bar).queryByTestId('buylist-minimum-shortfall')).not.toBeInTheDocument();
    expect(bar.querySelector(NOTE_SELECTOR)).toBeNull();
    expect(within(bar).queryByRole('button', { name: /Enviar solicitud/ })).not.toBeInTheDocument();

    fireEvent.click(open);
    const dialog = screen.getByRole('dialog');
    expect(open).toHaveAttribute('aria-expanded', 'true');
    expect(open.getAttribute('aria-controls')).toBe(dialog.id);
    expect(dialog.id).not.toBe('');
  });

  it('P61-2 · EXACTAMENTE una nota de la guía: cabecera con el cajón cerrado, bloque de dinero con el cajón abierto (también con `matchMedia` de escritorio)', async () => {
    forceDesktop();
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');

    let notes = screen.getAllByTestId('buylist-shipping-note');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveAttribute('data-note-surface', 'buylist-header');

    fireEvent.click(screen.getByRole('button', { name: 'Ver lista' }));
    notes = screen.getAllByTestId('buylist-shipping-note');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveAttribute('data-note-surface', 'cart-money');
    expect(within(screen.getByTestId('sell-cart-money')).getByTestId('buylist-shipping-note')).toBe(notes[0]);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    notes = screen.getAllByTestId('buylist-shipping-note');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveAttribute('data-note-surface', 'buylist-header');
  });

  it('P61-3 · sin sesión y cajón cerrado: banner de requisitos en la cabecera (solo `lg`) + recordatorio en la barra; al abrir, el de cabecera se desmonta', async () => {
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');

    const headerReq = await screen.findByTestId('buylist-header-requirements');
    expect(headerReq.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(headerReq.className).toMatch(/(^|\s)lg:block(\s|$)/);
    expect(within(headerReq).getByText('Inicia sesión o crea cuenta para vender')).toBeInTheDocument();
    expect(within(headerReq).getByRole('link', { name: 'Crear cuenta' })).toBeInTheDocument();

    const bar = screen.getByTestId('sell-cart-bar');
    expect(within(bar).getByText('Para enviar tu solicitud necesitas cuenta.')).toBeInTheDocument();
    expect(within(bar).getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', '/login?next=/buylist');
    // ⛔ Sin «Crear cuenta» en la barra (no cabe a 1024 px; vive en la cabecera y el cajón).
    expect(within(bar).queryByRole('link', { name: 'Crear cuenta' })).not.toBeInTheDocument();

    fireEvent.click(within(bar).getByRole('button', { name: 'Ver lista' }));
    expect(screen.queryByTestId('buylist-header-requirements')).not.toBeInTheDocument();
    // Exactamente UNA instancia del banner: la del cajón.
    const banners = screen.getAllByText('Inicia sesión o crea cuenta para vender');
    expect(banners).toHaveLength(1);
    expect(screen.getByRole('dialog')).toContainElement(banners[0]);
  });

  it('P61-3 · con sesión, la barra NO lleva el recordatorio de cuenta', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    expect(within(screen.getByTestId('sell-cart-bar')).queryByTestId('sell-cart-bar-login')).not.toBeInTheDocument();
  });

  it('P61-4 · recotizando, barra y cajón pintan «—» los DOS; al volver el batch, los dos la MISMA cifra', async () => {
    asVerifiedCustomer();
    window.localStorage.setItem(
      'tcg.sellCart',
      JSON.stringify({
        lines: [
          {
            id: 'line-1',
            card: { id: 'c-charizard', name: 'Charizard', number: '4' },
            productType: 'raw',
            rawCondition: 'NM',
            finish: 'normal',
            quote: {
              rarity: 'Rare Holo',
              finish: 'normal',
              priceBasis: 'market',
              quote: { status: 'cotizada', quotedPriceCents: 100000, currency: 'MXN' },
              referencePrice: { status: 'priced', priceMxnCents: 200000 },
              paymentNotice: 'PAY_AFTER_RECEIPT',
            },
            quantity: 1,
          },
        ],
        updatedAt: Date.now() - 1000,
      }),
    );
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const batch = vi.spyOn(api, 'batchQuote').mockImplementation(async (items: BuylistQuoteItemDTO[]) => {
      await gate;
      return {
        results: items.map((it, index) => ({
          index,
          cardId: it.cardId,
          ok: true as const,
          rarity: 'Rare Holo',
          finish: it.finish ?? ('normal' as const),
          priceBasis: 'market' as const,
          quote: { status: 'cotizada' as const, quotedPriceCents: 125000, currency: 'MXN' as const },
          referencePrice: { status: 'priced' as const, priceMxnCents: 250000 },
          paymentNotice: 'PAY_AFTER_RECEIPT' as const,
        })),
      };
    });
    renderWithProviders(<SellFlow />, 'es');
    await screen.findByText('Tu lista de venta se conservó: 1 carta(s).');
    await waitFor(() => expect(batch).toHaveBeenCalled());

    const bar = screen.getByTestId('sell-cart-bar');
    // La barra NO afirma la cifra persistida (MX$1,000.00) mientras recotiza.
    expect(within(bar).getByTestId('sell-cart-bar-total-requoting')).toHaveTextContent('—');
    expect(bar.textContent).not.toMatch(/MX\$/);
    fireEvent.click(within(bar).getByRole('button', { name: 'Ver lista' }));
    expect(screen.getByTestId('sell-cart-total-requoting')).toHaveTextContent('—');

    release();
    await waitFor(() => expect(screen.queryByTestId('sell-cart-total-requoting')).not.toBeInTheDocument());
    expect(within(bar).queryByTestId('sell-cart-bar-total-requoting')).not.toBeInTheDocument();
    const drawerFigure = screen.getByTestId('sell-cart-total').textContent;
    expect(drawerFigure).toBe('MX$1,250.00');
    expect(within(bar).getByTestId('sell-cart-bar-total').textContent).toBe(drawerFigure);
  });

  it('P61-4 · con TODAS las líneas sin precio, barra y cajón pintan la versalita (nunca MX$0.00)', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Zapdos', 'Holofoil');
    const barMoney = screen.getByTestId('sell-cart-bar-money');
    expect(within(barMoney).getByTestId('buylist-pending-label')).toBeInTheDocument();
    expect(barMoney.textContent).not.toMatch(/MX\$/);
    fireEvent.click(screen.getByRole('button', { name: 'Ver lista' }));
    expect(within(screen.getByTestId('sell-cart-money')).getByTestId('buylist-pending-label')).toBeInTheDocument();
  });

  it('el total del modal de solicitud es la MISMA función que cajón y barra (cifra idéntica; todo pendiente ⇒ versalita)', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();
    const drawerFigure = screen.getByTestId('sell-cart-total').textContent;
    expect(drawerFigure).toBe('MX$24,250.00');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar solicitud (1)' }));
    await screen.findByText('Resumen de tu venta');
    // Mismo `CartTotalFigure` (mutación: devolver al modal su propio ternario ⇒ no existe el testid).
    expect(screen.getByTestId('sell-request-total').textContent).toBe(drawerFigure);
  });

  it('… y con TODAS las líneas sin precio el modal ni se abre: el CTA está apagado por el mínimo (la versalita del modal es inalcanzable)', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Zapdos', 'Holofoil');
    openCart();
    expect(screen.getByRole('button', { name: 'Enviar solicitud (1)' })).toBeDisabled();
    expect(screen.queryByText('Resumen de tu venta')).not.toBeInTheDocument();
  });

  it('§37.1d · FAB y barra van DESPUÉS del pie del layout en el DOM (portal al final de <body>), nunca dentro de <main>', () => {
    asVerifiedCustomer();
    // El pie pertenece al layout, hermano POSTERIOR de la vista: escritos dentro de la vista, los
    // disparadores quedarían antes del pie y el orden de tabulación sería pie ← barra.
    renderWithProviders(
      <div>
        <main>
          <BuylistView />
        </main>
        <footer data-testid="layout-footer">
          <a href="#pie">Términos</a>
        </footer>
      </div>,
      'es',
    );
    const footer = screen.getByTestId('layout-footer');
    for (const id of ['sell-cart-fab', 'sell-cart-bar'] as const) {
      const el = screen.getByTestId(id);
      // eslint-disable-next-line no-bitwise
      expect(footer.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING, `${id} tras el pie`).toBeTruthy();
      expect(el.closest('main'), `${id} fuera de <main>`).toBeNull();
    }
    // Y el cajón sigue abriéndose desde la barra portada (los refs cruzan el portal).
    fireEvent.click(screen.getByTestId('sell-cart-bar-open'));
    expect(screen.getByRole('dialog', { name: /Carrito de venta/ })).toBeInTheDocument();
  });

  it('P61-5 · cerrar el cajón con Esc devuelve el foco al botón de la barra', async () => {
    forceDesktop();
    renderWithProviders(<SellFlow />, 'es');
    const open = within(screen.getByTestId('sell-cart-bar')).getByRole('button', { name: 'Ver lista' });
    open.focus();
    fireEvent.click(open);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(document.activeElement).not.toBe(open);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(open);
  });

  it('P61-5 · … y al FAB cuando lo abrió el FAB (`< lg`)', async () => {
    renderWithProviders(<SellFlow />, 'es');
    const fab = screen.getByTestId('sell-cart-fab');
    fab.focus();
    fireEvent.click(fab);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(fab);
  });

  it('P61-5 · si lo abrió el CTA de un bounty, el foco vuelve a ESE CTA', async () => {
    vi.spyOn(api, 'getPublicBounties').mockResolvedValue({
      data: [
        {
          cardId: 'c-charizard',
          name: 'Charizard',
          number: '4',
          setName: 'Base Set', setPtcgoCode: null,
          finish: 'normal',
          bountyPriceCents: 3_000_000,
          targetQty: null,
          remainingQty: null,
        },
      ],
    });
    vi.spyOn(api, 'batchQuote').mockResolvedValue({
      results: [
        {
          index: 0,
          cardId: 'c-charizard',
          ok: true as const,
          rarity: 'Rare Holo',
          finish: 'normal' as const,
          priceBasis: 'market' as const,
          quote: { status: 'cotizada' as const, quotedPriceCents: 3_000_000, currency: 'MXN' as const },
          referencePrice: { status: 'priced' as const, priceMxnCents: 6_000_000 },
          paymentNotice: 'PAY_AFTER_RECEIPT' as const,
        },
      ],
    });
    renderWithProviders(<SellFlow />, 'es');
    const cta = await screen.findByRole('button', { name: 'Cotizar esta carta' });
    cta.focus();
    fireEvent.click(cta);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(cta);
  });

  it('tras AGREGAR, la teja de esa (carta, acabado) se destaca como «En el carrito» (sombreado)', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await openBaseSet();
    // Antes de agregar, ninguna teja está marcada.
    expect(screen.queryByText('En el carrito')).not.toBeInTheDocument();

    await addCard('Charizard'); // acabado Normal
    // La teja del acabado agregado queda marcada (doble canal: texto + data-in-cart).
    expect(screen.getAllByText('En el carrito').length).toBeGreaterThan(0);
    expect(document.querySelector('[data-in-cart="true"]')).not.toBeNull();
  });
});

/**
 * P-43 · click en la teja (imagen, no «AGREGAR») abre un pop-up de detalle con imagen grande y
 * datos; cierra con click fuera (backdrop) y Esc. AGREGAR sigue siendo su propia acción.
 */
describe('BuylistView · P-43 pop-up de detalle de la carta', () => {
  it('click en el arte abre el modal de detalle (rareza visible) y cierra con click fuera (backdrop)', async () => {
    renderWithProviders(<SellFlow />, 'es');
    await openBaseSet();

    // El detalle es su PROPIO disparador, distinto del botón «Agregar».
    const detailBtn = await screen.findByRole('button', {
      name: 'Ver detalle de Charizard (Normal)',
    });
    fireEvent.click(detailBtn);

    const dialog = await screen.findByRole('dialog');
    // El detalle muestra la rareza de la carta (P-44) dentro del modal.
    expect(within(dialog).getByText('Rare Holo')).toBeInTheDocument();

    // Cierra con click FUERA (backdrop = el overlay que envuelve al diálogo).
    const overlay = dialog.parentElement as HTMLElement;
    fireEvent.click(overlay);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('el modal de detalle también cierra con Esc (a11y)', async () => {
    renderWithProviders(<SellFlow />, 'es');
    await openBaseSet();

    fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle de Charizard (Normal)' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

/**
 * P-44 · la rareza se muestra en las tejas del cotizador (junto al acabado). El binder comparte
 * teja con el admin M1 / Master Set, así que la rareza aparece en todas.
 */
describe('BuylistView · P-44 rareza en las tejas', () => {
  it('las tejas del cotizador raw muestran la rareza de la carta (Rare Holo)', async () => {
    renderWithProviders(<SellFlow />, 'es');
    await openBaseSet();
    await screen.findByRole('button', { name: /^Agregar Charizard \(Normal\) a la venta/ });
    // La rareza se pinta en las tejas (una por acabado de Charizard).
    expect(screen.getAllByText('Rare Holo').length).toBeGreaterThan(0);
  });
});

/**
 * v1.51.4/v1.51.5 (D43) — EL COTIZADOR PIERDE LA ARITMÉTICA DEL ENVÍO Y CONSERVA EL FALTANTE.
 *
 * Lo que estos tests fijan, y por qué cada uno:
 *  - el bloque de dinero tiene UN SOLO monto (sin línea de envío, sin resta, sin neto, sin `≈`);
 *  - la nota de servicio es copy estático: se pinta con el carrito VACÍO y no espera a ningún dato;
 *  - el faltante del mínimo (criterio 132a) dice CUÁNTO falta y apaga el CTA;
 *  - si `GET /buylist/quote-policy` falla, la degradación es FAIL-OPEN (sin faltante, CTA vivo).
 */
describe('BuylistView · cotizador sin cifras de envío (D43) + faltante del mínimo (132a)', () => {
  const NOTE_ES =
    'Nosotros ponemos la guía de envío y su costo se descuenta siempre de lo que te pagamos: tú no pagas nada de tu bolsillo. El monto exacto va en la oferta, antes de que aceptes.';

  /**
   * §23.3g fila 1-bis (v2.3.2) — LA CABECERA. En móvil el carrito es un drawer CERRADO, así
   * que sin esta instancia un vendedor puede recorrer /buylist entera —hero, bounties, binder,
   * políticas, guía de empaque— sin leer nunca quién pone el envío. El render de prueba es
   * móvil (sin `matchMedia` de escritorio), así que esto es exactamente el caso de 390px.
   */
  it('SIN abrir el carrito, la regla del envío ya se lee en la CABECERA (§23.3g fila 1-bis)', () => {
    renderWithProviders(<SellFlow />, 'es');
    const notes = screen.getAllByTestId('buylist-shipping-note');
    expect(notes).toHaveLength(1); // el drawer está cerrado: esta es la de la cabecera
    // §23.14.7-7: la instancia se NOMBRA. «La primera que aparezca» es exactamente la
    // medición que documentó un defecto inexistente en el sistema de diseño.
    expect(notes[0]).toHaveAttribute('data-note-surface', 'buylist-header');
    expect(notes[0]).toHaveTextContent(NOTE_ES);
  });

  /**
   * §23.14.2b — el remanente de `trustShipping` se RETIRÓ. Decía «si una carta se rechaza por
   * no estar en NM, la devolución corre por tu cuenta (7 días)»: un eco degradado de
   * `nmOnlyBody`, que está arriba y lo dice con más detalle. Su hueco original (quién pone el
   * envío) no podía llenarse ahí — ese bloque es `text-muted` de 13px y §23.3c prohíbe contar
   * la regla de D16 en letra chica. El bloque de confianza baja a DOS párrafos.
   */
  it('el bloque de confianza del pie queda en DOS párrafos: sin el eco retirado de `trustShipping`', () => {
    renderWithProviders(<SellFlow />, 'es');
    expect(
      screen.queryByText('Si una carta se rechaza por no estar en NM, la devolución corre por tu cuenta (7 días).'),
    ).not.toBeInTheDocument();
    // Lo que sí sigue: el pago tras verificar (cierto bajo D2/D9) y la vigencia reescrita.
    expect(
      screen.getAllByText('El pago se realiza después de recibir y verificar tus cartas.').length,
    ).toBeGreaterThan(0);
    // §23.14.4b: se promete que el PRECIO no se mueve, nunca que el total no cambie.
    const validity = screen.getByText(/El precio vinculante es el de la oferta/);
    expect(validity).toHaveTextContent('ese precio ya no se mueve cuando recibimos tus cartas');
    expect(validity.textContent).not.toMatch(/precios vigentes al verificar/);
    // La condición NM sigue a la vista, en su sitio y con su detalle.
    expect(screen.getByText(/se devuelve si deseas \(a tu costo, 7 días\)/)).toBeInTheDocument();
  });

  it('la nota de servicio se pinta con el carrito VACÍO (copy estático: no espera a ningún dato)', () => {
    // Sin sesión y sin cotizar nada: el trato se explica antes de que agregar cueste algo.
    renderWithProviders(<SellFlow />, 'es');
    openCart();
    expect(screen.getByText('Tu carrito está vacío. Elige una carta del catálogo para agregarla.')).toBeInTheDocument();
    // §23.3g-bis (v2.3.8) — EXACTAMENTE UNA, y con el drawer abierto le toca al bloque de
    // dinero. Antes eran DOS (cabecera + carrito) y se declaraba «repetición aceptada»: dos
    // párrafos idénticos a 600px no refuerzan, son la firma de un error de render.
    const notes = screen.getAllByTestId('buylist-shipping-note');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveAttribute('data-note-surface', 'cart-money');
    expect(notes[0]).toHaveTextContent(NOTE_ES);
  });

  it('la nota sigue ahí aunque la política del cotizador FALLE (no se esqueletiza, no se condiciona)', async () => {
    vi.spyOn(api, 'getBuylistQuotePolicy').mockRejectedValue(new Error('network'));
    renderWithProviders(<SellFlow />, 'es');
    openCart();
    const notes = screen.getAllByTestId('buylist-shipping-note');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveTextContent(NOTE_ES);
  });

  it('el bloque de dinero lleva UN SOLO monto: ni línea de envío, ni resta, ni neto, ni «≈»', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    const money = screen.getByTestId('sell-cart-money');
    // El único rótulo de monto del bloque (§23.12), y jamás uno que prometa depósito.
    expect(within(money).getByText('Valor de tus cartas')).toBeInTheDocument();
    await waitFor(() => expect(money.textContent?.match(/MX\$/g) ?? []).toHaveLength(1));
    expect(money.textContent).not.toMatch(/≈|%|recibir[íi]as|neto|te quedar[íi]an|env[íi]o que ponemos/i);
    // Y la nota vive DENTRO del bloque de dinero, sin caja ni regla que la separe del monto.
    expect(within(money).getByTestId('buylist-shipping-note')).toBeInTheDocument();
  });

  it('por debajo del mínimo: dice cuánto falta (con el número del servidor) y el CTA NO procede', async () => {
    asVerifiedCustomer();
    // Mínimo alto a propósito: 1 Charizard (MX$24,250) queda por debajo de MX$50,000.
    vi.spyOn(api, 'getBuylistQuotePolicy').mockResolvedValue({ minimumRequestCents: 5_000_000 });
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    const shortfall = await screen.findByTestId('buylist-minimum-shortfall');
    expect(shortfall).toHaveTextContent('Te faltan MX$25,750.00');
    expect(shortfall).toHaveTextContent('para el mínimo de MX$50,000.00');
    expect(shortfall).toHaveTextContent('Agrega otra carta.');
    // ⛔ el faltante NUNCA se expresa en términos de envío.
    expect(shortfall.textContent).not.toMatch(/env[íi]o|gu[íi]a/i);

    const cta = screen.getByRole('button', { name: 'Enviar solicitud (1)' });
    expect(cta).toBeDisabled();
    // §15.9: apagado pero no mudo — apunta al texto que explica y da el remedio.
    expect(cta.getAttribute('aria-describedby')).toContain('sell-cart-minimum');
  });

  // §37.1c (P-61): el caso «ESCRITORIO: la cabecera NO monta la nota» (panel fijo de P-42) se
  // retiró con el panel. En escritorio la regla es la misma que en móvil —cabecera con el cajón
  // cerrado, bloque de dinero con el cajón abierto— y la fija P61-2 (describe «P-61»).

  /**
   * §23.14.6-8 — **el carrito explica su propia aritmética.** Este es, literalmente, el caso que
   * hizo que un test E2E concluyera que el cotizador no sumaba: cartas sin precio de referencia,
   * total en cero, y **nada en pantalla que lo explicara**.
   */
  it('§23.3h · con TODAS las líneas sin precio el total NO es MX$0.00 y la pantalla dice por qué', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Zapdos', 'Holofoil');
    openCart();

    const money = screen.getByTestId('sell-cart-money');
    // (8.4) el total es la VERSALITA, no un cero que se ve confiable.
    expect(within(money).getByTestId('buylist-pending-label')).toBeInTheDocument();
    expect(within(money).queryByText('MX$0.00')).not.toBeInTheDocument();
    // (8.1) la explicación aparece UNA sola vez, con el conteo, dentro del bloque de dinero.
    const notes = screen.getAllByTestId('buylist-pending-note');
    expect(notes).toHaveLength(1);
    expect(money).toContainElement(notes[0]);
    expect(notes[0]).toHaveTextContent('1 carta todavía no tiene precio, así que no suma al total');
    // (8.2) …y dice QUÉ PASA con esas cartas. Sin esta frase el vendedor las borra, que es el
    // peor desenlace posible de esta pantalla.
    expect(notes[0]).toHaveTextContent('Las cotizamos a mano y te las incluimos en la oferta.');
    // (8.5) el conteo de cartas NO introduce un monto: los únicos `MX$` del bloque son los del
    // faltante (faltante + mínimo, §23.3f). Descontados esos, el bloque no tiene ninguna cifra —
    // porque ninguna sería cierta.
    const shortfall = within(money).getByTestId('buylist-minimum-shortfall');
    const inBlock = ((money.textContent ?? '').match(/MX\$/g) ?? []).length;
    const inShortfall = ((shortfall.textContent ?? '').match(/MX\$/g) ?? []).length;
    expect(inBlock - inShortfall).toBe(0);
  });

  it('§23.3h · la explicación se pinta UNA vez aunque haya MUCHAS cartas sin precio', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Zapdos', 'Holofoil');
    openCart();
    const qty = screen.getByLabelText('Cantidad de Zapdos') as HTMLInputElement;
    fireEvent.change(qty, { target: { value: '999' } });

    // El plural del conteo entra; la explicación NO se repite por ítem (ese era el defecto:
    // repetirla N veces hunde lo único que hay que leer).
    const notes = await screen.findAllByTestId('buylist-pending-note');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveTextContent('999 cartas todavía no tienen precio, así que no suman al total');
  });

  /**
   * §23.14.6-8.3 — el CONSEJO cambia; la CIFRA no. «Agrega otra carta» con el carrito lleno de
   * pendientes es una cinta de correr: puede agregar mil más del mismo set y seguir en cero.
   */
  it('§23.3f-bis · con líneas sin precio el consejo es «una carta que ya tenga precio»', async () => {
    asVerifiedCustomer();
    vi.spyOn(api, 'getBuylistQuotePolicy').mockResolvedValue({ minimumRequestCents: 5_000_000 });
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard'); // con precio: hay faltante que pintar
    await addCard('Zapdos', 'Holofoil'); // sin precio: cambia el consejo
    openCart();

    const shortfall = await screen.findByTestId('buylist-minimum-shortfall');
    expect(shortfall).toHaveTextContent('Agrega una carta que ya tenga precio.');
    expect(shortfall).not.toHaveTextContent('Agrega otra carta.');
    // ⛔ Prohibido fundir el faltante con la explicación: la cifra tiene que seguir siendo
    // verificable por sí sola. El porqué vive arriba, en su propia frase.
    expect(shortfall).toHaveTextContent('Te faltan MX$25,750.00');
    expect(shortfall.textContent).not.toMatch(/no tiene[n]? precio|porque/i);
  });

  it('al CRUZAR el mínimo el faltante desaparece y se anuncia SIN mencionar envío ni neto', async () => {
    asVerifiedCustomer();
    // MX$30,000: una Charizard queda debajo; dos, arriba.
    vi.spyOn(api, 'getBuylistQuotePolicy').mockResolvedValue({ minimumRequestCents: 3_000_000 });
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();
    expect(await screen.findByTestId('buylist-minimum-shortfall')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Aumentar cantidad' }));

    await waitFor(() =>
      expect(screen.queryByTestId('buylist-minimum-shortfall')).not.toBeInTheDocument(),
    );
    const announce = await screen.findByText('Ya alcanzaste el mínimo de MX$30,000.00.');
    expect(announce).toHaveAttribute('aria-live', 'polite');
    expect(announce.textContent).not.toMatch(/env[íi]o|neto/i);
    expect(screen.getByRole('button', { name: 'Enviar solicitud (2)' })).toBeEnabled();
  });

  it('FAIL-OPEN: si la política no llega, no se pinta faltante, no se inventa mínimo y el CTA sigue vivo', async () => {
    asVerifiedCustomer();
    vi.spyOn(api, 'getBuylistQuotePolicy').mockRejectedValue(new Error('429'));
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    openCart();

    await waitFor(() => expect(screen.getByRole('button', { name: 'Enviar solicitud (1)' })).toBeEnabled());
    expect(screen.queryByTestId('buylist-minimum-shortfall')).not.toBeInTheDocument();
    // Ni un número inventado: el bloque de dinero sigue con UN solo monto.
    expect(screen.getByTestId('sell-cart-money').textContent?.match(/MX\$/g) ?? []).toHaveLength(1);
  });
});

/**
 * v1.80 (P-71, §37.3c): la línea del carrito de venta abre con «TWM 130 · …» cuando la
 * carta trae código; sin código la línea queda como antes (sin número, sin «—»).
 */
describe('BuylistView · P-71 código del set en la línea del carrito de venta', () => {
  function bountyWith(code: string | null) {
    vi.spyOn(api, 'getPublicBounties').mockResolvedValue({
      data: [
        {
          cardId: 'c-dragapult',
          name: 'Dragapult ex',
          number: '130',
          setName: 'Twilight Masquerade',
          setPtcgoCode: code,
          finish: 'normal',
          bountyPriceCents: 3_000_000,
          targetQty: null,
          remainingQty: null,
        },
      ],
    });
    vi.spyOn(api, 'batchQuote').mockResolvedValue({
      results: [
        {
          index: 0,
          cardId: 'c-dragapult',
          ok: true as const,
          rarity: 'Double Rare',
          finish: 'normal' as const,
          priceBasis: 'market' as const,
          quote: { status: 'cotizada' as const, quotedPriceCents: 3_000_000, currency: 'MXN' as const },
          referencePrice: { status: 'priced' as const, priceMxnCents: 6_000_000 },
          paymentNotice: 'PAY_AFTER_RECEIPT' as const,
        },
      ],
    });
  }

  it('con código: la línea empieza por «TWM 130»', async () => {
    bountyWith('TWM');
    renderWithProviders(<SellFlow />, 'es');
    fireEvent.click(await screen.findByRole('button', { name: 'Cotizar esta carta' }));
    const lines = await screen.findByTestId('sell-cart-lines');
    const code = within(lines).getByTestId('card-code');
    expect(code.textContent).toBe('TWM\u00A0130');
    // Es el PRIMER elemento de la línea mono.
    expect(code.parentElement?.firstElementChild).toBe(code);
  });

  it('sin código: la línea no pinta código ni «—»/«null»', async () => {
    bountyWith(null);
    renderWithProviders(<SellFlow />, 'es');
    fireEvent.click(await screen.findByRole('button', { name: 'Cotizar esta carta' }));
    const lines = await screen.findByTestId('sell-cart-lines');
    expect(within(lines).queryByTestId('card-code')).toBeNull();
    expect(lines.textContent).not.toMatch(/null|undefined|#130/);
  });
});

/**
 * §BMK (API_CONTRACT §BMK.4/§BMK.5, criterios 852/855/856) a nivel de pantalla, con el mock que hace de
 * servidor: el mercado que se ve en la teja es el mismo que se ve en el renglón del carrito; el resumen
 * antes de enviar NO cambia (sin mercado, sin porcentajes ni «ahorro»), en es y en en.
 */
describe('BuylistView · §BMK teja → carrito → resumen', () => {
  it('la teja y el renglón del carrito enseñan el MISMO mercado y la MISMA cifra a pagar', async () => {
    asVerifiedCustomer();
    renderWithProviders(<SellFlow />, 'es');
    await addCard('Charizard');
    const add = screen.getByRole('button', { name: /^Agregar Charizard \(Normal\) a la venta/ });
    // Mock: mercado MX$48,500.00 y curva ⇒ MX$24,250.00.
    expect(add).toHaveAttribute(
      'aria-label',
      'Agregar Charizard (Normal) a la venta · Valor de mercado MX$48,500.00 · Te pagamos MX$24,250.00',
    );
    openCart();
    const prices = within(screen.getByRole('dialog')).getByTestId('sell-cart-line-prices');
    expect(Array.from(prices.querySelectorAll('dt, dd')).map((n) => n.textContent)).toEqual([
      'Valor de mercado c/u',
      'MX$48,500.00',
      'Te pagamos c/u',
      'MX$24,250.00',
    ]);
  });

  it.each(['es', 'en'] as const)(
    'BMK-F7/BMK-F6 (%s): el resumen antes de enviar no lleva mercado, porcentajes, proporciones ni «ahorro»',
    async (locale) => {
      asVerifiedCustomer({ locale });
      renderWithProviders(<SellFlow />, locale);
      if (locale === 'es') {
        await addCard('Charizard');
      } else {
        fireEvent.change(screen.getByLabelText('Search set or card'), { target: { value: 'Base' } });
        fireEvent.click(await screen.findByRole('button', { name: /Base Set/ }));
        const btn = await screen.findByRole('button', { name: /^Add Charizard \(Normal\) to the sale/ });
        await waitFor(() => expect(btn).toBeEnabled());
        fireEvent.click(btn);
      }
      openCart();
      fireEvent.click(
        screen.getByRole('button', { name: locale === 'es' ? 'Enviar solicitud (1)' : 'Submit request (1)' }),
      );
      const modal = await findRequestStep(locale === 'es' ? 'Crear solicitud de venta' : 'Create sell request');
      const summary = (await within(modal)
        .findByText(locale === 'es' ? 'Resumen de tu venta' : 'Your sale summary'))
        .closest('div') as HTMLElement;
      const text = summary.textContent ?? '';
      expect(text).toContain('MX$24,250.00');
      expect(text).not.toContain('MX$48,500.00');
      expect(text).not.toMatch(/mercado|market/i);
      expect(text).not.toMatch(/%|mitad|half|ahorr|save/i);
    },
  );
});
