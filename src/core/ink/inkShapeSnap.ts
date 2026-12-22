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

function interpolateSegment(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  pressure = 0.55,
): StrokePoint[] {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(2, Math.ceil(len / 5));
  const out: StrokePoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    out.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, pressure]);
  }
  return out;
}

function buildClosedPolygon(vertices: [number, number][], pressure = 0.55): StrokePoint[] {
  const out: StrokePoint[] = [];
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i]!;
    const b = vertices[(i + 1) % vertices.length]!;
    const seg = interpolateSegment(a[0], a[1], b[0], b[1], pressure);
    out.push(...(i === 0 ? seg : seg.slice(1)));
  }
  return out;
}

function regularPolygon(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  sides: number,
  startAngle = -Math.PI / 2,
): StrokePoint[] {
  const verts: [number, number][] = [];
  for (let i = 0; i < sides; i++) {
    const theta = startAngle + (i / sides) * Math.PI * 2;
    verts.push([cx + rx * Math.cos(theta), cy + ry * Math.sin(theta)]);
  }
  return buildClosedPolygon(verts);
}

function angleBetween(a: [number, number], b: [number, number], c: [number, number]): number {
  const abx = a[0] - b[0];
  const aby = a[1] - b[1];
  const cbx = c[0] - b[0];
  const cby = c[1] - b[1];
  const mag = Math.hypot(abx, aby) * Math.hypot(cbx, cby);
  if (mag < 1e-5) return 180;
  const cos = Math.max(-1, Math.min(1, (abx * cbx + aby * cby) / mag));
  return (Math.acos(cos) * 180) / Math.PI;
}

function removeCollinearAndClose(raw: [number, number][], maxDim: number): [number, number][] {
  let pts = [...raw];
  if (
    pts.length > 2 &&
    Math.hypot(pts[0]![0] - pts[pts.length - 1]![0], pts[0]![1] - pts[pts.length - 1]![1]) <
      maxDim * 0.22
  ) {
    pts = pts.slice(0, -1);
  }
  // Merge consecutive very close points
  const merged: [number, number][] = [];
  for (const pt of pts) {
    const prev = merged[merged.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) >= maxDim * 0.08) {
      merged.push(pt);
    }
  }
  // Strip near-collinear vertices (>158°)
  if (merged.length >= 4) {
    const filtered: [number, number][] = [];
    for (let i = 0; i < merged.length; i++) {
      const prev = merged[(i - 1 + merged.length) % merged.length]!;
      const curr = merged[i]!;
      const next = merged[(i + 1) % merged.length]!;
      if (angleBetween(prev, curr, next) < 158) {
        filtered.push(curr);
      }
    }
    if (filtered.length >= 3) return filtered;
  }
  return merged;
}

/**
 * Enhanced OneNote-style "Ink to Shape" recognizer (تبدیل خودکار به شکل هندسی):
 * Recognizes: Line, Circle/Ellipse, Triangle, Square/Rectangle, Diamond (لوزی),
 * Trapezoid (ذوزنقه), Parallelogram (متوازی‌الاضلاع), Pentagon (پنج‌ضلعی), Hexagon (شش‌ضلعی).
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

  // 1. Straight Line (snaps horizontal/vertical within 5°)
  if (endDist / arcLen >= 0.925 && maxDim >= 40) {
    let x2 = last[0];
    let y2 = last[1];
    const angleDeg = (Math.atan2(Math.abs(y2 - first[1]), Math.abs(x2 - first[0])) * 180) / Math.PI;
    if (angleDeg <= 5) y2 = first[1];
    else if (angleDeg >= 85) x2 = first[0];
    return interpolateSegment(first[0], first[1], x2, y2);
  }

  // Must be a closed loop for polygons & circles
  if (endDist > Math.max(30, arcLen * 0.24) || width < 22 || height < 22) {
    return null;
  }

  // Signed area via shoelace
  let area2 = 0;
  for (let i = 0; i < points.length; i++) {
    const p1 = points[i]!;
    const p2 = points[(i + 1) % points.length]!;
    area2 += p1[0] * p2[1] - p2[0] * p1[1];
  }
  const area = Math.abs(area2) / 2;
  const perim = arcLen + endDist;
  const circularity = (4 * Math.PI * area) / (perim * perim);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const xyPts: [number, number][] = points.map(([x, y]) => [x, y]);
  const simplifiedFine = removeCollinearAndClose(rdpSimplify(xyPts, maxDim * 0.055), maxDim);
  const corners = removeCollinearAndClose(rdpSimplify(xyPts, maxDim * 0.085), maxDim);

  // 2. Circle / Ellipse (high circularity & smooth curve with many fine vertices)
  if (circularity >= 0.80 && simplifiedFine.length >= 7) {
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

  const boxFill = area / (width * height);

  // 3. Triangle (3 corners)
  if (corners.length === 3 && area > width * height * 0.2) {
    return buildClosedPolygon([corners[0]!, corners[1]!, corners[2]!]);
  }

  // 4. Quadrilaterals (4 corners): Square/Rectangle, Diamond (لوزی), Trapezoid (ذوزنقه), Parallelogram
  if (corners.length === 4 && boxFill >= 0.35) {
    const [a, b, c, d] = [corners[0]!, corners[1]!, corners[2]!, corners[3]!];
    const sideLens = [
      Math.hypot(b[0] - a[0], b[1] - a[1]),
      Math.hypot(c[0] - b[0], c[1] - b[1]),
      Math.hypot(d[0] - c[0], d[1] - c[1]),
      Math.hypot(a[0] - d[0], a[1] - d[1]),
    ];
    const avgSide = sideLens.reduce((s, v) => s + v, 0) / 4;

    // Check if vertices sit near the cardinal midpoints (Diamond / Rhombus لوزی)
    const isDiamond = corners.every((pt) => {
      const nx = Math.abs(pt[0] - cx) / (width / 2);
      const ny = Math.abs(pt[1] - cy) / (height / 2);
      return (nx > 0.72 && ny < 0.35) || (ny > 0.72 && nx < 0.35);
    });
    if (isDiamond && boxFill <= 0.66) {
      return buildClosedPolygon([
        [cx, minY],
        [maxX, cy],
        [cx, maxY],
        [minX, cy],
      ]);
    }

    // Slope / edge horizontal alignment check for Trapezoid (ذوزنقه) vs Parallelogram vs Rectangle
    const horizEdges: [number, number][] = [];
    for (let i = 0; i < 4; i++) {
      const p1 = corners[i]!;
      const p2 = corners[(i + 1) % 4]!;
      const dx = Math.abs(p2[0] - p1[0]);
      const dy = Math.abs(p2[1] - p1[1]);
      if (dy <= dx * 0.25 && dx > width * 0.25) {
        horizEdges.push([i, dx]);
      }
    }

    if (horizEdges.length === 2) {
      const len1 = horizEdges[0]![1];
      const len2 = horizEdges[1]![1];
      const ratio = Math.min(len1, len2) / Math.max(len1, len2);
      // Trapezoid (ذوزنقه): two horizontal sides with noticeably different lengths
      if (ratio < 0.78) {
        const sortedByY = [...corners].sort((p, q) => p[1] - q[1]);
        const topPair = [sortedByY[0]!, sortedByY[1]!].sort((p, q) => p[0] - q[0]);
        const botPair = [sortedByY[2]!, sortedByY[3]!].sort((p, q) => p[0] - q[0]);
        const topW = Math.abs(topPair[1]![0] - topPair[0]![0]);
        const botW = Math.abs(botPair[1]![0] - botPair[0]![0]);
        return buildClosedPolygon([
          [cx - topW / 2, minY],
          [cx + topW / 2, minY],
          [cx + botW / 2, maxY],
          [cx - botW / 2, maxY],
        ]);
      }
      // Parallelogram (متوازی‌الاضلاع): slanted vertical sides
      const sortedByY = [...corners].sort((p, q) => p[1] - q[1]);
      const topPair = [sortedByY[0]!, sortedByY[1]!].sort((p, q) => p[0] - q[0]);
      const botPair = [sortedByY[2]!, sortedByY[3]!].sort((p, q) => p[0] - q[0]);
      const skew = topPair[0]![0] - botPair[0]![0];
      if (Math.abs(skew) > width * 0.14) {
        const halfSkew = Math.max(-width * 0.25, Math.min(width * 0.25, skew / 2));
        return buildClosedPolygon([
          [minX + Math.max(0, halfSkew * 2), minY],
          [maxX + Math.min(0, halfSkew * 2), minY],
          [maxX - Math.max(0, halfSkew * 2), maxY],
          [minX - Math.min(0, halfSkew * 2), maxY],
        ]);
      }
    }

    // Standard Axis-aligned Square / Rectangle
    if (boxFill >= 0.62 && avgSide > 10) {
      let w = width;
      let h = height;
      if (Math.abs(w - h) / Math.max(w, h) < 0.12) {
        const side = (w + h) / 2;
        w = side;
        h = side;
      }
      const x0 = cx - w / 2;
      const y0 = cy - h / 2;
      return buildClosedPolygon([
        [x0, y0],
        [x0 + w, y0],
        [x0 + w, y0 + h],
        [x0, y0 + h],
      ]);
    }
  }

  // 5. Pentagon (پنج‌ضلعی — 5 corners)
  if (corners.length === 5 && boxFill >= 0.45) {
    return regularPolygon(cx, cy, width / 2, height / 2, 5, -Math.PI / 2);
  }

  // 6. Hexagon (شش‌ضلعی — 6 corners, lower circularity than a circle)
  if (corners.length === 6 && circularity < 0.85 && boxFill >= 0.5) {
    return regularPolygon(cx, cy, width / 2, height / 2, 6, 0);
  }

  return null;
}
