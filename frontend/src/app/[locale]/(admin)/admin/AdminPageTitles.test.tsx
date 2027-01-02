import { describe, it, expect, vi } from 'vitest';
import type { ComponentType, ReactNode } from 'react';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import es from '../../../../../messages/es.json';
import en from '../../../../../messages/en.json';
import { P66_3_CODE_RE, flatten, p66_3Offenders } from '@/lib/i18n-p66-3.testkit';

/**
 * # §37.2 (P-66 I2) — el menú del panel rotula por NOMBRE, y cada página se titula igual
 *
 * - **P66-1** ningún rótulo de `admin.modules.*` casa con `/^M\d/` (ni contiene un código M-n).
 * - **P66-2** para cada entrada del menú, el `h1` de su página es `t('admin.modules.<key>')`,
 *   carácter por carácter — una prueba por ruta. (Medido en P-66: difería en 6 de 12.)
 * - **P66-3** `grep -nE '\bM1?[0-9]\b' messages/{es,en}.json` = 0: un texto que dice «se enciende
 *   en M10» cuando el menú ya no dice «M10» manda al operador a buscar algo que no existe.
 * - El menú de §37.2b, en su orden y con sus grupos, y SÚPER donde el dueño lo dejó.
 */

vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }),
}));

const pathState = vi.hoisted(() => ({ pathname: '/admin' }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => pathState.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, children, ...props }: { href: unknown; children: ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...props}>
      {children}
    </a>
  ),
}));

// eslint-disable-next-line import/first
import { AdminSidebar, ADMIN_MENU_ITEMS } from '@/components/layout/AdminSidebar';
// eslint-disable-next-line import/first
import DashboardPage from './page';
// eslint-disable-next-line import/first
import M1Page from './m1/page';
// eslint-disable-next-line import/first
import M2Page from './m2/page';
// eslint-disable-next-line import/first
import M2BountiesPage from './m2/bounties/page';
// eslint-disable-next-line import/first
import { M3View } from './m3/M3View';
// eslint-disable-next-line import/first
import { parseRefundReview } from './m3/filters';
// eslint-disable-next-line import/first
import { M4View } from './m4/M4View';
// eslint-disable-next-line import/first
import { VaultAccessoryMissingView } from './m4/faltantes/VaultAccessoryMissingView';
// eslint-disable-next-line import/first
import { parseM4Tab } from './m4/tabs';
// eslint-disable-next-line import/first
import M5Page from './m5/page';
// eslint-disable-next-line import/first
import M6Page from './m6/page';
import { FinanceScreen } from '@/components/reports/dashboard/screens/Finance';
import { InventoryScreen } from '@/components/reports/dashboard/screens/Inventory';
import { OperationsScreen } from '@/components/reports/dashboard/screens/Operations';
import { PurchasesScreen } from '@/components/reports/dashboard/screens/Purchases';
import { SalesScreen } from '@/components/reports/dashboard/screens/Sales';
import { SummaryScreen } from '@/components/reports/dashboard/screens/Summary';
import { DEFAULT_STATE } from '@/lib/reports/dashboard/state';
// eslint-disable-next-line import/first
import { SuperAdminOnly } from '@/components/domain/SuperAdminOnly';
// eslint-disable-next-line import/first
import M10Page from './m10/page';
// eslint-disable-next-line import/first
import M11Page from './m11/page';
// eslint-disable-next-line import/first
import AccessoriesPage from './accessories/page';
// eslint-disable-next-line import/first
import M12Page from './m12/page';
// eslint-disable-next-line import/first
import VaultsPage from './vaults/page';
import PatternReviewPage from './pattern-review/page';
import FotoPage from './foto/page';
// eslint-disable-next-line import/first
import { RefundsView } from './refunds/RefundsView';
// eslint-disable-next-line import/first
import { parseRefundsTab } from './refunds/tabs';
// eslint-disable-next-line import/first
import { SpendAlertsView } from './spend-alerts/SpendAlertsView';
// eslint-disable-next-line import/first
import { CardShowModule } from './card-show/CardShowModule';
import { SuppliersAdminView } from './proveedores/SuppliersAdminView';
// eslint-disable-next-line import/first
import { MarketingView } from './marketing/MarketingView';
// eslint-disable-next-line import/first
import DiscountCodesPage from './codes/page';
// eslint-disable-next-line import/first
import { parseMktUrl } from './marketing/url-state';

/**
 * Fusión release-s5: `m4/page.tsx` pasó a componente de SERVIDOR asíncrono (lee `?tab=`), que el render
 * de cliente de la prueba no monta. Se mide lo que esa página devuelve sin `?tab=`: la misma vista con la
 * misma pestaña por defecto (`parseM4Tab(undefined)`).
 */
function M4Page() {
  return <M4View initialTab={parseM4Tab(undefined)} />;
}

/** v4.10 (§37.20): `refunds/page.tsx` también es de servidor asíncrono; se mide lo que devuelve sin `?tab=`. */
function RefundsPage() {
  return <RefundsView initialTab={parseRefundsTab(undefined)} />;
}

/** v4.20 (§43.19.8): `spend-alerts/page.tsx` también es de servidor asíncrono (lee los filtros); se mide sin ellos. */
function SpendAlertsPage() {
  return <SpendAlertsView />;
}

/** §CARDSHOW.15: `card-show/page.tsx` es de servidor asíncrono (lee `?tab=`) y va tras `SuperAdminOnly`; se mide así. */
function CardShowPage() {
  return (
    <SuperAdminOnly>
      <CardShowModule />
    </SuperAdminOnly>
  );
}

/** §MKT-UX.1: `marketing/page.tsx` es de servidor asíncrono (lee `?pantalla=`…); se mide sin parámetros. */
function MarketingPage() {
  return <MarketingView initial={parseMktUrl({})} />;
}

/** v4.12 (§40.3 b): `m3/page.tsx` también es de servidor asíncrono (lee `?refundReview=`); se mide sin el parámetro. */
function M3Page() {
  return <M3View initialRefundReview={parseRefundReview(undefined)} />;
}

/** §AN-UX.1: `m9/page.tsx` también es de servidor asíncrono (lee el estado de «Ventas»); se mide sin él. */
function M9Page() {
  return (
    <SuperAdminOnly>
      <SalesScreen initial={DEFAULT_STATE} notice={null} />
    </SuperAdminOnly>
  );
}

/** §REPORTES-CEO F1: `m7/page.tsx` ahora es de servidor asíncrono (lee `?from=&to=`); se mide la vista sin rango. */
function M7Page() {
  return (
    <SuperAdminOnly>
      <FinanceScreen initial={DEFAULT_STATE} notice={null} />
    </SuperAdminOnly>
  );
}

/** §REPORTES-CEO F1: las páginas de `reportes/*` son de servidor (leen `?preset=`); se mide la vista con el periodo por defecto. */
function BoardPage() {
  return (
    <SuperAdminOnly>
      <SummaryScreen initial={DEFAULT_STATE} notice={null} />
    </SuperAdminOnly>
  );
}
function PurchasesPage() {
  return (
    <SuperAdminOnly>
      <PurchasesScreen initial={DEFAULT_STATE} notice={null} />
    </SuperAdminOnly>
  );
}
function StockPage() {
  return <InventoryScreen initial={DEFAULT_STATE} notice={null} />;
}
function OpsPage() {
  return <OperationsScreen initial={DEFAULT_STATE} notice={null} />;
}

/** La página que sirve cada `href` del menú (la misma que monta el App Router). */
const PAGES: Record<string, ComponentType> = {
  '/admin': DashboardPage,
  '/admin/m1': M1Page,
  '/admin/m2': M2Page,
  '/admin/m2/bounties': M2BountiesPage,
  '/admin/m3': M3Page,
  '/admin/m4': M4Page,
  '/admin/m4/faltantes': VaultAccessoryMissingView,
  '/admin/m5': M5Page,
  '/admin/m6': M6Page,
  '/admin/m7': M7Page,
  '/admin/m9': M9Page,
  '/admin/reportes': BoardPage,
  '/admin/reportes/compras': PurchasesPage,
  '/admin/reportes/inventario': StockPage,
  '/admin/reportes/operacion': OpsPage,
  '/admin/m10': M10Page,
  '/admin/m11': M11Page,
  '/admin/accessories': AccessoriesPage,
  '/admin/m12': M12Page,
  '/admin/foto': FotoPage,
  '/admin/vaults': VaultsPage,
  '/admin/pattern-review': PatternReviewPage,
  '/admin/refunds': RefundsPage,
  '/admin/spend-alerts': SpendAlertsPage,
  '/admin/card-show': CardShowPage,
  '/admin/proveedores': SuppliersAdminView,
  '/admin/marketing': MarketingPage,
  '/admin/codes': DiscountCodesPage,
};

const MODULES_ES = es.admin.modules as Record<string, string>;
const MODULES_EN = en.admin.modules as Record<string, string>;

describe('§37.2 · P66-1 — los rótulos del menú no llevan código M-n', () => {
  it.each([
    ['es', MODULES_ES],
    ['en', MODULES_EN],
  ] as const)('%s: ningún `admin.modules.*` empieza por M\\d ni contiene un código', (_locale, modules) => {
    for (const [key, label] of Object.entries(modules)) {
      expect(label, `admin.modules.${key}`).not.toMatch(/^M\d/);
      expect(label, `admin.modules.${key}`).not.toMatch(P66_3_CODE_RE);
    }
  });
});

describe('§37.2 · P66-3 — barrido de copy: ningún texto cita un código «M-n», «AG-n» ni «AV-n»', () => {
  // Barre VALORES, no líneas: las claves `admin.m10.spend.kind.AG-n` no son texto visible. Patrón único en
  // `lib/i18n-p66-3.testkit` (caza «M-1» con y sin guion; el grep `\bM1?[0-9]\b` no lo cazaba).
  it.each([
    ['es', es],
    ['en', en],
  ] as const)('messages/%s.json: 0 textos con código', (locale, cat) => {
    expect(p66_3Offenders(locale, flatten(cat))).toEqual([]);
  });
});

describe('§37.2b — el menú: grupos, orden, nombres y SÚPER', () => {
  const EXPECTED: Array<[group: string | null, href: string, es: string, en: string, superTag: boolean]> = [
    // §REPORTES-CEO F1: «Resumen» → «Inicio» y «Ventas» (m3) → «Pedidos», solos arriba (sin rótulo de grupo).
    [null, '/admin', 'Inicio', 'Home', false],
    [null, '/admin/m3', 'Pedidos', 'Orders', false],
    ['Día a día', '/admin/m5', 'Solicitudes de venta', 'Sell requests', false],
    // RF-1 (§37.20): UNA entrada «Reembolsos», SÚPER; ⛔ ninguna entrada a `/admin/manual-refunds`.
    ['Día a día', '/admin/refunds', 'Reembolsos', 'Refunds', true],
    // v4.20 (§43.19.8, GAS-1): «Avisos de gasto», SÚPER, justo tras «Reembolsos».
    ['Día a día', '/admin/spend-alerts', 'Avisos de gasto', 'Spending alerts', true],
    // «Pedidos por preparar»: elección del dueño (HECHOS.md, 2026-09-29). Menú y `h1` salen de `admin.modules.m4`.
    ['Día a día', '/admin/m4', 'Pedidos por preparar', 'Orders to prepare', false],
    // §2.6d (BWA-36): faltantes de accesorios por reembolsar, staff; el botón es SÚPER dentro de la vista.
    ['Día a día', '/admin/m4/faltantes', 'Faltantes por reembolsar', 'Missing items to refund', false],
    // §REPORTES-CEO F1: el grupo «Reportes», en el orden de la junta. Dinero = SÚPER; Inventario y Operación también los ve el operador.
    ['Reportes', '/admin/reportes', 'Resumen', 'Summary', true],
    ['Reportes', '/admin/m7', 'Finanzas', 'Finance', true],
    ['Reportes', '/admin/m9', 'Ventas', 'Sales', true],
    ['Reportes', '/admin/reportes/compras', 'Compras a vendedores', 'Buying from sellers', true],
    ['Reportes', '/admin/reportes/inventario', 'Inventario', 'Inventory', false],
    ['Reportes', '/admin/reportes/operacion', 'Operación', 'Operations', false],
    // §MKT-UX.1 / §MKT.G.7: «Marketing», súper-admin.
    ['Reportes', '/admin/marketing', 'Marketing', 'Marketing', true],
    // F-26 (§PNL.10.7 · §60.8): «Disputas» sale del menú; su fila sale de este candado en el MISMO commit.
    ['Existencias', '/admin/m1', 'Inventario (editar)', 'Inventory (edit)', false],
    ['Existencias', '/admin/m11', 'Sellado', 'Sealed', false],
    // §AC-UX.9 (accesorios): justo tras «Sellado», operador+ (sin SÚPER).
    ['Existencias', '/admin/accessories', 'Accesorios', 'Accessories', false],
    // §FOTO: cámara del celular (alta y cotizador), operador+ (sin SÚPER).
    ['Existencias', '/admin/foto', 'Alta y cotizador por foto', 'Add stock and quote by photo', false],
    ['Existencias', '/admin/vaults', 'Bóvedas de clientes', 'Customer vaults', false],
    // §BALL: «Revisión de versiones», SÚPER, tras «Bóvedas de clientes».
    ['Existencias', '/admin/pattern-review', 'Revisión de versiones', 'Version review', true],
    ['Tienda', '/admin/m2', 'Catálogo y precios', 'Catalog & pricing', true],
    ['Tienda', '/admin/m2/bounties', 'Bounties', 'Bounties', true],
    ['Tienda', '/admin/m12', 'Meta Battle Decks', 'Meta Battle Decks', false],
    // §DSC-UX.5: «Códigos de descuento», SÚPER, al final de «Tienda» (solo el dueño crea códigos, [D6]).
    ['Tienda', '/admin/codes', 'Códigos de descuento', 'Discount codes', true],
    // §FICHA-CLIENTE.13: el operador abre Usuarios (clientes y su ficha, sin acciones de gestión): ya no es SÚPER.
    ['Administración', '/admin/m6', 'Usuarios', 'Users', false],
    ['Administración', '/admin/m10', 'Configuración', 'Settings', true],
    // §CARDSHOW.15: «Card Show», súper-admin (captura de leads/preinscritos, PII).
    ['Administración', '/admin/card-show', 'Card Show', 'Card Show', true],
    ['Administración', '/admin/proveedores', 'Proveedores', 'Suppliers', false],
  ];

  it('el orden de las entradas es el de la tabla de §37.2b', () => {
    expect(ADMIN_MENU_ITEMS.map((i) => i.href)).toEqual(EXPECTED.map((e) => e[1]));
  });

  it('en el DOM: «Inicio» y «Pedidos» sin rótulo de grupo, luego los cinco grupos en orden, cada entrada con su nombre y SÚPER donde toca', () => {
    pathState.pathname = '/admin';
    renderWithProviders(<AdminSidebar />, 'es');
    const links = screen.getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(EXPECTED.map((e) => e[1]));
    EXPECTED.forEach(([, href, label, , superTag], i) => {
      const link = links[i];
      expect(link.getAttribute('href')).toBe(href);
      // Nombre primero; «SÚPER» es una segunda etiqueta, no parte del nombre.
      expect(link.firstElementChild?.textContent).toBe(label);
      expect(link.textContent?.includes('Súper')).toBe(superTag);
    });
    // Cabeceras de grupo: exactamente las cinco, en orden, y ninguna encima de «Inicio».
    const nav = screen.getByRole('navigation');
    const groupLabels = Array.from(nav.querySelectorAll(':scope > div > p')).map((p) => p.textContent);
    expect(groupLabels).toEqual(['Día a día', 'Reportes', 'Existencias', 'Tienda', 'Administración']);
    expect(nav.querySelector(':scope > div:first-child > p')).toBeNull();
  });

  it('RF-1 (§37.20): una sola entrada de reembolsos, entre «Solicitudes de venta» y «Avisos de gasto» (v4.20); ninguna a la lista vieja', () => {
    pathState.pathname = '/admin';
    renderWithProviders(<AdminSidebar />, 'es');
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href') ?? '');
    // 17 entradas antes de §37.20 (dos de reembolsos) ⇒ 16; F-26 retira «Disputas» ⇒ 15; v4.20 añade «Avisos de gasto» ⇒ 16
    // (merge panel+skydropx: ambas intenciones). §AC-UX.9 añade «Accesorios» ⇒ 17. §CARDSHOW.15 añade «Card Show» ⇒ 18.
    // §MKT-UX.1 añade «Marketing» ⇒ 19. §DSC-UX.5 añade «Códigos de descuento» ⇒ 20.
    expect(hrefs).toHaveLength(28); // §BALL +1 (Revisión de versiones); §FOTO +1 (Foto); §REPORTES-CEO F1: +4 (Junta, Compras, Inventario, Operación; m3, m7, m9 y Marketing ya estaban)
    expect(hrefs.filter((h) => h.startsWith('/admin/manual-refunds'))).toEqual([]);
    const refunds = screen.getAllByRole('link').filter((a) => /Reembolsos/.test(a.textContent ?? ''));
    expect(refunds.map((a) => a.getAttribute('href'))).toEqual(['/admin/refunds']);
    const i = hrefs.indexOf('/admin/refunds');
    expect([hrefs[i - 1], hrefs[i + 1]]).toEqual(['/admin/m5', '/admin/spend-alerts']);
  });

  it('en inglés, los mismos nombres de la tabla', () => {
    pathState.pathname = '/admin';
    renderWithProviders(<AdminSidebar />, 'en');
    const links = screen.getAllByRole('link');
    EXPECTED.forEach(([, , , label], i) => expect(links[i].firstElementChild?.textContent).toBe(label));
  });
});

describe('§37.2 · P66-2 — el `h1` de cada página es su rótulo del menú, carácter por carácter', () => {
  // En los DOS idiomas: un `h1` que leyera otra clave (o un literal) coincidiría en `es` por
  // casualidad y divergiría en `en` — el candado solo muerde si mide los dos.
  const CASES = (['es', 'en'] as const).flatMap((locale) =>
    ADMIN_MENU_ITEMS.map((i) => [locale, i.href, i.key] as const),
  );
  it.each(CASES)('%s %s', async (locale, href, key) => {
    const Page = PAGES[href];
    expect(Page, `falta la página de ${href} en el mapa del candado`).toBeDefined();
    pathState.pathname = href;
    renderWithProviders(<Page />, locale);
    const h1 = await screen.findByRole('heading', { level: 1 });
    expect(h1.textContent).toBe((locale === 'es' ? MODULES_ES : MODULES_EN)[key]);
  });
});

describe('§37.2d — Reportes: sin «beta cerrada» ni metas N/X/Y/Z', () => {
  // §REPORTES-CEO F1: la pestaña «Actividad» (y con ella `admin.m9.metrics`) desapareció; el barrido sigue vigente.
  it('ningún texto de Reportes (ventas ni reportes) habla de beta cerrada ni de metas N/X/Y/Z', () => {
    const all = JSON.stringify(es.admin.m9) + JSON.stringify(en.admin.m9) + JSON.stringify(es.admin.reports) + JSON.stringify(en.admin.reports);
    expect(all).not.toMatch(/beta cerrada|closed.beta|N\/X\/Y\/Z/i);
  });
});
