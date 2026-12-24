// Hava olayları: yağmur çizgileri (tek çizim çağrısı) ve şimşek (parlama + gökte çatallı çizgi).
import * as THREE from 'three';
import { rng } from './kit.js';
import { WIND } from './env-sea.js';

export function createRain(max = 7000) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const R = rng(5), a = new Float32Array(max * 4); for (let i = 0; i < a.length; i++) a[i] = R(); g.setAttribute('aS', new THREE.InstancedBufferAttribute(a, 4));
  const u = { uB: { value: 200 }, uC: { value: new THREE.Vector3() }, uT: { value: 0 }, uDir: { value: new THREE.Vector3(0, -1, 0) }, uCol: { value: new THREE.Vector3() }, uA: { value: 0 }, uW: { value: .001 } };
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      attribute vec4 aS; uniform float uB, uT, uW; uniform vec3 uC, uDir; varying float vA; varying float vX;
      void main(){ float sp = .85 + .4*aS.w; vec3 q = aS.xyz*uB + uDir*(uT*uB*1.15*sp);
        vec3 c = mod(q - uC + uB*.5, uB) - uB*.5 + uC; vec3 toC = cameraPosition - c; float d = length(toC);
        vec3 side = normalize(cross(uDir, toC)); float w = d*uW*(.42 + .40*aS.w);
        vec3 p = c + side*w*position.x - uDir*position.y*uB*(.009 + .010*aS.w);
        vA = smoothstep(uB*.04, uB*.22, d)*(1. - smoothstep(uB*.75, uB*1.05, d))*(.45 + .55*aS.w)*(.35 + .65*position.y); vX = position.x;
        gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); }`,
    fragmentShader: 'varying float vA; varying float vX; uniform vec3 uCol; uniform float uA; void main(){ gl_FragColor = vec4(uCol, vA*uA*(1.-vX*vX)); }',
  }));
  m.frustumCulled = false; m.renderOrder = 950; m.visible = false; m.raycast = () => {}; m.name = 'envRain';
  const f = new THREE.Vector3();
  return {
    mesh: m, limit: max,
    update(t, st, camera, dist, px, S) {
      const k = Math.min(1, st.rain); m.visible = k > .02; if (!m.visible) return;
      g.instanceCount = Math.floor(this.limit * (.25 + .75 * k)); const B = Math.min(620, Math.max(36, dist * .95)); camera.getWorldDirection(f);
      u.uB.value = B; u.uC.value.copy(camera.position).addScaledVector(f, B * .52); u.uT.value = t % 997; u.uW.value = px * 1.05;
      const w = .10 + st.wind * .32 + st.storm * .22; u.uDir.value.set(WIND.x * w, -1, WIND.z * w).normalize();
      const n = .35 + S.flash; u.uCol.value.set(S.hor[0] * .9 + n * .06, S.hor[1] * .95 + n * .07, S.hor[2] + n * .075); u.uA.value = .34 * Math.min(1, k * 1.6);
    },
    warm() { if (!m.visible) { m.visible = true; g.instanceCount = 0; } },
    dispose() { g.dispose(); m.material.dispose(); },
  };
}

export function createLightning() {
  const N = 420, pos = new Float32Array(N * 4 * 3), idx = []; for (let i = 0; i < N; i++) { const o = i * 4; idx.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uI: { value: 0 } }, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'void main(){ gl_Position = projectionMatrix*viewMatrix*vec4(position,1.); gl_Position.z = min(gl_Position.z, gl_Position.w*.99999); }', fragmentShader: 'uniform float uI; void main(){ gl_FragColor = vec4(vec3(5.5,7.5,8.5)*uI, 1.); }' }));
  m.frustumCulled = false; m.visible = false; m.renderOrder = 940; m.raycast = () => {}; m.name = 'envBolt';
  let q = 0, next = 6, age = 99, power = 1; const right = new THREE.Vector3(), f = new THREE.Vector3();
  function seg(ax, ay, bx, by, w, C) { // ekrana dönük parça; ax,ay: yatay kayma ve yükseklik
    if (q >= N) return; const o = q * 12; for (let k = 0; k < 4; k++) { const e = k === 0 || k === 3, x = (e ? ax : bx) + (k < 2 ? -w : w), y = e ? ay : by; pos[o + k * 3] = C.x + right.x * x; pos[o + k * 3 + 1] = y; pos[o + k * 3 + 2] = C.z + right.z * x; } q++;
  }
  function walk(x, y, y1, w, drift, C, depth) { const st = (y - y1) / 26; for (let i = 0; i < 26 && y > y1; i++) { const nx = x + (Math.random() - .5 + drift) * st * 1.25, ny = y - st * (.7 + Math.random() * .6); seg(x, y, nx, ny, w, C); if (depth < 2 && Math.random() < .16) walk(nx, ny, ny - (ny - y1) * (.25 + Math.random() * .35), w * .45, (Math.random() - .5) * 1.4, C, depth + 1); x = nx; y = ny; } }
  const C = new THREE.Vector3(); g.setDrawRange(0, 0);
  const L = {
    mesh: m, flash: 0, onStrike: null,
    strike(camera, near) { // görüş yönünde, ufka yakın bir yere düşer
      camera.getWorldDirection(f); f.y = 0; f.normalize(); right.set(-f.z, 0, f.x);
      const d = near ?? 1500 + Math.random() * 3800; C.copy(camera.position).addScaledVector(f, d).addScaledVector(right, (Math.random() - .5) * d * .7);
      q = 0; walk(0, 900 + Math.random() * 300, 0, 2.2 + d * .0008, 0, C, 0); g.setDrawRange(0, q * 6); g.attributes.position.needsUpdate = true; age = 0; power = Math.min(1, .45 + 900 / d); L.onStrike?.(d, power);
    },
    update(dt, storm, camera) {
      if (storm > .3) { next -= dt * storm; if (next <= 0) { next = 3 + Math.random() * 9; L.strike(camera); } }
      age += dt; const a = age, e = (o, k) => (a > o ? Math.exp(-(a - o) * k) : 0); L.flash = a < 1.4 ? power * (e(0, 13) * .9 + e(.11, 16) * .55 + e(.24, 7) * .7) * (1 - a / 1.4) : 0;
      m.visible = L.flash > .03; m.material.uniforms.uI.value = L.flash;
    },
    dispose() { g.dispose(); m.material.dispose(); },
  };
  return L;
}
