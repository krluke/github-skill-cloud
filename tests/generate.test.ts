import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SEED,
  generateCloud,
  loadConfigFile,
  parseConfigText,
  resolveFontForSkill,
  type CloudResult,
} from '../src/index.js';
import { createNodeFontProvider } from '../src/adapters/font-node.js';
import { renderScheme } from '../src/core.js';
import { parseDeviconSvg, type LoadedDeviconAsset } from '../src/devicon.js';

const doc = loadConfigFile(fileURLToPath(new URL('../skills.yml', import.meta.url)));

function transforms(svg: string): string[] {
  return [...svg.matchAll(/transform="([^"]+)"/g)].map((match) => match[1]!);
}

function fills(svg: string): string[] {
  return [...svg.matchAll(/fill="([^"]+)"/g)].map((match) => match[1]!);
}

function assetsFixture(slug: string): LoadedDeviconAsset {
  return parseDeviconSvg(
    '<svg viewBox="0 0 128 128"><rect width="128" height="128"/></svg>',
    slug,
    'original',
  )!;
}

describe('generateCloud', () => {
  it('renders light and dark SVGs with identical geometry and different palettes', () => {
    const result = generateCloud(doc);
    const { lightSvg, darkSvg, stats } = result;

    expect(transforms(lightSvg)).toHaveLength(stats.placedCount);
    expect(transforms(lightSvg)).toEqual(transforms(darkSvg));
    expect(fills(lightSvg)).not.toEqual(fills(darkSvg));
    expect(fills(lightSvg)[0]).toBe('#E04F3E'); // coral-navy light primary accent
    expect(fills(darkSvg)[0]).toBe('#FF6B5B'); // coral-navy dark primary accent

    expect(stats.seed).toBe(DEFAULT_SEED);
    expect(stats.skillCount).toBe(11);
    expect(stats.placedCount).toBe(11);
    expect(stats.fillerCount).toBe(0);
    expect(stats.coverage).toBeGreaterThan(0.2);
    expect(stats.coverage).toBeLessThanOrEqual(1);
    expect(stats.unplaced).toEqual([]);
  });

  it('emits accessible, self-describing SVG roots', () => {
    const { lightSvg } = generateCloud(doc, { override: { fill_gaps: false } });
    expect(lightSvg).toMatch(
      /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 840 420" width="840" height="420" role="img" aria-labelledby="title desc">/,
    );
    expect(lightSvg).toContain('<title id="title">Skill cloud</title>');
    expect(lightSvg).toContain(
      '<desc id="desc">Word cloud of 11 skills: TypeScript (10), React (9),',
    );
    // The description lists each skill once, and each skill is placed once.
    expect(lightSvg.match(/TypeScript \(10\)/g)).toHaveLength(1);
    expect(lightSvg.endsWith('</svg>\n')).toBe(true);
  });

  it('outlines glyphs as reusable paths in path mode', () => {
    const { lightSvg } = generateCloud(doc, { override: { fill_gaps: false } });
    expect(lightSvg).toContain('<defs>');
    expect(lightSvg).toContain('<path id="w0" d="M');
    expect(lightSvg).toContain('<use href="#w0" fill="#E04F3E" transform="');
    expect(lightSvg).not.toContain('<text');
    // One reusable glyph outline and one placement per skill.
    const filled = generateCloud(doc);
    const defsCount = filled.lightSvg.match(/<path id="w\d+"/g)?.length ?? 0;
    const useCount = filled.lightSvg.match(/<use href="#w\d+"/g)?.length ?? 0;
    expect(defsCount).toBe(11);
    expect(useCount).toBe(filled.stats.placedCount);
    expect(useCount).toBe(11);
  });

  it('renders each skill exactly once for every seed', () => {
    for (const seed of [0, 7, 42, 123, 2026]) {
      const { lightSvg, stats } = generateCloud(doc, { seed });
      expect(stats.placedCount, `seed ${seed}`).toBe(11);
      expect(stats.fillerCount, `seed ${seed}`).toBe(0);
      expect(stats.unplaced, `seed ${seed}`).toEqual([]);
      const uses = [...lightSvg.matchAll(/<use href="#w\d+"/g)];
      expect(uses, `seed ${seed}`).toHaveLength(11);
    }
  });

  it('emits lightweight <text> elements in text mode', () => {
    const { lightSvg } = generateCloud(doc, {
      override: { output_mode: 'text', fill_gaps: false },
    });
    expect(lightSvg).toContain('<text transform="translate(');
    expect(lightSvg).not.toContain('<path');
    expect(lightSvg).not.toContain('<defs>');
    expect(lightSvg).toContain(`font-family="'Roboto Condensed', 'Arial Narrow'`);
    expect(lightSvg).toContain('font-weight="700"');
    expect(lightSvg).toContain('>TypeScript</text>');
  });

  it('maps the mixed font setting by proficiency tier', () => {
    expect(resolveFontForSkill('mixed', 10)).toBe('sans');
    expect(resolveFontForSkill('mixed', 8)).toBe('sans');
    expect(resolveFontForSkill('mixed', 7)).toBe('condensed');
    expect(resolveFontForSkill('mixed', 5)).toBe('condensed');
    expect(resolveFontForSkill('mixed', 4)).toBe('mono');
    expect(resolveFontForSkill('mono', 10)).toBe('mono');

    const { stats, lightSvg } = generateCloud(doc, {
      override: { font: 'mixed', fill_gaps: false },
    });
    expect(stats.font).toBe('mixed');
    expect(lightSvg.match(/<path id="w\d+"/g)).toHaveLength(11);
  });

  it('is byte-for-byte deterministic for a fixed seed', () => {
    const a = generateCloud(doc);
    const b = generateCloud(doc);
    expect(a.lightSvg).toBe(b.lightSvg);
    expect(a.darkSvg).toBe(b.darkSvg);

    const other = generateCloud(doc, { seed: 7 });
    expect(other.lightSvg).not.toBe(a.lightSvg);
    expect(other.stats.seed).toBe(7);
  });

  it('reflects shape, theme, and fill_gaps overrides', () => {
    const sparse: CloudResult = generateCloud(doc, { override: { fill_gaps: false } });
    expect(sparse.stats.fillerCount).toBe(0);
    expect(sparse.stats.coverage).toBeLessThan(0.3);

    const rect = generateCloud(doc, { override: { width: 600, height: 300 } });
    const ellipse = generateCloud(doc, {
      override: { shape: 'ellipse', width: 600, height: 300 },
    });
    expect(ellipse.lightSvg).not.toBe(rect.lightSvg);
    expect(ellipse.stats.shape).toBe('ellipse');
    expect(ellipse.stats.fillerCount).toBe(0);
    expect(ellipse.lightSvg).toContain('viewBox="0 0 600 300"');

    const mono = generateCloud(doc, { override: { theme: 'monochrome' } });
    expect(mono.lightSvg).toContain('fill="#111827"');
    expect(mono.darkSvg).toContain('fill="#F9FAFB"');
    expect(mono.stats.fillerCount).toBe(0);
  });

  it('escapes XML in descriptions and text-mode output', () => {
    const special = parseConfigText(
      'config:\n  font: sans\nskills:\n  - name: "R&D"\n    level: 9\n  - name: "C++"\n    level: 6\n',
      'special.yml',
    );
    const text = generateCloud(special, { override: { output_mode: 'text', fill_gaps: false } });
    expect(text.lightSvg).toContain('>R&amp;D</text>');
    expect(text.lightSvg).toContain('>C++</text>');
    expect(text.lightSvg).toContain(
      '<desc id="desc">Word cloud of 2 skills: R&amp;D (9), C++ (6)</desc>',
    );

    const path = generateCloud(special, { override: { fill_gaps: false } });
    expect(path.lightSvg).toContain('R&amp;D (9)');
  });

  it('explains missing glyph coverage instead of emitting empty boxes', () => {
    const cjk = parseConfigText('skills:\n  - name: "開発"\n    level: 5\n', 'cjk.yml');
    expect(() => generateCloud(cjk)).toThrow(/does not cover/);
  });

  it('renders Devicon artwork in path and text output modes', () => {
    const assets = new Map<string, LoadedDeviconAsset>([
      [
        'react:original',
        parseDeviconSvg(
          '<svg viewBox="0 0 128 128"><circle id="atom" cx="64" cy="64" r="11"/></svg>',
          'react',
          'original',
        )!,
      ],
      [
        'react:original-wordmark',
        parseDeviconSvg(
          '<svg viewBox="0 0 128 64"><path d="M0 0h10v10z"/></svg>',
          'react',
          'original-wordmark',
        )!,
      ],
      [
        'typescript:original',
        parseDeviconSvg(
          '<svg viewBox="0 0 128 128"><rect id="ts" width="128" height="128"/></svg>',
          'typescript',
          'original',
        )!,
      ],
    ]);
    const fonts = createNodeFontProvider();
    const skills = [
      { name: 'React', level: 9, icon: 'original', text: 'original-wordmark' },
      { name: 'TypeScript', level: 8, icon: 'default' },
      { name: 'Node.js', level: 7 },
    ];

    const path = renderScheme({
      skills,
      config: {
        width: 600,
        height: 300,
        theme: 'coral-navy',
        shape: 'rectangle',
        font: 'condensed',
        fillGaps: false,
        outputMode: 'path',
      },
      scheme: 'light',
      fonts,
      assets,
    });
    expect(path.stats.placedCount).toBe(3);
    expect(path.svg).toContain('id="dv-react-original-atom"');
    expect(path.svg).toContain('id="dv-typescript-original-ts"');
    // Only the plain-text Node.js skill uses a reusable outlined glyph.
    expect(path.svg.match(/<path id="w\d+"/g)).toHaveLength(1);
    expect(path.svg.match(/<use href="#w\d+"/g)).toHaveLength(1);

    const text = renderScheme({
      skills,
      config: {
        width: 600,
        height: 300,
        theme: 'coral-navy',
        shape: 'rectangle',
        font: 'condensed',
        fillGaps: false,
        outputMode: 'text',
      },
      scheme: 'light',
      fonts,
      assets,
    });
    // Icon + Default text keeps the skill name as an SVG <text> next to the icon.
    expect(text.svg).toContain('>TypeScript</text>');
    expect(text.svg).toContain('>Node.js</text>');
    expect(text.svg).toContain('id="dv-react-original-atom"');
    // Wordmark replaces the React text label entirely.
    expect(text.svg).not.toContain('>React</text>');
  });

  it('applies custom default text colors in path and text modes and ignores them for wordmarks', () => {
    const assets = new Map<string, LoadedDeviconAsset>([
      [
        'react:original',
        parseDeviconSvg(
          '<svg viewBox="0 0 128 128"><circle id="atom" cx="64" cy="64" r="11"/></svg>',
          'react',
          'original',
        )!,
      ],
      [
        'react:original-wordmark',
        parseDeviconSvg(
          '<svg viewBox="0 0 128 64"><path d="M0 0h10v10z"/></svg>',
          'react',
          'original-wordmark',
        )!,
      ],
    ]);
    const fonts = createNodeFontProvider();
    const baseConfig = {
      width: 600,
      height: 300,
      theme: 'coral-navy' as const,
      shape: 'rectangle' as const,
      font: 'condensed' as const,
      fillGaps: false,
    };

    const colored = renderScheme({
      skills: [
        { name: 'Node.js', level: 9, textColor: '#123456' },
        { name: 'React', level: 8, icon: 'original', textColor: '#abcdef' },
        { name: 'TypeScript', level: 7, textColor: 'not-a-color' },
      ],
      config: { ...baseConfig, outputMode: 'path' },
      scheme: 'light',
      fonts,
      assets,
    });
    expect(colored.svg).toContain('fill="#123456"');
    expect(colored.svg).toContain('fill="#abcdef"');
    expect(colored.svg).not.toContain('not-a-color');
    expect(colored.svg).toContain('id="dv-react-original-atom"');
    expect(colored.svg).toContain('<use href="#w0" fill="#123456"');
    // TypeScript has an invalid custom color and keeps its palette slot fill.
    expect(colored.svg).toContain('<use href="#w1" fill="#1B2A4A"');

    const textMode = renderScheme({
      skills: [{ name: 'Node.js', level: 9, textColor: '#123456' }],
      config: { ...baseConfig, outputMode: 'text' },
      scheme: 'dark',
      fonts,
    });
    expect(textMode.svg).toContain('font-weight="700" fill="#123456">Node.js</text>');

    const wordmark = renderScheme({
      skills: [{ name: 'React', level: 9, text: 'original-wordmark', textColor: '#ff0000' }],
      config: { ...baseConfig, outputMode: 'path' },
      scheme: 'light',
      fonts,
      assets,
    });
    expect(wordmark.svg).toContain('<path d="M0 0h10v10z"/>');
    expect(wordmark.svg).not.toContain('#ff0000');
  });

  it('sizes trimmed artwork strictly by level and normalizes viewBox padding', () => {
    const fonts = createNodeFontProvider();
    const padded = parseDeviconSvg(
      '<svg viewBox="0 0 128 128"><rect x="32" y="48" width="64" height="32"/></svg>',
      'react',
      'original',
    )!;
    // Tight bounds are 64x32 (aspect 2), so scaling to a 200x100 artwork box
    // needs a 3.125x inner scale rather than the raw 1.5625x viewBox scale.
    const assets = new Map<string, LoadedDeviconAsset>([
      ['react:original', padded],
      ['typescript:original', assetsFixture('typescript')],
    ]);
    const render = (skills: Array<{ name: string; level: number; icon: string }>) =>
      renderScheme({
        skills,
        config: {
          width: 840,
          height: 420,
          theme: 'coral-navy',
          shape: 'rectangle',
          font: 'condensed',
          fillGaps: false,
          outputMode: 'path',
        },
        scheme: 'light',
        fonts,
        assets,
      }).svg;

    const high = render([{ name: 'React', level: 10, icon: 'original' }]);
    const low = render([{ name: 'React', level: 5, icon: 'original' }]);
    const placements = [
      ...high.matchAll(/<g transform="translate\([^)]+\) scale\(([\d.]+)\)">/g),
    ].map((match) => Number(match[1]));
    expect(placements).toEqual([0.756]);
    expect(
      [...low.matchAll(/<g transform="translate\([^)]+\) scale\(([\d.]+)\)">/g)].map((match) =>
        Number(match[1]),
      ),
    ).toEqual([0.3083]);
    // The padded 64x32 geometry fills the 2:1 artwork box (inner scale = 3.125).
    expect(high).toContain('scale(3.125 3.125)');

    // Same level: a full-bleed square asset and the 2:1 asset share the same
    // outer level scale, with only their intrinsic aspect ratios differing.
    const sameLevel = render([
      { name: 'TypeScript', level: 8, icon: 'original' },
      { name: 'React', level: 8, icon: 'original' },
    ]);
    const outer = [...sameLevel.matchAll(/scale\(([\d.]+)\)"><g /g)].map((match) => match[1]);
    expect(outer).toEqual(['0.552', '0.552']);
  });

  it('rejects invalid seeds', () => {
    expect(() => generateCloud(doc, { seed: -1 })).toThrow(/seed must be an integer/);
    expect(() => generateCloud(doc, { seed: 1.5 })).toThrow(/seed must be an integer/);
    expect(() => generateCloud(doc, { seed: 0x1_0000_0000 })).toThrow(/seed must be an integer/);
  });
});
