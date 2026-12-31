'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import type { AppLocale } from '@/i18n/routing';
import { getAccessorySuggestions } from '@/lib/api';
import { formatMoneyCents } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { AccessoryPhoto } from '@/components/domain/accessories/AccessoryPhoto';

/**
 * «¿Te falta algo?» (`API_CONTRACT §AC.3`, `DESIGN_SYSTEM §AC-UX.6`, AC-UX-5). ⛔ No es modal ni hoja; vive en la
 * columna de renglones, nunca en el resumen. Sin sugerencias, cargando o con error: nada (⛔ nunca recuadro vacío).
 * «Agregar» suma 1; la fila se queda con «En el carrito» para que la lista no salte bajo el dedo. «No, gracias»
 * oculta el recuadro en ESTA visita.
 * §SURTIDO: el surtido lo arma el servidor según la `seed` de la visita; el estado de la visita vive en
 * `useSuggestionVisit`, arriba del bloque de destino, para que cambiar de destino no cambie la lista.
 */
/** CHK-MOVIL.2.5: tope de tarjetas de sugerencia. */
export const MAX_SUGGESTIONS = 3;

/** §SURTIDO: tope de `seed` (entero 0..2147483647). */
const SEED_SPAN = 2_147_483_648;

/**
 * Estado de UNA visita al checkout (lo llama `CheckoutView`, fuera de la condición que monta el bloque). La `seed` no
 * se pinta y el bloque no se monta en el servidor: no hay hidratación que romper.
 */
export function useSuggestionVisit() {
  const [seed] = useState(() => Math.floor(Math.random() * SEED_SPAN));
  const [hidden, setHidden] = useState(false);
  const [addedHere, setAddedHere] = useState<string[]>([]);
  return {
    seed,
    hidden,
    hide: () => setHidden(true),
    addedHere,
    markAdded: (id: string) => setAddedHere((a) => [...a, id]),
  };
}

export function AccessorySuggestions({
  visit,
  exclude,
  onAdd,
  toVault = false,
  busy = false,
}: {
  visit: ReturnType<typeof useSuggestionVisit>;
  exclude: string[];
  /** La sugerencia tal como la da el servidor: la medición necesita nombre y precio (§MKT.H). */
  onAdd: (item: { id: string; name: string; priceCents: number }) => void;
  /** SUR-5: con sesión lo agregado se guarda en la bóveda (sin envío): cambia el subtítulo. */
  toVault?: boolean;
  /** Se está re-cotizando: el renglón nuevo del carrito (que empuja el bloque) aún no está. */
  busy?: boolean;
}) {
  const t = useTranslations('checkout.suggestions');
  const locale = useLocale() as AppLocale;
  const { seed, hidden, addedHere } = visit;
  const sectionRef = useRef<HTMLElement>(null);
  // SUR-QA-4: al agregar, el renglón nuevo entra ARRIBA y empuja el bloque; se compensa con scroll para que el botón
  // pulsado no se mueva de la pantalla. Si el cliente desplaza mientras tanto, no se le corrige.
  const anchor = useRef<{ el: HTMLElement; top: number } | null>(null);
  const holdInPlace = (el: HTMLElement) => {
    anchor.current = { el, top: el.getBoundingClientRect().top };
    const release = () => (anchor.current = null);
    window.addEventListener('wheel', release, { once: true, passive: true });
    window.addEventListener('touchmove', release, { once: true, passive: true });
  };
  useLayoutEffect(() => {
    const a = anchor.current;
    if (!a || busy) return;
    anchor.current = null;
    const delta = a.el.getBoundingClientRect().top - a.top;
    if (delta !== 0) window.scrollBy({ top: delta, behavior: 'instant' });
  });
  // Lo agregado AQUÍ no entra en `exclude` durante la visita: así la lista no se recarga ni salta.
  const ex = exclude.filter((id) => !addedHere.includes(id));
  const query = useQuery({
    queryKey: ['accessory-suggestions', seed, [...ex].sort()],
    queryFn: () => getAccessorySuggestions(ex, seed),
    staleTime: 60_000,
  });
  // CHK-MOVIL.2.5: máximo 3 tarjetas, una columna.
  const items = (query.data?.items ?? []).slice(0, MAX_SUGGESTIONS);
  if (hidden || items.length === 0) return null;

  return (
    <section ref={sectionRef} aria-labelledby="accessory-suggestions-title" className="mt-8 border-t border-border-strong bg-surface-2 p-5">
      <h2 id="accessory-suggestions-title" className="font-serif text-h3 text-text">
        {t('title')}
      </h2>
      <p className="mt-1 text-sm text-muted">{toVault ? t('subtitleVault') : t('subtitle')}</p>
      <ul className="mt-4">
        {items.map((it) => {
          // Si lo quitó del carrito, el botón vuelve a «Agregar».
          const added = addedHere.includes(it.id) && exclude.includes(it.id);
          return (
            // CHK-MOVIL.1 (causa medida de los 439 px a 390, mocks): foto + nombre + precio + «Agregar» en UNA fila
            // fijaban un mínimo de 359 px que ensanchaba la pista implícita de la rejilla raíz. Nombre y precio van
            // apilados en un hijo `min-w-0`: a 320 px la fila cabe sin recortar el importe.
            <li key={it.id} className="flex min-w-0 items-center gap-3 border-t border-border py-3 sm:gap-4">
              <AccessoryPhoto src={it.photo.thumbUrl} alt="" fallbackText={it.name} className="h-14 w-14 shrink-0 sm:h-16 sm:w-16" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[15px] text-text [overflow-wrap:anywhere]">{it.name}</span>
                <span className="tabular text-[15px] font-medium text-text">{formatMoneyCents(it.priceCents, locale)}</span>
              </span>
              <Button
                variant="secondary"
                size="sm"
                // SUR-QA-4: `aria-disabled` (no `disabled`) para que el foco se quede en el botón pulsado.
                aria-disabled={added || undefined}
                className="aria-disabled:cursor-not-allowed aria-disabled:border-border-strong aria-disabled:bg-transparent aria-disabled:text-muted aria-disabled:hover:bg-transparent aria-disabled:hover:text-muted"
                aria-label={added ? undefined : t('addAria', { name: it.name })}
                onClick={(e) => {
                  if (added) return;
                  holdInPlace(e.currentTarget);
                  onAdd({ id: it.id, name: it.name, priceCents: it.priceCents });
                  visit.markAdded(it.id);
                }}
              >
                {added && <Check size={14} aria-hidden />}
                {added ? t('inCart') : t('add')}
              </Button>
            </li>
          );
        })}
      </ul>
      <Button
        variant="ghost"
        className="mt-3"
        onClick={() => {
          // El foco va al primer control siguiente en el orden de tabulación (§AC-UX.6).
          const all = Array.from(document.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, select, textarea'));
          const next = all.find((el) => sectionRef.current && !sectionRef.current.contains(el) && sectionRef.current.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
          visit.hide();
          next?.focus();
        }}
      >
        {t('dismiss')}
      </Button>
    </section>
  );
}
