import type { Point } from './geometry';

export const siteCenter: Point = [100.52542, 13.72579];

export function inStudyArea(ring: Point[]) {
  // This deliberately small map window is a study area, not a digitized legal boundary.
  return ring.every(([lng, lat]) => lng >= 100.5221 && lng <= 100.5314 && lat >= 13.7219 && lat <= 13.7301);
}
