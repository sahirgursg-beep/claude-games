// Simülasyonu ekrana taşır. Karar vermez; sim'deki her nesnenin yerini okur ve modelini oraya koyar.
import * as THREE from 'three';
import {
  QUAY_Y, CELL, YARD_Z0, ROWS, BAY, ROW, TIER, BOX, BLOCKS, FOOT, GATE, LINES, SHIPS, RAIL_TRACKS, RAIL_X0, shipSlot, blockSlot, PARCELS, HIGHWAY_Z, BRIDGE,
} from './specs.js';
import { TRUCK_TOP, layOf, angle } from './sim.js';
import * as R from './rules.js';
import { Builder, stdMat, U, clamp, lerp, smooth } from './kit.js';
import { createEnv } from './env.js';
import { createLand } from './land.js';
import { createLife } from './life.js';
import { LOOK } from './look.js';
import { AZ, EL } from './cam.js';
import { createShip, createTug, createPilotBoat, createFishingBoat, createSailboat, createDredger, prewarmShip } from './ships.js';
import { createBoxBatch } from './boxes.js';
import { createSTS, createRTG, createRailCrane, createVehicleBatch, RAIL_CRANE_Z } from './equipment.js';
import { createBuilding, createBlockGround } from './buildings.js';

const CABS = ['#F4F3EE', '#D8362F', '#17365C', '#2C9A57', '#F4B619', '#149AA0', '#6C3FA6', '#8C959A'];
const CARS = ['#F4F3EE', '#D8362F', '#17365C', '#20282C', '#8C959A', '#149AA0', '#F4B619', '#E9ECEA'];
const V = new THREE.Vector3(), V2 = { x: 0, y: 0, z: 0 }, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S1 = new THREE.Vector3(1, 1, 1), E = new THREE.Euler();
const RTG_TIER = [1, 1, 2, 3, 3];

export class View {
  constructor(renderer, camera, quality, onProgress = () => {}) { this.r = renderer; this.cam = camera; this.quality = quality; this.scene = new THREE.Scene(); this.prog = onProgress; this.t = 0; this.rtime = 0; this.pops = []; this.parK = [1, 0, 0, 0, 0]; }

  // Yükleme adımları: aralarda ekran nefes alır
  async init() {
    const step = async (k, tr, en) => { this.prog(k, R.L(tr, en)); await new Promise((f) => setTimeout(f, 16)); };
    await step(.05, 'Deniz dolduruluyor', 'Filling the sea'); this.env = createEnv(this.r, this.scene, this.cam, { quality: this.quality }); this.env.tiltShift = .55;
    await step(.2, 'Kıyı ve kent kuruluyor', 'Building the coast and town'); this.land = createLand(this.scene);
    await step(.5, 'Su derinliği ölçülüyor', 'Sounding the depths'); this.env.setSeabed(this.land.heightAt);
    await step(.62, 'Konteynerler boyanıyor', 'Painting containers');
    this.yard = createBoxBatch(168 * 40 + 200); this.mov = createBoxBatch(420); this.scene.add(this.yard.mesh, this.mov.mesh); this.yardTop = 0;
    this.veh = {}; for (const [k, n] of [['tractor', 110], ['truck', 150], ['loco', 4], ['wagon', 40], ['car', 90], ['van', 30]]) { const b = this.veh[k] = createVehicleBatch(k, n); b.n = 0; b.max = n; this.scene.add(b.group || b.mesh); }
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.cranes = new Map(); this.builds = new Map(); this.ships = new Map(); this.tugs = []; this.amb = [];
    await step(.74, 'Gemiler kızakta', 'Ships on the slipway'); for (const c of ['feeder', 'handy', 'panamax', 'post', 'ultra']) prewarmShip(c);
    for (let i = 0; i < 4; i++) { const t = createTug(['#F0781E', '#F0781E', '#D8362F', '#17365C'][i]); this.scene.add(t.group); this.tugs.push({ m: t, id: 'tug' + i, x: 0, z: 0, ry: Math.PI, v: 0, job: null }); }
    this.pilot = { m: createPilotBoat(), id: 'pilot', x: 0, z: 0, ry: Math.PI, v: 0 }; this.scene.add(this.pilot.m.group);
    this.dredger = { m: createDredger(), id: 'dredger', x: 900, z: 700, ry: Math.PI, v: 0, on: 0 }; this.dredger.m.group.visible = false; this.scene.add(this.dredger.m.group);
    const W = [[-430, 330, 90, 60], [-300, 560, 120, 80], [-120, 700, 160, 60], [620, 760, 140, 90], [-460, 60, 40, 60]];
    W.forEach((w, i) => { const m = i < 3 ? createSailboat(i + 3) : createFishingBoat(i + 3); this.scene.add(m.group); this.amb.push({ m, id: 'amb' + i, w, a: i * 1.7, sp: i < 3 ? .035 : .05, z: 0, x: 0, ry: 0, v: 0 }); });
    for (const [i, p] of (this.land.moorings || []).slice(0, 9).entries()) { const m = createFishingBoat(i + 20); m.group.position.set(p.x, 0, p.z); m.group.rotation.y = p.ry || 0; this.scene.add(m.group); this.amb.push({ m, moor: p, a: i }); }
    await step(.86, 'Işıklar bağlanıyor', 'Wiring the lights'); this.makeOverlays(); this.makeDust(); this.detail();
  }

  // ───────── oyuna bağlan (yeni oyun ya da kayıt)
  bind(sim) {
    this.sim = sim; for (const m of [this.cranes, this.builds, this.ships]) { for (const o of m.values()) this.kill(o); m.clear(); }
    PARCELS.forEach((p, i) => { this.parK[i] = sim.parcels[i] ? 1 : 0; this.land.setParcel(i, this.parK[i]); }); this.env.parcels = this.parK; this.env.refreshSeabed?.();
    this.cars = null; this.brDone = null; this.dredgeShow = null; this.dredger.on = 0; this.dredger.m.group.visible = false; this.selO = null; this.ghost(null); this.berthGhost(null); if (this.rc) this.rc.group.visible = !!sim.rail; for (const k of this.lampIds || []) this.env.removeLamp?.(k); this.lampIds = new Set();
    this.land.setCity(Math.min(10, sim.level), false); this.land.setBridge(sim.bridge, sim.bridgeK > 0 ? 1 - sim.bridgeK / 24 : 1); this.fixed(); this.relayout(); for (const s of sim.ships) this.addShip(s); for (const c of sim.cranes) this.addCrane(c);
    this.home = this.tugs.map((_, i) => ({ x: sim.quay[0] - 36 - i * 27, z: 14 })); this.tugs.forEach((t, i) => { t.x = this.home[i].x; t.z = this.home[i].z; }); this.pilot.x = sim.quay[0] - 150; this.pilot.z = 20;
    sim.on('grid', () => this.relayout()).on('upgrade', (b) => this.rebuild(b)).on('crane', (c) => this.addCrane(c)).on('craneUp', (c) => { const o = this.cranes.get(c.id); if (!o || o.tier !== R.CRANE.tier[c.level]) { this.kill(o); this.cranes.delete(c.id); this.addCrane(c); } this.puff(c.x, QUAY_Y, -16, 26); })
      .on('ship', (s) => this.addShip(s)).on('gone', (s) => { const o = this.ships.get(s.id); if (o) { this.env.removeWake('s' + s.id); this.kill(o); this.ships.delete(s.id); } })
      .on('pick', (e) => this.shipCol(e.s, e.bay, e.row)).on('stow', (e) => this.shipCol(e.s, e.bay, e.row))
      .on('stack', (e) => this.yardCol(e.b, e.i)).on('unstack', (e) => this.yardCol(e.b, e.i)).on('reslot', (e) => this.yardCol(e.b, e.i))
      
      .on('parcel', () => { this.masts(); this.yardGround(); this.home = this.tugs.map((_, i) => ({ x: sim.quay[0] - 36 - i * 27, z: 14 })); this.showGrid(this.gridL.visible); }).on('level', (l) => { this.land.setCity(Math.min(10, l), true); this.officeUp(); }).on('facility', (f) => { if (f.kind === 'gate' || f.kind === 'rail') this.fixed(); if (f.kind === 'parcel') this.dredgeShow = { p: f.to, t: 0 }; if (f.kind === 'dredge') this.dredgeShow = { p: -1, t: 0 }; if (f.kind === 'bridge') this.land.setBridge(sim.bridge, 0); });
  }
  kill(o) { if (!o) return; o.g.removeFromParent(); o.dispose?.(); }

  // ───────── sabit yapılar: kapı, ray terminali, ışık direkleri
  fixed() {
    for (const o of this.fx || []) o.group.removeFromParent(); this.fx = []; const add = (kind, lv, x, y, z, ry = 0) => { const b = createBuilding(kind, lv); b.group.position.set(x, y, z); b.group.rotation.y = ry; this.scene.add(b.group); this.fx.push(b); return b; };
    this.gateM = add('gate', this.sim.gate, GATE.x, QUAY_Y, GATE.z); if (this.sim.rail) { add('railterm', this.sim.rail, RAIL_X0, QUAY_Y, (RAIL_TRACKS[0] + RAIL_TRACKS[1]) / 2); if (!this.rc) { this.rc = createRailCrane(); this.scene.add(this.rc.group); this.rc.group.position.set(40, QUAY_Y, RAIL_CRANE_Z); } this.rc.group.visible = true; }
    this.masts();
  }
  masts() { for (const m of this.ms || []) m.group.removeFromParent(); this.ms = []; const q = this.sim.quay; for (let x = q[0] + 6; x <= q[1] - 5; x += 72) if (Math.abs(x - GATE.x) > 40) { const b = createBuilding('mast', 1); b.group.position.set(x, QUAY_Y, -193.5); this.scene.add(b.group); this.ms.push(b); this.lamp('m' + Math.round(x), x, -180, 62, '#FFDDA6', 1); this.lamp('n' + Math.round(x), x + 20, -112, 58, '#FFDDA6', .7); } }
  lamp(id, x, z, r, color, power) { this.lampIds?.add(id); this.env.addLamp?.(id, { x, z, r, color, power }); }
  officeUp() { for (const b of this.sim.builds) if (b.kind === 'office') { b.level = Math.min(5, Math.ceil(this.sim.level / 2)); this.rebuild(b); } }

  // ───────── binalar ve bloklar
  relayout() {
    const live = new Set(); let base = 0;
    for (const b of this.sim.builds) { live.add(b.id); let o = this.builds.get(b.id); if (b.kind === 'office') b.level = Math.min(5, Math.ceil(this.sim.level / 2)); if (!o) o = this.addBuild(b); this.placeBuild(b, o); if (b.cols) { b.base = base; base += b.cols.length * 6; } }
    for (const [id, o] of this.builds) if (!live.has(id)) { this.puff(o.g.position.x, QUAY_Y, o.g.position.z, 22); this.kill(o); this.builds.delete(id); }
    for (const b of this.sim.builds) if (b.cols) for (let i = 0; i < b.cols.length; i++) this.yardCol(b, i); for (let i = base; i < this.yardTop; i++) this.yard.hide(i); this.yardTop = base; if (this.ms) this.masts(); this.yardGround();
  }
  // Döşeme, yol ve boş alan bitkileri yapılara uyar
  yardGround() { const y = this.land.yard; if (!y) return; y.rebuild(this.sim); y.tread(this.sim.trucks); this.land.yardTrees.refresh(this.sim.parcels, (t) => this.rtime > 1 && this.puff(t.x, QUAY_Y, t.z, 3, 5)); }
  addBuild(b) {
    const g = new THREE.Group(), o = { g, kind: b.kind, level: b.level, k: b.ready > 0 ? 0 : 1 }; this.root.add(g); if (b.kind in BLOCKS) { o.gr = createBlockGround(b.kind, b.level); g.add(o.gr.group); o.rtg = createRTG(RTG_TIER[b.level - 1], b.kind); o.rtier = RTG_TIER[b.level - 1]; this.root.add(o.rtg.group); o.dispose = () => { o.rtg.group.removeFromParent(); o.rtg.dispose?.(); }; } else { o.b = createBuilding(b.kind, b.level); g.add(o.b.group); }
    this.builds.set(b.id, o); if (b.ready > 0) this.puff(this.sim.centerOf(b).x, QUAY_Y, this.sim.centerOf(b).z, 24); return o;
  }
  placeBuild(b, o) { const c = this.sim.centerOf(b); o.g.position.set(c.x, QUAY_Y, c.z); o.g.rotation.y = b.rot * Math.PI / 180; }
  rebuild(b) { const o = this.builds.get(b.id); if (!o) return; this.kill(o); this.builds.delete(b.id); const n = this.addBuild(b); this.placeBuild(b, n); n.k = .82; if (b.cols) for (let i = 0; i < b.cols.length; i++) this.yardCol(b, i); }
  yardCol(b, i) { if (b.base == null) return; const s = BLOCKS[b.kind], c = b.cols[i], bay = Math.floor(i / s.rows), row = i % s.rows; for (let k = 0; k < 6; k++) { const n = b.base + i * 6 + k, x = c[k]; if (x) { this.sim.slotWorld(b, bay, row, k, V2); this.yard.set(n, V2.x, V2.y, V2.z, b.rot === 180 ? Math.PI : 0, x.type, x.line, x.seed + .5); } else this.yard.hide(n); } }

  // ───────── vinçler
  addCrane(c) { const tier = R.CRANE.tier[c.level], m = createSTS(tier), o = { g: m.group, m, tier, k: c.ready > 0 ? 0 : 1, boom: c.ready > 0 ? 1 : .0, dispose: () => m.dispose?.() }; m.setNumber(this.sim.cranes.indexOf(c) + 1); m.group.position.set(c.x, QUAY_Y, 0); this.root.add(m.group); this.cranes.set(c.id, o); if (c.ready > 0) this.puff(c.x, QUAY_Y, -16, 24); this.sim.cranes.forEach((q, i) => this.cranes.get(q.id)?.m.setNumber(i + 1)); }

  // ───────── gemiler
  addShip(s) {
    const m = createShip(s.cls, s.line, s.name, s.id * 7 + 3), lay = layOf(s.cls), cap = lay.bays * lay.rows * lay.tiers, b = createBoxBatch(cap); m.group.add(b.mesh); const o = { g: m.group, m, b, lay, s, flags: null, dispose: () => { b.dispose?.(); m.dispose(); }, bob: Math.random() * 9 }; this.scene.add(m.group); this.ships.set(s.id, o);
    for (let i = 0; i < lay.bays; i++) for (let r = 0; r < lay.rows; r++) this.shipCol(s, i, r); b.commit(); this.poseShip(o, 0);
  }
  shipCol(s, bay, row) { const o = this.ships.get(s.id); if (!o) return; const c = s.cols[bay * o.lay.rows + row]; for (let k = 0; k < o.lay.tiers; k++) { const n = (bay * o.lay.rows + row) * o.lay.tiers + k, x = c[k]; if (x) { shipSlot(s.cls, o.lay, bay, row, k, V2); o.b.set(n, V2.x, V2.y, V2.z, 0, x.type, x.line, x.seed + .5); } else o.b.hide(n); } }
  poseShip(o, dt) {
    const s = o.s, e = this.env, calm = s.st === 'berth' || s.st === 'depart' ? .12 : 1, t = this.t + o.bob, len = o.lay.len, big = 60 / len; const g = o.g; const h = calm * (e.waveAt ? e.waveAt(s.x, s.z, this.t) * big : 0);
    g.position.set(s.x, this.sim.tide + h, s.z); g.rotation.set(0, 0, 0); g.rotation.order = 'YXZ'; const w = (.3 + this.sim.weather.wind) * calm; g.rotation.y = s.ry; g.rotation.x = Math.sin(t * .55) * .012 * w * Math.min(2, 26 / o.lay.beam * 1.4); g.rotation.z = Math.sin(t * .41 + 1) * .004 * w * Math.min(2, 120 / len);
    if (o.flags !== s.flags) { o.flags = s.flags; o.m.setFlags(s.flags ? s.flags.split('') : []); }
  }

  // ───────── toz bulutu: inşaat, yükseltme
  makeDust() { this.life = createLife(this.scene); }
  puff(x, y, z, r = 20, n = 26) { if (!this.life) return; for (let i = 0; i < n * .7; i++) { const a = Math.random() * 6.28, q = r * (.55 + Math.random() * .5), c = Math.cos(a), s = Math.sin(a), k = Math.min(1, .35 + r / 30); this.life.puff(x + c * q, y + .5, z + s * q * .8, { vx: c * 9 * k, vz: s * 9 * k, vy: (2 + Math.random() * 5) * k, r0: 1.2 * k, r1: (3.2 + Math.random() * 3) * k, life: .9 + Math.random() * .7, drag: 2.2, color: i % 3 ? '#FFF6E4' : '#EBD7B4' }); } }
  // Bacalardan tüten duman
  smoke(dt) {
    this.sk = (this.sk || 0) + dt; if (this.sk < .16) return; this.sk = 0; const L_ = this.life, n = (this.skn = (this.skn || 0) + 1);
    for (const o of this.ships.values()) { const q = o.s, f = o.m.funnel, mv = q.v > .02; if (!f || (!mv && (n + q.id) % 9)) continue; if (mv && (n + q.id) % 3) continue; V.set(f.x, f.y, 0).applyMatrix4(o.g.matrixWorld); L_.puff(V.x, V.y, V.z, { vy: 5 + f.r, r0: f.r * .6, r1: f.r * (mv ? 2.3 : 1.4), life: mv ? 3.2 : 2.1, drag: .5, color: mv ? '#C9BFD2' : '#EFE8EC' }); }
    for (const t of this.tugs) if (t.v > 3 && n % 2) L_.puff(t.m.group.position.x, t.m.group.position.y + 11, t.m.group.position.z, { vy: 4, r0: .6, r1: 1.7, life: 1.6, color: '#B9AFC4' });
    for (const T of this.sim.trains) if (n % 2) L_.puff(T.x + T.w.length * 15 + 14, QUAY_Y + 7, RAIL_TRACKS[T.track], { vy: 5, r0: .7, r1: 2.2, life: 1.8, color: '#D8CFDD' });
    const q = this.sim.quay; L_.hub(0, (q[0] + q[1]) / 2 + 40, 10);
  }
  // ───────── bindirmeler: seçim çerçevesi, yerleştirme zemini, gemi yanaştırma silueti
  makeOverlays() {
    const flat = (hex, op) => new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: op, depthWrite: false, fog: false, toneMapped: false });
    this.ov = new THREE.Group(); this.scene.add(this.ov);
    const q = new THREE.PlaneGeometry(1, 1); q.rotateX(-Math.PI / 2);
    this.cells = new THREE.InstancedMesh(q, flat('#ffffff', .5), 24); this.cells.frustumCulled = false; this.cells.renderOrder = 8; this.cells.material.depthTest = false; this.cells.visible = false; this.ov.add(this.cells);
    this.arrow = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([[-4, 0], [0, 5], [4, 0], [1.6, 0], [1.6, -5], [-1.6, -5], [-1.6, 0]].map((p) => new THREE.Vector2(...p)))), flat('#F2B417', .95)); this.arrow.rotation.x = -Math.PI / 2; this.arrow.material.depthTest = false; this.arrow.renderOrder = 9; this.arrow.visible = false; this.ov.add(this.arrow);
    const gl = new THREE.BufferGeometry(); this.gridL = new THREE.LineSegments(gl, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: .28, depthWrite: false, fog: false })); this.gridL.visible = false; this.ov.add(this.gridL);
    this.sel = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: .95, depthTest: false, fog: false })); this.sel.visible = false; this.sel.renderOrder = 10; this.ov.add(this.sel);
    this.selF = new THREE.Group(); this.selA = new THREE.Mesh(new THREE.BufferGeometry(), flat('#2A1E45', 1)); this.selB = new THREE.Mesh(new THREE.BufferGeometry(), flat('#FFC629', 1)); this.selA.renderOrder = 7; this.selB.renderOrder = 8; this.selF.add(this.selA, this.selB); this.selF.visible = false; this.ov.add(this.selF);
    this.gship = new THREE.Group(); this.gship.visible = false; this.ov.add(this.gship); this.gshipM = flat('#58C46F', .72); this.gshipL = new THREE.LineBasicMaterial({ color: '#ffffff', fog: false, depthTest: false, transparent: true });
    this.qstrip = new THREE.Mesh(q, flat('#2C9A57', .5)); this.qstrip.visible = false; this.qstrip.material.depthTest = false; this.qstrip.renderOrder = 8; this.ov.add(this.qstrip);
  }
  showGrid(on) { this.gridL.visible = on; if (!on) return; const [a, b] = this.sim.quay, p = [], y = QUAY_Y + .16; for (let x = a; x <= b + .1; x += CELL) p.push(x, y, YARD_Z0, x, y, YARD_Z0 - ROWS * CELL); for (let r = 0; r <= ROWS; r++) p.push(a, y, YARD_Z0 - r * CELL, b, y, YARD_Z0 - r * CELL); this.gridL.geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); this.gridL.geometry.computeBoundingSphere(); }
  // yerleştirme hayaleti
  ghost(g) {
    const on = !!g; this.cells.visible = this.arrow.visible = on; if (!on) { this.gh?.g.removeFromParent(); this.gh = null; this.showGrid(false); return; }
    if (!this.gridL.visible) this.showGrid(true); const [w, d] = this.sim.footOf(g.kind, g.rot); let n = 0; const y = QUAY_Y + .22; for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) { M.makeScale(CELL - .8, 1, CELL - .8); M.setPosition((g.c + i) * CELL + CELL / 2, y, YARD_Z0 - (g.r + j) * CELL - CELL / 2); this.cells.setMatrixAt(n++, M); } this.cells.count = n; this.cells.instanceMatrix.needsUpdate = true; this.cells.material.color.set(g.err ? '#E5432F' : '#58C46F');
    const c = { x: g.c * CELL + w * CELL / 2, z: YARD_Z0 - g.r * CELL - d * CELL / 2 }, blk = g.kind in BLOCKS; this.arrow.visible = blk; const s = g.rot === 180 ? -1 : 1; this.arrow.position.set(c.x, y + .1, c.z + s * (d * CELL / 2 + 6)); this.arrow.rotation.z = s > 0 ? 0 : Math.PI;
    const key = g.kind + g.level; if (this.gh?.key !== key) { this.gh?.g.removeFromParent(); const o = new THREE.Group(); if (blk) { o.add(createBlockGround(g.kind, g.level || 1).group); const t = createRTG(RTG_TIER[(g.level || 1) - 1], g.kind); t.setTrolley(0); t.setHoist(9); o.add(t.group); } else o.add(createBuilding(g.kind, g.level || 1).group); this.scene.add(o); this.gh = { key, g: o }; }
    this.gh.g.position.set(c.x, QUAY_Y + (g.err ? .3 : .1), c.z); this.gh.g.rotation.y = g.rot * Math.PI / 180;
  }
  // yanaştırma hayaleti: rıhtımda gemi boyunca yeşil/kırmızı şerit ve tekne silueti
  berthGhost(g) {
    this.gship.visible = this.qstrip.visible = !!g; if (!g) return; const S = SHIPS[g.cls], L = S.len / 2, B = S.beam / 2;
    if (this.gship.key !== g.cls) { this.gship.key = g.cls; this.gship.clear(); const sh = new THREE.Shape(); sh.moveTo(-L, 0); sh.quadraticCurveTo(-L * .86, B, -L * .62, B); sh.lineTo(L * .97, B * .94); sh.quadraticCurveTo(L, B * .5, L, 0); sh.quadraticCurveTo(L, -B * .5, L * .97, -B * .94); sh.lineTo(-L * .62, -B); sh.quadraticCurveTo(-L * .86, -B, -L, 0); const geo = new THREE.ExtrudeGeometry(sh, { depth: S.deckY + 1, bevelEnabled: false, curveSegments: 10 }); geo.rotateX(-Math.PI / 2); const m = new THREE.Mesh(geo, this.gshipM), e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 40), this.gshipL); e.renderOrder = 9; this.gship.add(m, e); }
    const hex = g.err ? '#E5432F' : g.wait ? '#FFC629' : '#58C46F'; this.gshipM.color.set(hex); this.qstrip.material.color.set(hex); this.gship.position.set(g.x, this.sim.tide, this.sim.shipZ(g.cls)); this.qstrip.position.set(g.x, QUAY_Y + .3, -1.7); this.qstrip.scale.set(S.len, 1, 3);
  }
  select(o) { // {kind:'build'|'crane'|'ship', ref}
    this.selO = o; }
  // Köşesi yuvarlak kalın çerçeve: seçilen nesnenin tabanını sarar
  frameGeo(w, d, r, t) { const rr = (P, x, z, q, cw) => { const f = (a, b, c, e) => { P.moveTo(-x + q, -z); P.lineTo(x - q, -z); P.quadraticCurveTo(x, -z, x, -z + q); P.lineTo(x, z - q); P.quadraticCurveTo(x, z, x - q, z); P.lineTo(-x + q, z); P.quadraticCurveTo(-x, z, -x, z - q); P.lineTo(-x, -z + q); P.quadraticCurveTo(-x, -z, -x + q, -z); }; f(); return P; }; const S = rr(new THREE.Shape(), w / 2 + t, d / 2 + t, r + t); S.holes.push(rr(new THREE.Path(), w / 2 - t, d / 2 - t, Math.max(.2, r - t))); const g = new THREE.ShapeGeometry(S, 6); g.rotateX(-Math.PI / 2); return g; }
  poseSel() { const o = this.selO; this.sel.visible = false; this.selF.visible = !!o; if (!o) return; let x, y = QUAY_Y, z, w, d, ry = 0; if (o.kind === 'build') { const b = o.ref, f = this.sim.footOf(b.kind, b.rot), c = this.sim.centerOf(b); x = c.x; z = c.z; w = f[0] * CELL; d = f[1] * CELL; } else if (o.kind === 'crane') { x = o.ref.x; z = -16; w = 27; d = 32; } else if (o.kind === 'ship') { const s = o.ref, S = SHIPS[s.cls]; x = s.x; z = s.z; w = S.len + 7; d = S.beam + 7; y = this.sim.tide; ry = s.ry; } else { const c = o.box; x = c.x; z = c.z; w = c.w; d = c.d; }
    const key = w + '/' + d; if (this.selK !== key) { this.selK = key; this.selA.geometry.dispose(); this.selB.geometry.dispose(); this.selA.geometry = this.frameGeo(w, d, 5, 1.5); this.selB.geometry = this.frameGeo(w, d, 5, .85); } const k = 1 + (.5 + .5 * Math.sin(this.rtime * 5)) * Math.min(.03, 1.6 / w); this.selF.position.set(x, y + .3, z); this.selF.rotation.y = ry; this.selF.scale.set(k, 1, k); }

  // Ekran ışınının ilk değdiği oyun nesnesi
  pick(ray) {
    let best = null, bd = 1e9; const o = ray.origin, d = ray.direction, test = (cx, cy, cz, hx, hy, hz, ry, obj, bias = 0) => { const c = Math.cos(-ry), s = Math.sin(-ry), ox = o.x - cx, oz = o.z - cz, lx = ox * c + oz * s, lz = -ox * s + oz * c, dx = d.x * c + d.z * s, dz = -d.x * s + d.z * c; let t0 = 0, t1 = 1e9; for (const [p, v, h] of [[lx, dx, hx], [o.y - cy, d.y, hy], [lz, dz, hz]]) { if (Math.abs(v) < 1e-7) { if (Math.abs(p) > h) return; continue; } let a = (-h - p) / v, b = (h - p) / v; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) return; } if (t0 + bias < bd) { bd = t0 + bias; best = obj; } };
    for (const s of this.sim.ships) { const S = SHIPS[s.cls], h = (S.deckY + S.tiers * TIER * .8) / 2; test(s.x, this.sim.tide + h, s.z, S.len / 2 + 3, h, S.beam / 2 + 3, -s.ry, { kind: 'ship', ref: s }); }
    for (const c of this.sim.cranes) { test(c.x, QUAY_Y + 14, -16, 7, 14, 14, 0, { kind: 'crane', ref: c }, 4); test(c.x, QUAY_Y + 34, 0, 5, 6, 30, 0, { kind: 'crane', ref: c }, 2); }
    for (const b of this.sim.builds) { const f = this.sim.footOf(b.kind, b.rot), c = this.sim.centerOf(b), h = { tower: 34, office: 18, wind: 40, lighthouse: 18, block: 8, reefer: 7, hazmat: 6 }[b.kind] || 6; const n = b.kind === 'wind' || b.kind === 'tower' ? .3 : .46; test(c.x, QUAY_Y + h / 2, c.z, f[0] * CELL * n, h / 2, f[1] * CELL * n, 0, { kind: 'build', ref: b }); }
    test(GATE.x, QUAY_Y + 4, GATE.z, 34, 4, 16, 0, { kind: 'gate' }); if (this.sim.rail) test(140, QUAY_Y + 3, -207, 158, 3, 12, 0, { kind: 'rail' });
    return best;
  }

  // ───────── kare
  frame(dt, sdt) { // dt gerçek süre, sdt oyun süresi
    this.rtime += dt; this.t += dt * (sdt > 0 ? 1 : .3); const s = this.sim, w = s.weather, E_ = this.env, st = E_.state; st.hour = s.hour; st.tide = s.tide; st.wind = w.wind; st.rain = w.rain; st.fog = w.fog; st.storm = w.storm;
    E_.update(dt, this.t); const envS = (this.envS ??= { night: 0, wind: 0 }); envS.night = E_.night || 0; envS.wind = w.wind; envS.storm = w.storm; envS.rain = w.rain; envS.storm = w.storm || 0; const t = this.t;
    // parseller: deniz dolduruluyor
    PARCELS.forEach((p, i) => { const k = s.parcels[i] ? 1 : s.fill?.i === i ? s.fill.k : 0; if (this.parK[i] !== k) { const a = this.parK[i]; this.parK[i] = k; this.land.setParcel(i, k); if (Math.floor(a * 6) !== Math.floor(k * 6) || k === 1) this.env.refreshSeabed?.({ x0: p.x0 - 40, z0: -250, x1: p.x1 + 40, z1: 60 }); } });
    if (s.bridge && s.bridgeK > 0) this.land.setBridge(s.bridge, 1 - s.bridgeK / 24); else if (this.brDone !== s.bridge) { this.brDone = s.bridge; this.land.setBridge(s.bridge, 1); }
    let mi = 0; const box = (x, y, z, ry, b) => { if (mi < this.mov.capacity) this.mov.set(mi++, x, y, z, ry, b.type, b.line, b.seed + .5); };
    // rıhtım vinçleri
    for (const c of s.cranes) { const o = this.cranes.get(c.id); if (!o) continue; o.k = Math.min(1, o.k + dt / 2.5); o.g.scale.setScalar(o.k < 1 ? .2 + .8 * smooth(o.k) : 1); o.g.position.x = c.x; const up = c.dmg > 0 || s.secured || c.ready > 0 || (!c.ship && !c.manual && c.st === 'idle') ? 1 : 0; o.boom += clamp((up ? .92 : 0) - o.boom, -dt * .42, dt * .3); o.m.setBoom(smooth(o.boom)); const pz = c.tz; const lock = !!c.box; o.m.setTrolley(o.boom > .1 ? Math.min(pz, -8) : pz); o.m.setHoist(c.hy - QUAY_Y); if (c.manual) o.m.setSway(0, c.sw || 0); else { const v = (pz - (o.pz ?? pz)) / Math.max(.001, sdt || .016); o.sv = (o.sv || 0) + ((sdt ? clamp((v - (o.v || 0)) * -.004, -.05, .05) : 0) - (o.sw || 0) * .06 - (o.sv || 0) * .06); o.sw = clamp((o.sw || 0) + o.sv * .4, -.09, .09); o.v = v; o.pz = pz; o.m.setSway(0, sdt ? o.sw : 0); } o.m.setLocked(lock); if (Math.abs((o.lx ?? 1e9) - c.x) > 1) { o.lx = c.x; this.lamp('c' + c.id, c.x, -14, 40, '#FFE6BC', 1); } o.m.update(sdt, t, envS); if (c.box) { o.m.spreader.updateWorldMatrix(true, false); M.copy(o.m.spreader.matrixWorld); V.setFromMatrixPosition(M); const a = c.manual ? (c.sw || 0) : (o.sw || 0); if (a) { E.set(-a * .3, 0, 0); Q.setFromEuler(E); M.compose(V.set(V.x, V.y - BOX.h / 2, V.z), Q, S1); if (mi < this.mov.capacity) this.mov.setMatrix(mi++, M, c.box.type, c.box.line, c.box.seed + .5); } else box(V.x, V.y - BOX.h / 2, V.z, Math.PI, c.box); } }
    // bloklar ve binalar
    for (const b of s.builds) { const o = this.builds.get(b.id); if (!o) continue; if (o.k < 1) { o.k = Math.min(1, o.k + dt / (b.ready > 0 ? 3 : .8)); const e = smooth(o.k); o.g.scale.set(1, Math.max(.02, e), 1); if (o.rtg) o.rtg.group.scale.setScalar(Math.max(.02, e)); } if (o.rtg) { const c = this.sim.centerOf(b), sg = b.rot === 180 ? -1 : 1, r = o.rtg; r.group.position.set(b.gx, QUAY_Y, c.z); r.group.rotation.y = b.rot === 180 ? Math.PI : 0; r.setTrolley(sg * (b.tz - c.z)); r.setHoist(b.hy - QUAY_Y); r.setLocked?.(!!b.box); r.update?.(sdt, t, envS); if (b.box) box(b.gx, b.hy - BOX.h / 2, b.tz, sg < 0 ? Math.PI : 0, b.box); o.gr.update?.(sdt, t, envS); } else o.b.update?.(sdt, t, envS); }
    for (const f of this.fx) f.update?.(sdt, t, envS); for (const f of this.ms) f.update?.(sdt, t, envS);
    // araçlar
    const vv = this.veh, n = (this.vn ??= { tractor: 0, truck: 0, loco: 0, wagon: 0, car: 0, van: 0 }); for (const k in n) n[k] = 0;
    this.hwY ??= this.land.roads?.find((r) => r.name === 'sahil')?.pts[0][1]; const gy = (z) => (z < -236 ? this.hwY ?? QUAY_Y : z < -231 ? lerp(this.hwY ?? QUAY_Y, QUAY_Y, (z + 236) / 5) : QUAY_Y);
    for (const q of s.trucks) { if (q.hid) continue; const k = q.kind === 'road' ? 'truck' : 'tractor', b = vv[k]; if (n[k] >= b.max) continue; const y = gy(q.z) + .1; b.set(n[k]++, q.x, y, q.z, q.ry, k === 'truck' ? CABS[q.col] : '#F0781E'); if (q.box) { const ox = b.boxX || 0; box(q.x + Math.cos(q.ry) * ox, y + (b.boxY ?? 1.35) + BOX.h / 2, q.z - Math.sin(q.ry) * ox, q.ry, q.box); } }
    if ((this.yk = (this.yk || 0) + dt) > .4) { this.yk = 0; if (this.land.yard?.tread(s.trucks)) this.land.yardTrees.refresh(s.parcels, (t) => this.puff(t.x, QUAY_Y, t.z, 3, 5)); }
    for (const T of s.trains) { const z = RAIL_TRACKS[T.track], y = this.land.railY ?? QUAY_Y + .5, lx = T.x + T.w.length * 15 + 11.5; if (n.loco < vv.loco.max) vv.loco.set(n.loco++, lx, y, z, 0, '#F0781E'); for (const wg of T.w) { if (n.wagon >= vv.wagon.max) break; const x = T.x + wg.dx; vv.wagon.set(n.wagon++, x, y, z, 0, '#8C959A'); if (wg.box) box(x + (vv.wagon.boxX || 0), y + (vv.wagon.boxY ?? 1.2) + BOX.h / 2, z, 0, wg.box); } }
    if (s.rail && this.rc && s.railCrane) { const c = s.railCrane; this.rc.group.position.x = c.x; this.rc.setTrolley(c.tz - RAIL_CRANE_Z); this.rc.setHoist(c.hy - QUAY_Y); this.rc.update?.(sdt, t, envS); if (c.box) box(c.x, c.hy - BOX.h / 2, c.tz, 0, c.box); }
    this.traffic(sdt, n); for (const k in vv) { const b = vv[k]; for (let i = n[k]; i < b.n; i++) b.hide(i); b.n = n[k]; b.commit(); }
    for (let i = mi; i < (this.mn || 0); i++) this.mov.hide(i); this.mn = mi; this.mov.commit(); this.yard.commit();
    // gemiler, römorkörler, tekneler
    for (const o of this.ships.values()) { this.poseShip(o, sdt); o.b.commit(); o.m.update(sdt, t, envS); const q = o.s; if (q.v > .02) this.env.addWake('s' + q.id, wk(o, q.x, q.z, q.ry, o.lay.len, o.lay.beam, q.v)); else if (o.wk) { o.wk.speed = 0; this.env.removeWake('s' + q.id); o.wk = null; } }
    this.boats(sdt, envS); this.dredging(sdt, dt, envS); this.land.update(sdt, t, envS); if (sdt > 0) this.smoke(sdt); this.life.update(dt, t, envS, this.env.sky, this.zoomD || 400, this.cam, this.sim.tide); this.poseSel();
  }
  traffic(dt, n) { // kentte ve sahil yolunda özel araçlar
    const rd = this.land.roads || [], lv = this.sim.level, br = this.sim.bridge >= 5, ok = (r) => (r.r.level || 1) <= lv && (r.r.name !== 'kopru' || br), key = (p) => Math.round(p[0] / 6) + ',' + Math.round(p[2] / 6);
    if (!this.cars) { this.cars = []; this.rl = rd.filter((r) => r.pts.length > 1 && !/^kapi/.test(r.name || '')).map((r) => { const l = [0]; for (let i = 1; i < r.pts.length; i++) l.push(l[i - 1] + Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][2] - r.pts[i - 1][2])); return { r, l, L: l[l.length - 1] }; }).filter((r) => r.L > 30); this.ends = new Map(); for (const r of this.rl) for (const [p, d] of [[r.r.pts[0], 1], [r.r.pts[r.r.pts.length - 1], -1]]) { const k = key(p); if (!this.ends.has(k)) this.ends.set(k, []); this.ends.get(k).push([r, d]); } }
    const want = Math.min(this.quality === 'low' ? 36 : 84, 14 + lv * 8);
    while (this.cars.length < want && this.rl.length) { const av = this.rl.filter(ok); if (!av.length) break; let x = Math.random() * av.reduce((a, r) => a + r.L, 0), i = 0; while (x > av[i].L && i < av.length - 1) { x -= av[i].L; i++; } this.cars.push({ r: av[i], d: Math.random() * av[i].L, dir: Math.random() < .5 ? 1 : -1, v: 9 + Math.random() * 6, col: CARS[Math.floor(Math.random() * CARS.length)], van: Math.random() < .2, ry: null }); }
    for (const c of this.cars) {
      c.d += c.dir * c.v * dt; if (c.d < 0 || c.d > c.r.L) { const R0 = c.r, end = c.d < 0 ? R0.r.pts[0] : R0.r.pts[R0.r.pts.length - 1], op = (this.ends.get(key(end)) || []).filter((q) => q[0] !== R0 && ok(q[0])); if (op.length) { const [q, d] = op[Math.floor(Math.random() * op.length)]; c.r = q; c.dir = d; c.d = d > 0 ? .01 : q.L - .01; } else { c.dir *= -1; c.d = c.d < 0 ? .01 : R0.L - .01; } c.i = 0; }
      const { r, l } = c.r; let i = c.i || 0; if (i >= l.length - 1 || l[i] > c.d) i = 0; while (i < l.length - 2 && l[i + 1] < c.d) i++; c.i = i; const a = r.pts[i], b = r.pts[i + 1], k = (c.d - l[i]) / Math.max(.01, l[i + 1] - l[i]), dx = (b[0] - a[0]) * c.dir, dz = (b[2] - a[2]) * c.dir, q = Math.hypot(dx, dz) || 1, off = r.lanes ? r.lanes[0] : Math.min(2.4, (r.w || 9) * .24), kd = c.van ? 'van' : 'car', vb = this.veh[kd]; if (n[kd] >= vb.max) continue;
      const ry = Math.atan2(-dz, dx); c.ry = c.ry == null ? ry : c.ry + angle(ry - c.ry) * Math.min(1, dt * 5); const gx = a[0] + (b[0] - a[0]) * k - dz / q * off, gz = a[2] + (b[2] - a[2]) * k + dx / q * off; c.x = c.x == null || Math.abs(c.x - gx) + Math.abs(c.z - gz) > 26 ? gx : c.x + (gx - c.x) * Math.min(1, dt * 8 + .02); c.z = c.z == null || Math.abs(c.z - gz) > 26 ? gz : c.z + (gz - c.z) * Math.min(1, dt * 8 + .02);
      vb.set(n[kd]++, dt ? c.x : gx, a[1] + (b[1] - a[1]) * k + .06, dt ? c.z : gz, c.ry, c.col);
    }
  }
  boats(dt, env) {
    const s = this.sim, act = s.ships.filter((q) => q.st === 'in' || (q.st === 'out' && q.onQuay && q.k < 9)); let ti = 0; for (const t of this.tugs) t.goal = null;
    for (const q of act) { const S = SHIPS[q.cls]; for (const e of [1, -1]) { const t = this.tugs[ti++]; if (!t) break; const c = Math.cos(q.ry), n = -Math.sin(q.ry), sd = q.st === 'in' ? 1 : -1, push = q.st === 'in' && q.k > .55; const ox = e * S.len * .34, oz = S.beam / 2 + (push ? 13 : 22); t.goal = { x: q.x + c * ox, z: q.z + n * ox + oz, ry: push ? Math.PI / 2 : q.ry, tight: 1 }; } }
    this.tugs.forEach((t, i) => { const g = t.goal || { ...this.home[i], ry: Math.PI }; this.sail(t, g, dt, 26, env); });
    const pq = s.ships.find((q) => q.st === 'in' && q.k < .6) || s.ships.find((q) => q.st === 'wait'); const g = pq ? { x: pq.x - 10, z: pq.z - SHIPS[pq.cls].beam / 2 - 16, ry: pq.ry } : { x: s.quay[0] - 150, z: 26, ry: Math.PI }; this.sail(this.pilot, g, dt, 34, env);
    for (const a of this.amb) { if (a.moor) { a.m.group.position.y = s.tide + Math.sin(this.t * .9 + a.a) * .12; a.m.group.rotation.x = Math.sin(this.t * .7 + a.a) * .04; a.m.update?.(dt, this.t, env); continue; } a.a += dt * a.sp * (env.storm > .5 ? .3 : 1); const x = a.w[0] + Math.cos(a.a) * a.w[2], z = a.w[1] + Math.sin(a.a) * a.w[3], r = Math.atan2(-Math.cos(a.a) * a.w[3], -Math.sin(a.a) * a.w[2]); a.m.group.position.set(x, s.tide + (this.env.waveAt?.(x, z, this.t) || 0) * .7, z); a.m.group.rotation.set(Math.sin(this.t * .8 + a.a) * .05 * (1 + env.wind * 2), r, 0, 'YXZ'); a.m.update?.(dt, this.t, env); this.env.addWake(a.id, wk(a, x, z, r, a.m.len, a.m.beam, .22)); }
  }
  sail(t, g, dt, vm, env) { const dx = g.x - t.x, dz = g.z - t.z, D = Math.hypot(dx, dz), v = Math.min(vm, D * 1.1); t.v += (v - t.v) * Math.min(1, dt * 1.6); if (D > .3) { const f = Math.min(1, t.v * dt / D); t.x += dx * f; t.z += dz * f; } const want = D > 14 ? Math.atan2(-dz, dx) : g.ry; t.ry += angle(want - t.ry) * Math.min(1, dt * 2.2); const p = t.m.group; p.position.set(t.x, this.sim.tide + (this.env.waveAt?.(t.x, t.z, this.t) || 0) * .6, t.z); p.rotation.set(Math.sin(this.t * 1.1 + t.x) * .025, t.ry, D > 14 ? .02 * t.v / vm : 0, 'YXZ'); t.m.update?.(dt, this.t, env); if (t.v > .8) this.env.addWake(t.id, wk(t, t.x, t.z, t.ry, t.m.len, t.m.beam, t.v / vm)); else this.env.removeWake(t.id); }
  dredging(dt, rdt, env) { // tarama gemisi: dolguda kum püskürtür, taramada kanalda dolaşır
    const d = this.dredger, D = this.dredgeShow; if (D) { d.m.group.visible = true; D.t += rdt; const p = D.p >= 0 ? PARCELS[D.p] : null, x = p ? (p.x0 + p.x1) / 2 + Math.sin(D.t * .3) * 18 : 120 - D.t * 16; if (!D.on) { D.on = 1; d.x = p ? x + 260 : 460; d.z = 240; } this.sail(d, D.t < 17 ? { x, z: p ? 62 : 128, ry: p ? Math.PI / 2 : Math.PI } : { x: d.x + 200, z: 420, ry: 0 }, rdt, 46, env); if (p && D.t > 3 && D.t < 16 && this.parK[D.p] < .5) this.puff(x + Math.sin(D.t * 5) * 40, 3, -40 - this.parK[D.p] * 120, 14, 1); if (D.t > 26) { this.dredgeShow = null; d.m.group.visible = false; this.env.removeWake('dredger'); } }
    d.m.setSpray?.(D && D.p >= 0 && D.t > 3 && D.t < 16 ? 1 : 0);
  }
  // Menü küçük resmi: gerçek modelin kendisi çizilir
  thumb(kind, level = 1, W = 240, H = 176) {
    this.th ??= new Map(); const key = kind + level + W; if (this.th.has(key)) return this.th.get(key);
    const sc = new THREE.Scene(), g = new THREE.Group(); sc.add(g); let r = 20;
    if (kind in BLOCKS) { g.add(createBlockGround(kind, level).group); const t = createRTG(RTG_TIER[level - 1], kind); t.setTrolley(-2); t.setHoist(8); g.add(t.group); const b = createBoxBatch(200); let i = 0; const S = BLOCKS[kind]; for (let a = 0; a < S.bays; a++) for (let q = 0; q < S.rows; q++) for (let k = 0; k < Math.max(1, S.tiers[level - 1] - ((a + q) % 2)); k++) { blockSlot(kind, a, q, k, V2); b.set(i, V2.x, V2.y, V2.z, 0, kind === 'reefer' ? 1 : kind === 'hazmat' ? 2 : 0, (a * 3 + q * 5 + k) % 8, i + .3); i++; } b.commit(); g.add(b.mesh); r = 34; }
    else if (kind === 'crane') { const c = createSTS(R.CRANE.tier[level]); c.setBoom(0); c.setTrolley(12); c.setHoist(16); g.add(c.group); r = [0, 40, 54, 70][R.CRANE.tier[level]]; g.position.y = -r * .74; g.position.z = -r * .1; r *= 1.12; }
    else if (kind === 'rail') { const c = createRailCrane(); g.add(c.group); r = 17; g.position.y = -9; } else if (kind === 'ship') { const s = createShip(level, 0, '', 1); g.add(s.group); r = s.len * .55; }
    else { const b = createBuilding(kind, level); g.add(b.group); r = { tower: 26 + level * 7, wind: 40 + level * 9, office: 20 + level * 4, lighthouse: 20, gate: 34, park: 12, garage: 19, workshop: 19, customs: 17, cfs: 26 }[kind] || 20; if (kind === 'tower' || kind === 'wind' || kind === 'lighthouse') g.position.y = -r * .55; }
    g.traverse((o) => { if (o.material && (o.material.blending === THREE.AdditiveBlending || (o.material.transparent && o.material.isShaderMaterial))) o.visible = false; }); if (!(kind in BLOCKS) && !['crane', 'rail', 'ship'].includes(kind)) { g.updateMatrixWorld(true); const bx = new THREE.Box3(), q = new THREE.Box3(); g.traverse((o) => { if (o.isMesh && o.visible) { o.geometry.computeBoundingBox(); q.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); bx.union(q); } }); const c = bx.getCenter(new THREE.Vector3()), z = bx.getSize(new THREE.Vector3()); g.position.sub(c); r = Math.max(z.y * .56, Math.hypot(z.x, z.z) * .4); this.thC = 1; } else this.thC = 0;
    sc.fog = this.scene.fog; const sun = new THREE.DirectionalLight('#FFFFFF', 1); sun.position.set(-3, 5.2, 3.3); sc.add(sun); const keep = ['sun', 'sky', 'gnd', 'rim', 'mist', 'cloud'].map((k) => [LOOK[k], LOOK[k].slice()]); LOOK.sun.set([1.16, 1.07, .93]); LOOK.sky.set([.62, .66, .88]); LOOK.gnd.set([.56, .47, .65]); LOOK.rim[3] = .5; LOOK.mist[3] = 0; LOOK.cloud[2] = 0;
    const hh = r * .74, hw = hh * W / H, cam = new THREE.OrthographicCamera(-hw, hw, hh, -hh, 1, 1200), ce = Math.cos(EL) * 500; cam.position.set(Math.sin(AZ) * ce, Math.sin(EL) * 500, Math.cos(AZ) * ce); cam.lookAt(0, this.thC ? 0 : r * .12, 0);
    const rt = new THREE.WebGLRenderTarget(W * 2, H * 2, { samples: 4, colorSpace: THREE.SRGBColorSpace }), n = U.uNight.value, w = U.uWet.value, old = this.r.getRenderTarget(), tm = this.r.toneMapping, sh = this.r.shadowMap.enabled; U.uNight.value = 0; U.uWet.value = 0; const cc = new THREE.Color(), ca = this.r.getClearAlpha(); this.r.getClearColor(cc); this.r.setClearColor(0, 0); this.r.toneMapping = THREE.NoToneMapping; this.r.setRenderTarget(rt); this.r.clear(); this.r.render(sc, cam); const px = new Uint8Array(W * H * 16); this.r.readRenderTargetPixels(rt, 0, 0, W * 2, H * 2, px); this.r.setRenderTarget(old); this.r.setClearColor(cc, ca); this.r.toneMapping = tm; for (const [k, v] of keep) k.set(v); U.uNight.value = n; U.uWet.value = w; rt.dispose();
    const cv = document.createElement('canvas'); cv.width = W * 2; cv.height = H * 2; const c = cv.getContext('2d'), im = c.createImageData(W * 2, H * 2); const enc = (v) => v; for (let y = 0; y < H * 2; y++) for (let x = 0; x < W * 2; x++) { const a = ((H * 2 - 1 - y) * W * 2 + x) * 4, b = (y * W * 2 + x) * 4; im.data[b] = enc(px[a]); im.data[b + 1] = enc(px[a + 1]); im.data[b + 2] = enc(px[a + 2]); im.data[b + 3] = px[a + 3]; } c.putImageData(im, 0, 0); const url = cv.toDataURL('image/png'); this.th.set(key, url); return url;
  }
  project(x, y, z, out) { V.set(x, y, z).project(this.cam); out.x = (V.x * .5 + .5) * this.w; out.y = (.5 - V.y * .5) * this.h; out.on = V.z < 1 && V.x > -1.1 && V.x < 1.1 && V.y > -1.1 && V.y < 1.1; return out; }
  detail() { this.land.setDetail?.({ low: 0, mid: 1, high: 2 }[this.quality]); }
  resize(w, h, dpr) { this.w = w; this.h = h; this.env.resize(w, h, dpr); }
}
const wk = (o, x, z, ry, len, beam, speed) => { const w = (o.wk ??= {}); w.x = x; w.z = z; w.ry = ry; w.len = len; w.beam = beam; w.speed = speed; return w; };
