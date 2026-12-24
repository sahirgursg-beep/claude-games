// Ortam modülünün ortak araçları: tam ekran geçişi, döşenebilir gürültü dokusu,
// saha projektörlerinin ışık haritası, gürültüsüz yumuşak gölge süzgeci.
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
  const m = fsMaterial(NOISE_FRAG, {}); drawPass(renderer, m, rt); const px = new Uint8Array(size * size * 4); renderer.readRenderTargetPixels(rt, 0, 0, size, size, px); renderer.setRenderTarget(null); m.dispose(); rt.dispose();
  const t = new THREE.DataTexture(px, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return { texture: t };
}

// ---------- Saha ışığı ve gölge ----------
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

// Gölge: donanım süzgeçli çadır çekirdeği (5x5, 9 okuma); harita kenarında yumuşakça söner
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
