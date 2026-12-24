// Oyun kamerası: hedef noktası, uzaklık, yön ve yükseklik açısı. Bütün hareketler yumuşak sönümlenir.
import * as THREE from 'three';
import { QUAY_Y } from './specs.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// 2.5D: açı sabittir (45° yön, 35° yükseklik). d eski uzaklık birimidir; görünen yarı boy = d*TAN.
export const AZ = Math.PI / 4, EL = 35 * Math.PI / 180, TAN = Math.tan(14 * Math.PI / 180), DMIN = 90, DMAX = 1150;
export class Cam {
  constructor(el) {
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000); this.el = el; this.asp = 1;
    this.t = new THREE.Vector3(14, QUAY_Y, -30); this.d = 330; this.az = AZ; this.elv = EL;       // hedef değerler
    this.T = this.t.clone(); this.D = 900; this.A = AZ; this.E = EL;                               // görünen değerler
    this.lock = null; this.enabled = true; this.idle = 0; this.vx = this.vz = 0; this.ptr = new Map(); this.moved = 0; this.onTap = null; this.onDrag = null; this.onHover = null; this.keys = new Set(); this.ray = new THREE.Raycaster(); this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -QUAY_Y); this._v = new THREE.Vector2(); this._p = new THREE.Vector3(); this.wide = 1;
    el.addEventListener('pointerdown', (e) => this.down(e)); el.addEventListener('pointermove', (e) => this.move(e)); for (const k of ['pointerup', 'pointercancel']) el.addEventListener(k, (e) => this.up(e));
    el.addEventListener('wheel', (e) => { e.preventDefault(); if (!this.enabled) return; const f = Math.exp(clamp(e.deltaY, -120, 120) * .0016), p = this.ground(e.clientX, e.clientY); const d = clamp(this.d * f, DMIN, DMAX); if (p && f < 1) { const k = 1 - d / this.d; this.t.x += (p.x - this.t.x) * k; this.t.z += (p.z - this.t.z) * k; } this.d = d; this.lock = null; this.idle = 0; }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => { if (!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) this.keys.add(e.key.toLowerCase()); }); addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase())); addEventListener('blur', () => this.keys.clear());
  }
  // Ekran noktasının beton düzlemindeki karşılığı
  ground(x, y, h = QUAY_Y) { const r = this.el.getBoundingClientRect(); this._v.set((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2); this.ray.setFromCamera(this._v, this.cam); this.plane.constant = -h; return this.ray.ray.intersectPlane(this.plane, this._p) ? { x: this._p.x, z: this._p.z } : null; }
  down(e) { this.idle = 0; try { this.el.setPointerCapture(e.pointerId); } catch {} this.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, b: e.button, t: performance.now() }); if (this.ptr.size === 1) { this.moved = 0; this.drag = this.onDrag?.('start', e) || false; } else { if (this.drag) { this.onDrag?.('cancel', e); this.drag = false; } this.moved = 99; } this.vx = this.vz = 0; }
  move(e) {
    const p = this.ptr.get(e.pointerId); if (!p) { this.onHover?.(e); return; } if (!this.enabled) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; const o = [...this.ptr.values()]; this.moved = Math.max(this.moved, Math.hypot(e.clientX - p.sx, e.clientY - p.sy));
    if (this.ptr.size === 1) {
      if (this.drag) { this.onDrag('move', e); } else if (this.moved > 5) { if (p.b === 2 || p.b === 1 || e.shiftKey) { this.pan(p.x, p.y, e.clientX, e.clientY); } else this.pan(p.x, p.y, e.clientX, e.clientY); this.lock = null; }
    } else if (this.ptr.size === 2) {
      const q = o.find((v) => v !== p), a0 = Math.atan2(p.y - q.y, p.x - q.x), l0 = Math.hypot(p.x - q.x, p.y - q.y), a1 = Math.atan2(e.clientY - q.y, e.clientX - q.x), l1 = Math.hypot(e.clientX - q.x, e.clientY - q.y); let da = a1 - a0; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      this.d = clamp(this.d * l0 / Math.max(20, l1), DMIN, DMAX); this.pan((p.x + q.x) / 2, (p.y + q.y) / 2, (e.clientX + q.x) / 2, (e.clientY + q.y) / 2, 1); this.lock = null;
    }
    p.x = e.clientX; p.y = e.clientY;
  }
  pan(x0, y0, x1, y1, k = 1) { const r = this.el.getBoundingClientRect(), s = 2 * this.D * this.wide * TAN / r.height, dx = (x1 - x0) * s * k, dy = (y1 - y0) * s / Math.sin(EL) * k, c = Math.cos(this.az), n = Math.sin(this.az); const mx = -dx * c - dy * n, mz = dx * n - dy * c; this.t.x += mx; this.t.z += mz; this.vx = mx; this.vz = mz; this.T.x += mx; this.T.z += mz; }
  up(e) { const p = this.ptr.get(e.pointerId); if (!p) return; this.ptr.delete(e.pointerId); if (this.drag) { this.onDrag('end', e, this.moved); this.drag = false; if (this.moved < 7) this.onTap?.(e); return; } if (this.moved < 7 && this.ptr.size === 0 && p.b === 0) this.onTap?.(e); }
  fly(x, z, d, az, elv) { this.lock = null; this.t.set(x, QUAY_Y, z); if (d) this.d = d; this.vx = this.vz = 0; }
  follow(fn, d) { this.lock = fn; if (d) this.d = d; }
  update(dt) {
    this.idle += dt; const K = this.keys; if (this.enabled) { const s = this.d * .55 * dt, c = Math.cos(this.az), n = Math.sin(this.az); let x = 0, y = 0; if (K.has('a') || K.has('arrowleft')) x -= s; if (K.has('d') || K.has('arrowright')) x += s; if (K.has('w') || K.has('arrowup')) y -= s; if (K.has('s') || K.has('arrowdown')) y += s; if (x || y) { this.t.x += x * c + y * n; this.t.z += -x * n + y * c; this.lock = null; } }
    if (!this.ptr.size && (Math.abs(this.vx) > .01 || Math.abs(this.vz) > .01)) { this.t.x += this.vx; this.t.z += this.vz; const f = Math.exp(-dt * 7); this.vx *= f; this.vz *= f; }
    if (this.lock) { const p = this.lock(); if (p) { this.t.x = p.x; this.t.z = p.z; } else this.lock = null; }
    this.t.x = clamp(this.t.x, -760, 720); this.t.z = clamp(this.t.z, -620, 620);
    const k = 1 - Math.exp(-dt * 6.5), k2 = 1 - Math.exp(-dt * 5); this.T.lerp(this.t, k); this.D += (this.d - this.D) * k2; this.A += (this.az - this.A) * k; this.E += (this.elv - this.E) * k;
    const C = this.cam, hh = this.D * this.wide * TAN, hw = hh * this.asp, ce = Math.cos(this.E), B = 1500; C.left = -hw; C.right = hw; C.top = hh; C.bottom = -hh; C.near = 100; C.far = 3400; C.updateProjectionMatrix();
    C.position.set(this.T.x + Math.sin(this.A) * ce * B, this.T.y + Math.sin(this.E) * B + 6, this.T.z + Math.cos(this.A) * ce * B); C.up.set(0, 1, 0); C.lookAt(this.T.x, this.T.y + 6, this.T.z);
  }
}
