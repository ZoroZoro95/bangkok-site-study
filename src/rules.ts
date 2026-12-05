export const sources = {
  plan: 'https://infocenter.oic.go.th/FILEWEB/CABINFOCENTER9/DRAWER039/GENERAL/DATA0002/00002868.PDF#page=49',
  map: 'https://webportal.bangkok.go.th/public/user_files_editor/354/DISTRICT_CPD/2556/1004.pdf',
  ordinance: 'https://infocenter.oic.go.th/FILEWEB/CABINFOCENTER9/DRAWER059/GENERAL/DATA0000/00000109.PDF#page=14',
  national: 'https://webportal.bangkok.go.th/bco/page/main/6481/FAQ',
} as const;

export const zoning = {
  code: 'พ.5-6',
  far: 10,
  osr: 0.03,
  permeableShare: 0.5,
  heightScope: 15,
  floorAreaScope: 1000,
};

export const uses = {
  residential: { label: 'Low-rise apartments', floorHeight: 3, openLot: 0.30, openLargestFloor: 0.30 },
  office: { label: 'Small office', floorHeight: 3.6, openLot: 0.10, openLargestFloor: 0.10 },
  retail: { label: 'Small retail', floorHeight: 4, openLot: 0.10, openLargestFloor: 0.10 },
  mixed: { label: 'Apartments over retail', floorHeight: 3.5, openLot: 0.30, openLargestFloor: 0.30 },
} as const;
export type Use = keyof typeof uses;

export function frontageSetback(width: number, use: Use, floors: number, height: number) {
  const baseline = width < 6 ? 3 - width / 2 : 0;
  // Apply the full frontage schedule once either two storeys or 8 m is exceeded.
  // For residential this conservatively skips the low-rise relief in BMA §50.
  if (use === 'residential' && floors <= 2 && height <= 8) return baseline;
  return Math.max(baseline, width < 10 ? 6 - width / 2 : width <= 20 ? width / 10 : 2);
}

export function sideSetback(floors: number, height: number) {
  // Model windowed façades on all private edges. At these study heights,
  // the windowed-wall requirement also covers the 1 m general clearance.
  return floors > 2 || height > 9 ? 3 : 2;
}

export function openRequirement(lot: number, gfa: number, largestFloor: number, use: Use) {
  const config = uses[use];
  return Math.max(lot * config.openLot, gfa * zoning.osr, largestFloor * config.openLargestFloor);
}
