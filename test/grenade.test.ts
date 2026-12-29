import { describe, expect, it, vi } from 'vitest';
import { farAway, metresFrom, rangeOf, Tracker, type Box } from '../src/vision/aim';
import { DH, Drift, DW, grey, shift } from '../src/vision/drift';
import { localLink } from '../src/net/link';
import { Session } from '../src/game/session';
const person = (cx: number, far: number, zoom = 1): Box => { const m = zoom / (far * 0.75), h = 1.7 * m, w = 0.6 * m; return { x: cx - w / 2, y: 0.5 - h / 2, w, h, score: 1 }; };
describe('where a grenade lands', () => {
  it('judges distance from how tall someone looks, with and without zoom', () => { expect(farAway(person(0.5, 4), 1)).toBeCloseTo(4); expect(farAway(person(0.5, 6, 2), 2)).toBeCloseTo(6); });
  it('measures close people, whose legs do not show, by their shoulders', () => { const d = farAway({ x: 0.2, y: 0.1, w: 0.55, h: 0.9, score: 1 }, 1); expect(d).toBeGreaterThan(1); expect(d).toBeLessThan(2); });
  it('flies as far as whoever is under the crosshair or just beside it, else into the room', () => { expect(rangeOf([person(0.5, 3), person(0.9, 8)], 1)).toBeCloseTo(3); expect(rangeOf([person(0.62, 6)], 1)).toBeCloseTo(6); expect(rangeOf([person(0.98, 8)], 1)).toBe(5); expect(rangeOf([], 1)).toBe(5); expect(rangeOf([person(0.5, 30)], 1)).toBe(12); });
  it('counts metres to the side and in depth', () => { const p = person(0.5, 4); expect(metresFrom(p, 1, 0.5, 0.5, 4)).toBe(0); expect(metresFrom(p, 1, p.x + p.w + 1 / 3, 0.5, 4)).toBeCloseTo(1); expect(metresFrom(p, 1, 0.5, 0.5, 4.8)).toBe(0); expect(metresFrom(p, 1, 0.5, 0.5, 8)).toBeCloseTo(3); });
  it('only people in the newest picture can be caught', () => { const t = new Tracker(); t.update([{ box: person(0.3, 4) }, { box: person(0.7, 4) }], 0); t.update([{ box: person(0.3, 4) }], 60); expect(t.present(50).length).toBe(1); });
});
describe('staying in place while the phone moves', () => {
  const room = (ox: number, oy: number, light = 1) => { const px = new Uint8ClampedArray(DW * DH * 4); for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) { const X = x - ox, Y = y - oy, v = (120 + 60 * Math.sin(X * 0.31) * Math.cos(Y * 0.23) + 40 * Math.sin(X * 0.11 + Y * 0.17)) * light; px.set([v, v, v, 255], (y * DW + x) * 4); } return grey(px); };
  it('finds the shift, finer than a pixel', () => { for (const [x, y] of [[0, 0], [5, -3], [-9, 4], [2.4, 0], [0, 1.6]]) { const [a, b] = shift(room(0, 0), room(x, y)); expect(Math.abs(a - x)).toBeLessThan(0.3); expect(Math.abs(b - y)).toBeLessThan(0.3); } });
  it('a bare wall or a change of light is no movement', () => { const wall = grey(new Uint8ClampedArray(DW * DH * 4).fill(180)); expect(shift(wall, wall)).toEqual([0, 0]); const [x, y] = shift(room(0, 0), room(0, 0, 0.85)); expect(Math.hypot(x, y)).toBeLessThan(0.5); });
  it('follows a long turn without losing the spot', () => { const d = new Drift(); for (let i = 0; i <= 30; i++) d.feed(room(i * 2.3, i * -0.4)); expect(Math.abs(d.x - 69)).toBeLessThan(2.5); expect(Math.abs(d.y + 12)).toBeLessThan(2); });
});
it('grenades travel from a guest to the host and back, and nonsense is ignored', () => {
  vi.stubGlobal('window', globalThis); let guest: (m: never) => void = () => {}; const link = { ...localLink(), isHost: true } as ReturnType<typeof localLink>, sent: { k: string; list?: { e: string }[] }[] = []; link.toAll = m => { sent.push(m as never); };
  const host = new Session(link, { token: 'h', name: 'H', color: 0 }); guest = m => link.onMessage('c1', m); guest({ k: 'hello', token: 'g', name: 'G', color: 1, strict: true } as never);
  expect(host.state.nades).toBe(true); for (const p of host.state.players) p.scanned = true; host.start(); host.state.startsAt = 0; host.configure({}); expect(host.state.phase).toBe('live');
  guest({ k: 'blast', hits: [['p1', 0]] } as never); expect(host.mine()!.hp).toBe(100); guest({ k: 'launch', near: 'x' } as never); guest({ k: 'blast', hits: [['p1', '0'], null, ['p1', 0]] } as never); expect(host.mine()!.hp).toBe(20);
  expect(sent.flatMap(m => m.list ?? []).map(e => e.e)).toEqual(expect.arrayContaining(['launch', 'hit', 'blast'])); host.leave(); vi.unstubAllGlobals();
});
