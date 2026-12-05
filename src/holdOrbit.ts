import type { Map as MapLibreMap } from 'maplibre-gl';

const holdDelay = 260;
const moveTolerance = 6;

export function enableHoldOrbit(map: MapLibreMap, canOrbit: () => boolean) {
  const canvas = map.getCanvas();
  let start: { x: number; y: number; heading: number; pitch: number } | undefined;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let orbiting = false;

  function stop() {
    clearTimeout(holdTimer);
    start = undefined;
    if (orbiting) {
      orbiting = false;
      map.dragPan.enable();
      canvas.classList.remove('orbit-dragging');
    }
  }

  function startHold(event: PointerEvent) {
    if (event.pointerType === 'touch' || event.button !== 0 || event.ctrlKey || event.shiftKey || !canOrbit()) return;
    stop();
    start = { x: event.clientX, y: event.clientY, heading: map.getBearing(), pitch: map.getPitch() };
    holdTimer = setTimeout(() => {
      if (!start || !canOrbit() || !map.dragPan.isEnabled()) return;
      orbiting = true;
      map.stop();
      map.dragPan.disable();
      canvas.classList.add('orbit-dragging');
    }, holdDelay);
  }

  function move(event: PointerEvent) {
    if (!start || event.pointerType === 'touch') return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (orbiting) {
      if (!(event.buttons & 1)) {
        stop();
        return;
      }
      map.jumpTo({ bearing: start.heading + dx * 0.55, pitch: start.pitch - dy * 0.55 });
    } else if (Math.hypot(dx, dy) > moveTolerance) {
      stop();
    }
  }

  canvas.addEventListener('pointerdown', startHold);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
  window.addEventListener('blur', stop);
  return () => {
    stop();
    canvas.removeEventListener('pointerdown', startHold);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
    window.removeEventListener('blur', stop);
  };
}
