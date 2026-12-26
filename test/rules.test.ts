import { describe, expect, it } from 'vitest';
import { Match, RULES, winner } from '../src/game/rules';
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
