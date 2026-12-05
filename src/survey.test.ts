import { describe, expect, it } from 'vitest';
import { polygon, unproject, type Point } from './geometry';
import { parseSurvey, surveyedOverlap, surveyedPlot } from './survey';

const box = (left: number, bottom: number, right: number, top: number) => {
  const origin: Point = [665000, 1518000];
  const points: Point[] = [[left, bottom], [right, bottom], [right, top], [left, top]];
  return polygon(points.map(([x, y]) => unproject([origin[0] + x, origin[1] + y])));
};

describe('survey boundaries', () => {
  it('reads a parcel and measures the union of intersecting surveyed roads', () => {
    const layer = parseSurvey(JSON.stringify({ type: 'FeatureCollection', features: [
      { type: 'Feature', properties: {}, geometry: box(0, 0, 30, 30) },
      { type: 'Feature', properties: { kind: 'right-of-way' }, geometry: box(28, 0, 40, 30) },
      { type: 'Feature', properties: { kind: 'right-of-way' }, geometry: box(0, 28, 30, 40) },
    ] }));
    const ring = surveyedPlot(layer.parcel)!;
    expect(ring).toHaveLength(4);
    expect(surveyedOverlap(ring, layer.roads)?.area).toBeCloseTo(116);
    expect(surveyedOverlap(surveyedPlot(box(0, 0, 28, 28))!, layer.roads)).toBeNull();
  });

  it('rejects invalid coordinates and non-polygon survey features', () => {
    expect(() => parseSurvey(JSON.stringify({ type: 'Point', coordinates: [100.5, 13.7] }))).toThrow('polygons');
    expect(() => parseSurvey(JSON.stringify(polygon([[400, 10], [401, 10], [401, 11]])))).toThrow('WGS84');
    expect(() => parseSurvey(JSON.stringify({ type: 'Polygon', coordinates: null }))).toThrow('WGS84');
  });
});
