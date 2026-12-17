import { getCollection, type CollectionEntry } from 'astro:content';

export type Jeu = CollectionEntry<'jeux'>['data'];

export interface Emission {
  slug: string;
  nom: string;
  chaine: string;
  jeux: Jeu[]; // du plus récent au plus ancien
  dernier: Jeu;
}

/** Date de référence = date du build (le site est reconstruit chaque jour). */
export const AUJOURDHUI = new Date().toISOString().slice(0, 10);

const cle = (j: Jeu) => j.date_debut ?? j.extrait_le.slice(0, 10);

export async function getJeux(): Promise<Jeu[]> {
  return (await getCollection('jeux')).map((e) => e.data).sort((a, b) => cle(b).localeCompare(cle(a)));
}

export async function getEmissions(): Promise<Emission[]> {
  const parSlug = new Map<string, Jeu[]>();
  for (const j of await getJeux()) parSlug.set(j.emission_slug, [...(parSlug.get(j.emission_slug) ?? []), j]);
  return [...parSlug.entries()]
    .map(([slug, jeux]) => ({ slug, nom: jeux[0].emission, chaine: jeux[0].chaine, jeux, dernier: jeux[0] }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

export type Statut = 'en-cours' | 'a-venir' | 'termine' | 'inconnu';

export function statut(j: Jeu, ref = AUJOURDHUI): Statut {
  if (!j.date_debut) return 'inconnu';
  // Fin inconnue (ex. « jusqu'au soir de la finale ») : en cours dès que le jeu a commencé.
  if (!j.date_fin) return ref < j.date_debut ? 'a-venir' : 'en-cours';
  if (ref < j.date_debut) return 'a-venir';
  if (ref > j.date_fin) return 'termine';
  return 'en-cours';
}

export const LIBELLE_STATUT: Record<Statut, string> = {
  'en-cours': 'En cours',
  'a-venir': 'À venir',
  termine: 'Terminé',
  inconnu: 'Dates inconnues',
};

export const LIBELLE_MODE = { sms: 'SMS', appel: 'Appel', internet: 'Internet', courrier: 'Courrier', autre: 'Autre' } as const;

export const euros = (n: number | null | undefined, decimales = false) =>
  n == null
    ? '—'
    : n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: decimales || n % 1 ? 2 : 0, minimumFractionDigits: decimales || n % 1 ? 2 : 0 });

export const dateFr = (d: string | null | undefined, court = false) =>
  d ? new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', court ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'long', year: 'numeric' }) : '—';

export const valeurLots = (j: Jeu) => {
  const connus = j.lots.filter((l) => l.valeur_eur != null);
  return connus.length ? connus.reduce((s, l) => s + (l.valeur_eur ?? 0) * (l.quantite ?? 1), 0) : null;
};

export const lotsVariables = (j: Jeu) => j.lots.some((l) => l.valeur_eur == null);

export const coutParticipation = (j: Jeu) => {
  const couts = j.modes_participation.map((m) => m.cout_eur).filter((c): c is number => c != null && c > 0);
  return couts.length ? Math.min(...couts) : null;
};

export const plusGrosLot = (j: Jeu) => j.lots.reduce<number | null>((max, l) => (l.valeur_eur != null && (max == null || l.valeur_eur > max) ? l.valeur_eur : max), null);

export function statsEmission(e: Emission) {
  const valeurs = e.jeux.map(valeurLots).filter((v): v is number => v != null);
  const lots = e.jeux.flatMap((j) => j.lots.filter((l) => l.valeur_eur != null).flatMap((l) => Array(l.quantite ?? 1).fill(l.valeur_eur as number)));
  return {
    sessions: e.jeux.length,
    totalDistribue: valeurs.reduce((a, b) => a + b, 0),
    valeurMoyenneSession: valeurs.length ? valeurs.reduce((a, b) => a + b, 0) / valeurs.length : null,
    lotMedian: lots.length ? [...lots].sort((a, b) => a - b)[Math.floor(lots.length / 2)] : null,
    plusGrosLot: lots.length ? Math.max(...lots) : null,
    gagnants: e.jeux.reduce((s, j) => s + (j.nombre_gagnants ?? 0), 0),
  };
}

/** Données minimales envoyées au navigateur (suivi, calculateur). */
export const resumeEmission = (e: Emission) => ({
  slug: e.slug,
  nom: e.nom,
  chaine: e.chaine,
  cout: coutParticipation(e.dernier),
  delaiJours: e.dernier.remboursement.delai_jours,
  adresse: e.dernier.remboursement.adresse,
});
