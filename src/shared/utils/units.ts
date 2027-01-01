/** Unités convertibles : famille + facteur vers l'unité de base de la famille (g ou ml). */
const UNITS: Record<string, { family: 'mass' | 'volume'; factor: number }> = {
  kg: { family: 'mass', factor: 1000 },
  kilo: { family: 'mass', factor: 1000 },
  kilos: { family: 'mass', factor: 1000 },
  kilogramme: { family: 'mass', factor: 1000 },
  kilogrammes: { family: 'mass', factor: 1000 },
  g: { family: 'mass', factor: 1 },
  gr: { family: 'mass', factor: 1 },
  gramme: { family: 'mass', factor: 1 },
  grammes: { family: 'mass', factor: 1 },
  l: { family: 'volume', factor: 1000 },
  litre: { family: 'volume', factor: 1000 },
  litres: { family: 'volume', factor: 1000 },
  cl: { family: 'volume', factor: 10 },
  ml: { family: 'volume', factor: 1 },
};

/** Précision des quantités de stock (numeric(14,6)). */
export const roundQuantity = (value: number): number => Math.round(value * 1e6) / 1e6;

/**
 * Convertit `quantity` de l'unité `from` vers l'unité `to`, ou null si elles ne
 * sont pas compatibles. Deux libellés identiques (« pièce ») sont toujours compatibles.
 */
export function convertQuantity(quantity: number, from: string, to: string): number | null {
  const a = from.trim().toLowerCase();
  const b = to.trim().toLowerCase();
  if (a === b) return quantity;
  const source = UNITS[a];
  const target = UNITS[b];
  if (!source || !target || source.family !== target.family) return null;
  return (quantity * source.factor) / target.factor;
}

/** Un produit à contenance (bouteille) est compté en bouteilles, avec décimales. */
export interface StockUnitInfo {
  unit: string;
  containerVolumeCl?: number | null;
}

/**
 * Convertit une quantité saisie (recette) dans l'unité de comptage du produit :
 * « 4 cl » d'une bouteille de 70 cl vaut 0,057143 bouteille. Null si incompatible.
 */
export function toStockQuantity(quantity: number, unit: string, stock: StockUnitInfo): number | null {
  if (stock.containerVolumeCl) {
    const cl = convertQuantity(quantity, unit, 'cl');
    if (cl !== null) return roundQuantity(cl / stock.containerVolumeCl);
  }
  return convertQuantity(quantity, unit, stock.unit);
}

/** Écart en deçà duquel deux quantités sont égales : 0,5 cl pour une bouteille (arrondis des doses). */
export function quantityTolerance(stock: StockUnitInfo): number {
  return stock.containerVolumeCl ? 0.5 / stock.containerVolumeCl : 1e-5;
}

/** « 3 bt + 45 cl » pour un produit à contenance, « 2.5 kg » sinon. */
export function formatStockQuantity(quantity: number, stock: StockUnitInfo): string {
  const volume = stock.containerVolumeCl;
  if (!volume) return `${quantity} ${stock.unit}`;
  const totalCl = Math.round(Math.abs(quantity) * volume * 10) / 10;
  const bottles = Math.floor(totalCl / volume);
  const rest = Math.round((totalCl - bottles * volume) * 10) / 10;
  const sign = quantity < 0 && totalCl > 0 ? '-' : '';
  if (rest === 0) return `${sign}${bottles} bt`;
  return bottles === 0 ? `${sign}${rest} cl` : `${sign}${bottles} bt + ${rest} cl`;
}
