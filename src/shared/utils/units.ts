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
