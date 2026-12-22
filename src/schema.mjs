/**
 * Schéma d'un jeu (= une session de jeu issue d'un règlement).
 * Source de vérité unique, utilisée :
 *  - par Astro (src/content.config.ts) : un JSON invalide fait échouer le build ;
 *  - par le pipeline (pipeline/validate.mjs) : un JSON invalide n'est jamais publié.
 */
export function jeuSchema(z) {
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

  return z.object({
    emission: z.string().min(2),
    emission_slug: z.string().regex(/^[a-z0-9-]+$/),
    chaine: z.string().min(2),
    organisateur: z.string().nullable(),
    titre: z.string().min(3),
    date_debut: date.nullable(),
    date_fin: date.nullable(),
    modes_participation: z.array(
      z.object({
        type: z.enum(['sms', 'appel', 'internet', 'courrier', 'autre']),
        numero: z.string().nullable().optional(),
        cout_eur: z.number().nullable().optional(),
        detail: z.string().nullable().optional(),
      }),
    ),
    lots: z.array(
      z.object({
        description: z.string(),
        valeur_eur: z.number().nullable(),
        quantite: z.number().int().nullable(),
      }),
    ),
    nombre_gagnants: z.number().int().nullable(),
    /** Date du tirage au sort, si le règlement la donne (sinon déduite à l'affichage) */
    date_tirage: date.nullable().default(null),
    /** Comment le gagnant est prévenu et si / où son nom est publié, d'après le règlement */
    gagnants: z
      .object({ information: z.string().nullable(), publication: z.string().nullable() })
      .nullable()
      .default(null),
    participation_gratuite: z.string().nullable(),
    remboursement: z.object({
      possible: z.boolean().nullable(),
      delai: z.string().nullable(),
      delai_jours: z.number().int().nullable().default(null),
      adresse: z.string().nullable(),
      modalites: z.string().nullable(),
    }),
    source_url: z.string().url(),
    source_hash: z.string(),
    extrait_le: z.string(),
    /** auto = publié par le robot sans relecture ; humaine = relu (PR mergée ou saisie manuelle) */
    verification: z.enum(['auto', 'humaine']).default('auto'),
    confiance: z.record(z.string(), z.number().min(0).max(1)).default({}),
    alertes: z.array(z.string()).default([]),
  });
}
