import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WalkRecord } from '../src/platform/storage';
import { LiveWalk, type LiveView } from '../src/walk/live';

/** The page going dark and coming back is the simplest way to earn a known number of steps. */
class FakeDocument extends EventTarget {
  hidden = false;
}

let doc: FakeDocument;

beforeEach(() => {
  vi.useFakeTimers();
  doc = new FakeDocument();
  const win = Object.assign(new EventTarget(), { DeviceMotionEvent: class {}, setTimeout, clearTimeout });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
  vi.stubGlobal('navigator', {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function screenOff(minutes: number): void {
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(minutes * 60_000);
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
}

async function start(walk: WalkRecord): Promise<{ session: LiveWalk; views: LiveView[] }> {
  const views: LiveView[] = [];
  const session = new LiveWalk(walk, { cadence: null, heightCm: null }, (v) => views.push(v), () => {});
  await session.start();
  return { session, views };
}

const record = (extra: Partial<WalkRecord>): WalkRecord => ({ required: 1, pure: 0, zombie: 0, level: 1, seed: 1, score: 0, lock: null, ...extra });

describe('a live walk', () => {
  it('ends when a walk for a continue is paid off', async () => {
    const walk = record({ required: 100 });
    const { views } = await start(walk);
    screenOff(10);
    expect(walk.pure).toBe(100);
    expect(views.at(-1)?.phase).toBe('done');
    screenOff(10);
    expect(walk.pure).toBe(100);
  });

  it('keeps every step of a stroll, and keeps counting past the target', async () => {
    const walk = record({ stroll: true });
    const { session, views } = await start(walk);
    screenOff(10);
    const first = walk.pure;
    expect(first).toBeGreaterThan(300);
    expect(views.some((v) => v.note?.includes(`Counted ${first} steps`) && v.note.includes('Target reached'))).toBe(true);
    expect(views.some((v) => v.phase === 'done')).toBe(false);
    screenOff(10);
    expect(walk.pure).toBe(2 * first);
    expect(views.filter((v) => v.note?.includes('Target reached'))).toHaveLength(1);
    session.stop();
    screenOff(10);
    expect(walk.pure).toBe(2 * first);
  });
});
