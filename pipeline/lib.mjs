import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PIPELINE = path.dirname(fileURLToPath(import.meta.url));
export const RACINE = path.join(PIPELINE, '..');
export const INBOX = path.join(PIPELINE, 'inbox'); // PDF à lire (non versionné)
export const DEPOT = path.join(PIPELINE, 'a-lire'); // PDF déposés à la main (versionné, vidé par le robot)
export const OUT = path.join(PIPELINE, 'out'); // sessions extraites, pas encore triées (non versionné)
export const REVIEW = path.join(PIPELINE, 'review'); // sessions à relire (non versionné)
export const DATA = path.join(RACINE, 'src', 'data', 'jeux'); // données publiées
export const RAPPORT = path.join(PIPELINE, 'rapport.json'); // compte rendu du passage (non versionné)

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const slugify = (s) =>
  (s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'inconnu';

export const nomFichier = (j) => `${j.emission_slug}--${j.date_debut ?? 'sans-date-' + j.source_hash.slice(0, 8)}.json`;

export async function lireJson(fichier, defaut) {
  try {
    return JSON.parse(await readFile(fichier, 'utf8'));
  } catch {
    return defaut;
  }
}

export async function ecrireJson(fichier, data) {
  await mkdir(path.dirname(fichier), { recursive: true });
  await writeFile(fichier, JSON.stringify(data, null, 2) + '\n');
}

/** Ajoute des lignes au rapport du passage (lu par les étapes suivantes et pour les alertes). */
export async function rapport(partiel) {
  const r = await lireJson(RAPPORT, { collecte: { erreurs: [], nouveaux: 0 }, extraction: { echecs: [], sessions: 0 }, tri: { publiees: [], relecture: [], ignorees: 0 } });
  for (const [cle, val] of Object.entries(partiel)) r[cle] = { ...r[cle], ...val };
  await ecrireJson(RAPPORT, r);
  return r;
}

/** Comparaison de deux sessions sans tenir compte des champs techniques. */
export function memeContenu(a, b) {
  const net = ({ extrait_le, source_hash, confiance, verification, alertes, ...reste }) => reste;
  return JSON.stringify(net(a)) === JSON.stringify(net(b));
}

/** Page officielle des règlements d'une chaîne (lien « source » des PDF déposés à la main). */
export function pageReglements(chaine) {
  const c = (chaine || '').toLowerCase();
  if (/\bm6\b|w9|6ter|gulli|paris premi/.test(c)) return 'https://etvous.m6.fr/jeux-concours-antenne-reglements';
  if (/tf1|tmc|tfx|lci/.test(c)) return 'https://www.tf1.fr/tf1/gagnants-reglements-remboursement-des-jeux-tv/news';
  if (/france|culturebox/.test(c)) return 'https://www.francetelevisions.fr/et-vous/jeux/jeux-concours-tv';
  return null;
}
