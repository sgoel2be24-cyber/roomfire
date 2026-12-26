import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { asset } from '../asset';
/** The title scene: an ordinary hallway at the moment someone steps out with their phone up. Centimetres. */
export function buildHall() {
  const root = new THREE.Group(); root.name = 'hall';
  const mat = (color: string, rough = .9, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, envMapIntensity: .5, ...extra });
  const wall = mat('#eef6f8'), trim = mat('#ffffff', .6), wood = mat('#c98f5f', .6), dark = mat('#26333d', .7), coral = mat('#ff5d4a', .7), floorM = mat('#d5dfe2', .28), leaf = mat('#4fa36a', .8), step = mat('#c9b8a2', .8);
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, cast = true) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = cast; b.receiveShadow = true; root.add(b); return b; };
  // Shell: floor with tile lines, side walls with door openings, far wall with a lit window.
  box(320, 4, 900, floorM, 0, -2, -400, false); for (let z = 0; z > -760; z -= 60) box(320, .3, .7, mat('#b9c8cd', .5), 0, .1, z, false); for (const x of [-60, 0, 60]) box(.7, .3, 800, mat('#b9c8cd', .5), x, .1, -380, false);
  box(6, 270, 260, wall, -133, 135, -40); box(6, 270, 330, wall, -133, 135, -505); box(6, 62, 90, wall, -133, 239, -215); box(6, 270, 420, wall, 133, 135, -130); box(6, 270, 240, wall, 133, 135, -560); box(6, 62, 100, wall, 133, 239, -390);
  box(320, 6, 900, wall, 0, 273, -400, false); box(272, 270, 6, wall, 0, 135, -680);
  for (const [x, z, l] of [[-129.5, -40, 260], [-129.5, -505, 330], [129.5, -130, 420], [129.5, -560, 240]]) box(1.6, 11, l, trim, x, 5.5, z);
  for (const [x, z, w] of [[-131, -215, 90], [131, -390, 100]]) { for (const s of [-1, 1]) box(10, 212, 6, trim, x, 106, z + s * (w / 2 + 2)); box(10, 7, w + 14, trim, x, 211, z); }
  box(92, 128, 3, new THREE.MeshBasicMaterial({ color: '#d9fbff', toneMapped: false }), 30, 150, -676, false); box(104, 6, 8, trim, 30, 84, -674); box(104, 6, 8, trim, 30, 217, -674); box(6, 134, 8, trim, -19, 150, -674); box(6, 134, 8, trim, 79, 150, -674); box(3, 128, 6, trim, 30, 150, -674);
  // Furniture that says "somebody's house".
  box(34, 74, 110, wood, 112, 37, -190); box(37, 3, 114, mat('#a9744a', .5), 111, 75.5, -190); for (const z of [-216, -165]) { box(1.4, 28, 46, mat('#d9a272', .6), 94.4, 50, z); box(2, 2.4, 9, dark, 93, 51, z); }
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(8, 6, 14, 24), coral); pot.position.set(110, 84, -222); pot.castShadow = true; root.add(pot);
  for (let i = 0; i < 13; i++) { const l = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), leaf), a = i * 2.4, r = 5 + (i % 4) * 2.6; l.scale.set(3.4, 11 + (i % 3) * 3, 1.2); l.position.set(110 + Math.cos(a) * r, 101 + (i % 5) * 3.4, -222 + Math.sin(a) * r); l.rotation.set(Math.sin(a) * .7, a, -Math.cos(a) * .7); l.castShadow = true; root.add(l); }
  for (const [y, z, h, w, c] of [[158, -160, 58, 44, coral], [166, -218, 40, 34, mat('#17a9b8', .7)], [140, -219, 0, 0, dark]] as [number, number, number, number, THREE.Material][]) if (h) { box(2.4, h + 6, w + 6, dark, 129, y, z); box(2.8, h, w, trim, 128.6, y, z); box(3.2, h * .56, w * .5, c, 128.3, y - h * .08, z); }
  box(24, 26, 84, trim, -118, 236, -92); box(3, 3, 70, mat('#b7c7cc'), -105, 226, -92);
  for (let i = 0; i < 6; i++) box(84, 17, 28, step, -92, 8.5 + i * 17 - (i ? 0 : 0), -470 - i * 28); const rail = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 220, 20), mat('#dce5e8', .3)); rail.position.set(-50, 142, -546); rail.rotation.x = -Math.atan2(17, 28) - Math.PI / 2 + Math.PI; rail.rotation.x = Math.PI / 2 + Math.atan2(17, 28); rail.castShadow = true; root.add(rail); for (let i = 0; i < 3; i++) box(4, 90, 4, trim, -50, 62 + i * 34, -484 - i * 56);
  box(92, 1.2, 210, coral, 4, .7, -300, false); box(82, 1.4, 200, mat('#ff8574', .95), 4, .8, -300, false);

  box(4, 260, 260, new THREE.MeshBasicMaterial({ color: '#ffcf9f' }), 300, 130, -390, false); box(260, 262, 4, mat('#ffd7ad', .9, { emissive: '#d98a4e', emissiveIntensity: .35 }), 262, 131, -474, false); box(170, 3, 240, mat('#d9a272', .6), 220, 0, -390, false); box(60, 78, 34, mat('#17a9b8', .8), 226, 39, -454); // the next room, warm and lit
  const shade = new THREE.Mesh(new THREE.ConeGeometry(24, 18, 40, 1, true), new THREE.MeshStandardMaterial({ color: '#16414c', side: THREE.DoubleSide, roughness: .6 })); shade.position.set(20, 232, -330); root.add(shade); const cord = new THREE.Mesh(new THREE.CylinderGeometry(.6, .6, 34), dark); cord.position.set(20, 256, -330); root.add(cord); const bulb = new THREE.Mesh(new THREE.SphereGeometry(8, 20, 16), new THREE.MeshBasicMaterial({ color: '#fff7e0', toneMapped: false })); bulb.position.set(20, 226, -330); root.add(bulb);
  const lamp = new THREE.SpotLight('#fff1d6', 62000, 700, 1.15, .7, 1.75); lamp.position.set(20, 262, -300); lamp.target.position.set(10, 0, -330); lamp.castShadow = true; lamp.shadow.mapSize.set(1024, 1024); lamp.shadow.camera.near = 20; lamp.shadow.bias = -.0006; lamp.shadow.normalBias = 1.2; lamp.shadow.radius = 5; root.add(lamp, lamp.target);
  const wash = new THREE.PointLight('#22cfe6', 15000, 700, 1.5); wash.position.set(-60, 120, -120); const far = new THREE.PointLight('#7fe4ff', 9000, 600, 1.5); far.position.set(20, 160, -600); const door = new THREE.PointLight('#ffb27a', 9000, 300, 1.5); door.position.set(190, 150, -390); root.add(wash, far, door);

  const rival = new THREE.Group(); rival.position.set(66, 0, -372); rival.rotation.y = -.16; root.add(rival);
  void asset('models/rival.glb').then(b => new GLTFLoader().parseAsync(b, '')).then(g => { g.scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75, envMapIntensity: .6 }); m.castShadow = m.receiveShadow = true; } }); rival.add(g.scene); });

  return {
    root,
    pose(cam: THREE.PerspectiveCamera, gun: THREE.Group, t: number, w: number, h: number, motion: number) {
      const wide = w > h, fov = wide ? 44 : 54; cam.fov = fov; cam.aspect = w / h; wide ? cam.setViewOffset(w, h, -w * .19, h * .02, w, h) : cam.setViewOffset(w, h, 0, h * .24, w, h); cam.updateProjectionMatrix();
      cam.position.set(4 + Math.sin(t * .35) * 3 * motion, 140 + Math.sin(t * .5) * 1.2 * motion, 0); cam.rotation.set(-.035, -.115 + Math.sin(t * .3) * .012 * motion, 0);
      const peek = Math.min(1, Math.max(0, (Math.sin(t * .42) + .72) * 1.6)); rival.position.x = 118 - 54 * (motion < 1 ? 1 : peek * peek * (3 - 2 * peek)); rival.rotation.z = (1 - peek) * -.05;
      gun.position.set(17, -17.5 + Math.sin(t * 1.2) * .3 * motion, -58).applyQuaternion(cam.quaternion).add(cam.position); gun.quaternion.copy(cam.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(.16, .34, .05)));
    },
  };
}
