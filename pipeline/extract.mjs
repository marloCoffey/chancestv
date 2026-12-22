#!/usr/bin/env node
/**
 * Étape 2 – Extraction
 * Chaque PDF de pipeline/inbox/ est lu par l'API Claude, qui renvoie les informations
 * communes du règlement + la liste de TOUTES ses sessions de jeu.
 * Une session = un fichier dans pipeline/out/ (trié ensuite par validate.mjs).
 *
 * Variables d'environnement :
 *   ANTHROPIC_API_KEY  obligatoire (sauf en mode test)
 *   ANTHROPIC_MODEL    optionnel (voir config.mjs)
 *   EXTRACT_FIXTURE    test : chemin d'un JSON simulant la réponse du modèle (pas d'appel API)
 */
import { readFile, readdir, rm, mkdir } from 'node:fs/promises';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { CONFIG } from './config.mjs';
import { PIPELINE, INBOX, OUT, DEPOT, pageReglements, slugify, nomFichier, lireJson, ecrireJson, rapport } from './lib.mjs';

const str = { type: ['string', 'null'] };
const num = { type: ['number', 'null'] };

const OUTIL = {
  name: 'enregistrer_reglement',
  description: "Enregistre les informations extraites d'un règlement de jeu télévisé.",
  input_schema: {
    type: 'object',
    required: ['emission', 'chaine', 'organisateur', 'modes_participation', 'participation_gratuite', 'remboursement', 'sessions', 'confiance', 'doutes'],
    properties: {
      emission: { type: 'string', description: "Nom de l'émission, avec la casse habituelle (ex. « Tout le monde veut prendre sa place »)" },
      chaine: { type: 'string', description: 'Chaîne de diffusion (ex. France 2, TF1, M6)' },
      organisateur: { ...str, description: 'Société organisatrice' },
      modes_participation: {
        type: 'array',
        items: {
          type: 'object',
          required: ['type', 'numero', 'cout_eur', 'detail'],
          properties: {
            type: { type: 'string', enum: ['sms', 'appel', 'internet', 'courrier', 'autre'] },
            numero: str,
            cout_eur: { ...num, description: "Coût TTC d'UNE participation complète, hors prix opérateur : si une participation demande 2 SMS à 0,99 €, indiquer 1.98. Si le service est facturé à la minute, indiquer null et préciser le tarif dans detail." },
            detail: str,
          },
        },
      },
      participation_gratuite: { ...str, description: 'Mode de participation gratuit, uniquement si le règlement en prévoit un' },
      remboursement: {
        type: 'object',
        required: ['possible', 'delai', 'delai_jours', 'adresse', 'modalites'],
        properties: {
          possible: { type: ['boolean', 'null'] },
          delai: { ...str, description: 'Délai pour demander + délai de traitement, tels qu’écrits' },
          delai_jours: { type: ['integer', 'null'], description: 'Délai maximal pour envoyer la demande, en jours après la participation' },
          adresse: { ...str, description: 'Adresse postale complète de la demande de remboursement' },
          modalites: { ...str, description: 'Frais remboursés, justificatifs exigés, restrictions' },
        },
      },
      sessions: {
        type: 'array',
        description: 'Toutes les sessions de jeu décrites (souvent en annexe). Une seule si le règlement ne découpe pas.',
        items: {
          type: 'object',
          required: ['titre', 'date_debut', 'date_fin', 'lots', 'nombre_gagnants', 'alertes'],
          properties: {
            titre: { type: 'string', description: 'Ex. « Session du 24 octobre au 28 novembre 2026 »' },
            date_debut: { ...str, description: 'AAAA-MM-JJ' },
            date_fin: { ...str, description: 'AAAA-MM-JJ (tenir compte des avenants)' },
            date_tirage: { ...str, description: 'AAAA-MM-JJ du tirage au sort de cette session, si le règlement la donne ; sinon null' },
            lots: {
              type: 'array',
              items: {
                type: 'object',
                required: ['description', 'valeur_eur', 'quantite'],
                properties: {
                  description: { type: 'string', description: 'Avec la date du tirage si connue' },
                  valeur_eur: { ...num, description: 'Valeur totale d’UN lot (rente : total annoncé). null si variable ou non chiffrée' },
                  quantite: { type: ['integer', 'null'] },
                },
              },
            },
            nombre_gagnants: { type: ['integer', 'null'] },
            alertes: { type: 'array', items: { type: 'string' }, description: 'Informations utiles au lecteur : gain évolutif, bonus, avenant…' },
          },
        },
      },
      gagnants: {
        type: ['object', 'null'],
        description: 'Ce que dit le règlement sur les gagnants ; null si rien',
        properties: {
          information: { ...str, description: 'Comment et dans quel délai le gagnant est prévenu, et ce qu\'il doit fournir (ex. « contacté par téléphone dans les 72 h, doit envoyer ses justificatifs sous 10 jours »)' },
          publication: { ...str, description: 'Si et où le nom ou la liste des gagnants est publié ou peut être demandé' },
        },
      },
      confiance: {
        type: 'object',
        additionalProperties: { type: 'number' },
        description: "Score 0-1 pour chaque champ que tu as dû interpréter (ex. 'remboursement.delai_jours', 'sessions.3.lots'). Omettre les champs certains.",
      },
      doutes: {
        type: 'array',
        items: { type: 'string' },
        description: 'Problèmes qui exigent une relecture humaine : incohérence, document illisible, ce n’est pas un règlement, plusieurs émissions mélangées…',
      },
    },
  },
};

const CONSIGNE = `Tu lis un règlement officiel de jeu télévisé français pour un site d'information indépendant.
Règles strictes :
- N'invente rien. Information absente = null.
- Recopie montants, délais et adresses exactement.
- Dates en AAAA-MM-JJ. Applique les avenants mentionnés.
- Décris CHAQUE session listée dans le règlement (annexes comprises), avec la date de son tirage au sort si elle est donnée.
- Résume dans "gagnants" comment le gagnant est prévenu et si sa liste ou son nom est publié ou communicable.
- Signale dans "doutes" toute incohérence du document ou tout point que tu n'as pas pu trancher.
- Si le document n'est pas un règlement de jeu télévisé, renvoie sessions = [] et explique-le dans "doutes".
Réponds UNIQUEMENT en appelant l'outil enregistrer_reglement, sans texte autour.`;

const dateOk = (d) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);

async function lire(pdf) {
  if (process.env.EXTRACT_FIXTURE) return normaliser(await lireJson(process.env.EXTRACT_FIXTURE));
  const client = new Anthropic();
  // En flux (stream) : permet une réponse longue sans délai d'attente, utile pour les gros règlements
  // qui décrivent des dizaines de sessions (ex. Les 12 coups de midi).
  const res = await client.messages.stream({
    model: CONFIG.modele,
    max_tokens: 48000,
    tools: [OUTIL],
    // Les modèles récents (Sonnet 5.5, Opus 5.5…) refusent tool_choice « tool »/« any » (erreur 400) :
    // on laisse « auto » et la consigne demande d'appeler l'outil.
    tool_choice: { type: 'auto' },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf.toString('base64') } },
          { type: 'text', text: CONSIGNE },
        ],
      },
    ],
  }).finalMessage();
  if (res.stop_reason === 'max_tokens') throw new Error('Réponse tronquée (règlement trop long)');
  const bloc = res.content.find((b) => b.type === 'tool_use');
  if (!bloc) throw new Error("Pas de réponse structurée (l'outil n'a pas été appelé)");
  return normaliser(bloc.input);
}

/**
 * Filet de sécurité sur le coût d'une participation :
 * « 2 SMS » à 0,99 € → 1,98 € ; tarif « à la minute » → null (coût réel inconnu, il dépend de la durée).
 */
export function corrigerCout(m) {
  if (!m || typeof m !== 'object') return m;
  const d = (m.detail ?? '').toString();
  if (/minute|\/\s*min\b/i.test(d)) return { ...m, cout_eur: null };
  const n = d.match(/\b(\d)\s*SMS\b/i);
  if (m.type === 'sms' && n && Number(n[1]) > 1 && m.cout_eur && m.cout_eur < 1)
    return { ...m, cout_eur: Math.round(m.cout_eur * Number(n[1]) * 100) / 100 };
  return m;
}

/**
 * Sans tool_choice forcé, le modèle renvoie parfois une liste sous forme de texte JSON
 * (« "sessions": "[{...}]" ») : on la reconvertit. Une valeur unique devient une liste d'un élément.
 */
export function normaliser(r) {
  const liste = (v) => {
    if (typeof v === 'string') {
      try {
        v = JSON.parse(v);
      } catch {
        return v.trim() ? [v] : []; // simple phrase (ex. un doute) : gardée telle quelle
      }
    }
    if (v == null) return [];
    return Array.isArray(v) ? v : [v];
  };
  const objet = (v) => {
    if (typeof v === 'string') {
      try {
        return JSON.parse(v);
      } catch {
        return {};
      }
    }
    return v ?? {};
  };
  const res = { ...r };
  res.sessions = liste(r.sessions).filter((x) => x && typeof x === 'object').map((s) => ({ ...s, lots: liste(s?.lots), alertes: liste(s?.alertes) }));
  res.modes_participation = liste(r.modes_participation).map(corrigerCout);
  res.doutes = liste(r.doutes);
  res.remboursement = objet(r.remboursement);
  res.confiance = objet(r.confiance);
  if (r.gagnants != null) res.gagnants = objet(r.gagnants);
  return res;
}

/** Un PDF déposé à la main et lu avec succès est retiré de pipeline/a-lire/. */
async function retirerDepot(fichier) {
  await rm(path.join(DEPOT, fichier), { force: true });
  await rm(path.join(DEPOT, fichier.replace(/\.pdf$/i, '.url')), { force: true });
}

async function main() {
  let pdfs = [];
  try {
    pdfs = (await readdir(INBOX)).filter((f) => f.endsWith('.pdf'));
  } catch {
    /* rien */
  }
  if (!pdfs.length) {
    console.log('Rien à extraire.');
    return;
  }
  if (!process.env.ANTHROPIC_API_KEY && !process.env.EXTRACT_FIXTURE) {
    console.error('ANTHROPIC_API_KEY manquante.');
    process.exit(1);
  }

  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  const statePath = path.join(PIPELINE, 'state.json');
  const state = await lireJson(statePath, { documents: {} });
  const echecs = [];
  let total = 0;

  for (const f of pdfs) {
    const hash = f.replace('.pdf', '');
    const meta = await lireJson(path.join(INBOX, `${hash}.json`));
    console.log(`▶ ${meta.url}`);
    try {
      const r = await lire(await readFile(path.join(INBOX, f)));
      const emission = r.emission || meta.emission || 'Inconnue';
      const doutes = [...(r.doutes ?? [])];
      if (meta.depot && !meta.source_url && !pageReglements(r.chaine))
        doutes.push(`PDF déposé à la main (${meta.depot}) sans lien d'origine : compléter « source_url ».`);
      if (!r.sessions?.length) doutes.push('Aucune session extraite.');

      for (const [i, s] of (r.sessions ?? []).entries()) {
        const confiance = {};
        for (const [k, v] of Object.entries(r.confiance ?? {})) {
          const m = k.match(/^sessions\.(\d+)\.(.+)$/);
          if (!m) confiance[k] = v;
          else if (Number(m[1]) === i) confiance[m[2]] = v;
        }
        const jeu = {
          emission,
          emission_slug: slugify(emission),
          chaine: r.chaine || meta.chaine || 'Inconnue',
          organisateur: r.organisateur ?? null,
          titre: s.titre,
          date_debut: dateOk(s.date_debut),
          date_fin: dateOk(s.date_fin),
          modes_participation: r.modes_participation ?? [],
          lots: s.lots ?? [],
          nombre_gagnants: s.nombre_gagnants ?? null,
          date_tirage: dateOk(s.date_tirage),
          gagnants: r.gagnants && (r.gagnants.information || r.gagnants.publication)
            ? { information: r.gagnants.information ?? null, publication: r.gagnants.publication ?? null }
            : null,
          participation_gratuite: r.participation_gratuite ?? null,
          remboursement: { delai_jours: null, ...r.remboursement },
          source_url: meta.source_url || (meta.depot ? pageReglements(r.chaine) || 'https://www.chancestv.fr/' : meta.url),
          source_hash: hash,
          extrait_le: new Date().toISOString(),
          verification: 'auto',
          confiance,
          alertes: s.alertes ?? [],
        };
        await ecrireJson(path.join(OUT, nomFichier(jeu)), { jeu, doutes, source_id: meta.source_id });
        total++;
      }
      state.documents[meta.url] = { hash, extrait_le: new Date().toISOString(), sessions: r.sessions?.length ?? 0 };
      if (meta.depot) await retirerDepot(meta.depot);
      console.log(`  ✓ ${r.sessions?.length ?? 0} session(s)`);
    } catch (err) {
      echecs.push(`${meta.url} : ${err.message}`);
      console.error(`  ✗ ${err.message}`);
    }
  }

  await ecrireJson(statePath, state);
  await rapport({ extraction: { echecs, sessions: total } });
  console.log(`\n${total} session(s) extraite(s), ${echecs.length} échec(s).`);
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
