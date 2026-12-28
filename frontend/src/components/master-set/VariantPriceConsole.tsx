'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { putVariantControls, overridePrice } from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import type {
  Finish,
  VariantControlsRequest,
  VariantControlsResponse,
  VariantPricingDTO,
} from '@/types/contract';
import type { AppLocale } from '@/i18n/routing';
import { formatDate, formatMoneyCents } from '@/lib/format';
import { useRole } from '@/lib/role';
import { Link } from '@/i18n/navigation';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import {
  BASIS_SUFFIX,
  PriceBasisTag,
  useBasisSuffixTitle,
} from '@/components/domain/PriceBasisTag';

/**
 * Consola de TRES precios por (carta, variante) — P-18 (DESIGN_SYSTEM §16.3, ARCHITECTURE §4.26b).
 * Dos piezas: el bloque COMPACTO de solo-lectura para la teja del binder (a) y la consola COMPLETA
 * de edición para el panel drill-down (b). El WRITE es `super_admin` (el front esconde la edición;
 * el guard del backend lo impone). Dinero honesto: sin precio = «—», nunca $0.
 */

// ---------------------------------------------------------------------------
// (a) Bloque compacto en la teja — MERCADO / COMPRA / VENTA con marcador de origen.
// ---------------------------------------------------------------------------

function CompactRow({
  label,
  cents,
  suffix,
  suffixTitle,
  suffixClass,
  aria,
  pendingTitle,
}: {
  label: string;
  cents: number | null;
  suffix?: string;
  suffixTitle?: string;
  suffixClass?: string;
  aria: string;
  pendingTitle: string;
}) {
  const locale = useLocale() as AppLocale;
  return (
    <span
      className="flex items-baseline justify-between gap-2 font-mono text-[11px]"
      aria-label={aria}
      {...(cents == null ? { title: pendingTitle } : {})}
    >
      <span className="uppercase tracking-[0.06em] text-muted">{label}</span>
      <span className="tabular-nums text-text">
        {cents != null ? (
          <>
            {formatMoneyCents(cents, locale)}
            {suffix && (
              <span className={suffixClass} title={suffixTitle} aria-hidden>
                {' '}
                {suffix}
              </span>
            )}
          </>
        ) : (
          <>
            <span className="text-muted" aria-hidden>
              —
            </span>
            {/* El marcador SOBREVIVE al «—»: una variante retenida por el guardarraíl no tiene
                precio publicable, y el `·!` es justo lo que explica por qué (§21.9b). */}
            {suffix && (
              <span className={suffixClass} title={suffixTitle} aria-hidden>
                {' '}
                {suffix}
              </span>
            )}
          </>
        )}
      </span>
    </span>
  );
}

/**
 * Bloque compacto (§16.3a + §21.9a/b): tres renglones bajo el conteo de la casilla. Solo lectura; el
 * write vive en el panel.
 *
 * Marcadores (texto, no iconos): `·M` = override manual · `·B` = bounty EFECTIVO (solo compra) ·
 * **`·P` = ganó la constante del eje** (el piso en venta, el mínimo en compra) — es nuevo y
 * necesario: «el piso ganó» es justo lo que el dueño necesita ver para detectar un **piso mal
 * calibrado**, y es la causa de que la ficha pública NO muestre el mercado · **`·!` = retenida por
 * el guardarraíl** (rareza premium que aterrizó en el piso/bin): no se publica / no se cotiza. Con
 * `·!` NO se pinta `·P` — la retención implica el piso y la causa va en el nombre accesible.
 */
export function VariantPricingCompact({
  pricing,
  marketRefCents,
}: {
  pricing: VariantPricingDTO;
  marketRefCents: number | null | undefined;
}) {
  const t = useTranslations('admin.pricing.console');
  const tBasis = useTranslations('status.priceBasis');
  const locale = useLocale() as AppLocale;
  const suffixTitle = useBasisSuffixTitle();
  const money = (c: number | null) => (c != null ? formatMoneyCents(c, locale) : t('pendingShort'));

  const buyHeld = pricing.buy.premiumAtFloor;
  const sellHeld = pricing.sell.premiumAtFloor;
  const buySuffix = buyHeld ? '·!' : BASIS_SUFFIX[pricing.buy.source];
  const sellSuffix = sellHeld ? '·!' : BASIS_SUFFIX[pricing.sell.source];
  const buySuffixTitle = buyHeld ? t('heldByGuardrailBuy') : suffixTitle(pricing.buy.source, 'buy');
  const sellSuffixTitle = sellHeld
    ? t('heldByGuardrailSell')
    : suffixTitle(pricing.sell.source, 'sell');
  // El marcador es TEXTO y forma parte del nombre accesible del renglón (§21.10).
  const buyAria = t('rowAriaSource', {
    label: t('buy'),
    value: money(pricing.buy.effectiveCents),
    source: buyHeld ? t('heldByGuardrailBuy') : tBasis(pricing.buy.source),
  });
  const sellAria = t('rowAriaSource', {
    label: t('sell'),
    value: money(pricing.sell.effectiveCents),
    source: sellHeld ? t('heldByGuardrailSell') : tBasis(pricing.sell.source),
  });

  return (
    <span className="mt-1.5 flex flex-col gap-0.5" data-testid="variant-price-compact">
      <CompactRow
        label={t('market')}
        cents={marketRefCents ?? null}
        aria={t('rowAria', { label: t('market'), value: money(marketRefCents ?? null) })}
        pendingTitle={t('pendingTitle')}
      />
      <CompactRow
        label={t('buy')}
        cents={pricing.buy.effectiveCents}
        suffix={buySuffix}
        suffixTitle={buySuffixTitle}
        suffixClass={
          buyHeld || pricing.buy.source === 'bounty'
            ? 'font-medium text-accent'
            : 'font-medium text-text'
        }
        aria={buyAria}
        pendingTitle={t('pendingTitle')}
      />
      <CompactRow
        label={t('sell')}
        cents={pricing.sell.effectiveCents}
        suffix={sellSuffix}
        suffixTitle={sellSuffixTitle}
        suffixClass={sellHeld ? 'font-medium text-accent' : 'font-medium text-text'}
        aria={sellAria}
        pendingTitle={t('pendingTitle')}
      />
    </span>
  );
}

// ---------------------------------------------------------------------------
// (b) Consola completa en el panel drill-down — edición super_admin, lectura para el resto.
// ---------------------------------------------------------------------------

// v2.0 (§21.9a): la fuente del efectivo se rotula con el MAPA CANÓNICO de `priceBasis`
// (`PriceBasisTag`), compartido con el previsualizador del editor y la cola de pendientes. El par
// `REGLA`/`FALLBACK` ya no existe: no hay reglas, hay una curva.

/** Pesos capturados → centavos (round). '' → null (sin override). NaN → undefined (inválido). */
function parsePesos(v: string): number | null | undefined {
  const s = v.trim();
  if (s === '') return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return undefined;
  return Math.round(n * 100);
}

/** Lo que enseñan los campos de la consola (texto de cada control). */
interface ConsoleFields {
  buy: string;
  sell: string;
  bountyOn: boolean;
  bountyPrice: string;
  bountyTarget: string;
}

function fieldsOf(pricing: VariantPricingDTO): ConsoleFields {
  const pesos = (cents: number | null | undefined) => (cents != null ? String(cents / 100) : '');
  const bounty = pricing.bounty ?? null;
  return {
    buy: pesos(pricing.buy.overrideCents),
    sell: pesos(pricing.sell.overrideCents),
    bountyOn: bounty?.enabled ?? false,
    bountyPrice: pesos(bounty?.priceCents),
    bountyTarget: bounty?.targetQty != null ? String(bounty.targetQty) : '',
  };
}

/** ¿Dicen la misma cifra? («1234» y «1234.00» sí): reescribir el mismo número no es cambiarlo. */
const sameAmount = (a: string, b: string) => parsePesos(a) === parsePesos(b);

/** Llega un precio nuevo: los campos que la persona no ha tocado lo siguen; lo que tecleó se queda. */
function rebaseFields(typed: ConsoleFields, before: ConsoleFields, after: ConsoleFields): ConsoleFields {
  return {
    buy: sameAmount(typed.buy, before.buy) ? after.buy : typed.buy,
    sell: sameAmount(typed.sell, before.sell) ? after.sell : typed.sell,
    bountyOn: typed.bountyOn === before.bountyOn ? after.bountyOn : typed.bountyOn,
    bountyPrice: sameAmount(typed.bountyPrice, before.bountyPrice) ? after.bountyPrice : typed.bountyPrice,
    bountyTarget: sameAmount(typed.bountyTarget, before.bountyTarget) ? after.bountyTarget : typed.bountyTarget,
  };
}

interface VariantPriceConsoleBaseProps {
  cardId: string;
  finish: Finish;
  /** Precio vigente que conoce el dueño de la vista; la consola lo adopta cuando cambia. */
  pricing: VariantPricingDTO;
  marketRefCents: number | null | undefined;
  marketCapturedDate?: string | null;
  /** Estado resuelto tras el write PUT variant-controls (payload íntegro del contrato). */
  onSaved?: (res: VariantControlsResponse) => void;
  /** Algo cambió server-side (override guardado, mercado fijado): el dueño de la vista refetchea. */
  onChanged?: () => void;
  /** Aviso efímero (toast del dueño de la vista); fallback: banner inline. */
  onToast?: (msg: string) => void;
}

/**
 * `gradeKey` es una CLAVE DE DINERO: con `productType='graded'` el tipo lo exige (no hay
 * default mágico tipo "PSA 10"); en raw es opcional y la clave canónica del contrato es `raw:NM`.
 */
export type VariantPriceConsoleProps = VariantPriceConsoleBaseProps &
  ({ productType?: 'raw'; gradeKey?: string } | { productType: 'graded'; gradeKey: string });

export function VariantPriceConsole(props: VariantPriceConsoleProps) {
  const {
    cardId,
    finish,
    gradeKey,
    marketRefCents,
    marketCapturedDate,
    onSaved,
    onChanged,
    onToast,
  } = props;
  const productType = props.productType ?? 'raw';
  // Clave para POST /admin/pricing/override: en graded viene garantizada por el tipo;
  // en raw la clave canónica del contrato es `raw:NM` (no es un default inventado).
  const marketGradeKey: string = props.productType === 'graded' ? props.gradeKey : gradeKey ?? 'raw:NM';
  const t = useTranslations('admin.pricing.console');
  const tb = useTranslations('admin.bounty');
  const tRoot = useTranslations();
  const locale = useLocale() as AppLocale;
  const { isSuperAdmin } = useRole();
  const errorRef = useRef<HTMLDivElement>(null);

  const money = (c: number) => formatMoneyCents(c, locale);

  // M-1: el pricing RESUELTO y los campos viven juntos — sembrados por el prop y actualizados con
  // `VariantControlsResponse.pricing` de cada write. Si llega otro precio (relectura del dueño de la vista), los campos
  // sin tocar lo siguen: «Efectivo» y el campo nunca cuentan cosas distintas.
  const [form, setForm] = useState(() => ({ pricing: props.pricing, fields: fieldsOf(props.pricing) }));
  useEffect(() => {
    setForm((f) =>
      f.pricing === props.pricing
        ? f
        : { pricing: props.pricing, fields: rebaseFields(f.fields, fieldsOf(f.pricing), fieldsOf(props.pricing)) },
    );
  }, [props.pricing]);
  const { pricing } = form;
  const { buy: buyInput, sell: sellInput, bountyOn, bountyPrice, bountyTarget } = form.fields;
  const setField = <K extends keyof ConsoleFields>(key: K, value: ConsoleFields[K]) =>
    setForm((f) => ({ ...f, fields: { ...f.fields, [key]: value } }));
  const setBuyInput = (v: string) => setField('buy', v);
  const setSellInput = (v: string) => setField('sell', v);
  const bounty = pricing.bounty ?? null;
  // v2.0 (§N.6): `effective=false` ⇔ el bounty quedó por debajo (o IGUAL) de la tarifa vigente.
  // §CONSOLAS-ANCLA: sin precio comprobado el bounty está EN PAUSA; nunca «rebasado» ni «precio explícito».
  const bountyPaused = bounty?.paused === true;
  const bountyOutbid =
    !bountyPaused && bounty?.enabled === true && bounty.effective === false && bounty.curveQuoteCents != null;
  const [inlineOk, setInlineOk] = useState<string | null>(null);
  // "Fijar mercado" (referencia M2) — mini-form inline; solo cuando el mercado está pendiente.
  const [marketInput, setMarketInput] = useState('');

  const buyCents = parsePesos(buyInput);
  const sellCents = parsePesos(sellInput);
  const bountyPriceCents = parsePesos(bountyPrice);
  const bountyTargetQty = bountyTarget.trim() === '' ? null : Math.floor(Number(bountyTarget));

  const buyInvalid = buyCents === undefined || (buyCents != null && buyCents <= 0);
  const sellInvalid = sellCents === undefined || (sellCents != null && sellCents <= 0);
  const bountyPriceMissing = bountyOn && (bountyPriceCents == null || bountyPriceCents <= 0);
  const bountyTargetInvalid =
    bountyTarget.trim() !== '' && (!Number.isFinite(bountyTargetQty) || (bountyTargetQty ?? 0) < 1);

  // Premium sobre la CURVA (§16.7a + §21.9d): bountyPrice − cotización vigente de la curva.
  const premium = useMemo(() => {
    if (bountyPriceCents == null || bountyPriceCents <= 0) return null;
    const suggested = pricing.buy.suggestedCents;
    if (suggested == null) return { noSuggested: true as const };
    const abs = bountyPriceCents - suggested;
    const pct = suggested > 0 ? Math.round((abs / suggested) * 100) : 0;
    return { noSuggested: false as const, abs, pct };
  }, [bountyPriceCents, pricing.buy.suggestedCents]);

  const save = useMutation({
    mutationFn: (req: VariantControlsRequest) => putVariantControls(cardId, finish, req),
    onSuccess: (res, req) => {
      const faces = [req.buyOverrideCents, req.sellOverrideCents].filter((v) => v !== undefined);
      const onlyRemoved = !('bounty' in req) && faces.length > 0 && faces.every((v) => v === null);
      const msg = onlyRemoved ? t('overrideRemoved') : t('saved');
      if (onToast) onToast(msg);
      else setInlineOk(msg);
      // M-1: la consola pinta el estado RESUELTO de la respuesta (efectivo/fuente/bounty nuevos).
      setForm({ pricing: res.pricing, fields: fieldsOf(res.pricing) });
      onSaved?.(res);
      onChanged?.();
    },
    onError: () => {
      errorRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      errorRef.current?.focus();
    },
  });

  // M-3: "Fijar mercado" escribe una PriceReference real (POST /admin/pricing/override).
  // El éxito NO fabrica un VariantControlsResponse (ese endpoint no lo devuelve): avisa y
  // dispara `onChanged` para que el dueño de la vista refetchee el estado real.
  const fixMarket = useMutation({
    mutationFn: () =>
      overridePrice(
        // v1.50.2 (INV-D): el body es una UNIÓN DISCRIMINADA por `productType` — con `graded` el
        // contrato EXIGE `intent` (422 si falta), así que se arma por rama y no con un spread. Esta
        // consola siempre fija el PRECIO DE MERCADO de la variante que tiene abierta (es dinero:
        // alimenta el precio publicado), nunca un estimado ilustrativo ⇒ `intent: 'market'`.
        props.productType === 'graded'
          ? {
              cardId,
              productType: 'graded',
              gradeKey: marketGradeKey,
              priceMxnCents: Math.round(Number(marketInput) * 100),
              intent: 'market',
            }
          : {
              cardId,
              productType: 'raw',
              gradeKey: marketGradeKey,
              finish,
              priceMxnCents: Math.round(Number(marketInput) * 100),
            },
      ),
    onSuccess: () => {
      const msg = t('marketFixed');
      if (onToast) onToast(msg);
      else setInlineOk(msg);
      onChanged?.();
    },
    onError: () => {
      errorRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      errorRef.current?.focus();
    },
  });

  /**
   * «Guardar precios» manda SOLO lo que la persona cambió frente a lo que se le enseñó (el servidor no toca lo omitido):
   * así no se pisa lo que otra sesión haya cambiado ni se reactiva un bounty apagado allá. Sin cambios, el cuerpo va
   * sin precios ni bounty: nada cambia y la respuesta trae lo vigente.
   */
  function buildRequest(): VariantControlsRequest {
    const shown = fieldsOf(pricing);
    const req: VariantControlsRequest = {
      productType,
      ...(gradeKey ? { gradeKey } : {}),
      ...(sameAmount(buyInput, shown.buy) ? {} : { buyOverrideCents: buyCents ?? null }),
      ...(sameAmount(sellInput, shown.sell) ? {} : { sellOverrideCents: sellCents ?? null }),
    };
    if (productType !== 'raw') return req;
    const price =
      bountyPriceCents != null && bountyPriceCents > 0 ? { priceCents: bountyPriceCents } : {};
    if (bountyOn !== shown.bountyOn) {
      // Encender es definir el bounty entero tal como se ve; apagar es solo apagar.
      req.bounty = bountyOn ? { enabled: true, ...price, targetQty: bountyTargetQty } : { enabled: false };
    } else if (bountyOn) {
      const priceChanged = !sameAmount(bountyPrice, shown.bountyPrice);
      const targetChanged = !sameAmount(bountyTarget, shown.bountyTarget);
      if (priceChanged || targetChanged) {
        req.bounty = {
          enabled: true,
          ...(priceChanged ? price : {}),
          // Sin cantidad a la vista se manda así, como siempre: el servidor la exige y lo dice.
          ...(targetChanged || bountyTargetQty == null ? { targetQty: bountyTargetQty } : {}),
        };
      }
    }
    return req;
  }

  /** «Restablecer a regla» — null explícito limpia SOLO esa cara (surte efecto al instante). */
  function resetFace(face: 'buy' | 'sell') {
    if (face === 'buy') setBuyInput('');
    else setSellInput('');
    save.mutate({
      productType,
      ...(gradeKey ? { gradeKey } : {}),
      ...(face === 'buy' ? { buyOverrideCents: null } : { sellOverrideCents: null }),
    });
  }

  function serverErrorMessage(error: unknown): string {
    if (error instanceof ApiClientError) {
      if (error.code === 'BOUNTY_BELOW_RULE') {
        const suggested = pricing.buy.suggestedCents;
        return tRoot('error.BOUNTY_BELOW_RULE', {
          suggested: suggested != null ? money(suggested) : '—',
        });
      }
      if (tRoot.has(`error.${error.code}`)) {
        return tRoot(`error.${error.code}`, { suggested: '' });
      }
      return error.message;
    }
    return tRoot('common.errorGeneric');
  }

  const clientInvalid =
    buyInvalid || sellInvalid || bountyPriceMissing || bountyTargetInvalid;

  const faces: {
    key: 'buy' | 'sell';
    label: string;
    face: VariantPricingDTO['buy'] | VariantPricingDTO['sell'];
    input: string;
    setInput: (v: string) => void;
    invalid: boolean;
  }[] = [
    { key: 'buy', label: t('buyLong'), face: pricing.buy, input: buyInput, setInput: setBuyInput, invalid: buyInvalid },
    { key: 'sell', label: t('sellLong'), face: pricing.sell, input: sellInput, setInput: setSellInput, invalid: sellInvalid },
  ];

  return (
    <section className="flex flex-col gap-4" aria-label={t('title')}>
      {/* Error del servidor ANCLADO arriba de la sección (patrón P-4) — guardar Y fijar mercado. */}
      {(save.isError || fixMarket.isError) && (
        <div ref={errorRef} tabIndex={-1} className="outline-none">
          <Banner variant="danger" role="alert">
            {serverErrorMessage(save.isError ? save.error : fixMarket.error)}
          </Banner>
        </div>
      )}
      {inlineOk && !onToast && (
        <Banner variant="success" role="status">
          {inlineOk}
        </Banner>
      )}

      {/* Mercado: referencia (P-15). Sin edición aquí salvo "Fijar mercado" cuando está pendiente. */}
      <div className="flex flex-col gap-1 border-b border-border pb-3">
        <span className="eyebrow">{t('market')}</span>
        {marketRefCents != null ? (
          <span className="font-mono tabular-nums text-sm text-text">
            {money(marketRefCents)}
            {marketCapturedDate && (
              <span className="text-muted"> · {formatDate(marketCapturedDate, locale)}</span>
            )}
          </span>
        ) : (
          <div className="flex flex-col gap-2">
            <PriceBasisTag basis="pending" />
            {isSuperAdmin && (
              <div className="flex items-end gap-2">
                <Input
                  label={t('fixMarket')}
                  prefix="MX$"
                  inputMode="decimal"
                  className="w-32"
                  value={marketInput}
                  onChange={(e) => setMarketInput(e.target.value)}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  loading={fixMarket.isPending}
                  disabled={fixMarket.isPending || !((parsePesos(marketInput) ?? 0) > 0)}
                  onClick={() => fixMarket.mutate()}
                >
                  {t('fixMarketCta')}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compra / Venta: sugerido · override · efectivo + fuente. */}
      {faces.map(({ key, label, face, input, setInput, invalid }) => (
        <div key={key} className="flex flex-col gap-2 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <span className="eyebrow">{label}</span>
            {face.overrideCents != null && (
              <PriceBasisTag basis="override" />
            )}
          </div>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
            {isSuperAdmin ? (
              <div className="flex min-w-[10rem] flex-col">
                <Input
                  label={t('override')}
                  prefix="MX$"
                  inputMode="decimal"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  error={invalid ? t('mustBePositive') : undefined}
                />
                <p className="mt-1 text-xs text-muted">
                  {t('suggestedByCurve')}:{' '}
                  <span className="font-mono tabular-nums">
                    {face.suggestedCents != null ? money(face.suggestedCents) : '—'}
                  </span>
                </p>
              </div>
            ) : (
              // vault_operator: lectura sí, edición no (texto plano).
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted">{t('override')}</span>
                <span className="font-mono tabular-nums text-sm">
                  {face.overrideCents != null ? money(face.overrideCents) : '—'}
                </span>
                <p className="text-xs text-muted">
                  {t('suggestedByCurve')}:{' '}
                  <span className="font-mono tabular-nums">
                    {face.suggestedCents != null ? money(face.suggestedCents) : '—'}
                  </span>
                </p>
              </div>
            )}
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted">{t('effective')}</span>
              <span className="flex items-baseline gap-2 font-mono tabular-nums text-sm text-text">
                {face.effectiveCents != null ? money(face.effectiveCents) : '—'}
                {/* §21.9b: con el guardarraíl disparado la columna de fuente dice PISO — la
                    retención IMPLICA el piso, y la causa va en el texto de abajo. */}
                <PriceBasisTag basis={face.premiumAtFloor ? 'floor' : face.source} />
              </span>
            </div>
            {isSuperAdmin && face.overrideCents != null && (
              <button
                type="button"
                className="border-b border-accent pb-0.5 text-xs text-accent hover:text-text"
                onClick={() => resetFace(key)}
                disabled={save.isPending}
              >
                {t('resetToCurve')}
              </button>
            )}
          </div>
          {/* Guardarraíl §4.36.5 visible (§21.9b): la ÚNICA acción es ir a la cola a revisar su
              mercado — el guardarraíl NO se apaga desde aquí. */}
          {face.premiumAtFloor && (
            <p className="font-mono text-[11px] text-accent">
              {t('heldByGuardrail')}{' '}
              <Link
                href="/admin/m2?reason=premium_at_floor"
                className="border-b border-accent pb-0.5 hover:border-text hover:text-text"
              >
                {t('seeInPendingQueue')}
              </Link>
            </p>
          )}
        </div>
      ))}

      {/* Bounty (P-22): solo variantes raw y solo super_admin. */}
      {productType === 'raw' && isSuperAdmin && (
        <div className="flex flex-col gap-3 border-b border-border pb-3">
          <label className="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              role="switch"
              aria-checked={bountyOn}
              checked={bountyOn}
              onChange={(e) => setField('bountyOn', e.target.checked)}
              className="h-5 w-5 accent-[color:var(--color-accent)]"
            />
            {tb('toggle')}
            <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-muted">
              {bountyOn
                ? bountyPaused
                  ? tb('paused')
                  : tb('stateOn')
                : bounty && bounty.acquiredQty > 0
                  ? tb('offWithHistory', { count: bounty.acquiredQty })
                  : tb('stateOff')}
            </span>
          </label>
          {bounty?.completedAt && (
            <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-success">
              {tb('completed', { date: formatDate(bounty.completedAt, locale) })}
            </p>
          )}
          {bountyPaused && (
            <Banner variant="warning" role="status" title={tb('paused')}>
              <p>{tb('en_pausaAria')}</p>
            </Banner>
          )}
          {bounty?.cappedByAnchor && bounty.payoutCents != null && (
            <p
              className="font-mono text-[11px] uppercase tracking-[0.06em] text-accent"
              aria-label={tb('cappedByAnchorAria', { amount: money(bounty.payoutCents) })}
              data-testid="capped-by-anchor"
            >
              {tb('cappedByAnchor', { amount: money(bounty.payoutCents) })}
            </p>
          )}
          {/* §21.9c-3: un bounty REBASADO por la tarifa vigente dejó de ser una oferta — no aplica al
              cotizar y no se publica en la vitrina. Si nadie lo dice, el dueño solo ve que su `·B`
              desapareció. Aquí están las dos cifras y el remedio; SIN acciones nuevas: subir el
              precio o apagarlo es decisión del dueño, no un botón de «subir automáticamente».
              Con `curveQuoteCents == null` NO hay aviso: ahí el bounty explícito sigue siendo
              efectivo por diseño. */}
          {bountyOutbid && (
            <Banner variant="warning" role="status" title={tb('outbidTitle')}>
              <p className="tabular-nums font-mono text-[12px]">
                {tb('outbidYours', { amount: money(bounty?.priceCents ?? 0) })}
                {' · '}
                {tb('outbidCurrent', { amount: money(bounty?.curveQuoteCents ?? 0) })}
              </p>
              <p className="mt-1">
                {tb('outbidBody', { amount: money(bounty?.curveQuoteCents ?? 0) })}
              </p>
              {/* v1.62 (§21.9c, enmienda de v3.3) — el aviso gana UN enlace y nada más: desde el
                  aviso de UNA carta se llega a la lista donde están TODOS los rebasados, que es la
                  pregunta que el dueño se hace justo después de leer este banner («¿y cuántos más
                  tengo así?»). Sigue SIN haber acción de «subir automáticamente». */}
              <Link
                href="/admin/m2/bounties"
                className="mt-2 inline-block border-b border-accent pb-0.5 text-[12px] text-accent"
              >
                {tRoot('admin.m2.bounties.linkFromBinder')}
              </Link>
            </Banner>
          )}
          {bountyOn && (
            <>
              <Input
                label={tb('price')}
                prefix="MX$"
                inputMode="decimal"
                value={bountyPrice}
                onChange={(e) => setField('bountyPrice', e.target.value)}
                error={bountyPriceMissing ? tRoot('error.BOUNTY_PRICE_REQUIRED') : undefined}
                hint={
                  premium == null || pricing.buy.noVerifiedPrice
                    ? undefined
                    : premium.noSuggested
                      ? tb('noSuggested')
                      : // El contrato rechaza el EMPATE (priceCents ≤ curveQuoteCents): con el mismo
                        // importe no sería una oferta. El helper lo dice ANTES del 422.
                        premium.abs <= 0
                        ? tb('mustBeHigherHint', {
                            amount: money(pricing.buy.suggestedCents ?? 0),
                          })
                        : tb('premium', {
                            amount: money(Math.abs(premium.abs)),
                            pct: premium.pct,
                          })
                }
              />
              <Input
                label={tb('targetQty')}
                inputMode="numeric"
                value={bountyTarget}
                onChange={(e) => setField('bountyTarget', e.target.value)}
                error={bountyTargetInvalid ? t('mustBePositive') : undefined}
                hint={tb('targetHelper')}
              />
              {bounty && bounty.targetQty != null && (
                <div className="flex flex-col gap-1">
                  <span
                    aria-hidden
                    className="block h-1 w-full bg-surface-2"
                  >
                    <span
                      className="block h-1 bg-accent"
                      style={{
                        width: `${Math.min(100, Math.round((bounty.acquiredQty / bounty.targetQty) * 100))}%`,
                      }}
                    />
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-muted">
                    {tb('progress', { acquired: bounty.acquiredQty, target: bounty.targetQty })}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {isSuperAdmin && (
        <Button
          onClick={() => save.mutate(buildRequest())}
          disabled={clientInvalid || save.isPending}
          loading={save.isPending}
        >
          {t('save')}
        </Button>
      )}
      {/* Nota fija de dinero (misma familia §7.6). */}
      <p className="text-xs text-muted">{t('pisaNota')}</p>
    </section>
  );
}
