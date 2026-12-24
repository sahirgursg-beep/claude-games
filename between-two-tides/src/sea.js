// Çizgi film denizi: düz bir düzlem üstünde boyanmış derinlik bantları, ağ gibi ışık desenleri, kısa dalga çizgileri,
// kıyıda ve gemi izinde keskin kenarlı köpük. Dalga geometrisi yoktur; gemiler hafifçe salınır.
import * as THREE from 'three';
import { LOOK_GLSL, lookUniforms } from './look.js';
import { YARD, YARD_GLSL, SHADOW_GLSL } from './env-util.js';
export const WIND = { x: .47, z: -.883 };

// Deniz tabanı haritası: R kot, G en yakın karaya/duvara uzaklık (m)
const WET = 1.7;
function makeBed(rect, step) {
  const nx = Math.round(rect.w / step), nz = Math.round(rect.h / step), n = nx * nz, h = new Float32Array(n).fill(-14), data = new Uint16Array(n * 4), hf = THREE.DataUtils.toHalfFloat, tex = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType); tex.minFilter = tex.magFilter = THREE.LinearFilter;
  const ox = new Int16Array(n), oz = new Int16Array(n);
  return { rect, tex, sample(fn, reg) {
    const i0 = reg ? Math.max(0, Math.floor((reg.x0 - rect.x) / step)) : 0, i1 = reg ? Math.min(nx - 1, Math.ceil((reg.x1 - rect.x) / step)) : nx - 1, j0 = reg ? Math.max(0, Math.floor((reg.z0 - rect.z) / step)) : 0, j1 = reg ? Math.min(nz - 1, Math.ceil((reg.z1 - rect.z) / step)) : nz - 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const y = fn(rect.x + (i + .5) * step, rect.z + (j + .5) * step); h[j * nx + i] = Number.isFinite(y) ? Math.max(-40, Math.min(40, y)) : -14; }
    // 8 komşulu işaretli uzaklık (iki geçiş)
    for (let g = 0; g < n; g++) { ox[g] = oz[g] = h[g] > WET ? 0 : 999; } const D = (g) => ox[g] * ox[g] + oz[g] * oz[g], rel = (g, q, dx, dz) => { const a = ox[q] + dx, b = oz[q] + dz; if (a * a + b * b < D(g)) { ox[g] = a; oz[g] = b; } };
    for (let j = 0; j < nz; j++) { for (let i = 0; i < nx; i++) { const g = j * nx + i; if (i) rel(g, g - 1, 1, 0); if (j) { rel(g, g - nx, 0, 1); if (i) rel(g, g - nx - 1, 1, 1); if (i < nx - 1) rel(g, g - nx + 1, 1, 1); } } for (let i = nx - 2; i >= 0; i--) { const g = j * nx + i; rel(g, g + 1, 1, 0); } }
    for (let j = nz - 1; j >= 0; j--) { for (let i = nx - 1; i >= 0; i--) { const g = j * nx + i; if (i < nx - 1) rel(g, g + 1, 1, 0); if (j < nz - 1) { rel(g, g + nx, 0, 1); if (i < nx - 1) rel(g, g + nx + 1, 1, 1); if (i) rel(g, g + nx - 1, 1, 1); } } for (let i = 1; i < nx; i++) { const g = j * nx + i; rel(g, g - 1, 1, 0); } }
    for (let g = 0; g < n; g++) { data[g * 4] = hf(h[g]); data[g * 4 + 1] = hf(Math.min(90, Math.sqrt(D(g)) * step)); } tex.needsUpdate = true;
  } };
}
const VERT = /* glsl */`varying vec3 vW; void main(){ vW = (modelMatrix*vec4(position, 1.)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vW, 1.); }`;
const FRAG = (q) => /* glsl */`
precision highp float; precision highp sampler2DShadow; varying vec3 vW;
uniform sampler2D uBed, uNoise, uWake; uniform vec4 uBedR, uWakeR; uniform float uTime, uSeaY, uWind, uStorm, uRain, uNight, uPx; uniform vec3 uTint; uniform float uCut;
uniform sampler2DShadow uShMap; uniform mat4 uShMat; uniform vec2 uShSize; uniform float uShOn;
${LOOK_GLSL}
${YARD_GLSL}
${SHADOW_GLSL(q === 0)}
float h2(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
// Kısa dalga çizgileri: her hücrede yavaşça beliren küçük bir yay
float dashes(vec2 p, float cell, float den, float t){
  vec2 g = floor(p/cell); float s = 0.; for (int j = 0; j <= 1; j++) for (int i = 0; i <= 1; i++) { vec2 c = g + vec2(i, j) - step(fract(p/cell), vec2(.5)); float r = h2(c), r2 = h2(c + 7.7); if (r > den) continue;
    vec2 o = (c + .5 + (vec2(r2, h2(c + 3.1)) - .5)*.7)*cell, d = p - o; float ph = fract(t*(.05 + .04*r2) + r2*9.), life = smoothstep(0., .25, ph)*smoothstep(1., .6, ph); d.x -= (ph - .5)*cell*.16;
    float L = cell*(.16 + .13*r2)*life; float y = d.y + d.x*d.x/(cell*1.15); float w = cell*.017*life + .02; s = max(s, smoothstep(w + uPx, w - uPx*.4, abs(y))*smoothstep(L, L*.72, abs(d.x))*life); } return s; }
void main(){
  if (vW.x > uCut) discard;
  vec2 p = vW.xz; vec2 iso = vec2(p.x - p.y, p.x + p.y)*.70711;                    // ekrana göre yatay ve dikey eksen
  vec4 bed = texture2D(uBed, (p - uBedR.xy)*uBedR.zw); float shore = bed.g, dep = max(uSeaY - bed.r, 0.);
  float n1 = texture2D(uNoise, p*.0031 + uTime*vec2(.0009, .0006)).r, n2 = texture2D(uNoise, p*.0094 - uTime*vec2(.0016, -.0011)).g, n3 = texture2D(uNoise, p*.0007).r;
  float dd = dep + (n1 - .5)*3.2 + (n2 - .5)*1.6;
  vec3 c0 = vec3(.600, .900, .700), c1 = vec3(.170, .690, .560), c2 = vec3(.035, .470, .435), c3 = vec3(.010, .300, .330), c4 = vec3(.006, .205, .262);
  vec3 c = mix(c0, c1, smoothstep(.5, 2.4, dd)); c = mix(c, c2, smoothstep(3.0, 6.2, dd)); c = mix(c, c3, smoothstep(8.0, 12.5, dd + (n3 - .5)*5.)); c = mix(c, c4, smoothstep(13., 20., dd + (n3 - .5)*9.));
  c = mix(c, c1, .30*smoothstep(26., 0., shore + (n2 - .5)*16.));                 // kıyıya ve rıhtıma yakın su daha aydınlık
  // ışık ağı
  float w1 = texture2D(uNoise, p*.0125 + uTime*vec2(.0042, .0021)).b, w2 = texture2D(uNoise, p*.0125*1.31 - uTime*vec2(.0033, .0038)).b; float net = smoothstep(.42, .78, w1*w2*1.9 + (n1 - .5)*.35);
  c += c1*net*(.34*smoothstep(12., 1., dep) + .085)*(1. - uStorm*.5);
  float deepB = smoothstep(.44, .40, n1)*smoothstep(2., 7., dep); c = mix(c, c*vec3(.72, .86, .93), deepB*.55);        // koyu fırça lekeleri
  // gölge ve ışık
  float sh = 1.; if (uShOn > .5) { vec4 s = uShMat*vec4(vW + vec3(0., .15, 0.), 1.); sh = envShadow(uShMap, uShSize, s.xyz/s.w); }
  vec2 cu = (p + vec2(uLkCloud[0], uLkCloud[1]))*.00105; sh *= 1. - smoothstep(.50, .64, texture2D(uLkNoise, cu).r)*uLkCloud[2]*1.7;
  vec3 col = c*uTint*mix(vec3(.50, .55, .74), vec3(1.), sh);
  // köpük
  vec4 wk = texture2D(uWake, (p - uWakeR.xy)*uWakeR.zw); float nf = texture2D(uNoise, p*.030 + uTime*vec2(.006, -.004)).b, nb = texture2D(uNoise, p*.052 - uTime*vec2(.004, .003)).g;
  float wf = wk.b*1.15 + (nf - .5)*.62*smoothstep(.02, .3, wk.b); float foam = smoothstep(.40, .47, wf), soft = smoothstep(.13, .30, wk.b + (nb - .5)*.3);
  float ed = shore + (nb - .5)*2.6, tw = sin(uTime*.55 + n1*14.)*.55; foam = max(foam, smoothstep(1.9 + tw + uPx, 1.5 + tw, ed)*step(.05, shore));
  float ring = abs(ed - (4.6 + 1.5*sin(uTime*.42 + n1*11.))) - .34; float beach = smoothstep(4.5, 1.5, dep)*step(.6, dep); foam = max(foam, smoothstep(uPx, -uPx, ring)*smoothstep(.40, .55, nf)*(.35 + .65*beach));
  float dsh = dashes(iso*vec2(1., 1.), 34., .52 + uWind*.3, uTime)*(.55 + .45*sh); dsh = max(dsh, dashes(iso + 13.7, 17., .16 + uWind*.42 + uStorm*.3, uTime*1.3)*.7); dsh *= smoothstep(6., 16., shore)*(1. - soft);
  vec3 white = mix(vec3(.60, .70, .90), vec3(1., .99, .96), sh)*mix(vec3(1.), uTint, .75);
  col = mix(col, white*.55 + col*.62, soft*.55); col = mix(col, white, clamp(foam, 0., 1.)*.96); col = mix(col, white, dsh*.62);
  // güneş kıvılcımı
  vec2 sg = floor(iso/9.), sf = fract(iso/9.) - .5; float sr = h2(sg), sp = pow(max(0., sin(uTime*(.7 + sr) + sr*40.)), 18.); vec2 sq = abs(sf - (vec2(h2(sg + 1.3), h2(sg + 5.1)) - .5)*.6)*9.; float star = smoothstep(.9, 0., sq.x*5. + sq.y*1.1) + smoothstep(.9, 0., sq.y*5. + sq.x*1.1);
  col += LK3(uLkSun)*star*sp*step(.86, sr)*sh*(1. - uStorm)*.9*(1. - soft);
  // saha projektörleri suda ılık lekeler bırakır
  if (uEnvYardP.x > .001) { vec3 y = envYard(vec3(p.x + (n2 - .5)*10., uEnvYardP.y, p.y - 20.), vec3(0., 1., 0.)); float br = smoothstep(.45, .62, texture2D(uNoise, iso*vec2(.004, .030) + uTime*vec2(0., .012)).g); col += y*(.10 + .55*br)*smoothstep(75., 0., shore); }
  if (uRain > .01) { vec2 rg = floor(p/5.), rf = fract(p/5.) - .5; float rr = h2(rg + floor(uTime*1.7 + h2(rg)*9.)), rt = fract(uTime*1.7 + h2(rg)*9.); float rd = abs(length(rf) - rt*.42); col = mix(col, white, smoothstep(.05, .01, rd)*(1. - rt)*step(1. - uRain*.7, rr)*.5); }
  gl_FragColor = vec4(lookMist(col, vW), 1.);
}`;
const blank = () => { const t = new THREE.DepthTexture(1, 1); t.compareFunction = THREE.LessEqualCompare; t.magFilter = t.minFilter = THREE.LinearFilter; return t; };
export function createSea(noiseTex, wakes) {
  const bed = makeBed({ x: -1000, z: -420, w: 2000, h: 1240 }, 2.5), V4 = (...a) => new THREE.Vector4(...a);
  const u = lookUniforms({ uBed: { value: bed.tex }, uBedR: { value: V4(bed.rect.x, bed.rect.z, 1 / bed.rect.w, 1 / bed.rect.h) }, uNoise: { value: noiseTex }, uWake: { value: null }, uWakeR: wakes.u.uRect, uTime: { value: 0 }, uSeaY: { value: 0 }, uWind: { value: 0 }, uStorm: { value: 0 }, uRain: { value: 0 }, uNight: { value: 0 }, uPx: { value: .3 }, uCut: { value: 1e6 }, uTint: { value: new THREE.Vector3(1, 1, 1) },
    uShMap: { value: blank() }, uShMat: { value: new THREE.Matrix4() }, uShSize: { value: new THREE.Vector2(2048, 2048) }, uShOn: { value: 0 }, uEnvYard: { value: YARD.tex }, uEnvYardP: { value: YARD.P }, uEnvYardR: { value: YARD.R } });
  const g = new THREE.PlaneGeometry(6000, 6000); g.rotateX(-Math.PI / 2); const mesh = new THREE.Mesh(g, null); mesh.name = 'sea'; mesh.frustumCulled = false; mesh.raycast = () => {}; let q0 = null;
  return { mesh, u, bed, setBed(fn, reg) { bed.sample(fn, reg); },
    setQuality(q) { if (q === q0) return; q0 = q; mesh.material?.dispose(); mesh.material = new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG(q === 'low' ? 0 : 1), toneMapped: false }); },
    waveAt(x, z, t) { return (Math.sin(x * .045 + t * .9) * .5 + Math.sin(z * .06 - t * 1.13 + 1.7) * .5) * (.12 + u.uWind.value * .3 + u.uStorm.value * 1.1); },
    update(t, st, tint) { u.uTime.value = t % 7200; u.uSeaY.value = mesh.position.y = st.tide; u.uWind.value = st.wind; u.uStorm.value = st.storm; u.uRain.value = st.rain; u.uTint.value.set(tint[0], tint[1], tint[2]); u.uWake.value = wakes.texture; } };
}
