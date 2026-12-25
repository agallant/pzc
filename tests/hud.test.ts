// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { Hud } from '../src/ui/hud';

it('changes the live text even when a message repeats, so a screen reader reads it again', () => {
  const root = document.createElement('div');
  const hud = new Hud(root);
  const toast = root.querySelector('[role="status"]');
  const seen = ['Out of breath!', 'Out of breath!', 'Out of breath!'].map((text) => {
    hud.say(text);
    return toast?.textContent ?? '';
  });
  expect(seen.map((s) => s.trim())).toEqual(['Out of breath!', 'Out of breath!', 'Out of breath!']);
  expect(seen[1]).not.toBe(seen[0]);
  expect(seen[2]).not.toBe(seen[1]);
});
