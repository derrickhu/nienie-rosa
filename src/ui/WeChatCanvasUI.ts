import { glazeLocked, makeGuide, playHint, undoLabel } from './WorkshopGuide';
import { ButtonPress, contains, type HitRegion, type Rect } from './ButtonPress';
import * as THREE from 'three';
import {
  CREAM_COLORS,
  DECOR_TOOLS,
  FILLING_PRESETS,
  FLOCK_PRESETS,
  GLAZE_PRESETS,
  LAVA_PRESETS,
  MAKE_STEPS,
  PACKAGE_STYLES,
  PIGMENT_PRESETS,
  PIPING_NOZZLES,
  SAUCE_COLORS,
  SPRINKLE_COLORS,
  SHAPE_PRESETS,
  SKIN_PRESETS,
  TOPPING_PRESETS,
} from '../config/catalog';
import {
  createOffscreen2DCanvas,
  getViewportMetrics,
  loadUiIconImage,
  type ViewportMetrics,
} from '../platform/wxRuntime';
import type { PipingNozzleId } from '../types/squishy';
import type { SquishyWorkshopApp, WorkshopSnapshot } from '../workshop/SquishyWorkshopApp';

interface Tool {
  name: string;
  art?: number | string;
  color?: string;
  nozzle?: PipingNozzleId;
  active?: boolean;
  locked?: boolean;
  additive?: boolean;
  preview?: boolean;
  badge?: string | number;
  run: () => void;
}
const SHEETS = { menu: '捏捏烘焙坊', steps: '制作步骤' };
type Options = 'pigment' | 'pets' | 'food' | 'lava' | 'topping' | 'glaze' | 'flock';
type Sheet = keyof typeof SHEETS;

const ICON_KEYS = [
  'workbench',
  'tool_powder_sieve',
  'shape_rice_cake',
  'shape_loaf',
  'shape_butter',
  'shape_mochi_pillow',
  'shape_crystal_ball',
  'fill_pearl_beads',
  'fill_penguin',
  'fill_snowman',
  'fill_bear',
  'fill_cat_paw',
  'fill_capybara',
  'fill_seal',
  'fill_boba_cup',
  'fill_xiaolongbao',
  'fill_cheese_mochi',
  'fill_dango',
  'fill_egg_yolk',
  'fill_mango_cube',
  'tool_sauce_bottle',
  'tool_piping_bag',
  'tool_tweezers',
  'tool_sprinkle_shaker',
  'tool_hairdryer',
  'topping_cream',
  'topping_bow',
  'topping_macaron',
  'topping_oreo',
  'topping_donut',
  'topping_waffle',
  'topping_peach',
  'topping_strawberry',
] as const;

const FONT = `-apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif`;

const TAB_NAMES = { make: '制作台', play: '把玩', pack: '卖货', shelf: '货架' };
const STEP_NAMES = { mold: '灌模', mix: '调胶', fill: '加料', demold: '脱模', finish: '工艺', decorate: '装饰', squeeze: '完成' };
const STEP_HINTS = {
  mold: '选模具，倒入胶液', mix: '调颜色和手感', fill: '加小料或流心', demold: '剥开模具',
  finish: '蘸蜡、植绒或留裸胚', decorate: '裱花、淋酱、放饰品', squeeze: '试捏、保存或卖货',
};

export class WeChatCanvasUI {
  public readonly hudScene = new THREE.Scene();
  public readonly hudCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 10);

  private readonly app: SquishyWorkshopApp;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private readonly quad: THREE.Mesh;

  private metrics: ViewportMetrics;
  private hitRegions: HitRegion[] = [];
  private lastSnapshot: WorkshopSnapshot | null = null;
  private lastStateKey = '';
  private toastText = '';
  private toastUntil = 0;
  private readonly iconImages = new Map<string, HTMLImageElement>();
  private iconRedrawPending = false;

  constructor(app: SquishyWorkshopApp) {
    this.app = app;
    this.metrics = getViewportMetrics();
    this.canvas = createOffscreen2DCanvas(
      this.metrics.width * this.metrics.dpr,
      this.metrics.height * this.metrics.dpr,
    );
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to create 2D context for WeChatCanvasUI');
    this.ctx = ctx;

    this.texture = this.makeTexture();
    const geo = new THREE.PlaneGeometry(2, 2);
    const mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.quad = new THREE.Mesh(geo, mat);
    this.hudScene.add(this.quad);

    for (const key of ICON_KEYS) {
      const img = loadUiIconImage(`icons/${key}.png`, () => {
        if (!this.iconRedrawPending) {
          this.iconRedrawPending = true;
          setTimeout(() => {
            this.iconRedrawPending = false;
            if (this.lastSnapshot) this.render(this.lastSnapshot, true);
          }, 32);
        }
      });
      this.iconImages.set(key, img);
    }
  }

  private makeTexture(): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(this.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    return tex;
  }

  public resize(metrics = getViewportMetrics()): void {
    this.metrics = metrics;
    const nextW = Math.max(1, Math.floor(this.metrics.width * this.metrics.dpr));
    const nextH = Math.max(1, Math.floor(this.metrics.height * this.metrics.dpr));
    if (this.canvas.width !== nextW || this.canvas.height !== nextH) {
      this.canvas.width = nextW;
      this.canvas.height = nextH;
      this.texture.dispose();
      this.texture = this.makeTexture();
      const mat = this.quad.material as THREE.MeshBasicMaterial;
      mat.map = this.texture;
      mat.needsUpdate = true;
    }
    this.lastStateKey = '';
    if (this.lastSnapshot) this.render(this.lastSnapshot, true);
  }

  public showToast(msg: string): void {
    this.toastText = msg;
    this.toastUntil = performance.now() + 2200;
    if (this.lastSnapshot) this.render(this.lastSnapshot, true);
  }

  private hand: THREE.Sprite | null = null;
  private pickTarget = { x: 0, y: 0 };
  private handStart = -Infinity;
  private covered: Rect[] = [];

  public overControls(x: number, y: number): boolean {
    return this.covered.some(r => contains(r, x, y));
  }

  // A tiny sprite can move without repainting the full-resolution Canvas HUD.
  private animateHint(now: number): void {
    if (now - this.handStart > 3500) {
      if (this.hand) this.hand.visible = false;
      return;
    }
    const s = this.lastSnapshot;
    const guide = s?.tab === 'make' ? makeGuide(s) : s?.tab === 'play' ? { motion: 'press' } : null;
    const img = this.iconImages.get('workbench');
    const time = (now - this.handStart) / 1000;
    if (this.interacting || this.sheet || this.dialog || !guide?.motion || !img?.complete || !img.width) {
      if (this.hand) this.hand.visible = false;
      return;
    }
    if (!this.hand) {
      const side = img.width / 6;
      const tile = createOffscreen2DCanvas(side, side);
      tile.getContext('2d')!.drawImage(img, side, side, side, side, 0, 0, side, side);
      const map = new THREE.CanvasTexture(tile);
      map.colorSpace = THREE.SRGBColorSpace;
      map.minFilter = THREE.LinearFilter;
      map.generateMipmaps = false;
      const hand = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, toneMapped: false,
        depthTest: false, depthWrite: false }));
      hand.renderOrder = 2;
      hand.center.set(.25, .86);
      this.hudScene.add(hand);
      this.hand = hand;
    }
    const hand = this.hand;
    const { width, height } = this.metrics;
    const phase = time % 1.65 / 1.65;
    let dx = 0, dy = 0;
    let size = 59;
    switch (guide.motion) {
      case 'pick':
        dx = this.pickTarget.x - width / 2;
        dy = this.pickTarget.y - height / 2 - 12 + 5 * Math.cos(phase * Math.PI * 4);
        break;
      case 'swirl': dx = 43 * Math.sin(phase * Math.PI * 2); dy = 18 * Math.cos(phase * Math.PI * 2); break;
      case 'down': dy = phase * 96 - 32; break;
      case 'slide': dx = Math.sin(phase * Math.PI * 2) * 58; break;
      case 'press': size -= Math.min(1, phase * 4) * 10; break;
      case 'tap': dy = Math.cos(phase * Math.PI * 4) * 7; break;
    }
    if (s?.makeStep === 'finish' && s.tab === 'make' && s.finishRoute === 'wax' && s.waxSubMode === 'dip') {
      dy -= width * .19;
    } else if (guide.motion === 'swirl') dy -= 23;
    hand.visible = true;
    hand.material.opacity = Math.min(1, phase * 6, (1 - phase) * 6, (3.5 - time) * 4);
    hand.scale.set(size * 2 / width, size * 2 / height, 1);
    hand.position.set(2 * dx / width, -2 * (dy + 12) / height, -.1);
  }

  public tickToast(): void {
    this.animateHint(performance.now());
    if (this.toastText && performance.now() > this.toastUntil) {
      this.toastText = '';
      if (this.lastSnapshot) this.render(this.lastSnapshot, true);
    }
  }

  private readonly press = new ButtonPress();
  private panels: Rect[] = [];
  private shelfPage = 0;
  private sheet: Sheet | null = null;
  private interacting = false;
  private dialog: { title: string; detail: string; run: () => void } | null = null;

  private redraw(): void {
    if (this.lastSnapshot) this.render(this.lastSnapshot, true);
  }

  public beginPress(x: number, y: number): boolean {
    const captured = this.press.begin(x, y, this.hitRegions, this.panels);
    if (this.press.active) this.redraw();
    return captured;
  }

  public movePress(x: number, y: number): boolean {
    const before = this.press.active;
    this.press.move(x, y);
    if (before !== this.press.active) this.redraw();
    return this.press.captured;
  }

  public endPress(cancel: boolean): boolean {
    const active = this.press.active;
    const clicked = this.press.release(cancel);
    if (active) this.redraw();
    return clicked;
  }

  private confirmChange(title: string, run: () => void, detail = '当前未保存的制作进度会丢失'): void {
    this.dialog = { title, detail, run };
    this.redraw();
  }

  private drawDialog(): void {
    const dialog = this.dialog;
    if (!dialog) return;
    const { width, height } = this.metrics;
    const ctx = this.ctx;
    this.hitRegions = [];
    this.panels = [{ x: 0, y: 0, w: width, h: height }];
    ctx.fillStyle = 'rgba(49,29,35,0.35)';
    ctx.fillRect(0, 0, width, height);
    const w = Math.min(320, width - 32);
    const x = (width - w) / 2, y = height / 2 - 84;
    this.drawSoftCard(x, y, w, 168, 26, '#fffaf6', '#fff');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#50323a';
    ctx.font = `700 17px ${FONT}`;
    ctx.fillText(dialog.title, width / 2, y + 35);
    ctx.font = `500 13px ${FONT}`;
    ctx.fillText(dialog.detail, width / 2, y + 68, w - 30);
    const bw = (w - 44) / 2;
    this.actionButton(x + 16, y + 104, bw, '取消', () => { this.dialog = null; });
    this.actionButton(x + 28 + bw, y + 104, bw, '确认替换', () => {
      this.dialog = null;
      dialog.run();
    }, true);
  }

  public render(snap: WorkshopSnapshot, force = false): void {
    if (this.lastSnapshot?.tab !== snap.tab || this.lastSnapshot.makeStep !== snap.makeStep) {
      this.sheet = null;
      this.toastText = '';
    }
    if (this.lastSnapshot?.tab !== snap.tab || this.lastSnapshot.makeStep !== snap.makeStep ||
      this.lastSnapshot.fillCategory !== snap.fillCategory || this.lastSnapshot.shapeId !== snap.shapeId ||
      this.lastSnapshot.activeDecorTool !== snap.activeDecorTool || this.lastSnapshot.finishRoute !== snap.finishRoute ||
      this.lastSnapshot.waxSubMode !== snap.waxSubMode) this.handStart = performance.now();
    this.lastSnapshot = snap;
    if (!force && this.interacting && (snap.tab === 'play' || (snap.tab === 'make' && snap.makeStep === 'squeeze'))) return;
    const key = JSON.stringify({
      t: snap.tab,
      ms: snap.makeStep,
      sh: snap.shapeId,
      sk: snap.skinId,
      pgId: snap.pigmentId,
      fr: snap.finishRoute, fixed: snap.finishLocked, counts: snap.decorCounts,
      wm: snap.waxSubMode,
      gl: snap.glazeId,
      gl2: snap.glaze2Id,
      c2ok: snap.canDipLayer2,
      flc: snap.flockColorId,
      lv: snap.lavaFlavor,
      lvp: snap.lavaPercent,
      fcat: snap.fillCategory,
      dt: snap.activeDecorTool, decorated: snap.decorated,
      tp: snap.activeToppingId,
      nz: snap.activeNozzleId,
      cc: snap.activeCreamColorId, sauce: snap.sauceColor, sprinkle: snap.sprinkleColor,
      fc: snap.fillingCounts,
      pr: snap.pourPercent,
      mx: snap.mixPercent,
      dm: snap.demoldPercent,
      cp: snap.coatPercent,
      cp2: snap.coat2Percent,
      dp: snap.dryPercent,
      flp: snap.flockPercent,
      cr: snap.crackPercent,
      ps: snap.packageStyle,
      psp: snap.packSealPercent,
      js: snap.justSoldCoins,
      sc: snap.shop.coins,
      ss: snap.shop.soldCount,
      so: snap.shop.activeOrderIndex,
      val: snap.saleValuation.totalCoins,
      mu: snap.muted,
      sl: snap.shelf.length,
      newest: snap.shelf[0]?.id,
      to: this.toastText,
    });
    if (!force && key === this.lastStateKey) return;
    this.lastStateKey = key;

    const { width: W, height: H, dpr, capsuleTop, capsuleHeight, safeBottom } = this.metrics;
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    this.hitRegions = [];
    this.panels = [];
    this.drawContent(snap, H, capsuleTop, capsuleHeight, safeBottom);
    // Capture gaps between rows too, so a miss never pours or seals.
    if (snap.tab !== 'shelf') {
      const dockTop = Math.min(...this.panels.filter(p => p.y > H / 2).map(p => p.y));
      if (Number.isFinite(dockTop)) this.panels.push({x: 0, y: dockTop, w: W, h: H - dockTop});
    }
    this.drawSheet(snap);
    this.drawDialog();
    const r = this.press.active;
    if (r && !r.backdrop && !r.sculpted) {
      // Inset shadow and rim stay inside the captured control.
      this.roundRectPath(r.x + 2, r.y + 2, r.w - 4, r.h - 4, Math.min(18, r.h / 2 - 2));
      ctx.fillStyle = 'rgba(129, 42, 59, .18)';
      ctx.fill();
      ctx.strokeStyle = '#dc7286';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    this.texture.needsUpdate = true;
  }

  public setInteracting(active: boolean): void {
    if (this.interacting === active) return;
    if (active) {
      this.handStart = -Infinity;
      this.covered = [...this.panels, ...this.hitRegions];
    } else {
      this.covered = [];
      if (this.lastSnapshot?.tab === 'make' && this.lastSnapshot.makeStep !== 'squeeze' &&
        !makeGuide(this.lastSnapshot).next) this.handStart = performance.now();
    }
    this.interacting = active;
    if (this.lastSnapshot?.tab === 'play' || this.lastSnapshot?.makeStep === 'squeeze') this.redraw();
  }

  private label(text: string, x: number, y: number, size: number, color: string,
    align: CanvasTextAlign = 'center', maxWidth?: number): void {
    const ctx = this.ctx;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.fillStyle = color;
    if (maxWidth !== undefined) ctx.fillText(text, x, y, maxWidth);
    else ctx.fillText(text, x, y);
  }

  private pill(x: number, y: number, w: number, h: number, color: string, r = h / 2): void {
    this.roundRectPath(x, y, w, h, r);
    this.ctx.fillStyle = color;
    this.ctx.fill();
  }

  private dropArrow(x: number, y: number, ink: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 2);
    this.drawChevron(0, 0, 1, ink);
    ctx.restore();
  }

  private art(id: number | string, cx: number, cy: number, size: number): void {
    const img = this.iconImages.get(typeof id === 'number' ? 'workbench' : id);
    if (!img?.complete || !img.width) return;
    const ctx = this.ctx;
    ctx.save();
    const scale = this.metrics.dpr;
    ctx.shadowColor = 'rgba(86,36,12,.29)';
    ctx.shadowBlur = size * .062 * scale;
    ctx.shadowOffsetY = size * .045 * scale;
    const x = cx - size / 2, y = cy - size / 2;
    if (typeof id === 'number') {
      const cell = img.width / 6;
      ctx.drawImage(img, (id % 6) * cell, Math.floor(id / 6) * cell, cell, cell, x, y, size, size);
    } else ctx.drawImage(img, x, y, size, size);
    ctx.restore();
  }

  // Light lettering over maple. Keep the shadow in screen pixels on Retina canvases.
  private lettering(text: string, x: number, y: number, size: number, maxWidth?: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.shadowColor = 'rgba(68,26,17,.85)';
    ctx.shadowOffsetY = 1.4 * this.metrics.dpr;
    ctx.shadowBlur = 2.6 * this.metrics.dpr;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.strokeStyle = 'rgba(97,41,22,.54)';
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * .105;
    ctx.strokeText(text, x, y, maxWidth ?? 500);
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#fffaf0';
    ctx.fillText(text, x, y, maxWidth ?? 500);
    ctx.restore();
  }

  private drawContent(snap: WorkshopSnapshot, H: number, capsuleTop: number,
    capsuleHeight: number, safeBottom: number): void {
    const top = capsuleTop + Math.max(32, capsuleHeight);
    const bottom = H - safeBottom;
    const { width: W } = this.metrics;
    const tactile = snap.tab === 'play' || (snap.tab === 'make' && snap.makeStep === 'squeeze');
    if (tactile && this.interacting) return;

    const iconY = capsuleTop + 17;
    this.iconButton(35, iconY, 0, '菜单', () => { this.sheet = 'menu'; });
    if (snap.tab === 'make') {
      if (snap.makeStep === 'mold') this.iconButton(94, iconY, 'shape_rice_cake', '试捏', () => this.tryDemo());
      else this.iconButton(94, iconY, 9, '上一步', () => this.app.stepMakeBy(-1));
    }
    this.panels.push({ x: 0, y: 0, w: W, h: top + 19 });
    if (snap.tab === 'make') this.drawStepTitle(snap, iconY);
    if (tactile) {
      const cy = top + Math.min(90, H * .096);
      this.lettering(this.toastText || playHint(snap), W / 2, cy, 22, W - 34);
      this.lettering('滑动揉搓   ·   向外拉伸   ·   双指挤压', W / 2, cy + 29, 14);
      this.drawPlayBottomDock(snap, bottom);
    } else if (snap.tab === 'make') {
      this.drawWorkstation(snap, top + 24, bottom);
    } else if (snap.tab === 'pack') {
      this.drawPackHeaderCard(snap, top + 32);
      this.drawPackBottomDock(snap, bottom);
    } else {
      this.drawShelfOverlay(snap, top + 32, safeBottom);
      this.drawToastIfActive(top + 90);
    }
  }

  private iconButton(x: number, y: number, art: number | string, label: string, run: () => void): void {
    const play = y > this.metrics.height / 2;
    const width = play ? 76 : 54;
    const r = { x: x - width / 2, y: y - (play ? 33 : 24), w: width, h: play ? 78 : 65 };
    const down = this.pressed(r);
    const size = play ? 67 : 55;
    const cy = y + (down ? 2.5 : 0);
    // Both the cap and the miniature travel down. Keep the actual hit area fixed.
    if (art !== 9) this.art(16, x, cy, size * (down ? .94 : 1));
    const scale = art === 9 ? 1 : .76;
    this.art(art, x, cy - (down ? 0 : 1.5), size * scale * (down ? .91 : 1));
    this.lettering(label, x, cy + (play ? 37 : 32), play ? 14 : 13);
    this.hitRegions.push({ ...r, onClick: run, sculpted: true });
  }

  private pressed(r: Rect): boolean {
    const active = this.press.active;
    return !!active && active.x === r.x && active.y === r.y;
  }

  private drawStepTitle(s: WorkshopSnapshot, y: number): void {
    const { width, capsuleLeft } = this.metrics;
    const step = MAKE_STEPS.findIndex(item => item.id === s.makeStep);
    const w = Math.min(142, Math.max(80, capsuleLeft - 126));
    const cx = Math.max(122 + w / 2, Math.min(width / 2, capsuleLeft - 4 - w / 2));
    const r = { x: cx - w / 2, y: y - 19, w, h: 54 };
    const cy = y + (this.pressed(r) ? 6 : 3);
    const name = STEP_NAMES[s.makeStep];
    this.lettering(`${step + 1}/${MAKE_STEPS.length}  ${name}`, cx - 6, cy, 18, w - 22);
    this.dropArrow(cx + Math.min(w / 2 - 7, 44), cy, '#fff3d9');
    const pitch = Math.min(14, (w - 10) / MAKE_STEPS.length);
    MAKE_STEPS.forEach((_, i) => this.pill(cx + (i - 3.5) * pitch + 1, cy + 15, pitch - 2, 4,
      i < step ? '#ffe4ad' : i === step ? '#b71c40' : '#77362560'));
    this.hitRegions.push({ ...r, sculpted: true, onClick: () => { this.sheet = 'steps'; } });
  }

  private drawPlayBottomDock(snap: WorkshopSnapshot, bottom: number): void {
    const { width: W } = this.metrics;
    const y = bottom - 51;
    const pitch = Math.min(98, (W - 8) / 4);
    this.iconButton(W / 2 - 1.5 * pitch, y, 13, '翻底', () => this.app.flipSquishy());
    this.iconButton(W / 2 - .5 * pitch, y, 'shape_' + snap.shapeId, '复原', () => {
      this.app.replaySqueeze();
      this.showToast('复原啦，再捏一次');
    });
    this.iconButton(W / 2 + .5 * pitch, y, 12, '收藏', () => this.saveRecipe());
    this.iconButton(W / 2 + 1.5 * pitch, y, 11, '打包', () => this.app.setTab('pack'));
    const status: string[] = [];
    if (snap.coatPercent > 10 && snap.crackPercent > 0) status.push(`脆皮已碎 ${snap.crackPercent}%`);
    if (snap.lavaFlavor && snap.lavaFlavor !== 'none') status.push(`流心剩余 ${snap.lavaPercent}%`);
    if (status.length) this.lettering(status.join('   ·   '), W / 2, bottom - 105, 14);
    this.panels.push({ x: 0, y: bottom - 86, w: W, h: 86 });
  }

  private tryDemo(): void {
    this.confirmChange('换成爆浆年糕试捏？', () => {
      this.app.prepareQuickShowcaseSquishy();
      this.app.setTab('play');
    });
  }

  private drawSheet(snap: WorkshopSnapshot): void {
    const sheet = this.sheet;
    if (!sheet) return;
    const { width, height, safeBottom, capsuleTop, capsuleHeight } = this.metrics;
    const ctx = this.ctx;
    const w = Math.min(width - 20, 420), x = (width - w) / 2;
    const rows = sheet === 'steps' ? MAKE_STEPS.length : 7;
    const bottom = height - safeBottom - 6;
    const rowH = Math.max(44, Math.min(56, Math.floor((bottom - capsuleTop - capsuleHeight - 86) / rows)));
    const h = 78 + rows * rowH, y = bottom - h;
    // Only the backdrop outside the sheet dismisses it. Blank space inside
    // still belongs to the sheet until the owning finger is lifted.
    const close = () => { this.sheet = null; };
    this.panels = [{ x: 0, y: 0, w: width, h: height }];
    this.hitRegions = [{ x: 0, y: 0, w: width, h: y, onClick: close, backdrop: true }];
    ctx.fillStyle = 'rgba(57, 31, 35, .35)';
    ctx.fillRect(0, 0, width, height);
    this.drawSoftCard(x, y, w, h, 26, '#fffaf5', '#fff');
    const title = SHEETS[sheet];
    this.label(title, x + 20, y + 31, 19, '#50323a', 'left');
    this.pill(x + w - 48, y + 14, 32, 32, '#f5e6e1');
    this.label('×', x + w - 32, y + 30, 22, '#80545c');
    this.hitRegions.push({ x: x + w - 54, y: y + 8, w: 44, h: 44, onClick: close });

    const drawRow = (idx: number, name: string, hint: string, active: boolean, run: () => void,
      icon?: 'mute' | 'audio' | 'reset', locked = false) => {
      const top = y + 60 + rowH * idx, cy = top + rowH / 2;
      const ink = active ? '#ad3453' : '#57353d';
      if (active) this.pill(x + 12, top + 2, w - 24, rowH - 4, '#ffe4d1', 15);
      if (icon) this.drawMiniVectorButton(x + 20, cy - 14, 28, icon, false);
      else this.art(sheet === 'steps' ? [1,2,3,4,5,6,10][idx] : [0,7,11,12,'shape_rice_cake'][idx], x + 34, cy, 40);
      const left = x + 60;
      this.label(name, left, cy + 1, 15, ink, 'left');
      const hintX = left + (name.length > 3 ? 76 : 58);
      this.label(hint, hintX, cy + 1, 13, '#865d61', 'left', x + w - 47 - hintX);
      if (locked) {
        this.label('—', x + w - 32, cy, 13, '#ae8d84');
        return;
      }
      if (active) this.label('✓', x + w - 32, cy + 1, 18, ink);
      else this.drawChevron(x + w - 31, cy, 1, '#be9792');
      this.hitRegions.push({ x: x + 12, y: top, w: w - 24, h: rowH, onClick: () => { close(); run(); } });
    };
    switch (sheet) {
      case 'menu': {
        const notes = {
          make: snap.justSoldCoins === null ? '继续手作' : '接下一单',
          play: '试捏当前作品',
          pack: snap.justSoldCoins === null ? '包装与卖货' : '查看成交记录',
          shelf: `已保存 ${snap.shelf.length} 件`,
        };
        (Object.keys(TAB_NAMES) as WorkshopSnapshot['tab'][]).forEach((tab, i) => {
          const locked = (tab === 'play' || tab === 'pack') && snap.makeStep !== 'squeeze';
          drawRow(i, TAB_NAMES[tab], locked ? '完成制作后开放' : notes[tab], tab === snap.tab,
            () => this.app.setTab(tab), undefined, locked);
        });
        drawRow(4, '爆浆试捏', '换成芝士脆皮年糕', false, () => this.tryDemo());
        drawRow(5, '音效', snap.muted ? '已静音，点击开启' : '已开启，点击静音', false,
          () => this.app.toggleMute(), snap.muted ? 'mute' : 'audio');
        drawRow(6, '重做', '从灌模重新开始', false,
          () => this.confirmChange('重新制作？', () => this.app.resetAll()), 'reset');
        break;
      }
      case 'steps': {
        const current = MAKE_STEPS.findIndex(step => step.id === snap.makeStep);
        this.label('点已完成的步骤返回', x + 110, y + 32, 12, '#966269', 'left', w - 174);
        MAKE_STEPS.forEach((step, i) => {
          drawRow(i, STEP_NAMES[step.id], STEP_HINTS[step.id], i === current, () => this.app.setMakeStep(step.id),
            undefined, i > current);
        });
        break;
      }
    }
  }

  private actionButton(x: number, y: number, w: number, text: string, run: () => void,
    primary = false, faceHeight = 46, fontSize = primary ? 16 : 14): void {
    const r = { x, y, w, h: Math.max(44, faceHeight) };
    const down = this.pressed(r);
    const visualY = y + (r.h - faceHeight) / 2 + (down ? 3 : 0);
    const inset = down ? 2 : 0;
    this.panels.push(r);
    this.buttonFace(x + inset, visualY, w - 2 * inset, faceHeight - inset, primary, down);
    this.label(text, x + w / 2, visualY + (faceHeight - inset) * .465, fontSize,
      primary ? '#fffaf3' : '#5c3221', 'center', w - 8);
    this.hitRegions.push({ ...r, onClick: run, sculpted: true });
  }

  private buttonFace(x: number, y: number, w: number, h: number, primary: boolean, down: boolean): void {
    const img = this.iconImages.get('workbench');
    if (!img?.complete || !img.width) {
      this.pill(x, y, w, h, primary ? '#ba3150' : '#ffe3c3');
      return;
    }
    const ctx = this.ctx;
    const cell = img.width / 6;
    const sx = primary ? 0 : 3 * cell;
    // Three-slice the baked brioche and raspberry buttons. Draw the shadow
    // once under the whole face so the boundaries never show as dark lines.
    ctx.save();
    if (!down) {
      ctx.shadowColor = 'rgba(99,39,14,.32)';
      ctx.shadowBlur = this.metrics.dpr * 3;
      ctx.shadowOffsetY = this.metrics.dpr * 2;
    }
    this.pill(x + 2, y + 4, w - 4, h - 5, primary ? '#881932' : '#a16139', h * .36);
    ctx.restore();
    const edge = Math.min(w * .39, h * .53);
    const left = x - h * .061, top = y - h * .082;
    const width = w + h * .122, height = h * 1.153;
    const right = left + width - edge;
    // Fractional DPR can leave a transparent seam between adjacent drawImage calls.
    const bleed = .65 / this.metrics.dpr;
    ctx.drawImage(img, sx + cell / 2, cell * 5, cell * 2, cell,
      left + edge - bleed, top, width - 2 * edge + bleed * 2, height);
    ctx.drawImage(img, sx, cell * 5, cell / 2, cell, left, top, edge, height);
    ctx.drawImage(img, sx + cell * 2.5, cell * 5, cell / 2, cell, right, top, edge, height);
  }

  private saveRecipe(): void {
    this.shelfPage = 0;
    this.app.saveCurrentToShelf();
    this.showToast('已保存到货架');
  }

  private drawPackHeaderCard(snap: WorkshopSnapshot, y: number): void {
    const { width } = this.metrics;
    const w = Math.min(420, width - 24), x = (width - w) / 2;
    const { shop, activeOrder: order, saleValuation: val, justSoldCoins, packSealPercent } = snap;
    const sold = justSoldCoins !== null;
    this.drawSoftCard(x, y, w, sold ? 78 : 102, 22, '#fffcf8', '#fff');
    this.label(shop.rankTitle, x + 16, y + 19, 12, '#8b5a54', 'left', w * .4);
    this.label(`${shop.coins} 金币 · 已售 ${shop.soldCount} 单`, x + w - 16, y + 19, 12, '#965313', 'right', w * .48);
    if (sold) {
      this.label(`成交啦！赚了 ${justSoldCoins} 金币`, width / 2, y + 51, 19, '#ae3554');
      return;
    }
    this.label(`${order.customerName}想要${order.requirementText.replace(/^想要：/, '')}`, x + 16, y + 42, 14, '#50323a', 'left', w - 32);
    const bonus = val.orderMatched ? `合心愿 ×${val.orderMultiplier} · ` : '';
    this.label(bonus + val.breakdownTags.slice(0, 2).join(' · '), x + 16, y + 62, 12, '#945360', 'left', w - 32);
    const status = packSealPercent === 100 ? `已封口  ${'★'.repeat(val.stars)}` : `横滑封口 ${packSealPercent}%`;
    this.label(this.toastText || status, x + 16, y + 84, 14, '#ae3554', 'left', w - 142);
    this.drawGradientMeter(x + w - 115, y + 80, 98, 8, packSealPercent);
  }

  private drawPackBottomDock(snap: WorkshopSnapshot, bottom: number): void {
    const { width } = this.metrics;
    const w = Math.min(420, width - 24), x = (width - w) / 2;
    const y = bottom - 52;
    const side = Math.round(w * .32);
    if (snap.justSoldCoins !== null) {
      this.actionButton(x, y, side, '看货架', () => this.app.setTab('shelf'));
      this.actionButton(x + side + 10, y, w - side - 10, '接下一单 · 再做一个', () => this.app.resetAll(), true);
      return;
    }

    this.board(x - 4, y - 65, w + 8, 63);
    const slot = (w - 8) / PACKAGE_STYLES.length;
    PACKAGE_STYLES.forEach((pk, i) => {
      const sx = x + 4 + slot * i;
      const active = snap.packageStyle === pk.id;
      if (active) this.pill(sx + 18, y - 22, slot - 36, 3, '#ca3655');
      this.label(`${pk.label} +${pk.priceBonus}`, sx + slot / 2, y - 35, 13,
        active ? '#aa3553' : '#704952', 'center', slot - 8);
      this.hitRegions.push({ x: sx, y: y - 54, w: slot, h: 44, onClick: () => this.app.setPackageStyle(pk.id) });
    });
    this.actionButton(x, y, side, '存到货架', () => this.saveRecipe());
    const sealed = snap.packSealPercent >= 100;
    const amount = snap.saleValuation.totalCoins;
    const text = sealed ? `卖出 · +${amount} 金币` : `一键封口 · 估价 ${amount}`;
    this.actionButton(x + side + 10, y, w - side - 10, text, () => {
      this.toastText = '';
      if (sealed) this.app.sellCurrentPackedSquishy();
      else this.app.quickSealPackage();
    }, true);
  }

  private drawWorkstation(s: WorkshopSnapshot, top: number, bottom: number): void {
    const { width: W, height: H } = this.metrics;
    const compact = H < 640 || H - top < 566;
    const w = Math.min(W - 4, 480), x = (W - w) / 2;
    const guide = makeGuide(s);
    const rows: Tool[][] = [];
    const items: Tool[] = [];
    switch (s.makeStep) {
      case 'mold':
        for (const shape of SHAPE_PRESETS) {
          items.push({ name: shape.label, art: 'shape_' + shape.id, active: s.shapeId === shape.id,
            locked: s.pourPercent > 0 && s.shapeId !== shape.id, run: () => {
            if (s.shapeId === shape.id) return;
            const change = () => this.app.setShape(shape.id);
            if (s.decorated || s.coatPercent || s.flockPercent) {
              this.confirmChange('更换模具？', change, '换模会清除表面工艺和装饰，需要重新灌胶');
            } else change();
          } });
        }
        break;
      case 'mix': {
        const sample = { water_jelly: 'shape_crystal_ball', glitter_slime: 'fill_pearl_beads',
          slow_butter: 'shape_butter', fluffy_mochi: 'shape_mochi_pillow', cream_mud: 'topping_cream' };
        for (const skin of SKIN_PRESETS) {
          items.push({ name: skin.id === 'slow_butter' ? '慢回泥' : skin.label,
            art: sample[skin.id], active: s.skinId === skin.id, locked: s.mixPercent >= 100 && s.skinId !== skin.id,
            run: () => this.app.setSkin(skin.id) });
        }
        rows.push(this.optionTools(s, 'pigment'));
        break;
      }
      case 'fill': {
        const count = (cat: 'pets' | 'food') => FILLING_PRESETS.filter(f => f.category === cat)
          .reduce((sum, f) => sum + (s.fillingCounts[f.id] || 0), 0);
        for (const category of ['pets', 'food', 'lava'] as const) {
          const name = { pets: '萌宠', food: '点心', lava: '流心' }[category];
          const art = { pets: 'fill_penguin', food: 'fill_dango', lava: 'fill_cheese_mochi' }[category];
          const badge = category === 'lava' ? (s.lavaPercent ? s.lavaPercent + '%' : '') : count(category);
          items.push({ name, art, badge, additive: true, active: category === s.fillCategory,
            run: () => this.app.setFillingCategory(category) });
        }
        rows.push(this.optionTools(s, s.fillCategory));
        break;
      }
      case 'finish': {
        const wax = s.finishRoute === 'wax';
        const dry = wax && s.waxSubMode === 'dry';
        items.push(
          { name: dry ? (guide.next ? '脆皮' : '吹干') : '蘸蜡', art: dry && !guide.next ? 'tool_hairdryer' : 5,
            active: wax, preview: !s.finishLocked, locked: s.finishLocked && !wax, run: () => this.app.setFinishRoute('wax') },
          { name: '植绒', art: 'tool_powder_sieve', active: s.finishRoute === 'flock',
            locked: s.finishLocked && s.finishRoute !== 'flock', run: () => this.app.setFinishRoute('flock') },
          { name: '不加工', art: 'shape_' + s.shapeId, active: s.finishRoute === 'bare',
            locked: s.finishLocked && s.finishRoute !== 'bare', run: () => this.app.setFinishRoute('bare') },
        );
        if (wax && (!dry || s.canDipLayer2)) rows.push(this.optionTools(s, 'glaze'));
        if (s.finishRoute === 'flock') rows.push(this.optionTools(s, 'flock'));
        break;
      }
      case 'decorate': {
        const names = { piping_bag: '奶油', sauce_bottle: '淋酱', tweezers: '饰品', sprinkle_shaker: '撒糖' };
        for (const tool of DECOR_TOOLS) {
          items.push({ name: names[tool.id], art: 'tool_' + tool.id, additive: true, badge: s.decorCounts?.[tool.id], active: s.activeDecorTool === tool.id,
            run: () => this.app.setDecorTool(tool.id) });
        }
        if (s.activeDecorTool === 'piping_bag') {
          rows.push(PIPING_NOZZLES.map(nz => ({ name: nz.label, nozzle: nz.id, active: s.activeNozzleId === nz.id,
            run: () => this.app.setPipingNozzle(nz.id) })));
          rows.push(CREAM_COLORS.map(c => ({ name: c.label, color: c.swatch, active: s.activeCreamColorId === c.id,
            run: () => this.app.setCreamColor(c.id) })));
        }
        const tool = s.activeDecorTool;
        if (tool === 'sauce_bottle' || tool === 'sprinkle_shaker') {
          const palette = tool === 'sauce_bottle' ? SAUCE_COLORS : SPRINKLE_COLORS;
          const selected = tool === 'sauce_bottle' ? s.sauceColor : s.sprinkleColor;
          rows.push(palette.map(c => ({ name: c.label, color: c.swatch, art: c.swatch ? undefined : 14,
            active: selected === c.swatch, run: () => this.app.setDecorColor(tool, c.swatch) })));
        }
        if (tool === 'tweezers') {
          const toppings = this.optionTools(s, 'topping');
          rows.push(toppings.slice(0, 5), toppings.slice(5));
        }
        break;
      }
    }

    // Tools, current gesture and contextual choices each keep a fixed home.
    const toolH = compact ? 60 : H < 720 ? 70 : 80;
    const toolY = top + (compact ? 0 : 8);
    if (items.length) {
      const span = Math.min(w - 10, items.length * 92);
      this.drawToolRow(items, (W - span) / 2, toolY, span, toolH, true);
    }
    const hintY = toolY + (items.length ? toolH : 16) + (compact ? 19 : H < 720 ? 27 : 39);
    const size = compact ? 17 : 20;
    const text = this.toastText || guide.hint;
    const units = Array.from(text).reduce((sum, ch) => sum + (ch.charCodeAt(0) < 256 ? .56 : 1), 0);
    const textWidth = Math.min(W - 70, units * size);
    const artSize = compact ? 43 : 55;
    this.art(guide.art, (W - textWidth) / 2 - 3, hintY, artSize);
    this.lettering(text, W / 2 + artSize * .49, hintY, size, textWidth);
    this.panels.push({ x: 0, y: 0, w: W, h: hintY + artSize * .4 });
    if (guide.motion) {
      this.hitRegions.push({ x: (W - textWidth - artSize) / 2, y: Math.max(toolY + (items.length ? toolH : 0), hintY - 22),
        w: textWidth + artSize, h: 44, onClick: () => { this.handStart = performance.now(); } });
    }

    const footerY = bottom - (compact ? 51 : 58);
    const undo = undoLabel(s);
    const span = Math.min(332, W - 20);
    const left = (W - span) / 2;
    const split = undo && (guide.next || guide.percent !== undefined);
    if (undo) {
      this.actionButton(split ? left : W / 2 - 56, footerY, 112, undo, () => this.app.undoChoice());
    }
    const actionW = split ? span - 124 : 194;
    const actionX = split ? left + 124 : (W - actionW) / 2;
    if (guide.next) {
      this.actionButton(actionX, footerY, actionW, guide.next, () => this.app.stepMakeBy(1), true);
    } else if (guide.percent !== undefined) {
      const meterX = split ? actionX : W / 2 - 116;
      const meterW = split ? actionW - 58 : 177;
      this.drawGradientMeter(meterX, footerY + 18, meterW, 10, guide.percent);
      this.lettering(`${guide.percent}%`, meterX + meterW + 29, footerY + 23, 16);
      this.panels.push({ x: 0, y: footerY, w: W, h: 46 });
    }
    if (!rows.length) return;
    const rowH = compact ? 53 : H < 720 ? 60 : 72;
    const y = footerY - rowH * rows.length - (compact ? 23 : 29);
    this.board(x, y - 15, w, rowH * rows.length + 36);
    rows.forEach((row, i) => this.drawToolRow(row, x + 16, y + i * rowH, w - 32, rowH, false));
    this.pickTarget = { x: x + 16 + (w - 32) * 1.5 / rows[0].length, y: y + rowH * .4 };
  }

  private drawToolRow(items: Tool[], x: number, y: number, w: number, h: number, top: boolean): void {
    const slot = w / items.length;
    items.forEach((item, i) => this.drawTool(item, { x: x + i * slot, y, w: slot, h }, top));
  }

  // The dark padlock remains legible over both the maple and the light tray.
  private choiceMark(cx: number, cy: number, locked: boolean): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, cy);
    this.pill(-9, -9, 18, 18, locked ? '#645755' : '#237c68', 9);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#fff4e0';
    ctx.stroke();
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (locked) {
      ctx.arc(0, -2, 3, Math.PI, 2 * Math.PI);
      ctx.lineTo(3, 0);
      ctx.stroke();
      this.pill(-4.5, -1, 9, 6, '#fff9ed', 1.5);
    } else {
      ctx.lineWidth = 2.2;
      ctx.moveTo(-4, 0);
      ctx.lineTo(4, 0);
      ctx.moveTo(0, -4);
      ctx.lineTo(0, 4);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawTool(item: Tool, r: Rect, top: boolean): void {
    const { x, w, y, h } = r;
    const cx = x + w / 2;
    const down = !item.locked && this.pressed(r);
    const size = Math.min(w, h - 14) * (down ? .92 : 1);
    const iy = y + (h - 16) / 2 + (down ? 2 : 0);
    const context = this.ctx;
    context.save();
    if (item.locked) context.globalAlpha = .53;
    this.art(item.active ? 15 : 16, cx, iy, size * (item.active ? 1.12 : 1.03));
    if (item.art !== undefined) this.art(item.art, cx, iy - (down ? 0 : 1), size * .78);
    if (item.nozzle) {
      this.ctx.save();
      this.ctx.translate(cx, iy);
      const scale = size / 30;
      this.ctx.scale(scale, scale);
      this.drawNozzleVectorIcon(0, 0, item.nozzle, item.active ? '#b83657' : '#764851');
      this.ctx.restore();
    }
    if (item.color) {
      const radius = size * .34;
      const ctx = this.ctx;
      const grad = ctx.createRadialGradient(cx - radius * .36, iy - radius * .45, 0, cx, iy, radius);
      grad.addColorStop(0, '#fff');
      grad.addColorStop(.23, item.color);
      grad.addColorStop(.78, item.color);
      grad.addColorStop(1, '#ab726058');
      this.roundRectPath(cx - radius, iy - radius, 2 * radius, 2 * radius, radius);
      ctx.fillStyle = grad;
      ctx.fill();
    }
    context.restore();
    const markX = cx + size * .32, markY = iy + size * .30;
    if (item.locked) {
      this.pill(cx - size * .43, iy - size * .43, size * .86, size * .86, 'rgba(96,91,90,.38)', size);
      this.choiceMark(markX, markY, true);
    } else if (item.additive && !item.badge) this.choiceMark(markX, markY, false);
    else if (item.active && !item.badge && !item.preview) this.art(10, markX, markY, 17);
    if (item.badge) {
      const badge = String(item.badge);
      const width = 12 + badge.length * 7;
      this.pill(cx + 16 - width / 2, iy - 25, width, 18, '#b92548');
      this.label(badge, cx + 16, iy - 16, 12, '#fff7e9');
    }
    if (item.locked) {
      this.panels.push(r);
      this.label(item.name, cx, y + h - 8, h > 66 && top ? 14 : 12, '#594746', 'center', w - 3);
      return;
    }
    if (top) this.lettering(item.name, cx, y + h - 8, h > 66 ? 14 : 12, w - 3);
    else this.label(item.name, cx, y + h - 8, 12, item.active ? '#a11336' : '#593124', 'center', w - 3);
    this.hitRegions.push({ ...r, onClick: item.run, sculpted: true });
  }

  private optionTools(s: WorkshopSnapshot, sheet: Options): Tool[] {
    if (sheet === 'pets' || sheet === 'food') {
      return FILLING_PRESETS.filter(f => f.category === sheet).map(f => ({
        name: f.label, art: 'fill_' + f.id, additive: true, badge: s.fillingCounts[f.id], run: () => {
          this.app.addFilling(f.id);
        },
      }));
    }
    if (sheet === 'lava') return LAVA_PRESETS.map(l => ({
      name: l.label, color: l.swatch, active: l.id === s.lavaFlavor,
      locked: s.lavaPercent > 0 && l.id !== s.lavaFlavor,
      additive: s.lavaPercent > 0 && s.lavaPercent < 100 && l.id === s.lavaFlavor, run: () => {
        this.app.injectLava(l.id);
      },
    }));
    if (sheet === 'topping') return TOPPING_PRESETS.map(t => ({ name: t.label, art: t.iconKey,
      active: s.activeToppingId === t.id, run: () => this.app.setActiveTopping(t.id) }));
    if (sheet === 'glaze') return GLAZE_PRESETS.filter(g => !s.glaze2Id || g.id !== s.glazeId).map(g => ({ name: g.label, color: g.swatch,
      active: (s.glaze2Id ?? s.glazeId) === g.id,
      locked: glazeLocked(s, g.id),
      additive: s.canDipLayer2 && g.id !== s.glazeId, run: () => this.app.setGlaze(g.id) }));
    if (sheet === 'flock') return FLOCK_PRESETS.map(f => ({ name: f.label, color: f.swatch,
      active: s.flockColorId === f.id, locked: s.flockPercent > 0 && s.flockColorId !== f.id, run: () => this.app.setFlockColor(f.id) }));
    if (sheet === 'pigment') return PIGMENT_PRESETS.map(p => ({ name: p.label, color: p.swatch,
      active: s.pigmentId === p.id, locked: s.mixPercent >= 100 && s.pigmentId !== p.id, run: () => this.app.setPigment(p.id) }));
    return [];
  }

  private board(x: number, y: number, w: number, h: number): void {
    this.panels.push({ x, y, w, h });
    const img = this.iconImages.get('workbench');
    if (!img?.complete || !img.width) {
      this.pill(x + 4, y + 8, w - 8, h - 16, '#fff1d4', 22);
      return;
    }
    const ctx = this.ctx;
    ctx.save();
    ctx.shadowColor = 'rgba(76,30,15,.40)';
    ctx.shadowOffsetY = 4 * this.metrics.dpr;
    ctx.shadowBlur = 6 * this.metrics.dpr;
    // Keep the wooden lip below the captions even when the tray grows to two rows.
    const sy = img.height / 2, sh = img.height / 3;
    if (h < 80) {
      ctx.drawImage(img, 0, sy, img.width, sh, x, y, w, h);
    } else {
      this.pill(x + 7, y + 10, w - 14, h - 19, '#855230', 17);
      ctx.shadowColor = 'transparent';
      ctx.drawImage(img, 0, sy, img.width, sh * .2, x, y - 4, w, 23);
      ctx.drawImage(img, 0, sy + sh * .2, img.width, sh * .53, x, y + 18, w, h - 39);
      ctx.drawImage(img, 0, sy + sh * .73, img.width, sh * .27, x, y + h - 22, w, 26);
    }
    ctx.restore();
  }

  private drawShelfOverlay(snap: WorkshopSnapshot, topY: number, safeBottom: number): void {
    const { width: W, height: H } = this.metrics;
    const ctx = this.ctx;
    const px = 14;
    const pw = W - 28;
    const ph = H - topY - safeBottom - 10;

    this.drawSoftCard(px, topY, pw, ph, 24, 'rgba(255, 255, 255, 0.96)', '#ffffff');

    ctx.fillStyle = '#50323a';
    ctx.font = `700 15.5px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`我的货架 (${snap.shelf.length})`, px + 18, topY + 26);

    ctx.fillStyle = '#a86508';
    ctx.font = `700 11.5px ${FONT}`;
    ctx.fillText(`${snap.shop.coins} 金币 · 已售 ${snap.shop.soldCount} 单`, px + 18, topY + 47, pw - 134);

    const saveW = 98;
    const saveX = px + pw - saveW - 14;
    this.actionButton(saveX, topY + 7, saveW, '+ 保存当前', () => this.saveRecipe(), true, 32, 12);
    ctx.textAlign = 'center';

    if (snap.shelf.length === 0) {
      ctx.fillStyle = '#737f99';
      ctx.font = `500 13px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('保存喜欢的作品，随时来这里试捏', W / 2, topY + ph / 2);
      this.actionButton(W / 2 - 75, topY + ph / 2 + 24, 150, '去制作', () => this.app.setTab('make'), true);
      return;
    }

    const cols = 2;
    const gap = 12;
    const cardW = (pw - 32 - gap) / cols;
    const cardH = 92;
    const size = Math.max(1, Math.floor((ph - 118) / (cardH + gap))) * cols;
    const pages = Math.ceil(snap.shelf.length / size);
    this.shelfPage = Math.min(this.shelfPage, pages - 1);
    if (pages > 1) {
      const y = topY + ph - 54;
      ctx.fillStyle = "#73474b";
      ctx.font = `600 14px ${FONT}`;
      ctx.fillText(`${this.shelfPage + 1} / ${pages}`, W / 2, y + 22);
      for (const delta of [-1, 1]) {
        const page = this.shelfPage + delta;
        if (page < 0 || page >= pages) continue;
        const x = delta < 0 ? px + 16 : px + pw - 104;
        this.actionButton(x, y, 88, delta < 0 ? '上一页' : '下一页',
          () => { this.shelfPage = page; }, false, 38, 13);
      }
    }
    snap.shelf.slice(this.shelfPage * size, (this.shelfPage + 1) * size).forEach((rec, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = px + 16 + col * (cardW + gap);
      const cy = topY + 68 + row * (cardH + gap);
      if (cy + cardH > topY + ph - 10) return;

      this.roundRectPath(cx, cy, cardW, cardH, 16);
      ctx.fillStyle = '#fff4ee';
      ctx.fill();
      ctx.strokeStyle = 'rgba(130, 145, 185, 0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#50323a';
      ctx.font = `700 12px ${FONT}`;
      ctx.textAlign = 'left';
      const icon = this.iconImages.get(`shape_${rec.shapeId}`);
      if (icon && icon.complete && icon.width > 0) ctx.drawImage(icon, cx + 7, cy + 9, 34, 34);
      ctx.fillText(rec.name, cx + 45, cy + 18, cardW - 52);

      ctx.fillStyle = '#6f7a94';
      ctx.font = `500 11.5px ${FONT}`;
      ctx.fillText(`小料 ${rec.fillings.length} 件`, cx + 45, cy + 37, cardW - 52);

      const halfW = (cardW - 22) / 2;
      const load = (tab: 'play' | 'pack') => this.confirmChange('载入货架作品？', () => this.app.loadFromShelf(rec.id, tab));
      this.actionButton(cx + 8, cy + 47, halfW, '把玩', () => load('play'), false, 29, 12);
      this.actionButton(cx + 14 + halfW, cy + 47, halfW, '打包卖', () => load('pack'), true, 29, 12);
    });
  }

  private drawToastIfActive(y: number): void {
    if (!this.toastText) return;
    const { width: W } = this.metrics;
    const ctx = this.ctx;
    ctx.font = `600 13px ${FONT}`;
    const tw = Math.min(W - 32, ctx.measureText(this.toastText).width + 26);
    const tx = (W - tw) / 2;
    this.drawSoftCard(tx, y, tw, 30, 15, 'rgba(37, 41, 58, 0.92)', 'rgba(37,41,58,0.92)');
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.toastText, W / 2, y + 15.5, tw - 20);
  }

  private drawNozzleVectorIcon(cx: number, cy: number, id: PipingNozzleId, color: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (id === 'star') {
      // 6-point fluted star tip
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const r = i % 2 === 0 ? 5.6 : 2.6;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
    } else if (id === 'rose') {
      // Spiral rose whorl
      ctx.beginPath();
      for (let t = 0; t <= 16; t++) {
        const a = t * 0.62;
        const r = t * 0.34;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (t === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    } else if (id === 'petal') {
      // St. Honoré tear-drop V-petal
      ctx.beginPath();
      ctx.moveTo(cx, cy - 5.2);
      ctx.quadraticCurveTo(cx + 5.5, cy + 0.5, cx, cy + 5.2);
      ctx.quadraticCurveTo(cx - 5.5, cy + 0.5, cx, cy - 5.2);
      ctx.stroke();
    } else if (id === 'shell') {
      // Scalloped seashell fan
      ctx.beginPath();
      ctx.arc(cx, cy + 2, 5.2, Math.PI * 1.1, Math.PI * 1.9);
      ctx.lineTo(cx, cy + 5);
      ctx.closePath();
      ctx.stroke();
    } else {
      // Wavy ruffled ribbon
      ctx.beginPath();
      ctx.moveTo(cx - 5.5, cy + 1.5);
      ctx.bezierCurveTo(cx - 2.5, cy - 5, cx + 2.5, cy + 5, cx + 5.5, cy - 1.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSoftCard(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill: string,
    stroke: string,
  ): void {
    const ctx = this.ctx;
    ctx.save();
    this.panels.push({ x, y, w, h });
    ctx.shadowColor = 'rgba(120, 61, 45, 0.14)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    this.roundRectPath(x, y, w, h, r);
    ctx.fillStyle = '#b06b3f';
    ctx.fill();
    ctx.restore();
    if (h <= 50) {
      this.pill(x, y, w, h, fill, r);
      return;
    }
    const porcelain = ctx.createLinearGradient(x, y, x, y + h);
    porcelain.addColorStop(0, '#fffbef');
    porcelain.addColorStop(.88, '#fff4e2');
    porcelain.addColorStop(1, '#f3c993');
    this.roundRectPath(x, y - 3, w, h, r);
    ctx.fillStyle = porcelain;
    ctx.fill();

    this.roundRectPath(x, y, w, h, r);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  private drawGradientMeter(x: number, y: number, w: number, h: number, pct: number): void {
    const ctx = this.ctx;
    this.roundRectPath(x, y, w, h, h / 2);
    ctx.fillStyle = '#f5e3df';
    ctx.fill();
    if (pct > 0) {
      const grad = ctx.createLinearGradient(x, 0, x + w, 0);
      grad.addColorStop(0, '#ffaf7c');
      grad.addColorStop(1, '#ce4065');
      this.roundRectPath(x, y, Math.max(h, (w * pct) / 100), h, h / 2);
      ctx.fillStyle = grad;
      ctx.fill();
    }
  }

  private drawChevron(cx: number, cy: number, dir: 1 | -1, color: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - dir * 3, cy - 5);
    ctx.lineTo(cx + dir * 3, cy);
    ctx.lineTo(cx - dir * 3, cy + 5);
    ctx.stroke();
    ctx.restore();
  }

  private drawMiniVectorButton(
    x: number,
    y: number,
    size: number,
    kind: 'audio' | 'mute' | 'reset',
    dark: boolean,
  ): void {
    const ctx = this.ctx;
    const cx = x + size / 2;
    const cy = y + size / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = dark ? '#50323a' : '#f1f4fa';
    ctx.fill();

    ctx.save();
    ctx.strokeStyle = dark ? '#ffffff' : '#4a556e';
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (kind === 'audio' || kind === 'mute') {
      ctx.beginPath();
      ctx.arc(cx, cy + 1, 5.2, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = dark ? '#ffffff' : '#4a556e';
      ctx.fillRect(cx - 6.4, cy + 0.5, 2.5, 4.8);
      ctx.fillRect(cx + 3.9, cy + 0.5, 2.5, 4.8);
      if (kind === 'mute') {
        ctx.strokeStyle = '#e0587c';
        ctx.beginPath();
        ctx.moveTo(cx - 5, cy - 5);
        ctx.lineTo(cx + 5, cy + 5);
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.arc(cx, cy, 4.8, 0.35, Math.PI * 1.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + 3.2, cy - 5.2);
      ctx.lineTo(cx + 5.2, cy - 2.2);
      ctx.lineTo(cx + 2.0, cy - 1.8);
      ctx.stroke();
    }
    ctx.restore();
  }

  private roundRectPath(x: number, y: number, w: number, h: number, r: number): void {
    const ctx = this.ctx;
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  public dispose(): void {
    this.hand?.material.map?.dispose();
    this.hand?.material.dispose();
    this.texture.dispose();
    this.quad.geometry.dispose();
    (this.quad.material as THREE.Material).dispose();
  }
}
