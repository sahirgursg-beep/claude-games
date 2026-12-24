// Arazi: kıyı, tepeler, deniz tabanı. Yükseklik bir kez hesaplanıp ızgarada tutulur; heightAt() görünen örgüyle birebir aynı sonucu verir.
import * as THREE from 'three';
import { U, clamp, lerp } from './kit.js';
import { L, G, GLSL_LINES, noise2, ridged, sstep } from './land-util.js';

// ---- Ana kara kıyı çizgisi: z = coastZ(x); kuzeyi kara ----
const CZ = [[-5600, -1500], [-4300, -950], [-3300, -720], [-2500, -500], [-2000, -590], [-1680, -360], [-1480, -196], [-1200, -192], [-960, -190], [-870, -160], [-770, -142], [-690, -137], [-615, -140], [-572, -163], [-546, -204], [-500, -225], [-440, -227], [-390, -221], [-336, -218], [-220, -214], [-112, -216], [40, -214], [112, -200], [140, -189], [300, -187], [500, -184], [700, -176], [850, -158], [945, -105], [1040, -10], [1150, 58], [1290, 84], [1420, 46], [1540, -55], [1660, -150], [1800, -188], [2050, -165], [2400, -320], [3000, -270], [3800, -620], [5600, -1500]];
const cN = CZ.length, cT = new Float64Array(cN);
for (let i = 1; i < cN - 1; i++) { // tekdüze kübik eğimler (taşma yapmaz)
  const a = (CZ[i][1] - CZ[i - 1][1]) / (CZ[i][0] - CZ[i - 1][0]), b = (CZ[i + 1][1] - CZ[i][1]) / (CZ[i + 1][0] - CZ[i][0]); cT[i] = a * b <= 0 ? 0 : 2 * a * b / (a + b);
}
let cSlope = 0;
export function coastZ(x) {
  if (x <= CZ[0][0]) return CZ[0][1]; if (x >= CZ[cN - 1][0]) return CZ[cN - 1][1];
  let i = 0; while (x > CZ[i + 1][0]) i++;
  const h = CZ[i + 1][0] - CZ[i][0], t = (x - CZ[i][0]) / h, t2 = t * t, t3 = t2 * t;
  cSlope = (CZ[i + 1][1] - CZ[i][1]) / h * 6 * (t - t2) + cT[i] * (3 * t2 - 4 * t + 1) + cT[i + 1] * (3 * t2 - 2 * t);
  return CZ[i][1] * (2 * t3 - 3 * t2 + 1) + cT[i] * h * (t3 - 2 * t2 + t) + CZ[i + 1][1] * (3 * t2 - 2 * t3) + cT[i + 1] * h * (t3 - t2);
}
// Güneybatı yarımadası: yuvarlatılmış omurga [x, z, yarıçap]
const SW = [[-650, 505, 118], [-770, 760, 200], [-1010, 1160, 280], [-1500, 1720, 380], [-2300, 2500, 560], [-3300, 3300, 800]];
function swDist(x, z) { // içeride artı
  let m = -1e9;
  for (let i = 0; i < SW.length - 1; i++) {
    const a = SW[i], b = SW[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)), d = lerp(a[2], b[2], t) - Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
    if (d > m) m = d;
  }
  return m;
}
const bump = (x, z, cx, cz, rx, rz, p = 1.3) => { const q = ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2; return q > 6 ? 0 : Math.exp(-(q ** p)); };

// Düzlenen yerler: stadyum, cami, meydan (x, z, yarıçap, geçiş)
export const PADS = [{ x: 560, z: -480, r: 88, f: 60, y: 0 }, { x: -428, z: -330, r: 27, f: 22, y: 0 }, { x: -488, z: -290, r: 20, f: 16, y: 0 },
  { x: -640, z: -322, r: 20, f: 34, y: 61.7, fix: true }, { x: -640, z: 536, r: 18, f: 32, y: 61.7, fix: true }]; // son ikisi: köprünün karaya indiği tepeler
export const TUNNEL = { x0: -735, x1: -578 };             // batı burnundaki sahil yolu tüneli
export const CORR_Y = 4.0;                                  // sahil yolu ve demiryolu düzlüğü kotu

// Açıktaki adacıklar: [x, z, yarıçap, tepe]
export const ISLETS = [[-255, 388, 46, 15], [-168, 470, 24, 6], [120, 640, 40, 13]];
const out = { s: 0, cliff: 0, h: 0 };
// Ham yükseklik (yavaş). out.s kıyıya uzaklık (+kara), out.cliff yalçınlık
function raw(x, z, pads = true) {
  const zc = coastZ(x), sl = 1 / Math.sqrt(1 + cSlope * cSlope);
  let s1 = (zc - z) * sl; const s2 = swDist(x, z);
  const nearPort = sstep(520, 360, Math.abs(x)) * sstep(-420, -300, z), w = noise2(x / 62, z / 62) * 7 + noise2(x / 23 + 9, z / 23) * 2.6;
  const amp = lerp(1.6, .35, nearPort); s1 += w * amp;
  let s = s1, sw = 0; if (s2 + w * 1.6 > s1) { s = s2 + w * 1.6; sw = 1; }
  let cliff = sw ? .92 : Math.max(sstep(-540, -600, x) * sstep(-1120, -940, x), sstep(860, 960, x) * sstep(1640, 1560, x), sstep(-1500, -1750, x), sstep(1780, 2000, x));
  cliff *= sw ? 1 - .75 * sstep(.15, .5, noise2(x / 210 + 5, z / 210)) * sstep(620, 760, z) : 1;
  let h;
  if (s < 0) {
    const cu = sw ? cliff : Math.max(cliff, sstep(-400, -640, x), sstep(560, 1000, x)); const a = -30 * (1 - Math.exp(s / 300)), b = -30 * (1 - Math.exp(s / 26)); h = lerp(a, b, cu * sstep(4, -60, s) * (1 - cliff) + cliff); h += noise2(x / 45, z / 45) * Math.min(1.4, -s * .02);
  } else {
    const n = -z;
    const beach = 4.1 * (1 - Math.exp(-s / 13)), rock = (13 + 8 * noise2(x / 90 + 3, z / 90)) * (1 - Math.exp(-s / 8)); h = lerp(beach, rock, cliff);
    if (sw) {
      const r = ridged(x / 420, z / 420, 4); h += sstep(20, 240, s) * (34 + 95 * r) * sstep(560, 1000, z) + 6 * noise2(x / 70, z / 70) * sstep(10, 60, s);
      h = Math.max(h, 0); const b = bump(x, z, -648, 585, 105, 145); h = Math.max(h, 0) * (1 - b * .6) + 60 * b;
    } else {
      // şehir düzlüğü → yamaç → sırtlar
      const m = Math.min(n, 960) - 292, ramp = m > 0 ? .000165 * m * m : 0, roll = sstep(300, 560, n);
      const wx = x + 90 * noise2(x / 420, z / 420), wz = z + 90 * noise2(x / 420 + 40, z / 420), mt = sstep(640, 1650, n + 190 * noise2(x / 540, z / 540 + 3)), far = sstep(1900, 3600, n);
      h += ramp + roll * (9 * noise2(x / 190, z / 190) + 4 * noise2(x / 78, z / 78));
      if (mt > 0) { const r = ridged(wx / 820, wz / 820, 5); h += mt * (28 + 205 * r) + far * (90 + 230 * ridged(wx / 1700 + 7, wz / 1700, 3)); }
      const sideE = sstep(1500, 2100, x) * sstep(60, 380, s), sideW = sstep(-1500, -1950, x) * sstep(60, 380, s); h += (sideE + sideW) * (30 + 110 * ridged(x / 520, z / 520, 4));
      // batı burnu: köprünün kuzey ucu tepede biter
      const b = bump(x, z, -662, -335, 96, 142), b2 = bump(x, z, -850, -245, 110, 70); h = h * (1 - b * .75) + 61 * b + 17 * b2 * (1 - b);
      // doğu burnu
      const e = bump(x, z, 1245, -40, 210, 118, 1.15); h += e * (52 + 34 * ridged(x / 230, z / 230, 3)); h += bump(x, z, 1960, -270, 290, 150, 1.2) * 92; h += bump(x, z, -1660, -300, 190, 120, 1.2) * 62;
    }
  }
  out.s = s; out.cliff = cliff;
  // sahil yolu / demiryolu düzlüğü
  if (!sw && z < -120 && z > -380 && x > -1560 && x < 1760) {
    const zs = lerp(-237, -199, sstep(98, 126, x)), fallS = lerp(9, 30, cliff), alongW = Math.max(sstep(-1500, -1494, x) * sstep(-735, -741, x), sstep(-578, -572, x) * sstep(1699, 1693, x)); // geçişler ızgara çizgilerine denk: tünel yüzü dik kesilir
    const k = sstep(zs + fallS, zs, z) * sstep(-332, -272, z) * alongW;
    if (k > 0) { h = lerp(h, CORR_Y - .15, k); if (k > .5) out.cliff *= 1 - k; }
  }
  if (pads) for (const p of PADS) { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r + p.f) h = lerp(p.y, h, sstep(p.r, p.r + p.f, d)); }
  // açıktaki adacıklar
  for (const [ix, iz, ir, ih] of ISLETS) { const dx = x - ix, dz = z - iz; if (Math.abs(dx) > ir * 2.6 || Math.abs(dz) > ir * 2.6) continue; const d = Math.hypot(dx, dz) + noise2(x / 13 + ix, z / 13) * ir * .22, q = ir - d, hi = q > 0 ? Math.min(3.4, q * .42) + ih * sstep(ir * .30, ir * .95, q) : lerp(0, -30, 1 - Math.exp(q / (ir * .55))); if (hi > h) { h = hi; out.s = Math.max(out.s, q); out.cliff = 0; } }
  // dünya kenarı denize iner (kesik kenar görünmez)
  const ed = Math.max(Math.abs(x) - 4700, -z - 5000, z - 3300); if (ed > -500) h = lerp(h, -30, sstep(-500, 400, ed));
  out.h = h; return h;
}

// ---- Düzensiz aralıklı ızgara: liman çevresi sık, uzaklar seyrek ----
function lines(segs, a, b, g0, grow) { // segs: [[baş, son, adım]...] sıralı; dışa doğru büyüyen adımlar
  const r = []; for (const [p, q, st] of segs) { const n = Math.max(1, Math.round((q - p) / st)); for (let i = 0; i < n; i++) r.push(p + (q - p) * i / n); } r.push(segs[segs.length - 1][1]);
  let st = g0[1], x = r[r.length - 1]; while (x < b) { st *= grow; x += st; r.push(Math.min(x, b)); }
  st = g0[0]; x = r[0]; const l = []; while (x > a) { st *= grow; x -= st; l.push(Math.max(x, a)); } return Float32Array.from([...l.reverse(), ...r]);
}
let X, Z, H, nx, nz, LX, LZ; const LS = 4; // LX/LZ: hızlı hücre arama tablosu (4 m)
function table(A) { const n = Math.ceil((A[A.length - 1] - A[0]) / LS) + 1, t = new Uint16Array(n); let j = 0; for (let i = 0; i < n; i++) { const v = A[0] + i * LS; while (j < A.length - 2 && A[j + 1] <= v) j++; t[i] = j; } return t; }

export function heightAt(x, z) {
  if (x <= X[0] || z <= Z[0] || x >= X[nx - 1] || z >= Z[nz - 1]) return -30;
  let i = LX[((x - X[0]) / LS) | 0], j = LZ[((z - Z[0]) / LS) | 0]; while (x >= X[i + 1]) i++; while (z >= Z[j + 1]) j++;
  const u = (x - X[i]) / (X[i + 1] - X[i]), v = (z - Z[j]) / (Z[j + 1] - Z[j]), a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
  return u + v <= 1 ? H[a] + (H[b] - H[a]) * u + (H[c] - H[a]) * v : H[d] + (H[c] - H[d]) * (1 - u) + (H[b] - H[d]) * (1 - v); // örgüdeki üçgenlerle aynı köşegen
}
export function slopeAt(x, z) { const e = 6; return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e); }

// Şehir dokusu: sokaklar (R), kaplama/bahçe (G), lamba havuzu (B). Şehir modülü çizer.
export const MASK = { x0: -1000, x1: 1000, z0: -1000, z1: -200, w: 2048, h: 1024 };
export function createMask() {
  const cv = document.createElement('canvas'); cv.width = MASK.w; cv.height = MASK.h; const c = cv.getContext('2d', { alpha: false }); c.fillStyle = '#000'; c.fillRect(0, 0, cv.width, cv.height);
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return { cv, c, tex: t, px: (x) => (x - MASK.x0) / (MASK.x1 - MASK.x0) * MASK.w, pz: (z) => (z - MASK.z0) / (MASK.z1 - MASK.z0) * MASK.h };
}

export function createTerrain(mask) {
  for (const p of PADS) if (!p.fix) p.y = raw(p.x, p.z, false);
  X = lines([[-1560, -1500, 15], [-1500, -1494, 6], [-1494, -940, 15], [-940, -741, 8.6], [-741, -735, 6], [-735, -578, 8.6], [-578, -572, 6], [-572, 700, 9.6], [700, 1000, 12.5], [1000, 1693, 13.5], [1693, 1699, 6], [1699, 1760, 14]], -5200, 5200, [15, 13], 1.085);
  Z = lines([[-1050, -640, 15], [-640, -282, 9.6], [-282, -150, 4.6], [-150, 110, 10.5], [110, 330, 20], [330, 700, 10.5], [700, 1300, 24]], -5600, 3800, [13, 24], 1.075);
  nx = X.length; nz = Z.length; H = new Float32Array(nx * nz); const n = nx * nz, W = new Uint8Array(n * 4), S = new Float32Array(n);
  for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) {
    // liman önündeki derin suda pahalı hesabı atla
    H[k] = raw(X[i], Z[j]); S[k] = out.s; W[k * 4] = out.cliff * 255;
  }
  LX = table(X); LZ = table(Z);
  const pos = new Float32Array(n * 3), nor = new Int8Array(n * 4);
  for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) {
    const x = X[i], z = Z[j], h = H[k], i0 = i ? i - 1 : 0, i1 = i < nx - 1 ? i + 1 : i, j0 = j ? j - 1 : 0, j1 = j < nz - 1 ? j + 1 : j;
    pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
    const dx = (H[j * nx + i1] - H[j * nx + i0]) / (X[i1] - X[i0]), dz = (H[j1 * nx + i] - H[j0 * nx + i]) / (Z[j1] - Z[j0]), l = 1 / Math.sqrt(1 + dx * dx + dz * dz);
    nor[k * 4] = -dx * l * 127; nor[k * 4 + 1] = l * 127; nor[k * 4 + 2] = -dz * l * 127;
    const sl = Math.hypot(dx, dz), s = S[k], cl = W[k * 4] / 255;
    // ağırlıklar: R kaya, G orman, B tarla, A kumsal
    const f = h > 3 ? noise2(x / 240 + 2, z / 240) + .5 * noise2(x / 95, z / 95 + 8) + sstep(60, 170, h) * .35 : -1;
    const rock = clamp(Math.max(sstep(.62, 1.05, sl + noise2(x / 40, z / 40) * .18), cl * sstep(20, 4, s) * sstep(-60, -2, s)));
    const forest = sstep(.12, .42, f) * (1 - rock) * sstep(8, 40, s), field = (1 - forest) * sstep(.34, .16, sl) * sstep(50, 95, s) * sstep(150, 90, h);
    W[k * 4] = rock * 255; W[k * 4 + 1] = forest * 255; W[k * 4 + 2] = field * 255; W[k * 4 + 3] = (1 - cl) * sstep(27, 15, s) * sstep(9, 5.5, h) * 255;
  }
  // Derin deniz tabanı çizilmez (su zaten örter)
  let ni = 0; const idx = new Uint32Array((nx - 1) * (nz - 1) * 6), D = -25;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; if (H[a] < D && H[b] < D && H[c] < D && H[d] < D) continue; idx[ni++] = a; idx[ni++] = c; idx[ni++] = b; idx[ni++] = b; idx[ni++] = c; idx[ni++] = d; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('aW', new THREE.BufferAttribute(W, 4, true)); g.setIndex(new THREE.BufferAttribute(idx.slice(0, ni), 1)); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, terrainMaterial(mask)); m.receiveShadow = true; m.castShadow = false; m.name = 'arazi'; return m;
}

function terrainMaterial(mask) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uNight: U.uNight, uWet: U.uWet, uNoise: L.uNoise, uNoiseN: L.uNoiseN, uMask: { value: mask.tex } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aW; varying vec4 vW; varying vec3 vP; varying vec3 vNw;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = aW; vP = position; vNw = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vW; varying vec3 vP; varying vec3 vNw; uniform float uNight, uWet; uniform sampler2D uMask; vec2 gBump; float gRough; vec3 gGlow;\n' + GLSL_LINES)
      .replace('#include <color_fragment>', /* glsl */`
        vec2 q = vP.xz, qr = rot2(q); float hgt = vP.y;
        // tünel ağızlarında arazi boşluğu
        { float ax = q.x; bool in1 = ax > -606. && ax < -571., in2 = ax > -742. && ax < -708., in3 = ax < -1493. && ax > -1522., in4 = ax > 1692. && ax < 1724.; if (abs(q.y+252.) < 10.5 && hgt < 13.2 && hgt > 3.95 && (in1||in2||in3||in4)) discard; if (abs(q.y+208.) < 7.6 && hgt < 13.2 && hgt > 3.95 && in4) discard; }
        vec4 n0 = texture2D(uNoise, q/9.), n1 = texture2D(uNoise, qr/47.), n2 = texture2D(uNoise, q/263.), n3 = texture2D(uNoise, qr/1310.);
        float sl = 1. - vNw.y; vec2 b0 = texture2D(uNoiseN, q/9.).xy*2.-1., b1 = texture2D(uNoiseN, qr/47.).xy*2.-1.; b1 = vec2(b1.x*.8+b1.y*.6, -b1.x*.6+b1.y*.8);
        // Boyalı zemin: düz renk lekeleri, sınırları fırça gibi hafif dalgalı
        float br = (n0.r-.5)*.16 + (n0.g-.5)*.10; float t1 = smoothstep(.44,.56, n1.r*.5+n2.a*.5 + br*.45), t2 = smoothstep(.53,.61, n2.r*.75+n1.a*.25 + br*.45), t3 = smoothstep(.62,.68, n1.a + br*.5);
        vec3 grass = mix(${G('#7DB546')}, ${G('#98C855')}, t1); grass = mix(grass, ${G('#C3DA68')}, t2*.7); grass = mix(grass, ${G('#69A843')}, t3*.6);
        vec2 tc = floor(q/1.9), tf = fract(q/1.9)-.5; float th = h21(tc), fwq = fwidth(q.x)+fwidth(q.y); float tuft = smoothstep(.17,.10, length((tf-(vec2(h21(tc+2.),h21(tc+5.))-.5)*.6)*vec2(1.,1.)))*(1.-smoothstep(.35,.9,fwq)); grass = mix(grass, grass*vec3(.72,.84,.66), tuft*step(.80,th)); vec3 flw = h21(tc+8.) < .4 ? ${G('#FFE27A')} : h21(tc+8.) < .7 ? ${G('#FFFFFF')} : ${G('#C68AE0')}; grass = mix(grass, flw, tuft*step(th,.16)*smoothstep(.5,.6,n1.r+br));
        // tarlalar: lavanta, ayçiçeği, portakal bahçesi, yeşil ekin, biçilmiş saman
        vec2 fc = rot2(q + 26.*(n3.ra-.5)*2.)/vec2(74., 52.); vec2 fi = floor(fc), ff = fract(fc); float fh = h21(fi);
        vec3 fcol = fh < .17 ? ${G('#9A73C9')} : fh < .36 ? ${G('#F6C53C')} : fh < .56 ? ${G('#7FBF4B')} : fh < .72 ? ${G('#E8D27A')} : fh < .86 ? ${G('#A8CE5A')} : ${G('#E89A54')};
        float rowsW = fwidth(ff.x)*17.; float rows = pulse(ff.x*17., rowsW, 1., 0., .46); fcol = mix(fcol, fcol*(fh < .36 ? vec3(.62,.66,.60) : vec3(.80,.86,.74)), rows*(1.-smoothstep(.5,1.6,rowsW))); fcol *= .97+.06*n0.g;
        vec2 fe = min(ff, 1.-ff)*vec2(74.,52.); float hedge = 1.-smoothstep(1.5, 2.1, min(fe.x, fe.y) + (n1.g-.5)*1.6); fcol = mix(fcol, ${G('#4E8A3C')}, hedge);
        vec3 col = mix(grass, fcol, vW.b*smoothstep(.44,.47, n2.r+.12*(n3.a-.5)+.06));
        // yamaç basamakları: tepeler yumuşak kat kat boyanır
        float ter = hgt/7. + (n3.r-.5)*2.4 + (n1.r-.5)*.35, tq = fract(ter); col *= 1. + (smoothstep(.0,.06,tq)*smoothstep(.34,.10,tq)*.16 - smoothstep(.86,.98,tq)*.13)*smoothstep(.03,.10,sl)*smoothstep(6.,14.,hgt);
        // orman örtüsü
        vec4 can = texture2D(uNoise, q/84.); float fo = smoothstep(.44,.50, vW.g + (n1.r-.5)*.6 + br); vec3 fcl = mix(${G('#3F7F3C')}, ${G('#5C9E44')}, smoothstep(.45,.52,can.b)); fcl = mix(fcl, ${G('#2F6B3C')}, smoothstep(.60,.64,n1.a+br)); col = mix(col, fcl, fo);
        // kaya: açık, iri, tabakalı
        float sw = abs(vNw.x)/(abs(vNw.x)+abs(vNw.z)+.001); vec2 cu = mix(vec2(q.x,hgt), vec2(q.y,hgt), smoothstep(.35,.65,sw)); float strat = fract(hgt/4.6 + (texture2D(uNoise, vec2((cu.x+cu.y*.4)/120., .3)).r-.5)*2.2 + (n1.r-.5)*.5); float crk = texture2D(uNoise, cu/vec2(26.,44.)).b;
        vec3 rk = mix(${G('#CDBFA8')}, ${G('#EFE4CC')}, smoothstep(.42,.50,strat)); rk = mix(rk, ${G('#A997A0')}, smoothstep(.93,1.,strat)*.8 + smoothstep(.70,.78,crk)*.35); rk = mix(rk, grass, smoothstep(.55,.60,n1.r+br)*(1.-smoothstep(.3,.42,sl)));
        float ro = smoothstep(.48,.55, vW.r + (n1.r-.5)*.8 + br*2.); col = mix(col, rk, ro);
        // kumsal
        float be = smoothstep(.44,.50, vW.a + (n1.r-.5)*.4 + br); vec3 sand = mix(${G('#F6E2AC')}, ${G('#FFEFC4')}, smoothstep(.46,.54,n1.r+br)); sand *= .97+.06*n0.g; col = mix(col, sand, be*(1.-ro*.9)); col = mix(col, ${G('#CDBB79')}, smoothstep(.36,.44,vW.a+(n1.r-.5)*.4+br)*(1.-be)*(1.-ro)*.45);
        float uw = smoothstep(.1,-1.2,hgt); vec3 bed = mix(${G('#F0DFA8')}, ${G('#D8CC9A')}, n1.r); col = mix(col, bed, uw);
        float wetb = smoothstep(1.75, 1.6, hgt + (n1.r-.5)*.9)*(1.-uw*.5); col *= mix(vec3(1.), vec3(.80,.74,.68), wetb); gRough = .95; gBump = vec2(0.);
        // şehir dokusu
        gGlow = vec3(0.); vec2 mu = vec2((q.x-(${MASK.x0.toFixed(1)}))/${(MASK.x1 - MASK.x0).toFixed(1)}, (q.y-(${MASK.z0.toFixed(1)}))/${(MASK.z1 - MASK.z0).toFixed(1)});
        if (mu.x > 0. && mu.x < 1. && mu.y > 0. && mu.y < 1.) {
          vec4 mk = texture2D(uMask, mu); float fwm = clamp(fwidth(mu.x)*${MASK.w.toFixed(1)}*.5, .16, .5);
          float gar = smoothstep(.02,.22, mk.g), pav = smoothstep(.55,.8, mk.g), road = smoothstep(.5-fwm, .5+fwm, mk.r);
          vec3 lawn = grass; vec3 pv = mix(${G('#EAD9BC')}, ${G('#F5E8CF')}, smoothstep(.46,.54,n1.r+br)); float jw = fwidth(q.x)+fwidth(q.y); pv *= 1. - .12*max(pulse(q.x, jw, 3.2, 0., .16), pulse(q.y, jw, 3.2, 0., .16)); pv = mix(pv, lawn, smoothstep(.58,.61,n1.a*.8+n0.r*.2)*(1.-smoothstep(.76,.86,mk.g))*.95);
          vec3 asp = ${G('#7C7A88')}*(.97+.06*n0.g);
          col = mix(col, lawn, gar*(1.-pav)); col = mix(col, pv, pav); col = mix(col, asp, road); col = mix(col, ${G('#FBF1DC')}, smoothstep(.5-fwm-.22,.5-fwm-.10,mk.r)*(1.-smoothstep(.5-fwm*1.2,.5,mk.r))*.75*max(pav,gar));
          gGlow = vec3(1.,.72,.38)*mk.b*mk.b*uNight*.9*(col*1.6+.05);
        }
        col *= 1. - uWet*.3; gRough = mix(gRough, gRough*.6, uWet); diffuseColor.rgb = col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gRough, .05, 1.); diffuseColor.rgb = clamp(diffuseColor.rgb, 0., 1.);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + mat3(viewMatrix)*vec3(-clamp(gBump.x,-4.,4.), 0., -clamp(gBump.y,-4.,4.)) + vec3(1e-5));')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;');
  };
  m.customProgramCacheKey = () => 'landTerrain'; return m;
}
