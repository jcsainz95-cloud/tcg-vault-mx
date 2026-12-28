import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { QuickAddSection } from './QuickAdd';
import * as api from '@/lib/api';

const roleState = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({
    role: roleState.role,
    setRole: () => {},
    isSuperAdmin: roleState.role === 'super_admin',
    canSwitchRole: false,
  }),
}));

beforeEach(() => {
  vi.restoreAllMocks();
  roleState.role = 'super_admin';
  // El panel de siempre: la carta solo tiene inglés sin liga (`GET …/versions` sin nada que elegir, UX-ALTA-LIGA). Con la
  // consulta en vuelo el CTA espera (M-2), así que cada caso que crea aguarda a que esté vivo (`ctaReady`).
  vi.spyOn(api, 'getCardVersions').mockResolvedValue({
    combos: [{ finish: 'reverse_holo', finishLabel: 'reverse_holo', language: 'en', stamp: null, previewPriceCents: 125_000, baseReferenceMxnCents: 125_000, appliedMarketPct: null, buySuggestedCents: null, unavailableReason: null }],
    candidates: [],
  });
});

const target = { cardId: 'c-charizard', productType: 'raw' as const, finish: 'reverse_holo' as const };

async function ctaReady() {
  const cta = screen.getByRole('button', { name: 'Dar de alta al inventario' });
  await waitFor(() => expect(cta).toBeEnabled());
  return cta;
}

function okBatch(folios: string[]) {
  return {
    batchKey: 'k',
    idempotentReplay: false,
    summary: { requested: 1, createdItems: folios.length, failedLines: 0 },
    results: [
      { index: 0, ok: true as const, folios, inventoryItemIds: folios.map((f) => `id-${f}`) },
    ],
  };
}

describe('QuickAddSection (P-19, §16.5) · alta rápida simplificada', () => {
  it('«Comprar»: precio PRELLENADO con buy.effectiveCents (editable) + helper por fuente', () => {
    renderWithProviders(
      <QuickAddSection
        target={target}
        buyEffectiveCents={87_500}
        buySource="market"
        marketRefCents={125_000}
      />,
      'es',
    );

    const price = screen.getByLabelText('Lo que pagamos por pieza (MXN, con IVA)') as HTMLInputElement;
    expect(price.value).toBe('875');
    expect(screen.getByText('Sugerido por regla')).toBeInTheDocument();
    // SIN dropdown de acabado y SIN ubicación (la variante viene de la casilla picada).
    expect(screen.queryByLabelText(/Acabado/)).toBeNull();
    expect(screen.queryByLabelText(/Ubicación/)).toBeNull();
  });

  it('«Comprar» envía compra con acquisitionCostCents y qty del stepper; éxito con folios', async () => {
    const spy = vi
      .spyOn(api, 'batchCreateItems')
      .mockResolvedValue(okBatch(['INV-000301', 'INV-000302', 'INV-000303']));
    renderWithProviders(
      <QuickAddSection target={target} buyEffectiveCents={87_500} buySource="bounty" marketRefCents={125_000} />,
      'es',
    );

    // Helper de fuente bounty + stepper a 3.
    expect(screen.getByText('Precio bounty activo')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sumar uno' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sumar uno' }));
    fireEvent.click(await ctaReady());

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const { items, batchKey } = spy.mock.calls[0][0];
    expect(batchKey).toBeTruthy();
    expect(items).toEqual([
      {
        cardId: 'c-charizard',
        productType: 'raw',
        rawCondition: 'NM',
        finish: 'reverse_holo',
        qty: 3,
        acquisitionType: 'compra',
        acquisitionCostCents: 87_500,
      },
    ]);
    // Resultado DENTRO del panel: resumen con rango de folios.
    expect((await screen.findByRole('status')).textContent).toMatch(/^3 piezas dadas de alta · INV-000301 a INV-000303\. /);
  });

  it('«Aportación» manda acquisitionPct: 100 EXPLÍCITO (sin % visible en ninguna parte)', async () => {
    const spy = vi.spyOn(api, 'batchCreateItems').mockResolvedValue(okBatch(['INV-000400']));
    renderWithProviders(
      <QuickAddSection target={target} buyEffectiveCents={87_500} buySource="market" marketRefCents={125_000} />,
      'es',
    );

    // La tarjeta muestra el valor de mercado NO editable.
    expect(screen.getByText('MX$1,250.00')).toBeInTheDocument();
    expect(screen.queryByLabelText(/%/)).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: /Aportación/ }));
    fireEvent.click(await ctaReady());

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0][0].items[0]).toMatchObject({
      acquisitionType: 'aportacion_en_especie',
      acquisitionPct: 100,
    });
  });

  it('sin referencia de mercado la tarjeta Aportación se DESHABILITA con pill PRECIO PENDIENTE', () => {
    renderWithProviders(
      <QuickAddSection target={target} buyEffectiveCents={null} buySource={null} marketRefCents={null} />,
      'es',
    );

    const contribRadio = screen.getByRole('radio', { name: /Aportación/ });
    expect(contribRadio).toBeDisabled();
    expect(screen.getByText('Precio pendiente')).toBeInTheDocument();
    expect(screen.getByText(/Aportación no disponible/)).toBeInTheDocument();
    // Comprar sin sugerido: input vacío con helper de captura manual.
    expect((screen.getByLabelText('Lo que pagamos por pieza (MXN, con IVA)') as HTMLInputElement).value).toBe('');
    expect(screen.getByText('Escribe lo que pagaste por la carta.')).toBeInTheDocument();
  });

  it('SELLADO-M1(A): «Comprar» + precio VACÍO + sin mercado ⇒ el CTA está deshabilitado y DICE por qué (no silencio)', async () => {
    // Reproduce el estado exacto del dueño (S3-SELLADO-M1, 2026-09-17): producto SIN PRECIO DE
    // MERCADO (aportación bloqueada) + «Comprar» sin capturar precio pagado. Antes: el botón «Dar de
    // alta al inventario» quedaba deshabilitado SIN explicación y el alta «no salía» en silencio.
    const spy = vi.spyOn(api, 'batchCreateItems');
    renderWithProviders(
      <QuickAddSection
        target={{ productType: 'sealed', finish: 'normal', sealedProductId: 'sp-bundle', sealedSubtype: 'bundle', sealedCondition: 'mint' }}
        buyEffectiveCents={null}
        buySource={null}
        marketRefCents={null}
      />,
      'es',
    );

    // Aportación deshabilitada (sin mercado) ⇒ el único camino es «Comprar».
    expect(screen.getByRole('radio', { name: /Aportación/ })).toBeDisabled();

    const cta = screen.getByRole('button', { name: 'Dar de alta al inventario' });
    expect(cta).toBeDisabled();
    // El motivo del bloqueo es VISIBLE (no un botón muerto sin explicación).
    expect(screen.getByText('Falta escribir lo que pagaste.')).toBeInTheDocument();

    // Y aunque se fuerce el clic, no se dispara ningún POST.
    fireEvent.click(cta);
    await new Promise((r) => setTimeout(r, 0));
    expect(spy).not.toHaveBeenCalled();
  });

  it('respaldo P-4: un 422 PRICE_PENDING por línea se ancla como alerta con copy claro', async () => {
    vi.spyOn(api, 'batchCreateItems').mockResolvedValue({
      batchKey: 'k',
      idempotentReplay: false,
      summary: { requested: 1, createdItems: 0, failedLines: 1 },
      results: [
        { index: 0, ok: false, error: { code: 'PRICE_PENDING', message: 'no reference' } },
      ],
    });
    renderWithProviders(
      <QuickAddSection target={target} buyEffectiveCents={87_500} buySource="market" marketRefCents={125_000} />,
      'es',
    );

    fireEvent.click(screen.getByRole('radio', { name: /Aportación/ }));
    fireEvent.click(await ctaReady());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(
      'No se registró la aportación: la carta no tiene precio de mercado. Fija el precio y vuelve a intentar.',
    );
  });
});

/** §CONSOLAS-ANCLA (criterio 6): sin precio comprobado el campo sale vacío o a mano, con su frase; nunca el bounty. */
describe('QuickAddSection · §CONSOLAS-ANCLA', () => {
  const PHRASE = 'Sin precio comprobado hoy: escribe lo que pagaste.';
  const field = () => screen.getByLabelText('Lo que pagamos por pieza (MXN, con IVA)') as HTMLInputElement;
  function show(effective: number | null, source: 'pending' | 'override', locale: 'es' | 'en' = 'es') {
    renderWithProviders(
      <QuickAddSection target={target} buyEffectiveCents={effective} buySource={source} buyNoVerifiedPrice marketRefCents={125_000} />,
      locale,
    );
  }

  it('sin monto: vacío, la frase sustituye a la ayuda y no guarda hasta teclear; 550 ⇒ 55000', async () => {
    const post = vi.spyOn(api, 'batchCreateItems').mockResolvedValue(okBatch(['INV-1']));
    show(null, 'pending');
    expect(field().value).toBe('');
    expect(screen.getByText(PHRASE)).toBeInTheDocument();
    const cta = screen.getByRole('button', { name: 'Dar de alta al inventario' });
    await screen.findByText(PHRASE);
    expect(cta).toBeDisabled();
    fireEvent.change(field(), { target: { value: '550' } });
    await waitFor(() => expect(cta).toBeEnabled());
    fireEvent.click(cta);
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][0].items[0]).toMatchObject({ acquisitionCostCents: 55_000 });
  });

  it('con precio a mano: lo prellena y la frase va ADEMÁS de su ayuda', () => {
    show(55_000, 'override');
    expect(field().value).toBe('550');
    expect(screen.getByText(new RegExp(PHRASE)).textContent).not.toBe(PHRASE);
  });

  it('en inglés', () => {
    show(null, 'pending', 'en');
    expect(screen.getByText('No verified price today: enter what you paid.')).toBeInTheDocument();
  });

  it('el operador no ve la nota nueva', () => {
    roleState.role = 'vault_operator';
    show(null, 'pending');
    expect(screen.queryByText(/Sin precio comprobado/)).toBeNull();
  });
});
