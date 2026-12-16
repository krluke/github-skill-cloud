import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';
import { round } from '../util.js';

export const REFERENCE_SIZE = 100;

export const FONT_KEYS = ['sans', 'condensed', 'mono'] as const;
export type FontKey = (typeof FONT_KEYS)[number];

export const FONT_FILES: Record<FontKey, string> = {
  sans: 'Inter-Bold.woff',
  condensed: 'RobotoCondensed-Bold.woff',
  mono: 'JetBrainsMono-Bold.woff',
};

/** Fallback stacks for output_mode=text (path mode never needs them). */
export const FONT_FAMILIES: Record<FontKey, string> = {
  sans: "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif",
  condensed: "'Roboto Condensed', 'Arial Narrow', 'Helvetica Neue', sans-serif",
  mono: "'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace",
};

export interface GlyphInfo {
  /** Glyph-box width at REFERENCE_SIZE px. */
  width: number;
  /** Glyph-box height at REFERENCE_SIZE px. */
  height: number;
  /** Distance from the top of the glyph box to the baseline at REFERENCE_SIZE px. */
  baseline: number;
  /** Outline normalized to a box whose top-left corner is (0, 0), drawn at REFERENCE_SIZE px. */
  pathData: string;
}

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

function fontDirCandidates(): string[] {
  const dirs: string[] = [];
  const fromEnv = process.env.SKILL_CLOUD_FONT_DIR;
  if (fromEnv) dirs.push(path.resolve(fromEnv));
  dirs.push(path.resolve(moduleDir, '../assets/fonts'));
  dirs.push(path.resolve(moduleDir, '../../assets/fonts'));
  dirs.push(path.resolve(process.cwd(), 'assets/fonts'));
  return [...new Set(dirs)];
}

const fontCache = new Map<FontKey, opentype.Font>();
const glyphCache = new Map<string, GlyphInfo>();

export function loadFont(key: FontKey): opentype.Font {
  const cached = fontCache.get(key);
  if (cached) return cached;

  const fileName = FONT_FILES[key];
  const dirs = fontDirCandidates();
  const found = dirs.map((dir) => path.join(dir, fileName)).find((file) => fs.existsSync(file));
  if (!found) {
    throw new Error(
      `font file "${fileName}" not found. Looked in: ${dirs.join(', ')}. ` +
        'Set SKILL_CLOUD_FONT_DIR to the directory containing the bundled fonts.',
    );
  }

  let font: opentype.Font;
  try {
    font = opentype.loadSync(found);
  } catch (error) {
    throw new Error(`failed to parse font ${found}: ${(error as Error).message}`);
  }
  fontCache.set(key, font);
  return font;
}

export function glyphFor(key: FontKey, text: string): GlyphInfo {
  const cacheKey = `${key}\u0000${text}`;
  const cached = glyphCache.get(cacheKey);
  if (cached) return cached;

  const font = loadFont(key);
  for (const char of text) {
    if (/\s/.test(char)) continue;
    if (font.charToGlyphIndex(char) === 0) {
      throw new Error(
        `skill name "${text}" contains "${char}", which the bundled "${key}" font does not cover ` +
          '(fonts are subset to Latin). Rename it or use a Latin-character label.',
      );
    }
  }

  const probe = font.getPath(text, 0, 0, REFERENCE_SIZE);
  const box = probe.getBoundingBox();
  const width = box.x2 - box.x1;
  const height = box.y2 - box.y1;
  if (!(width > 0) || !(height > 0)) {
    throw new Error(`skill name "${text}" produced no visible glyph outline in font "${key}"`);
  }

  const shifted = font.getPath(text, -box.x1, -box.y1, REFERENCE_SIZE);
  const info: GlyphInfo = {
    width: round(width, 2),
    height: round(height, 2),
    baseline: round(-box.y1, 2),
    pathData: shifted.toPathData(1),
  };
  glyphCache.set(cacheKey, info);
  return info;
}

/** Test helper: drop cached fonts/glyphs (e.g. after changing SKILL_CLOUD_FONT_DIR). */
export function clearFontCaches(): void {
  fontCache.clear();
  glyphCache.clear();
}
