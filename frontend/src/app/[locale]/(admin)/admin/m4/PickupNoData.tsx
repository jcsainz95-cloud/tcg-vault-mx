'use client';

import { useTranslations } from 'next-intl';

/** `mailto:` con el folio en el asunto (§CONTACTO §3.4). */
export function pickupMailto(email: string, subject: string): string {
  // El correo lo escribió el comprador: codificado, para que un `?bcc=` suyo no añada parámetros. La `@` se lee.
  return `mailto:${encodeURIComponent(email).replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}`;
}

/**
 * §CONTACTO §3.4 — pedido para recoger hecho ANTES de pedir nombre y celular: se dice la verdad (no es un «hueco del
 * registro») y se ofrece escribirle. Se usa en la tarjeta de armado, la lista de envíos y el detalle del pedido.
 */
export function PickupNoData({ email, folio, testId }: { email: string | null | undefined; folio: string; testId?: string }) {
  const t = useTranslations('admin.m4.pickupContact');
  return (
    <div data-testid={testId} className="flex flex-col items-start gap-0.5">
      <p className="text-sm text-text">{t('noData')}</p>
      {email && (
        <a
          href={pickupMailto(email, t('mailSubject', { folio }))}
          className="inline-flex min-h-[44px] items-center text-sm text-text underline underline-offset-4 [overflow-wrap:anywhere] hover:text-accent print:hidden"
        >
          {email}
        </a>
      )}
    </div>
  );
}
