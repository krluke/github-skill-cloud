import {
  loadConfigFile,
  mergeConfig,
  type ConfigOverride,
  type ResolvedConfig,
  type SkillsDocument,
} from './config/schema.js';
import { THEMES } from './config/themes.js';
import { packSkills, type PackResult, type WordInput } from './layout/packer.js';
import { defaultNodeFonts } from './adapters/font-node.js';
import type { FontKey } from './adapters/font.js';
import { renderSvg } from './render/svg-builder.js';

export { ConfigError, loadConfigFile, parseConfigText, parseSkillsDocument } from './config/schema.js';
export type {
  ConfigOverride,
  ResolvedConfig,
  SkillInput,
  SkillsDocument,
} from './config/schema.js';
export { THEMES, THEME_NAMES } from './config/themes.js';
export type { Palette, Theme, ThemeName } from './config/themes.js';
export { packSkills } from './layout/packer.js';
export type { PackResult, Placement, Shape, UnplacedWord, WordInput } from './layout/packer.js';
export { fontSizeForLevel, fillerFontSize } from './layout/scaler.js';
export type { OutputMode } from './render/svg-builder.js';

export const DEFAULT_SEED = 42;

export interface GenerateOptions {
  /** Layout seed; the same seed + document always produces identical output. */
  seed?: number;
  /** Overrides layered on top of the document config (CLI flags, action inputs). */
  override?: ConfigOverride;
}

export interface CloudStats {
  seed: number;
  theme: string;
  shape: string;
  font: string;
  outputMode: string;
  width: number;
  height: number;
  skillCount: number;
  placedCount: number;
  fillerCount: number;
  coverage: number;
  unplaced: { text: string; level: number; size: number }[];
}

export interface CloudResult {
  lightSvg: string;
  darkSvg: string;
  stats: CloudStats;
}

/** Map the `font` config value (including `mixed`) to a concrete bundled font. */
export function resolveFontForSkill(setting: ResolvedConfig['font'], level: number): FontKey {
  if (setting !== 'mixed') return setting;
  if (level >= 8) return 'sans';
  if (level >= 5) return 'condensed';
  return 'mono';
}

function assertSeed(seed: number): number {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new Error(`seed must be an integer between 0 and 4294967295 (received ${seed})`);
  }
  return seed >>> 0;
}

function describe(skills: readonly { name: string; level: number }[]): string {
  const names = skills.map((skill) => `${skill.name} (${skill.level})`).join(', ');
  return `Word cloud of ${skills.length} skills: ${names}`;
}

export function generateCloud(doc: SkillsDocument, options: GenerateOptions = {}): CloudResult {
  const config = options.override ? mergeConfig(doc.config, options.override) : doc.config;
  const seed = assertSeed(options.seed ?? DEFAULT_SEED);

  const words: WordInput[] = doc.skills.map((skill) => {
    const font = resolveFontForSkill(config.font, skill.level);
    return {
      text: skill.name,
      level: skill.level,
      font,
      glyph: defaultNodeFonts().glyphFor(font, skill.name),
    };
  });

  const packed: PackResult = packSkills(words, {
    width: config.width,
    height: config.height,
    shape: config.shape,
    seed,
    fillGaps: config.fill_gaps,
  });

  const theme = THEMES[config.theme];
  const title = 'Skill cloud';
  const description = describe(doc.skills);
  const renderOptions = {
    width: config.width,
    height: config.height,
    mode: config.output_mode,
    title,
    description,
  } as const;

  const lightSvg = renderSvg(packed.placements, { ...renderOptions, palette: theme.light });
  const darkSvg = renderSvg(packed.placements, { ...renderOptions, palette: theme.dark });

  return {
    lightSvg,
    darkSvg,
    stats: {
      seed,
      theme: config.theme,
      shape: config.shape,
      font: config.font,
      outputMode: config.output_mode,
      width: config.width,
      height: config.height,
      skillCount: doc.skills.length,
      placedCount: packed.placements.filter((placement) => placement.role === 'primary').length,
      fillerCount: packed.fillerCount,
      coverage: packed.coverage,
      unplaced: packed.unplaced,
    },
  };
}

export function generateFromFile(filePath: string, options: GenerateOptions = {}): CloudResult {
  return generateCloud(loadConfigFile(filePath), options);
}
