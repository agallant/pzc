import { describe, expect, it } from 'vitest';
import { ANNOUNCEMENTS_FROM, DANCERS_FROM, generateLevel, PRAMS_FROM } from '../src/game/level';
import { ANNOUNCE_WARNING, createGame, PRAM_R, step, STEP, type GameEvent, type Input } from '../src/game/sim';
import type { Level, ZombieKind, ZombieSpec } from '../src/game/types';

const STILL: Input = { dx: 0, dy: 0, sprint: false };
const kinds = (number: number): Set<ZombieKind> => {
  const seen = new Set<ZombieKind>();
  for (let seed = 1; seed <= 30; seed++) for (const z of generateLevel(number, seed * 7919).zombies) seen.add(z.kind);
  return seen;
};

/** An open street with one zombie, and the player well away from it. */
function street(spec: Partial<ZombieSpec>): Level {
  const level = generateLevel(1, 3);
  const lane = { x: 0, y: 0, w: level.width, h: level.height };
  return { ...level, walls: [], crossings: [], pickups: [], zombies: [{ kind: 'shuffler', x: 7, y: 20, heading: -Math.PI / 2, speed: 1, weave: 0, lane, skin: 0, ...spec }] };
}

describe('new zombies', () => {
  it('arrive one at a time as the commutes go on', () => {
    expect(kinds(PRAMS_FROM - 1).has('pram')).toBe(false);
    expect(kinds(PRAMS_FROM).has('pram')).toBe(true);
    expect(kinds(DANCERS_FROM - 1).has('dancer')).toBe(false);
    expect(kinds(DANCERS_FROM).has('dancer')).toBe(true);
  });

  it('never take a pram up the stairs', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const level = generateLevel(12, seed);
      const stairs = level.zones.filter((z) => z.floor === 'stairs');
      for (const p of level.zombies.filter((z) => z.kind === 'pram')) {
        expect(stairs.some((s) => p.x > s.x && p.x < s.x + s.w && p.y > s.y && p.y < s.y + s.h)).toBe(false);
      }
    }
  });

  it('a pram bumps from further away than a person', () => {
    const hit = (kind: ZombieKind): boolean => {
      const level = street({ kind, speed: 0 });
      const game = createGame({ ...level, spawn: { x: 7 + 0.3 + (PRAM_R + 0.38) / 2, y: 20 } });
      step(game, STILL);
      return game.hits > 0;
    };
    expect(hit('shuffler')).toBe(false);
    expect(hit('pram')).toBe(true);
  });

  it('a dancer zigzags but still gets somewhere', () => {
    const game = createGame(street({ kind: 'dancer' }));
    const z = game.zombies[0];
    if (!z) throw new Error('no zombie');
    const headings = new Set<string>();
    for (let t = 0; t < 7; t += STEP) {
      step(game, STILL);
      headings.add(z.heading.toFixed(1));
    }
    expect(headings.size).toBe(2);
    expect(Math.hypot(z.x - 7, z.y - 20)).toBeGreaterThan(3);
  });
});

describe('station announcements', () => {
  const withOne = (): Level => {
    for (let seed = 1; seed < 200; seed++) {
      const level = generateLevel(ANNOUNCEMENTS_FROM, seed);
      if (level.announcement) return level;
    }
    throw new Error('no announcement in 200 seeds');
  };

  it('only come up from their first commute on', () => {
    for (let seed = 1; seed <= 60; seed++) expect(generateLevel(ANNOUNCEMENTS_FROM - 1, seed).announcement).toBeNull();
    expect(withOne().announcement).not.toBeNull();
  });

  it('warn first, then turn the hall round, once', () => {
    const level = withOne();
    const hall = level.announcement?.hall;
    if (!hall) throw new Error('no hall');
    const game = createGame(level);
    const seen: { type: GameEvent['type']; at: number }[] = [];
    const drain = (): void => {
      for (const e of game.events) if (e.type === 'announcement' || e.type === 'crowdTurns') seen.push({ type: e.type, at: game.time });
      game.events.length = 0;
    };
    step(game, STILL);
    drain();
    expect(seen).toEqual([]);

    game.player.y = hall.y + hall.h - 1;
    game.player.invuln = 1e9;
    const stream = game.zombies.filter((z) => z.kind === 'streamer');
    const before = stream.map((z) => Math.sign(Math.cos(z.heading)));
    for (let t = 0; t < ANNOUNCE_WARNING + 3; t += STEP) {
      step(game, STILL);
      drain();
    }
    expect(seen.map((s) => s.type)).toEqual(['announcement', 'crowdTurns']);
    expect((seen[1]?.at ?? 0) - (seen[0]?.at ?? 0)).toBeCloseTo(ANNOUNCE_WARNING, 1);
    expect(stream.length).toBeGreaterThan(0);
    expect(stream.map((z) => Math.sign(Math.cos(z.heading)))).toEqual(before.map((d) => -d));
  });
});
