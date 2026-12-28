import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import { useErrorMessage } from './QueryState';

/** §MESA-ALZA-TOTAL: `422 INE_REQUIRED` de oferta/autorización elige texto por `details.reason`. */
function Shown({ reason }: { reason: string }) {
  const msg = useErrorMessage('operator');
  return <p>{msg(new ApiClientError(422, { code: 'INE_REQUIRED', message: 'x', details: { sellRequestId: 's', grossCents: 340000, reason } }))}</p>;
}

describe('oferta sin INE válida', () => {
  it.each([
    ['es', 'rejected', /^La oferta no salió: la INE del vendedor está rechazada/],
    ['en', 'rejected', /^The offer was not sent: the seller's ID was rejected/],
    ['es', 'missing', /esta solicitud la requiere\. No se guardó nada y este intento no le envió ningún aviso/],
    ['en', 'missing', /this request requires it\. Nothing was saved and this attempt sent them nothing/],
  ] as const)('%s · %s', (locale, reason, text) => {
    renderWithProviders(<Shown reason={reason} />, locale);
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
