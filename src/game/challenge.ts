import { LEVEL_VERSION } from './level';
import { isModifier, type ModifierId } from './modifiers';

/** One exact commute and a score to beat, carried in a link. */
export interface Challenge {
  level: number;
  seed: number;
  modifier: ModifierId | null;
  score: number;
  /** False when the link was made by a build whose city was laid out differently, so the commute is not quite the same. */
  sameCity: boolean;
}

const PREFIX = '#beat=';
/** The most the link has room for, and far beyond where anyone gets. */
const MAX_LEVEL = 999;
const MAX_SCORE = 1_000_000;

/** The part of a link after the page address. It is a URL fragment, which browsers never send to the server. */
export function challengeHash(c: Omit<Challenge, 'sameCity'>): string {
  return `${PREFIX}${[LEVEL_VERSION, c.level, c.seed.toString(36), c.modifier ?? 'none', c.score].join('.')}`;
}

/** Reads a challenge out of a link, or returns null if there is none or it has been mangled. */
export function parseChallenge(hash: string): Challenge | null {
  if (!hash.startsWith(PREFIX)) return null;
  const parts = hash.slice(PREFIX.length).split('.');
  if (parts.length !== 5) return null;
  const [version, levelText, seedText, modifier, scoreText] = parts as [string, string, string, string, string];
  if (!/^\d{1,4}$/.test(version) || !/^\d{1,3}$/.test(levelText) || !/^[0-9a-z]{1,7}$/.test(seedText) || !/^\d{1,7}$/.test(scoreText)) return null;
  const level = Number(levelText);
  const seed = parseInt(seedText, 36);
  const score = Number(scoreText);
  if (level < 1 || level > MAX_LEVEL || seed > 0xffffffff || score > MAX_SCORE) return null;
  if (modifier !== 'none' && !isModifier(modifier)) return null;
  return { level, seed, modifier: modifier === 'none' ? null : modifier, score, sameCity: Number(version) === LEVEL_VERSION };
}
