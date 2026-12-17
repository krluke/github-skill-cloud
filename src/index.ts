import {
  loadConfigFile,
  mergeConfig,
  type ConfigOverride,
  type ResolvedConfig,
  type SkillsDocument,
} from './config/schema.js';
import { defaultNodeFonts } from './adapters/font-node.js';
import {
  DEFAULT_SEED,
  assertSeed,
  renderScheme,
  resolveFontForSkill,
  type CloudConfig,
  type CloudSkill,
  type CloudStats,
} from './core.js';

export {
  ConfigError,
  loadConfigFile,
  parseConfigText,
  parseSkillsDocument,
} from './config/schema.js';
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
export { DEFAULT_SEED, renderScheme, resolveFontForSkill } from './core.js';
export type { CloudConfig, CloudSkill, CloudStats, Scheme, SchemeRenderResult } from './core.js';

export interface GenerateOptions {
  /** Layout seed; the same seed + document always produces identical output. */
  seed?: number;
  /** Overrides layered on top of the document config (CLI flags, action inputs). */
  override?: ConfigOverride;
}

export interface CloudResult {
  lightSvg: string;
  darkSvg: string;
  stats: CloudStats;
}

function toCloudConfig(config: ResolvedConfig): CloudConfig {
  return {
    width: config.width,
    height: config.height,
    theme: config.theme,
    shape: config.shape,
    font: config.font,
    fillGaps: config.fill_gaps,
    outputMode: config.output_mode,
  };
}

export function generateCloud(doc: SkillsDocument, options: GenerateOptions = {}): CloudResult {
  const config = options.override ? mergeConfig(doc.config, options.override) : doc.config;
  const seed = assertSeed(options.seed ?? DEFAULT_SEED);
  const fonts = defaultNodeFonts();
  const cloudConfig = toCloudConfig(config);
  const skills: CloudSkill[] = doc.skills.map(({ name, level }) => ({ name, level }));

  const light = renderScheme({ skills, config: cloudConfig, scheme: 'light', seed, fonts });
  const dark = renderScheme({ skills, config: cloudConfig, scheme: 'dark', seed, fonts });

  // Geometry is shared between schemes, so the stats are identical apart from scheme.
  return {
    lightSvg: light.svg,
    darkSvg: dark.svg,
    stats: {
      ...light.stats,
      scheme: 'light',
    },
  };
}

export function generateFromFile(filePath: string, options: GenerateOptions = {}): CloudResult {
  return generateCloud(loadConfigFile(filePath), options);
}

export { resolveFontForSkill as resolveFont };
