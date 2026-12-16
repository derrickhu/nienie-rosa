import { describe, expect, it } from 'vitest';
import { Matrix4, Vector3 } from 'three';
import { SHAPE_PRESETS, SKIN_PRESETS } from '../src/config/catalog';
import { SurfaceStateMap } from '../src/materials/SurfaceStateMap';
import { SoftBodySquishy, type ActivePoke } from '../src/physics/SoftBodySquishy';
import { TouchGesture, pinchAmount } from '../src/workshop/TouchGesture';

describe('自然手势', () => {
  it('使用起点位移，静止时的细小抖动不会变成拖动', () => {
    const g = new TouchGesture(90, 80, 0);
    for (let i = 0; i < 60; i++) g.move(90 + (i % 2 ? 3 : -3), 82, i * 2, false);
    expect(g.tick(179)).toBe('tap');
    expect(g.tick(180)).toBe('hold');
    expect(g.move(102, 80, 220, false)).toBe('drag');
    expect(g.tick(500)).toBe('drag');
  });
  it('两次快速反向变成揉搓，不把慢速往返算成揉搓', () => {
    const g = new TouchGesture(0, 0, 0);
    expect(g.move(0, 24, 40, false)).toBe('drag');
    expect(g.move(0, 4, 85, false)).toBe('drag');
    expect(g.move(0, 24, 150, false)).toBe('rub');
    expect(g.move(0, 3, 550, false)).toBe('drag');
  });
  it('滑出边缘后维持拉伸锚点', () => {
    const g = new TouchGesture(20, 10, 0);
    expect(g.move(36, 10, 100, true)).toBe('drag');
    expect(g.move(40, 10, 110, true)).toBe('stretch');
    expect(g.move(20, 10, 130, false)).toBe('stretch');
  });
  it('双指留有起动余量，交叉不会突然反向', () => {
    expect(pinchAmount(30, 0, 60, 0)).toBe(0);
    expect(pinchAmount(80, 0, 86, 10)).toBe(0);
    expect(pinchAmount(0, 80, 0, 60)).toBeLessThan(0);
    expect(pinchAmount(80, 0, 110, 0)).toBeGreaterThan(0);
    expect(pinchAmount(80, 0, -20, 0)).toBeCloseTo(-.55);
  });
});

function sample(dry = .96) {
  const body = new SoftBodySquishy(SHAPE_PRESETS[0], SKIN_PRESETS[0]);
  const surface = new SurfaceStateMap();
  surface.fillDoubleCoatAndDried(.98, .96, dry);
  const matrix = new Matrix4();
  const [, hy, hz] = body.meshData.halfExtents;
  const top = new Vector3(0, hy * 2, 0);
  const front = new Vector3(0, hy, hz);
  function contact(localPoint = top): ActivePoke {
    return { localPoint, mode: 'tap', holdDuration: 0, depth: .13, radius: .38,
      inwardDir: new Vector3(0, hy, 0).sub(localPoint).normalize() };
  }
  return { body, surface, matrix, contact, front };
}

describe('脆壳与接触反馈', () => {
  it.each([30, 60, 120])('%i Hz 下可连续按破两个位置，同一个洞不再次破壳', hz => {
    const { body, surface, matrix, contact, front } = sample();
    function press(point?: Vector3) {
      const g = new TouchGesture(0, 0, 0);
      const poke = contact(point);
      const events: number[] = [];
      for (let i = 1; i <= Math.ceil(.48 * hz); i++) {
        if (g.tick(i * 1000 / hz) === 'hold') {
          poke.mode = 'hold';
          poke.holdDuration += 1 / hz;
        }
        if (body.step(1 / hz, poke, surface, matrix).shellBreakthrough) events.push(i * 1000 / hz);
      }
      body.step(1 / hz, null, surface, matrix);
      return events;
    }
    for (const events of [press(), press(front)]) {
      expect(events).toHaveLength(1);
      expect(events[0]).toBeGreaterThanOrEqual(280);
      expect(events[0]).toBeLessThanOrEqual(420);
    }
    expect(press(front)).toEqual([]);
  });
  it('轻戳和单向推揉保留完整干壳，停住手指停止磨损', () => {
    const { body, surface, matrix, contact } = sample();
    const p = contact();
    for (let i = 0; i < 8; i++) body.step(.016, p, surface, matrix);
    p.mode = 'drag';
    body.step(.016, p, surface, matrix);
    expect(surface.averageCrack).toBe(0);
    p.mode = 'rub';
    p.rubDistance = 34;
    body.step(.016, p, surface, matrix);
    const before = surface.averageCrack;
    expect(before).toBeGreaterThan(0);
    body.step(.016, p, surface, matrix);
    expect(surface.averageCrack).toBe(before);
  });
  it('湿蜡不会发出贯通事件', () => {
    const { body, surface, matrix, contact } = sample(.2);
    const p = contact();
    p.mode = 'hold';
    for (let i = 0; i < 25; i++) {
      p.holdDuration += .02;
      expect(body.step(.02, p, surface, matrix).shellBreakthrough).toBe(false);
    }
    expect(surface.averageCrack).toBe(0);
  });
});

describe('接触区随手势变形', () => {
  it.each([30, 60, 120])('%i Hz 下双指捏合收窄鼓起，分开则变宽变薄', hz => {
    function profile(amount: number) {
      const { body, surface, matrix, contact } = sample();
      const p = contact();
      p.mode = 'pair';
      p.localPoint.x = -.45;
      p.pair = { other: new Vector3(.45, p.localPoint.y, 0), amount };
      for (let i = 0; i < hz / 6; i++) body.step(1 / hz, p, surface, matrix);
      body.coreGeometry.computeBoundingBox();
      const size = body.coreGeometry.boundingBox!.getSize(new Vector3());
      expect(surface.averageCrack).toBe(0);
      surface.dispose();
      return size;
    }
    const pinch = profile(-.5), spread = profile(.5);
    expect(pinch.x).toBeLessThan(1.9);
    expect(pinch.y).toBeGreaterThan(.75);
    expect(spread.x).toBeGreaterThan(2.1);
    expect(spread.y).toBeLessThan(.65);
  });

  it('手指推揉带动胶面，静止后切向位移衰减', () => {
    const { body, surface, matrix, contact } = sample();
    const p = contact();
    p.mode = 'drag';
    p.slide = new Vector3(.24, 0, 0);
    const index = body.findClosestVertex(p.localPoint);
    const x = body.coreGeometry.attributes.position.getX(index);
    for (let i = 0; i < 6; i++) body.step(1 / 60, p, surface, matrix);
    expect(body.coreGeometry.attributes.position.getX(index) - x).toBeGreaterThan(.08);
    for (let i = 0; i < 30; i++) body.step(1 / 60, p, surface, matrix);
    expect(p.slide.length()).toBeLessThan(.01);
    expect(surface.averageCrack).toBe(0);
    surface.dispose();
  });
});
