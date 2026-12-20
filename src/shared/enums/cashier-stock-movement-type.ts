/**
 * Mouvements d'une dotation de caissier (quantité toujours positive, le sens
 * vient du type) : ATTRIBUTION ajoute à la dotation (et retire du stock
 * central), RETOUR retire de la dotation (et remet au stock central), VENTE
 * retire de la dotation du vendeur sans toucher au stock central.
 */
export enum CashierStockMovementType {
  ATTRIBUTION = 'attribution',
  RETOUR = 'retour',
  VENTE = 'vente',
  // Produit ajouté à une table (retire) / retiré de la table ou table vidée (remet).
  COMMANDE = 'commande',
  ANNULATION = 'annulation',
}
