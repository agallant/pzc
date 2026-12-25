import { topRuns, type RunRecord } from '../game/leaderboard';
import { isModifier } from '../game/modifiers';
import { OUTFITS, isUnlocked } from '../game/outfits';
import { PERSONAS } from '../game/personas';
import { MAX_ATTEMPTS, type Attempt } from '../game/playlog';
import type { Fix } from '../walk/credit';
import { cleanCadence, cleanHeight, type Gait } from '../walk/gait';
import { freshWeek, MAX_PASSES, type Week } from '../walk/week';

export interface Settings {
  sound: boolean;
  haptics: boolean;
  /** Put the run button under the left thumb. */
  leftHanded: boolean;
  /** Bigger run button and joystick. */
  bigControls: boolean;
  /** Scale all menu and HUD text up by a quarter. */
  largeText: boolean;
  /** Background music that gets tenser as a commute goes wrong. On by default; the sound switch still silences it, and it can be turned off on its own. */
  music: boolean;
  /** Blue and orange in place of green and red, and platform colours that stay apart for colour-blind players. */
  colorSafe: boolean;
  /** Everything with one thumb: double-tap and hold to run, pause within reach. */
  oneHanded: boolean;
  /** Sounds for signs, crossings and the right train door. */
  audioCues: boolean;
}

/** A "lock the phone and walk" segment that is waiting for its check-in. */
export interface LockRecord {
  at: number;
  /** When the page last went to the background, if it still is. */
  hiddenAt: number | null;
  hiddenMs: number;
  /** The player asked for location verification. Kept apart from `fix`, which is null while the first reading is pending or after it failed. */
  locate: boolean;
  fix: Fix | null;
}

/** The walk that earns a continue. Survives closing the app. */
export interface WalkRecord {
  /** A walk taken for its own sake, towards the weekly goal, with no commute waiting on it. */
  stroll?: true;
  required: number;
  /** Pure steps so far: no phone use, not looking at the screen. */
  pure: number;
  /** Steps taken while using the phone. Shown, never counted. */
  zombie: number;
  /** The commute (and its seed) to restart once the walk is done. */
  level: number;
  seed: number;
  /** Points from the failed commute. Banked only if the player gives up: the same seed is replayed after a walk. */
  score: number;
  lock: LockRecord | null;
}

export interface Run {
  level: number;
  score: number;
  continues: number;
}

export interface Stats {
  /** Lifetime pure steps walked to earn continues. */
  steps: number;
  zombieSteps: number;
  commutes: number;
  bumps: number;
  nearMisses: number;
}

export interface Daily {
  /** Local date (YYYY-MM-DD) of the last completed daily commute. */
  last: string | null;
  streak: number;
  bestStreak: number;
  /** Best score on the daily for `scoreDay`. */
  scoreDay: string | null;
  score: number;
}

export interface Save {
  v: 3;
  stats: Stats;
  daily: Daily;
  outfit: string;
  run: Run;
  bestLevel: number;
  highScore: number;
  /** The best finished runs, highest score first. */
  runs: RunRecord[];
  /** How recent commutes went, for the playtest report. Oldest first. */
  log: Attempt[];
  stars: Record<number, number>;
  walk: WalkRecord | null;
  settings: Settings;
  /** The player's own walking pace and height, if they gave them. */
  gait: Gait;
  week: Week;
}

const KEY = 'pzc:save:v1';

function fresh(): Save {
  return {
    v: 3,
    stats: { steps: 0, zombieSteps: 0, commutes: 0, bumps: 0, nearMisses: 0 },
    daily: { last: null, streak: 0, bestStreak: 0, scoreDay: null, score: 0 },
    outfit: 'orange',
    run: { level: 1, score: 0, continues: 0 },
    bestLevel: 0,
    highScore: 0,
    runs: [],
    log: [],
    stars: {},
    walk: null,
    settings: { sound: true, haptics: true, leftHanded: false, bigControls: false, largeText: false, music: true, colorSafe: false, oneHanded: false, audioCues: false },
    gait: { cadence: null, heightCm: null },
    week: freshWeek(),
  };
}

const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback;

function fix(raw: unknown): Fix | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const f = raw as Partial<Fix>;
  if (typeof f.lat !== 'number' || typeof f.lon !== 'number' || !Number.isFinite(f.lat + f.lon)) return null;
  const clean: Fix = { lat: f.lat, lon: f.lon, accuracy: num(f.accuracy, 50) };
  if (typeof f.at === 'number' && Number.isFinite(f.at) && f.at > 0) clean.at = f.at;
  return clean;
}

function walk(raw: unknown): WalkRecord | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const w = raw as Partial<WalkRecord>;
  const required = num(w.required, 0);
  if (required < 1) return null;
  let lock: LockRecord | null = null;
  if (typeof w.lock === 'object' && w.lock !== null) {
    const l = w.lock as Partial<LockRecord>;
    const first = fix(l.fix);
    lock = {
      at: num(l.at, Date.now()),
      hiddenAt: l.hiddenAt === null || l.hiddenAt === undefined ? null : num(l.hiddenAt, 0),
      hiddenMs: num(l.hiddenMs, 0),
      locate: l.locate === true || first !== null,
      fix: first,
    };
  }
  return {
    ...(w.stroll === true ? { stroll: true as const } : {}),
    required,
    pure: Math.min(required, num(w.pure, 0)),
    zombie: num(w.zombie, 0),
    level: Math.max(1, num(w.level, 1)),
    seed: num(w.seed, 1),
    score: num(w.score, 0),
    lock,
  };
}

function runs(raw: unknown, day: (v: unknown) => string | null): RunRecord[] {
  if (!Array.isArray(raw)) return [];
  const list: RunRecord[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const o = item as Partial<RunRecord>;
    list.push({ score: num(o.score, 0), commutes: num(o.commutes, 0), day: day(o.day) });
  }
  return topRuns(list);
}

function attempts(raw: unknown): Attempt[] {
  if (!Array.isArray(raw)) return [];
  const list: Attempt[] = [];
  for (const item of raw.slice(-MAX_ATTEMPTS)) {
    if (typeof item !== 'object' || item === null) continue;
    const a = item as Partial<Attempt>;
    if (a.outcome !== 'won' && a.outcome !== 'lost' && a.outcome !== 'quit') continue;
    list.push({
      level: Math.max(1, num(a.level, 1)),
      outcome: a.outcome,
      daily: a.daily === true,
      modifier: isModifier(a.modifier) ? a.modifier : null,
      persona: typeof a.persona === 'string' && Object.hasOwn(PERSONAS, a.persona) ? a.persona : 'commuter',
      hearts: num(a.hearts, 0),
      zombie: num(a.zombie, 0),
      car: num(a.car, 0),
      train: num(a.train, 0),
      seconds: num(a.seconds, 0),
      limit: num(a.limit, 0),
      progress: Math.min(100, num(a.progress, 0)),
    });
  }
  return list;
}

function sane(raw: unknown): Save {
  const base = fresh();
  if (typeof raw !== 'object' || raw === null) return base;
  const r = raw as Partial<Save> & { nextLevel?: unknown };
  const stars: Record<number, number> = {};
  if (typeof r.stars === 'object' && r.stars !== null) {
    for (const [k, v] of Object.entries(r.stars)) if (typeof v === 'number' && v >= 1 && v <= 3) stars[Number(k)] = v;
  }
  const run: Partial<Run> = typeof r.run === 'object' && r.run !== null ? r.run : {};
  const stats: Partial<Stats> = typeof r.stats === 'object' && r.stats !== null ? r.stats : {};
  const daily: Partial<Daily> = typeof r.daily === 'object' && r.daily !== null ? r.daily : {};
  // A real calendar date only: 2026-02-30 matches the pattern but rolls over to March, so the round trip tells them apart.
  const day = (v: unknown): string | null => {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
    const t = Date.parse(`${v}T00:00:00Z`);
    return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v ? null : v;
  };
  const worn = OUTFITS.find((o) => o.id === r.outfit);
  return {
    v: 3,
    stats: {
      steps: num(stats.steps, 0),
      zombieSteps: num(stats.zombieSteps, 0),
      commutes: num(stats.commutes, 0),
      bumps: num(stats.bumps, 0),
      nearMisses: num(stats.nearMisses, 0),
    },
    daily: {
      last: day(daily.last),
      streak: num(daily.streak, 0),
      bestStreak: Math.max(num(daily.bestStreak, 0), num(daily.streak, 0)),
      scoreDay: day(daily.scoreDay),
      score: num(daily.score, 0),
    },
    // Only a cap the walked steps have unlocked can be worn, whatever a restored backup says.
    outfit: worn && isUnlocked(worn, num(stats.steps, 0)) ? worn.id : 'orange',
    // Saves from the first release stored the next commute as `nextLevel`.
    run: {
      level: Math.max(1, num(run.level, num(r.nextLevel, 1))),
      score: num(run.score, 0),
      continues: num(run.continues, 0),
    },
    bestLevel: num(r.bestLevel, 0),
    highScore: num(r.highScore, 0),
    runs: runs(r.runs, day),
    log: attempts(r.log),
    stars,
    walk: walk(r.walk),
    settings: {
      sound: r.settings?.sound !== false,
      haptics: r.settings?.haptics !== false,
      leftHanded: r.settings?.leftHanded === true,
      bigControls: r.settings?.bigControls === true,
      largeText: r.settings?.largeText === true,
      music: r.settings?.music !== false,
      colorSafe: r.settings?.colorSafe === true,
      oneHanded: r.settings?.oneHanded === true,
      audioCues: r.settings?.audioCues === true,
    },
    gait: { cadence: cleanCadence(r.gait?.cadence), heightCm: cleanHeight(r.gait?.heightCm) },
    week: {
      monday: day(r.week?.monday),
      steps: num(r.week?.steps, 0),
      rewarded: r.week?.rewarded === true,
      passes: Math.min(MAX_PASSES, num(r.week?.passes, 0)),
    },
  };
}

/** Progress lives in localStorage. Every access is guarded: private windows and blocked storage throw. */
export function loadSave(): Save {
  try {
    const text = localStorage.getItem(KEY);
    return text ? sane(JSON.parse(text)) : fresh();
  } catch {
    return fresh();
  }
}

export function writeSave(save: Save): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // Storage unavailable or full: the game still works, progress just won't persist.
  }
}

export function resetSave(): Save {
  const save = fresh();
  writeSave(save);
  return save;
}

/** For tests: parse arbitrary stored data the way loadSave does. */
export function parseSave(raw: unknown): Save {
  return sane(raw);
}

/** The whole save as text, for backups: Safari can evict storage for sites that are not on the home screen. */
export function exportSave(save: Save): string {
  return JSON.stringify({ app: 'pzc', ...save }, null, 2);
}

/** Parses a backup. Returns null if the text is not one of ours. */
export function importSave(text: string): Save | null {
  try {
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== 'object' || raw === null || (raw as { app?: unknown }).app !== 'pzc') return null;
    return sane(raw);
  } catch {
    return null;
  }
}
