import interFont from '../../assets/fonts/Inter-Bold.woff';
import robotoCondensedFont from '../../assets/fonts/RobotoCondensed-Bold.woff';
import jetBrainsMonoFont from '../../assets/fonts/JetBrainsMono-Bold.woff';
import { createWorkersCache } from '../adapters/cache-workers.js';
import { createBundledFontProvider } from '../adapters/font.js';
import { createApp, type AppEnv } from '../app.js';

const fonts = createBundledFontProvider({
  sans: interFont,
  condensed: robotoCondensedFont,
  mono: jetBrainsMonoFont,
});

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
