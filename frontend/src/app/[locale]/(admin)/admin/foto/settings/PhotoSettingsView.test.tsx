import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import es from '../../../../../../../messages/es.json';

const patch = vi.fn();
vi.mock('@/lib/api/photo', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/photo')>()),
  getPhotoSettings: async () => ({ photo_max_copies_per_card: 10 }),
  patchPhotoSettings: (b: unknown) => patch(b),
}));
vi.mock('@/i18n/navigation', () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { PhotoSettingsView } from './PhotoSettingsView';

function view() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="es" messages={es}><PhotoSettingsView /></NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe('§FOTO-STOCK · ajuste del tope (FS-6)', () => {
  it('rango 1..1000: 0, 1001 y no enteros no se envían; 25 sí', async () => {
    patch.mockResolvedValue({ photo_max_copies_per_card: 25 });
    view();
    const input = (await screen.findByLabelText('Máximo de copias por carta (alta lo muestra; la compra pública y el cotizador lo aplican)')) as HTMLInputElement;
    expect(input.value).toBe('10');
    for (const bad of ['0', '1001', '2.5', '']) {
      fireEvent.change(input, { target: { value: bad } });
      expect((screen.getByTestId('settings-save') as HTMLButtonElement).disabled).toBe(true);
    }
    fireEvent.change(input, { target: { value: '25' } });
    fireEvent.click(screen.getByTestId('settings-save'));
    await waitFor(() => expect(patch).toHaveBeenCalledWith({ photo_max_copies_per_card: 25 }));
    expect(await screen.findByTestId('settings-saved')).toBeTruthy();
  });
});
