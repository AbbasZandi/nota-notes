import { createId, nowIso, type InkStroke, type LearnedInkSample } from '@core/models/types';

export interface StrokeBBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  arcLen: number;
}

export interface RecognizedWordResult {
  id: string;
  text: string;
  confidence: number;
  candidates: string[];
  bbox: StrokeBBox;
  strokes: InkStroke[];
  matchedLearned: boolean;
}

export interface RecognizedLineResult {
  lineIndex: number;
  words: RecognizedWordResult[];
  text: string;
}

export interface HandwritingRecognitionOutput {
  lines: RecognizedLineResult[];
  fullText: string;
  averageConfidence: number;
}

interface ExtractedFeatures {
  hog: number[];
  trajectory: number[];
  aspectRatio: number;
  dotsAbove: number;
  dotsBelow: number;
  hasSarkash: boolean;
  strokeCount: number;
}

const HOG_GRID = 8;
const HOG_BINS = 4;
const TRAJ_POINTS = 32;

export function computeStrokeBBox(stroke: InkStroke): StrokeBBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let arcLen = 0;
  const pts = stroke.points;
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (i > 0) {
      arcLen += Math.hypot(x - pts[i - 1]![0], y - pts[i - 1]![1]);
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 0;
    maxY = 0;
  }
  const width = Math.max(0, maxX - minX);
  const height = Math.max(0, maxY - minY);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    arcLen,
  };
}

export function mergeBBoxes(boxes: StrokeBBox[]): StrokeBBox {
  if (boxes.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0, cx: 0, cy: 0, arcLen: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let arcLen = 0;
  for (const b of boxes) {
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
    arcLen += b.arcLen;
  }
  const width = Math.max(0, maxX - minX);
  const height = Math.max(0, maxY - minY);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    arcLen,
  };
}

function computeTurningAngle(pts: [number, number, number][]): number {
  if (pts.length < 3) return 0;
  const step = Math.max(1, Math.floor(pts.length / 10));
  let sum = 0;
  for (let i = step; i < pts.length - step; i += step) {
    const p0 = pts[i - step]!;
    const p1 = pts[i]!;
    const p2 = pts[i + step]!;
    const a1 = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
    const a2 = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]);
    let diff = Math.abs(a2 - a1);
    if (diff > Math.PI) diff = 2 * Math.PI - diff;
    sum += diff;
  }
  return sum;
}

interface DiacriticClassification {
  kind: 'dot' | 'sarkash';
  dotCount: 1 | 2 | 3;
}

function classifyModifierStroke(
  stroke: InkStroke,
  box: StrokeBBox,
  refScale: number,
  isAbove: boolean,
): DiacriticClassification | null {
  const maxDim = Math.max(box.width, box.height);
  const pts = stroke.points;
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (!first || !last) return null;

  const endDist = Math.hypot(last[0] - first[0], last[1] - first[1]);
  const straightness = box.arcLen > 1 ? endDist / box.arcLen : 1;

  // Single dot
  if (box.arcLen <= Math.max(9, refScale * 0.24) && maxDim <= Math.max(10, refScale * 0.25)) {
    return { kind: 'dot', dotCount: 1 };
  }

  // Sarkash (diagonal slash above right, typical of ک and گ)
  if (
    isAbove &&
    box.arcLen >= Math.max(14, refScale * 0.34) &&
    box.arcLen <= refScale * 1.35 &&
    straightness >= 0.8
  ) {
    const angleDeg =
      (Math.atan2(Math.abs(last[1] - first[1]), Math.abs(last[0] - first[0])) * 180) / Math.PI;
    if (angleDeg >= 20 && angleDeg <= 72) {
      return { kind: 'sarkash', dotCount: 1 };
    }
  }

  // Connected 2-dot horizontal Persian dash (—)
  if (
    box.arcLen <= Math.max(36, refScale * 0.62) &&
    box.width >= Math.max(7, box.height * 1.75) &&
    straightness >= 0.72
  ) {
    return { kind: 'dot', dotCount: 2 };
  }

  // Connected 3-dot Persian caret (^ or v)
  const turning = computeTurningAngle(pts);
  if (
    maxDim <= Math.max(32, refScale * 0.56) &&
    box.arcLen <= Math.max(58, refScale * 1.05) &&
    turning >= 1.15 &&
    straightness < 0.85
  ) {
    return { kind: 'dot', dotCount: 3 };
  }

  return null;
}

function resamplePolyline(pts: [number, number][], count: number): [number, number][] {
  if (pts.length === 0) return Array.from({ length: count }, () => [0, 0]);
  if (pts.length === 1) return Array.from({ length: count }, () => [pts[0]![0], pts[0]![1]]);

  let totalLen = 0;
  for (let i = 1; i < pts.length; i++) {
    totalLen += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  }
  if (totalLen < 1e-4) {
    return Array.from({ length: count }, () => [pts[0]![0], pts[0]![1]]);
  }

  const step = totalLen / (count - 1);
  const out: [number, number][] = [[pts[0]![0], pts[0]![1]]];
  let acc = 0;
  let curr: [number, number] = [pts[0]![0], pts[0]![1]];
  let idx = 1;

  while (idx < pts.length && out.length < count) {
    const next = pts[idx]!;
    const d = Math.hypot(next[0] - curr[0], next[1] - curr[1]);
    if (acc + d >= step) {
      const t = d > 1e-6 ? (step - acc) / d : 0;
      const nx = curr[0] + t * (next[0] - curr[0]);
      const ny = curr[1] + t * (next[1] - curr[1]);
      out.push([nx, ny]);
      curr = [nx, ny];
      acc = 0;
    } else {
      acc += d;
      curr = [next[0], next[1]];
      idx++;
    }
  }
  while (out.length < count) {
    const tail = pts[pts.length - 1]!;
    out.push([tail[0], tail[1]]);
  }
  return out;
}

export function extractClusterFeatures(strokes: InkStroke[]): ExtractedFeatures {
  if (strokes.length === 0) {
    return {
      hog: new Array<number>(HOG_GRID * HOG_GRID * HOG_BINS).fill(0),
      trajectory: new Array<number>(TRAJ_POINTS * 2).fill(0),
      aspectRatio: Math.PI / 4,
      dotsAbove: 0,
      dotsBelow: 0,
      hasSarkash: false,
      strokeCount: 0,
    };
  }

  const items = strokes.map((s) => ({ stroke: s, box: computeStrokeBBox(s) }));
  let bodyItems = items;
  let dotsAbove = 0;
  let dotsBelow = 0;
  let hasSarkash = false;

  if (items.length > 1) {
    const sortedByLen = [...items].sort((a, b) => b.box.arcLen - a.box.arcLen);
    const primary = sortedByLen[0]!;
    const refScale = Math.max(24, primary.box.width, primary.box.height);

    // First identify obvious primary body strokes
    const definiteBodies = items.filter(
      (it) =>
        it === primary ||
        it.box.arcLen > refScale * 0.85 ||
        Math.max(it.box.width, it.box.height) > refScale * 0.62,
    );
    const bodyBox = mergeBBoxes(definiteBodies.map((b) => b.box));
    const remainingBody: typeof items = [...definiteBodies];

    for (const it of items) {
      if (definiteBodies.includes(it)) continue;
      const isAbove = it.box.cy < bodyBox.minY + Math.max(8, bodyBox.height * 0.3);
      const isBelow = it.box.cy > bodyBox.maxY - Math.max(6, bodyBox.height * 0.25);
      if (isAbove || isBelow) {
        const mod = classifyModifierStroke(it.stroke, it.box, refScale, isAbove);
        if (mod) {
          if (mod.kind === 'sarkash') {
            hasSarkash = true;
          } else if (isAbove) {
            dotsAbove += mod.dotCount;
          } else {
            dotsBelow += mod.dotCount;
          }
          continue;
        }
      }
      remainingBody.push(it);
    }

    if (remainingBody.length > 0) {
      bodyItems = remainingBody;
    }
  }

  const baseBox = mergeBBoxes(bodyItems.map((b) => b.box));
  const scale = Math.max(baseBox.width, baseBox.height, 8);
  const aspectRatio = Math.atan2(baseBox.width + 2, baseBox.height + 2);

  // Compute 8x8x4 Aspect-Preserving Histogram of Oriented Gradients (HOG)
  const hog = new Array<number>(HOG_GRID * HOG_GRID * HOG_BINS).fill(0);
  const pad = 0.1;
  const innerSpan = 1 - 2 * pad;

  const toUnit = (x: number, y: number): [number, number] => [
    0.5 + ((x - baseBox.cx) / scale) * innerSpan,
    0.5 + ((y - baseBox.cy) / scale) * innerSpan,
  ];

  for (const { stroke } of bodyItems) {
    const pts = stroke.points;
    if (pts.length === 1) {
      const [ux, uy] = toUnit(pts[0]![0], pts[0]![1]);
      const gx = Math.max(0, Math.min(HOG_GRID - 1, Math.floor(ux * HOG_GRID)));
      const gy = Math.max(0, Math.min(HOG_GRID - 1, Math.floor(uy * HOG_GRID)));
      hog[(gy * HOG_GRID + gx) * HOG_BINS] = (hog[(gy * HOG_GRID + gx) * HOG_BINS] ?? 0) + 0.25;
      continue;
    }

    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = toUnit(pts[i]![0], pts[i]![1]);
      const [x2, y2] = toUnit(pts[i + 1]![0], pts[i + 1]![1]);
      const dx = x2 - x1;
      const dy = y2 - y1;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 1e-5) continue;

      // Unsigned orientation in [0, PI)
      let angle = Math.atan2(dy, dx);
      if (angle < 0) angle += Math.PI;
      if (angle >= Math.PI) angle -= Math.PI;
      const binFloat = (angle / Math.PI) * HOG_BINS;
      const bin0 = Math.floor(binFloat) % HOG_BINS;
      const bin1 = (bin0 + 1) % HOG_BINS;
      const binFrac = binFloat - Math.floor(binFloat);

      const subSteps = Math.max(1, Math.ceil(segLen / 0.03));
      const weight = segLen / subSteps;
      for (let s = 0; s < subSteps; s++) {
        const t = (s + 0.5) / subSteps;
        const mx = Math.max(0, Math.min(0.999, x1 + dx * t));
        const my = Math.max(0, Math.min(0.999, y1 + dy * t));
        const gx = Math.floor(mx * HOG_GRID);
        const gy = Math.floor(my * HOG_GRID);
        const baseIdx = (gy * HOG_GRID + gx) * HOG_BINS;
        hog[baseIdx + bin0] = (hog[baseIdx + bin0] ?? 0) + weight * (1 - binFrac);
        hog[baseIdx + bin1] = (hog[baseIdx + bin1] ?? 0) + weight * binFrac;
      }
    }
  }

  let normSq = 0;
  for (const v of hog) normSq += v * v;
  const norm = Math.sqrt(normSq);
  if (norm > 1e-6) {
    for (let i = 0; i < hog.length; i++) {
      hog[i] = Number((hog[i]! / norm).toFixed(4));
    }
  }

  // Compute 32-point RTL-ordered resampled trajectory
  const orderedBodies = [...bodyItems].sort((a, b) => b.box.maxX - a.box.maxX);
  const rawTraj: [number, number][] = [];
  for (const { stroke } of orderedBodies) {
    for (const [x, y] of stroke.points) {
      rawTraj.push([(x - baseBox.cx) / scale, (y - baseBox.cy) / scale]);
    }
  }
  const resampled = resamplePolyline(rawTraj, TRAJ_POINTS);
  const trajectory: number[] = [];
  for (const [tx, ty] of resampled) {
    trajectory.push(Number(tx.toFixed(4)), Number(ty.toFixed(4)));
  }

  return {
    hog,
    trajectory,
    aspectRatio: Number(aspectRatio.toFixed(4)),
    dotsAbove: Math.min(4, dotsAbove),
    dotsBelow: Math.min(4, dotsBelow),
    hasSarkash,
    strokeCount: bodyItems.length,
  };
}

export function createLearnedSample(label: string, strokes: InkStroke[]): LearnedInkSample {
  const feat = extractClusterFeatures(strokes);
  return {
    id: createId(),
    label: label.trim(),
    hog: feat.hog,
    trajectory: feat.trajectory,
    aspectRatio: feat.aspectRatio,
    dotsAbove: feat.dotsAbove,
    dotsBelow: feat.dotsBelow,
    hasSarkash: feat.hasSarkash,
    strokeCount: feat.strokeCount,
    useCount: 1,
    createdAt: nowIso(),
  };
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i]! * b[i]!;
  }
  return Math.max(0, Math.min(1, dot));
}

function dtwDistance(a: number[], b: number[], n: number, reverseB = false): number {
  const band = Math.max(4, Math.floor(n * 0.2));
  const INF = 1e9;
  const prev = new Array<number>(n + 1).fill(INF);
  const curr = new Array<number>(n + 1).fill(INF);
  prev[0] = 0;

  for (let i = 1; i <= n; i++) {
    curr.fill(INF);
    const jStart = Math.max(1, i - band);
    const jEnd = Math.min(n, i + band);
    const ax = a[(i - 1) * 2]!;
    const ay = a[(i - 1) * 2 + 1]!;
    for (let j = jStart; j <= jEnd; j++) {
      const bj = reverseB ? n - j : j - 1;
      const cost = Math.hypot(ax - b[bj * 2]!, ay - b[bj * 2 + 1]!);
      const best = Math.min(prev[j]!, curr[j - 1]!, prev[j - 1]!);
      curr[j] = cost + best;
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j]!;
  }
  return prev[n]! / n;
}

function trajectorySimilarity(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length) / 2;
  if (n === 0) return 0;
  const avgFwd = dtwDistance(a, b, n, false);
  const avgRev = dtwDistance(a, b, n, true) * 1.06;
  const avgDist = Math.min(avgFwd, avgRev);
  return Math.max(0, 1 - avgDist * 1.15);
}

function diacriticSimilarity(a: ExtractedFeatures, b: LearnedInkSample): number {
  let score = 1;
  const aboveDiff = Math.abs(a.dotsAbove - b.dotsAbove);
  const belowDiff = Math.abs(a.dotsBelow - b.dotsBelow);

  // Distinguish dotted vs undotted strongly in Persian!
  if ((a.dotsAbove > 0) !== (b.dotsAbove > 0)) score -= 0.45;
  else score -= aboveDiff * 0.22;

  if ((a.dotsBelow > 0) !== (b.dotsBelow > 0)) score -= 0.45;
  else score -= belowDiff * 0.22;

  if (a.hasSarkash !== b.hasSarkash) score -= 0.35;
  return Math.max(0, score);
}

function scoreFeatureMatch(feat: ExtractedFeatures, proto: LearnedInkSample): number {
  const hogSim = cosineSimilarity(feat.hog, proto.hog);
  const trajSim = trajectorySimilarity(feat.trajectory, proto.trajectory);
  const diaSim = diacriticSimilarity(feat, proto);
  const aspectSim = Math.max(0, 1 - Math.abs(feat.aspectRatio - proto.aspectRatio) / (Math.PI / 2));

  return 0.46 * hogSim + 0.21 * trajSim + 0.23 * diaSim + 0.1 * aspectSim;
}

// ============================================================================
// Built-in Canonical Persian Alphabet & Digits Vector Prototypes (100% Offline)
// ============================================================================

function synthStroke(pts: [number, number][]): InkStroke {
  const dense: [number, number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i]!;
    const [x2, y2] = pts[i + 1]!;
    const steps = Math.max(2, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 4));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      dense.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 0.5]);
    }
  }
  const last = pts[pts.length - 1]!;
  dense.push([last[0], last[1], 0.5]);
  if (dense.length === 1) {
    dense.push([last[0] + 0.2, last[1] + 0.2, 0.5]);
  }
  return {
    id: 'proto',
    tool: 'pen',
    color: '#000',
    size: 4,
    opacity: 1,
    points: dense,
  };
}

function dotAt(x: number, y: number): InkStroke {
  return synthStroke([[x, y]]);
}

let cachedBuiltins: LearnedInkSample[] | null = null;

export function getBuiltinPersianPrototypes(): LearnedInkSample[] {
  if (cachedBuiltins) return cachedBuiltins;

  const defs: Array<{ label: string; strokes: InkStroke[] }> = [
    // Persian Digits ۰-۹
    { label: '۰', strokes: [synthStroke([[45, 42], [53, 50], [45, 58], [37, 50], [45, 42]])] },
    { label: '۱', strokes: [synthStroke([[50, 20], [51, 82]])] },
    { label: '۲', strokes: [synthStroke([[65, 28], [52, 42], [38, 28], [46, 42], [47, 82]])] },
    {
      label: '۳',
      strokes: [synthStroke([[68, 28], [60, 42], [52, 28], [44, 42], [36, 28], [44, 45], [45, 82]])],
    },
    { label: '۴', strokes: [synthStroke([[46, 22], [46, 82], [46, 48], [66, 34], [52, 24]])] },
    {
      label: '۵',
      strokes: [synthStroke([[50, 28], [34, 62], [48, 75], [52, 62], [66, 75], [50, 28]])],
    },
    { label: '۶', strokes: [synthStroke([[60, 26], [42, 38], [58, 48], [38, 78]])] },
    { label: '۷', strokes: [synthStroke([[34, 26], [50, 78], [66, 26]])] },
    { label: '۸', strokes: [synthStroke([[34, 78], [50, 26], [66, 78]])] },
    { label: '۹', strokes: [synthStroke([[56, 42], [40, 42], [40, 26], [56, 26], [56, 80]])] },

    // الف و آ
    { label: 'ا', strokes: [synthStroke([[50, 16], [49, 82]])] },
    {
      label: 'آ',
      strokes: [synthStroke([[50, 24], [50, 84]]), synthStroke([[66, 12], [52, 16], [36, 13]])],
    },

    // خانواده ب پ ت ث (قالب قایقی افقی)
    {
      label: 'ب',
      strokes: [synthStroke([[86, 46], [82, 62], [50, 65], [18, 60], [15, 45]]), dotAt(50, 82)],
    },
    {
      label: 'پ',
      strokes: [
        synthStroke([[86, 46], [82, 62], [50, 65], [18, 60], [15, 45]]),
        dotAt(56, 80),
        dotAt(44, 80),
        dotAt(50, 90),
      ],
    },
    {
      label: 'ت',
      strokes: [
        synthStroke([[86, 52], [82, 68], [50, 70], [18, 66], [15, 50]]),
        dotAt(56, 34),
        dotAt(44, 34),
      ],
    },
    {
      label: 'ث',
      strokes: [
        synthStroke([[86, 54], [82, 70], [50, 72], [18, 68], [15, 52]]),
        dotAt(56, 36),
        dotAt(44, 36),
        dotAt(50, 26),
      ],
    },

    // خانواده ح ج چ خ
    {
      label: 'ح',
      strokes: [synthStroke([[36, 30], [68, 30], [42, 48], [32, 68], [48, 86], [68, 80]])],
    },
    {
      label: 'ج',
      strokes: [
        synthStroke([[36, 30], [68, 30], [42, 48], [32, 68], [48, 86], [68, 80]]),
        dotAt(52, 66),
      ],
    },
    {
      label: 'چ',
      strokes: [
        synthStroke([[36, 30], [68, 30], [42, 48], [32, 68], [48, 86], [68, 80]]),
        dotAt(56, 63),
        dotAt(46, 63),
        dotAt(51, 72),
      ],
    },
    {
      label: 'خ',
      strokes: [
        synthStroke([[36, 36], [68, 36], [42, 54], [32, 72], [48, 88], [68, 82]]),
        dotAt(52, 18),
      ],
    },

    // د ذ ر ز ژ
    { label: 'د', strokes: [synthStroke([[58, 34], [70, 56], [56, 70], [34, 70]])] },
    {
      label: 'ذ',
      strokes: [synthStroke([[58, 40], [70, 60], [56, 74], [34, 74]]), dotAt(58, 22)],
    },
    { label: 'ر', strokes: [synthStroke([[64, 34], [62, 56], [46, 76], [28, 84]])] },
    {
      label: 'ز',
      strokes: [synthStroke([[64, 38], [62, 58], [46, 78], [28, 84]]), dotAt(60, 20)],
    },
    {
      label: 'ژ',
      strokes: [
        synthStroke([[64, 42], [62, 60], [46, 80], [28, 86]]),
        dotAt(65, 24),
        dotAt(55, 24),
        dotAt(60, 15),
      ],
    },

    // س ش ص ض
    {
      label: 'س',
      strokes: [
        synthStroke([
          [88, 42],
          [82, 56],
          [74, 44],
          [66, 56],
          [58, 44],
          [54, 72],
          [32, 82],
          [18, 62],
        ]),
      ],
    },
    {
      label: 'ش',
      strokes: [
        synthStroke([
          [88, 46],
          [82, 60],
          [74, 48],
          [66, 60],
          [58, 48],
          [54, 76],
          [32, 84],
          [18, 66],
        ]),
        dotAt(78, 30),
        dotAt(68, 30),
        dotAt(73, 21),
      ],
    },
    {
      label: 'ص',
      strokes: [
        synthStroke([
          [62, 54],
          [82, 42],
          [88, 54],
          [66, 58],
          [56, 50],
          [52, 76],
          [30, 84],
          [18, 64],
        ]),
      ],
    },
    {
      label: 'ض',
      strokes: [
        synthStroke([
          [62, 56],
          [82, 44],
          [88, 56],
          [66, 60],
          [56, 52],
          [52, 78],
          [30, 86],
          [18, 66],
        ]),
        dotAt(74, 26),
      ],
    },

    // ط ظ ع غ ف ق
    {
      label: 'ط',
      strokes: [
        synthStroke([[54, 16], [54, 68], [76, 54], [82, 66], [54, 70], [28, 70]]),
      ],
    },
    {
      label: 'ظ',
      strokes: [
        synthStroke([[54, 18], [54, 68], [76, 54], [82, 66], [54, 70], [28, 70]]),
        dotAt(70, 36),
      ],
    },
    {
      label: 'ع',
      strokes: [synthStroke([[62, 28], [46, 26], [42, 40], [58, 46], [36, 64], [44, 86], [68, 82]])],
    },
    {
      label: 'غ',
      strokes: [
        synthStroke([[62, 34], [46, 32], [42, 46], [58, 52], [36, 68], [44, 88], [68, 84]]),
        dotAt(52, 16),
      ],
    },
    {
      label: 'ف',
      strokes: [
        synthStroke([[74, 52], [68, 40], [80, 40], [82, 56], [48, 62], [20, 56], [18, 44]]),
        dotAt(75, 24),
      ],
    },
    {
      label: 'ق',
      strokes: [
        synthStroke([[68, 48], [62, 36], [74, 36], [74, 68], [50, 84], [30, 72], [32, 54]]),
        dotAt(72, 20),
        dotAt(62, 20),
      ],
    },

    // ک گ ل م ن و ه ی
    {
      label: 'ک',
      strokes: [
        synthStroke([[62, 26], [62, 68], [26, 68], [24, 54]]),
        synthStroke([[82, 14], [62, 28]]),
      ],
    },
    {
      label: 'گ',
      strokes: [
        synthStroke([[62, 30], [62, 70], [26, 70], [24, 56]]),
        synthStroke([[82, 18], [62, 32]]),
        synthStroke([[78, 10], [60, 23]]),
      ],
    },
    {
      label: 'ل',
      strokes: [synthStroke([[66, 18], [66, 68], [48, 84], [30, 72], [32, 54]])],
    },
    {
      label: 'م',
      strokes: [synthStroke([[64, 42], [74, 34], [76, 46], [54, 48], [48, 86]])],
    },
    {
      label: 'ن',
      strokes: [synthStroke([[72, 46], [68, 74], [48, 84], [28, 72], [30, 50]]), dotAt(50, 38)],
    },
    {
      label: 'و',
      strokes: [synthStroke([[58, 44], [48, 34], [62, 34], [64, 52], [48, 76], [30, 84]])],
    },
    {
      label: 'ه',
      strokes: [synthStroke([[52, 36], [66, 52], [50, 66], [36, 52], [52, 36]])],
    },
    {
      label: 'ی',
      strokes: [synthStroke([[68, 36], [50, 46], [64, 58], [44, 82], [24, 72], [26, 54]])],
    },
    {
      label: 'لا',
      strokes: [
        synthStroke([[70, 20], [54, 72], [38, 72], [44, 58]]),
        synthStroke([[38, 22], [58, 70]]),
      ],
    },
  ];

  cachedBuiltins = defs.map((d) => ({
    ...createLearnedSample(d.label, d.strokes),
    id: `builtin-${d.label}`,
  }));
  return cachedBuiltins;
}

// ============================================================================
// RTL Line, Word, and Sub-Word Clustering + Recognition Pipeline
// ============================================================================

interface StrokeGroup {
  strokes: InkStroke[];
  bodyBox: StrokeBBox;
  fullBox: StrokeBBox;
}

function groupStrokesWithModifiers(rawStrokes: InkStroke[]): StrokeGroup[] {
  const penStrokes = rawStrokes.filter((s) => s.points.length > 0 && s.tool !== 'highlighter');
  if (penStrokes.length === 0) return [];

  const withBoxes = penStrokes.map((s) => ({ stroke: s, box: computeStrokeBBox(s) }));
  const lengths = withBoxes.map((w) => Math.max(w.box.width, w.box.height)).sort((a, b) => a - b);
  const medianScale = Math.max(22, lengths[Math.floor(lengths.length * 0.65)] ?? 28);

  const bodies: StrokeGroup[] = [];
  const candidateModifiers: typeof withBoxes = [];

  for (const item of withBoxes) {
    const maxDim = Math.max(item.box.width, item.box.height);
    const isLikelyModifier =
      withBoxes.length > 1 &&
      maxDim <= medianScale * 0.55 &&
      item.box.arcLen <= medianScale * 0.95;
    if (isLikelyModifier) {
      candidateModifiers.push(item);
    } else {
      bodies.push({
        strokes: [item.stroke],
        bodyBox: item.box,
        fullBox: item.box,
      });
    }
  }

  if (bodies.length === 0) {
    return withBoxes.map((w) => ({
      strokes: [w.stroke],
      bodyBox: w.box,
      fullBox: w.box,
    }));
  }

  // Merge bodies that physically intersect or cross (e.g. ط، لا، ک body)
  let mergedAny = true;
  while (mergedAny) {
    mergedAny = false;
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i]!;
        const b = bodies[j]!;
        const overlapX = Math.min(a.bodyBox.maxX, b.bodyBox.maxX) - Math.max(a.bodyBox.minX, b.bodyBox.minX);
        const overlapY = Math.min(a.bodyBox.maxY, b.bodyBox.maxY) - Math.max(a.bodyBox.minY, b.bodyBox.minY);
        if (overlapX > 2 && overlapY > 2) {
          const combinedStrokes = [...a.strokes, ...b.strokes];
          const combinedBox = mergeBBoxes([a.bodyBox, b.bodyBox]);
          bodies[i] = {
            strokes: combinedStrokes,
            bodyBox: combinedBox,
            fullBox: combinedBox,
          };
          bodies.splice(j, 1);
          mergedAny = true;
          break;
        }
      }
      if (mergedAny) break;
    }
  }

  // Attach modifiers (dots, 2-dot dashes, 3-dot carets, sarkash) to nearest host body
  for (const mod of candidateModifiers) {
    let bestHost: StrokeGroup | null = null;
    let bestDist = Infinity;

    for (const host of bodies) {
      const hBox = host.bodyBox;
      const dx =
        mod.box.cx < hBox.minX
          ? hBox.minX - mod.box.cx
          : mod.box.cx > hBox.maxX
            ? mod.box.cx - hBox.maxX
            : 0;
      const dy =
        mod.box.cy < hBox.minY
          ? hBox.minY - mod.box.cy
          : mod.box.cy > hBox.maxY
            ? mod.box.cy - hBox.maxY
            : 0;
      if (dx <= Math.max(26, medianScale * 0.75) && dy <= Math.max(46, medianScale * 1.35)) {
        const weightedDist = dx * 1.4 + dy;
        if (weightedDist < bestDist) {
          bestDist = weightedDist;
          bestHost = host;
        }
      }
    }

    if (bestHost) {
      bestHost.strokes.push(mod.stroke);
      bestHost.fullBox = mergeBBoxes([bestHost.fullBox, mod.box]);
    } else {
      bodies.push({
        strokes: [mod.stroke],
        bodyBox: mod.box,
        fullBox: mod.box,
      });
    }
  }

  return bodies;
}

function classifySingleGroup(
  strokes: InkStroke[],
  learnedSamples: LearnedInkSample[],
  builtins: LearnedInkSample[],
): { label: string; score: number; candidates: string[]; matchedLearned: boolean } {
  const feat = extractClusterFeatures(strokes);
  const scored = new Map<string, { score: number; learned: boolean }>();

  for (const sample of learnedSamples) {
    const rawScore = scoreFeatureMatch(feat, sample);
    // Personalization bonus so user-trained handwriting takes priority over generic builtins
    const boosted = Math.min(1, rawScore + 0.06);
    const prev = scored.get(sample.label);
    if (!prev || boosted > prev.score) {
      scored.set(sample.label, { score: boosted, learned: true });
    }
  }

  for (const proto of builtins) {
    const s = scoreFeatureMatch(feat, proto);
    const prev = scored.get(proto.label);
    if (!prev || s > prev.score) {
      scored.set(proto.label, { score: s, learned: prev?.learned ?? false });
    }
  }

  const ranked = [...scored.entries()].sort((a, b) => b[1].score - a[1].score);
  const top = ranked[0];
  return {
    label: top ? top[0] : '؟',
    score: top ? top[1].score : 0,
    candidates: ranked.slice(0, 4).map(([lbl]) => lbl),
    matchedLearned: top ? top[1].learned : false,
  };
}

const NON_JOINING_RIGHT_TO_LEFT = new Set(['ا', 'آ', 'د', 'ذ', 'ر', 'ز', 'ژ', 'و', 'لا']);

function joinPersianGraphemes(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? '';
  return parts.join('');
}

export function recognizeHandwritingPage(
  strokes: InkStroke[],
  learnedSamples: LearnedInkSample[],
): HandwritingRecognitionOutput {
  const groups = groupStrokesWithModifiers(strokes);
  if (groups.length === 0) {
    return { lines: [], fullText: '', averageConfidence: 0 };
  }

  const builtins = getBuiltinPersianPrototypes();

  // 1. Cluster groups into horizontal lines (sorted top-to-bottom)
  const sortedByY = [...groups].sort((a, b) => a.bodyBox.cy - b.bodyBox.cy);
  const rawLines: StrokeGroup[][] = [];

  for (const grp of sortedByY) {
    let placed = false;
    for (const line of rawLines) {
      const lineBox = mergeBBoxes(line.map((g) => g.bodyBox));
      const minH = Math.max(18, Math.min(lineBox.height, grp.bodyBox.height));
      const vertOverlap =
        Math.min(lineBox.maxY, grp.bodyBox.maxY) - Math.max(lineBox.minY, grp.bodyBox.minY);
      const centerDiff = Math.abs(lineBox.cy - grp.bodyBox.cy);
      if (vertOverlap > minH * 0.2 || centerDiff < Math.max(28, lineBox.height * 0.65)) {
        line.push(grp);
        placed = true;
        break;
      }
    }
    if (!placed) {
      rawLines.push([grp]);
    }
  }

  rawLines.sort(
    (a, b) =>
      mergeBBoxes(a.map((g) => g.bodyBox)).cy - mergeBBoxes(b.map((g) => g.bodyBox)).cy,
  );

  // 2. Within each line, sort Right-to-Left (maxX descending) and cluster into Words
  const linesOut: RecognizedLineResult[] = [];
  let totalConf = 0;
  let wordCount = 0;

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const lineGroups = [...rawLines[lineIdx]!].sort((a, b) => b.bodyBox.maxX - a.bodyBox.maxX);
    const heights = lineGroups.map((g) => Math.max(24, g.bodyBox.height)).sort((a, b) => a - b);
    const medianLineH = heights[Math.floor(heights.length / 2)] ?? 36;
    const wordGapThreshold = Math.max(26, medianLineH * 0.72);

    const wordClusters: StrokeGroup[][] = [];
    for (const grp of lineGroups) {
      const currentWord = wordClusters[wordClusters.length - 1];
      if (!currentWord) {
        wordClusters.push([grp]);
        continue;
      }
      const prevWordBodyBox = mergeBBoxes(currentWord.map((g) => g.bodyBox));
      // In RTL, prevWord is to the RIGHT; horizontal gap is prevWord.minX - grp.maxX
      const rtlGap = prevWordBodyBox.minX - grp.bodyBox.maxX;
      if (rtlGap <= wordGapThreshold) {
        currentWord.push(grp);
      } else {
        wordClusters.push([grp]);
      }
    }

    const recognizedWords: RecognizedWordResult[] = [];

    for (const wGroups of wordClusters) {
      const allWordStrokes = wGroups.flatMap((g) => g.strokes);
      const wordBBox = mergeBBoxes(wGroups.map((g) => g.fullBox));

      // First try direct Whole-Word match against user's Learned Samples!
      const wholeMatch =
        learnedSamples.length > 0
          ? classifySingleGroup(allWordStrokes, learnedSamples, [])
          : { label: '', score: 0, candidates: [], matchedLearned: false };

      if (wholeMatch.matchedLearned && wholeMatch.score >= 0.74) {
        recognizedWords.push({
          id: createId(),
          text: wholeMatch.label,
          confidence: Number(wholeMatch.score.toFixed(2)),
          candidates: wholeMatch.candidates,
          bbox: wordBBox,
          strokes: allWordStrokes,
          matchedLearned: true,
        });
        totalConf += wholeMatch.score;
        wordCount++;
        continue;
      }

      // Otherwise classify each RTL sub-word / letter group and combine
      if (wGroups.length === 1) {
        const single = classifySingleGroup(wGroups[0]!.strokes, learnedSamples, builtins);
        recognizedWords.push({
          id: createId(),
          text: single.label,
          confidence: Number(single.score.toFixed(2)),
          candidates: single.candidates,
          bbox: wordBBox,
          strokes: allWordStrokes,
          matchedLearned: single.matchedLearned,
        });
        totalConf += single.score;
        wordCount++;
      } else {
        const subMatches = wGroups.map((g) =>
          classifySingleGroup(g.strokes, learnedSamples, builtins),
        );
        const combinedText = joinPersianGraphemes(subMatches.map((m) => m.label));
        const avgScore =
          subMatches.reduce((acc, m) => acc + m.score, 0) / Math.max(1, subMatches.length);
        const anyLearned = subMatches.some((m) => m.matchedLearned);

        const altCandidates = [combinedText];
        if (wholeMatch.label && !altCandidates.includes(wholeMatch.label)) {
          altCandidates.push(wholeMatch.label);
        }
        // Build 2nd alternative by swapping weakest sub-character with its 2nd candidate
        if (subMatches.some((m) => m.candidates.length > 1)) {
          let weakestIdx = 0;
          for (let i = 1; i < subMatches.length; i++) {
            if (subMatches[i]!.score < subMatches[weakestIdx]!.score) weakestIdx = i;
          }
          const alt2Parts = subMatches.map((m, idx) =>
            idx === weakestIdx && m.candidates[1] ? m.candidates[1] : m.label,
          );
          const alt2 = joinPersianGraphemes(alt2Parts);
          if (!altCandidates.includes(alt2)) altCandidates.push(alt2);
        }

        recognizedWords.push({
          id: createId(),
          text: combinedText,
          confidence: Number(avgScore.toFixed(2)),
          candidates: altCandidates,
          bbox: wordBBox,
          strokes: allWordStrokes,
          matchedLearned: anyLearned,
        });
        totalConf += avgScore;
        wordCount++;
      }
    }

    // Export NON_JOINING_RIGHT_TO_LEFT usage for smart spacing if digits vs letters mix
    const lineText = recognizedWords
      .map((w) => w.text)
      .filter((txt) => txt.length > 0 || NON_JOINING_RIGHT_TO_LEFT.has(txt))
      .join(' ');

    linesOut.push({
      lineIndex: lineIdx,
      words: recognizedWords,
      text: lineText,
    });
  }

  return {
    lines: linesOut,
    fullText: linesOut.map((l) => l.text).join('\n'),
    averageConfidence: wordCount > 0 ? Number((totalConf / wordCount).toFixed(2)) : 0,
  };
}
