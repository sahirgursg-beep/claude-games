// Saha zemini haritası: hangi nokta döşeli (R), hangisi yol (G). Yapılar ve kamyon yolları işlenir, kenarlar yumuşatılır;
// zemin gölgelendiricisi eşikleyince köşeleri yuvarlak, birbirine karışan döşemeler çıkar. Boş yerler çayır kalır.
import * as THREE from 'three';
import { CELL, YARD_Z0, YARD_Z1, QUAY_X0, QUAY_X1, NROAD_Z, APRON_ROAD_Z, ROWS, GATE } from './specs.js';
import { L } from './land-util.js';
const S = 1.75, W = Math.round((QUAY_X1 - QUAY_X0) / S), H = Math.round((YARD_Z0 - YARD_Z1) / S), NR = ROWS + 2;
const raw = [new Uint8Array(W * H), new Uint8Array(W * H)], tmp = new Uint16Array(W * H), px = new Uint8Array(W * H * 4), tex = new THREE.DataTexture(px, W, H); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.clone = () => tex;
L.uYard = { value: tex }; L.uYardR = { value: new THREE.Vector4(QUAY_X0, YARD_Z0, 1 / (QUAY_X1 - QUAY_X0), 1 / (YARD_Z1 - YARD_Z0)) };
let dirty = false;
const rect = (c, x0, z0, x1, z1) => { const a = Math.max(0, Math.round((x0 - QUAY_X0) / S)), b = Math.min(W, Math.round((x1 - QUAY_X0) / S)), p = Math.max(0, Math.round((YARD_Z0 - z1) / S)), q = Math.min(H, Math.round((YARD_Z0 - z0) / S)); for (let j = p; j < q; j++) raw[c].fill(255, j * W + a, j * W + b); dirty = true; };
const line = (x0, z0, x1, z1, r = 6.2) => rect(1, Math.min(x0, x1) - r, Math.min(z0, z1) - r, Math.max(x0, x1) + r, Math.max(z0, z1) + r);
const colX = (c) => c * CELL + CELL / 2, nodeZ = (k) => (k === 0 ? APRON_ROAD_Z : k === NR - 1 ? NROAD_Z : YARD_Z0 - (k - 1) * CELL - CELL / 2);
export const yardMap = {
  rebuild(sim) {
    raw[0].fill(0); raw[1].fill(0); const roads = (p) => { if (p) for (let i = 1; i < p.length; i++) line(colX(p[i - 1][0]), nodeZ(p[i - 1][1]), colX(p[i][0]), nodeZ(p[i][1])); };
    const gc = Math.floor(GATE.x / CELL);
    for (const b of sim.builds) {
      const [w, d] = sim.footOf(b.kind, b.rot), x0 = b.c * CELL, z1 = YARD_Z0 - b.r * CELL; if (b.kind !== 'park' && b.kind !== 'wind') rect(0, x0 - 3.4, z1 - d * CELL - 3.4, x0 + w * CELL + 3.4, z1 + 3.4);
      if (['park', 'wind', 'lighthouse', 'office', 'customs', 'tower', 'workshop'].includes(b.kind)) continue;
      const rows = b.cols ? [b.rot === 180 ? b.r + d : b.r + 1] : [b.r + 1, b.r + d];                            // kamyonun girdiği sıra
      for (const k of rows) for (const c of [b.c - 1, b.c + w]) if (sim.open(sim.grid, c, k)) { roads(sim.path(c, k, Math.max(b.c, Math.min(b.c + w - 1, c)), 0)); roads(sim.path(gc, NR - 1, c, k)); }
    }
    this.commit();
  },
  // Kamyon geçen yer yola döner
  tread(trucks) { let n = 0; for (const t of trucks) { if (t.hid || t.z > YARD_Z0 || t.z < YARD_Z1) continue; const i = Math.round((t.x - QUAY_X0) / S), j = Math.round((YARD_Z0 - t.z) / S); if (i < 0 || j < 0 || i >= W || j >= H || raw[1][j * W + i] || raw[0][j * W + i]) continue; rect(1, t.x - 4.4, t.z - 4.4, t.x + 4.4, t.z + 4.4); n++; } if (n) this.commit(); return n; },
  commit() { // iki geçişli kutu yumuşatma
    if (!dirty) return; dirty = false; const R = 2; for (let c = 0; c < 2; c++) { const a = raw[c]; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let s = 0; for (let k = -R; k <= R; k++) s += a[j * W + Math.min(W - 1, Math.max(0, i + k))]; tmp[j * W + i] = s; } for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let s = 0; for (let k = -R; k <= R; k++) s += tmp[Math.min(H - 1, Math.max(0, j + k)) * W + i]; px[(j * W + i) * 4 + c] = s / 25; } } for (let i = 3; i < px.length; i += 4) px[i] = 255; tex.needsUpdate = true;
  },
  // 0 çayır .. 1 döşeli
  at(x, z) { const i = Math.round((x - QUAY_X0) / S), j = Math.round((YARD_Z0 - z) / S); if (i < 0 || j < 0 || i >= W || j >= H) return 1; const g = (j * W + i) * 4; return Math.max(px[g], px[g + 1]) / 255; },
};
