import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import es from '../../../../messages/es.json';
import en from '../../../../messages/en.json';
import { HomeView } from './HomeView';
import { BuylistView } from './buylist/BuylistView';
import { BuylistKycForm } from '@/components/domain/BuylistKycForm';
import { SellerInPersonNote } from './buylist/requests/[id]/SellerInPersonNote';
import { EntryAmount } from '@/components/domain/account/StoreCreditSection';

/** §CREDITO-TIENDA · gate C2 / CT-3: con `storeCredit` los textos no prometen solo transferencia; sin él, los de hoy. */
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async ({ locale, namespace }: { locale: string; namespace: string }) => {
    const all = (locale === 'en' ? en : es) as Record<string, unknown>;
    const node = namespace.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], all) as Record<string, string>;
    return (k: string) => node[k];
  },
}));
const serverCredit = vi.hoisted(() => ({ on: false }));
vi.mock('@/lib/api/store-credit-server', () => ({ fetchStoreCreditOnForServer: async () => serverCredit.on }));

const CREDIT = { minimumRequestCents: 30_000, storeCredit: { bonusPct: 10 } };
const OFF = { minimumRequestCents: 30_000, storeCredit: null };
const copy = { sellBody: es.storeCredit.sell.homeSellBody, trustPayout: es.storeCredit.sell.homeTrustPayout };

beforeEach(() => vi.restoreAllMocks());
afterEach(() => {
  serverCredit.on = false;
});

describe('C2 · portada', () => {
  it('apagado: los textos de siempre', async () => {
    const policy = vi.spyOn(api, 'getBuylistQuotePolicy').mockResolvedValue(OFF);
    renderWithProviders(<HomeView creditCopy={copy} />, 'es');
    await waitFor(() => expect(policy).toHaveBeenCalled());
    expect(screen.getByText(es.home.sellBody)).toBeInTheDocument();
    expect(screen.getByText(es.home.trustPayout)).toBeInTheDocument();
    expect(screen.queryByText(copy.sellBody)).toBeNull();
  });

  it('encendido: transferencia o crédito', async () => {
    vi.spyOn(api, 'getBuylistQuotePolicy').mockResolvedValue(CREDIT);
    renderWithProviders(<HomeView creditCopy={copy} />, 'es');
    expect(await screen.findByText(copy.sellBody)).toBeInTheDocument();
    expect(screen.getByText(copy.trustPayout)).toBeInTheDocument();
    expect(screen.queryByText(es.home.sellBody)).toBeNull();
  });
});

describe('C2 · cotizador, meta y CLABE', () => {
  it('apagado: el subtítulo de siempre', async () => {
    const policy = vi.spyOn(api, 'getBuylistQuotePolicy').mockResolvedValue(OFF);
    renderWithProviders(<BuylistView />, 'es');
    await waitFor(() => expect(policy).toHaveBeenCalled());
    expect(screen.getByText(es.buylist.subtitle)).toBeInTheDocument();
  });

  it('encendido: el subtítulo dice las dos formas y ya no «por SPEI»', async () => {
    vi.spyOn(api, 'getBuylistQuotePolicy').mockResolvedValue(CREDIT);
    renderWithProviders(<BuylistView />, 'es');
    expect(await screen.findByText(es.storeCredit.sell.subtitle)).toBeInTheDocument();
    expect(screen.queryByText(es.buylist.subtitle)).toBeNull();
  });

  it.each([
    [false, () => es.seo.pages.buylist.description],
    [true, () => es.storeCredit.sell.metaDescription],
  ])('meta descripción con crédito=%s', async (on, expected) => {
    serverCredit.on = on;
    const { generateMetadata } = await import('./buylist/page');
    const meta = await generateMetadata({ params: Promise.resolve({ locale: 'es' }) });
    expect(meta.description).toBe(expected());
  });

  it.each([
    [false, es.buylist.clabeHint],
    [true, es.storeCredit.sell.clabeHint],
  ])('ayuda de la CLABE con crédito=%s', (on, hint) => {
    renderWithProviders(<BuylistKycForm items={[]} onCreated={() => {}} storeCreditOn={on} />, 'es');
    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  it('entrega en persona con crédito elegido: no dice que se paga por SPEI', () => {
    renderWithProviders(<SellerInPersonNote data={{ payoutMethod: 'store_credit' }} />, 'es');
    expect(screen.getByTestId('seller-in-person-note')).toHaveTextContent('se abona a tu crédito');
    expect(screen.getByTestId('seller-in-person-note')).not.toHaveTextContent('SPEI');
  });
});

describe('CT-3 · movimiento «Usado»', () => {
  it('dice que ya se descontó, no «—»', () => {
    renderWithProviders(<EntryAmount cents={0} />, 'es');
    expect(screen.getByText('Descontado al apartar')).toBeInTheDocument();
    expect(screen.queryByText('—')).toBeNull();
  });
});
