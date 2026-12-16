/**
 * Lightweight SVG geometry bounds for Devicon-style SVG markup.
 *
 * The parser deliberately covers only the static primitives used by Devicon
 * assets (paths, basic shapes, and group transforms). It ignores presentation
 * elements and definitions so it can run in any JS runtime without a DOM.
 */

export interface SvgBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

interface BoundsAccumulator {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** 2D affine matrix [a b c d e f]: x' = a*x + c*y + e, y' = b*x + d*y + f. */
type Matrix = readonly [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const EPSILON = 1e-9;

function multiply(m1: Matrix, m2: Matrix): Matrix {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

function applyMatrix(m: Matrix, point: Point): Point {
  return {
    x: m[0] * point.x + m[2] * point.y + m[4],
    y: m[1] * point.x + m[3] * point.y + m[5],
  };
}

/** Approximate maximum scale factor of an affine matrix. */
function matrixScale(m: Matrix): number {
  return Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]));
}

function parseNumbers(text: string): number[] {
  const numbers: number[] = [];
  const pattern = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g;
  for (const match of text.matchAll(pattern)) numbers.push(Number(match[0]));
  return numbers;
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const match of raw.matchAll(pattern)) {
    const name = match[1]!.toLowerCase();
    attrs[name] = match[2] ?? match[3] ?? '';
  }
  return attrs;
}

function parseTransform(raw: string | undefined): Matrix {
  if (!raw) return IDENTITY;
  let output: Matrix = IDENTITY;
  const pattern = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  for (const match of raw.matchAll(pattern)) {
    const name = match[1]!.toLowerCase();
    const args = parseNumbers(match[2] ?? '');
    let transform: Matrix = IDENTITY;
    if (name === 'matrix' && args.length >= 6) {
      transform = [args[0]!, args[1]!, args[2]!, args[3]!, args[4]!, args[5]!];
    } else if (name === 'translate' && args.length >= 1) {
      transform = [1, 0, 0, 1, args[0]!, args[1] ?? 0];
    } else if (name === 'scale' && args.length >= 1) {
      transform = [args[0]!, 0, 0, args[1] ?? args[0]!, 0, 0];
    } else if (name === 'rotate' && args.length >= 1) {
      const angle = (args[0]! * Math.PI) / 180;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const rotation: Matrix = [cos, sin, -sin, cos, 0, 0];
      if (args.length >= 3) {
        const cx = args[1]!;
        const cy = args[2]!;
        transform = multiply(
          multiply([1, 0, 0, 1, cx, cy], rotation),
          [1, 0, 0, 1, -cx, -cy],
        );
      } else {
        transform = rotation;
      }
    } else if (name === 'skewx' && args.length >= 1) {
      transform = [1, 0, Math.tan((args[0]! * Math.PI) / 180), 1, 0, 0];
    } else if (name === 'skewy' && args.length >= 1) {
      transform = [1, Math.tan((args[0]! * Math.PI) / 180), 0, 1, 0, 0];
    }
    output = multiply(output, transform);
  }
  return output;
}

function createAccumulator(): BoundsAccumulator {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function addPoint(acc: BoundsAccumulator, point: Point): void {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
  acc.minX = Math.min(acc.minX, point.x);
  acc.minY = Math.min(acc.minY, point.y);
  acc.maxX = Math.max(acc.maxX, point.x);
  acc.maxY = Math.max(acc.maxY, point.y);
}

function addQuadratic(acc: BoundsAccumulator, p0: Point, p1: Point, p2: Point): void {
  addPoint(acc, p0);
  addPoint(acc, p2);
  for (const axis of ['x', 'y'] as const) {
    const denominator = p0[axis] - 2 * p1[axis] + p2[axis];
    if (Math.abs(denominator) < EPSILON) continue;
    const t = (p0[axis] - p1[axis]) / denominator;
    if (t <= 0 || t >= 1) continue;
    const mt = 1 - t;
    addPoint(acc, {
      x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
    });
  }
}

function addCubic(acc: BoundsAccumulator, p0: Point, p1: Point, p2: Point, p3: Point): void {
  addPoint(acc, p0);
  addPoint(acc, p3);
  for (const axis of ['x', 'y'] as const) {
    const a = -p0[axis] + 3 * p1[axis] - 3 * p2[axis] + p3[axis];
    const b = 2 * p0[axis] - 4 * p1[axis] + 2 * p2[axis];
    const c = p1[axis] - p0[axis];
    const roots: number[] = [];
    if (Math.abs(a) < EPSILON) {
      if (Math.abs(b) >= EPSILON) roots.push(-c / b);
    } else {
      const discriminant = b * b - 4 * a * c;
      if (discriminant >= 0) {
        const sqrt = Math.sqrt(discriminant);
        roots.push((-b + sqrt) / (2 * a), (-b - sqrt) / (2 * a));
      }
    }
    for (const t of roots) {
      if (t <= 0 || t >= 1) continue;
      const mt = 1 - t;
      addPoint(acc, {
        x: mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x,
        y: mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y,
      });
    }
  }
}

function addLine(acc: BoundsAccumulator, p0: Point, p1: Point): void {
  addPoint(acc, p0);
  addPoint(acc, p1);
}

function vectorAngle(ux: number, uy: number, vx: number, vy: number): number {
  const dot = ux * vx + uy * vy;
  const length = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  if (length < EPSILON) return 0;
  const ratio = Math.max(-1, Math.min(1, dot / length));
  const angle = Math.acos(ratio);
  return ux * vy - uy * vx < 0 ? -angle : angle;
}

/** Sample an SVG elliptical arc as a transformed polyline. */
function addArc(
  acc: BoundsAccumulator,
  p0: Point,
  rxIn: number,
  ryIn: number,
  rotationDeg: number,
  largeArc: boolean,
  sweep: boolean,
  p1: Point,
  matrix: Matrix,
): void {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (
    rx < EPSILON ||
    ry < EPSILON ||
    (Math.abs(p0.x - p1.x) < EPSILON && Math.abs(p0.y - p1.y) < EPSILON)
  ) {
    addLine(acc, applyMatrix(matrix, p0), applyMatrix(matrix, p1));
    return;
  }
  const phi = (rotationDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx = (p0.x - p1.x) / 2;
  const dy = (p0.y - p1.y) / 2;
  const x1p = cosPhi * dx + sinPhi * dy;
  const y1p = -sinPhi * dx + cosPhi * dy;

  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const sqrtLambda = Math.sqrt(lambda);
    rx *= sqrtLambda;
    ry *= sqrtLambda;
  }

  const numerator = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const denominator = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const factor =
    (largeArc === sweep ? -1 : 1) *
    Math.sqrt(Math.max(0, numerator / Math.max(denominator, EPSILON)));
  const cxp = factor * ((rx * y1p) / ry);
  const cyp = factor * (-(ry * x1p) / rx);
  const cx = cosPhi * cxp - sinPhi * cyp + (p0.x + p1.x) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (p0.y + p1.y) / 2;

  const startAngle = vectorAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let deltaAngle = vectorAngle(
    (x1p - cxp) / rx,
    (y1p - cyp) / ry,
    (-x1p - cxp) / rx,
    (-y1p - cyp) / ry,
  );
  if (!sweep && deltaAngle > 0) deltaAngle -= Math.PI * 2;
  if (sweep && deltaAngle < 0) deltaAngle += Math.PI * 2;

  const steps = Math.max(8, Math.ceil(Math.abs(deltaAngle) / (Math.PI / 24)));
  let previous = applyMatrix(matrix, p0);
  for (let i = 1; i <= steps; i += 1) {
    const angle = startAngle + (deltaAngle * i) / steps;
    const localX = rx * Math.cos(angle);
    const localY = ry * Math.sin(angle);
    const point = applyMatrix(matrix, {
      x: cosPhi * localX - sinPhi * localY + cx,
      y: sinPhi * localX + cosPhi * localY + cy,
    });
    addLine(acc, previous, point);
    previous = point;
  }
}

interface PathScanner {
  index: number;
  source: string;
}

function skipSeparators(scanner: PathScanner): void {
  while (scanner.index < scanner.source.length) {
    const code = scanner.source.charCodeAt(scanner.index);
    if (code === 32 || code === 9 || code === 10 || code === 13 || code === 44) {
      scanner.index += 1;
    } else {
      break;
    }
  }
}

function hasNumberAhead(scanner: PathScanner): boolean {
  skipSeparators(scanner);
  if (scanner.index >= scanner.source.length) return false;
  const code = scanner.source.charCodeAt(scanner.index);
  return (
    (code >= 48 && code <= 57) ||
    code === 43 ||
    code === 45 ||
    code === 46
  );
}

function readNumber(scanner: PathScanner): number | null {
  if (!hasNumberAhead(scanner)) return null;
  const rest = scanner.source.slice(scanner.index);
  const match = rest.match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
  if (!match) return null;
  scanner.index += match[0].length;
  const value = Number(match[0]);
  return Number.isFinite(value) ? value : null;
}

function readFlag(scanner: PathScanner): boolean | null {
  skipSeparators(scanner);
  if (scanner.index >= scanner.source.length) return null;
  const char = scanner.source[scanner.index];
  if (char === '0' || char === '1') {
    scanner.index += 1;
    return char === '1';
  }
  return null;
}

function mergeBounds(target: BoundsAccumulator, source: BoundsAccumulator, expansion: number): void {
  if (source.minX === Infinity) return;
  target.minX = Math.min(target.minX, source.minX - expansion);
  target.minY = Math.min(target.minY, source.minY - expansion);
  target.maxX = Math.max(target.maxX, source.maxX + expansion);
  target.maxY = Math.max(target.maxY, source.maxY + expansion);
}

function addPathBounds(
  d: string,
  matrix: Matrix,
  acc: BoundsAccumulator,
  scaledStrokeExpansion: number,
): void {
  const scanner: PathScanner = { index: 0, source: d };
  const pathAcc = createAccumulator();
  let command: string | undefined;
  let current: Point = { x: 0, y: 0 };
  let subpathStart: Point = { x: 0, y: 0 };
  let lastCubicControl: Point | undefined;
  let lastQuadraticControl: Point | undefined;

  const line = (a: Point, b: Point): void => {
    addLine(pathAcc, applyMatrix(matrix, a), applyMatrix(matrix, b));
  };
  const quadratic = (p0: Point, p1: Point, p2: Point): void => {
    addQuadratic(
      pathAcc,
      applyMatrix(matrix, p0),
      applyMatrix(matrix, p1),
      applyMatrix(matrix, p2),
    );
  };
  const cubic = (p0: Point, p1: Point, p2: Point, p3: Point): void => {
    addCubic(
      pathAcc,
      applyMatrix(matrix, p0),
      applyMatrix(matrix, p1),
      applyMatrix(matrix, p2),
      applyMatrix(matrix, p3),
    );
  };

  while (true) {
    skipSeparators(scanner);
    if (scanner.index >= scanner.source.length) break;
    const char = scanner.source[scanner.index]!;
    if (/[a-zA-Z]/.test(char)) {
      if (!/^[MmZzLlHhVvCcSsQqTtAa]$/.test(char)) break;
      command = char;
      scanner.index += 1;
      if (command === 'Z' || command === 'z') {
        line(current, subpathStart);
        current = { ...subpathStart };
        lastCubicControl = undefined;
        lastQuadraticControl = undefined;
        command = undefined;
        continue;
      }
    } else if (!command) {
      break;
    }
    if (!command) break;
    const relative = command === command.toLowerCase();
    const upper = command.toUpperCase();

    if (upper === 'M') {
      const x = readNumber(scanner);
      const y = readNumber(scanner);
      if (x === null || y === null) break;
      const point = relative ? { x: current.x + x, y: current.y + y } : { x, y };
      current = point;
      subpathStart = { ...point };
      lastCubicControl = undefined;
      lastQuadraticControl = undefined;
      // Subsequent coordinate pairs after moveto are implicit lineto commands.
      command = relative ? 'l' : 'L';
      continue;
    }
    if (upper === 'L') {
      const x = readNumber(scanner);
      const y = readNumber(scanner);
      if (x === null || y === null) break;
      const point = relative ? { x: current.x + x, y: current.y + y } : { x, y };
      line(current, point);
      current = point;
      lastCubicControl = undefined;
      lastQuadraticControl = undefined;
      continue;
    }
    if (upper === 'H') {
      const x = readNumber(scanner);
      if (x === null) break;
      const point = { x: relative ? current.x + x : x, y: current.y };
      line(current, point);
      current = point;
      lastCubicControl = undefined;
      lastQuadraticControl = undefined;
      continue;
    }
    if (upper === 'V') {
      const y = readNumber(scanner);
      if (y === null) break;
      const point = { x: current.x, y: relative ? current.y + y : y };
      line(current, point);
      current = point;
      lastCubicControl = undefined;
      lastQuadraticControl = undefined;
      continue;
    }
    if (upper === 'C' || upper === 'S') {
      let c1: Point;
      if (upper === 'C') {
        const x1 = readNumber(scanner);
        const y1 = readNumber(scanner);
        if (x1 === null || y1 === null) break;
        c1 = relative ? { x: current.x + x1, y: current.y + y1 } : { x: x1, y: y1 };
      } else if (lastCubicControl) {
        c1 = {
          x: current.x * 2 - lastCubicControl.x,
          y: current.y * 2 - lastCubicControl.y,
        };
      } else {
        c1 = { ...current };
      }
      const x2 = readNumber(scanner);
      const y2 = readNumber(scanner);
      const x = readNumber(scanner);
      const y = readNumber(scanner);
      if (x2 === null || y2 === null || x === null || y === null) break;
      const c2 = relative ? { x: current.x + x2, y: current.y + y2 } : { x: x2, y: y2 };
      const end = relative ? { x: current.x + x, y: current.y + y } : { x, y };
      cubic(current, c1, c2, end);
      lastCubicControl = c2;
      lastQuadraticControl = undefined;
      current = end;
      continue;
    }
    if (upper === 'Q' || upper === 'T') {
      let control: Point;
      if (upper === 'Q') {
        const x1 = readNumber(scanner);
        const y1 = readNumber(scanner);
        if (x1 === null || y1 === null) break;
        control = relative ? { x: current.x + x1, y: current.y + y1 } : { x: x1, y: y1 };
      } else if (lastQuadraticControl) {
        control = {
          x: current.x * 2 - lastQuadraticControl.x,
          y: current.y * 2 - lastQuadraticControl.y,
        };
      } else {
        control = { ...current };
      }
      const x = readNumber(scanner);
      const y = readNumber(scanner);
      if (x === null || y === null) break;
      const end = relative ? { x: current.x + x, y: current.y + y } : { x, y };
      quadratic(current, control, end);
      lastQuadraticControl = control;
      lastCubicControl = undefined;
      current = end;
      continue;
    }
    if (upper === 'A') {
      const rx = readNumber(scanner);
      const ry = readNumber(scanner);
      const rotation = readNumber(scanner);
      const large = readFlag(scanner);
      const sweep = readFlag(scanner);
      const x = readNumber(scanner);
      const y = readNumber(scanner);
      if (
        rx === null ||
        ry === null ||
        rotation === null ||
        large === null ||
        sweep === null ||
        x === null ||
        y === null
      ) {
        break;
      }
      const end = relative ? { x: current.x + x, y: current.y + y } : { x, y };
      addArc(pathAcc, current, rx, ry, rotation, large, sweep, end, matrix);
      current = end;
      lastCubicControl = undefined;
      lastQuadraticControl = undefined;
      continue;
    }
    break;
  }

  mergeBounds(acc, pathAcc, scaledStrokeExpansion);
}

function addCirclePoints(
  acc: BoundsAccumulator,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  matrix: Matrix,
): void {
  const steps = 72;
  for (let i = 0; i < steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    addPoint(
      acc,
      applyMatrix(matrix, { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) }),
    );
  }
}

function addPolylinePoints(raw: string, matrix: Matrix, acc: BoundsAccumulator): void {
  const numbers = parseNumbers(raw);
  for (let i = 0; i + 1 < numbers.length; i += 2) {
    addPoint(acc, applyMatrix(matrix, { x: numbers[i]!, y: numbers[i + 1]! }));
  }
}

function addShapeBounds(
  tag: string,
  attrs: Record<string, string>,
  matrix: Matrix,
  acc: BoundsAccumulator,
): void {
  const strokeWidth = Number(attrs['stroke-width'] ?? '1');
  const style = attrs.style ?? '';
  const hasStroke =
    (attrs.stroke !== undefined && attrs.stroke !== 'none') ||
    /(?:^|;)\s*stroke\s*:\s*(?!none)/i.test(style);
  const strokeExpansion =
    hasStroke && Number.isFinite(strokeWidth) ? (strokeWidth / 2) * matrixScale(matrix) : 0;

  if (tag === 'path') {
    if (attrs.d) addPathBounds(attrs.d, matrix, acc, strokeExpansion);
    return;
  }

  const local = createAccumulator();
  if (tag === 'circle') {
    const cx = Number(attrs.cx ?? '0');
    const cy = Number(attrs.cy ?? '0');
    const r = Number(attrs.r ?? '0');
    if ([cx, cy, r].every(Number.isFinite) && r > 0) {
      addCirclePoints(local, cx, cy, r, r, matrix);
    }
  } else if (tag === 'ellipse') {
    const cx = Number(attrs.cx ?? '0');
    const cy = Number(attrs.cy ?? '0');
    const rx = Number(attrs.rx ?? '0');
    const ry = Number(attrs.ry ?? '0');
    if ([cx, cy, rx, ry].every(Number.isFinite) && rx > 0 && ry > 0) {
      addCirclePoints(local, cx, cy, rx, ry, matrix);
    }
  } else if (tag === 'rect') {
    const x = Number(attrs.x ?? '0');
    const y = Number(attrs.y ?? '0');
    const width = Number(attrs.width ?? '0');
    const height = Number(attrs.height ?? '0');
    if ([x, y, width, height].every(Number.isFinite)) {
      addPoint(local, applyMatrix(matrix, { x, y }));
      addPoint(local, applyMatrix(matrix, { x: x + width, y }));
      addPoint(local, applyMatrix(matrix, { x: x + width, y: y + height }));
      addPoint(local, applyMatrix(matrix, { x, y: y + height }));
    }
  } else if (tag === 'line') {
    const x1 = Number(attrs.x1 ?? '0');
    const y1 = Number(attrs.y1 ?? '0');
    const x2 = Number(attrs.x2 ?? '0');
    const y2 = Number(attrs.y2 ?? '0');
    if ([x1, y1, x2, y2].every(Number.isFinite)) {
      addPoint(local, applyMatrix(matrix, { x: x1, y: y1 }));
      addPoint(local, applyMatrix(matrix, { x: x2, y: y2 }));
    }
  } else if ((tag === 'polygon' || tag === 'polyline') && attrs.points) {
    addPolylinePoints(attrs.points, matrix, local);
  }
  mergeBounds(acc, local, strokeExpansion);
}

const IGNORED_CONTAINERS = [
  'defs',
  'clippath',
  'mask',
  'pattern',
  'symbol',
  'lineargradient',
  'radialgradient',
  'filter',
  'style',
  'title',
  'desc',
  'metadata',
  'script',
];

const SELF_CLOSING_TAGS = new Set([
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polygon',
  'polyline',
  'use',
  'stop',
]);

/**
 * Compute tight visual bounds for the rendered geometry in an SVG fragment.
 * Returns null when no supported visible geometry is present.
 */
export function computeSvgContentBounds(body: string): SvgBounds | null {
  let cleaned = body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '');
  // Remove definition/metadata containers (iteratively for simple nesting).
  for (let pass = 0; pass < 4; pass += 1) {
    const before = cleaned;
    for (const tag of IGNORED_CONTAINERS) {
      const pattern = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
      cleaned = cleaned.replace(pattern, '');
    }
    if (cleaned === before) break;
  }

  const acc = createAccumulator();
  const matrixStack: Matrix[] = [IDENTITY];
  const tagStack: string[] = [];
  const tagPattern = /<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g;
  for (const match of cleaned.matchAll(tagPattern)) {
    const closing = match[1] === '/';
    const tag = match[2]!.toLowerCase();
    const attrsRaw = match[3] ?? '';
    const selfClosing = match[4] === '/' || SELF_CLOSING_TAGS.has(tag);
    if (closing) {
      if (tag === 'g' && tagStack.length > 0) {
        tagStack.pop();
        matrixStack.pop();
      }
      continue;
    }
    if (tag === 'g' || tag === 'svg') {
      const attrs = parseAttributes(attrsRaw);
      const local = parseTransform(attrs.transform);
      const parent = matrixStack[matrixStack.length - 1] ?? IDENTITY;
      const combined = multiply(parent, local);
      if (!selfClosing) {
        tagStack.push(tag);
        matrixStack.push(combined);
      }
      continue;
    }
    const attrs = parseAttributes(attrsRaw);
    if (attrs.display === 'none' || attrs.visibility === 'hidden' || attrs.opacity === '0') continue;
    const parent = matrixStack[matrixStack.length - 1] ?? IDENTITY;
    const matrix = multiply(parent, parseTransform(attrs.transform));
    addShapeBounds(tag, attrs, matrix, acc);
  }

  if (acc.minX === Infinity || acc.minY === Infinity) return null;
  const width = acc.maxX - acc.minX;
  const height = acc.maxY - acc.minY;
  if (!(width > 0) || !(height > 0) || !Number.isFinite(width) || !Number.isFinite(height)) {
    return null;
  }
  return { x: acc.minX, y: acc.minY, width, height };
}

/** Convert a viewBox string ("x y width height") into bounds. */
export function parseViewBox(value: string): SvgBounds | null {
  const numbers = parseNumbers(value);
  if (numbers.length !== 4) return null;
  const [x, y, width, height] = numbers as [number, number, number, number];
  if (!(width > 0) || !(height > 0)) return null;
  return { x, y, width, height };
}
