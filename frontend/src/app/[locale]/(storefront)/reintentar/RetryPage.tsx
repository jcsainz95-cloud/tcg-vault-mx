'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { resolveRetryToken } from '@/lib/api/order-recovery';
import { asApiError } from '@/lib/api-client';
import { useCart } from '@/lib/cart';
import { Link, useRouter } from '@/i18n/navigation';
import type { RetryResolveItemDTO } from '@/types/contract';
import { Button } from '@/components/ui/Button';

type State =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'error' }
  | { kind: 'done'; items: RetryResolveItemDTO[] };

/**
 * §PEDIDOS-FALLIDOS §5 (PF-13) — página pública del enlace «Intentar de nuevo».
 * - El token sale de la barra al montar (`history.replaceState`) y vive solo en memoria.
 * - `POST /orders/retry/resolve`; arma un carrito NUEVO con lo disponible (cantidad = min(qty, availableQty)).
 * - Sin precios ni datos personales en pantalla (el contrato no los manda). El invitado escribe su correo en el checkout.
 * - Token inválido/vencido (404) ⇒ mensaje genérico y enlace a la tienda, sin decir por qué.
 */
export function RetryPage() {
  const t = useTranslations('orderRetry');
  const router = useRouter();
  const cart = useCart();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const tokenRef = useRef<string | null | undefined>(undefined);
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const routerRef = useRef(router);
  routerRef.current = router;
  const headingRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (tokenRef.current === undefined) {
      const url = new URL(window.location.href);
      tokenRef.current = url.searchParams.get('t');
      if (url.search) window.history.replaceState(window.history.state, '', url.pathname + url.hash);
    }
    const token = tokenRef.current;
    if (!token) {
      setState({ kind: 'invalid' });
      return;
    }
    let alive = true;
    setState({ kind: 'loading' });
    resolveRetryToken(token)
      .then((res) => {
        if (!alive) return;
        const items = Array.isArray(res?.items) ? res.items : [];
        const usable = items.filter((i) => i.available && Math.min(i.qty, i.availableQty) > 0);
        if (usable.length > 0) {
          // Se SUMA al carrito existente (no se vacía): piezas ya presentes se saltan; accesorios topados a availableQty
          // contando lo que ya hay.
          const c = cartRef.current;
          for (const i of usable) {
            if (i.kind === 'accessory') {
              const inCart = c.accessories.find((a) => a.id === i.productRef)?.qty ?? 0;
              const room = i.availableQty - inCart;
              const add = Math.min(i.qty, room);
              if (add > 0) c.addAccessory(i.productRef, add);
            } else if (!c.ids.includes(i.productRef)) {
              c.add(i.productRef);
            }
          }
          if (usable.length === items.length && usable.every((i) => i.availableQty >= i.qty)) {
            routerRef.current.replace('/checkout');
            return;
          }
        }
        setState({ kind: 'done', items });
      })
      .catch((e) => {
        if (!alive) return;
        const status = asApiError(e)?.status;
        setState({ kind: status === 404 || status === 400 ? 'invalid' : 'error' });
      });
    return () => {
      alive = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (state.kind !== 'loading') headingRef.current?.focus();
  }, [state.kind]);

  const usable = state.kind === 'done' ? state.items.filter((i) => i.available && Math.min(i.qty, i.availableQty) > 0) : [];
  const none = state.kind === 'done' && usable.length === 0;

  return (
    <div className="gutter mx-auto max-w-md py-14 lg:py-20">
      <div ref={headingRef} tabIndex={-1} className="outline-none" aria-live="polite">
        {state.kind === 'loading' && <p className="text-[15px] text-muted">{t('loading')}</p>}
        {state.kind === 'invalid' && (
          <div role="alert" className="flex flex-col gap-2" data-testid="retry-invalid">
            <h1 className="font-serif text-[30px] leading-[1.1] text-text">{t('invalidTitle')}</h1>
            <p className="text-[15px] text-muted">{t('invalidBody')}</p>
            <p className="mt-6">
              <Link href="/" className="underline underline-offset-4 hover:text-accent">
                {t('storeLink')}
              </Link>
            </p>
          </div>
        )}
        {state.kind === 'error' && (
          <div role="alert" className="flex flex-col gap-4" data-testid="retry-error">
            <p className="text-[15px] text-accent">{t('error')}</p>
            <div>
              <Button onClick={() => setAttempt((n) => n + 1)}>{t('retry')}</Button>
            </div>
          </div>
        )}
        {state.kind === 'done' && (
          <div className="flex flex-col gap-2" data-testid="retry-done">
            <h1 className="font-serif text-[30px] leading-[1.1] text-text">
              {none ? t('noneTitle') : usable.length < state.items.length ? t('partialTitle') : t('restoredTitle')}
            </h1>
            <p className="text-[15px] text-muted">
              {none ? t('noneBody') : usable.length < state.items.length ? t('partialBody') : t('restoredBody')}
            </p>
          </div>
        )}
      </div>

      {state.kind === 'done' && (
        <>
          <ul className="mt-6 flex flex-col divide-y divide-border border-y border-border" data-testid="retry-items">
            {state.items.map((i) => {
              const ok = i.available && Math.min(i.qty, i.availableQty) > 0;
              return (
                <li key={i.productRef} className="flex items-baseline justify-between gap-3 py-3 text-[15px]">
                  <span className={ok ? 'text-text' : 'text-muted line-through'}>
                    {t('qtyLine', { name: i.name, qty: ok ? Math.min(i.qty, i.availableQty) : i.qty })}
                  </span>
                  <span className={ok ? 'font-mono text-xs uppercase text-muted' : 'font-mono text-xs uppercase text-accent'}>
                    {ok ? t('available') : t('soldOut')}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="mt-8">
            {none ? (
              <Link href="/catalog" className="underline underline-offset-4 hover:text-accent">
                {t('catalogLink')}
              </Link>
            ) : (
              <Button onClick={() => router.push('/checkout')} data-testid="retry-continue">
                {t('continue')}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
