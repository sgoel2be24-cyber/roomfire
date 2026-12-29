import { FilesetResolver, ObjectDetector } from '@mediapipe/tasks-vision';
import { clarity, inFront, signature } from './outfit';
import { outline } from './outline';
import type { Seen } from './aim';
/** Finds people off the main thread so the picture never stutters. Frames stay on the phone. */
let det: ObjectDetector | null = null, last = 0;
const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
async function make(base: string, model: Uint8Array, delegate: 'GPU' | 'CPU', wasm?: string) {
  const files = await FilesetResolver.forVisionTasks(base + 'mp', true); if (wasm) files.wasmBinaryPath = wasm;
  const d = await ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: model.slice(), delegate }, runningMode: 'VIDEO', scoreThreshold: 0.38, maxResults: 6, categoryAllowlist: ['person'],
    ...(delegate === 'GPU' ? { canvas: new OffscreenCanvas(320, 320) } : {}),
  });
  d.detectForVideo(new ImageData(320, 320), (last = 1)); // warm up here, so the first real shot is not the slow one
  return d;
}
self.onmessage = async (ev: MessageEvent) => {
  const m = ev.data;
  if (m.t === 'init') {
    try {
      const model = new Uint8Array(m.model); let how: 'GPU' | 'CPU' = m.cpu ? 'CPU' : 'GPU'; const wasm = m.wasm ? URL.createObjectURL(new Blob([m.wasm], { type: 'application/wasm' })) : undefined;
      try { det = await make(m.base, model, how, wasm); } catch (e) { if (how === 'CPU') throw e; how = 'CPU'; last = 0; det = await make(m.base, model, how, wasm); }
      post({ t: 'ready', how });
    } catch (e) { post({ t: 'fail', why: String((e as Error)?.message ?? e) }); }
    return;
  }
  if (m.t === 'frame' && det) {
    const img: ImageData = m.img, t0 = performance.now(); let found: Seen[] = [];
    try {
      last = Math.max(last + 1, Math.round(m.at));
      found = det.detectForVideo(img, last).detections.map(d => {
        const b = d.boundingBox!, box = { x: b.originX / img.width, y: b.originY / img.height, w: b.width / img.width, h: b.height / img.height, score: d.categories[0].score };
        return { box };
      });
      const all = found.map(f => f.box); for (const f of found) f.air = outline(img.data, img.width, img.height, f.box, all);
      if (m.sig) { for (const f of found) { const front = inFront(f.box, all); f.clear = clarity(f.box, front); if (f.clear) f.sig = signature(img.data, img.width, img.height, f.box, front) ?? undefined; } }
    } catch (e) { post({ t: 'error', why: String(e) }); }
    post({ t: 'found', found, at: m.at, ms: performance.now() - t0 });
  }
};
