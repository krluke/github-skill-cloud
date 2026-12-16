import type { FontKey, FontProvider } from './adapters/font.js';
import { THEMES, type ThemeName } from './config/themes.js';
import { packSkills, type PackResult, type Shape, type UnplacedWord, type WordInput } from './layout/packer.js';
import { renderSvg, type OutputMode } from './render/svg-builder.js';

export const DEFAULT_SEED = 42;
export const MAX_SEED = 0xffffffff;

export type Scheme = 'light' | 'dark';

export interface CloudSkill {
  name: string;
  level: number;
}

export interface CloudConfig {
  width: number;
  height: number;
  theme: ThemeName;
  shape: Shape;
  font: FontKey | 'mixed';
  fillGaps: boolean;
  outputMode: OutputMode;
}

export interface CloudStats {
  seed: number;
  scheme: Scheme;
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
  unplaced: UnplacedWord[];
}

export interface RenderSchemeOptions {
  skills: readonly CloudSkill[];
  config: CloudConfig;
  scheme: Scheme;
  seed?: number;
  fonts: FontProvider;
  title?: string;
  description?: string;
}

export interface SchemeRenderResult {
  svg: string;
  stats: CloudStats;
}

/** Map the `font` setting (including `mixed`) to a concrete bundled font. */
export function resolveFontForSkill(setting: FontKey | 'mixed', level: number): FontKey {
  if (setting !== 'mixed') return setting;
  if (level >= 8) return 'sans';
  if (level >= 5) return 'condensed';
  return 'mono';
}

export function assertSeed(seed: number): number {
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) {
    throw new Error(`seed must be an integer between 0 and ${MAX_SEED} (received ${seed})`);
  }
  return seed >>> 0;
}

export function describeSkills(skills: readonly CloudSkill[]): string {
  const names = skills.map((skill) => `${skill.name} (${skill.level})`).join(', ');
  return `Word cloud of ${skills.length} skills: ${names}`;
}

/**
 * Pack once and render a single color scheme. Runtime-agnostic: fonts are
 * supplied by the caller, so the same module runs in Node, Bun, and Workers.
 */
export function renderScheme(options: RenderSchemeOptions): SchemeRenderResult {
  const { skills, config, scheme, fonts } = options;
  const seed = assertSeed(options.seed ?? DEFAULT_SEED);

  const words: WordInput[] = skills.map((skill) => {
    const font = resolveFontForSkill(config.font, skill.level);
    return {
      text: skill.name,
      level: skill.level,
      font,
      glyph: fonts.glyphFor(font, skill.name),
    };
  });

  const packed: PackResult = packSkills(words, {
    width: config.width,
    height: config.height,
    shape: config.shape,
    seed,
    fillGaps: config.fillGaps,
  });

  const palette = THEMES[config.theme][scheme];
  const svg = renderSvg(packed.placements, {
    width: config.width,
    height: config.height,
    palette,
    mode: config.outputMode,
    title: options.title ?? 'Skill cloud',
    description: options.description ?? describeSkills(skills),
  });

  return {
    svg,
    stats: {
      seed,
      scheme,
      theme: config.theme,
      shape: config.shape,
      font: config.font,
      outputMode: config.outputMode,
      width: config.width,
      height: config.height,
      skillCount: skills.length,
      placedCount: packed.placements.filter((placement) => placement.role === 'primary').length,
      fillerCount: packed.fillerCount,
      coverage: packed.coverage,
      unplaced: packed.unplaced,
    },
  };
}
