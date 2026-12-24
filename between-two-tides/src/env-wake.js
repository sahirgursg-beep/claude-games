// Gemi izi: her geminin son konumları bir veri dokusunda tutulur, iz şeridi her karede baştan çizilir.
// Biriktirme tamponu olmadığı için kare hızından bağımsızdır, oyun dururken bozulmaz, dönüşlerde iz kıvrılır.
// Çıktı dokusu: RG = yüzey eğimi (Kelvin dalgası), B = köpük, A = düzleşmiş su (pervane yolu).
import * as THREE from 'three';

const MAX = 40, K = 80, LIFE = 66;     // en çok gemi, gemi başına iz noktası, iz ömrü (sn)

const PATTERN = /* glsl */`
uniform float uTime, uLife; 
varying vec2 vP, vC, vT; varying vec4 vI, vS;     // vI: yol uzaklığı, doğum zamanı, hız, sıra 0..1; vS: boy, en
void main(){
  vec2 T = normalize(vT), N = vec2(-T.y, T.x);
  float s = dot(vP - vC, N), as = abs(s), d = vI.x, age = max(uTime - vI.y, 0.), v = vI.z, L = vS.x, B = vS.y;
  float life = clamp(1. - age/uLife, 0., 1.)*(1. - smoothstep(.55, 1., vI.w)), sp = clamp(v/6., 0., 1.6);
  // Kelvin deseni: durağan evre çözümü (yanlamasına açılan dalgacıklar + enine dalgalar)
  float vv = clamp(v*v, 14., 74.), k0 = 9.81/vv;
  float X = d + 1.5, Y = max(as - B*.32, .02), q = Y/X, disc = 1. - 8.*q*q;
  vec2 slope = vec2(0.); float foam = 0., slick = 0.;
  float hullOut = smoothstep(B*.42, B*.62, as) + step(L, d);
  if (disc > -.22) {
    float sd = sqrt(max(disc, 0.)), cusp = exp(-abs(disc)*3.4);
    float amp = sp*sp*1.15*exp(-d/(L*3.4 + 45.))*pow(clamp(B/18., .35, 1.6), .5)*life*life/sqrt(1. + d/(L*.55 + 12.));
    float edge = smoothstep(-.22, .02, disc);
    float t1 = (1. + sd)/(4.*max(q, .03)), c1 = 1./sqrt(1. + t1*t1), s1 = t1*c1, k1 = k0/(c1*c1);
    float ph1 = k1*(X*c1 + Y*s1);
    float a1 = amp*(.30 + 1.25*cusp)*smoothstep(.95, .30, k1)*smoothstep(.05, .2, q);
    slope += a1*cos(ph1)*vec2(-c1, s1*sign(s));
    float t2 = (1. - sd)/(4.*max(q, .03)), c2 = 1./sqrt(1. + t2*t2), s2 = t2*c2, k2 = k0/(c2*c2);
    float ph2 = k2*(X*c2 + Y*s2);
    slope += amp*.13*cos(ph2)*vec2(-c2, s2*sign(s))*smoothstep(L*.5, L*1.2, d);
    slope *= edge*hullOut;
    // baş dalgasının kırılan kolları
    foam += .95*sp*sp*exp(-pow((as - B*.40 - d*.235)/(1.1 + d*.030), 2.))*exp(-d/(L*.34 + 9.))*hullOut;
    foam += .62*sp*sp*edge*cusp*smoothstep(.1, .9, cos(ph1))*exp(-d/(L*.9 + 26.))*life;
  }
  // Pervane suyu: kıçtan başlayan, yavaş yayılan beyaz yol
  float ds = d - L*.985;
  if (ds > -1.) {
    float w = B*.36 + sqrt(max(ds, 0.))*(.55 + B*.018), prof = smoothstep(w, w*.35, as), a = age - L/max(v, 1.);
    float e = exp(-max(a, 0.)/15.)*life;
    foam += prof*(.95*e + .28*exp(-max(a,0.)/34.)*life)*clamp(sp*1.7, 0., 1.)*smoothstep(-1., 3., ds);
    foam += .22*e*sp*exp(-pow((as - w)/(1.2 + w*.12), 2.));           // yolun iki kenarında ince köpük çizgisi
    slick += smoothstep(w*1.5, w*.6, as)*life*.85*clamp(sp*2., 0., 1.);
  }
  vec2 g = slope.x*-T + slope.y*N;      // T ileri yönü gösterir; X geriye doğru artar
  float tail = smoothstep(0., .25, life);
  gl_FragColor = vec4(g*tail, foam*tail, slick*tail);
}`;
const RIBBON_VERT = /* glsl */`
precision highp sampler2D;
uniform sampler2D uTrail; uniform vec4 uRect;      // uRect: x0, z0, 1/w, 1/h
attribute vec3 aR;                                  // yuva, nokta sırası, yan (-1..1)
varying vec2 vP, vC, vT; varying vec4 vI, vS;
void main(){
  int row = int(aR.x + .5)*2, i = int(aR.y + .5);
  vec4 a = texelFetch(uTrail, ivec2(i, row), 0), p = texelFetch(uTrail, ivec2(max(i-1, 0), row), 0), n = texelFetch(uTrail, ivec2(min(i+1, ${K - 1}), row), 0), b = texelFetch(uTrail, ivec2(i, row+1), 0);
  vec2 T = p.xy - n.xy; float l = length(T); T = l > 1e-3 ? T/l : vec2(1., 0.);
  vec2 N = vec2(-T.y, T.x); float d = a.w, w = b.y*.7 + 5. + d*.375;
  vC = a.xy; vT = T; vP = a.xy + N*w*aR.z; vI = vec4(d, a.z, b.x, aR.y/float(${K - 1})); vS = vec4(b.z, b.y, 0., 0.);
  vec2 uv = (vP - uRect.xy)*uRect.zw;
  gl_Position = b.w > .5 ? vec4(uv*2.-1., 0., 1.) : vec4(2., 2., 2., 1.);
}`;
// Tekne çevresi: duran gemide ince köpük halkası, giden gemide baş dalgası ve bordada akan köpük
const HULL_VERT = /* glsl */`
uniform vec4 uRect; attribute vec4 aHull; attribute vec4 aInfo; varying vec2 vL; varying vec4 vI;
void main(){ vI = aInfo; float m = 14.; vL = position.xy*vec2(aInfo.x*.5 + m, aInfo.y*.5 + m); vec2 f = aHull.zw, P = aHull.xy + f*vL.x + vec2(-f.y, f.x)*vL.y;
  vec2 uv = (P - uRect.xy)*uRect.zw; gl_Position = vec4(uv*2.-1., 0., 1.); }`;
const HULL_FRAG = /* glsl */`
varying vec2 vL; varying vec4 vI; uniform float uTime;
void main(){
  float L = vI.x*.5, B = vI.y*.5, sp = clamp(vI.z/6., 0., 1.5), f = vL.x/L;
  float w = B*(1. - pow(clamp((f - .42)/.58, 0., 1.), 2.3))*(1. - .22*pow(clamp((-f - .80)/.2, 0., 1.), 2.));
  float d = abs(vL.y) - w; d = max(d, abs(vL.x) - L);                       // yaklaşık uzaklık
  float ring = exp(-max(d, 0.)/1.25)*smoothstep(-2.2, -.4, d);
  float foam = ring*(.30 + .35*min(sp, 1.));
  float back = L - vL.x;                                                      // baştan geriye uzaklık
  float bow = exp(-pow((d - back*.05*min(sp, 1.))/(1.0 + back*.035), 2.))*exp(-max(back, 0.)/(L*.42 + 5.))*smoothstep(-6., 0., back);
  foam += bow*1.25*sp*sp; foam += exp(-max(d, 0.)/2.2)*sp*.34*smoothstep(L*1.1, -L, vL.x)*step(-1.5, d);
  gl_FragColor = vec4(0., 0., foam*vI.w, exp(-max(d, 0.)/5.)*.45*vI.w);
}`;

export function createWakes(renderer, hdrType, rect, res) {
  const add = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, depthTest: false, depthWrite: false, transparent: true, toneMapped: false, side: THREE.DoubleSide };
  const mk = (r) => new THREE.WebGLRenderTarget(r, Math.round(r * rect.h / rect.w), { type: hdrType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false });
  let rt = mk(res);
  const data = new Float32Array(K * MAX * 2 * 4), tex = new THREE.DataTexture(data, K, MAX * 2, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.needsUpdate = true;
  const u = { uTrail: { value: tex }, uRect: { value: new THREE.Vector4(rect.x, rect.z, 1 / rect.w, 1 / rect.h) }, uTime: { value: 0 }, uLife: { value: LIFE } };

  // Şerit ağı: her yuvada K nokta × 5 yan köşe
  const LAT = [-1, -.4, 0, .4, 1], a = [], idx = [];
  for (let s = 0; s < MAX; s++) for (let i = 0; i < K; i++) for (const l of LAT) a.push(s, i, l);
  for (let s = 0; s < MAX; s++) for (let i = 0; i < K - 1; i++) for (let j = 0; j < 4; j++) { const o = (s * K + i) * 5 + j; idx.push(o, o + 1, o + 5, o + 1, o + 6, o + 5); }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('aR', new THREE.Float32BufferAttribute(a, 3)); rg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(a.length), 3)); rg.setIndex(idx);
  const ribbon = new THREE.Mesh(rg, new THREE.ShaderMaterial({ uniforms: u, vertexShader: RIBBON_VERT, fragmentShader: PATTERN, ...add }));
  const hg = new THREE.InstancedBufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); hg.setIndex([0, 1, 2, 0, 2, 3]);
  const aHull = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4), aInfo = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  aHull.setUsage(THREE.DynamicDrawUsage); aInfo.setUsage(THREE.DynamicDrawUsage); hg.setAttribute('aHull', aHull); hg.setAttribute('aInfo', aInfo); hg.instanceCount = 0;
  const hulls = new THREE.Mesh(hg, new THREE.ShaderMaterial({ uniforms: u, vertexShader: HULL_VERT, fragmentShader: HULL_FRAG, ...add }));
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); ribbon.frustumCulled = hulls.frustumCulled = false; scene.add(ribbon, hulls);

  const slots = Array.from({ length: MAX }, (_, i) => ({ i, id: null, live: false, n: 0, x: 0, z: 0, ry: 0, len: 0, beam: 0, speed: 0, vis: 0, travel: 0, last: -99, foam: 0 }));
  const map = new Map(); let now = 0, active = 0;
  const row = (s) => s.i * 2 * K * 4;

  function reset(s, bx, bz) { // bütün noktaları başa topla
    const o = row(s); for (let i = 0; i < K; i++) { const q = o + i * 4; data[q] = bx - Math.cos(s.ry) * i * .01; data[q + 1] = bz + Math.sin(s.ry) * i * .01; data[q + 2] = -1e4; data[q + 3] = i * .01; const r = q + K * 4; data[r] = 0; data[r + 1] = s.beam; data[r + 2] = s.len; data[r + 3] = 1; }
    s.travel = 0; s.n = 0;
  }
  return {
    get texture() { return rt.texture; }, u, rect, MAX,
    set(id, o) {
      let s = map.get(id);
      if (!s) { s = slots.find((q) => q.id === null); if (!s) return false; s.id = id; s.live = true; s.x = o.x; s.z = o.z; s.ry = o.ry || 0; s.len = o.len; s.beam = o.beam; s.speed = o.speed || 0; s.foam = 0; map.set(id, s); reset(s, s.x + Math.cos(s.ry) * s.len * .5, s.z - Math.sin(s.ry) * s.len * .5); s.last = now; return true; }
      s.x = o.x; s.z = o.z; s.ry = o.ry || 0; s.len = o.len; s.beam = o.beam; s.speed = Math.abs(o.speed || 0); s.live = true; s.last = now;
      const c = Math.cos(s.ry), n = -Math.sin(s.ry), bx = s.x + c * s.len * .5, bz = s.z + n * s.len * .5, q = row(s);
      const dx = bx - data[q], dz = bz - data[q + 1], step = Math.hypot(dx, dz);
      if (step > Math.max(90, s.len)) { reset(s, bx, bz); return true; }         // ışınlanma
      // Baş noktası canlı; aralık dolunca sabitlenir. Geri giderken yeni nokta eklenmez.
      const gap = Math.max(4, s.len * .05), hx = bx - data[q + 4], hz = bz - data[q + 5], fwd = hx * c + hz * n;
      data[q] = bx; data[q + 1] = bz; data[q + 2] = now; const r = q + K * 4; data[r] = s.speed; data[r + 1] = s.beam; data[r + 2] = s.len;
      if (fwd > gap) { data.copyWithin(q + 4, q, q + (K - 1) * 4); data.copyWithin(r + 4, r, r + (K - 1) * 4); s.n = Math.min(K, s.n + 1); }
      return true;
    },
    remove(id) { const s = map.get(id); if (s) { s.live = false; map.delete(id); s.id = '\u0000gone'; s.last = now; } },
    setResolution(r) { if (r === rt.width) return; rt.dispose(); rt = mk(r); },
    update(t, dt) {
      now = t; u.uTime.value = t; let n = 0; active = 0;
      for (const s of slots) {
        if (s.id === null) continue;
        s.foam += ((s.live ? 1 : 0) - s.foam) * Math.min(1, dt * 2);
        if (!s.live && now - s.last > LIFE) { s.id = null; const o = row(s) + K * 4; for (let i = 0; i < K; i++) data[o + i * 4 + 3] = 0; continue; }
        // yol uzaklıklarını baştan geriye topla
        const o = row(s); let d = 0; data[o + 3] = 0;
        for (let i = 1; i < K; i++) { const q = o + i * 4; d += Math.hypot(data[q] - data[q - 4], data[q + 1] - data[q - 3]); data[q + 3] = d; }
        if (!s.live && s.foam < .02) { active++; continue; }
        const q = n * 4, A = aHull.array, B = aInfo.array; A[q] = s.x; A[q + 1] = s.z; A[q + 2] = Math.cos(s.ry); A[q + 3] = -Math.sin(s.ry); B[q] = s.len; B[q + 1] = s.beam; B[q + 2] = s.live ? s.speed : 0; B[q + 3] = s.foam; n++; active++;
      }
      hg.instanceCount = n; if (n) { aHull.needsUpdate = aInfo.needsUpdate = true; } if (active) tex.needsUpdate = true;
      ribbon.visible = active > 0; hulls.visible = n > 0;
    },
    render() { const c = renderer.getClearColor(_c), al = renderer.getClearAlpha(); renderer.setClearColor(0, 0); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam); renderer.setClearColor(c, al); },
    dispose() { rt.dispose(); tex.dispose(); rg.dispose(); hg.dispose(); ribbon.material.dispose(); hulls.material.dispose(); },
  };
}
const _c = new THREE.Color();
