import { describe, expect, it } from 'vitest';
import { challengeHash, parseChallenge } from '../src/game/challenge';
import { LEVEL_VERSION } from '../src/game/level';

describe('challenge links', () => {
  it('round-trip', () => {
    for (const c of [
      { level: 7, seed: 0xffffffff, modifier: 'rain' as const, score: 2310 },
      { level: 1, seed: 0, modifier: null, score: 0 },
      { level: 201, seed: 5, modifier: null, score: 900 },
    ]) {
      expect(parseChallenge(challengeHash(c))).toEqual({ ...c, sameCity: true });
    }
  });

  it('notice a link from a build with a different city', () => {
    const old = challengeHash({ level: 3, seed: 99, modifier: null, score: 500 }).replace(`=${LEVEL_VERSION}.`, `=${LEVEL_VERSION + 1}.`);
    expect(parseChallenge(old)?.sameCity).toBe(false);
  });

  it('reject anything mangled or out of range', () => {
    for (const bad of ['', '#', '#beat=', '#beat=1.2.3', '#beat=1.0.a.none.5', '#beat=1.1000.a.none.5', '#beat=1.5.zzzzzzz.none.5', '#beat=1.5.a.snow.5', '#beat=1.5.a.none.9999999', '#beat=1.5.a.none.<b>', '#beat=1.5.a.none.5.6']) {
      expect(parseChallenge(bad), bad).toBeNull();
    }
  });
});
