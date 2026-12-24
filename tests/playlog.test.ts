import { describe, expect, it } from 'vitest';
import { MAX_ATTEMPTS, playtestReport, recordAttempt, summarize, type Attempt } from '../src/game/playlog';
import { parseSave } from '../src/platform/storage';

const attempt = (over: Partial<Attempt> = {}): Attempt => ({
  level: 1, outcome: 'won', daily: false, modifier: null, persona: 'commuter', hearts: 3, zombie: 0, car: 0, train: 0, seconds: 40, limit: 60, progress: 100, ...over,
});

describe('playtest log', () => {
  it('keeps only the most recent attempts', () => {
    let log: Attempt[] = [];
    for (let i = 1; i <= MAX_ATTEMPTS + 5; i++) log = recordAttempt(log, attempt({ level: i }));
    expect(log).toHaveLength(MAX_ATTEMPTS);
    expect(log[0]?.level).toBe(6);
    expect(log.at(-1)?.level).toBe(MAX_ATTEMPTS + 5);
  });

  it('summarizes by commute, lowest first, without the ones that were quit', () => {
    const log = [
      attempt({ level: 3, outcome: 'lost', zombie: 2, car: 1 }),
      attempt({ level: 1 }),
      attempt({ level: 3, zombie: 1 }),
      attempt({ level: 3, outcome: 'quit', zombie: 9 }),
      attempt({ level: 5, outcome: 'quit' }),
    ];
    expect(summarize(log)).toEqual([
      { level: 1, attempts: 1, wins: 1, bumps: 0 },
      { level: 3, attempts: 2, wins: 1, bumps: 2 },
    ]);
  });

  it('writes one line per attempt under a header', () => {
    const lines = playtestReport([attempt({ level: 7, outcome: 'lost', daily: true, modifier: 'rain', hearts: 0, zombie: 2, train: 1, progress: 64 })], 'main, abc').split('\n');
    expect(lines[0]).toBe('level,outcome,mode,persona,hearts,zombie,car,train,seconds,limit,progress,build');
    expect(lines[1]).toBe('7,lost,daily-rain,commuter,0,2,0,1,40,60,64,main abc');
    expect(lines).toHaveLength(2);
  });

  it('survives a save and drops junk from one', () => {
    const good = attempt({ level: 4 });
    const save = parseSave({ log: [good, 'x', null, { outcome: 'maybe' }, { outcome: 'lost', persona: 'toString', progress: 900 }] });
    expect(save.log).toHaveLength(2);
    expect(save.log[0]).toEqual(good);
    expect(save.log[1]).toMatchObject({ outcome: 'lost', persona: 'commuter', progress: 100, level: 1 });
    expect(parseSave({ log: 'no' }).log).toEqual([]);
  });
});
