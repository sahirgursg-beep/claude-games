// Şehrin simge yapıları: cami, saat kulesi, stadyum, TV kulesi, balıkçı limanı, deniz feneri, dönme dolap.
import * as THREE from 'three';
import { Mesher, noise2 } from './land-util.js';
import { landMaterial } from './land-mat.js';
import { heightAt } from './land-terrain.js';

const STONE = '#EAE2CE', LEAD = '#8FA3A6', WHITE = '#F6F3EA', GOLD = '#E0B03A';
const dome = (r, k = .92, n = 7) => Array.from({ length: n }, (_, i) => { const a = i / (n - 1) * Math.PI / 2; return [Math.cos(a) * r, Math.sin(a) * r * k]; });
const disc = (r, n) => Array.from({ length: n }, (_, i) => [Math.cos(i / n * 6.28318) * r, Math.sin(i / n * 6.28318) * r]);

export function mosque(m, lights, pad) {
  m.kind(9).color('#D8D0BC').box(46, 4.6, 40, 0, -4, 2, { faces: 5 });               // avlu tabanı
  const H = 10; m.kind(9).color(STONE).box(22, H, 22, 0, .6, -5, { top: 13 }); m.kind(1, 0).color(STONE).box(22.1, 5.4, 22.1, 0, 3.4, -5, { bay: 3.1, faces: 4, v0: 3 });
  m.kind(0).color(WHITE).box(23, .7, 23, 0, H + .3, -5, { faces: 7 });
  m.kind(9).color(STONE).prism(disc(9.8, 24).map(([a, b]) => [a, b - 5]), H + .8, H + 4, { smooth: true, cap: false }); m.kind(6, 1.1).color('#FFD79A'); for (let i = 0; i < 16; i++) { const a = (i + .5) / 16 * 6.283; m.box(.25, 1.7, .9, Math.cos(a) * 9.75, H + 1.6, -5 + Math.sin(a) * 9.75, { ry: -a, faces: 4 }); }
  m.kind(8).color(LEAD).lathe([[10.3, 0], ...dome(9.9)], 0, H + 4, -5, 28); for (const a of [-1, 1]) for (const b of [-1, 1]) { m.kind(9).color(STONE).cyl(2.6, 2.6, 1.8, a * 8.2, H + .8, -5 + b * 8.2, 12, { cap: false }); m.kind(8).color(LEAD).lathe(dome(2.8), a * 8.2, H + 2.5, -5 + b * 8.2, 14); }
  m.kind(12).color(GOLD).cyl(.16, .1, 3, 0, H + 13, -5, 6).lathe([[0, 0], [.5, .4], [0, .9]], 0, H + 14, -5, 8);
  // son cemaat yeri: sütunlar ve küçük kubbeler
  m.kind(0).color(WHITE); for (let i = 0; i < 6; i++) m.cyl(.42, .36, 4.6, -10 + i * 4, .6, 12.6, 8); m.box(22.6, .9, 6.6, 0, 5.2, 9.6, { faces: 7 }); m.kind(8).color(LEAD); for (let i = 0; i < 5; i++) m.lathe(dome(2), -8 + i * 4, 6, 9.6, 12);
  m.kind(0).color('#D9D2BF').prism(disc(3, 8).map(([a, b]) => [a - 0, b + 18]), .6, 1.5); m.kind(8).color(LEAD).lathe([[3.2, 0], [1.6, 1.3], [0, 2]], 0, 4.4, 18, 8); m.kind(0).color(WHITE); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; m.cyl(.14, .14, 3.4, Math.cos(a) * 2.7, 1.2, 18 + Math.sin(a) * 2.7, 5, { cap: false }); }
  // minare: kaide, gövde, şerefe, petek, külah
  const x = 13.4, z = 5; m.kind(9).color(STONE).box(4.2, 9, 4.2, x, .4, z).cyl(2.2, 1.5, 2.6, x, 9.4, z, 12, { cap: false }); m.kind(0).color('#F3EDDD').cyl(1.45, 1.3, 19, x, 12, z, 14, { cap: false }); m.lathe([[1.35, 0], [2.1, .9], [2.5, 1.5], [2.5, 2.5], [2.3, 2.5], [1.2, 2.5]], x, 30, z, 14); m.cyl(1.1, 1.05, 6.6, x, 32, z, 12, { cap: false });
  m.kind(8).color(LEAD).lathe([[1.5, 0], [1.25, .5], [.1, 8.4], [0, 8.6]], x, 38.4, z, 14); m.kind(12).color(GOLD).cyl(.1, .06, 1.8, x, 46.8, z, 5);
  if (lights) { const c = Math.cos(.12), s = Math.sin(.12); lights.push({ x: pad.x + x * c + z * s, y: pad.y + 33, z: pad.z - x * s + z * c, t0: 0, size: 4.5, hex: '#CFF3D8' }); }
}
export function clockTower(m) {
  m.kind(0).color('#D9D1BE').prism(disc(9.5, 24), -3, .3, { smooth: true, top: 13 }); m.kind(9).color('#DDD4BE').prism(disc(5.4, 8), .3, 1.4); m.color(STONE).box(4.6, 7.5, 4.6, 0, 1.4, 0).box(5.2, .6, 5.2, 0, 8.9, 0).box(3.7, 7.4, 3.7, 0, 9.5, 0).box(4.4, .6, 4.4, 0, 16.9, 0, { faces: 7 }).box(3.2, 3.4, 3.2, 0, 17.5, 0);
  m.kind(8).color('#5FA39A').lathe([[2.5, 0], [2.35, .9], [1.6, 2.3], [.5, 3.5], [.12, 5.6], [0, 6]], 0, 20.9, 0, 12); m.kind(6, .9).color('#FFF3D6'); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; const pts = disc(1.25, 14), cx = Math.sin(a) * 1.89, cz = Math.cos(a) * 1.89, o = m.v(cx, 14.2, cz, Math.sin(a), 0, Math.cos(a)); let p = -1; for (let k = 0; k <= 14; k++) { const [u, w] = pts[k % 14], j = m.v(cx + u * Math.cos(a), 14.2 + w, cz - u * Math.sin(a), Math.sin(a), 0, Math.cos(a)); if (k) m.t(o, p, j); p = j; } }
  m.kind(0).color('#26343B'); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, sx = Math.sin(a), cz = Math.cos(a); m.beam([sx * 1.95, 14.2, cz * 1.95], [sx * 1.95 + cz * .5, 15, cz * 1.95 - sx * .5], .13).beam([sx * 1.95, 14.2, cz * 1.95], [sx * 1.95 - cz * .75, 14.1, cz * 1.95 + sx * .75], .13); }
  m.kind(1, 2).color(STONE).box(1.6, 3, .2, 0, 1.4, 2.35, { faces: 4 });
}
// Elips halka: prof = [[içten uzaklık, y]...]
function ellRing(m, rx, rz, prof, seg = 48) {
  const n = prof.length, b0 = m.n; for (let i = 0; i <= seg; i++) { const a = i / seg * 6.28318, c = Math.cos(a), s = Math.sin(a); for (let j = 0; j < n; j++) { const p = prof[Math.max(0, j - 1)], q = prof[Math.min(n - 1, j + 1)]; let nr = -(q[1] - p[1]), ny = q[0] - p[0]; const l = Math.hypot(nr, ny) || 1; nr /= l; ny /= l; m.v(c * (rx + prof[j][0]), prof[j][1], s * (rz + prof[j][0]), c * nr, ny, s * nr, i * 3.1, prof[j][0]); } }
  for (let i = 0; i < seg; i++) for (let j = 0; j < n - 1; j++) { const a = b0 + i * n + j, b = a + n; m.t(a, b + 1, a + 1).t(a, b, b + 1); } return m;
}
export function stadium(m) {
  m.kind(0); const rx = 41, rz = 29; for (let i = 0; i < 9; i++) { m.color(i % 2 ? '#6FA04A' : '#7FB257'); const x0 = -36 + i * 8; m.quad([x0, .5, 23], [x0 + 8, .5, 23], [x0 + 8, .5, -23], [x0, .5, -23]); } m.color('#C9573B').quad([-46, .42, 33], [46, .42, 33], [46, .42, -33], [-46, .42, -33]);
  m.color('#F4F3EE'); for (const x of [-34, 0, 34]) m.box(.4, .1, 42, x, .5, 0, { faces: 1 }); for (const z of [-21, 21]) m.box(68, .1, .4, 0, .5, z, { faces: 1 });
  for (const [a, b, h0, h1, col] of [[0, 11, 1.4, 7, '#F0781E'], [12, 24, 9, 18, '#17767C']]) { m.kind(15).color(col); ellRing(m, rx, rz, [[a, h0], [b, h1]]); } m.kind(0).color('#E9E4D6'); ellRing(m, rx, rz, [[0, .3], [0, 1.4]]); ellRing(m, rx, rz, [[11, 7], [12, 7], [12, 7.02], [12, 9]]);
  m.kind(0).color('#F6F4EE'); ellRing(m, rx, rz, [[9.5, 23.6], [18, 24.8], [27, 23.2], [28.6, 21.6]]); m.color('#DAD5C6'); ellRing(m, rx, rz, [[28.4, 21.4], [26, 22.4], [18, 24], [9.5, 23.2]]); // çatı halkası
  m.kind(5, 4).color('#EDE8DB'); { const pr = [[26, 0], [26, 18.4]]; const seg = 48; for (let i = 0; i < seg; i++) { const a = i / seg * 6.28318, b = (i + 1) / seg * 6.28318, A = [Math.cos(a) * (rx + 26), Math.sin(a) * (rz + 26)], B = [Math.cos(b) * (rx + 26), Math.sin(b) * (rz + 26)], w = Math.hypot(A[0] - B[0], A[1] - B[1]); m.quad([B[0], -2, B[1]], [A[0], -2, A[1]], [A[0], pr[1][1], A[1]], [B[0], pr[1][1], B[1]], [i * w, -2, i * w + w, 18.4]); } }
  m.kind(0).color('#F6F4EE'); for (let i = 0; i < 48; i += 2) { const a = i / 48 * 6.28318, c = Math.cos(a), s = Math.sin(a); m.beam([c * (rx + 27), -1, s * (rz + 27)], [c * (rx + 29.4), 23.5, s * (rz + 29.4)], .8, .5); }
}
export function tvTower(m) {
  m.kind(17).color('#E6E1D4').box(26, 8, 22, 0, -6, 0); m.lathe([[7, 0], [4.4, 10], [3.1, 30], [2.4, 76]], 0, 0, 0, 16); m.kind(3, 3).color('#7FA9B2').lathe([[2.6, 0], [8.6, 5], [9, 8.4]], 0, 74, 0, 24); m.kind(0).color(WHITE).lathe([[9.2, 0], [9.2, 1.2], [5, 2.6], [4.4, 6], [2, 7.2], [1.2, 8]], 0, 82.2, 0, 24); m.kind(0); for (let i = 0; i < 5; i++) m.color(i % 2 ? '#F4F3EE' : '#E33B2E').cyl(1.1 - i * .18, .95 - i * .18, 6, 0, 90 + i * 6, 0, 8, { cap: false });
}

// ---- Balıkçı limanı: rıhtım, taş dalgakıran, iskeleler, fenerler ----
export function harbour(m, ctx) {
  const { lights, moorings, rocks } = ctx; m.growth(0, 99, -20).kind(9).color('#D8D0BC');
  // kıyı rıhtımı
  m.box(142, 8, 20, -478, -5.4, -229, { faces: 5, top: 13 }); m.kind(0).color('#F1ECDF').box(142.4, .35, .9, -478, 2.55, -219.4); m.kind(9).color('#CFC7B3').box(142, 1.8, .6, -478, 2.4, -238.6);
  m.kind(0).color('#26343B'); for (let x = -544; x < -410; x += 9) m.cyl(.26, .34, .75, x, 2.9, -219.6, 6);
  for (const [x, c] of [[-528, '#3E7C9C'], [-517, '#F2B417'], [-506, '#C9573B'], [-440, '#4B8A63'], [-429, '#3E7C9C']]) { m.kind(1, x).color(WHITE).box(7.6, 3, 5, x, 2.55, -233.2, { bay: 3.1, faces: 4 }); m.kind(15).color(c).gable(7.6, 5, 1.5, x, 5.55, -233.2, { wall: [WHITE, 0], e: .4, kindR: 15 }); } // ağ barınakları
  m.kind(0); for (let i = 0; i < 9; i++) { const x = -492 + i * 5; m.color(['#F0781E', '#F4F3EE', '#149AA0'][i % 3]).lathe([[1.9, 0], [.12, .9], [0, 1]], x, 4.8, -230 + (i % 2) * 3, 8); m.color('#F4F3EE').cyl(.06, .06, 2.3, x, 2.55, -230 + (i % 2) * 3, 4, { cap: false }); } // rıhtım kahvesi şemsiyeleri
  // ahşap iskeleler
  for (const x of [-524, -490, -456]) {
    m.kind(15).color('#C9BC9F').box(2.6, .3, 40, x, 1.75, -199.6, { faces: 7 }); m.kind(15).color('#8E8772'); for (let z = -216; z <= -180; z += 6) for (const s of [-1.15, 1.15]) m.cyl(.2, .2, 7.5, x + s, -5, z, 6); lights.push({ x, y: 4.6, z: -181, t0: 0, size: 2, hex: '#FFCF8C' }); m.kind(0).color('#F4F3EE').cyl(.07, .07, 2.7, x, 2, -181, 5);
    for (let k = 0; k < 6; k++) for (const s of [-1, 1]) moorings.push({ x: x + s * 7.6, z: -211 + k * 6, ry: s > 0 ? 0 : Math.PI });
  }
  // dalgakıranlar: yumuşak kesitli taş yığını, üstünde beton yol
  for (const [pts, col] of [[[[-588, -170], [-562, -146], [-528, -131], [-488, -126], [-456, -132]], '#E33B2E'], [[[-392, -228], [-393, -196], [-403, -170], [-425, -155]], '#2C9A57']]) {
    const P = []; for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < 9; k++) { const t = k / 9, a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(pts.length - 1, i + 2)], f = (q) => .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t); P.push([f(0), f(1)]); } P.push(pts[pts.length - 1]);
    const prof = [[-15, -9], [-9, -3.4], [-5.2, .6], [-3.2, 2.9], [3.2, 2.9], [5.2, .6], [9, -3.4], [15, -9]], rows = []; m.kind(14).color('#C9C4B4');
    P.forEach((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]; let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz); dx /= l; dz /= l; rows.push(prof.map(([o, y], j) => { const e = j === 0 || j === 7 ? 0 : 1, n = noise2(p[0] / 4 + j * 9, p[1] / 4) * .8 * e; const nx = -dz, nz = dx, sl = o < -4 ? -1 : o > 4 ? 1 : 0; return m.v(p[0] + nx * (o + n), y + n * .5, p[1] + nz * (o + n), nx * sl * .6, .8, nz * sl * .6); })); if (i % 1 === 0) for (const s of [-1, 1]) for (let q = 0; q < 2; q++) { const o = s * (4.6 + q * 2.7 + noise2(i * 3.3, q + s) * .9); rocks.push({ x: p[0] - dz * o, z: p[1] + dx * o, y: 1.5 - q * 2, s: 1.25 + Math.abs(noise2(i * 1.7, q * 5 + s)) * .9 }); } });
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < 7; j++) { const a = rows[i][j], b = rows[i + 1][j], c = rows[i + 1][j + 1], d = rows[i][j + 1]; m.t(a, c, b).t(a, d, c); }
    m.kind(17).color('#DDD8CA'); for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1]; const yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]); m.box(Math.hypot(b[0] - a[0], b[1] - a[1]) + .4, .5, 3.4, (a[0] + b[0]) / 2, 2.8, (a[1] + b[1]) / 2, { ry: yaw }); }
    const e = P[P.length - 1]; for (let k = 0; k < 11; k++) { const a = k / 11 * 6.28; rocks.push({ x: e[0] + Math.cos(a) * 5.6, z: e[1] + Math.sin(a) * 5.6, y: .6, s: 1.8 }); } m.kind(17).color('#DDD8CA').cyl(5, 4.2, 9, e[0], -5.6, e[1], 16); m.kind(0).color(col).cyl(.95, .75, 4.6, e[0], 3.4, e[1], 12).cyl(1.3, 1.3, .25, e[0], 8, e[1], 12); m.kind(6, 3).color(col).cyl(.5, .5, .9, e[0], 8.25, e[1], 10); m.kind(0).color(WHITE).cyl(.96, .9, .9, e[0], 5, e[1], 12, { cap: false }); lights.push({ x: e[0], y: 8.8, z: e[1], kind: 3, phase: pts.length, size: 5, hex: col });
  }
}
export const LIGHTHOUSE = { x: -884, z: -188, y: 0 };
export function lighthouse(m, ctx) {
  const { x, z } = LIGHTHOUSE, y = heightAt(x, z); LIGHTHOUSE.y = y + 27.6; m.growth(0, 99, y - 6).at(x, y, z, .5); m.kind(9).color('#DAD2BD').prism(disc(9, 20), -5, .8, { smooth: true, top: 13 }); m.kind(0).color(WHITE).lathe([[3.3, 0], [2.7, 8], [2.2, 17], [2.05, 24]], 0, .8, 0, 20); m.color('#D8362F'); for (const [a, b, r0, r1] of [[6, 10, 2.93, 2.63], [15, 19, 2.36, 2.18]]) m.cyl(r0, r1, b - a, 0, .8 + a, 0, 20, { cap: false });
  m.color(WHITE).cyl(2.2, 3.1, .8, 0, 24.4, 0, 18).cyl(3.1, 3.1, .3, 0, 25.2, 0, 18); m.kind(12).color('#4B5459'); for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283; m.box(.07, 1.1, .07, Math.cos(a) * 2.95, 25.5, Math.sin(a) * 2.95, { faces: 4 }); } m.kind(6, 5).color('#FFE9B8').cyl(1.15, 1.15, 2.6, 0, 25.6, 0, 12); m.kind(0).color('#D8362F').lathe([[1.9, 0], [1.5, .7], [.3, 1.7], [0, 2.4]], 0, 28.2, 0, 14); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; m.box(.1, 2.7, .1, Math.cos(a) * 1.5, 25.5, Math.sin(a) * 1.5, { faces: 4 }); }
  m.kind(1, 2).color(WHITE).box(10.4, 3.2, 6.4, 9.5, .6, -1, { bay: 3.1, faces: 4 }); m.kind(4).color('#C4714F').hip(10.4, 6.4, 1.8, 9.5, 3.8, -1); m.at(0, 0, 0); ctx.lights.push({ x, y: LIGHTHOUSE.y, z, kind: 3, phase: 0, size: 14, hex: '#FFF0C8' });
}

// ---- Dönme dolap: gövde + dönen çark ----
export function ferrisWheel(group, lights) {
  const X = -374, Z = -234.5, R = 21, y = heightAt(X, Z), Y = y + R + 4.5, w = new Mesher({ verts: 9000, grow: true }); w.growth(4.6, 99, -4); w.kind(18).color('#F6F4EE'); const n = 24, P = (a, r, z) => [Math.cos(a) * r, Math.sin(a) * r, z];
  for (let i = 0; i < n; i++) { const a = i / n * 6.28318, b = (i + 1) / n * 6.28318; for (const z of [-1.7, 1.7]) { w.beam(P(a, R, z), P(b, R, z), .42); w.beam(P(a, R - 2, z), P(b, R - 2, z), .26); w.beam([0, 0, z * .7], P(a, R, z), .14); w.beam(P(a, R - 2, z), P(b, R, z), .16); } w.beam(P(a, R, -1.7), P(a, R, 1.7), .3); }
  w.kind(0); const COL = ['#F0781E', '#F4B619', '#6C3FA6', '#2C9A57', '#D8362F', '#149AA0']; for (let i = 0; i < n; i++) { const a = i / n * 6.28318, [x, q] = P(a, R + .4, 0); w.color(COL[i % 6]).lathe([[0, -1.35], [.9, -1.1], [1.3, 0], [.9, 1.1], [0, 1.35]], x, q, 0, 9); } w.kind(18).color('#F0781E').cyl(1.6, 1.6, .01, 0, 0, 0, 4);
  w.color('#F6F4EE'); { let p = -1; for (let i = 0; i <= 14; i++) { const a = i / 14 * 6.28318, j = w.v(Math.cos(a) * 1.5, Math.sin(a) * 1.5, -2.6, Math.cos(a), Math.sin(a), 0); w.v(Math.cos(a) * 1.5, Math.sin(a) * 1.5, 2.6, Math.cos(a), Math.sin(a), 0); if (i) w.t(p, j, j + 1).t(p, j + 1, p + 1); p = j; } }
  const wheel = new THREE.Mesh(w.build(), landMaterial('city')); wheel.position.set(X, Y, Z); wheel.castShadow = true; wheel.name = 'donmedolap'; group.add(wheel);
  for (let i = 0; i < n * 2; i++) { const a = i / n / 2 * 6.28318; lights.push({ x: X + Math.cos(a) * R, y: Y + Math.sin(a) * R, z: Z + 2.2, t0: 4.9, size: 1.7, hex: COL[i % 6] }); }
  const base = (m) => { m.growth(4.6, 99, y - 4).at(X, y, Z); m.kind(18).color('#F6F4EE'); for (const s of [-1, 1]) { for (const q of [-1, 1]) m.beam([q * 11, 0, s * 5.2], [0, R + 4.5, s * 2.9], 1, .8); m.beam([-5.6, 11.8, s * 4.1], [5.6, 11.8, s * 4.1], .5); } m.kind(17).color('#DDD8CA').box(30, 1.2, 13, 0, -.8, 0); m.kind(0).color('#F0781E').box(9, .5, 4, 0, 3.4, 5.6, { faces: 7 }); m.kind(1, 4).color(WHITE).box(6.6, 3, 2.6, 0, .4, 5.6, { bay: 3.1, faces: 4 }); m.at(0, 0, 0); };
  return { wheel, base };
}

// Fenerin dönen ışık huzmesi (gece görünür)
export function lighthouseBeam(group) {
  const p = [], c = [], n = 10; for (const s of [1, -1]) for (let i = 0; i < n; i++) { const a = i / n * 6.28318, b = (i + 1) / n * 6.28318, R = 15, D = 420; p.push(s * 1, Math.sin(a) * .7, Math.cos(a) * .7, s * D, Math.sin(a) * R - 8, Math.cos(a) * R, s * D, Math.sin(b) * R - 8, Math.cos(b) * R, s * 1, Math.sin(a) * .7, Math.cos(a) * .7, s * D, Math.sin(b) * R - 8, Math.cos(b) * R, s * 1, Math.sin(b) * .7, Math.cos(b) * .7); for (const k of [1, 0, 0, 1, 0, 1]) c.push(k, k * .92, k * .72); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); m.position.set(LIGHTHOUSE.x, LIGHTHOUSE.y, LIGHTHOUSE.z); m.name = 'fener-huzme'; m.visible = false; m.renderOrder = 6; group.add(m); return m;
}
