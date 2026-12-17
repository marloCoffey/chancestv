#!/usr/bin/env node
/**
 * Étape 5 – Alerte
 * Écrit alert.md si le passage a rencontré des problèmes de collecte ou d'extraction.
 * Le workflow en fait une issue GitHub (GitHub vous l'envoie par e-mail).
 */
import { writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { RAPPORT, RACINE, lireJson } from './lib.mjs';

const r = await lireJson(RAPPORT, null);
const sortie = path.join(RACINE, 'alert.md');
await rm(sortie, { force: true });

const problemes = [...(r?.collecte?.erreurs ?? []), ...(r?.extraction?.echecs ?? []).map((e) => `Extraction : ${e}`)];
if (r && problemes.length) {
  const l = [
    `Passage du ${new Date().toISOString().slice(0, 10)}.`,
    '',
    ...problemes.map((p) => `- ${p}`),
    '',
    `Bilan : ${r.tri?.publiees?.length ?? 0} session(s) publiée(s), ${r.tri?.relecture?.length ?? 0} en relecture.`,
    '',
    'Les extractions échouées seront retentées au prochain passage. Une source sans PDF demande en général de corriger son URL ou son `pdfPattern` dans `pipeline/sources.json`.',
  ];
  await writeFile(sortie, l.join('\n'));
  console.log(`${problemes.length} problème(s) → alert.md`);
} else {
  console.log('Aucun problème.');
}
