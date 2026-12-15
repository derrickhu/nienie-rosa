import type { WorkshopSnapshot } from '../workshop/SquishyWorkshopApp';

export const GESTURE_GUIDES = {
  hold: { label: '深捏', hint: '按住捏捏，松手看它回弹' },
  tap: { label: '轻戳', hint: '用指尖快速点一下捏捏' },
  stretch: { label: '拉扯', hint: '按住捏捏向外拉，再松手' },
  rub: { label: '揉搓', hint: '按住表面，来回滑动' },
  turn: { label: '旋转', hint: '在画面上拖动，换个角度看' },
} satisfies Record<WorkshopSnapshot['playGesture'], { label: string; hint: string }>;

const DECOR_HINTS = {
  piping_bag: '点按挤出奶油花，拖动裱花',
  sauce_bottle: '在捏捏上来回拖动淋酱',
  tweezers: '选好饰品，点在捏捏上',
  sprinkle_shaker: '轻点捏捏，撒上彩糖',
};

export function playHint(s: WorkshopSnapshot): string {
  if (s.playGesture === 'hold' && s.coatPercent > 10 && s.crackPercent < 100) {
    return s.lavaPercent > 0 ? '按住脆皮，捏破看流心' : '按住捏捏，捏碎脆皮';
  }
  return GESTURE_GUIDES[s.playGesture].hint;
}

export function makeGuide(s: WorkshopSnapshot): { hint: string; percent?: number } {
  switch (s.makeStep) {
    case 'mold':
      return { hint: s.pourPercent >= 100 ? '灌满了，下一步调颜色' : '选好模具，长按倒入胶液', percent: s.pourPercent };
    case 'mix':
      return { hint: s.mixPercent >= 100 ? '调好了，下一步加馅料' : '选个颜色，在胶面画圈搅拌', percent: s.mixPercent };
    case 'fill':
      return s.fillCategory === 'lava'
        ? { hint: s.lavaPercent > 0 ? '已注入流心，还可以加料' : '点选口味，注入流心', percent: s.lavaPercent }
        : { hint: '点选小料，可以混搭' };
    case 'demold':
      return { hint: s.demoldPercent >= 100 ? '脱模啦，试着捏一下' : '按住往下滑，剥开模具', percent: s.demoldPercent };
    case 'finish':
      if (s.finishRoute === 'bare') return { hint: '保留裸胚，直接去装饰' };
      if (s.finishRoute === 'flock') return { hint: '选好颜色，轻拍捏捏上粉', percent: s.flockPercent };
      if (s.waxSubMode === 'dry') {
        const hint = s.canDipLayer2 && !s.glaze2Id ? '已吹脆，可回到蘸蜡叠色'
          : s.dryPercent >= 85 ? '吹好了，下一步加装饰' : '长按吹干，做出酥脆外壳';
        return { hint, percent: s.dryPercent };
      }
      return {
        hint: s.glaze2Id ? '长按再蘸一层，松手后吹干' : '长按蘸蜡，松手后选吹干',
        percent: s.glaze2Id ? s.coat2Percent : s.coatPercent,
      };
    case 'decorate':
      return { hint: DECOR_HINTS[s.activeDecorTool] };
    case 'squeeze':
      return { hint: '做好啦！按住试试手感' };
  }
}
