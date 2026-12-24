// Gemiler: beş konteyner gemisi sınıfı + liman tekneleri (römorkör, kılavuz botu, balıkçı, yelkenli, tarama gemisi).
// Tekne yüzeyi çözümlemeli (analitik) kesit fonksiyonundan örneklenir: silüet gerçek eğridir, normaller türevden gelir.
// Yerel eksen: +X baş, +Y yukarı, +Z sancak. y=0 yüklü su hattı, merkez gemi ortası.
//
// Çizim çağrısı bütçesi (gemi başına): gövde 1, radar 1, armatör kaplaması 1, ad kaplaması 1, sancaklar 0-1, gece ışıkları 0-1.
// Geometri sınıf başına bir kez kurulur; armatör değişince yalnız renk dizisi kopyalanır (konum/normal paylaşılır).
import * as THREE from 'three';
import { shipLayout, LINES, PAL, BAY, ROW, TIER, BOX } from './specs.js';
import { U, stdMat, Builder, rng, clamp, lerp, smooth } from './kit.js';

// ─────────────────────────────────────────────────────────────────────────────
// 1. KURUCU: kit Builder'ının bellek dostu türevi (büyüyen Float32Array) + ucuz gemi parçaları
// ─────────────────────────────────────────────────────────────────────────────

// paint() içindeki k değeri bu modülde "renk yuvası" olarak kullanılır; armatör rengi sonradan yazılır.
const YUVA = { hat: 1, serit: 2, guverte: 3, kapak: 4 };

const ucA = [0, 0, 0],
  ucB = [0, 0, 0],
  ucC = [0, 0, 0],
  unA = [0, 0, 0],
  unB = [0, 0, 0],
  unC = [0, 0, 0];

class Kurucu extends Builder {
  constructor(kapasite = 16000) {
    super();
    this.v = 0;
    this.kap = kapasite;
    this.P = new Float32Array(kapasite * 3);
    this.N = new Float32Array(kapasite * 3);
    this.C = new Float32Array(kapasite * 3);
    this.A = new Float32Array(kapasite * 4);
    this.isik = []; // gece haleleri ve ışık havuzları
  }
  get tris() {
    return this.v / 3;
  }
  _buyut(n) {
    if (this.v + n <= this.kap) return;
    this.kap = Math.max(this.v + n, Math.ceil(this.kap * 1.7));
    for (const [ad, k] of [
      ['P', 3],
      ['N', 3],
      ['C', 3],
      ['A', 4],
    ]) {
      const y = new Float32Array(this.kap * k);
      y.set(this[ad].subarray(0, this.v * k));
      this[ad] = y;
    }
  }
  // Builder.tri ile aynı davranış, nesne yaratmadan
  tri(a, b, c, na, nb, nc) {
    this._buyut(3);
    const e = this.top().elements;
    const m0 = e[0],
      m1 = e[1],
      m2 = e[2],
      m4 = e[4],
      m5 = e[5],
      m6 = e[6],
      m8 = e[8],
      m9 = e[9],
      m10 = e[10];
    const bx = m5 * m10 - m6 * m9,
      by = m6 * m8 - m4 * m10,
      bz = m4 * m9 - m5 * m8;
    const ters = m0 * bx + m1 * by + m2 * bz < 0;
    if (ters) {
      const t = b;
      b = c;
      c = t;
      const tn = nb;
      nb = nc;
      nc = tn;
    }
    const P = this.P,
      N = this.N;
    let i = this.v * 3;
    for (let k = 0; k < 3; k++) {
      const q = k === 0 ? a : k === 1 ? b : c;
      P[i + k * 3] = m0 * q[0] + m4 * q[1] + m8 * q[2] + e[12];
      P[i + k * 3 + 1] = m1 * q[0] + m5 * q[1] + m9 * q[2] + e[13];
      P[i + k * 3 + 2] = m2 * q[0] + m6 * q[1] + m10 * q[2] + e[14];
    }
    if (na) {
      const isr = ters ? -1 : 1;
      const cx = m9 * m2 - m10 * m1,
        cy = m10 * m0 - m8 * m2,
        cz = m8 * m1 - m9 * m0; // C×A
      const dx = m1 * m6 - m2 * m5,
        dy = m2 * m4 - m0 * m6,
        dz = m0 * m5 - m1 * m4; // A×B
      for (let k = 0; k < 3; k++) {
        const q = k === 0 ? na : k === 1 ? nb : nc;
        const x = (bx * q[0] + cx * q[1] + dx * q[2]) * isr,
          y = (by * q[0] + cy * q[1] + dy * q[2]) * isr,
          z = (bz * q[0] + cz * q[1] + dz * q[2]) * isr;
        const L = Math.hypot(x, y, z) || 1;
        N[i + k * 3] = x / L;
        N[i + k * 3 + 1] = y / L;
        N[i + k * 3 + 2] = z / L;
      }
    } else {
      const ux = P[i + 3] - P[i],
        uy = P[i + 4] - P[i + 1],
        uz = P[i + 5] - P[i + 2],
        vx = P[i + 6] - P[i],
        vy = P[i + 7] - P[i + 1],
        vz = P[i + 8] - P[i + 2];
      let x = uy * vz - uz * vy,
        y = uz * vx - ux * vz,
        z = ux * vy - uy * vx;
      const L = Math.hypot(x, y, z) || 1;
      x /= L;
      y /= L;
      z /= L;
      for (let k = 0; k < 3; k++) {
        N[i + k * 3] = x;
        N[i + k * 3 + 1] = y;
        N[i + k * 3 + 2] = z;
      }
    }
    for (let k = 0; k < 3; k++) {
      const c3 = (this.v + k) * 3,
        a4 = (this.v + k) * 4;
      this.C[c3] = this.col[0];
      this.C[c3 + 1] = this.col[1];
      this.C[c3 + 2] = this.col[2];
      this.A[a4] = this.mat[0];
      this.A[a4 + 1] = this.mat[1];
      this.A[a4 + 2] = this.mat[2];
      this.A[a4 + 3] = this.mat[3];
    }
    this.v += 3;
    return this;
  }
  geo(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
    const ix = g.index,
      p = g.attributes.position,
      n = g.attributes.normal,
      say = ix ? ix.count : p.count;
    this.push(x, y, z, rx, ry, rz, s);
    for (let i = 0; i < say; i += 3) {
      const i0 = ix ? ix.getX(i) : i,
        i1 = ix ? ix.getX(i + 1) : i + 1,
        i2 = ix ? ix.getX(i + 2) : i + 2;
      ucA[0] = p.getX(i0);
      ucA[1] = p.getY(i0);
      ucA[2] = p.getZ(i0);
      ucB[0] = p.getX(i1);
      ucB[1] = p.getY(i1);
      ucB[2] = p.getZ(i1);
      ucC[0] = p.getX(i2);
      ucC[1] = p.getY(i2);
      ucC[2] = p.getZ(i2);
      unA[0] = n.getX(i0);
      unA[1] = n.getY(i0);
      unA[2] = n.getZ(i0);
      unB[0] = n.getX(i1);
      unB[1] = n.getY(i1);
      unB[2] = n.getZ(i1);
      unC[0] = n.getX(i2);
      unC[1] = n.getY(i2);
      unC[2] = n.getZ(i2);
      this.tri(ucA, ucB, ucC, unA, unB, unC);
    }
    return this.pop();
  }
  boya(hex, yuva = 0, r = 0.5, m = 0, e = 0) {
    return this.paint(hex, { r, m, e, k: yuva });
  }

  // Tabansız kutu: taban y'de (alt yüz görünmeyen yerler için). kenar > 0 → üst kenar pahlı
  kut(w, h, d, x, y, z, kenar = 0) {
    const X = w / 2,
      Z = d / 2,
      e = kenar;
    this.push(x, y, z);
    const h0 = h - e;
    this.quad([-X, 0, Z], [X, 0, Z], [X, h0, Z], [-X, h0, Z]).quad([X, 0, -Z], [-X, 0, -Z], [-X, h0, -Z], [X, h0, -Z]);
    this.quad([X, 0, Z], [X, 0, -Z], [X, h0, -Z], [X, h0, Z]).quad([-X, 0, -Z], [-X, 0, Z], [-X, h0, Z], [-X, h0, -Z]);
    const x1 = X - e,
      z1 = Z - e;
    this.quad([-x1, h, z1], [x1, h, z1], [x1, h, -z1], [-x1, h, -z1]);
    if (e > 0) {
      this.quad([-X, h0, Z], [X, h0, Z], [x1, h, z1], [-x1, h, z1]).quad([X, h0, -Z], [-X, h0, -Z], [-x1, h, -z1], [x1, h, -z1]);
      this.quad([X, h0, Z], [X, h0, -Z], [x1, h, -z1], [x1, h, z1]).quad([-X, h0, -Z], [-X, h0, Z], [-x1, h, z1], [-x1, h, -z1]);
    }
    return this.pop();
  }
  // İki nokta arası ucu açık çubuk (n kenarlı). Korkuluk, halat, çapraz için
  cubuk(a, b, t = 0.12, n = 4) {
    let dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2];
    const L = Math.hypot(dx, dy, dz);
    if (L < 1e-4) return this;
    dx /= L;
    dy /= L;
    dz /= L;
    let sx, sy, sz;
    if (Math.abs(dy) > 0.95) {
      sx = 0;
      sy = dz;
      sz = -dy;
    } else {
      sx = dz;
      sy = 0;
      sz = -dx;
    }
    const sl = Math.hypot(sx, sy, sz);
    sx /= sl;
    sy /= sl;
    sz /= sl;
    const ux = dy * sz - dz * sy,
      uy = dz * sx - dx * sz,
      uz = dx * sy - dy * sx,
      r = t * (n === 3 ? 0.6 : 0.707);
    const nok = (q, k) => {
      const w = ((k + 0.5) / n) * 6.283185,
        c = Math.cos(w) * r,
        s = Math.sin(w) * r;
      return [q[0] + sx * c + ux * s, q[1] + sy * c + uy * s, q[2] + sz * c + uz * s];
    };
    for (let k = 0; k < n; k++) this.quad(nok(a, k), nok(a, k + 1), nok(b, k + 1), nok(b, k));
    return this;
  }
  // Hafif korkuluk: iki yatay + dikmeler
  korkuluk(pts, h = 1.1, t = 0.1, adim = 2.4) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i],
        b = pts[i + 1],
        L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      if (L < 0.05) continue;
      const n = Math.max(1, Math.round(L / adim)),
        f = i === pts.length - 2 ? n : n - 1;
      this.cubuk([a[0], a[1] + h, a[2]], [b[0], b[1] + h, b[2]], t, 3);
      this.cubuk([a[0], a[1] + h * 0.52, a[2]], [b[0], b[1] + h * 0.52, b[2]], t * 0.75, 3);
      for (let k = 0; k <= f; k++) {
        const u = k / n,
          x = lerp(a[0], b[0], u),
          y = lerp(a[1], b[1], u),
          z = lerp(a[2], b[2], u);
        this.cubuk([x, y, z], [x, y + h, z], t, 3);
      }
    }
    return this;
  }
  // Yuvarlatılmış dikey silindir, yalnız üst kapak
  sil(r0, r1, h, x, y, z, seg = 10, kapak = true) {
    this.push(x, y, z);
    const e = (r0 - r1) / h;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * 6.283185,
        b = ((i + 1) / seg) * 6.283185,
        ca = Math.cos(a),
        sa = Math.sin(a),
        cb = Math.cos(b),
        sb = Math.sin(b);
      const na = [ca, e, sa],
        nb = [cb, e, sb],
        A = [ca * r0, 0, sa * r0],
        B = [cb * r0, 0, sb * r0],
        C = [cb * r1, h, sb * r1],
        D = [ca * r1, h, sa * r1];
      this.tri(B, A, D, nb, na, na);
      if (r1 > 0) {
        this.tri(B, D, C, nb, na, nb);
        if (kapak) this.tri([0, h, 0], C, D);
      }
    }
    return this.pop();
  }
  // Yatay (z ekseninde) silindir: vinç tamburu
  tambur(r, w, x, y, z, seg = 10) {
    this.push(x, y, z - w / 2, Math.PI / 2, 0, 0);
    this.cyl(r, r, w, 0, 0, 0, seg);
    return this.pop();
  }
  kure(r, x, y, z, a = 12, c = 8) {
    return this.geo(new THREE.SphereGeometry(r, a, c), x, y, z);
  }
  // Dört köşeli yüze (dışarıdan saat yönü tersine A sol alt, B sağ alt, C sağ üst, D sol üst) n×m cam. Cam tek düzlem: gündüz koyu, gece rastgele yanar
  cam(A, B, C, D, n, m, { w = 0.6, h = 0.48, oran = 0.5, tohum = 1, pay = 0.05, e = 1.1, atla = null } = {}) {
    const R = rng(tohum * 977 + 13);
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]],
      v = [D[0] - A[0], D[1] - A[1], D[2] - A[2]];
    let nx = u[1] * v[2] - u[2] * v[1],
      ny = u[2] * v[0] - u[0] * v[2],
      nz = u[0] * v[1] - u[1] * v[0];
    const L = Math.hypot(nx, ny, nz) || 1;
    nx *= pay / L;
    ny *= pay / L;
    nz *= pay / L;
    const nok = (s, t) => [0, 1, 2].map((k) => lerp(lerp(A[k], B[k], s), lerp(D[k], C[k], s), t) + (k === 0 ? nx : k === 1 ? ny : nz));
    for (let j = 0; j < m; j++)
      for (let i = 0; i < n; i++) {
        const yan = R() < oran,
          ton = R();
        if (atla && atla(i, j)) continue;
        if (yan) this.boya(ton > 0.8 ? '#FFEFD0' : '#FFD08A', 0, 0.12, 0.2, e * (0.7 + ton * 0.6));
        else this.boya('#22363C', 0, 0.1, 0.35);
        const s0 = (i + 0.5 - w / 2) / n,
          s1 = (i + 0.5 + w / 2) / n,
          t0 = (j + 0.5 - h / 2) / m,
          t1 = (j + 0.5 + h / 2) / m;
        this.quad(nok(s0, t0), nok(s1, t0), nok(s1, t1), nok(s0, t1));
      }
    return this;
  }
  // Kesik piramit gövde: alt dikdörtgen x0..x1, z0..z1; üstte ön yüz dx, arka yüz da, yanlar dz kadar dışa açılır. Yüz köşelerini döndürür
  yamuk(x0, x1, z0, z1, y0, y1, dx = 0, da = 0, dz = 0, ust = true) {
    const Y = {
      on: [
        [x1, y0, z1],
        [x1, y0, z0],
        [x1 + dx, y1, z0 - dz],
        [x1 + dx, y1, z1 + dz],
      ],
      arka: [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0 - da, y1, z1 + dz],
        [x0 - da, y1, z0 - dz],
      ],
      sag: [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1 + dx, y1, z1 + dz],
        [x0 - da, y1, z1 + dz],
      ],
      sol: [
        [x1, y0, z0],
        [x0, y0, z0],
        [x0 - da, y1, z0 - dz],
        [x1 + dx, y1, z0 - dz],
      ],
    };
    this.quad(...Y.on)
      .quad(...Y.arka)
      .quad(...Y.sag)
      .quad(...Y.sol);
    if (ust) this.quad(Y.sag[3], Y.sag[2], Y.sol[3], Y.sol[2]);
    return Y;
  }
  // Gece halesi (kameraya döner) ve yatay ışık havuzu
  hale(x, y, z, r = 2.2, hex = PAL.lamp) {
    this.isik.push(this._yer(x, y, z), r, hex, 0);
    return this;
  }
  havuz(x, y, z, r = 5, hex = PAL.lamp, eksen = 1) {
    this.isik.push(this._yer(x, y, z), r, hex, eksen);
    return this;
  } // eksen 1: yatay (güverte), 2: x'e bakan duvar, 3: z'ye bakan duvar
  _yer(x, y, z) {
    return new THREE.Vector3(x, y, z).applyMatrix4(this.top());
  }
  lamba(x, y, z, hex = PAL.lamp, b = 0.3, r = 2.2, e = 6) {
    this.boya(hex, 0, 0.3, 0, e);
    this.box(b, b, b, x, y, z);
    return r > 0 ? this.hale(x, y, z, r, hex) : this;
  }

  // Dizinli geometri: art arda gelen eş köşeler (düzlem parçaları) kaynatılır, bellek yaklaşık üçte bir azalır
  build() {
    const { P, N, C, A, v } = this,
      dizin = new Uint32Array(v),
      kaynak = new Uint32Array(v);
    let u = 0;
    const es = (i, j) => {
      for (let k = 0; k < 3; k++) if (P[i * 3 + k] !== P[j * 3 + k] || Math.abs(N[i * 3 + k] - N[j * 3 + k]) > 1e-4 || C[i * 3 + k] !== C[j * 3 + k]) return false;
      return A[i * 4] === A[j * 4] && A[i * 4 + 2] === A[j * 4 + 2] && A[i * 4 + 3] === A[j * 4 + 3];
    };
    for (let i = 0; i < v; i++) {
      let b = -1;
      for (let j = u - 1, s = Math.max(0, u - 9); j >= s; j--)
        if (es(i, kaynak[j])) {
          b = j;
          break;
        }
      if (b < 0) {
        b = u;
        kaynak[u++] = i;
      }
      dizin[i] = b;
    }
    const p = new Float32Array(u * 3),
      n = new Float32Array(u * 3),
      c = new Float32Array(u * 3),
      a = new Float32Array(u * 4);
    for (let i = 0; i < u; i++) {
      const s = kaynak[i];
      for (let k = 0; k < 3; k++) {
        p[i * 3 + k] = P[s * 3 + k];
        n[i * 3 + k] = N[s * 3 + k];
        c[i * 3 + k] = C[s * 3 + k];
      }
      for (let k = 0; k < 4; k++) a[i * 4 + k] = A[s * 4 + k];
    }
    const g = new THREE.BufferGeometry();
    g.setIndex(new THREE.BufferAttribute(u < 65536 ? new Uint16Array(dizin) : dizin, 1));
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.setAttribute('aMat', new THREE.BufferAttribute(a, 4));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// Renk yuvalarını doldurup geometri kopyası çıkarır (konum, normal, aMat ve dizin ortak kalır)
const _renk = new THREE.Color();
function boyaliKopya(g, renkler) {
  const y = new THREE.BufferGeometry();
  y.setIndex(g.index);
  for (const ad of ['position', 'normal', 'aMat']) y.setAttribute(ad, g.attributes[ad]);
  const c = g.attributes.color.array.slice(),
    a = g.attributes.aMat.array,
    rgb = renkler.map((h) => h && _renk.set(h).toArray());
  for (let i = 0; i < c.length / 3; i++) {
    const q = rgb[a[i * 4 + 3]];
    if (q) {
      c[i * 3] = q[0];
      c[i * 3 + 1] = q[1];
      c[i * 3 + 2] = q[2];
    }
  }
  y.setAttribute('color', new THREE.BufferAttribute(c, 3));
  y.boundingSphere = g.boundingSphere;
  y.boundingBox = g.boundingBox;
  return y;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. TEKNE BİÇİMİ: yarı genişlik b(x,y) fonksiyonu ve ondan örneklenen yüzey
// ─────────────────────────────────────────────────────────────────────────────
// o: { L, B, T (su altı derinliği), D (ana güverte), Yb (baş ucunun kotu), rake (baş eğimi), bas: su hattında/üstte giriş boyu,
//      run: kıç kalkımının boyu (L oranı), yT: aynalık alt kotu, tw: aynalık genişlik oranı }
function tekneBicimi(o) {
  const { L, B, T, D, Yb, yT } = o,
    hb = B / 2,
    xBas = L / 2,
    xKic = -L / 2,
    xSu = xBas - o.rake;
  const xRun = xKic + o.run * L;
  const xs = (y) => (y >= 0 ? xSu + o.rake * (1 - Math.pow(1 - Math.pow(clamp(y / Yb), 1.25), 1.3)) : xSu - (o.on ?? 0.012) * L * Math.pow(-y / T, 1.6));
  const omurga = (x) => (x >= xRun ? -T : lerp(-T, yT, smooth((xRun - x) / (xRun - xKic))));
  const xa = (y) => {
    if (y >= yT) return xKic;
    const v = clamp((y + T) / (T + yT)),
      s = 0.5 - Math.sin(Math.asin(1 - 2 * v) / 3);
    return xRun - s * (xRun - xKic);
  };
  const kD = o.kD ?? 1.32,
    nu = o.nu ?? [1.9, 2.5],
    mu = o.mu ?? [1.18, 2.3];
  const bas = (x, y) => {
    const k = 1 - Math.pow(1 - clamp(y / (D * kD)), o.kp ?? 1.7),
      su = y < 0 ? 1 + 0.18 * (-y / T) : 1;
    const s = (xs(y) - x) / (L * lerp(o.giris[0] * su, o.giris[1], k));
    if (s <= 0) return 0;
    if (s >= 1) return 1;
    return Math.pow(1 - Math.pow(1 - s, lerp(nu[0], nu[1], k)), 1 / lerp(mu[0], mu[1], k));
  };
  const kic = (x, y) => {
    const s = clamp((xRun + 0.04 * L - x) / (xRun + 0.04 * L - xKic)),
      k0 = omurga(x);
    if (y <= k0) return 0;
    const H = T * 0.38 * (1 - s) + (o.aH ?? 0.42) * (D - yT) * s + 2.6 * T * 0.5 * s * (1 - s),
      h = clamp((y - k0) / H);
    return (1 - (1 - o.tw) * s * s) * Math.pow(1 - (1 - h) * (1 - h), lerp(o.sint ?? 0.13, o.aP ?? 0.2, smooth(s * 1.6)));
  };
  const b = (x, y) => hb * bas(x, y) * kic(x, y);
  // Gövde normali: z = ±b(x,y) örtük yüzeyinin türevi
  const nor = (x, y, yon, cik) => {
    const e = 0.03,
      bx = (b(x + e, y) - b(x - e, y)) / (2 * e),
      by = (b(x, y + e) - b(x, y - e)) / (2 * e),
      l = Math.hypot(bx, by, 1);
    cik[0] = -bx / l;
    cik[1] = -by / l;
    cik[2] = yon / l;
    return cik;
  };
  const xg = o.xg ?? xBas - 0.16 * L;
  // İstasyon X'inin y kotundaki gerçek x'i: başta bodoslamayı, kıçta omurga kalkımını izler
  const xAt = (X, y) => {
    let x = X - (xBas - xs(Math.min(y, Yb))) * smooth((X - xg) / (xBas - xg));
    const a = xa(y);
    if (a > xKic) x += (a - xKic) * (1 - clamp((X - xKic) / (0.42 * L)));
    return x;
  };
  return { ...o, hb, xBas, xKic, xSu, xs, xa, omurga, b, nor, xAt };
}

// Yüzeyi kurar. X: istasyonlar, satir: [{ y(X) , boya() }] alttan üste; boya, o satırdan bir üsttekine kadar geçerlidir.
function tekneKur(b, F, X, satir) {
  const S = X.length,
    R = satir.length,
    grid = [];
  for (let j = 0; j < R; j++) {
    const sira = [];
    for (let i = 0; i < S; i++) {
      const y = satir[j].y(X[i]),
        x = F.xAt(X[i], y);
      sira.push([x, y, F.b(x, y)]);
    }
    grid.push(sira);
  }
  for (const yon of [1, -1]) {
    const n = grid.map((sira) => sira.map((q) => (q[1] <= -F.T + 0.001 ? [0, -1, 0] : F.nor(q[0], q[1], yon, [0, 0, 0]))));
    const nok = (q) => [q[0], q[1], q[2] * yon];
    for (let j = 0; j < R - 1; j++) {
      satir[j].boya();
      for (let i = 0; i < S - 1; i++) {
        const a = grid[j][i],
          c = grid[j][i + 1],
          d = grid[j + 1][i + 1],
          e = grid[j + 1][i];
        if (a[2] + c[2] + d[2] + e[2] < 1e-4 || e[1] - a[1] + d[1] - c[1] < 1e-4) continue;
        const A = nok(a),
          C = nok(c),
          D = nok(d),
          E = nok(e),
          na = n[j][i],
          nc = n[j][i + 1],
          nd = n[j + 1][i + 1],
          ne = n[j + 1][i];
        if (yon > 0) b.tri(A, C, D, na, nc, nd).tri(A, D, E, na, nd, ne);
        else b.tri(C, A, E, nc, na, ne).tri(C, E, D, nc, ne, nd);
      }
    }
  }
  // Aynalık: kıç yüzü, gövdeyle aynı renk kuşakları
  for (let j = 0; j < R - 1; j++) {
    const a = grid[j][0],
      c = grid[j + 1][0];
    if (a[1] < F.yT - 0.01 || c[1] - a[1] < 1e-3) continue;
    satir[j].boya();
    b.quad([a[0], a[1], -a[2]], [a[0], a[1], a[2]], [c[0], c[1], c[2]], [c[0], c[1], -c[2]]);
  }
  return grid;
}

// Güverte: xs istasyonları arasında y(x) kotunda, tekne kenarından pay kadar içeride yatay şerit
function guverteKur(b, F, xs, y, pay = 0) {
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i],
      x1 = xs[i + 1],
      y0 = y(x0),
      y1 = y(x1),
      b0 = Math.max(0, F.b(x0, y0) - pay),
      b1 = Math.max(0, F.b(x1, y1) - pay);
    if (b0 + b1 < 0.01) continue;
    b.quad([x0, y0, b0], [x1, y1, b1], [x1, y1, -b1], [x0, y0, -b0]);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. ORTAK GÜVERTE PARÇALARI
// ─────────────────────────────────────────────────────────────────────────────
const BEYAZ = '#F5F6F2',
  KENAR = '#DDE1DD',
  GRI = '#9AA3A5',
  KOYU = '#3A4347',
  SARI = PAL.paintYellow,
  CANKURTARAN = '#F2641C';

// Demir ırgatı / halat vinci: gövde, tamburlar, motor
function irgat(b, x, y, z, s = 1, demir = false) {
  b.push(x, y, z, 0, 0, 0, s);
  b.boya('#5E6B70', 0, 0.5, 0.2);
  b.kut(2.2, 0.25, 3.6, 0, 0, 0);
  b.boya('#2F7A5E', 0, 0.45);
  b.kut(1, 1.15, 0.5, 0, 0.2, -1.5, 0.08);
  b.kut(1, 1.15, 0.4, 0, 0.2, 0.5, 0.08);
  b.kut(0.9, 0.8, 1, -0.1, 0.2, 1.4, 0.1);
  b.boya('#D9D3BE', 0, 0.8);
  b.tambur(0.52, 1.5, 0, 0.95, -0.45, 9);
  b.boya('#5E6B70', 0, 0.5, 0.3);
  b.tambur(0.72, 0.1, 0, 0.95, -1.2, 9);
  b.tambur(0.72, 0.1, 0, 0.95, 0.28, 9);
  b.tambur(0.3, 0.7, 0, 0.95, -2.05, 6);
  if (demir) {
    b.boya(KOYU, 0, 0.6, 0.4);
    b.tambur(0.62, 0.5, 0.1, 0.9, -2.0, 8);
    b.cubuk([0.6, 0.9, -2.0], [3.4, 0.15, -2.0], 0.32);
  }
  b.pop();
}
// Çift baba
function baba(b, x, y, z, ry = 0, s = 1) {
  b.push(x, y, z, 0, ry, 0, s);
  b.boya('#2C3438', 0, 0.55, 0.2);
  b.kut(2, 0.15, 0.75, 0, 0, 0);
  for (const k of [-0.55, 0.55]) {
    b.sil(0.25, 0.25, 0.75, k, 0.1, 0, 6, false);
    b.sil(0.36, 0.32, 0.14, k, 0.78, 0, 7);
  }
  b.pop();
}
// Mantar havalandırma
function mantar(b, x, y, z, s = 1) {
  b.push(x, y, z, 0, 0, 0, s);
  b.boya(BEYAZ, 0, 0.5);
  b.sil(0.22, 0.22, 0.9, 0, 0, 0, 6, false);
  b.sil(0.5, 0.3, 0.35, 0, 0.8, 0, 8);
  b.pop();
}

// Kapalı can filikası (boy len, x ekseninde, taban y'de)
function filika(b, x, y, z, len, rz = 0) {
  b.push(x, y, z, 0, 0, rz);
  const N = 9,
    M = 12,
    w = len * 0.19,
    h = len * 0.2,
    P = [];
  for (let i = 0; i < N; i++) {
    const t = (i / (N - 1)) * 2 - 1,
      k = Math.pow(1 - Math.pow(Math.abs(t), 2.8), 0.5),
      sira = [];
    for (let j = 0; j <= M; j++) {
      const a = (j / M) * 6.283185 - Math.PI / 2,
        c = Math.cos(a),
        s = Math.sin(a);
      sira.push([(t * len) / 2, h + Math.sign(s) * Math.pow(Math.abs(s), 0.8) * h * k * (s > 0 ? 1.05 : 0.95), Math.sign(c) * Math.pow(Math.abs(c), 0.72) * w * k]);
    }
    P.push(sira);
  }
  b.boya(CANKURTARAN, 0, 0.42);
  b.loft(P, { flip: true });
  b.boya('#2B3A40', 0, 0.15, 0.3);
  for (const s of [-1, 1]) for (const q of [-0.22, 0.02, 0.26]) b.box(len * 0.1, len * 0.05, 0.05, q * len, h * 1.45, s * w * 0.93);
  b.boya(BEYAZ, 0, 0.5);
  for (const s of [-1, 1]) b.box(len * 0.84, 0.1, 0.08, 0, h * 0.98, s * w * 1.0);
  b.boya(CANKURTARAN, 0, 0.42);
  b.kut(len * 0.2, len * 0.09, w * 1.1, -len * 0.16, h * 1.9, 0, 0.06);
  b.pop();
}
// Matafora: filikayı taşıyan iki kol
function matafora(b, x, y, z, yon, len, boy) {
  b.boya(BEYAZ, 0, 0.5);
  for (const k of [-0.34, 0.34]) {
    const X = x + k * len;
    b.cubuk([X, y, z - yon * 0.3], [X, y + boy * 0.7, z - yon * 0.5], 0.3);
    b.cubuk([X, y + boy * 0.7, z - yon * 0.5], [X, y + boy, z + yon * 1.2], 0.28);
    b.cubuk([X, y + boy, z + yon * 1.2], [X, y + boy * 0.62, z + yon * 1.2], 0.07, 3);
  }
}
// Kıçtan serbest düşmeli filika ve rampası (kıça doğru eğik)
function serbestDusme(b, x, y, z, len) {
  const a = 0.5,
    c = Math.cos(a),
    s = Math.sin(a),
    h = 1.1;
  b.boya(BEYAZ, 0, 0.5);
  for (const k of [-1, 1]) {
    const Z = z + k * len * 0.13;
    b.cubuk([x - len * 0.5 * c, y + h, Z], [x + len * 0.56 * c, y + h + len * 1.06 * s, Z], 0.28);
    b.cubuk([x + len * 0.45 * c, y, Z], [x + len * 0.45 * c, y + h + len * 0.95 * s, Z], 0.26);
    b.cubuk([x - len * 0.1 * c, y, Z], [x - len * 0.1 * c, y + h + len * 0.4 * s, Z], 0.26);
    b.cubuk([x - len * 0.1 * c, y + 0.2, Z], [x + len * 0.45 * c, y + h + len * 0.8 * s, Z], 0.16);
  }
  filika(b, x, y + h + len * 0.5 * s + 0.22, z, len, a);
}
// Kumanya vinci: ayak, kule, bom (yön: bom x ekseninde +1/-1)
function kumanyaVinci(b, x, y, z, yon, boy = 7, h = 3) {
  b.boya(SARI, 0, 0.45);
  b.sil(0.42, 0.36, h, x, y, z, 10);
  b.kut(1.1, 1, 1, x, y + h, z, 0.12);
  b.beam([x, y + h + 0.7, z], [x + yon * boy, y + h + 1.3, z], 0.42, false, 0.36);
  b.beam([x + yon * 0.2, y + h + 0.9, z], [x + yon * boy * 0.5, y + h + 0.9, z], 0.2, true);
  b.boya(KOYU, 0, 0.5);
  b.cubuk([x + yon * boy * 0.96, y + h + 1.2, z], [x + yon * boy * 0.96, y + h - 0.4, z], 0.07, 3);
  b.box(0.3, 0.45, 0.3, x + yon * boy * 0.96, y + h - 0.5, z);
}
// Kürsü üstünde uydu anteni kubbesi
function kubbe(b, x, y, z, r) {
  const n = r > 1 ? 14 : 10;
  b.boya(BEYAZ, 0, 0.35);
  b.sil(r * 0.45, r * 0.35, r * 1.1, x, y, z, 7, false);
  b.kure(r, x, y + r * 1.75, z, n, Math.round(n * 0.62));
}

// Baca: süper elips kesitli, hafif geriye yatık; üstte siyah kuşak ve egzoz boruları
function baca(b, x, y, z, lx, lz, h, boru = 4) {
  const M = 28,
    ust = 4,
    hal = (u, k) => {
      const P = [],
        a = (lx / 2) * k,
        c = (lz / 2) * k;
      for (let j = 0; j <= M; j++) {
        const w = (-j / M) * 6.283185,
          C = Math.cos(w),
          S = Math.sin(w),
          e = 2 / ust;
        P.push([x - u * h * 0.07 + Math.sign(C) * Math.pow(Math.abs(C), e) * a, y + u * h, z + Math.sign(S) * Math.pow(Math.abs(S), e) * c]);
      }
      return P;
    };
  b.boya('#fff', YUVA.hat, 0.42);
  b.loft([hal(0, 1.03), hal(0.3, 1), hal(0.8, 0.97)]);
  b.boya('#1D2326', 0, 0.55);
  b.loft([hal(0.8, 0.985), hal(1, 0.965)]);
  const t = hal(0.985, 0.95),
    o = [x - h * 0.069, y + h * 0.985, z];
  b.boya('#15191B', 0, 0.9);
  for (let j = 0; j < M; j++) b.tri(o, t[j], t[j + 1]);
  b.boya('#2A3033', 0, 0.5, 0.5);
  for (let i = 0; i < boru; i++) {
    const zz = z + ((i - (boru - 1) / 2) * lz * 0.72) / boru,
      r = (lz * 0.24) / boru + 0.12;
    b.cyl(r, r, 1.1 + (i % 2) * 0.4, x - h * 0.07 + (i % 2 ? 0.5 : -0.3), y + h * 0.97, zz, 9, true, 0, 0.18);
  }
}

// Demir: loça ağzı, demir gövdesi ve tırnaklar; tekne yüzeyine yatık oturur
const _t = new THREE.Vector3(),
  _u = new THREE.Vector3(),
  _w = new THREE.Vector3();
function yuzeyeOtur(b, F, x, y, yon, d = 0) {
  const n = F.nor(x, y, yon, [0, 0, 0]);
  _w.set(...n);
  _u.set(0, 1, 0);
  _t.crossVectors(_u, _w).normalize();
  _u.crossVectors(_w, _t);
  const M = new THREE.Matrix4().makeBasis(_t, _u, _w).setPosition(x + n[0] * d, y + n[1] * d, yon * F.b(x, y) + n[2] * d);
  b.stack.push(b.top().clone().multiply(M));
}
function capa(b, F, x, y, yon, s) {
  yuzeyeOtur(b, F, x, y, yon, 0);
  b.push(0, 0, 0, 0, 0, 0, s);
  b.boya('#fff', YUVA.hat, 0.5);
  b.push(0, 0, 0, Math.PI / 2, 0, 0);
  b.sil(1.36, 1.2, 0.16, 0, 0, 0, 18, false);
  b.pop();
  b.boya('#101518', 0, 0.9);
  b.push(0, 0, 0.1, Math.PI / 2, 0, 0);
  b.sil(1.26, 1.2, 0.062, 0, 0, 0, 18);
  b.pop();
  b.boya('#262E32', 0, 0.6, 0.4);
  b.box(0.38, 2.0, 0.3, 0, -0.3, 0.36);
  b.box(2.0, 0.5, 0.44, 0, -1.2, 0.36, 0.08);
  for (const k of [-1, 1]) {
    b.push(k * 0.82, -1.1, 0.4, 0.12, 0, -k * 0.1);
    b.yamuk(-0.25, 0.25, -0.17, 0.17, 0, 1.5, -0.18, -0.18, -0.09);
    b.pop();
  }
  b.boya('#101518', 0, 0.7, 0.3);
  b.tambur(0.26, 0.2, 0, 0.72, 0.36, 8);
  b.pop();
  b.stack.pop();
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. KONTEYNER GEMİSİ GÖVDESİ
// ─────────────────────────────────────────────────────────────────────────────
// kap: güverteden kapak üstüne, bas: başüstü yüksekliği, kup: küpeşte, kav: başa doğru kalkım, rake: bodoslama eğimi,
// giris: su hattı/üst giriş boyu, tw: aynalık genişliği, su: borda bandı kotları, lash: bağlama köprüsü katı, pano: kapak panoları
const OZEL = {
  feeder: {
    kap: 1.65,
    bas: 2.4,
    kup: 1.0,
    kav: 0.8,
    rake: 5,
    giris: [0.34, 0.2],
    run: 0.28,
    yT: 0.5,
    tw: 0.86,
    su: [-0.35, 0.8],
    lash: 1,
    pano: [2, 3],
    ns: 36,
    sancak: 4.2,
    irgat: 0.62,
  },
  handy: {
    kap: 1.8,
    bas: 2.7,
    kup: 1.1,
    kav: 1.0,
    rake: 6.8,
    giris: [0.33, 0.19],
    run: 0.27,
    yT: 0.6,
    tw: 0.88,
    su: [-0.4, 1.0],
    lash: 1,
    pano: [3, 4],
    ns: 44,
    sancak: 4.5,
    irgat: 0.74,
  },
  panamax: {
    kap: 2.0,
    bas: 3.0,
    kup: 1.2,
    kav: 1.3,
    rake: 8.6,
    giris: [0.32, 0.175],
    run: 0.26,
    yT: 0.7,
    tw: 0.9,
    su: [-0.45, 1.25],
    lash: 2,
    pano: [3, 3, 3],
    ns: 52,
    sancak: 4.8,
    irgat: 0.86,
  },
  post: {
    kap: 2.2,
    bas: 3.4,
    kup: 1.3,
    kav: 1.6,
    rake: 10,
    giris: [0.31, 0.17],
    run: 0.25,
    yT: 0.8,
    tw: 0.92,
    su: [-0.5, 1.45],
    lash: 3,
    pano: [4, 4, 4],
    ns: 56,
    sancak: 5.0,
    irgat: 1.0,
  },
  ultra: {
    kap: 2.4,
    bas: 4.2,
    kup: 1.4,
    kav: 1.9,
    rake: 11.6,
    giris: [0.29, 0.16],
    run: 0.23,
    yT: 0.9,
    tw: 0.94,
    su: [-0.55, 1.7],
    lash: 4,
    pano: [4, 4, 4, 4],
    ns: 62,
    sancak: 5.4,
    irgat: 1.2,
  },
};
// Güverte ve kapak renkleri gövde rengiyle ayrışacak biçimde seçilir: [güverte, kapak]
const GUVERTE = [
  ['#3F7361', '#5E8C79'],
  ['#4F6168', '#74868B'],
  ['#53626A', '#7A898E'],
  ['#93402F', '#A9553F'],
  ['#4B5C63', '#71838A'],
  ['#93402F', '#A9553F'],
  ['#2F7568', '#4F9384'],
  ['#93402F', '#A9553F'],
];

const _sinif = {}; // sınıf → ortak geometri ve ölçüler
function sinifKur(cls) {
  if (_sinif[cls]) return _sinif[cls];
  const lay = shipLayout(cls),
    o = OZEL[cls],
    L = lay.len,
    B = lay.beam,
    hb = B / 2,
    D = lay.deckY - o.kap,
    buyuk = lay.bays >= 9;
  const Yb = D + o.bas + o.kup + o.kav,
    xb = lay.cargoX1 + 0.5,
    xw = xb + o.bas * 1.55;
  const F = tekneBicimi({ L, B, T: lay.draft * 0.9, D, Yb, rake: o.rake, giris: o.giris, run: o.run, yT: o.yT, tw: o.tw, xg: Math.min(xw, L / 2 - 0.1 * L) });
  const basS = (X) => clamp((X - xw) / (L / 2 - xw)),
    fc = (X) => D + o.bas + o.kav * basS(X) ** 2;
  const ust = (X) => (X <= xb ? D : X < xw ? D + (o.bas + o.kup) * smooth((X - xb) / (xw - xb)) : fc(X) + o.kup);
  const b = new Kurucu(buyuk ? 90000 : 40000),
    kat = lay.tiers * TIER;
  const ctx = { b, F, lay, o, L, B, hb, D, xb, xw, fc, ust, cls, buyuk, yKopru: lay.deckY + 0.35 + kat + 1.25, moor: [] };

  // İstasyonlar: kıç, orta, giriş, kasara kırığı, baş (uca doğru sıklaşır)
  const X = [],
    xk = -L / 2,
    kisim = (a, c, n, f = (t) => t) => {
      for (let i = 0; i < n; i++) X.push(lerp(a, c, f(i / n)));
    },
    ns = o.ns,
    xe = L / 2 - 0.34 * L;
  kisim(xk, xk + 0.3 * L, Math.round(ns * 0.22), (t) => t ** 1.25);
  kisim(xk + 0.3 * L, xe, 4);
  kisim(xe, xb, Math.round(ns * 0.2));
  kisim(xb, xw, 10);
  kisim(xw, L / 2, Math.round(ns * 0.32), (t) => 1 - (1 - t) ** 1.9);
  X.push(L / 2);

  // Su hatları ve boya kuşakları
  const T = F.T,
    [s0, s1] = o.su,
    hT = (D - F.yT) / 9,
    sr = buyuk ? 1.5 : 1.05,
    yC = D - sr - 0.15,
    nb = buyuk ? 6 : 4;
  const zehir = () => b.boya(PAL.antifoul, 0, 0.55),
    bot = () => b.boya('#1E262B', 0, 0.5),
    hat = () => b.boya('#fff', YUVA.hat, 0.4),
    ser = () => b.boya('#fff', YUVA.serit, 0.4);
  const sabit = [-T, -0.97 * T, -0.82 * T, -0.45 * T, s0, F.yT, ...[0.05, 0.2, 0.5, 1, 1.8].map((k) => F.yT + hT * k), s1, s1 + (yC - s1) * 0.33, s1 + (yC - s1) * 0.66]
    .filter((y, i, a) => y < yC && a.indexOf(y) === i)
    .sort((p, q) => p - q);
  const satir = sabit.map((y) => ({ y: () => y, boya: y < s0 - 1e-6 ? zehir : y < s1 - 1e-6 ? bot : hat }));
  for (let k = 0; k < nb; k++) satir.push({ y: (x) => lerp(yC, ust(x) - sr * 0.72, k / nb), boya: hat });
  satir.push({ y: (x) => ust(x) - sr * 0.72, boya: ser }, { y: (x) => ust(x) - sr * 0.4, boya: hat }, { y: ust, boya: hat });
  tekneKur(b, F, X, satir);

  // Güverteler, kasara ön perdesi, küpeşte iç yüzü ve pervazı
  b.boya('#fff', YUVA.guverte, 0.7);
  guverteKur(b, F, [...X.filter((x) => x < xw), xw], () => D, 0.02);
  const Xf = X.filter((x) => x >= xw - 0.01);
  guverteKur(
    b,
    F,
    Xf.map((x) => F.xAt(x, fc(x))),
    (x) => fc(x),
    0.02,
  );
  b.boya(BEYAZ, 0, 0.5);
  {
    const z = F.b(xw, D + o.bas) - 0.02,
      z0 = F.b(xw, D) - 0.02;
    b.quad([xw, D, -z0], [xw, D, z0], [xw, D + o.bas, z], [xw, D + o.bas, -z]);
  }
  const Xk = X.filter((x) => x >= xb - 0.01),
    ic = (x, y) => Math.max(0, F.b(x, y) - 0.3);
  for (let i = 0; i < Xk.length - 1; i++)
    for (const s of [1, -1]) {
      const y0 = ust(Xk[i]),
        y1 = ust(Xk[i + 1]),
        xA = F.xAt(Xk[i], y0),
        xB = F.xAt(Xk[i + 1], y1),
        dA = Xk[i] < xw ? D : fc(Xk[i]),
        dB = Xk[i + 1] < xw ? D : fc(Xk[i + 1]);
      const P = [xA, y0, s * ic(xA, y0)],
        Q = [xB, y1, s * ic(xB, y1)],
        xa = F.xAt(Xk[i], dA),
        xq = F.xAt(Xk[i + 1], dB),
        p = [xa, dA, s * ic(xa, dA)],
        q = [xq, dB, s * ic(xq, dB)],
        O = [xA, y0 + 0.02, s * F.b(xA, y0)],
        R = [xB, y1 + 0.02, s * F.b(xB, y1)];
      b.boya(BEYAZ, 0, 0.55);
      s > 0 ? b.quad(q, p, P, Q) : b.quad(p, q, Q, P);
      b.boya('#fff', YUVA.serit, 0.5);
      P[1] += 0.02;
      Q[1] += 0.02;
      s > 0 ? b.quad(O, R, Q, P) : b.quad(R, O, P, Q);
    }

  yumru(b, F, o);
  kapaklar(ctx);
  baglama(ctx);
  ustYapi(ctx);
  basUstu(ctx);
  kicUstu(ctx);
  bordaParcalari(ctx);
  const geo = b.build();
  return (_sinif[cls] = { cls, lay, F, geo, ctx, renk: {}, isikGeo: isikGeometrisi(b.isik), radarGeo: radarGeometrisi(ctx.radar), tri: geo.index.count / 3 });
}

// Yumru baş, dümen, pervane yuvası ve pervane (su altında, sığ bakışta görünür)
function yumru(b, F) {
  const { T, L } = F,
    r = T * 0.3,
    x1 = F.xSu + L * 0.024,
    x0 = F.xSu - L * 0.07,
    P = [];
  for (let i = 0; i <= 8; i++) {
    const t = Math.sin(((i / 8) * Math.PI) / 2),
      k = Math.pow(1 - Math.pow(t, 2.6), 0.5) * lerp(0.75, 1, smooth(t * 2)),
      s = [];
    for (let j = 0; j <= 10; j++) {
      const a = (j / 10) * 6.283185;
      s.push([lerp(x0, x1, t), -T * 0.56 + Math.cos(a) * r * k * 1.15, Math.sin(a) * r * k * 0.72]);
    }
    P.push(s);
  }
  b.boya(PAL.antifoul, 0, 0.55);
  b.loft(P, { flip: false });
  const xd = F.xKic + L * 0.028,
    c = L * 0.022;
  b.yamuk(xd - c, xd + c * 0.7, -c * 0.13, c * 0.13, -T * 0.9, -0.3, 0, 0, 0.05); // dümen
  const xs = F.xKic + L * 0.1;
  b.yamuk(xs - L * 0.035, xs + L * 0.16, -T * 0.07, T * 0.07, -T * 0.97, -T * 0.2, 0.5, -1, T * 0.05); // iskeg
  b.boya('#B98A35', 0, 0.35, 0.8);
  const xp = xs - L * 0.038;
  b.push(xp, -T * 0.55, 0, 0, 0, Math.PI / 2);
  b.cyl(T * 0.07, T * 0.03, T * 0.18, 0, 0, 0, 8);
  b.pop();
  for (let k = 0; k < 5; k++) {
    b.push(xp, -T * 0.55, 0, (k / 5) * 6.283185, 0, 0);
    b.push(0, T * 0.22, 0, 0, 0.7, 0);
    b.box(0.12, T * 0.36, T * 0.2, 0, 0, 0);
    b.pop().pop();
  }
}

// Ambar ağızları, kapaklar ve konteyner ayakları. Kapak üstü tier 0'ın hemen altında biter.
function kapaklar({ b, F, lay, o, D }) {
  const w = lay.rows * ROW + 0.1,
    yk = lay.deckY + 0.28,
    kal = 0.62;
  lay.bayX.forEach((x) => {
    const x0 = x - 6.35,
      x1 = x + 6.35;
    b.boya('#fff', YUVA.guverte, 0.65);
    b.kut(12.5, yk - kal - D, w - 0.5, x, D, 0);
    for (const s of [-1, 1]) for (let k = -2; k <= 2; k++) b.kut(0.16, yk - kal - D, 0.4, x + k * 2.9, D, s * (w / 2 - 0.1)); // mezarna payandaları
    let z = -w / 2;
    b.boya('#fff', YUVA.kapak, 0.55);
    for (const n of o.pano) {
      const g = (w * n) / lay.rows;
      b.kut(12.7, kal, g - 0.2, x, yk - kal, z + g / 2, 0.1);
      z += g;
    }
    b.boya('#fff', YUVA.guverte, 0.6);
    const zy = yk + 0.012; // sıra çizgileri ve 20'lik orta ayak izi
    for (let r = 1; r < lay.rows; r++) {
      const e = (r - lay.rows / 2) * ROW;
      b.quad([x0 + 0.6, zy, e + 0.07], [x1 - 0.6, zy, e + 0.07], [x1 - 0.6, zy, e - 0.07], [x0 + 0.6, zy, e - 0.07]);
    }
    b.quad([x - 0.22, zy, w / 2 - 0.3], [x + 0.22, zy, w / 2 - 0.3], [x + 0.22, zy, -w / 2 + 0.3], [x - 0.22, zy, -w / 2 + 0.3]);
    b.boya('#B9C0BE', 0, 0.5, 0.3); // kilit yolları (konteyner köşeleri buraya oturur)
    for (const e of [x0 + 0.32, x1 - 0.32]) b.kut(0.34, 0.06, w - 0.4, e, yk, 0);
    // bordadaki konteyner ayakları: en dış sıranın yükü güverteye iner
    b.boya('#fff', YUVA.guverte, 0.6);
    const zb = Math.min(w / 2 + 0.35, F.b(x1, D) - 0.35);
    for (const s of [-1, 1]) for (const e of [x0 + 0.4, x1 - 0.4]) b.kut(0.45, yk - D - 0.1, 0.4, e, D, s * zb);
  });
}

// Bağlama köprüleri: bay araları kafes çerçeve + yürüme katları. Kalınlık 1.1 m, konteyner aralığı 1.8 m.
function baglama(c) {
  const { b, F, lay, o, D } = c,
    w = lay.rows * ROW,
    yk = lay.deckY + 0.3,
    sinir = [];
  lay.bayX.forEach((x, i) => {
    sinir.push([x - BAY / 2, i === 0 ? 'k' : 'o']);
    if (i === lay.bays - 1 || lay.bayX[i + 1] - x > BAY + 1) sinir.push([x + BAY / 2, i === lay.bays - 1 ? 'b' : 'e']);
  });
  for (const [x, tur] of sinir) {
    const kat = tur === 'b' ? Math.max(1, o.lash - 1) : o.lash,
      yu = yk + kat * TIER - 0.1,
      ze = Math.min(c.hb - 0.25, F.b(x, D) - 0.3),
      zi = Math.min(w / 2, ze - 0.3);
    b.boya('#fff', YUVA.guverte, 0.55);
    const n = lay.rows;
    for (let i = 0; i <= n; i++) {
      const z = lerp(-zi, zi, i / n),
        ince = i % 2 === 1;
      b.kut(ince ? 0.3 : 0.95, yu - D, ince ? 0.2 : 0.24, x, D, z);
    }
    for (const s of [-1, 1]) b.kut(0.95, yu - D, 0.3, x, D, s * ze);
    for (let k = 1; k <= kat; k++) {
      const y = yk + k * TIER - 0.15;
      b.boya('#fff', YUVA.kapak, 0.6);
      b.box(1.15, 0.16, ze * 2 + 0.3, x, y, 0);
      b.boya(SARI, 0, 0.5);
      for (const s of [-0.52, 0.52]) {
        b.cubuk([x + s, y + 1.05, -ze], [x + s, y + 1.05, ze], 0.11, 3);
        b.cubuk([x + s, y + 0.55, -ze], [x + s, y + 0.55, ze], 0.08, 3);
        for (let i = 0, m = Math.max(3, Math.round(ze / 3.6)); i <= m; i++) {
          const z = lerp(-ze, ze, i / m),
            q = Math.sign(s) * 0.06;
          b.quad([x + s + q, y, z + q], [x + s + q, y, z - q], [x + s + q, y + 1.05, z - q], [x + s + q, y + 1.05, z + q]).quad(
            [x + s - q, y, z - q],
            [x + s - q, y, z + q],
            [x + s - q, y + 1.05, z + q],
            [x + s - q, y + 1.05, z - q],
          );
        }
      }
      b.boya('#fff', YUVA.guverte, 0.55);
      const y0 = k === 1 ? D + 0.2 : y - TIER;
      for (let i = 0; i < n; i += lay.rows > 9 ? 4 : 2) {
        const za = lerp(-zi, zi, i / n),
          zb = lerp(-zi, zi, Math.min(n, i + (lay.rows > 9 ? 2 : 1)) / n);
        b.cubuk([x, y0, za], [x, y, zb], 0.16);
        b.cubuk([x, y0, zb], [x, y, za], 0.16);
      }
    }
    // hücre kılavuzları: en kıçtaki sıranın iki ucu, konteyner sıraları arasında dik köşebentler
    if (tur === 'k' && lay.bays >= 9) {
      b.boya(SARI, 0, 0.5);
      const yh = yk + (lay.tiers - 2) * TIER;
      for (let i = 0; i <= n; i++) b.kut(0.3, yh - yu, 0.14, x + 0.72, yu, (i - n / 2) * ROW);
      for (let k = o.lash + 1; k <= lay.tiers - 2; k++) b.box(0.2, 0.2, w, x + 0.4, yk + k * TIER, 0);
      for (const s of [-1, 1]) b.cubuk([x - 0.4, yu, (s * w) / 2], [x + 0.5, yh, (s * w) / 2], 0.2);
    }
  }
}

// ── Üst yapı ────────────────────────────────────────────────────────────────
function ustYapi(c) {
  const { lay, cls } = c;
  if (cls === 'ultra') {
    makineAdasi(c, lay.houseX[0]);
    kopruAdasi(c, lay.houseX[1], false);
  } else kopruAdasi(c, lay.houseX[0], true);
}

// Yaşam mahalli + köprüüstü (+ istenirse arkasında makine kuyusu ve baca)
function kopruAdasi(c, H, bacali) {
  const { b, lay, D, hb, yKopru: yK, buyuk } = c,
    n = Math.round((yK - D) / 2.82),
    hs = (yK - D) / n,
    kicta = lay.house[0].after === -1;
  const xf = H.x + H.w / 2 - 1.15,
    boy = bacali ? H.w * 0.53 : H.w - 4.2,
    xr = xf - boy,
    cx = (xf + xr) / 2;
  const za = hb - (buyuk ? 1.4 : 1.15),
    zu = buyuk ? hb - 4.4 : hb * 0.7,
    na = buyuk ? 2 : 1;
  for (let s = 0; s < n; s++) {
    const y0 = D + s * hs,
      y1 = y0 + hs,
      z = s < na ? za : zu,
      zr = Math.min(z + 1.15, hb - 0.2);
    b.boya(BEYAZ, 0, 0.48);
    const Y = b.yamuk(xr, xf, -z, z, y0, y1 - 0.1, 0, 0, 0, false);
    const no = Math.round((z * 2) / 2.35),
      ny = Math.max(2, Math.round(boy / 2.3)),
      tabela = s === n - 1 ? (i) => Math.abs(i - (no - 1) / 2) < (buyuk ? 5.2 : 3.2) : null;
    if (s > 0) b.cam(...Y.on, no, 1, { w: 0.42, h: 0.36, tohum: s * 7 + 1, atla: tabela });
    b.cam(...Y.arka, Math.max(3, Math.round(no * 0.6)), 1, { w: 0.3, h: 0.34, tohum: s * 7 + 2, oran: 0.35 });
    b.cam(...Y.sag, ny, 1, { w: 0.42, h: 0.36, tohum: s * 7 + 3 });
    b.cam(...Y.sol, ny, 1, { w: 0.42, h: 0.36, tohum: s * 7 + 4 });
    if (s === n - 1) c.tabela = { x: xf + 0.04, y: (y0 + y1) / 2 - 0.05, h: hs * 0.5 };
    // kat döşemesi ve gezinti korkuluğu
    if (s < n - 1) {
      const yp = y1,
        zp = s + 1 === na || s < na ? zr : zr;
      b.boya(KENAR, 0, 0.5);
      b.box(boy + 1.5, 0.2, zp * 2, cx - 0.62, yp - 0.02, 0);
      b.boya('#fff', YUVA.guverte, 0.7);
      b.quad([xr - 1.36, yp + 0.085, zp - 0.05], [xf + 0.12, yp + 0.085, zp - 0.05], [xf + 0.12, yp + 0.085, -zp + 0.05], [xr - 1.36, yp + 0.085, -zp + 0.05]);
      b.boya(BEYAZ, 0, 0.5);
      b.korkuluk(
        [
          [xf + 0.05, yp + 0.08, zp - 0.08],
          [xr - 1.3, yp + 0.08, zp - 0.08],
          [xr - 1.3, yp + 0.08, -zp + 0.08],
          [xf + 0.05, yp + 0.08, -zp + 0.08],
        ],
        1.05,
        0.09,
        buyuk ? 2.3 : 2.8,
      );
      // zikzak dış merdiven (kıç yüzü)
      const m = s % 2 ? 1 : -1,
        za0 = m * 1.6 + zu * 0.35,
        za1 = -m * 1.6 + zu * 0.35;
      b.boya('#C9CFCB', 0, 0.5);
      for (const e of [-0.35, 0.35]) b.cubuk([xr - 0.7 + e, y0 + 0.1, za0], [xr - 0.7 + e, y1, za1], 0.12);
      for (let k = 1; k < 8; k++) b.box(0.7, 0.06, 0.26, xr - 0.7, lerp(y0 + 0.1, y1, k / 8), lerp(za0, za1, k / 8));
    }
    b.lamba(xr - 0.06, y1 - 0.5, -z * 0.5, PAL.lamp, 0.22, 1.5);
    b.lamba(cx, y1 - 0.5, z + 0.05, PAL.lamp, 0.22, 1.5);
    b.lamba(cx, y1 - 0.5, -z - 0.05, PAL.lamp, 0.22, 1.5);
  }

  // Köprüüstü: tam boy kanatlı kaptan köşkü. Ön camlar dışa yatık.
  const kapali = lay.bays >= 6,
    zk = hb - 0.05,
    zc = kapali ? zu - 0.4 : zu * 0.78,
    dk = Math.min(4.2, boy * 0.52),
    dc = boy * 0.92,
    h1 = 1.0,
    h2 = 2.35,
    h3 = 2.85,
    xo = xf + 0.1;
  b.boya(KENAR, 0, 0.5);
  b.box(dk + 0.3, 0.3, zk * 2, xo - dk / 2 + 0.05, yK - 0.02, 0, 0.06);
  b.box(boy + 1.3, 0.3, (zu + 1) * 2, cx - 0.5, yK - 0.02, 0, 0.06);
  const kosk = (x0, x1, z0, z1, on) => {
    b.boya(BEYAZ, 0, 0.45);
    const a = b.yamuk(x0, x1, z0, z1, yK + 0.12, yK + h1, 0, 0, 0, false),
      m = b.yamuk(x0, x1, z0, z1, yK + h1, yK + h2, 0.42, 0, 0.12, false);
    b.yamuk(x0, x1 + 0.42, z0 - 0.12, z1 + 0.12, yK + h2, yK + h3, 0, 0, 0, false);
    const en = z1 - z0,
      g = 1.45,
      O = { h: 0.84, w: 0.86, oran: 1, e: 0.5 };
    if (on) b.cam(...m.on, Math.round(en / g), 1, O);
    b.cam(...m.sag, Math.max(2, Math.round((x1 - x0) / g)), 1, O);
    b.cam(...m.sol, Math.max(2, Math.round((x1 - x0) / g)), 1, O);
    b.cam(...m.arka, Math.round(en / 2.2), 1, { ...O, w: 0.6 });
    return a;
  };
  if (kapali) {
    kosk(xo - dk, xo, -zk, zk, true);
    kosk(xo - dc, xo - 0.06, -zc, zc, false);
    b.boya('#fff', YUVA.hat, 0.42);
    b.quad([xo + 0.04, yK + 0.3, zk - 0.02], [xo + 0.04, yK + 0.3, -zk + 0.02], [xo + 0.04, yK + 0.82, -zk + 0.02], [xo + 0.04, yK + 0.82, zk - 0.02]);
  } else {
    kosk(xo - dc, xo, -zc, zc, true);
    b.boya('#fff', YUVA.hat, 0.42);
    b.quad([xo + 0.04, yK + 0.3, zc], [xo + 0.04, yK + 0.3, -zc], [xo + 0.04, yK + 0.82, -zc], [xo + 0.04, yK + 0.82, zc]);
    b.boya(BEYAZ, 0, 0.5);
    for (const s of [-1, 1]) {
      b.box(0.12, 1.1, zk - zc, xo - 0.05, yK + 0.65, (s * (zk + zc)) / 2);
      b.box(dk, 1.1, 0.12, xo - dk / 2, yK + 0.65, s * (zk - 0.06));
      b.box(0.12, 1.1, (zk - zc) * 0.6, xo - dk + 0.05, yK + 0.65, s * (zk - (zk - zc) * 0.3));
      b.kut(0.7, 1.25, 0.7, xo - 0.6, yK + 0.1, s * (zk - 0.6), 0.1);
    }
  }
  // çatı saçağı
  const yC = yK + h3,
    zw = kapali ? zk : zc;
  b.boya(BEYAZ, 0, 0.5);
  b.box(dk + 1.2, 0.26, zw * 2 + 0.7, xo - dk / 2 + 0.3, yC + 0.1, 0, 0.08);
  b.box(dc + 0.7, 0.26, zc * 2 + 0.7, xo - dc / 2 + 0.1, yC + 0.12, 0, 0.08);
  b.boya('#CBD2CE', 0, 0.7);
  b.quad([xo - dc - 0.1, yC + 0.26, zc + 0.2], [xo + 0.3, yC + 0.26, zc + 0.2], [xo + 0.3, yC + 0.26, -zc - 0.2], [xo - dc - 0.1, yC + 0.26, -zc - 0.2]);
  {
    const rw = Math.min(hs * 1.7, 4.6),
      m = Math.max(2, Math.round((zu * 2) / (rw * 1.3)));
    for (let i = 0; i < m; i++) b.havuz(xf + 0.12, yK - rw * 0.85, lerp(-zu + rw * 0.8, zu - rw * 0.8, i / (m - 1)), rw, '#FFE2B0', 2);
    for (const s of [-1, 1]) b.havuz(cx, yK - hs * 1.6, s * (zu + 0.12), boy * 0.5, '#FFDCA4', 3);
  }
  // kanat altı payandalar
  b.boya(BEYAZ, 0, 0.5);
  for (const s of [-1, 1]) for (const e of [0.6, dk - 0.5]) b.cubuk([xo - e, yK - 0.1, s * (zk - 0.5)], [xo - e, yK - hs * (buyuk ? 1.35 : 0.8), s * (zu - 0.1)], 0.3);
  // seyir fenerleri: iskele kırmızı, sancak yeşil; ön projektörler yüke bakar
  b.boya(KOYU, 0, 0.6);
  for (const s of [-1, 1]) b.box(0.7, 0.55, 0.3, xo - dk * 0.4, yC - 0.5, s * (zw + 0.28));
  b.lamba(xo - dk * 0.4 + 0.2, yC - 0.5, zw + 0.5, '#25FF7A', 0.34, 2.6, 8);
  b.lamba(xo - dk * 0.4 + 0.2, yC - 0.5, -zw - 0.5, '#FF3322', 0.34, 2.6, 8);
  for (const z of [-0.75, -0.3, 0.3, 0.75]) b.lamba(xo + 0.75, yC + 0.05, z * zw, '#FFF1D6', 0.34, 3.4, 8);

  // Çatı: korkuluk, radar direği, uydu kubbeleri, projektör
  const yR = yC + 0.25;
  b.boya(BEYAZ, 0, 0.5);
  b.korkuluk(
    [
      [xo + 0.2, yR, zc],
      [xo - dc, yR, zc],
      [xo - dc, yR, -zc],
      [xo + 0.2, yR, -zc],
      [xo + 0.2, yR, zc],
    ],
    1.0,
    0.09,
    2,
  );
  const kr = buyuk ? 1.15 : 0.8;
  kubbe(b, xo - dc + 1.4, yR, zc - 1.3, kr);
  kubbe(b, xo - dc + 1.4, yR, -zc + 1.3, kr * 0.85);
  if (buyuk) kubbe(b, xo - dc * 0.5, yR, -zc + 1.1, 0.6);
  b.boya(KOYU, 0, 0.4);
  for (const s of [-1, 1]) {
    b.sil(0.1, 0.1, 0.9, xo - 0.6, yR, s * zc * 0.72, 6);
    b.push(xo - 0.5, yR + 1.05, s * zc * 0.72, 0, 0, -Math.PI / 2 + 0.3);
    b.cyl(0.28, 0.36, 0.55, 0, -0.25, 0, 10);
    b.pop();
  }
  direk(c, xo - dc * 0.5, yR);

  // Filikalar
  if (buyuk) {
    const y = D + na * hs + 0.1,
      len = Math.min(8.2, boy - 0.6);
    for (const s of [-1, 1]) {
      filika(b, cx, y + 1.25, s * (hb - 1.75), len);
      matafora(b, cx, y, s * (hb - 2.9), s, len, 4.4);
    }
  } else {
    filika(b, cx + 0.5, D + hs + 1, hb * 0.7 + 1.35, 4.4);
    matafora(b, cx + 0.5, D + hs, hb * 0.7 + 0.55, 1, 4.4, 3);
  }
  // İsimlik: köprü kanadının altındaki ad levhası yeri
  c.kosk = { x: xo, y: yK + 1.7, yari: zk };

  if (!bacali) {
    // kuledeki (ultra) arka platform: vinç ve can salları
    kumanyaVinci(b, xr - 1.7, D, hb - 2.2, 1, 6, 5);
    kumanyaVinci(b, xr - 1.7, D, -hb + 2.2, 1, 6, 5);
    return;
  }
  // Makine kuyusu ve baca
  const xq1 = xr - 1.9,
    xq0 = kicta ? H.x - H.w / 2 + 0.3 : H.x - H.w / 2 + 0.9,
    lq = xq1 - xq0,
    zq = hb * (buyuk ? 0.46 : 0.5),
    yq = yK - hs * 1.0,
    qx = (xq0 + xq1) / 2;
  b.boya(BEYAZ, 0, 0.5);
  b.kut(lq, yq - D, zq * 2, qx, D, 0, 0.15);
  b.boya('#B4BCBB', 0, 0.6);
  for (const s of [-1, 1]) for (let k = 1; k < n - 1; k += 2) for (let j = 0; j < 5; j++) b.box(lq * 0.6, 0.12, 0.08, qx, D + k * hs + 0.5 + j * 0.32, s * (zq + 0.04)); // panjurlar
  for (const e of [-1, 1]) {
    // kapı, düşey boru ve merdiven
    b.boya('#5B6B70', 0, 0.5);
    b.box(0.9, 1.9, 0.08, qx - lq * 0.22, D + 1.05, e * (zq + 0.04));
    b.boya(BEYAZ, 0, 0.45);
    b.cubuk([xq0 + 0.5, D, e * (zq + 0.16)], [xq0 + 0.5, yq, e * (zq + 0.16)], 0.2, 5);
    b.cubuk([xq0 + 0.95, D, e * (zq + 0.14)], [xq0 + 0.95, yq, e * (zq + 0.14)], 0.13, 5);
    for (let k = 1; k < n - 1; k++) {
      b.boya(KENAR, 0, 0.5);
      b.box(lq * 0.5, 0.1, 0.55, qx + lq * 0.22, D + k * hs, e * (zq + 0.28));
    }
  }
  b.boya('#8E989A', 0, 0.6);
  for (let k = 0; k < 2; k++) for (let j = 0; j < 7; j++) b.box(0.08, 0.12, zq * 0.62, xq0 - 0.04, yq - 1.4 - k * hs * 1.6 - j * 0.3, (k ? -1 : 1) * zq * 0.42);
  b.boya(BEYAZ, 0, 0.5);
  for (const e of [-0.22, 0.22]) b.cubuk([xq0 - 0.3, D, zq * -0.55 + e], [xq0 - 0.3, yq + 1, zq * -0.55 + e], 0.08, 3);
  for (let y = D + 0.4; y < yq; y += 0.55) b.cubuk([xq0 - 0.3, y, zq * -0.55 - 0.22], [xq0 - 0.3, y, zq * -0.55 + 0.22], 0.06, 3);
  for (let k = 0; k < n - 1; k++) b.lamba(qx, D + (k + 0.8) * hs, zq + 0.05, PAL.lamp, 0.2, 1.3);
  b.boya(BEYAZ, 0, 0.5);
  b.box(lq + 0.6, 0.18, zq * 2 + 1.4, qx, yq, 0);
  b.korkuluk(
    [
      [xq1 + 0.2, yq + 0.1, zq + 0.6],
      [xq0 - 0.2, yq + 0.1, zq + 0.6],
      [xq0 - 0.2, yq + 0.1, -zq - 0.6],
      [xq1 + 0.2, yq + 0.1, -zq - 0.6],
    ],
    1.05,
    0.09,
    2.2,
  );
  const lx = lq * 0.9,
    lz = Math.min(zq * 1.45, lx * 1.35),
    hB = yC + (buyuk ? 4.2 : 2.6) - yq;
  baca(b, qx, yq + 0.1, 0, lx, lz, hB, buyuk ? 5 : 3);
  c.baca = { x: qx, y: yq + 0.1 + hB * 0.46, z: lz / 2, w: Math.min(lx * 0.8, hB * 0.5), h: hB, egim: 0.07 };
  for (const s of [-1, 1]) b.havuz(qx, yq + hB * 0.42, s * (lz / 2 + 0.12), Math.min(lx * 0.55, hB * 0.5), '#FFF0D2', 3);
  if (buyuk) for (const s of [-1, 1]) kumanyaVinci(b, xq0 + 1.2, D + 0.1, s * (hb - 2), 1, 6, 5.5);
}

// Çift adalı gemide kıçtaki makine adası: kuyu, dev baca, panjurlar
function makineAdasi(c, H) {
  const { b, lay, D, hb, yKopru: yK } = c,
    x0 = H.x - H.w / 2 + 1.3,
    x1 = H.x + H.w / 2 - 1.3,
    l = x1 - x0,
    yT = lay.deckY + 0.35 + lay.tiers * TIER - 1.4,
    hs = 2.9;
  b.boya(BEYAZ, 0, 0.5);
  b.kut(l, 3.2, hb * 2 - 2.8, H.x, D, 0, 0.15);
  b.kut(l * 0.84, yT - D, hb * 1.12, H.x, D, 0, 0.25);
  for (const e of [1, -1]) {
    // alt blok: lumbozlar, kapı, üst korkuluk
    const q = e * (hb - 1.4);
    b.cam(
      ...(e > 0
        ? [
            [x0, D + 0.6, q],
            [x1, D + 0.6, q],
            [x1, D + 2.8, q],
            [x0, D + 2.8, q],
          ]
        : [
            [x1, D + 0.6, q],
            [x0, D + 0.6, q],
            [x0, D + 2.8, q],
            [x1, D + 2.8, q],
          ]),
      6,
      1,
      { w: 0.34, h: 0.42, tohum: 41 + e, atla: (i) => i === 2 },
    );
    b.boya('#5B6B70', 0, 0.5);
    b.box(1, 2, 0.08, x0 + (l * 2.5) / 6, D + 1.1, q + e * 0.03);
    b.boya(BEYAZ, 0, 0.5);
    b.korkuluk(
      [
        [x0 + 0.1, D + 3.2, e * hb * 0.56],
        [x0 + 0.1, D + 3.2, q - e * 0.15],
        [x1 - 0.1, D + 3.2, q - e * 0.15],
        [x1 - 0.1, D + 3.2, e * hb * 0.56],
      ],
      1.05,
      0.09,
      2.4,
    );
  }
  const z = hb * 0.56,
    xa = H.x - l * 0.42,
    xb = H.x + l * 0.42,
    n = Math.floor((yT - D) / hs);
  for (let k = 1; k < n; k++) {
    const y = D + k * hs + 0.3;
    for (const s of [-1, 1])
      b.cam(
        ...(s > 0
          ? [
              [xa, y, z],
              [xb, y, z],
              [xb, y + hs, z],
              [xa, y + hs, z],
            ]
          : [
              [xb, y, -z],
              [xa, y, -z],
              [xa, y + hs, -z],
              [xb, y + hs, -z],
            ]),
        4,
        1,
        { w: 0.3, h: 0.3, tohum: k * 5, oran: 0.4 },
      );
    b.boya(KENAR, 0, 0.5);
    for (const s of [-1, 1]) {
      b.box(l * 0.84, 0.16, 1.3, H.x, y - 0.1, s * (z + 0.6));
      b.boya(BEYAZ, 0, 0.5);
      b.korkuluk(
        [
          [xa, y, s * (z + 1.2)],
          [xb, y, s * (z + 1.2)],
        ],
        1.05,
        0.09,
        2.4,
      );
      b.lamba(H.x, y + 2.1, s * (z + 0.05), PAL.lamp, 0.24, 1.7);
      b.boya(KENAR, 0, 0.5);
    }
  }
  b.boya('#AEB7B6', 0, 0.6);
  for (const s of [-1, 1])
    for (let k = 0; k < 6; k++)
      for (let j = 0; j < 6; j++) b.box(0.08, 0.16, 3.0, H.x + s * (l * 0.42 + 0.05), D + 6 + j * 0.42 + (k % 2) * 7, (Math.floor(k / 2) - 1) * 6.4);
  b.boya(BEYAZ, 0, 0.5);
  b.box(l * 0.92, 0.22, hb * 1.2, H.x, yT, 0);
  b.korkuluk(
    [
      [xa - 0.4, yT + 0.1, z + 0.6],
      [xb + 0.4, yT + 0.1, z + 0.6],
      [xb + 0.4, yT + 0.1, -z - 0.6],
      [xa - 0.4, yT + 0.1, -z - 0.6],
      [xa - 0.4, yT + 0.1, z + 0.6],
    ],
    1.1,
    0.1,
    2.6,
  );
  const hB = yK + 3.4 - yT,
    lx = l * 0.72,
    lz = 13;
  baca(b, H.x - 0.2, yT + 0.1, 0, lx, lz, hB, 6);
  c.baca = { x: H.x - 0.2, y: yT + 0.1 + hB * 0.43, z: lz / 2, w: Math.min(lx * 0.82, hB * 0.62), h: hB, egim: 0.07 };
  for (const s of [-1, 1]) {
    b.havuz(H.x - 0.4, yT + hB * 0.42, s * (lz / 2 + 0.12), hB * 0.55, '#FFF0D2', 3);
    b.havuz(H.x, yT - 5.5, s * (z + 0.1), 5.4, '#FFDCA4', 3);
  }
  b.boya(BEYAZ, 0, 0.5);
  for (const s of [-1, 1]) {
    b.kut(2.4, 2.4, 3, H.x + 1.5, yT + 0.1, s * (z - 1.4), 0.15);
    mantar(b, H.x - 3, yT + 0.1, s * (z - 1), 1.6);
    mantar(b, H.x - 1.4, yT + 0.1, s * (z - 0.6), 1.3);
  }
  for (const s of [-1, 1]) {
    kumanyaVinci(b, x0 + 1, D + 3.2, s * (hb - 2.6), 1, 7, 6);
    b.lamba(H.x, yT + 2.8, s * (z + 0.4), '#FFF1D6', 0.3, 3);
  }
}

// Radar direği: konik gövde, iki radar kolu, gönder (yarda), işaret savloları, fenerler
function direk(c, x, y) {
  const { b, o, hb } = c,
    fw = o.sancak,
    fh = fw * 0.74,
    h = 3 * (fh + 0.28) + 1.3,
    yY = y + h * 0.93,
    zy = Math.max(2.6, hb * 0.24);
  b.boya(BEYAZ, 0, 0.45);
  b.beam([x, y, 0], [x, y + h, 0], 0.62, false, 0.8);
  b.beam([x + 0.1, y, -0.9], [x, y + h * 0.62, 0], 0.22);
  b.beam([x + 0.1, y, 0.9], [x, y + h * 0.62, 0], 0.22);
  b.beam([x - 1.3, y, 0], [x, y + h * 0.55, 0], 0.24);
  const r1 = y + h * 0.4,
    r2 = y + h * 0.7;
  for (const [yy, l] of [
    [r1, 1.7],
    [r2, 1.4],
  ]) {
    b.box(l + 0.9, 0.14, 1.4, x + l / 2 + 0.1, yy, 0);
    b.cubuk([x + 0.3, yy - 1, 0], [x + l, yy - 0.05, 0], 0.16);
    b.korkuluk(
      [
        [x + l + 0.5, yy, 0.62],
        [x + 0.3, yy, 0.62],
      ],
      0.8,
      0.07,
      1.2,
    );
    b.korkuluk(
      [
        [x + l + 0.5, yy, -0.62],
        [x + 0.3, yy, -0.62],
      ],
      0.8,
      0.07,
      1.2,
    );
  }
  c.radar = { x: x + 1.15, y1: r1 + 0.95, y2: r2 + 0.85, R: c.buyuk ? 2.3 : 1.8 };
  b.boya(KOYU, 0, 0.5);
  b.sil(0.22, 0.18, 0.75, x + 1.15, r1 + 0.05, 0, 8);
  b.sil(0.2, 0.16, 0.65, x + 1.15, r2 + 0.05, 0, 8);
  b.boya(BEYAZ, 0, 0.45);
  b.beam([x, yY, -zy], [x, yY, zy], 0.17);
  b.beam([x, y + h * 0.84, -zy * 0.6], [x, y + h * 0.84, zy * 0.6], 0.14);
  b.boya('#59646A', 0, 0.8);
  for (const s of [-1, 1]) for (const k of [0.62, 0.97]) b.cubuk([x, yY, s * zy * k], [x - 0.5, y + 0.2, s * (zy * k + 0.5)], 0.05, 3);
  b.boya(BEYAZ, 0, 0.4);
  for (const [dz, hh] of [
    [-zy * 0.8, 2.2],
    [zy * 0.8, 2.6],
    [0.35, 1.7],
  ])
    b.cubuk([x, yY, dz], [x, yY + hh, dz], 0.07, 3);
  b.kure(0.3, x - 0.4, y + h + 0.2, 0, 8, 6);
  b.lamba(x + 0.4, y + h, 0, '#FFFFFF', 0.3, 3.4, 8);
  b.lamba(x - 0.35, y + h * 0.8, 0, '#FF3B25', 0.22, 2, 6);
  c.direk = { x: x - 0.08, y: yY - 0.15, z: zy * 0.97, fw, fh, taban: y };
}

// Dönen radar tarayıcıları: tek mesh, düşey eksende döner (iki anten farklı kotta)
function radarGeometrisi(r) {
  const b = new Kurucu(600);
  b.boya(BEYAZ, 0, 0.4);
  b.box(0.34, 0.3, r.R * 2, 0, 0, 0, 0.08);
  b.boya('#fff', YUVA.hat, 0.4);
  b.box(0.36, 0.1, r.R * 1.6, 0, 0, 0);
  b.push(0, r.y2 - r.y1, 0, 0, 1.1, 0);
  b.boya(BEYAZ, 0, 0.4);
  b.box(0.28, 0.26, r.R * 1.35, 0, 0, 0, 0.06);
  b.pop();
  return b.build();
}

// Başüstü: ırgatlar, babalar, loçalar, dalgakıran, pruva direği
function basUstu(c) {
  const { b, F, o, L, D, xw, fc, ust } = c,
    s = o.irgat,
    xt = L / 2,
    boy = xt - xw,
    yer = (t) => xw + boy * t;
  const y = (x) => fc(x) + 0.02;
  // V biçimli dalgakıran
  {
    const xd = yer(0.16),
      h = 0.7 + s * 1.9,
      zd = F.b(xd - 1.5, fc(xd)) - 1.1,
      k = boy * 0.13,
      yd = y(xd);
    b.boya(BEYAZ, 0, 0.5);
    for (const e of [1, -1]) {
      b.push(xd, yd, 0);
      const A = [k * 0.4, 0, 0],
        B = [-k * 0.8, 0, e * zd],
        A1 = [k * 0.4 + h * 0.28, h, 0],
        B1 = [-k * 0.8 + h * 0.28, h * 0.86, e * zd];
      e > 0 ? b.quad(B, A, A1, B1).quad(A, B, B1, A1) : b.quad(A, B, B1, A1).quad(B, A, A1, B1);
      for (let i = 0; i < 4; i++) {
        const t = (i + 0.3) / 4,
          p = [lerp(A[0], B[0], t), 0, lerp(A[2], B[2], t)],
          q = [lerp(A1[0], B1[0], t), h * 0.8, lerp(A1[2], B1[2], t)];
        b.cubuk([p[0] - 1.1 * s, 0, p[2]], q, 0.16);
      }
      b.pop();
    }
  }
  // Irgatlar ve halat vinçleri
  const xi = yer(0.42),
    zi = Math.min(2.6 * s + 0.6, F.b(xi + 2, fc(xi)) * 0.5);
  b.push(xi, y(xi), zi, 0, 0, 0);
  irgat(b, 0, 0, 0, s, true);
  b.pop();
  b.push(xi, y(xi), -zi, 0, 0, 0, [1, 1, -1]);
  irgat(b, 0, 0, 0, s, true);
  b.pop();
  if (boy > 13) {
    const xj = yer(0.27),
      zj = F.b(xj, fc(xj)) * 0.52;
    for (const e of [1, -1]) irgat(b, xj, y(xj), e * zj, s * 0.8);
  }
  for (const [t, k] of [
    [0.3, 0.86],
    [0.52, 0.82],
    [0.7, 0.72],
  ]) {
    const x = yer(t),
      z = (F.b(x, fc(x)) - 0.9) * k + 0.3;
    for (const e of [1, -1]) baba(b, x, y(x), e * z, e * -0.35, s * 0.85);
  }
  // makaralı loçalar (küpeşte ağızları)
  for (const t of [0.38, 0.62, 0.8])
    for (const e of [1, -1]) {
      const x = yer(t),
        yy = ust(x),
        z = F.b(F.xAt(x, yy), yy);
      b.boya('#2C3438', 0, 0.5, 0.3);
      b.box(1.5 * s, 0.42, 0.6, F.xAt(x, yy), yy + 0.02, e * (z - 0.15));
      c.moor.push({ x: F.xAt(x, yy), y: yy + 0.1, z: e * z });
    }
  {
    const yy = ust(xt);
    b.boya('#2C3438', 0, 0.5, 0.3);
    b.box(0.7, 0.4, 1.3 * s, xt - 0.35, yy, 0, 0.08);
  }
  // pruva direği
  const xm = yer(0.6),
    hm = 6 + s * 5.5,
    ym = y(xm);
  b.boya(BEYAZ, 0, 0.45);
  b.sil(0.34 * s + 0.1, 0.16, hm, xm, ym, 0, 10);
  for (const e of [-1, 1]) b.cubuk([xm - 1.6 * s, ym, e * 1.1 * s], [xm, ym + hm * 0.55, 0], 0.16);
  b.box(0.9, 0.1, 1.5, xm + 0.1, ym + hm * 0.78, 0);
  b.korkuluk(
    [
      [xm + 0.5, ym + hm * 0.78, -0.7],
      [xm + 0.5, ym + hm * 0.78, 0.7],
    ],
    0.8,
    0.07,
    0.7,
  );
  b.box(0.12, 0.12, 2.6, xm, ym + hm * 0.93, 0);
  b.boya('#B8C0BE', 0, 0.5);
  for (let k = 1; k < hm * 1.6; k++) b.box(0.08, 0.06, 0.5, xm - 0.42 * s - 0.1, ym + k * 0.6, 0);
  b.lamba(xm + 0.3, ym + hm, 0, '#FFFFFF', 0.3, 3.4, 8);
  for (const e of [-1, 1]) b.lamba(xm - 0.3, ym + hm * 0.76, e * 0.6, '#FFF1D6', 0.28, 2.8, 7);
  b.havuz(xi - 1, y(xi) + 0.12, 0, 5 + s * 4, '#FFDFA8');
  // ambar ağzı, havalandırma, dolap
  b.boya(BEYAZ, 0, 0.5);
  b.kut(1.5 * s, 0.8, 1.5 * s, yer(0.5), y(yer(0.5)), 0, 0.1);
  for (const e of [-1, 1]) mantar(b, yer(0.24), y(yer(0.24)), e * F.b(yer(0.24), fc(yer(0.24))) * 0.82, s);
  // kasara perdesi kapıları ve merdiveni
  b.boya('#5B6B70', 0, 0.5);
  for (const e of [-1, 1]) {
    b.box(0.08, 1.9, 0.9, xw - 0.05, D + 1.05, e * F.hb * 0.4);
    const z = e * F.hb * 0.62;
    b.boya('#C9CFCB', 0, 0.5);
    for (const q of [-0.35, 0.35]) b.cubuk([xw - 1.7, D, z + q], [xw, D + o.bas, z + q], 0.11);
    for (let k = 1; k < 7; k++) b.box(0.26, 0.05, 0.7, xw - 1.7 + (1.7 * k) / 7, D + (o.bas * k) / 7, z);
    b.boya('#5B6B70', 0, 0.5);
  }
  {
    const zk = F.b(xw + 0.1, fc(xw)) - 0.35;
    b.boya(BEYAZ, 0, 0.5);
    b.korkuluk(
      [
        [xw + 0.1, y(xw), -zk],
        [xw + 0.1, y(xw), zk],
      ],
      1.05,
      0.1,
      2.2,
    );
  }
  // bordada demirler
  const ya = D - (c.buyuk ? 0.3 : 0.75),
    r = 0.34 + s * 0.6,
    xc = F.xs(ya) - L * 0.03 - r * 2;
  for (const e of [1, -1]) capa(b, F, xc, ya, e, r);
  c.demir = { x: xc, y: ya, r };
}

// Kıç güverte: halat vinçleri, babalar, bayrak gönderi, serbest düşmeli filika
function kicUstu(c) {
  const { b, F, o, lay, L, D, hb, xb, buyuk } = c,
    s = o.irgat,
    xk = -L / 2,
    xc = lay.cargoX0,
    boy = xc - xk,
    y = D + 0.02;
  const z = F.b(xk + 1, D);
  for (const e of [1, -1]) {
    irgat(b, xk + boy * (buyuk ? 0.34 : 0.5), y, e * z * 0.5, s * 0.85);
    if (buyuk) irgat(b, xk + boy * 0.62, y, e * z * 0.56, s * 0.85);
    baba(b, xk + 2.2 * s, y, e * (z - 1.6), 0, s * 0.85);
    baba(b, xk + boy * 0.6, y, e * (F.b(xk + boy * 0.6, D) - 1.3), 0, s * 0.85);
    if (buyuk) baba(b, xk + 1.5 * s, y, e * z * 0.3, Math.PI / 2, s * 0.85);
    b.boya('#2C3438', 0, 0.5, 0.3);
    for (const k of [0.3, 0.78]) {
      b.box(0.5, 0.4, 1.3 * s, xk + 0.3, y + 0.2, e * z * k);
      c.moor.push({ x: xk, y: D + 0.3, z: e * z * k });
    }
    for (const k of [2.5, boy * 0.7]) {
      b.box(1.4 * s, 0.4, 0.5, xk + k, y + 0.2, e * (F.b(xk + k, D) - 0.3));
      c.moor.push({ x: xk + k, y: D + 0.3, z: e * F.b(xk + k, D) });
    }
  }
  // korkuluklar: kıçtan kasara kırığına kadar iki borda
  b.boya(BEYAZ, 0, 0.5);
  const nk = Math.round((xb - xk) / 9);
  for (const e of [1, -1]) {
    const P = [];
    for (let i = 0; i <= nk; i++) {
      const x = lerp(xk + 0.15, xb, i / nk);
      P.push([x, D, e * (F.b(x, D) - 0.14)]);
    }
    b.korkuluk(P, 1.05, 0.1, buyuk ? 3 : 2.4);
  }
  b.korkuluk(
    [
      [xk + 0.15, D, -z + 0.1],
      [xk + 0.15, D, z - 0.1],
    ],
    1.05,
    0.1,
    2.4,
  );
  // gönder ve armatör flaması
  b.boya(BEYAZ, 0, 0.45);
  const hg = 3.4 + s * 2;
  b.cubuk([xk + 0.4, D, 0], [xk - 0.9, D + hg, 0], 0.16);
  const P = [];
  for (let i = 0; i <= 8; i++) {
    const u = i / 8,
      sira = [];
    for (let j = 0; j <= 3; j++) sira.push([xk - 0.9 - u * 2.6 * s + (j / 3) * 0.35, D + hg - 0.1 - (1 - j / 3) * 1.6 * s - u * u * 0.5, Math.sin(u * 5.2) * 0.28 * u]);
    P.push(sira);
  }
  b.boya('#fff', YUVA.hat, 0.7);
  b.loft(P);
  b.loft(P, { flip: true });
  const xs = lay.house[0].after === -1 ? xk + boy * 0.42 : xk + boy * 0.4;
  serbestDusme(b, xs, y, 0, buyuk ? 7.4 : 5.6);
  b.lamba(xk + 0.3, D + 1.5, 0.5, '#FFFFFF', 0.26, 2.8, 8);
  b.havuz(xk + boy * 0.45, y + 0.1, 0, boy * 0.6, '#FFDFA8');
  if (buyuk) {
    b.boya(BEYAZ, 0, 0.5);
    b.kut(3, 2.6, 5, xc - 2.6, D, z * 0.62, 0.12);
    b.kut(3, 2.6, 5, xc - 2.6, D, -z * 0.62, 0.12);
    mantar(b, xc - 5.5, y, z * 0.75, 1.3);
    mantar(b, xc - 5.5, y, -z * 0.75, 1.3);
  }
}

// Borda: iskele merdiveni, kılavuz kapağı, aynalık açıklıkları, yan güverte lambaları
function bordaParcalari(c) {
  const { b, F, lay, L, D, hb, buyuk } = c;
  for (const s of [1, -1]) {
    // istiflenmiş borda iskelesi
    const x = -L * 0.12,
      z = s * (hb + 0.25);
    b.boya('#C8CED0', 0, 0.35, 0.6);
    b.box(10, 0.16, 0.7, x, D - 0.1, z);
    for (const e of [-0.3, 0.3]) b.cubuk([x - 5, D + 0.75, z + e], [x + 5, D + 0.75, z + e], 0.08, 3);
    for (let k = 0; k <= 6; k++) b.cubuk([x - 5 + (k * 10) / 6, D, z + 0.3 * s], [x - 5 + (k * 10) / 6, D + 0.75, z + 0.3 * s], 0.07, 3);
    b.box(1.3, 0.14, 1.2, x + 5.6, D - 0.1, z - s * 0.1);
  }
  if (buyuk) {
    // aynalıkta halat manevra güvertesinin açıklıkları
    const y = D - 2.7,
      z = F.b(-L / 2, y),
      n = lay.rows > 14 ? 3 : 2;
    for (const s of [1, -1])
      for (let k = 0; k < n; k++) {
        const zz = s * z * (0.42 + k * (n > 2 ? 0.2 : 0.3)),
          w = z * (n > 2 ? 0.15 : 0.22);
        b.boya('#0E1417', 0, 0.95);
        b.box(0.06, 1.5, w, -L / 2 - 0.02, y, zz);
        b.boya('#C9CFCB', 0, 0.5);
        b.box(0.1, 0.12, w, -L / 2 - 0.05, y - 0.2, zz);
        b.lamba(-L / 2 - 0.06, y + 0.55, zz, PAL.lamp, 0.16, 0, 4);
      }
  }
  // yan geçit lambaları: her bay aralığında bir
  lay.bayX.forEach((x) => {
    for (const s of [1, -1]) {
      const z = Math.min(hb - 0.5, F.b(x + 7, D) - 0.5);
      b.lamba(x + 6.6, D + 2.1, s * z, PAL.lamp, 0.2, 1.8, 7);
      b.havuz(x + 6, D + 0.06, s * (z - 0.1), 3.2);
    }
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. KAPLAMALAR: armatör yazısı, amblem, draft rakamları, gemi adı (tek dokuda birleşik)
// ─────────────────────────────────────────────────────────────────────────────
const FONT = '"Archivo","Helvetica Neue","Liberation Sans",Arial,sans-serif';

class Kaplama {
  constructor(W, H) {
    this.W = W;
    this.H = H;
    this.p = [];
    this.n = [];
    this.t = [];
    this.i = [];
  }
  // f(s,t) → [x,y,z]: eğri yüzeye oturan yama; dikdörtgen doku pikseliyle verilir [x,y,w,h]
  yama(f, nx, ny, [x, y, w, h]) {
    const o = this.p.length / 3,
      u0 = x / this.W,
      u1 = (x + w) / this.W,
      v1 = 1 - y / this.H,
      v0 = 1 - (y + h) / this.H;
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const s = i / nx,
          t = j / ny,
          a = f(s, t),
          e = 0.01,
          q = f(s + e, t),
          r = f(s, t + e);
        const X = [q[0] - a[0], q[1] - a[1], q[2] - a[2]],
          Y = [r[0] - a[0], r[1] - a[1], r[2] - a[2]],
          N = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]],
          l = Math.hypot(...N) || 1;
        this.p.push(...a);
        this.n.push(N[0] / l, N[1] / l, N[2] / l);
        this.t.push(lerp(u0, u1, s), lerp(v0, v1, t));
      }
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = o + j * (nx + 1) + i,
          b = a + 1,
          d = a + nx + 1,
          c = d + 1;
        this.i.push(a, b, c, a, c, d);
      }
  }
  // Teknenin bordasına yazı: merkez (x,y), ölçü w×h. yon +1 sancak, -1 iskele (iki tarafta da soldan sağa okunur)
  borda(F, x, y, w, h, yon, rect, nx = 1, ny = 1, d = 0.05) {
    this.yama(
      (s, t) => {
        const X = x + yon * (s - 0.5) * w,
          Y = y + (t - 0.5) * h,
          n = F.nor(X, Y, yon, [0, 0, 0]);
        return [X + n[0] * d, Y + n[1] * d, yon * F.b(X, Y) + n[2] * d];
      },
      nx,
      ny,
      rect,
    );
  }
  // Düz levha: ry=0 +z'ye, π/2 +x'e bakar
  duz(x, y, z, w, h, ry, rect, egim = 0) {
    const c = Math.cos(ry),
      s = Math.sin(ry);
    this.yama(
      (u, v) => {
        const a = (u - 0.5) * w - (v - 0.5) * h * egim * Math.sign(c || 1),
          q = (v - 0.5) * h;
        return [x + a * c, y + q, z - a * s];
      },
      1,
      1,
      rect,
    );
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.t, 2));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

function dokuYap(W, H, ciz) {
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  ciz(cv.getContext('2d'));
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const kaplamaMalzemesi = (map) => {
  const m = new THREE.MeshStandardMaterial({
    map,
    transparent: true,
    roughness: 0.45,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    depthWrite: false,
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = U.uNight;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * uNight * .10;');
  }; // gece projektörle hafif aydınlanır
  m.customProgramCacheKey = () => 'gemiKaplama';
  return m;
};
// Harf aralığı elle verilen yazı (letterSpacing her tarayıcıda yok). Yazılan genişliği döndürür.
function yaz(x, s, X, Y, boy, { ara = 0.08, hiza = 0, enCok = 1e9, kalin = 800 } = {}) {
  x.font = `${kalin} ${boy}px ${FONT}`;
  x.textBaseline = 'alphabetic';
  x.textAlign = 'left';
  const en = [...s].map((h) => x.measureText(h).width),
    top = en.reduce((a, v) => a + v, 0) + boy * ara * (s.length - 1),
    k = Math.min(1, enCok / top);
  let p = 0;
  x.save();
  x.translate(X - top * k * hiza, Y);
  x.scale(k, 1);
  [...s].forEach((h, i) => {
    x.fillText(h, p, 0);
    p += en[i] + boy * ara;
  });
  x.restore();
  return top * k;
}

// Armatör amblemleri: tek renk, kalın ve uzaktan okunur. (0,0) merkez, yarıçap 1.
const AMBLEM = [
  (x) => {
    x.beginPath();
    x.arc(0, 0.1, 0.5, 0, 7);
    x.fill();
    for (let i = 0; i < 12; i++) {
      x.save();
      x.translate(0, 0.1);
      x.rotate((i / 12) * 6.2832);
      x.fillRect(-0.065, -0.92, 0.13, 0.3);
      x.restore();
    }
  }, // Nara: güneş
  (x) => {
    for (const [dy, k] of [
      [-0.32, 1],
      [0.14, 1],
      [0.6, 1],
    ]) {
      x.beginPath();
      x.moveTo(-0.92, dy + 0.16);
      x.quadraticCurveTo(-0.4, dy - 0.62 * k, 0.05, dy);
      x.quadraticCurveTo(0.45, dy + 0.3, 0.92, dy - 0.22);
      x.quadraticCurveTo(0.5, dy + 0.62, 0.02, dy + 0.3);
      x.quadraticCurveTo(-0.4, dy - 0.12, -0.92, dy + 0.16);
      x.fill();
    }
  }, // Sarıkum: kumullar
  (x) => {
    x.lineWidth = 0.17;
    x.beginPath();
    x.arc(0, 0, 0.8, 0, 7);
    x.stroke();
    x.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * 6.2832 - 1.5708,
        r = i % 2 ? 0.24 : 0.58;
      x.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    x.fill();
  }, // Mavera: ufuktaki yıldız
  (x) => {
    x.beginPath();
    x.moveTo(-0.72, 0.72);
    x.bezierCurveTo(-0.95, -0.35, -0.1, -0.95, 0.85, -0.85);
    x.bezierCurveTo(0.95, 0.15, 0.3, 0.98, -0.72, 0.72);
    x.fill();
    x.globalCompositeOperation = 'destination-out';
    x.lineWidth = 0.1;
    x.beginPath();
    x.moveTo(-0.85, 0.85);
    x.quadraticCurveTo(0, 0.1, 0.55, -0.55);
    x.moveTo(-0.2, 0.25);
    x.lineTo(-0.22, -0.35);
    x.moveTo(-0.2, 0.25);
    x.lineTo(0.42, 0.3);
    x.stroke();
  }, // Yeşilada: yaprak
  (x) => {
    x.lineWidth = 0.2;
    x.lineCap = 'round';
    x.lineJoin = 'round';
    x.beginPath();
    x.moveTo(0, 0.85);
    x.lineTo(0, -0.75);
    x.moveTo(0, 0.4);
    x.quadraticCurveTo(-0.62, 0.3, -0.62, -0.4);
    x.moveTo(0, 0.15);
    x.quadraticCurveTo(0.62, 0.05, 0.62, -0.55);
    x.moveTo(-0.6, 0.02);
    x.lineTo(-0.85, -0.2);
    x.moveTo(0.58, -0.12);
    x.lineTo(0.86, -0.3);
    x.moveTo(0, -0.2);
    x.lineTo(-0.26, -0.62);
    x.stroke();
  }, // Koral: mercan
  (x) => {
    x.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 6.2832 - 1.5708,
        r = i % 2 ? 0.2 : i % 4 ? 0.72 : 0.95;
      x.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    x.fill();
    x.lineWidth = 0.09;
    x.beginPath();
    x.arc(0, 0, 0.52, 0, 7);
    x.stroke();
  }, // Nordvik: kutup yıldızı
  (x) => {
    x.beginPath();
    x.arc(0, 0.06, 0.88, Math.PI * 1.0, Math.PI * 2);
    x.lineTo(0.3, 0.62);
    x.lineTo(-0.3, 0.62);
    x.closePath();
    x.fill();
    x.globalCompositeOperation = 'destination-out';
    x.lineWidth = 0.07;
    for (const a of [-0.95, -0.5, 0, 0.5, 0.95]) {
      x.beginPath();
      x.moveTo(a * 0.18, 0.7);
      x.lineTo(a * 0.85, -0.95);
      x.stroke();
    }
    x.beginPath();
    x.arc(0, 0.5, 0.34, 0, 7);
    x.fill();
    x.globalCompositeOperation = 'source-over';
    x.beginPath();
    x.arc(0, 0.5, 0.25, 0, 7);
    x.fill();
  }, // Perla: istiridye ve inci
  (x) => {
    for (let i = 0; i < 8; i++) {
      x.save();
      x.rotate((i / 8) * 6.2832);
      x.beginPath();
      x.ellipse(0, -0.6, 0.2, 0.33, 0, 0, 7);
      x.fill();
      x.restore();
    }
    x.lineWidth = 0.1;
    x.beginPath();
    x.arc(0, 0, 0.2, 0, 7);
    x.stroke();
  }, // Oya: dantel çiçeği
];
function amblemCiz(x, id, cx, cy, r) {
  const y = document.createElement('canvas');
  y.width = y.height = Math.ceil(r * 2);
  const z = y.getContext('2d');
  z.translate(r, r);
  z.scale(r * 0.97, r * 0.97);
  z.fillStyle = z.strokeStyle = x.fillStyle;
  AMBLEM[id](z);
  x.drawImage(y, cx - r, cy - r);
}

// Armatör dokusu yerleşimi (piksel)
const HW = 2048,
  HH = 512,
  RK = {
    amblem: [0, 256, 256, 256],
    sigara: [264, 262, 560, 90],
    emniyet: [264, 362, 560, 90],
    iter: [840, 262, 120, 120],
    loadline: [968, 262, 120, 120],
    pervane: [840, 386, 120, 120],
    yumru: [968, 386, 120, 120],
    draft: [1100, 262, 96, 244],
    draftK: [1204, 262, 96, 244],
  };
const _hat = {};
function hatKaplamasi(id) {
  if (_hat[id]) return _hat[id];
  const l = LINES[id];
  let en = 0;
  const map = dokuYap(HW, HH, (x) => {
    x.fillStyle = x.strokeStyle = l.ink;
    en = yaz(x, l.name, 6, 222, 238, { ara: 0.2, enCok: HW - 12, kalin: 900 }) + 12;
    amblemCiz(x, id, 128, 384, 122);
    const kutu = (r, f) => {
      x.save();
      x.translate(r[0] + r[2] / 2, r[1] + r[3] / 2);
      f(r[2] / 2, r[3] / 2);
      x.restore();
    };
    x.fillStyle = PAL.safety;
    yaz(x, 'NO SMOKING', 544, 334, 78, { ara: 0.06, hiza: 0.5, enCok: 540 });
    yaz(x, 'SAFETY FIRST', 544, 434, 78, { ara: 0.06, hiza: 0.5, enCok: 540 });
    x.fillStyle = x.strokeStyle = l.ink;
    kutu(RK.iter, () => {
      yaz(x, 'TUG', 0, -6, 48, { hiza: 0.5 });
      x.beginPath();
      x.moveTo(-26, 8);
      x.lineTo(26, 8);
      x.lineTo(0, 46);
      x.fill();
    });
    kutu(RK.loadline, () => {
      x.lineWidth = 7;
      x.beginPath();
      x.arc(-14, 0, 32, 0, 7);
      x.stroke();
      x.fillRect(-54, -4, 80, 8);
      x.fillRect(34, -46, 7, 92);
      for (const k of [-46, -22, 0, 18, 39]) x.fillRect(34, k, 24, 7);
    });
    kutu(RK.pervane, () => {
      x.lineWidth = 8;
      x.beginPath();
      x.arc(0, 0, 48, 0, 7);
      x.stroke();
      for (let i = 0; i < 4; i++) {
        x.save();
        x.rotate((i * Math.PI) / 2 + Math.PI / 4);
        x.beginPath();
        x.ellipse(0, -24, 10, 22, 0, 0, 7);
        x.fill();
        x.restore();
      }
    });
    kutu(RK.yumru, () => {
      x.lineWidth = 9;
      x.beginPath();
      x.moveTo(-40, -46);
      x.lineTo(-40, 40);
      x.lineTo(18, 40);
      x.arc(18, 14, 26, Math.PI / 2, -Math.PI / 2, true);
      x.lineTo(-6, -12);
      x.lineTo(-6, -46);
      x.stroke();
    });
    for (const [X, ilk] of [
      [1100, 21],
      [1204, 12],
    ])
      for (let k = 0; k < 6; k++) {
        yaz(x, String(ilk - k), X + 46, 296 + k * 40, 34, { ara: 0.04, hiza: 0.5 });
        x.fillRect(X + 80, 282 + k * 40, 14, 6);
      }
  });
  return (_hat[id] = { mal: kaplamaMalzemesi(map), en, geo: {} });
}
// Sınıf + armatör kaplama geometrisi
function hatGeometrisi(S, h) {
  if (h.geo[S.cls]) return h.geo[S.cls];
  const { F, ctx } = S,
    { L, D, o, buyuk, lay } = ctx,
    k = new Kaplama(HW, HH),
    sr = buyuk ? 1.5 : 1.05;
  // büyük armatör yazısı: su kuşağı ile şerit arasını doldurur
  const y0 = o.su[1] + 0.16,
    y1 = D - sr * 0.72 - 0.16,
    boy = (y1 - y0) * 1.2,
    yy = (y0 + y1) / 2 + boy * 0.02,
    en = Math.min((boy * h.en) / 256, L * 0.46),
    mx = lay.bays >= 6 ? 0 : L * 0.04;
  for (const s of [1, -1]) {
    k.borda(F, mx, yy, en, boy, s, [0, 0, h.en, 256]);
    const ea = boy * 0.92;
    k.borda(F, mx - s * (en / 2 + ea * 0.85), yy, ea, ea, s, RK.amblem);
    const kk = buyuk ? 1.35 : 0.95;
    for (const t of [-0.27, 0.3]) k.borda(F, t * L, y0 + kk * 0.62, kk * 1.15, kk * 1.15, s, RK.iter, 1, 1);
    k.borda(F, -L * 0.205, y0 + kk * 0.5, kk, kk, s, RK.loadline);
    const xi = F.xs(y0) - L * 0.055,
      dh = Math.min(D - o.su[1], 3.2 * kk);
    k.borda(F, xi - kk * 2.8, y0 + kk * 0.55, kk * 1.1, kk * 1.1, s, RK.pervane, 2, 2, 0.07);
    k.borda(F, xi - kk * 1.1, y0 + kk * 0.55, kk * 1.1, kk * 1.1, s, RK.yumru, 2, 2, 0.07);
    for (const [x, n] of [
      [F.xs(1) - L * 0.022, 3],
      [-L / 2 + L * 0.035, 2],
    ])
      k.borda(F, x, o.su[1] * 0.35 + dh / 2, (dh * 96) / 244, dh, s, lay.draft > 12 ? RK.draft : RK.draftK, 2, 6, 0.07);
    const B = ctx.baca,
      e = Math.min(B.w, B.h * 0.52);
    k.duz(B.x - B.h * 0.46 * 0.07, B.y, s * (B.z + 0.06), e, e, s > 0 ? 0 : Math.PI, RK.amblem, B.egim);
  }
  // köprü altı tabelası (yüke bakan yüz)
  const T = ctx.tabela,
    th = Math.min(1.25, T.h),
    tw = (th * 560) / 90,
    a = buyuk ? tw * 0.56 : tw * 0.54;
  if (buyuk) {
    k.duz(T.x + 0.04, T.y, a, tw, th, Math.PI / 2, RK.sigara);
    k.duz(T.x + 0.04, T.y, -a, tw, th, Math.PI / 2, RK.emniyet);
  } else k.duz(T.x + 0.04, T.y, 0, tw * 0.9, th * 0.9, Math.PI / 2, RK.sigara);
  return (h.geo[S.cls] = k.build());
}
// Gemi adı: başta iki bordada, kıç aynalıkta bağlama limanıyla, köprü kanadı altında levha
const AW = 1024,
  AH = 192;
function adGeometrisi(S) {
  if (S.adGeo) return S.adGeo;
  const { F, ctx } = S,
    { L, D, o, buyuk, ust, xw } = ctx,
    k = new Kaplama(AW, AH),
    h = 0.55 + o.irgat * 0.95,
    w = (h * AW) / 96;
  const xb = Math.max(xw + w * 0.22, ctx.demir.x - ctx.demir.r * 1.8 - w * 0.3),
    yb = ust(xw) - o.kup - h * 0.5 - 0.25;
  for (const s of [1, -1]) k.borda(F, xb, yb, w, h, s, [0, 0, AW, 96], 14, 3, 0.09);
  const zt = F.b(-L / 2, D - 1.6),
    wt = Math.min(zt * 1.7, 16),
    ht = (wt * 96) / AW,
    yt = buyuk ? D - 1.15 - 3.2 - ht * 0.3 : D - 1.35;
  k.duz(-L / 2 - 0.05, yt, 0, wt, ht, -Math.PI / 2, [0, 0, AW, 96]);
  k.duz(-L / 2 - 0.05, yt - ht * 1.0, 0, (wt / 2) * 0.9, ht * 0.9, -Math.PI / 2, [0, 96, 512, 96]);
  return (S.adGeo = k.build());
}
const LIMAN = ['İSTANBUL', 'İZMİR', 'MERSİN', 'VALLETTA', 'LAGOS', 'MONROVIA', 'TRABZON', 'LIMASSOL'];
function adMalzemesi(ad, id, seed) {
  return kaplamaMalzemesi(
    dokuYap(AW, AH, (x) => {
      x.fillStyle = LINES[id].ink;
      const s = ad.toLocaleUpperCase('tr');
      yaz(x, s, AW / 2, 78, 84, { ara: 0.1, hiza: 0.5, enCok: AW - 24 });
      yaz(x, LIMAN[(id + (seed >>> 0)) % LIMAN.length], 256, 172, 70, { ara: 0.12, hiza: 0.5, enCok: 490 });
      yaz(x, 'IMO 9' + String(100000 + (((seed >>> 0) * 7919) % 899999)), 768, 172, 62, { hiza: 0.5, enCok: 490 });
    }),
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. İŞARET SANCAKLARI: köşe gölgelendiricisinde dalgalanan tek örneklenmiş mesh
// ─────────────────────────────────────────────────────────────────────────────
const SANCAK = 'BGHPQL',
  HUC = 128;
const ruzgar = { value: 0.4 };
let _sancak = null;
function sancakOrtak() {
  if (_sancak) return _sancak;
  const map = dokuYap(HUC * 6, 96, (x) => {
    const R = '#D9261C',
      S = '#F7C416',
      M = '#1B4FA0',
      B = '#FFFFFF',
      K = '#15191B';
    const h = (i, f) => {
        x.save();
        x.translate(i * HUC, 0);
        x.beginPath();
        x.rect(0, 0, HUC, 96);
        x.clip();
        f();
        x.restore();
      },
      d = (c, a, b, w, e) => {
        x.fillStyle = c;
        x.fillRect(a, b, w, e);
      };
    h(0, () => {
      x.fillStyle = R;
      x.beginPath();
      x.moveTo(0, 0);
      x.lineTo(128, 0);
      x.lineTo(90, 48);
      x.lineTo(128, 96);
      x.lineTo(0, 96);
      x.fill();
    });
    h(1, () => {
      for (let k = 0; k < 6; k++) d(k % 2 ? M : S, (k * HUC) / 6, 0, HUC / 6 + 1, 96);
    });
    h(2, () => {
      d(B, 0, 0, 64, 96);
      d(R, 64, 0, 64, 96);
    });
    h(3, () => {
      d(M, 0, 0, 128, 96);
      d(B, 34, 26, 60, 44);
    });
    h(4, () => d(S, 0, 0, 128, 96));
    h(5, () => {
      d(S, 0, 0, 128, 96);
      d(K, 64, 0, 64, 48);
      d(K, 0, 48, 64, 48);
    });
  });
  map.generateMipmaps = true;
  const g = new THREE.PlaneGeometry(1, 1, 14, 5);
  g.translate(0.5, 0, 0);
  const mal = new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.8 });
  mal.onBeforeCompile = (s) => {
    s.uniforms.uTime = U.uTime;
    s.uniforms.uNight = U.uNight;
    s.uniforms.uRuz = ruzgar;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
      attribute float aHucre; uniform float uTime; uniform float uRuz;
      float dalga(vec2 q, float f){ float g = mix(2.4, 4.6, uRuz); return q.x*(sin(q.x*7.2 - uTime*g + f)*.105 + sin(q.x*3.1 + q.y*2.3 - uTime*g*.61 + f*1.7)*.07); }`,
      )
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv.x = (vMapUv.x*.984 + .008 + aHucre)/6.;')
      .replace(
        '#include <beginnormal_vertex>',
        `float fz = aHucre*1.9 + instanceMatrix[3].y; float e1 = .02;
        vec3 objectNormal = normalize(vec3(-(dalga(position.xy+vec2(e1,0.),fz)-dalga(position.xy,fz))/e1, 0., 1.));`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = position; transformed.z += dalga(position.xy, fz);
        float sark = mix(.34, .06, smoothstep(0., .7, uRuz)); transformed.y -= position.x*position.x*sark; transformed.x *= 1. - sark*.25;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * (.06 + uNight*.42);');
  };
  mal.customProgramCacheKey = () => 'gemiSancak';
  return (_sancak = { g, mal });
}
function sancakMesh(d) {
  const { g, mal } = sancakOrtak(),
    y = new THREE.BufferGeometry();
  y.setIndex(g.index);
  for (const a of ['position', 'normal', 'uv']) y.setAttribute(a, g.attributes[a]);
  const huc = new THREE.InstancedBufferAttribute(new Float32Array(6), 1);
  y.setAttribute('aHucre', huc);
  y.boundingSphere = new THREE.Sphere(new THREE.Vector3(0.5, 0, 0), 0.95);
  const m = new THREE.InstancedMesh(y, mal, 6);
  m.count = 0;
  m.visible = false;
  m.castShadow = false;
  const M = new THREE.Matrix4(),
    e = new THREE.Euler(),
    q = new THREE.Quaternion(),
    p = new THREE.Vector3(),
    s = new THREE.Vector3(d.fw, d.fh, d.fw);
  m.kur = (liste) => {
    const l = (liste || []).filter((k) => SANCAK.includes(k)).slice(0, 6);
    m.count = l.length;
    m.visible = l.length > 0;
    l.forEach((k, i) => {
      const yan = i < 3 ? 1 : -1,
        sira = i % 3;
      huc.array[i] = SANCAK.indexOf(k);
      q.setFromEuler(e.set(0, Math.PI + 0.32 * yan, 0));
      p.set(d.x - 0.12, d.y - (sira + 0.5) * (d.fh + 0.28), d.z * yan);
      m.setMatrixAt(i, M.compose(p, q, s));
    });
    huc.needsUpdate = true;
    m.instanceMatrix.needsUpdate = true;
    m.boundingSphere = null;
    if (l.length) m.computeBoundingSphere();
  };
  return m;
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. GECE IŞIKLARI: toplamalı haleler (kameraya döner) ve güverte ışık havuzları, tek mesh
// ─────────────────────────────────────────────────────────────────────────────
function isikGeometrisi(l) {
  const n = l.length / 4,
    p = new Float32Array(n * 12),
    k = new Float32Array(n * 12),
    c = new Float32Array(n * 12),
    d = new Uint16Array(n * 6);
  for (let i = 0; i < n; i++) {
    const [v, r, hex, ek] = l.slice(i * 4, i * 4 + 4);
    _renk.set(hex);
    for (let j = 0; j < 4; j++) {
      const a = j === 0 || j === 3 ? -1 : 1,
        b = j < 2 ? -1 : 1,
        o = i * 12 + j * 3;
      p[o] = v.x + (ek === 1 || ek === 3 ? a * r : 0);
      p[o + 1] = v.y + (ek > 1 ? b * r : 0);
      p[o + 2] = v.z - (ek === 1 ? b * r : ek === 2 ? a * r : 0);
      k[o] = a;
      k[o + 1] = b;
      k[o + 2] = ek ? 0 : r;
      const g = ek ? 0.46 : 0.62;
      c[o] = _renk.r * g;
      c[o + 1] = _renk.g * g;
      c[o + 2] = _renk.b * g;
    }
    d.set(
      [0, 1, 2, 0, 2, 3].map((q) => q + i * 4),
      i * 6,
    );
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('aKose', new THREE.BufferAttribute(k, 3));
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setIndex(new THREE.BufferAttribute(d, 1));
  g.computeBoundingSphere();
  g.boundingSphere.radius += 4;
  return g;
}
let _isikMal;
const isikMalzemesi = () =>
  (_isikMal ??= new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uNight: U.uNight },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: true,
    side: THREE.DoubleSide,
    vertexShader: `attribute vec3 aKose; attribute vec3 color; varying vec2 vK; varying vec3 vC; varying float vH;
    #include <fog_pars_vertex>
    void main(){ vK=aKose.xy; vC=color; vH=step(.001,aKose.z);
      vec4 mvPosition=modelViewMatrix*vec4(position,1.); mvPosition.z+=aKose.z*.7; mvPosition.xy+=aKose.xy*aKose.z; gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
    }`,
    // hale: parlak çekirdek + geniş hafif saçılma; havuz: yumuşak kenarlı yayvan leke
    fragmentShader: `varying vec2 vK; varying vec3 vC; varying float vH; uniform float uNight;
    #include <fog_pars_fragment>
    void main(){ float r=min(1.,length(vK)), h=1.-r, q=1.-r*r; h=h*h*(.12+.88*h*h*h); vec3 c=vC*mix(q*q*.5,h,vH)*uNight; gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #ifdef USE_FOG
        c=gl_FragColor.rgb;
        #include <fog_fragment>
        gl_FragColor.rgb=c;   // toplamalı ışık: sis rengi eklenmez, yalnız söner
      #endif
    }`,
  }));

// ─────────────────────────────────────────────────────────────────────────────
// 8. GEMİ
// ─────────────────────────────────────────────────────────────────────────────
/** Sınıfın geometrisini önceden kurar (yükleme ekranında çağrılırsa ilk gemi takılma yapmaz). */
export function prewarmShip(cls) {
  sinifKur(cls);
}

export function createShip(cls, lineId = 0, name = '', seed = 1) {
  const S = sinifKur(cls),
    l = LINES[lineId],
    h = hatKaplamasi(lineId),
    group = new THREE.Group(),
    gv = GUVERTE[lineId];
  const renkler = [null, l.hex, l.ink, gv[0], gv[1]];
  S.renk[lineId] ??= { ana: boyaliKopya(S.geo, renkler), radar: boyaliKopya(S.radarGeo, renkler) };
  const ana = new THREE.Mesh(S.renk[lineId].ana, stdMat());
  ana.castShadow = ana.receiveShadow = true;
  const r = S.ctx.radar,
    radar = new THREE.Mesh(S.renk[lineId].radar, stdMat());
  radar.position.set(r.x, r.y1, 0);
  radar.rotation.y = seed % 6;
  const yazi = new THREE.Mesh(hatGeometrisi(S, h), h.mal),
    adMal = adMalzemesi(name || l.name, lineId, seed),
    adlar = new THREE.Mesh(adGeometrisi(S), adMal);
  yazi.receiveShadow = adlar.receiveShadow = true;
  const sancak = sancakMesh(S.ctx.direk),
    isik = new THREE.Mesh(S.isikGeo, isikMalzemesi());
  isik.visible = false;
  isik.renderOrder = 5;
  group.add(ana, radar, yazi, adlar, sancak, isik);
  group.name = 'gemi:' + cls;
  return {
    group,
    lay: S.lay,
    cls,
    len: S.lay.len,
    beam: S.lay.beam,
    moving: 0,
    moor: S.ctx.moor, // halat loçaları (yerel konumlar): deniz/rıhtım modülü halatı buradan çeker
    funnel: { x: S.ctx.baca.x, y: S.ctx.baca.y + S.ctx.baca.h * 0.62, r: Math.max(1.1, S.ctx.baca.h * 0.16) }, // baca ağzı
    bridge: S.ctx.kosk, // kaptan köşkü yeri (kamera için)
    update(dt, t, env) {
      radar.rotation.y += dt * 2.3;
      if (env) {
        ruzgar.value = env.wind ?? 0.4;
        isik.visible = env.night > 0.12;
      }
    },
    setFlags(l2) {
      sancak.kur(l2);
    },
    setMoving(v) {
      this.moving = v;
    },
    dispose() {
      group.removeFromParent();
      adMal.map.dispose();
      adMal.dispose();
      sancak.geometry.deleteAttribute('position');
      sancak.geometry.deleteAttribute('normal');
      sancak.geometry.deleteAttribute('uv');
      sancak.geometry.setIndex(null);
      sancak.geometry.dispose();
      sancak.dispose();
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 9. KÜÇÜK TEKNELER
// ─────────────────────────────────────────────────────────────────────────────

// Nokta dizisi boyunca yuvarlak boru (usturmaça, tarama borusu). Yumuşak normal, isteğe bağlı kapaklar
function boru(b, yol, r, seg = 8, kapak = true) {
  const n = yol.length,
    H = [],
    t = new THREE.Vector3(),
    s = new THREE.Vector3(),
    u = new THREE.Vector3(),
    yk = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < n; i++) {
    const a = yol[Math.max(0, i - 1)],
      c = yol[Math.min(n - 1, i + 1)],
      q = yol[i],
      R = Array.isArray(r) ? r[i] : r;
    t.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]).normalize();
    s.crossVectors(Math.abs(t.y) > 0.97 ? _w.set(1, 0, 0) : yk, t).normalize();
    u.crossVectors(t, s);
    const h = [];
    for (let k = 0; k <= seg; k++) {
      const w = (k / seg) * 6.283185,
        C = Math.cos(w),
        S = Math.sin(w),
        nx = s.x * C + u.x * S,
        ny = s.y * C + u.y * S,
        nz = s.z * C + u.z * S;
      h.push([
        [q[0] + nx * R, q[1] + ny * R, q[2] + nz * R],
        [nx, ny, nz],
      ]);
    }
    H.push(h);
  }
  for (let i = 0; i < n - 1; i++)
    for (let k = 0; k < seg; k++) {
      const A = H[i][k],
        B = H[i][k + 1],
        C = H[i + 1][k + 1],
        D = H[i + 1][k];
      b.tri(A[0], B[0], C[0], A[1], B[1], C[1]).tri(A[0], C[0], D[0], A[1], C[1], D[1]);
    }
  if (kapak)
    for (let k = 0; k < seg; k++) {
      b.tri(yol[0], H[0][k + 1][0], H[0][k][0]);
      b.tri(yol[n - 1], H[n - 1][k][0], H[n - 1][k + 1][0]);
    }
  return b;
}
const egri = (n, k) => new THREE.CatmullRomCurve3(n.map((q) => new THREE.Vector3(...q))).getPoints(k).map((q) => [q.x, q.y, q.z]);
// Lastik usturmaça (borda dışında asılı oto lastiği)
let _lastik;
function lastik(b, x, y, z, r, yon) {
  _lastik ??= new THREE.TorusGeometry(1, 0.36, 5, 10);
  b.boya('#1B2023', 0, 0.85);
  b.geo(_lastik, x, y, z + yon * r * 0.3, 0, 0, 0, [r, r, r * 0.9]);
}

// Küçük tekne gövdesi. o.ust(X): küpeşte üstü, o.gv(X): güverte kotu, o.kusak: [üstten uzaklık başı, sonu, renk] (dıştan içe sıralı)
function kucukTekne(b, o) {
  const F = tekneBicimi({ sint: 0.3, aP: 0.34, aH: 0.8, run: 0.42, tw: 0.8, kD: 1.3, xg: o.L / 2 - 0.4 * o.L, on: 0.05, ...o, Yb: o.ust(o.L / 2) }),
    { T, L } = F,
    n = o.ns ?? 26,
    X = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    X.push(-L / 2 + L * (t < 0.5 ? t * 1.04 : 1 - (1 - t) * lerp(0.96, (1 - t) * 2 * 0.96, smooth((t - 0.5) * 2))));
  }
  X[n] = L / 2;
  X.sort((p, q) => p - q);
  const renk =
      (h, r = 0.42) =>
      () =>
        b.boya(h, 0, r),
    ilk = o.kusak?.length ? o.kusak[0][0] : 0,
    nb = o.nb ?? 6;
  const satir = [-T, -0.95 * T, -0.7 * T, -0.35 * T, -0.04].map((y) => ({ y: () => y, boya: renk(o.zehir ?? PAL.antifoul, 0.6) }));
  satir[4].boya = renk(o.bot ?? PAL.boot, 0.5);
  if (o.yT > o.botY) throw new Error('aynalık su bandının altında başlamalı');
  for (const k of [0, 0.12, 0.4, 1]) {
    const y = lerp(o.yT, o.botY, k);
    if (k < 1) satir.push({ y: () => y, boya: renk(o.bot ?? PAL.boot, 0.5) });
  }
  for (let k = 0; k < nb; k++) satir.push({ y: (x) => lerp(o.botY, o.ust(x) - ilk, k / nb), boya: renk(o.govde) });
  (o.kusak ?? []).forEach((q, i, a) => {
    satir.push({ y: (x) => o.ust(x) - q[0], boya: renk(q[2]) });
    const sonraki = i + 1 < a.length ? a[i + 1][0] : 0;
    if (q[1] > sonraki + 0.001 || i === a.length - 1) satir.push({ y: (x) => o.ust(x) - q[1], boya: renk(o.govde) });
  });
  satir.push({ y: o.ust, boya: renk(o.govde) });
  tekneKur(b, F, X, satir);
  b.boya(o.guverteRenk, 0, 0.75);
  const Xg = X.map((x) => F.xAt(x, o.gv(x)));
  guverteKur(b, F, Xg, (x) => o.gv(x), 0.04);
  const p = o.pay ?? 0.14,
    ic = (x, y) => Math.max(0, F.b(x, y) - p);
  for (let i = 0; i < X.length - 1; i++)
    for (const s of [1, -1]) {
      const y0 = o.ust(X[i]),
        y1 = o.ust(X[i + 1]),
        g0 = o.gv(X[i]),
        g1 = o.gv(X[i + 1]);
      if (y0 - g0 < 0.06) continue;
      const xA = F.xAt(X[i], y0),
        xB = F.xAt(X[i + 1], y1),
        xa = F.xAt(X[i], g0),
        xb = F.xAt(X[i + 1], g1);
      const P = [xA, y0 + 0.01, s * ic(xA, y0)],
        Q = [xB, y1 + 0.01, s * ic(xB, y1)],
        O = [xA, y0 + 0.01, s * F.b(xA, y0)],
        R = [xB, y1 + 0.01, s * F.b(xB, y1)],
        u = [xa, g0, s * ic(xa, g0)],
        v = [xb, g1, s * ic(xb, g1)];
      b.boya(o.ic ?? BEYAZ, 0, 0.6);
      s > 0 ? b.quad(v, u, P, Q) : b.quad(u, v, Q, P);
      b.boya(o.pervaz ?? BEYAZ, 0, 0.5);
      s > 0 ? b.quad(O, R, Q, P) : b.quad(R, O, P, Q);
    }
  {
    const x = -L / 2,
      y = o.ust(x),
      g = o.gv(x),
      z = F.b(x, y),
      zz = z - p;
    if (y - g > 0.06) {
      b.boya(o.ic ?? BEYAZ, 0, 0.6);
      b.quad([x + p, g, zz], [x + p, g, -zz], [x + p, y, -zz], [x + p, y, zz]);
      b.boya(o.pervaz ?? BEYAZ, 0, 0.5);
      b.quad([x, y + 0.01, z], [x + p, y + 0.01, zz], [x + p, y + 0.01, -zz], [x, y + 0.01, -z]);
    }
  }
  return F;
}

// Ortak sarmalayıcı: gövde salınımı (dalga), gece ışıkları, isteğe bağlı radar ve ek parçalar
const _kucuk = {};
const kucukGeo = (ad, kur) =>
  (_kucuk[ad] ??= (() => {
    const b = new Kurucu(14000),
      ek = kur(b) || {};
    return { geo: b.build(), isik: b.isik.length ? isikGeometrisi(b.isik) : null, ...ek };
  })());
function kucukSar(S, len, beam, sal = 1) {
  const group = new THREE.Group(),
    ic = new THREE.Group(),
    ana = new THREE.Mesh(S.geo, stdMat());
  ana.castShadow = ana.receiveShadow = true;
  ic.add(ana);
  group.add(ic);
  let radar = null,
    isik = null;
  const faz = Math.random() * 6.28;
  if (S.radar) {
    radar = new THREE.Mesh(S.radarGeo, stdMat());
    radar.position.copy(S.radar);
    ic.add(radar);
  }
  if (S.yazi) {
    const y = new THREE.Mesh(S.yazi, S.yaziMal);
    ic.add(y);
  }
  if (S.isik) {
    isik = new THREE.Mesh(S.isik, isikMalzemesi());
    isik.visible = false;
    isik.renderOrder = 5;
    ic.add(isik);
  }
  return {
    group,
    len,
    beam,
    body: ic,
    update(dt, t, env) {
      const r = env?.wind ?? 0.3;
      ic.rotation.x = Math.sin(t * 1.1 + faz) * 0.022 * sal * (0.4 + r);
      ic.rotation.z = Math.sin(t * 0.83 + faz * 1.7) * 0.014 * sal * (0.4 + r);
      ic.position.y = Math.sin(t * 0.9 + faz * 0.6) * 0.1 * sal * (0.3 + r);
      if (radar) radar.rotation.y += dt * 2.8;
      if (isik) isik.visible = env ? env.night > 0.12 : false;
    },
    dispose() {
      group.removeFromParent();
    },
  };
}
const kucukRadar = (g) => {
  const b = new Kurucu(200);
  b.boya(BEYAZ, 0, 0.4);
  b.box(0.2, 0.18, g, 0, 0, 0, 0.05);
  return b.build();
};

// Püskürtme: balistik yörüngede savrulan yumuşak parçacıklar (tek çizim). Yerel +X yönünde fırlar.
function puskurtme(renk, hiz, aci, sure, kalin) {
  const n = 420,
    k = new Float32Array(n * 12),
    a = new Float32Array(n * 12),
    d = new Uint16Array(n * 6),
    R = rng(91);
  for (let i = 0; i < n; i++) {
    const f = R(),
      x = R() * 2 - 1,
      y = R() * 2 - 1,
      w = R();
    for (let j = 0; j < 4; j++) {
      const o = i * 12 + j * 3;
      k[o] = j === 0 || j === 3 ? -1 : 1;
      k[o + 1] = j < 2 ? -1 : 1;
      k[o + 2] = f;
      a[o] = x;
      a[o + 1] = y;
      a[o + 2] = w;
    }
    d.set(
      [0, 1, 2, 0, 2, 3].map((q) => q + i * 4),
      i * 6,
    );
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(k, 3));
  g.setAttribute('aRas', new THREE.BufferAttribute(a, 3));
  g.setIndex(new THREE.BufferAttribute(d, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTime: U.uTime,
      uNight: U.uNight,
      uGuc: { value: 0 },
      uRenk: { value: new THREE.Color(renk) },
      uHiz: { value: new THREE.Vector2(Math.cos(aci) * hiz, Math.sin(aci) * hiz) },
      uSure: { value: sure },
      uKalin: { value: kalin },
    },
    transparent: true,
    depthWrite: false,
    fog: true,
    vertexShader: `#include <fog_pars_vertex>
      attribute vec3 aRas; uniform float uTime,uGuc,uSure,uKalin; uniform vec2 uHiz; varying vec2 vK; varying float vS;
      void main(){ float s=fract(position.z+uTime/uSure*(.92+.16*aRas.z)), t=s*uSure; vec2 v=uHiz*(.55+.45*uGuc)*(1.+aRas.z*.05);
        vec3 p=vec3(v.x*t, v.y*t-4.905*t*t, 0.); p+=vec3(aRas.x*.5, aRas.y*.7, aRas.x)*uKalin*(.12+s*1.5); vK=position.xy; vS=s;
        vec4 mvPosition=modelViewMatrix*vec4(p,1.); mvPosition.xy+=position.xy*uKalin*(.32+s*1.35)*(.7+.6*aRas.z); gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: `#include <fog_pars_fragment>
      uniform float uNight,uGuc; uniform vec3 uRenk; varying vec2 vK; varying float vS;
      void main(){ float r=length(vK); float a=smoothstep(1.,.15,r)*mix(.62,.2,vS)*smoothstep(1.,.86,vS)*smoothstep(0.,.25,uGuc); if(a<.004) discard; gl_FragColor=vec4(uRenk*mix(1.,.16,uNight)*(1.-.12*r),a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
      }`,
  });
  const q = new THREE.Mesh(g, m);
  q.frustumCulled = false;
  q.visible = false;
  q.renderOrder = 4;
  q.guc = (v) => {
    m.uniforms.uGuc.value = v;
    q.visible = v > 0.01;
  };
  return q;
}

/** Römorkör: 31 m, tıknaz gövde, baş usturmaçası, 360° camlı kaptan köşkü, çift baca, yangın monitörleri. setSpray(0..1): su kemeri selamı */
export function createTug(color = PAL.brand) {
  const L = 31,
    B = 12;
  const S = kucukGeo('tug' + color, (b) => {
    const gv = (x) => 1.55 + 2.0 * smooth((x + 1) / 17),
      F = kucukTekne(b, {
        L,
        B,
        T: 3.9,
        D: 2.4,
        yT: 0.1,
        botY: 0.55,
        rake: 1.7,
        giris: [0.5, 0.36],
        nu: [2.2, 2.7],
        mu: [1.7, 2.5],
        tw: 0.84,
        run: 0.36,
        aP: 0.25,
        sint: 0.2,
        ust: (x) => gv(x) + lerp(0.75, 1.15, smooth((x + 4) / 12)),
        gv,
        govde: color,
        kusak: [[0.42, 0.2, BEYAZ]],
        ic: BEYAZ,
        pervaz: '#262D31',
        guverteRenk: '#3F6F60',
        ns: 34,
      });
    const kenar = (x, dy, d = 0) => {
      const y = gv(x) + dy,
        X = F.xAt(x, y);
      return [X, y, F.b(X, y) + d];
    };
    // usturmaçalar: başta kalın çift silindir, bordada D profil, kıçta silindir
    b.boya('#1B2023', 0, 0.82);
    const bas = (dy, r, x0) => {
      const P = [];
      for (let i = 0; i <= 14; i++) P.push(kenar(lerp(x0, L / 2 - 0.02, 1 - (1 - i / 14) ** 2), dy, r * 0.45));
      const Q = P.map((q) => [q[0], q[1], -q[2]]).reverse();
      boru(b, [...P.slice(0, -1), [P[14][0] + r * 0.5, P[14][1], 0], ...Q.slice(1)], r, 9);
    };
    bas(0.62, 0.62, 5);
    bas(-0.55, 0.42, 7);
    for (const e of [1, -1]) {
      const P = [];
      for (let i = 0; i <= 10; i++) {
        const q = kenar(lerp(-L / 2 + 0.2, 5.4, i / 10), 0.1, 0.12);
        P.push([q[0], q[1], e * q[2]]);
      }
      boru(b, P, 0.3, 6);
      for (const x of [-11, -7.4, -3.8, -0.2]) {
        const q = kenar(x, -0.35, 0.1);
        lastik(b, q[0], q[1], e * q[2], 0.72, e);
      }
    }
    for (let i = -4; i <= 4; i++) {
      const x = L / 2 - 0.5 - Math.abs(i) * Math.abs(i) * 0.16,
        q = kenar(x, 0, 0);
      b.boya('#1B2023', 0, 0.82);
      b.box(0.55, 2.1, 0.7, q[0] - 0.15 + (i === 0 ? 0.25 : 0), gv(x) - 0.55, i === 0 ? 0 : Math.sign(i) * q[2]);
    }
    {
      const z = F.b(-L / 2, 1.8);
      boru(
        b,
        [
          [-L / 2 - 0.15, 1.7, -z],
          [-L / 2 - 0.3, 1.7, 0],
          [-L / 2 - 0.15, 1.7, z],
        ],
        0.45,
        8,
      );
    }
    // güverte evi ve kaptan köşkü
    const y0 = 2.0,
      y1 = 5.0;
    b.boya(BEYAZ, 0, 0.42);
    b.box(10.5, y1 - y0 + 0.8, 6.6, 0.9, (y0 + y1) / 2 - 0.4, 0, 0.35);
    b.boya(color, 0, 0.42);
    b.box(10.56, 0.4, 6.66, 0.9, 4.3, 0);
    b.cam([-3.8, 2.6, 3.32], [5.6, 2.6, 3.32], [5.6, 4.0, 3.32], [-3.8, 4.0, 3.32], 5, 1, { w: 0.4, h: 0.55, tohum: 3 });
    b.cam([5.6, 2.6, -3.32], [-3.8, 2.6, -3.32], [-3.8, 4.0, -3.32], [5.6, 4.0, -3.32], 5, 1, { w: 0.4, h: 0.55, tohum: 4 });
    b.cam([6.16, 2.7, 2.6], [6.16, 2.7, -2.6], [6.16, 4.05, -2.6], [6.16, 4.05, 2.6], 4, 1, { w: 0.4, h: 0.55, tohum: 6 });
    b.boya('#5B6B70', 0, 0.5);
    b.box(0.08, 1.7, 0.85, -4.36, 2.75, 0);
    b.boya(KENAR, 0, 0.5);
    b.box(11.6, 0.16, 7.8, 0.9, y1, 0);
    b.boya(BEYAZ, 0, 0.5);
    b.korkuluk(
      [
        [6.4, y1 + 0.08, 3.75],
        [-4.7, y1 + 0.08, 3.75],
        [-4.7, y1 + 0.08, -3.75],
        [6.4, y1 + 0.08, -3.75],
        [6.4, y1 + 0.08, 3.75],
      ],
      0.95,
      0.08,
      1.6,
    );
    const K = { oran: 1, e: 0.55, w: 0.86, h: 0.84 };
    b.boya(BEYAZ, 0, 0.42);
    b.yamuk(-0.6, 4.8, -2.35, 2.35, y1 + 0.08, y1 + 0.95, 0, 0, 0, false);
    const m = b.yamuk(-0.6, 4.8, -2.35, 2.35, y1 + 0.95, y1 + 2.45, 0.55, 0.25, 0.35, false);
    b.yamuk(-0.85, 5.35, -2.7, 2.7, y1 + 2.45, y1 + 2.75);
    b.cam(...m.on, 4, 1, K);
    b.cam(...m.sag, 5, 1, K);
    b.cam(...m.sol, 5, 1, K);
    b.cam(...m.arka, 4, 1, K);
    b.boya(color, 0, 0.42);
    b.box(6.9, 0.26, 6.1, 2.25, y1 + 2.85, 0, 0.1);
    b.boya(BEYAZ, 0, 0.45);
    b.korkuluk(
      [
        [4.9, y1 + 2.98, 2.5],
        [-0.4, y1 + 2.98, 2.5],
        [-0.4, y1 + 2.98, -2.5],
        [4.9, y1 + 2.98, -2.5],
      ],
      0.8,
      0.07,
      1.6,
    );
    // direk, monitörler (yangın topu), fenerler
    const yR = y1 + 2.98;
    b.beam([0.8, yR, -0.7], [0.6, yR + 4.6, 0], 0.2);
    b.beam([0.8, yR, 0.7], [0.6, yR + 4.6, 0], 0.2);
    b.beam([-0.6, yR, 0], [0.6, yR + 4.6, 0], 0.2);
    b.box(0.9, 0.1, 2.4, 0.7, yR + 2.4, 0);
    b.box(0.12, 0.12, 2.8, 0.6, yR + 3.8, 0);
    b.cubuk([0.6, yR + 4.5, 0], [0.6, yR + 6, 0], 0.07, 3);
    b.boya(PAL.safety, 0, 0.4);
    for (const e of [-1, 1]) {
      b.sil(0.2, 0.2, 0.6, 4.1, yR - 0.1, e * 1.9, 8);
      b.push(4.1, yR + 0.7, e * 1.9, 0, 0, 0.55);
      b.beam([-0.4, 0, 0], [1.5, 0, 0], 0.28, true, 0.2);
      b.pop();
    }
    b.lamba(0.75, yR + 4.75, 0, '#FFFFFF', 0.24, 2.4, 8);
    b.lamba(0.75, yR + 3.55, 0.9, '#FF3B25', 0.18, 0, 6);
    b.lamba(3, y1 + 2.6, 2.95, '#25FF7A', 0.24, 1.6, 7);
    b.lamba(3, y1 + 2.6, -2.95, '#FF3322', 0.24, 1.6, 7);
    b.lamba(-0.95, y1 + 2.6, 1.6, '#FFF1D6', 0.26, 2.6, 7);
    b.lamba(-0.95, y1 + 2.6, -1.6, '#FFF1D6', 0.26, 2.6, 7);
    b.lamba(5.6, y1 + 2.65, 0, '#FFF1D6', 0.26, 2.6, 7);
    b.havuz(-9.5, gv(-9.5) + 0.06, 0, 5, '#FFDFA8');
    b.havuz(9.4, gv(9.4) + 0.12, 0, 3.6, '#FFDFA8');
    // çift baca
    for (const e of [-1, 1]) {
      baca(b, -3.2, y1 + 0.05, e * 2.4, 2.3, 1.7, 3.7, 2);
    }
    // çekme vinci (baş), çeki babası, kıç vinç ve kanca
    b.push(8.2, gv(8.2), 0);
    irgat(b, 0, 0, 0.3, 1.15);
    b.pop();
    b.boya('#2C3438', 0, 0.5, 0.3);
    b.beam([11.2, gv(11.2), -1.1], [11.2, gv(11.2) + 1.3, -1.1], 0.4, true);
    b.beam([11.2, gv(11.2), 1.1], [11.2, gv(11.2) + 1.3, 1.1], 0.4, true);
    b.beam([11.2, gv(11.2) + 1.2, -1.3], [11.2, gv(11.2) + 1.2, 1.3], 0.42, true);
    b.push(-6.6, gv(-6.6), 0);
    irgat(b, 0, 0, 0.3, 1);
    b.pop();
    b.boya(SARI, 0, 0.5);
    boru(
      b,
      [
        [-10.4, 1.5, -3.6],
        [-10.4, 3.4, -3.3],
        [-10.4, 4.0, -2],
        [-10.4, 4.1, 0],
        [-10.4, 4.0, 2],
        [-10.4, 3.4, 3.3],
        [-10.4, 1.5, 3.6],
      ],
      0.2,
      7,
    );
    baba(b, -13, 1.57, 2.8, 0, 0.8);
    baba(b, -13, 1.57, -2.8, 0, 0.8);
    b.boya('#D9D3BE', 0, 0.9);
    boru(
      b,
      [
        [8.8, gv(8) + 1.4, 0.1],
        [11.2, gv(11.2) + 0.95, 0.1],
      ],
      0.13,
      5,
      false,
    );
    b.boya(CANKURTARAN, 0, 0.5);
    for (const e of [-1, 1]) b.tambur(0.34, 0.9, 5.5, y1 + 0.5, e * 2.9, 8);
    return { radar: new THREE.Vector3(1.15, yR + 2.65, 0), radarGeo: kucukRadar(1.9), ates: [4.1 + 1.3, yR + 1.5, 1.9] };
  });
  // baca() ve gövde renk yuvası: römorkörde yuva 1 doğrudan verilen renge boyanır
  S.boyali ??= boyaliKopya(S.geo, [null, color]);
  const T = kucukSar({ ...S, geo: S.boyali }, L, B),
    su = [];
  T.setSpray = (v) => {
    if (!su.length)
      for (const e of [-1, 1]) {
        const q = puskurtme('#EAF5F7', 21, 0.95, 3.4, 0.75);
        q.position.set(S.ates[0], S.ates[1], e * S.ates[2]);
        q.rotation.y = -e * 0.35;
        T.body.add(q);
        su.push(q);
      }
    for (const q of su) q.guc(v);
  };
  const d0 = T.dispose;
  T.dispose = () => {
    d0();
    for (const q of su) {
      q.geometry.dispose();
      q.material.dispose();
    }
  };
  return T;
}

/** Kılavuz botu: 16 m, siyah gövde, turuncu köşk, iki yanda PILOT yazısı */
export function createPilotBoat() {
  const L = 16.5,
    B = 5.2,
    T = 1.5;
  const S = kucukGeo('pilot', (b) => {
    const gv = (x) => 1.25 + 0.75 * smooth((x + 1) / 9.5),
      F = kucukTekne(b, {
        L,
        B,
        T,
        D: 1.7,
        yT: -0.1,
        botY: 0.3,
        rake: 2.6,
        giris: [0.62, 0.5],
        nu: [1.8, 2.3],
        mu: [1.2, 1.9],
        tw: 0.9,
        run: 0.3,
        ust: (x) => gv(x) + 0.22,
        gv,
        govde: '#1E262B',
        bot: '#D9261C',
        kusak: [[0.3, 0.02, '#F26A1B']],
        ic: '#F26A1B',
        pervaz: '#1B2023',
        guverteRenk: '#59656A',
        ns: 26,
        nb: 4,
      });
    b.boya('#15191B', 0, 0.85);
    for (const e of [1, -1]) {
      const P = [];
      for (let i = 0; i <= 14; i++) {
        const x = lerp(-L / 2 + 0.1, L / 2 - 0.05, i / 14),
          y = gv(x) - 0.02,
          X = F.xAt(x, y);
        P.push([X, y, e * (F.b(X, y) + 0.08)]);
      }
      P.push([L / 2 + 0.1, gv(L / 2) - 0.02, 0]);
      boru(b, P, 0.19, 6);
    }
    const O = '#F26A1B',
      K = { oran: 1, e: 0.5, w: 0.84, h: 0.82 };
    b.boya(O, 0, 0.4);
    b.yamuk(-4.6, 3.6, -1.75, 1.75, 1.15, 2.65, -1.0, 0, -0.12);
    const m = b.yamuk(-2.6, 2.45, -1.6, 1.6, 2.65, 3.85, -0.95, -0.1, -0.18, false);
    b.yamuk(-2.5, 1.5, -1.42, 1.42, 3.85, 4.0);
    b.cam(...m.on, 3, 1, K);
    b.cam(...m.sag, 4, 1, K);
    b.cam(...m.sol, 4, 1, K);
    b.cam(...m.arka, 2, 1, K);
    b.boya(O, 0, 0.4);
    b.box(4.6, 0.14, 3.2, -0.55, 4.06, 0, 0.05);
    b.boya(BEYAZ, 0, 0.4);
    b.beam([-1.9, 4.1, -1.2], [-2.3, 5.5, -0.5], 0.13);
    b.beam([-1.9, 4.1, 1.2], [-2.3, 5.5, 0.5], 0.13);
    b.box(0.5, 0.1, 1.7, -2.2, 5.5, 0);
    b.cubuk([-2.3, 5.5, 0], [-2.3, 7.3, 0], 0.07, 3);
    b.cubuk([-2.3, 5.5, 0.7], [-2.6, 7.6, 0.7], 0.05, 3);
    b.cubuk([-2.3, 5.5, -0.7], [-2.6, 7.6, -0.7], 0.05, 3);
    b.boya(BEYAZ, 0, 0.45);
    for (const e of [1, -1])
      b.korkuluk(
        [
          [-4.4, 1.4, e * 2.15],
          [0, 1.45, e * 2.2],
          [4, 1.75, e * 1.85],
          [6.6, 2.0, e * 0.95],
        ],
        0.95,
        0.07,
        1.5,
      );
    b.korkuluk(
      [
        [-2.3, 4.12, 1.1],
        [0.9, 4.12, 1.1],
      ],
      0.4,
      0.06,
      1,
    );
    b.korkuluk(
      [
        [-2.3, 4.12, -1.1],
        [0.9, 4.12, -1.1],
      ],
      0.4,
      0.06,
      1,
    );
    b.boya(CANKURTARAN, 0, 0.5);
    b.tambur(0.3, 0.8, -3.6, 3.0, 0.9, 8);
    b.boya('#3A4347', 0, 0.6);
    b.kut(1.4, 0.5, 1.6, -6.4, 1.26, 0, 0.1);
    b.boya('#101518', 0, 0.6, 0.2);
    for (const e of [-0.8, 0.8]) b.kut(0.8, 1.0, 0.6, -L / 2 - 0.3, 0.1, e, 0.1);
    b.lamba(-2.3, 7.35, 0, '#FFFFFF', 0.22, 2.2, 8);
    b.lamba(-2.3, 6.9, 0, '#FF3322', 0.22, 1.8, 8);
    b.lamba(1.3, 4.2, 0, '#FFF1D6', 0.22, 2, 7);
    b.lamba(0.5, 3.95, 1.55, '#25FF7A', 0.16, 1.1, 7);
    b.lamba(0.5, 3.95, -1.55, '#FF3322', 0.16, 1.1, 7);
    b.havuz(-6, 1.3, 0, 2.2);
    const k = new Kaplama(512, 128),
      n = -0.04;
    for (const e of [1, -1]) k.duz(-1.5, 1.95, e * (1.75 + n + 0.07), 3.9, 0.98, e > 0 ? 0 : Math.PI, [0, 0, 512, 128]);
    k.yama((s, t) => [lerp(0.6, -1.9, t) + 0, 4.15, lerp(-1.05, 1.05, s) * -1], 1, 1, [0, 0, 512, 128]);
    const mal = kaplamaMalzemesi(
      dokuYap(512, 128, (x) => {
        x.fillStyle = '#fff';
        yaz(x, 'PILOT', 256, 104, 112, { ara: 0.1, hiza: 0.5, enCok: 500, kalin: 900 });
      }),
    );
    return { yazi: k.build(), yaziMal: mal, radar: new THREE.Vector3(-2.15, 5.72, 0), radarGeo: kucukRadar(1.5) };
  });
  return kucukSar(S, L, B, 1.5);
}

/** Balıkçı: 12 m ahşap taka. Yüksek baş, kıçta köşk, ağ yığını, serenli direk; tohuma göre renk */
const TAKA = [
  ['#F7F5EF', '#1F6FB5', '#D8362F', '#1F6FB5'],
  ['#1E78B8', '#F7F5EF', '#F2B417', '#F7F5EF'],
  ['#2C9A57', '#F7F5EF', '#D8362F', '#F7F5EF'],
  ['#F7F5EF', '#D8362F', '#17365C', '#2C9A57'],
  ['#D8362F', '#F7F5EF', '#1F6FB5', '#F7F5EF'],
  ['#F4B619', '#17365C', '#D8362F', '#F7F5EF'],
  ['#F7F5EF', '#149AA0', '#F0781E', '#F4B619'],
];
export function createFishingBoat(seed = 1) {
  const v = Math.abs(seed | 0) % TAKA.length,
    L = 12.5,
    B = 4.4;
  const S = kucukGeo('taka' + v, (b) => {
    const [govde, k1, k2, kosk] = TAKA[v],
      ust = (x) => {
        const t = x / (L / 2);
        return 1.25 + (t > 0 ? 1.45 * Math.pow(t, 2.2) : 0.55 * t * t);
      },
      gv = (x) => ust(x) - 0.55;
    const F = kucukTekne(b, {
      L,
      B,
      T: 1.15,
      D: 1.6,
      yT: 0.02,
      botY: 0.2,
      rake: 1.5,
      giris: [0.5, 0.46],
      nu: [1.9, 2.3],
      mu: [1.4, 1.9],
      tw: 0.74,
      run: 0.4,
      ust,
      gv,
      govde,
      zehir: PAL.antifoul,
      bot: k2,
      kusak: [
        [0.5, 0.34, k1],
        [0.18, 0.02, k2],
      ],
      ic: '#E9E2CF',
      pervaz: k1,
      guverteRenk: '#C9A877',
      ns: 24,
      nb: 4,
      pay: 0.12,
    });
    b.boya(k2, 0, 0.5);
    b.beam([F.xs(0.4) - 0.02, 0.3, 0], [L / 2 + 0.06, ust(L / 2) + 0.5, 0], 0.2); // bodoslama
    // köşk
    const yg = gv(-3);
    b.boya(kosk, 0, 0.5);
    b.box(2.7, 1.9, 2.1, -2.9, yg + 0.95, 0, 0.08);
    const xf = -1.55,
      K = { oran: 0.9, e: 0.6, w: 0.74, h: 0.8 };
    b.cam([xf, yg + 1.0, 1], [xf, yg + 1.0, -1], [xf, yg + 1.75, -1], [xf, yg + 1.75, 1], 3, 1, K);
    b.cam([-4.1, yg + 1.0, 1.05], [-1.7, yg + 1.0, 1.05], [-1.7, yg + 1.75, 1.05], [-4.1, yg + 1.75, 1.05], 3, 1, K);
    b.cam([-1.7, yg + 1.0, -1.05], [-4.1, yg + 1.0, -1.05], [-4.1, yg + 1.75, -1.05], [-1.7, yg + 1.75, -1.05], 3, 1, K);
    b.boya(k1, 0, 0.5);
    b.box(3.2, 0.14, 2.6, -2.85, yg + 1.97, 0, 0.05);
    b.boya('#2C3438', 0, 0.6);
    b.sil(0.12, 0.12, 1.0, -3.9, yg + 2, 0.7, 7);
    // direk, seren, halatlar
    b.boya('#A9783F', 0, 0.6);
    const ym = gv(1.4);
    b.beam([1.4, ym, 0], [1.4, ym + 5.2, 0], 0.2, true);
    b.beam([1.4, ym + 1.6, 0], [-1.2, ym + 3.9, 0], 0.14, true);
    b.boya('#4A5357', 0, 0.8);
    b.cubuk([1.4, ym + 5.1, 0], [L / 2 - 0.1, ust(L / 2) + 0.4, 0], 0.04, 3);
    b.cubuk([1.4, ym + 5.1, 0], [-1.2, ym + 3.9, 0], 0.04, 3);
    for (const e of [1, -1]) b.cubuk([1.4, ym + 4.8, 0], [0.9, ust(0.9), e * F.b(0.9, 1.2)], 0.04, 3);
    // tente ve flama
    b.boya(k2, 0, 0.7);
    b.quad([1.4, ym + 5.2, 0.01], [0.3, ym + 5.0, 0.01], [0.3, ym + 4.7, 0.01], [1.4, ym + 4.6, 0.01]).quad(
      [1.4, ym + 4.6, -0.01],
      [0.3, ym + 4.7, -0.01],
      [0.3, ym + 5.0, -0.01],
      [1.4, ym + 5.2, -0.01],
    );
    // ağ yığını + mantarlar, kasalar, şamandıralar
    const R = rng(v * 31 + 7),
      ag = new THREE.SphereGeometry(1, 20, 8, 0, 6.2832, 0, Math.PI / 2),
      q = ag.attributes.position;
    for (let i = 0; i < q.count; i++) {
      const g = 1 + Math.sin(q.getX(i) * 7 + v) * 0.09 + Math.cos(q.getZ(i) * 8) * 0.09;
      q.setXYZ(i, q.getX(i) * g, q.getY(i) * g, q.getZ(i) * g);
    }
    ag.computeVertexNormals();
    b.boya(['#2F8F86', '#2D5F9E', '#3E9A5B', '#D9772B'][v % 4], 0, 0.95);
    b.geo(ag, 3.1, gv(3) + 0.02, 0.15, 0, 0.3, 0, [1.25, 0.85, 1.1]);
    b.boya(['#D9772B', '#2F8F86'][v % 2], 0, 0.95);
    b.geo(ag, 4.3, gv(4.2), -0.2, 0, 1, 0, [0.7, 0.55, 0.7]);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.28;
      b.boya(i % 3 ? '#F6E9C8' : '#E33B2E', 0, 0.6);
      b.box(0.2, 0.16, 0.16, 3.1 + Math.cos(a) * 1.15, gv(3.1) + 0.28 + R() * 0.18, 0.15 + Math.sin(a) * 1.0);
    }
    for (let i = 0; i < 4; i++) {
      b.boya(['#1F6FB5', '#F4B619', '#F7F5EF', '#2C9A57'][(i + v) % 4], 0, 0.6);
      b.kut(0.75, 0.3, 0.5, -0.6 + (i % 2) * 0.85, gv(0) + 0.02 + (i > 1 ? 0.31 : 0), i > 1 ? 0.5 : 0.55, 0.03);
    }
    b.boya('#F0781E', 0, 0.5);
    for (const e of [1, -1]) for (const x of [-3, 0, 2.8]) b.kure(0.24, x, 0.75, e * (F.b(x, 0.75) + 0.18), 7, 5);
    b.lamba(1.4, ym + 5.3, 0, '#FFF1D6', 0.16, 1.8, 7);
    b.lamba(-1.5, yg + 1.85, 0, PAL.lamp, 0.14, 1.6, 6);
    b.havuz(1.6, gv(1.6) + 0.1, 0, 1.8);
  });
  return kucukSar(S, L, B, 1.9);
}

/** Yelkenli yat: 14 m beyaz gövde, ana yelken ve cenova; tohuma göre şerit rengi */
export function createSailboat(seed = 1) {
  const v = Math.abs(seed | 0) % 5,
    L = 14,
    B = 4;
  const S = kucukGeo('yelken' + v, (b) => {
    const k = ['#17365C', '#D8362F', '#149AA0', '#F0781E', '#6C3FA6'][v],
      ust = (x) => 1.05 + 0.4 * Math.pow(clamp((x + L / 2) / L), 2),
      gv = (x) => ust(x) - 0.06;
    const F = kucukTekne(b, {
      L,
      B,
      T: 0.75,
      D: 1.2,
      yT: 0.12,
      botY: 0.22,
      rake: 1.0,
      giris: [0.68, 0.62],
      nu: [1.75, 2.0],
      mu: [1.15, 1.4],
      tw: 0.72,
      run: 0.5,
      sint: 0.42,
      aP: 0.42,
      ust,
      gv,
      govde: '#FBFBF8',
      bot: k,
      zehir: '#17365C',
      kusak: [[0.32, 0.2, k]],
      pervaz: '#D8B98A',
      guverteRenk: '#DDBE8E',
      ns: 26,
      nb: 4,
    });
    b.boya('#17365C', 0, 0.5);
    b.yamuk(-0.9, 1.1, -0.12, 0.12, -2.6, -0.6, 0.5, -0.2, 0);
    b.yamuk(-6.1, -5.5, -0.06, 0.06, -1.7, 0);
    b.boya('#FBFBF8', 0, 0.4);
    b.push(0.3, gv(0) - 0.1, 0);
    const m = b.yamuk(-2.3, 2.6, -1.05, 1.05, 0, 0.72, -0.9, -0.1, -0.2);
    b.cam(...m.sag, 3, 1, { w: 0.7, h: 0.4, oran: 1 });
    b.cam(...m.sol, 3, 1, { w: 0.7, h: 0.4, oran: 1 });
    b.pop();
    b.boya('#8C6A43', 0, 0.7);
    b.box(2.6, 0.1, 1.5, -4, gv(-4) + 0.04, 0);
    b.boya('#B9C2C4', 0, 0.3, 0.8);
    b.push(-4.9, gv(-4.9) + 0.75, 0, 0, 0, 0.2);
    b.cyl(0.5, 0.5, 0.06, 0, 0, 0, 14);
    b.pop();
    // direk, bumba, çarmıklar
    const xm = 0.9,
      ym = gv(1),
      H = 17;
    b.boya('#DDE2E2', 0, 0.35, 0.6);
    b.beam([xm, ym, 0], [xm, ym + H, 0], 0.2, true, 0.16);
    b.beam([xm, ym + 1.9, 0], [xm - 5.3, ym + 1.75, 0.75], 0.17, true);
    b.beam([xm, ym + H * 0.55, -0.95], [xm, ym + H * 0.55, 0.95], 0.09);
    b.boya('#8E989A', 0, 0.5, 0.5);
    for (const e of [1, -1]) {
      b.cubuk([xm - 0.15, ust(0), e * 1.85], [xm, ym + H * 0.55, e * 0.95], 0.04, 3);
      b.cubuk([xm, ym + H * 0.55, e * 0.95], [xm, ym + H * 0.98, 0], 0.04, 3);
    }
    b.cubuk([L / 2 - 0.15, ust(L / 2), 0], [xm, ym + H * 0.97, 0], 0.04, 3);
    b.cubuk([-L / 2 + 0.15, ust(-L / 2), 0], [xm, ym + H, 0], 0.04, 3);
    b.korkuluk(
      [
        [5.6, gv(5.6), 1.0],
        [2, gv(2), 1.8],
        [-2.5, gv(-2.5), 1.9],
        [-6.5, gv(-6.5), 1.5],
      ],
      0.6,
      0.045,
      1.9,
    );
    b.korkuluk(
      [
        [5.6, gv(5.6), -1.0],
        [2, gv(2), -1.8],
        [-2.5, gv(-2.5), -1.9],
        [-6.5, gv(-6.5), -1.5],
      ],
      0.6,
      0.045,
      1.9,
    );
    // yelkenler: iki yüzlü, karınlı yüzeyler. f(u,h): u orsa→güngörmez, h alt→üst
    const yelken = (f, nx, ny, renk) => {
      const G = [];
      for (let j = 0; j <= ny; j++) {
        const s = [];
        for (let i = 0; i <= nx; i++) s.push(f(i / nx, j / ny));
        G.push(s);
      }
      b.boya(renk, 0, 0.85);
      b.loft(G);
      b.loft(G, { flip: true });
    };
    yelken(
      (u, h) => {
        const w = 5.0 * Math.pow(1 - h, 0.78) + 0.12,
          x = xm - 0.14 - u * w;
        return [x, ym + 2.15 + h * (H - 2.5), Math.sin(u * 2.7) * 0.75 * (1 - h * 0.6) + u * 0.7 * (1 - h)];
      },
      8,
      10,
      '#FCFBF5',
    );
    yelken(
      (u, h) => {
        const ax = lerp(L / 2 - 0.3, xm + 0.1, h),
          w = 6.2 * (1 - h) + 0.06;
        return [ax - u * w, ust(L / 2) + 0.35 + h * (H - 1.7) + u * (1 - h) * 0.25, Math.sin(u * 2.6) * 1.05 * (1 - h * 0.5) + u * 0.95 * (1 - h)];
      },
      8,
      10,
      v % 2 ? '#FCFBF5' : '#F4F1E6',
    );
    b.boya(k, 0, 0.8);
    for (const e of [1, -1]) {
      const P = (u, h) => {
          const w = 5.0 * Math.pow(1 - h, 0.78) + 0.12;
          return [xm - 0.14 - u * w, ym + 2.15 + h * (H - 2.5), Math.sin(u * 2.7) * 0.75 * (1 - h * 0.6) + u * 0.7 * (1 - h) + e * 0.03];
        },
        G = [];
      for (let j = 0; j <= 1; j++) {
        const s = [];
        for (let i = 0; i <= 6; i++) s.push(P(i / 6, 0.62 + j * 0.07));
        G.push(s);
      }
      b.loft(G, { flip: e > 0 ? false : true });
      b.loft(G, { flip: e > 0 });
    }
    b.lamba(xm, ym + H + 0.15, 0, '#FFFFFF', 0.16, 1.8, 7);
    b.lamba(L / 2 - 0.3, ust(L / 2) + 0.5, 0.15, '#25FF7A', 0.12, 0.9, 6);
    b.lamba(L / 2 - 0.3, ust(L / 2) + 0.5, -0.15, '#FF3322', 0.12, 0.9, 6);
    b.havuz(-4.5, gv(-4) + 0.12, 0, 1.6);
  });
  const T = kucukSar(S, L, B, 1.6),
    u0 = T.update;
  T.body.rotation.order = 'YXZ';
  T.update = (dt, t, env) => {
    u0(dt, t, env);
    T.body.rotation.x += 0.05 + (env?.wind ?? 0.3) * 0.16;
  };
  return T;
}

/** Emici tarama gemisi (92 m): açık kum ambarı, tarama kolu, baştan kum püskürtme. nozzle: +X püskürtme yönü; setSpray(0..1) */
export function createDredger() {
  const L = 92,
    B = 19;
  const S = kucukGeo('tarama', (b) => {
    const D = 4.4,
      HX = '#1F6FB5',
      ust = (x) => D + 3.1 * smooth((x - 28) / 6) + 1.1 * smooth((x - 34) / 12) + (x > 28 ? smooth((x - 28) / 6) * 1.0 : 0),
      gv = (x) => (x > 33.9 ? ust(x) - 1.0 : D);
    const F = kucukTekne(b, {
      L,
      B,
      T: 5.6,
      D,
      yT: 0.4,
      botY: 0.9,
      rake: 4.6,
      giris: [0.3, 0.2],
      nu: [1.9, 2.5],
      mu: [1.2, 2.2],
      tw: 0.9,
      run: 0.28,
      aP: 0.2,
      sint: 0.13,
      aH: 0.45,
      on: 0.012,
      xg: L / 2 - 14,
      ust: (x) => Math.max(ust(x), D + 0.02),
      gv,
      govde: HX,
      kusak: [[0.62, 0.34, BEYAZ]],
      guverteRenk: '#A2402F',
      ns: 46,
      pay: 0.25,
    });
    b.boya(BEYAZ, 0, 0.5);
    {
      const z = F.b(34, D + 3) - 0.1;
      b.quad([33.95, D, -z], [33.95, D, z], [33.95, D + 3.5, z], [33.95, D + 3.5, -z]);
    }
    // ambar: yüksek mezarna, içinde sulu kum
    const x0 = -25,
      x1 = 25,
      z = 6.4,
      h = 2.7,
      x = (x0 + x1) / 2,
      w = x1 - x0;
    b.boya(HX, 0, 0.5);
    for (const e of [1, -1]) {
      b.kut(w + 1, h, 0.6, x, D, e * z, 0.08);
      b.boya(KENAR, 0, 0.5);
      b.box(w + 1.4, 0.14, 1.5, x, D + h, e * (z + 0.5));
      b.boya(SARI, 0, 0.5);
      b.korkuluk(
        [
          [x0, D + h + 0.07, e * (z + 1.15)],
          [x1, D + h + 0.07, e * (z + 1.15)],
        ],
        1.05,
        0.09,
        2.6,
      );
      b.boya(HX, 0, 0.5);
      for (let k = 0; k <= 10; k++) b.kut(0.25, h - 0.2, 0.8, lerp(x0, x1, k / 10), D, e * (z + 0.6));
    }
    b.kut(0.6, h, z * 2, x0, D, 0, 0.08);
    b.kut(0.6, h, z * 2, x1, D, 0, 0.08);
    {
      const nx = 26,
        nz = 8,
        G = [];
      for (let j = 0; j <= nz; j++) {
        const s = [];
        for (let i = 0; i <= nx; i++) {
          const u = i / nx,
            q = j / nz;
          s.push([lerp(x0, x1, u), D + 1.35 + Math.sin(u * 9 + q * 3) * 0.16 + Math.sin(u * 23 + q * 11) * 0.07 + (1 - Math.abs(q * 2 - 1)) * 0.45, lerp(z, -z, q)]);
        }
        G.push(s);
      }
      b.boya('#D9C490', 0, 0.8);
      b.loft(G);
      b.boya('#7F9C94', 0, 0.15, 0.1);
      b.quad([x0, D + 1.42, z], [x1, D + 1.42, z], [x1, D + 1.42, -z], [x0, D + 1.42, -z]);
    }
    b.boya(SARI, 0, 0.45);
    for (let k = 1; k < 5; k++) {
      const q = lerp(x0, x1, k / 5);
      b.truss([q, D + h + 0.5, -z], [q, D + h + 0.5, z], 1.0, 0.9, 6, 0.16);
    }
    b.boya(KENAR, 0, 0.5);
    b.box(w, 0.14, 1.4, x, D + h + 1.1, 0);
    b.boya(BEYAZ, 0, 0.5);
    for (const e of [-0.65, 0.65])
      b.korkuluk(
        [
          [x0, D + h + 1.17, e],
          [x1, D + h + 1.17, e],
        ],
        1,
        0.08,
        2.8,
      );
    b.boya('#8C959A', 0, 0.4, 0.5);
    for (const q of [-12, 12]) {
      b.sil(1.1, 1.1, 2.6, q, D + 1.2, 3.4, 14);
      b.boya(SARI, 0, 0.5);
      b.sil(1.5, 1.5, 0.25, q, D + 3.7, 3.4, 14);
      b.boya('#8C959A', 0, 0.4, 0.5);
    }
    // ana boru: ambardan başa, oradan nozula
    b.boya(SARI, 0, 0.4);
    boru(
      b,
      [
        [x0 + 3, D + 1.1, -8.1],
        [x1 - 1, D + 1.1, -8.1],
      ],
      0.62,
      12,
    );
    boru(
      b,
      egri(
        [
          [x1 - 1, D + 1.1, -8.1],
          [x1 + 4.5, D + 1.7, -7.7],
          [34, D + 4.9, -5],
          [38, D + 5.5, -1.7],
          [41.6, D + 5.9, 0],
          [44, D + 6.75, 0],
          [45.3, D + 7.9, 0],
        ],
        22,
      ),
      0.62,
      12,
    );
    b.boya('#2C3438', 0, 0.5, 0.4);
    boru(
      b,
      [
        [45.2, D + 7.8, 0],
        [46.8, D + 9.25, 0],
      ],
      [0.72, 0.4],
      12,
    );
    for (const q of [-15, -5, 5, 15, 26]) b.tambur(0.1, 0.1, q, D, 0, 3);
    for (const q of [-16, -6, 4, 14, 24]) b.box(0.35, 1.5, 1.5, q, D + 1.0, -8.1);
    b.boya('#5E6B70', 0, 0.5, 0.3);
    b.kut(1.8, 5.4 - 3.1, 1.6, 42.6, gv(42.6), 0, 0.1);
    // tarama kolu (sancak) ve üç matafora
    b.boya(PAL.safety, 0, 0.42);
    const zk = 9.9,
      yk = D + 2.0;
    boru(
      b,
      [
        [20, yk, zk],
        [2, yk, zk],
        [-16, yk, zk],
      ],
      0.55,
      10,
    );
    b.boya('#2C3438', 0, 0.5, 0.4);
    boru(
      b,
      [
        [21.6, yk, zk - 1.6],
        [21, yk, zk - 0.3],
        [20, yk, zk],
      ],
      0.68,
      10,
    );
    for (const q of [2, 11, -7])
      boru(
        b,
        [
          [q - 0.3, yk, zk],
          [q + 0.3, yk, zk],
        ],
        0.78,
        10,
      );
    b.boya('#C9CFCB', 0, 0.5, 0.4);
    b.yamuk(-20, -16, zk - 1.7, zk + 1.7, yk - 0.7, yk + 0.8, -0.4, -0.6, -0.5);
    b.boya('#2C3438', 0, 0.5, 0.4);
    for (let k = -3; k <= 3; k++) b.box(0.3, 0.7, 0.25, -20, yk - 0.8, zk + k * 0.48);
    b.boya(SARI, 0, 0.45);
    for (const q of [19, 1, -15]) {
      for (const e of [-0.8, 0.8]) {
        b.beam([q + e, D, 7.8], [q + e, D + 5.4, 8.4], 0.42);
        b.beam([q + e, D + 5.4, 8.2], [q + e, D + 5.7, 11], 0.42);
      }
      b.box(2, 0.5, 0.5, q, D + 5.6, 10.8);
      b.boya(KOYU, 0, 0.6);
      b.cubuk([q, D + 5.5, 10.4], [q, yk + 0.5, zk], 0.1, 4);
      b.boya(SARI, 0, 0.45);
      irgat(b, q, D, 7.4, 0.6);
      b.boya(SARI, 0, 0.45);
    }
    // kıç üst yapı
    const hs = 2.75,
      xa = -42,
      xb = -29.5;
    for (let k = 0; k < 4; k++) {
      const zz = k < 1 ? 8.4 : 6.2,
        y = D + k * hs,
        q = k < 3 ? xb : xb;
      b.boya(BEYAZ, 0, 0.46);
      const Y = b.yamuk(xa + k * 0.8, q, -zz, zz, y, y + hs - 0.08, 0, 0, 0, false);
      b.cam(...Y.on, 6, 1, { w: 0.42, h: 0.36, tohum: k + 1 });
      b.cam(...Y.sag, 5, 1, { w: 0.4, h: 0.36, tohum: k + 9 });
      b.cam(...Y.sol, 5, 1, { w: 0.4, h: 0.36, tohum: k + 19 });
      b.cam(...Y.arka, 4, 1, { w: 0.36, h: 0.34, tohum: k + 29 });
      const zp = Math.min(zz + 1.1, 9.2);
      b.boya(KENAR, 0, 0.5);
      b.box(q - xa - k * 0.8 + 1.4, 0.18, zp * 2, (xa + k * 0.8 + q) / 2 - 0.5, y + hs, 0);
      b.boya(BEYAZ, 0, 0.5);
      b.korkuluk(
        [
          [q + 0.1, y + hs + 0.08, zp - 0.1],
          [xa + k * 0.8 - 1.1, y + hs + 0.08, zp - 0.1],
          [xa + k * 0.8 - 1.1, y + hs + 0.08, -zp + 0.1],
          [q + 0.1, y + hs + 0.08, -zp + 0.1],
        ],
        1,
        0.08,
        2.2,
      );
    }
    const yK = D + 4 * hs,
      K = { oran: 1, e: 0.5, w: 0.86, h: 0.84 };
    b.boya(BEYAZ, 0, 0.45);
    b.yamuk(-35.5, xb + 0.2, -9.3, 9.3, yK + 0.1, yK + 1, 0, 0, 0, false);
    const m = b.yamuk(-35.5, xb + 0.2, -9.3, 9.3, yK + 1, yK + 2.35, 0.42, 0, 0.1, false);
    b.yamuk(-35.5, xb + 0.62, -9.4, 9.4, yK + 2.35, yK + 2.8);
    b.cam(...m.on, 13, 1, K);
    b.cam(...m.sag, 4, 1, K);
    b.cam(...m.sol, 4, 1, K);
    b.cam(...m.arka, 8, 1, K);
    b.boya(HX, 0, 0.45);
    b.box(0.06, 0.5, 18.5, xb + 0.24, yK + 0.55, 0);
    b.boya(BEYAZ, 0, 0.5);
    b.box(7.6, 0.24, 19.6, -32.3, yK + 2.85, 0, 0.08);
    const yR = yK + 2.97;
    b.korkuluk(
      [
        [xb + 0.3, yR, 8.8],
        [-35.6, yR, 8.8],
        [-35.6, yR, -8.8],
        [xb + 0.3, yR, -8.8],
        [xb + 0.3, yR, 8.8],
      ],
      1,
      0.08,
      2.4,
    );
    b.beam([-33, yR, 0], [-33, yR + 8.5, 0], 0.5, false, 0.7);
    b.box(1.6, 0.14, 1.3, -32.2, yR + 3.6, 0);
    b.box(0.14, 0.14, 6, -33, yR + 7, 0);
    kubbe(b, -34.4, yR, 6.5, 0.9);
    kubbe(b, -34.4, yR, -6.5, 0.75);
    b.kut(5.4, 4 * hs + 1.4, 6, -40.2, D, 0, 0.15);
    baca(b, -40.4, yK + 1.4, 0, 4.2, 4.4, 4.6, 3);
    filika(b, -37, D + hs * 2 + 0.9, 7.9, 5.4);
    matafora(b, -37, D + hs * 2, 7.0, 1, 5.4, 3);
    filika(b, -37, D + hs * 2 + 0.9, -7.9, 5.4);
    matafora(b, -37, D + hs * 2, -7.0, -1, 5.4, 3);
    kumanyaVinci(b, 28.5, D, -5.4, -1, 11, 6);
    // başüstü ve kıç takımları, korkuluk
    irgat(b, 37, gv(37), 3.4, 0.7, true);
    irgat(b, 37, gv(37), -4.6, 0.7, true);
    for (const e of [1, -1]) {
      baba(b, 35.6, gv(35.6), e * 6.6, 0, 0.8);
      baba(b, 41, gv(41), e * 3.6, -0.4 * e, 0.8);
      baba(b, -44, D, e * 6.4, 0, 0.8);
      capa(b, F, 38.2, D + 0.9, e, 0.72);
      const P = [];
      for (let i = 0; i <= 12; i++) {
        const q = lerp(-L / 2 + 0.15, 28, i / 12);
        P.push([q, D, e * (F.b(q, D) - 0.15)]);
      }
      b.boya(BEYAZ, 0, 0.5);
      b.korkuluk(P, 1, 0.09, 2.6);
    }
    b.korkuluk(
      [
        [-L / 2 + 0.15, D, -8.2],
        [-L / 2 + 0.15, D, 8.2],
      ],
      1,
      0.09,
      2.4,
    );
    b.lamba(-32.8, yR + 8.6, 0, '#FFFFFF', 0.3, 3.2, 8);
    for (const y of [7.6, 6.6, 5.6]) b.lamba(-32.7, yR + y, y === 6.6 ? 2 : -2, y === 6.6 ? '#FFFFFF' : '#FF3322', 0.24, 1.8, 7);
    b.lamba(-31, yK + 2.5, 9.7, '#25FF7A', 0.3, 2.4, 8);
    b.lamba(-31, yK + 2.5, -9.7, '#FF3322', 0.3, 2.4, 8);
    for (const e of [-6, -2, 2, 6]) b.lamba(xb + 0.9, yK + 2.75, e, '#FFF1D6', 0.3, 3, 8);
    for (const q of [-18, 0, 18]) b.havuz(q, D + 2.4, 0, 8, '#FFE2B0');
    b.havuz(38, gv(38) + 0.15, 0, 6, '#FFE2B0');
    for (const e of [-1, 1]) b.havuz(-35.8, D + hs * 2.2, e * 6.32, 4.4, '#FFDCA4', 3);
    b.havuz(xb + 0.12, D + hs * 3, 0, 4.6, '#FFE2B0', 2);
    const k = new Kaplama(1024, 256);
    for (const e of [1, -1]) k.borda(F, -2, 2.45, 26, 2.3, e, [0, 0, 1024, 90]);
    const mal = kaplamaMalzemesi(
      dokuYap(1024, 256, (g) => {
        g.fillStyle = '#fff';
        yaz(g, 'KUMDENİZ', 512, 80, 92, { ara: 0.35, hiza: 0.5, enCok: 1010, kalin: 900 });
      }),
    );
    return { yazi: k.build(), yaziMal: mal, radar: new THREE.Vector3(-31.9, yR + 4.2, 0), radarGeo: kucukRadar(3), uc: [46.8, D + 9.25] };
  });
  S.boyali ??= boyaliKopya(S.geo, [null, '#1F6FB5']);
  const T = kucukSar({ ...S, geo: S.boyali }, L, B, 0.25);
  T.nozzle = new THREE.Object3D();
  T.nozzle.name = 'nozzle';
  T.nozzle.position.set(S.uc[0], S.uc[1], 0);
  T.nozzle.rotation.z = 0.74;
  T.body.add(T.nozzle);
  const jet = puskurtme('#D8C391', 25, 0.74, 4.1, 1.9);
  jet.position.copy(T.nozzle.position);
  T.body.add(jet);
  T.setSpray = (v) => jet.guc(v);
  T.range = 62;
  const d0 = T.dispose;
  T.dispose = () => {
    d0();
    jet.geometry.dispose();
    jet.material.dispose();
  };
  return T;
}
