import Overlay from 'jsts/org/locationtech/jts/operation/overlay/snap/SnapIfNeededOverlayOp.js';
import RelateOp from 'jsts/org/locationtech/jts/operation/relate/RelateOp.js';
import { frame, footprint, minimumFootprintSide, polygon, privateClearance, project, range, read, shortestFootprintLimit, validPlot, write, type Point, type Shape, type Surface } from './geometry';
import { frontageSetback, openRequirement, sideSetback, sources, uses, zoning, type Use } from './rules';

export type Band = { shape: Surface; base: number; top: number };
export type Check = { label: string; status: 'pass' | 'fail' | 'verify'; actual: string; source: keyof typeof sources; clause: string };
export type Concept = { id: string; title: string; description: string; floors: Band[]; floorAreas: number[]; planting: Surface | null; gfa: number; footprint: number; open: number; height: number; checks: Check[] };
export type Frontage = { edge: number; width: number };
type FrontageLimit = Frontage & { setback: number };
export type Limits = { height: number; gfa: number; lotOpen: number; street: number; sides: number; envelope: Band[]; frontages: FrontageLimit[] };
export type Study = { area: number; perimeter: number; lengths: number[]; issue?: string; designNote?: string; limits?: Limits; concepts: Concept[] };

const fmt = (n: number, digits = 1) => n.toLocaleString('en', { maximumFractionDigits: digits });
const sqm = (n: number) => `${fmt(n)} m²`;
const metres = (n: number) => `${fmt(n, 2)} m`;
const compare = (label: string, pass: boolean, actual: string, source: Check['source'], clause: string): Check =>
  ({ label, status: pass ? 'pass' : 'fail', actual, source, clause });

export function analyzePlot(ring: Point[], frontage: number, width: number, use: Use): Study {
  return analyzeFrontages(ring, [{ edge: frontage, width }], use);
}

export function analyzeFrontages(ring: Point[], frontages: Frontage[], use: Use, storeys?: number): Study {
  try {
    return evaluateFrontages(ring.map(project), frontages, use, storeys);
  } catch {
    return { area: 0, perimeter: 0, lengths: [], concepts: [], issue: 'This shape could not be evaluated. Separate overlapping vertices and try again.' };
  }
}

export function evaluate(vertices: Point[], frontage: number, width: number, use: Use): Study {
  return evaluateFrontages(vertices, [{ edge: frontage, width }], use);
}

export function evaluateFrontages(vertices: Point[], frontages: Frontage[], use: Use, storeys?: number): Study {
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
  const roadEdges = new Set(frontages.map(({ edge }) => edge));
  if (!frontages.length || roadEdges.size !== frontages.length || frontages.some(({ edge }) => !vertices[edge])) {
    return { ...result, issue: 'Select a different plot edge for each public road.' };
  }
  const invalidWidth = frontages.find(({ width }) => !Number.isFinite(width) || width < 2 || width > 60);
  if (invalidWidth) {
    return { ...result, issue: `Enter the public right-of-way width between 2 and 60 m for Edge ${invalidWidth.edge + 1}.` };
  }
  const roads = frontages.map(({ edge, width }) => {
    const road = frame(vertices, edge);
    const coordinates = vertices.map(road.local);
    const [left, right] = range(coordinates, 0);
    const [outer, back] = range(coordinates, 1);
    return { edge, width, road, left, right, outer, back };
  });
  const invalidEdge = roads.find(({ outer }) => outer < -0.15);
  if (invalidEdge) {
    return { ...result, issue: `Edge ${invalidEdge.edge + 1} needs to be a straight external frontage with the plot on its inner side.` };
  }
  const primary = roads[0];
  const { road, back } = primary;
  const { floorHeight, openLot } = uses[use];
  const minFloors = use === 'mixed' ? 2 : 1;
  const maxFloors = Math.floor(zoning.heightScope / floorHeight);
  if (storeys !== undefined && (!Number.isInteger(storeys) || storeys < minFloors || storeys > maxFloors)) {
    return { ...result, issue: `Choose between ${minFloors} and ${maxFloors} storeys for this building type.` };
  }
  const maxGfa = area * zoning.far;
  const scopeGfa = Math.min(maxGfa, zoning.floorAreaScope);
  const buffers = new Map<number, Shape>();
  const atDepth = (geometry: Shape, depth: number, frontage = primary) => {
    if (geometry.isEmpty()) return geometry;
    return depth >= frontage.back ? plot.getFactory().createPolygon() as Shape
      : Overlay.intersection(geometry, frontage.road.box(frontage.left - 1, depth, frontage.right + 1, frontage.back + 1)) as Shape;
  };
  const setbacks = (top: number, floorCount: number) => roads.map(({ edge, width }) => ({
    edge, width, setback: Math.max(1, frontageSetback(width, use, floorCount, top)),
  }));

  function slice(top: number, floorCount: number) {
    const privateSpace = sideSetback(floorCount, top);
    if (!buffers.has(privateSpace)) buffers.set(privateSpace, privateClearance(plot, vertices, roadEdges, privateSpace));
    const roadSetbacks = setbacks(top, floorCount);
    const clear = roads.reduce((shape, frontage, index) => atDepth(shape, roadSetbacks[index].setback, frontage), buffers.get(privateSpace)!);
    // Apply every selected road's plane for a conservative corner-lot scenario.
    const allowed = roads.reduce((shape, frontage, index) => {
      const depth = top / 2 - frontage.width;
      return depth > roadSetbacks[index].setback ? atDepth(shape, depth, frontage) : shape;
    }, clear);
    return { clear, allowed, roadSetbacks };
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
  const frontageLimits = setbacks(maxFloors * floorHeight, maxFloors);
  result.limits = {
    height: roads.length > 1 ? envelope.at(-1)?.top ?? 0 : Math.min(zoning.heightScope, (primary.width + back) * 2),
    gfa: maxGfa,
    lotOpen: area * openLot, street: frontageLimits[0].setback,
    sides: sideSetback(maxFloors, maxFloors * floorHeight), envelope, frontages: frontageLimits,
  };

  const failedChecks = new Set<string>();
  function option(id: string, title: string, description: string, target: number, aspect: number, stepped: boolean): Concept | undefined {
    for (let count = storeys ?? target; count >= (storeys ?? minFloors); count--) {
      const top = count * floorHeight;
      const { clear, allowed, roadSetbacks } = slice(top, count);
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
      const tightest = roads.map(({ road, width, edge }) => ({ edge, spare: Math.min(...plates.map((plate, index) => {
        const min = Math.min(...plate.getCoordinates().map(({ x, y }) => road.local([x, y])[1]));
        return 2 * (width + min) - floors[index].top;
      })) })).reduce((a, b) => a.spare <= b.spare ? a : b);
      const setbackText = roadSetbacks.length === 1 ? `${metres(roadSetbacks[0].setback)} road`
        : roadSetbacks.map(({ edge, setback }) => `Edge ${edge + 1}: ${metres(setback)}`).join(' · ');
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
        compare('Boundary and road setbacks', plates.every(plate => RelateOp.covers(clear, plate)), `${setbackText} · ${metres(sideSetback(count, top))} private edges`, 'ordinance', '§§50, 54–55'),
        compare('Road-facing façade', frontOk, `${metres(facingLength)} facing / > ${metres(found.getLength() / 8)} · ${metres(front)} from road`, 'ordinance', '§53'),
        compare('Road height plane', tightest.spare >= -0.01, `${metres(top)} top · ${metres(Math.max(0, tightest.spare))} spare${roads.length > 1 ? ` at Edge ${tightest.edge + 1}` : ' at tightest point'}`, 'ordinance', '§49'),
        compare('Low-rise study scope', top <= zoning.heightScope && gfa <= zoning.floorAreaScope + 0.01, `${metres(top)} / 15 m · ${sqm(gfa)} / 1,000 m²`, 'ordinance', 'Application scope'),
      ];
      if (roads.length > 1) checks.push({
        label: 'Multiple frontages', status: 'verify', source: 'ordinance', clause: '§§49–51',
        actual: 'Confirm which public road governs height and whether the junction requires a corner cutback.',
      });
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
    const testedStoreys = storeys ?? minFloors;
    const minimum = slice(testedStoreys * floorHeight, testedStoreys).allowed;
    const shortestLimit = shortestFootprintLimit(minimum, road);
    if (result.concepts.length) {
      result.designNote = 'The search found one distinct design for these settings.';
    } else if (!shortestLimit) {
      result.designNote = storeys === undefined ? 'The modeled setbacks and height plane leave no space at the minimum building height.'
        : `The modeled setbacks and height planes leave no space for ${storeys} storeys.`;
    } else if (shortestLimit < minimumFootprintSide) {
      result.designNote = `After setbacks and the height plane, the shorter dimension of each buildable area is at most ${metres(shortestLimit)}. These concepts need at least ${minimumFootprintSide} m in both directions.`;
    } else {
      result.designNote = `The search found no ${minimumFootprintSide} m × ${minimumFootprintSide} m or larger footprint that meets the modeled limits.`;
    }
    if (storeys !== undefined && shortestLimit) result.designNote += ` Requested storeys: ${storeys}.`;
    if (failedChecks.size) result.designNote += ` Checks that rejected a candidate: ${[...failedChecks].join(', ')}.`;
  }
  return result;
}
