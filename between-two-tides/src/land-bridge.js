// Asma köprü (batı boğazı). Taşıyıcı düzen gerçeğe uygundur:
//  · Ana kablo tabliyenin düzgün yayılı yükü altında PARABOL: y = y_dip + 4f(z/L)².  Sehim f = L·SAG (L = 280 m, SAG = 1/9).
//  · Kenar açıklıklar asılı DEĞİLDİR (I. Boğaziçi düzeni): tabliye ayaklara oturur, gergi kablosu kule başından ankraja düz iner. Kablonun yatay kuvveti kulenin iki yanında eşit kalır.
//  · Kablo yükü kule başındaki eyerle düşey olarak kuleye, uçta ağırlık tipi ankraj bloklarına aktarılır. Askı halatları düşeydir.
//  · Kule yüksekliği sehimden çıkar: tabliye + açıklık ortası pay + f. (specs.towerH = 150 bu açıklıkta sehim oranını 1/3,4 yapardı.)
import * as THREE from 'three';
import { BRIDGE } from './specs.js';
import { L, Mesher } from './land-util.js';
import { landMaterial, BR } from './land-mat.js';
import { heightAt } from './land-terrain.js';

export const SAG = 1 / 9;
const X = BRIDGE.x, ZN = BRIDGE.towerZ[0], ZS = BRIDGE.towerZ[1], ZM = (ZN + ZS) / 2, LEN = ZS - ZN, F = LEN * SAG, DECK = BRIDGE.deckY, CX = 14.5, NP = 24, PANEL = LEN / NP;
export const deckY = (z) => { const t = Math.max(0, 1 - Math.abs(z - ZM) / 200); return DECK + 1.6 * t * t * (3 - 2 * t); }; // hafif kambur
const DIP = deckY(ZM) + 3.4, SADDLE = DIP + F, TOP = SADDLE + 1.2;
const A_N = { z: BRIDGE.z0, y: DECK - .5, dir: -1 }, A_S = { z: BRIDGE.z1, y: DECK - .5, dir: 1 };     // gergi kablosunun ankraja girdiği nokta
const cableY = (z) => { if (z >= ZN && z <= ZS) return DIP + F * ((z - ZM) / (LEN / 2)) ** 2; const [t, a] = z < ZN ? [(ZN - z) / (ZN - A_N.z), A_N] : [(z - ZS) / (A_S.z - ZS), A_S]; return SADDLE + (a.y - SADDLE) * t - 1.3 * 4 * t * (1 - t); };
const payi = (z) => (z > ZN && z < ZS ? 4 * ((z - ZN) / LEN) * (1 - (z - ZN) / LEN) : 0);
const LAND_N = -298, LAND_S = 514, PIERS = [-268, -172, -134, -96, -58, 294, 328, 362, 396, 488];

const STEEL = '#E8ECEB', CONC = '#D9D4C7';
// Kabuk: iki kesit arası (kesit: [[x,y]...] saat yönü tersine, +z ucundan bakınca)
function prismZ(m, sec, z0, z1, y0, y1, caps = true) {
  const n = sec.length; for (let i = 0; i < n; i++) { const a = sec[i], b = sec[(i + 1) % n]; m.quad([b[0], b[1] + y1, z1], [a[0], a[1] + y1, z1], [a[0], a[1] + y0, z0], [b[0], b[1] + y0, z0]); }
  if (caps) for (const [z, y, s] of [[z1, y1, 1], [z0, y0, -1]]) for (let i = 1; i < n - 1; i++) { const a = [sec[0][0], sec[0][1] + y, z], b = [sec[i][0], sec[i][1] + y, z], c = [sec[i + 1][0], sec[i + 1][1] + y, z]; s > 0 ? m.tri(a, b, c) : m.tri(a, c, b); }
}
const WIDE = [[-11.6, 0], [-15.9, -1.2], [-10.6, -3.3], [10.6, -3.3], [15.9, -1.2], [11.6, 0]], NARROW = [[-11.6, 0], [-12.1, -.8], [-9, -3.3], [9, -3.3], [12.1, -.8], [11.6, 0]];
function deckPiece(m, z0, z1, wide) {
  const y0 = deckY(z0), y1 = deckY(z1), g = .06; m.kind(18).color(STEEL); prismZ(m, wide ? WIDE : NARROW, z0 + g, z1 - g, y0, y1);
  m.kind(0).color('#5F6467').quad([-11.4, y1 + .06, z1], [11.4, y1 + .06, z1], [11.4, y0 + .06, z0], [-11.4, y0 + .06, z0]); m.color('#F1EFE8');
  const ln = (x, w, a, b) => { const f = (z) => y0 + (y1 - y0) * (z - z0) / (z1 - z0) + .16; m.quad([x - w, f(b), b], [x + w, f(b), b], [x + w, f(a), a], [x - w, f(a), a]); };
  for (const s of [-1, 1]) { ln(s * 10.4, .1, z0, z1); ln(s * 1.3, .1, z0, z1); ln(s * 5.9, .09, z0 + 1.2, z0 + 1.2 + (z1 - z0) * .42); }
  const L_ = z1 - z0, zm = (z0 + z1) / 2, ym = (y0 + y1) / 2; m.color('#D9DCD9').box(.6, .95, L_, 0, ym, zm); for (const s of [-1, 1]) { m.box(.4, .95, L_, s * 11.45, ym, zm); m.kind(12).color('#C9CED0').box(.12, .12, L_, s * 11.45, ym + 1.2, zm, { faces: 5 }); m.kind(0).color('#D9DCD9'); if (wide) { m.kind(17).color('#C9C6BB').quad([s > 0 ? 11.7 : -15.4, y1 - .1, z1], [s > 0 ? 15.4 : -11.7, y1 - .1, z1], [s > 0 ? 15.4 : -11.7, y0 - .1, z0], [s > 0 ? 11.7 : -15.4, y0 - .1, z0]); m.kind(18).color(STEEL).box(3.8, .5, L_, s * 13.55, ym - .62, zm, { faces: 6 }); for (let k = 0; k < 4; k++) m.box(.1, 1.2, .1, s * 15.3, ym - .1, z0 + L_ * (k + .5) / 4, { faces: 4 }); m.box(.1, .1, L_, s * 15.3, ym + 1.1, zm, { faces: 5 }).box(.06, .06, L_, s * 15.3, ym + .55, zm, { faces: 5 }); m.kind(0).color('#D9DCD9'); } }
}

export function createBridge(ctx) {
  const { group, lights, roads, rb } = ctx, m = new Mesher({ verts: 40000, grow: true }), set = (t0, job = 0, t1 = 99, w = 0) => { m.growth(t0, t1, job); m.s = w; };
  m.at(X, 0, 0);
  // ---- 1: kesonlar ve ankrajlar ----
  const oct = (w, d, c) => [[-w / 2, d / 2 - c], [-w / 2, -d / 2 + c], [-w / 2 + c, -d / 2], [w / 2 - c, -d / 2], [w / 2, -d / 2 + c], [w / 2, d / 2 - c], [w / 2 - c, d / 2], [-w / 2 + c, d / 2]];
  const at = (P, x, z) => P.map(([a, b]) => [a + x, b + z]), scale = (P, k) => P.map(([a, b]) => [a * k, b * k]);
  for (const z of [ZN, ZS]) {
    set(0, 5); m.kind(17).color(CONC).prism(at(oct(54, 25, 9), 0, z), -27, 2.2, { top: 17 }); m.prism(at(oct(50, 21, 7.5), 0, z), 2.2, 4.6, { top: 17 }); set(.75); m.kind(11).color('#23292B'); for (let i = 0; i < 8; i++) for (const s of [-1, 1]) m.box(1.6, 3, .9, -15.4 + i * 4.4, -.6, z + s * 12.8, { faces: 7 }); m.kind(0).color('#F2B417'); for (const s of [-1, 1]) m.box(38, .35, .3, 0, 1.6, z + s * 12.6, { faces: 7 });
    for (const s of [-1, 1]) { set(.4, 5); m.kind(17).color(CONC).prism(at(oct(11, 13, 2), s * 17, z), 4.6, 8.2, { top: 17 }); }
  }
  for (const a of [A_N, A_S]) { // ağırlık ankrajı: yanlarda iki büyük kütle; kablo eğik yüzden girer, tabliye aralarından geçer
    const d = a.dir, g = Math.min(heightAt(X - 16, a.z + d * 4), heightAt(X + 16, a.z + d * 4), heightAt(X, a.z - d * 6)) - 7, P = [[-7, g], [30, g], [30, DECK - 3], [24, DECK + 2.6], [6, DECK + 4.4], [-1.5, DECK + 1.8], [-7, DECK - 9]];
    set(0, 4); m.kind(17).color(CONC); for (const s of [-1, 1]) { const x0 = s * 12.7, x1 = s * 21, q = (u, y, x) => [x, y, a.z + d * u]; for (let i = 0; i < P.length; i++) { const p = P[i], r = P[(i + 1) % P.length]; (s * d > 0) ? m.quad(q(p[0], p[1], x0), q(p[0], p[1], x1), q(r[0], r[1], x1), q(r[0], r[1], x0)) : m.quad(q(p[0], p[1], x1), q(p[0], p[1], x0), q(r[0], r[1], x0), q(r[0], r[1], x1)); }
      for (const [x, o] of [[x0, -s], [x1, s]]) for (let i = 1; i < P.length - 1; i++) { const A = q(P[0][0], P[0][1], x), B = q(P[i][0], P[i][1], x), C = q(P[i + 1][0], P[i + 1][1], x); (o * d < 0) ? m.tri(A, B, C) : m.tri(A, C, B); } }
    m.box(25.6, DECK - 6 - g, 9, 0, g, a.z + d * 14, { faces: 5 }); m.box(25.6, 2.6, 30, 0, DECK - 6.2, a.z + d * 12, { faces: 7 });
    set(.8); m.kind(18).color(STEEL); for (const s of [-1, 1]) m.box(2.6, 2.4, 5.5, s * CX, DECK - 1.6, a.z - d * .6, { faces: 7 }); // kablo girişi (yayılma eyeri mahfazası)
  }
  // ---- ayaklar (kenar açıklık ve yaklaşım viyadüğü) ----
  PIERS.forEach((z) => {
    const g = Math.min(heightAt(X - 8, z), heightAt(X + 8, z)), top = deckY(z) - 3.3, sea = g < -1; set(.5, 3); m.kind(17).color(CONC);
    if (sea) m.prism(at(oct(25, 11, 3), 0, z), Math.max(-27, g - 2), 3.2, { top: 17 }); else m.box(24, 5, 9, 0, g - 4, z);
    for (const s of [-1, 1]) m.prism(at(oct(3.4, 3.8, .7), s * 6.6, z), sea ? 3.2 : g, top - 2.8, { cap: false }); m.box(20.5, 1.3, 3.6, 0, top - 1.9, z, { faces: 7 }).box(16.6, 1.2, 3.4, 0, top - 3.1, z, { faces: 7 }); m.kind(11).color('#2A3033'); for (const s of [-1, 1]) m.box(1.6, .6, 1.6, s * 6.6, top - .6, z); if (top - g > 34) m.kind(17).color(CONC).box(10, 2.2, 2.6, 0, (top + Math.max(g, 0)) / 2, z, { faces: 7 });
  });
  // ---- 2: kuleler (tırmanan kalıpla yükselir) ----
  const legX = (y) => 17 - 2.5 * Math.min(1, (y - 8) / (TOP - 8)), legW = (y) => 1 - .24 * (y - 8) / (TOP - 8);
  for (const z of [ZN, ZS]) {
    set(1, 2); m.kind(18).color(STEEL); const NS = 14; for (const s of [-1, 1]) for (let i = 0; i < NS; i++) { const y0 = 8.2 + (TOP - 8.2) * i / NS, y1 = 8.2 + (TOP - 8.2) * (i + 1) / NS; m.prism(at(scale(oct(5, 7.4, .8), legW(y0)), s * legX(y0), z), y0, y1, { pts2: at(scale(oct(5, 7.4, .8), legW(y1)), s * legX(y1), z), cap: i === NS - 1, top: 18 }); }
    const beam = (yb, h) => { const x = legX(yb) - 1.4, t0 = 1 + (yb - 6) / (TOP - 6) * .96; set(t0, 2); m.kind(18).color(STEEL).box(2 * x, h, 4.6, 0, yb, z, { faces: 7 }); for (const s of [-1, 1]) for (const f of [-2.3, 2.3]) { const a = [s * (x - .9), yb, z + f], b = [s * (x - .9), yb - 3.6, z + f], c = [s * (x - 5), yb, z + f]; m.tri(a, b, c); m.tri(a, c, b); } for (const s of [-1, 1]) { const a = [s * (x - .9), yb - 3.6], c = [s * (x - 5), yb]; s > 0 ? m.quad([c[0], c[1], z - 2.3], [a[0], a[1], z - 2.3], [a[0], a[1], z + 2.3], [c[0], c[1], z + 2.3]) : m.quad([a[0], a[1], z - 2.3], [c[0], c[1], z - 2.3], [c[0], c[1], z + 2.3], [a[0], a[1], z + 2.3]); } };
    beam(DECK - 9.6, 5); beam(TOP - 6.4, 4.8); beam(30, 4.2); if (TOP > 125) beam((DECK + TOP) / 2, 4.6);
    set(1.96); for (const s of [-1, 1]) { const x = s * CX; m.kind(18).color('#D3D9D8').box(3.2, 2.6, 6.8, x, TOP - .3, z).box(2.2, 1.1, 8.6, x, TOP - .7, z); m.kind(12).color('#8C959A'); for (const e of [-3.2, 3.2]) { m.box(5.4, .1, .1, x, TOP + 1.05, z + e, { faces: 7 }); m.box(.1, .1, 6.4, x + (e > 0 ? 2.6 : -2.6), TOP + 1.05, z, { faces: 7 }); for (let i = -1; i <= 1; i++) m.box(.09, 1.1, .09, x + i * 2.6, TOP, z + e, { faces: 4 }); } m.cyl(.12, .06, 5.4, x, TOP + 2.3, z, 5); lights.push({ x: X + x, y: TOP + 8, z, kind: 2, t0: 1.97, phase: z > 0 ? 1.4 : 0, size: 6.5, hex: '#FF3020' }); }
    // kule vinci (yalnız kule yapımında)
    set(1.02, 0, 2.05); m.kind(12).color('#F2B417'); const cx = 25, H = TOP + 16; for (const a of [-1, 1]) for (const b of [-1, 1]) m.beam([cx + a, 4, z + b], [cx + a, H, z + b], .22); for (let y = 4; y < H - 3; y += 3) { m.beam([cx - 1, y, z - 1], [cx + 1, y + 3, z - 1], .14).beam([cx + 1, y, z + 1], [cx - 1, y + 3, z + 1], .14).beam([cx - 1, y, z + 1], [cx - 1, y + 3, z - 1], .14).beam([cx + 1, y, z - 1], [cx + 1, y + 3, z + 1], .14); } m.beam([cx + 14, H, z], [cx - 42, H, z], 1.1, 1.3).beam([cx, H + 7, z], [cx - 34, H + .6, z], .2).beam([cx, H + 7, z], [cx + 13, H + .6, z], .2).beam([cx, H, z], [cx, H + 7, z], .7); m.kind(0).color('#A9A69C').box(3.4, 3.2, 2.4, cx + 12.5, H - 3, z, { faces: 7 }); m.color('#F4F3EE').box(2, 2.4, 2, cx - 1.8, H - 2.6, z + 1.8, { faces: 7 }); m.kind(12).color('#4B5459').beam([cx - 26, H, z], [cx - 26, H - 30, z], .12);
  }
  // ---- 3: kedi yolu, ana kablolar, askılar ----
  const zs = []; for (let i = 0; i <= 10; i++) zs.push(A_N.z + (ZN - A_N.z) * i / 10); for (let i = 1; i <= 48; i++) zs.push(ZN + LEN * i / 48); for (let i = 1; i <= 10; i++) zs.push(ZS + (A_S.z - ZS) * i / 10); const zt = (z) => (z - A_N.z) / (A_S.z - A_N.z);
  for (const s of [-1, 1]) {
    const x = s * CX; let prev = null; const RR = .46, SEG = 8;
    for (let i = 0; i < zs.length; i++) { // kablo borusu
      const z = zs[i], y = cableY(z); set(2.3 + .5 * zt(z), 0, 99, payi(z)); m.kind(18, payi(z)).color('#F2F4F2'); const row = m.n; for (let k = 0; k <= SEG; k++) { const a = k / SEG * 6.28318; m.v(x + Math.cos(a) * RR, y + Math.sin(a) * RR, z, Math.cos(a), Math.sin(a), 0); } if (prev !== null) for (let k = 0; k < SEG; k++) { const a = prev + k, b = row + k; m.t(a, a + 1, b + 1).t(a, b + 1, b); } prev = row;
      if (i) { const z1 = zs[i - 1], y1 = cableY(z1); set(2.02 + .26 * zt(z), 0, 4.5, payi((z + z1) / 2)); m.kind(12, payi((z + z1) / 2)).color('#7C858A').quad([x - 1.9, y - 1.7, z], [x + 1.9, y - 1.7, z], [x + 1.9, y1 - 1.7, z1], [x - 1.9, y1 - 1.7, z1]).quad([x + 1.9, y - 1.75, z], [x - 1.9, y - 1.75, z], [x - 1.9, y1 - 1.75, z1], [x + 1.9, y1 - 1.75, z1]); for (const e of [-1.9, 1.9]) m.beam([x + e, y - .5, z], [x + e, y1 - .5, z1], .09); }
    }
    for (let i = 1; i < NP; i++) { // askı halatları (çift) ve kablo kelepçeleri
      const z = ZN + PANEL * i, w = payi(z), y = cableY(z), t = 2.84 + .13 * i / NP, yd = deckY(z) - .5; set(t, 0, 99, w); m.kind(18, w).color('#D5DBDA').box(1.5, 1.5, 1.3, x, y - .75, z, { faces: 7 }); m.kind(18, w).color('#EEF1EF'); for (const e of [-.3, .3]) m.box(.15, y - .7 - yd, .15, x, yd, z + e, { faces: 4 }); set(3.1 + Math.abs(i - NP / 2) / 12 * .8, 0, 99, w); m.kind(18, w).color('#C9CFCE').box(.9, .8, 1.4, x, yd - .2, z);
    }
  }
  // ---- 4: ana açıklık tabliyesi ortadan kulelere doğru asılır ----
  for (let i = 1; i < NP; i++) { const z = ZN + PANEL * i; set(3.02 + Math.abs(i - NP / 2) / (NP / 2) * .86, 1, 99, payi(z)); deckPiece(m, z - PANEL / 2, z + PANEL / 2, true); }
  // ---- 5: kule geçişleri, kenar açıklıklar, viyadükler ----
  set(4.02, 0); deckPiece(m, ZN - 6, ZN + PANEL / 2, false); deckPiece(m, ZS - PANEL / 2, ZS + 6, false);
  const run = (a, b, t0, t1) => { const n = Math.max(1, Math.round(Math.abs(b - a) / 12)); for (let i = 0; i < n; i++) { const p = a + (b - a) * i / n, q = a + (b - a) * (i + 1) / n; set(t0 + (t1 - t0) * i / n); deckPiece(m, Math.min(p, q), Math.max(p, q), false); } }; run(LAND_N, ZN - 6, 4.06, 4.72); run(LAND_S, ZS + 6, 4.06, 4.72);
  set(4.3); m.kind(17).color(CONC); for (const [z, d] of [[LAND_N, -1], [LAND_S, 1]]) m.box(25, 9, 7, 0, DECK - 9.2, z + d * 2.5, { faces: 5 });
  // tabliye lambaları
  for (let z = LAND_N + 14, i = 0; z < LAND_S - 6; z += PANEL * 2, i++) { const y = deckY(z), t = 4.74 + .16 * Math.abs(z - ZM) / 420; set(t); m.kind(18).color('#C9CED0').box(.22, 9, .22, 0, y + .9, z, { faces: 4 }); for (const s of [-1, 1]) { m.beam([0, y + 9.6, z], [s * 2.6, y + 10.2, z], .13); m.kind(6, 4).color('#FFD79A').box(1, .1, .4, s * 2.9, y + 10.1, z, { faces: 7 }); m.kind(18).color('#C9CED0'); lights.push({ x: X + s * 2.9, y: y + 10, z, kind: 1, t0: t, size: 2.6, hex: '#FFC57A' }); } }
  // kablo boyunca gece ışıkları
  for (const s of [-1, 1]) { for (let i = 1; i < NP * 2; i++) { const z = ZN + LEN * i / (NP * 2); lights.push({ x: X + s * CX, y: cableY(z) + .7, z, kind: 1, t0: 4.86 + .1 * Math.abs(z - ZM) / 140, size: 2.3, hex: '#FFF1D2' }); } for (const [a, t] of [[A_N, ZN], [A_S, ZS]]) for (let i = 1; i < 18; i++) { const z = t + (a.z - t) * i / 18; lights.push({ x: X + s * CX, y: cableY(z) + .7, z, kind: 1, t0: 4.96, size: 2.0, hex: '#FFF1D2' }); } for (const z of [ZN, ZS]) for (let y = DECK + 6; y < TOP - 4; y += 7) for (const e of [-1, 1]) lights.push({ x: X + s * legX(y), y, z: z + e * 4.2, kind: 1, t0: 4.92, size: 3.2, hex: '#CFE4FF' }); }
  m.at(0, 0, 0);
  const mesh = new THREE.Mesh(m.build(), landMaterial('bridge')); mesh.name = 'kopru'; mesh.receiveShadow = true; mesh.castShadow = false; mesh.frustumCulled = false; group.add(mesh);
  // ---- bağlantı yolu: şehir → tepe → köprü → yarımada ----
  const up = rb.ribbon([[-556, -446], [-592, -492], [-650, -520], [-712, -502], [-738, -452], [-706, -404], [-662, -372], [-641, -340], [-640, -318], [X, LAND_N - 2]], { w: 9.5, type: 2, step: 5, lift: .3 }), dn = rb.ribbon([[X, LAND_S + 2], [-640, 536], [-642, 566], [-672, 622], [-728, 690], [-770, 772], [-880, 862], [-1000, 1000], [-1180, 1190], [-1290, 1400], [-1500, 1640], [-1760, 1880], [-2100, 2250]], { w: 9.5, type: 2, step: 7, lift: .3 });
  const mid = []; for (let z = LAND_N; z <= LAND_S; z += 14) mid.push([X, deckY(z) + .1, z]); roads.push({ pts: [...up, ...mid, ...dn], w: 19, lanes: [3.6, 8], name: 'kopru', level: 1, bridge: 5 });

  function setBridge(stage, k = 1) {
    const p = stage <= 0 ? 0 : Math.min(5, stage - 1 + Math.min(1, Math.max(0, k)) + (k >= 1 ? 1e-3 : 0)); L.uBridge.value = p; mesh.visible = p > 0; const c = BR.uClamp.value, q = (a, b) => Math.min(1, Math.max(0, (p - a) / (b - a)));
    c[3] = -8 + 17 * q(0, .9); c[2] = 8 + (DECK + 6 - 8) * q(0, 1); c[1] = -4 + (DECK + 6) * q(.5, 1.9); c[0] = 8 + (TOP - 7) * q(1, 1.98); BR.uSag.value = 4.6 * (1 - q(3, 3.98));
    // gölge: yapım sürerken eksik parçaların gölgesi düşmesin
    mesh.castShadow = p >= 5;
  }
  setBridge(0); return { setBridge, mesh };
}
