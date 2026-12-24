import { CadenceMeter } from './gait';
import { keepScreenOn, requestMotion } from './sensors';
import { StepDetector } from './stepDetector';

const NO_SENSOR_MS = 3500;

export type CalibrationEnd = { cadence: number } | { error: 'denied' | 'unsupported' | 'interrupted' };

/** Listens to the motion sensors through one short walk and reports the player's pace. */
export class Calibration {
  private readonly detector = new StepDetector();
  private readonly meter = new CadenceMeter();
  private release: (() => void) | null = null;
  private stopped = false;
  private timer = 0;

  constructor(
    private readonly onSteps: (steps: number) => void,
    private readonly onEnd: (end: CalibrationEnd) => void,
  ) {}

  /** Must be called straight from a tap: iOS only shows its motion permission prompt then. */
  async start(): Promise<void> {
    const permission = await requestMotion();
    if (this.stopped) return;
    if (permission !== 'granted') {
      this.end({ error: permission });
      return;
    }
    if (document.hidden) {
      // The screen went off while the permission prompt was up, before anything was listening for that.
      this.end({ error: 'interrupted' });
      return;
    }
    window.addEventListener('devicemotion', this.onMotion);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.timer = window.setTimeout(() => this.end({ error: 'unsupported' }), NO_SENSOR_MS);
    const release = await keepScreenOn();
    if (this.stopped) release?.();
    else this.release = release;
  }

  stop(): void {
    this.stopped = true;
    window.clearTimeout(this.timer);
    window.removeEventListener('devicemotion', this.onMotion);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.release?.();
    this.release = null;
  }

  private end(result: CalibrationEnd): void {
    if (this.stopped) return;
    this.stop();
    this.onEnd(result);
  }

  /** Motion events stop with the screen, so a pace measured across that gap would be wrong. */
  private onVisibility = (): void => {
    if (document.hidden) this.end({ error: 'interrupted' });
  };

  private onMotion = (e: DeviceMotionEvent): void => {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x == null || g.y == null || g.z == null) return;
    window.clearTimeout(this.timer);
    const t = e.timeStamp / 1000;
    const r = this.detector.push(t, g.x, g.y, g.z);
    const before = this.meter.steps;
    const cadence = this.meter.push(t, r.steps, r.walking);
    if (this.meter.steps !== before) this.onSteps(this.meter.steps);
    if (cadence !== null) this.end({ cadence });
  };
}
