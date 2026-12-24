// Liman platformu: parsel levhaları, rıhtım duvarı ve donanımı, saha yüzeyi, çit, dolgu canlandırması, demiryolu.
import * as THREE from 'three';
import { U, clamp } from './kit.js';
import { PARCELS, QUAY_Y, CELL, RAIL_Z1, RAIL_X0, RAIL_TRACKS, GATE, QUAY_X1 } from './specs.js';
import { L, G, GLSL_LINES, Mesher, noise2, fbm } from './land-util.js';
import { heightAt } from './land-terrain.js';
import { landMaterial, PART_PARS } from './land-mat.js';

const ORDER = [4, 2, 0, 1, 3];                       // batıdan doğuya parseller
const FILL_Y = 3.55;                    // (dolgu kumunun üst kotu)
export const RAIL_TOP = QUAY_Y + .56;               // ray mantarı kotu
// uPart: 0-4 parsel, 5-9 batı kenarı, 10-14 doğu kenarı, 15-18 parsel 1..4'ün doğal kıyı eşyası

// ---- Rıhtım duvarı, usturmaça, baba, merdiven, kenar korkuluğu ----
function buildWall(m) {
  for (const p of PARCELS) {
    const w = p.x1 - p.x0, n = w / 28;
    for (let i = 0; i < n; i++) { // 28 m'lik kesonlar: sırayla oturur
      const x0 = p.x0 + i * 28, x1 = x0 + 28, ph = (p.x0 >= 0 || p.id === 0 ? i : n - 1 - i) / n; m.growth(p.id, ph, 0).color('#EFDDC0').kind(10);
      m.quad([x0, -17, 0], [x1, -17, 0], [x1, QUAY_Y - .55, 0], [x0, QUAY_Y - .55, 0]);
      m.color('#FFF1D8').quad([x0, QUAY_Y - .55, .28], [x1, QUAY_Y - .55, .28], [x1, QUAY_Y, .28], [x0, QUAY_Y, .28]); m.quad([x0, QUAY_Y - .55, 0], [x1, QUAY_Y - .55, 0], [x1, QUAY_Y - .55, .28], [x0, QUAY_Y - .55, .28]);
      m.kind(0).color('#E2B024').quad([x0, QUAY_Y, .28], [x1, QUAY_Y, .28], [x1, QUAY_Y, 0], [x0, QUAY_Y, 0]);
    }
    for (const [sx, part] of [[-1, 5 + p.id], [1, 10 + p.id]]) { // yan duvarlar (komşu parsel açılınca gizlenir)
      const x = sx < 0 ? p.x0 : p.x1;
      for (let j = 0; j < 8; j++) { const z0 = -j * 29, z1 = Math.max(RAIL_Z1, z0 - 29); m.growth(part, j / 10, 0).color('#EFDDC0').kind(10); sx > 0 ? m.quad([x, -17, z0], [x, -17, z1], [x, QUAY_Y, z1], [x, QUAY_Y, z0]) : m.quad([x, -17, z1], [x, -17, z0], [x, QUAY_Y, z0], [x, QUAY_Y, z1]); }
      // kenar babası (bordür) ve korkuluk
      m.growth(part, .5, 1).kind(0).color('#F2B417').box(.45, .32, 212, x - sx * .3, QUAY_Y, -106);
      m.color('#F4F3EE').kind(0); for (let z = -6; z > -196; z -= 4) m.box(.09, 1.15, .09, x - sx * .8, QUAY_Y, z, { faces: 4 }); m.box(.08, .08, 192, x - sx * .8, QUAY_Y + 1.1, -101, { faces: 5 }); m.box(.06, .06, 192, x - sx * .8, QUAY_Y + .6, -101, { faces: 5 });
    }
    // 14 m'de bir usturmaça ve baba
    for (let x = p.x0 + 7; x < p.x1; x += CELL) {
      m.growth(p.id, (x - p.x0) / w, 1).at(x, 0, 0);
      m.kind(11).color('#1C2022'); ring(m, 1.05, .8, 0, 1.75, .02, 1.15, 12);           // hücre tipi lastik
      m.kind(12).color('#3E4346').box(2.7, 3.9, .22, 0, -.35, 1.24, { faces: 7 });
      m.kind(0).color('#26343B').box(2.5, 3.7, .12, 0, -.25, 1.4, { faces: 7 });                          // kaygan pano
      m.color('#F2B417').box(2.5, .28, .13, 0, 2.95, 1.41, { faces: 7 });
      m.kind(12).color('#6B7276').beam([-1.1, 3.4, 1.2], [-1.6, 3.9, .3], .09).beam([1.1, 3.4, 1.2], [1.6, 3.9, .3], .09).beam([-1.1, -.1, 1.2], [-1.9, 1.7, 0], .09).beam([1.1, -.1, 1.2], [1.9, 1.7, 0], .09);
      m.at(x + 7, QUAY_Y, -1.35); if (x + 7 < p.x1 - 1 || p.x1 === QUAY_X1) { const bx = x + 7 >= p.x1 - 1 ? -1.6 : 0; m.kind(0).color('#E9E4D4').box(1.5, .1, 1.3, bx, 0, 0); m.color('#F2B417').lathe([[.52, .08], [.42, .2], [.34, .55], [.42, .72], [.62, .82], [.6, 1.0], [.38, 1.1], [0, 1.12]], bx, 0, 0, 10); }
      m.at(0, 0, 0);
    }
    for (let x = p.x0 + 28; x < p.x1; x += 56) { // merdiven ve can simidi direği
      m.growth(p.id, .6, 1).at(x, 0, 0).kind(12).color('#F2B417'); for (const s of [-.28, .28]) m.box(.1, 6.4, .1, s, -2, .34, { faces: 5 }); for (let y = -1.8; y < 4.2; y += .42) m.box(.5, .07, .07, 0, y, .34, { faces: 5 }); for (const s of [-.28, .28]) m.beam([s, 4.4, .34], [s, 4.9, -.7], .08);
      m.kind(0).color('#F4F3EE').box(.12, 1.7, .12, 1.7, QUAY_Y, -.8); m.at(x + 1.7, QUAY_Y + 1.35, -.72); m.color('#E33B2E'); ring(m, .36, .2, 0, 0, 0, .1, 10); m.at(0, 0, 0);
    }
  }
}
// ---- Parsel dolana kadar görünen doğal kıyı: ahşap balıkçı iskeleleri, kulübeler, güneş şemsiyeleri ----
function buildNature(m, moorings) {
  const put = (id) => m.growth(14 + id, 0, 2), COL = ['#F0781E', '#F4F3EE', '#F2B417', '#149AA0', '#D8362F'];
  for (const [id, x, z0, len] of [[2, -168, -218, 30], [4, -286, -221, 34], [1, 172, -191, 30], [3, 288, -189, 32], [1, 206, -191, 22]]) {
    put(id); m.kind(15).color('#C9BC9F').box(2.4, .26, len, x, 1.75, z0 + len / 2, { faces: 7 }).box(9, .26, 2.4, x, 1.75, z0 + len, { faces: 7 }); m.color('#938B77'); for (let z = z0 + 3; z <= z0 + len; z += 5.4) for (const s of [-1.05, 1.05]) m.cyl(.17, .17, 7, x + s, -4.4, z, 6); for (const s of [-4, 4]) m.cyl(.17, .17, 7, x + s, -4.4, z0 + len, 6);
    for (let k = 0; k < 3; k++) moorings.push({ x: x + (k % 2 ? -1 : 1) * 6.6, z: z0 + 11 + k * 6.5, ry: k % 2 ? Math.PI : 0, parcel: id });
    if (id === 2 || id === 4) { const y = heightAt(x - 7, z0 - 5); m.kind(15).color('#EDE6D6').box(5, 2.7, 4, x - 7, y - .3, z0 - 5, { faces: 4 }); m.kind(15).color(id === 2 ? '#3E8FB4' : '#4FA070').gable(5, 4, 1.3, x - 7, y + 2.4, z0 - 5, { wall: ['#EDE6D6', 0], e: .4, kindR: 15 }); }
  }
  for (const [id, a, b, z] of [[4, -330, -298, -224.5], [4, -272, -230, -223], [2, -218, -182, -221.5], [2, -156, -120, -222]]) for (let x = a, i = 0; x < b; x += 5.6, i++) for (let r = 0; r < 2; r++) { const px = x + noise2(x, r * 3) * 1.4, pz = z + r * 4.6 + noise2(x * 1.7, r) * .8, y = heightAt(px, pz); if (y < 1.2) continue; put(id); m.kind(0).color(COL[(i * 3 + r * 2 + (x > -200 ? 1 : 0)) % 5]).lathe([[1.55, 0], [.7, .5], [0, .72]], px, y + 1.75, pz, 8); m.color('#F4F3EE').cyl(.05, .05, 2.3, px, y - .1, pz, 4, { cap: false }).box(.75, .16, 1.9, px + 1.1, y + .22, pz + .2, { faces: 5 }); }
}
// z ekseninde kısa halka/silindir
function ring(m, r, ri, x, y, z0, len, seg) {
  let p = -1; for (let i = 0; i <= seg; i++) { const a = i / seg * 6.2832, c = Math.cos(a), s = Math.sin(a), j = m.v(x + c * r, y + s * r, z0, c, s, 0), k = m.v(x + c * r, y + s * r, z0 + len, c, s, 0); if (i) m.t(p, j, k).t(p, k, p + 1); p = j; }
  p = -1; for (let i = 0; i <= seg; i++) { const a = i / seg * 6.2832, c = Math.cos(a), s = Math.sin(a), j = m.v(x + c * ri, y + s * ri, z0 + len, 0, 0, 1); m.v(x + c * r, y + s * r, z0 + len, 0, 0, 1); if (i) m.t(p, p + 1, j + 1).t(p, j + 1, j); p = j; }
}

// ---- Saha yüzeyi ----
function deckMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uNight: U.uNight, uWet: U.uWet, uPart: L.uPart, uNoise: L.uNoise, uNoiseN: L.uNoiseN, uYard: L.uYard, uYardR: L.uYardR });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + PART_PARS + 'varying vec2 vQ; varying float vK;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = position.xz; vK = uPart[int(aGrow.x+.5)]; if (vK < .6) transformed = vec3(0.,-9000.,0.);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vQ; varying float vK; uniform float uNight, uWet; uniform sampler2D uYard; uniform vec4 uYardR; float gR, gM; vec2 gB;\n${GLSL_LINES}
      float seg(vec2 p, vec2 a, vec2 b, float w){ vec2 d=b-a; float t=clamp(dot(p-a,d)/dot(d,d),0.,1.); return length(p-a-d*t)-w; }
      float arrow(vec2 p){ return min(max(abs(p.y)-.09, abs(p.x+.6)-1.5), max(abs(p.y)-(2.3-p.x)*.36, .9-p.x)); }`)
      .replace('#include <color_fragment>', /* glsl */`
      vec2 q = vQ; float x = q.x, z = q.y; vec2 w2 = vec2(max(fwidth(x),1e-3), max(fwidth(z),1e-3)); float w = max(w2.x, w2.y);
      if (vK < .999) { vec2 cc = floor(q/7.); float o = .60 + .30*clamp(-z/240.,0.,1.) + .04*h21(cc); if (vK < o) discard; }
      vec4 n0 = texture2D(uNoise, q/9.), n1 = texture2D(uNoise, rot2(q)/47.), n2 = texture2D(uNoise, q/177.); gM = 0.; gR = .9; float br = (n0.r-.5)*.16 + (n0.g-.5)*.10;
      float zA = band(z, w2.y, -42., 1.), zR = band(z, w2.y, -196., -182.), zT = band(z, w2.y, -240., -196.), zY = max(0., 1.-zA-zR-zT);
      float gate = band(x, w2.x, ${(GATE.x - GATE.w / 2).toFixed(1)}, ${(GATE.x + GATE.w / 2).toFixed(1)})*zT;
      // çayır: arazi ile aynı fırça
      float t1 = smoothstep(.44,.56, n1.r*.5+n2.a*.5 + br*.45), t2 = smoothstep(.53,.61, n2.r*.75+n1.a*.25 + br*.45), t3 = smoothstep(.62,.68, n1.a + br*.5); vec3 grass = mix(${G('#7DB546')}, ${G('#98C855')}, t1); grass = mix(grass, ${G('#C3DA68')}, t2*.7); grass = mix(grass, ${G('#69A843')}, t3*.6);
      vec2 tc = floor(q/1.9), tf = fract(q/1.9)-.5; float th = h21(tc), fq = w2.x+w2.y; float tuft = smoothstep(.17,.10, length(tf-(vec2(h21(tc+2.),h21(tc+5.))-.5)*.6))*(1.-smoothstep(.35,.9,fq)); grass = mix(grass, grass*vec3(.72,.84,.66), tuft*step(.80,th)); vec3 flw = h21(tc+8.) < .4 ? ${G('#FFE27A')} : h21(tc+8.) < .7 ? ${G('#FFFFFF')} : ${G('#C68AE0')}; grass = mix(grass, flw, tuft*step(th,.17)*smoothstep(.47,.56,n1.r+br));
      // döşeme (iri plaklar) ve yol
      float fade = 1.-smoothstep(1.2,4.,w); vec2 pq = q/7.; float t7 = h21(floor(pq)); vec3 con = mix(${G('#EBD9BA')}, ${G('#F6E8CC')}, step(.5,t7)*.55+.25); con *= .98+.04*n0.g; vec2 pe = abs(fract(pq)-.5); float jl = smoothstep(.482-w/14., .490, max(pe.x,pe.y)); con *= 1.-.17*jl*fade; con = mix(con, ${G('#DDC6A2')}, smoothstep(.62,.65,n1.a+br)*.55);
      vec3 asp = mix(${G('#7A778D')}, ${G('#848197')}, smoothstep(.47,.53,n1.r+br));
      vec2 yd = texture2D(uYard, (q-uYardR.xy)*uYardR.zw).rg*zY; float wob = (n0.r-.5)*.10, ew = clamp(w*.10,.03,.4), pv = max(yd.r, yd.g) + wob; float pave = smoothstep(.5-ew,.5+ew,pv), curb = smoothstep(.40-ew,.40+ew,pv)*(1.-pave), dirt = smoothstep(.14,.18,pv + br*.8);
      float rdv = yd.g + wob*.5; float road = smoothstep(.62-ew,.62+ew, rdv), rl = smoothstep(.68-ew,.68+ew,rdv)*(1.-smoothstep(.75-ew,.75+ew,rdv));
      vec3 col = mix(grass, ${G('#D9BC7C')}, dirt*(1.-pave)*.85); col = mix(col, ${G('#FFF4DC')}, curb); col = mix(col, con, pave); col = mix(col, asp, road); col = mix(col, ${G('#F6EBD2')}, rl*.55*step(.5,yd.r > .4 ? 0. : 1.));
      col = mix(col, con, zA); col = mix(col, asp, zR); vec3 tk = mix(grass, ${G('#D9BC7C')}, smoothstep(.52,.56,n1.r+br)*.8); col = mix(col, mix(tk, asp, gate), zT); road = max(road, zR + gate); float ln = zA*.7+zR+road*zY;
      // lastik izleri: geniş, yumuşak şeritler
      float tr = texture2D(uNoise, vec2(x/140., z/3.4)).r; col *= 1.-.10*smoothstep(.54,.58,tr)*(zA*.8+zR);
      col = mix(col, ${G('#FFF4DC')}, (band(z,w2.y,-42.9,-42.)+band(z,w2.y,-182.,-181.1))*(zY+zA)*(1.-road)*.9);
      // ---- boya ----
      vec3 WH = ${G('#FFFFFF')}, YE = ${G('#FFC21F')}; float wear = 1.; float a, wl = 0., yl = 0.;
      yl += band(z,w2.y,-3.,.2)*pulse(x+z,w*1.4,5.6,0.,2.8); wl += band(z,w2.y,-3.,.2)*(1.-pulse(x+z,w*1.4,5.6,0.,2.8))*.0; col = mix(col, ${G('#3A3550')}, band(z,w2.y,-3.,.2)*(1.-pulse(x+z,w*1.4,5.6,0.,2.8)));
      wl += band(z,w2.y,-14.05,-13.85)+band(z,w2.y,-18.15,-17.95); wl += (band(z,w2.y,-9.8,-9.6)+band(z,w2.y,-22.4,-22.2)+band(z,w2.y,-6.,-5.8)+band(z,w2.y,-26.2,-26.))*pulse(x,w2.x,6.,0.,3.);
      wl += pulse(x-6.85,w2.x,14.,0.,.3)*(band(z,w2.y,-13.85,-12.7)+band(z,w2.y,-19.3,-18.15));                    // vinç altı duruş işaretleri
      wl += band(z,w2.y,-30.7,-30.45)+band(z,w2.y,-39.55,-39.3); yl += band(z,w2.y,-35.1,-34.9)*pulse(x,w2.x,7.,0.,3.4);
      wl += zR*(band(z,w2.y,-183.2,-182.95)+band(z,w2.y,-195.05,-194.8)); yl += band(z,w2.y,-189.12,-188.88)*pulse(x,w2.x,7.,0.,3.4);
      vec2 ap = vec2(mod(x,56.)-28., 0.); a = min(min(arrow(vec2(ap.x, z+32.75)), arrow(vec2(-ap.x, z+37.25))), min(arrow(vec2(ap.x, z+186.)), arrow(vec2(-ap.x, z+192.)))); wl += clamp(.5-a/w,0.,1.);
      wl += gate*(band(x,w2.x,-105.,-104.7)+band(x,w2.x,-35.3,-35.)+pulse(x+70.1,w2.x,7.,0.,.2)*pulse(z,w2.y,5.,0.,2.5));
      col = mix(col, WH, clamp(wl,0.,1.)*wear*.92); col = mix(col, YE, clamp(yl,0.,1.)*wear*.95);
      // vinç rayı kanalları
      for (int i = 0; i < 2; i++) { float rz = i == 0 ? -4. : -28.; float dz = z-rz; float bm = band(dz,w2.y,-.95,.95); col = mix(col, con*1.06, bm*.75); float gr = band(dz,w2.y,-.27,.27); col = mix(col, vec3(.028,.03,.032), gr*.9); float st = band(dz,w2.y,-.085,.085); col = mix(col, vec3(.62,.62,.6), st); gM = max(gM, st*.9); gR = mix(gR, .28, st); }
      // yağmur suyu ızgaraları
      float dr = band(z,w2.y,-41.75,-41.35)+band(z,w2.y,-181.9,-181.5);  vec2 mh = vec2(mod(x+21.,56.)-28., z+44.); float mhd = min(length(mh), length(mh+vec2(9.,-136.))) ; col = mix(col, vec3(.13,.135,.14), clamp(.5-(mhd-.55)/w,0.,1.)*.85);
      float pud = smoothstep(.55,.68,n1.r)*uWet; col *= 1.-uWet*.32; gR = mix(gR, .38, uWet*.8); gR = mix(gR, .06, pud); gB = vec2(0.); diffuseColor.rgb = col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gM;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + mat3(viewMatrix)*vec3(-gB.x,0.,-gB.y));');
  };
  m.customProgramCacheKey = () => 'landDeck'; return m;
}

// ---- Çit: tel örgü saydam şerit ----
function fenceMesh() {
  const m = new Mesher({ verts: 256, grow: true }), h = 2.7, z = RAIL_Z1 + .7, g0 = GATE.x - GATE.w / 2, g1 = GATE.x + GATE.w / 2, posts = new Mesher({ verts: 4096, grow: true });
  for (const p of PARCELS) {
    m.growth(p.id, .5, 1); posts.growth(p.id, .5, 1);
    for (const [a, b] of p.id === 0 ? [[p.x0, g0], [g1, p.x1]] : [[p.x0, p.x1]]) {
      m.quad([a, QUAY_Y, z], [b, QUAY_Y, z], [b, QUAY_Y + h, z], [a, QUAY_Y + h, z], [a, 0, b, h]);
      posts.kind(0).color('#D9DCDA'); for (let x = a; x <= b; x += 3.5) posts.box(.09, h + .1, .09, x, QUAY_Y, z, { faces: 4 }); posts.box(b - a, .07, .07, (a + b) / 2, QUAY_Y + h, z, { faces: 5 }); posts.color('#C4BFB2').box(b - a, .45, .25, (a + b) / 2, QUAY_Y, z);
    }
  }
  const mat = new THREE.MeshStandardMaterial({ color: '#AEB6B8', roughness: .5, metalness: .3, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uPart = L.uPart; s.uniforms.uNoise = L.uNoise; s.uniforms.uNoiseN = L.uNoiseN;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aFac; varying vec2 vF;\n' + PART_PARS).replace('#include <begin_vertex>', '#include <begin_vertex>\nvF = aFac.xy; if (uPart[int(aGrow.x+.5)] < .9) transformed = vec3(0.,-9000.,0.);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vF;\n' + GLSL_LINES).replace('#include <color_fragment>', 'vec2 d = vec2(vF.x+vF.y, vF.x-vF.y+99.); diffuseColor.a = min(1., pulse(d.x,fwidth(d.x),.22,0.,.028)+pulse(d.y,fwidth(d.y),.22,0.,.028)) + .05;');
  };
  mat.customProgramCacheKey = () => 'landFence'; const f = new THREE.Mesh(m.build(), mat); f.name = 'cit'; f.frustumCulled = false; return { f, posts };
}

// ---- Demiryolu ----
function buildRail(m, tunnelX) {
  const y = QUAY_Y, zc = (RAIL_TRACKS[0] + RAIL_TRACKS[1]) / 2, a = 6.4, b = 4.75, N = 24;
  for (let i = 0; i < N; i++) { const x0 = RAIL_X0 + (tunnelX + 6 - RAIL_X0) * i / N, x1 = RAIL_X0 + (tunnelX + 6 - RAIL_X0) * (i + 1) / N; m.kind(16).color('#A9A69C');
    m.quad([x0, y + .34, zc + b], [x1, y + .34, zc + b], [x1, y + .34, zc - b], [x0, y + .34, zc - b]); m.quad([x0, y - .5, zc + a + .6], [x1, y - .5, zc + a + .6], [x1, y + .34, zc + b], [x0, y + .34, zc + b]); m.quad([x1, y - .5, zc - a - .6], [x0, y - .5, zc - a - .6], [x0, y + .34, zc - b], [x1, y + .34, zc - b]);
    m.kind(12).color('#A9ADAF'); for (const t of RAIL_TRACKS) for (const s of [-.78, .78]) m.box(x1 - x0, RAIL_TOP - y - .34, .16, (x0 + x1) / 2, y + .34, t + s, { faces: 5 }); }
  m.kind(16).quad([RAIL_X0, y - .1, zc - a], [RAIL_X0, y - .1, zc + a], [RAIL_X0, y + .34, zc + b], [RAIL_X0, y + .34, zc - b]);
  // tamponları ray terminali yapısı getirir (buildings.js)
}

// ---- Tünel ağzı: taş kaplı kemerli portal. dir: tünelin gidiş yönü (+1 doğu) ----
export function buildPortal(m, x, z, y, dir, w, h) {
  m.at(x, y, z, dir > 0 ? Math.PI / 2 : -Math.PI / 2); // yerel +z dağın içine, yüz yerel -z
  const R = w / 2, seg = 14, hs = h - R * .55, W = R + 5.5, T = h + 4.2, zf = 0, arc = []; for (let i = 0; i <= seg; i++) { const a = Math.PI * i / seg; arc.push([Math.cos(a) * R, hs + Math.sin(a) * R * .55]); }
  m.kind(9).color('#D8D0BC');
  const q = (a, b, c, d) => m.quad(b, a, d, c);
  // alın duvarı: kemerin iki yanı ve üstü
  q([-W, -1, zf], [-R, -1, zf], [-R, hs, zf], [-W, hs, zf]); q([R, -1, zf], [W, -1, zf], [W, hs, zf], [R, hs, zf]); q([-W, hs, zf], [-R, hs, zf], [-R, T, zf], [-W, T, zf]); q([R, hs, zf], [W, hs, zf], [W, T, zf], [R, T, zf]);
  for (let i = 0; i < seg; i++) { const a = arc[i], b = arc[i + 1]; q([b[0], b[1], zf], [a[0], a[1], zf], [a[0], T, zf], [b[0], T, zf]); }
  m.color('#E9E2D0').kind(0); for (let i = 0; i < seg; i++) { const a = arc[i], b = arc[i + 1], k = 1.12; q([b[0], b[1], zf - .25], [a[0], a[1], zf - .25], [a[0] * k, hs + (a[1] - hs) * k + .3, zf - .25], [b[0] * k, hs + (b[1] - hs) * k + .3, zf - .25]); }
  m.box(2 * W + 1, 1, 2.4, 0, T, .6); for (const s of [-1, 1]) m.box(1.6, T + 1.6, 1.4, s * (W - .4), -1, -.1);
  // iç karanlık boğaz
  m.kind(0).color('#23282A'); const D = 26; for (let i = 0; i < seg; i++) { const a = arc[i], b = arc[i + 1]; m.quad([b[0], b[1], zf], [a[0], a[1], zf], [a[0], a[1], D], [b[0], b[1], D]); } m.quad([-R, -1, zf], [-R, hs, zf], [-R, hs, D], [-R, -1, D]); m.quad([R, hs, zf], [R, -1, zf], [R, -1, D], [R, hs, D]);
  m.color('#1A1E20').quad([-R, -.25, D], [R, -.25, D], [R, -.25, 1], [-R, -.25, 1]); m.color('#0C1012'); m.quad([R, -1, D - .1], [-R, -1, D - .1], [-R, h + 3, D - .1], [R, h + 3, D - .1]);
  // yamaç istinat kanatları
  m.kind(9).color('#CFC7B3'); for (const s of [-1, 1]) { const a = [s * W, -1, 0], b = [s * (W + 9), -1, -11], c = [s * (W + 9), 2.5, -11], d = [s * W, T, 0]; s > 0 ? m.quad(b, a, d, c) : m.quad(a, b, c, d); }
  m.at(0, 0, 0);
}

// ---- Dolgu: kumdan ada denizden yükselir, yayılır; üstüne beton gelir ----
function fillMesh(p) {
  const nx = 46, nz = 76, mx = 26, x0 = p.x0 - mx, x1 = p.x1 + mx, z0 = RAIL_Z1 + 4, z1 = 30, g = new THREE.PlaneGeometry(1, 1, nx, nz), P = g.attributes.position, S = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) {
    const x = x0 + (P.getX(i) + .5) * (x1 - x0), z = z0 + (.5 - P.getY(i)) * (z1 - z0), ex = Math.max(p.x0 - x, x - p.x1, 0), ez = Math.max(z, 0), e = Math.hypot(ex, ez);
    P.setXYZ(i, x, 0, z); const cx = (p.x0 + p.x1) / 2; // yayılma sırası: kıyıdan ve ortadan başlar
    S[i * 3 + 2] = fbm(x / 21, z / 21, 3) * 1.1; S[i * 3] = clamp(.12 + .36 * Math.hypot((x - cx) / 80, (z + 130) / 150) + .16 * noise2(x / 34, z / 34) + .06 * noise2(x / 11, z / 11), 0, .8); S[i * 3 + 1] = e;
  }
  g.setAttribute('aS', new THREE.BufferAttribute(S, 3)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, 0, -110), 200);
  const uK = { value: 0 }, mat = new THREE.MeshStandardMaterial({ roughness: .95 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uK, uNoise: L.uNoise, uNoiseN: L.uNoiseN, uWet: U.uWet });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec3 aS; uniform float uK; varying vec3 vP;
      float fh(vec3 a){ float t = clamp((uK*1.55-a.x)/.34, 0., 1.); t = t*t*(3.-2.*t); float lev = smoothstep(.55,.8,uK); float top = ${FILL_Y.toFixed(2)} + a.z*2.6*(1.-lev); return mix(-17., top, t) - a.y*(.55 + 1.9*smoothstep(.52,.68,uK)); }`)
      .replace('#include <beginnormal_vertex>', 'float h0 = fh(aS); vec3 objectNormal = vec3(0.,1.,0.);').replace('#include <begin_vertex>', 'vec3 transformed = vec3(position.x, h0, position.z); vP = transformed;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP; uniform float uWet;\n' + GLSL_LINES)
      .replace('#include <color_fragment>', `vec4 n0 = texture2D(uNoise, vP.xz/8.), n1 = texture2D(uNoise, rot2(vP.xz)/37.); vec3 col = mix(${G('#F6E2AC')}, ${G('#FFEFC4')}, smoothstep(.46,.54,n1.r)); col *= .97+.06*n0.g; float tr = texture2D(uNoise, vec2(vP.x/70., vP.z/2.2)).r; col *= 1.-.16*smoothstep(.52,.7,tr); float wt = smoothstep(2.,.9,vP.y+(n1.r-.5)); col *= 1.-.32*wt; diffuseColor.rgb = col*(1.-uWet*.25);`)
      .replace('#include <normal_fragment_begin>', 'vec3 fN = normalize(cross(dFdx(vP), dFdy(vP))); if (fN.y < 0.) fN = -fN; vec2 bb = texture2D(uNoiseN, vP.xz/8.).xy*2.-1.; vec3 normal = normalize(mat3(viewMatrix)*(mix(vec3(0.,1.,0.),fN,.6) + vec3(-bb.x,0.,-bb.y)*.4)); vec3 nonPerturbedNormal = normal;');
  };
  mat.customProgramCacheKey = () => 'landFill'; const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.name = 'dolgu' + p.id; m.userData.uK = uK; return m;
}

export function createPort(group, moorings) {
  const wall = new Mesher({ verts: 60000, grow: true }); buildWall(wall); buildNature(wall, moorings); const { f, posts } = fenceMesh();
  const wm = new THREE.Mesh(wall.build(), landMaterial('part')), pm = new THREE.Mesh(posts.build(), landMaterial('part')); wm.name = 'rihtim'; pm.name = 'cit-direk'; wm.receiveShadow = pm.receiveShadow = true; wm.frustumCulled = pm.frustumCulled = false; wm.castShadow = false;
  const d = new Mesher({ verts: 64, grow: true }); for (const p of PARCELS) { d.growth(p.id, 0, 0); const n = 4; for (let i = 0; i < n; i++) { const a = p.x0 + (p.x1 - p.x0) * i / n, b = p.x0 + (p.x1 - p.x0) * (i + 1) / n; d.quad([a, QUAY_Y, 0], [b, QUAY_Y, 0], [b, QUAY_Y, RAIL_Z1], [a, QUAY_Y, RAIL_Z1]); } }
  const dm = new THREE.Mesh(d.build({ keepFac: false }), deckMaterial()); dm.name = 'saha'; dm.receiveShadow = true; dm.frustumCulled = false; group.add(dm, wm, pm, f);
  const u = L.uPart.value, k = [1, 0, 0, 0, 0], fills = {}; u.fill(0);
  const refresh = () => {
    for (let i = 0; i < 5; i++) { const id = ORDER[i], w = i ? k[ORDER[i - 1]] : 0, e = i < 4 ? k[ORDER[i + 1]] : 0; u[id] = k[id]; u[5 + id] = w > .97 ? 0 : k[id]; u[10 + id] = e > .97 ? 0 : k[id]; if (id) u[14 + id] = k[id]; }
  }; refresh();
  return { setParcel(id, v) {
    v = clamp(v); if (id === 0) v = 1; if (k[id] === v) return; k[id] = v; refresh();
    if (v > 0 && v < 1) { if (!fills[id]) { fills[id] = fillMesh(PARCELS.find((p) => p.id === id)); group.add(fills[id]); } fills[id].visible = true; fills[id].userData.uK.value = v; } else if (fills[id]) fills[id].visible = false;
  }, built: k };
}
export { buildRail };
