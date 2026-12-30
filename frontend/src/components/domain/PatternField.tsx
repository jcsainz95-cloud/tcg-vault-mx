'use client';

import { useTranslations } from 'next-intl';
import { Select } from '@/components/ui/Select';
import type { PatternDTO } from '@/types/contract';
import { usePatternLabel } from './PatternText';

const NORMAL = '__normal__';

/**
 * §BALL · elección de la versión de un reverse con patrón (Poké Ball, Master Ball…). Sin predeterminado: `value` `undefined` =
 * «sin elegir» (el alta/cotización se detiene), `null` = «Reverse normal» (se manda `pattern:null` explícito) y un código =
 * esa versión (BALL-8/9: nunca se carga un Ball sola). Mismo `Select` de siempre: etiqueta mono, foco visible, error con icono.
 */
export function PatternField({
  options,
  value,
  onChange,
  showRequired = false,
  testId = 'pattern-field',
  label,
  allowNormal = true,
}: {
  options: readonly PatternDTO[];
  value: string | null | undefined;
  onChange: (v: string | null) => void;
  /** Pinta el aviso «Elige la versión» (el usuario intentó guardar o el servidor dio `PATTERN_CHOICE_REQUIRED`). */
  showRequired?: boolean;
  testId?: string;
  label?: string;
  /** `false` (`reverseNormal:false`, p. ej. ASC) = no se ofrece «Reverse normal»; solo los patrones. */
  allowNormal?: boolean;
}) {
  const t = useTranslations('pattern');
  const name = usePatternLabel();
  const sel = value === undefined ? '' : value === null ? NORMAL : value;
  return (
    <div data-testid={testId}>
      <Select
        label={label ?? t('field')}
        value={sel}
        placeholder={t('pick')}
        required
        onChange={(e) => {
          const v = e.target.value;
          if (v === '') return;
          onChange(v === NORMAL ? null : v);
        }}
        options={[...(allowNormal ? [{ value: NORMAL, label: t('normal') }] : []), ...options.map((p) => ({ value: p.code, label: name(p) }))]}
        hint={t(allowNormal ? 'hint' : 'hintNoNormal')}
        error={showRequired && value === undefined ? t('required') : undefined}
      />
    </div>
  );
}

/** Insignia de texto de una pieza/versión con patrón (tienda y admin). Sin color de marca nuevo: tinta sobre papel. */
export function PatternBadge({ pattern, className }: { pattern: PatternDTO; className?: string }) {
  const t = useTranslations('pattern');
  const name = usePatternLabel();
  const n = name(pattern);
  return (
    <span
      data-testid="pattern-badge"
      aria-label={t('aria', { name: n })}
      className={`inline-flex items-center border border-text px-1.5 font-mono text-[11px] uppercase leading-5 tracking-[0.06em] ${className ?? ''}`}
    >
      {n}
    </span>
  );
}
