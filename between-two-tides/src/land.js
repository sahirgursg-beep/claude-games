// Kara modülü: arazi, liman platformu, şehir, ağaçlar, yollar, asma köprü. Sözleşme: docs/MIMARI.md
import * as THREE from 'three';
import { U } from './kit.js';
import { HIGHWAY_Z, GATE, RAIL_Z1, RAIL_TRACKS, QUAY_Y } from './specs.js';
import { L, Mesher, makeNoiseTextures, lightPoints, growDepth } from './land-util.js';
import { createTerrain, createMask, heightAt, TUNNEL, CORR_Y } from './land-terrain.js';
import { landMaterial } from './land-mat.js';
import { yardMap } from './yardmap.js';
import { createPort, buildRail, buildPortal } from './land-port.js';
import { RoadBuilder } from './land-roads.js';
import { createCity } from './land-city.js';
import { createTrees, createYardTrees } from './land-trees.js';
import { ferrisWheel, lighthouseBeam } from './land-marks.js';
import { createBridge } from './land-bridge.js';

const HW_Y = CORR_Y + .16;
export function createLand(scene) {
  makeNoiseTextures(); const T = [performance.now()], tick = () => T.push(performance.now());
  const group = new THREE.Group(); group.name = 'kara'; const mask = createMask();
  const ctx = { group, mask, rb: new RoadBuilder(), roads: [], moorings: [], lights: [], trees: [], rocks: [], palmsAt: [] }, { rb, roads, lights, palmsAt } = ctx;
  group.add(createTerrain(mask)); tick();
  const port = createPort(group, ctx.moorings); tick();
  // ---- sahil yolu, demiryolu, tüneller, gezinti yolu ----
  const st = new Mesher({ verts: 20000 }); buildRail(st, 1700);
  for (const [x, z, d, w, h] of [[-1493, HIGHWAY_Z, -1, 19, 8.2], [TUNNEL.x0 - 7, HIGHWAY_Z, 1, 19, 8.2], [TUNNEL.x1 + 7, HIGHWAY_Z, -1, 19, 8.2], [1692, HIGHWAY_Z, 1, 19, 8.2], [1692, (RAIL_TRACKS[0] + RAIL_TRACKS[1]) / 2, 1, 13.5, 8.6]]) buildPortal(st, x, z, CORR_Y, d, w, h);
  roads.push({ pts: rb.ribbon([[-1515, HIGHWAY_Z], [1715, HIGHWAY_Z]], { w: 18, type: 1, y: HW_Y, step: 40, smooth: false, keep: 1 }), w: 18, lanes: [3.2, 6.7], name: 'sahil', level: 1 });
  const gx = GATE.x, gy = HW_Y - .03; rb.quad([gx - 34.6, gy, RAIL_Z1 - .2], [gx + 34.6, gy, RAIL_Z1 - .2], [gx + 42, gy, HIGHWAY_Z + 8.6], [gx - 42, gy, HIGHWAY_Z + 8.6], 4);
  roads.push({ pts: [[gx + 5, HW_Y, HIGHWAY_Z + 5], [gx + 5, HW_Y, RAIL_Z1]], w: 9, lanes: [0], name: 'kapi-giris', level: 1 }, { pts: [[gx - 5, HW_Y, RAIL_Z1], [gx - 5, HW_Y, HIGHWAY_Z + 5]], w: 9, lanes: [0], name: 'kapi-cikis', level: 1 });
  rb.ribbon([[-406, -236.6], [-114, -236.6]], { w: 7.4, type: 3, y: CORR_Y + .12, t0: 1.6, smooth: false }); rb.ribbon([[118, -234], [900, -234]], { w: 6, type: 3, y: CORR_Y + .1, t0: 6, smooth: false });
  for (let x = -402; x < -118; x += 11) if (Math.abs(x + 374) > 17) palmsAt.push({ x, z: -233.8, t0: 2.6 + (x + 402) / 400 }); for (let x = -540; x < -410; x += 13) palmsAt.push({ x, z: -236.2, y: 2.4, t0: 1.7 }); for (let x = 126; x < 880; x += 13) palmsAt.push({ x, z: -238.4, t0: 6.1 + x / 900 });
  for (let x = -540; x < 900; x += 18) if (Math.abs(x + 70) > 30) palmsAt.push({ x, z: HIGHWAY_Z, y: HW_Y - .1, t0: 4 + Math.abs(x + 200) / 420 });
  lampPosts(ctx); const city = createCity(ctx); tick();
  const fw = ferrisWheel(group, lights); fw.base((ctx.extra = new Mesher({ verts: 2000, grow: true }))); const em = new THREE.Mesh(ctx.extra.build(), landMaterial('city')); em.castShadow = em.receiveShadow = true; em.customDepthMaterial = growDepth(); em.name = 'dolap-ayak'; group.add(em);
  const bridge = createBridge(ctx); tick(); const trees = createTrees(ctx); tick();
  const yt = createYardTrees(group); const sm = new THREE.Mesh(st.build(), landMaterial('static')); sm.name = 'sabit'; sm.receiveShadow = true; group.add(sm, rb.mesh()); const lp = lightPoints(lights); lp.name = 'isiklar'; group.add(lp); tick();
  scene.add(group); const beam = lighthouseBeam(group);
  let target = 1; const uC = L.uCity;
  const setCity = (l, animate = false) => { target = l; if (!animate || l < uC.value) uC.value = l; city.setLevel(l); trees.setLevel(l); }; setCity(1); tick();
  return {
    group, heightAt, yard: yardMap, yardTrees: yt, setParcel: port.setParcel, setCity, setBridge: bridge.setBridge,
    // 0 telefon: ağaç/ev gölgesi yok, uzak ağaçların yarısı · 1 orta: evler ve ağaçlar gölgesiz · 2 tam
    setDetail(q) { group.traverse((o) => { if (/^(ev|palmiye|agac-yakin)/.test(o.name)) o.castShadow = q > 1; if (/^(apartman|yapilar)/.test(o.name)) o.castShadow = q > 0; }); trees.setDensity(q > 0 ? 1 : .5); }, roads, moorings: ctx.moorings, railY: QUAY_Y + .56, stats: { ms: T.slice(1).map((t, i) => Math.round(t - T[i])), trees: trees.total, houses: city.houses, mids: city.mids, towers: city.towers, lights: lights.length },
    update(dt, t, env) { if (env && env.wind !== undefined) L.uWind.value = env.wind; if (uC.value < target) uC.value = Math.min(target, uC.value + dt * .22 * Math.max(1, target - uC.value)); fw.wheel.visible = uC.value > 4.6; if (fw.wheel.visible) fw.wheel.rotation.z = t * .05; const n = U.uNight.value; beam.visible = n > .25; if (beam.visible) { beam.material.opacity = (n - .25) * .16; beam.rotation.y = t * .8; } },
  };
}
// Sahil yolu lambaları: ortadaki refüjde çift kollu direkler
function lampPosts({ group, lights }) {
  const m = new Mesher({ verts: 400 }); m.kind(18).color('#C9CED0').cyl(.16, .1, 9, 0, 0, 0, 6, { cap: false }); for (const s of [-1, 1]) { m.beam([0, 8.6, 0], [0, 9.5, s * 2.6], .13); m.box(.34, .16, 1.1, 0, 9.42, s * 3); m.kind(6, 4).color('#FFD79A').box(.26, .06, .9, 0, 9.36, s * 3, { faces: 6 }); m.kind(18).color('#C9CED0'); }
  const xs = []; for (let x = -1458; x < 1690; x += 36) if ((x < TUNNEL.x0 - 10 || x > TUNNEL.x1 + 12) && Math.abs(x + 70) > 24) xs.push(x); const I = new THREE.InstancedMesh(m.build(), landMaterial('static'), xs.length), M = new THREE.Matrix4(); xs.forEach((x, i) => { I.setMatrixAt(i, M.makeTranslation(x, HW_Y, HIGHWAY_Z)); for (const s of [-3, 3]) lights.push({ x, y: HW_Y + 9.2, z: HIGHWAY_Z + s, t0: 0, size: 2.6, hex: '#FFC57A' }); }); I.receiveShadow = true; I.castShadow = false; I.computeBoundingSphere(); I.name = 'lamba-direk'; group.add(I);
}
