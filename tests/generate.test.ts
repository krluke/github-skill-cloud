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

const doc = loadConfigFile(fileURLToPath(new URL('../skills.yml', import.meta.url)));

function transforms(svg: string): string[] {
  return [...svg.matchAll(/transform="([^"]+)"/g)].map((match) => match[1]!);
}

function fills(svg: string): string[] {
  return [...svg.matchAll(/fill="([^"]+)"/g)].map((match) => match[1]!);
}

describe('generateCloud', () => {
  it('renders light and dark SVGs with identical geometry and different palettes', () => {
    const result = generateCloud(doc);
    const { lightSvg, darkSvg, stats } = result;

    expect(transforms(lightSvg).length).toBeGreaterThan(11);
    expect(transforms(lightSvg)).toEqual(transforms(darkSvg));
    expect(fills(lightSvg)).not.toEqual(fills(darkSvg));
    expect(fills(lightSvg)[0]).toBe('#E04F3E'); // coral-navy light primary accent
    expect(fills(darkSvg)[0]).toBe('#FF6B5B'); // coral-navy dark primary accent

    expect(stats.seed).toBe(DEFAULT_SEED);
    expect(stats.skillCount).toBe(11);
    expect(stats.placedCount).toBe(11);
    expect(stats.fillerCount).toBeGreaterThan(0);
    expect(stats.coverage).toBeGreaterThan(0.3);
    expect(stats.coverage).toBeLessThanOrEqual(1);
    expect(stats.unplaced).toEqual([]);
  });

  it('emits accessible, self-describing SVG roots', () => {
    const { lightSvg } = generateCloud(doc, { override: { fill_gaps: false } });
    expect(lightSvg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 840 420" width="840" height="420" role="img" aria-labelledby="title desc">/);
    expect(lightSvg).toContain('<title id="title">Skill cloud</title>');
    expect(lightSvg).toContain('<desc id="desc">Word cloud of 11 skills: TypeScript (10), React (9),');
    // The description lists each skill once, never the echo duplicates.
    expect(lightSvg.match(/TypeScript \(10\)/g)).toHaveLength(1);
    expect(lightSvg.endsWith('</svg>\n')).toBe(true);
  });

  it('outlines glyphs as reusable paths in path mode', () => {
    const { lightSvg } = generateCloud(doc, { override: { fill_gaps: false } });
    expect(lightSvg).toContain('<defs>');
    expect(lightSvg).toContain('<path id="w0" d="M');
    expect(lightSvg).toContain('<use href="#w0" fill="#E04F3E" transform="');
    expect(lightSvg).not.toContain('<text');
    // Echo mode reuses the 11 unique glyph outlines for every placement.
    const filled = generateCloud(doc);
    const withEchoes = filled.lightSvg;
    const defsCount = withEchoes.match(/<path id="w\d+"/g)?.length ?? 0;
    const useCount = withEchoes.match(/<use href="#w\d+"/g)?.length ?? 0;
    expect(defsCount).toBe(11);
    expect(useCount).toBe(filled.stats.placedCount + filled.stats.fillerCount);
  });

  it('reuses one outline per word regardless of echo size', () => {
    const { lightSvg } = generateCloud(doc, { override: { fill_gaps: true } });
    const uses = [...lightSvg.matchAll(/<use href="#(w\d+)"[^>]*scale\(([\d.]+)\)/g)];
    expect(uses.length).toBeGreaterThan(11);
    const tsScales = new Set(
      uses.filter((match) => match[1] === 'w0').map((match) => match[2]),
    );
    expect(tsScales.size).toBeGreaterThan(1); // primary + echoes at different sizes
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

    const rect = generateCloud(doc);
    const ellipse = generateCloud(doc, { override: { shape: 'ellipse' } });
    expect(ellipse.lightSvg).not.toBe(rect.lightSvg);
    expect(ellipse.stats.shape).toBe('ellipse');
    expect(ellipse.stats.fillerCount).toBeLessThan(rect.stats.fillerCount);
    expect(ellipse.lightSvg).toContain('viewBox="0 0 840 420"');

    const mono = generateCloud(doc, { override: { theme: 'monochrome' } });
    expect(mono.lightSvg).toContain('fill="#111827"');
    expect(mono.darkSvg).toContain('fill="#F9FAFB"');
    expect(mono.stats.fillerCount).toBeGreaterThan(0);
  });

  it('escapes XML in descriptions and text-mode output', () => {
    const special = parseConfigText(
      'config:\n  font: sans\nskills:\n  - name: "R&D"\n    level: 9\n  - name: "C++"\n    level: 6\n',
      'special.yml',
    );
    const text = generateCloud(special, { override: { output_mode: 'text', fill_gaps: false } });
    expect(text.lightSvg).toContain('>R&amp;D</text>');
    expect(text.lightSvg).toContain('>C++</text>');
    expect(text.lightSvg).toContain('<desc id="desc">Word cloud of 2 skills: R&amp;D (9), C++ (6)</desc>');

    const path = generateCloud(special, { override: { fill_gaps: false } });
    expect(path.lightSvg).toContain('R&amp;D (9)');
  });

  it('explains missing glyph coverage instead of emitting empty boxes', () => {
    const cjk = parseConfigText('skills:\n  - name: "開発"\n    level: 5\n', 'cjk.yml');
    expect(() => generateCloud(cjk)).toThrow(/does not cover/);
  });

  it('rejects invalid seeds', () => {
    expect(() => generateCloud(doc, { seed: -1 })).toThrow(/seed must be an integer/);
    expect(() => generateCloud(doc, { seed: 1.5 })).toThrow(/seed must be an integer/);
    expect(() => generateCloud(doc, { seed: 0x1_0000_0000 })).toThrow(/seed must be an integer/);
  });
});
