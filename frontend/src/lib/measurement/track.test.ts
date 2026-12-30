import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EVENT_PARAMS,
  filterParams,
  flushPendingEvents,
  setRuntimeConsent,
  track,
  trackWith,
  type TrackRuntime,
} from './track';
import type { CookieJar } from './consent';

const emptyJar: CookieJar = { read: () => '', write: () => undefined, hostname: 'tcghunt.mx' };

function rt(over: Partial<TrackRuntime> = {}): TrackRuntime & { gtag: ReturnType<typeof vi.fn>; fbq: ReturnType<typeof vi.fn> } {
  const gtag = vi.fn();
  const fbq = vi.fn();
  return { on: true, pathname: '/es/catalog/xy1-1', href: HREF, referrer: '', consent: { analytics: true, ads: true }, gtag, fbq, jar: emptyJar, ...over } as never;
}

const HREF = 'https://tcghunt.mx/es/catalog/xy1-1';
const ITEM = { item_id: 'card-1', item_name: 'Pikachu', item_category: 'card', price: 120.5 };

/** C-F6 (API_CONTRACT §MKT.H.11) — lista cerrada de parámetros y lista blanca de rutas. */
describe('C-F6 · track() descarta lo que no está en la lista de §MKT.H.4', () => {
  it('un parámetro fuera de la lista (email) se descarta; los de la lista pasan', () => {
    const r = rt();
    trackWith(r, 'view_item', { items: [ITEM], value: 120.5, currency: 'MXN', email: 'a@b.com', user_id: 'u1' });
    expect(r.gtag).toHaveBeenCalledTimes(1);
    const [, name, params] = r.gtag.mock.calls[0];
    expect(name).toBe('view_item');
    expect(params).toEqual({ items: [ITEM], value: 120.5, currency: 'MXN', page_location: HREF });
    expect(JSON.stringify(params)).not.toMatch(/email|user_id|a@b\.com/);
  });

  it('claves de items fuera de la lista (correo dentro del item) se descartan', () => {
    const f = filterParams('add_to_cart', { items: [{ ...ITEM, email: 'x@y.z', orderNumber: 'TCG-000123' }], value: 1 });
    expect(f.items).toEqual([ITEM]);
  });

  it('search nunca lleva el término', () => {
    expect(filterParams('search', { results_count: 4, search_term: 'charizard' })).toEqual({ results_count: 4 });
  });

  it('page_location/page_referrer se sanean (C-F4 aplicado)', () => {
    const f = filterParams('page_view', {
      page_location: 'https://tcghunt.mx/es?token=x&utm_source=ig#a',
      page_referrer: 'https://tcghunt.mx/es/pedido?token=secreto',
    });
    expect(f).toEqual({ page_location: 'https://tcghunt.mx/es?utm_source=ig', page_referrer: 'https://tcghunt.mx/es/pedido' });
  });

  it('en ruta fuera de la lista blanca no envía nada', () => {
    for (const pathname of ['/es/account', '/es/buylist/solicitud', '/es/admin/m3', '/es/pedido', '/es/orders/o1']) {
      const r = rt({ pathname });
      expect(trackWith(r, 'view_item', { items: [ITEM], value: 1 })).toBeNull();
      expect(r.gtag).not.toHaveBeenCalled();
      expect(r.fbq).not.toHaveBeenCalled();
    }
  });

  it('sin elección o con modo off no envía nada', () => {
    const a = rt({ consent: null });
    expect(trackWith(a, 'view_item', { value: 1 })).toBeNull();
    const b = rt({ on: false });
    expect(trackWith(b, 'view_item', { value: 1 })).toBeNull();
    expect(a.gtag).not.toHaveBeenCalled();
    expect(b.gtag).not.toHaveBeenCalled();
  });

  it('solo analítica ⇒ Google sí, Meta no; solo publicidad ⇒ al revés', () => {
    const a = rt({ consent: { analytics: true, ads: false } });
    trackWith(a, 'add_to_cart', { items: [ITEM], value: 1 });
    expect(a.gtag).toHaveBeenCalled();
    expect(a.fbq).not.toHaveBeenCalled();
    const m = rt({ consent: { analytics: false, ads: true } });
    trackWith(m, 'add_to_cart', { items: [ITEM], value: 1 });
    expect(m.gtag).not.toHaveBeenCalled();
    expect(m.fbq).toHaveBeenCalledWith('track', 'AddToCart', { value: 1, currency: 'MXN', content_ids: ['card-1'], content_type: 'product', num_items: 1 });
  });

  it('purchase: transaction_id = Order.id y el píxel con eventID p_<Order.id> (dedupe con CAPI)', () => {
    const r = rt();
    trackWith(r, 'purchase', { transaction_id: 'ord-1', items: [ITEM], value: 120.5, shipping_cents: 9900, orderNumber: 'TCG-000123' });
    const [, , params] = r.gtag.mock.calls[0];
    expect(params).toEqual({ transaction_id: 'ord-1', items: [ITEM], value: 120.5, currency: 'MXN', shipping_cents: 9900, page_location: HREF });
    expect(r.fbq).toHaveBeenCalledWith('track', 'Purchase', expect.any(Object), { eventID: 'p_ord-1' });
  });

  it('§MKT.H: page_view va además al píxel como `PageView`, sin parámetros; en /card-show no', () => {
    const r = rt({ pathname: '/es', href: 'https://tcghunt.mx/es' });
    trackWith(r, 'page_view', { page_location: 'https://tcghunt.mx/es' });
    expect(r.fbq).toHaveBeenCalledWith('track', 'PageView', {});
    const cs = rt({ pathname: '/card-show', href: 'https://tcghunt.mx/card-show' });
    trackWith(cs, 'page_view', { page_location: 'https://tcghunt.mx/card-show' });
    expect(cs.fbq).not.toHaveBeenCalled();
  });

  it('§MKT.H: `quantity` viaja en items (ausente ⇒ no se inventa) y `num_items` cuenta unidades', () => {
    const acc = { item_id: 'a_acc-1', item_name: 'Binder', item_category: 'accessory', price: 250, quantity: 3 };
    const r = rt({ pathname: '/es/accesorios', href: 'https://tcghunt.mx/es/accesorios' });
    trackWith(r, 'add_to_cart', { items: [acc, ITEM], value: 870.5 });
    expect((r.gtag.mock.calls[0][2] as { items: unknown }).items).toEqual([acc, ITEM]);
    expect(r.fbq).toHaveBeenCalledWith('track', 'AddToCart', {
      value: 870.5, currency: 'MXN', content_ids: ['a_acc-1', 'card-1'], content_type: 'product', num_items: 4,
    });
  });

  it('first_utm_* solo con analítica y cookie th_first_utm', () => {
    const jar: CookieJar = {
      read: () => `th_first_utm=${encodeURIComponent(JSON.stringify({ source: 'ig', medium: 'bio', t: '2026-10-19T00:00:00Z' }))}`,
      write: () => undefined,
      hostname: 'tcghunt.mx',
    };
    const r = rt({ jar });
    trackWith(r, 'view_item', { value: 1 });
    expect(r.gtag.mock.calls[0][2]).toMatchObject({ first_utm_source: 'ig', first_utm_medium: 'bio' });
  });

  it('generate_lead no existe en el navegador (solo servidor)', () => {
    expect(Object.keys(EVENT_PARAMS)).not.toContain('generate_lead');
  });
});

describe('track() público', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/es/catalog/xy1-1');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    delete (window as unknown as { gtag?: unknown }).gtag;
    setRuntimeConsent({ analytics: false, ads: false }); // vacía la cola
    setRuntimeConsent(null);
    window.localStorage.removeItem('tcg_int');
  });

  it('con el modo off (sin variable) no llama a nada', () => {
    const gtag = vi.fn();
    (window as unknown as { gtag: unknown }).gtag = gtag;
    setRuntimeConsent({ analytics: true, ads: false });
    track('view_item', { value: 1 });
    expect(gtag).not.toHaveBeenCalled();
  });

  it('con on: un evento que llega antes del cargador espera y sale al vaciar (misma ruta)', () => {
    vi.stubEnv('NEXT_PUBLIC_MEASUREMENT_MODE', 'on');
    setRuntimeConsent({ analytics: true, ads: false });
    track('view_item', { value: 1 });
    const gtag = vi.fn();
    (window as unknown as { gtag: unknown }).gtag = gtag;
    flushPendingEvents();
    expect(gtag).toHaveBeenCalledWith('event', 'view_item', { value: 1, currency: 'MXN', page_location: `${window.location.origin}/es/catalog/xy1-1` });
  });

  it('§MKT-V2 6.5: ficha abierta SIN elección ⇒ el view_item espera y sale al aceptar (1 sola vez, misma ruta)', () => {
    vi.stubEnv('NEXT_PUBLIC_MEASUREMENT_MODE', 'on');
    setRuntimeConsent(null); // cookie leída, sin elección
    track('view_item', { value: 1 });
    const gtag = vi.fn();
    (window as unknown as { gtag: unknown }).gtag = gtag;
    expect(gtag).not.toHaveBeenCalled(); // nada sale antes de aceptar
    setRuntimeConsent({ analytics: true, ads: false }); // acepta
    flushPendingEvents();
    flushPendingEvents();
    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith('event', 'view_item', expect.objectContaining({ value: 1 }));
  });

  it('N-1: track(view_item) → setRuntimeConsent(null) → aceptar ⇒ el evento sale (null no vacía la cola)', () => {
    vi.stubEnv('NEXT_PUBLIC_MEASUREMENT_MODE', 'on');
    setRuntimeConsent(null);
    track('view_item', { value: 1 });
    setRuntimeConsent(null); // la cookie se vuelve a leer sin elección DESPUÉS de encolar
    const gtag = vi.fn();
    (window as unknown as { gtag: unknown }).gtag = gtag;
    setRuntimeConsent({ analytics: true, ads: false });
    flushPendingEvents();
    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith('event', 'view_item', expect.objectContaining({ value: 1 }));
  });

  it('un rechazo explícito vacía la cola', () => {
    vi.stubEnv('NEXT_PUBLIC_MEASUREMENT_MODE', 'on');
    setRuntimeConsent(null);
    track('view_item', { value: 1 });
    setRuntimeConsent({ analytics: false, ads: false });
    const gtag = vi.fn();
    (window as unknown as { gtag: unknown }).gtag = gtag;
    setRuntimeConsent({ analytics: true, ads: false });
    flushPendingEvents();
    expect(gtag).not.toHaveBeenCalled();
  });

  it('lo encolado en otra ruta no se manda al aceptar en esta', () => {
    vi.stubEnv('NEXT_PUBLIC_MEASUREMENT_MODE', 'on');
    setRuntimeConsent(null);
    track('view_item', { value: 1 });
    window.history.replaceState(null, '', '/es/catalog');
    setRuntimeConsent({ analytics: true, ads: false });
    const gtag = vi.fn();
    (window as unknown as { gtag: unknown }).gtag = gtag;
    flushPendingEvents();
    expect(gtag).not.toHaveBeenCalled();
  });

  it('§MKT-V2 §4: navegador marcado como propio ⇒ track no manda ni encola', () => {
    vi.stubEnv('NEXT_PUBLIC_MEASUREMENT_MODE', 'on');
    window.localStorage.setItem('tcg_int', '1');
    setRuntimeConsent({ analytics: true, ads: true });
    const gtag = vi.fn();
    (window as unknown as { gtag: unknown }).gtag = gtag;
    track('view_item', { value: 1 });
    window.localStorage.removeItem('tcg_int');
    flushPendingEvents();
    expect(gtag).not.toHaveBeenCalled();
  });
});

/** TL R1 (2026-10-19): gtag/fbq son código de terceros; si lanzan, la medición se lo traga. */
describe('barrera: la medición nunca lanza', () => {
  const boom = () => {
    throw new Error('tercero roto');
  };
  type W = { gtag?: unknown; fbq?: unknown; dataLayer?: unknown };
  afterEach(() => {
    vi.unstubAllEnvs();
    delete (window as unknown as W).gtag;
    delete (window as unknown as W).fbq;
    delete (window as unknown as W).dataLayer;
    setRuntimeConsent({ analytics: false, ads: false });
    setRuntimeConsent(null);
  });

  it('trackWith: gtag lanza ⇒ no sube y Meta igual recibe el evento', () => {
    const r = rt({ gtag: vi.fn(boom) as never });
    let out: ReturnType<typeof trackWith> | undefined;
    expect(() => {
      out = trackWith(r, 'purchase', { transaction_id: 'ord-1', value: 1 });
    }).not.toThrow();
    expect(r.fbq).toHaveBeenCalledWith('track', 'Purchase', expect.any(Object), { eventID: 'p_ord-1' });
    expect(out?.ga4).toBeUndefined();
    expect(out?.pixel?.name).toBe('Purchase');
  });

  it('trackWith: las dos lanzan ⇒ devuelve null, sin excepción', () => {
    const r = rt({ gtag: vi.fn(boom) as never, fbq: vi.fn(boom) as never });
    expect(trackWith(r, 'add_to_cart', { value: 1 })).toBeNull();
  });

  it('track() y flushPendingEvents() públicos con on: etiquetas que lanzan no suben', () => {
    vi.stubEnv('NEXT_PUBLIC_MEASUREMENT_MODE', 'on');
    window.history.replaceState(null, '', '/es/catalog/xy1-1');
    setRuntimeConsent({ analytics: true, ads: true });
    track('view_item', { value: 1 }); // espera: aún no hay etiquetas
    (window as unknown as W).gtag = vi.fn(boom);
    (window as unknown as W).fbq = vi.fn(boom);
    expect(() => flushPendingEvents()).not.toThrow();
    expect(() => track('purchase', { transaction_id: 'o', value: 1 })).not.toThrow();
  });

  it('loadMeasurement: un fallo al montar Google no sube y Meta se carga igual', async () => {
    const { loadMeasurement } = await import('./loader');
    // `dataLayer` congelado ⇒ el `push` del stub de gtag lanza dentro de `loadGoogle`.
    (window as unknown as W).dataLayer = Object.freeze([]);
    expect(() => loadMeasurement({ ga4: 'G-TEST123', pixel: '123456789012345' }, { analytics: true, ads: true })).not.toThrow();
    expect(typeof (window as unknown as W).fbq).toBe('function');
    document.querySelectorAll('script[data-th-measurement]').forEach((s) => s.remove());
  });
});
