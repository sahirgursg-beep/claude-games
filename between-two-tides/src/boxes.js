// Konteynerler: binlerce kutu tek InstancedMesh, tek çizim çağrısı, kutu başına 12 üçgen.
// Oluklu sac, köşe dökümleri, kapı donanımı, armatör yazısı ve kod numarası parça gölgelendiricide çizilir;
// yazılar ve kapı ayrıntısı kodla çizilen tek bir dokuda (atlas) durur. Yazı tipi dosyası gerekmez: harfler burada çizgiyle tanımlı.
// Yerel eksen: merkez kutunun ortası, uzunluk X, kapı +X ucunda, soğutma ünitesi -X ucunda.
import * as THREE from 'three';
import { BOX, LINES, PAL } from './specs.js';
import { U, rng } from './kit.js';

// ---------------------------------------------------------------- çizgi yazı tipi
// Her harf birim yükseklikte (y: 0 üst, 1 alt) merkez çizgisi; w genişlik. Kalınlık çizerken verilir.
const GLYPH = {
  A: [.8, 'M-.05 1.12L.4 0L.85 1.12M.16 .7H.64'], B: [.62, 'M0 0H.34C.52 0 .58 .1 .58 .24S.52 .48 .34 .48H0M.34 .48C.56 .48 .64 .58 .64 .74S.56 1 .34 1H0V0'],
  C: [.7, 'M.7 .16C.6 .04 .48 0 .37 0C.12 0 0 .2 0 .5S.12 1 .37 1C.48 1 .6 .96 .7 .84'], D: [.7, 'M0 0H.28C.58 0 .7 .2 .7 .5C.7 .8 .58 1 .28 1H0Z'],
  E: [.55, 'M.55 0H0V1H.55M0 .5H.48'], G: [.7, 'M.68 .16C.6 .04 .48 0 .37 0C.12 0 0 .2 0 .5S.12 1 .37 1C.56 1 .7 .9 .7 .72V.56H.42'],
  I: [0, 'M0 0V1'], K: [.66, 'M0 0V1M.7 -.06L.02 .64M.25 .42L.72 1.08'], L: [.52, 'M0 0V1H.52'], M: [.86, 'M0 1V0L.43 .74L.86 0V1'],
  N: [.7, 'M0 1V0L.7 1V0'], O: [.78, 'M.39 0C.66 0 .78 .2 .78 .5S.66 1 .39 1S0 .8 0 .5S.12 0 .39 0Z'],
  P: [.6, 'M0 1V0H.34C.54 0 .62 .12 .62 .29S.54 .58 .34 .58H0'], R: [.64, 'M0 1V0H.34C.54 0 .62 .12 .62 .29S.54 .58 .34 .58H0M.32 .58L.68 1.08'],
  S: [.6, 'M.59 .15C.52 .04 .42 0 .31 0C.12 0 .02 .1 .02 .25C.02 .4 .12 .46 .31 .5C.5 .54 .61 .6 .61 .75C.61 .9 .5 1 .3 1C.16 1 .06 .95 0 .84'],
  T: [.64, 'M0 0H.64M.32 0V1'], U: [.7, 'M0 0V.64C0 .88 .12 1 .35 1S.7 .88 .7 .64V0'], V: [.78, 'M-.04 -.1L.39 1L.82 -.1'],
  W: [1.06, 'M-.02 -.08L.26 1L.53 .1L.8 1L1.08 -.08'], Y: [.72, 'M-.04 -.08L.36 .54V1M.76 -.08L.36 .54'], X: [.68, 'M-.05 -.08L.73 1.08M.73 -.08L-.05 1.08'], H: [.68, 'M0 0V1M.68 0V1M0 .5H.68'],
  0: [.56, 'M.28 0C.48 0 .56 .2 .56 .5S.48 1 .28 1S0 .8 0 .5S.08 0 .28 0Z'], 1: [.4, 'M.04 .22L.3 .02V1'],
  2: [.56, 'M.02 .2C.06 .06 .16 0 .29 0C.46 0 .55 .11 .55 .26C.55 .42 .44 .52 .3 .66L.02 .97V1H.56'],
  3: [.56, 'M.02 .14C.08 .04 .18 0 .28 0C.44 0 .53 .1 .53 .24C.53 .4 .42 .47 .24 .47C.44 .47 .56 .56 .56 .74C.56 .9 .44 1 .27 1C.15 1 .06 .95 0 .84'],
  4: [.58, 'M.42 1V0L0 .7H.58'], 5: [.56, 'M.52 0H.08L.04 .46C.1 .4 .18 .37 .28 .37C.46 .37 .56 .5 .56 .68C.56 .88 .44 1 .26 1C.14 1 .05 .95 0 .85'],
  6: [.56, 'M.5 .1C.44 .03 .37 0 .3 0C.1 0 0 .2 0 .55C0 .85 .1 1 .29 1C.46 1 .56 .87 .56 .69C.56 .5 .46 .39 .3 .39C.15 .39 .04 .48 0 .6'],
  7: [.56, 'M0 0H.56L.16 1.08'], 8: [.56, 'M.28 .47C.12 .47 .04 .37 .04 .24S.12 0 .28 0S.52 .11 .52 .24S.44 .47 .28 .47C.1 .47 0 .58 0 .73S.1 1 .28 1S.56 .89 .56 .73S.46 .47 .28 .47Z'],
  9: [.56, 'M.06 .9C.12 .97 .19 1 .26 1C.46 1 .56 .8 .56 .45C.56 .15 .46 0 .27 0C.1 0 0 .13 0 .31C0 .5 .1 .61 .26 .61C.41 .61 .52 .52 .56 .4'],
};
const BASE = { 'Ş': 'S', 'İ': 'I', 'Ç': 'C', 'Ö': 'O', 'Ü': 'U', 'Ğ': 'G' };

// Yazının birim genişliği (yükseklik 1 için)
export function strokeWidth(text, { weight = .2, gap = .22, stretch = 1 } = {}) {
  let w = 0; const k = 1 - weight;
  for (const ch of text) w += ch === ' ' ? .45 : (GLYPH[BASE[ch] || ch][0] * k * stretch + weight + gap);
  return w - gap;
}
// Çizgi yazı: sol üst köşe (x,y), büyük harf yüksekliği h piksel. ctx.fillStyle rengi kullanılır.
export function strokeText(ctx, text, x, y, h, { weight = .2, gap = .22, stretch = 1, slant = 0, round = false } = {}) {
  const k = 1 - weight; ctx.save(); ctx.translate(x, y); ctx.scale(h, h); ctx.transform(1, 0, -slant, 1, slant, 0);
  ctx.strokeStyle = ctx.fillStyle; ctx.lineCap = round ? 'round' : 'square'; ctx.lineJoin = round ? 'round' : 'miter'; ctx.miterLimit = 2.2;
  let cx = 0;
  for (const ch of text) {
    if (ch === ' ') { cx += .45; continue; }
    const g = GLYPH[BASE[ch] || ch]; ctx.save(); ctx.beginPath(); ctx.rect(cx - .3, 0, g[0] * k * stretch + weight + .6, 1); ctx.clip();
    ctx.translate(cx + weight / 2, weight / 2); const p = new Path2D(); p.addPath(new Path2D(g[1]), new DOMMatrix([k * stretch, 0, 0, k, 0, 0]));
    ctx.lineWidth = weight; ctx.stroke(p); ctx.restore();
    const mid = cx + (g[0] * k * stretch + weight) / 2;                      // Türkçe işaretler
    if (ch === 'İ') { ctx.beginPath(); round ? ctx.arc(mid, -.2, weight * .56, 0, 7) : ctx.rect(mid - weight / 2, -.3, weight, weight * .85); ctx.fill(); }
    if (ch === 'Ö' || ch === 'Ü') { ctx.beginPath(); ctx.rect(mid - .25, -.28, .16, .16); ctx.rect(mid + .09, -.28, .16, .16); ctx.fill(); }
    if (ch === 'Ş' || ch === 'Ç') { ctx.lineWidth = weight * .55; ctx.lineCap = 'butt'; ctx.beginPath(); ctx.moveTo(mid, .98); ctx.lineTo(mid, 1.09); ctx.arc(mid, 1.17, .085, -1.5, 2.4); ctx.stroke(); ctx.lineCap = round ? 'round' : 'square'; }
    cx += g[0] * k * stretch + weight + gap;
  }
  ctx.restore();
}

// ---------------------------------------------------------------- armatör kimlikleri
const STYLE = [
  { weight: .25, gap: .2, round: true, stretch: 1.12 },            // NARA: nar
  { weight: .23, gap: .16, stretch: 1.02 },                        // SARIKUM: kumul
  { weight: .15, gap: .34, stretch: 1.12, round: true },           // MAVERA: ufkun ötesi
  { weight: .21, gap: .15, stretch: 1 },                           // YEŞİLADA: yaprak
  { weight: .28, gap: .17, stretch: 1.12, slant: .16 },            // KORAL: mercan
  { weight: .19, gap: .22, stretch: 1.14, slant: .2 },             // NORDVIK: kutup yıldızı
  { weight: .17, gap: .32, stretch: 1.1 },                         // PERLA: inci
  { weight: .27, gap: .24, stretch: 1.22, round: true },           // OYA: oya çiçeği
];
// Amblemler: merkez 0,0, yarıçap 1. Tek renk; delikler destination-out ile açılır.
const EMBLEM = [
  (c) => { c.beginPath(); c.arc(0, .16, .8, 0, 7); c.fill(); c.beginPath(); c.moveTo(-.36, -.5); c.lineTo(-.44, -1); c.lineTo(-.17, -.8); c.lineTo(0, -1.02); c.lineTo(.17, -.8); c.lineTo(.44, -1); c.lineTo(.36, -.5); c.fill(); cut(c, () => { for (const [x, y] of [[-.28, .02], [.02, -.12], [.3, .05], [-.16, .34], [.15, .32], [-.02, .62], [.4, .4], [-.44, .36]]) { c.beginPath(); c.ellipse(x, y, .1, .14, x, 0, 7); c.fill(); } }); },
  (c) => { c.beginPath(); c.arc(.34, -.44, .34, 0, 7); c.fill(); c.beginPath(); c.moveTo(-1, .42); c.bezierCurveTo(-.55, -.5, -.2, -.42, .1, .02); c.bezierCurveTo(.3, .28, .6, .4, 1, .42); c.fill(); c.beginPath(); c.moveTo(-1, .86); c.bezierCurveTo(-.4, .4, .2, .5, 1, .86); c.fill(); },
  (c) => { c.lineWidth = .27; c.beginPath(); c.arc(0, .1, .74, Math.PI * .92, Math.PI * 2.08); c.stroke(); c.beginPath(); c.arc(0, .1, .3, Math.PI, 0); c.fill(); c.fillRect(-1, .42, 2, .2); c.fillRect(-.62, .76, 1.24, .16); },
  (c) => { c.beginPath(); c.moveTo(-.85, .8); c.bezierCurveTo(-1.1, -.5, 0, -1, .95, -.9); c.bezierCurveTo(1.05, .2, .4, 1.05, -.85, .8); c.fill(); cut(c, () => { c.lineWidth = .13; c.beginPath(); c.moveTo(-.9, .9); c.quadraticCurveTo(-.1, .3, .55, -.5); c.moveTo(-.25, .32); c.lineTo(-.3, -.25); c.moveTo(.12, .02); c.lineTo(.6, .05); c.stroke(); }); },
  (c) => { c.lineCap = 'round'; c.lineWidth = .24; c.beginPath(); c.moveTo(0, .95); c.lineTo(0, -.85); c.moveTo(0, .5); c.quadraticCurveTo(-.75, .4, -.75, -.4); c.moveTo(0, .15); c.quadraticCurveTo(.7, .1, .72, -.6); c.moveTo(-.6, .1); c.lineTo(-.3, -.45); c.moveTo(.55, -.1); c.lineTo(.34, -.62); c.stroke(); },
  (c) => { c.beginPath(); for (let i = 0; i < 16; i++) { const a = i / 16 * 6.2832 - 1.5708, r = i % 4 === 0 ? 1 : i % 2 === 0 ? .56 : .2; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.fill(); },
  (c) => { c.lineWidth = .17; c.beginPath(); c.arc(0, 0, .86, 2.5, 7); c.stroke(); c.beginPath(); c.arc(.05, .08, .5, 0, 7); c.fill(); cut(c, () => { c.beginPath(); c.arc(-.1, -.1, .15, 0, 7); c.fill(); }); },
  (c) => { for (let i = 0; i < 6; i++) { const a = i * 1.0472; c.beginPath(); c.ellipse(Math.cos(a) * .56, Math.sin(a) * .56, .42, .27, a, 0, 7); c.fill(); } cut(c, () => { c.beginPath(); c.arc(0, 0, .3, 0, 7); c.fill(); }); c.beginPath(); c.arc(0, 0, .17, 0, 7); c.fill(); },
];
function cut(c, f) { const s = c.fillStyle, k = c.strokeStyle; c.fillStyle = c.strokeStyle = '#000'; f(); c.fillStyle = s; c.strokeStyle = k; }
export function drawEmblem(ctx, line, cx, cy, r) { ctx.save(); ctx.translate(cx, cy); ctx.scale(r, r); ctx.strokeStyle = ctx.fillStyle; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'; EMBLEM[line](ctx); ctx.restore(); }

// ---------------------------------------------------------------- doku (2048x1024, tek atlas)
// 0..640: yazı şeritleri (2 sütun x 4 satır, 1024x160) · 640..1024: kapı 0, soğutma ünitesi 384, amblemler 768, levhalar 1296, kodlar
const AW = 2048, AH = 1024, PM = 147.5;                   // PM: kapı karosunda metre başına piksel
function drawAtlas() {
  const cv = document.createElement('canvas'); cv.width = AW; cv.height = AH; const c = cv.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, AW, AH);
  LINES.forEach((L, i) => {                              // yazı şeritleri: amblem + ad
    const X = (i % 2) * 1024, Y = (i >> 1) * 160, st = STYLE[i]; c.save(); c.beginPath(); c.rect(X, Y, 1024, 160); c.clip(); c.fillStyle = '#fff';
    const er = 58, gap = 40; let h = 96, w = strokeWidth(L.name, st) * h; const max = 990 - er * 2 - gap; if (w > max) { h *= max / w; w = max; }
    const x0 = X + (1024 - w - er * 2 - gap) / 2; drawEmblem(c, i, x0 + er, Y + 80, er); strokeText(c, L.name, x0 + er * 2 + gap, Y + 82 - h / 2 + (/[İŞ]/.test(L.name) ? 2 : 0), h, st); c.restore();
    c.fillStyle = '#fff'; drawEmblem(c, i, 768 + (i % 4) * 128 + 64, 640 + (i >> 2) * 128 + 64, 54);
    strokeText(c, L.code, 768 + i * 160 + 6, 916, 40, { weight: .17, gap: .2, stretch: .92 });
  });
  for (let d = 0; d < 10; d++) { const g = strokeWidth('' + d, { weight: .17 }); strokeText(c, '' + d, 768 + d * 36 + 18 - g * 20, 972, 40, { weight: .17 }); }
  strokeText(c, '45G1', 1142, 972, 40, { weight: .16, gap: .2 });
  drawDoor(c); drawReeferUnit(c); drawPlacards(c);
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}
// Kapı karosu: R yazı, G çelik donanım, B koyuluk (conta, gölge). 360x384 piksel = 2.44 x 2.6 m
function drawDoor(c) {
  c.save(); c.translate(0, 640); c.beginPath(); c.rect(0, 0, 360, 384); c.clip(); c.globalCompositeOperation = 'lighter';
  const G = (v) => `rgb(0,${v},0)`, B = (v) => `rgb(0,0,${v})`, R = (v) => `rgb(${v},0,0)`;
  for (const s of [0, 1]) {
    const x0 = s ? 181 : 20, x1 = s ? 340 : 179, y0 = 22, y1 = 356;
    c.strokeStyle = B(210); c.lineWidth = 4; c.strokeRect(x0 + 1, y0, x1 - x0 - 2, y1 - y0);
    for (let k = 0; k < 5; k++) { const py = y0 + 12 + k * 65; c.fillStyle = B(46); c.fillRect(x0 + 9, py, x1 - x0 - 18, 48); c.fillStyle = B(80); c.fillRect(x0 + 9, py, x1 - x0 - 18, 5); c.fillStyle = G(16); c.fillRect(x0 + 9, py + 45, x1 - x0 - 18, 4); }
    for (const f of [.24, .74]) {                         // kilit çubukları, kamlar, yataklar
      const bx = Math.round(x0 + (x1 - x0) * f); c.fillStyle = B(150); c.fillRect(bx + 5, 12, 5, 356); c.fillStyle = G(215); c.fillRect(bx - 4, 8, 8, 366);
      c.fillStyle = G(60); c.fillRect(bx - 2, 8, 3, 366);
      for (const yy of [4, 358]) { c.fillStyle = B(120); c.fillRect(bx - 11, yy + 3, 25, 20); c.fillStyle = G(190); c.fillRect(bx - 12, yy, 24, 18); c.fillStyle = B(130); c.fillRect(bx - 5, yy + 7, 10, 5); }
      for (const yy of [86, 170, 262]) { c.fillStyle = G(150); c.fillRect(bx - 10, yy, 20, 11); }
      const dir = f < .5 ? 1 : -1, hy = 218 + (f < .5 ? 0 : 14); c.fillStyle = B(140); c.fillRect(Math.min(bx, bx + dir * 62), hy + 8, 62, 5); c.fillStyle = G(235); c.fillRect(Math.min(bx, bx + dir * 62), hy, 62, 7); c.fillRect(bx + dir * 48 - 8, hy - 6, 16, 19);
    }
    for (let k = 0; k < 5; k++) { const hx = s ? 336 : 10, hy = 40 + k * 70; c.fillStyle = B(120); c.fillRect(hx, hy + 14, 14, 5); c.fillStyle = G(120); c.fillRect(hx, hy, 14, 15); }
  }
  for (let k = 0; k < 6; k++) { c.fillStyle = R(230); c.fillRect(236, 120 + k * 13, 24, 6); c.fillRect(264, 120 + k * 13, 34 + (k * 7) % 11, 6); }
  c.fillStyle = G(200); c.fillRect(92, 290, 36, 26); c.fillStyle = B(120); for (let k = 0; k < 4; k++) c.fillRect(96, 294 + k * 5, 28, 2);
  c.restore();
}
// Soğutma ünitesi: gerçek renkli karo (sRGB)
function drawReeferUnit(c) {
  c.save(); c.translate(384, 640); c.beginPath(); c.rect(0, 0, 360, 384); c.clip();
  const r = (x, y, w, h, f) => { c.fillStyle = f; c.fillRect(x, y, w, h); };
  r(0, 0, 360, 384, '#E3E6E4'); r(22, 20, 316, 344, '#8F979A'); r(26, 24, 308, 336, '#EEF0EE');
  r(36, 34, 138, 92, '#DDE1E0'); r(186, 34, 138, 92, '#DDE1E0');                     // üst: buharlaştırıcı kapakları
  c.strokeStyle = '#7C868A'; c.lineWidth = 3; c.strokeRect(36, 34, 138, 92); c.strokeRect(186, 34, 138, 92);
  for (const x of [105, 255]) { c.fillStyle = '#39454B'; c.beginPath(); c.arc(x, 80, 22, 0, 7); c.fill(); c.strokeStyle = '#B9C1C3'; c.lineWidth = 3; for (let k = 6; k < 22; k += 7) { c.beginPath(); c.arc(x, 80, k, 0, 7); c.stroke(); } }
  for (const [x, y] of [[42, 40], [168, 40], [42, 120], [168, 120], [192, 40], [318, 40], [192, 120], [318, 120]]) r(x - 3, y - 3, 6, 6, '#59646A');
  r(36, 138, 288, 214, '#2A3439');                                                     // alt: açık makine bölmesi
  c.fillStyle = '#C9CFD0'; c.beginPath(); c.arc(214, 236, 88, 0, 7); c.fill(); c.fillStyle = '#141B1F'; c.beginPath(); c.arc(214, 236, 78, 0, 7); c.fill();
  c.save(); c.translate(214, 236); c.fillStyle = '#4C595F'; for (let k = 0; k < 5; k++) { c.rotate(1.2566); c.beginPath(); c.moveTo(0, -8); c.quadraticCurveTo(42, -58, 66, -34); c.quadraticCurveTo(46, -4, 8, 6); c.fill(); }
  c.strokeStyle = '#9BA6A9'; c.lineWidth = 2.6; for (let k = 14; k < 80; k += 13) { c.beginPath(); c.arc(0, 0, k, 0, 7); c.stroke(); } c.lineWidth = 4; for (let k = 0; k < 4; k++) { c.rotate(.7854); c.beginPath(); c.moveTo(-78, 0); c.lineTo(78, 0); c.stroke(); } c.fillStyle = '#D9DDDC'; c.beginPath(); c.arc(0, 0, 13, 0, 7); c.fill(); c.restore();
  r(44, 146, 66, 84, '#D6DAD9'); r(52, 154, 50, 22, '#15262B'); r(54, 156, 34, 18, '#2F6D63'); r(92, 158, 6, 6, '#5CE07A'); r(54, 184, 12, 9, '#D8362F'); r(72, 184, 12, 9, '#2C9A57'); r(90, 184, 12, 9, '#F2B417'); r(52, 202, 50, 20, '#B9C0C1');
  c.fillStyle = '#0E1417'; c.beginPath(); c.arc(76, 292, 32, 0, 7); c.fill(); c.strokeStyle = '#F0781E'; c.lineWidth = 5; for (let k = 13; k < 34; k += 8) { c.beginPath(); c.arc(76, 292, k, 0, 7); c.stroke(); }  // sarılı besleme kablosu
  c.strokeStyle = '#B36A3C'; c.lineWidth = 5; c.beginPath(); c.moveTo(122, 160); c.lineTo(122, 340); c.moveTo(116, 334); c.lineTo(310, 334); c.stroke();
  r(40, 356, 280, 6, '#5C666A'); r(290, 142, 28, 18, '#F2B417');
  c.restore();
}
// Tehlikeli yük levhaları: gerçek renkli. Baklava şekli gölgelendiricide kesilir.
function drawPlacards(c) {
  const P = (x, bg, ic) => { c.save(); c.translate(x, 640); c.beginPath(); c.rect(0, 0, 128, 128); c.clip(); c.fillStyle = bg; c.fillRect(0, 0, 128, 128); c.translate(64, 64); c.save(); c.rotate(.7854); c.lineWidth = 7; c.strokeStyle = '#15191B'; c.strokeRect(-41, -41, 82, 82); c.restore(); c.fillStyle = '#15191B'; c.strokeStyle = '#15191B'; ic(); c.restore(); };
  P(1296, '#F58220', () => { c.beginPath(); c.moveTo(0, -34); c.bezierCurveTo(6, -18, 22, -8, 18, 8); c.bezierCurveTo(16, 20, 6, 22, 0, 22); c.bezierCurveTo(-8, 22, -18, 16, -17, 4); c.bezierCurveTo(-16, -6, -8, -8, -8, -18); c.bezierCurveTo(-2, -14, 0, -22, 0, -34); c.fill(); c.fillRect(-20, 25, 40, 5); });
  P(1440, '#F2B417', () => { c.lineWidth = 7; c.beginPath(); c.moveTo(-24, 18); c.lineTo(0, -28); c.lineTo(24, 18); c.closePath(); c.stroke(); c.fillRect(-3.5, -14, 7, 18); c.fillRect(-3.5, 8, 7, 6); });
}

// ---------------------------------------------------------------- malzeme
const ALT = ['#CF5A12', '#E59C12', '#875CC0', '#217C48', '#B52A22', '#2A588C', '#CDD3D1', '#0F7D86'];   // armatörün ikinci boya tonu
const VERT_HEAD = /* glsl */`
attribute vec3 aBox;                       // tip, armatör, tohum
uniform vec3 uLineCol[8]; uniform vec3 uLineAlt[8]; uniform vec3 uLineInk[8];
varying vec3 vBP; flat varying vec3 vBN; flat varying vec3 vBC; flat varying vec3 vBI; flat varying vec4 vBK; flat varying vec3 vBS; flat varying vec3 vBX; flat varying vec3 vBY;
float bH(float s,float k){ return fract(sin(s*91.345+k*47.853)*4375.5453); }
`;
const VERT_BODY = /* glsl */`#include <begin_vertex>
  vBP = position; vBN = normal;
  { int ln = int(aBox.y+.5); float s = aBox.z; bool reef = aBox.x>.5 && aBox.x<1.5;
    vec3 base = bH(s,1.)<.84 ? uLineCol[ln] : uLineAlt[ln]; vec3 ink = uLineInk[ln];
    if(reef){ ink = ln==6 ? uLineInk[ln] : uLineCol[ln]; base = mix(vec3(.80,.81,.79), vec3(.87,.88,.87), bH(s,2.)); }
    float fade = bH(s,3.); fade *= fade;                                     // güneşte ağarma: hafif, doygunluk korunur
    base = mix(base, base*1.05+.035, fade*.8) * (.93+.12*bH(s,4.));
    vBC = base; vBI = ink; vBK = vec4(aBox.x, float(ln), bH(s,5.), bH(s,6.)); vBS = vec3(s, bH(s,7.), bH(s,8.));
    mat3 nm = normalMatrix;
    #ifdef USE_INSTANCING
      nm = nm*mat3(instanceMatrix);
    #endif
    vBX = normalize(nm*vec3(1.,0.,0.)); vBY = normalize(nm*vec3(0.,1.,0.)); }`;
const FRAG_HEAD = /* glsl */`
uniform sampler2D uAtlas; uniform float uNight; uniform float uWet;
varying vec3 vBP; flat varying vec3 vBN; flat varying vec3 vBC; flat varying vec3 vBI; flat varying vec4 vBK; flat varying vec3 vBS; flat varying vec3 vBX; flat varying vec3 vBY;
float bHash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float bNoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(bHash(i),bHash(i+vec2(1,0)),f.x),mix(bHash(i+vec2(0,1)),bHash(i+vec2(1,1)),f.x),f.y); }
float bStep(float e,float x,float w){ return clamp((x-e)/w+.5,0.,1.); }                                  // kenar yumuşatmalı basamak
float bPulse(float f,float a,float b,float w){ return bStep(a,f,w)-bStep(b,f,w)+bStep(a+1.,f,w)+(1.-bStep(b-1.,f,w)); } // yinelenen darbe
// Atlas karosu: st 0..1 (sol üstten), cell piksel dikdörtgeni; g türevleri st birimiyle
vec3 bTile(vec2 st, vec4 cell, vec2 dx, vec2 dy){
  if(st.x<0.||st.y<0.||st.x>1.||st.y>1.) return vec3(0.);
  vec2 A=vec2(${AW}.,${AH}.); return textureGrad(uAtlas,(cell.xy+st*cell.zw)/A, dx*cell.zw/A, dy*cell.zw/A).rgb; }
// Kod: "NARU 481203 7". q metre (sol üstten sağa/aşağı), h harf yüksekliği
float bCode(vec2 q, float h, vec2 dx, vec2 dy){
  q/=h; dx/=h; dy/=h; if(q.y<0.||q.y>1.||q.x<0.||q.x>10.) return 0.;
  if(q.x<3.333) return bTile(vec2(q.x/3.333,q.y), vec4(768.+vBK.y*160.,912.,160.,48.), dx/vec2(3.333,1.), dy/vec2(3.333,1.)).r;
  float x=q.x-3.65; if(x<0.) return 0.; float i=floor(x/.75); float f=x-i*.75; if(i>5.5){ f=x-4.5-.35; i=6.; if(f<0.||f>.75) return 0.; }
  float d=floor(fract(sin(vBS.x*127.1+i*31.7+vBK.y*7.)*4375.85)*10.);
  return bTile(vec2(f/.75,q.y), vec4(768.+d*36.,968.,36.,48.), dx/vec2(.75,1.), dy/vec2(.75,1.)).r; }
`;
const FRAG_COLOR = /* glsl */`
  vec3 bNrm=vec3(0.); float bRough=.55, bMetal=0.; vec3 bEmi=vec3(0.);
  {
    bool reef=vBK.x>.5&&vBK.x<1.5, haz=vBK.x>1.5;
    float side=abs(vBN.z), end=abs(vBN.x), top=vBN.y;
    vec2 p, hs; vec3 ax;                                                   // p: yüzeyde metre, sağ/yukarı
    if(side>.5){ p=vec2(vBP.x*vBN.z, vBP.y); hs=vec2(${BOX.l / 2},${BOX.h / 2}); ax=vBX*vBN.z; }
    else if(end>.5){ p=vec2(-vBP.z*vBN.x, vBP.y); hs=vec2(${BOX.w / 2},${BOX.h / 2}); ax=-cross(vBX,vBY)*vBN.x; }
    else { p=vec2(vBP.x,-vBP.z); hs=vec2(${BOX.l / 2},${BOX.w / 2}); ax=vBX; }
    vec2 dx=dFdx(p), dy=dFdy(p); vec2 fw2=abs(dx)+abs(dy); float fw=max(max(fw2.x,fw2.y),.004), fx=max(fw2.x,.002), fy=max(fw2.y,.002);
    vec2 e=hs-abs(p); float eb=p.y+hs.y, et=hs.y-p.y;                      // kenar uzaklıkları
    vec3 col=vBC; float ao=1.;
    // çerçeve: dikmeler ve alt/üst kiriş
    float rb=top>.5?.13:.17, rt=top>.5?.13:.12, rp=top>.5?.30:.16;
    float panel=bStep(rp,e.x,fx)*bStep(rb,eb,fy)*bStep(rt,et,fy);
    bool door=end>.5&&vBN.x>0.; bool unit=end>.5&&vBN.x<0.&&reef;
    float nearK=1.-smoothstep(.05,.14,fw);
    if(top<-.5){ col=vec3(.10,.105,.11); float b=bPulse(fract(p.x/.6),.1,.35,fx/.6); col*=1.+.9*b*(1.-smoothstep(.3,.8,fx/.6)); bRough=.8; }
    else if(unit){ vec3 t=bTile(vec2(p.x/${BOX.w}+.5,.5-p.y/${BOX.h}), vec4(384.,640.,360.,384.), dx*vec2(1./${BOX.w},-1./${BOX.h}), dy*vec2(1./${BOX.w},-1./${BOX.h}));
      col=pow(t,vec3(2.2)); bRough=.5; float led=smoothstep(.09,.0,length(p-vec2(-.586,.166))); bEmi=vec3(.25,1.,.42)*led*smoothstep(.12,.7,uNight)*5.; }
    else if(door){
      vec3 t=bTile(vec2(p.x/${BOX.w}+.5,.5-p.y/${BOX.h}), vec4(0.,640.,360.,384.), dx*vec2(1./${BOX.w},-1./${BOX.h}), dy*vec2(1./${BOX.w},-1./${BOX.h}));
      float ink=t.r; vec2 q=p-vec2(.07,1.02); ink=max(ink,bCode(vec2(q.x,-q.y),.108,vec2(dx.x,-dx.y),vec2(dy.x,-dy.y)));
      vec2 m=(p-vec2(-.60,.62))/vec2(.74,-.74)+.5; ink=max(ink,bTile(m,vec4(768.+mod(vBK.y,4.)*128.,640.+floor(vBK.y/4.)*128.,128.,128.),dx/vec2(.74,-.74),dy/vec2(.74,-.74)).r);
      col=mix(col,vBI,ink*.95); col*=1.-.72*t.b; vec3 steel=mix(vec3(.52,.54,.55),col,.25); col=mix(col,steel,t.g); bMetal=t.g*.35; bRough=mix(.55,.42,t.g);
      if(haz){ vec2 d=(p-vec2(.62,-.42))/vec2(.78,-.78); if(abs(d.x)+abs(d.y)<.5) col=pow(bTile(d+.5,vec4(1296.,640.,128.,128.),dx/vec2(.78,-.78),dy/vec2(.78,-.78)),vec3(2.2)); }
      ao*=mix(.80,1.,smoothstep(.0,.30,min(eb,et)));
    } else {
      // oluklu sac: normali çözümsel olarak büker; piksel oluğa yaklaşınca söner (hareleme yok)
      float per=reef?.62:.40; float w=fx/per; float f=fract(p.x/per+.07); float k=1.-smoothstep(.28,.62,w);
      float sl, inn; if(reef){ sl=(bPulse(f,.0,.06,w)-bPulse(f,.10,.16,w))*.35; inn=bPulse(f,.03,.13,w)*.5; } else { sl=bPulse(f,.26,.46,w)-bPulse(f,.76,.96,w); inn=bPulse(f,.36,.86,w); }
      float depth=top>.5?.55:1.;
      bNrm=ax*sl*depth*k*panel*1.05; col*=1.-panel*depth*(reef?.08:.17)*mix(reef?.05:.5,inn,k);
      // çerçeve altı gölge ve kenar parlaması
      ao*=1.-panel*.30*(1.-smoothstep(0.,.16,min(min(eb-rb,et-rt),e.x-rp)));
      if(side>.5){
        float ink=0.; float v=haz&&vBK.z>.84?.1:vBK.z; vec2 fl=vec2(1.,-1.);
        vec2 c0=vec2(-.35*vBN.z,.02), sz=vec2(10.0,1.5625);                                      // büyük yazı
        if(v>.70){ c0=vec2(-2.9,.42); sz=vec2(5.0,.78); }                                       // küçük yazı, sol üst
        if(v<.84){ vec2 st=(p-c0)/(sz*fl)+.5; ink=bTile(st,vec4(mod(vBK.y,2.)*1024.,floor(vBK.y/2.)*160.,1024.,160.),dx/(sz*fl),dy/(sz*fl)).r; }
        else if(v<.93){ vec2 s2=vec2(1.7,-1.7); vec2 st=(p-vec2(-3.9*vBN.z,0.))/s2+.5; ink=bTile(st,vec4(768.+mod(vBK.y,4.)*128.,640.+floor(vBK.y/4.)*128.,128.,128.),dx/s2,dy/s2).r; }
        // kod numarası her zaman kapı ucunda, üstte
        float cx=vBN.z>0.?6.1-.42-2.42:-6.1+.42; vec2 q=vec2(p.x-cx,1.04-p.y); vec2 dq=vec2(dx.x,-dx.y), dr=vec2(dy.x,-dy.y);
        if(fw<.12){ ink=max(ink,bCode(q,.25,dq,dr)); vec2 g=(q-vec2(0.,.33))/vec2(.6,.18); ink=max(ink,bTile(g,vec4(1136.,968.,160.,48.),dq/vec2(.6,.18),dr/vec2(.6,.18)).r); }
        if(haz){
          float b0=bStep(-1.02,p.y,fy)-bStep(-.60,p.y,fy), b1=bStep(-.97,p.y,fy)-bStep(-.65,p.y,fy);
          ink*=1.-b0; col=mix(mix(col,vBI,ink*.96),vec3(.012,.014,.016),b0); ink=0.; col=mix(col,vec3(.90,.45,.012),b1);
          for(int i=0;i<2;i++){ vec2 d=(p-vec2(i==0?-5.1:5.1,-.36))/vec2(1.1,-1.1); if(abs(d.x)+abs(d.y)<.5){ col=pow(bTile(d+.5,vec4(1296.,640.,128.,128.),dx/vec2(1.1,-1.1),dy/vec2(1.1,-1.1)),vec3(2.2)); bNrm*=.2; } }
        }
        col=mix(col,vBI*(1.-.12*inn*k),ink*.96);
      } else if(top>.5){
        vec2 q=vec2(p.x-2.1,.80-p.y); if(fw<.16) col=mix(col,vBI,bCode(q,.34,vec2(dx.x,-dx.y),vec2(dy.x,-dy.y))*.9);
        if(haz){ vec2 d=(p-vec2(-4.2,0.))/vec2(1.9,-1.9); if(abs(d.x)+abs(d.y)<.5) col=pow(bTile(d+.5,vec4(1296.,640.,128.,128.),dx/vec2(1.9,-1.9),dy/vec2(1.9,-1.9)),vec3(2.2)); }
        col=mix(col,vec3(dot(col,vec3(.33)))*1.02+.02,.10);                                       // çatı: güneş ve toz
      }
    }
    // köşe dökümleri: koyu delikli çelik bloklar
    if(top>-.5){
      float ch=top>.5?.19:.16; vec2 cc=vec2(e.x,min(eb,et)); float cm=(1.-bStep(.23,cc.x,fx))*(1.-bStep(ch,cc.y,fy));
      if(cm>0.){ vec2 h=(cc-vec2(.115,ch*.5))/vec2(.062,ch*.27); float hole=1.-smoothstep(.75,1.15+fw*8.,length(h)); col=mix(col,mix(vBC*.82+.03,vec3(.02),hole*nearK),cm); }
    }
    // kir, pas izi, su izi (yalnız yakından işlenir)
    if(nearK>0.&&top>-.5&&!unit){
      float n=bNoise(p*1.3+vBS.yz*37.), st=bNoise(vec2(p.x*5.+vBS.y*91., p.y*.45+vBS.z*17.)); float dirt=.35+.65*vBK.w;
      col*=1.-nearK*dirt*(.10*(n-.35)+.16*smoothstep(.62,.95,st)*smoothstep(-1.3,.9,p.y));
      float r=bNoise(p*vec2(17.,13.)+vBS.zy*53.)*.55+bNoise(p*vec2(41.,29.)+vBS.yz*11.)*.45; float lo=1.-smoothstep(.0,.26,min(eb,e.x));   // pas: yalnız alt kiriş ve dikmelerde ince benek
      col=mix(col,vec3(.17,.07,.035),nearK*vBK.w*vBK.w*.7*lo*smoothstep(.60,.78,r+lo*.10));
    }
    // yalancı ortam kapanması: kutunun altı ve iki kutu arasındaki aralık koyulaşır
    if(top<.5&&top>-.5){ ao*=mix(end>.5?.62:.70,1.,smoothstep(0.,1.25,eb)); ao*=mix(.55,1.,smoothstep(0.,.07+fw,eb)); ao*=mix(.80,1.,smoothstep(0.,.10+fw,e.x)); }
    else ao*=mix(.80,1.,smoothstep(0.,.10+fw,min(e.x,e.y)));
    col*=1.-uWet*.22; bRough=mix(bRough,bRough*.42,uWet*(top>.5?1.:.8));
    diffuseColor.rgb=col*ao; bEmi+=col*ao*vec3(1.,.82,.56)*(top>.5?.075:.045)*smoothstep(.12,.75,uNight);      // gece: saha direklerinin sıcak ışığı
  }`;

let _shared = null;
function shared() {
  if (_shared) return _shared;
  const g = new THREE.BoxGeometry(BOX.l, BOX.h, BOX.w); g.deleteAttribute('uv');
  const lin = (h) => { const c = new THREE.Color(h); return new THREE.Vector3(c.r, c.g, c.b); };
  const uni = { uAtlas: { value: drawAtlas() }, uLineCol: { value: LINES.map((l) => lin(l.hex)) }, uLineAlt: { value: ALT.map(lin) }, uLineInk: { value: LINES.map((l) => lin(l.ink)) } };
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uni); s.uniforms.uNight = U.uNight; s.uniforms.uWet = U.uWet;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_HEAD).replace('#include <begin_vertex>', VERT_BODY);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_HEAD).replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = bRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = bMetal;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + bNrm);').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += bEmi;');
  };
  m.customProgramCacheKey = () => 'btt-box';
  return (_shared = { g, m, tex: uni.uAtlas.value });
}

// ---------------------------------------------------------------- yığın
export function createBoxBatch(capacity) {
  const { g, m } = shared(); const geo = new THREE.BufferGeometry(); geo.setIndex(g.index); geo.setAttribute('position', g.attributes.position); geo.setAttribute('normal', g.attributes.normal);
  const info = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3); info.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aBox', info);
  const mesh = new THREE.InstancedMesh(geo, m, capacity); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.count = 0; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
  const M = mesh.instanceMatrix.array, I = info.array; M.fill(0); for (let i = 0; i < capacity; i++) M[i * 16 + 15] = 1;   // w=1: gizli kutu ışın seçimini bozmasın
  // Kirli parçalar: 128'lik dilimler. Yalnız değişen dilim GPU'ya yollanır; nesneler önceden ayrılır.
  const CH = 128, NC = Math.ceil(capacity / CH), dirtyM = new Uint8Array(NC), dirtyI = new Uint8Array(NC);
  const poolM = Array.from({ length: NC }, () => ({ start: 0, count: 0 })), poolI = Array.from({ length: NC }, () => ({ start: 0, count: 0 })); let any = false;
  const kind = (i, type, line, seed) => {
    const o = i * 3; seed = seed - Math.floor(seed) || (seed * .6180339) % 1; if (seed < 0) seed += 1;
    if (I[o] !== type || I[o + 1] !== line || Math.abs(I[o + 2] - seed) > 1e-6) { I[o] = type; I[o + 1] = line; I[o + 2] = seed; dirtyI[(i / CH) | 0] = 1; }
    dirtyM[(i / CH) | 0] = 1; any = true; if (i >= mesh.count) mesh.count = i + 1;
  };
  const push = (attr, dirty, pool, n) => {
    let k = 0; for (let c = 0; c < NC; c++) k += dirty[c]; if (!k) return;
    for (let c = 0; c < NC; c++) if (dirty[c]) { const r = pool[c]; r.start = c * CH * n; r.count = Math.min(CH, capacity - c * CH) * n; if (attr.updateRanges.indexOf(r) < 0) attr.updateRanges.push(r); dirty[c] = 0; }
    attr.needsUpdate = true;
  };
  return {
    mesh, capacity,
    get count() { return mesh.count; },
    // Kutunun MERKEZİ (x,y,z), dikey eksende ry dönüşü. seed: herhangi bir sayı (görünüş çeşitliliği)
    set(i, x, y, z, ry = 0, type = 0, line = 0, seed = i) {
      const o = i * 16, c = Math.cos(ry), s = Math.sin(ry);
      M[o] = c; M[o + 1] = 0; M[o + 2] = -s; M[o + 3] = 0; M[o + 4] = 0; M[o + 5] = 1; M[o + 6] = 0; M[o + 7] = 0; M[o + 8] = s; M[o + 9] = 0; M[o + 10] = c; M[o + 11] = 0; M[o + 12] = x; M[o + 13] = y; M[o + 14] = z; M[o + 15] = 1;
      kind(i, type, line, seed);
    },
    setMatrix(i, m4, type = 0, line = 0, seed = i) { const e = m4.elements, o = i * 16; for (let k = 0; k < 16; k++) M[o + k] = e[k]; kind(i, type, line, seed); },
    // Yalnız yer değişikliği (tip/armatör aynı kalır)
    move(i, m4) { const e = m4.elements, o = i * 16; for (let k = 0; k < 16; k++) M[o + k] = e[k]; dirtyM[(i / CH) | 0] = 1; any = true; if (i >= mesh.count) mesh.count = i + 1; },
    hide(i) { const o = i * 16; if (M[o] === 0 && M[o + 1] === 0 && M[o + 2] === 0) return; for (let k = 0; k < 15; k++) M[o + k] = 0; dirtyM[(i / CH) | 0] = 1; any = true; },
    // Kullanılan üst sınırı elle belirle (sondaki gizli kutular hiç işlenmesin)
    setCount(n) { mesh.count = Math.min(capacity, n); },
    commit() { if (!any) return; any = false; push(mesh.instanceMatrix, dirtyM, poolM, 16); push(info, dirtyI, poolI, 3); mesh.boundingSphere = null; mesh.boundingBox = null; },
    setNight() {},                                        // gece/ıslaklık U.uNight ve U.uWet üzerinden kendiliğinden işler
    dispose() { mesh.dispose(); geo.dispose(); },
  };
}
