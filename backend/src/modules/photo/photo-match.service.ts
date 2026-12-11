import { Injectable } from '@nestjs/common';
import { Finish, StampType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { numberVariants, pickCards, wordCoverage, wordSimilarity, setHintMatches } from './photo-match';
import { AiRead, Candidate, PhotoStatus } from './photo.types';
import { tcgFold } from '../../common/card-fuzzy';

/**
 * photo-match.service.ts — §FOTO FT-15/16/18/19. Emparejamiento de lo leído con el catálogo LOCAL (cartas, versiones de liga, sellado).
 * Nunca llama a IA. Nunca decide dinero. Nunca adivina el acabado (FT-16) ni la liga: si la carta existe en varios acabados, el
 * candidato baja a `choose` entre ellos.
 */
export interface MatchOutcome {
  status: Exclude<PhotoStatus, 'retake'>;
  candidates: Candidate[];
}

const FINISH_MAP: Record<string, Finish[]> = {
  normal: [Finish.normal],
  holo: [Finish.holofoil],
  holofoil: [Finish.holofoil],
  reverse: [Finish.reverse_holo],
  reverse_holo: [Finish.reverse_holo],
  '1st_edition': [Finish.first_edition_holofoil],
  first_edition: [Finish.first_edition],
};
const STAMP_MAP: Record<string, StampType> = {
  league: 'league',
  prize_pack: 'prize_pack',
  championship: 'championship',
  prerelease: 'prerelease',
  staff: 'staff',
  event_promo: 'event_promo',
};

@Injectable()
export class PhotoMatchService {
  constructor(private readonly prisma: PrismaService) {}

  /** Cartas sueltas y slabs (el slab usa la misma carta; la nota/empresa las pone quien llama). */
  async matchCard(read: AiRead, minConfidence: number, opts: { slab?: boolean; authoritative?: boolean } = {}): Promise<MatchOutcome> {
    // FT-16: el catálogo guarda inglés y español. Japonés/otro no se puede dar de alta como versión: no se adivina.
    if (read.language !== 'en' && read.language !== 'es') return { status: 'not_found', candidates: [] };
    const language: 'en' | 'es' = read.language;
    const variants = numberVariants(read.number);
    const include = { set: true } as const;
    let cards = variants.length
      ? await this.prisma.card.findMany({ where: { number: { in: variants } }, include, take: 400 })
      : [];
    if (cards.length === 0 && read.name) {
      // Sin número legible: solo por nombre ⇒ nunca «fuerte», como mucho `choose`.
      const token = tcgFold(read.name).split(' ').sort((a, b) => b.length - a.length)[0] ?? '';
      if (token.length >= 3) cards = await this.prisma.card.findMany({ where: { name: { contains: token, mode: 'insensitive' } }, include, take: 400 });
    }
    const { picked, strongUnique } = pickCards(read, cards, opts.authoritative);
    if (picked.length === 0) return { status: 'not_found', candidates: [] };

    const wantedFinish = FINISH_MAP[read.finish ?? ''] ?? [];
    // Slab: la graduada se valúa como `normal` en inglés y sin liga (la versión no estándar es solo raw, `version_raw_only`).
    if (opts.slab && language !== 'en') return { status: 'not_found', candidates: [] };
    const stampType = opts.slab ? undefined : STAMP_MAP[read.stamp ?? ''];
    const stampUnknown = !opts.slab && read.stamp != null && read.stamp !== 'none' && !stampType; // «other»: no se adivina la liga
    const products = stampType
      ? await this.prisma.cardProduct.findMany({ where: { cardId: { in: picked.map((p) => p.card.id) }, kind: 'stamped', stampType } })
      : [];
    let stampResolved = !stampUnknown;

    const out: Candidate[] = [];
    for (const p of picked) {
      const c = p.card;
      const cp = stampType ? products.find((x) => x.cardId === c.id) : undefined;
      if (stampType && !cp) stampResolved = false; // la carta no tiene esa versión de liga: se muestra la base y se obliga a elegir
      const finishes: Finish[] = opts.slab ? ['normal'] : cp && cp.finishes.length > 0 ? cp.finishes : c.availableFinishes.length > 0 ? c.availableFinishes : ['normal'];
      const ordered = [...finishes].sort((a, b) => Number(wantedFinish.includes(b)) - Number(wantedFinish.includes(a)));
      for (const f of ordered) {
        out.push({
          rank: 0,
          kind: 'single',
          cardId: c.id,
          name: c.name,
          setName: c.set.name,
          setCode: c.set.ptcgoCode ?? c.set.externalId,
          number: c.number,
          language,
          finish: f,
          stampType: cp?.stampType ?? null,
          ...(cp ? { cardProductId: cp.tcgplayerProductId } : {}),
          imageUrl: c.imageSmallUrl ?? c.imageLargeUrl ?? null,
          confidence: Math.round(read.confidence * (p.strong ? 1 : 0.7)),
        });
      }
    }
    const top = out.slice(0, 3).map((c, i) => ({ ...c, rank: i + 1 }));
    const matched = strongUnique && picked.length === 1 && out.length === 1 && stampResolved && read.confidence >= minConfidence;
    return { status: matched ? 'matched' : 'choose', candidates: top };
  }

  /** Sellado por nombre del producto (+ pista de set). Cobertura de palabras de lo leído en el nombre del catálogo. */
  async matchSealed(read: AiRead, minConfidence: number): Promise<MatchOutcome> {
    if (!read.name) return { status: 'not_found', candidates: [] };
    const sets = await this.prisma.cardSet.findMany({ select: { id: true, name: true, ptcgoCode: true, externalId: true, printedTotal: true } });
    const hinted = read.setHint ? sets.filter((s) => setHintMatches(read.setHint, s)).map((s) => s.id) : [];
    const tokens = tcgFold(read.name).split(/[^a-z0-9]+/).filter((t) => t.length >= 4).slice(0, 4);
    if (tokens.length === 0 && hinted.length === 0) return { status: 'not_found', candidates: [] };
    const products = await this.prisma.sealedProduct.findMany({
      where: {
        active: true,
        ...(hinted.length > 0 ? { setId: { in: hinted } } : { OR: tokens.map((t) => ({ name: { contains: t, mode: 'insensitive' as const } })) }),
      },
      include: { set: true },
      take: 600,
    });
    const scored = products
      .map((p) => ({ p, cov: wordCoverage(read.name, p.name), sim: wordSimilarity(read.name, p.name) }))
      .filter((s) => s.cov >= 0.6)
      .sort((a, b) => b.cov - a.cov || b.sim - a.sim)
      .slice(0, 3);
    if (scored.length === 0) return { status: 'not_found', candidates: [] };
    const candidates = scored.map((s, i) => this.sealedCandidate(s.p, i + 1, Math.round(read.confidence * s.cov)));
    const unique = scored.length === 1 || (scored[0].cov >= 0.8 && scored[0].cov - scored[1].cov >= 0.2);
    return { status: unique && read.confidence >= minConfidence ? 'matched' : 'choose', candidates: unique ? [candidates[0]] : candidates };
  }

  /** Sellado resuelto por UPC (FT-19): confianza 100, sin IA. */
  async sealedByProductId(sealedProductId: string): Promise<Candidate | null> {
    const p = await this.prisma.sealedProduct.findFirst({ where: { id: sealedProductId, active: true }, include: { set: true } });
    return p ? this.sealedCandidate(p, 1, 100) : null;
  }

  private sealedCandidate(
    p: { id: string; name: string; imageUrl: string | null; set: { name: string; ptcgoCode: string | null; externalId: string } },
    rank: number,
    confidence: number,
  ): Candidate {
    return {
      rank,
      kind: 'sealed',
      sealedProductId: p.id,
      name: p.name,
      setName: p.set.name,
      setCode: p.set.ptcgoCode ?? p.set.externalId,
      number: '',
      language: 'en',
      finish: 'normal',
      stampType: null,
      imageUrl: p.imageUrl,
      confidence,
    };
  }
}

