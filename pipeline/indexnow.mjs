#!/usr/bin/env node
/**
 * IndexNow : prévient Bing (et les autres moteurs du protocole) quand des pages changent.
 *   node pipeline/indexnow.mjs preparer  → après le build : compare les pages de dist/ avec
 *                                           l'état publié en ligne, écrit dist/indexnow-etat.json
 *                                           et la liste des URL modifiées dans indexnow-urls.json
 *   node pipeline/indexnow.mjs envoyer   → après le déploiement : envoie cette liste à IndexNow
 * La clé est publique par nature (fichier public/<clé>.txt) : ce n'est pas un secret.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { RACINE } from './lib.mjs';

const SITE = 'https://www.chancestv.fr';
const HOTE = 'www.chancestv.fr';
const CLE = '2412add0c3111fb4850bb6b50558f751';
const DIST = path.join(RACINE, 'dist');
const LISTE = path.join(RACINE, 'indexnow-urls.json');
const MAX = 10_000; // limite du protocole par envoi

async function pages(dossier = DIST) {
  const res = [];
  for (const e of await readdir(dossier, { withFileTypes: true })) {
    const p = path.join(dossier, e.name);
    if (e.isDirectory()) res.push(...(await pages(p)));
    else if (e.name === 'index.html') res.push(p);
  }
  return res;
}

async function preparer() {
  const etat = {};
  for (const f of await pages()) {
    const rel = path.relative(DIST, path.dirname(f)).split(path.sep).join('/');
    const url = `${SITE}/${rel ? rel + '/' : ''}`;
    etat[url] = createHash('sha256').update(await readFile(f)).digest('hex').slice(0, 16);
  }
  let avant = null;
  try {
    const r = await fetch(`${SITE}/indexnow-etat.json`, { signal: AbortSignal.timeout(20_000) });
    if (r.ok) avant = await r.json();
  } catch {
    /* premier envoi ou site injoignable */
  }
  // Premier passage (aucun état en ligne) : on envoie tout le site une fois.
  const urls = Object.keys(etat).filter((u) => !avant || avant[u] !== etat[u]);
  await writeFile(path.join(DIST, 'indexnow-etat.json'), JSON.stringify(etat));
  await writeFile(LISTE, JSON.stringify(urls.slice(0, MAX)));
  // Corps de la requête, prêt à être envoyé par le workflow après la mise en ligne (vide si rien n'a changé)
  const corps = urls.length ? JSON.stringify({ host: HOTE, key: CLE, keyLocation: `${SITE}/${CLE}.txt`, urlList: urls.slice(0, MAX) }) : '';
  await writeFile(path.join(RACINE, 'indexnow-corps.json'), corps);
  console.log(`IndexNow : ${urls.length} page(s) nouvelle(s) ou modifiée(s) sur ${Object.keys(etat).length}.`);
}

async function envoyer() {
  let urls = [];
  try {
    urls = JSON.parse(await readFile(LISTE, 'utf8'));
  } catch {
    /* rien */
  }
  if (!urls.length) return console.log('IndexNow : rien à envoyer.');
  const r = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: HOTE, key: CLE, keyLocation: `${SITE}/${CLE}.txt`, urlList: urls }),
    signal: AbortSignal.timeout(30_000),
  });
  // 200 / 202 = reçu. Un échec n'empêche jamais la mise en ligne : les moteurs passeront de toute façon.
  console.log(`IndexNow : ${urls.length} URL envoyée(s), réponse HTTP ${r.status}.`);
}

const mode = process.argv[2];
if (mode === 'preparer') await preparer();
else if (mode === 'envoyer') await envoyer();
else console.error('Usage : node pipeline/indexnow.mjs preparer|envoyer');
