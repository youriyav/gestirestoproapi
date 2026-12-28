/** Ce que chaque restaurant choisit d'imprimer en tête et en pied de ticket. */
export interface TicketSettings {
  showLogo: boolean;
  showName: boolean;
  showAddress: boolean;
  showPhone: boolean;
  header: string;
  footer: string;
}

/** Rendu des tickets tant que le restaurant n'a rien configuré. */
export const DEFAULT_TICKET_SETTINGS: TicketSettings = {
  showLogo: true,
  showName: true,
  showAddress: true,
  showPhone: true,
  header: '',
  footer: 'Merci de votre visite',
};

export const TICKET_TEXT_MAX_LENGTH = 500;
export const TICKET_TEXT_MAX_LINES = 10;
