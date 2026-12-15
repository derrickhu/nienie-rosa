import { Pane } from 'tweakpane';
import type { SquishyWorkshopApp } from '../workshop/SquishyWorkshopApp';

interface TweakpaneBindingLike {
  on(event: 'change' | 'click', cb: () => void): void;
}
interface TweakpaneFolderLike {
  addBinding(target: object, key: string, opts?: Record<string, unknown>): TweakpaneBindingLike;
}
interface TweakpaneLike {
  element: HTMLElement;
  addFolder(opts: { title: string }): TweakpaneFolderLike;
  addButton(opts: { title: string }): TweakpaneBindingLike;
  refresh(): void;
  dispose(): void;
}

/**
 * Web-only Tweakpane Look-Dev Material & Physics Workbench.
 * Kept isolated from `SquishyWorkshopApp` so the WeChat MiniGame bundle tree-shakes
 * `tweakpane` completely (saving ~151 KB & avoiding DOM side-effects).
 */
export class LookDevPanel {
  private readonly pane: TweakpaneLike;

  constructor(app: SquishyWorkshopApp) {
    this.pane = new Pane({ title: 'Look-Dev 材质与手感调试台' }) as unknown as TweakpaneLike;
    this.pane.element.style.position = 'fixed';
    this.pane.element.style.top = '70px';
    this.pane.element.style.right = '14px';
    this.pane.element.style.zIndex = '40';
    this.pane.element.style.width = '276px';
    this.pane.element.style.display = 'none';

    const lookDev = app.lookDev;
    const sync = () => app.syncLookDevParams();

    const fMat = this.pane.addFolder({ title: '光学与真实材质' });
    fMat.addBinding(lookDev, 'exposure', { min: 0.7, max: 1.5, step: 0.02, label: '棚拍曝光' }).on('change', sync);
    fMat.addBinding(lookDev, 'envIntensity', { min: 0.4, max: 2.0, step: 0.05, label: '柔光箱强度' }).on('change', sync);
    fMat.addBinding(lookDev, 'transmission', { min: 0.0, max: 1.0, step: 0.02, label: '果冻透射' }).on('change', sync);
    fMat.addBinding(lookDev, 'ior', { min: 1.1, max: 1.7, step: 0.01, label: '折射率 IOR' }).on('change', sync);
    fMat.addBinding(lookDev, 'shellRoughnessDry', { min: 0.25, max: 0.96, step: 0.02, label: '脆皮干粗糙' }).on('change', sync);
    fMat.addBinding(lookDev, 'crackRimWidth', { min: 0.02, max: 0.18, step: 0.005, label: '裂纹断面厚' }).on('change', sync);
    fMat.addBinding(lookDev, 'wrinkleStrength', { min: 0.0, max: 1.2, step: 0.05, label: '按压微皱纹' }).on('change', sync);
    fMat.addBinding(lookDev, 'stressWhitening', { min: 0.0, max: 0.8, step: 0.04, label: '应力白化' }).on('change', sync);

    const fPhys = this.pane.addFolder({ title: '软体与破壳手感' });
    fPhys.addBinding(lookDev, 'stiffness', { min: 10, max: 65, step: 1, label: '弹性刚度' }).on('change', sync);
    fPhys.addBinding(lookDev, 'damping', { min: 2, max: 11, step: 0.2, label: '阻尼' }).on('change', sync);
    fPhys.addBinding(lookDev, 'plasticity', { min: 0.0, max: 0.85, step: 0.02, label: '慢回弹留痕' }).on('change', sync);
    fPhys.addBinding(lookDev, 'reboundRate', { min: 0.25, max: 4.5, step: 0.05, label: '回弹速率' }).on('change', sync);
    fPhys.addBinding(lookDev, 'shellYieldStrength', { min: 0.1, max: 1.4, step: 0.04, label: '破壳阻力阈值' }).on('change', sync);

    const fAudio = this.pane.addFolder({ title: 'ASMR 声学' });
    fAudio.addBinding(lookDev, 'asmrMasterGain', { min: 0.0, max: 1.4, step: 0.05, label: 'ASMR 总音量' }).on('change', sync);
    fAudio.addBinding(lookDev, 'crackDensity', { min: 0.4, max: 2.0, step: 0.1, label: '脆裂颗粒密度' }).on('change', sync);

    this.pane.addButton({ title: '一键导出配方 JSON' }).on('click', () => {
      const snap = app.getSnapshot();
      const json = JSON.stringify({ skinId: snap.skinId, glazeId: snap.glazeId, lookDev }, null, 2);
      void navigator.clipboard?.writeText(json);
    });
  }

  public setVisible(open: boolean): void {
    this.pane.element.style.display = open ? 'block' : 'none';
  }

  public refresh(): void {
    this.pane.refresh();
  }

  public dispose(): void {
    this.pane.dispose();
  }
}
