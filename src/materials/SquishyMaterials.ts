import * as THREE from 'three';
import type {
  FlockPreset,
  GlazePreset,
  LookDevParams,
  PigmentPreset,
  SkinPreset,
} from '../types/squishy';
import type { SurfaceStateMap } from './SurfaceStateMap';
import { loadImageTexture } from '../platform/wxRuntime';

export interface SquishyTexturePack {
  voronoiCrack: THREE.Texture;
  sugarNormal: THREE.Texture;
  sugarRoughness: THREE.Texture;
  sugarSpeckle: THREE.Texture;
  wrinkleNormal: THREE.Texture;
  strawberryAlbedo: THREE.Texture;
  strawberryNormal: THREE.Texture;
}

export function loadSquishyTextures(): SquishyTexturePack {
  return {
    voronoiCrack: loadImageTexture('textures/voronoi_crack.png', false, true),
    sugarNormal: loadImageTexture('textures/sugar_crust_normal.png', false, true),
    sugarRoughness: loadImageTexture('textures/sugar_crust_roughness.png', false, true),
    sugarSpeckle: loadImageTexture('textures/sugar_crust_speckle.png', true, true),
    wrinkleNormal: loadImageTexture('textures/silicone_wrinkle_normal.png', false, true),
    strawberryAlbedo: loadImageTexture('textures/strawberry_albedo.png', true, true),
    strawberryNormal: loadImageTexture('textures/strawberry_normal.png', false, true),
  };
}

export interface SquishyMaterialRig {
  coreMaterial: THREE.ShaderMaterial;
  shellMaterial: THREE.MeshPhysicalMaterial;
  setRefractTexture: (tex: THREE.Texture, width: number, height: number) => void;
  applySkin: (skin: SkinPreset) => void;
  applyPigment: (pigment: PigmentPreset) => void;
  applyFlockColor: (flock: FlockPreset) => void;
  applyGlaze: (glaze: GlazePreset) => void;
  applyGlaze2: (glaze: GlazePreset) => void;
  applyLookDev: (params: LookDevParams) => void;
  setTime: (t: number) => void;
  dispose: () => void;
}

/**
 * Commercial-Grade Multi-Craft Squishy Optical Shader System (100% WeChat iOS/Android & WebGL2 Safe!):
 *
 * 1) Inner Core (`coreMaterial` — TRUE RGBA8 GrabPass Refraction + 4 Unmistakable Base Materials + Flocking!):
 *    - `water_jelly`: 99% crystal magnification + curved liquid softbox specular strips + TIR ice rim
 *    - `glitter_slime`: Dual-scale 3D holographic star/sequin glitter sparkling vividly on mobile screens
 *    - `slow_butter`: Zero-gloss velvety clay micro-grain + deep sculpted thumbprint crater shadow
 *    - `fluffy_mochi`: Wide 9-tap frosted blur + thick powdery rice-flour silhouette rim
 *    - Live hand-stirred Marble/Nebula Pigment Swirl (`uLayer2Map.g`, `uSwirlColor`)
 *    - Plush Velvet Flocking overlay (`uStateMap.a`, `uFlockColor`) with micro-fiber fuzz & matte halo
 *
 * 2) Outer Crispy Shell (`shellMaterial` — Single & Double-Layer Contrast Wax + Velvet Flocking!):
 *    - Layer 2 (`uLayer2Map.r`) cracks & peels AHEAD of Layer 1 (`uStateMap.r`), exposing contrasting
 *      inner wax color + chalky 3D step rim before revealing the sparkling crystal core!
 */
export function createSquishyMaterialRig(
  surfaceState: SurfaceStateMap,
  textures: SquishyTexturePack,
  initialSkin: SkinPreset,
  initialPigment: PigmentPreset,
  initialFlock: FlockPreset,
  initialGlaze: GlazePreset,
  initialGlaze2: GlazePreset,
  lookDev: LookDevParams,
): SquishyMaterialRig {
  const fallbackTex = new THREE.DataTexture(new Uint8Array([238, 242, 250, 255]), 1, 1);
  fallbackTex.needsUpdate = true;

  const coreUniforms = {
    uRefractTex: { value: fallbackTex as THREE.Texture },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uCoreColor: { value: new THREE.Color(initialSkin.coreColor) },
    uTintColor: { value: new THREE.Color(initialPigment.tintColor) },
    uSwirlColor: { value: new THREE.Color(initialPigment.swirlColor) },
    uFlockColor: { value: new THREE.Color(initialFlock.color) },
    uTransmission: { value: initialSkin.transmission },
    uIor: { value: initialSkin.ior },
    uRoughness: { value: initialSkin.roughness },
    uClearcoat: { value: initialSkin.clearcoat },
    uIridescence: { value: initialSkin.iridescence },
    uGlitter: { value: initialSkin.glitter },
    uGrainStrength: { value: initialSkin.grainStrength },
    uFrostedRim: { value: initialSkin.frostedRim },
    uTime: { value: 0 },
    uWrinkleMap: { value: textures.wrinkleNormal },
    uGrainNormalMap: { value: textures.sugarNormal },
    uWrinkleStrength: { value: lookDev.wrinkleStrength },
    uStressWhitening: { value: lookDev.stressWhitening },
    uStateMap: { value: surfaceState.texture },
    uLayer2Map: { value: surfaceState.layer2Texture },
  };

  // --- 1. TRUE RGBA8 GRABPASS OPTICAL CORE SHADER (5 MATERIALS + MARBLE SWIRL + FLOCKING) ---
  const coreMaterial = new THREE.ShaderMaterial({
    lights: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...coreUniforms },
    transparent: false,
    depthWrite: true,
    side: THREE.FrontSide,
    toneMapped: false,
    vertexShader: `
      #include <common>
      #include <shadowmap_pars_vertex>
      attribute vec3 aRestPos;
      attribute vec3 aRestDir;
      attribute float aStrain;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vRestPos;
      varying vec3 vRestDir;
      varying float vStrain;
      varying float vDent;

      void main() {
        vRestPos = aRestPos;
        vRestDir = aRestDir;
        vStrain = aStrain;
        // Local inward travel shades the hollow even after velocity settles.
        vDent = smoothstep(.03, .52, dot(aRestPos - position, aRestDir));

        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vec3 transformedNormal = normalize(normalMatrix * normal);
        vWorldPos = worldPosition.xyz;
        vWorldNormal = inverseTransformDirection(transformedNormal, viewMatrix);
        #include <shadowmap_vertex>
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: `
      #include <common>
      #include <packing>
      #include <shadowmap_pars_fragment>
      uniform bool receiveShadow;
      #include <shadowmask_pars_fragment>
      uniform sampler2D uRefractTex;
      uniform vec2 uResolution;
      uniform vec3 uCoreColor;
      uniform vec3 uTintColor;
      uniform vec3 uSwirlColor;
      uniform vec3 uFlockColor;
      uniform float uTransmission;
      uniform float uIor;
      uniform float uRoughness;
      uniform float uClearcoat;
      uniform float uIridescence;
      uniform float uGlitter;
      uniform float uGrainStrength;
      uniform float uFrostedRim;
      uniform float uTime;
      uniform sampler2D uWrinkleMap;
      uniform sampler2D uGrainNormalMap;
      uniform float uWrinkleStrength;
      uniform float uStressWhitening;
      uniform sampler2D uStateMap;
      uniform sampler2D uLayer2Map;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vRestPos;
      varying vec3 vRestDir;
      varying float vStrain;
      varying float vDent;

      vec3 hash33(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.xxy + p.yxx) * p.zyx);
      }

      vec2 dirToOctUV(vec3 d) {
        vec3 n = d / (abs(d.x) + abs(d.y) + abs(d.z) + 1e-5);
        if (n.y < 0.0) {
          vec2 o = n.xz;
          n.x = (1.0 - abs(o.y)) * (o.x >= 0.0 ? 1.0 : -1.0);
          n.z = (1.0 - abs(o.x)) * (o.y >= 0.0 ? 1.0 : -1.0);
        }
        return n.xz * 0.5 + 0.5;
      }

      float softboxSpec(vec3 R, vec3 boxDir, vec2 boxSize, float sharpness) {
        vec3 up = abs(boxDir.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 right = normalize(cross(up, boxDir));
        vec3 localUp = cross(boxDir, right);
        float dForward = dot(R, boxDir);
        if (dForward <= 0.0) return 0.0;
        vec2 proj = vec2(dot(R, right), dot(R, localUp)) / (dForward + 0.25);
        vec2 q = abs(proj) - boxSize;
        float dist = length(max(q, 0.0));
        return exp(-dist * dist * sharpness) * smoothstep(0.0, 0.25, dForward);
      }

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec2 octUV = dirToOctUV(normalize(vRestDir));
        vec4 st = texture2D(uStateMap, octUV);
        vec4 st2 = texture2D(uLayer2Map, octUV);
        float flock = st.a * (1.0 - smoothstep(0.10, 0.30, st.r));
        float swirlMask = st2.g;
        float swirlRibbon = st2.b;

        // Micro-wrinkle silicone normal ripple when compressed deeply
        float wrkAmp = smoothstep(0.08, 0.78, vStrain) * uWrinkleStrength * 0.24;
        if (wrkAmp > 0.002) {
          vec3 wN = texture2D(uWrinkleMap, vRestPos.xz * 1.9 + vec2(vRestPos.y * 1.1)).xyz * 2.0 - 1.0;
          N = normalize(N + vec3(wN.x, wN.y * 0.4, wN.y) * wrkAmp);
        }

        // Velvety whipped-butter clay grain OR high-freq plush velvet flocking micro-fibers!
        float grainAmt = max(uGrainStrength, flock * 1.15);
        if (grainAmt > 0.02) {
          float gScale = flock > 0.1 ? 5.2 : 3.2;
          vec3 gN = texture2D(uGrainNormalMap, vRestPos.xz * gScale + vec2(vRestPos.y * gScale * 0.75)).xyz * 2.0 - 1.0;
          N = normalize(N + vec3(gN.x, gN.y * 0.68, gN.y) * grainAmt * 0.34);
        }

        float NdotV = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = pow(1.0 - NdotV, 2.75);
        float rimGlow = pow(1.0 - NdotV, 1.45);
        vec3 R = reflect(-V, N);

        // 1. TRUE ISOTROPIC SCREEN-SPACE OPTICAL REFRACTION + PRISM DISPERSION
        vec2 screenUV = gl_FragCoord.xy / max(uResolution, vec2(1.0));
        vec3 viewN = normalize(mat3(viewMatrix) * N);
        float aspect = uResolution.x / max(1.0, uResolution.y);
        float effTrans = uTransmission * (1.0 - flock * 0.85);
        float iorStrength = clamp((uIor - 1.0) * 0.046, 0.0, 0.026) * (0.42 + 0.58 * (1.0 - NdotV * 0.65));
        vec2 refractUV = vec2(-viewN.x, -viewN.y * aspect) * iorStrength * effTrans;
        refractUV = clamp(refractUV, vec2(-0.026), vec2(0.026));
        float disp = 0.06 * effTrans;

        vec2 uvR = clamp(screenUV + refractUV * (1.0 + disp), vec2(0.004), vec2(0.996));
        vec2 uvG = clamp(screenUV + refractUV, vec2(0.004), vec2(0.996));
        vec2 uvB = clamp(screenUV + refractUV * (1.0 - disp), vec2(0.004), vec2(0.996));

        vec3 refracted = vec3(
          texture2D(uRefractTex, uvR).r,
          texture2D(uRefractTex, uvG).g,
          texture2D(uRefractTex, uvB).b
        );

        // Dreamy wide 9-tap frosted glass blur for Frosted Mochi!
        if (uRoughness > 0.25 && effTrans > 0.08) {
          float blurRad = (uRoughness - 0.16) * 0.036;
          vec3 blurAcc = refracted * 0.22;
          blurAcc += texture2D(uRefractTex, clamp(uvG + vec2(blurRad, 0.0), 0.004, 0.996)).rgb * 0.11;
          blurAcc += texture2D(uRefractTex, clamp(uvG - vec2(blurRad, 0.0), 0.004, 0.996)).rgb * 0.11;
          blurAcc += texture2D(uRefractTex, clamp(uvG + vec2(0.0, blurRad * aspect), 0.004, 0.996)).rgb * 0.11;
          blurAcc += texture2D(uRefractTex, clamp(uvG - vec2(0.0, blurRad * aspect), 0.004, 0.996)).rgb * 0.11;
          blurAcc += texture2D(uRefractTex, clamp(uvG + vec2(blurRad * 0.72, blurRad * 0.72 * aspect), 0.004, 0.996)).rgb * 0.085;
          blurAcc += texture2D(uRefractTex, clamp(uvG + vec2(-blurRad * 0.72, blurRad * 0.72 * aspect), 0.004, 0.996)).rgb * 0.085;
          blurAcc += texture2D(uRefractTex, clamp(uvG + vec2(blurRad * 0.72, -blurRad * 0.72 * aspect), 0.004, 0.996)).rgb * 0.085;
          blurAcc += texture2D(uRefractTex, clamp(uvG + vec2(-blurRad * 0.72, -blurRad * 0.72 * aspect), 0.004, 0.996)).rgb * 0.085;
          refracted = blurAcc;
        }

        // 1.5 Organic Hand-Stirred Marble / Watercolor Pigment Ribbons!
        float marblePattern = 0.5 + 0.5 * sin(
          vRestPos.x * 6.8 +
          sin(vRestPos.z * 8.2 + vRestPos.y * 5.4) * 1.9 +
          swirlRibbon * 4.5
        );
        float marbleVeins = smoothstep(0.24, 0.86, marblePattern) * swirlMask;

        // 2. Beer-Lambert Optical Depth Absorption & Luminous Subsurface Scattering
        vec3 keyDir = normalize(vec3(-2.9, 5.0, -1.15));
        vec3 activeTint = mix(uTintColor, uSwirlColor, clamp(swirlMask * 0.55, 0.0, 0.65));
        vec3 absorptionTint = mix(vec3(1.0), mix(uCoreColor, activeTint, 0.86), 0.79 + 0.20 * rimGlow);
        // Colored in-scattering keeps the jelly luminous over a dark contact shadow.
        vec3 transmissiveCol = mix(refracted * absorptionTint, activeTint, 0.23 + 0.23 * rimGlow);

        // Visible luminous watercolor marble swirls suspended inside crystal jelly!
        transmissiveCol = mix(transmissiveCol, mix(uSwirlColor, vec3(1.0), 0.25), marbleVeins * 0.46);

        float bottomCaustic = (1.0 - smoothstep(0.02, 0.45, vRestPos.y)) * (0.30 + 0.70 * NdotV) * effTrans;
        transmissiveCol += mix(uCoreColor, vec3(0.88, 0.95, 1.0), 0.55) * bottomCaustic * 0.055;
        transmissiveCol += mix(activeTint, vec3(0.90, 0.96, 1.0), 0.60) * rimGlow * 0.065 * effTrans;

        // Opaque matte whipped-butter clay body (zero gloss + sculpted deep thumbprint crater shading!)
        float clayDiff = clamp((dot(N, keyDir) + 0.42) / 1.42, 0.0, 1.0);
        vec3 butterBase = mix(uCoreColor, mix(uCoreColor, uSwirlColor, 0.58), marbleVeins * 0.78);
        vec3 butterShadow = mix(uTintColor, uSwirlColor * 0.82, marbleVeins * 0.55);
        vec3 creamyCol = mix(butterBase, butterShadow, 0.12 + 0.48 * (1.0 - clayDiff)) * (0.61 + 0.44 * clayDiff);
        // Sculpted crater ambient occlusion makes 3.5s Slow-Butter thumbprints look unmistakably deep!
        creamyCol *= 1.0 - smoothstep(0.05, 0.58, vStrain) * uGrainStrength * 0.24;
        vec3 bodyColor = mix(creamyCol, transmissiveCol, clamp(effTrans, 0.0, 1.0));

        // Translucent faces fall off toward the base and away from the softbox.
        float wrap = clamp(0.5 + 0.5 * dot(N, keyDir), 0.0, 1.0);
        bodyColor *= mix(1.0, 0.43 + 0.62 * wrap, effTrans);
        bodyColor *= mix(vec3(0.72,0.77,0.84), vec3(1.0), smoothstep(0.0,0.19,vRestPos.y));

        // Total Internal Reflection crystal edge OR powdery white mochi peach-fuzz rim!
        vec3 tirRimColor = mix(activeTint, vec3(0.95, 0.97, 1.0), 0.56);
        bodyColor = mix(bodyColor, tirRimColor, fresnel * (0.44 + 0.30 * effTrans) * (1.0 - uFrostedRim * 0.75) * (1.0 - flock));
        if (uFrostedRim > 0.02) {
          float peachFuzz = pow(1.0 - NdotV, 1.45) * uFrostedRim;
          bodyColor = mix(bodyColor, vec3(0.98, 0.96, 1.0), peachFuzz * 0.76);
        }

        // Subtle rainbow crystal iridescence along glancing edge
        vec3 irid = 0.5 + 0.5 * cos(6.2831 * (NdotV * 0.72 + vec3(0.55, 0.72, 0.94)));
        bodyColor = mix(bodyColor, mix(bodyColor, irid, 0.28), uIridescence * fresnel * (1.0 - flock));

        // 2.5 BOLD Dual-Scale 3D Holographic Quicksand Sequin & Stardust Glitter (clearly visible on phones!)
        vec3 glitterSparkle = vec3(0.0);
        if (uGlitter > 0.02 && flock < 0.7) {
          // Layer A: Large chunky holographic pastel sequins
          vec3 pBig = vRestPos * 15.5 + vec3(sin(uTime * 0.35) * 0.08, 0.0, cos(uTime * 0.3) * 0.08);
          vec3 cBig = floor(pBig);
          vec3 fBig = fract(pBig) - 0.5;
          vec3 rBig = hash33(cBig);
          if (rBig.x > 0.56) {
            float dBig = length(fBig - (rBig - 0.5) * 0.42);
            float discBig = smoothstep(0.24, 0.07, dBig);
            vec3 flakeN = normalize((rBig * 2.0 - 1.0) * 0.85 + N * 0.55);
            vec3 lDir = normalize(vec3(-0.35 + sin(uTime * 0.9 + rBig.z * 6.28) * 0.25, 0.85, 0.55));
            float twinkle = 0.32 + 0.68 * pow(max(dot(flakeN, normalize(V + lDir)), 0.0), 7.0);
            vec3 holo = 0.68 + 0.32 * cos(6.2831 * (rBig.y + NdotV * 0.5 + vec3(0.0, 0.33, 0.67)));
            glitterSparkle += holo * discBig * twinkle * 1.15;
          }
          // Layer B: Fine sparkling diamond stardust flecks
          vec3 pFine = vRestPos * 29.0;
          vec3 cFine = floor(pFine);
          vec3 fFine = fract(pFine) - 0.5;
          vec3 rFine = hash33(cFine + 17.3);
          if (rFine.x > 0.45) {
            float dFine = length(fFine - (rFine - 0.5) * 0.35);
            float dotFine = smoothstep(0.22, 0.04, dFine);
            float flash = pow(0.5 + 0.5 * sin(uTime * 3.4 + rFine.y * 28.0 + NdotV * 12.0), 3.0);
            vec3 goldPink = mix(vec3(1.0, 0.86, 0.96), vec3(1.0, 0.98, 0.78), rFine.z);
            glitterSparkle += goldPink * dotFine * (0.28 + 1.15 * flash);
          }
          glitterSparkle *= uGlitter * (1.0 - flock * 0.85);
        }

        // 3. Sleek Curved Liquid Softbox Specular Ribbons (completely muted on matte Butter/Mochi/Flock!)
        float sharp = mix(48.0, 5.5, clamp(uRoughness, 0.02, 0.9));
        float topBox = softboxSpec(R, normalize(vec3(0.04, 0.95, 0.28)), vec2(0.38, 0.041), sharp * 2.4);
        float leftBox = softboxSpec(R, normalize(vec3(-0.78, 0.54, 0.34)), vec2(0.24, 0.32), sharp * 0.95);
        float rightRim = softboxSpec(R, normalize(vec3(0.82, 0.42, -0.40)), vec2(0.24, 0.30), sharp * 0.85);
        float catchBar = softboxSpec(R, normalize(vec3(-0.28, 0.70, 0.65)), vec2(0.20, 0.026), sharp * 2.6);

        float specBoost = (0.02 + 0.98 * uClearcoat) * (0.51 + 0.58 * fresnel) * (1.0 - flock * 0.95);
        vec3 specular =
          vec3(1.00, 0.995, 0.99) * topBox * 0.40 +
          vec3(1.00, 0.97, 0.94) * leftBox * 0.26 +
          vec3(0.82, 0.91, 1.00) * rightRim * 0.32 +
          vec3(1.00, 1.00, 1.00) * catchBar * 0.84;
        specular = specular * specBoost + glitterSparkle;

        // 4. Plush Velvet Flocking / Hand-Powder Coat + Compression Stress Whitening!
        if (flock > 0.02) {
          float velvetDiff = clamp((dot(N, keyDir) + 0.65) / 1.65, 0.0, 1.0);
          float velvetHalo = pow(1.0 - NdotV, 1.25);
          // Soft plush micro-wool look: warm matte body + luminous bright fuzzy silhouette edge!
          vec3 velvetCol = uFlockColor * (0.82 + 0.20 * velvetDiff) + vec3(0.18, 0.17, 0.20) * velvetHalo;
          bodyColor = mix(bodyColor, clamp(velvetCol, 0.0, 1.0), smoothstep(0.03, 0.72, flock) * 0.92);
        }

        float strainWhite = smoothstep(0.18, 0.90, vStrain) * uStressWhitening * (1.0 - flock * 0.6);
        bodyColor = mix(bodyColor, vec3(0.98, 0.99, 1.0), clamp(strainWhite * 0.28, 0.0, 0.55));

        vec3 lit = (bodyColor * (1.0 - .39 * vDent) + specular) * mix(.52, 1., getShadowMask());
        gl_FragColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });

  // --- 2. OUTER CRISPY SINGLE & DOUBLE-LAYER CONTRAST WAX SHELL + FLOCKING ---
  const shellUniforms = {
    uStateMap: { value: surfaceState.texture },
    uLayer2Map: { value: surfaceState.layer2Texture },
    uCrackMap: { value: textures.voronoiCrack },
    uSugarSpeckle: { value: textures.sugarSpeckle },
    uSugarRough: { value: textures.sugarRoughness },
    uWetColor: { value: new THREE.Color(initialGlaze.wetColor) },
    uDryColor: { value: new THREE.Color(initialGlaze.dryColor) },
    uInnerRimColor: { value: new THREE.Color(initialGlaze.innerRimColor) },
    uLayer2WetColor: { value: new THREE.Color(initialGlaze2.wetColor) },
    uLayer2DryColor: { value: new THREE.Color(initialGlaze2.dryColor) },
    uLayer2RimColor: { value: new THREE.Color(initialGlaze2.innerRimColor) },
    uFlockColor: { value: new THREE.Color(initialFlock.color) },
    uDryRoughness: { value: lookDev.shellRoughnessDry },
    uCrackRimWidth: { value: lookDev.crackRimWidth },
    uStressWhitening: { value: lookDev.stressWhitening },
  };

  const shellMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#ffffff'),
    roughness: 0.14,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    sheen: 0.42,
    sheenColor: new THREE.Color('#ffffff'),
    sheenRoughness: 0.62,
    normalMap: textures.sugarNormal,
    normalScale: new THREE.Vector2(0.28, 0.28),
    envMapIntensity: 0.42,
    side: THREE.DoubleSide,
  });

  shellMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shellUniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aRestPos;
        attribute vec3 aRestDir;
        attribute float aStrain;
        varying vec3 vRestPos;
        varying vec3 vRestDir;
        varying float vStrain;
        varying float vDent;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRestPos = aRestPos;
        vRestDir = aRestDir;
        vStrain = aStrain;
        // Local inward travel shades the hollow even after velocity settles.
        vDent = smoothstep(.03, .52, dot(aRestPos - position, aRestDir));`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uStateMap;
        uniform sampler2D uLayer2Map;
        uniform sampler2D uCrackMap;
        uniform sampler2D uSugarSpeckle;
        uniform sampler2D uSugarRough;
        uniform vec3 uWetColor;
        uniform vec3 uDryColor;
        uniform vec3 uInnerRimColor;
        uniform vec3 uLayer2WetColor;
        uniform vec3 uLayer2DryColor;
        uniform vec3 uLayer2RimColor;
        uniform vec3 uFlockColor;
        uniform float uDryRoughness;
        uniform float uCrackRimWidth;
        uniform float uStressWhitening;
        varying vec3 vRestPos;
        varying vec3 vRestDir;
        varying float vStrain;
        varying float vDent;

        vec2 dirToOctUVShell(vec3 d) {
          vec3 n = d / (abs(d.x) + abs(d.y) + abs(d.z) + 1e-5);
          if (n.y < 0.0) {
            vec2 o = n.xz;
            n.x = (1.0 - abs(o.y)) * (o.x >= 0.0 ? 1.0 : -1.0);
            n.z = (1.0 - abs(o.x)) * (o.y >= 0.0 ? 1.0 : -1.0);
          }
          return n.xz * 0.5 + 0.5;
        }

        vec4 sampleTriplanar(sampler2D tex, vec3 p, vec3 dir, float scale) {
          vec3 w = abs(dir);
          w = pow(w, vec3(4.0));
          w /= (w.x + w.y + w.z + 1e-5);
          vec4 tx = texture2D(tex, p.zy * scale);
          vec4 ty = texture2D(tex, p.xz * scale);
          vec4 tz = texture2D(tex, p.xy * scale);
          return tx * w.x + ty * w.y + tz * w.z;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 sDir = normalize(vRestDir);
        vec2 sOctUV = dirToOctUVShell(sDir);
        vec4 st = texture2D(uStateMap, sOctUV);
        vec4 st2 = texture2D(uLayer2Map, sOctUV);
        float coat = st.r;
        float coat2 = st2.r;
        float dry = st.g;
        float crack = st.b;
        float flock = st.a;

        vec4 crk = sampleTriplanar(uCrackMap, vRestPos, sDir, 0.64);
        float cellThresh = crk.r;
        float edgeDist = crk.g;
        float subCrack = crk.b;
        float cellTilt = crk.a;

        float coatEdgeNoise = (crk.a - 0.5) * 0.08;
        if (coat + coatEdgeNoise < 0.14) discard;

        // Layer 1 peeling exposes sparkling crystal core; Layer 2 peels WELL AHEAD exposing a bold contrasting Layer 1 ring!
        float peelMargin = (cellThresh + 0.05) - crack * 1.24;
        if (crack > 0.02 && peelMargin < 0.0) discard;

        float peelMargin2 = (cellThresh + 0.01) - crack * 2.25;
        float hasLayer2 = step(0.18, coat2 + coatEdgeNoise) * step(0.0, peelMargin2);

        float crackMask = smoothstep(0.015, 0.09, crack);
        float preCrackZone = smoothstep(0.52, 0.0, peelMargin) * crackMask;
        float hairline = smoothstep(0.115, 0.012, edgeDist) * preCrackZone;
        float microWeb = subCrack * smoothstep(0.42, 0.02, peelMargin) * 0.82 * crackMask;

        float rimBand1 = smoothstep(uCrackRimWidth * 1.15, 0.0, peelMargin) * crackMask;
        float rimBand2 = smoothstep(uCrackRimWidth * 0.58, 0.0, abs(peelMargin2)) * step(0.18, coat2) * crackMask;
        float edgeRim = smoothstep(0.10, 0.0, edgeDist) * smoothstep(0.22, 0.0, peelMargin) * crackMask;
        float chalkyRim = clamp(rimBand1 * 1.25 + rimBand2 * 0.95 + edgeRim * 0.85, 0.0, 1.0);

        vec3 speckle = sampleTriplanar(uSugarSpeckle, vRestPos, sDir, 1.55).rgb;
        vec3 col1 = mix(uWetColor, uDryColor * mix(vec3(1.0), speckle, dry * 0.85), smoothstep(0.05, 0.92, dry));
        vec3 col2 = mix(uLayer2WetColor, uLayer2DryColor * mix(vec3(1.0), speckle, dry * 0.85), smoothstep(0.05, 0.92, dry));
        vec3 activeRimCol = mix(uInnerRimColor, uLayer2RimColor, hasLayer2);

        vec3 baseCoatCol = mix(col1, col2, hasLayer2);
        baseCoatCol *= 0.98 + 0.05 * cellTilt * preCrackZone;
        // Warm the thin edges of the glaze without overriding the chosen flavour.
        float crown = smoothstep(-.62,.86,sDir.y);
        baseCoatCol *= mix(vec3(.93,.65,.52),vec3(1.),crown);
        baseCoatCol = mix(baseCoatCol, vec3(1.,.95,.86), .20 * dry * crown * crown);
        // Plush velvet flocking dusted over wax shell
        baseCoatCol = mix(baseCoatCol, uFlockColor, smoothstep(0.05, 0.82, flock) * 0.78);
        baseCoatCol = mix(baseCoatCol, activeRimCol, smoothstep(0.14, 0.82, vStrain) * uStressWhitening * dry * 0.55);
        baseCoatCol = mix(baseCoatCol, baseCoatCol * 0.52, (hairline + microWeb) * 0.72 * dry);
        baseCoatCol = mix(baseCoatCol, activeRimCol, chalkyRim * (0.55 + 0.45 * dry));

        if (!gl_FrontFacing) {
          baseCoatCol = mix(uInnerRimColor, uDryColor, 0.22);
        }

        diffuseColor.rgb = baseCoatCol * (1.0 - .36 * vDent);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec4 stEm = texture2D(uStateMap, dirToOctUVShell(normalize(vRestDir)));
        float wetGloss = (1.0 - smoothstep(0.08, 0.88, stEm.g)) * (1.0 - stEm.a * 0.85);
        float sssLift = gl_FrontFacing ? mix(0.085, 0.11, stEm.g) : 0.25;
        totalEmissiveRadiance += diffuseColor.rgb * sssLift;
        if (wetGloss > 0.02 && gl_FrontFacing) {
          vec3 vDir = normalize(vViewPosition);
          vec3 h1 = normalize(vDir + normalize(vec3(-0.35, 0.85, 0.42)));
          vec3 h2 = normalize(vDir + normalize(vec3(0.42, 0.72, 0.55)));
          float wetSpec = pow(max(dot(normal, h1), 0.0), 64.0) * 0.52 + pow(max(dot(normal, h2), 0.0), 24.0) * 0.18;
          totalEmissiveRadiance += vec3(1.0, 0.99, 1.0) * wetSpec * wetGloss;
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec3 rDir = normalize(vRestDir);
        vec4 stR = texture2D(uStateMap, dirToOctUVShell(rDir));
        float dryR = stR.g;
        float flockR = stR.a;
        float sugarRoughTex = sampleTriplanar(uSugarRough, vRestPos, rDir, 1.55).r;
        float targetRough = mix(0.08, uDryRoughness * (0.56 + 0.17 * sugarRoughTex), smoothstep(0.05, 0.92, dryR));
        roughnessFactor = clamp(targetRough + flockR * 0.30, 0.06, 0.98);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `// The octahedral UV is for paint state only. It pinches at the fold.
        // Project sugar slopes in rest space so they follow a press or a flip.
        vec3 weights = pow(abs(sDir),vec3(4.));
        weights /= max(dot(weights, vec3(1.)), .0001);
        vec3 p = vRestPos * .86;
        vec2 gx = (texture2D(normalMap, p.zy).xy * 2. - 1.) * normalScale;
        vec2 gy = (texture2D(normalMap, p.xz).xy * 2. - 1.) * normalScale;
        vec2 gz = (texture2D(normalMap, p.xy).xy * 2. - 1.) * normalScale;
        vec3 slope = vec3(0.,gx.yx)*weights.x + vec3(gy.x,0.,gy.y)*weights.y + vec3(gz,0.)*weights.z;
        vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
        vec3 tx = cross(dy, normal), ty = cross(normal, dx);
        float det = dot(dx,tx);
        float strength = clamp(.06 + .94 * smoothstep(.05,.92,dry) + flock*.45, 0., 1.);
        vec3 delta = tx * dot(dFdx(vRestPos),slope) + ty * dot(dFdy(vRestPos),slope);
        normal = normalize(normal + delta * (strength * sign(det) / max(abs(det), 1.e-8)));`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
        vec4 stCC = texture2D(uStateMap, dirToOctUVShell(normalize(vRestDir)));
        material.clearcoat *= (1.0 - .84 * smoothstep(0.08, 0.88, stCC.g)) * (1.0 - stCC.a * 0.92);
        material.clearcoatRoughness = mix(0.06, 0.48, stCC.g);
        #endif`,
      );
  };
  shellMaterial.customProgramCacheKey = () => 'squishy_shell_v5_double';

  const setRefractTexture = (tex: THREE.Texture, width: number, height: number): void => {
    coreUniforms.uRefractTex.value = tex;
    coreUniforms.uResolution.value.set(width, height);
  };

  const applySkin = (skin: SkinPreset): void => {
    coreUniforms.uCoreColor.value.set(skin.coreColor);
    // Pigment is selected separately and survives changes of material.
    coreUniforms.uTransmission.value = skin.transmission;
    coreUniforms.uIor.value = skin.ior;
    coreUniforms.uRoughness.value = skin.roughness;
    coreUniforms.uClearcoat.value = skin.clearcoat;
    coreUniforms.uIridescence.value = skin.iridescence;
    coreUniforms.uGlitter.value = skin.glitter;
    coreUniforms.uGrainStrength.value = skin.grainStrength;
    coreUniforms.uFrostedRim.value = skin.frostedRim;
  };

  const applyPigment = (pigment: PigmentPreset): void => {
    coreUniforms.uSwirlColor.value.set(pigment.swirlColor);
    coreUniforms.uTintColor.value.set(pigment.tintColor);
  };

  const applyFlockColor = (flock: FlockPreset): void => {
    coreUniforms.uFlockColor.value.set(flock.color);
    shellUniforms.uFlockColor.value.set(flock.color);
  };

  const applyGlaze = (glaze: GlazePreset): void => {
    shellUniforms.uWetColor.value.set(glaze.wetColor);
    shellUniforms.uDryColor.value.set(glaze.dryColor);
    shellUniforms.uInnerRimColor.value.set(glaze.innerRimColor);
  };

  const applyGlaze2 = (glaze: GlazePreset): void => {
    shellUniforms.uLayer2WetColor.value.set(glaze.wetColor);
    shellUniforms.uLayer2DryColor.value.set(glaze.dryColor);
    shellUniforms.uLayer2RimColor.value.set(glaze.innerRimColor);
  };

  const applyLookDev = (params: LookDevParams): void => {
    coreUniforms.uTransmission.value = params.transmission;
    coreUniforms.uIor.value = params.ior;
    coreUniforms.uWrinkleStrength.value = params.wrinkleStrength;
    coreUniforms.uStressWhitening.value = params.stressWhitening;
    shellUniforms.uDryRoughness.value = params.shellRoughnessDry;
    shellUniforms.uCrackRimWidth.value = params.crackRimWidth;
    shellUniforms.uStressWhitening.value = params.stressWhitening;
    shellMaterial.envMapIntensity = params.envIntensity * 0.42;
  };

  const setTime = (t: number): void => {
    coreUniforms.uTime.value = t;
  };

  const dispose = (): void => {
    fallbackTex.dispose();
    coreMaterial.dispose();
    shellMaterial.dispose();
  };

  return {
    coreMaterial,
    shellMaterial,
    setRefractTexture,
    applySkin,
    applyPigment,
    applyFlockColor,
    applyGlaze,
    applyGlaze2,
    applyLookDev,
    setTime,
    dispose,
  };
}
