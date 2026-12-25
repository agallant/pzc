import { describe, expect, it } from 'vitest';
import { cueFor } from '../src/game/cues';
import { generateLevel } from '../src/game/level';
import { createGame, signalState, type Game } from '../src/game/sim';

const at = (game: Game, x: number, y: number): Game => {
  game.player.x = x;
  game.player.y = y;
  return game;
};

describe('sound cues', () => {
  it('beep faster nearer the right door, from its side', () => {
    const game = createGame(generateLevel(3, 11));
    const { goal } = game.level;
    const x = goal.x + goal.w / 2;
    const far = cueFor(at(game, x, goal.y + 20));
    const near = cueFor(at(game, x, goal.y + 3));
    expect(far?.name).toBe('cueDoor');
    expect(near?.gap ?? 9).toBeLessThan(far?.gap ?? 0);
    expect(cueFor(at(game, x + 4, goal.y + 5))?.pan ?? 0).toBeLessThan(0);
    expect(cueFor(at(game, x - 4, goal.y + 5))?.pan ?? 0).toBeGreaterThan(0);
  });

  it('tick for the signal at a crossing', () => {
    const game = createGame(generateLevel(3, 11));
    const road = game.level.crossings[0]?.road;
    if (!road) throw new Error('no crossing');
    at(game, 7, road.y + road.h + 1);
    const heard = new Set<string>();
    for (let t = 0; t < 40; t += 0.25) {
      game.time = t;
      const s = signalState(game, 0);
      const name = cueFor(game)?.name ?? '';
      heard.add(name);
      expect(name).toBe(s.pedGreen && s.left > 3 ? 'cueWalk' : 'cueWait');
    }
    expect(heard.size).toBe(2);
  });

  it('point the way the right sign does, and stay silent when that sign is missing', () => {
    let clear = 0;
    let missing = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const game = createGame(generateLevel(8, seed));
      const panels = game.level.decor.filter((d) => d.kind === 'forkSign');
      const right = panels.find((d) => d.index === game.level.platform);
      const y = (panels[0]?.y ?? 0) + 3;
      const cue = cueFor(at(game, 7, y));
      if (right) {
        clear += 1;
        expect(cue?.name).toBe(right.arrow === 'left' ? 'cueLeft' : 'cueRight');
      } else {
        missing += 1;
        expect(cue).toBeNull();
      }
    }
    expect(clear).toBeGreaterThan(0);
    expect(missing).toBeGreaterThan(0);
  });
});
