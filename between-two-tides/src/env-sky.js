// Gökyüzü, güneş/ay yolu ve günün renkleri. Renkler güneş yüksekliğine göre anahtarlanır (mor yok:
// ılık şeftaliden berrak turkuaz-maviye). Aynı GLSL işlevi gökkubbe, deniz yansıması ve pus için kullanılır.
import * as THREE from 'three';
import { fsMaterial, drawPass, FS_VERT } from './env-util.js';

export const SUNRISE = 5.9, SUNSET = 18.4;
const TILT = 47 * Math.PI / 180;           // öğle yüksekliği tavanı: gölgeler hep biçim verecek kadar uzun
const DEG = Math.PI / 180;

// Doğrusal (linear) ışıma değerleri. e: güneş yüksekliği (derece)
const KEYS = [
  { e: -15, zen: [.0032, .0125, .0230], mid: [.0065, .0240, .0360], hor: [.0150, .0400, .0510], sunHor: [.0170, .0420, .0510], glow: [0, 0, 0], sun: [1, .5, .25], sunI: 0, env: 1.25, exp: 2.35 },
  { e: -8, zen: [.0080, .0370, .0660], mid: [.0230, .0900, .1160], hor: [.0850, .1300, .1250], sunHor: [.3500, .2000, .0850], glow: [.10, .035, .010], sun: [1, .45, .2], sunI: 0, env: 1.1, exp: 2.1 },
  { e: -3, zen: [.0260, .1000, .1620], mid: [.0980, .2380, .2650], hor: [.3300, .3250, .2500], sunHor: [.9600, .4700, .1650], glow: [.42, .15, .035], sun: [1, .42, .17], sunI: 0, env: 1.05, exp: 1.85 },
  { e: 1.5, zen: [.0620, .1750, .2850], mid: [.2250, .3700, .4200], hor: [.6700, .5250, .3750], sunHor: [1.420, .7200, .3000], glow: [1.0, .42, .11], sun: [1, .47, .19], sunI: 3.4, env: .86, exp: 1.6 },
  { e: 9, zen: [.0950, .2550, .4200], mid: [.3150, .5000, .5700], hor: [.8000, .7000, .5450], sunHor: [1.300, .8700, .5000], glow: [1.0, .60, .26], sun: [1, .660, .345], sunI: 5.6, env: .74, exp: 1.32 },
  { e: 22, zen: [.0920, .2920, .4600], mid: [.3100, .5600, .6400], hor: [.7400, .8000, .7700], sunHor: [.9600, .9000, .7700], glow: [.70, .55, .36], sun: [1, .835, .600], sunI: 4.3, env: .92, exp: 1.08 },
  { e: 47, zen: [.0850, .2950, .4700], mid: [.2850, .5650, .6650], hor: [.6900, .8100, .8200], sunHor: [.7700, .8500, .8300], glow: [.50, .46, .36], sun: [1, .905, .760], sunI: 3.75, env: .92, exp: 1.0 },
];
const VK = ['zen', 'mid', 'hor', 'sunHor', 'glow', 'sun'], SK = ['sunI', 'env', 'exp'];

export function makeSkyState() {
  const S = { elev: 0, night: 0, sunDir: new THREE.Vector3(), moonDir: new THREE.Vector3(), lightDir: new THREE.Vector3(), lightCol: new THREE.Color(), lightI: 0, moonK: 0, flash: 0 };
  for (const k of VK) S[k] = new Float32Array(3); for (const k of SK) S[k] = 0;
  return S;
}
const lerp = (a, b, t) => a + (b - a) * t, clamp = (x) => Math.min(1, Math.max(0, x)), sm = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// Saat → güneş yüksekliği (derece) ve yönü
export function sunAt(hour, out) {
  let h = ((hour % 24) + 24) % 24, a;
  if (h >= SUNRISE && h <= SUNSET) a = Math.PI * (h - SUNRISE) / (SUNSET - SUNRISE);
  else { if (h < SUNRISE) h += 24; a = Math.PI + Math.PI * (h - SUNSET) / (24 - SUNSET + SUNRISE); }
  // doğu (+X) → güney (+Z) → batı (-X); doğuş ve batış hafif güneyde: köprünün tam arkasında batar, güney cepheler alçak ışığı yakalar
  out.set(Math.cos(a), Math.sin(a) * Math.sin(TILT), Math.sin(a) * Math.cos(TILT) + .27).normalize();
  return Math.asin(out.y) / DEG;
}

export function updateSkyState(S, st, flash) {
  const e = S.elev = sunAt(st.hour, S.sunDir);
  let i = 0; while (i < KEYS.length - 2 && e > KEYS[i + 1].e) i++;
  const A = KEYS[i], B = KEYS[i + 1], t = clamp((e - A.e) / (B.e - A.e));
  for (const k of VK) for (let c = 0; c < 3; c++) S[k][c] = lerp(A[k][c], B[k][c], t);
  for (const k of SK) S[k] = lerp(A[k], B[k], t);
  // Ay: akşam batıda yüksek, sabaha karşı kuzeybatıya iner. Bilerek oyunun olağan bakışının karşısında:
  // gece yarısı ay yakamozu rıhtımın önündeki suya düşer, istifler arkadan gümüş kenar alır.
  let h = ((st.hour % 24) + 24) % 24; if (h < 12) h += 24;
  const m = clamp((h - 18) / 12), az = lerp(72, 172, m) * DEG, el = lerp(44, 20, m) * DEG;
  S.moonDir.set(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  S.moonK = sm(-3.5, -9, e);

  // Hava: fırtına ve yağmur göğü kapatır, sis her şeyi yumuşatır
  const over = clamp(st.storm * .95 + st.rain * .62 + st.fog * .45), day = lerp(.05, 1, sm(-10, 12, e));
  const dark = lerp(1, .42, st.storm) * lerp(1, .80, st.rain);
  const g = [.43 * day, .545 * day, .575 * day], w = clamp(over * .92);
  for (let c = 0; c < 3; c++) {
    S.zen[c] = lerp(S.zen[c], g[c] * .62, w) * dark; S.mid[c] = lerp(S.mid[c], g[c] * .85, w) * dark;
    S.hor[c] = lerp(S.hor[c], g[c] * 1.12, w * .9) * lerp(1, dark, .85); S.sunHor[c] = lerp(S.sunHor[c], g[c] * 1.18, w * .82) * lerp(1, dark, .8);
    S.glow[c] *= 1 - w * .9;
  }
  if (flash > 0) for (let c = 0; c < 3; c++) { const f = flash * [.38, .52, .60][c]; S.zen[c] += f * .7; S.mid[c] += f; S.hor[c] += f * .8; S.sunHor[c] += f * .8; }
  S.over = over; S.flash = flash;
  S.night = clamp(Math.max(sm(6, -5, e), st.storm * .62, st.fog * .42, st.rain * .3));
  S.dark = sm(4, -10, e);          // yalnız gökyüzü karanlığı (yıldızlar)

  // Tek yönlü ışık: gündüz güneş, gece ay. Geçiş anında ikisi de söner, yön değişimi görünmez.
  const sunK = sm(-1.2, 2.5, e), block = 1 - clamp(st.storm * .93 + st.rain * .72 + st.fog * .72);
  if (e > -2.2) { S.lightDir.copy(S.sunDir); S.lightCol.setRGB(S.sun[0], S.sun[1], S.sun[2]); S.lightI = S.sunI * sunK * lerp(.05, 1, block); }
  else { S.lightDir.copy(S.moonDir); S.lightCol.setRGB(.52, .80, .92); S.lightI = .72 * S.moonK * lerp(.12, 1, block); }
  S.lightDir.y += .075 * (1 - sm(0, 24, e)); S.lightDir.normalize();   // alçak güneş yere biraz daha dik vursun: sonsuz gölge yok, altın ışık zemini yakalar
  S.gold = sm(-3, 5, e) * (1 - sm(10, 26, e)) * block;
  if (flash > .02) { S.lightI += flash * 1.9; S.lightCol.lerp(_w, clamp(flash * 1.5)); }
  return S;
}
const _w = new THREE.Color(.8, .92, 1);

// ---------- GLSL ----------
export const SKY_PARS = /* glsl */`
uniform vec3 uZen, uMid, uHor, uSunHor, uGlow, uSunDir, uMoonDir, uMoonCol, uSunDisc; uniform vec2 uSunAz; uniform float uMoonK, uDark;
vec3 skyBase(vec3 d){
  float h = max(d.y, 0.);
  vec3 c = mix(uMid, uZen, 1.-exp(-h*2.6));
  float az = .5+.5*dot(d.xz, uSunAz)/max(length(d.xz), 1e-3); az *= az*az;
  c = mix(c, mix(uHor, uSunHor, az), exp(-h*(8.5 + 5.*uDark)));
  float m = max(dot(d, uSunDir), 0.), m2 = m*m, m8 = m2*m2*m2*m2;
  c += uGlow*(m8*.22 + pow(m, 48.)*.45 + pow(m, 420.)*1.4);
  float q = max(dot(d, uMoonDir), 0.);
  c += uMoonCol*uMoonK*(pow(q, 14.)*.035 + pow(q, 260.)*.16);
  return c;
}
`;
export const CLOUD_PARS = /* glsl */`
uniform sampler2D uNoise; uniform vec4 uCloud; uniform vec2 uCloudOff; uniform vec3 uCloudLit, uCloudShade;   // uCloud: örtü, yoğunluk, ayrıntı, -
float cloudN(vec2 q, float l){ return textureLod(uNoise, q, l).r*.56 + textureLod(uNoise, q*2.03+.37, l).g*.26 + textureLod(uNoise, q*4.1+.11, l).r*.13 + textureLod(uNoise, q*8.7+.71, l).g*.07; }
vec4 clouds(vec3 d, float l){
  if (d.y < .004) return vec4(0.);
  vec2 q = d.xz/(d.y + .13)*.085 + uCloudOff;
  float n = cloudN(q, l), cov = uCloud.x;
  float k = smoothstep(1.-cov, 1.-cov+.30, n);
  float n2 = cloudN(q + uSunAz*.017, l);                       // güneşe doğru ikinci okuma: ışıklı kenar, gölgeli göbek
  float lit = clamp(.62 + (n - n2)*5.5 - k*.34, 0., 1.);
  float m = max(dot(d, uSunDir), 0.);
  vec3 c = mix(uCloudShade, uCloudLit, lit) + uGlow*pow(m, 9.)*.55*(1.-k*.6);
  return vec4(c, k*uCloud.y*smoothstep(.01, .13, d.y));
}`;

const DOME_FRAG = /* glsl */`
varying vec3 vRay; uniform float uTime2;
${SKY_PARS}${CLOUD_PARS}
float hs(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){
  vec3 d = normalize(vRay); vec3 c = skyBase(vec3(d.x, max(d.y, 0.), d.z));
  float up = smoothstep(.0, .12, d.y);
  if (uDark > .25 && d.y > .01) {                              // yıldızlar
    vec2 g = d.xz/(1.+d.y)*170., i = floor(g), f = fract(g)-.5; float r = hs(i);
    vec2 o = (vec2(hs(i+7.3), hs(i+19.1))-.5)*.6; float m = pow(fract(r*37.7), 7.);
    float s = step(.72, r)*smoothstep(.17, .0, length(f-o))*(.12+2.2*m)*(.75+.25*sin(uTime2*(1.+3.*fract(r*91.))+r*60.));
    c += vec3(.75,.9,1.)*s*smoothstep(.25,.95,uDark)*smoothstep(.02,.3,d.y)*.55;
  }
  vec4 k = clouds(d, 0.);
  float sm = dot(d, uSunDir); c += uSunDisc*smoothstep(.99989, .99995, sm)*22.*smoothstep(-.012,.004,d.y);
  float mm = dot(d, uMoonDir);                                 // ay: yumuşak lekeli disk
  if (uMoonK > .01 && mm > .9995) { vec3 u = normalize(cross(vec3(0,1,0), uMoonDir)), v = cross(uMoonDir, u); vec2 p = vec2(dot(d,u), dot(d,v))/.0125;
    float r = length(p); float t = texture2D(uNoise, p*.12+.2).r; c = mix(c, uMoonCol*(1.35-.9*smoothstep(.45,.62,t)), smoothstep(1., .93, r)*uMoonK*up); }
  c = mix(c, k.rgb, k.a);
  gl_FragColor = vec4(c, 1.);
}`;
// Paraboloid göğü (deniz yansıması): merkez = tepe, çember = ufuk. Mip düzeyleri pürüzlü suyu besler.
const MAP_FRAG = /* glsl */`
varying vec2 vUv;
${SKY_PARS}${CLOUD_PARS}
void main(){ vec2 p = vUv*2.2-1.1; float r2 = dot(p,p); vec3 d = normalize(vec3(2.*p.x, 1.-r2, 2.*p.y)); d.y = max(d.y, 0.); d = normalize(d);
  vec3 c = skyBase(d); vec4 k = clouds(d, 1.); gl_FragColor = vec4(mix(c, k.rgb, k.a), 1.); }`;
export const SKYMAP_PARS = /* glsl */`
uniform sampler2D uSkyMap;
vec3 skyRefl(vec3 r, float lod){ r.y = max(r.y, .0); vec2 p = r.xz/(length(r)+r.y); return textureLod(uSkyMap, p/2.2+.5, lod).rgb; }`;
// Metal ve boya yansıması için küçük çevre: üst yarı gök, alt yarı ışık alan beton/deniz sekmesi
const ENV_FRAG = /* glsl */`
varying vec3 vRay; uniform vec3 uBounce;
${SKY_PARS}${CLOUD_PARS}
void main(){ vec3 d = normalize(vRay); vec3 u = vec3(d.x, max(d.y,0.), d.z); vec3 c = skyBase(normalize(u)); vec4 k = clouds(d, 2.); c = mix(c, k.rgb, k.a);
  c = min(c, vec3(4.)); c = mix(c, dot(c, vec3(.25,.6,.15))*vec3(1.05,1.,.93), .42);   // gölge yüzler çok mavileşmesin
  c = mix(c, uBounce, smoothstep(.02, -.22, d.y)); gl_FragColor = vec4(c, 1.); }`;

export function createSky(renderer, noiseTex, hdrType) {
  const u = {
    uZen: { value: new THREE.Vector3() }, uMid: { value: new THREE.Vector3() }, uHor: { value: new THREE.Vector3() }, uSunHor: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonCol: { value: new THREE.Vector3(.86, .97, 1) }, uSunDisc: { value: new THREE.Vector3() }, uSunAz: { value: new THREE.Vector2(1, 0) }, uMoonK: { value: 0 }, uDark: { value: 0 },
    uNoise: { value: noiseTex }, uCloud: { value: new THREE.Vector4(.45, .8, 1, 0) }, uCloudOff: { value: new THREE.Vector2() }, uCloudLit: { value: new THREE.Vector3() }, uCloudShade: { value: new THREE.Vector3() },
    uTime2: { value: 0 }, uBounce: { value: new THREE.Vector3() }, uRX: { value: new THREE.Vector3() }, uRY: { value: new THREE.Vector3() }, uRZ: { value: new THREE.Vector3() },
  };
  // Gökkubbe: ekranı kaplayan üçgen, en uzak derinlikte (önündeki her şey erken elenir)
  const dome = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    uniforms: u, fragmentShader: DOME_FRAG, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec3 vRay; uniform vec3 uRX, uRY, uRZ; void main(){ vRay = uRZ + uRX*position.x + uRY*position.y; gl_Position = vec4(position.xy, 1., 1.); }',
  }));
  dome.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  dome.frustumCulled = false; dome.renderOrder = 900; dome.raycast = () => {}; dome.name = 'envSky';

  const map = new THREE.WebGLRenderTarget(256, 256, { type: hdrType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  const mapMat = fsMaterial(MAP_FRAG, u);

  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({ uniforms: u, side: THREE.BackSide, depthWrite: false, toneMapped: false, fragmentShader: ENV_FRAG, vertexShader: 'varying vec3 vRay; void main(){ vRay = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }' })));
  const pmrem = new THREE.PMREMGenerator(renderer); let envRT = null; const envKey = { hour: -99, storm: -9, rain: -9, fog: -9 };

  const V3 = (v, a) => v.value.set(a[0], a[1], a[2]);
  return {
    u, dome, map,
    sync(S, st, t) {
      V3(u.uZen, S.zen); V3(u.uMid, S.mid); V3(u.uHor, S.hor); V3(u.uSunHor, S.sunHor); V3(u.uGlow, S.glow);
      u.uSunDir.value.copy(S.sunDir); u.uMoonDir.value.copy(S.moonDir); u.uSunAz.value.set(S.sunDir.x, S.sunDir.z).normalize();
      u.uMoonK.value = S.moonK * (1 - S.over * .9); u.uDark.value = S.dark * (1 - S.over); u.uTime2.value = t;
      const clear = 1 - Math.min(1, st.storm * 1.2 + st.rain * .9 + st.fog * .8), sd = Math.max(0, clear);
      u.uSunDisc.value.set(S.sun[0], S.sun[1], S.sun[2]).multiplyScalar(sd);
      // Bulut: açık havada seyrek, yağmurda kapalı
      const cov = lerp(.50, .86, clamp(st.rain * .8 + st.storm)) + .02 * Math.sin(t * .01);
      u.uCloud.value.set(cov, lerp(.82, .95, st.storm) * (1 - st.fog * .7), 1, 0);
      u.uCloudOff.value.set(t * .00042 * (1 + st.wind * 1.6), t * -.00030 * (1 + st.wind * 1.6));
      const lit = u.uCloudLit.value, sh = u.uCloudShade.value, d = Math.min(1, S.sunI / 4);
      // aydınlık yüz: güneş rengi + gök; gölge yüz: gök ortası
      lit.set(S.sun[0], S.sun[1], S.sun[2]).multiplyScalar(.95 * d * (1 - S.over * .85));
      lit.x += S.hor[0] * .42 + S.sunHor[0] * .16; lit.y += S.hor[1] * .42 + S.sunHor[1] * .13; lit.z += S.hor[2] * .46 + S.sunHor[2] * .12;
      sh.set(S.mid[0] * .55 + S.hor[0] * .32, S.mid[1] * .52 + S.hor[1] * .32, S.mid[2] * .5 + S.hor[2] * .34);
      if (S.moonK > 0) { const k = S.moonK * .016 * (1 - S.over); lit.x += k; lit.y += k * 1.5; lit.z += k * 1.7; }
      const li = S.lightI * Math.max(.12, S.lightDir.y);
      u.uBounce.value.set((S.lightCol.r * li * .15 + S.mid[0] * .2), (S.lightCol.g * li * .15 + S.mid[1] * .2), (S.lightCol.b * li * .135 + S.mid[2] * .19));
    },
    rays(camera, tan, aspect) { // ekran köşe ışınları
      const e = camera.matrixWorld.elements; u.uRX.value.set(e[0], e[1], e[2]).multiplyScalar(tan * aspect); u.uRY.value.set(e[4], e[5], e[6]).multiplyScalar(tan); u.uRZ.value.set(-e[8], -e[9], -e[10]);
    },
    renderMap() { drawPass(renderer, mapMat, map); },
    // Çevre haritası: yalnız koşul belirgin değişince küçük boyda yenilenir
    updateEnvironment(scene, st, S, force) {
      const k = envKey; let dh = Math.abs(st.hour - k.hour); dh = Math.min(dh, 24 - dh);
      const step = S.elev > -10 && S.elev < 14 ? .07 : .15;
      if (!force && dh < step && Math.abs(st.storm - k.storm) < .06 && Math.abs(st.rain - k.rain) < .08 && Math.abs(st.fog - k.fog) < .08) return false;
      k.hour = st.hour; k.storm = st.storm; k.rain = st.rain; k.fog = st.fog;
      const ac = renderer.autoClear; renderer.autoClear = true;
      const n = pmrem.fromScene(envScene, 0, .1, 50, { size: 64 }); renderer.autoClear = ac;
      scene.environment = n.texture; envRT?.dispose(); envRT = n; return true;
    },
    dispose() { map.dispose(); envRT?.dispose(); pmrem.dispose(); mapMat.dispose(); dome.material.dispose(); dome.geometry.dispose(); },
  };
}
