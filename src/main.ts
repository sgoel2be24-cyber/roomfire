import '@fontsource/barlow/latin-500.css'; import '@fontsource/barlow/latin-600.css'; import '@fontsource/barlow/latin-700.css'; import '@fontsource/barlow-condensed/latin-700.css'; import './ui.css';
import { blastDamage, COLORS, ranking, RULES, TEAM, teamScore, winner, type GameEvent, type Player, type Zone } from './game/rules';
import { Session } from './game/session';
import { cleanCode, LinkError, localLink, newCode, type Link } from './net/link';
import { claudeLink, onClaude, warmRoom } from './net/claudeRoom';
import { hostPeer, joinPeer } from './net/peer';
import { Stage, type Lob } from './render/stage';
import { Vision } from './vision/vision';
import { similarity, viewsOf } from './vision/outfit';
import { alike, unit, type Print } from './vision/prints';
import { identify, learned, rule, settle, twins, type Known, type Name, type Stranger } from './vision/who';
import { metresFrom, rangeOf, type Track } from './vision/aim';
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
function show(s: Screen) { screen = s; document.body.dataset.screen = s; stage.mode = s === 'game' ? 'game' : s === 'scan' ? 'camera' : 'title'; if (s !== 'game') { $('menu').classList.remove('open'); trigger = false; clearAir(); } vision.running = s === 'game' || s === 'scan'; if (!vision.running) vision.tracker.clear(); }
const hexOf = (p: Player) => session?.state.settings.mode === 'teams' ? TEAM[p.team].hex : COLORS[p.color]?.hex ?? COLORS[0].hex;
function wear(hex: string) { document.documentElement.style.setProperty('--me', hex); stage.setColor(hex); }

// ---------- home ----------
const nameIn = $<HTMLInputElement>('name'), codeIn = $<HTMLInputElement>('code'); nameIn.value = store.get('name') ?? '';
COLORS.forEach((c, i) => { const b = el('button') as HTMLButtonElement; b.type = 'button'; b.style.setProperty('--c', c.hex); b.setAttribute('role', 'radio'); b.setAttribute('aria-label', c.name); b.onclick = () => { color = i; store.set('color', String(i)); paintColors(); }; $('colors').append(b); });
function paintColors() { [...$('colors').children].forEach((b, i) => b.setAttribute('aria-checked', String(i === color))); wear(COLORS[color].hex); }
paintColors(); nameIn.oninput = () => store.set('name', nameIn.value); codeIn.oninput = () => { codeIn.value = cleanCode(codeIn.value); };
{ const m = /^#([A-Za-z]{4})$/.exec(location.hash); if (m) codeIn.value = cleanCode(m[1]); }
const who = () => ({ token, name: nameIn.value.trim() || 'Player', color, face: store.get('face') === '1' });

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

function leave() { session?.leave(); session = null; vision.known = {}; $('faceask').classList.remove('open'); practice = false; waiting(''); vision.stop(); stage.setVideo(null); void awake(false); void immersive(false); wear(COLORS[color].hex); show('home'); if (history.state === 'match') history.back(); }
/** The phone's back button in a browser: menu during a match, one step back anywhere else. */
addEventListener('popstate', () => { if (!session) return; if (screen === 'lobby' || screen === 'over') return leave(); history.pushState('match', ''); screen === 'scan' ? $('scanstop').click() : $('menu').classList.toggle('open'); });
installable(ask => { const b = $('install'); b.hidden = !ask; b.onclick = ask; });

// ---------- session ----------
let phase = '';
function bind(s: Session) {
  phase = lateKey = ''; $('late').replaceChildren(); ammo = RULES.mag; reloading = 0; feed = [];
  s.onState = () => { const p = s.state.phase, me = s.mine(); if (me) wear(hexOf(me)); vision.known = s.known; vision.wantSig = !practice; if (p !== phase) enterPhase(p); if (p === 'lobby') drawLobby(); else drawLate(); if (p === 'over') drawOver(); };
  s.onEvent = onEvent;
  s.onStatus = st => { if (st === 'lost') toast('Connection dropped. Reconnecting', 9000); else if (st === 'back') toast('Back in the match'); else if (st === 'full') { toast('That match is full (8 players).', 5000); leave(); } else { toast('The host closed the match.', 5000); leave(); } };
  $('toast').classList.remove('on'); show('lobby'); s.onState(); if (!practice && !onClaude() && store.get('face') === null) $('faceask').classList.add('open');
}
function enterPhase(p: string) {
  phase = p; if (!session) return;
  if (p === 'lobby') show('lobby');
  else if (p === 'count') { scanning = null; strangers = []; ammo = RULES.mag; reloading = 0; trigger = false; shots = []; clearAir(); nades = RULES.nade.carry; zoomTo(1); feed = []; drawFeed(); lastCount = 0; show('game'); vision.tracker.clear(); if (!vision.ready) toast(vision.failed ? 'Person detection did not load on this phone.' : 'Person detection is still loading'); }
  else if (p === 'live') { if (screen !== 'game') show('game'); sfx.go(); }
  else if (p === 'over') { scanning = null; show('over'); const w = winner(session.state), me = session.mine(); w && me && ('team' in w ? w.team === me.team : w.id === me.id) ? sfx.win() : sfx.lose(); }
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
  const s = session!; if (practice) return; const st = s.state, key = JSON.stringify([st.players.map(p => [p.id, p.name, p.color, p.team, p.scanned, p.face]), st.settings, s.me, s.code, vision.ready, vision.failed, vision.prints, Math.round(vision.progress * 20)]);
  if (key === lobbyKey) return; lobbyKey = key; $('roomcode').textContent = s.code; $('share').style.display = 'share' in navigator && !onClaude() && (!native || PLAY_URL) ? '' : 'none';
  $('players').replaceChildren(...st.players.map(p => {
    const li = el('li'), dot = el('i'); li.style.setProperty('--c', hexOf(p)); li.append(dot, el('span', p.name + (p.id === s.me ? ' (you)' : '')));
    if (p.id === st.hostId) li.append(el('em', 'host'));
    if (st.settings.mode === 'teams' && (s.isHost || p.id === s.me)) { const b = el('button', `${TEAM[p.team].name} team`) as HTMLButtonElement; b.setAttribute('aria-label', `${p.name}: ${TEAM[p.team].name} team, tap to switch`); b.onclick = () => s.team(p.id, p.team ? 0 : 1); li.append(b); }
    if (p.id === s.me && !onClaude()) { const b = el('button', p.face ? 'Face on' : 'Face off') as HTMLButtonElement; b.setAttribute('aria-label', `Other players’ phones ${p.face ? 'may' : 'may not'} recognise your face. Tap to change`); b.onclick = () => $('faceask').classList.add('open'); li.append(b); }
    if (p.id !== s.me) { const b = el('button', p.scanned ? 'Scanned' : 'Scan', p.scanned ? 'done' : '') as HTMLButtonElement; b.onclick = () => startScan(p); li.append(b); }
    return li;
  }));
  const load = vision.failed ? 'Person detection did not load. Leave and try again on a better connection.' : vision.ready ? '' : `Loading person detection ${Math.round(vision.progress * 100)}%. `, left = st.players.filter(p => !p.scanned), them = left.filter(p => p.id !== s.me).map(p => p.name);
  $('tip').textContent = load + (st.players.length < 2 ? 'Up to 8 players, Android and iPhone together.' : left.length ? `${them.length ? `Still to scan: ${them.join(', ')}. ` : ''}${left.some(p => p.id === s.me) ? 'Someone has to scan you too. ' : ''}Scan everyone once: only hits on a scanned player count.` : 'Everyone is scanned. Keep the same clothes on. Only hits on these players count.') + ' Walk, don’t run, and keep off the stairs.';
  settings.forEach(f => f()); const b = $<HTMLButtonElement>('start'), why = s.isHost ? s.blocker() : `Waiting for ${st.players.find(p => p.id === st.hostId)?.name ?? 'the host'} to start`; b.textContent = why ?? 'Start'; b.disabled = !!why || !!vision.failed || (s.isHost && !vision.ready);
}
$('start').onclick = () => { unlock(); session?.start(); }; $('back').onclick = leave;
for (const [id, yes] of [['faceyes', true], ['faceno', false]] as const) $(id).onclick = () => { store.set('face', yes ? '1' : '0'); $('faceask').classList.remove('open'); const me = session?.mine(); if (yes && me?.scanned && !me.face) toast('Ask someone to scan you again to add your face.', 5000); session?.allowFace(yes); };
const PLAY_URL = (import.meta.env.VITE_PLAY_URL as string | undefined) ?? '';
$('share').onclick = () => { const base = native ? PLAY_URL : location.origin + location.pathname; navigator.share({ title: 'Roomfire', text: `Join my Roomfire match. Code: ${session?.code}`, url: `${base}#${session?.code}` }).catch(() => {}); };
vision.onProgress = () => { document.body.dataset.finder = vision.failed || (vision.ready ? vision.how : 'loading'); if (screen === 'lobby' && session) drawLobby(); };

// ---------- outfit scan ----------
/** Long enough for one slow turn on the spot. */
const SCAN_MS = 5000, SCAN_LOOKS = 9;
let scanning: { id: string; name: string; sigs: number[][]; seenMs: number; at: number; body: number; prints: Print[]; faces: number[][]; fresh: number; faceMs: number; face: boolean } | null = null;
function startScan(p: Player) {
  if (!vision.ready) return toast('Person detection is still loading.'); if (vision.prints === 'loading') return toast('Body recognition is still loading. Try again in a moment.');
  const face = !!p.face && vision.prints === 'ready'; vision.scanning = true; vision.scanFace = face; scanning = { id: p.id, name: p.name, sigs: [], seenMs: 0, at: 0, body: 0, prints: [], faces: [], fresh: 0, faceMs: 0, face }; vision.wantSig = true; zoomTo(1); show('scan'); }
const scanDone = () => { scanning = null; vision.scanning = vision.scanFace = false; show(session?.state.phase === 'lobby' ? 'lobby' : session?.state.phase === 'over' ? 'over' : 'game'); };
/** Someone who joined after the start cannot play until scanned; the match menu offers it. */
let lateKey = '';
function drawLate() {
  const s = session!, late = practice ? [] : s.state.players.filter(p => p.online && !p.scanned), key = late.map(p => p.id + p.name).join(); if (key === lateKey) return;
  const them = late.filter(p => p.id !== s.me); if (key.length > lateKey.length && s.state.phase === 'live' && them.length) toast(`${them.map(p => p.name).join(' and ')} joined. Open the menu to scan them in.`, 6000); lateKey = key;
  $('late').replaceChildren(...them.map(p => { const b = el('button', `Scan ${p.name}`) as HTMLButtonElement; b.onclick = () => startScan(p); return b; }));
}
$('scanstop').onclick = scanDone;
let lastSeen = 0;
/** First the face, looking at the camera; if it cannot be seen for a few seconds, go on without it. */
const SCAN_FACES = 4, facing = (s: NonNullable<typeof scanning>) => s.face && s.faces.length < SCAN_FACES && s.faceMs < 7000;
function scanFrame(now: number) {
  const s = scanning; if (!s) return; const a = vision.tracker.aimed(now);
  if (a?.track.sig && a.track.seen !== lastSeen && a.track.box.h > .3) {
    lastSeen = a.track.seen; if (s.sigs.length && s.body !== a.track.id && Math.max(...s.sigs.map(q => similarity(q, a.track.sig!))) < .6) { Object.assign(s, { sigs: [], prints: [], faces: [], seenMs: 0, faceMs: 0, at: 0 }); } // that is someone else: start over
    s.body = a.track.id;
    const step = s.at ? Math.min(700, now - s.at) : 0; s.at = now; if (facing(s)) s.faceMs += step; else { s.seenMs += step; s.sigs.push(a.track.sig); }
  }
  const f = a?.track.fresh; if (f && f.at !== s.fresh) {
    s.fresh = f.at; if (!facing(s)) s.prints.push({ kind: 'full', print: f.print }, ...(f.learned ?? []));
    else if (f.face && (f.facing ?? 0) > .5) { if (s.faces.length && alike(s.faces[0], f.face) < .35) s.faces = []; s.faces.push(f.face); }
  }
  const k = Math.min(1, s.sigs.length / SCAN_LOOKS, s.seenMs / SCAN_MS, vision.prints === 'ready' ? learned(s.prints) : 1); $('scanbar').style.width = (s.face ? s.faces.length / SCAN_FACES * 25 * (facing(s) ? 1 : 0) + (facing(s) ? 0 : 25 + k * 75) : k * 100) + '%';
  $('scantext').textContent = a ? a.track.box.h > .3 ? facing(s) ? `${s.name}, look at the camera` : `Keep ${s.name} in the frame. ${s.name}, turn around slowly` : 'Step closer' : `Point at ${s.name}, head to knees in the frame`;
  if (k >= 1) {
    const views = viewsOf(s.sigs), me: Known = { wear: views, ...(s.prints.length > 2 && { body: settle(s.prints) }), ...(s.faces.length > 1 && { face: unit(s.faces[0].map((_, i) => s.faces.reduce((t, f) => t + f[i], 0))) }) };
    const twin = session?.state.players.find(p => p.id !== s.id && session!.known[p.id] && twins(me, session!.known[p.id]));
    session?.scan(s.id, views, me.body, me.face); buzz.kill(); sfx.back(); twin ? toast(`${s.name} and ${twin.name} look alike. Change one top, then scan again.`, 6500) : toast(s.face ? me.face ? `${s.name} is scanned, face and body` : `${s.name} is scanned, but the face was not clear. Scan again in better light to add it.` : `${s.name} is scanned`); scanDone(); if (screen === 'lobby') drawLobby(); }
}

// ---------- in the match ----------
let ammo = RULES.mag, reloading = 0, lastShot = 0, trigger = false, feed: { a: Player; b: Player; how: string; at: number }[] = [], lastCount = 0, tagEls: HTMLElement[] = [], outBy = '', unknownAt = 0;
function press(id: string, down: () => void, up?: () => void) { const b = $(id); b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* synthetic */ } down(); }); if (up) for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, up); b.addEventListener('contextmenu', e => e.preventDefault()); }
press('fire', () => { unlock(); trigger = true; $('fire').classList.add('on'); }, () => { trigger = false; $('fire').classList.remove('on'); });
press('reload', () => reload()); press('zoom', () => zoomTo(vision.zoom === 1 ? 2 : 1));
function zoomTo(z: number) { vision.zoom = stage.zoom = z; $('zoom').classList.toggle('on', z > 1); $('zoom').textContent = z > 1 ? '1×' : '2×'; }
function reload() { if (reloading || ammo === RULES.mag || !alive()) return; reloading = performance.now() + RULES.reloadMs; stage.reload(RULES.reloadMs); sfx.magOut(); setTimeout(sfx.magIn, RULES.reloadMs * .6); setTimeout(sfx.bolt, RULES.reloadMs * .82); }
const alive = () => session?.state.phase === 'live' && !!session.mine()?.alive;
/** Everyone who may be in the house: teammates and players who are out too, and someone whose phone dropped off if we know their clothes. */
const others = () => session!.state.players.filter(p => p.id !== session!.me && (p.online || session!.known[p.id]));
let names = new Map<Track, Name>();
/** People seen beside a recognised player, who therefore are not them. Starts afresh with every new scan and every match. */
let strangers: Stranger[] = [], strangersOf: unknown, ruledAt = 0;
/** Who is who in the newest picture, worked out together. People missing from it are named on their own, so they cannot take a name from someone in view. */
function nameBodies() {
  if (practice) { names = new Map(vision.tracker.tracks.map(t => [t, { id: 'bot', sure: true }])); return; }
  const ids = others().map(p => p.id), known = session!.known, prints = vision.prints === 'ready', all = vision.tracker.tracks, last = Math.max(...all.map(t => t.seen)), inView = all.filter(t => t.seen === last); names = new Map();
  if (known !== strangersOf) { strangersOf = known; strangers = []; }
  const seen = identify(inView, ids, known, prints, strangers); seen.forEach((n, i) => names.set(inView[i], n)); if (last !== ruledAt) { ruledAt = last; rule(strangers, inView, seen, known); } for (const t of all) if (t.seen !== last) names.set(t, identify([t], ids, known, prints, strangers)[0]);
}
const nameBody = (t: Track) => { const n = names.get(t); return { p: n?.id ? session!.player(n.id) : undefined, sure: !!n?.sure }; };
/**
 * Shots waiting to be judged. Each one is checked against the pictures just before and just after it, and counts only if the
 * crosshair was on the body of a player the game has recognised. If that takes longer than half a second, it is a miss.
 */
let shots: { at: number; aim?: { track: Track; zone: Zone } }[] = [];
function judge(now: number) {
  shots = shots.filter(s => {
    const old = now - s.at; if (!s.aim) {
      if (vision.tracker.newest < s.at && old < 180) return true; // the next picture is on its way; a slow phone goes by the last one
      const aim = vision.tracker.aimed(s.at); if (!aim) return false; s.aim = aim;
    }
    const { track, zone } = s.aim, { p } = nameBody(track); if (p && !track.missed) { session!.hit(p.id, zone); return false; }
    if (old < 500) return true;
    if (!p && vision.tracker.tracks.includes(track) && now - unknownAt > 6000) { unknownAt = now; toast('No points: that is not a player the game recognises.'); } return false;
  });
}

/** Grenades. One flies to where the crosshair pointed and stays there in the room while the phone moves; the blast reaches players this phone sees and recognises around it. */
interface Nade { at: number; lands: number; far: number; x0: number; y0: number; x: number; y: number; lob: Lob; went: boolean; around?: { track: Track; metres: number }[]; sent: boolean }
let air: Nade[] = [], nades = RULES.nade.carry, nadeFrom = 0, lastNade = -1e9;
press('nade', () => { unlock(); launch(performance.now()); });
function clearAir() { for (const n of air) stage.drop(n.lob); air = []; vision.settle(); }
function launch(now: number) {
  if (!alive() || !session!.state.nades || now - lastNade < RULES.nade.gapMs) return; if (nades < 1) return sfx.dry();
  if (nades === RULES.nade.carry) nadeFrom = now; nades--; lastNade = now;
  const seen = vision.tracker.present(now), far = rangeOf(seen.map(s => s.box), vision.zoom), [x0, y0] = vision.drift();
  const near = [...new Set(seen.filter(s => metresFrom(s.box, vision.zoom, .5, .5, far) <= RULES.nade.reach).flatMap(s => nameBody(s.track).p?.id ?? []))];
  air.push({ at: now, lands: now + 450 + far * 70, far, x0, y0, x: 0, y: 0, lob: stage.launch(far), went: false, sent: false }); sfx.thump(); buzz.hurt(); session!.launch(near);
}
function fly(now: number) {
  if (nades < RULES.nade.carry && now - nadeFrom >= RULES.nade.everyMs) { nades++; nadeFrom = now; }
  if (!air.length) return vision.settle(); const [dx, dy] = vision.drift(), k = stage.scale();
  for (const n of air) {
    const x = dx - n.x0, y = dy - n.y0; n.lob.x = x * k; n.lob.y = y * k; n.lob.k = Math.min(1, (now - n.at) / (n.lands - n.at));
    if (!n.went && now >= n.lands) { n.went = true; n.x = x; n.y = y; stage.burst(n.lob); sfx.boom(Math.min(1, 4 / n.far + .25)); buzz.out(); }
    if (n.went && !n.sent) land(n, now);
  }
  air = air.filter(n => !(n.sent && n.lob.done));
}
/** Judged like a shot: by the pictures just before and after the blast, giving the game half a second to recognise everyone near it. */
function land(n: Nade, now: number) {
  const old = now - n.lands; if (!n.around) {
    if (vision.tracker.newest < n.lands && old < 180) return; const c = vision.spot(n.x, n.y);
    n.around = vision.tracker.present(n.lands).map(({ track, box }) => ({ track, metres: metresFrom(box, vision.zoom, c.x, c.y, n.far) })).filter(a => blastDamage(a.metres));
  }
  if (old < 500 && n.around.some(a => !nameBody(a.track).p)) return;
  const hits = new Map<string, number>(); for (const a of n.around) { const p = nameBody(a.track).p; if (p) hits.set(p.id, Math.min(a.metres, hits.get(p.id) ?? Infinity)); }
  n.sent = true; session!.blast([...hits]);
}

function shoot(now: number) {
  lastShot = now; if (ammo <= 0) { trigger = false; sfx.dry(); return reload(); }
  ammo--; stage.fire(); sfx.shot(); buzz.shot(); shots.push({ at: now });
  if (ammo === 0) setTimeout(reload, 140);
}
function onEvent(e: GameEvent) {
  const s = session; if (!s) return; const me = s.me;
  if (e.e === 'hit') {
    if (e.by === me) { mark(e.zone === 'head' ? 'head' : ''); if (e.zone !== 'blast') stage.spark(e.zone === 'head'); if (e.hp > 0) e.zone === 'head' ? sfx.head() : sfx.hit(); }
    if (e.to === me) { stage.damage(e.dmg); buzz.hurt(); sfx.hurt(); }
  } else if (e.e === 'launch') {
    if (e.by !== me && e.near.includes(me)) { sfx.whistle(); buzz.out(); say('Grenade!', 'Get out of there', 900); }
  } else if (e.e === 'blast') {
    if (e.by !== me) { const hit = e.to.includes(me); sfx.boom(hit ? 1 : .3); if (hit) stage.rattle(); }
  } else if (e.e === 'kill') {
    const a = s.player(e.by), b = s.player(e.to); if (!a || !b) return; feed.push({ a, b, how: e.zone === 'head' ? ' headshot ' : e.zone === 'blast' ? ' blew up ' : ' got ', at: performance.now() }); drawFeed();
    if (e.by === me) { mark('kill'); sfx.kill(); buzz.kill(); say(`You got ${b.name}`, e.zone === 'head' ? 'Headshot' : e.zone === 'blast' ? 'Grenade' : '', 1500); }
    if (e.to === me) { outBy = a.name; trigger = false; reloading = 0; sfx.out(); buzz.out(); }
  } else if (e.e === 'respawn' && e.id === me) { ammo = RULES.mag; reloading = 0; nades = RULES.nade.carry; sfx.back(); say('You’re back in', 'Shield up for a moment', 1400); }
}
function mark(kind: string) { const m = $('marker'); m.className = kind; void m.offsetWidth; m.classList.add('on'); }
let bigUntil = 0; function say(text: string, small = '', ms = 0) { const b = $('big'); b.className = ''; b.replaceChildren(document.createTextNode(text)); if (small) b.append(el('small', small)); bigUntil = ms ? performance.now() + ms : 0; }
function drawFeed() { $('feed').replaceChildren(...feed.slice(-4).map(f => { const li = el('li'), a = el('b', f.a.name), b = el('b', f.b.name); a.style.setProperty('--c', hexOf(f.a)); b.style.setProperty('--c', hexOf(f.b)); li.append(a, f.how, b); return li; })); }

const cache: Record<string, string> = {}; const put = (id: string, v: string) => { if (cache[id] !== v) { cache[id] = v; $(id).textContent = v; } };
let scoreKey = '';
function hud(now: number) {
  const s = session!, st = s.state, me = s.mine(); if (!me) return; const t = s.now(), left = Math.max(0, st.phase === 'count' ? st.settings.minutes * 60000 : st.endsAt - t), sec = Math.ceil(left / 1000);
  put('clock', `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`); put('hp', String(Math.ceil(me.hp))); put('ammo', reloading ? '··' : String(ammo));
  $('hpbar').style.transform = `scaleY(${me.hp / 100})`; $('magbar').style.transform = `scaleY(${reloading ? 1 - (reloading - now) / RULES.reloadMs : ammo / RULES.mag})`; document.querySelector('.hp')!.classList.toggle('low', me.hp <= 35); $('ammo').classList.toggle('low', !reloading && ammo <= 8);
  $('nade').hidden = !st.nades; put('nades', String(nades)); $('nade').classList.toggle('none', !nades); $('nade').style.setProperty('--k', (nades === RULES.nade.carry ? 1 : Math.min(1, (now - nadeFrom) / RULES.nade.everyMs)).toFixed(2));
  const r = ranking(st), rows: [string, string][] = st.practice ? [[hexOf(me), `${me.k} down`]] : st.settings.mode === 'teams' ? [0, 1].map(i => [TEAM[i].hex, String(teamScore(st, i))]) : [me, ...r.filter(p => p !== me && p.id !== me.id)].slice(0, 3).map(p => [hexOf(p), `${p.id === me.id ? 'You' : p.name} ${p.k}`]);
  const k = JSON.stringify(rows); if (k !== scoreKey) { scoreKey = k; $('score').replaceChildren(...rows.map(([c, x]) => { const q = el('span'), i = el('i'); q.style.setProperty('--c', c); q.append(i, x); return q; })); }
  // Big message in the middle.
  if (st.phase === 'count') { const n = Math.ceil((st.startsAt - t) / 1000); if (n !== lastCount && n > 0) { lastCount = n; if (n <= 3) sfx.beep(); n > 3 ? say(practice ? 'Point at anyone' : 'Spread out', practice ? 'Whoever the camera sees is the target' : 'Get out of sight before the count ends') : (say(String(n)), $('big').className = 'count'); } }
  else if (!me.alive && st.phase === 'live') say(`${outBy || 'Someone'} got you`, `Back in ${Math.max(1, Math.ceil((me.respawnAt - t) / 1000))}. Move somewhere new.`, 300);
  else if (st.phase === 'live' && !practice && !me.scanned && st.players.some(p => p !== me && p.id !== me.id && p.online && p.strict)) say('Get scanned to play', 'Ask someone to open their menu and scan you.', 300);
  else if (lastCount) { lastCount = 0; say('Go', '', 700); }
  if (bigUntil && now > bigUntil) { bigUntil = 0; $('big').replaceChildren(); }
  if (feed.length && now - feed[0].at > 6000) { feed.shift(); drawFeed(); }
  stage.alive = me.alive; stage.armed = st.phase === 'live' && me.alive; stage.health = me.hp / 100; stage.shielded = me.alive && t < me.shieldUntil;
  // Names over the people the camera can see.
  const scale = stage.scale(), tracks = vision.tracker.tracks.filter(q => now - q.seen < vision.tracker.hold && now - q.first > 60); while (tagEls.length < tracks.length) { const e = el('span'); tagEls.push(e); $('tags').append(e); }
  tagEls.forEach((e, i) => { const q = tracks[i]; if (!q) { e.style.display = 'none'; return; } const { p, sure } = nameBody(q), b = vision.toScreen(q.box, scale); e.style.display = ''; const out = !!p && !p.alive, label = !p ? 'Unknown' : p.bot ? (out ? 'Down' : 'Target') : (sure ? '' : '~') + p.name + (!p.online ? ' (left)' : out ? ' is out' : t < p.shieldUntil ? ' (shield)' : ''); if (e.textContent !== label) e.textContent = label; e.className = out || !p ? 'out' : ''; e.style.setProperty('--c', p ? hexOf(p) : '#fff'); e.style.transform = `translate(${(b.x + b.w / 2).toFixed(1)}px,${Math.max(78, b.y - 9).toFixed(1)}px) translate(-50%,-100%)`; });
  const aim = vision.tracker.aimed(now), on = aim && aim.track.missed < 2 && nameBody(aim.track).p, mate = !!on && st.settings.mode === 'teams' && on.team === me.team; $('cross').className = on && on.online && on.alive && me.alive ? mate ? 'lock friend' : 'lock' : '';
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
  if (screen === 'game' && session) { nameBodies(); if (reloading && now >= reloading) { reloading = 0; ammo = RULES.mag; } if (trigger && alive() && !reloading && now - lastShot >= 1000 / RULES.shotsPerSecond) shoot(now); judge(now); fly(now); hud(now); }
  stage.frame(now);
}
requestAnimationFrame(loop);
addEventListener('keydown', e => { if (screen !== 'game' || e.repeat) return; if (e.code === 'Space') { e.preventDefault(); trigger = true; } if (e.code === 'KeyR') reload(); if (e.code === 'KeyG') launch(performance.now()); if (e.code === 'KeyZ') zoomTo(vision.zoom === 1 ? 2 : 1); if (e.code === 'Escape') $('menu').classList.toggle('open'); });
addEventListener('keyup', e => { if (e.code === 'Space') trigger = false; });
document.addEventListener('visibilitychange', () => { trigger = false; if (document.visibilityState === 'visible' && session) { void vision.revive().then(() => { if (vision.video.srcObject) stage.setVideo(vision.video); }); } });
for (const t of ['gesturestart', 'dblclick']) document.addEventListener(t, e => e.preventDefault());
vision.wantPrints = !onClaude() && !new URLSearchParams(location.search).has('noprints'); void vision.load(); void warmRoom();
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) Object.assign(window, { rf: { vision, stage, get session() { return session; } } });
if (import.meta.env.MODE === 'smoke') void import('./smoke').then(m => m.smoke(stage, vision, () => session));
