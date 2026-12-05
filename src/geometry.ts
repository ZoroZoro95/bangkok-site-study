import proj4 from 'proj4';
import type { MultiPolygon, Polygon, Position } from 'geojson';
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js';
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js';
import Overlay from 'jsts/org/locationtech/jts/operation/overlay/snap/SnapIfNeededOverlayOp.js';
import RelateOp from 'jsts/org/locationtech/jts/operation/relate/RelateOp.js';
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js';

export interface Shape extends Geometry {
  isEmpty(): boolean;
  getCoordinates(): { x: number; y: number }[];
}

export type Point = [number, number];
export type Surface = Polygon | MultiPolygon;
const projection = proj4('EPSG:4326', 'EPSG:32647');
const reader = new GeoJSONReader(new GeometryFactory());
const writer = new GeoJSONWriter();

export function project(p: Position): Point {
  return projection.forward([p[0], p[1]]);
}

export function unproject(p: Position): Point {
  return projection.inverse([p[0], p[1]]);
}

export function polygon(vertices: Point[]): Polygon {
  return { type: 'Polygon', coordinates: [[...vertices, vertices[0]]] };
}

export function read(geometry: Surface): Shape {
  return reader.read(geometry);
}

export function write(geometry: Shape): Surface | null {
  if (geometry.isEmpty() || geometry.getArea() < 0.01) return null;
  const output = writer.write(geometry) as Surface;
  if (output.type === 'Polygon' || output.type === 'MultiPolygon') return output;
  const parts: Position[][][] = [];
  for (let i = 0; i < geometry.getNumGeometries(); i++) {
    const part = writer.write(geometry.getGeometryN(i)) as Surface;
    if (part.type === 'Polygon') parts.push(part.coordinates);
    if (part.type === 'MultiPolygon') parts.push(...part.coordinates);
  }
  return parts.length ? { type: 'MultiPolygon', coordinates: parts } : null;
}

export function toMap(geometry: Surface): Surface {
  const rings = (coords: Position[][]) => coords.map(ring => ring.map(unproject));
  return geometry.type === 'Polygon'
    ? { ...geometry, coordinates: rings(geometry.coordinates) }
    : { ...geometry, coordinates: geometry.coordinates.map(rings) };
}

export function frame(vertices: Point[], edge: number) {
  const start = vertices[edge];
  const end = vertices[(edge + 1) % vertices.length];
  const dx = end[0] - start[0], dy = end[1] - start[1];
  const length = Math.hypot(dx, dy);
  let twiceArea = 0;
  vertices.forEach(([x, y], i) => {
    const [nx, ny] = vertices[(i + 1) % vertices.length];
    twiceArea += (x - start[0]) * (ny - start[1]) - (y - start[1]) * (nx - start[0]);
  });
  const ux = dx / length, uy = dy / length;
  const sign = twiceArea < 0 ? -1 : 1;
  const vx = -uy * sign, vy = ux * sign;
  const local = ([x, y]: Position): Point => [
    (x - start[0]) * ux + (y - start[1]) * uy,
    (x - start[0]) * vx + (y - start[1]) * vy,
  ];
  const world = (x: number, y: number): Point => [start[0] + x * ux + y * vx, start[1] + x * uy + y * vy];
  const box = (left: number, bottom: number, right: number, top: number) => read(polygon([
    world(left, bottom), world(right, bottom), world(right, top), world(left, top),
  ]));
  return { local, world, box, length };
}

export function streetFacingBearing(ring: Point[], edge: number): number | undefined {
  const vertices = ring.map(project);
  if (!vertices[edge] || !validPlot(vertices)) return undefined;
  const road = frame(vertices, edge);
  const [lng, lat] = unproject(road.world(road.length / 2, 0));
  const [inlandLng, inlandLat] = unproject(road.world(road.length / 2, 5));
  return Math.atan2((inlandLng - lng) * Math.cos(lat * Math.PI / 180), inlandLat - lat) * 180 / Math.PI;
}

export function validPlot(vertices: Point[]) {
  return vertices.length >= 3 && vertices.every(([x, y], i) => {
    const [nx, ny] = vertices[(i + 1) % vertices.length];
    return Number.isFinite(x) && Number.isFinite(y) && Math.hypot(x - nx, y - ny) >= 0.3;
  }) && IsValidOp.isValid(read(polygon(vertices)));
}

export function privateClearance(plot: Shape, vertices: Point[], frontages: ReadonlySet<number>, distance: number) {
  return vertices.reduce((shape, a, index) => {
    if (frontages.has(index) || shape.isEmpty()) return shape;
    const b = vertices[(index + 1) % vertices.length];
    const boundary = reader.read({ type: 'LineString', coordinates: [a, b] });
    return Overlay.difference(shape, BufferOp.bufferOp(boundary, distance, 16)) as Shape;
  }, plot);
}

export function range(points: Position[], axis: 0 | 1): [number, number] {
  return points.reduce<[number, number]>(([min, max], point) => [
    Math.min(min, point[axis]), Math.max(max, point[axis]),
  ], [Infinity, -Infinity]);
}

export const minimumFootprintSide = 4;

function footprintBounds(available: Shape, road: ReturnType<typeof frame>) {
  const coords = available.getCoordinates().map(({ x, y }) => road.local([x, y]));
  const [left, right] = range(coords, 0);
  const [front, back] = range(coords, 1);
  return { left, right, front, back };
}

function buildableParts(available: Shape): Shape[] {
  return Array.from({ length: available.getNumGeometries() }, (_, index) => available.getGeometryN(index) as Shape)
    .filter(part => part.getArea() > 0);
}

export function shortestFootprintLimit(available: Shape, road: ReturnType<typeof frame>) {
  return buildableParts(available).reduce((largest, part) => {
    const { left, right, front, back } = footprintBounds(part, road);
    return Math.max(largest, Math.min(right - left, back - front));
  }, 0);
}

function searchFootprint(
  available: Shape, road: ReturnType<typeof frame>, maxArea: number, aspect: number,
  { left, right, front, back }: ReturnType<typeof footprintBounds>,
): Shape | null {
  const maxWidth = Math.min(right - left, (back - front) * aspect, Math.sqrt(maxArea * aspect));
  const minWidth = Math.max(minimumFootprintSide, minimumFootprintSide * aspect);
  if (maxWidth < minWidth) return null;
  const widths = [1, 0.86, 0.72, 0.58, 0.45, 0.34, 0.25, 0.16]
    .map(scale => maxWidth * scale).filter(width => width > minWidth);
  widths.push(minWidth);
  for (const width of widths) {
    const depth = width / aspect;
    for (const y of [0.1, 0.3, 0.5, 0.7, 0.9, 0, 1]) {
      for (const x of [0.5, 0.25, 0.75, 0.1, 0.9, 0, 1]) {
        const x0 = left + x * (right - left - width);
        const y0 = front + y * (back - front - depth);
        const candidate = road.box(x0, y0, x0 + width, y0 + depth);
        if (RelateOp.covers(available, candidate)) return candidate;
      }
    }
  }
  return null;
}

export function footprint(
  available: Shape, road: ReturnType<typeof frame>, maxArea: number, aspect: number,
): Shape | null {
  if (available.isEmpty() || maxArea < minimumFootprintSide ** 2) return null;
  const preferred = searchFootprint(available, road, maxArea, aspect, footprintBounds(available, road));
  if (preferred) return preferred;

  // A disconnected envelope or unusually narrow component can need a different aspect ratio.
  const minimumArea = minimumFootprintSide ** 2;
  for (const part of buildableParts(available).sort((a, b) => b.getArea() - a.getArea())) {
    const bounds = footprintBounds(part, road);
    const width = bounds.right - bounds.left;
    const depth = bounds.back - bounds.front;
    if (Math.min(width, depth) < minimumFootprintSide) continue;
    const minAspect = Math.max(minimumFootprintSide / depth, minimumArea / maxArea);
    const maxAspect = Math.min(width / minimumFootprintSide, maxArea / minimumArea);
    const ratios = new Set([aspect, width / depth, 1].map(ratio => Math.max(minAspect, Math.min(maxAspect, ratio))));
    for (const ratio of ratios) {
      const found = searchFootprint(part, road, maxArea, ratio, bounds);
      if (found) return found;
    }
  }
  return null;
}
