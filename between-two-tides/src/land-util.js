// Kara modülünün ortak araçları: gürültü, gürültü dokusu, tipli dizili örgü kurucu, "büyüme" gölgelendirici eki, ışık noktaları.
import * as THREE from 'three';
import { U } from './kit.js';

// ---- Kara modülünün canlı değerleri (update() yazar, gölgelendiriciler okur) ----
export const L = {
  uCity: { value: 1 },                       // şehir seviyesi (kesirli; yükselirken ara değer alır)
  uPart: { value: new Float32Array(20) },    // parsel ve kenar parçalarının açılma oranı (land-port.js açıklar)
  uWind: { value: .4 },
  uBridge: { value: 0 },                     // köprü ilerlemesi 0..5
  uNoise: { value: null }, uNoiseN: { value: null },
};

// ---- 2B Perlin gürültüsü (periyodik de olabilir) ----
const P = new Uint8Array(512), GX = new Float32Array(256), GY = new Float32Array(256);
{
  let s = 20261;
  const r = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const a = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  for (let i = 0; i < 512; i++) P[i] = a[i & 255];
  for (let i = 0; i < 256; i++) { const t = i / 256 * Math.PI * 2; GX[i] = Math.cos(t) * 1.45; GY[i] = Math.sin(t) * 1.45; }
}
// -1..1 arası yumuşak gürültü; per > 0 ise per karede bir tekrar eder
export function noise2(x, y, per = 0) {
  let xi = Math.floor(x), yi = Math.floor(y); const xf = x - xi, yf = y - yi;
  let x1 = xi + 1, y1 = yi + 1;
  if (per > 0) { xi = ((xi % per) + per) % per; yi = ((yi % per) + per) % per; x1 = ((x1 % per) + per) % per; y1 = ((y1 % per) + per) % per; }
  xi &= 255; yi &= 255; x1 &= 255; y1 &= 255;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const a = P[P[xi] + yi], b = P[P[x1] + yi], c = P[P[xi] + y1], d = P[P[x1] + y1];
  const n00 = GX[a] * xf + GY[a] * yf, n10 = GX[b] * (xf - 1) + GY[b] * yf, n01 = GX[c] * xf + GY[c] * (yf - 1), n11 = GX[d] * (xf - 1) + GY[d] * (yf - 1);
  const p = n00 + (n10 - n00) * u, q = n01 + (n11 - n01) * u;
  return p + (q - p) * v;
}
export function fbm(x, y, oct = 4, per = 0) {
  let a = .5, s = 0, f = 1;
  for (let i = 0; i < oct; i++) { s += a * noise2(x * f + i * 17.3 * (per ? 0 : 1), y * f - i * 9.1 * (per ? 0 : 1), per ? per * f : 0); a *= .5; f *= 2; }
  return s;
}
export function ridged(x, y, oct = 4) {
  let a = .5, s = 0, f = 1, w = 1;
  for (let i = 0; i < oct; i++) { let n = 1 - Math.abs(noise2(x * f + i * 31.7, y * f + i * 11.9)); n *= n; s += a * n * w; w = Math.min(1, n * 1.3); a *= .5; f *= 2.05; }
  return s;
}
export const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---- Döşenebilir gürültü dokuları: mipmap sayesinde uzakta titremez ----
// uNoise: R yumuşak fbm, G ince tane, B hücre (taç/çakıl), A ikinci fbm.  uNoiseN: RG = R'nin eğimi, BA = B'nin eğimi.
export function makeNoiseTextures() {
  if (L.uNoise.value) return;
  const N = 256, d = new Uint8Array(N * N * 4), e = new Uint8Array(N * N * 4), h = new Float32Array(N * N), c = new Float32Array(N * N);
  const CELL = 20, cs = N / CELL, px = new Float32Array(CELL * CELL), py = new Float32Array(CELL * CELL);
  for (let i = 0; i < CELL * CELL; i++) { px[i] = (P[i & 255] + .5) / 256; py[i] = (P[(i * 7 + 31) & 511] + .5) / 256; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    h[i] = fbm(x / N * 6, y / N * 6, 5, 6) * .95 + .5;
    const gx = x / cs, gy = y / cs, ix = Math.floor(gx), iy = Math.floor(gy); let m = 9;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const k = ((iy + b + CELL) % CELL) * CELL + (ix + a + CELL) % CELL, ddx = ix + a + px[k] - gx, ddy = iy + b + py[k] - gy, q = ddx * ddx + ddy * ddy; if (q < m) m = q; }
    c[i] = Math.max(0, 1 - Math.sqrt(m) * 1.05);
    d[i * 4] = Math.max(0, Math.min(255, h[i] * 255));
    d[i * 4 + 1] = Math.max(0, Math.min(255, (noise2(x / N * 64, y / N * 64, 64) * .55 + noise2(x / N * 128 + .5, y / N * 128 + .5, 128) * .4 + .5) * 255));
    d[i * 4 + 2] = c[i] * 255;
    d[i * 4 + 3] = Math.max(0, Math.min(255, (fbm(x / N * 9 + 3, y / N * 9 + 5, 4, 9) * .95 + .5) * 255));
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, r = y * N + (x + 1) % N, l = y * N + (x + N - 1) % N, u = ((y + 1) % N) * N + x, w = ((y + N - 1) % N) * N + x;
    e[i * 4] = Math.max(0, Math.min(255, 128 + (h[r] - h[l]) * 900)); e[i * 4 + 1] = Math.max(0, Math.min(255, 128 + (h[u] - h[w]) * 900));
    e[i * 4 + 2] = Math.max(0, Math.min(255, 128 + (c[r] - c[l]) * 420)); e[i * 4 + 3] = Math.max(0, Math.min(255, 128 + (c[u] - c[w]) * 420));
  }
  for (const [data, key] of [[d, 'uNoise'], [e, 'uNoiseN']]) {
    const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; L[key].value = t;
  }
}

const _c = new THREE.Color();
// '#RRGGBB' → GLSL doğrusal vec3
export const G = (hex) => { _c.set(hex); return `vec3(${_c.r.toFixed(5)},${_c.g.toFixed(5)},${_c.b.toFixed(5)})`; };
export const rgb = (hex) => { _c.set(hex); return [_c.r, _c.g, _c.b]; };

// Kenarı yumuşatılmış periyodik şerit: x eksenindeki her p metrede [lo,hi] aralığı 1 döner (piksel genişliğine göre süzülür)
export const GLSL_LINES = /* glsl */`
uniform sampler2D uNoise; uniform sampler2D uNoiseN;
float pInt(float x, float p, float lo, float hi){ float k = floor(x/p); return k*(hi-lo) + clamp(x-k*p-lo, 0., hi-lo); }
float pulse(float x, float w, float p, float lo, float hi){ w = max(w, 1e-4); return (pInt(x+w*.5,p,lo,hi) - pInt(x-w*.5,p,lo,hi))/w; }
float band(float x, float w, float lo, float hi){ w = max(w, 1e-4); return clamp((min(x+w*.5,hi)-max(x-w*.5,lo))/w, 0., 1.); }
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 rot2(vec2 p){ return vec2(p.x*.8-p.y*.6, p.x*.6+p.y*.8); }
`;

// Pencere aralığı `bay` olan cephede ilk sütunu ortalayan u başlangıcı
const u0 = (len, bay) => (bay ? -(len - Math.floor(len / bay + .01) * bay) / 2 : 0);

// ---- Tipli dizili örgü kurucu ----
// Köşe: konum, normal, renk(rgb + boya maskesi), aFac (u, v, tür, tohum), isteğe bağlı aGrow (T0, T1, tabanY)
export class Mesher {
  constructor({ verts = 4096, grow = false } = {}) {
    this.cap = verts; this.n = 0; this.ni = 0; this.grow = grow;
    this.pos = new Float32Array(verts * 3); this.nor = new Float32Array(verts * 3); this.col = new Uint8Array(verts * 4); this.fac = new Float32Array(verts * 4); this.gr = grow ? new Float32Array(verts * 3) : null;
    this.idx = new Uint32Array(verts * 2);
    this.c = [255, 255, 255, 0]; this.k = 0; this.s = 0; this.g0 = 0; this.g1 = 99; this.gy = 0;
    this.at(0, 0, 0, 0);
  }
  // Renk: doğrusal uzayda 8 bit yetmez (koyularda bant); karekök kodlanır, gölgelendirici karesini alır
  color(hex, mask = 0) { _c.set(hex); this.c[0] = Math.sqrt(_c.r) * 255; this.c[1] = Math.sqrt(_c.g) * 255; this.c[2] = Math.sqrt(_c.b) * 255; this.c[3] = mask * 255; return this; }
  shade(f) { this.c[0] *= f; this.c[1] *= f; this.c[2] *= f; return this; }
  kind(k, s = this.s) { this.k = k; this.s = s; return this; }       // cephe türü ve tohum
  growth(t0, t1, y) { this.g0 = t0; this.g1 = t1; this.gy = y; return this; }
  at(x, y, z, ry = 0, sc = 1) { this.ox = x; this.oy = y; this.oz = z; this.cs = Math.cos(ry) * sc; this.sn = Math.sin(ry) * sc; this.sc = sc; return this; }
  _room(v, i) {
    if (this.n + v > this.cap) {
      const cap = Math.max(this.cap * 2, this.n + v), g = (a, m, T) => { const b = new T(cap * m); b.set(a); return b; };
      this.pos = g(this.pos, 3, Float32Array); this.nor = g(this.nor, 3, Float32Array); this.col = g(this.col, 4, Uint8Array); this.fac = g(this.fac, 4, Float32Array); if (this.gr) this.gr = g(this.gr, 3, Float32Array); this.cap = cap;
    }
    if (this.ni + i > this.idx.length) { const b = new Uint32Array(Math.max(this.idx.length * 2, this.ni + i)); b.set(this.idx); this.idx = b; }
  }
  // Köşe ekle (yerel konum, yerel normal, cephe u v) → dizin
  v(x, y, z, nx, ny, nz, u = 0, w = 0) {
    this._room(1, 0); const i = this.n++, p = i * 3, q = i * 4, sc = this.sc;
    this.pos[p] = this.ox + x * this.cs + z * this.sn; this.pos[p + 1] = this.oy + y * sc; this.pos[p + 2] = this.oz - x * this.sn + z * this.cs;
    this.nor[p] = (nx * this.cs + nz * this.sn) / sc; this.nor[p + 1] = ny; this.nor[p + 2] = (-nx * this.sn + nz * this.cs) / sc;
    this.col[q] = this.c[0]; this.col[q + 1] = this.c[1]; this.col[q + 2] = this.c[2]; this.col[q + 3] = this.c[3];
    this.fac[q] = u; this.fac[q + 1] = w; this.fac[q + 2] = this.k; this.fac[q + 3] = this.s;
    if (this.gr) { this.gr[p] = this.g0; this.gr[p + 1] = this.g1; this.gr[p + 2] = this.gy; }
    return i;
  }
  t(a, b, c) { this._room(0, 3); this.idx[this.ni++] = a; this.idx[this.ni++] = b; this.idx[this.ni++] = c; return this; }
  // Dörtgen (dışarıdan bakınca saat yönünün tersine); uv: her köşe için [u,v] ya da yoksa kenar uzunluğundan
  quad(a, b, c, d, uv = null) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const U = Math.hypot(ux, uy, uz), V = Math.hypot(vx, vy, vz);
    const i = this.v(a[0], a[1], a[2], nx, ny, nz, uv ? uv[0] : 0, uv ? uv[1] : 0); this.v(b[0], b[1], b[2], nx, ny, nz, uv ? uv[2] : U, uv ? uv[1] : 0);
    this.v(c[0], c[1], c[2], nx, ny, nz, uv ? uv[2] : U, uv ? uv[3] : V); this.v(d[0], d[1], d[2], nx, ny, nz, uv ? uv[0] : 0, uv ? uv[3] : V);
    return this.t(i, i + 1, i + 2).t(i, i + 2, i + 3);
  }
  tri(a, b, c, uv = [0, 0, 0, 0, 0, 0]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const i = this.v(a[0], a[1], a[2], nx, ny, nz, uv[0], uv[1]); this.v(b[0], b[1], b[2], nx, ny, nz, uv[2], uv[3]); this.v(c[0], c[1], c[2], nx, ny, nz, uv[4], uv[5]); return this.t(i, i + 1, i + 2);
  }
  // Kutu: taban y0, merkez (x,z). faces: bit 1 üst, 2 alt, 4 yanlar. vBase: cephe v başlangıcı
  box(w, h, d, x = 0, y0 = 0, z = 0, { ry = 0, faces = 5, top = -1, v0 = 0, bay = 0 } = {}) {
    const X = w / 2, Z = d / 2, c = Math.cos(ry), s = Math.sin(ry), q = (a, y, b) => [x + a * c + b * s, y, z - a * s + b * c], y1 = y0 + h, k = this.k, uw = u0(w, bay), ud = u0(d, bay), K = bay ? bay * 12 : 40;
    if (faces & 4) {
      this.quad(q(-X, y0, Z), q(X, y0, Z), q(X, y1, Z), q(-X, y1, Z), [uw, v0, uw + w, v0 + h]); this.quad(q(X, y0, Z), q(X, y0, -Z), q(X, y1, -Z), q(X, y1, Z), [ud + K, v0, ud + K + d, v0 + h]);
      this.quad(q(X, y0, -Z), q(-X, y0, -Z), q(-X, y1, -Z), q(X, y1, -Z), [uw + 2 * K, v0, uw + 2 * K + w, v0 + h]); this.quad(q(-X, y0, -Z), q(-X, y0, Z), q(-X, y1, Z), q(-X, y1, -Z), [ud + 3 * K, v0, ud + 3 * K + d, v0 + h]);
    }
    if (top >= 0) this.k = top; else if (k !== 0 && k !== 6) this.k = 0;
    if (faces & 1) this.quad(q(-X, y1, Z), q(X, y1, Z), q(X, y1, -Z), q(-X, y1, -Z));
    if (faces & 2) this.quad(q(-X, y0, -Z), q(X, y0, -Z), q(X, y0, Z), q(-X, y0, Z));
    this.k = k; return this;
  }
  // Çokgen prizma: pts = [[x,z]...] yukarıdan bakınca saat yönünün tersi (x→, z↓ düzeninde dışa normal için sıra: +x,+z...) ; smooth: yuvarlak yüzey
  prism(pts, y0, y1, { smooth = false, top = 0, v0 = 0, pts2 = null, cap = true, bay = 0 } = {}) {
    const n = pts.length, k = this.k; let u = 0; const Q = pts2 || pts; let us = 1;
    if (smooth && bay) { let per = 0; for (let i = 0; i < n; i++) per += Math.hypot(pts[(i + 1) % n][0] - pts[i][0], pts[(i + 1) % n][1] - pts[i][1]); us = Math.max(1, Math.round(per / bay)) * bay / per; }
    if (smooth) {
      let first = -1, prev = -1;
      for (let i = 0; i <= n; i++) {
        const a = pts[(i + n - 1) % n], b = pts[i % n], c = pts[(i + 1) % n], e = Q[i % n]; let nx = -(a[1] - c[1]), nz = (a[0] - c[0]); const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
        if (i > 0) u += Math.hypot(b[0] - a[0], b[1] - a[1]) * us;
        const j = this.v(b[0], y0, b[1], nx, 0, nz, u, v0); this.v(e[0], y1, e[1], nx, 0, nz, u, v0 + y1 - y0);
        if (i > 0) this.t(prev, prev + 1, j + 1).t(prev, j + 1, j); else first = j; prev = j;
      }
    } else for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n], c = Q[(i + 1) % n], d = Q[i], w = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (w < .01) continue; const uu = u + u0(w, bay);
      this.quad([b[0], y0, b[1]], [a[0], y0, a[1]], [d[0], y1, d[1]], [c[0], y1, c[1]], [uu, v0, uu + w, v0 + y1 - y0]); u += bay ? (Math.ceil(w / bay) + 2) * bay : w + 7;
    }
    if (cap) { this.k = top; let i0 = -1; for (let i = 0; i < n; i++) { const j = this.v(Q[i][0], y1, Q[i][1], 0, 1, 0, Q[i][0], Q[i][1]); if (i === 0) i0 = j; else if (i > 1) this.t(i0, j, j - 1); } this.k = k; }
    return this;
  }
  cyl(r0, r1, h, x, y0, z, seg = 12, { cap = true, v0 = 0 } = {}) {
    const sl = (r0 - r1) / h; let p = -1, u = 0; const st = 6.283185 / seg;
    for (let i = 0; i <= seg; i++) { const a = i * st, c = Math.cos(a), s = Math.sin(a), j = this.v(x + c * r0, y0, z + s * r0, c, sl, s, u, v0); this.v(x + c * r1, y0 + h, z + s * r1, c, sl, s, u, v0 + h); if (i) this.t(p, p + 1, j + 1).t(p, j + 1, j); p = j; u += st * r0; }
    if (cap && r1 > .01) { const k = this.k; if (k !== 6) this.k = 0; const o = this.v(x, y0 + h, z, 0, 1, 0); let q = -1; for (let i = 0; i <= seg; i++) { const a = i * st, j = this.v(x + Math.cos(a) * r1, y0 + h, z + Math.sin(a) * r1, 0, 1, 0); if (i) this.t(o, j, q); q = j; } this.k = k; }
    return this;
  }
  // Dönel yüzey: prof = [[r,y]...] aşağıdan yukarı (kubbe, minare külahı)
  lathe(prof, x, y0, z, seg = 16) {
    const st = 6.283185 / seg, m = prof.length; let base = this.n;
    for (let i = 0; i <= seg; i++) { const c = Math.cos(i * st), s = Math.sin(i * st); for (let j = 0; j < m; j++) { const a = prof[Math.max(0, j - 1)], b = prof[Math.min(m - 1, j + 1)]; let nr = b[1] - a[1], ny = a[0] - b[0]; const l = Math.hypot(nr, ny) || 1; nr /= l; ny /= l; this.v(x + c * prof[j][0], y0 + prof[j][1], z + s * prof[j][0], c * nr, ny, s * nr, i * st * prof[0][0], prof[j][1]); } }
    for (let i = 0; i < seg; i++) for (let j = 0; j < m - 1; j++) { const a = base + i * m + j, b = a + m; this.t(a, a + 1, b + 1).t(a, b + 1, b); }
    return this;
  }
  // Beşik (gable) çatı: sırt x boyunca. e: saçak payı
  gable(w, d, h, x = 0, y = 0, z = 0, { ry = 0, e = .6, wall = null, kindR = 4 } = {}) {
    const X = w / 2 + e * .5, Z = d / 2 + e, yb = y - e * h / (d / 2), c = Math.cos(ry), s = Math.sin(ry), q = (a, b, g) => [x + a * c + g * s, b, z - a * s + g * c], k = this.k, sl = Math.hypot(Z, y + h - yb);
    this.k = kindR; this.quad(q(-X, yb, Z), q(X, yb, Z), q(X, y + h, 0), q(-X, y + h, 0), [0, 0, w, sl]); this.quad(q(X, yb, -Z), q(-X, yb, -Z), q(-X, y + h, 0), q(X, y + h, 0), [0, 0, w, sl]);
    // alın kalınlığı
    this.k = 0; const t = .22; this.quad(q(-X, yb - t, Z), q(X, yb - t, Z), q(X, yb, Z), q(-X, yb, Z)); this.quad(q(X, yb - t, -Z), q(-X, yb - t, -Z), q(-X, yb, -Z), q(X, yb, -Z));
    for (const m of [1, -1]) { const A = q(m * X, yb - t, Z), B = q(m * X, yb - t, -Z), C = q(m * X, yb, -Z), D = q(m * X, yb, Z), T = q(m * X, y + h, 0), T2 = q(m * X, y + h - t, 0); if (m > 0) { this.quad(A, T2, T, D); this.quad(T2, B, C, T); } else { this.quad(T2, A, D, T); this.quad(B, T2, T, C); } }
    if (wall) { const sv = this.c.slice(); this.color(wall[0], wall[1]); const W = w / 2, D = d / 2; this.tri(q(W, y, D), q(W, y, -D), q(W, y + h, 0)); this.tri(q(-W, y, -D), q(-W, y, D), q(-W, y + h, 0)); this.c = sv; }
    this.k = k; return this;
  }
  // Kırma (hip) çatı
  hip(w, d, h, x = 0, y = 0, z = 0, { ry = 0, e = .6, r = null, kindR = 4 } = {}) {
    const long = w >= d, R = r ?? Math.max(0, Math.abs(w - d) / 2), X = w / 2 + e, Z = d / 2 + e, yb = y - .12, c = Math.cos(ry), s = Math.sin(ry), q = (a, b, g) => [x + a * c + g * s, b, z - a * s + g * c], k = this.k, yt = y + h;
    const A = long ? q(-R, yt, 0) : q(0, yt, R), B = long ? q(R, yt, 0) : q(0, yt, -R), p = [q(-X, yb, Z), q(X, yb, Z), q(X, yb, -Z), q(-X, yb, -Z)], sx = Math.hypot(Z, h), sz = Math.hypot(X, h);
    this.k = kindR;
    if (long) { this.quad(p[0], p[1], B, A, [0, 0, 2 * X, sx]); this.quad(p[2], p[3], A, B, [0, 0, 2 * X, sx]); this.tri(p[1], p[2], B, [0, 0, 2 * Z, 0, Z, sz]); this.tri(p[3], p[0], A, [0, 0, 2 * Z, 0, Z, sz]); }
    else { this.quad(p[1], p[2], B, A, [0, 0, 2 * Z, sz]); this.quad(p[3], p[0], A, B, [0, 0, 2 * Z, sz]); this.tri(p[0], p[1], A, [0, 0, 2 * X, 0, X, sx]); this.tri(p[2], p[3], B, [0, 0, 2 * X, 0, X, sx]); }
    this.k = 0; this.box(2 * X, .24, 2 * Z, x, yb - .24, z, { ry, faces: 4 }); this.k = k; return this;
  }
  // Çubuk (kare kesit)
  beam(a, b, t = .3, t2 = t) {
    let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    let sx, sy, sz; if (Math.abs(dy) > .99) { sx = 1; sy = 0; sz = 0; } else { sx = dz; sy = 0; sz = -dx; const m = Math.hypot(sx, sz); sx /= m; sz /= m; }
    const ux = dy * sz - dz * sy, uy = dz * sx - dx * sz, uz = dx * sy - dy * sx, h = t / 2, g = t2 / 2, P4 = (q, i, j) => [q[0] + sx * h * i + ux * g * j, q[1] + sy * h * i + uy * g * j, q[2] + sz * h * i + uz * g * j];
    const C = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    for (let i = 0; i < 4; i++) { const m = C[i], n = C[(i + 1) % 4]; this.quad(P4(a, m[0], m[1]), P4(a, n[0], n[1]), P4(b, n[0], n[1]), P4(b, m[0], m[1])); }
    return this;
  }
  get tris() { return this.ni / 3; }
  build({ keepFac = true } = {}) {
    const g = new THREE.BufferGeometry(), n = this.n;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3)); const N8 = new Int8Array(n * 4);
    for (let i = 0; i < n; i++) { N8[i * 4] = Math.round(this.nor[i * 3] * 127); N8[i * 4 + 1] = Math.round(this.nor[i * 3 + 1] * 127); N8[i * 4 + 2] = Math.round(this.nor[i * 3 + 2] * 127); }
    g.setAttribute('normal', new THREE.BufferAttribute(N8, 4, true)); g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, n * 4), 4, true));
    if (keepFac) g.setAttribute('aFac', new THREE.BufferAttribute(this.fac.slice(0, n * 4), 4)); if (this.gr) g.setAttribute('aGrow', new THREE.BufferAttribute(this.gr.slice(0, n * 3), 3));
    g.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(this.idx.subarray(0, this.ni)) : this.idx.slice(0, this.ni), 1)); g.computeBoundingSphere(); return g;
  }
}

// ---- Büyüme eki: aGrow = (T0 beliriş, T1 kayboluş, tabanY). uCity bu değerleri geçince yapı yerden yükselir / iner. ----
export const GROW_PARS = 'attribute vec3 aGrow; uniform float uCity;\n';
export const GROW_CODE = /* glsl */`
  { float g = smoothstep(aGrow.x, aGrow.x+.3, uCity) * (1. - smoothstep(aGrow.y, aGrow.y+.22, uCity));
    g *= 1. + .5*g*(1.-g); if (g <= .001) transformed = vec3(0., -9000., 0.); else transformed.y = aGrow.z + (transformed.y-aGrow.z)*g; }
`;
// Gölge geçişi için aynı büyümeyi uygulayan derinlik malzemesi
let _gd; export const growDepth = () => {
  if (_gd) return _gd; _gd = new THREE.MeshDepthMaterial();
  _gd.onBeforeCompile = (s) => { s.uniforms.uCity = L.uCity; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + GROW_PARS).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + GROW_CODE); };
  _gd.customProgramCacheKey = () => 'landGrowDepth'; return _gd;
};

// ---- Işık noktaları (sokak lambası, fener, köprü ışığı): toplamalı, geceye bağlı ----
// aL = (boy m, T0, tür, faz). tür 0: şehir seviyesiyle açılır, 1: köprü ilerlemesiyle, 2: köprü kırmızı ikaz (yanıp söner), 3: fener çakarı
let _lm; const _sz = new THREE.Vector2();
export function lightPoints(list) {
  const n = list.length, p = new Float32Array(n * 3), c = new Float32Array(n * 3), a = new Float32Array(n * 4);
  list.forEach((l, i) => { p[i * 3] = l.x; p[i * 3 + 1] = l.y; p[i * 3 + 2] = l.z; const q = rgb(l.hex || '#FFD79A'); c.set(q, i * 3); a.set([l.size || 3, l.t0 || 0, l.kind || 0, l.phase || 0], i * 4); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('aL', new THREE.BufferAttribute(a, 4)); g.computeBoundingSphere();
  _lm ??= new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true, fog: true,
    uniforms: { uNight: U.uNight, uTime: U.uTime, uCity: L.uCity, uBridge: L.uBridge, uH: { value: 720 }, fogColor: { value: new THREE.Color() }, fogNear: { value: 1 }, fogFar: { value: 1e6 }, fogDensity: { value: 0 } },
    vertexShader: `attribute vec4 aL; varying vec3 vC; uniform float uNight, uTime, uCity, uBridge, uH;
      #include <fog_pars_vertex>
      void main(){ vec4 mvPosition = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mvPosition; float on = smoothstep(.18,.6,uNight);
        if (aL.z < .5) on *= step(aL.y, uCity); else on *= step(aL.y, uBridge);
        if (aL.z > 1.5 && aL.z < 2.5) on = max(on, .25*step(aL.y,uBridge)) * (.25 + .75*smoothstep(.1,.5,sin(uTime*2.4+aL.w)));
        if (aL.z > 2.5) on *= pow(max(0., sin(uTime*1.6+aL.w)), 24.);
        float px = aL.x*uH*.5*projectionMatrix[1][1]/max(1.,-mvPosition.z); float s = max(px, 2.2); on *= min(1., px/2.2 + .25); vC = color*on; gl_PointSize = on > .004 ? min(s*2., 160.) : 0.; if (on <= .004) gl_Position = vec4(2.,2.,2.,1.);
        #include <fog_vertex>
      }`,
    fragmentShader: `varying vec3 vC;
      #include <fog_pars_fragment>
      void main(){ float d = length(gl_PointCoord-.5)*2.; if (d > 1.) discard; float a = pow(1.-d, 3.)*.75 + smoothstep(.32,.05,d)*1.3; float f = 1.;
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            f = exp(-fogDensity*fogDensity*vFogDepth*vFogDepth);
          #else
            f = 1.-smoothstep(fogNear,fogFar,vFogDepth);
          #endif
        #endif
        gl_FragColor = vec4(vC*a*f, 1.); }`,
  });
  const m = new THREE.Points(g, _lm); m.onBeforeRender = (r) => { r.getDrawingBufferSize(_sz); _lm.uniforms.uH.value = _sz.y; }; m.renderOrder = 5; return m;
}
