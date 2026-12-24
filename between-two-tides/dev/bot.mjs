// Denge botu: oyunu orta karar bir oyuncu gibi oynar, seviye sürelerini ve darboğazları yazar.
// node dev/bot.mjs [dakika] [ayrıntı 0/1]
import { Sim } from '../src/sim.js'; import * as R from '../src/rules.js';
const MIN = +(process.argv[2] || 60), V = +(process.argv[3] || 0); const s = new Sim(); s.seed = 12345;
const log = (...a) => console.log(`[${(s.t / 60).toFixed(1).padStart(6)} dk]`, ...a);
s.on('level', (l) => log(`SEVİYE ${l} · kasa ${s.money} · vinç ${s.cranes.map((c) => c.level).join('')} · blok ${s.count('block')} · kutu ${s.stat.boxes} · hat ${s.lines.filter((q) => q.on).length} · kazanılan ${s.stat.earned}`));
s.on('goal', (g) => V && log('  görev', g.id, g.tr, '+' + g.pay)); s.on('angry', (q) => log('  KIZDI', q.cls, q.name)); s.on('lost', (q) => log('  HAT KAYBI', q));
s.on('done', (q) => V && log('  bitti', q.cls, 'oran', q.ratio.toFixed(2), 'kazanç', q.earned, 'ikramiye', q.bonus, q.short ? 'eksik ' + q.short : ''));
function place(kind) { // rıhtıma yakın ilk uygun yer; bloklar yol bırakacak düzende
  const [w, d] = s.footOf(kind, 0), rows = kind in { block: 1, reefer: 1, hazmat: 1 } ? [0, 3, 6] : [8, 6, 3, 0]; const q = s.quay; const cs = []; for (let c = q[0] / 14; c + w <= q[1] / 14; c++) cs.push(c); cs.sort((a, b) => Math.abs(a + w / 2) - Math.abs(b + w / 2));
  for (const r of rows) for (const c of cs) { if (kind in { block: 1, reefer: 1, hazmat: 1 }) { let bad = false; for (let k = 0; k < d; k++) if ((c - 1 >= q[0] / 14 && s.cellBuild(c - 1, r + k) && !s.cellBuild(c - 2, r + k)) ) bad = true; if (bad) continue; } if (!s.check(kind, c, r, 0)) { const e = s.build(kind, c, r, 0); return e; } } return 'yer yok'; }
const RT = {}; s.on('done', (q) => (RT[q.cls] ??= []).push(+q.ratio.toFixed(2)));
const TS = {}; const idle = {}; let samples = 0, wait = 0, truckIdle = 0, yard = [];
let act = 0; const tipN = {};
function play() {
  if (s.goal === 3) s.stat.manual = 3; if (s.t > 2400) s.stat.streak = 5;
  s.autoBerth();
  if (s.weather.kind === 'warn' && s.weather.next < 5) s.secure();
  R.CONTRACTS.forEach((c, k) => { if (!s.lines[c.line].on && !s.signReady(k)) s.sign(k); });
  const pw = s.power(); const m = s.money; const [use, cap] = s.yardUse(); const want = [];
  if (pw.need > pw.have) want.push(['wind', s.costOf('wind')]);
  if ((cap && use / cap > .6) || s.count('block') < s.cranes.length) want.push(['block', s.costOf('block')]);
  for (const k of ['reefer', 'hazmat']) { const [u, c] = s.yardUse(k); if ((s.level >= R.BUILD[k].lv && !s.count(k)) || (c && u / c > .65)) want.push([k, s.costOf(k)]); }
  if (s.cranes.length < Math.min(R.maxCranes(s.quay[1] - s.quay[0]), 1 + s.level)) want.push(['crane', s.craneCost()]);
  if (s.truckCap < s.cranes.length * 5 || s.tip === 'truck') { const g = s.builds.filter((b) => b.kind === 'garage' && s.level >= s.upLevel(b) && s.upCost(b)); if (g.length && s.upCost(g[0]) < s.costOf('garage') * 1.6) want.push(['up', s.upCost(g[0]), g[0].id]); else want.push(['garage', s.costOf('garage')]); }
  for (const f of ['parcel', 'dredge', 'rail', 'gate']) { const x = s.facility(f); if (x && s.level >= x.lv) want.push(['fac', x.cost, f]); }
  for (const k of ['tower', 'customs', 'workshop', 'cfs']) if (s.level >= R.BUILD[k].lv && !s.count(k)) want.push([k, s.costOf(k)]);
  for (const c of s.cranes) { const u = s.craneUp(c); if (u && s.level >= u.lv) want.push(['cu', u.cost, c.id]); }
  for (const b of s.builds) { const u = s.upCost(b); if (u && s.level >= s.upLevel(b) && b.kind !== 'park') want.push(['up', u, b.id]); }
  const TIP = { yard: ['block'], gate: ['fac', 'gate'], berth: ['fac', 'parcel'], tide: ['fac', 'dredge'], crane: ['crane'], truck: ['garage'], power: ['wind'] }[s.tip]; if (TIP) for (const w of want) if (w[0] === TIP[0] && (!TIP[1] || w[2] === TIP[1])) w.f = .15; tipN[s.tip] = (tipN[s.tip] || 0) + 1;
  { const x = s.facility('bridge'); if (x && s.level >= x.lv) want.push(['fac', x.cost, 'bridge']); }
  const pri = { crane: .5, garage: .6, block: .6, parcel: .3, dredge: .35, gate: .9, rail: .8, bridge: 1.2, cu: .7, reefer: .5 }; const G = { g11: ['wind'], g14: ['fac', 0, 'rail'], g16: ['tower'], g22: ['cfs'], g26: ['fac', 0, 'bridge'], g29: ['fac', 0, 'bridge'] }[R.GOALS[s.goal]?.id]; if (G && G[0] !== 'fac') want.push([G[0], s.costOf(G[0])]);
  for (const w of want) if (w[2] === 'parcel' && s.ships.filter((q) => q.st === 'anchor').length >= 2) w.f = .08;
  const t2 = s.cranes.filter((c) => c.level >= 3).length; for (const w of want) if (w[0] === 'cu') { const c = s.cranes.find((q) => q.id === w[2]); if (c.level === 2 && t2 < 3) w.f = .12; if (c.level === 1) w.f = .5; }
  want.sort((a, b) => a[1] * (a.f || pri[a[2]] || pri[a[0]] || 1) - b[1] * (b.f || pri[b[2]] || pri[b[0]] || 1)); const w = want[0]; if (!w || m < w[1] * 1.1) return; let e;
  if (w[0] === 'crane') e = s.buyCrane(); else if (w[0] === 'fac') e = s.buyFacility(w[2]); else if (w[0] === 'up') e = s.upgrade(w[2]); else if (w[0] === 'cu') e = s.upgradeCrane(w[2]); else e = place(w[0]);
  if (V || e) log('  al', w.join(' '), e || '');
}
const W = process.argv[4]?.split('-').map(Number); let wt = 0;
const t0 = Date.now(); while (s.t < MIN * 60) { s.step(.05); act += .05; if (W && s.t > W[0] * 60 && s.t < W[1] * 60 && s.t - wt > 5) { wt = s.t; log('su', s.tide.toFixed(1), 'hava', s.weather.kind, 'em', s.secured, s.cranes.map((c) => `${c.st}/${c.mode} b${c.bay} x${c.x.toFixed(0)}→${c.goal.toFixed(0)} k${c.box ? 1 : 0} w${c.wait.length} g${c.ship?.id || '-'} d${c.dmg.toFixed(0)}`).join(' || '), '|', s.ships.map((q) => q.id + q.cls[0] + ':' + q.st + ' ' + q.unLeft + '/' + q.ldLeft + ' t' + q.t.toFixed(0) + '/' + q.due).join(', '), '| ihr', s.exports.length, 'tr', s.trucks.filter((t) => t.kind === 'tractor').map((t) => t.job?.kind || '-').join(','), 'yol', s.trucks.filter((t) => t.kind === 'road').length); } if (act > 4) { act = 0; play(); for (const c of s.cranes) if (c.ship) { samples++; if (c.st === 'waitTruck') wait++; if (c.bay < 0) idle.nobay = (idle.nobay || 0) + 1; } for (const c of s.cranes) { const k = c.ship ? c.st + (c.st === 'waitTruck' ? ':' + c.mode : '') : 'gemisiz'; idle[k] = (idle[k] || 0) + 1; } for (const b of s.builds) if (b.cols) { idle['rtg:' + (b.st === 'idle' ? 'boş' : 'iş')] = (idle['rtg:' + (b.st === 'idle' ? 'boş' : 'iş')] || 0) + 1; idle.kuyruk = (idle.kuyruk || 0) + b.q.length; } for (const t of s.trucks) if (t.job && t.job.kind !== 'exit') { const k = t.kind[0] + ':' + t.job.kind + (t.box ? '+' : '-') + ':' + (t.at ? 'hizmette' : t.go ? (t.v < .6 ? 'takılı' : 'yolda') : 'duruyor'); TS[k] = (TS[k] || 0) + 1; } truckIdle += s.trucks.filter((t) => t.kind === 'tractor' && !t.job).length / Math.max(1, s.truckCap); } }
log('SON', 'seviye', s.level, 'kasa', s.money, 'kutu', s.stat.boxes, 'gemi', s.stat.ships, s.stat.cls, 'erken/geç', s.stat.early, s.stat.late, 'vinç bekleme %', (wait / samples * 100).toFixed(0), 'bay yok %', ((idle.nobay || 0) / samples * 100).toFixed(0), 'boş çekici %', (truckIdle / (s.t / 4) * 100).toFixed(0), 'tren', s.stat.trainsOut, 'görev', s.goal, 'süre', Date.now() - t0, 'ms');
log('oran', Object.entries(RT).map(([k, v]) => k + ' ort ' + (v.reduce((a, b) => a + b, 0) / v.length).toFixed(2) + ' ≤1: ' + v.filter((x) => x <= 1).length + '/' + v.length).join(' | '));
log('danışman', JSON.stringify(tipN)); if (V) log('kamyon', Object.entries(TS).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v).join(' | '));
{ const n = Object.entries(idle); log('durum', n.map(([k, v]) => k + ' ' + v).join(' | ')); }
if (W) { console.log('güç', s.power(), s.builds.map((b) => `${b.kind}${b.level}@${b.c},${b.r}${b.cols ? ` n${b.n} r${b.res} q${b.q.length} ${b.st}` : ''}`).join(' | ')); for (const t of s.trucks.filter((t) => t.job && t.job.kind !== 'exit')) console.log('KAMYON', t.id, t.kind, t.job.kind, t.job.stall || '', t.box ? 'dolu' : 'boş', t.x.toFixed(0), t.z.toFixed(0), 'at', t.at?.id || t.at, t.at?.kind || '', 'go', !!t.go, 'v', t.v.toFixed(1), 'hedef', t.p?.[t.p.length - 1].map(Math.round).join(','), 'st', (t.stuck || 0).toFixed(1), (t.ghost || 0).toFixed(1)); }
log('saha', s.yardUse(), s.yardUse('reefer'), s.yardUse('hazmat'), 'gemi', s.ships.map((q) => `${q.cls}:${q.st}:${q.unLeft}/${q.ldLeft}`).join(' '), 'köprü', s.bridge);
