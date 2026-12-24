import type { ModifierId } from './modifiers';

/**
 * A short on-device log of how each commute went, so a playtester can send real results back for tuning.
 * It holds no dates, names or location, and leaves the device only when the player exports it.
 */
export type Outcome = 'won' | 'lost' | 'quit';

export interface Attempt {
  level: number;
  outcome: Outcome;
  daily: boolean;
  modifier: ModifierId | null;
  persona: string;
  /** Hearts left at the end. */
  hearts: number;
  /** Bumps by what caused them. */
  zombie: number;
  car: number;
  train: number;
  /** Seconds played, and the seconds on the clock at the start. */
  seconds: number;
  limit: number;
  /** How far along the route the player got, 0 to 100. */
  progress: number;
}

export const MAX_ATTEMPTS = 150;

/** `log` with `attempt` added, oldest entries dropped first. */
export function recordAttempt(log: readonly Attempt[], attempt: Attempt): Attempt[] {
  return [...log, attempt].slice(-MAX_ATTEMPTS);
}

export interface LevelSummary {
  level: number;
  attempts: number;
  wins: number;
  /** Average bumps per attempt, to one decimal. */
  bumps: number;
}

/** One row per commute number, lowest first. Commutes that were quit are left out: they say little about difficulty. */
export function summarize(log: readonly Attempt[]): LevelSummary[] {
  const rows = new Map<number, { attempts: number; wins: number; bumps: number }>();
  for (const a of log) {
    if (a.outcome === 'quit') continue;
    const row = rows.get(a.level) ?? { attempts: 0, wins: 0, bumps: 0 };
    row.attempts += 1;
    if (a.outcome === 'won') row.wins += 1;
    row.bumps += a.zombie + a.car + a.train;
    rows.set(a.level, row);
  }
  return [...rows.entries()]
    .sort(([a], [b]) => a - b)
    .map(([level, r]) => ({ level, attempts: r.attempts, wins: r.wins, bumps: Math.round((10 * r.bumps) / r.attempts) / 10 }));
}

/** The report as text: one line per attempt, so it stays short enough to paste into a message. */
export function playtestReport(log: readonly Attempt[], build: string): string {
  // The build is a column, not a title line, so the file opens as a plain CSV. A label never needs quoting this way.
  const label = build.replace(/[",\s]+/g, ' ');
  const lines = log.map((a) =>
    [a.level, a.outcome, a.daily ? `daily${a.modifier ? `-${a.modifier}` : ''}` : 'run', a.persona, a.hearts, a.zombie, a.car, a.train, a.seconds, a.limit, a.progress, label].join(','),
  );
  return [
    'level,outcome,mode,persona,hearts,zombie,car,train,seconds,limit,progress,build',
    ...lines,
  ].join('\n');
}
