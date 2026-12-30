'use client';

/**
 * La puerta del Card Show (API_CONTRACT_CARDSHOW_PUERTA §2.4): portada con conteos, lector de QR y búsqueda. Sustituye al
 * mostrador de torneos de dic-2026 (retirado, §2). El enlace secreto se guarda en el teléfono al validarlo y se borra con 401.
 */
import { useCallback, useEffect, useState } from 'react';
import { checkinDoor, forgetDoorLink, getDoorSummary, saveDoorLink, scanDoor, DoorError, type DoorSummary, type DoorTicket } from '@/lib/api/card-show-door';
import { DOOR_STRINGS, doorDate, doorTime, readDoorLang, saveDoorLang } from '@/lib/card-show-door-i18n';
import type { MostradorLang } from '@/lib/card-show-mostrador-i18n';
import { SALE_STRINGS } from '@/lib/card-show-door-sale-i18n';
import { formatMoneyCents } from '@/lib/format';
import { BIG_BTN, OUT_BTN } from './buttons';
import { doorDeviceLabel } from '@/lib/api/card-show-door-device';
import { DoorCut } from './DoorCut';
import { DoorOrderScreen, type DoorOrderRef } from './DoorOrderScreen';
import { DoorPending } from './DoorPending';
import { DoorSale } from './DoorSale';
import { DoorSearch } from './DoorSearch';
import { ResultScreen } from './ResultScreen';
import { Scanner } from './Scanner';
import { codeFromQr } from './qr-read';
import { useDoorCheck } from './useDoorCheck';

export const SUMMARY_EVERY_MS = 30_000;

type View = 'home' | 'scan' | 'search' | 'sale' | 'order' | 'pending' | 'cut';

export function MostradorClient({ token }: { token: string }) {
  const [lang, setLang] = useState<MostradorLang>('es');
  const s = DOOR_STRINGS[lang];
  const sale = SALE_STRINGS[lang];
  const [view, setView] = useState<View>('home');
  const [summary, setSummary] = useState<DoorSummary | null>(null);
  const [problem, setProblem] = useState<'offline' | 'rate' | 'error' | null>(null);
  const [ready, setReady] = useState(false);
  const [dead, setDead] = useState(false);
  /** Cambia en cada «Siguiente» desde la búsqueda: se vuelve a una búsqueda limpia. */
  const [searchTurn, setSearchTurn] = useState(0);
  const [order, setOrder] = useState<DoorOrderRef | null>(null);

  const [device, setDevice] = useState<string | null>(null);
  useEffect(() => setLang(readDoorLang()), []);
  useEffect(() => setDevice(doorDeviceLabel()), []);
  // Cada pantalla se ve desde arriba (el alta es larga y el cobro va en su inicio).
  useEffect(() => {
    document.documentElement.scrollTop = 0;
  }, [view, order?.orderId]);

  const linkDead = useCallback(() => {
    forgetDoorLink(token);
    setDead(true);
  }, [token]);

  const refresh = useCallback(async () => {
    try {
      const next = await getDoorSummary(token);
      saveDoorLink(token);
      setSummary(next);
      setProblem(null);
    } catch (e) {
      const kind = e instanceof DoorError ? e.kind : 'error';
      if (kind === 'link') linkDead();
      else setProblem(kind);
    } finally {
      setReady(true);
    }
  }, [token, linkDead]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), SUMMARY_EVERY_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const settled = useCallback(() => void refresh(), [refresh]);
  const door = useDoorCheck({ onLinkDead: linkDead, onSettled: settled });

  function read(text: string) {
    const code = codeFromQr(text);
    if (code === null) return door.reject();
    // Fuera de la petición: «Reintentar» la repite con el MISMO `attemptId`.
    const attemptId = globalThis.crypto.randomUUID();
    void door.run(() => scanDoor(token, code, attemptId));
  }
  const checkin = (t: DoorTicket) => {
    const attemptId = globalThis.crypto.randomUUID();
    void door.run(() => checkinDoor(token, t.kind, t.id, attemptId));
  };

  function next() {
    door.close();
    if (view === 'search') setSearchTurn((n) => n + 1);
  }

  function go(to: View) {
    setView(to);
    if (to !== 'scan' && to !== 'search') void refresh();
  }
  const openOrder = (o: DoorOrderRef) => {
    setOrder(o);
    setView('order');
  };

  function toggleLang() {
    const to = lang === 'es' ? 'en' : 'es';
    setLang(to);
    saveDoorLang(to);
  }

  if (dead) {
    return (
      <main lang={lang} className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-3 p-6" role="alert">
        <h1 className="font-serif text-3xl text-text">{s.expiredTitle}</h1>
        <p className="text-base text-muted">{s.expiredBody}</p>
      </main>
    );
  }
  if (!ready) {
    return (
      <main lang={lang} className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center p-6" aria-busy="true">
        <p className="text-base text-muted">{s.loading}</p>
      </main>
    );
  }

  const day = summary?.day ?? null;
  // Fuera de un día de evento no se busca por nombre (§11.4). Sin resumen (sin red) no se sabe: no se bloquea.
  const noSearch = summary !== null && day === null;
  const counts: [string, number][] = summary
    ? [
        [s.arrived, summary.arrived],
        [s.toArrive, summary.toArrive],
        [s.sold, summary.sold],
        [s.passArrived, summary.passArrived],
      ]
    : [];
  const opens = doorTime(day?.opensAt ?? null);
  const closes = doorTime(day?.closesAt ?? null);
  const sells = summary?.sells ?? { card: false, cash: false };
  const canSell = day !== null && (sells.card || sells.cash);

  return (
    <main lang={lang} className="mx-auto flex max-w-xl flex-col gap-5 p-4 pb-16">
      <header className="flex items-center justify-between gap-3">
        {view === 'home' ? (
          <h1 className="font-serif text-2xl text-text">{s.title}</h1>
        ) : (
          <button type="button" onClick={() => go('home')} className="min-h-[44px] font-mono text-sm uppercase text-text underline underline-offset-4 focus-visible:outline focus-visible:outline-2">
            ← {s.back}
          </button>
        )}
        <button type="button" onClick={toggleLang} aria-label={s.language} className="min-h-[44px] min-w-[44px] font-mono text-sm uppercase text-text underline focus-visible:outline focus-visible:outline-2">
          {lang === 'es' ? 'EN' : 'ES'}
        </button>
      </header>

      {problem && (
        <p role="alert" className="border-2 border-text p-4 text-xl font-semibold text-text">
          {problem === 'offline' ? s.offline : problem === 'rate' ? s.rate : s.failed}
        </p>
      )}

      {view === 'home' && (
        <>
          {summary && (
            <section aria-label={summary.event?.name ?? s.title} className="flex flex-col gap-3">
              <div>
                {summary.event && <p className="font-serif text-xl text-text">{summary.event.name}</p>}
                {day ? (
                  <p className="text-base text-muted">
                    {doorDate(day.date, lang)}
                    {opens && closes ? ` · ${s.hours(opens, closes)}` : ''}
                  </p>
                ) : (
                  <p className="border-2 border-text p-3 text-base text-text">{s.noEventToday}</p>
                )}
              </div>
              {day && (summary.door.card > 0 || summary.door.cash > 0) && (
                <p className="font-mono text-sm text-text">
                  {sale.soldAtDoor(summary.door.card, summary.door.cash)}
                  {summary.cashCents > 0 && <span className="block">{sale.cashTaken(formatMoneyCents(summary.cashCents, lang))}</span>}
                </p>
              )}
              {day && (
                <dl className="grid grid-cols-2 gap-px border-2 border-text bg-text">
                  {counts.map(([label, n]) => (
                    <div key={label} className="flex flex-col-reverse bg-bg p-3">
                      <dt className="font-mono text-xs uppercase tracking-[0.06em] text-muted">{label}</dt>
                      <dd className="font-serif text-4xl text-text tabular">{n}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          )}
          <button type="button" className="min-h-[112px] w-full border-2 border-text bg-text px-4 font-mono text-3xl uppercase tracking-[0.06em] text-primary-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" onClick={() => setView('scan')}>
            {s.scan}
          </button>
          <button type="button" className={OUT_BTN} disabled={noSearch} onClick={() => setView('search')}>
            {s.searchButton}
          </button>
          {day && (
            <div className="flex flex-col gap-3 border-t-2 border-text pt-4">
              <button type="button" className={BIG_BTN} disabled={!canSell} onClick={() => go('sale')}>
                {sale.sell}
              </button>
              {!canSell && <p className="text-base text-muted">{sale.doorClosed}</p>}
            </div>
          )}
          {summary !== null && summary.pendingCount > 0 && (
            <button type="button" className="min-h-[56px] w-full border-4 border-dashed border-text px-4 py-3 font-mono text-sm uppercase tracking-[0.06em] text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" onClick={() => setView('pending')}>
              {sale.cardPending} ({summary.pendingCount})
            </button>
          )}
          <button type="button" className={OUT_BTN} onClick={() => setView('cut')}>
            {sale.cut}
          </button>
          {device && (
            <p data-testid="door-device" className="text-center font-mono text-xs text-muted">
              {sale.thisDevice(device)}
            </p>
          )}
        </>
      )}

      {view === 'sale' && day && (
        <DoorSale s={sale} lang={lang} token={token} day={day.date} sells={sells} onLinkDead={linkDead} onCreated={(made, mode) => openOrder({ ...made, mode })} />
      )}
      {view === 'order' && order && (
        <DoorOrderScreen key={order.orderId} s={sale} lang={lang} token={token} order={order} sells={sells} onLinkDead={linkDead} onNext={() => go(canSell ? 'sale' : 'home')} />
      )}
      {view === 'pending' && <DoorPending s={sale} lang={lang} token={token} onOpen={openOrder} onLinkDead={linkDead} />}
      {view === 'cut' && <DoorCut s={sale} lang={lang} token={token} onDone={() => go('home')} onLinkDead={linkDead} />}

      {view === 'scan' && (
        <>
          <h1 className="sr-only">{s.scan}</h1>
          <Scanner s={s} paused={door.outcome !== null} onRead={read} />
          <button type="button" className={OUT_BTN} disabled={noSearch} onClick={() => setView('search')}>
            {s.searchButton}
          </button>
          {noSearch && <p className="text-base text-muted">{s.noEventToday}</p>}
        </>
      )}

      {view === 'search' && (
        <>
          <h1 className="sr-only">{s.searchButton}</h1>
          {noSearch ? (
            <p className="border-2 border-text p-3 text-base text-text">{s.noEventToday}</p>
          ) : (
            <DoorSearch key={searchTurn} s={s} lang={lang} token={token} onCheckin={checkin} onLinkDead={linkDead} />
          )}
          <button type="button" className={OUT_BTN} onClick={() => setView('scan')}>
            {s.scan}
          </button>
        </>
      )}

      {door.outcome && <ResultScreen s={s} lang={lang} outcome={door.outcome} onNext={next} onRetry={door.retry} />}
    </main>
  );
}
