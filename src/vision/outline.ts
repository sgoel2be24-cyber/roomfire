import type { Box } from './aim';
/**
 * Which parts of a person's box are only the room behind them: beside the neck, under an arm, between the legs.
 * Each cell is compared with the wall just outside the box at the same height, and with anyone else standing there.
 * Where that cannot be told, the cell counts as the person.
 */
export const COLS = 12, ROWS = 20, AIR = 1, SOMEONE = 2;
type Dot = [number, number, number];
const apart = (a: Dot, b: Dot) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** One entry per cell, row by row: AIR, SOMEONE else showing past them, or 0 for the person. Undefined when the person is too small in the picture to tell. */
export function outline(px: Uint8ClampedArray, W: number, H: number, b: Box, all: Box[]): Uint8Array | undefined {
  if (b.w * W < 16 || b.h * H < 24) return undefined;
  const others = all.filter(o => o !== b), air = new Uint8Array(COLS * ROWS);
  /** Average colour of a small patch, or null outside the picture. */
  const patch = (x: number, y: number, rx: number, ry: number): Dot | null => {
    let r = 0, g = 0, l = 0, n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = Math.round((x + i * rx) * W), Y = Math.round((y + j * ry) * H); if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const k = (Y * W + X) * 4; r += px[k]; g += px[k + 1]; l += px[k + 2]; n++; }
    return n > 4 ? [r / n, g / n, l / n] : null;
  };
  const cw = b.w / COLS, ch = b.h / ROWS, standing = b.h / b.w > 1.9;
  const hips: Dot[] = []; if (standing) for (const v of [0.56, 0.61]) for (const f of [0.38, 0.5, 0.62]) { const p = patch(b.x + b.w * f, b.y + b.h * v, cw * 0.3, ch * 0.3); if (p) hips.push(p); }
  for (let row = 0; row < ROWS; row++) {
    const y = b.y + (row + 0.5) * ch, wall: Dot[] = [];
    for (const f of [-0.28, -0.18, -0.1, 1.1, 1.18, 1.28]) { const x = b.x + b.w * f; if (others.some(o => x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h)) continue; const p = patch(x, y, cw * 0.3, ch * 0.3); if (p) wall.push(p); }
    const cells = Array.from({ length: COLS }, (_, c) => patch(b.x + (c + 0.5) * cw, y, cw * 0.3, ch * 0.3)), legs = standing && row >= ROWS * 0.62, core = legs ? hips : cells.slice(4, 8).filter(c => !!c); // the gap between the legs is no guide to their colour
    const near = others.filter(o => y > o.y && y < o.y + o.h && o.x < b.x + b.w && o.x + o.w > b.x).map(o => {
      const seen = [0.3, 0.4, 0.5, 0.6, 0.7].map(f => o.x + o.w * f).filter(x => x < b.x || x > b.x + b.w).map(x => patch(x, y, cw * 0.3, ch * 0.3)).filter(p => !!p); return { o, seen };
    }).filter(n => n.seen.length);
    if (!wall.length && !near.length) continue;
    cells.forEach((c, i) => {
      if (!c || !core.length || (!legs && i > 3 && i < 8)) return; // above the legs the middle is always the person
      const room = Math.min(...wall.map(w => apart(c, w))), body = Math.min(...core.map(w => apart(c, w)));
      if (room < 30 && room < body * 0.6) air[row * COLS + i] = AIR;
      else { const x = b.x + (i + 0.5) * cw; for (const { o, seen } of near) if (x > o.x && x < o.x + o.w) { const d = Math.min(...seen.map(w => apart(c, w))); if (d < 40 && d < body * 0.6) air[row * COLS + i] = SOMEONE; } }
    });
  }
  return air;
}
/** What is at this point of the picture: the person (0), AIR or SOMEONE. */
export const cellAt = (air: Uint8Array, b: Box, x: number, y: number) => {
  const c = Math.floor((x - b.x) / b.w * COLS), r = Math.floor((y - b.y) / b.h * ROWS);
  return c >= 0 && r >= 0 && c < COLS && r < ROWS ? air[r * COLS + c] : 0;
};
