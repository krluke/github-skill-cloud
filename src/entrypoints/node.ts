import { serve } from '@hono/node-server';
import { createMemoryCache } from '../adapters/cache.js';
import { FONT_KEYS } from '../adapters/font.js';
import { createNodeFontProvider } from '../adapters/font-node.js';
import { createApp } from '../app.js';
import { parseTokens } from '../github/client.js';

const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST ?? '0.0.0.0';

const fonts = createNodeFontProvider();
for (const key of FONT_KEYS) fonts.loadFont(key);

const app = createApp({
  fonts,
  cache: createMemoryCache({ maxEntries: 500, defaultTtlSeconds: 4 * 60 * 60 }),
  tokens: parseTokens(process.env.GITHUB_TOKENS),
  runtime: 'docker',
});

serve({ fetch: (request) => app.fetch(request, process.env), port, hostname }, (info) => {
  console.log(`github-skill-cloud listening on http://${hostname}:${info.port}`);
});
