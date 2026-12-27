import { isMsg, LinkError, type Link, type Msg } from './link';
/**
 * The link version, opened from claude.ai, cannot use WebRTC, so it plays through the page's live room instead.
 * Every viewer may set presence, whatever their role, so messages travel in a short, numbered outbox there.
 */
interface RoomPeer { peer: string; sameTab: boolean; kind: string; presence: Record<string, unknown> }
interface Room { presence(p: Record<string, unknown>): Promise<void>; peers(): readonly RoomPeer[]; onPeers(f: (c: { peers: readonly RoomPeer[]; left: readonly RoomPeer[] }) => void, e?: (e: unknown) => void): () => void; onConnection(f: (up: boolean) => void): () => void; leave(): Promise<void> }
type Out = [n: number, to: string, msg: Msg];
declare global { interface Window { claude?: { use(name: string): Promise<unknown> } } }

export const onClaude = () => typeof window.claude?.use === 'function';
type Lobby = Omit<Room, 'leave'> & { join(n: string): Promise<Room> };
let lobby: Promise<Lobby | null> | null = null;
export const warmRoom = () => (lobby ??= onClaude() ? (window.claude!.use('room') as never) : Promise.resolve(null));

/** Where side rooms are not offered, everyone shares the page's one room and a match is the people carrying its code. */
function byCode(r: Lobby, code: string): Room {
  const mine = (list: readonly RoomPeer[]) => list.filter(p => p.sameTab || p.presence.code === code);
  return {
    presence: p => r.presence({ ...p, code }), peers: () => mine(r.peers()), onConnection: f => r.onConnection(f), leave: () => r.presence({ code: null, host: null, out: null, s_state: null, s_sigs: null, s_looks: null }),
    onPeers(f) { let before = new Map<string, RoomPeer>(); return r.onPeers(c => { const peers = mine(c.peers), now = new Map(peers.map(p => [p.peer, p])); const left = [...before.values()].filter(p => !now.has(p.peer)); before = now; f({ peers, left }); }); },
  };
}

export async function claudeLink(code: string, asHost: boolean): Promise<Link> {
  const r = await Promise.race([warmRoom(), new Promise<null>(ok => setTimeout(() => ok(null), 12000))]);
  if (!r) throw new LinkError('unavailable', 'Live play needs everyone signed in to Claude and invited to this page.');
  let room: Room;
  try { room = await r.join('rf-' + code.toLowerCase()); } catch { room = byCode(r, code); }
  try { await room.presence({ out: [] }); } catch { throw new LinkError('unavailable', 'Live play needs everyone signed in to Claude and invited to this page.'); }
  const hostOf = () => room.peers().find(p => !p.sameTab && p.presence.host === 1);
  if (asHost) { await wait(900); if (hostOf()) { await room.leave(); throw new LinkError('taken', 'Code already in use'); } await room.presence({ host: 1 }); }
  else { for (let i = 0; i < 24 && !hostOf(); i++) await wait(250); if (!hostOf()) { await room.leave(); throw new LinkError('no-room', `No match with the code ${code}. Check it with the host.`); } }

  let n = 0, out: Out[] = [], dead = false; const seen = new Map<string, number>(), latest = new Map<string, unknown>(), here = new Set<string>();
  const push = (to: string, msg: Msg) => {
    out.push([++n, to, msg]); if (out.length > 24) out = out.slice(-24);
    while (out.length > 1 && JSON.stringify(out).length > 1300) out.shift();
    room.presence({ out }).catch(() => {});
  };
  let hostPeer = asHost ? '' : hostOf()!.peer, lostAt = 0;
  const link: Link = {
    isHost: asHost, toHost(m) { push('host', m); }, toAll(m, key) { key ? room.presence({ ['s_' + key]: { ...m, n: ++n } }).catch(() => {}) : push('*', m); }, toOne(id, m) { push(id, m); },
    onMessage() {}, onPeer() {}, onStatus() {}, close() { if (dead) return; push(asHost ? '*' : 'host', { k: asHost ? 'closed' : 'bye' }); dead = true; setTimeout(() => { off(); offC(); room.leave().catch(() => {}); }, 400); },
  };
  if (!asHost) seen.set(hostPeer, Math.max(0, ...((hostOf()?.presence.out as Out[] | undefined) ?? []).map(o => Number(o?.[0]) || 0))); // skip what happened before we came
  const me = () => room.peers().find(p => p.sameTab)?.peer;
  let off = () => {}; setTimeout(() => { if (!dead) off = room.onPeers(({ peers, left }) => {
    if (dead) return;
    for (const p of peers) {
      if (p.sameTab || p.kind !== 'viewer') continue;
      const isHost = p.presence.host === 1;
      if (asHost) { if (!here.has(p.peer)) { here.add(p.peer); link.onPeer(p.peer, true); } }
      else { if (!isHost) continue; if (p.peer !== hostPeer) { hostPeer = p.peer; seen.delete(p.peer); } if (lostAt) { lostAt = 0; link.onStatus('back'); } }
      const box = p.presence.out as Out[] | undefined, from = asHost ? p.peer : 'host', mine = me();
      if (Array.isArray(box)) for (const item of box) {
        if (!Array.isArray(item)) continue; const [i, to, m] = item;
        if (typeof i !== 'number' || i <= (seen.get(p.peer) ?? 0)) continue; seen.set(p.peer, i);
        if (isMsg(m) && (to === '*' || to === mine || (asHost && to === 'host'))) { if (m.k === 'closed') { dead = true; link.onStatus('gone'); } link.onMessage(from, m); }
      }
      if (!asHost) for (const key in p.presence) if (key.startsWith('s_') && latest.get(key) !== p.presence[key]) { latest.set(key, p.presence[key]); const m = p.presence[key]; if (isMsg(m)) link.onMessage('host', m); }
    }
    for (const p of left) if (asHost) { if (here.delete(p.peer)) link.onPeer(p.peer, false); } else if (p.peer === hostPeer) { lostAt = Date.now(); link.onStatus('lost'); setTimeout(() => { if (lostAt && !dead) { dead = true; link.onStatus('gone'); } }, 9000); }
  }); });
  const offC = room.onConnection(() => {});
  return link;
}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
