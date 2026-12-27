/**
 * demand-card-signals.service.ts — §BOUNTY-SUGERENCIAS §1 «Pedida» (enmienda 1). **Lector LIGERO** de las señales por CARTA de
 * «Demanda sin stock»: las mismas cartas, conteos y acabado deseado que las filas `card` sin `lowSignal` de
 * `DemandGapsService.report` sin tope, pero SIN precios ni cotizaciones (lo caro del reporte de deseos) y sin términos ni Pokémon.
 * `report` no se toca; la equivalencia la vigila el criterio 15 contra la base real.
 *
 * ⛔ Solo lectura. ⛔ Sin datos personales: solo conteos (el `userId` no sale de la consulta).
 */
import { Injectable, Logger } from '@nestjs/common';
import { Finish, Prisma } from '@prisma/client';
import { toMexicoCityDateKey } from '../../common/business-days';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { MarketingSearchMissService } from '../marketing/marketing-search-miss.service';
import { addDays } from '../sales-analytics/sales-period';
import { SettingsService } from '../settings/settings.service';
import { DemandDials, demandCounts, isLowSearchSignal, readDemandDials } from './demand.constants';

export interface DemandCardSignal {
  cardId: string;
  /** Cuentas ACTIVAS distintas que la tienen en su lista de deseos. */
  wishlist: number;
  /** Personas que la buscaron en la ventana. */
  searchPeople: number;
  /** Acabado con más deseos (desempate por nombre); `null` si nadie la desea. */
  wishlistFinish: Finish | null;
}
export interface DemandCardSignals {
  sources: { wishlist: 'ok' | 'error'; search: 'ok' | 'off' | 'error' };
  searchWindowDays: number;
  /** score ↓, clientes + personas ↓, `cardId`. */
  cards: DemandCardSignal[];
}

@Injectable()
export class DemandCardSignalsService {
  private readonly logger = new Logger(DemandCardSignalsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly catalog: CatalogService,
    private readonly searchMiss: MarketingSearchMissService,
  ) {}

  /** `cardId`: se lee SOLO esa carta. `limit`: tope de cartas, aplicado DESPUÉS de filtrar (señal y existencia). */
  async read(now: Date, opts: { cardId?: string; limit?: number } = {}): Promise<DemandCardSignals> {
    const dials = await readDemandDials(this.settings);
    const sources: DemandCardSignals['sources'] = { wishlist: 'ok', search: 'ok' };
    const acc = new Map<string, DemandCardSignal & { searchDays: number }>();
    const slot = (cardId: string) => {
      let a = acc.get(cardId);
      if (!a) {
        a = { cardId, wishlist: 0, searchPeople: 0, searchDays: 0, wishlistFinish: null };
        acc.set(cardId, a);
      }
      return a;
    };

    try {
      for (const w of await this.readWishlist(opts.cardId)) {
        const a = slot(w.cardId);
        a.wishlist = w.accounts;
        a.wishlistFinish = w.finish;
      }
    } catch (e) {
      sources.wishlist = 'error';
      this.logger.warn(`demand-card-signals: fuente wishlist falló (${e instanceof Error ? e.constructor.name : 'error'})`);
    }
    try {
      if (!(await this.searchMiss.isEnabled())) sources.search = 'off';
      else {
        for (const s of await this.readSearch(dials, now, opts.cardId)) {
          const a = slot(s.key);
          a.searchPeople = s.people;
          a.searchDays = s.days;
        }
      }
    } catch (e) {
      sources.search = 'error';
      this.logger.warn(`demand-card-signals: fuente búsquedas falló (${e instanceof Error ? e.constructor.name : 'error'})`);
    }
    if (sources.wishlist === 'error' && sources.search === 'error') throw new Error('demand-card-signals: ambas fuentes fallaron');

    const signaled = [...acc.values()].filter((a) => a.wishlist > 0 || !isLowSearchSignal(a.searchPeople, a.searchDays));
    // Fuera las cartas con ≥ 1 pieza vendible hoy y las que ya no están en el catálogo (`SearchDemandDaily` no tiene FK).
    const ids = signaled.map((a) => a.cardId);
    const stocked = await this.catalog.cardIdsWithSellable(ids);
    const known = new Set((ids.length ? await this.prisma.card.findMany({ where: { id: { in: ids } }, select: { id: true } }) : []).map((c) => c.id));
    const score = (a: DemandCardSignal) => Math.round((dials.wWishlist * a.wishlist + dials.wSearch * a.searchPeople) * 100) / 100;
    const cards = signaled
      .filter((a) => known.has(a.cardId) && !stocked.has(a.cardId))
      .sort(
        (a, b) =>
          score(b) - score(a) ||
          b.wishlist + b.searchPeople - (a.wishlist + a.searchPeople) ||
          (a.cardId < b.cardId ? -1 : a.cardId > b.cardId ? 1 : 0),
      )
      .slice(0, opts.limit)
      .map(({ cardId, wishlist, searchPeople, wishlistFinish }) => ({ cardId, wishlist, searchPeople, wishlistFinish }));
    return { sources, searchWindowDays: dials.searchWindowDays, cards };
  }

  private async readWishlist(cardId?: string): Promise<{ cardId: string; accounts: number; finish: Finish }[]> {
    const only = cardId === undefined ? Prisma.empty : Prisma.sql`AND wi."cardId" = ${cardId}`;
    const byFinish = await this.prisma.$queryRaw<{ cardId: string; finish: Finish; n: number }[]>(Prisma.sql`
      SELECT wi."cardId", wi."finish"::text AS "finish", count(*)::int AS n
      FROM "WishlistItem" wi JOIN "User" u ON u."id" = wi."userId"
      WHERE u."status"::text = 'active' ${only}
      GROUP BY wi."cardId", wi."finish"`);
    const accounts = await this.prisma.$queryRaw<{ cardId: string; n: number }[]>(Prisma.sql`
      SELECT wi."cardId", count(DISTINCT wi."userId")::int AS n
      FROM "WishlistItem" wi JOIN "User" u ON u."id" = wi."userId"
      WHERE u."status"::text = 'active' ${only}
      GROUP BY wi."cardId"`);
    const top = new Map<string, { finish: Finish; n: number }>();
    for (const r of byFinish) {
      const cur = top.get(r.cardId);
      if (!cur || r.n > cur.n || (r.n === cur.n && r.finish.localeCompare(cur.finish) < 0)) top.set(r.cardId, { finish: r.finish, n: r.n });
    }
    return accounts.map((a) => ({ cardId: a.cardId, accounts: a.n, finish: (top.get(a.cardId) as { finish: Finish }).finish }));
  }

  /** `SearchDemandDaily` por carta + `SearchNoResultDaily` de los términos ya asociados a una carta. */
  private async readSearch(dials: DemandDials, now: Date, cardId?: string): Promise<{ key: string; people: number; days: number }[]> {
    const today = toMexicoCityDateKey(now);
    const day = {
      gte: new Date(`${addDays(today, -(dials.searchWindowDays - 1))}T00:00:00.000Z`),
      lte: new Date(`${today}T00:00:00.000Z`),
    };
    const ymd = (d: Date) => d.toISOString().slice(0, 10);
    const direct = await this.prisma.searchDemandDaily.findMany({ where: { day, cardId }, select: { cardId: true, day: true, people: true } });
    const matches = await this.prisma.demandTermMatch.findMany({
      where: { status: 'matched', cardId: cardId ?? { not: null } },
      select: { termNormalized: true, cardId: true },
    });
    const matchedTo = new Map(matches.map((m) => [m.termNormalized, m.cardId as string]));
    const terms = matchedTo.size
      ? await this.prisma.searchNoResultDaily.findMany({
          where: { day, ...(cardId === undefined ? {} : { termNormalized: { in: [...matchedTo.keys()] } }) },
          select: { termNormalized: true, day: true, people: true },
        })
      : [];
    const perCard = direct.map((r) => ({ key: r.cardId, day: ymd(r.day), people: r.people }));
    for (const t of terms) {
      const card = matchedTo.get(t.termNormalized);
      if (card) perCard.push({ key: card, day: ymd(t.day), people: t.people });
    }
    return demandCounts(perCard);
  }
}
