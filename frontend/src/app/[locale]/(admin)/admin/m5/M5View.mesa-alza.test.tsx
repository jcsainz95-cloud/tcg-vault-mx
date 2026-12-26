import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { M5View } from './M5View';
import * as api from '@/lib/api';
import type { AdminSellItemDTO } from '@/types/contract';

/**
 * §MESA-ALZA (docs/API_CONTRACT_MESA_ALZA.md): la mesa enseña la cifra antes de pagar de más. El spy HACE DE SERVIDOR: la
 * pantalla solo usa lo que el contrato le manda. Las líneas salen de `sr-3005` con un parche por prueba; montos inventados.
 */
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }),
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
});

const BAJA = {
  state: 'pending' as const,
  proposedCents: 40000,
  previousCents: 90000,
  proposedAt: '2026-09-02T10:00:00.000Z',
  expiresAt: '2030-01-01T00:00:00.000Z',
};

type Patches = Record<string, Partial<AdminSellItemDTO>>;

async function open(patches: Patches, locale: 'es' | 'en' = 'es') {
  const real = api.getAdminBuylist;
  const read = vi.spyOn(api, 'getAdminBuylist').mockImplementation(async (params) => {
    const page = await real(params);
    return { ...page, data: page.data.map((r) => ({ ...r, items: r.items.map((it) => ({ ...it, ...patches[it.id] })) })) };
  });
  renderWithProviders(<M5View />, locale);
  fireEvent.click(await screen.findByRole('tab', { name: locale === 'es' ? /^Verificando/ : /^Verifying/ }));
  return read;
}

const row = async (id: string) => within(await screen.findByTestId(`m5-item-${id}`));
const pickLang = async (id: string, lang: 'en' | 'es') =>
  fireEvent.click((await screen.findByTestId(`received-version-${id}`)).querySelector(`button[data-lang="${lang}"]`)!);
const approveOf = (id: string) => screen.getByTestId(`f2-approve-${id}`);

const LABEL = {
  es: { agreed: 'Aprobar al pactado', arrived: 'Aprobar lo que llegó', agreedCancels: 'Aprobar al pactado (retira la baja)', arrivedCancels: 'Aprobar lo que llegó (retira la baja)' },
  en: {
    agreed: 'Approve at agreed price',
    arrived: 'Approve what arrived',
    agreedCancels: 'Approve at agreed price (withdraws the reduction)',
    arrivedCancels: 'Approve what arrived (withdraws the reduction)',
  },
} as const;

const MISMATCH = {
  es: 'Distinto de lo declarado (Inglés): al aprobar se vuelve a valorar. Si vale menos, el vendedor decide en 7 días; si vale más, verás cuánto antes de pagarlo.',
  en: "Differs from declared (English): approving re-prices it. If it is worth less, the seller decides within 7 days; if it is worth more, you'll see how much before paying it.",
} as const;

describe('§MESA-ALZA · antes del primer toque', () => {
  it.each(['es', 'en'] as const)('%s: con otra versión el botón deja de decir «al pactado»; con la declarada, igual que siempre', async (locale) => {
    await open({}, locale);
    await pickLang('sri-cyc-1', 'en');
    expect(approveOf('sri-cyc-1').textContent).toBe(LABEL[locale].agreed);
    await pickLang('sri-cyc-1', 'es');
    expect(approveOf('sri-cyc-1').textContent).toBe(LABEL[locale].arrived);
    expect(screen.getByTestId('received-version-mismatch-sri-cyc-1').textContent).toBe(MISMATCH[locale]);
    await pickLang('sri-cyc-1', 'en');
    expect(approveOf('sri-cyc-1').textContent).toBe(LABEL[locale].agreed);
  });

  it.each(['es', 'en'] as const)('%s: con baja viva, «(retira la baja)» también cambia', async (locale) => {
    await open({ 'sri-cyc-1': { itemStatus: 'ajustada', revision: BAJA } }, locale);
    await screen.findByTestId('f2-waiting-sri-cyc-1');
    expect(approveOf('sri-cyc-1').textContent).toBe(LABEL[locale].agreedCancels);
    await pickLang('sri-cyc-1', 'es');
    expect(approveOf('sri-cyc-1').textContent).toBe(LABEL[locale].arrivedCancels);
  });
});
