// Sesleri başsız Chrome'da OfflineAudioContext ile WAV'a döker (dinlemeden ölçmek için).
// node dev/audio-render.mjs sfx <klasör> [ad,ad...]          → her ses ayrı dosya (varsayılan sürgülerle)
// node dev/audio-render.mjs mix <dosya.wav> <saniye> '<json>'  → { env:{...}, vol:{...}, seed, solo:['piano'], plays:[[t,ad,{..}]], steps:[[t,{env}]] }
// Yanında <dosya>.json: çalınan notalar, en çok ses sayısı, hesaplama süresi.
import http from 'http'; import fs from 'fs'; import path from 'path'; import { createRequire } from 'module';
const { chromium } = createRequire('/home/claude/tmp/')('playwright-core');
const root = path.resolve(new URL('..', import.meta.url).pathname), [mode, out, a3, a4] = process.argv.slice(2);
const T = { '.js': 'text/javascript', '.html': 'text/html' };
const wav = (d) => { const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + d.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(3, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(44100, 24); h.writeUInt32LE(352800, 28); h.writeUInt16LE(8, 32); h.writeUInt16LE(32, 34); h.write('data', 36); h.writeUInt32LE(d.length, 40); return Buffer.concat([h, d]); };
const srv = http.createServer((q, s) => {
  const u = decodeURIComponent(q.url.split('?')[0]); if (u === '/bos') { s.writeHead(200, { 'content-type': 'text/html' }); s.end('<!DOCTYPE html>'); return; }
  if (q.method === 'POST') { const c = []; q.on('data', (d) => c.push(d)); q.on('end', () => { fs.writeFileSync(u.slice(1).replace(/^~/, ''), wav(Buffer.concat(c))); s.end('ok'); }); return; }
  fs.readFile(path.join(root, u), (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': T[path.extname(u)] || 'application/octet-stream' }); s.end(e ? '' : d); });
}).listen(0); await new Promise((r) => srv.once('listening', r));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] }), p = await b.newPage();
p.on('console', (m) => { if (!/404/.test(m.text())) console.log('[' + m.type() + ']', m.text().slice(0, 400)); }); p.on('pageerror', (e) => console.log('[hata]', e.stack?.slice(0, 600)));
await p.goto(`http://localhost:${srv.address().port}/bos`);
await p.evaluate(() => { window.render = async (file, sec, o) => {
  const { createAudio } = await import('/src/audio.js'), ctx = new OfflineAudioContext(2, Math.ceil(sec * 44100), 44100), a = createAudio({ context: ctx, seed: o.seed || 7, quick: true, log: true, bank: window.bank }); window.bank = a.bank;
  a.setVolume({ master: 0.8, music: 0.8, sfx: 0.8, ...(o.vol || {}) }); await a.ready(); a.unlock(); if (o.solo) { const C = a._engine().music.CH; for (const k in C) if (!o.solo.includes(k)) C[k].gain.value = 0; } const st = 0.1, plays = (o.plays || []).slice(), steps = (o.steps || []).slice(); let mx = 0, ms = 0, songs = [];
  const step = (t) => { while (steps.length && steps[0][0] <= t) Object.assign(o.env, steps.shift()[1]); while (plays.length && plays[0][0] <= t + 1e-6) { const [, n, q] = plays.shift(); a.play(n, q || {}); } a.update(st, o.env || {}); const s = a.stats; mx = Math.max(mx, s.music); ms = Math.max(ms, s.sfx); if (a.song && songs[songs.length - 1] !== a.song) songs.push(a.song); };
  for (let t = st; t < sec - 0.05; t += st) { const q = Math.round(t * 44100 / 128) * 128 / 44100; ctx.suspend(q).then(() => { step(t); ctx.resume(); }); } step(0);
  const t0 = performance.now(), r = await ctx.startRendering(), took = performance.now() - t0, L = r.getChannelData(0), R = r.getChannelData(1), d = new Float32Array(L.length * 2); for (let i = 0; i < L.length; i++) { d[2 * i] = L[i]; d[2 * i + 1] = R[i]; }
  await fetch('/' + encodeURIComponent(file), { method: 'POST', body: d.buffer }); return { sec, ms: Math.round(took), maxMusic: mx, maxSfx: ms, notes: a.stats.notes, songs, log: a._engine().music.log };
}; });
if (mode === 'sfx') {
  fs.mkdirSync(out, { recursive: true }); const names = a3 ? a3.split(',') : await p.evaluate(async () => (await import('/src/audio.js')).SOUND_NAMES);
  await p.evaluate(async ([names, dir]) => { for (const n of names) await window.render(`${dir}/${n}.wav`, /horn|thunder|storm|bell|dredge|level|gull/.test(n) ? 12 : 7, { env: {}, vol: { music: 0, ambience: 0 }, plays: [[2, n]] }); }, [names, path.resolve(out)]);
  console.log('tamam', names.length);
} else { const r = await p.evaluate(([f, s, o]) => window.render(f, s, o), [path.resolve(out), +a3, JSON.parse(a4 || '{}')]); fs.writeFileSync(out.replace(/\.wav$/, '.json'), JSON.stringify(r)); delete r.log; console.log(JSON.stringify(r)); }
await b.close(); srv.close();
