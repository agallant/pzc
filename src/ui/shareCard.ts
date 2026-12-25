import { computeViewport, drawGame, Fx, updateCamera } from '../game/render';
import type { Game, Result } from '../game/sim';

const SIZE = 1080;

export interface CardInfo {
  title: string;
  result: Result;
  /** Steps walked for real, shown only when there are some to be proud of. */
  steps: number;
  cap: string;
}

/** Shrinks the font until `text` fits in `width`. */
function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, width: number, weight = 800): void {
  let px = size;
  do {
    ctx.font = `${weight} ${px}px system-ui, sans-serif`;
    px -= 4;
  } while (px > 20 && ctx.measureText(text).width > width);
  ctx.fillText(text, x, y);
}

/** Draws a square result picture: the last moment of the commute with the score over it. Null if the browser cannot. */
export async function shareCard(game: Game, info: CardInfo): Promise<File | null> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;
  const vp = computeViewport(SIZE, SIZE, 1);
  const cam = { x: 0, y: 0 };
  const fx = new Fx();
  fx.reduced = true;
  fx.cap = info.cap;
  updateCamera(cam, game, vp, 0, true);
  drawGame(ctx, game, cam, vp, 1, fx, null, 0);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const top = 560;
  ctx.fillStyle = 'rgba(16,32,42,0.93)';
  ctx.fillRect(0, top, SIZE, SIZE - top);
  ctx.fillStyle = '#8fe388';
  ctx.fillRect(0, top, SIZE, 10);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#5ce1ff';
  fitText(ctx, info.title, SIZE / 2, top + 70, 44, 960);
  ctx.fillStyle = '#f2f7fa';
  fitText(ctx, 'I made the train!', SIZE / 2, top + 145, 72, 960, 900);
  ctx.font = '900 84px system-ui, sans-serif';
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < info.result.stars ? '#ffd34d' : '#3a4d5a';
    ctx.fillText('\u2605', SIZE / 2 + (i - 1) * 100, top + 240);
  }
  ctx.fillStyle = '#ff9f43';
  fitText(ctx, `${info.result.score} points`, SIZE / 2, top + 340, 96, 960, 900);
  ctx.fillStyle = '#b9cad4';
  fitText(
    ctx,
    info.steps > 0 ? `${info.steps} real steps walked to keep my runs alive` : 'Eyes up. Phone down. Can you beat it?',
    SIZE / 2, top + 425, 36, 960, 600,
  );
  ctx.fillStyle = '#f2f7fa';
  fitText(ctx, 'Phone Zombies Commute', SIZE / 2, top + 480, 34, 960);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  return blob ? new File([blob], 'phone-zombies-commute.png', { type: 'image/png' }) : null;
}
