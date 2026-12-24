// Limanın kalbi. Çizimden tamamen bağımsızdır (Node'da da çalışır): gemiler, vinçler, kamyonlar, saha, kapı, tren, ekonomi.
// İlke: ekranda görünen her kutu burada gerçekten vardır.
import {
  CELL, ROWS, APRON_ROAD_Z, NROAD_Z, YARD_Z0, PARCELS, BAY, ROW, TIER, BOX, SHIPS, BLOCKS, FOOT, QUAY_Y, TIDE_AMP,
  BLOCK_LANE_Z, LINES, GATE, HIGHWAY_Z, RAIL_X0, RAIL_TRACKS, shipLayout, shipSlot, blockSlot,
} from './specs.js';
import * as R from './rules.js';

const LAY = Object.fromEntries(Object.keys(SHIPS).map((k) => [k, shipLayout(k)]));
export const layOf = (cls) => LAY[cls];
const C0 = -24, NC = 48, NR = ROWS + 2;            // düğüm ızgarası: satır 0 apron yolu, 1..10 saha, 11 kuzey yolu
const colX = (c) => c * CELL + CELL / 2;
const nodeZ = (k) => (k === 0 ? APRON_ROAD_Z : k === NR - 1 ? NROAD_Z : YARD_Z0 - (k - 1) * CELL - CELL / 2);
const xCol = (x) => Math.floor(x / CELL);
const zNode = (z) => (z > YARD_Z0 ? 0 : z < YARD_Z0 - ROWS * CELL ? NR - 1 : 1 + Math.min(ROWS - 1, Math.floor((YARD_Z0 - z) / CELL)));
const nid = (c, k) => (c - C0) * NR + k;
const LANE = 3.3;                                  // sağdan akış: yol ekseninden sağa kayma
const GAP = 24;                                    // iki vinç arası en az açıklık
export const RAIL_LANE_Z = -200;
const GP = 6.2, HWL = 6.7;                          // kapı şerit aralığı, sahil yolunun sağ şeridi
const ease = (t) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
const V = { x: 0, y: 0, z: 0 };

export class Sim {
  constructor(save) {
    this.h = {};
    if (save) this.load(save); else this.fresh();
  }
  on(k, f) { (this.h[k] ??= []).push(f); return this; }
  emit(k, a) { const l = this.h[k]; if (l) for (const f of l) f(a); }
  rnd() { let s = (this.seed = (this.seed + 0x6D2B79F5) >>> 0); let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  ri(a, b) { return a + Math.floor(this.rnd() * (b - a + 1)); }

  fresh() {
    Object.assign(this, {
      seed: (Math.random() * 4294967296) >>> 0, t: 0, clock: DAWN, money: 9000, level: 1, xp: 0, nextId: 1,
      parcels: [true, false, false, false, false], dredge: 0, gate: 1, rail: 0, bridge: 0, bridgeK: 0, auto: false,
      builds: [], cranes: [], trucks: [], ships: [], trains: [], exports: [],
      lines: LINES.map(() => ({ on: false, loy: 40, next: 0, calls: 0, boxes: 0 })),
      weather: { kind: 'clear', next: 300, t: 0, wind: .18, rain: 0, fog: 0, storm: 0, warn: 0 }, secured: false,
      stat: { boxes: 0, berthed: 0, early: 0, late: 0, manual: 0, streak: 0, storms: 0, earned: 0, trainsOut: 0, cfs: 0, ships: 0, cls: {} },
      goal: 0, hist: [], gateT: 0, trainT: 20, tut: 0, fill: null,
    });
    this.addBuild('office', -8, 7, 0, true); this.addBuild('block', -2, 0, 0, true); this.addBuild('garage', 3, 0, 0, true);
    this.addCrane(14, true); this.lines[0].on = true; this.lines[0].next = 1;
    this.rebuild();
  }

  // ───────── yardımcı sorgular
  count(k) { let n = 0; for (const b of this.builds) if (b.kind === k) n++; return n; }
  maxLevel(k) { let n = 0; for (const b of this.builds) if (b.kind === k && b.ready <= 0) n = Math.max(n, b.level); return n; }
  stars(l) { return l.loy >= 88 ? 3 : l.loy >= 70 ? 2 : l.loy >= 48 ? 1 : 0; }
  get tide() { return Math.sin((this.clock / R.TIDE_PERIOD) * Math.PI * 2) * TIDE_AMP; }
  tideAt(dt) { return Math.sin(((this.clock + dt) / R.TIDE_PERIOD) * Math.PI * 2) * TIDE_AMP; }
  get hour() { return ((this.clock / R.DAY) * 24) % 24; }
  get day() { return Math.floor(this.clock / R.DAY) + 1; }
  get depth() { return R.DEPTH[this.dredge]; }
  canPass(cls, dt = 0) { return SHIPS[cls].draft + .3 <= this.depth + this.tideAt(dt); }
  tideWait(cls) { for (let d = 0; d <= R.TIDE_PERIOD; d += 2) if (this.canPass(cls, d)) return d; return -1; }   // -1: tarama şart
  get quay() { let a = 0, b = 0; PARCELS.forEach((p, i) => { if (this.parcels[i]) { a = Math.min(a, p.x0); b = Math.max(b, p.x1); } }); return [a, b]; }
  ownsCol(c) { const x = colX(c), q = this.quay; return x > q[0] && x < q[1]; }
  power() {
    let need = 0, have = R.POWER_BASE;
    for (const b of this.builds) { const p = R.BUILD[b.kind]?.power?.[b.level - 1] || 0; if (p < 0) { if (b.ready <= 0) have -= p; } else need += p; }
    for (const c of this.cranes) need += R.CRANE.power[c.level];
    if (this.rail) need += R.RAIL_LV.power[this.rail - 1];
    return { need, have };
  }
  yardUse(kind = 'block') { let n = 0, cap = 0; for (const b of this.builds) if (b.kind === kind) { n += b.n + b.res; cap += this.capOf(b); } return [n, cap]; }
  capOf(b) { const s = BLOCKS[b.kind]; return s ? s.bays * s.rows * s.tiers[b.level - 1] : 0; }
  get truckCap() { let n = 0; for (const b of this.builds) if (b.kind === 'garage' && b.ready <= 0) n += R.BUILD.garage.trucks[b.level - 1]; return n; }
  feeMul(line) { const l = this.lines[line], c = this.maxLevel('customs'); return R.CONTRACTS.find((k) => k.line === line).fee * (1 + this.stars(l) * .1) * (1 + (c ? R.BUILD.customs.bonus[c - 1] : 0)); }
  boxFee(ship, type) { return Math.round(R.FEE[type] * this.feeMul(ship.line) * R.FEE_CLS[ship.cls] * (ship.urgent ? 2.5 : 1) * (this.bridge >= 5 ? 1.15 : 1)); }
  pay(v, x, y, z, why) { this.money += v; if (v > 0) this.stat.earned += v; this.emit('money', { v, x, y, z, why }); }

  // ───────── yapılar ve ızgara
  footOf(kind, rot) { const f = FOOT[kind]; return rot % 180 ? [f[1], f[0]] : f; }
  centerOf(b) { const [w, d] = this.footOf(b.kind, b.rot); return { x: b.c * CELL + w * CELL / 2, z: YARD_Z0 - b.r * CELL - d * CELL / 2 }; }
  cellBuild(c, r) { return this.grid[(c - C0) * ROWS + r] || null; }
  fits(kind, c, r, rot, ignore = 0) {
    const [w, d] = this.footOf(kind, rot);
    if (r < 0 || r + d > ROWS) return false;
    for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) { if (c + i < C0 || c + i >= C0 + NC || !this.ownsCol(c + i)) return false; const o = this.cellBuild(c + i, r + j); if (o && o.id !== ignore) return false; }
    return true;
  }
  // Yerleştirme denetimi: hücreler boş, blok şeridi yola bakıyor, hiçbir yapının yolu kapanmıyor
  check(kind, c, r, rot, ignore = 0) {
    if (!this.fits(kind, c, r, rot, ignore)) return R.L('Burası dolu ya da saha dışında', 'Occupied or outside the terminal');
    const old = this.builds, probe = { id: -1, kind, c, r, rot, level: 1 };
    const list = old.filter((b) => b.id !== ignore).concat(probe), g = this.gridOf(list), reach = this.flood(g);
    for (const b of list) if (this.needsRoad(b.kind) && !this.doorCells(b).some(([x, k]) => reach.has(nid(x, k)))) return b === probe ? R.L('Önünden yol geçmiyor: yanında bir sıra boş hücre bırak', 'No road in front: leave a free row beside it') : R.L('Bu, başka bir yapının yolunu kapatır', 'This would block another building’s road');
    return null;
  }
  needsRoad(k) { return k in BLOCKS || k === 'garage' || k === 'cfs'; }
  // Kapı hücreleri: blokta şerit tarafındaki sıra; diğerlerinde çevresindeki her hücre
  doorCells(b) {
    const [w, d] = this.footOf(b.kind, b.rot), out = [];
    if (b.kind in BLOCKS) { const k = b.rot === 180 ? b.r + d + 1 : b.r; for (let i = 0; i < w; i++) out.push([b.c + i, k]); return out; }
    for (let i = 0; i < w; i++) out.push([b.c + i, b.r], [b.c + i, b.r + d + 1]);
    for (let j = 0; j < d; j++) out.push([b.c - 1, b.r + j + 1], [b.c + w, b.r + j + 1]);
    return out.filter(([c]) => c >= C0 && c < C0 + NC);
  }
  gridOf(list) { const g = new Array(NC * ROWS).fill(null); for (const b of list) { const [w, d] = this.footOf(b.kind, b.rot); for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) g[(b.c + i - C0) * ROWS + b.r + j] = b; } return g; }
  open(g, c, k) { if (c < C0 || c >= C0 + NC || k < 0 || k >= NR || !this.ownsCol(c)) return false; return k === 0 || k === NR - 1 || !g[(c - C0) * ROWS + k - 1]; }
  flood(g) { const s = new Set([nid(-6, NR - 1)]), q = [[-6, NR - 1]]; while (q.length) { const [c, k] = q.pop(); for (const [a, b] of [[c + 1, k], [c - 1, k], [c, k + 1], [c, k - 1]]) if (this.open(g, a, b) && !s.has(nid(a, b))) { s.add(nid(a, b)); q.push([a, b]); } } return s; }
  rebuild() { this.grid = this.gridOf(this.builds); this.pathCache = new Map(); this.emit('grid'); }
  addBuild(kind, c, r, rot, instant) {
    const b = { id: this.nextId++, kind, c, r, rot, level: 1, ready: instant ? 0 : 3.5 };
    if (kind in BLOCKS) this.initBlock(b); if (kind === 'cfs') { b.store = 0; b.work = 0; }
    this.builds.push(b); this.rebuild(); this.emit('build', b); return b;
  }
  initBlock(b) {
    const s = BLOCKS[b.kind], o = this.centerOf(b);
    Object.assign(b, { cols: Array.from({ length: s.bays * s.rows }, () => []), n: 0, res: 0, q: [], st: 'idle', gx: o.x, tz: o.z, hy: QUAY_Y + 14, box: null, tm: 0, dur: 1, tr: null });
  }
  build(kind, c, r, rot) {
    const d = R.BUILD[kind], cost = this.costOf(kind);
    if (this.level < d.lv) return R.L('Liman seviyesi yetmiyor', 'Port level too low');
    if (d.max && this.count(kind) >= d.max) return R.L('Bundan yalnız bir tane kurulabilir', 'Only one of these can be built');
    const e = this.check(kind, c, r, rot); if (e) return e;
    if (this.money < cost) return R.L('Kasada yeterli para yok', 'Not enough money');
    this.money -= cost; this.addBuild(kind, c, r, rot); return null;
  }
  // Aynı yapıdan arttıkça fiyat hafifçe yükselir
  costOf(kind) { const d = R.BUILD[kind]; return Math.round(d.cost[0] * Math.pow(kind === 'park' ? 1.25 : kind === 'wind' ? 1.18 : 1.22, this.count(kind) - (kind === 'block' || kind === 'garage' ? 1 : 0)) / 100) * 100; }
  upCost(b) { const d = R.BUILD[b.kind]; return b.level >= 5 || !d ? null : d.cost[b.level]; }
  upLevel(b) { return Math.min(10, R.BUILD[b.kind].lv + [0, 1, 2, 4, 5][b.level]); }     // yükseltme için gereken liman seviyesi
  upgrade(id) {
    const b = this.builds.find((x) => x.id === id), cost = this.upCost(b);
    if (cost == null) return R.L('En üst seviyede', 'Already at the top level');
    if (this.level < this.upLevel(b)) return R.L(`Liman seviyesi ${this.upLevel(b)} gerekli`, `Needs port level ${this.upLevel(b)}`);
    if (this.money < cost) return R.L('Kasada yeterli para yok', 'Not enough money');
    this.money -= cost; b.level++; b.ready = 2; this.emit('upgrade', b); return null;
  }
  move(id, c, r, rot) {
    const b = this.builds.find((x) => x.id === id); if (!b) return 'yok';
    if (this.busy(b)) return R.L('Önce boşalması gerekiyor', 'It has to be emptied first');
    const e = this.check(b.kind, c, r, rot, id); if (e) return e;
    Object.assign(b, { c, r, rot }); if (b.kind in BLOCKS) this.initBlock(b); this.rebuild(); this.emit('moved', b); return null;
  }
  busy(b) { return (b.kind in BLOCKS && (b.n || b.res || b.q.length || b.st !== 'idle')) || (b.kind === 'cfs' && b.store > 0) || this.trucks.some((t) => t.job && (t.job.to === b || t.job.from === b)); }
  demolish(id) {
    const b = this.builds.find((x) => x.id === id); if (!b || b.kind === 'office') return R.L('Bu yapı kaldırılamaz', 'This cannot be removed');
    if (this.busy(b)) return R.L('Önce boşalması gerekiyor', 'It has to be emptied first');
    if (b.kind === 'garage' && this.count('garage') < 2) return R.L('Son garaj kaldırılamaz', 'The last garage cannot be removed');
    let v = 0; for (let i = 0; i < b.level; i++) v += R.BUILD[b.kind].cost[i]; this.money += Math.round(v * .5);
    this.builds = this.builds.filter((x) => x !== b); this.rebuild(); this.emit('demolish', b); return null;
  }

  // ───────── vinçler ve tesisler
  craneCost() { return Math.round(R.CRANE.base * Math.pow(R.CRANE.grow, this.cranes.length - 1) / 100) * 100; }
  addCrane(x, instant) {
    const c = { id: this.nextId++, x, goal: x, level: 1, tz: -14, hy: QUAY_Y + 18, box: null, st: 'idle', tm: 0, dur: 1, a: [-14, QUAY_Y + 18], b: [-14, QUAY_Y + 18], ship: null, bay: -1, mode: '', wait: [], dmg: 0, manual: false, ready: instant ? 0 : 4, slot: null, moved: 0, sec: 0 };
    this.cranes.push(c); this.cranes.sort((p, q) => p.x - q.x); this.emit('crane', c); this.assign(); return c;
  }
  buyCrane() {
    const cost = this.craneCost(), [a, b] = this.quay;
    if (this.cranes.length >= R.maxCranes(b - a)) return R.L('Rıhtım dolu: önce sahayı büyüt', 'The quay is full: extend it first');
    if (this.money < cost) return R.L('Kasada yeterli para yok', 'Not enough money');
    // en geniş boşluğa indir
    const xs = [a - GAP / 2 + 12, ...this.cranes.map((c) => c.x), b + GAP / 2 - 12]; let best = 0, x = 0;
    for (let i = 0; i < xs.length - 1; i++) if (xs[i + 1] - xs[i] > best) { best = xs[i + 1] - xs[i]; x = (xs[i] + xs[i + 1]) / 2; }
    this.money -= cost; this.addCrane(Math.round(x)); return null;
  }
  craneUp(c) { return c.level >= R.CRANE.max ? null : { cost: R.CRANE.up[c.level + 1], lv: R.CRANE.lv[c.level + 1] }; }
  upgradeCrane(id) {
    const c = this.cranes.find((x) => x.id === id), u = this.craneUp(c);
    if (!u) return R.L('En üst seviyede', 'Already at the top level');
    if (this.level < u.lv) return R.L(`Liman seviyesi ${u.lv} gerekli`, `Needs port level ${u.lv}`);
    if (this.money < u.cost) return R.L('Kasada yeterli para yok', 'Not enough money');
    this.money -= u.cost; c.level++; this.emit('craneUp', c); this.assign(); return null;
  }
  craneCycle(c) { const w = this.maxLevel('workshop'), p = this._pw < 1 && R.CRANE.power[c.level] ? .55 : 1; return R.CRANE.cycle[c.level] / (1 + (w ? R.BUILD.workshop.speed[w - 1] : 0)) / p; }
  facility(kind) {   // tek parça tesislerin bir sonraki adımı
    if (kind === 'gate') return this.gate >= 5 ? null : { cost: R.GATE_LV.cost[this.gate], lv: R.GATE_LV.lv[this.gate], to: this.gate + 1 };
    if (kind === 'rail') return this.rail >= 5 ? null : { cost: R.RAIL_LV.cost[this.rail], lv: R.RAIL_LV.lv[this.rail], to: this.rail + 1 };
    if (kind === 'dredge') return this.dredge >= 4 ? null : { ...R.DREDGE[this.dredge + 1], to: this.dredge + 1 };
    if (kind === 'bridge') return this.bridge >= 5 || this.bridgeK > 0 ? null : { ...R.BRIDGE_ST[this.bridge + 1], to: this.bridge + 1 };
    if (kind === 'parcel') { const i = this.parcels.indexOf(false); return i < 0 || this.fill ? null : { ...R.PARCEL[i], to: i }; }
  }
  buyFacility(kind) {
    const f = this.facility(kind); if (!f) return R.L('Tamamlandı', 'Completed');
    if (this.level < f.lv) return R.L(`Liman seviyesi ${f.lv} gerekli`, `Needs port level ${f.lv}`);
    if (this.money < f.cost) return R.L('Kasada yeterli para yok', 'Not enough money');
    this.money -= f.cost;
    if (kind === 'gate') this.gate++; if (kind === 'rail') { this.rail++; this.trainT = Math.min(this.trainT, 6); } if (kind === 'dredge') this.dredge++;
    if (kind === 'bridge') { this.bridge++; this.bridgeK = 24; }
    if (kind === 'parcel') this.fill = { i: f.to, k: 0 };
    this.emit('facility', { kind, to: f.to }); return null;
  }
  signReady(k) { const c = R.CONTRACTS[k]; if (this.level < c.lv) return R.L(`Liman seviyesi ${c.lv} gerekli`, `Needs port level ${c.lv}`); if (c.need && !this.count(c.need)) return R.L(`Önce kur: ${R.BUILD[c.need].tr}`, `Build first: ${R.BUILD[c.need].en}`); return null; }
  sign(k) { const c = R.CONTRACTS[k], e = this.signReady(k); if (e) return e; const l = this.lines[c.line]; if (l.on) return null; l.on = true; l.next = 6; this.emit('sign', k); return null; }

  // ───────── gemiler
  spawnShip(k, urgent) {
    const con = R.CONTRACTS[k], line = con.line, L = this.lines[line], st = this.stars(L);
    let pool = con.cls.slice(0, st + 1 + (this.level >= con.lv + 3 ? 1 : 0)).filter((c) => R.CLS_LV[c] <= this.level && SHIPS[c].draft + .3 <= this.depth + TIDE_AMP * .9);
    const reach = Math.max(...this.cranes.map((c) => R.CRANE.reachBeam[R.CRANE.tier[c.level]])); pool = pool.filter((c) => SHIPS[c].beam <= reach);
    const [qa, qb] = this.quay; pool = pool.filter((c) => SHIPS[c].len + 8 <= qb - qa);
    if (!pool.length) pool = ['feeder'];
    // gelgite bağlı gemiler demirde birikmesin: biri bekliyorsa sıradaki her suda girebilen sınıftan gelsin
    const free = pool.filter((c) => SHIPS[c].draft + .3 <= this.depth - TIDE_AMP), bound = this.ships.filter((q) => ['arrive', 'anchor', 'wait'].includes(q.st) && SHIPS[q.cls].draft + .3 > this.depth - TIDE_AMP).length;
    if (bound >= 1) pool = free.length ? free : ['feeder'];
    const cls = urgent ? pool[0] : pool[Math.min(pool.length - 1, this.rnd() < .62 ? pool.length - 1 : this.ri(0, pool.length - 1))];
    const lay = LAY[cls], s = {
      id: this.nextId++, cls, line, name: R.NAMES[this.ri(0, R.NAMES.length - 1)], from: con.port[this.ri(0, con.port.length - 1)], st: 'arrive', urgent: !!urgent,
      x: this.stat.berthed || this.ships.length ? 1500 : 400, z: (this.stat.berthed || this.ships.length ? 560 : 300) + this.rnd() * 60, ry: Math.PI, v: 0, tt: 0, cols: [], un: [], ld: [], unLeft: 0, ldLeft: 0, ldAll: 0, unAll: 0, ldRoad: 0, earned: 0, t: 0, prio: false, bx: 0, flags: 'Q',
      due: 0, port: this.anchorSpot(cls),
    };
    if (!s.port) return null;
    this.fillCargo(s, con); s.due = Math.round((60 + (s.unAll + s.ldAll) * 8.2 / R.TURN[cls]) * (con.rush || 1) * (urgent ? .7 : 1)); this.ships.push(s); L.calls++; this.emit('ship', s); return s;
  }
  anchorSpot(cls) {
    const used = this.ships.filter((s) => s.st === 'arrive' || s.st === 'anchor').map((s) => s.port);
    for (const p of [[150, 262], [420, 300], [230, 372], [560, 408], [90, 470], [360, 486]]) if (!used.some((u) => u[0] === p[0] && u[1] === p[1])) return p;
    return null;
  }
  boxType(mix) { const r = this.rnd() * (mix[0] + mix[1] + mix[2]); return r < mix[0] ? 0 : r < mix[0] + mix[1] ? 1 : 2; }
  safeMix(mix) { return [mix[0], this.count('reefer') ? mix[1] : 0, this.count('hazmat') ? mix[2] : 0]; }
  mkBox(type, line, o) { return { type, line, seed: this.ri(0, 255), ...o }; }
  // Geminin kalan yolcu yükü + bu limanda inecek kutular (kolonların tepesinde) + binecek yerler
  fillCargo(s, con) {
    const lay = LAY[s.cls], { bays, rows, tiers } = lay, [m0, m1] = R.MOVES[s.cls], total = this.ri(m0, m1), nIm = Math.round(total * con.im), nEx = total - nIm, mix = this.safeMix(con.mix);
    const H = [];
    for (let b = 0; b < bays; b++) { const e = 1 - .3 * Math.abs((b + .5) / bays - .45); for (let r = 0; r < rows; r++) { const edge = Math.abs(r - (rows - 1) / 2) / (rows / 2); H.push(Math.max(1, Math.min(tiers, Math.round(tiers * e * (1 - .18 * edge) - this.rnd() * 1.1)))); } }
    // inecek kutular bitişik bay'lerde toplansın ki vinçler rahat çalışsın
    const cap = Math.max(2, Math.ceil(nIm / (rows * Math.max(1.4, tiers * .55)))), nb = Math.min(bays, Math.max(cap, Math.ceil(bays * .7))), b0 = this.ri(0, bays - nb);
    const out = new Array(bays * rows).fill(0); let left = nIm, guard = 0;
    while (left > 0 && guard++ < 9999) { const b = b0 + this.ri(0, nb - 1), r = this.ri(0, rows - 1), i = b * rows + r; if (out[i] < H[i]) { out[i]++; left--; } }
    s.un = new Array(bays).fill(0); s.ld = new Array(bays).fill(0);
    for (let b = 0; b < bays; b++) for (let r = 0; r < rows; r++) {
      const i = b * rows + r, col = [];
      for (let k = 0; k < H[i]; k++) { const o = k >= H[i] - out[i], own = this.rnd() < .5; const type = o ? this.boxType(mix) : (this.rnd() < .08 ? 1 : 0); col.push(this.mkBox(type, own ? s.line : this.ri(0, 7), { out: o })); }
      s.cols.push(col); s.un[b] += out[i];
    }
    s.unAll = s.unLeft = nIm; const room = (b) => { let n = 0; for (let r = 0; r < rows; r++) n += tiers - s.cols[b * rows + r].length + out[b * rows + r]; return n; };
    let ex = nEx; guard = 0; while (ex > 0 && guard++ < 9999) { const b = b0 + this.ri(0, nb - 1); if (s.ld[b] < room(b)) { s.ld[b]++; ex--; } } nEx - ex;
    s.ldAll = s.ldLeft = nEx - ex; s.ldRoad = s.ldAll;
    for (let i = 0; i < s.ldAll; i++) this.exports.push({ ship: s.id, type: this.boxType(mix), line: this.rnd() < .5 ? s.line : this.ri(0, 7) });
  }
  shipZ(cls) { return SHIPS[cls].beam / 2 + 2.6; }
  // Rıhtımda yer: x gemi ortası. Uygunsa null döner
  berthCheck(s, x) {
    const [a, b] = this.quay, h = SHIPS[s.cls].len / 2;
    if (x - h < a + 2 || x + h > b - 2) return R.L('Gemi rıhtımdan taşıyor', 'The ship overhangs the quay');
    for (const o of this.ships) if (o !== s && ['in', 'berth', 'wait', 'depart'].includes(o.st) && o.onQuay !== false && Math.abs(o.bx - x) < h + SHIPS[o.cls].len / 2 + 8) return R.L('Başka gemiyle çakışıyor', 'Overlaps another ship');
    if (!this.cranes.some((c) => R.CRANE.reachBeam[R.CRANE.tier[c.level]] >= SHIPS[s.cls].beam)) return R.L('Vinçlerin erişimi yetmiyor', 'Cranes cannot reach across');
    return null;
  }
  // Boş yerlerin en iyisi: vinçlere yakın ve kenara yaslı
  suggest(s) {
    const [a, b] = this.quay, h = SHIPS[s.cls].len / 2; let best = null, bs = 1e9;
    for (let x = Math.ceil(a + h + 4); x <= b - h - 4; x += 4) { if (this.berthCheck(s, x)) continue; let n = 0; for (const c of this.cranes) n += Math.min(160, Math.abs(c.x - x)); const edge = Math.min(...this.ships.filter((o) => ['in', 'berth', 'wait'].includes(o.st)).map((o) => Math.abs(Math.abs(o.bx - x) - h - SHIPS[o.cls].len / 2 - 10)), x - h - a, b - x - h); const sc = n / this.cranes.length + edge * .7; if (sc < bs) { bs = sc; best = x; } }
    return best;
  }
  // Kule otomatiği: sırası en çok bekleyen büyük gemi yer bulamıyorsa küçükler onun yerini kapmaz
  autoBerth() {
    const q = this.ships.filter((s) => s.st === 'anchor' && this.tideWait(s.cls) >= 0).sort((a, b) => (b.prio - a.prio) || (b.t / b.due - a.t / a.due));
    for (const s of q) { const x = this.suggest(s); if (x != null) { this.berth(s.id, x); return; } if (s.t > s.due * .85) return; }
  }
  berth(id, x) {
    const s = this.ships.find((q) => q.id === id); if (!s || !['anchor', 'arrive'].includes(s.st)) return R.L('Gemi şu an yanaşamaz', 'This ship cannot berth now');
    if (s.st === 'arrive' && s.x > 760) return R.L('Gemi henüz açıkta', 'The ship is still out at sea');
    const e = this.berthCheck(s, x); if (e) return e;
    if (this.tideWait(s.cls) < 0) return R.L('Kanal sığ: önce tarama yap', 'Channel too shallow: dredge first');
    s.bx = x; s.onQuay = true; s.st = 'wait'; s.flags = 'G'; this.emit('order', s); return null;
  }
  get manoeuvres() { const t = this.maxLevel('tower'); return 2 + (t >= 1 ? 1 : 0) + (t >= 4 ? 1 : 0); }
  moving() { const a = this.quay[0] - 60; return this.ships.filter((s) => s.st === 'in' || (s.st === 'out' && s.x > Math.min(a, s.bx - 260) && s.onQuay !== undefined && s.z < 240)); }
  // Trafik kuralı: karşılaşma olacaksa bekle
  clear(s, dirOut) {
    const h = SHIPS[s.cls].len / 2, m = this.moving(); if (m.length >= this.manoeuvres) return false;
    for (const o of m) {
      const oh = SHIPS[o.cls].len / 2;
      if (dirOut) { if (o.st === 'in' && o.bx < s.bx + h + oh + 30) return false; if (o.st === 'out' && Math.abs(o.x - s.bx) < h + oh + 60) return false; }
      else { if (o.st === 'out' && o.x > s.bx - h - oh - 40) return false; if (o.st === 'in' && !(o.k > .55 && o.bx < s.bx - h - oh)) return false; }
    }
    return true;
  }
  stepShip(s, dt) {
    const con = R.CONTRACTS.find((c) => c.line === s.line), sp = this.weather.fog > .3 && !this.maxLevel('tower') && !this.maxLevel('lighthouse') ? .45 : 1, Z = this.shipZ(s.cls), ln = SHIPS[s.cls].len;
    s.tt += dt;
    if (!['arrive', 'out', 'depart'].includes(s.st) && !(s.st === 'wait' && !this.canPass(s.cls))) s.t += dt * (s.st === 'anchor' || s.st === 'wait' ? (this.maxLevel('lighthouse') ? .18 : .3) : 1);
    if (s.st === 'arrive') { // açıktan demir yerine: düzgün yavaşlayan yol
      const D = Math.hypot(s.port[0] - s.x, s.port[1] - s.z), v = Math.min(42, 5 + D * .11) * sp;
      if (D < 3) { s.st = 'anchor'; s.v = 0; this.emit('anchor', s); } else { const f = Math.min(1, v * dt / D); s.x += (s.port[0] - s.x) * f; s.z += (s.port[1] - s.z) * f; s.v = v / 42; const want = Math.atan2(-(s.port[1] - s.z), s.port[0] - s.x); s.ry += angle(want - s.ry) * Math.min(1, dt * .8) * Math.min(1, D / 120); s.ry += angle(Math.PI - s.ry) * Math.min(1, dt * .6) * (D < 120 ? 1 : 0); }
    } else if (s.st === 'anchor') { s.v = 0; s.ry += angle(Math.PI + Math.sin(this.t * .05 + s.id) * .05 - s.ry) * dt * .4; if (s.t > s.due * 1.15) this.leaveAngry(s); }
    else if (s.st === 'wait') { if (this.canPass(s.cls) && this.clear(s, false)) { s.st = 'in'; s.k = 0; s.flags = 'H'; s.p0 = [s.x, s.z]; this.emit('inbound', s); } }
    else if (s.st === 'in') {
      const lane = 88 + SHIPS[s.cls].beam * .3, x1 = s.bx, L1 = Math.hypot(s.p0[0] - x1, s.p0[1] - lane) + 40, T = (L1 / 34 + 6) / sp; s.k = Math.min(1, s.k + dt / T); const kA = 1 - 6 / (T * sp), px = s.x;
      if (s.k < kA) { const u = ease2(s.k / kA), a = s.p0, c1 = [a[0] - 60, a[1] - 40], c2 = [x1 + Math.min(260, 80 + ln * .6), lane + 6]; const q = 1 - u; s.x = q * q * q * a[0] + 3 * q * q * u * c1[0] + 3 * q * u * u * c2[0] + u * u * u * x1; s.z = q * q * q * a[1] + 3 * q * q * u * c1[1] + 3 * q * u * u * c2[1] + u * u * u * lane; const dx = 3 * q * q * (c1[0] - a[0]) + 6 * q * u * (c2[0] - c1[0]) + 3 * u * u * (x1 - c2[0]), dz = 3 * q * q * (c1[1] - a[1]) + 6 * q * u * (c2[1] - c1[1]) + 3 * u * u * (lane - c2[1]); s.ry += angle(Math.atan2(-dz, dx) - s.ry) * Math.min(1, dt * 1.4); }
      else { const u = ease((s.k - kA) / (1 - kA)); s.x = x1; s.z = lane + (Z - lane) * u; s.ry += angle(Math.PI - s.ry) * Math.min(1, dt * 1.5); }
      s.v = Math.min(1, Math.abs(px - s.x) / dt / 40);
      if (s.k >= 1) { s.st = 'berth'; s.ry = Math.PI; s.z = Z; s.x = s.bx; s.v = 0; s.flags = this.hasHaz(s) ? 'B' : ''; s.t0 = this.t; this.stat.berthed++; this.emit('berthed', s); this.assign(); }
    } else if (s.st === 'berth') {
      const done = s.unLeft <= 0 && s.ldLeft <= 0, late = s.t > s.due * 1.7 && s.unLeft <= 0;
      if (done || (late && s.ldLeft > 0 && !this.cranes.some((c) => c.ship === s && c.box))) { if (!done) { s.short = s.ldLeft; this.exports = this.exports.filter((e) => e.ship !== s.id); this.orphan(s); s.ldLeft = 0; s.ld.fill(0); } s.st = 'depart'; s.flags = 'P'; this.settleShip(s); for (const c of this.cranes) if (c.ship === s) { c.ship = null; c.bay = -1; } this.assign(); }
    } else if (s.st === 'depart') { if (this.canPass(s.cls) && this.clear(s, true) && !this.cranes.some((c) => c.manual && Math.abs(c.x - s.x) < ln / 2 && c.box)) { s.st = 'out'; s.k = 0; s.flags = 'H'; s.p0 = [s.x, s.z]; this.emit('outbound', s); } }
    else if (s.st === 'out') {
      s.k += dt * sp; const px = s.x, Tl = 5; if (s.k < Tl) { s.z = Z + (150 - Z) * ease(s.k / Tl); s.v = .15; }
      else { s.onQuay = false; const v = Math.min(44, (s.k - Tl) * 8) * sp, tx = -640, tz = 120; let gx, gz; if (s.x > tx + 60) { gx = Math.max(tx, s.x - 170); gz = 150 + (tz - 150) * ease((60 - s.x) / 560); } else { gx = s.x - 170; gz = tz + (tx - s.x) * .25; } const w = Math.atan2(-(gz - s.z), gx - s.x); s.ry += angle(w - s.ry) * Math.min(1, dt * .7); s.x += Math.cos(s.ry) * v * dt; s.z -= Math.sin(s.ry) * v * dt; s.v = v / 44; }
      if (s.x < -1900) { s.st = 'gone'; }
    }
  }
  hasHaz(s) { return s.cols.some((c) => c.some((b) => b.out && b.type === 2)); }
  leaveAngry(s) { s.st = 'depart2'; s.st = 'out'; s.k = 8; s.onQuay = false; s.p0 = [s.x, s.z]; s.flags = ''; this.exports = this.exports.filter((e) => e.ship !== s.id); this.orphan(s); this.loyal(s.line, -14); this.stat.late++; this.emit('angry', s); }
  orphan(s) { for (const b of this.builds) if (b.cols) for (const c of b.cols) for (const x of c) if (x.ship === s.id && !x.h) { x.ship = 0; x.at = this.t; } }   // binemeyen ihracat kutusu ithal gibi dışarı çıkar
  loyal(line, d) { const l = this.lines[line], a = this.stars(l); if (d > 0) d *= 1 + .06 * this.builds.filter((b) => b.kind === 'park').reduce((n, b) => n + b.level, 0); l.loy = Math.max(0, Math.min(100, l.loy + d)); const b = this.stars(l); if (b > a) this.emit('star', { line, stars: b }); if (l.loy <= 0 && l.on && this.lines.filter((q) => q.on).length > 2) { l.on = false; l.loy = 30; this.emit('lost', line); } }
  settleShip(s) { // ayrılışta hesap: erken bitene ikramiye, gecikene ceza
    const r = s.t / s.due, base = s.earned; let v = 0, d = 0;
    if (r <= 1) { v = Math.round(base * (.12 + .33 * (1 - r))); d = 5 + 6 * (1 - r); this.stat.early++; } else { v = -Math.round(base * Math.min(.35, (r - 1) * .4)); d = -Math.min(7, .5 + (r - 1) * 8); this.stat.late++; }
    if (s.short) d -= 2;
    s.bonus = v; s.ratio = r; if (v) this.pay(v, s.x, 40, s.z, v > 0 ? 'bonus' : 'late'); this.loyal(s.line, d); this.lines[s.line].boxes += s.unAll + s.ldAll; this.stat.ships++; this.stat.cls[s.cls] = (this.stat.cls[s.cls] || 0) + 1; this.emit('done', s);
  }

  // ───────── vinç dağıtımı: vinçler rayda birbirini geçemez, sıra korunur
  assign() {
    const S = this.ships.filter((s) => s.st === 'berth' && s.unLeft + s.ldLeft > 0).sort((a, b) => a.x - b.x), K = this.cranes.filter((c) => c.ready <= 0 && c.dmg <= 0).sort((a, b) => a.x - b.x);
    for (const c of this.cranes) c.want = null;
    if (!S.length || !K.length) return;
    const w = S.map((s) => (s.unLeft + s.ldLeft) * (s.prio ? 3 : 1) * (s.urgent ? 1.5 : 1) * (s.t > s.due * .8 ? 1.4 : 1)), W = w.reduce((a, b) => a + b, 0), mx = S.map((s) => Math.max(1, Math.floor(SHIPS[s.cls].len / 34))), n = S.map(() => 0);
    let left = K.length; const busy = S.map((s) => this.cranes.some((c) => c.ship === s && c.dmg <= 0)), rk = S.map((s, i) => (s.prio ? -2000 : 0) + (s.urgent ? -400 : 0) + (busy[i] ? -500 : 0) + (s.due - s.t)), order = S.map((_, i) => i).sort((a, b) => rk[a] - rk[b]);
    for (const i of order) if (left > 0) { n[i] = 1; left--; }
    while (left > 0) { let bi = -1, bv = 0; for (let i = 0; i < S.length; i++) if (n[i] < mx[i] && n[i] > 0) { const v = w[i] / n[i]; if (v > bv) { bv = v; bi = i; } } if (bi < 0) break; n[bi]++; left--; }
    // sıra koruyan yerleştirme; fazla vinç en yakın boşlukta kalır (dinamik programlama yerine küçük arama)
    const seq = []; S.forEach((s, i) => { for (let j = 0; j < n[i]; j++) seq.push(s); }); const m = seq.length, k = K.length, D = Array.from({ length: m + 1 }, () => new Float64Array(k + 1).fill(1e12)); D[0].fill(0);
    const okc = (c, s) => R.CRANE.reachBeam[R.CRANE.tier[c.level]] >= SHIPS[s.cls].beam;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= k; j++) D[i][j] = Math.min(D[i][j - 1], D[i - 1][j - 1] + (okc(K[j - 1], seq[i - 1]) ? Math.abs(K[j - 1].x - seq[i - 1].x) : 5e5));
    for (let i = m, j = k; i > 0 && j > 0;) { if (D[i][j] === D[i][j - 1]) j--; else { if (okc(K[j - 1], seq[i - 1])) K[j - 1].want = seq[i - 1]; i--; j--; } }
  }
  bayX(s, b) { return s.x - LAY[s.cls].bayX[b]; }     // rıhtımda gemi batıya bakar: yerel x ters
  slotZ(s, r) { return s.z - (r - (LAY[s.cls].rows - 1) / 2) * ROW; }
  slotTop(s, h) { return this.tide + LAY[s.cls].deckY + .35 + (h + 1) * TIER; }  // h katındaki kutunun üstü (dünya y)
  pickBay(c) {
    const s = c.ship, lay = LAY[s.cls], mates = this.cranes.filter((k) => k.ship === s).sort((a, b) => a.x - b.x), i = mates.indexOf(c), n = mates.length;
    const list = []; let tot = 0; for (let b = lay.bays - 1; b >= 0; b--) { const w = s.un[b] + s.ld[b]; if (w > 0 && !(c.ban === b && this.t < c.banT)) { list.push([b, this.bayX(s, b), w]); tot += w; } } if (!list.length) return -1;
    const [qa, qb] = this.quay, all = this.cranes, me = all.indexOf(c), act = (k) => (k.ship && k.bay >= 0) || k.manual || k.dmg > 0 || k.box;
    // solda ve sağda en yakın çalışan vince kadar, aradaki boşların sığacağı yer kalmalı
    const free = (x) => { let g = GAP; for (let i = me - 1; i >= 0; i--, g += GAP) if (act(all[i])) { if (x - all[i].goal < g) return false; break; } else if (!i && x - g < qa + 9) return false; g = GAP; for (let i = me + 1; i < all.length; i++, g += GAP) if (act(all[i])) { if (all[i].goal - x < g) return false; break; } else if (i === all.length - 1 && x + g > qb - 9) return false; return true; };
    const inQ = (x) => x >= qa + 10 && x <= qb - 10;
    const un = list.some((q) => s.un[q[0]] > 0 && inQ(q[1]) && free(q[1])); if (c.bay >= 0 && (s.un[c.bay] > 0 || (!un && s.ld[c.bay] > 0))) return c.bay;
    let acc = 0, best = -1, bs = 1e9; for (const [b, x, w] of list) { const mid = (acc + w / 2) / tot; acc += w; if (!inQ(x) || !free(x)) continue; const sc = Math.abs(mid - (i + .5) / n) * 300 + Math.abs(x - c.x) * .6 + (un && !s.un[b] ? 1e5 : 0); if (sc < bs) { bs = sc; best = b; } }
    if (best < 0 && !list.some((q) => s.un[q[0]] > 0) && s.ldLeft > 4) { // yanaşamadığı bay'in yükünden erişebildiği boş bay'e pay al
      const d = list.reduce((a, q) => (s.ld[q[0]] > s.ld[a] ? q[0] : a), list[0][0]); if (s.ld[d] >= 3) { const room = (b) => { let n = -s.ld[b]; for (let r = 0; r < lay.rows; r++) n += lay.tiers - s.cols[b * lay.rows + r].length; return n; }; let bb = -1, bd = 1e9; for (let b = 0; b < lay.bays; b++) { const x = this.bayX(s, b); if (b === d || !inQ(x) || !free(x) || room(b) < 2) continue; const q = Math.abs(x - c.x); if (q < bd) { bd = q; bb = b; } } if (bb >= 0) { const m = Math.min(room(bb), Math.floor(s.ld[d] / 2)); s.ld[d] -= m; s.ld[bb] += m; return bb; } }
    }
    return best;
  }
  pickSlot(s, b, load) { // indirme: en yüksek kolon; yükleme: en alçak
    const { rows, tiers } = LAY[s.cls]; let best = -1, bs = -1e9;
    for (let r = 0; r < rows; r++) { const col = s.cols[b * rows + r]; if (load) { if (col.length >= tiers || col._l) continue; const sc = -col.length * 10 - r; if (sc > bs) { bs = sc; best = r; } } else { if (!col.length || !col[col.length - 1].out) continue; const sc = col.length * 10 + r * .2; if (sc > bs) { bs = sc; best = r; } } }
    return best;
  }
  go(c, z, y, f, st) { c.a = [c.tz, c.hy]; c.b = [z, y]; c.tm = 0; c.dur = Math.max(.12, f * this.craneCycle(c)); c.st = st; }
  // Kaldır, yürü, indir: yay gibi akan hareket
  pose(m, k, clear) { const [z0, y0] = m.a, [z1, y1] = m.b, top = Math.max(clear, y0, y1); m.tz = z0 + (z1 - z0) * ease((k - .12) / .74); const up = ease(k / .42), dn = ease((k - .6) / .4); m.hy = k < .5 ? y0 + (top - y0) * up * (Math.abs(z1 - z0) > 2 ? 1 : 0) + (Math.abs(z1 - z0) > 2 ? 0 : (y1 - y0) * ease(k)) : Math.abs(z1 - z0) > 2 ? top + (y1 - top) * dn : y0 + (y1 - y0) * ease(k); }
  stepCrane(c, dt) {
    if (c.ready > 0) { c.ready -= dt; if (c.ready <= 0) { this.emit('craneReady', c); this.assign(); } return; }
    if (c.dmg > 0) { const w = this.maxLevel('workshop'); c.dmg -= dt * (1 + w * .5); if (c.dmg <= 0) { c.dmg = 0; this.emit('repaired', c); this.assign(); } return; }
    // raylı yürüyüş
    if (c.goal !== c.x && !c.manual) this.gantry(c, dt);
    if (this.secured || this.weather.storm > .75) { if (c.st === 'idle' || c.st === 'toTruckHover' || c.st === 'waitTruck' || c.st === 'toBox') { if (c.st !== 'toBox') return; } }
    if (c.manual) return;
    if (c.want !== c.ship && !c.box && ['idle', 'waitTruck'].includes(c.st) && !(c.st === 'waitTruck' && c.wait.some((t) => t.box))) { c.ship = c.want || null; c.bay = -1; c.st = 'idle'; }
    const s = c.ship, clear = Math.max(QUAY_Y + PORTAL, s ? this.slotTop(s, LAY[s.cls].tiers - 1) + 3.4 : 0);
    if (!s && c.st !== 'idle') { c.st = 'idle'; c.tr = null; if (c.box) { this.yardDirect(c.box); c.box = null; } return; }
    if (c.st === 'idle') {
      if (!s) { c.hy += (QUAY_Y + 18 - c.hy) * Math.min(1, dt); return; }
      if (c.bay < 0 || !(s.un[c.bay] > 0)) { c.bay = this.pickBay(c); if (c.bay < 0) { if (!c.push) c.goal = c.x; c.tw = (c.tw || 0) + dt; if (c.tw > 1.5) { c.tw = 0; this.assign(); } return; } c.push = 0; c.sec = 0; c.goal = Math.round(this.bayX(s, c.bay) * 10) / 10; }
      if (Math.abs(c.goal - c.x) > .3) return;
      if (s.un[c.bay] > 0) { const r = this.pickSlot(s, c.bay, false); if (r < 0) { s.un[c.bay] = 0; return; } c.mode = 'un'; c.slot = r; if (!this.dispatchable(s)) { c.block = 'yard'; } this.go(c, this.slotZ(s, r), this.slotTop(s, s.cols[c.bay * LAY[s.cls].rows + r].length - 1), .36, 'toBox'); }
      else { c.mode = 'ld'; this.go(c, this.laneFor(c), QUAY_Y + 11, .28, 'toTruckHover'); }
      return;
    }
    c.tm += dt; const k = c.tm / c.dur;
    switch (c.st) {
      case 'toBox': { const col = s.cols[c.bay * LAY[s.cls].rows + c.slot]; if (!col?.length || !col[col.length - 1].out) { c.st = 'idle'; break; } c.b[1] = this.slotTop(s, col.length - 1); this.pose(c, Math.min(1, k), clear); if (k >= 1.08) { c.box = col.pop(); c.box.out = false; s.un[c.bay]--; s.unLeft--; this.emit('pick', { c, s, bay: c.bay, row: c.slot }); this.go(c, this.laneFor(c), QUAY_Y + 11, .34, 'toTruckHover'); } break; }
      case 'toTruckHover': this.pose(c, Math.min(1, k), c.box || c.tz > 0 ? clear : QUAY_Y + 11); if (k >= 1) { c.st = 'waitTruck'; c.tm = 0; } break;
      case 'waitTruck': {
        const t = this.readyTruck(c); c.idleT = (c.idleT || 0) + dt;
        if (!t) { if (c.mode === 'ld' && !(s.ld[c.bay] > 0)) c.st = 'idle'; break; }
        c.idleT = 0; c.tr = t; this.go(c, t.z, QUAY_Y + TRUCK_TOP, .17, 'toTruck'); break;
      }
      case 'toTruck': c.b[0] = c.tr.z; this.pose(c, Math.min(1, k), QUAY_Y + 11); if (k >= 1.15) { const t = c.tr; c.tr = null; if (c.mode === 'un') { t.box = c.box; c.box = null; this.emit('land', { c, t }); this.earn(c, s, t.box); this.release(c, t); c.st = 'idle'; } else { c.box = t.box; t.box = null; this.release(c, t); const r = this.pickSlot(s, c.bay, true); c.slot = r; if (r < 0) { s.ld[c.bay] = 0; } const col = s.cols[c.bay * LAY[s.cls].rows + Math.max(0, r)]; col._l = 1; this.go(c, this.slotZ(s, r), this.slotTop(s, col.length), .4, 'toSlot'); } } break;
      case 'toSlot': { const col = s.cols[c.bay * LAY[s.cls].rows + c.slot]; c.b[1] = this.slotTop(s, col.length); this.pose(c, Math.min(1, k), clear); if (k >= 1.06) { const b = c.box; c.box = null; b.ship = 0; col._l = 0; col.push(b); s.ld[c.bay]--; s.ldLeft--; this.emit('stow', { c, s, bay: c.bay, row: c.slot }); this.earn(c, s, b); c.st = 'idle'; } break; }
    }
  }
  laneFor(c) { const t = c.wait.find((t) => (c.mode === 'ld') === !!t.box); return t ? t.z : c.mode === 'ld' ? -22 : -13; }
  readyTruck(c) { for (const t of c.wait) if (t.at && Math.abs(t.x - c.x) < 1 && (c.mode === 'un' ? !t.box : t.box && t.job?.ship === c.ship)) return t; return null; }
  release(c, t) { c.wait.splice(c.wait.indexOf(t), 1); t.at = null; this.nextStep(t); }
  earn(c, s, b, mul = 1) { const v = Math.round(this.boxFee(s, b.type) * mul); s.earned += v; this.stat.boxes++; this.xp++; c.moved++; this.pay(v, c.x, QUAY_Y + 12, -14, 'box'); while (this.xp >= R.xpFor(this.level)) { this.level++; this.emit('level', this.level); } }
  gantry(c, dt) {
    const L = this.cranes, i = L.indexOf(c), dir = Math.sign(c.goal - c.x), st = Math.min(Math.abs(c.goal - c.x), 14 * dt), n = L[i + dir];
    if (n && Math.abs(n.x - (c.x + dir * st)) < GAP) { // komşu boştaysa kenara iter, çalışıyorsa bekler
      const [a, b] = this.quay, free = n.st === 'idle' && !n.box && (!n.ship || n.bay < 0) && !n.manual;
      if (free) { n.goal = Math.max(a + 10, Math.min(b - 10, c.goal + dir * GAP)); n.push = 1; }
      c.sec += dt; if (c.sec > 4) { c.sec = 0; if (c.push || c.bay < 0) { c.goal = c.x; c.push = 0; } else { c.ban = c.bay; c.banT = this.t + 12; c.bay = -1; if (c.st === 'idle') c.goal = c.x; } }
      if (Math.abs(n.x - (c.x + dir * st)) < GAP - .01) return;
    }
    c.x += dir * st; if (Math.abs(c.goal - c.x) < .02) { c.x = c.goal; c.push = 0; }
  }

  // ───────── elle vinç (kabin): çizim tarafı hareketi sürer, kurallar burada
  takeCrane(id) { const c = this.cranes.find((x) => x.id === id); if (!c || c.dmg > 0 || c.ready > 0) return null; if (c.box || !['idle', 'waitTruck', 'toTruckHover', 'toBox'].includes(c.st)) { /* taşıdığı kutuyla devral */ } c.manual = true; if (c.st === 'toBox' || c.st === 'toTruckHover' || (c.st === 'waitTruck')) c.st = 'idle'; if (c.st === 'toTruck') c.st = 'idle'; c.tr = null; this.combo = 0; return c; }
  leaveCrane(c) { c.manual = false; if (c.box) { if (c.mode === 'un') this.go(c, this.laneFor(c), QUAY_Y + 11, .34, 'toTruckHover'); else if (c.ship) { const r = this.pickSlot(c.ship, c.bay, true); c.slot = Math.max(0, r); this.go(c, this.slotZ(c.ship, c.slot), this.slotTop(c.ship, 0), .4, 'toSlot'); } } else c.st = 'idle'; }
  manualTask(c) { // sıradaki iş: {kind, x,y,z, bay,row, truck}
    const s = c.ship || c.want; if (!s || s.st !== 'berth') { c.ship = null; return null; } c.ship = s;
    if (c.box) { if (c.mode === 'un') { const t = this.readyTruck(c); return { kind: 'truck', truck: t, x: c.x, y: QUAY_Y + TRUCK_TOP, z: t ? t.z : -10 }; } let r = c.slot2; const rows = LAY[s.cls].rows; if (r == null || s.cols[c.bay * rows + r].length >= LAY[s.cls].tiers) r = c.slot2 = this.pickSlot(s, c.bay, true); return { kind: 'slot', bay: c.bay, row: r, x: c.x, y: this.slotTop(s, s.cols[c.bay * rows + r].length), z: this.slotZ(s, r) }; }
    if (c.bay < 0 || !(s.un[c.bay] + s.ld[c.bay] > 0)) { c.bay = this.pickBay(c); if (c.bay < 0) return null; }
    const x = Math.round(this.bayX(s, c.bay) * 10) / 10; c.goal = x;
    if (s.un[c.bay] > 0) { c.mode = 'un'; const r = this.pickSlot(s, c.bay, false); if (r < 0) return null; return { kind: 'box', bay: c.bay, row: r, x, y: this.slotTop(s, s.cols[c.bay * LAY[s.cls].rows + r].length - 1), z: this.slotZ(s, r) }; }
    c.mode = 'ld'; const t = this.readyTruck(c); return { kind: 'lift', truck: t, x, y: QUAY_Y + TRUCK_TOP, z: t ? t.z : -22 };
  }
  manualDo(c, task, q) { // q: isabet 0..1
    const s = c.ship, rows = LAY[s.cls].rows;
    if (task.kind === 'box') { const col = s.cols[task.bay * rows + task.row]; if (!col.length || !col[col.length - 1].out) return; c.box = col.pop(); c.box.out = false; s.un[task.bay]--; s.unLeft--; this.emit('pick', { c, s, bay: task.bay, row: task.row }); return; }
    if (task.kind === 'lift') { const t = task.truck; c.box = t.box; t.box = null; c.slot2 = null; this.release(c, t); this.emit('lift', { c }); return; }
    const perfect = q > .72; this.combo = perfect ? this.combo + 1 : 0; this.stat.streak = Math.max(this.stat.streak, this.combo); this.stat.manual++; const mul = 3 + (perfect ? .5 : 0) + Math.min(10, this.combo) * .3; const b = c.box; c.box = null;
    if (task.kind === 'truck') { task.truck.box = b; this.release(c, task.truck); this.emit('land', { c, t: task.truck, manual: true }); }
    else { b.ship = 0; s.cols[task.bay * rows + task.row].push(b); s.ld[task.bay]--; s.ldLeft--; c.slot2 = null; this.emit('stow', { c, s, bay: task.bay, row: task.row, manual: true }); }
    this.earn(c, s, b, mul); this.emit('manual', { perfect, combo: this.combo, mul, q });
  }

  // ───────── kamyon ağı
  path(c0, k0, c1, k1) {
    const key = nid(c0, k0) * 1000 + nid(c1, k1), hit = this.pathCache.get(key); if (hit !== undefined) return hit;
    const g = this.grid, N = NC * NR, dist = new Float64Array(N).fill(1e9), prev = new Int32Array(N).fill(-1), pd = new Int8Array(N).fill(-1), s = nid(c0, k0), e = nid(c1, k1); dist[s] = 0; const open = [s];
    let ok = s === e; while (open.length) { let bi = 0, bv = 1e9; for (let i = 0; i < open.length; i++) { const n = open[i], c = Math.floor(n / NR) + C0, k = n % NR, f = dist[n] + Math.abs(c - c1) + Math.abs(k - k1); if (f < bv) { bv = f; bi = i; } } const n = open.splice(bi, 1)[0]; if (n === e) { ok = true; break; } const c = Math.floor(n / NR) + C0, k = n % NR; for (let d = 0; d < 4; d++) { const a = c + (d === 0) - (d === 1), b = k + (d === 2) - (d === 3); if (!this.open(g, a, b)) continue; const m = nid(a, b), w = dist[n] + 1 + (pd[n] >= 0 && pd[n] !== d ? .35 : 0) + (b === 0 ? .15 : 0); if (w < dist[m] - 1e-6) { if (dist[m] === 1e9) open.push(m); dist[m] = w; prev[m] = n; pd[m] = d; } } }
    let out = null; if (ok) { out = []; for (let n = e; n >= 0; n = prev[n]) { out.unshift([Math.floor(n / NR) + C0, n % NR]); if (n === s) break; } } if (this.pathCache.size > 4000) this.pathCache.clear(); this.pathCache.set(key, out); return out;
  }
  // Hücre yolunu sağ şeritte akan noktalara çevirir
  lanePts(cells, pre, post) {
    const P = cells.map(([c, k]) => [colX(c), nodeZ(k)]), out = pre ? [...pre] : [];
    for (let i = 0; i < P.length; i++) { let ax = 0, az = 0; if (i) { ax = Math.sign(P[i][0] - P[i - 1][0]); az = Math.sign(P[i][1] - P[i - 1][1]); } let bx = ax, bz = az; if (i < P.length - 1) { bx = Math.sign(P[i + 1][0] - P[i][0]); bz = Math.sign(P[i + 1][1] - P[i][1]); if (!i) { ax = bx; az = bz; } } const ox = ax === bx && az === bz ? -az : -az - bz, oz = ax === bx && az === bz ? ax : ax + bx; if (P.length > 1) out.push([P[i][0] + Math.max(-1, Math.min(1, ox)) * LANE, P[i][1] + Math.max(-1, Math.min(1, oz)) * LANE]); }
    if (post) out.push(...post); return out;
  }
  drive(t, pts, cb) { // köşeleri yuvarla, uzunlukları hesapla
    const p = [[t.x, t.z]]; for (const q of pts) { const l = p[p.length - 1]; if (Math.hypot(q[0] - l[0], q[1] - l[1]) > .6) p.push(q); }
    const r = []; for (let i = 0; i < p.length; i++) { if (!i || i === p.length - 1) { r.push(p[i]); continue; } const a = p[i - 1], b = p[i], c = p[i + 1], la = Math.hypot(a[0] - b[0], a[1] - b[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]), cr = Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) / (la * lc || 1); if (cr < .05) { r.push(b); continue; } const d = Math.min(6.5, la * .48, lc * .48), A = [b[0] + (a[0] - b[0]) / la * d, b[1] + (a[1] - b[1]) / la * d], C = [b[0] + (c[0] - b[0]) / lc * d, b[1] + (c[1] - b[1]) / lc * d]; for (let j = 0; j <= 4; j++) { const u = j / 4, v = 1 - u; r.push([v * v * A[0] + 2 * u * v * b[0] + u * u * C[0], v * v * A[1] + 2 * u * v * b[1] + u * u * C[1]]); } }
    t.p = r; t.i = 0; if (t.dq) t.dq = 0; t.d = 0; t.cb = cb; t.go = true;
  }
  stepTruck(t, dt) {
    if (t.nudge) { const c = t.nudge; if (t.at === c && !c.manual && Math.abs(t.x - c.x) > .5 && Math.abs(t.x - c.goal) <= 57) { const d = c.goal - t.x; t.x += Math.sign(d) * Math.min(Math.abs(d), 9 * dt); t.v = 3; } else if (t.at === c && c.manual && Math.abs(t.x - c.x) > .5) { const d = c.x - t.x; t.x += Math.sign(d) * Math.min(Math.abs(d), 7 * dt); } if (!t.at) t.nudge = null; }
    if (!t.go) { t.v = 0; return; }
    // öndeki araca mesafe
    const hx = Math.cos(t.ry), hz = -Math.sin(t.ry); let lim = t.vm, blk = null;
    if (t.ghost > 0) t.ghost -= dt; else for (const o of this.trucks) { if (o === t || o.hid) continue; const dx = o.x - t.x, dz = o.z - t.z, f = dx * hx + dz * hz; if (f <= 0 || f > 32) continue; const lat = Math.abs(dx * hz - dz * hx); if (lat > 3.1) continue; const same = Math.cos(o.ry - t.ry); if (same < -.4) continue; const need = same > .5 ? 19 : 14; if (same <= .5 && o.id > t.id) continue; const l = f < need ? 0 : (f - need) * 1.5; if (l < lim) { lim = l; blk = o; } }
    t.v += Math.max(-34 * dt, Math.min(16 * dt, lim - t.v)); if (t.v < .15) { const same = blk && t.dest && blk.dest === t.dest, line = same && !blk.box === !t.box; t.stuck = (t.stuck || 0) + dt * (line ? .12 : same ? 4 : 1); if (t.stuck > 5 + (t.id % 5) * .6) { t.ghost = 3; t.stuck = 0; } } else t.stuck = 0;
    let mv = t.v * dt; const P = t.p;
    while (mv > 0 && t.i < P.length - 1) { const a = P[t.i], b = P[t.i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), rem = L - t.d; if (t.i === P.length - 2) { const brake = Math.max(2.2, rem * 1.6); if (t.v > brake) { t.v = brake; mv = Math.min(mv, brake * dt); } } if (mv < rem) { t.d += mv; mv = 0; } else { mv -= rem; t.i++; t.d = 0; if (t.i >= P.length - 1) break; } const q = P[t.i], n = P[t.i + 1], l = Math.hypot(n[0] - q[0], n[1] - q[1]) || 1; t.x = q[0] + (n[0] - q[0]) * t.d / l; t.z = q[1] + (n[1] - q[1]) * t.d / l; }
    if (t.i < P.length - 1) { const a = P[t.i], b = P[t.i + 1]; t.ry += angle(Math.atan2(-(b[1] - a[1]), b[0] - a[0]) - t.ry) * Math.min(1, dt * (3 + t.v * .35)); }
    else { const e = P[P.length - 1]; t.x = e[0]; t.z = e[1]; t.go = false; const f = t.cb; t.cb = null; f && f(); }
  }
  cellOf(t) { const c = Math.max(xCol(this.quay[0] + 1), Math.min(xCol(this.quay[1] - 1), xCol(t.x))); let k = zNode(t.z); if (this.open(this.grid, c, k)) return [c, k]; let b = null, bd = 1e9; for (let i = -4; i <= 4; i++) for (let j = -3; j <= 3; j++) if (this.open(this.grid, c + i, k + j)) { const d = Math.hypot(colX(c + i) - t.x, nodeZ(k + j) - t.z); if (d < bd) { bd = d; b = [c + i, k + j]; } } return b || [c, 0]; }
  route(t, c, k, post, cb) { const [a, b] = t.exit || this.cellOf(t), p = this.path(a, b, c, k); t.exit = null; const pts = p ? this.lanePts(p, null, post) : [[t.x, t.z], ...(post || [])]; this.drive(t, pts, cb); }
  // Yan şeride girip hizmet noktasında durma (saha bloğu, vinç altı, ray): st = sokak ekseni, lane = hizmet şeridi z
  layby(t, x, k, lane, cb, force = 0) {
    const c = Math.max(xCol(this.quay[0] + 1), Math.min(xCol(this.quay[1] - 1), xCol(x))), [a, b] = t.exit || this.cellOf(t); let dir = a < c ? 1 : a > c ? -1 : (Math.cos(t.ry) >= 0 ? 1 : -1);
    if (k === 0 || k === NR - 1) dir = a <= c ? 1 : -1; if (force) dir = force;
    const pre = this.open(this.grid, c - dir, k) ? c - dir : c, p = this.path(a, b, pre, k); t.exit = null; const L = typeof lane === 'function' ? lane(dir) : lane;
    const P = p ? this.lanePts(p) : []; if (p && p.length < 2) P.push([colX(p[0][0]) , nodeZ(p[0][1]) + dir * LANE]);
    while (P.length && dir * (P[P.length - 1][0] - (x - dir * 13)) > 0 && P.length > 1 && Math.abs(P[P.length - 1][1] - nodeZ(k)) < 7) P.pop();
    P.push([x - dir * 13, nodeZ(k) + dir * LANE], [x - dir * 4, L], [x, L]);
    t.exit = [this.open(this.grid, c + dir, k) ? c + dir : c, k]; this.drive(t, P, () => { t.ry = dir > 0 ? 0 : Math.PI; cb(); });
  }
  spawnTruck(kind, x, z) { const t = { id: this.nextId++, kind, x, z, ry: 0, v: 0, vm: kind === 'road' ? 19 : 17, box: null, job: null, at: null, hid: false, col: this.ri(0, 7) }; this.trucks.push(t); return t; }

  // ───────── iş dağıtımı
  freeBlock(type, x, z, ship = 0) { const kind = ['block', 'reefer', 'hazmat'][type]; let best = null, bs = 1e9; for (const b of this.builds) { if (b.kind !== kind || b.ready > 0 || b.n + b.res >= this.capOf(b)) continue; const o = this.centerOf(b); let d = Math.abs(o.x - x) * (ship ? .25 : 1) + Math.abs(o.z - z) * (ship ? .25 : 1) + (b.q.length + b.res) * 30;
      if (ship) { // ihracat kutusu: gemisine yakın ve bloklara yayılmış olsun ki yükleme tek şeride yığılmasın
        const s = this.ships.find((q) => q.id === ship); let n = 0; for (const c of b.cols) for (const q of c) if (q.ship === ship) n++; d += n * 22; if (s && s.bx && s.st !== 'anchor') d += Math.abs(o.x - s.bx) * .6; }
      if (d < bs) { bs = d; best = b; } } return best; }
  findBox(test, x, z, kinds) { let best = null, bs = 1e9; for (const b of this.builds) { if (!b.cols || b.ready > 0 || (kinds && !kinds.includes(b.kind))) continue; let ok = 0; for (const c of b.cols) { for (const q of c) if (!q.h && test(q)) { ok = 1; break; } if (ok) break; } if (!ok) continue; const o = this.centerOf(b), d = Math.abs(o.x - x) + Math.abs(o.z - z) + b.q.length * 30 + this.trucks.reduce((n, t) => n + (t.dest === b && !t.box && t.go), 0) * 34; if (d < bs) { bs = d; best = b; } } return best; }
  hold(b, test) { let k = null, kd = 99; for (const c of b.cols) for (let i = 0; i < c.length; i++) if (!c[i].h && test(c[i]) && c.length - i < kd) { k = c[i]; kd = c.length - i; } if (k) k.h = true; return k; }
  dispatchable(s) { return true; }
  dispatch() {
    const idle = this.trucks.filter((t) => t.kind === 'tractor' && !t.job); if (!idle.length) { return; }
    const nc = (s) => Math.max(1, this.cranes.reduce((n, c) => n + (c.ship === s && c.dmg <= 0 ? 1 : 0), 0)); const jobs = [], lead = 5, leadL = 8, onLd = (s) => this.trucks.reduce((n, t) => n + (t.job?.kind === 'ld' && t.job.ship === s), 0) + this.cranes.reduce((n, c) => n + (c.ship === s && c.mode === 'ld' && c.box ? 1 : 0), 0);
    for (const c of this.cranes) { const s = c.ship; if (!s || c.dmg > 0) continue;
      const un = c.bay < 0 ? 0 : s.un[c.bay] + (c.box && c.mode === 'un' ? 1 : 0);
      if (un > 0) { const p = this.trucks.filter((t) => t.job?.kind === 'un' && t.job.crane === c && !t.box).length; if (p < Math.min(lead, Math.max(un, Math.ceil(s.unLeft / nc(s))))) jobs.push({ w: p * 60 - (s.prio ? 50 : 0), x: c.x, z: -20, make: (t) => { t.job = { kind: 'un', crane: c, ship: s }; this.toCrane(t); return true; } }); }
      if (c.bay >= 0 && un <= 0 ? s.ld[c.bay] > 0 : s.ldLeft > 0 && s.unLeft <= 4 * this.cranes.filter((q) => q.ship === s).length) { const p = this.trucks.filter((t) => t.job?.kind === 'ld' && t.job.crane === c).length; if (onLd(s) < s.ldLeft && p < (un > 0 || c.bay < 0 ? Math.min(2, s.ldLeft) : Math.min(leadL, Math.max(s.ld[c.bay], Math.ceil(s.ldLeft / nc(s)))))) { const b = this.findBox((q) => q.ship === s.id, c.x, -20); if (b) jobs.push({ w: p * 60 - 15 - (s.prio ? 50 : 0), x: this.centerOf(b).x, z: this.centerOf(b).z, make: (t) => { const q = this.hold(b, (q) => q.ship === s.id); if (!q) return false; t.job = { kind: 'ld', crane: c, ship: s, from: b, want: q }; this.toBlock(t, b, q); return true; } }); } }
    }
    for (const tr of this.trains) if (tr.st === 'dock') { const n = tr.w.filter((w) => !w.box && !w.r).length; const p = this.trucks.filter((t) => t.job?.kind === 'rail').length; if (n > 0 && p < 2 + this.rail) { const im = (q) => !q.ship && this.t - q.at > 6, b = this.findBox(im, tr.x + 60, -180); if (b) jobs.push({ w: 45 + p * 40, x: this.centerOf(b).x, z: this.centerOf(b).z, make: (t) => { const q = this.hold(b, im); if (!q) return false; const w = tr.w.find((w) => !w.box && !w.r); w.r = 1; t.job = { kind: 'rail', from: b, want: q, train: tr, w }; this.toBlock(t, b, q); return true; } }); } }
    for (const f of this.builds) if (f.kind === 'cfs' && f.ready <= 0) { const p = this.trucks.filter((t) => t.job?.kind === 'cfs' && t.job.to === f).length; if (p < 2 && f.store + p < R.BUILD.cfs.cap[f.level - 1]) { const o = this.centerOf(f), im = (q) => !q.ship && q.type === 0 && this.t - q.at > 6, b = this.findBox(im, o.x, o.z, ['block']); if (b) jobs.push({ w: 90 + p * 50, x: this.centerOf(b).x, z: this.centerOf(b).z, make: (t) => { const q = this.hold(b, im); if (!q) return false; t.job = { kind: 'cfs', from: b, want: q, to: f }; this.toBlock(t, b, q); return true; } }); } }
    for (const j of jobs.sort((a, b) => a.w - b.w)) { let bt = null, bd = 1e9; for (const t of idle) if (!t.job) { const d = Math.abs(t.x - j.x) + Math.abs(t.z - j.z); if (d < bd) { bd = d; bt = t; } } if (!bt) break; bt.hid = false; if (!j.make(bt)) bt.job = null; }
  }
  toCrane(t) { const c = t.job.crane, ld = !!t.box; t.dest = c; this.layby(t, c.goal, 0, (d) => (ld ? -22 : d > 0 ? -10 : -16), () => { t.at = c; t.nudge = c; c.wait.push(t); }, ld ? 1 : 0); }
  craneHere(t) { // beklerken iş geçerliliğini yitirdiyse yönlendir
    const c = t.at, j = t.job; if (!j) return; if (c.tr !== t && Math.abs(t.x - c.goal) > 56) { this.drop(c, t); this.toCrane(t); return; }   // vinç uzağa yürüdü: arkasından git
    const s = j.ship; const need = j.kind === 'un' ? c.ship === s && (s.un.some((u) => u > 0) || (c.box && c.mode === 'un')) && c.mode !== 'x' : c.ship === s;
    if (j.kind === 'un' && !t.box && c.ship === s && s.unLeft <= 0 && !(c.box && c.mode === 'un') && c.st !== 'toTruck') { this.drop(c, t); t.job = null; return; }
    if (!need && c.tr !== t) { const o = this.cranes.filter((k) => k.ship === s && (j.kind === 'un' ? k.bay >= 0 && s.un[k.bay] > 0 : k.bay >= 0 && s.ld[k.bay] > 0)).sort((a, b) => a.wait.length - b.wait.length)[0]; if (o) { this.drop(c, t); j.crane = o; this.toCrane(t); } else if (j.kind === 'un') { this.drop(c, t); t.job = null; } else if (s.st !== 'berth') { this.drop(c, t); t.box.ship = 0; t.box.at = this.t; t.job = { kind: 'back' }; this.nextStep(t); } }
    else if (j.kind === 'ld' && c.ship === s && (c.bay < 0 || (!(s.un[c.bay] > 0) && !(s.ld[c.bay] > 0))) && c.tr !== t && !c.box) { const o = this.cranes.find((k) => k !== c && k.ship === s && k.bay >= 0 && s.ld[k.bay] > 0); if (o) { this.drop(c, t); j.crane = o; this.toCrane(t); } }
  }
  drop(c, t) { const i = c.wait.indexOf(t); if (i >= 0) c.wait.splice(i, 1); t.at = null; t.nudge = null; }
  laneOf(b) { const o = this.centerOf(b), s = b.rot === 180 ? -1 : 1; return { z: o.z + s * BLOCK_LANE_Z, k: b.rot === 180 ? b.r + 3 : b.r }; }
  slotWorld(b, bay, row, tier, out) { blockSlot(b.kind, bay, row, tier, out); const o = this.centerOf(b), s = b.rot === 180 ? -1 : 1; out.x = o.x + s * out.x; out.z = o.z + s * out.z; out.y += QUAY_Y; return out; }
  toBlock(t, b, want) { // want: alınacak kutu; yoksa bırakma
    const s = BLOCKS[b.kind]; let bay; if (want) { bay = 0; b.cols.forEach((c, i) => { if (c.includes(want)) bay = Math.floor(i / s.rows); }); } else bay = this.bestBay(b);
    const w = this.slotWorld(b, bay, 0, 0, V).x, ln = this.laneOf(b); t.job.block = b; t.dest = b; this.layby(t, w, ln.k, ln.z, () => { t.at = b; b.q.push(t); });
  }
  bestBay(b) { const s = BLOCKS[b.kind]; let best = 0, bn = 1e9; for (let i = 0; i < s.bays; i++) { let n = 0; for (let r = 0; r < s.rows; r++) n += b.cols[i * s.rows + r].length; n += this.ri(0, 5); if (n < bn) { bn = n; best = i; } } return best; }
  // Kamyon bir adımı bitirince sırada ne var
  nextStep(t) {
    const j = t.job; if (!j) return;
    if (t.box) {
      if (j.kind === 'un' || j.kind === 'back' || j.kind === 'imp') { const b = this.freeBlock(t.box.type, t.x, t.z, t.box.ship) || (t.box.type ? this.freeBlock(0, t.x, t.z) : null); if (!b) { j.stall = 1; return; } j.stall = 0; if (!t.box.ship) t.box.at = this.t; b.res++; j.to = b; this.toBlock(t, b, null); }
      else if (j.kind === 'ld') { if (j.ship.st !== 'berth') { t.box.ship = 0; t.box.at = this.t; t.job = { kind: 'back' }; this.nextStep(t); return; } if (j.crane.ship !== j.ship) { const o = this.cranes.find((k) => k.ship === j.ship); if (o) j.crane = o; } this.toCrane(t); }
      else if (j.kind === 'rail') { if (j.train.st !== 'dock') { j.w.r = 0; t.job = { kind: 'back' }; this.nextStep(t); return; } this.layby(t, j.train.x + j.w.dx, NR - 1, RAIL_LANE_Z, () => { t.at = 'rail'; this.railQ.push(t); }); }
      else if (j.kind === 'cfs') { const f = j.to, d = this.doorCells(f).filter(([c, k]) => this.open(this.grid, c, k)).sort((a, b) => Math.abs(colX(a[0]) - t.x) + Math.abs(nodeZ(a[1]) - t.z) - Math.abs(colX(b[0]) - t.x) - Math.abs(nodeZ(b[1]) - t.z))[0]; if (!d) { t.job = { kind: 'back' }; this.nextStep(t); return; } this.route(t, d[0], d[1], null, () => { t.at = 'cfs'; t.tm = 2.2; }); }
      else if (j.kind === 'out') this.leaveGate(t);
    } else if (t.kind === 'road') { // boşaldıysa ithal yük ara, yoksa çık
      const im = (q) => !q.ship && this.t - q.at > 8, b = this.findBox(im, t.x, t.z); if (b) { const q = this.hold(b, im); t.job = { kind: 'out', from: b, want: q }; this.toBlock(t, b, q); } else this.leaveGate(t);
    } else t.job = null;
  }

  // ───────── saha vinci (RTG)
  stepBlock(b, dt) {
    if (b.ready > 0) return; const o = this.centerOf(b), sg = b.rot === 180 ? -1 : 1, S = BLOCKS[b.kind], pw = this._pw < 1 && (R.BUILD[b.kind].power[b.level - 1] || 0) ? .55 : 1, T = R.BUILD[b.kind].cycle[b.level - 1] / pw, top = QUAY_Y + (S.tiers[b.level - 1] + 1.25) * TIER + 1, ln = this.laneOf(b).z;
    const go = (x, z, y, f, st) => { b.a = [b.tz, b.hy]; b.gx0 = b.gx; b.gx1 = x; b.b = [z, y]; b.tm = 0; b.dur = f * T; b.st = st; };
    b.tm += dt; const k = b.tm / b.dur, mv = () => { b.gx = b.gx0 + (b.gx1 - b.gx0) * ease(k * 1.25); this.pose(b, Math.min(1, k), top); };
    switch (b.st) {
      case 'idle': { const t = b.q[0]; if (!t) { b.hy += (top - b.hy) * Math.min(1, dt * 1.2); return; } b.tr = t;
        if (t.box) go(t.x, t.z, QUAY_Y + TRUCK_TOP, .34, 'fetch');
        else { let q = t.job?.want, pos = null; b.cols.forEach((c, i) => { const j = c.indexOf(q); if (j >= 0) pos = [i, j]; }); if (!pos) { b.q.shift(); t.at = null; t.job.want = null; this.nextStep(t); return; } const c = b.cols[pos[0]], dig = c.length - 1 - pos[1]; if (dig) { const u = c[c.length - 1]; c[c.length - 1] = q; c[pos[1]] = u; this.emit('reslot', { b, i: pos[0] }); } b.pos = pos[0]; const w = this.slotWorld(b, Math.floor(pos[0] / S.rows), pos[0] % S.rows, c.length - 1, V); go(w.x, w.z, w.y + BOX.h / 2, .4 + dig * .25, 'dig'); }
        return; }
      case 'fetch': b.gx1 = b.tr.x; mv(); if (k >= 1.1) { const t = b.tr; b.box = t.box; t.box = null; b.q.shift(); t.at = null; const i = this.pickCol(b, b.box, t.x); b.pos = i; const w = this.slotWorld(b, Math.floor(i / S.rows), i % S.rows, b.cols[i].length, V); go(w.x, w.z, w.y + BOX.h / 2, .52, 'put'); if (t.kind === 'road') { const im = (q) => !q.ship && this.t - q.at > 6, q = this.hold(b, im); if (q) { t.job = { kind: 'out', from: b, want: q }; t.at = b; b.q.unshift(t); return; } } this.nextStep(t); } return;
      case 'put': mv(); if (k >= 1.06) { const x = b.box; b.box = null; b.cols[b.pos].push(x); b.n++; b.res = Math.max(0, b.res - 1); b.st = 'idle'; this.emit('stack', { b, i: b.pos }); } return;
      case 'dig': mv(); if (k >= 1.08) { const c = b.cols[b.pos], x = c.pop(); b.n--; x.h = false; b.box = x; this.emit('unstack', { b, i: b.pos }); go(b.tr.x, ln, QUAY_Y + TRUCK_TOP, .5, 'give'); b.b[0] = b.tr.z; } return;
      case 'give': b.gx1 = b.tr.x; mv(); if (k >= 1.06) { const t = b.tr; t.box = b.box; b.box = null; b.q.shift(); t.at = null; b.st = 'idle'; if (t.kind === 'road') this.pay(Math.round(10 * R.FEE[t.box.type] / 90 * (1 + this.level * .12)), t.x, QUAY_Y + 7, t.z, 'gate'); this.nextStep(t); } return;
    }
  }
  pickCol(b, box, x) { const S = BLOCKS[b.kind], T = S.tiers[b.level - 1]; let best = -1, bs = -1e9; b.cols.forEach((c, i) => { if (c.length >= T) return; const bx = this.slotWorld(b, Math.floor(i / S.rows), 0, 0, V).x, u = c[c.length - 1], pure = !u ? 6 : (u.ship || 0) === (box.ship || 0) ? 10 : -14; const sc = pure - Math.abs(bx - x) * .3 - c.length * 1.5 - (i % S.rows) * .3; if (sc > bs) { bs = sc; best = i; } }); return best < 0 ? 0 : best; }

  // ───────── kapı, tren, depo
  // Şerit i batıdan doğuya; ilk yarısı giriş (güneye), kalanı çıkış
  gateX(out, k) { const n = 1 + this.gate, ni = Math.ceil(n / 2), i = out ? ni + (k % (n - ni)) : k % ni; return GATE.x + (i - (n - 1) / 2) * GP; }
  leaveGate(t) { t.dest = null; t.job = { kind: 'exit' }; const e = t.id % 2 ? 1 : -1, x = this.gateX(true, t.id); this.route(t, -5, NR - 1, [[x, NROAD_Z - 9], [x, HIGHWAY_Z + 10], [x + e * 10, HIGHWAY_Z + e * HWL], [e * 620, HIGHWAY_Z + e * HWL]], () => { t.dead = true; }); }
  stepGate(dt) {
    const G = R.GATE_LV, i = this.gate - 1, n = this.trucks.reduce((a, t) => a + (t.kind === 'road' && t.job?.kind !== 'exit'), 0); this.gateT -= dt; if (this.gateT > 0 || n >= G.trucks[i]) return;
    let im = 0; for (const b of this.builds) if (b.cols) for (const c of b.cols) for (const q of c) if (!q.ship && !q.h && this.t - q.at > 6) im++;
    // yanaşmış gemilerin yükü önce gelsin
    let ei = -1, ev = 1e9; this.exports.forEach((e, k) => { const s = this.ships.find((q) => q.id === e.ship); if (!s) return; const v = (s.st === 'berth' ? 0 : s.st === 'in' ? 100 : s.st === 'wait' ? 200 : 300) + (s.due - s.t) * .1; if (v < ev) { ev = v; ei = k; } });
    const out = this.trucks.reduce((a, t) => a + (t.kind === 'road' && !t.box), 0); let box = null;
    if (ei >= 0 && this.yardUse(['block', 'reefer', 'hazmat'][this.exports[ei].type]).reduce((a, b) => b - a) > 0) { const e = this.exports.splice(ei, 1)[0]; box = this.mkBox(e.type, e.line, { ship: e.ship, at: this.t }); }
    else if (im <= out) { this.gateT = .6; return; }
    this.gateT = G.every[i]; const w = this.rnd() < .5 ? -1 : 1, t = this.spawnTruck('road', w * 620, HIGHWAY_Z - w * HWL); t.ry = w < 0 ? 0 : Math.PI; t.box = box; t.job = { kind: box ? 'imp' : 'in' };
    const x = this.gateX(false, (this.gl = (this.gl || 0) + 1)); t.gx = x; this.drive(t, [[x + w * 9, HIGHWAY_Z - w * HWL], [x, HIGHWAY_Z + 12], [x, GATE.z - 3]], () => { t.tm = 1.6 - this.gate * .2; t.at = 'gate'; });
  }
  stepRail(dt) {
    if (!this.rail) return; const G = R.RAIL_LV, i = this.rail - 1; this.trainT -= dt; this.railQ ??= [];
    if (this.trainT <= 0 && this.trains.length < (this.rail >= 3 ? 2 : 1)) { const tk = this.trains.some((t) => t.track === 0) ? 1 : 0, n = G.wagons[i]; const T = { id: this.nextId++, track: tk, st: 'in', x: 1600, v: 40, t: 0, w: Array.from({ length: n }, (_, j) => ({ dx: j * 15 + 9, box: null, r: 0 })) }; this.trains.push(T); this.trainT = G.every[i]; this.emit('train', T); }
    for (const T of this.trains) { T.t += dt; if (T.st === 'in') { const D = T.x - (RAIL_X0 + 6); T.v = Math.min(40, 2 + D * .16); T.x -= T.v * dt; if (D < .5) { T.x = RAIL_X0 + 6; T.st = 'dock'; T.t = 0; T.v = 0; this.emit('trainDock', T); } } else if (T.st === 'dock') { const full = T.w.every((w) => w.box); if ((full || T.t > 75) && !T.w.some((w) => w.r && !w.box)) { T.st = 'out'; this.emit('trainOut', T); this.stat.trainsOut++; } } else { T.v = Math.min(38, T.v + 3 * dt); T.x += T.v * dt; if (T.x > 1650) T.st = 'gone'; } }
    this.trains = this.trains.filter((t) => t.st !== 'gone');
    const c = (this.railCrane ??= { x: 40, tz: RAIL_LANE_Z, hy: QUAY_Y + 9, box: null, st: 'idle', tm: 0, dur: 1, a: [0, 0], b: [0, 0] }), T0 = G.cycle[i], go = (z, y, f, st) => { c.a = [c.tz, c.hy]; c.b = [z, y]; c.tm = 0; c.dur = f * T0; c.st = st; }; c.tm += dt; const k = c.tm / c.dur;
    if (c.st === 'idle') { const t = this.railQ[0]; if (!t) return; const d = t.x - c.x; if (Math.abs(d) > .4) { c.x += Math.sign(d) * Math.min(Math.abs(d), 16 * dt); return; } c.tr = t; go(t.z, QUAY_Y + TRUCK_TOP, .3, 'pick'); }
    else if (c.st === 'pick') { this.pose(c, Math.min(1, k), QUAY_Y + 9); if (k >= 1.1) { const t = c.tr; c.box = t.box; t.box = null; c.w = t.job.w; c.T = t.job.train; this.railQ.shift(); t.at = null; t.exit = this.cellOf(t); t.job = null; go(RAIL_TRACKS[c.T.track], QUAY_Y + 1.5 + BOX.h, .5, 'put'); } }
    else if (c.st === 'put') { this.pose(c, Math.min(1, k), QUAY_Y + 9); if (k >= 1.06) { c.w.box = c.box; c.box = null; c.st = 'idle'; this.pay(Math.round(26 * (1 + this.level * .12)), c.x, QUAY_Y + 8, RAIL_TRACKS[0], 'rail'); } }
  }
  stepCfs(b, dt) { if (b.ready > 0 || !b.store) return; b.work += dt; if (b.work >= R.BUILD.cfs.rate[b.level - 1]) { b.work = 0; b.store--; this.stat.cfs++; const o = this.centerOf(b); this.pay(Math.round(95 * (1 + this.level * .15)), o.x, QUAY_Y + 14, o.z, 'cfs'); } }

  // ───────── hava
  stepWeather(dt) {
    const w = this.weather; w.next -= dt; w.t += dt; const tgt = { wind: .18 + .1 * Math.sin(this.t * .013), rain: 0, fog: 0, storm: 0 };
    if (w.kind === 'clear') { if (w.next <= 0) { const r = this.rnd(); if (this.level < 3 || r < .3) { w.kind = 'rain'; w.next = 60; } else if (r < .58) { w.kind = 'fog'; w.next = 70; } else { w.kind = 'warn'; w.next = 32; this.secured = false; } w.t = 0; this.emit('weather', w.kind); } }
    else if (w.kind === 'rain') { tgt.rain = .7; tgt.wind = .4; } else if (w.kind === 'fog') tgt.fog = .85; else if (w.kind === 'warn') { tgt.wind = .55; tgt.rain = .3; tgt.storm = .3; } else if (w.kind === 'storm') { tgt.wind = 1; tgt.rain = 1; tgt.storm = 1; }
    if (w.kind === 'warn' && w.next <= 0) { w.kind = 'storm'; w.next = 34; w.t = 0; this.stormHit(); this.emit('weather', 'storm'); }
    else if (w.kind !== 'clear' && w.next <= 0) { if (w.kind === 'storm') { if (!this.stormBad) this.stat.storms++; this.secured = false; this.emit('weather', 'after'); } w.kind = 'clear'; w.next = 170 + this.rnd() * 220; }
    for (const k in tgt) w[k] += (tgt[k] - w[k]) * Math.min(1, dt * (k === 'storm' ? .5 : .28));
  }
  secure() { if (this.weather.kind === 'warn' || this.weather.kind === 'storm') { this.secured = true; this.emit('secured'); } }
  stormHit() { this.stormBad = 0; if (this.secured) { this.emit('stormSafe'); return; } for (const c of this.cranes) if (this.rnd() < .45 && !this.stormBad) { this.breakCrane(c); } if (!this.stormBad) { const c = this.cranes[this.ri(0, this.cranes.length - 1)]; this.breakCrane(c); } this.secured = true; }
  breakCrane(c) { this.stormBad++; const v = -Math.round(Math.min((900 + 700 * c.level) * (1 + this.level * .2), Math.max(0, this.money) * .4)); c.dmg = 55; if (c.manual) c.manual = false; this.pay(v, c.x, 40, -14, 'storm'); this.emit('broken', c); for (const t of [...c.wait]) if (!t.box) { this.drop(c, t); t.job = null; } if (c.box && c.ship) { if (c.mode === 'un') { this.yardDirect(c.box); } else { c.ship.ldLeft--; c.ship.ld[c.bay]--; const col = c.ship.cols[c.bay * LAY[c.ship.cls].rows + (c.slot || 0)]; col._l = 0; } c.box = null; } c.st = 'idle'; c.ship = null; c.bay = -1; c.tr = null; this.assign(); }
  yardDirect(x) { x.ship ||= 0; x.at = this.t; const b = this.freeBlock(x.type, 0, 0); if (b) { const i = this.pickCol(b, x, this.centerOf(b).x); b.cols[i].push(x); b.n++; this.emit('stack', { b, i }); } }

  // ───────── hat takvimi ve garaj
  stepLines(dt) {
    const wait = this.ships.filter((s) => ['arrive', 'anchor', 'wait'].includes(s.st)).length, act = this.ships.filter((s) => !['out', 'gone'].includes(s.st)).length;
    let first = null; for (const l of this.lines) if (l.on) { l.next -= dt; if (!first || l.next < first.next) first = l; }
    if (act === 0 && first && first.next > 5) first.next = 5;
    if (wait >= (this.level < 2 ? 1 : this.level < 4 ? 2 : this.level < 7 ? 3 : 4) || act >= 2 + Math.ceil(this.cranes.length * 1.1)) return;
    this.lines.forEach((l, i) => { if (l.on && l.next <= 0) { const k = R.CONTRACTS.findIndex((c) => c.line === i), con = R.CONTRACTS[k]; if (this.spawnShip(k, this.level >= 4 && this.rnd() < .09)) l.next = con.every * (.8 + this.rnd() * .4) * (1 - this.stars(l) * .07) * (this.level === 1 ? .8 : 1); else l.next = 8; } });
  }
  stepGarage() {
    const cap = this.truckCap, T = this.trucks.filter((t) => t.kind === 'tractor'); if (T.length < cap) { const g = this.garages(); const o = g[T.length % g.length], c = this.centerOf(o), d = this.doorCells(o).find(([a, k]) => this.open(this.grid, a, k)); const t = this.spawnTruck('tractor', d ? colX(d[0]) : c.x, d ? nodeZ(d[1]) : c.z); t.home = o.id; t.hid = true; }
    for (const t of T) { t.vm = 20 + this.maxLevel('garage') * 1.2; if (t.job) { t.rest = 0; if (t.job.stall) { t.job.stall += .25; this.nextStep(t); } continue; } if (t.hid || t.home0) continue; t.rest = (t.rest || 0) + .25; if (t.rest > 1.2 && !t.go) { const g = this.garages(); const o = g.sort((a, b) => Math.abs(this.centerOf(a).x - t.x) - Math.abs(this.centerOf(b).x - t.x))[0], d = this.doorCells(o).filter(([a, k]) => this.open(this.grid, a, k))[0]; if (d) { t.home0 = 1; this.route(t, d[0], d[1], null, () => { t.hid = true; }); } } }
    for (const t of T) if (t.job) t.home0 = 0;
  }
  garages() { return this.builds.filter((b) => b.kind === 'garage'); }

  // ───────── ana adım
  step(dt) {
    this.t += dt; this.clock += dt; const p = this.power(); this._pw = p.need > p.have ? .5 : 1; this.railQ ??= [];
    this.stepWeather(dt); this.stepLines(dt); this.stepGate(dt); this.stepRail(dt);
    for (const s of this.ships) this.stepShip(s, dt); if (this.ships.some((s) => s.st === 'gone')) { for (const s of this.ships) if (s.st === 'gone') this.emit('gone', s); this.ships = this.ships.filter((s) => s.st !== 'gone'); }
    for (const c of this.cranes) this.stepCrane(c, dt);
    for (const b of this.builds) { if (b.ready > 0) { b.ready -= dt; if (b.ready <= 0) { b.ready = 0; this.emit('ready', b); } } if (b.cols) this.stepBlock(b, dt); else if (b.kind === 'cfs') this.stepCfs(b, dt); }
    for (const t of this.trucks) { if (t.at === 'gate') { t.tm -= dt; if (t.tm <= 0) { t.at = null; const f = () => { t.exit = [-6, NR - 1]; if (t.box) this.nextStep(t); else { const im = (q) => !q.ship && this.t - q.at > 6, b = this.findBox(im, t.x, t.z); if (b) { const q = this.hold(b, im); t.job = { kind: 'out', from: b, want: q }; this.toBlock(t, b, q); } else this.leaveGate(t); } }; this.drive(t, [[t.gx, GATE.z + 12], [t.gx, NROAD_Z - 5]], f); } } else if (t.at === 'cfs') { t.tm -= dt; if (t.tm <= 0) { t.at = null; t.job.to.store++; t.box = null; t.job = null; } } this.stepTruck(t, dt); }
    if (this.trucks.some((t) => t.dead)) this.trucks = this.trucks.filter((t) => !t.dead);
    this.tk = (this.tk || 0) + dt; if (this.tk > .25) { this.tk = 0; for (const c of this.cranes) for (const t of [...c.wait]) if (t.at === c) this.craneHere(t); for (const t of this.trucks) if (t.kind === 'road' && t.job?.stall) this.nextStep(t); this.stepGarage(); this.dispatch(); }
    this.ta = (this.ta || 0) + dt; if (this.ta > 4) { this.ta = 0; this.assign(); } this.ts_ = (this.ts_ || 0) + dt; if (this.ts_ > 1) { this.sense(this.ts_); this.ts_ = 0; }
    if (this.auto && this.maxLevel('tower') >= 3) this.autoBerth();
    if (this.fill) { this.fill.k = Math.min(1, this.fill.k + dt / 15); if (this.fill.k >= 1) { const i = this.fill.i; this.fill = null; this.parcels[i] = true; this.rebuild(); this.assign(); this.emit('parcel', i); } }
    if (this.bridgeK > 0) { this.bridgeK = Math.max(0, this.bridgeK - dt); if (!this.bridgeK) this.emit('bridge', this.bridge); }
    this.th = (this.th || 0) + dt; if (this.th > 10) { this.th = 0; this.hist.push([Math.round(this.t), this.stat.boxes, this.money, Math.round(this.stat.earned)]); if (this.hist.length > 720) this.hist = this.hist.filter((_, i) => i % 2); }
    const g = R.GOALS[this.goal]; if (g) { const [a, b] = g.test(this); if (a >= b) { this.goal++; this.money += g.pay; this.emit('goal', g); } }
  }

  // ───────── danışman: limanı şu an ne yavaşlatıyor? (yumuşatılmış ölçümler)
  sense(dt) {
    const v = (this.sn ??= { truck: 0, idle: .5, gate: 0, berth: 0, crane: 0, yard: 0, tide: 0 }), k = Math.min(1, dt / 25), S = this.ships.filter((s) => s.st === 'berth'), W = this.cranes.filter((c) => c.ship && !c.manual), T = this.trucks.filter((t) => t.kind === 'tractor'); const put = (n, x) => { v[n] += (x - v[n]) * k; };
    put('idle', T.length ? T.filter((t) => !t.job).length / T.length : 0); put('truck', W.length ? W.filter((c) => c.st === 'waitTruck').length / W.length : 0); put('gate', S.some((s) => s.unLeft <= 2 && this.exports.some((e) => e.ship === s.id)) ? 1 : 0);
    const an = this.ships.filter((s) => s.st === 'anchor' || s.st === 'wait'); put('tide', an.some((s) => !this.canPass(s.cls)) || this.ships.some((s) => s.st === 'depart' && !this.canPass(s.cls)) ? 1 : 0); put('berth', an.filter((s) => s.st === 'anchor' && this.suggest(s) == null).length ? 1 : 0); put('crane', S.length ? Math.min(1, S.reduce((n, s) => n + s.unLeft + s.ldLeft, 0) / (Math.max(1, this.cranes.length) * 22)) : 0);
    let y = 0; for (const b of ['block', 'reefer', 'hazmat']) { const [n, c] = this.yardUse(b); if (c) y = Math.max(y, n / c); } put('yard', y);
    const p = this.power(); this.tip = p.need > p.have ? 'power' : v.yard > .86 ? 'yard' : v.truck > .3 && v.idle < .3 ? 'truck' : v.gate > .55 ? 'gate' : v.berth > .5 ? 'berth' : v.tide > .55 ? 'tide' : v.crane > .75 && v.truck < .35 ? 'crane' : null;
  }

  // ───────── kayıt: yolda olan kutular en yakın kararlı yere konur
  save() {
    const enc = (b) => [b.type, b.line, b.seed, b.out ? 1 : 0, b.ship || 0], pend = [];
    for (const t of this.trucks) if (t.box) pend.push([t.box.type, t.box.line, t.box.seed, t.box.ship || 0]);
    for (const b of this.builds) if (b.box) pend.push([b.box.type, b.box.line, b.box.seed, b.box.ship || 0]);
    for (const c of this.cranes) if (c.box) pend.push([c.box.type, c.box.line, c.box.seed, c.mode === 'ld' && c.ship ? c.ship.id : 0]);
    const K = ['seed', 't', 'clock', 'money', 'level', 'xp', 'nextId', 'parcels', 'dredge', 'gate', 'rail', 'bridge', 'bridgeK', 'auto', 'exports', 'lines', 'weather', 'secured', 'stat', 'goal', 'hist', 'tut', 'fill'];
    return { v: 1, ...Object.fromEntries(K.map((k) => [k, this[k]])), pend,
      builds: this.builds.map((b) => ({ id: b.id, kind: b.kind, c: b.c, r: b.r, rot: b.rot, level: b.level, store: b.store, cols: b.cols?.map((c) => c.map(enc)) })),
      cranes: this.cranes.map((c) => ({ id: c.id, x: c.x, level: c.level, dmg: c.dmg, moved: c.moved })),
      ships: this.ships.filter((s) => s.st !== 'out' && s.st !== 'gone').map((s) => ({ ...s, st: s.st === 'in' ? 'wait' : s.st, x: s.st === 'in' ? s.p0[0] : s.x, z: s.st === 'in' ? s.p0[1] : s.z, cols: s.cols.map((c) => c.map(enc)) })) };
  }
  load(d) {
    d = JSON.parse(JSON.stringify(d)); const dec = (a) => ({ type: a[0], line: a[1], seed: a[2], out: !!a[3], ship: a[4] || 0, at: d.t - 30 }); Object.assign(this, d, { trucks: [], trains: [], cranes: [], builds: [], railQ: [], gateT: 1, trainT: 15 }); delete this.pend; delete this.v;
    for (const b of d.builds) { const o = { ...b, ready: 0 }; this.builds.push(o); if (b.kind in BLOCKS) { this.initBlock(o); o.cols = b.cols.map((c) => c.map(dec)); o.n = o.cols.reduce((n, c) => n + c.length, 0); } if (b.kind === 'cfs') o.work = 0; }
    for (const c of d.cranes) { const o = this.addCrane(c.x, true); this.nextId--; Object.assign(o, { id: c.id, level: c.level, dmg: c.dmg, moved: c.moved, goal: c.x }); }
    this.ships = d.ships.map((s) => ({ ...s, cols: s.cols.map((c) => c.map(dec)) }));
    for (const s of this.ships) { const rows = LAY[s.cls].rows; s.un = s.un.map((_, b) => { let n = 0; for (let r = 0; r < rows; r++) for (const q of s.cols[b * rows + r]) n += q.out; return n; }); s.unLeft = s.un.reduce((a, b) => a + b, 0); }
    this.grid = this.gridOf(this.builds); this.pathCache = new Map();
    for (const p of d.pend || []) this.yardDirect({ type: p[0], line: p[1], seed: p[2], ship: p[3] });
    // gemiye binecek kutu sayısı ile sahadaki ihracat uyuşsun (eksik kalan yeniden sipariş edilir)
    for (const s of this.ships) { let n = this.exports.filter((e) => e.ship === s.id).length; for (const b of this.builds) if (b.cols) for (const c of b.cols) for (const q of c) if (q.ship === s.id) n++; for (; n < s.ldLeft; n++) this.exports.push({ ship: s.id, type: 0, line: s.line }); }
    this.rebuild(); this.assign();
  }
}
const DAWN = R.DAY * (7.2 / 24);
export const PORTAL = 19.6;                 // kutulu spreader'ın vinç portalını aşma kotu (rıhtımdan)
export const TRUCK_TOP = 1.45 + BOX.h;    // kamyon üstündeki kutunun üstü (zeminden)
const angle = (a) => { a = (a + Math.PI) % (Math.PI * 2); return a < 0 ? a + Math.PI : a - Math.PI; };
const ease2 = (t) => ease(Math.pow(Math.max(0, Math.min(1, t)), .82));
export { colX, nodeZ, NR, C0, NC, angle };
