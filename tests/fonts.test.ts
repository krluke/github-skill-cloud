import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createBundledFontProvider, createFontProvider } from '../src/adapters/font.js';
import { createNodeFontProvider, FONT_FILES } from '../src/adapters/font-node.js';
import { renderScheme } from '../src/core.js';

const fontDir = fileURLToPath(new URL('../assets/fonts', import.meta.url));

describe('font provider adapters', () => {
  it('renders identically from bundled bytes (Workers path) and filesystem fonts (Node path)', () => {
    const bundled = createBundledFontProvider({
      sans: fs.readFileSync(path.join(fontDir, FONT_FILES.sans)),
      condensed: fs.readFileSync(path.join(fontDir, FONT_FILES.condensed)),
      mono: fs.readFileSync(path.join(fontDir, FONT_FILES.mono)),
    });
    const node = createNodeFontProvider();
    const skills = [
      { name: 'TypeScript', level: 10 },
      { name: 'React', level: 8 },
      { name: 'Rust', level: 4 },
    ];
    const config = {
      width: 840,
      height: 420,
      theme: 'coral-navy' as const,
      shape: 'rectangle' as const,
      font: 'mixed' as const,
      fillGaps: false,
      outputMode: 'path' as const,
    };
    const fromBundled = renderScheme({ skills, config, scheme: 'dark', seed: 42, fonts: bundled });
    const fromNode = renderScheme({ skills, config, scheme: 'dark', seed: 42, fonts: node });
    expect(fromBundled.svg).toBe(fromNode.svg);
    expect(fromBundled.stats.placedCount).toBe(3);
  });

  it('accepts ArrayBuffer bytes and reports parse failures', () => {
    const bytes = fs.readFileSync(path.join(fontDir, FONT_FILES.condensed));
    const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const provider = createFontProvider(() => arrayBuffer);
    expect(provider.glyphFor('condensed', 'Docker').width).toBeGreaterThan(0);
    const broken = createFontProvider(() => new Uint8Array([1, 2, 3]));
    expect(() => broken.glyphFor('condensed', 'Docker')).toThrow(/failed to parse bundled font/);
  });

  it('reports missing characters and unknown fonts clearly', () => {
    const provider = createNodeFontProvider();
    expect(() => provider.glyphFor('condensed', '開発')).toThrow(/does not cover/);
    expect(() => provider.glyphFor('comic' as never, 'Hi')).toThrow(/unknown font/);
  });
});
