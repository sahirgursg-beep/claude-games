// Ortam: deniz, gökyüzü, ışık, hava ve son işlem. Oyun yalnız state değerlerini yazar, gerisi burada.
// Kullanım:
//   const env = createEnv(renderer, scene, camera, { quality: 'high' });
//   env.setSeabed(land.heightAt); env.resize(w, h, dpr);
//   her karede: env.state.hour = ...; env.setFocus(hedef, uzaklık); env.update(dt, t); env.render();
import * as THREE from 'three';
import { U } from './kit.js';
import { QUAY_Y, PARCELS, RAIL_Z1 } from './specs.js';
import { patchChunks, bakeNoise, fsMaterial, drawPass, FOG, YARD, drawYard } from './env-util.js';
import { makeSkyState, updateSkyState, createSky } from './env-sky.js';
import { createWakes } from './env-wake.js';
import { createSea, WIND } from './env-sea.js';
import { createPost } from './env-post.js';
import { createRain, createLightning } from './env-fx.js';

const QUAL = {
  low: { shadow: 1024, shadowEvery: 2, wake: 768, reflect: 0, rain: 2200, dpr: 1.25 },
  mid: { shadow: 2048, shadowEvery: 1, wake: 1280, reflect: 0, rain: 4500, dpr: 1.5 },
  high: { shadow: 4096, shadowEvery: 1, wake: 2048, reflect: .36, rain: 7000, dpr: 2 },
};
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t, sm = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// Yansımayı dikey uzatır: lamba ve pencereler suda ışık sütununa döner
const REFL_BLUR = `varying vec2 vUv; uniform sampler2D uIn; uniform float uH; void main(){ vec4 s = vec4(0.); float w = 0.;
  for (int i = -9; i <= 9; i++) { float x = float(i)/9., k = exp(-x*x*2.6); vec4 c = texture2D(uIn, vUv + vec2(0., x*uH)); if (!any(isnan(c)) && !any(isinf(c))) { c = max(c, 0.); c.a = min(c.a, 1.); s += c*k; w += k; } } gl_FragColor = s/max(w, 1e-4); }`;

export function createEnv(renderer, scene, camera, { quality = 'mid', heightTex = null, wakeArea = { x: -860, z: -40, w: 1720, h: 1100 } } = {}) {
  // Yarı duyarlı (half float) hedef yoksa 8 bit ile çalış: parlama ve iz dalgası sadeleşir, oyun yine açılır
  const ext = renderer.extensions, hdr = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'), type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
  patchChunks(quality === 'low');
  renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; renderer.info.autoReset = false;

  const state = { hour: 14, tide: 0, wind: .3, rain: 0, fog: 0, storm: 0 };
  const S = makeSkyState(), noise = bakeNoise(renderer), sky = createSky(renderer, noise.texture, type), wakes = createWakes(renderer, type, wakeArea, 1024), sea = createSea(renderer, sky, noise.texture, wakes, type, !hdr), post = createPost(renderer, type), rain = createRain(), bolt = createLightning();
  const sun = new THREE.DirectionalLight('#ffffff', 3); sun.name = 'envSun'; sun.castShadow = true; sun.shadow.camera.near = 1; sun.matrixAutoUpdate = true;
  const fog = new THREE.FogExp2(0xffffff, 1e-4); scene.fog = fog; scene.background = null; FOG.A[3] = 1;
  const lamps = new Map(); let lampsDirty = false; YARD.P[1] = QUAY_Y; YARD.P[2] = 34;
  const root = new THREE.Group(); root.name = 'env'; root.add(sun, sun.target, sky.dome, sea.mesh, rain.mesh, bolt.mesh); scene.add(root);

  const focus = new THREE.Vector3(), _f = new THREE.Vector3(), _v = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _c = new THREE.Vector3(), _p = new THREE.Vector4(), _q = new THREE.Vector4(), _m = new THREE.Matrix4(), _q0 = new THREE.Quaternion();
  let reflBlur = null; const uRB = { uIn: { value: null }, uH: { value: 1 } }, mRB = fsMaterial(REFL_BLUR, uRB);
  let dist = 400, cfg = QUAL.mid, qName = 'mid', time = 0, frame = 0, skyDirty = 0, viewW = 1, viewH = 1, dprNow = 1, forceEnv = true, bed = null, reflRT = null, shadowReady = false, shadowR = 0;
  const reflCam = new THREE.PerspectiveCamera(); reflCam.matrixAutoUpdate = false;

  const env = {
    state, sun, parcels: [1, 0, 0, 0, 0], seaY: 0, night: 0, quality: qName, windDir: WIND, sky: S, autoClip: true, bloom: 1, exposure: 1, tiltShift: 1, fade: 1, lightning: bolt, debug: { wakes, sea, sky, post },
    waveAt: sea.waveAt,
    addWake: (id, o) => wakes.set(id, o),
    removeWake: (id) => wakes.remove(id),
    // Projektör direği: gece sahayı ve suyu ısıtan ışık havuzu. r yarıçap (m), power 0..3
    addLamp(id, { x, z, r = 46, color = '#FFC98A', power = 1 }) { lamps.set(id, { x, z, r, power, c: new THREE.Color(color) }); lampsDirty = true; },
    removeLamp(id) { if (lamps.delete(id)) lampsDirty = true; },
    // heightAt(x,z) → kot. region {x0,z0,x1,z1} verilirse yalnız orası yeniden örneklenir (dolgu yapılınca)
    // Beton platform arazi kotunda yoktur; açık parseller (env.parcels) dik rıhtım duvarı olarak üstüne eklenir.
    setSeabed(fn, region) { bed = fn; sea.setBed(solid, region); },
    refreshSeabed(region) { if (bed) sea.setBed(solid, region); },
    setFocus(v, d) { focus.copy(v); dist = Math.max(5, d); },
    setQuality(q) {
      if (!QUAL[q]) return; cfg = QUAL[q]; env.quality = qName = q; sea.setQuality(q); wakes.setResolution(cfg.wake); post.setQuality(q); rain.limit = cfg.rain;
      if (sun.shadow.mapSize.x !== cfg.shadow) { sun.shadow.mapSize.set(cfg.shadow, cfg.shadow); sun.shadow.map?.depthTexture?.dispose(); sun.shadow.map?.dispose(); sun.shadow.map = null; shadowReady = false; }
      if (!cfg.reflect && reflRT) { reflRT.dispose(); reflBlur.dispose(); reflRT = reflBlur = null; } if (viewW > 1) env.resize(viewW, viewH, dprNow);
    },
    resize(w, h, dpr = renderer.getPixelRatio()) {
      viewW = w; viewH = h; dprNow = dpr; const r = Math.min(dpr, cfg.dpr); renderer.setPixelRatio(r); renderer.setSize(w, h, false); post.resize(w * r, h * r);
      if (cfg.reflect) {
        reflRT?.dispose(); reflBlur?.dispose(); const rw = Math.max(64, Math.round(w * r * cfg.reflect)), rh = Math.max(64, Math.round(h * r * cfg.reflect));
        reflRT = new THREE.WebGLRenderTarget(rw, rh, { type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
        reflBlur = new THREE.WebGLRenderTarget(rw, rh, { type, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
      }
    },
    update(dt, t) {
      time = t; bolt.update(dt, state.storm, camera); updateSkyState(S, state, bolt.flash);
      env.night = S.night; env.seaY = state.tide; U.uTime.value = t; U.uNight.value = S.night; U.uWet.value += (clamp(state.rain * 1.4 + state.storm * .4) - U.uWet.value) * Math.min(1, dt * .35 + (frame === 0 ? 1 : 0));
      sky.sync(S, state, t);
      sun.color.copy(S.lightCol); sun.intensity = S.lightI; scene.environmentIntensity = S.env * (1 + S.flash * .8);

      // Pus ve sis. Genel pus ufku eritir; sis bankası alçakta yoğundur, vinç başları üstünde kalır.
      const dens = 1.55e-4 + state.rain * 2.1e-4 + state.storm * 2.2e-4 + state.fog * 5.2e-4; fog.density = dens;
      fog.color.setRGB(S.hor[0], S.hor[1], S.hor[2]);
      FOG.A[0] = state.fog * state.fog * .0105; FOG.A[1] = 1 / (17 + 10 * state.fog); FOG.A[2] = env.seaY; FOG.A[3] = 1 + (t % 5000);
      YARD.P[0] = lamps.size ? YARD.max * .85 * sm(.12, .75, S.night) * (1 - .45 * (1 - S.dark)) : 0; if (lampsDirty) { lampsDirty = false; drawYard(lamps); }
      FOG.B[0] = S.sunHor[0]; FOG.B[1] = S.sunHor[1]; FOG.B[2] = S.sunHor[2]; const hl = Math.hypot(S.sunDir.x, S.sunDir.z) || 1; FOG.D[0] = S.sunDir.x / hl; FOG.D[1] = S.sunDir.z / hl;

      sea.update(t, state); wakes.update(t, dt); const u = sea.u; u.uSeaY.value = env.seaY; u.uFogDens.value = dens; u.uNight.value = S.dark;
      u.uLDir.value.copy(S.lightDir); u.uLCol.value.set(S.lightCol.r, S.lightCol.g, S.lightCol.b).multiplyScalar(S.lightI);
      u.uAmb.value.set(S.mid[0] * .5 + S.zen[0] * .25 + S.hor[0] * .3, S.mid[1] * .5 + S.zen[1] * .25 + S.hor[1] * .3, S.mid[2] * .5 + S.zen[2] * .25 + S.hor[2] * .3).multiplyScalar(S.env);
      u.uTone.value.set(1, 1, lerp(.34, .10, S.dark), 1);
    },
    render() {
      frame++; renderer.info.reset(); camera.updateMatrixWorld();
      if (env.autoClip) { const n = clamp(dist * .02, .3, 12), f = 24000; if (Math.abs(camera.near - n) > n * .05 || camera.far !== f) { camera.near = n; camera.far = f; camera.updateProjectionMatrix(); } }
      const tan = Math.tan(camera.fov * Math.PI / 360) / camera.zoom, e = camera.matrixWorld.elements; _f.set(-e[8], -e[9], -e[10]);
      sky.rays(camera, tan, camera.aspect); const u = sea.u, px = 2 * tan / Math.max(1, post.height);
      u.uPx.value = px; u.uFwdH.value.set(_f.x, 0, _f.z).normalize();
      const up = Math.abs(e[5]); u.uHorizon.value = up < 1e-3 ? 1.12 : clamp(-_f.y / (up * tan), -1.1, 1.12);
      rain.update(time, state, camera, dist, px, S); if (frame < 3) { rain.warm(); bolt.mesh.visible = true; } else if (frame === 3) bolt.mesh.visible = bolt.flash > .03;   // gölgelendiriciler açılışta derlensin, ilk yağmurda takılma olmasın

      // 1) Yardımcı dokular
      sea.renderSpec(); wakes.render(); if (skyDirty-- <= 0 || S.flash > .02) { sky.renderMap(); skyDirty = 5; }
      if (sky.updateEnvironment(scene, state, S, forceEnv)) forceEnv = false;
      // 2) Gölge haritası odağa oturtulur
      fitShadow(tan); renderer.shadowMap.needsUpdate = !shadowReady || frame % cfg.shadowEvery === 0; shadowReady = true;
      // 3) Suda yansıma (yalnız yüksek kalite)
      u.uReflOn.value = 0; if (cfg.reflect && reflRT) renderReflection();
      const ac = renderer.autoClear; renderer.autoClear = true;
      renderer.setRenderTarget(post.target); renderer.render(scene, camera);
      const sm_ = sun.shadow.map; if (sm_) { if (u.uShOn.value === 0) skyDirty = 0; u.uShMap.value = sm_.depthTexture; u.uShMat.value = sun.shadow.matrix; u.uShSize.value.copy(sun.shadow.mapSize); u.uShOn.value = 1; }
      // 4) Son işlem
      const zoom = 1 - sm(170, 980, dist), fd = Math.max(1, _v.copy(focus).sub(camera.position).dot(_f));
      P.focus = fd; P.dof = clamp((.10 + .90 * zoom) * env.tiltShift, 0, 1.6); P.tan = tan; P.exposure = S.exp * env.exposure * (1 + (state.storm * .55 + state.rain * .18) * (1 - S.dark)) ; P.bloom = (.085 + .075 * S.night) * env.bloom; P.threshold = lerp(1.35, .55, S.dark); P.ao = .85; P.aoRadius = clamp(dist * .016, 1.6, 9); P.fog = fog.density; post.uFin.uFade.value = env.fade; post.uSkyB.value = lerp(1, .3, S.dark); post.uFin.uNightF.value = S.dark * (1 - S.flash); post.uFin.uTint.value.set(1 + .07 * S.gold, 1 + .005 * S.gold, 1 - .10 * S.gold);
      post.run(camera, P, null); renderer.autoClear = ac;
    },
    dispose() { scene.remove(root); scene.fog = null; scene.environment = null; sky.dispose(); sea.dispose(); wakes.dispose(); post.dispose(); rain.dispose(); bolt.dispose(); noise.dispose(); reflRT?.dispose(); reflBlur?.dispose(); mRB.dispose(); sun.dispose(); },
  };
  // Parsel evresi .6'yı geçince keson yerine oturmuş sayılır: su orada biter, duvar köpüğü başlar
  function solid(x, z) {
    if (z <= 0 && z >= RAIL_Z1) for (let i = 0; i < PARCELS.length; i++) { const p = PARCELS[i]; if (env.parcels[i] > .6 && x >= p.x0 && x <= p.x1) return QUAY_Y; }
    return bed(x, z);
  }
  const P = { focus: 300, dof: 1, tan: .25, exposure: 1, bloom: .1, threshold: 1, ao: 1, aoRadius: 4, fog: 1e-4 };

  // Görüş alanının yere düşen izini kapsayan daire; doku pikseline kilitlenir ki kamera kayınca kenarlar titremesin
  const COR = [-1, 1, -1, 1], ROWS_ = [-1, -1, .92, .92];
  function fitShadow(tan) {
    const lim = Math.max(260, dist * 2.3), cy = camera.position.y - 6; _c.set(0, 0, 0); let n = 0; const hit = _hits;
    for (let i = 0; i < 4; i++) {
      const u = sky.u; _v.copy(u.uRZ.value).addScaledVector(u.uRX.value, COR[i]).addScaledVector(u.uRY.value, ROWS_[i]); const L = _v.length(); let t = _v.y < -1e-3 ? cy / -_v.y : 1e9; t = Math.min(t, lim / L);
      hit[i].copy(camera.position).addScaledVector(_v, t); hit[i].y = 4; _c.add(hit[i]); n++;
    }
    _c.multiplyScalar(1 / n); let r = 0; for (let i = 0; i < 4; i++) r = Math.max(r, hit[i].distanceTo(_c));
    r = clamp(r * 1.04 + 12, 60, 1400); const q = Math.pow(1.12, Math.ceil(Math.log(r) / Math.log(1.12))); if (q > shadowR || q < shadowR * .8) shadowR = q; r = shadowR;
    const L = S.lightDir, back = r * 1.3 + 420; // alçak güneşte uzaktaki uzun cisimler de gölge versin
    _r.set(0, 1, 0).cross(L).normalize(); _u.copy(L).cross(_r).normalize(); const texel = 2 * r / cfg.shadow; let a = _c.dot(_r), b = _c.dot(_u); a = Math.round(a / texel) * texel - a; b = Math.round(b / texel) * texel - b; _c.addScaledVector(_r, a).addScaledVector(_u, b);
    sun.target.position.copy(_c); sun.position.copy(_c).addScaledVector(L, back); sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
    const c = sun.shadow.camera; if (c.right !== r || c.far !== back + r * 1.3 + 60) { c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.near = 1; c.far = back + r * 1.3 + 60; c.updateProjectionMatrix(); }
    sun.shadow.normalBias = texel * 1.7; sun.shadow.bias = -Math.min(.0012, .10 / c.far * (1 + texel * 2)); sun.shadow.autoUpdate = S.lightI > .01;   // ışık sönükken harita çizilmez; castShadow'a dokunulmaz ki malzemeler yeniden derlenmesin
  }
  const _hits = [0, 1, 2, 3].map(() => new THREE.Vector3());

  // Ayna kamera: su düzleminin altından bakar, eğik yakın düzlem su altını keser
  function renderReflection() {
    const y = env.seaY, cp = camera.position; if (cp.y < y + .5) return;
    _v.set(cp.x, 2 * y - cp.y, cp.z); _r.copy(_f); _r.y *= -1; _r.add(_v); const e = camera.matrixWorld.elements; _u.set(-e[4], e[5], -e[6]); // yukarı vektörünün aynası
    _u.set(e[4], -e[5], e[6]).multiplyScalar(-1); reflCam.position.copy(_v); reflCam.up.copy(_u); reflCam.lookAt(_r); reflCam.updateMatrix(); reflCam.matrixWorld.copy(reflCam.matrix); reflCam.matrixWorldInverse.copy(reflCam.matrixWorld).invert();
    reflCam.near = camera.near; reflCam.far = camera.far; reflCam.projectionMatrix.copy(camera.projectionMatrix);
    _m.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse); sea.u.uReflM.value.copy(_m);
    // eğik kesme (Lengyel): düzlem y = deniz kotu
    const inv = reflCam.matrixWorldInverse, off = .05; _c.set(0, 1, 0).transformDirection(inv); _v.set(cp.x, y - off, cp.z).applyMatrix4(inv); _p.set(_c.x, _c.y, _c.z, -_v.dot(_c));
    const pe = reflCam.projectionMatrix.elements; _q.set((Math.sign(_p.x) + pe[8]) / pe[0], (Math.sign(_p.y) + pe[9]) / pe[5], -1, (1 + pe[10]) / pe[14]); _p.multiplyScalar(2 / _p.dot(_q)); pe[2] = _p.x; pe[6] = _p.y; pe[10] = _p.z + 1; pe[14] = _p.w; reflCam.projectionMatrixInverse.copy(reflCam.projectionMatrix).invert();
    const vs = sea.mesh.visible, vd = sky.dome.visible, vr = rain.mesh.visible, vb = bolt.mesh.visible, al = renderer.getClearAlpha(); renderer.getClearColor(_cc); sea.mesh.visible = sky.dome.visible = rain.mesh.visible = bolt.mesh.visible = false;
    renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(reflRT); renderer.autoClear = true; renderer.render(scene, reflCam); renderer.setClearColor(_cc, al);
    sea.mesh.visible = vs; sky.dome.visible = vd; rain.mesh.visible = vr; bolt.mesh.visible = vb; uRB.uIn.value = reflRT.texture; uRB.uH.value = .085; drawPass(renderer, mRB, reflBlur); sea.u.uReflS.value = reflRT.texture; sea.u.uRefl.value = reflBlur.texture; sea.u.uReflOn.value = 1;
  }
  const _cc = new THREE.Color();

  env.setQuality(quality); if (heightTex) env.setSeabed(heightTex); const sz = renderer.getSize(new THREE.Vector2()); env.resize(sz.x, sz.y, renderer.getPixelRatio());
  return env;
}
