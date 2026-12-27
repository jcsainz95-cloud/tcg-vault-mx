import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { mockInventory } from '@/lib/mock/fixtures';
import type { AdminInventoryItemDetailDTO, VaultLocationDTO } from '@/types/contract';
import es from '../../../../../../messages/es.json';
import en from '../../../../../../messages/en.json';
import { AddGradedModal } from './AddGradedModal';
import { VariantDrawer } from './VariantDrawer';

/**
 * ⭐ **Ubicación opcional en el alta: lo que se ve es lo que se envía** (gate QA sobre 2c516314, IMPORTANTE;
 * `API_CONTRACT §M1-SU`, HECHOS 2026-10-07 «La ubicación (cajón) NO es requisito para publicar, por ahora»).
 * Antes, el `Select` de ubicación de `AddItemModal` no tenía opción vacía: el navegador mostraba el PRIMER cajón
 * mientras el estado seguía en `''`, y la pieza se creaba con `locationId` ausente ⇒ el operador creía haberla
 * guardado en un cajón que no se envió. Ahora el selector arranca en «Sin ubicación» y envía lo que muestra.
 *
 * Y (QA, MENOR): `VariantDrawer` no pasaba `locationsReady` a la ficha ⇒ con la lista aún sin llegar, la ficha
 * decía «no hay ubicaciones» sin saberlo (`ItemDetailModal` asume `true` por defecto).
 */

const roleState = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: roleState.role, setRole: () => {}, isSuperAdmin: roleState.role === 'super_admin', canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/admin/m1',
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  vi.restoreAllMocks();
  roleState.role = 'super_admin';
});

const LOC_A = { id: 'loc-a', label: 'E2E-F01-S01', zone: 'platform_stock', isActive: true } as VaultLocationDTO;
const LOC_B = { id: 'loc-b', label: 'E2E-F01-S02', zone: 'platform_stock', isActive: true } as VaultLocationDTO;

/** Lo que el `<select>` MUESTRA: la opción seleccionada (el navegador pinta la primera si ninguna casa). */
const shown = (select: HTMLSelectElement) => select.options[select.selectedIndex]?.textContent;

// §ALTA-LOTE: la ventana `AddItemModal` se retiró. El lote se mide en `alta/AltaRevisar.test.tsx` («ubicación opcional»);
// aquí queda la otra alta que ahora ofrece cajón: «Agregar gradeada».
describe('Ubicación opcional · AddGradedModal: el selector muestra lo que se envía', () => {
  async function openGraded() {
    vi.spyOn(api, 'getLocations').mockResolvedValue([LOC_A, LOC_B]);
    const spy = vi.spyOn(api, 'createInventoryItem').mockResolvedValue({ id: 'n1', folio: 'INV-1', status: 'in_stock', acquisitionCostCents: 0 });
    renderWithProviders(<AddGradedModal open card={{ id: 'c-fake-1', name: 'Fake Card 1' }} onClose={() => {}} />, 'es');
    const dialog = await screen.findByRole('dialog', { name: 'Agregar gradeada' });
    const select = within(dialog).getByRole('combobox', { name: es.admin.m1.location }) as HTMLSelectElement;
    await within(select).findByRole('option', { name: LOC_A.label });
    fireEvent.change(within(dialog).getByLabelText('Número de certificado'), { target: { value: '12345678' } });
    fireEvent.change(within(dialog).getByLabelText('Costo TOTAL de la factura, IVA incluido (MXN)'), { target: { value: '1500' } });
    return { dialog, select, spy };
  }

  it('sin elegir: se ve «Sin ubicación» y la pieza viaja SIN `locationId`', async () => {
    const { dialog, select, spy } = await openGraded();
    expect(shown(select)).toBe(es.admin.m1.locationNone);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dar de alta al inventario' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0][0].locationId).toBeUndefined();
  });

  it('eligiendo un cajón: se ve ese cajón y se envía su id', async () => {
    const { dialog, select, spy } = await openGraded();
    fireEvent.change(select, { target: { value: LOC_B.id } });
    expect(shown(select)).toBe(LOC_B.label);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dar de alta al inventario' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0][0].locationId).toBe(LOC_B.id);
  });

  it('paridad: `admin.m1.locationNone` existe en es y en', () => {
    expect(es.admin.m1.locationNone).toBe('Sin ubicación');
    expect((en.admin.m1 as Record<string, unknown>).locationNone).toBe('No location');
  });
});

describe('Ubicación opcional · VariantDrawer pasa `locationsReady` a la ficha', () => {
  function detail(): AdminInventoryItemDetailDTO {
    return { ...mockInventory[0], status: 'in_stock', ownerType: 'platform', location: undefined, movements: [], sealedProductId: null } as AdminInventoryItemDetailDTO;
  }
  async function openFicha(props: Partial<React.ComponentProps<typeof VariantDrawer>>) {
    vi.spyOn(api, 'getAdminInventoryItem').mockResolvedValue(detail());
    renderWithProviders(
      <VariantDrawer cardId="c-charizard" cardName="Charizard" cardNumber="4" finish="normal" productType="raw" onClose={() => {}} {...props} />,
      'es',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Ver detalle de INV-000201' }));
    const dialog = await screen.findByRole('dialog', { name: 'Detalle de pieza' });
    await within(dialog).findByRole('heading', { name: /Mover de ubicación/ });
    return dialog;
  }

  it('lista sin resolver ⇒ ⛔ «no hay ubicaciones»', async () => {
    const dialog = await openFicha({ locations: [], locationsReady: false });
    expect(within(dialog).queryByTestId('move-no-target')).toBeNull();
  });

  it('sin `locations` (nadie las cargó) ⇒ tampoco afirma que no hay', async () => {
    const dialog = await openFicha({});
    expect(within(dialog).queryByTestId('move-no-target')).toBeNull();
  });

  it('lista resuelta y vacía ⇒ sí dice «no hay» (`noTargets`)', async () => {
    const dialog = await openFicha({ locations: [], locationsReady: true });
    expect(within(dialog).getByTestId('move-no-target')).toHaveTextContent(es.admin.m1.move.noTargets);
  });
});
