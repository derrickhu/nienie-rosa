import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  ensureModelsSubpackageLoaded,
  isWeChatRuntime,
  loadBinaryAsset,
} from '../platform/wxRuntime';

export type ModelAssetKey =
  // 12 Real-3D Internal Charms (6 Pets + 6 Viral Food)
  | 'charm_penguin'
  | 'charm_snowman'
  | 'charm_bear'
  | 'charm_cat_paw'
  | 'charm_capybara'
  | 'charm_seal'
  | 'charm_boba_cup'
  | 'charm_xiaolongbao'
  | 'charm_cheese_mochi'
  | 'charm_dango'
  | 'charm_egg_yolk'
  | 'charm_mango_cube'
  // 12 Real-3D Surface Toppings
  | 'topping_strawberry'
  | 'topping_cherry'
  | 'topping_raspberry'
  | 'topping_blueberry'
  | 'topping_mint'
  | 'topping_cream'
  | 'topping_macaron'
  | 'topping_oreo'
  | 'topping_peach'
  | 'topping_bow'
  | 'topping_waffle'
  | 'topping_donut'
  // 6 Real-3D Bakery Tools (100% of tools!)
  | 'tool_hairdryer'
  | 'tool_sauce_bottle'
  | 'tool_piping_bag'
  | 'tool_tweezers'
  | 'tool_sprinkle_shaker'
  | 'tool_powder_sieve';

const MODEL_KEYS: ModelAssetKey[] = [
  'charm_penguin',
  'charm_snowman',
  'charm_bear',
  'charm_cat_paw',
  'charm_capybara',
  'charm_seal',
  'charm_boba_cup',
  'charm_xiaolongbao',
  'charm_cheese_mochi',
  'charm_dango',
  'charm_egg_yolk',
  'charm_mango_cube',
  'topping_strawberry',
  'topping_cherry',
  'topping_raspberry',
  'topping_blueberry',
  'topping_mint',
  'topping_cream',
  'topping_macaron',
  'topping_oreo',
  'topping_peach',
  'topping_bow',
  'topping_waffle',
  'topping_donut',
  'tool_hairdryer',
  'tool_sauce_bottle',
  'tool_piping_bag',
  'tool_tweezers',
  'tool_sprinkle_shaker',
  'tool_powder_sieve',
];

const GLOSSY_KEYS = new Set<ModelAssetKey>([
  'charm_bear',
  'charm_cat_paw',
  'charm_boba_cup',
  'charm_egg_yolk',
  'charm_mango_cube',
  'charm_dango',
  'topping_cherry',
  'topping_strawberry',
  'topping_raspberry',
  'topping_bow',
  'topping_donut',
  'tool_sprinkle_shaker',
]);

const SCALE_ADJ: Partial<Record<ModelAssetKey, number>> = {
  charm_penguin: 1.08,
  charm_snowman: 1.04,
  charm_bear: 1.06,
  charm_cat_paw: 1.04,
  charm_capybara: 1.04,
  charm_seal: 1.08,
  charm_boba_cup: 1.04,
  charm_xiaolongbao: 1.06,
  charm_cheese_mochi: 1.06,
  charm_dango: 1.02,
  charm_egg_yolk: 1.06,
  charm_mango_cube: 1.05,
  topping_strawberry: 0.86,
  topping_raspberry: 0.80,
  topping_cherry: 0.96,
  topping_blueberry: 0.95,
  topping_mint: 0.90,
  topping_cream: 1.05,
  topping_macaron: 0.92,
  topping_oreo: 0.92,
  topping_peach: 0.92,
  topping_bow: 0.95,
  topping_waffle: 0.92,
  topping_donut: 0.92,
  tool_hairdryer: 1.04,
  tool_sauce_bottle: 0.88,
  tool_piping_bag: 0.92,
  tool_tweezers: 0.92,
  tool_sprinkle_shaker: 0.86,
  tool_powder_sieve: 0.92,
};

/**
 * Loads all 30 watertight Hunyuan3D-2 / Blender GLB assets seamlessly on BOTH:
 * - Web (`models/<key>.glb` via `fetch`)
 * - WeChat MiniGame (`subpkg_models/models/<key>.glb` via native `wx.loadSubpackage('models')` -> 0 CDN!)
 */
export class ModelLibrary {
  private readonly templates = new Map<ModelAssetKey, THREE.Group>();
  private readonly loader = new GLTFLoader();

  public async preloadAvailable(): Promise<number> {
    await ensureModelsSubpackageLoaded();
    const prefix = isWeChatRuntime() ? 'subpkg_models/models' : 'models';
    let loaded = 0;

    // Load in batches of 6 to avoid saturating mobile filesystem I/O while booting super fast
    for (let i = 0; i < MODEL_KEYS.length; i += 6) {
      const slice = MODEL_KEYS.slice(i, i + 6);
      await Promise.all(
        slice.map(async (key) => {
          try {
            const buf = await loadBinaryAsset(`${prefix}/${key}.glb`);
            if (!buf || buf.byteLength < 64) return;
            const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
              this.loader.parse(buf, '', (res) => resolve(res as { scene: THREE.Group }), reject);
            });

            const isGlossy = GLOSSY_KEYS.has(key);
            const wrapper = new THREE.Group();
            if (SCALE_ADJ[key]) {
              gltf.scene.scale.setScalar(SCALE_ADJ[key]!);
            }
            wrapper.add(gltf.scene);

            gltf.scene.traverse((obj) => {
              const mesh = obj as THREE.Mesh;
              if (!mesh.isMesh) return;
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const m of mats) {
                const std = m as THREE.MeshStandardMaterial;
                if (std && 'roughness' in std) {
                  std.metalness =
                    key === 'tool_hairdryer' || key === 'tool_tweezers' || key === 'tool_powder_sieve'
                      ? 0.14
                      : 0.0;
                  std.roughness = isGlossy ? 0.22 : 0.50;
                  // 100% PMREM-independent studio lightbox self-bounce -> identical brightness on iOS & Chrome!
                  if (std.map) {
                    std.emissiveMap = std.map;
                    std.emissive = new THREE.Color('#ffffff');
                    std.emissiveIntensity = isGlossy ? 0.22 : 0.25;
                  }
                  std.needsUpdate = true;
                }
              }
            });
            this.templates.set(key, wrapper);
            loaded++;
          } catch {
            // Optional asset fallback
          }
        }),
      );
    }
    return loaded;
  }

  public has(key: ModelAssetKey): boolean {
    return this.templates.has(key);
  }

  public instantiate(key: ModelAssetKey): THREE.Group | null {
    const tpl = this.templates.get(key);
    if (!tpl) return null;
    return tpl.clone(true);
  }
}
