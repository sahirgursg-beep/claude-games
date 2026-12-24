// Ortak model kiti: her model tek geometriye birleşir ve tek malzemeyle çizilir (bir model = bir çizim çağrısı).
// Köşe başına renk + (pürüz, metal, gece ışıması, boya maskesi) taşınır.
import * as THREE from 'three';

// Bütün kit malzemelerinin paylaştığı canlı değerler. Ortam modülü her karede yazar.
export const U = {
  uTime: { value: 0 },
  uNight: { value: 0 },   // 0 gündüz .. 1 gece: pencereler, lambalar yanar
  uWet: { value: 0 },     // 0 kuru .. 1 ıslak: yağmurda yüzeyler koyulaşır ve parlar
};

const NOISE = /* glsl */`
float kHash(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float kNoise(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(kHash(i),kHash(i+vec3(1,0,0)),f.x),mix(kHash(i+vec3(0,1,0)),kHash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(kHash(i+vec3(0,0,1)),kHash(i+vec3(1,0,1)),f.x),mix(kHash(i+vec3(0,1,1)),kHash(i+vec3(1,1,1)),f.x),f.y),f.z); }
`;

// Kit malzemesi. wear: yüzeydeki doğal kir ve boya oynaması (0 kapalı).
export function kitMaterial({ wear = 1, side = THREE.FrontSide, transparent = false, opacity = 1, flat = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, side, transparent, opacity, flatShading: flat });
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = U.uNight; s.uniforms.uWet = U.uWet; s.uniforms.uTime = U.uTime;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMat; varying vec4 vMat; varying vec3 vKPos;')
      .replace('#include <color_vertex>', `
        vColor = vec4(1.0); vColor.rgb = color.rgb;
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb = mix(color.rgb, color.rgb * instanceColor.rgb, aMat.w);
        #endif
        vMat = aMat; vKPos = position;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vMat; varying vec3 vKPos; uniform float uNight; uniform float uWet; uniform float uTime;\n${NOISE}`)
      .replace('#include <color_fragment>', `
        diffuseColor.rgb *= vColor.rgb;
        ${wear > 0 ? `float kn = kNoise(vKPos*.35)*.6 + kNoise(vKPos*1.9)*.4;
        float streak = kNoise(vec3(vKPos.x*2.2, vKPos.y*.16, vKPos.z*2.2));
        diffuseColor.rgb *= 1. + (${wear.toFixed(2)})*((kn-.5)*.16 - smoothstep(.62,.95,streak)*.10);` : ''}
        diffuseColor.rgb *= 1. - uWet*.28*(1.-vMat.y);
        { float win = step(.01,vMat.z)*step(vMat.z,2.5); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.018,.04,.048), win*(1.-smoothstep(.12,.75,uNight))); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(vMat.x, vMat.x*.45, uWet);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMat.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * vMat.z * smoothstep(.12,.75,uNight);');
  };
  m.customProgramCacheKey = () => 'kit' + wear + (flat ? 'f' : '');
  return m;
}
let _std; export const stdMat = () => (_std ??= kitMaterial());

const _c = new THREE.Color(), _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _n = new THREE.Vector3();

// Geometri kurucu. Örnek:
//   const b = new Builder(); b.paint('#F0781E', {r:.45}); b.box(4,2,1, 0,1,0); const geo = b.build();
export class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.a = []; this.col = [1, 1, 1]; this.mat = [.7, 0, 0, 0]; this.stack = [new THREE.Matrix4()]; }
  // Renk ve yüzey. r pürüz, m metal, e gece ışıması (lamba 3..8, pencere .6..1.6), k boya maskesi (1: instanceColor ile çarpılır)
  paint(hex, { r = .62, m = 0, e = 0, k = 0 } = {}) { _c.set(hex); this.col = [_c.r, _c.g, _c.b]; this.mat = [r, m, e, k]; return this; }
  // Dönüşüm yığını
  push(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
    const t = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));
    this.stack.push(this.top().clone().multiply(t)); return this;
  }
  pop() { this.stack.pop(); return this; }
  top() { return this.stack[this.stack.length - 1]; }
  tri(a, b, c, na, nb, nc) {
    const M = this.top(); const flip = M.determinant() < 0;
    const P = [a, b, c].map((q) => new THREE.Vector3(q[0], q[1], q[2]).applyMatrix4(M));
    let N;
    if (na) { const nm = new THREE.Matrix3().getNormalMatrix(M); N = [na, nb, nc].map((q) => new THREE.Vector3(q[0], q[1], q[2]).applyMatrix3(nm).normalize()); }
    else { const f = P[1].clone().sub(P[0]).cross(P[2].clone().sub(P[0])).normalize(); if (flip) f.negate(); N = [f, f, f]; }
    const o = flip ? [0, 2, 1] : [0, 1, 2];
    for (const i of o) { this.p.push(P[i].x, P[i].y, P[i].z); this.n.push(N[i].x, N[i].y, N[i].z); this.c.push(...this.col); this.a.push(...this.mat); }
    return this;
  }
  // Köşeler dışarıdan bakınca saat yönünün tersine
  quad(a, b, c, d) { return this.tri(a, b, c).tri(a, c, d); }
  // Herhangi bir THREE geometrisini ekle (kopyalanır)
  geo(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
    const G = g.index ? g.toNonIndexed() : g; const pos = G.attributes.position, nor = G.attributes.normal;
    this.push(x, y, z, rx, ry, rz, s); const M = this.top(), nm = new THREE.Matrix3().getNormalMatrix(M), flip = M.determinant() < 0;
    for (let i = 0; i < pos.count; i += 3) for (const j of flip ? [0, 2, 1] : [0, 1, 2]) {
      _v.fromBufferAttribute(pos, i + j).applyMatrix4(M); _n.fromBufferAttribute(nor, i + j).applyMatrix3(nm).normalize();
      this.p.push(_v.x, _v.y, _v.z); this.n.push(_n.x, _n.y, _n.z); this.c.push(...this.col); this.a.push(...this.mat);
    }
    this.pop(); return this;
  }
  // Kutu: (w,h,d) ölçü, (x,y,z) MERKEZ. bevel > 0 → pahlı kenar (ışığı yakalar, maket hissi verir; büyük parçalarda kullan)
  box(w, h, d, x = 0, y = 0, z = 0, bevel = 0, ry = 0, rz = 0, rx = 0) {
    const X = w / 2, Y = h / 2, Z = d / 2, b = Math.min(bevel, X * .9, Y * .9, Z * .9);
    this.push(x, y, z, rx, ry, rz);
    if (b <= 0) {
      this.quad([-X, -Y, Z], [X, -Y, Z], [X, Y, Z], [-X, Y, Z]); this.quad([X, -Y, -Z], [-X, -Y, -Z], [-X, Y, -Z], [X, Y, -Z]);
      this.quad([X, -Y, Z], [X, -Y, -Z], [X, Y, -Z], [X, Y, Z]); this.quad([-X, -Y, -Z], [-X, -Y, Z], [-X, Y, Z], [-X, Y, -Z]);
      this.quad([-X, Y, Z], [X, Y, Z], [X, Y, -Z], [-X, Y, -Z]); this.quad([-X, -Y, -Z], [X, -Y, -Z], [X, -Y, Z], [-X, -Y, Z]);
    } else {
      const x0 = X - b, y0 = Y - b, z0 = Z - b;
      this.quad([-x0, -y0, Z], [x0, -y0, Z], [x0, y0, Z], [-x0, y0, Z]); this.quad([x0, -y0, -Z], [-x0, -y0, -Z], [-x0, y0, -Z], [x0, y0, -Z]);
      this.quad([X, -y0, z0], [X, -y0, -z0], [X, y0, -z0], [X, y0, z0]); this.quad([-X, -y0, -z0], [-X, -y0, z0], [-X, y0, z0], [-X, y0, -z0]);
      this.quad([-x0, Y, z0], [x0, Y, z0], [x0, Y, -z0], [-x0, Y, -z0]); this.quad([-x0, -Y, -z0], [x0, -Y, -z0], [x0, -Y, z0], [-x0, -Y, z0]);
      for (const sx of [1, -1]) for (const sz of [1, -1]) { // dikey pahlar
        const A = [sx * x0, -y0, sz * Z], B = [sx * X, -y0, sz * z0], C = [sx * X, y0, sz * z0], D = [sx * x0, y0, sz * Z];
        sx * sz > 0 ? this.quad(A, B, C, D) : this.quad(B, A, D, C);
      }
      for (const sy of [1, -1]) {
        for (const sz of [1, -1]) { const A = [-x0, sy * y0, sz * Z], B = [x0, sy * y0, sz * Z], C = [x0, sy * Y, sz * z0], D = [-x0, sy * Y, sz * z0]; sy * sz > 0 ? this.quad(A, B, C, D) : this.quad(B, A, D, C); }
        for (const sx of [1, -1]) { const A = [sx * X, sy * y0, z0], B = [sx * X, sy * y0, -z0], C = [sx * x0, sy * Y, -z0], D = [sx * x0, sy * Y, z0]; sx * sy > 0 ? this.quad(A, B, C, D) : this.quad(B, A, D, C); }
        for (const sx of [1, -1]) for (const sz of [1, -1]) { const A = [sx * x0, sy * y0, sz * Z], B = [sx * X, sy * y0, sz * z0], C = [sx * x0, sy * Y, sz * z0]; sx * sy * sz > 0 ? this.tri(A, B, C) : this.tri(B, A, C); }
      }
    }
    this.pop(); return this;
  }
  // Tabanı y'de duran kutu (y = alt yüz)
  slab(w, h, d, x = 0, y = 0, z = 0, bevel = 0, ry = 0) { return this.box(w, h, d, x, y + h / 2, z, bevel, ry); }
  // Silindir / koni: tabanı y'de, dikey
  cyl(r0, r1, h, x = 0, y = 0, z = 0, seg = 12, cap = true, rx = 0, rz = 0) {
    this.push(x, y, z, rx, 0, rz); const sl = (r0 - r1) / h;
    for (let i = 0; i < seg; i++) {
      const a = i / seg * 6.283185, b = (i + 1) / seg * 6.283185, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
      const A = [ca * r0, 0, sa * r0], B = [cb * r0, 0, sb * r0], C = [cb * r1, h, sb * r1], D = [ca * r1, h, sa * r1], na = [ca, sl, sa], nb = [cb, sl, sb];
      if (r0 > 0) this.tri(B, A, C, nb, na, nb); if (r1 > 0) this.tri(A, D, C, na, na, nb);
      if (cap) { if (r1 > 0) this.tri([0, h, 0], C, D); if (r0 > 0) this.tri([0, 0, 0], A, B); }
    }
    this.pop(); return this;
  }
  // İki nokta arası çubuk: t kalınlık (kare kesit) ya da round=true ile yuvarlak
  beam(a, b, t = .3, round = false, t2 = t) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length(); if (L < 1e-4) return this; d.normalize();
    const up = Math.abs(d.y) > .999 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const s = new THREE.Vector3().crossVectors(up, d).normalize(), u = new THREE.Vector3().crossVectors(d, s);
    const M = new THREE.Matrix4().makeBasis(s, d, u.clone()); if (M.determinant() < 0) M.makeBasis(s.negate(), d, u);
    M.setPosition(a[0], a[1], a[2]); this.stack.push(this.top().clone().multiply(M));
    if (round) this.cyl(t / 2, t2 / 2, L, 0, 0, 0, 6, false); else this.box(t, L, t2, 0, L / 2, 0);
    this.stack.pop(); return this;
  }
  // Kafes kiriş: a→b ekseni, h yükseklik, w genişlik, n göz sayısı (vinç bumu, köprü)
  truss(a, b, h, w, n, t = .35, up = [0, 1, 0]) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length(); d.normalize();
    const U_ = new THREE.Vector3(...up), S = new THREE.Vector3().crossVectors(d, U_).normalize(); U_.crossVectors(S, d).normalize();
    const P = (i, sy, sz) => { const q = A.clone().addScaledVector(d, L * i / n).addScaledVector(U_, sy * h / 2).addScaledVector(S, sz * w / 2); return [q.x, q.y, q.z]; };
    for (const sy of [1, -1]) for (const sz of [1, -1]) this.beam(P(0, sy, sz), P(n, sy, sz), t);
    for (let i = 0; i <= n; i++) { for (const sz of [1, -1]) this.beam(P(i, 1, sz), P(i, -1, sz), t * .7); for (const sy of [1, -1]) this.beam(P(i, sy, 1), P(i, sy, -1), t * .6); }
    for (let i = 0; i < n; i++) { for (const sz of [1, -1]) this.beam(P(i, i % 2 ? 1 : -1, sz), P(i + 1, i % 2 ? -1 : 1, sz), t * .6); this.beam(P(i, 1, i % 2 ? 1 : -1), P(i + 1, 1, i % 2 ? -1 : 1), t * .5); }
    return this;
  }
  // Korkuluk: nokta dizisi boyunca (parmaklık)
  rail(pts, h = 1.1, t = .09, step = 2) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(1, Math.round(L / step));
      this.beam([a[0], a[1] + h, a[2]], [b[0], b[1] + h, b[2]], t); this.beam([a[0], a[1] + h * .5, a[2]], [b[0], b[1] + h * .5, b[2]], t * .8);
      for (let k = 0; k <= n; k++) { const f = k / n, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f, z = a[2] + (b[2] - a[2]) * f; this.beam([x, y, z], [x, y + h, z], t); }
    }
    return this;
  }
  // Kesitlerden gövde (gemi teknesi vb.): sections[i] = [[x,y,z],...] aynı sayıda nokta; yumuşak normal
  loft(sections, { closed = false, smooth = true, flip = false } = {}) {
    const R = sections.length, C = sections[0].length, idx = []; const pos = [];
    for (const s of sections) for (const q of s) pos.push(q[0], q[1], q[2]);
    for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - (closed ? 0 : 1); j++) { const a = i * C + j, b = i * C + (j + 1) % C, c = (i + 1) * C + (j + 1) % C, d = (i + 1) * C + j; flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    if (smooth) { g.computeVertexNormals(); return this.geo(g); } const u = g.toNonIndexed(); u.computeVertexNormals(); return this.geo(u);
  }
  // Pencere şeridi: bir cepheye n sütun m satır cam (gece rastgele yanar). Cephe merkezi (x,y,z), normal ry ile döner (+z varsayılan)
  windows(W, H, n, m, x, y, z, ry = 0, { hex = '#1E3238', lit = '#FFD79A', ratio = .55, w = .62, h = .58, seed = 1, depth = .06 } = {}) {
    this.push(x, y, z, 0, ry, 0); let s = seed * 9301 + 49297; const R = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    const cw = W / n, ch = H / m;
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const on = R() < ratio; this.paint(on ? '#3E5358' : hex, { r: .12, m: .3, e: 0 }); this.box(cw * w, ch * h, depth, -W / 2 + cw * (i + .5), -H / 2 + ch * (j + .5), 0); if (on) { this.paint(lit, { r: .3, e: .9 + R() * .8 }); this.box(cw * w * .92, ch * h * .92, depth * .5, -W / 2 + cw * (i + .5), -H / 2 + ch * (j + .5), depth * .3); } }
    this.pop(); return this;
  }
  // Başka bir kurucuyu ekle
  add(b) { for (const k of ['p', 'n', 'c', 'a']) { const src = b[k], dst = this[k]; for (let i = 0; i < src.length; i++) dst.push(src[i]); } return this; }
  get tris() { return this.p.length / 9; }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.a, 4));
    g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
  mesh(cast = true, receive = true) { const m = new THREE.Mesh(this.build(), stdMat()); m.castShadow = cast; m.receiveShadow = receive; return m; }
}

// Yazı/amblem kaplaması: saydam zeminli düzlem (+z'ye bakar). draw(ctx,w,h) ile özel çizim de verilebilir.
export function decal(w, h, { text = '', color = '#fff', font = '800 86px "Archivo","Arial Narrow",Arial,sans-serif', px = 512, draw = null, stretch = '100%' } = {}) {
  const cv = document.createElement('canvas'); cv.width = px; cv.height = Math.max(8, Math.round(px * h / w)); const x = cv.getContext('2d');
  if (draw) draw(x, cv.width, cv.height);
  else { x.fillStyle = color; x.font = font.replace(/(\d+)px/, Math.round(cv.height * .8) + 'px'); try { x.fontStretch = stretch; } catch {} x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, cv.width / 2, cv.height * .54, cv.width * .97); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: .55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false }));
  return m;
}

export const rng = (seed) => { let s = seed >>> 0 || 1; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
