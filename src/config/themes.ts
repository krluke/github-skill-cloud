export const THEME_NAMES = [
  'coral-navy',
  'warm-earth',
  'github-modern',
  'ocean-teal',
  'monochrome',
] as const;

export type ThemeName = (typeof THEME_NAMES)[number];

/**
 * Four ordered color slots per mode:
 *   0 = primary accent  -> top-tier skills (always rendered large)
 *   1 = secondary       -> strong skills
 *   2 = tertiary        -> solid skills
 *   3 = muted           -> remaining skills and small rescued fallback words
 */
export type Palette = readonly [string, string, string, string];

export interface Theme {
  light: Palette;
  dark: Palette;
}

/** Backgrounds the palettes are tuned against (the SVGs themselves are transparent). */
export const THEME_BACKGROUNDS = {
  light: '#ffffff',
  dark: '#0d1117',
} as const;

/**
 * All colors below are checked by tests/themes.test.ts:
 *   - slot 0 (top-tier, always large bold text) >= 3:1 (WCAG AA large text)
 *   - slots 1-3 (can appear at small sizes)     >= 4.5:1 (WCAG AA normal text)
 *
 * Where the original design palette fell below those ratios, the hue was kept
 * and only lightness was adjusted. Each tweak is marked "AA-adjusted".
 */
export const THEMES: Record<ThemeName, Theme> = {
  'coral-navy': {
    light: [
      '#E04F3E', // coral accent, 3.92:1 (large only)
      '#1B2A4A', // navy, 14.22:1
      '#2F7A70', // AA-adjusted from #2A8C82 (4.06 -> 5.07:1)
      '#3F8177', // AA-adjusted from #58A89A (2.81 -> 4.55:1)
    ],
    dark: [
      '#FF6B5B', // 6.76:1
      '#E2E8F0', // 15.35:1
      '#38B2AC', // 7.33:1
      '#81E6D9', // 12.85:1
    ],
  },
  'warm-earth': {
    light: [
      '#231411', // 17.80:1
      '#9E2A2B', // 7.45:1
      '#A55A17', // AA-adjusted from #B5651D (4.34 -> 5.15:1)
      '#946318', // AA-adjusted from #C88A2E (2.95 -> 5.18:1)
    ],
    dark: [
      '#F8FAFC', // 18.09:1
      '#F87171', // 6.84:1
      '#FB923C', // 8.36:1
      '#FBBF24', // 11.34:1
    ],
  },
  'github-modern': {
    light: [
      '#0969DA', // 5.19:1
      '#1F2328', // 15.80:1
      '#1A7F37', // 5.08:1
      '#8250DF', // 5.05:1
    ],
    dark: [
      '#58A6FF', // 7.49:1
      '#F0F6FC', // 17.39:1
      '#3FB950', // 7.45:1
      '#BC8CFF', // 7.51:1
    ],
  },
  'ocean-teal': {
    light: [
      '#0F766E', // 5.47:1
      '#0C4A6E', // 9.46:1
      '#0E7490', // 5.36:1
      '#3B7A8C', // 4.83:1
    ],
    dark: [
      '#2DD4BF', // 10.17:1
      '#7DD3FC', // 11.35:1
      '#38BDF8', // 8.83:1
      '#5EEAD4', // 12.79:1
    ],
  },
  monochrome: {
    light: [
      '#111827', // 17.74:1
      '#374151', // 10.31:1
      '#4B5563', // AA-adjusted from #6B7280 to keep a monotonic ramp
      '#6B7280', // AA-adjusted from #9CA3AF (2.54 -> 4.83:1)
    ],
    dark: [
      '#F9FAFB', // 18.11:1
      '#D1D5DB', // 12.84:1
      '#9CA3AF', // 7.45:1
      '#8B949E', // AA-adjusted from #6B7280 (3.91 -> 6.15:1)
    ],
  },
};

/** Relative luminance as defined by WCAG 2.x. */
export function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => {
    const value = parseInt(hex.slice(i, i + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const [r, g, b] = channels as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two `#rrggbb` colors. */
export function contrastRatio(a: string, b: string): number {
  const [lighter, darker] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (lighter + 0.05) / (darker + 0.05);
}
