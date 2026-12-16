import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { generateCloud, loadConfigFile } from '../src/index.js';

const doc = loadConfigFile(fileURLToPath(new URL('../skills.yml', import.meta.url)));

function hash(svg: string): string {
  return createHash('sha256').update(svg, 'utf8').digest('hex');
}

describe('SVG snapshots', () => {
  it('matches the recorded default skills.yml output', () => {
    const result = generateCloud(doc);
    expect(hash(result.lightSvg)).toMatchSnapshot('default light');
    expect(hash(result.darkSvg)).toMatchSnapshot('default dark');
  });

  it('matches the recorded ellipse + warm-earth + mixed-font output', () => {
    const result = generateCloud(doc, {
      override: { shape: 'ellipse', theme: 'warm-earth', font: 'mixed' },
    });
    expect(hash(result.lightSvg)).toMatchSnapshot('ellipse warm-earth mixed light');
  });

  it('matches the recorded text-mode output', () => {
    const result = generateCloud(doc, { override: { output_mode: 'text' } });
    expect(hash(result.lightSvg)).toMatchSnapshot('text mode light');
  });
});
