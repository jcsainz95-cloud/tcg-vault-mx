'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { CardNumberCollection, CardPhotoViewer, type CardIdentity } from '@/components/domain/CardInfoDetail';
import { cn } from '@/lib/cn';
import { useFinishLabel } from '@/lib/finish-label';
import { lineCardFacts, reasonKey, type PaidUnassignedLine } from '@/lib/api/vault-unassigned';
import { sortPreparationItems } from '@/lib/preparation-order';
import type { Finish } from '@/types/contract';
import { SetGroupedList } from '../../m4/prep-shared';

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

const raw = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** §ORDEN-SET: mismo comparador que el servidor; clave de set, fecha, número y prefijo vienen del servidor dentro de `card` (no se derivan aquí). */
export function orderedBySet(lines: PaidUnassignedLine[]) {
  return sortPreparationItems(
    lines.map((line) => {
      const c = (line.card ?? {}) as Record<string, unknown>;
      return {
        line,
        inventoryItemId: line.orderItemId,
        folio: line.folio ?? '',
        card: {
          // Comparador: valores TAL CUAL del servidor (sin recortar); el único trim es la regla «tiene número» del comparador.
          name: raw(c.name) ?? '',
          finish: raw(line.finish) as Finish | null,
          setKey: raw(c.setKey),
          setName: raw(c.setName),
          number: raw(c.number),
          setReleaseDate: str(c.setReleaseDate),
          numberSort: typeof c.numberSort === 'number' ? c.numberSort : null,
          numberPrefix: typeof c.numberPrefix === 'string' ? c.numberPrefix : null,
          language: line.language,
        },
      };
    }),
  );
}

const TAG = 'font-mono text-[11px] uppercase tracking-[0.06em]';

/**
 * Dueño 2026-11-26: «Pagadas sin asignar (k)» en «Qué debe haber»: las cartas que el cliente PAGÓ y siguen «Requiere
 * atención» (sin copia igual) no son piezas a su nombre, así que ningún otro grupo las mostraba. Una fila por línea: foto,
 * nombre, set (nombre y clave), número, condición, folio original, pedido (enlace a su detalle) y motivo en frase llana.
 * Datos: `paidUnassigned` de la lectura física del cliente (ASSUMED; ver `PaidUnassignedLine`).
 */
export function PaidUnassignedBlock({ lines }: { lines: PaidUnassignedLine[] }) {
  const t = useTranslations('admin.vaults.physical.paidUnassigned');
  const tr = useTranslations('admin.m3.fulfillment');
  const finishLabel = useFinishLabel();
  if (lines.length === 0) return null;
  return (
    <section aria-labelledby="paid-unassigned-block" data-testid="paid-unassigned-block" className="flex flex-col gap-3">
      <h3 id="paid-unassigned-block" className={cn(TAG, 'text-accent')}>
        {t('title', { count: lines.length })}
      </h3>
      <p className="text-sm text-muted">{t('help')}</p>
      <SetGroupedList
        testId="paid-unassigned-items"
        items={orderedBySet(lines)}
        keyOf={(r) => r.inventoryItemId}
        render={({ line: l }) => {
          const f = lineCardFacts({ card: l.card, folio: l.folio, imageUrl: l.imageUrl, finish: l.finish });
          // Código legible (ptcgoCode) = `card.setCode` del servidor; null ⇒ sin código (⛔ no usar `setKey`).
          const c = (l.card ?? {}) as Record<string, unknown>;
          const identity: CardIdentity = {
            name: f.name ?? '—',
            sealed: f.isSealed,
            number: f.number,
            setName: f.setName,
            setCode: str(c.setCode),
            setPrintedTotal: typeof c.setPrintedTotal === 'number' ? c.setPrintedTotal : null,
            imageSmallUrl: f.imageUrl,
            imageLargeUrl: str(c.imageLargeUrl),
          };
          return (
            <li key={l.orderItemId} className="flex items-start gap-3 border-l-2 border-l-accent pl-3 text-sm text-text" data-testid={`paid-unassigned-${l.orderItemId}`}>
              <CardPhotoViewer
                card={identity}
                thumbClassName="w-[72px] shrink-0 self-start sm:w-16"
                testId={`paid-unassigned-photo-${l.orderItemId}`}
              />
              <div className="flex min-w-0 flex-col gap-1">
                <span lang="en" className="font-medium">{f.name ?? '—'}</span>
                <CardNumberCollection card={identity} testIdPrefix={`paid-unassigned-${l.orderItemId}`} />
                <span className="font-mono text-xs text-muted">
                  {[f.condition, finishLabel(f.finish), f.folio].filter(Boolean).join(' · ')}
                </span>
                <span className="text-xs text-accent">{tr('attention', { reason: tr(`reason.${reasonKey(l.reason)}`) })}</span>
                <Link
                  href={`/admin/m3/${l.orderId}`}
                  className="inline-flex min-h-[44px] items-center self-start text-xs text-text underline underline-offset-4 hover:text-accent focus-visible:shadow-focus focus-visible:outline-none"
                >
                  {t('order', { n: l.orderNumber ?? l.orderId })}
                </Link>
              </div>
            </li>
          );
        }}
      />
    </section>
  );
}
