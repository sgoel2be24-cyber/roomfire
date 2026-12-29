import { afterEach, describe, expect, it, vi } from 'vitest';
import { Tracker, type Box } from '../src/vision/aim';
import { average, clarity, fit, inFront, LOOK_LEN, oldSig, pack, signature, SIG_LEN, similarity, unpack, validPack, validSig, viewsOf } from '../src/vision/outfit';
import { faceHelps, faceSays, identify, KEEPS, learned, look as gather, meet, nobody, packBody, packPrint, resembles, rule, settle, sides, twins, unpackBody, unpackPrint, validBody, validFace, type Body, type Known, type Stranger } from '../src/vision/who';
import { alike, bestFace, BODY_H, BODY_W, FACE, faceInput, facing, HEAD, imagine, KINDS, unit, type Kind, type Point, type Print } from '../src/vision/prints';
import { outline } from '../src/vision/outline';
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
const body = (votes: Record<string, number>, name?: string): Body => ({ ...nobody(), votes, latest: votes, weight: 4, looks: 4, name });
const K = { a: { wear: [[1]] }, b: { wear: [[1]] }, c: { wear: [[1]] } }, worn = (...l: number[][]): Known => ({ wear: l });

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
  const ids = (bodies: Body[], others: string[], known: Record<string, Known>) => identify(bodies, others, known).map(n => n.id);
  it('even a lone opponent must match their scan', () => { expect(ids([body({ a: 0.95 })], ['a'], { a: K.a })).toEqual(['a']); expect(ids([body({ a: 0.7 })], ['a'], { a: K.a })).toEqual([null]); expect(ids([body({})], ['a'], {})).toEqual([null]); });
  it('one picture is not enough, and neither is a past match that no longer fits', () => { expect(ids([{ ...body({ a: 0.95 }), looks: 1 }], ['a'], { a: K.a })).toEqual([null]); expect(ids([{ ...body({ a: 0.9 }, 'a'), latest: { a: 0.5 } }], ['a'], { a: K.a })).toEqual([null]); });
  it('a stranger in other clothes is nobody', () => { const b: Body = nobody(), known = { a: worn(look(RED, BLACK)) }; for (let i = 0; i < 6; i++) gather(b, look(GREEN, BLACK), known); expect(ids([b], ['a'], known)).toEqual([null]); for (let i = 0; i < 6; i++) gather(b, look(RED, BLACK), known); expect(ids([b], ['a'], known)).toEqual(['a']); });
  it('best match wins', () => expect(ids([body({ a: 0.9, b: 0.6 })], ['a', 'b'], { a: K.a, b: K.b })).toEqual(['a']));
  it('a poor match is never blamed on the one player nobody scanned', () => expect(ids([body({ a: 0.5 })], ['a', 'b'], { a: K.a })).toEqual([null]));
  it('nobody known, nobody blamed', () => expect(ids([body({})], ['a', 'b'], {})).toEqual([null]));
  it('two bodies do not share a name when another is close', () => expect(ids([body({ a: 0.92, b: 0.6 }), body({ a: 0.86, b: 0.85 })], ['a', 'b'], K)).toEqual(['a', 'b']));
  it('a mirror image or a lookalike beside a player gets no name', () => expect(ids([body({ a: 0.92, b: 0.6 }), body({ a: 0.9, b: 0.6 })], ['a', 'b'], K)).toEqual(['a', null]));
  it('a toss-up is left unnamed, unless we already knew them', () => { expect(ids([body({ a: 0.9, b: 0.895 })], ['a', 'b'], K)).toEqual([null]); expect(ids([body({ a: 0.89, b: 0.9 }, 'a')], ['a', 'b'], K)).toEqual(['a']); });
  it('one bad picture does not change who someone is', () => { const b: Body = nobody(), known = { a: worn(look(RED, BLACK)), b: worn(look(BLUE, BLACK)) }, mixed = average([look(RED, BLACK), look(RED, BLACK), look(BLUE, BLACK)]); for (let i = 0; i < 8; i++) gather(b, look(RED, BLACK), known); gather(b, mixed, known); expect(ids([b], ['a', 'b'], known)).toEqual(['a']); });
  it('clothes keep two people apart as they cross, and bring back someone who left', () => {
    const t = new Tracker(), red = look(RED, BLACK), blue = look(BLUE, BLACK); t.update([{ box: at(0.35), sig: red }, { box: at(0.45), sig: blue }], 0); for (const q of t.tracks) q.prev = q.sig; const id = t.tracks[0].id;
    t.update([{ box: at(0.37), sig: blue }, { box: at(0.43), sig: red }], 80); expect(t.tracks.find(q => q.id === id)!.box.x).toBe(0.43);
    t.tracks.find(q => q.id === id)!.votes = { a: 0.9 }; t.update([], 700); expect(t.tracks.length).toBe(0); t.update([{ box: at(0.1), sig: red }], 1500); expect(t.tracks[0].votes).toEqual({ a: 0.9 });
  });
});
describe('hits only on the body', () => {
  const b = at(0.35, 0.1, 0.3, 0.85), WALL: RGB = [150, 150, 150];
  /** Narrow head, legs apart; everything else in the box is wall. */
  const person = (x: number, y: number) => { const u = Math.abs((x - b.x) / b.w - 0.5), v = (y - b.y) / b.h; return v < 0 || v > 1 ? null : v < 0.15 ? (u < 0.17 ? WHITE : null) : v < 0.54 ? (u < 0.33 ? RED : null) : u < 0.27 && (u > 0.09 || v < 0.64) ? BLACK : null; };
  const px = new Uint8ClampedArray(S * S * 4); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const c = person(x / S, y / S) ?? WALL; px.set([...c, 255], (y * S + x) * 4); }
  const tracker = () => { const t = new Tracker(); t.update([{ box: b, air: outline(px, S, S, b, [b]) }], 0); return t; };
  const aim = (u: number, v: number) => tracker().aimed(20, b.x + b.w * u, b.y + b.h * v)?.zone ?? null;
  it('head, body and legs count', () => { expect(aim(0.5, 0.08)).toBe('head'); expect(aim(0.5, 0.35)).toBe('body'); expect(aim(0.25, 0.35)).toBe('body'); expect(aim(0.32, 0.8)).toBe('legs'); });
  it('beside the neck, past the arm and between the legs do not', () => { expect(aim(0.15, 0.08)).toBe(null); expect(aim(0.06, 0.4)).toBe(null); expect(aim(0.95, 0.4)).toBe(null); expect(aim(0.5, 0.85)).toBe(null); expect(aim(1.06, 0.4)).toBe(null); });
  it('a wall in the colour of the shirt never hides the middle of the body', () => { const plain = new Uint8ClampedArray(S * S * 4).fill(200), t = new Tracker(); t.update([{ box: b, air: outline(plain, S, S, b, [b]) }], 0); expect(t.aimed(20)?.zone).toBe('body'); });
  it('someone standing in the gap beside a nearer player is seen as themselves', () => {
    const near = b, far: Box = { ...at(0.52, 0.12, 0.26, 0.74) }, two = px.slice(); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (!person(x / S, y / S) && x / S > far.x && x / S < far.x + far.w && y / S > far.y && y / S < far.y + far.h) two.set([...GREEN, 255], (y * S + x) * 4);
    const t = new Tracker(), all = [near, far]; t.update(all.map(q => ({ box: q, air: outline(two, S, S, q, all) })), 0); expect(t.aimed(20, 0.63, 0.45)!.track.box).toEqual(far); expect(t.aimed(20, 0.5, 0.45)!.track.box).toEqual(near);
  });
  it('a shot is judged by where they were when it was fired', () => { const t = new Tracker(); t.update([{ box: at(0.45, 0.1, 0.1) }], 0); t.update([{ box: at(0.55, 0.1, 0.1) }], 100); expect(t.aimed(20)).not.toBe(null); expect(t.aimed(90)).toBe(null); });
  it('someone who has ducked away is marked as missing', () => { const t = new Tracker(); t.update([{ box: b }], 0); expect(t.aimed(20)!.track.missed).toBe(0); t.update([], 60); expect(t.aimed(20)!.track.missed).toBe(1); });
});
/** A made-up print; `near` mixes in another one, so that the two are alike to about that degree. */
const made = (seed: number, n = 512) => unit(Array.from({ length: n }, (_, i) => Math.sin(seed * 99.7 + i * (1.3 + seed * 0.37)))), near = (a: number[], cos: number, seed = 77) => { const o = made(seed, a.length), d = alike(o, a), side = unit(o.map((v, i) => v - d * a[i])); return a.map((v, i) => v * cos + side[i] * Math.sqrt(1 - cos * cos)); };
const as = (kind: Kind, print: number[]): Print => ({ kind, print }), full = (p: number[]) => as('full', p);
describe('body and face prints', () => {
  const wearing = look(BLACK, BLACK), A = made(1), B = made(2), FA = made(3, 128), FB = made(4, 128);
  const known: Record<string, Known> = { a: { wear: [wearing], body: [full(A)], face: FA }, b: { wear: [wearing], body: [full(B)], face: FB } };
  const seen = (print?: number[], face?: number[]) => { const b = nobody(); gather(b, wearing, known); gather(b, wearing, known); if (print) meet(b, print, face); return b; };
  const who = (b: Body) => identify([b], ['a', 'b'], known, true)[0].id;
  it('tells apart two people in the same clothes', () => { expect(identify([seen()], ['a', 'b'], known)[0].id).toBe(null); expect(who(seen(near(A, 0.85)))).toBe('a'); expect(who(seen(near(B, 0.85)))).toBe('b'); });
  it('waits for the print instead of trusting clothes, but copes on a phone without prints', () => { expect(who(seen())).toBe(null); expect(identify([seen()], ['a'], { a: known.a }, false)[0].id).toBe('a'); });
  it('the same clothes on another body are not enough', () => expect(who(seen(near(A, 0.6)))).toBe(null));
  it('a matching face settles a doubtful body, another face overrules a likely one', () => { expect(who(seen(near(A, 0.62), near(FA, 0.6)))).toBe('a'); expect(who(seen(near(A, 0.8), near(FA, 0.02)))).toBe(null); expect(faceSays(0.6)).toBeGreaterThan(0.2); expect(faceSays(0.05)).toBeLessThan(-0.15); });
  it('looks at a face only if the body resembles a player who said yes', () => { const no = { b: { wear: known.b.wear, body: known.b.body } }; expect(faceHelps(seen(), known)).toBe(false); expect(faceHelps(seen(near(A, 0.6)), known)).toBe(true); expect(faceHelps(seen(near(A, 0.3)), { a: known.a })).toBe(false); expect(faceHelps(seen(B), no)).toBe(false); });
  it('a face never makes up for the wrong body and clothes', () => expect(who(seen(near(A, 0.35), near(FA, 0.7)))).toBe(null));
  it('forgets who it was when another body takes the spot', () => { const b = seen(A, FA); expect(who(b)).toBe('a'); meet(b, near(A, 0.2)); expect(b.face).toBe(undefined); expect(who(b)).toBe(null); });
  it('warns about lookalikes, unless their faces differ', () => { const c: Known = { wear: [wearing], body: [full(near(A, 0.9))] }; expect(twins(known.a, c)).toBe(true); expect(twins(known.a, { ...c, face: FB })).toBe(false); expect(twins(known.a, known.b)).toBe(false); });
  it('packs prints small without losing who they are', () => { for (const p of [A, FA]) { const s = packPrint(p); expect(s.length).toBe(p.length); expect(alike(unpackPrint(s), p)).toBeGreaterThan(0.995); } const b = packBody(as('warm', A)); expect(unpackBody(b).kind).toBe('warm'); expect(alike(unpackBody(b).print, A)).toBeGreaterThan(0.995); expect(validBody([packBody(full(A)), b])).toBe(true); expect(validFace(packPrint(FA))).toBe(true); for (const bad of [null, [], [b], [packPrint(FA)], [packPrint(A)], ['z' + packPrint(A)], ['A' + 'x'.repeat(511) + '<'], Array(40).fill(packBody(full(A)))]) expect(validBody(bad)).toBe(false); expect(validFace(packPrint(A))).toBe(false); });
  it('knows someone in lamp light, blurred, or from the waist up', () => {
    const kinds = Object.fromEntries(KINDS.map((k, i) => [k, made(20 + i)])) as Record<Kind, number[]>, k: Record<string, Known> = { a: { wear: [wearing], body: KINDS.map(x => as(x, kinds[x])) } };
    const sees = (p: number[], half = false) => { const b = nobody(); gather(b, wearing, k); gather(b, wearing, k); meet(b, p, undefined, half); return identify([b], ['a'], k, true)[0].id; };
    for (const x of KINDS) expect(sees(near(kinds[x], 0.9), x.startsWith('top'))).toBe('a'); expect(sees(near(kinds.top, 0.9), false)).toBe(null); // the top half only counts when only the top half shows
    expect(sees(near(kinds.blur, 0.77))).toBe(null); expect(sees(near(kinds.full, 0.77))).toBe('a');
  });
  it('a change from whole body to top half starts a new print, not a new person', () => { const b = seen(A, FA); meet(b, near(A, 0.7), undefined, true); expect(b.half).toBe(true); expect(alike(b.print!, near(A, 0.7))).toBeCloseTo(1); expect(b.face).toBeDefined(); });
  it('remembers who is not the player after seeing them side by side', () => {
    const k = { a: known.a }, twice = (p: number[]) => { const b = seen(p); meet(b, p); return b; }, S = near(A, 0.78, 5), out: Stranger[] = []; const me = twice(near(A, 0.9, 6)), them = twice(S);
    expect(identify([twice(S)], ['a'], k, true, out)[0].id).toBe('a'); // alone, they pass for the player
    const names = identify([me, them], ['a'], k, true, out); expect(names.map(n => n.id)).toEqual(['a', null]); rule(out, [me, them], names, k); expect(out.length).toBe(1);
    expect(identify([twice(S)], ['a'], k, true, out)[0].id).toBe(null); expect(identify([twice(near(A, 0.9, 6))], ['a'], k, true, out)[0].id).toBe('a'); rule(out, [me, them], names, k); expect(out.length).toBe(1);
  });
  it('learns nothing from a mirror image', () => { const k = { a: known.a }, b = [near(A, 0.92, 6), near(A, 0.86, 6)].map(p => { const q = seen(p); meet(q, p); return q; }), out: Stranger[] = []; rule(out, b, [{ id: 'a', sure: true }, { id: null, sure: false }], k); expect(out).toEqual([]); });
  it('a scan is complete only with every kind of print, and keeps a few of each', () => { const l: Print[] = []; for (let i = 0; i < 6; i++) l.push(full(A), as('top', B)); expect(learned(l)).toBe(0); for (const k of KINDS) l.push(as(k, A), as(k, A)); expect(learned(l)).toBe(1); expect(settle(l).length).toBe(Object.values(KEEPS).reduce((a, b) => a + b)); expect(resembles(seen(A), { wear: [], body: settle(l) })).toBeGreaterThan(0.99); });
  it('imagines other light and movement', () => { const p = { data: new Uint8ClampedArray(20 * 2 * 4), width: 20, height: 2 }; for (let i = 0; i < p.data.length; i += 4) p.data.set(i % 80 < 40 ? [200, 200, 200, 255] : [0, 0, 0, 255], i); const w = imagine(p, 'warm').data; expect([w[0], w[1], w[2]]).toEqual([200, 160, 112]); const b = imagine(p, 'blur').data; expect(b[0]).toBe(200); expect(b[9 * 4]).toBeGreaterThan(80); expect(b[9 * 4]).toBeLessThan(200); expect(b[10 * 4]).toBeGreaterThan(0); });
  it('keeps one print per side of a turn', () => { const s = sides([A, A, B, B, FA.length ? made(5) : A, made(5)]); expect(s.length).toBe(3); expect(alike(s[1], B)).toBeCloseTo(1); expect(alike(s[2], made(5))).toBeCloseTo(1); });
  it('reads the face finder and turns a tilted face upright', () => {
    const out: Record<string, Float32Array> = {}; for (const s of [8, 16, 32]) { const n = (HEAD / s) ** 2; out['cls_' + s] = new Float32Array(n); out['obj_' + s] = new Float32Array(n); out['bbox_' + s] = new Float32Array(n * 4); out['kps_' + s] = new Float32Array(n * 10); }
    expect(bestFace(out)).toBe(null); const i = 3 * 10 + 4; out.cls_16[i] = 0.9; out.obj_16[i] = 0.9; out.bbox_16[i * 4 + 2] = Math.log(4);
    const eyes: Point[] = [[60, 60], [90, 70], [72, 84], [54, 92], [78, 100]]; eyes.forEach(([x, y], k) => { out.kps_16[i * 10 + k * 2] = x / 16 - 4; out.kps_16[i * 10 + k * 2 + 1] = y / 16 - 3; });
    const f = bestFace(out)!; expect(f.width).toBeCloseTo(64); f.points.forEach((p, k) => { expect(p[0]).toBeCloseTo(eyes[k][0], 3); expect(p[1]).toBeCloseTo(eyes[k][1], 3); });
    const data = new Uint8ClampedArray(HEAD * HEAD * 4); for (const [x, y] of eyes.slice(0, 2)) for (let j = -5; j <= 5; j++) for (let k = -5; k <= 5; k++) data[((y + j) * HEAD + x + k) * 4] = 255; const up = faceInput({ data, width: HEAD, height: HEAD }, f.points);
    expect(up[51 * FACE + 38]).toBeGreaterThan(200); expect(up[51 * FACE + 73]).toBeGreaterThan(200); expect(up[90 * FACE + 56]).toBe(0); expect(facing(f.points)).toBeGreaterThan(0.6); expect(facing([[60, 60], [90, 60], [92, 75], [70, 90], [88, 90]])).toBeLessThan(0.1); expect(BODY_H / BODY_W).toBe(2);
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
  it('a scan by a guest reaches everyone with every side', () => { const { host, other } = table(); other.scan('p1', views); for (const s of [host, other]) { expect(s.known.p1.wear.length).toBe(3); expect(fit(look(WHITE, BLACK), s.known.p1.wear)).toBeGreaterThan(0.97); } });
  it('older phones can still scan and still understand ours', () => {
    const { host, hostLink, sent } = table(); host.scan('p2', views); const m = sent.findLast(q => q.k === 'sigs')!; expect(validSig((m.sigs as Record<string, unknown>).p2)).toBe(true);
    hostLink.onMessage('c1', { k: 'scan', id: 'p2', sig: oldSig(look(GREEN, BLACK)) }); expect(host.known.p2.wear).toHaveLength(1); expect(fit(look(GREEN, BLACK), host.known.p2.wear)).toBeGreaterThan(0.95);
  });
  it('a full house of scans fits in one network message', () => { const looks = Object.fromEntries(Array.from({ length: 8 }, (_, i) => ['p' + i, views.map(pack)])); expect(JSON.stringify({ k: 'looks', looks }).length).toBeLessThan(4000); });
  const A = made(1), F = made(3, 128);
  const every = KINDS.flatMap(k => Array.from({ length: KEEPS[k] }, () => as(k, A)));
  it('prints reach every phone, and each message stays small', () => { const { host, other, sent } = table(); other.allowFace(true); host.scan('p2', views, every, F); for (const s of [host, other]) { expect(alike(s.known.p2.body![2].print, A)).toBeGreaterThan(0.99); expect(alike(s.known.p2.face!, F)).toBeGreaterThan(0.99); } for (const m of sent) expect(JSON.stringify(m).length).toBeLessThan(12000); });
  it('a face is only kept if its owner said yes, and goes when they change their mind', () => {
    const { host, other, hostLink } = table(); host.scan('p2', views, [full(A)], F); expect(host.known.p2.body).toBeDefined(); expect(host.known.p2.face).toBe(undefined); expect(other.known.p2.face).toBe(undefined);
    other.allowFace(true); host.scan('p2', views, [full(A)], F); expect(other.known.p2.face).toBeDefined(); other.allowFace(false); for (const s of [host, other]) { expect(s.known.p2.face).toBe(undefined); expect(s.known.p2.body).toBeDefined(); }
    hostLink.onMessage('c1', { k: 'scan', id: 'p2', sig: oldSig(look(RED, BLACK)), looks: views.map(pack), prints: { body: ['nonsense'], face: packPrint(F) } }); expect(host.known.p2.body).toBe(undefined);
  });
  it('leaving forgets every scan', () => { const { host } = table(); host.scan('p2', views, [full(A)]); host.leave(); expect(host.known).toEqual({}); });
  it('someone who leaves the lobby and returns is still scanned', () => { const { host, hostLink } = table(); host.scan('p2', views); hostLink.onMessage('c1', { k: 'bye' }); expect(host.player('p2')).toBeUndefined(); hostLink.onMessage('c2', { k: 'hello', token: 'g', name: 'g', color: 0 }); expect(host.player('p2')!.scanned).toBe(true); });
  it('a match waits until everyone can be recognised', () => { const { host, other } = table(); expect(host.blocker()).toBe('Scan g first'); host.scan('p2', views); expect(host.blocker()).toBe('Ask someone to scan you'); other.scan('p1', views); expect(host.blocker()).toBe(null); });
  it('an older phone, which cannot scan its only rival, does not hold up the start', () => { const { host, hostLink } = table(); hostLink.onMessage('c1', { k: 'hello', token: 'g', name: 'g', color: 0 }); expect(host.blocker()).toBe('Scan g first'); host.scan('p2', views); expect(host.blocker()).toBe(null); });
  it('someone who joins late cannot shoot until they are scanned', () => {
    const { host, other, hostLink } = table(); host.scan('p2', views); other.scan('p1', views); host.start(); vi.advanceTimersByTime(5200); expect(host.state.phase).toBe('live');
    hostLink.onMessage('c3', { k: 'hello', token: 'late', name: 'late', color: 0, strict: true }); const hp = () => host.player('p1')!.hp; hostLink.onMessage('c3', { k: 'hit', to: 'p1', z: 'body' }); expect(hp()).toBe(100);
    other.scan('p3', views); hostLink.onMessage('c3', { k: 'hit', to: 'p1', z: 'body' }); expect(hp()).toBeLessThan(100);
  });
});
