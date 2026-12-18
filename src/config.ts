/** Réglages du site : à compléter avant la mise en ligne. */
export const SITE = {
  nom: 'ChancesTV',
  slogan: 'Vos chances, vos dépenses, vos droits.',
  // Adresse qui reçoit les signalements d'erreur et les demandes de contact
  email: 'contact@chancestv.fr',
  // Éditeur (mentions légales, obligatoire)
  editeur: {
    nom: 'Marvin Tayale (EI, nom commercial Coffeygeek)',
    statut: 'Entrepreneur individuel – SIRET 977 592 989 00015',
    adresse: '110 rue Mohammed V, 59250, Halluin',
  },
};

/**
 * Publicité Google AdSense.
 * Laisser `client` vide tant que le site n'est pas validé par AdSense ET qu'une CMP
 * certifiée Google (bandeau de consentement IAB TCF v2.2) n'est pas installée :
 * dans ce cas, aucun script publicitaire n'est chargé.
 */
export const PUB = {
  client: '', // ex. 'ca-pub-0000000000000000'
  emplacements: {
    haut: '', // ID de bloc d'annonce
    bas: '',
  },
};
