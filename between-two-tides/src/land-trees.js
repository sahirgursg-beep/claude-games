// Ağaçlar: her taç birkaç yumuşak "küme"den oluşur. Küme, kameraya dönen ve normalini elipsoitten alan bir karedir:
// kenarı gürültüyle yapraklanır, üçgen görünmez, binlerce ağaç tek çizim çağrısına sığar.
import * as THREE from 'three';
import { U, rng, lerp } from './kit.js';
import { L, G, GLSL_LINES, noise2, sstep, rgb } from './land-util.js';
import { landMaterial } from './land-mat.js';
import { heightAt, slopeAt, PADS, coastZ, ISLETS } from './land-terrain.js';
import { townTime } from './land-city.js';
import { yardMap } from './yardmap.js';
import { QUAY_Y, PARCELS, YARD_Z0, YARD_Z1 } from './specs.js';

const TRUNK = rgb('#A98A72'), col = { pine: ['#3F8F47', '#57A64B', '#6DB650'], olive: ['#93B874', '#83AC68', '#A6C47C'], cyp: ['#2F7A48', '#3C8B4C', '#2A6C46'], leaf: ['#6FBF4A', '#8ACB4E', '#57AB47', '#A9D356'], bush: ['#69B24A', '#84C24F', '#A5CE58'], erg: ['#C455A8', '#D873BC', '#AE4AA6', '#E58CC4'], por: ['#5FAE46', '#74BB4A'], sari: ['#F3B53A', '#F08A32', '#F7CB4C'] };
for (const k in col) col[k] = col[k].map(rgb);
col.pineF = col.pine;
// Kırda ara ara erguvan, sarı ve portakal ağaçları renk verir
const spice = (k, R) => { if (k !== 'leaf' && k !== 'olive') return k; const r = R(); return r < .10 ? 'erg' : r < .16 ? 'sari' : k === 'olive' && r < .40 ? 'por' : k; };

// Bir ağacın kümelerini yaz: put(dx,dy,dz, rx, ry, renk, tür) tür 0 yaprak, 1 gövde
const SHAPES = {
  pine(put, R, c) { const h = 6.2 + R() * 2.4, lean = (R() - .5) * 1.4; put(lean * .5, h * .46, 0, .32, h * .5, TRUNK, 1); const n = 5; for (let i = 0; i < n; i++) { const a = i / n * 6.28 + R(), r = 1.7 + R() * .7; put(lean + Math.cos(a) * r, h + (R() - .5) * .7, Math.sin(a) * r, 2.0 + R() * .5, 1.05 + R() * .3, c, 0); } put(lean, h + .75, 0, 2.5, 1.25, c, 0); },
  pineF(put, R, c) { const h = 5.4; for (let i = 0; i < 3; i++) { const a = i * 2.1 + R(), r = 1.5; put(Math.cos(a) * r, h + (R() - .5) * 1.4, Math.sin(a) * r, 2.6 + R() * .8, 1.9 + R() * .5, c, 0); } }, // uzak çam: gövdesiz, üç küme
  olive(put, R, c) { put(0, 1.1, 0, .34, 1.2, TRUNK, 1); for (let i = 0; i < 3; i++) { const a = i * 2.1 + R(); put(Math.cos(a) * 1.15, 2.7 + R() * .6, Math.sin(a) * 1.15, 1.45 + R() * .4, 1.2 + R() * .3, c, 0); } put(0, 3.6, 0, 1.6, 1.25, c, 0); },
  cyp(put, R, c) { const h = 7.5 + R() * 4; put(0, h * .30, 0, 1.12, h * .30, c, 0); put(0, h * .55, 0, .98, h * .30, c, 0); put(0, h * .80, 0, .62, h * .24, c, 0); },
  leaf(put, R, c) { put(0, 1.6, 0, .3, 1.8, TRUNK, 1); for (let i = 0; i < 4; i++) { const a = i * 1.57 + R(); put(Math.cos(a) * 1.5, 4.2 + R() * 1.1, Math.sin(a) * 1.5, 1.9 + R() * .5, 1.7 + R() * .4, c, 0); } put(0, 5.9, 0, 2.1, 1.75, c, 0); },
  erg(put, R, c) { SHAPES.leaf(put, R, c); },
  sari(put, R, c) { SHAPES.leaf(put, R, c); },
  por(put, R, c) { put(0, 1.0, 0, .3, 1.1, TRUNK, 1); put(0, 3.1, 0, 2.0, 1.9, c, 0); put(.9, 2.5, .8, 1.3, 1.2, c, 0); },
  bush(put, R, c) { put(0, .7, 0, 1.3 + R() * .5, .95, c, 0); put(.9, .5, .5, .95, .7, c, 0); },
};

function treeCode(depth) { // köşe: kümeyi kameraya (ya da ışığa) çevir
  return /* glsl */`
    float g = smoothstep(aD.x, aD.x+.3, uCity) * (1.-smoothstep(aD.y, aD.y+.15, uCity)); vec3 cR = vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), cU = vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
    vec3 wc = aA.xyz; wc.y = aD.z + (wc.y-aD.z)*g; float rx = aA.w*g, ry = aB.x*g; float el = abs(cU.y); vec3 wp;
    if (aB.y > .5) { vec3 sd = normalize(vec3(cR.x,0.,cR.z)+1e-5); wp = wc + sd*position.x*rx*(1.-.35*position.y) + vec3(0.,1.,0.)*position.y*ry; }
    else { float hy = sqrt(ry*ry*el*el + rx*rx*(1.-el*el)); float sw = sin(uTime*1.3 + wc.x*.21 + wc.z*.17)*(.004+.022*uWind)*max(0.,wc.y-aD.z); wp = wc + cR*(position.x*rx + sw) + cU*position.y*hy; }
    ${depth ? '' : 'vQ = position.xy; vC = aC.rgb*aC.rgb; vTy = aB.y; vSd = aB.z; vH = clamp((wc.y+position.y*ry-aD.z)/max(1.,aB.w),0.,1.); vCU = cU; vCR = cR; vRat = rx/max(ry,.01);'}
    ${depth ? 'vQ = position.xy; vTy = aB.y; vSd = aB.z;' : ''}
    if (g < .01) wp = vec3(0.,-9000.,0.);`;
}
const PARS = 'attribute vec4 aA, aB, aC; attribute vec3 aD; uniform float uCity, uTime, uWind; varying vec2 vQ; varying float vTy, vSd;\n';
const LEAF = /* glsl */`float lr = length(vQ); vec4 lt = texture2D(uNoise, vQ*.16 + vec2(vSd, vSd*1.7)), lt2 = texture2D(uNoise, vQ*.34 + vec2(vSd*2.3, vSd)); if (vTy < .5 && lr > .90 + (lt.b-.42)*.26 + (lt2.r-.5)*.16) discard;`;

function treeMaterials() {
  const m = new THREE.MeshStandardMaterial({ roughness: .95 }), d = new THREE.MeshDepthMaterial(), un = { uCity: L.uCity, uWind: L.uWind, uTime: U.uTime, uNoise: L.uNoise, uNoiseN: L.uNoiseN, uWet: U.uWet };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, un);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + PARS + 'varying vec3 vC, vCU, vCR; varying float vH, vRat;').replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.,1.,0.);')
      .replace('#include <begin_vertex>', 'vec3 transformed = position;' + treeCode(false)).replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix*vec4(wp,1.); gl_Position = projectionMatrix*mvPosition;').replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(wp,1.);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ; varying float vTy, vSd, vH, vRat; varying vec3 vC, vCU, vCR; uniform float uWet;\n' + GLSL_LINES)
      .replace('#include <color_fragment>', LEAF + /* glsl */`
        vec3 col = vC; float dz = sqrt(max(0., 1.-min(1.,lr*lr))); if (vTy < .5) { float lf = lt2.b*.55+lt.b*.45, hh = vH*.6+.4*(vQ.y*.5+.5) - vQ.x*.10; float k1 = smoothstep(.40,.46,hh+(lf-.45)*.42), k2 = smoothstep(.72,.78,hh+(lf-.45)*.55); col = mix(col*vec3(.52,.60,.62), col, k1); col = mix(col, col*vec3(1.30,1.22,.92)+vec3(.03,.03,0.), k2*.8); } else col *= .8+.4*lt.r; diffuseColor.rgb = col*(1.-uWet*.2);`)
      .replace('#include <normal_fragment_begin>', /* glsl */`
        vec3 cF = cross(vCR, vCU); vec2 bn = (texture2D(uNoiseN, vQ*.34 + vec2(vSd*2.3, vSd)).zw*2. - 1.)*.35; vec3 nW = vTy < .5 ? vCR*(vQ.x-bn.x) + vCU*(vQ.y-bn.y) + cF*(dz+.15) : vCR*vQ.x + cF*sqrt(max(0.,1.-vQ.x*vQ.x)); nW.y = nW.y*(vTy < .5 ? clamp(vRat,.6,2.2) : 1.) + (vTy < .5 ? .25 : 0.); vec3 normal = normalize(mat3(viewMatrix)*nW); vec3 nonPerturbedNormal = normal;`);
  };
  m.customProgramCacheKey = () => 'landTree';
  d.onBeforeCompile = (s) => { Object.assign(s.uniforms, un); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + PARS).replace('#include <begin_vertex>', 'vec3 transformed = position;' + treeCode(true)).replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix*vec4(wp,1.); gl_Position = projectionMatrix*mvPosition;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ; varying float vTy, vSd;\n' + GLSL_LINES).replace('void main() {', 'void main() {\n' + LEAF); };
  d.customProgramCacheKey = () => 'landTreeD'; d.side = THREE.DoubleSide; m.shadowSide = THREE.DoubleSide; return [m, d];
}

// Liman sahasının boş yerlerindeki ağaç ve çalılar: üstüne inşa edilince ya da yol geçince kaybolur
export function createYardTrees(group) {
  const R = rng(3301), P = []; for (const p of PARCELS) for (let i = 0; i < 150; i++) { const x = lerp(p.x0 + 5, p.x1 - 5, R()), z = lerp(YARD_Z1 + 4, YARD_Z0 - 5, R()), c = noise2(x / 34 + 7, z / 34); if (c < -.05) continue; const k = R(); P.push({ x, z, p: p.id, k: k < .36 ? 'bush' : k < .60 ? 'leaf' : k < .68 ? 'erg' : k < .73 ? 'sari' : k < .84 ? 'por' : k < .94 ? 'pine' : 'cyp', s: .72 + R() * .42 }); }
  for (const p of PARCELS) for (let x = p.x0 + 8; x < p.x1 - 6; x += 11 + R() * 9) P.push({ x, z: -178 - R() * 2, p: p.id, k: R() < .6 ? 'bush' : 'leaf', s: .6 + R() * .3 });
  const A = [], B = [], C = [], D = []; for (const t of P) { const pal = col[t.k], c0 = pal[(R() * pal.length) | 0], s = t.s * 1.15, sy = s * (.9 + R() * .2), a = R() * 6.28, ca = Math.cos(a) * s, sa = Math.sin(a) * s, hh = (t.k === 'bush' ? 1.6 : t.k === 'por' ? 5 : 9) * sy; t.i = D.length / 3; SHAPES[t.k]((dx, dy, dz, rx, ry, c, ty) => { A.push(t.x + dx * ca + dz * sa, QUAY_Y + dy * sy, t.z - dx * sa + dz * ca, rx * s); B.push(ry * sy, ty, R() * 13, hh); for (let k = 0; k < 3; k++) C.push(Math.min(1, Math.sqrt(c[k]))); C.push(1); D.push(999, 9999, QUAY_Y); }, R, c0); t.n = D.length / 3 - t.i; t.on = false; }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(B), 4)); g.setAttribute('aC', new THREE.InstancedBufferAttribute(new Float32Array(C), 4)); const d = new THREE.InstancedBufferAttribute(new Float32Array(D), 3); g.setAttribute('aD', d); g.instanceCount = D.length / 3;
  const [mat, dep] = treeMaterials(), m = new THREE.Mesh(g, mat); m.customDepthMaterial = dep; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.name = 'saha-agac'; group.add(m);
  return { refresh(parcels, onGone) { let ch = false; for (const t of P) { const on = !!parcels[t.p] && yardMap.at(t.x, t.z) < .10 && yardMap.at(t.x + 2.4, t.z) < .14 && yardMap.at(t.x - 2.4, t.z) < .14 && yardMap.at(t.x, t.z - 2.4) < .14 && yardMap.at(t.x, t.z + 2.4) < .14; if (on === t.on) continue; t.on = on; ch = true; for (let i = t.i; i < t.i + t.n; i++) d.array[i * 3] = on ? 0 : 999; if (!on) onGone?.(t); } if (ch) d.needsUpdate = true; } };
}
export function createTrees(ctx) {
  const { group, trees, rocks, lights } = ctx, R = rng(9917), busy = (x, z, r) => PADS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + r);
  // ---- kırsal: zeytinlikler, selviler, çam kümeleri ----
  const add = (k, x, z, s, t1 = 99) => trees.push({ k, x, z, s, t0: 0, t1 });
  const inCity = (x, z) => x > -556 && x < 866 && z > -818 && z < -262, gone = (x, z) => (inCity(x, z) ? Math.max(.1, townTime(x, z) - .35) : 99);
  for (let i = 0; i < 46; i++) { // zeytinlik: gevşek ızgara
    const cx = lerp(-540, 1500, R()), cz = lerp(-300, -760, R()), a = R() * 1.5, n = 4 + (R() * 4 | 0), q = 3 + (R() * 3 | 0); if (slopeAt(cx, cz) > .4) continue;
    for (let u = 0; u < n; u++) for (let v = 0; v < q; v++) { if (R() < .14) continue; const dx = (u - n / 2) * 9 + R() * 2, dz = (v - q / 2) * 9 + R() * 2, x = cx + dx * Math.cos(a) - dz * Math.sin(a), z = cz + dx * Math.sin(a) + dz * Math.cos(a), t1 = gone(x, z); if (z > -270 || t1 < .5 || busy(x, z, 5) || heightAt(x, z) < 4) continue; add('olive', x, z, .85 + R() * .35, t1); }
  }
  const scatter = (n, x0, x1, z0, z1, f) => { for (let i = 0; i < n; i++) { const x = lerp(x0, x1, R()), z = lerp(z0, z1, R()); f(x, z); } };
  const wood = (x, z, h) => noise2(x / 240 + 2, z / 240) + .5 * noise2(x / 95, z / 95 + 8) + sstep(60, 170, h) * .35; // arazi dokusundaki ormanla aynı
  const corridor = (x, z) => x > -1500 && x < 1705 && z < -190 && z > -266;
  scatter(26000, -1500, 1700, -1700, -262, (x, z) => { const h = heightAt(x, z); if (h < 4) return; const w = wood(x, z, h), far = sstep(-700, -1500, z); if (w < .16 + R() * .26 || R() < far * .25 || slopeAt(x, z) > .85) return; const q = z < -760 || Math.abs(x) > 1000; add(q ? 'pineF' : R() < .84 ? 'pine' : R() < .6 ? 'leaf' : 'cyp', x, z, 1 + R() * .5 + far * .6, gone(x, z)); });
  scatter(2600, -1500, 1700, -1100, 100, (x, z) => { const h = heightAt(x, z); if (h < 5 || corridor(x, z) || slopeAt(x, z) > .7 || Math.abs(x + 640) < 24) return; const c = noise2(x / 60, z / 60); if (c < .05) return; const k = R(); add(k < .25 ? 'pine' : k < .4 ? 'cyp' : k < .6 ? 'olive' : 'bush', x, z, .8 + R() * .5, gone(x, z)); });
  scatter(5200, -1500, -480, 370, 1700, (x, z) => { const h = heightAt(x, z); if (h < 6 || Math.abs(x + 640) < 20 && z < 640 || slopeAt(x, z) > .8) return; if (wood(x, z, h) < .08 + R() * .3) return; const k = R(); add(z > 760 ? 'pineF' : k < .75 ? 'pine' : k < .84 ? 'cyp' : 'bush', x, z, .95 + R() * .55); });
  for (let i = 0; i < 130; i++) { const x = lerp(-545, -575 + 1200, R()); const z = -264 - R() * 3; if (Math.abs(x + 70) < 45) continue; add('cyp', x, z, .6 + R() * .3, 2.6 + R() * 2); } // sahil yolu boyunca selviler
  for (let x = 124; x < 1680; x += 6 + R() * 9) { if (heightAt(x, -228) < 6) add(R() < .5 ? 'bush' : R() < .6 ? 'olive' : 'pine', x, -221 - R() * 17, .6 + R() * .35); }  // ray ile yol arası

  for (const [ix, iz, ir] of ISLETS) for (let i = 0; i < ir * 1.1; i++) { const a = R() * 6.28, r = Math.sqrt(R()) * ir * .8, x = ix + Math.cos(a) * r, z = iz + Math.sin(a) * r; if (heightAt(x, z) < 3.4) continue; const k = R(); add(k < .45 ? 'pine' : k < .7 ? 'bush' : k < .85 ? 'leaf' : 'cyp', x, z, .8 + R() * .4); }
  // ---- örnek dizileri: yakın olanlar gölge atar ----
  for (let i = trees.length - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0, t = trees[i]; trees[i] = trees[j]; trees[j] = t; } // karışık sıra: seyreltince eşit azalır
  const near = [], far = []; for (const t of trees) (t.z > -560 && Math.abs(t.x) < 640 && t.z < 0 ? near : far).push(t); const [mat, dep] = treeMaterials(); let total = 0;
  for (const [list, cast] of [[near, true], [far, false]]) {
    list.sort((a, b) => a.t0 - b.t0); const cap = list.length * 7, A = new Float32Array(cap * 4), B = new Float32Array(cap * 4), C = new Uint8Array(cap * 4), D = new Float32Array(cap * 3); let n = 0; const ends = [];
    for (const t of list) { t.k = spice(t.k, R); t.s *= 1.22;
      const y = heightAt(t.x, t.z) - .15, pal = col[t.k], c0 = pal[(R() * pal.length) | 0], v = .88 + R() * .24, sy = t.s * (.9 + R() * .2), a = R() * 6.28, ca = Math.cos(a) * t.s, sa = Math.sin(a) * t.s, hh = (t.k === 'olive' ? 4.4 : t.k === 'bush' ? 1.6 : 9) * sy;
      SHAPES[t.k]((dx, dy, dz, rx, ry, c, ty) => { const q = n * 4; A[q] = t.x + dx * ca + dz * sa; A[q + 1] = y + dy * sy; A[q + 2] = t.z - dx * sa + dz * ca; A[q + 3] = rx * t.s; B[q] = ry * sy; B[q + 1] = ty; B[q + 2] = R() * 13; B[q + 3] = hh; for (let k = 0; k < 3; k++) C[q + k] = Math.min(255, Math.sqrt(c[k] * (ty ? 1 : v)) * 255); D[n * 3] = t.t0; D[n * 3 + 1] = t.t1; D[n * 3 + 2] = y; n++; }, R, c0);
      ends.push(t.t0, n);
    }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aA', new THREE.InstancedBufferAttribute(A.slice(0, n * 4), 4)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(B.slice(0, n * 4), 4)); g.setAttribute('aC', new THREE.InstancedBufferAttribute(C.slice(0, n * 4), 4, true)); g.setAttribute('aD', new THREE.InstancedBufferAttribute(D.slice(0, n * 3), 3)); g.instanceCount = n;
    const m = new THREE.Mesh(g, mat); m.customDepthMaterial = dep; m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; m.name = cast ? 'agac-yakin' : 'agac-uzak'; m.userData.ends = ends; group.add(m); total += list.length;
  }
  palms(ctx); rocksMesh(ctx, R);
  const ms = group.children.filter((o) => o.name.startsWith('agac')); let dens = 1, lvl = 1; return { total, setDensity(d) { dens = d; this.setLevel(lvl); }, setLevel(l) { lvl = l; for (const m of ms) { const e = m.userData.ends; let n = 0; for (let i = 0; i < e.length; i += 2) if (e[i] <= l) n = e[i + 1]; else break; m.geometry.instanceCount = m.castShadow ? n : Math.round(n * dens); } } };
}

// ---- Palmiyeler: gerçek kıvrık yapraklar, dişleri gölgelendirici keser ----
function palms({ group, palmsAt }) {
  if (!palmsAt.length) return; const P = [], N = [], F = [], I = [], C = []; let n = 0; const R = rng(5), v = (x, y, z, nx, ny, nz, u, w, k) => { P.push(x, y, z); N.push(nx, ny, nz); F.push(u, w, k); return n++; };
  const H = 7.4; for (let i = 0; i <= 3; i++) { const t = i / 3, r = lerp(.34, .2, t), bx = .7 * t * t; for (let k = 0; k <= 5; k++) { const a = k / 5 * 6.283; v(bx + Math.cos(a) * r, t * H, Math.sin(a) * r, Math.cos(a), 0, Math.sin(a), k, t * H, 0); } if (i) for (let k = 0; k < 5; k++) { const a = (i - 1) * 6 + k, b = i * 6 + k; I.push(a, b, b + 1, a, b + 1, a + 1); } }
  for (let i = 0; i < 11; i++) { const a = i / 11 * 6.283 + R() * .3, up = i % 3 === 0 ? .95 : i % 3 === 1 ? .5 : .12, Lf = 3.4 + R() * .6, ca = Math.cos(a), sa = Math.sin(a), S = 4; let b0 = n; for (let q = 0; q <= S; q++) { const t = q / S, d = Lf * t * (1 - .12 * up), y = H + .1 + up * 2.2 * t - (1.5 + up) * 1.35 * t * t, w = .72 * Math.sin(Math.min(1, t * 1.5 + .12) * 1.57) * (1 - t * t * .72); for (const s of [-1, 0, 1]) v(.7 + ca * d - sa * w * s, y - Math.abs(s) * w * .35, sa * d + ca * w * s, -sa * s * .5 + ca * .2, .85, ca * s * .5 + sa * .2, s, t * Lf, 1); } for (let q = 0; q < S; q++) for (let k = 0; k < 2; k++) { const p = b0 + q * 3 + k; I.push(p, p + 1, p + 4, p, p + 4, p + 3); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aF', new THREE.Float32BufferAttribute(F, 3)); g.setIndex(I);
  const mk = (m, dep) => { m.side = THREE.DoubleSide; m.onBeforeCompile = (s) => { Object.assign(s.uniforms, { uCity: L.uCity, uNoise: L.uNoise, uNoiseN: L.uNoiseN, uTime: U.uTime }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aF; attribute vec3 aGrow; uniform float uCity, uTime; varying vec3 vF;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvF = aF; { float g = smoothstep(aGrow.x,aGrow.x+.3,uCity); transformed *= g; if (aF.z > .5) transformed.y += sin(uTime*1.7+instanceMatrix[3][0]+position.x*2.)*.05*aF.y; if (g < .01) transformed = vec3(0.,-9000.,0.); }');
      const cut = 'if (vF.z > .5) { float e = abs(vF.x); float lf = abs(fract(vF.y*3.6 - e*.9)-.5)*2.; float w = fwidth(vF.y)*3.6; if (e > .10 && lf > .74 && w < .6) discard; }'; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vF;\n' + (dep ? '' : GLSL_LINES)); if (dep) s.fragmentShader = s.fragmentShader.replace('void main() {', 'void main() {\n' + cut); else s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', cut + ` vec3 c = vF.z > .5 ? mix(${G('#4FA044')}, ${G('#A6D257')}, clamp(vF.y*.22+.2*(1.-abs(vF.x)),0.,1.)) : ${G('#C39B74')}*(.75+.35*pulse(vF.y,fwidth(vF.y),.42,0.,.3)); diffuseColor.rgb = c;`); }; m.customProgramCacheKey = () => 'landPalm' + dep; return m; };
  palmsAt.sort((a, b) => a.t0 - b.t0); const m = new THREE.InstancedMesh(g, mk(new THREE.MeshStandardMaterial({ roughness: .8 }), 0), palmsAt.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), gr = new Float32Array(palmsAt.length * 3);
  palmsAt.forEach((p, i) => { const s = .85 + R() * .35; m.setMatrixAt(i, M.compose(new THREE.Vector3(p.x, p.y ?? heightAt(p.x, p.z) - .2, p.z), Q.setFromAxisAngle(UP, R() * 6.28), new THREE.Vector3(s, s * (.9 + R() * .25), s))); gr[i * 3] = p.t0; });
  g.setAttribute('aGrow', new THREE.InstancedBufferAttribute(gr, 3)); m.customDepthMaterial = mk(new THREE.MeshDepthMaterial(), 1); m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); m.name = 'palmiye'; group.add(m);
}

// ---- Kayalar: yumuşak normalli, gürültüyle biçimlenmiş; dalgakıran, burun dipleri, koy kenarları ----
function rocksMesh({ group, rocks }, R) {
  for (let i = 0; i < 1500 && rocks.length < 470; i++) { const h = R() < .5, x = h ? lerp(-930, -585, R()) : lerp(900, 1560, R()), z = coastZ(x) + (R() - .35) * 16, y = heightAt(x, z); if (y < -3 || y > 5) continue; rocks.push({ x, z, y: y - .2, s: 1.1 + R() * R() * 3.4 }); }
  for (let i = 0; i < 900 && rocks.length < 540; i++) { const a = R() * 6.28, x = -650 + Math.cos(a) * (118 + R() * 14), z = 505 + Math.sin(a) * (118 + R() * 14), y = heightAt(x, z); if (y < -3 || y > 5) continue; rocks.push({ x, z, y: y - .2, s: 1.2 + R() * R() * 3 }); }
  for (const [cx, n] of [[-300, 9], [-196, 7], [-150, 5], [170, 8], [262, 8], [330, 6], [420, 9], [560, 8], [720, 9]]) for (let i = 0; i < n; i++) { const x = cx + (R() - .5) * 26, z = coastZ(x) + 2 + R() * 15, y = heightAt(x, z); rocks.push({ x, z, y: y - .1, s: .6 + R() * R() * 2.6 }); }
  const ico = new THREE.IcosahedronGeometry(1, 1), p = ico.attributes.position, n = p.count, map = new Map(), pos = [], idx = []; // köşeleri birleştir ki normaller yumuşak olsun
  for (let i = 0; i < n; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join(); let j = map.get(k); if (j === undefined) { j = pos.length / 3; map.set(k, j); const x = p.getX(i), y = p.getY(i), z = p.getZ(i), d = .82 + .32 * noise2(x * 1.3 + 4, y * 1.3 + z * 1.7) + .16 * noise2(x * 3.1, z * 3.1 + y * 2); pos.push(x * d * 1.15, y * d * .72, z * d); } idx.push(j); }
  const g = new THREE.BufferGeometry(), c = pos.length / 3; g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); const cl = new Uint8Array(c * 4), fc = new Float32Array(c * 4), w = rgb('#C8C3B2').map((v) => Math.sqrt(v) * 255); for (let i = 0; i < c; i++) { cl.set([...w, 255], i * 4); fc[i * 4 + 2] = 14; }
  g.setAttribute('color', new THREE.BufferAttribute(cl, 4, true)); g.setAttribute('aFac', new THREE.BufferAttribute(fc, 4));
  const m = new THREE.InstancedMesh(g, landMaterial('static'), rocks.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), C = new THREE.Color(); rocks.forEach((r, i) => { m.setMatrixAt(i, M.compose(new THREE.Vector3(r.x, r.y, r.z), Q.setFromEuler(E.set(R() * .6, R() * 6.28, R() * .6)), new THREE.Vector3(r.s, r.s * (.7 + R() * .5), r.s * (.75 + R() * .4)))); m.setColorAt(i, C.setScalar(.82 + R() * .28)); });
  m.castShadow = false; m.receiveShadow = true; m.computeBoundingSphere(); m.name = 'kayalar'; group.add(m);
}
