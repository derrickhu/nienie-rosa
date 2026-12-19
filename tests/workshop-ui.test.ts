import { afterEach, describe, expect, it, vi } from 'vitest';
import { WeChatCanvasUI } from '../src/ui/WeChatCanvasUI';
import { makeGuide, playHint } from '../src/ui/WorkshopGuide';
import type { SquishyWorkshopApp, WorkshopSnapshot } from '../src/workshop/SquishyWorkshopApp';

function snapshot(state: Partial<WorkshopSnapshot>): WorkshopSnapshot {
  return {
    tab: 'make', makeStep: 'mold', shapeId: 'rice_cake', pourPercent: 0, fillCategory: 'pets', fillingCounts: {},
    coatPercent: 0, crackPercent: 0, shop: {}, saleValuation: {}, shelf: [],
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
    createLinearGradient: () => ({ addColorStop: noop }),
  },
    { get: (obj, key) => Reflect.get(obj, key) ?? noop });
  vi.stubGlobal('wx', {
    createCanvas: () => ({ getContext: () => drawing }),
    createImage: () => ({}),
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, safeArea: { top: 20, bottom: 667 } }),
  });
  const app = {
    setTab: vi.fn(), setMakeStep: vi.fn(), flipSquishy: vi.fn(), replaySqueeze: vi.fn(),
    undoChoice: vi.fn(), setGlaze: vi.fn(), setFlockColor: vi.fn(), injectLava: vi.fn(),
    setShape: vi.fn(), setFinishRoute: vi.fn(), stepMakeBy: vi.fn(), setPigment: vi.fn(),
    setSkin: vi.fn(), setFillingCategory: vi.fn(), addFilling: vi.fn(), setDecorColor: vi.fn(),
    setPipingNozzle: vi.fn(), setCreamColor: vi.fn(), setActiveTopping: vi.fn(),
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
  return { app, ui, tap, choose, labels };
}

afterEach(() => vi.unstubAllGlobals());

describe('微信工作台', () => {
  it('流心挤空后引导复原，取消点击不触发，复原与打包分开', () => {
    const { app, ui, choose } = mount();
    const done = snapshot({ makeStep: 'squeeze', lavaFlavor: 'matcha', lavaPercent: 0, crackPercent: 15 });
    expect(playHint(done)).toContain('复原');
    ui.render(done);
    choose('复原', true);
    expect(app.replaySqueeze).not.toHaveBeenCalled();
    choose('复原');
    expect(app.replaySqueeze).toHaveBeenCalledOnce();
    expect(app.setTab).not.toHaveBeenCalled();
    ui.dispose();
  });

  it('立体确认按钮按下时保持原命中区，滑出后回到原点也不覆盖进度', () => {
    const { app, ui, choose } = mount();
    ui.render(snapshot({ decorated: true }));
    choose('吐司砖');
    const x = 300, y = 370;
    expect(ui.beginPress(x, y)).toBe(true);
    ui.movePress(80, y);
    ui.movePress(x, y);
    expect(ui.endPress(false)).toBe(false);
    expect(app.setShape).not.toHaveBeenCalled();
    choose('确认替换');
    expect(app.setShape).toHaveBeenCalledExactlyOnceWith('loaf');
    ui.dispose();
  });

  it('完成一层才可叠色，二层和植绒锁住冲突选择，撤回支持取消', () => {
    const { app, ui, choose, labels } = mount();
    const wax = snapshot({ makeStep: 'finish', finishRoute: 'wax', waxSubMode: 'dip', glazeId: 'mint_glaze' });
    ui.render(wax);
    choose('植绒');
    expect(app.setFinishRoute).toHaveBeenCalledOnce();
    const locked = { ...wax, finishLocked: true, coatPercent: 21 };
    ui.render(locked);
    choose('植绒');
    choose('不加工');
    choose('樱花粉脆');
    expect(app.setGlaze).not.toHaveBeenCalled();
    expect(app.setFinishRoute).toHaveBeenCalledOnce();
    const dry = { ...locked, waxSubMode: 'dry' as const, coatPercent: 100, dryPercent: 100 };
    ui.render({ ...dry, canDipLayer2: true });
    choose('樱花粉脆');
    expect(app.setGlaze).toHaveBeenCalledExactlyOnceWith('pink_sugar');
    ui.render({ ...dry, glaze2Id: 'pink_sugar', coat2Percent: 100 });
    choose('撤回二层', true);
    expect(app.undoChoice).not.toHaveBeenCalled();
    choose('撤回二层');
    expect(app.undoChoice).toHaveBeenCalledOnce();
    ui.render({ ...wax, finishRoute: 'flock', flockPercent: 40, flockColorId: 'peach_fuzz', finishLocked: true });
    choose('蘸蜡');
    choose('薄荷绒');
    expect(app.setFlockColor).not.toHaveBeenCalled();
    expect(app.setFinishRoute).toHaveBeenCalledOnce();
    expect(labels.has('撤回植绒')).toBe(true);
    ui.dispose();
  });

  it('锁住不同口味，允许注入同味和继续添加小料', () => {
    const { app, ui, choose } = mount();
    const s = snapshot({ makeStep: 'fill', fillCategory: 'lava', lavaFlavor: 'matcha', lavaPercent: 45 });
    ui.render(s);
    choose('拉丝芝士');
    choose('宇治抹茶');
    expect(app.injectLava).toHaveBeenCalledExactlyOnceWith('matcha');
    choose('撤回流心');
    expect(app.undoChoice).toHaveBeenCalledOnce();
    ui.render({ ...s, fillCategory: 'pets' });
    choose('企鹅');
    expect(app.addFilling).toHaveBeenCalledWith('penguin');
    ui.dispose();
  });

  it('蘸蜡和吹干按顺序开放，选第二层后再次锁住下一步', () => {
    const { app, ui, tap, choose, labels } = mount();
    const wax = snapshot({ makeStep: 'finish', finishRoute: 'wax', waxSubMode: 'dip' });
    ui.render(wax);
    expect(labels.has('吹干')).toBe(false);
    expect(labels.has('去装饰')).toBe(false);
    expect(labels.has('樱花粉脆')).toBe(true);
    ui.render({ ...wax, coatPercent: 100 });
    expect(labels.has('松手换吹风机')).toBe(true);
    const dry = { ...wax, waxSubMode: 'dry' as const, coatPercent: 100, dryPercent: 55 };
    ui.render(dry);
    expect(labels.has('吹干')).toBe(true);
    expect(labels.has('樱花粉脆')).toBe(false);
    expect(tap(180, 510)).toBe(false);
    ui.render({ ...dry, dryPercent: 100, canDipLayer2: true });
    expect(labels.has('樱花粉脆')).toBe(true);
    choose('去装饰');
    expect(app.stepMakeBy).toHaveBeenCalledWith(1);
    ui.render({ ...wax, glaze2Id: 'lemon_glaze', coatPercent: 100, coat2Percent: 23 });
    expect(labels.has('去装饰')).toBe(false);
    expect(labels.has('长按捏捏叠色')).toBe(true);
    ui.dispose();
  });

  it('从进度表只能回退，菜单不能提前卖货，空白和取消都不会触发制作', () => {
    const { app, ui, tap, choose } = mount();
    ui.render(snapshot({}));
    choose('1/7  灌模');
    expect(tap(120, 206)).toBe(true);
    choose('加料', true);
    choose('加料');
    expect(app.setMakeStep).not.toHaveBeenCalled();
    tap(80, 90);
    expect(tap(190, 320)).toBe(false);
    choose('菜单');
    choose('卖货');
    expect(app.setTab).not.toHaveBeenCalled();
    choose('×');
    ui.render(snapshot({ makeStep: 'demold', demoldPercent: 50 }));
    choose('4/7  脱模');
    choose('加料');
    expect(app.setMakeStep).toHaveBeenCalledExactlyOnceWith('fill');
    ui.dispose();
  });

  it('上排选胶体，下排选色，中央可搅拌，未完成时没有下一步', () => {
    const { app, ui, tap, choose, labels } = mount();
    ui.render(snapshot({ makeStep: 'mix', mixPercent: 73, pigmentId: 'ice_blue' }));
    expect(labels.get('星光流沙')![1]).toBeLessThan(200);
    expect(labels.get('樱花粉')![1]).toBeGreaterThan(450);
    choose('奶油泥');
    expect(app.setSkin).toHaveBeenCalledWith('cream_mud');
    choose('星光流沙');
    choose('樱花粉');
    expect(app.setSkin).toHaveBeenCalledWith('glitter_slime');
    expect(app.setPigment).toHaveBeenCalledWith('sakura_pink');
    expect(tap(150, 310)).toBe(false);
    expect(labels.has('去加料')).toBe(false);
    ui.render(snapshot({ makeStep: 'mix', mixPercent: 100 }));
    choose('去加料');
    expect(app.stepMakeBy).toHaveBeenCalledWith(1);
    ui.dispose();
  });

  it('工具只带出自己的选项，加料可重复且可跳过', () => {
    const { app, ui, choose, labels } = mount();
    const fill = snapshot({ makeStep: 'fill' });
    ui.render(fill);
    expect(labels.has('不加料，去脱模')).toBe(true);
    choose('企鹅');
    choose('企鹅');
    expect(app.addFilling).toHaveBeenCalledTimes(2);
    choose('流心');
    expect(app.setFillingCategory).toHaveBeenCalledWith('lava');
    ui.render({ ...fill, fillCategory: 'lava', lavaPercent: 45 });
    expect(labels.has('企鹅')).toBe(false);
    expect(labels.has('拉丝芝士')).toBe(true);
    expect(labels.has('去脱模')).toBe(true);
    ui.dispose();
  });

  it('花嘴、奶油色、淋酱、撒糖和饰品无需弹窗，切换后旧选项失效', () => {
    const { app, ui, choose, labels } = mount();
    const decor = snapshot({ makeStep: 'decorate', activeDecorTool: 'piping_bag' });
    ui.render(decor);
    choose('玫瑰旋嘴');
    choose('草莓');
    expect(app.setPipingNozzle).toHaveBeenCalledWith('rose');
    expect(app.setCreamColor).toHaveBeenCalledWith('strawberry_pink');
    ui.render({ ...decor, activeDecorTool: 'sauce_bottle' });
    expect(labels.has('草莓')).toBe(false);
    choose('莓果');
    expect(app.setDecorColor).toHaveBeenCalledWith('sauce_bottle', '#ce2757');
    ui.render({ ...decor, activeDecorTool: 'sprinkle_shaker' });
    expect(labels.has('莓果')).toBe(false);
    choose('彩虹');
    expect(app.setDecorColor).toHaveBeenCalledWith('sprinkle_shaker', '');
    ui.render({ ...decor, activeDecorTool: 'tweezers', decorated: true });
    expect(labels.has('彩虹')).toBe(false);
    choose('糖草莓');
    expect(app.setActiveTopping).toHaveBeenCalledWith('strawberry');
    expect(labels.has('完成，去试捏')).toBe(true);
    ui.dispose();
  });

  it('换模时已有的装饰受确认框保护', () => {
    const { app, ui, choose } = mount();
    ui.render(snapshot({ decorated: true }));
    choose('吐司砖');
    choose('取消');
    expect(app.setShape).not.toHaveBeenCalled();
    choose('吐司砖');
    choose('确认替换');
    expect(app.setShape).toHaveBeenCalledExactlyOnceWith('loaf');
    ui.dispose();
  });

  it('把玩直接接收触摸，收起操作栏后能正确恢复翻底入口', () => {
    const { app, ui, tap, choose } = mount();
    ui.render(snapshot({ tab: 'play' }));
    ui.setInteracting(true);
    expect(tap(220, 620)).toBe(false);
    ui.setInteracting(false);
    choose('翻底');
    expect(app.flipSquishy).toHaveBeenCalledTimes(1);
    expect(() => choose('拉扯')).toThrow();
    ui.dispose();
  });

  it('按当前工艺显示相应的进度，完成后更新操作说明', () => {
    const wax = snapshot({ makeStep: 'finish', finishRoute: 'wax', waxSubMode: 'dip',
      coatPercent: 75, glaze2Id: 'lemon_glaze', coat2Percent: 31, dryPercent: 48 });
    expect(makeGuide(wax).percent).toBe(31);
    expect(makeGuide({ ...wax, waxSubMode: 'dry' }).percent).toBe(48);
    expect(makeGuide(snapshot({ pourPercent: 100 })).hint).toContain('灌满');
    expect(makeGuide(snapshot({ makeStep: 'demold', demoldPercent: 100 })).next).toBe('选表面工艺');
  });

  it('爆浆提示仅出现在有流心和脆皮的深捏状态', () => {
    const show = snapshot({ coatPercent: 80, lavaPercent: 100 });
    expect(playHint(show)).toContain('流心');
    expect(playHint({ ...show, coatPercent: 0 })).not.toContain('流心');
    expect(playHint({ ...show, lavaPercent: 0 })).not.toContain('流心');
    expect(playHint({ ...show, crackPercent: 100 })).not.toContain('流心');
  });
});
