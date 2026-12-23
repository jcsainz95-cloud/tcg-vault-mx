'use client';

import { forwardRef } from 'react';
import { useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import type { HeldItem } from './twin-hold';

interface TwinHeldNoticeProps {
  id: string;
  /** Hay algo retenido y no se está creando la sesión. */
  visible: boolean;
  message: string;
  items: HeldItem[];
  /** Queda algo cobrable: se dice cómo pagarlo. */
  hint: boolean;
  onRemove: (item: HeldItem) => void;
}

/**
 * `API_CONTRACT_GEMELAS.md` §2/§4: por qué no se puede pagar aquí, y la salida: cada retenida por nombre con «Quitar».
 * La región viva está SIEMPRE montada para que el aviso se anuncie al aparecer; el foco lo decide la vista.
 */
export const TwinHeldNotice = forwardRef<HTMLDivElement, TwinHeldNoticeProps>(function TwinHeldNotice(
  { id, visible, message, items, hint, onRemove },
  ref,
) {
  const t = useTranslations('checkout.twin');
  return (
    <div aria-live="polite" data-testid="twin-live">
      {visible && (
        <div
          ref={ref}
          id={id}
          tabIndex={-1}
          data-testid="twin-held"
          className="gutter mb-6 max-w-[680px] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
        >
          <Banner variant="warning" role="status">
            {message}
            {items.length > 0 && (
              <ul className="m-0 mt-2 list-none p-0">
                {items.map((item, i) => (
                  <li key={item.key} className="flex items-center justify-between gap-3 border-t border-border py-2">
                    <span id={`${id}-name-${i}`} className="min-w-0 text-text [overflow-wrap:anywhere]">
                      {item.name ?? t('unnamed')}
                    </span>
                    <Button
                      id={`${id}-remove-${i}`}
                      size="sm"
                      variant="secondary"
                      className="min-h-[44px] shrink-0"
                      aria-labelledby={`${id}-remove-${i} ${id}-name-${i}`}
                      onClick={() => onRemove(item)}
                    >
                      {t('remove')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {hint && items.length > 0 && <span className="mt-1 block text-text">{t('removeHint')}</span>}
          </Banner>
        </div>
      )}
    </div>
  );
});
