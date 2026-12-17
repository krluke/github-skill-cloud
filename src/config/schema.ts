import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { z } from 'zod';
import { THEME_NAMES } from './themes.js';

export const themeSchema = z.enum(THEME_NAMES);
export const shapeSchema = z.enum(['rectangle', 'ellipse']);
export const fontSchema = z.enum(['sans', 'condensed', 'mono', 'mixed']);
export const outputModeSchema = z.enum(['path', 'text']);

export const CANVAS_LIMITS = {
  width: { min: 200, max: 2400, default: 840 },
  height: { min: 160, max: 1600, default: 420 },
} as const;

export const configSchema = z
  .object({
    theme: themeSchema.default('coral-navy'),
    shape: shapeSchema.default('rectangle'),
    width: z
      .number()
      .int()
      .min(CANVAS_LIMITS.width.min)
      .max(CANVAS_LIMITS.width.max)
      .default(CANVAS_LIMITS.width.default),
    height: z
      .number()
      .int()
      .min(CANVAS_LIMITS.height.min)
      .max(CANVAS_LIMITS.height.max)
      .default(CANVAS_LIMITS.height.default),
    font: fontSchema.default('condensed'),
    fill_gaps: z.boolean().default(true),
    output_mode: outputModeSchema.default('path'),
  })
  .strict();

export const skillSchema = z
  .object({
    name: z.string().trim().min(1).max(48),
    level: z.number().int().min(1).max(10),
    category: z.string().trim().min(1).max(32).optional(),
  })
  .strict();

export const MAX_SKILLS = 50;

export const skillsFileSchema = z
  .object({
    config: configSchema.prefault({}),
    skills: z.array(skillSchema).min(1).max(MAX_SKILLS),
  })
  .strict()
  .superRefine((doc, ctx) => {
    const seen = new Map<string, number>();
    doc.skills.forEach((skill, index) => {
      const key = skill.name.toLowerCase();
      const previous = seen.get(key);
      if (previous !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['skills', index, 'name'],
          message: `duplicate skill name "${skill.name}" (already defined at skills[${previous}])`,
        });
      } else {
        seen.set(key, index);
      }
    });
  });

/** CLI/workflow overrides layered on top of the file config. */
export const overrideSchema = z
  .object({
    theme: themeSchema.optional(),
    shape: shapeSchema.optional(),
    width: z.number().int().min(CANVAS_LIMITS.width.min).max(CANVAS_LIMITS.width.max).optional(),
    height: z.number().int().min(CANVAS_LIMITS.height.min).max(CANVAS_LIMITS.height.max).optional(),
    font: fontSchema.optional(),
    fill_gaps: z.boolean().optional(),
    output_mode: outputModeSchema.optional(),
  })
  .strict();

export type ResolvedConfig = z.infer<typeof configSchema>;
export type SkillInput = z.infer<typeof skillSchema>;
export type ConfigOverride = z.infer<typeof overrideSchema>;

export interface SkillsDocument {
  config: ResolvedConfig;
  skills: SkillInput[];
}

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

function formatPath(issuePath: readonly PropertyKey[]): string {
  if (issuePath.length === 0) return '(root)';
  return issuePath
    .map((segment, index) => {
      if (typeof segment === 'number') return `[${segment}]`;
      const key = typeof segment === 'symbol' ? segment.toString() : segment;
      return `${index === 0 ? '' : '.'}${key}`;
    })
    .join('');
}

export function formatZodError(error: z.ZodError, source: string): string {
  const lines = error.issues.map((issue) => {
    const location = formatPath(issue.path);
    const message =
      issue.code === 'unrecognized_keys'
        ? `unknown key${issue.keys.length > 1 ? 's' : ''}: ${issue.keys.join(', ')}`
        : issue.code === 'invalid_type' && /received undefined\b/.test(issue.message)
          ? 'missing required value'
          : issue.message;
    return `  ${source}: ${location} — ${message}`;
  });
  return `invalid configuration:\n${lines.join('\n')}`;
}

export function parseOverride(raw: unknown, source = 'override'): ConfigOverride {
  const parsed = overrideSchema.safeParse(raw);
  if (!parsed.success) throw new ConfigError(formatZodError(parsed.error, source));
  return parsed.data;
}

/** Validate an already-parsed config document and return it with all defaults resolved. */
export function parseSkillsDocument(raw: unknown, source = 'skills.yml'): SkillsDocument {
  const parsed = skillsFileSchema.safeParse(raw);
  if (!parsed.success) throw new ConfigError(formatZodError(parsed.error, source));
  return { config: parsed.data.config, skills: parsed.data.skills };
}

export function mergeConfig(base: ResolvedConfig, override: ConfigOverride): ResolvedConfig {
  const parsed = configSchema.safeParse({ ...base, ...override });
  if (!parsed.success) throw new ConfigError(formatZodError(parsed.error, 'config override'));
  return parsed.data;
}

function isPlainMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseConfigText(text: string, filePath: string): SkillsDocument {
  const ext = path.extname(filePath).toLowerCase();
  let raw: unknown;
  if (ext === '.json') {
    try {
      raw = JSON.parse(text);
    } catch (error) {
      throw new ConfigError(`cannot parse ${filePath}: invalid JSON (${(error as Error).message})`);
    }
  } else if (ext === '.yml' || ext === '.yaml') {
    try {
      raw = yaml.load(text);
    } catch (error) {
      if (error instanceof yaml.YAMLException) {
        const mark = error.mark;
        const location = mark ? ` (line ${mark.line + 1}, column ${mark.column + 1})` : '';
        throw new ConfigError(
          `cannot parse ${filePath}: YAML syntax error${location}: ${error.reason}`,
        );
      }
      throw new ConfigError(`cannot parse ${filePath}: ${(error as Error).message}`);
    }
  } else {
    throw new ConfigError(
      `unsupported config file "${filePath}": expected a .yml, .yaml, or .json file`,
    );
  }

  if (!isPlainMapping(raw)) {
    throw new ConfigError(
      `invalid configuration: ${filePath} must be a mapping with a non-empty "skills" list`,
    );
  }
  return parseSkillsDocument(raw, path.basename(filePath));
}

export function loadConfigFile(filePath: string): SkillsDocument {
  let text: string;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') throw new ConfigError(`config file not found: ${filePath}`);
    throw new ConfigError(`cannot read ${filePath}: ${(error as Error).message}`);
  }
  return parseConfigText(text, filePath);
}
