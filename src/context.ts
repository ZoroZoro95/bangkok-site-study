import type { StyleSpecification } from 'maplibre-gl';

export const contextStyle: StyleSpecification = {
  version: 8,
  sources: {
    silom: {
      type: 'geojson',
      data: new URL(`${import.meta.env.BASE_URL}silom-context.geojson`, document.baseURI).href,
      attribution: '<a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">OpenMapTiles</a> · © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    },
  },
  layers: [
    { id: 'ground', type: 'background', paint: { 'background-color': '#e9ece4' } },
    { id: 'landcover', source: 'silom', type: 'fill',
      filter: ['==', ['get', 'kind'], 'landcover'], paint: { 'fill-color': '#cedac1', 'fill-opacity': 0.6 } },
    { id: 'water', source: 'silom', type: 'fill',
      filter: ['==', ['get', 'kind'], 'water'], paint: { 'fill-color': '#a9c9ce' } },
    { id: 'road-edges', source: 'silom', type: 'line',
      filter: ['==', ['get', 'kind'], 'transportation'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#c8c5b4', 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1.5, 18, ['match', ['get', 'class'], ['primary', 'secondary'], 15, ['tertiary', 'minor'], 9, 4], 20, 20] } },
    { id: 'road-surfaces', source: 'silom', type: 'line',
      filter: ['==', ['get', 'kind'], 'transportation'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['match', ['get', 'class'], ['primary', 'secondary'], '#fdf1cf', '#faf9f2'], 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.8, 18, ['match', ['get', 'class'], ['primary', 'secondary'], 13, ['tertiary', 'minor'], 7, 2.5], 20, 17] } },
    { id: 'city-footprints', source: 'silom', type: 'fill',
      filter: ['==', ['get', 'kind'], 'building'],
      paint: { 'fill-color': '#aeb6af', 'fill-opacity': 0.42 } },
    { id: 'city-buildings', source: 'silom', type: 'fill-extrusion',
      filter: ['==', ['get', 'kind'], 'building'],
      paint: { 'fill-extrusion-color': '#aeb6af', 'fill-extrusion-opacity': 0.65,
        'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-base': ['get', 'base'] } },
  ],
};

