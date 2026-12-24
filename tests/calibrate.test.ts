// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const release = vi.fn();
vi.mock('../src/walk/sensors', () => ({ requestMotion: async () => 'granted', keepScreenOn: async () => release }));

import { parseSave } from '../src/platform/storage';
import { Screens, type ScreenActions } from '../src/ui/screens';
import { Calibration, type CalibrationEnd } from '../src/walk/calibrate';

let hidden = false;
Object.defineProperty(document, 'hidden', { get: () => hidden });

afterEach(() => {
  hidden = false;
  release.mockClear();
});

/** `seconds` of walking at 120 steps a minute, sampled at 50 Hz, starting at `from` seconds. */
function walk(from: number, seconds: number): void {
  for (let i = 0; i < seconds * 50; i++) {
    const t = from + i / 50;
    const e = new Event('devicemotion');
    Object.defineProperty(e, 'timeStamp', { value: t * 1000 });
    Object.assign(e, { accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 + 3 * Math.sin(2 * Math.PI * 2 * t) } });
    window.dispatchEvent(e);
  }
}

describe('measuring the pace', () => {
  it('reports the pace once, then lets the screen sleep', async () => {
    const ends: CalibrationEnd[] = [];
    await new Calibration(() => {}, (end) => ends.push(end)).start();
    walk(1, 60);
    expect(ends).toHaveLength(1);
    const end = ends[0] as { cadence: number };
    expect(end.cadence).toBeGreaterThan(115);
    expect(end.cadence).toBeLessThan(125);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('ends when the screen goes off, and hears nothing after that', async () => {
    const ends: CalibrationEnd[] = [];
    await new Calibration(() => {}, (end) => ends.push(end)).start();
    walk(1, 10);
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    hidden = false;
    walk(20, 60);
    expect(ends).toEqual([{ error: 'interrupted' }]);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('says it was interrupted if the screen went off during the permission prompt', async () => {
    const ends: CalibrationEnd[] = [];
    const started = new Calibration(() => {}, (end) => ends.push(end)).start();
    hidden = true;
    await started;
    expect(ends).toEqual([{ error: 'interrupted' }]);
  });

  it('stops when any other screen replaces the measuring screen', () => {
    const root = document.createElement('div');
    const calls: string[] = [];
    const actions = { measurePace: () => calls.push('measure'), stopMeasuring: () => calls.push('stop') } as unknown as ScreenActions;
    const screens = new Screens(root, actions, 'test');
    const save = parseSave({});
    screens.gait(save, false);
    root.querySelector<HTMLElement>('[data-action="measure"]')?.click();
    expect(calls.at(-1)).toBe('measure');
    // What an app update does while the menu's screens are open.
    screens.menu(save, true);
    expect(calls.at(-1)).toBe('stop');
  });

  it('reports nothing after being cancelled', async () => {
    const ends: CalibrationEnd[] = [];
    const calibration = new Calibration(() => {}, (end) => ends.push(end));
    await calibration.start();
    calibration.stop();
    walk(1, 60);
    expect(ends).toEqual([]);
  });
});
