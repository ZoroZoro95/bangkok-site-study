# Bangkok Site Study

A 3D feasibility tool for a study area in Si Lom, Bang Rak, under Bangkok's พ.5-6 commercial zoning. Draw a plot and enter its public-road frontage and building use to see the applicable rules, buildable envelope, and two concept designs when they fit. Each design has its own rule checklist and floor-by-floor areas.

[Open the live demo](https://bangkok-site-study.connectwithsid95.chatgpt.site/)

## Try the live demo

Open **Guide** in the header for a short, captioned walkthrough of the main controls.

1. Use the **Polygon** tool to draw a test plot beside Decho Road. Click the first corner again to close it. Leave the street surface outside the outline.
2. Select the **Plot edge that faces the road**. The edge turns orange. Under **Road along this edge**, choose the mapped road or use a manual width. Try **12 m** as a scenario width and select **Low-rise apartments**. Use a surveyed right-of-way width for a real site study.
3. Compare **Envelope**, **Street Slab**, and **Stepped Block**. Open **Applicable rules** and each design's **Concept checks**. Use **Storeys visible on map** to inspect the upper-floor step. Change the road width or building type to recalculate on the same drawing.

The other supported uses are small offices, small retail, and apartments over ground-floor retail.

For a corner plot, use **Add another road** and set the edge, road and width for each frontage. The model intersects the setbacks and height planes for all selected roads. The concept checklist calls for review of the governing road and any junction cutback. Use **Target storeys** to test a specific count. The drawing, road settings and building type are saved in the current browser.

Under **Survey boundaries**, you can import a WGS84 GeoJSON parcel polygon or a FeatureCollection with a parcel and public road polygons whose `kind` is `right-of-way`. The overlays help you review road overlap and stay in the current browser with the drawing. **Use surveyed parcel outline** replaces the drawing when the imported parcel is a supported simple polygon in the study window.

## Run locally

Requires Node.js 22.12+ and npm. The app runs entirely in the browser.

```sh
npm ci
npm run dev
```

```sh
npm test
npm run build
npm run preview
```

Serve `dist/` on any static host. The tests cover a hand-calculated rectangle, irregular and disconnected buildable areas, invalid outlines, road-width thresholds, the road picker, and hold-to-orbit controls.

## How it works

React and TypeScript manage the inputs and results. MapLibre renders the map and 3D geometry, and Terra Draw handles drawing and editing. Proj4 converts plot coordinates to UTM 47N metres. JSTS subtracts clearance around private edges and clips the rest against the road setback and height plane.

The envelope uses conservative 0.75 m height bands. The engine checks each proposed floor plate against the setbacks and height plane, then sums the plates to get gross floor area. FAR and open space act as area budgets when the engine searches for designs. Equal envelope bands are combined to reduce rendering work.

The bundled map includes real streets, road names, and building footprints from a clipped Si Lom snapshot of the 22 November 2026 OpenFreeMap OpenMapTiles vector tile (`z14/12767/7561`). The data is derived from OpenStreetMap and distributed under the [ODbL](https://www.openstreetmap.org/copyright). Map rendering uses the bundled files.

## Rules and calculation

| Check | Basis |
| --- | --- |
| Use, base FAR 10:1, OSR 3% of GFA, and planting on at least half the open space | Bangkok Comprehensive Plan B.E. 2556 §22 (พ.5). Each massing includes a mapped planting reservation for subsequent landscape and access design. |
| Pointwise height plane | Bangkok Building Control Ordinance B.E. 2544 §49 and Ministerial Regulation No. 55 §44. The model assumes the selected plot edge represents the near boundary of a straight public road. |
| Public-road setbacks | BMA ordinance §50 and Ministerial Regulation No. 55 §41. The model applies the standard schedule conservatively to apartments exceeding two storeys or 8 m. |
| Open lot area | BMA ordinance §52 and Ministerial Regulation No. 55 §33. The engine takes the largest applicable requirement using lot area, total GFA, and largest-floor area as separate denominators. |
| Street-facing façade and private edges | BMA ordinance §§53–55. The model assumes windowed façades and applies the relevant clearance conservatively to the whole mass. |

[Bangkok plan and legal instrument](https://infocenter.oic.go.th/FILEWEB/CABINFOCENTER9/DRAWER039/GENERAL/DATA0002/00002868.PDF#page=49) · [Bang Rak zoning map](https://webportal.bangkok.go.th/public/user_files_editor/354/DISTRICT_CPD/2556/1004.pdf) · [BMA Building Control Ordinance](https://infocenter.oic.go.th/FILEWEB/CABINFOCENTER9/DRAWER059/GENERAL/DATA0000/00000109.PDF#page=14) · [BMA building control FAQ](https://webportal.bangkok.go.th/bco/page/main/6481/FAQ)

## Study limits

- Straight public frontages and level ground at road elevation. Multiple road planes are applied together as a conservative scenario. Verify the governing road, junction cutbacks and any unusually wide-road exceptions against the survey and ordinance.
- One above-ground building up to 15 m and 1,000 m². These are model limits. FAR bonuses, high-rise controls, fire access, parking, easements, title boundaries, and site-specific overlays are outside this calculation.
- The supported map window is a small study region and uses the พ.5-6 assumptions. Official parcel-level zoning confirmation is necessary for new sites.
- Retail and mixed-use concepts flag the rear walkway under BMA §52(7) for design verification. The mixed-use model places retail on the ground floor and housing above.
- The two concepts use a deterministic placement search over buildable geometry. For tight or disconnected envelopes, the search can adapt a footprint to an individual buildable area. Concept footprints need at least 4 m in both directions. Results explain why the search found fewer than two distinct designs.
- Context building heights may be estimates. The envelope is a conservative stepped representation, and FAR and open space remain separate budgets.

The road-overlap check uses mapped centerlines for main and local streets. The frontage picker also shows mapped service lanes and paths. Choose a road using the list or the map. A closer lane or path requires an explicit choice before the app draws a corridor. Verify public access and the right-of-way width for the selected road. The estimated corridor follows connected mapped pieces along the frontage and flags overlaps while keeping the plot editable. Manual width runs the feasibility model without a mapped corridor.
