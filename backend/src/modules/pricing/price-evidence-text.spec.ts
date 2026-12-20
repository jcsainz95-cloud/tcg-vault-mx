import { biggestHeading, cutSubject, moneyText, previewSubject, todayCorrected, tomorrowChanges } from './price-evidence-text';

describe('price-evidence-text', () => {
  it('sin tipo de cambio NO sale «MX$0.00»: sale en dólares', () => {
    expect(moneyText(74_940, 0)).toBe('US$749.40');
    expect(moneyText(74_940, Number.NaN)).toBe('US$749.40');
    expect(moneyText(74_940, 20)).toBe('MX$14,988.00');
    expect(moneyText(5, 20)).toBe('MX$1.00');
  });
  it('plurales', () => {
    expect(previewSubject(1)).toBe('Precios: mañana cambia 1 precio');
    expect(previewSubject(3)).toBe('Precios: mañana cambian 3 precios');
    expect(tomorrowChanges(1)).toBe('Mañana cambia 1 precio');
    expect(todayCorrected(1)).toBe('Hoy se corrigió 1 precio');
    expect(todayCorrected(2)).toBe('Hoy se corrigieron 2 precios');
    expect(biggestHeading(1)).toBe('El cambio más grande');
    expect(biggestHeading(10)).toBe('Los 10 cambios más grandes');
    expect(cutSubject(4)).toBe('Precios corregidos: 4');
  });
});
