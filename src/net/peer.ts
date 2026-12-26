import { Peer, type DataConnection } from 'peerjs';
import { isMsg, LinkError, type Link, type Msg } from './link';
/** Phone to phone over WebRTC. A broker introduces the phones; after that the match runs directly between them. */
const PREFIX = 'roomfire1-';
const env = import.meta.env;
function options() {
  const q = new URLSearchParams(location.search).get('broker') ?? env.VITE_BROKER; // e.g. "192.168.1.5:9000"
  if (!q) return { debug: 0 };
  const [host, port] = String(q).split(':');
  const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  return { host, port: Number(port) || (local ? 9000 : 443), path: '/', secure: !local, debug: 0 };
}
function open(id?: string): Promise<Peer> {
  return new Promise((ok, no) => {
    const p = id ? new Peer(id, options()) : new Peer(options());
    const t = setTimeout(() => { p.destroy(); no(new LinkError('offline', 'Could not reach the matchmaking server. Check your internet.')); }, 12000);
    p.once('open', () => { clearTimeout(t); ok(p); });
    p.once('error', e => { clearTimeout(t); p.destroy(); no(new LinkError(e.type === 'unavailable-id' ? 'taken' : 'offline', 'Could not reach the matchmaking server. Check your internet.')); });
  });
}
const keepSignedIn = (p: Peer, dead: () => boolean) => p.on('disconnected', () => setTimeout(() => { if (!dead() && !p.destroyed) try { p.reconnect(); } catch { /* the broker is only needed for new players */ } }, 1500));

export async function hostPeer(code: string): Promise<Link> {
  const peer = await open(PREFIX + code); let dead = false; keepSignedIn(peer, () => dead);
  const conns = new Map<string, { c: DataConnection; heard: number }>();
  const drop = (id: string) => { const e = conns.get(id); if (!e) return; conns.delete(id); e.c.close(); link.onPeer(id, false); };
  peer.on('connection', c => {
    c.on('open', () => { if (conns.size >= 12) return c.close(); conns.set(c.connectionId, { c, heard: Date.now() }); link.onPeer(c.connectionId, true); });
    c.on('data', d => { const e = conns.get(c.connectionId); if (!e) return; e.heard = Date.now(); if (isMsg(d)) d.k === 'ping' ? c.send({ k: 'pong' }) : link.onMessage(c.connectionId, d); });
    c.on('close', () => drop(c.connectionId)); c.on('error', () => drop(c.connectionId));
  });
  peer.on('error', () => { /* a failed join attempt by someone else must not end the match */ });
  const beat = setInterval(() => { for (const [id, e] of conns) if (Date.now() - e.heard > 9000) drop(id); }, 1500);
  const send = (c: DataConnection, m: Msg, latest?: string) => { if (c.open && !(latest && (c.dataChannel?.bufferedAmount ?? 0) > 20000)) try { c.send(m); } catch { /* closing */ } };
  const link: Link = {
    isHost: true, toHost() {}, toAll(m, latest) { for (const e of conns.values()) send(e.c, m, latest); }, toOne(id, m) { const e = conns.get(id); if (e) send(e.c, m); },
    onMessage() {}, onPeer() {}, onStatus() {}, close() { dead = true; clearInterval(beat); this.toAll({ k: 'closed' }); setTimeout(() => peer.destroy(), 200); },
  };
  return link;
}

export async function joinPeer(code: string): Promise<Link> {
  let peer = await open(), dead = false, conn: DataConnection, heard = Date.now(), down = false;
  const connect = () => new Promise<DataConnection>((ok, no) => {
    const c = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    const fail = (e: LinkError) => { clearTimeout(t); peer.off('error', bad); c.close(); no(e); };
    const bad = (e: { type?: string }) => fail(e.type === 'peer-unavailable' ? new LinkError('no-room', `No match with the code ${code}. Check it with the host.`) : new LinkError('offline', 'Lost the matchmaking server.'));
    const t = setTimeout(() => fail(new LinkError('unavailable', 'Found the match but could not connect. Put both phones on the same Wi-Fi and try again.')), 14000);
    peer.on('error', bad);
    c.on('open', () => { clearTimeout(t); peer.off('error', bad); ok(c); });
  });
  const wire = (c: DataConnection) => {
    conn = c; heard = Date.now();
    c.on('data', d => { if (c !== conn) return; heard = Date.now(); if (isMsg(d) && d.k !== 'pong') { if (d.k === 'closed') { dead = true; link.onStatus('gone'); } link.onMessage('host', d); } });
    c.on('close', () => { if (c === conn) retry(); });
  };
  const retry = async () => {
    if (dead || down) return; down = true; link.onStatus('lost');
    for (let i = 0; i < 6 && !dead; i++) {
      await new Promise(r => setTimeout(r, 600 + i * 900));
      try { if (peer.destroyed || peer.disconnected) { peer.destroy(); peer = await open(); } wire(await connect()); down = false; link.onStatus('back'); return; } catch { /* try again */ }
    }
    if (!dead) { dead = true; link.onStatus('gone'); }
  };
  try { wire(await connect()); } catch (e) { peer.destroy(); throw e; }
  const beat = setInterval(() => { if (dead) return clearInterval(beat); if (down) return; if (conn!.open) conn!.send({ k: 'ping' }); if (Date.now() - heard > 7000) { const c = conn!; retry(); c.close(); } }, 1500);
  const link: Link = {
    isHost: false, toHost(m) { if (conn!.open) try { conn!.send(m); } catch { /* retry() will reconnect */ } }, toAll() {}, toOne() {},
    onMessage() {}, onPeer() {}, onStatus() {}, close() { dead = true; clearInterval(beat); try { conn!.send({ k: 'bye' }); } catch { /* gone already */ } setTimeout(() => peer.destroy(), 200); },
  };
  return link;
}
