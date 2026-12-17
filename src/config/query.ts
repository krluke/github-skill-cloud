import { z } from 'zod';
import { getDeviconAssets } from '../devicon.js';
import { normalizeHexColor } from '../util.js';
import { THEME_NAMES } from './themes.js';

export const QUERY_MODES = ['auto', 'manual', 'hybrid'] as const;
export type QueryMode = (typeof QUERY_MODES)[number];

export const QUERY_SCHEMES = ['light', 'dark'] as const;
export type QueryScheme = (typeof QUERY_SCHEMES)[number];

export const QUERY_SHAPES = ['rectangle', 'ellipse'] as const;
export type QueryShape = (typeof QUERY_SHAPES)[number];

export const QUERY_FONTS = ['condensed', 'sans', 'mono'] as const;
export type QueryFont = (typeof QUERY_FONTS)[number];

/** The combined `size` parameter keeps canvas width and height at this fixed ratio. */
export const CANVAS_ASPECT_RATIO = 2;

export const API_LIMITS = {
  width: { min: 400, max: 1200, default: 840 },
  height: { min: 200, max: 800, default: 420 },
  size: { min: 400, max: 1200, default: 840 },
  x: { min: -50, max: 50, default: 0 },
  y: { min: -50, max: 50, default: 0 },
  seed: { min: 0, max: 0xffffffff, default: 42 },
} as const;

export const MAX_QUERY_SKILLS = 50;
export const MAX_SKILL_NAME = 48;

export interface QuerySkill {
  name: string;
  level: number;
}

export interface ParsedQuery {
  mode: QueryMode;
  username?: string;
  skills?: QuerySkill[];
  theme: (typeof THEME_NAMES)[number];
  scheme: QueryScheme;
  shape: QueryShape;
  width: number;
  height: number;
  /** Horizontal cloud offset from center as a percentage of canvas width (-50..50). */
  x: number;
  /** Vertical cloud offset from center as a percentage of canvas height (-50..50). */
  y: number;
  font: QueryFont;
  /** Selected icon variant per lowercase skill name (present when Icon is checked). */
  icons?: Record<string, string>;
  /** Selected text-image variant per lowercase skill name (present when Text is checked). */
  texts?: Record<string, string>;
  /** Custom `#rrggbb` color per lowercase skill name for Default (font-rendered) text. */
  textColors?: Record<string, string>;
  topics: boolean;
  forks: boolean;
  seed: number;
}

export class QueryError extends Error {
  override readonly name = 'QueryError';
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`invalid query parameters:\n${issues.map((issue) => `  ${issue}`).join('\n')}`);
    this.issues = issues;
  }
}

const USERNAME_PATTERN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

function preprocessNumber(value: unknown) {
  if (value === undefined || value === '') return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed);
  }
  return value;
}

function numberParam(min: number, max: number, fallback: number) {
  return z.preprocess(preprocessNumber, z.number().int().min(min).max(max).default(fallback));
}

function optionalNumberParam(min: number, max: number) {
  return z.preprocess(preprocessNumber, z.number().int().min(min).max(max).optional());
}

function booleanParam(fallback: boolean) {
  return z.preprocess((value) => {
    if (value === undefined || value === '') return undefined;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
      if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
    }
    return value;
  }, z.boolean().default(fallback));
}

const rawQuerySchema = z.object({
  username: z.string().trim().max(200).optional(),
  skills: z.string().max(4000).optional(),
  icons: z.string().max(4000).optional(),
  texts: z.string().max(4000).optional(),
  textColors: z.string().max(4000).optional(),
  mode: z.enum(QUERY_MODES).default('auto'),
  theme: z.enum(THEME_NAMES).default('coral-navy'),
  scheme: z.enum(QUERY_SCHEMES).default('light'),
  shape: z.enum(QUERY_SHAPES).default('rectangle'),
  width: numberParam(API_LIMITS.width.min, API_LIMITS.width.max, API_LIMITS.width.default),
  height: numberParam(API_LIMITS.height.min, API_LIMITS.height.max, API_LIMITS.height.default),
  size: optionalNumberParam(API_LIMITS.size.min, API_LIMITS.size.max),
  x: numberParam(API_LIMITS.x.min, API_LIMITS.x.max, API_LIMITS.x.default),
  y: numberParam(API_LIMITS.y.min, API_LIMITS.y.max, API_LIMITS.y.default),
  font: z.enum(QUERY_FONTS).default('condensed'),
  topics: booleanParam(true),
  forks: booleanParam(false),
  seed: numberParam(API_LIMITS.seed.min, API_LIMITS.seed.max, API_LIMITS.seed.default),
});

type RawQuery = z.infer<typeof rawQuerySchema>;

/**
 * Parse a manual skill list: `Name:Level,Name:Level`. Names are split on the
 * LAST colon so labels like `C:Sharp:6` still work. Throws QueryError with all
 * problems so the API can return one clear fallback SVG.
 */
export function parseSkillsParam(text: string): QuerySkill[] {
  const issues: string[] = [];
  const entries = text
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (entries.length === 0) {
    throw new QueryError(['skills must be a comma-separated list of Name:Level pairs']);
  }

  const skills: QuerySkill[] = [];
  const seen = new Set<string>();
  entries.forEach((entry, index) => {
    const separator = entry.lastIndexOf(':');
    if (separator <= 0 || separator === entry.length - 1) {
      issues.push(
        `skills[${index}] "${entry}" must use the Name:Level format (e.g. TypeScript:10)`,
      );
      return;
    }
    const name = entry.slice(0, separator).trim();
    const levelText = entry.slice(separator + 1).trim();
    if (name.length === 0 || name.length > MAX_SKILL_NAME) {
      issues.push(`skills[${index}] name must be 1-${MAX_SKILL_NAME} characters`);
    }
    if (!/^\d+$/.test(levelText)) {
      issues.push(`skills[${index}] level "${levelText}" must be an integer from 1 to 10`);
      return;
    }
    const level = Number(levelText);
    if (level < 1 || level > 10) {
      issues.push(`skills[${index}] level ${level} must be between 1 and 10`);
    }
    const key = name.toLowerCase();
    if (name.length > 0 && seen.has(key)) {
      issues.push(`skills[${index}] duplicate skill name "${name}"`);
    } else if (name.length > 0) {
      seen.add(key);
    }
    if (name.length > 0 && name.length <= MAX_SKILL_NAME && level >= 1 && level <= 10) {
      skills.push({ name, level });
    }
  });

  if (entries.length > MAX_QUERY_SKILLS) {
    issues.push(`skills supports at most ${MAX_QUERY_SKILLS} entries (received ${entries.length})`);
  }
  if (issues.length > 0) throw new QueryError(issues);
  return skills;
}

function parseAssetSelections(text: string, param: 'icons' | 'texts'): Record<string, string> {
  const issues: string[] = [];
  const entries = text
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (entries.length === 0) {
    throw new QueryError([`${param} must be a comma-separated list of Name:Variant pairs`]);
  }
  const selections: Record<string, string> = {};
  entries.forEach((entry, index) => {
    const separator = entry.lastIndexOf(':');
    if (separator <= 0 || separator === entry.length - 1) {
      issues.push(`${param}[${index}] "${entry}" must use the Name:Variant format`);
      return;
    }
    const name = entry.slice(0, separator).trim();
    const variant = entry
      .slice(separator + 1)
      .trim()
      .toLowerCase();
    if (name.length === 0 || name.length > MAX_SKILL_NAME) {
      issues.push(`${param}[${index}] name must be 1-${MAX_SKILL_NAME} characters`);
      return;
    }
    if (!/^(?:default|[a-z0-9]+(?:-[a-z0-9]+)*)$/.test(variant)) {
      issues.push(`${param}[${index}] variant "${variant}" is not a valid Devicon variant`);
      return;
    }
    const asset = getDeviconAssets(name);
    const available = asset ? (param === 'icons' ? asset.icons : asset.texts) : [];
    if (variant !== 'default' && !available.includes(variant)) {
      const kind = param === 'icons' ? 'icon' : 'text image';
      issues.push(
        `${param}[${index}] "${name}" has no ${kind} variant "${variant}" (available: Default${
          available.length > 0 ? `, ${available.join(', ')}` : ''
        })`,
      );
      return;
    }
    const key = name.toLowerCase();
    if (key in selections) {
      issues.push(`${param}[${index}] duplicate skill name "${name}"`);
      return;
    }
    selections[key] = variant;
  });
  if (entries.length > MAX_QUERY_SKILLS) {
    issues.push(
      `${param} supports at most ${MAX_QUERY_SKILLS} entries (received ${entries.length})`,
    );
  }
  if (issues.length > 0) throw new QueryError(issues);
  return selections;
}

function parseTextColorsParam(text: string): Record<string, string> {
  const issues: string[] = [];
  const entries = text
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (entries.length === 0) {
    throw new QueryError(['textColors must be a comma-separated list of Name:Color pairs']);
  }
  const colors: Record<string, string> = {};
  entries.forEach((entry, index) => {
    const separator = entry.lastIndexOf(':');
    if (separator <= 0 || separator === entry.length - 1) {
      issues.push(`textColors[${index}] "${entry}" must use the Name:Color format`);
      return;
    }
    const name = entry.slice(0, separator).trim();
    const colorText = entry.slice(separator + 1).trim();
    if (name.length === 0 || name.length > MAX_SKILL_NAME) {
      issues.push(`textColors[${index}] name must be 1-${MAX_SKILL_NAME} characters`);
      return;
    }
    const color = normalizeHexColor(colorText);
    if (!color) {
      issues.push(
        `textColors[${index}] color "${colorText}" must be a hex color like #ff6b5b or #f6b`,
      );
      return;
    }
    const key = name.toLowerCase();
    if (key in colors) {
      issues.push(`textColors[${index}] duplicate skill name "${name}"`);
      return;
    }
    colors[key] = color;
  });
  if (entries.length > MAX_QUERY_SKILLS) {
    issues.push(
      `textColors supports at most ${MAX_QUERY_SKILLS} entries (received ${entries.length})`,
    );
  }
  if (issues.length > 0) throw new QueryError(issues);
  return colors;
}

/** Validate and normalize raw query parameters (URLSearchParams or plain object). */
export function parseQuery(raw: Record<string, unknown>): ParsedQuery {
  const parsed = rawQuerySchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => {
      const location = issue.path.length > 0 ? issue.path.join('.') : 'query';
      return `${location}: ${issue.message}`;
    });
    throw new QueryError(issues);
  }
  const query: RawQuery = parsed.data;
  const issues: string[] = [];

  let username: string | undefined;
  if (query.username !== undefined && query.username.length > 0) {
    if (!USERNAME_PATTERN.test(query.username)) {
      issues.push(
        `username "${query.username}" is not a valid GitHub username (1-39 letters, digits, or single hyphens)`,
      );
    } else {
      username = query.username.toLowerCase();
    }
  }

  let skills: QuerySkill[] | undefined;
  if (query.skills !== undefined && query.skills.trim().length > 0) {
    try {
      skills = parseSkillsParam(query.skills);
    } catch (error) {
      if (error instanceof QueryError) issues.push(...error.issues);
      else throw error;
    }
  }

  let icons: Record<string, string> | undefined;
  if (query.icons !== undefined && query.icons.trim().length > 0) {
    try {
      icons = parseAssetSelections(query.icons, 'icons');
    } catch (error) {
      if (error instanceof QueryError) issues.push(...error.issues);
      else throw error;
    }
  }
  let texts: Record<string, string> | undefined;
  if (query.texts !== undefined && query.texts.trim().length > 0) {
    try {
      texts = parseAssetSelections(query.texts, 'texts');
    } catch (error) {
      if (error instanceof QueryError) issues.push(...error.issues);
      else throw error;
    }
  }
  let textColors: Record<string, string> | undefined;
  if (query.textColors !== undefined && query.textColors.trim().length > 0) {
    try {
      textColors = parseTextColorsParam(query.textColors);
    } catch (error) {
      if (error instanceof QueryError) issues.push(...error.issues);
      else throw error;
    }
  }

  if ((query.mode === 'auto' || query.mode === 'hybrid') && !username) {
    issues.push(`mode=${query.mode} requires the "username" parameter`);
  }
  if ((query.mode === 'manual' || query.mode === 'hybrid') && !skills) {
    issues.push(`mode=${query.mode} requires the "skills" parameter (Name:Level,...)`);
  }
  if (issues.length > 0) throw new QueryError(issues);

  const width = query.size ?? query.width;
  const height = query.size !== undefined ? query.size / CANVAS_ASPECT_RATIO : query.height;

  return {
    mode: query.mode,
    username,
    skills,
    ...(icons ? { icons } : {}),
    ...(texts ? { texts } : {}),
    ...(textColors ? { textColors } : {}),
    theme: query.theme,
    scheme: query.scheme,
    shape: query.shape,
    width,
    height,
    x: query.x,
    y: query.y,
    font: query.font,
    topics: query.topics,
    forks: query.forks,
    seed: query.seed,
  };
}

export function searchParamsToObject(params: URLSearchParams): Record<string, string> {
  const raw: Record<string, string> = {};
  for (const [key, value] of params.entries()) {
    // First value wins so duplicated params are deterministic.
    if (!(key in raw)) raw[key] = value;
  }
  return raw;
}
