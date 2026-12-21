import { describe, expect, it } from 'vitest';
import type { InkStroke } from '@core/models/types';
import { eraseStrokesAlongSweep } from '@core/ink/inkGeometry';

function makeStroke(id: string, points: [number, number, number][], size = 4): InkStroke {
  return {
    id,
    tool: 'pen',
    color: '#171c26',
    size,
    opacity: 1,
    points,
  };
}

describe('Point Eraser & Stroke Eraser Geometry', () => {
  it('splits a continuous stroke into two independent strokes without bridging across the erased middle', () => {
    // 2-point straight line (e.g. drawn along the Ruler from x=50 to x=250)
    const line = makeStroke('s1', [
      [50, 100, 0.5],
      [250, 100, 0.5],
    ]);

    const res = eraseStrokesAlongSweep([line], 150, 100, 150, 100, 'eraser-point', 12);
    expect(res.changed).toBe(true);
    expect(res.strokes).toHaveLength(2);

    const [leftPiece, rightPiece] = res.strokes;
    expect(leftPiece!.points[0]![0]).toBeCloseTo(50, 1);
    expect(leftPiece!.points[leftPiece!.points.length - 1]![0]).toBeLessThan(140);

    expect(rightPiece!.points[0]![0]).toBeGreaterThan(160);
    expect(rightPiece!.points[rightPiece!.points.length - 1]![0]).toBeCloseTo(250, 1);
  });

  it('completely erases a single-tap Persian dot with point eraser', () => {
    const dot = makeStroke('dot1', [
      [120, 80, 0.5],
      [120.2, 80.2, 0.5],
    ]);

    const res = eraseStrokesAlongSweep([dot], 121, 81, 121, 81, 'eraser-point', 11);
    expect(res.changed).toBe(true);
    expect(res.strokes).toHaveLength(0);
  });

  it('erases a fast 2-point stroke in stroke-eraser mode when crossing its midpoint', () => {
    const fastLine = makeStroke('fast1', [
      [20, 50, 0.5],
      [300, 50, 0.5],
    ]);

    const res = eraseStrokesAlongSweep([fastLine], 160, 30, 160, 70, 'eraser-stroke', 11);
    expect(res.changed).toBe(true);
    expect(res.strokes).toHaveLength(0);
  });
});
