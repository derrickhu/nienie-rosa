import { glazeLocked, makeGuide, undoLabel } from './WorkshopGuide';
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
  SHAPE_PRESETS,
  SKIN_PRESETS,
  TOPPING_PRESETS,
} from '../config/catalog';
import type { SquishyWorkshopApp, WorkshopSnapshot } from '../workshop/SquishyWorkshopApp';

/**
 * Clean minimal Japanese handmade squishy workshop & boutique shop DOM HUD (Desktop Web mode).
 * Mirrors every v4.0 capability: Lava Crispy Rice Cake + 5 Viscous Lava Fillings,
 * 5 Sculptural Piping Nozzles × 6 Cream Colors, and 3D Pack-and-Sell Customer Orders!
 */
export class WorkshopUI {
  private readonly root: HTMLElement;
  private readonly app: SquishyWorkshopApp;
  private lastKey = '';

  constructor(root: HTMLElement, app: SquishyWorkshopApp) {
    this.root = root;
    this.app = app;
  }

  public showToast(message: string): void {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = message;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2050);
  }

  private getHeaderMeter(snap: WorkshopSnapshot): { label: string; pct: number } | null {
    switch (snap.makeStep) {
      case 'mold':
        return { label: `硅胶灌模 ${snap.pourPercent}%`, pct: snap.pourPercent };
      case 'mix':
        return { label: `调色拉花 ${snap.mixPercent}%`, pct: snap.mixPercent };
      case 'fill':
        return snap.fillCategory === 'lava' ? { label: `爆浆流心 ${snap.lavaPercent}%`, pct: snap.lavaPercent } : null;
      case 'demold':
        return { label: `硅胶脱模 ${snap.demoldPercent}%`, pct: snap.demoldPercent };
      case 'finish':
        if (snap.finishRoute === 'wax') {
          if (snap.waxSubMode === 'dry') return { label: `表皮吹脆 ${snap.dryPercent}%`, pct: snap.dryPercent };
          if (snap.glaze2Id) return { label: `双层撞色蜡 ${snap.coat2Percent}%`, pct: snap.coat2Percent };
          return { label: `一层脆皮蜡 ${snap.coatPercent}%`, pct: snap.coatPercent };
        }
        if (snap.finishRoute === 'flock') return { label: `植绒覆盖 ${snap.flockPercent}%`, pct: snap.flockPercent };
        return null;
      case 'squeeze':
        return snap.coatPercent > 10 ? { label: `脆皮破壳 ${snap.crackPercent}%`, pct: snap.crackPercent } : null;
      default:
        return null;
    }
  }

  public render(snap: WorkshopSnapshot): void {
    const stateKey = JSON.stringify({
      t: snap.tab,
      ms: snap.makeStep,
      sh: snap.shapeId,
      sk: snap.skinId,
      pgId: snap.pigmentId,
      fr: snap.finishRoute, fixed: snap.finishLocked,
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
      ld: snap.lookDevOpen,
      sl: snap.shelf.length,
    });
    if (stateKey === this.lastKey) return;
    this.lastKey = stateKey;

    this.root.innerHTML = '';

    const topStack = document.createElement('div');
    topStack.className = 'top-stack';

    const topBar = document.createElement('div');
    topBar.className = 'top-bar';

    const nav = document.createElement('div');
    nav.className = 'nav-tabs';

    const tabs: { id: WorkshopSnapshot['tab']; label: string }[] = [
      { id: 'make', label: '制作' },
      { id: 'play', label: '把玩' },
      { id: 'pack', label: '打包卖货' },
      { id: 'shelf', label: `货架${snap.shelf.length > 0 ? `(${snap.shelf.length})` : ''}` },
    ];
    for (const item of tabs) {
      const btn = document.createElement('button');
      btn.className = `tab-btn${snap.tab === item.id ? ' active' : ''}`;
      btn.innerHTML = `<span class="tab-dot"></span><span>${item.label}</span>`;
      btn.onclick = () => this.app.setTab(item.id);
      nav.appendChild(btn);
    }
    topBar.appendChild(nav);

    const actions = document.createElement('div');
    actions.className = 'top-actions';

    const coinBadge = document.createElement('div');
    coinBadge.className = 'tab-btn';
    coinBadge.style.cssText = 'background:#fff5d9; color:#a86508; font-weight:700; cursor:default;';
    coinBadge.textContent = `🪙 ${snap.shop.coins}`;
    actions.appendChild(coinBadge);

    const demoBtn = document.createElement('button');
    demoBtn.className = 'tab-btn';
    demoBtn.title = '一键生成爆浆芝士脆皮年糕进入把玩';
    demoBtn.innerHTML = '<span>✨ 爆浆试捏</span>';
    demoBtn.onclick = () => {
      this.app.prepareQuickShowcaseSquishy();
      this.app.setTab('play');
      this.showToast('爆浆芝士脆皮年糕已出炉！长按捏破看芝士爆浆！');
    };
    actions.appendChild(demoBtn);

    const muteBtn = document.createElement('button');
    muteBtn.className = `icon-btn${!snap.muted ? ' active' : ''}`;
    muteBtn.title = snap.muted ? '开启 ASMR 音效' : '静音';
    muteBtn.textContent = snap.muted ? '🔇' : '🎧';
    muteBtn.onclick = () => this.app.toggleMute();
    actions.appendChild(muteBtn);

    const ldBtn = document.createElement('button');
    ldBtn.className = `icon-btn${snap.lookDevOpen ? ' active' : ''}`;
    ldBtn.title = 'Look-Dev 材质与手感调试台';
    ldBtn.textContent = '🎛';
    ldBtn.onclick = () => this.app.toggleLookDev();
    actions.appendChild(ldBtn);

    const resetBtn = document.createElement('button');
    resetBtn.className = 'icon-btn';
    resetBtn.title = '重新制作一个';
    resetBtn.textContent = '↺';
    resetBtn.onclick = () => {
      this.app.resetAll();
      this.showToast('已重置模具，重新开始手作吧');
    };
    actions.appendChild(resetBtn);

    topBar.appendChild(actions);
    topStack.appendChild(topBar);

    if (snap.tab === 'shelf') {
      this.root.appendChild(topStack);
      this.renderShelf(snap);
      return;
    }

    const centerTop = document.createElement('div');
    centerTop.className = 'center-top';

    if (snap.tab === 'pack') {
      const order = snap.activeOrder;
      const val = snap.saleValuation;
      const card = document.createElement('div');
      card.className = 'step-card';
      card.innerHTML = `
        <div class="step-card-header">${order.avatarEmoji} ${order.customerName}：${order.requirementText}</div>
        <div class="step-card-sub" style="color:${val.orderMatched ? '#c24788' : '#6f7a94'}">
          ${val.orderMatched ? `✨ 契合顾客心愿 ×${val.orderMultiplier} · ` : ''}${val.breakdownTags.join(' · ')}
        </div>
        <div class="step-progress-row">
          <span>${snap.packSealPercent >= 100 ? `✅ 已封口 · 估价 🪙${val.totalCoins} (${'★'.repeat(val.stars)})` : `横滑封口 ${snap.packSealPercent}% · 估价 🪙${val.totalCoins}`}</span>
          <div class="mini-bar"><div class="mini-bar-fill" style="width:${snap.packSealPercent}%"></div></div>
        </div>
      `;
      centerTop.appendChild(card);
    } else if (snap.tab === 'make') {
      const stepInfo = MAKE_STEPS.find((s) => s.id === snap.makeStep) ?? MAKE_STEPS[0];
      const decorTool = DECOR_TOOLS.find((t) => t.id === snap.activeDecorTool);
      const activeSkin = SKIN_PRESETS.find((s) => s.id === snap.skinId);
      const activeNozzle = PIPING_NOZZLES.find((n) => n.id === snap.activeNozzleId);

      const card = document.createElement('div');
      card.className = 'step-card';

      const header = document.createElement('div');
      header.className = 'step-card-header';
      header.textContent = stepInfo.title;
      card.appendChild(header);

      const sub = document.createElement('div');
      sub.className = 'step-card-sub';
      if (snap.makeStep === 'mix' && activeSkin) {
        sub.textContent = activeSkin.feelTag;
        sub.style.color = '#c24788';
      } else if (snap.makeStep === 'fill' && snap.fillCategory === 'lava') {
        sub.textContent = '流心只选一种，点同口味加量，撤回后可换口味';
        sub.style.color = '#c4581f';
      } else if (snap.makeStep === 'finish' && snap.finishRoute === 'wax' && snap.canDipLayer2 && !snap.glaze2Id) {
        sub.textContent = '一层已吹脆！点击其它色球可再蘸第二层撞色脆皮 ✨';
        sub.style.color = '#c24788';
      } else if (snap.makeStep === 'finish') {
        sub.textContent = makeGuide(snap).hint;
      } else if (snap.makeStep === 'decorate' && snap.activeDecorTool === 'piping_bag' && activeNozzle) {
        sub.textContent = activeNozzle.hint;
        sub.style.color = '#c24788';
      } else if (snap.makeStep === 'decorate' && decorTool) {
        sub.textContent = `${decorTool.hint} · ${decorTool.subHint}`;
      } else {
        sub.textContent = stepInfo.subtitle;
      }
      card.appendChild(sub);

      const meter = this.getHeaderMeter(snap);
      if (meter) {
        const row = document.createElement('div');
        row.className = 'step-progress-row';
        row.innerHTML = `<span>${meter.label}</span><div class="mini-bar"><div class="mini-bar-fill" style="width:${meter.pct}%"></div></div>`;
        card.appendChild(row);
      }

      const pills = document.createElement('div');
      pills.className = 'step-pills';
      for (const s of MAKE_STEPS) {
        const p = document.createElement('button');
        p.className = `step-pill${snap.makeStep === s.id ? ' active' : ''}`;
        p.textContent = s.label;
        p.onclick = () => this.app.setMakeStep(s.id);
        pills.appendChild(p);
      }
      card.appendChild(pills);
      centerTop.appendChild(card);
    } else {
      const pill = document.createElement('div');
      pill.className = 'play-hud-top';
      pill.innerHTML = `<span>${snap.lavaFlavor !== 'none' ? '爆浆' : '脆壳'}裂度 ${snap.crackPercent}%</span><div class="mini-bar"><div class="mini-bar-fill" style="width:${snap.crackPercent}%"></div></div><span>🎧 建议戴耳机体验爆浆与脆皮 ASMR</span>`;
      centerTop.appendChild(pill);
    }

    topStack.appendChild(centerTop);
    this.root.appendChild(topStack);

    const dock = document.createElement('div');
    dock.className = 'bottom-dock';
    if (snap.tab === 'pack') {
      this.renderPackBottomDock(dock, snap);
    } else if (snap.tab === 'make') {
      this.renderMakeBottomDock(dock, snap);
    } else {
      this.renderPlayBottomDock(dock);
    }
    this.root.appendChild(dock);
  }

  private renderPackBottomDock(dock: HTMLElement, snap: WorkshopSnapshot): void {
    const styleRow = document.createElement('div');
    styleRow.className = 'cta-row';
    for (const pk of PACKAGE_STYLES) {
      const b = document.createElement('button');
      b.className = `tab-btn${snap.packageStyle === pk.id ? ' active' : ''}`;
      b.textContent = `${pk.label} (+${pk.priceBonus})`;
      b.onclick = () => {
        this.app.setPackageStyle(pk.id);
        this.showToast(pk.desc);
      };
      styleRow.appendChild(b);
    }
    dock.appendChild(styleRow);

    const ctas = document.createElement('div');
    ctas.className = 'cta-row';

    if (snap.justSoldCoins !== null) {
      const nextBtn = document.createElement('button');
      nextBtn.className = 'pill-cta primary';
      nextBtn.textContent = '✨ 接下一单 · 再做一个';
      nextBtn.onclick = () => this.app.resetAll();

      const shelfBtn = document.createElement('button');
      shelfBtn.className = 'pill-cta';
      shelfBtn.textContent = '查看货架';
      shelfBtn.onclick = () => this.app.setTab('shelf');
      ctas.append(nextBtn, shelfBtn);
    } else if (snap.packSealPercent < 100) {
      const sealBtn = document.createElement('button');
      sealBtn.className = 'pill-cta primary';
      sealBtn.textContent = '✨ 一键封口打包';
      sealBtn.onclick = () => {
        this.app.quickSealPackage();
        this.showToast('包装已封口！点击成交卖货赚金币！');
      };
      const saveBtn = document.createElement('button');
      saveBtn.className = 'pill-cta';
      saveBtn.textContent = '+ 留存货架';
      saveBtn.onclick = () => {
        this.app.saveCurrentToShelf();
        this.showToast('已留存到货架！');
      };
      ctas.append(sealBtn, saveBtn);
    } else {
      const sellBtn = document.createElement('button');
      sellBtn.className = 'pill-cta primary';
      sellBtn.style.background = '#d9488a';
      sellBtn.textContent = `💰 成交卖货 +${snap.saleValuation.totalCoins} 金币`;
      sellBtn.onclick = () => {
        const sold = this.app.sellCurrentPackedSquishy();
        this.showToast(`🎉 成交！赚取 +${sold.totalCoins} 金币（${'★'.repeat(sold.stars)}）`);
      };
      const saveBtn = document.createElement('button');
      saveBtn.className = 'pill-cta';
      saveBtn.textContent = '+ 留存货架';
      saveBtn.onclick = () => {
        this.app.saveCurrentToShelf();
        this.showToast('已留存到货架！');
      };
      ctas.append(sellBtn, saveBtn);
    }

    dock.appendChild(ctas);
  }

  private renderMakeBottomDock(dock: HTMLElement, snap: WorkshopSnapshot): void {
    const stepIdx = MAKE_STEPS.findIndex((s) => s.id === snap.makeStep);

    if (snap.makeStep === 'squeeze') {
      const ctas = document.createElement('div');
      ctas.className = 'cta-row';

      const makeAnother = document.createElement('button');
      makeAnother.className = 'pill-cta';
      makeAnother.textContent = '再做一个';
      makeAnother.onclick = () => this.app.resetAll();

      const packBtn = document.createElement('button');
      packBtn.className = 'pill-cta primary';
      packBtn.textContent = '📦 打包卖货';
      packBtn.onclick = () => this.app.setTab('pack');

      const playIt = document.createElement('button');
      playIt.className = 'pill-cta';
      playIt.textContent = '尽情把玩 Play';
      playIt.onclick = () => this.app.setTab('play');

      ctas.append(makeAnother, this.replayButton(), packBtn, playIt);
      dock.appendChild(ctas);
      return;
    }

    const undo = undoLabel(snap);
    if (undo) {
      const button = document.createElement('button');
      button.className = 'pill-cta';
      button.textContent = undo;
      button.onclick = () => this.app.undoChoice();
      dock.appendChild(button);
    }

    if (snap.makeStep === 'mix') {
      const pgBar = document.createElement('div');
      pgBar.className = 'swatch-tray';
      pgBar.style.cssText = 'pointer-events:auto; padding:5px 12px; gap:8px; align-items:center;';
      const lbl = document.createElement('span');
      lbl.style.cssText = 'font-size:11px; font-weight:700; color:#535e78;';
      lbl.textContent = '色素滴管';
      pgBar.appendChild(lbl);
      for (const pg of PIGMENT_PRESETS) {
        const btn = document.createElement('button');
        btn.className = `swatch-item${snap.pigmentId === pg.id ? ' active' : ''}`;
        btn.style.minWidth = '26px';
        btn.innerHTML = `<div class="swatch-circle" style="width:22px;height:22px;background:${pg.swatch}"></div>`;
        btn.title = pg.label;
        btn.disabled = snap.mixPercent >= 100 && pg.id !== snap.pigmentId;
        btn.onclick = () => {
          this.app.setPigment(pg.id);
          this.showToast(`已滴入「${pg.label}」，在模具上画圈搅拌拉花！`);
        };
        pgBar.appendChild(btn);
      }
      dock.appendChild(pgBar);
    } else if (snap.makeStep === 'fill') {
      const subRow = document.createElement('div');
      subRow.className = 'cta-row';
      for (const c of [
        { id: 'pets' as const, label: '萌宠盲盒' },
        { id: 'food' as const, label: '网红食玩' },
        { id: 'lava' as const, label: '爆浆流心' },
      ]) {
        const b = document.createElement('button');
        b.className = `tab-btn${snap.fillCategory === c.id ? ' active' : ''}`;
        if (c.id === 'lava' && snap.fillCategory === 'lava') {
          b.style.background = '#e37722';
          b.style.color = '#fff';
        }
        b.textContent = `＋${c.label}`;
        b.onclick = () => this.app.setFillingCategory(c.id);
        subRow.appendChild(b);
      }
      dock.appendChild(subRow);
    } else if (snap.makeStep === 'finish') {
      const subRow = document.createElement('div');
      subRow.className = 'cta-row';
      for (const rt of [
        { id: 'wax' as const, label: '脆皮蜡壳' },
        { id: 'flock' as const, label: '植绒手粉' },
        { id: 'bare' as const, label: '裸胚跳过' },
      ]) {
        const b = document.createElement('button');
        b.className = `tab-btn${snap.finishRoute === rt.id ? ' active' : ''}`;
        b.disabled = snap.finishLocked && snap.finishRoute !== rt.id;
        b.textContent = rt.label;
        b.onclick = () => this.app.setFinishRoute(rt.id);
        subRow.appendChild(b);
      }
      dock.appendChild(subRow);
    } else if (snap.makeStep === 'decorate' && snap.activeDecorTool === 'piping_bag') {
      const nzBar = document.createElement('div');
      nzBar.className = 'cta-row';
      for (const nz of PIPING_NOZZLES) {
        const b = document.createElement('button');
        b.className = `tab-btn${snap.activeNozzleId === nz.id ? ' active' : ''}`;
        b.textContent = nz.label;
        b.onclick = () => this.app.setPipingNozzle(nz.id);
        nzBar.appendChild(b);
      }
      dock.appendChild(nzBar);

      const ccBar = document.createElement('div');
      ccBar.className = 'swatch-tray';
      ccBar.style.cssText = 'pointer-events:auto; padding:4px 10px; gap:8px; align-items:center;';
      for (const cc of CREAM_COLORS) {
        const btn = document.createElement('button');
        btn.className = `swatch-item${snap.activeCreamColorId === cc.id ? ' active' : ''}`;
        btn.style.minWidth = '26px';
        btn.innerHTML = `<div class="swatch-circle" style="width:22px;height:22px;background:${cc.swatch}"></div>`;
        btn.title = cc.label;
        btn.onclick = () => this.app.setCreamColor(cc.id);
        ccBar.appendChild(btn);
      }
      dock.appendChild(ccBar);
    } else if (snap.makeStep === 'decorate' && snap.activeDecorTool === 'tweezers') {
      const tpBar = document.createElement('div');
      tpBar.className = 'swatch-tray';
      tpBar.style.cssText = 'pointer-events:auto; padding:5px 10px; gap:6px;';
      for (const tp of TOPPING_PRESETS.slice(0, 8)) {
        const btn = document.createElement('button');
        btn.className = `swatch-item${snap.activeToppingId === tp.id ? ' active' : ''}`;
        btn.style.minWidth = '38px';
        btn.innerHTML = `<div class="swatch-circle" style="width:32px;height:32px;"><img class="swatch-img" style="width:26px;height:26px;" src="./icons/${tp.iconKey}.png" alt="${tp.label}" /></div>`;
        btn.title = tp.label;
        btn.onclick = () => this.app.setActiveTopping(tp.id);
        tpBar.appendChild(btn);
      }
      dock.appendChild(tpBar);
    }

    const wrap = document.createElement('div');
    wrap.className = 'swatch-bar-wrap';

    const prevBtn = document.createElement('button');
    prevBtn.className = 'step-arrow';
    prevBtn.textContent = '‹';
    prevBtn.style.visibility = stepIdx > 0 ? 'visible' : 'hidden';
    prevBtn.onclick = () => this.app.stepMakeBy(-1);
    wrap.appendChild(prevBtn);

    const tray = document.createElement('div');
    tray.className = 'swatch-tray';

    if (snap.makeStep === 'mold') {
      for (const sh of SHAPE_PRESETS) {
        const item = document.createElement('button');
        item.className = `swatch-item${snap.shapeId === sh.id ? ' active' : ''}`;
        item.innerHTML = `<div class="swatch-circle"><img class="swatch-img" src="./icons/shape_${sh.id}.png" alt="${sh.label}" /></div><span class="swatch-label">${sh.label}</span>`;
        item.disabled = snap.pourPercent > 0 && sh.id !== snap.shapeId;
        item.onclick = () => this.app.setShape(sh.id);
        tray.appendChild(item);
      }
    } else if (snap.makeStep === 'mix') {
      for (const sk of SKIN_PRESETS) {
        const item = document.createElement('button');
        item.className = `swatch-item${snap.skinId === sk.id ? ' active' : ''}`;
        item.innerHTML = `<div class="swatch-circle" style="background:${sk.swatch}"></div><span class="swatch-label">${sk.label}</span>`;
        item.disabled = snap.mixPercent >= 100 && sk.id !== snap.skinId;
        item.onclick = () => this.app.setSkin(sk.id);
        tray.appendChild(item);
      }
    } else if (snap.makeStep === 'fill') {
      if (snap.fillCategory === 'lava') {
        for (const lv of LAVA_PRESETS) {
          const isCur = snap.lavaFlavor === lv.id && snap.lavaPercent > 0;
          const item = document.createElement('button');
          item.className = `swatch-item${isCur ? ' active' : ''}`;
          item.innerHTML = `
            <div class="swatch-circle" style="background:${lv.swatch}"></div>
            ${isCur ? `<span class="swatch-badge">${snap.lavaPercent}%</span>` : ''}
            <span class="swatch-label">${lv.label}</span>
          `;
          item.disabled = snap.lavaPercent > 0 && !isCur;
          item.onclick = () => {
            if (snap.lavaPercent >= 100) return;
            this.app.injectLava(lv.id);
            this.showToast(`已注入「${lv.label}」流心！`);
          };
          tray.appendChild(item);
        }
      } else {
        const visibleFillings = FILLING_PRESETS.filter((fl) => fl.category === snap.fillCategory);
        for (const fl of visibleFillings) {
          const count = snap.fillingCounts[fl.id] || 0;
          const item = document.createElement('button');
          item.className = `swatch-item${count > 0 ? ' active' : ''}`;
          item.innerHTML = `
            <div class="swatch-circle"><img class="swatch-img" src="./icons/fill_${fl.id}.png" alt="${fl.label}" /></div>
            ${count > 0 ? `<span class="swatch-badge">${count}</span>` : ''}
            <span class="swatch-label">${fl.label}</span>
          `;
          item.onclick = () => this.app.addFilling(fl.id);
          tray.appendChild(item);
        }
      }
    } else if (snap.makeStep === 'demold') {
      const hint = document.createElement('div');
      hint.style.cssText = 'padding: 6px 14px; font-size: 13px; font-weight: 600; color: #475066;';
      hint.textContent =
        snap.demoldPercent >= 99
          ? '✨ 脱模完成！点右侧箭头进入表面工艺'
          : '向下滑动或长按屏幕，剥开软硅胶模具脱模';
      tray.appendChild(hint);
    } else if (snap.makeStep === 'finish') {
      if (snap.finishRoute === 'wax' && (snap.waxSubMode === 'dip' || snap.canDipLayer2)) {
        for (const gl of GLAZE_PRESETS) {
          const isLayer2 = snap.glaze2Id === gl.id;
          const isLayer1 = snap.glazeId === gl.id;
          const active = snap.glaze2Id ? isLayer2 : isLayer1;
          const badge = snap.canDipLayer2 ? (isLayer1 ? '1' : '＋')
            : snap.glaze2Id ? (isLayer2 ? '2' : isLayer1 ? '1' : '') : '';
          const item = document.createElement('button');
          item.className = `swatch-item${active ? ' active' : ''}`;
          item.innerHTML = `
            <div class="swatch-circle" style="background:${gl.swatch}"></div>
            ${badge ? `<span class="swatch-badge">${badge}</span>` : ''}
            <span class="swatch-label">${gl.label}</span>
          `;
          item.disabled = !active && glazeLocked(snap, gl.id);
          item.onclick = () => this.app.setGlaze(gl.id);
          tray.appendChild(item);
        }
      } else if (snap.finishRoute === 'wax' && snap.waxSubMode === 'dry') {
        const hint = document.createElement('div');
        hint.style.cssText = 'padding: 4px 12px; display: inline-flex; align-items: center; gap: 10px; font-size: 12.5px; font-weight: 600; color: #475066;';
        const msg = makeGuide(snap).hint;
        hint.innerHTML = `<img src="./icons/tool_hairdryer.png" alt="吹风机" style="width:32px;height:32px;object-fit:contain;" /><span>${msg}</span>`;
        tray.appendChild(hint);
      } else if (snap.finishRoute === 'flock') {
        for (const fl of FLOCK_PRESETS) {
          const item = document.createElement('button');
          item.className = `swatch-item${snap.flockColorId === fl.id ? ' active' : ''}`;
          item.innerHTML = `<div class="swatch-circle" style="background:${fl.swatch}"></div><span class="swatch-label">${fl.label}</span>`;
          item.disabled = snap.flockPercent > 0 && snap.flockColorId !== fl.id;
          item.onclick = () => this.app.setFlockColor(fl.id);
          tray.appendChild(item);
        }
      } else {
        const hint = document.createElement('div');
        hint.style.cssText = 'padding: 6px 14px; font-size: 13px; font-weight: 600; color: #475066;';
        hint.textContent = '✨ 已保留纯胶裸胚，点右箭头去装饰或打包卖货';
        tray.appendChild(hint);
      }
    } else if (snap.makeStep === 'decorate') {
      for (const tool of DECOR_TOOLS) {
        const item = document.createElement('button');
        item.className = `swatch-item${snap.activeDecorTool === tool.id ? ' active' : ''}`;
        item.innerHTML = `<div class="swatch-circle"><img class="swatch-img" src="./icons/tool_${tool.id}.png" alt="${tool.label}" /></div><span class="swatch-label">＋${tool.label}</span>`;
        item.onclick = () => this.app.setDecorTool(tool.id);
        tray.appendChild(item);
      }
    }

    wrap.appendChild(tray);

    const nextBtn = document.createElement('button');
    nextBtn.className = 'step-arrow primary';
    nextBtn.textContent = '›';
    nextBtn.title = '下一步';
    nextBtn.disabled = !makeGuide(snap).next;
    nextBtn.onclick = () => this.app.stepMakeBy(1);
    wrap.appendChild(nextBtn);

    dock.appendChild(wrap);
  }

  private replayButton(): HTMLButtonElement {
    const button = document.createElement('button');
    button.className = 'pill-cta';
    button.textContent = '复原';
    button.onclick = () => this.app.replaySqueeze();
    return button;
  }

  private renderPlayBottomDock(dock: HTMLElement): void {
    const bar = document.createElement('div');
    bar.className = 'play-pill-bar';

    const guide = document.createElement('span');
    guide.textContent = '轻戳回弹 · 长按深捏 · 滑动揉搓 · 向外拉伸';
    bar.appendChild(guide);

    const flipBtn = document.createElement('button');
    flipBtn.className = 'gesture-btn';
    flipBtn.title = '翻转捏捏底部';
    flipBtn.innerHTML = `<span class="g-icon">⇅</span><span class="g-label">翻底</span>`;
    flipBtn.onclick = () => this.app.flipSquishy();
    bar.append(flipBtn, this.replayButton());

    dock.appendChild(bar);
  }

  private renderShelf(snap: WorkshopSnapshot): void {
    const panel = document.createElement('div');
    panel.className = 'shelf-overlay';

    const header = document.createElement('div');
    header.className = 'shelf-header';
    header.innerHTML = `<h2>我的货架 (${snap.shelf.length}) · 🪙${snap.shop.coins} (${snap.shop.rankTitle})</h2>`;

    const saveNow = document.createElement('button');
    saveNow.className = 'pill-cta primary';
    saveNow.textContent = '+ 保存当前作品';
    saveNow.onclick = () => {
      this.app.saveCurrentToShelf();
      this.showToast('已保存当前捏捏到货架！');
    };
    header.appendChild(saveNow);
    panel.appendChild(header);

    if (snap.shelf.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'shelf-empty';
      empty.innerHTML = `<div style="font-size:38px">🧁</div><div>货架还是空的，快去制作爆浆年糕或打包卖货吧！</div>`;
      panel.appendChild(empty);
    } else {
      const grid = document.createElement('div');
      grid.className = 'shelf-grid';
      for (const rec of snap.shelf) {
        const card = document.createElement('div');
        card.className = 'shelf-card';
        card.innerHTML = `
          <img src="${rec.thumbnailDataUrl}" alt="${rec.name}" />
          <div class="shelf-card-meta">
            <div class="shelf-card-name">${rec.name}</div>
            <div class="shelf-card-sub">填料 ${rec.fillings.length} 件 · 脆壳 ${rec.coatCoverage}%</div>
          </div>
        `;
        card.onclick = () => this.app.loadFromShelf(rec.id, 'play');
        grid.appendChild(card);
      }
      panel.appendChild(grid);
    }

    this.root.appendChild(panel);
  }
}
