// Son işlem: HDR + MSAA hedefi, yarı çözünürlük ortam örtmesi (SSAO), eğik odak bulanıklığı,
// parlama (bloom), film eğrisi, renk ayarı, köşe karartma, bantlanmaya karşı titreme (dither).
import * as THREE from 'three';
import { fsMaterial, drawPass } from './env-util.js';

const DEPTH = /* glsl */`
uniform highp sampler2D uDepth; uniform vec2 uNF;     // yakın, uzak
float linZ(float z){ float n = z*2.-1.; return 2.*uNF.x*uNF.y/(uNF.y+uNF.x-n*(uNF.y-uNF.x)); }`;
// Odak: işaretli bulanıklık yarıçapı (tam çözünürlük pikseli). + arkada, - önde
const COC = /* glsl */`
uniform float uSkyB; uniform vec4 uFocus;                                  // odak uzaklığı, güç (px), net bölge, en çok px
float coc(float z){ float r = (z - uFocus.x)/z; float s = sign(r); r = max(abs(r) - uFocus.z, 0.); return s*min(r*uFocus.y, uFocus.w)*(z > uNF.y*.6 ? uSkyB : 1.); }   // gece gök az bulanır, yıldızlar kalır`;

// Bozuk piksel süzgeci: herhangi bir malzemeden sızan NaN, sonsuz ya da eksi değer parlama zincirinde
// yayılıp ekranı karartmasın diye daha ilk okumada ayıklanır.
const SAFE = /* glsl */`
bool bad(vec3 c){ return any(isnan(c)) || any(isinf(c)) || !(c.r > -.02 && c.g > -.02 && c.b > -.02 && max(c.r, max(c.g, c.b)) < 6e4); }`;
const HALF_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D uScene, uAO; uniform vec2 uTexel; uniform float uAOk;
${DEPTH}${COC}${SAFE}
void main(){
  vec4 o = uTexel.xyxy*vec4(-.5,-.5,.5,.5); vec3 a = texture2D(uScene, vUv+o.xy).rgb, b = texture2D(uScene, vUv+o.zy).rgb, c = texture2D(uScene, vUv+o.xw).rgb, d = texture2D(uScene, vUv+o.zw).rgb;
  vec4 g = vec4(1.); if (bad(a)) { a = vec3(0.); g.x = 0.; } if (bad(b)) { b = vec3(0.); g.y = 0.; } if (bad(c)) { c = vec3(0.); g.z = 0.; } if (bad(d)) { d = vec3(0.); g.w = 0.; }
  vec4 w = g/(1.+vec4(max(a.r,max(a.g,a.b)), max(b.r,max(b.g,b.b)), max(c.r,max(c.g,c.b)), max(d.r,max(d.g,d.b))));   // tek piksellik parıltı titremesin
  vec3 col = max(a*w.x+b*w.y+c*w.z+d*w.w, 0.)/max(dot(w, vec4(1.)), 1e-5);
  if (uAOk > 0.) col *= mix(1., texture2D(uAO, vUv).r, uAOk);
  float k = coc(linZ(texture2D(uDepth, vUv).r))*.5;
  gl_FragColor = vec4(col, k); }`;

const DOF_FRAG = (n) => /* glsl */`
varying vec2 vUv; uniform sampler2D uHalf; uniform vec2 uTexel; uniform float uR;
void main(){
  vec4 c = texture2D(uHalf, vUv); float ca = abs(c.a); vec3 acc = c.rgb; float tot = 1., near = 0.;
  for (int i = 0; i < ${n}; i++) {
    float r = sqrt((float(i)+.5)/${n}.)*uR, t = float(i)*2.39996323; vec4 s = textureLod(uHalf, vUv + vec2(cos(t), sin(t))*r*uTexel, 0.);
    float sa = abs(s.a); if (s.a > c.a) sa = min(sa, ca*1.6 + .15);     // arkadaki bulanıklık öndeki net kenara taşmasın
    float m = smoothstep(r - 1., r + 1., sa + .35);
    acc += mix(acc/tot, s.rgb, m); tot += 1.; near += m*smoothstep(.5, 2., -s.a);
  }
  gl_FragColor = vec4(acc/tot, clamp(near/${n}.*2.4, 0., 1.)); }`;
// Örnek aralarını dolduran küçük çadır süzgeci
const DOF_FILL = /* glsl */`
varying vec2 vUv; uniform sampler2D uHalf, uIn; uniform vec2 uTexel;
void main(){ float k = clamp(abs(texture2D(uHalf, vUv).a)*.35, 0., 1.1); vec4 s = texture2D(uIn, vUv)*4.; k = max(k, texture2D(uIn, vUv).a*.9);
  vec2 o = uTexel*k; s += (texture2D(uIn, vUv+vec2(o.x,0.))+texture2D(uIn, vUv-vec2(o.x,0.))+texture2D(uIn, vUv+vec2(0.,o.y))+texture2D(uIn, vUv-vec2(0.,o.y)))*2.;
  s += texture2D(uIn, vUv+o)+texture2D(uIn, vUv-o)+texture2D(uIn, vUv+vec2(o.x,-o.y))+texture2D(uIn, vUv+vec2(-o.x,o.y)); gl_FragColor = s/16.; }`;

const DOWN_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D uIn; uniform vec2 uTexel; uniform vec2 uThr;
vec3 t(vec2 o){ return texture2D(uIn, vUv+o*uTexel).rgb; }
void main(){ vec3 c = t(vec2(0.))*.125 + (t(vec2(-1,-1))+t(vec2(1,-1))+t(vec2(-1,1))+t(vec2(1,1)))*.125 + (t(vec2(-2,0))+t(vec2(2,0))+t(vec2(0,-2))+t(vec2(0,2)))*.0625 + (t(vec2(-2,-2))+t(vec2(2,-2))+t(vec2(-2,2))+t(vec2(2,2)))*.03125;
  if (uThr.x > 0.) { float m = max(c.r, max(c.g, c.b)); float k = max(m - uThr.x, 0.); k = k*k/(k + uThr.y); c *= min(k, 14.)/max(m, 1e-3); }
  gl_FragColor = vec4(c, 1.); }`;
const UP_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D uIn; uniform vec2 uTexel; uniform float uK;
vec3 t(vec2 o){ return texture2D(uIn, vUv+o*uTexel).rgb; }
void main(){ gl_FragColor = vec4((t(vec2(0.))*4. + (t(vec2(1,0))+t(vec2(-1,0))+t(vec2(0,1))+t(vec2(0,-1)))*2. + t(vec2(1,1))+t(vec2(-1,1))+t(vec2(1,-1))+t(vec2(-1,-1)))*uK/16., 1.); }`;

// Ortam örtmesi: derinlikten normal, 4x4 döndürülmüş sarmal; ardından aynı boyda derinlik duyarlı süzme kumu tam siler
const AO_FRAG = /* glsl */`
varying vec2 vUv; uniform vec2 uTexel, uTan; uniform vec4 uAOp;   // yarıçap (m), px çarpanı, güç, sis yoğunluğu
${DEPTH}
vec3 P(vec2 uv){ float z = linZ(textureLod(uDepth, uv, 0.).r); return vec3((uv*2.-1.)*uTan*z, z); }
void main(){
  vec3 p = P(vUv); if (p.z > uNF.y*.9) { gl_FragColor = vec4(1.); return; }
  vec3 r1 = P(vUv+vec2(uTexel.x,0.))-p, l1 = p-P(vUv-vec2(uTexel.x,0.)), u1 = P(vUv+vec2(0.,uTexel.y))-p, d1 = p-P(vUv-vec2(0.,uTexel.y));
  vec3 dx = abs(r1.z) < abs(l1.z) ? r1 : l1, dy = abs(u1.z) < abs(d1.z) ? u1 : d1; vec3 n = normalize(cross(dy, dx)); if (n.z > 0.) n = -n;
  vec2 g = floor(mod(gl_FragCoord.xy, 4.)); float ph = fract((g.x*4. + g.y*7. + mod(g.x+g.y, 2.)*2.5)/16.)*6.2832, jr = fract((g.x*5.+g.y*9.)/16.);
  float R = uAOp.x, px = min(uAOp.y*R/p.z, .11), s = 0.;
  for (int i = 0; i < 12; i++) { float a = (float(i)+.35+.6*jr)/12., t = ph + float(i)*2.39996323; vec2 o = vec2(cos(t), sin(t))*a*px; o.x *= uTan.y/uTan.x; vec3 v = P(vUv+o)-p; float vv = dot(v,v), vn = dot(v,n) - .012*R - p.z*.0006;
    float f = max(1. - vv/(R*R), 0.); s += f*max(vn, 0.)/(sqrt(vv)+.02*R); }
  if (isnan(s)) s = 0.; float ao = clamp(1. - s*uAOp.z/12., 0., 1.); float hz = exp(-p.z*p.z*uAOp.w*uAOp.w*2.);
  gl_FragColor = vec4(mix(1., ao, hz), 0., 0., 1.); }`;
const AO_BLUR = /* glsl */`
varying vec2 vUv; uniform sampler2D uIn; uniform vec2 uTexel, uDir;
${DEPTH}
void main(){ float z = linZ(textureLod(uDepth, vUv, 0.).r), s = 0., w = 0.;
  for (int i = -3; i <= 3; i++) { vec2 uv = vUv + uDir*uTexel*float(i); float q = linZ(textureLod(uDepth, uv, 0.).r); float k = exp(-float(i*i)*.10)*max(1. - abs(q-z)/(z*.012+.15), 0.); s += texture2D(uIn, uv).r*k; w += k; }
  gl_FragColor = vec4(s/max(w,1e-4), 0., 0., 1.); }`;

const FINAL_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D uScene, uDof, uBloom, uAO, uHalfT; uniform float uExp, uBloomK, uAOk, uDofOn, uTimeF, uNightF, uAspect, uFade; uniform vec2 uSize; uniform vec3 uTint;
${DEPTH}${COC}${SAFE}
// Doğal film eğrisi: orta tonu ve doygunluğu korur, parlakta yumuşakça beyaza yürür (konteyner renkleri temiz kalır)
vec3 tone(vec3 c){
  float x = min(c.r, min(c.g, c.b)), off = x < .08 ? x - 6.25*x*x : .04; c -= off*.85;
  float p = max(c.r, max(c.g, c.b)); const float s = .70, d = 1. - .70; if (p < s) return c;
  float np = 1. - d*d/(p + d - s); c *= np/p; float g = 1. - 1./(.20*(p - np) + 1.); return mix(c, vec3(np), g); }
void main(){
  vec3 c = texture2D(uScene, vUv).rgb; if (bad(c)) c = texture2D(uHalfT, vUv).rgb; c = max(c, 0.);
  if (uAOk > 0.) { float a = texture2D(uAO, vUv).r; float l = dot(c, vec3(.25,.6,.15)); a = mix(a, 1., smoothstep(.8, 3., l)); c *= mix(vec3(1.), mix(vec3(.10,.15,.19)*1., vec3(1.), a), uAOk); }
  if (uDofOn > .5) { float k = abs(coc(linZ(texture2D(uDepth, vUv).r))); vec4 d = texture2D(uDof, vUv); c = mix(c, d.rgb, max(smoothstep(.3, 3., k), d.a*d.a)); }
  c += texture2D(uBloom, vUv).rgb*uBloomK;
  vec2 q = vUv - .5; q.x *= mix(1., uAspect, .35); c *= 1. - smoothstep(.12, 1.05, dot(q,q)*1.55)*.42;
  c *= uExp;
  // renk ayarı: gölgeler hafif petrol, parlaklar ılık
  float l = dot(c, vec3(.2126,.7152,.0722)); c = mix(vec3(l), c, 1.10);
  c *= mix(vec3(.975, 1.006, 1.018), vec3(1.022, 1.002, .968), smoothstep(.02, .62, l));
  c = mix(c, l*vec3(.50, .98, 1.22), uNightF*.52*(1.-smoothstep(.015, .30, l)));     // gece gözü: karanlıkta renk solar, petrole döner
  c *= mix(vec3(1.), uTint, smoothstep(.0, .35, l));
  c = tone(max(c, 0.));
  vec3 s = mix(c*12.92, 1.055*pow(max(c, vec3(.0031308)), vec3(1./2.4)) - .055, step(vec3(.0031308), c));
  s = mix(s, s*s*(3.-2.*s), .20);                                              // hafif S kontrast
  float n1 = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715)))), n2 = fract(52.9829189*fract(dot(gl_FragCoord.yx+37.3, vec2(.06711056,.00583715))));
  s += (n1 + n2 - 1.)/255.;
  gl_FragColor = vec4(s*uFade, 1.); }`;

export const POST_Q = {
  low: { samples: 2, ao: false, dof: 12, bloom: 3, maxBlur: 7 },
  mid: { samples: 4, ao: false, dof: 24, bloom: 5, maxBlur: 10 },
  high: { samples: 4, ao: true, dof: 40, bloom: 5, maxBlur: 12 },
};

export function createPost(renderer, hdrType) {
  let W = 1, H = 1, cfg = POST_Q.mid, rt = null, half = null, dofA = null, dofB = null, aoA = null, aoB = null, chain = [], up = [];
  const v2 = () => ({ value: new THREE.Vector2() });
  const uD = { uDepth: { value: null }, uNF: v2() }, uF = { uFocus: { value: new THREE.Vector4(300, 40, .05, 10) }, uSkyB: { value: 1 } };
  const uHalf = { uScene: { value: null }, uAO: { value: null }, uTexel: v2(), uAOk: { value: 0 }, ...uD, ...uF };
  const uDof = { uHalf: { value: null }, uTexel: v2(), uR: { value: 5 } }, uFill = { uHalf: { value: null }, uIn: { value: null }, uTexel: v2() };
  const uDown = { uIn: { value: null }, uTexel: v2(), uThr: v2() }, uUp = { uIn: { value: null }, uTexel: v2(), uK: { value: 1 } };
  const uAO = { uTexel: v2(), uTan: v2(), uAOp: { value: new THREE.Vector4(4, 1, 1, 1e-4) }, ...uD }, uAB = { uIn: { value: null }, uTexel: v2(), uDir: v2(), ...uD };
  const uFin = { uScene: { value: null }, uHalfT: { value: null }, uDof: { value: null }, uBloom: { value: null }, uAO: { value: null }, uExp: { value: 1 }, uBloomK: { value: .1 }, uAOk: { value: 0 }, uDofOn: { value: 0 }, uTimeF: { value: 0 }, uNightF: { value: 0 }, uAspect: { value: 1.7 }, uFade: { value: 1 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uSize: v2(), ...uD, ...uF };
  const mHalf = fsMaterial(HALF_FRAG, uHalf), mFill = fsMaterial(DOF_FILL, uFill), mDown = fsMaterial(DOWN_FRAG, uDown), mFin = fsMaterial(FINAL_FRAG, uFin), mAO = fsMaterial(AO_FRAG, uAO), mAB = fsMaterial(AO_BLUR, uAB);
  const mUp = fsMaterial(UP_FRAG, uUp, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true }); let mDof = null;
  const mk = (w, h, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type: hdrType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...o });
  const free = () => { for (const r of [rt, half, dofA, dofB, aoA, aoB, ...chain]) { r?.depthTexture?.dispose(); r?.dispose(); } rt = half = dofA = dofB = aoA = aoB = null; chain = []; };
  function build() {
    free(); const depth = new THREE.DepthTexture(W, H, THREE.UnsignedIntType); depth.minFilter = depth.magFilter = THREE.NearestFilter;
    rt = mk(W, H, { samples: cfg.samples, depthBuffer: true, depthTexture: depth, resolveDepthBuffer: true, colorSpace: hdrType === THREE.UnsignedByteType ? THREE.SRGBColorSpace : THREE.NoColorSpace });
    const hw = Math.ceil(W / 2), hh = Math.ceil(H / 2); half = mk(hw, hh); dofA = mk(hw, hh); dofB = mk(hw, hh);
    if (cfg.ao) { aoA = mk(hw, hh, { type: THREE.UnsignedByteType }); aoB = mk(hw, hh, { type: THREE.UnsignedByteType }); }
    let w = hw, h = hh; for (let i = 0; i < cfg.bloom; i++) { w = Math.max(2, Math.ceil(w / 2)); h = Math.max(2, Math.ceil(h / 2)); chain.push(mk(w, h)); }
    uD.uDepth.value = depth; uFin.uSize.value.set(W, H); uFin.uAspect.value = W / H;
  }
  const tx = (u, r) => u.value.set(1 / r.width, 1 / r.height);
  return {
    get target() { return rt; }, get half() { return half; }, get dof() { return dofB; }, get bloom() { return chain[0]; }, uFin, uFocus: uF.uFocus.value, uSkyB: uF.uSkyB,
    setQuality(q) { cfg = POST_Q[q]; mDof?.dispose(); mDof = fsMaterial(DOF_FRAG(cfg.dof), uDof); if (rt) build(); },
    resize(w, h) { w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h)); if (w === W && h === H && rt) return; W = w; H = h; build(); },
    get height() { return H; }, get width() { return W; }, get cfg() { return cfg; },
    // p: { near, far, tan, focus, zoom 0..1 (1 = çok yakın), exposure, bloom, ao, fog, dof }
    run(camera, p, out) {
      uD.uNF.value.set(camera.near, camera.far);
      const maxB = cfg.maxBlur * H / 1080 * p.dof, on = maxB > .6; uF.uFocus.value.set(p.focus, maxB * 2.5, .045 + .05 * (1 - p.dof), maxB);
      const ao = cfg.ao && p.ao > 0;
      if (ao) {
        tx(uAO.uTexel, aoA); uAO.uTan.value.set(p.tan * W / H, p.tan); uAO.uAOp.value.set(p.aoRadius, .5 / p.tan, 3.3, p.fog); drawPass(renderer, mAO, aoA);
        tx(uAB.uTexel, aoA); uAB.uIn.value = aoA.texture; uAB.uDir.value.set(1, 0); drawPass(renderer, mAB, aoB); uAB.uIn.value = aoB.texture; uAB.uDir.value.set(0, 1); drawPass(renderer, mAB, aoA);
      }
      uHalf.uAO.value = uFin.uAO.value = ao ? aoA.texture : null; uHalf.uAOk.value = uFin.uAOk.value = ao ? p.ao : 0;
      uHalf.uScene.value = rt.texture; tx(uHalf.uTexel, rt); drawPass(renderer, mHalf, half);
      if (on) {
        uDof.uHalf.value = half.texture; tx(uDof.uTexel, half); uDof.uR.value = maxB * .5; drawPass(renderer, mDof, dofA);
        uFill.uHalf.value = half.texture; uFill.uIn.value = dofA.texture; tx(uFill.uTexel, half); drawPass(renderer, mFill, dofB);
      }
      // Parlama zinciri
      let src = half; for (let i = 0; i < chain.length; i++) { uDown.uIn.value = src.texture; tx(uDown.uTexel, src); uDown.uThr.value.set(i ? 0 : p.threshold, .6); drawPass(renderer, mDown, chain[i]); src = chain[i]; }
      for (let i = chain.length - 1; i > 0; i--) { uUp.uIn.value = chain[i].texture; tx(uUp.uTexel, chain[i]); uUp.uK.value = .82; drawPass(renderer, mUp, chain[i - 1], false); }
      uFin.uScene.value = rt.texture; uFin.uHalfT.value = half.texture; uFin.uDof.value = dofB.texture; uFin.uBloom.value = chain[0].texture; uFin.uBloomK.value = p.bloom; uFin.uExp.value = p.exposure; uFin.uDofOn.value = on ? 1 : 0;
      drawPass(renderer, mFin, out);
    },
    dispose() { free(); for (const m of [mHalf, mFill, mDown, mFin, mAO, mAB, mUp, mDof]) m?.dispose(); },
  };
}
