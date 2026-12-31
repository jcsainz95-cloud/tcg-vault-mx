'use client';

import { useCallback, useState } from 'react';
import { cn } from '@/lib/cn';
import { STAGE_CLASS, STAGE_IMG_CLASS } from './photo-stage';

/** `fetchpriority` en minúsculas: react-dom 18 no conoce la grafía camelCase (ver `CardImage`). */
const HIGH_FETCH_PRIORITY = { fetchpriority: 'high' } as unknown as { fetchPriority: 'high' };

/**
 * Foto de un producto sellado. Teja del listado y ficha: el escenario de `photo-stage` (dueño 2026-12-30,
 * reemplaza la tarjeta blanca de la «opción A»). `compact`: miniatura del panel (pedido en M3), sin cambios.
 * `<img>` cruda a propósito: no abre costo en el optimizador (`next.config.mjs` intacto).
 */
export function SealedPhoto({
  src,
  alt,
  compact = false,
  priority = false,
  fallbackText,
  className,
}: {
  src?: string | null;
  alt: string;
  compact?: boolean;
  /** Primera teja del listado (LCP): carga ya y con prioridad alta. Sin `priority` ni `compact`, `lazy`. */
  priority?: boolean;
  /** Texto del recuadro cuando no hay foto o falla (la teja lo usa; en la ficha el nombre ya está al lado). */
  fallbackText?: string;
  className?: string;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  const show = !!src && broken !== src;
  // Una `<img>` del HTML del servidor puede fallar ANTES de hidratar y React no repite ese `error`.
  const replayRef = useCallback(
    (img: HTMLImageElement | null) => {
      if (img && img.complete && img.naturalWidth === 0 && img.getAttribute('src')) setBroken(img.getAttribute('src'));
    },
    [],
  );
  return (
    <figure
      data-testid="sealed-photo"
      className={cn(
        'm-0',
        compact ? 'flex h-12 w-12 shrink-0 items-center justify-center border border-border bg-photo-mat p-1' : STAGE_CLASS,
        className,
      )}
    >
      {show ? (
        // datos de catálogo en inglés → lang="en" (DESIGN_SYSTEM §9.2)
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={compact ? undefined : replayRef}
          src={src}
          alt={alt}
          lang="en"
          decoding="async"
          loading={compact ? undefined : priority ? 'eager' : 'lazy'}
          {...(priority ? HIGH_FETCH_PRIORITY : {})}
          onError={() => setBroken(src)}
          className={compact ? 'block max-h-full max-w-full object-contain' : STAGE_IMG_CLASS}
        />
      ) : fallbackText ? (
        <div className="flex h-full w-full items-center justify-center p-3 text-center text-xs text-muted" lang="en">
          {fallbackText}
        </div>
      ) : null}
    </figure>
  );
}
