import { convertQuantity } from './units';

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
