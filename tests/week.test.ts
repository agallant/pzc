import { describe, expect, it } from 'vitest';
import { parseSave } from '../src/platform/storage';
import { addWeekSteps, currentWeek, freshWeek, MAX_PASSES, mondayOf, WEEKLY_GOAL } from '../src/walk/week';

const at = (day: string): Date => new Date(`${day}T12:00:00`);

describe('weekly walk', () => {
  it('runs from Monday to Sunday', () => {
    expect(mondayOf(at('2026-12-21'))).toBe('2026-12-21');
    expect(mondayOf(at('2026-12-27'))).toBe('2026-12-21');
    expect(mondayOf(at('2027-01-01'))).toBe('2026-12-28');
  });

  it('earns one free continue a week, and only one', () => {
    let w = addWeekSteps(freshWeek(), WEEKLY_GOAL - 1, at('2026-12-22'));
    expect(w.passes).toBe(0);
    w = addWeekSteps(w, 1, at('2026-12-23'));
    expect(w).toMatchObject({ passes: 1, rewarded: true, steps: WEEKLY_GOAL });
    w = addWeekSteps(w, 5 * WEEKLY_GOAL, at('2026-12-24'));
    expect(w.passes).toBe(1);
  });

  it('starts again on a new Monday, keeping passes up to a limit', () => {
    let w = freshWeek();
    for (const day of ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22']) w = addWeekSteps(w, WEEKLY_GOAL, at(day));
    expect(w.passes).toBe(MAX_PASSES);
    expect(currentWeek(w, at('2026-12-29'))).toMatchObject({ steps: 0, rewarded: false, passes: MAX_PASSES });
  });

  it('counts a walk checked in on Monday for the week it started in', () => {
    const sunday = addWeekSteps(freshWeek(), WEEKLY_GOAL - 100, at('2026-12-27'));
    const w = addWeekSteps(sunday, 100, at('2026-12-27'));
    expect(w).toMatchObject({ monday: '2026-12-21', rewarded: true, passes: 1 });
    expect(currentWeek(w, at('2026-12-28'))).toMatchObject({ monday: '2026-12-28', steps: 0, rewarded: false, passes: 1 });
  });

  it('cannot be earned twice by setting the clock back', () => {
    const w = addWeekSteps(freshWeek(), WEEKLY_GOAL, at('2026-12-22'));
    expect(addWeekSteps(w, WEEKLY_GOAL, at('2026-12-10')).passes).toBe(1);
  });

  it('survives a save, with odd values put right', () => {
    const w = addWeekSteps(freshWeek(), 300, at('2026-12-22'));
    expect(parseSave({ week: w }).week).toEqual(w);
    expect(parseSave({ week: { monday: '2026-02-30', passes: 99 } }).week).toEqual({ monday: null, steps: 0, rewarded: false, passes: MAX_PASSES });
    expect(parseSave({}).week).toEqual(freshWeek());
  });
});
