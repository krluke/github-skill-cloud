import type { FontKey, GlyphInfo } from '../adapters/font.js';
import type { LoadedDeviconAsset } from '../devicon.js';
import { round } from '../util.js';
import { mulberry32, type Rng } from './prng.js';
import {
  FILLER_MAX_SIZE,
  FILLER_MIN_SIZE,
  MIN_FONT_SIZE,
  fillerFontSize,
  fontSizeForLevel,
} from './scaler.js';

export type Shape = 'rectangle' | 'ellipse';

export interface ArtworkTextItem {
  kind: 'text';
  text: string;
  font: FontKey;
  glyph: GlyphInfo;
  /** Top-left position and size in REFERENCE_SIZE coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ArtworkImageItem {
  kind: 'image';
  asset: LoadedDeviconAsset;
  /** Top-left position and size in REFERENCE_SIZE coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ArtworkItem = ArtworkTextItem | ArtworkImageItem;

/** Composite visual for a skill that combines a skill name/wordmark with an icon. */
export interface WordArtwork {
  items: ArtworkItem[];
}

export interface WordInput {
  text: string;
  level: number;
  font: FontKey;
  glyph: GlyphInfo;
  artwork?: WordArtwork;
  /** Optional custom `#rrggbb` color for Default text rendering. */
  textColor?: string;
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
  /** Optional custom `#rrggbb` color for Default text rendering. */
  textColor?: string;
  /** Optional composite icon/wordmark artwork replacing the plain glyph. */
  artwork?: WordArtwork;
}

export interface UnplacedWord {
  text: string;
  level: number;
  size: number;
}

export interface PackResult {
  placements: Placement[];
  unplaced: UnplacedWord[];
  /** Filled fraction (0..1) of the shape mask. */
  coverage: number;
  /** Skills rescued as smaller fallback placements after primary placement. */
  fillerCount: number;
}

/** Inset from every canvas edge for the rectangle mask. */
export const MASK_PADDING = 16;
/** Minimum clear space between two glyph boxes. */
export const WORD_GUTTER = 2;
/** Skills at or above this level are placed horizontally first (readability). */
export const HERO_LEVEL = 8;
/** Probability that a skill below HERO_LEVEL is tried horizontally first. */
export const HORIZONTAL_PROBABILITY = 0.65;
/** Halo added around the primary bounding box where rescued skills may sit. */
export const FILL_REGION_MARGIN = 10;
/** Primary words may shrink to this fraction of their computed size before being dropped. */
export const PRIMARY_MIN_SCALE = 0.7;

// Spiral sampling: radial distance between turns and arc distance between samples.
const SPIRAL_PITCH = 2.4;
const SPIRAL_SPACING = 4.5;
const SPIRAL_MAX_ANGLE_STEP = 0.55;
const SPIRAL_MAX_SAMPLES = 120_000;
// Rescued fallback words are tiny; rejection sampling inside the mask avoids
// rescanning the packed centre while keeping placement deterministic through
// the same PRNG.
const FILLER_SAMPLE_ATTEMPTS = 240;

const GRID_CELL = 48;

type Mask =
  | { kind: 'rect'; width: number; height: number; padding: number }
  | {
      kind: 'ellipse';
      width: number;
      height: number;
      cx: number;
      cy: number;
      rx: number;
      ry: number;
    };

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
    return cx - hw >= p && cx + hw <= mask.width - p && cy - hh >= p && cy + hh <= mask.height - p;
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
    const dTheta = Math.min(
      SPIRAL_MAX_ANGLE_STEP,
      SPIRAL_SPACING / Math.max(radius, SPIRAL_SPACING),
    );
    theta += dTheta;
    radius += (SPIRAL_PITCH * dTheta) / (2 * Math.PI);
  }
  return null;
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function boxOfPlacement(placement: Placement): { cx: number; cy: number; hw: number; hh: number } {
  const rotated = placement.angle !== 0;
  const w = rotated ? placement.height : placement.width;
  const h = rotated ? placement.width : placement.height;
  return { cx: placement.cx, cy: placement.cy, hw: w / 2, hh: h / 2 };
}

function boundsOfPlacements(placements: readonly Placement[]): Bounds | null {
  if (placements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const placement of placements) {
    const box = boxOfPlacement(placement);
    minX = Math.min(minX, box.cx - box.hw);
    minY = Math.min(minY, box.cy - box.hh);
    maxX = Math.max(maxX, box.cx + box.hw);
    maxY = Math.max(maxY, box.cy + box.hh);
  }
  return { minX, minY, maxX, maxY };
}

function expandBounds(bounds: Bounds, margin: number, mask: Mask): Bounds {
  if (mask.kind === 'rect') {
    const p = mask.padding;
    return {
      minX: Math.max(p, bounds.minX - margin),
      minY: Math.max(p, bounds.minY - margin),
      maxX: Math.min(mask.width - p, bounds.maxX + margin),
      maxY: Math.min(mask.height - p, bounds.maxY + margin),
    };
  }
  return {
    minX: Math.max(0, bounds.minX - margin),
    minY: Math.max(0, bounds.minY - margin),
    maxX: Math.min(mask.width, bounds.maxX + margin),
    maxY: Math.min(mask.height, bounds.maxY + margin),
  };
}

/** Uniform rejection sampling inside optional bounds, used for tiny fallback words. */
function findRandomSpot(
  hw: number,
  hh: number,
  mask: Mask,
  grid: BoxGrid,
  rand: Rng,
  accept?: (cx: number, cy: number) => boolean,
  region?: Bounds,
): { cx: number; cy: number } | null {
  const minCx = region ? region.minX + hw : hw;
  const maxCx = region ? region.maxX - hw : mask.width - hw;
  const minCy = region ? region.minY + hh : hh;
  const maxCy = region ? region.maxY - hh : mask.height - hh;
  if (maxCx < minCx || maxCy < minCy) return null;

  for (let attempt = 0; attempt < FILLER_SAMPLE_ATTEMPTS; attempt += 1) {
    const cx = minCx + rand() * (maxCx - minCx);
    const cy = minCy + rand() * (maxCy - minCy);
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

/**
 * Translate the finished cloud so its bounding box is centered in the canvas,
 * reducing the shift if full centering would push any word outside the mask.
 */
function recenterPlacements(placements: Placement[], mask: Mask): void {
  const bounds = boundsOfPlacements(placements);
  if (!bounds) return;
  const dx = mask.width / 2 - (bounds.minX + bounds.maxX) / 2;
  const dy = mask.height / 2 - (bounds.minY + bounds.maxY) / 2;
  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;

  const fitsAt = (t: number): boolean => {
    const sx = dx * t;
    const sy = dy * t;
    for (const placement of placements) {
      const box = boxOfPlacement(placement);
      if (!inMask(mask, box.cx + sx, box.cy + sy, box.hw, box.hh)) return false;
    }
    return true;
  };

  let t = 1;
  if (!fitsAt(t)) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 20; i += 1) {
      const mid = (lo + hi) / 2;
      if (fitsAt(mid)) lo = mid;
      else hi = mid;
    }
    t = lo;
  }
  if (t <= 0) return;
  const shiftX = dx * t;
  const shiftY = dy * t;
  for (const placement of placements) {
    placement.cx = round(placement.cx + shiftX, 2);
    placement.cy = round(placement.cy + shiftY, 2);
  }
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
  region?: Bounds,
): Attempt | null {
  for (const size of sizes) {
    for (const angle of angles) {
      const { w, h } = rotatedHalfExtents(glyph, size, angle);
      if (!canFit(mask, w, h)) continue;
      if (region && (w > region.maxX - region.minX || h > region.maxY - region.minY)) continue;
      const spot =
        strategy === 'random'
          ? findRandomSpot(w / 2, h / 2, mask, grid, rand, accept, region)
          : findSpot(w / 2, h / 2, mask, grid, rand, accept);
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

/** From `top` px down to 11px, one pixel at a time, for rescued fallback words. */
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
      ...(word.textColor ? { textColor: word.textColor } : {}),
      ...(word.artwork ? { artwork: word.artwork } : {}),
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

  if (options.fillGaps && area > 0 && unplacedWords.length > 0) {
    // Keep fallback placements inside a compact halo around the primary words
    // so the cloud stays centered instead of being pushed to the canvas edges.
    const primaryBounds = boundsOfPlacements(placements);
    const fillRegion = primaryBounds
      ? expandBounds(primaryBounds, FILL_REGION_MARGIN, mask)
      : undefined;

    // Each unplaced skill gets one chance at a smaller fallback size. Skills are
    // never duplicated as echoes: one placement per skill.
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
        fillRegion,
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
  }

  recenterPlacements(placements, mask);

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
