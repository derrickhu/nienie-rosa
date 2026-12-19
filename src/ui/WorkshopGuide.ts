import { SKIN_PRESETS } from '../config/catalog';
import type { WorkshopSnapshot } from '../workshop/SquishyWorkshopApp';

export interface Guide {
  art: number | string;
  hint: string;
  percent?: number;
  motion?: 'press' | 'swirl' | 'down' | 'tap' | 'slide' | 'pick';
  /** Only a named, available destination can advance the workflow. */
  next?: string;
}

const DECOR_GUIDES: Record<WorkshopSnapshot['activeDecorTool'], Guide> = {
  piping_bag: { art: 6, hint: '点按挤花，滑动裱边', motion: 'tap' },
  sauce_bottle: { art: 'tool_sauce_bottle', hint: '在表面划线淋酱', motion: 'slide' },
  tweezers: { art: 'tool_tweezers', hint: '点表面贴上饰品', motion: 'tap' },
  sprinkle_shaker: { art: 'tool_sprinkle_shaker', hint: '轻点表面撒糖', motion: 'tap' },
};

export function playHint(s: WorkshopSnapshot): string {
  if (s.lavaFlavor && s.lavaFlavor !== 'none' && s.lavaPercent === 0) return '流心挤完啦，点复原再捏';
  if (s.coatPercent > 10 && s.crackPercent < 100) {
    return s.lavaPercent > 0 ? '长按捏出流心' : '长按捏碎脆皮';
  }
  if (s.lavaFlavor && s.lavaFlavor !== 'none' && s.lavaPercent > 0) return '按扁捏捏，挤出夹心';
  return SKIN_PRESETS.find(skin => skin.id === s.skinId)?.touchHint ?? '轻戳回弹，长按深捏';
}

export function makeGuide(s: WorkshopSnapshot): Guide {
  switch (s.makeStep) {
    case 'mold':
      return s.pourPercent >= 100 ? { art: 10, hint: '模具灌满啦', next: '去调胶' }
        : { art: 1, hint: '长按模具倒胶', percent: s.pourPercent, motion: 'press' };
    case 'mix': {
      const feel = SKIN_PRESETS.find(skin => skin.id === s.skinId)?.touchHint ?? '调胶';
      return s.mixPercent >= 100 ? { art: 10, hint: `胶已拌匀 · ${feel}`, next: '去加料' }
        : { art: 2, hint: `${feel} · 画圈搅拌`, percent: s.mixPercent, motion: 'swirl' };
    }
    case 'fill': {
      const filled = s.lavaPercent > 0 || Object.values(s.fillingCounts).some(n => n > 0);
      const hint = s.fillCategory === 'lava'
        ? s.lavaPercent >= 100 ? '流心已注满' : s.lavaPercent > 0 ? '再点同口味加量' : '点下方口味注入流心'
        : '点下方加料，可多选';
      return { art: 3, hint, motion: filled ? undefined : 'pick', next: filled ? '去脱模' : '不加料，去脱模' };
    }
    case 'demold':
      return s.demoldPercent >= 100 ? { art: 10, hint: '脱模成功', next: '选表面工艺' }
        : { art: 4, hint: '按住模具向下滑', percent: s.demoldPercent, motion: 'down' };
    case 'finish': {
      const next = '去装饰';
      if (s.finishRoute === 'bare') return { art: 'shape_' + s.shapeId, hint: '保留原来的手感', next };
      if (s.finishRoute === 'flock') {
        return s.flockPercent > 0 ? { art: 10, hint: '已上粉，可继续拍', next }
          : { art: 'tool_powder_sieve', hint: '轻拍表面扑上绒粉', motion: 'tap' };
      }
      if (s.waxSubMode === 'dry') {
        return s.dryPercent >= 100
          ? { art: 10, hint: s.glaze2Id ? '双色脆皮做好啦' : '已吹干，可选新色叠一层', next }
          : { art: 'tool_hairdryer', hint: '长按捏捏吹干', percent: s.dryPercent, motion: 'press' };
      }
      const coat = s.glaze2Id ? s.coat2Percent : s.coatPercent;
      return coat >= 100 ? { art: 'tool_hairdryer', hint: '松手换吹风机', percent: coat }
        : { art: 5, hint: s.glaze2Id ? '长按捏捏叠色' : '长按捏捏蘸蜡', percent: coat, motion: 'press' };
    }
    case 'decorate':
      return { ...DECOR_GUIDES[s.activeDecorTool], next: s.decorated ? '完成，去试捏' : '不装饰，去试捏' };
    case 'squeeze':
      return { art: 10, hint: playHint(s), motion: 'press' };
  }
}
