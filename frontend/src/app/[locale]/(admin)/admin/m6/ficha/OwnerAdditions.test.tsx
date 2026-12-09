import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import * as cf from '@/lib/api/customer-file';
import es from '../../../../../../../messages/es.json';
import en from '../../../../../../../messages/en.json';
import { looksLikeFolio, folioInventoryHref, folioOf } from '@/lib/folio-hint';
import { normalizeMxPhone, normalizePhoneInput, shouldShowPhoneError } from '@/lib/phone';
import { validateFirstLast } from '@/lib/person-name/validate';
import { ApiClientError } from '@/lib/api-client';
import { lineCardFacts, inventorySearchHref, paidUnassignedLines } from '@/lib/api/vault-unassigned';
import { M6View } from '../M6View';
import { FolioHint } from '@/components/domain/FolioHint';
import { NameField } from './NameField';
import { PaidUnassignedBlock } from '../../vaults/[userId]/PaidUnassignedBlock';
import { PhysicalInventoryPanel } from '../../vaults/[userId]/PhysicalInventoryPanel';
import { M3OrderDetailView } from '../../m3/[orderId]/M3OrderDetailView';

/** Peticiones del dueño 2026-11-26 (producción tras #158). */

const role = vi.hoisted(() => ({ superAdmin: true }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: role.superAdmin ? 'super_admin' : 'vault_operator', setRole: () => {}, isSuperAdmin: role.superAdmin, canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/admin/m6',
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  vi.restoreAllMocks();
  role.superAdmin = true;
});

describe('folio en un buscador de carta', () => {
  it('reconoce INV-001306 / inv 1306; no reconoce nombres ni números sueltos', () => {
    for (const ok of ['INV-001306', ' inv 1306 ', 'inv001306']) expect(looksLikeFolio(ok)).toBe(true);
    for (const no of ['', 'pikachu', '078', 'PRE 078', 'INV']) expect(looksLikeFolio(no)).toBe(false);
    expect(folioOf('inv 1306')).toBe('INV-1306');
    expect(folioInventoryHref('INV-001306')).toBe('/admin/m1?folio=INV-001306');
  });
  it('FolioHint: con folio dice dónde buscar y enlaza; con otra cosa no pinta nada', () => {
    const first = renderWithProviders(<FolioHint query="INV-001306" />, 'es');
    expect(screen.getByTestId('folio-hint')).toHaveTextContent('Para buscar una pieza por su folio usa «Buscar por folio».');
    expect(screen.getByRole('link', { name: 'Abrir INV-001306 en Inventario' })).toHaveAttribute('href', '/admin/m1?folio=INV-001306');
    first.unmount();
    renderWithProviders(<FolioHint query="pikachu" />, 'es');
    expect(screen.queryByTestId('folio-hint')).toBeNull();
    expect(en.admin.folioHint.text).toContain('Search by folio');
  });
});

describe('ficha 360: nombre editable y pedidos enlazados', () => {
  it('NA-10 · NameField: pendiente ⇒ «Pendiente: el cliente lo completará al entrar»; super_admin edita Nombre y Apellidos y guarda la pareja', async () => {
    const save = vi
      .spyOn(cf, 'updateAdminUserName')
      .mockResolvedValue({ id: 'u1', name: 'Ana Ruiz', firstName: 'Ana', lastName: 'Ruiz' });
    const onSaved = vi.fn();
    renderWithProviders(<NameField userId="u1" name="jcsainz95" firstName={null} lastName={null} canEdit onSaved={onSaved} />, 'es');
    expect(screen.getByTestId('name-pending')).toHaveTextContent('Pendiente: el cliente lo completará al entrar');
    fireEvent.click(screen.getByRole('button', { name: 'Editar nombre y apellidos' }));
    const first = screen.getByLabelText('Nombre');
    const last = screen.getByLabelText('Apellidos');
    fireEvent.change(first, { target: { value: 'A' } });
    fireEvent.blur(first);
    expect(screen.getByText('Escribe tu nombre completo, no solo una letra')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    fireEvent.change(last, { target: { value: 'Ruiz2' } });
    fireEvent.blur(last);
    expect(screen.getByText('Solo letras, sin números, @ ni _')).toBeInTheDocument();
    fireEvent.change(first, { target: { value: '  Ana ' } });
    fireEvent.change(last, { target: { value: 'Ruiz' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('u1', { firstName: 'Ana', lastName: 'Ruiz' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });
  it('M-2 · NameField: `nameRequired` del servidor manda sobre las casillas (true ⇒ Pendiente aunque haya texto; false ⇒ no)', () => {
    const { unmount } = renderWithProviders(
      <NameField userId="u1" name="Ana" firstName="Ana" lastName="Ruiz" nameRequired canEdit onSaved={() => {}} />,
      'es',
    );
    expect(screen.getByTestId('name-pending')).toBeInTheDocument();
    unmount();
    renderWithProviders(
      <NameField userId="u1" name="Ana" firstName={null} lastName={null} nameRequired={false} canEdit onSaved={() => {}} />,
      'es',
    );
    expect(screen.queryByTestId('name-pending')).toBeNull();
  });

  it('NA-10 · NameField: el motivo del servidor se pinta bajo su casilla; operador (canEdit=false) solo ve, sin botones', async () => {
    vi.spyOn(cf, 'updateAdminUserName').mockRejectedValue(
      new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'x', details: { field: 'lastName', reason: 'not_a_name' } }),
    );
    const { unmount } = renderWithProviders(<NameField userId="u1" name="Ana Ruiz" firstName="Ana" lastName="Ruiz" canEdit onSaved={() => {}} />, 'es');
    expect(screen.getByText('Ruiz')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Editar nombre y apellidos' }));
    fireEvent.change(screen.getByLabelText('Apellidos'), { target: { value: 'Fernández' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Escribe tu apellido real')).toBeInTheDocument();
    unmount();
    renderWithProviders(<NameField userId="u1" name="Ana Ruiz" firstName="Ana" lastName="Ruiz" canEdit={false} onSaved={() => {}} />, 'es');
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('la ficha: cada pedido enlaza a /admin/m3/<id> y «1 pedido pagado» va en singular', async () => {
    renderWithProviders(<M6View />, 'es');
    fireEvent.click((await screen.findAllByRole('button', { name: 'Ver ficha' }))[0]);
    const dialog = await screen.findByRole('dialog', { name: /Ficha 360/ });
    const links = await within(dialog).findAllByTestId(/^ficha-order-link-/);
    expect(links.length).toBeGreaterThan(0);
    for (const a of links) expect(a.getAttribute('href')).toMatch(/^\/admin\/m3\/.+/);
    expect(es.admin.m6.ficha.purchasesSubNone.includes('plural')).toBe(true);
  });
});

describe('detalle de pedido: datos de la carta y «Buscar en inventario»', () => {
  it('mapeo: set + clave, número, condición, folio ORIGINAL; sin datos ⇒ nada inventado', () => {
    expect(lineCardFacts({ card: { name: 'Pikachu', setName: 'Base Set', setPtcgoCode: 'BS', number: '58', rawCondition: 'NM', imageSmallUrl: 'u' }, folio: 'INV-2', replacedFolio: 'INV-1' })).toEqual({
      name: 'Pikachu', setName: 'Base Set', setCode: 'BS', number: '58', condition: 'NM', finish: null, folio: 'INV-1', imageUrl: 'u', isSealed: false, sealedSubtype: null,
    });
    expect(lineCardFacts({})).toEqual({ name: null, setName: null, setCode: null, number: null, condition: null, finish: null, folio: null, imageUrl: null, isSealed: false, sealedSubtype: null });
    // Forma del backend: `setKey`/`imageUrl`/`finish` al nivel del ítem.
    expect(lineCardFacts({ card: { name: 'X' }, setKey: 'PRE', imageUrl: 'big', finish: 'holofoil' })).toMatchObject({ setCode: 'PRE', imageUrl: 'big', finish: 'holofoil' });
    expect(inventorySearchHref({ name: 'Mr. Mime' })).toBe('/admin/m1?addQ=Mr.%20Mime');
    expect(inventorySearchHref({ name: 'Umbreon ex', setCode: 'PRE', number: '161' })).toBe('/admin/m1?addQ=PRE%20161');
    expect(inventorySearchHref({ name: null })).toBeNull();
  });
  it('la línea «Requiere atención» muestra set, número y folio y enlaza a M1; la asignada no enlaza', async () => {
    const base = await api.getAdminOrder('ord-9001');
    const card = { name: 'Blastoise', setName: 'Base Set', setPtcgoCode: 'BS', number: '2', rawCondition: 'NM', imageSmallUrl: null } as never;
    vi.spyOn(api, 'getAdminOrder').mockResolvedValue({
      ...base,
      status: 'settled',
      fulfillmentMode: 'vault',
      items: [
        { ...base.items![0]!, inventoryItemId: 'a1', card, folio: 'INV-1', fulfillmentState: 'assigned' },
        { ...base.items![0]!, inventoryItemId: 'a2', card, folio: 'INV-2', finish: 'reverse_holo', fulfillmentState: 'needs_attention', fulfillmentFailedAt: '2026-11-25T00:00:00Z', fulfillmentFailedReason: 'no_equivalent_copy' },
      ],
    });
    renderWithProviders(<M3OrderDetailView orderId="ord-9001" />, 'es');
    expect(await screen.findByTestId('m3-item-facts-a2')).toHaveTextContent('Base Set (BS) · #2 · NM · Reverse Holo · INV-2');
    expect(screen.getByTestId('m3-item-facts-a2').textContent).not.toMatch(/reverse_holo/);
    expect(screen.getByTestId('m3-item-search-inventory-a2')).toHaveAttribute('href', '/admin/m1?addQ=BS%202');
    expect(screen.queryByTestId('m3-item-search-inventory-a1')).toBeNull();
  });
});

describe('qa: celular, nombre y folio', () => {
  it('el celular acepta 044/045/01/+52 1 como el servidor y no recorta a ciegas', () => {
    for (const ok of ['044 55 1234 5678', '045-55-1234-5678', '01 55 1234 5678', '+52 1 55 1234 5678', '5215512345678']) expect(normalizeMxPhone(ok), ok).toBe('5512345678');
    expect(normalizePhoneInput('04455 1234 5678')).toBe('5512345678');
    expect(normalizePhoneInput('044551')).toBe('044551'); // mientras teclea el prefijo no se corta
    expect(shouldShowPhoneError('0000000000', false)).toBe(true);
    expect(shouldShowPhoneError('55', false)).toBe(false);
    expect(shouldShowPhoneError('55', true)).toBe(true);
    expect(shouldShowPhoneError('5512345678', true)).toBe(false);
    expect(shouldShowPhoneError('', true)).toBe(false);
  });
  it('el nombre: la validación de la ficha es la de §2 (rechaza < y >, mínimo 2)', () => {
    expect(validateFirstLast({ firstName: 'A', lastName: 'Ruiz' }).ok).toBe(false);
    expect(validateFirstLast({ firstName: 'Ana <b>', lastName: 'Ruiz' }).errors.firstName).toBe('bad_chars');
    expect(validateFirstLast({ firstName: '  Ana ', lastName: ' Ruiz  ' }).value).toEqual({ firstName: 'Ana', lastName: 'Ruiz' });
  });
  it('folio: 404 ⇒ «No existe ese folio.», 400 ⇒ «Escribe un folio como INV-000123»; pieza de cliente ⇒ detalle de solo lectura', async () => {
    const { M1View } = await import('../../m1/M1View');
    renderWithProviders(<M1View />, 'es');
    const box = await screen.findByLabelText('Buscar por folio');
    fireEvent.change(box, { target: { value: 'INV-999999' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(await screen.findByTestId('folio-search-error')).toHaveTextContent('No existe ese folio.');
    fireEvent.change(box, { target: { value: 'hola' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('folio-search-error')).toHaveTextContent('Escribe un folio como INV-000123'));
    fireEvent.change(box, { target: { value: 'inv-001306' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    const dlg = await screen.findByTestId('piece-by-folio');
    expect(dlg).toHaveTextContent('Umbreon ex');
    expect(dlg).toHaveTextContent('Prismatic Evolutions (PRE)');
    expect(dlg).toHaveTextContent('#161');
    expect(dlg).toHaveTextContent('Reverse Holo');
    expect(dlg).not.toHaveTextContent('reverse_holo');
    expect(dlg).toHaveTextContent('De un cliente');
    expect(dlg).toHaveTextContent('C-04');
    expect(within(dlg).queryByRole('button', { name: /guardar|eliminar|editar/i })).toBeNull();
  });
});

describe('«Qué debe haber»: pagadas sin asignar', () => {
  const raw = { orderItemId: 'oi1', orderId: 'ord-9', orderNumber: 'TCG-9', folio: 'INV-9', state: 'needs_attention' as const, fulfillmentFailedReason: 'no_equivalent_copy', card: { name: 'Charizard', setName: 'Base Set', setKey: 'base1', setCode: 'BS', number: '4', rawCondition: 'NM' }, finish: null, imageUrl: null };
  const line = paidUnassignedLines({ unassignedLines: [raw] })[0]!;
  it('cada línea: nombre, set y clave, número, condición, folio, pedido enlazado y motivo llano', () => {
    renderWithProviders(<PaidUnassignedBlock lines={[line]} />, 'es');
    const row = screen.getByTestId('paid-unassigned-oi1');
    expect(screen.getByText('Pagadas sin asignar (1)')).toBeInTheDocument();
    expect(row).toHaveTextContent('Charizard');
    // §BOVEDA-DETALLE: número y colección con código en su propio bloque; condición y folio debajo.
    expect(within(row).getByTestId('paid-unassigned-oi1-number')).toHaveTextContent('4');
    expect(within(row).getByTestId('paid-unassigned-oi1-collection')).toHaveTextContent('Base Set (BS)');
    expect(row).toHaveTextContent('NM · INV-9');
    expect(row).toHaveTextContent('Requiere atención: no hay otra copia igual disponible');
    expect(within(row).getByRole('link', { name: 'Ver pedido TCG-9' })).toHaveAttribute('href', '/admin/m3/ord-9');
  });
  it.each([['null', null], ['en blanco', '   '], ['ausente', undefined]])('card.setCode %s ⇒ sin código ni setKey en la fila', (_n, setCode) => {
    const card: Record<string, unknown> = { name: 'Charizard', setName: 'Base Set', setKey: 'base1', number: '4', rawCondition: 'NM' };
    if (setCode !== undefined) card.setCode = setCode;
    const l = paidUnassignedLines({ unassignedLines: [{ ...raw, card }] })[0]!;
    renderWithProviders(<PaidUnassignedBlock lines={[l]} />, 'es');
    const row = screen.getByTestId('paid-unassigned-oi1');
    expect(within(row).getByTestId('paid-unassigned-oi1-collection').textContent).toBe('Base Set');
    expect(within(row).getByTestId('paid-unassigned-oi1-number').textContent).toBe('4');
    expect(row).toHaveTextContent('NM · INV-9');
    expect(row).not.toHaveTextContent('base1');
    expect(row).not.toHaveTextContent('(');
  });
  it('vacío o ausente ⇒ nada', () => {
    const { container } = renderWithProviders(<PaidUnassignedBlock lines={[]} />, 'es');
    expect(container.firstChild).toBeNull();
    expect(paidUnassignedLines(undefined)).toEqual([]);
    expect(paidUnassignedLines({ unassignedLines: [raw] })).toEqual([expect.objectContaining({ orderItemId: 'oi1', reason: 'no_equivalent_copy', folio: 'INV-9' })]);
  });
  it('el resumen dice «1 pagada sin asignar» (también sin piezas a su nombre) y el bloque aparece', async () => {
    const res = await api.getAdminVaultPhysicalInventory('u-777');
    vi.spyOn(api, 'getAdminVaultPhysicalInventory').mockResolvedValue({ ...res, items: [], unassignedLines: [raw] });
    renderWithProviders(<PhysicalInventoryPanel userId="u-777" />, 'es');
    expect(await screen.findByTestId('physical-paid-unassigned-count')).toHaveTextContent('1 pagada sin asignar');
    expect(screen.getByTestId('paid-unassigned-block')).toBeInTheDocument();
  });
  it('sin `unassignedLines` (servidor anterior) no cambia nada', async () => {
    const res = await api.getAdminVaultPhysicalInventory('u-778');
    vi.spyOn(api, 'getAdminVaultPhysicalInventory').mockResolvedValue({ ...res, unassignedLines: undefined });
    renderWithProviders(<PhysicalInventoryPanel userId="u-778" />, 'es');
    await screen.findByTestId('physical-inventory');
    expect(screen.queryByTestId('physical-paid-unassigned-count')).toBeNull();
  });
});
