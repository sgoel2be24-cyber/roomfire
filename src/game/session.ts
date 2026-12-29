import { Match, RULES, type GameEvent, type MatchState, type Settings, type Zone } from './rules';
import type { Link, Msg } from '../net/link';
import { average, oldSig, pack, unpack, validPack, validSig } from '../vision/outfit';
import { packBody, packPrint, unpackBody, unpackPrint, validBody, validFace, type Known } from '../vision/who';
import type { Print } from '../vision/prints';

/** One player's view of a match, whether this phone hosts it or not. */
export class Session {
  state: MatchState; me = ''; code = '';
  /** What the scans say about every player, whichever version of the game made them. */
  known: Record<string, Known> = {};
  private sigs: Record<string, number[]> = {}; private looks: Record<string, string[]> = {}; private prints: Record<string, { body: string[]; face?: string }> = {};
  onState: () => void = () => {}; onEvent: (e: GameEvent) => void = () => {}; onStatus: (s: 'lost' | 'back' | 'gone' | 'full') => void = () => {};
  private match?: Match; private ids = new Map<string, string>(); private tokens = new Map<string, string>(); private timer = 0; private sent = 0; private dirty = true; private skew = 0; private best = Infinity; private practice = false;

  constructor(private link: Link, private who: { token: string; name: string; color: number; face?: boolean }) {
    this.state = new Match('').state;
    link.onStatus = s => { if (s === 'back') this.hello(); this.onStatus(s); };
    if (link.isHost) {
      this.me = 'p1'; this.tokens.set(who.token, 'p1'); this.match = new Match('p1'); Object.assign(this.match.join('p1', who.name, who.color)!, { strict: true, face: !!who.face }); this.state = this.match.state;
      link.onPeer = (c, here) => { if (!here) this.gone(c); };
      link.onMessage = (c, m) => this.hostHears(c, m);
      this.timer = window.setInterval(() => this.pump(), 50);
    } else {
      link.onMessage = (_, m) => this.clientHears(m);
      this.hello(); this.timer = window.setInterval(() => { if (!this.me) this.hello(); }, 1500);
    }
  }
  /** Alone: whoever the camera sees is the target. */
  static practice(link: Link, who: { token: string; name: string; color: number }) {
    const s = new Session(link, who), m = s.match!; s.practice = true; m.state.practice = true;
    m.join('bot', 'Target', (who.color + 1) % 8)!.bot = true; m.state.settings = { mode: 'solo', minutes: 3, goal: 999 };
    return s;
  }
  get isHost() { return this.link.isHost; }
  /** The host's clock, so every phone counts down together. */
  now() { return Date.now() + this.skew; }
  mine() { return this.state.players.find(p => p.id === this.me); }
  player(id: string) { return this.state.players.find(p => p.id === id); }

  hit(to: string, zone: Zone) { this.match ? this.match.hit(this.me, to, zone, Date.now()) && this.pump(true) : this.link.toHost({ k: 'hit', to, z: zone }); }
  launch(near: string[]) { this.match ? this.match.launch(this.me, near, Date.now()) && this.pump(true) : this.link.toHost({ k: 'launch', near }); }
  blast(hits: [string, number][]) { this.match ? this.match.blast(this.me, hits, Date.now()) && this.pump(true) : this.link.toHost({ k: 'blast', hits: hits.map(([id, m]) => [id, Math.round(m * 100) / 100]) }); }
  /** `sig` is for phones that still run an older version. */
  scan(id: string, views: number[][], body?: Print[], face?: number[]) {
    const sig = oldSig(average(views)), looks = views.map(pack), prints = body?.length ? { body: body.map(packBody), ...(face && { face: packPrint(face) }) } : null;
    this.match ? this.saveScan(id, sig, looks, prints) : this.link.toHost({ k: 'scan', id, sig, looks, prints });
  }
  /** Each player decides on their own phone whether others may use their face. Saying no also removes it. */
  allowFace(yes: boolean) { this.who.face = yes; this.match ? this.saveFace(this.me, yes) : this.link.toHost({ k: 'face', yes }); }
  team(id: string, team: 0 | 1) { if (this.match) { this.match.setTeam(id, team); this.touch(); } else if (id === this.me) this.link.toHost({ k: 'team', team }); }
  configure(s: Partial<Settings>) { this.match?.configure(s); this.touch(); }
  blocker() { return this.match?.canStart() ?? null; }
  start() { const ok = this.match?.start(Date.now()); this.touch(); return !!ok; }
  toLobby() { this.match?.toLobby(); this.touch(); }
  leave() { clearInterval(this.timer); this.link.close(); this.known = {}; this.prints = {}; this.looks = {}; this.sigs = {}; this.onState = () => {}; this.onEvent = () => {}; this.onStatus = () => {}; }

  private hello() { this.link.toHost({ k: 'hello', token: this.who.token, name: this.who.name, color: this.who.color, strict: true, face: !!this.who.face }); }
  private touch() { if (this.match) { this.dirty = true; this.pump(true); } }
  private saveScan(id: string, sig: unknown, looks: unknown, prints: unknown) {
    const p = this.match?.get(id); if (!p || !validSig(sig)) return;
    this.sigs[id] = sig; if (validPack(looks)) this.looks[id] = looks; else delete this.looks[id];
    const { body, face } = (prints ?? {}) as { body?: unknown; face?: unknown }; if (validBody(body)) this.prints[id] = { body, ...(p.face && validFace(face) && { face }) }; else delete this.prints[id];
    p.scanned = true; this.learn(); this.tellScans(); this.touch();
  }
  private saveFace(id: string, yes: boolean) { const p = this.match?.get(id); if (!p) return; p.face = yes; if (!yes && this.prints[id]?.face) { delete this.prints[id].face; this.learn(); this.tellScans(); } this.touch(); }
  /** Prints go one player at a time: together they would be too long for one message. */
  private tellScans() {
    for (const id in this.sigs) this.link.toAll({ k: 'prints', id, prints: this.prints[id] ?? null }, 'prints_' + id);
    this.link.toAll({ k: 'sigs', sigs: this.sigs }, 'sigs'); this.link.toAll({ k: 'looks', looks: this.looks }, 'looks'); }
  private learn() { this.known = {}; for (const id in this.sigs) { const q = this.prints[id]; this.known[id] = { wear: this.looks[id]?.map(unpack) ?? [this.sigs[id]], ...(q && { body: q.body.map(unpackBody) }), ...(q?.face && { face: unpackPrint(q.face) }) }; } }
  private gone(c: string) { const id = this.ids.get(c); if (!id) return; this.ids.delete(c); if (![...this.ids.values()].includes(id)) { this.match!.leave(id); this.touch(); } }

  private hostHears(c: string, m: Msg) {
    const match = this.match!, id = this.ids.get(c);
    if (m.k === 'hello') {
      const token = String(m.token ?? '').slice(0, 40); if (!token) return;
      let pid = this.tokens.get(token); if (pid === 'p1') return;
      if (!pid) { pid = 'p' + (this.tokens.size + 1); this.tokens.set(token, pid); }
      const p = match.join(pid, String(m.name ?? ''), Number(m.color)); if (!p) { this.tokens.delete(token); return this.link.toOne(c, { k: 'full' }); }
      this.ids.set(c, pid); p.scanned = pid in this.sigs; p.strict = m.strict === true; p.face = m.face === true; if (!p.face && this.prints[pid]?.face) { delete this.prints[pid].face; this.learn(); } this.link.toOne(c, { k: 'you', id: pid }); this.tellScans(); return this.touch();
    }
    if (!id) return;
    if (m.k === 'hit') { if (match.hit(id, String(m.to), m.z as Zone, Date.now())) this.pump(true); }
    else if (m.k === 'launch') { if (match.launch(id, Array.isArray(m.near) ? m.near.slice(0, RULES.maxPlayers).map(String) : [], Date.now())) this.pump(true); }
    else if (m.k === 'blast') { const l = Array.isArray(m.hits) ? m.hits.slice(0, RULES.maxPlayers).filter((h: unknown): h is [string, number] => Array.isArray(h) && typeof h[0] === 'string' && typeof h[1] === 'number') : []; if (match.blast(id, l, Date.now())) this.pump(true); }
    else if (m.k === 'team' && (m.team === 0 || m.team === 1)) { match.setTeam(id, m.team); this.touch(); }
    else if (m.k === 'scan') this.saveScan(String(m.id), m.sig, m.looks, m.prints);
    else if (m.k === 'face') this.saveFace(id, m.yes === true);
    else if (m.k === 'bye') this.gone(c);
  }
  private clientHears(m: Msg) {
    if (m.k === 'you') this.me = String(m.id);
    else if (m.k === 'full') this.onStatus('full');
    else if (m.k === 'sigs') { this.sigs = Object.fromEntries(Object.entries(m.sigs ?? {}).filter(e => validSig(e[1]))); this.learn(); this.onState(); }
    else if (m.k === 'prints') { const q = m.prints as { body?: unknown; face?: unknown } | null, id = String(m.id); if (q && validBody(q.body)) this.prints[id] = { body: q.body, ...(validFace(q.face) && { face: q.face }) }; else delete this.prints[id]; this.learn(); this.onState(); }
    else if (m.k === 'looks') { this.looks = Object.fromEntries(Object.entries(m.looks ?? {}).filter(e => validPack(e[1]))); this.learn(); this.onState(); }
    else if (m.k === 'state') {
      const lag = Date.now() - Number(m.at); if (Math.abs(lag) < this.best || lag < -this.skew) { this.best = Math.min(this.best, Math.abs(lag)); this.skew = -lag; }
      this.state = m.s as MatchState; this.onState();
    } else if (m.k === 'ev') for (const e of m.list as GameEvent[]) this.onEvent(e);
  }
  /** Host heartbeat: advance the match, send what changed. State goes at most ~12 times a second, at least once a second. */
  private pump(now = false) {
    const t = Date.now(), match = this.match!; if (match.tick(t)) this.dirty = true;
    const list = match.drain();
    if (list.length) { this.dirty = true; this.link.toAll({ k: 'ev', list }); }
    if ((this.dirty && (now || list.length || t - this.sent > 80)) || t - this.sent > 1000) {
      this.dirty = false; this.sent = t; this.state = match.state; this.link.toAll({ k: 'state', s: match.state, at: t }, 'state'); this.onState();
    }
    for (const e of list) this.onEvent(e);
  }
}
export { RULES };
