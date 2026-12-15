import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const dishPosition = new THREE.Vector2(-1.10, -2.35);
export const mintPosition = new THREE.Vector2(2.05, -1.91);
export const berryPosition = new THREE.Vector2(1.91, -1.55);

// Fixed tabletop props share a single draw call. They stay outside the
// work area and never enter the squishy's hit test or the physics simulation.
export function createPastryStillLife() {
  const parts: THREE.BufferGeometry[] = [];
  function add(geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number) {
    const tint = new THREE.Color(color);
    const position = geo.getAttribute('position');
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) tint.toArray(colors, i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.translate(x, y, z);
    parts.push(geo);
  }
  function lathe(profile: number[][]) {
    return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 32);
  }

  const { x, y: z } = dishPosition;
  const dish = lathe([[0,0],[.34,0],[.42,.03],[.535,.16],[.54,.19],
    [.52,.21],[.50,.20],[.46,.15],[.36,.09],[0,.09]]);
  add(dish, '#fff0d3', x, 0, z);
  add(new THREE.TorusGeometry(.512,.014,8,44).rotateX(Math.PI/2), '#ef887e', x,.21,z);
  const colors = ['#ff8f98', '#9ed7bd', '#ffd077', '#e0b0db', '#fffbef'];
  for (let i = 0; i < 23; i++) {
    const a = 2.4*i, r = .077 * Math.sqrt(i);
    const candy = new THREE.SphereGeometry(.071, 12, 8).scale(1.21,.84,.86).rotateY(a*.7);
    add(candy,colors[i%colors.length],x + Math.cos(a)*r,.15 + (.36-r)*.38,z + Math.sin(a)*r);
  }

  function macaron(cx: number, cz: number, color: string) {
    const shell = [[0,0],[.15,0],[.187,.015],[.19,.034],[.18,.044],[.19,.055],
      [.177,.088],[.13,.115],[.06,.128],[0,.13]];
    add(lathe(shell),color,cx,.17,cz);
    add(lathe(shell).rotateX(Math.PI),color,cx,.13,cz);
    add(new THREE.CylinderGeometry(.177,.177,.05,28),'#ffefcb',cx,.15,cz);
  }
  macaron(mintPosition.x, mintPosition.y, '#94d3b6');
  macaron(berryPosition.x, berryPosition.y, '#ff9b9c');
  const combined = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return new THREE.Mesh(combined, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .48 }));
}
