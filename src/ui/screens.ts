import type { Challenge } from '../game/challenge';
import { currentStreak, dailyModifier, dayKey } from '../game/daily';
import { MODIFIERS } from '../game/modifiers';
import { OUTFITS, isUnlocked } from '../game/outfits';
import { PERSONAS } from '../game/personas';
import { playtestReport, summarize } from '../game/playlog';
import { ANNOUNCEMENTS_FROM, DANCERS_FROM, PRAMS_FROM } from '../game/level';
import type { Level } from '../game/types';
import { t, tn } from '../i18n';
import type { Result } from '../game/sim';
import type { Run, Save, Settings, WalkRecord } from '../platform/storage';
import type { CalibrationEnd } from '../walk/calibrate';
import { CALIBRATION_STEPS, MAX_HEIGHT, MIN_HEIGHT, pace } from '../walk/gait';
import type { CheckInOutcome } from '../walk/lock';
import { currentWeek, MAX_PASSES, WEEKLY_GOAL } from '../walk/week';

export interface ScreenActions {
  play(): void;
  resume(): void;
  quit(): void;
  next(): void;
  setSetting(key: keyof Settings, value: boolean): void;
  reset(): void;
  reload(): void;
  walkLive(): void;
  walkLock(withLocation: boolean): void;
  checkIn(): void;
  keepWalking(): void;
  cancelLock(): void;
  finishWalk(): void;
  /** Opens the weekly walk screen. */
  stroll(): void;
  strollLive(): void;
  strollLock(withLocation: boolean): void;
  /** Continue without walking now, with a pass earned by walking earlier. */
  usePass(): void;
  giveUp(): void;
  playDaily(): void;
  share(): void;
  /** False if there is no picture to save, because it is still being drawn or the browser cannot draw it. */
  savePicture(): boolean;
  /** Resolves to whether the link really reached the clipboard. */
  copyLink(): Promise<boolean>;
  playChallenge(c: Challenge): void;
  setOutfit(id: string): void;
  importBackup(text: string): boolean;
  copyBackup(): void;
  downloadBackup(): void;
  shareBackup(): void;
  /** Resolves to whether the text really reached the clipboard. */
  copyReport(text: string): Promise<boolean>;
  downloadReport(text: string): void;
  shareReport(text: string): void;
  clearLog(): void;
  /** Call straight from a tap: iOS asks for motion access then. */
  measurePace(onSteps: (steps: number) => void, onEnd: (end: CalibrationEnd) => void): void;
  stopMeasuring(): void;
  setHeight(cm: number | null): void;
  resetGait(): void;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function starRow(n: number): string {
  return `<span class="stars" role="img" aria-label="${esc(t('{n} of 3 stars', { n }))}">${[1, 2, 3].map((i) => `<span class="star${i <= n ? ' on' : ''}" aria-hidden="true">★</span>`).join('')}</span>`;
}

const TOGGLES: readonly (readonly [keyof Settings, string])[] = [
  ['sound', 'Sound effects'],
  ['music', 'Music'],
  ['haptics', 'Vibration'],
  ['leftHanded', 'Left-handed layout'],
  ['oneHanded', 'One-handed: double-tap and hold to run'],
  ['bigControls', 'Larger controls'],
  ['largeText', 'Larger text'],
  ['colorSafe', 'Colour-blind-safe colours'],
  ['audioCues', 'Sound cues for signs, crossings and doors'],
];

function passButton(passes: number): string {
  return passes > 0 ? `<button class="btn" data-action="pass">${t('Use a free continue ({n} left, earned by walking)', { n: passes })}</button>` : '';
}

const TIPS = [
  'Drag anywhere to walk. Hold RUN to hurry (double-tap and hold in one-handed mode), but it tires you out.',
  'Wait for the signal to say walk. Cars do not care about your schedule.',
  'Phones light up before their owners stop dead. Watch for the red "!".',
  'Streams of commuters cross the station hall. Time your gap.',
  'Brush past a zombie without touching to score an "Excuse me!" combo.',
  'Grab the coffee for a speed boost and a full tank.',
  'Stairs are slow and tiring. Escalators are fast, until someone stands on the left. The lift is slow but sure, if it works.',
  'Signs point the way to your platform. Some are in the local language only, and some are missing. A coloured line on the floor may help.',
  'Prams are slow, but they take up twice the room. Go round early.',
  'Anyone in pink headphones zigzags to the beat, one step each way. Learn the rhythm.',
  'When the loudspeaker chimes, the whole hall is about to turn round. Your platform has not changed.',
];

/** What is new on this commute, if anything. Shown whoever you are playing as. */
const NEWCOMER_TIPS: Record<number, string | undefined> = {
  [PRAMS_FROM]: TIPS[8],
  [DANCERS_FROM]: TIPS[9],
  [ANNOUNCEMENTS_FROM]: TIPS[10],
};

function tipsFor(level: Level): string[] {
  const newcomer = NEWCOMER_TIPS[level.number];
  if (!newcomer) return [tipFor(level)];
  return level.persona === 'commuter' ? [newcomer] : [PERSONAS[level.persona].blurb, newcomer];
}

function tipFor(level: Level): string {
  if (level.persona !== 'commuter') return PERSONAS[level.persona].blurb;
  if (level.number === 2) return TIPS[6] as string;
  if (level.number === 3) return TIPS[7] as string;
  if (level.signMode === 'missing') return 'Signs can go missing. Look for a coloured guidance line on the floor, or pick by elimination.';
  return TIPS[(level.number - 1) % TIPS.length] as string;
}

/** A real backup is a few kilobytes; refuse anything far larger before reading it into memory. */
const MAX_BACKUP_BYTES = 512 * 1024;

/** Full-screen overlays (menu, briefing, pause, results). Plain DOM, so it is accessible by default. */
export class Screens {
  private onClick: (action: string, el: HTMLElement) => void = () => {};
  /** Counts screens shown, so a slow async handler can tell the player has moved on. */
  private shown = 0;
  /** The value of `shown` for the last time the menu was drawn. */
  private menuShown = 0;
  private updateWaiting = false;

  constructor(private readonly root: HTMLElement, private readonly actions: ScreenActions, private build: string) {
    root.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (target) this.onClick(target.dataset.action ?? '', target);
    });
    root.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.setting) this.actions.setSetting(t.dataset.setting as keyof Settings, t.checked);
    });
  }

  get visible(): boolean {
    return this.root.classList.contains('open');
  }

  hide(): void {
    this.root.classList.remove('open');
    this.root.innerHTML = '';
  }

  private show(html: string, handlers: Record<string, (el: HTMLElement) => void>, dim = true): void {
    this.shown += 1;
    // Whatever replaces the measuring screen, a measurement nobody is watching must not go on to change the pace.
    this.actions.stopMeasuring();
    this.root.innerHTML = html;
    this.root.classList.add('open');
    this.root.classList.toggle('dim', dim);
    this.onClick = (action, el) => handlers[action]?.(el);
    this.root.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
  }

  /** A new version is ready: say so on the menu, now if it is showing and otherwise when the player gets back to it. */
  offerUpdate(save: Save): void {
    this.updateWaiting = true;
    if (this.visible && this.menuShown === this.shown) this.menu(save, true);
  }

  menu(save: Save, updateReady: boolean): void {
    const n = save.run.level;
    const walk = save.walk;
    const inRun = save.run.level > 1 || save.run.score > 0;
    const stats = save.highScore > 0 ? `<p class="muted">${t('Best run <b>{score}</b> &middot; Furthest commute <b>{n}</b>', { score: save.highScore, n: save.bestLevel })}</p>` : '';
    const runLine = inRun ? `<p class="muted">${t('Run score <b>{score}</b> &middot; Continues used <b>{n}</b>', { score: save.run.score, n: save.run.continues })}</p>` : '';
    const today = dayKey();
    const streak = currentStreak(save.daily, today);
    const twist = dailyModifier(today);
    const dailyLabel =
      save.daily.last === today
        ? t('Daily commute done &middot; streak {n}', { n: streak })
        : streak > 0
          ? t('Daily commute &middot; keep your {n}-day streak', { n: streak })
          : `${t('Daily commute')}${twist ? ` &middot; ${t(MODIFIERS[twist].name)}` : ''}`;
    const week = currentWeek(save.week);
    const weekLabel = week.rewarded ? t('Weekly walk done &middot; {steps}', { steps: week.steps }) : t('Weekly walk &middot; {steps}/{goal}', { steps: week.steps, goal: WEEKLY_GOAL });
    const primary = walk
      ? `<button class="btn primary" data-action="walk" data-autofocus>${t('Walk to continue ({done}/{needed})', { done: walk.pure, needed: walk.required })}</button>`
      : `<button class="btn primary" data-action="play" data-autofocus>${n === 1 && !inRun ? t('Start commuting') : t('Commute #{n}', { n })}</button>`;
    this.show(
      `<div class="card menu">
        <p class="eyebrow">${t('An arcade commute')}</p>
        <h1>Phone Zombies <span>Commute</span></h1>
        <p class="lede">${t('Cross the city to your train. Everyone else is staring at a phone. Don&rsquo;t get bumped. Don&rsquo;t become one of them.')}</p>
        ${primary}
        <button class="btn" data-action="daily">${dailyLabel}</button>
        ${walk ? '' : `<button class="btn" data-action="stroll">${weekLabel}</button>`}
        <div class="row">
          <button class="btn" data-action="how">${t('How to play')}</button>
          <button class="btn" data-action="stats">${t('Stats')}</button>
          <button class="btn" data-action="settings">${t('Settings')}</button>
        </div>
        ${runLine}${stats}
        ${updateReady || this.updateWaiting ? `<button class="btn banner" data-action="reload">${t('New version ready. Tap to reload')}</button>` : ''}
      </div>`,
      {
        play: () => this.actions.play(),
        walk: () => this.continueScreen(save.walk as WalkRecord, save.run, save.week.passes),
        stroll: () => this.actions.stroll(),
        daily: () => this.actions.playDaily(),
        stats: () => this.stats(save, updateReady),
        how: () => this.how(save, updateReady),
        settings: () => this.settings(save, updateReady),
        reload: () => this.actions.reload(),
      },
    );
    this.menuShown = this.shown;
  }

  private how(save: Save, updateReady: boolean): void {
    this.show(
      `<div class="card">
        <h2>${t('How to play')}</h2>
        <ul class="tips">${TIPS.map((tip) => `<li>${esc(t(tip))}</li>`).join('')}</ul>
        <p class="muted">${t('Run out of hearts and you can only continue by taking a real walk, phone in your pocket. The further into a run, the longer the walk.')}</p>
        <button class="btn primary" data-action="back" data-autofocus>${t('Back')}</button>
      </div>`,
      { back: () => this.menu(save, updateReady) },
    );
  }

  settings(save: Save, updateReady: boolean): void {
    const s = save.settings;
    this.show(
      `<div class="card wide">
        <h2>${t('Settings')}</h2>
        <div class="toggles">
          ${TOGGLES.map(([key, label]) => `<label class="toggle"><input type="checkbox" data-setting="${key}" ${s[key] ? 'checked' : ''} /> <span>${t(label)}</span></label>`).join('')}
        </div>
        <div class="actions">
          <button class="btn" data-action="outfit">${t('Outfit')}</button>
          <button class="btn" data-action="gait">${t('My walk')}</button>
          <button class="btn" data-action="backup">${t('Back up or restore progress')}</button>
          <button class="btn" data-action="report">${t('Playtest report')}</button>
          <button class="btn danger" data-action="reset">${t('Reset progress')}</button>
        </div>
        <p class="muted build">${t('Build {build}', { build: esc(this.build) })}</p>
        <button class="btn primary" data-action="back" data-autofocus>${t('Back')}</button>
      </div>`,
      {
        back: () => this.menu(save, updateReady),
        outfit: () => this.outfits(save, updateReady),
        gait: () => this.gait(save, updateReady),
        backup: () => this.backup(save, updateReady),
        report: () => this.report(save, updateReady),
        reset: (el) => {
          if (el.dataset.armed) this.actions.reset();
          else {
            el.dataset.armed = '1';
            el.textContent = t('Tap again to erase everything');
          }
        },
      },
    );
  }

  briefing(level: Level): void {
    const persona = PERSONAS[level.persona];
    const twist = level.modifier ? MODIFIERS[level.modifier] : null;
    const who = level.persona === 'commuter' ? '' : `<p class="persona"><b>${t('Today you are:')}</b> ${esc(t(persona.name))}</p>`;
    this.show(
      `<div class="card">
        <p class="eyebrow">${t('Commute #{n}', { n: level.number })}</p>
        <h2>${esc(level.from)} <span class="arrow" aria-label="${esc(t('to'))}">&rarr;</span> ${esc(level.to)}</h2>
        <p class="lede">${t('Your train leaves from <b>Platform {platform}</b>, <b>Car {car}</b>. The doors close in <b>{seconds} seconds</b>.', { platform: level.platform, car: level.car, seconds: level.timeLimit })}</p>
        ${twist ? `<p class="persona"><b>${esc(t(twist.name))}:</b> ${esc(t(twist.blurb))}</p>` : ''}
        ${who}
        ${tipsFor(level).map((tip) => `<p class="tip">${esc(t(tip))}</p>`).join('')}
        <button class="btn primary" data-action="go" data-autofocus>${t('Go!')}</button>
      </div>`,
      { go: () => this.actions.resume() },
    );
  }

  pause(): void {
    this.show(
      `<div class="card">
        <h2>${t('Paused')}</h2>
        <button class="btn primary" data-action="resume" data-autofocus>${t('Resume')}</button>
        <button class="btn" data-action="quit">${t('Quit to menu')}</button>
      </div>`,
      { resume: () => this.actions.resume(), quit: () => this.actions.quit() },
    );
  }

  /** The share sheet where there is one; otherwise the same picture and link by other means. */
  private shareButtons(): string {
    return 'share' in navigator
      ? `<button class="btn" data-action="share">${t('Share and challenge a friend')}</button>`
      : `<div class="row"><button class="btn" data-action="copyLink">${t('Copy challenge link')}</button>
         <button class="btn" data-action="picture">${t('Save picture')}</button></div>`;
  }

  private shareHandlers(): Record<string, (el: HTMLElement) => void> {
    return {
      share: () => this.actions.share(),
      picture: (el) => {
        el.textContent = this.actions.savePicture() ? t('Saved') : t('No picture yet');
      },
      copyLink: async (el) => {
        el.textContent = (await this.actions.copyLink()) ? t('Copied') : t('Could not copy');
      },
    };
  }

  /** Opened from a friend's link. */
  challenge(c: Challenge): void {
    const twist = c.modifier ? ` &middot; ${MODIFIERS[c.modifier].name}` : '';
    this.show(
      `<div class="card">
        <p class="eyebrow">Commute #${c.level}${twist}</p>
        <h2>A friend dares you</h2>
        <p class="lede">They made this commute with</p>
        <p class="score-big">${c.score}</p>
        <p class="muted">${c.sameCity ? 'Same streets, same zombies, same train.' : 'The city has changed a little since, so it is not exactly the same commute.'} It does not affect your own run.</p>
        <button class="btn primary" data-action="go" data-autofocus>Beat it</button>
        <button class="btn" data-action="quit">Not now</button>
      </div>`,
      { go: () => this.actions.playChallenge(c), quit: () => this.actions.quit() },
    );
  }

  challengeWon(c: Challenge, r: Result): void {
    const diff = r.score - c.score;
    this.show(
      `<div class="card">
        <p class="eyebrow">Challenge, Commute #${c.level}</p>
        <h2>${diff > 0 ? 'You beat them!' : diff === 0 ? 'A dead heat!' : 'You made the train!'}</h2>
        ${starRow(r.stars)}
        <p class="score-big">${r.score}</p>
        <p class="muted">${diff > 0 ? `${diff} more than their ${c.score}` : diff === 0 ? `Exactly their ${c.score}` : `${-diff} short of their ${c.score}`}</p>
        ${this.shareButtons()}
        <button class="btn" data-action="again">Play it again</button>
        <button class="btn primary" data-action="quit" data-autofocus>${t('Menu')}</button>
      </div>`,
      { ...this.shareHandlers(), again: () => this.actions.playChallenge(c), quit: () => this.actions.quit() },
      false,
    );
  }

  challengeLost(c: Challenge, score: number, progress: number): void {
    this.show(
      `<div class="card">
        <p class="eyebrow">Challenge, Commute #${c.level}</p>
        <h2>${t('Phone-zombified!')}</h2>
        <p class="lede">You covered ${progress}% of the way (${score} points). The score to beat is still ${c.score}.</p>
        <button class="btn primary" data-action="again" data-autofocus>Try again</button>
        <button class="btn" data-action="quit">${t('Menu')}</button>
      </div>`,
      { again: () => this.actions.playChallenge(c), quit: () => this.actions.quit() },
      false,
    );
  }

  won(level: Level, r: Result, newBest: boolean): void {
    this.show(
      `<div class="card">
        <p class="eyebrow">${t('Commute #{n} complete', { n: level.number })}</p>
        <h2>${t('You made the train!')}</h2>
        ${starRow(r.stars)}
        <p class="score-big">${r.score}${newBest ? ' <span class="badge">' + t('New best') + '</span>' : ''}</p>
        <p class="muted">${t('Time bonus {time} &middot; Hearts bonus {hearts}', { time: r.timeBonus, hearts: r.heartBonus })}</p>
        <button class="btn primary" data-action="next" data-autofocus>${t('Next commute')}</button>
        ${this.shareButtons()}
        <button class="btn" data-action="quit">${t('Menu')}</button>
      </div>`,
      { next: () => this.actions.next(), ...this.shareHandlers(), quit: () => this.actions.quit() },
      false,
    );
  }

  lost(level: Level, score: number, progress: number, walk: WalkRecord, run: Run, passes: number): void {
    this.show(
      `<div class="card">
        <p class="eyebrow">${t('Commute #{n}', { n: level.number })}</p>
        <h2>${t('Phone-zombified!')}</h2>
        <p class="lede">${t('You got bumped one time too many and ended up staring at your screen like everybody else. You covered {percent}% of the way ({score} points).', { percent: progress, score })}</p>
        <button class="btn primary" data-action="walk" data-autofocus>${t('Walk to continue')}</button>
        ${passButton(passes)}
        <button class="btn" data-action="giveUp">${t('Give up and start a new run')}</button>
      </div>`,
      { walk: () => this.continueScreen(walk, run, passes), pass: () => this.actions.usePass(), giveUp: () => this.giveUpConfirm(walk, run, passes) },
      false,
    );
  }

  private giveUpConfirm(walk: WalkRecord, run: Run, passes: number): void {
    this.show(
      `<div class="card">
        <h2>${t('Give up this run?')}</h2>
        <p class="lede">${t('Your run score of <b>{score}</b> is banked, and you start again from Commute 1.', { score: run.score + walk.score })}</p>
        <button class="btn danger" data-action="yes" data-autofocus>${t('Yes, start a new run')}</button>
        <button class="btn" data-action="no">${t('Back')}</button>
      </div>`,
      { yes: () => this.actions.giveUp(), no: () => this.continueScreen(walk, run, passes) },
    );
  }

  continueScreen(walk: WalkRecord, run: Run, passes: number, message = ''): void {
    if (walk.lock) {
      this.lockWaiting(walk);
      return;
    }
    const left = walk.required - walk.pure;
    const pct = Math.round((100 * walk.pure) / walk.required);
    const ready = left <= 0;
    this.show(
      `<div class="card walkcard">
        <p class="eyebrow">Continue #${run.continues + 1}</p>
        <h2>${ready ? 'You walked it off!' : 'Take a real walk'}</h2>
        ${message ? `<p class="notice" role="alert">${esc(message)}</p>` : ''}
        ${
          ready
            ? '<p class="lede">All the steps are in. Phone out, commuter. Your train is waiting.</p>'
            : `<p class="lede">Walk <b>${left}</b> more pure steps. Pure means no phone use: not looking at it, not touching it. Zombie steps don&rsquo;t count.</p>`
        }
        <div class="meter" role="img" aria-label="${walk.pure} of ${walk.required} pure steps"><div class="meter-fill" style="width:${pct}%"></div></div>
        ${walk.zombie > 0 ? `<p class="muted">Zombie steps so far: ${walk.zombie} (not counted)</p>` : ''}
        ${
          ready
            ? '<button class="btn primary" data-action="finish" data-autofocus>Back to the commute</button>'
            : `<button class="btn primary" data-action="live" data-autofocus>Walk with the screen on</button>
               <p class="muted small">Pocket the phone. Steps are counted live; the screen stays on and goes black.</p>
               <button class="btn" data-action="lock">Lock my phone and walk</button>
               <p class="muted small">Check in when you&rsquo;re back. Counts the time the screen was off.</p>
               <label class="toggle small"><input type="checkbox" id="loc" /> <span>Verify with my location for full credit (optional, stays on this phone)</span></label>`
        }
        ${ready ? '' : passButton(passes)}
        <button class="btn quiet" data-action="giveUp">${t('Give up and start a new run')}</button>
      </div>`,
      {
        live: () => this.actions.walkLive(),
        lock: () => this.actions.walkLock((this.root.querySelector<HTMLInputElement>('#loc')?.checked) ?? false),
        finish: () => this.actions.finishWalk(),
        pass: () => this.actions.usePass(),
        giveUp: () => this.giveUpConfirm(walk, run, passes),
      },
    );
  }

  /** A walk with no commute waiting on it, towards the weekly goal. */
  stroll(save: Save, message = ''): void {
    const week = currentWeek(save.week);
    const pct = Math.min(100, Math.round((100 * week.steps) / WEEKLY_GOAL));
    const held = week.passes > 0 ? `<p class="muted">Free continues in hand: <b>${week.passes}</b>${week.passes >= MAX_PASSES ? ', the most you can hold. Use one to make room' : ''}</p>` : '';
    this.show(
      `<div class="card walkcard">
        <p class="eyebrow">Weekly walk</p>
        <h2>${week.rewarded ? 'Goal reached!' : 'Walk before you need to'}</h2>
        ${message ? `<p class="notice" role="alert">${esc(message)}</p>` : ''}
        <p class="lede">${
          week.rewarded
            ? 'That is this week&rsquo;s walk done. More steps still unlock caps, and the count starts again on Monday.'
            : `Walk <b>${WEEKLY_GOAL}</b> real steps in a week, about 20 minutes, and earn a free continue. The walks you take to keep a run alive count too.`
        }</p>
        <div class="meter" role="img" aria-label="${week.steps} of ${WEEKLY_GOAL} steps this week"><div class="meter-fill" style="width:${pct}%"></div></div>
        <p class="muted">${week.steps}/${WEEKLY_GOAL} steps this week</p>
        ${held}
        <button class="btn primary" data-action="live" data-autofocus>Walk with the screen on</button>
        <button class="btn" data-action="lock">Lock my phone and walk</button>
        <label class="toggle small"><input type="checkbox" id="loc" /> <span>Verify with my location for full credit (optional, stays on this phone)</span></label>
        <button class="btn quiet" data-action="quit">${t('Menu')}</button>
      </div>`,
      {
        live: () => this.actions.strollLive(),
        lock: () => this.actions.strollLock(this.root.querySelector<HTMLInputElement>('#loc')?.checked ?? false),
        quit: () => this.actions.quit(),
      },
    );
  }

  lockWaiting(walk: WalkRecord, challengeWaiting = false): void {
    const lock = walk.lock;
    const away = lock ? Math.round((lock.hiddenMs + (lock.hiddenAt !== null ? Date.now() - lock.hiddenAt : 0)) / 60000) : 0;
    this.show(
      `<div class="card walkcard">
        <p class="eyebrow">Lock and walk</p>
        <h2>${away >= 1 ? 'Welcome back!' : 'Lock it and go'}</h2>
        <p class="lede">${
          away >= 1
            ? `Your screen was off for about <b>${away} min</b>. Tap check in to bank it.`
            : 'Lock your phone, put it away, and go for a walk. Open the app again when you want to check in.'
        }</p>
        <p class="muted">${walk.pure}/${walk.required} steps so far${lock?.locate ? ' &middot; location check on' : ''}</p>
        ${challengeWaiting ? '<p class="tip">Your friend&rsquo;s challenge will be waiting at the menu after this walk.</p>' : ''}
        <button class="btn primary" data-action="checkin" data-autofocus>Check in</button>
        <button class="btn" data-action="cancel">Cancel this walk</button>
      </div>`,
      { checkin: () => this.actions.checkIn(), cancel: () => this.actions.cancelLock() },
    );
  }

  checkInResult(walk: WalkRecord, o: CheckInOutcome, save: Save): void {
    const c = o.credit;
    const done = walk.pure >= walk.required;
    // Steps from a walk that began before Monday went to that week, so show that one.
    const thisWeek = currentWeek(save.week);
    const earlier = c.steps > 0 && thisWeek.monday !== save.week.monday;
    const weekLine = `${(earlier ? save.week : thisWeek).steps}/${WEEKLY_GOAL} steps ${earlier ? 'in the week you set off' : 'this week'}`;
    const line =
      c.reason === 'vehicle'
        ? 'That looked like a bike, a car or a train, not a walk. No steps this time.'
        : c.reason === 'too short'
          ? 'You were away less than 20 seconds. Walk a bit longer, then check in.'
          : `Counted <b>${c.steps}</b> steps${c.verified ? ' (verified by your location)' : ' (honour system: time away at a discount)'}.`;
    this.show(
      `<div class="card walkcard">
        <p class="eyebrow">Checked in</p>
        <h2>${done && !walk.stroll ? 'You walked it off!' : c.steps > 0 ? 'Nice walk' : 'No steps this time'}</h2>
        <p class="lede">${line}</p>
        ${o.locationFailed ? '<p class="muted">We could not get a location fix, so this counted as an honour-system walk.</p>' : ''}
        <p class="muted">${walk.stroll ? `${weekLine}${save.week.passes > 0 ? ` &middot; free continues in hand: ${save.week.passes}` : ''}` : `${walk.pure}/${walk.required} pure steps`}</p>
        ${
          walk.stroll
            ? '<button class="btn primary" data-action="quit" data-autofocus>Menu</button><button class="btn" data-action="again">Keep walking</button>'
            : done
            ? '<button class="btn primary" data-action="finish" data-autofocus>Back to the commute</button>'
            : '<button class="btn primary" data-action="again" data-autofocus>Keep walking</button><button class="btn" data-action="more">Other options</button>'
        }
      </div>`,
      {
        finish: () => this.actions.finishWalk(),
        again: () => this.actions.keepWalking(),
        more: () => this.continueScreen(walk, save.run, save.week.passes),
        quit: () => this.actions.quit(),
      },
    );
  }

  stats(save: Save, updateReady: boolean): void {
    const st = save.stars;
    const stars = Object.values(st).reduce((a, b) => a + b, 0);
    const unlocked = OUTFITS.filter((o) => isUnlocked(o, save.stats.steps)).length;
    const row = (label: string, value: string | number): string => `<div class="stat"><dt>${label}</dt><dd>${value}</dd></div>`;
    this.show(
      `<div class="card">
        <h2>Stats</h2>
        <p class="lede">You have walked <b>${save.stats.steps}</b> real steps to keep your runs alive.</p>
        <dl class="stats">
          ${row('Best run', save.highScore)}
          ${row('Furthest commute', save.bestLevel)}
          ${row('Commutes made', save.stats.commutes)}
          ${row('Stars', stars)}
          ${row('Bumps taken', save.stats.bumps)}
          ${row('&ldquo;Excuse me!&rdquo; near misses', save.stats.nearMisses)}
          ${row('Zombie steps (not counted)', save.stats.zombieSteps)}
          ${row('Best daily streak', save.daily.bestStreak)}
          ${row('Outfits unlocked', `${unlocked} / ${OUTFITS.length}`)}
        </dl>
        ${this.runsList(save)}
        <button class="btn primary" data-action="back" data-autofocus>${t('Back')}</button>
      </div>`,
      { back: () => this.menu(save, updateReady) },
    );
  }

  /** The best finished runs on this device, plus the run in progress. */
  private runsList(save: Save): string {
    const item = (label: string, score: number, commutes: number): string =>
      `<li><span>${label}<small class="muted">${tn(commutes, '{n} commute', '{n} commutes')}</small></span><b>${score}</b></li>`;
    const rows = save.runs.map((r, i) => item(`<span aria-hidden="true">${i + 1}.</span> ${r.day ? esc(r.day) : 'Earlier'}`, r.score, r.commutes));
    if (save.run.score > 0) rows.push(item('Now', save.run.score, save.run.level - 1));
    if (rows.length === 0) return '';
    return `<h3>Best runs</h3><ol class="runs" role="list">${rows.join('')}</ol>`;
  }

  outfits(save: Save, updateReady: boolean): void {
    const steps = save.stats.steps;
    this.show(
      `<div class="card">
        <h2>Outfit</h2>
        <p class="muted">New caps unlock as you walk for real. You have walked <b>${steps}</b> steps.</p>
        <div class="outfits">${OUTFITS.map((o) => {
          const open = isUnlocked(o, steps);
          const on = save.outfit === o.id;
          return `<button class="btn outfit${on ? ' on' : ''}" data-action="pick" data-id="${o.id}" ${open ? '' : 'disabled'} aria-pressed="${on}">
            <span class="swatch" style="background:${o.cap}" aria-hidden="true"></span>
            <span>${esc(o.name)}<small>${open ? (on ? 'Wearing' : 'Tap to wear') : `Walk ${o.steps - steps} more steps`}</small></span>
          </button>`;
        }).join('')}</div>
        <button class="btn primary" data-action="back" data-autofocus>${t('Back')}</button>
      </div>`,
      {
        pick: (el) => {
          this.actions.setOutfit(el.dataset.id ?? 'orange');
          this.outfits(save, updateReady);
        },
        back: () => this.settings(save, updateReady),
      },
    );
  }

  backup(save: Save, updateReady: boolean, message = ''): void {
    this.show(
      `<div class="card">
        <h2>Back up progress</h2>
        <p class="muted">Safari can clear the storage of sites that are not on your home screen. Keep a copy somewhere safe.</p>
        <div class="row">
          <button class="btn" data-action="copy">Copy</button>
          <button class="btn" data-action="download">Save file</button>
          ${'share' in navigator ? '<button class="btn" data-action="shareFile">Share</button>' : ''}
        </div>
        <label class="field"><span>Restore from a backup</span>
          <textarea id="imp" rows="4" spellcheck="false" placeholder="Paste a backup here"></textarea></label>
        <label class="field"><span>or choose a backup file</span><input type="file" id="impfile" accept=".json,application/json" /></label>
        <button class="btn" data-action="import">Restore</button>
        ${message ? `<p class="notice" role="alert">${esc(message)}</p>` : ''}
        <button class="btn primary" data-action="back" data-autofocus>${t('Back')}</button>
      </div>`,
      {
        copy: () => this.actions.copyBackup(),
        download: () => this.actions.downloadBackup(),
        shareFile: () => this.actions.shareBackup(),
        import: async () => {
          const pasted = this.root.querySelector<HTMLTextAreaElement>('#imp')?.value ?? '';
          const file = this.root.querySelector<HTMLInputElement>('#impfile')?.files?.[0];
          const screen = this.shown;
          let text = pasted;
          if (file && file.size > MAX_BACKUP_BYTES) {
            this.backup(save, updateReady, 'That does not look like a Phone Zombies Commute backup.');
            return;
          }
          if (file) {
            try {
              text = await file.text();
            } catch {
              if (screen === this.shown) this.backup(save, updateReady, 'That file could not be read.');
              return;
            }
          }
          // The player may have gone back, reset progress or picked another file while it was being read.
          if (screen !== this.shown) return;
          if (file && this.root.querySelector<HTMLInputElement>('#impfile')?.files?.[0] !== file) return;
          if (this.actions.importBackup(text)) return;
          this.backup(save, updateReady, 'That does not look like a Phone Zombies Commute backup.');
        },
        back: () => this.settings(save, updateReady),
      },
    );
    // Restore uses one source. Typing clears the chosen file and choosing a file clears the text.
    const paste = this.root.querySelector<HTMLTextAreaElement>('#imp');
    const pick = this.root.querySelector<HTMLInputElement>('#impfile');
    paste?.addEventListener('input', () => {
      if (pick) pick.value = '';
    });
    pick?.addEventListener('change', () => {
      if (paste && pick.files?.length) paste.value = '';
    });
  }

  /** The player's own pace and step length, used to credit walks taken with the screen off. */
  gait(save: Save, updateReady: boolean, message = '', good = false): void {
    const { cadence, heightCm } = save.gait;
    const p = pace(save.gait);
    const usual = (own: boolean): string => (own ? '' : ' (typical)');
    this.show(
      `<div class="card">
        <h2>My walk</h2>
        <p class="muted">Used to work out your steps when the screen is off. Everyone starts with typical values; your own are fairer.</p>
        <dl class="stats">
          <div class="stat"><dt>Pace${usual(cadence !== null)}</dt><dd>${p.cadence} steps/min</dd></div>
          <div class="stat"><dt>Step length${usual(heightCm !== null)}</dt><dd>${Math.round(p.stride * 100)} cm</dd></div>
        </dl>
        ${message ? `<p class="notice${good ? ' good' : ''}" role="${good ? 'status' : 'alert'}">${esc(message)}</p>` : ''}
        <button class="btn" data-action="measure">Measure my pace</button>
        <label class="field"><span>Your height in cm (${MIN_HEIGHT} to ${MAX_HEIGHT}), to estimate your step length</span>
          <input id="height" type="number" inputmode="numeric" min="${MIN_HEIGHT}" max="${MAX_HEIGHT}" step="1" value="${heightCm ?? ''}" /></label>
        <button class="btn" data-action="height">Save height</button>
        ${cadence !== null || heightCm !== null ? '<button class="btn quiet" data-action="clear">Use typical values</button>' : ''}
        <button class="btn primary" data-action="back" data-autofocus>${t('Back')}</button>
      </div>`,
      {
        measure: () => this.measuring(save, updateReady),
        height: () => {
          const text = this.root.querySelector<HTMLInputElement>('#height')?.value.trim() ?? '';
          const cm = Number(text);
          if (text !== '' && !(cm >= MIN_HEIGHT && cm <= MAX_HEIGHT)) {
            this.gait(save, updateReady, `Enter a height between ${MIN_HEIGHT} and ${MAX_HEIGHT} cm.`);
            return;
          }
          this.actions.setHeight(text === '' ? null : cm);
          this.gait(save, updateReady, 'Saved.', true);
        },
        clear: () => {
          this.actions.resetGait();
          this.gait(save, updateReady);
        },
        back: () => this.settings(save, updateReady),
      },
    );
  }

  private measuring(save: Save, updateReady: boolean): void {
    this.show(
      `<div class="card walkcard">
        <h2>Walk normally</h2>
        <p class="lede">Leave the screen on, put the phone in your pocket and walk at your usual pace for about half a minute. It buzzes or chimes when it is done. If you stop, it starts again.</p>
        <div class="meter" aria-hidden="true"><div class="meter-fill" id="paceFill" style="width:0"></div></div>
        <p class="muted" id="paceStatus" role="status">Waiting for your first steps</p>
        <button class="btn" data-action="cancel" data-autofocus>Cancel</button>
      </div>`,
      {
        cancel: () => this.gait(save, updateReady),
      },
    );
    const screen = this.shown;
    const fill = this.root.querySelector<HTMLElement>('#paceFill');
    const status = this.root.querySelector<HTMLElement>('#paceStatus');
    this.actions.measurePace(
      (steps) => {
        if (fill) fill.style.width = `${Math.min(100, (100 * steps) / CALIBRATION_STEPS)}%`;
        // Every tenth step is plenty for a screen reader.
        if (status && steps % 10 === 0) status.textContent = steps === 0 ? 'You stopped. Start again when you are ready' : `${steps} of ${CALIBRATION_STEPS} steps`;
      },
      (end) => {
        if (screen !== this.shown) return;
        if ('cadence' in end) this.gait(save, updateReady, `Done: ${end.cadence} steps a minute.`, true);
        else
          this.gait(
            save,
            updateReady,
            {
              denied: 'Motion access was denied. Allow it in your browser settings to measure your pace.',
              unsupported: 'This device does not share motion sensors with the browser, so your pace cannot be measured here. Nothing was changed.',
              interrupted: 'Measuring stopped because the screen went off or you left the game. Keep the screen on and try again.',
            }[end.error],
          );
      },
    );
  }

  /** How recent commutes went, to send to whoever is tuning the game. Nothing is sent from here by itself. */
  report(save: Save, updateReady: boolean, message = ''): void {
    const rows = summarize(save.log);
    const text = playtestReport(save.log, this.build);
    const empty = save.log.length === 0;
    const quits = save.log.filter((a) => a.outcome === 'quit').length;
    this.show(
      `<div class="card">
        <h2>Playtest report</h2>
        <p class="muted">How your recent commutes went (${save.log.length} logged): level, result, hearts, bumps and time. No name, dates or location. It stays on this device unless you send it to someone.</p>
        ${
          rows.length
            ? `<table class="report"><thead><tr><th scope="col">Commute</th><th scope="col">Tries</th><th scope="col">Made it</th><th scope="col">Bumps</th></tr></thead>
               <tbody>${rows.map((r) => `<tr><th scope="row">#${r.level}</th><td>${r.attempts}</td><td>${Math.round((100 * r.wins) / r.attempts)}%</td><td>${r.bumps}</td></tr>`).join('')}</tbody></table>`
            : empty
              ? '<p class="lede">Nothing yet. Play a commute or two, then come back.</p>'
              : ''
        }
        ${quits ? `<p class="muted">${quits} quit part-way: in the export, but not in ${rows.length ? 'the table' : 'a table, because there is nothing to compare yet'}.</p>` : ''}
        ${message ? `<p class="notice good" role="status">${esc(message)}</p>` : ''}
        ${
          empty
            ? ''
            : `<div class="row">
                <button class="btn" data-action="copy">Copy</button>
                <button class="btn" data-action="download">Save file</button>
                ${'share' in navigator ? '<button class="btn" data-action="share">Share</button>' : ''}
              </div>
              <button class="btn quiet" data-action="clear">Clear this log</button>`
        }
        <button class="btn primary" data-action="back" data-autofocus>${t('Back')}</button>
      </div>`,
      {
        copy: async () => {
          const screen = this.shown;
          const ok = await this.actions.copyReport(text);
          if (screen === this.shown) this.report(save, updateReady, ok ? 'Copied. Paste it into a message.' : 'Could not copy. Try "Save file" instead.');
        },
        download: () => this.actions.downloadReport(text),
        share: () => this.actions.shareReport(text),
        clear: () => {
          this.actions.clearLog();
          this.report(save, updateReady);
        },
        back: () => this.settings(save, updateReady),
      },
    );
  }

  dailyWon(level: Level, r: Result, streak: number, best: number): void {
    this.show(
      `<div class="card">
        <p class="eyebrow">${t('Daily commute')}</p>
        <h2>${t('You made the train!')}</h2>
        ${starRow(r.stars)}
        <p class="score-big">${r.score}</p>
        <p class="muted">${t('Today&rsquo;s best {best}', { best })} &middot; ${tn(streak, 'Streak <b>{n}</b> day', 'Streak <b>{n}</b> days')}</p>
        ${this.shareButtons()}
        <button class="btn" data-action="again">${t('Beat your score')}</button>
        <button class="btn primary" data-action="quit" data-autofocus>${t('Menu')}</button>
      </div>`,
      { ...this.shareHandlers(), again: () => this.actions.playDaily(), quit: () => this.actions.quit() },
      false,
    );
    void level;
  }

  dailyLost(score: number, progress: number): void {
    this.show(
      `<div class="card">
        <p class="eyebrow">${t('Daily commute')}</p>
        <h2>${t('Phone-zombified!')}</h2>
        <p class="lede">${t('You covered {percent}% of today&rsquo;s commute ({score} points). Everyone gets the same commute today, so you can try it again.', { percent: progress, score })}</p>
        <button class="btn primary" data-action="again" data-autofocus>${t('Try again')}</button>
        <button class="btn" data-action="quit">${t('Menu')}</button>
      </div>`,
      { again: () => this.actions.playDaily(), quit: () => this.actions.quit() },
      false,
    );
  }
}
