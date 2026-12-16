export const DEVICON_VERSION = 'v2.18.0';
export const DEVICON_ICON_BASE_URL = `https://cdn.jsdelivr.net/gh/devicons/devicon@${DEVICON_VERSION}/icons`;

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
}

/**
 * Devicon metadata for the skills offered in the preview dropdowns.
 * Only SVG variants actually published by Devicon are listed.
 */
export const DEVICON_SKILLS: Record<string, DeviconSkillAsset> = {
  Angular: { slug: 'angular', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Ansible: { slug: 'ansible', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  AWS: { slug: 'amazonwebservices', icons: ['original', 'plain', 'line'], texts: [] },
  Azure: { slug: 'azure', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Bun: { slug: 'bun', icons: ['original', 'plain', 'line'], texts: [] },
  C: { slug: 'c', icons: ['original', 'line'], texts: [] },
  'C#': { slug: 'csharp', icons: ['original', 'plain', 'line'], texts: [] },
  'C++': { slug: 'cplusplus', icons: ['original', 'plain', 'line'], texts: [] },
  CSS: { slug: 'css3', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Dart: { slug: 'dart', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Deno: { slug: 'denojs', icons: ['original'], texts: ['original-wordmark'] },
  Django: { slug: 'django', icons: ['plain'], texts: ['plain-wordmark'] },
  Docker: { slug: 'docker', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Elixir: { slug: 'elixir', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Express: { slug: 'express', icons: ['original'], texts: ['original-wordmark'] },
  FastAPI: { slug: 'fastapi', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Flask: { slug: 'flask', icons: ['original'], texts: ['original-wordmark'] },
  Flutter: { slug: 'flutter', icons: ['original', 'plain'], texts: [] },
  GCP: { slug: 'googlecloud', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Git: { slug: 'git', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  'GitHub Actions': { slug: 'githubactions', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Go: { slug: 'go', icons: ['original', 'plain', 'line'], texts: ['original-wordmark'] },
  GraphQL: { slug: 'graphql', icons: ['plain'], texts: ['plain-wordmark'] },
  HTML: { slug: 'html5', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Java: { slug: 'java', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  JavaScript: { slug: 'javascript', icons: ['original', 'plain'], texts: [] },
  Jest: { slug: 'jest', icons: ['plain'], texts: [] },
  Kafka: { slug: 'apachekafka', icons: ['original'], texts: ['original-wordmark'] },
  Kotlin: { slug: 'kotlin', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Kubernetes: { slug: 'kubernetes', icons: ['original', 'plain', 'line'], texts: ['original-wordmark', 'plain-wordmark', 'line-wordmark'] },
  Linux: { slug: 'linux', icons: ['original', 'plain'], texts: [] },
  MongoDB: { slug: 'mongodb', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  MySQL: { slug: 'mysql', icons: ['original'], texts: ['original-wordmark', 'plain-wordmark'] },
  NestJS: { slug: 'nestjs', icons: ['original', 'line'], texts: ['original-wordmark', 'line-wordmark'] },
  'Next.js': { slug: 'nextjs', icons: ['original', 'plain', 'line'], texts: ['original-wordmark', 'line-wordmark'] },
  Nginx: { slug: 'nginx', icons: ['original'], texts: [] },
  'Node.js': { slug: 'nodejs', icons: ['original', 'plain', 'line'], texts: ['original-wordmark', 'plain-wordmark', 'line-wordmark'] },
  PHP: { slug: 'php', icons: ['original', 'plain'], texts: [] },
  Playwright: { slug: 'playwright', icons: ['original', 'plain'], texts: [] },
  PostgreSQL: { slug: 'postgresql', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Prisma: { slug: 'prisma', icons: ['original'], texts: ['original-wordmark'] },
  PyTorch: { slug: 'pytorch', icons: ['original'], texts: ['original-wordmark', 'plain-wordmark'] },
  Python: { slug: 'python', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  RabbitMQ: { slug: 'rabbitmq', icons: ['original'], texts: ['original-wordmark', 'plain-wordmark'] },
  React: { slug: 'react', icons: ['original'], texts: ['original-wordmark'] },
  'React Native': { slug: 'reactnative', icons: ['original'], texts: ['original-wordmark'] },
  Redis: { slug: 'redis', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Ruby: { slug: 'ruby', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Rust: { slug: 'rust', icons: ['original', 'line'], texts: [] },
  Scala: { slug: 'scala', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  'Spring Boot': { slug: 'spring', icons: ['original'], texts: ['original-wordmark'] },
  SQLite: { slug: 'sqlite', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Svelte: { slug: 'svelte', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  Swift: { slug: 'swift', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  'Tailwind CSS': { slug: 'tailwindcss', icons: ['original'], texts: ['original-wordmark', 'plain-wordmark'] },
  TensorFlow: { slug: 'tensorflow', icons: ['original', 'line'], texts: ['original-wordmark', 'line-wordmark'] },
  Terraform: { slug: 'terraform', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
  TypeScript: { slug: 'typescript', icons: ['original', 'plain'], texts: [] },
  Vite: { slug: 'vite', icons: ['original'], texts: ['original-wordmark'] },
  Vue: { slug: 'vuejs', icons: ['original', 'plain', 'line'], texts: ['original-wordmark', 'plain-wordmark', 'line-wordmark'] },
  Webpack: { slug: 'webpack', icons: ['original', 'plain'], texts: ['original-wordmark', 'plain-wordmark'] },
};

const ASSETS_BY_NAME = new Map<string, DeviconSkillAsset>();
const ASSETS_BY_SLUG = new Map<string, DeviconSkillAsset>();
for (const [name, asset] of Object.entries(DEVICON_SKILLS)) {
  ASSETS_BY_NAME.set(name.toLowerCase(), asset);
  ASSETS_BY_SLUG.set(asset.slug.toLowerCase(), asset);
}

export function getDeviconAssets(skillName: string): DeviconSkillAsset | null {
  const key = skillName.trim().toLowerCase();
  if (!key) return null;
  return ASSETS_BY_NAME.get(key) ?? ASSETS_BY_SLUG.get(key) ?? null;
}

export function deviconVariantLabel(variant: string): string {
  if (variant === 'default') return 'Default';
  return variant
    .split('-')
    .map((part) => (part.length > 0 ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join(' ');
}

function choicesFor(
  skillName: string,
  kind: 'icons' | 'texts',
): ImageChoice[] {
  const choices: ImageChoice[] = [{ value: 'default', label: 'Default' }];
  const asset = getDeviconAssets(skillName);
  if (!asset) return choices;
  for (const variant of asset[kind]) {
    choices.push({
      value: variant,
      label: deviconVariantLabel(variant),
      src: `${DEVICON_ICON_BASE_URL}/${asset.slug}/${asset.slug}-${variant}.svg`,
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

/** Data embedded in the preview page so row skill changes can rebuild options. */
export function deviconClientData(): Record<string, DeviconSkillAsset> {
  const data: Record<string, DeviconSkillAsset> = {};
  for (const [name, asset] of Object.entries(DEVICON_SKILLS)) {
    data[name.toLowerCase()] = asset;
  }
  return data;
}
