'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Loader2, X } from 'lucide-react';
import { RoleProvider } from '@/lib/role';
import { isLogoutInProgress, useSession } from '@/lib/session';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { config } from '@/lib/config';
import { buildPasswordChangeRedirect, isPasswordRoute } from '@/lib/account-routes';
import { logout as apiLogout } from '@/lib/api';
import type { Role } from '@/types/contract';
import { LogoTcgHunt } from '@/components/domain/LogoTcgHunt';
import { AdminSidebar } from './AdminSidebar';
import { AdminTopbar } from './AdminTopbar';
import { AdminLockNotice } from './AdminLockNotice';
import { Banner } from '@/components/ui/Banner';

const DASHBOARD_ROUTES = ['/admin/reportes', '/admin/m7', '/admin/m9', '/admin/reportes/compras', '/admin/reportes/inventario', '/admin/reportes/operacion', '/admin/marketing'];

// Roles con acceso al back-office (contrato §0). Un `customer` autenticado NO entra.
const ADMIN_ROLES: Role[] = ['vault_operator', 'super_admin'];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const t = useTranslations('admin');
  const { user, isAuthenticated, ready } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  // En modo real el back-office EXIGE sesión autenticada (el backend deriva el rol
  // del JWT y rechaza con 401 si no hay sesión). En modo mock/demo se deja pasar
  // para poder navegar el back-office sin backend (comportamiento de demostración).
  const requireAuth = !config.useMocks;
  // Además de sesión, en modo real se exige ROL de back-office: un customer logueado
  // NO debe ver el chrome del back-office (defensa de UI; el backend sigue siendo la
  // autoridad y rechaza 403 por rol). En mock/demo el rol lo simula RoleProvider
  // (super_admin por defecto), así que no se aplica aquí.
  const hasAdminRole = !!user && ADMIN_ROLES.includes(user.role);

  /**
   * v1.67 — contraseña temporal BLOQUEANTE (DESIGN_SYSTEM §33.8 paso 3): con la bandera activa, todo
   * el panel rebota a `/admin/account/password?next=<ruta>&reason=required` salvo esa página. Aplica
   * también en modo mock (la bandera vive en la sesión local).
   */
  const mustChange = ready && isAuthenticated && user?.mustChangePassword === true;
  // ⭐ v1.80.9 (§42.6): el aviso de candado solo se consulta con sesión de staff y SIN temporal pendiente.
  const lockNoticeEnabled = ready && isAuthenticated && hasAdminRole && !mustChange;
  const mainRef = useRef<HTMLElement>(null);
  const blocked = mustChange && !isPasswordRoute(pathname);
  // Misma construcción que el interceptor global y que PrivateRouteGuard (F2-3): la página de
  // contraseña del ROL (no una ruta escrita a mano) y el `next` CON su query string.
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? '';
  const fullPath = search ? `${pathname}?${search}` : pathname;

  useEffect(() => {
    if (blocked) {
      const target = buildPasswordChangeRedirect(user?.role, fullPath);
      if (target) router.replace(target);
    }
  }, [blocked, router, fullPath, user?.role]);

  useEffect(() => {
    if (!requireAuth || !ready) return;
    if (!isAuthenticated) {
      // QA2-1 / FE-34: tras un «Cerrar sesión» explícito el llamador ya navega a `/login` limpio; el
      // guard no impone `?next=<módulo recién cerrado>` (lo hacía, y ganaba la carrera).
      if (isLogoutInProgress()) return;
      // Preserva el destino con `next` para volver tras el login; el router de
      // next-intl conserva el locale.
      router.replace({ pathname: '/login', query: { next: pathname } });
    } else if (!hasAdminRole) {
      // Sesión válida pero rol de cliente: fuera del back-office → al storefront.
      router.replace(user?.role === 'supplier' ? '/proveedores' : '/');
    }
  }, [requireAuth, ready, isAuthenticated, hasAdminRole, router, pathname, user?.role]);

  // Mientras no sepamos si hay sesión (o si falta el rol) mostramos carga, NUNCA el
  // contenido del back-office (evita el super_admin falso + 401/403 confuso).
  if (blocked || (requireAuth && (!ready || !isAuthenticated || !hasAdminRole))) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg" aria-busy="true">
        <span className="inline-flex items-center gap-2 font-mono text-sm text-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden />
          {t('authLoading')}
        </span>
      </div>
    );
  }

  return (
    <RoleProvider>
      <div className="flex min-h-dvh bg-bg">
        {/* Sidebar fijo desde lg. Dirección 5a: panel de tinta, sin iconos. */}
        <aside className="hidden w-64 shrink-0 bg-ink lg:block">
          <SidebarBrand />
          <AdminSidebar />
        </aside>

        {/* Drawer móvil */}
        {drawer && (
          <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setDrawer(false)}>
            <div className="absolute inset-0 bg-[rgba(26,26,24,.55)]" />
            <aside
              className="absolute left-0 top-0 h-full w-64 overflow-y-auto bg-ink"
              onClick={(e) => e.stopPropagation()}
            >
              <SidebarBrand onClose={() => setDrawer(false)} />
              <AdminSidebar onNavigate={() => setDrawer(false)} />
              <DrawerAccountFooter onNavigate={() => setDrawer(false)} />
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <AdminTopbar onMenu={() => setDrawer(true)} />
          {/* `tabIndex=-1`: al cerrar el aviso de candado el foco pasa al <main> (no se pierde en el body). */}
          <main ref={mainRef} tabIndex={-1} className="flex-1 px-5 py-8 outline-none lg:px-10">
            <AdminLockNotice enabled={lockNoticeEnabled} onDismissed={() => mainRef.current?.focus()} />
            <DesktopOnlyNotice pathname={pathname} />
            {children}
          </main>
        </div>
      </div>
    </RoleProvider>
  );
}

/**
 * §60.9 f (HECHOS 2026-10-05 (1)): solo «Pedidos por preparar» (`/admin/m4`) está pensada para el celular. En
 * `< lg`, toda otra página del panel lo dice UNA vez arriba, sin cerrar, con el atajo a M4. Se pinta con CSS
 * (`lg:hidden`), ⛔ sin detectar el dispositivo en JS: el servidor no sabe el ancho.
 */
function DesktopOnlyNotice({ pathname }: { pathname: string }) {
  const t = useTranslations('admin.mobile');
  // §FOTO (`API_CONTRACT_FOTO.md` §1): `/admin/foto` nace «celular primero» (cámara); tampoco lleva el aviso.
  // §ALTA-LOTE (AL-5): «Alta por lote» tiene su propia versión de celular.
  // §REPORTES-TABLERO: los 7 reportes se usan en el iPhone.
  if (DASHBOARD_ROUTES.includes(pathname)) return null;
  if (pathname === '/admin/m4' || pathname === '/admin/foto' || pathname === '/admin/foto/uso' || pathname === '/admin/m1/alta') return null;
  return (
    <div className="mb-6 lg:hidden print:hidden" data-testid="admin-desktop-only">
      <Banner variant="info">
        {t.rich('desktopOnly', {
          link: (chunks) => (
            <Link href="/admin/m4" className="underline underline-offset-4 hover:text-accent">
              {chunks}
            </Link>
          ),
        })}
      </Banner>
    </div>
  );
}

/**
 * §33.2 (`< sm`): «Mi cuenta» y «Cerrar sesión» bajan al PIE del drawer, separados de los módulos
 * por `border-t border-on-ink-rule`, filas de 44px. ⛔ No es un módulo del sidebar (sin código M-n).
 * En `≥ sm` viven en el topbar, así que aquí se ocultan para no duplicarlos.
 */
function DrawerAccountFooter({ onNavigate }: { onNavigate: () => void }) {
  const tnav = useTranslations('nav');
  const router = useRouter();
  async function onLogout() {
    onNavigate();
    await apiLogout();
    router.replace('/login');
  }
  return (
    <div className="mt-2 flex flex-col border-t border-on-ink-rule px-[22px] py-3 sm:hidden">
      <Link
        href="/admin/account"
        onClick={onNavigate}
        className="flex min-h-[44px] items-center text-sm text-on-ink-nav hover:text-on-ink"
      >
        {tnav('myAccount')}
      </Link>
      <button
        type="button"
        onClick={onLogout}
        className="flex min-h-[44px] items-center text-left text-sm text-on-ink-nav hover:text-on-ink"
      >
        {tnav('logout')}
      </button>
    </div>
  );
}

function SidebarBrand({ onClose }: { onClose?: () => void }) {
  const tc = useTranslations('common');
  // Marca en el sidebar de tinta (§17.3 v1.7.1): solo-mira variante oscura 28px (por
  // debajo los gaps de los anillos no leen) + "TCG HUNT" en papel (--font-brand 700).
  // El "Back-office" (shellTitle) vive en el AdminTopbar.
  return (
    <div className="flex h-16 items-center gap-2.5 border-b border-on-ink-rule px-[22px]">
      <LogoTcgHunt variant="mark-dark" size={28} decorative />
      <span className="font-brand text-[15px] font-bold uppercase tracking-[0.04em] text-on-ink">
        {tc('brand.name')}
      </span>
      {onClose && (
        <button onClick={onClose} aria-label="Close" className="ml-auto p-1 text-on-ink-nav">
          <X size={18} />
        </button>
      )}
    </div>
  );
}
