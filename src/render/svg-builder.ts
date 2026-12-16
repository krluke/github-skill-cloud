import type { Palette } from '../config/themes.js';
import type { Placement } from '../layout/packer.js';
import { escapeXml } from '../util.js';
import { FONT_FAMILIES, REFERENCE_SIZE } from '../adapters/font.js';
import { formatCoord, formatScale } from './optimizer.js';

export type OutputMode = 'path' | 'text';

export interface RenderOptions {
  width: number;
  height: number;
  palette: Palette;
  mode: OutputMode;
  title: string;
  description: string;
}

function scaleFor(placement: Placement): number {
  return placement.size / REFERENCE_SIZE;
}

function placementTransform(placement: Placement): string {
  const { cx, cy, width, height, angle } = placement;
  const scale = formatScale(scaleFor(placement));
  if (angle === 0) {
    return `translate(${formatCoord(cx - width / 2)} ${formatCoord(cy - height / 2)}) scale(${scale})`;
  }
  return (
    `translate(${formatCoord(cx)} ${formatCoord(cy)}) rotate(${angle}) ` +
    `translate(${formatCoord(-width / 2)} ${formatCoord(-height / 2)}) scale(${scale})`
  );
}

/**
 * Render one SVG. Geometry comes from a single shared placement list, so the
 * light and dark variants are pixel-identical apart from fill colors.
 */
export function renderSvg(placements: readonly Placement[], options: RenderOptions): string {
  const { width, height, palette, mode, title, description } = options;
  const lines: string[] = [];

  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" ` +
      `width="${width}" height="${height}" role="img" aria-labelledby="title desc">`,
  );
  lines.push(`  <title id="title">${escapeXml(title)}</title>`);
  lines.push(`  <desc id="desc">${escapeXml(description)}</desc>`);

  if (mode === 'path') {
    // One outlined path per unique (font, text); placements reference it with
    // <use>, which keeps echo-heavy clouds small.
    const ids = new Map<string, string>();
    const defs: string[] = [];
    for (const placement of placements) {
      const key = `${placement.font}\u0000${placement.text}`;
      if (ids.has(key)) continue;
      const id = `w${ids.size}`;
      ids.set(key, id);
      defs.push(`    <path id="${id}" d="${placement.glyph.pathData}"/>`);
    }

    if (defs.length > 0) {
      lines.push('  <defs>');
      lines.push(...defs);
      lines.push('  </defs>');
    }

    lines.push('  <g>');
    for (const placement of placements) {
      const id = ids.get(`${placement.font}\u0000${placement.text}`);
      const fill = palette[placement.colorSlot] ?? palette[3];
      lines.push(
        `    <use href="#${id}" fill="${fill}" transform="${placementTransform(placement)}"/>`,
      );
    }
    lines.push('  </g>');
  } else {
    lines.push('  <g>');
    for (const placement of placements) {
      const scale = scaleFor(placement);
      const baseline = formatCoord(placement.glyph.baseline * scale - placement.height / 2);
      const fill = palette[placement.colorSlot] ?? palette[3];
      const transform =
        placement.angle === 0
          ? `translate(${formatCoord(placement.cx)} ${formatCoord(placement.cy)})`
          : `translate(${formatCoord(placement.cx)} ${formatCoord(placement.cy)}) rotate(${placement.angle})`;
      lines.push(
        `    <text transform="${transform}" x="${formatCoord(-placement.width / 2)}" y="${baseline}" ` +
          `font-family="${FONT_FAMILIES[placement.font]}" font-size="${formatCoord(placement.size)}" ` +
          `font-weight="700" fill="${fill}">${escapeXml(placement.text)}</text>`,
      );
    }
    lines.push('  </g>');
  }

  lines.push('</svg>');
  return `${lines.join('\n')}\n`;
}
