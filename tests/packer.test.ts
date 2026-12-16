import { describe, expect, it } from 'vitest';
import {
  ECHO_MAX_PER_TEXT,
  ECHO_MIN_DISTANCE,
  FILL_MAX_WORDS,
  FILL_REGION_MARGIN,
  MASK_PADDING,
  PRIMARY_MIN_SCALE,
  WORD_GUTTER,
  colorSlotForLevel,
  packSkills,
  type PackOptions,
  type PackResult,
} from '../src/layout/packer.js';
import {
  FILLER_MAX_SIZE,
  FILLER_MIN_SIZE,
  MIN_FONT_SIZE,
  fontSizeForLevel,
} from '../src/layout/scaler.js';
import { boxOf, makeWords } from './helpers.js';

const BASE: PackOptions = {
  width: 840,
  height: 420,
  shape: 'rectangle',
  seed: 42,
  fillGaps: true,
};

function assertInsideRect(result: PackResult, width: number, height: number): void {
  const eps = 0.02;
  for (const placement of result.placements) {
    const box = boxOf(placement);
    expect(box.left, `${placement.text} left`).toBeGreaterThanOrEqual(MASK_PADDING - eps);
    expect(box.right, `${placement.text} right`).toBeLessThanOrEqual(width - MASK_PADDING + eps);
    expect(box.top, `${placement.text} top`).toBeGreaterThanOrEqual(MASK_PADDING - eps);
    expect(box.bottom, `${placement.text} bottom`).toBeLessThanOrEqual(height - MASK_PADDING + eps);
  }
}

function assertNoOverlaps(result: PackResult): void {
  // Allow for the sub-0.01px shift introduced by rounding centers to 2 decimals.
  const eps = 0.02;
  const boxes = result.placements.map((placement) => ({ placement, box: boxOf(placement) }));
  for (let i = 0; i < boxes.length; i += 1) {
    const a = boxes[i]!;
    for (let j = i + 1; j < boxes.length; j += 1) {
      const b = boxes[j]!;
      const sepX = Math.abs(a.placement.cx - b.placement.cx) - (a.box.w + b.box.w) / 2;
      const sepY = Math.abs(a.placement.cy - b.placement.cy) - (a.box.h + b.box.h) / 2;
      const separated = sepX >= WORD_GUTTER - eps || sepY >= WORD_GUTTER - eps;
      if (!separated) {
        throw new Error(
          `"${a.placement.text}" and "${b.placement.text}" overlap or violate the gutter ` +
            `(sepX=${sepX.toFixed(3)}, sepY=${sepY.toFixed(3)})`,
        );
      }
    }
  }
}

describe('packSkills - placement invariants', () => {
  it('places every skill inside the padded rectangle without overlaps', () => {
    const result = packSkills(makeWords(), BASE);
    expect(result.unplaced).toEqual([]);
    expect(result.placements.filter((p) => p.role === 'primary')).toHaveLength(11);
    assertInsideRect(result, BASE.width, BASE.height);
    assertNoOverlaps(result);
  });

  it('keeps every glyph-box corner inside the ellipse mask', () => {
    const options: PackOptions = { ...BASE, shape: 'ellipse' };
    const result = packSkills(makeWords(), options);
    expect(result.placements.length).toBeGreaterThan(11);

    const cx = options.width / 2;
    const cy = options.height / 2;
    const rx = options.width / 2 - MASK_PADDING;
    const ry = options.height / 2 - MASK_PADDING;
    for (const placement of result.placements) {
      const box = boxOf(placement);
      for (const x of [box.left, box.right]) {
        for (const y of [box.top, box.bottom]) {
          const value = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
          expect(value, `${placement.text} corner (${x}, ${y})`).toBeLessThanOrEqual(1 + 1e-3);
        }
      }
    }
    assertNoOverlaps(result);
  });

  it('is deterministic for a fixed seed and ignores input order', () => {
    const first = packSkills(makeWords(), BASE);
    const second = packSkills(makeWords(), BASE);
    const reversed = packSkills(makeWords([...makeWords()].reverse().map((w) => [w.text, w.level])), BASE);
    expect(JSON.stringify(second.placements)).toBe(JSON.stringify(first.placements));
    expect(JSON.stringify(reversed)).toBe(JSON.stringify(first));
  });

  it('produces a different layout for a different seed', () => {
    const a = packSkills(makeWords(), BASE);
    const b = packSkills(makeWords(), { ...BASE, seed: 43 });
    expect(JSON.stringify(b.placements)).not.toBe(JSON.stringify(a.placements));
  });
});

describe('packSkills - sizing and rotation policy', () => {
  it('sizes primary skills from the power scale, shrinking at most 30%', () => {
    const result = packSkills(makeWords(), BASE);
    for (const placement of result.placements.filter((p) => p.role === 'primary')) {
      const base = fontSizeForLevel(placement.level, BASE.height);
      const floor = Math.max(MIN_FONT_SIZE, base * PRIMARY_MIN_SCALE);
      expect(placement.size, placement.text).toBeLessThanOrEqual(base + 0.01);
      expect(placement.size, placement.text).toBeGreaterThanOrEqual(floor - 0.02);
    }
    // In the default cloud nothing needs to shrink.
    const ts = result.placements.find((p) => p.role === 'primary' && p.text === 'TypeScript')!;
    expect(ts.size).toBe(fontSizeForLevel(10, BASE.height));
  });

  it('places hero skills (level >= 8) horizontally and rotates some smaller skills', () => {
    const result = packSkills(makeWords(), BASE);
    const primary = result.placements.filter((p) => p.role === 'primary');
    for (const placement of primary.filter((p) => p.level >= 8)) {
      expect(placement.angle, placement.text).toBe(0);
    }
    const small = primary.filter((p) => p.level < 8);
    const vertical = small.filter((p) => p.angle !== 0);
    expect(vertical.length).toBeGreaterThan(0);
    expect(vertical.length).toBeLessThan(small.length);
    for (const placement of result.placements) {
      expect([0, 90, -90]).toContain(placement.angle);
    }
  });

  it('assigns color slots by level tier relative to the top skill', () => {
    const result = packSkills(makeWords(), BASE);
    const slot = (text: string): number =>
      result.placements.find((p) => p.role === 'primary' && p.text === text)!.colorSlot;
    expect(slot('TypeScript')).toBe(0); // 10 = top
    expect(slot('React')).toBe(1); // 9
    expect(slot('Next.js')).toBe(1); // 8
    expect(slot('PostgreSQL')).toBe(2); // 7
    expect(slot('AWS')).toBe(2); // 6
    expect(slot('Python')).toBe(3); // 5
    expect(slot('Rust')).toBe(3); // 3
    for (const filler of result.placements.filter((p) => p.role === 'filler')) {
      expect(filler.colorSlot).toBe(3);
    }
    expect(colorSlotForLevel(3, 3)).toBe(0);
    expect(colorSlotForLevel(1, 3)).toBe(1);
  });
});

describe('packSkills - gap filling', () => {
  it('adds small echo words when fill_gaps is enabled', () => {
    const withFill = packSkills(makeWords(), BASE);
    const withoutFill = packSkills(makeWords(), { ...BASE, fillGaps: false });

    expect(withoutFill.fillerCount).toBe(0);
    expect(withoutFill.placements).toHaveLength(11);
    expect(withFill.fillerCount).toBeGreaterThan(0);
    expect(withFill.fillerCount).toBeLessThanOrEqual(FILL_MAX_WORDS);
    expect(withFill.coverage).toBeGreaterThan(withoutFill.coverage + 0.05);
    assertNoOverlaps(withFill);
    assertInsideRect(withFill, BASE.width, BASE.height);
  });

  it('keeps the cloud compact and centered instead of stretching to the canvas edges', () => {
    const withFill = packSkills(makeWords(), BASE);
    const withoutFill = packSkills(makeWords(), { ...BASE, fillGaps: false });

    const cloudBounds = (result: PackResult) => {
      const boxes = result.placements.map((placement) => boxOf(placement));
      const left = Math.min(...boxes.map((box) => box.left));
      const right = Math.max(...boxes.map((box) => box.right));
      const top = Math.min(...boxes.map((box) => box.top));
      const bottom = Math.max(...boxes.map((box) => box.bottom));
      return {
        left,
        right,
        top,
        bottom,
        width: right - left,
        height: bottom - top,
        cx: (left + right) / 2,
        cy: (top + bottom) / 2,
      };
    };

    const sparse = cloudBounds(withoutFill);
    const filled = cloudBounds(withFill);
    // Bounding box is centered on the canvas.
    expect(filled.cx).toBeCloseTo(BASE.width / 2, 1);
    expect(filled.cy).toBeCloseTo(BASE.height / 2, 1);
    // Filling only pads the primary cluster slightly; words do not spread to edges.
    expect(filled.width).toBeLessThanOrEqual(sparse.width + 2 * FILL_REGION_MARGIN + 2);
    expect(filled.height).toBeLessThanOrEqual(sparse.height + 2 * FILL_REGION_MARGIN + 2);
    expect(filled.left).toBeGreaterThan(BASE.width * 0.2);
    expect(filled.right).toBeLessThan(BASE.width * 0.8);
    expect(filled.top).toBeGreaterThan(0);
    expect(filled.bottom).toBeLessThan(BASE.height);

    // Same compact centering inside the ellipse mask.
    const ellipse = packSkills(makeWords(), { ...BASE, shape: 'ellipse' });
    const ellipseBounds = cloudBounds(ellipse);
    expect(ellipseBounds.cx).toBeCloseTo(BASE.width / 2, 1);
    expect(ellipseBounds.cy).toBeCloseTo(BASE.height / 2, 1);
    expect(ellipseBounds.width).toBeLessThan(BASE.width * 0.6);
    expect(ellipseBounds.height).toBeLessThan(BASE.height * 0.9);
  });

  it('keeps echoes at 11-16px, capped per name, and spread apart', () => {
    const result = packSkills(makeWords(), BASE);
    const fillers = result.placements.filter((p) => p.role === 'filler');
    expect(fillers.length).toBe(result.fillerCount);

    const counts = new Map<string, number>();
    const centers = new Map<string, { cx: number; cy: number }[]>();
    for (const filler of fillers) {
      expect(filler.size).toBeGreaterThanOrEqual(FILLER_MIN_SIZE);
      expect(filler.size).toBeLessThanOrEqual(FILLER_MAX_SIZE);
      counts.set(filler.text, (counts.get(filler.text) ?? 0) + 1);
    }
    for (const [text, count] of counts) {
      expect(count, text).toBeLessThanOrEqual(ECHO_MAX_PER_TEXT);
    }

    // Echoes of the same word never sit next to each other like a typo.
    for (const placement of result.placements) {
      const list = centers.get(placement.text) ?? [];
      for (const other of list) {
        const distance = Math.hypot(placement.cx - other.cx, placement.cy - other.cy);
        expect(distance, `${placement.text} duplicates`).toBeGreaterThanOrEqual(
          ECHO_MIN_DISTANCE - 0.05,
        );
      }
      list.push({ cx: placement.cx, cy: placement.cy });
      centers.set(placement.text, list);
    }
  });

  it('does not generate duplicate echoes for larger skill sets', () => {
    const many: [string, number][] = [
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
      ['Go', 6],
      ['Java', 5],
      ['Kotlin', 4],
      ['Swift', 3],
      ['Redis', 5],
    ];
    const result = packSkills(makeWords(many), BASE);
    const names = result.placements.map((p) => p.text);
    expect(new Set(names).size).toBe(names.length); // no repeats beyond the 16 skills
    expect(result.fillerCount).toBe(0);
    assertNoOverlaps(result);
    assertInsideRect(result, BASE.width, BASE.height);
  });

  it('reports skills it cannot fit instead of failing', () => {
    const options: PackOptions = {
      width: 200,
      height: 100,
      shape: 'rectangle',
      seed: 7,
      fillGaps: false,
    };
    const words = makeWords();
    const result = packSkills(words, options);
    const primary = result.placements.filter((p) => p.role === 'primary');
    expect(result.unplaced.length).toBeGreaterThan(0);
    // Every skill is either placed or reported as unplaced - none is lost silently.
    expect(primary.length + result.unplaced.length).toBe(words.length);
    assertInsideRect(result, options.width, options.height);
    assertNoOverlaps(result);

    const rescued = packSkills(words, { ...options, fillGaps: true });
    expect(rescued.placements.length).toBeGreaterThanOrEqual(result.placements.length);
    expect(rescued.fillerCount).toBeGreaterThan(0);
    assertInsideRect(rescued, options.width, options.height);
    assertNoOverlaps(rescued);
  });
});
