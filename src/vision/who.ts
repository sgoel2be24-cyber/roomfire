import { fit, similarity } from './outfit';
import { alike, KINDS, unit, type Kind, type Print } from './prints';
/**
 * Decides who a body is. The body print leads (hair, build, skin, clothes and shoes together), the face confirms or overrules it
 * when it can be seen, and the clothes' colours are the quick check in every picture. All three come from one scan in the lobby.
 */
/** What a scan taught us about a player: clothes from each side, and where the phone could, body prints from each side and in different light, and a face print. */
export interface Known { wear: number[][]; body?: Print[]; face?: number[] }
/** What the camera has gathered about one body, and who we last said it was. */
export interface Body {
  votes: Record<string, number>; latest: Record<string, number>; weight: number; looks: number; prev?: number[];
  print?: number[]; /** Only the top half shows. */ half?: boolean; prints: number; face?: number[]; faces: number; name?: string;
}
export const nobody = (): Body => ({ votes: {}, latest: {}, weight: 0, looks: 0, prints: 0, faces: 0 });
/** Someone else stepped into this spot: forget everything. */
const forget = (b: Body) => { Object.assign(b, nobody()); b.prev = b.print = b.face = b.name = undefined; };

/** Add the clothes from one picture. Clear sightings count for more; about eight clear ones are remembered. */
export function look(b: Body, sig: number[], known: Record<string, Known>, clear = 1) {
  if (b.prev && similarity(b.prev, sig) < 0.6) forget(b);
  b.prev = sig; b.looks++; b.weight = Math.min(8, b.weight + clear);
  for (const id in known) {
    const s = fit(sig, known[id].wear); b.latest[id] = id in b.latest ? (b.latest[id] + s) / 2 : s;
    b.votes[id] = id in b.votes ? b.votes[id] + (s - b.votes[id]) * Math.min(1, clear / b.weight) : s;
  }
}
const blend = (old: number[] | undefined, now: number[], k: number) => old ? unit(old.map((v, i) => v * (1 - k) + now[i] * k)) : now;
/** Add a body print, and a face print if the face was visible. The last few are averaged. */
export function meet(b: Body, print: number[], face?: number[], half = false) {
  if (b.print && alike(b.print, print) < 0.5) { const { prev, votes, latest, weight, looks } = b; forget(b); Object.assign(b, { prev, votes, latest, weight, looks }); }
  b.prints++; b.print = blend(b.half === half ? b.print : undefined, print, Math.max(0.35, 1 / b.prints)); b.half = half; if (face) { b.faces++; b.face = blend(b.face, face, Math.max(0.3, 1 / b.faces)); }
}

export interface Name { id: string | null; sure: boolean }
/** All scores are shifted so that this is the line between a player and a stranger. */
const PLAYER = 0.8;
/** Where that line falls for body prints and for clothes alone, measured on real people. */
const BODY = 0.75, WEAR = 0.84;
/** Blurred and half pictures make everyone look a little more alike, so those have to fit better. */
const HARDER: Record<Kind, number> = { full: 0, top: 0, warm: 0, cool: 0, dim: 0, blur: 0.04, topwarm: 0.04, topblur: 0.07 };
const worked = new WeakMap<number[], WeakMap<Known, number>>();
/** How much this body looks like the scanned player, -1..1, by whichever side, light and part of the body fits best. */
export function resembles(b: Body, k: Known): number {
  if (!b.print || !k.body) return -1; let m = worked.get(b.print); if (!m) worked.set(b.print, m = new WeakMap());
  let s = m.get(k); if (s === undefined) { s = -1; for (const t of k.body) if (b.half || !t.kind.startsWith('top')) s = Math.max(s, alike(t.print, b.print) - HARDER[t.kind]); m.set(k, s); }
  return s;
}
/** Someone who was in the same picture as a recognised player, so cannot be them, though they look a bit like them. */
export interface Stranger { like: string; print: number[]; half: boolean }
/** Remember such people, so that later, alone in the picture, they are not taken for the player. Nothing is learned from a mirror image or a twin. */
export function rule(out: Stranger[], bodies: Body[], names: Name[], known: Record<string, Known>) {
  names.forEach((n, i) => {
    const me = bodies[i], k = n.id ? known[n.id] : undefined; if (!n.id || !n.sure || !k?.body || me.prints < 2) return; const mine = resembles(me, k);
    bodies.forEach((o, j) => {
      if (j === i || o.prints < 2 || !o.print || names[j].id) return; const s = resembles(o, k); if (s < BODY - 0.15 || mine - s < 0.04 || alike(o.print, me.print!) > 0.8) return;
      const same = out.find(x => x.like === n.id && x.half === !!o.half && alike(x.print, o.print!) > 0.85);
      if (same) same.print = blend(same.print, o.print, 0.3); else { out.push({ like: n.id!, print: o.print, half: !!o.half }); if (out.length > 24) out.shift(); }
    });
  });
}
const CLOSE = 0.015, SURE = 0.05, KEEP = 0.03;
/** A matching face lifts the score, another face sinks it: strangers' faces score about 0.06 against a scan, the same person's about 0.6. */
const LIFT = 0.25;
export const faceSays = (cos: number) => Math.min(LIFT, Math.max(-0.2, (cos - 0.27) * 0.8));
/** Look at a face only when it can decide something: this body already resembles a player who said yes to using theirs. */
export const faceHelps = (b: Body, known: Record<string, Known>) => !!b.print && Object.values(known).some(k => k.face && resembles(b, k) > BODY - LIFT);
/** How well a body fits a player, or null when it cannot be them or there is not enough to go on yet. `prints`: this phone can make body prints. */
export function score(b: Body, id: string, k: Known, prints: boolean, strangers: Stranger[] = []): number | null {
  const wear = b.votes[id]; if (b.looks < 2 || wear === undefined) return null;
  if (k.body && prints) {
    if (!b.print || wear < 0.4 || b.latest[id] < 0.35) return null; // lamp light changes colours a lot; the print has the last word
    const like = resembles(b, k), face = k.face && b.face ? alike(k.face, b.face) : null;
    if ((face ?? 0) < 0.45 && strangers.some(x => x.like === id && x.half === !!b.half && alike(x.print, b.print!) > like + 0.02)) return null;
    return PLAYER - BODY + like + (face === null ? 0 : faceSays(face));
  }
  return b.latest[id] < WEAR - 0.1 ? null : PLAYER - WEAR + wear;
}
/**
 * Name everyone in the picture together: the best fit overall, where no two bodies share a name, so a mirror image or a lookalike beside a player gets none.
 * Only a scanned player who really fits gets a name. Strangers and toss-ups stay unnamed.
 */
export function identify(bodies: Body[], others: string[], known: Record<string, Known>, prints = false, strangers: Stranger[] = []): Name[] {
  const picks = bodies.map(b => {
    const l: [string | null, number][] = []; for (const id of others) { const s = known[id] ? score(b, id, known[id], prints, strangers) : null; if (s !== null) l.push([id, s + (b.name === id ? KEEP : 0)]); }
    return [...l, [null, PLAYER] as [null, number]].sort((p, q) => q[1] - p[1]).filter(p => p[1] >= PLAYER);
  });
  let best = -Infinity, chosen: number[] = [];
  const walk = (i: number, sum: number, at: number[], used: string[]) => {
    if (i === picks.length) { if (sum > best) { best = sum; chosen = at; } return; }
    picks[i].forEach(([id, s], k) => { if (!(id && used.includes(id)) && k < 4) walk(i + 1, sum + s, [...at, k], id ? [...used, id] : used); });
  };
  walk(0, 0, [], []);
  const ids = picks.map((l, i) => l[chosen[i]][0]);
  return bodies.map((b, i) => {
    const id = ids[i]; if (!id) return { id: null, sure: false };
    const rival = Math.max(0, ...picks[i].filter(([o]) => o && o !== id && !ids.some((x, j) => j !== i && x === o)).map(p => p[1])), lead = picks[i][chosen[i]][1] - rival;
    if (lead < CLOSE) return { id: null, sure: false };
    b.name = id; return { id, sure: lead > SURE };
  });
}
/** Would the game mix these two up? Faces can still tell apart two people dressed the same. */
export function twins(a: Known, b: Known): boolean {
  const whole = (k: Known) => k.body!.filter(p => p.kind === 'full');
  if (a.body && b.body) return Math.max(...whole(a).map(v => Math.max(...whole(b).map(w => alike(v.print, w.print))))) > 0.8 && !(a.face && b.face && alike(a.face, b.face) < 0.3);
  return Math.max(...a.wear.map(v => fit(v, b.wear))) > 0.93;
}
/** How many prints a scan keeps of each kind, spread over the turn. */
export const KEEPS: Record<Kind, number> = { full: 3, top: 3, warm: 2, blur: 2, topwarm: 2, topblur: 2, cool: 2, dim: 1 };
/** 0..1: how complete a scan's prints are. */
export const learned = (l: Print[]) => Math.min(1, ...KINDS.map(k => l.filter(p => p.kind === k).length / (k === 'full' ? 6 : KEEPS[k])));
export const settle = (l: Print[]): Print[] => KINDS.flatMap(kind => sides(l.filter(p => p.kind === kind).map(p => p.print), KEEPS[kind]).map(print => ({ kind, print })));
/** The prints of a turn as one print per side. */
export const sides = (prints: number[][], n = 3): number[][] => Array.from({ length: Math.min(n, prints.length) }, (_, i, m = Math.min(n, prints.length)) => { const l = prints.slice(Math.floor(i * prints.length / m), Math.floor((i + 1) * prints.length / m)); return unit(l[0].map((_, k) => l.reduce((s, p) => s + p[k], 0))); });

// On the wire: one letter per number, scaled to the largest. Comparing prints does not depend on the scale.
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export const packPrint = (p: number[]) => { const top = Math.max(...p.map(Math.abs)) || 1; return p.map(v => LETTERS[Math.round(v / top * 31) + 32]).join(''); };
export const unpackPrint = (s: string) => unit([...s].map(c => LETTERS.indexOf(c) - 32));
const isPrint = (s: unknown, n: number): s is string => typeof s === 'string' && s.length === n && /^[A-Za-z0-9+/]+$/.test(s) && /[^g]/.test(s);
/** A body print with its kind as the first letter. */
export const packBody = (p: Print) => LETTERS[KINDS.indexOf(p.kind)] + packPrint(p.print);
export const unpackBody = (s: string): Print => ({ kind: KINDS[LETTERS.indexOf(s[0])], print: unpackPrint(s.slice(1)) });
const MOST = Object.values(KEEPS).reduce((a, b) => a + b);
export const validBody = (l: unknown): l is string[] => Array.isArray(l) && l.length > 0 && l.length <= MOST && l.every(s => typeof s === 'string' && !!s && LETTERS.indexOf(s[0]) < KINDS.length && isPrint(s.slice(1), 512)) && l.some(s => s[0] === LETTERS[0]);
export const validFace = (s: unknown): s is string => isPrint(s, 128);
