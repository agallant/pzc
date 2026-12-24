import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { chromium, type Browser, type Page } from 'playwright-core';
import { preview, type PreviewServer } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** An installed Chrome or Chromium. Nothing is downloaded: GitHub's Ubuntu runners come with Chrome. */
const chrome = [
  process.env.CHROME_PATH,
  '/opt/pw-browsers/chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p));

// Without a browser this is skipped on a developer's machine, but never silently in CI.
describe.skipIf(!chrome && !process.env.CI)('the built app in a real browser', () => {
  let outDir = '';
  let server: PreviewServer | undefined;
  let browser: Browser | undefined;
  let page: Page;
  let url = '';
  let errors: string[] = [];

  beforeAll(async () => {
    if (!chrome) throw new Error('No Chrome found. Set CHROME_PATH to run the smoke test.');
    outDir = mkdtempSync(join(tmpdir(), 'pzc-smoke-'));
    // A separate process, because Vitest sets NODE_ENV to "test" and the app only registers its service worker in production.
    await promisify(execFile)(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], {
      env: { ...process.env, NODE_ENV: 'production', BASE_PATH: '/' },
    });
    server = await preview({ base: '/', logLevel: 'error', build: { outDir }, preview: { port: 0, host: '127.0.0.1' } });
    url = server.resolvedUrls?.local[0] ?? '';
    browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  }, 90_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    if (outDir) rmSync(outDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    errors = [];
    const context = await (browser as Browser).newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
    page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(url);
  });

  afterEach(async () => {
    await page.context().close();
    expect(errors).toEqual([]);
  });

  const tap = (name: string | RegExp): Promise<void> => page.getByRole('button', { name, exact: true }).tap();
  const heading = (name: string | RegExp): Promise<void> => page.getByRole('heading', { name }).waitFor();

  it('starts a commute, plays, pauses, resumes and quits', async () => {
    await tap('Start commuting');
    await tap('Go!');
    await page.locator('#screen').waitFor({ state: 'hidden' });
    // Walk north until the progress bar moves: the game loop, renderer and HUD all have to run.
    await page.keyboard.down('ArrowUp');
    await page.waitForFunction(() => parseFloat(document.querySelector<HTMLElement>('.progress-fill')?.style.height ?? '0') >= 2);
    await page.keyboard.up('ArrowUp');
    await page.keyboard.press('Escape');
    await heading('Paused');
    const clock = await page.locator('.timer').textContent();
    await tap('Resume');
    await page.waitForFunction((was) => document.querySelector('.timer')?.textContent !== was, clock);
    await page.keyboard.press('Escape');
    await tap('Quit to menu');
    await heading(/Phone Zombies/);
    // The commute that was quit is in the playtest report.
    await tap('Settings');
    await tap('Playtest report');
    await heading('Playtest report');
    await page.getByText('(1 logged)').waitFor();
  }, 30_000);

  it('opens the daily commute, Settings, Stats and How to play', async () => {
    await tap('Settings');
    await heading('Settings');
    await page.getByLabel('Larger text').check();
    await tap('Back');
    await tap('Stats');
    await heading('Stats');
    await tap('Back');
    await tap('How to play');
    await heading('How to play');
    await tap('Back');
    await tap(/Daily commute/);
    await page.getByRole('button', { name: 'Go!' }).waitFor();
    // The setting survived a reload, so the save is really being written.
    await page.reload();
    await tap('Settings');
    expect(await page.getByLabel('Larger text').isChecked()).toBe(true);
  }, 30_000);

  it("opens a friend's challenge link once", async () => {
    // A bare hash change does not reload the page, as when the app is already open.
    await page.goto(`${url}#beat=1.4.abc.rain.1234`);
    await heading('A friend dares you');
    await page.getByText('1234').waitFor();
    expect(new URL(page.url()).hash).toBe('');
    await tap('Beat it');
    await page.getByText('Rain:').waitFor();
    // Another link, tapped while playing, waits until the player is back at the menu.
    await tap('Go!');
    await page.evaluate(() => {
      location.hash = '#beat=1.5.abc.none.777';
    });
    await page.keyboard.press('Escape');
    await heading('Paused');
    await tap('Quit to menu');
    await heading('A friend dares you');
    await page.getByText('777').waitFor();
    await tap('Not now');
    await heading(/Phone Zombies/);
    await page.goto(`${url}#beat=nonsense`);
    await page.reload();
    await heading(/Phone Zombies/);
  }, 30_000);

  it('says what is new on a commute, whoever you are playing as', async () => {
    // Commute 7, the first with prams, as a wheelchair user.
    await page.goto(`${url}#beat=2.7.f.none.500`);
    await tap('Beat it');
    await page.getByText('Today you are:').waitFor();
    expect(await page.locator('.card .tip').allTextContents()).toEqual([expect.stringMatching(/step-free/), expect.stringMatching(/^Prams are slow/)]);
  }, 30_000);

  it('keeps a challenge for after a locked walk', async () => {
    const lockAndLoad = async (hash: string): Promise<void> => {
      await page.evaluate((link) => {
        const lock = { at: Date.now() - 1000, hiddenAt: null, hiddenMs: 0, locate: false, fix: null };
        localStorage.setItem('pzc:save:v1', JSON.stringify({ walk: { required: 200, pure: 0, zombie: 0, level: 3, seed: 7, score: 10, lock } }));
        history.replaceState(null, '', `/${link}`);
      }, hash);
      await page.reload();
    };
    // Opened from cold with a walk under way.
    await lockAndLoad('#beat=1.4.abc.none.1234');
    await heading('Lock it and go');
    await page.getByText(/challenge will be waiting/).waitFor();
    await tap('Cancel this walk');
    await heading('A friend dares you');
    await tap('Not now');
    // The walk itself is still there.
    await page.getByRole('button', { name: /Walk to continue/ }).waitFor();
    // Tapped while the walk screen is already showing, then the app is left and opened again.
    await lockAndLoad('');
    await heading('Lock it and go');
    expect(await page.getByText(/challenge will be waiting/).count()).toBe(0);
    await page.evaluate(() => {
      location.hash = '#beat=1.5.abc.none.777';
    });
    await page.getByText(/challenge will be waiting/).waitFor();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await heading('Lock it and go');
    await tap('Check in');
    await page.getByText('Checked in').waitFor();
    await page.reload();
    await heading('A friend dares you');
    await page.getByText('777').waitFor();
  }, 30_000);

  it('leaves a challenge or settings on screen when an update arrives', async () => {
    const update = (): Promise<boolean> => page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')));
    const banner = page.getByRole('button', { name: /New version ready/ });
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    // Only a page that a worker already controlled when it loaded offers updates.
    await page.reload();
    await page.evaluate(() => {
      location.hash = '#beat=1.5.abc.none.777';
    });
    await heading('A friend dares you');
    await update();
    await heading('A friend dares you');
    await tap('Not now');
    await banner.waitFor();
    await page.reload();
    await tap('Settings');
    await update();
    await heading('Settings');
    await tap('Back');
    await banner.waitFor();
    // On the menu itself it shows straight away.
    await page.reload();
    await heading(/Phone Zombies/);
    expect(await banner.count()).toBe(0);
    await update();
    await banner.waitFor();
  }, 30_000);

  it('takes a weekly walk, and spends a free continue on a lost run', async () => {
    await page.evaluate(() => {
      const walk = { required: 200, pure: 0, zombie: 0, level: 3, seed: 5, score: 40, lock: null };
      localStorage.setItem('pzc:save:v1', JSON.stringify({ run: { level: 3, score: 900, continues: 1 }, walk, week: { passes: 1 } }));
    });
    await page.reload();
    await tap('Walk to continue (0/200)');
    await tap('Use a free continue (1 left, earned by walking)');
    await page.getByText('Commute #3').waitFor();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('pzc:save:v1') ?? '{}'));
    expect(saved).toMatchObject({ walk: null, run: { level: 3, score: 900, continues: 2 }, week: { passes: 0 } });
    await page.reload();
    await tap(/^Weekly walk/);
    await tap('Lock my phone and walk');
    await heading('Lock it and go');
    await tap('Check in');
    await heading('No steps this time');
    // A weekly walk leaves the run alone.
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('pzc:save:v1') ?? '{}'));
    expect(after.run).toMatchObject({ level: 3, score: 900, continues: 2 });
    await tap('Menu');
    await heading(/Phone Zombies/);
    const lateCheckIn = async (hiddenMs: number): Promise<void> => {
      await page.evaluate((away) => {
        const save = JSON.parse(localStorage.getItem('pzc:save:v1') ?? '{}');
        const lock = { at: new Date(2020, 0, 12, 21).getTime(), hiddenAt: null, hiddenMs: away, locate: false, fix: null };
        const walk = { stroll: true, required: 100, pure: 0, zombie: 0, level: 1, seed: 1, score: 0, lock };
        localStorage.setItem('pzc:save:v1', JSON.stringify({ ...save, walk, week: { monday: '2020-01-06', steps: 1900, rewarded: false, passes: 1 } }));
      }, hiddenMs);
      await page.reload();
      await tap('Check in');
    };
    // No steps, checked in after a Monday: last week's count must not show as this week's.
    await lateCheckIn(0);
    await heading('No steps this time');
    await page.getByText('0/2000 steps this week · free continues in hand: 1', { exact: true }).waitFor();
    await tap('Menu');
    // A Sunday evening walk checked in later still finishes Sunday's week, and the new week starts from nothing.
    await lateCheckIn(20 * 60_000);
    await heading('Nice walk');
    await page.getByText(/^\d{4}\/2000 steps in the week you set off · free continues in hand: 2$/).waitFor();
    await tap('Menu');
    await page.getByRole('button', { name: 'Weekly walk · 0/2000' }).waitFor();
  }, 30_000);

  it('has every core screen ready for translation, with room for longer words', async () => {
    await page.goto(`${url}?lang=pseudo`);
    const check = async (allowed: RegExp): Promise<void> => {
      const { left, overflow } = await page.evaluate(() => {
        const screen = document.querySelector<HTMLElement>('#screen');
        return { left: (screen?.textContent ?? '').replace(/\u27e6[^\u27e7]*\u27e7/g, ''), overflow: (screen?.scrollWidth ?? 0) - (screen?.clientWidth ?? 0) };
      });
      expect(left.replace(allowed, '')).not.toMatch(/[a-z]{3,}/i);
      expect(overflow).toBeLessThanOrEqual(0);
    };
    const action = (name: string): Promise<void> => page.locator(`[data-action="${name}"]`).tap();
    await check(/Phone Zombies Commute/);
    await action('settings');
    await check(/^$/);
    await action('back');
    await action('how');
    await check(/^$/);
    await action('back');
    await action('play');
    // Station names are made up and stay as they are.
    await check(/[A-Z][a-z]+ [A-Z][a-z]+\s+→\s+[A-Z][a-z]+ [A-Z][a-z]+/);
    await action('go');
    await page.keyboard.press('Escape');
    await check(/^$/);
  }, 30_000);

  it('measures the walking pace from motion events', async () => {
    await page.context().grantPermissions(['accelerometer', 'gyroscope']);
    await tap('Settings');
    await tap('My walk');
    await page.getByLabel(/Your height/).fill('180');
    await tap('Save height');
    await page.getByText('75 cm').waitFor();
    await tap('Measure my pace');
    await heading('Walk normally');
    // Walk at 110 steps a minute with made-up timestamps, a second at a time, from before the permission answer arrives until it is done.
    await page.evaluate(() => {
      let i = 0;
      const timer = setInterval(() => {
        for (const end = i + 60; i < end; i++) {
          const t = i / 60;
          const e = new Event('devicemotion');
          const y = 9.81 + 3 * Math.max(0, Math.sin((2 * Math.PI * 110 * t) / 60)) ** 2;
          Object.defineProperties(e, { timeStamp: { value: t * 1000 }, accelerationIncludingGravity: { value: { x: 0, y, z: 1 } } });
          window.dispatchEvent(e);
        }
        if (i > 300 * 60) clearInterval(timer);
      }, 20);
    });
    await page.getByText(/^Done: 1(09|10|11) steps a minute/).waitFor();
  }, 30_000);

  it('opens offline after the first visit', async () => {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await page.context().setOffline(true);
    await page.reload();
    await heading(/Phone Zombies/);
  }, 30_000);
});
