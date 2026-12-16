import opentype from 'opentype.js';
import { round } from '../util.js';

export const REFERENCE_SIZE = 100;

export const FONT_KEYS = ['sans', 'condensed', 'mono'] as const;
export type FontKey = (typeof FONT_KEYS)[number];
/** Font setting accepted by renderers; `mixed` assigns a font per level tier. */
export type FontSetting = FontKey | 'mixed';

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

export type FontBytes = Uint8Array | ArrayBuffer;
export type FontBytesLoader = (key: FontKey) => FontBytes;

/**
 * Runtime-agnostic font service: parses each bundled font once, then caches
 * glyph outlines per (font, text). Works the same in Workers and Node because
 * it never touches the filesystem itself.
 */
export interface FontProvider {
  loadFont(key: FontKey): opentype.Font;
  glyphFor(key: FontKey, text: string): GlyphInfo;
}

export function parseFontBytes(bytes: FontBytes): opentype.Font {
  // opentype.parse needs a standalone ArrayBuffer, not a view into a larger pool.
  const buffer =
    bytes instanceof Uint8Array
      ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
      : bytes.slice(0);
  try {
    return opentype.parse(buffer as ArrayBuffer);
  } catch (error) {
    throw new Error(`failed to parse bundled font: ${(error as Error).message}`);
  }
}

export function createFontProvider(loadBytes: FontBytesLoader): FontProvider {
  const fonts = new Map<FontKey, opentype.Font>();
  const glyphCaches = new WeakMap<opentype.Font, Map<string, GlyphInfo>>();

  const loadFont = (key: FontKey): opentype.Font => {
    const cached = fonts.get(key);
    if (cached) return cached;
    if (!FONT_KEYS.includes(key)) {
      throw new Error(`unknown font "${String(key)}"`);
    }
    const font = parseFontBytes(loadBytes(key));
    fonts.set(key, font);
    return font;
  };

  const glyphFor = (key: FontKey, text: string): GlyphInfo => {
    const font = loadFont(key);
    let cache = glyphCaches.get(font);
    if (!cache) {
      cache = new Map();
      glyphCaches.set(font, cache);
    }
    const cached = cache.get(text);
    if (cached) return cached;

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
    cache.set(text, info);
    return info;
  };

  return { loadFont, glyphFor };
}

/**
 * Build a provider from font bytes already bundled into the runtime. The
 * Cloudflare Workers entrypoint passes statically imported ArrayBuffers here.
 */
export function createBundledFontProvider(bytes: Record<FontKey, FontBytes>): FontProvider {
  return createFontProvider((key) => {
    const data = bytes[key];
    if (!data) throw new Error(`font "${key}" is missing from the bundled font set`);
    return data;
  });
}
