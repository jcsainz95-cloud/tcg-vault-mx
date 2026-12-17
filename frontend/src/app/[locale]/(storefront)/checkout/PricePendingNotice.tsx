'use client';

import { useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { quotedNameOf } from './price-pending';

/**
 * PPT-28: una pieza del carrito quedó en «precio pendiente» ⇒ el servidor rechaza TODA la cotización (no cotiza parcial)
 * y aquí se dice CUÁL es, por nombre, con «Quitar» (saca la pieza del carrito; la cotización se repite sola con el resto).
 * Mismo patrón de aviso de los demás errores del checkout: `Banner` `role="alert"` + acción (DESIGN_SYSTEM §Banner).
 */
export function PricePendingNotice({ ids, onRemove, className }: { ids: string[]; onRemove: (id: string) => void; className?: string }) {
  const t = useTranslations('checkout.pricePending');
  return (
    <div data-testid="price-pending-notice" className={className}>
      <ul className="m-0 list-none space-y-3 p-0">
        {ids.map((id) => {
          const name = quotedNameOf(id);
          return (
            <li key={id}>
              <Banner
                variant="warning"
                role="alert"
                title={t('title')}
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onRemove(id)}
                    aria-label={name ? t('removeNamed', { name }) : t('removeGeneric')}
                    data-testid="price-pending-remove"
                  >
                    {t('remove')}
                  </Button>
                }
              >
                <span data-testid="price-pending-text">{name ? t('one', { name }) : t('oneGeneric')}</span>
                <span className="mt-1 block text-xs text-muted">{t('hint')}</span>
              </Banner>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
