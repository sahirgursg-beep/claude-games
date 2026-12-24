// Yol şeritleri: arazinin üstüne serilen, çizgileri gölgelendiricide çizilen örgü. Oyunun araçları için orta hatlar da buradan çıkar.
import * as THREE from 'three';
import { U } from './kit.js';
import { L, G, GLSL_LINES } from './land-util.js';
import { heightAt } from './land-terrain.js';

// Türler: 0 cadde (kaldırımlı) · 1 bölünmüş sahil yolu · 2 kır yolu · 3 sahil gezinti yolu · 4 düz asfalt (kavşak)
export class RoadBuilder {
  constructor() { this.p = []; this.r = []; this.t = []; this.i = []; this.n = 0; }
  _v(x, y, z, u, s, h, ty, t0) { this.p.push(x, y, z); this.r.push(u, s, h, ty); this.t.push(t0); return this.n++; }
  // pts: [[x,z] | [x,z,y]...] ; y verilmezse araziye serilir. Dönen: [[x,y,z]...] orta hat
  ribbon(pts, { w = 9, type = 0, t0 = 0, y = null, lift = .22, step = 6, smooth = true, skirt = 1.2, keep = 2 } = {}) {
    const P = smooth ? sample(pts, step) : densify(pts, step), h = w / 2, line = []; let s = 0, prev = null;
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)], b = P[i], c = P[Math.min(P.length - 1, i + 1)]; let dx = c[0] - a[0], dz = c[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; if (i) s += Math.hypot(b[0] - a[0], b[1] - a[1]);
      const lx = b[0] + dz * h, lz = b[1] - dx * h, rx = b[0] - dz * h, rz = b[1] + dx * h; let yl, yr, yc;
      if (b.length > 2 && b[2] !== undefined) yl = yr = yc = b[2]; else if (y !== null) yl = yr = yc = y;
      else { yc = heightAt(b[0], b[1]) + lift; yl = heightAt(lx, lz) + lift; yr = heightAt(rx, rz) + lift; const m = Math.max(yc, (yl + yr) / 2), t = Math.max(-.06 * w, Math.min(.06 * w, (yl - yr) / 2)); yc = m; yl = Math.max(m + t, yl); yr = Math.max(m - t, yr); }
      const row = [this._v(lx, yl - skirt, lz, h + .01, s, h, type, t0), this._v(lx, yl, lz, h, s, h, type, t0), this._v(b[0], yc, b[1], 0, s, h, type, t0), this._v(rx, yr, rz, -h, s, h, type, t0), this._v(rx, yr - skirt, rz, -h - .01, s, h, type, t0)];
      if (prev) for (let k = 0; k < 4; k++) this.i.push(prev[k], prev[k + 1], row[k + 1], prev[k], row[k + 1], row[k]);
      prev = row; if (i % keep === 0 || i === P.length - 1) line.push([b[0], yc + .02, b[1]]);
    }
    return line;
  }
  quad(a, b, c, d, type, t0 = 0) { const v = [a, b, c, d].map((q) => this._v(q[0], q[1], q[2], q[0], q[2], 99, type, t0)); this.i.push(v[0], v[1], v[2], v[0], v[2], v[3]); }
  mesh() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('aRd', new THREE.Float32BufferAttribute(this.r, 4)); g.setAttribute('aT', new THREE.Float32BufferAttribute(this.t, 1)); g.setIndex(this.i); g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, roadMaterial()); m.receiveShadow = true; m.name = 'yollar'; return m;
  }
}
// Catmull-Rom ile yumuşat ve eşit adımla örnekle
export function sample(pts, step) {
  const out = [], n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(n - 1, i + 2)], L_ = Math.hypot(c[0] - b[0], c[1] - b[1]), k = Math.max(1, Math.round(L_ / step));
    for (let j = 0; j < k; j++) { const t = j / k, t2 = t * t, t3 = t2 * t, f = (q) => .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3), r = [f(0), f(1)]; if (b.length > 2) r.push(b[2] + (c[2] - b[2]) * t); out.push(r); }
  }
  out.push(pts[n - 1]); return out;
}
function densify(pts, step) { const o = []; for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], k = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let j = 0; j < k; j++) o.push(a.map((v, q) => v + (b[q] - v) * j / k)); } o.push(pts[pts.length - 1]); return o; }

let _m; function roadMaterial() {
  if (_m) return _m; const m = _m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -6 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uNight: U.uNight, uWet: U.uWet, uNoise: L.uNoise, uNoiseN: L.uNoiseN, uCity: L.uCity });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aRd; attribute float aT; uniform float uCity; varying vec4 vR; varying vec3 vP; varying float vT;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = aRd; vP = position; vT = clamp((uCity-aT)*3.,0.,1.); if (vT <= 0.) transformed = vec3(0.,-9000.,0.);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vR; varying vec3 vP; varying float vT; uniform float uNight, uWet; float gR; vec3 gE;\n' + GLSL_LINES)
      .replace('#include <color_fragment>', /* glsl */`
      float u = vR.x, s = vR.y, h = vR.z, au = abs(u); int ty = int(vR.w+.5); float wu = fwidth(u), ws = fwidth(s); vec4 n0 = texture2D(uNoise, vP.xz/6.3), n1 = texture2D(uNoise, rot2(vP.xz)/39.);
      vec3 asp = mix(${G('#686D70')}, ${G('#7D8182')}, n1.r)*(.92+.16*n0.g); vec3 WH = ${G('#F1EFE8')}; vec3 pv = mix(${G('#CFC8B8')}, ${G('#DED8CB')}, n1.r)*(.95+.1*n0.g); vec3 col = asp; float wl = 0.; gR = .9; gE = vec3(0.);
      float trk = smoothstep(.5,.75,texture2D(uNoise, vec2(s/80., u/2.3)).r); float pool = 0.;
      if (ty == 0) { float c = h-2.6; col *= 1.-.13*trk; wl = band(au,wu,c-.45,c-.3)*.8 + band(u,wu,-.09,.09)*pulse(s,ws,9.,0.,3.6); float pk = step(c, au); col = mix(col, WH, wl*.85); vec3 kp = pv*(1.-.12*pulse(s,ws,1.2,0.,.08)); col = mix(col, kp, clamp((au-c)/max(wu,.01)+.5,0.,1.)); col = mix(col, ${G('#EFEBDF')}, band(au,wu,c,c+.25)*.8); pool = pow(max(0.,cos(s*3.14159/28.)),6.)*smoothstep(h+3.,0.,au); }
      else if (ty == 1) { bool jn = abs(vP.x+70.) < 26.; col *= 1.-.15*trk; wl = band(au,wu,h-.75,h-.5)*(jn && u < 0. ? 0. : 1.) + band(au,wu,1.35,1.55)*(jn?0.:1.) + band(au,wu,4.85,5.02)*pulse(s,ws,9.,0.,3.4); col = mix(col, WH, clamp(wl,0.,1.)*.88);
        vec3 md = mix(${G('#7FA650')}, ${G('#93B35F')}, n1.a)*(.85+.3*n0.g); float mk = band(au,wu,0.,1.1)*(jn?0.:1.); col = mix(col, md, mk); col = mix(col, ${G('#EDE9DC')}, band(au,wu,.95,1.2)*(jn?0.:1.)); pool = pow(max(0.,cos((vP.x-18.)*3.14159/36.)),8.)*smoothstep(h+1.,1.,au); }
      else if (ty == 2) { col = mix(asp*1.18, ${G('#B9B6A6')}, .28); wl = band(u,wu,-.07,.07)*pulse(s,ws,9.,0.,3.)*.6 + band(au,wu,h-.4,h-.27)*.5; col = mix(col, WH, wl*.8); }
      else if (ty == 3) { float wv = sin(s*.62+sin(u*.9)*1.1)*.5+u*.95; float a = pulse(wv*1.,fwidth(wv),1.7,0.,.8); col = mix(${G('#E3DBC9')}, ${G('#BFC6C2')}, a*.75)*(.94+.12*n0.g); col = mix(col, ${G('#C9A98E')}, band(au,wu,h-1.3,h-.9)); col = mix(col, ${G('#F1ECDF')}, band(au,wu,h-.5,h+.1)); pool = pow(max(0.,cos(s*3.14159/24.)),6.); gR = .7; }
      else if (ty == 4) { col *= 1.-.1*smoothstep(.5,.75,texture2D(uNoise, vec2(vP.z/70., vP.x/2.3)).r); }
      col *= 1.-uWet*.3; gR = mix(gR, .4, uWet); gE = vec3(1.,.68,.36)*pool*uNight*(ty==3?.2:.4)*(col*1.6+.04); diffuseColor.rgb = col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gE;');
  };
  m.customProgramCacheKey = () => 'landRoad'; return m;
}
