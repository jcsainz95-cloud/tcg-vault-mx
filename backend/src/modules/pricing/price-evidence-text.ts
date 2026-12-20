/** price-evidence-text.ts — textos de los correos de §PRECIO-EVIDENCIA (puro): dinero sin «MX$0.00» y plurales correctos. */

const group = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** `MX$1,234.50` con tipo de cambio; sin él (≤ 0) la cifra sale en dólares (`US$749.40`), jamás `MX$0.00`. */
export function moneyText(usdCents: number, usdToMxnRate: number): string {
  if (!(usdToMxnRate > 0)) return `US$${group(Math.floor(usdCents / 100))}.${String(usdCents % 100).padStart(2, '0')}`;
  const mxn = Math.round(usdCents * usdToMxnRate);
  return `MX$${group(Math.floor(mxn / 100))}.${String(mxn % 100).padStart(2, '0')}`;
}

export function previewSubject(total: number): string {
  return total === 1 ? 'Precios: mañana cambia 1 precio' : `Precios: mañana cambian ${total} precios`;
}
export function cutSubject(total: number): string {
  return `Precios corregidos: ${total}`;
}
export function biggestHeading(n: number): string {
  return n === 1 ? 'El cambio más grande' : `Los ${n} cambios más grandes`;
}
export function tomorrowChanges(n: number): string {
  return n === 1 ? 'Mañana cambia 1 precio' : `Mañana cambian ${n} precios`;
}
export function todayCorrected(n: number): string {
  return n === 1 ? 'Hoy se corrigió 1 precio' : `Hoy se corrigieron ${n} precios`;
}
