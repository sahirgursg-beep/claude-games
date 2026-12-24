// Şehir: kıvrımlı sokak ızgarası, evler → apartmanlar → kuleler. Her yapının beliriş (T0) ve kayboluş (T1) seviyesi vardır.
import * as THREE from 'three';
import { rng, clamp, lerp } from './kit.js';
import { L, Mesher, noise2, sstep, growDepth, rgb } from './land-util.js';
import { landMaterial } from './land-mat.js';
import { heightAt, slopeAt, PADS } from './land-terrain.js';
import { stadium, mosque, clockTower, tvTower, harbour, lighthouse } from './land-marks.js';

const VILLAGE = { x: -470, z: -300 }, CBD = { x: 20, z: -430 };
// Sokak çizgileri (bükülmeden önce). Köyde sık, dışarıda seyrek.
const US = [-556, -512, -466, -420, -372, -300, -222, -146, -70, 12, 96, 178, 262, 344, 430, 512, 606, 690, 776, 866];
const VS = [-266, -309, -352, -398, -446, -496, -546, -598, -652, -708, -766, -826];
const AVU = new Set([5, 8, 11, 14, 17]), AVV = new Set([2, 5, 8]);          // caddeler (işaretli, ağaçlı)
const wU = (i) => (AVU.has(i) ? 14 : i < 4 ? 6.4 : 7.6), wV = (j) => (j === 0 ? 4 : AVV.has(j) ? 14 : 7.4);

// Düz (u,v) → dünya: sokaklar hafif kıvrılır
export function warp(u, v) {
  const k = clamp((-266 - v) / 110), vil = sstep(-340, -420, u); return [u + k * (15 * Math.sin(v / 92 + u / 410) + 7 * Math.sin(v / 37 + u / 60) * (.35 + vil)), v + k * (17 * Math.sin(u / 165 + .6) + 8 * Math.sin(u / 66 + v / 160) * (.7 + vil))];
}
// Bir yerin şehirleştiği seviye (kırsal ağaçlar o seviyede kalkar)
export function townTime(x, z) {
  const d = Math.hypot((x - VILLAGE.x) * .92, (z - VILLAGE.z) * 1.35), g = Math.hypot((x + 70) * 1.1, (z + 285) * 1.6);
  let t = d < 128 ? .4 : 1.2 + ((d - 128) / 66) ** .83; t = Math.min(t, 2.6 + (g / 62) ** .9); return t + sstep(-560, -860, z) * 2.2 + (d < 128 ? 0 : noise2(x / 130, z / 130) * 1.5);
}

// ---- Ev modelleri (yerel: +z ön cephe, taban y=0, altı 3.5 m taş temel) ----
const WALL = '#FBF8F0', ROOF = '#E8703E', TRIM = '#F6F3EA';
function houses() {
  const out = [], mk = (f) => { const m = new Mesher({ verts: 600 }); f(m); out.push(m.build()); };
  const base = (m, w, d, x = 0, z = 0) => { m.kind(9, 3).color('#CFC7B4').box(w + .3, 3.8, d + .3, x, -3.6, z, { faces: 4 }); };
  const wall = (m, w, h, d, x = 0, z = 0, y = 0) => m.kind(1, x * 3 + z + 1).color(WALL, 1).box(w, h, d, x, y, z, { bay: 3.1, faces: 4, v0: y });
  const chim = (m, x, y, z) => { m.kind(0).color(TRIM).box(.8, 1.7, .8, x, y, z); m.color(ROOF).box(1.05, .22, 1.05, x, y + 1.7, z); };
  // 0: iki katlı, kırma çatılı, ön balkon
  mk((m) => { base(m, 10, 9); wall(m, 10, 6, 9); m.kind(4, 1).color(ROOF).hip(10, 9, 2.5, 0, 6, 0, { e: .8 }); m.kind(0).color(TRIM).box(4, 1.05, 1.3, 1.5, 2.95, 5.1); m.box(.2, 3, .2, -.3, 0, 5.6, { faces: 4 }).box(.2, 3, .2, 3.3, 0, 5.6, { faces: 4 }); chim(m, -2.6, 6.9, -1.5); });
  // 1: beşik çatı + tek katlı yan kanat
  mk((m) => { base(m, 10.4, 8.2); wall(m, 10.4, 6, 8.2); m.kind(4, 2).color(ROOF).gable(10.4, 8.2, 2.7, 0, 6, 0, { wall: [WALL, 1] }); base(m, 5, 6.4, 7.6, -.6); wall(m, 5, 3, 6.4, 7.6, -.6); m.kind(4, 5).color(ROOF).gable(5.4, 6.4, 1.6, 7.4, 3, -.6, { wall: [WALL, 1] }); chim(m, 3, 7, 1.6); });
  // 2: Ege küpü: düz damlı beyaz ev, taraça, dış merdiven, pergola
  mk((m) => { base(m, 10, 9); wall(m, 6.4, 6.2, 8.4, -1.8, -.2); wall(m, 4.6, 3.1, 8.8, 3.6, 0); m.kind(13).color('#FFF3DC').box(6, .1, 8, -1.8, 6.05, -.2, { faces: 1 }).box(4.3, .1, 8.4, 3.6, 3.0, 0, { faces: 1 });
    m.kind(0).color(WALL, 1); for (const [w, d, x, z, y] of [[6.5, .3, -1.8, 3.9, 6.2], [6.5, .3, -1.8, -4.3, 6.2], [.3, 8.4, -4.9, -.2, 6.2], [.3, 8.4, 1.3, -.2, 6.2], [4.6, .3, 3.6, 4.3, 3.1], [.3, 8.8, 5.75, 0, 3.1]]) m.box(w, .75, d, x, y - .02, z); for (let i = 0; i < 4; i++) m.box(1.1, .8 + i * .78, 1.35, 6.5, 0, 3.4 - i * 1.35); m.color('#5E93A8').box(4.2, .14, 4.4, 3.6, 5.3, 1.9, { faces: 7 }).box(.18, 2.3, .18, 5.5, 3.1, 3.8, { faces: 4 }).box(.18, 2.3, .18, 5.5, 3.1, 0, { faces: 4 }); });
  // 3: L planlı, iki beşik çatı
  mk((m) => { base(m, 12.6, 7); wall(m, 12.6, 6, 7, 0, -2); m.kind(4, 3).color(ROOF).gable(12.6, 7, 2.3, 0, 6, -2, { wall: [WALL, 1] }); base(m, 6.4, 6, -3, 4); wall(m, 6.4, 6, 6, -3, 4); m.kind(4, 4).color(ROOF).gable(7.2, 6.4, 2.1, -3, 6, 3.2, { ry: Math.PI / 2, wall: [WALL, 1] }); m.kind(0).color(TRIM).box(5.6, .25, 3, 3.2, 2.9, 3); m.box(.22, 2.9, .22, 5.7, 0, 4.2, { faces: 4 }).box(.22, 2.9, .22, .6, 0, 4.2, { faces: 4 }); chim(m, 4, 6.8, -2.8); });
  // 4: üç katlı, cumbalı eski ev
  mk((m) => { base(m, 7.8, 10); wall(m, 7.8, 9, 10); m.kind(1, 9).color(WALL, 1).box(4.4, 5.6, 1.2, 0, 3.05, 5.5, { faces: 4, v0: 3.05, bay: 4.4 }); m.kind(4, 7).color(ROOF).hip(7.8, 10, 2.3, 0, 9, 0, { e: .9 }); m.kind(4, 7).hip(4.4, 1.6, .7, 0, 8.7, 5.4, { e: .35 }); m.kind(0).color('#E7DCC4').box(4.7, .25, 1.4, 0, 2.85, 5.5); chim(m, 2, 9.8, -2.5); });
  return out;
}
// ---- Apartmanlar ----
function midrises() {
  const out = [], mk = (f) => { const m = new Mesher({ verts: 1500 }); f(m); out.push(m.build()); };
  const body = (m, w, h, d, x = 0, z = 0, y0 = 0, kind = 2, bay = 3.5) => m.kind(kind, x + z * 2 + 1).color(WALL, 1).box(w, h, d, x, y0, z, { bay, faces: 4, v0: y0 }), base = (m, w, d, x = 0, z = 0) => m.kind(17).color('#C9C3B3').box(w + .3, 4.2, d + .3, x, -4, z, { faces: 4 });
  const balc = (m, xs, w, fl, n, z, dep = 1.4, col = TRIM, mask = 0) => { m.kind(0).color(col, mask); for (let j = 1; j < n; j++) for (const x of xs) m.box(w, 1.05, dep, x, j * fl - .05, z + dep / 2 * Math.sign(z), { faces: 7 }); };
  const flat = (m, w, h, d, x = 0, z = 0) => { m.kind(13).color('#F1E4CC').box(w - .5, .1, d - .5, x, h - .25, z, { faces: 1 }); m.kind(0).color(TRIM); for (const [a, b, c, e] of [[w + .3, .35, 0, d / 2], [w + .3, .35, 0, -d / 2], [.35, d, w / 2, 0], [.35, d, -w / 2, 0]]) m.box(a, .9, b, x + c, h - .15, z + e); };
  // 0: beş kat, kiremit kırma çatı, boydan balkon
  mk((m) => { base(m, 21.6, 13); body(m, 21.6, 15.5, 13); balc(m, [-5.4, 5.4], 7.4, 3.1, 5, 6.5); balc(m, [0], 8, 3.1, 5, -6.5); m.kind(4, 1).color(ROOF).hip(21.6, 13, 3, 0, 15.5, 0, { e: 1 }); m.kind(0).color(TRIM).box(1, 1.8, 1, 4, 16.4, 2).box(1, 1.8, 1, -5, 16.4, -2); });
  // 1: altı kat, düz dam + geri çekilmiş çatı katı, köşe balkonları
  mk((m) => { base(m, 18, 14); body(m, 18, 18.6, 14); balc(m, [-6.6, 6.6], 5.2, 3.1, 6, 7, 1.7); flat(m, 18, 18.6, 14); body(m, 11.2, 3.1, 8, 0, -1, 18.6); flat(m, 11.2, 21.7, 8, 0, -1); m.kind(12).color('#C9CED0').cyl(.7, .7, 1.7, 6, 18.6, -4, 8); m.kind(0).color('#26343B').quad([-7, 19.1, 4.8], [-3, 19.1, 4.8], [-3, 20.2, 3], [-7, 20.2, 3]); });
  // 2: dört kat, altı dükkân, kiremit çatı
  mk((m) => { base(m, 23, 12); m.kind(7, 5).color('#EFE8D9').box(23, 4.2, 12, 0, 0, 0, { bay: 4.6, faces: 4 }); m.kind(2, 3).color(WALL, 1).box(23, 9.3, 12.6, 0, 4.2, 0, { bay: 3.5, faces: 6, v0: 0 }); m.kind(0).color(TRIM); for (let j = 1; j < 3; j++) for (const x of [-7, 0, 7]) m.box(3.4, 1.05, 1.2, x, 4.15 + j * 3.1, 6.9, { faces: 7 }); m.kind(4, 4).color(ROOF).hip(23, 12.6, 2.7, 0, 13.5, 0, { e: .8 }); });
  // 3: sekiz katlı blok, dikey balkon sıraları
  mk((m) => { base(m, 25, 14); body(m, 25, 24.8, 14); balc(m, [-9, 0, 9], 4.6, 3.1, 8, 7, 1.5); m.color('#E8E2D3'); for (const x of [-4.6, 4.6]) m.box(.5, 24.8, 1.5, x, 0, 7.7); flat(m, 25, 24.8, 14); m.kind(17).color('#DCD6C8').box(6, 3.2, 5, 3, 24.8, -2); });
  // 4: köşe yapısı (L), dükkânlı
  mk((m) => { base(m, 22, 12, 0, -3); m.kind(7, 2).color('#EFE8D9').box(22, 4.2, 12, 0, 0, -3, { bay: 4.6, faces: 4 }).box(12, 4.2, 10, -5, 0, 7.4, { bay: 4.6, faces: 4 }); m.kind(2, 6).color(WALL, 1).box(22, 15.5, 12, 0, 4.2, -3, { bay: 3.5, faces: 4 }).box(12, 12.4, 10, -5, 4.2, 7.4, { bay: 3.5, faces: 4 }); flat(m, 22, 19.7, 12, 0, -3); flat(m, 12, 16.6, 10, -5, 7.4); balc(m, [5.5], 7, 3.1, 1, 3); m.kind(0).color(TRIM); for (let j = 1; j < 5; j++) m.box(7.4, 1.05, 1.3, 5.6, 4.15 + j * 3.1, 3.6, { faces: 7 }); });
  // 5: on iki katlı nokta blok, çepeçevre balkon
  mk((m) => { base(m, 17.5, 17.5); body(m, 17.5, 37.2, 17.5); m.kind(0).color(TRIM); for (let j = 1; j < 12; j++) { m.box(20.4, .95, 20.4, 0, j * 3.1 - .1, 0, { faces: 6 }); m.kind(13).color('#EADCC4').box(20.4, .02, 20.4, 0, j * 3.1 + .55, 0, { faces: 1 }); m.kind(0).color(TRIM); } flat(m, 18.2, 37.2, 18.2); m.kind(17).color('#DCD6C8').box(7, 3.4, 7, 0, 37.2, 0); });
  return out;
}

// ---- Kuleler: 8 üslup, hepsi farklı ölçü ve renkte ----
const GLASS = ['#6FD0C4', '#8E9FE0', '#5FBFA0', '#B79BE6', '#57B8C8', '#F0B45A'], STONE = ['#FFF3DC', '#FFFFFF', '#FFDDB0', '#F9C9B6', '#DCD2F4'];
const rect = (w, d, c = 0) => (c ? [[-w / 2 + c, d / 2], [w / 2 - c, d / 2], [w / 2, d / 2 - c], [w / 2, -d / 2 + c], [w / 2 - c, -d / 2], [-w / 2 + c, -d / 2], [-w / 2, -d / 2 + c], [-w / 2, d / 2 - c]] : [[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]]).reverse();
const ell = (a, b, n = 28) => Array.from({ length: n }, (_, i) => [Math.cos(i / n * 6.28318) * a, Math.sin(i / n * 6.28318) * b]);
const rotP = (P, t, s = 1) => P.map(([x, z]) => [(x * Math.cos(t) - z * Math.sin(t)) * s, (x * Math.sin(t) + z * Math.cos(t)) * s]);
function tower(m, R, style, w, d, h) {
  const g = GLASS[(R() * GLASS.length) | 0], st = STONE[(R() * STONE.length) | 0], sd = R() * 50, F = (x, f) => Math.max(f, Math.round(x / f) * f), white = '#F3F1EA';
  const roof = (y, W, D) => { m.kind(17).color('#D6D1C4').box(W * .45, 3.4, D * .45, 0, y, 0); m.kind(0).color('#C2C6C6').box(W * .2, 1.6, D * .2, W * .28, y, D * .22); };
  // kaide: dükkânlı podyum
  m.kind(17).color('#CFC9BB').box(w + 9, 5, d + 9, 0, -4.6, 0, { faces: 5 }); if (style !== 2 && style !== 3) { m.kind(7, sd).color(st).box(w + 6, 8.4, d + 6, 0, .4, 0, { bay: 4.6, faces: 5, top: 13 }); m.kind(0).color(white).box(w + 7, .5, d + 7, 0, 8.6, 0, { faces: 7 }); }
  if (style === 0) { // cam kütle, köşelerde taş yüzgeçler, geri çekilen taç
    const H = F(h * .86, 3.9); m.kind(3, sd).color(g).box(w, H, d, 0, .4, 0, { bay: 1.5, faces: 4 }); m.kind(0).color(st); for (const a of [-1, 1]) for (const b of [-1, 1]) m.box(2, H + 3, 2, a * w / 2, .4, b * d / 2); for (const a of [-1, 1]) for (let i = -1; i <= 1; i++) m.box(.7, H, .9, i * w / 4, .4, a * d / 2);
    m.kind(13).color('#F1E4CC').box(w, .2, d, 0, H + .3, 0, { faces: 1 }); const T = F(h - H, 3.9); m.kind(3, sd + 4).color(g).box(w * .72, T, d * .72, 0, H + .4, 0, { bay: 1.5, faces: 4 }); m.kind(0).color(white).box(w * .78, .8, d * .78, 0, H + T + .4, 0, { faces: 7 }); roof(H + T + 1, w * .6, d * .6);
  } else if (style === 1) { // kademeli taş kule
    let y = .4; const k = [1, .84, .66, .46], p = [.46, .27, .17, .10]; for (let i = 0; i < 4; i++) { const H = F(h * p[i], 3.7); m.kind(5, sd + i).color(st).box(w * k[i], H, d * k[i], 0, y, 0, { bay: 1.6, faces: 5, top: 13 }); m.kind(0).color(white).box(w * k[i] + .8, .7, d * k[i] + .8, 0, y + H - .2, 0, { faces: 7 }); y += H; } m.kind(12).color('#D5DADB').cyl(.5, .08, h * .14, 0, y, 0, 6);
  } else if (style === 2) { // silindir
    const H = F(h, 3.9), r = w * .54; m.kind(7, sd).color(st).prism(ell(r + 4, r + 4), .4, 8.8, { smooth: true, bay: 4.6, top: 13 }); m.kind(3, sd).color(g).prism(ell(r, r), .4, H, { smooth: true, bay: 1.5, top: 13 }); m.kind(0).color(white); for (let i = 1; i < 4; i++) m.prism(ell(r + .5, r + .5), H * i / 4 - .4, H * i / 4 + .5, { smooth: true, cap: false }); m.prism(ell(r + .7, r + .7), H - .5, H + 3.4, { smooth: true, cap: false }); m.kind(13).color('#F1E4CC').cyl(r * .6, r * .6, 4.4, 0, H, 0, 16);
  } else if (style === 3) { // mercek planlı cam kule, taş omurga
    const H = F(h, 3.9), n = 15, a = w * .72, b = d * .42, P = []; for (let i = 0; i < n; i++) { const t = i / (n - 1) * 2 - 1; P.push([t * a, b * (1 - t * t)]); } const Q = P.slice().reverse().concat(P.map(([x, z]) => [x, -z]).slice(1, -1)).reverse();
    m.kind(7, sd).color(st).box(w * 1.5, 7.6, d * 1.1, 0, .4, 0, { bay: 4.6, top: 13 }); m.kind(3, sd).color(g).prism(Q, .4, H, { smooth: true, bay: 1.5, top: 13 }); m.kind(0).color(st); for (const s of [-1, 1]) m.box(1.6, H + 7, 2.6, s * a, .4, 0); m.color(white).prism(Q.map(([x, z]) => [x * 1.02, z * 1.06]), H - .4, H + 1, { smooth: true, top: 13 }); m.kind(3, sd).color(g).box(a * .9, 6, b * .8, 0, H + 1, 0, { bay: 1.5 });
  } else if (style === 4) { // pahlı, yukarı daralan; eğik taç
    const H = F(h * .9, 3.9), P = rect(w, d, w * .2), Q = rotP(P, 0, .78), T = h - H; m.kind(3, sd).color(g).prism(P, .4, H, { pts2: Q, bay: 1.5, cap: false }); m.kind(0).color(white).prism(rotP(Q, 0, 1.03), H - .4, H + .5, { top: 13 }); const a = w * .3, b = d * .3; m.kind(3, sd).color(g).quad([-a, H, b], [a, H, b], [a, H + T * .45, b], [-a, H + T * .45, b]).quad([a, H, -b], [-a, H, -b], [-a, H + T * 1.4, -b], [a, H + T * 1.4, -b]); m.quad([-a, H + T * .45, b], [a, H + T * .45, b], [a, H + T * 1.4, -b], [-a, H + T * 1.4, -b]); m.kind(0).color(white).quad([a, H, b], [a, H, -b], [a, H + T * 1.4, -b], [a, H + T * .45, b]).quad([-a, H, -b], [-a, H, b], [-a, H + T * .45, b], [-a, H + T * 1.4, -b]);
  } else if (style === 5) { // kaydırılmış iki kanat ve çekirdek
    const H = F(h, 3.7), H2 = F(h * .82, 3.7); m.kind(5, sd).color(st).box(w * .92, H, d * .42, -w * .08, .4, -d * .24, { bay: 1.6, faces: 5, top: 13 }); m.kind(5, sd + 9).color(white).box(w * .92, H2, d * .42, w * .08, .4, d * .24, { bay: 1.6, faces: 5, top: 13 }); m.kind(17).color('#D9D2C2').box(w * .34, H + 5, d * .5, 0, .4, 0); m.kind(3, sd).color(g).box(w * .5, H2, d * .16, 0, .4, 0, { bay: 1.5 });
  } else if (style === 6) { // burulan kule
    const n = 14, fh = F(h, 3.9) / n, tw = (.9 + R() * .6) / n * (R() < .5 ? -1 : 1); m.kind(3, sd).color(g); const P = rect(w * .92, d * .92, w * .1); for (let i = 0; i < n; i++) { m.kind(3, sd + i).color(g).prism(rotP(P, i * tw, 1 - i * .012), .4 + i * fh, .4 + (i + 1) * fh, { pts2: rotP(P, (i + 1) * tw, 1 - (i + 1) * .012), bay: 1.5, v0: i * fh, cap: false }); m.kind(0).color(white).prism(rotP(P, (i + 1) * tw, 1.025 - (i + 1) * .012), (i + 1) * fh, .75 + (i + 1) * fh, { cap: i === n - 1, top: 13 }); } roof(n * fh + .8, w * .7, d * .7);
  } else { // konut kulesi: her katta balkon bandı
    const nF = Math.max(9, Math.round(h / 3.1)), H = nF * 3.1; m.kind(2, sd).color(st).box(w, H, d, 0, .4, 0, { bay: 3.5, faces: 5, top: 13 }); m.kind(0).color(white); for (let j = 3; j < nF; j++) { const y = j * 3.1 + .3; m.box(w * .5, 1, 1.6, (j % 6 < 3 ? -1 : 1) * w * .2, y, d / 2 + .8, { faces: 7 }).box(w * .5, 1, 1.6, (j % 6 < 3 ? 1 : -1) * w * .2, y, -d / 2 - .8, { faces: 7 }).box(1.6, 1, d * .5, w / 2 + .8, y, 0, { faces: 7 }).box(1.6, 1, d * .5, -w / 2 - .8, y, 0, { faces: 7 }); } m.box(w + 1, 1.3, d + 1, 0, H + .2, 0, { faces: 7 }); m.kind(3, sd).color(g).box(w * .6, 5, d * .6, 0, H + 1.4, 0, { bay: 1.5 }); m.kind(0).color(white).box(w * .7, .5, d * .7, 0, H + 6.4, 0, { faces: 7 });
  }
}

const TINT = ['#FFFFFF', '#FFF3D6', '#FFD98A', '#FFB77A', '#FF9E86', '#F7C4D8', '#CDB4EE', '#A9DDD0', '#BFE3A2', '#FFE9C2', '#FFD0B0', '#FFFFFF'].map(rgb), TINT2 = ['#FFFFFF', '#FFEBC4', '#FFD595', '#FFBE98', '#F8CADB', '#D4C2F0', '#B5E2D6', '#CBE8B0', '#FFF6E2'].map(rgb);

export function createCity(ctx) {
  const { group, mask, rb, roads, lights, trees } = ctx, R = rng(4177), lists = { h: [[], [], [], [], []], m: [[], [], [], [], [], []] }, blocks = [], sites = [];
  const inPad = (x, z, e = 0) => PADS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + e);
  // ---- yapı adaları ----
  for (let i = 0; i < US.length - 1; i++) for (let j = 0; j < VS.length - 1; j++) {
    const a = US[i] + wU(i) / 2 + 2.4, b = US[i + 1] - wU(i + 1) / 2 - 2.4, c = VS[j + 1] + wV(j + 1) / 2 + 2.4, d = VS[j] - wV(j) / 2 - 2.4, [x, z] = warp((a + b) / 2, (c + d) / 2);
    const sl = slopeAt(x, z), t = townTime(x, z); if (sl > .5 || t > 9.45 || inPad(x, z, 4)) continue;
    const old = Math.hypot(x - VILLAGE.x, (z - VILLAGE.z) * 1.2) < 132, core = Math.exp(-(((x - CBD.x) / 270) ** 2 + ((z - CBD.z) / 135) ** 2)) + .75 * Math.exp(-(((x - 410) / 120) ** 2 + ((z + 360) / 80) ** 2)), front = j === 0;
    const park = !old && R() < .085 && j > 0 && i > 3; let tm = 99; if (!old && !park) { tm = Math.max(t + 2, 4) + (1 - Math.min(1, core * 1.6 + (front ? .55 : 0))) * 4.6 + (R() - .5) * .8; if (tm > 9.7) tm = 99; if (sl > .22) tm = 99; }
    const bl = { i, j, a, b, c, d, x, z, t: Math.max(old ? .2 : 1.05, t), tm, tt: 99, park, old, core }; blocks.push(bl); if (!old && !park && core > .13 && sl < .2) sites.push(bl);
  }
  // kuleler: merkeze yakın adalardan seçilir, aralık bırakılır
  sites.forEach((s) => { s.sc = s.core + R() * .38; }); sites.sort((p, q) => q.sc - p.sc); const nT = Math.min(30, sites.length); // her adaya 1-2 kule
  const T = []; for (let k = 0; k < nT; k++) { const s = sites[k], lv = 5.05 + (k / nT) ** .8 * 4.4 + (R() - .5) * .9; s.tt = clamp(lv, 5.05, 9.55); s.tm = Math.min(s.tm, s.tt - 1.6); const two = (s.b - s.a) > 62; for (let q = 0; q < (two ? 2 : 1); q++) if (q === 0 || R() < .72) T.push({ s, q, two, t: clamp(s.tt + q * R() * .9, 5.05, 9.62) }); }
  T.sort((p, q) => p.t - q.t);
  // ---- parseller ----
  const put = (list, x, z, ry, t0, t1, tint, sy = 1, s = 1) => list.push({ x, z, y: heightAt(x, z), ry, t0, t1, tint, sy, s });
  const place = (u, v, face) => { const [x, z] = warp(u, v), [x2, z2] = warp(u + 1, v); return [x, z, -Math.atan2(z2 - z, x2 - x) + (face ? Math.PI : 0)]; };
  for (const b of blocks) {
    const W = b.b - b.a, D = b.d - b.c, tEnd = Math.min(b.tm, b.tt);
    if (b.park) { for (let k = 0; k < W * D / 95; k++) { const [x, z] = warp(lerp(b.a, b.b, R()), lerp(b.c, b.d, R())); trees.push({ k: R() < .25 ? 'cyp' : R() < .5 ? 'pine' : 'leaf', x, z, s: .8 + R() * .5, t0: b.t + R() * .3, t1: 99 }); } continue; }
    const rows = D > 26 ? 2 : 1;
    if (tEnd > b.t + .25) for (let r = 0; r < rows; r++) { // evler
      let u = b.a + 1; while (u < b.b - 7) {
        const v = b.old ? (R() < .3 ? 2 : R() < .55 ? 4 : R() < .75 ? 0 : 1) : b.t < 3.4 ? [0, 1, 2, 3, 4][(R() * 5) | 0] : [0, 0, 1, 3, 2][(R() * 5) | 0], w = [10, 15, 11.5, 13, 8][v] + (b.old ? .6 : 2.2) + R() * (b.old ? 1.2 : 3); if (u + w > b.b + 3) break;
        const dd = 6 + R() * 1.4, uu = u + w / 2 - (v === 1 ? 2.4 : 0), vv = r === 0 ? b.d - dd : b.c + dd, [x, z, ry] = place(uu, vv, r === 1); u += w; if (R() < (b.old ? .03 : .06) || inPad(x, z, 6) || slopeAt(x, z) > .62) continue;
        const t0 = b.old ? 0 : Math.max(b.t + R() * .75 - .1, 1.05), t1 = tEnd < 90 ? tEnd - .18 + R() * .12 : 99; put(lists.h[v], x, z, ry + (R() - .5) * (b.old ? .16 : .06), t0, t1, TINT[v === 2 ? (R() * 3) | 0 : (R() * TINT.length) | 0], .94 + R() * .14, .92 + R() * .14);
        for (let q = 0; q < (b.old ? 2 : 4); q++) if (R() < .8) { const back = R() < .7, [tx, tz] = warp(uu + (q % 2 ? w * .5 : (R() - .5) * w), vv + (r === 0 ? -1 : 1) * (back ? 7.5 + R() * 5 : -4 - R() * 2)); if (tz < -264) trees.push({ k: R() < .35 ? 'olive' : R() < .6 ? 'leaf' : R() < .55 ? 'bush' : R() < .5 ? 'cyp' : 'pine', x: tx, z: tz, s: .62 + R() * .5, t0, t1 }); }
      }
    }
    if (b.tm < 90 && b.tt > b.tm + .6) for (let r = 0; r < rows; r++) { // apartmanlar
      let u = b.a + 1; while (u < b.b - 14) {
        const near = b.core > .3 || b.j === 0, v = near ? [0, 1, 2, 3, 4, 5, 2, 1][(R() * 8) | 0] : [0, 0, 1, 2, 2, 0, 1, 3][(R() * 8) | 0], w = [25, 21, 25.5, 29, 24, 23][v] + R() * 3; if (u + w > b.b + 3) break;
        const dd = [8.5, 9, 7.5, 9, 9, 11][v], uu = u + w / 2, [x, z, ry] = place(uu, r === 0 ? b.d - dd : b.c + dd, r === 1); u += w; if (R() < .05 || inPad(x, z, 12)) continue;
        for (let q = 0; q < 3; q++) { const [tx, tz] = warp(uu + (R() - .5) * w, (b.c + b.d) / 2 + (R() - .5) * 7); trees.push({ k: R() < .7 ? 'leaf' : 'pine', x: tx, z: tz, s: .55 + R() * .35, t0: b.tm + .3, t1: b.tt < 90 ? b.tt - .15 : 99 }); }
        put(lists.m[v], x, z, ry, clamp(b.tm + R() * .7, 3.05, 9.66), b.tt < 90 ? b.tt - .15 : 99, TINT2[(R() * TINT2.length) | 0], 1, .94 + R() * .1);
      }
    }
    if (b.tm < 90 || b.tt < 90) for (let u = b.a; u < b.b; u += 9.5) for (const v of [b.c - .6, b.d + .6]) if (R() < .8) { const [x, z] = warp(u + R() * 2, v); if (!inPad(x, z, 2)) trees.push({ k: 'leaf', x, z, s: .5 + R() * .22, t0: Math.max(3, Math.min(b.tm, b.tt) + .2), t1: 99 }); }
    // cadde ağaçları
    if (b.t < 90) for (let u = b.a; u < b.b; u += 11) if (AVV.has(b.j) || AVV.has(b.j + 1)) { const [x, z] = warp(u, AVV.has(b.j) ? b.d + 2.4 : b.c - 2.4); trees.push({ k: 'leaf', x, z, s: .62 + R() * .14, t0: Math.max(3, b.t + .3), t1: 99 }); }
  }
  // ---- mezralar ve çiftlik evleri (hep var) ----
  for (const [cx, cz, n, rad] of [[-985, -345, 14, 95], [1090, -345, 12, 90], [-150, -1130, 12, 80], [560, -1130, 9, 70], [-800, 800, 11, 85], [-1240, 1350, 10, 100], [1010, -620, 7, 90], [-900, -700, 8, 90]]) for (let k = 0; k < n; k++) { const a = R() * 6.28, r = Math.sqrt(R()) * rad, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; if (slopeAt(x, z) > .45 || heightAt(x, z) < 6 || (z > -275 && z < -190)) continue; const v = [0, 1, 2, 3, 0][(R() * 5) | 0]; put(lists.h[v], x, z, R() * 6.28, 0, 99, TINT[(R() * TINT.length) | 0], 1, .95 + R() * .2); trees.push({ k: R() < .5 ? 'cyp' : 'leaf', x: x + 9, z: z + 5, s: .7 + R() * .4, t0: 0, t1: 99 }); }
  for (const p of [[[-222, -826], [-200, -880], [-250, -940], [-160, -985], [-190, -1060], [-140, -1130], [-60, -1210], [-130, -1300], [-60, -1420], [40, -1560]], [[96, -826], [130, -872], [90, -915], [165, -945], [232, -972]], [[430, -826], [470, -890], [420, -950], [520, -1010], [560, -1100], [660, -1150], [640, -1260], [760, -1340], [860, -1500]], [[-556, -446], [-640, -520], [-760, -560], [-850, -660], [-960, -700], [-1050, -820], [-1200, -860], [-1330, -1000]], [[866, -496], [960, -560], [1040, -640], [1160, -650], [1260, -740], [1420, -760]]]) { const [a, b] = p; p[0] = warp(a[0], a[1]); rb.ribbon(p, { w: 6.4, type: 2, step: 7, lift: .3 }); }
  // ---- örneklenmiş örgüler ----
  const meshes = [], mat = landMaterial('city'), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
  const inst = (geos, ls, name, sink) => geos.forEach((g, k) => {
    const l = ls[k].sort((a, b) => a.t0 - b.t0); if (!l.length) return; const m = new THREE.InstancedMesh(g, mat, l.length), gr = new Float32Array(l.length * 3), ts = new Float32Array(l.length);
    l.forEach((o, i) => { S.set(o.s, o.s * o.sy, o.s); m.setMatrixAt(i, M.compose(V.set(o.x, o.y + sink, o.z), Q.setFromAxisAngle(UP, o.ry), S)); m.setColorAt(i, C.setRGB(...o.tint)); gr[i * 3] = o.t0; gr[i * 3 + 1] = o.t1; gr[i * 3 + 2] = -4; ts[i] = o.t0; });
    g.setAttribute('aGrow', new THREE.InstancedBufferAttribute(gr, 3)); m.customDepthMaterial = growDepth(); m.castShadow = m.receiveShadow = true; m.name = name + k; m.computeBoundingSphere(); group.add(m); meshes.push({ m, ts });
  });
  inst(houses(), lists.h, 'ev', .35); inst(midrises(), lists.m, 'apartman', .3);

  // ---- tekil yapılar: beliriş sırasına göre tek örgüde; çizim aralığı seviyeyle uzar ----
  const c = new Mesher({ verts: 60000, grow: true }), cuts = [], mark = (t) => cuts.push([t, c.ni]), solo = (t0, x, z, ry, f, y = heightAt(x, z)) => { c.growth(t0, 99, y - 5).at(x, y, z, ry); f(c); c.at(0, 0, 0); mark(t0); };
  harbour(c, ctx); mark(0);
  solo(0, PADS[1].x, PADS[1].z, .12, (m) => mosque(m, lights, PADS[1])); solo(0, PADS[2].x, PADS[2].z, 0, clockTower); lighthouse(c, ctx); mark(0);
  const red = []; const singles = [[5.1, 'stad'], [7.2, 'tv'], ...T.map((q) => [q.t, q])].sort((a, b) => a[0] - b[0]);
  for (const [t, q] of singles) {
    if (q === 'stad') { solo(t, PADS[0].x, PADS[0].z, -.35, stadium); continue; }
    if (q === 'tv') { const x = 250, z = -985, y = heightAt(x, z); solo(t, x, z, 0, tvTower); red.push([x, y + 118, z, t]); continue; }
    const s = q.s, du = q.two ? (s.b - s.a) * (q.q ? .26 : -.26) : 0, [x, z, ry] = place((s.a + s.b) / 2 + du, (s.c + s.d) / 2, 0), near = Math.min(1, s.core * 1.15), h = clamp(34 + near * 78 * (.55 + .6 * R()) + (R() < .16 ? 22 : 0), 38, 140), w = 19 + R() * 6 + h * .035, d = 18 + R() * 5 + h * .02, y = heightAt(x, z), sty = [0, 1, 2, 3, 4, 5, 6, 7, 7, 1, 0, 4][(R() * 12) | 0];
    solo(t, x, z, ry, (m) => tower(m, R, sty, w, d, h), y); if (h > 92) red.push([x, y + h + 9, z, t]);
    for (let k = 0; k < 5; k++) { const [tx, tz] = warp((s.a + s.b) / 2 + du + (R() - .5) * 34, R() < .5 ? s.c + 2 : s.d - 2); trees.push({ k: 'leaf', x: tx, z: tz, s: .6 + R() * .3, t0: t, t1: 99 }); }
  }
  for (const [x, y, z, t] of red) lights.push({ x, y, z, t0: t, size: 5, hex: '#FF3B2A' });
  const cg = c.build(), cm = new THREE.Mesh(cg, landMaterial('city')); cm.customDepthMaterial = growDepth(); cm.castShadow = cm.receiveShadow = true; cm.name = 'yapilar'; group.add(cm);

  // ---- sokaklar ----
  const h2 = (a, b) => { const v = Math.sin(a * 91.7 + b * 37.3) * 4375.5; return v - Math.floor(v); };
  const segs = [], tOf = new Map(blocks.map((b) => [b.i * 100 + b.j, b.t])), lv = (i, j) => tOf.get(i * 100 + j) ?? 99;
  const curve = (u0, v0, u1, v1) => { const n = Math.max(2, Math.round(Math.hypot(u1 - u0, v1 - v0) / 9)), p = []; for (let k = 0; k <= n; k++) p.push(warp(lerp(u0, u1, k / n), lerp(v0, v1, k / n))); return p; };
  for (let j = 1; j < VS.length; j++) for (let i = 0; i < US.length - 1; i++) { const p1 = lv(i, j - 1), p2 = lv(i, j), t = Math.min(p1, p2); if (t < 90 && (Math.max(p1, p2) < 90 || AVV.has(j) || h2(i, j) > .55)) segs.push({ p: curve(US[i], VS[j], US[i + 1], VS[j]), t: Math.max(AVV.has(j) ? 1.7 : .2, t - .15), av: AVV.has(j), w: wV(j), h: j, i }); }
  for (let i = 0; i < US.length; i++) for (let j = 0; j < VS.length - 1; j++) { const p1 = i ? lv(i - 1, j) : 99, p2 = lv(i, j), t = Math.min(p1, p2); if (t < 90 && (Math.max(p1, p2) < 90 || h2(j, i) > .55)) segs.push({ p: curve(US[i], j === 0 ? -260 : VS[j], US[i], VS[j + 1]), t: Math.max(AVU.has(i) ? 1.7 : .2, t - .15), av: AVU.has(i), w: wU(i), h: -1, i }); }
  for (const s of segs) {
    if (s.av) { const line = rb.ribbon(s.p, { w: s.w, type: 0, t0: s.t, smooth: false, step: 5, lift: .2 }); roads.push({ pts: line, w: s.w - 5, lanes: [2.2], name: s.h < 0 ? 'cadde-ks' : 'cadde-db', level: Math.ceil(s.t) }); }
    let ac = s.av ? 13 : 9, k = 0; for (let q = 1; q < s.p.length; q++) { const a = s.p[q - 1], b = s.p[q], l = Math.hypot(b[0] - a[0], b[1] - a[1]); ac -= l; if (ac < 0) { const sd = k++ % 2 ? 1 : -1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l, x = b[0] + nx * sd * s.w * .42, z = b[1] + nz * sd * s.w * .42; ac += s.av ? 24 : 32; lights.push({ x, y: heightAt(x, z) + 6.2, z, t0: s.t, size: 3.2, hex: '#FFBE72' }); s.l ??= []; s.l.push(x, z); } }
  }

  // ---- arazi dokusunu bu seviyeye göre boya ----
  const cx = mask.c, poly = (p) => { cx.beginPath(); p.forEach(([x, z], i) => (i ? cx.lineTo(x, z) : cx.moveTo(x, z))); };
  function paint(level) {
    cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalCompositeOperation = 'source-over'; cx.fillStyle = '#000'; cx.fillRect(0, 0, mask.cv.width, mask.cv.height);
    const sx = mask.px(1) - mask.px(0), sz = mask.pz(1) - mask.pz(0); cx.setTransform(sx, 0, 0, sz, mask.px(0), mask.pz(0)); cx.lineCap = 'round'; cx.lineJoin = 'round';
    for (const b of blocks) if (b.t <= level + .02) { poly([...curve(b.a - 3, b.d + 3, b.b + 3, b.d + 3), ...curve(b.b + 3, b.d + 3, b.b + 3, b.c - 3), ...curve(b.b + 3, b.c - 3, b.a - 3, b.c - 3), ...curve(b.a - 3, b.c - 3, b.a - 3, b.d + 3)]); const dense = Math.min(b.tm, b.tt) <= level; cx.fillStyle = `rgb(0,${b.park ? 95 : dense ? 185 : b.old ? 150 : 105},0)`; cx.fill(); }
    for (const p of PADS) if (p.r > 40 ? level >= 5.1 : true) { cx.fillStyle = 'rgb(0,235,0)'; cx.beginPath(); cx.arc(p.x, p.z, p.r + 3, 0, 7); cx.fill(); }
    const vis = segs.filter((s) => s.t <= level + .02); cx.strokeStyle = 'rgb(0,235,0)'; for (const s of vis) { cx.lineWidth = s.w + 2; poly(s.p); cx.stroke(); }
    cx.strokeStyle = 'rgb(255,235,0)'; for (const s of vis) if (!s.av) { cx.lineWidth = s.w - 2.2; poly(s.p); cx.stroke(); }
    cx.globalCompositeOperation = 'lighter'; const gr = cx.createRadialGradient(0, 0, 0, 0, 0, 13); gr.addColorStop(0, 'rgb(0,0,230)'); gr.addColorStop(.45, 'rgb(0,0,110)'); gr.addColorStop(1, 'rgb(0,0,0)'); cx.fillStyle = gr; const base = cx.getTransform();
    for (const s of vis) if (s.l) for (let k = 0; k < s.l.length; k += 2) { cx.setTransform(base); cx.translate(s.l[k], s.l[k + 1]); cx.fillRect(-13, -13, 26, 26); }
    mask.tex.needsUpdate = true;
  }
  function setLevel(level) { // görünmeyecek örnekleri hiç çizme
    for (const { m, ts } of meshes) { let n = 0; while (n < ts.length && ts[n] <= level) n++; m.count = n; m.visible = n > 0; } let e = 0; for (const [t, ni] of cuts) if (t <= level) e = ni; cg.setDrawRange(0, e); paint(level);
  }
  return { setLevel, towers: T.length, houses: lists.h.reduce((a, b) => a + b.length, 0), mids: lists.m.reduce((a, b) => a + b.length, 0) };
}
