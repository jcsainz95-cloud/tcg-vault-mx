import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { M4View } from './M4View';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import type {
  PreparationOrderDTO,
  ShipPreparationItemDTO,
  ShipPreparationOrderDTO,
  ShipPreparationStateDTO,
  VaultPreparationOrderDTO,
} from '@/types/contract';
// Los catálogos se leen directos para el candado de §35.6a-f (la versalita la pone el CSS, no la
// cadena): medir el texto RENDERIZADO no distinguiría una cosa de la otra, porque `uppercase` las
// pinta igual.
import esMessages from '../../../../../../messages/es.json';
import enMessages from '../../../../../../messages/en.json';

// «Ver ficha» → M6 usa Link de next-intl con href de objeto; en jsdom se aplana a <a href>.
vi.mock('@/i18n/navigation', () => ({
  Link: ({
    href,
    children,
    ...props
  }: {
    href: string | { pathname: string; query?: Record<string, string> };
    children: React.ReactNode;
  }) => {
    const flat =
      typeof href === 'string'
        ? href
        : `${href.pathname}${href.query ? `?${new URLSearchParams(href.query).toString()}` : ''}`;
    return (
      <a href={flat} {...props}>
        {children}
      </a>
    );
  },
}));

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('M4View · Retiros / envíos (cola admin)', () => {
  it('lista la COLA ADMIN de envíos de clientes (GET /admin/shipments), no los propios', async () => {
    const spy = vi.spyOn(api, 'getAdminShipments');
    const ownSpy = vi.spyOn(api, 'getShipments');
    renderWithProviders(<M4View initialTab="envios" />, 'es');

    // Los tres envíos de clientes del fixture admin. v4.20 (§43.19.7): la fila dice «Envío ENV-…», no el uuid ⇒ por testid.
    expect(await screen.findByTestId('shipment-row-shp-7001')).toBeInTheDocument();
    expect(screen.getByTestId('shipment-row-shp-7002')).toBeInTheDocument();
    expect(screen.getByTestId('shipment-row-shp-7003')).toBeInTheDocument();
    expect(spy).toHaveBeenCalled();
    // La vista admin NO consume los envíos del propio admin.
    expect(ownSpy).not.toHaveBeenCalled();
  });

  it('filtra por estado re-consultando con ?status=', async () => {
    const spy = vi.spyOn(api, 'getAdminShipments');
    renderWithProviders(<M4View initialTab="envios" />, 'es');
    await screen.findByTestId('shipment-row-shp-7001');

    fireEvent.change(screen.getByLabelText('Filtrar por estado'), { target: { value: 'picking' } });

    await waitFor(() => expect(spy).toHaveBeenCalledWith({ status: 'picking' }));
    expect(await screen.findByTestId('shipment-row-shp-7002')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('shipment-row-shp-7001')).not.toBeInTheDocument());
  });

  it('monta «Pedidos por preparar» (GET /admin/shipments/picking-list) y ya NO la lista plana de piezas', async () => {
    const spy = vi.spyOn(api, 'getAdminPreparationQueue');
    renderWithProviders(<M4View />, 'es');

    // v1.80 (§37.16, criterio 215): «por preparar», y la cola de envíos es OTRA pestaña.
    expect(await screen.findByRole('heading', { name: 'Pedidos por preparar', level: 2 })).toBeInTheDocument();
    expect(screen.queryByText('Pedidos a preparar')).not.toBeInTheDocument();
    // Sin `?destination` la cola trae las DOS cubetas (CA #8).
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ destination: undefined }));
    // El renombrado es de cara al operador: la palabra «picking» no se le enseña.
    expect(screen.queryByText(/picking/i)).not.toBeInTheDocument();
  });

  it('captura de guía: envía carrier + tracking y confirma con el id del envío', async () => {
    const trackSpy = vi.spyOn(api, 'saveShipmentTracking').mockResolvedValue({
      id: 'shp-7002',
      status: 'guia',
      carrier: 'DHL',
      trackingNumber: 'MX123',
      createdAt: '2026-08-13T09:30:00Z',
      items: [],
    });
    renderWithProviders(<M4View initialTab="envios" />, 'es');
    await screen.findByTestId('shipment-row-shp-7002');

    // shp-7002 (picking) admite captura de guía (el 409 «sin preparar» lo decide el servidor, §37.6).
    const row = screen.getByTestId('shipment-row-shp-7002');
    fireEvent.click(within(row).getByRole('button', { name: 'Capturar guía' }));

    const dialog = await screen.findByRole('dialog', { name: 'Captura de guía' });
    // §43.1: la ventana lee el envío al abrir (GET /admin/shipments/:id) y, con Skydropx apagado (seed),
    // pinta el formulario de hoy cuando la lectura vuelve — de ahí el `findBy`.
    fireEvent.change(await within(dialog).findByLabelText('Paquetería'), { target: { value: 'DHL' } });
    fireEvent.change(within(dialog).getByLabelText('Número de guía'), { target: { value: 'MX123' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar guía' }));

    await waitFor(() =>
      expect(trackSpy).toHaveBeenCalledWith('shp-7002', { carrier: 'DHL', trackingNumber: 'MX123' }),
    );
    // v1.80 (§37.16 `guide.saved`): confirma con el ref y dice que sale de la lista. v4.20 (§43.19.7): un retiro se
    // nombra por su folio (`ENV-…`), ⛔ ya no por el uuid.
    expect(await screen.findByText(/^Guía guardada para ENV-\d{6}\. Sale de la lista\.$/)).toBeInTheDocument();
    expect(screen.queryByText('Guía guardada para shp-7002. Sale de la lista.')).not.toBeInTheDocument();
  });
});

describe('M4View · cambio de estado manual (F4)', () => {
  it('shp-7001 (enviado) ofrece "Marcar entregado" → PATCH status enviado→entregado', async () => {
    const spy = vi
      .spyOn(api, 'updateAdminShipmentStatus')
      .mockResolvedValue({ id: 'shp-7001', status: 'entregado' });
    renderWithProviders(<M4View initialTab="envios" />, 'es');
    await screen.findByTestId('shipment-row-shp-7001');

    fireEvent.click(screen.getByRole('button', { name: 'Marcar entregado' }));
    // v1.80 (§37.6, S9) + hueco 15 (arreglos-operador): entregado es irreversible desde esta pantalla ⇒
    // confirmación con el ref.
    const dialog = await screen.findByRole('dialog', { name: /¿Marcar .* como entregado\?/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Marcar entregado' }));

    await waitFor(() => expect(spy).toHaveBeenCalledWith('shp-7001', 'entregado'));
    expect(await screen.findByText('Estado actualizado (shp-7001).')).toBeInTheDocument();
  });

  it('cancelar pide confirmación y hace PATCH status →cancelado', async () => {
    const spy = vi
      .spyOn(api, 'updateAdminShipmentStatus')
      .mockResolvedValue({ id: 'shp-7003', status: 'cancelado' });
    renderWithProviders(<M4View initialTab="envios" />, 'es');
    await screen.findByTestId('shipment-row-shp-7003');

    // v1.80 (§37.6): «Cancelar» SOLO en `solicitado` (shp-7003); un envío pagado no se cancela a mano.
    const cancelButtons = screen.getAllByRole('button', { name: 'Cancelar' });
    expect(cancelButtons).toHaveLength(1);
    fireEvent.click(cancelButtons[0]); // shp-7003

    const dialog = await screen.findByRole('dialog', { name: /¿Cancelar la solicitud .*\?/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar solicitud' }));

    await waitFor(() => expect(spy).toHaveBeenCalledWith('shp-7003', 'cancelado'));
  });

  it('no ofrece transiciones manuales en un envío entregado (terminal)', async () => {
    const spy = vi.spyOn(api, 'updateAdminShipmentStatus');
    // Fuerza la cola a un único envío entregado (terminal).
    vi.spyOn(api, 'getAdminShipments').mockResolvedValue({
      data: [
        {
          id: 'shp-done',
          userId: 'u-1',
          status: 'entregado',
          carrier: 'Estafeta',
          trackingNumber: '111',
          requestedAt: '2026-08-10T10:00:00Z',
          items: [{ inventoryItemId: 'inv-1' }],
        },
      ],
      page: 1,
      pageSize: 20,
      total: 1,
    });
    renderWithProviders(<M4View initialTab="envios" />, 'es');
    await screen.findByText('shp-done');

    expect(screen.queryByRole('button', { name: 'Marcar entregado' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });
});

/**
 * §33.10d / D-CTA-6 (contrato §M4 v1.67): la fila pinta DESTINATARIO + dirección del
 * `addressSnapshot` y el bloque «Cliente», nunca el `userId` crudo. Sin destinatario (retiro
 * anterior a v1.67) lo dice en mono rojo — jamás sustituye con `User.name`.
 */
describe('M4View · destinatario y dirección (F9)', () => {
  const base = {
    status: 'picking' as const,
    carrier: null,
    trackingNumber: null,
    requestedAt: '2026-09-10T09:30:00Z',
    items: [{ inventoryItemId: 'inv-1001' }],
  };

  it('pinta «Para {nombre} · ciudad, estado · CP · Tel» del snapshot y «Cliente … Ver ficha», sin el userId', async () => {
    vi.spyOn(api, 'getAdminShipments').mockResolvedValue({
      data: [
        {
          id: 'shp-9001',
          userId: 'u-777',
          ...base,
          // Suelto deprecado (v1.67.1) + snapshot canónico con el MISMO valor (invariante del contrato).
          recipientName: 'Misty Waterflower',
          addressSnapshot: {
            recipientName: 'Misty Waterflower',
            line1: 'Calle Falsa 123',
            city: 'Guadalajara',
            state: 'JAL',
            postalCode: '44100',
            country: 'MX',
            phone: '3331234567',
          },
        } as never,
      ],
      page: 1,
      pageSize: 20,
      total: 1,
    });
    renderWithProviders(<M4View initialTab="envios" />, 'es');

    const parties = await screen.findByTestId('shipment-parties-shp-9001');
    expect(parties).toHaveTextContent('Para Misty Waterflower · Guadalajara, JAL · CP 44100 · Tel 3331234567');
    // S3-ENVIO-DIR: la calle/número del destino SÍ se pinta (el operador no puede enviar sin verla).
    // Hueco 12: el rótulo es «Dirección» ⇒ ya no «Calle Calle Falsa 123».
    expect(parties).toHaveTextContent('Dirección Calle Falsa 123');
    expect(parties).not.toHaveTextContent('Calle Calle');
    // Sin `customer` en el DTO: «—» (nunca omitido en silencio), y el enlace a la ficha por id.
    expect(parties).toHaveTextContent('Cliente — · —');
    // Hueco 7: el operador (rol por defecto del contexto, no súper) va a la bóveda del cliente, no a M6.
    expect(within(parties).getByRole('link', { name: 'Ver bóveda' })).toHaveAttribute(
      'href',
      '/admin/vaults/u-777',
    );
    expect(within(parties).queryByRole('link', { name: 'Ver ficha' })).not.toBeInTheDocument();
    expect(screen.queryByText('u-777')).not.toBeInTheDocument();
    expect(parties).not.toHaveTextContent('Sin destinatario registrado');
  });

  it('v1.67.1 (D-CTA-9): el destinatario sale del SNAPSHOT aunque el suelto deprecado no venga; y si SOLO viene el suelto (legado), se tolera', async () => {
    vi.spyOn(api, 'getAdminShipments').mockResolvedValue({
      data: [
        {
          id: 'shp-9003',
          userId: 'u-779',
          ...base,
          addressSnapshot: { recipientName: 'Brock Harrison', line1: 'x', city: 'Pewter', state: 'KAN', postalCode: '10000', country: 'MX', phone: '5550000001' },
        },
        {
          id: 'shp-9004',
          userId: 'u-780',
          ...base,
          // Fila legado: solo la proyección suelta (sin snapshot). Se tolera, después del snapshot.
          recipientName: 'Erika Celadon',
          addressSnapshot: null,
        },
        {
          id: 'shp-9005',
          userId: 'u-781',
          ...base,
          // Si ambos vienen, gana el snapshot (canónico), no el suelto.
          recipientName: 'VIEJO',
          addressSnapshot: { recipientName: 'Sabrina Saffron', line1: 'y', city: 'Saffron', state: 'KAN', postalCode: '10001', country: 'MX', phone: '5550000002' },
        },
      ],
      page: 1,
      pageSize: 20,
      total: 3,
    });
    renderWithProviders(<M4View initialTab="envios" />, 'es');
    expect(await screen.findByTestId('shipment-parties-shp-9003')).toHaveTextContent('Para Brock Harrison');
    expect(screen.getByTestId('shipment-parties-shp-9004')).toHaveTextContent('Para Erika Celadon');
    const both = screen.getByTestId('shipment-parties-shp-9005');
    expect(both).toHaveTextContent('Para Sabrina Saffron');
    expect(both).not.toHaveTextContent('VIEJO');
  });

  it('P-12 · sin destinatario en el snapshot: aviso en mono rojo SIN número de versión, resto igual, sin User.name', async () => {
    vi.spyOn(api, 'getAdminShipments').mockResolvedValue({
      data: [
        {
          id: 'shp-9002',
          userId: 'u-778',
          ...base,
          addressSnapshot: {
            line1: 'Av. Reforma 222',
            city: 'Ciudad de México',
            state: 'CDMX',
            postalCode: '06600',
            country: 'MX',
            phone: '5555123456',
          },
          // v1.80 (§M4-SHIP.10): `customer` es `CustomerRefDTO` (userId, fullName, email).
          customer: { userId: 'u-778', fullName: 'jcsainz95', email: 'jcsainz95@example.com' },
        } as never,
      ],
      page: 1,
      pageSize: 20,
      total: 1,
    });
    renderWithProviders(<M4View initialTab="envios" />, 'es');

    const parties = await screen.findByTestId('shipment-parties-shp-9002');
    /*
     * ⭐ **P-12 / §32.4c — un número de versión del contrato NO viaja en copy de operador.** Decía
     * «SIN DESTINATARIO (retiro anterior a v1.67)»: al operador «v1.67» no le dice nada, y el aviso
     * gastaba su mitad en un identificador técnico. Lo levantó **ux-ui contra su propia copy**.
     * La versalita la sigue poniendo el CSS (`uppercase`), ⛔ no la cadena.
     */
    const missing = within(parties).getByText('Sin destinatario registrado');
    expect(missing.className).toContain('text-accent');
    expect(missing.className).toContain('font-mono');
    expect(parties).toHaveTextContent('Ciudad de México, CDMX · CP 06600 · Tel 5555123456');
    // El nombre del cliente va en SU línea; nunca ocupa el lugar del destinatario.
    expect(parties).toHaveTextContent('Cliente jcsainz95 · jcsainz95@example.com');
    expect(parties).not.toHaveTextContent('Para jcsainz95');
    expect(screen.queryByText('u-778')).not.toBeInTheDocument();
  });

  it('sin snapshot ni destinatario (fixture actual): cada dato ausente es «—» y nunca el userId', async () => {
    renderWithProviders(<M4View initialTab="envios" />, 'es');
    const parties = await screen.findByTestId('shipment-parties-shp-7001');
    expect(parties).toHaveTextContent('Sin destinatario registrado');
    expect(parties).toHaveTextContent('—, — · CP — · Tel —');
    // S3-ENVIO-DIR: sin snapshot la calle también es «—», nunca omitida en silencio.
    expect(parties).toHaveTextContent('Dirección —');
    expect(screen.queryByText('u-777')).not.toBeInTheDocument();
  });

  it('S3-ENVIO-DIR: pinta calle+número, línea 2 y colonia (line1, line2, neighborhood) unidas', async () => {
    vi.spyOn(api, 'getAdminShipments').mockResolvedValue({
      data: [
        {
          id: 'shp-9010',
          userId: 'u-800',
          ...base,
          addressSnapshot: {
            recipientName: 'Ash Ketchum',
            line1: 'Av. Insurgentes Sur 1234',
            line2: 'Depto 5B',
            neighborhood: 'Del Valle',
            city: 'Ciudad de México',
            state: 'CDMX',
            postalCode: '03100',
            country: 'MX',
            phone: '5551239876',
          },
        } as never,
      ],
      page: 1,
      pageSize: 20,
      total: 1,
    });
    renderWithProviders(<M4View initialTab="envios" />, 'es');

    const parties = await screen.findByTestId('shipment-parties-shp-9010');
    expect(parties).toHaveTextContent('Dirección Av. Insurgentes Sur 1234, Depto 5B, Del Valle');
  });
});

/**
 * **«Pedidos a preparar»** — contrato **§M4-PREP** v1.78 · `PROJECT.md` §«Pedidos a preparar»
 * (aprobado 2026-09-15), criterios **CA #6, #8, #9, #11**.
 *
 * La cola deja de ser una lista PLANA de piezas ordenada por ubicación y pasa a ser **una tarjeta
 * por PEDIDO**. Lo que estos candados fijan es justo lo que el operador no puede permitirse leer
 * mal: de quién es el paquete, a dónde va, qué cartas lleva, dónde están y cuánto lleva esperando.
 */
describe('M4View · Pedidos a preparar (§M4-PREP)', () => {
  /** Pedido base; cada prueba sobrescribe lo suyo. */
  const order = (over: Partial<ShipPreparationOrderDTO> = {}): ShipPreparationOrderDTO => ({
    shipmentId: 'shp-a',
    orderId: 'ord-a',
    orderNumber: 'TCG-000999',
    destination: 'ship',
    requestedAt: '2026-09-01T10:00:00Z',
    kind: 'guest_direct_ship',
    customer: { userId: 'u-oak', email: 'samuel@example.com', lastName: 'Oak', fullName: 'Samuel Oak' },
    // v1.80 (§M4-SHIP.3): sello y conteos del servidor; se recomputan sobre `items` (o los de `over`).
    preparation: shipPrep(over.items ?? [item()]),
    // §M4-VAULT v1.79: `shipTo` es OBLIGATORIO en la rama 'ship' de la unión.
    shipTo: {
      recipientName: 'Samuel Oak',
      line1: 'Calle Laboratorio 1',
      city: 'Pueblo Paleta',
      state: 'KAN',
      postalCode: '00001',
      country: 'MX',
      phone: '5550000000',
    },
    items: [item()],
    ...over,
  });

  /** Pedido de BÓVEDA (§M4-VAULT.3): otra rama de la unión, sin `shipmentId` ni dirección. */
  const vaultOrder = (over: Partial<VaultPreparationOrderDTO> = {}): VaultPreparationOrderDTO => ({
    destination: 'vault',
    placementId: 'vp-a',
    orderId: 'ord-v',
    orderNumber: 'TCG-000888',
    requestedAt: '2026-09-01T10:00:00Z',
    customer: { userId: 'u-1', email: 'samuel@example.com', lastName: 'Oak', fullName: 'Samuel Oak' },
    suggestedLocation: { source: 'none' },
    preparation: { status: 'in_progress', total: 0, pending: 0, picked: 0, missing: 0, blocked: 0 },
    items: [],
    ...over,
  });

  /** Estado de preparación de ENVÍO (v1.80): conteos derivados de las marcas, cifra del servidor = 0. */
  const shipPrep = (items: ShipPreparationItemDTO[]): ShipPreparationStateDTO => ({
    status: 'in_progress',
    refundPreviewCents: 0,
    total: items.length,
    pending: items.filter((i) => i.prepStatus === 'pending' && i.availability.kind === 'available').length,
    picked: items.filter((i) => i.prepStatus === 'picked').length,
    missing: items.filter((i) => i.prepStatus === 'missing').length,
    blocked: items.filter((i) => i.availability.kind === 'blocked').length,
  });

  const item = (over: Partial<ShipPreparationItemDTO> = {}): ShipPreparationItemDTO => ({
    shipmentItemId: 'sit-a',
    prepStatus: 'pending',
    missingReason: null,
    prepMarkedBy: null,
    availability: { kind: 'available' },
    refund: { kind: 'refundable', amountCents: 50000 },
    inventoryItemId: 'inv-a',
    folio: 'INV-000900',
    quantity: 1,
    card: {
      name: 'Pikachu',
      setName: 'Base Set',
      finish: 'holofoil',
      conditionLabel: 'PSA 9',
      imageSmallUrl: 'https://images.pokemontcg.io/base1/58.png',
      ...(over.card ?? {}),
    },
    currentLocation: { kind: 'assigned', label: 'C01-F01-S01' },
    ...over,
  });

  function serve(orders: PreparationOrderDTO[]) {
    return vi
      .spyOn(api, 'getAdminPreparationQueue')
      .mockImplementation(async ({ destination } = {}) =>
        orders.filter((o) => !destination || o.destination === destination),
      );
  }

  it('AGRUPA por pedido: una tarjeta por pedido, con SUS cartas dentro (no una fila por pieza)', async () => {
    serve([
      order({ shipmentId: 'shp-a', items: [item({ shipmentItemId: 'sit-a1' }), item({ shipmentItemId: 'sit-a2', folio: 'INV-000901' })] }),
      order({ shipmentId: 'shp-b', orderNumber: 'TCG-000998', requestedAt: '2026-09-02T10:00:00Z', items: [item({ shipmentItemId: 'sit-b1', folio: 'INV-000902' })] }),
    ]);
    renderWithProviders(<M4View />, 'es');

    const cardA = await screen.findByTestId('prep-order-shp-a');
    const cardB = screen.getByTestId('prep-order-shp-b');
    // Las dos piezas del pedido A viven DENTRO de su tarjeta; la de B, dentro de la suya.
    expect(within(cardA).getByTestId('prep-item-sit-a1')).toBeInTheDocument();
    expect(within(cardA).getByTestId('prep-item-sit-a2')).toBeInTheDocument();
    expect(within(cardA).queryByTestId('prep-item-sit-b1')).not.toBeInTheDocument();
    expect(within(cardB).getByTestId('prep-item-sit-b1')).toBeInTheDocument();
    expect(within(cardA).getByText('2 cartas')).toBeInTheDocument();
    expect(within(cardB).getByText('1 carta')).toBeInTheDocument();
  });

  it('CA #9 — lo más viejo PRIMERO, aunque la respuesta venga desordenada', async () => {
    serve([
      order({ shipmentId: 'shp-nuevo', requestedAt: '2026-09-20T10:00:00Z' }),
      order({ shipmentId: 'shp-viejo', requestedAt: '2026-08-01T10:00:00Z' }),
      order({ shipmentId: 'shp-medio', requestedAt: '2026-09-05T10:00:00Z' }),
    ]);
    renderWithProviders(<M4View />, 'es');

    await screen.findByTestId('prep-order-shp-viejo');
    const ids = screen.getAllByTestId(/^prep-order-/).map((n) => n.getAttribute('data-testid'));
    expect(ids).toEqual(['prep-order-shp-viejo', 'prep-order-shp-medio', 'prep-order-shp-nuevo']);
  });

  it('la ANTIGÜEDAD se lee de un vistazo («hace 3 días»), con la fecha absoluta al lado y en <time>', async () => {
    // Relativa al reloj real: 3 días y 1 hora ⇒ «hace 3 días» sin depender del momento de la corrida.
    const iso = new Date(Date.now() - (3 * 24 + 1) * 3_600_000).toISOString();
    serve([order({ shipmentId: 'shp-age', requestedAt: iso })]);
    renderWithProviders(<M4View />, 'es');

    const card = await screen.findByTestId('prep-order-shp-age');
    expect(within(card).getByText('hace 3 días')).toBeInTheDocument();
    // La relativa nunca SUSTITUYE al dato: el ISO exacto queda en el <time dateTime>.
    expect(card.querySelector('time')).toHaveAttribute('dateTime', iso);
    expect(within(card).getByText(/Solicitado/)).toBeInTheDocument();
  });

  it('RETIRO DE BÓVEDA (`orderNumber` null): se dice que es un retiro, no queda un hueco', async () => {
    serve([
      order({ shipmentId: 'shp-retiro', orderId: null, orderNumber: null, requestedAt: '2026-08-01T10:00:00Z' }),
      order({ shipmentId: 'shp-orden', orderNumber: 'TCG-000123' }),
    ]);
    renderWithProviders(<M4View />, 'es');

    const retiro = await screen.findByTestId('prep-order-shp-retiro');
    expect(within(retiro).getByText('Retiro de bóveda')).toBeInTheDocument();
    // La referencia estable SIEMPRE está, tenga orden o no.
    expect(within(retiro).getByText('shp-retiro')).toBeInTheDocument();
    expect(retiro).not.toHaveTextContent('null');
    // El pedido con orden sí enseña su folio.
    expect(within(screen.getByTestId('prep-order-shp-orden')).getByText('TCG-000123')).toBeInTheDocument();
  });

  it('el DESTINO del pedido se ve de un vistazo (bóveda / envío), y es del PEDIDO', async () => {
    serve([
      order({ shipmentId: 'shp-envio', destination: 'ship', requestedAt: '2026-08-01T10:00:00Z' }),
      vaultOrder({ placementId: 'vp-boveda' }),
    ]);
    renderWithProviders(<M4View />, 'es');

    expect(within(await screen.findByTestId('prep-order-shp-envio')).getByText('Para enviar')).toBeInTheDocument();
    expect(within(screen.getByTestId('prep-order-vp-boveda')).getByText('Para bóveda')).toBeInTheDocument();
  });

  it('CLIENTE: el APELLIDO va destacado junto al nombre completo (archivero alfabético)', async () => {
    serve([order({ shipmentId: 'shp-cli', customer: { userId: 'u-x', email: 'x@example.com', lastName: 'Waterflower', fullName: 'Misty Waterflower' } })]);
    renderWithProviders(<M4View />, 'es');

    const who = within(await screen.findByTestId('prep-order-shp-cli')).getByTestId('prep-customer-shp-cli');
    expect(within(who).getByText('Waterflower')).toBeInTheDocument();
    expect(who).toHaveTextContent('Misty Waterflower');
  });

  it('`lastName` NULL (§6.A: el apellido es derivado y frágil): degrada con elegancia — nunca «null»', async () => {
    serve([order({ shipmentId: 'shp-sinap', customer: { userId: 'u-x', email: 'x@example.com', lastName: null, fullName: 'Misty' } })]);
    renderWithProviders(<M4View />, 'es');

    const who = within(await screen.findByTestId('prep-order-shp-sinap')).getByTestId('prep-customer-shp-sinap');
    expect(who).toHaveTextContent('Apellido no identificado');
    expect(who).toHaveTextContent('Misty');
    expect(who).not.toHaveTextContent('null');
    expect(who).not.toHaveTextContent('undefined');
  });

  it('CA #6 — dirección COMPLETA CON LA CALLE en destino envío; `line2`/`neighborhood`/`recipientName` null no pintan huecos', async () => {
    serve([
      order({
        shipmentId: 'shp-dir',
        requestedAt: '2026-08-01T10:00:00Z',
        shipTo: {
          recipientName: 'Ash Ketchum',
          line1: 'Av. Insurgentes Sur 1234',
          line2: 'Depto 5B',
          neighborhood: 'Del Valle',
          city: 'Ciudad de México',
          state: 'CDMX',
          postalCode: '03100',
          country: 'MX',
          phone: '5551239876',
        },
      }),
      order({
        shipmentId: 'shp-dir-legado',
        // Snapshot de ocho campos anterior a v1.67: sin destinatario, sin línea 2, sin colonia.
        shipTo: {
          recipientName: null,
          line1: 'Calle Falsa 123',
          line2: null,
          neighborhood: null,
          city: 'Guadalajara',
          state: 'JAL',
          postalCode: '44100',
          country: 'MX',
          phone: '3331234567',
        },
      }),
    ]);
    renderWithProviders(<M4View />, 'es');

    const full = await screen.findByTestId('prep-address-shp-dir');
    expect(full).toHaveTextContent('Av. Insurgentes Sur 1234, Depto 5B, Del Valle');
    expect(full).toHaveTextContent('Ciudad de México, CDMX · CP 03100 · MX');
    expect(full).toHaveTextContent('Tel 5551239876');
    expect(full).toHaveTextContent('Para Ash Ketchum');

    const legacy = screen.getByTestId('prep-address-shp-dir-legado');
    // La CALLE sola, sin comas colgando de los campos nullable, y sin línea «Para» vacía.
    expect(legacy).toHaveTextContent('Calle Falsa 123');
    expect(legacy).not.toHaveTextContent('Calle Falsa 123,');
    expect(legacy).not.toHaveTextContent('Para');
    expect(legacy).not.toHaveTextContent('null');
  });

  it('destino BÓVEDA: no se pinta bloque de dirección (no hay envío que direccionar)', async () => {
    serve([vaultOrder({ placementId: 'vp-bov' })]);
    renderWithProviders(<M4View />, 'es');

    const card = await screen.findByTestId('prep-order-vp-bov');
    expect(screen.queryByTestId('prep-address-vp-bov')).not.toBeInTheDocument();
    // Ni rótulos de dirección (§35.5: en bóveda la dirección no existe).
    expect(card).not.toHaveTextContent('CP');
    expect(card).not.toHaveTextContent('Tel');
  });

  it('CARTA: nombre, SET prominente, acabado, condición TAL CUAL viene del back, folio y miniatura', async () => {
    serve([
      order({
        shipmentId: 'shp-carta',
        items: [
          item({
            shipmentItemId: 'sit-graded',
            folio: 'INV-000101',
            card: {
              name: 'Charizard',
              setName: 'Base Set',
              finish: 'holofoil',
              conditionLabel: 'PSA 9',
              imageSmallUrl: 'https://images.pokemontcg.io/base1/4.png',
            },
          }),
        ],
      }),
    ]);
    renderWithProviders(<M4View />, 'es');

    const li = await screen.findByTestId('prep-item-sit-graded');
    expect(within(li).getByText('Charizard')).toBeInTheDocument();
    expect(within(li).getByText('Base Set')).toBeInTheDocument();
    // ⛔ La condición NO se recompone en el front: se pinta el `conditionLabel` del contrato.
    expect(within(li).getByText('PSA 9')).toBeInTheDocument();
    expect(within(li).getByText('INV-000101')).toBeInTheDocument();
    expect(within(li).getByRole('img', { name: 'Charizard' })).toHaveAttribute(
      'src',
      'https://images.pokemontcg.io/base1/4.png',
    );
  });

  it('`imageSmallUrl` NULL: queda el pozo de papel (sin <img>), y el resto de la carta se lee igual', async () => {
    serve([
      order({
        shipmentId: 'shp-sinfoto',
        items: [
          item({ shipmentItemId: 'sit-conf', card: { name: 'Zapdos', setName: 'Base Set', finish: 'normal', conditionLabel: 'NM', imageSmallUrl: 'https://images.pokemontcg.io/base1/16.png' } }),
          item({ shipmentItemId: 'sit-sinf', folio: 'INV-000108', currentLocation: { kind: 'assigned', label: 'C99-F99-S99' }, card: { name: 'Machamp', setName: 'Base Set', finish: 'reverse_holo', conditionLabel: 'LP', imageSmallUrl: null } }),
        ],
      }),
    ]);
    renderWithProviders(<M4View />, 'es');

    const sinFoto = await screen.findByTestId('prep-item-sit-sinf');
    expect(within(sinFoto).queryByRole('img')).not.toBeInTheDocument();
    expect(within(sinFoto).getByText('Machamp')).toBeInTheDocument();
    expect(within(sinFoto).getByText('LP')).toBeInTheDocument();
    // La que SÍ tiene foto la pinta: el vacío es del dato, no de la vista.
    expect(within(screen.getByTestId('prep-item-sit-conf')).getByRole('img', { name: 'Zapdos' })).toBeInTheDocument();
  });

  it('CA #11 — UBICACIÓN: `assigned` pinta su etiqueta; `unassigned` pinta copy legible y ⛔ JAMÁS «UNASSIGNED»', async () => {
    serve([
      order({
        shipmentId: 'shp-ubi',
        items: [
          item({ shipmentItemId: 'sit-sin', currentLocation: { kind: 'unassigned' } }),
          item({ shipmentItemId: 'sit-con', currentLocation: { kind: 'assigned', label: 'C03-F02-S15' } }),
        ],
      }),
    ]);
    renderWithProviders(<M4View />, 'es');

    const card = await screen.findByTestId('prep-order-shp-ubi');
    expect(within(screen.getByTestId('prep-item-sit-con')).getByText('C03-F02-S15')).toBeInTheDocument();
    expect(within(screen.getByTestId('prep-item-sit-sin')).getByText('Sin ubicar')).toBeInTheDocument();
    expect(card).not.toHaveTextContent('UNASSIGNED');
    // §ORDEN-SET: el cajón ya no manda el orden; sin datos de set, ambas caen bajo «Sin set».
    expect(within(card).getAllByTestId(/^prep-item-/)).toHaveLength(2);
    expect(within(card).getByRole('heading', { level: 4, name: 'Sin set' })).toBeInTheDocument();
  });

  it('CA #8 — las DOS CUBETAS: ambas / solo envío / solo bóveda re-consultan con ?destination', async () => {
    const spy = serve([
      order({ shipmentId: 'shp-envio', destination: 'ship', requestedAt: '2026-08-01T10:00:00Z' }),
      vaultOrder({ placementId: 'vp-boveda' }),
    ]);
    renderWithProviders(<M4View />, 'es');

    // Ambas cubetas por defecto (sin `?destination`).
    await screen.findByTestId('prep-order-shp-envio');
    expect(screen.getByTestId('prep-order-vp-boveda')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith({ destination: undefined });

    fireEvent.click(screen.getByRole('button', { name: 'Solo envío' }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ destination: 'ship' }));
    await waitFor(() => expect(screen.queryByTestId('prep-order-vp-boveda')).not.toBeInTheDocument());
    expect(screen.getByTestId('prep-order-shp-envio')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Solo envío' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Solo bóveda' }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ destination: 'vault' }));
    expect(await screen.findByTestId('prep-order-vp-boveda')).toBeInTheDocument();
    expect(screen.queryByTestId('prep-order-shp-envio')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ambas' }));
    await waitFor(() => expect(screen.getByTestId('prep-order-shp-envio')).toBeInTheDocument());
  });

  /**
   * ⭐ **PV-12 (§36.10) — el vacío de BÓVEDA se REESCRIBE, porque el viejo dejó de ser verdad.**
   *
   * PR-1 (§35.14 A-4) protegía un hecho medido: no existía artefacto que contara las compras a
   * bóveda pendientes de colocar, así que el vacío no podía afirmar «no hay trabajo». Con
   * `§M4-VAULT` cada compra a bóveda pagada NACE con su `VaultPlacement` pendiente y solo sale al
   * colocarse o cancelarse ⇒ la cubeta cuenta el trabajo y **ya puede** afirmarlo. Lo que sería
   * falso ahora es lo contrario: seguir diciendo «esta cubeta todavía no se alimenta».
   *
   * El candado mide la **ausencia** del texto retirado (en los dos idiomas) **y** la presencia del
   * nuevo; y sigue vigilando la promesa de P-2 (§36.10: ⛔ «aparecen aquí solas»).
   */
  it('PV-12 · cubeta BÓVEDA vacía: «Nada que llevar a bóveda por ahora» y ⛔ nunca «todavía no se alimenta»', async () => {
    serve([order({ shipmentId: 'shp-envio', destination: 'ship' })]);
    const { container } = renderWithProviders(<M4View />, 'es');

    await screen.findByTestId('prep-order-shp-envio');
    fireEvent.click(screen.getByRole('button', { name: 'Solo bóveda' }));

    expect((await screen.findAllByText('Nada que llevar a bóveda por ahora.')).length).toBe(2);
    expect(screen.getByText('No hay compras pagadas esperando su cajón.')).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/todavía no se alimenta/i);
    expect(container.innerHTML).not.toMatch(/no lleva ese registro/i);
    expect(container.textContent).not.toMatch(/aparecen aquí solas/i);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('PV-12 (EN) · el mismo candado en inglés: ⛔ nunca «isn\'t fed yet»', async () => {
    serve([order({ shipmentId: 'shp-envio', destination: 'ship' })]);
    const { container } = renderWithProviders(<M4View />, 'en');

    await screen.findByTestId('prep-order-shp-envio');
    fireEvent.click(screen.getByRole('button', { name: 'Vault only' }));

    expect((await screen.findAllByText('Nothing to take to the vault for now.')).length).toBe(2);
    expect(container.innerHTML).not.toMatch(/isn't fed yet/i);
  });

  it('PV-12 (catálogo) · la clave vieja `admin.m4.prep.emptyVault` se RETIRÓ de los dos idiomas (§36.14)', () => {
    for (const catalog of [esMessages, enMessages]) {
      const prep = (catalog as { admin: { m4: { prep: Record<string, unknown> } } }).admin.m4.prep;
      expect(prep.emptyVault).toBeUndefined();
      expect(JSON.stringify(catalog)).not.toMatch(/todavía no se alimenta|isn't fed yet/i);
    }
  });

  /**
   * **P-2 (§35.9) — una superficie que promete actualizarse sola tiene que actualizarse sola.**
   * El copy de los vacíos prometía que «los nuevos aparecen aquí solos» mientras el cliente global
   * fija `refetchOnWindowFocus:false`. Se arregló la conducta (no el copy), pero el candado vigila
   * **la promesa**: si alguien la devuelve sin devolver el refresco, esto se pone rojo.
   */
  it('P-2 · ningún vacío promete una actualización automática que la consulta no haga', async () => {
    serve([]);
    const { container } = renderWithProviders(<M4View />, 'es');

    await screen.findAllByText('Nada que preparar por ahora.');
    expect(container.textContent).not.toMatch(/aparecen aquí solos/i);
  });

  it('cola COMPLETAMENTE vacía (ambas cubetas): estado vacío general, no error', async () => {
    serve([]);
    renderWithProviders(<M4View />, 'es');

    // El título vive en DOS sitios a propósito (PR-2): la región viva y el `EmptyState`.
    expect((await screen.findAllByText('Nada que preparar por ahora.')).length).toBe(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  /**
   * **PR-2 (§35.10) — la región viva está SIEMPRE montada.** Una región `role="status"` que se monta
   * **junto con** su contenido no se anuncia de forma fiable: al cambiar a una cubeta vacía el
   * operador no oía nada. El candado exige que el MISMO nodo exista antes y después y que su texto
   * cambie — no basta con que aparezca una región nueva.
   */
  it('PR-2 · cambiar a una cubeta vacía ANUNCIA: la región viva ya estaba montada y cambia de texto', async () => {
    serve([order({ shipmentId: 'shp-envio', destination: 'ship' })]);
    renderWithProviders(<M4View />, 'es');

    // La región existe desde el primer render (vacía mientras carga: ⛔ no se anuncia lo que
    // todavía no se sabe) y se RELLENA cuando llegan los datos, sin remontarse.
    const live = await screen.findByTestId('prep-live-region');
    expect(live).toHaveAttribute('role', 'status');
    await waitFor(() => expect(live).toHaveTextContent('1 pedido'));

    fireEvent.click(screen.getByRole('button', { name: 'Solo bóveda' }));

    await waitFor(() => expect(live).toHaveTextContent('Nada que llevar a bóveda por ahora.'));
    // El MISMO nodo: si se remontara, el anuncio no sería fiable.
    expect(screen.getByTestId('prep-live-region')).toBe(live);
  });

  /**
   * **PR-3 (§35.4) — lo que ordena la lista tiene que leerse primero.** La ubicación es el criterio
   * de orden de las cartas y era el dato menos visible: último renglón, mono 11px, `muted`, detrás
   * del folio. ⚠️ **No era contraste** (cumple AA): era jerarquía. El candado mide el **orden en el
   * DOM**, que es lo que sobrevive a un cambio de clases de Tailwind.
   */
  it('PR-3 · la UBICACIÓN se renderiza ANTES que el folio, y no en el tono de lo secundario', async () => {
    serve([
      order({
        shipmentId: 'shp-ord',
        items: [item({ shipmentItemId: 'sit-ord', folio: 'INV-000777', currentLocation: { kind: 'assigned', label: 'C03-F02-S15' } })],
      }),
    ]);
    renderWithProviders(<M4View />, 'es');

    const li = await screen.findByTestId('prep-item-sit-ord');
    const loc = within(li).getByText('C03-F02-S15');
    const folio = within(li).getByText('INV-000777');
    // `DOCUMENT_POSITION_FOLLOWING` = el folio va DESPUÉS de la ubicación en el documento.
    expect(loc.compareDocumentPosition(folio) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(loc.className).not.toContain('text-muted');
    expect(loc.className).toContain('text-sm');

    /*
     * ⚠️ **Y el orden VISUAL, que el orden del DOM no garantiza.** Lo cazó un canario: mutar el
     * bloque de ubicación con un `order-last` de Tailwind lo manda al final **en pantalla** y deja
     * el DOM intacto ⇒ la aserción de arriba seguía verde con el defecto puesto. La columna de
     * ubicación es el **primer hijo** de la fila y ⛔ **ninguna utilidad `order-*` la mueve**.
     */
    const column = within(li).getByTestId('prep-location-sit-ord');
    expect(li.firstElementChild).toBe(column);
    for (const node of [li, column]) {
      expect(node.className).not.toMatch(/(^|\s)(sm:|md:|lg:)?order-(first|last|none|\d+)(\s|$)/);
    }
  });

  it('PR-3 · «Sin ubicar» conserva el bermellón y va al MISMO tamaño que una ubicación real', async () => {
    serve([
      order({
        shipmentId: 'shp-sinubi',
        items: [item({ shipmentItemId: 'sit-nada', currentLocation: { kind: 'unassigned' } })],
      }),
    ]);
    renderWithProviders(<M4View />, 'es');

    const li = await screen.findByTestId('prep-item-sit-nada');
    const label = within(li).getByText('Sin ubicar');
    expect(label.className).toContain('text-accent');
    expect(label.className).toContain('text-sm'); // ⛔ no es una nota al pie de 11px
  });

  /**
   * **PR-4 (§35.5) — esta dirección se TRANSCRIBE a mano** (no hay impresión de etiquetas), así que
   * ningún valor puede heredar el tono de lo secundario: la diferencia entre `muted` y `text-text`
   * aquí es la probabilidad de equivocar un CP. Los RÓTULOS sí van en muted — el valor pesa más que
   * su etiqueta.
   */
  it('PR-4 · ningún VALOR de la dirección hereda `text-muted` (y los rótulos sí lo llevan)', async () => {
    serve([
      order({
        shipmentId: 'shp-dir4',
        shipTo: {
          recipientName: 'Ash Ketchum',
          line1: 'Av. Insurgentes Sur 1234',
          line2: null,
          neighborhood: null,
          city: 'Ciudad de México',
          state: 'CDMX',
          postalCode: '03100',
          country: 'MX',
          phone: '5551239876',
        },
      }),
    ]);
    renderWithProviders(<M4View />, 'es');

    const block = await screen.findByTestId('prep-address-shp-dir4');
    // El contenedor no tiñe de muted a sus hijos.
    expect(block.className).not.toContain('text-muted');
    expect(block.className).toContain('text-text');
    for (const value of ['Av. Insurgentes Sur 1234', 'Ash Ketchum', '03100', '5551239876']) {
      const node = within(block).getByText(value);
      expect(node.className).not.toContain('text-muted');
      expect(node.closest('.text-muted')).toBeNull();
    }
    // Los RÓTULOS sí: se leen una vez en la vida, el valor cada vez.
    expect(within(block).getByText('CP').className).toContain('text-muted');
    expect(within(block).getByText('Tel').className).toContain('text-muted');
  });

  it('P-4b · el NOMBRE COMPLETO no es secundario: es con lo que se caza un apellido derivado mal', async () => {
    // «último token» sobre un nombre mexicano normal entrega el apellido MATERNO (§35.6): el
    // archivero lo espera en la S de «Sainz» y el sistema propone la O de «Ortega».
    serve([order({ shipmentId: 'shp-ap', customer: { userId: 'u-x', email: 'x@example.com', lastName: 'Ortega', fullName: 'Juan Carlos Sainz Ortega' } })]);
    renderWithProviders(<M4View />, 'es');

    const who = await screen.findByTestId('prep-customer-shp-ap');
    const full = within(who).getByText('Juan Carlos Sainz Ortega');
    expect(full.className).not.toContain('text-muted');
    expect(full.className).toContain('text-text');
  });

  /**
   * **PR-5 (§35.3) — una fecha ilegible deja «—» en LAS DOS líneas.** `formatAge` devuelve `''` y la
   * línea de antigüedad quedaba **en blanco** mientras la de abajo sí caía a «—». Y ese pedido es
   * justo el que el orden manda **al final**: el más sospechoso se quedaba sin nada que leer.
   */
  it('PR-5 · `requestedAt` ilegible ⇒ «—» en las dos líneas, y el pedido AL FINAL de la cola', async () => {
    serve([
      order({ shipmentId: 'shp-rota', requestedAt: 'no-es-una-fecha' }),
      order({ shipmentId: 'shp-viejo', requestedAt: '2026-08-01T10:00:00Z' }),
      order({ shipmentId: 'shp-nuevo', requestedAt: '2026-09-20T10:00:00Z' }),
    ]);
    renderWithProviders(<M4View />, 'es');

    const rota = await screen.findByTestId('prep-order-shp-rota');
    // Las DOS líneas de tiempo dicen «—»: ni la antigüedad ni la fecha quedan en blanco.
    expect(within(rota).getAllByText('—')).toHaveLength(2);
    expect(within(rota).getByText(/Solicitado/)).toHaveTextContent('Solicitado —');
    const ids = screen.getAllByTestId(/^prep-order-/).map((n) => n.getAttribute('data-testid'));
    expect(ids[ids.length - 1]).toBe('prep-order-shp-rota');
  });

  /**
   * **PR-6 (§35.9) — al recuperar el foco, la cola se vuelve a pedir.** Sin esto, un operador con la
   * pestaña abierta en el mostrador mira una lista muerta toda la tarde. El precedente es
   * `hooks/usePendings.ts:38`, que ya hace la misma excepción al `refetchOnWindowFocus:false` global.
   */
  it('PR-6 · volver a la ventana RE-PIDE la cola (contador ≥ 2)', async () => {
    const spy = serve([order({ shipmentId: 'shp-focus' })]);
    renderWithProviders(<M4View />, 'es');
    await screen.findByTestId('prep-order-shp-focus');
    expect(spy).toHaveBeenCalledTimes(1);

    /*
     * ⚠️ **DOS cosas que, mal hechas, dan un candado VACUO** (verde porque no mide):
     * 1. TanStack Query v5 escucha **`visibilitychange` en `window`** —⛔ no el `focus` de
     *    `window`, que retiró en v5, y ⛔ tampoco en `document`, que es donde uno lo busca—
     *    (`@tanstack/query-core@5.101.4`, `focusManager.js:12`). Con el evento equivocado, o
     *    despachado en el nodo equivocado, esto pasaría sin medir nada.
     * 2. El gestor solo reacciona a la **TRANSICIÓN** oculto→visible. En jsdom el documento nace
     *    visible, así que hay que pasar por `hidden` primero: disparar `visibilitychange` sobre un
     *    documento que ya estaba visible no cambia el estado y **no dispara nada**.
     */
    const setVisibility = (value: 'hidden' | 'visible') => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
      window.dispatchEvent(new Event('visibilitychange'));
    };
    setVisibility('hidden');
    setVisibility('visible');

    await waitFor(() => expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2));
    /*
     * ⚠️ **Lo que este candado NO mide, dicho aquí para que nadie lea de más su verde:** el cliente
     * de pruebas (`test/render.tsx`) **no fija `staleTime`**, así que la consulta nace obsoleta y
     * el foco siempre la re-pide. En producción el `staleTime` global de 30 s (`QUERY_DEFAULTS`) la hace fresca
     * durante 30 s, y volver a la ventana dentro de esa ventana **no re-pide** — que es la conducta
     * que §35.9 quiere. PR-6 verifica **el cableado**, ⛔ no la ventana de frescura.
     */
  });

  /**
   * §M4-PREP **v1.78.1** + `DESIGN_SYSTEM §35.6a` — `customer.fullName` es `string | null`, y la
   * ausencia **se nombra**.
   *
   * ⭐ **Aquí estaba la costura, y así se cierra.** Mientras no hubo copy, este candado midió solo lo
   * que era cierto con **cualquier** redacción (no se imprime `null`, la ausencia es distinguible) y
   * ⛔ **no** fijó el «—» provisional: fijarlo habría convertido la suite en **defensora del
   * defecto**, y al llegar el copy el arreglo más barato habría sido **revertir el copy**. Con §35.6a
   * publicada, el candado pasa a medir el copy normativo.
   *
   * ⚠️ **Y se RETIRA de aquí la aserción de «Apellido no identificado»**, que era correcta hasta
   * v4.4 y que §35.6a-e vuelve incorrecta (una ausencia, **una** frase). Lo avisó ux-ui con fichero y
   * línea en su propia sección: *una regla de diseño que invalida un candado existente tiene que
   * decirlo ella misma, o el candado gana por inercia.*
   */
  it('§35.6a · `fullName` null: marca + frase que nombran la ausencia, y ⛔ nunca «null»', async () => {
    serve([order({ shipmentId: 'shp-sinnombre', customer: { userId: 'u-x', email: 'x@example.com', lastName: null, fullName: null } })]);
    renderWithProviders(<M4View />, 'es');

    const who = await screen.findByTestId('prep-customer-shp-sinnombre');
    const block = within(who).getByTestId('prep-fullname-missing-shp-sinnombre');
    expect(who).not.toHaveTextContent('null');
    expect(who).not.toHaveTextContent('undefined');
    expect(within(block).getByText('Sin nombre registrado')).toBeInTheDocument();
    // La carga útil de la frase: «hueco del registro, no un cliente anónimo» ⇒ es un dato NUESTRO que
    // falta, no un cliente raro. Sin ella la conducta correcta del operador cambia.
    expect(block).toHaveTextContent(/hueco del registro, no un cliente anónimo/);
    expect(block).toHaveTextContent(/Identifica el paquete por su folio/);
  });

  it('§35.6a (EN) · el mismo bloque en inglés, con el vocabulario que §33 ya fijó', async () => {
    serve([order({ shipmentId: 'shp-noname', customer: { userId: 'u-x', email: 'x@example.com', lastName: null, fullName: null } })]);
    renderWithProviders(<M4View />, 'en');

    const block = await screen.findByTestId('prep-fullname-missing-shp-noname');
    expect(within(block).getByText('No name on file')).toBeInTheDocument();
    expect(block).toHaveTextContent(/a gap in our records, not an anonymous customer/);
  });

  /**
   * **PR-7 (§35.14 A-4) — el inverso exacto de la prueba que me negué a escribir.** No fija lo que
   * hay; fija **lo que el contrato y §35.6a-a prohíben**: ⛔ **ningún em dash** en este bloque. El em
   * dash de este sistema **ya está ocupado por el dinero** («precio pendiente», §16.3a) y **se lee
   * como cero**, así que reciclarlo para nombrar a una persona la dibuja como un importe en blanco.
   */
  it('PR-7 · con `fullName` null el bloque de la persona NO contiene ningún em dash', async () => {
    serve([order({ shipmentId: 'shp-nodash', customer: { userId: 'u-x', email: 'x@example.com', lastName: null, fullName: null } })]);
    renderWithProviders(<M4View />, 'es');

    const who = await screen.findByTestId('prep-customer-shp-nodash');
    expect(who.textContent).not.toContain('—');
  });

  /**
   * **PR-8** — una ausencia, **una** frase (§35.6a-e). «Apellido no identificado» promete un remedio
   * —«míralo tú debajo»— que sin nombre completo **no está en la tarjeta**, y además insinúa que el
   * sistema tiene el nombre y falló al derivarlo. Dos líneas de ausencia apiladas se cuentan como dos
   * averías, y una tarjeta que parece rota se salta.
   */
  it('PR-8 · con `fullName` null NO se pinta además «Apellido no identificado» (ES y EN)', async () => {
    serve([order({ shipmentId: 'shp-una', customer: { userId: 'u-x', email: 'x@example.com', lastName: null, fullName: null } })]);
    const { unmount } = renderWithProviders(<M4View />, 'es');
    expect(await screen.findByTestId('prep-customer-shp-una')).not.toHaveTextContent(
      'Apellido no identificado',
    );
    unmount();

    renderWithProviders(<M4View />, 'en');
    expect(await screen.findByTestId('prep-customer-shp-una')).not.toHaveTextContent(
      'Last name not identified',
    );
  });

  it('PR-8 (contraparte) · con apellido ausente PERO nombre completo presente, «Apellido no identificado» SÍ se pinta', async () => {
    // La regla es de exclusión mutua, ⛔ no de retirada: sin este caso, «arreglar» PR-8 borrando la
    // rama entera dejaría el candado verde y el aviso útil perdido.
    serve([order({ shipmentId: 'shp-solo-ap', customer: { userId: 'u-x', email: 'x@example.com', lastName: null, fullName: 'Misty' } })]);
    renderWithProviders(<M4View />, 'es');

    const who = await screen.findByTestId('prep-customer-shp-solo-ap');
    expect(who).toHaveTextContent('Apellido no identificado');
    expect(who).toHaveTextContent('Misty');
    expect(within(who).queryByTestId('prep-fullname-missing-shp-solo-ap')).not.toBeInTheDocument();
  });

  /**
   * **PR-9** — el espacio que separa dos palabras **tiene que existir en el DOM**, no en la hoja de
   * estilo. Un `gap` de flex no existe para el lector de pantalla: ya produjo «ParaAsh Ketchum» en
   * esta misma pantalla, y por eso §35.6a-f exige **dos nodos de bloque**.
   */
  it('PR-9 · marca y frase son bloques separados: el texto accesible NO queda pegado', async () => {
    serve([order({ shipmentId: 'shp-sep', customer: { userId: 'u-x', email: 'x@example.com', lastName: null, fullName: null } })]);
    renderWithProviders(<M4View />, 'es');

    const block = await screen.findByTestId('prep-fullname-missing-shp-sep');
    expect(block.textContent).not.toMatch(/registradoLa dirección/);
    expect(block.textContent).toMatch(/registrado\s+La dirección/);
    // Dos ELEMENTOS de bloque, no uno con un `gap` en medio (el nodo de texto del espacio no cuenta
    // como `children`, que solo enumera elementos).
    expect(block.children.length).toBe(2);
  });

  /**
   * **PR-10** — la frase va en TINTA. §10 prohíbe `muted` para información esencial, y ésta lo es: es
   * lo único que impide que el operador rotule el paquete a nombre de nadie. Misma doctrina que P-4
   * (la dirección) y P-4b (el nombre completo).
   */
  it('PR-10 · la frase NO lleva `text-muted`, y la marca va en `accent` (la escalada es información)', async () => {
    serve([order({ shipmentId: 'shp-tono', customer: { userId: 'u-x', email: 'x@example.com', lastName: null, fullName: null } })]);
    renderWithProviders(<M4View />, 'es');

    const block = await screen.findByTestId('prep-fullname-missing-shp-tono');
    const tag = within(block).getByText('Sin nombre registrado');
    const body = within(block).getByText(/hueco del registro/);
    expect(body.className).not.toContain('text-muted');
    expect(body.className).toContain('text-text');
    // `accent` ≠ el `muted` de «Apellido no identificado»: el tono dice cuál de las dos ausencias
    // tiene remedio en pantalla (§35.6a-d).
    expect(tag.className).toContain('text-accent');
    expect(tag.className).toContain('uppercase'); // versalita por CSS, ⛔ no por la cadena
  });

  it('§35.6a-f · la versalita la pone el CSS: la CADENA del catálogo no está en mayúsculas', async () => {
    // Hay lectores de pantalla que deletrean las cadenas en caja alta. El precedente que manda es
    // `lastNameUnknown` (texto normal + `uppercase`), ⛔ no `nameFromGoogle` («NOMBRE DE GOOGLE»).
    expect(esMessages.admin.m4.prep.nameMissing.tag).toBe('Sin nombre registrado');
    expect(enMessages.admin.m4.prep.nameMissing.tag).toBe('No name on file');
  });

  it('v1.78.1 · la cadena vacía (servidor no conforme) se lee como AUSENCIA, no como nombre vacío', async () => {
    // ⛔ El contrato PROHÍBE `""` como marca de ausencia; si llega igual, la lectura segura es
    // tratarla como ausente — nunca pintar un hueco invisible.
    serve([order({ shipmentId: 'shp-vacio', customer: { userId: 'u-x', email: 'x@example.com', lastName: null, fullName: '   ' } })]);
    renderWithProviders(<M4View />, 'es');

    const who = await screen.findByTestId('prep-customer-shp-vacio');
    expect(within(who).getByTestId('prep-fullname-missing-shp-vacio')).toBeInTheDocument();
  });

  it('P-5 · el verde del sistema NO se gasta en un destino: los dos badges van en la misma tinta', async () => {
    serve([
      order({ shipmentId: 'shp-e', destination: 'ship', requestedAt: '2026-08-01T10:00:00Z' }),
      vaultOrder({ placementId: 'vp-b' }),
    ]);
    renderWithProviders(<M4View />, 'es');

    const envio = within(await screen.findByTestId('prep-order-shp-e')).getByText('Para enviar');
    const boveda = within(screen.getByTestId('prep-order-vp-b')).getByText('Para bóveda');
    // §2.4: el color nunca es el portador del significado — lo porta la palabra.
    expect(boveda.className).not.toContain('text-success');
    expect(boveda.className).toBe(envio.className);
  });

  it('P-9 · cada tarjeta tiene nombre accesible (el folio, o «Retiro de bóveda» cuando no hay orden)', async () => {
    serve([
      order({ shipmentId: 'shp-conf', orderNumber: 'TCG-000123', requestedAt: '2026-08-01T10:00:00Z' }),
      order({ shipmentId: 'shp-ret', orderId: null, orderNumber: null }),
    ]);
    renderWithProviders(<M4View />, 'es');

    await screen.findByTestId('prep-order-shp-conf');
    expect(screen.getByRole('article', { name: 'TCG-000123' })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Retiro de bóveda' })).toBeInTheDocument();
  });

  /**
   * **P-10 (§35.13)** — esta ruta hospeda una pantalla de **administración** (la cola de envíos, sin
   * paginar) y una de **ejecución física** (esta, que se usa de pie). Manda la que se usa de pie: el
   * operador que entra a preparar no puede tener que hacer scroll por una lista que no es la suya.
   */
  /**
   * ⭐⭐ **§M4-PREP v1.78.2 — el `409` de FILA CORRUPTA.** El contrato ⛔ **prohíbe** pintarlo como
   * «cola vacía» o como error genérico de red: degradar convierte una violación de invariante en
   * **una lista más corta**, y una lista más corta en esta cola se lee **igual** que «no hay nada que
   * preparar» ⇒ **un envío ya cobrado que nunca sale por la puerta**, con el operador convencido de
   * que terminó.
   *
   * ⛔ **Estos candados NO fijan la redacción** (que es de ux-ui, §35.8, y todavía no llegó): asertan
   * lo único que el contrato pone a cargo del consumidor y que es cierto con **cualquier** copy —
   * **que sea distinguible de `200 {data:[]}`**.
   */
  /** Sirve el `409` de fila corrupta tal y como lo declara §M4-PREP v1.78.2: `{error:{code,message}}`. */
  function serveConflict(message = 'Corrupt row in preparation queue (shipmentId: shp-roto).') {
    return vi
      .spyOn(api, 'getAdminPreparationQueue')
      .mockRejectedValue(new ApiClientError(409, { code: 'CONFLICT', message }));
  }

  /**
   * ⭐⭐ **PR-11 (§35.14 A-4) — EL CANDADO DE LA OBLIGACIÓN DEL CONTRATO.** El `409` tiene que ser
   * distinguible de `200 {data:[]}` **y** del error de red. Se mide por **la palabra del título**,
   * que es el eje que no depende del color (§2.4): el HTML no contiene **ninguno** de los otros tres
   * títulos, y sí el suyo.
   *
   * **P-13 era un defecto VIVO:** antes esto caía en `QueryState` y el operador leía «Algo salió mal ·
   * Hubo un conflicto con el estado actual · Reintentar» delante de una cola con envíos ya cobrados.
   */
  it('PR-11 · `409`: se lee su título y ⛔ NINGUNO de los tres vacíos ni el genérico de red', async () => {
    serveConflict();
    const { container } = renderWithProviders(<M4View />, 'es');

    expect(await screen.findByText('La cola no se puede mostrar, y no está vacía.')).toBeInTheDocument();
    for (const ajeno of [
      'Nada que preparar por ahora.',
      'Nada que enviar por ahora.',
      'Nada que llevar a bóveda por ahora.',
      'Algo salió mal',
    ]) {
      expect(container.textContent, `el ${ajeno} no puede aparecer con un 409`).not.toContain(ajeno);
    }
    // La frase que no se puede recortar: hay trabajo, y desde aquí no se ve.
    expect(container.textContent).toContain('Hay pedidos ya cobrados esperando y desde aquí no se ven.');
  });

  it('PR-11 (EN) · el mismo candado en inglés', async () => {
    serveConflict();
    const { container } = renderWithProviders(<M4View />, 'en');

    expect(await screen.findByText("This queue can't be shown, and it isn't empty.")).toBeInTheDocument();
    expect(container.textContent).not.toContain('Something went wrong');
    expect(container.textContent).not.toContain('Nothing to prepare right now.');
  });

  /**
   * **PR-12** — ⛔ nada que pulsar que no arregle nada. Reintentar un `409` por datos corruptos
   * devuelve **el mismo `409`**: ofrecerlo enseña a pulsar algo inútil **y** sugiere que la culpa es
   * de la red. Y ⛔ sin cierre: un aviso bloqueante con cruz deja detrás **una pantalla vacía**, que es
   * justo el estado que el contrato prohíbe confundir.
   */
  it('PR-12 · `409`: ni «Reintentar» ni control de cierre', async () => {
    serveConflict();
    renderWithProviders(<M4View />, 'es');

    await screen.findByTestId('prep-conflict');
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    /*
     * ⚠️ **Aquí había un conteo de TODOS los botones de la pantalla, y lo retiro con su motivo.**
     * Afirmaba «los únicos botones son los tres de cubeta», que PR-12/PR-16 **no piden** y que en
     * esta ruta **no es cierto**: `/admin/m4` hospeda también la cola de envíos con los suyos. Pasaba
     * en verde **por temporización** —la otra consulta aún no había resuelto cuando corría la
     * aserción—. Lo destapó la versión en navegador de este mismo candado, donde el tiempo es real.
     * *Un verde que depende de qué consulta llega antes no es un candado: es una carrera.*
     * Lo que se aserta es lo que la regla dice: **nada que pulsar dentro del aviso**.
     */
    const aviso = screen.getByTestId('prep-conflict');
    expect(within(aviso).queryAllByRole('button')).toHaveLength(0);
  });

  /**
   * **PR-13 · un hecho, un anuncio.** El `Banner` lleva `role="alert"` y se anuncia al montarse; la
   * región viva **queda vacía**. Dos regiones narrando el mismo hecho es la versión sonora de las dos
   * líneas de ausencia apiladas que §35.6a-e prohíbe.
   */
  it('PR-13 · `409`: EXACTAMENTE una región que anuncia, y la región viva queda vacía', async () => {
    serveConflict();
    renderWithProviders(<M4View />, 'es');

    await screen.findByTestId('prep-conflict');
    /*
     * ⚠️ **Se cuenta DENTRO de la sección de la cola, ⛔ no en todo el render.** La versión anterior
     * afirmaba «exactamente 1 alerta en toda la pantalla», y `M4View` monta **hasta cuatro**
     * `Banner role="alert"` (los de las mutaciones de guía y de estado). Hoy pasaba **porque con
     * este mock los otros tres no se pintan** — exactamente la misma condicionalidad que acabo de
     * retirar de PR-12 a dos líneas de aquí. La regla dice «el aviso anuncia y la región viva
     * calla», ⛔ no «esta pantalla tiene un solo aviso».
     */
    const seccion = screen.getByTestId('prep-live-region').closest('section')!;
    expect(within(seccion).getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByTestId('prep-live-region')).toHaveTextContent('');
  });

  /**
   * **PR-14 · §32.4c hecho verificable.** Para el operador un identificador es **ruido** —no lo puede
   * buscar en ninguna pantalla de esta cola—; para quien repara es **lo único que identifica el
   * renglón**. Va al `<details>` **cerrado**, ⛔ nunca en el título ni en la primera frase.
   */
  it('PR-14 · `409`: la referencia va en un <details> CERRADO, ⛔ no en el título ni en el impacto', async () => {
    serveConflict();
    renderWithProviders(<M4View />, 'es');

    const cajon = await screen.findByTestId('prep-conflict-detail');
    expect(cajon.tagName).toBe('DETAILS');
    expect(cajon).not.toHaveAttribute('open');
    expect(within(cajon).getByText('Detalle técnico')).toBeInTheDocument();
    expect(cajon).toHaveTextContent('shp-roto');

    // Ni el título ni la frase de impacto contienen la referencia.
    expect(screen.getByText('La cola no se puede mostrar, y no está vacía.')).not.toHaveTextContent('shp-roto');
    expect(
      screen.getByText('Hay pedidos ya cobrados esperando y desde aquí no se ven.'),
    ).not.toHaveTextContent('shp-roto');
  });

  it('PR-14 (b) · sin nada que poner, el cajón ⛔ NO se pinta (nunca un cajón vacío, nunca un «—»)', async () => {
    serveConflict('   ');
    renderWithProviders(<M4View />, 'es');

    await screen.findByTestId('prep-conflict');
    expect(screen.queryByTestId('prep-conflict-detail')).not.toBeInTheDocument();
    // Y el copy no se apoya en él: la frase de acción sigue completa y sin referencias colgando.
    expect(screen.getByText(/Avisa al súper-admin/)).toBeInTheDocument();
  });

  /**
   * **PR-15** — misma doctrina que PR-10/P-4/P-4b: *lo que se usa para decidir no se pinta como
   * secundario*. `Banner` tiñe a **todos** sus hijos de `text-muted` y solo el `title` va en tinta, así
   * que la frase de impacto **sobreescribe el tono a mano**. ⛔ `Banner` no se modifica: es compartido.
   */
  it('PR-15 · `409`: la frase de impacto va en TINTA, no en el `muted` que hereda del Banner', async () => {
    serveConflict();
    renderWithProviders(<M4View />, 'es');

    const impacto = await screen.findByText('Hay pedidos ya cobrados esperando y desde aquí no se ven.');
    expect(impacto.className).toContain('text-text');
    expect(impacto.className).not.toContain('text-muted');
    // La explicación SÍ hereda el muted del Banner: la escalada de tono es información.
    expect(screen.getByText(/Un pedido de esta cola no permite saber/).className).not.toContain('text-text');
  });

  /**
   * **PR-16** — el fallo es de **la cola**, no de la cubeta. Apagar los botones sería una afordancia
   * muerta y, peor, escondería el hecho: el operador que pulsa «Solo envío» y recibe el mismo aviso
   * **aprende que no es su cubeta**. Un filtro apagado le deja la duda de si en la otra habría algo.
   */
  it('PR-16 · `409`: cambiar de cubeta NO cambia el estado, y los tres botones siguen habilitados', async () => {
    serveConflict();
    renderWithProviders(<M4View />, 'es');

    await screen.findByTestId('prep-conflict');
    for (const nombre of ['Ambas', 'Solo envío', 'Solo bóveda']) {
      expect(screen.getByRole('button', { name: nombre })).toBeEnabled();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Solo envío' }));

    // Mismo aviso: ⛔ ni lista ni vacío. Y la cabecera sigue ahí.
    expect(await screen.findByTestId('prep-conflict')).toBeInTheDocument();
    expect(screen.queryByText('Nada que enviar por ahora.')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pedidos por preparar', level: 2 })).toBeInTheDocument();
  });

  it('v1.78.2 · un error que NO es 409 sigue siendo el banner genérico con su «Reintentar» intacto', async () => {
    // El estado con nombre es para la fila corrupta; un fallo de red ⛔ no puede disfrazarse de él.
    vi.spyOn(api, 'getAdminPreparationQueue').mockRejectedValue(new Error('boom'));
    renderWithProviders(<M4View />, 'es');

    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
    expect(screen.queryByTestId('prep-conflict')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Reintentar' }).length).toBeGreaterThan(0);
  });

  it('v1.78.2 · un `409` con OTRO código no secuestra la rama (los DOS términos, §35.15.8 punto 1)', async () => {
    // `CONFLICT` es el cuerpo compartido del contrato; la condición exige status Y code.
    vi.spyOn(api, 'getAdminPreparationQueue').mockRejectedValue(
      new ApiClientError(409, { code: 'NO_LIVE_ADJUSTMENT', message: 'otra cosa' }),
    );
    renderWithProviders(<M4View />, 'es');

    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
    expect(screen.queryByTestId('prep-conflict')).not.toBeInTheDocument();
  });

  it('P-10 (v1.80 · §37.2) · «Preparar» es la pestaña por defecto y la cola de envíos vive en la suya', async () => {
    renderWithProviders(<M4View />, 'es');

    // La hoja de trabajo se ve al entrar; la cola administrativa ⛔ no compite por el scroll de pie.
    expect(await screen.findByRole('heading', { name: 'Pedidos por preparar', level: 2 })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Cola de envíos de clientes' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Preparar/ })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('tab', { name: /Envíos/ }));
    expect(await screen.findByRole('heading', { name: 'Cola de envíos de clientes' })).toBeInTheDocument();
  });

  it('ERROR de la cola: banner con «Reintentar» que vuelve a consultar (§8.1)', async () => {
    const spy = vi
      .spyOn(api, 'getAdminPreparationQueue')
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce([order({ shipmentId: 'shp-ok' })]);
    renderWithProviders(<M4View />, 'es');

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'Reintentar' })[0]);

    expect(await screen.findByTestId('prep-order-shp-ok')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
