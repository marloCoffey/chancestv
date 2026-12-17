#!/usr/bin/env node
/**
 * Étape 4 – Préparation de la relecture
 * Copie les sessions en relecture dans src/data/jeux/ (marquées "humaine" : merger la PR
 * vaut validation) et écrit la description de la Pull Request dans pr-body.md.
 * À lancer APRÈS le commit des publications automatiques.
 */
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { REVIEW, DATA, RACINE, lireJson, ecrireJson } from './lib.mjs';

const fichiers = (await readdir(REVIEW).catch(() => [])).filter((f) => f.endsWith('.json'));
const l = [
  '## Sessions à relire',
  '',
  'Le robot n’a pas pu publier ces sessions seul. Pour chacune : ouvrir la source, vérifier les points listés,',
  'corriger le JSON si besoin dans la PR, ou **supprimer le fichier** pour refuser la session. Merger = publier.',
  '',
];

for (const f of fichiers) {
  const { jeu, raisons, remplace } = await lireJson(path.join(REVIEW, f));
  await ecrireJson(path.join(DATA, f), { ...jeu, verification: 'humaine', confiance: {} });
  l.push(`### ${jeu.emission} – ${jeu.titre}`);
  l.push(`\`src/data/jeux/${f}\`${remplace ? ' (remplace une version publiée)' : ''} · [règlement](${jeu.source_url})`);
  for (const r of raisons) l.push(`- ⚠ ${r}`);
  l.push('- [ ] Vérifié', '');
}

await writeFile(path.join(RACINE, 'pr-body.md'), l.join('\n'));
console.log(`${fichiers.length} session(s) préparée(s) pour relecture.`);
