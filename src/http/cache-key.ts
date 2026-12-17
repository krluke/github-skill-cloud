import type { ParsedQuery } from '../config/query.js';

const SVG_KEY_PREFIX = 'svg:';

function serializeSelections(selections: Record<string, string> | undefined): string {
  if (!selections) return '';
  return Object.entries(selections)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, variant]) => `${name}:${variant}`)
    .join(',');
}

export function canonicalQuery(query: ParsedQuery): string {
  const skills = (query.skills ?? []).map((skill) => `${skill.name}:${skill.level}`).join(',');
  return [
    `mode=${query.mode}`,
    `username=${query.username ?? ''}`,
    `skills=${skills}`,
    `icons=${serializeSelections(query.icons)}`,
    `texts=${serializeSelections(query.texts)}`,
    `textColors=${serializeSelections(query.textColors)}`,
    `theme=${query.theme}`,
    `scheme=${query.scheme}`,
    `shape=${query.shape}`,
    `width=${query.width}`,
    `height=${query.height}`,
    `x=${query.x}`,
    `y=${query.y}`,
    `font=${query.font}`,
    `topics=${query.topics}`,
    `forks=${query.forks}`,
    `seed=${query.seed}`,
  ].join('&');
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function svgCacheKey(query: ParsedQuery): Promise<string> {
  return `${SVG_KEY_PREFIX}${await sha256Hex(canonicalQuery(query))}`;
}
