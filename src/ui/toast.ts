/** One line of text on screen at a time, for a number of seconds. */
interface Message {
  text: string;
  seconds: number;
}

/**
 * Decides which message is showing. An urgent one keeps the screen for its full time; the latest message
 * to arrive meanwhile waits its turn, so a warning is never wiped by something like "Out of breath!".
 */
export class Toast {
  private now: Message | null = null;
  private urgent = false;
  private waiting: Message | null = null;

  get text(): string | null {
    return this.now?.text ?? null;
  }

  say(text: string, seconds: number, urgent = false): void {
    if (this.now && this.urgent && !urgent) {
      this.waiting = { text, seconds };
      return;
    }
    this.now = { text, seconds };
    this.urgent = urgent;
  }

  tick(dt: number): void {
    if (!this.now) return;
    this.now.seconds -= dt;
    if (this.now.seconds > 0) return;
    this.now = this.waiting;
    this.waiting = null;
    this.urgent = false;
  }

  clear(): void {
    this.now = null;
    this.waiting = null;
    this.urgent = false;
  }
}
