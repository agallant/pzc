/** How this player walks. Null means not measured or entered, so the defaults apply. */
export interface Gait {
  /** Steps per minute, measured by the calibration walk. */
  cadence: number | null;
  /** Body height in centimetres, from which the step length is estimated. */
  heightCm: number | null;
}

export const DEFAULT_CADENCE = 100;
export const DEFAULT_STRIDE = 0.74;
/** An ordinary walk, slow to brisk. A calibration outside it is kept, but clamped, so a jog cannot inflate later credit. */
export const MIN_CADENCE = 70;
export const MAX_CADENCE = 135;
export const MIN_HEIGHT = 100;
export const MAX_HEIGHT = 220;
/** Walking step length as a share of height: a common rule of thumb, good to about 10%. */
const STEP_PER_HEIGHT = 0.414;
/** Steps measured before the pace is settled (about half a minute). */
export const CALIBRATION_STEPS = 50;

export function cleanCadence(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(Math.min(MAX_CADENCE, Math.max(MIN_CADENCE, v))) : null;
}

export function cleanHeight(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= MIN_HEIGHT && v <= MAX_HEIGHT ? Math.round(v) : null;
}

/** Steps per minute and metres per step to use for this player. */
export function pace(gait: Gait): { cadence: number; stride: number } {
  return {
    cadence: gait.cadence ?? DEFAULT_CADENCE,
    stride: gait.heightCm === null ? DEFAULT_STRIDE : (gait.heightCm / 100) * STEP_PER_HEIGHT,
  };
}

/** Works out steps per minute from one unbroken stretch of walking. Stopping starts it again. */
export class CadenceMeter {
  private startedAt: number | null = null;
  private counted = 0;

  get steps(): number {
    return this.counted;
  }

  /** Feed it every StepDetector result; `t` in seconds. Returns the cadence once enough steps are in. */
  push(t: number, steps: number, walking: boolean): number | null {
    if (!walking) {
      this.startedAt = null;
      this.counted = 0;
      return null;
    }
    if (steps === 0) return null;
    if (this.startedAt === null) {
      // The first credit covers steps from before this moment, so it only starts the clock.
      this.startedAt = t;
      return null;
    }
    this.counted += steps;
    if (this.counted < CALIBRATION_STEPS) return null;
    return cleanCadence((60 * this.counted) / (t - this.startedAt));
  }
}
