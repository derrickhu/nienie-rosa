import * as THREE from 'three';

export interface StudioEnvironmentRig {
  updateBackdropForStep: (isDecorate: boolean) => void;
  dispose: () => void;
}

// Analytic lighting avoids a second HDR environment map on mobile.
export function setupStudioEnvironment(
  _renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
): StudioEnvironmentRig {
  // Warm edge color matches the distant end of the table.
  scene.background = new THREE.Color('#efd5bd');
  scene.environment = null;

  // 1. Soft omnidirectional lightbox ambient lift (prevents dark gray shadows on shards & undersides!)
  const ambient = new THREE.AmbientLight('#ffffff', 0.45);
  scene.add(ambient);

  // 2. Crisp white sky-to-white-tabletop hemisphere wrap
  const hemi = new THREE.HemisphereLight('#ffffff', '#f5f7ff', 0.61);
  scene.add(hemi);

  // 3. Soft overhead-left key softbox for clean 3D form & specular sparkle
  const keyLight = new THREE.DirectionalLight('#fffaf5', 1.48);
  keyLight.position.set(-2.4, 5.4, 3.8);
  scene.add(keyLight);

  // 4. Right fill softbox to keep shadows pastel & inviting
  const fillLight = new THREE.DirectionalLight('#f4f7ff', 0.27);
  fillLight.position.set(3.4, 3.2, 3.0);
  scene.add(fillLight);

  // 5. Cool ice-blue rear rim light for clean silhouette pop
  const rimLight = new THREE.DirectionalLight('#e4f0ff', 0.54);
  rimLight.position.set(2.0, 3.4, -3.5);
  scene.add(rimLight);

  // 6. White tabletop upward bounce light (eliminates charcoal-gray underside rim on loaf & shards!)
  const tableBounce = new THREE.DirectionalLight('#ffffff', 0.35);
  tableBounce.position.set(0.0, -4.2, 2.4);
  scene.add(tableBounce);

  // Bright, silky unlit studio cyclorama radial-gradient floor (`toneMapped: false` = ZERO muddy gray!)
  const floorGeo = new THREE.CircleGeometry(16, 48);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.ShaderMaterial({
    uniforms: {
      uCenterColor: { value: new THREE.Color('#fff6e9') },
      uEdgeColor: { value: new THREE.Color('#efd5bd') },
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
        // Fine pastry-board grain and a woven check at the edge of the work area.
        // Fade at grazing angles so the pattern cannot shimmer in motion.
        vec2 p = vXZ;
        float fade = 1.0 - smoothstep(0.018, 0.065, length(fwidth(p)));
        float grain = sin(p.y * 67.0 + sin(p.x * 3.4 + p.y * 8.0) * 1.7);
        vec3 wood = uEdgeColor * (1.0 + grain * 0.026 * fade);
        vec2 q = abs(p) - vec2(1.56, 1.08);
        float d = length(max(q, 0.0)) + min(max(q.x,q.y), 0.0) - 0.22;
        float aa = max(fwidth(d), 0.003);
        vec2 check = smoothstep(vec2(-0.20), vec2(0.20), sin(p * 23.0));
        float stripe = (check.x + check.y) * 0.5 * fade;
        vec3 cloth = mix(uCenterColor, vec3(0.91,0.48,0.44), stripe * 0.48);
        float border = smoothstep(-0.33,-0.31,d);
        vec3 mat = mix(uCenterColor, cloth, 0.09 + 0.91 * border);
        mat *= 1.0 - 0.14 * (1.0 - smoothstep(0.003, 0.003 + aa, abs(d + 0.27)));
        wood *= 0.87 + 0.13 * smoothstep(0.0,0.055,d);
        vec3 col = mix(mat, wood, smoothstep(-aa,aa,d));
        col *= 1.0 - 0.065 * smoothstep(-1.2,1.6,p.x + p.y * 0.38);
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
