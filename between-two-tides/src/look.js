// 2.5D görünümün çekirdeği: bütün malzemeler aynı "çizim ışığı" ile boyanır.
// Güneş ekranın sol üstünden gelir; ışık alan yüz ılık, gölgede kalan yüz renkli (mor-mavi) olur. Fiziksel yansıma hesabı yoktur.
import * as THREE from 'three';
import { YARD, YARD_GLSL, SHADOW_GLSL } from './env-util.js';

// Canlı değerler: düz diziler aynı referansla bütün malzemelerce paylaşılır (cloneUniforms kopyalamaz)
export const LOOK = {
  sun: new Float32Array([1.1, 1.04, .92]),     // güneş alan yüzün çarpanı
  sky: new Float32Array([.60, .62, .86]),      // yukarı bakan gölgenin çarpanı
  gnd: new Float32Array([.52, .42, .62]),      // aşağı/yan bakan gölgenin çarpanı
  rim: new Float32Array([1, .96, .86, .5]),    // kenar parıltısı rengi, gücü
  mist: new Float32Array([.9, .95, 1, 0]),     // sis rengi, yoğunluğu
  cloud: new Float32Array([0, 0, .16, 0]),     // bulut gölgesi kayması xz, gücü, zaman
  flat: new Float32Array([0]),                 // 1: gölge düşmez (vinç kabininin kesit görünümü)
  noise: null,
};
const PARS = /* glsl */`
uniform float uLkSun[3], uLkSky[3], uLkGnd[3], uLkRim[4], uLkMist[4], uLkCloud[4], uLkFlat[1]; uniform sampler2D uLkNoise;
float lkNL = 0., lkSh = 1., lkSp = 0.;
#define LK3(a) vec3(a[0], a[1], a[2])
vec3 lookShade(vec3 alb, vec3 wn, float nl, float sh, float sp, float gloss, vec3 wp){
  vec2 cu = (wp.xz + wp.y*vec2(.5, -.5) + vec2(uLkCloud[0], uLkCloud[1]))*.00105;
  float cl = smoothstep(.50, .64, texture2D(uLkNoise, cu).r); sh = mix(sh*(1. - cl*uLkCloud[2]*2.4), 1., uLkFlat[0]);
  float k = smoothstep(-.04, .62, nl)*sh;
  float up = wn.y*.5 + .5;
  vec3 deep = alb*(.86 + .14*alb);                                          // gölgede renk koyulaşır ama kirlenmez
  vec3 shade = deep*mix(LK3(uLkGnd), LK3(uLkSky), up*up);
  vec3 lit = alb*LK3(uLkSun);
  vec3 c = mix(shade, lit, k);
  c += alb*shade*.35*smoothstep(.0, .5, k)*smoothstep(1., .5, k)*vec3(1.2, .5, .3);   // ışık-gölge sınırında ılık bant
  c += LK3(uLkRim)*uLkRim[3]*sp*gloss*(.25 + .75*sh);
  return c;
}
vec3 lookMist(vec3 c, vec3 wp){
  float m = uLkMist[3]; if (m <= .001) return c; vec2 q = (wp.xz + wp.y*vec2(1.2, -1.2))*.0016 + vec2(uLkCloud[3]*.004, uLkCloud[3]*.0016);
  float n = texture2D(uLkNoise, q).r*.6 + texture2D(uLkNoise, q*2.7 + .3).g*.4; float a = m*(.30 + .75*smoothstep(.40, .60, n))*exp(-max(wp.y, 0.)*.016); return mix(c, LK3(uLkMist), clamp(a, 0., .74));
}
`;
export const LOOK_GLSL = PARS;
export const lookUniforms = (u = {}) => { u.uLkSun = { value: LOOK.sun }; u.uLkSky = { value: LOOK.sky }; u.uLkGnd = { value: LOOK.gnd }; u.uLkRim = { value: LOOK.rim }; u.uLkMist = { value: LOOK.mist }; u.uLkCloud = { value: LOOK.cloud }; u.uLkFlat = { value: LOOK.flat }; u.uLkNoise = { value: LOOK.noise }; return u; };

let done = false;
export function patchLook(noiseTex, low) {
  if (done) return; done = true; LOOK.noise = noiseTex; noiseTex.clone = () => noiseTex;
  const C = THREE.ShaderChunk;
  // Dünya konumu sis yaması üzerinden taşınır (scene.fog her zaman açık)
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth; varying vec3 vFogRay;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vFogDepth = -mvPosition.z; vFogRay = mvPosition.xyz * mat3(viewMatrix);\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogRay;\n #ifdef FOG_EXP2\n uniform float fogDensity;\n #else\n uniform float fogNear; uniform float fogFar;\n #endif\n ${PARS}\n#endif
  #if defined( USE_FOG ) && ( defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG ) )\n${YARD_GLSL}\n#endif`;
  C.fog_fragment = '#ifdef USE_FOG\n gl_FragColor.rgb = lookMist( gl_FragColor.rgb, cameraPosition + vFogRay );\n#endif';
  // Fiziksel ışık yerine: yalnız açı, gölge ve parıltı toplanır
  C.lights_physical_pars_fragment = C.lights_physical_pars_fragment.replace(/#define RE_Direct\s+RE_Direct_Physical/, `
  void RE_Direct_Look( const in IncidentLight L, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cc, const in PhysicalMaterial m, inout ReflectedLight r ) {
    #ifdef USE_FOG
      lkNL = dot( n, L.direction ); lkSh = L.color.r; float h = max( dot( n, normalize( L.direction + v ) ), 0. ); lkSp = pow( h, mix( 60., 7., m.roughness ) );
    #endif
  }
  #define RE_Direct RE_Direct_Look`).replace(/#define RE_IndirectDiffuse\s+\S+/, '').replace(/#define RE_IndirectSpecular\s+\S+/, '');
  C.opaque_fragment = `
  #if defined( STANDARD ) && defined( USE_FOG )
    { vec3 lwn = normalize( normal * mat3( viewMatrix ) ), lwp = cameraPosition + vFogRay;
      outgoingLight = lookShade( diffuseColor.rgb, lwn, lkNL, lkSh, lkSp, ( 1. - roughnessFactor )*( 1. - roughnessFactor ) + metalnessFactor*.2, lwp ) + totalEmissiveRadiance;
      if ( uEnvYardP.x > .001 ) outgoingLight += diffuseColor.rgb*envYard( lwp, lwn )*.72; }
  #endif\n` + C.opaque_fragment;
  for (const k in THREE.ShaderLib) if (THREE.ShaderLib[k].uniforms?.fogColor) lookUniforms(THREE.ShaderLib[k].uniforms);
  lookUniforms(THREE.UniformsLib.fog);
  for (const k of ['standard', 'physical', 'lambert', 'phong']) { const u = THREE.ShaderLib[k].uniforms; u.uEnvYard = { value: YARD.tex }; u.uEnvYardP = { value: YARD.P }; u.uEnvYardR = { value: YARD.R }; }
  const s = C.shadowmap_pars_fragment, i0 = s.indexOf('float getShadow( sampler2DShadow'), i1 = s.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )');
  if (i0 > 0 && i1 > i0) C.shadowmap_pars_fragment = s.slice(0, i0) + SHADOW_GLSL(low) + `
    float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
      return mix( 1.0, envShadow( shadowMap, shadowMapSize, shadowCoord.xyz / shadowCoord.w + vec3( 0., 0., shadowBias ) ), shadowIntensity ); }
  ` + s.slice(i1);
}

// Günün renkleri. Her anahtar: saat, güneş, gölge(üst), gölge(yan), deniz çarpanı, güneş yüksekliği (derece), yön sapması, karanlık 0..1
const KEYS = [
  [0, [.25, .30, .58], [.155, .175, .42], [.10, .095, .30], [.16, .22, .46], 52, 8, 1],
  [4.8, [.28, .31, .58], [.17, .185, .43], [.11, .10, .31], [.18, .23, .46], 48, 8, 1],
  [6.0, [1.02, .66, .60], [.46, .40, .66], [.36, .24, .48], [.78, .62, .74], 26, -16, .45],
  [7.4, [1.16, .96, .76], [.58, .58, .84], [.50, .40, .60], [1.02, .96, .92], 34, -12, 0],
  [10, [1.14, 1.06, .92], [.60, .65, .88], [.54, .46, .64], [1, 1, 1], 50, -4, 0],
  [14.5, [1.15, 1.05, .89], [.60, .64, .88], [.54, .45, .63], [1, 1, 1], 50, 5, 0],
  [16.8, [1.20, .96, .70], [.57, .54, .84], [.50, .36, .58], [1.04, .92, .86], 36, 11, 0],
  [18.2, [1.16, .66, .46], [.48, .38, .68], [.38, .22, .48], [.92, .62, .66], 25, 15, .4],
  [19.5, [.52, .44, .74], [.29, .27, .56], [.20, .16, .40], [.40, .38, .64], 38, 12, .9],
  [20.8, [.25, .30, .58], [.155, .175, .42], [.10, .095, .30], [.16, .22, .46], 52, 8, 1],
  [24, [.25, .30, .58], [.155, .175, .42], [.10, .095, .30], [.16, .22, .46], 52, 8, 1],
];
const mix = (a, b, t) => a + (b - a) * t;
export function dayState(hour, st, out) {
  let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1][0] <= hour) i++; const A = KEYS[i], B = KEYS[i + 1]; let t = Math.min(1, Math.max(0, (hour - A[0]) / (B[0] - A[0]))); t = t * t * (3 - 2 * t);
  for (let j = 0; j < 3; j++) { out.sun[j] = mix(A[1][j], B[1][j], t); out.sky[j] = mix(A[2][j], B[2][j], t); out.gnd[j] = mix(A[3][j], B[3][j], t); out.sea[j] = mix(A[4][j], B[4][j], t); }
  out.night = mix(A[7], B[7], t); const el = mix(A[5], B[5], t) * Math.PI / 180, az = (222 + mix(A[6], B[6], t)) * Math.PI / 180;    // güneybatı: ekranda sol üst
  out.dir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
  // Fırtına ve yağmur: güneş kısılır, renkler soğur
  const g = Math.min(1, st.storm * .8 + st.rain * .45 + st.fog * .35); const G = [.46, .52, .72];
  for (let j = 0; j < 3; j++) { const l = out.sun[0] * .3 + out.sun[1] * .5 + out.sun[2] * .2; out.sun[j] = mix(out.sun[j], G[j] * l * 1.12, g * .8); out.sea[j] = mix(out.sea[j], G[j] * l * .92, g * .75); out.sky[j] *= 1 - g * .16; out.gnd[j] *= 1 - g * .12; }
  out.gloom = g; return out;
}
