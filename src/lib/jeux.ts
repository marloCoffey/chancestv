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
  d
    ? new Date(d + 'T12:00:00Z')
        .toLocaleDateString('fr-FR', court ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'long', year: 'numeric' })
        .replace(/^1 /, '1er ')
    : '—';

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

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const sansAccent = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Toutes les dates citées dans un texte (« 20 décembre 2026 », « 20/12/2026 », « 20/12/26 »), au format AAAA-MM-JJ. */
export function datesDansTexte(t: string): string[] {
  const res: string[] = [];
  for (const a of t.matchAll(/(\d{1,2})(?:er)?\s+(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)\s+(\d{4})/gi)) {
    const m = MOIS.findIndex((x) => sansAccent(x) === sansAccent(a[2]));
    if (m >= 0) res.push(`${a[3]}-${String(m + 1).padStart(2, '0')}-${a[1].padStart(2, '0')}`);
  }
  for (const b of t.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/g)) {
    if (Number(b[2]) >= 1 && Number(b[2]) <= 12) res.push(`${b[3].length === 2 ? '20' + b[3] : b[3]}-${b[2].padStart(2, '0')}-${b[1].padStart(2, '0')}`);
  }
  return [...new Set(res)].filter((d) => !Number.isNaN(Date.parse(d)));
}

export interface Tirage {
  date: string;
  /** reglement = date fournie ; texte = date citée dans le lot ou les infos ; fin = fin des participations (date exacte inconnue) */
  precision: 'reglement' | 'texte' | 'fin';
  lots: Jeu['lots'];
  jeu: Jeu;
}

/** Retire une date ou un jour placé en tête d'un lot (« 13/12/2026 : », « Samedi 12 décembre : », « Tirage du … : »). */
export const lotSansDate = (t: string) =>
  t.replace(/^\s*(?:tirage\s+du\s+)?(?:(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+)?[^:]{0,25}\d[^:]{0,20}:\s*/i, '').trim() || t;

/**
 * Tirages au sort d'une session, déduits du règlement :
 * - un lot qui cite sa date (« 13/12/2026 : … ») donne un tirage à cette date ;
 * - sinon la date de tirage du règlement, ou une date citée à côté du mot « tirage » ;
 * - à défaut, la fin de la session (les tirages ont lieu en général à la clôture des participations).
 */
export function tiragesSession(j: Jeu): Tirage[] {
  const parDate = new Map<string, Tirage>();
  const ajouter = (date: string, precision: Tirage['precision'], lot?: Jeu['lots'][number]) => {
    if (j.date_debut && date < j.date_debut) return;
    const t = parDate.get(date) ?? { date, precision, lots: [], jeu: j };
    if (lot) t.lots.push(lot);
    parDate.set(date, t);
  };
  const lotsSansDate: Jeu['lots'] = [];
  for (const l of j.lots) {
    const ds = datesDansTexte(l.description);
    if (ds.length) ds.forEach((d) => ajouter(d, 'texte', l));
    else lotsSansDate.push(l);
  }
  if (!parDate.size) {
    let d: string | null = j.date_tirage ?? null;
    let precision: Tirage['precision'] = 'reglement';
    if (!d) {
      for (const t of [...j.alertes, j.titre]) {
        if (!/tirage|tir[ée] au sort/i.test(t)) continue;
        const ds = datesDansTexte(t).filter((x) => !j.date_debut || x >= j.date_debut);
        if (ds.length) { d = ds.sort().at(-1)!; precision = 'texte'; break; }
      }
    }
    if (!d && j.date_fin) { d = j.date_fin; precision = 'fin'; }
    if (d) { ajouter(d, precision); parDate.get(d)!.lots.push(...lotsSansDate); }
  }
  return [...parDate.values()];
}

/** Lot principal d'une liste de lots, pour les titres (voiture ou bien nommé en priorité, sinon la plus grosse valeur). */
export function lotPrincipal(lots: Jeu['lots']): string | null {
  if (!lots.length) return null;
  const voiture = lots.find((l) => /voiture|v[ée]hicule|ford|renault|peugeot|tesla|range rover|mustang|citro[eë]n|toyota|suzuki/i.test(l.description));
  const l = voiture ?? [...lots].sort((a, b) => (b.valeur_eur ?? -1) - (a.valeur_eur ?? -1))[0];
  return lotSansDate(l.description).replace(/\s*\(.*?\)\s*/g, ' ').replace(/^1\s+(?=\D)/, '').split(/[,;]/)[0].trim();
}
