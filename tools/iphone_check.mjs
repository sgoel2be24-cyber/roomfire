// Starts the iPhone app (smoke build) in a booted simulator and has Chrome join its match, as an Android phone would.
//   node tools/iphone_check.mjs            needs SIM=<simulator id>, playwright-core, and the normal build in PLAY (default dist)
//   HOST_URL=http://... node tools/...     uses a browser page in place of the simulator, to try the check itself
import { spawn } from 'node:child_process'; import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright-core'), { SIM, HOST_URL, BROKER } = process.env, t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a), got = {}, raw = []; let hear = () => {};
const line = l => { raw.push(l); const m = /SMOKE (\S+) ?(.*)/.exec(l); if (!m) return; got[m[1]] = m[2]; log('iPhone:', m[1], m[2]); hear(); };
const wait = (k, s) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error(`iPhone never reported "${k}"`)), s * 1000); hear = () => { if (k in got) { clearTimeout(t); ok(got[k]); } else if ('stuck' in got) { clearTimeout(t); no(new Error('iPhone stuck: ' + got.stuck)); } }; hear(); });
const args = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--disable-features=WebRtcHideLocalIpsWithMdns', '--enable-unsafe-swiftshader'];
const web = spawn(process.execPath, ['tools/serve.mjs', '8123', process.env.PLAY ?? 'dist'], { stdio: 'ignore' }); let app, b, bad = 0;
try {
  b = await chromium.launch({ args, ...(HOST_URL ? {} : { channel: 'chrome' }) });
  // Chrome loads the game first, so that on a slow machine the iPhone does not wait for it.
  const c = await b.newContext({ viewport: { width: 800, height: 380 }, permissions: ['camera'] }), p = await c.newPage(); p.setDefaultTimeout(180000);
  await p.goto(`http://localhost:8123/?debug&cpu${BROKER ? '&broker=' + BROKER : ''}`); await p.waitForFunction(() => rf.vision.ready); log('Chrome: page ready');
  if (HOST_URL) { const p = await b.newPage(); p.on('console', m => line(m.text())); await p.goto(HOST_URL); }
  else { app = spawn('xcrun', ['simctl', 'launch', '--console-pty', SIM, 'com.roomfire.game']); let rest = ''; for (const s of [app.stdout, app.stderr]) s.on('data', d => { const parts = (rest + d).split(/\r?\n/); rest = parts.pop(); parts.forEach(line); }); }
  const code = await wait('code', 420); await p.fill('#name', 'Chrome'); await p.fill('#code', code); await p.click('#join button, #join');
  await p.waitForFunction(() => rf.session?.me || document.getElementById('toast').classList.contains('on')); log('Chrome:', await p.evaluate(() => rf.session?.me ? 'joined the iPhone’s match as ' + rf.session.me : 'refused: ' + document.getElementById('toast').textContent));
  await p.waitForFunction(() => rf.session.state.phase === 'live'); log('Chrome: match is live');
  await p.waitForFunction(() => { const s = rf.session, h = s.state.players.find(q => q.id !== s.me); s.hit(h.id, 'body'); return h.hp < 100; }, null, { polling: 150 }); log('Chrome: hit the iPhone player');
  await p.waitForFunction(() => rf.session.mine().d > 0); log('Chrome: was put out by the iPhone player'); await wait('done', 90);
  if (+got.scene?.split(' ')[1] < 20) throw new Error('the title scene did not draw'); if (!/^(GPU|CPU)/.test(got.finder)) throw new Error('person finder did not start: ' + got.finder); if (got.error) throw new Error('page error: ' + got.error);
  log('PASS: iPhone app and Chrome played one match');
} catch (e) { bad = 1; log('FAIL', e.message.split('\n')[0]); console.log(raw.slice(-40).join('\n')); }
finally { await b?.close(); app?.kill(); web.kill(); process.exit(bad); }
