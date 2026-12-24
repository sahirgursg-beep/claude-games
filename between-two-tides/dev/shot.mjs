// Ekran görüntüsü: node dev/shot.mjs <sayfa?sorgu> <çıktı.png> [genişlik] [yükseklik]
// Örnek: node dev/shot.mjs "dev/ships.html?cls=panamax&az=40" /tmp/a.png 1280 720
import http from 'http'; import fs from 'fs'; import path from 'path'; import { createRequire } from 'module';
const { chromium } = createRequire('/home/claude/tmp/')('playwright-core');
const root = path.resolve(new URL('..', import.meta.url).pathname), [page, out, W = 1280, H = 720] = process.argv.slice(2);
const T = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, s) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); s.end(); } else { s.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); s.end(d); } }); }).listen(0);
await new Promise((r) => srv.once('listening', r));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const p = await b.newPage({ viewport: { width: +W, height: +H } });
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text())) console.log('[' + m.type() + ']', m.text().slice(0, 600)); }); p.on('pageerror', (e) => console.log('[hata]', e.stack?.slice(0, 900)));
await p.goto(`http://localhost:${srv.address().port}/${page}`);
try { await p.waitForFunction('window.READY===true', null, { timeout: 90000 }); } catch { console.log('READY gelmedi'); }
await p.screenshot({ path: out }); const info = await p.evaluate('JSON.stringify(window.INFO||{})'); console.log('tamam', out, info); await b.close(); srv.close();
