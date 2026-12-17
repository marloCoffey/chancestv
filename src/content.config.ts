import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';
import { jeuSchema } from './schema.mjs';

const jeux = defineCollection({
  loader: glob({ pattern: '**/*.json', base: './src/data/jeux' }),
  schema: jeuSchema(z),
});

/** Articles éditoriaux (guides). Un fichier Markdown = un article. */
const guides = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/guides' }),
  schema: z.object({
    titre: z.string(),
    description: z.string().max(170), // affichée dans Google : rester court
    publie: z.coerce.date(),
    maj: z.coerce.date().optional(),
    categorie: z.enum(['Remboursement', 'Comprendre', 'Probabilités', 'Émissions']),
    ordre: z.number().default(50), // ordre d'affichage dans la liste
    resume: z.string(), // la réponse en 2 phrases, affichée en tête d'article
    sources: z.array(z.object({ titre: z.string(), url: z.string().url() })).default([]),
    liens: z.array(z.object({ titre: z.string(), url: z.string() })).default([]), // outils du site liés
  }),
});

export const collections = { jeux, guides };
