'use client';

import { useTranslations } from 'next-intl';
import { useErrorMessage } from '@/components/ui/QueryState';
import { ApiClientError } from '@/lib/api-client';

const CODES = [
  'STORE_CREDIT_UNAVAILABLE',
  'PAYOUT_ALREADY_SETTLED',
  'PAYOUT_METHOD_MISMATCH',
  'STORE_CREDIT_CHANGED',
  'STORE_CREDIT_NOT_COMBINABLE',
  'STORE_CREDIT_INSUFFICIENT',
  'STORE_CREDIT_BALANCE_PRESENT',
  'PAYOUT_METHOD_LOCKED',
  'STORE_CREDIT_ACCOUNT_NOT_ACTIVE',
] as const;

/**
 * §CREDITO-TIENDA · mensajes de los códigos nuevos. Viven en `storeCredit.errors` y no en `error` porque `error`
 * viaja en el HTML de la portada (trinquete de bytes, DYN-F10). Cualquier otro código ⇒ el catálogo de siempre.
 */
export function useStoreCreditError(audience?: Parameters<typeof useErrorMessage>[0]) {
  const t = useTranslations('storeCredit.errors');
  const fallback = useErrorMessage(audience);
  return (error: unknown): string => {
    const code = error instanceof ApiClientError ? CODES.find((c) => c === error.code) : undefined;
    return code ? t(code) : fallback(error);
  };
}
