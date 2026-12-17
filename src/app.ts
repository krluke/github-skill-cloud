import { Hono } from 'hono';
import type { CacheProvider } from './adapters/cache.js';
import { createMemoryCache, safeCacheGet, safeCacheSet } from './adapters/cache.js';
import type { FontProvider } from './adapters/font.js';
import {
  createBindingRateLimiter,
  createCacheRateLimiter,
  createMemoryRateLimiter,
  type RateLimiter,
  type RateLimitBinding,
  type RateLimitPolicy,
  type RateLimitResult,
} from './adapters/rate-limit.js';
import { QueryError, parseQuery, searchParamsToObject, type ParsedQuery } from './config/query.js';
import { renderScheme, type CloudConfig, type CloudSkill } from './core.js';
import { aggregateRepos } from './github/aggregator.js';
import { createGitHubClient, parseTokens, type GitHubClient } from './github/client.js';
import { createGitHubRepoLoader, type GitHubEnv } from './github/repo-loader.js';
import { createFetchDeviconAssetProvider, type DeviconAssetProvider } from './devicon.js';
import { svgCacheKey } from './http/cache-key.js';
import { clientIp } from './http/client-ip.js';
import { SVG_CACHE_CONTROL, SVG_CONTENT_TYPE } from './http/constants.js';
import {
  jsonErrorResponse,
  readErrorHints,
  svgErrorResponse,
  type ErrorHints,
} from './http/responses.js';
import { renderPreviewHtml } from './preview/page.js';
import { applyQueryAssets, loadDeviconAssets } from './skills/query-assets.js';

export { ERROR_CACHE_CONTROL, SVG_CACHE_CONTROL, SVG_CONTENT_TYPE } from './http/constants.js';

export type RuntimeName = 'workers' | 'docker';

export interface AppEnv extends GitHubEnv {
  RATE_LIMIT_MAX?: string;
  RATE_LIMIT_WINDOW_SECONDS?: string;
  AUTO_RATE_LIMIT_MAX?: string;
  AUTO_RATE_LIMIT_WINDOW_SECONDS?: string;
  /** Cloudflare Workers Rate Limiting API bindings (works on *.workers.dev). */
  RATE_LIMIT?: RateLimitBinding;
  AUTO_RATE_LIMIT?: RateLimitBinding;
}

export interface RateLimitOptions {
  /** General requests allowed per client IP per window. */
  max?: number;
  /** Window length for the general limit, in seconds. */
  windowSeconds?: number;
  /** GitHub-backed auto/hybrid lookups allowed per client IP per window. */
  autoMax?: number;
  /** Window length for GitHub-backed lookups, in seconds. */
  autoWindowSeconds?: number;
}

export interface AppOptions {
  /** Runtime font provider (Node filesystem loader or Workers bundled bytes). */
  fonts: FontProvider;
  /** Cache adapter; defaults to an in-memory LRU suitable for tests/local use. */
  cache?: CacheProvider;
  /** Fixed GitHub client (tests). Otherwise built from env/option tokens. */
  github?: GitHubClient;
  /** Devicon asset provider (tests). Otherwise fetched from the pinned CDN. */
  devicon?: DeviconAssetProvider;
  /** Fallback token list when the runtime env does not provide GITHUB_TOKENS. */
  tokens?: string | readonly string[];
  fetchImpl?: typeof fetch;
  runtime?: RuntimeName;
  /** Override the built-in rate limiter (tests or custom deployments). */
  rateLimiter?: RateLimiter;
  /** Rate limiting policy, or `false` to disable it (tests). */
  rateLimit?: RateLimitOptions | false;
  /** Injectable clock for uptime reporting and rate-limit windows in tests. */
  now?: () => number;
}

const SVG_TTL_SECONDS = 4 * 60 * 60;
const DEFAULT_RATE_LIMIT: Required<RateLimitOptions> = {
  max: 120,
  windowSeconds: 60,
  autoMax: 30,
  autoWindowSeconds: 60,
};

function envPositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function hasPositiveEnvOverride(value: string | undefined): boolean {
  if (!value) return false;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0;
}

function retryHeaders(result: RateLimitResult): Record<string, string> {
  return { 'Retry-After': String(result.retryAfterSeconds) };
}

function toCloudConfig(query: ParsedQuery): CloudConfig {
  return {
    width: query.width,
    height: query.height,
    offsetX: query.x,
    offsetY: query.y,
    theme: query.theme,
    shape: query.shape,
    font: query.font,
    fillGaps: true,
    outputMode: 'path',
  };
}

export function createApp(options: AppOptions): Hono<{ Bindings: AppEnv }> {
  if (!options.fonts) throw new Error('createApp requires a font provider');
  const app = new Hono<{ Bindings: AppEnv }>();
  const cache = options.cache ?? createMemoryCache();
  const now = options.now ?? Date.now;
  const startedAt = now();
  const runtime: RuntimeName = options.runtime ?? 'docker';
  const fallbackTokens: string[] =
    typeof options.tokens === 'string' ? parseTokens(options.tokens) : [...(options.tokens ?? [])];
  const clients = new Map<string, GitHubClient>();
  const deviconProvider =
    options.devicon ?? createFetchDeviconAssetProvider({ fetchImpl: options.fetchImpl });
  const rateLimitDefaults: Required<RateLimitOptions> | null =
    options.rateLimit === false ? null : { ...DEFAULT_RATE_LIMIT, ...(options.rateLimit ?? {}) };
  const fallbackRateLimiter: RateLimiter =
    runtime === 'workers'
      ? createCacheRateLimiter(cache, { now })
      : createMemoryRateLimiter({ now });
  const bindingLimiters = new WeakMap<RateLimitBinding, RateLimiter>();
  const bindingLimiterFor = (binding: RateLimitBinding): RateLimiter => {
    let limiter = bindingLimiters.get(binding);
    if (!limiter) {
      limiter = createBindingRateLimiter(binding, fallbackRateLimiter);
      bindingLimiters.set(binding, limiter);
    }
    return limiter;
  };

  const limitPolicies = (
    env: AppEnv | undefined,
  ): { general: RateLimitPolicy; auto: RateLimitPolicy } | null => {
    if (!rateLimitDefaults) return null;
    return {
      general: {
        max: envPositiveInt(env?.RATE_LIMIT_MAX, rateLimitDefaults.max),
        windowSeconds: envPositiveInt(
          env?.RATE_LIMIT_WINDOW_SECONDS,
          rateLimitDefaults.windowSeconds,
        ),
      },
      auto: {
        max: envPositiveInt(env?.AUTO_RATE_LIMIT_MAX, rateLimitDefaults.autoMax),
        windowSeconds: envPositiveInt(
          env?.AUTO_RATE_LIMIT_WINDOW_SECONDS,
          rateLimitDefaults.autoWindowSeconds,
        ),
      },
    };
  };

  const enforceRateLimit = async (
    ip: string,
    env: AppEnv | undefined,
    scope: 'general' | 'auto',
  ): Promise<RateLimitResult | null> => {
    const policies = limitPolicies(env);
    if (!policies) return null;
    const hasOverride =
      scope === 'auto'
        ? hasPositiveEnvOverride(env?.AUTO_RATE_LIMIT_MAX) ||
          hasPositiveEnvOverride(env?.AUTO_RATE_LIMIT_WINDOW_SECONDS)
        : hasPositiveEnvOverride(env?.RATE_LIMIT_MAX) ||
          hasPositiveEnvOverride(env?.RATE_LIMIT_WINDOW_SECONDS);
    const binding = scope === 'auto' ? env?.AUTO_RATE_LIMIT : env?.RATE_LIMIT;
    const limiter =
      options.rateLimiter ??
      (!hasOverride && binding ? bindingLimiterFor(binding) : fallbackRateLimiter);
    const result = await limiter.check(scope === 'auto' ? `${ip}:auto` : ip, policies[scope]);
    return result.allowed ? null : result;
  };

  const resolveClient = (env: AppEnv | undefined): GitHubClient => {
    if (options.github) return options.github;
    const tokens = env?.GITHUB_TOKENS ? parseTokens(env.GITHUB_TOKENS) : fallbackTokens;
    if (tokens.length === 0) {
      return createGitHubClient({ tokens: [], fetchImpl: options.fetchImpl });
    }
    const key = tokens.join('\n');
    let client = clients.get(key);
    if (!client) {
      client = createGitHubClient({ tokens, fetchImpl: options.fetchImpl });
      clients.set(key, client);
    }
    return client;
  };

  const repoLoader = createGitHubRepoLoader({ cache, resolveClient });

  const handler = async (c: {
    req: { url: string };
    env: AppEnv;
    ip: string;
  }): Promise<Response> => {
    const raw = searchParamsToObject(new URL(c.req.url).searchParams);
    const rawHints = readErrorHints(raw);
    const generalLimited = await enforceRateLimit(c.ip, c.env, 'general');
    if (generalLimited) {
      return svgErrorResponse(
        'Too many requests. Please wait a moment and try again.',
        429,
        rawHints,
        'Too many requests',
        retryHeaders(generalLimited),
      );
    }
    let query: ParsedQuery;
    try {
      query = parseQuery(raw);
    } catch (error) {
      if (error instanceof QueryError) {
        return svgErrorResponse(error.message, 400, rawHints, 'Invalid request');
      }
      return svgErrorResponse('Could not parse request parameters.', 400, rawHints);
    }
    const hints: ErrorHints = { width: query.width, height: query.height, scheme: query.scheme };
    if (query.mode !== 'manual') {
      const autoLimited = await enforceRateLimit(c.ip, c.env, 'auto');
      if (autoLimited) {
        return svgErrorResponse(
          'Too many GitHub skill lookups from this client. Please wait and try again.',
          429,
          hints,
          'Too many requests',
          retryHeaders(autoLimited),
        );
      }
    }

    const cacheKey = await svgCacheKey(query);
    const cachedSvg = await safeCacheGet(cache, cacheKey);
    if (cachedSvg) {
      return new Response(cachedSvg, {
        status: 200,
        headers: {
          'Content-Type': SVG_CONTENT_TYPE,
          'Cache-Control': SVG_CACHE_CONTROL,
          'X-Cache': 'HIT',
        },
      });
    }

    let skills: CloudSkill[];
    if (query.mode === 'manual') {
      skills = query.skills ?? [];
    } else {
      const username = query.username!;
      const reposResult = await repoLoader.load(username, c.env);
      if (!reposResult.ok) {
        return svgErrorResponse(reposResult.message, reposResult.status, hints, reposResult.title);
      }
      skills = aggregateRepos(reposResult.repos, {
        includeForks: query.forks,
        includeTopics: query.topics,
        manual: query.mode === 'hybrid' ? query.skills : undefined,
      });
      if (skills.length === 0) {
        return svgErrorResponse(
          `No languages or topics were found for GitHub user "${username}". Try enabling forks or topics, or use manual mode.`,
          422,
          hints,
          'No skills found',
        );
      }
    }

    let svg: string;
    try {
      const skillsWithAssets = applyQueryAssets(skills, query);
      const assets = await loadDeviconAssets(skillsWithAssets, deviconProvider);
      const rendered = renderScheme({
        skills: skillsWithAssets,
        config: toCloudConfig(query),
        scheme: query.scheme,
        seed: query.seed,
        fonts: options.fonts,
        assets,
      });
      svg = rendered.svg;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to render SVG';
      return svgErrorResponse(message, 500, hints, 'Render failed');
    }

    await safeCacheSet(cache, cacheKey, svg, SVG_TTL_SECONDS);
    return new Response(svg, {
      status: 200,
      headers: {
        'Content-Type': SVG_CONTENT_TYPE,
        'Cache-Control': SVG_CACHE_CONTROL,
        'X-Cache': 'MISS',
      },
    });
  };

  app.get('/api', (c) =>
    handler({ req: { url: c.req.url }, env: c.env, ip: clientIp(c.req.raw.headers) }),
  );
  app.get('/api/cloud', (c) =>
    handler({ req: { url: c.req.url }, env: c.env, ip: clientIp(c.req.raw.headers) }),
  );

  app.get('/health', (c) => {
    const client = resolveClient(c.env);
    const rateLimit = client.getRateLimit();
    return c.json(
      {
        status: 'ok',
        runtime,
        uptime: Math.max(0, Math.floor((now() - startedAt) / 1000)),
        github: {
          rateLimit,
        },
      },
      200,
      {
        'Cache-Control': 'no-store',
      },
    );
  });

  app.get('/api/skills', async (c) => {
    const ip = clientIp(c.req.raw.headers);
    const generalLimited = await enforceRateLimit(ip, c.env, 'general');
    if (generalLimited) {
      return jsonErrorResponse(
        'Too many requests. Please wait a moment and try again.',
        429,
        'Too many requests',
        retryHeaders(generalLimited),
      );
    }
    const autoLimited = await enforceRateLimit(ip, c.env, 'auto');
    if (autoLimited) {
      return jsonErrorResponse(
        'Too many GitHub skill lookups from this client. Please wait and try again.',
        429,
        'Too many requests',
        retryHeaders(autoLimited),
      );
    }
    const raw = searchParamsToObject(new URL(c.req.url).searchParams);
    let query: ParsedQuery;
    try {
      if (!raw.username || raw.username.trim().length === 0) {
        throw new QueryError(['username is required']);
      }
      const input: Record<string, unknown> = { mode: 'auto', username: raw.username };
      if (raw.topics !== undefined) input.topics = raw.topics;
      if (raw.forks !== undefined) input.forks = raw.forks;
      query = parseQuery(input);
    } catch (error) {
      if (error instanceof QueryError) {
        return jsonErrorResponse(error.message, 400, 'Invalid request');
      }
      return jsonErrorResponse('Could not parse request parameters.', 400, 'Invalid request');
    }

    const username = query.username!;
    const reposResult = await repoLoader.load(username, c.env);
    if (!reposResult.ok) {
      return jsonErrorResponse(reposResult.message, reposResult.status, reposResult.title);
    }
    const skills = aggregateRepos(reposResult.repos, {
      includeForks: query.forks,
      includeTopics: query.topics,
    });
    if (skills.length === 0) {
      return jsonErrorResponse(
        `No languages or topics were found for GitHub user "${username}". Try enabling forks or topics, or use manual mode.`,
        422,
        'No skills found',
      );
    }
    return new Response(
      JSON.stringify({
        username,
        skills: skills.map((skill) => ({
          name: skill.name,
          level: skill.level,
          category: skill.category,
        })),
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      },
    );
  });

  app.get('/api/preview', (c) => {
    return new Response(renderPreviewHtml(c.req.url), {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  });

  app.notFound((c) => {
    if (c.req.path.startsWith('/api')) {
      return svgErrorResponse(`Unknown endpoint "${c.req.path}".`, 404, {
        width: 840,
        height: 420,
        scheme: 'light',
      });
    }
    return c.text('Not found', 404);
  });

  app.onError((error, c) => {
    if (c.req.path.startsWith('/api')) {
      return svgErrorResponse(
        error instanceof Error ? error.message : 'Unexpected server error',
        500,
        { width: 840, height: 420, scheme: 'light' },
        'Server error',
      );
    }
    return c.text('Internal server error', 500);
  });

  return app;
}
