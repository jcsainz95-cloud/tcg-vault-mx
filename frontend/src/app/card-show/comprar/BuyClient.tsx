'use client';

/**
 * «Elige tus boletos» (§CARDSHOW-BOLETOS §2–§5). Boleto del día (por persona y por día) o Pase anual; quien paga da un
 * solo correo, a donde llegan los QR. Precios y cupos salen de `offer`; aquí solo se suma lo que se enseña. Cada rechazo
 * del servidor tiene su salida y no borra nada de lo escrito.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { LogoTcgHunt } from '@/components/domain/LogoTcgHunt';
import { CardShowApiError } from '@/lib/card-show-api';
import { createCsOrder, fetchCsOffer, type CsCreatedOrder, type CsOffer } from '@/lib/api/card-show-orders';
import { BUY_COPY as C } from '@/content/card-show-buy';
import { PASS_TERMS } from '@/content/card-show-page';
import { RESEND_COPY, RESEND_PATH } from '@/content/card-show-ticket';
import { CARD_SHOW } from '@/content/card-show';
import { formatMoneyCents } from '@/lib/format';
import { focusFirstInvalid, Honeypot, PrivacyCheckbox, useFormTokens } from '../_components/form-shared';
import { dayLong } from '../_page/format';
import { PAGE_COPY } from '@/content/card-show-page';
import { notOnSaleText } from '../_page/sale-text';
import { readSaved, writeSaved } from './draft';
import {
  dayAvailable,
  dayOpen,
  emptyDraft,
  lines,
  newPerson,
  orderBody,
  passAvailable,
  payerId,
  sumCents,
  units,
  validate,
  type Draft,
  type Errors,
  type Kind,
  type Person,
} from './model';
import { PayStep, type PaymentMessages, type PayRow } from './PayStep';
import { forgetPreviewToken, previewToken, takePreviewFromUrl } from './preview';

type Notice = { text: string; action?: 'confirm' | 'retry' | 'startOver' };

const money = (c: number) => formatMoneyCents(c, 'es');

/** El texto que acepta quien compra. El monto es el `shareCents` del servidor; aquí no se calcula. */
function termsFor(kind: Kind, offer: CsOffer): string {
  const pass = kind === 'pass' ? offer.pass : null;
  if (!pass) return C.dayRefunds;
  return pass.onCancel === 'share' ? PASS_TERMS.share(money(pass.shareCents as number)) : PASS_TERMS[pass.onCancel];
}

/** `offer` ya cargada: se elige producto. Los días no se tocan aquí. */
function fit(draft: Draft, offer: CsOffer, wanted?: Kind): Draft {
  const day = dayAvailable(offer);
  const pass = passAvailable(offer);
  let kind = wanted ?? draft.kind;
  if (kind === 'day' && !day && pass) kind = 'pass';
  if (kind === 'pass' && !pass && day) kind = 'day';
  return { ...draft, kind };
}

/**
 * Única vez que la pantalla marca un día sola: compra recién empezada y un solo día abierto. Sobre lo que la persona ya
 * vio (recarga, `409`) nunca: un día que se cae se desmarca y lo elige otra vez ella (CSB-QA-6).
 */
function preselect(draft: Draft, offer: CsOffer): Draft {
  const open = offer.days.filter(dayOpen).map((d) => d.dayId);
  return open.length === 1 ? { ...draft, people: draft.people.map((p) => ({ ...p, dayIds: open })) } : draft;
}

export function BuyClient({ paymentMessages }: { paymentMessages: PaymentMessages }) {
  const [offer, setOffer] = useState<CsOffer | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [sending, setSending] = useState(false);
  const [order, setOrder] = useState<CsCreatedOrder | null>(null);
  /** Lo que se está pagando, fijado al crear la compra: una oferta nueva ya no lo cambia. */
  const [paying, setPaying] = useState<PayRow[]>([]);
  /** Aviso de días que se desmarcaron porque dejaron de venderse. */
  const [dropped, setDropped] = useState<string[]>([]);
  const [website, setWebsite] = useState('');
  const [preview, setPreview] = useState<'ok' | 'bad' | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const busy = useRef(false);
  const attempt = useRef<{ clientKey: string | null; fingerprint: string | null }>({ clientKey: null, fingerprint: null });
  const { prime, withToken } = useFormTokens('leads');

  const load = useCallback(async (): Promise<void> => {
    setLoadFailed(false);
    try {
      const token = previewToken();
      const next = await fetchCsOffer(token);
      setOffer(next);
      if (token) {
        // Vencida o alterada: se borra y la pantalla queda como la del público.
        if (next.preview === false) forgetPreviewToken();
        setPreview(next.preview === true ? 'ok' : next.preview === false ? 'bad' : null);
      }
      setDraft((current) => {
        if (current) return fit(current, next);
        const saved = readSaved();
        if (saved) attempt.current = { clientKey: saved.clientKey, fingerprint: saved.fingerprint };
        const wanted = new URLSearchParams(window.location.search).has('pase') ? 'pass' : undefined;
        // `?pase` (el botón «Comprar Pase anual») gana también a un borrador guardado.
        return saved ? fit(saved.draft, next, wanted) : preselect(fit(emptyDraft(), next, wanted), next);
      });
    } catch {
      setLoadFailed(true);
    }
  }, []);

  // Antes que cualquier efecto (la medición incluida): la liga de prueba sale de la dirección.
  useLayoutEffect(() => {
    takePreviewFromUrl();
    // Pegar otra liga en esta misma pestaña no recarga: solo cambia el fragmento.
    const pasted = () => {
      if (takePreviewFromUrl()) void load();
    };
    window.addEventListener('hashchange', pasted);
    return () => window.removeEventListener('hashchange', pasted);
  }, [load]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (draft) writeSaved({ draft, ...attempt.current });
  }, [draft]);

  // La casilla vale para el texto VISTO: si cambia (precio, regla, producto; también al recargar), se desmarca.
  useEffect(() => {
    if (!offer || !draft?.consent || draft.consentText === termsFor(draft.kind, offer)) return;
    setDraft({ ...draft, consent: false });
  }, [draft, offer]);

  // Un día marcado que ya no se puede comprar se desmarca y se dice; no se pone otro en su lugar.
  useEffect(() => {
    if (!offer || !draft || order) return;
    const open = offer.days.filter(dayOpen).map((d) => d.dayId);
    const stale = draft.people.flatMap((p) => p.dayIds).filter((id) => !open.includes(id));
    if (stale.length === 0) return;
    const texts = offer.days
      .filter((d) => stale.includes(d.dayId))
      .map((d) => {
        const name = dayLong(d.date).toLowerCase();
        if (d.left !== 0) return C.server.dayClosed(name);
        return d.pending ? C.server.pending(name) : C.server.soldOut(name, 0);
      });
    setDropped((before) => Array.from(new Set([...before, ...texts])));
    setDraft({ ...draft, people: draft.people.map((p) => ({ ...p, dayIds: p.dayIds.filter((id) => open.includes(id)) })) });
  }, [draft, offer, order]);

  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setPerson = (id: string, patch: Partial<Person>) =>
    setDraft((d) => (d ? { ...d, people: d.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) } : d));

  const startOver = () => {
    attempt.current = { clientKey: null, fingerprint: null };
    if (draft) writeSaved({ draft, ...attempt.current });
    setOrder(null);
    setNotice(null);
    void load();
  };

  /** Errores que devuelve `POST /card-show/orders` (§5): cada uno con su salida. */
  async function explain(e: unknown) {
    if (!(e instanceof CardShowApiError)) {
      setNotice({ text: C.server.network, action: 'retry' });
      return;
    }
    const d = e.details ?? {};
    const dayName = (id: unknown) => {
      const day = offer?.days.find((x) => x.dayId === id);
      return day ? dayLong(day.date).toLowerCase() : null;
    };
    switch (e.code) {
      case 'CS_TOTAL_CHANGED':
        await load();
        if (typeof d.totalCents === 'number') {
          setNotice({ text: C.server.totalChanged(money(d.totalCents)), action: 'confirm' });
        }
        return;
      case 'CS_TERMS_CHANGED':
        set({ consent: false });
        await load();
        setNotice({ text: C.server.termsChanged });
        return;
      case 'CS_SOLD_OUT':
        setNotice({
          text: d.pending === true ? C.server.pending(dayName(d.dayId)) : C.server.soldOut(dayName(d.dayId), typeof d.left === 'number' ? d.left : null),
        });
        await load();
        return;
      case 'CS_DAY_CLOSED':
        setNotice({ text: C.server.dayClosed(dayName(d.dayId)) });
        await load();
        return;
      case 'CS_NOT_ON_SALE':
        // El motivo lo dice la oferta recién pedida (abajo del aviso o en lugar del formulario).
        setNotice({ text: notOnSaleText(null) });
        await load();
        return;
      case 'CS_ACCOUNT_LIMIT':
        setNotice({ text: C.server.accountLimit(draft?.kind ?? 'day') });
        return;
      case 'CONFLICT':
        attempt.current = { clientKey: null, fingerprint: null };
        setNotice({ text: C.server.conflict });
        return;
      case 'FORM_EXPIRED':
        setNotice({ text: C.server.formExpired });
        return;
      case 'GUARDIAN_CONSENT_REQUIRED':
        setErrors(Object.fromEntries((draft?.people ?? []).filter((p) => p.isMinor).map((p) => [`${p.id}.guardian`, C.errors.guardian])));
        return;
      case 'CS_PAYER_MINOR':
        setErrors({ payer: C.errors.payer });
        return;
      case 'PHONE_INVALID':
        setErrors({ phone: C.errors.phone });
        return;
    }
    if (e.status === 429) {
      // Sin `Retry-After` se dice la ventana del límite de compras (10 min, anexo §12.1 c).
      setNotice({ text: C.server.tooMany(e.retryAfter ? Math.ceil(e.retryAfter / 60) : 10) });
      return;
    }
    if (e.status >= 500) {
      setNotice({ text: C.server.unavailable, action: 'retry' });
      return;
    }
    const field = typeof d.field === 'string' ? d.field : '';
    if (field === 'email') setErrors({ email: C.errors.email });
    setNotice({ text: C.server.invalid });
  }

  async function send() {
    if (!offer || !draft || busy.current) return;
    const found = validate(draft, offer);
    setErrors(found);
    setNotice(null);
    if (Object.keys(found).length > 0) {
      window.requestAnimationFrame(() => focusFirstInvalid(form.current));
      return;
    }
    setDropped([]);
    busy.current = true;
    setSending(true);
    const body = orderBody(draft, offer);
    // Mismo cuerpo ⇒ mismo `clientKey` (la misma compra); si algo cambió, es otra.
    const fingerprint = JSON.stringify(body);
    if (!attempt.current.clientKey || attempt.current.fingerprint !== fingerprint) {
      attempt.current = { clientKey: globalThis.crypto.randomUUID(), fingerprint };
    }
    const clientKey = attempt.current.clientKey as string;
    writeSaved({ draft, ...attempt.current });
    try {
      await withToken(async (formToken) => {
        try {
          const made = await createCsOrder({ ...body, clientKey, formToken, ...(website ? { website } : {}) }, previewToken());
          if (made.clientSecret === null) setNotice({ text: C.server.closedNoCharge, action: 'startOver' });
          else {
            const year = body.kind === 'pass' ? offer.pass?.year : undefined;
            setPaying(lines(draft, offer).map((l) => ({ key: l.key, name: l.name, what: l.date ? dayLong(l.date) : year ? C.pass(year) : '' })));
            setOrder(made);
          }
        } catch (e) {
          // Token rechazado = caducado (CSB-34): se pide otro, se esperan 2 s y se reintenta solo.
          if (e instanceof CardShowApiError && e.status === 400 && e.details?.field === 'formToken') {
            throw new CardShowApiError(400, 'FORM_EXPIRED', 'form token', e.details);
          }
          throw e;
        }
      });
    } catch (e) {
      await explain(e);
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    void send();
  };

  const header = (
    <header className="bg-ink text-on-ink">
      <div className="mx-auto flex max-w-2xl items-center justify-between gap-4 px-5 py-4">
        <Link href="/card-show" className="inline-flex min-h-[44px] items-center gap-2" aria-label="TCG HUNT — Card Show">
          <LogoTcgHunt variant="mark-dark" size={30} decorative className="shrink-0" />
          <span className="font-brand text-sm font-bold uppercase leading-none tracking-wordmark text-on-ink">TCG&nbsp;HUNT</span>
        </Link>
        <Link href="/card-show" className="inline-flex min-h-[44px] items-center font-mono text-xs uppercase tracking-label underline underline-offset-4">
          {C.back}
        </Link>
      </div>
    </header>
  );
  const frame = (children: React.ReactNode) => (
    <div className="min-h-dvh bg-bg text-text">
      {header}
      <main className="mx-auto max-w-2xl px-5 pb-16 pt-8">
        <h1 className="mb-6 font-serif text-3xl">{C.title}</h1>
        {preview === 'ok' && <p role="status" className="mb-6 border-2 border-accent p-4 text-sm font-medium">{C.previewOk}</p>}
        {preview === 'bad' && <p role="alert" className="mb-6 border border-accent p-4 text-sm">{C.previewBad}</p>}
        {children}
        {/* A medio pago no se ofrece salir. */}
        {!order && (
          <p className="mt-10 flex flex-wrap items-center gap-x-2 border-t border-border pt-4 text-sm">
            {RESEND_COPY.already}
            <a href={RESEND_PATH} className="inline-flex min-h-[44px] items-center underline underline-offset-4">{RESEND_COPY.send}</a>
          </p>
        )}
      </main>
    </div>
  );

  if (order && draft) {
    const who = payerId(draft);
    const person = draft.people.find((p) => p.id === who);
    const name = person ? `${person.firstName} ${person.lastName}` : `${draft.payerFirst} ${draft.payerLast}`;
    return frame(<PayStep order={order} messages={paymentMessages} billing={{ email: draft.email, name: name.trim() }} rows={paying} onStartOver={startOver} />);
  }
  if (loadFailed && !offer) {
    return frame(
      <div role="alert" className="flex flex-col items-start gap-4">
        <p>{C.loadError}</p>
        <Button variant="secondary" onClick={() => void load()}>{C.retry}</Button>
      </div>,
    );
  }
  if (!offer || !draft) return frame(<p role="status" className="text-muted">{C.loading}</p>);

  const canDay = dayAvailable(offer);
  const canPass = passAvailable(offer);
  const daysLeft0 = offer.days.length > 0 && offer.days.every((d) => d.left === 0);
  const dayWhy = canDay ? null : notOnSaleText(offer.reason, daysLeft0 ? 0 : null, 'entry', offer.days.some((d) => d.pending));
  const passWhy = canPass || !offer.pass ? null : notOnSaleText(offer.pass.reason, offer.pass.left, 'pass', offer.pass.pending);

  if (!canDay && !canPass) {
    return frame(
      <div className="flex flex-col gap-4">
        {notice && notice.text !== dayWhy && <p role="alert" className="border border-accent p-4 text-sm">{notice.text}</p>}
        <p className="font-mono text-sm uppercase tracking-label">{dayWhy}</p>
        {passWhy && passWhy !== dayWhy && <p className="font-mono text-sm uppercase tracking-label">{passWhy}</p>}
      </div>,
    );
  }

  const isPass = draft.kind === 'pass';
  const pass = offer.pass;
  const items = lines(draft, offer);
  const total = sumCents(items);
  const count = units(draft, offer);
  const full = count >= offer.maxPerOrder || draft.people.length >= offer.maxPerOrder;
  const payer = payerId(draft);
  const terms = termsFor(draft.kind, offer);

  const product = (kind: Kind, label: string, hint: string, why: string | null) => (
    <label className={`flex min-h-[56px] items-start gap-3 border p-4 ${draft.kind === kind ? 'border-2 border-text' : 'border-border'} ${why ? 'opacity-70' : 'cursor-pointer'}`}>
      <input
        type="radio"
        name="cs-kind"
        className="mt-1 h-5 w-5 shrink-0 accent-[color:var(--color-accent)]"
        checked={draft.kind === kind}
        disabled={why !== null}
        onChange={() => {
          setErrors({});
          set({ kind });
        }}
      />
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-sm text-muted">{hint}</span>
        {why && <span className="block font-mono text-xs uppercase tracking-label text-accent">{why}</span>}
      </span>
    </label>
  );

  return frame(
    <form ref={form} noValidate onSubmit={submit} onFocus={prime} className="flex flex-col gap-10">
      <Honeypot value={website} onChange={setWebsite} />

      <fieldset>
        <legend className="eyebrow mb-3">{C.productLegend}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {offer.days.length > 0 && product('day', C.day, C.dayHint, dayWhy)}
          {pass && product('pass', C.pass(pass.year), C.passHint(pass.entries), passWhy)}
        </div>
        {pass && offer.days.length > 0 && <p className="mt-3 text-xs text-muted">{C.oneKind}</p>}
        <p className="mt-4 text-sm">{C.minors}</p>
        {isPass && pass?.unitCents !== null && pass && <p data-testid="cs-unit" className="mt-2 font-mono text-sm">{C.eachPass(money(pass.unitCents as number))}</p>}
        {!isPass && offer.tier && <p className="mt-2 font-mono text-sm">{offer.tier === 'early' ? C.early : C.dayPrice}</p>}
      </fieldset>

      {draft.people.map((p, i) => (
        <fieldset key={p.id} data-testid="cs-person" className="flex flex-col gap-5 border-t-2 border-text pt-4">
          <legend className="float-left mb-4 w-full font-serif text-xl">{C.person(i + 1)}</legend>
          <div className="clear-both grid gap-5 sm:grid-cols-2">
            <Input label={C.firstName} value={p.firstName} error={errors[`${p.id}.firstName`]} autoComplete="off" autoCapitalize="words" maxLength={80} onChange={(e) => setPerson(p.id, { firstName: e.target.value })} />
            <Input label={C.lastName} value={p.lastName} error={errors[`${p.id}.lastName`]} autoComplete="off" autoCapitalize="words" maxLength={80} onChange={(e) => setPerson(p.id, { lastName: e.target.value })} />
          </div>
          <PrivacyCheckbox checked={p.isMinor} onChange={(isMinor) => setPerson(p.id, { isMinor, guardian: false })}>
            {C.isMinor}
          </PrivacyCheckbox>
          {p.isMinor && (
            <PrivacyCheckbox checked={p.guardian} onChange={(guardian) => setPerson(p.id, { guardian })} error={errors[`${p.id}.guardian`]}>
              {C.guardian}
            </PrivacyCheckbox>
          )}
          {!isPass && (
            <fieldset aria-describedby={errors[`${p.id}.days`] ? `${p.id}-days-err` : undefined}>
              <legend className="eyebrow mb-3">{C.days}</legend>
              <div className="flex flex-col gap-2">
                {offer.days.map((day) => {
                  const open = dayOpen(day);
                  const note = day.left === 0 ? (day.pending ? PAGE_COPY.entry.noPlacesNow : C.daySoldOut) : !day.buyable ? C.dayClosed : typeof day.left === 'number' ? C.dayLeft(day.left) : null;
                  return (
                    <label key={day.dayId} className={`flex min-h-[48px] items-center gap-3 border border-border px-3 py-2 ${open ? 'cursor-pointer' : 'opacity-60'}`}>
                      <input
                        type="checkbox"
                        className="h-5 w-5 shrink-0 accent-[color:var(--color-accent)]"
                        disabled={!open}
                        checked={open && p.dayIds.includes(day.dayId)}
                        aria-invalid={errors[`${p.id}.days`] && open ? true : undefined}
                        onChange={(e) => {
                          setDropped([]);
                          setPerson(p.id, { dayIds: e.target.checked ? [...p.dayIds, day.dayId] : p.dayIds.filter((x) => x !== day.dayId) });
                        }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm">{dayLong(day.date)}</span>
                        {note && <span className="block font-mono text-xs text-muted">{note}</span>}
                      </span>
                      {day.unitCents !== null && <span className="font-brand text-base font-bold tabular">{money(day.unitCents)}</span>}
                    </label>
                  );
                })}
              </div>
              {errors[`${p.id}.days`] && <p id={`${p.id}-days-err`} className="mt-2 font-mono text-xs text-accent">{errors[`${p.id}.days`]}</p>}
            </fieldset>
          )}
          {draft.people.length > 1 && (
            <Button type="button" variant="ghost" className="self-start px-0" onClick={() => set({ people: draft.people.filter((x) => x.id !== p.id) })}>
              {C.removePerson(i + 1)}
            </Button>
          )}
        </fieldset>
      ))}

      <div>
        <Button type="button" variant="secondary" className="w-full" disabled={full} onClick={() => set({ people: [...draft.people, newPerson(draft.people[draft.people.length - 1]?.dayIds ?? [])] })}>
          {C.addPerson}
        </Button>
        {(full || errors.tooMany) && (
          <p className={`mt-2 font-mono text-xs ${errors.tooMany ? 'text-accent' : 'text-muted'}`}>
            {errors.tooMany ?? (isPass ? C.maxPasses(offer.maxPerOrder) : C.maxTickets(offer.maxPerOrder))}
          </p>
        )}
      </div>

      <section aria-labelledby="cs-payer" className="flex flex-col gap-5 border-t-2 border-text pt-4">
        <h2 id="cs-payer" className="font-serif text-xl">{C.payerTitle}</h2>
        <fieldset aria-describedby={errors.payer ? 'cs-payer-err' : undefined}>
          <legend className="eyebrow mb-3">{C.payerLegend}</legend>
          {[...draft.people.map((p, i) => ({ id: p.id, label: C.payerIs(`${p.firstName} ${p.lastName}`.trim() || C.person(i + 1)), minor: p.isMinor })), { id: 'other', label: C.payerOther, minor: false }]
            .filter((o) => !o.minor)
            .map((o) => (
              <label key={o.id} className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm">
                <input type="radio" name="cs-payer" className="h-5 w-5 shrink-0 accent-[color:var(--color-accent)]" checked={payer === o.id} onChange={() => set({ payer: o.id })} />
                {o.label}
              </label>
            ))}
          {errors.payer && <p id="cs-payer-err" role="alert" className="font-mono text-xs text-accent">{errors.payer}</p>}
        </fieldset>
        {payer === 'other' && (
          <div className="grid gap-5 sm:grid-cols-2">
            <Input label={C.firstName} value={draft.payerFirst} error={errors.payerFirst} autoComplete="given-name" autoCapitalize="words" maxLength={80} onChange={(e) => set({ payerFirst: e.target.value })} />
            <Input label={C.lastName} value={draft.payerLast} error={errors.payerLast} autoComplete="family-name" autoCapitalize="words" maxLength={80} onChange={(e) => set({ payerLast: e.target.value })} />
          </div>
        )}
        <Input label={C.phone} type="tel" inputMode="tel" autoComplete="tel-national" maxLength={20} value={draft.phone} error={errors.phone} onChange={(e) => set({ phone: e.target.value })} />
        <Input label={C.email} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} value={draft.email} hint={C.emailHint} error={errors.email} onChange={(e) => set({ email: e.target.value })} />
        {/* El correo se explica también cuando hay error (el `hint` cede su sitio). */}
        {errors.email && <p className="text-xs text-muted">{C.emailHint}</p>}
      </section>

      <section aria-labelledby="cs-summary" className="border-t-2 border-text pt-4">
        <h2 id="cs-summary" className="font-serif text-xl">{C.summary}</h2>
        {items.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{C.noTotal}</p>
        ) : (
          <>
            <ul className="mt-3 border-t border-border">
              {items.map((l) => (
                <li key={l.key} className="flex items-baseline justify-between gap-4 border-b border-border py-3 text-sm">
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {l.name}
                    <span className="block font-mono text-xs text-muted">{l.date ? dayLong(l.date) : pass ? C.pass(pass.year) : ''}</span>
                  </span>
                  <span className="shrink-0 font-mono tabular">{money(l.cents)}</span>
                </li>
              ))}
            </ul>
            <p className="flex items-baseline justify-between gap-4 pt-4" aria-live="polite">
              <span className="font-mono text-sm">{C.total}</span>
              <span data-testid="cs-total" className="font-brand text-2xl font-bold text-accent tabular">{money(total)}</span>
            </p>
          </>
        )}
      </section>

      <div className="flex flex-col gap-5">
        <PrivacyCheckbox checked={draft.consent} onChange={(consent) => set({ consent, consentText: terms })} error={errors.consent}>
          {C.consentLead}{' '}
          <a href={CARD_SHOW.footer.privacidadUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            {C.privacy}
          </a>{' '}
          {C.consentAnd} <span data-testid="cs-terms">«{terms}»</span>
        </PrivacyCheckbox>
        {Object.keys(errors).length > 0 && <p role="alert" className="font-mono text-xs text-accent">{C.errors.summary}</p>}
        {!isPass &&
          dropped
            .filter((text) => text !== notice?.text)
            .map((text) => (
              <p key={text} role="alert" className="border border-accent p-4 text-sm">{text}</p>
            ))}
        {notice && (
          <div role="alert" className="flex flex-col gap-3 border border-accent p-4 text-sm">
            <p>{notice.text}</p>
            {notice.action === 'startOver' && (
              <Button type="button" variant="secondary" onClick={startOver}>{C.server.startOver}</Button>
            )}
            {notice.action === 'retry' && (
              <Button type="button" variant="secondary" onClick={() => void send()} loading={sending}>{C.retry}</Button>
            )}
          </div>
        )}
        <Button type="submit" variant="accent" className="w-full" loading={sending}>
          {sending ? C.sending : notice?.action === 'confirm' && items.length ? C.server.confirmTotal(money(total)) : items.length ? C.goPay(money(total)) : C.goPayNoTotal}
        </Button>
      </div>
    </form>,
  );
}
