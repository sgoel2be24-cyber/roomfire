// Draws the app icon and launch screens once and saves every size both stores need: node tools/make_icons.cjs
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), R = path.join(__dirname, '..');
const art = (scale) => `<g transform="translate(512 512) scale(${scale}) translate(-512 -512)">
 <path d="M512 170 858 470a20 20 0 0 1-13 35H790V800a40 40 0 0 1-40 40H274a40 40 0 0 1-40-40V505H179a20 20 0 0 1-13-35Z" fill="#f7fdfe"/><path d="M512 170 858 470a20 20 0 0 1-13 35H790V800a40 40 0 0 1-40 40H512Z" fill="#d6eef2"/>
 <circle cx="512" cy="560" r="150" fill="none" stroke="#0a2a33" stroke-width="42" stroke-dasharray="707 236" stroke-dashoffset="-354" stroke-linecap="round" transform="rotate(-0 512 560)"/>
 <path d="M488 840 498 600h28l10 240Z" fill="#0a2a33"/><circle cx="512" cy="566" r="46" fill="#ff5d4a"/></g>`;
const svg = (inner, bg, w = 1024, h = 1024) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="100%" height="100%">${bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : ''}${inner}</svg>`;
const beam = '<path d="M0 1024 512 560 1024 1024Z" fill="#5fe0e8" opacity=".55"/><path d="M0 0H1024V420L512 560Z" fill="#0fa9b6" opacity=".45"/>';
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  const save = async (file, w, h, markup, clear) => { await p.setViewportSize({ width: w, height: h }); await p.setContent(`<body style="margin:0;background:transparent">${markup}`); fs.mkdirSync(path.dirname(path.join(R, file)), { recursive: true }); await p.screenshot({ path: path.join(R, file), omitBackground: !!clear }); };
  const full = svg(beam + art(0.86), '#17c3cf');
  await save('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', 1024, 1024, full);
  for (const s of [192, 512]) await save(`public/icon-${s}.png`, s, s, full);
  const res = 'android/app/src/main/res/';
  for (const [d, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
    const s = 48 * k, f = 108 * k; await save(`${res}mipmap-${d}/ic_launcher.png`, s, s, `<div style="width:100%;height:100%;border-radius:22%;overflow:hidden">${full}</div>`, true);
    await save(`${res}mipmap-${d}/ic_launcher_round.png`, s, s, `<div style="width:100%;height:100%;border-radius:50%;overflow:hidden">${svg(beam + art(0.7), '#17c3cf')}</div>`, true);
    await save(`${res}mipmap-${d}/ic_launcher_foreground.png`, f, f, svg(art(0.56)), true);
  }
  const splash = (w, h) => svg(`<g transform="translate(${w / 2 - 256} ${h / 2 - 256}) scale(.5)">${art(0.8)}</g>`, '#17c3cf', w, h);
  for (const f of fs.readdirSync(path.join(R, res)).filter(x => /^drawable-(land|port)-/.test(x))) { const o = path.join(R, res, f, 'splash.png'); if (!fs.existsSync(o)) continue; const d = fs.readFileSync(o), w = d.readUInt32BE(16), h = d.readUInt32BE(20); await save(`${res}${f}/splash.png`, w, h, splash(w * 1024 / Math.min(w, h), h * 1024 / Math.min(w, h))); }
  await save(`${res}drawable/splash.png`, 480, 320, splash(1536, 1024)); for (const n of ['', '-1', '-2']) await save(`ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732${n}.png`, 2732, 2732, splash(3000, 3000));
  await b.close();
})();
