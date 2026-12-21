import type { StrokePoint } from './inkGeometry';

function distToLine(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-5) return Math.hypot(px - x1, py - y1);
  return Math.abs(dy * px - dx * py + x2 * y1 - y2 * x1) / len;
}

function rdpSimplify(pts: [number, number][], epsilon: number): [number, number][] {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let index = 0;
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distToLine(pts[i]![0], pts[i]![1], first[0], first[1], last[0], last[1]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > epsilon) {
    const left = rdpSimplify(pts.slice(0, index + 1), epsilon);
    const right = rdpSimplify(pts.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function interpolateSegment(x1: number, y1: number, x2: number, y2: number, pressure = 0.55): StrokePoint[] {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(2, Math.ceil(len / 5));
  const out: StrokePoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    out.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, pressure]);
  }
  return out;
}

/**
 * Inspired by Microsoft OneNote's "Ink to Shape" (تبدیل خودکار به شکل هندسی):
 * Detects rough hand-drawn straight lines, circles/ellipses, rectangles, and triangles
 * and snaps them into crisp geometric stroke paths.
 */
export function snapInkPointsToGeometricShape(points: StrokePoint[]): StrokePoint[] | null {
  if (points.length < 6) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let arcLen = 0;

  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (i > 0) {
      arcLen += Math.hypot(x - points[i - 1]![0], y - points[i - 1]![1]);
    }
  }

  const width = maxX - minX;
  const height = maxY - minY;
  const maxDim = Math.max(width, height);
  if (maxDim < 28 || arcLen < 36) return null;

  const first = points[0]!;
  const last = points[points.length - 1]!;
  const endDist = Math.hypot(last[0] - first[0], last[1] - first[1]);

  // 1. Straight Line Detection (snaps horizontal/vertical within 4.5°)
  if (endDist / arcLen >= 0.935 && maxDim >= 42) {
    let x2 = last[0];
    let y2 = last[1];
    const angleDeg = (Math.atan2(Math.abs(y2 - first[1]), Math.abs(x2 - first[0])) * 180) / Math.PI;
    if (angleDeg <= 4.5) y2 = first[1];
    else if (angleDeg >= 85.5) x2 = first[0];
    return interpolateSegment(first[0], first[1], x2, y2);
  }

  // Must be a closed loop for Circle / Rectangle / Triangle
  if (endDist > Math.max(26, arcLen * 0.22) || width < 22 || height < 22) {
    return null;
  }

  // Compute signed polygon area via shoelace formula
  let area2 = 0;
  for (let i = 0; i < points.length; i++) {
    const p1 = points[i]!;
    const p2 = points[(i + 1) % points.length]!;
    area2 += p1[0] * p2[1] - p2[0] * p1[1];
  }
  const area = Math.abs(area2) / 2;
  const perim = arcLen + endDist;
  const circularity = (4 * Math.PI * area) / (perim * perim);

  const xyPts: [number, number][] = points.map(([x, y]) => [x, y]);
  const simplified = rdpSimplify(xyPts, maxDim * 0.085);
  // Count distinct corners excluding duplicate closed start/end
  const corners =
    simplified.length > 2 &&
    Math.hypot(
      simplified[0]![0] - simplified[simplified.length - 1]![0],
      simplified[0]![1] - simplified[simplified.length - 1]![1],
    ) <
      maxDim * 0.25
      ? simplified.slice(0, -1)
      : simplified;

  // 2. Circle / Ellipse (circularity > 0.77 and > 5 simplified vertices)
  if (circularity >= 0.77 && corners.length >= 6) {
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    let rx = width / 2;
    let ry = height / 2;
    if (Math.abs(rx - ry) / Math.max(rx, ry) < 0.14) {
      const rAvg = (rx + ry) / 2;
      rx = rAvg;
      ry = rAvg;
    }
    const circlePts: StrokePoint[] = [];
    const steps = 48;
    for (let i = 0; i <= steps; i++) {
      const theta = (i / steps) * 2 * Math.PI;
      circlePts.push([cx + rx * Math.cos(theta), cy + ry * Math.sin(theta), 0.55]);
    }
    return circlePts;
  }

  // 3. Triangle (3 corners)
  if (corners.length === 3 && area > width * height * 0.22) {
    const [c0, c1, c2] = [corners[0]!, corners[1]!, corners[2]!];
    return [
      ...interpolateSegment(c0[0], c0[1], c1[0], c1[1]),
      ...interpolateSegment(c1[0], c1[1], c2[0], c2[1]).slice(1),
      ...interpolateSegment(c2[0], c2[1], c0[0], c0[1]).slice(1),
    ];
  }

  // 4. Axis-aligned Rectangle / Square (4 corners and box fill ratio > 0.64)
  const boxFill = area / (width * height);
  if (corners.length === 4 && boxFill >= 0.63) {
    let w = width;
    let h = height;
    if (Math.abs(w - h) / Math.max(w, h) < 0.12) {
      const side = (w + h) / 2;
      w = side;
      h = side;
    }
    const x0 = (minX + maxX) / 2 - w / 2;
    const y0 = (minY + maxY) / 2 - h / 2;
    const x1 = x0 + w;
    const y1 = y0 + h;
    return [
      ...interpolateSegment(x0, y0, x1, y0),
      ...interpolateSegment(x1, y0, x1, y1).slice(1),
      ...interpolateSegment(x1, y1, x0, y1).slice(1),
      ...interpolateSegment(x0, y1, x0, y0).slice(1),
    ];
  }

  return null;
}
