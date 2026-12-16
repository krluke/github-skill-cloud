import { serve } from '@hono/node-server';
import { createMemoryCache } from '../adapters/cache.js';
import { createNodeFontProvider } from '../adapters/font-node.js';
import { createApp } from '../app.js';
import { parseTokens } from '../github/client.js';

const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST ?? '0.0.0.0';

const app = createApp({
  fonts: createNodeFontProvider(),
  cache: createMemoryCache({ maxEntries: 500, defaultTtlSeconds: 4 * 60 * 60 }),
  tokens: parseTokens(process.env.GITHUB_TOKENS),
  runtime: 'docker',
});

serve({ fetch: app.fetch, port, hostname }, (info) => {
  console.log(`github-skill-cloud listening on http://${hostname}:${info.port}`);
});
