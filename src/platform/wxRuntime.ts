import * as THREE from 'three';

export interface WxInnerAudioContext {
  src: string;
  loop: boolean;
  volume: number;
  autoplay?: boolean;
  obeyMuteSwitch?: boolean;
  playbackRate?: number;
  paused?: boolean;
  play(): void;
  pause(): void;
  stop(): void;
  seek?(position: number): void;
  destroy?(): void;
  onEnded?(cb: () => void): void;
  onError?(cb: (err: unknown) => void): void;
}

/** Minimal structural typing for WeChat MiniGame global `wx` API */
export interface WxApi {
  getDeviceInfo?(): { benchmarkLevel?: number };
  onWindowResize?(callback: () => void): void;
  offWindowResize?(callback: () => void): void;
  onMemoryWarning?(callback: () => void): void;
  offMemoryWarning?(callback: () => void): void;
  createCanvas(): HTMLCanvasElement;
  createImage(): HTMLImageElement;
  getSystemInfoSync?(): {
    platform?: string;
    windowWidth: number;
    windowHeight: number;
    pixelRatio: number;
    safeArea?: { top: number; bottom: number; left: number; right: number };
    statusBarHeight?: number;
  };
  getWindowInfo?(): {
    windowWidth: number;
    windowHeight: number;
    pixelRatio: number;
    safeArea?: { top: number; bottom: number; left: number; right: number };
    statusBarHeight?: number;
  };
  getMenuButtonBoundingClientRect?(): {
    top: number;
    bottom: number;
    left: number;
    right: number;
    width: number;
    height: number;
  };
  getFileSystemManager?(): {
    readFile(opts: {
      filePath: string;
      success: (res: { data: ArrayBuffer | string }) => void;
      fail?: (err: unknown) => void;
    }): void;
  };
  createInnerAudioContext?(): WxInnerAudioContext;
  setInnerAudioOption?(opts: { obeyMuteSwitch?: boolean; mixWithOther?: boolean }): void;
  createWebAudioContext?(): AudioContext;
  getStorageSync?(key: string): string;
  setStorageSync?(key: string, data: string): void;
  loadSubpackage?(opts: {
    name: string;
    success?: () => void;
    fail?: (err: unknown) => void;
  }): void;
  vibrateShort?(opts: { type: 'light' | 'medium' | 'heavy' }): void;
  onHide?(cb: () => void): void;
  onTouchStart?(cb: (ev: WxTouchEvent) => void): void;
  onTouchMove?(cb: (ev: WxTouchEvent) => void): void;
  onTouchEnd?(cb: (ev: WxTouchEvent) => void): void;
  onTouchCancel?(cb: (ev: WxTouchEvent) => void): void;
}

export interface WxTouchPoint {
  identifier: number;
  clientX: number;
  clientY: number;
}

export interface WxTouchEvent {
  touches: WxTouchPoint[];
  changedTouches: WxTouchPoint[];
}

export interface ViewportMetrics {
  width: number;
  height: number;
  dpr: number;
  safeTop: number;
  safeBottom: number;
  capsuleTop: number;
  capsuleHeight: number;
  capsuleLeft: number;
}

export function getWx(): WxApi | null {
  const g = globalThis as unknown as { wx?: WxApi };
  if (g.wx && typeof g.wx.createCanvas === 'function') {
    return g.wx;
  }
  return null;
}

export function isWeChatRuntime(): boolean {
  return getWx() !== null;
}

/** Allow previewing the exact WeChat Canvas2D HUD inside Chrome via `?wxui=1` */
export function shouldUseCanvasUI(): boolean {
  if (isWeChatRuntime()) return true;
  if (typeof window !== 'undefined' && typeof window.location?.search === 'string') {
    return window.location.search.includes('wxui=1');
  }
  return false;
}

export function getMainCanvas(): HTMLCanvasElement {
  const g = globalThis as unknown as {
    GameGlobal?: { __mainCanvas?: HTMLCanvasElement };
  };
  if (g.GameGlobal?.__mainCanvas) {
    return g.GameGlobal.__mainCanvas;
  }
  const wx = getWx();
  if (wx) {
    const c = wx.createCanvas();
    if (g.GameGlobal) g.GameGlobal.__mainCanvas = c;
    return c;
  }
  return document.getElementById('gl-canvas') as HTMLCanvasElement;
}

export function createOffscreen2DCanvas(width: number, height: number): HTMLCanvasElement {
  const wx = getWx();
  const c = wx ? wx.createCanvas() : document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  return c;
}

// Bound MSAA, depth and HUD memory together. Keep 1×/2× screens native and
// use the extra samples on high-density phones, not on oversized tablets.
export function workshopPixelRatio(width: number, height: number, native: number, economy = false): number {
  const pixels = economy ? 1_350_000 : 2_100_000;
  return Math.min(native, economy ? 2 : 2.5, Math.sqrt(pixels / (width * height)), 2304 / Math.max(width, height));
}

export function refractionSize(width: number, height: number, dpr: number): [number, number] {
  // Give small screens sharper refraction without scaling the second pass to full resolution.
  const scale = Math.min(dpr * .78, 1.5, Math.sqrt(760_000 / (width * height)));
  return [Math.max(128, Math.round(width * scale)), Math.max(128, Math.round(height * scale))];
}

export function getViewportMetrics(economy = false): ViewportMetrics {
  const wx = getWx();
  if (wx) {
    const info = wx.getWindowInfo?.() ?? wx.getSystemInfoSync?.();
    const width = info?.windowWidth || 390;
    const height = info?.windowHeight || 844;
    const tier = wx.getDeviceInfo?.().benchmarkLevel ?? -1;
    const dpr = workshopPixelRatio(width, height, info?.pixelRatio || 2, economy || (tier > 0 && tier <= 10));
    const safeTop = info?.safeArea?.top ?? info?.statusBarHeight ?? 44;
    const safeBottom = info?.safeArea ? Math.max(14, height - info.safeArea.bottom) : 24;
    const cap = wx.getMenuButtonBoundingClientRect?.();
    return {
      width,
      height,
      dpr,
      safeTop,
      safeBottom,
      capsuleTop: Math.max(safeTop, cap?.top || safeTop + 4),
      capsuleHeight: cap?.height || 32,
      capsuleLeft: cap?.left || width - 96,
    };
  }

  const width = window.innerWidth || 430;
  const height = window.innerHeight || 880;
  const dpr = workshopPixelRatio(width, height, window.devicePixelRatio || 1, economy);
  // In Chrome `?wxui=1` preview, simulate standard iPhone WeChat capsule clearance on top-right!
  const simWx = shouldUseCanvasUI();
  return {
    width,
    height,
    dpr,
    safeTop: simWx ? 14 : 12,
    safeBottom: 18,
    capsuleTop: simWx ? 14 : 12,
    capsuleHeight: 32,
    capsuleLeft: simWx ? width - 94 : width - 14,
  };
}

/**
 * Read binary asset (`env/studio_softbox.hdr`, `audio/asmr/*.mp3`) seamlessly on both
 * WeChat MiniGame local package (`wx.getFileSystemManager().readFile`) and Web (`fetch`).
 */
export function loadBinaryAsset(relPath: string): Promise<ArrayBuffer> {
  const cleanPath = relPath.replace(/^\.\//, '');
  const wx = getWx();
  if (wx?.getFileSystemManager) {
    return new Promise((resolve, reject) => {
      wx.getFileSystemManager!().readFile({
        filePath: cleanPath,
        success: (res) => {
          if (res.data instanceof ArrayBuffer) {
            resolve(res.data);
          } else {
            reject(new Error(`Expected ArrayBuffer for ${cleanPath}`));
          }
        },
        fail: (err) => reject(err),
      });
    });
  }
  return fetch(`./${cleanPath}`).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${cleanPath}`);
    return r.arrayBuffer();
  });
}

/**
 * Load PNG texture cleanly on both WeChat MiniGame (`wx.createImage()`) and Web (`TextureLoader`).
 */
export function loadImageTexture(relPath: string, srgb = false, repeat = true): THREE.Texture {
  const cleanPath = relPath.replace(/^\.\//, '');
  const wx = getWx();

  if (wx) {
    const img = wx.createImage();
    const tex = new THREE.Texture(img);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (repeat) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
    }
    // WeChat non-power-of-two safety + clean mipmap filtering
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 2;
    img.onload = () => {
      tex.needsUpdate = true;
    };
    img.onerror = (err) => {
      console.warn(`[wxRuntime] Image load failed: ${cleanPath}`, err);
    };
    img.src = cleanPath;
    return tex;
  }

  const loader = new THREE.TextureLoader();
  const tex = loader.load(`./${cleanPath}`);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = 4;
  return tex;
}

const uiIconCache = new Map<string, HTMLImageElement>();

/**
 * Load a bespoke transparent UI icon (`icons/*.png`) cleanly on BOTH WeChat MiniGame
 * (`wx.createImage()`) and Web (`new Image()`), caching the image element across renders.
 */
export function loadUiIconImage(relPath: string, onLoad?: () => void): HTMLImageElement {
  const cleanPath = relPath.replace(/^\.\//, '');
  const existing = uiIconCache.get(cleanPath);
  if (existing) {
    if (existing.complete && existing.width > 0) {
      return existing;
    }
    if (onLoad) {
      const prev = existing.onload;
      existing.onload = (ev) => {
        if (typeof prev === 'function') prev.call(existing, ev);
        onLoad();
      };
    }
    return existing;
  }

  const wx = getWx();
  const img = wx ? wx.createImage() : new Image();
  if (onLoad) {
    img.onload = () => onLoad();
  }
  img.src = wx ? cleanPath : `./${cleanPath}`;
  uiIconCache.set(cleanPath, img);
  return img;
}

export function createPlatformAudioContext(): AudioContext | null {
  const wx = getWx();
  if (wx?.createWebAudioContext) {
    try {
      return wx.createWebAudioContext();
    } catch {
      return null;
    }
  }
  const AudioCtx =
    (globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
      .AudioContext ||
    (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return AudioCtx ? new AudioCtx() : null;
}

export function storageGet(key: string): string | null {
  const wx = getWx();
  try {
    if (wx?.getStorageSync) {
      const val = wx.getStorageSync(key);
      return typeof val === 'string' && val.length > 0 ? val : null;
    }
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export function storageSet(key: string, value: string): void {
  const wx = getWx();
  try {
    if (wx?.setStorageSync) {
      wx.setStorageSync(key, value);
      return;
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore quota errors
  }
}

export function isWeChatDevTools(): boolean {
  const wx = getWx();
  if (!wx) return false;
  try {
    return wx.getSystemInfoSync?.()?.platform === 'devtools';
  } catch {
    return false;
  }
}

export function logDiag(msg: string): void {
  const g = globalThis as unknown as { GameGlobal?: { __nienieDiag?: (m: string) => void } };
  g.GameGlobal?.__nienieDiag?.(msg);
}

let modelsSubpkgPromise: Promise<void> | null = null;

/**
 * Load WeChat native subpackage `models` (`subpkg_models/`) once on boot so all 30 real 3D GLBs
 * stay outside the 4 MB main package with zero CDN latency or cost!
 */
export function ensureModelsSubpackageLoaded(): Promise<void> {
  const wx = getWx();
  if (!wx?.loadSubpackage) return Promise.resolve();
  if (!modelsSubpkgPromise) {
    modelsSubpkgPromise = new Promise<void>((resolve) => {
      wx.loadSubpackage!({
        name: 'models',
        success: () => resolve(),
        fail: (err) => {
          console.warn('[wxRuntime] loadSubpackage(models) fallback:', err);
          resolve();
        },
      });
    });
  }
  return modelsSubpkgPromise;
}

export function markBootRendered(): void {
  const g = globalThis as unknown as {
    GameGlobal?: { __nienieRendered?: boolean; __nienieDiag?: (msg: string) => void };
  };
  if (g.GameGlobal && !g.GameGlobal.__nienieRendered) {
    g.GameGlobal.__nienieRendered = true;
    g.GameGlobal.__nienieDiag?.('boot-ok first-frame-rendered');
  }
}
