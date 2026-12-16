import { describe, expect, it, vi } from 'vitest';
import { createMemoryCache } from '../src/adapters/cache.js';
import { createNodeFontProvider } from '../src/adapters/font-node.js';
import { ERROR_CACHE_CONTROL, SVG_CACHE_CONTROL, createApp, type AppOptions } from '../src/app.js';

const fonts = createNodeFontProvider();

const MANUAL_SKILLS =
  'TypeScript:10,React:9,Next.js:8,Node.js:8,PostgreSQL:7,Docker:7,AWS:6,GraphQL:6,Python:5,Kubernetes:4,Rust:3';

function makeApp(options: Partial<AppOptions> = {}) {
  return createApp({
    fonts,
    runtime: 'docker',
    cache: createMemoryCache(),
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
    expect(svg).toContain('<desc id="desc">Word cloud of 3 skills: TypeScript (10), React (9), Docker (7)</desc>');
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
    const defaultSeed = await makeApp().request(
      apiUrl({ mode: 'manual', skills: MANUAL_SKILLS }),
    );
    expect(await seeded.text()).not.toBe(await defaultSeed.text());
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

    const badWidth = await app.request(
      apiUrl({ mode: 'manual', skills: 'A:5', width: '200' }),
    );
    expect(badWidth.status).toBe(400);
    expect(await badWidth.text()).toContain('width');

    const badSkills = await app.request(
      apiUrl({ mode: 'manual', skills: 'React,Bad:x' }),
    );
    expect(badSkills.status).toBe(400);
    const badSkillsText = await badSkills.text();
    expect(badSkillsText).toContain('Name:Level');
    expect(badSkillsText).toContain('must be an integer from 1 to 10');

    const badTheme = await app.request(
      apiUrl({ mode: 'manual', skills: 'A:5', theme: 'neon' }),
    );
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

    const dark = await app.request(
      apiUrl({ mode: 'auto', username: 'alice', scheme: 'dark' }),
    );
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
    const notFoundRes = await appNotFound.request(
      apiUrl({ mode: 'auto', username: 'ghost' }),
    );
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
    expect(html).toContain('<select id="mode">');
    expect(html).toContain('id="username"');
    expect(html).toContain('id="skills-list"');
    expect(html).not.toContain('id="exclude"');
    expect(html).not.toContain('Exclude');
    expect(html).toContain('id="add-skill"');
    expect(html).toContain('id="skill-row-template"');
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
    // Every skill box has Icon and Text checkboxes and image selectors.
    expect(list.match(/class="asset-field"/g)).toHaveLength(2);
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
    expect(list).not.toContain('checked>');
    // The template row carries the same blank controls for newly added skills.
    const templateHtml = html.slice(html.indexOf('<template id="skill-row-template"'));
    expect(templateHtml).toContain('<input class="icon-toggle" type="checkbox"> Icon');
    expect(templateHtml).toContain('<input class="text-toggle" type="checkbox"> Text');
    expect(templateHtml).toContain('<select class="icon-select asset-select" aria-label="Icon image" disabled>');
    expect(templateHtml).toContain('<select class="text-select asset-select" aria-label="Text image" disabled>');
    expect(html).toContain("removeAttribute('src')");
    expect(html).toContain('id="random-seed"');
    expect(html).toContain('>Random</button>');
    expect(html).toContain('getRandomValues');
    expect(html).toContain("closest('.remove-skill')");
    expect(html).toContain('.remove-skill { padding: 2px 0; line-height: 1.4; background: transparent; border-color: transparent;');
    expect(html).toContain('.remove-skill:hover { background: #eaeef2;');
    expect(html).toContain('.asset-select:disabled { background: #f6f8fa; color: #8c959f;');
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).toContain('Copy README snippet');
    // Client script keeps image options in sync with the selected skill and checkbox state.
    expect(html).toContain('var DEVICON_ASSETS = ');
    expect(html).toContain('cdn.jsdelivr.net/gh/devicons/devicon@v2.18.0/icons');
    expect(html).toContain("setAssetOptions(row.querySelector('.icon-select'), 'icon', skillName)");
    expect(html).toContain("row.querySelector('.icon-select').disabled = !row.querySelector('.icon-toggle').checked");
    expect(html).toContain("row.querySelector('.text-select').disabled = !row.querySelector('.text-toggle').checked");
    expect(html).toContain("target.classList.contains('icon-toggle')");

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
    expect(assetsList.match(/class="icon-select[^"]*" aria-label="Icon image" disabled>/g)).toHaveLength(3);
    expect(assetsList.match(/class="text-select[^"]*" aria-label="Text image" disabled>/g)).toHaveLength(3);

    const prefilled = await app.request(
      'http://localhost/api/preview?mode=auto&username=%22%3E%3Cscript%3Ealert(1)%3C/script%3E&theme=warm-earth&scheme=dark',
    );
    const prefilledHtml = await prefilled.text();
    expect(prefilledHtml).toContain('value="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"');
    expect(prefilledHtml).not.toContain('"><script>alert(1)');
    expect(prefilledHtml).toContain('<option value="warm-earth" selected>');
    expect(prefilledHtml).toContain('<option value="dark" selected>');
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
