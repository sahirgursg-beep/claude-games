// Oyunu gerçek tarayıcıda adım adım oynatır: node dev/play.mjs senaryo.mjs [genişlik] [yükseklik] [sorgu]
// Senaryo: export default async ({ page, ev, shot, run }) => {...}  run(sn) oyun saatini çizmeden ilerletir.
import http from 'http'; import fs from 'fs'; import path from 'path'; import { createRequire } from 'module'; import { pathToFileURL } from 'url';
const { chromium } = createRequire('/home/claude/tmp/')('playwright-core');
const root = path.resolve(new URL('..', import.meta.url).pathname), [sc, W = 1280, H = 720, qs = 'q=mid&shot=1'] = process.argv.slice(2);
const T = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png' };
const srv = http.createServer((q, s) => { const u = decodeURIComponent(q.url.split('?')[0]), f = path.join(root, u === '/' ? 'index.html' : u); fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); s.end(); } else { s.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); s.end(d); } }); }).listen(0); await new Promise((r) => srv.once('listening', r));
const mob = +W < 700; const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const cx = await b.newContext({ viewport: { width: +W, height: +H }, hasTouch: mob, isMobile: mob, deviceScaleFactor: 1, locale: 'tr-TR' }); const page = await cx.newPage(); const errs = new Set();
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver|ERR_FAILED|404/.test(m.text())) { const t = m.text().slice(0, 500); if (!errs.has(t)) { errs.add(t); console.log('[' + m.type() + ']', t); } } }); page.on('pageerror', (e) => { const t = (e.stack || e.message).slice(0, 900); if (!errs.has(t)) { errs.add(t); console.log('[hata]', t); } });
const t0 = Date.now(); await page.addInitScript('window.HOLD=1'); await page.goto(`http://localhost:${srv.address().port}/?${qs}`); try { await page.waitForFunction('window.READY===true', null, { timeout: 150000 }); } catch { console.log('READY gelmedi', await page.evaluate("document.getElementById('ltxt').textContent")); }
console.log('yüklendi', Date.now() - t0, 'ms');
const ev = (f, a) => page.evaluate(f, a), run = (s, bot = true) => ev(([s, bot]) => { const S = G.sim; for (let t = 0; t < s; t += .05) { S.step(.05); if (bot && Math.floor(t / 2) !== Math.floor((t - .05) / 2)) S.autoBerth(); } }, [s, bot]);
const frames = (n = 1, dt = .033) => ev(([n, dt]) => { for (let i = 0; i < n; i++) G.frame(dt); }, [n, dt]); // kamera yumuşatması dahil
const settle = () => ev(() => { const C = G.cam; for (let i = 0; i < 160; i++) C.update(.05); G.ui.tick = 0; }); const shot = async (f, n = 3) => { await settle(); await frames(n); await page.screenshot({ path: `/home/claude/tmp/play/${f}.png` }); console.log('görüntü', f); };
try { const m = await import(pathToFileURL(path.resolve(sc))); await m.default({ page, ev, run, shot, frames, settle }); } catch (e) { console.log('SENARYO HATASI', e.message.slice(0, 1200)); } await b.close(); srv.close();
