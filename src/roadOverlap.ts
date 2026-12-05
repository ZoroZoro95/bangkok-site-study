import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import Overlay from 'jsts/org/locationtech/jts/operation/overlay/snap/SnapIfNeededOverlayOp.js';
import RelateOp from 'jsts/org/locationtech/jts/operation/relate/RelateOp.js';
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js';
import BufferParameters from 'jsts/org/locationtech/jts/operation/buffer/BufferParameters.js';
import { frame, polygon, project, range, read, validPlot, write, type Point, type Shape, type Surface } from './geometry';
import mappedLines from './road-centerlines.json';
import accessLines from './access-centerlines.json';

type Segment = [Point, Point];
type RoadKind = 'road' | 'service' | 'path';
type RoadSegment = { kind: RoadKind; line: Segment };
type RoadPiece = RoadSegment & { id: number; left: number; right: number; depth: number };
export type RoadChoice = number | 'auto' | 'manual';
export type RoadOption = { id: number; kind: RoadKind; gap: number; line: Point[] };
export type RoadOverlap = {
  crosses: boolean;
  corridor: Surface | null;
  overlap: Surface | null;
  area: number;
  options: RoadOption[];
  selected: RoadOption | null;
};
const reader = new GeoJSONReader(new GeometryFactory());
const corridorBuffer = new BufferParameters();
corridorBuffer.setEndCapStyle(BufferParameters.CAP_FLAT);
const mappedSegments: RoadSegment[] = [
  ...mappedLines.map(([a, b]): RoadSegment => ({ kind: 'road', line: [project(a), project(b)] })),
  ...accessLines.map(([kind, a, b]): RoadSegment => ({
    kind: kind === 'service' ? 'service' : 'path', line: [project(a as number[]), project(b as number[])],
  })),
];
const noOverlap: RoadOverlap = { crosses: false, corridor: null, overlap: null, area: 0, options: [], selected: null };

export function checkRoadOverlap(ring: Point[], frontage: number, width: number, choice: RoadChoice) {
  return inspectRoadOverlap(ring.map(project), frontage, width, mappedSegments, choice);
}

function groupRoadPieces(pieces: RoadPiece[], frontageLength: number) {
  const next = new Map<RoadPiece, RoadPiece>();
  const hasPrevious = new Set<RoadPiece>();
  function connects(a: RoadPiece, b: RoadPiece) {
    const [ax, ay] = a.line[1];
    const [bx, by] = b.line[0];
    return a.kind === b.kind && b.left > a.left && Math.hypot(bx - ax, by - ay) < 0.0001;
  }

  for (const piece of pieces) {
    const successors = pieces.filter(other => connects(piece, other));
    if (successors.length !== 1) continue;
    const [successor] = successors;
    // A shared endpoint with multiple continuations does not identify the same road.
    if (pieces.filter(other => connects(other, successor)).length !== 1) continue;
    next.set(piece, successor);
    hasPrevious.add(successor);
  }

  const options: (RoadOption & { ids: number[]; score: number })[] = [];
  for (const first of pieces) {
    if (hasPrevious.has(first)) continue;
    const line = [first.line[0]];
    const ids: number[] = [];
    let weightedDepth = 0;
    let end = first.left;
    for (let piece: RoadPiece | undefined = first; piece; piece = next.get(piece)) {
      line.push(piece.line[1]);
      ids.push(piece.id);
      weightedDepth += piece.depth * (piece.right - piece.left);
      end = piece.right;
    }
    const span = end - first.left;
    if (span < Math.min(2, frontageLength / 2)) continue;
    const depth = weightedDepth / span;
    const gap = Math.abs(depth);
    const score = gap + (depth > 1 ? 8 : 0) + (frontageLength - span) * 0.1;
    options.push({ id: Math.min(...ids), kind: first.kind, gap, line, score, ids });
  }
  return options.sort((a, b) => a.score - b.score);
}

export function inspectRoadOverlap(
  vertices: Point[], frontage: number, width: number, roads: RoadSegment[], choice: RoadChoice = 'auto',
): RoadOverlap {
  if (vertices.length > 200 || !vertices[frontage] || !validPlot(vertices)) return noOverlap;
  const plot = read(polygon(vertices));
  const edge = frame(vertices, frontage);
  const [minX, maxX] = range(vertices, 0);
  const [minY, maxY] = range(vertices, 1);
  const pad = 35;
  let crosses = false;
  const pieces: RoadPiece[] = [];

  for (const [id, { kind, line: [a, b] }] of roads.entries()) {
    if (Math.max(a[0], b[0]) < minX - pad || Math.min(a[0], b[0]) > maxX + pad ||
        Math.max(a[1], b[1]) < minY - pad || Math.min(a[1], b[1]) > maxY + pad) continue;
    if (kind === 'road' && !crosses && Math.max(a[0], b[0]) >= minX && Math.min(a[0], b[0]) <= maxX &&
        Math.max(a[1], b[1]) >= minY && Math.min(a[1], b[1]) <= maxY) {
      const line = reader.read({ type: 'LineString', coordinates: [a, b] });
      crosses = RelateOp.relate(plot, line).get(0, 0) === 1;
    }
    const [x0, y0] = edge.local(a);
    const [x1, y1] = edge.local(b);
    const left = Math.max(0, Math.min(x0, x1));
    const right = Math.min(edge.length, Math.max(x0, x1));
    if (right - left < 0.0001 || Math.abs(x1 - x0) < 3 * Math.abs(y1 - y0)) continue;
    const slope = (y1 - y0) / (x1 - x0);
    const depth = y0 + ((left + right) / 2 - x0) * slope;
    if (Math.abs(depth) > pad) continue;
    pieces.push({ id, kind, left, right, depth, line: [
      edge.world(left, y0 + (left - x0) * slope),
      edge.world(right, y0 + (right - x0) * slope),
    ] });
  }

  const options = groupRoadPieces(pieces, edge.length);
  const nearestRoad = options[0];
  const selected = (choice === 'auto' && nearestRoad?.kind === 'road' ? nearestRoad
    : typeof choice === 'number' ? options.find(option => option.ids.includes(choice)) : undefined) ?? null;
  const centerline = selected ? reader.read({ type: 'LineString', coordinates: selected.line }) : null;
  const selectedCrosses = centerline && selected?.kind !== 'road' && RelateOp.relate(plot, centerline).get(0, 0) === 1;
  const status = { ...noOverlap, crosses: crosses || Boolean(selectedCrosses), options, selected };
  if (!centerline || !Number.isFinite(width) || width < 2 || width > 60) return status;
  const corridor = BufferOp.bufferOp(centerline, width / 2, corridorBuffer) as Shape;
  const cut = Overlay.intersection(plot, corridor) as Shape;
  return { ...status, corridor: write(corridor), overlap: write(cut), area: cut.getArea() };
}
