import type { Zone } from '../game/rules';
import { similarity } from './outfit';
import { nobody, type Body } from './who';
import type { Print } from './prints';
import { AIR, cellAt, SOMEONE } from './outline';
/** Boxes are in the detector's square crop, 0..1 both ways; the crosshair is always (0.5, 0.5). */
export interface Box { x: number; y: number; w: number; h: number; score: number }
/** `air` marks the parts of the box that are not this person: see outline.ts. */
export interface Seen { box: Box; sig?: number[]; clear?: number; air?: Uint8Array }
/** `sig` is the look in the newest picture, if it was clear; `prev` the last clear one before it. `missed` counts pictures since that did not show them. */
export interface Track extends Body { id: number; box: Box; vx: number; vy: number; seen: number; first: number; sig?: number[]; clear: number; prev?: number[]; air?: Uint8Array; missed: number; /** The newest single print, for a scan, and when a face was last looked for. */ fresh?: { at: number; print: number[]; learned?: Print[]; face?: number[]; facing?: number }; faceAt: number; was?: { box: Box; at: number } }

export const iou = (a: Box, b: Box) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0; const i = w * h; return i / (a.w * a.h + b.w * b.h - i);
};
export const magnify = (b: Box, k: number): Box => ({ ...b, x: 0.5 + (b.x - 0.5) * k, y: 0.5 + (b.y - 0.5) * k, w: b.w * k, h: b.h * k });
/** Height of the head part of a person box, whether we see the whole body or only the top half. */
export const headHeight = (b: Box) => Math.min(b.w * 0.47, b.h * (b.h / b.w > 1.9 ? 0.2 : 0.5));

/** Only the top half shows: behind furniture, or too close for the legs. */
export const isHalf = (b: Box) => b.h / b.w <= 1.9;
/** Which part of this person is under the crosshair, if any. */
export function zoneAt(b: Box, px = 0.5, py = 0.5): Zone | null {
  const m = 0.004 + b.w * 0.01; // a hair of forgiveness, no more
  if (px < b.x - m || px > b.x + b.w + m || py < b.y - m || py > b.y + b.h + m) return null;
  const head = headHeight(b), cx = b.x + b.w / 2, topVisible = b.y > 0.015;
  if (topVisible && py < b.y + head) return Math.abs(px - cx) < Math.max(b.w * 0.21, 0.01) + m ? 'head' : null;
  if (b.h / b.w > 1.9 && py > b.y + b.h * 0.58) return 'legs';
  return 'body';
}

/** The square picture shows this many metres from edge to edge for every metre of distance, on a usual phone camera without zoom. */
const SPREAD = 0.75;
/** How much of the picture one metre takes up where this person stands. Someone cut off by the edge or the furniture is measured by their shoulders. */
export const metreAt = (b: Box) => isHalf(b) || b.y < 0.015 || b.y + b.h > 0.985 ? Math.max(b.h / 1.7, b.w / 0.55) : b.h / 1.7;
/** Roughly how many metres away this person is. */
export const farAway = (b: Box, zoom: number) => zoom / (metreAt(b) * SPREAD);
/** Metres from a blast to the nearest part of this person. The blast is at x, y in the picture, `far` metres away. Distance is a guess, so it has some slack. */
export function metresFrom(b: Box, zoom: number, x: number, y: number, far: number): number {
  const m = metreAt(b), d = farAway(b, zoom); return Math.hypot(Math.max(0, b.x - x, x - b.x - b.w) / m, Math.max(0, b.y - y, y - b.y - b.h) / m, Math.max(0, Math.abs(d - far) - d * 0.25));
}
/** How far a grenade flies when fired at the crosshair: as far as whoever stands there, or five metres into the room. */
export function rangeOf(boxes: Box[], zoom: number): number {
  const beside = boxes.map(b => ({ b, gap: metresFrom(b, zoom, 0.5, 0.5, farAway(b, zoom)) })).filter(q => q.gap < 1.5).sort((p, q) => p.gap - q.gap)[0];
  return Math.min(12, Math.max(1.5, beside ? farAway(beside.b, zoom) : 5));
}

/** Follows people between detector frames so names stick to bodies and fast movers can still be hit. */
export class Tracker {
  tracks: Track[] = []; /** When the newest picture was taken. */ newest = 0; private lost: Track[] = []; private next = 1; private lag = 0;
  /** How long a sighting stays good, in ms. A sighting is already one detection old when it arrives and is used until the next one lands, so slow phones need two detections' worth. */
  hold = 260;
  /** Tell the tracker how long the last detection took, picture to answer. */
  took(ms: number) { this.lag = Math.max(ms, this.lag * 0.85 + ms * 0.15); this.hold = Math.min(1200, Math.max(260, this.lag * 2 + 60)); }
  update(boxes: Seen[], now: number) {
    this.newest = now; for (const t of this.tracks) t.missed++;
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
      t.was = { box: t.box, at: t.seen }; t.box = b.box; t.air = b.air; t.sig = b.sig; t.clear = b.clear ?? 1; t.seen = now; t.missed = 0;
    }
    for (const b of left) {
      const t: Track = { id: this.next++, box: b.box, vx: 0, vy: 0, seen: now, first: now, sig: b.sig, clear: b.clear ?? 1, air: b.air, missed: 0, faceAt: 0, ...nobody() }, old = this.back(b);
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
  zoom(k: number) { for (const t of this.tracks) { t.box = magnify(t.box, k); t.vx *= k; t.vy *= k; if (t.was) t.was.box = magnify(t.was.box, k); } }
  /** Where this person was at a moment: between two pictures if we have both, otherwise carried on from the last one. */
  private boxAt(t: Track, at: number): Box {
    if (t.was && at < t.seen && at >= t.was.at) { const f = (at - t.was.at) / (t.seen - t.was.at), mix = (k: 'x' | 'y' | 'w' | 'h') => t.was!.box[k] + (t.box[k] - t.was!.box[k]) * f; return { ...t.box, x: mix('x'), y: mix('y'), w: mix('w'), h: mix('h') }; }
    const k = Math.min(0.12, Math.max(0, at - t.seen) / 1000); return { ...t.box, x: t.box.x + t.vx * k, y: t.box.y + t.vy * k };
  }
  /** The person under the crosshair at a moment, on their body and not in the gap beside it; the nearest (largest) wins if two overlap. */
  aimed(at: number, px = 0.5, py = 0.5): { track: Track; zone: Zone } | null {
    for (const t of [...this.tracks].sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)) {
      if (at - t.seen > this.hold || at < (t.was?.at ?? t.first)) continue;
      const box = this.boxAt(t, at), zone = zoneAt(box, px, py), cell = zone && t.air ? cellAt(t.air, box, px, py) : 0;
      if (cell === AIR) return null; // the bare wall shows here, so nobody further back is there either
      if (zone && cell !== SOMEONE) return { track: t, zone };
    }
    return null;
  }
  /** Everyone in the picture at a moment, and where. */
  present(at: number): { track: Track; box: Box }[] { return this.tracks.filter(t => !t.missed && at - t.seen <= this.hold && at >= (t.was?.at ?? t.first)).map(track => ({ track, box: this.boxAt(track, at) })); }
  clear() { this.tracks = []; this.lost = []; }
}
