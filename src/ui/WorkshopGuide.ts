import type { WorkshopSnapshot } from '../workshop/SquishyWorkshopApp';

type Illustration = number | string;
export interface Guide {
  art: Illustration;
  hint: string;
  percent?: number;
  motion?: 'press' | 'swirl' | 'down' | 'tap' | 'slide' | 'pick';
}

const DECOR_GUIDES: Record<WorkshopSnapshot['activeDecorTool'], Guide> = {
  piping_bag: { art: 6, hint: '轻点挤奶油', motion: 'tap' },
  sauce_bottle: { art: 'tool_sauce_bottle', hint: '滑动淋酱', motion: 'slide' },
  tweezers: { art: 'tool_tweezers', hint: '点一下贴饰品', motion: 'tap' },
  sprinkle_shaker: { art: 'tool_sprinkle_shaker', hint: '点一下撒糖', motion: 'tap' },
};

export function playHint(s: WorkshopSnapshot): string {
  if (s.coatPercent > 10 && s.crackPercent < 100) {
    return s.lavaPercent > 0 ? '长按捏出流心' : '长按捏碎脆皮';
  }
  return '轻戳回弹，长按深捏';
}

export function makeGuide(s: WorkshopSnapshot): Guide {
  switch (s.makeStep) {
    case 'mold':
      return s.pourPercent >= 100 ? { art: 10, hint: '灌满啦，去调色' }
        : { art: 1, hint: '长按倒胶', percent: s.pourPercent, motion: 'press' };
    case 'mix':
      return s.mixPercent >= 100 ? { art: 10, hint: '调好了，去加料' }
        : { art: 2, hint: '画圈搅拌', percent: s.mixPercent, motion: 'swirl' };
    case 'fill':
      return s.fillCategory === 'lava' && s.lavaPercent > 0
        ? { art: 'fill_cheese_mochi', hint: '已注入流心', percent: s.lavaPercent }
        : { art: 3, hint: '点一下加料', motion: 'pick' };
    case 'demold':
      return s.demoldPercent >= 100 ? { art: 10, hint: '脱模啦，试捏一下' }
        : { art: 4, hint: '下滑脱模', percent: s.demoldPercent, motion: 'down' };
    case 'finish':
      if (s.finishRoute === 'bare') return { art: 'shape_' + s.shapeId, hint: '保留原色' };
      if (s.finishRoute === 'flock') {
        return { art: 'tool_powder_sieve', hint: '轻拍上粉', percent: s.flockPercent, motion: 'tap' };
      }
      if (s.waxSubMode === 'dry') {
        return s.dryPercent >= 85 ? { art: 10, hint: '吹好了，去装饰' }
          : { art: 'tool_hairdryer', hint: '长按吹干', percent: s.dryPercent, motion: 'press' };
      }
      const coat = s.glaze2Id ? s.coat2Percent : s.coatPercent;
      return coat >= 80 ? { art: 'tool_hairdryer', hint: '选吹风机吹干', percent: coat }
        : { art: 5, hint: s.glaze2Id ? '长按叠色' : '长按蘸蜡', percent: coat, motion: 'press' };
    case 'decorate':
      return DECOR_GUIDES[s.activeDecorTool];
    case 'squeeze':
      return { art: 10, hint: '做好啦，试捏一下', motion: 'press' };
  }
}
