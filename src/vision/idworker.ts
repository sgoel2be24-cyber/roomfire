import * as ort from 'onnxruntime-web/wasm';
import { bestFace, BODY_H, BODY_W, bodyInput, FACE, faceInput, facing, HEAD, headInput, imagine, unit, type Kind, type Picture, type Print } from './prints';
/** Makes body and face prints on the phone, away from the person finder so neither waits for the other. Pictures end here. */
let body: ort.InferenceSession, finder: ort.InferenceSession, face: ort.InferenceSession;
const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
async function run(s: ort.InferenceSession, x: Float32Array, dims: number[]) { const r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, dims) }); return Object.fromEntries(s.outputNames.map(n => [n, r[n].data as Float32Array])); }
const print = async (s: ort.InferenceSession, x: Float32Array, dims: number[]) => unit(Object.values(await run(s, x, dims))[0]);
export interface IdJob { id: number; at: number; body: Picture; half: boolean; /** During a scan: the top half, and which other kinds of print to make from these two. */ top?: Picture; learn?: Kind[]; /** The head from the same picture, if a face print is wanted. `scale` is camera pixels per pixel of it. */ head?: Picture; scale: number }
export interface IdAnswer { id: number; at: number; print: number[]; half: boolean; learned?: Print[]; face?: number[]; facing?: number }
self.onmessage = async (ev: MessageEvent) => {
  const m = ev.data;
  if (m.t === 'init') {
    try {
      ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error'; const make = (b: ArrayBuffer) => ort.InferenceSession.create(new Uint8Array(b), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      body = await make(m.body); finder = await make(m.finder); face = await make(m.face);
      await print(body, new Float32Array(3 * BODY_H * BODY_W), [1, 3, BODY_H, BODY_W]); post({ t: 'ready' });
    } catch (e) { post({ t: 'fail', why: String((e as Error)?.message ?? e) }); }
    return;
  }
  if (m.t !== 'who') return;
  const t0 = performance.now(), found: IdAnswer[] = [];
  try {
    for (const j of m.jobs as IdJob[]) {
      const a: IdAnswer = { id: j.id, at: j.at, half: j.half, print: await print(body, bodyInput(j.body), [1, 3, BODY_H, BODY_W]) };
      if (j.top) { a.learned = []; for (const kind of j.learn ?? []) a.learned.push({ kind, print: await print(body, bodyInput(imagine(kind.startsWith('top') ? j.top : j.body, kind)), [1, 3, BODY_H, BODY_W]) }); }
      if (j.head) {
        const f = bestFace(await run(finder, headInput(j.head), [1, 3, HEAD, HEAD]));
        if (f && f.width * j.scale >= 15 && facing(f.points) >= 0.35) { a.face = await print(face, faceInput(j.head, f.points), [1, 3, FACE, FACE]); a.facing = facing(f.points); }
      }
      found.push(a);
    }
  } catch (e) { post({ t: 'error', why: String(e) }); }
  post({ t: 'found', found, ms: performance.now() - t0 });
};
