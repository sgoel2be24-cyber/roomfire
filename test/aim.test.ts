import { describe, expect, it } from 'vitest';
import { Tracker, zoneAt } from '../src/vision/aim';
import { identify } from '../src/vision/outfit';
const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h, score: 0.9 });
describe('aim', () => {
  it('reads head, body, legs and misses', () => { expect(zoneAt(box(0.4, 0.45, 0.2, 0.55))).toBe('head'); expect(zoneAt(box(0.4, 0.3, 0.2, 0.6))).toBe('body'); expect(zoneAt(box(0.4, 0.0, 0.2, 0.6))).toBe('legs'); expect(zoneAt(box(0.7, 0.2, 0.2, 0.6))).toBe(null); });
  it('beside the head is a miss, not a body hit', () => { expect(zoneAt(box(0.49, 0.45, 0.3, 0.55))).toBe(null); });
  it('close up, the head part is bigger', () => { expect(zoneAt(box(0.1, 0.2, 0.8, 0.8))).toBe('head'); expect(zoneAt(box(0.1, 0.05, 0.8, 0.95))).toBe('body'); });
  it('follows a walker across frames and leads the shot', () => {
    const t = new Tracker(); for (let i = 0; i < 6; i++) t.update([{ box: box(0.1 + i * 0.05, 0.2, 0.15, 0.6) }], i * 60);
    expect(t.tracks.length).toBe(1); expect(t.tracks[0].vx).toBeGreaterThan(0.5); expect(t.aimed(300 + 90)?.zone).toBe('body'); expect(t.aimed(300 + 400)).toBe(null);
  });
  it('a slow phone can still hit: every shot between two late sightings counts', () => {
    for (const ms of [40, 250, 400, 550]) {
      const t = new Tracker(); let shots = 0, hits = 0;
      for (let i = 0; i < 12; i++) { const sent = i * ms, back = sent + ms; t.took(ms); t.update([{ box: box(0.4, 0.3, 0.2, 0.6) }], sent); for (let at = back; at < back + ms; at += 20) { shots++; if (t.aimed(at)) hits++; } }
      expect(hits / shots, `${ms} ms a detection`).toBe(1);
    }
  });
  it('one slow start does not leave ghosts behind for long', () => { const t = new Tracker(); t.took(900); expect(t.hold).toBe(1200); for (let i = 0; i < 25; i++) t.took(60); expect(t.hold).toBeLessThan(280); });
  it('keeps two people apart', () => { const t = new Tracker(); t.update([{ box: box(0.1, 0.2, 0.2, 0.6) }, { box: box(0.6, 0.2, 0.2, 0.6) }], 0); const ids = t.tracks.map(q => q.id); t.update([{ box: box(0.58, 0.2, 0.2, 0.6) }, { box: box(0.13, 0.2, 0.2, 0.6) }], 60); expect(t.tracks.length).toBe(2); expect(t.tracks.find(q => q.id === ids[0])!.box.x).toBeCloseTo(0.13); });
});
describe('identify', () => {
  const s = [0.1];
  it('one opponent needs no scan', () => expect(identify({}, ['a'], {})).toEqual({ id: 'a', sure: true }));
  it('best match wins', () => expect(identify({ a: 0.9, b: 0.6 }, ['a', 'b'], { a: s, b: s }).id).toBe('a'));
  it('a poor match points to the only unscanned player', () => expect(identify({ a: 0.5 }, ['a', 'b'], { a: s }).id).toBe('b'));
  it('nobody known, nobody blamed', () => expect(identify({}, ['a', 'b'], {}).id).toBe(null));
});
