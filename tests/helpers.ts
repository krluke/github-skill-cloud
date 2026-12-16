import { createNodeFontProvider } from '../src/adapters/font-node.js';
import type { FontKey } from '../src/adapters/font.js';
import type { Placement, WordInput } from '../src/layout/packer.js';

const fonts = createNodeFontProvider();

/** The 11-skill example from skills.yml. */
export const SAMPLE_SKILLS: readonly [string, number][] = [
  ['TypeScript', 10],
  ['React', 9],
  ['Next.js', 8],
  ['Node.js', 8],
  ['PostgreSQL', 7],
  ['Docker', 7],
  ['AWS', 6],
  ['GraphQL', 6],
  ['Python', 5],
  ['Kubernetes', 4],
  ['Rust', 3],
];

export function makeWords(
  skills: readonly [string, number][] = SAMPLE_SKILLS,
  font: FontKey = 'condensed',
): WordInput[] {
  return skills.map(([text, level]) => ({
    text,
    level,
    font,
    glyph: fonts.glyphFor(font, text),
  }));
}

/** Axis-aligned box actually occupied by a placement (after any ±90° rotation). */
export function boxOf(placement: Placement) {
  const rotated = placement.angle !== 0;
  const w = rotated ? placement.height : placement.width;
  const h = rotated ? placement.width : placement.height;
  return {
    w,
    h,
    left: placement.cx - w / 2,
    right: placement.cx + w / 2,
    top: placement.cy - h / 2,
    bottom: placement.cy + h / 2,
  };
}
