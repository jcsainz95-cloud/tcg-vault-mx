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
});
