import { describe, expect, it } from 'vitest';
import type { Point } from './geometry';
import { inspectRoadOverlap } from './roadOverlap';

const plot: Point[] = [[0, 0], [30, 0], [30, 20], [0, 20]];
const road = (line: [Point, Point]) => ({ kind: 'road' as const, line });

describe('mapped road overlap', () => {
  it('flags a centerline crossing the interior without a supplied width', () => {
    expect(inspectRoadOverlap(plot, 0, NaN, [road([[-10, 4], [40, 4]])]).crosses).toBe(true);
    expect(inspectRoadOverlap(plot, 0, NaN, [road([[-10, 0], [40, 0]])]).crosses).toBe(false);
  });

  it('estimates area from the supplied width without changing the plot', () => {
    const roads = [road([[-5, -4], [35, -4]])];
    const overlap = inspectRoadOverlap(plot, 0, 12, roads);
    expect(overlap.crosses).toBe(false);
    expect(overlap.area).toBeCloseTo(60);
    expect(overlap.corridor?.type).toBe('Polygon');
    expect(inspectRoadOverlap(plot, 0, 6, roads).area).toBe(0);
    expect(plot).toEqual([[0, 0], [30, 0], [30, 20], [0, 20]]);
  });

  it('follows an angled road and flags the overlap at one end of the frontage', () => {
    const roads = [road([[0, -9], [30, -3]])];
    const result = inspectRoadOverlap(plot, 0, 12, roads);

    expect(result.crosses).toBe(false);
    expect(result.area).toBeGreaterThan(20);
    expect(result.corridor?.type).toBe('Polygon');
    if (result.corridor?.type !== 'Polygon') throw new Error('Missing road corridor');
    const [ring] = result.corridor.coordinates;
    const sides = ring.slice(1).map((b, i) => {
      const dx = b[0] - ring[i][0], dy = b[1] - ring[i][1];
      return { length: Math.hypot(dx, dy), slope: dy / dx };
    }).sort((a, b) => b.length - a.length);
    expect(sides[0].slope).toBeCloseTo(0.2);
    expect(sides.at(-1)?.length).toBeCloseTo(12);
  });

  it('lets the user select the closer access lane instead of guessing the outer road', () => {
    const lane: [Point, Point] = [[-5, -3], [35, -3]];
    const roads = [road([[-5, -18], [35, -18]]), { kind: 'service' as const, line: lane }];
    const pending = inspectRoadOverlap(plot, 0, 8, roads);

    expect(pending.options.map(option => option.id)).toEqual([1, 0]);
    expect(pending.corridor).toBeNull();
    expect(inspectRoadOverlap(plot, 0, 8, roads, 1).area).toBeCloseTo(30);
    expect(inspectRoadOverlap(plot, 0, 8, roads, 0).area).toBe(0);
    expect(inspectRoadOverlap(plot, 0, 8, roads, 'manual').corridor).toBeNull();
  });

  it('uses the full connected road in front of the plot and leaves a disconnected road separate', () => {
    const roads = [road([[-10, -4], [8, -4]]), road([[8, -4], [16, -4]]), road([[45, -4], [16, -4]]),
      road([[8, -4], [8, -20]]), road([[0, -6], [30, -6]])];
    const result = inspectRoadOverlap(plot, 0, 12, roads, 1);

    expect(result.options).toHaveLength(2);
    expect(result.selected?.line).toEqual([[0, -4], [8, -4], [16, -4], [30, -4]]);
    expect(result.area).toBeCloseTo(60);
  });

  it('leaves the road highlight short when the mapped road ends before the plot corner', () => {
    const roads = [road([[0, -4], [10, -4]]), road([[12, -4], [21, -4]])];
    const result = inspectRoadOverlap(plot, 0, 12, roads, 0);

    expect(result.options).toHaveLength(2);
    expect(result.selected?.line).toEqual([[0, -4], [10, -4]]);
    expect(result.area).toBeCloseTo(20);
  });
});
