import { describe, expect, it } from 'vitest';
import { computeSvgContentBounds, parseViewBox } from '../src/svg-bounds.js';

describe('SVG content bounds', () => {
  it('parses viewBox strings', () => {
    expect(parseViewBox('0 0 128 128')).toEqual({ x: 0, y: 0, width: 128, height: 128 });
    expect(parseViewBox('-10, -20, 100, 50')).toEqual({
      x: -10,
      y: -20,
      width: 100,
      height: 50,
    });
    expect(parseViewBox('0 0 0 10')).toBeNull();
    expect(parseViewBox('nope')).toBeNull();
  });

  it('computes cubic and quadratic curve extrema', () => {
    const cubic = computeSvgContentBounds('<path d="M0 0C0 100 100 100 100 0z"/>');
    expect(cubic).not.toBeNull();
    expect(cubic!.x).toBeCloseTo(0, 6);
    expect(cubic!.x + cubic!.width).toBeCloseTo(100, 6);
    expect(cubic!.y).toBeCloseTo(0, 6);
    // The curve peaks at t=0.5 -> y = 75.
    expect(cubic!.y + cubic!.height).toBeCloseTo(75, 6);

    const quadratic = computeSvgContentBounds('<path d="M0 0Q50 100 100 0z"/>');
    expect(quadratic!.y + quadratic!.height).toBeCloseTo(50, 6);
  });

  it('supports arcs, relative commands, and closing segments', () => {
    const circle = computeSvgContentBounds(
      '<path d="M10 50a40 40 0 1 0 80 0 40 40 0 1 0-80 0z"/>',
    );
    expect(circle).not.toBeNull();
    expect(circle!.x).toBeCloseTo(10, 0);
    expect(circle!.y).toBeCloseTo(10, 0);
    expect(circle!.width).toBeCloseTo(80, 0);
    expect(circle!.height).toBeCloseTo(80, 0);

    const closed = computeSvgContentBounds('<path d="M0 0h20v10H40v20z"/>');
    expect(closed).toEqual({ x: 0, y: 0, width: 40, height: 30 });
  });

  it('combines primitives, ignores defs, and applies group transforms', () => {
    const bounds = computeSvgContentBounds(
      '<defs><clipPath id="c"><rect x="0" y="0" width="128" height="128"/></clipPath></defs>' +
        '<g transform="translate(10 20) scale(2)"><rect x="0" y="0" width="5" height="4"/></g>' +
        '<circle cx="50" cy="60" r="10"/>' +
        '<polygon points="0,0 2,4 0,4"/>',
    );
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeCloseTo(0, 6);
    expect(bounds!.y).toBeCloseTo(0, 6);
    expect(bounds!.width).toBeCloseTo(60, 6);
    expect(bounds!.height).toBeCloseTo(70, 6);
  });

  it('returns null when there is no supported visible geometry', () => {
    expect(computeSvgContentBounds('<style>.a{fill:red}</style>')).toBeNull();
    expect(computeSvgContentBounds('<path d="M0 0" display="none"/>')).toBeNull();
  });
});
