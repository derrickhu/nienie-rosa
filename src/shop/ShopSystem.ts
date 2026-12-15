import { PACKAGE_STYLES } from '../config/catalog';
import type {
  CustomerOrder,
  FinishRoute,
  LavaFlavorId,
  PackageStyleId,
  SaleValuation,
  ShapeId,
  ShopProgress,
  SkinId,
} from '../types/squishy';

export interface SquishyCraftSummary {
  shapeId: ShapeId;
  skinId: SkinId;
  swirlPercent: number;
  charmCount: number;
  lavaFlavor: LavaFlavorId;
  lavaLevel: number; // 0..100
  finishRoute: FinishRoute;
  coatPercent: number;
  coat2Percent: number;
  flockPercent: number;
  creamCount: number;
  accessoryCount: number;
  packageStyle: PackageStyleId;
}

export const CUSTOMER_ORDERS: CustomerOrder[] = [
  {
    id: 'ord_lava_ricecake',
    customerName: '甜品控小桃',
    avatarEmoji: '🍡',
    title: '爆浆脆皮年糕控',
    requirementText: '想要：含爆浆流心（脆皮年糕更佳！）',
    bonusMultiplier: 1.6,
  },
  {
    id: 'ord_piping_queen',
    customerName: '咕卡少女露露',
    avatarEmoji: '🧁',
    title: '奶油裱花收藏家',
    requirementText: '想要：至少 3 处奶油胶花或树脂饰品',
    bonusMultiplier: 1.5,
  },
  {
    id: 'ord_double_wax',
    customerName: 'ASMR 主播阿柠',
    avatarEmoji: '🎧',
    title: '双层脆皮破壳狂',
    requirementText: '想要：脆皮蜡壳工艺（双层撞色满星！）',
    bonusMultiplier: 1.55,
  },
  {
    id: 'ord_velvet_cat',
    customerName: '猫奴团子',
    avatarEmoji: '🐾',
    title: '毛茸茸植绒发烧友',
    requirementText: '想要：拍上毛茸茸植绒手粉工艺',
    bonusMultiplier: 1.55,
  },
  {
    id: 'ord_slow_butter',
    customerName: '解压老周',
    avatarEmoji: '🧈',
    title: '3.5秒慢回弹死忠',
    requirementText: '想要：慢回土豆泥胶体手感',
    bonusMultiplier: 1.5,
  },
  {
    id: 'ord_blind_box',
    customerName: '盲盒玩家小星',
    avatarEmoji: '🐧',
    title: '满料透明盲盒控',
    requirementText: '想要：内芯埋入 ≥3 件 3D 盲盒小料',
    bonusMultiplier: 1.45,
  },
  {
    id: 'ord_cheese_yolk',
    customerName: '芝士脑袋米粒',
    avatarEmoji: '🧀',
    title: '芝士蛋黄爆浆狂',
    requirementText: '想要：拉丝芝士或咸蛋黄流心爆浆',
    bonusMultiplier: 1.65,
  },
  {
    id: 'ord_gift_box',
    customerName: '精致送礼阿橘',
    avatarEmoji: '🎁',
    title: '伴手礼盒定制单',
    requirementText: '想要：用日系烘焙盒或盲袋礼包装打包',
    bonusMultiplier: 1.45,
  },
];

export function computeShopRank(totalEarned: number): string {
  if (totalEarned >= 900) return 'Lv.4 顶流手作旗舰店';
  if (totalEarned >= 420) return 'Lv.3 网红捏捏打卡屋';
  if (totalEarned >= 160) return 'Lv.2 社区烘焙捏捏坊';
  return 'Lv.1 巷口手作小摊';
}

export function createInitialShopProgress(): ShopProgress {
  return {
    coins: 0,
    soldCount: 0,
    totalEarned: 0,
    rankTitle: computeShopRank(0),
    activeOrderIndex: 0,
  };
}

export function getActiveCustomerOrder(progress: ShopProgress): CustomerOrder {
  const idx = Math.abs(progress.activeOrderIndex) % CUSTOMER_ORDERS.length;
  return CUSTOMER_ORDERS[idx];
}

export function checkOrderMatch(summary: SquishyCraftSummary, order: CustomerOrder): boolean {
  switch (order.id) {
    case 'ord_lava_ricecake':
      return summary.lavaFlavor !== 'none' && summary.lavaLevel >= 20;
    case 'ord_piping_queen':
      return summary.creamCount + summary.accessoryCount >= 3;
    case 'ord_double_wax':
      return summary.coatPercent >= 40;
    case 'ord_velvet_cat':
      return summary.flockPercent >= 20;
    case 'ord_slow_butter':
      return summary.skinId === 'slow_butter';
    case 'ord_blind_box':
      return summary.charmCount >= 3;
    case 'ord_cheese_yolk':
      return (
        (summary.lavaFlavor === 'cheese' || summary.lavaFlavor === 'salted_egg') &&
        summary.lavaLevel >= 20
      );
    case 'ord_gift_box':
      return summary.packageStyle === 'gift_box' || summary.packageStyle === 'blind_bag';
    default:
      return false;
  }
}

/** Deterministic, transparent craft valuation so players immediately feel why crafting richly earns more! */
export function evaluateSquishySale(
  summary: SquishyCraftSummary,
  order: CustomerOrder,
): SaleValuation {
  const basePrice = 18;
  let craftBonus = 0;
  const breakdownTags: string[] = [];

  if (summary.shapeId === 'rice_cake') {
    craftBonus += 6;
    breakdownTags.push('爆浆年糕模 +6');
  }
  if (summary.swirlPercent >= 20) {
    craftBonus += 6;
    breakdownTags.push('手搅拉花 +6');
  }
  if (summary.charmCount > 0) {
    const cVal = Math.min(24, summary.charmCount * 4);
    craftBonus += cVal;
    breakdownTags.push(`3D盲盒×${summary.charmCount} +${cVal}`);
  }
  if (summary.lavaFlavor !== 'none' && summary.lavaLevel >= 20) {
    craftBonus += 16;
    breakdownTags.push('爆浆流心 +16');
  }
  if (summary.coat2Percent >= 25) {
    craftBonus += 24;
    breakdownTags.push('双层撞色脆皮 +24');
  } else if (summary.coatPercent >= 35) {
    craftBonus += 12;
    breakdownTags.push('脆皮蜡壳 +12');
  }
  if (summary.flockPercent >= 20) {
    craftBonus += 16;
    breakdownTags.push('植绒手粉 +16');
  }
  const decorTotal = summary.creamCount + summary.accessoryCount;
  if (decorTotal > 0) {
    const dVal = Math.min(24, decorTotal * 3);
    craftBonus += dVal;
    breakdownTags.push(`奶油与饰品×${decorTotal} +${dVal}`);
  }

  const pkg = PACKAGE_STYLES.find((p) => p.id === summary.packageStyle) ?? PACKAGE_STYLES[0];
  const packBonus = pkg.priceBonus;
  breakdownTags.push(`${pkg.label} +${packBonus}`);

  const orderMatched = checkOrderMatch(summary, order);
  const orderMultiplier = orderMatched ? order.bonusMultiplier : 1.0;
  const subtotal = basePrice + craftBonus + packBonus;
  const totalCoins = Math.round(subtotal * orderMultiplier);

  let stars = 3;
  if (totalCoins >= 95 || (orderMatched && craftBonus >= 36)) stars = 5;
  else if (totalCoins >= 60 || orderMatched) stars = 4;

  return {
    basePrice,
    craftBonus,
    packBonus,
    orderMultiplier,
    totalCoins,
    stars,
    orderMatched,
    breakdownTags: breakdownTags.slice(0, 4),
  };
}
