import type { FontKey, GlyphInfo } from '../adapters/font.js';
import { round } from '../util.js';
import { mulberry32, shuffle, type Rng } from './prng.js';
import {
  FILLER_MAX_SIZE,
  FILLER_MIN_SIZE,
  MIN_FONT_SIZE,
  fillerFontSize,
  fontSizeForLevel,
} from './scaler.js';

export type Shape = 'rectangle' | 'ellipse';

export interface WordInput {
  text: string;
  level: number;
  font: FontKey;
  glyph: GlyphInfo;
}

export interface PackOptions {
  width: number;
  height: number;
  shape: Shape;
  seed: number;
  fillGaps: boolean;
}

export interface Placement {
  text: string;
  level: number;
  font: FontKey;
  glyph: GlyphInfo;
  role: 'primary' | 'filler';
  /** Font size in px. */
  size: number;
  /** Center of the unrotated glyph box, in px. */
  cx: number;
  cy: number;
  /** Unrotated glyph-box size in px (derived from the rounded size). */
  width: number;
  height: number;
  angle: 0 | 90 | -90;
  /** Palette slot 0..3. */
  colorSlot: number;
}

export interface UnplacedWord {
  text: string;
  level: number;
  size: number;
}

export interface PackResult {
  placements: Placement[];
  unplaced: UnplacedWord[];
  /** Filled fraction (0..1) of the shape mask, including gap-filler echoes. */
  coverage: number;
  fillerCount: number;
}

/** Inset from every canvas edge for the rectangle mask. */
export const MASK_PADDING = 16;
/** Minimum clear space between two glyph boxes. */
export const WORD_GUTTER = 3;
/** Skills at or above this level are placed horizontally first (readability). */
export const HERO_LEVEL = 8;
/** Probability that a skill below HERO_LEVEL is tried horizontally first. */
export const HORIZONTAL_PROBABILITY = 0.65;
/**
 * Coverage below which gap filling kicks in. Small 11-16px echoes cover a
 * limited area per word, so the realistic target for a small skill set is ~38%.
 */
export const FILL_TARGET_COVERAGE = 0.52;
/** Upper bound on small echo words added by fill_gaps. */
export const FILL_MAX_WORDS = 180;
/** Maximum number of echoes generated for any single skill name. */
export const ECHO_MAX_PER_TEXT = 20;
/** Minimum center distance between two placements of the same skill name. */
export const ECHO_MIN_DISTANCE = 80;
/** Echo duplicates are only generated for small skill sets. */
export const FILL_SKILL_LIMIT = 15;
/** Primary words may shrink to this fraction of their computed size before being dropped. */
export const PRIMARY_MIN_SCALE = 0.7;

// Spiral sampling: radial distance between turns and arc distance between samples.
const SPIRAL_PITCH = 2.4;
const SPIRAL_SPACING = 4.5;
const SPIRAL_MAX_ANGLE_STEP = 0.55;
const SPIRAL_MAX_SAMPLES = 120_000;
// Gap-filler echoes are tiny and numerous; rejection sampling inside the mask
// avoids rescanning the packed centre on every echo while keeping placement
// deterministic through the same PRNG.
const FILLER_SAMPLE_ATTEMPTS = 240;

const GRID_CELL = 48;

type Mask =
  | { kind: 'rect'; width: number; height: number; padding: number }
  | { kind: 'ellipse'; width: number; height: number; cx: number; cy: number; rx: number; ry: number };

interface Box {
  cx: number;
  cy: number;
  hw: number;
  hh: number;
}

interface Attempt {
  size: number;
  angle: 0 | 90 | -90;
  cx: number;
  cy: number;
}

function makeMask(width: number, height: number, shape: Shape): Mask {
  if (shape === 'rectangle') {
    return { kind: 'rect', width, height, padding: MASK_PADDING };
  }
  return {
    kind: 'ellipse',
    width,
    height,
    cx: width / 2,
    cy: height / 2,
    rx: Math.max(1, width / 2 - MASK_PADDING),
    ry: Math.max(1, height / 2 - MASK_PADDING),
  };
}

function maskArea(mask: Mask): number {
  if (mask.kind === 'rect') {
    return Math.max(0, mask.width - 2 * mask.padding) * Math.max(0, mask.height - 2 * mask.padding);
  }
  return Math.PI * mask.rx * mask.ry;
}

function inMask(mask: Mask, cx: number, cy: number, hw: number, hh: number): boolean {
  if (mask.kind === 'rect') {
    const p = mask.padding;
    return (
      cx - hw >= p && cx + hw <= mask.width - p && cy - hh >= p && cy + hh <= mask.height - p
    );
  }
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const nx = (cx + sx * hw - mask.cx) / mask.rx;
      const ny = (cy + sy * hh - mask.cy) / mask.ry;
      if (nx * nx + ny * ny > 1) return false;
    }
  }
  return true;
}

function canFit(mask: Mask, width: number, height: number): boolean {
  if (mask.kind === 'rect') {
    return width <= mask.width - 2 * mask.padding && height <= mask.height - 2 * mask.padding;
  }
  return width <= 2 * mask.rx && height <= 2 * mask.ry;
}

/** Uniform grid over placed boxes so spiral queries only test nearby neighbors. */
class BoxGrid {
  private readonly cells = new Map<number, Box[]>();

  private static key(gx: number, gy: number): number {
    return (gx + 1024) * 4096 + (gy + 1024);
  }

  private range(cx: number, cy: number, hw: number, hh: number, grow: number) {
    const minX = Math.floor((cx - hw - grow) / GRID_CELL);
    const maxX = Math.floor((cx + hw + grow) / GRID_CELL);
    const minY = Math.floor((cy - hh - grow) / GRID_CELL);
    const maxY = Math.floor((cy + hh + grow) / GRID_CELL);
    return { minX, maxX, minY, maxY };
  }

  insert(box: Box): void {
    const { minX, maxX, minY, maxY } = this.range(box.cx, box.cy, box.hw, box.hh, WORD_GUTTER);
    for (let gx = minX; gx <= maxX; gx += 1) {
      for (let gy = minY; gy <= maxY; gy += 1) {
        const key = BoxGrid.key(gx, gy);
        const bucket = this.cells.get(key);
        if (bucket) bucket.push(box);
        else this.cells.set(key, [box]);
      }
    }
  }

  collides(cx: number, cy: number, hw: number, hh: number): boolean {
    const { minX, maxX, minY, maxY } = this.range(cx, cy, hw, hh, WORD_GUTTER);
    for (let gx = minX; gx <= maxX; gx += 1) {
      for (let gy = minY; gy <= maxY; gy += 1) {
        const bucket = this.cells.get(BoxGrid.key(gx, gy));
        if (!bucket) continue;
        for (const box of bucket) {
          if (
            Math.abs(cx - box.cx) < hw + box.hw + WORD_GUTTER &&
            Math.abs(cy - box.cy) < hh + box.hh + WORD_GUTTER
          ) {
            return true;
          }
        }
      }
    }
    return false;
  }
}

/** Archimedean spiral outward from the mask center; returns the first valid center. */
function findSpot(
  hw: number,
  hh: number,
  mask: Mask,
  grid: BoxGrid,
  rand: Rng,
  accept?: (cx: number, cy: number) => boolean,
): { cx: number; cy: number } | null {
  const centerX = mask.width / 2;
  const centerY = mask.height / 2;
  // Farthest canvas corner from the center is a safe outer bound for every shape.
  const maxRadius = Math.hypot(centerX, centerY);
  const theta0 = rand() * Math.PI * 2;

  let theta = theta0;
  let radius = 0;
  let samples = 0;
  while (radius <= maxRadius && samples < SPIRAL_MAX_SAMPLES) {
    const cx = centerX + Math.cos(theta) * radius;
    const cy = centerY + Math.sin(theta) * radius;
    samples += 1;
    if (
      inMask(mask, cx, cy, hw, hh) &&
      !grid.collides(cx, cy, hw, hh) &&
      (!accept || accept(cx, cy))
    ) {
      return { cx, cy };
    }
    const dTheta = Math.min(SPIRAL_MAX_ANGLE_STEP, SPIRAL_SPACING / Math.max(radius, SPIRAL_SPACING));
    theta += dTheta;
    radius += (SPIRAL_PITCH * dTheta) / (2 * Math.PI);
  }
  return null;
}

/** Uniform rejection sampling within the mask, used for tiny gap fillers. */
function findRandomSpot(
  hw: number,
  hh: number,
  mask: Mask,
  grid: BoxGrid,
  rand: Rng,
  accept?: (cx: number, cy: number) => boolean,
): { cx: number; cy: number } | null {
  for (let attempt = 0; attempt < FILLER_SAMPLE_ATTEMPTS; attempt += 1) {
    const cx = rand() * mask.width;
    const cy = rand() * mask.height;
    if (
      inMask(mask, cx, cy, hw, hh) &&
      !grid.collides(cx, cy, hw, hh) &&
      (!accept || accept(cx, cy))
    ) {
      return { cx, cy };
    }
  }
  return null;
}

function rotatedHalfExtents(
  glyph: GlyphInfo,
  size: number,
  angle: 0 | 90 | -90,
): { w: number; h: number } {
  const scale = size / 100;
  const w = glyph.width * scale;
  const h = glyph.height * scale;
  return angle === 0 ? { w, h } : { w: h, h: w };
}

type SpotStrategy = 'spiral' | 'random';

function tryPlace(
  glyph: GlyphInfo,
  sizes: readonly number[],
  angles: readonly (0 | 90 | -90)[],
  mask: Mask,
  grid: BoxGrid,
  rand: Rng,
  accept?: (cx: number, cy: number) => boolean,
  strategy: SpotStrategy = 'spiral',
): Attempt | null {
  const finder = strategy === 'random' ? findRandomSpot : findSpot;
  for (const size of sizes) {
    for (const angle of angles) {
      const { w, h } = rotatedHalfExtents(glyph, size, angle);
      if (!canFit(mask, w, h)) continue;
      const spot = finder(w / 2, h / 2, mask, grid, rand, accept);
      if (spot) return { size, angle, cx: spot.cx, cy: spot.cy };
    }
  }
  return null;
}

/**
 * Orientation order for a word. Hero skills try horizontal first and only
 * rotate as a last resort; smaller skills pick a preferred orientation with
 * a 65:35 horizontal:vertical bias, keeping horizontal as fallback.
 */
function orientationOrder(level: number, rand: Rng): Array<0 | -90> {
  if (level >= HERO_LEVEL) return [0, -90];
  return rand() < HORIZONTAL_PROBABILITY ? [0, -90] : [-90, 0];
}

/** Descending sizes for a primary skill, allowing at most a 30% reduction. */
function primarySizeSequence(base: number): number[] {
  const floor = Math.max(MIN_FONT_SIZE, base * PRIMARY_MIN_SCALE);
  const sizes: number[] = [];
  let size = base;
  while (size >= floor) {
    const rounded = round(size, 2);
    if (sizes[sizes.length - 1] !== rounded) sizes.push(rounded);
    size *= 0.88;
  }
  return sizes;
}

/** From `top` px down to 11px, one pixel at a time, for gap fillers. */
function fillerSizeSequence(top: number): number[] {
  const sizes: number[] = [];
  const start = Math.min(FILLER_MAX_SIZE, Math.max(FILLER_MIN_SIZE, Math.round(top)));
  for (let size = start; size >= FILLER_MIN_SIZE; size -= 1) sizes.push(size);
  return sizes;
}

/**
 * Color slot from level relative to the strongest skill in the document:
 *   top tier        -> 0 (primary accent)
 *   1-2 levels down -> 1
 *   3-4 levels down -> 2
 *   5+ levels down  -> 3
 */
export function colorSlotForLevel(level: number, maxLevel: number): number {
  const diff = maxLevel - level;
  if (diff <= 0) return 0;
  if (diff <= 2) return 1;
  if (diff <= 4) return 2;
  return 3;
}

export function packSkills(words: readonly WordInput[], options: PackOptions): PackResult {
  if (words.length === 0) {
    return { placements: [], unplaced: [], coverage: 0, fillerCount: 0 };
  }

  const rand = mulberry32(options.seed);
  const mask = makeMask(options.width, options.height, options.shape);
  const area = maskArea(mask);
  const grid = new BoxGrid();
  const placements: Placement[] = [];
  const centersByText = new Map<string, { cx: number; cy: number }[]>();
  let filledArea = 0;

  const commit = (
    word: WordInput,
    role: 'primary' | 'filler',
    colorSlot: number,
    attempt: Attempt,
  ): void => {
    const size = round(attempt.size, 2);
    const scale = size / 100;
    const angle = attempt.angle;
    const rotated = angle !== 0;
    const unrotatedW = round(word.glyph.width * scale, 4);
    const unrotatedH = round(word.glyph.height * scale, 4);
    const boxW = rotated ? unrotatedH : unrotatedW;
    const boxH = rotated ? unrotatedW : unrotatedH;
    const cx = round(attempt.cx, 2);
    const cy = round(attempt.cy, 2);
    grid.insert({ cx, cy, hw: boxW / 2, hh: boxH / 2 });
    filledArea += boxW * boxH;
    const centers = centersByText.get(word.text);
    if (centers) centers.push({ cx, cy });
    else centersByText.set(word.text, [{ cx, cy }]);
    placements.push({
      text: word.text,
      level: word.level,
      font: word.font,
      glyph: word.glyph,
      role,
      size,
      cx,
      cy,
      width: unrotatedW,
      height: unrotatedH,
      angle,
      colorSlot,
    });
  };

  const coverageNow = (): number => (area > 0 ? Math.min(1, filledArea / area) : 0);

  const maxLevel = words.reduce((max, word) => Math.max(max, word.level), 1);

  // Largest skills first; name breaks size ties so input order never matters.
  const ordered = [...words].sort((a, b) => {
    const sizeA = fontSizeForLevel(a.level, options.height);
    const sizeB = fontSizeForLevel(b.level, options.height);
    if (sizeA !== sizeB) return sizeB - sizeA;
    return a.text < b.text ? -1 : a.text > b.text ? 1 : 0;
  });

  const unplacedWords: WordInput[] = [];

  // Pass 1: primary skills at their computed (or modestly reduced) size.
  for (const word of ordered) {
    const baseSize = fontSizeForLevel(word.level, options.height);
    const sizes = primarySizeSequence(baseSize);
    const angles = orientationOrder(word.level, rand);
    const attempt = tryPlace(word.glyph, sizes, angles, mask, grid, rand);
    if (attempt) {
      commit(word, 'primary', colorSlotForLevel(word.level, maxLevel), attempt);
    } else {
      unplacedWords.push(word);
    }
  }

  let fillerCount = 0;

  if (options.fillGaps && area > 0) {
    // Pass 2a: rescue skills that did not fit as small echo words.
    const stillUnplaced: WordInput[] = [];
    for (const word of unplacedWords) {
      const attempt = tryPlace(
        word.glyph,
        fillerSizeSequence(fillerFontSize(word.level)),
        orientationOrder(word.level, rand),
        mask,
        grid,
        rand,
        undefined,
        'random',
      );
      if (attempt) {
        commit(word, 'filler', 3, attempt);
        fillerCount += 1;
      } else {
        stillUnplaced.push(word);
      }
    }
    unplacedWords.length = 0;
    unplacedWords.push(...stillUnplaced);

    // Pass 2b: for small skill sets, echo skill names as small texture words
    // until the canvas reaches the target coverage or no more fit.
    if (words.length < FILL_SKILL_LIMIT && coverageNow() < FILL_TARGET_COVERAGE) {
      // A name that fails at the smallest size can never fit later (the canvas
      // only gets fuller), so remember failures to keep this loop bounded.
      const exhausted = new Set<string>();
      const echoCounts = new Map<string, number>();
      let rounds = 0;
      while (
        fillerCount < FILL_MAX_WORDS &&
        coverageNow() < FILL_TARGET_COVERAGE &&
        rounds < 24
      ) {
        rounds += 1;
        let placedThisRound = 0;
        for (const word of shuffle(ordered, rand)) {
          if (fillerCount >= FILL_MAX_WORDS || coverageNow() >= FILL_TARGET_COVERAGE) break;
          if (exhausted.has(word.text)) continue;
          if ((echoCounts.get(word.text) ?? 0) >= ECHO_MAX_PER_TEXT) continue;

          // Randomize the echo's starting size (11..16px) so repeats of the
          // same name do not all render at one identical size.
          const span = FILLER_MAX_SIZE - FILLER_MIN_SIZE + 1;
          const top = FILLER_MIN_SIZE + Math.floor(rand() * span);
          // Keep echoes of one name apart so duplicates never read as a typo.
          const accept = (cx: number, cy: number): boolean => {
            const centers = centersByText.get(word.text);
            if (!centers) return true;
            for (const center of centers) {
              if (Math.hypot(cx - center.cx, cy - center.cy) < ECHO_MIN_DISTANCE) return false;
            }
            return true;
          };

          const attempt = tryPlace(
            word.glyph,
            fillerSizeSequence(top),
            orientationOrder(word.level, rand),
            mask,
            grid,
            rand,
            accept,
            'random',
          );
          if (attempt) {
            commit(word, 'filler', 3, attempt);
            fillerCount += 1;
            echoCounts.set(word.text, (echoCounts.get(word.text) ?? 0) + 1);
            placedThisRound += 1;
          } else {
            exhausted.add(word.text);
          }
        }
        if (placedThisRound === 0) break;
      }
    }
  }

  return {
    placements,
    unplaced: unplacedWords.map((word) => ({
      text: word.text,
      level: word.level,
      size: fontSizeForLevel(word.level, options.height),
    })),
    coverage: coverageNow(),
    fillerCount,
  };
}
