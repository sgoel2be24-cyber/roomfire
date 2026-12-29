/**
 * Works out how far the camera has turned by watching the picture itself, so a grenade in the air stays put in the room while the phone moves.
 * It needs no motion sensor, which not every browser offers. Works on a tiny grey copy of the picture.
 */
export const DW = 64, DH = 36;
const REACH_X = 14, REACH_Y = 9;
export function grey(px: ArrayLike<number>): Float32Array {
  const n = px.length / 4, g = new Float32Array(n); let sum = 0; for (let i = 0; i < n; i++) sum += g[i] = px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11;
  for (let i = 0; i < n; i++) g[i] -= sum / n; return g; // without the average, a change of brightness is no movement
}
/** Where the picture `a` is found again in `b`: the shift in pixels, finer than one, that makes them match best. */
export function shift(a: Float32Array, b: Float32Array): [number, number] {
  const cost = (dx: number, dy: number) => {
    let s = 0, n = 0; for (let y = Math.max(0, -dy); y < Math.min(DH, DH - dy); y++) for (let x = Math.max(0, -dx); x < Math.min(DW, DW - dx); x++) { s += Math.abs(a[y * DW + x] - b[(y + dy) * DW + x + dx]); n++; }
    return s / n + 0.02 * Math.hypot(dx, dy); // on a bare wall, assume the phone was held still
  };
  let best = Infinity, X = 0, Y = 0; for (let dy = -REACH_Y; dy <= REACH_Y; dy++) for (let dx = -REACH_X; dx <= REACH_X; dx++) { const c = cost(dx, dy); if (c < best) { best = c; X = dx; Y = dy; } }
  const fine = (l: number, r: number) => { const d = l + r - 2 * best; return d > 1e-6 ? Math.max(-0.5, Math.min(0.5, (l - r) / 2 / d)) : 0; };
  return [X + (Math.abs(X) < REACH_X ? fine(cost(X - 1, Y), cost(X + 1, Y)) : 0), Y + (Math.abs(Y) < REACH_Y ? fine(cost(X, Y - 1), cost(X, Y + 1)) : 0)];
}
/** Adds the shifts up. Compares with one key picture for as long as it is still in view, so small errors do not pile up. */
export class Drift {
  x = 0; y = 0; private key?: Float32Array; private kx = 0; private ky = 0;
  feed(g: Float32Array) {
    if (!this.key) { this.key = g; return; } const [dx, dy] = shift(this.key, g); this.x = this.kx + dx; this.y = this.ky + dy;
    if (Math.abs(dx) > REACH_X * 0.4 || Math.abs(dy) > REACH_Y * 0.4) { this.key = g; this.kx = this.x; this.ky = this.y; }
  }
}
