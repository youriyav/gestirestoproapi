import { convertQuantity, formatStockQuantity, roundQuantity, toStockQuantity, wholeMeasures } from './units';

describe('convertQuantity', () => {
  it('convertit dans la même famille', () => {
    expect(convertQuantity(150, 'g', 'kg')).toBeCloseTo(0.15);
    expect(convertQuantity(2, 'cl', 'L')).toBeCloseTo(0.02);
    expect(convertQuantity(1, 'Litre', 'ml')).toBe(1000);
  });

  it('accepte la même unité libre et refuse les familles différentes', () => {
    expect(convertQuantity(2, 'Pièce', 'pièce')).toBe(2);
    expect(convertQuantity(1, 'g', 'L')).toBeNull();
    expect(convertQuantity(1, 'g', 'sachet')).toBeNull();
  });
});

describe('formatStockQuantity avec une mesure de détail', () => {
  const whisky = { unit: 'bouteille', containerVolumeCl: 70, servingMeasure: { name: 'Shot', perBottle: 18 } };

  it('compte tout le stock en mesures', () => {
    expect(formatStockQuantity(1, whisky)).toBe('18 Shot');
    expect(formatStockQuantity(2, whisky)).toBe('36 Shot');
    expect(formatStockQuantity(0.944444, whisky)).toBe('17 Shot');
  });

  it('18 ventes d\'un shot vident la bouteille', () => {
    let quantity = 1;
    for (let i = 0; i < 18; i++) quantity = roundQuantity(quantity - roundQuantity(1 / 18));
    expect(formatStockQuantity(quantity, whisky)).toBe('0 Shot');
  });

  it('reste en bouteilles + cl sans mesure', () => {
    expect(formatStockQuantity(1 + 45 / 70, { unit: 'bouteille', containerVolumeCl: 70 })).toBe('1 bt + 45 cl');
  });
});

describe('wholeMeasures', () => {
  it('reconnaît une dose arrondie à 2 décimales', () => {
    expect(wholeMeasures(3.89, 70, 18)).toBe(1);
    expect(wholeMeasures(7.78, 70, 18)).toBe(2);
  });

  it('laisse une autre dose en cl', () => {
    expect(wholeMeasures(4, 70, 18)).toBeNull();
  });
});

describe('toStockQuantity en mesure du produit', () => {
  const bottle = { unit: 'unité', containerVolumeCl: 75, servingMeasure: { volumeCl: 4 } };

  it('compte selon le nombre de mesures par bouteille', () => {
    expect(toStockQuantity(2, 'mesure', { ...bottle, servingsPerBottle: 18 })).toBeCloseTo(2 / 18, 6);
  });

  it('à défaut, selon le volume de la mesure', () => {
    expect(toStockQuantity(2, 'mesure', bottle)).toBeCloseTo(8 / 75, 6);
  });

  it('ne convertit plus sans mesure', () => {
    expect(toStockQuantity(2, 'mesure', { ...bottle, servingMeasure: null })).toBeNull();
  });
});
