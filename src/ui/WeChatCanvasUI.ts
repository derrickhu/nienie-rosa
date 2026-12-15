import { GESTURE_GUIDES, makeGuide, playHint } from './WorkshopGuide';
import { ButtonPress, type HitRegion, type Rect } from './ButtonPress';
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
  PLAY_GESTURES,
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

const ICON_KEYS = [
  'shape_rice_cake',
  'shape_loaf',
  'shape_butter',
  'shape_mochi_pillow',
  'shape_crystal_ball',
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

  public resize(): void {
    this.metrics = getViewportMetrics();
    const nextW = Math.max(1, Math.round(this.metrics.width * this.metrics.dpr));
    const nextH = Math.max(1, Math.round(this.metrics.height * this.metrics.dpr));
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

  public tickToast(): void {
    if (this.toastText && performance.now() > this.toastUntil) {
      this.toastText = '';
      if (this.lastSnapshot) this.render(this.lastSnapshot, true);
    }
  }

  private readonly press = new ButtonPress();
  private panels: Rect[] = [];
  private shelfPage = 0;
  private sheet: 'menu' | 'steps' | 'gestures' | 'piping' | null = null;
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
    ['取消', '确认替换'].forEach((label, i) => {
      const bx = x + 16 + (bw + 12) * i;
      this.drawSoftCard(bx, y + 104, bw, 46, 23, i ? '#bc405f' : '#fff', '#fff');
      ctx.fillStyle = i ? '#fff' : '#50323a';
      ctx.font = `700 15px ${FONT}`;
      ctx.fillText(label, bx + bw / 2, y + 127);
      this.hitRegions.push({ x: bx, y: y + 104, w: bw, h: 46, onClick: () => {
        this.dialog = null;
        if (i) dialog.run();
      } });
    });
  }

  public render(snap: WorkshopSnapshot, force = false): void {
    if (this.lastSnapshot?.tab !== snap.tab || this.lastSnapshot.makeStep !== snap.makeStep) {
      this.sheet = null;
      this.toastText = '';
    }
    this.lastSnapshot = snap;
    const key = JSON.stringify({
      t: snap.tab,
      ms: snap.makeStep,
      sh: snap.shapeId,
      sk: snap.skinId,
      pgId: snap.pigmentId,
      fr: snap.finishRoute,
      wm: snap.waxSubMode,
      gl: snap.glazeId,
      gl2: snap.glaze2Id,
      c2ok: snap.canDipLayer2,
      flc: snap.flockColorId,
      lv: snap.lavaFlavor,
      lvp: snap.lavaPercent,
      fcat: snap.fillCategory,
      dt: snap.activeDecorTool,
      tp: snap.activeToppingId,
      nz: snap.activeNozzleId,
      cc: snap.activeCreamColorId,
      pg: snap.playGesture,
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
    if (r && !r.backdrop) {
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
    this.interacting = active;
    if (this.lastSnapshot?.tab === 'play') this.redraw();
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

  private drawContent(snap: WorkshopSnapshot, H: number, capsuleTop: number,
    capsuleHeight: number, safeBottom: number): void {
    const top = capsuleTop + Math.max(32, capsuleHeight) + 12;
    const bottom = H - safeBottom;
    if (snap.tab === 'play' && this.interacting) {
      if (snap.coatPercent > 10) this.drawCrackMeter(snap, top);
      return;
    }
    this.drawToolbar(snap, capsuleTop, Math.max(32, capsuleHeight));
    switch (snap.tab) {
      case 'make':
        this.drawMakeHeaderCard(snap, top);
        this.drawMakeBottomDock(snap, bottom);
        break;
      case 'play':
        this.drawPlayHeaderBar(snap, top);
        this.drawPlayBottomDock(snap, bottom);
        break;
      case 'pack':
        this.drawPackHeaderCard(snap, top);
        this.drawPackBottomDock(snap, bottom);
        break;
      case 'shelf':
        this.drawShelfOverlay(snap, top, safeBottom);
        this.drawToastIfActive(top + 58);
        break;
    }
  }

  private drawToolbar(snap: WorkshopSnapshot, y: number, h: number): void {
    const { capsuleLeft, width } = this.metrics;
    const ctx = this.ctx;
    const x = 12, cy = y + h / 2;
    const right = Math.min(width - 12, capsuleLeft - 8);
    const w = Math.min(104, right - x);
    this.drawSoftCard(x, y, w, h, h / 2, '#56343b', '#56343b');
    // Striped bakery awning doubles as the workshop menu icon.
    this.pill(x + 13, cy - 4, 16, 12, '#ffdfbb', 2);
    this.pill(x + 19, cy + 2, 5, 6, '#56343b', 1);
    for (let i = 0; i < 5; i++) this.pill(x + 11 + i * 4, cy - 8, 4, 9, i % 2 ? '#fff7e7' : '#ff8c9f', 2);
    this.label(TAB_NAMES[snap.tab], x + 40, cy + .5, 14, '#fff', 'left', w - 62);
    this.dropArrow(x + w - 15, cy, '#fff');
    this.hitRegions.push({ x, y: cy - 22, w, h: 44, onClick: () => { this.sheet = 'menu'; } });

    const demoX = x + w + 8;
    const showDemo = snap.tab === 'make' || snap.tab === 'play';
    const space = right - demoX;
    const demoW = showDemo ? Math.min(98, space >= 136 ? space - 48 : space) : 0;
    if (demoW >= 76) {
      this.drawSoftCard(demoX, y, demoW, h, h / 2, '#fff4de', '#fffaf0');
      const img = this.iconImages.get('shape_rice_cake');
      const icon = img && img.complete && img.width > 0 && demoW >= 88;
      if (icon) ctx.drawImage(img, demoX + 5, cy - 13, 26, 26);
      this.label('爆浆试捏', demoX + demoW / 2 + (icon ? 11 : 0), cy + .5, 13, '#a44b20');
      this.hitRegions.push({ x: demoX, y: cy - 22, w: demoW, h: 44, onClick: () => this.tryDemo() });
    }
    const audioX = demoX + demoW + (showDemo ? 4 : 0);
    if (audioX + 44 <= right) {
      this.drawMiniVectorButton(audioX + 6, cy - 16, 32, snap.muted ? 'mute' : 'audio', !snap.muted);
      this.hitRegions.push({ x: audioX, y: cy - 22, w: 44, h: 44, onClick: () => this.app.toggleMute() });
    }
    this.panels.push({ x: 0, y: 0, w: width, h: y + h + 8 });
  }

  private tryDemo(): void {
    this.confirmChange('换成爆浆年糕试捏？', () => {
      this.app.prepareQuickShowcaseSquishy();
      this.app.setPlayGesture('hold');
      this.app.setTab('play');
    });
  }

  private drawMakeHeaderCard(snap: WorkshopSnapshot, y: number): void {
    const { width } = this.metrics;
    const ctx = this.ctx;
    const w = Math.min(width - 24, 460), x = (width - w) / 2;
    const index = MAKE_STEPS.findIndex(s => s.id === snap.makeStep);
    const guide = makeGuide(snap);
    this.drawSoftCard(x, y, w, 72, 22, '#fffcf8', '#fff');
    this.pill(x + 13, y + 9, 112, 23, '#fce6e9');
    this.label(`${index + 1} / ${MAKE_STEPS.length}   ${MAKE_STEPS[index].label}`, x + 59, y + 21, 13, '#aa3553');
    this.dropArrow(x + 109, y + 20, '#aa3553');
    const meter = guide.percent !== undefined;
    const start = x + 138;
    const stepW = Math.min(22, (w - (meter ? 212 : 158)) / MAKE_STEPS.length);
    MAKE_STEPS.forEach((_, i) => {
      this.pill(start + i * stepW, y + 18, stepW - 3, 5, i <= index ? '#d44d6b' : '#f1dfda');
    });
    this.label(this.toastText || guide.hint, x + 17, y + 51, 17, '#4f3037', 'left', w - (meter ? 92 : 34));
    if (guide.percent !== undefined) {
      const cx = x + w - 38, cy = y + 36;
      ctx.save();
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, 22, 0, Math.PI * 2);
      ctx.strokeStyle = '#f9e5de';
      ctx.stroke();
      if (guide.percent > 0) {
        ctx.beginPath();
        ctx.arc(cx, cy, 22, -Math.PI / 2, Math.PI * (guide.percent / 50 - .5));
        ctx.strokeStyle = '#d44d6b';
        ctx.stroke();
      }
      ctx.restore();
      this.label(`${guide.percent}%`, cx, cy + 1, 13, '#a22f50');
    }
    this.hitRegions.push({ x, y, w, h: 72, onClick: () => { this.sheet = 'steps'; } });
  }

  private drawCrackMeter(snap: WorkshopSnapshot, y: number): void {
    const x = this.metrics.width / 2 - 86;
    this.drawSoftCard(x, y, 172, 30, 15, '#fffcf8', '#fff');
    this.label(`破壳 ${snap.crackPercent}%`, x + 42, y + 16, 12, '#8c404d');
    this.drawGradientMeter(x + 80, y + 12, 77, 6, snap.crackPercent);
  }

  private drawPlayHeaderBar(snap: WorkshopSnapshot, y: number): void {
    const cx = this.metrics.width / 2;
    const w = Math.min(this.metrics.width - 24, snap.coatPercent > 10 ? 328 : 244);
    const x = cx - w / 2;
    this.drawSoftCard(x, y, w, 40, 20, '#fffcf8', '#fff');
    if (snap.coatPercent > 10) {
      this.label(this.toastText || playHint(snap), x + 14, y + 21, 14, '#56343b', 'left', w - 137);
      this.label(`破壳 ${snap.crackPercent}%`, x + w - 110, y + 21, 12, '#a22f50', 'left');
      this.drawGradientMeter(x + w - 51, y + 17, 38, 6, snap.crackPercent);
    } else {
      this.label(this.toastText || playHint(snap), cx, y + 21, 14, '#56343b', 'center', w - 18);
    }
  }

  private drawSheet(snap: WorkshopSnapshot): void {
    const sheet = this.sheet;
    if (!sheet) return;
    const { width, height, safeBottom, capsuleTop, capsuleHeight } = this.metrics;
    const ctx = this.ctx;
    const w = Math.min(width - 20, 420), x = (width - w) / 2;
    const rows = { menu: 7, steps: MAKE_STEPS.length, gestures: PLAY_GESTURES.length, piping: 4 }[sheet];
    const bottom = height - safeBottom - 6;
    const rowH = Math.max(44, Math.min(56, Math.floor((bottom - capsuleTop - capsuleHeight - 86) / rows)));
    const h = 72 + rows * rowH, y = bottom - h;
    // Only the backdrop outside the sheet dismisses it. Blank space inside
    // still belongs to the sheet until the owning finger is lifted.
    const close = () => { this.sheet = null; };
    this.panels = [{ x: 0, y: 0, w: width, h: height }];
    this.hitRegions = [{ x: 0, y: 0, w: width, h: y, onClick: close, backdrop: true }];
    ctx.fillStyle = 'rgba(57, 31, 35, .35)';
    ctx.fillRect(0, 0, width, height);
    this.drawSoftCard(x, y, w, h, 26, '#fffaf5', '#fff');
    const title = { menu: '捏捏烘焙坊', steps: '制作步骤', gestures: '切换手势', piping: '搭配奶油花' }[sheet];
    this.label(title, x + 20, y + 31, 19, '#50323a', 'left');
    this.pill(x + w - 48, y + 14, 32, 32, '#f5e6e1');
    this.label('×', x + w - 32, y + 30, 22, '#80545c');
    this.hitRegions.push({ x: x + w - 54, y: y + 8, w: 44, h: 44, onClick: close });

    const drawRow = (idx: number, name: string, hint: string, active: boolean, run: () => void,
      icon?: WorkshopSnapshot['playGesture'] | 'mute' | 'audio' | 'reset') => {
      const top = y + 60 + rowH * idx, cy = top + rowH / 2;
      const ink = active ? '#ad3453' : '#57353d';
      this.pill(x + 12, top + 2, w - 24, rowH - 4, active ? '#fbe1e4' : '#fff', 15);
      if (icon === 'mute' || icon === 'audio' || icon === 'reset') {
        this.drawMiniVectorButton(x + 20, cy - 14, 28, icon, false);
      } else if (icon) {
        this.drawGestureVectorIcon(x + 34, cy, icon, ink);
      } else if (sheet === 'steps') {
        this.pill(x + 21, cy - 13, 26, 26, active ? '#bd405f' : '#faeee7');
        this.label(String(idx + 1), x + 34, cy + 1, 13, active ? '#fff' : '#95636a');
      }
      const left = x + (icon || sheet === 'steps' ? 56 : 28);
      this.label(name, left, cy + 1, 15, ink, 'left');
      const hintX = left + (name.length > 3 ? 76 : 58);
      this.label(hint, hintX, cy + 1, 13, '#865d61', 'left', x + w - 47 - hintX);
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
          drawRow(i, TAB_NAMES[tab], notes[tab], tab === snap.tab, () => this.app.setTab(tab));
        });
        drawRow(4, '爆浆试捏', '换成芝士脆皮年糕', false, () => this.tryDemo());
        drawRow(5, '音效', snap.muted ? '已静音，点击开启' : '已开启，点击静音', false,
          () => this.app.toggleMute(), snap.muted ? 'mute' : 'audio');
        drawRow(6, '重做', '从灌模重新开始', false,
          () => this.confirmChange('重新制作？', () => this.app.resetAll()), 'reset');
        break;
      }
      case 'steps':
        this.label('跳步将自动补满胶液', x + 110, y + 32, 12, '#966269', 'left', w - 174);
        MAKE_STEPS.forEach((step, i) => {
          drawRow(i, step.label, STEP_HINTS[step.id], snap.makeStep === step.id, () => this.app.setMakeStep(step.id));
        });
        break;
      case 'gestures':
        PLAY_GESTURES.forEach(({ id }, i) => {
          const guide = GESTURE_GUIDES[id];
          drawRow(i, guide.label, guide.hint, snap.playGesture === id, () => {
            if (snap.playGesture !== id) this.app.setPlayGesture(id);
          }, id);
        });
        break;
      case 'piping':
        this.drawPipingOptions(snap, x + 12, y + 60, w - 24, rowH, close);
        break;
    }
  }

  private drawPipingOptions(snap: WorkshopSnapshot, x: number, y: number, w: number, rowH: number, close: () => void): void {
    const slotH = rowH * 1.45;
    const option = (i: number, n: number, top: number, label: string, selected: boolean, apply: () => void) => {
      const sw = w / n, sx = x + sw * i;
      this.pill(sx + 2, top + 2, sw - 4, slotH - 4, selected ? '#fbe1e4' : '#fff', 14);
      this.label(label, sx + sw / 2, top + slotH - 17, 12, selected ? '#aa3450' : '#654049', 'center', sw - 6);
      this.hitRegions.push({ x: sx, y: top, w: sw, h: slotH, onClick: apply });
      return sx + sw / 2;
    };
    PIPING_NOZZLES.forEach((nz, i) => {
      const active = nz.id === snap.activeNozzleId;
      const cx = option(i, PIPING_NOZZLES.length, y, nz.label, active, () => this.app.setPipingNozzle(nz.id));
      this.drawNozzleVectorIcon(cx, y + slotH * .35, nz.id, active ? '#b83657' : '#764851');
    });
    CREAM_COLORS.forEach((color, i) => {
      const active = color.id === snap.activeCreamColorId;
      const cx = option(i, CREAM_COLORS.length, y + slotH, color.label, active, () => this.app.setCreamColor(color.id));
      this.pill(cx - 13, y + slotH * 1.35 - 13, 26, 26, active ? '#b83657' : '#f1e3de');
      this.pill(cx - 11, y + slotH * 1.35 - 11, 22, 22, color.swatch);
    });
    this.actionButton(x, y + rowH * 3, w, '开始裱花', close, true);
  }

  private actionButton(x: number, y: number, w: number, text: string, run: () => void, primary = false): void {
    const fill = primary ? '#bd405f' : '#fff';
    this.drawSoftCard(x, y, w, 46, 23, fill, fill);
    this.label(text, x + w / 2, y + 24, primary ? 16 : 14, primary ? '#fff' : '#623a43', 'center', w - 12);
    this.hitRegions.push({ x, y, w, h: 46, onClick: run });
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

    this.drawSoftCard(x, y - 54, w, 44, 20, '#fffcf8', '#fff');
    const slot = (w - 8) / PACKAGE_STYLES.length;
    PACKAGE_STYLES.forEach((pk, i) => {
      const sx = x + 4 + slot * i;
      const active = snap.packageStyle === pk.id;
      if (active) this.pill(sx, y - 50, slot, 36, '#fbe1e4');
      this.label(`${pk.label} +${pk.priceBonus}`, sx + slot / 2, y - 31, 13,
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

  private drawMakeBottomDock(snap: WorkshopSnapshot, bottomY: number): void {
    const { width: W } = this.metrics;
    const ctx = this.ctx;
    const stepIdx = MAKE_STEPS.findIndex((s) => s.id === snap.makeStep);

    if (snap.makeStep === 'squeeze') {
      const w = Math.min(W - 24, 420), x = (W - w) / 2, y = bottomY - 52;
      const side = Math.floor(w * .29);
      this.actionButton(x, y, side, '存到货架', () => this.saveRecipe());
      this.actionButton(x + side + 8, y, side, '打包卖货', () => this.app.setTab('pack'));
      this.actionButton(x + side * 2 + 16, y, w - side * 2 - 16, '去把玩', () => this.app.setTab('play'), true);
      return;
    }

    // Keep the finish controls under the same finger when the swatches disappear.
    const noTray = snap.makeStep === 'demold' || (snap.makeStep === 'finish' &&
      (snap.finishRoute === 'bare' || (snap.finishRoute === 'wax' && snap.waxSubMode === 'dry')));
    const compact = bottomY - this.metrics.capsuleTop < 580;
    const trayH = noTray ? 0 : compact ? 66 : 80;
    const trayY = bottomY - trayH - (snap.makeStep === 'finish' ? 109 : 59);
    const navH = 44;
    const trayW = Math.min(W - 24, 460);
    const trayX = (W - trayW) / 2;
    const navY = bottomY - 50;
    const backW = Math.round(trayW * 0.3);
    const nextX = stepIdx ? trayX + backW + 10 : trayX;
    const nextW = trayX + trayW - nextX;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (stepIdx > 0) {
      this.drawSoftCard(trayX, navY, backW, navH, 22, '#fff', '#fff');
      ctx.font = `600 14px ${FONT}`;
      ctx.fillStyle = '#73474b';
      ctx.fillText('上一步', trayX + backW / 2, navY + 22);
      this.hitRegions.push({ x: trayX, y: navY, w: backW, h: navH, onClick: () => this.app.stepMakeBy(-1) });
    }
    this.drawSoftCard(nextX, navY, nextW, navH, 22, '#bf405f', '#bf405f');
    ctx.fillStyle = '#fff';
    ctx.font = `700 16px ${FONT}`;
    ctx.fillText(`下一步 · ${MAKE_STEPS[stepIdx + 1].label}`, nextX + nextW / 2, navY + 22);
    this.drawChevron(nextX + nextW - 25, navY + 22, 1, '#fff');
    this.hitRegions.push({ x: nextX, y: navY, w: nextW, h: navH, onClick: () => this.app.stepMakeBy(1) });

    if (!noTray) this.drawSoftCard(trayX, trayY, trayW, trayH, 26, 'rgba(255, 255, 255, 0.96)', '#ffffff');

    // CONTEXTUAL FLOATING SUB-BAR ABOVE TRAY
    if (snap.makeStep === 'mix') {
      const barH = 40;
      const barW = Math.min(W - 24, 348);
      const barX = (W - barW) / 2;
      const barY = trayY - barH - 8;
      this.drawSoftCard(barX, barY, barW, barH, 18, 'rgba(255,255,255,0.95)', '#ffffff');

      ctx.fillStyle = '#535e78';
      ctx.font = `700 11.5px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('色素滴管', barX + 12, barY + barH / 2 + 0.5);

      const startX = barX + 64;
      const slotW = (barW - 72) / PIGMENT_PRESETS.length;
      PIGMENT_PRESETS.forEach((pg, idx) => {
        const cx = startX + (idx + 0.5) * slotW;
        const cy = barY + barH / 2;
        const active = snap.pigmentId === pg.id;
        if (active) {
          ctx.beginPath();
          ctx.arc(cx, cy, 12.5, 0, Math.PI * 2);
          ctx.strokeStyle = '#d84b70';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(cx, cy, 9.5, 0, Math.PI * 2);
        ctx.fillStyle = pg.swatch;
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.08)';
        ctx.lineWidth = 1;
        ctx.stroke();

        this.hitRegions.push({
          x: startX + idx * slotW,
          y: barY - 2,
          w: slotW,
          h: barH + 4,
          onClick: () => this.app.setPigment(pg.id),
        });
      });
    } else if (snap.makeStep === 'fill') {
      // 3-tab Fill category switcher: 萌宠盲盒 | 网红食玩 | 爆浆流心!
      const pillW = 240;
      const pillH = 40;
      const pillX = (W - pillW) / 2;
      const pillY = trayY - pillH - 8;
      this.drawSoftCard(pillX, pillY, pillW, pillH, 14, 'rgba(255,255,255,0.95)', '#ffffff');
      const cats: { id: WorkshopSnapshot['fillCategory']; label: string }[] = [
        { id: 'pets', label: '萌宠盲盒' },
        { id: 'food', label: '网红食玩' },
        { id: 'lava', label: '爆浆流心' },
      ];
      const cw = (pillW - 6) / cats.length;
      cats.forEach((c, idx) => {
        const cx = pillX + 3 + idx * cw;
        const active = snap.fillCategory === c.id;
        if (active) {
          this.roundRectPath(cx, pillY + 2.5, cw, pillH - 5, 11.5);
          ctx.fillStyle = c.id === 'lava' ? '#e37722' : '#50323a';
          ctx.fill();
        }
        ctx.fillStyle = active ? '#ffffff' : c.id === 'lava' ? '#c4581f' : '#795861';
        ctx.font = `${active ? 700 : 600} 12px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(c.label, cx + cw / 2, pillY + pillH / 2 + 0.5);
        this.hitRegions.push({
          x: cx,
          y: pillY - 2,
          w: cw,
          h: pillH + 4,
          onClick: () => this.app.setFillingCategory(c.id),
        });
      });
    } else if (snap.makeStep === 'finish') {
      const barH = 40;
      const barY = navY - barH - 9;
      const routeW = Math.min(trayW - 110, 208);
      const waxToggleW = 102, gap = 8;
      const routeX = (W - routeW - 110) / 2;

      const modeW = snap.finishRoute === 'wax' ? routeW : routeW + gap + waxToggleW;
      this.drawSoftCard(routeX, barY, modeW, barH, 15, 'rgba(255,255,255,0.96)', '#ffffff');
      const routes: { id: WorkshopSnapshot['finishRoute']; label: string }[] = [
        { id: 'wax', label: '脆皮蜡壳' },
        { id: 'flock', label: '植绒手粉' },
        { id: 'bare', label: '裸胚' },
      ];
      const rw = (routeW - 6) / routes.length;
      routes.forEach((rt, idx) => {
        const rx2 = routeX + 3 + idx * rw;
        const active = snap.finishRoute === rt.id;
        if (active) {
          this.roundRectPath(rx2, barY + 3, rw, barH - 6, 12);
          ctx.fillStyle = '#50323a';
          ctx.fill();
        }
        ctx.fillStyle = active ? '#ffffff' : '#795861';
        ctx.font = `${active ? 700 : 600} 12px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(rt.label, rx2 + rw / 2, barY + barH / 2 + 0.5, rw - 5);
        this.hitRegions.push({
          x: rx2,
          y: barY - 2,
          w: rw,
          h: barH + 4,
          onClick: () => this.app.setFinishRoute(rt.id),
        });
      });

      if (snap.finishRoute !== 'wax') {
        this.pill(routeX + routeW + 3, barY + 9, 1, 22, '#e4cbc5');
        this.label(snap.finishRoute === 'flock' ? '轻拍上粉' : '保留原色', routeX + routeW + 57, barY + 21, 12, '#976039');
      } else {
        const wxX = routeX + routeW + gap;
        this.drawSoftCard(wxX, barY, waxToggleW, barH, 15, 'rgba(255,255,255,0.96)', '#ffffff');
        const subs: { id: WorkshopSnapshot['waxSubMode']; label: string }[] = [
          { id: 'dip', label: '蘸蜡' },
          { id: 'dry', label: '吹干' },
        ];
        const sw = (waxToggleW - 6) / 2;
        subs.forEach((sb, idx) => {
          const sx = wxX + 3 + idx * sw;
          const active = snap.waxSubMode === sb.id;
          if (active) {
            this.roundRectPath(sx, barY + 3, sw, barH - 6, 12);
            ctx.fillStyle = '#d84b70';
            ctx.fill();
          }
          ctx.fillStyle = active ? '#ffffff' : '#795861';
          ctx.font = `${active ? 700 : 600} 12px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(sb.label, sx + sw / 2, barY + barH / 2 + 0.5);
          this.hitRegions.push({
            x: sx,
            y: barY - 2,
            w: sw,
            h: barH + 4,
            onClick: () => this.app.setWaxSubMode(sb.id),
          });
        });
      }
    } else if (snap.makeStep === 'decorate' && snap.activeDecorTool === 'piping_bag') {
      const nozzle = PIPING_NOZZLES.find(n => n.id === snap.activeNozzleId)!;
      const cream = CREAM_COLORS.find(c => c.id === snap.activeCreamColorId)!;
      const w = Math.min(trayW, 280), x = (W - w) / 2, y = trayY - 52;
      this.drawSoftCard(x, y, w, 44, 22, '#fffcf8', '#fff');
      this.drawNozzleVectorIcon(x + 22, y + 22, nozzle.id, '#b83657');
      this.label(nozzle.label, x + 38, y + 23, 13, '#603740', 'left');
      this.pill(x + 108, y + 11, 22, 22, '#efd1cc');
      this.pill(x + 109, y + 12, 20, 20, cream.swatch);
      this.label(cream.label, x + 138, y + 23, 13, '#603740', 'left');
      this.label('换搭配', x + w - 32, y + 23, 13, '#aa3553', 'right');
      this.dropArrow(x + w - 18, y + 22, '#aa3553');
      this.hitRegions.push({ x, y, w, h: 44, onClick: () => { this.sheet = 'piping'; } });
    } else if (snap.makeStep === 'decorate' && snap.activeDecorTool === 'tweezers') {
      const featuredToppings = TOPPING_PRESETS.slice(0, 8);
      const barH = 42;
      const barW = Math.min(W - 28, 360);
      const barX = (W - barW) / 2;
      const barY = trayY - barH - 8;
      this.drawSoftCard(barX, barY, barW, barH, 21, 'rgba(255,255,255,0.95)', '#ffffff');
      const slotW = (barW - 12) / featuredToppings.length;
      featuredToppings.forEach((tp, idx) => {
        const cx = barX + 6 + (idx + 0.5) * slotW;
        const cy = barY + barH / 2;
        const active = snap.activeToppingId === tp.id;
        if (active) {
          ctx.beginPath();
          ctx.arc(cx, cy, 16.5, 0, Math.PI * 2);
          ctx.fillStyle = '#fdeef6';
          ctx.fill();
          ctx.strokeStyle = '#d84b70';
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
        const tImg = this.iconImages.get(tp.iconKey);
        if (tImg && tImg.complete && tImg.width > 0) {
          ctx.drawImage(tImg, cx - 14, cy - 14, 28, 28);
        } else {
          ctx.fillStyle = '#384057';
          ctx.font = `600 9.5px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tp.label.slice(0, 2), cx, cy);
        }
        this.hitRegions.push({
          x: barX + 6 + idx * slotW,
          y: barY - 2,
          w: slotW,
          h: barH + 4,
          onClick: () => this.app.setActiveTopping(tp.id),
        });
      });
    }

    if (noTray) return;

    // SWATCH / ICON TRAY ITEMS
    type SwatchEntry = {
      label: string;
      iconKey?: string;
      icon?: string;
      fill?: string;
      active: boolean;
      badge?: string;
      onClick: () => void;
    };
    const items: SwatchEntry[] = [];

    if (snap.makeStep === 'mold') {
      for (const sh of SHAPE_PRESETS) {
        items.push({
          label: sh.label,
          iconKey: `shape_${sh.id}`,
          icon: sh.icon,
          active: snap.shapeId === sh.id,
          onClick: () => {
            if (snap.shapeId === sh.id) return;
            const change = () => this.app.setShape(sh.id);
            if (this.app.hasDecorations()) this.confirmChange('更换模具？', change, '换模会清除表面装饰，需要重新灌胶');
            else change();
          },
        });
      }
    } else if (snap.makeStep === 'mix') {
      for (const sk of SKIN_PRESETS) {
        items.push({
          label: sk.label,
          fill: sk.attenuationColor,
          active: snap.skinId === sk.id,
          onClick: () => this.app.setSkin(sk.id),
        });
      }
    } else if (snap.makeStep === 'fill') {
      if (snap.fillCategory === 'lava') {
        for (const lv of LAVA_PRESETS) {
          const isCur = snap.lavaFlavor === lv.id && snap.lavaPercent > 0;
          items.push({
            label: lv.label,
            fill: lv.swatch,
            active: isCur,
            badge: isCur ? `${snap.lavaPercent}%` : undefined,
            onClick: () => this.app.injectLava(lv.id),
          });
        }
      } else {
        const visibleFillings = FILLING_PRESETS.filter((fl) => fl.category === snap.fillCategory);
        for (const fl of visibleFillings) {
          const count = snap.fillingCounts[fl.id] || 0;
          items.push({
            label: fl.label,
            iconKey: `fill_${fl.id}`,
            icon: fl.icon,
            active: count > 0,
            badge: count > 0 ? String(count) : undefined,
            onClick: () => this.app.addFilling(fl.id),
          });
        }
      }
    } else if (snap.makeStep === 'finish' && snap.finishRoute === 'wax') {
      for (const gl of GLAZE_PRESETS) {
        const isLayer2 = snap.glaze2Id === gl.id;
        const isLayer1 = snap.glazeId === gl.id;
        items.push({
          label: gl.label,
          fill: gl.swatch,
          active: snap.glaze2Id ? isLayer2 : isLayer1,
          badge: snap.glaze2Id ? (isLayer2 ? '2' : isLayer1 ? '1' : undefined) : undefined,
          onClick: () => this.app.setGlaze(gl.id),
        });
      }
    } else if (snap.makeStep === 'finish' && snap.finishRoute === 'flock') {
      for (const fl of FLOCK_PRESETS) {
        items.push({
          label: fl.label,
          fill: fl.swatch,
          active: snap.flockColorId === fl.id,
          onClick: () => this.app.setFlockColor(fl.id),
        });
      }
    } else if (snap.makeStep === 'decorate') {
      const icons: Record<string, string> = {
        piping_bag: '🍦',
        sauce_bottle: '🍫',
        tweezers: '🎀',
        sprinkle_shaker: '✨',
      };
      for (const t of DECOR_TOOLS) {
        items.push({
          label: t.label,
          iconKey: `tool_${t.id}`,
          icon: icons[t.id],
          active: snap.activeDecorTool === t.id,
          onClick: () => this.app.setDecorTool(t.id),
        });
      }
    }

    const cellW = (trayW - 16) / Math.max(1, items.length);
    items.forEach((it, idx) => {
      const cx = trayX + 8 + (idx + 0.5) * cellW;
      const cy = trayY + (compact ? 24 : 29);
      const r = Math.min(compact ? 17 : 21, cellW * .39);

      if (it.active) {
        this.pill(cx - cellW / 2 + 1, trayY + 5, cellW - 2, trayH - 10, '#ffe9eb', 17);
        ctx.strokeStyle = '#d44d6b';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      if (it.fill) {
        const grad = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.35, r * 0.12, cx, cy, r);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.28, it.fill);
        grad.addColorStop(1, it.fill);
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = it.active ? '#fdf1f8' : '#faf1ec';
      }
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      const img = it.iconKey ? this.iconImages.get(it.iconKey) : undefined;
      if (img && img.complete && img.width > 0) {
        const drawSz = r * 2.06;
        ctx.save();
        ctx.shadowColor = 'rgba(38, 48, 82, 0.18)';
        ctx.shadowBlur = 4;
        ctx.shadowOffsetY = 2;
        ctx.drawImage(img, cx - drawSz / 2, cy - drawSz / 2, drawSz, drawSz);
        ctx.restore();
      } else if (it.icon) {
        ctx.font = `17px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(it.icon, cx, cy + 1);
      }

      if (it.badge) {
        const bw = it.badge.length > 2 ? 26 : 16;
        this.roundRectPath(cx + r - bw * 0.65, cy - r - 4, bw, 15, 7.5);
        ctx.fillStyle = '#50323a';
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 8.5px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(it.badge, cx + r - bw * 0.65 + bw / 2, cy - r + 3.8);
      }

      ctx.fillStyle = it.active ? '#a32f4b' : '#704b54';
      ctx.font = `${it.active ? 700 : 600} 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.label, cx, trayY + trayH - (compact ? 15 : 18), cellW - 8);

      this.hitRegions.push({
        x: trayX + 8 + idx * cellW,
        y: trayY,
        w: cellW,
        h: trayH,
        onClick: it.onClick,
      });
    });
  }

  private drawPlayBottomDock(snap: WorkshopSnapshot, bottom: number): void {
    const { width } = this.metrics;
    const w = Math.min(380, width - 24), x = (width - w) / 2;
    const y = bottom - 60;
    const toolW = Math.round(w * .45);
    const side = (w - toolW - 12) / 2;
    this.drawSoftCard(x, y, w, 56, 28, '#fffcf8', '#fff');
    this.pill(x + 5, y + 5, toolW, 46, '#bd405f');
    this.drawGestureVectorIcon(x + 25, y + 28, snap.playGesture, '#fff');
    this.label(`手势 · ${GESTURE_GUIDES[snap.playGesture].label}`, x + 7 + toolW / 2, y + 29, 14, '#fff', 'center', toolW - 53);
    this.dropArrow(x + toolW - 13, y + 28, '#fff');
    this.hitRegions.push({ x, y, w: toolW + 6, h: 56, onClick: () => { this.sheet = 'gestures'; } });
    const flipX = x + toolW + 6, saveX = flipX + side;
    this.drawGestureVectorIcon(flipX + side / 2 - 19, y + 28, 'flip', '#673c49');
    this.label('翻底', flipX + side / 2 + 10, y + 29, 14, '#673c49');
    this.pill(saveX - 1, y + 18, 2, 20, '#f0deda');
    this.label('存到货架', saveX + side / 2, y + 29, 14, '#673c49');
    this.hitRegions.push({ x: flipX, y, w: side, h: 56, onClick: () => this.app.flipSquishy() });
    this.hitRegions.push({ x: saveX, y, w: side, h: 56, onClick: () => this.saveRecipe() });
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
    this.drawSoftCard(saveX, topY + 14, saveW, 30, 15, '#50323a', '#50323a');
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 11.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('+ 保存当前', saveX + saveW / 2, topY + 29.5);
    this.hitRegions.push({
      x: saveX,
      y: topY + 7,
      w: saveW,
      h: 44,
      onClick: () => {
        this.saveRecipe();
      },
    });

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
        this.drawSoftCard(x, y, 88, 44, 22, '#fce9ed', '#fff');
        ctx.fillStyle = '#973653';
        ctx.fillText(delta < 0 ? '上一页' : '下一页', x + 44, y + 22);
        this.hitRegions.push({x, y, w: 88, h: 44, onClick: () => { this.shelfPage = page; }});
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

      // Action buttons inside shelf card: [把玩] [打包卖]
      const halfW = (cardW - 26) / 2;
      this.roundRectPath(cx + 10, cy + 58, halfW, 24, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.fillStyle = '#384057';
      ctx.font = `700 11.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('把玩', cx + 10 + halfW / 2, cy + 70.5);
      this.hitRegions.push({
        x: cx + 8,
        y: cy + 49,
        w: halfW + 4,
        h: 44,
        onClick: () => this.confirmChange('载入货架作品？', () => this.app.loadFromShelf(rec.id, 'play')),
      });

      this.roundRectPath(cx + 16 + halfW, cy + 58, halfW, 24, 12);
      ctx.fillStyle = '#fdeef6';
      ctx.fill();
      ctx.fillStyle = '#cf4b8c';
      ctx.fillText('打包卖', cx + 16 + halfW + halfW / 2, cy + 70.5);
      this.hitRegions.push({
        x: cx + 14 + halfW,
        y: cy + 49,
        w: halfW + 4,
        h: 44,
        onClick: () => this.confirmChange('载入货架作品？', () => this.app.loadFromShelf(rec.id, 'pack')),
      });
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
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();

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

  private drawGestureVectorIcon(cx: number, cy: number, id: string, color: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (id === 'hold') {
      ctx.beginPath();
      ctx.arc(cx, cy, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 2.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (id === 'tap') {
      ctx.beginPath();
      ctx.arc(cx, cy, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, 6.2, -0.6, 0.6);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 6.2, Math.PI - 0.6, Math.PI + 0.6);
      ctx.stroke();
    } else if (id === 'stretch') {
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy);
      ctx.lineTo(cx + 7, cy);
      ctx.moveTo(cx - 4.5, cy - 3);
      ctx.lineTo(cx - 7.5, cy);
      ctx.lineTo(cx - 4.5, cy + 3);
      ctx.moveTo(cx + 4.5, cy - 3);
      ctx.lineTo(cx + 7.5, cy);
      ctx.lineTo(cx + 4.5, cy + 3);
      ctx.stroke();
    } else if (id === 'rub') {
      ctx.beginPath();
      ctx.moveTo(cx - 7.5, cy + 2);
      ctx.bezierCurveTo(cx - 4, cy - 5, cx, cy + 5, cx + 3.5, cy - 2);
      ctx.quadraticCurveTo(cx + 5.5, cy - 5, cx + 7.5, cy);
      ctx.stroke();
    } else if (id === 'turn') {
      ctx.beginPath();
      ctx.arc(cx, cy, 6.2, 0.5, Math.PI * 1.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + 4, cy - 5.5);
      ctx.lineTo(cx + 6.5, cy - 2);
      ctx.lineTo(cx + 3, cy - 1.5);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - 3.5, cy - 5.5);
      ctx.lineTo(cx - 3.5, cy + 5.5);
      ctx.moveTo(cx - 6, cy - 3);
      ctx.lineTo(cx - 3.5, cy - 6);
      ctx.lineTo(cx - 1, cy - 3);
      ctx.moveTo(cx + 3.5, cy - 5.5);
      ctx.lineTo(cx + 3.5, cy + 5.5);
      ctx.moveTo(cx + 1, cy + 3);
      ctx.lineTo(cx + 3.5, cy + 6);
      ctx.lineTo(cx + 6, cy + 3);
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
    this.texture.dispose();
    this.quad.geometry.dispose();
    (this.quad.material as THREE.Material).dispose();
  }
}
