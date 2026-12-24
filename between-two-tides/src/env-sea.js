// Deniz: ekrana yansıtılmış ızgara (ufka kadar, kenarsız), JS ile ortak büyük dalgalar, her karede üretilen
// döşenebilir dalga tayfı (gerçek yayılma hızlarıyla), derinliğe göre renk, kıyı/rıhtım köpüğü, gemi izi, gölge, yansıma.
import * as THREE from 'three';
import { fsMaterial, drawPass, FOG, FOG_GLSL, SHADOW_GLSL, YARD, YARD_GLSL } from './env-util.js';
import { SKYMAP_PARS } from './env-sky.js';
import { rng } from './kit.js';

// Rüzgâr lodostan eser: dalgalar açık denizden rıhtıma yürür
export const WIND = { x: .47, z: -.883 };
const WA = Math.atan2(WIND.z, WIND.x), TAU = Math.PI * 2;
const BIG = [ // [açı sapması, dalga boyu, diklik]
  [.05, 63, .0017], [.55, 44, .0021], [-.46, 31, .0025], [1.02, 20.3, .0027], [-.95, 14.1, .0027], [.27, 9.6, .0026],
].map(([a, l, s]) => ({ kx: Math.cos(WA + a) * TAU / l, kz: Math.sin(WA + a) * TAU / l, w: Math.sqrt(9.81 * TAU / l), a: s * l, l }));
const NB = BIG.length;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Liman içi korunaklı, açık deniz dalgalı. GLSL'deki shelter() ile birebir aynı.
const shelter = (x, z) => .30 + .70 * smooth(300, 1500, Math.hypot(x * .72, z - 40));

const SPEC_FRAG = (n) => /* glsl */`
varying vec2 vUv; uniform vec4 uA[${n}], uB[${n}];
void main(){ vec4 s = vec4(0.);
  for (int i = 0; i < ${n}; i++) { s.xy += normalize(uA[i].xy)*uA[i].z*cos(dot(uA[i].xy, vUv) + uA[i].w); s.zw += normalize(uB[i].xy)*uB[i].z*cos(dot(uB[i].xy, vUv) + uB[i].w); }
  gl_FragColor = SPEC_OUT; }`;

const COMMON = /* glsl */`
uniform float uTime, uSeaY; uniform vec4 uBig[${NB}]; uniform vec4 uBedA, uBedB; uniform sampler2D uBedTexA, uBedTexB;
float shelter(vec2 p){ return .30 + .70*smoothstep(300., 1500., length(vec2(p.x*.72, p.y-40.))); }
// x: deniz dibi kotu, y: dik duvara uzaklık (en çok 40 m)
vec2 seabed(vec2 p){
  vec2 b = (p - uBedB.xy)*uBedB.zw, a = (p - uBedA.xy)*uBedA.zw;
  vec2 e = abs(a-.5); float k = smoothstep(.5, .485, max(e.x, e.y)); vec2 r = vec2(0.);
  if (k < 1.) { vec2 o = max(abs(b-.5)-.5, 0.); r = textureLod(uBedTexB, clamp(b, 0., 1.), 0.).xy; r = mix(r, vec2(-26., 40.), clamp((o.x+o.y)*6., 0., 1.)); }
  if (k > 0.) r = mix(r, textureLod(uBedTexA, a, 0.).xy, k);
  return r; }`;

const VERT = /* glsl */`
precision highp sampler2D;
uniform vec3 uRX, uRY, uRZ; uniform float uHorizon; uniform vec2 uGrid;
varying vec3 vP; varying vec2 vQ; varying float vH;
${COMMON}
void main(){
  float ny = mix(-1.18, uHorizon, position.y); vec2 n = vec2(position.x*1.12, ny);
  vec3 d = uRZ + uRX*n.x + uRY*n.y; float h = max(cameraPosition.y - uSeaY, .5);
  float dy = min(d.y, -1e-6), t = min(h/-dy, 9e4);
  vec3 p = cameraPosition + d*t; if (t < 8.9e4) p.y = uSeaY;
  vQ = p.xz;
  float gx = t*length(uRX)*2.24/uGrid.x, gz = t*t*length(uRY)*(uHorizon+1.18)/(uGrid.y*h);   // ızgara aralığı: seyrekse dalga söner
  float g = max(gx, min(gz, 1e5)), H = 0.;
  for (int i = 0; i < ${NB}; i++) { float l = 6.28318/length(uBig[i].xy); float k = 1. - smoothstep(l*.16, l*.42, g); if (k > 0.) H += k*uBig[i].z*(exp(sin(dot(uBig[i].xy, vQ) + uBig[i].w) - 1.) - .466)*1.6; }
  float D = uSeaY - seabed(vQ).x; H *= shelter(vQ)*smoothstep(-.3, 5., D);
  vH = H; p.y += H; vP = p;
  gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
  gl_Position.z = min(gl_Position.z, gl_Position.w*.9999995);                                    // uzak düzleme takılmasın
}`;

const FRAG = (q) => /* glsl */`
#define Q ${q}
precision highp sampler2DShadow;
varying vec3 vP; varying vec2 vQ; varying float vH;
uniform sampler2D uSpec, uNoise, uWake; uniform vec4 uWakeR, uLay[4]; uniform vec3 uLayD;
uniform vec3 uLDir, uLCol, uAmb, uHor, uSunHor, uSunSide; uniform vec2 uSunAz; uniform vec4 uFogA; uniform float uFogDens;
uniform float uPx, uWind, uStorm, uRain, uNight, uWhite, uAmpSum;
uniform vec3 uFwdH; uniform vec4 uTone;
uniform sampler2DShadow uShMap; uniform mat4 uShMat; uniform vec2 uShSize; uniform float uShOn;
#if Q > 1
uniform sampler2D uRefl, uReflS; uniform mat4 uReflM; uniform float uReflOn;
#endif
${COMMON}${SKYMAP_PARS}${FOG_GLSL}${SHADOW_GLSL(true)}${YARD_GLSL}
vec2 specA(vec2 p, vec4 l){ vec2 q = vec2(l.x*p.x + l.y*p.y, -l.y*p.x + l.x*p.y); vec2 s = SPEC_A(texture2D(uSpec, q)); float k = inversesqrt(l.x*l.x + l.y*l.y); return vec2(l.x*s.x - l.y*s.y, l.y*s.x + l.x*s.y)*k*l.z; }
vec2 specB(vec2 p, vec4 l){ vec2 q = vec2(l.x*p.x + l.y*p.y, -l.y*p.x + l.x*p.y); vec2 s = SPEC_B(texture2D(uSpec, q)); float k = inversesqrt(l.x*l.x + l.y*l.y); return vec2(l.x*s.x - l.y*s.y, l.y*s.x + l.x*s.y)*k*l.z; }
#if Q > 0
vec3 hash3(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q += dot(q, q.yxz+33.33); return fract((q.xxy+q.yzz)*q.zyx); }
vec2 ripple(vec2 p, float t){ vec2 i = floor(p), f = fract(p)-.5; vec3 h = hash3(i); float a = fract(t*(.8+.5*h.z) + h.x*7.); vec2 r = f - (h.xy-.5)*.4; float l = length(r); float R = a*.46; 
  return r/max(l,.02)*sin(clamp((l-R)*26., -3.14, 3.14))*(1.-a)*(1.-a)*step(l, .5)*step(.35, h.z); }
#endif
void main(){
  vec3 toC = cameraPosition - vP; float dist = length(toC); vec3 V = toC/dist; vec2 p = vQ;
  float fogK = envFogAmount(-toC, cameraPosition, uFogDens, uFogA);
  vec3 fogC = envFogColor(-toC, uHor, uSunHor, uSunAz);
  if (fogK > .996) { gl_FragColor = vec4(fogC, 1.); return; }
  vec2 bed = seabed(p); float D = vP.y - bed.x; float dW = bed.y;
  if (D < -.35) discard;
  float fl = dist*uPx, foot = fl/sqrt(max(V.y, .015));                       // piksel ayak izi (m)
  float sh = shelter(p);

  // --- Yüzey eğimi ---
  vec2 S = vec2(0.); float lost = 0.; vec2 wp = p;
  float shoal = smoothstep(-.3, 5., D);
  for (int i = 0; i < ${NB}; i++) { float k2 = dot(uBig[i].xy, uBig[i].xy), r = exp(-foot*foot*k2*.12), ph = dot(uBig[i].xy, p) + uBig[i].w; float e = uBig[i].z*1.6*sh*shoal; S += uBig[i].xy*(e*r*exp(sin(ph)-1.)*cos(ph)); lost += e*e*k2*.22*(1.-r*r); }
  // Esinti yamaları: pürüzlü ve ayna gibi su yan yana; uzaktan gerçek denizi inandırıcı yapan budur
  vec2 wd = vec2(${WIND.x}, ${WIND.z}), wq = vec2(dot(p, wd), dot(p, vec2(-wd.y, wd.x)));
  float g1 = texture2D(uNoise, wq*vec2(1./2300., 1./1250.) - uLayD.x*vec2(1.,.15)).r, g2 = texture2D(uNoise, wq*vec2(1./760., 1./330.) - uLayD.x*vec2(2.1,-.2) + .37).g;
  float gust = smoothstep(.39, .62, g1*.60 + g2*.40), rough = mix(.36, 1.30, gust);
  rough = mix(rough, 1.15, uStorm*.8); 
  float loc = mix(.72, 1.12, smoothstep(.3, 1., sh))*mix(.35, 1., smoothstep(0., 2.5, D));
  vec4 wk = vec4(0.); { vec2 w = (p - uWakeR.xy)*uWakeR.zw; vec2 e = abs(w-.5); if (max(e.x, e.y) < .5) wk = texture2D(uWake, w)*smoothstep(.5, .47, max(e.x, e.y)); }
  float calm = clamp(wk.a, 0., 1.), ra = rough*loc, small = ra*(1.-calm*.62);
  vec2 sb = specA(p, uLay[2])*ra*(1.-calm*.35);
  #if Q > 0
  sb += specA(p, uLay[3])*ra;
  #endif
  S += sb;
  vec2 s1 = specB(p + sb*9., uLay[1])*small; S += s1;                          // küçük dalgalar büyüklerin sırtında sıkışır: keskin, örtük olmayan doku
  vec2 s0 = specB(p + sb*3. + s1*3.2, uLay[0])*small; S += s0;
  for (int i = 0; i < 4; i++) { float x = foot*uLay[i].w, r = exp(-x*x); float a = uLay[i].z*(i < 2 ? small : ra); lost += a*a*(1.-r*r); }
  S += wk.rg;
  #if Q > 0
  if (uRain > .02) { float f = smoothstep(.55, .12, foot); vec2 r = ripple(p*.62, uTime) + ripple(p*1.13 + 7.7, uTime*1.17); S += r*.20*uRain*f; lost += uRain*uRain*.006*(1.-f*.5); }
  #endif
  // uzakta çok yatık bakışta tek tek dalga görünmez: eğimi yumuşat, kaybolanı pürüze aktar
  vec3 N = normalize(vec3(-S.x, 1., -S.y));
  float nv = dot(N, V); if (nv < .06) { N = normalize(N + V*(.06 - nv)); nv = .06; }
  float sg = sqrt(lost + 1e-5);

  // --- Işık ---
  float shade = 1.;
  if (uShOn > .5) { vec4 c = uShMat*vec4(vP.x - S.x*1.2, vP.y + .3, vP.z - S.y*1.2, 1.); shade = envShadow(uShMap, uShSize, c.xyz/c.w - vec3(0., 0., .0004)); }
  vec3 sunE = uLCol*max(uLDir.y, 0.)*shade, lightD = sunE*.3183 + uAmb, yard = vec3(0.);
  if (uEnvYardP.x > .001) { yard = envYard(vec3(p.x, uEnvYardP.y, p.y - 6.), vec3(0., 1., 0.)); lightD += yard*.32; }

  // --- Su gövdesi ve dip ---
  float off = smoothstep(4., 24., D), Dp = max(D, 0.);
  vec3 body = mix(vec3(.0070, .0530, .0560), vec3(.0026, .0275, .0380), off)*mix(.92, 1.10, g2);
  body *= clamp(1. - .75*dot(S, uLDir.xz)/max(uLDir.y, .38), .5, 1.7); vec3 K = vec3(.50, .135, .118);
  float cv = sqrt(1.-(1.-V.y*V.y)*.565), cl = sqrt(1.-(1.-uLDir.y*uLDir.y)*.565);
  vec3 T = exp(-K*Dp*(1./cv + .55/cl)), T1 = exp(-K*Dp*(1./cv)); T *= smoothstep(15., 7., Dp);
  vec3 sand = vec3(.0);
  if (Dp < 15.) {
    sand = vec3(.600, .535, .410)*(.80 + .36*textureLod(uNoise, p*.021, log2(1. + foot*8.)).g);
    float weed = textureLod(uNoise, p*.0083 + .3, 1.).r; sand = mix(sand, vec3(.09, .15, .11), .55*smoothstep(.52, .68, weed)*smoothstep(.9, 2.8, Dp));   // deniz çayırı lekeleri
    #if Q > 0
    float cz = smoothstep(.05, .9, Dp)*smoothstep(5.5, 1., Dp)*smoothstep(1., .16, foot);                                                       // dipte oynaşan ışık ağı
    if (cz > .01) { vec2 cp = p*.034 + S*.06; float l = log2(1. + foot*17.), c1 = textureLod(uNoise, cp + uTime*vec2(.004,.003), l).b, c2 = textureLod(uNoise, cp*1.31 + .4 - uTime*vec2(.0035,-.004), l).b; sand *= 1. + cz*(min(c1, c2)*1.45 - .32)*shade; }
    #endif
  }
  float wallSh = mix(.50, 1., smoothstep(-.5, 6., dW));                       // rıhtım dibi koyu
  vec3 water = body*lightD*wallSh*(1. - T1) + sand*lightD*T;
  // dalga sırtından süzülen ışık
  float crest = clamp(vH/max(uAmpSum*sh, .05)*1.1 + .1, 0., 1.), back = pow(max(dot(-V.xz, uLDir.xz), 0.), 2.);
  water += vec3(.010, .150, .125)*uLCol*shade*crest*crest*(.05 + .30*back)*clamp(uAmpSum*sh*.6, 0., .55)*smoothstep(1., 4., D);
  water += vec3(.0010, .0088, .0108)*uNight*uTone.y*clamp(1. - 2.6*dot(S, uLDir.xz), .3, 2.2);

  // --- Yansıma ---
  float F = .046 + .954*pow(1.-nv, 4.4*exp(-2.4*sg))/(1. + 18.*sg*sqrt(sg));     // cilalı maket suyu: yansıma gerçeğinden bir tık güçlü
  vec3 R = reflect(-V, N); R.y = abs(R.y) + sg*sg*1.6 + sg*.30*(1.-V.y);
  vec3 sky = skyRefl(R, log2(1. + sg*150.) + .5);
  vec3 refl = sky*mix(.55, 1., smoothstep(-1., 9., dW));
  #if Q > 1
  if (uReflOn > .5) { vec4 c = uReflM*vec4(p.x, uSeaY, p.y, 1.); vec2 uv = c.xy/c.w; vec2 rt = vec2(-uFwdH.z, uFwdH.x);
    // pürüz yansımayı bakış doğrultusunda uzatır: lambalar suda dikey ışık sütunu olur
    vec2 o = vec2(dot(S, rt)*(.05 + .22*V.y), dot(S, uFwdH.xz)*.50)*(.35 + 60./(60.+dist)); float lod = log2(1. + sg*26.);
    vec4 a = texture2D(uReflS, uv + o)*.46 + textureLod(uRefl, uv + o*1.35, lod)*.34 + textureLod(uRefl, uv + o*.5, lod + .5)*.20;
    if (any(isnan(a)) || any(isinf(a))) a = vec4(0.); a = max(a, 0.); a.a = min(a.a, 1.);   // toplamalı ışık düzlemleri alfayı 1'in üstüne iter: kırpılmazsa eksi ışık çıkar
    float ed = smoothstep(0., .03, min(min(uv.x, 1.-uv.x), min(uv.y, 1.-uv.y)));
    a *= ed; refl = refl*(1.-a.a) + a.rgb; F = mix(F, min(1., F*1.55 + .05), a.a); }
  #endif
  refl += yard*clamp(.35 + dot(S, normalize(toC.xz))*3.2, 0., 1.6)*.55*(1.-.5*uTone.w);
  vec3 col = water*(1.-F) + refl*F;

  // --- Güneş/ay ışıltısı: eğim olasılığıyla (Cox-Munk) ---
  vec3 Hv = normalize(uLDir + V); vec2 hs = -Hv.xz/max(Hv.y, .05), ds = hs - S; float v2 = lost + .00115 + .0022*uWind;
  float pr = exp(-.5*dot(ds, ds)/v2)/(6.2832*v2), hy = Hv.y*Hv.y; float fh = .022 + .978*pow(1.-max(dot(Hv, V), 0.), 5.);
  float gl = pr*fh/(4.*hy*hy*max(V.y, .08)); gl = min(gl, 7.)/(1. + gl*uNight*1.5);                       // ay ışığı koyu örtü gibi yayılmasın, yakamoz yolu kalsın
  vec3 glint = uLCol*shade*gl*uTone.z;
  float vT = .020 + .035*uWind + .05*uStorm + dot(wk.rg, wk.rg)*2. + lost; glint *= smoothstep(10., 5.5, dot(hs, hs)/vT);   // olağan eğim dağılımının dışında tek başına parlayan piksel olmasın
  col += glint*smoothstep(-.2, .6, D);

  // --- Köpük ---
  vec2 fd = wd*uLayD.y; float lf = smoothstep(.8, 5., foot);
  float la = texture2D(uNoise, (p + S*2.)*.031 - fd*.6).b, lb = texture2D(uNoise, p*.083 + fd*.9 + .21).b, nn = texture2D(uNoise, p*.0125 + .6).g;
  float lace = mix(la*.62 + lb*.38, .46, lf);
  float foam = wk.b*(1.05 + .25*nn);
  // rıhtım duvarı: yalayan ince çizgi
  float lap = .5 + .5*sin(uTime*.9 + nn*21. + p.x*.045), wl = smoothstep(2.9 + 1.7*uWind + 5.*uStorm, .1, dW + (nn-.5)*2.2);
  foam += wl*(.30 + .34*lap + .45*uWind + .7*uStorm)*smoothstep(1.2, 2.5, D);
  // kumsal: kıyıya yürüyen ince bantlar ve sızan kenar
  if (D < 3.2 && dW > 3.) {
    float sw = nn*2.6 + la*.7, ph = D*5.2 + uTime*.52 + sw*1.6; float ln = pow(.5+.5*sin(ph), 5.);
    float surf = 1. + 1.6*uWind + 2.6*uStorm;
    foam += ln*smoothstep(1.5*surf, .10, D)*smoothstep(-.1, .12, D)*(.60 + .22*surf);
    foam += smoothstep(.24 + .12*sin(uTime*.52 + sw*1.6), .02, D)*.62;
  }
  // beyaz başlar
  if (uWhite > .01) {
    vec2 wx = vec2(-wd.y, wd.x); float al = dot(p, wd), ac = dot(p, wx);
    float cr = vH/max(uAmpSum*sh, .05), br = texture2D(uNoise, vec2(al*.029 - uLayD.y*.62, ac*.0105)).g, tr = texture2D(uNoise, vec2(al*.063 - uLayD.y*1.35, ac*.026) + .4).r;
    float e = cr*.36 + br*.60 + tr*.40 + (g2-.5)*.45 - dot(S, wd)*.45, th = 1.10 - .325*uWhite; float w = smoothstep(th, th + .16, e), trail = smoothstep(th - .22, th + .10, e);
    foam += (w*.62 + trail*.36)*uWhite*smoothstep(.25, .75, sh + uStorm*.45);
    float st = texture2D(uNoise, vec2(al*.0045 - uLayD.y*.3, ac*.045)).r; foam += smoothstep(.56, .82, st)*uStorm*.34*(.4+.6*sh); }
  float cov = clamp((foam + lace - 1.)*2.1, 0., 1.); cov = mix(cov, clamp(foam*.62, 0., 1.), lf*.85); cov = max(cov, clamp(foam*.16, 0., .22)*smoothstep(.2,.7,foam));
  vec3 foamC = vec3(.80, .845, .835)*lightD*mix(.75, 1., wallSh)*(1. + .35*uStorm);
  col = mix(col, foamC, cov*.93);
  // savrulan serpinti
  if (uStorm > .25) { float sp = texture2D(uNoise, vec2(dot(p, wd)*.0022 - uLayD.y*3.2, dot(p, vec2(-wd.y, wd.x))*.017)).g; col = mix(col, lightD*.55, smoothstep(.60, .85, sp)*(uStorm-.25)*.42*sh); }

  col = mix(col, fogC, fogK);
  float al = max(smoothstep(-.02, .75, D + (la-.5)*.10), cov*smoothstep(-.12, .05, D));
  gl_FragColor = vec4(any(isnan(col)) ? fogC : max(col, 0.), al);
}`;

// ---------- Deniz dibi örneklemesi ----------
// İnce harita limanı, kaba harita bütün kıyıyı kaplar. Dik duvar kenarları ikiye bölmeyle kesin bulunur;
// karanın altı komşu su derinliğiyle doldurulur ki rıhtım kenarında sahte sığlık çizgisi oluşmasın.
function makeBed(rect, nx, nz) {
  const data = new Uint16Array(nx * nz * 4), hf = THREE.DataUtils.toHalfFloat;
  const tex = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  const h = new Float32Array(nx * nz).fill(-14), f = new Float32Array(nx * nz), w = new Float32Array(nx * nz).fill(40);
  const sx = rect.w / nx, sz = rect.h / nz, X = (i) => rect.x + (i + .5) * sx, Z = (j) => rect.z + (j + .5) * sz;
  const flush = (a0, a1, b0, b1) => { for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) { const g = j * nx + i; data[g * 4] = hf(f[g]); data[g * 4 + 1] = hf(w[g]); } tex.needsUpdate = true; };
  f.fill(-14); flush(0, nx - 1, 0, nz - 1);
  const WET = 1.6, STEEP = 2.2;       // en yüksek su kotu, duvar sayılan kot farkı
  return {
    rect, tex, h, nx, nz,
    at(x, z) { const i = Math.min(nx - 1, Math.max(0, Math.floor((x - rect.x) / sx))), j = Math.min(nz - 1, Math.max(0, Math.floor((z - rect.z) / sz))); return f[j * nx + i]; },
    sample(fn, reg) {
      const i0 = reg ? Math.max(0, Math.floor((reg.x0 - rect.x) / sx) - 1) : 0, i1 = reg ? Math.min(nx - 1, Math.ceil((reg.x1 - rect.x) / sx) + 1) : nx - 1;
      const j0 = reg ? Math.max(0, Math.floor((reg.z0 - rect.z) / sz) - 1) : 0, j1 = reg ? Math.min(nz - 1, Math.ceil((reg.z1 - rect.z) / sz) + 1) : nz - 1;
      if (i0 > i1 || j0 > j1) return;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const y = fn(X(i), Z(j)); h[j * nx + i] = Number.isFinite(y) ? Math.max(-60, Math.min(60, y)) : -14; }
      // duvar uzaklığı ve dolgu: pencere 40 m genişletilir
      const mx = Math.ceil(42 / sx), mz = Math.ceil(42 / sz), a0 = Math.max(0, i0 - mx), a1 = Math.min(nx - 1, i1 + mx), b0 = Math.max(0, j0 - mz), b1 = Math.min(nz - 1, j1 + mz), W = a1 - a0 + 1, Hh = b1 - b0 + 1;
      const px = new Float32Array(W * Hh).fill(1e6), pz = new Float32Array(W * Hh).fill(1e6);        // en yakın duvar noktası
      const ax = new Int32Array(W * Hh).fill(-1);                                                       // en yakın su hücresi (dolgu için)
      const cut = (xa, za, xb, zb, aw) => { let lo = 0, hi = 1; for (let n = 0; n < 6; n++) { const m = (lo + hi) / 2; ((fn(xa + (xb - xa) * m, za + (zb - za) * m) > WET) === aw) ? lo = m : hi = m; } return (lo + hi) / 2; };
      for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) {
        const q = (j - b0) * W + i - a0, y = h[j * nx + i], land = y > WET; if (!land) ax[q] = j * nx + i;
        for (let d = 0; d < 2; d++) {
          const ii = i + (d === 0 ? 1 : 0), jj = j + (d === 1 ? 1 : 0); if (ii > a1 || jj > b1) continue;
          const y2 = h[jj * nx + ii]; if ((y2 > WET) === land || Math.abs(y - y2) < STEEP + Math.max(sx, sz) * .32) continue;
          const t = cut(X(i), Z(j), X(ii), Z(jj), land), cx = X(i) + (X(ii) - X(i)) * t, cz = Z(j) + (Z(jj) - Z(j)) * t, q2 = (jj - b0) * W + ii - a0;
          for (const k of [q, q2]) { const kx = k === q ? X(i) : X(ii), kz = k === q ? Z(j) : Z(jj); if (Math.hypot(cx - kx, cz - kz) < Math.hypot(px[k] - kx, pz[k] - kz)) { px[k] = cx; pz[k] = cz; } }
        }
      }
      const relax = (q, i, j, r) => {
        const x = X(i), z = Z(j); if (Math.hypot(px[r] - x, pz[r] - z) < Math.hypot(px[q] - x, pz[q] - z)) { px[q] = px[r]; pz[q] = pz[r]; }
        if (h[j * nx + i] > WET && ax[r] >= 0) { if (ax[q] < 0) ax[q] = ax[r]; else { const n = ax[r], m = ax[q], D = (c) => Math.hypot(X(c % nx) - x, Z((c / nx) | 0) - z); if (D(n) < D(m)) ax[q] = n; } }
      };
      for (let j = 0; j < Hh; j++) { for (let i = 0; i < W; i++) { const q = j * W + i; if (i) relax(q, i + a0, j + b0, q - 1); if (j) { relax(q, i + a0, j + b0, q - W); if (i) relax(q, i + a0, j + b0, q - W - 1); if (i < W - 1) relax(q, i + a0, j + b0, q - W + 1); } } for (let i = W - 2; i >= 0; i--) relax(j * W + i, i + a0, j + b0, j * W + i + 1); }
      for (let j = Hh - 1; j >= 0; j--) { for (let i = W - 1; i >= 0; i--) { const q = j * W + i; if (i < W - 1) relax(q, i + a0, j + b0, q + 1); if (j < Hh - 1) { relax(q, i + a0, j + b0, q + W); if (i < W - 1) relax(q, i + a0, j + b0, q + W + 1); if (i) relax(q, i + a0, j + b0, q + W - 1); } } for (let i = 1; i < W; i++) relax(j * W + i, i + a0, j + b0, j * W + i - 1); }
      for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
        const q = j * W + i, g = (j + b0) * nx + i + a0, x = X(i + a0), z = Z(j + b0), dw = Math.min(40, Math.hypot(px[q] - x, pz[q] - z)), land = h[g] > WET;
        w[g] = land ? -Math.min(dw, 8) : dw; if (dw > 39) w[g] = 40;
        f[g] = land && dw < 12 && ax[q] >= 0 ? h[ax[q]] : h[g];
      }
      flush(a0, a1, b0, b1);
    },
  };
}

// Gölge haritası hazır olana dek bağlanan boş derinlik dokusu (örnekleyici türü uyuşsun)
function blankShadow() { const d = new THREE.DepthTexture(1, 1); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; d.needsUpdate = true; return d; }

// Kalite: ızgara boyu, tayf boyu ve dalga sayısı
export const SEA_Q = { low: { q: 0, gx: 96, gy: 90, spec: 128, n: 14 }, mid: { q: 1, gx: 160, gy: 150, spec: 256, n: 22 }, high: { q: 2, gx: 224, gy: 210, spec: 256, n: 28 } };

export function createSea(renderer, sky, noiseTex, wakes, hdrType, ldr) {
  const V4 = () => new THREE.Vector4(), V3 = () => new THREE.Vector3();
  const bedA = makeBed({ x: -512, z: -260, w: 1024, h: 512 }, 512, 256), bedB = makeBed({ x: -2600, z: -1900, w: 5200, h: 4200 }, 400, 320);
  const u = {
    uTime: { value: 0 }, uSeaY: { value: 0 }, uBig: { value: BIG.map(V4) }, uBedA: { value: V4().set(bedA.rect.x, bedA.rect.z, 1 / bedA.rect.w, 1 / bedA.rect.h) }, uBedB: { value: V4().set(bedB.rect.x, bedB.rect.z, 1 / bedB.rect.w, 1 / bedB.rect.h) }, uBedTexA: { value: bedA.tex }, uBedTexB: { value: bedB.tex },
    uRX: sky.u.uRX, uRY: sky.u.uRY, uRZ: sky.u.uRZ, uHorizon: { value: 1 }, uGrid: { value: new THREE.Vector2(160, 150) },
    uSpec: { value: null }, uNoise: { value: noiseTex }, uWake: { value: null }, uWakeR: wakes.u.uRect, uLay: { value: [V4(), V4(), V4(), V4()] }, uLayD: { value: V3() },
    uLDir: { value: V3().set(0, 1, 0) }, uLCol: { value: V3() }, uAmb: { value: V3() }, uHor: sky.u.uHor, uSunHor: sky.u.uSunHor, uSunSide: { value: V3() }, uSunAz: sky.u.uSunAz, uFogA: { value: FOG.A }, uFogDens: { value: 1e-4 },
    uPx: { value: .001 }, uWind: { value: 0 }, uStorm: { value: 0 }, uRain: { value: 0 }, uNight: { value: 0 }, uWhite: { value: 0 }, uAmpSum: { value: .3 }, uFwdH: { value: V3() }, uTone: { value: V4().set(1, 1, 1, 1) },
    uShMap: { value: blankShadow() }, uShMat: { value: new THREE.Matrix4() }, uShSize: { value: new THREE.Vector2(2048, 2048) }, uShOn: { value: 0 },
    uRefl: { value: null }, uReflS: { value: null }, uReflM: { value: new THREE.Matrix4() }, uReflOn: { value: 0 }, uSkyMap: { value: sky.map.texture }, uEnvYard: { value: YARD.tex }, uEnvYardP: { value: YARD.P }, uEnvYardR: { value: YARD.R },
  };
  const mesh = new THREE.Mesh(); mesh.frustumCulled = false; mesh.renderOrder = -1000; mesh.raycast = () => {}; mesh.name = 'envSea'; mesh.matrixAutoUpdate = false;
  let spec = null, specMat = null, specU = null, quality = null, cfg = SEA_Q.mid, sets = null;
  const DEC = ldr ? ['((x).xy*6.-3.)', '((x).zw*6.-3.)', 's/6.+.5'] : ['(x).xy', '(x).zw', 's'];

  // Dalga tayfı: tam sayı dalga vektörleri (döşenir), yöne göre dağılım, ω = sqrt(gk)
  function makeSet(n, seed, lo, hi, spread, L) {
    const R = rng(seed), out = [], used = new Set(); let sum = 0;
    for (let i = 0; i < n; i++) {
      const f = (i + R()) / n; let kx, kz, tr = 0;
      do { const m = lo * Math.pow(hi / lo, f), g = (R() + R() + R() - 1.5) / 1.5 * spread; kx = Math.round(Math.cos(g) * m); kz = Math.round(Math.sin(g) * m); } while (((!kx && !kz) || used.has(kx + ',' + kz)) && tr++ < 30);
      used.add(kx + ',' + kz); const k = Math.hypot(kx, kz) || 1, a = Math.pow(k, -.18) * (.7 + .6 * R()); sum += a * a / 2;
      out.push({ kx: kx * TAU, kz: kz * TAU, a, w: Math.sqrt(9.81 * TAU * k / L), p: R() * TAU });
    }
    for (const w of out) w.a /= Math.sqrt(sum); return out;
  }
  function setQuality(name) {
    if (quality === name) return; quality = name; cfg = SEA_Q[name];
    const g = new THREE.BufferGeometry(), P = [], I = [], { gx, gy } = cfg;
    for (let j = 0; j <= gy; j++) for (let i = 0; i <= gx; i++) P.push(i / gx * 2 - 1, j / gy, 0);
    for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) { const a = j * (gx + 1) + i, b = a + 1, c = a + gx + 1; I.push(a, b, c, b, c + 1, c); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); mesh.geometry?.dispose(); mesh.geometry = g; u.uGrid.value.set(gx, gy);
    mesh.material?.dispose?.();
    mesh.material = new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG(cfg.q), transparent: true, depthWrite: true, toneMapped: false, side: THREE.DoubleSide, defines: { 'SPEC_A(x)': DEC[0], 'SPEC_B(x)': DEC[1] } });
    spec?.dispose(); specMat?.dispose();
    spec = new THREE.WebGLRenderTarget(cfg.spec, cfg.spec, { type: hdrType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    spec.texture.anisotropy = name === 'low' ? 2 : 6;
    sets = [makeSet(cfg.n, 11, 2, 21, 1.35, 61), makeSet(cfg.n, 47, 2, 22, 2.3, 11)];
    specU = { uA: { value: sets[0].map((w) => V4().set(w.kx, w.kz, w.a, 0)) }, uB: { value: sets[1].map((w) => V4().set(w.kx, w.kz, w.a, 0)) } };
    specMat = fsMaterial(SPEC_FRAG(cfg.n), specU, { defines: { SPEC_OUT: DEC[2] } }); u.uSpec.value = spec.texture;
  }

  const amps = new Float32Array(NB); let ampSum = 0, curT = -1; const ph = new Float64Array(NB);
  // Katmanlar: [döşeme boyu, sapma açısı, sakin eğim, rüzgârla artış]
  const LAY = [[6.7, .35, .062, .070], [22.7, -.42, .068, .072], [58, .12, .052, .060], [139, -.62, .026, .036]];
  function phases(t) { if (t === curT) return; curT = t; for (let i = 0; i < NB; i++) ph[i] = -((BIG[i].w * t) % TAU); }

  return {
    mesh, u, get spec() { return spec; }, setQuality, bedA, bedB,
    setBed(fn, reg) { bedA.sample(fn, reg); bedB.sample(fn, reg); },
    // Oyunun gemileri yüzdürmesi için aynı dalgaların ucuz kopyası (deniz kotuna göre fark)
    waveAt(x, z, t) {
      let same = t === undefined || t === curT, h = 0;
      for (let i = 0; i < NB; i++) { const w = BIG[i], p = same ? ph[i] : -((w.w * t) % TAU); h += amps[i] * (Math.exp(Math.sin(w.kx * x + w.kz * z + p) - 1) - .466) * 1.6; }
      return h * shelter(x, z);
    },
    update(t, st) {
      const drive = .32 + st.wind * 1.15 + st.storm * 3.3; ampSum = 0; phases(t);
      for (let i = 0; i < NB; i++) { const w = BIG[i]; amps[i] = w.a * drive * (i < 3 ? 1 + st.storm * .35 : 1); ampSum += amps[i]; u.uBig.value[i].set(w.kx, w.kz, amps[i], ph[i]); }
      u.uAmpSum.value = ampSum * .62;
      for (let i = 0; i < 4; i++) { const l = LAY[i], a = WA + l[1], s = l[2] + l[3] * (st.wind * 1.1 + st.storm * .55); u.uLay.value[i].set(Math.cos(a) / l[0], Math.sin(a) / l[0], s, 9.5 / l[0]); }
      u.uLayD.value.set(t * .0016 * (.5 + st.wind), t * .05 * (.35 + st.wind * 1.6), 0);
      for (let s = 0; s < 2; s++) { const U_ = s ? specU.uB.value : specU.uA.value, W = sets[s]; for (let i = 0; i < W.length; i++) U_[i].w = W[i].p - ((W[i].w * t) % TAU); }
      u.uTime.value = t % 3600; u.uWind.value = st.wind; u.uStorm.value = st.storm; u.uRain.value = st.rain;
      u.uWhite.value = Math.min(1, Math.max(0, st.wind - .48) * 1.3 + st.storm * .85);
      u.uWake.value = wakes.texture;
    },
    renderSpec() { drawPass(renderer, specMat, spec); },
    dispose() { spec?.dispose(); specMat?.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); bedA.tex.dispose(); bedB.tex.dispose(); },
  };
}
