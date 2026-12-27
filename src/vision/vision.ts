import { magnify, Tracker, type Box, type Seen } from './aim';
import { asset, wasmPacked } from '../asset';
import { similarity, vote } from './outfit';
/** Owns the camera and the person finder. Pictures are only ever looked at on this phone. */
const SIZE = 320;
export class Vision {
  readonly video = document.createElement('video'); readonly tracker = new Tracker(); ready = false; failed = ''; progress = 0; how = ''; ms = 0; running = false; known: Record<string, number[][]> = {}; wantSig = false; private z = 1; private sentZoom = 1; onProgress: () => void = () => {};
  private worker?: Worker; private busy = false; private sentAt = 0; private canvas = document.createElement('canvas'); private g: CanvasRenderingContext2D; private stream?: MediaStream;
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
  private hear(m: { t: string; how?: string; why?: string; at: number; ms: number; found: Seen[] }) {
    if (m.t === 'ready') { this.ready = true; this.how = m.how!; this.progress = 1; this.onProgress(); }
    else if (m.t === 'fail') { this.failed = m.why!; this.onProgress(); }
    else if (m.t === 'found') {
      this.busy = false; this.ms = this.ms ? this.ms * .9 + m.ms * .1 : m.ms; if (!this.running) return;
      if (this.sentZoom !== this.z) for (const f of m.found) f.box = magnify(f.box, this.z / this.sentZoom); // zoomed while the finder was busy
      this.tracker.took(performance.now() - m.at); this.tracker.update(m.found, m.at); for (const t of this.tracker.tracks) if (t.seen === m.at && t.sig) {
        if (t.prev && similarity(t.prev, t.sig) < .6) { t.votes = {}; t.weight = 0; t.name = undefined; } // someone else stepped into this spot
        t.prev = t.sig; vote(t, t.sig, this.known, t.clear);
      }
    }
  }
  /** Call every frame; sends the middle square of the picture whenever the finder is free. */
  pump(now: number) {
    const v = this.video; if (!this.running || !this.ready || v.readyState < 2 || !v.videoWidth) return;
    if (this.busy && now - this.sentAt < 1500) return; if (now - this.sentAt < 40) return;
    const side = Math.min(v.videoWidth, v.videoHeight) / this.z; this.sentZoom = this.z; this.g.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, SIZE, SIZE);
    const img = this.g.getImageData(0, 0, SIZE, SIZE); this.busy = true; this.sentAt = now; this.worker!.postMessage({ t: 'frame', img, at: now, sig: this.wantSig }, [img.data.buffer]);
  }
  /** Detector box to screen pixels. */
  toScreen(b: Box, scale: number) { const k = Math.min(this.video.videoWidth, this.video.videoHeight) / this.z * scale; return { x: innerWidth / 2 + (b.x - .5) * k, y: innerHeight / 2 + (b.y - .5) * k, w: b.w * k, h: b.h * k }; }
}
