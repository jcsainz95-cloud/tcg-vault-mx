import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

import { TrackingLinkNeutralState } from './TrackingLinkNeutralState';

/** SPEI-PANTALLA SP-26: la pantalla neutra (igual para todo rechazo) invita a reabrir el enlace del correo. */
describe.each([
  ['es', 'Si tienes el correo de tu pedido, abre de nuevo su enlace.'],
  ['en', 'If you have your order email, open its link again.'],
] as const)('SP-26 (%s)', (locale, text) => {
  it.each(['token-rechazado', undefined])('con token=%s', (token) => {
    renderWithProviders(<TrackingLinkNeutralState token={token} />, locale);
    expect(screen.getByText(text, { exact: true })).toBeInTheDocument();
  });
});
