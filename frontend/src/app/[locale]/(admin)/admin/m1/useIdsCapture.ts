'use client';

import { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getCardVersions } from '@/lib/api';
import type { ManualVersionResponse } from '@/lib/api/manual-version';
import type { CardDTO, CardLanguage, CardVersionsResponse, Finish, PatternDTO, VersionComboDTO } from '@/types/contract';
import { captureModel, type CaptureModel } from './ids-capture';

/**
 * §IDS.4 / IDS-UX.2 — estado y consulta de «Idioma» y «Versión» de una pieza raw por dar de alta, del
 * alta rápida del cajón (`QuickAddSection`, opción A del dueño, HECHOS
 * 2026-11-05). Una sola fuente para: la consulta `GET …/cards/:cardId/versions`, el modelo puro (`captureModel`), los
 * campos que viajan en el alta (`language` solo si ≠ 'en'; `cardProductId` solo con liga, IDS-F11) y la vuelta a
 * «Inglés / Sin liga» tras cada alta.
 */
export interface IdsCapturePayload {
  language?: CardLanguage;
  cardProductId?: number;
  /** §BALL-8: solo con reverse en una carta con patrones; `null` = «Reverse normal» explícito. */
  pattern?: string | null;
}

export interface IdsCapture {
  enabled: boolean;
  language: CardLanguage;
  setLanguage: (l: CardLanguage) => void;
  stampProductId: number | null;
  setStampProductId: (id: number | null) => void;
  /** A2 (modo casilla): lo elegido en la fila «Acabado» cuando la liga tiene varios acabados y ninguno es el de la casilla. */
  chosenFinish: Finish | null;
  setChosenFinish: (f: Finish | null) => void;
  model: CaptureModel;
  data: CardVersionsResponse | undefined;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
  /** El `GET …/versions` nuevo que devuelve `attach`: sustituye la respuesta en caché sin volver a pedirla. */
  onAttached: (res: CardVersionsResponse) => void;
  /** §ALTA-LIGA-2: tras crear la versión a mano, vuelve a pedir `GET …/versions` y deja elegida la nueva (sello + acabado). */
  onManualCreated: (res: ManualVersionResponse, finish: Finish) => Promise<void>;
  /**
   * §ALTA-LIGA-2 (contrato §3): el alta dio 422 `PRODUCT_NOT_FOUND`/`PRODUCT_CARD_MISMATCH` (la versión manual ya se fusionó con
   * el producto real). Vuelve a pedir `GET …/versions` y re-selecciona la equivalente (mismo tipo y etiqueta compatible) o, sin
   * ella, «Sin liga». Así el reintento no repite el `productId` muerto.
   */
  onStaleProduct: () => Promise<void>;
  /** ¿La carta tiene algo que elegir? (español con precio, liga o candidatas). Solo inglés sin liga ⇒ `false`. Es `model.hasVersions` (TL-ALTA-5). */
  hasVersions: boolean;
  /** Campos del alta con lo elegido (cuerpo de hoy si inglés sin liga). */
  payload: IdsCapturePayload;
  /** Vuelve a «Inglés / Sin liga» (tras un alta, o al cambiar de carta). */
  reset: () => void;
  /** §BALL: versiones con patrón de la carta (de `combos[].pattern`); vacío = nada que elegir. */
  patternOptions: PatternDTO[];
  /** `undefined` = sin elegir; `null` = «Reverse normal»; código = esa versión. */
  pattern: string | null | undefined;
  setPattern: (p: string | null) => void;
  /** §BALL-ASC: `true` = la carta no tiene reverse normal (selector sin esa opción; todo sale de los patrones). */
  patternOnly: boolean;
  /** Hay patrones y el acabado del alta es reverse ⇒ la elección es obligatoria (BALL-9). */
  patternRequired: boolean;
  patternPending: boolean;
  /** Combo de la versión con patrón elegida (precio y compra sugerida del servidor) en el idioma vigente. */
  patternCombo: VersionComboDTO | null;
}

export function useIdsCapture(
  card: Pick<CardDTO, 'id' | 'availableFinishes'> | null,
  finish: Finish,
  options: {
    enabled: boolean;
    /**
     * Modo casilla (A2, I-6 «Acabado del alta»): el acabado lo fija quien llama (la casilla del binder) y el modelo NO
     * pasa el Acabado a burbujas; por versión, el acabado del alta se RESUELVE (`model.altaFinish`): el de la casilla si la
     * liga lo tiene, el único de la liga si es otro, o el elegido en la fila «Acabado» (`chosenFinish`) si tiene varios.
     */
    fixedFinish?: boolean;
  },
): IdsCapture {
  const { enabled, fixedFinish = false } = options;
  const queryClient = useQueryClient();
  const [language, setLanguage] = useState<CardLanguage>('en');
  const [stampProductId, setStampProductIdState] = useState<number | null>(null);
  const [chosenFinish, setChosenFinish] = useState<Finish | null>(null);

  const active = enabled && !!card;
  const query = useQuery({
    queryKey: ['card-versions', card?.id],
    queryFn: () => getCardVersions(card!),
    enabled: active,
  });
  const data = active ? query.data : undefined;
  const [patternChoice, setPatternState] = useState<string | null | undefined>(undefined);
  // §BALL: los combos con patrón no entran al modelo de idioma × liga (colisionarían con el reverse normal, misma clave).
  const baseData = useMemo(() => (data ? { ...data, combos: data.combos.filter((c) => !c.pattern) } : data), [data]);
  const patternOptions = useMemo(() => {
    const m = new Map<string, PatternDTO>();
    for (const c of data?.combos ?? []) if (c.pattern) m.set(c.pattern.code, c.pattern);
    return [...m.values()];
  }, [data]);
  // §BALL-ASC: sin reverse normal, un solo patrón va preseleccionado (derivado: sobrevive a `reset`); varios, ninguno.
  const patternOnly = data?.reverseNormal === false && patternOptions.length > 0 && finish === 'reverse_holo';
  const pattern: string | null | undefined = !patternOnly
    ? patternChoice
    : typeof patternChoice === 'string'
      ? patternChoice
      : patternOptions.length === 1
        ? patternOptions[0].code
        : undefined;
  const raw = captureModel(
    baseData,
    fixedFinish ? [finish] : card?.availableFinishes ?? [],
    finish,
    language,
    stampProductId,
    fixedFinish ? { chosenFinish } : undefined,
    patternOnly
      ? { combos: data!.combos.filter((c) => !!c.pattern), code: typeof pattern === 'string' ? pattern : undefined }
      : undefined,
  );
  const model: CaptureModel = fixedFinish ? { ...raw, finishOptions: null } : raw;

  const altaFinish: Finish = model.altaFinish ?? finish;
  const patternRequired = active && patternOptions.length > 0 && altaFinish === 'reverse_holo' && model.stampProductId == null;
  const patternPending = patternRequired && pattern === undefined;
  const patternCombo =
    patternRequired && typeof pattern === 'string'
      ? data?.combos.find((c) => c.pattern?.code === pattern && c.language === language && c.finish === 'reverse_holo') ?? null
      : null;
  const payload: IdsCapturePayload = active
    ? {
        ...(language !== 'en' ? { language } : {}),
        ...(model.stampProductId != null ? { cardProductId: model.stampProductId } : {}),
        ...(patternRequired && pattern !== undefined ? { pattern } : {}),
      }
    : {};

  // La fila «Acabado» es de la liga elegida: cambiar de versión la deja sin preselección (no se hereda).
  const setStampProductId = useCallback((id: number | null) => {
    setStampProductIdState(id);
    setChosenFinish(null);
  }, []);
  const setPattern = useCallback((p: string | null) => setPatternState(p), []);
  const reset = useCallback(() => {
    setPatternState(undefined);
    setLanguage('en');
    setStampProductIdState(null);
    setChosenFinish(null);
  }, []);
  const onAttached = useCallback(
    (res: CardVersionsResponse) => {
      if (card) queryClient.setQueryData(['card-versions', card.id], res);
    },
    [card, queryClient],
  );

  const onManualCreated = useCallback(
    async (res: ManualVersionResponse, finish: Finish) => {
      if (!card) return;
      // El GET manda: combos, candidatas y precios de la versión nueva salen de ahí (no se reconstruyen en el cliente).
      await queryClient.refetchQueries({ queryKey: ['card-versions', card.id] });
      setStampProductIdState(res.stamp.productId);
      setChosenFinish(finish);
    },
    [card, queryClient],
  );

  const onStaleProduct = useCallback(async () => {
    if (!card) return;
    const stale = model.stampProductId;
    const before = data?.combos.find((c) => c.stamp?.productId === stale)?.stamp ?? null;
    const fresh = await queryClient.fetchQuery({ queryKey: ['card-versions', card.id], queryFn: () => getCardVersions(card), staleTime: 0 });
    const norm = (x: string | null) => (x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
    const equivalent = before
      ? fresh.combos
          .map((c) => c.stamp)
          .find((st) => st && st.productId !== stale && st.type === before.type && (!norm(st.label) || !norm(before.label) || norm(st.label) === norm(before.label)))
      : null;
    setStampProductIdState(equivalent?.productId ?? null);
    setChosenFinish(null);
  }, [card, data, model.stampProductId, queryClient]);

  return {
    enabled: active,
    language,
    setLanguage,
    stampProductId,
    setStampProductId,
    chosenFinish,
    setChosenFinish,
    model,
    data,
    isLoading: active && query.isLoading,
    isError: active && query.isError,
    refetch: () => void query.refetch(),
    onAttached,
    onManualCreated,
    onStaleProduct,
    hasVersions: model.hasVersions,
    payload,
    reset,
    patternOptions,
    pattern,
    setPattern,
    patternOnly,
    patternRequired,
    patternPending,
    patternCombo,
  };
}
