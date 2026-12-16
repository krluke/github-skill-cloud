import { describe, expect, it } from 'vitest';
import {
  DEVICON_ICON_BASE_URL,
  deviconClientData,
  deviconVariantLabel,
  getDeviconAssets,
  iconChoices,
  textChoices,
} from '../src/devicon.js';

describe('Devicon skill assets', () => {
  it('maps preview skill names to Devicon slugs case-insensitively', () => {
    expect(getDeviconAssets('TypeScript')?.slug).toBe('typescript');
    expect(getDeviconAssets('typescript')?.slug).toBe('typescript');
    expect(getDeviconAssets('AWS')?.slug).toBe('amazonwebservices');
    expect(getDeviconAssets('React Native')?.slug).toBe('reactnative');
    expect(getDeviconAssets('Next.js')?.slug).toBe('nextjs');
    expect(getDeviconAssets('TypeScript')?.slug).toBe('typescript');
    expect(getDeviconAssets('unknown-skill')).toBeNull();
    expect(getDeviconAssets('')).toBeNull();
  });

  it('offers Default plus Devicon icon variants with CDN image URLs', () => {
    expect(iconChoices('TypeScript')).toEqual([
      { value: 'default', label: 'Default' },
      {
        value: 'original',
        label: 'Original',
        src: `${DEVICON_ICON_BASE_URL}/typescript/typescript-original.svg`,
      },
      {
        value: 'plain',
        label: 'Plain',
        src: `${DEVICON_ICON_BASE_URL}/typescript/typescript-plain.svg`,
      },
    ]);
    expect(iconChoices('Unknown')).toEqual([{ value: 'default', label: 'Default' }]);
  });

  it('offers only Default for text images when Devicon has no wordmark', () => {
    // TypeScript, AWS, and CI/CD have no Devicon wordmark.
    expect(textChoices('TypeScript')).toEqual([{ value: 'default', label: 'Default' }]);
    expect(textChoices('AWS')).toEqual([{ value: 'default', label: 'Default' }]);
    expect(textChoices('CI/CD')).toEqual([{ value: 'default', label: 'Default' }]);

    expect(textChoices('React')).toEqual([
      { value: 'default', label: 'Default' },
      {
        value: 'original-wordmark',
        label: 'Original Wordmark',
        src: `${DEVICON_ICON_BASE_URL}/react/react-original-wordmark.svg`,
      },
    ]);
  });

  it('labels variants and exposes lowercase client lookup data', () => {
    expect(deviconVariantLabel('default')).toBe('Default');
    expect(deviconVariantLabel('original')).toBe('Original');
    expect(deviconVariantLabel('plain-wordmark')).toBe('Plain Wordmark');
    expect(deviconVariantLabel('line-wordmark')).toBe('Line Wordmark');

    const data = deviconClientData();
    expect(data.typescript?.slug).toBe('typescript');
    expect(data.react?.texts).toContain('original-wordmark');
    expect(data['c++']?.slug).toBe('cplusplus');
  });
});
