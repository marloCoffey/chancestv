# Jeux TV décryptés

Site sur les jeux télévisés par SMS, alimenté automatiquement à partir des règlements officiels.

## Ce que fait le site

| Page | Rôle |
|---|---|
| `/` | Accueil : chiffres clés, jeux en cours, outils |
| `/jeux-en-cours/` | Jeux ouverts, à venir, terminés récemment |
| `/emissions/` | Catalogue avec recherche |
| `/emissions/<emission>/` | Fiche : coût, session en cours, lots, remboursement, lettre pré-remplie, historique, FAQ |
| `/calculateur/` | Estimation des chances (fourchette d'hypothèses), pré-remplie par émission |
| `/suivi/` | Suivi des dépenses, gains, remboursements et dates limites (stocké dans le navigateur, sans compte) |
| `/remboursement/` | Guide + générateur de lettre pour chaque émission |
| `/statistiques/` | Lots annoncés, lot médian, plus gros lots |
| `/a-propos/`, `/mentions-legales/`, `/confidentialite/` | Méthode, obligations légales |

Il n'y a pas de serveur : le site est entièrement statique, reconstruit chaque jour. Gratuit à héberger, rapide, rien à maintenir.

## Le robot (le « back »)

Chaque jour vers 5 h, GitHub exécute automatiquement :

1. **Collecte** (`pipeline/collect.mjs`) : télécharge les règlements listés dans `pipeline/sources.json` et repère les nouveaux ou les modifiés.
2. **Extraction** (`pipeline/extract.mjs`) : Claude lit chaque PDF et en sort **toutes** les sessions de jeu.
3. **Tri** (`pipeline/validate.mjs`) : chaque session passe des contrôles (format, dates, montants, adresse de remboursement, confiance, doutes du modèle…).
   - Contrôles OK → **publiée automatiquement**, avec la mention « Extrait automatiquement ».
   - Contrôle KO → **Pull Request « Sessions à relire »** sur GitHub.
4. **Alerte** (`pipeline/alert.mjs`) : si une source ne répond plus ou si une extraction échoue, une **issue GitHub** est ouverte. GitHub vous prévient par e-mail.
5. **Déploiement** : le site est reconstruit et mis en ligne.

Votre seule intervention : une PR de relecture de temps en temps, et une alerte quand un site change son adresse de règlement.

Garde-fous :
- une session déjà relue par un humain n'est **jamais** écrasée automatiquement ;
- une **nouvelle émission** passe toujours en relecture la première fois ;
- si le site ne se construit plus, rien n'est publié.

Les seuils se règlent dans `pipeline/config.mjs`.

## Installation locale

Il faut Node.js 22.23.4 ou plus récent (version LTS sur nodejs.org).

```bash
npm install
npm run dev      # http://localhost:4321
npm test         # tests des contrôles automatiques
```

## Mise en ligne (une seule fois)

1. **Personnaliser** `src/config.ts` (nom du site, e-mail, éditeur) et `astro.config.mjs` (`site` = votre domaine), ainsi que l'URL du sitemap dans `public/robots.txt`.
2. **Créer le dépôt GitHub** et envoyer le projet :
   ```bash
   git init && git add . && git commit -m "Premier envoi"
   git branch -M main
   git remote add origin https://github.com/<vous>/jeux-tv-decryptes.git
   git push -u origin main
   ```
3. **Dans GitHub → Settings du dépôt** :
   - *Secrets and variables → Actions → New repository secret* : `ANTHROPIC_API_KEY` (clé créée sur console.anthropic.com).
   - *Actions → General → Workflow permissions* : « Read and write » + cocher « Allow GitHub Actions to create and approve pull requests ».
   - *Pages → Source* : « GitHub Actions ». Dans *Custom domain*, indiquer votre nom de domaine.
4. **Chez votre registrar** : faire pointer le domaine vers GitHub Pages (voir la documentation « Managing a custom domain for your GitHub Pages site »).
5. **Lancer un premier passage** : onglet *Actions → Collecte automatique → Run workflow*.

> Le site utilise des liens absolus (`/emissions/…`) : il doit être servi à la racine d'un domaine. L'adresse par défaut `vous.github.io/jeux-tv-decryptes/` ne fonctionnera pas sans domaine personnalisé.

## Sources surveillées

`pipeline/sources.json` liste où le robot cherche les règlements. Trois types :
- `"pdf"` : l'URL directe d'un règlement ;
- `"page"` : une page qui contient directement les liens PDF (TF1, M6), filtrés par `pdfPattern` ;
- `"index"` : une page qui liste une sous-page par jeu, le PDF étant sur la sous-page (France Télévisions). `sousPagePattern` choisit les liens de jeux, `paginationPattern` fait suivre automatiquement les pages suivantes de l'index.

Sources actives : TF1, M6, France Télévisions (+ le règlement TLMVPSP en direct). Les nouvelles émissions de ces chaînes sont découvertes automatiquement ; leur première fiche arrive en PR de relecture.

Vérifiez le `robots.txt` et les conditions d'utilisation d'un site avant d'activer une source.

## Relire une PR « Sessions à relire »

La description liste les points à vérifier. Pour chaque fichier : ouvrir le règlement, corriger le JSON dans la PR si besoin, ou supprimer le fichier pour refuser la session. **Merger = publier.**

## Publicité

Dans `src/config.ts`, renseigner `PUB.client` et les identifiants des blocs d'annonces **uniquement** après validation du site par AdSense et installation d'une CMP certifiée Google (bandeau de consentement IAB TCF v2.2). Tant que `client` est vide, aucun script publicitaire n'est chargé.

## Coûts

- Hébergement, robot, déploiement : 0 € (offre gratuite GitHub, dans ses limites).
- API Claude : quelques centimes à quelques dizaines de centimes par règlement lu. Les règlements inchangés ne sont jamais relus.
- Nom de domaine : environ 10 à 20 €/an.

## Structure

```
pipeline/
  sources.json        règlements à surveiller
  config.mjs          seuils des contrôles automatiques
  state.json          empreintes des PDF déjà lus (versionné)
  collect.mjs  extract.mjs  validate.mjs  stage-review.mjs  alert.mjs
  validate.test.mjs   tests
src/
  schema.mjs          format d'une session (partagé site + robot)
  config.ts           réglages du site et de la publicité
  data/jeux/*.json    une session = un fichier
  lib/jeux.ts         calculs (statuts, stats, coûts)
  components/  layouts/  pages/  styles/
.github/workflows/
  collecte.yml        robot quotidien
  deploy.yml          mise en ligne
  ci.yml              tests sur chaque PR
```
