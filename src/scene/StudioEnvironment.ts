import * as THREE from 'three';
import { berryPosition, createPastryStillLife, dishPosition, mintPosition } from './PastryStillLife';

export interface StudioEnvironmentRig {
  setPropsVisible: (visible: boolean) => void;
  dispose: () => void;
}

// Only decorations cast into this light. The soft body already has a
// deformation-aware contact shadow on the table (ContactShadowRig).
export function setupStudioEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
): StudioEnvironmentRig {
  scene.background = new THREE.Color('#bf8f7c');
  scene.environment = null;
  const ambient = new THREE.AmbientLight('#fff8f4', .15);
  const hemi = new THREE.HemisphereLight('#fffaff', '#ffae9e', .58);
  const key = new THREE.DirectionalLight('#fff9ef', 2.42);
  key.position.set(-2.9, 5, -1.15);
  const fill = new THREE.DirectionalLight('#ffe5ef', .42);
  fill.position.set(3.4, 3.2, 3);
  const rim = new THREE.DirectionalLight('#fff4eb', .69);
  rim.position.set(3.7, 1, -3);
  const bounce = new THREE.DirectionalLight('#fff7fa', .16);
  bounce.position.set(0, -4.2, 2.4);
  scene.add(ambient, hemi, key, fill, rim, bounce);

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  key.castShadow = true;
  key.shadow.mapSize.set(512, 512);
  Object.assign(key.shadow.camera, { left: -1.8, right: 1.8, bottom: -1.8, top: 1.8, near: .1, far: 12 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = .004;
  key.shadow.bias = -.0003;
  key.shadow.radius = 2.6;
  key.shadow.intensity = .80;

  const floorGeo = new THREE.CircleGeometry(16, 48);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.ShaderMaterial({
    uniforms: {
      uHorizon: { value: scene.background },
      uShowProps: { value: true },
      uDish: { value: dishPosition },
      uMint: { value: mintPosition },
      uBerry: { value: berryPosition },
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
      varying vec2 vXZ;
      uniform vec3 uHorizon;
      uniform bool uShowProps;
      uniform vec2 uDish, uMint, uBerry;
      void main() {
        // Keep grain and weave in table space as the camera orbits.
        vec2 p = mat2(.976, .218, -.218, .976) * vXZ;
        float fade = 1.0 - smoothstep(.006, .028, length(fwidth(p)));
        float wave = .028*sin(4.*p.x+.5*p.y)+.015*sin(7.*p.y-2.*p.x);
        float grain = sin(75.*(p.y + wave)+4.*sin(10.*p.y))*.18 + .4*sin((p.y+.5*wave)*17.+sin(p.x));
        vec3 wood = mix(vec3(.49,.232,.125),vec3(.88,.53,.314),.61+.19*grain*fade);

        // The cream linen inset and the woven border share the same rounded corners.
        vec2 q = abs(p) - vec2(1.13, .945);
        float d = length(max(q, 0.)) + min(max(q.x,q.y), 0.) - .24;
        float aa = max(fwidth(d), .003);
        vec2 check = smoothstep(vec2(-.15), vec2(.15), sin(p*23.));
        float stripe = (check.x + check.y) * .5 * fade;
        float hem = smoothstep(-.306, -.30, d);
        vec3 mat = mix(vec3(1.,.915,.82), vec3(.85,.125,.185), stripe * (.044+.60*hem));
        mat *= 1. - .11 * (1. - smoothstep(.003, .003 + aa, abs(d+.30)));
        mat *= 1. + .031*fade*sin(241.*p.x)*sin(260.*p.y);
        mat += .12 * (1. - smoothstep(.004,.004+aa,abs(d+.029)));
        wood *= .70 + .30*smoothstep(.0,.066,d);
        vec3 col = mix(mat, wood, smoothstep(-aa,aa,d));

        // Broad window light and the soft shadow of its crossbar.
        float t = .60*vXZ.x + vXZ.y;
        float shade = smoothstep(1.11,1.74,t) + smoothstep(.97,1.61,-t);
        shade += .55*(1.-smoothstep(.01,.34,abs(t+2.70)));
        float radius = length(vXZ*vec2(.66,.56));
        col *= mix(vec3(1.,.985,.96),vec3(.64,.54,.69),
          clamp(shade*.8+smoothstep(1.25,2.7,radius)*.47,0.,1.));
        if (uShowProps) {
          vec2 pos = vXZ - vec2(.04, .03);
          float dish = length(pos-uDish);
          float sweets = min(length(pos-uMint), length(pos-uBerry));
          col *= .56 + .44 * smoothstep(-.06,.10,min(dish-.44,sweets-.18));
        }
        gl_FragColor = vec4(mix(col, uHorizon, smoothstep(5.,13.,length(vXZ))),1.);
        #include <colorspace_fragment>
      }
    `,
    toneMapped: false,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.y = -.003;
  const props = createPastryStillLife();
  scene.add(floor, props);

  return {
    setPropsVisible(visible: boolean) {
      floorMat.uniforms.uShowProps.value = props.visible = visible;
    },
    dispose() {
      scene.remove(ambient, hemi, key, fill, rim, bounce, floor, props);
      props.geometry.dispose();
      props.material.dispose();
      key.shadow.dispose();
      floorGeo.dispose();
      floorMat.dispose();
    },
  };
}
