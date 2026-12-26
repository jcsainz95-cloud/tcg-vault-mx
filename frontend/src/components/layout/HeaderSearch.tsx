'use client';

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Search, X } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { CARD_SEARCH_MAX } from '@/lib/card-search';
import { useHeaderSearchBinding } from '@/lib/header-search';

/**
 * §BUSCADOR-MOVIL (pedido del dueño): campo de búsqueda siempre visible en < lg, dentro de la barra fija.
 * En Comprar filtra ahí mismo (estado de la vista ⇒ URL); en el resto navega a `/catalog?q=…`.
 * `action` + `name="q"`: buscar funciona también antes de que cargue el JavaScript. Letra de 16 px: iOS no hace zoom.
 */
export function HeaderSearch() {
  const t = useTranslations('common.cardSearch');
  const locale = useLocale();
  const router = useRouter();
  const binding = useHeaderSearchBinding();
  const inputRef = useRef<HTMLInputElement>(null);
  // Copia local: el input responde en el mismo render de la pulsación (sin saltos del cursor).
  const [draft, setDraft] = useState('');
  // BM-Q1: lo escrito antes de que Comprar publique su término (o de que cargue el JavaScript), y en qué página.
  const early = useRef<{ text: string; path: string } | null>(null);
  // El HTML llega antes que React: se adopta lo que el campo ya tenga antes de que un re-render lo pise con ''.
  useLayoutEffect(() => {
    const text = inputRef.current!.value;
    if (!text) return;
    early.current = { text, path: window.location.pathname };
    setDraft(text);
  }, []);
  const lastBound = useRef<string | undefined>(undefined);
  useEffect(() => {
    const pending = early.current;
    if (binding && pending) {
      early.current = null;
      // Gana lo que escribió el cliente sobre el `?q=` de la URL; si ya cambió de página, no.
      if (pending.path === window.location.pathname && pending.text !== binding.term) {
        lastBound.current = binding.term;
        binding.setTerm(pending.text);
        return;
      }
    }
    // Solo cuando cambia el término de la vista: sin vista (undefined → undefined) no se borra lo escrito.
    if (binding?.term === lastBound.current) return;
    lastBound.current = binding?.term;
    setDraft(binding?.term ?? '');
  }, [binding]);

  function change(value: string) {
    setDraft(value);
    if (!binding) early.current = { text: value, path: window.location.pathname };
    binding?.setTerm(value);
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = inputRef.current!;
    const q = input.value.trim();
    if (!q && !binding) return;
    input.blur(); // cierra el teclado del celular
    if (binding) {
      binding.commit(input.value);
      // Los resultados empiezan arriba: quien busca desde media lista no se queda a la mitad.
      if (window.scrollY > 0) window.scrollTo({ top: 0 });
      return;
    }
    router.push(`/catalog?q=${encodeURIComponent(q)}`);
  }

  return (
    <form
      role="search"
      action={`/${locale}/catalog`}
      onSubmit={onSubmit}
      className="w-full shrink-0 px-5 pb-3.5 sm:px-6 lg:hidden"
      data-testid="header-search"
    >
      <div className="relative">
        <Search
          size={18}
          strokeWidth={1.5}
          aria-hidden
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-text"
        />
        <input
          ref={inputRef}
          type="search"
          name="q"
          enterKeyHint="search"
          autoComplete="off"
          aria-label={t('headerLabel')}
          placeholder={t('headerPlaceholder')}
          maxLength={CARD_SEARCH_MAX}
          value={draft}
          onChange={(e) => change(e.target.value)}
          onBlur={(e) => binding?.commit(e.target.value)}
          className={`h-[46px] w-full rounded-none border border-text bg-transparent pl-11 text-[16px] text-text outline-none placeholder:text-muted focus-visible:shadow-focus [&::-webkit-search-cancel-button]:appearance-none ${draft ? 'pr-11' : 'pr-3'}`}
        />
        {draft && (
          <button
            type="button"
            aria-label={t('headerClear')}
            onClick={() => {
              change('');
              inputRef.current?.focus();
            }}
            className="absolute right-0 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center text-text focus-visible:outline-none focus-visible:shadow-focus"
          >
            <X size={18} strokeWidth={1.5} aria-hidden />
          </button>
        )}
      </div>
    </form>
  );
}
