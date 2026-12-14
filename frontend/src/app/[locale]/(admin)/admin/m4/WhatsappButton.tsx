'use client';

import { useTranslations } from 'next-intl';
import { normalizeWhatsappMx } from '../m5/SellerContact';

/** `https://wa.me/<52 + 10 dígitos>?text=<mensaje codificado>`; teléfono ausente o inválido ⇒ `null` (sin botón). */
export function adminWhatsappUrl(phone: string | null | undefined, message: string): string | null {
  const n = normalizeWhatsappMx(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(message)}` : null;
}

/** Primer nombre del destinatario; sin nombre ⇒ «cliente». */
export function firstNameOf(full: string | null | undefined): string {
  return full?.trim().split(/\s+/)[0] || 'cliente';
}

/**
 * Botón «WhatsApp» junto al teléfono del destinatario (M4 y M3). Mensaje en español (clientes de México);
 * «Recoger en persona» usa el texto de agendar la entrega en Lak Rincón Deli.
 */
export function WhatsappButton({
  phone,
  recipientName,
  folio,
  isLak = false,
  variant,
  testId,
  showWhenMissing = false,
  className = 'ml-2',
}: {
  phone: string | null | undefined;
  recipientName: string | null | undefined;
  folio: string;
  isLak?: boolean;
  /** §BOVEDA-WA-ACC 1.4: `vault` ⇒ texto de bóveda (sin `folio`, el mensaje no lleva «pedido»). Sin él, `isLak` decide como hoy. */
  variant?: 'order' | 'lak' | 'vault';
  testId?: string;
  /** Sin teléfono válido: pinta «Sin WhatsApp» atenuado (no un hueco). Solo las tarjetas de Preparar lo piden. */
  showWhenMissing?: boolean;
  className?: string;
}) {
  const tm4 = useTranslations('admin.m4');
  const name = firstNameOf(recipientName);
  const kind = variant ?? (isLak ? 'lak' : 'order');
  const msgKey =
    kind === 'vault' ? (folio ? 'whatsappMsgVault' : 'whatsappMsgVaultNoOrder') : kind === 'lak' ? 'whatsappMsgLak' : 'whatsappMsg';
  const href = adminWhatsappUrl(phone, tm4(msgKey, { name, folio }));
  if (!href) {
    if (!showWhenMissing) return null;
    return (
      <span
        data-testid={testId ? `${testId}-none` : undefined}
        className={`${className} inline-flex min-h-8 items-center border border-border px-3 text-xs uppercase tracking-wide text-muted`}
      >
        {tm4('whatsappNone')}
      </span>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={testId}
      aria-label={tm4('whatsappAria', { name, folio })}
      className={`${className} inline-flex min-h-11 items-center border border-text px-3 text-xs font-semibold uppercase tracking-wide text-text hover:bg-text hover:text-bg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-8`}
    >
      {tm4('whatsapp')}
    </a>
  );
}
