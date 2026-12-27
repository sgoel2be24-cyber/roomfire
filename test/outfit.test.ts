import { afterEach, describe, expect, it, vi } from 'vitest';
import { Tracker, type Box } from '../src/vision/aim';
import { average, clarity, fit, identify, inFront, LOOK_LEN, oldSig, pack, signature, SIG_LEN, similarity, unpack, validPack, validSig, viewsOf, vote, type Body } from '../src/vision/outfit';
import { Session } from '../src/game/session';
import type { Link, Msg } from '../src/net/link';
type RGB = [number, number, number];
const S = 320, RED: RGB = [200, 30, 35], BLUE: RGB = [35, 70, 190], NAVY: RGB = [25, 35, 80], SKY: RGB = [120, 175, 225], BLACK: RGB = [25, 25, 28], WHITE: RGB = [235, 235, 230], GREEN: RGB = [40, 140, 60];
const at = (x: number, y = 0.1, w = 0.25, h = 0.8): Box => ({ x, y, w, h, score: 0.9 });
/** Far people first; `light` dims the room. */
const picture = (people: { b: Box; top: RGB; legs: RGB }[], light = 1) => {
  const px = new Uint8ClampedArray(S * S * 4).fill(150);
  for (const { b, top, legs } of people) for (let y = Math.round(b.y * S); y < (b.y + b.h) * S; y++) for (let x = Math.round(b.x * S); x < (b.x + b.w) * S; x++) { const c = y / S < b.y + b.h * 0.54 ? top : legs; for (let j = 0; j < 3; j++) px[(y * S + x) * 4 + j] = c[j] * light; }
  return px;
};
const look = (top: RGB, legs: RGB, light = 1) => signature(picture([{ b: at(0.4), top, legs }], light), S, S, at(0.4))!;
const body = (votes: Record<string, number>, name?: string): Body => ({ votes, weight: 4, name });
const K = { a: [[1]], b: [[1]], c: [[1]] };

describe('looks', () => {
  it('knows someone from behind after a scan with a turn', () => {
    const alex = viewsOf([...Array(4).fill(look(WHITE, BLACK)), ...Array(4).fill(look(RED, BLACK)), ...Array(4).fill(look(RED, BLACK))]), sam = [look(GREEN, BLACK)];
    expect(fit(look(RED, BLACK), alex)).toBeGreaterThan(0.95); expect(fit(look(RED, BLACK), alex)).toBeGreaterThan(fit(look(RED, BLACK), sam) + 0.3);
  });
  it('tells navy from sky blue, and survives a darker room', () => { expect(similarity(look(NAVY, BLACK), look(SKY, BLACK))).toBeLessThan(0.85); expect(similarity(look(RED, BLUE), look(RED, BLUE, 0.6))).toBeGreaterThan(0.8); });
  it('reads only the clothes that are not covered', () => {
    const back = at(0.3), front = at(0.42, 0.15, 0.3, 0.84), px = picture([{ b: back, top: RED, legs: BLACK }, { b: front, top: BLUE, legs: BLACK }]), hide = inFront(back, [back, front]);
    expect(hide).toEqual([front]); expect(inFront(front, [back, front])).toEqual([]);
    expect(similarity(signature(px, S, S, back, hide)!, look(RED, BLACK))).toBeGreaterThan(0.95); expect(clarity(back, hide)).toBeLessThan(clarity(back, []));
    expect(signature(px, S, S, back, [at(0.2, 0, 0.6, 1)])).toBe(null);
  });
  it('packs small and comes back the same', () => {
    for (const l of [look(RED, NAVY), signature(picture([]), S, S, at(0.3, 0.4, 0.4, 0.6))!]) { const p = pack(l); expect(p.length).toBeLessThanOrEqual(LOOK_LEN); expect(validPack([p])).toBe(true); expect(similarity(unpack(p), l)).toBeGreaterThan(0.97); }
    for (const bad of [null, [], 'x', ['x'], [1], Array(9).fill(pack(look(RED, RED)))]) expect(validPack(bad)).toBe(false);
  });
  it('works with scans from older phones', () => { const old = oldSig(average([look(RED, BLACK)])); expect(validSig(old)).toBe(true); expect(old.length).toBe(SIG_LEN); expect(similarity(look(RED, BLACK), old)).toBeGreaterThan(0.95); expect(similarity(look(GREEN, BLACK), old)).toBeLessThan(0.6); });
});
describe('identify', () => {
  const ids = (bodies: Body[], others: string[], known: Record<string, number[][]>) => identify(bodies, others, known).map(n => n.id);
  it('one opponent needs no scan', () => expect(identify([body({})], ['a'], {})).toEqual([{ id: 'a', sure: true }]));
  it('best match wins', () => expect(ids([body({ a: 0.9, b: 0.6 })], ['a', 'b'], { a: K.a, b: K.b })).toEqual(['a']));
  it('a poor match points to the only unscanned player', () => expect(ids([body({ a: 0.5 })], ['a', 'b'], { a: K.a })).toEqual(['b']));
  it('nobody known, nobody blamed', () => expect(ids([body({})], ['a', 'b'], {})).toEqual([null]));
  it('two bodies do not share a name when another is close', () => expect(ids([body({ a: 0.92, b: 0.6 }), body({ a: 0.86, b: 0.84 })], ['a', 'b'], K)).toEqual(['a', 'b']));
  it('a mirror image is not mistaken for someone else', () => expect(ids([body({ a: 0.92, b: 0.6 }), body({ a: 0.9, b: 0.6 })], ['a', 'b'], K)).toEqual(['a', 'a']));
  it('a toss-up is left unnamed, unless we already knew them', () => { expect(ids([body({ a: 0.9, b: 0.895 })], ['a', 'b'], K)).toEqual([null]); expect(ids([body({ a: 0.89, b: 0.9 }, 'a')], ['a', 'b'], K)).toEqual(['a']); });
  it('one bad picture does not change who someone is', () => { const b: Body = { votes: {}, weight: 0 }, known = { a: [look(RED, BLACK)], b: [look(BLUE, BLACK)] }; for (let i = 0; i < 8; i++) vote(b, look(RED, BLACK), known); vote(b, look(BLUE, BLACK), known); expect(ids([b], ['a', 'b'], known)).toEqual(['a']); });
  it('clothes keep two people apart as they cross, and bring back someone who left', () => {
    const t = new Tracker(), red = look(RED, BLACK), blue = look(BLUE, BLACK); t.update([{ box: at(0.35), sig: red }, { box: at(0.45), sig: blue }], 0); for (const q of t.tracks) q.prev = q.sig; const id = t.tracks[0].id;
    t.update([{ box: at(0.37), sig: blue }, { box: at(0.43), sig: red }], 80); expect(t.tracks.find(q => q.id === id)!.box.x).toBe(0.43);
    t.tracks.find(q => q.id === id)!.votes = { a: 0.9 }; t.update([], 700); expect(t.tracks.length).toBe(0); t.update([{ box: at(0.1), sig: red }], 1500); expect(t.tracks[0].votes).toEqual({ a: 0.9 });
  });
});
describe('sharing scans', () => {
  afterEach(() => vi.useRealTimers());
  const table = () => {
    vi.useFakeTimers(); vi.stubGlobal('window', globalThis); const sent: Msg[] = [], base = { onPeer() {}, onStatus() {}, close() {} };
    const hostLink: Link = { ...base, isHost: true, onMessage() {}, toHost() {}, toAll: m => { sent.push(m); guest.onMessage('host', JSON.parse(JSON.stringify(m))); }, toOne: (_, m) => guest.onMessage('host', m) };
    const guest: Link = { ...base, isHost: false, onMessage() {}, toHost: m => hostLink.onMessage('c1', JSON.parse(JSON.stringify(m))), toAll() {}, toOne() {} };
    const who = (token: string) => ({ token, name: token, color: 0 }), host = new Session(hostLink, who('h')), other = new Session(guest, who('g')); return { host, other, hostLink, guest, sent };
  };
  const views = [look(RED, BLACK), look(WHITE, BLACK), look(RED, BLACK)];
  it('a scan by a guest reaches everyone with every side', () => { const { host, other } = table(); other.scan('p1', views); for (const s of [host, other]) { expect(s.known.p1.length).toBe(3); expect(fit(look(WHITE, BLACK), s.known.p1)).toBeGreaterThan(0.97); } });
  it('older phones can still scan and still understand ours', () => {
    const { host, hostLink, sent } = table(); host.scan('p2', views); const m = sent.findLast(q => q.k === 'sigs')!; expect(validSig((m.sigs as Record<string, unknown>).p2)).toBe(true);
    hostLink.onMessage('c1', { k: 'scan', id: 'p2', sig: oldSig(look(GREEN, BLACK)) }); expect(host.known.p2).toHaveLength(1); expect(fit(look(GREEN, BLACK), host.known.p2)).toBeGreaterThan(0.95);
  });
  it('a full house of scans fits in one network message', () => { const looks = Object.fromEntries(Array.from({ length: 8 }, (_, i) => ['p' + i, views.map(pack)])); expect(JSON.stringify({ k: 'looks', looks }).length).toBeLessThan(4000); });
  it('someone who leaves the lobby and returns is still scanned', () => { const { host, hostLink } = table(); host.scan('p2', views); hostLink.onMessage('c1', { k: 'bye' }); expect(host.player('p2')).toBeUndefined(); hostLink.onMessage('c2', { k: 'hello', token: 'g', name: 'g', color: 0 }); expect(host.player('p2')!.scanned).toBe(true); });
});
