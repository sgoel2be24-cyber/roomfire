/** Automatic check, only in builds made with `vite build --mode smoke`: hosts a match by itself inside the iPhone simulator, which has no camera. tools/iphone_check.mjs reads what it logs. */
import { LOOK_LEN } from './vision/outfit'; import type { Session } from './game/session'; import type { Stage } from './render/stage'; import type { Vision } from './vision/vision';
export async function smoke(stage: Stage, vision: Vision, session: () => Session | null) {
  const say = (...a: unknown[]) => console.log('SMOKE ' + a.join(' '));
  addEventListener('error', e => say('error', e.message)); addEventListener('unhandledrejection', e => say('error', String(e.reason)));
  const until = async (what: string, ok: () => unknown, s: number) => { for (let i = 0; i < s * 10; i++) { if (ok()) return true; await new Promise(r => setTimeout(r, 100)); } say('stuck', what, '|', document.body.dataset.screen, '|', document.getElementById('toast')!.textContent); return false; };
  say('page', location.origin, 'secure', isSecureContext, 'camera api', !!navigator.mediaDevices?.getUserMedia, 'webrtc', typeof RTCPeerConnection);
  const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d')!; setInterval(() => { g.fillStyle = Date.now() % 1000 < 500 ? '#cdd' : '#bcc'; g.fillRect(0, 0, 640, 360); }, 60);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => c.captureStream(15) } });
  await until('finder', () => (document.body.dataset.finder ?? 'loading') !== 'loading', 180); say('finder', document.body.dataset.finder);
  await until('body prints', () => vision.prints !== 'loading', 120); say('prints', vision.prints);
  stage.frame(); const t = document.createElement('canvas'); t.width = 64; t.height = 36; const q = t.getContext('2d')!; q.drawImage(stage.renderer.domElement, 0, 0, 64, 36); const d = q.getImageData(0, 0, 64, 36).data, seen = new Set<number>(); for (let i = 0; i < d.length; i += 4) seen.add((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4); say('scene colours', seen.size);
  document.getElementById('host')!.click(); if (!await until('hosting', () => session()?.code, 90)) return; say('code', session()!.code);
  const s = session()!; if (!await until('a second player', () => s.state.players.length === 2, 240)) return; say('joined', s.state.players[1].name);
  for (const p of [...s.state.players]) s.scan(p.id, [new Array(LOOK_LEN).fill(2 / LOOK_LEN)]); // a match only starts once everyone is scanned
  document.getElementById('start')!.click(); if (!await until('the start', () => s.state.phase === 'live', 60)) return; say('live');
  await until('being hit', () => (s.mine()?.hp ?? 100) < 100, 90); say('my health', s.mine()?.hp);
  const id = s.state.players[1].id; for (let i = 0; i < 400 && s.state.players[1].d === 0; i++) { s.hit(id, 'body'); await new Promise(r => setTimeout(r, 120)); } say('rival out', s.state.players[1].d, 'finder runs, ms', Math.round(vision.ms)); say('done');
}
