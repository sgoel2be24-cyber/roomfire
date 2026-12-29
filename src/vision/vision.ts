import { headHeight, isHalf, magnify, Tracker, type Box, type Seen, type Track } from './aim';
import { asset, wasmPacked } from '../asset';
import { DH, Drift, DW, grey } from './drift';
import type { IdAnswer, IdJob } from './idworker';
import { BODY_H, BODY_W, HEAD, TOP, type Kind, type Picture } from './prints';
import { faceHelps, look, meet, type Known } from './who';
/** Owns the camera and the person finder. Pictures are only ever looked at on this phone. */
const SIZE = 320, SHARP = 720;
const snapshot = (width: number, height: number, read = false) => { const g = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: read })!; g.imageSmoothingQuality = 'high'; return g; };
export class Vision {
  readonly video = document.createElement('video'); readonly tracker = new Tracker(); ready = false; failed = ''; progress = 0; how = ''; ms = 0; running = false; known: Record<string, Known> = {};
  /** Body and face prints: 'off' where they are not used or did not load, and then clothes decide alone. */
  prints: 'off' | 'loading' | 'ready' = 'off'; printMs = 0; scanFace = false; scanning = false; private turn = 0;
  wantSig = false; private z = 1; private sentZoom = 1; onProgress: () => void = () => {};
  private worker?: Worker; private busy = false; private sentAt = 0; private ids?: Worker; private asking = 0; private sharp = snapshot(SHARP, SHARP); private small = { body: snapshot(BODY_W, BODY_H, true), head: snapshot(HEAD, HEAD, true) }; private canvas = document.createElement('canvas'); private g: CanvasRenderingContext2D; private stream?: MediaStream;
  constructor() {
    Object.assign(this.video, { muted: true, playsInline: true, autoplay: true }); this.video.setAttribute('playsinline', ''); this.video.className = 'feed'; document.body.append(this.video);
    this.canvas.width = this.canvas.height = SIZE; this.g = this.canvas.getContext('2d', { willReadFrequently: true })!;
  }
  get zoom() { return this.z; }
  set zoom(z: number) { this.tracker.zoom(z / this.z); this.z = z; }
  /** Must be called from a tap. */
  async camera() {
    if (this.stream?.getVideoTracks()[0]?.readyState === 'live') return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot open the camera here. Open the game over https.');
    const size = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    try { this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, ...size } }); }
    catch (e) { const n = (e as Error).name; throw new Error(n === 'NotAllowedError' ? (window.claude ? 'The game needs the camera. Allow it and tap again. If nothing asked you, open this page in Safari or Chrome instead of the Claude app.' : 'The game needs the camera. Allow it, then tap again.') : n === 'NotFoundError' ? 'No camera found on this device.' : 'The camera is busy. Close other camera apps and try again.'); }
    this.video.srcObject = this.stream; await this.video.play().catch(() => {});
    this.stream.getVideoTracks()[0].addEventListener('ended', () => { this.stream = undefined; });
  }
  stop() { this.running = false; this.stream?.getTracks().forEach(t => t.stop()); this.stream = undefined; this.video.srcObject = null; this.tracker.clear(); }
  /** A phone call or app switch can kill the camera; pick it up again on return. */
  async revive() { if (this.stream && this.stream.getVideoTracks()[0]?.readyState !== 'live') { this.stream = undefined; await this.camera().catch(() => {}); } else if (this.stream && this.video.paused) await this.video.play().catch(() => {}); }

  async load() {
    try {
      const total = 7254339 + (wasmPacked ? 13793942 : 0); let base = 0; const step = (got: number) => { this.progress = Math.min(.95, (base + got) / total * .95); this.onProgress(); };
      const model = await asset('models/person.tflite', step); base = 7254339; const wasm = wasmPacked ? await asset('mp/vision_wasm_module_internal.wasm', step) : undefined;
      const w = this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      w.onerror = e => { this.failed = e.message || 'worker'; this.onProgress(); };
      w.onmessage = e => this.hear(e.data);
      const cpu = new URLSearchParams(location.search).has('cpu');
      w.postMessage({ t: 'init', base: new URL('./', document.baseURI).href, model, wasm, cpu }, wasm ? [model, wasm] : [model]);
    } catch (e) { this.failed = String((e as Error).message ?? e); this.onProgress(); }
  }
  wantPrints = true;
  /** After the person finder, so the game can be opened and joined without waiting for these. */
  private async loadPrints() {
    if (this.ids) return; this.prints = 'loading'; const off = () => { this.prints = 'off'; this.ids?.terminate(); this.onProgress(); };
    try {
      const w = this.ids = new Worker(new URL('./idworker.ts', import.meta.url), { type: 'module' }); w.onerror = off;
      w.onmessage = e => { const m = e.data; if (m.t === 'ready') { this.prints = 'ready'; this.onProgress(); } else if (m.t === 'fail') { console.warn('No body prints:', m.why); off(); } else if (m.t === 'found') this.hearPrints(m.found, m.ms); };
      const [body, finder, face] = await Promise.all(['body', 'facefinder', 'face'].map(n => asset(`models/${n}.onnx`))); w.postMessage({ t: 'init', body, finder, face }, [body, finder, face]);
    } catch (e) { console.warn('No body prints:', e); off(); }
  }
  private hearPrints(found: IdAnswer[], ms: number) {
    this.asking = 0; this.printMs = this.printMs ? this.printMs * .8 + ms * .2 : ms;
    for (const a of found) { const t = this.tracker.tracks.find(q => q.id === a.id); if (!t) continue; meet(t, a.print, a.face, a.half); t.fresh = a; }
  }
  /** Ask who is who, from the sharp copy of the picture the finder just answered for: first whoever has no print yet, then whoever is under the crosshair. */
  private ask(at: number) {
    const now = performance.now(); if (this.prints !== 'ready' || (this.asking && now - this.asking < 4000)) return;
    const mid = (t: Track) => Math.hypot(t.box.x + t.box.w / 2 - .5, t.box.y + t.box.h / 2 - .5) < Math.max(t.box.w, .15) ? 0 : 1;
    const l = this.tracker.tracks.filter(t => t.seen === at && t.clear >= .3).sort((a, b) => (a.prints ? 1 : 0) - (b.prints ? 1 : 0) || mid(a) - mid(b) || a.prints - b.prints).slice(0, this.scanning ? 1 : 2); if (!l.length) return;
    let faces = 0;
    const jobs = l.map(t => {
      const b = t.box, h = headHeight(b), side = h * 1.7, j: IdJob = { id: t.id, at, half: isHalf(b), body: this.cut('body', b), scale: side * Math.min(this.video.videoWidth, this.video.videoHeight) / this.sentZoom / HEAD };
      if (!faces && (this.scanning ? this.scanFace : faceHelps(t, this.known)) && b.y > -.02 && now - t.faceAt > (this.scanning ? 0 : t.faces > 2 ? 2000 : 350)) { faces++; t.faceAt = now; j.head = this.cut('head', { ...b, x: b.x + b.w / 2 - side / 2, y: b.y - side * .15, w: side, h: side }); }
      if (this.scanning) { j.top = this.cut('body', { ...b, h: b.h * (isHalf(b) ? 0.7 : TOP) }); const more: Kind[] = ['warm', 'topwarm', 'blur', 'topblur', 'cool', 'dim']; j.learn = ['top', more[this.turn++ % 6], more[this.turn++ % 6]]; }
      return j;
    });
    this.asking = now; this.ids!.postMessage({ t: 'who', jobs }, jobs.flatMap(j => [j.body, j.head, j.top].flatMap(p => p ? [p.data.buffer] : [])));
  }
  private cut(what: 'body' | 'head', b: Box): Picture { const g = this.small[what], { width, height } = g.canvas; g.fillStyle = '#777'; g.fillRect(0, 0, width, height); g.drawImage(this.sharp.canvas, b.x * SHARP, b.y * SHARP, b.w * SHARP, b.h * SHARP, 0, 0, width, height); return g.getImageData(0, 0, width, height); }

  private hear(m: { t: string; how?: string; why?: string; at: number; ms: number; found: Seen[] }) {
    if (m.t === 'ready') { if (this.wantPrints) void this.loadPrints(); this.ready = true; this.how = m.how!; this.progress = 1; this.onProgress(); }
    else if (m.t === 'fail') { this.failed = m.why!; this.onProgress(); }
    else if (m.t === 'found') {
      this.busy = false; this.ms = this.ms ? this.ms * .9 + m.ms * .1 : m.ms; if (!this.running) return;
      if (this.sentZoom !== this.z) for (const f of m.found) f.box = magnify(f.box, this.z / this.sentZoom); // zoomed while the finder was busy
      this.tracker.took(performance.now() - m.at); this.tracker.update(m.found, m.at); for (const t of this.tracker.tracks) if (t.seen === m.at && t.sig) {
        look(t, t.sig, this.known, t.clear);
      }
      if (this.wantSig && this.sentZoom === this.z) this.ask(m.at);
    }
  }
  /** Call every frame; sends the middle square of the picture whenever the finder is free. */
  pump(now: number) {
    const v = this.video; if (!this.running || !this.ready || v.readyState < 2 || !v.videoWidth) return;
    if (this.busy && now - this.sentAt < 1500) return; if (now - this.sentAt < 40) return;
    const side = Math.min(v.videoWidth, v.videoHeight) / this.z; this.sentZoom = this.z; this.g.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, SIZE, SIZE);
    const img = this.g.getImageData(0, 0, SIZE, SIZE); if (this.wantSig && this.prints === 'ready') this.sharp.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, SHARP, SHARP);
    this.busy = true; this.sentAt = now; this.worker!.postMessage({ t: 'frame', img, at: now, sig: this.wantSig }, [img.data.buffer]);
  }
  private turned?: Drift; private tiny = snapshot(DW, DH, true); private shown = -1;
  /** How far the room has moved across the picture since the first call, in camera pixels. Call it every frame while something has to stay in place, then `settle`. */
  drift(): [number, number] {
    const v = this.video, d = this.turned ??= new Drift(); if (v.readyState >= 2 && v.currentTime !== this.shown) { this.shown = v.currentTime; this.tiny.drawImage(v, 0, 0, DW, DH); d.feed(grey(this.tiny.getImageData(0, 0, DW, DH).data)); }
    return [d.x * v.videoWidth / DW, d.y * v.videoHeight / DH];
  }
  settle() { this.turned = undefined; }
  /** Camera pixels from the middle to a place in the detector's square. */
  spot(x: number, y: number) { const side = Math.min(this.video.videoWidth, this.video.videoHeight) / this.z; return { x: .5 + x / side, y: .5 + y / side }; }
  /** Detector box to screen pixels. */
  toScreen(b: Box, scale: number) { const k = Math.min(this.video.videoWidth, this.video.videoHeight) / this.z * scale; return { x: innerWidth / 2 + (b.x - .5) * k, y: innerHeight / 2 + (b.y - .5) * k, w: b.w * k, h: b.h * k }; }
}
