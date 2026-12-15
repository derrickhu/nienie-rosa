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

/**
 * Boutique Japanese-Handmade Squishy Workshop & Shop Canvas2D HUD (WeChat Native & `?wxui=1`):
 * - `toneMapped: false` -> pure luminous #FFFFFF cards across Chrome & iOS/Android WeChat!
 * - Full v4.0 UX: 爆浆脆皮年糕 & 5 种流心针筒注入, 5 款立体裱花嘴 × 6 色奶油胶,
 *   3D 透明自封袋 / 烘焙礼盒 / 盲袋打包卖货 & 顾客心愿订单系统!
 */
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
  private dialog: { title: string; run: () => void } | null = null;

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

  private confirmChange(title: string, run: () => void): void {
    this.dialog = { title, run };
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
    ctx.fillText('当前未保存的制作进度会丢失', width / 2, y + 68);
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
    this.drawDialog();
    const r = this.press.active;
    if (r) {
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

  private drawContent(snap: WorkshopSnapshot, H: number, capsuleTop: number,
    capsuleHeight: number, safeBottom: number): void {
    const ctx = this.ctx;
    // 1. UNIFIED 4-TAB TOP BAR (strictly left of WeChat game-pad + capsule icons!)
    const segX = 14;
    const segY = capsuleTop;
    const segH = Math.max(32, capsuleHeight);
    const segW = Math.min(248, this.metrics.capsuleLeft - segX - 10);

    this.drawSoftCard(segX, segY, segW, segH, segH / 2, 'rgba(255, 255, 255, 0.94)', 'rgba(255,255,255,0.98)');

    const tabs: { id: WorkshopSnapshot['tab']; label: string }[] = [
      { id: 'make', label: '制作' },
      { id: 'play', label: '把玩' },
      { id: 'pack', label: '卖货' },
      { id: 'shelf', label: snap.shelf.length > 0 ? `货架${snap.shelf.length}` : '货架' },
    ];
    const eachW = (segW - 6) / tabs.length;
    tabs.forEach((item, idx) => {
      const tx = segX + 3 + idx * eachW;
      const active = snap.tab === item.id;
      if (active) {
        this.roundRectPath(tx, segY + 3, eachW, segH - 6, (segH - 6) / 2);
        ctx.fillStyle = '#50323a';
        ctx.fill();
      }
      ctx.fillStyle = active ? '#ffffff' : '#795861';
      ctx.font = `${active ? 700 : 600} 13px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(item.label, tx + eachW / 2, segY + segH / 2 + 0.5);

      this.hitRegions.push({
        x: tx,
        y: segY - 6,
        w: eachW,
        h: segH + 12,
        onClick: () => this.app.setTab(item.id),
      });
    });

    const contentTopY = segY + segH + 12;

    if (snap.tab === 'shelf') {
      this.drawShelfOverlay(snap, contentTopY, safeBottom);
      this.drawToastIfActive(contentTopY + 8);
      return;
    }

    if (snap.tab === 'pack') {
      this.drawPackHeaderCard(snap, contentTopY);
      this.drawPackBottomDock(snap, H - safeBottom);
      this.drawToastIfActive(contentTopY + 132);
      return;
    }

    if (snap.tab === 'make') {
      this.drawMakeHeaderCard(snap, contentTopY);
      this.drawMakeBottomDock(snap, H - safeBottom);
    } else {
      this.drawPlayHeaderBar(snap, contentTopY);
      this.drawPlayBottomDock(snap, H - safeBottom);
    }

    this.drawToastIfActive(contentTopY + (snap.tab === 'make' ? 128 : 48));
    this.texture.needsUpdate = true;
  }

  private getHeaderMeter(snap: WorkshopSnapshot): { label: string; pct: number } | null {
    switch (snap.makeStep) {
      case 'mold':
        return { label: `硅胶灌模 ${snap.pourPercent}%`, pct: snap.pourPercent };
      case 'mix':
        return { label: `调色拉花 ${snap.mixPercent}%`, pct: snap.mixPercent };
      case 'fill':
        if (snap.fillCategory === 'lava') {
          return { label: `爆浆流心 ${snap.lavaPercent}%`, pct: snap.lavaPercent };
        }
        return null;
      case 'demold':
        return { label: `硅胶脱模 ${snap.demoldPercent}%`, pct: snap.demoldPercent };
      case 'finish':
        if (snap.finishRoute === 'wax') {
          if (snap.waxSubMode === 'dry') return { label: `表皮吹脆 ${snap.dryPercent}%`, pct: snap.dryPercent };
          if (snap.glaze2Id) return { label: `双层撞色蜡 ${snap.coat2Percent}%`, pct: snap.coat2Percent };
          return { label: `一层脆皮蜡 ${snap.coatPercent}%`, pct: snap.coatPercent };
        }
        if (snap.finishRoute === 'flock') {
          return { label: `植绒覆盖 ${snap.flockPercent}%`, pct: snap.flockPercent };
        }
        return null;
      case 'squeeze':
        if (snap.coatPercent > 10) {
          return { label: `脆皮破壳 ${snap.crackPercent}%`, pct: snap.crackPercent };
        }
        return null;
      default:
        return null;
    }
  }

  private drawMakeHeaderCard(snap: WorkshopSnapshot, topY: number): void {
    const { width: W } = this.metrics;
    const ctx = this.ctx;
    const cardW = Math.min(392, W - 28);
    const cardX = (W - cardW) / 2;
    const stepInfo = MAKE_STEPS.find((s) => s.id === snap.makeStep) ?? MAKE_STEPS[0];
    const decorTool = DECOR_TOOLS.find((t) => t.id === snap.activeDecorTool);
    const activeNozzle = PIPING_NOZZLES.find((n) => n.id === snap.activeNozzleId);
    const meter = this.getHeaderMeter(snap);
    const cardH = meter ? 116 : 102;

    this.drawSoftCard(cardX, topY, cardW, cardH, 20, 'rgba(255, 255, 255, 0.96)', 'rgba(255,255,255,1)');

    ctx.save();
    this.roundRectPath(cardX + 5, topY + 5, cardW - 10, cardH - 10, 15);
    ctx.setLineDash([4, 3.5]);
    ctx.strokeStyle = 'rgba(130, 145, 185, 0.30)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.restore();

    // Left badge: Quick Lava Rice-Cake Showcase button
    const demoW = 76;
    const demoH = 28;
    const demoX = cardX + 12;
    const demoY = topY + 9;
    const roseGrad = ctx.createLinearGradient(demoX, demoY, demoX + demoW, demoY);
    roseGrad.addColorStop(0, '#fff0d9');
    roseGrad.addColorStop(1, '#fdebf4');
    this.roundRectPath(demoX, demoY, demoW, demoH, 12);
    ctx.fillStyle = roseGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(235, 145, 92, 0.42)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#c4581f';
    ctx.font = `700 11.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✨ 爆浆试捏', demoX + demoW / 2, demoY + demoH / 2 + 0.5);
    this.hitRegions.push({
      x: demoX - 2,
      y: topY,
      w: demoW + 4,
      h: 44,
      onClick: () => this.confirmChange('换成爆浆年糕试捏？', () => {
        this.app.prepareQuickShowcaseSquishy();
        this.app.setTab('play');
        this.showToast('爆浆芝士脆皮年糕已出炉！长按捏破看芝士爆浆！');
      }),
    });

    // Right tiny icon buttons inside card header: Audio + Reset
    const ico = 28;
    const resetX = cardX + cardW - 12 - ico;
    const muteX = resetX - 44;
    this.drawMiniVectorButton(muteX, demoY, ico, snap.muted ? 'mute' : 'audio', !snap.muted);
    this.hitRegions.push({
      x: muteX - 8,
      y: topY,
      w: 44,
      h: 44,
      onClick: () => this.app.toggleMute(),
    });
    this.drawMiniVectorButton(resetX, demoY, ico, 'reset', false);
    this.hitRegions.push({
      x: resetX - 8,
      y: topY,
      w: 44,
      h: 44,
      onClick: () => this.confirmChange('重新制作？', () => this.app.resetAll()),
    });

    // Title
    ctx.fillStyle = '#50323a';
    ctx.font = `700 13.8px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(stepInfo.title, W / 2, topY + 23, cardW - 184);

    // Contextual subtitle
    let subText = stepInfo.subtitle;
    let roseAccent = false;

    if (snap.makeStep === 'mold') {
      subText = snap.pourPercent >= 100 ? '灌模完成，点下一步调色' : '长按模具倒入胶液，松手暂停';
    } else if (snap.makeStep === 'mix') {
      subText = '选择颜色，在胶液上画圈搅拌';
      roseAccent = true;
    } else if (snap.makeStep === 'fill' && snap.fillCategory === 'lava') {
      subText = '连点下方口味用针筒注满流心，捏破脆壳就会爆浆流淌！';
      roseAccent = true;
    } else if (snap.makeStep === 'finish') {
      if (snap.finishRoute === 'wax') {
        if (snap.canDipLayer2 && !snap.glaze2Id) {
          subText = '一层已吹脆！换一个色球可叠蘸第二层撞色脆皮 ✨';
          roseAccent = true;
        } else if (snap.glaze2Id && snap.waxSubMode === 'dip') {
          subText = '长按蘸取第二层撞色外蜡，捏碎会露出双色断层！';
          roseAccent = true;
        } else if (snap.waxSubMode === 'dry') {
          subText = '长按开启吹风机，把湿亮蜡层吹干成哑光酥脆壳';
        } else {
          subText = '挑好蜡色长按蘸裹，再切「吹干」固化脆壳';
        }
      } else if (snap.finishRoute === 'flock') {
        subText = '在捏捏表面来回轻拍，扑出毛茸茸植绒手粉质感';
        roseAccent = true;
      } else {
        subText = '已保留纯胶裸胚质感，点下一步直接去加饰品';
      }
    } else if (snap.makeStep === 'decorate') {
      if (snap.activeDecorTool === 'piping_bag' && activeNozzle) {
        subText = activeNozzle.hint;
        roseAccent = true;
      } else if (decorTool) {
        subText = decorTool.hint;
      }
    }

    ctx.fillStyle = roseAccent ? '#c24788' : '#6f7a94';
    ctx.font = `${roseAccent ? 600 : 500} 12px ${FONT}`;
    ctx.fillText(subText, W / 2, topY + 46, cardW - 22);

    if (meter) {
      ctx.fillStyle = '#535e78';
      ctx.font = `600 12px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(meter.label, W / 2 - 8, topY + 64);
      this.drawGradientMeter(W / 2 + 2, topY + 61, 98, 6, meter.pct);
    }

    // 7-step horizontal selector bar
    const sepY = topY + cardH - 34;
    ctx.strokeStyle = 'rgba(130, 145, 185, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cardX + 14, sepY);
    ctx.lineTo(cardX + cardW - 14, sepY);
    ctx.stroke();

    const tabW = (cardW - 20) / MAKE_STEPS.length;
    MAKE_STEPS.forEach((s, idx) => {
      const tx = cardX + 10 + idx * tabW;
      const cx = tx + tabW / 2;
      const cy = sepY + 16;
      const active = snap.makeStep === s.id;

      if (active) {
        this.roundRectPath(tx + 1, sepY + 5, tabW - 2, 22, 11);
        ctx.fillStyle = '#fdeef6';
        ctx.fill();
      }

      ctx.fillStyle = active ? '#cf4b8c' : '#80636b';
      ctx.font = `${active ? 700 : 500} 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.label, cx, cy);

      this.hitRegions.push({
        x: tx,
        y: sepY - 5,
        w: tabW,
        h: 44,
        onClick: () => this.app.setMakeStep(s.id),
      });
    });
  }

  private drawPackHeaderCard(snap: WorkshopSnapshot, topY: number): void {
    const { width: W } = this.metrics;
    const ctx = this.ctx;
    const cardW = Math.min(392, W - 28);
    const cardX = (W - cardW) / 2;
    const cardH = 122;
    const order = snap.activeOrder;
    const val = snap.saleValuation;

    this.drawSoftCard(cardX, topY, cardW, cardH, 20, 'rgba(255, 255, 255, 0.96)', 'rgba(255,255,255,1)');

    ctx.save();
    this.roundRectPath(cardX + 5, topY + 5, cardW - 10, cardH - 10, 15);
    ctx.setLineDash([4, 3.5]);
    ctx.strokeStyle = 'rgba(232, 156, 84, 0.36)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.restore();

    // Row 1: Left Shop Rank Pill | Right Coins Pill
    const rankW = 136;
    this.roundRectPath(cardX + 12, topY + 10, rankW, 22, 11);
    ctx.fillStyle = '#f3f5fc';
    ctx.fill();
    ctx.fillStyle = '#4c5670';
    ctx.font = `700 11.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(snap.shop.rankTitle, cardX + 12 + rankW / 2, topY + 21.5);

    const coinText = `🪙 ${snap.shop.coins} 金币 · 已售${snap.shop.soldCount}`;
    ctx.font = `700 10.8px ${FONT}`;
    const coinW = Math.max(106, ctx.measureText(coinText).width + 18);
    const coinX = cardX + cardW - 12 - coinW;
    this.roundRectPath(coinX, topY + 10, coinW, 22, 11);
    ctx.fillStyle = '#fff5d9';
    ctx.fill();
    ctx.strokeStyle = 'rgba(235, 174, 52, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#a86508';
    ctx.fillText(coinText, coinX + coinW / 2, topY + 21.5);

    // Row 2: Active Customer Order Ticket
    ctx.fillStyle = '#50323a';
    ctx.font = `700 12.2px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(`${order.avatarEmoji} ${order.customerName}：${order.requirementText}`, cardX + 14, topY + 48);

    // Row 3: Craft Valuation Breakdown + Order Match Badge (never ends with a trailing dot!)
    const visibleTags = val.orderMatched ? val.breakdownTags.slice(0, 2) : val.breakdownTags.slice(0, 3);
    const tagStr = visibleTags.join(' · ');
    ctx.fillStyle = val.orderMatched ? '#cf4b8c' : '#6f7a94';
    ctx.font = `${val.orderMatched ? 700 : 500} 10.6px ${FONT}`;
    const matchTag = val.orderMatched
      ? `✨ 契合心愿×${val.orderMultiplier} | ${tagStr}`
      : `估价：${tagStr}`;
    ctx.fillText(matchTag, cardX + 14, topY + 70);

    // Row 4: Seal Progress Bar + Live Price
    const sealText =
      snap.packSealPercent >= 100
        ? `✅ 已封口 · 估价 🪙${val.totalCoins} (${'★'.repeat(val.stars)})`
        : `横滑封口 ${snap.packSealPercent}% · 估价 🪙${val.totalCoins}`;
    ctx.fillStyle = snap.packSealPercent >= 100 ? '#c4581f' : '#4a556e';
    ctx.font = `700 11.2px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(sealText, cardX + 14, topY + 98);

    this.drawGradientMeter(cardX + cardW - 118, topY + 95, 102, 7, snap.packSealPercent);
  }

  private drawPackBottomDock(snap: WorkshopSnapshot, bottomY: number): void {
    const { width: W } = this.metrics;
    const ctx = this.ctx;

    // Row 1 (above buttons): 3 Packaging Style Pills
    const pillH = 40;
    const btnH = 44;
    const btnY = bottomY - btnH - 6;
    const pillY = btnY - pillH - 10;
    const pillW = Math.min(368, W - 24);
    const pillX = (W - pillW) / 2;

    this.drawSoftCard(pillX, pillY, pillW, pillH, 17, 'rgba(255,255,255,0.96)', '#ffffff');
    const slotW = (pillW - 8) / PACKAGE_STYLES.length;
    PACKAGE_STYLES.forEach((pk, idx) => {
      const sx = pillX + 4 + idx * slotW;
      const active = snap.packageStyle === pk.id;
      if (active) {
        this.roundRectPath(sx, pillY + 3, slotW, pillH - 6, 14);
        ctx.fillStyle = '#50323a';
        ctx.fill();
      }
      ctx.fillStyle = active ? '#ffffff' : '#5e6982';
      ctx.font = `${active ? 700 : 600} 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${pk.label} +${pk.priceBonus}`, sx + slotW / 2, pillY + pillH / 2 + 0.5);
      this.hitRegions.push({
        x: sx,
        y: pillY - 2,
        w: slotW,
        h: pillH + 4,
        onClick: () => {
          this.app.setPackageStyle(pk.id);
          this.showToast(pk.desc);
        },
      });
    });

    // Row 2: Main Checkout / Seal / Next Order CTAs
    const val = snap.saleValuation;
    const btns: { label: string; primary: boolean; accent?: string; w: number; fn: () => void }[] =
      snap.justSoldCoins !== null
        ? [
            {
              label: '✨ 接下一单 · 再做一个',
              primary: true,
              w: 196,
              fn: () => {
                this.app.resetAll();
                this.showToast(`新顾客「${this.app.getSnapshot().activeOrder.customerName}」进店下单啦！`);
              },
            },
            {
              label: '去货架看看',
              primary: false,
              w: 108,
              fn: () => this.app.setTab('shelf'),
            },
          ]
        : snap.packSealPercent < 100
          ? [
              {
                label: '✨ 一键封口打包',
                primary: true,
                w: 168,
                fn: () => {
                  this.app.quickSealPackage();
                  this.showToast(
                    snap.packageStyle === 'opp_zip'
                      ? '已封口！可以隔袋试捏，或点卖货成交赚金币！'
                      : '包装已精美封口，点击成交卖货赚金币！',
                  );
                },
              },
              {
                label: '+ 留存货架',
                primary: false,
                w: 112,
                fn: () => {
                  this.app.saveCurrentToShelf();
                  this.showToast('已收入你的专属捏捏货架！');
                },
              },
            ]
          : [
              {
                label: `💰 成交卖货 +${val.totalCoins}金币`,
                primary: true,
                accent: '#d9488a',
                w: 188,
                fn: () => {
                  const sold = this.app.sellCurrentPackedSquishy();
                  this.showToast(`🎉 成交！赚取 +${sold.totalCoins} 金币（${'★'.repeat(sold.stars)}）`);
                },
              },
              {
                label: '+ 留存货架',
                primary: false,
                w: 108,
                fn: () => {
                  this.app.saveCurrentToShelf();
                  this.showToast('已留存到你的货架！');
                },
              },
            ];

    const totalW = btns.reduce((s, b) => s + b.w, 0) + 12 * (btns.length - 1);
    let bx = (W - totalW) / 2;
    for (const b of btns) {
      const bg = b.primary ? b.accent ?? '#50323a' : '#ffffff';
      this.drawSoftCard(bx, btnY, b.w, btnH, 22, bg, bg);
      ctx.fillStyle = b.primary ? '#ffffff' : '#50323a';
      ctx.font = `700 13px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, bx + b.w / 2, btnY + btnH / 2 + 0.5);
      this.hitRegions.push({ x: bx, y: btnY, w: b.w, h: btnH, onClick: b.fn });
      bx += b.w + 12;
    }
  }

  private drawPlayHeaderBar(snap: WorkshopSnapshot, topY: number): void {
    const { width: W } = this.metrics;
    const ctx = this.ctx;
    const barW = Math.min(392, W - 28);
    const barH = 46;
    const barX = (W - barW) / 2;

    this.drawSoftCard(barX, topY, barW, barH, 19, 'rgba(255, 255, 255, 0.94)', 'rgba(255,255,255,1)');

    const skinLabel = SKIN_PRESETS.find((s) => s.id === snap.skinId)?.label ?? '捏捏';
    const hasWax = snap.coatPercent > 15;
    const hasLava = snap.lavaFlavor !== 'none' && snap.lavaPercent > 0;
    const statusLabel = hasWax
      ? `${hasLava ? '爆浆' : '脆壳'}裂度 ${snap.crackPercent}%`
      : hasLava
        ? '爆浆流心 · 深捏涌出'
        : `${skinLabel} · 解压把玩`;

    ctx.fillStyle = '#384057';
    ctx.font = `700 11.5px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(statusLabel, barX + 14, topY + barH / 2 + 0.5);

    if (hasWax) {
      const meterX = barX + 98;
      const meterW = Math.max(18, barW - 265);
      this.drawGradientMeter(meterX, topY + barH / 2 - 3.5, meterW, 7, snap.crackPercent);
    }

    const ico = 26;
    const resetX = barX + barW - 8 - ico;
    const muteX = resetX - 44;
    const demoW = 62;
    const demoX = muteX - demoW - 13;
    const btnY = topY + (barH - ico) / 2;

    this.roundRectPath(demoX, btnY, demoW, ico, 13);
    ctx.fillStyle = '#fff0d9';
    ctx.fill();
    ctx.fillStyle = '#c4581f';
    ctx.font = `700 11.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✨ 爆浆捏', demoX + demoW / 2, btnY + ico / 2 + 0.5);
    this.hitRegions.push({
      x: demoX,
      y: topY,
      w: demoW,
      h: barH,
      onClick: () => this.confirmChange('换成爆浆年糕试捏？', () => {
        this.app.prepareQuickShowcaseSquishy();
        this.showToast('已换上全新爆浆芝士脆皮年糕！');
      }),
    });

    this.drawMiniVectorButton(muteX, btnY, ico, snap.muted ? 'mute' : 'audio', !snap.muted);
    this.hitRegions.push({ x: muteX - 9, y: topY, w: 44, h: barH, onClick: () => this.app.toggleMute() });

    this.drawMiniVectorButton(resetX, btnY, ico, 'reset', false);
    this.hitRegions.push({
      x: resetX - 9,
      y: topY,
      w: 44,
      h: barH,
      onClick: () => this.confirmChange('重新制作？', () => this.app.resetAll()),
    });
  }

  private drawMakeBottomDock(snap: WorkshopSnapshot, bottomY: number): void {
    const { width: W } = this.metrics;
    const ctx = this.ctx;
    const stepIdx = MAKE_STEPS.findIndex((s) => s.id === snap.makeStep);

    if (snap.makeStep === 'squeeze') {
      const btnH = 44;
      const y = bottomY - btnH - 6;
      const btns = [
        { label: '再做一个', primary: false, w: 88, fn: () => this.confirmChange('重新制作？', () => this.app.resetAll()) },
        {
          label: `📦 打包卖货`,
          primary: true,
          w: 126,
          fn: () => {
            this.app.setTab('pack');
            this.showToast('挑一款漂亮包装并横滑封口，即可卖给顾客赚金币！');
          },
        },
        { label: '自由把玩', primary: false, w: 98, fn: () => this.app.setTab('play') },
      ];
      const totalW = btns.reduce((s, b) => s + b.w, 0) + 18;
      let bx = (W - totalW) / 2;
      for (const b of btns) {
        if (b.primary) {
          this.drawSoftCard(bx, y, b.w, btnH, 22, '#50323a', '#50323a');
        } else {
          this.drawSoftCard(bx, y, b.w, btnH, 22, '#ffffff', 'rgba(255,255,255,1)');
        }
        ctx.fillStyle = b.primary ? '#ffffff' : '#50323a';
        ctx.font = `700 12.8px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.label, bx + b.w / 2, y + btnH / 2 + 0.5);
        this.hitRegions.push({ x: bx, y, w: b.w, h: btnH, onClick: b.fn });
        bx += b.w + 9;
      }
      return;
    }

    const trayH = 78;
    const trayY = bottomY - trayH - 57;
    const navH = 44;
    const trayW = Math.min(W - 24, 460);
    const trayX = (W - trayW) / 2;
    const navY = trayY + trayH + 9;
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

    this.drawSoftCard(trayX, trayY, trayW, trayH, 26, 'rgba(255, 255, 255, 0.96)', '#ffffff');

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
          onClick: () => {
            this.app.setPigment(pg.id);
            this.showToast(`已滴入「${pg.label}」，画圈搅拌拉花！`);
          },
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
      const barY = trayY - barH - 8;
      const routeW = snap.finishRoute === 'wax' ? 196 : 228;
      const waxToggleW = snap.finishRoute === 'wax' ? 102 : 0;
      const gap = snap.finishRoute === 'wax' ? 8 : 0;
      const totalW = routeW + gap + waxToggleW;
      const routeX = (W - totalW) / 2;

      this.drawSoftCard(routeX, barY, routeW, barH, 15, 'rgba(255,255,255,0.96)', '#ffffff');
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
        ctx.fillText(rt.label, rx2 + rw / 2, barY + barH / 2 + 0.5);
        this.hitRegions.push({
          x: rx2,
          y: barY - 2,
          w: rw,
          h: barH + 4,
          onClick: () => this.app.setFinishRoute(rt.id),
        });
      });

      if (snap.finishRoute === 'wax') {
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
      // Compact 2-tier Decoden Piping Nozzle + Cream Color Palette Card!
      const palH = 66;
      const palW = Math.min(W - 24, 376);
      const palX = (W - palW) / 2;
      const palY = trayY - palH - 8;
      this.drawSoftCard(palX, palY, palW, palH, 18, 'rgba(255,255,255,0.96)', '#ffffff');

      // Row 1: 5 Sculpted Piping Nozzle Buttons with bespoke vector tip icons
      const nw = (palW - 16) / PIPING_NOZZLES.length;
      PIPING_NOZZLES.forEach((nz, idx) => {
        const nx = palX + 8 + idx * nw;
        const active = snap.activeNozzleId === nz.id;
        if (active) {
          this.roundRectPath(nx + 1, palY + 5, nw - 2, 26, 13);
          ctx.fillStyle = '#fdeef6';
          ctx.fill();
          ctx.strokeStyle = '#d84b70';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        this.drawNozzleVectorIcon(nx + 13, palY + 18, nz.id, active ? '#cf4b8c' : '#795861');
        ctx.fillStyle = active ? '#cf4b8c' : '#535e78';
        ctx.font = `${active ? 700 : 600} 11.5px ${FONT}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(nz.label.slice(0, 3), nx + 23, palY + 18.5);

        this.hitRegions.push({
          x: nx,
          y: palY + 2,
          w: nw,
          h: 32,
          onClick: () => this.app.setPipingNozzle(nz.id),
        });
      });

      // Row 2: 6 Pastel Cream Color Dots
      ctx.fillStyle = '#737f99';
      ctx.font = `700 10px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('奶油色', palX + 14, palY + 49);

      const cStartX = palX + 58;
      const cSlotW = (palW - 70) / CREAM_COLORS.length;
      CREAM_COLORS.forEach((cc, idx) => {
        const cx = cStartX + (idx + 0.5) * cSlotW;
        const cy = palY + 49;
        const active = snap.activeCreamColorId === cc.id;
        if (active) {
          ctx.beginPath();
          ctx.arc(cx, cy, 11.5, 0, Math.PI * 2);
          ctx.strokeStyle = '#d84b70';
          ctx.lineWidth = 1.9;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(cx, cy, 8.8, 0, Math.PI * 2);
        ctx.fillStyle = cc.swatch;
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.12)';
        ctx.lineWidth = 1;
        ctx.stroke();

        this.hitRegions.push({
          x: cStartX + idx * cSlotW,
          y: palY + 34,
          w: cSlotW,
          h: 30,
          onClick: () => this.app.setCreamColor(cc.id),
        });
      });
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

    // TEXT-ONLY ACTION TRAYS
    if (snap.makeStep === 'demold') {
      const msg =
        snap.demoldPercent >= 99
          ? '✨ 脱模完成！点下一步进入表面工艺'
          : '向下滑动或长按屏幕，剥开软硅胶模具脱模';
      ctx.fillStyle = snap.demoldPercent >= 99 ? '#c24788' : '#47516b';
      ctx.font = `600 12.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(msg, W / 2, trayY + trayH / 2);
      return;
    }

    if (snap.makeStep === 'finish' && snap.finishRoute === 'wax' && snap.waxSubMode === 'dry') {
      const dryerImg = this.iconImages.get('tool_hairdryer');
      const hasDryer = dryerImg && dryerImg.complete && dryerImg.width > 0;
      const msg =
        snap.dryPercent >= 85
          ? '已吹脆！切「蘸蜡」换色可叠双层，或点下一步装饰'
          : '按住屏幕开启吹风机，把湿亮蜡层吹干变酥脆';
      if (hasDryer) {
        const iconSize = 36;
        const ix = trayX + 12;
        const iy = trayY + (trayH - iconSize) / 2;
        ctx.drawImage(dryerImg, ix, iy, iconSize, iconSize);
        ctx.fillStyle = '#47516b';
        ctx.font = `600 11.5px ${FONT}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(msg, ix + iconSize + 8, trayY + trayH / 2);
      } else {
        ctx.fillStyle = '#47516b';
        ctx.font = `600 12px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(msg, W / 2, trayY + trayH / 2);
      }
      return;
    }

    if (snap.makeStep === 'finish' && snap.finishRoute === 'bare') {
      ctx.fillStyle = '#47516b';
      ctx.font = `600 12.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✨ 已保留纯净裸胚，点下一步去装饰或打包卖货', W / 2, trayY + trayH / 2);
      return;
    }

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
          onClick: () => this.app.setShape(sh.id),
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
            onClick: () => {
              this.app.injectLava(lv.id);
              this.showToast(`已注入「${lv.label}」流心！捏破表皮会真实爆浆！`);
            },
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
          onClick: () => {
            const wasLayer2Ready = snap.canDipLayer2 && gl.id !== snap.glazeId;
            this.app.setGlaze(gl.id);
            if (wasLayer2Ready) {
              this.showToast(`已切换第二层撞色「${gl.label}」，长按叠蘸双层脆皮！`);
            }
          },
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
      const cy = trayY + 29;
      const r = Math.min(19.0, cellW * 0.36);

      if (it.active) {
        ctx.beginPath();
        ctx.arc(cx, cy, r + 3.0, 0, Math.PI * 2);
        ctx.strokeStyle = '#d84b70';
        ctx.lineWidth = 2.1;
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
        const drawSz = r * 1.72;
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

      ctx.fillStyle = it.active ? '#50323a' : '#765560';
      ctx.font = `${it.active ? 700 : 600} 11.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.label, cx, trayY + 62, cellW - 2);

      this.hitRegions.push({
        x: trayX + 8 + idx * cellW,
        y: trayY,
        w: cellW,
        h: trayH,
        onClick: it.onClick,
      });
    });
  }

  private drawPlayBottomDock(snap: WorkshopSnapshot, bottomY: number): void {
    const { width: W } = this.metrics;
    const ctx = this.ctx;
    const barH = 60;
    const barW = Math.min(392, W - 24);
    const barX = (W - barW) / 2;
    const barY = bottomY - barH - 4;

    this.drawSoftCard(barX, barY, barW, barH, 30, 'rgba(255, 255, 255, 0.96)', '#ffffff');

    const entries: { id: string; label: string; active: boolean; onClick: () => void }[] = [
      ...PLAY_GESTURES.map((g) => ({
        id: g.id,
        label: g.label.slice(0, 2),
        active: snap.playGesture === g.id,
        onClick: () => this.app.setPlayGesture(g.id),
      })),
      {
        id: 'flip',
        label: '翻底',
        active: false,
        onClick: () => this.app.flipSquishy(),
      },
    ];

    const slotW = (barW - 12) / entries.length;
    entries.forEach((e, idx) => {
      const sx = barX + 6 + idx * slotW;
      const sy = barY + 5;
      const sh = barH - 10;

      if (e.active) {
        this.roundRectPath(sx + 2, sy, slotW - 4, sh, 24);
        ctx.fillStyle = '#50323a';
        ctx.fill();
      }

      const ink = e.active ? '#ffffff' : '#58637d';
      this.drawGestureVectorIcon(sx + slotW / 2, sy + 18, e.id, ink);

      ctx.fillStyle = ink;
      ctx.font = `${e.active ? 700 : 600} 11.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(e.label, sx + slotW / 2, sy + 37, slotW - 4);

      this.hitRegions.push({
        x: sx,
        y: barY,
        w: slotW,
        h: barH,
        onClick: e.onClick,
      });
    });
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
    ctx.fillText(`🪙 ${snap.shop.coins} 金币 · ${snap.shop.rankTitle} · 已售 ${snap.shop.soldCount} 单`, px + 18, topY + 47);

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
        this.app.saveCurrentToShelf();
        this.showToast('已保存当前捏捏到货架！');
      },
    });

    if (snap.shelf.length === 0) {
      ctx.fillStyle = '#737f99';
      ctx.font = `500 13px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('🧁 货架空空的，快去手作或打包卖货赚金币吧！', W / 2, topY + ph / 2);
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
      ctx.fillStyle = '#f6f8fd';
      ctx.fill();
      ctx.strokeStyle = 'rgba(130, 145, 185, 0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#50323a';
      ctx.font = `700 12px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText(rec.name.slice(0, 11), cx + 10, cy + 22, cardW - 20);

      ctx.fillStyle = '#6f7a94';
      ctx.font = `500 11.5px ${FONT}`;
      const desc =
        rec.lavaFlavor && rec.lavaFlavor !== 'none'
          ? `爆浆流心 · 料 ${rec.fillings.length} 件`
          : (rec.flockCoverage ?? 0) > 20
            ? `植绒 ${rec.flockCoverage}% · 料 ${rec.fillings.length} 件`
            : `脆壳 ${rec.coatCoverage ?? 0}% · 料 ${rec.fillings.length} 件`;
      ctx.fillText(desc, cx + 10, cy + 43, cardW - 20);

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
    ctx.fillStyle = '#eaeff8';
    ctx.fill();
    if (pct > 0) {
      const grad = ctx.createLinearGradient(x, 0, x + w, 0);
      grad.addColorStop(0, '#80a8ff');
      grad.addColorStop(1, '#ee78b5');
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
