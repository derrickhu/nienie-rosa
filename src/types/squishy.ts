export type AppTab = 'make' | 'play' | 'pack' | 'shelf';

export type MakeStep =
  | 'mold'
  | 'mix'
  | 'fill'
  | 'demold'
  | 'finish'
  | 'decorate'
  | 'squeeze';

export type FinishRoute = 'wax' | 'flock' | 'bare';

export type WaxSubMode = 'dip' | 'dry';

export type ShapeId = 'loaf' | 'butter' | 'mochi_pillow' | 'crystal_ball' | 'rice_cake';

export type SkinId =
  | 'water_jelly'
  | 'glitter_slime'
  | 'slow_butter'
  | 'fluffy_mochi'
  | 'cream_mud';

export type PigmentId =
  | 'ice_blue'
  | 'sakura_pink'
  | 'butter_yellow'
  | 'taro_lilac'
  | 'mint_cream'
  | 'crystal_clear';

export type FlockColorId =
  | 'snow_white'
  | 'peach_fuzz'
  | 'butter_cream'
  | 'taro_velvet'
  | 'mint_velvet';

export type FillingCategory = 'pets' | 'food' | 'lava';

export type LavaFlavorId =
  | 'none'
  | 'cheese'
  | 'salted_egg'
  | 'matcha'
  | 'berry_jam'
  | 'molten_choco';

export type PipingNozzleId = 'star' | 'rose' | 'petal' | 'shell' | 'ribbon';

export type CreamColorId =
  | 'milk_white'
  | 'strawberry_pink'
  | 'matcha_green'
  | 'taro_milk'
  | 'mango_cream'
  | 'choco_mousse';

export type PackageStyleId = 'opp_zip' | 'gift_box' | 'blind_bag';

export type FillingId =
  | 'penguin'
  | 'snowman'
  | 'bear'
  | 'cat_paw'
  | 'capybara'
  | 'seal'
  | 'boba_cup'
  | 'xiaolongbao'
  | 'cheese_mochi'
  | 'dango'
  | 'egg_yolk'
  | 'mango_cube';

/** DIY handmade resin & decoden craft accessories (NO raw grocery fruit!) */
export type ToppingId =
  | 'bow'
  | 'macaron'
  | 'oreo'
  | 'donut'
  | 'waffle'
  | 'cat_paw'
  | 'bear'
  | 'peach'
  | 'strawberry'
  | 'cream';

export type GlazeId =
  | 'pink_sugar'
  | 'lilac_wax'
  | 'lemon_glaze'
  | 'mint_glaze'
  | 'white_frost'
  | 'cocoa_crisp';

export type DecorToolId =
  | 'piping_bag'
  | 'sauce_bottle'
  | 'tweezers'
  | 'sprinkle_shaker';

export interface ShapePreset {
  id: ShapeId;
  label: string;
  labelEn: string;
  halfExtents: [number, number, number];
  cornerRadius: number;
  icon: string;
}

export interface SkinPreset {
  id: SkinId;
  label: string;
  labelEn: string;
  feelTag: string;
  touchHint: string;
  /** Loaded response is independent of the free spring and memory on release. */
  response: {
    /** Fraction of a shaped contour that remains when the springs settle. */
    shapeMemory: number;
    compliance: number;
    spread: number;
    squash: number;
    stretch: number;
    collapse: number;
    creep: number;
  };
  swatch: string;
  coreColor: string;
  attenuationColor: string;
  transmission: number;
  ior: number;
  thickness: number;
  attenuationDistance: number;
  roughness: number;
  clearcoat: number;
  iridescence: number;
  sheen: number;
  glitter: number;
  grainStrength: number;
  frostedRim: number;
  stiffness: number;
  damping: number;
  globalStiffness: number;
  globalDamping: number;
  plasticity: number;
  reboundRate: number;
  audioKind: 'jelly' | 'butter' | 'mochi' | 'cream';
}

export interface PigmentPreset {
  id: PigmentId;
  label: string;
  swatch: string;
  swirlColor: string;
  tintColor: string;
}

export interface FlockPreset {
  id: FlockColorId;
  label: string;
  swatch: string;
  color: string;
}

export interface LavaPreset {
  id: Exclude<LavaFlavorId, 'none'>;
  label: string;
  swatch: string;
  color: string;
  emissive: string;
  viscosity: number; // 0.5..1.0 slower thicker flow
}

export interface PipingNozzlePreset {
  id: PipingNozzleId;
  label: string;
  hint: string;
}

export interface CreamColorPreset {
  id: CreamColorId;
  label: string;
  swatch: string;
  color: string;
}

export interface PackageStylePreset {
  id: PackageStyleId;
  label: string;
  desc: string;
  priceBonus: number;
  accentColor: string;
}

export interface FillingPreset {
  id: FillingId;
  category: Exclude<FillingCategory, 'lava'>;
  label: string;
  labelEn: string;
  swatch: string;
  icon: string;
  radius: number;
}

export interface ToppingPreset {
  id: ToppingId;
  label: string;
  radius: number;
  iconKey: string;
  glbKey: string;
}

export interface GlazePreset {
  id: GlazeId;
  label: string;
  labelEn: string;
  swatch: string;
  wetColor: string;
  dryColor: string;
  innerRimColor: string;
  brittleness: number;
}

export interface DecorToolPreset {
  id: DecorToolId;
  label: string;
  hint: string;
  subHint: string;
}

export interface CustomerOrder {
  id: string;
  customerName: string;
  avatarEmoji: string;
  title: string;
  requirementText: string;
  bonusMultiplier: number;
}

export interface SaleValuation {
  basePrice: number;
  craftBonus: number;
  packBonus: number;
  orderMultiplier: number;
  totalCoins: number;
  stars: number;
  orderMatched: boolean;
  breakdownTags: string[];
}

export interface ShopProgress {
  coins: number;
  soldCount: number;
  totalEarned: number;
  rankTitle: string;
  activeOrderIndex: number;
}

export interface LookDevParams {
  exposure: number;
  envIntensity: number;
  transmission: number;
  ior: number;
  thickness: number;
  shellRoughnessDry: number;
  crackRimWidth: number;
  wrinkleStrength: number;
  stressWhitening: number;
  stiffness: number;
  damping: number;
  plasticity: number;
  reboundRate: number;
  shellYieldStrength: number;
  asmrMasterGain: number;
  crackDensity: number;
}

export interface SavedSquishyRecipe {
  id: string;
  name: string;
  createdAt: number;
  shapeId: ShapeId;
  skinId: SkinId;
  pigmentId?: PigmentId;
  finishRoute?: FinishRoute;
  glazeId: GlazeId;
  glaze2Id?: GlazeId | null;
  flockColorId?: FlockColorId;
  lavaFlavor?: LavaFlavorId;
  lavaLevel?: number;
  fillings: FillingId[];
  decorCount?: number;
  coatCoverage: number;
  coat2Coverage?: number;
  flockCoverage?: number;
  dryness: number;
  crackProgress: number;
  thumbnailDataUrl: string;
}
