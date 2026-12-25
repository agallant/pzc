import { describe, expect, it } from 'vitest';
import { dailyModifier, dayKey } from '../src/game/daily';
import { generateLevel } from '../src/game/level';
import { MODIFIERS, type ModifierId } from '../src/game/modifiers';
import { PERSONAS } from '../src/game/personas';
import { createGame, step } from '../src/game/sim';
import { findPath } from './helpers';

const IDS = Object.keys(MODIFIERS) as ModifierId[];

describe('daily twists', () => {
  it('are the same for everyone on a date, and all of them come up', () => {
    const days = Array.from({ length: 200 }, (_, i) => dayKey(new Date(2027, 0, 1 + i)));
    const seen = new Map<ModifierId | null, number>();
    for (const d of days) {
      expect(dailyModifier(d)).toBe(dailyModifier(d));
      seen.set(dailyModifier(d), (seen.get(dailyModifier(d)) ?? 0) + 1);
    }
    for (const id of [...IDS, null]) expect(seen.get(id) ?? 0).toBeGreaterThan(20);
  });

  it('always leave a way through', () => {
    for (const id of IDS) {
      for (let seed = 1; seed <= 40; seed++) {
        const level = generateLevel(4 + (seed % 9), seed, id);
        const stepFree = PERSONAS[level.persona].stairsSpeed === 0;
        expect(findPath(level, { lift: stepFree }), `${id} seed ${seed}`).not.toBeNull();
      }
    }
  });

  it('an escalator strike stops every escalator and keeps the lift running', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const level = generateLevel(6, seed, 'escalators');
      expect(level.zones.some((z) => z.floor === 'escalator')).toBe(false);
      expect(level.lift?.working).toBe(true);
    }
  });

  it('rush hour brings about a quarter more of every kind of crowd', () => {
    const count = (id: ModifierId | null): Record<string, number> => {
      const n: Record<string, number> = {};
      for (let seed = 1; seed <= 270; seed++) {
        for (const z of generateLevel(4 + (seed % 9), seed, id).zombies) {
          const group = ['shuffler', 'stopper', 'pram', 'dancer'].includes(z.kind) ? 'walking' : z.kind;
          n[group] = (n[group] ?? 0) + 1;
        }
      }
      return n;
    };
    const usual = count(null);
    const rush = count('rush');
    expect(Object.keys(usual).sort()).toEqual(['queue', 'rider', 'streamer', 'waiter', 'walking']);
    for (const kind of Object.keys(usual)) {
      const ratio = (rush[kind] ?? 0) / (usual[kind] as number);
      expect(ratio, kind).toBeGreaterThan(1.12);
      expect(ratio, kind).toBeLessThan(1.4);
    }
  });

  it('rain makes the street slippery but not the station', () => {
    const speedAfter = (id: ModifierId | null, indoors: boolean): number => {
      const level = generateLevel(1, 5, id);
      const game = createGame({ ...level, zombies: [] });
      if (indoors) {
        const hall = level.zones.find((z) => z.floor === 'concourse');
        game.player.y = (hall?.y ?? 0) + (hall?.h ?? 0) - 3;
        game.player.x = 7;
      }
      for (let i = 0; i < 6; i++) step(game, { dx: 0, dy: -1, sprint: false });
      return Math.abs(game.player.vy);
    };
    expect(speedAfter('rain', false)).toBeLessThan(speedAfter(null, false) * 0.6);
    expect(speedAfter('rain', true)).toBeCloseTo(speedAfter(null, true), 5);
  });
});
