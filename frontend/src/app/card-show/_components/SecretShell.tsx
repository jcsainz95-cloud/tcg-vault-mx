import type { ReactNode } from 'react';
import { LogoTcgHunt } from '@/components/domain/LogoTcgHunt';

/**
 * Marco de las pantallas con secreto o dato personal (boleto, reenvío). El enlace es de carga completa: de aquí no se
 * navega del lado del cliente (CSB-38).
 */
export function SecretShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg text-text">
      <header className="bg-ink text-on-ink">
        <div className="mx-auto flex max-w-md items-center px-5 py-4">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/card-show" className="inline-flex min-h-[44px] items-center gap-2" aria-label="Volver al Card Show">
            <LogoTcgHunt variant="mark-dark" size={30} decorative className="shrink-0" />
            <span className="font-brand text-sm font-bold uppercase leading-none tracking-wordmark text-on-ink">TCG&nbsp;HUNT</span>
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-md px-5 pb-16 pt-6">{children}</main>
    </div>
  );
}
