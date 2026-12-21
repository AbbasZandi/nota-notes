import { createId, type InkStroke } from '@core/models/types';

export type StrokePoint = [number, number, number];

export function distPointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function polylineLength(pts: StrokePoint[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  }
  return len;
}

function strokeHitsCircle(s: InkStroke, cx: number, cy: number, radius: number): boolean {
  const pts = s.points;
  if (pts.length === 0) return false;
  if (pts.length === 1) {
    return Math.hypot(pts[0]![0] - cx, pts[0]![1] - cy) <= radius;
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    if (distPointToSegment(cx, cy, a[0], a[1], b[0], b[1]) <= radius) {
      return true;
    }
  }
  return false;
}

function clipStrokeByCircle(s: InkStroke, cx: number, cy: number, radius: number): InkStroke[] | null {
  const r = radius + s.size * 0.4;
  if (!strokeHitsCircle(s, cx, cy, r)) {
    return null; // untouched
  }

  const pts = s.points;
  const rSq = r * r;
  const inside = (x: number, y: number): boolean => {
    const dx = x - cx;
    const dy = y - cy;
    return dx * dx + dy * dy <= rSq;
  };

  if (pts.length === 1) {
    return inside(pts[0]![0], pts[0]![1]) ? [] : null;
  }

  const origLen = polylineLength(pts);
  const isDotLike = origLen < Math.max(1.5, s.size * 0.45);
  if (isDotLike) {
    return [];
  }

  const runs: StrokePoint[][] = [];
  let currentRun: StrokePoint[] = [];

  const first = pts[0]!;
  if (!inside(first[0], first[1])) {
    currentRun.push(first);
  }

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const aIn = inside(a[0], a[1]);
    const bIn = inside(b[0], b[1]);

    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const segLenSq = dx * dx + dy * dy;

    if (segLenSq < 1e-6) {
      if (!bIn && currentRun.length === 0) {
        currentRun.push(b);
      }
      continue;
    }

    const fx = a[0] - cx;
    const fy = a[1] - cy;
    const qb = 2 * (fx * dx + fy * dy);
    const qc = fx * fx + fy * fy - rSq;
    const disc = qb * qb - 4 * segLenSq * qc;

    const lerpPt = (t: number): StrokePoint => [
      a[0] + t * dx,
      a[1] + t * dy,
      a[2] + t * (b[2] - a[2]),
    ];

    if (!aIn && !bIn) {
      if (disc > 0) {
        const sqrtD = Math.sqrt(disc);
        const t1 = (-qb - sqrtD) / (2 * segLenSq);
        const t2 = (-qb + sqrtD) / (2 * segLenSq);
        if (t1 > 0 && t2 < 1 && t1 < t2) {
          currentRun.push(lerpPt(t1));
          if (currentRun.length > 0) runs.push(currentRun);
          currentRun = [lerpPt(t2), b];
          continue;
        }
      }
      currentRun.push(b);
    } else if (!aIn && bIn) {
      if (disc >= 0) {
        const sqrtD = Math.sqrt(disc);
        const t1 = Math.max(0, Math.min(1, (-qb - sqrtD) / (2 * segLenSq)));
        if (t1 > 1e-3) {
          currentRun.push(lerpPt(t1));
        }
      }
      if (currentRun.length > 0) runs.push(currentRun);
      currentRun = [];
    } else if (aIn && !bIn) {
      let exitPt: StrokePoint | null = null;
      if (disc >= 0) {
        const sqrtD = Math.sqrt(disc);
        const t2 = Math.max(0, Math.min(1, (-qb + sqrtD) / (2 * segLenSq)));
        if (t2 < 1 - 1e-3) {
          exitPt = lerpPt(t2);
        }
      }
      currentRun = exitPt ? [exitPt, b] : [b];
    }
    // aIn && bIn => entire segment erased, currentRun stays empty
  }

  if (currentRun.length > 0) {
    runs.push(currentRun);
  }

  const minKeepLen = Math.max(1.5, s.size * 0.35);
  const result: InkStroke[] = [];
  for (const run of runs) {
    const len = polylineLength(run);
    if (len < minKeepLen) continue;
    const normalizedPts: StrokePoint[] =
      run.length === 1
        ? [run[0]!, [run[0]![0] + 0.2, run[0]![1] + 0.2, run[0]![2]]]
        : run;
    result.push({
      ...s,
      id: createId(),
      points: normalizedPts,
    });
  }

  return result;
}

export function eraseStrokesAlongSweep(
  strokes: InkStroke[],
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  mode: 'eraser-stroke' | 'eraser-point',
  baseRadius = 11,
): { strokes: InkStroke[]; changed: boolean } {
  const dist = Math.hypot(toX - fromX, toY - fromY);
  const stepSize = Math.max(3, baseRadius * 0.5);
  const steps = Math.max(1, Math.ceil(dist / stepSize));

  let current = strokes;
  let anyChanged = false;

  for (let step = 0; step <= steps; step++) {
    if (step === 0 && steps > 1 && dist > 0) {
      // still include start point on initial press, fine to check
    }
    const t = steps === 0 ? 1 : step / steps;
    const cx = fromX + (toX - fromX) * t;
    const cy = fromY + (toY - fromY) * t;

    if (mode === 'eraser-stroke') {
      const next = current.filter((s) => !strokeHitsCircle(s, cx, cy, baseRadius + s.size * 0.45));
      if (next.length !== current.length) {
        current = next;
        anyChanged = true;
      }
    } else {
      let stepChanged = false;
      const next: InkStroke[] = [];
      for (const s of current) {
        const clipped = clipStrokeByCircle(s, cx, cy, baseRadius);
        if (clipped === null) {
          next.push(s);
        } else {
          stepChanged = true;
          next.push(...clipped);
        }
      }
      if (stepChanged) {
        current = next;
        anyChanged = true;
      }
    }
  }

  return { strokes: current, changed: anyChanged };
}
