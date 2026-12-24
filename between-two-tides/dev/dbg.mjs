import { Sim } from '../src/sim.js'; const s = new Sim(); s.seed = 12345; const T = +process.argv[2] || 240;
let a = 0; while (s.t < T) { s.step(.05); a += .05; if (a > 2) { a = 0; for (const q of s.ships) if (q.st === 'anchor') { const x = s.suggest(q); if (x != null) s.berth(q.id, x); } } }
for (const c of s.cranes) console.log('VİNÇ', c.id, c.x.toFixed(0), c.st, c.mode, 'bay', c.bay, 'kutu', !!c.box, 'bekleyen', c.wait.map((t) => t.id), 'gemi', c.ship?.id);
for (const b of s.builds) if (b.cols) console.log('BLOK', b.id, b.st, 'n', b.n, 'res', b.res, 'q', b.q.map((t) => [t.id, t.kind, !!t.box, t.job?.kind]));
for (const t of s.trucks) console.log('KAMYON', t.id, t.kind, 'iş', t.job?.kind, t.job?.stall || '', 'kutu', !!t.box, 'yer', t.x.toFixed(0), t.z.toFixed(0), 'at', t.at?.id || t.at, 'go', !!t.go, 'v', t.v.toFixed(1), 'hid', t.hid, 'stuck', (t.stuck || 0).toFixed(1));
console.log(s.ships.map((q) => [q.id, q.cls, q.st, q.unLeft, q.ldLeft, q.un.join(''), q.ld.join('')].join(' ')), 'exports', s.exports.length, 'kutu', s.stat.boxes);
