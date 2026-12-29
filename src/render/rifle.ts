import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
/** The rifle, built from extruded sections. Centimetres; the bore runs along -z and y=0 is the middle of the handguard. */
type P = [number, number];
const rr = (w: number, h: number, r: number, cx = 0, cy = 0) => { const s = new THREE.Shape(), x = cx - w / 2, y = cy - h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; };
const poly = (pts: P[]) => { const s = new THREE.Shape(); pts.forEach((p, i) => i ? s.lineTo(...p) : s.moveTo(...p)); s.closePath(); return s; };
const dome = (w: number, base: number, wall: number, top: number) => { const s = new THREE.Shape(); s.moveTo(-w / 2, base); s.lineTo(w / 2, base); s.lineTo(w / 2, wall); s.bezierCurveTo(w / 2, top * 0.98, w * 0.28, top, 0, top); s.bezierCurveTo(-w * 0.28, top, -w / 2, top * 0.98, -w / 2, wall); s.closePath(); return s; };
/** Push a cross-section from z0 (near the player) to z1 (towards the muzzle), with soft edges that catch light. */
function sect(shape: THREE.Shape, z0: number, z1: number, bevel = 0.18) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: z0 - z1 - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0, z1 + bevel); return toCreasedNormals(g, 0.6);
}
const tube = (r: number, z0: number, z1: number, y = 0, x = 0, r2 = r, seg = 28) => { const g = new THREE.CylinderGeometry(r2, r, z0 - z1, seg); g.rotateX(-Math.PI / 2); g.translate(x, y, (z0 + z1) / 2); return g.toNonIndexed(); };
const side = (shape: THREE.Shape, w: number, x = 0, bevel = 0.15) => { // profile drawn as (forward, up)
  const g = new THREE.ExtrudeGeometry(shape, { depth: w - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 12 }); g.translate(0, 0, -w / 2 + bevel); g.rotateY(Math.PI / 2); g.translate(x, 0, 0); return toCreasedNormals(g, 0.6);
};
function merged(list: THREE.BufferGeometry[], shade: (x: number, y: number, z: number, ny: number) => number) {
  const g = mergeGeometries(list.map(q => { const n = q.index ? q.toNonIndexed() : q; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; }))!;
  const p = g.attributes.position, n = g.attributes.normal, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.fill(shade(p.getX(i), p.getY(i), p.getZ(i), n.getY(i)), i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
}
function grain() { // fine scratches and speckle, so light breaks up across flat metal
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!; g.fillStyle = '#8c8c8c'; g.fillRect(0, 0, 256, 256); let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 5200; i++) { const v = 90 + r() * 110 | 0; g.fillStyle = `rgba(${v},${v},${v},.35)`; g.fillRect(r() * 256, r() * 256, 1 + r() * 2, 1 + r() * 2); }
  for (let i = 0; i < 90; i++) { g.strokeStyle = `rgba(${r() > .5 ? '225,225,225' : '60,60,60'},${.12 + r() * .25})`; g.lineWidth = .5 + r() * .7; const x = r() * 256, y = r() * 256; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - .5) * 26, y + (r() - .5) * 60); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(0.09, 0.09); return t;
}
export const MUZZLE = new THREE.Vector3(0, 0.9, -61);
/** Where grenades leave the launcher under the barrel. */
export const TUBE = new THREE.Vector3(0, -4.9, -37);
export const SIGHT = new THREE.Vector3(0, 5.35, -49.5);

export function buildRifle() {
  const root = new THREE.Group(), tex = grain();
  const paint = new THREE.MeshStandardMaterial({ color: '#17c3cf', metalness: 0.35, roughness: 0.6, roughnessMap: tex, bumpMap: tex, bumpScale: 0.35, vertexColors: true, envMapIntensity: 1.1 });
  const metal = new THREE.MeshStandardMaterial({ color: '#394047', metalness: 0.85, roughness: 0.55, roughnessMap: tex, bumpMap: tex, bumpScale: 0.3, vertexColors: true });
  const rubber = new THREE.MeshStandardMaterial({ color: '#23282d', metalness: 0, roughness: 0.86, bumpMap: tex, bumpScale: 0.8, vertexColors: true });
  const white = new THREE.MeshStandardMaterial({ color: '#f2fbfc', metalness: 0, roughness: 0.55, vertexColors: true });
  const a: THREE.BufferGeometry[] = [], b: THREE.BufferGeometry[] = [], c: THREE.BufferGeometry[] = [], w: THREE.BufferGeometry[] = [];

  // Receiver: body, domed cover with pressed ribs, side rails, bolt and handle.
  a.push(sect(rr(4.3, 5.4, .5, 0, -.9), 38, 8, .22), sect(dome(4.1, 1.5, 2.3, 3.95), 35.5, 9.5, .3));
  for (const z of [32.6, 28.6, 24.6, 20.6]) a.push(sect(dome(4.2, 1.7, 2.4, 4.08), z, z - .9, .14));
  a.push(sect(dome(4.5, 1.3, 2.3, 4.05), 38.4, 35.2, .35));
  b.push(sect(rr(.5, .7, .12, 2.28, .75), 34, 12, .1), sect(rr(.5, .7, .12, -2.28, .75), 34, 12, .1));
  b.push(sect(rr(.25, 1.5, .1, 2.2, 1.9), 23, 13.5, .06), tube(.42, 16.4, 15.5, 1.9, 3.2)); { const h = new THREE.CapsuleGeometry(.42, 1.7, 6, 14); h.rotateZ(Math.PI / 2); h.translate(3.15, 1.95, 15.6); b.push(h.toNonIndexed()); }
  for (const z of [33, 24, 12]) for (const x of [-2.18, 2.18]) { const g = new THREE.CylinderGeometry(.36, .36, .16, 16); g.rotateZ(Math.PI / 2); g.translate(x, -1.6, z); b.push(g.toNonIndexed()); }
  // Rear sight: ramp, leaf and a real notch, with two white dots.
  b.push(side(poly([[-8.6, 1.9], [-1.2, 1.9], [-1.2, 3.1], [-3.2, 4.15], [-7.2, 4.35], [-8.6, 3.7]]), 3.2));
  b.push(sect(poly([[-1.35, 4.0], [1.35, 4.0], [1.35, 5.2], [.42, 5.2], [.3, 4.72], [-.3, 4.72], [-.42, 5.2], [-1.35, 5.2]]), 6.9, 6.2, .06));
  for (const x of [-.86, .86]) { const g = new THREE.CircleGeometry(.19, 16); g.translate(x, 4.8, 6.94); w.push(g.toNonIndexed()); }
  a.push(sect(rr(4.6, 5, .5, 0, -.4), 8.6, .6, .28));
  // Handguard: lower shell with grip ridges, upper shell with vents.
  a.push(sect(rr(4.5, 3.9, 1.15, 0, -.85), 1, -23.5, .35), sect(dome(3.9, .9, 1.6, 3.2), .4, -22.6, .32));
  for (let i = 0; i < 5; i++) a.push(sect(rr(4.78, 3.0, 1.2, 0, -1.05), -12 - i * 2.2, -12.9 - i * 2.2, .22));
  for (let i = 0; i < 4; i++) for (const x of [-1, 1]) { const g = sect(rr(.24, 1.0, .1, x * 1.86, 2.0), -2.8 - i * 4.8, -6 - i * 4.8, .05); c.push(g); }
  for (let i = 0; i < 4; i++) c.push(sect(rr(.95, .22, .1, 0, 3.18), -3.2 - i * 4.8, -6.4 - i * 4.8, .05));
  // Front end: collar, gas tube, barrel, sight tower with hood, muzzle brake.
  b.push(sect(rr(4.2, 4.6, .9, 0, .2), -23, -25.2, .3), tube(.98, -25, -38, 2.2), tube(1.02, -25, -56, .9), sect(rr(2.4, 3.6, .7, 0, 1.6), -36.5, -40.5, .3));
  b.push(sect(rr(2.2, 2.6, .7, 0, 1.0), -46.8, -51.6, .3), sect(poly([[-.95, 2], [.95, 2], [.55, 4.0], [-.55, 4.0]]), -47.8, -51.2, .16));
  { const hood = new THREE.TorusGeometry(1.22, .17, 10, 28, Math.PI * 1.36); hood.rotateZ(-Math.PI * .18); for (const z of [-48.6, -49.4, -50.2]) { const g = hood.clone(); g.translate(0, 5.05, z); b.push(g.toNonIndexed()); } }
  b.push(tube(.17, 0, .001, 0, 0)); { const post = new THREE.CylinderGeometry(.15, .24, 1.7, 14); post.translate(0, 4.5, -49.5); b.push(post.toNonIndexed()); const dot = new THREE.SphereGeometry(.2, 14, 10); dot.translate(0, SIGHT.y - .05, -49.4); w.push(dot.toNonIndexed()); }
  a.push(tube(1.5, -54, -60.4, .9, 0, 1.42)); b.push(tube(1.56, -53.6, -54.6, .9)); for (const z of [-55.6, -57.2, -58.8]) for (const x of [-1, 1]) c.push(sect(rr(.6, .9, .2, x * 1.25, 1.5), z, z - .9, .05)); c.push(tube(.85, -60.38, -60.46, .9));
  // Grenade launcher under the barrel, in front of the hand.
  b.push(tube(2.05, -20, -36, -4.9), sect(rr(2.6, 2.2, .6, 0, -2.9), -22, -26, .25), sect(rr(2.6, 2.2, .6, 0, -2.4), -32, -35, .25)); a.push(tube(2.35, -20, -23.5, -4.9), tube(2.3, -34.2, -36.4, -4.9)); c.push(tube(1.7, -36.4, -36.5, -4.9));
  // Below the line: magazine, grip, stock. Mostly hidden, seen on the title screen and while reloading.
  const mag = new THREE.Shape(); mag.moveTo(-14.5, -3); mag.quadraticCurveTo(-13.4, -12, -7, -20.5); mag.lineTo(-1.4, -17.4); mag.quadraticCurveTo(-7, -10.5, -7.6, -3); mag.closePath(); const magGeo = [side(mag, 2.7, 0, .3)]; for (let i = 0; i < 4; i++) { const r = side(poly([[-13.5 + i * 1.5, -7 - i * 3.1], [-13.1 + i * 1.6, -7.9 - i * 3.1], [-8 + i * 1.35, -6.7 - i * 2.75], [-8.2 + i * 1.35, -5.9 - i * 2.75]]), 3.0, 0, .12); magGeo.push(r); }
  c.push(side(poly([[-27.6, -3.2], [-22.6, -3.2], [-25.6, -13.4], [-30.6, -12.4]]), 3, 0, .5), side(poly([[-38, 1.4], [-60, .4], [-61, -8.6], [-57, -8.8], [-38, -3.4]]), 3.4, 0, .5));

  // Darker towards the player, like the depth falloff in a real sight picture.
  const fall = (_x: number, y: number, z: number, ny: number) => (0.3 + 0.7 * THREE.MathUtils.smoothstep(-z, -36, 14)) * (0.5 + 0.5 * THREE.MathUtils.clamp(ny * .6 + .6, 0, 1)) * (y < -2.4 ? .7 : 1);
  root.add(new THREE.Mesh(merged(a, fall), paint), new THREE.Mesh(merged(b, fall), metal), new THREE.Mesh(merged(c, fall), rubber), new THREE.Mesh(merged(w, () => 1), white));
  const magMesh = new THREE.Mesh(merged(magGeo, fall), metal); root.add(magMesh);
  return { root, mag: magMesh, paint };
}
