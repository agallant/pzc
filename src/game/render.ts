import { t } from '../i18n';
import type { StickView } from '../platform/input';
import { STICK_MAX } from '../platform/input';
import { clamp } from './geometry';
import { BELT_SPEED, PLATFORM_COLORS } from './level';
import type { PersonaId } from './personas';
import { CAR_H, CAR_W, DANCE_BEAT, isOutdoors, signalState, ZOMBIE_R, type Game, type GameEvent, type Zombie } from './sim';
import type { Decor, Rect, ThemeId, Wall } from './types';

interface Palette {
  pave: string;
  paveLine: string;
  road: string;
  building: string;
  buildingLit: string;
  concourse: string;
  concourseAlt: string;
  platform: string;
  train: string;
  accent: string;
}

const PALETTES: Record<ThemeId, Palette> = {
  sakura: {
    pave: '#c9bfc4', paveLine: '#b7abb2', road: '#3a3d48', building: '#4f4663', buildingLit: '#ffd98a',
    concourse: '#dcd8d2', concourseAlt: '#cfcac3', platform: '#c4cad6', train: '#d7dde6', accent: '#e8506a',
  },
  hangang: {
    pave: '#b8c3cd', paveLine: '#a6b2bd', road: '#343a44', building: '#2f4560', buildingLit: '#9fd8ff',
    concourse: '#d6dde3', concourseAlt: '#c8d1d9', platform: '#bcc8d4', train: '#dfe6ee', accent: '#2d7be0',
  },
  jade: {
    pave: '#cdbf9f', paveLine: '#bbad8d', road: '#3d3a38', building: '#6b3a35', buildingLit: '#ffe08a',
    concourse: '#e2d8c3', concourseAlt: '#d5c9b0', platform: '#cfc6b3', train: '#e6e1d4', accent: '#d93a2e',
  },
  rhine: {
    pave: '#b7ad9f', paveLine: '#a49a8c', road: '#383a3c', building: '#5d4a3f', buildingLit: '#ffe0a0',
    concourse: '#d9d4c9', concourseAlt: '#cbc5b9', platform: '#c3c0b8', train: '#e2e4e2', accent: '#2f8f5b',
  },
  fjord: {
    pave: '#c2cad0', paveLine: '#aeb8bf', road: '#33383d', building: '#3f5566', buildingLit: '#ffe7a3',
    concourse: '#dde3e6', concourseAlt: '#cfd7db', platform: '#c9d3da', train: '#e3e8ec', accent: '#e2a912',
  },
  canal: {
    pave: '#c4b6a6', paveLine: '#b2a393', road: '#3b3836', building: '#7a4636', buildingLit: '#ffd27a',
    concourse: '#e0d6c8', concourseAlt: '#d3c8b9', platform: '#c8c2b8', train: '#e6e0cc', accent: '#ee6a1f',
  },
};

const OVERLAY = new Set(['sign', 'forkSign', 'notice', 'doorMarker']);
const COAT_BY_PERSONA: Record<PersonaId, string> = {
  commuter: '#ff9f43',
  suitcase: '#e8648a',
  tired: '#8f86d9',
  crutches: '#4fc3a1',
  wheelchair: '#4aa3e0',
};

const SKINS = ['#e9c4a3', '#d2a37c', '#b57b57', '#f1d2b8', '#8d5a3c', '#e0b48f'];
const COATS = ['#6f8f7c', '#7d7aa6', '#a07a6c', '#6c86a8', '#98a06c', '#a8708f'];
const CARS = ['#d84a4a', '#e3b341', '#4a8fd8', '#e8e8ea', '#3a3a42', '#59b36b'];

/** Set from `Fx.reduced` at the start of each frame: when true, nothing on the canvas pulses, bobs or wobbles. */
let still = false;
/** Set from `Fx.colorSafe` at the start of each frame. */
let safe = false;
/** Platform colours for colour-blind players: they differ in lightness as well as hue. */
const SAFE_PLATFORMS = ['#d55e00', '#0072b2', '#1f2328', '#f0c000'];
let capColor = '#ff9f43';
let stickScale = 1;

export interface Camera {
  x: number;
  y: number;
}

export interface Viewport {
  w: number;
  h: number;
  dpr: number;
  scale: number;
}

interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
  life: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  color: string;
  size: number;
}

/** Transient visual effects: floating text, particles and screen shake. */
export class Fx {
  texts: FloatText[] = [];
  particles: Particle[] = [];
  shake = 0;
  reduced = false;
  /** Use colours that do not rely on telling red from green. */
  colorSafe = false;
  /** Colour of the player's cap (the equipped outfit). */
  cap = '#ff9f43';
  /** Mirrors Controls.stickScale so the drawn joystick matches its reach. */
  stickScale = 1;

  text(x: number, y: number, text: string, color: string): void {
    this.texts.push({ x, y, text, color, age: 0, life: 1.1 });
  }

  burst(x: number, y: number, color: string, n: number): void {
    if (this.reduced) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 1 + Math.random() * 3;
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: 0.4 + Math.random() * 0.3, color, size: 0.08 + Math.random() * 0.1 });
    }
  }

  handle(e: GameEvent): void {
    switch (e.type) {
      case 'hit':
        this.text(e.x, e.y - 0.8, e.by === 'car' ? t('HONK!') : e.by === 'train' ? t('MISSED IT!') : t('BUMP!'), '#ff6b6b');
        this.burst(e.x, e.y, '#ff6b6b', 14);
        if (!this.reduced) this.shake = 0.6;
        break;
      case 'nearMiss':
        this.text(e.x, e.y - 0.9, e.combo > 1 ? t('Excuse me! x{n}', { n: e.combo }) : t('Excuse me!'), '#ffd166');
        break;
      case 'coin':
        this.burst(e.x, e.y, '#ffd34d', 5);
        break;
      case 'coffee':
        this.text(e.x, e.y - 0.8, t('CAFFEINATED!'), '#c98b5b');
        this.burst(e.x, e.y, '#c98b5b', 10);
        break;
      default:
        break;
    }
  }

  update(dt: number): void {
    this.shake = Math.max(0, this.shake - dt * 2.5);
    let kept = 0;
    for (const t of this.texts) {
      t.age += dt;
      if (t.age < t.life) this.texts[kept++] = t;
    }
    this.texts.length = kept;
    kept = 0;
    for (const p of this.particles) {
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.age < p.life) this.particles[kept++] = p;
    }
    this.particles.length = kept;
  }
}

export function computeViewport(w: number, h: number, dpr: number): Viewport {
  return { w, h, dpr: Math.min(dpr, 2), scale: Math.min(w / 10, h / 12) };
}

export function updateCamera(cam: Camera, game: Game, vp: Viewport, dt: number, snap: boolean): void {
  const viewW = vp.w / vp.scale;
  const viewH = vp.h / vp.scale;
  const p = game.player;
  const wantX = viewW >= game.level.width ? game.level.width / 2 : clamp(p.x, viewW / 2, game.level.width - viewW / 2);
  const wantY = clamp(p.y - viewH * 0.14, viewH / 2, Math.max(viewH / 2, game.level.height - viewH / 2));
  const k = snap ? 1 : Math.min(1, dt * 7);
  cam.x += (wantX - cam.x) * k;
  cam.y += (wantY - cam.y) * k;
}

function visible(r: Rect, x0: number, y0: number, x1: number, y1: number): boolean {
  return r.x < x1 && r.x + r.w > x0 && r.y < y1 && r.y + r.h > y0;
}

/** Room for a label's outline and the screen shake, in metres. */
const LABEL_MARGIN = 0.25;

/** Where to centre a floating label so that all of it shows, however close to the side it starts. */
export function labelX(x: number, width: number, left: number, right: number): number {
  const half = Math.min(width, right - left) / 2;
  return clamp(x, left + half, right - half);
}

export function drawGame(
  ctx: CanvasRenderingContext2D,
  game: Game,
  cam: Camera,
  vp: Viewport,
  alpha: number,
  fx: Fx,
  stick: StickView | null,
  time: number,
): void {
  const pal = PALETTES[game.level.theme];
  still = fx.reduced;
  safe = fx.colorSafe;
  capColor = fx.cap;
  stickScale = fx.stickScale;
  const { w, h, dpr, scale } = vp;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0b141a';
  ctx.fillRect(0, 0, w, h);

  const shakeX = fx.shake > 0 ? (Math.random() - 0.5) * fx.shake * 0.5 : 0;
  const shakeY = fx.shake > 0 ? (Math.random() - 0.5) * fx.shake * 0.5 : 0;
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(scale, scale);
  ctx.translate(-cam.x + shakeX, -cam.y + shakeY);

  const x0 = cam.x - w / 2 / scale - 1;
  const x1 = cam.x + w / 2 / scale + 1;
  const y0 = cam.y - h / 2 / scale - 1;
  const y1 = cam.y + h / 2 / scale + 1;

  // Keep everything (including commuters streaming in from off-map) inside the world.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, game.level.width, game.level.height);
  ctx.clip();

  drawFloors(ctx, game, pal, x0, y0, x1, y1, time);
  if (game.level.modifier === 'rain') drawPuddles(ctx, game, x0, y0, x1, y1);
  for (const d of game.level.decor) if (!OVERLAY.has(d.kind) && visible(d, x0, y0, x1, y1)) drawDecor(ctx, d, game, time);
  drawPickups(ctx, game, time, x0, y0, x1, y1);
  for (const wl of game.level.walls) if (visible(wl, x0, y0, x1, y1)) drawWall(ctx, wl, pal);
  for (const d of game.level.decor) if (OVERLAY.has(d.kind) && visible(d, x0, y0, x1, y1)) drawDecor(ctx, d, game, time);

  const people: { y: number; draw: () => void }[] = [];
  for (const z of game.zombies) {
    const zy = z.py + (z.y - z.py) * alpha;
    if (zy < y0 - 2 || zy > y1 + 2) continue;
    people.push({ y: zy, draw: () => drawZombie(ctx, z, alpha, game.time) });
  }
  const p = game.player;
  const py = p.py + (p.y - p.py) * alpha;
  people.push({ y: py, draw: () => drawPlayer(ctx, game, alpha) });
  people.sort((a, b) => a.y - b.y);
  for (const person of people) person.draw();

  for (const car of game.cars) drawCar(ctx, car.px + (car.x - car.px) * alpha, car.y, car.vx, CARS[car.hue % CARS.length] as string);

  if (game.level.modifier === 'rain') drawRain(ctx, game, x0, y0, x1, y1, time);

  for (const part of fx.particles) {
    ctx.globalAlpha = 1 - part.age / part.life;
    ctx.fillStyle = part.color;
    ctx.fillRect(part.x - part.size, part.y - part.size, part.size * 2, part.size * 2);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const left = cam.x - w / 2 / scale + LABEL_MARGIN;
  const right = cam.x + w / 2 / scale - LABEL_MARGIN;
  for (const t of fx.texts) {
    const k = t.age / t.life;
    ctx.globalAlpha = 1 - k * k;
    ctx.font = '800 0.62px system-ui, sans-serif';
    ctx.lineWidth = 0.12;
    ctx.strokeStyle = '#10202a';
    const x = labelX(t.x, ctx.measureText(t.text).width, left, right);
    const y = t.y - (still ? 0.6 : k * 1.2);
    ctx.strokeText(t.text, x, y, right - left);
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, x, y, right - left);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  if (game.player.hp === 1 && game.status === 'playing') drawDanger(ctx, w, h, time);
  if (stick?.active) drawStick(ctx, stick, dpr, STICK_MAX * stickScale);
}

function drawFloors(ctx: CanvasRenderingContext2D, game: Game, pal: Palette, x0: number, y0: number, x1: number, y1: number, time: number): void {
  for (const z of game.level.zones) {
    if (!visible(z, x0, y0, x1, y1)) continue;
    const top = Math.max(z.y, y0);
    const bot = Math.min(z.y + z.h, y1);
    switch (z.floor) {
      case 'pavement': {
        ctx.fillStyle = pal.pave;
        ctx.fillRect(z.x, z.y, z.w, z.h);
        ctx.strokeStyle = pal.paveLine;
        ctx.lineWidth = 0.05;
        ctx.beginPath();
        for (let x = z.x + 1.4; x < z.x + z.w; x += 1.4) {
          ctx.moveTo(x, top);
          ctx.lineTo(x, bot);
        }
        for (let y = Math.ceil(top / 1.4) * 1.4; y < bot; y += 1.4) {
          ctx.moveTo(z.x, y);
          ctx.lineTo(z.x + z.w, y);
        }
        ctx.stroke();
        break;
      }
      case 'road': {
        ctx.fillStyle = pal.road;
        ctx.fillRect(z.x, z.y, z.w, z.h);
        ctx.fillStyle = '#d9d9d0';
        const mid = z.y + z.h / 2;
        for (let x = 0; x < z.w; x += 1.6) ctx.fillRect(x, mid - 0.06, 0.9, 0.12);
        break;
      }
      case 'concourse': {
        ctx.fillStyle = pal.concourse;
        ctx.fillRect(z.x, z.y, z.w, z.h);
        ctx.fillStyle = pal.concourseAlt;
        const size = 2;
        for (let y = Math.floor(top / size) * size; y < bot; y += size) {
          for (let x = 0; x < z.w; x += size) if (((x / size) + (y / size)) % 2 === 0) ctx.fillRect(x, y, size, size);
        }
        break;
      }
      case 'platform':
        ctx.fillStyle = pal.platform;
        ctx.fillRect(z.x, z.y, z.w, z.h);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        for (let y = Math.floor(top / 3) * 3; y < bot; y += 3) ctx.fillRect(z.x, y, z.w, 0.08);
        break;
      case 'train':
        ctx.fillStyle = '#9aa5b1';
        ctx.fillRect(z.x, z.y, z.w, z.h);
        break;
      case 'stairs': {
        ctx.fillStyle = '#bdb6ab';
        ctx.fillRect(z.x, z.y, z.w, z.h);
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        for (let y = Math.ceil(top / 0.9) * 0.9; y < bot; y += 0.9) ctx.fillRect(z.x, y, z.w, 0.45);
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        for (let y = Math.ceil(top / 0.9) * 0.9; y < bot; y += 0.9) ctx.fillRect(z.x, y, z.w, 0.07);
        ctx.fillStyle = 'rgba(16,32,42,0.35)';
        ctx.font = '800 1.1px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let y = z.y + 3; y < z.y + z.h - 1; y += 6) ctx.fillText('▲', z.x + z.w / 2, y);
        break;
      }
      case 'escalator': {
        ctx.fillStyle = '#58626e';
        ctx.fillRect(z.x, z.y, z.w, z.h);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        const off = (time * BELT_SPEED) % 0.4;
        for (let y = Math.floor(top / 0.4) * 0.4 - off; y < bot; y += 0.4) ctx.fillRect(z.x, y, z.w, 0.06);
        ctx.fillStyle = '#f2c230';
        ctx.fillRect(z.x + z.w / 2 - 0.03, z.y, 0.06, z.h);
        ctx.fillStyle = '#2b323a';
        ctx.fillRect(z.x, z.y, 0.12, z.h);
        ctx.fillRect(z.x + z.w - 0.12, z.y, 0.12, z.h);
        break;
      }
    }
  }
}

/** The wet street, under everything that stands on it. */
function drawPuddles(ctx: CanvasRenderingContext2D, game: Game, x0: number, y0: number, x1: number, y1: number): void {
  for (const z of game.level.zones) {
    if (!isOutdoors(z) || !visible(z, x0, y0, x1, y1)) continue;
    const top = Math.max(z.y, y0);
    const bot = Math.min(z.y + z.h, y1);
    ctx.fillStyle = 'rgba(30,60,95,0.25)';
    ctx.fillRect(z.x, top, z.w, bot - top);
    ctx.fillStyle = 'rgba(190,220,245,0.3)';
    for (let i = Math.floor(top / 5); i * 5 < bot; i++) {
      const y = i * 5 + 2;
      if (y - 0.5 < z.y || y + 0.5 > z.y + z.h) continue;
      const x = 3 + ((Math.abs(Math.sin(i * 12.9898)) * 1000) % 1) * (z.w - 6);
      ctx.beginPath();
      ctx.ellipse(x, y, 0.9, 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Rain falling over the streets and crossings, never indoors. Left out with reduced motion: the puddles say enough. */
function drawRain(ctx: CanvasRenderingContext2D, game: Game, x0: number, y0: number, x1: number, y1: number, time: number): void {
  if (still) return;
  ctx.strokeStyle = 'rgba(215,235,255,0.5)';
  ctx.lineWidth = 0.04;
  ctx.beginPath();
  for (const z of game.level.zones) {
    if (!isOutdoors(z) || !visible(z, x0, y0, x1, y1)) continue;
    const top = Math.max(z.y, y0);
    const bot = Math.min(z.y + z.h, y1);
    // Each drop has a fixed column and falls through a five-unit cell, so nothing is stored between frames.
    for (let i = 0; i < 26; i++) {
      const x = (i * 0.618 * z.w) % z.w;
      const fall = (time * 11 + i * 1.7) % 5;
      for (let y = Math.floor(top / 5) * 5 + fall; y < bot; y += 5) {
        if (y < top) continue;
        ctx.moveTo(x, y);
        ctx.lineTo(x - 0.1, Math.min(bot, y + 0.6));
      }
    }
  }
  ctx.stroke();
}

function drawWall(ctx: CanvasRenderingContext2D, wl: Wall, pal: Palette): void {
  const { x, y, w, h } = wl;
  switch (wl.kind) {
    case 'building': {
      ctx.fillStyle = pal.building;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fillRect(x, y, w, 0.12);
      for (let wy = Math.ceil(y / 1.6) * 1.6; wy < y + h - 0.8; wy += 1.6) {
        const lit = Math.sin(wy * 12.9898 + x * 78.233) > 0.2;
        ctx.fillStyle = lit ? pal.buildingLit : 'rgba(0,0,0,0.28)';
        ctx.fillRect(x + w / 2 - 0.35, wy, 0.7, 0.9);
      }
      break;
    }
    case 'pillar':
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(x + 0.1, y + 0.12, w, h);
      ctx.fillStyle = '#eceff3';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#98a2ad';
      ctx.lineWidth = 0.08;
      ctx.strokeRect(x + 0.04, y + 0.04, w - 0.08, h - 0.08);
      break;
    case 'planter':
      ctx.fillStyle = '#6b4a35';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#4f9a58';
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, w * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#6dbb70';
      ctx.beginPath();
      ctx.arc(x + w * 0.42, y + h * 0.42, w * 0.18, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'bench':
      ctx.fillStyle = '#7a5a3c';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#92704c';
      if (w >= h) for (let bx = x + 0.1; bx < x + w - 0.1; bx += 0.4) ctx.fillRect(bx, y + 0.08, 0.28, h - 0.16);
      else for (let by = y + 0.1; by < y + h - 0.1; by += 0.4) ctx.fillRect(x + 0.08, by, w - 0.16, 0.28);
      break;
    case 'vending':
      ctx.fillStyle = pal.accent;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#fff6d8';
      ctx.fillRect(x + 0.15, y + 0.15, w - 0.3, h * 0.55);
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(x + 0.15, y + h * 0.8, w - 0.3, 0.2);
      break;
    case 'gate':
      ctx.fillStyle = '#4a5560';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#7bd0ff';
      ctx.fillRect(x + 0.08, y + 0.35, w - 0.16, 0.12);
      break;
    case 'barrier':
      ctx.fillStyle = '#7d8896';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(x, y, w, h < w ? h : 0.1);
      break;
    case 'shaft':
      ctx.fillStyle = '#8c97a3';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(x + 0.15, y + 0.15, w - 0.3, h - 0.3);
      ctx.strokeStyle = '#6a7580';
      ctx.lineWidth = 0.08;
      ctx.strokeRect(x + 0.15, y + 0.15, w - 0.3, h - 0.3);
      break;
    case 'train': {
      ctx.fillStyle = pal.train;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = pal.accent;
      ctx.fillRect(x, y + h - 0.35, w, 0.25);
      if (h > 2) {
        ctx.fillStyle = '#7fa0bf';
        for (let wx = x + 0.4; wx < x + w - 0.8; wx += 1.6) ctx.fillRect(wx, y + h * 0.35, 1.0, 0.7);
      }
      break;
    }
  }
}

/** A platform's colour in the current palette. Other chips (closed notices) stay as they are. */
function chipColor(chip: string): string {
  const i = safe ? PLATFORM_COLORS.indexOf(chip) : -1;
  return SAFE_PLATFORMS[i] ?? chip;
}

function drawDecor(ctx: CanvasRenderingContext2D, d: Decor, game: Game, time: number): void {
  switch (d.kind) {
    case 'crosswalk':
      ctx.fillStyle = 'rgba(245,245,238,0.92)';
      for (let x = d.x; x < d.x + d.w - 0.1; x += 0.95) ctx.fillRect(x, d.y + 0.1, 0.5, d.h - 0.2);
      break;
    case 'yellowLine':
      ctx.fillStyle = '#f2c230';
      ctx.fillRect(d.x, d.y, d.w, d.h);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let x = d.x + 0.3; x < d.x + d.w; x += 0.6) ctx.fillRect(x, d.y + d.h + 0.15, 0.22, 0.22);
      break;
    case 'sign': {
      ctx.fillStyle = '#1f3d63';
      ctx.fillRect(d.x, d.y, d.w, d.h);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.06;
      ctx.strokeRect(d.x + 0.08, d.y + 0.08, d.w - 0.16, d.h - 0.16);
      if (d.chip) {
        ctx.fillStyle = chipColor(d.chip);
        ctx.fillRect(d.x + 0.08, d.y + 0.08, 0.3, d.h - 0.16);
      }
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.min(0.55, d.h * 0.46)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = d.sub ? `${d.text ?? ''}  ${d.sub}` : (d.text ?? '');
      ctx.fillText(label, d.x + d.w / 2, d.y + d.h / 2 + 0.02, d.w - 0.7);
      break;
    }
    case 'forkSign': {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(d.x + 0.1, d.y + 0.12, d.w, d.h);
      ctx.fillStyle = '#1f3d63';
      ctx.fillRect(d.x, d.y, d.w, d.h);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.07;
      ctx.strokeRect(d.x + 0.08, d.y + 0.08, d.w - 0.16, d.h - 0.16);
      const left = d.arrow === 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 0.9px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(left ? '\u25c0' : '\u25b6', left ? d.x + 0.65 : d.x + d.w - 0.65, d.y + d.h / 2);
      const cx = left ? d.x + d.w - 0.7 : d.x + 0.7;
      ctx.fillStyle = chipColor(d.chip ?? '#888');
      ctx.beginPath();
      ctx.arc(cx, d.y + d.h / 2, 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = safe && d.index === 4 ? '#10202a' : '#ffffff';
      ctx.font = '900 0.7px system-ui, sans-serif';
      ctx.fillText(d.index !== undefined ? String(d.index) : '', cx, d.y + d.h / 2 + 0.03);
      ctx.fillStyle = '#ffffff';
      const mid = d.x + d.w / 2 + (left ? 0.1 : 0.0);
      ctx.font = '800 0.52px system-ui, sans-serif';
      ctx.fillText(d.text ?? '', mid, d.y + (d.sub ? d.h * 0.36 : d.h / 2), d.w - 2.9);
      if (d.sub) {
        ctx.font = '600 0.4px system-ui, sans-serif';
        ctx.fillStyle = '#cfe0f5';
        ctx.fillText(d.sub, mid, d.y + d.h * 0.72, d.w - 2.9);
      }
      break;
    }
    case 'notice': {
      ctx.fillStyle = d.chip ?? '#b33a3a';
      ctx.fillRect(d.x, d.y, d.w, d.h);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.06;
      ctx.strokeRect(d.x + 0.07, d.y + 0.07, d.w - 0.14, d.h - 0.14);
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.min(0.5, d.h * 0.42)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(d.text ?? '', d.x + d.w / 2, d.y + d.h / 2 + 0.02, d.w - 0.3);
      break;
    }
    case 'floorLine':
      ctx.fillStyle = chipColor(d.chip ?? '#fff');
      ctx.globalAlpha = 0.85;
      ctx.fillRect(d.x, d.y, d.w, d.h);
      ctx.globalAlpha = 1;
      break;
    case 'lift': {
      const lift = game.level.lift;
      const working = lift?.working ?? false;
      ctx.fillStyle = working ? '#cfd8e0' : '#8b8f94';
      ctx.fillRect(d.x, d.y, d.w, d.h);
      ctx.strokeStyle = '#7b8793';
      ctx.lineWidth = 0.08;
      ctx.strokeRect(d.x + 0.05, d.y + 0.05, d.w - 0.1, d.h - 0.1);
      ctx.fillStyle = working ? '#4a5560' : '#5b5f64';
      ctx.font = '900 0.8px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(d.index === 0 ? '\u25b2' : '\u25cf', d.x + d.w / 2, d.y + d.h / 2);
      const p = game.player;
      if (d.index === 0 && working && p.pad > 0 && p.ride === null) {
        ctx.strokeStyle = '#35c46a';
        ctx.lineWidth = 0.18;
        ctx.beginPath();
        ctx.arc(d.x + d.w / 2, d.y + d.h / 2, 0.6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p.pad / 1.2));
        ctx.stroke();
      }
      break;
    }
    case 'gateLight':
      if (d.index === 1) {
        ctx.fillStyle = safe ? '#1f8fff' : '#35c46a';
        ctx.beginPath();
        ctx.moveTo(d.x + d.w / 2, d.y);
        ctx.lineTo(d.x + d.w / 2 + 0.4, d.y + 0.5);
        ctx.lineTo(d.x + d.w / 2 - 0.4, d.y + 0.5);
        ctx.fill();
      } else {
        ctx.strokeStyle = safe ? '#d55e00' : '#e04646';
        ctx.lineWidth = 0.14;
        ctx.beginPath();
        ctx.moveTo(d.x + d.w / 2 - 0.3, d.y);
        ctx.lineTo(d.x + d.w / 2 + 0.3, d.y + 0.5);
        ctx.moveTo(d.x + d.w / 2 + 0.3, d.y);
        ctx.lineTo(d.x + d.w / 2 - 0.3, d.y + 0.5);
        ctx.stroke();
      }
      break;
    case 'doorMarker': {
      const pulse = still ? 0.7 : 0.55 + 0.25 * Math.sin(time * 5);
      ctx.fillStyle = safe ? `rgba(70,175,255,${pulse})` : `rgba(80,230,140,${pulse})`;
      ctx.fillRect(d.x + 0.15, d.y, d.w - 0.3, d.h);
      ctx.fillStyle = '#10202a';
      ctx.font = '800 0.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`CAR ${game.level.car}`, d.x + d.w / 2, d.y + 0.6);
      ctx.fillText('▲', d.x + d.w / 2, d.y + 1.3 - (still ? 0 : 0.12 * Math.sin(time * 6)));
      break;
    }
    case 'signal': {
      const s = signalState(game, d.index ?? 0);
      ctx.fillStyle = '#1b2026';
      ctx.fillRect(d.x, d.y, d.w, d.h);
      const blink = !s.pedGreen || s.left > 3 || still || Math.floor(time * 4) % 2 === 0;
      ctx.fillStyle = s.pedGreen ? (blink ? (safe ? '#59b8ff' : '#4cf08a') : safe ? '#1d4668' : '#1b5a35') : safe ? '#ff8a1f' : '#ff4d4d';
      ctx.beginPath();
      ctx.arc(d.x + d.w / 2, d.y + d.h / 2, d.w * 0.3, 0, Math.PI * 2);
      ctx.fill();
      // A shape as well as a colour, so the signal reads without telling red from green.
      ctx.fillStyle = '#10202a';
      ctx.font = '900 0.34px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.pedGreen ? '\u25b6' : '\u25a0', d.x + d.w / 2 + (s.pedGreen ? 0.02 : 0), d.y + d.h / 2 + 0.02);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 0.45px system-ui, sans-serif';
      ctx.fillText(String(Math.ceil(s.left)), d.x + d.w / 2, d.y + d.h + 0.35);
      break;
    }
  }
}

function drawPickups(ctx: CanvasRenderingContext2D, game: Game, time: number, x0: number, y0: number, x1: number, y1: number): void {
  for (const pk of game.pickups) {
    if (pk.taken || pk.x < x0 || pk.x > x1 || pk.y < y0 || pk.y > y1) continue;
    const bob = still ? 0 : Math.sin(time * 4 + pk.x * 3) * 0.06;
    if (pk.type === 'coin') {
      ctx.fillStyle = '#e7a915';
      ctx.beginPath();
      ctx.arc(pk.x, pk.y + bob, 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffd34d';
      ctx.beginPath();
      ctx.arc(pk.x - 0.03, pk.y + bob - 0.03, 0.17, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.beginPath();
      ctx.ellipse(pk.x, pk.y + 0.3, 0.3, 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f4f1ea';
      ctx.fillRect(pk.x - 0.22, pk.y - 0.25 + bob, 0.44, 0.5);
      ctx.fillStyle = '#7a4a2a';
      ctx.fillRect(pk.x - 0.22, pk.y - 0.25 + bob, 0.44, 0.18);
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 0.05;
      ctx.beginPath();
      ctx.moveTo(pk.x - 0.08, pk.y - 0.35 + bob);
      ctx.quadraticCurveTo(pk.x - 0.2, pk.y - 0.55 + bob, pk.x - 0.05, pk.y - 0.7 + bob);
      ctx.stroke();
    }
  }
}

function drawCar(ctx: CanvasRenderingContext2D, x: number, y: number, vx: number, color: string): void {
  const dir = Math.sign(vx) || 1;
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(x - CAR_W / 2 + 0.1, y - CAR_H / 2 + 0.15, CAR_W, CAR_H);
  ctx.fillStyle = color;
  ctx.fillRect(x - CAR_W / 2, y - CAR_H / 2, CAR_W, CAR_H);
  ctx.fillStyle = 'rgba(20,30,40,0.75)';
  ctx.fillRect(x - CAR_W * 0.1 + dir * CAR_W * 0.08, y - CAR_H / 2 + 0.14, CAR_W * 0.3, CAR_H - 0.28);
  ctx.fillStyle = '#fff4b8';
  ctx.fillRect(x + dir * (CAR_W / 2 - 0.12), y - CAR_H / 2 + 0.12, 0.12, 0.3);
  ctx.fillRect(x + dir * (CAR_W / 2 - 0.12), y + CAR_H / 2 - 0.42, 0.12, 0.3);
}

function person(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  heading: number,
  r: number,
  coat: string,
  skin: string,
  gait: number,
  moving: boolean,
): void {
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(x + 0.06, y + 0.08, r * 1.05, r * 0.9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  const swing = moving ? Math.sin(gait) * r * 0.5 : 0;
  ctx.fillStyle = '#2b2f3a';
  ctx.beginPath();
  ctx.ellipse(swing, -r * 0.55, r * 0.3, r * 0.22, 0, 0, Math.PI * 2);
  ctx.ellipse(-swing, r * 0.55, r * 0.3, r * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = coat;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.7, r * 1.0, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(r * 0.12, 0, r * 0.52, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

const GLOW_STEPS = 12;
let glowCtx: CanvasRenderingContext2D | null = null;
const glowGradients: CanvasGradient[] = [];

/** One phone-glow gradient per flash step, shared by every zombie instead of built per zombie per frame. */
function glowGradient(ctx: CanvasRenderingContext2D, step: number): CanvasGradient {
  if (glowCtx !== ctx) {
    glowCtx = ctx;
    glowGradients.length = 0;
  }
  let g = glowGradients[step];
  if (!g) {
    const flash = step / GLOW_STEPS;
    const glow = 0.35 + 0.65 * flash;
    g = ctx.createRadialGradient(ZOMBIE_R * 1.9, 0, 0, ZOMBIE_R * 1.9, 0, ZOMBIE_R * (1.4 + flash));
    g.addColorStop(0, `rgba(120,225,255,${0.55 * glow})`);
    g.addColorStop(1, 'rgba(120,225,255,0)');
    glowGradients[step] = g;
  }
  return g;
}

function drawPram(ctx: CanvasRenderingContext2D, hood: string): void {
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0.12, -0.3, 0.68, 0.72);
  ctx.fillStyle = '#23272e';
  for (const wx of [0.12, 0.6]) for (const wy of [-0.42, 0.32]) ctx.fillRect(wx, wy, 0.18, 0.1);
  ctx.fillStyle = '#e9edf2';
  ctx.fillRect(0.08, -0.33, 0.68, 0.66);
  ctx.fillStyle = hood;
  ctx.beginPath();
  ctx.arc(0.42, 0, 0.33, -Math.PI / 2, Math.PI / 2);
  ctx.fill();
}

/** A headband, two ear cups, and a note overhead so the zigzag can be seen coming. */
function drawHeadphones(ctx: CanvasRenderingContext2D, x: number, y: number, heading: number, time: number, id: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.strokeStyle = '#ff4fa3';
  ctx.lineWidth = 0.09;
  ctx.beginPath();
  ctx.moveTo(0.05, -0.2);
  ctx.lineTo(0.05, 0.2);
  ctx.stroke();
  ctx.fillStyle = '#ff4fa3';
  ctx.fillRect(-0.06, -0.3, 0.22, 0.13);
  ctx.fillRect(-0.06, 0.17, 0.22, 0.13);
  ctx.restore();
  ctx.font = '800 0.6px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 0.1;
  ctx.strokeStyle = '#ffffff';
  const ny = y - 0.8 - (still ? 0 : 0.08 * Math.sin((time * 2 * Math.PI) / DANCE_BEAT + id));
  ctx.strokeText('\u266a', x, ny);
  ctx.fillStyle = '#b01e6b';
  ctx.fillText('\u266a', x, ny);
}

function drawZombie(ctx: CanvasRenderingContext2D, z: Zombie, alpha: number, time: number): void {
  let x = z.px + (z.x - z.px) * alpha;
  let y = z.py + (z.y - z.py) * alpha;
  if (z.kind === 'pram') {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(z.heading);
    ctx.translate(-0.12, 0);
    drawPram(ctx, COATS[(z.skin + 3) % COATS.length] as string);
    ctx.restore();
    // The parent walks behind it, phone propped over the hood.
    x -= Math.cos(z.heading) * 0.3;
    y -= Math.sin(z.heading) * 0.3;
  }
  const moving = z.state === 'walk' || z.state === 'cross' || z.state === 'ping';
  const gait = time * z.speed * 5 + z.id;
  person(ctx, x, y, z.heading, ZOMBIE_R, COATS[z.skin % COATS.length] as string, SKINS[(z.skin + 2) % SKINS.length] as string, gait, moving);
  // The zombie pose: both arms straight out, holding a glowing phone, eyes never leaving it.
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(z.heading);
  const step = Math.round(Math.min(1, Math.max(0, z.flash)) * GLOW_STEPS);
  ctx.fillStyle = glowGradient(ctx, step);
  ctx.beginPath();
  ctx.arc(ZOMBIE_R * 1.9, 0, ZOMBIE_R * (1.4 + step / GLOW_STEPS), 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = COATS[z.skin % COATS.length] as string;
  ctx.lineWidth = ZOMBIE_R * 0.28;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(ZOMBIE_R * 0.2, -ZOMBIE_R * 0.7);
  ctx.lineTo(ZOMBIE_R * 1.55, -ZOMBIE_R * 0.28);
  ctx.moveTo(ZOMBIE_R * 0.2, ZOMBIE_R * 0.7);
  ctx.lineTo(ZOMBIE_R * 1.55, ZOMBIE_R * 0.28);
  ctx.stroke();
  ctx.fillStyle = '#10202a';
  ctx.fillRect(ZOMBIE_R * 1.4, -ZOMBIE_R * 0.3, ZOMBIE_R * 0.7, ZOMBIE_R * 0.6);
  ctx.fillStyle = z.flash > 0.2 ? '#ffffff' : '#7fe1ff';
  ctx.fillRect(ZOMBIE_R * 1.46, -ZOMBIE_R * 0.24, ZOMBIE_R * 0.58, ZOMBIE_R * 0.48);
  ctx.restore();
  if (z.kind === 'dancer') drawHeadphones(ctx, x, y, z.heading, time, z.id);
  if (z.state === 'ping') {
    ctx.fillStyle = '#ff4d4d';
    ctx.beginPath();
    ctx.arc(x, y - ZOMBIE_R * 2.1, ZOMBIE_R * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '800 0.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', x, y - ZOMBIE_R * 2.1 + 0.02);
  }
}

function drawPlayer(ctx: CanvasRenderingContext2D, game: Game, alpha: number): void {
  const p = game.player;
  if (p.ride !== null) return;
  // After a hit the player flashes; with reduced motion they are just faded instead.
  const faded = p.invuln > 0 && (still || Math.floor(p.invuln * 10) % 2 === 0);
  if (faded && !still) return;
  ctx.globalAlpha = faded ? 0.55 : 1;
  const x = p.px + (p.x - p.px) * alpha;
  const y = p.py + (p.y - p.py) * alpha;
  const speed = Math.hypot(p.vx, p.vy);
  const r = p.r;
  const id = game.persona.id;
  if (p.boost > 0) {
    ctx.strokeStyle = 'rgba(201,139,91,0.55)';
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.1 + (still ? 0 : Math.sin(game.time * 12) * 0.05), 0, Math.PI * 2);
    ctx.stroke();
  }
  person(ctx, x, y, p.heading, r * 1.15, COAT_BY_PERSONA[id], '#f1d2b8', game.time * (speed * 2.6), speed > 0.4 && id !== 'wheelchair');
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(p.heading);
  if (id === 'commuter' || id === 'tired') {
    ctx.fillStyle = id === 'tired' ? '#5a4a7a' : '#3b6ea8'; // rucksack: carrying the whole day
    ctx.fillRect(-r * 1.5, -r * 0.7, r * 0.9, r * 1.4);
  } else if (id === 'suitcase') {
    ctx.fillStyle = '#c0392b';
    ctx.fillRect(-r * 1.9, r * 0.9, r * 1.5, r * 1.0);
    ctx.fillStyle = '#7f261c';
    ctx.fillRect(-r * 1.9, r * 1.25, r * 1.5, r * 0.12);
    ctx.strokeStyle = '#444';
    ctx.lineWidth = r * 0.12;
    ctx.beginPath();
    ctx.moveTo(-r * 0.4, r * 1.4);
    ctx.lineTo(r * 0.3, r * 0.7);
    ctx.stroke();
  } else if (id === 'crutches') {
    ctx.strokeStyle = '#9aa5ad';
    ctx.lineWidth = r * 0.16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(r * 0.1, -r * 0.9);
    ctx.lineTo(r * 1.3, -r * 1.25);
    ctx.moveTo(r * 0.1, r * 0.9);
    ctx.lineTo(r * 1.3, r * 1.25);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#2b2f3a';
    ctx.fillRect(-r * 0.9, -r * 1.25, r * 1.8, r * 0.38);
    ctx.fillRect(-r * 0.9, r * 0.87, r * 1.8, r * 0.38);
    ctx.fillStyle = '#7d8996';
    ctx.fillRect(-r * 1.2, -r * 0.6, r * 0.5, r * 1.2);
  }
  ctx.fillStyle = '#2b2f3a'; // hair, because the player is the one looking up
  ctx.beginPath();
  ctx.arc(-r * 0.05, 0, r * 0.62, Math.PI * 0.5, Math.PI * 1.5);
  ctx.fill();
  ctx.fillStyle = capColor; // the equipped cap, earned by walking
  ctx.beginPath();
  ctx.arc(-r * 0.02, 0, r * 0.66, Math.PI * 0.38, Math.PI * 1.62);
  ctx.fill();
  ctx.fillRect(r * 0.3, -r * 0.34, r * 0.32, r * 0.68);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(r * 0.45, -r * 0.22, r * 0.11, 0, Math.PI * 2);
  ctx.arc(r * 0.45, r * 0.22, r * 0.11, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
}

/** Red edges when one more bump ends the run. */
let dangerCtx: CanvasRenderingContext2D | null = null;
let dangerW = 0;
let dangerH = 0;
let dangerGradient: CanvasGradient | null = null;

function drawDanger(ctx: CanvasRenderingContext2D, w: number, h: number, time: number): void {
  const pulse = still ? 0.3 : 0.24 + 0.1 * Math.sin(time * 5);
  if (!dangerGradient || dangerCtx !== ctx || dangerW !== w || dangerH !== h) {
    dangerCtx = ctx;
    dangerW = w;
    dangerH = h;
    dangerGradient = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) / 2);
    dangerGradient.addColorStop(0, 'rgba(255,40,70,0)');
    dangerGradient.addColorStop(1, 'rgb(255,40,70)');
  }
  const alpha = ctx.globalAlpha;
  ctx.globalAlpha = alpha * pulse;
  ctx.fillStyle = dangerGradient;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = alpha;
}

function drawStick(ctx: CanvasRenderingContext2D, s: StickView, dpr: number, reach: number): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.arc(s.ox, s.oy, reach, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  const d = Math.hypot(s.x - s.ox, s.y - s.oy);
  const m = Math.min(d, reach);
  const nx = d > 0 ? (s.x - s.ox) / d : 0;
  const ny = d > 0 ? (s.y - s.oy) / d : 0;
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.arc(s.ox + nx * m, s.oy + ny * m, 24, 0, Math.PI * 2);
  ctx.fill();
}
