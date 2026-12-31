/** Ce que chaque restaurant choisit d'imprimer en tête et en pied de ticket, et en grand. */
export interface TicketSettings {
  showLogo: boolean;
  showName: boolean;
  showAddress: boolean;
  showPhone: boolean;
  header: string;
  footer: string;
  /** Textes imprimés en grand (double hauteur). */
  largeName: boolean;
  largeContact: boolean;
  largeHeader: boolean;
  largeOrderInfo: boolean;
  largeItems: boolean;
  largeTotal: boolean;
  largeFooter: boolean;
  largePreparation: boolean;
}

/** Rendu des tickets tant que le restaurant n'a rien configuré. */
export const DEFAULT_TICKET_SETTINGS: TicketSettings = {
  showLogo: true,
  showName: true,
  showAddress: true,
  showPhone: true,
  header: '',
  footer: 'Merci de votre visite',
  largeName: false,
  largeContact: false,
  largeHeader: false,
  largeOrderInfo: false,
  largeItems: false,
  largeTotal: false,
  largeFooter: false,
  largePreparation: false,
};

export const TICKET_TEXT_MAX_LENGTH = 500;
export const TICKET_TEXT_MAX_LINES = 10;
