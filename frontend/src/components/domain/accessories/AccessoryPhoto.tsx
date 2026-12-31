'use client';

import { useState } from 'react';
import { cn } from '@/lib/cn';
import { config } from '@/lib/config';
import { resolveApiAssetUrl } from '@/lib/accessories';
import { STAGE_CLASS, STAGE_IMG_CLASS } from '../photo-stage';

/**
 * Foto de accesorio (`DESIGN_SYSTEM §AC-UX.2/.3`): cuadrada; miniatura con regla de 1 px o, con `stage`, el
 * escenario sin marco. Si no hay foto o falla: el respaldo de §5 (recuadro con el nombre), ⛔ nunca un icono roto.
 * `<img>` crudo como `CardImage`; la ruta de la API se ancla a su origen (`resolveApiAssetUrl`). CSP: `img-src` lleva
 * el origen de la API (`security/csp.ts:130`, AC-F20 v1.86.3), así que una API en `http:` (stack local) también carga.
 */
export function AccessoryPhoto({
  src,
  alt,
  fallbackText,
  className,
  eager,
  dim,
  stage,
}: {
  src: string | null | undefined;
  /** `''` cuando el nombre ya está como texto junto a la imagen (§AC-UX.14). */
  alt: string;
  /** Texto del respaldo (normalmente el nombre). */
  fallbackText: string;
  className?: string;
  eager?: boolean;
  /** Agotado: foto atenuada. */
  dim?: boolean;
  /** Escenario de la tienda (`photo-stage`): teja y ficha. Sin él, la miniatura con regla (carrito, bóveda, panel). */
  stage?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  // El backend sirve la foto como RUTA de la API (sin origen): se ancla al origen de la API (FRONTEND_NOTES §107).
  const url = resolveApiAssetUrl(src, config.apiBaseUrl);
  const showFallback = !url || failed;
  return (
    <div className={cn(stage ? STAGE_CLASS : 'relative aspect-square overflow-hidden border border-border bg-surface-2', className)}>
      {showFallback ? (
        <div className="flex h-full w-full items-center justify-center p-2 text-center text-xs text-muted" aria-hidden={alt === ''}>
          {fallbackText}
        </div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url!}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          onError={() => setFailed(true)}
          className={cn(stage ? STAGE_IMG_CLASS : 'h-full w-full object-contain', dim && 'opacity-60')}
        />
      )}
    </div>
  );
}
