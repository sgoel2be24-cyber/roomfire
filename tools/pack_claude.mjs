// Turns dist/ into dist-claude/, the version that can be published as a claude.ai page: node tools/pack_claude.mjs
import fs from 'node:fs'; import path from 'node:path';
fs.rmSync('dist-claude', { recursive: true, force: true }); fs.cpSync('dist', 'dist-claude', { recursive: true });
for (const f of ['models/hand.glb', 'models/rival.glb', 'models/person.tflite', 'mp/vision_wasm_module_internal.wasm']) {
  const p = path.join('dist-claude', f); if (!fs.existsSync(p)) continue; const b = fs.readFileSync(p).toString('base64'), rows = []; for (let i = 0; i < b.length; i += 12000) rows.push(b.slice(i, i + 12000));
  fs.writeFileSync(p + '.json', '[\n' + rows.map(r => JSON.stringify(r)).join(',\n') + '\n]'); fs.rmSync(p);
}
// Body and face prints are left out there: the page's live room is too small to share them.
for (const f of ['body', 'face', 'facefinder']) fs.rmSync(`dist-claude/models/${f}.onnx`, { force: true }); for (const f of fs.readdirSync('dist-claude/assets')) if (/^ort-.*\.wasm$/.test(f)) fs.rmSync('dist-claude/assets/' + f);
fs.rmSync('dist-claude/manifest.webmanifest'); const h = 'dist-claude/index.html';
fs.writeFileSync(h, fs.readFileSync(h, 'utf8').replace(/<link rel="manifest"[^>]*>\s*/, '').replace('<meta name="theme-color"', '<meta name="roomfire-pack" content="json">\n<meta name="theme-color"'));
console.log('dist-claude ready');
