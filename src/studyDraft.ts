import { project, validPlot, type Point } from './geometry';
import type { RoadChoice } from './roadOverlap';
import { uses, zoning, type Use } from './rules';

export type RoadInput = { edge: number; width: string; choice: RoadChoice };
export type StudyDraft = { ring: Point[]; frontages: RoadInput[]; use: Use; storeys?: number };

const storageKey = 'bangkok-site-study-draft-v1';

export function newFrontage(edge: number): RoadInput {
  return { edge, width: '', choice: 'auto' };
}

export function loadStudy(): StudyDraft {
  const blank: StudyDraft = { ring: [], frontages: [newFrontage(0)], use: 'residential' };
  try {
    const stored = localStorage.getItem(storageKey);
    if (!stored) return blank;
    const draft = JSON.parse(stored) as StudyDraft;
    if (!Array.isArray(draft.ring) || draft.ring.length < 3 || draft.ring.length > 200 ||
      draft.ring.some(point => !Array.isArray(point) || point.length !== 2 ||
        !point.every(value => Number.isFinite(value))) || !validPlot(draft.ring.map(project))) return blank;

    const use = Object.hasOwn(uses, draft.use) ? draft.use : blank.use;
    const frontages = Array.isArray(draft.frontages) ? draft.frontages.filter((input, index, inputs) =>
      input && Number.isInteger(input.edge) && !!draft.ring[input.edge] &&
      inputs.findIndex(other => other?.edge === input.edge) === index && typeof input.width === 'string' &&
      (input.choice === 'manual' || input.choice === 'auto' || Number.isInteger(input.choice)),
    ) : [];
    const maximum = Math.floor(zoning.heightScope / uses[use].floorHeight);
    const storeys = draft.storeys;
    return { ring: draft.ring, frontages: frontages.length ? frontages : blank.frontages, use,
      storeys: typeof storeys === 'number' && Number.isInteger(storeys) && storeys >= (use === 'mixed' ? 2 : 1) && storeys <= maximum ? storeys : undefined };
  } catch {
    return blank;
  }
}

export function saveStudy(draft: StudyDraft) {
  try {
    if (draft.ring.length) localStorage.setItem(storageKey, JSON.stringify(draft));
    else localStorage.removeItem(storageKey);
  } catch {
    // An unavailable browser store should still allow an in-memory study.
  }
}
