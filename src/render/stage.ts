import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { asset } from '../asset';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildRifle, MUZZLE, SIGHT } from './rifle';
import { buildHall } from './hall';

const FEED = /* glsl */ `
uniform sampler2D feed; uniform vec2 cover, res; uniform float flash, hurt, low, dead, shield, time, has; uniform vec3 tint; varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y); }
void main(){
  vec2 q=vUv-.5, uv=q*cover+.5; float asp=res.x/res.y; vec2 s=vec2(q.x*asp,q.y);
  vec3 c = has>.5 ? texture2D(feed,uv).rgb : vec3(.05,.07,.09);
  float l=dot(c,vec3(.3,.59,.11));
  // Muzzle light: pale walls take the rifle's colour, dark things stay dark.
  float d=length((s-vec2(-.05,.03))*vec2(.62,.9)); float g=flash*(exp(-d*d*3.2)*.85+.32)*(.8+.4*n(s*2.+time));
  vec3 lit=c*mix(vec3(1.),tint*1.55+.12,clamp(g,0.,1.)) + tint*l*g*.35; c=mix(c,lit,step(.001,g)); c+=tint*flash*exp(-dot(s-vec2(0,.02),s-vec2(0,.02))*42.)*.8;
  // Hits: red closes in from the edges and leaves the middle readable.
  float e=smoothstep(.16,.78,length(s*vec2(.72,1.1))+.16*(n(s*3.+7.)-.5)); float r=clamp(max(hurt,low*(.75+.25*sin(time*5.)))*e*1.25,0.,1.);
  c=mix(c,c*vec3(.98,.34,.32)+vec3(.30,.02,.02),r);
  float sh=smoothstep(.5,1.02,length(s*vec2(.86,1.5))); c=mix(c,mix(c,vec3(1.),.75),sh*shield);
  c=mix(c,vec3(l)*vec3(.42,.47,.52),dead);
  gl_FragColor=vec4(c,1.); }`;

type Spring = { p: number; v: number };
const spring = (s: Spring, to: number, k: number, d: number, dt: number) => { s.v += ((to - s.p) * k - s.v * d) * dt; s.p += s.v * dt; };
const ease = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);

/** Everything drawn in 3D: the camera picture with its light effects, and the rifle in your hands. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer; private cam = new THREE.PerspectiveCamera(46, 1, 1, 3000); private scene = new THREE.Scene(); private bg = new THREE.Scene(); private bgCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private feed: THREE.ShaderMaterial; private tex: THREE.VideoTexture | null = null; private video: HTMLVideoElement | null = null;
  private gun = new THREE.Group(); private arm = new THREE.Group(); private rifle = buildRifle(); private armMats: THREE.MeshStandardMaterial[] = [];
  private flashA: THREE.Sprite; private muzzleLight = new THREE.PointLight('#17c3cf', 0, 260, 1.6); private sun = new THREE.DirectionalLight('#fff', 2.1); private hemi = new THREE.HemisphereLight('#ffffff', '#8b8f98', 1.15);
  private kick: Spring = { p: 0, v: 0 }; private pitch: Spring = { p: 0, v: 0 }; private roll: Spring = { p: 0, v: 0 }; private sx: Spring = { p: 0, v: 0 }; private sy: Spring = { p: 0, v: 0 }; private up: Spring = { p: 0, v: 0 }; private z: Spring = { p: 1, v: 0 };
  private turn = { x: 0, y: 0, at: 0 }; private bob = 0; private step = 0; private color = new THREE.Color('#17c3cf'); private last = performance.now(); private flash = 0; private hurt = 0; private dead = 0; private reloadAt = -1; private reloadFor = 1; private shake = 0;
  private sparks: THREE.Points; private sparkV: THREE.Vector3[] = []; private sparkLife = 0; private shells: { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3; life: number }[] = []; private nextShell = 0;
  private hall = buildHall(); private light = 1; private sample = 0; private probe = document.createElement('canvas');
  mode: 'title' | 'game' | 'camera' = 'title'; armed = true; alive = true; health = 1; shielded = false; zoom = 1; reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(canvas: HTMLCanvasElement) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1; r.autoClear = false; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    this.feed = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: FEED,
      uniforms: { feed: { value: null }, cover: { value: new THREE.Vector2(1, 1) }, res: { value: new THREE.Vector2(1, 1) }, flash: { value: 0 }, hurt: { value: 0 }, low: { value: 0 }, dead: { value: 0 }, shield: { value: 0 }, time: { value: 0 }, has: { value: 0 }, tint: { value: this.color } } });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.feed); quad.frustumCulled = false; this.bg.add(quad);

    const pm = new THREE.PMREMGenerator(r), env = pm.fromScene(new RoomEnvironment(), 0.03).texture; this.scene.environment = env; this.scene.environmentIntensity = 0.5;
    this.sun.position.set(-30, 60, 25); this.scene.add(this.sun, this.hemi, this.gun, this.hall.root); this.hall.root.visible = false;
    this.gun.add(this.rifle.root, this.arm, this.muzzleLight); this.muzzleLight.position.copy(MUZZLE).add(new THREE.Vector3(0, 3, -6)); this.arm.position.set(0, 0, -9.5);
    void asset('models/hand.glb').then(b => new GLTFLoader().parseAsync(b, '')).then(g => {
      g.scene.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return; const name = m.name.toLowerCase(), glove = name.includes('glove');
        const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: glove ? 0.82 : 0.62, metalness: 0, color: '#fff' }); m.material = mat; if (!glove) { this.armMats.push(mat); mat.userData.k = name.includes('cuff') ? 0.8 : 1.9; } });
      this.arm.add(g.scene); this.setColor('#' + this.color.getHexString());
    });
    const glow = star(); this.flashA = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthTest: false, transparent: true, toneMapped: false })); this.flashA.position.copy(MUZZLE).add(new THREE.Vector3(0, 0, -2)); this.flashA.visible = false; this.gun.add(this.flashA);
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(26 * 3), 3)); this.sparks = new THREE.Points(pg, new THREE.PointsMaterial({ size: 5, map: dot(), blending: THREE.AdditiveBlending, transparent: true, depthTest: false, toneMapped: false })); this.sparks.visible = false; this.sparks.frustumCulled = false; this.scene.add(this.sparks); for (let i = 0; i < 26; i++) this.sparkV.push(new THREE.Vector3());
    const sg = new THREE.CylinderGeometry(.34, .34, 1.9, 12), sm = new THREE.MeshStandardMaterial({ color: '#d8a748', metalness: 1, roughness: 0.3 }); for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(sg, sm); m.visible = false; this.scene.add(m); this.shells.push({ m, v: new THREE.Vector3(), w: new THREE.Vector3(), life: 0 }); }
    this.probe.width = this.probe.height = 8;
    addEventListener('resize', () => this.resize()); this.resize();
  }
  resize() { const w = innerWidth, h = innerHeight; this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); this.renderer.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  setVideo(v: HTMLVideoElement | null) { this.tex?.dispose(); this.video = v; this.tex = v ? new THREE.VideoTexture(v) : null; if (this.tex) { this.tex.colorSpace = THREE.NoColorSpace; this.tex.generateMipmaps = false; } this.feed.uniforms.feed.value = this.tex; }
  setColor(hex: string) { this.color.set(hex); this.rifle.paint.color.set(hex); this.muzzleLight.color.set(hex); (this.flashA.material as THREE.SpriteMaterial).color.set(hex).lerp(new THREE.Color('#fff'), 0.55); (this.sparks.material as THREE.PointsMaterial).color.set(hex).lerp(new THREE.Color('#fff'), 0.35); for (const m of this.armMats) m.color.set(hex).multiplyScalar(m.userData.k); }

  fire() {
    this.kick.v += 62; this.pitch.v += 1.15 + Math.random() * .4; this.roll.v += (Math.random() - .5) * 1.5; this.flash = 1; this.flashA.visible = true; this.flashA.material.rotation = Math.random() * 6.3; this.flashA.scale.setScalar(15 + Math.random() * 7);
    const s = this.shells[this.nextShell++ % this.shells.length]; s.m.visible = true; s.life = .7; this.gun.updateMatrixWorld(); s.m.position.set(2.8, 1.8, 17).applyMatrix4(this.gun.matrixWorld); s.v.set(42 + Math.random() * 26, 44 + Math.random() * 22, 6 + Math.random() * 12); s.w.set(Math.random() * 20, Math.random() * 20, 12); s.m.rotation.set(1.4, 0, .4);
  }
  reload(ms: number) { this.reloadAt = performance.now(); this.reloadFor = ms; }
  damage(amount: number) { this.hurt = Math.min(1, this.hurt + .35 + amount / 45); this.shake = Math.min(1, this.shake + .5); }
  spark(head: boolean) { const p = this.sparks.geometry.attributes.position as THREE.BufferAttribute; for (let i = 0; i < 26; i++) { p.setXYZ(i, 0, 0, -150); const a = Math.random() * 6.3, v = (head ? 130 : 85) * (.35 + Math.random()); this.sparkV[i].set(Math.cos(a) * v, Math.sin(a) * v + 20, (Math.random() - .5) * 60); } p.needsUpdate = true; this.sparkLife = 1; }
  /** Phone turning speed in degrees a second; the rifle lags behind it a touch. */
  swing(yaw: number, pitch: number, jolt: number) { this.turn.x = THREE.MathUtils.clamp(yaw, -260, 260); this.turn.y = THREE.MathUtils.clamp(pitch, -260, 260); this.turn.at = performance.now(); this.bob = Math.min(1, Math.max(this.bob * .985, jolt / 7)); }
  /** Pixels on screen per pixel of video, with the picture filling the screen. */
  scale() { const v = this.video; return v?.videoWidth ? Math.max(innerWidth / v.videoWidth, innerHeight / v.videoHeight) * this.z.p : 1; }

  frame(now = performance.now()) {
    const dt = Math.min(.05, (now - this.last) / 1000), t = now / 1000; this.last = now; const u = this.feed.uniforms, title = this.mode === 'title';
    spring(this.z, this.zoom, 260, 30, dt); const v = this.video; u.has.value = v?.videoWidth && v.readyState >= 2 ? 1 : 0;
    if (v?.videoWidth) { const s = this.scale(); u.cover.value.set(innerWidth / s / v.videoWidth, innerHeight / s / v.videoHeight); if (now - this.sample > 400 && v.readyState >= 2) { this.sample = now; this.meter(v); } }
    this.flash *= Math.exp(-dt * (this.flash > .5 ? 9 : 12)); if (this.flash < .01) this.flash = 0; this.hurt *= Math.exp(-dt * 2.1); this.shake *= Math.exp(-dt * 7); this.dead += ((this.alive ? 0 : 1) - this.dead) * Math.min(1, dt * 6);
    u.flash.value = this.flash; u.hurt.value = this.hurt; u.low.value = this.alive && this.health < .5 ? Math.pow(1 - this.health * 2, 1.2) * .7 : 0; u.dead.value = this.dead; u.shield.value += ((this.shielded ? 1 : 0) - u.shield.value) * Math.min(1, dt * 8); u.time.value = t % 1000; u.res.value.set(innerWidth, innerHeight);
    this.muzzleLight.intensity = this.flash * 9000; if (this.flash < .45) this.flashA.visible = false; (this.flashA.material as THREE.SpriteMaterial).opacity = this.flash;

    // Rifle pose: sight tip on the exact centre of the screen, receiver filling the lower middle.
    const live = now - this.turn.at < 200, m = this.reduced ? .25 : 1; spring(this.kick, 0, 420, 26, dt); spring(this.pitch, 0, 300, 22, dt); spring(this.roll, 0, 260, 20, dt);
    spring(this.sx, live ? this.turn.x * .00030 : 0, 90, 14, dt); spring(this.sy, live ? this.turn.y * .00026 : 0, 90, 14, dt); spring(this.up, this.armed ? 0 : 1, 60, 15, dt); this.bob *= Math.exp(-dt * .8); this.step += dt * (3 + this.bob * 7);
    let rl = 0, handOff = 0, magDrop = 0; if (this.reloadAt >= 0) { const k = (now - this.reloadAt) / this.reloadFor; if (k >= 1) this.reloadAt = -1; else { rl = ease(0, .16, k) * (1 - ease(.8, 1, k)); handOff = ease(.1, .3, k) * (1 - ease(.62, .82, k)); magDrop = ease(.14, .36, k) * (1 - ease(.46, .64, k)); } }
    const breathe = Math.sin(t * 1.3) * .06 * m, bx = Math.sin(this.step) * this.bob * .5 * m, by = -Math.abs(Math.cos(this.step)) * this.bob * .5 * m, g = this.gun; g.rotation.order = 'YXZ';
    if (title) this.hall.pose(this.cam, g, t, innerWidth, innerHeight, m);
    else { this.cam.clearViewOffset(); this.cam.position.set(0, 0, 0); this.cam.rotation.set((Math.random() - .5) * this.shake * .02, (Math.random() - .5) * this.shake * .02, 0); const fov = innerWidth > innerHeight ? 46 : 62; if (this.cam.fov !== fov) { this.cam.fov = fov; this.cam.updateProjectionMatrix(); }
      const tilt = .062, yaw = -.030; g.rotation.set(tilt + this.pitch.p * .055 + this.sy.p - rl * .12 - this.up.p * .5, yaw + this.sx.p + rl * .28, this.roll.p * .05 + rl * .62 + this.sx.p * 1.2);
      // Solve the position so the sight tip lands on the view axis whatever the angle.
      const s = SIGHT.clone().applyEuler(new THREE.Euler(tilt, yaw, 0, 'YXZ')); g.position.set(-s.x + bx, -s.y - .55 + breathe + by - rl * 5 - this.up.p * 24, -47 + this.kick.p); }
    this.arm.position.set(-handOff * 5, -handOff * 13, -9.5 + handOff * 14); this.arm.rotation.set(0, 0, -handOff * .3); this.rifle.mag.position.y = -magDrop * 24;

    if (this.sparkLife > 0) { this.sparkLife -= dt * 3.2; const p = this.sparks.geometry.attributes.position as THREE.BufferAttribute; for (let i = 0; i < 26; i++) { const q = this.sparkV[i]; q.y -= 260 * dt; p.setXYZ(i, p.getX(i) + q.x * dt, p.getY(i) + q.y * dt, p.getZ(i) + q.z * dt); } p.needsUpdate = true; (this.sparks.material as THREE.PointsMaterial).opacity = Math.max(0, this.sparkLife); }
    this.sparks.visible = this.sparkLife > 0;
    for (const s of this.shells) if (s.life > 0) { s.life -= dt; s.v.y -= 330 * dt; s.m.position.addScaledVector(s.v, dt); s.m.rotation.x += s.w.x * dt; s.m.rotation.z += s.w.z * dt; if (s.life <= 0) s.m.visible = false; }

    this.hall.root.visible = title; g.visible = this.mode !== 'camera'; this.hemi.intensity = title ? .55 : .7 * this.light; this.sun.intensity = title ? .5 : 1.9 * this.light;
    this.renderer.clear(); if (!title) this.renderer.render(this.bg, this.bgCam); this.renderer.clearDepth(); this.renderer.render(this.scene, this.cam);
  }
  /** Match the rifle's lighting to the room you are standing in. */
  private meter(v: HTMLVideoElement) { try { const g = this.probe.getContext('2d', { willReadFrequently: true })!; g.drawImage(v, 0, 0, 8, 8); const d = g.getImageData(0, 0, 8, 8).data; let r = 0, gg = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; } const n = d.length / 4 * 255, l = (r * .3 + gg * .59 + b * .11) / n; const want = THREE.MathUtils.clamp(.45 + l * 1.15, .5, 1.35); this.light += (want - this.light) * .35; this.scene.environmentIntensity = .5 * this.light; const k = Math.max(r, gg, b, 1); this.hemi.color.setRGB(.6 + .4 * r / k, .6 + .4 * gg / k, .6 + .4 * b / k); } catch { /* not readable yet */ } }
}
function star() { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!; g.translate(128, 128); const r = g.createRadialGradient(0, 0, 0, 0, 0, 120); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.16, 'rgba(255,255,255,.75)'); r.addColorStop(.4, 'rgba(255,255,255,.16)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(-128, -128, 256, 256); g.globalCompositeOperation = 'lighter'; for (let i = 0; i < 6; i++) { g.save(); g.rotate(i / 6 * 6.283 + (i % 2) * .16); const L = i % 2 ? 80 : 122, k = g.createLinearGradient(0, 0, L, 0); k.addColorStop(0, 'rgba(255,255,255,.95)'); k.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = k; g.beginPath(); g.moveTo(0, -13); g.quadraticCurveTo(L * .4, -5, L, 0); g.quadraticCurveTo(L * .4, 5, 0, 13); g.fill(); g.restore(); } return new THREE.CanvasTexture(c); }
function dot() { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(.35, 'rgba(255,255,255,.8)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); }
