export interface Rect { x: number; y: number; w: number; h: number }
export interface HitRegion extends Rect { backdrop?: boolean; sculpted?: boolean; onClick: () => void }

export function contains(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

// Keep ownership until release, even after the finger leaves the button.
export class ButtonPress {
  active: HitRegion | null = null;
  captured = false;
  private x = 0;
  private y = 0;

  begin(x: number, y: number, regions: HitRegion[], panels: Rect[]): boolean {
    this.x = x;
    this.y = y;
    this.active = null;
    for (let i = regions.length - 1; i >= 0; i--) {
      if (contains(regions[i], x, y)) {
        this.active = regions[i];
        break;
      }
    }
    this.captured = !!this.active || panels.some(p => contains(p, x, y));
    return this.captured;
  }

  move(x: number, y: number): void {
    if (this.active && (!contains(this.active, x, y) || Math.hypot(x - this.x, y - this.y) > 14)) {
      this.active = null;
    }
  }

  release(cancelled: boolean): boolean {
    const target = this.active;
    this.active = null;
    this.captured = false;
    if (!target || cancelled) return false;
    target.onClick();
    return true;
  }
}
