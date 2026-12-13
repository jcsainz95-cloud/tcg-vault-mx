'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useFinishLabel } from '@/lib/finish-label';
import type { PhotoCandidate } from '@/lib/api/photo';
import { stockTone, wouldExceed, type StockTone } from '@/lib/photo/stock';

const TONE: Record<StockTone, string> = {
  ok: 'border-success text-success',
  warn: 'border-warning text-warning',
  over: 'border-accent text-accent',
};

/** Texto del aviso «Ya tienes 8; con estas 3 pasarías de 10»: solo lo pinta la línea del cotizador (FS-14: el alta y el diálogo ya no avisan ni bloquean). */
export function useOverCapText() {
  const t = useTranslations('admin.photo.stock');
  return (total: number, requested: number, cap: number) => t('warn', { total, count: requested, cap });
}

/**
 * §FOTO-STOCK (FS-3, contrato §3): «En tienda N de 10» y, al tocarla, el desglose por versión (idioma, acabado, patrón, liga).
 * Solo conteos: ni el operador ni el súper-admin ven dinero aquí. `requested` = copias de la tanda de esa carta.
 * `alta`: solo «En tienda N» (sin «de 10», sin colores ni aviso: ahí el tope no es un límite; FS-14).
 * `stock === undefined` = no aplica (sellado, slab, búsqueda manual): no pinta nada. `null` = el conteo falló.
 */
export function StockLine({ c, requested, alta = false }: { c: PhotoCandidate; requested: number; alta?: boolean }) {
  const t = useTranslations('admin.photo.stock');
  const tc = useTranslations('admin.photo.card');
  const fl = useFinishLabel();
  const overText = useOverCapText();
  const [open, setOpen] = useState(false);
  const stock = c.stock;
  if (c.kind !== 'single' || stock === undefined) return null;
  if (stock === null) {
    return (
      <p role="status" data-testid="stock-unknown" className="border-l-4 border-warning pl-3 text-sm font-medium text-warning">
        {t('unknown')}
        <span className="block text-xs font-normal text-muted">{t('unknownHint')}</span>
      </p>
    );
  }
  const tone = stockTone(stock, requested);
  const over = !alta && wouldExceed(stock, requested);
  const rows = stock.byVersion.filter((v) => v.count > 0);
  const patternOf = (cardProductId: number | null | undefined): string | null => {
    if (cardProductId == null) return null;
    return (
      c.patternOptions?.find((p) => p.cardProductId === cardProductId)?.label ??
      c.versions?.find((v) => v.cardProductId === cardProductId && v.pattern)?.pattern?.label ??
      null
    );
  };
  const rowLabel = (v: (typeof rows)[number]): string => {
    const pattern = patternOf(v.cardProductId);
    return [v.language.toUpperCase(), fl(v.finish) ?? v.finish, pattern, v.stampType && !pattern ? tc('league') : null].filter(Boolean).join(' · ');
  };
  const panelId = `stock-${c.cardId ?? 'x'}-${c.rank}`;
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="stock" data-tone={alta ? 'neutral' : tone}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        data-testid="stock-line"
        className={cn('flex min-h-[44px] w-full items-center justify-between gap-2 border-l-4 bg-surface px-3 text-left text-sm font-semibold', alta ? 'border-border' : TONE[tone])}
      >
        <span className="min-w-0 break-words">{alta ? t('lineAlta', { total: stock.total }) : t('line', { total: stock.total, cap: stock.cap })}</span>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-normal text-muted">
          {open ? t('hide') : t('show')}
          <ChevronDown size={14} aria-hidden className={cn(open && 'rotate-180')} />
        </span>
      </button>
      {open && (
        <ul id={panelId} data-testid="stock-breakdown" className="flex flex-col gap-1 border border-border px-3 py-2 text-sm">
          {rows.length === 0 ? (
            <li className="text-muted">{t('none')}</li>
          ) : (
            rows.map((v, i) => (
              <li key={i} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 break-words">{rowLabel(v)}</span>
                <span className="font-mono">{v.count}</span>
              </li>
            ))
          )}
        </ul>
      )}
      {over && (
        <p role="status" data-testid="stock-warning" className="border-l-4 border-accent pl-3 text-sm font-medium text-accent">
          {overText(stock.total, requested, stock.cap)}
        </p>
      )}
    </div>
  );
}
