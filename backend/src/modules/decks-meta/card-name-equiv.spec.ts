import { ConfigService } from '@nestjs/config';
import { PiiCryptoService } from '../../common/crypto/pii-crypto.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { DeckMatcherService } from './deck-matcher.service';
import { DecksMetaService } from './decks-meta.service';
import {
  buildEquivalentOffer,
  isNameEquivalent,
  nameLookupVariants,
  normalizeCardName,
} from './card-name-equiv';
import * as equiv from './card-name-equiv';

const PII = new PiiCryptoService(new ConfigService({}));

const C = (id: string, name: string, set: string, number: string, supertype = 'Trainer', subtypes: any = ['Item']): any => ({
  id,
  name,
  number,
  supertype,
  subtypes,
  set: { id: 's-' + set, ptcgoCode: set, name: 'Set ' + set },
  imageLargeUrl: null,
  imageSmallUrl: null,
});
const U = (id: string, price: number, over: any = {}): any => ({
  inventoryItemId: id,
  priceMxnCents: price,
  version: { key: 'en', language: 'en', stamp: null },
  folio: id,
  ...over,
});

describe('normalizeCardName (§DECKS-NOMBRE.2, CA-5)', () => {
  it('equivalencias de la tabla', () => {
    expect(normalizeCardName('Boss’s Orders')).toBe(normalizeCardName("Boss's Orders"));
    expect(normalizeCardName('Professor’s  Research')).toBe(normalizeCardName("Professor's Research"));
    expect(normalizeCardName('Pokémon Catcher')).toBe(normalizeCardName('Pokemon Catcher'));
    expect(normalizeCardName("Boss's Orders (Ghetsis)")).not.toBe(normalizeCardName("Boss's Orders"));
    expect(normalizeCardName('Switch')).not.toBe(normalizeCardName('Switch Cart'));
    expect(normalizeCardName('A – B C')).toBe('a - b c');
  });
  it('Item homónimo de un Supporter ⇒ no equivale', () => {
    expect(isNameEquivalent(C('a', 'X', 'AAA', '1', 'Trainer', ['Item']), C('b', 'X', 'BBB', '2', 'Trainer', ['Supporter']))).toBe(false);
    expect(isNameEquivalent(C('a', 'X', 'AAA', '1'), C('b', 'X', 'BBB', '2'))).toBe(true);
    expect(isNameEquivalent(C('a', 'X', 'AAA', '1'), C('a', 'X', 'AAA', '1'))).toBe(false);
  });
  it('variantes de consulta cubren apóstrofe y Pokémon', () => {
    expect(nameLookupVariants('Pokémon Catcher')).toEqual(expect.arrayContaining(['Pokemon Catcher']));
    expect(nameLookupVariants("Boss's Orders")).toEqual(expect.arrayContaining(['Boss’s Orders']));
  });
});

describe('buildEquivalentOffer (CA-1…3, 6)', () => {
  const alt = C('alt', 'Ultra Ball', '30C', '128');
  it('CA-2 mixto: 1 exacta cara primero, luego 3 alternas', () => {
    const units = new Map<string, any[]>([['alt', [1, 2, 3, 4, 5].map((i) => U('a' + i, 1100))]]);
    const r = buildEquivalentOffer(4, [U('e1', 2000)], [alt], units);
    expect(r.offered.map((u) => u.inventoryItemId)).toEqual(['e1', 'a1', 'a2', 'a3']);
    expect(r.alternates).toHaveLength(1);
    expect(r.alternates![0]).toMatchObject({ cardId: 'alt', setCode: '30C', number: '128', qty: 3, unitPriceMxnCents: 1100 });
  });
  it('CA-3 exacta suficiente (más cara) ⇒ solo exactas, alternates ausente', () => {
    const r = buildEquivalentOffer(1, [U('e1', 9000)], [alt], new Map([['alt', [U('a1', 100)]]]));
    expect(r.offered).toHaveLength(1);
    expect(r).not.toHaveProperty('alternates');
  });
  it('CA-6 alterna solo con sello/liga ⇒ 0 piezas', () => {
    const stamped = U('a1', 100, { version: { key: 'league', language: 'en', stamp: { kind: 'league' } } });
    const r = buildEquivalentOffer(2, [], [alt], new Map([['alt', [stamped]]]));
    expect(r.offered).toHaveLength(0);
    expect(r.alternates).toBeUndefined();
  });
  it('mezcla ediciones por precio asc; empate en antes que es', () => {
    const alt2 = C('alt2', 'Ultra Ball', 'SVI', '196');
    const units = new Map<string, any[]>([
      ['alt', [U('a1', 1200), U('a2', 1500)]],
      ['alt2', [U('b1', 1100), U('b2', 1200, { version: { key: 'es', language: 'es', stamp: null }, folio: '0' })]],
    ]);
    const r = buildEquivalentOffer(3, [], [alt, alt2], units);
    expect(r.offered.map((u) => u.inventoryItemId)).toEqual(['b1', 'a1', 'b2']);
    expect(r.alternates!.map((b) => b.cardId)).toEqual(['alt2', 'alt']);
  });
});

describe('DecksMetaService + equivalencia (CA-1, 4, 7, 8, 9, 10)', () => {
  const ultra131 = C('u131', 'Ultra Ball', 'MEG', '131');
  const ultra128 = C('u128', 'Ultra Ball', '30C', '128');
  const pokeA = C('pA', 'Dragapult ex', 'TWM', '130', 'Pokémon', ['Basic', 'ex']);
  const pokeB = C('pB', 'Dragapult ex', 'XXX', '1', 'Pokémon', ['Basic', 'ex']);
  const line = (c: any, quantity: number, group = 'trainer'): any => ({
    rawName: c.name, rawSetCode: c.set.ptcgoCode, rawNumber: c.number, quantity, group, matchStatus: 'matched', matchedCard: c,
  });

  function make(opts: { dial?: any; stock?: Record<string, any[]>; names?: any[] } = {}) {
    const stock = opts.stock ?? { u128: Array.from({ length: 16 }, (_, i) => U('x' + i, 1100)) };
    const catalog = {
      findCardsByNames: jest.fn(async () => opts.names ?? [ultra131, ultra128, pokeB]),
      getSellableRawUnitsByCardIds: jest.fn(async (ids: string[]) => {
        const m = new Map<string, any[]>();
        for (const id of ids) if (stock[id]) m.set(id, stock[id]);
        return m;
      }),
    };
    const prisma = {
      configSetting: { findUnique: jest.fn(async () => (opts.dial === undefined ? null : { valueJson: opts.dial })) },
    };
    return {
      catalog,
      prisma,
      svc: new DecksMetaService(prisma as unknown as PrismaService, catalog as unknown as CatalogService, {} as DeckMatcherService, PII),
    };
  }

  it('CA-1 Ultra Ball MEG 131 sin stock + 16 de 30C 128 ⇒ availableQty=q, alterna 30C 128 a 1100; card y matchStatus de MEG 131', async () => {
    const { svc } = make();
    const g = await svc.buildGroups([line(ultra131, 4)]);
    const l = g.trainer[0];
    expect(l.availableQty).toBe(4);
    expect(l.alternates![0]).toMatchObject({ setCode: '30C', number: '128', qty: 4, unitPriceMxnCents: 1100 });
    expect(l.unitPriceMxnCents).toBe(1100);
    expect(l.card!.cardId).toBe('u131');
    expect(l.matchStatus).toBe('matched');
    expect(l.units[0]).toMatchObject({ cardId: 'u128', qty: 4 });
    expect(l.alternates!.reduce((n, a) => n + a.qty, 0)).toBe(l.availableQty);
  });

  it('CA-4 Pokémon homónimo ⇒ no se ofrece', async () => {
    const { svc, catalog } = make({ stock: { pB: [U('p1', 500)] } });
    const g = await svc.buildGroups([line(pokeA, 2, 'pokemon')]);
    expect(g.pokemon[0].availableQty).toBe(0);
    expect(g.pokemon[0].alternates).toBeUndefined();
    expect(catalog.findCardsByNames).not.toHaveBeenCalled();
  });

  it('energía básica / sin Special / sin subtipos ⇒ sin equivalentes', async () => {
    const basic = C('eb', 'Fire Energy', 'A', '1', 'Energy', ['Basic']);
    const { svc, catalog } = make();
    await svc.buildGroups([line(basic, 4, 'energy'), line(C('nt', 'Mystery', 'A', '2', 'Trainer', []), 1), line(C('ns', 'Mystery2', 'A', '2', null as any, null), 1)]);
    expect(catalog.findCardsByNames).not.toHaveBeenCalled();
  });

  it('energía especial ⇒ sí equivale', async () => {
    const e1 = C('e1', 'Double Turbo Energy', 'MEG', '1', 'Energy', ['Special']);
    const e2 = C('e2', 'Double Turbo Energy', 'XYZ', '9', 'Energy', ['Special']);
    const { svc } = make({ names: [e1, e2], stock: { e2: [U('z', 300)] } });
    const g = await svc.buildGroups([line(e1, 2, 'energy')]);
    expect(g.energy[0].availableQty).toBe(1);
    expect(g.energy[0].alternates![0].cardId).toBe('e2');
  });

  it('CA-8 línea no casada ⇒ sin alternates', async () => {
    const { svc } = make();
    const g = await svc.buildGroups([{ ...line(ultra131, 2), matchStatus: 'unmatched_set', matchedCard: null }]);
    expect(g.trainer[0].alternates).toBeUndefined();
    expect(g.trainer[0].availableQty).toBe(0);
  });

  it('CA-9 dial false ⇒ comportamiento anterior (0 disponible, ni consulta de nombres)', async () => {
    const { svc, catalog } = make({ dial: false });
    const g = await svc.buildGroups([line(ultra131, 4)]);
    expect(g.trainer[0].availableQty).toBe(0);
    expect(catalog.findCardsByNames).not.toHaveBeenCalled();
  });

  it('dial con error de lectura ⇒ fail-open (true)', async () => {
    const { svc, prisma } = make();
    prisma.configSetting.findUnique.mockRejectedValueOnce(new Error('db'));
    expect((await svc.buildGroups([line(ultra131, 4)])).trainer[0].availableQty).toBe(4);
  });

  it('CA-9 NAME_EQUIV_EXCLUDED con «ultra ball» ⇒ vuelve a «no la tenemos»', async () => {
    (equiv.NAME_EQUIV_EXCLUDED as Set<string>).add('ultra ball');
    try {
      const { svc } = make();
      expect((await svc.buildGroups([line(ultra131, 4)])).trainer[0].availableQty).toBe(0);
    } finally {
      (equiv.NAME_EQUIV_EXCLUDED as Set<string>).delete('ultra ball');
    }
  });

  it('una pieza no se ofrece a dos líneas del mismo deck (exacta de una, alterna de otra)', async () => {
    const stock = { u128: [U('x1', 1100), U('x2', 1100)] };
    const { svc } = make({ stock });
    const g = await svc.buildGroups([line(ultra131, 2), line(ultra128, 2)]);
    const ids = [...g.trainer[0].unitInventoryItemIds, ...g.trainer[1].unitInventoryItemIds];
    expect(new Set(ids).size).toBe(ids.length);
    expect(g.trainer[1].availableQty).toBe(2);
    expect(g.trainer[0].availableQty).toBe(0);
  });

  it('CA-7/10 listado = suma del detalle y UNA lectura de nombres para todos los decks', async () => {
    const { svc, prisma, catalog } = make({ stock: { u128: [U('x1', 1100), U('x2', 1100), U('x3', 1100)] } });
    const mk = (slug: string, q: number) => ({
      slug, name: slug, rank: 1, sharePct: null, trend: null, imageCardId: null,
      currentList: { id: 'l' + slug, fetchedAt: new Date(), coverCard: null, cards: [line(ultra131, q)] },
    });
    (prisma as any).metaDeck = { findMany: jest.fn(async () => [mk('a', 2), mk('b', 4)]) };
    const res = await svc.listPublished();
    expect(res.data.map((d) => d.availableCount)).toEqual([2, 3]);
    expect(res.data[0].fromPriceMxnCents).toBe(2200);
    expect(res.data[1].fromPriceMxnCents).toBe(3300);
    expect(catalog.findCardsByNames).toHaveBeenCalledTimes(1);
    expect(catalog.getSellableRawUnitsByCardIds).toHaveBeenCalledTimes(1);
    expect(prisma.configSetting.findUnique).toHaveBeenCalledTimes(1);
  });
});
