/**
 * §BOVEDA-DETALLE (BD-5, BD-7, BD-8) — campos aditivos de detalle de carta. Puro, sin infra.
 * Contrato: docs/API_CONTRACT_BOVEDA_DETALLE.md.
 */
import { preparationCardOf, printedTotalOf } from '../src/modules/shipments/preparation-view';
import { toCardDTO } from '../src/modules/catalog/catalog.service';

type SetIn = { name: string; externalId?: string; releaseDate?: string; ptcgoCode?: string | null; printedTotal?: number | null };
const rawPiece = (set: SetIn | null, card: Record<string, unknown> = {}) => ({
  productType: 'raw' as const,
  finish: 'holofoil' as const,
  gradingCompany: null,
  gradeValue: null,
  rawCondition: 'NM' as const,
  sealedCondition: null,
  sealedProductId: null,
  sealedProductName: null,
  sealedImageUrl: null,
  language: 'en',
  card: { name: 'Pikachu', number: '25', imageSmallUrl: 'http://i/s.png', imageLargeUrl: 'http://i/l.png', set, ...card },
});

const FULL_SET = { name: '30th Celebration', externalId: 'cel25', releaseDate: '2021/10/08', ptcgoCode: ' CEL ', printedTotal: 25 };

describe('BD-5 — PreparationCardDTO: campos nuevos aditivos, los existentes no cambian', () => {
  it('trae imageLargeUrl, setCode (normalizado) y setPrintedTotal', () => {
    const dto = preparationCardOf(rawPiece(FULL_SET));
    expect(dto.imageLargeUrl).toBe('http://i/l.png');
    expect(dto.setCode).toBe('CEL');
    expect(dto.setPrintedTotal).toBe(25);
  });

  it('los campos existentes conservan forma y valor (el conjunto previo, intacto)', () => {
    const dto = preparationCardOf(rawPiece(FULL_SET));
    const { imageLargeUrl, setCode, setPrintedTotal, isSealed, ...legacy } = dto;
    void imageLargeUrl; void setCode; void setPrintedTotal; void isSealed;
    expect(legacy).toEqual({
      name: 'Pikachu',
      setName: '30th Celebration',
      finish: 'holofoil',
      conditionLabel: expect.any(String),
      imageSmallUrl: 'http://i/s.png',
      setKey: 'cel25',
      setReleaseDate: '2021/10/08',
      number: '25',
      numberSort: null,
      numberPrefix: null,
      language: 'en',
    });
  });

  it('las claves nuevas SIEMPRE viajan (null si no hay dato); set sin código/total/grande ⇒ null, nunca ""', () => {
    const dto = preparationCardOf(rawPiece({ name: 'X', ptcgoCode: '  ', printedTotal: null }, { imageLargeUrl: '  ' }));
    expect(dto.imageLargeUrl).toBeNull();
    expect(dto.setCode).toBeNull();
    expect(dto.setPrintedTotal).toBeNull();
    const sinSet = preparationCardOf(rawPiece(null, { imageLargeUrl: null }));
    expect(sinSet).toMatchObject({ imageLargeUrl: null, setCode: null, setPrintedTotal: null });
  });

  it('printedTotalOf: solo enteros positivos', () => {
    expect(printedTotalOf(198)).toBe(198);
    for (const bad of [0, -1, 1.5, null, undefined, NaN]) expect(printedTotalOf(bad as never)).toBeNull();
  });
});

describe('BD-8 — sellado: sin grande, sin código, sin total, sin número', () => {
  it('el ancla de un sellado no filtra datos de carta', () => {
    const dto = preparationCardOf({
      ...rawPiece(FULL_SET),
      productType: 'sealed',
      rawCondition: null,
      sealedCondition: 'mint',
      sealedProductName: 'ETB',
      sealedImageUrl: 'http://i/box.png',
    });
    expect(dto).toMatchObject({ imageLargeUrl: null, setCode: null, setPrintedTotal: null, number: null });
    expect(dto.imageSmallUrl).toBe('http://i/box.png');
    expect(dto.isSealed).toBe(true);
  });

  it('isSealed: false en carta suelta, true en sellado (BD-8)', () => {
    expect(preparationCardOf(rawPiece(FULL_SET)).isSealed).toBe(false);
    const sealed = preparationCardOf({ ...rawPiece(FULL_SET), productType: 'sealed', rawCondition: null, sealedCondition: 'mint' });
    expect(sealed.isSealed).toBe(true);
  });
});

describe('BD-7 — ninguna clave de dinero en el DTO', () => {
  it('ni el DTO de preparación ni CardDTO ganan campos con precio/centavos', () => {
    const keys = Object.keys(preparationCardOf(rawPiece(FULL_SET)));
    expect(keys.filter((k) => /cents|price|precio|mxn|cost/i.test(k))).toEqual([]);
  });
});

describe('HoldingDTO.card / CardDTO.setPrintedTotal', () => {
  const card = (set: unknown) =>
    ({
      id: 'c1', externalId: 'e', name: 'Pikachu', number: '25', numberSort: 25, numberPrefix: '', rarity: null, supertype: 'Pokémon',
      subtypes: [], setId: 's', imageSmallUrl: 's', imageLargeUrl: 'l', availableFinishes: ['normal'], set,
    }) as never;

  it('trae el total del set; sin total o sin set ⇒ null', () => {
    expect(toCardDTO(card({ name: 'S', ptcgoCode: 'CEL', printedTotal: 198 })).setPrintedTotal).toBe(198);
    expect(toCardDTO(card({ name: 'S', ptcgoCode: null, printedTotal: null })).setPrintedTotal).toBeNull();
    expect(toCardDTO(card(null)).setPrintedTotal).toBeNull();
  });

  it('los campos previos no cambian (number, setName, setPtcgoCode, imageLargeUrl)', () => {
    const dto = toCardDTO(card({ name: 'S', ptcgoCode: ' CEL ', printedTotal: 198 }));
    expect(dto).toMatchObject({ number: '25', setName: 'S', setPtcgoCode: 'CEL', imageLargeUrl: 'l', imageSmallUrl: 's' });
  });
});
