import { describe, expect, it } from 'vitest';
import { polygon, project, read, streetFacingBearing, unproject, type Point } from './geometry';
import { frontageSetback, openRequirement } from './rules';
import { analyzePlot, evaluate, evaluateFrontages } from './study';

const siLomTestPlot: Point[] = [
  [100.525455, 13.726000], [100.525361, 13.726345],
  [100.525616, 13.726412], [100.525666, 13.726270],
  [100.525583, 13.726240], [100.525639, 13.726053],
];
const rectangle: Point[] = [[0, 0], [30, 0], [30, 20], [0, 20]];

describe('Si Lom feasibility engine', () => {
  it('faces into the plot from the selected street edge regardless of winding', () => {
    const southwest: Point = [100.52, 13.72];
    const southeast: Point = [100.521, 13.72];
    const northeast: Point = [100.521, 13.721];
    const northwest: Point = [100.52, 13.721];
    expect(streetFacingBearing([southwest, southeast, northeast, northwest], 0)).toBeCloseTo(0, 2);
    expect(streetFacingBearing([southeast, southwest, northwest, northeast], 0)).toBeCloseTo(0, 2);
    expect(streetFacingBearing([southwest, southeast, northeast, northwest], 3)).toBeCloseTo(90, 2);
    expect(streetFacingBearing([], 0)).toBeUndefined();
  });

  it('round-trips local UTM coordinates', () => {
    const point = siLomTestPlot[0];
    const roundtrip = unproject(project(point));
    expect(roundtrip[0]).toBeCloseTo(point[0], 9);
    expect(roundtrip[1]).toBeCloseTo(point[1], 9);
  });

  it('reconciles a hand-worked rectangle and concept GFA', () => {
    const model = evaluate(rectangle, 0, 12, 'office');
    expect(model.area).toBe(600);
    expect(model.perimeter).toBe(100);
    expect(model.limits?.gfa).toBe(6000);
    expect(model.limits?.lotOpen).toBe(60);
    expect(model.limits?.street).toBeCloseTo(1.2);
    expect(read(model.limits!.envelope[0].shape).getArea()).toBeCloseTo(26 * 16.8, 1);
    expect(model.concepts).toHaveLength(2);
    for (const concept of model.concepts) {
      expect(concept.gfa).toBeCloseTo(concept.floorAreas.reduce((a, b) => a + b, 0));
      expect(concept.checks.every(check => check.status !== 'fail')).toBe(true);
    }
  });

  it('preserves disconnected inset areas and rejects bow-ties', () => {
    const narrowNeck: Point[] = [[0, 0], [12, 0], [12, 9], [24, 9], [24, 0], [36, 0], [36, 20], [24, 20], [24, 12], [12, 12], [12, 20], [0, 20]];
    const result = evaluate(narrowNeck, 0, 12, 'office');
    expect(result.limits?.envelope[0].shape.type).toBe('MultiPolygon');
    const bowtie: Point[] = [rectangle[0], rectangle[2], rectangle[1], rectangle[3]];
    expect(evaluate(bowtie, 0, 12, 'office').issue).toMatch(/simple boundary/);
    expect(evaluate(rectangle, 0, NaN, 'office').issue).toMatch(/right-of-way/);
  });

  it('handles road-width thresholds and distinct open-space denominators', () => {
    expect(frontageSetback(9.99, 'office', 2, 7.2)).toBeCloseTo(1.005);
    expect(frontageSetback(10, 'office', 2, 7.2)).toBe(1);
    expect(frontageSetback(20, 'office', 2, 7.2)).toBe(2);
    expect(frontageSetback(20.01, 'office', 2, 7.2)).toBe(2);
    expect(frontageSetback(5, 'residential', 2, 6)).toBe(0.5);
    expect(openRequirement(600, 800, 200, 'residential')).toBe(180);
    expect(openRequirement(600, 800, 200, 'office')).toBe(60);
  });

  it('compares two passing concepts on the Si Lom test plot for both uses', () => {
    for (const use of ['residential', 'office', 'retail', 'mixed'] as const) {
      const result = analyzePlot(siLomTestPlot, 0, 12, use);
      expect(result.issue).toBeUndefined();
      expect(result.concepts).toHaveLength(2);
      expect(result.concepts[0].footprint).toBeGreaterThan(result.concepts[1].footprint);
      expect(result.concepts[0].height).toBeLessThan(result.concepts[1].height);
    }
  });

  it('applies the mixed-use open-space requirement and flags the retail walkway', () => {
    expect(openRequirement(600, 800, 200, 'retail')).toBe(60);
    expect(openRequirement(600, 800, 200, 'mixed')).toBe(180);
    for (const use of ['retail', 'mixed'] as const) {
      const result = evaluate(rectangle, 0, 12, use);
      expect(result.concepts).toHaveLength(2);
      expect(result.concepts.every(concept => concept.checks.some(
        check => check.label === 'Rear walkway' && check.status === 'verify',
      ))).toBe(true);
      if (use === 'mixed') expect(result.concepts.every(concept => concept.floors.length >= 2)).toBe(true);
    }
  });

  it('reduces the envelope area on a narrow right-of-way', () => {
    const wide = evaluate(rectangle, 0, 12, 'office');
    const narrow = evaluate(rectangle, 0, 4, 'office');
    expect(read(narrow.limits!.envelope[0].shape).getArea()).toBeLessThan(read(wide.limits!.envelope[0].shape).getArea());
    expect(read(polygon(rectangle)).getArea()).toBe(600);
  });

  it('combines two frontage setbacks and enforces the narrower road plane', () => {
    const frontages = [{ edge: 0, width: 12 }, { edge: 1, width: 2 }];
    const study = evaluateFrontages(rectangle, frontages, 'office');
    expect(study.issue).toBeUndefined();
    expect(study.limits?.frontages.map(frontage => frontage.setback)).toEqual([1.2, 5]);
    const bands = study.limits!.envelope;
    expect(read(bands[0].shape).getArea()).toBeCloseTo(23 * 16.8);
    const highest = bands.at(-1)!;
    expect(highest.top).toBe(15);
    expect(Math.max(...read(highest.shape).getCoordinates().map(point => point.x))).toBeCloseTo(24.5);
    expect(study.concepts.length).toBeGreaterThan(0);
    expect(study.concepts[0].checks.some(check => check.label === 'Multiple frontages' && check.status === 'verify')).toBe(true);
  });

  it('reports the highest band left by opposing road planes', () => {
    const narrowLot: Point[] = [[0, 0], [10.5, 0], [10.5, 20], [0, 20]];
    const study = evaluateFrontages(narrowLot, [{ edge: 1, width: 2 }, { edge: 3, width: 2 }], 'office');
    expect(study.issue).toBeUndefined();
    expect(study.limits?.envelope.at(-1)?.top).toBe(14.25);
    expect(study.limits?.height).toBe(14.25);
  });

  it('reports a missing width on the second frontage and tests the requested storey count', () => {
    expect(evaluateFrontages(rectangle, [{ edge: 0, width: 12 }, { edge: 1, width: NaN }], 'office').issue).toContain('Edge 2');
    const requested = evaluateFrontages(rectangle, [{ edge: 0, width: 12 }], 'office', 3);
    expect(requested.concepts.length).toBeGreaterThan(0);
    expect(requested.concepts.every(concept => concept.floors.length === 3)).toBe(true);
    expect(evaluateFrontages(rectangle, [{ edge: 0, width: 12 }], 'office', 5).issue).toContain('storeys');
  });

  it('tries another footprint ratio on a small lot and reports the clearance limit on a narrower one', () => {
    const small: Point[] = [[0, 0], [8.2, 0], [8.2, 8], [0, 8]];
    const narrow: Point[] = [[0, 0], [7, 0], [7, 30], [0, 30]];
    const recovered = evaluate(small, 0, 12, 'residential');
    const constrained = evaluate(narrow, 0, 12, 'residential');

    expect(recovered.concepts.some(concept => concept.id === 'wide')).toBe(true);
    expect(recovered.concepts.every(concept => concept.checks.every(check => check.status === 'pass'))).toBe(true);
    expect(constrained.limits?.envelope.length).toBeGreaterThan(0);
    expect(constrained.concepts).toHaveLength(0);
    expect(constrained.designNote).toContain('at most 3 m');
    expect(constrained.designNote).toContain('need at least 4 m');
  });
});
