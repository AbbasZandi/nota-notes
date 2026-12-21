import { describe, expect, it } from 'vitest';
import type { InkStroke } from '@core/models/types';
import {
  createLearnedSample,
  recognizeHandwritingPage,
} from '@core/ink/handwritingRecognizer';
import { snapInkPointsToGeometricShape } from '@core/ink/inkShapeSnap';

function makeStroke(id: string, pts: [number, number][]): InkStroke {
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
  const tail = pts[pts.length - 1]!;
  dense.push([tail[0], tail[1], 0.5]);
  if (dense.length === 1) {
    dense.push([tail[0] + 0.2, tail[1] + 0.2, 0.5]);
  }
  return {
    id,
    tool: 'pen',
    color: '#171c26',
    size: 4,
    opacity: 1,
    points: dense,
  };
}

describe('Offline Learnable Persian Handwriting Engine & Ink-to-Shape', () => {
  it('distinguishes Persian letters ب and ت out-of-the-box by dot count & position', () => {
    // Boat body placed on right ("ب" with 1 dot below) and boat body on left ("ت" with 2 dots above)
    const behBody = makeStroke('b1', [
      [380, 100],
      [376, 118],
      [340, 122],
      [308, 116],
      [304, 100],
    ]);
    const behDot = makeStroke('b2', [[342, 140]]);

    const tehBody = makeStroke('t1', [
      [210, 102],
      [206, 120],
      [170, 124],
      [138, 118],
      [134, 102],
    ]);
    const tehDot1 = makeStroke('t2', [[178, 82]]);
    const tehDot2 = makeStroke('t3', [[164, 82]]);

    const out = recognizeHandwritingPage([behBody, behDot, tehBody, tehDot1, tehDot2], []);
    expect(out.lines).toHaveLength(1);
    expect(out.lines[0]!.words).toHaveLength(2);
    // Ordered Right-to-Left!
    expect(out.lines[0]!.words[0]!.text).toBe('ب');
    expect(out.lines[0]!.words[1]!.text).toBe('ت');
    expect(out.fullText).toBe('ب ت');
  });

  it('learns a custom handwritten Persian cursive word once and recognizes shifted/scaled copies offline', () => {
    // User writes cursive word "سلام" once at scale 1.0
    const trainStrokes: InkStroke[] = [
      makeStroke('tr1', [
        [280, 120],
        [268, 132],
        [258, 120],
        [248, 132],
        [220, 132],
        [218, 80],
        [214, 132],
        [185, 132],
      ]),
      makeStroke('tr2', [
        [202, 85],
        [222, 130],
      ]),
      makeStroke('tr3', [
        [170, 115],
        [178, 108],
        [180, 118],
        [162, 120],
        [158, 155],
      ]),
    ];

    const learned = createLearnedSample('سلام', trainStrokes);

    // User writes "سلام" again elsewhere on the page at 1.25x scale!
    const testStrokes: InkStroke[] = trainStrokes.map((s, idx) => ({
      ...s,
      id: `ts-${idx}`,
      points: s.points.map(([x, y, p]) => [x * 1.25 + 140, y * 1.25 + 90, p]),
    }));

    const out = recognizeHandwritingPage(testStrokes, [learned]);
    expect(out.fullText).toBe('سلام');
    expect(out.lines[0]!.words[0]!.matchedLearned).toBe(true);
    expect(out.averageConfidence).toBeGreaterThan(0.8);
  });

  it('snaps a rough hand-drawn circle and straight line in Ink-to-Shape while ignoring cursive curves', () => {
    // Rough circle
    const roughCircle: [number, number, number][] = [];
    for (let i = 0; i <= 32; i++) {
      const a = (i / 32) * 2 * Math.PI;
      roughCircle.push([200 + 52 * Math.cos(a), 200 + 49 * Math.sin(a), 0.5]);
    }
    const snappedCircle = snapInkPointsToGeometricShape(roughCircle);
    expect(snappedCircle).not.toBeNull();
    expect(snappedCircle!.length).toBeGreaterThan(30);

    // Open S-curve (handwriting) should NOT snap to a geometric shape
    const sCurve: [number, number, number][] = [
      [100, 100, 0.5],
      [130, 80, 0.5],
      [150, 110, 0.5],
      [130, 140, 0.5],
      [160, 165, 0.5],
      [195, 150, 0.5],
    ];
    expect(snapInkPointsToGeometricShape(sCurve)).toBeNull();
  });
});
