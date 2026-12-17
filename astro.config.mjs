import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  // TODO : remplacer par votre domaine définitif (indispensable pour le sitemap et les URL canoniques)
  site: 'https://www.chancestv.fr',
  output: 'static',
  trailingSlash: 'always',
  integrations: [sitemap()],
});
