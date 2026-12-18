#!/usr/bin/env node
/**
 * Étape 6 – Veille des règlements (sans appel à l'API, donc gratuite)
 * Écrit veille.md quand il faut aller vérifier une page de règlements à la main :
 *   1. « fin de jeu » : le dernier jeu connu d'une émission se termine dans 15, 7 ou 1 jour(s),
 *      ou s'est terminé il y a 7 jours, sans jeu suivant connu → un nouveau règlement est probable ;
 *   2. rappel mensuel (le 1er du mois) pour les chaînes que le robot ne peut pas lire (M6).
 * Le workflow en fait une issue GitHub « Veille des règlements » (GitHub vous l'envoie par e-mail).
 * Les alertes ne tombent que certains jours précis, pour ne pas recevoir un e-mail chaque nuit.
 */
import { readdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { DATA, RACINE, lireJson, pageReglements } from './lib.mjs';

/** Chaînes dont le robot ne peut pas lire la page (blocage des robots) : rappel mensuel. */
const CHAINES_MANUELLES = ['M6'];
/** Jours (avant la fin du dernier jeu connu) où l'alerte « fin de jeu » est envoyée. Négatif = après. */
const JOURS_ALERTE = [15, 7, 1, -7];

const JOUR = 86_400_000;
const jourUTC = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
const fr = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(/^1 /, '1er ');

export async function veille(aujourdHui = new Date()) {
  const auj = jourUTC(aujourdHui);
  const fichiers = (await readdir(DATA)).filter((f) => f.endsWith('.json'));
  const emissions = new Map();
  for (const f of fichiers) {
    const j = await lireJson(path.join(DATA, f));
    if (!j?.emission_slug) continue;
    if (!emissions.has(j.emission_slug)) emissions.set(j.emission_slug, { nom: j.emission, chaine: j.chaine, jeux: [] });
    emissions.get(j.emission_slug).jeux.push(j);
  }

  const finDeJeu = [];
  for (const [slug, e] of emissions) {
    // Un jeu commencé sans date de fin connue est considéré comme toujours en cours : pas d'alerte.
    const ouvert = e.jeux.some((j) => j.date_debut && !j.date_fin && Date.parse(j.date_debut) <= auj);
    const fins = e.jeux.map((j) => j.date_fin).filter(Boolean).sort();
    if (ouvert || !fins.length) continue;
    const derniere = fins.at(-1);
    const reste = Math.round((Date.parse(derniere) - auj) / JOUR);
    if (!JOURS_ALERTE.includes(reste)) continue;
    const quand = reste > 0 ? `se termine le ${fr(derniere)} (dans ${reste} jour${reste > 1 ? 's' : ''})` : `s'est terminé le ${fr(derniere)}`;
    finDeJeu.push({ slug, ...e, quand });
  }

  const lignes = [];
  if (finDeJeu.length) {
    lignes.push('## Jeux qui se terminent sans suite connue', '');
    lignes.push("Un nouveau règlement est probablement publié (ou va l'être). Vérifiez la page de la chaîne :", '');
    for (const e of finDeJeu) {
      const page = pageReglements(e.chaine);
      lignes.push(`- **${e.nom}** (${e.chaine}) : le dernier jeu connu ${e.quand}.${page ? ` [Page des règlements](${page})` : ''}`);
    }
    lignes.push('');
  }

  if (aujourdHui.getUTCDate() === 1) {
    for (const chaine of CHAINES_MANUELLES) {
      const liste = [...emissions.values()].filter((e) => e.chaine === chaine);
      lignes.push(`## Rappel mensuel : règlements ${chaine}`, '');
      lignes.push(`Le robot ne peut pas lire la page ${chaine} (elle bloque les robots). Comparez-la avec les fiches du site : [page des règlements ${chaine}](${pageReglements(chaine)}).`, '');
      lignes.push('Fiches actuelles :', '');
      for (const e of liste) {
        const fins = e.jeux.map((j) => j.date_fin).filter(Boolean).sort();
        lignes.push(`- ${e.nom} : ${fins.length ? `dernier jeu connu jusqu'au ${fr(fins.at(-1))}` : 'dates non précisées'}`);
      }
      lignes.push('');
    }
  }

  if (lignes.length) {
    lignes.push('## Que faire', '');
    lignes.push("- **Nouveau règlement trouvé** : enregistrez le PDF dans `pipeline/a-lire/` puis Push (le robot le lira la nuit suivante), ou ajoutez son adresse dans `pipeline/sources.json` (type `pdf`).");
    lignes.push('- **Rien de nouveau** : fermez simplement cette issue.');
  }
  return lignes;
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  const sortie = path.join(RACINE, 'veille.md');
  await rm(sortie, { force: true });
  const date = process.env.VEILLE_DATE ? new Date(process.env.VEILLE_DATE + 'T12:00:00Z') : new Date();
  const lignes = await veille(date);
  if (lignes.length) {
    await writeFile(sortie, [`Veille du ${date.toISOString().slice(0, 10)}.`, '', ...lignes].join('\n'));
    console.log('Veille : points à vérifier → veille.md');
  } else console.log('Veille : rien à signaler aujourd’hui.');
}
