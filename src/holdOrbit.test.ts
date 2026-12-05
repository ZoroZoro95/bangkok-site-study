import type { Map as MapLibreMap } from 'maplibre-gl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { enableHoldOrbit } from './holdOrbit';

function pointer(target: EventTarget, type: string, x = 0, y = 0) {
  target.dispatchEvent(Object.assign(new Event(type), {
    pointerType: 'mouse', button: 0, buttons: 1, clientX: x, clientY: y,
  }));
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('press-and-hold map orbit', () => {
  it('rotates after a hold, preserves immediate panning and skips edit mode', () => {
    vi.useFakeTimers();
    const browser = new EventTarget();
    vi.stubGlobal('window', browser);
    const canvas = Object.assign(new EventTarget(), { classList: { add: vi.fn(), remove: vi.fn() } });
    const map = {
      getCanvas: () => canvas,
      getBearing: () => 0,
      getPitch: () => 40,
      stop: vi.fn(),
      jumpTo: vi.fn(),
      dragPan: { isEnabled: () => true, disable: vi.fn(), enable: vi.fn() },
    };
    let editing = false;
    const cleanup = enableHoldOrbit(map as unknown as MapLibreMap, () => !editing);
    pointer(canvas, 'pointerdown');
    pointer(browser, 'pointermove', 20);
    vi.advanceTimersByTime(300);
    expect(map.dragPan.disable).not.toHaveBeenCalled();
    expect(map.jumpTo).not.toHaveBeenCalled();

    pointer(canvas, 'pointerdown');
    vi.advanceTimersByTime(300);
    pointer(browser, 'pointermove', 20, -20);
    expect(map.jumpTo).toHaveBeenCalledWith({ bearing: 11, pitch: 51 });
    pointer(browser, 'pointerup');
    expect(map.dragPan.enable).toHaveBeenCalledOnce();

    editing = true;
    pointer(canvas, 'pointerdown');
    vi.advanceTimersByTime(300);
    expect(map.dragPan.disable).toHaveBeenCalledOnce();
    cleanup();
  });
});
