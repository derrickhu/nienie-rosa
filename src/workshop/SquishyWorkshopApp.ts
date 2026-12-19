import { makeGuide } from '../ui/WorkshopGuide';
import { TouchGesture, pinchAmount } from './TouchGesture';
import * as THREE from 'three';
import {
  CREAM_COLORS,
  DEFAULT_LOOKDEV,
  FILLING_PRESETS,
  FLOCK_PRESETS,
  GLAZE_PRESETS,
  LAVA_PRESETS,
  MAKE_STEPS,
  PIGMENT_PRESETS,
  SAUCE_COLORS,
  SPRINKLE_COLORS,
  SHAPE_PRESETS,
  SKIN_PRESETS,
  TOPPING_PRESETS,
} from '../config/catalog';
import {
  getViewportMetrics,
  getWx,
  isWeChatRuntime,
  markBootRendered,
  refractionSize,
  storageGet,
  storageSet,
} from '../platform/wxRuntime';
import type { WeChatCanvasUI } from '../ui/WeChatCanvasUI';
import type {
  AppTab,
  CreamColorId,
  CustomerOrder,
  DecorToolId,
  FillingCategory,
  FillingId,
  FinishRoute,
  FlockColorId,
  GlazeId,
  LavaFlavorId,
  LookDevParams,
  MakeStep,
  PackageStyleId,
  PigmentId,
  PipingNozzleId,
  SaleValuation,
  SavedSquishyRecipe,
  ShapeId,
  ShopProgress,
  SkinId,
  ToppingId,
  WaxSubMode,
} from '../types/squishy';
import { setupStudioEnvironment, type StudioEnvironmentRig } from '../scene/StudioEnvironment';
import { ContactShadowRig } from '../scene/ContactShadow';
import { SurfaceStateMap } from '../materials/SurfaceStateMap';
import {
  createSquishyMaterialRig,
  loadSquishyTextures,
  type SquishyMaterialRig,
  type SquishyTexturePack,
} from '../materials/SquishyMaterials';
import { SoftBodySquishy, type ActivePoke } from '../physics/SoftBodySquishy';
import { TabletopPhysics } from '../physics/TabletopPhysics';
import { LavaOozeSystem } from '../physics/LavaOozeSystem';
import {
  createCharmMesh,
  createCreamNozzleMesh,
  createDipBowlProp,
  createHairdryerProp,
  createHangingToolRack,
  createLavaInjectorProp,
  createPackagingRigProp,
  createPourCupProp,
  createPowderPuffProp,
  createSiliconeMoldProp,
  createSprinkleMesh,
  createStirStickProp,
  createToppingMesh,
  type DipBowlProp,
  type HairdryerProp,
  type HangingRackProp,
  type LavaInjectorProp,
  type PackagingRigProp,
  type PourCupProp,
  type PowderPuffProp,
  type SiliconeMoldProp,
  type StirStickProp,
  type ToppingKind,
} from '../assets/ProceduralModels';
import { DrizzleManager } from '../assets/DrizzleBuilder';
import { AsmrAudioEngine, type MaterialAudioKind } from '../audio/AsmrAudioEngine';
import { ModelLibrary, type ModelAssetKey } from '../assets/ModelLibrary';
import {
  computeShopRank,
  createInitialShopProgress,
  evaluateSquishySale,
  getActiveCustomerOrder,
} from '../shop/ShopSystem';

interface InternalCharmItem {
  id: FillingId;
  glbKey?: ModelAssetKey;
  mesh: THREE.Group;
  restPos: THREE.Vector3;
  topVert: number;
  bottomVert: number;
  baseRot: THREE.Euler;
  spawnAnim: number;
}

interface AttachedToppingItem {
  mesh: THREE.Object3D;
  restPos: THREE.Vector3;
  restDir: THREE.Vector3;
  boundVert: number;
  baseQuat: THREE.Quaternion;
  radius: number;
  kind: 'berry' | 'sprinkle';
  toppingKind?: ToppingKind;
  isProceduralCream?: boolean;
  detached: boolean;
  spawnAnim: number;
}

export interface WorkshopSnapshot {
  tab: AppTab;
  makeStep: MakeStep;
  shapeId: ShapeId;
  skinId: SkinId;
  pigmentId: PigmentId;
  finishRoute: FinishRoute;
  finishLocked: boolean;
  decorCounts: Record<DecorToolId, number>;
  waxSubMode: WaxSubMode;
  glazeId: GlazeId;
  glaze2Id: GlazeId | null;
  canDipLayer2: boolean;
  flockColorId: FlockColorId;
  lavaFlavor: LavaFlavorId;
  lavaPercent: number;
  fillCategory: FillingCategory;
  decorated: boolean;
  activeDecorTool: DecorToolId;
  activeToppingId: ToppingId;
  activeNozzleId: PipingNozzleId;
  activeCreamColorId: CreamColorId;
  sauceColor: string;
  sprinkleColor: string;
  fillingCounts: Record<FillingId, number>;
  pourPercent: number;
  mixPercent: number;
  demoldPercent: number;
  coatPercent: number;
  coat2Percent: number;
  dryPercent: number;
  flockPercent: number;
  crackPercent: number;
  packageStyle: PackageStyleId;
  packSealPercent: number;
  justSoldCoins: number | null;
  shop: ShopProgress;
  activeOrder: CustomerOrder;
  saleValuation: SaleValuation;
  muted: boolean;
  lookDevOpen: boolean;
  shelf: SavedSquishyRecipe[];
}

const SHELF_STORAGE_KEY = 'nienie_rosa_shelf_v3';
const SHOP_STORAGE_KEY = 'nienie_rosa_shop_v1';

function getToppingGlbKey(kind: ToppingKind): ModelAssetKey {
  if (kind === 'cream') return 'topping_cream';
  const preset = TOPPING_PRESETS.find((t) => t.id === kind);
  return (preset?.glbKey ?? `topping_${kind}`) as ModelAssetKey;
}

/**
 * Core 3D Handmade Squishy Workshop & Boutique Shop Application (v4.0):
 * - Authentic 7-step hands-on crafting + Viscous Flowing Lava Rice Cake (`LavaOozeSystem`)
 * - 5 Sculptural 3D Piping Nozzles × 6 Pastel Cream Colors (`createCreamNozzleMesh`)
 * - 3D Interactive Pack & Sell Boutique Stage (`opp_zip` bag / `gift_box` / `blind_bag`)
 *   with swipe-to-seal, bag-squish crinkle ASMR, Customer Wish Orders & persistent Coins/Shop Rank!
 */
export class SquishyWorkshopApp {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly clock = new THREE.Clock();

  private readonly envRig: StudioEnvironmentRig;
  private readonly contactShadow: ContactShadowRig;
  private readonly textures: SquishyTexturePack;
  private readonly surfaceState: SurfaceStateMap;
  private readonly materialRig: SquishyMaterialRig;
  private readonly softBody: SoftBodySquishy;
  private readonly tabletopPhysics: TabletopPhysics;
  private readonly lavaSystem: LavaOozeSystem;
  private readonly drizzleManager: DrizzleManager;
  private readonly modelLibrary = new ModelLibrary();
  public readonly audio = new AsmrAudioEngine();

  private refractRT: THREE.WebGLRenderTarget;
  private readonly drawingBufSize = new THREE.Vector2();

  private readonly fingerHalo: THREE.Mesh;
  private readonly secondHalo: THREE.Mesh;
  private fingerHaloAlpha = 0;

  private readonly squishyRig = new THREE.Group();
  private readonly coreMesh: THREE.Mesh;
  private readonly shellMesh: THREE.Mesh;
  private readonly charmsGroup = new THREE.Group();
  private readonly toppingsGroup = new THREE.Group();
  private shadowDirty = true;
  private readonly lastShadowTransform = new THREE.Matrix4();
  private economyMode = false;

  // Studio craft & packaging stage props
  private readonly siliconeMold: SiliconeMoldProp;
  private readonly pourCup: PourCupProp;
  private readonly stirStick: StirStickProp;
  private readonly powderPuff: PowderPuffProp;
  private readonly lavaInjector: LavaInjectorProp;
  private readonly packagingRig: PackagingRigProp;
  private readonly dipBowl: DipBowlProp;
  private readonly hairdryer: HairdryerProp;
  private readonly hangingRack: HangingRackProp;
  private readonly activeToolCursor = new THREE.Group();
  private readonly activeToolMeshes = new Map<DecorToolId, THREE.Object3D>();

  // State
  private tab: AppTab = 'make';
  private makeStep: MakeStep = 'mold';
  private shapeId: ShapeId = 'rice_cake';
  private skinId: SkinId = 'water_jelly';
  private pigmentId: PigmentId = 'ice_blue';
  private finishRoute: FinishRoute = 'wax';
  // The initial wax preview is a suggestion. Explicit selection or the first
  // applied material commits the route, including when revisiting this step.
  private finishChosen = false;

  private get finishLocked(): boolean {
    return this.finishChosen || this.surfaceState.averageCoat > 0 || this.surfaceState.averageFlock > 0;
  }

  private waxSubMode: WaxSubMode = 'dip';
  private glazeId: GlazeId = 'pink_sugar';
  private glaze2Id: GlazeId | null = null;
  private flockColorId: FlockColorId = 'peach_fuzz';
  private lavaFlavor: LavaFlavorId = 'none';
  private lavaLevel = 0;
  private fillCategory: FillingCategory = 'pets';
  private activeDecorTool: DecorToolId = 'piping_bag';
  private activeToppingId: ToppingId = 'bow';
  private activeNozzleId: PipingNozzleId = 'star';
  private sauceColor = SAUCE_COLORS[0].swatch;
  private sprinkleColor = SPRINKLE_COLORS[0].swatch;
  private activeCreamColorId: CreamColorId = 'milk_white';
  private packageStyle: PackageStyleId = 'opp_zip';
  private packSealProgress = 0;
  private justSoldCoins: number | null = null;
  private shop: ShopProgress = createInitialShopProgress();
  public lookDev: LookDevParams = { ...DEFAULT_LOOKDEV };

  // Hands-on crafting progress states [0..1]
  private pourProgress = 0;
  private mixProgress = 0.0;
  private demoldProgress = 0.0;
  private demoldPopped = false;
  private isStirring = false;
  private stirPhase = 0;
  private stirStickTarget = new THREE.Vector3(0.62, 0.78, 0.16);
  private puffTarget = new THREE.Vector3(0.66, 0.92, 0.14);
  private isPattingFlock = false;
  private injectorPlunge = 0;
  private lastPipedPos: THREE.Vector3 | null = null;

  private charms: InternalCharmItem[] = [];
  private toppings: AttachedToppingItem[] = [];
  private shelf: SavedSquishyRecipe[] = [];

  // Camera & orbit state
  private camYaw = 0.08;
  private camPitch = 0.46;
  private camDist = 5.35;
  private shapeFit = 1;
  private stretchMargin = 0;
  private targetCamYaw = 0.08;
  private targetCamPitch = 0.46;
  private targetCamDist = 4.35;
  private camLookTarget = new THREE.Vector3(0, 0.44, 0);
  private targetCamLook = new THREE.Vector3(0, 0.44, 0);

  private rigPosY = 0;
  private rigFlipX = 0;
  private targetRigFlipX = 0;
  private dipSubmerge = -1.15;

  // Pointer & active gesture interaction
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNDC = new THREE.Vector2();
  private pointerDown = false;
  private pointerDownTime = 0;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerMovedDist = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private frameCounter = 0;
  private isOrbitDragging = false;
  private activePoke: ActivePoke | null = null;
  private gesture: TouchGesture | null = null;
  private afterPinch = false;
  private cancelInput?: () => void;
  private stretchStartLocal = new THREE.Vector3();
  private stretchAnchorWorld = new THREE.Vector3();
  private stretchPlane = new THREE.Plane();
  private lastDecorStampTime = 0;
  private lastDipAudioTime = 0;

  private canvasUI: WeChatCanvasUI | null = null;
  private lookDevOpen = false;
  private onLookDevToggle?: (open: boolean) => void;
  private onLookDevRefresh?: () => void;
  private viewW = 430;
  private viewH = 880;
  private rafId = 0;
  private elapsed = 0;
  private onStateChange?: (snap: WorkshopSnapshot) => void;
  private lastUiEmit = 0;

  private readonly tmpV1 = new THREE.Vector3();
  private readonly tmpV2 = new THREE.Vector3();
  private readonly tmpV3 = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  constructor(canvas: HTMLCanvasElement, onStateChange?: (snap: WorkshopSnapshot) => void) {
    this.canvas = canvas;
    this.onStateChange = onStateChange;

    const metrics = getViewportMetrics();
    this.viewW = metrics.width;
    this.viewH = metrics.height;
    const isWx = isWeChatRuntime();

    let explicitContext: WebGL2RenderingContext | WebGLRenderingContext | undefined;
    if (isWx) {
      explicitContext =
        (canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, stencil: false }) as WebGL2RenderingContext | null) ??
        (canvas.getContext('webgl', { antialias: true, alpha: false, depth: true, stencil: false }) as WebGLRenderingContext | null) ??
        undefined;
    }

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      context: explicitContext,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: !isWx,
    });
    this.renderer.setPixelRatio(metrics.dpr);
    this.renderer.setSize(this.viewW, this.viewH, !isWx);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = this.lookDev.exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera = new THREE.PerspectiveCamera(34, this.viewW / Math.max(1, this.viewH), 0.1, 40);

    this.envRig = setupStudioEnvironment(this.renderer, this.scene);
    this.contactShadow = new ContactShadowRig();
    this.scene.add(this.contactShadow.group);

    this.refractRT = new THREE.WebGLRenderTarget(
      ...refractionSize(this.viewW, this.viewH, metrics.dpr),
      {
        type: THREE.UnsignedByteType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        generateMipmaps: false,
        depthBuffer: true,
        stencilBuffer: false,
      },
    );
    this.refractRT.texture.colorSpace = THREE.NoColorSpace;

    const haloGeo = new THREE.RingGeometry(0.12, 0.21, 32);
    haloGeo.rotateX(-Math.PI / 2);
    this.fingerHalo = new THREE.Mesh(
      haloGeo,
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.fingerHalo.renderOrder = 6;
    this.fingerHalo.visible = false;
    this.secondHalo = this.fingerHalo.clone();
    this.scene.add(this.fingerHalo, this.secondHalo);

    this.textures = loadSquishyTextures();
    this.surfaceState = new SurfaceStateMap();

    const initShape = this.getShapePreset();
    const initSkin = this.getSkinPreset();
    const initPigment = this.getPigmentPreset();
    const initFlock = this.getFlockPreset();
    const initGlaze = this.getGlazePreset();
    const initGlaze2 = this.getGlazeById('lemon_glaze');

    this.materialRig = createSquishyMaterialRig(
      this.surfaceState,
      this.textures,
      initSkin,
      initPigment,
      initFlock,
      initGlaze,
      initGlaze2,
      this.lookDev,
    );
    this.softBody = new SoftBodySquishy(initShape, initSkin);
    this.tabletopPhysics = new TabletopPhysics(initGlaze.dryColor, initGlaze.innerRimColor);
    this.tabletopPhysics.setLayer2ShardColor(initGlaze2.dryColor);
    this.lavaSystem = new LavaOozeSystem();
    this.drizzleManager = new DrizzleManager();

    this.charmsGroup.renderOrder = 1;
    this.shellMesh = new THREE.Mesh(this.softBody.shellGeometry, this.materialRig.shellMaterial);
    this.shellMesh.renderOrder = 2;
    this.coreMesh = new THREE.Mesh(this.softBody.coreGeometry, this.materialRig.coreMaterial);
    this.coreMesh.renderOrder = 3;
    this.coreMesh.receiveShadow = true;
    this.shellMesh.receiveShadow = true;

    this.squishyRig.add(this.charmsGroup);
    this.squishyRig.add(this.shellMesh);
    this.squishyRig.add(this.coreMesh);
    this.squishyRig.add(this.toppingsGroup);
    this.squishyRig.add(this.drizzleManager.group);
    this.scene.add(this.squishyRig);
    this.scene.add(this.tabletopPhysics.group);
    this.scene.add(this.lavaSystem.group);

    void this.modelLibrary.preloadAvailable().then((count) => {
      if (count > 0) {
        this.upgradeSceneWithLoadedModels();
      }
    });

    // Studio Craft & Packaging Stage Props
    this.siliconeMold = createSiliconeMoldProp(initShape.halfExtents);
    this.siliconeMold.group.visible = true;
    this.scene.add(this.siliconeMold.group);

    this.pourCup = createPourCupProp();
    this.pourCup.group.position.set(0.36, 1.48, 0.05);
    this.pourCup.group.visible = true;
    this.scene.add(this.pourCup.group);

    this.stirStick = createStirStickProp();
    this.stirStick.setPigmentColor(initPigment.swirlColor);
    this.stirStick.group.position.copy(this.stirStickTarget);
    this.stirStick.group.visible = false;
    this.scene.add(this.stirStick.group);

    this.powderPuff = createPowderPuffProp();
    this.powderPuff.setFlockColor(initFlock.color);
    this.powderPuff.group.position.copy(this.puffTarget);
    this.powderPuff.group.visible = false;
    this.scene.add(this.powderPuff.group);

    this.lavaInjector = createLavaInjectorProp();
    this.lavaInjector.group.position.set(0.42, 0.92, 0.06);
    this.lavaInjector.group.visible = false;
    this.scene.add(this.lavaInjector.group);

    this.packagingRig = createPackagingRigProp(initShape.halfExtents);
    this.packagingRig.group.visible = false;
    this.scene.add(this.packagingRig.group);

    this.dipBowl = createDipBowlProp();
    this.dipBowl.setColor(initGlaze.wetColor);
    this.dipBowl.group.position.set(0, -1.8, 0);
    this.dipBowl.group.visible = false;
    this.scene.add(this.dipBowl.group);

    this.hairdryer = createHairdryerProp();
    this.hairdryer.group.position.set(1.25, 1.2, 0.3);
    this.hairdryer.group.rotation.set(0.1, -0.35, 0.42);
    this.hairdryer.group.visible = false;
    this.scene.add(this.hairdryer.group);

    this.hangingRack = createHangingToolRack();
    this.hangingRack.group.visible = false;
    this.scene.add(this.hangingRack.group);

    this.activeToolCursor.visible = false;
    this.hangingRack.toolNodes.forEach((node, id) => {
      const clone = node.clone();
      clone.position.set(0, 0.34, 0);
      clone.scale.setScalar(1.35);
      clone.visible = false;
      this.activeToolCursor.add(clone);
      this.activeToolMeshes.set(id, clone);
    });
    this.scene.add(this.activeToolCursor);

    this.loadShelf();
    this.loadShopProgress();
    this.updateCameraFramingForState();

    this.bindEvents();
    this.emitSnapshot(true);
    this.animate();
  }

  public attachCanvasUI(ui: WeChatCanvasUI): void {
    this.canvasUI = ui;
    ui.render(this.getSnapshot(), true);
  }

  public bindLookDevHooks(onToggle: (open: boolean) => void, onRefresh: () => void): void {
    this.onLookDevToggle = onToggle;
    this.onLookDevRefresh = onRefresh;
  }

  public syncLookDevParams(): void {
    this.renderer.toneMappingExposure = this.lookDev.exposure;
    this.materialRig.applyLookDev(this.lookDev);
    this.softBody.stiffness = this.lookDev.stiffness;
    this.softBody.damping = this.lookDev.damping;
    this.softBody.plasticity = this.lookDev.plasticity;
    this.softBody.reboundRate = this.lookDev.reboundRate;
    this.softBody.shellYieldStrength = this.lookDev.shellYieldStrength;
    this.audio.setMasterVolume(this.lookDev.asmrMasterGain);
    this.audio.crackDensity = this.lookDev.crackDensity;
  }

  private getShapePreset() {
    return SHAPE_PRESETS.find((s) => s.id === this.shapeId) ?? SHAPE_PRESETS[0];
  }

  private getSkinPreset() {
    return SKIN_PRESETS.find((s) => s.id === this.skinId) ?? SKIN_PRESETS[0];
  }

  private getPigmentPreset() {
    return PIGMENT_PRESETS.find((p) => p.id === this.pigmentId) ?? PIGMENT_PRESETS[0];
  }

  private getFlockPreset() {
    return FLOCK_PRESETS.find((f) => f.id === this.flockColorId) ?? FLOCK_PRESETS[0];
  }

  private getCreamColorPreset() {
    return CREAM_COLORS.find((c) => c.id === this.activeCreamColorId) ?? CREAM_COLORS[0];
  }

  private getLavaPreset() {
    if (this.lavaFlavor === 'none') return null;
    return LAVA_PRESETS.find((l) => l.id === this.lavaFlavor) ?? null;
  }

  private getGlazeById(id: GlazeId) {
    return GLAZE_PRESETS.find((g) => g.id === id) ?? GLAZE_PRESETS[0];
  }

  private getGlazePreset() {
    return this.getGlazeById(this.glazeId);
  }

  private getEffectiveAudioKind(): MaterialAudioKind {
    if (this.finishRoute === 'flock' && this.surfaceState.averageFlock > 0) return 'mochi';
    return this.getSkinPreset().audioKind;
  }

  private isDipped(): boolean {
    return (this.glaze2Id ? this.surfaceState.averageCoat2 : this.surfaceState.averageCoat) >= .995;
  }

  private canDipLayer2Now(): boolean {
    // Entering dry mode already requires a full dip. Shelf recipes, including
    // the trial sample, may store the finished first coat at 96–98% coverage.
    return this.finishRoute === 'wax' && !this.glaze2Id && this.waxSubMode === 'dry' &&
      this.surfaceState.averageCoat > 0 && this.surfaceState.averageDryness >= .995;
  }

  private upgradeSceneWithLoadedModels(): void {
    for (const c of this.charms) {
      const key = c.glbKey ?? (`charm_${c.id}` as ModelAssetKey);
      const glb = this.modelLibrary.instantiate(key);
      if (!glb) continue;
      glb.position.copy(c.mesh.position);
      glb.rotation.copy(c.mesh.rotation);
      glb.scale.copy(c.mesh.scale);
      this.charmsGroup.remove(c.mesh);
      this.charmsGroup.add(glb);
      c.mesh = glb;
    }

    for (const t of this.toppings) {
      // Preserve our bespoke 5-nozzle sculptural cream meshes!
      if (t.detached || !t.toppingKind || t.isProceduralCream) continue;
      const key = getToppingGlbKey(t.toppingKind);
      const glb = this.modelLibrary.instantiate(key);
      if (!glb) continue;
      glb.position.copy(t.mesh.position);
      glb.quaternion.copy(t.mesh.quaternion);
      glb.scale.copy(t.mesh.scale);
      this.toppingsGroup.remove(t.mesh);
      this.attachDecoration(glb);
      t.mesh = glb;
    }

    const dryerGlb = this.modelLibrary.instantiate('tool_hairdryer');
    if (dryerGlb) {
      for (const child of [...this.hairdryer.group.children]) {
        if (child !== this.hairdryer.airflowGroup) {
          this.hairdryer.group.remove(child);
        }
      }
      this.hairdryer.group.add(dryerGlb);
      this.hairdryer.airflowGroup.position.set(-0.36, 0.16, 0);
    }

    const toolMap: Array<[DecorToolId, ModelAssetKey, number]> = [
      ['piping_bag', 'tool_piping_bag', 0.78],
      ['sauce_bottle', 'tool_sauce_bottle', Math.PI],
      ['tweezers', 'tool_tweezers', 0],
      ['sprinkle_shaker', 'tool_sprinkle_shaker', Math.PI],
    ];
    for (const [toolId, key, rotZ] of toolMap) {
      const rackNode = this.hangingRack.toolNodes.get(toolId);
      const rackGlb = this.modelLibrary.instantiate(key);
      if (rackNode && rackGlb) {
        rackGlb.rotation.z = rotZ;
        rackNode.clear();
        rackNode.add(rackGlb);
      }
      const cursorOld = this.activeToolMeshes.get(toolId);
      const cursorGlb = this.modelLibrary.instantiate(key);
      if (cursorOld && cursorGlb) {
        cursorGlb.rotation.z = rotZ;
        cursorGlb.position.copy(cursorOld.position);
        cursorGlb.scale.copy(cursorOld.scale);
        cursorGlb.visible = cursorOld.visible;
        this.activeToolCursor.remove(cursorOld);
        this.activeToolCursor.add(cursorGlb);
        this.activeToolMeshes.set(toolId, cursorGlb);
      }
    }
  }

  // ============================================================
  // PUBLIC WORKSHOP & SHOP ACTIONS
  // ============================================================

  public setTab(tab: AppTab): void {
    this.cancelInput?.();
    this.audio.unlock();
    if (tab === this.tab) return;
    if (tab === 'make' && this.justSoldCoins !== null) {
      this.resetAll();
      return;
    }
    this.tab = tab;
    this.audio.stopAllLoops();
    if (tab === 'pack') {
      this.packagingRig.fitShape(this.softBody.meshData.halfExtents);
      this.packagingRig.setStyle(this.packageStyle);
      this.packagingRig.setSealProgress(this.packSealProgress);
    }
    this.updateCameraFramingForState();
    this.emitSnapshot(true);
  }

  public setMakeStep(step: MakeStep): void {
    this.cancelInput?.();
    this.audio.unlock();
    if (this.tab === 'make' && this.makeStep === step) return;
    if (this.canvasUI) {
      const from = MAKE_STEPS.findIndex(s => s.id === this.makeStep);
      const to = MAKE_STEPS.findIndex(s => s.id === step);
      if (to > from && (to !== from + 1 || !makeGuide(this.getSnapshot()).next)) return;
    }
    this.tab = 'make';
    this.makeStep = step;
    if (step !== 'squeeze') this.targetRigFlipX = 0;
    this.audio.stopAllLoops();
    this.isStirring = false;
    this.isPattingFlock = false;

    // Later steps already hide the mold. Keep the actual peel progress for a return visit.
    if (step === 'finish' && this.finishRoute === 'wax' && this.waxSubMode === 'dip') {
      this.dipSubmerge = -0.95;
    }

    this.updateCameraFramingForState();
    this.emitSnapshot(true);
  }

  public stepMakeBy(delta: number): void {
    const idx = MAKE_STEPS.findIndex((s) => s.id === this.makeStep);
    const next = Math.max(0, Math.min(MAKE_STEPS.length - 1, idx + delta));
    this.setMakeStep(MAKE_STEPS[next].id);
  }

  public hasDecorations(): boolean {
    return this.toppings.length > 0 || this.drizzleManager.strokes.length > 0;
  }

  public setShape(shapeId: ShapeId): void {
    this.audio.unlock();
    if (shapeId === this.shapeId || this.pourProgress > 0) return;
    this.shapeId = shapeId;
    const preset = this.getShapePreset();
    this.softBody.rebuildShape(preset);
    this.coreMesh.geometry = this.softBody.coreGeometry;
    this.shellMesh.geometry = this.softBody.shellGeometry;
    this.siliconeMold.fitShape(preset.halfExtents);
    this.updateCameraFramingForState();
    this.packagingRig.fitShape(preset.halfExtents);
    if (this.makeStep === 'mold') {
      this.surfaceState.reset();
      this.finishChosen = false;
      this.finishRoute = 'wax';
      this.tabletopPhysics.clear();
      this.glaze2Id = null;
      this.dipBowl.setColor(this.getGlazePreset().wetColor);
      this.softBody.brittleness = this.getGlazePreset().brittleness;
      this.waxSubMode = 'dip';
      this.mixProgress = 0;
      this.pourProgress = 0;
      this.demoldProgress = 0;
      this.demoldPopped = false;
    }
    this.softBody.applyGlobalBounce(0.55);
    this.refitCharmsInsideShape();
    this.clearDecorationsOnly();
    this.lavaSystem.configure(this.getLavaPreset(), this.lavaLevel);
    this.audio.playCharmPlop(0);
    this.emitSnapshot(true);
  }

  public setSkin(skinId: SkinId): void {
    if (this.mixProgress >= .995 || skinId === this.skinId) return;
    this.audio.unlock();
    this.skinId = skinId;
    const preset = this.getSkinPreset();
    this.materialRig.applySkin(preset);
    this.softBody.applySkinPhysics(preset);
    this.lookDev.transmission = preset.transmission;
    this.lookDev.ior = preset.ior;
    this.lookDev.thickness = preset.thickness;
    this.lookDev.stiffness = preset.stiffness;
    this.lookDev.damping = preset.damping;
    this.lookDev.plasticity = preset.plasticity;
    this.lookDev.reboundRate = preset.reboundRate;
    this.onLookDevRefresh?.();

    const [, hy] = this.softBody.meshData.halfExtents;
    if (preset.id === 'slow_butter') {
      this.softBody.applyTapImpulse(new THREE.Vector3(0, hy * 2, 0), new THREE.Vector3(0, -1, 0), 3.4, 0.56);
    } else if (preset.id === 'water_jelly') {
      this.softBody.applyGlobalBounce(0.95, 0.25, -0.15);
    } else {
      this.softBody.applyGlobalBounce(0.55, 0.12, 0);
    }
    this.audio.playSquishPress(0, preset.audioKind);
    this.emitSnapshot(true);
  }

  public setPigment(pigmentId: PigmentId): void {
    if (this.mixProgress >= .995 || pigmentId === this.pigmentId) return;
    this.audio.unlock();
    this.pigmentId = pigmentId;
    const preset = this.getPigmentPreset();
    this.materialRig.applyPigment(preset);
    this.stirStick.setPigmentColor(preset.swirlColor);
    const dir = new THREE.Vector3((Math.random() - 0.5) * 0.6, 1.0, (Math.random() - 0.5) * 0.4).normalize();
    this.surfaceState.applySwirl(dir, 0.55, 0.36, this.stirPhase);
    this.surfaceState.commitIfDirty();
    this.audio.playCharmPlop(0);
    this.emitSnapshot(true);
  }

  /** Inject rich viscous molten lava filling (cheese / salted egg / matcha / berry / dark choco)! */
  public injectLava(flavor: Exclude<LavaFlavorId, 'none'>): void {
    this.audio.unlock();
    const preset = LAVA_PRESETS.find((l) => l.id === flavor);
    if (!preset) return;

    if (this.lavaLevel > 0 && (this.lavaFlavor !== flavor || this.lavaLevel >= 1)) return;
    if (this.lavaFlavor !== flavor) {
      this.lavaFlavor = flavor;
      this.lavaLevel = 0.45;
    } else {
      this.lavaLevel = Math.min(1.0, this.lavaLevel + 0.30);
    }
    this.softBody.resetDeformation();
    this.lavaSystem.configure(preset, this.lavaLevel);
    this.lavaInjector.setFlavorColor(preset.color);
    this.injectorPlunge = 1.0;

    // Gentle juicy swelling bounce as molten filling injects inside!
    const [, hy] = this.softBody.meshData.halfExtents;
    this.softBody.applyTapImpulse(new THREE.Vector3(0, hy * 2, 0), new THREE.Vector3(0, -1, 0), 2.2, 0.42);
    this.softBody.applyGlobalBounce(-0.35);
    this.audio.playLavaOoze(0);
    this.emitSnapshot(true);
  }

  /** Roll back only the committed choice shown beside the current step. */
  public undoChoice(): void {
    if (this.tab !== 'make') return;
    const surface = this.surfaceState;
    switch (this.makeStep) {
      case 'mold':
        this.pourProgress = 0;
        break;
      case 'mix':
        this.mixProgress = 0;
        break;
      case 'fill':
        if (this.fillCategory !== 'lava' || !this.lavaLevel) return;
        this.lavaFlavor = 'none';
        this.lavaLevel = this.injectorPlunge = 0;
        this.lavaSystem.configure(null, 0);
        this.softBody.resetDeformation();
        break;
      case 'finish': {
        if (!this.finishLocked) return;
        if (this.glaze2Id) {
          surface.removeSecondCoat();
          this.glaze2Id = null;
          this.waxSubMode = 'dry';
        } else {
          if (this.finishRoute === 'wax') surface.clearWaxCoats();
          if (this.finishRoute === 'flock') surface.fillFlocked(0);
          this.finishRoute = 'wax';
          this.waxSubMode = 'dip';
          this.finishChosen = false;
        }
        this.dipSubmerge = -.95;
        this.isPattingFlock = false;
        const glaze = this.getGlazePreset();
        this.dipBowl.setColor(glaze.wetColor);
        this.softBody.brittleness = glaze.brittleness;
        this.updateCameraFramingForState();
        break;
      }
      default: return;
    }
    this.audio.stopAllLoops();
    this.emitSnapshot(true);
  }

  public setFinishRoute(route: FinishRoute): void {
    if (this.finishLocked) return;
    this.audio.unlock();
    this.audio.stopAllLoops();
    this.finishChosen = true;
    this.finishRoute = route;
    if (route === 'wax') {
      this.waxSubMode = 'dip';
      this.dipSubmerge = -.95;
      const glaze = this.getGlazePreset();
      this.dipBowl.setColor(glaze.wetColor);
      this.softBody.brittleness = glaze.brittleness;
    }
    this.updateCameraFramingForState();
    this.emitSnapshot(true);
  }

  private startDrying(): void {
    this.audio.stopAllLoops();
    this.waxSubMode = 'dry';
    this.updateCameraFramingForState();
    this.emitSnapshot(true);
  }

  public setGlaze(glazeId: GlazeId): void {
    if (this.finishRoute !== 'wax' || glazeId === this.glazeId || glazeId === this.glaze2Id) return;
    const second = this.canDipLayer2Now();
    if (!second && (this.glaze2Id ? this.surfaceState.averageCoat2 : this.surfaceState.averageCoat) > 0) return;
    this.audio.unlock();
    const preset = this.getGlazeById(glazeId);

    if (this.glaze2Id || second) {
      if (second) this.surfaceState.beginSecondCoat();
      this.glaze2Id = glazeId;
      this.waxSubMode = 'dip';
      this.dipSubmerge = -0.95;
      this.materialRig.applyGlaze2(preset);
      this.dipBowl.setColor(preset.wetColor);
      this.tabletopPhysics.setLayer2ShardColor(preset.dryColor);
      this.softBody.brittleness = Math.max(this.getGlazePreset().brittleness, preset.brittleness);
      this.audio.playGlazeDip(0);
      this.updateCameraFramingForState();
      this.emitSnapshot(true);
      return;
    }

    this.glazeId = glazeId;
    this.glaze2Id = null;
    this.materialRig.applyGlaze(preset);
    this.dipBowl.setColor(preset.wetColor);
    this.tabletopPhysics.setShardColors(preset.dryColor, preset.innerRimColor);
    this.softBody.brittleness = preset.brittleness;
    this.audio.playGlazeDip(0);
    this.emitSnapshot(true);
  }

  public setFlockColor(flockId: FlockColorId): void {
    if (this.finishRoute !== 'flock' || this.surfaceState.averageFlock > 0) return;
    this.audio.unlock();
    this.flockColorId = flockId;
    const preset = this.getFlockPreset();
    this.materialRig.applyFlockColor(preset);
    this.powderPuff.setFlockColor(preset.color);
    this.audio.playPowderPat(0);
    this.emitSnapshot(true);
  }

  public addFilling(id: FillingId, silent = false, overrideGlbKey?: ModelAssetKey): void {
    if (!silent) this.audio.unlock();
    const preset = FILLING_PRESETS.find((f) => f.id === id);
    if (!preset) return;

    const [hx, hy, hz] = this.softBody.meshData.halfExtents;
    const margin = preset.radius + 0.08;
    const glbKey = overrideGlbKey ?? (`charm_${id}` as ModelAssetKey);
    const mesh = this.modelLibrary.instantiate(glbKey) ?? createCharmMesh(id);

    let bestPos = new THREE.Vector3();
    for (let attempt = 0; attempt < 18; attempt++) {
      const rx = (Math.random() * 2 - 1) * Math.max(0.08, hx - margin);
      const ry = hy * 0.48 + Math.random() * Math.max(0.06, hy * 1.05 - margin * 0.6);
      const rz = (Math.random() * 2 - 1) * Math.max(0.06, hz - margin);
      bestPos.set(rx, Math.max(preset.radius + 0.05, Math.min(hy * 2 - margin, ry)), rz);

      let clear = true;
      for (const existing of this.charms) {
        if (existing.restPos.distanceTo(bestPos) < preset.radius * 1.45) {
          clear = false;
          break;
        }
      }
      if (clear) break;
    }

    const baseRot = new THREE.Euler(
      (Math.random() - 0.5) * 0.38,
      (Math.random() - 0.5) * 0.9,
      (Math.random() - 0.5) * 0.35,
    );
    mesh.position.copy(bestPos);
    mesh.rotation.copy(baseRot);
    this.charmsGroup.add(mesh);

    this.charms.push({
      id,
      glbKey,
      mesh,
      restPos: bestPos.clone(),
      ...this.softBody.bindInterior(bestPos),
      baseRot,
      spawnAnim: silent ? 1 : 0,
    });

    if (!silent) {
      this.softBody.applyTapImpulse(
        new THREE.Vector3(bestPos.x, hy * 2, bestPos.z),
        new THREE.Vector3(0, -1, 0),
        1.5,
        0.35,
      );
      this.audio.playCharmPlop(bestPos.x / Math.max(0.5, hx));
      this.emitSnapshot(true);
    }
  }

  public setFillingCategory(cat: FillingCategory): void {
    this.audio.unlock();
    this.fillCategory = cat;
    this.emitSnapshot(true);
  }

  public setActiveTopping(id: ToppingId): void {
    this.audio.unlock();
    this.activeToppingId = id;
    this.emitSnapshot(true);
  }

  public setPipingNozzle(nozzleId: PipingNozzleId): void {
    this.audio.unlock();
    this.activeNozzleId = nozzleId;
    this.emitSnapshot(true);
  }

  public setCreamColor(colorId: CreamColorId): void {
    this.audio.unlock();
    this.activeCreamColorId = colorId;
    this.emitSnapshot(true);
  }

  public setDecorColor(tool: 'sauce_bottle' | 'sprinkle_shaker', swatch: string): void {
    if (tool === 'sauce_bottle') {
      this.sauceColor = swatch;
      this.drizzleManager.setSauceColor(swatch);
    } else {
      this.sprinkleColor = swatch;
    }
    this.emitSnapshot(true);
  }

  public setDecorTool(tool: DecorToolId): void {
    this.audio.unlock();
    this.activeDecorTool = tool;
    this.emitSnapshot(true);
  }

  public setPackageStyle(style: PackageStyleId): void {
    this.audio.unlock();
    if (style === this.packageStyle || this.justSoldCoins !== null) return;
    this.packageStyle = style;
    this.packSealProgress = 0;
    this.justSoldCoins = null;
    this.packagingRig.setStyle(style);
    this.packagingRig.setSealProgress(0);
    this.audio.playBagCrinkle(0);
    this.emitSnapshot(true);
  }

  public quickSealPackage(): void {
    this.audio.unlock();
    this.packSealProgress = 1.0;
    this.packagingRig.setSealProgress(1.0);
    this.softBody.applyGlobalBounce(0.45);
    this.audio.playBagCrinkle(0);
    this.emitSnapshot(true);
  }

  /** Complete boutique sale, award coins, update shop rank & deal next customer wish order! */
  public sellCurrentPackedSquishy(): SaleValuation {
    this.audio.unlock();
    const order = getActiveCustomerOrder(this.shop);
    const val = evaluateSquishySale(this.buildCraftSummary(), order);

    if (this.justSoldCoins !== null) return val;
    this.shop = {
      coins: this.shop.coins + val.totalCoins,
      soldCount: this.shop.soldCount + 1,
      totalEarned: this.shop.totalEarned + val.totalCoins,
      rankTitle: computeShopRank(this.shop.totalEarned + val.totalCoins),
      activeOrderIndex: (this.shop.activeOrderIndex + 1) % 8,
    };
    this.justSoldCoins = val.totalCoins;
    storageSet(SHOP_STORAGE_KEY, JSON.stringify(this.shop));

    this.audio.playCashRegister();
    this.softBody.applyGlobalBounce(0.75);
    this.emitSnapshot(true);
    return val;
  }

  /** Restore this recipe in place, including the original hand-placed details. */
  public replaySqueeze(): void {
    if (this.tab !== 'play' && !(this.tab === 'make' && this.makeStep === 'squeeze')) return;
    this.cancelInput?.();
    this.tabletopPhysics.clear();
    this.softBody.resetDeformation();
    this.surfaceState.repairCracks();
    this.lavaSystem.configure(this.getLavaPreset(), this.lavaLevel);
    for (const t of this.toppings) {
      if (!t.detached) continue;
      t.detached = false;
      if (t.kind === 'sprinkle') this.toppingsGroup.add(t.mesh);
      else this.attachDecoration(t.mesh);
    }
    this.drizzleManager.reattach(this.softBody);
    this.shadowDirty = true;
    this.audio.playCharmPlop(0);
    this.emitSnapshot(true);
  }

  public flipSquishy(): void {
    this.audio.unlock();
    this.targetRigFlipX = this.targetRigFlipX === 0 ? Math.PI : 0;
    this.softBody.applyGlobalBounce(0.6);
    this.audio.playCharmPlop(0);
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.muted);
    this.emitSnapshot(true);
  }

  public toggleLookDev(): void {
    this.lookDevOpen = !this.lookDevOpen;
    this.onLookDevToggle?.(this.lookDevOpen);
    this.emitSnapshot(true);
  }

  /**
   * Instant 1-click "Lava Crispy Rice Cake Showcase (爆浆脆皮年糕)":
   * - Chubby Crispy Rice Cake mold (`rice_cake`) + Crystal Jelly Core + 6 3D Blind-Box Charms
   * - 100% Molten Cheddar Cheese Lava (`cheese`) ready to GUSH out and pool on the tabletop!
   * - Double-Layer Contrast Crispy Shell (Toasted Golden Outer over Sakura Pink Inner!)
   * - 4 Different Sculpted Piping Nozzle Cream Flowers (`rose`, `star`, `petal`, `shell`) + DIY Resin Accessories!
   */
  public prepareQuickShowcaseSquishy(): void {
    this.resetAll(true);
    this.shapeId = 'rice_cake';
    this.skinId = 'water_jelly';
    this.pigmentId = 'butter_yellow';
    this.finishRoute = 'wax';
    this.makeStep = 'squeeze';
    this.waxSubMode = 'dry';
    this.glazeId = 'pink_sugar';
    this.glaze2Id = 'lemon_glaze';
    this.lavaFlavor = 'cheese';
    this.lavaLevel = 1.0;
    this.pourProgress = 1.0;
    this.mixProgress = 1.0;
    this.demoldProgress = 1.0;
    this.demoldPopped = true;

    const g1 = this.getGlazeById(this.glazeId);
    const g2 = this.getGlazeById(this.glaze2Id);
    const lavaPreset = LAVA_PRESETS.find((l) => l.id === 'cheese')!;

    this.softBody.rebuildShape(this.getShapePreset());
    this.coreMesh.geometry = this.softBody.coreGeometry;
    this.shellMesh.geometry = this.softBody.shellGeometry;
    this.siliconeMold.fitShape(this.getShapePreset().halfExtents);
    this.packagingRig.fitShape(this.getShapePreset().halfExtents);
    this.materialRig.applySkin(this.getSkinPreset());
    this.materialRig.applyPigment(this.getPigmentPreset());
    this.materialRig.applyGlaze(g1);
    this.materialRig.applyGlaze2(g2);
    this.softBody.applySkinPhysics(this.getSkinPreset());
    this.softBody.brittleness = Math.max(g1.brittleness, g2.brittleness);
    this.tabletopPhysics.setShardColors(g1.dryColor, g1.innerRimColor);
    this.tabletopPhysics.setLayer2ShardColor(g2.dryColor);
    this.lavaSystem.configure(lavaPreset, 1.0);

    const starters: FillingId[] = ['cheese_mochi', 'cat_paw', 'penguin', 'capybara', 'dango', 'boba_cup'];
    for (const f of starters) this.addFilling(f, true);

    this.surfaceState.fillSwirlPreset(0.55);
    this.surfaceState.fillDoubleCoatAndDried(0.98, 0.96, 0.96);

    const [hx, hy, hz] = this.softBody.meshData.halfExtents;
    const topY = hy * 2;

    // Multi-nozzle sculptural decoden cream showcase (Rose + Star + St. Honoré Petal + Shell!)
    this.placeCreamAtRest(new THREE.Vector3(-0.68, topY, -0.06), 'rose', '#ffc2db', true);
    this.placeCreamAtRest(new THREE.Vector3(-0.34, topY, 0.14), 'star', '#fffcf5', true);
    this.placeCreamAtRest(new THREE.Vector3(0.36, topY, -0.10), 'petal', '#bee2aa', true);
    this.placeCreamAtRest(new THREE.Vector3(0.68, topY, 0.08), 'shell', '#dbc9ff', true);

    // DIY Craft Resin Accessories (zero raw grocery fruits!)
    const topPlacements: { kind: ToppingKind; x: number; z: number }[] = [
      { kind: 'bow', x: 0.0, z: 0.06 },
      { kind: 'macaron', x: -0.44, z: -0.14 },
      { kind: 'cat_paw', x: 0.20, z: 0.14 },
      { kind: 'oreo', x: 0.62, z: -0.16 },
    ];
    for (const p of topPlacements) {
      this.placeToppingAtRest(new THREE.Vector3(p.x, topY, p.z), p.kind, true);
    }
    for (let i = 0; i < 28; i++) {
      const sx = (Math.random() * 2 - 1) * hx * 0.85;
      const sz = (Math.random() * 2 - 1) * hz * 0.75;
      this.placeSprinkleAtRest(new THREE.Vector3(sx, topY, sz), true);
    }

    this.emitSnapshot(true);
  }

  public resetAll(silent = false): void {
    this.cancelInput?.();
    if (!silent) this.audio.unlock();
    this.audio.stopAllLoops();
    this.surfaceState.reset();
    this.finishChosen = false;
    this.softBody.resetDeformation();
    this.tabletopPhysics.clear();
    this.lavaSystem.clear();
    this.drizzleManager.clear();

    for (const c of this.charms) this.charmsGroup.remove(c.mesh);
    this.charms = [];
    for (const t of this.toppings) this.toppingsGroup.remove(t.mesh);
    this.toppings = [];
    this.shadowDirty = true;

    this.glaze2Id = null;
    this.dipBowl.setColor(this.getGlazePreset().wetColor);
    this.softBody.brittleness = this.getGlazePreset().brittleness;
    this.lavaFlavor = 'none';
    this.lavaLevel = 0;
    this.lavaSystem.configure(null, 0);
    this.finishRoute = 'wax';
    this.waxSubMode = 'dip';
    this.fillCategory = 'pets';
    this.activeDecorTool = 'piping_bag';
    this.pourProgress = 0;
    this.mixProgress = 0.0;
    this.demoldProgress = 0.0;
    this.demoldPopped = false;
    this.packSealProgress = 0;
    this.justSoldCoins = null;
    this.isStirring = false;
    this.isPattingFlock = false;
    this.targetRigFlipX = 0;
    this.dipSubmerge = -1.1;
    this.siliconeMold.setPeelProgress(0);
    this.packagingRig.setSealProgress(0);

    if (!silent) {
      this.tab = 'make';
      this.makeStep = 'mold';
      this.updateCameraFramingForState();
      this.emitSnapshot(true);
    }
  }

  public saveCurrentToShelf(): void {
    this.audio.unlock();
    this.renderer.render(this.scene, this.camera);
    const thumb = this.captureThumbnail();

    const skinLabel = this.getSkinPreset().label;
    let finishTag = '裸胚';
    if (this.lavaFlavor !== 'none' && this.lavaLevel >= 0.2) {
      const lv = LAVA_PRESETS.find((l) => l.id === this.lavaFlavor)?.label ?? '爆浆';
      finishTag = `爆浆${lv}`;
    } else if (this.surfaceState.averageCoat2 > 0.25 && this.glaze2Id) {
      finishTag = `双层${this.getGlazeById(this.glaze2Id).label}`;
    } else if (this.surfaceState.averageCoat > 0.2) {
      finishTag = this.getGlazePreset().label;
    } else if (this.finishRoute === 'flock' && this.surfaceState.averageFlock > 0) {
      finishTag = this.getFlockPreset().label;
    }

    const recipe: SavedSquishyRecipe = {
      id: `sq_${Date.now()}`,
      name: `${finishTag} · ${skinLabel}`,
      createdAt: Date.now(),
      shapeId: this.shapeId,
      skinId: this.skinId,
      pigmentId: this.pigmentId,
      finishRoute: this.finishRoute,
      glazeId: this.glazeId,
      glaze2Id: this.glaze2Id,
      flockColorId: this.flockColorId,
      lavaFlavor: this.lavaFlavor,
      lavaLevel: Math.round(this.lavaLevel * 100),
      fillings: this.charms.map((c) => c.id),
      decorCount: this.toppings.filter((t) => t.kind === 'berry').length,
      coatCoverage: Math.round(this.surfaceState.averageCoat * 100),
      coat2Coverage: Math.round(this.surfaceState.averageCoat2 * 100),
      flockCoverage: Math.round(this.surfaceState.averageFlock * 100),
      dryness: Math.round(this.surfaceState.averageDryness * 100),
      crackProgress: Math.round(this.surfaceState.averageCrack * 100),
      thumbnailDataUrl: thumb,
    };

    this.shelf.unshift(recipe);
    if (this.shelf.length > 18) this.shelf.pop();
    storageSet(SHELF_STORAGE_KEY, JSON.stringify(this.shelf));
    this.audio.playCharmPlop(0);
    this.emitSnapshot(true);
  }

  public loadFromShelf(recipeId: string, targetTab: 'play' | 'pack' = 'play'): void {
    const rec = this.shelf.find((r) => r.id === recipeId);
    if (!rec) return;
    this.resetAll(true);
    this.shapeId = SHAPE_PRESETS.some((s) => s.id === rec.shapeId) ? rec.shapeId : 'rice_cake';
    this.skinId = SKIN_PRESETS.some((s) => s.id === rec.skinId) ? rec.skinId : 'water_jelly';
    this.pigmentId = rec.pigmentId ?? 'ice_blue';
    this.makeStep = 'squeeze';
    this.waxSubMode = rec.coatCoverage > 15 ? 'dry' : 'dip';
    this.finishRoute = rec.coatCoverage > 15 ? 'wax' : rec.finishRoute ?? 'wax';
    this.finishChosen = true;
    this.glazeId = rec.glazeId;
    this.glaze2Id = (rec.coat2Coverage ?? 0) > 15 && this.finishRoute === 'wax' ? rec.glaze2Id ?? null : null;
    this.flockColorId = rec.flockColorId ?? 'peach_fuzz';
    this.lavaFlavor = rec.lavaFlavor ?? 'none';
    this.lavaLevel = (rec.lavaLevel ?? 0) / 100;
    this.pourProgress = 1.0;
    this.mixProgress = 1.0;
    this.demoldProgress = 1.0;
    this.demoldPopped = true;

    this.softBody.rebuildShape(this.getShapePreset());
    this.coreMesh.geometry = this.softBody.coreGeometry;
    this.shellMesh.geometry = this.softBody.shellGeometry;
    this.siliconeMold.fitShape(this.getShapePreset().halfExtents);
    this.packagingRig.fitShape(this.getShapePreset().halfExtents);
    this.materialRig.applySkin(this.getSkinPreset());
    this.materialRig.applyPigment(this.getPigmentPreset());
    this.materialRig.applyFlockColor(this.getFlockPreset());
    this.materialRig.applyGlaze(this.getGlazePreset());
    this.softBody.brittleness = this.getGlazePreset().brittleness;
    if (this.glaze2Id) {
      const g2 = this.getGlazeById(this.glaze2Id);
      this.softBody.brittleness = Math.max(this.softBody.brittleness, g2.brittleness);
      this.materialRig.applyGlaze2(g2);
      this.tabletopPhysics.setLayer2ShardColor(g2.dryColor);
    }
    this.softBody.applySkinPhysics(this.getSkinPreset());
    this.tabletopPhysics.setShardColors(
      this.getGlazePreset().dryColor,
      this.getGlazePreset().innerRimColor,
    );
    this.lavaSystem.configure(this.getLavaPreset(), this.lavaLevel);
    for (const f of rec.fillings) this.addFilling(f, true);
    this.surfaceState.fillSwirlPreset(0.65);

    if ((rec.coat2Coverage ?? 0) > 15 && this.glaze2Id) {
      this.surfaceState.fillDoubleCoatAndDried(
        Math.max(0.9, rec.coatCoverage / 100),
        (rec.coat2Coverage ?? 90) / 100,
        Math.max(0.85, rec.dryness / 100),
      );
    } else if (rec.coatCoverage > 15) {
      this.surfaceState.fillCoatedAndDried(rec.coatCoverage / 100, Math.max(0.85, rec.dryness / 100));
    }
    if ((rec.flockCoverage ?? 0) > 0 && this.finishRoute === 'flock') {
      this.surfaceState.fillFlocked((rec.flockCoverage ?? 85) / 100);
    }

    this.setTab(targetTab);
  }

  // ============================================================
  // INTERNAL HELPERS
  // ============================================================

  private buildCraftSummary() {
    let creamCount = 0;
    let accessoryCount = 0;
    for (const t of this.toppings) {
      if (t.kind === 'sprinkle') continue;
      if (t.toppingKind === 'cream') creamCount++;
      else accessoryCount++;
    }
    return {
      shapeId: this.shapeId,
      skinId: this.skinId,
      swirlPercent: Math.round(this.mixProgress * 100),
      charmCount: this.charms.length,
      lavaFlavor: this.lavaFlavor,
      lavaLevel: Math.round(this.lavaLevel * 100),
      finishRoute: this.finishRoute,
      coatPercent: Math.round(this.surfaceState.averageCoat * 100),
      coat2Percent: Math.round(this.surfaceState.averageCoat2 * 100),
      flockPercent: Math.round(this.surfaceState.averageFlock * 100),
      creamCount,
      accessoryCount,
      packageStyle: this.packageStyle,
    };
  }

  private clearDecorationsOnly(): void {
    this.drizzleManager.clear();
    for (const t of this.toppings) this.toppingsGroup.remove(t.mesh);
    this.toppings = [];
    this.shadowDirty = true;
    this.tabletopPhysics.clear();
    this.lavaSystem.clear();
  }

  private refitCharmsInsideShape(): void {
    const [hx, hy, hz] = this.softBody.meshData.halfExtents;
    for (const c of this.charms) {
      c.restPos.x = Math.max(-hx * 0.72, Math.min(hx * 0.72, c.restPos.x));
      c.restPos.y = Math.max(0.14, Math.min(hy * 1.75, c.restPos.y));
      c.restPos.z = Math.max(-hz * 0.68, Math.min(hz * 0.68, c.restPos.z));
      Object.assign(c, this.softBody.bindInterior(c.restPos));
    }
  }

  private attachDecoration(model: THREE.Object3D): void {
    // Tiny sprinkles skip the shadow pass. A loaded GLB replaces the temporary
    // model through this same path, so the shadow follows the new silhouette.
    model.traverse(child => {
      if (child instanceof THREE.Mesh) child.castShadow = true;
    });
    this.toppingsGroup.add(model);
    this.shadowDirty = true;
  }

  private placeCreamAtRest(
    restPos: THREE.Vector3,
    nozzleId: PipingNozzleId,
    colorHex: string,
    silent = false,
  ): void {
    const { group, radius } = createCreamNozzleMesh(nozzleId, colorHex);
    const boundVert = this.softBody.findClosestVertex(restPos);
    const n = this.softBody.sampleNormalByVertex(boundVert, new THREE.Vector3());
    const [hx, hy, hz] = this.softBody.meshData.halfExtents;
    const restDir = new THREE.Vector3(restPos.x / hx, (restPos.y - hy) / hy, restPos.z / hz).normalize();

    const baseQuat = new THREE.Quaternion().setFromUnitVectors(this.upVec, n);
    const spinAng = nozzleId === 'ribbon' || nozzleId === 'shell' ? (Math.random() - 0.5) * 0.3 : Math.random() * Math.PI * 2;
    const spin = new THREE.Quaternion().setFromAxisAngle(n, spinAng);
    baseQuat.premultiply(spin);

    group.position.copy(restPos).addScaledVector(n, 0.015);
    group.quaternion.copy(baseQuat);
    this.attachDecoration(group);

    this.toppings.push({
      mesh: group,
      restPos: restPos.clone(),
      restDir,
      boundVert,
      baseQuat,
      radius: radius * 0.25, // Flush snugly onto crust surface!
      kind: 'berry',
      toppingKind: 'cream',
      isProceduralCream: true,
      detached: false,
      spawnAnim: silent ? 1 : 0,
    });

    if (!silent) {
      this.softBody.applyTapImpulse(restPos, n.clone().negate(), 1.15, 0.26);
      this.audio.playDrizzle(restPos.x / Math.max(0.5, hx));
    }
  }

  private placeToppingAtRest(restPos: THREE.Vector3, kind: ToppingKind, silent = false): void {
    if (kind === 'cream') {
      this.placeCreamAtRest(restPos, this.activeNozzleId, this.getCreamColorPreset().color, silent);
      return;
    }

    const fallback = createToppingMesh(kind, this.textures);
    const glbKey = getToppingGlbKey(kind);
    const group = this.modelLibrary.instantiate(glbKey) ?? fallback.group;
    const presetRadius = TOPPING_PRESETS.find((t) => t.id === kind)?.radius;
    const radius = presetRadius ?? fallback.radius;
    const boundVert = this.softBody.findClosestVertex(restPos);
    const n = this.softBody.sampleNormalByVertex(boundVert, new THREE.Vector3());
    const [hx, hy, hz] = this.softBody.meshData.halfExtents;
    const restDir = new THREE.Vector3(restPos.x / hx, (restPos.y - hy) / hy, restPos.z / hz).normalize();

    const baseQuat = new THREE.Quaternion().setFromUnitVectors(this.upVec, n);
    const spinAng =
      kind === 'bow' || kind === 'cat_paw' || kind === 'bear'
        ? (Math.random() - 0.5) * 0.35
        : Math.random() * Math.PI * 2;
    const spin = new THREE.Quaternion().setFromAxisAngle(n, spinAng);
    baseQuat.premultiply(spin);

    group.position.copy(restPos).addScaledVector(n, radius * 0.78);
    group.quaternion.copy(baseQuat);
    this.attachDecoration(group);

    this.toppings.push({
      mesh: group,
      restPos: restPos.clone(),
      restDir,
      boundVert,
      baseQuat,
      radius,
      kind: 'berry',
      toppingKind: kind,
      detached: false,
      spawnAnim: silent ? 1 : 0,
    });

    if (!silent) {
      this.softBody.applyTapImpulse(restPos, n.clone().negate(), 1.35, 0.28);
      this.audio.playCharmPlop(restPos.x / Math.max(0.5, hx));
    }
  }

  private placeSprinkleAtRest(restPos: THREE.Vector3, silent = false): void {
    const mesh = createSprinkleMesh(silent ? undefined : this.sprinkleColor);
    const boundVert = this.softBody.findClosestVertex(restPos);
    const n = this.softBody.sampleNormalByVertex(boundVert, new THREE.Vector3());
    const [hx, hy, hz] = this.softBody.meshData.halfExtents;
    const restDir = new THREE.Vector3(restPos.x / hx, (restPos.y - hy) / hy, restPos.z / hz).normalize();

    const baseQuat = new THREE.Quaternion().setFromUnitVectors(this.upVec, n);
    const tilt = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(Math.PI / 2 + (Math.random() - 0.5) * 0.4, Math.random() * Math.PI * 2, 0),
    );
    baseQuat.multiply(tilt);

    mesh.position.copy(restPos).addScaledVector(n, 0.018);
    mesh.quaternion.copy(baseQuat);
    this.toppingsGroup.add(mesh);

    this.toppings.push({
      mesh,
      restPos: restPos.clone(),
      restDir,
      boundVert,
      baseQuat,
      radius: 0.018,
      kind: 'sprinkle',
      detached: false,
      spawnAnim: silent ? 1 : 0,
    });
  }

  private updateCameraFramingForState(): void {
    // Taller moulds need clearance under the gesture cue and above the palette.
    const [, halfHeight, halfDepth] = this.softBody.meshData.halfExtents;
    const tall = this.canvasUI ? Math.max(0, halfHeight - .38) : 0;
    this.envRig.setPropsVisible(this.tab === 'play' ||
      (this.tab === 'make' && this.makeStep !== 'decorate' && this.makeStep !== 'finish'));
    if (this.tab === 'play' || (this.tab === 'make' && this.makeStep === 'squeeze')) {
      this.targetCamYaw = -.30;
      this.targetCamPitch = .67;
      this.targetCamDist = 4.43;
      this.targetCamLook.set(0, this.softBody.meshData.halfExtents[1], 0);
      return;
    }
    if (this.tab === 'pack') {
      this.targetCamYaw = 0.14;
      this.targetCamPitch = 0.42;
      this.targetCamDist = 5.2;
      this.targetCamLook.set(0, 0.52, 0);
      return;
    }

    switch (this.makeStep) {
      case 'mold':
        this.targetCamYaw = -.17;
        this.targetCamPitch = .69;
        this.targetCamDist = 5.35;
        this.targetCamLook.set(0, Math.max(.70, halfHeight + .28) + tall * .48, 0);
        break;
      case 'mix':
        this.targetCamYaw = -.16;
        this.targetCamPitch = .73;
        this.targetCamDist = 5.32;
        this.targetCamLook.set(0, .48 + tall, 0);
        break;
      case 'fill':
      case 'demold':
        this.targetCamYaw = -.16;
        this.targetCamPitch = .61;
        this.targetCamDist = 5.32;
        this.targetCamLook.set(0, .48 + tall, 0);
        break;
      case 'finish':
        if (this.finishRoute === 'wax' && this.waxSubMode === 'dip') {
          this.targetCamYaw = 0.08;
          this.targetCamPitch = 0.44;
          this.targetCamDist = this.canvasUI ? 5.55 + tall * 2.4 : 5.15;
          this.targetCamLook.set(0, this.canvasUI ? .66 + tall * .85 : .58, 0);
        } else if (this.finishRoute === 'wax' && this.waxSubMode === 'dry') {
          this.targetCamYaw = -0.14;
          this.targetCamPitch = 0.52;
          this.targetCamDist = 4.55;
          this.targetCamLook.set(0.12, 0.52, 0);
        } else {
          this.targetCamYaw = 0.10;
          this.targetCamPitch = 0.48;
          this.targetCamDist = 4.2;
          this.targetCamLook.set(0, 0.46, 0);
        }
        break;
      case 'decorate':
        this.targetCamYaw = -.12;
        this.targetCamPitch = .52;
        this.targetCamDist = 5.15;
        this.targetCamLook.set(0, this.canvasUI ? .43 - Math.max(0, halfDepth - .62) * .36 + tall * .44 : .60, 0);
        break;
    }
  }

  private raycastSquishy(clientX: number, clientY: number): THREE.Intersection | null {
    const rect =
      typeof this.canvas.getBoundingClientRect === 'function'
        ? this.canvas.getBoundingClientRect()
        : { left: 0, top: 0, width: this.viewW, height: this.viewH };
    const w = rect.width || this.viewW;
    const h = rect.height || this.viewH;
    this.pointerNDC.x = ((clientX - rect.left) / w) * 2 - 1;
    this.pointerNDC.y = -((clientY - rect.top) / h) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hits = this.raycaster.intersectObject(this.coreMesh, false);
    return hits.length > 0 ? hits[0] : null;
  }

  private getRestPointFromHit(hit: THREE.Intersection): THREE.Vector3 {
    // Interpolate the same point on the undeformed triangle, even while it stretches.
    const { face, barycoord } = hit;
    if (face && barycoord) {
      const out = this.softBody.getRestPositionByVertex(face.a, new THREE.Vector3()).multiplyScalar(barycoord.x);
      out.addScaledVector(this.softBody.getRestPositionByVertex(face.b), barycoord.y);
      return out.addScaledVector(this.softBody.getRestPositionByVertex(face.c), barycoord.z);
    }
    return this.squishyRig.worldToLocal(hit.point.clone());
  }

  private readonly resizeView = (): void => {
    this.cancelInput?.();
    const m = getViewportMetrics(this.economyMode);
    this.viewW = m.width;
    this.viewH = m.height;
    this.camera.aspect = m.width / Math.max(1, m.height);
    this.camera.updateProjectionMatrix();
    this.renderer.setDrawingBufferSize(m.width, m.height, m.dpr);
    if (!isWeChatRuntime()) this.renderer.setSize(m.width, m.height);
    this.refractRT.setSize(...refractionSize(m.width, m.height, m.dpr));
    this.canvasUI?.resize(m);
  };

  private readonly reduceMemory = (): void => {
    if (this.economyMode) return;
    this.economyMode = true;
    this.resizeView();
  };

  private bindEvents(): void {
    const wx = getWx();

    let owner: number | null = null;
    let second: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
    const start = (id: number, x: number, y: number) => {
      if (owner === null) {
        owner = id;
        this.handleInputStart(x, y);
        return;
      }
      if (owner === id || second || !this.gesture || !this.activePoke || this.canvasUI?.overControls(x, y)) return;
      const dx = x - this.lastPointerX, dy = y - this.lastPointerY;
      if (Math.hypot(dx, dy) < 32) return;
      const hit = this.raycastSquishy(x, y);
      if (!hit) return;
      second = { id, x, y, dx, dy };
      const poke = this.activePoke;
      poke.mode = 'pair';
      poke.holdDuration = 0;
      this.lavaSystem.release();
      poke.depth = .1;
      poke.pair = { other: this.getRestPointFromHit(hit), amount: 0 };
      this.gesture = null;
    };
    const move = (id: number, x: number, y: number) => {
      if (!second) {
        if (id === owner) this.handleInputMove(x, y);
        return;
      }
      if (id === second.id) {
        second.x = x;
        second.y = y;
      } else if (id === owner) {
        this.lastPointerX = x;
        this.lastPointerY = y;
      } else return;
      const pair = this.activePoke?.pair;
      if (pair) {
        pair.amount = pinchAmount(second.dx, second.dy, second.x - this.lastPointerX, second.y - this.lastPointerY);
        if (pair.amount >= -.22) this.activePoke!.holdDuration = 0;
      }
    };
    const end = (cancel: boolean, id: number | null = owner, x?: number, y?: number) => {
      if (owner === null || (id !== owner && id !== second?.id)) return;
      this.lavaSystem.release();
      if (second && !cancel) {
        if (id === owner) {
          owner = second.id;
          this.lastPointerX = second.x;
          this.lastPointerY = second.y;
        }
        second = null;
        this.activePoke = null;
        const hit = this.raycastSquishy(this.lastPointerX, this.lastPointerY);
        if (hit) this.beginContact(this.lastPointerX, this.lastPointerY, hit, true);
        this.afterPinch = true;
        return;
      }
      owner = null;
      second = null;
      if (!cancel && x !== undefined && y !== undefined) {
        this.canvasUI?.movePress(x, y);
        if (this.gesture && (x !== this.lastPointerX || y !== this.lastPointerY)) this.handleInputMove(x, y);
      }
      if (this.canvasUI?.endPress(cancel)) this.audio.playUiTap();
      if (!this.pointerDown) return;
      if (cancel) this.activePoke = null;
      this.handleInputEnd(cancel);
    };
    this.cancelInput = () => end(true);
    if (wx?.onTouchStart) {
      wx.onTouchStart(ev => {
        for (const pt of ev.changedTouches ?? ev.touches ?? []) start(pt.identifier ?? 0, pt.clientX, pt.clientY);
      });
      wx.onTouchMove?.(ev => {
        for (const pt of ev.changedTouches ?? ev.touches ?? []) move(pt.identifier ?? 0, pt.clientX, pt.clientY);
      });
      wx.onTouchEnd?.(ev => {
        if (!ev?.changedTouches?.length && !ev?.touches?.length) end(false);
        else for (const pt of ev.changedTouches ?? []) end(false, pt.identifier ?? 0, pt.clientX, pt.clientY);
      });
      wx.onTouchCancel?.(ev => {
        if (!ev?.changedTouches?.length) end(true);
        else for (const pt of ev.changedTouches) end(true, pt.identifier ?? 0);
      });
      wx.onHide?.(this.cancelInput);
      wx.onWindowResize?.(this.resizeView);
      wx.onMemoryWarning?.(this.reduceMemory);
      return;
    }

    window.addEventListener('resize', this.resizeView);

    this.canvas.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.target !== this.canvas) return;
      this.canvas.setPointerCapture?.(e.pointerId);
      start(e.pointerId, e.clientX, e.clientY);
    });
    window.addEventListener('pointermove', e => move(e.pointerId, e.clientX, e.clientY));
    window.addEventListener('pointerup', e => end(false, e.pointerId, e.clientX, e.clientY));
    window.addEventListener('pointercancel', e => end(true, e.pointerId));
    window.addEventListener('blur', () => end(true));
    this.canvas.addEventListener(
      'wheel',
      (e: WheelEvent) => {
        e.preventDefault();
        this.targetCamDist = Math.max(2.9, Math.min(6.4, this.targetCamDist + e.deltaY * 0.0022));
      },
      { passive: false },
    );
  }

  private handleInputStart(clientX: number, clientY: number): void {
    this.audio.unlock();

    if (this.canvasUI?.beginPress(clientX, clientY)) return;
    if (this.tab === 'shelf') return;

    this.pointerDown = true;
    this.canvasUI?.setInteracting(true);
    this.pointerDownTime = performance.now();
    this.pointerDownX = clientX;
    this.pointerDownY = clientY;
    this.pointerMovedDist = 0;
    this.lastPointerX = clientX;
    this.lastPointerY = clientY;
    this.isOrbitDragging = false;
    this.lastPipedPos = null;

    const panX = (clientX / Math.max(1, this.viewW)) * 2 - 1;
    const matAudioKind = this.getEffectiveAudioKind();

    // 0. PACK & SELL STAGE: swipe/hold to seal bag/box, OR squish sealed OPP bag with crinkle ASMR!
    if (this.tab === 'pack') {
      if (this.packSealProgress < 1) {
        this.audio.playBagCrinkle(panX);
        return;
      }
      const hit = this.raycastSquishy(clientX, clientY);
      if (hit && this.packageStyle === 'opp_zip') {
        this.audio.playBagCrinkle(panX);
        this.startLiveTactilePoke(hit, panX, matAudioKind);
        return;
      }
      this.isOrbitDragging = true;
      return;
    }

    // 1. MOLD POUR STEP
    if (this.tab === 'make' && this.makeStep === 'mold') {
      if (this.pourProgress < 0.995) {
        this.audio.setPouring(true);
      } else {
        this.audio.playSquishPress(panX, matAudioKind);
        this.softBody.applyGlobalBounce(0.45);
      }
      return;
    }

    // 2. DEMOLD STEP
    if (this.tab === 'make' && this.makeStep === 'demold') {
      if (!this.demoldPopped) {
        this.audio.playSquishPress(panX, 'jelly');
      } else {
        const hit = this.raycastSquishy(clientX, clientY);
        if (hit) this.startLiveTactilePoke(hit, panX, matAudioKind);
        else this.isOrbitDragging = true;
      }
      return;
    }

    // 3. FINISH STEP
    if (this.tab === 'make' && this.makeStep === 'finish') {
      if (this.finishRoute === 'wax') {
        if (this.waxSubMode === 'dip') {
          this.audio.playGlazeDip(panX);
          return;
        }
        if (this.waxSubMode === 'dry') {
          if (this.surfaceState.averageDryness < .995) this.audio.setHairdryerBlowing(true);
          return;
        }
      } else if (this.finishRoute === 'flock') {
        const hit = this.raycastSquishy(clientX, clientY);
        if (hit) {
          this.isPattingFlock = true;
          this.patFlockAtHit(hit, panX, 0.34);
          return;
        }
        this.isOrbitDragging = true;
        return;
      }
    }

    // 4. DECORATE STEP
    if (this.tab === 'make' && this.makeStep === 'decorate') {
      if (!this.canvasUI) {
        const rect =
          typeof this.canvas.getBoundingClientRect === 'function'
            ? this.canvas.getBoundingClientRect()
            : { left: 0, top: 0, width: this.viewW, height: this.viewH };
        this.pointerNDC.x = ((clientX - rect.left) / (rect.width || this.viewW)) * 2 - 1;
        this.pointerNDC.y = -((clientY - rect.top) / (rect.height || this.viewH)) * 2 + 1;
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);
        for (const [toolId, node] of this.hangingRack.toolNodes.entries()) {
          if (this.raycaster.intersectObject(node, true).length > 0) {
            this.setDecorTool(toolId);
            return;
          }
        }
      }

      const hit = this.raycastSquishy(clientX, clientY);
      if (!hit) {
        this.isOrbitDragging = true;
        return;
      }
      const restPt = this.getRestPointFromHit(hit);
      this.positionDecorCursor(hit.point);

      if (this.activeDecorTool === 'sauce_bottle') {
        this.drizzleManager.beginStroke(restPt, this.softBody);
        this.audio.playDrizzle(panX);
      } else if (this.activeDecorTool === 'piping_bag') {
        this.placeCreamAtRest(restPt, this.activeNozzleId, this.getCreamColorPreset().color);
        this.lastPipedPos = restPt.clone();
      } else if (this.activeDecorTool === 'tweezers') {
        this.placeToppingAtRest(restPt, this.activeToppingId);
      } else if (this.activeDecorTool === 'sprinkle_shaker') {
        this.burstSprinklesAround(restPt, 9);
        this.audio.playSprinkleShower(panX);
      }
      return;
    }

    const hit = this.raycastSquishy(clientX, clientY);

    // 5. MIX STEP
    if (this.tab === 'make' && this.makeStep === 'mix') {
      if (!hit) {
        this.isOrbitDragging = true;
        return;
      }
      this.stirStickTarget.copy(hit.point).add(new THREE.Vector3(0, 0.14, 0));
      return;
    }

    // 6. PLAY OR SQUEEZE
    const isTactileMode = this.tab === 'play' || (this.tab === 'make' && this.makeStep === 'squeeze');
    if (isTactileMode) {
      if (!hit) {
        this.isOrbitDragging = true;
        return;
      }
      this.beginContact(clientX, clientY, hit);
      return;
    }

    if (hit) {
      if (this.tab === 'make' && this.makeStep === 'fill') {
        this.softBody.applyGlobalBounce(.33);
        return;
      }
      this.startLiveTactilePoke(hit, panX, matAudioKind);
      return;
    }
    this.isOrbitDragging = true;
  }

  private beginContact(x: number, y: number, hit: THREE.Intersection, silent = false): void {
    this.gesture = new TouchGesture(x, y, performance.now());
    this.stretchStartLocal.copy(this.getRestPointFromHit(hit));
    this.stretchAnchorWorld.copy(hit.point);
    const normal = this.camera.getWorldDirection(new THREE.Vector3()).negate();
    this.stretchPlane.setFromNormalAndCoplanarPoint(normal, hit.point);
    this.activePoke = {
      mode: 'tap', localPoint: this.stretchStartLocal.clone(), inwardDir: this.computeInwardDirection(hit),
      radius: .42, depth: .20, holdDuration: 0,
    };
    if (!silent) {
      this.softBody.applyTapImpulse(this.activePoke.localPoint, this.activePoke.inwardDir, 1.9 * this.getSkinPreset().response.compliance, .41);
      this.audio.playSquishPress(x / this.viewW * 2 - 1, this.getEffectiveAudioKind());
    }
  }

  private updateContact(x: number, y: number, dx: number, dy: number): void {
    const gesture = this.gesture!;
    const poke = this.activePoke!;
    const hit = this.raycastSquishy(x, y);
    const mode = gesture.move(x, y, performance.now(), !hit);
    if (mode === 'stretch') {
      const target = this.raycaster.ray.intersectPlane(this.stretchPlane, this.tmpV1);
      if (!target) return;
      if (poke.mode !== 'stretch') {
        poke.mode = 'stretch';
        poke.radius = .60;
        poke.localPoint.copy(this.stretchStartLocal);
        poke.pullVector = new THREE.Vector3();
      }
      poke.pullVector!.copy(target).sub(this.stretchAnchorWorld)
        .applyQuaternion(this.squishyRig.quaternion.clone().invert()).clampLength(0, .98);
      return;
    }
    if (mode === 'tap' || mode === 'hold') return;
    poke.mode = mode;
    poke.radius = mode === 'rub' ? .56 : .48;
    poke.depth = mode === 'rub' ? .42 : .26;
    if (!hit) return;
    poke.localPoint.lerp(this.getRestPointFromHit(hit), .72);
    poke.inwardDir.lerp(this.computeInwardDirection(hit), .45).normalize();
    // Drag the gel in the direction of the swipe, even after orbiting the camera.
    const slide = poke.slide ??= new THREE.Vector3();
    const tangent = this.tmpV1.set(dx, -dy, 0).applyQuaternion(this.camera.quaternion)
      .applyQuaternion(this.squishyRig.quaternion.clone().invert());
    tangent.y = 0;
    slide.addScaledVector(tangent, 2.5 / this.viewW).clampLength(0, mode === 'rub' ? .32 : .24);
    if (mode === 'rub') poke.rubDistance = (poke.rubDistance ?? 0) + Math.hypot(dx, dy);
  }

  private startLiveTactilePoke(hit: THREE.Intersection, panX: number, matAudioKind: MaterialAudioKind): void {
    const localPt = this.getRestPointFromHit(hit);
    const inward = this.computeInwardDirection(hit);
    this.softBody.applyTapImpulse(localPt, inward, 2.8, 0.58);
    this.softBody.applyGlobalBounce(0.32, (localPt.x / 1.1) * 0.3, (localPt.z / 0.5) * 0.25);
    this.audio.playSquishPress(panX, matAudioKind);
    this.activePoke = {
      localPoint: localPt, inwardDir: inward, radius: .68, depth: .58, mode: 'hold', holdDuration: 0,
    };
  }

  private patFlockAtHit(hit: THREE.Intersection, panX: number, amount: number): void {
    const restPt = this.getRestPointFromHit(hit);
    const [hx, hy, hz] = this.softBody.meshData.halfExtents;
    const dir = new THREE.Vector3(restPt.x / hx, (restPt.y - hy) / hy, restPt.z / hz).normalize();
    this.surfaceState.applyFlock(dir, 0.56, amount);
    this.puffTarget.copy(hit.point).add(new THREE.Vector3(0, 0.06, 0));
    this.softBody.applyTapImpulse(restPt, new THREE.Vector3(0, -1, 0), 1.4, 0.42);
    this.audio.playPowderPat(panX);
  }

  private handleInputMove(clientX: number, clientY: number): void {
    if (this.canvasUI?.movePress(clientX, clientY)) return;
    if (!this.pointerDown) return;
    const dx = clientX - this.lastPointerX;
    const dy = clientY - this.lastPointerY;
    this.pointerMovedDist += Math.hypot(dx, dy);
    this.lastPointerX = clientX;
    this.lastPointerY = clientY;
    const panX = (clientX / Math.max(1, this.viewW)) * 2 - 1;

    if (this.isOrbitDragging) {
      this.targetCamYaw -= dx * 0.0085;
      this.targetCamPitch = Math.max(0.14, Math.min(1.22, this.targetCamPitch + dy * 0.007));
      this.softBody.applyInertialSway(dx * 0.006, dy * 0.004);
      return;
    }

    // PACK STAGE: swipe across to zip bag / close box lid!
    if (this.tab === 'pack' && this.packSealProgress < 1) {
      this.advancePackSeal(Math.abs(dx) / (this.viewW * 0.70), panX);
      return;
    }

    // DEMOLD
    if (this.tab === 'make' && this.makeStep === 'demold' && !this.demoldPopped) {
      if (dy > 0) this.advanceDemold(dy / Math.min(158, this.viewH * .21));
      return;
    }

    // MIX STEP
    if (this.tab === 'make' && this.makeStep === 'mix' && this.pointerMovedDist > 12) {
      const hit = this.raycastSquishy(clientX, clientY);
      if (hit) {
        this.isStirring = true;
        this.activePoke = null;
        this.audio.setStirring(true);
        const restPt = this.getRestPointFromHit(hit);
        const [hx, hy, hz] = this.softBody.meshData.halfExtents;
        const dir = new THREE.Vector3(restPt.x / hx, (restPt.y - hy) / hy, restPt.z / hz).normalize();
        this.stirPhase += Math.hypot(dx, dy) * 0.012;
        this.surfaceState.applySwirl(dir, 0.56, 0.24, this.stirPhase);
        // Only stirring across the gel counts. Colour taps and the hidden underside don't count.
        const distance = Math.min(48, Math.hypot(dx, dy));
        this.mixProgress = Math.min(1, this.mixProgress + distance / Math.min(320, this.viewW * .74));
        this.stirStickTarget.copy(hit.point).add(new THREE.Vector3(0, 0.14, 0));
        this.softBody.applyInertialSway(dx * 0.014, dy * 0.010);
      }
      return;
    }

    // FINISH-FLOCK
    if (this.tab === 'make' && this.makeStep === 'finish' && this.finishRoute === 'flock') {
      const hit = this.raycastSquishy(clientX, clientY);
      if (hit) {
        this.isPattingFlock = true;
        this.patFlockAtHit(hit, panX, 0.22);
      }
      return;
    }

    // DECORATE drag tools (including continuous multi-nozzle piping!)
    if (this.tab === 'make' && this.makeStep === 'decorate') {
      const hit = this.raycastSquishy(clientX, clientY);
      if (!hit) return;
      const restPt = this.getRestPointFromHit(hit);
      this.positionDecorCursor(hit.point);

      if (this.activeDecorTool === 'sauce_bottle') {
        if (this.drizzleManager.extendStroke(restPt, this.softBody)) {
          this.audio.playDrizzle(panX);
        }
      } else if (this.activeDecorTool === 'piping_bag') {
        const minSpacing = this.activeNozzleId === 'shell' || this.activeNozzleId === 'ribbon' ? 0.16 : 0.22;
        if (!this.lastPipedPos || this.lastPipedPos.distanceTo(restPt) >= minSpacing) {
          this.placeCreamAtRest(restPt, this.activeNozzleId, this.getCreamColorPreset().color);
          this.lastPipedPos = restPt.clone();
        }
      } else if (this.activeDecorTool === 'sprinkle_shaker') {
        const now = performance.now();
        if (now - this.lastDecorStampTime > 95) {
          this.lastDecorStampTime = now;
          this.burstSprinklesAround(restPt, 4);
          this.audio.playSprinkleShower(panX);
        }
      }
      return;
    }

    if (this.gesture && this.activePoke) {
      this.updateContact(clientX, clientY, dx, dy);
      return;
    }
    if (this.activePoke?.mode === 'hold') {
      const hit = this.raycastSquishy(clientX, clientY);
      if (hit) {
        this.activePoke.localPoint.lerp(this.getRestPointFromHit(hit), .55);
        this.activePoke.inwardDir.copy(this.computeInwardDirection(hit));
        this.softBody.applyInertialSway(dx * .012, dy * .008);
      }
    }
  }

  private handleInputEnd(cancel: boolean): void {
    const heldMs = performance.now() - this.pointerDownTime;
    const dx = this.lastPointerX - this.pointerDownX, dy = this.lastPointerY - this.pointerDownY;
    if (!cancel && this.isOrbitDragging && (this.tab === 'play' || (this.tab === 'make' && this.makeStep === 'squeeze')) &&
      heldMs < 400 && Math.abs(dy) > this.viewH * .14 && Math.abs(dy) > Math.abs(dx) * 4) {
      this.targetCamPitch = .67;
      this.flipSquishy();
    }
    const wasQuickTap = this.gesture
      ? this.gesture.tick(performance.now()) === 'tap'
      : this.pointerDown && heldMs < 180 && this.pointerMovedDist < 12;
    if (this.afterPinch && wasQuickTap) this.activePoke = null;
    this.afterPinch = false;
    this.gesture = null;

    this.pointerDown = false;
    this.canvasUI?.setInteracting(false);
    this.isOrbitDragging = false;
    this.isStirring = false;
    this.isPattingFlock = false;
    this.lastPipedPos = null;
    this.activeToolCursor.visible = false;
    this.drizzleManager.endStroke();
    this.audio.stopAllLoops();
    this.audio.resetCrackAccumulator();
    // Handoff on release so the dipping finger cannot also operate the dryer.
    if (this.tab === 'make' && this.makeStep === 'finish' && this.finishRoute === 'wax' &&
      this.waxSubMode === 'dip' && this.isDipped()) {
      this.startDrying();
    } else if (this.tab === 'make' && this.makeStep !== 'squeeze') {
      this.emitSnapshot(true);
    }
    const panX = (this.lastPointerX / Math.max(1, this.viewW)) * 2 - 1;
    const matAudioKind = this.getEffectiveAudioKind();
    const skin = this.getSkinPreset();

    if (this.activePoke?.mode === 'tap' && wasQuickTap) {
      this.softBody.applyTapImpulse(this.activePoke.localPoint, this.activePoke.inwardDir, (heldMs < 55 ? 2.8 : 1.2) * skin.response.compliance, .44);
      this.softBody.applyGlobalBounce(.46);
      this.audio.triggerHaptic('light');
    } else if (this.activePoke?.mode === 'stretch' && this.activePoke.pullVector) {
      const pullLen = this.activePoke.pullVector.length();
      if (pullLen > 0.16) {
        this.softBody.applyTapImpulse(
          this.stretchStartLocal,
          this.activePoke.pullVector.clone().normalize().negate(),
          pullLen * (skin.plasticity > 0.6 ? 1.8 : 5.2),
          0.68,
        );
        this.softBody.applyGlobalBounce(
          skin.plasticity > 0.6 ? 0.18 : 0.65,
          -this.activePoke.pullVector.x * 1.4,
          -this.activePoke.pullVector.z * 1.4,
        );
        this.audio.playSquishRebound(panX, 1.0, matAudioKind);
      }
    } else if (this.activePoke && (wasQuickTap || this.activePoke.holdDuration > 0.14)) {
      const elasticity = 1.0 - skin.plasticity * 0.92;
      if (elasticity > 0.2) {
        this.softBody.applyTapImpulse(
          this.activePoke.localPoint,
          this.activePoke.inwardDir.clone().negate(),
          (wasQuickTap ? 3.8 : 2.8) * elasticity,
          0.66,
        );
        this.softBody.applyGlobalBounce(-0.48 * elasticity, 0, 0);
      }
      this.audio.playSquishRebound(panX, (wasQuickTap ? .75 : .95) * elasticity, matAudioKind);
      if (wasQuickTap && this.pointerDownX > 0 && this.pointerDownY > 0) {
        this.audio.triggerHaptic('light');
      }
    }
    this.activePoke = null;
  }

  private advanceDemold(delta: number): void {
    if (this.demoldPopped) return;
    this.demoldProgress = Math.min(1.0, this.demoldProgress + delta);
    if (this.demoldProgress >= 0.995) {
      this.demoldProgress = 1.0;
      this.demoldPopped = true;
      this.audio.playMoldPop();
      this.softBody.applyGlobalBounce(0.95, 0.18, -0.14);
      this.emitSnapshot(true);
    }
  }

  private advancePackSeal(delta: number, panX: number): void {
    if (this.packSealProgress >= 1.0) return;
    this.packSealProgress = Math.min(1.0, this.packSealProgress + delta);
    this.packagingRig.setSealProgress(this.packSealProgress);
    if (this.packSealProgress >= 0.995) {
      this.packSealProgress = 1.0;
      this.packagingRig.setSealProgress(1.0);
      this.softBody.applyGlobalBounce(0.45);
      this.audio.playBagCrinkle(panX);
      this.emitSnapshot(true);
    }
  }

  private computeInwardDirection(hit: THREE.Intersection): THREE.Vector3 {
    const n = (hit.normal ?? hit.face?.normal)?.clone().normalize() ?? new THREE.Vector3(0, 1, 0);
    const inward = n.negate();
    inward.y = Math.cos(this.rigFlipX) < 0 ? Math.max(inward.y, .52) : Math.min(inward.y, -.52);
    return inward.normalize();
  }

  private positionDecorCursor(worldPoint: THREE.Vector3): void {
    this.activeToolCursor.visible = true;
    this.activeToolCursor.position.copy(worldPoint).add(new THREE.Vector3(0, 0.14, 0));
    this.activeToolMeshes.forEach((mesh, id) => {
      mesh.visible = id === this.activeDecorTool;
    });
  }

  private burstSprinklesAround(centerRest: THREE.Vector3, count: number): void {
    const [hx, hy, hz] = this.softBody.meshData.halfExtents;
    for (let i = 0; i < count; i++) {
      const pt = new THREE.Vector3(
        Math.max(-hx * 0.88, Math.min(hx * 0.88, centerRest.x + (Math.random() - 0.5) * 0.42)),
        Math.max(hy * 0.5, Math.min(hy * 2, centerRest.y + (Math.random() - 0.5) * 0.12)),
        Math.max(-hz * 0.82, Math.min(hz * 0.82, centerRest.z + (Math.random() - 0.5) * 0.34)),
      );
      this.placeSprinkleAtRest(pt);
    }
  }

  // ============================================================
  // MAIN 60FPS ANIMATION, PHYSICS, LAVA OOZE, SHADERS & ASMR LOOP
  // ============================================================

  private animate = (): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.04);
    this.elapsed += dt;
    this.materialRig.setTime(this.elapsed);

    // 1. Smooth camera with width-first portrait framing
    this.camYaw += (this.targetCamYaw - this.camYaw) * Math.min(1, dt * 8.5);
    this.camPitch += (this.targetCamPitch - this.camPitch) * Math.min(1, dt * 8.5);
    this.camDist += (this.targetCamDist - this.camDist) * Math.min(1, dt * 8.5);
    this.camLookTarget.lerp(this.targetCamLook, Math.min(1, dt * 8.5));

    const aspect = this.camera.aspect;
    const portraitScale = aspect < 0.88 ? Math.min(2.05, 0.92 / Math.max(0.42, aspect)) : 1.0;
    // Fit the long butter bar and tall sphere without shrinking the default rice cake.
    const [hx, hy, hz] = this.softBody.meshData.halfExtents;
    const fit = Math.max(1, (hx + 0.20 + hz * 0.15) / 1.26, (hy + hz * 0.5) / 0.90);
    this.shapeFit += (fit - this.shapeFit) * Math.min(1, dt * 12);
    const pull = this.activePoke?.mode === 'stretch' ? this.activePoke.pullVector?.length() ?? 0 : 0;
    const spread = Math.max(0, this.activePoke?.pair?.amount ?? 0);
    const margin = pull * .26 + spread * .19 + this.softBody.spreadMargin;
    this.stretchMargin += (margin - this.stretchMargin) * Math.min(1, dt * (margin ? 15 : 6));
    const effectiveDist = this.camDist * portraitScale * this.shapeFit * (1 + this.stretchMargin);

    this.camera.position.set(
      this.camLookTarget.x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * effectiveDist,
      this.camLookTarget.y + Math.sin(this.camPitch) * effectiveDist,
      this.camLookTarget.z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * effectiveDist,
    );
    this.camera.lookAt(this.camLookTarget);

    // 2. Stage prop choreography
    this.updateStageProps(dt);

    // 3. Soft-body physics + Crispy Shell Cracking + Molten Lava Bursting!
    if (this.activePoke) {
      if (this.gesture?.tick(performance.now()) === 'hold' && this.activePoke.mode === 'tap') {
        this.activePoke.mode = 'hold';
        this.activePoke.holdDuration = 0;
      }
      if (this.activePoke.pair && this.activePoke.pair.amount >= -.22) this.activePoke.holdDuration = 0;
      else this.activePoke.holdDuration += dt;
      if (this.activePoke.mode === 'hold') {
        const pressure = 1 - Math.exp(-this.activePoke.holdDuration * 7);
        this.activePoke.depth = this.gesture ? .20 + pressure * .40 : .29 + pressure * .33;
        this.activePoke.radius = 0.46 + pressure * 0.22;
      }
    }
    this.squishyRig.updateMatrixWorld(true);
    const feedback = this.softBody.step(
      dt,
      this.activePoke,
      this.surfaceState,
      this.squishyRig.matrixWorld,
      this.tab === 'play' || (this.tab === 'make' && this.makeStep === 'squeeze'),
    );
    this.surfaceState.commitIfDirty();

    const panX = (this.lastPointerX / Math.max(1, this.viewW)) * 2 - 1;
    const canOozeNow =
      this.lavaSystem.isActive() && (this.tab === 'play' || (this.tab === 'make' && this.makeStep === 'squeeze'));

    if (feedback.newlyCracked > 0.0022 || feedback.shellBreakthrough) {
      this.audio.triggerCrack(feedback.newlyCracked, panX, feedback.shellBreakthrough);

      if (feedback.crackWorldPoint && feedback.crackWorldNormal) {
        const shardCount = feedback.shellBreakthrough
          ? 14
          : Math.min(6, Math.max(1, Math.round(feedback.newlyCracked * 28)));
        const useLayer2 =
          this.surfaceState.averageCoat2 > 0.22 &&
          (this.surfaceState.averageCrack < 0.58 || Math.random() < 0.45);
        this.tabletopPhysics.spawnCrispyShards(
          feedback.crackWorldPoint,
          feedback.crackWorldNormal,
          shardCount,
          useLayer2,
        );

      }
    }

    // Crack, compress and dispense are separate events. A moving or lifted finger
    // closes the outlet. A new press must build pressure again at its own contact.
    const poke = this.activePoke;
    if (canOozeNow && poke && feedback.open && feedback.compression > 0 && poke.holdDuration >= .12) {
      const origin = this.softBody.sampleDeformationAtRest(poke.localPoint, this.tmpV1)
        .applyMatrix4(this.squishyRig.matrixWorld);
      const outward = this.tmpV2.copy(poke.inwardDir).negate().transformDirection(this.squishyRig.matrixWorld);
      const amount = this.lavaSystem.squeeze(dt, feedback.compression, origin, outward, this.softBody.meshData.halfExtents);
      if (amount > 0) {
        this.softBody.drainAt(poke.localPoint, amount);
        this.audio.playLavaOoze(panX, Math.min(1, amount / .088));
      }
    } else this.lavaSystem.release();

    // Step viscous molten lava creeping down sides & spreading glossy tabletop puddles!
    this.lavaSystem.step(dt, this.softBody.meshData.halfExtents);

    // Fingertip halo
    if (this.activePoke) {
      const dp = this.softBody.sampleDeformationAtRest(this.activePoke.localPoint, this.tmpV1);
      this.fingerHalo.position.copy(dp).applyMatrix4(this.squishyRig.matrixWorld);
      this.fingerHalo.position.y += .03;
      this.fingerHaloAlpha += (0.26 - this.fingerHaloAlpha) * Math.min(1, dt * 16);
      const pulse = 0.68 + Math.min(0.24, this.activePoke.holdDuration * 0.9) + Math.sin(this.elapsed * 14) * 0.06;
      this.fingerHalo.scale.setScalar(pulse);
    } else {
      this.fingerHaloAlpha += (0 - this.fingerHaloAlpha) * Math.min(1, dt * 14);
    }
    this.fingerHalo.visible = this.fingerHaloAlpha > 0.02;
    const pair = this.activePoke?.pair;
    this.secondHalo.visible = !!pair;
    if (pair) {
      const point = this.softBody.sampleDeformationAtRest(pair.other, this.tmpV1);
      this.secondHalo.position.copy(point).applyMatrix4(this.squishyRig.matrixWorld);
      this.secondHalo.position.y += .03;
      this.secondHalo.scale.copy(this.fingerHalo.scale);
    }
    (this.fingerHalo.material as THREE.MeshBasicMaterial).opacity = this.fingerHaloAlpha;

    // 4. Advect Internal 3D Charms
    for (const c of this.charms) {
      c.spawnAnim = Math.min(1, c.spawnAnim + dt * 5.2);
      const ease = 1 - Math.pow(1 - c.spawnAnim, 3);
      const pos = this.tmpV1;
      const thickness = this.softBody.sampleInterior(c.topVert, c.bottomVert, c.restPos, pos);
      c.mesh.position.copy(pos);
      c.mesh.position.y += (1 - ease) * 0.45;
      c.mesh.scale.setScalar(ease * thickness);
      const dx = pos.x - c.restPos.x;
      const dz = pos.z - c.restPos.z;
      c.mesh.rotation.set(
        c.baseRot.x + dz * 2.6,
        c.baseRot.y + dx * 1.8,
        c.baseRot.z - dx * 2.6,
      );
    }

    // 5. Advect Surface Toppings & Multi-Nozzle Cream Flowers
    let hasCasters = false;
    for (const t of this.toppings) {
      if (t.detached) continue;
      t.spawnAnim = Math.min(1, t.spawnAnim + dt * 6.5);
      const ease = 1 - Math.pow(1 - t.spawnAnim, 3);
      const pos = this.softBody.sampleDeformationByVertex(t.boundVert, t.restPos, this.tmpV1);
      const norm = this.softBody.sampleNormalByVertex(t.boundVert, this.tmpV2);
      const localState = this.surfaceState.sampleAtDir(t.restDir);
      const localStrain = this.softBody.sampleStrainByVertex(t.boundVert);

      const shouldDetach =
        (localState.coat > 0.25 && localState.crack > 0.45) ||
        localStrain > (t.kind === 'sprinkle' ? 0.82 : 0.94);

      if (shouldDetach && (this.tab === 'play' || this.makeStep === 'squeeze')) {
        t.detached = true;
        const worldPos = pos.clone().addScaledVector(norm, t.radius * 0.45).applyMatrix4(this.squishyRig.matrixWorld);
        const worldNorm = norm.clone().transformDirection(this.squishyRig.matrixWorld).normalize();
        this.toppingsGroup.remove(t.mesh);
        t.mesh.traverse(child => { child.castShadow = false; });
        this.shadowDirty = true;
        t.mesh.scale.setScalar(1);
        this.tabletopPhysics.addDetachedObject(t.mesh, worldPos, worldNorm, Math.max(0.05, t.radius), t.kind);
        continue;
      }

      if (t.kind !== 'sprinkle') {
        hasCasters = true;
        if (t.mesh.scale.x !== ease) this.shadowDirty = true;
      }
      const surfLift = t.isProceduralCream ? -.013 : t.radius * .78;
      t.mesh.position.copy(pos).addScaledVector(norm, surfLift + (1 - ease) * 0.32);
      t.mesh.scale.setScalar(ease);
      this.tmpQ.setFromUnitVectors(this.upVec, norm);
      t.mesh.quaternion.copy(t.baseQuat);
      t.mesh.rotation.x += (pos.z - t.restPos.z) * 2.0;
      t.mesh.rotation.z -= (pos.x - t.restPos.x) * 2.0;
    }

    // 6. Sync Drizzle
    const isDeforming = feedback.squishVelocity > 0.008 || feedback.strainEnergy > 0.008 || Boolean(this.activePoke);
    this.drizzleManager.syncWithSoftBody(
      this.softBody,
      isDeforming,
      (worldPos, mesh) => {
        this.tabletopPhysics.addDetachedObject(
          mesh,
          worldPos,
          new THREE.Vector3((Math.random() - 0.5) * 0.6, 1, 0.5 + Math.random() * 0.6).normalize(),
          0.03,
          'curl',
        );
      },
      this.squishyRig.matrixWorld,
    );

    // 7. Step Tabletop Physics
    this.tabletopPhysics.step(dt, this.softBody.meshData.halfExtents, (impact, wx, kind) => {
      this.audio.playTableClatter(impact, wx, kind);
    });

    // 8. Contact Shadow pass
    this.frameCounter++;
    if (!isWeChatRuntime() || this.frameCounter % 2 === 1) {
      this.contactShadow.render(this.renderer, this.scene, [
        this.hangingRack.group,
        this.hairdryer.group,
        this.pourCup.group,
        this.stirStick.group,
        this.powderPuff.group,
        this.lavaInjector.group,
        this.packagingRig.group,
        this.activeToolCursor,
        this.fingerHalo, this.secondHalo,
      ]);
    }

    // 9. TRUE RGBA8 GrabPass Refraction Capture
    const prevTopVis = this.toppingsGroup.visible;
    const prevDrizVis = this.drizzleManager.group.visible;
    const prevHaloVis = this.fingerHalo.visible;
    const prevSecondVis = this.secondHalo.visible;
    const prevCursorVis = this.activeToolCursor.visible;
    const prevMoldVis = this.siliconeMold.group.visible;
    const prevCupVis = this.pourCup.group.visible;
    const prevStickVis = this.stirStick.group.visible;
    const prevPuffVis = this.powderPuff.group.visible;
    const prevInjVis = this.lavaInjector.group.visible;
    const prevPackVis = this.packagingRig.group.visible;
    const prevShellSide = this.materialRig.shellMaterial.side;

    this.coreMesh.visible = false;
    this.toppingsGroup.visible = false;
    this.drizzleManager.group.visible = false;
    this.fingerHalo.visible = false;
    this.secondHalo.visible = false;
    this.activeToolCursor.visible = false;
    this.siliconeMold.group.visible = false;
    this.pourCup.group.visible = false;
    this.stirStick.group.visible = false;
    this.powderPuff.group.visible = false;
    this.lavaInjector.group.visible = false;
    this.packagingRig.group.visible = false;
    this.materialRig.shellMaterial.side = THREE.BackSide;

    this.renderer.setRenderTarget(this.refractRT);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);

    this.materialRig.shellMaterial.side = prevShellSide;
    this.coreMesh.visible = true;
    this.toppingsGroup.visible = prevTopVis;
    this.drizzleManager.group.visible = prevDrizVis;
    this.fingerHalo.visible = prevHaloVis;
    this.secondHalo.visible = prevSecondVis;
    this.activeToolCursor.visible = prevCursorVis;
    this.siliconeMold.group.visible = prevMoldVis;
    this.pourCup.group.visible = prevCupVis;
    this.stirStick.group.visible = prevStickVis;
    this.powderPuff.group.visible = prevPuffVis;
    this.lavaInjector.group.visible = prevInjVis;
    this.packagingRig.group.visible = prevPackVis;

    // Refresh only in the final pass. Both offscreen passes hide some casters.
    const moving = isDeforming || Math.abs(this.rigFlipX - this.targetRigFlipX) > .001 ||
      !this.squishyRig.matrixWorld.equals(this.lastShadowTransform);
    const refresh = hasCasters && moving;
    this.lastShadowTransform.copy(this.squishyRig.matrixWorld);
    this.coreMesh.receiveShadow = this.shellMesh.receiveShadow = hasCasters;
    this.renderer.shadowMap.needsUpdate = this.shadowDirty || refresh;
    this.shadowDirty = refresh; // include the first fully settled frame
    this.renderer.getDrawingBufferSize(this.drawingBufSize);
    this.materialRig.setRefractTexture(
      this.refractRT.texture,
      this.drawingBufSize.x,
      this.drawingBufSize.y,
    );

    if (this.canvasUI) {
      this.canvasUI.tickToast();
      this.renderer.autoClear = false;
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      this.renderer.clearDepth();
      this.renderer.render(this.canvasUI.hudScene, this.canvasUI.hudCamera);
      this.renderer.autoClear = true;
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    markBootRendered();

    if (this.elapsed - this.lastUiEmit > 0.14) {
      this.lastUiEmit = this.elapsed;
      this.emitSnapshot(false);
    }
  };

  private updateStageProps(dt: number): void {
    const isMold = this.tab === 'make' && this.makeStep === 'mold';
    const isMix = this.tab === 'make' && this.makeStep === 'mix';
    const isFill = this.tab === 'make' && this.makeStep === 'fill';
    const isLavaFill = isFill && this.fillCategory === 'lava';
    const isDemold = this.tab === 'make' && this.makeStep === 'demold';
    const isDip =
      this.tab === 'make' && this.makeStep === 'finish' && this.finishRoute === 'wax' && this.waxSubMode === 'dip';
    const isDry =
      this.tab === 'make' && this.makeStep === 'finish' && this.finishRoute === 'wax' && this.waxSubMode === 'dry' &&
      this.surfaceState.averageDryness < .995;
    const isFlock = this.tab === 'make' && this.makeStep === 'finish' && this.finishRoute === 'flock';
    const isDecorate = this.tab === 'make' && this.makeStep === 'decorate';
    const isPack = this.tab === 'pack';

    // 1. Silicone Mold
    const showMold = isMold || isMix || isFill || (isDemold && !this.demoldPopped);
    this.siliconeMold.group.visible = showMold;
    if (showMold) {
      this.siliconeMold.setPeelProgress(isDemold ? this.demoldProgress : 0);
    }

    // 2. Pouring Cup
    this.pourCup.group.visible = isMold;
    const isPouringNow = isMold && this.pointerDown && this.pourProgress < 0.995;
    if (isMold) {
      if (isPouringNow) {
        this.pourProgress = Math.min(1.0, this.pourProgress + dt * 0.64);
        if (this.pourProgress >= 0.995) {
          this.pourProgress = 1;
          this.audio.setPouring(false);
          this.softBody.applyGlobalBounce(0.55);
          this.audio.playCharmPlop(0);
          this.emitSnapshot(true);
        }
      }
      this.pourCup.group.position.set(
        0.34 + Math.sin(this.elapsed * 1.8) * 0.03,
        Math.max(1.48, this.softBody.meshData.halfExtents[1] * 2 + 0.48) + Math.cos(this.elapsed * 2.1) * 0.025,
        0.04,
      );
    }

    const targetScaleY = isMold ? 0.16 + 0.84 * this.pourProgress : 1.0;
    this.squishyRig.scale.y += (targetScaleY - this.squishyRig.scale.y) * Math.min(1, dt * 10);

    if (isMold) {
      const surfaceY = 2 * this.softBody.meshData.halfExtents[1] * this.squishyRig.scale.y;
      this.pourCup.setPouring(isPouringNow, this.elapsed, this.getPigmentPreset().tintColor, surfaceY);
    }

    // 3. Stir Stick
    this.stirStick.group.visible = isMix;
    if (isMix) {
      if (!this.isStirring) {
        this.stirStickTarget.set(
          Math.min(.66, this.softBody.meshData.halfExtents[0] * .65) + Math.sin(this.elapsed * 2.0) * 0.04,
          0.78 + Math.cos(this.elapsed * 2.4) * 0.03,
          0.16,
        );
      }
      this.stirStick.group.position.lerp(this.stirStickTarget, Math.min(1, dt * 14));
      this.stirStick.group.rotation.z = this.isStirring
        ? -0.22 + Math.sin(this.elapsed * 14) * 0.14
        : -0.28 + Math.sin(this.elapsed * 2.0) * 0.04;
    }

    // 4. Lava Injector Syringe in `fill: lava`
    this.lavaInjector.group.visible = isLavaFill;
    if (isLavaFill) {
      this.injectorPlunge = Math.max(0, this.injectorPlunge - dt * 2.4);
      this.lavaInjector.setPlunge(this.injectorPlunge);
      const dropY = this.injectorPlunge * 0.24;
      this.lavaInjector.group.scale.setScalar(this.canvasUI ? .67 : 1);
      this.lavaInjector.group.position.set(
        (this.canvasUI ? .47 : .18) + Math.sin(this.elapsed * 1.8) * 0.03,
        (this.canvasUI ? .76 : .92) - dropY + Math.cos(this.elapsed * 2.2) * 0.02,
        0.06,
      );
    }

    // 5. Demold hold-to-peel
    if (isDemold && this.pointerDown && !this.demoldPopped) {
      this.advanceDemold(dt * 0.72);
    }

    // 6. 3D Packaging Rig in `pack` stage (hold-to-seal also works in addition to swipe!)
    this.packagingRig.group.visible = isPack;
    if (isPack && this.pointerDown && this.pointerMovedDist < 12 && this.packSealProgress < 1) {
      this.advancePackSeal(dt * 0.72, 0);
    }

    // 7. Dip Bowl & Single/Double-Layer Wax Dipping
    const bowlTargetY = isDip ? 0.0 : -1.85;
    this.dipBowl.group.position.y += (bowlTargetY - this.dipBowl.group.position.y) * Math.min(1, dt * 8);
    this.dipBowl.group.visible = this.dipBowl.group.position.y > -1.75;

    let targetRigY = 0;
    if (isDemold && !this.demoldPopped) {
      targetRigY = this.demoldProgress * 0.18;
    }
    if (isPack) {
      targetRigY = this.packageStyle === 'gift_box' ? 0.14 : 0.06;
    }
    if (isDip) {
      if (this.pointerDown) {
        targetRigY = 0.22;
        this.dipSubmerge = Math.min(1.25, this.dipSubmerge + dt * 1.46);
        const dipped = this.isDipped();
        if (this.glaze2Id) {
          this.surfaceState.applyDipLayer2(this.dipSubmerge, dt * 1.86, this.elapsed);
        } else {
          this.surfaceState.applyDip(this.dipSubmerge, dt * 1.86, this.elapsed);
        }
        if (!dipped && this.isDipped()) {
          this.audio.triggerHaptic('light');
          this.emitSnapshot(true);
        }
        const rMat = this.dipBowl.rippleRing.material as THREE.MeshBasicMaterial;
        const p = (this.elapsed * 1.4) % 1;
        this.dipBowl.rippleRing.scale.setScalar(0.75 + p * 0.45);
        rMat.opacity = Math.sin(p * Math.PI) * 0.38;

        const now = performance.now();
        if (now - this.lastDipAudioTime > 720) {
          this.lastDipAudioTime = now;
          this.audio.playGlazeDip(0);
        }
      } else {
        targetRigY = 0.78 + Math.sin(this.elapsed * 2.2) * 0.03;
        (this.dipBowl.rippleRing.material as THREE.MeshBasicMaterial).opacity *= 0.85;
      }
    }

    this.rigPosY += (targetRigY - this.rigPosY) * Math.min(1, dt * 7.5);
    this.rigFlipX += (this.targetRigFlipX - this.rigFlipX) * Math.min(1, dt * 7.5);
    const flippedLift = this.softBody.peakHeight * this.squishyRig.scale.y;
    this.squishyRig.position.y = this.rigPosY + (Math.sin(this.rigFlipX * .5) > .7 ? flippedLift : 0);
    this.squishyRig.rotation.x = this.rigFlipX;

    // 8. Hairdryer
    this.hairdryer.group.visible = isDry;
    if (isDry) {
      const blowing = this.pointerDown;
      this.hairdryer.setBlowing(blowing, this.elapsed);
      const sway = blowing ? Math.sin(this.elapsed * 5.2) * 0.18 : Math.sin(this.elapsed * 1.8) * 0.06;
      this.hairdryer.group.position.set(1.02 + sway * 0.25, 1.12 + Math.cos(this.elapsed * 3.1) * 0.05, 0.26 + sway);
      if (blowing) {
        const sweepDir = this.tmpV3
          .set(Math.sin(this.elapsed * 2.3), 0.75, Math.cos(this.elapsed * 1.9))
          .normalize();
        this.surfaceState.applyDry(sweepDir, dt * 1.36);
        if (this.surfaceState.averageDryness >= .995) {
          this.audio.setHairdryerBlowing(false);
          this.audio.triggerHaptic('light');
          this.emitSnapshot(true);
        }
      }
    }

    // 9. Powder Puff
    this.powderPuff.group.visible = isFlock;
    if (isFlock) {
      if (!this.isPattingFlock) {
        this.puffTarget.set(
          0.62 + Math.sin(this.elapsed * 2.1) * 0.06,
          0.96 + Math.cos(this.elapsed * 2.6) * 0.04,
          0.16,
        );
      }
      this.powderPuff.group.position.lerp(this.puffTarget, Math.min(1, dt * 14));
      this.powderPuff.setPatting(this.isPattingFlock, this.elapsed);
    }

    // 10. Hanging DIY Tool Rack
    this.hangingRack.group.visible = isDecorate && !this.canvasUI;
    if (this.hangingRack.group.visible) {
      this.hangingRack.setActiveTool(this.activeDecorTool, this.elapsed);
    }
  }

  private captureThumbnail(): string {
    if (isWeChatRuntime()) return '';
    const size = 220;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    if (!ctx) return '';
    const sw = this.canvas.width;
    const sh = this.canvas.height;
    const side = Math.min(sw, sh);
    ctx.drawImage(this.canvas, (sw - side) / 2, (sh - side) / 2, side, side, 0, 0, size, size);
    return c.toDataURL('image/jpeg', 0.82);
  }

  private loadShelf(): void {
    try {
      const raw = storageGet(SHELF_STORAGE_KEY);
      if (raw) this.shelf = JSON.parse(raw) as SavedSquishyRecipe[];
    } catch {
      this.shelf = [];
    }
  }

  private loadShopProgress(): void {
    try {
      const raw = storageGet(SHOP_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ShopProgress>;
        this.shop = {
          coins: parsed.coins ?? 0,
          soldCount: parsed.soldCount ?? 0,
          totalEarned: parsed.totalEarned ?? 0,
          rankTitle: computeShopRank(parsed.totalEarned ?? 0),
          activeOrderIndex: parsed.activeOrderIndex ?? 0,
        };
      }
    } catch {
      this.shop = createInitialShopProgress();
    }
  }

  public getSnapshot(): WorkshopSnapshot {
    const fillingCounts: Record<FillingId, number> = {
      penguin: 0,
      snowman: 0,
      bear: 0,
      cat_paw: 0,
      capybara: 0,
      seal: 0,
      boba_cup: 0,
      xiaolongbao: 0,
      cheese_mochi: 0,
      dango: 0,
      egg_yolk: 0,
      mango_cube: 0,
    };
    for (const c of this.charms) fillingCounts[c.id]++;

    const activeOrder = getActiveCustomerOrder(this.shop);
    const saleValuation = evaluateSquishySale(this.buildCraftSummary(), activeOrder);
    const decorCounts = { piping_bag: 0, sauce_bottle: this.drizzleManager.strokes.length, tweezers: 0, sprinkle_shaker: 0 };
    for (const item of this.toppings) {
      if (item.kind === 'sprinkle') decorCounts.sprinkle_shaker++;
      else if (item.isProceduralCream) decorCounts.piping_bag++;
      else decorCounts.tweezers++;
    }
    // A very thin first pass is already a committed color.
    const coverage = (value: number) => value > 0 ? Math.max(1, Math.round(value * 100)) : 0;

    return {
      tab: this.tab,
      makeStep: this.makeStep,
      shapeId: this.shapeId,
      skinId: this.skinId,
      pigmentId: this.pigmentId,
      finishRoute: this.finishRoute,
      finishLocked: this.finishLocked,
      decorCounts,
      waxSubMode: this.waxSubMode,
      glazeId: this.glazeId,
      glaze2Id: this.glaze2Id,
      canDipLayer2: this.canDipLayer2Now(),
      flockColorId: this.flockColorId,
      lavaFlavor: this.lavaFlavor,
      // A saved recipe and the injector retain the original dose. Play shows what remains.
      lavaPercent: Math.round((this.tab === 'play' || this.makeStep === 'squeeze'
        ? this.lavaSystem.lavaRemaining : this.lavaLevel) * 100),
      fillCategory: this.fillCategory,
      decorated: this.hasDecorations(),
      activeDecorTool: this.activeDecorTool,
      activeToppingId: this.activeToppingId,
      activeNozzleId: this.activeNozzleId,
      activeCreamColorId: this.activeCreamColorId,
      sauceColor: this.sauceColor,
      sprinkleColor: this.sprinkleColor,
      fillingCounts,
      pourPercent: coverage(this.pourProgress),
      mixPercent: Math.round(this.mixProgress * 100),
      demoldPercent: Math.round(this.demoldProgress * 100),
      coatPercent: coverage(this.surfaceState.averageCoat),
      coat2Percent: coverage(this.surfaceState.averageCoat2),
      dryPercent: Math.round(this.surfaceState.averageDryness * 100),
      flockPercent: coverage(this.surfaceState.averageFlock),
      crackPercent: Math.round(this.surfaceState.averageCrack * 100),
      packageStyle: this.packageStyle,
      packSealPercent: Math.round(this.packSealProgress * 100),
      justSoldCoins: this.justSoldCoins,
      shop: this.shop,
      activeOrder,
      saleValuation,
      muted: this.audio.muted,
      lookDevOpen: this.lookDevOpen,
      shelf: this.shelf,
    };
  }

  private emitSnapshot(force: boolean): void {
    if (force) this.lastUiEmit = this.elapsed;
    const snap = this.getSnapshot();
    this.canvasUI?.render(snap, force);
    this.onStateChange?.(snap);
  }

  public dispose(): void {
    this.cancelInput?.();
    const wx = getWx();
    wx?.offWindowResize?.(this.resizeView);
    wx?.offMemoryWarning?.(this.reduceMemory);
    if (!wx) window.removeEventListener('resize', this.resizeView);
    cancelAnimationFrame(this.rafId);
    this.refractRT.dispose();
    this.fingerHalo.geometry.dispose();
    (this.fingerHalo.material as THREE.Material).dispose();
    this.canvasUI?.dispose();
    this.audio.dispose();
    this.surfaceState.dispose();
    this.materialRig.dispose();
    this.contactShadow.dispose();
    this.tabletopPhysics.dispose();
    this.lavaSystem.dispose();
    this.drizzleManager.dispose();
    this.envRig.dispose();
    this.renderer.dispose();
  }
}
