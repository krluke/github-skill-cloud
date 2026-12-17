import { describe, expect, it, vi } from 'vitest';
import { createMemoryCache } from '../src/adapters/cache.js';
import { createNodeFontProvider } from '../src/adapters/font-node.js';
import { ERROR_CACHE_CONTROL, SVG_CACHE_CONTROL, createApp, type AppOptions } from '../src/app.js';
import { parseDeviconSvg, type DeviconAssetProvider } from '../src/devicon.js';

const fonts = createNodeFontProvider();

const MANUAL_SKILLS =
  'TypeScript:10,React:9,Next.js:8,Node.js:8,PostgreSQL:7,Docker:7,AWS:6,GraphQL:6,Python:5,Kubernetes:4,Rust:3';

function makeApp(options: Partial<AppOptions> = {}) {
  return createApp({
    fonts,
    runtime: 'docker',
    cache: createMemoryCache(),
    rateLimit: false,
    ...options,
  });
}

function apiUrl(params: Record<string, string>, path = '/api'): string {
  const search = new URLSearchParams(params).toString();
  return `http://localhost${path}${search ? `?${search}` : ''}`;
}

const GITHUB_DATA = {
  data: {
    user: {
      repositories: {
        nodes: [
          {
            name: 'app',
            isFork: false,
            languages: {
              edges: [
                { size: 100_000, node: { name: 'TypeScript' } },
                { size: 1_000, node: { name: 'CSS' } },
              ],
            },
            repositoryTopics: {
              nodes: [{ topic: { name: 'react' } }, { topic: { name: 'docker' } }],
            },
          },
          {
            name: 'forked',
            isFork: true,
            languages: { edges: [{ size: 50_000, node: { name: 'Rust' } }] },
            repositoryTopics: { nodes: [] },
          },
        ],
      },
    },
    rateLimit: { limit: 5000, remaining: 4321, resetAt: '2026-12-17T00:00:00.000Z', cost: 1 },
  },
};

function fakeGraphQL(
  payload: unknown = GITHUB_DATA,
  options: { status?: number; headers?: Record<string, string>; throws?: Error } = {},
) {
  const mock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
    if (options.throws) throw options.throws;
    return new Response(JSON.stringify(payload), {
      status: options.status ?? 200,
      headers: { 'Content-Type': 'application/json', ...options.headers },
    });
  });
  return { fetchImpl: mock as unknown as typeof fetch, mock };
}

function fillColors(svg: string): string[] {
  return [...svg.matchAll(/fill="([^"]+)"/g)].map((match) => match[1]!);
}

function fakeDeviconProvider() {
  const assets = new Map([
    [
      'react:original',
      parseDeviconSvg(
        '<svg viewBox="0 0 128 128"><circle id="atom" cx="64" cy="64" r="11"/></svg>',
        'react',
        'original',
      )!,
    ],
    [
      'react:original-wordmark',
      parseDeviconSvg(
        '<svg viewBox="0 0 128 64"><path id="wordmark" d="M0 0h10v10z"/></svg>',
        'react',
        'original-wordmark',
      )!,
    ],
    [
      'typescript:plain',
      parseDeviconSvg(
        '<svg viewBox="0 0 128 128"><rect id="ts" width="128" height="128"/></svg>',
        'typescript',
        'plain',
      )!,
    ],
  ]);
  const get = vi.fn(
    async (slug: string, variant: string) => assets.get(`${slug}:${variant}`) ?? null,
  );
  const provider: DeviconAssetProvider = { get };
  return { provider, get };
}

describe('GET /api and /api/cloud', () => {
  it('renders a manual-mode path SVG with cache and content headers', async () => {
    const app = makeApp();
    const res = await app.request(
      apiUrl({ mode: 'manual', skills: 'TypeScript:10,React:9,Docker:7' }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe(SVG_CACHE_CONTROL);
    expect(res.headers.get('x-cache')).toBe('MISS');

    const svg = await res.text();
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(svg).toContain('viewBox="0 0 840 420"');
    expect(svg).toContain('<defs>');
    expect(svg).toContain('<path id="w0"');
    expect(svg).toContain('<use href="#w0"');
    expect(svg).not.toContain('<text');
    expect(svg).toContain(
      '<desc id="desc">Word cloud of 3 skills: TypeScript (10), React (9), Docker (7)</desc>',
    );
    expect(fillColors(svg)[0]).toBe('#E04F3E');
  });

  it('supports /api/cloud as an alias', async () => {
    const app = makeApp();
    const params = { mode: 'manual', skills: 'TypeScript:10,React:9' };
    const apiRes = await app.request(apiUrl(params, '/api'));
    const aliasRes = await app.request(apiUrl(params, '/api/cloud'));
    expect(aliasRes.status).toBe(200);
    expect(await aliasRes.text()).toBe(await apiRes.text());
  });

  it('applies theme, scheme, shape, dimensions, font, and seed parameters', async () => {
    const app = makeApp();
    const res = await app.request(
      apiUrl({
        mode: 'manual',
        skills: MANUAL_SKILLS,
        theme: 'monochrome',
        scheme: 'dark',
        shape: 'ellipse',
        width: '600',
        height: '300',
        font: 'sans',
        seed: '7',
      }),
    );
    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(svg).toContain('viewBox="0 0 600 300"');
    expect(svg).toContain('width="600" height="300"');
    // monochrome dark primary accent
    expect(fillColors(svg)[0]).toBe('#F9FAFB');
    expect(svg).not.toContain('<text');

    const rect = await makeApp().request(
      apiUrl({
        mode: 'manual',
        skills: MANUAL_SKILLS,
        shape: 'rectangle',
        width: '600',
        height: '300',
      }),
    );
    const ellipse = await makeApp().request(
      apiUrl({
        mode: 'manual',
        skills: MANUAL_SKILLS,
        shape: 'ellipse',
        width: '600',
        height: '300',
      }),
    );
    expect(await ellipse.text()).not.toBe(await rect.text());

    const seeded = await makeApp().request(
      apiUrl({ mode: 'manual', skills: MANUAL_SKILLS, seed: '7' }),
    );
    const defaultSeed = await makeApp().request(apiUrl({ mode: 'manual', skills: MANUAL_SKILLS }));
    expect(await seeded.text()).not.toBe(await defaultSeed.text());
  });

  it('maps size to a 2:1 canvas and shifts the cloud with x/y offsets', async () => {
    const app = makeApp();
    const base = await app.request(
      apiUrl({ mode: 'manual', skills: 'TypeScript:10,React:9', size: '600' }),
    );
    expect(base.status).toBe(200);
    const baseSvg = await base.text();
    expect(baseSvg).toContain('viewBox="0 0 600 300"');
    expect(baseSvg).toContain('width="600" height="300"');

    // Equivalent legacy dimensions hit the same cache entry.
    const legacy = await app.request(
      apiUrl({ mode: 'manual', skills: 'TypeScript:10,React:9', width: '600', height: '300' }),
    );
    expect(legacy.headers.get('x-cache')).toBe('HIT');
    expect(await legacy.text()).toBe(baseSvg);

    const shifted = await app.request(
      apiUrl({
        mode: 'manual',
        skills: 'TypeScript:10,React:9',
        size: '600',
        x: '10',
        y: '-20',
      }),
    );
    expect(shifted.status).toBe(200);
    expect(shifted.headers.get('x-cache')).toBe('MISS');
    const shiftedSvg = await shifted.text();
    expect(shiftedSvg).not.toBe(baseSvg);

    const firstTranslate = (svg: string): [number, number] => {
      const match = svg.match(/transform="translate\(([-\d.]+) ([-\d.]+)\)/);
      if (!match) throw new Error('missing placement transform');
      return [Number(match[1]), Number(match[2])];
    };
    const [baseX, baseY] = firstTranslate(baseSvg);
    const [shiftedX, shiftedY] = firstTranslate(shiftedSvg);
    // 10% of 600px width -> +60px; -20% of 300px height -> -60px.
    expect(shiftedX - baseX).toBeCloseTo(60, 1);
    expect(shiftedY - baseY).toBeCloseTo(-60, 1);

    const badSize = await app.request(apiUrl({ mode: 'manual', skills: 'React:9', size: '300' }));
    expect(badSize.status).toBe(400);
    expect(await badSize.text()).toContain('size');
  });

  it('caches SVG responses and normalizes equivalent queries', async () => {
    const app = makeApp();
    const params = { mode: 'manual', skills: 'TypeScript:10,React:9' };
    const first = await app.request(apiUrl(params));
    expect(first.headers.get('x-cache')).toBe('MISS');
    const body = await first.text();

    const second = await app.request(apiUrl(params));
    expect(second.headers.get('x-cache')).toBe('HIT');
    expect(second.headers.get('cache-control')).toBe(SVG_CACHE_CONTROL);
    expect(await second.text()).toBe(body);

    // Same normalized query with explicit defaults.
    const normalized = await app.request(
      apiUrl({
        mode: 'manual',
        skills: 'TypeScript:10,React:9',
        theme: 'coral-navy',
        scheme: 'light',
        shape: 'rectangle',
        width: '840',
        height: '420',
        font: 'condensed',
        seed: '42',
      }),
    );
    expect(normalized.headers.get('x-cache')).toBe('HIT');
    expect(await normalized.text()).toBe(body);
  });

  it('embeds selected Devicon icons and wordmarks in the SVG', async () => {
    const { provider, get } = fakeDeviconProvider();
    const app = makeApp({ devicon: provider });
    const params = {
      mode: 'manual',
      skills: 'React:9,TypeScript:10',
      icons: 'React:original,TypeScript:plain',
      texts: 'React:original-wordmark',
    };
    const res = await app.request(apiUrl(params));
    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(get).toHaveBeenCalledWith('react', 'original');
    expect(get).toHaveBeenCalledWith('react', 'original-wordmark');
    expect(get).toHaveBeenCalledWith('typescript', 'plain');
    expect(svg).toContain('id="dv-react-original-atom"');
    expect(svg).toContain('id="dv-react-original-wordmark-wordmark"');
    expect(svg).toContain('id="dv-typescript-plain-ts"');
    expect(svg).toContain('<g transform="translate(');
    // Every placement is artwork, so no outlined text defs are needed.
    expect(svg).not.toContain('<defs>');
    expect(svg).not.toContain('<use href="#w');

    // The cache key includes asset selections.
    const hit = await app.request(apiUrl(params));
    expect(hit.headers.get('x-cache')).toBe('HIT');
    expect(await hit.text()).toBe(svg);
    expect(get).toHaveBeenCalledTimes(3);

    const changed = await app.request(
      apiUrl({
        mode: 'manual',
        skills: 'React:9,TypeScript:10',
        icons: 'React:default,TypeScript:plain',
        texts: 'React:original-wordmark',
      }),
    );
    expect(changed.status).toBe(200);
    expect(changed.headers.get('x-cache')).toBe('MISS');
    expect(await changed.text()).toContain('id="dv-react-original-atom"');
    // Default resolved to the same React original icon for the new cache entry.
    expect(get).toHaveBeenCalledWith('react', 'original');
  });

  it('renders wordmark-only and icon-plus-default-text combinations', async () => {
    const { provider, get } = fakeDeviconProvider();
    const app = makeApp({ devicon: provider });

    const wordmarkOnly = await app.request(
      apiUrl({ mode: 'manual', skills: 'React:9', texts: 'React:original-wordmark' }),
    );
    expect(wordmarkOnly.status).toBe(200);
    const wordmarkSvg = await wordmarkOnly.text();
    expect(wordmarkSvg).toContain('id="dv-react-original-wordmark-wordmark"');
    expect(wordmarkSvg).not.toContain('id="dv-react-original-atom"');

    const iconDefault = await app.request(
      apiUrl({ mode: 'manual', skills: 'React:9', icons: 'React:default' }),
    );
    expect(iconDefault.status).toBe(200);
    const iconSvg = await iconDefault.text();
    expect(get).toHaveBeenCalledWith('react', 'original');
    expect(iconSvg).toContain('id="dv-react-original-atom"');
    // Icon plus Default text keeps the outlined skill name inside the artwork.
    expect(iconSvg).toContain('<path d="');
    expect(iconSvg).not.toContain('<defs>');
  });

  it('falls back to text when a Devicon asset cannot be loaded and rejects invalid variants', async () => {
    const fallbackApp = makeApp({
      devicon: {
        async get() {
          return null;
        },
      },
    });
    const withMissing = await fallbackApp.request(
      apiUrl({ mode: 'manual', skills: 'React:9', icons: 'React:original' }),
    );
    const plain = await fallbackApp.request(apiUrl({ mode: 'manual', skills: 'React:9' }));
    expect(withMissing.status).toBe(200);
    expect(await withMissing.text()).toBe(await plain.text());

    const app = makeApp();
    const badIcon = await app.request(
      apiUrl({ mode: 'manual', skills: 'React:9', icons: 'React:line' }),
    );
    expect(badIcon.status).toBe(400);
    expect(await badIcon.text()).toContain('has no icon variant');

    const badText = await app.request(
      apiUrl({ mode: 'manual', skills: 'TypeScript:10', texts: 'TypeScript:original-wordmark' }),
    );
    expect(badText.status).toBe(400);
    expect(await badText.text()).toContain('has no text image variant');
  });

  it('applies custom colors only to Default text and includes them in the cache key', async () => {
    const { provider, get } = fakeDeviconProvider();
    const app = makeApp({ devicon: provider });
    const params = {
      mode: 'manual',
      skills: 'React:9,TypeScript:10',
      textColors: 'React:#ff0000,TypeScript:00aa88',
    };
    const res = await app.request(apiUrl(params));
    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(svg).toContain('fill="#ff0000"');
    expect(svg).toContain('fill="#00aa88"');
    expect(fillColors(svg)).toContain('#ff0000');
    expect(fillColors(svg)).toContain('#00aa88');

    const hit = await app.request(apiUrl(params));
    expect(hit.headers.get('x-cache')).toBe('HIT');
    expect(await hit.text()).toBe(svg);

    const changed = await app.request(
      apiUrl({ ...params, textColors: 'React:#00ff00,TypeScript:#00aa88' }),
    );
    expect(changed.status).toBe(200);
    expect(changed.headers.get('x-cache')).toBe('MISS');
    expect(await changed.text()).toContain('fill="#00ff00"');

    // Wordmarks replace Default text, so custom Default text colors are ignored.
    const wordmark = await app.request(
      apiUrl({
        mode: 'manual',
        skills: 'React:9',
        texts: 'React:original-wordmark',
        textColors: 'React:#ff0000',
      }),
    );
    expect(wordmark.status).toBe(200);
    const wordmarkSvg = await wordmark.text();
    expect(wordmarkSvg).toContain('id="dv-react-original-wordmark-wordmark"');
    expect(wordmarkSvg).not.toContain('#ff0000');

    // Icon + Default text keeps the custom colored outlined label.
    const iconDefault = await app.request(
      apiUrl({
        mode: 'manual',
        skills: 'React:9',
        icons: 'React:original',
        textColors: 'React:#123456',
      }),
    );
    expect(iconDefault.status).toBe(200);
    const iconSvg = await iconDefault.text();
    expect(iconSvg).toContain('id="dv-react-original-atom"');
    expect(iconSvg).toContain('fill="#123456"');
    expect(get).toHaveBeenCalledWith('react', 'original');

    const badColor = await app.request(
      apiUrl({ mode: 'manual', skills: 'React:9', textColors: 'React:not-a-color' }),
    );
    expect(badColor.status).toBe(400);
    expect(await badColor.text()).toContain('must be a hex color');
  });

  it('returns styled SVG errors with clean headers for invalid queries', async () => {
    const app = makeApp();
    const res = await app.request(
      apiUrl({ mode: 'auto', scheme: 'dark', width: '500', height: '300' }),
    );
    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe(ERROR_CACHE_CONTROL);
    const svg = await res.text();
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('viewBox="0 0 500 300"');
    expect(svg).toContain('Invalid request');
    expect(svg).toContain('<desc id="desc">');
    expect(svg).toContain('mode=auto requires the');
    expect(svg).toContain('&quot;username&quot;');
    // dark error card background
    expect(svg).toContain('fill="#0d1117"');
  });

  it('reports invalid dimensions, skills, theme, and manual glyph coverage', async () => {
    const app = makeApp();

    const badWidth = await app.request(apiUrl({ mode: 'manual', skills: 'A:5', width: '200' }));
    expect(badWidth.status).toBe(400);
    expect(await badWidth.text()).toContain('width');

    const badSkills = await app.request(apiUrl({ mode: 'manual', skills: 'React,Bad:x' }));
    expect(badSkills.status).toBe(400);
    const badSkillsText = await badSkills.text();
    expect(badSkillsText).toContain('Name:Level');
    expect(badSkillsText).toContain('must be an integer from 1 to 10');

    const badTheme = await app.request(apiUrl({ mode: 'manual', skills: 'A:5', theme: 'neon' }));
    expect(badTheme.status).toBe(400);
    expect(await badTheme.text()).toContain('theme');

    const cjk = await app.request(apiUrl({ mode: 'manual', skills: '開発:5' }));
    expect(cjk.status).toBe(500);
    expect(cjk.headers.get('cache-control')).toBe(ERROR_CACHE_CONTROL);
    const cjkSvg = await cjk.text();
    expect(cjkSvg).toContain('Render failed');
    expect(cjkSvg).toContain('does not cover');
  });
});

describe('GitHub mode, caching, and health', () => {
  it('fetches GitHub data once for both schemes and caches raw user data across visual params', async () => {
    const { fetchImpl, mock } = fakeGraphQL();
    const app = makeApp({ tokens: ['tok-1'], fetchImpl });

    const light = await app.request(apiUrl({ mode: 'auto', username: 'Alice' }));
    expect(light.status).toBe(200);
    expect(light.headers.get('x-cache')).toBe('MISS');
    const lightSvg = await light.text();
    expect(fillColors(lightSvg)[0]).toBe('#E04F3E');
    expect(lightSvg).toContain('TypeScript (10)');
    expect(lightSvg).toContain('CSS (');
    expect(lightSvg).toContain('react (');
    // Forked-only language is excluded by default.
    expect(lightSvg).not.toContain('Rust (');
    expect(mock).toHaveBeenCalledTimes(1);
    const [endpoint, init] = mock.mock.calls[0]!;
    expect(endpoint).toBe('https://api.github.com/graphql');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer tok-1');
    expect(JSON.parse(String(init?.body)).variables).toEqual({ login: 'alice' });

    const dark = await app.request(apiUrl({ mode: 'auto', username: 'alice', scheme: 'dark' }));
    expect(dark.status).toBe(200);
    expect(dark.headers.get('x-cache')).toBe('MISS');
    const darkSvg = await dark.text();
    expect(fillColors(darkSvg)[0]).toBe('#FF6B5B');
    // Light/dark share geometry; only fills differ.
    expect(fillColors(lightSvg)).not.toEqual(fillColors(darkSvg));
    // Raw GitHub data was cached per username.
    expect(mock).toHaveBeenCalledTimes(1);

    // Same query hits the SVG cache.
    const again = await app.request(apiUrl({ mode: 'auto', username: 'Alice' }));
    expect(again.headers.get('x-cache')).toBe('HIT');
    expect(await again.text()).toBe(lightSvg);
    expect(mock).toHaveBeenCalledTimes(1);

    // Visual/filter changes reuse the cached raw GitHub data.
    const filtered = await app.request(
      apiUrl({
        mode: 'auto',
        username: 'alice',
        topics: 'false',
        forks: 'true',
      }),
    );
    expect(filtered.status).toBe(200);
    const filteredSvg = await filtered.text();
    expect(filteredSvg).toContain('CSS (');
    expect(filteredSvg).not.toContain('react (');
    expect(filteredSvg).toContain('Rust (');
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('merges manual overrides in hybrid mode', async () => {
    const { fetchImpl } = fakeGraphQL();
    const app = makeApp({ tokens: ['tok'], fetchImpl });
    const res = await app.request(
      apiUrl({
        mode: 'hybrid',
        username: 'bob',
        skills: 'TypeScript:2,Rust:10',
      }),
    );
    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(svg).toContain('Rust (10)');
    expect(svg).toContain('TypeScript (2)');
    expect(svg).not.toContain('TypeScript (10)');
    expect(svg).toContain('CSS (');
  });

  it('serves graceful SVG errors for GitHub failures without caching them', async () => {
    const notFound = fakeGraphQL({
      errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a User' }],
    });
    const appNotFound = makeApp({ tokens: ['t'], fetchImpl: notFound.fetchImpl });
    const notFoundRes = await appNotFound.request(apiUrl({ mode: 'auto', username: 'ghost' }));
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get('cache-control')).toBe(ERROR_CACHE_CONTROL);
    expect(notFoundRes.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    const notFoundSvg = await notFoundRes.text();
    expect(notFoundSvg).toContain('GitHub user not found');
    expect(notFoundSvg).toContain('was not found');
    await appNotFound.request(apiUrl({ mode: 'auto', username: 'ghost' }));
    expect(notFound.mock).toHaveBeenCalledTimes(2);

    // Missing tokens -> actionable auth fallback SVG.
    const noTokens = fakeGraphQL();
    const appNoTokens = makeApp({ fetchImpl: noTokens.fetchImpl });
    const authRes = await appNoTokens.request(apiUrl({ mode: 'auto', username: 'alice' }));
    expect(authRes.status).toBe(503);
    const authSvg = await authRes.text();
    expect(authSvg).toContain('GitHub is not configured');
    expect(authSvg).toContain('GITHUB_TOKENS');
    expect(authSvg).toContain('mode=manual');
    expect(noTokens.mock).not.toHaveBeenCalled();

    // Exhausted rate limits.
    const rateLimit = fakeGraphQL(
      { message: 'API rate limit exceeded' },
      { status: 403, headers: { 'x-ratelimit-remaining': '0' } },
    );
    const appRate = makeApp({ tokens: ['t1', 't2'], fetchImpl: rateLimit.fetchImpl });
    const rateRes = await appRate.request(apiUrl({ mode: 'auto', username: 'alice' }));
    expect(rateRes.status).toBe(503);
    const rateSvg = await rateRes.text();
    expect(rateSvg).toContain('GitHub rate limit reached');
    expect(rateSvg).toContain('rate limit exhausted');
    expect(rateLimit.mock).toHaveBeenCalledTimes(2);

    // Upstream server and network failures.
    const serverError = fakeGraphQL({ message: 'boom' }, { status: 500 });
    const appServer = makeApp({ tokens: ['t'], fetchImpl: serverError.fetchImpl });
    const serverRes = await appServer.request(apiUrl({ mode: 'auto', username: 'alice' }));
    expect(serverRes.status).toBe(502);
    expect(await serverRes.text()).toContain('GitHub request failed');

    const network = fakeGraphQL(undefined, { throws: new TypeError('network down') });
    const appNetwork = makeApp({ tokens: ['t'], fetchImpl: network.fetchImpl });
    const networkRes = await appNetwork.request(apiUrl({ mode: 'auto', username: 'alice' }));
    expect(networkRes.status).toBe(502);
    expect(await networkRes.text()).toContain('GitHub request failed');

    // Empty repositories -> helpful 422 fallback.
    const empty = fakeGraphQL({
      data: { user: { repositories: { nodes: [] } }, rateLimit: null },
    });
    const appEmpty = makeApp({ tokens: ['t'], fetchImpl: empty.fetchImpl });
    const emptyRes = await appEmpty.request(apiUrl({ mode: 'auto', username: 'nobody' }));
    expect(emptyRes.status).toBe(422);
    const emptySvg = await emptyRes.text();
    expect(emptySvg).toContain('No skills found');
    expect(emptySvg).toContain('No languages or topics were found');
  });

  it('reports health, runtime, uptime, and GitHub quota', async () => {
    let time = 1_000_000;
    const { fetchImpl, mock } = fakeGraphQL();
    const app = makeApp({ tokens: ['t'], fetchImpl, now: () => time });

    const before = await app.request('http://localhost/health');
    expect(before.status).toBe(200);
    expect(before.headers.get('cache-control')).toBe('no-store');
    expect(await before.json()).toEqual({
      status: 'ok',
      runtime: 'docker',
      uptime: 0,
      github: { rateLimit: null },
    });

    await app.request(apiUrl({ mode: 'auto', username: 'alice' }));
    time += 45_000;
    const after = await app.request('http://localhost/health');
    expect(await after.json()).toEqual({
      status: 'ok',
      runtime: 'docker',
      uptime: 45,
      github: {
        rateLimit: {
          remaining: 4321,
          limit: 5000,
          resetAt: '2026-12-17T00:00:00.000Z',
        },
      },
    });
    expect(mock).toHaveBeenCalledTimes(1);

    const workerApp = makeApp({ runtime: 'workers' });
    const workerHealth = await workerApp.request('http://localhost/health');
    expect(await workerHealth.json()).toMatchObject({ runtime: 'workers' });
  });
});

describe('GET /api/skills', () => {
  it('returns detected skills and levels, sharing cached raw GitHub data', async () => {
    const { fetchImpl, mock } = fakeGraphQL();
    const app = makeApp({ tokens: ['tok-1'], fetchImpl });

    const res = await app.request('http://localhost/api/skills?username=Alice');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      username: 'alice',
      skills: [
        { name: 'TypeScript', level: 10, category: 'language' },
        { name: 'docker', level: 5, category: 'topic' },
        { name: 'react', level: 5, category: 'topic' },
        { name: 'CSS', level: 1, category: 'language' },
      ],
    });
    expect(mock).toHaveBeenCalledTimes(1);

    // Rendering the SVG for the same user reuses the cached raw repo data.
    const svgRes = await app.request(apiUrl({ mode: 'auto', username: 'alice' }));
    expect(svgRes.status).toBe(200);
    expect(mock).toHaveBeenCalledTimes(1);

    // Topics/forks filters also reuse the cached raw data.
    const filtered = await app.request(
      'http://localhost/api/skills?username=alice&topics=false&forks=true',
    );
    expect(filtered.status).toBe(200);
    expect(await filtered.json()).toEqual({
      username: 'alice',
      skills: [
        { name: 'TypeScript', level: 10, category: 'language' },
        { name: 'Rust', level: 9, category: 'language' },
        { name: 'CSS', level: 1, category: 'language' },
      ],
    });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('returns JSON errors for invalid requests and GitHub failures', async () => {
    const missing = await makeApp().request('http://localhost/api/skills');
    expect(missing.status).toBe(400);
    expect(missing.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await missing.json()).toMatchObject({
      title: 'Invalid request',
      error: expect.stringContaining('username is required'),
    });

    const invalid = await makeApp().request('http://localhost/api/skills?username=bad_name');
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      title: 'Invalid request',
      error: expect.stringContaining('not a valid GitHub username'),
    });

    const badFilter = await makeApp().request(
      'http://localhost/api/skills?username=alice&topics=maybe',
    );
    expect(badFilter.status).toBe(400);
    expect(await badFilter.json()).toMatchObject({
      title: 'Invalid request',
      error: expect.stringContaining('topics'),
    });

    const noTokens = fakeGraphQL();
    const auth = await makeApp({ fetchImpl: noTokens.fetchImpl }).request(
      'http://localhost/api/skills?username=alice',
    );
    expect(auth.status).toBe(503);
    expect(await auth.json()).toMatchObject({
      title: 'GitHub is not configured',
      error: expect.stringContaining('GITHUB_TOKENS'),
    });
    expect(noTokens.mock).not.toHaveBeenCalled();

    const notFoundFetch = fakeGraphQL({
      errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a User' }],
    });
    const notFound = await makeApp({
      tokens: ['t'],
      fetchImpl: notFoundFetch.fetchImpl,
    }).request('http://localhost/api/skills?username=ghost');
    expect(notFound.status).toBe(404);
    expect(await notFound.json()).toMatchObject({ title: 'GitHub user not found' });

    const emptyFetch = fakeGraphQL({
      data: { user: { repositories: { nodes: [] } }, rateLimit: null },
    });
    const empty = await makeApp({ tokens: ['t'], fetchImpl: emptyFetch.fetchImpl }).request(
      'http://localhost/api/skills?username=nobody',
    );
    expect(empty.status).toBe(422);
    expect(await empty.json()).toMatchObject({ title: 'No skills found' });
  });
});

describe('preview and routing', () => {
  it('serves an interactive preview page and escapes prefilled values', async () => {
    const app = makeApp();
    const res = await app.request('http://localhost/api/preview');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const html = await res.text();
    const skillsListHtml = (source: string): string => {
      const start = source.indexOf('<div id="skills-list"');
      const end = source.indexOf('<template id="skill-row-template"', start);
      return start >= 0 && end > start ? source.slice(start, end) : '';
    };
    expect(html).not.toContain('id="mode"');
    expect(html).not.toContain('manual (skills only)');
    expect(html).toContain('id="username"');
    expect(html).toContain('id="skills-list"');
    expect(html).not.toContain('id="exclude"');
    expect(html).not.toContain('Exclude');
    expect(html).toContain('id="add-skill"');
    expect(html).toContain('id="skill-row-template"');
    // Width and height are unified into a Size slider with X/Y position sliders.
    expect(html).not.toContain('<input id="width"');
    expect(html).not.toContain('<input id="height"');
    expect(html).toContain('<label for="size">Size</label>');
    expect(html).toContain(
      '<input id="size" type="range" min="400" max="1200" step="10" value="840">',
    );
    expect(html).toContain('<output id="size-value" for="size">840 × 420</output>');
    expect(html).toContain('<label for="x">X position</label>');
    expect(html).toContain(
      '<input id="x" type="range" min="-50" max="50" step="1" value="0" title="Horizontal position offset from center">',
    );
    expect(html).toContain('<output id="x-value" for="x">0%</output>');
    expect(html).toContain('<label for="y">Y position</label>');
    expect(html).toContain(
      '<input id="y" type="range" min="-50" max="50" step="1" value="0" title="Vertical position offset from center">',
    );
    expect(html).toContain('<output id="y-value" for="y">0%</output>');
    expect(html).toContain('id="skills-status"');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-describedby="skills-status"');
    expect(html).toContain('Choose parameters, then copy the snippet into your profile README.');
    expect(html).not.toContain('Manual mode works without a server token');
    expect(html).toContain('Enter a GitHub username to load detected skills and levels');
    // Skills render as name + level dropdown rows instead of a comma-separated field.
    expect(html).not.toContain('id="skills"');
    // The preview starts with a blank slate: one empty skill row, no defaults.
    const list = skillsListHtml(html);
    expect(list.match(/class="skill-row"/g)).toHaveLength(1);
    expect(list.match(/<select class="skill-name"/g)).toHaveLength(1);
    expect(list.match(/<select class="skill-level"/g)).toHaveLength(1);
    expect(list.match(/class="remove-skill"/g)).toHaveLength(1);
    expect(list.match(/>X<\/button>/g)).toHaveLength(1);
    // The remove button sits to the left of the skill name select.
    expect(list).toContain(
      '>X</button><select class="skill-name" aria-label="Skill name"><option value="" selected>Select skill</option>',
    );
    expect(list).not.toContain('<option value="TypeScript" selected>TypeScript</option>');
    expect(list).not.toContain('<option value="PostgreSQL" selected>PostgreSQL</option>');
    expect(list).not.toContain('<option value="10" selected>10</option>');
    expect(list).toContain('<option value="5" selected>5</option>');
    expect(list).toContain('<option value="1">1</option>');
    // Every skill box has Icon and Text checkboxes, image selectors, and a text color input.
    expect(list.match(/class="asset-field[^"]*"/g)).toHaveLength(2);
    expect(list).toContain('<input class="icon-toggle" type="checkbox"> Icon');
    expect(list).toContain('<input class="text-toggle" type="checkbox"> Text');
    expect(list).toContain(
      '<select class="icon-select asset-select" aria-label="Icon image" disabled>' +
        '<option value="default" selected>Default</option></select>',
    );
    expect(list).toContain(
      '<select class="text-select asset-select" aria-label="Text image" disabled>' +
        '<option value="default" selected>Default</option></select>',
    );
    // The text color input sits next to the Text checkbox and is enabled for Default text.
    expect(list).toContain(
      '<div class="asset-field asset-field-text"><div class="text-asset-controls">' +
        '<label class="asset-toggle"><input class="text-toggle" type="checkbox"> Text</label>' +
        '<input class="text-color" type="color" value="#1f2328" aria-label="Default text color" title="Default text color">' +
        '</div><select class="text-select asset-select" aria-label="Text image" disabled>' +
        '<option value="default" selected>Default</option></select></div>',
    );
    expect(html).toContain('.asset-field-text { grid-template-columns: 72px minmax(0, 1fr); }');
    expect(html).toContain('.asset-toggle input[type="checkbox"] { width: 14px; height: 14px;');
    expect(html).toContain('.text-color { width: 14px; height: 14px;');
    expect(list).not.toContain('checked>');
    expect(list).not.toContain('data-customized="true"');
    // The template row carries the same blank controls for newly added skills.
    const templateHtml = html.slice(html.indexOf('<template id="skill-row-template"'));
    expect(templateHtml).toContain('<input class="icon-toggle" type="checkbox"> Icon');
    expect(templateHtml).toContain('<input class="text-toggle" type="checkbox"> Text');
    expect(templateHtml).toContain(
      '<select class="icon-select asset-select" aria-label="Icon image" disabled>',
    );
    expect(templateHtml).toContain(
      '<select class="text-select asset-select" aria-label="Text image" disabled>',
    );
    // Skill dropdowns cover the full Devicon catalog plus the legacy extra names.
    const templateSkillSelect = templateHtml.slice(
      templateHtml.indexOf('<select class="skill-name"'),
      templateHtml.indexOf('</select>', templateHtml.indexOf('<select class="skill-name"')),
    );
    expect(templateSkillSelect.match(/<option value=/g)?.length ?? 0).toBeGreaterThan(650);
    expect(templateSkillSelect).toContain('<option value="Bash">Bash</option>');
    expect(templateSkillSelect).toContain('<option value="Firebase">Firebase</option>');
    expect(templateSkillSelect).toContain('<option value="CI/CD">CI/CD</option>');
    expect(html).toContain("removeAttribute('src')");
    expect(html).toContain('id="random-seed"');
    expect(html).toContain('>Random</button>');
    expect(html).toContain('getRandomValues');
    expect(html).toContain("closest('.remove-skill')");
    expect(html).toContain(
      '.remove-skill { padding: 2px 0; line-height: 1.4; background: transparent; border-color: transparent;',
    );
    expect(html).toContain('.remove-skill:hover { background: #eaeef2;');
    expect(html).toContain('.asset-select:disabled { background: #f6f8fa; color: #8c959f;');
    expect(html).toContain('prefers-color-scheme: dark');
    // The copied snippet is a single <picture> element (no duplicate Markdown image)
    // and always points its two sources at the matching color scheme.
    expect(html).toContain("lightParams.set('scheme', 'light')");
    expect(html).toContain("darkParams.set('scheme', 'dark')");
    expect(html).toContain("'</picture>'");
    expect(html).not.toContain('![GitHub Skill Cloud]');
    expect(html).toContain('Copy README snippet');
    // The cloud is shown inside a GitHub profile README-style Skills section that
    // supports light and dark schemes (no avatar or unrelated profile bio text).
    expect(html).toContain('class="preview card" id="preview"');
    expect(html).toContain(
      '<div class="profile-preview" id="profile-preview" aria-label="Skill cloud embedded in a GitHub profile README">',
    );
    expect(html).toContain('<h2 class="profile-preview-heading">Skills</h2>');
    expect(html).toContain('<hr class="profile-preview-rule">');
    expect(html).toContain(
      '.profile-preview { border: 1px solid #d0d7de; border-radius: 6px; background: #fff; color: #1f2328;',
    );
    expect(html).toContain(
      '.profile-preview-rule { margin: 0 0 16px; border: 0; border-top: 1px solid #d0d7de; }',
    );
    expect(html).toContain(
      '.preview.dark .profile-preview { border-color: #30363d; background: #0d1117; color: #e6edf3; }',
    );
    expect(html).toContain('.preview.dark .profile-preview-rule { border-top-color: #30363d; }');
    expect(html).toContain(
      '.preview img { display: block; width: 100%; max-width: 100%; height: auto; border: 0; border-radius: 0; background: transparent; }',
    );
    expect(html).not.toContain('I use NixOS btw');
    expect(html).not.toContain('profile-picture');
    // Client script keeps image options in sync with the selected skill and checkbox state.
    expect(html).toContain('var DEVICON_ASSETS = ');
    expect(html).toContain('cdn.jsdelivr.net/gh/devicons/devicon@v2.18.0/icons');
    expect(html).toContain("setAssetOptions(row.querySelector('.icon-select'), 'icon', skillName)");
    expect(html).toContain(
      "row.querySelector('.icon-select').disabled = !row.querySelector('.icon-toggle').checked",
    );
    expect(html).toContain(
      "row.querySelector('.text-select').disabled = !row.querySelector('.text-toggle').checked",
    );
    expect(html).toContain("target.classList.contains('icon-toggle')");
    expect(html).toContain('function deviconAssetFor(skillName)');
    expect(html).toContain('function collectAssets(kind)');
    expect(html).toContain("params.set('size', document.getElementById('size').value)");
    expect(html).toContain("params.set('x', document.getElementById('x').value)");
    expect(html).toContain("params.set('y', document.getElementById('y').value)");
    expect(html).toContain('function updateRangeLabels()');
    expect(html).toContain("input.addEventListener('input', updateRangeLabels)");
    expect(html).toContain("params.set('icons', icons)");
    expect(html).toContain("params.set('texts', texts)");
    expect(html).toContain('function collectTextColors()');
    expect(html).toContain("params.set('textColors', textColors)");
    expect(html).toContain("target.classList.contains('text-color')");
    expect(html).toContain("target.setAttribute('data-customized', 'true')");
    // Color dragging fires `input` continuously; updates wait for the final `change` event.
    expect(html).not.toContain("skillsList.addEventListener('input'");
    expect(html).toContain("target.classList.contains('text-select')");
    // Entering a username fetches /api/skills and populates the skill boxes.
    expect(html).toContain("base + '/skills?username=' + encodeURIComponent(username)");
    expect(html).toContain('function loadUsernameSkills(reapplyLoaded)');
    expect(html).toContain('function applyLoadedSkills(skills)');
    expect(html).toContain('function replaceSkillRows(rows)');
    expect(html).toContain('function autoModeActive()');
    expect(html).toContain("params.set('mode', auto ? 'auto' : 'manual')");
    expect(html).toContain('function markSkillsCustomized()');
    expect(html).toContain('skillsCustomized = false;');
    expect(html).toContain("topicsInput.addEventListener('change', onSourceFilterChange)");
    expect(html).toContain("forksInput.addEventListener('change', onSourceFilterChange)");
    expect(html).toContain("usernameInput.addEventListener('input'");
    expect(html).toContain(
      'if (usernameInput.value.trim()) {\n    loadUsernameSkills();\n  } else {',
    );
    expect(html).not.toContain('modeSelect');
    expect(html).toContain('loadedSkills = skills;');
    expect(html).toContain('syncRowAssets(row, true)');
    expect(html).toContain('if (seq !== loadSeq) return false;');

    // Prefilled skill rows expose the matching Devicon variants per skill.
    const assets = await app.request(
      'http://localhost/api/preview?mode=manual&skills=React:9,TypeScript:10,AWS:6',
    );
    const assetsHtml = await assets.text();
    const assetsList = skillsListHtml(assetsHtml);
    expect(assetsList.match(/class="skill-row"/g)).toHaveLength(3);
    const iconSelects = [
      ...assetsList.matchAll(/<select class="icon-select[^"]*"[^>]*>(.*?)<\/select>/g),
    ].map((match) => match[1]!);
    const textSelects = [
      ...assetsList.matchAll(/<select class="text-select[^"]*"[^>]*>(.*?)<\/select>/g),
    ].map((match) => match[1]!);
    expect(iconSelects).toHaveLength(3);
    expect(textSelects).toHaveLength(3);
    // React: original icon + original wordmark.
    expect(iconSelects[0]).toContain('<option value="default" selected>Default</option>');
    expect(iconSelects[0]).toContain(
      '<option value="original" data-src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.18.0/icons/react/react-original.svg">Original</option>',
    );
    expect(textSelects[0]).toContain('<option value="default" selected>Default</option>');
    expect(textSelects[0]).toContain(
      '<option value="original-wordmark" data-src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.18.0/icons/react/react-original-wordmark.svg">Original Wordmark</option>',
    );
    // TypeScript has icons but no Devicon wordmark/text image.
    expect(iconSelects[1]).toContain('<option value="original"');
    expect(textSelects[1]).toBe('<option value="default" selected>Default</option>');
    // AWS has icons but no Devicon wordmark/text image.
    expect(iconSelects[2]).toContain('<option value="original"');
    expect(textSelects[2]).toBe('<option value="default" selected>Default</option>');
    // All image selectors start disabled and Default is selected.
    expect(
      assetsList.match(/class="icon-select[^"]*" aria-label="Icon image" disabled>/g),
    ).toHaveLength(3);
    expect(
      assetsList.match(/class="text-select[^"]*" aria-label="Text image" disabled>/g),
    ).toHaveLength(3);

    // Prefilled icon/text selections restore checkboxes, enabled selects, and chosen variants.
    const selected = await app.request(
      'http://localhost/api/preview?mode=manual&skills=React:9,TypeScript:10' +
        '&icons=React:original,TypeScript:plain&texts=React:original-wordmark',
    );
    const selectedList = skillsListHtml(await selected.text());
    expect(selectedList.match(/type="checkbox" checked> Icon/g)).toHaveLength(2);
    expect(selectedList.match(/type="checkbox" checked> Text/g)).toHaveLength(1);
    expect(selectedList).toContain(
      '<select class="icon-select asset-select" aria-label="Icon image">' +
        '<option value="default">Default</option>' +
        '<option value="original" data-src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.18.0/icons/react/react-original.svg" selected>Original</option>' +
        '</select>',
    );
    expect(selectedList).toContain(
      '<select class="text-select asset-select" aria-label="Text image">' +
        '<option value="default">Default</option>' +
        '<option value="original-wordmark" data-src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.18.0/icons/react/react-original-wordmark.svg" selected>Original Wordmark</option>' +
        '</select>',
    );
    expect(selectedList).toContain(
      '<select class="icon-select asset-select" aria-label="Icon image">' +
        '<option value="default">Default</option>' +
        '<option value="original" data-src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.18.0/icons/typescript/typescript-original.svg">Original</option>' +
        '<option value="plain" data-src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.18.0/icons/typescript/typescript-plain.svg" selected>Plain</option>' +
        '</select>',
    );
    expect(selectedList).toContain(
      '<input class="text-toggle" type="checkbox"> Text</label>' +
        '<input class="text-color" type="color" value="#1f2328" aria-label="Default text color" title="Default text color"></div>' +
        '<select class="text-select asset-select" aria-label="Text image" disabled>' +
        '<option value="default" selected>Default</option></select>',
    );
    // The React row has a wordmark selected, so its color input is disabled.
    expect(selectedList).toContain(
      '<input class="text-toggle" type="checkbox" checked> Text</label>' +
        '<input class="text-color" type="color" value="#1f2328" aria-label="Default text color" title="Default text color" disabled></div>' +
        '<select class="text-select asset-select" aria-label="Text image">' +
        '<option value="default">Default</option>' +
        '<option value="original-wordmark" data-src="https://cdn.jsdelivr.net/gh/devicons/devicon@v2.18.0/icons/react/react-original-wordmark.svg" selected>Original Wordmark</option>' +
        '</select>',
    );

    // A checked Text box with Default keeps the text color input enabled.
    const defaultText = await app.request(
      'http://localhost/api/preview?mode=manual&skills=TypeScript:10&texts=TypeScript:default',
    );
    expect(skillsListHtml(await defaultText.text())).toContain(
      '<input class="text-toggle" type="checkbox" checked> Text</label>' +
        '<input class="text-color" type="color" value="#1f2328" aria-label="Default text color" title="Default text color"></div>' +
        '<select class="text-select asset-select" aria-label="Text image">' +
        '<option value="default" selected>Default</option></select>',
    );

    // Prefilled custom text colors restore their value, customized flag, and
    // disabled state when the Text image is a wordmark instead of Default.
    const colored = await app.request(
      'http://localhost/api/preview?mode=manual&skills=React:9,TypeScript:10' +
        '&texts=React:original-wordmark&textColors=React:%23ff0000,TypeScript:00aa88',
    );
    const coloredList = skillsListHtml(await colored.text());
    expect(coloredList).toContain(
      '<input class="text-color" type="color" value="#ff0000" aria-label="Default text color" title="Default text color" data-customized="true" disabled>',
    );
    expect(coloredList).toContain(
      '<input class="text-color" type="color" value="#00aa88" aria-label="Default text color" title="Default text color" data-customized="true">',
    );

    const prefilled = await app.request(
      'http://localhost/api/preview?mode=auto&username=%22%3E%3Cscript%3Ealert(1)%3C/script%3E&theme=warm-earth&scheme=dark',
    );
    const prefilledHtml = await prefilled.text();
    expect(prefilledHtml).toContain('value="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"');
    expect(prefilledHtml).not.toContain('"><script>alert(1)');
    expect(prefilledHtml).toContain('<option value="warm-earth" selected>');
    expect(prefilledHtml).toContain('<option value="dark" selected>');
    // Dark scheme starts the GitHub profile preview in dark mode before JS runs.
    expect(prefilledHtml).toContain('class="preview card dark" id="preview"');

    // Size and position sliders restore prefilled values and their readouts.
    const sized = await app.request(
      'http://localhost/api/preview?mode=manual&skills=TypeScript:10&size=900&x=10&y=-20',
    );
    const sizedHtml = await sized.text();
    expect(sizedHtml).toContain(
      '<input id="size" type="range" min="400" max="1200" step="10" value="900">',
    );
    expect(sizedHtml).toContain('<output id="size-value" for="size">900 × 450</output>');
    expect(sizedHtml).toContain(
      '<input id="x" type="range" min="-50" max="50" step="1" value="10" title="Horizontal position offset from center">',
    );
    expect(sizedHtml).toContain('<output id="x-value" for="x">10%</output>');
    expect(sizedHtml).toContain(
      '<input id="y" type="range" min="-50" max="50" step="1" value="-20" title="Vertical position offset from center">',
    );
    expect(sizedHtml).toContain('<output id="y-value" for="y">-20%</output>');

    // Legacy width URLs still open the preview with the linked Size value.
    const legacy = await app.request(
      'http://localhost/api/preview?mode=manual&skills=TypeScript:10&width=600&height=300',
    );
    expect(await legacy.text()).toContain(
      '<input id="size" type="range" min="400" max="1200" step="10" value="600">',
    );
    // Even a manual/hybrid URL with no skills keeps one editable row available.
    expect(skillsListHtml(prefilledHtml).match(/class="skill-row"/g)).toHaveLength(1);

    const escapedSkill = await app.request(
      'http://localhost/api/preview?mode=manual&skills=%22%3E%3Cscript%3Ealert(1)%3C/script%3E:8',
    );
    const escapedSkillHtml = await escapedSkill.text();
    expect(escapedSkillHtml).toContain(
      'value="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;" selected',
    );
    expect(escapedSkillHtml).not.toContain('"><script>alert(1)');
  });

  it('returns an SVG error for unknown API routes and plain 404 elsewhere', async () => {
    const app = makeApp();
    const apiRes = await app.request('http://localhost/api/unknown');
    expect(apiRes.status).toBe(404);
    expect(apiRes.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(await apiRes.text()).toContain('Unknown endpoint');

    const other = await app.request('http://localhost/nope');
    expect(other.status).toBe(404);
    expect(await other.text()).toBe('Not found');
  });

  it('rate limits repeated requests with Retry-After headers', async () => {
    const app = makeApp({
      rateLimit: { max: 2, windowSeconds: 60, autoMax: 1, autoWindowSeconds: 60 },
    });
    const url = apiUrl({ mode: 'manual', skills: 'TypeScript:10,React:9' });
    expect((await app.request(url)).status).toBe(200);
    expect((await app.request(url)).status).toBe(200);
    const limited = await app.request(url);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await limited.text()).toContain('Too many requests');

    const github = fakeGraphQL();
    const autoApp = makeApp({
      tokens: ['t'],
      fetchImpl: github.fetchImpl,
      rateLimit: { max: 100, windowSeconds: 60, autoMax: 1, autoWindowSeconds: 60 },
    });
    expect(
      (await autoApp.request(apiUrl({ mode: 'auto', username: 'alice', scheme: 'light' }))).status,
    ).toBe(200);
    const autoLimited = await autoApp.request(
      apiUrl({ mode: 'auto', username: 'alice', scheme: 'dark' }),
    );
    expect(autoLimited.status).toBe(429);
    expect(autoLimited.headers.get('retry-after')).toBeTruthy();
  });

  it('honors rate limit env overrides from the request environment', async () => {
    const app = makeApp({
      rateLimit: { max: 2, windowSeconds: 60, autoMax: 1, autoWindowSeconds: 60 },
    });
    const url = apiUrl({ mode: 'manual', skills: 'TypeScript:10' });
    const env = { RATE_LIMIT_MAX: '1' } as never;
    const headersA = { 'x-forwarded-for': '198.51.100.10' };
    expect((await app.request(url, { headers: headersA }, env)).status).toBe(200);
    expect((await app.request(url, { headers: headersA }, env)).status).toBe(429);
    // Invalid or non-positive overrides fall back to the configured defaults.
    const lenient = { RATE_LIMIT_MAX: 'nope' } as never;
    const headersB = { 'x-forwarded-for': '198.51.100.11' };
    expect((await app.request(url, { headers: headersB }, lenient)).status).toBe(200);
    expect((await app.request(url, { headers: headersB }, lenient)).status).toBe(200);
    expect((await app.request(url, { headers: headersB }, lenient)).status).toBe(429);
  });

  it('uses Cloudflare Workers Rate Limiting bindings when present', async () => {
    const binding = {
      limit: vi
        .fn()
        .mockResolvedValueOnce({ success: true })
        .mockResolvedValueOnce({ success: false }),
    };
    const app = makeApp({
      runtime: 'workers',
      rateLimit: { max: 2, windowSeconds: 60, autoMax: 1, autoWindowSeconds: 60 },
    });
    const url = apiUrl({ mode: 'manual', skills: 'TypeScript:10' });
    const headers = { 'cf-connecting-ip': '203.0.113.20' };
    const env = { RATE_LIMIT: binding } as never;

    expect((await app.request(url, { headers }, env)).status).toBe(200);
    const limited = await app.request(url, { headers }, env);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('60');
    expect(binding.limit).toHaveBeenCalledWith({ key: '203.0.113.20' });
  });

  it('honors RATE_LIMIT_* overrides instead of the Workers binding', async () => {
    const binding = {
      limit: vi.fn(async () => ({ success: false })),
    };
    const app = makeApp({
      runtime: 'workers',
      rateLimit: { max: 2, windowSeconds: 60, autoMax: 1, autoWindowSeconds: 60 },
    });
    const url = apiUrl({ mode: 'manual', skills: 'TypeScript:10' });
    const headers = { 'cf-connecting-ip': '203.0.113.21' };
    const env = { RATE_LIMIT: binding, RATE_LIMIT_MAX: '1' } as never;

    expect((await app.request(url, { headers }, env)).status).toBe(200);
    expect((await app.request(url, { headers }, env)).status).toBe(429);
    expect(binding.limit).not.toHaveBeenCalled();
  });

  it('still serves SVGs when cache reads and writes throw', async () => {
    const brokenCache = {
      async get(): Promise<string | null> {
        throw new Error('cache down');
      },
      async set(): Promise<void> {
        throw new Error('cache down');
      },
    };
    const app = makeApp({ cache: brokenCache });
    const res = await app.request(apiUrl({ mode: 'manual', skills: 'TypeScript:10,React:9' }));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('<svg');
  });
});
