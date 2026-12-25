import { dayKey } from '../game/daily';

/** Real steps walked this week, and the free continues earned by reaching the goal. */
export interface Week {
  /** Local date (YYYY-MM-DD) of the Monday the steps belong to. */
  monday: string | null;
  steps: number;
  /** This week's reward has been given. */
  rewarded: boolean;
  /** Free continues in hand. */
  passes: number;
}

/** About twenty minutes of walking. */
export const WEEKLY_GOAL = 2000;
export const MAX_PASSES = 2;

export function freshWeek(): Week {
  return { monday: null, steps: 0, rewarded: false, passes: 0 };
}

export function mondayOf(date: Date): string {
  return dayKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7)));
}

/** The week as it stands today: a new Monday starts the count again but keeps the passes. A clock set back changes nothing. */
export function currentWeek(week: Week, now = new Date()): Week {
  const monday = mondayOf(now);
  if (week.monday !== null && monday <= week.monday) return week;
  return { ...week, monday, steps: 0, rewarded: false };
}

/** Adds real steps. Reaching the goal earns one free continue, once a week. */
export function addWeekSteps(week: Week, steps: number, now = new Date()): Week {
  const next = { ...currentWeek(week, now) };
  next.steps += Math.max(0, steps);
  if (next.steps >= WEEKLY_GOAL && !next.rewarded) {
    next.rewarded = true;
    next.passes = Math.min(MAX_PASSES, next.passes + 1);
  }
  return next;
}
