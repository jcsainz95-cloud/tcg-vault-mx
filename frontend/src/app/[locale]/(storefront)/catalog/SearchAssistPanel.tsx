"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { addWishlistItem } from "@/lib/api";
import { asApiError } from "@/lib/api-client";
import type {
  NotForSaleCardDTO,
  SearchAssistResponse,
} from "@/lib/api/search-assist";
import { FINISH_ORDER } from "@/lib/finish";
import { useSession } from "@/lib/session";
import { isStaffRole } from "@/lib/account-routes";
import { Link, useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/Button";
import { CardImage } from "@/components/ui/CardImage";
import { EmptyState } from "@/components/ui/EmptyState";
import type { Finish } from "@/types/contract";

/** §BUSCADOR §3: intención de «Avísame» de un invitado (opción A). Solo la pestaña; caduca a los 30 min. */
export const NOTIFY_INTENT_KEY = "tcg_bus_intent";
const INTENT_TTL_MS = 30 * 60_000;
/** Valor por defecto del botón actual de la ficha (WishlistBlock: `useState<WishlistMaxPct>(10)`). */
const DEFAULT_MAX_PCT = 10 as const;

export function firstCanonicalFinish(finishes: Finish[]): Finish | undefined {
  return FINISH_ORDER.find((f) => finishes.includes(f)) ?? finishes[0];
}

interface Intent {
  cardId: string;
  finish: Finish;
  at: number;
}

function readIntent(cardId: string): Intent | null {
  try {
    const raw = window.sessionStorage.getItem(NOTIFY_INTENT_KEY);
    if (!raw) return null;
    const i = JSON.parse(raw) as Intent;
    if (i.cardId !== cardId || Date.now() - i.at > INTENT_TTL_MS) return null;
    return i;
  } catch {
    return null;
  }
}

function clearIntent() {
  try {
    window.sessionStorage.removeItem(NOTIFY_INTENT_KEY);
  } catch {
    /* sin sessionStorage */
  }
}

/**
 * §BUSCADOR (API_CONTRACT_BUSCADOR §3) — lo que se pinta cuando `/catalog/cards?q=` dio 0 y `search-assist` respondió.
 * - `did_you_mean`: aviso + enlace para volver a lo escrito; los resultados del nombre exacto entran como `children`.
 * - `out_of_stock`: cartas del catálogo SIN precio, SIN «Disponible», SIN carrito; solo «Avísame cuando llegue».
 * - `none` (con o sin `alternatives`): vacío amable; las alternativas son chips que el usuario elige.
 * El texto escrito va como nodo de texto de React (escapado); jamás `dangerouslySetInnerHTML` (BUS-24).
 */
export function SearchAssistPanel({
  typed,
  assist,
  onPick,
  onExact,
  children,
}: {
  typed: string;
  assist: SearchAssistResponse | null;
  onPick: (name: string) => void;
  onExact: () => void;
  children?: React.ReactNode;
}) {
  const t = useTranslations("catalogAssist");

  if (assist?.state === "did_you_mean" && assist.suggestion) {
    return (
      <div data-testid="assist-did-you-mean">
        <div role="status" className="gutter border-b border-border py-4">
          <p className="text-[15px] leading-relaxed text-text">
            {t.rich("didYouMean", {
              typed,
              name: assist.suggestion.name,
              b: (chunks) => (
                <strong lang="en" className="font-semibold">
                  {chunks}
                </strong>
              ),
            })}
          </p>
          <button
            type="button"
            onClick={onExact}
            className="mt-1 inline-flex min-h-[44px] items-center text-sm text-text underline underline-offset-4 hover:text-accent focus-visible:shadow-focus"
          >
            {t("exact")}
          </button>
        </div>
        {children}
      </div>
    );
  }

  if (assist?.state === "out_of_stock" && assist.notForSale.length > 0) {
    const inStock =
      assist.suggestion && assist.suggestion.inStockCount > 0
        ? assist.suggestion
        : null;
    // Con stock de la especie, el título nombra lo que se escribió (el nombre exacto de las cartas sin stock).
    const name = inStock
      ? assist.notForSale[0].name
      : (assist.suggestion?.name ?? typed);
    // Resultados de la especie ya cargados (`children`); vacíos ⇒ solo la parte sin stock.
    const species = inStock && children ? inStock : null;
    return (
      <div data-testid="assist-out-of-stock-wrap">
        {species && (
          <div data-testid="assist-species-in-stock">
            <p
              role="status"
              className="gutter pt-6 font-serif text-[20px] leading-tight text-text"
            >
              {t.rich("speciesHeading", {
                name,
                b: (chunks) => <span lang="en">{chunks}</span>,
              })}
            </p>
            {children}
          </div>
        )}
        <section
          aria-labelledby="assist-oos-title"
          className="gutter pb-14 pt-6"
        >
          <h2
            id="assist-oos-title"
            className="font-serif text-[22px] leading-tight text-text"
          >
            {t.rich("outTitle", {
              name,
              b: (chunks) => <span lang="en">{chunks}</span>,
            })}
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
            {t("outBody")}
          </p>
          <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:gap-x-7 xl:grid-cols-4">
            {assist.notForSale.map((c) => (
              <NotForSaleTile key={c.cardId} card={c} typed={typed} />
            ))}
          </ul>
        </section>
      </div>
    );
  }

  const alts = assist?.alternatives ?? [];
  return (
    <div data-testid="assist-none">
      <EmptyState
        title={alts.length ? t("altLead") : t("noneTitle")}
        body={alts.length ? undefined : t("noneBody")}
        action={
          alts.length ? (
            <ul
              className="flex flex-wrap justify-center gap-2"
              aria-label={t("altLead")}
            >
              {alts.slice(0, 3).map((a) => (
                <li key={a}>
                  <button
                    type="button"
                    lang="en"
                    onClick={() => onPick(a)}
                    className="inline-flex min-h-[44px] items-center border border-border-strong px-4 font-mono text-sm text-text hover:border-text focus-visible:shadow-focus"
                  >
                    {a}
                  </button>
                </li>
              ))}
            </ul>
          ) : undefined
        }
      />
    </div>
  );
}

/** Una carta que existe en el catálogo pero no vendemos hoy. ⛔ Sin precio, sin disponibilidad, sin carrito. */
function NotForSaleTile({
  card,
  typed,
}: {
  card: NotForSaleCardDTO;
  typed: string;
}) {
  const t = useTranslations("catalogAssist");
  const router = useRouter();
  const { user, ready } = useSession();
  const finish = firstCanonicalFinish(card.finishes);
  const [done, setDone] = useState<
    "saved" | "duplicate" | "limit" | "error" | null
  >(null);
  const ran = useRef(false);

  const add = useMutation({
    mutationFn: () =>
      addWishlistItem({
        cardId: card.cardId,
        finish: finish as Finish,
        maxPct: DEFAULT_MAX_PCT,
      }),
    onSuccess: () => setDone("saved"),
    onError: (e) => {
      const err = asApiError(e);
      if (err?.status === 409 && err.code === "WISHLIST_DUPLICATE")
        setDone("duplicate");
      else if (err?.status === 422 && err.code === "WISHLIST_LIMIT_REACHED")
        setDone("limit");
      else if (err?.status === 401) goLogin();
      else setDone("error");
    },
  });

  function goLogin() {
    if (!finish) return;
    try {
      window.sessionStorage.setItem(
        NOTIFY_INTENT_KEY,
        JSON.stringify({
          cardId: card.cardId,
          finish,
          at: Date.now(),
        } satisfies Intent),
      );
    } catch {
      /* sin sessionStorage: se pierde la intención, el login igual funciona */
    }
    router.push({
      pathname: "/login",
      query: { next: `/catalog?q=${encodeURIComponent(typed)}` },
    });
  }

  // Opción A: al volver autenticado, la intención guardada se ejecuta sola (una vez).
  useEffect(() => {
    if (!ready || !user || isStaffRole(user.role) || !finish || ran.current)
      return;
    if (!readIntent(card.cardId)) return;
    ran.current = true;
    clearIntent();
    add.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user, finish, card.cardId]);

  const staff = !!user && isStaffRole(user.role);
  const label = `${card.name}, ${card.setName}`;

  return (
    <li data-testid="not-for-sale-card" className="flex flex-col">
      <CardImage
        src={card.imageSmallUrl}
        alt={card.name}
        className="aspect-[5/6] sm:aspect-[5/7]"
      />
      <p lang="en" className="mt-3 text-[15px] leading-snug text-text">
        {card.name}
      </p>
      <p className="mt-0.5 font-mono text-[11px] text-muted">
        <span lang="en">{card.setName}</span> · {card.number}
      </p>
      <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.1em] text-muted">
        {t("unavailable")}
      </p>
      {ready && !staff && finish && (
        <div className="mt-3">
          {done === "saved" || done === "duplicate" ? (
            <p role="status" className="text-sm text-success">
              {done === "saved" ? t("saved") : t("duplicate")}
            </p>
          ) : done === "limit" ? (
            <p role="alert" className="text-sm text-text">
              {t("limit")}{" "}
              <Link
                href="/account/wishlist"
                className="underline underline-offset-4 hover:text-accent"
              >
                {t("seeList")}
              </Link>
            </p>
          ) : (
            <>
              <Button
                variant="secondary"
                size="sm"
                className="min-h-[44px] w-full"
                loading={add.isPending}
                aria-label={t("notifyAria", { label })}
                onClick={() => (user ? add.mutate() : goLogin())}
              >
                {t("notify")}
              </Button>
              {done === "error" && (
                <p role="alert" className="mt-2 text-sm text-accent">
                  {t("error")}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </li>
  );
}
