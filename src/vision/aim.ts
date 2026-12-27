import type { Zone } from '../game/rules';
import { similarity, type Body } from './outfit';
/** Boxes are in the detector's square crop, 0..1 both ways; the crosshair is always (0.5, 0.5). */
export interface Box { x: number; y: number; w: number; h: number; score: number }
export interface Seen { box: Box; sig?: number[]; clear?: number }
/** `sig` is the look in the newest picture, if it was clear; `prev` the last clear one before it. */
export interface Track extends Body { id: number; box: Box; vx: number; vy: number; seen: number; first: number; sig?: number[]; clear: number; prev?: number[] }

export const iou = (a: Box, b: Box) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0; const i = w * h; return i / (a.w * a.h + b.w * b.h - i);
};
export const magnify = (b: Box, k: number): Box => ({ ...b, x: 0.5 + (b.x - 0.5) * k, y: 0.5 + (b.y - 0.5) * k, w: b.w * k, h: b.h * k });
/** Height of the head part of a person box, whether we see the whole body or only the top half. */
export const headHeight = (b: Box) => Math.min(b.w * 0.47, b.h * (b.h / b.w > 1.9 ? 0.2 : 0.5));

/** Which part of this person is under the crosshair, if any. */
export function zoneAt(b: Box, px = 0.5, py = 0.5): Zone | null {
  const m = 0.012 + b.w * 0.05; // a little forgiveness: camera frames lag the screen
  if (px < b.x - m || px > b.x + b.w + m || py < b.y - m || py > b.y + b.h + m) return null;
  const head = headHeight(b), cx = b.x + b.w / 2, topVisible = b.y > 0.015;
  if (topVisible && py < b.y + head) return Math.abs(px - cx) < Math.max(b.w * 0.3, 0.02) + m ? 'head' : null;
  if (b.h / b.w > 1.9 && py > b.y + b.h * 0.58) return 'legs';
  return 'body';
}

/** Follows people between detector frames so names stick to bodies and fast movers can still be hit. */
export class Tracker {
  tracks: Track[] = []; private lost: Track[] = []; private next = 1; private lag = 0;
  /** How long a sighting stays good, in ms. A sighting is already one detection old when it arrives and is used until the next one lands, so slow phones need two detections' worth. */
  hold = 260;
  /** Tell the tracker how long the last detection took, picture to answer. */
  took(ms: number) { this.lag = Math.max(ms, this.lag * 0.85 + ms * 0.15); this.hold = Math.min(1200, Math.max(260, this.lag * 2 + 60)); }
  update(boxes: Seen[], now: number) {
    const left = [...boxes], pairs: [number, Track, typeof boxes[0]][] = [];
    for (const t of this.tracks) for (const b of boxes) {
      const dt = Math.min(0.3, (now - t.seen) / 1000), p = { ...t.box, x: t.box.x + t.vx * dt, y: t.box.y + t.vy * dt };
      const d = Math.hypot(p.x + p.w / 2 - b.box.x - b.box.w / 2, p.y + p.h / 2 - b.box.y - b.box.h / 2);
      const s = iou(p, b.box) + Math.max(0, 0.3 - d); if (s > 0.15) pairs.push([t.prev && b.sig ? s + similarity(t.prev, b.sig) * 0.6 : s + 0.5, t, b]); // clothes settle who is who when people cross
    }
    pairs.sort((a, b) => b[0] - a[0]);
    const used = new Set<Track>();
    for (const [, t, b] of pairs) {
      if (used.has(t) || !left.includes(b)) continue;
      used.add(t); left.splice(left.indexOf(b), 1);
      const dt = Math.max(0.02, (now - t.seen) / 1000), cx = (q: Box) => q.x + q.w / 2, cy = (q: Box) => q.y + q.h / 2;
      t.vx = t.vx * 0.5 + (cx(b.box) - cx(t.box)) / dt * 0.5; t.vy = t.vy * 0.5 + (cy(b.box) - cy(t.box)) / dt * 0.5;
      t.box = b.box; t.sig = b.sig; t.clear = b.clear ?? 1; t.seen = now;
    }
    for (const b of left) {
      const t: Track = { id: this.next++, box: b.box, vx: 0, vy: 0, seen: now, first: now, sig: b.sig, clear: b.clear ?? 1, votes: {}, weight: 0 }, old = this.back(b);
      if (old) { t.votes = { ...old.votes }; t.weight = Math.min(2, old.weight); }
      this.tracks.push(t);
    }
    const gone = this.tracks.filter(t => now - t.seen >= this.hold + 90);
    this.tracks = this.tracks.filter(t => !gone.includes(t)); this.lost = [...this.lost, ...gone.filter(t => t.prev)].filter(t => now - t.seen < 3000);
  }
  /** Someone who stepped behind a door and out again keeps a head start. */
  private back(b: Seen) {
    let best: Track | undefined, top = 0.85;
    if (b.sig) for (const t of this.lost) { const s = similarity(t.prev!, b.sig); if (s > top) { top = s; best = t; } }
    if (best) this.lost = this.lost.filter(t => t !== best);
    return best;
  }
  /** The picture was magnified around the crosshair: move everyone along instead of forgetting them. */
  zoom(k: number) { for (const t of this.tracks) { t.box = magnify(t.box, k); t.vx *= k; t.vy *= k; } }
  /** The person under the crosshair right now; the nearest (largest) wins if two overlap. */
  aimed(now: number): { track: Track; zone: Zone } | null {
    let best: { track: Track; zone: Zone } | null = null;
    for (const t of this.tracks) {
      const age = now - t.seen; if (age > this.hold) continue;
      const k = Math.min(0.12, age / 1000), box = { ...t.box, x: t.box.x + t.vx * k, y: t.box.y + t.vy * k };
      const zone = zoneAt(box) ?? zoneAt(t.box);
      if (zone && (!best || t.box.w * t.box.h > best.track.box.w * best.track.box.h)) best = { track: t, zone };
    }
    return best;
  }
  clear() { this.tracks = []; this.lost = []; }
}
