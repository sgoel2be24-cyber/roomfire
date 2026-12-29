import { describe, expect, it } from 'vitest';
import { blastDamage, Match, RULES, winner } from '../src/game/rules';
const live = (n = 2, mode: 'solo' | 'teams' = 'solo', goal = 15) => { const m = new Match('p1', { mode, minutes: 5, goal }); for (let i = 1; i <= n; i++) m.join('p' + i, 'P' + i, 0); m.start(0); m.tick(RULES.countdownMs); m.drain(); return m; };
const T = RULES.countdownMs;
const shoot = (m: Match, by: string, to: string, from: number, n: number, zone: 'head' | 'body' = 'body') => { let c = 0; for (let i = 0; i < n; i++) if (m.hit(by, to, zone, from + i * 100)) c++; return c; };
describe('match', () => {
  it('needs two players and counts down before hits count', () => {
    const m = new Match('p1'); m.join('p1', 'A', 0); expect(m.start(0)).toBe(false); m.join('p2', 'B', 0); expect(m.start(0)).toBe(true);
    expect(m.hit('p1', 'p2', 'body', 100)).toBe(false); m.tick(T); expect(m.state.phase).toBe('live'); expect(m.hit('p1', 'p2', 'body', T + 1)).toBe(true); expect(m.get('p2')!.hp).toBe(91);
  });
  it('gives players different colours and balances teams', () => { const m = live(4, 'teams'); expect(new Set(m.state.players.map(p => p.color)).size).toBe(4); expect(m.state.players.filter(p => p.team === 0).length).toBe(2); });
  it('kills, respawns with a shield, and the shield ends', () => {
    const m = live(); shoot(m, 'p1', 'p2', T, 12); const b = m.get('p2')!; expect(b.alive).toBe(false); expect(m.get('p1')!.k).toBe(1); expect(b.d).toBe(1);
    m.tick(b.respawnAt); expect(b.alive).toBe(true); expect(b.hp).toBe(100); expect(m.hit('p1', 'p2', 'body', b.respawnAt + 10)).toBe(false); expect(m.hit('p1', 'p2', 'body', b.shieldUntil + 1)).toBe(true);
  });
  it('firing drops your own shield', () => { const m = live(); shoot(m, 'p1', 'p2', T, 12); const b = m.get('p2')!, r = b.respawnAt; m.tick(r); m.hit('p2', 'p1', 'body', r + 5); expect(m.hit('p1', 'p2', 'body', r + 10)).toBe(true); });
  it('ignores hits faster than the rifle fires', () => { const m = live(); let n = 0; for (let i = 0; i < 60; i++) if (m.hit('p1', 'p2', 'legs', T + i)) n++; expect(n).toBeLessThanOrEqual(RULES.burst + 1); });
  it('rejects self hits, friendly fire, unknown zones and strangers', () => { const m = live(4, 'teams'); const [a, b] = m.state.players.filter(p => p.team === 0); expect(m.hit(a.id, a.id, 'body', T)).toBe(false); expect(m.hit(a.id, b.id, 'body', T)).toBe(false); expect(m.hit(a.id, 'p2', 'nuke' as never, T)).toBe(false); expect(m.hit('zz', 'p2', 'body', T)).toBe(false); expect(m.hit(a.id, 'p2', '__proto__' as never, T)).toBe(false); });
  it('lets a last shot trade, but not later', () => { const m = live(); shoot(m, 'p1', 'p2', T, 12); expect(m.hit('p2', 'p1', 'body', T + 1100 + 200)).toBe(true); expect(m.hit('p2', 'p1', 'body', T + 1100 + 600)).toBe(false); });
  it('heals after a break', () => { const m = live(); m.hit('p1', 'p2', 'body', T); for (let t = T; t < T + 4900; t += 100) m.tick(t); expect(m.get('p2')!.hp).toBe(91); for (let t = T + 4900; t < T + 6500; t += 100) m.tick(t); expect(m.get('p2')!.hp).toBe(100); });
  it('ends at the goal and names a winner', () => { const m = live(2, 'solo', 1); shoot(m, 'p2', 'p1', T, 12); expect(m.state.phase).toBe('over'); expect(winner(m.state)).toEqual({ id: 'p2' }); expect(m.start(99999)).toBe(true); expect(m.get('p2')!.k).toBe(0); });
  it('ends on time, a tie is a draw', () => { const m = live(); m.tick(m.state.endsAt); expect(m.state.phase).toBe('over'); expect(winner(m.state)).toBe(null); });
  it('keeps the score of someone who drops and returns, ends if alone', () => { const m = live(3); shoot(m, 'p1', 'p2', T, 12); m.leave('p1'); expect(m.get('p1')!.online).toBe(false); m.join('p1', 'P1', 0); expect(m.get('p1')!.k).toBe(1); m.leave('p2'); m.leave('p3'); m.tick(T + 3000); expect(m.state.phase).toBe('over'); });
  it('caps players and cleans names', () => { const m = new Match('p1'); for (let i = 0; i < 8; i++) expect(m.join('x' + i, 'n', 0)).toBeTruthy(); expect(m.join('x9', 'n', 0)).toBe(null); expect(new Match('a').join('a', '\u0000  ', 99)!.name).toBe('Player'); });
});
describe('grenades', () => {
  const N = RULES.nade, boom = (m: Match, by: string, hits: [string, number][], at: number) => { const ok = m.launch(by, hits.map(h => h[0]), at); return ok && m.blast(by, hits, at + 800); };
  it('hurt most right beside the blast and nothing past its reach', () => { expect(blastDamage(0)).toBe(80); expect(blastDamage(N.near)).toBe(80); expect(blastDamage(N.reach)).toBe(20); expect(blastDamage(1.5)).toBeGreaterThan(20); expect(blastDamage(N.reach + 0.01)).toBe(0); for (const bad of [-1, NaN, Infinity]) expect(blastDamage(bad)).toBe(0); });
  it('one blast can catch several players, each once', () => { const m = live(4); expect(boom(m, 'p1', [['p2', 0], ['p3', 2.5], ['p3', 0], ['p1', 0], ['zz', 0], ['p4', 9]], T)).toBe(true); expect(['p1', 'p2', 'p3', 'p4'].map(i => m.get(i)!.hp)).toEqual([100, 20, 80, 100]); const e = m.drain(); expect(e[0]).toEqual({ e: 'launch', by: 'p1', near: ['p2', 'p3', 'p3', 'p4'] }); expect(e.at(-1)).toEqual({ e: 'blast', by: 'p1', to: ['p2', 'p3'] }); });
  it('needs a launch for every blast', () => { const m = live(); expect(m.blast('p1', [['p2', 0]], T)).toBe(false); expect(boom(m, 'p1', [['p2', 0]], T)).toBe(true); expect(m.blast('p1', [['p2', 0]], T + 900)).toBe(false); m.launch('p1', [], T + 2000); expect(m.blast('p1', [['p2', 0]], T + 2000 + N.longestMs + 1)).toBe(false); });
  it('two to carry, then one every 20 seconds, full again after respawn', () => {
    const m = live(3); const tries = (from: number, n: number) => { let c = 0; for (let i = 0; i < n; i++) if (m.launch('p1', [], from + i * N.gapMs)) c++; return c; }; expect(tries(T, 5)).toBe(2); expect(tries(T + 10000, 3)).toBe(0); expect(tries(T + N.everyMs, 3)).toBe(1);
    shoot(m, 'p2', 'p1', T + 25000, 12); const at = m.get('p1')!.respawnAt; expect(m.launch('p1', [], at - 1)).toBe(false); m.tick(at); expect(tries(at, 5)).toBe(2);
  });
  it('spares teammates, shields and players who are out', () => { const m = live(4, 'teams'), [a, b] = m.state.players.filter(p => p.team === 0), [c, d] = m.state.players.filter(p => p.team === 1); d.shieldUntil = T + 9000; expect(boom(m, a.id, [[b.id, 0], [c.id, 0], [d.id, 0]], T)).toBe(true); expect([b.hp, c.hp, d.hp]).toEqual([100, 20, 100]); });
  it('still counts when the thrower goes out first, and gives the point', () => { const m = live(); m.hit('p1', 'p2', 'body', T); m.hit('p1', 'p2', 'body', T + 100); m.hit('p1', 'p2', 'body', T + 200); m.launch('p1', ['p2'], T + 300); shoot(m, 'p2', 'p1', T + 300, 12); expect(m.get('p1')!.alive).toBe(false); expect(m.blast('p1', [['p2', 0]], T + 1500)).toBe(true); expect(m.get('p2')!.alive).toBe(false); expect(m.get('p1')!.k).toBe(1); expect(m.drain().some(e => e.e === 'kill' && e.zone === 'blast')).toBe(true); });
  it('nothing before the start, and nothing from someone nobody scanned', () => { const m = new Match('p1'); m.join('p1', 'A', 0)!.strict = true; m.join('p2', 'B', 0)!.scanned = true; m.get('p1')!.scanned = true; expect(m.launch('p1', [], 0)).toBe(false); m.start(0); m.tick(T); m.join('p3', 'C', 0); expect(m.launch('p3', [], T + 10)).toBe(false); expect(m.launch('p1', [], T + 10)).toBe(true); });
  it('launching drops your own shield', () => { const m = live(); m.get('p1')!.shieldUntil = T + 2000; m.launch('p1', [], T); expect(m.get('p1')!.shieldUntil).toBe(T); });
});
