import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import es from '../../../../messages/es.json';
import en from '../../../../messages/en.json';
import { KycSection } from './KycSection';

/** §CREDITO-TIENDA: la ayuda de la CLABE en «Mi cuenta» según `quote-policy`. */
const getBuylistQuotePolicy = vi.fn();
vi.mock('@/lib/api', () => ({
  getKyc: () => Promise.resolve({ kycStatus: 'none', clabeOnFile: false, ineOnFile: false, clabeUpdatedAt: null }),
  getBuylistQuotePolicy: () => getBuylistQuotePolicy(),
  updateKyc: vi.fn(),
  presignUpload: vi.fn(),
}));

beforeEach(() => getBuylistQuotePolicy.mockReset());

describe('KycSection · ayuda de la CLABE', () => {
  it.each([
    ['es', es, { storeCredit: { bonusPct: 10 } }, es.storeCredit.sell.accountClabeHint],
    ['en', en, { storeCredit: { bonusPct: 10 } }, en.storeCredit.sell.accountClabeHint],
    ['es', es, { storeCredit: null }, es.account.kyc.clabeHint],
    ['en', en, {}, en.account.kyc.clabeHint],
  ] as const)('%s · política %#', async (locale, messages, policy, expected) => {
    getBuylistQuotePolicy.mockResolvedValue(policy);
    renderWithProviders(<KycSection />, locale);
    fireEvent.click(await screen.findByRole('button', { name: messages.account.kyc.clabeChange }));
    await waitFor(() => expect(getBuylistQuotePolicy).toHaveBeenCalled());
    expect(await screen.findByText(expected)).toBeInTheDocument();
  });
});
