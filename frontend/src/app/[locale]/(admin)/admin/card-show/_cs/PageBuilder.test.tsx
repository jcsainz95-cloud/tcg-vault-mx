/**
 * Pestaña «Página pública» (entrega 2, CSE-2.10): ocultar y reordenar secciones, textos de portada, «ver como» las 4 etapas,
 * subida de imagen validada, «Guardado» y «Publicar cambios». Se mockea el cliente de la API con la FORMA del contrato.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { parseCardShowPage } from '@/lib/api/card-show-page';
import { RAW_AFTER, RAW_BEFORE, RAW_LIVE, RAW_ON_SALE_SOON, RAW_SECTIONS } from '@/lib/api/card-show-page.fixtures';
import type { CsEvent } from '@/lib/api/card-show-events';
import { EventDetail } from './EventDetail';

const m = vi.hoisted(() => ({
  getCsPageDraft: vi.fn(), putCsPageDraft: vi.fn(), publishCsPage: vi.fn(), previewCsPage: vi.fn(), uploadCsHeroImage: vi.fn(), uploadCsSponsorLogo: vi.fn(), fetchCsAdminImage: vi.fn(),
  getCsEvent: vi.fn(), getCsSummary: vi.fn(),
}));
vi.mock('@/lib/api/card-show-page-admin', async (orig) => ({ ...(await orig<typeof import('@/lib/api/card-show-page-admin')>()), ...m }));
vi.mock('@/lib/api/card-show-events', async (orig) => ({ ...(await orig<typeof import('@/lib/api/card-show-events')>()), getCsEvent: m.getCsEvent, getCsSummary: m.getCsSummary }));
vi.mock('next/link', () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));

const EVENT = {
  id: 'e2', slug: '2027-02', name: 'Card Show Vol. 2', shortName: 'Vol. 2', stage: 'announced', isLegacy: false, version: 1, days: [], tournaments: [], tables: [], expenses: [], rulesJson: [],
  sponsorships: [
    { id: 's1', contactId: 'c1', contactName: 'Jakomi', label: null, amountCents: 1000000, paidAt: null, paymentMethod: null, showOnPage: true, logoUrl: null },
    { id: 's2', contactId: 'c2', contactName: 'Oculto', label: null, amountCents: 5000, paidAt: null, paymentMethod: null, showOnPage: false },
  ],
} as unknown as CsEvent;
const SUMMARY = { stage: 'announced', kpis: {}, result: { ticketsCardCents: 0, ticketsCashCents: 0, tablesCents: 0, sponsorshipsCents: 0, shortfallCents: 0, incomeCents: 0, expensesCents: 0, cardFeeCents: 0, cardFeeEstimated: false, resultCents: 0, keepPer100: null, plannedUnpaidCents: 0 }, checklist: [], followUpsDue: 0 };
const draft = () => ({ sections: parseCardShowPage({ sections: RAW_SECTIONS }).sections, heroImageUrl: null, publishedAt: null, unpublished: null });
const PREVIEWS = { before: RAW_BEFORE, on_sale: RAW_ON_SALE_SOON, live: RAW_LIVE, after: RAW_AFTER } as const;

beforeEach(() => {
  m.getCsEvent.mockResolvedValue(EVENT);
  m.getCsSummary.mockResolvedValue(SUMMARY);
  m.getCsPageDraft.mockResolvedValue(draft());
  m.putCsPageDraft.mockImplementation(async (_id: string, sections: unknown) => ({ ...draft(), sections }));
  m.publishCsPage.mockResolvedValue({ ok: true });
  m.previewCsPage.mockImplementation(async (_id: string, as: keyof typeof PREVIEWS) => parseCardShowPage(PREVIEWS[as]));
  m.uploadCsHeroImage.mockResolvedValue({});
  m.uploadCsSponsorLogo.mockResolvedValue({});
  m.fetchCsAdminImage.mockResolvedValue(new Blob(['x'], { type: 'image/webp' }));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

async function openTab() {
  renderWithProviders(<EventDetail eventId="e2" onBack={() => undefined} onSeeContacts={() => undefined} />);
  const tab = await screen.findByRole('tab', { name: 'Página pública' });
  fireEvent.click(tab);
  await screen.findByRole('heading', { name: 'Secciones' });
}

describe('Pestaña «Página pública»', () => {
  it('la vista previa «ver como» pinta portada y logos por la ruta del panel (blob), nunca por la URL pública', async () => {
    let n = 0;
    Object.assign(URL, { createObjectURL: vi.fn(() => `blob:p${++n}`), revokeObjectURL: vi.fn() });
    await openTab();
    await screen.findByRole('region', { name: /Vista previa/ });
    await waitFor(() => expect(m.fetchCsAdminImage).toHaveBeenCalledWith(expect.stringContaining('/card-show/images/logo-jakomi')));
    expect(m.fetchCsAdminImage).toHaveBeenCalledWith(expect.stringContaining('/card-show/images/hero-2027-02'));
    const region = screen.getByRole('region', { name: /Vista previa/ });
    await waitFor(() => expect(within(region).getByAltText('Jakomi')).toHaveAttribute('src', expect.stringMatching(/^blob:p/)));
    for (const img of Array.from(region.querySelectorAll('img'))) expect(img.getAttribute('src')).toMatch(/^blob:/);
  });

  it('la portada se pide con la sesión del panel (`fetchCsAdminImage`) y se pinta como blob; se revoca al desmontar', async () => {
    const create = vi.fn(() => 'blob:cover');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    m.getCsPageDraft.mockResolvedValue({ ...draft(), heroImageUrl: 'https://api.test/api/v1/card-show/images/abc.webp' });
    const view = renderWithProviders(<EventDetail eventId="e2" onBack={() => undefined} onSeeContacts={() => undefined} />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Página pública' }));
    const img = await screen.findByAltText('Portada actual');
    expect(img).toHaveAttribute('src', 'blob:cover');
    expect(m.fetchCsAdminImage).toHaveBeenCalledWith('https://api.test/api/v1/card-show/images/abc.webp');
    view.unmount();
    expect(revoke).toHaveBeenCalledWith('blob:cover');
  });

  it('muestra Resumen · Editar · Página pública y NO pinta «Ventas y asistentes» (entrega 3)', async () => {
    renderWithProviders(<EventDetail eventId="e2" onBack={() => undefined} onSeeContacts={() => undefined} />);
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Resumen', 'Editar', 'Página pública']);
    expect(screen.queryByText(/Ventas y asistentes/)).toBeNull();
  });

  it('ocultar una sección guarda el borrador completo (7 secciones, `texts` solo donde toca) y avisa «Guardado»', async () => {
    await openTab();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mostrar Torneos con lugares' }));
    await waitFor(() => expect(m.putCsPageDraft).toHaveBeenCalledTimes(1));
    const sent = m.putCsPageDraft.mock.calls[0][1] as { id: string; visible: boolean }[];
    expect(sent).toHaveLength(7);
    expect(sent.find((s) => s.id === 'tournaments')?.visible).toBe(false);
    expect(await screen.findByText('✓ Guardado')).toBeInTheDocument();
  });

  it('reordenar con los botones «Subir»/«Bajar» cambia el orden enviado', async () => {
    await openTab();
    fireEvent.click(screen.getByRole('button', { name: 'Bajar Portada' }));
    await waitFor(() => expect(m.putCsPageDraft).toHaveBeenCalled());
    const sent = m.putCsPageDraft.mock.calls[0][1] as { id: string }[];
    expect(sent.slice(0, 2).map((s) => s.id)).toEqual(['partners', 'hero']);
    expect(screen.getByRole('button', { name: 'Subir Portada' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Subir Patrocinadores' })).toBeDisabled();
  });

  it('un texto de portada se guarda al salir del campo', async () => {
    await openTab();
    const title = screen.getByLabelText('Título') as HTMLInputElement;
    fireEvent.change(title, { target: { value: 'Card Show 2027' } });
    fireEvent.blur(title);
    await waitFor(() => expect(m.putCsPageDraft).toHaveBeenCalled());
    const sent = m.putCsPageDraft.mock.calls[0][1] as { id: string; texts: { title?: string } }[];
    expect(sent.find((s) => s.id === 'hero')?.texts.title).toBe('Card Show 2027');
  });

  it('«ver como»: cambia entre las 4 etapas con la vista previa del borrador', async () => {
    await openTab();
    for (const [label, as] of [['Antes del anuncio', 'before'], ['En venta', 'on_sale'], ['Día del evento', 'live'], ['Después', 'after']] as const) {
      fireEvent.click(screen.getByRole('button', { name: label }));
      await waitFor(() => expect(m.previewCsPage).toHaveBeenCalledWith('e2', as));
      const region = await screen.findByRole('region', { name: `Vista previa de la etapa «${label}»` });
      await waitFor(() => expect(region.querySelector(`[data-stage="${as}"]`)).not.toBeNull());
    }
    expect(screen.getByRole('button', { name: 'Después' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('«Publicar cambios» publica y lo dice', async () => {
    await openTab();
    fireEvent.click(screen.getByRole('button', { name: 'Publicar cambios' }));
    await waitFor(() => expect(m.publishCsPage).toHaveBeenCalledWith('e2'));
    expect(await screen.findByText('Cambios publicados en tcghunt.mx/card-show.')).toBeInTheDocument();
  });

  it('imagen: rechaza SVG y > 2 MB antes de subir; un PNG válido sube', async () => {
    await openTab();
    const input = screen.getByLabelText('Subir imagen') as HTMLInputElement;
    const u = userEvent.setup({ applyAccept: false });
    await u.upload(input, new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Solo PNG, JPG o WebP (no SVG).');
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' });
    await u.upload(input, big);
    expect(await screen.findByText('La imagen pesa más de 2 MB.')).toBeInTheDocument();
    expect(m.uploadCsHeroImage).not.toHaveBeenCalled();
    await u.upload(input, new File(['x'], 'ok.png', { type: 'image/png' }));
    await waitFor(() => expect(m.uploadCsHeroImage).toHaveBeenCalledWith('e2', expect.any(File)));
    expect(await screen.findByText('Imagen subida.')).toBeInTheDocument();
  });

  it('logos: solo los patrocinios «mostrar en la página»; sube a ese patrocinio', async () => {
    await openTab();
    const section = screen.getByRole('heading', { name: 'Logos de patrocinadores' }).parentElement as HTMLElement;
    expect(within(section).getByText('Jakomi')).toBeInTheDocument();
    expect(within(section).queryByText('Oculto')).toBeNull();
    const u = userEvent.setup({ applyAccept: false });
    await u.upload(within(section).getByLabelText('Subir logo de Jakomi'), new File(['x'], 'l.webp', { type: 'image/webp' }));
    await waitFor(() => expect(m.uploadCsSponsorLogo).toHaveBeenCalledWith('e2', 's1', expect.any(File)));
  });
});
