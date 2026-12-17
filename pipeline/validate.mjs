#!/usr/bin/env node
/**
 * Étape 3 – Tri automatique
 * Chaque session extraite (pipeline/out/) est soit :
 *   - PUBLIÉE directement dans src/data/jeux/ si elle passe tous les contrôles ;
 *   - mise en RELECTURE (pipeline/review/) avec la liste des raisons ;
 *   - IGNORÉE si elle est identique à ce qui est déjà publié.
 * Une session déjà relue par un humain n'est jamais écrasée automatiquement.
 */
import { readdir, rm, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'astro/zod';
import { jeuSchema } from '../src/schema.mjs';
import { CONFIG } from './config.mjs';
import { OUT, REVIEW, DATA, lireJson, ecrireJson, rapport, memeContenu } from './lib.mjs';

const schema = jeuSchema(z);
const JOUR = 86_400_000;

export function controler(jeu, { doutes = [], emissionsConnues = new Set(), existant = null, aujourdHui = new Date() } = {}) {
  const raisons = [];
  const res = schema.safeParse(jeu);
  if (!res.success) {
    raisons.push('Format invalide : ' + res.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join(' ; '));
    return raisons;
  }
  for (const d of doutes) raisons.push(`Doute signalé à la lecture : ${d}`);

  for (const [champ, score] of Object.entries(jeu.confiance)) {
    if (score < CONFIG.seuilConfiance) raisons.push(`Confiance faible (${score}) sur « ${champ} »`);
  }

  const t0 = aujourdHui.getTime();
  for (const champ of ['date_debut', 'date_fin']) {
    const d = jeu[champ];
    if (!d) raisons.push(`« ${champ} » absente`);
    else if (Number.isNaN(Date.parse(d))) raisons.push(`« ${champ} » n'est pas une date réelle`);
    else if (Math.abs(Date.parse(d) - t0) > CONFIG.ecartMaxAnnees * 366 * JOUR) raisons.push(`« ${champ} » (${d}) trop éloignée d'aujourd'hui`);
  }
  if (jeu.date_debut && jeu.date_fin) {
    const duree = (Date.parse(jeu.date_fin) - Date.parse(jeu.date_debut)) / JOUR;
    if (duree < 0) raisons.push('La date de fin précède la date de début');
    if (duree > CONFIG.dureeMaxSessionJours) raisons.push(`Session anormalement longue (${Math.round(duree)} jours)`);
  }

  if (!jeu.modes_participation.length) raisons.push('Aucun mode de participation');
  for (const m of jeu.modes_participation) {
    if (m.cout_eur != null && (m.cout_eur < 0 || m.cout_eur > CONFIG.coutMaxParticipation)) raisons.push(`Coût de participation invraisemblable (${m.cout_eur} €)`);
  }

  if (!jeu.lots.length) raisons.push('Aucun lot');
  for (const l of jeu.lots) {
    if (l.valeur_eur != null && (l.valeur_eur < 0 || l.valeur_eur > CONFIG.valeurMaxLot)) raisons.push(`Valeur de lot invraisemblable (${l.valeur_eur} €)`);
  }

  if (jeu.remboursement.possible === true && !jeu.remboursement.adresse) raisons.push('Remboursement prévu mais adresse absente');
  if (jeu.remboursement.possible == null) raisons.push('Remboursement non déterminé');

  if (CONFIG.nouvelleEmissionEnRelecture && !emissionsConnues.has(jeu.emission_slug)) {
    raisons.push(`Nouvelle émission (« ${jeu.emission} ») : première fiche à valider`);
  }
  if (existant?.verification === 'humaine' && !memeContenu(existant, jeu)) {
    raisons.push('Modifie une session déjà relue par un humain');
  }
  return raisons;
}

async function main() {
  let fichiers = [];
  try {
    fichiers = (await readdir(OUT)).filter((f) => f.endsWith('.json'));
  } catch {
    /* rien */
  }
  await rm(REVIEW, { recursive: true, force: true });
  await mkdir(REVIEW, { recursive: true });

  const publies = await readdir(DATA).catch(() => []);
  const emissionsConnues = new Set(publies.map((f) => f.split('--')[0]));
  const publiees = [];
  const relecture = [];
  let ignorees = 0;

  for (const f of fichiers) {
    const { jeu, doutes } = await lireJson(path.join(OUT, f));
    const existant = await lireJson(path.join(DATA, f), null);

    if (existant && memeContenu(existant, jeu)) {
      ignorees++;
      continue;
    }
    const raisons = controler(jeu, { doutes, emissionsConnues, existant });
    if (raisons.length) {
      await ecrireJson(path.join(REVIEW, f), { jeu, raisons, remplace: Boolean(existant) });
      relecture.push({ fichier: f, raisons });
      console.log(`  ⚠ relecture : ${f}`);
    } else {
      await ecrireJson(path.join(DATA, f), jeu);
      publiees.push(f);
      console.log(`  ✓ publiée : ${f}`);
    }
  }

  await rapport({ tri: { publiees, relecture, ignorees } });
  console.log(`\n${publiees.length} publiée(s), ${relecture.length} en relecture, ${ignorees} inchangée(s).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
