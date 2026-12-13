'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/cn';

/**
 * §FOTO-STOCK §7 (FS-20): por ahora no se compran más copias de esta carta. Cupo 0 (`maxAcceptable` 0 o ausente) ⇒
 * «Por ahora no compramos más de esta carta»; cupo ≥ 1 ⇒ «Por ahora aceptamos hasta N de esta carta».
 * ⛔ Ninguna cifra de existencias ni el tope: N es solo lo que el servidor dijo que aún cabe.
 */
export function BuylistCardCapNote({ maxAcceptable = 0, className }: { maxAcceptable?: number; className?: string }) {
  const t = useTranslations('buylistCap');
  return (
    <p role="status" data-testid="card-cap-note" className={cn('border-l-4 border-accent pl-3 text-xs font-medium leading-[1.5] text-accent', className)}>
      {maxAcceptable >= 1 ? t('capUpTo', { count: maxAcceptable }) : t('capNone')}
    </p>
  );
}
