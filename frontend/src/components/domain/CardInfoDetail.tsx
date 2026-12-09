'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { CardImage } from '@/components/ui/CardImage';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';

/**
 * §BOVEDA-DETALLE (contrato `API_CONTRACT_BOVEDA_DETALLE.md`, dueño 2026-12-08): UN solo componente de
 * «detalle de carta» para M4 «Pedidos por preparar», la ficha de bóveda del panel y «Mi bóveda».
 * Número, colección y foto grande con visor. Los campos nuevos del servidor son OPCIONALES: si faltan,
 * la vista se degrada (foto chica, número sin total) y nunca pinta «null», «undefined» ni «/» suelto.
 */

const clean = (v: string | null | undefined): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s === '' ? null : s;
};

/**
 * BD-2 (regla I-1): «025/198» SOLO si el número es puramente dígitos y hay total. Con prefijo o letras (TG05, GG12,
 * SWSH001…) o con «/» ya dentro ⇒ el número tal cual; sin número ⇒ null.
 */
export function formatCardNumber(number: string | null | undefined, printedTotal?: number | null): string | null {
  const n = clean(number);
  if (!n) return null;
  if (!/^\d+$/.test(n)) return n;
  if (typeof printedTotal === 'number' && Number.isFinite(printedTotal) && printedTotal > 0) return `${n}/${printedTotal}`;
  return n;
}

/** BD-3: «30th Celebration (CEL)»; sin código solo el nombre; sin nombre null. */
export function formatCollection(setName: string | null | undefined, setCode?: string | null): string | null {
  const name = clean(setName);
  if (!name) return null;
  const code = clean(setCode);
  return code ? `${name} (${code})` : name;
}

/** BD-4: grande ?? chica ?? null (el `CardImage` pinta el pozo/placeholder sin error). */
export function cardPhotoSrc(large?: string | null, small?: string | null): string | null {
  return clean(large) ?? clean(small) ?? null;
}

export interface CardIdentity {
  name: string;
  number?: string | null;
  setName?: string | null;
  setCode?: string | null;
  setPrintedTotal?: number | null;
  imageSmallUrl?: string | null;
  imageLargeUrl?: string | null;
  /** BD-8 (B-2/I-2): sellado ⇒ sin «Número» ni «Colección» en ninguna vista, diga lo que diga el dato. */
  sealed?: boolean;
}

/** Rótulo + valor de catálogo (`lang="en"`, BD-9). Devuelve null si no hay nada que mostrar. */
export function CardNumberCollection({
  card,
  className = '',
  testIdPrefix = 'card',
}: {
  card: CardIdentity;
  className?: string;
  testIdPrefix?: string;
}) {
  const t = useTranslations('cardInfo');
  const num = card.sealed ? null : formatCardNumber(card.number, card.setPrintedTotal);
  const col = card.sealed ? null : formatCollection(card.setName, card.setCode);
  if (!num && !col) return null;
  return (
    <dl className={`flex flex-col gap-0.5 text-sm ${className}`}>
      {num && (
        <div className="flex flex-wrap items-baseline gap-x-2">
          <dt className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">{t('number')}</dt>
          <dd className="tabular font-mono font-semibold text-text" lang="en" data-testid={`${testIdPrefix}-number`}>
            {num}
          </dd>
        </div>
      )}
      {col && (
        <div className="flex flex-wrap items-baseline gap-x-2">
          <dt className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">{t('collection')}</dt>
          <dd className="font-semibold text-text" lang="en" data-testid={`${testIdPrefix}-collection`}>
            {col}
          </dd>
        </div>
      )}
    </dl>
  );
}

/**
 * Foto de la fila (chica) que al tocar abre el visor con la grande. Sin ninguna foto ⇒ pozo sin
 * disparador. Esc cierra (Modal) y el foco vuelve al disparador (BD-4).
 */
export function CardPhotoViewer({
  card,
  thumbClassName = 'w-[72px] shrink-0 self-start sm:w-20',
  extra,
  testId = 'card-photo',
}: {
  card: CardIdentity;
  thumbClassName?: string;
  /** Contenido extra del visor (acabado, condición, folio…). */
  extra?: React.ReactNode;
  testId?: string;
}) {
  const t = useTranslations('cardInfo');
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const small = cardPhotoSrc(null, card.imageSmallUrl);
  const large = cardPhotoSrc(card.imageLargeUrl, card.imageSmallUrl);
  const close = () => {
    setOpen(false);
    // Tras desmontar el modal, el foco vuelve a la foto que lo abrió.
    requestAnimationFrame(() => trigger.current?.focus());
  };
  if (!large) {
    return <CardImage src={null} alt={card.name} className={thumbClassName} />;
  }
  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t('view', { card: card.name })}
        className={`${thumbClassName} focus-visible:shadow-focus focus-visible:outline-none print:pointer-events-none`}
        data-testid={`${testId}-trigger`}
      >
        <CardImage src={small ?? large} alt={card.name} />
      </button>
      <Modal
        open={open}
        onClose={close}
        title={card.name}
        titleLang="en"
        footer={
          <Button variant="secondary" className="min-h-[44px] w-full sm:w-auto" onClick={close}>
            {t('close')}
          </Button>
        }
      >
        <div className="flex flex-col items-center gap-3" data-testid={`${testId}-viewer`}>
          <CardImage src={large} alt={card.name} className="w-full max-w-[420px]" />
          <p className="self-stretch font-serif text-lg leading-tight text-text" lang="en">
            {card.name}
          </p>
          <CardNumberCollection card={card} className="self-stretch" testIdPrefix={`${testId}-viewer`} />
          {extra}
        </div>
      </Modal>
    </>
  );
}
