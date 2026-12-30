/** MKTP-S3 (API_CONTRACT §MKT.G «Dato personal en `utm_content`»): el helper único de `(oculto)`. */
import { maskUtmContent } from '../src/modules/marketing/marketing-utm-content';

describe('maskUtmContent', () => {
  it.each([
    '5512345678',
    '55-1234-5678',
    '55.1234_5678',
    '55 1234 5678',
    '5215512345678',
    '12345678901234',
    'wa-5512345678-promo',
    'gomc900101hdfrrl09',
    'GOMC900101HDFRRL09',
    'gomc-900101-hdfrrl09',
  ])('teléfono o CURP «%s» ⇒ (oculto)', (v) => {
    expect(maskUtmContent(v)).toBe('(oculto)');
  });

  it.each(['prueba', 'promo-20261230', '120210000000000123', '120210000000000', '123456789', 'gomc900101', 'mensaje directo'])(
    '«%s» queda intacto',
    (v) => {
      expect(maskUtmContent(v)).toBe(v);
    },
  );

  it('null sigue siendo null', () => {
    expect(maskUtmContent(null)).toBeNull();
  });
});
