/**
 * Sign convention (quantity is always stored positive on StockMovement,
 * the sign is implied by type): VENTE/PERTE subtract from quantityOnHand,
 * RECEPTION/AJUSTEMENT/RETOUR add to it, ATTRIBUTION subtracts. A downward correction (physical count
 * lower than the system thinks) is recorded as PERTE, not AJUSTEMENT —
 * AJUSTEMENT is reserved for "found more than the system thinks".
 */
export enum StockMovementType {
  VENTE = 'vente',
  RECEPTION = 'reception',
  PERTE = 'perte',
  AJUSTEMENT = 'ajustement',
  // Dotation d'un caissier : ATTRIBUTION sort du stock central (comme PERTE),
  // RETOUR y remet ce que le caissier rend (comme RECEPTION).
  ATTRIBUTION = 'attribution',
  RETOUR = 'retour',
}
