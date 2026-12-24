// Son işlem: ince çevre çizgisi, köşe gölgesi (AO), gece parıltısı, renk ayarı, yağmur. Ortografik kamera varsayılır (derinlik doğrusaldır).
import * as THREE from 'three';
import { fsMaterial, drawPass } from './env-util.js';
const AO = (n) => /* glsl */`varying vec2 vUv; uniform sampler2D uDepth; uniform vec4 uV; uniform vec2 uNF, uTx; uniform float uRad;   // uV: yarı en, yarı boy (m)
float Z(vec2 u){ return uNF.x + texture2D(uDepth, u).r*(uNF.y - uNF.x); }
void main(){ float z = Z(vUv); vec2 px = uTx*2.;
  float zl = Z(vUv - vec2(px.x, 0.)), zr = Z(vUv + vec2(px.x, 0.)), zd = Z(vUv - vec2(0., px.y)), zu = Z(vUv + vec2(0., px.y));
  float dx = abs(zl - z) < abs(zr - z) ? z - zl : zr - z, dy = abs(zd - z) < abs(zu - z) ? z - zd : zu - z; vec2 w = px*uV.xy*2.;
  vec2 g = clamp(vec2(dx/w.x, dy/w.y), -3., 3.);                                      // yüzeyin eğimi: metre başına derinlik
  float a = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))))*6.2831, o = 0., W = 0.;
  for (int i = 0; i < ${n}; i++) { float f = (float(i) + .5)/float(${n}), r = uRad*(.12 + .88*f), t = a + float(i)*2.39996; vec2 d = vec2(cos(t), sin(t))*r; float q = Z(vUv + d/(uV.xy*2.));
    float e = z + dot(g, d) - q; float k = smoothstep(.06, .45, e/r)*smoothstep(3.2, 1.0, e/r); o += k; W += 1.; }
  gl_FragColor = vec4(1. - o/W, 0., 0., 1.); }`;
const BLUR = /* glsl */`varying vec2 vUv; uniform sampler2D uIn, uDepth; uniform vec2 uTx, uDir, uNF; void main(){ float z = texture2D(uDepth, vUv).r, s = 0., w = 0.; for (int i = -3; i <= 3; i++) { vec2 u = vUv + uDir*uTx*float(i); float k = exp(-float(i*i)*.16)*max(0., 1. - abs(texture2D(uDepth, u).r - z)*(uNF.y - uNF.x)*.35) + 1e-4; s += texture2D(uIn, u).r*k; w += k; } gl_FragColor = vec4(s/w, 0., 0., 1.); }`;
const DOWN = /* glsl */`varying vec2 vUv; uniform sampler2D uIn; uniform vec2 uTx; uniform float uThr; void main(){ vec3 c = vec3(0.); for (int i = 0; i < 4; i++) { vec2 o = vec2(i == 0 || i == 2 ? -1. : 1., i < 2 ? -1. : 1.); vec3 q = texture2D(uIn, vUv + o*uTx).rgb; if (!any(isnan(q))) c += min(max(q, 0.), 6.); } c *= .25; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(uThr > 0. ? c*smoothstep(uThr, uThr + .8, l) : c, 1.); }`;
const UP = /* glsl */`varying vec2 vUv; uniform sampler2D uIn; uniform vec2 uTx; void main(){ vec3 c = texture2D(uIn, vUv).rgb*4.; c += (texture2D(uIn, vUv + uTx*vec2(1., 0.)).rgb + texture2D(uIn, vUv - uTx*vec2(1., 0.)).rgb + texture2D(uIn, vUv + uTx*vec2(0., 1.)).rgb + texture2D(uIn, vUv - uTx*vec2(0., 1.)).rgb)*2.; c += texture2D(uIn, vUv + uTx).rgb + texture2D(uIn, vUv - uTx).rgb + texture2D(uIn, vUv + uTx*vec2(1., -1.)).rgb + texture2D(uIn, vUv + uTx*vec2(-1., 1.)).rgb; gl_FragColor = vec4(c/16.*.8, 1.); }`;
const FIN = /* glsl */`varying vec2 vUv; uniform sampler2D uScene, uDepth, uAOt, uBloom; uniform vec2 uTx, uNF, uSize; uniform vec4 uV, uInk, uRain; uniform float uAOk, uBk, uTime, uFlash, uGloom, uNight, uAspect; uniform vec3 uAOc;
float Z(vec2 u){ return texture2D(uDepth, u).r*(uNF.y - uNF.x); }
float h1(float n){ return fract(sin(n*127.1)*43758.5453); }
float streak(vec2 p, float s, float sp){ p *= s; p.x += p.y*.22; float c = floor(p.x), r = h1(c + s*7.); float y = p.y*.045 + uTime*sp*(.8 + .4*r) + r*17.; float f = fract(y), id = h1(floor(y) + c*3.1); return smoothstep(.5, .1, abs(fract(p.x) - .5))*smoothstep(.0, .04, f)*smoothstep(.16, .06, f)*step(.55, id); }
void main(){
  vec3 c = texture2D(uScene, vUv).rgb; if (any(isnan(c)) || any(isinf(c))) c = texture2D(uScene, vUv + uTx*2.).rgb; c = max(c, 0.); float z = Z(vUv);
  float ao = uAOk > 0. ? texture2D(uAOt, vUv).r : 1.; c *= mix(uAOc, vec3(1.), mix(1., ao, uAOk));
  // çevre çizgisi: derinliğin ikinci türevi; eğik düz yüzeyde sıfırdır, yalnız siluetlerde çıkar
  vec2 t = uTx*uInk.w; float a = Z(vUv - vec2(t.x, 0.)) + Z(vUv + vec2(t.x, 0.)) - 2.*z, b = Z(vUv - vec2(0., t.y)) + Z(vUv + vec2(0., t.y)) - 2.*z; float e1 = max(a, b);
  float e2 = max(Z(vUv + t*.71) + Z(vUv - t*.71) - 2.*z, Z(vUv + t*vec2(.71, -.71)) + Z(vUv - t*vec2(.71, -.71)) - 2.*z);
  float ink = smoothstep(uInk.x, uInk.x*3.2, max(e1, e2))*uInk.y; vec3 dark = c*c*vec3(.42, .26, .46) + c*vec3(.16, .10, .20); c = mix(c, dark, ink);
  c += max(texture2D(uBloom, vUv).rgb, 0.)*uBk;
  // renk: canlılık, hafif S eğrisi, köşe karartma
    c = c/(1. + max(c - .82, 0.)*.55);                                                              // parlaklar yumuşak kapanır
  vec3 s = mix(c*12.92, 1.055*pow(max(c, vec3(.0031308)), vec3(1./2.4)) - .055, step(vec3(.0031308), c)); s = mix(s, s*s*(3. - 2.*s), .16); float l = dot(s, vec3(.30, .56, .14)); s = clamp(mix(vec3(l), s, 1.13 - uGloom*.22), 0., 1.);
  vec2 q = (vUv - .5)*vec2(min(uAspect, 1.6)/1.6, 1.); float vg = smoothstep(.42, .95, length(q)); s *= mix(vec3(1.), vec3(.74, .70, .86), vg*.55);
  if (uRain.x > .01) { vec2 p = vUv*vec2(uAspect, 1.); float r = streak(p, 46., 2.6)*.55 + streak(p + 3.7, 78., 2.1)*.35 + streak(p + 9.1, 120., 1.7)*.22; s = mix(s, uRain.yzw, clamp(r*uRain.x*.95, 0., .8)); }
  s = mix(s, vec3(1., .98, 1.), uFlash*.5);
  gl_FragColor = vec4(s, 1.); }`;
export const POST_Q = { low: { samples: 2, ao: 0, bloom: 3 }, mid: { samples: 4, ao: 9, bloom: 4 }, high: { samples: 4, ao: 14, bloom: 5 } };
export function createPost(renderer, type) {
  let W = 0, H = 0, cfg = POST_Q.mid, rt = null, aoA = null, aoB = null, chain = []; const v2 = () => ({ value: new THREE.Vector2() }), v4 = () => ({ value: new THREE.Vector4() });
  const D = { uDepth: { value: null }, uNF: v2(), uV: v4() }, uA = { ...D, uTx: v2(), uRad: { value: 6 } }, uB = { ...D, uIn: { value: null }, uTx: v2(), uDir: v2() }, uDn = { uIn: { value: null }, uTx: v2(), uThr: { value: 0 } }, uU = { uIn: { value: null }, uTx: v2() };
  const uF = { ...D, uScene: { value: null }, uAOt: { value: null }, uBloom: { value: null }, uTx: v2(), uSize: v2(), uInk: { value: new THREE.Vector4(1.4, .8, 0, 1) }, uRain: v4(), uAOk: { value: 0 }, uAOc: { value: new THREE.Vector3(.40, .30, .52) }, uBk: { value: .5 }, uTime: { value: 0 }, uFlash: { value: 0 }, uGloom: { value: 0 }, uNight: { value: 0 }, uAspect: { value: 1.7 } };
  let mA = null; const mB = fsMaterial(BLUR, uB), mD = fsMaterial(DOWN, uDn), mU = fsMaterial(UP, uU, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true }), mF = fsMaterial(FIN, uF);
  const mk = (w, h, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...o }), free = () => { for (const r of [rt, aoA, aoB, ...chain]) { r?.depthTexture?.dispose(); r?.dispose(); } chain = []; };
  function build() {
    free(); const d = new THREE.DepthTexture(W, H, THREE.UnsignedIntType); d.minFilter = d.magFilter = THREE.NearestFilter; rt = mk(W, H, { samples: cfg.samples, depthBuffer: true, depthTexture: d, resolveDepthBuffer: true, colorSpace: type === THREE.UnsignedByteType ? THREE.SRGBColorSpace : THREE.NoColorSpace }); D.uDepth.value = d;
    if (cfg.ao) { const w = Math.ceil(W / 2), h = Math.ceil(H / 2); aoA = mk(w, h, { type: THREE.UnsignedByteType }); aoB = mk(w, h, { type: THREE.UnsignedByteType }); } let w = W / 2, h = H / 2; for (let i = 0; i < cfg.bloom; i++) { w = Math.max(2, Math.ceil(w / 2)); h = Math.max(2, Math.ceil(h / 2)); chain.push(mk(w, h)); } uF.uSize.value.set(W, H); uF.uTx.value.set(1 / W, 1 / H); uF.uAspect.value = W / H;
  }
  const tx = (u, r) => u.value.set(1 / r.width, 1 / r.height);
  return {
    get target() { return rt; }, get width() { return W; }, get height() { return H; }, u: uF,
    setQuality(q) { cfg = POST_Q[q]; mA?.dispose(); mA = cfg.ao ? fsMaterial(AO(cfg.ao), uA) : null; if (W) build(); },
    resize(w, h) { w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h)); if (w === W && h === H && rt) return; W = w; H = h; build(); },
    run(cam, p, out) { // p: {halfW, halfH (m), ao, inkPx, bloom}
      D.uNF.value.set(cam.near, cam.far); D.uV.value.set(p.halfW, p.halfH, 0, 0); const mpp = 2 * p.halfH / H;
      if (cfg.ao) { tx(uA.uTx, aoA); uA.uRad.value = Math.max(5.5, mpp * 15); drawPass(renderer, mA, aoA); tx(uB.uTx, aoA); uB.uIn.value = aoA.texture; uB.uDir.value.set(1, 0); drawPass(renderer, mB, aoB); uB.uIn.value = aoB.texture; uB.uDir.value.set(0, 1); drawPass(renderer, mB, aoA); uF.uAOt.value = aoA.texture; }
      uF.uAOk.value = cfg.ao ? p.ao : 0; let src = rt; for (let i = 0; i < chain.length; i++) { uDn.uIn.value = src.texture; tx(uDn.uTx, src); uDn.uThr.value = i ? 0 : p.threshold; drawPass(renderer, mD, chain[i]); src = chain[i]; } for (let i = chain.length - 1; i > 0; i--) { uU.uIn.value = chain[i].texture; tx(uU.uTx, chain[i]); drawPass(renderer, mU, chain[i - 1], false); }
      uF.uScene.value = rt.texture; uF.uBloom.value = chain[0].texture; uF.uBk.value = p.bloom; uF.uInk.value.set(Math.max(.9, mpp * 2.6), p.ink, 0, p.inkPx); drawPass(renderer, mF, out);
    },
  };
}
