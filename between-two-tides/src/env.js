// Ortam: deniz, gün ışığı, gölge, hava ve son işlem. Oyun yalnız state değerlerini yazar, gerisi burada.
import * as THREE from 'three';
import { U } from './kit.js';
import { QUAY_Y, PARCELS, RAIL_Z1 } from './specs.js';
import { bakeNoise, YARD, drawYard } from './env-util.js';
import { patchLook, dayState, LOOK } from './look.js';
import { createWakes } from './env-wake.js';
import { createSea, WIND } from './sea.js';
import { createPost } from './post.js';
const QUAL = { low: { shadow: 1024, every: 3, wake: 1024, dpr: 1.25 }, mid: { shadow: 2048, every: 2, wake: 1536, dpr: 2 }, high: { shadow: 4096, every: 1, wake: 2048, dpr: 2 } };
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), sm = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export function createEnv(renderer, scene, camera, { quality = 'mid', wakeArea = { x: -860, z: -40, w: 1720, h: 1100 } } = {}) {
  const ext = renderer.extensions, type = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType, noise = bakeNoise(renderer); patchLook(noise.texture, quality === 'low');
  renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; renderer.info.autoReset = false;
  const state = { hour: 14, tide: 0, wind: .3, rain: 0, fog: 0, storm: 0 }, S = { sun: LOOK.sun, sky: LOOK.sky, gnd: LOOK.gnd, sea: [1, 1, 1], dir: new THREE.Vector3(), night: 0, gloom: 0 };
  const wakes = createWakes(renderer, type, wakeArea, 1024), sea = createSea(noise.texture, wakes), post = createPost(renderer, type), sun = new THREE.DirectionalLight('#ffffff', 1); sun.castShadow = true; sun.shadow.camera.near = 1; scene.fog = new THREE.FogExp2(0xffffff, 1e-6); scene.background = null; renderer.setClearColor(0x0a5a6a, 1);
  const lamps = new Map(); let lampsDirty = false; YARD.P[1] = QUAY_Y; YARD.P[2] = 34; const root = new THREE.Group(); root.name = 'env'; root.add(sun, sun.target, sea.mesh); scene.add(root);
  const focus = new THREE.Vector3(), _f = new THREE.Vector3(), _v = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _c = new THREE.Color(); let dist = 400, cfg = QUAL.mid, time = 0, frame = 0, vw = 1, vh = 1, dp = 1, bed = null, ready = false, shR = 0, flash = 0, next = 5, age = 99;
  const solid = (x, z) => { if (z <= 0 && z >= RAIL_Z1) for (let i = 0; i < PARCELS.length; i++) { const p = PARCELS[i]; if (env.parcels[i] > .6 && x >= p.x0 && x <= p.x1) return QUAY_Y; } return bed(x, z); };
  const env = {
    state, sun, section: false, cutX: 1e6, parcels: [1, 0, 0, 0, 0], seaY: 0, night: 0, quality, windDir: WIND, sky: S, ink: 1, onStrike: null, waveAt: sea.waveAt, post, sea,
    addWake: (id, o) => wakes.set(id, o), removeWake: (id) => wakes.remove(id),
    addLamp(id, { x, z, r = 46, color = '#FFC98A', power = 1 }) { lamps.set(id, { x, z, r, power, c: new THREE.Color(color) }); lampsDirty = true; }, removeLamp(id) { if (lamps.delete(id)) lampsDirty = true; },
    setSeabed(fn, reg) { bed = fn; sea.setBed(solid, reg); }, refreshSeabed(reg) { if (bed) sea.setBed(solid, reg); }, setFocus(v, d) { focus.copy(v); dist = Math.max(5, d); },
    setQuality(q) { if (!QUAL[q]) return; cfg = QUAL[q]; env.quality = q; sea.setQuality(q); wakes.setResolution(cfg.wake); post.setQuality(q); if (sun.shadow.mapSize.x !== cfg.shadow) { sun.shadow.mapSize.set(cfg.shadow, cfg.shadow); sun.shadow.map?.depthTexture?.dispose(); sun.shadow.map?.dispose(); sun.shadow.map = null; ready = false; } if (vw > 1) env.resize(vw, vh, dp); },
    resize(w, h, dpr = renderer.getPixelRatio()) { vw = w; vh = h; dp = dpr; const r = Math.min(dpr, cfg.dpr); renderer.setPixelRatio(r); renderer.setSize(w, h, false); post.resize(w * r, h * r); },
    update(dt, t) {
      time = t; dayState(state.hour, state, S); LOOK.flat[0] = env.section ? 1 : 0; if (env.section) S.dir.set(.60, .62, .50).normalize(); sea.u.uCut.value = env.section ? env.cutX : 1e6; if (state.storm > .3) { next -= dt * state.storm; if (next <= 0) { next = 3 + Math.random() * 9; age = 0; env.onStrike?.(); } } age += dt; const e = (o, k) => (age > o ? Math.exp(-(age - o) * k) : 0); flash = age < 1.2 ? (e(0, 13) * .9 + e(.11, 16) * .5 + e(.24, 7) * .7) * (1 - age / 1.2) : 0;
      env.night = S.night; env.seaY = state.tide; U.uTime.value = t; U.uNight.value = S.night; U.uWet.value += (clamp(state.rain * 1.2 + state.storm * .3) - U.uWet.value) * Math.min(1, dt * .35 + (frame === 0 ? 1 : 0));
      LOOK.cloud[0] = -t * 3.4; LOOK.cloud[1] = t * 2.1; LOOK.cloud[2] = .16 * (1 - S.night * .8) + state.storm * .1; LOOK.cloud[3] = t; const k = Math.max(state.fog * .70, state.rain * .10); LOOK.mist[3] = k; for (let i = 0; i < 3; i++) LOOK.mist[i] = (S.sky[i] * .55 + S.sun[i] * .42) * (i === 2 ? 1.02 : 1.04); LOOK.rim[3] = .5 * (1 - S.night * .55) * (1 - S.gloom * .5);
      YARD.P[0] = lamps.size ? YARD.max * .85 * sm(.12, .75, S.night) : 0; if (lampsDirty) { lampsDirty = false; drawYard(lamps); } sea.update(t, state, S.sea); wakes.update(t, dt);
    },
    skyCol: () => skyCol(),
    render() {
      frame++; renderer.info.reset(); camera.updateMatrixWorld(); const e = camera.matrixWorld.elements; _f.set(-e[8], -e[9], -e[10]); const hw = (camera.right - camera.left) / 2 / camera.zoom, hh = (camera.top - camera.bottom) / 2 / camera.zoom, mpp = 2 * hh / Math.max(1, post.height); sea.u.uPx.value = mpp * 1.2;
      wakes.render(); fit(hw, hh); if (!sun.shadow.map) { sea.mesh.visible = false; sea.u.uShOn.value = 0; } renderer.shadowMap.needsUpdate = !ready || frame % cfg.every === 0; ready = true; const ac = renderer.autoClear; renderer.autoClear = true; if (env.section) renderer.setClearColor(skyCol(), 1); else renderer.setClearColor(0x0a5a6a, 1); renderer.setRenderTarget(post.target); renderer.render(scene, camera);
      const m = sun.shadow.map, u = sea.u; if (m && !u.uShOn.value) { sea.mesh.visible = true; frame--; ready = false; u.uShOn.value = 1; u.uShMap.value = m.depthTexture; return env.render(); } if (m) { u.uShMap.value = m.depthTexture; u.uShMat.value = sun.shadow.matrix; u.uShSize.value.copy(sun.shadow.mapSize); u.uShOn.value = 1; }
      const f = post.u, st = state; f.uTime.value = time; f.uFlash.value = flash; f.uGloom.value = S.gloom; f.uNight.value = S.night; f.uRain.value.set(st.rain, .72 * S.sun[0] + .1, .78 * S.sun[1] + .1, .86 * S.sun[2] + .12); f.uAOc.value.set(.44 - .16 * S.night, .32 - .08 * S.night, .56);
      post.run(camera, { halfW: hw, halfH: hh, ao: .95, ink: .85 * env.ink * (1 - sm(.55, 1.6, mpp) * .55), inkPx: Math.max(1, post.height / 900), bloom: .10 + .55 * S.night, threshold: 1.02 }, null); renderer.autoClear = ac;
    },
  };
  // Kesit görünümünün düz gökyüzü: gündüz turkuaz, akşam şeftali, gece mor
  function skyCol() { const g = clamp((S.sun[0] - S.sun[2]) * 1.5 - .42), n = S.night, k = S.gloom * .6; const a = Math.min(1, g * 2), b = Math.max(0, g * 2 - 1); _c.setRGB(.38 + .60 * a, .84 + .03 * a - .33 * b, .78 - .20 * a - .26 * b); const l = .6; _c.r += (l * .62 - _c.r) * k; _c.g += (l * .72 - _c.g) * k; _c.b += (l * .86 - _c.b) * k; _c.r += (.040 - _c.r) * n; _c.g += (.034 - _c.g) * n; _c.b += (.150 - _c.b) * n; return _c; }
  // Gölge haritası görünen zemini kapsar ve doku pikseline kilitlenir
  function fit(hw, hh) { const sy = Math.max(.5, -_f.y), r0 = Math.hypot(hw, hh / sy) * 1.02 + 34; const q = Math.pow(1.12, Math.ceil(Math.log(r0) / Math.log(1.12))); if (q > shR || q < shR * .8) shR = q; const r = shR, L = S.dir, back = r + 320; _v.copy(focus); _v.y = QUAY_Y; _r.set(0, 1, 0).cross(L).normalize(); _u.copy(L).cross(_r).normalize(); const tx = 2 * r / cfg.shadow; let a = _v.dot(_r), b = _v.dot(_u); a = Math.round(a / tx) * tx - a; b = Math.round(b / tx) * tx - b; _v.addScaledVector(_r, a).addScaledVector(_u, b);
    sun.target.position.copy(_v); sun.position.copy(_v).addScaledVector(L, back); sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); const c = sun.shadow.camera; if (c.right !== r || c.far !== back + r + 60) { c.left = c.bottom = -r; c.right = c.top = r; c.far = back + r + 60; c.updateProjectionMatrix(); } sun.shadow.normalBias = tx * 1.6; sun.shadow.bias = -Math.min(.0015, .12 / c.far * (1 + tx * 2)); }
  env.setQuality(quality); const sz = renderer.getSize(new THREE.Vector2()); env.resize(sz.x, sz.y, renderer.getPixelRatio()); return env;
}
