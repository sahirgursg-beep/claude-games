// Ortam modülünün ortak araçları: tam ekran geçişi, döşenebilir gürültü dokusu,
// three.js'in sis ve gölge parçalarına yama (yön renkli + alçak sis, gürültüsüz yumuşak gölge).
import * as THREE from 'three';

// ---------- Tam ekran geçişi ----------
const _cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const _geo = new THREE.BufferGeometry();
_geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const _mesh = new THREE.Mesh(_geo); _mesh.frustumCulled = false; _mesh.matrixAutoUpdate = false;
const _scene = new THREE.Scene(); _scene.add(_mesh); _scene.matrixAutoUpdate = false;

export const FS_VERT = 'varying vec2 vUv; void main(){ vUv = position.xy*.5+.5; gl_Position = vec4(position.xy, 0., 1.); }';

export function fsMaterial(fragmentShader, uniforms, extra = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: FS_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false,
    toneMapped: false, blending: THREE.NoBlending, ...extra,
  });
}
// Malzemeyi hedefe çizer. clear=false iken hedef korunur (üst üste ekleme için).
export function drawPass(renderer, material, target, clear = true) {
  const ac = renderer.autoClear; renderer.autoClear = clear;
  _mesh.material = material; renderer.setRenderTarget(target); renderer.render(_scene, _cam);
  renderer.autoClear = ac;
}

// ---------- Döşenebilir gürültü ----------
// R: yumuşak fbm, G: başka tohumlu fbm, B: köpük dantel deseni (hücresel), A: ince kabarcık
const NOISE_FRAG = /* glsl */`
varying vec2 vUv;
vec2 h2(vec2 p, float per){ p = mod(p, per); vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q += dot(q, q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float gn(vec2 p, float per, float sd){ vec2 i=floor(p), f=fract(p), u=f*f*f*(f*(f*6.-15.)+10.);
  vec2 a=h2(mod(i,per)+sd,1e4)*2.-1., b=h2(mod(i+vec2(1,0),per)+sd,1e4)*2.-1., c=h2(mod(i+vec2(0,1),per)+sd,1e4)*2.-1., d=h2(mod(i+vec2(1,1),per)+sd,1e4)*2.-1.;
  return mix(mix(dot(a,f),dot(b,f-vec2(1,0)),u.x),mix(dot(c,f-vec2(0,1)),dot(d,f-vec2(1,1)),u.x),u.y); }
float fbm(vec2 uv, float per, float sd){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*gn(uv*per,per,sd); per*=2.; a*=.5; sd+=17.; } return s; }
vec2 wor(vec2 uv, float per, float sd){ vec2 p=uv*per, i=floor(p), f=fract(p); float d1=9.,d2=9.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 o=h2(mod(i+g,per)+sd,1e4); vec2 r=g+o-f; float d=dot(r,r); if(d<d1){d2=d1;d1=d;} else if(d<d2) d2=d; }
  return sqrt(vec2(d1,d2)); }
void main(){
  float r = fbm(vUv,4.,3.)*1.05+.5, g = fbm(vUv,5.,91.)*1.05+.5;
  vec2 w = vUv + .035*vec2(fbm(vUv,6.,40.), fbm(vUv,6.,71.));
  vec2 a = wor(w,9.,5.), b = wor(w,21.,9.), c = wor(w,46.,23.);
  float lace = (1.-smoothstep(.0,.30,a.y-a.x))*.55 + (1.-smoothstep(0.,.34,b.y-b.x))*.45 + (1.-smoothstep(0.,.4,c.y-c.x))*.25;
  float bub = 1.-smoothstep(.1,.75,wor(vUv,64.,31.).x);
  gl_FragColor = vec4(clamp(r,0.,1.), clamp(g,0.,1.), clamp(lace*.85 + fbm(vUv,12.,55.)*.5,0.,1.), bub);
}`;
export function bakeNoise(renderer, size = 512) {
  const rt = new THREE.WebGLRenderTarget(size, size, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false });
  rt.texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const m = fsMaterial(NOISE_FRAG, {}); drawPass(renderer, m, rt); renderer.setRenderTarget(null); m.dispose();
  return rt;
}

// ---------- Sis ve gölge yaması ----------
// Bütün yerleşik malzemeler bu iki diziyi AYNI referansla paylaşır (cloneUniforms düz tipli diziyi kopyalamaz).
// Yamayı görmeyen bir ShaderMaterial'de değerler sıfır kalır ve bildiğimiz üstel sis çalışır.
export const FOG = {
  A: new Float32Array(4),   // x: alçak sis yoğunluğu, y: 1/yükseklik, z: deniz kotu, w: zaman + 1 (0 = yama kapalı)
  B: new Float32Array(4),   // rgb: güneş tarafındaki ufuk rengi
  D: new Float32Array(2),   // güneşin yatay yönü
};
// Saha aydınlatması: gerçek nokta ışık yerine kuşbakışı bir ışık haritası. Direkler buraya işlenir,
// bütün ışıklı malzemeler tek okumayla sıcak projektör ışığını alır (telefonda da ucuz).
export const YARD = { rect: { x: -480, z: -300, w: 960, h: 400 }, nx: 480, nz: 200, P: new Float32Array(4), R: new Float32Array(4), tex: null, max: 4 };
YARD.R.set([YARD.rect.x, YARD.rect.z, 1 / YARD.rect.w, 1 / YARD.rect.h]);
YARD.tex = new THREE.DataTexture(new Uint8Array(YARD.nx * YARD.nz * 4), YARD.nx, YARD.nz); YARD.tex.minFilter = YARD.tex.magFilter = THREE.LinearFilter; YARD.tex.generateMipmaps = false; YARD.tex.needsUpdate = true;
YARD.tex.clone = () => YARD.tex;      // cloneUniforms aynı dokuyu paylaşsın
export const YARD_GLSL = /* glsl */`
uniform sampler2D uEnvYard; uniform vec4 uEnvYardP, uEnvYardR;       // P: güç, zemin kotu, lamba yüksekliği, -
vec3 envYard(vec3 w, vec3 n){
  vec2 uv = (w.xz + n.xz*9. - uEnvYardR.xy)*uEnvYardR.zw; vec2 e = abs(uv - .5); float k = smoothstep(.5, .46, max(e.x, e.y)); if (k <= 0.) return vec3(0.);
  vec3 c = texture2D(uEnvYard, uv).rgb; float h = w.y - uEnvYardP.y;
  return c*c*uEnvYardP.x*k*(.42 + .58*max(n.y, 0.) - .34*max(-n.y, 0.))*smoothstep(uEnvYardP.z*1.25, uEnvYardP.z*.72, h)*(1. + .35*clamp(h/uEnvYardP.z, 0., .8)); }`;
// Deniz ile aynı sis: GLSL işlevi olarak da dışarı verilir
export const FOG_GLSL = /* glsl */`
float envFogAmount(vec3 ray, vec3 cam, float dens, vec4 A){
  float d = length(ray), y0 = max(cam.y - A.z, 0.), k = max(A.y, 1e-4), dy = ray.y;
  vec2 wp = (ray.xz + cam.xz)*.0021; float bank = 1. + .38*sin(wp.x*1.7 + A.w*.11 + 1.3*sin(wp.y*1.3 - A.w*.07))*sin(wp.y*2.1 - A.w*.09 + wp.x*.6);   // sürüklenen kümeler
  float od = dens*dens*d*d;                                                   // genel pus (üstel kare)
  float y1 = max(y0 + dy, 0.), kd = (y1 - y0)*k;
  float ig = abs(kd) < 1e-3 ? exp(-y0*k) : (exp(-y0*k) - exp(-y1*k))/kd;       // alçak sis: yükseklikle seyrelir
  return 1. - exp(-od - A.x*d*ig*bank);
}
vec3 envFogColor(vec3 ray, vec3 hor, vec3 sunHor, vec2 sunAz){
  float a = .5+.5*dot(ray.xz, sunAz)/max(length(ray.xz), 1e-3); return mix(hor, sunHor, a*a*a);
}`;

// Direk listesinden ışık haritasını yeniden çizer (yalnız liste değişince çağrılır)
export function drawYard(lamps) {
  const { nx, nz, rect, tex, max } = YARD, d = tex.image.data, acc = (YARD.acc ??= new Float32Array(nx * nz * 3)); acc.fill(0); const sx = rect.w / nx, sz = rect.h / nz;
  for (const l of lamps.values()) {
    const i0 = Math.max(0, Math.floor((l.x - l.r - rect.x) / sx)), i1 = Math.min(nx - 1, Math.ceil((l.x + l.r - rect.x) / sx)), j0 = Math.max(0, Math.floor((l.z - l.r - rect.z) / sz)), j1 = Math.min(nz - 1, Math.ceil((l.z + l.r - rect.z) / sz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const q = Math.hypot(rect.x + (i + .5) * sx - l.x, rect.z + (j + .5) * sz - l.z) / l.r; if (q >= 1) continue;
      const w = (1 - q * q) ** 2 * l.power / (1 + 2.2 * q * q), o = (j * nx + i) * 3; acc[o] += l.c.r * w; acc[o + 1] += l.c.g * w; acc[o + 2] += l.c.b * w;
    }
  }
  for (let i = 0; i < nx * nz; i++) { for (let c = 0; c < 3; c++) { const v = acc[i * 3 + c]; d[i * 4 + c] = Math.min(255, Math.sqrt(v / (1 + v * .16) / max) * 255 + .5); } d[i * 4 + 3] = 255; }
  tex.needsUpdate = true;
}

let patched = false;
export function patchChunks(low) {
  if (patched) return; patched = true;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth; varying vec3 vFogRay;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vFogDepth = -mvPosition.z; vFogRay = mvPosition.xyz * mat3(viewMatrix);\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG
    uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogRay;
    #ifdef FOG_EXP2
      uniform float fogDensity;
    #else
      uniform float fogNear; uniform float fogFar;
    #endif
    uniform vec4 uEnvFogA; uniform vec4 uEnvFogB; uniform vec2 uEnvFogD;
    ${FOG_GLSL}
  #endif`;
  C.fog_fragment = `#ifdef USE_FOG
    #ifdef FOG_EXP2
      float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
      vec3 fogCol = fogColor;
      if ( uEnvFogA.w > .5 ) { fogFactor = envFogAmount( vFogRay, cameraPosition, fogDensity, uEnvFogA ); fogCol = envFogColor( vFogRay, fogColor, uEnvFogB.rgb, uEnvFogD ); }
    #else
      float fogFactor = smoothstep( fogNear, fogFar, vFogDepth ); vec3 fogCol = fogColor;
    #endif
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );
  #endif`;
  const add = (u) => { u.uEnvFogA = { value: FOG.A }; u.uEnvFogB = { value: FOG.B }; u.uEnvFogD = { value: FOG.D }; };
  for (const k in THREE.ShaderLib) if (THREE.ShaderLib[k].uniforms?.fogColor) add(THREE.ShaderLib[k].uniforms);
  add(THREE.UniformsLib.fog);

  // Projektör ışığı dolaylı ışığa eklenir (sis yaması dünya konumunu zaten taşıyor)
  C.lights_fragment_maps += `
  #if defined( RE_IndirectDiffuse ) && defined( USE_FOG ) && ( defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG ) )
    if ( uEnvYardP.x > .001 ) irradiance += envYard( cameraPosition + vFogRay, normalize( geometryNormal * mat3( viewMatrix ) ) );
  #endif`;
  C.fog_pars_fragment += `\n#if defined( USE_FOG ) && ( defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG ) )\n${YARD_GLSL}\n#endif`;
  for (const k of ['standard', 'physical', 'lambert', 'phong']) { const u = THREE.ShaderLib[k].uniforms; u.uEnvYard = { value: YARD.tex }; u.uEnvYardP = { value: YARD.P }; u.uEnvYardR = { value: YARD.R }; }

  // Gölge: rastgele örnekleme yerine donanım süzgeçli çadır çekirdeği (5x5, 9 okuma). Titreşim ve kum yok.
  // Harita kenarında gölge yumuşakça söner; odak dışındaki uzak yerler kesik görünmez.
  const s = C.shadowmap_pars_fragment, i0 = s.indexOf('float getShadow( sampler2DShadow'), i1 = s.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )');
  if (i0 > 0 && i1 > i0) C.shadowmap_pars_fragment = s.slice(0, i0) + SHADOW_GLSL(low) + `
    float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
      return mix( 1.0, envShadow( shadowMap, shadowMapSize, shadowCoord.xyz / shadowCoord.w + vec3( 0., 0., shadowBias ) ), shadowIntensity );
    }
  ` + s.slice(i1);
}
export const SHADOW_GLSL = (low) => /* glsl */`
float envShadow( sampler2DShadow m, vec2 size, vec3 c ) {
  vec2 e = abs( c.xy - .5 ); float edge = max( e.x, e.y );
  if ( edge >= .5 || c.z >= 1. ) return 1.;
  vec2 uv = c.xy*size, b = floor( uv + .5 ), f = uv + .5 - b; b = ( b - .5 )/size;
  ${low ? `
  vec2 w0 = 3. - 2.*f, w1 = 1. + 2.*f, o0 = ( ( 2. - f )/w0 - 1. )/size, o1 = ( f/w1 + 1. )/size;
  float s = w0.x*w0.y*texture( m, vec3( b + o0, c.z ) ) + w1.x*w0.y*texture( m, vec3( b + vec2( o1.x, o0.y ), c.z ) )
          + w0.x*w1.y*texture( m, vec3( b + vec2( o0.x, o1.y ), c.z ) ) + w1.x*w1.y*texture( m, vec3( b + o1, c.z ) );
  s /= 16.;` : `
  vec2 w0 = 4. - 3.*f, w1 = vec2( 7. ), w2 = 1. + 3.*f;
  vec2 o0 = ( ( 3. - 2.*f )/w0 - 2. )/size, o1 = ( ( 3. + f )/w1 )/size, o2 = ( f/w2 + 2. )/size;
  float s = w0.x*w0.y*texture( m, vec3( b + o0, c.z ) ) + w1.x*w0.y*texture( m, vec3( b + vec2( o1.x, o0.y ), c.z ) ) + w2.x*w0.y*texture( m, vec3( b + vec2( o2.x, o0.y ), c.z ) )
          + w0.x*w1.y*texture( m, vec3( b + vec2( o0.x, o1.y ), c.z ) ) + w1.x*w1.y*texture( m, vec3( b + o1, c.z ) ) + w2.x*w1.y*texture( m, vec3( b + vec2( o2.x, o1.y ), c.z ) )
          + w0.x*w2.y*texture( m, vec3( b + vec2( o0.x, o2.y ), c.z ) ) + w1.x*w2.y*texture( m, vec3( b + vec2( o1.x, o2.y ), c.z ) ) + w2.x*w2.y*texture( m, vec3( b + o2, c.z ) );
  s /= 144.;`}
  return mix( s, 1., smoothstep( .44, .5, edge ) );
}
`;
