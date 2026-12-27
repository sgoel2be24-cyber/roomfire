import '@fontsource/barlow/latin-500.css'; import '@fontsource/barlow/latin-600.css'; import '@fontsource/barlow/latin-700.css'; import '@fontsource/barlow-condensed/latin-700.css'; import './ui.css';
import { COLORS, ranking, RULES, TEAM, teamScore, winner, type GameEvent, type Player, type Zone } from './game/rules';
import { Session } from './game/session';
import { cleanCode, LinkError, localLink, newCode, type Link } from './net/link';
import { claudeLink, onClaude, warmRoom } from './net/claudeRoom';
import { hostPeer, joinPeer } from './net/peer';
import { Stage } from './render/stage';
import { Vision } from './vision/vision';
import { fit, identify, similarity, viewsOf, type Name } from './vision/outfit';
import type { Track } from './vision/aim';
import { mute, sfx, unlock } from './audio';
import { awake, buzz, immersive, installable, motion, native, store, token } from './platform';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = (tag: string, text = '', cls = '') => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
type Screen = 'home' | 'lobby' | 'game' | 'over' | 'scan';
const stage = new Stage($<HTMLCanvasElement>('view')), vision = new Vision();
let screen: Screen = 'home', session: Session | null = null, practice = false, busy = false, soundOn = store.get('sound') !== '0';
let color = Math.min(COLORS.length - 1, Math.max(0, Number(store.get('color') ?? 0) || 0));

// ---------- small helpers ----------
let toastT = 0; function toast(text: string, ms = 3600) { const t = $('toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toastT); toastT = window.setTimeout(() => t.classList.remove('on'), ms); }
function waiting(text: string) { $('waittext').textContent = text; $('wait').classList.toggle('open', !!text); }
function show(s: Screen) { screen = s; document.body.dataset.screen = s; stage.mode = s === 'game' ? 'game' : s === 'scan' ? 'camera' : 'title'; if (s !== 'game') { $('menu').classList.remove('open'); trigger = false; } vision.running = s === 'game' || s === 'scan'; if (!vision.running) vision.tracker.clear(); }
const hexOf = (p: Player) => session?.state.settings.mode === 'teams' ? TEAM[p.team].hex : COLORS[p.color]?.hex ?? COLORS[0].hex;
function wear(hex: string) { document.documentElement.style.setProperty('--me', hex); stage.setColor(hex); }

// ---------- home ----------
const nameIn = $<HTMLInputElement>('name'), codeIn = $<HTMLInputElement>('code'); nameIn.value = store.get('name') ?? '';
COLORS.forEach((c, i) => { const b = el('button') as HTMLButtonElement; b.type = 'button'; b.style.setProperty('--c', c.hex); b.setAttribute('role', 'radio'); b.setAttribute('aria-label', c.name); b.onclick = () => { color = i; store.set('color', String(i)); paintColors(); }; $('colors').append(b); });
function paintColors() { [...$('colors').children].forEach((b, i) => b.setAttribute('aria-checked', String(i === color))); wear(COLORS[color].hex); }
paintColors(); nameIn.oninput = () => store.set('name', nameIn.value); codeIn.oninput = () => { codeIn.value = cleanCode(codeIn.value); };
{ const m = /^#([A-Za-z]{4})$/.exec(location.hash); if (m) codeIn.value = cleanCode(m[1]); }
const who = () => ({ token, name: nameIn.value.trim() || 'Player', color });

let moving = false;
/** Everything that needs the player's tap: sound, motion, camera, full screen. */
async function prepare() { unlock(); mute(!soundOn); if (!moving && !onClaude()) { moving = true; // sway only, not worth a second permission question on claude.ai
    motion((y, p, j) => stage.swing(y, p, j)); } if (vision.failed) { vision.failed = ''; void vision.load(); } waiting('Opening the camera'); await vision.camera(); stage.setVideo(vision.video); void immersive(); void awake(true); }
async function enter(make: () => Promise<Session>) {
  if (busy) return; busy = true;
  try { await prepare(); waiting('Connecting'); session = await make(); bind(session); if (!native && !onClaude() && history.state !== 'match') history.pushState('match', ''); }
  catch (e) { vision.stop(); stage.setVideo(null); void awake(false); toast(e instanceof LinkError || e instanceof Error ? e.message : 'Something went wrong. Try again.', 5200); }
  finally { waiting(''); busy = false; }
}
const linkFor = (code: string, host: boolean): Promise<Link> => onClaude() ? claudeLink(code, host) : host ? hostPeer(code) : joinPeer(code);
$('host').onclick = () => enter(async () => { for (let i = 0; ; i++) { const code = newCode(); try { const s = new Session(await linkFor(code, true), who()); s.code = code; return s; } catch (e) { if (!(e instanceof LinkError && e.code === 'taken' && i < 4)) throw e; } } });
$<HTMLFormElement>('joinform').onsubmit = ev => { ev.preventDefault(); const code = cleanCode(codeIn.value); if (code.length !== 4) { toast('Type the four letters shown on the host’s phone.'); codeIn.focus(); return; } codeIn.blur(); void enter(async () => { const s = new Session(await linkFor(code, false), who()); s.code = code; return s; }); };
$('practice').onclick = () => enter(async () => { practice = true; return Session.practice(localLink(), who()); }).then(() => { if (!session) practice = false; else beginWhenReady(); });
function beginWhenReady() { if (!session || !practice) return; if (vision.failed) { toast('Person detection could not load. Check your internet and try again.', 5000); return leave(); } if (vision.ready) { waiting(''); session.start(); } else { waiting(`Loading person detection ${Math.round(vision.progress * 100)}%`); setTimeout(beginWhenReady, 200); } }

function leave() { session?.leave(); session = null; practice = false; waiting(''); vision.stop(); stage.setVideo(null); void awake(false); void immersive(false); wear(COLORS[color].hex); show('home'); if (history.state === 'match') history.back(); }
/** The phone's back button in a browser: menu during a match, one step back anywhere else. */
addEventListener('popstate', () => { if (!session) return; if (screen === 'lobby' || screen === 'over') return leave(); history.pushState('match', ''); screen === 'scan' ? $('scanstop').click() : $('menu').classList.toggle('open'); });
installable(ask => { const b = $('install'); b.hidden = !ask; b.onclick = ask; });

// ---------- session ----------
let phase = '';
function bind(s: Session) {
  phase = ''; ammo = RULES.mag; reloading = 0; feed = [];
  s.onState = () => { const p = s.state.phase, me = s.mine(); if (me) wear(hexOf(me)); vision.known = s.known; vision.wantSig = s.state.players.length > 2 || screen === 'scan'; if (p !== phase) enterPhase(p); if (p === 'lobby') drawLobby(); if (p === 'over') drawOver(); };
  s.onEvent = onEvent;
  s.onStatus = st => { if (st === 'lost') toast('Connection dropped. Reconnecting', 9000); else if (st === 'back') toast('Back in the match'); else if (st === 'full') { toast('That match is full (8 players).', 5000); leave(); } else { toast('The host closed the match.', 5000); leave(); } };
  $('toast').classList.remove('on'); show('lobby'); s.onState();
}
function enterPhase(p: string) {
  phase = p; if (!session) return;
  if (p === 'lobby') show('lobby');
  else if (p === 'count') { scanning = null; ammo = RULES.mag; reloading = 0; trigger = false; early = []; zoomTo(1); feed = []; drawFeed(); lastCount = 0; show('game'); vision.tracker.clear(); if (!vision.ready) toast(vision.failed ? 'Person detection did not load on this phone.' : 'Person detection is still loading'); }
  else if (p === 'live') { if (screen !== 'game') show('game'); sfx.go(); }
  else if (p === 'over') { show('over'); const w = winner(session.state), me = session.mine(); w && me && ('team' in w ? w.team === me.team : w.id === me.id) ? sfx.win() : sfx.lose(); }
}

// ---------- lobby ----------
const pick = (id: string, options: [string, unknown][], get: () => unknown, set: (v: never) => void) => { const f = $(id); options.forEach(([label, v]) => { const b = el('button', label) as HTMLButtonElement; b.type = 'button'; b.onclick = () => set(v as never); f.append(b); }); return () => [...f.querySelectorAll('button')].forEach((b, i) => { b.setAttribute('aria-pressed', String(options[i][1] === get())); b.disabled = !session?.isHost; }); };
const settings = [
  pick('mode', [['Solo', 'solo'], ['Teams', 'teams']], () => session?.state.settings.mode, v => session?.configure({ mode: v })),
  pick('minutes', [['3', 3], ['5', 5], ['10', 10]], () => session?.state.settings.minutes, v => session?.configure({ minutes: v })),
  pick('goal', [['10', 10], ['15', 15], ['25', 25]], () => session?.state.settings.goal, v => session?.configure({ goal: v })),
];
let lobbyKey = '';
function drawLobby() {
  const s = session!; if (practice) return; const st = s.state, crowd = st.players.length > 2, key = JSON.stringify([st.players.map(p => [p.id, p.name, p.color, p.team, p.scanned]), st.settings, s.me, s.code, vision.ready, vision.failed, Math.round(vision.progress * 20)]);
  if (key === lobbyKey) return; lobbyKey = key; $('roomcode').textContent = s.code; $('share').style.display = 'share' in navigator && !onClaude() && (!native || PLAY_URL) ? '' : 'none';
  $('players').replaceChildren(...st.players.map(p => {
    const li = el('li'), dot = el('i'); li.style.setProperty('--c', hexOf(p)); li.append(dot, el('span', p.name + (p.id === s.me ? ' (you)' : '')));
    if (p.id === st.hostId) li.append(el('em', 'host'));
    if (st.settings.mode === 'teams' && (s.isHost || p.id === s.me)) { const b = el('button', `${TEAM[p.team].name} team`) as HTMLButtonElement; b.setAttribute('aria-label', `${p.name}: ${TEAM[p.team].name} team, tap to switch`); b.onclick = () => s.team(p.id, p.team ? 0 : 1); li.append(b); }
    if (crowd && p.id !== s.me) { const b = el('button', p.scanned ? 'Scanned' : 'Scan outfit', p.scanned ? 'done' : '') as HTMLButtonElement; b.onclick = () => startScan(p); li.append(b); }
    return li;
  }));
  const load = vision.failed ? 'Person detection did not load. Leave and try again on a better connection.' : vision.ready ? '' : `Loading person detection ${Math.round(vision.progress * 100)}%. `, unscanned = st.players.filter(p => !p.scanned).length;
  $('tip').textContent = load + (st.players.length < 2 ? 'Up to 8 players, Android and iPhone together.' : crowd ? (unscanned > 0 ? `${unscanned} to scan. With three or more players, scan everyone’s outfit once, front and back, so the game can tell you apart. Different coloured tops work best.` : 'Everyone is scanned. Keep the same clothes on.') : 'Two players: just start. Anyone the camera sees counts as your rival, so keep others out of the way.') + ' Walk, don’t run, and keep off the stairs.';
  settings.forEach(f => f()); const b = $<HTMLButtonElement>('start'), why = s.isHost ? s.blocker() : `Waiting for ${st.players.find(p => p.id === st.hostId)?.name ?? 'the host'} to start`; b.textContent = why ?? 'Start'; b.disabled = !!why || !!vision.failed || (s.isHost && !vision.ready);
}
$('start').onclick = () => { unlock(); session?.start(); }; $('back').onclick = leave;
const PLAY_URL = (import.meta.env.VITE_PLAY_URL as string | undefined) ?? '';
$('share').onclick = () => { const base = native ? PLAY_URL : location.origin + location.pathname; navigator.share({ title: 'Roomfire', text: `Join my Roomfire match. Code: ${session?.code}`, url: `${base}#${session?.code}` }).catch(() => {}); };
vision.onProgress = () => { document.body.dataset.finder = vision.failed || (vision.ready ? vision.how : 'loading'); if (screen === 'lobby' && session) drawLobby(); };

// ---------- outfit scan ----------
/** Long enough for one slow turn on the spot. */
const TWINS = .93, SCAN_MS = 5000, SCAN_LOOKS = 9;
let scanning: { id: string; name: string; sigs: number[][]; seenMs: number; at: number; body: number } | null = null;
function startScan(p: Player) { if (!vision.ready) return toast('Person detection is still loading.'); scanning = { id: p.id, name: p.name, sigs: [], seenMs: 0, at: 0, body: 0 }; vision.wantSig = true; vision.zoom = stage.zoom = 1; show('scan'); }
$('scanstop').onclick = () => { scanning = null; show('lobby'); };
let lastSeen = 0;
function scanFrame(now: number) {
  const s = scanning; if (!s) return; const a = vision.tracker.aimed(now);
  if (a?.track.sig && a.track.seen !== lastSeen && a.track.box.h > .3) {
    lastSeen = a.track.seen; if (s.sigs.length && s.body !== a.track.id && Math.max(...s.sigs.map(q => similarity(q, a.track.sig!))) < .6) { s.sigs = []; s.seenMs = 0; s.at = 0; } // that is someone else: start over
    s.body = a.track.id;
    s.seenMs += s.at ? Math.min(700, now - s.at) : 0; s.at = now; s.sigs.push(a.track.sig);
  }
  const k = Math.min(1, s.sigs.length / SCAN_LOOKS, s.seenMs / SCAN_MS); $('scanbar').style.width = k * 100 + '%';
  $('scantext').textContent = a ? a.track.box.h > .3 ? `Keep ${s.name} in the frame. ${s.name}, turn around slowly` : 'Step closer' : `Point at ${s.name}, head to knees in the frame`;
  if (k >= 1) {
    const views = viewsOf(s.sigs), twin = session?.state.players.find(p => p.id !== s.id && session!.known[p.id] && Math.max(...views.map(v => fit(v, session!.known[p.id]))) > TWINS);
    session?.scan(s.id, views); buzz.kill(); sfx.back(); twin ? toast(`${s.name} and ${twin.name} look alike. Change one top, then scan again.`, 6500) : toast(`${s.name} is scanned`); scanning = null; show('lobby'); drawLobby(); }
}

// ---------- in the match ----------
let ammo = RULES.mag, reloading = 0, lastShot = 0, trigger = false, feed: { a: Player; b: Player; head: boolean; at: number }[] = [], lastCount = 0, tagEls: HTMLElement[] = [], outBy = '', unknownAt = 0;
function press(id: string, down: () => void, up?: () => void) { const b = $(id); b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* synthetic */ } down(); }); if (up) for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, up); b.addEventListener('contextmenu', e => e.preventDefault()); }
press('fire', () => { unlock(); trigger = true; $('fire').classList.add('on'); }, () => { trigger = false; $('fire').classList.remove('on'); });
press('reload', () => reload()); press('zoom', () => zoomTo(vision.zoom === 1 ? 2 : 1));
function zoomTo(z: number) { vision.zoom = stage.zoom = z; $('zoom').classList.toggle('on', z > 1); $('zoom').textContent = z > 1 ? '1×' : '2×'; }
function reload() { if (reloading || ammo === RULES.mag || !alive()) return; reloading = performance.now() + RULES.reloadMs; stage.reload(RULES.reloadMs); sfx.magOut(); setTimeout(sfx.magIn, RULES.reloadMs * .6); setTimeout(sfx.bolt, RULES.reloadMs * .82); }
const alive = () => session?.state.phase === 'live' && !!session.mine()?.alive;
/** Everyone who may be in the house: teammates and players who are out too, and someone whose phone dropped off if we know their clothes. */
const others = () => session!.state.players.filter(p => p.id !== session!.me && (p.online || session!.known[p.id]));
let names = new Map<Track, Name>();
/** Who is who in the newest picture, worked out together. People missing from it are named on their own, so they cannot take a name from someone in view. */
function nameBodies() {
  const ids = others().map(p => p.id), known = session!.known, all = vision.tracker.tracks, last = Math.max(...all.map(t => t.seen)), inView = all.filter(t => t.seen === last); names = new Map();
  identify(inView, ids, known).forEach((n, i) => names.set(inView[i], n)); for (const t of all) if (t.seen !== last) names.set(t, identify([t], ids, known)[0]);
}
const nameBody = (t: Track) => { const n = names.get(t); return { p: n?.id ? session!.player(n.id) : undefined, sure: !!n?.sure }; };
/** Shots at someone not recognised yet wait a moment and count once the game knows who it is. */
let early: { track: Track; zone: Zone; at: number }[] = [];
function settle(now: number) {
  early = early.filter(s => {
    const { p } = nameBody(s.track); if (p) { session!.hit(p.id, s.zone); return false; }
    if (now - s.at < 500) return true;
    if (now - unknownAt > 4000) { unknownAt = now; toast('Can’t tell who that is. Scan outfits in the lobby.'); } return false;
  });
}

function shoot(now: number) {
  lastShot = now; if (ammo <= 0) { trigger = false; sfx.dry(); return reload(); }
  ammo--; stage.fire(); sfx.shot(); buzz.shot(); const a = vision.tracker.aimed(now);
  if (a) { const { p } = nameBody(a.track); if (p) session!.hit(p.id, a.zone); else early.push({ track: a.track, zone: a.zone, at: now }); }
  if (ammo === 0) setTimeout(reload, 140);
}
function onEvent(e: GameEvent) {
  const s = session; if (!s) return; const me = s.me;
  if (e.e === 'hit') {
    if (e.by === me) { mark(e.zone === 'head' ? 'head' : ''); stage.spark(e.zone === 'head'); if (e.hp > 0) e.zone === 'head' ? sfx.head() : sfx.hit(); }
    if (e.to === me) { stage.damage(e.dmg); buzz.hurt(); sfx.hurt(); }
  } else if (e.e === 'kill') {
    const a = s.player(e.by), b = s.player(e.to); if (!a || !b) return; feed.push({ a, b, head: e.zone === 'head', at: performance.now() }); drawFeed();
    if (e.by === me) { mark('kill'); sfx.kill(); buzz.kill(); say(`You got ${b.name}`, e.zone === 'head' ? 'Headshot' : '', 1500); }
    if (e.to === me) { outBy = a.name; trigger = false; reloading = 0; sfx.out(); buzz.out(); }
  } else if (e.e === 'respawn' && e.id === me) { ammo = RULES.mag; reloading = 0; sfx.back(); say('You’re back in', 'Shield up for a moment', 1400); }
}
function mark(kind: string) { const m = $('marker'); m.className = kind; void m.offsetWidth; m.classList.add('on'); }
let bigUntil = 0; function say(text: string, small = '', ms = 0) { const b = $('big'); b.className = ''; b.replaceChildren(document.createTextNode(text)); if (small) b.append(el('small', small)); bigUntil = ms ? performance.now() + ms : 0; }
function drawFeed() { $('feed').replaceChildren(...feed.slice(-4).map(f => { const li = el('li'), a = el('b', f.a.name), b = el('b', f.b.name); a.style.setProperty('--c', hexOf(f.a)); b.style.setProperty('--c', hexOf(f.b)); li.append(a, f.head ? ' headshot ' : ' got ', b); return li; })); }

const cache: Record<string, string> = {}; const put = (id: string, v: string) => { if (cache[id] !== v) { cache[id] = v; $(id).textContent = v; } };
let scoreKey = '';
function hud(now: number) {
  const s = session!, st = s.state, me = s.mine(); if (!me) return; const t = s.now(), left = Math.max(0, st.phase === 'count' ? st.settings.minutes * 60000 : st.endsAt - t), sec = Math.ceil(left / 1000);
  put('clock', `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`); put('hp', String(Math.ceil(me.hp))); put('ammo', reloading ? '··' : String(ammo));
  $('hpbar').style.transform = `scaleY(${me.hp / 100})`; $('magbar').style.transform = `scaleY(${reloading ? 1 - (reloading - now) / RULES.reloadMs : ammo / RULES.mag})`; document.querySelector('.hp')!.classList.toggle('low', me.hp <= 35); $('ammo').classList.toggle('low', !reloading && ammo <= 8);
  const r = ranking(st), rows: [string, string][] = st.practice ? [[hexOf(me), `${me.k} down`]] : st.settings.mode === 'teams' ? [0, 1].map(i => [TEAM[i].hex, String(teamScore(st, i))]) : [me, ...r.filter(p => p !== me && p.id !== me.id)].slice(0, 3).map(p => [hexOf(p), `${p.id === me.id ? 'You' : p.name} ${p.k}`]);
  const k = JSON.stringify(rows); if (k !== scoreKey) { scoreKey = k; $('score').replaceChildren(...rows.map(([c, x]) => { const q = el('span'), i = el('i'); q.style.setProperty('--c', c); q.append(i, x); return q; })); }
  // Big message in the middle.
  if (st.phase === 'count') { const n = Math.ceil((st.startsAt - t) / 1000); if (n !== lastCount && n > 0) { lastCount = n; if (n <= 3) sfx.beep(); n > 3 ? say(practice ? 'Point at anyone' : 'Spread out', practice ? 'Whoever the camera sees is the target' : 'Get out of sight before the count ends') : (say(String(n)), $('big').className = 'count'); } }
  else if (!me.alive && st.phase === 'live') say(`${outBy || 'Someone'} got you`, `Back in ${Math.max(1, Math.ceil((me.respawnAt - t) / 1000))}. Move somewhere new.`, 300);
  else if (lastCount) { lastCount = 0; say('Go', '', 700); }
  if (bigUntil && now > bigUntil) { bigUntil = 0; $('big').replaceChildren(); }
  if (feed.length && now - feed[0].at > 6000) { feed.shift(); drawFeed(); }
  stage.alive = me.alive; stage.armed = st.phase === 'live' && me.alive; stage.health = me.hp / 100; stage.shielded = me.alive && t < me.shieldUntil;
  // Names over the people the camera can see.
  const scale = stage.scale(), tracks = vision.tracker.tracks.filter(q => now - q.seen < vision.tracker.hold && now - q.first > 60); while (tagEls.length < tracks.length) { const e = el('span'); tagEls.push(e); $('tags').append(e); }
  tagEls.forEach((e, i) => { const q = tracks[i]; if (!q) { e.style.display = 'none'; return; } const { p, sure } = nameBody(q), b = vision.toScreen(q.box, scale); e.style.display = ''; const out = !!p && !p.alive, label = !p ? 'Unknown' : p.bot ? (out ? 'Down' : 'Target') : (sure ? '' : '~') + p.name + (!p.online ? ' (left)' : out ? ' is out' : t < p.shieldUntil ? ' (shield)' : ''); if (e.textContent !== label) e.textContent = label; e.className = out || !p ? 'out' : ''; e.style.setProperty('--c', p ? hexOf(p) : '#fff'); e.style.transform = `translate(${(b.x + b.w / 2).toFixed(1)}px,${Math.max(78, b.y - 9).toFixed(1)}px) translate(-50%,-100%)`; });
  const aim = vision.tracker.aimed(now), on = aim && nameBody(aim.track).p, mate = !!on && st.settings.mode === 'teams' && on.team === me.team; $('cross').className = on && on.online && on.alive && me.alive ? mate ? 'lock friend' : 'lock' : '';
}

// ---------- menu and result ----------
$('pause').onclick = () => $('menu').classList.add('open'); $('resume').onclick = () => $('menu').classList.remove('open'); $('quit').onclick = leave; $('exit').onclick = leave;
const paintSound = () => { $('sound').textContent = soundOn ? 'Sound on' : 'Sound off'; }; paintSound(); $('sound').onclick = () => { soundOn = !soundOn; store.set('sound', soundOn ? '1' : '0'); mute(!soundOn); paintSound(); };
function drawOver() {
  const s = session!, st = s.state, w = winner(st), me = s.mine(); $('result').textContent = st.practice ? `${me?.k ?? 0} down in 3 minutes` : !w ? 'It’s a draw' : 'team' in w ? `${TEAM[w.team].name} team wins` : w.id === s.me ? 'You win' : `${s.player(w.id)?.name} wins`;
  $('board').replaceChildren(...ranking(st).map(p => { const li = el('li', '', p.id === s.me ? 'me' : ''); li.style.setProperty('--c', hexOf(p)); li.append(el('i'), el('span', p.name + (p.online ? '' : ' (left)')), el('b', String(p.k)), el('em', st.practice ? '' : `out ${p.d}`)); return li; }));
  const b = $<HTMLButtonElement>('again'); b.disabled = !s.isHost; b.textContent = s.isHost ? 'Play again' : 'Waiting for the host';
}
$('again').onclick = () => { if (practice) session?.start(); else session?.toLobby(); };

// ---------- loop ----------
function loop(now: number) {
  requestAnimationFrame(loop); vision.pump(now);
  if (screen === 'scan') scanFrame(now);
  if (screen === 'game' && session) { nameBodies(); settle(now); if (reloading && now >= reloading) { reloading = 0; ammo = RULES.mag; } if (trigger && alive() && !reloading && now - lastShot >= 1000 / RULES.shotsPerSecond) shoot(now); hud(now); }
  stage.frame(now);
}
requestAnimationFrame(loop);
addEventListener('keydown', e => { if (screen !== 'game' || e.repeat) return; if (e.code === 'Space') { e.preventDefault(); trigger = true; } if (e.code === 'KeyR') reload(); if (e.code === 'KeyZ') zoomTo(vision.zoom === 1 ? 2 : 1); if (e.code === 'Escape') $('menu').classList.toggle('open'); });
addEventListener('keyup', e => { if (e.code === 'Space') trigger = false; });
document.addEventListener('visibilitychange', () => { trigger = false; if (document.visibilityState === 'visible' && session) { void vision.revive().then(() => { if (vision.video.srcObject) stage.setVideo(vision.video); }); } });
for (const t of ['gesturestart', 'dblclick']) document.addEventListener(t, e => e.preventDefault());
void vision.load(); void warmRoom();
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) Object.assign(window, { rf: { vision, stage, get session() { return session; } } });
if (import.meta.env.MODE === 'smoke') void import('./smoke').then(m => m.smoke(stage, vision, () => session));
