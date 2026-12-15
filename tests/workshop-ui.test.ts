import { afterEach, describe, expect, it, vi } from 'vitest';
import { WeChatCanvasUI } from '../src/ui/WeChatCanvasUI';
import { makeGuide, playHint } from '../src/ui/WorkshopGuide';
import type { SquishyWorkshopApp, WorkshopSnapshot } from '../src/workshop/SquishyWorkshopApp';

function snapshot(state: Partial<WorkshopSnapshot>): WorkshopSnapshot {
  return {
    tab: 'make', makeStep: 'mold', shapeId: 'rice_cake', pourPercent: 34,
    playGesture: 'hold', coatPercent: 0, crackPercent: 0, shop: {}, saleValuation: {}, shelf: [],
    ...state,
  } as WorkshopSnapshot;
}

// Exercise real layout and capture code. Only drawing and platform APIs are stubbed.
function mount() {
  const noop = () => {};
  const labels = new Map<string, [number, number]>();
  const drawing = new Proxy({
    clearRect: () => labels.clear(),
    fillText: (text: string, x: number, y: number) => labels.set(text, [x, y]),
    createRadialGradient: () => ({ addColorStop: noop }),
  },
    { get: (obj, key) => Reflect.get(obj, key) ?? noop });
  vi.stubGlobal('wx', {
    createCanvas: () => ({ getContext: () => drawing }),
    createImage: () => ({}),
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, safeArea: { top: 20, bottom: 667 } }),
  });
  const app = {
    setTab: vi.fn(), setPlayGesture: vi.fn(), setMakeStep: vi.fn(), flipSquishy: vi.fn(),
    setShape: vi.fn(), hasDecorations: vi.fn(() => true), setWaxSubMode: vi.fn(),
  };
  const ui = new WeChatCanvasUI(app as unknown as SquishyWorkshopApp);
  function tap(x: number, y: number, cancelled = false) {
    const captured = ui.beginPress(x, y);
    ui.endPress(cancelled);
    return captured;
  }
  function choose(label: string, cancel = false) {
    const pt = labels.get(label);
    if (!pt) throw new Error(`找不到按钮「${label}」`);
    return tap(pt[0], pt[1], cancel);
  }
  return { app, ui, tap, choose };
}

afterEach(() => vi.unstubAllGlobals());

describe('微信工作台', () => {
  it('切到吹干时保留工艺切换位置，空出的空间交还给模型', () => {
    const { app, ui, tap, choose } = mount();
    ui.render(snapshot({ makeStep: 'finish', finishRoute: 'wax', waxSubMode: 'dip' }));
    choose('吹干');
    expect(app.setWaxSubMode).toHaveBeenCalledWith('dry');
    ui.render(snapshot({ makeStep: 'finish', finishRoute: 'wax', waxSubMode: 'dry' }));
    expect(tap(180, 510)).toBe(false);
    tap(270, 574);
    expect(app.setWaxSubMode).toHaveBeenLastCalledWith('dip');
    ui.dispose();
  });

  it('取消或点击遮罩不会跳步，面板内空白也不会触发灌胶', () => {
    const { app, ui, tap, choose } = mount();
    ui.render(snapshot({}));
    tap(60, 88);
    expect(tap(120, 206)).toBe(true);
    choose('埋料', true);
    tap(80, 90);
    expect(app.setMakeStep).not.toHaveBeenCalled();
    expect(tap(190, 320)).toBe(false);
    tap(60, 88);
    choose('埋料');
    expect(app.setMakeStep).toHaveBeenCalledWith('fill');
    ui.dispose();
  });

  it('换模时已有的装饰受确认框保护', () => {
    const { app, ui, tap, choose } = mount();
    ui.render(snapshot({}));
    tap(120, 545);
    choose('取消');
    expect(app.setShape).not.toHaveBeenCalled();
    tap(120, 545);
    choose('确认替换');
    expect(app.setShape).toHaveBeenCalledExactlyOnceWith('loaf');
    ui.dispose();
  });

  it('按住时收起把玩栏，恢复后可以再次翻底和切换工具', () => {
    const { app, ui, tap, choose } = mount();
    ui.render(snapshot({ tab: 'play' }));
    ui.setInteracting(true);
    expect(tap(220, 620)).toBe(false);
    ui.setInteracting(false);
    tap(220, 620);
    expect(app.flipSquishy).toHaveBeenCalledTimes(1);
    tap(80, 620);
    choose('拉扯');
    expect(app.setPlayGesture).toHaveBeenCalledWith('stretch');
    ui.dispose();
  });

  it('按当前工艺显示相应的进度，完成后更新操作说明', () => {
    const wax = snapshot({ makeStep: 'finish', finishRoute: 'wax', waxSubMode: 'dip',
      coatPercent: 75, glaze2Id: 'lemon_glaze', coat2Percent: 31, dryPercent: 48 });
    expect(makeGuide(wax).percent).toBe(31);
    expect(makeGuide({ ...wax, waxSubMode: 'dry' }).percent).toBe(48);
    expect(makeGuide(snapshot({ pourPercent: 100 })).hint).toContain('灌满');
    expect(makeGuide(snapshot({ makeStep: 'demold', demoldPercent: 100 })).hint).toContain('试');
  });

  it('爆浆提示仅出现在有流心和脆皮的深捏状态', () => {
    const show = snapshot({ coatPercent: 80, lavaPercent: 100 });
    expect(playHint(show)).toContain('流心');
    expect(playHint({ ...show, coatPercent: 0 })).not.toContain('流心');
    expect(playHint({ ...show, lavaPercent: 0 })).not.toContain('流心');
    expect(playHint({ ...show, playGesture: 'turn' })).toContain('拖动');
  });
});
