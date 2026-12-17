import { describe, expect, it, vi } from 'vitest';
import {
  DEVICON_ICON_BASE_URL,
  DEVICON_SKILL_NAMES,
  PREVIEW_SKILL_NAMES,
  createFetchDeviconAssetProvider,
  deviconClientData,
  deviconVariantLabel,
  getDeviconAssets,
  iconChoices,
  parseDeviconSvg,
  resolveDeviconAssetRequest,
  textChoices,
} from '../src/devicon.js';

describe('Devicon skill assets', () => {
  it('maps preview skill names and aliases to Devicon slugs case-insensitively', () => {
    expect(getDeviconAssets('TypeScript')?.slug).toBe('typescript');
    expect(getDeviconAssets('typescript')?.slug).toBe('typescript');
    expect(getDeviconAssets('AWS')?.slug).toBe('amazonwebservices');
    expect(getDeviconAssets('amazonwebservices')?.slug).toBe('amazonwebservices');
    expect(getDeviconAssets('React Native')?.slug).toBe('reactnative');
    expect(getDeviconAssets('react-native')?.slug).toBe('reactnative');
    expect(getDeviconAssets('Next.js')?.slug).toBe('nextjs');
    expect(getDeviconAssets('unknown-skill')).toBeNull();
    expect(getDeviconAssets('')).toBeNull();
  });

  it('expands the selectable skill list across the Devicon catalog', () => {
    expect(DEVICON_SKILL_NAMES.length).toBeGreaterThan(600);
    for (const skill of ['Bash', 'Firebase', 'jQuery', 'Kotlin', 'Playwright', 'VS Code']) {
      expect(DEVICON_SKILL_NAMES).toContain(skill);
    }
    expect(DEVICON_SKILL_NAMES).toEqual(
      [...DEVICON_SKILL_NAMES].sort((a, b) => a.localeCompare(b)),
    );
    // Non-Devicon legacy names remain selectable.
    for (const extra of ['CI/CD', 'Machine Learning', 'REST']) {
      expect(PREVIEW_SKILL_NAMES).toContain(extra);
    }
    expect(PREVIEW_SKILL_NAMES.length).toBeGreaterThan(DEVICON_SKILL_NAMES.length);
  });

  it('offers Default plus Devicon icon variants with CDN image URLs', () => {
    expect(iconChoices('TypeScript')).toEqual([
      { value: 'default', label: 'Default' },
      {
        value: 'original',
        label: 'Original',
        src: `${DEVICON_ICON_BASE_URL}/typescript/typescript-original.svg`,
        slug: 'typescript',
      },
      {
        value: 'plain',
        label: 'Plain',
        src: `${DEVICON_ICON_BASE_URL}/typescript/typescript-plain.svg`,
        slug: 'typescript',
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
        slug: 'react',
      },
    ]);
  });

  it('resolves Default to the first icon variant and leaves Default text to font rendering', () => {
    expect(resolveDeviconAssetRequest('React', 'icons', 'default')).toEqual({
      slug: 'react',
      variant: 'original',
      key: 'react:original',
    });
    expect(resolveDeviconAssetRequest('React', 'icons', '')).toEqual({
      slug: 'react',
      variant: 'original',
      key: 'react:original',
    });
    // Unavailable explicit icon variants fall back to the first icon variant.
    expect(resolveDeviconAssetRequest('React', 'icons', 'line')).toEqual({
      slug: 'react',
      variant: 'original',
      key: 'react:original',
    });
    expect(resolveDeviconAssetRequest('React', 'texts', 'default')).toBeNull();
    expect(resolveDeviconAssetRequest('React', 'texts', 'original-wordmark')).toEqual({
      slug: 'react',
      variant: 'original-wordmark',
      key: 'react:original-wordmark',
    });
    expect(resolveDeviconAssetRequest('TypeScript', 'texts', 'original-wordmark')).toBeNull();
    expect(resolveDeviconAssetRequest('Unknown', 'icons', 'default')).toBeNull();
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
    expect(data.amazonwebservices?.slug).toBe('amazonwebservices');
    expect(data.aws?.slug).toBe('amazonwebservices');
    expect(data.reactnative?.slug).toBe('reactnative');
  });
});

describe('Devicon SVG parsing', () => {
  it('extracts geometry and namespaces ids, classes, and style selectors', () => {
    const asset = parseDeviconSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 64">` +
        `<script>alert(1)</script>` +
        `<defs><linearGradient id="a"><stop offset="0" stop-color="#fff"/></linearGradient>` +
        `<style>.cls-1{fill:url(#a)}</style></defs>` +
        `<path class="cls-1 extra" id="shape" fill="url(#a)" onclick="alert(1)" d="M0 0h10v10z"/></svg>`,
      'sample',
      'original',
    );
    expect(asset).not.toBeNull();
    // Geometry is 10x10 inside a 128x64 viewBox, so visual bounds are tight.
    expect(asset).toMatchObject({
      slug: 'sample',
      variant: 'original',
      viewBox: '0 0 128 64',
      width: 128,
      height: 64,
      bounds: { x: 0, y: 0, width: 10, height: 10 },
      aspectRatio: 1,
    });
    expect(asset!.body).not.toContain('<script');
    expect(asset!.body).not.toContain('onclick');
    expect(asset!.body).toContain('id="dv-sample-original-a"');
    expect(asset!.body).toContain('id="dv-sample-original-shape"');
    expect(asset!.body).toContain('fill="url(#dv-sample-original-a)"');
    expect(asset!.body).toContain('class="dv-sample-original-cls-1 dv-sample-original-extra"');
    expect(asset!.body).toContain('.dv-sample-original-cls-1{fill:url(#dv-sample-original-a)}');
  });

  it('rewrites xlink:href references for self-contained embedding', () => {
    const asset = parseDeviconSvg(
      '<svg viewBox="0 0 10 10"><defs><path id="p" d="M0 0h5v5z"/></defs>' +
        '<use xlink:href="#p" x="1" y="1"/></svg>',
      'links',
      'original',
    )!;
    expect(asset.body).not.toContain('xlink:href');
    expect(asset.body).toContain('href="#dv-links-original-p"');
  });

  it('rejects markup without an SVG body', () => {
    expect(parseDeviconSvg('<div>nope</div>', 'sample', 'original')).toBeNull();
    expect(parseDeviconSvg('<svg viewBox="0 0 10 10"></svg>', 'sample', 'original')).toBeNull();
  });

  it('trims built-in SVG padding so wordmarks and icons size consistently', () => {
    // A horizontal logo occupying only the middle of a 128x128 viewBox.
    const asset = parseDeviconSvg(
      '<svg viewBox="0 0 128 128"><defs><clipPath id="c"><rect width="128" height="128"/></clipPath></defs>' +
        '<path d="M20 50h88v20H20z"/></svg>',
      'padded',
      'original',
    )!;
    expect(asset.bounds).toEqual({ x: 20, y: 50, width: 88, height: 20 });
    expect(asset.aspectRatio).toBeCloseTo(4.4, 6);
  });

  it('fetches and caches Devicon assets from the configured base URL', async () => {
    const svg = '<svg viewBox="0 0 128 128"><circle cx="64" cy="64" r="10"/></svg>';
    const fetchImpl = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(svg, { status: 200 }),
    );
    const provider = createFetchDeviconAssetProvider({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      baseUrl: 'https://cdn.example/icons',
    });

    const first = await provider.get('react', 'original');
    const second = await provider.get('react', 'original');
    expect(first?.slug).toBe('react');
    expect(second).toBe(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('https://cdn.example/icons/react/react-original.svg');

    const missingFetch = vi.fn(async () => new Response('missing', { status: 404 }));
    const missingProvider = createFetchDeviconAssetProvider({
      fetchImpl: missingFetch as unknown as typeof fetch,
    });
    expect(await missingProvider.get('react', 'plain')).toBeNull();
    // Failed loads are not cached forever.
    await missingProvider.get('react', 'plain');
    expect(missingFetch).toHaveBeenCalledTimes(2);
  });
});
