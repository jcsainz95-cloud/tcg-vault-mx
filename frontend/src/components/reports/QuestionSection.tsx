'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { QueryState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';

type Q = { isLoading: boolean; isError: boolean; error?: unknown; refetch: () => unknown };

/** Tabla de hoy, plegada («Ver tabla»): ninguna tabla ni CSV desaparece. Con teclado: `<summary>` es enfocable. */
export function TableFold({ id, label, onOpen, children }: { id: string; label?: string; onOpen?: () => void; children: React.ReactNode }) {
  const t = useTranslations('admin.reports.kit');
  return (
    <details data-testid={`fold-${id}`} className="group border-t border-border pt-2" onToggle={(e) => e.currentTarget.open && onOpen?.()}>
      <summary className="min-h-[24px] cursor-pointer py-1 text-sm font-medium text-text focus-visible:shadow-focus focus-visible:outline-none">{label ?? t('seeTable')}</summary>
      <div className="mt-2 max-w-full overflow-x-auto">{children}</div>
    </details>
  );
}

/**
 * Sección-pregunta: título = pregunta de negocio, una frase-respuesta, UNA gráfica y la tabla plegada. La frase la arma el
 * llamador con cifras del servidor. Una lectura que falla solo estropea ESTA sección (§1b).
 */
export function QuestionSection({
  id,
  kicker,
  question,
  answer,
  href,
  hrefLabel,
  queries,
  caption,
  table,
  tableLabel,
  children,
}: {
  id: string;
  kicker?: string;
  question: string;
  answer?: React.ReactNode;
  href?: string;
  hrefLabel?: string;
  queries?: Q[];
  caption?: React.ReactNode;
  table?: React.ReactNode;
  tableLabel?: string;
  children: React.ReactNode;
}) {
  const qs = queries ?? [];
  return (
    <section id={id} aria-labelledby={`q-${id}`} data-testid={`q-${id}`} className="flex min-w-0 scroll-mt-6 flex-col gap-3 border-t-2 border-text pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        {kicker && <span className="eyebrow">{kicker}</span>}
        {href && hrefLabel && (
          <Link href={href} className="min-h-[24px] text-sm text-text underline underline-offset-2 hover:text-accent focus-visible:shadow-focus focus-visible:outline-none">
            {hrefLabel} <span aria-hidden>→</span>
          </Link>
        )}
      </div>
      <h2 id={`q-${id}`} className="font-serif text-[22px] leading-tight">{question}</h2>
      <QueryState
        isLoading={qs.some((q) => q.isLoading)}
        isError={qs.some((q) => q.isError)}
        error={qs.find((q) => q.isError)?.error}
        onRetry={() => qs.forEach((q) => q.refetch())}
        loading={<Skeleton className="h-40" />}
      >
        {answer && <p className="border-l-2 border-text pl-3 text-[15px]" data-testid={`answer-${id}`}>{answer}</p>}
        {children}
        {caption && <p className="text-xs text-muted">{caption}</p>}
        {table && <TableFold id={id} label={tableLabel}>{table}</TableFold>}
      </QueryState>
    </section>
  );
}
