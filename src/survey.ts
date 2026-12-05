import type { Feature, FeatureCollection, Polygon, Position } from 'geojson';
import Overlay from 'jsts/org/locationtech/jts/operation/overlay/snap/SnapIfNeededOverlayOp.js';
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js';
import { polygon, project, read, validPlot, write, type Point, type Shape, type Surface } from './geometry';

export type Survey = { parcel: Surface | null; roads: Surface[] };
const storageKey = 'bangkok-site-study-survey-v1';

function projectSurface(surface: Surface): Surface {
  const projectRings = (rings: Position[][]) => rings.map(ring => ring.map(project));
  return surface.type === 'Polygon'
    ? { type: 'Polygon', coordinates: projectRings(surface.coordinates) }
    : { type: 'MultiPolygon', coordinates: surface.coordinates.map(projectRings) };
}

export function parseSurvey(text: string): Survey {
  const input = JSON.parse(text) as FeatureCollection | Feature | Surface;
  if (!input || typeof input !== 'object') throw new Error('Choose a GeoJSON parcel or road polygon.');
  const features = input.type === 'FeatureCollection' ? input.features
    : input.type === 'Feature' ? [input] : [{ geometry: input, properties: null }];
  if (!Array.isArray(features) || !features.length) throw new Error('Add at least one parcel or road polygon.');
  const survey: Survey = { parcel: null, roads: [] };
  for (const feature of features) {
    const geometry = feature?.geometry;
    if (geometry?.type !== 'Polygon' && geometry?.type !== 'MultiPolygon') {
      throw new Error('Survey boundaries must be GeoJSON polygons.');
    }
    const parts = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    if (!Array.isArray(parts) || !parts.length || parts.some(rings => !Array.isArray(rings) || !rings.length ||
      rings.some(ring => !Array.isArray(ring) || ring.length < 4 || ring.some(point =>
      !Array.isArray(point) || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) ||
      Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90,
    ))) || !IsValidOp.isValid(read(projectSurface(geometry)))) {
      throw new Error('Use valid, closed polygons in WGS84 longitude and latitude.');
    }
    if (feature.properties?.kind === 'right-of-way') survey.roads.push(geometry);
    else if (!survey.parcel) survey.parcel = geometry;
    else throw new Error('Use one parcel and mark each road polygon with kind right-of-way.');
  }
  return survey;
}

export function loadSurvey(): Survey | null {
  try {
    const saved = localStorage.getItem(storageKey);
    return saved ? parseSurvey(saved) : null;
  } catch {
    return null;
  }
}

export function saveSurvey(survey: Survey | null) {
  try {
    if (!survey) {
      localStorage.removeItem(storageKey);
      return;
    }
    const features = survey.roads.map(geometry => ({ type: 'Feature', geometry, properties: { kind: 'right-of-way' } }));
    if (survey.parcel) features.push({ type: 'Feature', geometry: survey.parcel, properties: { kind: 'parcel' } });
    localStorage.setItem(storageKey, JSON.stringify({ type: 'FeatureCollection', features }));
  } catch {
    // The overlay remains available for the current tab if browser storage is full or unavailable.
  }
}

export function surveyedPlot(parcel: Surface | null): Point[] | undefined {
  if (parcel?.type !== 'Polygon' || parcel.coordinates.length !== 1) return undefined;
  const ring = parcel.coordinates[0].slice(0, -1).map(([lng, lat]): Point => [lng, lat]);
  if (ring.length > 200 || !validPlot(ring.map(project))) return undefined;
  return ring;
}

export function surveyedOverlap(ring: Point[], roads: Surface[]) {
  const projected = ring.map(project);
  if (!roads.length || !validPlot(projected)) return null;
  const parcel = read(polygon(projected));
  let overlap: Shape | undefined;
  for (const road of roads) {
    const crossed = Overlay.intersection(parcel, read(projectSurface(road))) as Shape;
    if (crossed.getArea() <= 0.01) continue;
    overlap = overlap ? Overlay.union(overlap, crossed) as Shape : crossed;
  }
  return overlap ? { shape: write(overlap), area: overlap.getArea() } : null;
}
