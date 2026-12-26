// Small static server for the built game: node tools/serve.mjs [port] [dir]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const port = +(process.argv[2] ?? 8080), root = path.resolve(process.argv[3] ?? 'dist');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.glb': 'model/gltf-binary' };
http.createServer((q, r) => { let f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!f.startsWith(root)) { r.writeHead(403); return r.end(); } if (f.endsWith(path.sep)) f += 'index.html'; fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': T[path.extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }); r.end(d); }); }).listen(port, () => console.log(`http://localhost:${port}`));
