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

  it('is off unless asked for', () => {
    controls.doubleTapRun = false;
    touch('pointerdown', 1000);
    touch('pointerup', 1080);
    touch('pointerdown', 1200);
    expect(controls.read().sprint).toBe(false);
  });
});
