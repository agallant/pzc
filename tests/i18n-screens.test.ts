// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateLevel } from '../src/game/level';
import { Fx } from '../src/game/render';
import type { GameEvent } from '../src/game/sim';
import { addCatalog, setLanguage } from '../src/i18n';
import { Screens, type ScreenActions } from '../src/ui/screens';

const level = generateLevel(3, 7);
const result = { stars: 2, score: 900, timeBonus: 300, heartBonus: 200 };
const walk = { required: 200, pure: 0, zombie: 0, level: 3, seed: 7, score: 50, lock: null };
const run = { level: 3, score: 400, continues: 0 };

/** What is left once everything that went through the translations is taken out. */
const plain = (text: string): string => text.replace(/\u27e6[^\u27e7]*\u27e7/g, '');

describe('in the pseudo-language', () => {
  let root: HTMLElement;
  let screens: Screens;
  const left = (): string => {
    const labels = [...root.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label'));
    return plain([root.textContent, ...labels].join(' '));
  };

  beforeEach(() => {
    setLanguage('pseudo');
    root = document.createElement('div');
    screens = new Screens(root, { stopMeasuring: () => {}, savePicture: () => true } as unknown as ScreenActions, 'test');
  });
  afterEach(() => setLanguage('en'));

  it('every results screen is translatable', () => {
    const show: [string, () => void][] = [
      ['won', () => screens.won(level, result, true)],
      ['lost', () => screens.lost(level, 50, 40, walk, run, 2)],
      ['daily won', () => screens.dailyWon(level, result, 2, 950)],
      ['daily lost', () => screens.dailyLost(50, 40)],
    ];
    for (const [name, open] of show) {
      open();
      expect(root.textContent, name).toContain('\u27e6');
      expect(left(), name).not.toMatch(/[a-z]/i);
    }
  });

  it('so are giving up and saving the picture', () => {
    screens.lost(level, 50, 40, walk, run, 0);
    root.querySelector<HTMLElement>('[data-action="giveUp"]')?.click();
    expect(root.querySelector('[data-action="yes"]')).not.toBeNull();
    expect(left()).not.toMatch(/[a-z]/i);
    screens.won(level, result, false);
    root.querySelector<HTMLElement>('[data-action="picture"]')?.click();
    expect(left()).not.toMatch(/[a-z]/i);
  });

  it('and the words that float over the street', () => {
    const fx = new Fx();
    const events: GameEvent[] = [
      ...(['zombie', 'car', 'train'] as const).map((by) => ({ type: 'hit', by, x: 0, y: 0 }) as GameEvent),
      { type: 'nearMiss', combo: 1, x: 0, y: 0 } as GameEvent,
      { type: 'nearMiss', combo: 3, x: 0, y: 0 } as GameEvent,
      { type: 'coffee', x: 0, y: 0 } as GameEvent,
    ];
    for (const e of events) fx.handle(e);
    expect(fx.texts).toHaveLength(events.length);
    for (const { text } of fx.texts) expect(plain(text)).toBe('');
  });
});

it('a translation with quotes in it does not break the labels', () => {
  addCatalog('xq', { text: { '{n} of 3 stars': '{n} "stars" of 3', to: '"to"' } });
  setLanguage('xq');
  const root = document.createElement('div');
  const screens = new Screens(root, { stopMeasuring: () => {} } as unknown as ScreenActions, 'test');
  screens.won(level, result, false);
  expect(root.querySelector('.stars')?.getAttribute('aria-label')).toBe('2 "stars" of 3');
  screens.briefing(level);
  expect(root.querySelector('.arrow')?.getAttribute('aria-label')).toBe('"to"');
  setLanguage('en');
});
