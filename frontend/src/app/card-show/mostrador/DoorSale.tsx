'use client';

/**
 * Alta en la puerta (§CARDSHOW-PUERTA §3): quién entra, quién paga y cómo. El total lo calcula el servidor; aquí solo se
 * junta el precio por persona (también del servidor) para `expectedTotalCents`, y nunca se enseña esa suma. Un doble toque
 * no crea dos ventas: un envío a la vez y el mismo cuerpo lleva el mismo `clientKey`.
 */
import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/Input';
import { DoorError } from '@/lib/api/card-show-door';
import { createDoorOrder, getDoorUnitCents, savePayToken, type DoorCreated, type DoorSaleBody } from '@/lib/api/card-show-door-sales';
import type { DoorSaleStrings } from '@/lib/card-show-door-sale-i18n';
import { CARD_SHOW } from '@/content/card-show';
import { formatMoneyCents } from '@/lib/format';
import type { MostradorLang } from '@/lib/card-show-mostrador-i18n';
import { focusFirstInvalid, isEmail, isPhone, PrivacyCheckbox } from '../_components/form-shared';
import { ALERT_BOX, BIG_BTN, OUT_BTN } from './buttons';

export type PayMode = 'cash' | 'card';
const MAX_PEOPLE = 10;

interface Person { id: number; firstName: string; lastName: string; isMinor: boolean; guardian: boolean }
interface Draft { people: Person[]; payer: number | 'other'; payerFirst: string; payerLast: string; phone: string; email: string; consent: boolean }
interface Saved { draft: Draft; clientKey: string | null; fingerprint: string | null }

const person = (id: number): Person => ({ id, firstName: '', lastName: '', isMinor: false, guardian: false });
const empty = (): Draft => ({ people: [person(1)], payer: 1, payerFirst: '', payerLast: '', phone: '', email: '', consent: false });

/** El borrador sobrevive a una recarga en este teléfono (con su `clientKey`), y se borra al crearse la compra. */
const SLOT = 'cs-door-sale';
function readSaved(): Saved | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(SLOT) ?? 'null') as Saved | null;
    return v?.draft?.people?.length ? v : null;
  } catch {
    return null;
  }
}
function writeSaved(v: Saved | null): void {
  try {
    if (v) window.sessionStorage.setItem(SLOT, JSON.stringify(v));
    else window.sessionStorage.removeItem(SLOT);
  } catch {
    /* sin almacenamiento */
  }
}

const squash = (v: string) => v.trim().replace(/\s+/g, ' ');
/** El pagador elegido si sigue y es mayor; si no, el primer mayor; si no hay, otra persona. */
function payerOf(d: Draft): number | 'other' {
  if (d.payer === 'other') return 'other';
  return d.people.find((p) => p.id === d.payer && !p.isMinor)?.id ?? d.people.find((p) => !p.isMinor)?.id ?? 'other';
}

export function DoorSale({
  s,
  lang,
  token,
  day,
  sells,
  onCreated,
  onLinkDead,
}: {
  s: DoorSaleStrings;
  lang: MostradorLang;
  token: string;
  day: string;
  sells: { card: boolean; cash: boolean };
  onCreated: (order: DoorCreated, mode: PayMode) => void;
  onLinkDead: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => readSaved()?.draft ?? empty());
  const attempt = useRef<{ clientKey: string | null; fingerprint: string | null }>({
    clientKey: readSaved()?.clientKey ?? null,
    fingerprint: readSaved()?.fingerprint ?? null,
  });
  const [unit, setUnit] = useState<number | null | undefined>(undefined);
  /** Total que mandó el servidor en `CS_TOTAL_CHANGED`: vale solo para ese número de personas. */
  const [serverTotal, setServerTotal] = useState<{ cents: number; people: number } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState<PayMode | null>(null);
  const busy = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    let alive = true;
    void getDoorUnitCents(day).then((c) => alive && setUnit(c));
    return () => {
      alive = false;
    };
  }, [day]);
  useEffect(() => writeSaved({ draft, ...attempt.current }), [draft]);
  // Al corregir se quitan los avisos del intento anterior.
  useEffect(() => {
    setErrors({});
    setNotice(null);
  }, [draft]);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const setPerson = (id: number, patch: Partial<Person>) => setDraft((d) => ({ ...d, people: d.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  const payer = payerOf(draft);
  const money = (c: number) => formatMoneyCents(c, lang);

  function validate(): Record<string, string> {
    const e: Record<string, string> = {};
    for (const p of draft.people) {
      if (!squash(p.firstName)) e[`${p.id}.first`] = s.errName;
      if (!squash(p.lastName)) e[`${p.id}.last`] = s.errLast;
      if (p.isMinor && !p.guardian) e[`${p.id}.guardian`] = s.errGuardian;
    }
    if (payer === 'other') {
      if (!squash(draft.payerFirst)) e.payerFirst = s.errName;
      if (!squash(draft.payerLast)) e.payerLast = s.errLast;
    }
    if (!isPhone(draft.phone)) e.phone = s.errPhone;
    if (!isEmail(draft.email)) e.email = s.errEmail;
    if (!draft.consent) e.consent = s.errConsent;
    return e;
  }

  /** Suma, persona por persona, del precio que mandó el servidor. Solo viaja: no se enseña. */
  function expected(): number {
    if (serverTotal && serverTotal.people === draft.people.length) return serverTotal.cents;
    return typeof unit === 'number' ? draft.people.reduce((sum) => sum + unit, 0) : 0;
  }

  async function send(mode: PayMode) {
    if (busy.current) return;
    const found = validate();
    setErrors(found);
    setNotice(null);
    if (Object.keys(found).length > 0) {
      window.requestAnimationFrame(() => focusFirstInvalid(form.current));
      return;
    }
    busy.current = true;
    setSending(mode);
    const body: Omit<DoorSaleBody, 'clientKey'> = {
      attendees: draft.people.map((p) => ({
        firstName: squash(p.firstName),
        lastName: squash(p.lastName),
        isMinor: p.isMinor,
        ...(p.isMinor ? { guardianConsent: p.guardian } : {}),
      })),
      payer: payer === 'other' ? { firstName: squash(draft.payerFirst), lastName: squash(draft.payerLast) } : { attendeeIndex: draft.people.findIndex((p) => p.id === payer) },
      phone: draft.phone.trim(),
      email: draft.email.trim(),
      expectedTotalCents: expected(),
      consent: true,
    };
    const fingerprint = JSON.stringify(body);
    if (!attempt.current.clientKey || attempt.current.fingerprint !== fingerprint) {
      attempt.current = { clientKey: globalThis.crypto.randomUUID(), fingerprint };
    }
    writeSaved({ draft, ...attempt.current });
    try {
      const made = await createDoorOrder(token, { ...body, clientKey: attempt.current.clientKey as string });
      savePayToken(made.orderId, made.accessToken);
      writeSaved(null);
      onCreated(made, mode);
    } catch (e) {
      explain(e);
      busy.current = false;
      setSending(null);
    }
  }

  function explain(e: unknown) {
    const error = e instanceof DoorError ? e : new DoorError('error');
    if (error.kind === 'link') return onLinkDead();
    if (error.kind === 'offline') return setNotice(s.offlineSale);
    switch (error.code) {
      case 'CS_TOTAL_CHANGED': {
        const cents = error.details.totalCents;
        if (typeof cents !== 'number') break;
        setServerTotal({ cents, people: draft.people.length });
        return setNotice(s.totalIs(money(cents)));
      }
      case 'CS_SOLD_OUT':
        return setNotice(s.soldOut);
      case 'CS_DOOR_CLOSED':
        return setNotice(s.doorClosed);
      case 'CS_ORDER_CLOSED':
        attempt.current = { clientKey: null, fingerprint: null };
        return setNotice(s.orderClosed);
      case 'CONFLICT':
        attempt.current = { clientKey: null, fingerprint: null };
        return setNotice(s.failed);
      case 'CS_BUSY':
        return setNotice(s.busy);
      case 'PHONE_INVALID':
        return setErrors({ phone: s.errPhone });
    }
    if (error.details.field === 'email') return setErrors({ email: s.errEmail });
    setNotice(error.kind === 'rate' ? s.rate : s.failed);
  }

  return (
    <form ref={form} noValidate onSubmit={(e) => e.preventDefault()} className="flex flex-col gap-6">
      <h1 className="font-serif text-2xl text-text">{s.sell}</h1>
      {unit !== undefined && <p data-testid="door-unit" className="font-mono text-base text-text">{unit === null ? s.unitUnknown : s.unit(money(unit))}</p>}

      {draft.people.map((p, i) => (
        <fieldset key={p.id} data-testid="door-person" className="flex flex-col gap-4 border-t-2 border-text pt-3">
          <legend className="float-left w-full font-serif text-xl text-text">{s.person(i + 1)}</legend>
          <div className="clear-both flex flex-col gap-4">
            <Input label={s.firstName} value={p.firstName} error={errors[`${p.id}.first`]} autoComplete="off" autoCapitalize="words" maxLength={80} onChange={(e) => setPerson(p.id, { firstName: e.target.value })} />
            <Input label={s.lastName} value={p.lastName} error={errors[`${p.id}.last`]} autoComplete="off" autoCapitalize="words" maxLength={80} onChange={(e) => setPerson(p.id, { lastName: e.target.value })} />
          </div>
          <PrivacyCheckbox checked={p.isMinor} onChange={(isMinor) => setPerson(p.id, { isMinor, guardian: false })}>
            {s.minor}
          </PrivacyCheckbox>
          {p.isMinor && (
            <PrivacyCheckbox checked={p.guardian} onChange={(guardian) => setPerson(p.id, { guardian })} error={errors[`${p.id}.guardian`]}>
              {s.guardian}
            </PrivacyCheckbox>
          )}
          {draft.people.length > 1 && (
            <button type="button" className="min-h-[44px] self-start font-mono text-xs uppercase text-text underline underline-offset-4" onClick={() => set({ people: draft.people.filter((x) => x.id !== p.id) })}>
              {s.removePerson(i + 1)}
            </button>
          )}
        </fieldset>
      ))}
      <button
        type="button"
        className={OUT_BTN}
        disabled={draft.people.length >= MAX_PEOPLE}
        onClick={() => set({ people: [...draft.people, person(Math.max(...draft.people.map((p) => p.id)) + 1)] })}
      >
        {s.addPerson}
      </button>

      <fieldset className="flex flex-col gap-4 border-t-2 border-text pt-3">
        <legend className="float-left w-full font-serif text-xl text-text">{s.payer}</legend>
        <div className="clear-both">
          {[
            ...draft.people.map((p, i) => ({ id: p.id as number | 'other', label: squash(`${p.firstName} ${p.lastName}`) || s.person(i + 1), minor: p.isMinor })),
            { id: 'other' as const, label: s.otherPayer, minor: false },
          ]
            .filter((o) => !o.minor)
            .map((o) => (
              <label key={o.id} className="flex min-h-[44px] cursor-pointer items-center gap-3 text-base text-text">
                <input type="radio" name="door-payer" className="h-5 w-5 shrink-0 accent-[color:var(--color-accent)]" checked={payer === o.id} onChange={() => set({ payer: o.id })} />
                {o.label}
              </label>
            ))}
        </div>
        {payer === 'other' && (
          <>
            <Input label={s.firstName} value={draft.payerFirst} error={errors.payerFirst} autoComplete="off" autoCapitalize="words" maxLength={80} onChange={(e) => set({ payerFirst: e.target.value })} />
            <Input label={s.lastName} value={draft.payerLast} error={errors.payerLast} autoComplete="off" autoCapitalize="words" maxLength={80} onChange={(e) => set({ payerLast: e.target.value })} />
          </>
        )}
        <Input label={s.phone} type="tel" inputMode="tel" autoComplete="off" maxLength={20} value={draft.phone} error={errors.phone} onChange={(e) => set({ phone: e.target.value })} />
        <Input label={s.email} type="email" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={254} value={draft.email} hint={s.emailHint} error={errors.email} onChange={(e) => set({ email: e.target.value })} />
        <PrivacyCheckbox checked={draft.consent} onChange={(consent) => set({ consent })} error={errors.consent}>
          {s.consent}
        </PrivacyCheckbox>
        <a href={CARD_SHOW.footer.privacidadUrl} target="_blank" rel="noopener noreferrer" className="self-start font-mono text-xs text-muted underline underline-offset-4">
          {CARD_SHOW.footer.privacidadUrl.replace(/^https?:\/\/(www\.)?/, '')}
        </a>
      </fieldset>

      {Object.keys(errors).length > 0 && <p role="alert" className={ALERT_BOX}>{s.errForm}</p>}
      {notice && <p role="alert" className={ALERT_BOX}>{notice}</p>}
      <div className="flex flex-col gap-3">
        {sells.cash && (
          <button type="button" className={BIG_BTN} disabled={sending !== null} onClick={() => void send('cash')}>
            {sending === 'cash' ? s.creating : s.takeCash}
          </button>
        )}
        {sells.card && (
          <button type="button" className={BIG_BTN} disabled={sending !== null} onClick={() => void send('card')}>
            {sending === 'card' ? s.creating : s.card}
          </button>
        )}
      </div>
    </form>
  );
}
