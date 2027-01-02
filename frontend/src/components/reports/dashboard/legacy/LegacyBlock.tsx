'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

/**
 * «Se conserva debajo, plegado» (parte 1 §5): lo de siempre, con sus rutas de hoy. Con filtro de línea o colección
 * avisa que esos bloques muestran toda la tienda. Se monta al abrirlo por primera vez (una lectura por pantalla, §7).
 */
export function LegacyBlock({ filtered, children, id = 'legacy', label, anchors }: { filtered: boolean; children: React.ReactNode; id?: string; label?: string; anchors?: string[] }) {
  const t = useTranslations('admin.dash');
  const [opened, setOpened] = useState(false);
  const ref = useRef<HTMLDetailsElement>(null);
  // Los enlaces guardados a una sección plegada (`#metas`, `#reponer`) la abren.
  const wanted = anchors?.join();
  useEffect(() => {
    if (!wanted?.split(',').includes(window.location.hash.slice(1))) return;
    if (ref.current) ref.current.open = true;
    setOpened(true);
    ref.current?.scrollIntoView?.();
  }, [wanted]);
  return (
    <details
      ref={ref} className="dash-legacy" data-testid={`fold-${id}`} onToggle={(e) => e.currentTarget.open && setOpened(true)}>
      <summary>{label ?? t('legacy')}</summary>
      <div className="flex flex-col gap-8 pt-4">
        {filtered && (
          <p className="dash-whole-store" data-testid="whole-store">
            {t('wholeStore')}
          </p>
        )}
        {opened && children}
      </div>
    </details>
  );
}
