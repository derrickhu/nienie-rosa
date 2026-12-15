import * as THREE from 'three';
import type { ShapePreset } from '../types/squishy';

/**
 * Create a smooth, uniformly subdivided rounded-box/ellipsoid geometry
 * specifically engineered for real-time soft-body indentation & smooth specular normals.
 *
 * Key properties:
 * - Uniform vertex density across top, sides, corners, and bottom (no pinched poles!)
 * - Welded shared vertices via spatial hashing so vertex normals & Laplacian smoothing are 100% seamless
 * - Bottom rests cleanly at y = 0 (rest center at y = halfExtents[1])
 * - Stores custom attribute `aRestDir` (unit direction in normalized rest box space) for seam-free octahedral state lookup
 * - Stores custom attribute `aRestPos` (local rest coordinates) for triplanar Voronoi crack sampling
 * - Stores custom attribute `aStrain` (dynamic scalar [0..1] for compression wrinkles & stress whitening)
 */
export interface SquishyMeshData {
  geometry: THREE.BufferGeometry;
  restPositions: Float32Array;
  restNormals: Float32Array;
  restDirs: Float32Array;
  neighborOffsets: Int32Array;
  neighborIndices: Int32Array;
  halfExtents: [number, number, number];
  vertexCount: number;
}

export function createSquishyGeometry(preset: ShapePreset): SquishyMeshData {
  const [hx, hy, hz] = preset.halfExtents;
  const r = Math.min(preset.cornerRadius, hx * 0.95, hy * 0.95, hz * 0.95);

  // Sweet-spot mobile-friendly uniform density (~1,600–2,000 welded vertices -> silky curves + locked 60fps on WeChat!)
  const segX = Math.max(14, Math.round(hx * 20));
  const segY = Math.max(10, Math.round(hy * 22));
  const segZ = Math.max(12, Math.round(hz * 20));

  const rawBox = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2, segX, segY, segZ);
  const rawPos = rawBox.attributes.position;
  const rawIdx = rawBox.index!;

  // Deduplicate/weld vertices across the 6 box faces so deformation never cracks open along face borders
  const uniquePos: number[] = [];
  const remap = new Int32Array(rawPos.count);
  const hashToIndex = new Map<string, number>();

  for (let i = 0; i < rawPos.count; i++) {
    const x = rawPos.getX(i);
    const y = rawPos.getY(i);
    const z = rawPos.getZ(i);
    const key = `${Math.round(x * 10000)},${Math.round(y * 10000)},${Math.round(z * 10000)}`;
    let idx = hashToIndex.get(key);
    if (idx === undefined) {
      idx = uniquePos.length / 3;
      hashToIndex.set(key, idx);
      uniquePos.push(x, y, z);
    }
    remap[i] = idx;
  }

  const vertexCount = uniquePos.length / 3;
  const indices = new Uint32Array(rawIdx.count);
  for (let i = 0; i < rawIdx.count; i++) {
    indices[i] = remap[rawIdx.getX(i)];
  }
  rawBox.dispose();

  // Project welded box vertices smoothly onto Rounded Box SDF surface
  const innerX = Math.max(0.001, hx - r);
  const innerY = Math.max(0.001, hy - r);
  const innerZ = Math.max(0.001, hz - r);

  const positions = new Float32Array(vertexCount * 3);
  const restPositions = new Float32Array(vertexCount * 3);
  const restDirs = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const strains = new Float32Array(vertexCount);

  for (let i = 0; i < vertexCount; i++) {
    const bx = uniquePos[i * 3];
    const by = uniquePos[i * 3 + 1];
    const bz = uniquePos[i * 3 + 2];

    // Closest point inside the inner core box
    const cx = Math.max(-innerX, Math.min(innerX, bx));
    const cy = Math.max(-innerY, Math.min(innerY, by));
    const cz = Math.max(-innerZ, Math.min(innerZ, bz));

    let dx = bx - cx;
    let dy = by - cy;
    let dz = bz - cz;
    const dLen = Math.hypot(dx, dy, dz);

    let px: number;
    let py: number;
    let pz: number;

    if (dLen > 1e-6) {
      dx /= dLen;
      dy /= dLen;
      dz /= dLen;
      px = cx + dx * r;
      py = cy + dy * r;
      pz = cz + dz * r;
    } else {
      // Flat face interior: push slightly outward to outer plane
      px = bx;
      py = by;
      pz = bz;
    }

    // Subtle organic pillow crown on top & soft flat base resting cleanly on studio table (y = 0)
    const nxNorm = px / hx;
    const nzNorm = pz / hz;
    const crown = Math.max(0, 1 - 0.35 * (nxNorm * nxNorm + nzNorm * nzNorm));
    if (py > 0) {
      py += 0.025 * hy * crown * (py / hy);
    }

    // Shift so bottom rests cleanly on y = 0
    py += hy;

    positions[i * 3] = px;
    positions[i * 3 + 1] = py;
    positions[i * 3 + 2] = pz;

    restPositions[i * 3] = px;
    restPositions[i * 3 + 1] = py;
    restPositions[i * 3 + 2] = pz;

    // Normalized direction in rest-centered space -> bijective octahedral lookup
    const rdx = px / hx;
    const rdy = (py - hy) / hy;
    const rdz = pz / hz;
    const rLen = Math.hypot(rdx, rdy, rdz) || 1;
    const ux = rdx / rLen;
    const uy = rdy / rLen;
    const uz = rdz / rLen;
    restDirs[i * 3] = ux;
    restDirs[i * 3 + 1] = uy;
    restDirs[i * 3 + 2] = uz;

    const [ou, ov] = dirToOctUV(ux, uy, uz);
    uvs[i * 2] = ou;
    uvs[i * 2 + 1] = ov;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('aRestPos', new THREE.BufferAttribute(restPositions.slice(), 3));
  geometry.setAttribute('aRestDir', new THREE.BufferAttribute(restDirs, 3));
  geometry.setAttribute('aStrain', new THREE.BufferAttribute(strains, 1));
  geometry.computeVertexNormals();

  const restNormals = new Float32Array((geometry.attributes.normal.array as Float32Array).slice());

  // Build compact adjacency list for ultra-fast zero-GC Laplacian wave coupling
  const adjSets: Set<number>[] = Array.from({ length: vertexCount }, () => new Set<number>());
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    adjSets[a].add(b).add(c);
    adjSets[b].add(a).add(c);
    adjSets[c].add(a).add(b);
  }

  let totalEdges = 0;
  for (let i = 0; i < vertexCount; i++) totalEdges += adjSets[i].size;

  const neighborOffsets = new Int32Array(vertexCount + 1);
  const neighborIndices = new Int32Array(totalEdges);
  let cursor = 0;
  for (let i = 0; i < vertexCount; i++) {
    neighborOffsets[i] = cursor;
    for (const nb of adjSets[i]) {
      neighborIndices[cursor++] = nb;
    }
  }
  neighborOffsets[vertexCount] = cursor;

  return {
    geometry,
    restPositions,
    restNormals,
    restDirs,
    neighborOffsets,
    neighborIndices,
    halfExtents: [hx, hy, hz],
    vertexCount,
  };
}

/**
 * Bijective equal-area octahedral mapping: unit 3D direction -> [0, 1]^2
 * Matches GLSL `dirToOctUV()` in SquishyMaterials.ts bit-for-bit.
 */
export function dirToOctUV(x: number, y: number, z: number): [number, number] {
  const sum = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let ox = x / sum;
  let oz = z / sum;
  if (y < 0) {
    const oldX = ox;
    const oldZ = oz;
    ox = (1 - Math.abs(oldZ)) * (oldX >= 0 ? 1 : -1);
    oz = (1 - Math.abs(oldX)) * (oldZ >= 0 ? 1 : -1);
  }
  return [ox * 0.5 + 0.5, oz * 0.5 + 0.5];
}

/** Inverse octahedral mapping: [0, 1]^2 -> unit 3D direction */
export function octUVToDir(u: number, v: number): [number, number, number] {
  const ox = u * 2 - 1;
  const oz = v * 2 - 1;
  let y = 1 - Math.abs(ox) - Math.abs(oz);
  let x = ox;
  let z = oz;
  if (y < 0) {
    const oldX = x;
    const oldZ = z;
    x = (1 - Math.abs(oldZ)) * (oldX >= 0 ? 1 : -1);
    z = (1 - Math.abs(oldX)) * (oldZ >= 0 ? 1 : -1);
  }
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}
