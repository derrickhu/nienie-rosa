export type Motion = 'tap' | 'hold' | 'drag' | 'rub' | 'stretch';

/** A new instance owns just one continuous contact. All distances are logical pixels. */
export class TouchGesture {
  motion: Motion = 'tap';
  private peak = 0;
  private axisX = 0;
  private axisY = 0;
  private extreme = 0;
  private reversedAt = -Infinity;

  constructor(readonly x: number, readonly y: number, readonly started: number) {}

  tick(now: number): Motion {
    if (this.motion === 'tap' && this.peak < 12 && now - this.started >= 180) this.motion = 'hold';
    return this.motion;
  }

  move(x: number, y: number, now: number, outside: boolean): Motion {
    const dx = x - this.x, dy = y - this.y;
    const d = Math.hypot(dx, dy);
    this.peak = Math.max(this.peak, d);
    if (this.motion === 'stretch') return this.motion;
    if (this.peak < 12) return this.tick(now);
    if (outside && d >= 18 && this.motion !== 'rub') return this.motion = 'stretch';
    if (this.motion === 'tap' || this.motion === 'hold') {
      this.motion = 'drag';
      this.axisX = dx / d;
      this.axisY = dy / d;
    }
    const along = dx * this.axisX + dy * this.axisY;
    if (this.extreme - along >= 16) {
      this.motion = now - this.reversedAt <= 350 ? 'rub' : 'drag';
      this.reversedAt = now;
      this.axisX *= -1;
      this.axisY *= -1;
      this.extreme = -along;
    } else {
      this.extreme = Math.max(this.extreme, along);
    }
    return this.motion;
  }
}

/** Signed change on the original axis, so crossing fingers never flips a pull. */
export function pinchAmount(startX: number, startY: number, dx: number, dy: number): number {
  const length = Math.hypot(startX, startY);
  if (length < 32) return 0;
  const change = (startX * dx + startY * dy) / length - length;
  const slack = Math.max(6, length * .08);
  const excess = Math.max(0, Math.abs(change) - slack);
  return Math.sign(change) * Math.min(.55, excess / length);
}
