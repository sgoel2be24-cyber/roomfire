/**
 * Turns a picture of a body or a face into a print: a short list of numbers that stays much the same for one person.
 * This file is only arithmetic on pixels; the models run in idworker.ts. A print cannot be turned back into a picture.
 */
export interface Picture { data: Uint8ClampedArray; width: number; height: number }
export type Point = [number, number];
export const BODY_W = 128, BODY_H = 256, HEAD = 160, FACE = 112;

/** Length one, so two prints compare by a plain product. */
export function unit(v: ArrayLike<number>): number[] { const a = Array.from(v), n = Math.hypot(...a) || 1; return a.map(x => x / n); }
/** -1..1: how much two prints point the same way. */
export const alike = (a: ArrayLike<number>, b: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** For the body model: colours centred the way it was trained, one plane per colour. */
export function bodyInput(p: Picture): Float32Array {
  const n = BODY_W * BODY_H, out = new Float32Array(n * 3), mean = [0.485, 0.456, 0.406], dev = [0.229, 0.224, 0.225];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[c * n + i] = (p.data[i * 4 + c] / 255 - mean[c]) / dev[c];
  return out;
}
/** For the face finder: blue, green, red, 0..255. */
export function headInput(p: Picture): Float32Array {
  const n = HEAD * HEAD, out = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[c * n + i] = p.data[i * 4 + 2 - c]; return out;
}
export interface Face { score: number; width: number; points: Point[] }
/** The clearest face in the finder's answer, with eyes, nose and corners of the mouth. */
export function bestFace(out: Record<string, ArrayLike<number>>, least = 0.6): Face | null {
  let best: Face | null = null;
  for (const s of [8, 16, 32]) {
    const cls = out['cls_' + s], obj = out['obj_' + s], box = out['bbox_' + s], kps = out['kps_' + s], side = HEAD / s, on = (v: number) => Math.min(1, Math.max(0, v));
    for (let i = 0; i < side * side; i++) {
      const score = Math.sqrt(on(cls[i]) * on(obj[i])); if (score < least || (best && score <= best.score)) continue;
      const c = i % side, r = Math.floor(i / side); best = { score, width: Math.exp(box[i * 4 + 2]) * s, points: Array.from({ length: 5 }, (_, k) => [(kps[i * 10 + k * 2] + c) * s, (kps[i * 10 + k * 2 + 1] + r) * s]) };
    }
  }
  return best;
}
/** Where the face model expects the eyes, nose and mouth. */
const PLACE: Point[] = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
/** For the face model: the face turned upright and scaled so its features sit where they should. */
export function faceInput(p: Picture, points: Point[]): Float32Array {
  const mid = (l: Point[], k: 0 | 1) => l.reduce((s, q) => s + q[k], 0) / l.length, tx = mid(PLACE, 0), ty = mid(PLACE, 1), sx = mid(points, 0), sy = mid(points, 1);
  let a = 0, b = 0, n = 0; PLACE.forEach(([u, v], i) => { const x = u - tx, y = v - ty, X = points[i][0] - sx, Y = points[i][1] - sy; a += x * X + y * Y; b += x * Y - y * X; n += x * x + y * y; }); a /= n; b /= n; // from model to picture
  const out = new Float32Array(FACE * FACE * 3), at = (x: number, y: number, c: number) => p.data[(Math.min(p.height - 1, Math.max(0, y)) * p.width + Math.min(p.width - 1, Math.max(0, x))) * 4 + c];
  for (let y = 0; y < FACE; y++) for (let x = 0; x < FACE; x++) {
    const X = sx + a * (x - tx) - b * (y - ty), Y = sy + b * (x - tx) + a * (y - ty), x0 = Math.floor(X), y0 = Math.floor(Y), f = X - x0, g = Y - y0;
    for (let c = 0; c < 3; c++) out[c * FACE * FACE + y * FACE + x] = (at(x0, y0, c) * (1 - f) + at(x0 + 1, y0, c) * f) * (1 - g) + (at(x0, y0 + 1, c) * (1 - f) + at(x0 + 1, y0 + 1, c) * f) * g;
  }
  return out;
}
/** 1 when the face looks straight at the camera, 0 when it is turned away: the nose sits between the eyes. */
export function facing(q: Point[]): number { const [r, l, n] = q, d = Math.hypot(l[0] - r[0], l[1] - r[1]) || 1, off = Math.abs((n[0] - (r[0] + l[0]) / 2) * (l[0] - r[0]) + (n[1] - (r[1] + l[1]) / 2) * (l[1] - r[1])) / (d * d); return Math.max(0, 1 - off * 2); }

/** How a player may look in a match: whole or only the top half, in lamp light, daylight or a dim hall, or smeared because someone moved. A scan learns them all from the same pictures. */
export const KINDS = ['full', 'top', 'warm', 'blur', 'topwarm', 'topblur', 'cool', 'dim'] as const;
export type Kind = typeof KINDS[number];
export interface Print { kind: Kind; print: number[] }
/** The part of a whole body that still shows above a sofa or close up. */
export const TOP = 0.52;
/** The same picture as it would look in that light, or that blurred. `top` kinds expect a picture of the top half. */
export function imagine(p: Picture, kind: Kind): Picture {
  const { data, width, height } = p, out = new Uint8ClampedArray(data.length);
  if (kind === 'blur' || kind === 'topblur') {
    const reach = width * 0.09, at = Array.from({ length: 7 }, (_, i) => Math.round((i / 3 - 1) * reach));
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) { let s = 0; for (const o of at) s += data[(y * width + Math.min(width - 1, Math.max(0, x + o))) * 4 + c]; out[(y * width + x) * 4 + c] = s / at.length; }
  } else {
    const k = kind === 'warm' || kind === 'topwarm' ? [1, 0.8, 0.56] : kind === 'cool' ? [0.78, 0.92, 1.06] : kind === 'dim' ? [0.55, 0.52, 0.46] : [1, 1, 1];
    for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) out[i + c] = data[i + c] * k[c];
  }
  return { data: out, width, height };
}
