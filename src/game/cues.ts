import { pointInRect } from './geometry';
import { signalState, type Game } from './sim';

/** Sounds that say what the signs, signals and doors show, for anyone who plays by ear or finds them hard to see. */
export type CueName = 'cueWalk' | 'cueWait' | 'cueLeft' | 'cueRight' | 'cueDoor';

export interface Cue {
  name: CueName;
  /** -1 (left) to 1 (right). */
  pan: number;
  /** Seconds until the next one. */
  gap: number;
}

/** How far before a crossing or a sign the cue starts. */
const NEAR = 6;
const DOOR_RANGE = 26;

const side = (dx: number): number => Math.max(-1, Math.min(1, dx / 5));

/** The cue that matters most where the player stands now, or null. */
export function cueFor(game: Game): Cue | null {
  const p = game.player;
  const { level } = game;
  const goalX = level.goal.x + level.goal.w / 2;
  const goalY = level.goal.y + level.goal.h;
  const toDoor = Math.hypot(goalX - p.x, goalY - p.y);
  // On the platform: beeps from the right door, faster the nearer it is, like a parking sensor.
  if (p.y - goalY < DOOR_RANGE) return { name: 'cueDoor', pan: side(goalX - p.x), gap: 0.2 + Math.min(1, toDoor / DOOR_RANGE) };

  for (let i = 0; i < level.crossings.length; i++) {
    const road = level.crossings[i]?.road;
    if (!road || p.y < road.y || p.y > road.y + road.h + NEAR) continue;
    // Real crossings do this: a quick tick means walk, a slow one means wait. Too late to set off also means wait.
    const signal = signalState(game, i);
    const onRoad = p.y <= road.y + road.h;
    return signal.pedGreen && (onRoad || signal.left > 3) ? { name: 'cueWalk', pan: 0, gap: 0.18 } : { name: 'cueWait', pan: 0, gap: 0.9 };
  }

  // Only a sign that is really there can be heard. Where it is missing, it is missing for everyone.
  const sign = level.decor.find((d) => d.kind === 'forkSign' && d.index === level.platform);
  if (sign && pointInRect(p.x, p.y, { x: 0, y: sign.y, w: level.width, h: sign.h + NEAR })) {
    const left = sign.arrow === 'left';
    return { name: left ? 'cueLeft' : 'cueRight', pan: left ? -1 : 1, gap: 1.6 };
  }
  return null;
}
