import { useCallback, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@watergis/maplibre-gl-terradraw/dist/maplibre-gl-terradraw.css';
import './style.css';
import Guide from './Guide';
import StudyMap from './StudyMap';
import { checkRoadOverlap, type RoadChoice, type RoadOption } from './roadOverlap';
import { type Point } from './geometry';
import { inStudyArea } from './site';
import { sources, uses, zoning, type Use } from './rules';
import { analyzePlot, type Band } from './study';

const noBands: Band[] = [];
const meters = (value: number, digits = 0) => value.toLocaleString('en', { maximumFractionDigits: digits });
const roadKinds = { road: 'Mapped road', service: 'Service lane', path: 'Mapped path' };
const roadLabel = (option: RoadOption) => `${roadKinds[option.kind]} · ${meters(option.gap, 1)} m from edge`;

function App() {
  const [ring, setRing] = useState<Point[]>([]);
  const [frontage, setFrontage] = useState(0);
  const [width, setWidth] = useState('');
  const [roadChoice, setRoadChoice] = useState<RoadChoice>('auto');
  const [pickingRoad, setPickingRoad] = useState(false);
  const [reviewedRoad, setReviewedRoad] = useState('');
  const [drawingConflict, setDrawingConflict] = useState(false);
  const [use, setUse] = useState<Use>('residential');
  const floorHeight = uses[use].floorHeight;
  const maxStoreys = Math.floor(zoning.heightScope / floorHeight);
  const [view, setView] = useState('wide');
  const [shownStoreys, setShownStoreys] = useState<number | 'all'>('all');
  const [highlight, setHighlight] = useState<'all' | 'ground' | 'height'>('all');

  const updatePlot = useCallback((next: Point[]) => setRing(previous =>
    JSON.stringify(next) === JSON.stringify(previous) ? previous : next,
  ), []);
  function changeFrontage(edge: number) {
    if (edge === frontage) return;
    setFrontage(edge);
    setRoadChoice('auto');
    setPickingRoad(false);
  }
  function chooseRoad(choice: RoadChoice) {
    setRoadChoice(choice);
    setPickingRoad(false);
  }
  const safeFrontage = frontage < ring.length ? frontage : 0;
  const outside = ring.length > 0 && !inStudyArea(ring);
  const study = useMemo(() => analyzePlot(ring, safeFrontage, Number(width), use), [ring, safeFrontage, width, use]);
  const roadCheck = useMemo(() => outside ? null : checkRoadOverlap(ring, safeFrontage, Number(width), roadChoice),
    [ring, safeFrontage, width, roadChoice, outside]);
  const canPickRoad = Boolean(roadCheck?.options.length);
  const roadNeedsChoice = Boolean(roadCheck && !roadCheck.selected &&
    (typeof roadChoice === 'number' || (roadChoice === 'auto' && canPickRoad)));
  const roadConflict = Boolean(roadCheck && (roadCheck.crosses || roadCheck.area >= 2));
  const reviewKey = roadConflict ? JSON.stringify([ring, safeFrontage, width, roadCheck?.selected?.id]) : '';
  const needsRoadReview = roadConflict && reviewedRoad !== reviewKey;
  const showResults = Boolean(study.limits && !outside && !needsRoadReview && !roadNeedsChoice && !drawingConflict);
  const concepts = showResults ? study.concepts : [];
  const concept = view === 'envelope' ? undefined : concepts.find(candidate => candidate.id === view) ?? concepts[0];
  const checksToVerify = concept?.checks.filter(check => check.status === 'verify') ?? [];
  const bands = !showResults ? noBands : concept?.floors ?? study.limits?.envelope ?? noBands;
  const visibleStoreys = concept && shownStoreys !== 'all' && shownStoreys < concept.floors.length
    ? shownStoreys : 'all';
  const visibleBands = concept
    ? (visibleStoreys === 'all' ? concept.floors : concept.floors.slice(0, visibleStoreys))
    : highlight === 'ground' ? bands.slice(0, 1)
      : highlight === 'height' ? bands.slice(-1) : bands;

  return <>
    <header className="top">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 28 28" fill="none"><path d="M4 10 14 5l10 5-10 5-10-5Zm0 4 10 5 10-5M4 18l10 5 10-5" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg></span>
        <div><h1>Bangkok Site Study</h1><p>Si Lom, Bang Rak</p></div>
      </div>
      <div className="top-actions">
        <Guide />
        <a className="zone" href={sources.map} target="_blank" rel="noreferrer">{zoning.code} · Commercial zoning map</a>
      </div>
    </header>
    <main className="workspace">
      <aside className="inputs" aria-label="Study inputs">
        <h2>Plot &amp; road</h2>
        <p className="hint">Use the polygon tool on the map. Click the plot corners, then click the first point to close the outline.</p>
        <label>Plot edge that faces the road
          <select aria-describedby="frontage-help" value={safeFrontage} disabled={!ring.length} onChange={event => changeFrontage(Number(event.target.value))}>
            {ring.map((_, i) => <option key={i} value={i}>Edge {i + 1}{study.lengths[i] ? ` · ${meters(study.lengths[i], 1)} m` : ''}</option>)}
          </select>
        </label>
        <p className="hint" id="frontage-help">The selected edge is orange on the map.</p>
        {ring.length > 0 && <div className="road-picker">
          <label>Road along this edge
            <select aria-describedby="road-choice-help" value={typeof roadChoice === 'number' ? roadCheck?.selected?.id ?? 'auto' : roadChoice}
              onChange={event => {
                const value = event.target.value;
                chooseRoad(value === 'auto' || value === 'manual' ? value : Number(value));
              }}>
              <option value="auto">{roadChoice === 'auto' && roadCheck?.selected
                ? `Suggested · ${roadLabel(roadCheck.selected)}` : canPickRoad ? 'Choose a nearby road' : 'No nearby road found'}</option>
              {roadCheck?.options.map(option => <option key={option.id} value={option.id}>{roadLabel(option)}</option>)}
              <option value="manual">Use manual road width only</option>
            </select>
          </label>
          {canPickRoad && <button type="button" aria-pressed={pickingRoad} onClick={() => setPickingRoad(value => !value)}>
            {pickingRoad ? 'Cancel map selection' : 'Choose on map'}
          </button>}
          <p className="hint" id="road-choice-help">{pickingRoad && canPickRoad
            ? 'Click a purple line beside the orange plot edge.'
            : roadCheck?.selected?.kind === 'service' || roadCheck?.selected?.kind === 'path'
              ? 'Confirm that this access is a public road before using the feasibility results.'
              : 'Choose the road beside your plot. Map lines show possible frontages.'}</p>
        </div>}
        <label>Public right-of-way width <span className="units">m</span>
          <input aria-describedby="width-help" type="number" placeholder="Enter width" min="2" max="60" step="0.5" value={width} onChange={e => setWidth(e.target.value)} />
        </label>
        <p className="hint" id="width-help">Measure between the two road boundaries, including sidewalks.</p>
        <label>Building type
          <select value={use} onChange={event => {
            setUse(event.target.value as Use);
            setShownStoreys('all');
          }}>
            {Object.entries(uses).map(([value, rule]) => <option value={value} key={value}>
              {rule.label}
            </option>)}
          </select>
        </label>
        <dl className="site-metrics">
          <div><dt>Plot area</dt><dd>{study.area ? `${meters(study.area)} m²` : '—'}</dd></div>
          <div><dt>Perimeter</dt><dd>{study.perimeter ? `${meters(study.perimeter)} m` : '—'}</dd></div>
        </dl>
        <details className="scope">
          <summary>Model limits and assumptions</summary>
          <p>For {uses[use].label.toLowerCase()}, the model generates up to {maxStoreys} above-ground storeys at {floorHeight} m each. It caps total height at {zoning.heightScope} m and floor area at {meters(zoning.floorAreaScope)} m². A concept’s actual storeys appear in its results.</p>
          <p>Supported plot area is 25–30,000 m², with 3–200 vertices and edges at least 0.3 m long.</p>
          <p>The concept search uses footprints at least 4 m wide and 4 m deep.</p>
          <p>One straight public frontage, flat ground at road level, and windowed façades. The map window covers part of พ.5-6; confirm zoning and any overlays at the address.</p>
          <p>Changing the frontage or width runs a scenario on your current plot. The app does not move the mapped road or look up its legal width. Verify the right-of-way and planting layout against survey and access requirements.</p>
        </details>
      </aside>
      <section className="scene" aria-label="Site and massing">
        <StudyMap ring={ring} frontage={safeFrontage} bands={visibleBands}
          isEnvelope={!concept} roadCheck={roadCheck} planting={concept?.planting ?? null}
          pickingRoad={pickingRoad && canPickRoad} onRoadChoice={chooseRoad}
          onCancelRoadChoice={() => setPickingRoad(false)} onDrawingConflict={setDrawingConflict}
          onPlot={updatePlot} onFrontage={changeFrontage} />
        {ring.length > 0 && <div className="map-key">
          <span><i className="key-plot" />Plot</span>
          <span><i className="key-road" />Frontage</span>
          {(roadCheck?.selected || (pickingRoad && canPickRoad)) && <span><i className="key-road-choice" />{pickingRoad ? 'Road choices' : 'Selected road'}</span>}
          {roadCheck?.corridor && <span><i className="key-corridor" />Estimated road corridor</span>}
          {roadConflict && roadCheck?.overlap && <span><i className="key-overlap" />Possible overlap</span>}
          {visibleBands.length > 0 && <span><i className={concept ? 'key-concept' : 'key-envelope'} />{concept?.title ?? 'Buildable envelope'}</span>}
          {concept?.planting && <span><i className="key-planting" />Planting reservation</span>}
        </div>}
      </section>
      <aside className="results" aria-label="Analysis results">
        <h2>Feasibility</h2>
        {drawingConflict && <p className="notice" role="alert">That corner would make the plot cross itself. Click a different corner, or press Esc to start over.</p>}
        {!drawingConflict && (outside || study.issue) && <p className="notice" role="status">{outside ? 'The plot is outside the supported Si Lom study window.' : study.issue}</p>}
        {!drawingConflict && roadNeedsChoice && <p className="notice" role="status">Choose the road for this edge or use the manual width to run the study.</p>}
        {!drawingConflict && roadConflict && <div className="notice road-review" role="status">
          <strong>Review possible road overlap</strong>
          {roadCheck?.crosses && <p>A mapped road centerline crosses the plot.</p>}
          {roadCheck && roadCheck.area >= 2 && <p>About {meters(roadCheck.area, 1)} m² of the plot overlaps the estimated road corridor.</p>}
          <p>{roadCheck?.corridor ? 'The corridor uses the entered width. ' : ''}Check the surveyed road boundary and edit the outline if needed.</p>
          {needsRoadReview && !roadNeedsChoice && study.limits && <button type="button" onClick={() => setReviewedRoad(reviewKey)}>
            Continue with drawn plot
          </button>}
          {!needsRoadReview && <p>The results use your full drawn plot area.</p>}
        </div>}
        {study.limits && showResults && <>
          <div className="views" role="group" aria-label="Compare building designs">
            <button type="button" onClick={() => { setView('envelope'); setHighlight('all'); }} aria-pressed={!concept}>Envelope</button>
            {concepts.map(item => <button type="button" key={item.id} aria-pressed={item.id === concept?.id}
              onClick={() => { setView(item.id); setShownStoreys('all'); }}>
              {item.title}<small>{item.floors.length} {item.floors.length === 1 ? 'storey' : 'storeys'}</small>
            </button>)}
          </div>
          {study.designNote && <p className="notice" role="status">{study.designNote}</p>}
          {concept && <section className="option" aria-label={concept.title}>
            <h3>{concept.title}</h3>
            {checksToVerify.length > 0 && <p className="concept-review">
              <span className="badge verify">Verify</span>
              {checksToVerify.map(check => check.label).join(', ')}
            </p>}
            <p className="hint">{concept.description} The figures below are for this example design.</p>
            <dl className="option-metrics concept-metrics">
              <div><dt>Storeys in this design</dt><dd>{concept.floors.length}</dd></div>
              <div><dt>Total building height</dt><dd>{meters(concept.height, 1)} m</dd><span>{concept.floors.length} × {floorHeight} m per storey</span></div>
              <div><dt>Gross floor area</dt><dd>{meters(concept.gfa)} m²</dd><span>Area of all floors added together</span></div>
            </dl>
            {concept.floors.length > 1 && <label className="layer-control">Storeys visible on map
              <select value={visibleStoreys} onChange={event => setShownStoreys(event.target.value === 'all' ? 'all' : Number(event.target.value))}>
                <option value="all">All {concept.floors.length} storeys</option>
                {concept.floors.slice(0, -1).map((floor, index) => <option key={floor.base} value={index + 1}>
                  {index === 0 ? 'Ground floor only' : `Ground floor through Level ${index + 1}`}
                </option>)}
              </select>
            </label>}
            <details>
              <summary>Floor-by-floor area</summary>
              <ul className="floor-list">
                {concept.floors.map((level, i) => <li key={level.base}><span>Level {i + 1}{use === 'mixed' ? (i === 0 ? ' · Retail' : ' · Apartments') : ''}</span> <b>{meters(concept.floorAreas[i], 1)} m²</b></li>)}
              </ul>
            </details>
            <details className="result-details">
              <summary>Concept checks · {concept.checks.filter(check => check.status === 'pass').length} of {concept.checks.length} pass{checksToVerify.length > 0 && ` · ${checksToVerify.length} to verify`}</summary>
              <ul className="checks">
                {concept.checks.map(check => <li key={check.label}>
                  <div><strong>{check.label}</strong><span className={`badge ${check.status}`}>{check.status === 'verify' ? 'Verify' : check.status === 'pass' ? 'Pass' : 'Fail'}</span></div>
                  <p>{check.actual}</p>
                  <a href={sources[check.source]} target="_blank" rel="noreferrer">{check.clause}</a>
                </li>)}
              </ul>
            </details>
          </section>}
          {!concept && <section className="option" aria-label="Buildable envelope">
            <h3>Buildable envelope</h3>
            <p className="hint">The blue shape shows the space a design can occupy within the modeled setbacks and height limits.</p>
            <dl className="option-metrics">
              <div><dt>Study height cap</dt><dd>{meters(study.limits.height, 1)} m</dd></div>
              <div><dt>Road setback</dt><dd>{meters(study.limits.street, 2)} m</dd></div>
            </dl>
          </section>}
          <details className="rules result-details">
            <summary>Applicable rules</summary>
            <dl className="metrics">
              <div><dt>Zoning floor-area cap</dt><dd>{meters(study.limits.gfa)} <small>m²</small></dd><span>10 × plot area</span></div>
              <div><dt>Lot open space</dt><dd>{meters(study.limits.lotOpen)} <small>m²</small></dd><span>Minimum · {uses[use].openLot * 100}% of lot</span></div>
            </dl>
            <dl>
              <div><dt>Road setback</dt><dd>{meters(study.limits.street, 2)} m at full study height</dd></div>
              <div><dt>Private boundaries</dt><dd>{meters(study.limits.sides)} m at full study height</dd></div>
              <div><dt>Road plane</dt><dd>2 × distance to far road edge</dd></div>
              <div><dt>Open space ratio</dt><dd>≥ 3% of gross floor area</dd></div>
            </dl>
            <p className="hint">Setbacks vary by building height and use. Select Envelope to see its stepped height bands. FAR and open space are area budgets.</p>
          </details>
          {!concept && <details className="result-details">
            <summary>3D display options</summary>
            <label className="layer-control">Show 3D geometry
              <select value={highlight} onChange={event => setHighlight(event.target.value as typeof highlight)}>
                <option value="all">All height bands</option>
                <option value="ground">Ground band and boundary clearances</option>
                <option value="height">Highest band and height constraint</option>
              </select>
            </label>
          </details>}
        </>}
      </aside>
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<App />);
