import { fmt } from '../util.js';

/** Format a placement coordinate compactly (at most 2 decimal places). */
export function formatCoord(value: number): string {
  return fmt(value, 2);
}

/** Format a glyph-scale multiplier with extra precision for path outlining. */
export function formatScale(value: number): string {
  return fmt(value, 4);
}
