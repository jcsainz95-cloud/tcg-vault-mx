'use client';

import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { getBountySuggestions } from '@/lib/api/bounty-suggestions';
// ⚠️ `lib/api` además cablea la simulación de `getBountySuggestions`.
import { putVariantControls } from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import { formatDate, formatMoneyCents } from '@/lib/format';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { useErrorMessage } from '@/components/ui/QueryState';
import { FinishMark } from '@/components/domain/FinishMark';
import type { BountySuggestionRowDTO, BountySuggestionsResponse } from '@/types/contract';
import type { AppLocale } from '@/i18n/routing';
import { BOUNTY_FILTERS_ID, bountyRowKey, parsePesos, parseQty } from './bounty-view-model';

/**
 * # Bloque «Sugerencias» de M2 › Bounties (§BOUNTY-SUGERENCIAS §4)
 *
 * Solo sugiere. Tiene su propia petición (la lista de abajo no lo espera) y trae TODAS las filas:
 * se pintan 5 (la lista queda a la vista) y «Ver más», que cuenta todas las ocultas, añade 20 sin
 * volver a pedir (criterio 13).
 * ⛔ Ninguna cifra de dinero se calcula aquí; ⛔ ningún dato de clientes, solo los conteos del servidor.
 *
 * ## De sugerencia a bounty: DOS toques (§4 pasos 1-4)
 * «Crear bounty» re-lee ESA fila y abre el formulario; «Confirmar bounty» la re-lee otra vez y solo
 * guarda si tarifa, mercado, inventario e historial siguen igual que lo que el dueño está viendo.
 * ⛔ Nunca se guarda al primer toque ni se reenvía solo.
 * Si algo cambió (o el servidor rechaza con `BOUNTY_BELOW_RULE`), el precio que el dueño escribió SE
 * CONSERVA; solo el que no tocó pasa al sugerido nuevo (criterio 18). Si el conservado no supera la
 * tarifa nueva, el aviso no pide otro toque (`changedKeptLow`). Escribir en el precio quita los avisos.
 *
 * ## Guardado sin respuesta (§4, criterio 19)
 * Sin respuesta legible o con `5xx` NO se sabe si el servidor lo aplicó: se cierra el formulario, se
 * avisa `saveUnknown` fuera de la fila, se recargan sugerencias Y lista y no se reenvía. Un `4xx` es una
 * respuesta: se queda en la fila.
 *
 * ## Un aviso, un anuncio
 * El contenedor que recibe el foco se nombra con el texto del aviso (`aria-labelledby`) y por eso el
 * `Banner` de dentro va sin región viva (`role="none"`): con `alert`/`status` además, se leería dos veces.
 */
export const BOUNTY_SUGGESTIONS_KEY = ['admin-bounty-suggestions'] as const;
export const SUGGESTIONS_INITIAL = 5;
export const SUGGESTIONS_STEP = 20;

/** Lo que, si cambia entre abrir y confirmar, obliga a otro toque (§4 paso 2). */
const WATCHED = ['curveQuoteCents', 'marketCents', 'onHandQty', 'priorAcquiredQty'] as const;

interface OpenForm {
  key: string;
  /** La fila tal como el dueño la está viendo: contra ella se compara al confirmar. */
  shown: BountySuggestionRowDTO;
  price: string;
  /** El dueño escribió en el precio: a partir de ahí ya no se le repone el sugerido. */
  priceTouched: boolean;
  qty: string;
  change?: PriceChange;
  error?: unknown;
}

/** Qué pasó con el precio al cambiar las cifras. `kept` guarda las del momento del aviso. */
type PriceChange =
  | { kind: 'changed' }
  | { kind: 'changedSame' }
  | { kind: 'kept'; priceCents: number; rateCents: number; suggestedCents: number };

/** El precio del formulario tras ver cifras nuevas (§4 paso 2). */
function repriced(form: OpenForm, fresh: BountySuggestionRowDTO, priceCents: number): Pick<OpenForm, 'price' | 'change'> {
  return form.priceTouched
    ? {
        price: form.price,
        change: {
          kind: 'kept',
          priceCents,
          rateCents: fresh.curveQuoteCents,
          suggestedCents: fresh.suggestedPriceCents,
        },
      }
    : {
        price: String(fresh.suggestedPriceCents / 100),
        change: { kind: fresh.suggestedPriceCents === form.shown.suggestedPriceCents ? 'changedSame' : 'changed' },
      };
}

type Notice =
  | { kind: 'gone' }
  | { kind: 'saved' }
  | { kind: 'saveUnknown' }
  | { kind: 'error'; error: unknown; rowKey?: string };

const isBelowRule = (error: unknown): error is ApiClientError =>
  error instanceof ApiClientError && error.code === 'BOUNTY_BELOW_RULE';

/** El guardado quedó sin respuesta: red caída, cuerpo ilegible o `5xx`. Un `4xx` sí es respuesta. */
const isUnknownOutcome = (error: unknown): boolean => !(error instanceof ApiClientError) || error.status >= 500;

/** «Ir a tus bounties»: baja a los filtros de la lista y les da el foco. Sin animación. */
function goToList(e: MouseEvent<HTMLAnchorElement>) {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  const target = document.getElementById(BOUNTY_FILTERS_ID);
  if (!target) return;
  e.preventDefault();
  target.scrollIntoView({ block: 'start' });
  target.focus({ preventScroll: true });
}

export function BountySuggestions() {
  const t = useTranslations('admin.m2.bounties.suggestions');
  const tRoot = useTranslations();
  const getError = useErrorMessage('operator');
  const locale = useLocale() as AppLocale;
  const tBounties = useTranslations('admin.m2.bounties');
  const tFinish = useTranslations('finish');
  const queryClient = useQueryClient();
  const [visible, setVisible] = useState(SUGGESTIONS_INITIAL);
  const [open, setOpen] = useState<OpenForm | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  /** Guarda síncrona contra el doble toque: el estado tarda un render en apagar el botón. */
  const inFlight = useRef(false);
  const createButtons = useRef(new Map<string, HTMLButtonElement | null>());
  const noticeRef = useRef<HTMLDivElement>(null);
  const noticeId = useId();
  const [focusCreate, setFocusCreate] = useState<string | null>(null);

  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  useEffect(() => {
    if (!focusCreate) return;
    createButtons.current.get(focusCreate)?.focus();
    setFocusCreate(null);
  }, [focusCreate]);

  const query = useQuery<BountySuggestionsResponse>({
    queryKey: BOUNTY_SUGGESTIONS_KEY,
    queryFn: () => getBountySuggestions(),
    // Sin relecturas por su cuenta: las filas no deben cambiar bajo la mano del dueño.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const data = query.isError ? undefined : query.data;
  const rows = data?.rows ?? [];
  const hidden = Math.max(0, rows.length - visible);
  const skipped = data?.skipped;
  // Solo los contadores mayores que 0 (§4).
  const skippedReasons = (
    [
      ['skippedNoMarket', skipped?.noMarket],
      ['skippedRule', skipped?.ruleAboveMarket],
      ['skippedManual', skipped?.manualBuyPrice],
    ] as const
  ).flatMap(([key, count]) => (count ? [t(key, { count })] : []));

  /** Re-lee ESA fila y la deja pintada en la lista; `null` = ya no se sugiere. */
  async function reread(row: BountySuggestionRowDTO): Promise<BountySuggestionRowDTO | null> {
    const res = await getBountySuggestions({ cardId: row.cardId, finish: row.finish });
    const key = bountyRowKey(row);
    const fresh = res.rows.find((r) => bountyRowKey(r) === key) ?? null;
    if (fresh) {
      queryClient.setQueryData<BountySuggestionsResponse>(BOUNTY_SUGGESTIONS_KEY, (old) =>
        old ? { ...old, rows: old.rows.map((r) => (bountyRowKey(r) === key ? fresh : r)) } : old,
      );
    }
    return fresh;
  }

  const reloadBoth = () =>
    Promise.all([query.refetch(), queryClient.invalidateQueries({ queryKey: ['admin-bounties'] })]);

  /** Cierra el formulario, avisa fuera de la fila y recarga sugerencias Y lista. */
  function closeAndReload(kind: 'gone' | 'saved' | 'saveUnknown') {
    setOpen(null);
    setNotice({ kind });
    return reloadBoth();
  }

  /** Ya no viene la fila: no se guarda, se avisa y se recarga. */
  function gone() {
    void closeAndReload('gone');
  }

  async function exclusively(key: string, work: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusyKey(key);
    try {
      await work();
    } finally {
      inFlight.current = false;
      setBusyKey(null);
    }
  }

  /** Primer toque: abre el formulario. No escribe nada. */
  function openForm(row: BountySuggestionRowDTO) {
    const key = bountyRowKey(row);
    void exclusively(key, async () => {
      setNotice(null);
      setOpen(null);
      try {
        const fresh = await reread(row);
        if (!fresh) return gone();
        setOpen({
          key,
          shown: fresh,
          price: String(fresh.suggestedPriceCents / 100),
          priceTouched: false,
          qty: String(fresh.wantedQty),
        });
      } catch (error) {
        setNotice({ kind: 'error', error, rowKey: key });
      }
    });
  }

  /** Segundo toque: re-lee, compara y solo entonces guarda. */
  function confirm(form: OpenForm) {
    void exclusively(form.key, async () => {
      setNotice(null);
      setOpen({ ...form, change: undefined, error: undefined });
      const priceCents = parsePesos(form.price);
      const qty = parseQty(form.qty);
      if (priceCents == null || qty == null) return;

      let fresh: BountySuggestionRowDTO | null;
      try {
        fresh = await reread(form.shown);
      } catch (error) {
        setOpen({ ...form, change: undefined, error });
        return;
      }
      if (!fresh) return gone();
      if (WATCHED.some((f) => fresh[f] !== form.shown[f])) {
        setOpen({ ...form, ...repriced(form, fresh, priceCents), shown: fresh, error: undefined });
        return;
      }

      let saved: unknown;
      try {
        // ⛔ SOLO `bounty`: los precios puestos a mano no se tocan (§4 paso 3). `targetQty` suma lo ya
        // comprado porque el contador del servidor no se reinicia (§2).
        saved = await putVariantControls(fresh.cardId, fresh.finish, {
          bounty: { enabled: true, priceCents, targetQty: fresh.priorAcquiredQty + qty },
        });
      } catch (error) {
        if (isBelowRule(error)) {
          // La tarifa se movió: se avisa y se recarga; ⛔ no se reenvía.
          void queryClient.invalidateQueries({ queryKey: ['admin-bounties'] });
          const again = await reread(fresh).catch(() => null);
          if (again) {
            // Sin cifras nuevas sale SOLO el rechazo (§4).
            const moved = WATCHED.some((f) => again[f] !== fresh[f]);
            const next = moved ? repriced({ ...form, shown: fresh }, again, priceCents) : { change: undefined };
            setOpen({ ...form, ...next, shown: again, error });
          } else {
            setOpen(null);
            setNotice({ kind: 'error', error });
            void query.refetch();
          }
          return;
        }
        // Sin respuesta: el servidor pudo haberlo aplicado. ⛔ No se reenvía.
        if (isUnknownOutcome(error)) {
          await closeAndReload('saveUnknown');
          return;
        }
        setOpen({ ...form, shown: fresh, change: undefined, error });
        return;
      }
      // Un `2xx` sin el cuerpo del guardado (cortado o ajeno) tampoco es una respuesta legible.
      await closeAndReload((saved as { pricing?: unknown } | undefined)?.pricing ? 'saved' : 'saveUnknown');
    });
  }

  function cancel(key: string) {
    setOpen(null);
    setFocusCreate(key);
  }

  function errorText(error: unknown): string {
    if (isBelowRule(error)) {
      const rate = error.details?.curveQuoteCents;
      return tRoot('error.BOUNTY_BELOW_RULE', {
        suggested: typeof rate === 'number' ? formatMoneyCents(rate, locale) : '—',
      });
    }
    return getError(error);
  }

  return (
    <section aria-labelledby="bounty-suggestions-title" className="flex flex-col gap-4 border-y border-border-strong py-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
          <h2 id="bounty-suggestions-title" className="font-serif text-2xl text-text">
            {t('title')}
          </h2>
          {/* Siempre presente: con 5 sugerencias la lista de abajo queda lejos (criterio 20). */}
          <a
            href={`#${BOUNTY_FILTERS_ID}`}
            onClick={goToList}
            className="inline-flex min-h-[44px] items-center text-sm text-accent underline underline-offset-4"
          >
            {t('goToList')}
          </a>
        </div>
        <p className="max-w-3xl text-sm leading-relaxed text-muted">{t('lead')}</p>
      </div>

      {data?.sources.sales === 'error' && (
        <Banner variant="warning" role="status">{t('salesError')}</Banner>
      )}
      {(data?.sources.wishlist === 'error' || data?.sources.search === 'error') && (
        <Banner variant="warning" role="status">{t('demandError')}</Banner>
      )}
      {data?.sources.search === 'off' && (
        <Banner variant="warning" role="status">{t('searchOff')}</Banner>
      )}

      {query.isError && (
        <Banner
          variant="danger"
          role="alert"
          title={t('loadError')}
          action={
            <Button size="sm" variant="secondary" loading={query.isFetching} onClick={() => void query.refetch()}>
              {tRoot('common.retry')}
            </Button>
          }
        >
          {getError(query.error)}
        </Banner>
      )}

      {notice && (
        <div ref={noticeRef} tabIndex={-1} role="group" aria-labelledby={noticeId} className="outline-none">
          <Banner variant={notice.kind === 'saved' ? 'info' : 'warning'} role="none">
            <span id={noticeId} data-testid="suggestion-notice">
              {notice.kind === 'saved'
                ? tBounties('saved')
                : notice.kind === 'error'
                  ? errorText(notice.error)
                  : t(notice.kind)}
            </span>
          </Banner>
        </div>
      )}

      {query.isLoading && (
        <div className="flex flex-col gap-2" aria-busy data-testid="suggestions-loading">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      )}

      {data && rows.length === 0 && <p className="text-sm text-text">{t('empty')}</p>}

      {rows.length > 0 && (
        <ul aria-labelledby="bounty-suggestions-title" className="flex flex-col">
          {rows.slice(0, visible).map((row) => {
            const key = bountyRowKey(row);
            const form = open?.key === key ? open : null;
            return (
              <SuggestionRow
                key={key}
                row={row}
                salesDays={data!.salesWindowDays}
                searchDays={data!.searchWindowDays}
              >
                {form ? (
                  <SuggestionForm
                    form={form}
                    saving={busyKey === key}
                    errorText={form.error ? errorText(form.error) : null}
                    onChange={(patch) => setOpen({ ...form, ...patch })}
                    onCancel={() => cancel(key)}
                    onConfirm={() => confirm(form)}
                  />
                ) : (
                  <div>
                    <Button
                      ref={(el) => {
                        createButtons.current.set(key, el);
                      }}
                      size="sm"
                      variant="secondary"
                      loading={busyKey === key}
                      disabled={busyKey !== null}
                      aria-label={`${t('create')} · ${row.name} #${row.number} · ${tFinish(row.finish)}`}
                      onClick={() => openForm(row)}
                    >
                      {t('create')}
                    </Button>
                  </div>
                )}
              </SuggestionRow>
            );
          })}
        </ul>
      )}

      {hidden > 0 && (
        <div>
          <Button size="sm" variant="secondary" onClick={() => setVisible((v) => v + SUGGESTIONS_STEP)}>
            {t('showMore', { count: hidden })}
          </Button>
        </div>
      )}

      {skippedReasons.length > 0 && (
        <p className="text-xs text-muted">{t('skipped', { reasons: skippedReasons.join(' · ') })}</p>
      )}
    </section>
  );
}

interface SuggestionRowProps {
  row: BountySuggestionRowDTO;
  salesDays: number;
  searchDays: number | null;
  children: React.ReactNode;
}

function SuggestionRow({ row, salesDays, searchDays, children }: SuggestionRowProps) {
  const t = useTranslations('admin.m2.bounties.suggestions');
  const locale = useLocale() as AppLocale;
  const money = (cents: number) => formatMoneyCents(cents, locale);
  const date = row.marketCapturedDate ? formatDate(row.marketCapturedDate, locale) : '';

  const reasons = [
    t('sold', { count: row.soldPieces, days: salesDays }),
    t('onHand', { count: row.onHandQty }),
    row.wishlistCustomers > 0 ? t('wishlist', { count: row.wishlistCustomers }) : null,
    row.searchPeople > 0 && searchDays != null ? t('searched', { count: row.searchPeople, days: searchDays }) : null,
  ].filter((x): x is string => x !== null);

  return (
    <li className="flex flex-col gap-2 border-b border-border py-4" data-testid="bounty-suggestion">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-serif text-base text-text">
          <span lang="en">{row.name}</span>
        </p>
        <p className="text-xs text-muted">
          <span lang="en">{row.setName}</span> · {row.number}
        </p>
        <FinishMark finish={row.finish} band={false} />
        <p className="text-sm text-text">{reasons.join(' · ')}</p>
        {/* Sin fecha se omite el paréntesis (§4). */}
        <p className="font-mono text-xs tabular-nums text-muted">
          {t('prices', {
            rate: money(row.curveQuoteCents),
            market: money(row.marketCents),
            price: money(row.suggestedPriceCents),
            date,
          }).replace(' ()', '')}
        </p>
      </div>
      {children}
    </li>
  );
}

interface SuggestionFormProps {
  form: OpenForm;
  saving: boolean;
  errorText: string | null;
  onChange: (patch: Partial<OpenForm>) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

function SuggestionForm({ form, saving, errorText, onChange, onCancel, onConfirm }: SuggestionFormProps) {
  const t = useTranslations('admin.m2.bounties.suggestions');
  const tEdit = useTranslations('admin.m2.bounties.edit');
  const tBounty = useTranslations('admin.bounty');
  const tFinish = useTranslations('finish');
  const tRoot = useTranslations();
  const locale = useLocale() as AppLocale;
  const money = (cents: number) => formatMoneyCents(cents, locale);
  const priceRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);
  const errorId = useId();
  const changeId = useId();
  const row = form.shown;

  // Al abrir, el foco entra en el precio. Espera a que el campo esté habilitado (la re-lectura de la
  // fila puede seguir marcando `saving` en el primer pintado, y un campo apagado no recibe foco).
  const focused = useRef(false);
  useEffect(() => {
    if (focused.current || saving) return;
    focused.current = true;
    priceRef.current?.focus();
  }, [saving]);

  useEffect(() => {
    if (form.change || form.error) messageRef.current?.focus();
  }, [form.change, form.error, form.shown, saving]);

  const priceCents = parsePesos(form.price);
  const qty = parseQty(form.qty);
  const change = form.change;
  const changeText = !change
    ? null
    : change.kind !== 'kept'
      ? t(change.kind)
      : // No supera la tarifa nueva: el botón queda apagado, así que no se pide otro toque.
        t(change.priceCents <= change.rateCents ? 'changedKeptLow' : 'changedKept', {
          price: money(change.priceCents),
          rate: money(change.rateCents),
          suggested: money(change.suggestedCents),
        });
  const rateHint = tBounty('mustBeHigherHint', { amount: money(row.curveQuoteCents) });
  const priceError =
    priceCents == null || priceCents <= 0
      ? tRoot('error.BOUNTY_PRICE_REQUIRED')
      : priceCents <= row.curveQuoteCents
        ? rateHint
        : undefined;
  const qtyError = qty == null ? tRoot('error.BOUNTY_TARGET_REQUIRED') : undefined;
  const canConfirm = !priceError && !qtyError && !saving;

  return (
    <form
      noValidate
      aria-label={`${t('create')} · ${row.name} #${row.number} · ${tFinish(row.finish)}`}
      className="flex flex-col gap-4 border-l-2 border-accent bg-surface-2/40 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (canConfirm) onConfirm();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !saving) onCancel();
      }}
    >
      {(form.change || errorText) && (
        <div
          ref={messageRef}
          tabIndex={-1}
          role="group"
          aria-labelledby={[errorText && errorId, changeText && changeId].filter(Boolean).join(' ')}
          className="flex flex-col gap-2 outline-none"
        >
          {errorText && (
            <Banner variant="danger" role="none">
              <span id={errorId} data-testid="suggestion-notice">{errorText}</span>
            </Banner>
          )}
          {changeText && (
            <Banner variant="warning" role="none">
              <span id={changeId} data-testid="suggestion-notice">{changeText}</span>
            </Banner>
          )}
        </div>
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <Input
            ref={priceRef}
            label={tEdit('price')}
            prefix="MX$"
            inputMode="decimal"
            className="font-mono tabular-nums text-base"
            value={form.price}
            disabled={saving}
            onChange={(e) =>
              // Escribir el precio quita el aviso de cambio y el del rechazo (§4 paso 2); otras fallas quedan.
              onChange({
                price: e.target.value,
                priceTouched: true,
                change: undefined,
                ...(isBelowRule(form.error) && { error: undefined }),
              })
            }
            error={priceError}
            hint={rateHint}
          />
          {!priceError && priceCents != null && priceCents > row.marketCents && (
            <p role="status" className="mt-2 text-xs text-text">
              {t('capHint', { market: money(row.marketCents) })}
            </p>
          )}
        </div>
        <Input
          label={t('qty')}
          inputMode="numeric"
          className="font-mono tabular-nums text-base"
          value={form.qty}
          disabled={saving}
          onChange={(e) => onChange({ qty: e.target.value })}
          error={qtyError}
        />
      </div>
      {row.priorAcquiredQty > 0 && (
        <p className="text-xs text-text">{t('history', { count: row.priorAcquiredQty })}</p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={saving}>
          {tRoot('common.cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={!canConfirm} loading={saving}>
          {t('confirm')}
        </Button>
      </div>
    </form>
  );
}
