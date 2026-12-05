import Overlay from 'jsts/org/locationtech/jts/operation/overlay/snap/SnapIfNeededOverlayOp.js';
import RelateOp from 'jsts/org/locationtech/jts/operation/relate/RelateOp.js';
import { frame, footprint, minimumFootprintSide, polygon, privateClearance, project, range, read, shortestFootprintLimit, validPlot, write, type Point, type Shape, type Surface } from './geometry';
import { frontageSetback, openRequirement, sideSetback, sources, uses, zoning, type Use } from './rules';

export type Band = { shape: Surface; base: number; top: number };
export type Check = { label: string; status: 'pass' | 'fail' | 'verify'; actual: string; source: keyof typeof sources; clause: string };
export type Concept = { id: string; title: string; description: string; floors: Band[]; floorAreas: number[]; planting: Surface | null; gfa: number; footprint: number; open: number; height: number; checks: Check[] };
export type Limits = { height: number; gfa: number; lotOpen: number; street: number; sides: number; envelope: Band[] };
export type Study = { area: number; perimeter: number; lengths: number[]; issue?: string; designNote?: string; limits?: Limits; concepts: Concept[] };

const fmt = (n: number, digits = 1) => n.toLocaleString('en', { maximumFractionDigits: digits });
const sqm = (n: number) => `${fmt(n)} m²`;
const metres = (n: number) => `${fmt(n, 2)} m`;
const compare = (label: string, pass: boolean, actual: string, source: Check['source'], clause: string): Check =>
  ({ label, status: pass ? 'pass' : 'fail', actual, source, clause });

export function analyzePlot(ring: Point[], frontage: number, width: number, use: Use): Study {
  try {
    return evaluate(ring.map(project), frontage, width, use);
  } catch {
    return { area: 0, perimeter: 0, lengths: [], concepts: [], issue: 'This shape could not be evaluated. Separate overlapping vertices and try again.' };
  }
}

export function evaluate(vertices: Point[], frontage: number, width: number, use: Use): Study {
  const lengths = vertices.map(([x, y], index) => {
    const [nx, ny] = vertices[(index + 1) % vertices.length];
    return Math.hypot(x - nx, y - ny);
  });
  const result: Study = { area: 0, perimeter: lengths.reduce((a, b) => a + b, 0), lengths, concepts: [] };
  if (!vertices.length) return { ...result, issue: 'Draw a plot on the map to start.' };
  if (vertices.length > 200 || !validPlot(vertices)) return { ...result, issue: 'Draw a simple boundary with 3–200 vertices. Edges must be at least 0.3 m long.' };
  const plot = read(polygon(vertices));
  const area = plot.getArea();
  result.area = area;
  if (area < 25 || area > 30000) return { ...result, issue: 'The study supports plots from 25 to 30,000 m².' };
  if (!vertices[frontage]) return { ...result, issue: 'Select a plot edge facing a public road.' };
  if (!Number.isFinite(width) || width < 2 || width > 60) return { ...result, issue: 'Enter the public right-of-way width between 2 and 60 m.' };

  const road = frame(vertices, frontage);
  const coords = vertices.map(road.local);
  const [left, right] = range(coords, 0);
  const [, back] = range(coords, 1);
  if (coords.some(([, inward]) => inward < -0.15)) {
    return { ...result, issue: 'Choose a straight external frontage with the plot on its inner side.' };
  }
  const { floorHeight, openLot } = uses[use];
  const minFloors = use === 'mixed' ? 2 : 1;
  const maxFloors = Math.floor(zoning.heightScope / floorHeight);
  const maxGfa = area * zoning.far;
  const scopeGfa = Math.min(maxGfa, zoning.floorAreaScope);
  const buffers = new Map<number, Shape>();
  const atDepth = (geometry: Shape, depth: number) =>
    depth >= back ? plot.getFactory().createPolygon() as Shape
      : Overlay.intersection(geometry, road.box(left - 1, depth, right + 1, back + 1)) as Shape;

  function slice(top: number, floorCount: number) {
    const privateSpace = sideSetback(floorCount, top);
    if (!buffers.has(privateSpace)) buffers.set(privateSpace, privateClearance(plot, vertices, frontage, privateSpace));
    const street = Math.max(1, frontageSetback(width, use, floorCount, top));
    const clear = atDepth(buffers.get(privateSpace)!, street);
    return { clear, allowed: atDepth(clear, Math.max(street, top / 2 - width)) };
  }

  const envelope: Band[] = [];
  // Group equal slices to keep rendering cheap. The top of each band controls its footprint.
  const envelopeStep = 0.75;
  for (let base = 0; base < zoning.heightScope; base += envelopeStep) {
    const top = Math.min(zoning.heightScope, base + envelopeStep);
    const shape = write(slice(top, Math.ceil(top / floorHeight)).allowed);
    if (!shape) continue;
    const previous = envelope.at(-1);
    if (previous?.top === base && JSON.stringify(previous.shape) === JSON.stringify(shape)) previous.top = top;
    else envelope.push({ shape, base, top });
  }
  result.limits = {
    height: Math.min(zoning.heightScope, (width + back) * 2), gfa: maxGfa,
    lotOpen: area * openLot, street: Math.max(1, frontageSetback(width, use, maxFloors, maxFloors * floorHeight)),
    sides: sideSetback(maxFloors, maxFloors * floorHeight), envelope,
  };

  const failedChecks = new Set<string>();
  function option(id: string, title: string, description: string, target: number, aspect: number, stepped: boolean): Concept | undefined {
    for (let count = target; count >= minFloors; count--) {
      const top = count * floorHeight;
      const { clear, allowed } = slice(top, count);
      const openCap = Math.min(
        area * (1 - openLot),
        area / (1 + zoning.osr * count),
        area / (1 + uses[use].openLargestFloor),
      );
      const found = footprint(allowed, road, Math.min(scopeGfa / count, openCap) * (stepped ? 0.90 : 0.99), aspect);
      if (!found) continue;
      const original = write(found);
      if (!original) continue;
      const floorShape = stepped ? footprint(found, road, found.getArea() * 0.64, aspect) : found;
      const upper = floorShape ? write(floorShape) : null;
      const floors = Array.from({ length: count }, (_, i) => ({
        shape: upper && i >= 2 ? upper : original,
        base: i * floorHeight, top: (i + 1) * floorHeight,
      }));
      const plates = floors.map(band => read(band.shape));
      const areas = plates.map(plate => plate.getArea());
      const gfa = areas.reduce((sum, value) => sum + value, 0);
      const largest = Math.max(...areas);
      const uncovered = area - found.getArea();
      const required = openRequirement(area, gfa, largest, use);
      const openGround = Overlay.difference(plot, found) as Shape;
      const targetPlanting = uncovered * zoning.permeableShare;
      // Keep the planting reservation behind the road-facing part of the site.
      let low = 0, high = back;
      for (let step = 0; step < 18; step++) {
        const middle = (low + high) / 2;
        if (atDepth(openGround, middle).getArea() >= targetPlanting) low = middle;
        else high = middle;
      }
      const planting = atDepth(openGround, low);
      const nearest = Math.min(...plates.map((plate, index) => {
        const min = Math.min(...plate.getCoordinates().map(({ x, y }) => road.local([x, y])[1]));
        return 2 * (width + min) - floors[index].top;
      }));
      const [from, to] = range(found.getCoordinates().map(({ x, y }) => road.local([x, y])), 0);
      const [front] = range(found.getCoordinates().map(({ x, y }) => road.local([x, y])), 1);
      const facingLength = Math.max(0, Math.min(to, road.length) - Math.max(from, 0));
      const frontOk = facingLength > found.getLength() / 8 && front <= 20;
      const checks = [
        compare('Land use', true, uses[use].label, 'plan', '§22 · พ.5'),
        compare('Floor area ratio', gfa <= maxGfa + 0.01, `${fmt(gfa / area, 2)} / ${zoning.far} max`, 'plan', '§22(1)'),
        compare('Uncovered open space', uncovered >= required - 0.01, `${sqm(uncovered)} / ${sqm(required)} min`, 'ordinance', '§52 · see planning OSR'),
        compare('Planning OSR', uncovered >= zoning.osr * gfa - 0.01, `${fmt(uncovered / gfa * 100)}% / 3% min`, 'plan', '§22(2)'),
        compare('Permeable planting reservation', planting.getArea() >= targetPlanting - 0.01, `${sqm(planting.getArea())} reserved / ${sqm(targetPlanting)} min`, 'plan', '§22(2)'),
        compare('Boundary and road setbacks', plates.every(plate => RelateOp.covers(clear, plate)), `${metres(Math.max(1, frontageSetback(width, use, count, top)))} road · ${metres(sideSetback(count, top))} private edges`, 'ordinance', '§§50, 54–55'),
        compare('Road-facing façade', frontOk, `${metres(facingLength)} facing / > ${metres(found.getLength() / 8)} · ${metres(front)} from road`, 'ordinance', '§53'),
        compare('Road height plane', nearest >= -0.01, `${metres(top)} top · ${metres(Math.max(0, nearest))} spare at tightest point`, 'ordinance', '§49'),
        compare('Low-rise study scope', top <= zoning.heightScope && gfa <= zoning.floorAreaScope + 0.01, `${metres(top)} / 15 m · ${sqm(gfa)} / 1,000 m²`, 'ordinance', 'Application scope'),
      ];
      if (use === 'retail' || use === 'mixed') {
        checks.push({
          label: 'Rear walkway',
          status: 'verify',
          actual: 'Confirm a clear, continuous 2 m route when laying out planting and access.',
          source: 'ordinance',
          clause: '§52(7)',
        });
      }
      const failed = checks.filter(check => check.status === 'fail');
      if (failed.length) {
        failed.forEach(check => failedChecks.add(check.label));
        continue;
      }
      return { id, title, description, floors, floorAreas: areas, planting: write(planting), gfa, footprint: found.getArea(), open: uncovered, height: top, checks };
    }
  }
  const wide = option('wide', 'Street slab', 'This option spreads the building over a wider footprint.', 2, 1.65, false);
  const compact = option('compact', 'Stepped block', 'This option uses a narrower footprint and steps back where there are upper floors.', maxFloors, 0.9, true);
  result.concepts = [wide, compact].filter((x): x is Concept => Boolean(x));
  if (wide && compact && JSON.stringify(wide.floors) === JSON.stringify(compact.floors)) result.concepts = [wide];

  if (result.concepts.length < 2) {
    const minimum = slice(minFloors * floorHeight, minFloors).allowed;
    const shortestLimit = shortestFootprintLimit(minimum, road);
    if (result.concepts.length) {
      result.designNote = 'The search found one distinct design for these settings.';
    } else if (!shortestLimit) {
      result.designNote = 'The modeled setbacks and height plane leave no space at the minimum building height.';
    } else if (shortestLimit < minimumFootprintSide) {
      result.designNote = `After setbacks and the height plane, the shorter dimension of each buildable area is at most ${metres(shortestLimit)}. These concepts need at least ${minimumFootprintSide} m in both directions.`;
    } else {
      result.designNote = `The search found no ${minimumFootprintSide} m × ${minimumFootprintSide} m or larger footprint that meets the modeled limits.`;
    }
    if (failedChecks.size) result.designNote += ` Checks that rejected a candidate: ${[...failedChecks].join(', ')}.`;
  }
  return result;
}
