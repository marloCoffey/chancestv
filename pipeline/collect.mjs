#!/usr/bin/env node
/**
 * Étape 1 – Collecte
 * Sources (pipeline/sources.json) :
 *   - type "pdf"    : l'URL directe d'un règlement
 *   - type "page"   : une page qui contient directement les liens PDF (filtrés par "pdfPattern")
 *   - type "index"  : une page qui liste des sous-pages (une par jeu, filtrées par "sousPagePattern"),
 *                     chacune contenant le PDF. "paginationPattern" fait suivre les pages suivantes
 *                     de l'index (?page=1, ?page=2…).
 * Les PDF nouveaux ou modifiés (hash différent) sont déposés dans pipeline/inbox/.
 * Les PDF déposés à la main dans pipeline/a-lire/ sont aussi pris (voir le README de ce dossier).
 * state.json n'est mis à jour qu'après extraction réussie (extract.mjs).
 */
import { writeFile, mkdir, rm, readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { CONFIG } from './config.mjs';
import { PIPELINE, INBOX, DEPOT, sleep, lireJson, ecrireJson, rapport } from './lib.mjs';

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function telecharger(url, binaire = false, essais = 2) {
  for (let i = 0; i <= essais; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': CONFIG.userAgent },
        redirect: 'follow',
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (binaire) return Buffer.from(await res.arrayBuffer());
      const texte = await res.text();
      if (process.env.DIAGNOSTIC) {
        await mkdir(path.join(PIPELINE, 'diagnostic'), { recursive: true });
        const nom = url.replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '_').slice(0, 120) + '.html';
        await writeFile(path.join(PIPELINE, 'diagnostic', nom), texte);
      }
      return texte;
    } catch (err) {
      if (i === essais) throw err;
      await sleep(CONFIG.delaiEntreRequetesMs * (i + 1));
    }
  }
}

function liensPdf(html, base, motif, exclu) {
  const filtre = new RegExp(motif || '.', 'i');
  const rejet = exclu ? new RegExp(exclu, 'i') : null;
  const urls = new Set();
  const ajouter = (brut) => {
    try {
      const abs = new URL(brut.replace(/&amp;/g, '&'), base).href;
      const lisible = decodeURIComponent(abs);
      if (filtre.test(lisible) && !(rejet && rejet.test(lisible))) urls.add(abs);
    } catch {
      /* lien invalide */
    }
  };
  // 1. Liens classiques : href="....pdf"
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+?\.pdf(?:[?#][^"']*)?)["']/gi)) ajouter(m[1]);
  // 2. Adresses écrites ailleurs dans la page (données JavaScript, JSON), y compris sous forme codée :
  //    https:\/\/site\/fichier.pdf ou https:\u002F\u002Fsite\u002Ffichier.pdf
  const decode = html.replace(/\\u002[Ff]/g, '/').replace(/\\\//g, '/');
  for (const m of decode.matchAll(/https?:\/\/[^\s"'<>()\\]+?\.pdf(?=[?#"'\s<>\\)]|$)/gi)) ajouter(m[0]);
  return [...urls].slice(0, CONFIG.maxPdfParSource);
}

function liensPages(html, base, motif, garderParametres = false) {
  const filtre = new RegExp(motif, 'i');
  const urls = new Set();
  for (const m of html.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)) {
    try {
      const abs = new URL(m[1].replace(/&amp;/g, '&'), base);
      if (!garderParametres) abs.search = '';
      if (filtre.test(abs.href)) urls.add(abs.href);
    } catch {
      /* lien invalide */
    }
  }
  return [...urls];
}

/** Renvoie les URL de PDF d'une source, quel que soit son type. Lève une erreur lisible en cas d'échec. */
async function pdfsDe(src, erreurs) {
  if (src.type === 'pdf') return [src.url];
  if (src.type === 'page') {
    const urls = liensPdf(await telecharger(src.url), src.url, src.pdfPattern, src.pdfExclu);
    if (!urls.length) throw new Error('aucun PDF trouvé. La page a peut-être changé de structure.');
    return urls;
  }
  if (src.type === 'index') {
    const sousPages = new Set();
    // Pages de l'index : on part de "url" et on suit les liens de pagination (paginationPattern) s'il y en a.
    const aLire = [src.url];
    const lues = new Set();
    while (aLire.length && lues.size < CONFIG.maxPagesIndex) {
      const liste = aLire.shift();
      if (lues.has(liste)) continue;
      lues.add(liste);
      await sleep(CONFIG.delaiEntreRequetesMs);
      try {
        const html = await telecharger(liste);
        for (const u of liensPages(html, liste, src.sousPagePattern)) sousPages.add(u);
        if (src.paginationPattern) {
          for (const u of liensPages(html, liste, src.paginationPattern, true)) if (!lues.has(u)) aLire.push(u);
        }
      } catch (err) {
        erreurs.push(`Source « ${src.id} » : page d'index inaccessible ${liste} (${err.message}).`);
      }
    }
    if (!sousPages.size) throw new Error("aucune page de jeu trouvée dans l'index. La page a peut-être changé de structure.");
    const pdfs = new Set();
    let sansPdf = 0;
    for (const page of [...sousPages].slice(0, CONFIG.maxSousPagesParSource)) {
      await sleep(CONFIG.delaiEntreRequetesMs);
      try {
        const trouves = liensPdf(await telecharger(page), page, src.pdfPattern, src.pdfExclu);
        if (!trouves.length) sansPdf++;
        for (const u of trouves) pdfs.add(u);
      } catch (err) {
        erreurs.push(`Source « ${src.id} » : page de jeu inaccessible ${page} (${err.message}).`);
      }
    }
    console.log(`  ${sousPages.size} page(s) de jeu, ${pdfs.size} PDF, ${sansPdf} page(s) sans PDF`);
    return [...pdfs].slice(0, CONFIG.maxPdfParSource);
  }
  throw new Error(`type de source inconnu « ${src.type} »`);
}

async function main() {
  const { sources } = await lireJson(path.join(PIPELINE, 'sources.json'), { sources: [] });
  const state = await lireJson(path.join(PIPELINE, 'state.json'), { documents: {} });
  await rm(INBOX, { recursive: true, force: true });
  await mkdir(INBOX, { recursive: true });

  const erreurs = [];
  let nouveaux = 0;
  // Un même PDF peut être lié depuis plusieurs pages (ex. source directe + index) : on ne le lit qu'une fois.
  const hashesConnus = new Set(Object.values(state.documents).map((d) => d.hash));
  const actives = sources.filter((s) => s.actif);
  if (!actives.length) erreurs.push('Aucune source active dans pipeline/sources.json.');

  for (const src of actives) {
    console.log(`\n▶ ${src.id}`);
    let urls = [];
    try {
      urls = await pdfsDe(src, erreurs);
    } catch (err) {
      erreurs.push(`Source « ${src.id} » : ${err.message}`);
      continue;
    }

    for (const url of urls) {
      await sleep(CONFIG.delaiEntreRequetesMs);
      let buf;
      try {
        buf = await telecharger(url, true);
      } catch (err) {
        erreurs.push(`Source « ${src.id} » : échec du téléchargement de ${url} (${err.message}).`);
        continue;
      }
      if (buf.subarray(0, 5).toString() !== '%PDF-' || buf.length > CONFIG.tailleMaxPdfOctets) {
        erreurs.push(`Source « ${src.id} » : ${url} n'est pas un PDF valide ou dépasse la taille maximale.`);
        continue;
      }
      const hash = sha256(buf);
      if (state.documents[url]?.hash === hash || hashesConnus.has(hash)) continue;
      hashesConnus.add(hash);

      await writeFile(path.join(INBOX, `${hash}.pdf`), buf);
      await ecrireJson(path.join(INBOX, `${hash}.json`), {
        source_id: src.id,
        chaine: src.chaine ?? null,
        emission: src.emission ?? null,
        url,
        hash,
      });
      nouveaux++;
      console.log(`  + ${url}`);
    }
  }

  // PDF déposés à la main (sites qui bloquent les robots, comme M6)
  let depots = [];
  try {
    depots = (await readdir(DEPOT)).filter((f) => f.toLowerCase().endsWith('.pdf'));
  } catch {
    /* dossier absent */
  }
  if (depots.length) console.log(`\n▶ dépôt manuel (pipeline/a-lire) : ${depots.length} PDF`);
  for (const f of depots) {
    const buf = await readFile(path.join(DEPOT, f));
    if (buf.subarray(0, 5).toString() !== '%PDF-' || buf.length > CONFIG.tailleMaxPdfOctets) {
      erreurs.push(`Dépôt manuel : ${f} n'est pas un PDF valide ou dépasse la taille maximale.`);
      continue;
    }
    const hash = sha256(buf);
    // Adresse d'origine facultative : fichier texte du même nom en .url (ex. roue.pdf + roue.url)
    let sourceUrl = null;
    try {
      const brut = (await readFile(path.join(DEPOT, f.replace(/\.pdf$/i, '.url')), 'utf8')).trim();
      if (/^https?:\/\//.test(brut)) sourceUrl = brut;
    } catch {
      /* pas de .url */
    }
    if (hashesConnus.has(hash)) {
      console.log(`  = ${f} déjà lu : retiré du dossier`);
      await rm(path.join(DEPOT, f), { force: true });
      await rm(path.join(DEPOT, f.replace(/\.pdf$/i, '.url')), { force: true });
      continue;
    }
    hashesConnus.add(hash);
    await writeFile(path.join(INBOX, `${hash}.pdf`), buf);
    await ecrireJson(path.join(INBOX, `${hash}.json`), {
      source_id: 'depot-manuel',
      chaine: null,
      emission: null,
      url: `depot:${f}`,
      source_url: sourceUrl,
      depot: f,
      hash,
    });
    nouveaux++;
    console.log(`  + ${f}`);
  }

  await rapport({ collecte: { erreurs, nouveaux } });
  console.log(`\n${nouveaux} document(s) nouveau(x) ou modifié(s), ${erreurs.length} problème(s).`);
  if (erreurs.length) console.warn('\n⚠ Points à vérifier :\n- ' + erreurs.join('\n- '));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
