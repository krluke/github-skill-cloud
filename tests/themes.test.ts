import { describe, expect, it } from 'vitest';
import {
  THEMES,
  THEME_BACKGROUNDS,
  THEME_NAMES,
  contrastRatio,
  relativeLuminance,
} from '../src/config/themes.js';

const HEX = /^#[0-9a-f]{6}$/i;

describe('theme palettes', () => {
  it('defines all five themes with four light and four dark colors', () => {
    expect(THEME_NAMES).toEqual([
      'coral-navy',
      'warm-earth',
      'github-modern',
      'ocean-teal',
      'monochrome',
    ]);
    for (const name of THEME_NAMES) {
      const theme = THEMES[name];
      expect(theme.light).toHaveLength(4);
      expect(theme.dark).toHaveLength(4);
      for (const color of [...theme.light, ...theme.dark]) {
        expect(color, `${name}: ${color}`).toMatch(HEX);
      }
      // No color is reused within a mode.
      expect(new Set(theme.light).size).toBe(4);
      expect(new Set(theme.dark).size).toBe(4);
    }
  });

  it('meets WCAG AA contrast on the light background (#ffffff)', () => {
    for (const name of THEME_NAMES) {
      const palette = THEMES[name].light;
      // Slot 0 is reserved for top-tier skills, which are always large bold text.
      expect(
        contrastRatio(palette[0], THEME_BACKGROUNDS.light),
        `${name} light[0]`,
      ).toBeGreaterThanOrEqual(3);
      for (const index of [1, 2, 3] as const) {
        expect(
          contrastRatio(palette[index], THEME_BACKGROUNDS.light),
          `${name} light[${index}]`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('meets WCAG AA contrast on the dark background (#0d1117)', () => {
    for (const name of THEME_NAMES) {
      const palette = THEMES[name].dark;
      expect(
        contrastRatio(palette[0], THEME_BACKGROUNDS.dark),
        `${name} dark[0]`,
      ).toBeGreaterThanOrEqual(3);
      for (const index of [1, 2, 3] as const) {
        expect(
          contrastRatio(palette[index], THEME_BACKGROUNDS.dark),
          `${name} dark[${index}]`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('computes known contrast ratios', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 5);
    expect(relativeLuminance('#000000')).toBe(0);
  });
});
