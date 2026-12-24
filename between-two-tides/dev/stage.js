// Model önizleme sahnesi: tarafsız öğleden sonra ışığı. Ajanlar kendi modellerini burada görür.
// Kullanım: import { stage } from './stage.js'; const s = stage({ size: 120 }); s.scene.add(mesh); s.done();
// Adres: ?az=35&el=28&d=1.6&n=1 (gece) &tx=&ty=&tz= &fov=26 &w=1280&h=720
import * as THREE from 'three';
import { U } from '../src/kit.js';
export function stage({ size = 100, ground = '#B9B6AC', y = 0, showGround = true } = {}) {
  const q = new URLSearchParams(location.search), f = (k, d) => (q.has(k) ? +q.get(k) : d);
  const W = f('w', 1280), H = f('h', 720), night = f('n', 0);
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(W, H); r.setPixelRatio(1); document.body.style.margin = 0; document.body.append(r.domElement);
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.0;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(night ? '#101c2b' : '#c9dfe2'); U.uNight.value = night;
  const pm = new THREE.PMREMGenerator(r), es = new THREE.Scene(); // basit gökyüzü ortamı
  es.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { n: { value: night } }, vertexShader: 'varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 v;uniform float n;void main(){vec3 d=mix(vec3(.95,.86,.72),vec3(.36,.62,.86),smoothstep(-.02,.55,v.y));if(v.y<0.)d=vec3(.42,.42,.38);d+=vec3(3.,2.4,1.6)*pow(max(dot(v,normalize(vec3(.55,.5,.6))),0.),60.);gl_FragColor=vec4(mix(d,vec3(.02,.035,.07),n),1.);}' })));
  scene.environment = pm.fromScene(es).texture; scene.environmentIntensity = .75;
  const sun = new THREE.DirectionalLight(night ? '#7f9bd0' : '#ffe2b8', night ? .5 : 3.2); sun.position.set(size * .9, size * 1.1, size * .9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 1, far: size * 5 }); sun.shadow.normalBias = .15; scene.add(sun);
  if (showGround) { const g = new THREE.Mesh(new THREE.PlaneGeometry(size * 12, size * 12), new THREE.MeshStandardMaterial({ color: ground, roughness: .9 })); g.rotation.x = -Math.PI / 2; g.position.y = y; g.receiveShadow = true; scene.add(g); }
  const cam = new THREE.PerspectiveCamera(f('fov', 26), W / H, .5, size * 60), az = f('az', 35) * Math.PI / 180, el = f('el', 28) * Math.PI / 180, D = size * f('d', 2.4);
  const T = new THREE.Vector3(f('tx', 0), f('ty', size * .12), f('tz', 0)); cam.position.set(T.x + Math.sin(az) * Math.cos(el) * D, T.y + Math.sin(el) * D, T.z + Math.cos(az) * Math.cos(el) * D); cam.lookAt(T);
  return { scene, cam, r, q, f, sun, done() { r.render(scene, cam); document.title = 'ready'; window.READY = true; window.INFO = r.info.render; } };
}
