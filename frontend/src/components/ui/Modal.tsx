'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Idioma del título cuando es dato de catálogo (p. ej. nombre de carta en inglés). */
  titleLang?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** `xl` = ficha a página casi completa (M6 §FICHA-CLIENTE). Por defecto `md`. */
  size?: 'md' | 'xl';
  /**
   * Ventana AISLADA (apagado por defecto): mientras está abierta, todo lo que no es ella queda `inert` (fuera del teclado y
   * del lector) y Tab / Shift+Tab dan la vuelta dentro. La pide quien se apila sobre otra capa que sigue viva debajo
   * (§FOLIO-FICHA: la ficha por folio sobre el cajón). Quien devuelve el foco al cerrar es el llamador, y en un efecto:
   * antes de que se desmonte, el destino todavía está `inert`.
   */
  isolated?: boolean;
}

const TABBABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Pone `inert` a los hermanos de `node` y de cada ancestro hasta `<body>`; devuelve cómo deshacerlo. */
function inertOutside(node: HTMLElement): () => void {
  const touched: Element[] = [];
  for (let el: HTMLElement = node; el !== document.body && el.parentElement; el = el.parentElement) {
    for (const sibling of Array.from(el.parentElement.children)) {
      if (sibling === el || sibling.hasAttribute('inert')) continue;
      sibling.setAttribute('inert', '');
      touched.push(sibling);
    }
  }
  return () => touched.forEach((el) => el.removeAttribute('inert'));
}

/** Modal / bottom-sheet (DESIGN_SYSTEM §7.6) con foco y Esc. */
export function Modal({ open, onClose, title, titleLang, children, footer, size = 'md', isolated = false }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null);

  // Foco inicial: SOLO cuando el modal pasa a abierto (dep únicamente `open`). `onClose` es una
  // función nueva en cada render del padre (no memoizada) — si estuviera en este array, cada
  // tecleo dentro del modal (p. ej. el motivo de rechazo de M5) re-dispararía el efecto y
  // robaría el foco de vuelta al wrapper del modal a media escritura (bug: el cursor "salta"
  // del campo en cada carácter).
  useEffect(() => {
    if (!open) return;
    ref.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !isolated || !dialog?.parentElement) return;
    const restore = inertOutside(dialog.parentElement);
    function onTab(e: KeyboardEvent) {
      if (e.key !== 'Tab' || !dialog) return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(TABBABLE));
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      const outside = !dialog.contains(active);
      if (e.shiftKey ? outside || active === first || active === dialog : outside || active === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }
    document.addEventListener('keydown', onTab);
    return () => {
      document.removeEventListener('keydown', onTab);
      restore();
    };
  }, [open, isolated]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(26,26,24,.55)] p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        /* Alto acotado + cuerpo scrolleable: un modal largo (p. ej. el drawer de celda de M1)
           desbordaba la ventana y su PIE quedaba fuera de la pantalla — la acción de cierre del
           flujo se volvía invisible. El pie (footer) queda fijo y el contenido scrollea. */
        className={`flex max-h-[100dvh] w-full ${size === 'xl' ? 'max-w-6xl' : 'max-w-md'} flex-col border-t border-border bg-bg p-5 outline-none sm:max-h-[90vh] sm:border`}
      >
        <div className="mb-4 flex shrink-0 items-center justify-between">
          <h2 lang={titleLang} className="font-serif text-xl text-text">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 text-muted hover:text-text"
          >
            <X size={20} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto text-sm text-text">{children}</div>
        {footer && <div className="mt-5 flex shrink-0 flex-wrap justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}
