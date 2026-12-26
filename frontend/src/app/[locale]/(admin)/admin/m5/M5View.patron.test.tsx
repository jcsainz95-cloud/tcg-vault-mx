import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithIntl, renderWithProviders } from '@/test/render';
import type { AdminSellItemDTO, BuylistPatternDTO, BuylistStampDTO } from '@/types/contract';
import { M5View } from './M5View';
import { ReceivedVersionSelector } from './ReceivedVersion';
import * as api from '@/lib/api';

/**
 * §PATRON-COMPRA criterio 19 · mesa, línea declarada Poké Ball: «declarado» marca Poké Ball y cada versión se puede elegir y
 * viaja. Datos como los manda el servidor (9d): `pattern` con `productId`, `stamp` `null`, y `pattern` en `versions[]` y
 * `versionOptions[]`. El spy HACE DE SERVIDOR sobre el servidor falso.
 */
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="#">{children}</a>,
}));

const POKE: BuylistPatternDTO = { productId: 610001, code: 'poke_ball', label: 'Poke Ball Pattern' };
const MASTER: BuylistPatternDTO = { productId: 610002, code: 'master_ball', label: 'Master Ball Pattern' };
const version = (pattern: BuylistPatternDTO | null, offerCents: number) => ({
  key: pattern ? `en.${pattern.productId}` : 'en',
  language: 'en' as const,
  stamp: null,
  pattern,
  offerCents,
});
const VERSIONS = [version(null, 1000), version(POKE, 5000), version(MASTER, 9000)];

let target = '';
beforeEach(() => {
  vi.restoreAllMocks();
  target = '';
  const original = api.getAdminBuylist;
  vi.spyOn(api, 'getAdminBuylist').mockImplementation(async (f) => {
    const res = await original(f);
    return {
      ...res,
      data: res.data.map((r) => ({
        ...r,
        items: r.items.map((it) => {
          const open = (r.status === 'recibida' || r.status === 'verificacion') && ['cotizada', 'recibida', 'verificacion'].includes(it.itemStatus);
          if (!target && open && it.offerDecision !== 'skip') target = it.id;
          if (it.id !== target) return it;
          return {
            ...it,
            language: 'en' as const,
            stamp: null,
            pattern: POKE,
            receivedVersionSet: false,
            versions: VERSIONS.map((v) => ({ ...v, reason: null })),
            versionOptions: VERSIONS.map((v) => ({ ...v, reason: null })),
          };
        }),
      })),
    };
  });
});

async function openRow(locale: 'es' | 'en') {
  const spy = vi.spyOn(api, 'decideBuylistItem').mockResolvedValue({} as never);
  renderWithProviders(<M5View />, locale);
  fireEvent.click(await screen.findByRole('tab', { name: locale === 'es' ? /^Verificando/ : /^Verifying/ }));
  const box = await waitFor(() => screen.getByTestId(`received-version-${target || 'sin-fila'}`), { timeout: 8000 });
  const approve = () =>
    screen.getAllByRole('button', { name: locale === 'es' ? /^Aprobar (al pactado|lo que llegó)$/ : /^Approve (at agreed price|what arrived)$/ })[0] as HTMLButtonElement;
  const option = (v: number | 'normal') => box.querySelector<HTMLButtonElement>(`button[data-stamp="${v}"]`)!;
  return { spy, box, approve, option };
}

describe('M5 recepción · línea declarada con patrón (§PATRON-COMPRA 19)', () => {
  it.each([
    ['es', 'declarado'],
    ['en', 'declared'],
  ] as const)('%s · tres opciones, «declarado» en Poké Ball y ninguna preelegida', async (locale, mark) => {
    const { box, approve, option } = await openRow(locale);
    const all = Array.from(box.querySelectorAll<HTMLButtonElement>('button[data-stamp]'));
    expect(all.map((b) => b.dataset.stamp)).toEqual(['normal', '610001', '610002']);
    expect(option(610001).textContent).toBe(`Poké Ball${mark}`);
    expect(option(610002).textContent).toBe('Master Ball');
    expect(option('normal').textContent).toBe('Normal');
    expect(all.filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(0);
    fireEvent.click(box.querySelector('button[data-lang="en"]')!);
    expect(approve()).toBeDisabled();
  });

  it.each([
    ['el declarado', 610001 as const, 610001, false],
    ['el otro patrón', 610002 as const, 610002, true],
    ['Normal', 'normal' as const, null, true],
  ])('elegir %s habilita aprobar (al pactado o lo que llegó) y viaja su producto', async (_n, pick, sent, differs) => {
    const { spy, box, approve, option } = await openRow('es');
    fireEvent.click(box.querySelector('button[data-lang="en"]')!);
    fireEvent.click(option(pick));
    expect(option(pick)).toHaveAttribute('aria-pressed', 'true');
    expect(box.textContent?.includes('Distinto de lo declarado (Inglés · Poké Ball)')).toBe(differs);
    expect(approve()).not.toBeDisabled();
    expect(approve().textContent).toBe(differs ? 'Aprobar lo que llegó' : 'Aprobar al pactado');
    fireEvent.click(approve());
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][1]).toEqual({ decision: 'approve', receivedLanguage: 'en', receivedProductId: sent, expectedRevisionProposedAt: null });
  });
});

describe('selector de la mesa · desempate 9c', () => {
  const stamp = (productId: number, type: string, label: string): BuylistStampDTO => ({ productId, type, label });
  const render = (stamps: BuylistStampDTO[], o: Partial<AdminSellItemDTO> = {}) => {
    renderWithIntl(
      <ReceivedVersionSelector
        item={{ id: 'i1', card: { name: 'Carta' }, language: 'en', stamp: stamps[0], versions: stamps.map((s) => ({ ...version(null, 1), key: String(s.productId), stamp: s, reason: null })), ...o } as AdminSellItemDTO}
        pick={{ language: 'en', productId: stamps[1]?.productId }}
        onChange={() => {}}
      />,
    );
    return Array.from(document.querySelectorAll('button[data-stamp]')).map((b) => b.textContent);
  };

  it('rótulos distintos: quedan como hoy, y «declarado / llegó» usa la regla de dos lados', () => {
    expect(render([stamp(1, 'prize_pack', 'Prize Pack'), stamp(2, 'league', 'Liga 2025')])).toEqual(['Normal', 'Prize Packdeclarado', 'Liga 2025']);
    expect(screen.getByTestId('received-version-mismatch-i1').textContent).toContain('(Inglés · De liga (Prize Pack) · Prize Pack)');
  });

  it('mismo rótulo y tipos distintos: tipo largo y rótulo', () => {
    expect(render([stamp(1, 'prize_pack', 'Promo'), stamp(2, 'league', 'Promo')])).toEqual([
      'Normal',
      'De liga (Prize Pack) · Promodeclarado',
      'De liga (promo de la Liga) · Promo',
    ]);
  });

  it('mismo tipo y rótulo: además la referencia', () => {
    expect(render([stamp(1, 'league', 'Promo'), stamp(2, 'league', 'Promo')])).toEqual([
      'Normal',
      'De liga (promo de la Liga) · Promo (ref. 1)declarado',
      'De liga (promo de la Liga) · Promo (ref. 2)',
    ]);
  });
});
