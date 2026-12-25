import { describe, expect, it } from 'vitest';
import { Toast } from '../src/ui/toast';

describe('messages during play', () => {
  it('show the latest one, for its time', () => {
    const toast = new Toast();
    toast.say('one', 2);
    toast.say('two', 1);
    expect(toast.text).toBe('two');
    toast.tick(1.1);
    expect(toast.text).toBeNull();
  });

  it('never replace a warning before its time is up, and then show the latest', () => {
    const toast = new Toast();
    toast.say('hello', 2);
    toast.say('warning', 2.8, true);
    toast.say('coffee', 2);
    toast.say('out of breath', 1.4);
    toast.tick(2.5);
    expect(toast.text).toBe('warning');
    toast.tick(0.4);
    expect(toast.text).toBe('out of breath');
    toast.say('coffee', 2);
    expect(toast.text).toBe('coffee');
  });

  it('count each showing, so a repeat of the same words is read out again', () => {
    const toast = new Toast();
    toast.say('out of breath', 1);
    toast.tick(0.5);
    expect(toast.shown).toBe(1);
    toast.tick(0.6);
    expect(toast.shown).toBe(1);
    toast.say('out of breath', 1);
    expect(toast.shown).toBe(2);
    toast.say('warning', 1, true);
    toast.say('out of breath', 1);
    expect(toast.shown).toBe(3);
    toast.tick(1.1);
    expect(toast.shown).toBe(4);
  });

  it('forget everything when a new commute starts', () => {
    const toast = new Toast();
    toast.say('warning', 2.8, true);
    toast.say('later', 2);
    toast.clear();
    expect(toast.text).toBeNull();
    toast.say('hello', 2);
    expect(toast.text).toBe('hello');
  });
});
