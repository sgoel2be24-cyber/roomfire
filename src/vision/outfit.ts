import { headHeight, type Box } from './aim';
/** Tells players apart by what they wear: colour histograms of the top and the legs. No faces, nothing leaves the match. */
const HUES = 12, GREYS = 5, BINS = HUES + GREYS;
export const SIG_LEN = BINS * 2;

function histogram(px: Uint8ClampedArray, W: number, H: number, x0: number, y0: number, x1: number, y1: number): number[] | null {
  const X0 = Math.max(0, Math.round(x0 * W)), X1 = Math.min(W, Math.round(x1 * W)), Y0 = Math.max(0, Math.round(y0 * H)), Y1 = Math.min(H, Math.round(y1 * H));
  if (X1 - X0 < 2 || Y1 - Y0 < 2) return null;
  const h = new Array(BINS).fill(0), step = Math.max(1, Math.floor(Math.min(X1 - X0, Y1 - Y0) / 16)); let n = 0;
  for (let y = Y0; y < Y1; y += step) for (let x = X0; x < X1; x += step) {
    const i = (y * W + x) * 4, r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
    const max = Math.max(r, g, b), c = max - Math.min(r, g, b), sat = max ? c / max : 0;
    const vivid = Math.min(1, Math.max(0, (sat - 0.12) / 0.25)) * Math.min(1, max / 0.25); // near-black hue is noise
    if (vivid > 0) {
      const hue = ((max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4) / 6) * HUES;
      const a = Math.floor(hue) % HUES, f = hue - Math.floor(hue); h[a] += vivid * (1 - f); h[(a + 1) % HUES] += vivid * f;
    }
    const v = Math.min(GREYS - 1.001, Math.pow(max, 0.7) * (GREYS - 1)), q = Math.floor(v), f = v - q;
    h[HUES + q] += (1 - vivid) * (1 - f); h[HUES + q + 1] += (1 - vivid) * f; n++;
  }
  return n ? h.map(v => v / n) : null;
}
export function signature(px: Uint8ClampedArray, W: number, H: number, b: Box): number[] | null {
  const head = headHeight(b), cx = b.x + b.w / 2, full = b.h / b.w > 1.9;
  const top = histogram(px, W, H, cx - b.w * 0.24, b.y + head * 1.15, cx + b.w * 0.24, full ? b.y + b.h * 0.5 : b.y + b.h * 0.95);
  if (!top) return null;
  const legs = full && b.y + b.h < 1.02 ? histogram(px, W, H, cx - b.w * 0.2, b.y + b.h * 0.58, cx + b.w * 0.2, b.y + b.h * 0.88) : null;
  return [...top, ...(legs ?? new Array(BINS).fill(-1))].map(v => Math.round(v * 1000) / 1000);
}
const bhatta = (a: number[], b: number[], o: number) => { let s = 0; for (let i = 0; i < BINS; i++) s += Math.sqrt(Math.max(0, a[o + i]) * Math.max(0, b[o + i])); return s; };
/** 0..1. Legs count only when both looks show them. */
export function similarity(a: number[], b: number[]): number {
  const top = bhatta(a, b, 0), legs = a[BINS] >= 0 && b[BINS] >= 0;
  return legs ? top * 0.68 + bhatta(a, b, BINS) * 0.32 : top;
}
export function average(sigs: number[][]): number[] {
  const out: number[] = [];
  for (let i = 0; i < SIG_LEN; i++) { const v = sigs.map(s => s[i]).filter(x => x >= 0); out.push(v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length * 1000) / 1000 : -1); }
  return out;
}
export const validSig = (s: unknown): s is number[] => Array.isArray(s) && s.length === SIG_LEN && s.every(v => typeof v === 'number' && v >= -1 && v <= 1.01);

/** Pick who a body is. One other player: it must be them. Otherwise best match, with elimination for the unscanned. */
export function identify(votes: Record<string, number>, others: string[], known: Record<string, number[]>): { id: string | null; sure: boolean } {
  if (others.length === 1) return { id: others[0], sure: true };
  const ranked = others.filter(id => known[id] && id in votes).map(id => [id, votes[id]] as const).sort((a, b) => b[1] - a[1]);
  const unscanned = others.filter(id => !known[id]);
  if (unscanned.length === 1 && (!ranked[0] || ranked[0][1] < 0.72)) return { id: unscanned[0], sure: false };
  if (!ranked[0] || ranked[0][1] < 0.55) return { id: null, sure: false };
  return { id: ranked[0][0], sure: !ranked[1] || ranked[0][1] - ranked[1][1] > 0.05 };
}
export function vote(votes: Record<string, number>, sig: number[], known: Record<string, number[]>) {
  for (const id in known) { const s = similarity(sig, known[id]); votes[id] = id in votes ? votes[id] * 0.7 + s * 0.3 : s; }
}
