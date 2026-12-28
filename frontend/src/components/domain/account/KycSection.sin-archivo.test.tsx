import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type { KycInfoDTO } from '@/types/contract';
import { KycSection } from './KycSection';

/** §MESA-ALZA-TOTAL criterio 14: la retención borra el archivo y no el estado. */
const getKyc = vi.fn();
vi.mock('@/lib/api', () => ({ getKyc: () => getKyc(), updateKyc: vi.fn(), presignUpload: vi.fn() }));

const kyc = (partial: Partial<KycInfoDTO>): KycInfoDTO => ({
  kycStatus: 'none',
  clabeOnFile: false,
  ineOnFile: false,
  clabeUpdatedAt: null,
  ...partial,
});

/** Los textos exactos del criterio 14 del anexo. */
const NO_FILE = {
  es: 'Tu expediente no tiene las fotos de tu INE. Algunas ventas la requieren: puedes subirlas aquí.',
  en: 'Your ID photos are not on file. Some sales require them: you can upload them here.',
};
const NEVER_UPLOADED = {
  es: 'Solo te la pedimos si una venta supera nuestro límite. Si la subes ahora, no volvemos a pedírtela.',
  en: "We only ask for it when a sale goes over our limit. Upload it now and we won't ask again.",
};
const ON_FILE = {
  pending: { es: 'INE recibida', en: 'ID (INE) received' },
  verified: { es: 'INE verificada', en: 'ID (INE) verified' },
};

beforeEach(() => vi.clearAllMocks());

describe.each(['pending', 'verified'] as const)('KycSection · `%s` sin archivo', (kycStatus) => {
  it.each(['es', 'en'] as const)('%s: dice «Sin INE», nunca «verificada», y se puede subir', async (locale) => {
    getKyc.mockResolvedValue(kyc({ kycStatus }));
    const { container } = renderWithProviders(<KycSection />, locale);
    const t = locale === 'es'
      ? { none: 'Sin INE en tu expediente', front: 'INE — frente', save: 'Guardar', never: /verificada|en revisión|no tienes que hacer nada|no volveremos a pedirte/i }
      : { none: 'No ID (INE) on file', front: 'ID (INE) — front', save: 'Save', never: /verified|under review|nothing else|won't ask for your ID again/i };
    expect(await screen.findByText(t.none)).toBeInTheDocument();
    expect(screen.getByText(t.front)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t.save })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(t.never);
  });

  it.each(['es', 'en'] as const)('%s: su texto es el de la cuenta sin archivo, no el de quien nunca subió', async (locale) => {
    getKyc.mockResolvedValue(kyc({ kycStatus }));
    renderWithProviders(<KycSection />, locale);
    expect(await screen.findByText(NO_FILE[locale])).toBeInTheDocument();
    expect(screen.queryByText(NEVER_UPLOADED[locale])).toBeNull();
  });

  it.each(['es', 'en'] as const)('%s: con archivo, ninguno de los dos', async (locale) => {
    getKyc.mockResolvedValue(kyc({ kycStatus, ineOnFile: true }));
    renderWithProviders(<KycSection />, locale);
    await screen.findByText(ON_FILE[kycStatus][locale]);
    expect(screen.queryByText(NO_FILE[locale])).toBeNull();
    expect(screen.queryByText(NEVER_UPLOADED[locale])).toBeNull();
  });
});

describe('KycSection · quien nunca subió nada (`none`)', () => {
  it.each(['es', 'en'] as const)('%s: sigue leyendo lo de siempre', async (locale) => {
    getKyc.mockResolvedValue(kyc({ kycStatus: 'none' }));
    renderWithProviders(<KycSection />, locale);
    expect(await screen.findByText(NEVER_UPLOADED[locale])).toBeInTheDocument();
    expect(screen.queryByText(NO_FILE[locale])).toBeNull();
  });
});
