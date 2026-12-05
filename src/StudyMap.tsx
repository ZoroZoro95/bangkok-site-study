import { useEffect, useMemo, useRef, useState } from 'react';
import maplibre, { type GeoJSONSource, type Map as MapLibreMap } from 'maplibre-gl';
import { MaplibreTerradrawControl } from '@watergis/maplibre-gl-terradraw';
import { TerraDrawPolygonMode, ValidateNotSelfIntersecting, type TerraDraw } from 'terra-draw';
import type { Feature, FeatureCollection, Geometry, Polygon } from 'geojson';
import { polygon, streetFacingBearing, toMap, unproject, type Point, type Surface } from './geometry';
import { enableHoldOrbit } from './holdOrbit';
import { addRoadLabels } from './mapRoadLabels';
import { contextStyle } from './context';
import { siteCenter } from './site';
import type { RoadOverlap } from './roadOverlap';
import type { Band } from './study';
import type { Survey } from './survey';

const maxTilt = 82;
const empty: FeatureCollection = { type: 'FeatureCollection', features: [] };

interface Props {
  ring: Point[];
  frontage: number;
  frontageEdges: ReadonlySet<number>;
  bands: Band[];
  isEnvelope: boolean;
  planting: Surface | null;
  roadChecks: RoadOverlap[];
  activeRoadIndex: number;
  survey: Survey | null;
  surveyOverlap: Surface | null;
  replacementPlot: Point[] | null;
  pickingRoad: boolean;
  onRoadChoice: (road: number) => void;
  onCancelRoadChoice: () => void;
  onDrawingConflict: (blocked: boolean) => void;
  onPlot: (ring: Point[], replaced?: boolean) => void;
  onReplacement: (ring: Point[] | null) => void;
  onFrontage: (edge: number) => void;
}

function setData(map: MapLibreMap, id: string, features: Feature[]) {
  map.getSource<GeoJSONSource>(id)?.setData({ type: 'FeatureCollection', features });
}

function addPlot(draw: TerraDraw, ring: Point[]) {
  const [result] = draw.addFeatures([{ type: 'Feature', geometry: polygon(ring), properties: { mode: 'polygon' } }]);
  return result?.valid ? result.id : undefined;
}

function keepPlot(draw: TerraDraw, id: string | number) {
  const others = draw.getSnapshot().flatMap(feature => feature.id !== undefined && feature.id !== id &&
    feature.properties.mode === 'polygon' ? [feature.id] : []);
  if (others.length) draw.removeFeatures(others);
}

export default function StudyMap(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const viewMenu = useRef<HTMLDetailsElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const controlRef = useRef<MaplibreTerradrawControl | null>(null);
  const activePlotId = useRef<string | number | undefined>(undefined);
  const latest = useRef(props);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [heading, setHeading] = useState(0);
  const [tilt, setTilt] = useState(0);
  const [nearby3D, setNearby3D] = useState(true);
  const streetHeading = useMemo(() => streetFacingBearing(props.ring, props.frontage), [props.ring, props.frontage]);
  latest.current = props;

  useEffect(() => {
    if (!container.current) return;
    let map: MapLibreMap;
    try {
      map = new maplibre.Map({
        container: container.current,
        style: contextStyle,
        center: siteCenter, zoom: 17.8, pitch: 0, bearing: 0, maxPitch: maxTilt,
        maxBounds: [[100.514, 13.713], [100.54, 13.741]],
      });
    } catch {
      setError('The map requires WebGL. Enable hardware acceleration or open the app in another browser.');
      return;
    }
    mapRef.current = map;
    map.on('rotate', () => setHeading((Math.round(map.getBearing()) + 360) % 360));
    map.on('pitch', () => setTilt(Math.round(map.getPitch())));
    map.addControl(new maplibre.NavigationControl({ visualizePitch: true }), 'top-right');
    let crossingRejected = false;
    function setDrawingConflict(blocked: boolean) {
      if (blocked === crossingRejected) return;
      crossingRejected = blocked;
      latest.current.onDrawingConflict(blocked);
    }
    const drawControl = new MaplibreTerradrawControl({
      modes: ['render', 'polygon', 'select', 'delete-selection'],
      open: true, showDeleteConfirmation: false,
      modeOptions: {
        polygon: new TerraDrawPolygonMode({
          editable: true,
          pointerDistance: 12,
          validation(feature, { updateType }) {
            if (updateType !== 'commit' && updateType !== 'finish') return { valid: true };
            const result = ValidateNotSelfIntersecting(feature);
            if (!result.valid) setDrawingConflict(true);
            if (updateType === 'finish' && crossingRejected) {
              return { valid: false, reason: 'Replace the rejected corner before closing the plot.' };
            }
            if (result.valid && updateType === 'commit') setDrawingConflict(false);
            return result;
          },
        }),
      },
    });
    controlRef.current = drawControl;
    const stopHoldOrbit = enableHoldOrbit(map, () => {
      const mode = drawControl.getTerraDrawInstance()?.getMode();
      return mode === 'render' || mode === 'static';
    });
    let animation = 0;

    let removeRoadLabels: (() => void) | undefined;

    // Terra Draw can add new outline layers after a polygon is first drawn.
    // Keep the selected road edge above those layers in every drawing mode.
    function raiseFrontage() {
      const layers = map.getStyle()?.layers;
      if (map.getLayer('frontage-line') && layers?.at(-1)?.id !== 'frontage-line') {
        map.moveLayer('road-review-fill');
        map.moveLayer('road-review-outline');
        map.moveLayer('road-choice-line');
        map.moveLayer('frontage-line');
      }
    }

    map.on('load', () => {
      removeRoadLabels = addRoadLabels(map);
      map.addSource('survey-boundaries', { type: 'geojson', data: empty });
      map.addLayer({ id: 'survey-fill', source: 'survey-boundaries', type: 'fill',
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['get', 'opacity'] } });
      map.addLayer({ id: 'survey-outline', source: 'survey-boundaries', type: 'line',
        paint: { 'line-color': ['get', 'color'], 'line-width': 2.5 } });
      map.addSource('study-planting', { type: 'geojson', data: empty });
      map.addLayer({
        id: 'study-planting', source: 'study-planting', type: 'fill',
        paint: { 'fill-color': '#79ac4a', 'fill-opacity': 0.55 },
      });
      map.addSource('study-mass', { type: 'geojson', data: empty });
      map.addLayer({
        id: 'study-mass', source: 'study-mass', type: 'fill-extrusion',
        paint: {
          'fill-extrusion-base': ['get', 'base'],
          'fill-extrusion-height': ['get', 'top'],
          'fill-extrusion-color': ['get', 'color'],
          'fill-extrusion-opacity': 0.88,
        },
      });
      map.addSource('road-review', { type: 'geojson', data: empty });
      map.addLayer({
        id: 'road-review-fill', source: 'road-review', type: 'fill',
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['get', 'opacity'] },
      });
      map.addLayer({
        id: 'road-review-outline', source: 'road-review', type: 'line',
        paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-dasharray': [2, 1] },
      });
      map.addSource('road-choices', { type: 'geojson', data: empty });
      map.addLayer({
        id: 'road-choice-line', source: 'road-choices', type: 'line', layout: { 'line-cap': 'round' },
        paint: { 'line-color': '#7250a3', 'line-width': ['case', ['get', 'selected'], 5, 4] },
      });
      map.addSource('study-edges', { type: 'geojson', data: empty });
      map.addLayer({
        id: 'all-edges', source: 'study-edges', type: 'line',
        paint: { 'line-color': '#075b57', 'line-width': 2, 'line-dasharray': [3, 1] },
      });
      map.addLayer({
        id: 'frontage-line', source: 'study-edges', type: 'line',
        filter: ['==', ['get', 'front'], true],
        paint: { 'line-color': '#d85b2d', 'line-width': ['case', ['get', 'active'], 6, 4] },
      });
      map.addLayer({ id: 'edge-target', source: 'study-edges', type: 'line', paint: { 'line-width': 12, 'line-opacity': 0 } });
      map.addControl(drawControl, 'top-left');
      raiseFrontage();
      map.on('styledata', raiseFrontage);
      const draw = drawControl.getTerraDrawInstance();
      drawControl.on('mode-changed', () => {
        const mode = draw?.getMode();
        if (mode !== 'polygon') setDrawingConflict(false);
        if (mode === 'polygon' || mode === 'select') latest.current.onCancelRoadChoice();
      });
      if (draw && latest.current.ring.length) {
        drawControl.resetActiveMode();
        activePlotId.current = addPlot(draw, latest.current.ring);
      }
      const sync = (replaced = false) => {
        const polygons = draw?.getSnapshot().filter(feature =>
          feature.geometry.type === 'Polygon' && feature.properties.mode === 'polygon',
        ) ?? [];
        if (crossingRejected && !polygons.some(feature => feature.properties.currentlyDrawing)) setDrawingConflict(false);
        const finished = polygons.filter(feature => !feature.properties.currentlyDrawing);
        const feature = finished.find(item => item.id === activePlotId.current) ?? finished.at(-1);
        const shape = feature?.geometry as Polygon | undefined;
        latest.current.onPlot(shape?.coordinates[0].slice(0, -1).map(([lng, lat]) => [lng, lat]) ?? [], replaced);
      };
      draw?.on('change', () => {
        cancelAnimationFrame(animation);
        animation = requestAnimationFrame(() => sync());
      });
      draw?.on('finish', (id) => {
        if (draw.getSnapshot().some(feature => feature.id === id && feature.geometry.type === 'Polygon' && feature.properties.mode === 'polygon')) {
          const replaced = id !== activePlotId.current;
          activePlotId.current = id;
          keepPlot(draw, id);
          sync(replaced);
        }
      });
      map.on('click', 'edge-target', event => {
        if (latest.current.pickingRoad || draw?.getMode() === 'polygon') return;
        const index = event.features?.[0]?.properties?.index;
        if (typeof index === 'number') latest.current.onFrontage(index);
      });
      map.on('click', event => {
        if (!latest.current.pickingRoad) return;
        let closest: number | undefined;
        let bestDistance = 9;
        for (const option of latest.current.roadChecks[latest.current.activeRoadIndex]?.options ?? []) {
          const line = option.line.map(point => map.project(unproject(point)));
          for (let i = 1; i < line.length; i++) {
            const a = line[i - 1], b = line[i];
            const dx = b.x - a.x, dy = b.y - a.y;
            const lengthSquared = dx * dx + dy * dy;
            if (!lengthSquared) continue;
            const fraction = Math.max(0, Math.min(1, ((event.point.x - a.x) * dx + (event.point.y - a.y) * dy) / lengthSquared));
            const distance = Math.hypot(event.point.x - a.x - fraction * dx, event.point.y - a.y - fraction * dy);
            if (distance < bestDistance) {
              closest = option.id;
              bestDistance = distance;
            }
          }
        }
        if (closest !== undefined) latest.current.onRoadChoice(closest);
      });
      setReady(true);
    });
    map.on('error', event => {
      setError(event.error?.message || 'The local map data could not be loaded.');
    });
    return () => {
      cancelAnimationFrame(animation);
      stopHoldOrbit();
      removeRoadLabels?.();
      map.off('styledata', raiseFrontage);
      map.remove();
      mapRef.current = null;
      controlRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready || !props.replacementPlot) return;
    controlRef.current?.resetActiveMode();
    const draw = controlRef.current?.getTerraDrawInstance();
    const id = draw && addPlot(draw, props.replacementPlot);
    if (!draw || id === undefined) {
      latest.current.onReplacement(null);
      return;
    }
    activePlotId.current = id;
    keepPlot(draw, id);
    latest.current.onReplacement(props.replacementPlot);
  }, [ready, props.replacementPlot]);

  useEffect(() => {
    if (!mapRef.current || !ready) return;
    const features: Feature[] = (props.survey?.roads ?? []).map(geometry => ({
      type: 'Feature', geometry, properties: { color: '#416ca7', opacity: 0.18 },
    }));
    if (props.survey?.parcel) features.push({
      type: 'Feature', geometry: props.survey.parcel, properties: { color: '#416ca7', opacity: 0.06 },
    });
    if (props.surveyOverlap) features.push({
      type: 'Feature', geometry: toMap(props.surveyOverlap), properties: { color: '#b9342b', opacity: 0.62 },
    });
    setData(mapRef.current, 'survey-boundaries', features);
  }, [ready, props.survey, props.surveyOverlap]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    setData(map, 'study-edges', props.ring.map((point, index): Feature => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [point, props.ring[(index + 1) % props.ring.length]] },
      properties: { index, front: props.frontageEdges.has(index), active: index === props.frontage },
    })));
    const roadFeatures: Feature[] = [];
    for (const check of props.roadChecks) {
      if (check.corridor) roadFeatures.push({
        type: 'Feature', geometry: toMap(check.corridor), properties: { color: '#aa690d', opacity: 0.2 },
      });
      if (check.overlap && (check.area >= 2 || check.crosses)) roadFeatures.push({
        type: 'Feature', geometry: toMap(check.overlap), properties: { color: '#b9342b', opacity: 0.6 },
      });
    }
    setData(map, 'road-review', roadFeatures);
    setData(map, 'road-choices', props.roadChecks.flatMap((check, index) => {
      const selected = check.selected;
      const options = props.pickingRoad && index === props.activeRoadIndex ? check.options : selected ? [selected] : [];
      return options.map((option): Feature => ({
        type: 'Feature', geometry: { type: 'LineString', coordinates: option.line.map(unproject) },
        properties: { selected: option.id === selected?.id },
      }));
    }));
    setData(map, 'study-planting', props.planting ? [{
      type: 'Feature', geometry: toMap(props.planting), properties: {},
    }] : []);
    setData(map, 'study-mass', props.bands.map((band, index): Feature<Geometry> => ({
      type: 'Feature', geometry: toMap(band.shape),
      properties: {
        base: band.base,
        top: band.top - (props.isEnvelope ? 0 : 0.07),
        color: props.isEnvelope ? '#477f93' : index % 2 === 0 ? '#086c61' : '#219b85',
      },
    })));
  }, [ready, props.ring, props.frontage, props.frontageEdges, props.bands, props.isEnvelope, props.planting, props.roadChecks, props.activeRoadIndex, props.pickingRoad]);

  useEffect(() => {
    if (props.pickingRoad) controlRef.current?.resetActiveMode();
  }, [props.pickingRoad]);

  useEffect(() => {
    if (ready) mapRef.current?.setLayoutProperty('city-buildings', 'visibility', nearby3D ? 'visible' : 'none');
  }, [ready, nearby3D]);

  function frontView() {
    const map = mapRef.current;
    if (!map || streetHeading === undefined) return;
    const bounds = new maplibre.LngLatBounds();
    props.ring.forEach(point => bounds.extend(point));
    map.easeTo({ center: bounds.getCenter(), pitch: maxTilt, bearing: streetHeading, duration: 650 });
  }

  function selectView(view: 'plan' | 'front' | '3d') {
    if (view === 'front') frontView();
    if (view === 'plan') mapRef.current?.easeTo({ pitch: 0, bearing: 0 });
    if (view === '3d') {
      mapRef.current?.easeTo({ pitch: 52, bearing: -21 });
    }
    if (viewMenu.current) {
      viewMenu.current.open = false;
      viewMenu.current.querySelector('summary')?.focus();
    }
  }

  return <div className="map-shell">
    <div ref={container} className="map" aria-label="Interactive Bangkok site map" />
    {!ready && <div className="map-message" role="status">{error || 'Loading Bangkok map…'}</div>}
    {ready && <div className="map-tools" role="group" aria-label="Map display">
      <button type="button" className="context-toggle" aria-pressed={nearby3D}
        onClick={() => setNearby3D(show => !show)}>3D Buildings</button>
      <details className="map-orbit" ref={viewMenu}>
        <summary>View</summary>
        <div className="orbit-panel">
          <div className="camera-presets" role="group" aria-label="Camera presets">
            <button type="button" onClick={() => selectView('plan')}>Plan</button>
            <button type="button" onClick={() => selectView('front')} disabled={streetHeading === undefined}
              title="Look toward the site from the selected road edge">Front</button>
            <button type="button" onClick={() => selectView('3d')}>3D</button>
          </div>
          <label>Rotate <output>{heading}°</output>
            <input type="range" aria-label="Rotate map" min="0" max="359" value={heading}
              onChange={event => mapRef.current?.setBearing(Number(event.target.value))} />
          </label>
          <label>Tilt <output>{tilt}°</output>
            <input type="range" aria-label="Tilt map" min="0" max={maxTilt} value={tilt}
              onChange={event => mapRef.current?.setPitch(Number(event.target.value))} />
          </label>
          <p>Hold the map briefly, then drag to rotate or tilt. On a touchscreen, twist with two fingers.</p>
        </div>
      </details>
    </div>}
  </div>;
}
