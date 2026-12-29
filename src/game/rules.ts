/** Match rules. Pure and host-run: one phone owns this state, everyone else sees snapshots of it. */
export type Zone = 'head' | 'body' | 'legs';
/** What did it: a shot to some part, or a grenade. */
export type Cause = Zone | 'blast';
export type Phase = 'lobby' | 'count' | 'live' | 'over';
export interface Settings { mode: 'solo' | 'teams'; minutes: number; goal: number }
export interface Player {
  id: string; name: string; color: number; team: 0 | 1; hp: number; alive: boolean;
  k: number; d: number; respawnAt: number; shieldUntil: number; hurtAt: number; online: boolean; bot?: boolean; scanned?: boolean;
  /** This phone gives hits only on scanned players. Older versions of the game do not say so. */
  strict?: boolean;
  /** This player lets the others' phones recognise their face. */
  face?: boolean;
}
export interface MatchState { phase: Phase; players: Player[]; settings: Settings; startsAt: number; endsAt: number; hostId: string; practice?: boolean; /** The host's game knows grenades. Older versions do not, and then nobody gets the button. */ nades?: boolean }
export type GameEvent =
  | { e: 'hit'; by: string; to: string; dmg: number; zone: Cause; hp: number }
  | { e: 'kill'; by: string; to: string; zone: Cause }
  /** A grenade is on its way to land beside these players, and has gone off. */
  | { e: 'launch'; by: string; near: string[] }
  | { e: 'blast'; by: string; to: string[] }
  | { e: 'respawn'; id: string }
  | { e: 'phase'; phase: Phase };

export const RULES = {
  maxHp: 100, damage: { head: 18, body: 9, legs: 6 } as Record<Zone, number>,
  shotsPerSecond: 10, burst: 4, mag: 40, reloadMs: 1900,
  regenDelayMs: 5000, regenPerSecond: 18, respawnMs: 4000, shieldMs: 2500, countdownMs: 5000,
  tradeMs: 250, maxPlayers: 8,
  /** Two to carry, full again when you return, and one more every 20 s. Distances in metres. */
  nade: { carry: 2, everyMs: 20000, gapMs: 700, near: 0.7, reach: 2.5, most: 80, least: 20, longestMs: 4000 },
};
/** Full damage right beside the blast, less further out, none past its reach. */
export function blastDamage(metres: number): number {
  const { near, reach, most, least } = RULES.nade; if (!(metres >= 0) || metres > reach) return 0;
  return Math.round(most - (most - least) * Math.max(0, metres - near) / (reach - near));
}
export const COLORS = [
  { name: 'Teal', hex: '#17c3cf' }, { name: 'Coral', hex: '#ff5d4a' }, { name: 'Lime', hex: '#8fd14f' }, { name: 'Violet', hex: '#9a6bff' },
  { name: 'Sun', hex: '#ffc12e' }, { name: 'Pink', hex: '#ff6fb5' }, { name: 'Blue', hex: '#2f7bff' }, { name: 'White', hex: '#dfe7ea' },
];
export const TEAM = [{ name: 'Teal', hex: '#17c3cf' }, { name: 'Coral', hex: '#ff5d4a' }];

export class Match {
  state: MatchState;
  private buckets = new Map<string, { tokens: number; at: number }>();
  private diedAt = new Map<string, number>();
  private pouch = new Map<string, { left: number; at: number; last: number; flying: number[] }>();
  private regenAt = 0;
  events: GameEvent[] = [];

  constructor(hostId: string, settings: Settings = { mode: 'solo', minutes: 5, goal: 15 }) {
    this.state = { phase: 'lobby', players: [], settings, startsAt: 0, endsAt: 0, hostId, nades: true };
  }
  get(id: string) { return this.state.players.find(p => p.id === id); }

  /** Add a player, or bring back one who dropped out: score is kept. Returns null when full. */
  join(id: string, name: string, color: number): Player | null {
    const clean = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 14) || 'Player';
    let p = this.get(id);
    if (p) { p.online = true; p.name = clean; return p; }
    if (this.state.players.length >= RULES.maxPlayers) return null;
    const taken = new Set(this.state.players.map(q => q.color));
    let c = Number.isInteger(color) && color >= 0 && color < COLORS.length ? color : 0;
    for (let i = 0; i < COLORS.length && taken.has(c); i++) c = (c + 1) % COLORS.length;
    const size = (t: number) => this.state.players.filter(q => q.team === t).length;
    p = { id, name: clean, color: c, team: size(0) <= size(1) ? 0 : 1, hp: RULES.maxHp, alive: true, k: 0, d: 0, respawnAt: 0, shieldUntil: 0, hurtAt: 0, online: true };
    this.state.players.push(p);
    return p;
  }
  /** In the lobby a leaver disappears; mid-match they stay on the board as offline. */
  leave(id: string) {
    const p = this.get(id); if (!p) return;
    if (this.state.phase === 'lobby' || this.state.phase === 'over') this.state.players = this.state.players.filter(q => q !== p);
    else p.online = false;
  }
  setTeam(id: string, team: 0 | 1) { const p = this.get(id); if (p && this.state.phase === 'lobby') p.team = team; }
  configure(s: Partial<Settings>) { if (this.state.phase === 'lobby' || this.state.phase === 'over') Object.assign(this.state.settings, s); }

  /** Players nobody could hit yet: not scanned, while someone else's phone needs the scan to know them. */
  unscanned() { const on = this.state.players.filter(p => p.online); return on.filter(p => !p.scanned && !p.bot && on.some(q => q !== p && q.strict)); }
  canStart(): string | null {
    const on = this.state.players.filter(p => p.online);
    if (on.length < 2) return 'Waiting for another player';
    if (this.state.settings.mode === 'teams' && new Set(on.map(p => p.team)).size < 2) return 'Each team needs a player';
    const left = this.unscanned(), first = left.find(p => p.id !== this.state.hostId);
    if (left.length) return first ? `Scan ${first.name} first` : 'Ask someone to scan you';
    return null;
  }
  start(now: number): boolean {
    if (this.canStart() || this.state.phase === 'live' || this.state.phase === 'count') return false;
    this.state.players = this.state.players.filter(p => p.online);
    for (const p of this.state.players) Object.assign(p, { hp: RULES.maxHp, alive: true, k: 0, d: 0, respawnAt: 0, shieldUntil: 0, hurtAt: 0 });
    this.buckets.clear(); this.diedAt.clear(); this.pouch.clear();
    this.state.startsAt = now + RULES.countdownMs;
    this.state.endsAt = this.state.startsAt + this.state.settings.minutes * 60000;
    this.setPhase('count');
    return true;
  }
  toLobby() { if (this.state.phase !== 'lobby') { this.state.players = this.state.players.filter(p => p.online); this.setPhase('lobby'); } }
  end() { if (this.state.phase === 'live' || this.state.phase === 'count') this.setPhase('over'); }
  private setPhase(phase: Phase) { this.state.phase = phase; this.events.push({ e: 'phase', phase }); }

  /** A phone says it hit someone. The host decides whether it counts. */
  hit(by: string, to: string, zone: Zone, now: number): boolean {
    const a = this.get(by), b = this.get(to);
    if (!a || !b || !Object.hasOwn(RULES.damage, zone) || !this.fair(a, b, now)) return false;
    if (!a.alive && now - (this.diedAt.get(by) ?? 0) > RULES.tradeMs) return false;
    if (!this.spend(by, now)) return false;
    this.hurt(a, b, RULES.damage[zone], zone, now); return true;
  }
  /** Can this player be hurt by that one right now? */
  private fair(a: Player, b: Player, now: number) {
    return this.state.phase === 'live' && a !== b && b.alive && b.online && now >= b.shieldUntil && !(this.state.settings.mode === 'teams' && a.team === b.team)
      && (!!this.state.practice || !this.unscanned().includes(a)); // joined late: no shooting while nobody can shoot back
  }
  private hurt(a: Player, b: Player, dmg: number, zone: Cause, now: number) {
    const by = a.id, to = b.id; a.shieldUntil = Math.min(a.shieldUntil, now); // shooting drops your own shield
    b.hp = Math.max(0, b.hp - dmg); b.hurtAt = now;
    this.events.push({ e: 'hit', by, to, dmg, zone, hp: Math.ceil(b.hp) });
    if (b.hp <= 0) {
      b.alive = false; b.d++; a.k++; b.respawnAt = now + RULES.respawnMs; this.diedAt.set(to, now);
      this.events.push({ e: 'kill', by, to, zone });
      if (!this.state.practice && this.score(a) >= this.state.settings.goal) this.end();
    }
  }
  /** A phone fired a grenade. `near` are the players it is heading for, who get a warning. */
  launch(by: string, near: string[], now: number): boolean {
    const a = this.get(by), n = RULES.nade; if (this.state.phase !== 'live' || !a?.alive || (!this.state.practice && this.unscanned().includes(a))) return false;
    const p = this.pouch.get(by) ?? { left: n.carry, at: now, last: -n.gapMs, flying: [] }; this.pouch.set(by, p);
    p.left = Math.min(n.carry, p.left + (now - p.at) / n.everyMs * 1.05); p.at = now; // a little slack for clocks that differ
    if (p.left < 0.99 || now - p.last < n.gapMs * 0.7) return false;
    p.left = Math.max(0, p.left - 1); p.last = now; p.flying = [...p.flying.filter(t => now - t < n.longestMs), now]; a.shieldUntil = Math.min(a.shieldUntil, now);
    this.events.push({ e: 'launch', by, near: near.filter(id => { const b = this.get(id); return !!b && this.fair(a, b, now); }) });
    return true;
  }
  /** It went off. `hits` are the recognised players the phone saw around it and how far away they were. It still counts if the thrower has gone out meanwhile. */
  blast(by: string, hits: [string, number][], now: number): boolean {
    const a = this.get(by), p = this.pouch.get(by), n = RULES.nade; if (!a || !p || this.state.phase !== 'live') return false;
    p.flying = p.flying.filter(t => now - t < n.longestMs); if (p.flying.length === 0) return false; p.flying.shift();
    const to: string[] = []; for (const [id, metres] of hits) { const b = this.get(id), dmg = blastDamage(metres); if (b && dmg && !to.includes(id) && this.fair(a, b, now)) { to.push(id); this.hurt(a, b, dmg, 'blast', now); } }
    this.events.push({ e: 'blast', by, to }); return true;
  }
  /** Token bucket: nobody lands more hits than the rifle can fire. */
  private spend(id: string, now: number) {
    const b = this.buckets.get(id) ?? { tokens: RULES.burst, at: now };
    b.tokens = Math.min(RULES.burst, b.tokens + (now - b.at) / 1000 * RULES.shotsPerSecond * 1.1); b.at = now;
    this.buckets.set(id, b);
    if (b.tokens < 1) return false;
    b.tokens--; return true;
  }
  private score(p: Player) { return this.state.settings.mode === 'teams' ? teamScore(this.state, p.team) : p.k; }

  /** Advance clocks. Returns true when something visible changed. */
  tick(now: number): boolean {
    const s = this.state; let changed = false;
    if (s.phase === 'count' && now >= s.startsAt) { this.setPhase('live'); changed = true; }
    if (s.phase === 'live') {
      const dt = Math.min(1, Math.max(0, (now - (this.regenAt || now)) / 1000));
      for (const p of s.players) {
        if (!p.alive && now >= p.respawnAt) { p.alive = true; p.hp = RULES.maxHp; { const q = this.pouch.get(p.id); if (q) { q.left = RULES.nade.carry; q.at = now; } } p.shieldUntil = now + RULES.shieldMs; this.events.push({ e: 'respawn', id: p.id }); changed = true; }
        else if (p.alive && p.hp < RULES.maxHp && now - p.hurtAt > RULES.regenDelayMs) { p.hp = Math.min(RULES.maxHp, p.hp + RULES.regenPerSecond * dt); changed = true; }
      }
      if (now >= s.endsAt) { this.end(); changed = true; }
      else if (!s.practice && s.players.filter(p => p.online).length < 2) { this.end(); changed = true; }
    }
    this.regenAt = now;
    return changed;
  }
  drain() { const e = this.events; this.events = []; return e; }
}

export const teamScore = (s: MatchState, team: number) => s.players.reduce((n, p) => n + (p.team === team ? p.k : 0), 0);
export const ranking = (s: MatchState) => [...s.players].filter(p => !p.bot).sort((a, b) => b.k - a.k || a.d - b.d);
/** Who won: a team index, a player id, or null for a draw. */
export function winner(s: MatchState): { team: number } | { id: string } | null {
  if (s.settings.mode === 'teams') { const a = teamScore(s, 0), b = teamScore(s, 1); return a === b ? null : { team: a > b ? 0 : 1 }; }
  const r = ranking(s); return r.length > 1 && r[0].k === r[1].k && r[0].d === r[1].d ? null : r[0] ? { id: r[0].id } : null;
}
