'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Minus, Plus } from 'lucide-react';
import { bulkRemoveInventory } from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import type {
  BulkRemoveInventoryResponse,
  Finish,
  InventoryItemDTO,
  RemoveReason,
  SealedCondition,
  VersionChoiceRequiredDetails,
  VersionDTO,
} from '@/types/contract';
import { usePatternLabel } from '@/components/domain/PatternText';
import { PillToggleGroup } from '@/components/domain/VersionPills';
import { localUid } from '@/components/master-set/capture';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';

/**
 * Baja rápida de inventario — P-29 (DESIGN_SYSTEM §16.5, simétrico al alta rápida P-19). Da de baja
 * N piezas de la MISMA variante (carta + acabado, o carta + sellado) de un golpe: cantidad + motivo
 * de merma (`reason`, enum OBLIGATORIO) + nota de texto libre (`note`, OBLIGATORIA no-vacía) +
 * confirmación simple. La operación es ATÓMICA (backend): baja las N o ninguna
 * (422 INSUFFICIENT_STOCK). MONEY-SAFE: el stepper se capa contra el conteo VISIBLE de piezas
 * ajustables (`removableCount`) y el CTA se deshabilita cuando no hay ninguna o la nota está vacía
 * — barrera de UI; el backend es la barrera dura. `batchKey` (v1.35, idempotency key por intento,
 * mismo patrón que QuickAdd/adjustFound) cierra el «encogimiento fantasma» de un reintento tras un
 * timeout ambiguo: se genera una vez por operación y se reusa en el reintento del mismo submit.
 *
 * §BALL-ASC: en raw la baja es POR VERSIÓN (`version.key`: idioma, liga o patrón). Una sola en existencia ⇒ sin selector;
 * varias ⇒ «¿Cuál das de baja?» sin preselección, botón apagado hasta elegir y cantidad topada a esa versión. Siempre viaja
 * `versionKey`; cambiar de versión o de cantidad genera otra `batchKey`.
 * BASC-Q1: si el cajón no tiene todas las piezas (`incompleteTotal`) NO se agrupa lo cargado ni se manda `versionKey`:
 * decide el servidor (422 con la lista completa de versiones) y de ahí sale el selector.
 */

const REMOVE_REASONS: RemoveReason[] = ['perdida', 'danada', 'error_captura'];

export interface QuickRemoveTarget {
  cardId: string;
  productType: 'raw' | 'sealed';
  finish: Finish;
  sealedCondition?: SealedCondition;
}

export interface QuickRemoveProps {
  target: QuickRemoveTarget;
  /** Conteo VISIBLE de piezas ajustables de esta variante (platform, in_stock|listed). */
  removableCount: number;
  /** §BALL-ASC (solo raw): las piezas ajustables del cajón, para agruparlas por versión. */
  pieces?: readonly Pick<InventoryItemDTO, 'version' | 'pattern'>[];
  /** BASC-Q1 (solo raw): total de la casilla cuando hay más piezas que las cargadas; `removableCount`/`pieces` no sirven. */
  incompleteTotal?: number;
  /** Refresca lista de piezas/agregados tras la baja. */
  onRemoved?: (res: BulkRemoveInventoryResponse) => void;
  onToast?: (msg: string) => void;
}

interface VersionGroup {
  version: VersionDTO;
  available: number;
}

function groupByVersion(pieces: NonNullable<QuickRemoveProps['pieces']>): VersionGroup[] {
  const groups = new Map<string, VersionGroup>();
  for (const p of pieces) {
    // Sin `version` (servidor anterior) la pieza es inglés sin liga.
    const version: VersionDTO = p.version ?? { key: 'en', language: 'en', stamp: null };
    const found = groups.get(version.key);
    if (found) found.available += 1;
    else groups.set(version.key, { version: { ...version, pattern: version.pattern ?? p.pattern ?? null }, available: 1 });
  }
  return [...groups.values()].sort((a, b) => a.version.key.localeCompare(b.version.key));
}

export function QuickRemoveSection({ target, removableCount, pieces, incompleteTotal, onRemoved, onToast }: QuickRemoveProps) {
  const t = useTranslations('admin.quickRemove');
  const tReason = useTranslations('masterSet.adjust.reason');
  const tRoot = useTranslations();
  const errorRef = useRef<HTMLDivElement>(null);

  const [qty, setQty] = useState('1');
  const [reason, setReason] = useState<RemoveReason>('perdida');
  const [note, setNote] = useState('');
  // La confirmación recuerda PARA QUÉ versión se pidió: si la lista cambia bajo los pies, deja de valer.
  const [confirmingFor, setConfirmingFor] = useState<string | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  // 422 `VERSION_CHOICE_REQUIRED`: el servidor ve varias versiones; manda su lista.
  const [serverGroups, setServerGroups] = useState<VersionGroup[] | null>(null);
  const tv = useTranslations('version');
  const patternName = usePatternLabel();

  const partial = incompleteTotal != null;
  const groups = target.productType === 'raw' ? serverGroups ?? (partial ? [] : groupByVersion(pieces ?? [])) : [];
  const mustChoose = groups.length > 1;
  const selected = mustChoose ? groups.find((g) => g.version.key === choice) ?? null : groups[0] ?? null;
  const versionPending = mustChoose && !selected;
  // Lista incompleta y sin respuesta del servidor: el tope es el total; si no alcanza, responde INSUFFICIENT_STOCK.
  const unknownVersions = partial && !serverGroups;
  const available = selected ? selected.available : incompleteTotal ?? removableCount;
  const anyPattern = groups.some((g) => g.version.pattern);
  const confirmKey = selected?.version.key ?? '';
  const confirming = !versionPending && confirmingFor === confirmKey;
  const setConfirming = (on: boolean) => setConfirmingFor(on ? confirmKey : null);

  function versionName(v: VersionDTO): string {
    return [
      tv(`language.${v.language}`),
      v.stamp ? [tv(`chip.${v.stamp.type}`), v.stamp.label].filter(Boolean).join(' · ') : null,
      v.pattern ? patternName(v.pattern) : anyPattern && !v.stamp && target.finish === 'reverse_holo' ? tRoot('pattern.normal') : null,
    ]
      .filter(Boolean)
      .join(' · ');
  }

  const noneRemovable = !partial && removableCount < 1;
  // qty válido: entero ≥1 y ≤ conteo visible (money-safe: nunca ofrecer bajar de más).
  const qtyNum = Math.min(
    Math.max(1, Math.floor(Number(qty) || 1)),
    Math.max(1, available),
  );
  // `note` es OBLIGATORIA (backend `@IsString() note!` no-vacío): sin ella toda baja real cae en
  // 400 VALIDATION_ERROR. Barrera de UI: no se puede confirmar/enviar con la nota vacía.
  const noteTrimmed = note.trim();
  const noteInvalid = noteTrimmed === '';

  // batchKey idempotente POR INTENTO (mismo patrón que QuickAdd/adjustFound): estable durante los
  // reintentos del MISMO submit, rota tras un éxito. Cierra el «encogimiento fantasma».
  const batchKeyRef = useRef<string | null>(null);
  function ensureBatchKey(): string {
    if (batchKeyRef.current === null) batchKeyRef.current = localUid('qrem');
    return batchKeyRef.current;
  }

  /** §BALL-ASC: otra versión u otra cantidad = otra operación. */
  function newOperation() {
    batchKeyRef.current = null;
    setConfirmingFor(null);
  }

  const submit = useMutation({
    mutationFn: () =>
      bulkRemoveInventory({
        cardId: target.cardId,
        finish: target.finish,
        quantity: qtyNum,
        reason, // enum OBLIGATORIO (motivo elegido antes de confirmar).
        note: noteTrimmed, // texto libre OBLIGATORIO no-vacío (paridad con la baja por-pieza).
        batchKey: ensureBatchKey(),
        productType: target.productType,
        ...(selected ? { versionKey: selected.version.key } : {}),
        ...(target.productType === 'sealed' && target.sealedCondition !== undefined
          ? { sealedCondition: target.sealedCondition }
          : {}),
      }),
    onSuccess: (res) => {
      // Éxito → la siguiente baja usa una batchKey nueva (un reintento del MISMO intento fallido
      // reusa la key = replay idempotente en backend). `idempotentReplay` se consume sin romper el
      // tipado; no hace falta pintarlo.
      batchKeyRef.current = null;
      setConfirming(false);
      setQty('1');
      setNote('');
      setChoice(null);
      setServerGroups(null);
      onRemoved?.(res);
      onToast?.(t('success', { count: res.removed }));
    },
    onError: (e) => {
      if (e instanceof ApiClientError && e.code === 'VERSION_CHOICE_REQUIRED') {
        const versions = (e.details as unknown as VersionChoiceRequiredDetails | undefined)?.versions ?? [];
        if (versions.length > 0) setServerGroups(versions);
        setChoice(null);
        setQty('1');
        newOperation();
        return;
      }
      // La confirmación y la batchKey se mantienen: el reintento del mismo submit reusa la key
      // para que el backend lo trate idempotente (no re-baja otras N piezas).
    },
  });

  useEffect(() => {
    if (submit.isError && errorRef.current) {
      errorRef.current.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      errorRef.current.focus();
    }
  }, [submit.isError]);

  function errorMessage(e: unknown): string {
    if (e instanceof ApiClientError) {
      // INSUFFICIENT_STOCK trae `{ available, requested }`: carrera (otra baja/venta vació el stock).
      if (e.code === 'INSUFFICIENT_STOCK') {
        const available =
          typeof e.details?.available === 'number' ? (e.details.available as number) : 0;
        return t('insufficientStock', { available });
      }
      if (e.code === 'VERSION_CHOICE_REQUIRED') return t('choiceRequired');
      if (tRoot.has(`error.${e.code}`)) return tRoot(`error.${e.code}`);
      return e.message;
    }
    return tRoot('common.errorGeneric');
  }

  return (
    <section className="flex flex-col gap-4" aria-label={t('title')}>
      {submit.isError && (
        <div ref={errorRef} tabIndex={-1} className="outline-none">
          <Banner variant="danger" role="alert">
            {errorMessage(submit.error)}
          </Banner>
        </div>
      )}
      {submit.data && !submit.isError && (
        <Banner variant="success" role="status">
          {t('success', { count: submit.data.removed })}
        </Banner>
      )}

      {noneRemovable ? (
        <p className="text-sm text-muted">{t('noneRemovable')}</p>
      ) : (
        <>
          {mustChoose && (
            <PillToggleGroup
              testId="quick-remove-version"
              label={t('versionLabel')}
              options={groups.map((g) => ({
                value: g.version.key,
                label: t('versionOption', { version: versionName(g.version), count: g.available }),
              }))}
              value={choice ?? ''}
              onChange={(v) => {
                if (v === choice) return;
                submit.reset();
                setChoice(v);
                setQty('1');
                newOperation();
              }}
            />
          )}

          <p className="text-xs text-muted">
            {unknownVersions ? t('incomplete') : t('available', { count: available })}
          </p>
          {versionPending && <p className="text-xs text-accent">{t('versionPick')}</p>}

          {/* 1. Cantidad — stepper capado al conteo visible. */}
          <div className="flex flex-col gap-2">
            <span className="eyebrow">{t('qty')}</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label={t('qtyMinus')}
                disabled={qtyNum <= 1}
                aria-disabled={qtyNum <= 1}
                className="flex h-11 w-11 items-center justify-center border border-border-strong text-text enabled:hover:bg-surface-2 focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-2 disabled:text-muted disabled:opacity-45"
                onClick={() => {
                  newOperation();
                  setQty(String(Math.max(1, qtyNum - 1)));
                }}
              >
                <Minus size={16} />
              </button>
              <input
                aria-label={t('qty')}
                inputMode="numeric"
                className="h-11 w-14 border-y border-border-strong bg-transparent text-center font-mono tabular-nums text-base outline-none"
                value={qty}
                onChange={(e) => {
                  newOperation();
                  setQty(e.target.value);
                }}
                onBlur={() => setQty(String(qtyNum))}
              />
              <button
                type="button"
                aria-label={t('qtyPlus')}
                disabled={versionPending || qtyNum >= available}
                aria-disabled={versionPending || qtyNum >= available}
                className="flex h-11 w-11 items-center justify-center border border-border-strong text-text enabled:hover:bg-surface-2 focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-2 disabled:text-muted disabled:opacity-45"
                onClick={() => {
                  newOperation();
                  setQty(String(Math.min(available, qtyNum + 1)));
                }}
              >
                <Plus size={16} />
              </button>
            </div>
          </div>

          {/* 2. Motivo de la baja (merma) — enum OBLIGATORIO. */}
          <Select
            label={t('reasonLabel')}
            options={REMOVE_REASONS.map((r) => ({ value: r, label: tReason(r) }))}
            value={reason}
            onChange={(e) => {
              setConfirming(false);
              setReason(e.target.value as RemoveReason);
            }}
          />

          {/* 3. Nota de la baja — texto libre OBLIGATORIO (backend la exige no-vacía). */}
          <Input
            label={t('noteLabel')}
            value={note}
            onChange={(e) => {
              setConfirming(false);
              setNote(e.target.value);
            }}
            error={note !== '' && noteInvalid ? t('noteRequired') : undefined}
            hint={t('noteHint')}
          />

          {/* 4. CTA con confirmación simple (dos pasos, sin modal). */}
          {confirming ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-text">{t('confirmBody', { count: qtyNum })}</p>
              {mustChoose && selected && <p className="text-sm font-medium text-text">{versionName(selected.version)}</p>}
              <div className="flex gap-2">
                <Button
                  variant="destructive"
                  className="flex-1"
                  onClick={() => submit.mutate()}
                  disabled={submit.isPending}
                  loading={submit.isPending}
                >
                  {submit.isPending ? t('loading') : t('confirmCta', { count: qtyNum })}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setConfirming(false)}
                  disabled={submit.isPending}
                >
                  {t('cancel')}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              variant="destructive"
              className="w-full"
              disabled={noteInvalid || versionPending}
              onClick={() => setConfirming(true)}
            >
              {t('cta', { count: qtyNum })}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
