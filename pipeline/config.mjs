/**
 * Réglages du pipeline. Tout ce qui décide "publier seul" ou "demander une relecture" est ici.
 */
export const CONFIG = {
  // Modèle utilisé pour lire les règlements (surchargé par la variable ANTHROPIC_MODEL)
  modele: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',

  // Publication automatique seulement si TOUS les champs ont au moins cette confiance
  seuilConfiance: 0.85,

  // Bornes de vraisemblance : au-delà, la session part en relecture
  coutMaxParticipation: 5, // €
  valeurMaxLot: 5_000_000, // €
  ecartMaxAnnees: 2, // une date à plus de 2 ans d'aujourd'hui est suspecte
  dureeMaxSessionJours: 400,

  // Une émission jamais vue part en relecture (évite qu'une page parasite crée une fiche)
  nouvelleEmissionEnRelecture: true,

  // Collecte
  userAgent: 'ChancesTVBot/1.0 (+https://www.chancestv.fr/a-propos/)',
  delaiEntreRequetesMs: 2000,
  maxPdfParSource: 60,
  maxPagesIndex: 10, // sources « index » : nombre maximal de pages de liste suivies
  maxSousPagesParSource: 80, // sources de type « index » : nombre maximal de pages de jeu lues
  tailleMaxPdfOctets: 20 * 1024 * 1024,
};
