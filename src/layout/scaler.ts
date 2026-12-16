import { clamp, round } from '../util.js';

export const MIN_FONT_SIZE = 14;
export const MAX_FONT_FRACTION = 0.18;
export const LEVEL_MIN = 1;
export const LEVEL_MAX = 10;
export const EMPHASIS_GAMMA = 1.6;

export const FILLER_MIN_SIZE = 11;
export const FILLER_MAX_SIZE = 16;

/** Largest allowed font size for a canvas: 18% of the canvas height. */
export function maxFontSize(canvasHeight: number): number {
  return Math.max(MIN_FONT_SIZE, MAX_FONT_FRACTION * canvasHeight);
}

/**
 * Power-law scale over the fixed level domain 1..10:
 *   size = Smin + (Smax - Smin) * ((L - 1) / 9) ^ gamma
 * Fixed domain (not data-derived) keeps a given level the same visual weight in every repo.
 */
export function fontSizeForLevel(level: number, canvasHeight: number): number {
  const clamped = clamp(level, LEVEL_MIN, LEVEL_MAX);
  const t = (clamped - LEVEL_MIN) / (LEVEL_MAX - LEVEL_MIN);
  const max = maxFontSize(canvasHeight);
  // Never let a tiny canvas invert the scale; at H >= 78 this never triggers.
  const sMax = Math.max(MIN_FONT_SIZE, max);
  return round(MIN_FONT_SIZE + (sMax - MIN_FONT_SIZE) * t ** EMPHASIS_GAMMA, 2);
}

/** Small fallback words for skills that do not fit at full size: 11..16px, derived from level. */
export function fillerFontSize(level: number): number {
  const clamped = clamp(level, LEVEL_MIN, LEVEL_MAX);
  const t = (clamped - LEVEL_MIN) / (LEVEL_MAX - LEVEL_MIN);
  return Math.round(FILLER_MIN_SIZE + (FILLER_MAX_SIZE - FILLER_MIN_SIZE) * t);
}
