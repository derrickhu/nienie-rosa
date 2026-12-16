import * as THREE from 'three';
import type {
  DecorToolId,
  FillingId,
  PackageStyleId,
  PipingNozzleId,
  ToppingId,
} from '../types/squishy';
import type { SquishyTexturePack } from '../materials/SquishyMaterials';

export type ToppingKind = ToppingId;

// Shared lightweight reusable geometries & materials for charms/toppings
const sphereLow = new THREE.SphereGeometry(1, 16, 12);
const sphereMed = new THREE.SphereGeometry(1, 22, 16);

// Broad studio highlights without allocating a second environment cubemap.
// Derive the window reflection from the live view direction as the jug tips.
function reflectWindow(material: THREE.MeshPhysicalMaterial): void {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 eye = normalize(vViewPosition);
      vec3 ray = reflect(-eye, normal);
      vec2 panel = abs(ray.xy - vec2(-.52, .16));
      float stripe = 1. - smoothstep(.02,.10,max(panel.x-.014,panel.y-.50));
      float edge = pow(1. - clamp(dot(eye, normal),0.,1.), 3.);
      float sky = smoothstep(.32,.98,ray.y);
      outgoingLight += vec3(1.,.975,.935) * (.28 * stripe + .19 * edge + .09 * sky);
      #include <opaque_fragment>`);
  };
}

function makeGlossMat(color: string, roughness = 0.16, clearcoat = 0.9): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    metalness: 0.0,
    clearcoat,
    clearcoatRoughness: 0.08,
  });
}

// ============================================================
// 1. INTERNAL CHARMS (Opaque PBR -> refracted by clear jelly!)
// ============================================================

export function createCharmMesh(id: FillingId): THREE.Group {
  const root = new THREE.Group();
  root.userData.fillingId = id;

  switch (id) {
    case 'penguin': {
      // Adorable chubby miniature resin penguin (matches ref frame_04 & frame_40!)
      const darkMat = makeGlossMat('#242c3d', 0.14, 1.0);
      const whiteMat = makeGlossMat('#f7f9fc', 0.18, 0.85);
      const beakMat = makeGlossMat('#ff9436', 0.22, 0.7);
      const blushMat = makeGlossMat('#ff9bb3', 0.35, 0.4);

      const body = new THREE.Mesh(sphereMed, darkMat);
      body.scale.set(0.088, 0.112, 0.082);
      root.add(body);

      const head = new THREE.Mesh(sphereMed, darkMat);
      head.scale.set(0.072, 0.068, 0.068);
      head.position.set(0, 0.095, 0.006);
      root.add(head);

      const belly = new THREE.Mesh(sphereLow, whiteMat);
      belly.scale.set(0.066, 0.085, 0.048);
      belly.position.set(0, -0.01, 0.046);
      root.add(belly);

      const facePatch = new THREE.Mesh(sphereLow, whiteMat);
      facePatch.scale.set(0.052, 0.044, 0.036);
      facePatch.position.set(0, 0.088, 0.043);
      root.add(facePatch);

      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.042, 10), beakMat);
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, 0.082, 0.082);
      root.add(beak);

      for (const side of [-1, 1]) {
        const eye = new THREE.Mesh(sphereLow, makeGlossMat('#10131a', 0.05, 1.0));
        eye.scale.setScalar(0.011);
        eye.position.set(side * 0.025, 0.102, 0.068);
        root.add(eye);

        const cheek = new THREE.Mesh(sphereLow, blushMat);
        cheek.scale.set(0.014, 0.009, 0.008);
        cheek.position.set(side * 0.038, 0.086, 0.064);
        root.add(cheek);

        const wing = new THREE.Mesh(sphereLow, darkMat);
        wing.scale.set(0.024, 0.062, 0.038);
        wing.position.set(side * 0.084, -0.005, 0.008);
        wing.rotation.z = side * -0.25;
        root.add(wing);

        const foot = new THREE.Mesh(sphereLow, beakMat);
        foot.scale.set(0.026, 0.014, 0.036);
        foot.position.set(side * 0.036, -0.104, 0.025);
        root.add(foot);
      }
      break;
    }

    case 'snowman': {
      // Plump resin snowman charm with carrot nose & lilac scarf
      const snowMat = makeGlossMat('#f4f7fc', 0.25, 0.72);
      const scarfMat = makeGlossMat('#a88cf2', 0.45, 0.35);
      const noseMat = makeGlossMat('#ff7a33', 0.28, 0.6);
      const coalMat = makeGlossMat('#1d2330', 0.12, 0.9);

      const base = new THREE.Mesh(sphereMed, snowMat);
      base.scale.set(0.102, 0.095, 0.098);
      base.position.y = -0.035;
      root.add(base);

      const head = new THREE.Mesh(sphereMed, snowMat);
      head.scale.set(0.072, 0.068, 0.070);
      head.position.y = 0.078;
      root.add(head);

      const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.016, 10, 20), scarfMat);
      scarf.rotation.x = Math.PI / 2;
      scarf.position.y = 0.03;
      root.add(scarf);

      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.048, 10), noseMat);
      nose.rotation.x = Math.PI / 2;
      nose.position.set(0, 0.078, 0.078);
      root.add(nose);

      for (const side of [-1, 1]) {
        const eye = new THREE.Mesh(sphereLow, coalMat);
        eye.scale.setScalar(0.01);
        eye.position.set(side * 0.024, 0.092, 0.062);
        root.add(eye);
      }
      for (let b = 0; b < 2; b++) {
        const btn = new THREE.Mesh(sphereLow, coalMat);
        btn.scale.setScalar(0.01);
        btn.position.set(0, -0.005 - b * 0.035, 0.094);
        root.add(btn);
      }
      break;
    }

    default: {
      // Soft glossy blind-box capsule placeholder shown only for ~100ms before real Hunyuan3D GLB swaps in
      const mat = makeGlossMat('#f7d8e8', 0.25, 0.6);
      const orb = new THREE.Mesh(sphereLow, mat);
      orb.scale.setScalar(0.085);
      root.add(orb);
      break;
    }
  }

  return root;
}

// ============================================================
// 2. PHOTOREALISTIC 3D TOPPINGS (Decorate stage -> Detachable!)
// ============================================================

export function createCreamNozzleMesh(
  nozzleId: PipingNozzleId,
  colorHex = '#fffcf5',
): { group: THREE.Group; radius: number } {
  const group = new THREE.Group();
  group.userData.toppingKind = 'cream';
  group.userData.nozzleId = nozzleId;

  const creamMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    emissive: new THREE.Color(colorHex),
    emissiveIntensity: .12,
    roughness: .43,
    metalness: 0.0,
    clearcoat: .15,
    clearcoatRoughness: 0.18,
    sheen: 0.5,
    sheenColor: new THREE.Color('#ffffff'),
  });

  switch (nozzleId) {
    case 'star': {
      // Classic 1M Star Tip: tall 6-fluted twisted meringue rosette peak!
      const geo = new THREE.SphereGeometry(0.118, 24, 18);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i);
        let y = pos.getY(i);
        let z = pos.getZ(i);
        const ny = Math.max(0, Math.min(1, (y + 0.118) / 0.236));
        const ang = Math.atan2(z, x) + ny * 2.4;
        const flute = 1.0 + 0.22 * Math.sin(ang * 6.0) * Math.sin(ny * Math.PI);
        const profile = ny < 0.2 ? 0.94 + ny * 0.45 : Math.pow(Math.max(0, 1.0 - (ny - 0.2) / 0.8), 0.72);
        const rScale = Math.max(0.05, profile * flute);
        x *= rScale * 1.06;
        z *= rScale * 1.06;
        if (ny > 0.78) {
          x += Math.pow(Math.max(0, ny - 0.78), 1.45) * 0.20;
        }
        y = ny * 0.185;
        pos.setXYZ(i, x, y, z);
      }
      geo.computeVertexNormals();
      group.add(new THREE.Mesh(geo, creamMat));
      return { group, radius: 0.095 };
    }

    case 'rose': {
      // Blooming Multi-Petal Coiled Buttercream Rose (3 concentric sculpted petal whorls!)
      const bud = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 12), creamMat);
      bud.scale.set(1.0, 1.25, 1.0);
      bud.position.y = 0.055;
      group.add(bud);

      const petalGeo = new THREE.SphereGeometry(0.056, 12, 10);
      petalGeo.scale(1.05, 1.12, 0.34);

      const rings = [
        { count: 5, rad: 0.044, y: 0.058, tilt: 0.32, scale: 0.82 },
        { count: 7, rad: 0.078, y: 0.052, tilt: 0.56, scale: 0.96 },
        { count: 9, rad: 0.106, y: 0.040, tilt: 0.82, scale: 1.08 },
      ];
      for (const ring of rings) {
        for (let k = 0; k < ring.count; k++) {
          const ang = (k / ring.count) * Math.PI * 2 + ring.rad * 12;
          const p = new THREE.Mesh(petalGeo, creamMat);
          p.position.set(Math.cos(ang) * ring.rad, ring.y, Math.sin(ang) * ring.rad);
          p.rotation.order = 'YXZ';
          p.rotation.y = -ang + Math.PI / 2;
          p.rotation.x = ring.tilt;
          p.scale.setScalar(ring.scale);
          group.add(p);
        }
      }
      return { group, radius: 0.11 };
    }

    case 'petal': {
      // Parisian St. Honoré Tip: graceful tiered folded tear-drop ruffle plume!
      const layers = 4;
      for (let l = 0; l < layers; l++) {
        const t = l / (layers - 1);
        const geo = new THREE.SphereGeometry(0.092 - t * 0.022, 16, 12);
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const y = pos.getY(i);
          const z = pos.getZ(i);
          const ruffle = 1.0 + 0.16 * Math.sin(x * 36.0);
          pos.setXYZ(i, x * 1.25 * ruffle, y * 0.42 + Math.abs(x) * 0.22, z * 1.45);
        }
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, creamMat);
        mesh.position.set(0, 0.032 + l * 0.032, -0.04 + l * 0.035);
        mesh.rotation.x = -0.35 + t * 0.25;
        group.add(mesh);
      }
      return { group, radius: 0.102 };
    }

    case 'shell': {
      // Classic Ribbed Seashell Border Plume (plump ridged head tapering into a sweet curved tail!)
      const geo = new THREE.SphereGeometry(0.105, 22, 16);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i);
        let y = pos.getY(i);
        let z = pos.getZ(i);
        const nz = (z + 0.105) / 0.21; // 0 tail .. 1 plump shell head
        const taper = 0.25 + 0.95 * Math.pow(Math.max(0, nz), 0.65);
        const ang = Math.atan2(y, x);
        const ridge = 1.0 + 0.16 * Math.sin(ang * 8.0);
        x *= taper * ridge * 0.96;
        y = Math.max(-0.02, y * taper * ridge * 0.78 + 0.055 * Math.sin(nz * Math.PI * 0.85));
        z = (nz - 0.45) * 0.26;
        pos.setXYZ(i, x, y, z);
      }
      geo.computeVertexNormals();
      group.add(new THREE.Mesh(geo, creamMat));
      return { group, radius: 0.095 };
    }

    case 'ribbon': {
      // Flat Ruffled Satin Buttercream Ribbon Wave!
      const curvePts: THREE.Vector3[] = [];
      for (let k = 0; k <= 12; k++) {
        const u = k / 12;
        curvePts.push(
          new THREE.Vector3(
            (u - 0.5) * 0.30,
            0.038 + Math.sin(u * Math.PI * 3.0) * 0.028,
            Math.cos(u * Math.PI * 3.0) * 0.036,
          ),
        );
      }
      const curve = new THREE.CatmullRomCurve3(curvePts);
      const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.042, 10, false);
      tubeGeo.scale(1.0, 0.46, 1.35);
      tubeGeo.computeVertexNormals();
      group.add(new THREE.Mesh(tubeGeo, creamMat));
      return { group, radius: 0.095 };
    }
  }
}

export function createToppingMesh(
  kind: ToppingKind,
  textures: SquishyTexturePack,
): { group: THREE.Group; radius: number } {
  const group = new THREE.Group();
  group.userData.toppingKind = kind;

  switch (kind) {
    case 'strawberry': {
      // Sculpted plump heart-shaped strawberry with recessed seed normal map!
      const geo = new THREE.SphereGeometry(0.145, 24, 20);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i);
        let y = pos.getY(i);
        let z = pos.getZ(i);
        const ny = y / 0.145; // -1 bottom tip .. +1 leafy crown
        // Taper gracefully toward bottom point, plump at upper shoulders
        const taper = ny < 0 ? 0.52 + 0.48 * (1 + ny) : 1.0 - 0.16 * ny * ny;
        x *= taper * 0.94;
        z *= taper * 0.94;
        y *= 1.12;
        pos.setXYZ(i, x, y, z);
      }
      geo.computeVertexNormals();

      const berryMat = new THREE.MeshPhysicalMaterial({
        map: textures.strawberryAlbedo,
        normalMap: textures.strawberryNormal,
        normalScale: new THREE.Vector2(1.4, 1.4),
        roughness: 0.16,
        metalness: 0.0,
        clearcoat: 0.95,
        clearcoatRoughness: 0.09,
      });
      const body = new THREE.Mesh(geo, berryMat);
      body.position.y = 0.03;
      group.add(body);

      // Fresh green 7-leaf calyx crown
      const leafMat = makeGlossMat('#3d7c38', 0.36, 0.35);
      const leafGeo = new THREE.ConeGeometry(0.038, 0.11, 5);
      leafGeo.scale(1.0, 1.0, 0.28);
      for (let k = 0; k < 7; k++) {
        const ang = (k / 7) * Math.PI * 2;
        const leaf = new THREE.Mesh(leafGeo, leafMat);
        leaf.position.set(Math.cos(ang) * 0.048, 0.168, Math.sin(ang) * 0.048);
        leaf.rotation.z = -Math.PI / 2.25;
        leaf.rotation.y = -ang;
        group.add(leaf);
      }
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.015, 0.06, 7), leafMat);
      stem.position.y = 0.195;
      stem.rotation.z = 0.18;
      group.add(stem);

      return { group, radius: 0.14 };
    }

    case 'cream': {
      // Fluffy sculpted 6-flute cupcake meringue / whipped cream puff (looks delicious from every angle!)
      const creamMat = new THREE.MeshPhysicalMaterial({
        color: '#fffdf9',
        roughness: 0.34,
        clearcoat: 0.25,
        sheen: 0.45,
        sheenColor: new THREE.Color('#ffffff'),
      });
      const geo = new THREE.SphereGeometry(0.115, 24, 18);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i);
        let y = pos.getY(i);
        let z = pos.getZ(i);
        const ny = Math.max(0, Math.min(1, (y + 0.115) / 0.23));
        const ang = Math.atan2(z, x) + ny * 2.1;
        const flute = 1.0 + 0.14 * Math.sin(ang * 6.0) * Math.sin(ny * Math.PI);
        const profile = ny < 0.22 ? 0.92 + ny * 0.5 : Math.pow(Math.max(0, 1.0 - (ny - 0.22) / 0.78), 0.72);
        const rScale = Math.max(0.06, profile * flute);
        x *= rScale * 1.05;
        z *= rScale * 1.05;
        if (ny > 0.8) {
          x += Math.pow(Math.max(0, ny - 0.8), 1.5) * 0.18;
        }
        y = ny * 0.165;
        pos.setXYZ(i, x, y, z);
      }
      geo.computeVertexNormals();
      group.add(new THREE.Mesh(geo, creamMat));
      return { group, radius: 0.095 };
    }

    default: {
      // Soft glossy pastel DIY resin charm placeholder until real Hunyuan3D GLB swaps in
      const mat = makeGlossMat('#f7bdd7', 0.22, 0.82);
      const pill = new THREE.Mesh(sphereLow, mat);
      pill.scale.set(0.095, 0.075, 0.095);
      group.add(pill);
      return { group, radius: 0.105 };
    }
  }
}

const SPRINKLE_PALETTE = ['#ff7ea8', '#7cc7ff', '#ffe066', '#98e6b8', '#c6a4ff', '#ff9f68', '#ffffff'];
const sprinkleGeo = new THREE.CapsuleGeometry(0.011, 0.044, 4, 7);

export function createSprinkleMesh(tint?: string): THREE.Mesh {
  const color = tint || SPRINKLE_PALETTE[Math.floor(Math.random() * SPRINKLE_PALETTE.length)];
  const mat = makeGlossMat(color, 0.18, 0.85);
  return new THREE.Mesh(sprinkleGeo, mat);
}

// ============================================================
// 3. BAKERY STAGE PROPS (Dip Bowl, Hairdryer, Hanging Tool Rack)
// ============================================================

export interface DipBowlProp {
  group: THREE.Group;
  liquidMesh: THREE.Mesh;
  liquidMat: THREE.MeshPhysicalMaterial;
  rippleRing: THREE.Mesh;
  setColor: (hex: string) => void;
}

export function createDipBowlProp(): DipBowlProp {
  const group = new THREE.Group();

  const ceramicMat = new THREE.MeshPhysicalMaterial({
    color: '#fff7ec',
    emissive: '#ffe4cf',
    emissiveIntensity: .23,
    roughness: 0.28,
    metalness: 0.0,
    clearcoat: 0.55,
    clearcoatRoughness: 0.16,
  });

  reflectWindow(ceramicMat);
  const profile = [[1.12,.02],[1.23,.055],[1.35,.13],[1.45,.25],
    [1.51,.39],[1.55,.61],[1.56,.81],[1.54,.92]];
  const outerWall = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([x,y]) => new THREE.Vector2(x,y)), 64), ceramicMat);
  group.add(outerWall);

  const innerWall = new THREE.Mesh(
    new THREE.CylinderGeometry(1.46, 1.36, 0.52, 64, 1, true),
    new THREE.MeshPhysicalMaterial({
      color: '#ebedf4',
      roughness: 0.34,
      side: THREE.BackSide,
    }),
  );
  innerWall.position.y = .66;
  group.add(innerWall);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.51, 0.052, 16, 48), ceramicMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.92;
  group.add(rim);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.19, 1.11, 0.08, 48), ceramicMat);
  base.position.y = 0.04;
  group.add(base);

  // Thick glossy icing glaze surface inside the bowl
  const liquidMat = new THREE.MeshPhysicalMaterial({
    color: '#e99ed2',
    roughness: 0.06,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
  reflectWindow(liquidMat);
  const liquidMesh = new THREE.Mesh(new THREE.CircleGeometry(1.45, 64), liquidMat);
  liquidMesh.rotation.x = -Math.PI / 2;
  liquidMesh.position.y = 0.64;
  group.add(liquidMesh);

  // Concentric specular meniscus ripple ring animated during dipping
  const rippleRing = new THREE.Mesh(
    new THREE.RingGeometry(0.65, 1.25, 40),
    new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    }),
  );
  rippleRing.rotation.x = -Math.PI / 2;
  rippleRing.position.y = 0.646;
  group.add(rippleRing);

  return {
    group,
    liquidMesh,
    liquidMat,
    rippleRing,
    setColor: (hex: string) => {
      liquidMat.color.set(hex);
    },
  };
}

export interface HairdryerProp {
  group: THREE.Group;
  airflowGroup: THREE.Group;
  setBlowing: (active: boolean, time: number) => void;
}

export function createHairdryerProp(): HairdryerProp {
  const group = new THREE.Group();
  const bodyMat = makeGlossMat('#f4f5f9', 0.24, 0.65);
  const nozzleMat = makeGlossMat('#2c303b', 0.26, 0.55);

  const barrel = new THREE.Mesh(new THREE.CapsuleGeometry(0.145, 0.34, 10, 20), bodyMat);
  barrel.rotation.z = Math.PI / 2;
  group.add(barrel);

  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.142, 0.13, 18), nozzleMat);
  nozzle.rotation.z = Math.PI / 2;
  nozzle.position.x = -0.29;
  group.add(nozzle);

  const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.34, 8, 16), bodyMat);
  handle.position.set(0.10, -0.27, 0);
  handle.rotation.z = 0.22;
  group.add(handle);

  // Animated soft airflow wind ribbons shooting from nozzle toward squishy!
  const airflowGroup = new THREE.Group();
  airflowGroup.position.set(-0.38, 0, 0);
  const airMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  for (let i = 0; i < 6; i++) {
    const streak = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.42, 4, 6), airMat.clone());
    streak.rotation.z = Math.PI / 2 + (i - 2.5) * 0.06;
    streak.position.set(-0.35 - (i % 3) * 0.18, (i - 2.5) * 0.055, ((i % 2) - 0.5) * 0.08);
    streak.userData.phase = i * 1.1;
    airflowGroup.add(streak);
  }
  group.add(airflowGroup);

  const setBlowing = (active: boolean, time: number): void => {
    for (const child of airflowGroup.children) {
      const m = child as THREE.Mesh;
      const mat = m.material as THREE.MeshBasicMaterial;
      const p = ((time * 3.8 + (m.userData.phase as number)) % 1);
      m.position.x = -0.18 - p * 0.85;
      const env = Math.sin(p * Math.PI);
      mat.opacity = active ? env * 0.52 : 0;
    }
  };

  return { group, airflowGroup, setBlowing };
}

export interface HangingRackProp {
  group: THREE.Group;
  toolNodes: Map<DecorToolId, THREE.Group>;
  setActiveTool: (tool: DecorToolId | null, time: number) => void;
}

export function createHangingToolRack(): HangingRackProp {
  const group = new THREE.Group();

  // Gently curved warm brass curtain rod — compact studio span so all 5 tools fit portrait & desktop!
  const rodCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.55, 1.72, -0.35),
    new THREE.Vector3(-0.78, 1.66, -0.35),
    new THREE.Vector3(0.0, 1.64, -0.35),
    new THREE.Vector3(0.78, 1.66, -0.35),
    new THREE.Vector3(1.55, 1.72, -0.35),
  ]);
  const brassMat = new THREE.MeshPhysicalMaterial({
    color: '#d8be89',
    roughness: 0.22,
    metalness: 0.88,
    clearcoat: 0.4,
  });
  const silverMat = new THREE.MeshPhysicalMaterial({
    color: '#d7dde8',
    roughness: 0.18,
    metalness: 0.92,
  });
  group.add(new THREE.Mesh(new THREE.TubeGeometry(rodCurve, 32, 0.024, 10, false), brassMat));

  const toolOrder: DecorToolId[] = [
    'piping_bag',
    'sauce_bottle',
    'tweezers',
    'sprinkle_shaker',
  ];
  const toolNodes = new Map<DecorToolId, THREE.Group>();

  toolOrder.forEach((toolId, idx) => {
    const t = 0.16 + (idx / (toolOrder.length - 1)) * 0.68;
    const anchor = rodCurve.getPoint(t);

    // S-hook stays on the brass rod
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.008, 8, 16, Math.PI * 1.4), silverMat);
    hook.position.copy(anchor).add(new THREE.Vector3(0, -0.02, 0));
    group.add(hook);

    const holder = new THREE.Group();
    holder.position.copy(anchor).add(new THREE.Vector3(0, -0.26, 0.04));
    holder.userData.restY = holder.position.y;
    holder.userData.toolId = toolId;

    if (toolId === 'sauce_bottle') {
      const darkChoco = makeGlossMat('#2a1a15', 0.14, 0.9);
      const label = makeGlossMat('#f4efe8', 0.45, 0.2);
      const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.088, 0.28, 18), darkChoco);
      holder.add(bottle);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.089, 0.12, 18), label);
      holder.add(band);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.09, 12), darkChoco);
      tip.rotation.x = Math.PI;
      tip.position.y = -0.18;
      holder.add(tip);
    } else if (toolId === 'piping_bag') {
      const bagMat = makeGlossMat('#fbfcff', 0.24, 0.65);
      const bag = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 18), bagMat);
      bag.rotation.x = Math.PI;
      holder.add(bag);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.06, 10), silverMat);
      tip.rotation.x = Math.PI;
      tip.position.y = -0.18;
      holder.add(tip);
    } else if (toolId === 'tweezers') {
      const woodMat = makeGlossMat('#855c42', 0.45, 0.25);
      for (const s of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.34, 0.016), silverMat);
        arm.position.set(s * 0.032, -0.02, 0);
        arm.rotation.z = s * 0.06;
        holder.add(arm);
        const grip = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.13, 0.022), woodMat);
        grip.position.set(s * 0.028, 0.06, 0);
        grip.rotation.z = s * 0.06;
        holder.add(grip);
      }
    } else if (toolId === 'sprinkle_shaker') {
      // WeChat iOS safe clear glass (zero HalfFloat transmission RT allocation!)
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: '#f4f8ff',
        transparent: true,
        opacity: 0.42,
        roughness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        depthWrite: false,
      });
      const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.078, 0.23, 18), glassMat);
      holder.add(jar);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.077, 0.077, 0.05, 18), silverMat);
      cap.position.y = -0.13;
      holder.add(cap);
      for (let k = 0; k < 14; k++) {
        const sp = createSprinkleMesh();
        sp.scale.setScalar(0.65);
        sp.position.set(
          (Math.random() - 0.5) * 0.09,
          (Math.random() - 0.5) * 0.15,
          (Math.random() - 0.5) * 0.09,
        );
        sp.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
        holder.add(sp);
      }
    }

    group.add(holder);
    toolNodes.set(toolId, holder);
  });

  const setActiveTool = (active: DecorToolId | null, time: number): void => {
    toolNodes.forEach((node, id) => {
      const restY = node.userData.restY as number;
      const isAct = id === active;
      const targetY = isAct ? restY - 0.16 : restY;
      const targetScale = isAct ? 1.18 : 0.96;
      node.position.y += (targetY - node.position.y) * 0.14;
      node.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.14);
      node.rotation.z = Math.sin(time * (isAct ? 3.2 : 1.3) + restY * 6) * (isAct ? 0.09 : 0.025);
    });
  };

  return { group, toolNodes, setActiveTool };
}

// ============================================================
// 4. REAL HANDMADE SQUISHY CRAFT PROPS (Mold, Pour Cup, Stir Stick, Powder Puff)
//    100% WeChat iOS/Android safe (ZERO MeshPhysicalMaterial.transmission!)
// ============================================================

export interface SiliconeMoldProp {
  group: THREE.Group;
  fitShape: (halfExtents: [number, number, number]) => void;
  setPeelProgress: (progress: number) => void;
}

export function createSiliconeMoldProp(initialHalfExtents: [number, number, number]): SiliconeMoldProp {
  const group = new THREE.Group();
  const innerGroup = new THREE.Group();
  group.add(innerGroup);

  const wallMat = new THREE.MeshPhysicalMaterial({
    color: '#ff9895', emissive: '#ffb7aa', emissiveIntensity: .08, roughness: .30, clearcoat: .76,
    transparent: true, depthWrite: false,
  });
  const rimMat = new THREE.MeshPhysicalMaterial({
    color: '#ff8c8b', emissive: '#ffb6ae', emissiveIntensity: .12, roughness: .22, clearcoat: .78,
    transparent: true, depthWrite: false,
  });
  reflectWindow(wallMat);
  reflectWindow(rimMat);

  // Closed, bevelled profiles keep the lip continuous around all four corners.
  const outline = (x: number, z: number, r: number) => {
    const path = new THREE.Shape();
    path.moveTo(-x + r, -z);
    path.lineTo(x - r, -z);
    path.quadraticCurveTo(x, -z, x, -z + r);
    path.lineTo(x, z - r);
    path.quadraticCurveTo(x, z, x - r, z);
    path.lineTo(-x + r, z);
    path.quadraticCurveTo(-x, z, -x, z - r);
    path.lineTo(-x, -z + r);
    path.quadraticCurveTo(-x, -z, -x + r, -z);
    return path;
  };
  const buildShell = ([hx, hy, hz]: [number, number, number]) => {
    for (const child of innerGroup.children) {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    }
    innerGroup.clear();
    const h = 2 * hy + 0.08;
    const part = (pad: number, y: number, depth: number, bevel: number, hollow: boolean,
      material: THREE.Material, order: number) => {
      const path = outline(hx + pad, hz + pad, 0.14 + pad);
      if (hollow) path.holes.push(outline(hx + 0.07, hz + 0.07, 0.21));
      const geo = new THREE.ExtrudeGeometry(path, {
        depth, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 6,
      });
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.y = y;
      mesh.renderOrder = order;
      innerGroup.add(mesh);
    };
    part(0.145, 0.015, 0.026, 0.012, false, rimMat, 1);
    part(0.135, 0.05, h - 0.06, 0.012, true, wallMat, 2);
    part(.18, h, .038, .031, true, rimMat, 3);
  };

  buildShell(initialHalfExtents);
  group.renderOrder = 4;

  const setPeelProgress = (progress: number): void => {
    const p = Math.max(0, Math.min(1, progress));
    innerGroup.position.y = -p * 0.62;
    innerGroup.scale.set(1 + p * 0.24, Math.max(0.28, 1 - p * 0.52), 1 + p * 0.24);
    wallMat.opacity = .32 * (1 - p * .92);
    rimMat.opacity = .96 * (1 - p * .92);
  };

  return { group, fitShape: buildShell, setPeelProgress };
}

export interface PourCupProp {
  group: THREE.Group;
  setPouring: (active: boolean, time: number, liquidHex: string, surfaceY: number) => void;
}

export function createPourCupProp(): PourCupProp {
  const group = new THREE.Group();
  const cupPivot = new THREE.Group();
  group.add(cupPivot);

  const beakerMat = new THREE.MeshPhysicalMaterial({
    color: '#f5f9ff',
    emissive: new THREE.Color('#eef5ff'),
    emissiveIntensity: 0.08,
    transparent: true,
    opacity: 0.27,
    roughness: 0.12,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  reflectWindow(beakerMat);
  const cupWall = new THREE.Mesh(new THREE.CylinderGeometry(.26, .21, .56, 48, 1, true), beakerMat);
  cupPivot.add(cupWall);

  const cupBottom = new THREE.Mesh(new THREE.CircleGeometry(0.21, 28), beakerMat);
  cupBottom.rotation.x = Math.PI / 2;
  cupBottom.position.y = -0.28;
  cupPivot.add(cupBottom);

  const cupRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.26, 0.014, 10, 32),
    makeGlossMat('#ffffff', 0.14, 1.0),
  );
  cupRim.rotation.x = Math.PI / 2;
  cupRim.position.y = 0.28;
  cupPivot.add(cupRim);

  const grip = new THREE.CatmullRomCurve3([
    new THREE.Vector3(.245,.19,0), new THREE.Vector3(.39,.17,0),
    new THREE.Vector3(.407,.03,0), new THREE.Vector3(.36,-.08,0), new THREE.Vector3(.22,-.126,0),
  ]);
  const handle = new THREE.Mesh(new THREE.TubeGeometry(grip, 22, .031, 10, false), makeGlossMat('#fff4dd'));
  cupPivot.add(handle);

  const tickMat = new THREE.MeshBasicMaterial({ color: '#f8fcff', transparent: true, opacity: .93 });
  for (let i = 0; i < 3; i++) {
    const tick = new THREE.Mesh(new THREE.TorusGeometry(.228 + i * .012, .006, 6, 12, i === 1 ? .39 : .65), tickMat);
    tick.rotation.x = Math.PI / 2;
    tick.rotation.z = 1.08;
    tick.position.y = -0.14 + i * 0.13;
    cupPivot.add(tick);
  }

  // Glossy liquid silicone inside the cup
  const liquidMat = new THREE.MeshPhysicalMaterial({
    color: '#9fd0ff',
    emissive: new THREE.Color('#9fd0ff'),
    emissiveIntensity: 0.24,
    transparent: true,
    opacity: 0.84,
    roughness: 0.06,
    clearcoat: 1.0,
  });
  reflectWindow(liquidMat);
  const liquidInner = new THREE.Mesh(new THREE.CylinderGeometry(.23, .195, .34, 48), liquidMat);
  liquidInner.position.y = -0.09;
  cupPivot.add(liquidInner);

  // Smooth glossy pouring stream cascading straight down from spout into mold center!
  const streamMat = new THREE.MeshPhysicalMaterial({
    color: '#b0daff',
    emissive: new THREE.Color('#c2e4ff'),
    emissiveIntensity: 0.30,
    transparent: true,
    opacity: 0.0,
    roughness: 0.04,
    clearcoat: 1.0,
  });
  const streamMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.056, 1.05, 16), streamMat);
  streamMesh.position.set(-0.32, -0.52, 0);
  group.add(streamMesh);

  const splashRing = new THREE.Mesh(
    new THREE.RingGeometry(0.06, 0.20, 24),
    new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    }),
  );
  splashRing.rotation.x = -Math.PI / 2;
  splashRing.position.set(-0.32, -0.96, 0);
  group.add(splashRing);

  let curTilt = 0.2;

  const setPouring = (active: boolean, time: number, liquidHex: string, surfaceY: number): void => {
    liquidMat.color.set(liquidHex);
    liquidMat.emissive.set(liquidHex);
    streamMat.color.set(liquidHex);
    streamMat.emissive.set(liquidHex);

    const targetTilt = active ? 1.02 : 0.18;
    curTilt += (targetTilt - curTilt) * 0.14;
    cupPivot.rotation.z = curTilt;

    const streamAlpha = active ? 0.86 : 0.0;
    streamMat.opacity += (streamAlpha - streamMat.opacity) * 0.18;
    streamMesh.visible = streamMat.opacity > 0.02;
    const pulse = 1.0 + Math.sin(time * 18.0) * 0.10;
    // The stream follows the tilted lip and the rising liquid instead of ending mid-air.
    const lipX = -0.26 * Math.cos(curTilt) - 0.28 * Math.sin(curTilt);
    const lipY = -0.26 * Math.sin(curTilt) + 0.28 * Math.cos(curTilt);
    const endY = surfaceY - group.position.y;
    streamMesh.position.set(lipX, (lipY + endY) / 2, 0);
    streamMesh.scale.set(pulse, Math.max(0.01, lipY - endY) / 1.05, pulse);
    splashRing.position.set(lipX, endY + 0.008, 0);

    const rMat = splashRing.material as THREE.MeshBasicMaterial;
    if (active) {
      const p = (time * 2.2) % 1;
      splashRing.scale.setScalar(0.55 + p * 1.15);
      rMat.opacity = Math.sin(p * Math.PI) * 0.55;
      splashRing.visible = true;
    } else {
      rMat.opacity *= 0.82;
      splashRing.visible = rMat.opacity > 0.02;
    }
  };

  return { group, setPouring };
}

export interface StirStickProp {
  group: THREE.Group;
  setPigmentColor: (hex: string) => void;
}

export function createStirStickProp(): StirStickProp {
  const group = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#e5bf91',
    emissive: new THREE.Color('#c89c6a'),
    emissiveIntensity: 0.16,
    roughness: 0.62,
    metalness: 0.0,
  });

  // Natural flat rounded popsicle craft stir stick
  const stick = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.05, 0.024), woodMat);
  stick.position.y = 0.42;
  group.add(stick);

  const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.024, 14), woodMat);
  topCap.rotation.x = Math.PI / 2;
  topCap.position.y = 0.945;
  group.add(topCap);

  // Glossy pigment-dipped lower tip!
  const tipMat = new THREE.MeshPhysicalMaterial({
    color: '#ff96ca',
    emissive: new THREE.Color('#ff96ca'),
    emissiveIntensity: 0.24,
    roughness: 0.08,
    clearcoat: 1.0,
  });
  const tip = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.26, 0.032), tipMat);
  tip.position.y = 0.03;
  group.add(tip);

  const tipCap = new THREE.Mesh(new THREE.CylinderGeometry(0.059, 0.059, 0.032, 14), tipMat);
  tipCap.rotation.x = Math.PI / 2;
  tipCap.position.y = -0.10;
  group.add(tipCap);

  group.rotation.z = -0.24;

  return {
    group,
    setPigmentColor: (hex: string) => {
      tipMat.color.set(hex);
      tipMat.emissive.set(hex);
    },
  };
}

export interface PowderPuffProp {
  group: THREE.Group;
  setFlockColor: (hex: string) => void;
  setPatting: (active: boolean, time: number) => void;
}

export function createPowderPuffProp(): PowderPuffProp {
  const group = new THREE.Group();

  const puffMat = new THREE.MeshStandardMaterial({
    color: '#fff6f9',
    emissive: new THREE.Color('#ffeef4'),
    emissiveIntensity: 0.24,
    roughness: 0.92,
    metalness: 0.0,
  });
  const puff = new THREE.Mesh(new THREE.SphereGeometry(0.26, 24, 16), puffMat);
  puff.scale.set(1.0, 0.44, 1.0);
  puff.position.y = 0.12;
  group.add(puff);

  // Cute curved pastel satin ribbon handle strap arched neatly over the puff!
  const ribbonMat = makeGlossMat('#f29bc4', 0.32, 0.52);
  const ribbon = new THREE.Mesh(
    new THREE.TorusGeometry(0.18, 0.022, 10, 24, Math.PI),
    ribbonMat,
  );
  ribbon.scale.set(1.0, 0.55, 1.8);
  ribbon.position.y = 0.17;
  group.add(ribbon);

  // Soft floating velvet powder mist beads emitted while patting!
  const mistGroup = new THREE.Group();
  const mistMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  for (let i = 0; i < 8; i++) {
    const dot = new THREE.Mesh(sphereLow, mistMat);
    dot.scale.setScalar(0.022 + (i % 3) * 0.008);
    const a = (i / 8) * Math.PI * 2;
    dot.position.set(Math.cos(a) * 0.22, 0.02, Math.sin(a) * 0.22);
    dot.userData.ang = a;
    mistGroup.add(dot);
  }
  group.add(mistGroup);

  const setFlockColor = (hex: string): void => {
    puffMat.color.set(hex);
    puffMat.emissive.set(hex);
    mistMat.color.set(hex);
  };

  const setPatting = (active: boolean, time: number): void => {
    const bounce = active ? Math.abs(Math.sin(time * 16.0)) * 0.075 : 0.10 + Math.sin(time * 2.5) * 0.02;
    puff.position.y = 0.11 + bounce;
    ribbon.position.y = 0.17 + bounce;
    const squash = active ? 1.0 + (1 - bounce / 0.075) * 0.09 : 1.0;
    puff.scale.set(squash, 0.44 / squash, squash);

    const targetOp = active ? 0.68 : 0.0;
    mistMat.opacity += (targetOp - mistMat.opacity) * 0.22;
    mistGroup.visible = mistMat.opacity > 0.02;
    if (mistGroup.visible) {
      mistGroup.children.forEach((c, idx) => {
        const p = (time * 3.0 + idx * 0.19) % 1;
        const a = (c.userData.ang as number) + time * 0.5;
        const r = 0.14 + p * 0.24;
        c.position.set(Math.cos(a) * r, 0.02 + Math.sin(p * Math.PI) * 0.09, Math.sin(a) * r);
      });
    }
  };

  return { group, setFlockColor, setPatting };
}

// ============================================================
// 5. LAVA INJECTOR SYRINGE & 3D PACKAGING PROPS (OPP Bag / Gift Box / Blind Bag)
//    100% WeChat iOS/Android safe (ZERO MeshPhysicalMaterial.transmission!)
// ============================================================

export interface LavaInjectorProp {
  group: THREE.Group;
  setFlavorColor: (hex: string) => void;
  setPlunge: (plunge: number) => void;
}

export function createLavaInjectorProp(): LavaInjectorProp {
  const group = new THREE.Group();

  const barrelMat = new THREE.MeshPhysicalMaterial({
    color: '#f5f9ff',
    emissive: new THREE.Color('#eef5ff'),
    emissiveIntensity: 0.2,
    transparent: true,
    opacity: 0.45,
    roughness: 0.12,
    clearcoat: 1.0,
    depthWrite: false,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: '#cfd7e6',
    roughness: 0.22,
    metalness: 0.72,
  });
  const lavaMat = new THREE.MeshPhysicalMaterial({
    color: '#ffbe34',
    emissive: new THREE.Color('#e89614'),
    emissiveIntensity: 0.28,
    roughness: 0.08,
    clearcoat: 1.0,
  });

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.62, 22), barrelMat);
  barrel.position.y = 0.52;
  group.add(barrel);

  const liquidCore = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.092, 0.46, 20), lavaMat);
  liquidCore.position.y = 0.46;
  group.add(liquidCore);

  const nozzle = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.26, 14), metalMat);
  nozzle.rotation.x = Math.PI;
  nozzle.position.y = 0.10;
  group.add(nozzle);

  const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 20), makeGlossMat('#ffffff', 0.2, 0.8));
  flange.position.y = 0.83;
  group.add(flange);

  const plungerGroup = new THREE.Group();
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.44, 12), makeGlossMat('#fff4f9', 0.25, 0.7));
  rod.position.y = 1.02;
  const thumbPad = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.035, 18), makeGlossMat('#ff8ec4', 0.22, 0.8));
  thumbPad.position.y = 1.24;
  plungerGroup.add(rod, thumbPad);
  group.add(plungerGroup);

  group.rotation.z = -0.18;

  return {
    group,
    setFlavorColor: (hex: string) => {
      lavaMat.color.set(hex);
      lavaMat.emissive.set(hex);
    },
    setPlunge: (plunge: number) => {
      const p = Math.max(0, Math.min(1, plunge));
      plungerGroup.position.y = -p * 0.34;
      liquidCore.scale.y = Math.max(0.22, 1 - p * 0.62);
      liquidCore.position.y = 0.24 + liquidCore.scale.y * 0.22;
    },
  };
}

export interface PackagingRigProp {
  group: THREE.Group;
  fitShape: (halfExtents: [number, number, number]) => void;
  setStyle: (style: PackageStyleId) => void;
  setSealProgress: (progress: number) => void;
}

export function createPackagingRigProp(initialHalfExtents: [number, number, number]): PackagingRigProp {
  const group = new THREE.Group();
  group.renderOrder = 5;

  let currentStyle: PackageStyleId = 'opp_zip';
  let currentExtents: [number, number, number] = [...initialHalfExtents];
  let sealProgress = 0;

  const oppGroup = new THREE.Group();
  const boxGroup = new THREE.Group();
  const blindGroup = new THREE.Group();
  group.add(oppGroup, boxGroup, blindGroup);

  let oppZipSlider: THREE.Mesh | null = null;
  let oppZipTrack: THREE.Mesh | null = null;
  let boxLidPivot: THREE.Group | null = null;
  let blindFlapPivot: THREE.Group | null = null;

  const buildAll = (halfExtents: [number, number, number]) => {
    currentExtents = [...halfExtents];
    oppGroup.clear();
    boxGroup.clear();
    blindGroup.clear();

    const [hx, hy, hz] = halfExtents;
    const w = hx * 2 + 0.42;
    const h = hy * 2 + 0.56;
    const d = hz * 2 + 0.38;

    // 1) TRANSPARENT OPP ZIP-LOCK SQUISHY BAG (Glossy crystal cello bag + pastel zipper slider + bakery sticker!)
    const celloMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      emissive: new THREE.Color('#eef6ff'),
      emissiveIntensity: 0.16,
      transparent: true,
      opacity: 0.26,
      roughness: 0.05,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const edgeMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const bagBody = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), celloMat);
    bagBody.position.y = h * 0.5 + 0.01;
    oppGroup.add(bagBody);

    // Crisp heat-sealed side border strips (gives unmistakable clear OPP bag silhouette!)
    const sideStripGeo = new THREE.BoxGeometry(0.055, h, 0.018);
    for (const sx of [-1, 1]) {
      const st = new THREE.Mesh(sideStripGeo, edgeMat);
      st.position.set(sx * (w * 0.5 + 0.025), h * 0.5 + 0.01, 0);
      oppGroup.add(st);
    }

    // Pastel rose-pink zip-lock seal track across top of bag
    const trackMat = makeGlossMat('#ff8fc4', 0.22, 0.85);
    oppZipTrack = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.048, d * 0.16), trackMat);
    oppZipTrack.position.set(0, h + 0.01, 0);
    oppGroup.add(oppZipTrack);

    // Cute white sliding zipper tab!
    oppZipSlider = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.09, d * 0.24),
      makeGlossMat('#ffffff', 0.16, 1.0),
    );
    oppZipSlider.position.set(-w * 0.46, h + 0.02, 0);
    oppGroup.add(oppZipSlider);

    // Cute boutique pastel sticker badge on front-right corner of the bag
    const sticker = new THREE.Mesh(
      new THREE.CircleGeometry(0.15, 24),
      new THREE.MeshBasicMaterial({ color: '#ffe3f1', side: THREE.DoubleSide }),
    );
    sticker.position.set(w * 0.30, h * 0.72, d * 0.5 + 0.008);
    oppGroup.add(sticker);

    const stickerDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.08, 20),
      new THREE.MeshBasicMaterial({ color: '#ff7fb8', side: THREE.DoubleSide }),
    );
    stickerDot.position.set(w * 0.30, h * 0.72, d * 0.5 + 0.012);
    oppGroup.add(stickerDot);

    // 2) JAPANESE PATISSERIE GIFT BOX (Cream base tray + window walls + hinged lid + satin bow!)
    const cardMat = new THREE.MeshStandardMaterial({
      color: '#fff4e6',
      emissive: new THREE.Color('#ffecd6'),
      emissiveIntensity: 0.22,
      roughness: 0.55,
      metalness: 0.0,
    });
    const accentRibbonMat = makeGlossMat('#f285b5', 0.26, 0.7);
    const trayH = 0.28;
    const baseTray = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, trayH, d + 0.08), cardMat);
    baseTray.position.y = trayH * 0.5;
    boxGroup.add(baseTray);

    // Clear display window body above tray
    const winBody = new THREE.Mesh(new THREE.BoxGeometry(w, h - trayH + 0.06, d), celloMat);
    winBody.position.y = trayH + (h - trayH) * 0.5;
    boxGroup.add(winBody);

    // Corner cardboard posts
    const postGeo = new THREE.BoxGeometry(0.065, h - trayH + 0.06, 0.065);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, cardMat);
        post.position.set(sx * (w * 0.5), trayH + (h - trayH) * 0.5, sz * (d * 0.5));
        boxGroup.add(post);
      }
    }

    // Hinged pastry box lid + satin ribbon bow!
    boxLidPivot = new THREE.Group();
    boxLidPivot.position.set(0, h + 0.04, -d * 0.5);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 0.10, d + 0.14), cardMat);
    lid.position.set(0, 0.04, d * 0.5);
    boxLidPivot.add(lid);

    const ribbonX = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, 0.115, 0.14), accentRibbonMat);
    ribbonX.position.set(0, 0.045, d * 0.5);
    const ribbonZ = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.115, d + 0.16), accentRibbonMat);
    ribbonZ.position.set(0, 0.045, d * 0.5);
    boxLidPivot.add(ribbonX, ribbonZ);

    for (const side of [-1, 1]) {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.036, 10, 20), accentRibbonMat);
      loop.position.set(side * 0.11, 0.16, d * 0.5);
      loop.rotation.y = side * 0.35;
      loop.rotation.z = side * -0.25;
      boxLidPivot.add(loop);
    }
    boxGroup.add(boxLidPivot);

    // 3) BLIND-BAG BOUTIQUE FOIL POUCH (Iridescent pastel lilac matte foil + crimped edges + gold seal!)
    const foilMat = new THREE.MeshPhysicalMaterial({
      color: '#dfd2ff',
      emissive: new THREE.Color('#c8b4fa'),
      emissiveIntensity: 0.24,
      transparent: true,
      opacity: 0.72,
      roughness: 0.24,
      metalness: 0.12,
      clearcoat: 0.85,
      side: THREE.DoubleSide,
    });
    const foilPouch = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, h, d + 0.04), foilMat);
    foilPouch.position.y = h * 0.5 + 0.01;
    blindGroup.add(foilPouch);

    const goldMat = makeGlossMat('#f7cb5e', 0.18, 1.0);
    const sealBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.025, 24), goldMat);
    sealBadge.rotation.x = Math.PI / 2;
    sealBadge.position.set(0, h * 0.56, d * 0.5 + 0.035);
    blindGroup.add(sealBadge);

    blindFlapPivot = new THREE.Group();
    blindFlapPivot.position.set(0, h + 0.01, -d * 0.5);
    const flap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.06, d + 0.16), foilMat);
    flap.position.set(0, 0.02, d * 0.5);
    const goldStrip = new THREE.Mesh(new THREE.BoxGeometry(w + 0.10, 0.075, 0.07), goldMat);
    goldStrip.position.set(0, 0.03, d + 0.05);
    blindFlapPivot.add(flap, goldStrip);
    blindGroup.add(blindFlapPivot);

    applyVisibilityAndSeal();
  };

  const applyVisibilityAndSeal = () => {
    oppGroup.visible = currentStyle === 'opp_zip';
    boxGroup.visible = currentStyle === 'gift_box';
    blindGroup.visible = currentStyle === 'blind_bag';

    const p = Math.max(0, Math.min(1, sealProgress));
    const [hx] = currentExtents;
    const w = hx * 2 + 0.42;

    // Slide OPP zipper smoothly left -> right as player zips it shut!
    if (oppZipSlider) {
      oppZipSlider.position.x = -w * 0.46 + p * (w * 0.92);
    }
    if (oppZipTrack) {
      oppZipTrack.scale.y = 0.8 + p * 0.4;
    }
    // Slide whole bag gently upward from tabletop when opening (0%) -> snug around squishy (100%)
    oppGroup.position.y = -(1 - p) * 0.22;

    // Hinge gift box lid from open (-1.35 rad) smoothly shut (0 rad)!
    if (boxLidPivot) {
      boxLidPivot.rotation.x = -(1 - p) * 1.45;
    }

    // Hinge blind-bag top flap shut cleanly!
    if (blindFlapPivot) {
      blindFlapPivot.rotation.x = -(1 - p) * 1.65;
    }
  };

  buildAll(initialHalfExtents);

  return {
    group,
    fitShape: buildAll,
    setStyle: (style: PackageStyleId) => {
      currentStyle = style;
      applyVisibilityAndSeal();
    },
    setSealProgress: (progress: number) => {
      sealProgress = progress;
      applyVisibilityAndSeal();
    },
  };
}
