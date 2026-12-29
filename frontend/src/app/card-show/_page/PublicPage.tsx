import type { ReactNode } from 'react';
import Link from 'next/link';
import { LogoTcgHunt } from '@/components/domain/LogoTcgHunt';
import { cn } from '@/lib/cn';
import { CARD_SHOW } from '@/content/card-show';
import { PAGE_COPY as C, afterNextLede, beforeDates } from '@/content/card-show-page';
import { RESEND_COPY, RESEND_PATH } from '@/content/card-show-ticket';
import { notOnSaleKind, notOnSaleText } from './sale-text';
import {
  whatsappLabel,
  whatsappUrl,
  type CsLeft,
  type CsPubEvent,
  type CsPubPass,
  type CsPubSection,
  type CsPubTournament,
  type CsPublicPage,
} from '@/lib/api/card-show-page';
import { formatMoneyCents } from '@/lib/format';
import { Countdown } from '../_components/Countdown';
import { MapFocusRing } from '../_components/MapFocusRing';
import { NotifyForm } from './NotifyForm';
import { dayLong, dayMonth, dayShort, rangeLabel, rangeShort, startIso, todayMx } from './format';

/**
 * Página pública del Card Show (CRITERIOS §B, prototipo aprobado): cuatro etapas — `before`, `on_sale`, `live`, `after` —
 * a partir de `GET /card-show/page`. Componente PURO (sin hooks): lo pinta `app/card-show/page.tsx` y también la vista
 * previa «ver como» del panel (`embedded`: sin barra fija ni CTA fija, el formulario no envía).
 *
 * Reglas: precios con el formateador de la tienda, tal cual los manda el servidor (nunca se multiplican). Sin venta
 * abierta (`event.onSale=false`) se anuncia lo que diga el motivo del servidor y NO hay botón de compra (el texto sale del motivo: `sale-text.ts`). Sin WhatsApp
 * configurado no hay ningún `wa.me` ni número de ejemplo. Los textos del dueño (portada, preguntas, nombres) se pintan
 * SIEMPRE como texto de React, nunca como HTML.
 */

const btn =
  'inline-flex min-h-[48px] items-center justify-center border-2 border-on-ink bg-accent px-7 font-mono text-xs uppercase leading-none tracking-label text-accent-fg hover:bg-[color:var(--hunt-red-hover)]';
const btnOut =
  'inline-flex min-h-[48px] items-center justify-center border border-on-ink-rule px-7 font-mono text-xs uppercase leading-none tracking-label text-on-ink hover:border-on-ink';
const btnLight =
  'inline-flex min-h-[48px] items-center justify-center bg-accent px-7 font-mono text-xs uppercase leading-none tracking-label text-accent-fg hover:bg-[color:var(--hunt-red-hover)]';

const money = (c: number | null): string | null => (c === null ? null : formatMoneyCents(c, 'es'));

/** Texto de lugares: nunca inventa un número (`"available"` no trae cifra). */
export function leftLabel(left: CsLeft): string | null {
  if (left === null) return null;
  if (left === 'available') return C.tournaments.available;
  if (left === 0) return C.tournaments.soldOut;
  return left === 1 ? C.left.one : C.left.few(left);
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="eyebrow mb-3">{children}</p>;
}

function Ticket({ facts, access }: { facts: readonly (readonly [string, string])[]; access: string }) {
  return (
    <dl className="border border-on-ink-rule">
      {facts.map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-4 border-b border-on-ink-rule px-5 py-4">
          <dt className="eyebrow">{k}</dt>
          <dd className="whitespace-pre-line text-right font-mono text-sm text-on-ink">{v}</dd>
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-4 px-5 py-4">
        <dt className="eyebrow">{C.facts.access}</dt>
        <dd className="text-right font-mono text-sm text-[color:var(--hunt-red-on-ink)]">{access}</dd>
      </div>
    </dl>
  );
}

/** Cómo se pinta una imagen del evento. El panel inyecta la suya (ruta con sesión → blob); la página pública usa `<img>`. */
export type RenderImage = (a: { src: string; alt: string; className: string; decorative?: boolean }) => ReactNode;
const plainImage: RenderImage = ({ src, alt, className, decorative }) => (
  // eslint-disable-next-line @next/next/no-img-element
  <img src={src} alt={alt} className={className} {...(decorative ? { 'aria-hidden': true } : {})} />
);

function Hero({
  eyebrow,
  title,
  accent,
  lede,
  facts,
  access,
  actions,
  extra,
  image,
  embedded = false,
  renderImage = plainImage,
}: {
  eyebrow: string;
  title: string;
  accent?: string | null;
  lede: string;
  facts: readonly (readonly [string, string])[];
  access: string;
  actions?: ReactNode;
  extra?: ReactNode;
  image?: string | null;
  embedded?: boolean;
  renderImage?: RenderImage;
}) {
  return (
    <section id="hero" className="relative overflow-hidden bg-ink text-on-ink">
      {image && renderImage({ src: image, alt: '', className: 'absolute inset-0 h-full w-full object-cover opacity-25', decorative: true })}
      <div className="gutter relative grid gap-10 py-14 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:items-center md:py-20">
        <div className="min-w-0">
          <p className="eyebrow mb-4">{eyebrow}</p>
          <h1 className={cn(
              'font-brand text-on-ink font-bold uppercase leading-[0.95] tracking-[0.02em] [overflow-wrap:break-word]',
              // En la vista previa del panel la columna es angosta: un tamaño por ancho de pantalla partía «CARD SHOW» a media palabra.
              embedded ? 'text-[clamp(1.375rem,2.4vw,1.875rem)]' : 'text-[clamp(2.4rem,9vw,4.5rem)]',
            )}>
            {title}
            {accent ? <span className="block text-[color:var(--hunt-red-on-ink)]">{accent}</span> : null}
          </h1>
          <p className="mt-6 max-w-[52ch] text-base leading-relaxed text-on-ink-nav">{lede}</p>
          {actions ? <div className="mt-8 flex flex-wrap gap-3">{actions}</div> : null}
          {extra ? <div className="mt-8 flex flex-col gap-5">{extra}</div> : null}
        </div>
        <div className="min-w-0">
          <Ticket facts={facts} access={access} />
        </div>
      </div>
    </section>
  );
}

function WhatsappLink({ whatsapp, className }: { whatsapp: string | null; className?: string }) {
  const href = whatsappUrl(whatsapp);
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {C.vendors.whatsappCta}
    </a>
  );
}

function Partners({ event, renderImage, jakomi }: { event: CsPubEvent; renderImage: RenderImage; jakomi: boolean }) {
  // CSR-16: logos de patrocinio solo con evento vigente (esta sección solo existe en on_sale/live) y `logoKey` subido; sin nada que mostrar no hay sección.
  const logos = event.partners.filter((p) => p.logoUrl);
  if (logos.length === 0 && !jakomi) return null;
  return (
    <section className="gutter border-b border-border py-10" aria-label={C.partners.label}>
      <p className="eyebrow">{logos.length > 0 ? C.partners.sponsors : C.partners.label}</p>
      <ul className="mt-5 flex flex-wrap items-center gap-x-10 gap-y-6">
        {jakomi && (
          <li className="flex items-center gap-3">
            {renderImage({ src: CARD_SHOW.colaborador.logo, alt: CARD_SHOW.colaborador.nombre, className: 'h-16 w-auto max-w-[180px] object-contain' })}
          </li>
        )}
        {logos.map((p) => (
          <li key={p.name} className="flex items-center gap-3">
            {renderImage({ src: p.logoUrl as string, alt: p.name, className: 'h-12 w-auto max-w-[180px] object-contain' })}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** CSR-10..13: dirección + nombre del lugar, sin API key. */
export function mapQuery(v: { name: string; address: string | null }): string {
  return [v.address, v.name].filter(Boolean).join(', ');
}

function When({ event, how, embedded }: { event: CsPubEvent; how: readonly string[]; embedded: boolean }) {
  const v = event.venue;
  const q = v.address ? encodeURIComponent(mapQuery(v)) : null;
  const openUrl = q ? `https://www.google.com/maps/search/?api=1&query=${q}` : null;
  const embedUrl = q ? `https://www.google.com/maps?q=${q}&output=embed` : null;
  return (
    <section id="cuando" className="gutter py-16">
      <Eyebrow>{C.when.eyebrow}</Eyebrow>
      <h2 className="font-serif text-3xl text-text">{C.when.title}</h2>
      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        {event.days.map((d, i) => (
          <div key={d.date} className="border border-border p-5">
            <p className="eyebrow text-accent">
              {C.when.day} 0{i + 1}
            </p>
            <h3 className="mt-2 font-brand text-xl font-bold">{dayLong(d.date)}</h3>
            {d.opensAt && d.closesAt ? (
              <p className="mt-3 flex justify-between border-t border-border pt-3 font-mono text-sm">
                <span>{C.when.doors}</span>
                <span>
                  {d.opensAt} – {d.closesAt}
                </span>
              </p>
            ) : null}
          </div>
        ))}
      </div>
      <div className="mt-8 grid gap-8 sm:grid-cols-2">
        <div>
          <p className="eyebrow text-accent">{C.when.address}</p>
          <p className="mt-3 text-sm leading-relaxed">
            {v.name}
            {v.area ? <><br />{v.area}</> : null}
            {v.address ? <><br />{v.address}</> : null}
          </p>
          {openUrl && (
            <a href={openUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-[44px] items-center font-medium text-accent underline underline-offset-4">
              {C.map.open} <span aria-hidden>&nbsp;→</span>
            </a>
          )}
        </div>
        {embedUrl && !embedded && (
          <figure className="cs-map m-0 sm:col-span-2" data-testid="cs-map">
            <iframe
              className="cs-map-frame h-[320px] w-full border border-border-strong sm:h-[400px]"
              src={embedUrl}
              title={C.map.title([v.name, v.address].filter(Boolean).join(', '))}
              loading="lazy"
              referrerPolicy="no-referrer"
              allowFullScreen
            />
            <MapFocusRing />
          </figure>
        )}
        {how.length > 0 && (
          <div>
            <p className="eyebrow text-accent">{C.when.howTo}</p>
            <ol className="mt-3 border-t border-border">
              {how.map((h, i) => (
                <li key={`${i}-${h}`} className="flex gap-4 border-b border-border py-3 text-sm">
                  <span className="eyebrow text-accent">0{i + 1}</span>
                  <span>{h}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
}

function Entry({ event, live, embedded }: { event: CsPubEvent; live: boolean; embedded: boolean }) {
  const e = event.entry;
  const price = money(e.priceCents);
  const left = leftLabel(e.left);
  const early = e.tier === 'early';
  const other = early && price !== null ? money(e.dayPriceCents) : null;
  const priceLabel = early ? C.entry.early : e.tier === 'day' ? C.entry.dayPrice : C.entry.price;
  return (
    <section id="entradas" className="gutter py-16">
      <Eyebrow>{C.entry.eyebrow}</Eyebrow>
      <h2 className="font-serif text-3xl text-text">{C.entry.title}</h2>
      <div className="mt-8 max-w-xl border border-border p-5">
        <p className="eyebrow text-accent">{C.entry.perDay}</p>
        <h3 className="mt-2 font-brand text-xl font-bold [overflow-wrap:anywhere]">{e.name}</h3>
        {e.note ? <p className="mt-2 text-sm text-muted">{e.note}</p> : null}
        {price !== null && (
          <p data-testid="cs-price-current" className="mt-4 flex items-baseline justify-between gap-4 border-t border-border pt-3">
            <span className="shrink-0 font-mono text-sm">{priceLabel}</span>
            <span className="text-right font-brand text-xl font-bold text-accent tabular">{e.left === 0 ? (e.pending ? C.entry.noPlacesNow : C.entry.soldOut) : price}</span>
          </p>
        )}
        {other !== null && (
          <p data-testid="cs-price-other" className="mt-2 flex items-baseline justify-between gap-4">
            <span className="font-mono text-xs text-muted">{C.entry.dayPrice}</span>
            <span className="font-mono text-sm text-muted tabular">{other}</span>
          </p>
        )}
        {early && price !== null && (
          <p className="mt-2 text-sm text-muted">{e.earlyLastDay ? C.entry.earlyUntil(dayMonth(e.earlyLastDay)) : C.entry.earlyUntilEve}</p>
        )}
        {left && e.left !== 0 && <p className="mt-2 font-mono text-xs text-muted">{left}</p>}
        <p className="mt-3 border-t border-border pt-3 text-sm">{C.entry.minors}</p>
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        {!live && event.onSale && e.left !== 0 && !embedded ? (
          <Link href="/card-show/comprar" className={btnLight}>
            {C.onSale.buy}
          </Link>
        ) : null}
        {!live && !event.onSale ? <p className="font-mono text-sm uppercase tracking-label text-text">{notOnSaleText(e.reason, e.left, 'entry', e.pending)}</p> : null}
        {event.days.length > 0 && !embedded ? (
          <a href="/card-show/evento.ics" className="font-mono text-xs uppercase tracking-label text-text underline underline-offset-4 hover:text-accent">
            {C.entry.calendar}
          </a>
        ) : null}
      </div>
    </section>
  );
}

/**
 * §CARDSHOW-BOLETOS §3. El botón de compra solo con `pass.selling`. Fecha y sede SOLO de las ediciones que manda el servidor (anunciadas);
 * «N ediciones más» es el `moreEditions` del servidor, «por confirmar» y sin escribir ningún mes.
 */
function Pass({ pass, today, canBuy }: { pass: CsPubPass; today: string; canBuy: boolean }) {
  const price = money(pass.unitCents);
  const more = pass.moreEditions ?? 0;
  // Manda el motivo del servidor; la fecha solo cubre una página ya pintada cuando el último día quedó atrás.
  const past = pass.lastSaleDay !== null && today > pass.lastSaleDay && notOnSaleKind(pass.reason) !== 'off';
  const reason = past ? 'closed' : pass.reason;
  const selling = pass.selling && !past && pass.left !== 0;
  const state = selling ? null : notOnSaleText(reason, pass.left, 'pass', pass.pending);
  return (
    <section id="pase" className="gutter py-16">
      <Eyebrow>{C.pass.eyebrow}</Eyebrow>
      <h2 className="font-serif text-3xl text-text">{C.pass.title(pass.year)}</h2>
      <div className="mt-8 max-w-xl border border-border p-5">
        <p className="text-sm">{C.pass.entries(pass.entries, pass.year)}</p>
        {pass.earlyMinutes !== null && pass.earlyMinutes > 0 && <p className="mt-2 text-sm">{C.pass.early(pass.earlyMinutes)}</p>}
        <p className="mt-2 text-sm">{C.pass.oneQr}</p>
        {price !== null && (
          <p className="mt-4 flex items-baseline justify-between gap-4 border-t border-border pt-3">
            <span className="font-mono text-sm">{C.pass.price}</span>
            <span className="font-brand text-xl font-bold text-accent tabular">{price}</span>
          </p>
        )}
        <p className="eyebrow mt-6">{C.pass.editions}</p>
        <ul className="mt-2 border-t border-border">
          {pass.editions.map((x) => (
            <li key={x.dates.join()} className="border-b border-border py-3 text-sm">
              <span className={cn('block font-medium', x.cancelled && 'line-through')}>
                {rangeLabel(x.dates.map((date) => ({ date, opensAt: '', closesAt: '' })))}
              </span>
              <span className="block text-muted [overflow-wrap:anywhere]">{x.venueName ?? C.pass.venueTbc}</span>
              {x.cancelled && <span className="mt-1 block font-mono text-[11px] uppercase tracking-label text-accent">{C.pass.cancelled}</span>}
            </li>
          ))}
          {more > 0 && <li className="border-b border-border py-3 text-sm text-muted">{C.pass.more(more, pass.year)}</li>}
        </ul>
      </div>
      {state && <p className="mt-6 font-mono text-sm uppercase tracking-label text-text">{state}</p>}
      {selling && canBuy && (
        <Link href="/card-show/comprar?pase" className={cn(btnLight, 'mt-6')}>
          {C.pass.buy}
        </Link>
      )}
    </section>
  );
}

function TournamentCard({ t, first }: { t: CsPubTournament; first: boolean }) {
  const price = money(t.priceCents);
  const left = leftLabel(t.left);
  const out = t.left === 0;
  const when = [t.date ? dayShort(t.date) : null, t.startsAt].filter(Boolean).join(' ');
  return (
    <li className={`relative flex w-[78vw] max-w-[320px] shrink-0 snap-start flex-col gap-3 border border-on-ink-rule p-5 ${out ? 'opacity-70' : ''}`}>
      {first ? <span aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-accent" /> : null}
      <p className="eyebrow">
        {when}
        {t.minorsPolicy === 'adults_only' ? `${when ? ' · ' : ''}${C.tournaments.adultsOnly}` : ''}
      </p>
      <h3 className="font-brand text-xl font-bold text-on-ink [overflow-wrap:anywhere]">{t.name}</h3>
      {t.format ? <p className="font-mono text-xs text-on-ink-nav">{t.format}</p> : null}
      {t.prizesText ? (
        <p className="text-sm text-on-ink-nav">
          <b className="text-[color:var(--hunt-red-on-ink)]">{C.tournaments.prizes}</b>
          {t.prizesText}
        </p>
      ) : null}
      {left ? <p className="font-mono text-xs">{left}</p> : null}
      {price !== null && (
        <p className="mt-auto flex items-baseline justify-between border-t border-on-ink-rule pt-3">
          <span className="eyebrow">{C.tournaments.registration}</span>
          <b className="font-brand text-lg tabular">{out ? C.tournaments.soldOut : price}</b>
        </p>
      )}
    </li>
  );
}

function Tournaments({ event, live, embedded }: { event: CsPubEvent; live: boolean; embedded: boolean }) {
  if (event.tournaments.length === 0) return null;
  return (
    <section id="torneos" className="bg-ink text-on-ink">
      <div className="gutter pb-8 pt-16">
        <p className="eyebrow mb-3">{C.tournaments.eyebrow}</p>
        <h2 className="font-serif text-3xl text-on-ink">{C.tournaments.title}</h2>
        <p className="mt-5 max-w-[56ch] text-sm text-on-ink-nav">
          {C.tournaments.note} {event.onSale ? C.tournaments.limitedPlaces : live ? '' : notOnSaleText(event.entry.reason, null, 'entry', event.entry.pending) + '.'}
        </p>
      </div>
      <ul
        tabIndex={0}
        aria-label={C.tournaments.railLabel}
        className="gutter flex snap-x gap-4 overflow-x-auto pb-6 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {event.tournaments.map((t, i) => (
          <TournamentCard key={t.id} t={t} first={i === 0} />
        ))}
      </ul>
      <div className="gutter pb-16 pt-4">
        {!live && event.onSale && !embedded ? (
          <Link href="/card-show/comprar" className={btn}>
            {C.onSale.buy}
          </Link>
        ) : null}
      </div>
    </section>
  );
}

function Vendors({ event, whatsapp, email }: { event: CsPubEvent; whatsapp: string | null; email: string }) {
  const hasChips = event.vendors.length > 0;
  return (
    <section id="vendedores" className="gutter bg-surface-2 py-16">
      <Eyebrow>{C.vendors.eyebrow}</Eyebrow>
      {event.tablesPaid > 0 && <h2 className="font-serif text-3xl text-text">{C.vendors.tablesPaid(event.tablesPaid)}</h2>}
      {hasChips && (
        <ul className="mt-6 flex flex-wrap gap-2">
          {event.vendors.map((v) => (
            <li key={v} className="border border-border-strong px-3 py-2 font-mono text-xs [overflow-wrap:anywhere]">
              {v}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-6 text-sm">
        {event.tablesLeft > 0 ? C.vendors.sell(event.tablesLeft) : C.vendors.sellNoCount}{' '}
        {whatsappUrl(whatsapp) ? (
          <>
            <WhatsappLink whatsapp={whatsapp} className="text-accent underline underline-offset-4" /> · {whatsappLabel(whatsapp as string)}
          </>
        ) : (
          <a href={`mailto:${email}`} className="text-accent underline underline-offset-4">
            {C.vendors.emailCta}
          </a>
        )}
      </p>
    </section>
  );
}

function Faq({ event }: { event: CsPubEvent }) {
  if (event.faq.length === 0) return null;
  return (
    <section id="preguntas" className="gutter py-16">
      <Eyebrow>{C.faq.eyebrow}</Eyebrow>
      <h2 className="font-serif text-3xl text-text">{C.faq.title}</h2>
      <div className="mt-8 max-w-3xl border-t border-border">
        {event.faq.map((f) => (
          <details key={f.q} className="group border-b border-border">
            <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-4 py-3 font-medium">
              {f.q}
              <span aria-hidden className="font-mono text-lg group-open:rotate-45">+</span>
            </summary>
            <p className="pb-4 text-sm leading-relaxed text-muted">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function NotifyBlock({ preview, eyebrow, title, lede }: { preview: boolean; eyebrow: string; title: string; lede: string }) {
  return (
    <section id="avisame" className="gutter bg-surface-2 py-16">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="font-serif text-3xl text-text">{title}</h2>
      <p className="mt-3 max-w-[52ch] text-sm text-muted">{lede}</p>
      <div className="mt-8 max-w-md">
        <NotifyForm preview={preview} />
      </div>
    </section>
  );
}

function Topbar({ cta, jakomi }: { cta: { label: string; href: string } | null; jakomi: boolean }) {
  return (
    <header className="sticky top-0 z-30 border-b border-on-ink-rule bg-ink text-on-ink">
      <div className="gutter flex items-center justify-between gap-3 py-3">
        <Link href="/" aria-label={jakomi ? C.homeAria : C.homeAriaSolo} className="flex items-center gap-2 whitespace-nowrap sm:gap-2.5">
          <LogoTcgHunt variant="mark-dark" size={30} decorative className="shrink-0" />
          <span className="font-brand text-[14px] font-bold uppercase leading-none tracking-[0.02em] text-on-ink min-[390px]:text-base min-[390px]:tracking-wordmark">
            TCG&nbsp;HUNT
          </span>
          {jakomi && (
            <>
              <span aria-hidden className="mx-1.5 font-mono text-sm text-[color:var(--hunt-red-up)]">×</span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={CARD_SHOW.colaborador.mascota} alt="" aria-hidden className="h-7 w-auto shrink-0 border border-on-ink-rule bg-white p-0.5 sm:h-9" />
              <span className="font-brand text-[13px] font-bold leading-none text-on-ink min-[390px]:text-base">Jakomi</span>
            </>
          )}
        </Link>
        {cta ? (
          <a href={cta.href} className="hidden min-h-[44px] items-center justify-center border-2 border-on-ink bg-accent px-4 font-mono text-[11px] uppercase leading-none tracking-label text-accent-fg hover:bg-[color:var(--hunt-red-hover)] sm:inline-flex">
            {cta.label}
          </a>
        ) : null}
      </div>
    </header>
  );
}

function Footer({ page, resend }: { page: CsPublicPage; resend: boolean }) {
  const wa = whatsappUrl(page.contact.whatsapp);
  return (
    <footer className="bg-ink text-on-ink">
      {/* §8: fija, haya o no venta. Carga completa (`<a>`) y en texto, para no competir con el botón de comprar. */}
      {resend && (
        <p className="gutter border-b border-on-ink-rule py-3 text-sm">
          {RESEND_COPY.already}{' '}
          <a href={RESEND_PATH} className="inline-flex min-h-[44px] items-center underline underline-offset-4">
            {RESEND_COPY.send}
          </a>
        </p>
      )}
      <div className="gutter grid gap-8 py-12 sm:grid-cols-2">
        <div>
          <p className="font-brand text-lg font-bold uppercase tracking-wordmark">{page.brand.jakomi ? C.brandCollab : C.brand}</p>
          <p className="eyebrow mt-2">tcghunt.mx/card-show</p>
        </div>
        <div className="flex flex-col gap-2 text-sm">
          <p className="eyebrow">{C.footer.contact}</p>
          {wa && page.contact.whatsapp ? (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
              WhatsApp {whatsappLabel(page.contact.whatsapp)}
            </a>
          ) : null}
          <a href={`mailto:${page.contact.email}`} className="underline underline-offset-4">
            {page.contact.email}
          </a>
          <a href={CARD_SHOW.footer.privacidadUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
            {C.footer.privacy}
          </a>
        </div>
      </div>
      <p className="gutter border-t border-on-ink-rule py-6 text-xs leading-relaxed text-on-ink-nav">{C.footer.legal}</p>
    </footer>
  );
}

/** `<main>` en la página; en la vista previa del panel un `<div>` (no se anidan landmarks `main`). */
function Main({ embedded, children }: { embedded: boolean; children: ReactNode }) {
  return embedded ? <div>{children}</div> : <main>{children}</main>;
}

function sectionOf(sections: readonly CsPubSection[], id: CsPubSection['id']): CsPubSection | undefined {
  return sections.find((s) => s.id === id);
}

function Stats({ items }: { items: readonly (readonly [string, number | null])[] }) {
  // Cero o sin dato no es una cifra que presumir («0 ASISTENTES»): solo se pintan los números reales > 0.
  const shown = items.filter(([, n]) => n !== null && n > 0);
  if (shown.length === 0) return null;
  return (
    <dl className="flex flex-wrap gap-8">
      {shown.map(([k, n]) => (
        <div key={k}>
          <dd className="font-brand text-3xl font-bold tabular">{n}</dd>
          <dt className="eyebrow mt-1">{k}</dt>
        </div>
      ))}
    </dl>
  );
}

export function PublicPage({ page, embedded = false, now, renderImage = plainImage }: { page: CsPublicPage; embedded?: boolean; now?: Date; renderImage?: RenderImage }) {
  const { stage, event, recap, contact } = page;
  const wa = contact.whatsapp;
  const top = (cta: { label: string; href: string } | null) =>
    embedded ? <div className="border-b border-on-ink-rule bg-ink px-4 py-3 font-brand text-sm font-bold uppercase text-on-ink">{page.brand.jakomi ? C.brandCollab : C.brand}</div> : <Topbar cta={cta} jakomi={page.brand.jakomi} />;
  const root = (children: ReactNode) => (
    <div data-cs-root data-stage={stage} className="bg-bg text-text">
      {children}
      <Footer page={page} resend={resend} />
    </div>
  );

  // §5: agotado (`left` 0) ⇒ sin botón aunque la venta siga abierta.
  const buyable = !!page.event?.onSale && page.event.entry.left !== 0;
  const passNode = page.pass ? <Pass key="pass" pass={page.pass} today={todayMx(now)} canBuy={stage !== 'live' && !embedded} /> : null;

  // §CARDSHOW-FECHAS-2027 veta «boletos» en el texto de `before` (CSF-6) y §CARDSHOW-BOLETOS §8 pide la liga «siempre»: en
  // `before` sin nada anunciado (`pass` nulo) no se pinta; con temporada anunciada, o en cualquier otra etapa, sí (POR RATIFICAR).
  const resend = !(stage === 'before' && !page.pass);

  /* ───── antes del anuncio (sin evento vigente) ───── */
  if (stage === 'before' || (!event && stage !== 'after')) {
    const c = C.before;
    const dates = beforeDates(now);
    return root(
      <>
        {top({ label: C.notify.cta, href: '#avisame' })}
        <Main embedded={embedded}>
          <Hero
            embedded={embedded}
            renderImage={renderImage}
            eyebrow={c.eyebrow}
            title={c.title}
            accent={c.accent}
            lede={dates?.lede ?? c.lede}
            facts={dates?.facts ?? c.facts}
            access={c.access}
            actions={<a href="#avisame" className={btn}>{C.notify.cta}</a>}
          />
          {passNode}
          <NotifyBlock preview={embedded} eyebrow={C.notify.eyebrow} title={C.notify.title} lede={C.notify.lede} />
        </Main>
      </>,
    );
  }

  /* ───── después del evento ───── */
  if (stage === 'after') {
    const c = C.after;
    const recapDates = recap ? rangeLabel(recap.dates.map((date) => ({ date, opensAt: '', closesAt: '' }))) : null;
    return root(
      <>
        {top({ label: C.notify.cta, href: '#avisame' })}
        <Main embedded={embedded}>
          <Hero
            embedded={embedded}
            renderImage={renderImage}
            eyebrow={recap ? `${c.eyebrow} · ${recap.name}${recapDates ? ` · ${recapDates}` : ''}` : c.eyebrow}
            title={c.title}
            accent={c.accent}
            lede={c.lede}
            facts={recap ? [[C.facts.event, recap.name], ...(recapDates ? ([[C.facts.dates, recapDates]] as const) : [])] : []}
            access={c.access}
            actions={<a href="#avisame" className={btn}>{C.notify.cta}</a>}
            extra={recap ? <Stats items={[[c.stats.attendees, recap.attendees], [c.stats.tournaments, recap.tournaments], [c.stats.tables, recap.tables]]} /> : null}
          />
          {recap && recap.winners.length > 0 && (
            <section className="gutter py-16">
              <Eyebrow>{c.results}</Eyebrow>
              <h2 className="font-serif text-3xl text-text">{c.winners}</h2>
              <ul className="mt-6 max-w-2xl border-t border-border">
                {recap.winners.map((w, i) => (
                  <li key={`${i}-${w.name}`} className="flex flex-wrap justify-between gap-2 border-b border-border py-3 text-sm">
                    <span className="font-mono text-xs uppercase tracking-label text-muted">{[w.tournament, w.place ? `${w.place}.º` : null].filter(Boolean).join(' · ')}</span>
                    <span className="font-medium [overflow-wrap:anywhere]">{w.name}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {passNode}
          <NotifyBlock preview={embedded} eyebrow={c.next} title={c.nextTitle} lede={afterNextLede(now) ?? c.nextLede} />
        </Main>
      </>,
    );
  }

  /* ───── en venta / en vivo (hay evento vigente) ───── */
  const ev = event as CsPubEvent;
  const live = stage === 'live';
  const range = rangeLabel(ev.days);
  const venueLine = [ev.venue.name, ev.venue.area].filter(Boolean).join(' · ');
  const today = todayMx(now);
  const todayDay = ev.days.find((d) => d.date === today) ?? ev.days[0];
  const heroSec = sectionOf(page.sections, 'hero');
  const tx = heroSec?.texts ?? {};
  const price = money(ev.entry.priceCents);
  const startAt = startIso(ev);
  const facts: [string, string][] = [
    [C.facts.dates, rangeShort(ev.days) ?? '—'],
    [C.facts.venue, venueLine || '—'],
    ...(live && todayDay?.opensAt && todayDay.closesAt ? ([[C.facts.schedule, `${todayDay.opensAt} – ${todayDay.closesAt}`]] as [string, string][]) : []),
    ...(!live && price ? ([[C.facts.entry, `Desde ${price}`]] as [string, string][]) : []),
  ];
  const heroNode = (
    <Hero
      embedded={embedded}
      renderImage={renderImage}
      eyebrow={tx.eyebrow ?? (live ? `${C.live.eyebrow} · ${todayDay ? dayLong(todayDay.date).toLowerCase() : ''}` : [ev.name, range].filter(Boolean).join(' · '))}
      title={tx.title ?? (live ? C.live.title : ev.name)}
      accent={tx.titleAccent ?? (live ? C.live.accent : null)}
      lede={
        tx.lede ??
        (live
          ? `Puertas abiertas${todayDay?.closesAt ? ` hasta las ${todayDay.closesAt}` : ''}. Te esperamos en ${ev.venue.name || 'la sede'}.`
          : [range, venueLine].filter(Boolean).join(' · '))
      }
      facts={facts}
      access={live ? C.live.access : buyable ? C.onSale.access : notOnSaleText(ev.entry.reason, ev.entry.left, 'entry', ev.entry.pending)}
      image={ev.heroImageUrl}
      actions={
        <>
          {!live && buyable && !embedded ? (
            <Link href="/card-show/comprar" className={btn}>
              {C.onSale.buy}
            </Link>
          ) : null}
          {!live && !buyable ? <p className="inline-flex min-h-[48px] items-center border border-on-ink-rule px-5 font-mono text-xs uppercase tracking-label">{notOnSaleText(ev.entry.reason, ev.entry.left, 'entry', ev.entry.pending)}</p> : null}
          <WhatsappLink whatsapp={wa} className={btnOut} />
        </>
      }
      extra={!live && startAt ? <Countdown targetIso={startAt} /> : null}
    />
  );

  const order = page.sections.length > 0 ? page.sections : ([] as CsPubSection[]);
  // Sin `sections` en la respuesta se pintan todas en el orden del contrato; con la lista, solo las visibles y en su orden.
  const ids = order.length > 0 ? order.filter((s) => s.visible).map((s) => s.id) : (['hero', 'partners', 'when', 'entry', 'tournaments', 'vendors', 'faq'] as const);

  const nodes: ReactNode[] = [];
  if (live && !ids.includes('hero')) nodes.push(<div key="hero">{heroNode}</div>); // el hero del día del evento no se oculta
  for (const id of ids) {
    switch (id) {
      case 'hero':
        nodes.push(<div key={id}>{heroNode}</div>);
        break;
      case 'partners':
        nodes.push(<Partners key={id} event={ev} renderImage={renderImage} jakomi={page.brand.jakomi} />);
        break;
      case 'when':
        nodes.push(<When key={id} event={ev} embedded={embedded} how={sectionOf(page.sections, 'when')?.texts.howToArrive ?? []} />);
        break;
      case 'entry':
        nodes.push(<Entry key={id} event={ev} live={live} embedded={embedded} />);
        if (passNode) nodes.push(passNode);
        break;
      case 'tournaments':
        nodes.push(<Tournaments key={id} event={ev} live={live} embedded={embedded} />);
        break;
      case 'vendors':
        nodes.push(<Vendors key={id} event={ev} whatsapp={wa} email={contact.email} />);
        break;
      case 'faq':
        nodes.push(<Faq key={id} event={ev} />);
        break;
    }
  }

  // El pase no es una sección editable: va tras «Entradas» y, si el dueño la oculta, al final.
  if (passNode && !ids.includes('entry')) nodes.push(passNode);

  return root(
    <>
      {top(!live && buyable ? { label: C.onSale.buy, href: '/card-show/comprar' } : null)}
      <Main embedded={embedded}>
        {nodes}
        <NotifyBlock preview={embedded} eyebrow={C.notify.eyebrow} title={C.notify.title} lede={C.notify.lede} />
      </Main>
    </>,
  );
}
