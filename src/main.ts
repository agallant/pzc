import './style.css';
import { challengeHash, parseChallenge, type Challenge } from './game/challenge';
import { dailyLevelNumber, dailyModifier, dailySeed, dayKey, recordDaily } from './game/daily';
import { nearestWithin } from './game/groan';
import { recordRun } from './game/leaderboard';
import { cueFor } from './game/cues';
import { dangerLevel } from './game/danger';
import { generateLevel } from './game/level';
import type { ModifierId } from './game/modifiers';
import { isUnlocked, outfitById } from './game/outfits';
import { recordAttempt, type Outcome } from './game/playlog';
import { computeViewport, drawGame, Fx, updateCamera, type Camera, type Viewport } from './game/render';
import { randomSeed } from './game/rng';
import { createGame, MAX_HP, scoreResult, step, STEP, type Game, type GameEvent, type Result } from './game/sim';
import { pickLanguage, setLanguage, t } from './i18n';
import { Sfx } from './platform/audio';
import { Controls } from './platform/input';
import { exportSave, importSave, loadSave, resetSave, writeSave, type Save, type WalkRecord } from './platform/storage';
import { Hud } from './ui/hud';
import { Screens } from './ui/screens';
import { shareCard } from './ui/shareCard';
import { WalkScreen } from './ui/walkScreen';
import { Calibration } from './walk/calibrate';
import { stepsRequired } from './walk/credit';
import { cleanHeight } from './walk/gait';
import { LiveWalk } from './walk/live';
import { addWeekSteps, currentWeek, WEEKLY_GOAL } from './walk/week';
import { beginLock, checkIn, noteVisibility } from './walk/lock';

type Mode = 'menu' | 'briefing' | 'playing' | 'paused' | 'over' | 'walk';

// Before anything is built, because the HUD and the screens take their text from it.
setLanguage(pickLanguage(location.search, navigator.languages));

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;
const hudRoot = document.getElementById('hud') as HTMLElement;
const screenRoot = document.getElementById('screen') as HTMLElement;
const appRoot = document.getElementById('app') as HTMLElement;

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let save: Save = loadSave();
const sfx = new Sfx();
function applySoundPrefs(): void {
  sfx.enabled = save.settings.sound;
  sfx.musicEnabled = save.settings.music;
}
applySoundPrefs();
const controls = new Controls(canvas);
const hud = new Hud(hudRoot);
controls.bindSprint(hud.sprint);
const fx = new Fx();
function applyControlPrefs(): void {
  hudRoot.classList.toggle('left-handed', save.settings.leftHanded);
  hudRoot.classList.toggle('big-controls', save.settings.bigControls);
  document.documentElement.classList.toggle('large-text', save.settings.largeText);
  hudRoot.classList.toggle('one-handed', save.settings.oneHanded);
  document.documentElement.classList.toggle('color-safe', save.settings.colorSafe);
  fx.colorSafe = save.settings.colorSafe;
  controls.doubleTapRun = save.settings.oneHanded;
  controls.stickScale = save.settings.bigControls ? 1.3 : 1;
  fx.stickScale = controls.stickScale;
}
applyControlPrefs();
fx.reduced = reducedMotion.matches;
fx.cap = outfitById(save.outfit).cap;
reducedMotion.addEventListener('change', () => (fx.reduced = reducedMotion.matches));

let mode: Mode = 'menu';
let game: Game = makeDemo();
let level = game.level;
let vp: Viewport = computeViewport(innerWidth, innerHeight, devicePixelRatio);
const cam: Camera = { x: 0, y: 0 };
let snapCamera = true;
let updateReady = false;
let endTimer = 0;
let dailyKey: string | null = null;
/** The friend's commute being played, if any. It never touches the run or the daily streak. */
let challenge: Challenge | null = null;
/** What has bumped the player on this commute, for the playtest report. */
let bumpedBy = { zombie: 0, car: 0, train: 0 };

function makeDemo(): Game {
  const g = createGame(generateLevel(4, randomSeed()));
  // Attract mode: the commuter stands and watches the crowd, unbothered.
  g.player.hp = 9999;
  g.player.y = g.level.height * 0.62;
  g.player.px = g.player.y;
  g.player.invuln = 1e9;
  g.zombies = g.zombies.filter((z) => Math.abs(z.y - g.player.y) < 14);
  return g;
}

let calibration: Calibration | null = null;

const screens = new Screens(
  screenRoot,
  {
    play: () => startCommute(save.run.level),
    resume: () => (mode === 'briefing' ? beginPlaying() : resumePlaying()),
    quit: () => {
      if (mode === 'paused') {
        logAttempt('quit');
        writeSave(save);
      }
      toMenu();
    },
    next: () => startCommute(save.run.level),
    setSetting: (key, value) => {
      save.settings[key] = value;
      applySoundPrefs();
      applyControlPrefs();
      writeSave(save);
      void sfx.unlock().then(() => sfx.play('tap'));
    },
    reset: () => {
      save = resetSave();
      applySoundPrefs();
      fx.cap = outfitById(save.outfit).cap;
      applyControlPrefs();
      toMenu();
    },
    reload: () => location.reload(),
    walkLive,
    walkLock: (withLocation) => void walkLock(withLocation),
    checkIn: () => void doCheckIn(),
    keepWalking: () => {
      if (save.walk?.stroll) beginStroll();
      void walkLock(wantedLocation);
    },
    cancelLock: () => {
      if (!save.walk) return;
      save.walk.lock = null;
      const { stroll } = save.walk;
      if (stroll) save.walk = null;
      writeSave(save);
      if (save.walk) screens.continueScreen(save.walk, save.run, save.week.passes);
      else screens.stroll(save);
      openChallengeLink();
    },
    finishWalk,
    giveUp,
    stroll: () => {
      save.week = currentWeek(save.week);
      screens.stroll(save);
    },
    strollLive: () => {
      beginStroll();
      walkLive();
    },
    strollLock: (withLocation) => {
      beginStroll();
      void walkLock(withLocation);
    },
    usePass: () => {
      if (!save.walk || save.walk.stroll || save.week.passes < 1) return;
      save.week.passes -= 1;
      finishWalk();
    },
    playDaily: () => {
      const key = dayKey();
      dailyKey = key;
      startCommute(dailyLevelNumber(key), dailySeed(key), dailyModifier(key));
    },
    playChallenge: (c) => startCommute(c.level, c.seed, c.modifier, c),
    share: () => void shareResult(),
    savePicture: () => {
      if (sharePicture) downloadFile(sharePicture);
      return sharePicture !== null;
    },
    copyLink: () => copyText(`${shareText} ${shareLink}`),
    setOutfit: (id) => {
      const o = outfitById(id);
      if (!isUnlocked(o, save.stats.steps)) return;
      save.outfit = o.id;
      fx.cap = o.cap;
      writeSave(save);
    },
    importBackup: (text) => {
      const imported = importSave(text);
      if (!imported) return false;
      save = imported;
      applySoundPrefs();
      applyControlPrefs();
      fx.cap = outfitById(save.outfit).cap;
      writeSave(save);
      toMenu();
      return true;
    },
    copyBackup: () => void navigator.clipboard?.writeText(exportSave(save)).catch(() => {}),
    downloadBackup: () => downloadFile(backupFile()),
    shareBackup: () => void shareFile(backupFile(), 'Phone Zombies Commute backup'),
    copyReport: copyText,
    downloadReport: (text) => downloadFile(reportFile(text)),
    shareReport: (text) => void shareFile(reportFile(text), 'Phone Zombies Commute playtest'),
    measurePace: (onSteps, onEnd) => {
      calibration?.stop();
      calibration = new Calibration(onSteps, (end) => {
        calibration = null;
        if ('cadence' in end) {
          save.gait.cadence = end.cadence;
          writeSave(save);
          sfx.play('win');
          vibrate([120, 60, 120]);
        }
        onEnd(end);
      });
      void sfx.unlock();
      void calibration.start();
    },
    stopMeasuring: () => {
      calibration?.stop();
      calibration = null;
    },
    setHeight: (cm) => {
      save.gait.heightCm = cleanHeight(cm);
      writeSave(save);
    },
    resetGait: () => {
      save.gait = { cadence: null, heightCm: null };
      writeSave(save);
    },
    clearLog: () => {
      save.log = [];
      writeSave(save);
    },
  },
  `${__BUILD_LABEL__} · ${__BUILD_SHA__}`,
);

/** Real steps count towards the caps, and towards the goal of the week they were walked in. */
function creditSteps(steps: number, walkedAt = new Date()): void {
  if (steps <= 0) return;
  const { rewarded } = currentWeek(save.week, walkedAt);
  save.stats.steps += steps;
  save.week = addWeekSteps(save.week, steps, walkedAt);
  if (save.week.rewarded && !rewarded) {
    sfx.play('win');
    vibrate([120, 60, 120]);
  }
}

function beginStroll(): void {
  save.week = currentWeek(save.week);
  const left = WEEKLY_GOAL - save.week.steps;
  save.walk = { stroll: true, required: left > 0 ? left : WEEKLY_GOAL / 2, pure: 0, zombie: 0, level: 1, seed: 1, score: 0, lock: null };
}

function toMenu(): void {
  mode = 'menu';
  walkScreen.hide();
  controls.enabled = false;
  hudRoot.hidden = true;
  game = makeDemo();
  level = game.level;
  snapCamera = true;
  acc = 0;
  // A stroll only outlives its screen while the phone is locked: its steps are already counted.
  if (save.walk?.stroll && !save.walk.lock) save.walk = null;
  const lock = save.walk?.lock;
  if (save.walk && lock) {
    noteVisibility(lock, document.hidden);
    writeSave(save);
    showLock(save.walk);
    return;
  }
  screens.menu(save, updateReady);
  // A friend's link tapped in the middle of a commute has been waiting in the address until now.
  openChallengeLink();
}

function startCommute(number: number, seed: number = randomSeed(), modifier: ModifierId | null = null, against: Challenge | null = null): void {
  sfx.unlock();
  challenge = against;
  if (against || dailyKey !== dayKey() || seed !== dailySeed(dailyKey)) dailyKey = null;
  level = generateLevel(number, seed, modifier);
  game = createGame(level);
  bumpedBy = { zombie: 0, car: 0, train: 0 };
  hud.reset();
  hud.configure(game.persona);
  hudRoot.hidden = false;
  controls.enabled = false;
  snapCamera = true;
  mode = 'briefing';
  fx.texts = [];
  fx.particles = [];
  screens.briefing(level);
}

function beginPlaying(): void {
  sfx.unlock();
  screens.hide();
  mode = 'playing';
  controls.enabled = true;
  acc = 0;
  const where = { platform: level.platform, car: level.car };
  const door = save.settings.colorSafe
    ? t('Platform {platform}, Car {car}: find the blue door', where)
    : t('Platform {platform}, Car {car}: find the green door', where);
  hud.say(save.settings.oneHanded && game.persona.canSprint ? `${door}. ${t('Double-tap and hold to run')}` : door, 2.6);
}

function resumePlaying(): void {
  sfx.unlock();
  screens.hide();
  mode = 'playing';
  controls.enabled = true;
  acc = 0;
}

function pauseGame(): void {
  // Once a commute is decided there is nothing to pause, and quitting from here would dodge the result.
  if (mode !== 'playing' || game.status !== 'playing') return;
  mode = 'paused';
  controls.enabled = false;
  controls.release();
  screens.pause();
}

hud.pause.addEventListener('click', pauseGame);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (mode === 'playing') pauseGame();
    else if (mode === 'paused') resumePlaying();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseGame();
  const lock = save.walk?.lock;
  if (save.walk && lock) {
    noteVisibility(lock, document.hidden);
    writeSave(save);
    // Only over the menu, never over a commute.
    if (!document.hidden && mode === 'menu') showLock(save.walk);
  }
});
// iOS can drop a backgrounded page without warning: record that the screen went away.
addEventListener('pagehide', () => {
  const lock = save.walk?.lock;
  if (lock) {
    noteVisibility(lock, true);
    writeSave(save);
  }
});
// iOS Safari ignores touch-action for pinch; stop the page zooming under a thumb mid-game.
document.addEventListener('gesturestart', (e) => e.preventDefault());

function vibrate(ms: number | number[]): void {
  if (save.settings.haptics && 'vibrate' in navigator) navigator.vibrate(ms);
}

function onEvent(e: GameEvent): void {
  fx.handle(e);
  switch (e.type) {
    case 'hit':
      bumpedBy[e.by] += 1;
      sfx.play('hit');
      vibrate(80);
      break;
    case 'nearMiss':
      sfx.play('nearMiss');
      break;
    case 'coin':
      sfx.play('coin');
      break;
    case 'coffee':
      sfx.play('coffee');
      hud.say(t('Caffeinated! Faster and fully rested'), 2);
      break;
    case 'ping':
      if (Math.hypot(e.x - game.player.x, e.y - game.player.y) < 7) sfx.play('ping', (e.x - game.player.x) / 6);
      break;
    case 'honk':
      sfx.play('honk', (e.x - game.player.x) / 7);
      break;
    case 'trainLeft':
      sfx.play('trainLeft');
      hud.say(t('You missed it! Next train in 25 seconds'), 2.6);
      break;
    case 'announcement':
      sfx.play('announce');
      hud.say(t('Platform change! Everyone but you is about to turn round'), 2.8, true);
      break;
    case 'crowdTurns':
      sfx.play('ping');
      break;
    case 'exhausted':
      hud.say(t('Out of breath!'), 1.4);
      break;
    case 'liftStart':
      hud.say(t('Lift: doors closing...'), 2.2);
      break;
    case 'liftEnd':
      sfx.play('lift');
      break;
    case 'wrongWay':
      sfx.play('wrong');
      hud.say(t('Dead end! Wrong platform. Turn back'), 2.8);
      break;
    case 'won':
      sfx.play('win');
      endTimer = 0.9;
      break;
    case 'dead':
      sfx.play('dead');
      vibrate(250);
      endTimer = 1.3;
      break;
  }
}

function routeProgress(): number {
  return Math.max(0, Math.min(100, Math.round(100 * (1 - game.player.y / level.height))));
}

function logAttempt(outcome: Outcome): void {
  save.log = recordAttempt(save.log, {
    level: level.number,
    outcome,
    daily: dailyKey !== null,
    modifier: level.modifier,
    persona: level.persona,
    hearts: Math.max(0, game.player.hp),
    ...bumpedBy,
    seconds: Math.round(game.time),
    limit: level.timeLimit,
    progress: outcome === 'won' ? 100 : routeProgress(),
  });
}

function finish(): void {
  mode = 'over';
  controls.enabled = false;
  controls.release();
  shareText = '';
  sharePicture = null;
  save.stats.bumps += game.hits;
  save.stats.nearMisses += game.nearMisses;
  logAttempt(game.status === 'won' ? 'won' : 'lost');
  if (game.status === 'won') {
    const r = scoreResult(game);
    save.stats.commutes += 1;
    if (challenge) {
      const beaten = r.score > challenge.score;
      prepareShare(r, beaten ? `I beat a friend's score on Commute #${level.number}` : `I made Commute #${level.number}`, `Commute #${level.number}`);
      writeSave(save);
      screens.challengeWon(challenge, r);
      return;
    }
    save.bestLevel = Math.max(save.bestLevel, level.number);
    if (dailyKey) {
      recordDaily(save.daily, dailyKey, r.score);
      prepareShare(r, "I made today's commute", `Daily commute ${dailyKey}`);
      writeSave(save);
      // A day older than the last one recorded (clock set back) leaves that record alone, so show this run's score.
      screens.dailyWon(level, r, save.daily.streak, save.daily.scoreDay === dailyKey ? save.daily.score : r.score);
      return;
    }
    save.stars[level.number] = Math.max(save.stars[level.number] ?? 0, r.stars);
    save.run.level = level.number + 1;
    save.run.score += r.score;
    const newBest = save.run.score > save.highScore;
    save.highScore = Math.max(save.highScore, save.run.score);
    prepareShare(r, `I made Commute #${level.number}`, `Commute #${level.number}`);
    writeSave(save);
    screens.won(level, r, newBest);
  } else {
    const score = Math.round(game.score);
    const progress = routeProgress();
    if (challenge) {
      writeSave(save);
      screens.challengeLost(challenge, score, progress);
      return;
    }
    if (dailyKey) {
      writeSave(save);
      screens.dailyLost(score, progress);
      return;
    }
    save.walk = { required: stepsRequired(save.run.continues), pure: 0, zombie: 0, level: level.number, seed: level.seed, score, lock: null };
    writeSave(save);
    screens.lost(level, score, progress, save.walk, save.run, save.week.passes);
  }
}

let shareText = '';
let shareLink = '';
let sharePicture: File | null = null;

/** Gets everything ready while the result is on screen: iOS only opens the share sheet straight from the tap. */
function prepareShare(r: Result, claim: string, title: string): void {
  shareText = `${claim} in Phone Zombies Commute: ${r.stars} star${r.stars === 1 ? '' : 's'}, ${r.score} points. Same commute, your turn:`;
  shareLink = location.href.split('#')[0] + challengeHash({ level: level.number, seed: level.seed, modifier: level.modifier, score: r.score });
  const finished = game;
  void shareCard(finished, { title, result: r, steps: save.stats.steps, cap: outfitById(save.outfit).cap })
    .then((file) => {
      if (game === finished) sharePicture = file;
    })
    .catch(() => {
      // No picture: the text and link are still shared.
    });
}

async function shareResult(): Promise<void> {
  const files = sharePicture ? [sharePicture] : [];
  try {
    // With a picture attached some apps drop a separate link, so it goes in the text.
    if (files.length > 0 && navigator.canShare?.({ files })) await navigator.share({ files, text: `${shareText} ${shareLink}` });
    else await navigator.share({ title: 'Phone Zombies Commute', text: shareText, url: shareLink });
  } catch {
    // Cancelled, or sharing is not available: nothing to do.
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function showLock(walk: WalkRecord): void {
  screens.lockWaiting(walk, parseChallenge(location.hash) !== null);
}

/** Offers the commute in the page address, if there is one, and clears it so a reload does not offer it again. */
function openChallengeLink(): void {
  const found = parseChallenge(location.hash);
  if (!found || mode !== 'menu') return;
  // A locked walk comes first: until its check-in is over, the link stays in the address.
  if (save.walk?.lock) {
    showLock(save.walk);
    return;
  }
  history.replaceState(null, '', location.pathname + location.search);
  screens.challenge(found);
}
addEventListener('hashchange', openChallengeLink);

function backupFile(): File {
  return new File([exportSave(save)], `phone-zombies-commute-${dayKey()}.json`, { type: 'application/json' });
}

function reportFile(text: string): File {
  return new File([text], 'phone-zombies-commute-playtest.csv', { type: 'text/csv' });
}

function downloadFile(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Shares a file, or its text where the browser cannot share files. */
async function shareFile(file: File, title: string): Promise<void> {
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title });
    else await navigator.share({ title, text: await file.text() });
  } catch {
    // Cancelled.
  }
}

let live: LiveWalk | null = null;
let wantedLocation = false;
const walkScreen = new WalkScreen(appRoot);
walkScreen.onMilestone = () => {
  vibrate(40);
  sfx.play('tap');
};

function walkLive(): void {
  const walk = save.walk;
  if (!walk) return;
  sfx.unlock();
  // Live counting takes over from any lock-and-walk segment, including one still waiting on its first fix.
  walk.lock = null;
  let wasDone = false;
  let countedPure = walk.pure;
  let countedZombie = walk.zombie;
  const session = new LiveWalk(
    walk,
    save.gait,
    (view) => {
      walkScreen.update(view);
      if (view.phase === 'done' && !wasDone) {
        wasDone = true;
        sfx.play('win');
        vibrate([120, 60, 120]);
      }
    },
    () => {
      creditSteps(walk.pure - countedPure);
      save.stats.zombieSteps += walk.zombie - countedZombie;
      countedPure = walk.pure;
      countedZombie = walk.zombie;
      writeSave(save);
    },
  );
  live = session;
  mode = 'walk';
  screens.hide();
  walkScreen.show(stopLive, finishWalk);
  walkScreen.update({ phase: 'starting', pure: walk.pure, zombie: walk.zombie, required: walk.required, awake: true });
  void session.start().then((permission) => {
    if (live !== session || permission === 'granted') return;
    stopLive(
      permission === 'denied'
        ? 'Motion access was denied. Allow it in your browser settings, or lock your phone and walk instead.'
        : 'This device does not share motion sensors with the browser. Lock your phone and walk instead.',
    );
  });
}

function stopLive(message = ''): void {
  live?.stop();
  live = null;
  walkScreen.hide();
  mode = 'menu';
  const stroll = save.walk?.stroll;
  if (stroll) save.walk = null;
  writeSave(save);
  if (stroll) screens.stroll(save, message);
  else if (save.walk) screens.continueScreen(save.walk, save.run, save.week.passes, message);
  else toMenu();
}

async function walkLock(withLocation: boolean): Promise<void> {
  const walk = save.walk;
  if (!walk) return;
  sfx.unlock();
  wantedLocation = withLocation;
  const current = await beginLock(walk, withLocation);
  writeSave(save);
  // The player may have cancelled, given up or started walking while the location request was pending.
  if (!current || save.walk !== walk || !walk.lock || mode !== 'menu') return;
  showLock(walk);
}

let checkingIn = false;

async function doCheckIn(): Promise<void> {
  const walk = save.walk;
  if (!walk || checkingIn) return;
  checkingIn = true;
  const before = walk.pure;
  // A walk that starts on Sunday and is checked in on Monday belongs to Sunday's week.
  const setOff = new Date(Math.min(walk.lock?.at ?? Date.now(), Date.now()));
  let outcome: Awaited<ReturnType<typeof checkIn>>;
  try {
    outcome = await checkIn(walk, save.gait);
  } finally {
    checkingIn = false;
  }
  if (outcome.stale) return;
  creditSteps(walk.pure - before, setOff);
  writeSave(save);
  if (outcome.credit.steps > 0) sfx.play(walk.pure >= walk.required ? 'win' : 'coffee');
  screens.checkInResult(walk, outcome, save);
}

function finishWalk(): void {
  const walk = save.walk;
  live?.stop();
  live = null;
  walkScreen.hide();
  if (!walk || walk.stroll) {
    toMenu();
    return;
  }
  save.run.continues += 1;
  save.walk = null;
  writeSave(save);
  startCommute(walk.level, walk.seed);
}

function giveUp(): void {
  live?.stop();
  live = null;
  save.run.score += save.walk?.score ?? 0;
  save.highScore = Math.max(save.highScore, save.run.score);
  save.runs = recordRun(save.runs, { score: save.run.score, commutes: save.run.level - 1, day: dayKey() });
  save.run = { level: 1, score: 0, continues: 0 };
  save.walk = null;
  writeSave(save);
  toMenu();
}

function resize(): void {
  vp = computeViewport(innerWidth, innerHeight, devicePixelRatio);
  canvas.width = Math.round(vp.w * vp.dpr);
  canvas.height = Math.round(vp.h * vp.dpr);
  canvas.style.width = `${vp.w}px`;
  canvas.style.height = `${vp.h}px`;
  snapCamera = true;
}
addEventListener('resize', resize);
addEventListener('orientationchange', resize);
resize();

let acc = 0;
let last = performance.now();
/** Seconds until the nearest zombie next groans. */
let groanIn = 5;
/** Seconds until the next sign, crossing or door cue may sound. */
let cueIn = 0;
const GROAN_RANGE = 6;
function frame(now: number): void {
  if (mode === 'walk') {
    last = now;
    requestAnimationFrame(frame);
    return;
  }
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (mode === 'playing') {
    // Once the run is decided there is nothing left to simulate: freeze the clock and the picture.
    if (game.status === 'playing') acc += dt;
    else acc = 0;
    while (acc >= STEP && game.status === 'playing') {
      step(game, controls.read());
      acc -= STEP;
      for (const e of game.events) onEvent(e);
      game.events.length = 0;
    }
    hud.update(game, dt);
    if (game.status === 'playing' && save.settings.audioCues) {
      cueIn -= dt;
      if (cueIn <= 0) {
        const cue = cueFor(game);
        if (cue) sfx.play(cue.name, cue.pan);
        cueIn = cue?.gap ?? 0.2;
      }
    }
    if (game.status === 'playing') {
      groanIn -= dt;
      if (groanIn <= 0) {
        const z = nearestWithin(game.zombies, game.player.x, game.player.y, GROAN_RANGE);
        if (z) sfx.play('groan', Math.max(-1, Math.min(1, (z.x - game.player.x) / GROAN_RANGE)));
        groanIn = z ? 4 + Math.random() * 5 : 1;
      }
    }
    if (game.status !== 'playing') {
      endTimer -= dt;
      if (endTimer <= 0) finish();
    }
  } else if (mode === 'menu') {
    // Keep the world alive behind the menu.
    acc += dt;
    while (acc >= STEP) {
      step(game, { dx: 0, dy: 0, sprint: false });
      acc -= STEP;
      game.events.length = 0;
    }
  }
  // Music only while a commute is actually being played: paused, menus and the end screens are quiet.
  sfx.music(mode === 'playing' && game.status === 'playing' ? dangerLevel(game.player.hp, MAX_HP, game.timeLeft) : null);
  fx.update(dt);
  updateCamera(cam, game, vp, dt, snapCamera);
  snapCamera = false;
  const alpha = (mode === 'playing' && game.status === 'playing') || mode === 'menu' ? acc / STEP : 1;
  drawGame(ctx, game, cam, vp, alpha, fx, controls.stick, now / 1000);
  requestAnimationFrame(frame);
}

toMenu();
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // A new version took over. Never reload mid-run; offer it on the menu instead.
    if (!hadController) return;
    updateReady = true;
    screens.offerUpdate(save);
  });
  addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {});
  });
}
