import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, act, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { VariantDrawer } from './VariantDrawer';
import * as api from '@/lib/api';
import { config } from '@/lib/config';
import { RoleProvider } from '@/lib/role';
import { setStoredUser } from '@/lib/session';
import type { Role, UserDTO, VariantPricingDTO } from '@/types/contract';
import es from '../../../../../../messages/es.json';
import en from '../../../../../../messages/en.json';

/**
 * BINDER-MOVIL-PRECIOS (dueño, 27-dic): la sección «Precios» del panel de la carta. Aquí NO se simula
 * `useRole`: corre el `RoleProvider` real en modo real (rol = usuario de la sesión), que es donde el rol
 * puede llegar después de montarse el panel.
 */

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

const pricing: VariantPricingDTO = {
  buy: { suggestedCents: 1_000, overrideCents: null, effectiveCents: 1_000, source: 'market', premiumAtFloor: false },
  sell: { suggestedCents: 2_000, overrideCents: null, effectiveCents: 2_000, source: 'market', premiumAtFloor: false },
};

const user = (role: Role): UserDTO =>
  ({ id: `u-${role}`, email: `${role}@example.test`, name: 'Cuenta de prueba', role, locale: 'es' }) as UserDTO;

const mocksBefore = config.useMocks;
beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  config.useMocks = false;
  // Sin red: la lista de piezas responde vacía y cualquier otra petición queda pendiente.
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
  vi.spyOn(api, 'getAdminInventory').mockResolvedValue({ data: [], total: 0, page: 1, pageSize: 100 });
});
afterEach(() => {
  config.useMocks = mocksBefore;
  window.localStorage.clear();
});

function renderDrawer(props: Partial<React.ComponentProps<typeof VariantDrawer>> = {}, locale: 'es' | 'en' = 'es') {
  return renderWithProviders(
    <RoleProvider>
      <VariantDrawer
        cardId="c-prueba"
        cardName="Carta de prueba"
        cardNumber="1"
        finish="normal"
        productType="raw"
        pricing={pricing}
        onClose={() => {}}
        {...props}
      />
    </RoleProvider>,
    locale,
  );
}

const toggle = () => screen.getByRole('button', { name: /^(Precios|Prices)\b/ });
const bountySwitch = () => screen.queryByRole('switch', { name: (name) => name.startsWith(es.admin.bounty.toggle) });
const ownerOnly = (l: 'es' | 'en' = 'es') => screen.queryByText((l === 'es' ? es : en).admin.drawer.pricesOwnerOnly);

describe('«Precios» del panel · criterio 1: abierta para la cuenta del dueño', () => {
  it('dueño con la sesión ya guardada ⇒ abierta, con «Compra» y el interruptor de bounty', async () => {
    setStoredUser(user('super_admin'));
    renderDrawer();
    await screen.findByText(/Piezas \(0\)/);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(within(screen.getByRole('region', { name: es.admin.pricing.console.title })).getByText(es.admin.pricing.console.buyLong)).toBeInTheDocument();
    expect(bountySwitch()).toBeInTheDocument();
  });

  it('el rol llega DESPUÉS de montarse el panel ⇒ se abre sola', async () => {
    renderDrawer();
    await screen.findByText(/Piezas \(0\)/);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    act(() => setStoredUser(user('super_admin')));
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(bountySwitch()).toBeInTheDocument();
  });

  it('si la persona la abrió y la plegó a mano antes de llegar el rol, su toque manda', async () => {
    renderDrawer();
    await screen.findByText(/Piezas \(0\)/);
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    act(() => setStoredUser(user('super_admin')));
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('el dueño la pliega a mano y un cambio posterior de la sesión no la reabre', async () => {
    setStoredUser(user('super_admin'));
    renderDrawer();
    await screen.findByText(/Piezas \(0\)/);
    fireEvent.click(toggle());
    act(() => setStoredUser(user('vault_operator')));
    act(() => setStoredUser(user('super_admin')));
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('si la persona la abrió a mano, un rol que llega tarde no la cierra', async () => {
    renderDrawer();
    await screen.findByText(/Piezas \(0\)/);
    fireEvent.click(toggle());
    act(() => setStoredUser(user('vault_operator')));
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('«Precios» del panel · criterio 2: plegada se reconoce como algo que se abre', () => {
  it('todo el renglón es el botón, mide al menos 44 px y lleva un indicador que cambia al abrir', async () => {
    setStoredUser(user('vault_operator'));
    renderDrawer();
    await screen.findByText(/Piezas \(0\)/);
    const button = toggle();
    expect(button).toHaveAccessibleName(/Precios/);
    expect(button).toHaveClass('w-full', 'min-h-11');
    const indicator = screen.getByTestId('prices-indicator');
    expect(button).toContainElement(indicator);
    expect(indicator).toHaveAttribute('aria-hidden', 'true');
    const closed = indicator.innerHTML;
    fireEvent.click(button);
    expect(screen.getByTestId('prices-indicator').innerHTML).not.toBe(closed);
  });
});

describe('«Precios» del panel · criterio 3: la línea para quien no es el dueño', () => {
  it.each(['es', 'en'] as const)('operador (%s): plegada y, al abrir, se le dice; sigue sin poder editar', async (l) => {
    setStoredUser(user('vault_operator'));
    renderDrawer({}, l);
    await screen.findByRole('heading', { name: /^(Precios|Prices)$/ });
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(ownerOnly(l)).toBeNull();
    fireEvent.click(toggle());
    expect(ownerOnly(l)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
    // Lo que la cuenta puede hacer no cambia: la consola se lee, sin campos de precio ni «Guardar».
    const m = (l === 'es' ? es : en).admin.pricing.console;
    const console_ = within(screen.getByRole('region', { name: m.title }));
    expect(console_.getByText(m.buyLong)).toBeInTheDocument();
    expect(console_.queryByRole('textbox')).toBeNull();
    expect(console_.queryByRole('button', { name: m.save })).toBeNull();
  });

  it('gradeada: el operador ve la misma línea', async () => {
    setStoredUser(user('vault_operator'));
    renderDrawer({ productType: 'graded', gradeInfo: { gradingCompany: 'PSA', gradeValue: '10' } });
    await screen.findByText(/Piezas \(0\)/);
    fireEvent.click(toggle());
    expect(ownerOnly()).toBeInTheDocument();
  });

  it('al dueño NO se le muestra', async () => {
    setStoredUser(user('super_admin'));
    renderDrawer();
    await screen.findByText(/Piezas \(0\)/);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(ownerOnly()).toBeNull();
  });

  it('el sellado sigue sin sección «Precios» ni línea', async () => {
    setStoredUser(user('vault_operator'));
    renderDrawer({ productType: 'sealed', sealedSubtype: 'box', sealedCondition: 'mint' });
    await screen.findByText(/Piezas \(0\)/);
    expect(screen.queryByRole('heading', { name: 'Precios' })).toBeNull();
    expect(ownerOnly()).toBeNull();
  });
});
