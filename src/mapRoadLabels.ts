import { Marker, type Map as MapLibreMap } from 'maplibre-gl';
import roadLabels from './road-labels.json';

export function addRoadLabels(map: MapLibreMap) {
  const canvas = map.getCanvas();
  const labels = roadLabels.map(road => {
    const element = document.createElement('span');
    element.className = 'road-label';
    element.textContent = road.name;
    element.hidden = true;
    const positions = road.positions as [number, number][];
    const marker = new Marker({ element, anchor: 'center' }).setLngLat(positions[0]).addTo(map);
    element.setAttribute('role', 'presentation');
    element.removeAttribute('aria-label');
    return { ...road, element, positions, marker, width: Math.max(48, road.name.length * 6.5 + 12) };
  });

  function update() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const zoom = map.getZoom();
    const occupied: { x: number; y: number; half: number }[] = [];
    for (const label of labels) {
      const half = label.width / 2;
      const zoomFloor = label.priority <= 4 ? 15.5 : label.priority === 5 ? 17 : 17.7;
      let best: { position: [number, number]; x: number; y: number; distance: number } | undefined;
      if (zoom >= zoomFloor) {
        for (const position of label.positions) {
          const { x, y } = map.project(position);
          if (x - half < 4 || x + half > width - 4 || y < 22 || y > height - 26) continue;
          if (occupied.some(other => Math.abs(other.y - y) < 23 && Math.abs(other.x - x) < other.half + half)) continue;
          const distance = Math.hypot(x - width / 2, y - height / 2);
          if (!best || distance < best.distance) best = { position, x, y, distance };
        }
      }
      label.element.hidden = !best;
      if (best) {
        const current = label.marker.getLngLat();
        if (current.lng !== best.position[0] || current.lat !== best.position[1]) label.marker.setLngLat(best.position);
        occupied.push({ x: best.x, y: best.y, half });
      }
    }
  }

  map.on('move', update);
  map.on('resize', update);
  update();
  return () => {
    map.off('move', update);
    map.off('resize', update);
    labels.forEach(label => label.marker.remove());
  };
}
