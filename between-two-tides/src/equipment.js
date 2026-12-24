// Yük ekipmanı: rıhtım vinci (STS), saha vinci (RTG), demiryolu vinci, araçlar, tren, işçiler.
// Vinçler tek geometri ve tek çizim çağrısıdır: bom, araba, halat ve kepçe köşe gölgelendiricide parça matrisleriyle hareket eder
// (gölge haritasında da). Halat ve askı çubukları iki parçayı birbirine bağlayan tüplerdir; ek nesne gerekmez.
import * as THREE from 'three';
import { PAL, BOX } from './specs.js';
import { Builder, kitMaterial, U, clamp, lerp, smooth } from './kit.js';
import { strokeText, strokeWidth } from './boxes.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

// ================================================================ kurucu ekleri
// aRig: x = parça A + 8 * parça B, y = B ağırlığı. Parçalar: 0 gövde, 1 bom, 2 araba, 3 kepçe, 4/5 askı mafsalları
class Rig extends Builder {
  constructor() { super(); this.rg = []; this.cur = 0; }
  part(k) { this.fill(); this.cur = k; return this; }
  fill() { const n = this.p.length / 3; while (this.rg.length / 2 < n) this.rg.push(this.cur, 0); }
  // Uçları kapaksız kare çubuk (8 üçgen): t yatay, t2 dikey kalınlık
  bar(a, b, t = .3, t2 = t) {
    const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]); if (d.length() < 1e-4) return this; d.normalize();
    const s = Math.abs(d.y) > .999 ? V(1, 0, 0) : V(0, 1, 0).cross(d).normalize(), u = V(0, 0, 0).crossVectors(d, s);
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [s.x * i * t / 2 + u.x * j * t2 / 2, s.y * i * t / 2 + u.y * j * t2 / 2, s.z * i * t / 2 + u.z * j * t2 / 2]);
    for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4]; this.quad([b[0] + p[0], b[1] + p[1], b[2] + p[2]], [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [a[0] + q[0], a[1] + q[1], a[2] + q[2]], [b[0] + q[0], b[1] + q[1], b[2] + q[2]]); }
    return this;
  }
  // Yumuşak normalli tüp
  tube(a, b, r, seg = 6) {
    const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), s = Math.abs(d.y) > .999 ? V(1, 0, 0) : V(0, 1, 0).cross(d).normalize(), u = V(0, 0, 0).crossVectors(d, s);
    const n = (i) => { const w = i / seg * TAU, c = Math.cos(w), k = Math.sin(w); return [s.x * c + u.x * k, s.y * c + u.y * k, s.z * c + u.z * k]; }, at = (o, m) => [o[0] + m[0] * r, o[1] + m[1] * r, o[2] + m[2] * r];
    for (let i = 0; i < seg; i++) { const m = n(i), q = n(i + 1); this.tri(at(b, m), at(a, m), at(a, q), m, m, q); this.tri(at(b, m), at(a, q), at(b, q), m, q, q); }
    return this;
  }
  // İki farklı parçaya bağlı tüp (halat, askı çubuğu). a ve b kendi parçalarının yerel konumudur; dir çalışma konumundaki yön
  link(a, pa, wa, b, pb, wb, r, dir = [0, 1, 0], seg = 4, r2 = r) {
    this.fill(); const d = V(...dir).normalize(), s = Math.abs(d.y) > .999 ? V(1, 0, 0) : V(0, 1, 0).cross(d).normalize(), u = V(0, 0, 0).crossVectors(d, s);
    const n = (i) => { const w = (i + .5) / seg * TAU, c = Math.cos(w), k = Math.sin(w); return [s.x * c + u.x * k, s.y * c + u.y * k, s.z * c + u.z * k]; };
    const at = (o, i) => { const w = (i + .5) / seg * TAU, c = Math.cos(w) * r, k = Math.sin(w) * r2; return [o[0] + s.x * c + u.x * k, o[1] + s.y * c + u.y * k, o[2] + s.z * c + u.z * k]; };
    for (let i = 0; i < seg; i++) {
      const m = n(i), q = n(i + 1); this.tri(at(b, i), at(a, i), at(a, i + 1), m, m, q); this.rg.push(pb, wb, pa, wa, pa, wa);
      this.tri(at(b, i), at(a, i + 1), at(b, i + 1), m, q, q); this.rg.push(pb, wb, pa, wa, pb, wb);
    }
    return this;
  }
  // Doku koordinatlı işaret dörtgeni: e -1 numara (k: hane), -4 yazı (k: palet). Yüz +z'ye bakar, ry ile döner
  sign(w, h, x, y, z, ry, e, k, u0, u1, v0, v1, r = .5) {
    this.push(x, y, z, 0, ry, 0); const m = this.mat, c = this.col; this.mat = [r, 0, e, 0]; const X = w / 2, Y = h / 2, i0 = this.c.length;
    this.quad([-X, -Y, 0], [X, -Y, 0], [X, Y, 0], [-X, Y, 0]); const uv = [[u0, v1], [u1, v1], [u1, v0], [u0, v1], [u1, v0], [u0, v0]];
    uv.forEach((q, i) => { this.c[i0 + i * 3] = q[0]; this.c[i0 + i * 3 + 1] = q[1]; this.c[i0 + i * 3 + 2] = k; }); this.mat = m; this.col = c; this.pop(); return this;
  }
  // Numara levhası: iki hane, çerçeveli
  plate(h, x, y, z, ry) {
    this.push(x, y, z, 0, ry, 0); this.paint('#4A5559', { r: .6 }).box(h * 1.66, h * 1.12, .12, 0, 0, -.08);
    this.sign(h * .78, h, -h * .39, 0, 0, 0, -1, 0, 0, 1, 0, 1); this.sign(h * .78, h, h * .39, 0, 0, 0, -1, 1, 0, 1, 0, 1); this.pop(); return this;
  }
  text(w, x, y, z, ry, pal) { return this.sign(w, w / 8, x, y, z, ry, -4, pal, 0, 1, .5, 1); }
  // Dışbükey kesitli gövde. map(u,v,w) → [x,y,z]; edges[i] o yüzü boyayacak işlev, back() eski boyaya döner
  prism(poly, w0, w1, map, edges = {}, caps = true) {
    const n = poly.length, cu = poly.reduce((a, q) => a + q[0], 0) / n, cv = poly.reduce((a, q) => a + q[1], 0) / n, C = V(...map(cu, cv, (w0 + w1) / 2));
    const face = (pts) => { const [a, b, c] = pts.map((q) => V(...q)), nn = b.clone().sub(a).cross(c.clone().sub(a)); const o = nn.dot(a.clone().sub(C)) < 0 ? [...pts].reverse() : pts; for (let i = 1; i < o.length - 1; i++) this.tri(o[0], o[i], o[i + 1]); };
    const col = this.col, mat = this.mat;
    for (let i = 0; i < n; i++) { const p = poly[i], q = poly[(i + 1) % n]; if (edges[i] === null) continue; if (edges[i]) edges[i](); face([map(p[0], p[1], w0), map(q[0], q[1], w0), map(q[0], q[1], w1), map(p[0], p[1], w1)]); this.col = col; this.mat = mat; }
    if (caps) { face(poly.map((q) => map(q[0], q[1], w0))); face(poly.map((q) => map(q[0], q[1], w1))); } return this;
  }
  // Yüzü merkezden dışarı bakan dörtgen (köşe sırası önemsiz)
  outQuad(q, c) { const [a, d, e] = [V(...q[0]), V(...q[1]), V(...q[2])], n = d.clone().sub(a).cross(e.clone().sub(a)); return n.dot(a.sub(V(...c))) < 0 ? this.quad(q[3], q[2], q[1], q[0]) : this.quad(...q); }
  // Tekerlek: eksen z, iki yüzü kapalı; jant açık renk
  wheel(r, w, x, y, z, seg = 10, hub = '#B9BEBE', hr = .55, out = 0) {   // out ±1: yalnız dış yüz çizilir
    this.paint('#1C2022', { r: .9 }); const P = (i, k, zz) => [x + Math.cos(i / seg * TAU) * r * k, y + Math.sin(i / seg * TAU) * r * k, z + zz], n = (i) => [Math.cos(i / seg * TAU), Math.sin(i / seg * TAU), 0];
    for (let i = 0; i < seg; i++) { this.tri(P(i, 1, w / 2), P(i, 1, -w / 2), P(i + 1, 1, -w / 2), n(i), n(i), n(i + 1)); this.tri(P(i, 1, w / 2), P(i + 1, 1, -w / 2), P(i + 1, 1, w / 2), n(i), n(i + 1), n(i + 1)); }
    const faces = out ? [out] : [1, -1];
    for (const s of faces) { const a = (i) => P(s > 0 ? i : -i, 1, s * w / 2); for (let i = 0; i < seg; i++) this.tri([x, y, z + s * w / 2], a(i), a(i + 1)); }
    if (hub) { this.paint(hub, { r: .45, m: .4 }); for (const s of faces) for (let i = 0; i < 8; i++) { const a = (k) => { const g = s * k / 8 * TAU; return [x + Math.cos(g) * r * hr, y + Math.sin(g) * r * hr, z + s * (w / 2 + .012)]; }; this.tri([x, y, z + s * (w / 2 + .03)], a(i), a(i + 1)); } }
    return this;
  }
  // Kesit halkalarından yumuşak gövde; yön kendiliğinden dışarı bakar. cap: [ilk, son] kapaklar
  shell(rings, cap = [true, true], closed = true) {
    const C = rings[0].length, all = rings.flat(), c = V(0, 0, 0); all.forEach((q) => c.add(V(...q))); c.divideScalar(all.length);
    const mid = (rings.length - 1) >> 1, a = V(...rings[mid][0]), n = V(...rings[mid][1]).sub(a).cross(V(...rings[mid + 1][1]).sub(a));
    this.loft(rings, { closed, flip: n.dot(a.clone().sub(c)) < 0 });
    [0, rings.length - 1].forEach((k, e) => { if (!cap[e]) return; const R = rings[k], m = V(0, 0, 0); R.forEach((q) => m.add(V(...q))); m.divideScalar(C); const d = m.clone().sub(c); for (let i = 0; i < C; i++) { const p = V(...R[i]), q = V(...R[(i + 1) % C]), f = p.clone().sub(m).cross(q.clone().sub(m)).dot(d) > 0; f ? this.tri(m.toArray(), R[i], R[(i + 1) % C]) : this.tri(m.toArray(), R[(i + 1) % C], R[i]); } });
    return this;
  }
  // Köşesi yuvarlak yatay dilim halkası
  ring(y, x0, x1, hw, r = .18, rb = r) { const o = []; const K = (cx, cz, a0, q) => { for (let k = 0; k < 3; k++) { const a = a0 + k * TAU / 8; o.push([cx + Math.cos(a) * q, y, cz + Math.sin(a) * q]); } }; K(x1 - r, hw - r, 0, r); K(x0 + rb, hw - rb, TAU / 4, rb); K(x0 + rb, -hw + rb, TAU / 2, rb); K(x1 - r, -hw + r, TAU * .75, r); return o; }
  build() { this.fill(); const g = super.build(); g.setAttribute('aRig', new THREE.Float32BufferAttribute(this.rg, 2)); return g; }
}

// Boya kısayolları
const paints = (b) => ({
  body: () => b.paint(PAL.brand, { r: .42 }), dark: () => b.paint(PAL.brandDark, { r: .5 }), white: () => b.paint('#ECEDE8', { r: .5 }), grey: () => b.paint('#A3ABAD', { r: .5, m: .3 }),
  deck: () => b.paint('#737C7F', { r: .8, m: .2 }), black: () => b.paint('#252B2E', { r: .7 }), rail: () => b.paint('#E9E8DF', { r: .55 }), steel: () => b.paint('#5E686C', { r: .5, m: .5 }),
  yellow: () => b.paint(PAL.paintYellow, { r: .45 }), glass: () => b.paint('#22383F', { r: .1, m: .35 }), lit: (e = 1) => b.paint(PAL.lamp, { r: .15, e }), rope: () => b.paint('#2B3032', { r: .6, m: .3 }),
});
// Korkuluk (kapaksız ince çubuklar): pts yürüyüş yolu, step direk aralığı
function railing(b, pts, step = 2.5, h = 1.1, t = .075) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay, az] = pts[i], [bx, by, bz] = pts[i + 1], L = Math.hypot(bx - ax, by - ay, bz - az), n = Math.max(1, Math.round(L / step));
    b.bar([ax, ay + h, az], [bx, by + h, bz], t); b.bar([ax, ay + h * .5, az], [bx, by + h * .5, bz], t * .75);
    for (let k = i ? 1 : 0; k <= n; k++) { const f = k / n, x = ax + (bx - ax) * f, y = ay + (by - ay) * f, z = az + (bz - az) * f; b.bar([x, y, z], [x, y + h, z], t); }
  }
}
// Projektör: gövde + aşağı/öne bakan ışıklı yüz. dz yüzün baktığı yatay yön (+1 deniz, -1 kara)
function flood(b, x, y, z, dz = 1, s = 1) {
  b.push(x, y, z, .75 * dz, 0, 0, s); b.paint('#4B5559', { r: .5, m: .4 }).box(.95, .42, .5, 0, .06, 0); b.paint('#F3F1E6', { r: .3, e: 6 }).box(.86, .15, .54, 0, -.2, 0); b.pop();
}
// Zikzak merdiven: z boyunca gider gelir
function stairs(b, C, x, z0, z1, y0, y1, w = .8, fh = 3.2) {
  const n = Math.round((y1 - y0) / fh), h = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const a = i % 2 ? z1 : z0, c = i % 2 ? z0 : z1, ya = y0 + i * h, yb = ya + h, d = Math.sign(c - a);
    C.deck(); b.bar([x, ya, a], [x, yb, c], w, .1); b.box(w + .1, .08, 1.05, x, yb, c + d * .5);
    C.rail(); for (const s of [-1, 1]) { const X = x + s * w / 2; b.bar([X, ya + 1, a], [X, yb + 1, c], .07); b.bar([X, yb, c], [X, yb + 1.05, c], .07); }
    b.bar([x - w / 2 - .9, yb - .1, c + d * .4], [x + w / 2, yb - .1, c + d * .4], .12, .2); b.bar([x - w / 2, yb + 1.05, c + d], [x + w / 2, yb + 1.05, c + d], .07); b.bar([x + w / 2, yb + 1.05, c], [x + w / 2, yb + 1.05, c + d], .07); b.bar([x + w / 2, yb, c + d], [x + w / 2, yb + 1.05, c + d], .07);
  }
}
// Operatör kabini: öne ve aşağı bakan eğik cam. Merkez (x,y,z), yüz +z
function cabin(b, C, x, y, z, w = 2.2, s = 1) {
  const P = [[-1.35, 1.25], [1.15, 1.25], [1.5, .05], [.95, -1.25], [-1.35, -1.25]], M = (u, v, k) => [x + k, y + v * s, z + u * s]; w *= s;
  C.white(); b.prism(P, -w / 2, w / 2, M);
  const G = (i, m) => { const p = P[i], q = P[(i + 1) % 5], d = V(0, q[1] - p[1], q[0] - p[0]).normalize(), nrm = [-d.y, d.z]; const f = .1; const A = [p[0] + (q[0] - p[0]) * f + nrm[0] * .03, p[1] + (q[1] - p[1]) * f + nrm[1] * .03], B = [q[0] - (q[0] - p[0]) * f + nrm[0] * .03, q[1] - (q[1] - p[1]) * f + nrm[1] * .03]; return [A, B, m]; };
  for (const i of [1, 2]) { const [A, B] = G(i); for (const k of [-1, 1]) { const x0 = k * w * .03, x1 = k * w * .45; const q = [M(A[0], A[1], x0), M(B[0], B[1], x0), M(B[0], B[1], x1), M(A[0], A[1], x1)]; b.paint('#2C464C', { r: .08, m: .3, e: .5 }); b.outQuad(q, [x, y, z]); } }
  b.paint('#33504F', { r: .1, m: .3, e: .85 }); for (const k of [-1, 1]) { b.box(.05, 1.15 * s, 1.0 * s, x + k * w / 2, y + .32 * s, z + .35 * s); b.box(.05, .95 * s, .7 * s, x + k * w / 2, y + .42 * s, z - .75 * s); }
  C.glass(); b.box(w * .8, .05, 1.5 * s, x, y - 1.26 * s, z + .1 * s);                                       // cam taban
  C.dark(); b.box(w + .14, .16, 2.9 * s, x, y + 1.33 * s, z - .1); C.grey(); b.box(.9, .4, .9, x - .3, y + 1.6 * s, z - .5);
}
// Yürüyen kedi üstü vinç kepçesi (spreader). Kök: tutulan konteynerin üst merkezi (y=0). rx, rz halat aralığı
function spreader(b, C, rx, rz, auto = false) {
  b.part(3); C.yellow();
  for (const s of [-1, 1]) { b.box(6.4, .56, .42, 0, .5, s * .58, .05); b.box(11.7, .34, .26, 0, .46, s * .58); }        // ana kirişler, teleskopik kollar
  for (const s of [-1, 1]) {
    b.box(.5, .5, 2.44, s * 5.82, .42, 0, .05); b.box(.3, .4, 1.5, s * 3.05, .5, 0);
    for (const k of [-1, 1]) {                                                                                             // köşe başlıkları, kılavuz pabuçları, kilit lambası
      C.steel(); b.box(.34, .34, .34, s * 5.93, .19, k * 1.06); C.yellow(); b.push(s * 6.18, .52, k * 1.0, 0, 0, s * -.35); b.box(.07, .9, .34, 0, .22, 0); b.pop(); b.push(s * 5.6, .52, k * 1.28, k * .35, 0, 0); b.box(.34, .9, .07, 0, .22, 0); b.pop();
      b.paint('#ffffff', { r: .3 }); b.mat[2] = -2; b.box(.22, .22, .22, s * 5.82, .8, k * .72); C.yellow();
    }
  }
  C.dark(); b.box(1.5, .5, .9, 2.0, 1.02, 0); C.black(); b.box(1.3, .5, .8, -2.0, 1.0, 0); C.grey(); b.cyl(.55, .75, .55, 0, .78, 0, 8);
  C.body(); for (const s of [-1, 1]) b.box(rx * 2 + .9, .42, .3, 0, 1.55, s * rz, .04); for (const s of [-1, 1]) { b.box(.36, .42, rz * 2, s * rx, 1.55, 0); b.box(.3, .6, .3, s * 1.1, 1.12, .58); b.box(.3, .6, .3, s * 1.1, 1.12, -.58); }
  for (const s of [-1, 1]) for (const k of [-1, 1]) { C.steel(); b.cyl(.36, .36, .16, s * rx, 1.98, k * rz - .08, 8, true, Math.PI / 2); }
  if (auto) { b.paint('#ffffff', { r: .4 }); b.box(.5, .3, .5, 0, 1.55, 0); }
}
// Halatlar: arabadan (y = ya) kepçe makaralarına
function ropes(b, C, rx, rz, ya, r = .05) { C.rope(); for (const s of [-1, 1]) for (const k of [-1, 1]) { b.link([s * rx + .3, 1.98, k * rz], 3, 0, [s * rx + .3, ya, k * rz], 2, 0, r, [0, 1, 0], 3); b.link([s * rx - .3, 1.98, k * rz], 3, 0, [s * rx - .3, ya, k * rz], 2, 0, r, [0, 1, 0], 3); } }
// Askılı enerji kablosu: sabit uçtan arabaya kadar toplanıp açılan ilmekler
function festoon(b, x, y, zA, n = 9, sag = 2.3) {
  b.paint('#20262A', { r: .7 }); const S = 4;
  for (let i = 0; i < n; i++) for (let k = 0; k < S; k++) { const P = (f) => { const w = (i + f) / n; return [[x, y - sag * 4 * f * (1 - f), zA * (1 - w)], w]; }, [p, wp] = P(k / S), [q, wq] = P((k + 1) / S); b.link(p, 16, wp, q, 16, wq, .13, [0, .4, 1], 3); }
  b.paint('#8C959A', { r: .5, m: .4 }); for (let i = 0; i <= n; i++) { const w = i / n; b.link([x, y - .1, zA * (1 - w) - .18], 16, w, [x, y - .1, zA * (1 - w) + .18], 16, w, .16, [0, 0, 1], 4); }
}

// ================================================================ vinç malzemesi
let _sign = null;
function signTexture() {                                    // üst yarı: rakamlar 0-9, alt yarı: terminal adı
  if (_sign) return _sign; const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256; const c = cv.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, 1024, 256); c.fillStyle = '#fff';
  for (let d = 0; d < 10; d++) { const st = { weight: .19 }; strokeText(c, '' + d, d * 100 + 50 - strokeWidth('' + d, st) * 46, 18, 92, st); }
  const st = { weight: .21, gap: .22 }, w = strokeWidth('TWO TIDES', st) * 84, x0 = (1024 - w - 150) / 2; strokeText(c, 'TWO TIDES', x0 + 150, 150, 84, st);
  c.strokeStyle = '#fff'; c.lineWidth = 15; for (const y of [170, 208]) { c.beginPath(); c.moveTo(x0, y); c.bezierCurveTo(x0 + 28, y - 34, x0 + 36, y + 34, x0 + 62, y); c.bezierCurveTo(x0 + 88, y - 34, x0 + 96, y + 34, x0 + 122, y); c.stroke(); }  // iki gelgit dalgası
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.anisotropy = 8; return (_sign = t);
}
const RIG_GLSL = /* glsl */`
attribute vec2 aRig; uniform mat4 uP[6];
mat4 rigMatrix(){ int a=int(mod(aRig.x,8.)+.5), b=int(aRig.x/8.+.01); mat4 A=uP[a]; return aRig.y>0. ? A*(1.-aRig.y)+uP[b]*aRig.y : A; }
`;
function rigMaterial(P) {
  const m = kitMaterial(), base = m.onBeforeCompile;
  m.onBeforeCompile = (s) => {
    base(s); s.uniforms.uP = P.uP; s.uniforms.uNum = P.uNum; s.uniforms.uLock = P.uLock; s.uniforms.uSign = { value: signTexture() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vRigY;\n' + RIG_GLSL)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  mat4 rigM = rigMatrix(); objectNormal = mat3(rigM)*objectNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = (rigM*vec4(transformed,1.)).xyz; vRigY = transformed.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec2 uNum; uniform float uLock; uniform sampler2D uSign; varying float vRigY;')
      .replace('float roughnessFactor =', `
        vec3 rigE = vec3(0.);
        if (vMat.z < -.5) {
          vec3 c = vColor.rgb;
          if (vMat.z > -1.5) { float d = c.b < .5 ? uNum.x : uNum.y; float k = texture2D(uSign, vec2((d + c.r)*100./1024., c.g*.5)).r; diffuseColor.rgb = mix(vec3(.86,.86,.82), vec3(.02,.03,.04), k); rigE = diffuseColor.rgb*.35; }
          else if (vMat.z > -2.5) { diffuseColor.rgb = mix(vec3(.9,.03,.02), vec3(.03,.8,.12), uLock); rigE = diffuseColor.rgb*(.7 + 4.*smoothstep(.12,.75,uNight)); }
          else if (vMat.z > -3.5) { float bl = smoothstep(.0,.25,sin(uTime*2.6)); diffuseColor.rgb = vec3(.75,.03,.02); rigE = vec3(1.,.05,.03)*(.25 + 6.*bl*smoothstep(.12,.7,uNight)); }
          else { float k = texture2D(uSign, vec2(c.r, c.g)).r; diffuseColor.rgb = c.b < .5 ? mix(vec3(.871,.187,.013), vec3(.86,.86,.82), k) : mix(vec3(.84,.85,.81), vec3(.87,.19,.015), k); }
          if (vMat.z < -3.5 || vMat.z > -1.5) diffuseColor.rgb *= 1. - uWet*.2;
        }
        float roughnessFactor =`)
      .replace('totalEmissiveRadiance += vColor.rgb * vMat.z * smoothstep(.12,.75,uNight);', `float rigN = smoothstep(.12,.75,uNight); totalEmissiveRadiance += diffuseColor.rgb*vec3(1.,.80,.52)*rigN*(.045 + .30*exp(-max(vRigY,0.)/8.));   // gece: kendi projektörlerinin yansıması
        totalEmissiveRadiance += vMat.z < -.5 ? (vMat.z > -1.5 ? rigE*rigN : rigE) : vColor.rgb*vMat.z*rigN;`);
  };
  m.customProgramCacheKey = () => 'btt-rig';
  const d = new THREE.MeshDepthMaterial();
  d.onBeforeCompile = (s) => { s.uniforms.uP = P.uP; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + RIG_GLSL).replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = (rigMatrix()*vec4(transformed,1.)).xyz;'); };
  d.customProgramCacheKey = () => 'btt-rig-depth';
  return [m, d];
}

// Işık havuzu: toplamalı, geceye bağlı. HEAD: araç farı (uv.x ileri, uv.y yan), değilse yuvarlak
const poolMat = {};
function poolMaterial(head) {
  return (poolMat[head] ??= new THREE.ShaderMaterial({
    uniforms: { uNight: U.uNight, uWet: U.uWet, uC: { value: new THREE.Color(head ? '#FFE9C8' : '#FFE4BC') } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, defines: head ? { HEAD: 1 } : {},
    vertexShader: `varying vec2 vU; void main(){ vU=uv; vec4 p=vec4(position,1.);
      #ifdef USE_INSTANCING
        p=instanceMatrix*p;
      #endif
      gl_Position=projectionMatrix*modelViewMatrix*p; }`,
    fragmentShader: `varying vec2 vU; uniform float uNight,uWet; uniform vec3 uC; void main(){ float k;
      #ifdef HEAD
        float x=clamp(vU.x,0.,1.), w=.10+.55*x, a=abs(vU.y)-.16*(1.-x*.6); k=exp(-a*a/(w*w)*3.2)*smoothstep(0.,.10,x)*pow(max(0.,1.-x),1.6)*smoothstep(1.,.75,abs(vU.y))*.55;
      #else
        float r=min(1.,dot(vU,vU)); k=1.-r; k=k*k*k*.24;
      #endif
      gl_FragColor=vec4(uC*k*smoothstep(.12,.75,uNight)*(1.+uWet*.6),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  }));
}
// pools: [x, z, rx, rz] elipsler, zeminin 6 cm üstünde
function poolGeometry(pools, y = .06) {
  const p = [], u = []; for (const [x, z, a, c] of pools) for (const [i, j] of [[-1, 1], [1, 1], [1, -1], [-1, 1], [1, -1], [-1, -1]]) { p.push(x + i * a, y, z + j * c); u.push(i, j); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.computeBoundingSphere(); return g;
}

// Fareyle seçim: gövdeyi saran kaba kutular (son kutu bom ise yalnız bom inikken geçerli)
const _ray = new THREE.Ray(), _inv = new THREE.Matrix4(), _hit = V(0, 0, 0);
function boxRaycast(rc, out) {
  const { pick, st } = this.userData; _inv.copy(this.matrixWorld).invert(); _ray.copy(rc.ray).applyMatrix4(_inv); let best = Infinity, pt = null;
  for (const [box, boom] of pick) { if (boom && st.boom > .15) continue; if (!_ray.intersectBox(box, _hit)) continue; const w = _hit.clone().applyMatrix4(this.matrixWorld), d = rc.ray.origin.distanceTo(w); if (d < best) { best = d; pt = w; } }
  if (pt && best >= rc.near && best <= rc.far) out.push({ distance: best, point: pt, object: this });
}
const box3 = (x0, y0, z0, x1, y1, z1) => new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1));

// ================================================================ ortak vinç denetleyicisi
const _cache = {}, _e = new THREE.Euler(), _q = new THREE.Quaternion(), _one = V(1, 1, 1), _p = V(0, 0, 0);
// spec: { geo, pool, ya (halat üst kotu), lift, z0, z1, eye:[x,y,z], hinge:{y,z}, stays:[{a:[y,z], b:[y,z] (bom yerel)}], railZ }
function crane(spec) {
  const P = { uP: { value: Array.from({ length: 6 }, () => new THREE.Matrix4()) }, uNum: { value: new THREE.Vector2(0, 1) }, uLock: { value: 0 } }, M = P.uP.value;
  const [mat, depth] = rigMaterial(P), group = new THREE.Group(), mesh = new THREE.Mesh(spec.geo, mat); mesh.customDepthMaterial = depth; mesh.raycast = boxRaycast; mesh.userData = { pick: spec.pick, st: null }; mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
  const pool = new THREE.Mesh(spec.pool, poolMaterial(false)); pool.renderOrder = 2; pool.visible = false; group.add(pool);
  const spr = new THREE.Object3D(); spr.matrixAutoUpdate = false; group.add(spr);
  const cab = new THREE.Object3D(); group.add(cab);
  const st = { boom: 0, z: spec.home, y: spec.lift, ax: 0, az: 0 }; mesh.userData.st = st;
  // Operatör bakışı: kamera gibi -Z yönüne bakar; öne (+z) ve aşağı, kepçeyi izler
  cab.rotation.set(-1.1, Math.PI, 0, 'YXZ');
  const pose = () => {
    M[2].makeTranslation(0, 0, st.z);
    const L = spec.ya - st.y, dx = Math.sin(st.ax) * L, dz = Math.sin(st.az) * L, dy = L * (1 - Math.cos(st.ax) * Math.cos(st.az));
    _e.set(-st.az * .3, 0, st.ax * .3); _q.setFromEuler(_e); _p.set(dx, st.y + dy, st.z + dz); M[3].compose(_p, _q, _one);
    spr.matrix.copy(M[3]); spr.position.copy(_p); spr.quaternion.copy(_q); spr.matrixWorldNeedsUpdate = true;
    cab.position.set(spec.eye[0], spec.eye[1], st.z + spec.eye[2]); cab.rotation.x = -.9 * Math.atan2(Math.max(1, spec.eye[1] - st.y), -spec.eye[2]);
  };
  const poseBoom = () => {
    if (!spec.hinge) return; const th = st.boom * 80 * Math.PI / 180, c = Math.cos(th), s = Math.sin(th), hy = spec.hinge.y, hz = spec.hinge.z;
    M[1].makeRotationX(-th); M[1].setPosition(0, hy, hz);
    for (let i = 0; i < 2; i++) {                            // askı çubuğu: iki eşit kol, orta mafsal aşağı katlanır
      const S = spec.stays[i], by = hy + S.b[0] * c + S.b[1] * s, bz = hz - S.b[0] * s + S.b[1] * c, ey = by - S.a[0], ez = bz - S.a[1], D = Math.hypot(ey, ez) || 1, h = Math.sqrt(Math.max(0, S.l * S.l - D * D / 4));
      let ny = -ez / D, nz = ey / D; if (ny > 0) { ny = -ny; nz = -nz; }
      // bom kalktıkça mafsal ağırlığıyla iki uç arasında aşağı sarkar (halka ağırlıklı ip çözümü)
      const V2 = Math.sqrt(Math.max(1, 4 * S.l * S.l - ez * ez)), yj = (by + S.a[0] - V2) / 2, g = (S.a[0] - yj) / V2, zj = S.a[1] + ez * g, w = smooth(st.boom * 1.5);
      M[4 + i].makeTranslation(0, lerp((by + S.a[0]) / 2 + ny * h, yj, w), lerp((bz + S.a[1]) / 2 + nz * h, zj, w));
    }
  };
  if (spec.stays) for (const S of spec.stays) S.l = Math.hypot(S.a[0] - spec.hinge.y - S.b[0], S.a[1] - spec.hinge.z - S.b[1]) / 2 + .01;
  pose(); poseBoom();
  return {
    group, mesh, spreader: spr, cabin: cab, lift: spec.lift, reach: spec.z1, reachMin: spec.z0, clearY: spec.clearY, state: st,
    setBoom(k) { k = clamp(k); if (k !== st.boom) { st.boom = k; poseBoom(); } },
    setTrolley(z) { st.z = clamp(z, spec.z0, spec.z1); pose(); },
    setHoist(y) { st.y = Math.min(y, spec.lift); pose(); },
    setSway(ax, az) { st.ax = ax; st.az = az; pose(); },
    setGantry(x) { group.position.x = x; },
    setNumber(n) { P.uNum.value.set(Math.floor(n / 10) % 10, n % 10); },
    setLocked(v) { P.uLock.value = v ? 1 : 0; },
    update() { pool.visible = U.uNight.value > .1; },
    dispose() { mat.dispose(); depth.dispose(); },           // geometri ortaktır, silinmez
  };
}

// ================================================================ STS: rıhtım vinci
// Yerel kök: rıhtım kenarı, y=0 beton üstü. Deniz ayağı z=-4, kara ayağı z=-28. Bom +z yönünde.
const STS = {
  1: { out: 24, lift: 24, hg: 30, gh: 2.8, apex: 48, leg: [1.05, 1.15], py: 15.1, tail: -40, wheels: 4, stay: [.46, .9], house: [6.4, 3.4, 7.5] },
  2: { out: 36, lift: 34, hg: 40.5, gh: 2.7, apex: 64, leg: [1.2, 1.4], py: 15.4, tail: -41, wheels: 6, stay: [.44, .9], house: [7.2, 3.9, 10] },
  3: { out: 50, lift: 46, hg: 53, gh: 2.5, apex: 83, leg: [1.35, 1.7], py: 15.8, tail: -43, wheels: 8, stay: [.42, .88], house: [7.8, 4.5, 12.5] },
};
const LX = 8.5, ZS = -4, ZL = -28, HZ = -1.4, GX = 3.05;

// Düzlem kafes çifti: iki yan kafes + üst bağlantılar (altı açık, araba içinden geçer)
function twinTruss(b, z0, z1, y0, y1, x, n, t) {
  const Z = (i) => z0 + (z1 - z0) * i / n;
  for (const s of [-1, 1]) {
    b.bar([s * x, y0, z0], [s * x, y0, z1], t * 1.25, t * 1.5); b.bar([s * x, y1, z0], [s * x, y1, z1], t * 1.15, t * 1.15);
    for (let i = 0; i <= n; i++) b.bar([s * x, y0, Z(i)], [s * x, y1, Z(i)], t * .62);
    for (let i = 0; i < n; i++) b.bar([s * x, i % 2 ? y1 : y0, Z(i)], [s * x, i % 2 ? y0 : y1, Z(i + 1)], t * .62);
  }
  for (let i = 0; i <= n; i++) b.bar([-x, y1, Z(i)], [x, y1, Z(i)], t * .6);
  for (let i = 0; i < n; i++) b.bar([i % 2 ? x : -x, y1, Z(i)], [i % 2 ? -x : x, y1, Z(i + 1)], t * .45);
}
function bogies(b, C, cx, z, n) {                            // ray üstü tekerlek takımı: dengeleme kirişleri
  const sp = n === 4 ? 1.35 : n === 6 ? 1.02 : .83, r = n === 4 ? .42 : .37;
  for (let i = 0; i < n; i++) b.wheel(r, .2, cx + (i - (n - 1) / 2) * sp, r, z, 8, '#8E979A', .5);
  C.steel(); for (let i = 0; i < n / 2; i++) { const x = cx + (i * 2 - n / 2 + 1) * sp; for (const s of [-1, 1]) b.box(sp * 1.75, .42, .14, x, r + .26, z + s * .24); b.box(.5, .3, .5, x, r + .5, z); }
  C.body(); if (n === 8) { for (const s of [-1, 1]) b.box(sp * 2.7, .62, .62, cx + s * sp * 2, 1.38, z, .06); b.box(sp * 5, .85, .8, cx, 2.12, z, .08); } else b.box(sp * (n - 1.6), .9, .7, cx, 1.55, z, .08);
  b.box(1.5, 1.6, 1.0, cx, 2.8, z, .08); C.yellow(); for (const s of [-1, 1]) b.box(.22, .5, .5, cx + s * (sp * (n - 1) / 2 + r + .06), .62, z);
}
function buildSTS(tier) {
  const p = STS[tier], b = new Rig(), C = paints(b), { hg, gh, py, apex, tail, out } = p, top = hg + gh, L = out + 4.2 - HZ, [lx, lz] = p.leg, twin = tier === 3, tw = tier === 1;
  const ty = top + .85;                                       // üst enine kiriş ekseni
  // --- yürüyüş takımı, alt kirişler
  for (const z of [ZS, ZL]) { for (const s of [-1, 1]) bogies(b, C, s * LX, z, p.wheels); C.body(); b.box(LX * 2 + lx + .5, 1.45, lz * .86, 0, 4.15, z, .1); }
  // --- bacaklar: alttan üste, birleşimlerde levha
  for (const s of [-1, 1]) for (const z of [ZS, ZL]) {
    C.body(); b.box(lx, ty + .7 - 4.7, lz, s * LX, (ty + .7 + 4.7) / 2, z, .12); b.box(lx + .25, 1.9, lz + .3, s * LX, py, z, .1); b.box(lx + .5, 1.0, lz + .3, s * LX, 5.1, z, .1);
    C.dark(); for (let k = 1, m = Math.round((ty - py) / 11); k < m; k++) b.box(lx + .12, .3, lz + .12, s * LX, py + (ty - py) * k / m, z); b.box(.06, 1.7, .8, s * (LX + lx / 2 + .02), 7, z); C.white(); b.box(lx + .05, 1.1, lz + .05, s * LX, py + 2.4, z);
    C.grey(); b.bar([s * (LX - lx / 2 - .06), 5.5, z + .25], [s * (LX - lx / 2 - .06), hg, z + .25], .1, .3);                // kablo tavası
  }
  // --- portal: boyuna ve enine kirişler
  C.body(); for (const s of [-1, 1]) { b.box(lx * .86, 1.5, 24 - lz, s * LX, py, -16, .1); b.box(lx * .7, 1.1, 24 - lz, s * LX, ty, -16, .08); }
  for (const z of [ZS, ZL]) { b.box(LX * 2 - lx, 1.35, lz * .66, 0, py, z, .1); b.box(LX * 2 - lx, 1.6, lz * .82, 0, ty, z, .1); for (const s of [-1, 1]) { b.prism([[0, 0], [2.1, 0], [0, -2.3]], z - .22, z + .22, (u, v, w) => [s * (LX - lx / 2 - u), ty - .8 + v, w]); } }
  // --- yan çaprazlar
  for (const s of [-1, 1]) {
    if (twin) { b.tube([s * LX, py + .9, ZL + .7], [s * LX, ty - 1, ZS - .5], .52, 8); b.tube([s * LX, py + 17.5, ZL + .5], [s * LX, py + 17.5, -16], .3, 6); }
    else { b.tube([s * LX, ty - .5, ZL + .4], [s * LX, py + .7, -16], .36, 8); b.tube([s * LX, ty - .5, ZS - .4], [s * LX, py + .7, -16], .36, 8); if (tw) b.tube([s * LX, (ty + py) / 2, ZL], [s * LX, (ty + py) / 2, ZS], .24, 6); }
  }
  if (tw) for (const z of [ZL]) { b.tube([-LX, py + .5, z], [0, ty - .8, z], .28, 6); b.tube([LX, py + .5, z], [0, ty - .8, z], .28, 6); }
  // --- sabit kiriş (kara tarafı)
  if (tw) twinTruss(b, tail, HZ - .15, hg + .1, top - .1, GX, 13, .42);
  else for (const s of [-1, 1]) { b.box(.95, gh, HZ - .1 - tail, s * GX, hg + gh / 2, (HZ - .1 + tail) / 2, .08); C.dark(); b.bar([s * (GX - .5), hg + .5, tail], [s * (GX - .5), hg + .5, HZ - .1], .22, .3); C.body(); }
  b.box(GX * 2 + 1, gh * .8, .8, 0, hg + gh * .55, tail + .3, .08);
  for (const z of [ZS, ZL]) for (const s of [-1, 1]) b.box(1.3, .5, lz * .9, s * GX, top + .05, z);                             // asma plakaları
  C.steel(); for (const s of [-1, 1]) b.cyl(.42, .42, 1.3, s * GX - .65, top, HZ, 8, true, 0, -Math.PI / 2);                    // bom mafsalları
  // --- A çerçevesi ve arka gergiler
  C.body(); const y0 = ty + .7, ax = 2.5, az = ZS - .3;
  for (const s of [-1, 1]) {
    b.bar([s * LX, y0, ZS], [s * ax, apex, az], twin ? 1.0 : .8, twin ? 1.05 : .85);
    const bx = twin ? GX : LX; b.tube([s * ax, apex - .5, az - .3], [s * bx, twin ? top + .2 : y0, ZL - (twin ? 1.2 : 0)], twin ? .42 : .34, 8);
  }
  const mid = (f) => [LX + (ax - LX) * f, y0 + (apex - y0) * f]; const [m1, h1] = mid(.42), [m2, h2] = mid(.74); b.bar([-m1, h1, az], [m1, h1, az], .6, .7); b.bar([-m2, h2, az], [m2, h2, az], .45, .5);
  b.bar([-m1, h1, az], [m2, h2, az], .3); b.bar([m1, h1, az], [-m2, h2, az], .3); b.bar([-LX + .4, y0, az], [0, h1, az], .34); b.bar([LX - .4, y0, az], [0, h1, az], .34);
  C.white(); b.box(ax * 2 + 1.6, 1.25, 1.5, 0, apex, az, .1); C.steel(); for (const s of [-1, 0, 1]) b.cyl(.62, .62, .3, s * 1.5 - .15, apex + .95, az + .3, 10, true, 0, -Math.PI / 2);
  C.deck(); b.box(ax * 2 + 2.6, .1, 3, 0, apex - .75, az); C.rail(); { const X = ax + 1.3, y = apex - .7; railing(b, [[-X, y, az + 1.5], [X, y, az + 1.5], [X, y, az - 1.5], [-X, y, az - 1.5], [-X, y, az + 1.5]], 2.2); }
  C.grey(); b.bar([ax, apex + .6, az], [ax, apex + 4.6, az], .14); b.bar([-ax, apex + .6, az], [-ax, apex + 3, az], .1); b.bar([ax - .5, apex + 3.6, az], [ax + .5, apex + 3.6, az], .1); b.paint('#D8362F', { r: .3 }); b.mat[2] = -3; b.box(.42, .5, .42, ax, apex + 4.8, az);
  // --- makine dairesi (kara ucunda, kirişin üstünde)
  { const [w, h, d] = p.house, y = top + .45, z = tail + d / 2 + .4, W = w / 2;
    C.deck(); b.box(w + 1.9, .28, d + 1.6, 0, y - .14, z); C.body(); for (const s of [-1, 1]) b.box(.4, .4, d + 1.4, s * (W + .3), y - .42, z);
    C.white(); b.box(w, h, d, 0, y + h / 2, z, .14); C.body(); b.box(w + .2, .26, d + .2, 0, y + h + .06, z, .06); b.box(w + .06, .42, d + .06, 0, y + .22, z);
    C.grey(); const nl = Math.round(d / 2.6); for (let i = 0; i < nl; i++) for (const s of [-1, 1]) { const zz = z - d / 2 + d * (i + .5) / nl; if (s > 0 && i === nl - 1) continue; for (let k = 0; k < 3; k++) b.box(.08, .16, d / nl * .62, s * (W + .02), y + .95 + k * .3, zz); }
    C.steel(); b.box(.08, 2, .95, W + .02, y + 1.05, z + d / 2 - .9); b.box(.95, 2, .08, -W * .5, y + 1.05, z + d / 2 + .02);
    b.windows(w * .5, .9, 3, 1, w * .18, y + h * .62, z + d / 2 + .03, 0, { ratio: .7, seed: tier }); b.windows(w * .6, .9, 3, 1, 0, y + h * .5, z - d / 2 - .03, Math.PI, { ratio: .7, seed: tier + 3 });
    b.text(Math.min(d * .82, 9.4), W + .05, y + h * .66, z, Math.PI / 2, 1); b.text(Math.min(d * .82, 9.4), -W - .05, y + h * .66, z, -Math.PI / 2, 1);
    C.grey(); for (let i = 0; i < (tw ? 1 : 3); i++) { b.box(1.5, .75, 1.5, (i % 2 ? 1 : -1) * w * .2, y + h + .5, z - d * .3 + i * d * .3); C.black(); b.cyl(.5, .5, .08, (i % 2 ? 1 : -1) * w * .2, y + h + .88, z - d * .3 + i * d * .3, 8); C.grey(); }
    C.rail(); const X = W + .9, Z0 = z - d / 2 - .75, Z1 = z + d / 2 + .75; railing(b, [[X, y, Z1], [X, y, Z0], [-X, y, Z0], [-X, y, Z1]], 2.6); }
  // --- yürüyüş yolları: kiriş dışı, portal üstü
  const walk = (x, y, z0, z1, side) => { C.deck(); b.box(.85, .07, z1 - z0, x, y, (z0 + z1) / 2); C.rail(); railing(b, [[x + side * .42, y, z0], [x + side * .42, y, z1]], 2.8); };
  const wx = GX + (tw ? .7 : .95); for (const s of tw ? [1] : [-1, 1]) walk(s * wx, hg + .55, p.tail + p.house[2] * .0 + .5, HZ - .3, s);
  walk(LX, py + .8, ZL + 1, ZS - 1, 1); { C.deck(); b.box(LX * 2 - 1.6, .07, .9, 0, py + .72, ZS - .1); C.rail(); railing(b, [[-LX + 1, py + .74, ZS + .36], [LX - 1, py + .74, ZS + .36]], 2.8); }
  // --- merdiven kulesi, asansör
  stairs(b, C, LX + lx / 2 + .55, ZL - 2.1, ZL + 2.1, 1.0, twin ? hg + .6 : hg + .5, .8, twin ? 3.7 : 3.4);
  if (twin) { const ex = -LX - lx / 2 - .85; C.grey(); for (const s of [-1, 1]) b.bar([ex, 3, ZL + s * .75], [ex, hg + 1, ZL + s * .75], .2); for (let y = 6; y < hg; y += 4.6) { b.bar([ex, y, ZL - .75], [ex, y, ZL + .75], .12); b.bar([ex, y, ZL], [-LX, y, ZL], .14); } C.white(); b.box(1.3, 2.4, 1.3, ex - .25, 13, ZL, .08); b.paint('#33504F', { r: .1, m: .3, e: 1.1 }); b.box(.05, 1, .8, ex - .92, 13.3, ZL); C.steel(); b.box(1.7, 2.6, 1.8, ex, 2.6, ZL); }
  // --- elektrik panosu, kablo makarası, numara levhaları, projektörler
  C.white(); b.box(3.4, 2.3, 1.6, -4.6, py + 1.85, ZL, .08); C.steel(); b.box(.9, 1.8, .06, -5.2, py + 1.75, ZL + .82); b.box(.9, 1.8, .06, -4.0, py + 1.75, ZL + .82);
  { const R = tw ? 1.55 : 2.0, x = -3.9, y = 4.9 + R, z = ZS + .1; C.body(); b.cyl(R, R, .1, x, y, z + .36, 16, true, -Math.PI / 2); C.white(); b.cyl(R, R, .1, x, y, z - .26, 16, true, -Math.PI / 2); C.black(); b.cyl(R * .86, R * .86, .5, x, y, z + .27, 14, false, -Math.PI / 2); C.steel(); b.cyl(.34, .34, 1.1, x, y, z + .5, 8, true, -Math.PI / 2); for (let i = 0; i < 3; i++) { const a = i * TAU / 6; b.bar([x - Math.cos(a) * R * .95, y - Math.sin(a) * R * .95, z + .4], [x + Math.cos(a) * R * .95, y + Math.sin(a) * R * .95, z + .4], .16, .08); } C.body(); b.bar([x, 4.8, z], [x, y, z], .4, .5); C.grey(); b.box(1.1, .9, .9, x + 1.9 + R * .4, 5.3, z); }
  const ph = tw ? 1.9 : 2.3; b.plate(ph, 0, py + .8 + ph * .62, ZS + .55, 0); b.plate(ph, 1.2, py + .8 + ph * .62, ZL - .75, Math.PI); C.steel(); for (const z of [ZS + .4, ZL - .6]) for (const s of [-1, 1]) b.bar([(z < -20 ? 1.2 : 0) + s * ph * .6, py + .6, z], [(z < -20 ? 1.2 : 0) + s * ph * .6, py + .8 + ph, z], .12);
  for (const x of [-5.4, 5.4]) flood(b, x, py - .85, ZS + .5, 1); for (const x of [-4.4, 4.4]) flood(b, x, py - .85, ZL + .7, 1); for (const z of [-11, -21]) for (const s of [-1, 1]) flood(b, s * (LX - .6), py - .95, z, 0);
  for (const s of [-1, 1]) { flood(b, s * (LX - 1.2), ty - 1.1, ZS + .9, 1, 1.25); flood(b, s * (GX + .7), hg - .25, -12, 0, 1.1); flood(b, s * (GX + .7), hg - .25, -20, 0, 1.1); }
  festoon(b, -(GX + (tw ? .85 : 1.6)), hg + .35, tail + 1, twin ? 11 : 8, 2.1); C.grey(); b.bar([-(GX + (tw ? .85 : 1.6)), hg + .55, tail + .5], [-(GX + (tw ? .85 : 1.6)), hg + .55, HZ - .2], .14, .2);

  // --- BOM (yerel: mafsal kökte, +z ileri, kiriş altı y=-gh)
  b.part(1); C.body(); const s1 = p.stay[0] * L, s2 = p.stay[1] * L;
  if (twin) {
    for (const s of [-1, 1]) { b.box(.95, gh, L - 5, s * GX, -gh / 2, (L - 5) / 2 + .1, .08); b.prism([[L - 4.9, 0], [L, 0], [L, -gh * .55], [L - 4.9, -gh]], s * GX - .475, s * GX + .475, (u, v, w) => [w, v, u]); C.dark(); b.bar([s * (GX - .5), -gh + .5, .1], [s * (GX - .5), -gh + .5, L - .6], .22, .3); C.body(); }
    for (const z of [s1, s2]) { for (const s of [-1, 1]) b.box(.5, 1.5, .8, s * GX, .7, z); b.box(GX * 2 + .5, .55, .8, 0, 1.4, z, .06); }
    for (const s of [-1, 1]) b.text(15, s * (GX + .5), -gh * .47, L * .64, s * Math.PI / 2, 0);
  } else { twinTruss(b, .15, L - .3, -gh + .1, -.1, GX, tw ? 9 : 13, tw ? .42 : .46); for (const z of [s1, s2]) b.box(GX * 2 + .5, .4, .5, 0, .1, z); }
  C.white(); b.box(GX * 2 + 1.1, twin ? 1.1 : .9, .7, 0, twin ? -.6 : -gh * .5, L - .2, .06); C.steel(); for (const z of [s1, s2]) for (const s of [-1, 1]) b.prism([[-.7, 0], [.7, 0], [.18, .95], [-.18, .95]], s * (GX + .55) - .06, s * (GX + .55) + .06, (u, v, w) => [w, v - .1, z + u]);
  for (const s of tw ? [1] : [-1, 1]) { C.deck(); const x = s * wx, y = -gh + .55; b.box(.85, .07, L - 1, x, y, L / 2); C.rail(); railing(b, [[x + s * .42, y, .3], [x + s * .42, y, L - .4]], 2.8); }
  C.grey(); b.bar([-(GX + (tw ? .85 : 1.6)), -gh + .55, .2], [-(GX + (tw ? .85 : 1.6)), -gh + .55, L - 1.5], .14, .2);
  C.deck(); b.box(GX * 2 + 2.6, .1, 1.7, 0, -.06, L + .5); C.rail(); { const X = GX + 1.3; railing(b, [[-X, 0, L - .3], [-X, 0, L + 1.35], [X, 0, L + 1.35], [X, 0, L - .3]], 2.4); }
  const nf = tw ? 2 : twin ? 4 : 3; for (let i = 0; i < nf; i++) for (const s of [-1, 1]) flood(b, s * (GX + .75), -gh - .15, L * (i + .7) / nf, 1, 1.15);
  b.paint('#D8362F', { r: .3 }); b.mat[2] = -3; for (const s of [-1, 1]) b.box(.36, .5, .36, s * GX, .45, L + .9);
  // --- ön askılar: tepe → orta mafsal → bom kulağı
  const hinge = { y: top, z: HZ }, stays = [{ a: [apex + .2, az + .7], b: [.75, s1] }, { a: [apex + .7, az + .7], b: [.75, s2] }]; C.body();
  stays.forEach((S, i) => { const dir = [0, hinge.y + S.b[0] - S.a[0], hinge.z + S.b[1] - S.a[1]]; for (const s of [-1, 1]) { const x = s * (GX + .55), xa = s * (ax + .4), r = twin ? .21 : .17, xm = (x + xa) / 2; b.link([xa, S.a[0], S.a[1]], 0, 0, [xm, 0, 0], 4 + i, 0, r, dir, 4, r * 1.5); b.link([xm, 0, 0], 4 + i, 0, [x, S.b[0], S.b[1]], 1, 0, r, dir, 4, r * 1.5); b.part(4 + i); C.dark(); b.cyl(.42, .42, .3, xm - .15, 0, 0, 8, true, 0, -Math.PI / 2); C.body(); } });
  // bom kaldırma halatları: tepe makarasından bom ucuna, makine dairesinden tepeye
  C.rope(); for (const s of [-1, 1]) { b.link([s * .9, apex + 1.5, az + .5], 0, 0, [s * 2.2, .3, s2 + 1.2], 1, 0, .055, [0, -1, 1.4], 3); b.link([s * .9, apex + 1.5, az + .2], 0, 0, [s * .9, top + p.house[1] + .5, tail + p.house[2] * .8], 0, 0, .055, [0, 1, .9], 3); }

  // --- ARABA: kiriş arasında gider; makine, makaralar, asılı kabin
  b.part(2); const y = hg + .95; C.body(); for (const s of [-1, 1]) { b.box(.42, .55, 6.2, s * 2.15, y, -.6, .05); C.black(); for (const z of [-3, 1.8]) b.cyl(.36, .36, .26, s * 2.42 - .13, y - .1, z, 8, true, 0, -Math.PI / 2); C.body(); }
  for (const z of [-3.4, -1.1, 1.1, 2.3]) b.box(4.3, .42, .36, 0, y, z); C.deck(); b.box(4.1, .06, 2, 0, y + .26, -2.3); C.steel(); for (const z of [-.75, .75]) for (const s of [-1, 1]) b.cyl(.5, .5, .2, s * 2.0 * .9 - .1, y - .1, z, 10, true, 0, -Math.PI / 2);
  C.grey(); b.cyl(.48, .48, 2.3, -1.15, y + .72, -2.3, 10, true, 0, -Math.PI / 2); C.white(); b.box(1.1, .9, 1.5, 1.5, y + .72, -2.4, .05);
  C.rail(); railing(b, [[-2.1, y + .3, 2.4], [2.1, y + .3, 2.4]], 2.1, .9); const cx = .5, cy = hg - 2.35, cz = -4.35;
  C.body(); for (const s of [-1, 1]) for (const k of [-1, 1]) b.bar([cx + s * .95, cy + 1.3, cz + k * .95], [cx + s * .95, y - .1, cz + k * .95 + (k < 0 ? .9 : 0)], .18); b.box(2.3, .3, 2.4, cx, y - .12, cz + .5); cabin(b, C, cx, cy, cz, 2.3, 1.12); C.deck(); b.box(1, .07, 2.4, cx - 1.7, cy - 1.2, cz - .2); C.rail(); railing(b, [[cx - 2.18, cy - 1.2, cz - 1.35], [cx - 2.18, cy - 1.2, cz + .95]], 1.2); b.bar([cx - 2.18, cy - 1.2, cz - .2], [cx - 2.0, y, cz], .1);
  for (const s of [-1, 1]) flood(b, s * 1.9, y - .55, 2.35, .4, .9);
  const rx = 1.9, rz = .78; spreader(b, C, rx, rz); ropes(b, C, rx, rz, y - .1, .055);
  b.part(3);
  // --- kaydet
  const geo = b.build(); const B = new THREE.Box3(V(-12, 0, tail - 2), V(12, top + L + 4, out + 7)); geo.boundingBox = B; geo.boundingSphere = B.getBoundingSphere(new THREE.Sphere());
  const pool = poolGeometry([[0, -16, 17, 17], [-6, -2.5, 11, 9], [6, -2.5, 11, 9], [0, -31, 14, 9]].map(([x, z, a, c]) => [x, Math.min(z, 0) - (z + c > 0 ? 3 : 0), a, Math.min(c, 9 + (z < -10 ? 4 : 0))]));
  const pick = [[box3(-12, 0, -30, -7.4, top + 2, -2)], [box3(7.4, 0, -30, 11, top + 2, -2)], [box3(-9.5, hg - 1, tail, 9.5, top + 6, 0)], [box3(-4.5, hg - 1, -2, 4.5, top + 2, out + 5), true]];
  return { pick, geo, pool, tris: b.tris, ya: y - .1, lift: p.lift, z0: -34, z1: out, home: -16, clearY: py + 1.0, eye: [cx, cy + .15, cz + 1.25], hinge, stays };
}
export function createSTS(tier = 1) {
  tier = clamp(Math.round(tier), 1, 3); const s = (_cache['sts' + tier] ??= buildSTS(tier)), c = crane(s); c.tier = tier; c.tris = s.tris; c.setNumber(1); return c;
}

// ================================================================ RTG ve demiryolu vinci: aynı kurucu
// Yerel kök: blok merkezi, zemin. Kirişler z boyunca; ayaklar za ve zb'de; +x yönünde yürür
function buildGantry(o) {
  const b = new Rig(), C = paints(b), { za, zb, lift, gx, lx, tier, rail, over = 0, under = 0 } = o, auto = tier === 3 && !rail, gy = lift + 2.7, gh = o.gh, top = gy + gh, zc = (za + zb) / 2, span = zb - za;
  const legC = auto ? C.white : C.body, sillY = rail ? 1.75 : 2.15;
  for (const z of [za, zb]) {                                  // alt kiriş, tekerlekler, bacaklar
    legC(); b.box(lx * 2 + 1.6, .95, .85, 0, sillY, z, .08);
    if (rail) for (const s of [-1, 1]) { for (let i = 0; i < 4; i++) b.wheel(.38, .18, s * lx + (i - 1.5) * .95, .38, z, 8, '#8E979A', .5); C.steel(); for (const k of [-1, 1]) b.box(1.7, .4, .5, s * lx + k * .95, .75, z); legC(); b.box(2.6, .5, .6, s * lx, 1.15, z, .05); C.yellow(); b.box(.2, .45, .45, s * (lx + 2.0), .6, z); }
    else for (const s of [-1, 1]) { const n = tier === 1 ? 1 : 2; for (let i = 0; i < n; i++) b.wheel(.82, .62, s * (lx + .25) + (i - (n - 1) / 2) * 1.78, .82, z, 12, auto ? '#E9E8DF' : PAL.paintYellow, .56); C.steel(); b.box(n === 1 ? .9 : 2.0, .5, .5, s * (lx + .25), 1.55, z); }
    legC(); for (const s of [-1, 1]) {
      const w = tier === 1 ? .62 : .78; b.push(0, 0, 0); b.box(w, gy - sillY + .2, .72, s * gx, (gy + sillY) / 2 + .2, z, .07); b.pop();
      b.prism([[0, 0], [1.7, 0], [0, -2.2]], s * gx - .16, s * gx + .16, (u, v, k) => [k, gy + .05 + v, z + (z === za ? 1 : -1) * (.36 + u)]);
    }
    b.bar([-gx, gy - 2.2, z], [gx, gy - 2.2, z], .34, .42); if (tier > 1 || rail) { b.bar([-gx, sillY + .4, z], [0, gy - 2.3, z], .24); b.bar([gx, sillY + .4, z], [0, gy - 2.3, z], .24); }
  }
  C.body(); const g0 = za - .6 - over, g1 = zb + .6 + under;   // ana kirişler
  for (const s of [-1, 1]) { b.box(.72, gh, g1 - g0, s * gx, gy + gh / 2, (g0 + g1) / 2, .07); C.steel(); b.bar([s * gx, top + .05, g0 + .3], [s * gx, top + .05, g1 - .3], .16, .16); C.body(); }
  for (const z of [g0 + .2, g1 - .2]) b.box(gx * 2 + .5, gh * .7, .4, 0, gy + gh * .55, z, .05);
  // yürüyüş yolu + korkuluk (dış yan), uçlarda sahanlık
  for (const s of tier === 1 ? [1] : [-1, 1]) { C.deck(); const x = s * (gx + .82); b.box(.8, .06, g1 - g0, x, gy + .5, (g0 + g1) / 2); C.rail(); railing(b, [[x + s * .4, gy + .5, g0], [x + s * .4, gy + .5, g1]], 2.9); }
  // merdiven: ayak boyunca iki kollu; elektrik ve jeneratör dolapları
  C.grey(); { const x = gx + .55, z = zb; for (const s of [-1, 1]) b.bar([x, sillY + .5, z + s * .24], [x, gy + .5, z + s * .24], .07); for (let y = sillY + 1; y < gy; y += .62) b.bar([x, y, z - .24], [x, y, z + .24], .06); for (let y = 4.6; y < gy; y += 1.5) { b.bar([x + .7, y, z - .3], [x + .7, y, z + .3], .06); b.bar([x, y, z - .3], [x + .7, y, z - .3], .06); b.bar([x, y, z + .3], [x + .7, y, z + .3], .06); } b.bar([x + .72, 4.6, z], [x + .72, gy, z], .06); }
  const ey = sillY + .5; if (!rail && !auto) { C.white(); b.box(3.4, 1.75, 1.05, 0, ey + .88, za - .05, .08); C.steel(); for (let i = 0; i < 4; i++) b.box(2.0, .1, .05, -.4, ey + .55 + i * .28, za - .6); C.black(); b.tube([1.2, ey + 1.7, za], [1.2, ey + 2.8, za], .1, 6); C.body(); b.box(3.5, .16, 1.15, 0, ey + 1.78, za - .05); }
  C.white(); b.box(auto ? 3.4 : 2.4, 1.9, .9, 0, ey + .95, zb + .05, .06); C.steel(); for (const x of [-.6, .6]) b.box(.9, 1.5, .05, x, ey + .9, zb + .52);
  if (auto || rail) { C.body(); const R = 1.25, y = ey + 1.35; b.cyl(R, R, .1, -.2, y, za - .25, 14, true, -Math.PI / 2); b.cyl(R, R, .1, -.2, y, za + .3, 14, true, -Math.PI / 2); C.black(); b.cyl(R * .84, R * .84, .5, -.2, y, za + .25, 12, false, -Math.PI / 2); C.steel(); b.cyl(.25, .25, .8, -.2, y, za + .3, 8, true, -Math.PI / 2); C.white(); b.box(1.2, 1.5, .8, 1.9, ey + .75, za, .05); }
  // numara, projektörler, tepe lambası
  const ph = 1.25; for (const s of [-1, 1]) { const wk = tier > 1 || s > 0; b.plate(ph, s * (gx + (wk ? 1.36 : .46)), gy + (wk ? 1.05 : gh * .5 + .06), zc + span * .2, s * Math.PI / 2); if (gh > 1) b.text(6.4, s * (gx + .37), gy + gh * .52, zc - span * .18, s * Math.PI / 2, 0); }
  for (const s of [-1, 1]) for (const z of [za + span * .2, zc, zb - span * .2]) flood(b, s * (gx + .15), gy - .2, z, 0, .95); for (const z of [za, zb]) for (const s of [-1, 1]) flood(b, s * (lx + .1), sillY + 2.6, z + (z === za ? .5 : -.5), z === za ? 1 : -1, .7);
  b.paint('#F2B417', { r: .3, e: 5 }); for (const s of [-1, 1]) b.cyl(.14, .1, .34, s * gx, top + .1, s > 0 ? g1 - .25 : g0 + .25, 6); b.paint('#D8362F', { r: .3 }); b.mat[2] = -3; b.box(.26, .3, .26, gx, top + .35, g0 + .7);
  festoon(b, -(gx + (tier === 1 ? .6 : 1.4)), gy + .2, g0 + .5, 6, 1.5); C.grey(); b.bar([-(gx + (tier === 1 ? .6 : 1.4)), gy + .38, g0], [-(gx + (tier === 1 ? .6 : 1.4)), gy + .38, g1], .1, .16);

  // --- araba: raylar üstünde makine köprüsü, altında kabin
  b.part(2); const y = top + .5; C.body(); for (const s of [-1, 1]) { b.box(.44, .5, 4.4, s * gx, y, 0, .05); C.black(); for (const z of [-1.6, 1.6]) b.cyl(.26, .26, .2, s * gx - .1, top + .3, z, 8, true, 0, -Math.PI / 2); C.body(); } for (const z of [-1.9, -.78, .78, 1.9]) b.box(gx * 2, .4, .32, 0, y, z);
  C.deck(); b.box(gx * 2 - .3, .06, 1.2, 0, y + .24, -1.3); b.box(gx * 2 - .3, .06, 1.1, 0, y + .24, 1.35); C.grey(); b.cyl(.42, .42, 2.6, -1.3, y + .62, -.05, 10, true, 0, -Math.PI / 2); legC(); b.box(1.5, 1.1, 1.3, -1.3, y + .82, -1.3, .06); C.white(); b.box(1.3, 1.25, 1.3, 1.3, y + .9, 1.25, .06); C.steel(); b.box(.8, .6, .7, 1.35, y + .55, -1.2);
  C.rail(); { const X = gx + .1; railing(b, [[-X, y + .25, -2], [X, y + .25, -2], [X, y + .25, 2], [-X, y + .25, 2], [-X, y + .25, -2]], 2.2, 1, .07); }
  const cz = -3.1, cy = gy - 1.55, cx = 0;
  if (!auto) { cabin(b, C, cx, cy, cz, 1.9, .86); C.body(); for (const s of [-1, 1]) for (const k of [-1, 1]) b.bar([cx + s * .7, cy + 1.05, cz + k * .7], [cx + s * .7, y, Math.max(-2.1, cz + k * .7)], .14); }
  else { C.white(); for (const s of [-1, 1]) { b.box(.4, .3, .7, s * 1.5, y - gh - .6, 1.7); C.glass(); b.box(.3, .22, .05, s * 1.5, y - gh - .62, 2.07); C.white(); b.bar([s * 1.5, y - gh - .5, 1.7], [s * 1.5, y, 1.75], .1); } }
  const rx = Math.min(1.7, gx - .75), rz = .72; spreader(b, C, rx, rz, auto); ropes(b, C, rx, rz, y - .1, .045);
  const geo = b.build(), B = new THREE.Box3(V(-7, -.5, g0 - 1), V(7, top + 3, g1 + 1)); geo.boundingBox = B; geo.boundingSphere = B.getBoundingSphere(new THREE.Sphere());
  const pick = [[box3(-5.5, 0, za - 1.2, 5.5, gy, za + 1)], [box3(-5.5, 0, zb - 1, 5.5, gy, zb + 1.2)], [box3(-gx - 1.3, gy - .3, g0, gx + 1.3, top + 2.4, g1)]];
  return { pick, geo, pool: poolGeometry([[0, zc, 9, span * .62], [0, zb - 3, 8, 6], [0, za + 3, 8, 6]]), tris: b.tris, ya: y - .1, lift, z0: o.z0, z1: o.z1, home: o.home, clearY: undefined, eye: [cx, cy + .1, cz + .95] };
}
const RTG = {
  1: { tier: 1, lift: 12, gx: 2.55, lx: 2.9, gh: 1.05 }, 2: { tier: 2, lift: 16, gx: 2.75, lx: 3.0, gh: 1.25 }, 3: { tier: 3, lift: 20, gx: 2.9, lx: 3.2, gh: 1.35 },
};
export function createRTG(tier = 1, kind = 'block') {         // kind bilgi amaçlı: bütün blok türleri aynı modeli paylaşır
  tier = clamp(Math.round(tier), 1, 3); const s = (_cache['rtg' + tier] ??= buildGantry({ ...RTG[tier], za: -12.4, zb: 12.6, z0: -10, z1: 9.9, home: 9.6 })), c = crane(s); c.tier = tier; c.kind = kind; c.tris = s.tris; return c;
}
// Demiryolu vinci: yerel z = dünya z - RAIL_CRANE_Z. Ayaklar dünya z -196.9 ve -216; kamyon şeridi -200 (yerel +6), hatlar -205 (+1) ve -211 (-5)
export const RAIL_CRANE_Z = -206;
export function createRailCrane() {
  const s = (_cache.rail ??= buildGantry({ tier: 2, rail: true, lift: 12, gx: 3.4, lx: 4.2, gh: 1.5, za: -10, zb: 9.1, over: 3.4, under: 0, z0: -7.6, z1: 6.8, home: 6 })), c = crane(s); c.tris = s.tris; c.laneZ = 6; c.trackZ = [1, -5]; return c;
}

// ================================================================ araçlar
// Hepsi tek geometri + InstancedMesh. Yerel eksen: +x ileri, kök aracın ortasında yerde (raylı araçlarda ray üstünde).
// Boya maskesi (k:1) olan yüzeyler set() rengini alır.
class Veh extends Rig {
  box(w, h, d, x = 0, y = 0, z = 0, bevel = 0, ry = 0, rz = 0, rx = 0) {     // pahsız kutunun yere bakan yüzü çizilmez
    if (bevel) return super.box(w, h, d, x, y, z, bevel, ry, rz, rx); const X = w / 2, Y = h / 2, Z = d / 2;
    this.push(x, y, z, rx, ry, rz); this.quad([-X, -Y, Z], [X, -Y, Z], [X, Y, Z], [-X, Y, Z]).quad([X, -Y, -Z], [-X, -Y, -Z], [-X, Y, -Z], [X, Y, -Z]).quad([X, -Y, Z], [X, -Y, -Z], [X, Y, -Z], [X, Y, Z]).quad([-X, -Y, -Z], [-X, -Y, Z], [-X, Y, Z], [-X, Y, -Z]).quad([-X, Y, Z], [X, Y, Z], [X, Y, -Z], [-X, Y, -Z]); return this.pop();
  }
  pan(w, h, x, y, z, face) { return face === 'x' ? this.quad([x, y - h / 2, w / 2 + z], [x, y - h / 2, -w / 2 + z], [x, y + h / 2, -w / 2 + z], [x, y + h / 2, w / 2 + z]) : face === '-x' ? this.quad([x, y - h / 2, -w / 2 + z], [x, y - h / 2, w / 2 + z], [x, y + h / 2, w / 2 + z], [x, y + h / 2, -w / 2 + z]) : face > 0 ? this.quad([x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z]) : this.quad([x + w / 2, y - h / 2, z], [x - w / 2, y - h / 2, z], [x - w / 2, y + h / 2, z], [x + w / 2, y + h / 2, z]); }
}
const GLASS = (b, e = 0) => (e ? b.paint('#3A5257', { r: .08, m: .35, e }) : b.paint('#1B2B31', { r: .08, m: .4 }));
const MASK = (b, r = .34) => b.paint('#FFFFFF', { r, k: 1 });
const HEAD = (b) => b.paint('#FFF1D2', { r: .2, e: 7 }), TAIL = (b) => b.paint('#E02418', { r: .3, e: 3.2 }), AMBER = (b) => b.paint('#F59A1B', { r: .3, e: 3 });
const DARK = (b) => b.paint('#23292C', { r: .75 }), CHAS = (b) => b.paint('#3C4549', { r: .6, m: .3 });

// İskelet dorse: x0 arka, x1 ön; kutu tabanı yb
function skeletal(b, x0, x1, yb, axles, guide) {
  const L = x1 - x0, xm = (x0 + x1) / 2; CHAS(b); for (const s of [-1, 1]) b.box(L, .4, .2, xm, yb - .31, s * .48);
  const n = guide ? 5 : 4; for (let i = 0; i < n; i++) { const x = x0 + .15 + (L - .3) * i / (n - 1), end = i === 0 || i === n - 1; b.box(end ? .3 : .16, .16, end ? 2.44 : 1.9, x, yb - .09, 0); }
  if (guide) { b.paint(PAL.paintYellow, { r: .5 }); for (const s of [-1, 1]) for (const x of [x0 + .5, xm, x1 - .5]) { b.push(x, yb - .02, s * 1.27, s * .42, 0, 0); b.box(.42, .5, .07, 0, .2, 0); b.pop(); } b.push(x0 - .02, yb, 0, 0, 0, .35); b.box(.07, .42, 1.2, 0, .12, 0); b.pop(); }
  else { b.paint('#E9ECEA', { r: .5 }); for (const s of [-1, 1]) for (const x of [x0 + .6, x1 - .6]) b.box(.2, .1, .2, x, yb - .02, s * 1.1); }
  for (const x of axles) { for (const s of [-1, 1]) b.wheel(.5, .5, x, .5, s * .98, 10, '#A9B0B1', .52, s); }
  DARK(b); for (const s of [-1, 1]) { b.box(axles[axles.length - 1] - axles[0] + .5, .05, .5, (axles[0] + axles[axles.length - 1]) / 2, 1.06, s * .98); b.bar([x1 - 2.6, .25, s * .62], [x1 - 2.6, yb - .3, s * .62], .14); }
  b.box(.1, .16, 2.3, x0 + .05, .62, 0); b.box(.06, .2, 2.4, x0 + .02, yb - .3, 0); b.paint('#F4F3EE', { r: .5 }).pan(1.2, .13, x0 - .02, yb - .3, 0, '-x'); TAIL(b); for (const s of [-1, 1]) b.pan(.46, .17, x0 - .02, yb - .3, s * .92, '-x');
  AMBER(b); for (const s of [-1, 1]) for (const f of [.3, .55, .8]) b.pan(.18, .08, x0 + L * f, yb - .28, s * .59, s);
}
function mTractor(b) {                                       // terminal çekicisi + saha dorsesi, tek parça
  skeletal(b, -8.35, 3.95, 1.42, [-7.0, -5.75], true);
  CHAS(b); b.box(5.5, .3, .86, 4.9, .8, 0); b.box(.9, .12, .9, 3.1, 1.0, 0);
  for (const s of [-1, 1]) { b.wheel(.5, .5, 3.1, .5, s * .98, 10, '#D8DCD9', .55, s); b.wheel(.5, .32, 6.75, .5, s * 1.04, 10, '#D8DCD9', .55, s); }
  MASK(b); b.box(1.9, .3, 2.42, 6.72, 1.13, 0); b.box(2.05, .85, .92, 6.72, 1.65, .74, .1);                                          // çamurluk, motor kaputu
  b.shell([b.ring(1.05, 5.0, 7.45, .78, .12), b.ring(1.95, 5.0, 7.4, .78, .12), b.ring(2.95, 5.05, 7.02, .74, .14)].map((q) => q.map(([x, y, z]) => [x, y, z - .42])), [true, true]);
  b.paint('#F4F3EE', { r: .45 }); b.shell([b.ring(2.93, 4.94, 7.2, .82, .14), b.ring(3.06, 4.98, 7.1, .78, .14)].map((q) => q.map(([x, y, z]) => [x, y, z - .42])));
  GLASS(b, .5); const Q = (a, c, d, e) => b.outQuad([a, c, d, e], [6, 2, -.42]); Q([7.425, 2.02, -1.05], [7.425, 2.02, .21], [7.085, 2.84, .17], [7.085, 2.84, -1.01]);
  for (const [z, k] of [[-1.215, 1], [.375, -1]]) { Q([5.25, 2.0, z], [7.15, 2.0, z], [6.82, 2.84, z + k * .045], [5.3, 2.84, z + k * .045]); } Q([4.985, 1.75, -1.0], [4.985, 1.75, .16], [5.02, 2.82, .14], [5.02, 2.82, -.98]);
  DARK(b); b.pan(.68, .5, 7.755, 1.68, .74, 'x'); b.box(.3, .42, 2.42, 7.72, .76, 0); b.pan(.04, .85, 5.35, 1.55, -1.212, -1); b.pan(1.7, .04, 6.2, 1.93, -1.215, -1); b.tube([5.5, 1.4, .95], [5.5, 3.15, .95], .09, 6); b.box(.7, .55, .5, 4.6, .82, 1.0); b.box(.12, .42, .1, 7.3, 2.35, -1.5); b.bar([7.1, 2.6, -1.2], [7.3, 2.5, -1.5], .05); b.box(.5, .06, .35, 5.9, .55, -1.2); b.box(.5, .06, .3, 5.9, .85, -1.18);
  b.paint(PAL.paintYellow, { r: .5 }); for (const z of [-.95, -.32, .32, .95]) b.pan(.32, .3, 7.88, .76, z, 'x'); HEAD(b); for (const s of [-1, 1]) b.box(.1, .18, .34, 7.68, 1.14, s * .95); AMBER(b); b.cyl(.13, .1, .22, 5.9, 3.06, -.42, 6);
}
function mTruck(b) {                                         // Avrupa çekicisi + konteyner dorsesi
  b.push(.82, 0, 0); skeletal(b, -8.4, 3.8, 1.5, [-7.3, -5.98, -4.66], false);
  CHAS(b); b.box(5.0, .3, .86, 4.1, .82, 0); for (const s of [-1, 1]) { b.wheel(.51, .5, 2.75, .51, s * .98, 10, '#C9CFD0', .55, s); b.wheel(.51, .34, 5.75, .51, s * 1.05, 10, '#C9CFD0', .55, s); } DARK(b); for (const s of [-1, 1]) b.box(1.2, .06, .5, 2.75, 1.08, s * .98);
  MASK(b); b.shell([b.ring(.92, 4.42, 6.72, 1.2, .16, .05), b.ring(1.75, 4.42, 6.82, 1.23, .2, .05), b.ring(2.95, 4.42, 6.56, 1.22, .22, .05), b.ring(3.5, 4.42, 6.1, 1.16, .26, .06), b.ring(3.78, 4.6, 5.6, .98, .3, .06)], [false, true]);
  for (const s of [-1, 1]) { b.box(1.5, .5, .06, 3.55, .78, s * 1.18); b.prism([[4.42, 1.1], [3.9, 1.1], [4.05, 3.3], [4.42, 3.5]], s * 1.2 - .03, s * 1.2 + .03, (u, v, w) => [u, v, w]); }          // etek ve rüzgâr kanatları
  DARK(b); b.box(.34, .5, 2.42, 6.72, .62, 0); b.box(.06, .62, 1.7, 6.83, 1.32, 0); for (const s of [-1, 1]) { b.pan(.035, 1.75, 5.42, 1.98, s * 1.247, s); b.pan(.035, 1.1, 6.5, 1.55, s * 1.238, s); b.pan(.22, .06, 5.58, 1.72, s * 1.25, s); } b.box(1.1, .5, .5, 3.6, .78, 1.0); b.box(.24, .1, 2.1, 6.74, 3.1, 0); b.box(1.25, .12, .08, 5.75, 1.05, 1.24); b.box(1.25, .12, .08, 5.75, 1.05, -1.24);
  b.paint('#C6CCCD', { r: .35, m: .5 }); for (const y of [1.18, 1.36, 1.54]) b.pan(1.6, .06, 6.87, y, 0, 'x'); b.tube([3.2, .8, -1.0], [4.2, .8, -1.0], .3, 8);
  GLASS(b, .35); const Q = (a, c, d, e) => b.outQuad([a, c, d, e], [5.5, 2, 0]); Q([6.80, 1.98, -1.0], [6.80, 1.98, 1.0], [6.58, 2.95, .98], [6.58, 2.95, -.98]); for (const s of [-1, 1]) { Q([5.55, 2.0, s * 1.245], [6.5, 1.95, s * 1.245], [6.36, 2.82, s * 1.24], [5.55, 2.85, s * 1.24]); DARK(b); b.box(.14, .72, .26, 6.72, 2.3, s * 1.45); GLASS(b, .35); }
  HEAD(b); for (const s of [-1, 1]) b.box(.1, .2, .44, 6.86, .82, s * .9); AMBER(b); for (const z of [-.8, 0, .8]) b.box(.1, .07, .18, 6.12, 3.56, z); b.pop();
}
function bogie(b, x, n, r, w = 1.16) { for (let i = 0; i < n; i++) for (const s of [-1, 1]) b.wheel(r, .16, x + (i - (n - 1) / 2) * (n === 3 ? 1.65 : 1.8), r, s * .74, n === 3 ? 8 : 10, null, .6, s); CHAS(b); for (const s of [-1, 1]) { b.box((n - 1) * 1.7 + 1.1, .24, .14, x, r + .16, s * .98); for (let i = 0; i < n; i++) b.box(.36, .36, .16, x + (i - (n - 1) / 2) * (n === 3 ? 1.65 : 1.8), r + .02, s * 1.0); } b.box(.7, .3, 1.8, x, r + .22, 0); }
function buffers(b, X, y) { CHAS(b); for (const e of [-1, 1]) for (const s of [-1, 1]) { b.cyl(.11, .11, .42, e * (X - .5), y, s * .87, 6, false, 0, -e * Math.PI / 2); b.cyl(.23, .23, .07, e * (X - .08), y, s * .87, 8, true, 0, -e * Math.PI / 2); } DARK(b); for (const e of [-1, 1]) b.box(.4, .2, .16, e * (X - .35), y, 0); }
function mLoco(b) {                                          // iki kabinli dizel-elektrik lokomotif
  const X = 9.3; bogie(b, 5.6, 3, .5); bogie(b, -5.6, 3, .5); buffers(b, X, 1.05); CHAS(b); b.box(4.2, .75, 2.5, 0, .72, 0, .1); b.box(17.4, .26, 2.6, 0, 1.24, 0);
  // gövde: enine kesit halkaları, uçlar geriye yatık
  const prof = [[-1.44, 1.36], [-1.48, 2.2], [-1.48, 2.95], [-1.28, 3.55], [-.8, 3.92], [.8, 3.92], [1.28, 3.55], [1.48, 2.95], [1.48, 2.2], [1.44, 1.36]];
  const sec = (x, k, sl) => prof.map(([z, y]) => [x + Math.sign(x) * (-(Math.max(0, y - 2.25)) * sl), y > 3 ? 3 + (y - 3) * k : y, z * (sl ? .93 : 1)]);
  MASK(b, .36); b.shell([sec(-8.75, .86, .52), sec(-7.9, 1, .06), sec(-7.0, 1, 0), sec(7.0, 1, 0), sec(7.9, 1, .06), sec(8.75, .86, .52)], [true, true], false);
  b.paint('#F4F3EE', { r: .45 }); for (const s of [-1, 1]) b.pan(13.9, .3, 0, 1.74, s * 1.475, s); b.pan(2.3, .3, 8.765, 1.74, 0, 'x'); b.pan(2.3, .3, -8.765, 1.74, 0, '-x');
  for (const s of [-1, 1]) { DARK(b); for (const x of [-3.6, -1.2, 1.2, 3.6]) b.pan(1.9, .8, x, 2.6, s * 1.488, s); for (const x of [-6.1, 6.1]) b.pan(.72, 1.75, x, 2.28, s * 1.49, s); b.paint('#66727A', { r: .5, m: .4 }); for (const x of [-3.6, -1.2, 1.2, 3.6]) for (let k = 0; k < 4; k++) b.pan(1.8, .07, x, 2.32 + k * .19, s * 1.495, s); }
  b.paint('#7C878B', { r: .6, m: .3 }); b.box(11.2, .16, 1.5, 0, 3.94, 0, .04); DARK(b); for (const x of [-4.2, -2.6, 3.4]) b.cyl(.58, .58, .12, x, 4.0, 0, 8); b.box(1.3, .28, .5, .6, 4.1, 0);
  for (const e of [-1, 1]) { GLASS(b, .9); const f = (y) => e * (8.755 - Math.max(0, y - 2.25) * .52 + .02); for (const s of [-1, 1]) b.outQuad([[f(2.5), 2.5, s * .08], [f(2.5), 2.5, s * 1.18], [f(3.2), 3.2, s * 1.06], [f(3.2), 3.2, s * .08]], [0, 2.6, 0]); for (const s of [-1, 1]) b.pan(.85, .62, e * 7.35, 2.76, s * 1.475, s); DARK(b); b.box(.5, .5, 2.5, e * 8.7, .82, 0, .08); }
  HEAD(b); for (const s of [-1, 1]) b.box(.06, .2, .34, 8.79, 2.08, s * .95); b.box(.06, .16, .3, 8.2, 3.42, 0); TAIL(b); for (const s of [-1, 1]) b.box(.06, .18, .3, -8.79, 2.08, s * .95);
  b.paint(PAL.paintYellow, { r: .5 }); for (const e of [-1, 1]) for (const s of [-1, 1]) b.bar([e * 6.7, 1.4, s * 1.56], [e * 6.7, 2.9, s * 1.56], .06);
}
function mWagon(b) {                                         // 40 ft konteyner vagonu
  const X = 7.25, y = 1.0; bogie(b, 4.6, 2, .46); bogie(b, -4.6, 2, .46); buffers(b, X, 1.02); MASK(b, .55);
  for (const s of [-1, 1]) { b.box(13.2, .34, .16, 0, y, s * 1.16); b.box(13.2, .06, .32, 0, y + .17, s * 1.1); } b.box(13.2, .3, .5, 0, y - .02, 0); for (const x of [-6.5, -3.0, 0, 3.0, 6.5]) b.box(x % 6.5 ? .18 : .3, .24, 2.3, x, y + .02, 0);
  CHAS(b); b.box(1.6, .5, .7, .9, .62, .5); b.tube([-1.6, .6, -.6], [-.2, .6, -.6], .2, 6); b.paint('#E9ECEA', { r: .5 }); for (const x of [-5.95, 5.95]) for (const s of [-1, 1]) b.box(.2, .12, .2, x, 1.2, s * 1.08); b.box(1.5, .2, .02, -4.6, y, 1.25); b.box(1.5, .2, .02, 4.6, y, -1.25);
  b.paint(PAL.paintYellow, { r: .5 }); for (const e of [-1, 1]) b.bar([e * 6.62, 1.1, e * 1.1], [e * 6.62, 2.0, e * 1.1], .06); TAIL(b); b.mat[2] = 0; b.box(.05, .16, .2, -6.68, 1.0, 1.0);
}
function wheels4(b, xs, r, z, w) { for (const x of xs) for (const s of [-1, 1]) b.wheel(r, w, x, r, s * z, 8, '#B7BDBE', .62, s); }
function mCar(b) {                                           // binek araç
  wheels4(b, [1.32, -1.3], .33, .78, .22); MASK(b, .28); b.shell([b.ring(.24, -2.05, 2.08, .82, .22), b.ring(.52, -2.16, 2.2, .89, .3), b.ring(.76, -2.14, 2.08, .88, .3), b.ring(.90, -2.06, 1.72, .82, .3)], [false, true]);
  GLASS(b); b.shell([b.ring(.88, -1.98, 1.12, .78, .24), b.ring(1.34, -1.42, .34, .64, .2)], [false, false]);
  MASK(b, .28); b.shell([b.ring(1.33, -1.46, .38, .655, .2), b.ring(1.41, -1.22, .1, .56, .2)]); for (const s of [-1, 1]) { for (const [a, c] of [[-.28, -.3], [-1.92, -1.42], [1.06, .32]]) b.bar([a, .9, s * .775], [c, 1.35, s * .635], .07); DARK(b); b.box(.14, .1, .16, .86, .98, s * .92); MASK(b, .28); }
  DARK(b); b.box(.05, .16, 1.1, 2.17, .46, 0); b.box(4.0, .12, 1.6, 0, .24, 0); HEAD(b); for (const s of [-1, 1]) b.box(.1, .12, .34, 2.09, .64, s * .62); TAIL(b); for (const s of [-1, 1]) b.box(.08, .13, .32, -2.13, .68, s * .64);
}
function mVan(b) {                                           // panelvan
  wheels4(b, [1.75, -1.75], .37, .84, .24); MASK(b, .32); b.shell([b.ring(.32, -2.75, 2.72, .93, .2), b.ring(.8, -2.8, 2.82, .98, .26), b.ring(1.22, -2.8, 2.5, .98, .26), b.ring(1.32, -2.8, 1.95, .97, .24), b.ring(2.12, -2.78, 1.2, .92, .22), b.ring(2.3, -2.62, .85, .8, .22)], [false, true]);
  GLASS(b, .3); const Q = (a, c, d, e) => b.outQuad([a, c, d, e], [0, 1.2, 0]); Q([1.985, 1.34, -.78], [1.985, 1.34, .78], [1.25, 2.08, .72], [1.25, 2.08, -.72]); for (const s of [-1, 1]) Q([.55, 1.32, s * .985], [1.75, 1.32, s * .985], [1.12, 1.98, s * .945], [.55, 1.98, s * .945]); Q([-2.815, 1.35, -.7], [-2.815, 1.35, .7], [-2.8, 1.9, .66], [-2.8, 1.9, -.66]);
  DARK(b); b.box(.06, .22, 1.3, 2.83, .74, 0); b.box(5.3, .14, 1.8, 0, .32, 0); b.box(.2, .3, 1.85, 2.72, .42, 0, .06); for (const s of [-1, 1]) { b.box(.14, .26, .2, 1.72, 1.5, s * 1.1); b.box(3.0, .05, .02, -.9, .82, s * .985); } b.box(.02, 1.2, .03, -2.82, 1.3, 0);
  HEAD(b); for (const s of [-1, 1]) b.box(.12, .2, .32, 2.74, .9, s * .72); TAIL(b); for (const s of [-1, 1]) b.box(.05, .42, .14, -2.81, 1.05, s * .86);
}
// len: tampondan tampona; boxY konteyner tabanı, boxX konteyner merkezi; head: far ışığının başladığı x
const VEH = {
  tractor: { f: mTractor, len: 16.3, boxX: -2.2, boxY: 1.42, head: 7.5, beam: 15 }, truck: { f: mTruck, len: 15.5, boxX: -1.48, boxY: 1.5, head: 7.4, beam: 17 },
  loco: { f: mLoco, len: 18.6, boxX: 0, boxY: 0, head: 9, beam: 26 }, wagon: { f: mWagon, len: 14.5, boxX: 0, boxY: 1.26, head: 0, beam: 0 },
  car: { f: mCar, len: 4.4, boxX: 0, boxY: 0, head: 2, beam: 12 }, van: { f: mVan, len: 5.6, boxX: 0, boxY: 0, head: 2.6, beam: 13 },
};
let _vehMat = null; const _col = new THREE.Color();
function batchOf(geo, mat, capacity) {
  const m = new THREE.InstancedMesh(geo, mat, capacity); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceMatrix.array.fill(0); for (let i = 0; i < capacity; i++) m.instanceMatrix.array[i * 16 + 15] = 1; m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage);
  m.count = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; return m;
}
function writeMatrix(M, i, x, y, z, ry) { const o = i * 16, c = Math.cos(ry), s = Math.sin(ry); M[o] = c; M[o + 1] = 0; M[o + 2] = -s; M[o + 3] = 0; M[o + 4] = 0; M[o + 5] = 1; M[o + 6] = 0; M[o + 7] = 0; M[o + 8] = s; M[o + 9] = 0; M[o + 10] = c; M[o + 11] = 0; M[o + 12] = x; M[o + 13] = y; M[o + 14] = z; M[o + 15] = 1; }
export function createVehicleBatch(kind, capacity) {
  const d = VEH[kind]; if (!d) throw new Error('Bilinmeyen araç: ' + kind);
  if (!d.geo) { const b = new Veh(); d.f(b); d.tris = b.tris; d.geo = b.build(); d.geo.deleteAttribute('aRig'); if (d.beam) { const g = new THREE.BufferGeometry(), x0 = d.head, x1 = d.head + d.beam, w = d.beam * .42; g.setAttribute('position', new THREE.Float32BufferAttribute([x0, .07, w, x1, .07, w, x1, .07, -w, x0, .07, w, x1, .07, -w, x0, .07, -w], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, -1, 0, 1, 1, -1, 0, -1], 2)); d.glow = g; } }
  const group = new THREE.Group(), mesh = batchOf(d.geo, (_vehMat ??= kitMaterial({ wear: .7 })), capacity); group.add(mesh); let glow = null;
  if (d.glow) { glow = new THREE.InstancedMesh(d.glow, poolMaterial(true), capacity); glow.instanceMatrix = mesh.instanceMatrix; glow.count = 0; glow.frustumCulled = false; glow.renderOrder = 2; glow.visible = false; group.add(glow); }
  const M = mesh.instanceMatrix.array, K = mesh.instanceColor.array; const last = new Array(capacity).fill(null); let dm = false, dc = false;
  const color = (i, hex) => { if (hex === undefined || hex === null || (last[i] === hex && !hex.isColor)) return; last[i] = hex; if (hex.isColor) _col.copy(hex); else _col.set(hex); const o = i * 3; if (K[o] !== Math.fround(_col.r) || K[o + 1] !== Math.fround(_col.g) || K[o + 2] !== Math.fround(_col.b)) { K[o] = _col.r; K[o + 1] = _col.g; K[o + 2] = _col.b; dc = true; } };
  return {
    group, mesh, glow, kind, capacity, len: d.len, boxX: d.boxX, boxY: d.boxY, tris: d.tris,
    set(i, x, y, z, ry = 0, hex) { writeMatrix(M, i, x, y, z, ry); color(i, hex); dm = true; if (i >= mesh.count) mesh.count = i + 1; },
    setMatrix(i, m4, hex) { const e = m4.elements, o = i * 16; for (let k = 0; k < 16; k++) M[o + k] = e[k]; color(i, hex); dm = true; if (i >= mesh.count) mesh.count = i + 1; },   // rampa, köprü eğimi
    hide(i) { const o = i * 16; for (let k = 0; k < 15; k++) M[o + k] = 0; dm = true; },
    setCount(n) { mesh.count = Math.min(n, capacity); },
    commit() { if (dm) mesh.instanceMatrix.needsUpdate = true; if (dc) mesh.instanceColor.needsUpdate = true; dm = dc = false; if (glow) { glow.count = mesh.count; glow.visible = U.uNight.value > .12; } },
  };
}

// ================================================================ işçiler: baretli, reflektör yelekli; yürürken bacak ve kollar sallanır
let _wGeo = null, _wMat = null;
export function createWorkerBatch(capacity) {
  if (!_wGeo) {
    const b = new Rig(); b.part(0); b.paint('#23303C', { r: .85 }); for (const s of [-1, 1]) { b.part(s > 0 ? 1 : 2); b.paint('#26333F', { r: .85 }).box(.17, .8, .16, 0, .48, s * .1); b.paint('#1B1F22', { r: .8 }).box(.27, .1, .14, .04, .06, s * .1); b.paint('#FFFFFF', { r: .7, k: 1 }).box(.13, .56, .12, 0, 1.12, s * .29); b.paint('#C98F66', { r: .8 }).box(.1, .12, .1, 0, .8, s * .29); }
    b.part(0); b.paint('#FFFFFF', { r: .7, k: 1 }).box(.26, .62, .44, 0, 1.14, 0, .06); b.paint('#F4F3EE', { r: .3 }); b.box(.275, .06, .455, 0, 1.02, 0); b.box(.275, .06, .455, 0, 1.2, 0); b.paint('#C98F66', { r: .8 }).box(.2, .24, .19, 0, 1.58, 0, .05); b.paint('#F4F3EE', { r: .4 }); b.cyl(.145, .12, .1, 0, 1.655, 0, 8); b.cyl(.12, .05, .045, 0, 1.755, 0, 8); b.box(.1, .025, .2, .16, 1.665, 0);
    const g = b.build(), a = g.attributes.aRig; g.userData = { tris: b.tris }; g.setAttribute('aLimb', new THREE.Float32BufferAttribute(Array.from({ length: a.count }, (_, i) => [0, 1, -1][a.getX(i)]), 1)); g.deleteAttribute('aRig'); _wGeo = g;
    _wMat = kitMaterial({ wear: 0 }); const base = _wMat.onBeforeCompile;
    _wMat.onBeforeCompile = (s) => { base(s); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLimb; attribute float aWalk; uniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
      { float ph = uTime*7. + float(gl_InstanceID)*1.7, leg = position.y < .9 && abs(position.z) < .2 ? 1. : -1.; float a = sin(ph)*aLimb*leg*.55*aWalk, py = leg > 0. ? .88 : 1.38; float dy = transformed.y - py; transformed.x += -sin(a)*dy; transformed.y += abs(sin(ph))*.04*aWalk; }`); };
    _wMat.customProgramCacheKey = () => 'btt-worker';
  }
  const geo = _wGeo.clone(), walk = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1); geo.setAttribute('aWalk', walk);
  const group = new THREE.Group(), mesh = batchOf(geo, _wMat, capacity); group.add(mesh); const M = mesh.instanceMatrix.array, K = mesh.instanceColor.array;
  return {
    group, mesh, capacity, len: .5, tris: _wGeo.userData.tris,
    // hex: yelek rengi; w: 0 duruyor .. 1 yürüyor
    set(i, x, y, z, ry = 0, hex = '#F2B417', w = 0) { writeMatrix(M, i, x, y, z, ry); _col.set(hex); K[i * 3] = _col.r; K[i * 3 + 1] = _col.g; K[i * 3 + 2] = _col.b; walk.array[i] = w; if (i >= mesh.count) mesh.count = i + 1; },
    hide(i) { const o = i * 16; for (let k = 0; k < 15; k++) M[o + k] = 0; },
    commit() { mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = walk.needsUpdate = true; },
  };
}
