import { describe, expect, it, vi } from 'vitest';
import { ButtonPress } from '../src/ui/ButtonPress';

describe('Canvas button capture', () => {
  const button = { x: 10, y: 10, w: 80, h: 44, onClick: vi.fn() };
  it('commits a small movement only on release and never twice', () => {
    const touch = new ButtonPress();
    expect(touch.begin(20, 20, [button], [])).toBe(true);
    touch.move(24, 23);
    expect(button.onClick).not.toHaveBeenCalled();
    expect(touch.release(false)).toBe(true);
    expect(touch.release(false)).toBe(false);
    expect(button.onClick).toHaveBeenCalledTimes(1);
  });
  it('cancels on exit, swipe, interruption or blank panel', () => {
    const touch = new ButtonPress();
    for (const x of [9, 50]) {
      touch.begin(20, 20, [button], []);
      touch.move(x, 20);
      touch.move(20, 20);
      expect(touch.captured).toBe(true);
      expect(touch.release(false)).toBe(false);
    }
    touch.begin(20, 20, [button], []);
    expect(touch.release(true)).toBe(false);
    expect(touch.begin(20, 20, [], [button])).toBe(true);
    expect(touch.release(false)).toBe(false);
    expect(touch.begin(100, 20, [button], [button])).toBe(false);
  });
});
