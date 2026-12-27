import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { M5View } from './M5View';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import type { AdminSellItemDTO } from '@/types/contract';
import esMessages from '../../../../../../messages/es.json';
import enMessages from '../../../../../../messages/en.json';

/**
 * §MESA-ALZA-TOTAL (docs/API_CONTRACT_MESA_ALZA_TOTAL.md), lo de la mesa. El spy HACE DE SERVIDOR con las formas de
 * `buylist.service.ts` (`assertRaiseBrakes`); montos inventados.
 */
const who = vi.hoisted(() => ({ role: 'super_admin' as 'super_admin' | 'vault_operator' }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: who.role, setRole: () => {}, isSuperAdmin: who.role === 'super_admin', canSwitchRole: false }),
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
  who.role = 'super_admin';
});

type Patches = Record<string, Partial<AdminSellItemDTO>>;
type Locale = 'es' | 'en';

/** Una solicitud sin oferta: la línea se puede «Ajustar». */
const PRE_CYCLE: Patches = { 'sri-cyc-1': { offerDecision: null, offeredPriceCents: null } };

async function open(patches: Patches = {}, locale: Locale = 'es') {
  const real = api.getAdminBuylist;
  vi.spyOn(api, 'getAdminBuylist').mockImplementation(async (params) => {
    const page = await real(params);
    return { ...page, data: page.data.map((r) => ({ ...r, items: r.items.map((it) => ({ ...it, ...patches[it.id] })) })) };
  });
  renderWithProviders(<M5View />, locale);
  fireEvent.click(await screen.findByRole('tab', { name: locale === 'es' ? /^Verificando/ : /^Verifying/ }));
  await screen.findByTestId('m5-item-sri-cyc-1');
}

const M = { es: esMessages, en: enMessages };
const approve = () => screen.getByTestId('f2-approve-sri-cyc-1');
const notice = () => screen.queryByTestId('price-rise-sri-cyc-1');
const alertText = () => money(within(notice()!).getByRole('alert').textContent);
const box = () => within(notice()!).queryByRole('checkbox');
/** «MX$» y «$» según el idioma del entorno: se comparan las cifras. */
const money = (s: string | null) => (s ?? '').replace(/MX\$/g, '$');
const fill = (tpl: string, v: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_m, k: string) => v[k]!);
const FIG = { amount: '$1,500.00', agreed: '$900.00', gross: '$3,200.00', cap: '$2,500.00' };
const txt = (l: Locale, key: keyof typeof esMessages.admin.m5.flow.f2.increase) => fill(M[l].admin.m5.flow.f2.increase[key], FIG);

const pickEs = () =>
  fireEvent.click(screen.getByTestId('received-version-sri-cyc-1').querySelector('button[data-lang="es"]')!);
const adjustTo = async (locale: Locale, pesos: string) => {
  fireEvent.click(within(screen.getByTestId('m5-item-sri-cyc-1')).getByRole('button', { name: M[locale].admin.m5.adjust }));
  fireEvent.change(await screen.findByLabelText(M[locale].admin.m5.adjustPriceLabel), { target: { value: pesos } });
  fireEvent.click(screen.getByRole('button', { name: M[locale].admin.m5.adjustConfirm }));
};

const line = { itemId: 'sri-cyc-1', agreedCents: 90000, approveCents: 150000 };
const e409 = (extra: Record<string, unknown> = {}) =>
  new ApiClientError(409, {
    code: 'PRICE_INCREASE_NOT_CONFIRMED',
    message: 'x',
    details: { ...line, payout: null, ineMissing: null, overRequestCap: null, ...extra },
  });
const INE = { ineMissing: { grossCents: 320000 } };
const OVER = { overRequestCap: { grossCents: 320000, capCents: 250000 } };
const e422 = (reason: 'missing' | 'rejected') =>
  new ApiClientError(422, {
    code: 'INE_REQUIRED',
    message: 'x',
    details: { sellRequestId: 'sr-3005', grossCents: 320000, ...line, reason },
  });
const eCap = () =>
  new ApiClientError(422, {
    code: 'BUYLIST_LIMIT_EXCEEDED',
    message: 'x',
    details: { scope: 'per_request_raise', capCents: 250000, wouldBeCents: 320000, ...line },
  });
const eOperator = () =>
  new ApiClientError(403, {
    code: 'OVER_OPERATOR_CAP',
    message: 'x',
    details: { capCents: 250000, grossCents: 320000, ...line },
  });
/** Los dos topes que un operador puede recibir: el suyo (`403`) y el máximo por solicitud (`422`). */
const CAPS = [
  ['403 del operador', eOperator, 'overCap'],
  ['422 por solicitud', eCap, 'overRequestCap'],
] as const;
/** El principio de la casilla de INE, tal como lo lee un lector de pantalla desde el botón. */
const CHECK_INE_START = { es: /^Leí la cifra: confirmo/, en: /^I read the amount: I confirm/ };
const server = () => vi.spyOn(api, 'decideBuylistItem');
const shown = () => waitFor(() => expect(notice()).not.toBeNull());

describe('409 con ineMissing · su texto, su casilla, su botón', () => {
  it.each(['es', 'en'] as const)('%s tras `approve`: apagado hasta marcar; reenvía approve con la cifra; luego «quedó pedida»', async (l) => {
    const decide = server().mockRejectedValueOnce(e409(INE)).mockRejectedValueOnce(e422('missing'));
    await open({}, l);
    pickEs();
    fireEvent.click(approve());
    await shown();
    expect(alertText()).toBe(txt(l, 'noticeIne'));
    expect(money(approve().textContent)).toBe(txt(l, 'confirmIne'));
    expect(approve()).toBeDisabled();
    expect(box()).not.toBeChecked();
    expect(approve()).toHaveAccessibleDescription(CHECK_INE_START[l]);
    fireEvent.click(approve());
    expect(decide).toHaveBeenCalledTimes(1);
    fireEvent.click(box()!);
    fireEvent.click(approve());
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(decide.mock.calls[1]![1]).toEqual({ ...decide.mock.calls[0]![1], expectedApprovedCents: 150000 });
    await waitFor(() => expect(alertText()).toBe(M[l].admin.m5.flow.f2.increase.ineRequested));
    // Sin casilla ni botón de confirmar; el de la fila queda apagado: el segundo toque de un doble toque no envía.
    expect(box()).toBeNull();
    expect(approve().textContent).not.toContain('1,500');
    expect(approve()).toBeDisabled();
    fireEvent.click(approve());
    expect(decide).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(notice()).toHaveFocus());
  });

  it.each(['es', 'en'] as const)('%s tras un monto tecleado: reenvía `adjust` con ese monto, nunca `approve`', async (l) => {
    const decide = server().mockRejectedValueOnce(e409(INE)).mockResolvedValue({ itemStatus: 'aprobada' } as never);
    await open(PRE_CYCLE, l);
    pickEs();
    await adjustTo(l, '1500');
    await shown();
    expect(money(approve().textContent)).toBe(txt(l, 'confirmIne'));
    expect(approve()).toBeDisabled();
    fireEvent.click(box()!);
    fireEvent.click(approve());
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(decide.mock.calls[0]![1]).toMatchObject({ decision: 'adjust', approvedPriceCents: 150000 });
    expect(decide.mock.calls[1]![1]).toEqual({ ...decide.mock.calls[0]![1], expectedApprovedCents: 150000 });
    expect(decide.mock.calls[1]![1]).not.toHaveProperty('expectedRevisionProposedAt');
  });

  it('en una línea ya aprobada (S6) «Ajustar» también tiene dónde confirmar', async () => {
    const decide = server().mockRejectedValueOnce(e409(INE)).mockResolvedValue({ itemStatus: 'aprobada' } as never);
    await open({ 'sri-cyc-1': { ...PRE_CYCLE['sri-cyc-1'], itemStatus: 'aprobada', approvedPriceCents: 90000, receivedVersionSet: true } });
    expect(screen.queryByTestId('f2-approve-sri-cyc-1')).toBeNull();
    await adjustTo('es', '1500');
    await shown();
    expect(screen.getByTestId('f2-approved-sri-cyc-1')).toBeInTheDocument();
    expect(approve()).toBeDisabled();
    fireEvent.click(box()!);
    fireEvent.click(approve());
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(decide.mock.calls[1]![1]).toMatchObject({ decision: 'adjust', approvedPriceCents: 150000, expectedApprovedCents: 150000 });
  });

  it('mientras viaja el `adjust` que confirma, el botón está apagado', async () => {
    let release = (_v: unknown) => {};
    const decide = server()
      .mockRejectedValueOnce(e409(INE))
      .mockImplementationOnce(() => new Promise((r) => (release = r)) as never);
    await open(PRE_CYCLE);
    pickEs();
    await adjustTo('es', '1500');
    await shown();
    fireEvent.click(box()!);
    fireEvent.click(approve());
    await waitFor(() => expect(approve()).toBeDisabled());
    fireEvent.click(approve());
    expect(decide).toHaveBeenCalledTimes(2);
    expect(decide.mock.calls[1]![1]).toMatchObject({ decision: 'adjust' });
    await act(async () => release({ itemStatus: 'aprobada' }));
  });

  it('otro 409 (cambió el total) llega sin marcar, con la cifra nueva y el foco en el aviso', async () => {
    server().mockRejectedValueOnce(e409(INE)).mockRejectedValue(e409({ ineMissing: { grossCents: 330000 } }));
    await open();
    pickEs();
    fireEvent.click(approve());
    await shown();
    fireEvent.click(box()!);
    fireEvent.click(approve());
    await waitFor(() => expect(alertText()).toContain('$3,300.00'));
    expect(box()).not.toBeChecked();
    expect(approve()).toBeDisabled();
    await waitFor(() => expect(notice()).toHaveFocus());
  });

  it('manda sobre overRequestCap: ni 2ª frase ni segundo campo', async () => {
    const decide = server().mockRejectedValueOnce(e409({ ...INE, ...OVER })).mockResolvedValue({ itemStatus: 'aprobada' } as never);
    await open();
    pickEs();
    fireEvent.click(approve());
    await shown();
    expect(alertText()).toBe(txt('es', 'noticeIne'));
    fireEvent.click(box()!);
    fireEvent.click(approve());
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(decide.mock.calls[1]![1]).not.toHaveProperty('expectedRequestGrossCents');
  });

  it('un error cualquiera al confirmar un `adjust` se ve en la fila (el diálogo ya está cerrado)', async () => {
    const decide = server()
      .mockRejectedValueOnce(e409(INE))
      .mockRejectedValue(new ApiClientError(422, { code: 'APPROVED_PRICE_CAP_EXCEEDED', message: 'x', details: {} }));
    await open(PRE_CYCLE);
    pickEs();
    await adjustTo('es', '1500');
    await shown();
    fireEvent.click(box()!);
    fireEvent.click(approve());
    expect(await screen.findByText(esMessages.error.APPROVED_PRICE_CAP_EXCEEDED)).toBeInTheDocument();
    expect(decide.mock.calls[1]![1]).toMatchObject({ decision: 'adjust' });
  });
});

describe('409 con overRequestCap · súper-admin', () => {
  it.each(['es', 'en'] as const)('%s: dos frases, su casilla, «Aprobar y pagar» y reenvía los DOS campos', async (l) => {
    const decide = server().mockRejectedValueOnce(e409(OVER)).mockResolvedValue({ itemStatus: 'aprobada' } as never);
    await open({}, l);
    pickEs();
    fireEvent.click(approve());
    await shown();
    expect(alertText()).toBe(txt(l, 'notice') + txt(l, 'overRequest'));
    expect(money(approve().textContent)).toBe(txt(l, 'confirm'));
    expect(within(notice()!).getByRole('checkbox', { name: (name) => money(name) === txt(l, 'readCheckCap') })).not.toBeChecked();
    expect(approve()).toBeDisabled();
    fireEvent.click(box()!);
    fireEvent.click(approve());
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(decide.mock.calls[1]![1]).toEqual({
      ...decide.mock.calls[0]![1],
      expectedApprovedCents: 150000,
      expectedRequestGrossCents: 320000,
    });
  });
});

describe('422 y tope del operador · se explica, sin botón de confirmar', () => {
  it.each(['es', 'en'] as const)('%s: INE rechazada', async (l) => {
    server().mockRejectedValue(e422('rejected'));
    await open({}, l);
    pickEs();
    fireEvent.click(approve());
    await shown();
    expect(alertText()).toBe(txt(l, 'ineRejected'));
    expect(box()).toBeNull();
    expect(approve().textContent).not.toContain('1,500');
    expect(approve()).toBeDisabled();
  });

  it.each(['es', 'en'] as const)('%s: operador sobre el máximo por solicitud', async (l) => {
    server().mockRejectedValue(eCap());
    await open({}, l);
    pickEs();
    fireEvent.click(approve());
    await shown();
    expect(alertText()).toBe(txt(l, 'overRequestCap'));
    expect(box()).toBeNull();
    expect(approve()).toBeDisabled();
  });

  it('un 422 que respondió al DIÁLOGO «Ajustar» no apaga «Aprobar»', async () => {
    server().mockRejectedValue(e422('rejected'));
    await open(PRE_CYCLE);
    pickEs();
    await adjustTo('es', '1500');
    await shown();
    expect(alertText()).toBe(txt('es', 'ineRejected'));
    expect(screen.queryByRole('button', { name: esMessages.admin.m5.adjustConfirm })).toBeNull();
    expect(approve()).not.toBeDisabled();
  });
});

describe('tope que respondió al `adjust` reenviado desde la FILA: «Aprobar» apagado mientras dure el aviso', () => {
  it.each(CAPS)('%s: apagado, y el segundo toque no manda nada', async (_name, cap, key) => {
    who.role = 'vault_operator';
    const decide = server().mockRejectedValueOnce(e409(INE)).mockRejectedValue(cap());
    await open(PRE_CYCLE);
    pickEs();
    await adjustTo('es', '1500');
    await shown();
    fireEvent.click(box()!);
    fireEvent.click(approve());
    await waitFor(() => expect(alertText()).toBe(txt('es', key)));
    expect(decide.mock.calls[1]![1]).toMatchObject({ decision: 'adjust', expectedApprovedCents: 150000 });
    await waitFor(() => expect(notice()).toHaveFocus());
    expect(box()).toBeNull();
    expect(approve()).toBeDisabled();
    fireEvent.click(approve());
    await act(async () => {});
    expect(decide).toHaveBeenCalledTimes(2);
  });

  it.each(CAPS)('%s al DIÁLOGO «Ajustar»: «Aprobar» sigue encendido', async (_name, cap, key) => {
    who.role = 'vault_operator';
    server().mockRejectedValue(cap());
    await open(PRE_CYCLE);
    pickEs();
    await adjustTo('es', '1500');
    await shown();
    expect(alertText()).toBe(txt('es', key));
    expect(approve()).not.toBeDisabled();
  });
});

describe('tras confirmar, «Aprobar» espera a la lista nueva', () => {
  it('con la recarga en el aire, un segundo toque no manda nada', async () => {
    const decide = server().mockRejectedValueOnce(e409(INE)).mockResolvedValue({ itemStatus: 'aprobada' } as never);
    await open(PRE_CYCLE);
    pickEs();
    await adjustTo('es', '1500');
    await shown();
    let reloads = 0;
    vi.mocked(api.getAdminBuylist).mockImplementation(() => {
      reloads += 1;
      return new Promise(() => {});
    });
    fireEvent.click(box()!);
    fireEvent.click(approve());
    await waitFor(() => expect(reloads).toBeGreaterThan(0));
    await waitFor(() => expect(notice()).toBeNull());
    expect(approve()).toBeDisabled();
    fireEvent.click(approve());
    expect(decide).toHaveBeenCalledTimes(2);
  });
});

describe('el segundo toque de un doble toque no marca la casilla', () => {
  it('en el sitio del botón recién tocado no marca; en otro sitio sí', async () => {
    server().mockRejectedValue(e409(INE));
    await open();
    pickEs();
    fireEvent.click(approve(), { detail: 1, clientX: 200, clientY: 400 });
    await shown();
    fireEvent.click(notice()!.querySelector('label span')!, { detail: 1, clientX: 204, clientY: 398 });
    expect(box()).not.toBeChecked();
    fireEvent.click(box()!, { detail: 1, clientX: 204, clientY: 398 });
    expect(box()).not.toBeChecked();
    fireEvent.click(box()!, { detail: 1, clientX: 40, clientY: 460 });
    expect(box()).toBeChecked();
  });
});

describe('textos al vendedor y de oferta', () => {
  it.each(['es', 'en'] as const)('%s: la campana y la oferta dicen lo del contrato, sin cifras', (l) => {
    const body = M[l].nav.pendings.codes.identity_action_required.body;
    expect(body).toBe(l === 'es' ? 'Sube tu INE desde tu cuenta. Si rechazamos la anterior, ahí ves por qué.' : "Upload your ID from your account. If we rejected the last one, you'll see why there.");
    expect(body).not.toMatch(/venta|sale|\d/i);
    const offer = M[l].error.INE_REQUIRED_OPERATOR;
    expect(offer).not.toMatch(/por este monto|at this amount|no recibió aviso|was not notified|su perfil|their profile/);
  });
});
