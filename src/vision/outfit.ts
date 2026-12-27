import { headHeight, type Box } from './aim';
/**
 * Tells players apart by what they wear. A look is a colour histogram of the top and one of the legs. No faces, nothing leaves the match.
 * Each half has every hue in dark, middle and light (navy is not sky blue), then greys from black to white.
 */
const HUES = 12, TONES = 3, GREYS = 5, HALF = HUES * TONES + GREYS, OLD_HALF = HUES + GREYS;
export const LOOK_LEN = HALF * 2, SIG_LEN = OLD_HALF * 2;
/** A scan keeps this many looks: front, side and back. */
export const VIEWS = 3;

function histogram(px: Uint8ClampedArray, W: number, H: number, x0: number, y0: number, x1: number, y1: number, front: Box[]): number[] | null {
  const X0 = Math.max(0, Math.round(x0 * W)), X1 = Math.min(W, Math.round(x1 * W)), Y0 = Math.max(0, Math.round(y0 * H)), Y1 = Math.min(H, Math.round(y1 * H));
  if (X1 - X0 < 2 || Y1 - Y0 < 2) return null;
  const h = new Array(HALF).fill(0), step = Math.max(1, Math.floor(Math.min(X1 - X0, Y1 - Y0) / 16)); let n = 0, all = 0;
  for (let y = Y0; y < Y1; y += step) for (let x = X0; x < X1; x += step) {
    all++; if (front.length && front.some(o => covers(o, x / W, y / H))) continue;
    const i = (y * W + x) * 4, r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
    const max = Math.max(r, g, b), c = max - Math.min(r, g, b), sat = max ? c / max : 0;
    const vivid = Math.min(1, Math.max(0, (sat - 0.12) / 0.25)) * Math.min(1, max / 0.25); // near-black hue is noise
    if (vivid > 0) {
      const hue = ((max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4) / 6) * HUES;
      const a = Math.floor(hue) % HUES, f = hue - Math.floor(hue), light = Math.min(TONES - 1.001, Math.pow(0.3 * r + 0.59 * g + 0.11 * b, 0.7) * (TONES - 1)), t = Math.floor(light), u = light - t;
      for (const [k, w] of [[a, vivid * (1 - f)], [(a + 1) % HUES, vivid * f]]) { h[k * TONES + t] += w * (1 - u); h[k * TONES + t + 1] += w * u; }
    }
    const v = Math.min(GREYS - 1.001, Math.pow(max, 0.7) * (GREYS - 1)), q = Math.floor(v), f = v - q, o = HUES * TONES;
    h[o + q] += (1 - vivid) * (1 - f); h[o + q + 1] += (1 - vivid) * f; n++;
  }
  return n > all * 0.12 && n > 5 ? h.map(v => v / n) : null;
}
/** What this person wears, leaving out whatever is hidden behind the people in `front`. */
export function signature(px: Uint8ClampedArray, W: number, H: number, b: Box, front: Box[] = []): number[] | null {
  const head = headHeight(b), cx = b.x + b.w / 2, full = b.h / b.w > 1.9;
  const top = histogram(px, W, H, cx - b.w * 0.24, b.y + head * 1.15, cx + b.w * 0.24, full ? b.y + b.h * 0.5 : b.y + b.h * 0.95, front);
  if (!top) return null;
  const legs = full && b.y + b.h < 1.02 ? histogram(px, W, H, cx - b.w * 0.2, b.y + b.h * 0.58, cx + b.w * 0.2, b.y + b.h * 0.88, front) : null;
  return [...top, ...(legs ?? new Array(HALF).fill(-1))];
}
/** The people standing in front of this one: feet lower in the picture means nearer. */
export const inFront = (b: Box, all: Box[]) => all.filter(o => {
  const feet = o.y + o.h - b.y - b.h; if (o === b || feet < -0.01 || (feet < 0.01 && o.w * o.h <= b.w * b.h)) return false;
  return Math.min(b.x + b.w, o.x + o.w) > Math.max(b.x, o.x) && Math.min(b.y + b.h, o.y + o.h) > Math.max(b.y, o.y);
});
/** How far to trust the clothes in this box, 0..1: less when the person is far off, half out of the picture or partly covered. */
export function clarity(b: Box, front: Box[]): number {
  let open = 0; for (let i = 0; i < 12; i++) { const x = b.x + b.w * (0.26 + 0.48 * (i + 0.5) / 12); if (x >= 0 && x <= 1 && !front.some(o => covers(o, x, b.y + b.h * 0.35))) open++; }
  return open / 12 * Math.min(1, Math.max(0.25, b.w / 0.12)) * (b.y > 0.015 ? 1 : 0.6);
}
const covers = (o: Box, x: number, y: number) => x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h;

/** The same half without light and dark: what older versions of the game send and understand. */
const flat = (s: number[], half: number) => {
  if (s.length !== LOOK_LEN) return s.slice(half * OLD_HALF, (half + 1) * OLD_HALF);
  const o = half * HALF; if (s[o] < 0) return new Array(OLD_HALF).fill(-1);
  return [...Array.from({ length: HUES }, (_, h) => s[o + h * TONES] + s[o + h * TONES + 1] + s[o + h * TONES + 2]), ...s.slice(o + HUES * TONES, o + HALF)];
};
export const oldSig = (look: number[]) => [...flat(look, 0), ...flat(look, 1)].map(v => Math.round(v * 1000) / 1000);
const overlap = (a: number[], b: number[]) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.sqrt(Math.max(0, a[i]) * Math.max(0, b[i])); return s; };
/** Half the score ignores brightness, so walking into a darker room costs little. */
const halfAlike = (a: number[], b: number[], half: number) => {
  const plain = overlap(flat(a, half), flat(b, half)); if (a.length !== LOOK_LEN || b.length !== LOOK_LEN) return plain;
  return plain * 0.5 + overlap(a.slice(half * HALF, (half + 1) * HALF), b.slice(half * HALF, (half + 1) * HALF)) * 0.5;
};
const hasLegs = (s: number[]) => s[s.length / 2] >= 0;
/** 0..1. Legs count only when both looks show them. */
export function similarity(a: number[], b: number[]): number {
  const top = halfAlike(a, b, 0);
  return hasLegs(a) && hasLegs(b) ? top * 0.68 + halfAlike(a, b, 1) * 0.32 : top;
}
/** How well a look fits a scanned player from whichever side fits best. */
export const fit = (sig: number[], views: number[][]) => Math.max(0, ...views.map(v => similarity(sig, v)));
export function average(sigs: number[][]): number[] {
  return Array.from({ length: sigs[0]?.length ?? 0 }, (_, i) => { const v = sigs.map(s => s[i]).filter(x => x >= 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : -1; });
}
/** One look per part of the turn, each averaged so a single bad frame does no harm. */
export const viewsOf = (sigs: number[][]) => Array.from({ length: Math.min(VIEWS, sigs.length) }, (_, i, n = Math.min(VIEWS, sigs.length)) => average(sigs.slice(Math.floor(i * sigs.length / n), Math.floor((i + 1) * sigs.length / n))));

export const validSig = (s: unknown): s is number[] => Array.isArray(s) && s.length === SIG_LEN && s.every(v => typeof v === 'number' && v >= -1 && v <= 1.01);
// On the wire a look is one letter per number, so eight players' scans still fit in one small message.
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', PACKED = new RegExp(`^[A-Za-z0-9+/]{${HALF}}([A-Za-z0-9+/]{${HALF}}|-)$`);
export const pack = (look: number[]) => { const p = (s: number[]) => s.map(v => LETTERS[Math.round(Math.sqrt(Math.min(1, Math.max(0, v))) * 63)]).join(''); return p(look.slice(0, HALF)) + (hasLegs(look) ? p(look.slice(HALF)) : '-'); };
export const validPack = (s: unknown): s is string[] => Array.isArray(s) && s.length > 0 && s.length <= VIEWS && s.every(v => typeof v === 'string' && PACKED.test(v));
export const unpack = (s: string) => { const u = (t: string) => [...t].map(c => (LETTERS.indexOf(c) / 63) ** 2); return [...u(s.slice(0, HALF)), ...(s.length === LOOK_LEN ? u(s.slice(HALF)) : new Array(HALF).fill(-1))]; };

/** What the camera has gathered about one body: how well it fits each scanned player, and who we last said it was. */
export interface Body { votes: Record<string, number>; weight: number; name?: string }
/** Add one sighting. Clear sightings count for more; about eight clear ones are remembered. */
export function vote(b: Body, sig: number[], known: Record<string, number[][]>, clear = 1) {
  b.weight = Math.min(8, b.weight + clear);
  for (const id in known) { const s = fit(sig, known[id]); b.votes[id] = id in b.votes ? b.votes[id] + (s - b.votes[id]) * Math.min(1, clear / b.weight) : s; }
}
export interface Name { id: string | null; sure: boolean }
const UNSCANNED = 0.7, STRANGER = 0.55, CLOSE = 0.015, SURE = 0.05, KEEP = 0.03, TWICE = 0.1;
/**
 * Name everyone in the picture together. One other player: it must be them. Otherwise the best fit overall, where two bodies
 * share a name only if nothing else is close. The one player nobody scanned is whoever fits no scan. A toss-up stays unnamed.
 */
export function identify(bodies: Body[], others: string[], known: Record<string, number[][]>): Name[] {
  if (others.length === 1) return bodies.map(() => ({ id: others[0], sure: true }));
  const unscanned = others.filter(id => !known[id]);
  const picks = bodies.map(b => {
    const l: [string | null, number][] = others.filter(id => known[id] && id in b.votes).map(id => [id, b.votes[id] + (b.name === id ? KEEP : 0)]);
    if (unscanned.length === 1) l.push([unscanned[0], UNSCANNED]); else l.push([null, unscanned.length ? UNSCANNED : STRANGER]);
    return l.sort((p, q) => q[1] - p[1]);
  });
  let best = -Infinity, chosen: number[] = [];
  const walk = (i: number, sum: number, at: number[], used: string[]) => {
    if (i === picks.length) { if (sum > best) { best = sum; chosen = at; } return; }
    picks[i].slice(0, 3).forEach(([id, s], k) => walk(i + 1, sum + s - (id && used.includes(id) ? TWICE : 0), [...at, k], id ? [...used, id] : used));
  };
  walk(0, 0, [], []);
  const ids = picks.map((l, i) => l[chosen[i]][0]);
  return bodies.map((b, i) => {
    const id = ids[i]; if (!id) return { id: null, sure: false }; if (!known[id]) return { id, sure: false };
    const rival = Math.max(0, ...picks[i].filter(([o]) => o && o !== id && known[o] && !ids.some((x, j) => j !== i && x === o)).map(p => p[1])), lead = picks[i][chosen[i]][1] - rival;
    if (lead < CLOSE) return { id: null, sure: false };
    b.name = id; return { id, sure: lead > SURE };
  });
}
