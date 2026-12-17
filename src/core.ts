import type { FontKey, FontProvider, GlyphInfo } from './adapters/font.js';
import { THEMES, type ThemeName } from './config/themes.js';
import { resolveDeviconAssetRequest, type DeviconAssetMap } from './devicon.js';
import {
  packSkills,
  type ArtworkItem,
  type PackResult,
  type Shape,
  type UnplacedWord,
  type WordArtwork,
  type WordInput,
} from './layout/packer.js';
import { renderSvg, type OutputMode } from './render/svg-builder.js';
import { normalizeHexColor, round } from './util.js';

export const DEFAULT_SEED = 42;
export const MAX_SEED = 0xffffffff;
/**
 * Reference height of a trimmed Devicon icon/wordmark at REFERENCE_SIZE.
 * Placements scale this by the same level-driven size used for text, so a
 * level-10 image is ~5.4x taller than a level-1 image on a 420px canvas.
 */
export const ASSET_REFERENCE_HEIGHT = 100;
/** Gap between an icon and its accompanying text image/label at REFERENCE_SIZE. */
export const ASSET_REFERENCE_GAP = 12;

export type Scheme = 'light' | 'dark';

export interface CloudSkill {
  name: string;
  level: number;
  /** Selected Devicon icon variant when the preview's Icon checkbox is enabled. */
  icon?: string;
  /** Selected Devicon wordmark variant when the preview's Text checkbox is enabled. */
  text?: string;
  /** Optional custom `#rrggbb` color for Default (font-rendered) text. */
  textColor?: string;
}

export interface CloudConfig {
  width: number;
  height: number;
  /** Horizontal cloud offset from center as a percentage of canvas width (-50..50). */
  offsetX?: number;
  /** Vertical cloud offset from center as a percentage of canvas height (-50..50). */
  offsetY?: number;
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
  /** Preloaded Devicon assets keyed by `slug:variant`. */
  assets?: DeviconAssetMap;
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

function buildSkillVisual(
  skill: CloudSkill,
  font: FontKey,
  fonts: FontProvider,
  assets: DeviconAssetMap | undefined,
): { glyph: GlyphInfo; artwork?: WordArtwork; usesDefaultText: boolean } {
  const textGlyph = fonts.glyphFor(font, skill.name);
  const iconRequest =
    skill.icon !== undefined ? resolveDeviconAssetRequest(skill.name, 'icons', skill.icon) : null;
  const textRequest =
    skill.text !== undefined ? resolveDeviconAssetRequest(skill.name, 'texts', skill.text) : null;
  const iconAsset = iconRequest ? (assets?.get(iconRequest.key) ?? null) : null;
  const wordmarkAsset = textRequest ? (assets?.get(textRequest.key) ?? null) : null;

  if (!iconAsset && !wordmarkAsset) return { glyph: textGlyph, usesDefaultText: true };

  const assetHeight = ASSET_REFERENCE_HEIGHT;
  let wordItem: ArtworkItem;
  if (wordmarkAsset) {
    const width = round(assetHeight * wordmarkAsset.aspectRatio, 2);
    wordItem = {
      kind: 'image',
      asset: wordmarkAsset,
      x: 0,
      y: 0,
      width,
      height: assetHeight,
    };
  } else {
    wordItem = {
      kind: 'text',
      text: skill.name,
      font,
      glyph: textGlyph,
      x: 0,
      y: 0,
      width: textGlyph.width,
      height: textGlyph.height,
    };
  }

  if (!iconAsset) {
    const glyph: GlyphInfo = {
      width: wordItem.width,
      height: wordItem.height,
      baseline: wordItem.height,
      pathData: '',
    };
    return { glyph, artwork: { items: [wordItem] }, usesDefaultText: !wordmarkAsset };
  }

  const iconHeight = assetHeight;
  const iconWidth = round(assetHeight * iconAsset.aspectRatio, 2);
  const totalHeight = round(Math.max(iconHeight, wordItem.height), 2);
  const iconItem: ArtworkItem = {
    kind: 'image',
    asset: iconAsset,
    x: 0,
    y: round((totalHeight - iconHeight) / 2, 2),
    width: iconWidth,
    height: iconHeight,
  };
  wordItem.x = round(iconWidth + ASSET_REFERENCE_GAP, 2);
  wordItem.y = round((totalHeight - wordItem.height) / 2, 2);
  const totalWidth = round(wordItem.x + wordItem.width, 2);
  const baseline =
    wordItem.kind === 'text' ? round(wordItem.y + wordItem.glyph.baseline, 2) : totalHeight;
  const glyph: GlyphInfo = {
    width: totalWidth,
    height: totalHeight,
    baseline,
    pathData: '',
  };
  return { glyph, artwork: { items: [iconItem, wordItem] }, usesDefaultText: !wordmarkAsset };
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
    const visual = buildSkillVisual(skill, font, fonts, options.assets);
    const textColor =
      visual.usesDefaultText && skill.textColor
        ? (normalizeHexColor(skill.textColor) ?? undefined)
        : undefined;
    return {
      text: skill.name,
      level: skill.level,
      font,
      glyph: visual.glyph,
      ...(visual.artwork ? { artwork: visual.artwork } : {}),
      ...(textColor ? { textColor } : {}),
    };
  });

  const packed: PackResult = packSkills(words, {
    width: config.width,
    height: config.height,
    shape: config.shape,
    seed,
    fillGaps: config.fillGaps,
  });

  const offsetX = config.offsetX ?? 0;
  const offsetY = config.offsetY ?? 0;
  if (offsetX !== 0 || offsetY !== 0) {
    const dx = (config.width * offsetX) / 100;
    const dy = (config.height * offsetY) / 100;
    for (const placement of packed.placements) {
      placement.cx = round(placement.cx + dx, 2);
      placement.cy = round(placement.cy + dy, 2);
    }
  }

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
