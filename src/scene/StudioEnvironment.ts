import * as THREE from 'three';

export interface StudioEnvironmentRig {
  updateBackdropForStep: (isDecorate: boolean) => void;
  dispose: () => void;
}

/**
 * 100% Deterministic Japanese Bakery Lightbox Studio (ZERO HalfFloat PMREM / HDRI Divergence!):
 * - Deliberately sets `scene.environment = null` on BOTH Chrome AND WeChat iOS/Android so that
 *   every single PBR material (`MeshStandardMaterial` / `MeshPhysicalMaterial`) renders 100%
 *   IDENTICALLY across Chrome, iPhone WeChat, and Android WeChat (never bright on Chrome & dark gray on iOS!).
 * - Uses a calibrated 6-point photography lightbox (Ambient + Hemisphere + Key + Fill + Rim +
 *   White Tabletop Up-Bounce) so pastel strawberry shells, chalk-white shards, and 3D blind-box
 *   charms stay radiant, luminous, and soft-shaded from every angle — even on undersides!
 */
export function setupStudioEnvironment(
  _renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
): StudioEnvironmentRig {
  // Bright, airy studio cool-white backdrop (never darkened!)
  scene.background = new THREE.Color('#f5e6df');
  scene.environment = null;

  // 1. Soft omnidirectional lightbox ambient lift (prevents dark gray shadows on shards & undersides!)
  const ambient = new THREE.AmbientLight('#ffffff', 0.68);
  scene.add(ambient);

  // 2. Crisp white sky-to-white-tabletop hemisphere wrap
  const hemi = new THREE.HemisphereLight('#ffffff', '#f5f7ff', 0.82);
  scene.add(hemi);

  // 3. Soft overhead-left key softbox for clean 3D form & specular sparkle
  const keyLight = new THREE.DirectionalLight('#fffaf5', 1.1);
  keyLight.position.set(-2.4, 5.4, 3.8);
  scene.add(keyLight);

  // 4. Right fill softbox to keep shadows pastel & inviting
  const fillLight = new THREE.DirectionalLight('#f4f7ff', 0.40);
  fillLight.position.set(3.4, 3.2, 3.0);
  scene.add(fillLight);

  // 5. Cool ice-blue rear rim light for clean silhouette pop
  const rimLight = new THREE.DirectionalLight('#e4f0ff', 0.54);
  rimLight.position.set(2.0, 3.4, -3.5);
  scene.add(rimLight);

  // 6. White tabletop upward bounce light (eliminates charcoal-gray underside rim on loaf & shards!)
  const tableBounce = new THREE.DirectionalLight('#ffffff', 0.55);
  tableBounce.position.set(0.0, -4.2, 2.4);
  scene.add(tableBounce);

  // Bright, silky unlit studio cyclorama radial-gradient floor (`toneMapped: false` = ZERO muddy gray!)
  const floorGeo = new THREE.CircleGeometry(16, 48);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.ShaderMaterial({
    uniforms: {
      uCenterColor: { value: new THREE.Color('#fff6ea') },
      uEdgeColor: { value: new THREE.Color('#f5e6df') },
    },
    vertexShader: `
      varying vec2 vXZ;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uCenterColor;
      uniform vec3 uEdgeColor;
      varying vec2 vXZ;
      void main() {
        float r = smoothstep(0.4, 5.8, length(vXZ));
        vec3 col = mix(uCenterColor, uEdgeColor, r);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
    toneMapped: false,
    depthWrite: true,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.y = -0.003;
  scene.add(floor);

  // Subtle decorative bakery warm-latte upper valance wall shown during Decorate step
  const valanceGeo = new THREE.PlaneGeometry(14, 3.4);
  const valanceMat = new THREE.MeshBasicMaterial({
    color: '#dba99c',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  const valance = new THREE.Mesh(valanceGeo, valanceMat);
  valance.position.set(0, 2.85, -2.4);
  valance.visible = false;
  scene.add(valance);

  let targetValanceOpacity = 0;

  const updateBackdropForStep = (isDecorate: boolean): void => {
    targetValanceOpacity = isDecorate ? 0.92 : 0;
    valance.visible = isDecorate || valanceMat.opacity > 0.01;
    valanceMat.opacity += (targetValanceOpacity - valanceMat.opacity) * (isDecorate ? 0.16 : 0.36);
    if (valanceMat.opacity < 0.01 && !isDecorate) valance.visible = false;
  };

  const dispose = (): void => {
    floorGeo.dispose();
    floorMat.dispose();
    valanceGeo.dispose();
    valanceMat.dispose();
  };

  return { updateBackdropForStep, dispose };
}
