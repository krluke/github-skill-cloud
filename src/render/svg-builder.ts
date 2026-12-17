import type { Palette } from '../config/themes.js';
import type { ArtworkItem, Placement } from '../layout/packer.js';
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

function artworkItemSvg(item: ArtworkItem, fill: string, mode: OutputMode): string {
  if (item.kind === 'text') {
    if (mode === 'path') {
      return (
        `<path d="${item.glyph.pathData}" fill="${fill}" ` +
        `transform="translate(${formatCoord(item.x)} ${formatCoord(item.y)})"/>`
      );
    }
    return (
      `<text transform="translate(${formatCoord(item.x)} ${formatCoord(item.y)})" x="0" ` +
      `y="${formatCoord(item.glyph.baseline)}" font-family="${FONT_FAMILIES[item.font]}" ` +
      `font-size="${REFERENCE_SIZE}" font-weight="700" fill="${fill}">` +
      `${escapeXml(item.text)}</text>`
    );
  }
  const { bounds } = item.asset;
  const scaleX = item.width / bounds.width;
  const scaleY = item.height / bounds.height;
  const offsetX = item.x - bounds.x * scaleX;
  const offsetY = item.y - bounds.y * scaleY;
  return (
    `<g transform="translate(${formatCoord(offsetX)} ${formatCoord(offsetY)}) ` +
    `scale(${formatScale(scaleX)} ${formatScale(scaleY)})">${item.asset.body}</g>`
  );
}

function artworkSvg(placement: Placement, fill: string, mode: OutputMode): string {
  const items = placement.artwork?.items ?? [];
  return (
    `<g transform="${placementTransform(placement)}">` +
    items.map((item) => artworkItemSvg(item, fill, mode)).join('') +
    `</g>`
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
    // <use>. Artwork placements embed their own icon/wordmark markup instead.
    const ids = new Map<string, string>();
    const defs: string[] = [];
    for (const placement of placements) {
      if (placement.artwork) continue;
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
      const fill = placement.textColor ?? palette[placement.colorSlot] ?? palette[3];
      if (placement.artwork) {
        lines.push(`    ${artworkSvg(placement, fill, mode)}`);
        continue;
      }
      const id = ids.get(`${placement.font}\u0000${placement.text}`);
      lines.push(
        `    <use href="#${id}" fill="${fill}" transform="${placementTransform(placement)}"/>`,
      );
    }
    lines.push('  </g>');
  } else {
    lines.push('  <g>');
    for (const placement of placements) {
      const fill = placement.textColor ?? palette[placement.colorSlot] ?? palette[3];
      if (placement.artwork) {
        lines.push(`    ${artworkSvg(placement, fill, mode)}`);
        continue;
      }
      const scale = scaleFor(placement);
      const baseline = formatCoord(placement.glyph.baseline * scale - placement.height / 2);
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
