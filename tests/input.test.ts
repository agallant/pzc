// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { Controls } from '../src/platform/input';

describe('one-handed running', () => {
  let canvas: HTMLCanvasElement;
  let controls: Controls;
  const touch = (type: string, at: number, x = 100, y = 100): void => {
    const e = new MouseEvent(type, { clientX: x, clientY: y, cancelable: true });
    Object.defineProperties(e, { pointerId: { value: 1 }, timeStamp: { value: at } });
    canvas.dispatchEvent(e);
  };

  beforeEach(() => {
    canvas = document.createElement('canvas');
    canvas.setPointerCapture = () => {};
    controls = new Controls(canvas);
    controls.enabled = true;
    controls.doubleTapRun = true;
  });

  it('runs on a double tap and drag, until the thumb lifts', () => {
    touch('pointerdown', 1000);
    touch('pointerup', 1080);
    touch('pointerdown', 1200);
    touch('pointermove', 1300, 100, 40);
    expect(controls.read()).toMatchObject({ sprint: true });
    expect(controls.read().dy).toBeLessThan(-0.5);
    touch('pointerup', 3000);
    expect(controls.read().sprint).toBe(false);
  });

  it('does not run on a single touch, a slow second one, one elsewhere, or after letting go of a drag', () => {
    let start = 0;
    for (const [up, down, x] of [[80, 600, 100], [80, 200, 300], [1000, 1100, 100]] as const) {
      start += 10_000;
      touch('pointerdown', start);
      expect(controls.read().sprint).toBe(false);
      touch('pointerup', start + up);
      touch('pointerdown', start + down, x);
      expect(controls.read().sprint, `${up} ${down} ${x}`).toBe(false);
      touch('pointerup', start + down + 1000, x);
    }
  });

  it('does not take a cancelled touch, a flick or a tap from before a drag for the first tap', () => {
    // Taken over by the system.
    touch('pointerdown', 1000);
    touch('pointercancel', 1080);
    touch('pointerdown', 1200);
    expect(controls.read().sprint).toBe(false);
    touch('pointerup', 5000);
    // A quick flick to walk, even one that comes back to where it began.
    touch('pointerdown', 10_000);
    touch('pointermove', 10_050, 100, 40);
    touch('pointermove', 10_090, 100, 100);
    touch('pointerup', 10_100);
    touch('pointerdown', 10_200);
    expect(controls.read().sprint).toBe(false);
    touch('pointerup', 15_000);
    // A tap, then a drag, then a new touch while the tap is still recent.
    touch('pointerdown', 20_000);
    touch('pointerup', 20_010);
    touch('pointerdown', 20_020);
    touch('pointerup', 20_280);
    touch('pointerdown', 20_300);
    expect(controls.read().sprint).toBe(false);
  });

  it('allows for a thumb that wobbles', () => {
    touch('pointerdown', 1000);
    touch('pointermove', 1040, 106, 95);
    touch('pointerup', 1080, 106, 95);
    touch('pointerdown', 1200);
    expect(controls.read().sprint).toBe(true);
  });

  it('is off unless asked for', () => {
    controls.doubleTapRun = false;
    touch('pointerdown', 1000);
    touch('pointerup', 1080);
    touch('pointerdown', 1200);
    expect(controls.read().sprint).toBe(false);
  });
});
