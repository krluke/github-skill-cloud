import { describe, expect, it } from 'vitest';
import {
  EMPHASIS_GAMMA,
  FILLER_MAX_SIZE,
  FILLER_MIN_SIZE,
  MAX_FONT_FRACTION,
  MIN_FONT_SIZE,
  fillerFontSize,
  fontSizeForLevel,
  maxFontSize,
} from '../src/layout/scaler.js';

describe('font size scaling', () => {
  it('maps the fixed 1..10 domain to 14px..18% of canvas height', () => {
    expect(fontSizeForLevel(1, 420)).toBe(MIN_FONT_SIZE);
    expect(maxFontSize(420)).toBeCloseTo(420 * MAX_FONT_FRACTION, 6);
    expect(fontSizeForLevel(10, 420)).toBeCloseTo(420 * MAX_FONT_FRACTION, 2);
    expect(EMPHASIS_GAMMA).toBe(1.6);
  });

  it('is strictly increasing and clamped outside 1..10', () => {
    let previous = -Infinity;
    for (let level = 1; level <= 10; level += 1) {
      const size = fontSizeForLevel(level, 420);
      expect(size).toBeGreaterThan(previous);
      previous = size;
    }
    expect(fontSizeForLevel(0, 420)).toBe(fontSizeForLevel(1, 420));
    expect(fontSizeForLevel(11, 420)).toBe(fontSizeForLevel(10, 420));
  });

  it('emphasises the top of the scale (power law, not linear)', () => {
    const gapAtTop = fontSizeForLevel(10, 420) - fontSizeForLevel(9, 420);
    const gapAtBottom = fontSizeForLevel(2, 420) - fontSizeForLevel(1, 420);
    expect(gapAtTop).toBeGreaterThan(gapAtBottom * 4);

    // 10 -> 8 must be a clearly visible step, not a rounding blip.
    const ten = fontSizeForLevel(10, 420);
    const eight = fontSizeForLevel(8, 420);
    expect(ten - eight).toBeGreaterThan(15);
  });

  it('scales with canvas height but never drops below the minimum', () => {
    expect(fontSizeForLevel(10, 800)).toBeGreaterThan(fontSizeForLevel(10, 420));
    const tiny = fontSizeForLevel(10, 50);
    expect(tiny).toBeGreaterThanOrEqual(MIN_FONT_SIZE);
    expect(Number.isFinite(tiny)).toBe(true);
  });

  it('maps levels to 11..16px echo sizes', () => {
    expect(fillerFontSize(1)).toBe(FILLER_MIN_SIZE);
    expect(fillerFontSize(10)).toBe(FILLER_MAX_SIZE);
    let previous = -Infinity;
    for (let level = 1; level <= 10; level += 1) {
      const size = fillerFontSize(level);
      expect(size).toBeGreaterThanOrEqual(FILLER_MIN_SIZE);
      expect(size).toBeLessThanOrEqual(FILLER_MAX_SIZE);
      expect(size).toBeGreaterThanOrEqual(previous);
      previous = size;
    }
  });
});
