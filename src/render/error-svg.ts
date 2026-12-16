import { escapeXml, fmt } from '../util.js';

export interface ErrorSvgOptions {
  /** Short, human-readable explanation rendered in the fallback card. */
  message: string;
  width?: number;
  height?: number;
  scheme?: 'light' | 'dark';
  title?: string;
}

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word.length > maxChars ? `${word.slice(0, maxChars - 1)}…` : word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.length > 0) {
    // Indicate truncation when the message did not fit completely.
    const joinedLength = lines.join(' ').length;
    if (joinedLength < text.replace(/\s+/g, ' ').trim().length) {
      const last = lines[maxLines - 1]!;
      lines[maxLines - 1] = `${last.slice(0, Math.max(1, maxChars - 1))}…`;
    }
  }
  return lines;
}

/**
 * Clean, self-contained fallback image served instead of a broken image icon
 * when parameters are invalid or GitHub upstream calls fail.
 */
export function renderErrorSvg(options: ErrorSvgOptions): string {
  const width = Math.min(1200, Math.max(200, Math.round(options.width ?? 840)));
  const height = Math.min(800, Math.max(100, Math.round(options.height ?? 420)));
  const scheme = options.scheme ?? 'light';
  const title = options.title ?? 'Skill cloud unavailable';
  const palette =
    scheme === 'dark'
      ? { bg: '#0d1117', border: '#30363d', title: '#f0f6fc', body: '#8b949e', accent: '#FF6B5B' }
      : { bg: '#ffffff', border: '#d0d7de', title: '#1f2328', body: '#57606a', accent: '#E04F3E' };

  const maxChars = Math.max(24, Math.floor((width - 96) / 7.2));
  const lines = wrapText(options.message, maxChars, 4);
  const titleY = height / 2 - 14 - (lines.length - 1) * 9;
  const lineHeight = 20;
  const bodyStartY = titleY + 30;

  const fontFamily = "system-ui, -apple-system, 'Segoe UI', sans-serif";
  const elements: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="title desc">`,
    `  <title id="title">${escapeXml(title)}</title>`,
    `  <desc id="desc">${escapeXml(options.message)}</desc>`,
    `  <rect width="${width}" height="${height}" rx="12" fill="${palette.bg}"/>`,
    `  <rect x="16" y="16" width="${width - 32}" height="${height - 32}" rx="8" fill="none" stroke="${palette.accent}" stroke-opacity="0.35" stroke-dasharray="6 6"/>`,
    `  <text x="${fmt(width / 2)}" y="${fmt(titleY)}" text-anchor="middle" font-family="${fontFamily}" font-size="20" font-weight="700" fill="${palette.title}">${escapeXml(title)}</text>`,
  ];
  lines.forEach((line, index) => {
    elements.push(
      `  <text x="${fmt(width / 2)}" y="${fmt(bodyStartY + index * lineHeight)}" text-anchor="middle" font-family="${fontFamily}" font-size="13" fill="${palette.body}">${escapeXml(line)}</text>`,
    );
  });
  elements.push('</svg>');
  return `${elements.join('\n')}\n`;
}
