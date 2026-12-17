import { DEVICON_ALT_ALIASES, DEVICON_CATALOG } from './devicon-data.js';
import { computeSvgContentBounds, parseViewBox, type SvgBounds } from './svg-bounds.js';

export const DEVICON_VERSION = 'v2.18.0';
export const DEVICON_ICON_BASE_URL = `https://cdn.jsdelivr.net/gh/devicons/devicon@${DEVICON_VERSION}/icons`;

/** Devicon skill asset metadata keyed by its display name. */
export interface DeviconSkillAsset {
  slug: string;
  /** Non-wordmark Devicon SVG variants (icons). */
  icons: readonly string[];
  /** Wordmark Devicon SVG variants (text images). */
  texts: readonly string[];
}

export interface ImageChoice {
  value: string;
  label: string;
  /** Devicon CDN URL for a concrete variant; omitted for Default. */
  src?: string;
  /** Devicon canonical slug for option metadata. */
  slug?: string;
}

export interface DeviconAssetRequest {
  slug: string;
  variant: string;
  key: string;
}

export interface LoadedDeviconAsset {
  slug: string;
  variant: string;
  viewBox: string;
  /** ViewBox width and height in user units. */
  width: number;
  height: number;
  /** Visual bounds in SVG user coordinates (trimmed, or the full viewBox). */
  bounds: SvgBounds;
  /** Visual width / height (from trimmed bounds when available). */
  aspectRatio: number;
  /** Inner SVG markup, without the outer <svg> element. */
  body: string;
}

export type DeviconAssetMap = ReadonlyMap<string, LoadedDeviconAsset>;

export interface DeviconAssetProvider {
  get(slug: string, variant: string): Promise<LoadedDeviconAsset | null>;
}

/**
 * Preserve the friendly names already offered by the preview while the
 * remaining Devicon catalog uses its canonical names with light formatting.
 */
const SKILL_LABELS: Record<string, string> = {
  angular: 'Angular',
  ansible: 'Ansible',
  amazonwebservices: 'AWS',
  azure: 'Azure',
  bun: 'Bun',
  c: 'C',
  csharp: 'C#',
  cplusplus: 'C++',
  css3: 'CSS',
  dart: 'Dart',
  denojs: 'Deno',
  django: 'Django',
  docker: 'Docker',
  elixir: 'Elixir',
  express: 'Express',
  fastapi: 'FastAPI',
  flask: 'Flask',
  flutter: 'Flutter',
  googlecloud: 'GCP',
  git: 'Git',
  github: 'GitHub',
  gitlab: 'GitLab',
  githubactions: 'GitHub Actions',
  bash: 'Bash',
  firebase: 'Firebase',
  jquery: 'jQuery',
  bootstrap: 'Bootstrap',
  vscode: 'VS Code',
  visualstudio: 'Visual Studio',
  androidstudio: 'Android Studio',
  intellij: 'IntelliJ',
  webstorm: 'WebStorm',
  phpstorm: 'PhpStorm',
  pycharm: 'PyCharm',
  rubymine: 'RubyMine',
  goland: 'GoLand',
  clion: 'CLion',
  rider: 'Rider',
  xcode: 'Xcode',
  npm: 'npm',
  yarn: 'Yarn',
  pnpm: 'pnpm',
  socketio: 'Socket.io',
  threejs: 'Three.js',
  d3js: 'D3.js',
  nuxtjs: 'Nuxt.js',
  vuejs: 'Vue',
  nextjs: 'Next.js',
  nodejs: 'Node.js',
  reactnative: 'React Native',
  tailwindcss: 'Tailwind CSS',
  apachekafka: 'Kafka',
  spring: 'Spring Boot',
  objectivec: 'Objective-C',
  microsoftsqlserver: 'Microsoft SQL Server',
  dotnetcore: '.NET Core',
  aspnetcore: 'ASP.NET Core',
  fsharp: 'F#',
  alpinejs: 'Alpine.js',
  angularjs: 'AngularJS',
  angularmaterial: 'Angular Material',
  apacheairflow: 'Apache Airflow',
  apachespark: 'Apache Spark',
  apacheignite: 'Apache Ignite',
  adonisjs: 'AdonisJS',
  aftereffects: 'After Effects',
  premieraftereffects: 'After Effects',
  premierepro: 'Premiere Pro',
  photoshop: 'Photoshop',
  illustrator: 'Illustrator',
  xd: 'Adobe XD',
  ansys: 'Ansys',
  antdesign: 'Ant Design',
  go: 'Go',
  graphql: 'GraphQL',
  html5: 'HTML',
  java: 'Java',
  javascript: 'JavaScript',
  jest: 'Jest',
  kotlin: 'Kotlin',
  kubernetes: 'Kubernetes',
  linux: 'Linux',
  mongodb: 'MongoDB',
  mysql: 'MySQL',
  nestjs: 'NestJS',
  nginx: 'Nginx',
  php: 'PHP',
  playwright: 'Playwright',
  postgresql: 'PostgreSQL',
  prisma: 'Prisma',
  pytorch: 'PyTorch',
  python: 'Python',
  rabbitmq: 'RabbitMQ',
  react: 'React',
  redis: 'Redis',
  ruby: 'Ruby',
  rust: 'Rust',
  scala: 'Scala',
  sqlite: 'SQLite',
  svelte: 'Svelte',
  swift: 'Swift',
  tensorflow: 'TensorFlow',
  terraform: 'Terraform',
  typescript: 'TypeScript',
  vite: 'Vite',
  webpack: 'Webpack',
};
function formatSlugLabel(slug: string): string {
  const known = SKILL_LABELS[slug];
  if (known) return known;
  return slug.length > 0 ? slug.charAt(0).toUpperCase() + slug.slice(1) : slug;
}

function normalizeLookupKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9+#]/g, '');
}

/** All Devicon skills keyed by their selectable display name. */
export const DEVICON_SKILLS: Record<string, DeviconSkillAsset> = {};
const ASSETS_BY_LOOKUP = new Map<string, DeviconSkillAsset>();
const ASSETS_BY_SLUG = new Map<string, DeviconSkillAsset>();

function registerLookup(key: string, asset: DeviconSkillAsset | null): void {
  if (!asset) return;
  const lower = key.trim().toLowerCase();
  if (lower && !ASSETS_BY_LOOKUP.has(lower)) ASSETS_BY_LOOKUP.set(lower, asset);
  const normalized = normalizeLookupKey(key);
  if (normalized && !ASSETS_BY_LOOKUP.has(normalized)) ASSETS_BY_LOOKUP.set(normalized, asset);
}

for (const [slug, entry] of Object.entries(DEVICON_CATALOG)) {
  const asset: DeviconSkillAsset = {
    slug,
    icons: [...entry.icons],
    texts: [...entry.texts],
  };
  ASSETS_BY_SLUG.set(slug.toLowerCase(), asset);
  registerLookup(slug, asset);
  const label = formatSlugLabel(slug);
  if (!(label in DEVICON_SKILLS)) DEVICON_SKILLS[label] = asset;
  registerLookup(label, asset);
}
for (const [alias, slug] of Object.entries(DEVICON_ALT_ALIASES)) {
  registerLookup(alias, ASSETS_BY_SLUG.get(slug.toLowerCase()) ?? null);
}

/** Skills kept from the earlier preview list that have no Devicon asset. */
export const EXTRA_SKILL_NAMES = ['CI/CD', 'Machine Learning', 'REST'] as const;

export const DEVICON_SKILL_NAMES = Object.keys(DEVICON_SKILLS).sort((a, b) => a.localeCompare(b));

/** Skill names available in the preview dropdown: the full Devicon catalog plus extras. */
export const PREVIEW_SKILL_NAMES = [...DEVICON_SKILL_NAMES, ...EXTRA_SKILL_NAMES].sort((a, b) =>
  a.localeCompare(b),
);

export function getDeviconAssets(skillName: string): DeviconSkillAsset | null {
  const raw = skillName.trim();
  if (!raw) return null;
  return (
    ASSETS_BY_LOOKUP.get(raw.toLowerCase()) ??
    ASSETS_BY_LOOKUP.get(normalizeLookupKey(raw)) ??
    ASSETS_BY_SLUG.get(raw.toLowerCase()) ??
    null
  );
}

export function deviconVariantLabel(variant: string): string {
  if (variant === 'default') return 'Default';
  return variant
    .split('-')
    .map((part) => (part.length > 0 ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join(' ');
}

function choicesFor(skillName: string, kind: 'icons' | 'texts'): ImageChoice[] {
  const choices: ImageChoice[] = [{ value: 'default', label: 'Default' }];
  const asset = getDeviconAssets(skillName);
  if (!asset) return choices;
  for (const variant of asset[kind]) {
    choices.push({
      value: variant,
      label: deviconVariantLabel(variant),
      src: `${DEVICON_ICON_BASE_URL}/${asset.slug}/${asset.slug}-${variant}.svg`,
      slug: asset.slug,
    });
  }
  return choices;
}

/** Icon image choices for a skill; unknown skills only offer Default. */
export function iconChoices(skillName: string): ImageChoice[] {
  return choicesFor(skillName, 'icons');
}

/** Text/wordmark image choices for a skill; no wordmark means Default only. */
export function textChoices(skillName: string): ImageChoice[] {
  return choicesFor(skillName, 'texts');
}

/** Resolve a checkbox/variant selection into the concrete Devicon asset to load. */
export function resolveDeviconAssetRequest(
  skillName: string,
  kind: 'icons' | 'texts',
  choice: string,
): DeviconAssetRequest | null {
  const asset = getDeviconAssets(skillName);
  if (!asset) return null;
  if (kind === 'icons') {
    if (asset.icons.length === 0) return null;
    const variant =
      choice === '' || choice === 'default' || !asset.icons.includes(choice)
        ? asset.icons[0]!
        : choice;
    return { slug: asset.slug, variant, key: `${asset.slug}:${variant}` };
  }
  // Default text is the existing font-rendered skill name; no asset needed.
  if (choice === '' || choice === 'default' || !asset.texts.includes(choice)) return null;
  return { slug: asset.slug, variant: choice, key: `${asset.slug}:${choice}` };
}

export function deviconAssetUrl(slug: string, variant: string): string {
  return `${DEVICON_ICON_BASE_URL}/${slug}/${slug}-${variant}.svg`;
}

/**
 * Prefix ids and classes so embedded SVGs from different Devicon assets cannot
 * collide with each other (or with the word-cloud's own `w0` path ids).
 */
function namespaceSvgBody(body: string, prefix: string): string {
  const ids = new Set<string>();
  const classes = new Set<string>();
  for (const match of body.matchAll(/\sid\s*=\s*(["'])([^"']+)\1/g)) ids.add(match[2]!);
  for (const match of body.matchAll(/\sclass\s*=\s*(["'])([^"']+)\1/g)) {
    for (const token of match[2]!.split(/\s+/)) {
      if (token) classes.add(token);
    }
  }
  if (ids.size === 0 && classes.size === 0) return body;
  const prefixId = (id: string): string => `${prefix}-${id}`;
  const prefixClass = (cls: string): string => `${prefix}-${cls}`;
  let result = body;
  if (ids.size > 0) {
    result = result.replace(
      /(\s)id\s*=\s*(["'])([^"']+)\2/g,
      (_match, space: string, quote: string, id: string) =>
        `${space}id=${quote}${prefixId(id)}${quote}`,
    );
    result = result.replace(
      /\burl\(\s*(["']?)#([^)"'\s]+)\1\s*\)/g,
      (_match, quote: string, id: string) =>
        `url(${quote}#${ids.has(id) ? prefixId(id) : id}${quote})`,
    );
    result = result.replace(
      /\b((?:xlink:)?href)\s*=\s*(["'])#([^"']+)\2/g,
      (_match, attr: string, quote: string, id: string) =>
        `${attr}=${quote}#${ids.has(id) ? prefixId(id) : id}${quote}`,
    );
  }
  if (classes.size > 0) {
    result = result.replace(
      /(\s)class\s*=\s*(["'])([^"']*)\2/g,
      (_match, space: string, quote: string, value: string) => {
        const tokens = value
          .split(/\s+/)
          .map((token) => (classes.has(token) ? prefixClass(token) : token));
        return `${space}class=${quote}${tokens.join(' ')}${quote}`;
      },
    );
  }
  result = result.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_match, open, css, close) => {
    let scoped = css as string;
    for (const id of ids) scoped = scoped.split(`#${id}`).join(`#${prefixId(id)}`);
    for (const cls of classes) scoped = scoped.split(`.${cls}`).join(`.${prefixClass(cls)}`);
    return `${open}${scoped}${close}`;
  });
  return result;
}

/** Parse a Devicon SVG into reusable geometry + inner markup. */
export function parseDeviconSvg(
  svgText: string,
  slug: string,
  variant: string,
): LoadedDeviconAsset | null {
  const match = svgText.match(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/i);
  if (!match) return null;
  const attrs = match[1] ?? '';
  const rawBody = (match[2] ?? '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    // Devicon SVGs that use <use> may rely on xmlns:xlink declared on their
    // root; the embedded fragment keeps the outer document root, so use href.
    .replace(/\bxlink:href\s*=/gi, 'href=')
    .trim();
  if (!rawBody) return null;
  const prefix = `dv-${slug}-${variant}`.replace(/[^a-zA-Z0-9_-]/g, '-');
  const body = namespaceSvgBody(rawBody, prefix);

  const viewBoxMatch = attrs.match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
  const widthMatch = attrs.match(/\bwidth\s*=\s*["']([\d.]+)(?:px)?["']/i);
  const heightMatch = attrs.match(/\bheight\s*=\s*["']([\d.]+)(?:px)?["']/i);
  let viewBox = viewBoxMatch?.[1]?.trim() ?? '';
  let width = widthMatch ? Number(widthMatch[1]) : 0;
  let height = heightMatch ? Number(heightMatch[1]) : 0;

  const parsedViewBox = viewBox ? parseViewBox(viewBox) : null;
  if (parsedViewBox) {
    width = parsedViewBox.width;
    height = parsedViewBox.height;
  }
  if (!(width > 0) || !(height > 0)) {
    width = width > 0 ? width : 128;
    height = height > 0 ? height : 128;
  }
  if (!viewBox) viewBox = `0 0 ${width} ${height}`;
  const viewBoxBounds: SvgBounds = parsedViewBox ?? { x: 0, y: 0, width, height };
  const contentBounds = computeSvgContentBounds(body);
  const bounds = contentBounds ?? viewBoxBounds;
  return {
    slug,
    variant,
    viewBox,
    width,
    height,
    bounds,
    aspectRatio: bounds.width / bounds.height,
    body,
  };
}

export function createFetchDeviconAssetProvider(
  options: {
    fetchImpl?: typeof fetch;
    baseUrl?: string;
  } = {},
): DeviconAssetProvider {
  const baseUrl = options.baseUrl ?? DEVICON_ICON_BASE_URL;
  const fetchFn: typeof fetch =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  const cache = new Map<string, Promise<LoadedDeviconAsset | null>>();

  return {
    get(slug: string, variant: string): Promise<LoadedDeviconAsset | null> {
      const key = `${slug}:${variant}`;
      const cached = cache.get(key);
      if (cached) return cached;
      const request = (async () => {
        try {
          const response = await fetchFn(`${baseUrl}/${slug}/${slug}-${variant}.svg`);
          if (!response.ok) return null;
          return parseDeviconSvg(await response.text(), slug, variant);
        } catch {
          return null;
        }
      })();
      cache.set(key, request);
      void request.then((asset) => {
        if (!asset) cache.delete(key);
      });
      return request;
    },
  };
}

/** Data embedded in the preview page so row skill changes can rebuild options. */
export function deviconClientData(): Record<string, DeviconSkillAsset> {
  const data: Record<string, DeviconSkillAsset> = {};
  const add = (key: string, asset: DeviconSkillAsset): void => {
    const lower = key.trim().toLowerCase();
    if (lower && !(lower in data)) data[lower] = asset;
    const normalized = normalizeLookupKey(key);
    if (normalized && !(normalized in data)) data[normalized] = asset;
  };
  for (const [name, asset] of Object.entries(DEVICON_SKILLS)) {
    add(name, asset);
    add(asset.slug, asset);
  }
  for (const [alias, slug] of Object.entries(DEVICON_ALT_ALIASES)) {
    const asset = ASSETS_BY_SLUG.get(slug.toLowerCase());
    if (asset) add(alias, asset);
  }
  return data;
}
