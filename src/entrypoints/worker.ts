import interFont from '../../assets/fonts/Inter-Bold.woff';
import robotoCondensedFont from '../../assets/fonts/RobotoCondensed-Bold.woff';
import jetBrainsMonoFont from '../../assets/fonts/JetBrainsMono-Bold.woff';
import { createWorkersCache } from '../adapters/cache-workers.js';
import { FONT_KEYS, createBundledFontProvider } from '../adapters/font.js';
import { createApp, type AppEnv } from '../app.js';

const fonts = createBundledFontProvider({
  sans: interFont,
  condensed: robotoCondensedFont,
  mono: jetBrainsMonoFont,
});
// Parse all bundled fonts once at isolate startup so warm requests only measure glyphs.
for (const key of FONT_KEYS) fonts.glyphFor(key, 'A');

const app = createApp({
  fonts,
  cache: createWorkersCache(),
  runtime: 'workers',
});

export default {
  fetch(request: Request, env: AppEnv): Promise<Response> | Response {
    return app.fetch(request, env);
  },
};
