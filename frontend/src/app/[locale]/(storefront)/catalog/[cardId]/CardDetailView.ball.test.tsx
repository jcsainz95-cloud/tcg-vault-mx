/**
 * §BALL-25 / CF-8 · ficha pública con una opción por patrón. La fixture es la que alimenta las capturas
 * (`docs/mockups/ball-ficha-390.png`): UNA carta real (Noctowl 78, Prismatic Evolutions) y, por versión, rótulo, precio y
 * stock de la MISMA opción (precio = `fromPriceCents`), con la forma que publica el servidor (`optionKey = version.key = en.<code>`).
 */
import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { formatMoneyCents } from '@/lib/format';
import { mockGroupedDetail } from '@/lib/mock/fixtures';
import { CardDetailView } from './CardDetailView';

vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...p}>
      {children}
    </a>
  ),
}));

const ID = 'c-ball-noctowl-078';

describe('BALL-25 · coherencia de la fixture de capturas', () => {
  const d = mockGroupedDetail(ID);
  const versions = d.versions ?? [];

  it('es UNA carta real: nombre, número, set y código coinciden con Noctowl 78 de Prismatic Evolutions', () => {
    expect(d.card).toMatchObject({ name: 'Noctowl', number: '78', setName: 'Prismatic Evolutions', setPtcgoCode: 'PRE', setId: 'sv8pt5' });
    expect(d.card.imageLargeUrl).toContain('/sv8pt5/78');
  });

  it('una opción por patrón con `optionKey` = `version.key` = `en.<code>`, distinta de la base', () => {
    expect(versions.map((v) => v.optionKey)).toEqual(['en', 'en.poke_ball', 'en.master_ball']);
    for (const v of versions) expect(v.optionKey).toBe(v.version.key);
    expect(new Set(versions.map((v) => v.optionKey)).size).toBe(versions.length);
  });

  it('cada opción: su precio = `fromPriceCents` = el del grupo de su versión; su stock = piezas de SU versión (no suma)', () => {
    const stock = Object.fromEntries(versions.map((v) => [v.optionKey, v.stockCount]));
    expect(stock).toEqual({ en: 3, 'en.poke_ball': 2, 'en.master_ball': 1 });
    for (const v of versions) {
      const g = d.listings.filter((l) => l.version.key === v.version.key && (l.version.pattern?.code ?? null) === (v.version.pattern?.code ?? null));
      expect(g).toHaveLength(1);
      expect(g[0].displayPriceCents).toBe(v.fromPriceCents);
      expect(g[0].stockCount).toBe(v.stockCount);
      const units = d.units.filter((u) => u.version.key === v.version.key);
      expect(units).toHaveLength(v.stockCount);
      expect(Math.min(...units.map((u) => u.displayPriceCents ?? Infinity))).toBe(v.fromPriceCents);
    }
    const price = Object.fromEntries(versions.map((v) => [v.optionKey, v.fromPriceCents]));
    expect(price['en.master_ball']).toBeGreaterThan(price['en.poke_ball']);
    expect(price['en.poke_ball']).toBeGreaterThan(price.en);
  });

  it.each(['es', 'en'] as const)('%s: «Ejemplares disponibles» nombra el patrón; la fila normal dice «Reverse normal»; la Ball se compra', (locale) => {
    renderWithProviders(<CardDetailView cardId={ID} initialData={d} />, locale);
    const normal = locale === 'es' ? 'Reverse normal' : 'Regular reverse';
    const pokeName = 'Poké Ball';
    const text = () => document.body.textContent ?? '';
    // base elegida por defecto: su fila dice «Reverse normal»
    const rows = () => screen.getAllByText(/RAW · NM/i).map((e) => e.textContent ?? '');
    expect(rows().some((r) => r.toUpperCase().includes(normal.toUpperCase()))).toBe(true);
    fireEvent.click(document.querySelector('[data-testid="version-pill"][data-option-key="en.poke_ball"]')!);
    expect(rows().some((r) => r.toUpperCase().includes(pokeName.toUpperCase()))).toBe(true);
    expect(screen.getByTestId('pattern-badge').textContent).toBe(pokeName);
    // y se puede agregar al carrito (CTA presente en la fila de la versión elegida)
    const cta = within(document.body).getAllByRole('button').filter((b) => /carrito|cart/i.test(b.textContent ?? ''));
    expect(cta.length).toBeGreaterThan(0);
    const pb = versions.find((v) => v.optionKey === 'en.poke_ball')!;
    expect(text()).toContain(formatMoneyCents(pb.fromPriceCents, locale));
  });
});
