import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import es from '../../../../../../../messages/es.json';
import en from '../../../../../../../messages/en.json';

const patch = vi.fn();
vi.mock('@/lib/api/photo', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/photo')>()),
  getPhotoSettings: async () => ({ photo_max_copies_per_card: 10 }),
  patchPhotoSettings: (b: unknown) => patch(b),
}));
vi.mock('@/i18n/navigation', () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { PhotoSettingsView } from './PhotoSettingsView';

function view(locale: 'es' | 'en' = 'es') {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale={locale} messages={locale === 'es' ? es : en}><PhotoSettingsView /></NextIntlClientProvider>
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

  it('FS-24 · máximo de solicitudes abiertas: default 3, rango 1..20, PATCH parcial solo con lo tocado', async () => {
    patch.mockReset();
    patch.mockResolvedValue({ photo_max_copies_per_card: 10, buylist_max_open_requests: 5 });
    view();
    const input = (await screen.findByLabelText('Máximo de solicitudes de venta abiertas por cliente')) as HTMLInputElement;
    expect(input.value).toBe('3'); // fila ausente ⇒ 3
    for (const bad of ['0', '21', '2.5', '']) {
      fireEvent.change(input, { target: { value: bad } });
      expect((screen.getByTestId('settings-save') as HTMLButtonElement).disabled).toBe(true);
    }
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.click(screen.getByTestId('settings-save'));
    await waitFor(() => expect(patch).toHaveBeenCalledWith({ buylist_max_open_requests: 5 }));
  });

  it('la etiqueta existe en inglés', async () => {
    view('en');
    expect(await screen.findByLabelText('Maximum open sell requests per customer')).toBeTruthy();
  });
});
