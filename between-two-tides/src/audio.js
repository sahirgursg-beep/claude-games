// Between Two Tides · ses modülü. Dış dosya yok: bütün sesler burada hesaplanır.
//
//   const audio = createAudio();
//   audio.unlock();                                   // ilk dokunuşta (tekrar çağrılabilir)
//   audio.play('horn_big', { pan: -0.4, vol: 0.8 });  // bir kerelik ses
//   audio.update(dt, { night, rain, wind, storm, activity, zoom, tide, shipNear, level });
//
// Yapı:
//   1. dspKit()      Örnekleri (sample) hesaplayan, kendi kendine yeten işlev. Worker içinde çalışır;
//                    Worker yoksa ana iş parçacığında küçük dilimler halinde çalışır.
//   2. SFX           Ses tablosu: ses düzeyi, yankı, aynı anda en çok kaç tane, müziğin tonuna uyum.
//   3. SONGS         Müzik: on özgün parça (akorlar + ezgiler, Do/La üzerinde yazılı).
//   4. createMusic   Parçaları seçen, çeşitleyen ve ses saatine göre önden zamanlayan besteci.
//   5. createAmbience Deniz, rüzgâr, yağmur, liman uğultusu, martılar, cırcır böcekleri.
//   6. createAudio   Dışa açılan arayüz.

// ───────────────────────────── 1. Örnek hesaplama ─────────────────────────────
// DİKKAT: Bu işlevin kaynağı metin olarak Worker'a gönderilir; dışarıdaki hiçbir ada başvurmamalı.
export function dspKit() {
  const SR = 44100, TAU = Math.PI * 2;
  const rng = (seed) => {
    let a = (seed * 2654435761) >>> 0 || 1;
    return () => {
      a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const buf = (sec, sr = SR) => new Float32Array(Math.ceil(sec * sr));
  const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
  const lerp = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
  const db = (d) => Math.pow(10, d / 20);
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

  // --- Süzgeçler ---
  function coef(type, f, q, gain, sr) {
    const w = TAU * Math.min(f, sr * 0.47) / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = Math.pow(10, gain / 40);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'hs') {
      const q2 = 2 * Math.sqrt(A) * al; b0 = A * (A + 1 + (A - 1) * c + q2); b1 = -2 * A * (A - 1 + (A + 1) * c);
      b2 = A * (A + 1 + (A - 1) * c - q2); a0 = A + 1 - (A - 1) * c + q2; a1 = 2 * (A - 1 - (A + 1) * c);
      a2 = A + 1 - (A - 1) * c - q2;
    }
    else { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; } // 'pk' tepe
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  }
  // Yerinde süzer. loop=true: önce süzgeci ısıtır, böylece döngünün ucu ile başı birleşir.
  function filt(x, type, f, { q = 0.707, gain = 0, sr = SR, loop = false } = {}) {
    const [b0, b1, b2, a1, a2] = coef(type, f, q, gain, sr), n = x.length;
    let z1 = 0, z2 = 0;
    for (let pass = loop ? 0 : 1; pass < 2; pass++) {
      for (let i = pass ? 0 : Math.max(0, n - sr); i < n; i++) {
        const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y;
        if (pass) x[i] = y;
      }
    }
    return x;
  }
  // Kesim frekansı zamanla değişen süzgeç (TPT durum değişkenli). fOf(t) → Hz
  function sweep(x, mode, fOf, q = 0.707, sr = SR) {
    let ic1 = 0, ic2 = 0, g = 0, k = 1 / q, a1 = 0, a2 = 0, a3 = 0;
    for (let i = 0; i < x.length; i++) {
      if ((i & 15) === 0) { g = Math.tan(Math.PI * Math.min(fOf(i / sr), sr * 0.45) / sr); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; }
      const v3 = x[i] - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2;
      x[i] = mode === 'lp' ? v2 : mode === 'bp' ? v1 * k : x[i] - k * v1 - v2;
    }
    return x;
  }
  function white(sec, r, sr = SR) { const x = buf(sec, sr); for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1; return x; }
  function pink(sec, r, sr = SR) {
    const x = buf(sec, sr); let a = 0, b = 0, c = 0;
    for (let i = -2000; i < x.length; i++) {
      const w = r() * 2 - 1; a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913;
      if (i >= 0) x[i] = (a + b + c + w * 0.1848) * 0.2;
    }
    return x;
  }
  // Gürültüyü dikişsiz döngüye çevirir (fazlalığı başa eşit güçle karıştırır)
  function loopify(x, sec, sr = SR) {
    const n = Math.round(sec * sr), m = x.length - n, y = x.slice(0, n);
    for (let i = 0; i < m; i++) { const k = i / m * Math.PI / 2; y[i] = x[i] * Math.sin(k) + x[n + i] * Math.cos(k); }
    return y;
  }
  const env = (x, fOf, sr = SR) => { for (let i = 0; i < x.length; i++) x[i] *= fOf(i / sr); return x; };
  function mix(out, x, t0 = 0, g = 1, sr = SR, wrap = false) {
    const o = Math.round(t0 * sr), n = out.length;
    if (wrap) for (let i = 0; i < x.length; i++) out[(o + i) % n] += x[i] * g;
    else for (let i = Math.max(0, -o); i < x.length && o + i < n; i++) out[o + i] += x[i] * g;
    return out;
  }
  // Sönümlü sinüs kipleri: [frekans, genlik, zaman sabiti (s)]. Vurmalı her şeyin gövdesi.
  function modes(out, t0, list, g = 1, { sr = SR, soft = 0.0008, wrap = false } = {}) {
    const o = Math.round(t0 * sr), N = out.length, at = Math.max(1, soft * sr);
    for (const [f, a, T] of list) {
      if (f > sr * 0.45) continue;
      const w = TAU * f / sr, r = Math.exp(-1 / (T * sr)), c = 2 * r * Math.cos(w), rr = r * r, len = Math.min(wrap ? N : N - o, Math.ceil(T * sr * 7.5));
      let y0 = 0, y1 = -Math.sin(w) / r;            // y[-1] → sin fazı 0'dan başlar, tık yapmaz
      for (let i = 0; i < len; i++) {
        const y = i ? c * y0 - rr * y1 : 0; if (i) { y1 = y0; y0 = y; } else { y0 = 0; y1 = -Math.sin(w) / r; }
        out[wrap ? (o + i) % N : o + i] += y * a * g * (i < at ? i / at : 1);
      }
    }
    return out;
  }
  // Perdesi düşen gövde vuruşu (güm)
  function thump(out, t0, f0, f1, T, g, soft = 0.002) {
    const o = Math.round(t0 * SR), n = Math.min(out.length - o, Math.ceil(T * SR * 7)); let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR; ph += (f1 + (f0 - f1) * Math.exp(-t / 0.035)) / SR;
      out[o + i] += Math.sin(TAU * ph) * Math.exp(-t / T) * Math.min(1, t / soft) * g;
    }
    return out;
  }
  // Kısa süzülmüş gürültü darbesi
  function puff(out, t0, sec, r, type, f, q, g, atk = 0.001, pw = 3) {
    const x = white(sec, r); filt(x, type, f, { q });
    env(x, (t) => Math.min(1, t / atk) * Math.pow(Math.max(0, 1 - t / sec), pw)); return mix(out, x, t0, g);
  }
  const mallet = (out, t0, f, g, T, b = 1) => modes(out, t0, [[f, 1, T], [f * 2.003, 0.12 * b, T * 0.5], [f * 3.93, 0.16 * b, T * 0.22], [f * 9.2, 0.03 * b, T * 0.07]], g, { soft: 0.002 });
  const glass = (out, t0, f, g, T) => modes(out, t0, [[f, 1, T], [f * 1.0021, 0.4, T * 1.1], [f * 2.001, 0.22, T * 0.55], [f * 3.01, 0.1, T * 0.33], [f * 4.23, 0.045, T * 0.16]], g, { soft: 0.0025 });

  // Liman yankısı: karşı kıyıdan, vinçlerden, tepelerden dönen, giderek boğuklaşan ve dağılan kopyalar
  const TAPS = [[0.17, -15, -0.5], [0.33, -14, 0.6], [0.55, -17, -0.7], [0.86, -18, 0.4], [1.31, -22, -0.3], [1.9, -26, 0.7], [2.6, -31, -0.6]];
  function harbour(x, wet = 1, tail = 3.2, lp0 = 2600) {
    const n = x.length + Math.round(tail * SR), L = new Float32Array(n), R = new Float32Array(n), wl = new Float32Array(n), wr = new Float32Array(n);
    const e = Math.round(0.12 * SR); for (let i = 0; i < e; i++) x[x.length - 1 - i] *= i / e;
    let src = x.slice();
    TAPS.forEach(([d, g, pan], i) => {
      filt(src, 'lp', lp0 * Math.pow(0.84, i), { q: 0.6 });
      const a = (pan + 1) * Math.PI / 4; mix(wl, src, d, db(g) * wet * Math.cos(a) * 1.41); mix(wr, src, d * 1.013, db(g) * wet * Math.sin(a) * 1.41);
    });
    const ap = (y, d, g) => {
      const m = Math.round(d * SR), z = new Float32Array(m); let p = 0;
      for (let i = 0; i < n; i++) { const v = y[i] + g * z[p]; y[i] = z[p] - g * v; z[p] = v; if (++p === m) p = 0; }
    };
    [0.0297, 0.0531, 0.0893, 0.1311].forEach((d, i) => { ap(wl, d, 0.62); ap(wr, d * (1.07 + i * 0.03), 0.62); });
    mix(L, x, 0, 1); mix(R, x, 0, 1); mix(L, wl); mix(R, wr);
    const f = Math.round(Math.min(1.2, tail * 0.5) * SR);
    for (let i = 0; i < f; i++) { const k = 0.5 - 0.5 * Math.cos(Math.PI * i / f); L[n - 1 - i] *= k; R[n - 1 - i] *= k; }
    return [L, R];
  }

  // --- FFT (PADsynth ve benzeri için) ---
  function ifft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const h = len >> 1, wr = new Float64Array(h), wi = new Float64Array(h);
      for (let k = 0; k < h; k++) { wr[k] = Math.cos(TAU * k / len); wi[k] = Math.sin(TAU * k / len); }
      for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) {
        const a = i + k, b = a + h, xr = re[b] * wr[k] - im[b] * wi[k], xi = re[b] * wi[k] + im[b] * wr[k]; re[b] = re[a] - xr;
        im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  }

  // --- Üflemeli tonlar: korna, bando ---
  // Genlik arttıkça üst doğuşkanlar daha hızlı artar; gerçek kornanın "açılması" buradan gelir.
  function horn(out, t0, dur, f, { a = 0.25, r = 0.35, peak = 420, slope = 2.6, bright = 0.12, g = 1, seed = 1, scoop = 0.035, noise = 0.03, vib = 0, fade = 1, max = 5200 } = {}) {
    const rr = rng(seed), o = Math.round(t0 * SR), n = Math.min(out.length - o, Math.ceil((dur + r) * SR)), K = Math.min(30, Math.floor(max / f));
    const A = [], amp = new Float64Array(K + 1), step = new Float64Array(K + 1), fl = [], fp = [];
    let sum = 0;
    for (let k = 1; k <= K; k++) {
      const x = k * f / peak; A[k] = Math.pow(x, 0.75) / (1 + Math.pow(x, slope)) * (0.8 + 0.4 * rr()); sum += A[k] * A[k];
      fl[k] = 1.3 + 3 * rr(); fp[k] = rr() * TAU;
    }
    const nrm = g / Math.sqrt(sum); let ph = rr(), dr = 0, dt = 0, lp = 0, hp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      if ((i & 31) === 0) {
        const up = smooth(0, a, t), dn = t > dur ? 1 - smooth(0, r, t - dur) : 1, e = up * dn * lerp(1, fade, clamp(t / dur));
        for (let k = 1; k <= K; k++) {
          const v = A[k] * nrm * e * Math.pow(Math.max(e, 1e-4), bright * (k - 1)) * (1 + 0.07 * Math.sin(TAU * fl[k] * t + fp[k]));
          step[k] = (v - amp[k]) / 32;
        }
        if ((i & 4095) === 0) dt = rr() * 2 - 1;
        dr += (dt - dr) * 0.01;
        horn.f = f * (1 - scoop * (1 - up) * (1 - up) - scoop * 0.6 * (1 - dn)) * (1 + 0.0016 * dr) * (1 + vib * smooth(0.25, 0.7, t) * Math.sin(TAU * 5.1 * t));
      }
      ph += horn.f / SR; if (ph > 1) ph -= 1;
      const th = TAU * ph, c2 = 2 * Math.cos(th); let s1 = Math.sin(th), s0 = 0, y = 0;
      for (let k = 1; k <= K; k++) { amp[k] += step[k]; y += amp[k] * s1; const s = c2 * s1 - s0; s0 = s1; s1 = s; }
      const w = rr() * 2 - 1; lp += (w - lp) * 0.22; hp += (lp - hp) * 0.05;     // diyaframdan geçen hava
      const p = 0.5 + 0.5 * Math.sin(th);
      out[o + i] += y + (lp - hp) * noise * g * p * p * Math.min(1, t / a) * (t > dur ? Math.max(0, 1 - (t - dur) / r) : 1);
    }
    return out;
  }

  // --- Martı: doğuşkanlı ses + hareketli iki biçimlendirici (gaga açılır, kapanır) + pürüz ---
  function gull(out, t0, dur, pk, g, r, { rough = 0.4, open = 1, end = 0.6, st = 0.62, rise = 0.18, hold = 0, brk = 0, drop = 0.84 } = {}) {
    const o = Math.round(t0 * SR), n = Math.min(out.length - o, Math.round(dur * SR)), K = 8, amp = new Float64Array(K + 1), step = new Float64Array(K + 1);
    // brk: sesin çatladığı an
    let ph = r(), j = 0, jt = 0, sp = r(), n1 = 0, n2 = 0, rp = r() * TAU;
    const rf = 78 + r() * 40, wf = 7 + r() * 6, wp = r() * TAU, br = brk ? brk + (r() - 0.5) * 0.05 : 2;
    const res = (f, F, w, a) => { const x = Math.log2(f / F) / w; return a * Math.exp(-x * x); };
    for (let i = 0; i < n; i++) {
      const u = i / n, t = i / SR;
      const c = u < rise ? st + (1 - st) * Math.sin(u / rise * Math.PI / 2) : u < rise + hold ? 1 : 1 - (1 - end) * Math.pow((u - rise - hold) / (1 - rise - hold), 1.6);
      if (i % 110 === 0) jt = r() * 2 - 1;
      j += (jt - j) * 0.03;
      const f = pk * c * (1 + 0.016 * j + 0.014 * Math.sin(TAU * wf * t + wp)) * (u > br ? 1 - (1 - drop) * smooth(br, br + 0.05, u) : 1);
      if (i % 24 === 0) {
        const m = Math.pow(Math.sin(Math.PI * Math.min(1, 0.08 + u * 0.95)), 0.6), F1 = lerp(1150, 2350 * open, m), F2 = lerp(2700, 3900 * open, m);
        for (let k = 1; k <= K; k++) {
          const x = k * f; step[k] = ((k === 1 ? 0.42 : 0) + res(x, F1, 0.42, 1) + res(x, F2, 0.25, 0.34) - amp[k]) / 24 * (x < 8000 ? 1 : 0);
        }
      }
      ph += f / SR; sp += f * 0.5 / SR;
      const th = TAU * ph, c2 = 2 * Math.cos(th); let s1 = Math.sin(th), s0 = 0, y = 0;
      for (let k = 1; k <= K; k++) { amp[k] += step[k]; y += amp[k] * s1; const s = c2 * s1 - s0; s0 = s1; s1 = s; }
      const w = r() * 2 - 1; n1 += (w - n1) * 0.35; n2 += (n1 - n2) * 0.12;       // nefes
      // başta ve sonda hırıltı
      const edge = Math.max(1 - smooth(0, 0.14, u), smooth(0.55, 1, u), 0.8 * Math.exp(-Math.pow((u - br - 0.03) / 0.05, 2)));
      const am = 1 - rough * (0.35 + 0.65 * edge) * (0.5 + 0.5 * Math.sin(TAU * rf * t + rp + 2.2 * j));
      const e = Math.min(1, t / 0.028) * (1 - smooth(0.68, 1, u)) * (0.7 + 0.3 * Math.sin(Math.PI * u));
      out[o + i] += (y * am + y * edge * rough * 0.35 * Math.sin(TAU * sp) + (n1 - n2) * 0.32) * e * e * g;
    }
    return out;
  }

  // --- Su: yükselen perdeli hava kabarcıkları (küçük kabarcık = tiz, kısa) ---
  function bubble(out, t0, rad, g, r, sr = SR, wrap = false) {
    const f0 = 3 / rad, d = 0.13 / rad + 0.0072 * Math.pow(rad, -1.5), rise = d * 0.09 * r(), n = Math.ceil(5 / d * sr), o = Math.round(t0 * sr), N = out.length;
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, p = o + i; if (!wrap && p >= N) break; ph += f0 * (1 + rise * t) / sr;
      out[p % N] += Math.sin(TAU * ph) * Math.exp(-d * t) * Math.min(1, i / 20) * g;
    }
  }
  // Rıhtıma çarpan küçük dalga: kısa çalkantı gürültüsü + kabarcık öbeği
  function slap(L, R, t0, size, r, sr, wrap) {
    const len = 0.5 + size * 0.7, x = white(len, r, sr), pan = 0.15 + r() * 0.7, top = 500 + size * 900 + r() * 400;
    sweep(x, 'lp', (t) => 180 + top * Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, t / len * 1.25))), 1.5) * Math.exp(-t * 1.4), 0.9, sr);
    filt(x, 'hp', 140, { sr });
    env(x, (t) => Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(t / len, 0.55))), 2), sr);
    mix(L, x, t0, size * (1 - pan) * 0.75, sr, wrap); mix(R, x, t0, size * pan * 0.75, sr, wrap);
    const n = Math.round(16 + size * 60);
    for (let i = 0; i < n; i++) {
      const u = Math.pow(r(), 0.8), rad = 0.0017 + 0.0062 * Math.pow(r(), 2.4), p = clamp(pan + (r() - 0.5) * 0.7), g = size * 0.16 * Math.pow(rad / 0.004, 0.9) * (0.3 + 0.7 * r()) * (1 - u * 0.6), t = t0 + len * (0.12 + u * 0.95);
      bubble(L, t, rad, g * (1 - p), r, sr, wrap); bubble(R, t + 0.0003, rad, g * p, r, sr, wrap);
    }
  }

  // --- Metal ---
  const steel = (r, f0, n, spread, T, tilt = 0.7) => {
    const l = []; let f = f0;
    for (let i = 0; i < n; i++) {
      l.push([f * (0.97 + 0.06 * r()), Math.pow(i + 1, -tilt) * (0.5 + 0.7 * r()), T * Math.pow(f0 / f, 0.55) * (0.6 + 0.8 * r())]);
      f *= 1 + spread * (0.6 + 0.8 * r());
    }
    return l;
  };

  // Üst frekansı zaten boş olan sesleri yarı hızda saklar (bellek yarıya iner)
  function halve(x) {
    filt(x, 'lp', 8200); filt(x, 'lp', 8200); const y = new Float32Array(x.length >> 1); for (let i = 0; i < y.length; i++) y[i] = x[i * 2]; return y;
  }

  // Kulağın duyduğu ses düzeyi (BS.1770 ağırlıklı, en yüksek 0,4 saniye), LUFS
  function loudness(chs, sr) {
    const w = Math.round(0.4 * sr), h = Math.round(w / 8), N = Math.ceil(chs[0].length / h), e = new Float64Array(N);
    for (const c of chs) {
      const x = filt(filt(c.slice(), 'hs', 1500, { gain: 4, sr }), 'hp', 38, { q: 0.5, sr });
      for (let i = 0; i < x.length; i++) e[(i / h) | 0] += x[i] * x[i];
    }
    let best = 0;
    for (let i = 0; i < Math.max(1, N - 7); i++) { let s = 0; for (let k = i; k < i + 8 && k < N; k++) s += e[k]; if (s > best) best = s; }
    return -0.691 + 10 * Math.log10(best / w + 1e-12);
  }

  // Son dokunuş: DC ve çok pes temizliği, uçları yumuşatma. Her ses -20 LUFS'a eşitlenir; gerçek düzeyi SFX tablosu verir.
  function done(chs, { fi = 0.001, fo = 0.03, hp = 28, lp = 0, loop = false, sr = SR, half = false } = {}) {
    if (!Array.isArray(chs)) chs = [chs];
    if (half) { chs = chs.map((x) => halve(x)); sr /= 2; }
    for (const x of chs) {
      if (hp) filt(x, 'hp', hp, { sr, loop }); if (lp) filt(x, 'lp', lp, { sr, loop, q: 0.6 });
      if (loop) { let s = 0; for (let i = 0; i < x.length; i++) s += x[i]; s /= x.length; for (let i = 0; i < x.length; i++) x[i] -= s; }
      else {
        const a = Math.round(fi * sr), b = Math.round(fo * sr), n = x.length; for (let i = 0; i < a; i++) x[i] *= i / a;
        for (let i = 0; i < b; i++) x[n - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / b);
      }
    }
    const k = db(-20 - loudness(chs, sr)); for (const x of chs) for (let i = 0; i < x.length; i++) x[i] *= k;
    return { ch: chs, sr, loop };
  }

  // Notalar (ses efektleri Re üstüne akortlu; motor bunları o anki parçanın tonuna kaydırır)
  const D3 = hz(50), A3 = hz(57), D4 = hz(62), Fs4 = hz(66), A4 = hz(69), D5 = hz(74), E5 = hz(76), Fs5 = hz(78), A5 = hz(81), D6 = hz(86), Fs6 = hz(90), A6 = hz(93);
  const S = {};                                   // ad → örnek üreten işlev

  // ── Arayüz ──
  S.ui_tap = () => {
    const x = buf(0.12), r = rng(3); modes(x, 0, [[640, 1, 0.013], [1290, 0.3, 0.008], [2250, 0.1, 0.004]], 1);
    puff(x, 0, 0.012, r, 'bp', 2400, 1, 0.25); return done(x);
  };
  S.ui_open = () => {
    const x = buf(0.62), r = rng(4), w = white(0.22, r); sweep(w, 'bp', (t) => 500 + 5200 * t, 1.1);
    env(w, (t) => Math.pow(Math.sin(Math.PI * t / 0.22), 2)); mix(x, w, 0, 0.16); mallet(x, 0.02, D5, 0.7, 0.12, 0.6);
    mallet(x, 0.085, A5, 0.62, 0.14, 0.5); return done(x);
  };
  S.ui_close = () => {
    const x = buf(0.55), r = rng(5), w = white(0.2, r); sweep(w, 'bp', (t) => 1500 - 5200 * t, 1.1);
    env(w, (t) => Math.pow(Math.sin(Math.PI * t / 0.2), 2)); mix(x, w, 0, 0.15); mallet(x, 0.01, A5, 0.55, 0.09, 0.4);
    mallet(x, 0.075, D5, 0.7, 0.13, 0.5); return done(x);
  };
  S.ui_error = () => {
    const x = buf(0.5); mallet(x, 0, 233, 0.9, 0.06, 0.8); mallet(x, 0.12, 196, 1, 0.09, 0.8); thump(x, 0, 130, 98, 0.05, 0.35);
    thump(x, 0.12, 120, 88, 0.07, 0.4); return done(x, { lp: 2600 });
  };

  // ── Kazanç, inşa, ilerleme ──
  S.coin = () => {
    const x = buf(0.6); glass(x, 0, E5 * 1, 0.3, 0.045); glass(x, 0.03, A5, 1, 0.13); modes(x, 0.03, [[A5 * 0.5, 0.3, 0.05]], 1);
    return done(x, { fo: 0.1, lp: 6500 });
  };
  S.build = () => {
    const x = buf(2.2), r = rng(11);
    for (const [t, g] of [[0, 1], [0.17, 0.72]]) {
      thump(x, t, 150, 62, 0.075, g);
      modes(x, t, [[238, 0.5, 0.05], [410, 0.34, 0.035], [705, 0.2, 0.024], [1180, 0.1, 0.014]], g);
      puff(x, t, 0.09, r, 'lp', 1500, 0.7, 0.5 * g);
    }
    [[0.36, D5], [0.45, Fs5], [0.54, A5], [0.63, E5 * 2]].forEach(([t, f], i) => glass(x, t, f, 0.3 - i * 0.03, 0.3)); return done(x, { fo: 0.4 });
  };
  S.upgrade = () => {
    const x = buf(2.4), r = rng(12); let t = 0;
    for (let i = 0; i < 6; i++) {
      modes(x, t, steel(r, 900 + i * 90, 5, 0.42, 0.012), 0.22 + i * 0.03); puff(x, t, 0.02, r, 'bp', 1900, 0.8, 0.16); t += 0.085 - i * 0.008;
    }
    const w = white(0.5, r); sweep(w, 'bp', (u) => 400 + 3200 * u * u * 2, 0.9);
    env(w, (u) => Math.pow(Math.sin(Math.PI * u / 0.5), 2)); mix(x, w, 0, 0.12);
    t += 0.03;
    [[0, D4, 0.4], [0, A4, 0.34], [0.07, D5, 0.4], [0.14, Fs5, 0.36], [0.21, A5, 0.34], [0.28, D6, 0.26]].forEach(([d, f, g]) => glass(x, t + d, f, g, 0.42));
    thump(x, t, 110, 73, 0.12, 0.4); return done(x, { fo: 0.4 });
  };
  S.unlock = () => {
    const x = buf(2.6), r = rng(13); modes(x, 0, steel(r, 1250, 6, 0.38, 0.016), 0.3);
    modes(x, 0.09, steel(r, 820, 7, 0.36, 0.03), 0.42); thump(x, 0.09, 140, 90, 0.04, 0.35);
    [D5, E5, A5, E5 * 2, Fs6].forEach((f, i) => glass(x, 0.2 + i * 0.075, f, 0.36 - i * 0.035, 0.34 + i * 0.05)); return done(x, { fo: 0.5 });
  };
  S.level_up = () => {
    const x = buf(3.1), one = (t, d, f, g, s) => {
      for (const [k, v] of [[1.0012, 0.6], [0.9985, 0.55]]) horn(x, t, d, f * k, { a: 0.06, r: 0.22, peak: 620, slope: 3, bright: 0.13, scoop: 0.02, noise: 0.012, vib: 0.0025, g: g * v, seed: s + k * 10, fade: 0.8, max: 4200 });
    };
    one(0, 0.15, A3, 0.6, 1); one(0.2, 0.15, D4, 0.66, 2); one(0.4, 0.15, Fs4, 0.7, 3); one(0.6, 1.25, A4, 0.85, 4);
    one(0.6, 1.25, Fs4, 0.55, 5); one(0.6, 1.25, D4, 0.55, 6); one(0.6, 1.3, D3, 0.55, 7);
    [[0.62, D5], [0.7, Fs5], [0.78, A5], [0.86, D6]].forEach(([t, f]) => glass(x, t, f, 0.16, 0.5));
    thump(x, 0.6, 110, 73, 0.2, 0.5); const [L, R] = harbour(x, 0.5, 0.9, 3000); return done([L, R], { fo: 0.5, half: true });
  };
  S.contract = () => {
    const x = buf(1.5), r = rng(15), p = white(0.16, r); filt(p, 'bp', 2100, { q: 0.6 });
    env(p, (t) => Math.pow(Math.sin(Math.PI * t / 0.16), 2) * (0.6 + 0.4 * Math.sin(t * 210))); mix(x, p, 0, 0.35);
    modes(x, 0.14, steel(r, 1050, 5, 0.4, 0.01), 0.16); thump(x, 0.19, 190, 84, 0.06, 1);
    modes(x, 0.19, [[176, 0.6, 0.05], [318, 0.4, 0.035], [540, 0.2, 0.02]], 1); puff(x, 0.19, 0.06, r, 'lp', 1700, 0.7, 0.7);
    puff(x, 0.36, 0.05, r, 'bp', 1500, 0.8, 0.1, 0.01);
    mallet(x, 0.42, D5, 0.3, 0.2, 0.4); mallet(x, 0.53, A5, 0.26, 0.24, 0.4); return done(x, { fo: 0.3 });
  };
  S.perfect = () => {
    const x = buf(2.2), r = rng(16); thump(x, 0, 120, 58, 0.09, 0.8); modes(x, 0, steel(r, 210, 8, 0.33, 0.05), 0.3);
    puff(x, 0, 0.05, r, 'lp', 1400, 0.7, 0.4);
    [A5, D6, Fs6, A6].forEach((f, i) => glass(x, 0.05 + i * 0.05, f, 0.42 - i * 0.055, 0.36)); glass(x, 0.05, D5, 0.3, 0.4);
    return done(x, { fo: 0.5 });
  };
  S.miss = () => {
    const x = buf(1.1), r = rng(17); thump(x, 0, 130, 70, 0.07, 0.8); modes(x, 0, steel(r, 170, 9, 0.29, 0.045), 0.45);
    const s = white(0.3, r); filt(s, 'bp', 950, { q: 1.4 });
    env(s, (t) => Math.min(1, t / 0.02) * Math.pow(1 - t / 0.3, 1.5) * (0.6 + 0.4 * Math.sin(t * 330))); mix(x, s, 0.05, 0.3);
    mallet(x, 0.14, A3, 0.42, 0.1, 0.5); mallet(x, 0.3, A3 * 0.9439, 0.46, 0.16, 0.5); return done(x, { lp: 3000, fo: 0.2 });
  };

  // ── Kornalar ──
  S.horn_big = () => {
    const x = buf(4.4); horn(x, 0, 3.3, 73.42, { a: 0.55, r: 0.6, peak: 290, slope: 2.7, bright: 0.1, seed: 21, noise: 0.05 });
    horn(x, 0.03, 3.25, 110.3, { a: 0.6, r: 0.5, peak: 330, slope: 2.7, bright: 0.1, g: 0.62, seed: 22, noise: 0.03 });
    horn(x, 0.02, 3.3, 73.1, { a: 0.7, r: 0.6, peak: 210, slope: 2.9, g: 0.45, seed: 23, noise: 0 });
    return done(harbour(x, 1.25, 4.4, 1900), { fo: 1, hp: 32, half: true });
  };
  S.horn_mid = () => {
    const x = buf(3.1);
    horn(x, 0, 2.2, 146.83, { a: 0.34, r: 0.42, peak: 430, slope: 2.7, bright: 0.11, seed: 24, noise: 0.045 });
    horn(x, 0.02, 2.2, 146.2, { a: 0.4, r: 0.42, peak: 330, slope: 2.8, g: 0.5, seed: 25, noise: 0 });
    return done(harbour(x, 1.15, 3.8, 2200), { fo: 0.9, half: true });
  };
  S.horn_small = () => {
    const x = buf(1.7); horn(x, 0, 1.0, 293.66, { a: 0.16, r: 0.26, peak: 760, slope: 2.7, bright: 0.12, seed: 26, noise: 0.04 });
    horn(x, 0.01, 1.0, 440.4, { a: 0.2, r: 0.26, peak: 800, slope: 2.8, g: 0.45, seed: 27, noise: 0 });
    return done(harbour(x, 1.05, 3.0, 2600), { fo: 0.8, half: true });
  };
  S.tug = () => {                                                               // römorkör düdüğü: iki kısa, havalı ötüş
    const x = buf(1.5), r = rng(28);
    for (const [t, d] of [[0, 0.2], [0.34, 0.55]]) {
      [[587.3, 1], [740.6, 0.5], [880.9, 0.42]].forEach(([f, g], i) => horn(x, t, d, f, { a: 0.07, r: 0.13, peak: 900, slope: 3.6, bright: 0.2, scoop: 0.06, noise: 0, g: g * 0.8, seed: 40 + i }));
      const w = white(d + 0.16, r); filt(w, 'bp', 1500, { q: 0.8 });
      env(w, (u) => smooth(0, 0.04, u) * (1 - smooth(d, d + 0.16, u))); mix(x, w, t, 0.16);
    }
    return done(harbour(x, 0.95, 2.6, 2600), { fo: 0.8, lp: 4500, half: true });
  };
  S.train_horn = () => {                                                        // üç sesli hava kornası, uzaktan
    const x = buf(2.9);
    for (const [t, d] of [[0, 1.05], [1.4, 0.5]]) [[293.66, 1], [369.6, 0.8], [440.6, 0.85], [494.5, 0.3]].forEach(([f, g], i) => horn(x, t + i * 0.012, d, f, { a: 0.11, r: 0.2, peak: 880, slope: 2.8, bright: 0.12, scoop: 0.03, noise: 0.02, g, seed: 50 + i }));
    return done(harbour(x, 1.1, 2.8, 2300), { fo: 0.8, lp: 3600, half: true });
  };

  // ── Konteyner, vinç, araç ──
  for (let v = 0; v < 3; v++) S['lock' + v] = () => {                           // köşe kilidi: tık + şak, kutunun sacı hafifçe çınlar
    const x = buf(0.9), r = rng(60 + v), t = 0.055 + v * 0.012; modes(x, 0, steel(r, 1350, 6, 0.33, 0.014), 0.38);
    puff(x, 0, 0.012, r, 'bp', 2600, 0.8, 0.3);
    modes(x, t, steel(r, 540 + v * 30, 9, 0.29, 0.05), 0.75); modes(x, t, steel(r, 168, 8, 0.24, 0.085), 0.4);
    thump(x, t, 170, 96, 0.035, 0.6); puff(x, t, 0.03, r, 'lp', 2600, 0.7, 0.45); return done(x, { fo: 0.2, lp: 5200 });
  };
  for (let v = 0; v < 3; v++) S['land' + v] = () => {                           // çelik üstüne çelik: ağır gövde + boş kutunun uğultusu
    const x = buf(1.7), r = rng(70 + v), f = 52 + v * 3; thump(x, 0, 150, f + 12, 0.1, 0.8, 0.003);
    modes(x, 0, steel(r, 128 + v * 7, 15, 0.16, 0.16, 0.35), 0.42); modes(x, 0.004, steel(r, 430, 12, 0.2, 0.055, 0.5), 0.34);
    puff(x, 0, 0.14, r, 'lp', 1100, 0.7, 1.3, 0.002); puff(x, 0, 0.03, r, 'bp', 1900, 0.7, 0.3);
    for (let i = 0; i < 4; i++) {
      const t = 0.05 + 0.055 * i + r() * 0.03, g = 0.3 * Math.pow(0.55, i); thump(x, t, 110, 70, 0.04, g);
      modes(x, t, steel(r, 330, 7, 0.3, 0.03), g * 0.5);
    }
    const [L, R] = harbour(x, 0.55, 0.9, 1500); return done([L, R], { fo: 0.5, lp: 4200, hp: 36, half: true });
  };
  // Elektrik motoru: dişli sesi + yan bantlar + ray sürtünmesi. rpm(t) 0..1
  function motor(sec, f, rpm, { seed = 1, roll = 0.3, rollF = 700, whine = 1, ratt = 0, loop = false } = {}) {
    const r = rng(seed), n = Math.round(sec * SR), x = new Float32Array(n), w = loop ? loopify(white(sec + 0.4, r), sec) : white(sec, r); let ph = 0;
    filt(w, 'bp', rollF, { q: 0.55, loop }); if (loop) f = Math.round(f * sec) / sec;
    for (let i = 0; i < n; i++) {
      const t = i / SR, k = rpm(t); ph += f * (0.32 + 0.68 * k) / SR; const a = TAU * ph, m = 1 + 0.16 * Math.sin(a / 12);
      x[i] = whine * m * (0.34 * Math.sin(a) + 0.2 * Math.sin(2 * a + 0.4) + 0.075 * Math.sin(3 * a) + 0.2 * Math.sin(a / 2) + 0.12 * Math.sin(a / 4 + 1)) * Math.sqrt(k) + w[i] * roll * 3 * k * (1 - ratt * (0.5 + 0.5 * Math.sin(a / 24)));
    }
    return x;
  }
  const ramp = (sec, u, d) => (t) => smooth(0, u, t) * (1 - smooth(sec - d, sec, t));
  S.trolley = () => done(env(motor(1.7, 372, ramp(1.7, 0.4, 0.5), { seed: 81, roll: 0.34 }), ramp(1.7, 0.12, 0.4)), { lp: 2300, fo: 0.1 });
  S.hoist = () => done(env(motor(1.9, 210, ramp(1.9, 0.35, 0.4), { seed: 82, roll: 0.4, rollF: 480, ratt: 0.6 }), ramp(1.9, 0.12, 0.35)), { lp: 1900, fo: 0.1 });
  S.trolley_loop = () => done(motor(2.4, 370, () => 1, { seed: 83, roll: 0.34, loop: true }), { lp: 2300, loop: true, half: true });
  S.hoist_loop = () => done(motor(2.4, 210, () => 1, { seed: 84, roll: 0.4, rollF: 480, ratt: 0.6, loop: true }), { lp: 1900, loop: true, half: true });
  // Dizel motor: ateşleme darbeleri gövde rezonanslarından geçer
  function diesel(sec, fire, r, { jit = 0.05, sr = SR, res = [[95, 3, 1], [210, 3, 0.6], [430, 2.5, 0.3]], loop = false } = {}) {
    const n = Math.round(sec * sr), p = new Float32Array(n), out = new Float32Array(n), cnt = Math.round(fire * sec);
    for (let i = 0; i < cnt; i++) {
      const o = Math.round((i + (r() - 0.5) * jit) / fire * sr + n) % n, g = 0.75 + 0.25 * (i % 3 === 0) + 0.25 * (r() - 0.5), l = Math.round(0.004 * sr);
      for (let k = 0; k < l; k++) p[(o + k) % n] += g * Math.sin(Math.PI * k / l);
    }
    for (const [f, q, g] of res) mix(out, filt(p.slice(), 'bp', f, { q, sr, loop }), 0, g, sr); return out;
  }
  S.truck = () => {                                                             // önünden geçen kamyon: yaklaşır, geçer, perdesi düşer
    const D = 3.8, r = rng(85), src = diesel(D + 0.4, 62, r, { res: [[80, 2, 1], [165, 2, 0.8], [330, 2, 0.45], [720, 1.5, 0.2]] }), ty = pink(D, r);
    filt(ty, 'bp', 620, { q: 0.5 });
    const L = buf(D), R = buf(D); let p = 0;
    for (let i = 0; i < L.length; i++) {
      const t = i / SR, u = (t - D * 0.46) / 0.62, dist = Math.sqrt(1 + u * u), dop = 1 - 0.045 * u / dist; p += dop;
      const k = Math.floor(p), fr = p - k, s = k + 1 < src.length ? src[k] * (1 - fr) + src[k + 1] * fr : 0, g = Math.pow(1 / dist, 1.25) * smooth(0, 0.7, t) * (1 - smooth(D - 1, D, t)), v = (s * 1.5 + ty[i] * 1.6) * g, a = (clamp(0.5 + 0.32 * u / dist)) * Math.PI / 2;
      L[i] = v * Math.cos(a); R[i] = v * Math.sin(a);
    }
    puff(L, D * 0.52, 0.34, r, 'bp', 1700, 0.6, 0.05, 0.02); return done([L, R], { lp: 2600, fo: 0.4, half: true });
  };
  S.coupling = () => {                                                          // vagonların art arda gerilmesi: katar boyunca yürüyen şakırtı
    const L = buf(2.4), R = buf(2.4), r = rng(86); let t = 0.02;
    for (let i = 0; i < 8; i++) {
      const x = buf(0.9), g = i === 0 ? 1 : 0.78 * Math.pow(0.84, i), p = clamp(0.2 + i * 0.09); thump(x, 0, 140, 62, 0.07, 0.9);
      modes(x, 0, steel(r, 210 + 30 * r(), 11, 0.27, 0.07), 0.5); puff(x, 0, 0.05, r, 'lp', 1500, 0.7, 0.6);
      modes(x, 0.03, steel(r, 620, 6, 0.33, 0.03), 0.2); filt(x, 'lp', 3600 - i * 260); mix(L, x, t, g * (1 - p));
      mix(R, x, t, g * p); t += (0.26 - i * 0.014) * (0.85 + 0.3 * r());
    }
    return done([L, R], { fo: 0.4, half: true });
  };
  S.bell_buoy = () => {                                                         // çan şamandırası: dalgayla düzensiz vuran üç çan sesi
    const x = buf(6.2), r = rng(87), P = [[0.5, 0.35, 1.5], [1, 0.6, 1.1], [1.19, 0.5, 0.8], [1.5, 0.28, 0.55], [2, 0.7, 0.75], [2.67, 0.22, 0.3], [3.01, 0.2, 0.24], [4.1, 0.09, 0.12]];
    for (const [t, g] of [[0, 1], [0.92, 0.5], [2.35, 0.8]]) {
      modes(x, t, P.map(([k, a, T]) => [587.3 * k, a, T]), g * 0.5, { soft: 0.002 });
      modes(x, t, P.map(([k, a, T]) => [587.3 * k * 1.0028, a * 0.5, T * 0.9]), g * 0.5, { soft: 0.002 });
      puff(x, t, 0.02, r, 'bp', 1700, 0.8, 0.12 * g);
    }
    return done(x, { lp: 3000, fo: 1.2, half: true });
  };
  S.dredge = () => {                                                            // tarak gemisi: kepçe zinciri, çakıl, çamurlu su
    const D = 3.6, L = buf(D), R = buf(D), r = rng(88), low = pink(D, r); filt(low, 'bp', 210, { q: 0.5 });
    env(low, (t) => 0.7 + 0.3 * Math.sin(TAU * 1.55 * t)); const mud = white(D, r);
    sweep(mud, 'bp', (t) => 520 + 180 * Math.sin(t * 5.1), 0.8);
    env(mud, (t) => 0.5 + 0.5 * Math.pow(Math.sin(TAU * 0.775 * t + 0.6), 2)); const e = diesel(D, 38, r);
    for (const [o, k] of [[L, 1], [R, 0.9]]) { mix(o, low, 0, 1.5); mix(o, mud, 0, 0.36); mix(o, e, 0, 0.6 * k); }
    for (let t = 0.15; t < D - 0.6; t += 0.645) {
      const x = buf(0.6); thump(x, 0, 120, 66, 0.06, 0.5); modes(x, 0, steel(r, 260, 9, 0.29, 0.05), 0.3);
      modes(x, 0.07, steel(r, 480, 7, 0.31, 0.03), 0.16); mix(L, x, t, 0.8); mix(R, x, t, 0.6);
    }
    for (let i = 0; i < 150; i++) {
      const t = r() * (D - 0.2), p = r(), l = [[900 + 1700 * r(), 0.05 + 0.05 * r(), 0.006]]; modes(L, t, l, 1 - p); modes(R, t, l, p);
    }
    const g = ramp(D, 0.35, 0.8); return done([env(L, g), env(R, g)], { lp: 3200, fo: 0.2, half: true });
  };
  S.storm = () => {                                                             // fırtına uyarısı: uzaktan, yumuşak, iki dalga
    const x = buf(6.6); let ph = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR, u = t % 3.1, k = u < 1.15 ? smooth(0, 1.15, u) : 1 - smooth(1.75, 3.1, u), f = 220 + 147 * k;
      ph += f / SR; const a = TAU * ph;
      x[i] = (Math.sin(a) + 0.42 * Math.sin(2 * a) + 0.3 * Math.sin(3 * a) + 0.12 * Math.sin(4 * a) + 0.08 * Math.sin(5 * a)) * (0.35 + 0.65 * k) * smooth(0, 0.5, t) * (1 - smooth(5.6, 6.5, t));
    }
    return done(harbour(x, 1.3, 2.8, 1500), { lp: 1700, fo: 1, half: true });
  };
  S.thunder = () => {
    const D = 6, L = buf(D), R = buf(D), r = rng(90);
    for (const [o, s] of [[L, 1], [R, 2]]) {
      const q = rng(90 + s), c = white(1.1, q); sweep(c, 'lp', (t) => 180 + 2600 * Math.exp(-t * 7), 0.7);
      env(c, (t) => Math.min(1, t / 0.012) * Math.exp(-t * 4.2) * (0.7 + 0.3 * Math.sin(t * 60 + s))); mix(o, c, 0.05, 1.9);
    }
    for (let i = 0; i < 17; i++) {
      const t = 0.12 + Math.pow(r(), 1.3) * 4.6, len = 0.7 + r() * 1.5, p = r(), g = Math.exp(-t * 0.42) * (0.6 + 0.6 * r()), f = 130 + 330 * r() * Math.exp(-t * 0.3);
      for (const [o, k] of [[L, 1 - p], [R, p]]) {
        const w = pink(len, r); filt(w, 'lp', f, { q: 0.7 }); filt(w, 'hp', 48);
        env(w, (u) => Math.pow(Math.sin(Math.PI * Math.pow(u / len, 0.45)), 2)); mix(o, w, t, g * (0.45 + k * 0.7) * 5);
      }
    }
    return done([L, R], { fo: 1.6, lp: 3000, hp: 30, half: true });
  };

  // ── Çevre: tek atımlıklar ──
  S.gull0 = () => {
    const x = buf(0.62), r = rng(101); gull(x, 0, 0.56, 1180, 1, r, { brk: 0.42, end: 0.7 }); return done(x, { hp: 420, lp: 5600 });
  };
  S.gull1 = () => {
    const x = buf(1.35), r = rng(102); gull(x, 0, 0.42, 1240, 0.85, r, { end: 0.66 });
    gull(x, 0.55, 0.72, 1150, 1, r, { end: 0.62, rise: 0.12, brk: 0.3 }); return done(x, { hp: 420, lp: 5600 });
  };
  S.gull2 = () => {                                                             // uzun gülüş: iki pes giriş, bir tiz doruk, sonra düşen dizi
    const x = buf(5.0), r = rng(103); gull(x, 0, 0.34, 820, 0.45, r, { rough: 0.6, open: 0.8 });
    gull(x, 0.46, 0.4, 900, 0.6, r, { rough: 0.55, open: 0.85 });
    gull(x, 0.98, 0.78, 1330, 1, r, { hold: 0.3, end: 0.76, rough: 0.3, brk: 0.55 }); let t = 1.9;
    for (let i = 0; i < 8; i++) {
      gull(x, t, 0.29 - i * 0.006 + 0.02 * r(), 1300 - i * 34 + 40 * r(), (0.85 + 0.15 * r()) * Math.pow(0.9, i), r, { rise: 0.2 + 0.08 * r(), end: 0.7, rough: 0.3 + 0.2 * r(), brk: 0.45 + 0.1 * r(), drop: 0.82 + 0.1 * r() });
      t += 0.355 + i * 0.006;
    }
    return done(x, { hp: 420, lp: 5600 });
  };
  S.gull3 = () => {
    const x = buf(1.1), r = rng(104);
    for (let i = 0; i < 4; i++) gull(x, i * 0.21 + r() * 0.02, 0.13, 980 - i * 25, 0.9 - i * 0.12, r, { rough: 0.7, rise: 0.3, end: 0.8, open: 0.9 });
    return done(x, { hp: 420, lp: 5200 });
  };
  S.gull4 = () => {
    const x = buf(1.1), r = rng(105);
    gull(x, 0, 0.95, 1050, 1, r, { rise: 0.12, hold: 0.16, end: 0.6, rough: 0.34, brk: 0.38, drop: 0.8 });
    return done(x, { hp: 420, lp: 5400 });
  };
  S.gull5 = () => {
    const x = buf(2.4), r = rng(106);
    for (let i = 0; i < 5; i++) gull(x, i * 0.43, 0.33, 1210 - i * 30 + r() * 40, 0.95 - i * 0.1, r, { rise: 0.2, end: 0.68, brk: 0.42 + 0.12 * r(), drop: 0.86 });
    return done(x, { hp: 420, lp: 5600 });
  };
  for (let v = 0; v < 3; v++) S['splash' + v] = () => {
    const L = buf(1.6), R = buf(1.6), r = rng(110 + v); slap(L, R, 0, 0.8 + v * 0.1, r, SR, false);
    return done([L, R], { lp: 4200, hp: 110, fo: 0.4 });
  };
  S.halyard = () => {
    const x = buf(1.3), r = rng(114); let t = 0;
    for (let i = 0; i < 4; i++) {
      modes(x, t, [[1870, 1, 0.055], [3110, 0.45, 0.035], [4480, 0.16, 0.02], [930, 0.25, 0.03]], 0.9 * Math.pow(0.72, i)); t += 0.16 + 0.12 * r();
    }
    return done(x, { lp: 4200, fo: 0.2 });
  };
  S.beeper = () => {
    const x = buf(4.4);
    for (let i = 0; i < 5; i++) for (let k = 0; k < 0.42 * SR; k++) {
      const t = k / SR;
      x[Math.round(i * 0.84 * SR) + k] += (Math.sin(TAU * 1175 * t) + 0.1 * Math.sin(TAU * 2350 * t)) * smooth(0, 0.02, t) * (1 - smooth(0.38, 0.42, t));
    }
    return done(x, { lp: 1900, half: true });
  };

  // ── Çevre: döngüler ──
  S.water = () => {
    const D = 19, sr = 22050, L = buf(D, sr), R = buf(D, sr), r = rng(120); let t = 0.2;
    while (t < D - 0.1) { slap(L, R, t, 0.2 + 0.55 * Math.pow(r(), 1.6), r, sr, true); t += 0.28 + 1.35 * r() * r(); }
    for (let i = 0; i < 900; i++) {
      const rad = 0.0016 + 0.004 * r() * r(), p = r(), g = 0.012 + 0.03 * r() * r(), u = r() * D;
      bubble(L, u, rad, g * (1 - p), r, sr, true); bubble(R, u, rad, g * p, r, sr, true);
    }
    return done([L, R], { sr, loop: true, lp: 4300, hp: 110 });
  };
  S.sea = () => {
    const D = 23, sr = 16000, o = [];
    for (let c = 0; c < 2; c++) {
      const r = rng(122 + c), w = loopify(pink(D + 1, r, sr), D, sr); filt(w, 'lp', 620, { sr, loop: true, q: 0.5 });
      filt(w, 'hp', 90, { sr, loop: true }); const p = r() * 6;
      env(w, (t) => 0.62 + 0.24 * Math.sin(TAU * 3 * t / D + p) + 0.14 * Math.sin(TAU * 5 * t / D + 1.7 * p + c), sr); o.push(w);
    }
    return done(o, { sr, loop: true, hp: 0 });
  };
  S.wind = () => {
    const D = 11, sr = 22050, o = []; for (let c = 0; c < 2; c++) o.push(loopify(pink(D + 1, rng(124 + c), sr), D, sr));
    return done(o, { sr, loop: true, hp: 60 });
  };
  S.rain = () => {
    const D = 7, sr = 32000, o = [];
    for (let c = 0; c < 2; c++) {
      const r = rng(126 + c), w = loopify(white(D + 0.5, r, sr), D, sr); filt(w, 'bp', 1500, { sr, loop: true, q: 0.42 });
      filt(w, 'lp', 4600, { sr, loop: true, q: 0.55 }); for (let i = 0; i < w.length; i++) w[i] *= 0.3; o.push(w);
    }
    const r = rng(128);
    for (let i = 0; i < 5200; i++) {
      const t = r() * D, p = r(), g = 0.02 + 0.17 * Math.pow(r(), 5);
      if (r() < 0.55) { const rad = 0.0011 + 0.0016 * r(); bubble(o[0], t, rad, g * (1 - p), r, sr, true); bubble(o[1], t, rad, g * p, r, sr, true); } else {
        const l = [[1300 + 2400 * r(), 1, 0.0016]]; modes(o[0], t, l, g * 0.8 * (1 - p), { sr, wrap: true });
        modes(o[1], t, l, g * 0.8 * p, { sr, wrap: true });
      }
    }
    return done(o, { sr, loop: true, hp: 200 });
  };
  S.hum = () => {                                                               // liman uğultusu: rölantide dizel, trafo, fanlar
    const D = 9, sr = 16000, r = rng(130), o = [];
    const e = diesel(D, 24, r, { sr, jit: 0.12, res: [[72, 4, 1], [128, 4, 0.55], [260, 3, 0.2]], loop: true }), e2 = diesel(D, 31, r, { sr, jit: 0.1, res: [[93, 5, 0.8], [185, 4, 0.35]], loop: true });
    for (let c = 0; c < 2; c++) {
      const f = loopify(pink(D + 0.5, r, sr), D, sr); filt(f, 'bp', 340, { sr, loop: true, q: 0.5 });
      const x = new Float32Array(f.length);
      for (let i = 0; i < x.length; i++) {
        const t = i / sr, b = 0.8 + 0.2 * Math.sin(TAU * 2 * t / D + c * 2);
        x[i] = f[i] * 0.55 + (c ? e[i] * 0.4 + e2[i] : e[i] + e2[i] * 0.4) * 0.75 + (0.05 * Math.sin(TAU * 100 * t) + 0.028 * Math.sin(TAU * 200 * t + 1) + 0.012 * Math.sin(TAU * 300 * t)) * b;
      }
      o.push(x);
    }
    return done(o, { sr, loop: true, hp: 45, lp: 900 });
  };
  S.city = () => {
    const D = 21, sr = 11025, o = [];
    for (let c = 0; c < 2; c++) {
      const r = rng(132 + c), w = loopify(pink(D + 1, r, sr), D, sr); filt(w, 'bp', 230, { sr, loop: true, q: 0.45 });
      filt(w, 'lp', 700, { sr, loop: true });
      env(w, (t) => 0.75 + 0.15 * Math.sin(TAU * 2 * t / D + c) + 0.1 * Math.sin(TAU * 5 * t / D + 2 * c), sr); o.push(w);
    }
    return done(o, { sr, loop: true, hp: 60 });
  };
  S.crickets = () => {
    const D = 10, sr = 32000, L = buf(D, sr), R = buf(D, sr), r = rng(134);
    for (const [f, per, pul, p, g] of [[3950, 0.4167, 3, 0.2, 0.8], [4210, 0.5, 4, 0.85, 0.6], [3720, 0.625, 3, 0.6, 0.45], [4080, 0.3704, 2, 0.4, 0.22]]) {
      const cnt = Math.round(D / per); let on = 1;
      for (let i = 0; i < cnt; i++) {
        if (r() < 0.07) on = on ? 0 : 1; if (!on && r() < 0.35) on = 1; if (!on) continue;
        const t = (i + 0.04 * r()) * D / cnt, v = g * (0.75 + 0.35 * r());
        for (let k = 0; k < pul; k++) {
          const o = Math.round((t + k * 0.034) * sr), n = Math.round(0.021 * sr);
          for (let j = 0; j < n; j++) {
            const e = Math.pow(Math.sin(Math.PI * j / n), 1.4) * v * (0.7 + 0.15 * k), s = Math.sin(TAU * f * (1 - 0.03 * j / n) * j / sr) * e, q = (o + j) % L.length;
            L[q] += s * (1 - p); R[q] += s * p;
          }
        }
      }
    }
    return done([L, R], { sr, loop: true, hp: 1500 });
  };
  S.ship = () => {
    const D = 8, sr = 16000, r = rng(136), o = [], e = diesel(D, 9.5, r, { sr, jit: 0.04, res: [[46, 4, 1], [88, 4, 0.8], [150, 3, 0.4]], loop: true });
    for (let c = 0; c < 2; c++) {
      const w = loopify(pink(D + 0.5, r, sr), D, sr); filt(w, 'lp', 780, { sr, loop: true, q: 0.5 });
      filt(w, 'hp', 160, { sr, loop: true }); env(w, (t) => 0.75 + 0.25 * Math.sin(TAU * 3 * t / D + c), sr);
      const x = new Float32Array(w.length); for (let i = 0; i < x.length; i++) x[i] = e[i] * 1.6 + w[i] * 0.5; o.push(x);
    }
    return done(o, { sr, loop: true, hp: 36 });
  };

  // ── Ortak yankı (convolver) ── sıcak, koyu, iki kulakta farklı; toplam enerjisi 1
  S.ir = () => {
    const D = 2.6, o = [];
    for (let c = 0; c < 2; c++) {
      const r = rng(140 + c), x = white(D, r); sweep(x, 'lp', (t) => 700 + 5200 * Math.exp(-t * 2.6), 0.6);
      env(x, (t) => smooth(0, 0.028, t) * Math.exp(-t * 2.75));
      for (let i = 0; i < 9; i++) mix(x, new Float32Array([1, 0.6, 0.25]), 0.007 + 0.055 * r(), (r() < 0.5 ? -1 : 1) * 0.55 * (1 - i * 0.08));
      filt(x, 'hp', 130); let s = 0; for (const v of x) s += v * v; const k = 1 / Math.sqrt(s), f = Math.round(0.4 * SR);
      for (let i = 0; i < x.length; i++) x[i] *= k * (x.length - i < f ? (x.length - i) / f : 1); o.push(x);
    }
    return { ch: o, sr: SR, loop: false };
  };

  // ── Çalgılar ── (her biri birkaç perdede örneklenir, aradakiler hız değiştirerek çalınır)
  const level = (x, sec, g) => {
    let s = 0; const n = Math.min(x.length, Math.round(sec * SR)); for (let i = 0; i < n; i++) s += x[i] * x[i];
    const k = g / Math.sqrt(s / n + 1e-12); for (let i = 0; i < x.length; i++) x[i] *= k; return x;
  };
  const inst = (x, tilt, m, fo = 0.25) => {
    const k = 0.16 * db(-(m - 60) * tilt); level(x, 0.35, k); const f = Math.round(fo * SR), n = x.length;
    for (let i = 0; i < f; i++) x[n - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / f); const y = halve(x);
    return { ch: [y], sr: SR / 2, loop: false };
  };
  function piano(m) {                                                           // keçeli piyano: yumuşak çekiç, iki telin yavaş vurusu
    const f = hz(m), T0 = clamp(2.5 * Math.pow(2, -(m - 48) / 17), 0.28, 3.4), x = buf(clamp(T0 * 2.4, 1.1, 5)), r = rng(m), B = 0.00016 * Math.pow(2, (m - 48) / 15), fc = 760 + 13 * (m - 40), l = [];
    for (let k = 1; k <= 26; k++) {
      const fk = f * k * Math.sqrt(1 + B * k * k); if (fk > 7500) break;
      const a = Math.pow(k, -0.55) * Math.exp(-fk / fc) * (0.25 + 0.75 * Math.abs(Math.sin(Math.PI * k * 0.121 + 0.35))), T = T0 / (1 + Math.pow(fk / 1500, 1.15)) * (0.85 + 0.3 * r());
      l.push([fk, a, T * 0.75], [fk * (1 + 0.00042 + 0.0002 * r()), a * 0.55, T * 1.35]);
    }
    modes(x, 0, l, 1, { soft: 0.0045 }); const pk = l[0][1]; puff(x, 0, 0.07, r, 'lp', 330, 0.7, pk * 0.9, 0.003, 2);
    puff(x, 0, 0.03, r, 'bp', 1100, 0.7, pk * 0.1, 0.002, 2); return inst(x, 0.09, m);
  }
  function epiano(m) {                                                          // elektrikli piyano: metal dil + yumuşak doğuşkanlar
    const f = hz(m), T = clamp(2.1 * Math.pow(2, -(m - 55) / 20), 0.4, 3), x = buf(clamp(T * 2.6, 1.4, 5)), o = 0.35 + 0.012 * (72 - m);
    for (let i = 0; i < x.length; i++) {
      const t = i / SR, a = TAU * f * t, I = clamp(o, 0.12, 0.8) * Math.exp(-t / (T * 0.35));
      x[i] = (Math.sin(a + I * Math.sin(a)) + 0.16 * Math.sin(2 * a) * Math.exp(-t / (T * 0.3)) + 0.05 * Math.sin(a * 6.98) * Math.exp(-t / 0.05) * (f * 7 < 7000 ? 1 : 0)) * Math.exp(-t / T) * Math.min(1, t / 0.004);
    }
    return inst(filt(x, 'lp', 3800), 0.09, m);
  }
  function guitar(m) {                                                          // naylon telli gitar (Karplus-Strong + gövde)
    const f = hz(m), r = rng(m + 300), sec = clamp(3.4 - (m - 48) * 0.055, 1.2, 3.6), x = buf(sec), P = SR / f - 0.5, N = Math.floor(P - 0.3), fr = P - N, d = new Float64Array(N + 2), g = Math.pow(0.001, 1 / (f * clamp(4.6 - (m - 40) * 0.07, 1.1, 5))), ex = new Float32Array(N + 1);
    for (let i = 0; i <= N; i++) ex[i] = r() * 2 - 1; filt(ex, 'lp', 1500 + (m - 40) * 38, { loop: true, q: 0.6 });
    filt(ex, 'lp', 3600, { loop: true }); const c = Math.round(N * 0.17);
    for (let i = 0; i <= N; i++) d[i] = ex[i] - 0.8 * ex[(i + c) % (N + 1)];
    let p = 0, z = 0, ax = 0, ay = 0; const C = (1 - fr) / (1 + fr), L = N;
    for (let i = 0; i < x.length; i++) {
      const v = d[p], s = (v + z) * 0.5 * g; z = v; const y = C * s + ax - C * ay; ax = s; ay = y; d[p] = y; x[i] = v; if (++p === L) p = 0;
    }
    filt(x, 'pk', 205, { q: 1.2, gain: 4 }); filt(x, 'pk', 410, { q: 1.4, gain: 2.5 }); filt(x, 'lp', 4200, { q: 0.6 });
    filt(x, 'hp', 75); env(x, (t) => Math.min(1, t / 0.003)); return inst(x, 0.08, m);
  }
  function bass(m) {                                                            // kontrbas: parmakla çekilen, tok, çabuk sönen
    const f = hz(m), x = buf(2.0), r = rng(m + 500), a = [0, 1, 0.75, 0.42, 0.3, 0.16, 0.12, 0.07, 0.05, 0.03]; let ph = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR; ph += f * (1 + 0.012 * Math.exp(-t / 0.045)) / SR; let y = 0;
      for (let k = 1; k < 10; k++) y += a[k] * Math.sin(TAU * ph * k + k * 0.7) * Math.exp(-t * (1.5 + k * 1.35)) * Math.min(1, t * (260 - k * 14));
      x[i] = y;
    }
    puff(x, 0, 0.05, r, 'lp', 700, 0.7, 0.5, 0.002, 2); return inst(filt(x, 'lp', 1100), 0.02, m + 24);
  }
  function pad(m) {                                                             // PADsynth: çok sesli, yumuşak yaylı örtü; kendiliğinden dikişsiz döngü
    const N = 131072, sr = 22050, f = hz(m), re = new Float64Array(N), im = new Float64Array(N), r = rng(m + 700);
    for (let k = 1; k < 40; k++) {
      const fk = f * k; if (fk > 5200) break;
      const a = Math.pow(k, -0.95) * Math.exp(-fk / 1050) * (k % 2 ? 1 : 0.72), bw = (Math.pow(2, 32 / 1200) - 1) * fk * 0.5 + 0.35, c = fk / sr * N, w = bw / sr * N;
      for (let b = Math.max(1, Math.floor(c - 3.2 * w)); b <= c + 3.2 * w; b++) {
        const z = (b - c) / w, g = a * Math.exp(-z * z * 0.5) / Math.sqrt(w); let p = r() * TAU; re[b] += g * Math.cos(p);
        im[b] += g * Math.sin(p); p = r() * TAU; re[N - b] += g * Math.cos(p); im[N - b] += g * Math.sin(p);
      }
    }
    ifft(re, im); let s = 0; for (let i = 0; i < N; i++) s += re[i] * re[i] + im[i] * im[i];
    const k = 0.12 / Math.sqrt(s / N / 2);
    return { ch: [Float32Array.from(re, (v) => v * k), Float32Array.from(im, (v) => v * k)], sr, loop: true };
  }
  for (let m = 36; m <= 92; m += 4) S['piano' + m] = () => piano(m);
  for (let m = 44; m <= 92; m += 6) S['epiano' + m] = () => epiano(m);
  for (let m = 44; m <= 84; m += 4) S['guitar' + m] = () => guitar(m);
  for (let m = 28; m <= 48; m += 5) S['bass' + m] = () => bass(m);
  for (let m = 45; m <= 75; m += 6) S['pad' + m] = () => pad(m);
  const perc = (x, k, lp) => {
    const o = done(x, { lp, fo: 0.05 }); let m = 0; for (const v of o.ch[0]) m = Math.max(m, Math.abs(v));
    for (let i = 0; i < o.ch[0].length; i++) o.ch[0][i] *= k / m; return o;
  };
  S.dr_kick = () => {
    const x = buf(0.5), r = rng(150); thump(x, 0, 96, 50, 0.085, 1, 0.004); puff(x, 0, 0.02, r, 'lp', 700, 0.7, 0.2); return perc(x, 0.8, 1200);
  };
  S.dr_tap = () => {
    const x = buf(0.32), r = rng(151); modes(x, 0, [[196, 0.5, 0.035], [331, 0.28, 0.025]], 1);
    puff(x, 0, 0.2, r, 'bp', 2500, 0.5, 0.75, 0.003, 4); return perc(x, 0.55, 5000);
  };
  S.dr_swish = () => {
    const x = buf(0.62), r = rng(152), w = white(0.6, r); filt(w, 'bp', 2700, { q: 0.45 });
    env(w, (t) => Math.pow(Math.sin(Math.PI * Math.pow(t / 0.6, 0.62)), 2) * (0.8 + 0.2 * Math.sin(t * 90))); mix(x, w);
    return perc(x, 0.5, 5000);
  };
  S.dr_shake = () => {
    const x = buf(0.14), r = rng(153), w = white(0.12, r); filt(w, 'bp', 4200, { q: 0.7 });
    env(w, (t) => Math.pow(Math.sin(Math.PI * Math.pow(t / 0.12, 0.7)), 2)); mix(x, w); return perc(x, 0.45, 5600);
  };
  S.breath = () => { const w = loopify(white(1.7, rng(154)), 1.5); return done(w, { loop: true, hp: 300, lp: 6000 }); };

  // Hesaplama sırası: önce arayüz ve temel çevre sesleri, sonra öbür efektler, en son çalgılar
  const isMusic = (n) => /^(piano|epiano|guitar|bass|pad)\d|^dr_|^breath$/.test(n), first = /^(ir$|ui_|coin|water|sea|horn_mid|lock|land)/, all = Object.keys(S);
  const names = [...all.filter((n) => first.test(n)), ...all.filter((n) => !first.test(n) && !isMusic(n)), ...all.filter(isMusic)];
  return { names, music: names.filter(isMusic), render: (name) => S[name]() };
}

// ───────────────────────────── 2. Ses tablosu ─────────────────────────────
// lufs: vol=1 iken duyulan düzey (en yüksek 0,4 s). wet: yankı payı. max/gap: aynı anda en çok / en az aralık (s).
// tone: 'key' → çalan parçanın tonuna kaydırılır, 'horn' → en yakın uyumlu perdeye (en çok bir yarım ses).
// jit: her çalışta küçük rastgele hız farkı. duck: müziği bu kadar dB kısar. pri: ses sınırı dolunca öncelik.
const SFX = {
  ui_tap: { lufs: -31, max: 3, gap: 0.03, jit: 0.03, pri: 3 },
  ui_open: { lufs: -29, max: 2, gap: 0.06, tone: 'key', wet: 0.08, pri: 3 },
  ui_close: { lufs: -30, max: 2, gap: 0.06, tone: 'key', wet: 0.08, pri: 3 },
  ui_error: { lufs: -26, max: 2, gap: 0.12, wet: 0.05, pri: 3 },
  coin: { lufs: -30, max: 5, gap: 0.05, tone: 'key', wet: 0.14, pri: 1 },
  build: { lufs: -23, max: 2, gap: 0.12, tone: 'key', wet: 0.2, pri: 2 },
  upgrade: { lufs: -22, max: 2, gap: 0.15, tone: 'key', wet: 0.22, pri: 2 },
  unlock: { lufs: -22, max: 2, gap: 0.2, tone: 'key', wet: 0.28, pri: 3, duck: 2 },
  level_up: { lufs: -18.5, max: 1, gap: 1, tone: 'key', wet: 0.22, pri: 4, duck: 6 },
  contract: { lufs: -22.5, max: 2, gap: 0.2, tone: 'key', wet: 0.14, pri: 3 },
  perfect: { lufs: -21, max: 3, gap: 0.1, tone: 'key', wet: 0.24, pri: 3 },
  miss: { lufs: -23, max: 2, gap: 0.15, wet: 0.12, pri: 3 },
  horn_small: { lufs: -20, max: 2, gap: 0.5, tone: 'horn', wet: 0.16, pri: 4, duck: 2 },
  horn_mid: { lufs: -18, max: 2, gap: 0.8, tone: 'horn', wet: 0.16, pri: 4, duck: 3 },
  horn_big: { lufs: -16, max: 2, gap: 1, tone: 'horn', wet: 0.16, pri: 5, duck: 5 },
  tug: { lufs: -23, max: 2, gap: 0.5, tone: 'horn', wet: 0.16, pri: 3 },
  train_horn: { lufs: -22, max: 1, gap: 1, tone: 'horn', wet: 0.2, pri: 3, duck: 1.5 },
  coupling: { lufs: -26, max: 2, gap: 0.5, jit: 0.05, wet: 0.2, pri: 2 },
  lock: { v: 3, lufs: -26, max: 5, gap: 0.05, jit: 0.07, wet: 0.12, pri: 2 },
  land: { v: 3, lufs: -20.5, max: 5, gap: 0.06, jit: 0.08, wet: 0.12, pri: 2 },
  trolley: { lufs: -29, max: 3, gap: 0.2, jit: 0.05, wet: 0.08, pri: 1 },
  hoist: { lufs: -29, max: 3, gap: 0.2, jit: 0.05, wet: 0.08, pri: 1 },
  truck: { lufs: -28, max: 3, gap: 0.4, jit: 0.09, wet: 0.08, pri: 1 },
  bell_buoy: { lufs: -28, max: 1, gap: 2, tone: 'key', wet: 0.4, pri: 1 },
  storm: { lufs: -23, max: 1, gap: 4, tone: 'horn', wet: 0.3, pri: 4, duck: 4 },
  thunder: { lufs: -17, max: 2, gap: 0.8, jit: 0.14, wet: 0.2, pri: 4, duck: 3 },
  dredge: { lufs: -26, max: 2, gap: 0.8, jit: 0.05, wet: 0.1, pri: 1 },
  gull: { v: 6, lufs: -30, max: 3, gap: 0.3, jit: 0.1, wet: 0.45, pri: 0 },
  splash: { v: 3, lufs: -31, max: 3, gap: 0.2, jit: 0.15, wet: 0.08, pri: 0 },
  halyard: { lufs: -38, max: 2, gap: 0.2, jit: 0.08, wet: 0.2, pri: 0 },
  beeper: { lufs: -46, max: 1, gap: 4, jit: 0.04, wet: 0.5, pri: 0 },
};
// Çağıran taraf başka bir ad kullanırsa
const ALIAS = { twistlock: 'lock', clunk: 'lock', thud: 'land', drop: 'land', earn: 'coin', money: 'coin', sign: 'contract', stamp: 'contract', siren: 'storm', tug_whistle: 'tug', whistle: 'tug', bell: 'bell_buoy', horn: 'horn_mid', train: 'train_horn', wagon: 'coupling', tap: 'ui_tap', click: 'ui_tap', open: 'ui_open', close: 'ui_close', error: 'ui_error', levelup: 'level_up' };
export const SOUND_NAMES = Object.keys(SFX);

// ───────────────────────────── 3. Parçalar ─────────────────────────────
// Hepsi özgün. Do majör / La minör üzerinde yazılı, çalınırken `tr` kadar kaydırılır.
// Ezgi: "nota:vuruş" (vuruş = dörtlük), r = es, | = ölçü çizgisi. bar = ölçünün dörtlük sayısı.
// night: 0 gündüz, 1 gece, 0.5 ikisi de. pulse: hareketli liman için uygunluk.
export const SONGS = [
  { name: 'Sabah Vardiyası', bar: 4, bpm: 76, tr: 2, night: 0, pulse: 0.4, comp: 'piano', lead: ['clarinet', 'piano', 'guitar'],
    A: ['C^9 | Am9 | F^9 | G9sus | C^9/E | Am9 | Dm9 | G9sus',
      'r:1 E5:1 G5:1.5 A5:.5 | G5:1 E5:.5 D5:.5 E5:2 | r:1 A4:.5 C5:.5 E5:1 D5:1 | D5:2.5 r:1.5 | r:1 E5:1 G5:1.5 B5:.5 | A5:1 G5:.5 E5:.5 C5:2 | r:.5 D5:.5 F5:1 E5:1 D5:.5 C5:.5 | D5:3 r:1'],
    B: ['F^9 | Em7 | Dm9 | C^9 | F^9 | E7b9 | Am9 | G9sus',
      'A5:1.5 G5:.5 E5:1 C5:1 | D5:1 B4:.5 D5:.5 G5:2 | F5:1.5 E5:.5 D5:1 A4:1 | E5:3 r:1 | r:1 A4:.5 C5:.5 E5:1 F5:1 | E5:1.5 D5:.5 B4:1 G#4:1 | A4:1 C5:1 E5:2 | D5:2 r:2'] },
  { name: 'Kıyı Valsi', bar: 3, bpm: 98, tr: 5, night: 0.5, pulse: 0.3, comp: 'guitar', lead: ['accordion', 'clarinet', 'piano'],
    A: ['C^7 | G/B | Am7 | Em7 | F^7 | C/E | Dm7 | G7sus',
      'G4:1 C5:1 D5:1 | D5:1.5 B4:.5 G4:1 | C5:1 E5:1 G5:1 | G5:1.5 E5:.5 B4:1 | A4:1 C5:1 F5:1 | E5:2 C5:1 | D5:1 E5:.5 D5:.5 A4:1 | D5:2 r:1'],
    B: ['Am7 | E7 | Am7 | D9 | F^7 | C/E | Dm9 | G9sus',
      'E5:1.5 D5:.5 C5:1 | B4:1 G#4:1 B4:1 | A4:1 C5:1 E5:1 | F#5:1.5 E5:.5 D5:1 | C5:1 E5:1 A5:1 | G5:2 E5:1 | F5:1 E5:.5 D5:.5 C5:1 | D5:2.5 r:.5'] },
  { name: 'Yakamoz', bar: 3, bpm: 66, tr: -2, night: 1, pulse: 0, six: true, minor: true, comp: 'epiano', lead: ['clarinet', 'guitar'],
    A: ['Am9 | G6 | F^9 | E7b9 | Am9 | Dm9 | E7b9 | Am9',
      'E5:1.5 C5:.5 D5:.5 E5:.5 | D5:1.5 B4:1 r:.5 | C5:1 A4:.5 C5:1 E5:.5 | F5:.5 E5:1 D5:.5 B4:1 | C5:1.5 B4:.5 A4:1 | F5:1.5 E5:.5 D5:1 | B4:1 G#4:.5 B4:.5 D5:1 | A4:2.5 r:.5'],
    B: ['F^7 | C^7 | Dm9 | Am9 | F^7 | C/E | Bm7b5 | E7b9',
      'A5:1.5 G5:.5 E5:1 | G5:1.5 E5:1.5 | F5:1 E5:.5 D5:1 A4:.5 | B4:.5 C5:2 r:.5 | A4:.5 C5:.5 E5:.5 A5:1.5 | G5:1.5 E5:1 C5:.5 | D5:1.5 F5:1 E5:.5 | E5:1 D5:.5 B4:1.5'] },
  { name: 'Uzun Rıhtım', bar: 4, bpm: 90, tr: -3, night: 0, pulse: 1, comp: 'guitar', lead: ['piano', 'accordion', 'clarinet'],
    A: ['C69 | F^9 | C69 | F^9 | Am7 | D9 | F^9 | G9sus',
      'G4:.5 A4:.5 C5:1 D5:.5 E5:1.5 | E5:.5 D5:.5 C5:1 A4:2 | G4:.5 A4:.5 C5:1 E5:.5 G5:1.5 | A5:1 G5:.5 E5:1 r:1.5 | r:.5 A4:.5 C5:.5 D5:.5 E5:1 G5:1 | F#5:1.5 E5:.5 D5:2 | C5:.5 E5:.5 A5:1 G5:.5 E5:1.5 | D5:2.5 r:1.5'],
    B: ['Dm9 | G13 | C^9 | Am9 | Dm9 | E7b9 | F^9 | G9sus',
      'F5:1 E5:.5 D5:.5 A4:2 | B4:1 D5:1 E5:1.5 D5:.5 | D5:.5 E5:2 r:1.5 | C5:.5 E5:.5 G5:1 E5:2 | F5:1 E5:.5 D5:.5 C5:1 A4:1 | B4:1 G#4:1 B4:.5 D5:1.5 | C5:1 A4:1 C5:1 E5:1 | D5:3 r:1'] },
  { name: 'Ada Vapuru', bar: 3.5, bpm: 94, tr: 0, night: 0, pulse: 0.9, comp: 'guitar', lead: ['accordion', 'guitar', 'clarinet'],
    A: ['C | G/B | Am7 | F^7 | C | Dm7 | G7sus | C',
      'E5:1 F5:.5 G5:1 E5:1 | D5:1.5 B4:1 D5:1 | C5:1 D5:.5 E5:1 C5:1 | A4:2.5 C5:1 | E5:1 F5:.5 G5:1 A5:1 | A5:1.5 F5:1 D5:1 | G5:1 F5:.5 D5:1 C5:1 | C5:2.5 r:1'],
    B: ['Am7 | E7 | Am7 | Dm7 | G | C | F^7 | G7sus',
      'A4:1 B4:.5 C5:1 E5:1 | D5:1.5 B4:1 G#4:1 | A4:1 C5:.5 E5:1 A5:1 | A5:1 G5:.5 F5:1 D5:1 | G5:1 F5:.5 D5:1 B4:1 | E5:2.5 r:1 | A4:1 C5:.5 F5:1 A5:1 | G5:1.5 D5:2'] },
  { name: 'Poyraz', bar: 4, bpm: 72, tr: 0, night: 0.5, pulse: 0.5, minor: true, comp: 'piano', lead: ['clarinet', 'guitar', 'accordion'],
    A: ['Amadd9 | Dm7 | G | C^7 | F^7 | Dm9 | E7b9 | Am9',
      'A4:1 C5:.5 D5:.5 E5:2 | F5:1 E5:.5 D5:.5 A4:2 | D5:1 E5:.5 D5:.5 B4:2 | G4:1 C5:1 E5:2 | A5:1.5 G5:.5 F5:.5 E5:1.5 | F5:1 E5:.5 D5:.5 C5:1 A4:1 | G#4:1 B4:.5 D5:.5 F5:1 E5:1 | E5:.5 D5:.5 C5:.5 B4:.5 A4:2'],
    B: ['F^7 | G6 | Em7 | Am9 | Dm9 | G9 | C^7 | E7b9',
      'C5:1 A4:1 C5:.5 E5:1.5 | D5:2 B4:1 G4:1 | B4:1 D5:1 G5:2 | E5:3 r:1 | F5:1.5 E5:.5 D5:1 F5:1 | A5:1 G5:.5 F5:.5 D5:2 | E5:1.5 D5:.5 C5:1 B4:1 | G#4:2 B4:1 r:1'] },
  { name: 'Gelgit Zeybeği', bar: 4.5, bpm: 82, tr: -1, night: 0.5, pulse: 0.2, minor: true, comp: 'guitar', lead: ['clarinet', 'guitar'],
    A: ['Am9 | G6 | F^7 | Em7 | Am9 | Dm7 | E7b9 | Amadd9',
      'A4:1 E5:1.5 D5:.5 C5:.5 D5:1 | B4:1 D5:1.5 C5:.5 B4:1.5 | A4:1 C5:1 F5:1 E5:1.5 | D5:1 B4:1 G4:1 B4:1.5 | C5:.5 D5:.5 E5:2 r:.5 E5:1 | F5:1 G5:.5 F5:.5 E5:1 D5:1.5 | D5:.5 E5:.5 F5:1 E5:1 G#4:.5 B4:1 | A4:3 r:1.5'],
    B: ['C^7 | G6 | Dm7 | Am9 | F^7 | G6 | E7b9 | Amadd9',
      'G5:1.5 E5:.5 G5:1 E5:1.5 | D5:2 B4:1 D5:1.5 | F5:1 E5:.5 D5:.5 A4:1 C5:1.5 | E5:3 r:1.5 | A5:1.5 G5:.5 F5:1 E5:1.5 | D5:1 E5:1 D5:1 B4:1.5 | F5:1 E5:.5 D5:.5 B4:1 G#4:1.5 | A4:3 r:1.5'] },
  { name: 'Fener', bar: 4, bpm: 60, tr: 3, night: 1, pulse: 0, comp: 'epiano', lead: ['piano', 'clarinet'],
    A: ['F^9 | Em7 | F^9 | Em7 | Dm9 | Am9 | F^9 | G9sus',
      'r:2 C5:1 E5:1 | D5:3 r:1 | r:2 C5:1 G5:1 | E5:3 r:1 | r:1 F5:1 E5:1 D5:1 | E5:1.5 C5:1.5 r:1 | A4:2 C5:1 E5:1 | D5:3 r:1'],
    B: ['C^9 | G/B | Am9 | Em7 | F^9 | C/E | Dm9 | G9sus',
      'G5:2 E5:1 D5:1 | B4:2 D5:2 | C5:2 E5:1 B4:1 | G4:3 r:1 | A4:1 C5:1 E5:2 | G5:2 C5:2 | F5:1 E5:1 D5:1 A4:1 | D5:3 r:1'] },
  { name: 'İskele Kahvesi', bar: 4, bpm: 84, tr: 1, night: 0, pulse: 0.7, bossa: true, comp: 'guitar', lead: ['accordion', 'piano', 'clarinet'],
    A: ['C^9 | Em7 | Dm9 | G13 | C^9 | A7 | Dm9 | G13',
      'E5:1.5 G5:.5 B4:1 D5:1 | D5:1.5 B4:.5 G4:2 | A4:1 C5:.5 E5:.5 F5:1 E5:1 | D5:1 B4:.5 A4:.5 E5:2 | G5:1.5 E5:.5 D5:1 B4:1 | C#5:1 E5:.5 G5:.5 A5:2 | F5:1 D5:1 C5:.5 A4:1.5 | B4:2.5 r:1.5'],
    B: ['F^9 | Fm6 | Em7 | A7 | Dm9 | G13 | C^9 | G9sus',
      'C5:1 E5:1 A5:1.5 G5:.5 | G#5:1.5 F5:.5 D5:1 C5:1 | G5:1.5 E5:.5 B4:2 | A4:1 C#5:1 E5:1 G5:1 | F5:1.5 E5:.5 D5:1 C5:1 | B4:1 A4:1 B4:.5 D5:1.5 | E5:3 r:1 | D5:2 r:2'] },
  { name: 'Gece Nöbeti', bar: 3, bpm: 70, tr: 4, night: 1, pulse: 0, comp: 'epiano', lead: ['guitar', 'clarinet', 'piano'],
    A: ['Am9 | Em7 | F^9 | C^9 | Dm9 | Am9 | F^9 | E7b9',
      'C5:2 B4:1 | G4:2 B4:1 | A4:1 C5:1 E5:1 | D5:2.5 r:.5 | F5:1.5 E5:.5 D5:1 | E5:2 C5:1 | A4:1 C5:1 E5:1 | D5:1 B4:1 G#4:1'],
    B: ['F^9 | G6 | Em7 | Am9 | Dm9 | G9sus | C^9 | E7b9',
      'E5:2 C5:1 | D5:2 B4:1 | G5:1.5 D5:.5 B4:1 | C5:2 E5:1 | F5:1 A5:1 F5:1 | G5:1 D5:1 C5:1 | E5:2 D5:1 | B4:1 D5:1 E5:1'] },
];
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const QUAL = { '': [0, 4, 7], m: [0, 3, 7], '^7': [0, 4, 7, 11], '^9': [0, 4, 7, 11, 14], m7: [0, 3, 7, 10], m9: [0, 3, 7, 10, 14], 7: [0, 4, 7, 10], 9: [0, 4, 7, 10, 14], 13: [0, 4, 7, 10, 14, 21], '9sus': [0, 5, 7, 10, 14], '7sus': [0, 5, 7, 10], '7b9': [0, 4, 7, 10, 13], 69: [0, 4, 7, 9, 14], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], madd9: [0, 3, 7, 14], m7b5: [0, 3, 6, 10] };
const pcOf = (s) => PC[s[0]] + (s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0);
export function parseChord(sym) {
  const [body, slash] = sym.split('/'), m = /^([A-G][#b]?)(.*)$/.exec(body), root = pcOf(m[1]), iv = QUAL[m[2]];
  if (!iv) throw new Error('akor? ' + sym);
  return { sym, root, bass: slash ? pcOf(slash) : root, iv, pcs: iv.map((i) => (root + i) % 12) };
}
export function parseMelody(str) {
  return str.split('|').map((bar) => {
    let b = 0;
    return bar.trim().split(/\s+/).map((tok) => {
      const [n, d] = tok.split(':'), o = { b, d: +d, m: n === 'r' ? 0 : pcOf(n) + 12 * (+n[n.length - 1] + 1) }; b += o.d; return o;
    });
  });
}
// Eşlik kalıpları: [vuruş, ses sırası (0 = en pes; 'c' = akor), kuvvet]
const COMP = {
  4: [[[0, 0, 1], [0.5, 1, 0.6], [1, 2, 0.75], [1.5, 3, 0.7], [2.5, 2, 0.6], [3, 1, 0.65]], [[0, 0, 1], [1, 1, 0.7], [1.5, 2, 0.6], [2, 3, 0.8], [3, 2, 0.6]], [[0, 0, 0.9], [0.5, 2, 0.55], [1.5, 3, 0.75], [2, 1, 0.6], [2.5, 2, 0.6], [3.5, 3, 0.5]]],
  3: [[[0, 0, 1], [0.5, 1, 0.55], [1, 2, 0.7], [1.5, 3, 0.65], [2, 2, 0.6], [2.5, 1, 0.5]], [[0, 0, 1], [1, 'c', 0.6], [2, 'c', 0.5]], [[0, 0, 1], [1, 2, 0.65], [1.5, 3, 0.6], [2, 1, 0.6]]],
  3.5: [[[0, 0, 1], [0.5, 1, 0.55], [1, 2, 0.6], [1.5, 3, 0.8], [2, 1, 0.5], [2.5, 2, 0.75], [3, 1, 0.5]], [[0, 0, 1], [1, 2, 0.55], [1.5, 'c', 0.7], [2.5, 'c', 0.6]]],
  4.5: [[[0, 0, 1], [0.5, 1, 0.5], [1, 2, 0.7], [2, 3, 0.75], [2.5, 1, 0.5], [3, 2, 0.7], [3.5, 1, 0.5], [4, 3, 0.55]], [[0, 0, 1], [1, 2, 0.6], [2, 3, 0.65], [3, 'c', 0.6], [4, 1, 0.45]]],
  bossa: [[[0, 'c', 0.75], [1.5, 'c', 0.6], [2.5, 2, 0.45], [3, 'c', 0.6]], [[0, 0, 0.9], [0.5, 'c', 0.55], [1.5, 'c', 0.6], [2, 0, 0.7], [3, 'c', 0.6]]],
  sparse: { 4: [[0, 0, 1], [1.5, 2, 0.65], [3, 3, 0.55]], 3: [[0, 0, 1], [1, 2, 0.6], [2, 3, 0.5]], 3.5: [[0, 0, 1], [1.5, 2, 0.65], [2.5, 3, 0.5]], 4.5: [[0, 0, 1], [1, 2, 0.6], [3, 3, 0.55]] },
};
// Bas: [vuruş, 'R' kök | '5' beşli | 'a' sonraki köke yaklaşma, süre, kuvvet, en az hareket]
const BASS = { 4: [[0, 'R', 1.8, 1, 0], [2, '5', 1.4, 0.75, 0.25], [3.5, 'a', 0.45, 0.6, 0.55]], 3: [[0, 'R', 2, 1, 0], [2, '5', 0.8, 0.6, 0.5]], 3.5: [[0, 'R', 1.3, 1, 0], [1.5, '5', 0.9, 0.7, 0.25], [2.5, 'R', 0.9, 0.7, 0.4]], 4.5: [[0, 'R', 1.8, 1, 0], [2, '5', 0.9, 0.7, 0.3], [3, 'R', 1.3, 0.8, 0.2]] };
// Davul: fırça dokunuşu / pes vuruş / sürtme / çalkalama vuruşları
const DRUM = { 4: { k: [0, 2.5], t: [1, 3], s: [0, 2] }, 3: { k: [0], t: [1, 2], s: [0] }, 3.5: { k: [0], t: [1.5, 2.5], s: [0] }, 4.5: { k: [0, 3], t: [1, 2, 4], s: [0, 3] } };

// ───────────────────────────── 4. Besteci ─────────────────────────────
// Ölçü ölçü yazar, olayları ses saatine göre LOOK saniye önden kurar.
const LOOK = 1.6;
const rand = (seed) => {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const dB = (d) => Math.pow(10, d / 20);
const INST = { piano: [36, 92, 4], epiano: [44, 92, 6], guitar: [44, 84, 4], bass: [28, 48, 5], pad: [45, 75, 6] };
const MAX_MUSIC = 34;                         // aynı anda en çok nota

function createMusic(ctx, out, verb, bank, st, R) {
  const dry = ctx.createGain(), wetOut = ctx.createGain(); dry.connect(out); wetOut.connect(verb);
  const mood = (v) => { dry.gain.value = v; wetOut.gain.value = v; }; mood(0.92);   // gece parçaları daha kısık
  const mk = (g, pan, wet) => {               // çalgı kanalı: düzey → konum → çıkış + yankı
    const i = ctx.createGain(); i.gain.value = g; let o = i;
    if (ctx.createStereoPanner) { o = ctx.createStereoPanner(); o.pan.value = pan; i.connect(o); }
    o.connect(dry); const w = ctx.createGain(); w.gain.value = wet; o.connect(w); w.connect(wetOut); return i;
  };
  const CH = { piano: mk(0.62, -0.14, 0.24), epiano: mk(0.58, 0.1, 0.3), guitar: mk(0.6, 0.24, 0.22), bass: mk(0.62, 0, 0.04), pad: mk(0.235, 0, 0.35), drum: mk(0.38, 0.06, 0.1), lead: mk(0.205, -0.04, 0.42), pulse: mk(0.3, -0.34, 0.16) };
  const padLP = ctx.createBiquadFilter(); padLP.type = 'lowpass'; padLP.frequency.value = 1300; padLP.Q.value = 0.3; padLP.connect(CH.pad);
  const waves = {
    clarinet: ctx.createPeriodicWave(new Float32Array(12), new Float32Array([0, 1, 0.05, 0.5, 0.07, 0.26, 0.08, 0.13, 0.06, 0.06, 0.03, 0.02])),
    accordion: ctx.createPeriodicWave(new Float32Array(12), new Float32Array([0, 1, 0.62, 0.5, 0.34, 0.3, 0.18, 0.14, 0.1, 0.07, 0.05, 0.03])),
  };
  const ends = [], q = [];                    // çalan notaların bitişi; bekleyen olaylar (zamana göre sıralı)
  const M = { song: null, secs: [], si: 0, bi: 0, t: -1, act: 0.3, key: 2, prev: null, last: [], log: st.log ? [] : null, resting: true, count: 0 };
  const live = (t) => { for (let i = ends.length - 1; i >= 0; i--) if (ends[i] < t) ends.splice(i, 1); return ends.length; };

  // Tek nota: en yakın örnek + hız farkı
  function tone(kind, m, t, dur, vel, ch = CH[kind], rel = 0.18) {
    const [lo, hi, stp] = INST[kind], base = Math.min(hi, Math.max(lo, lo + Math.round((m - lo) / stp) * stp)), b = bank.get(ctx, kind + base);
    if (!b || live(ctx.currentTime) >= MAX_MUSIC) return;
    const s = ctx.createBufferSource(), g = ctx.createGain(), r = Math.pow(2, (m - base) / 12); s.buffer = b; s.playbackRate.value = r;
    const natural = b.duration / r, end = Math.min(t + natural, t + dur + rel * 6);
    g.gain.setValueAtTime(vel, t); if (t + dur < t + natural) g.gain.setTargetAtTime(0, t + dur, rel);
    s.connect(g); g.connect(ch); s.start(t); s.stop(end); ends.push(end); M.count++;
    if (M.log) M.log.push([t, kind, m, dur, vel]);
  }
  function padChord(t, dur, notes, vel) {
    for (let i = 0; i < notes.length; i++) {
      const m = notes[i], base = Math.min(75, Math.max(45, 45 + Math.round((m - 45) / 6) * 6)), b = bank.get(ctx, 'pad' + base); if (!b) return;
      const s = ctx.createBufferSource(), g = ctx.createGain(), v = vel * (i ? 0.72 : 0.9), at = Math.min(1.5, dur * 0.45);
      s.buffer = b; s.loop = true; s.playbackRate.value = Math.pow(2, (m - base) / 12);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + at); g.gain.setTargetAtTime(0, t + dur, 0.55);
      s.connect(g); g.connect(padLP); s.start(t, R() * 5); s.stop(t + dur + 2.9); ends.push(t + dur + 2.9); M.count++;
      if (M.log) M.log.push([t, 'pad', m, dur, v]);
    }
  }
  function drum(name, t, vel) {
    const b = bank.get(ctx, 'dr_' + name); if (!b) return; const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = b;
    s.playbackRate.value = 0.95 + 0.1 * R(); g.gain.value = vel; s.connect(g); g.connect(CH.drum); s.start(t);
  }

  // Klarnet ve akordeon: cümle boyunca tek, bağlı bir ses; notalar arasında perde kayar, nefes sürer
  function blow(kind, notes, vel) {
    const t0 = notes[0].t, end = notes[notes.length - 1].t + notes[notes.length - 1].d + 0.6, acc = kind === 'accordion', g = ctx.createGain(), f = ctx.createBiquadFilter(), vib = ctx.createOscillator(), vg = ctx.createGain();
    f.type = 'lowpass'; f.Q.value = 0.4; f.frequency.value = acc ? 1900 : 1500; g.gain.setValueAtTime(0, t0);
    vib.frequency.value = 4.7 + R() * 0.6; vg.gain.setValueAtTime(0, t0); vib.connect(vg);
    const os = (acc ? [-6.5, 6.5] : [0]).map((c) => {
      const o = ctx.createOscillator(); o.setPeriodicWave(waves[kind]); o.detune.value = c; vg.connect(o.detune);
      const k = ctx.createGain(); k.gain.value = acc ? 0.5 : 1; o.connect(k); k.connect(f); return o;
    });
    f.connect(g); g.connect(CH.lead); let br = null;
    const nb = bank.get(ctx, 'breath');
    if (!acc && nb) {
      br = ctx.createBufferSource(); br.buffer = nb; br.loop = true; const bp = ctx.createBiquadFilter(), bg = ctx.createGain();
      bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 0.7; bg.gain.value = 0.05; br.connect(bp); bp.connect(bg);
      bg.connect(g); br.start(t0, R()); br.stop(end);
    }
    notes.forEach((n, i) => {
      const fr = mtof(n.m), pv = notes[i - 1], nx = notes[i + 1], tied = pv && n.t - (pv.t + pv.d) < 0.04, v = vel * n.v;
      for (const o of os) if (i && tied) o.frequency.setTargetAtTime(fr, n.t - 0.01, n.d < 0.12 ? 0.006 : 0.014);
      else o.frequency.setValueAtTime(fr, n.t - 0.001 < t0 ? t0 : n.t - 0.001);
      g.gain.setTargetAtTime(v * 0.92, n.t, tied ? 0.03 : acc ? 0.055 : 0.045);
      if (n.d > 0.7) g.gain.setTargetAtTime(v * 1.08, n.t + n.d * 0.3, n.d * 0.22);
      vg.gain.setTargetAtTime(0, n.t, 0.03); if (n.d > 0.75) vg.gain.setTargetAtTime(acc ? 5 : 11, n.t + 0.32, 0.22);
      // dil vuruşu
      const gap = nx ? nx.t - (n.t + n.d) : 1; if (gap > 0.04) g.gain.setTargetAtTime(0, n.t + n.d - 0.03, 0.07);
      else if (n.d > 0.2) g.gain.setTargetAtTime(v * 0.62, n.t + n.d - 0.045, 0.02);
      if (M.log) M.log.push([n.t, kind, n.m, n.d, v]);
    });
    for (const o of os) { o.start(t0); o.stop(end); } vib.start(t0); vib.stop(end); ends.push(end); M.count++;
  }

  // Akor dizilişleri
  const ord = (a) => a.slice().sort((x, y) => x - y);
  function voicing(ch, tr, c0) {               // dört ses, öncekine en yakın çevrim
    const p = ch.pcs, set = p.length >= 5 ? [p[1], p[3], p[4], p[2]] : p.length === 4 ? p.slice() : [p[0], p[1], p[2], p[0]];
    let best = null, cost = 1e9;
    for (let lo = 50; lo < 66; lo++) for (let k = 0; k < 4; k++) {
      if ((lo - set[k] - tr + 120) % 12) continue;
      const v = [lo];
      for (const pc of set.filter((_, i) => i !== k).map((x) => (x + tr - lo + 240) % 12 || 12).sort((a, b) => a - b)) v.push(lo + pc);
      let c = Math.abs((v[0] + v[3]) / 2 - c0) * 0.7;
      if (M.prev) for (let i = 0; i < 4; i++) c += Math.abs(v[i] - M.prev[i]) * 0.5; if (v[1] - v[0] === 1) c += 9;
      if (v[3] - v[2] === 1) c += 3; if (v[0] < 54 && v[1] - v[0] < 3) c += 5;
      if (c < cost) { cost = c; best = v; }
    }
    return (M.prev = best);
  }
  const near = (pc, c) => { let m = c - 6 + ((pc - (c - 6)) % 12 + 12) % 12; return m; };       // pc sınıfının c'ye en yakın notası
  const rubs = (m, mel) => mel && mel.some((x) => { const d = Math.abs(x - m); return d === 1 || d === 13; });   // ezgiyle yarım ses sürtünmesi
  function padNotes(ch, tr, mel) {
    const r = near(ch.root + tr, 50), p = ch.pcs, third = near(p[1] + tr, 62), fif = near(p[2] + tr, 57), top = near((p[4] ?? p[3] ?? p[0]) + tr, 67);
    return ord([...new Set([r, fif, third, top])].filter((m, i) => !rubs(m, mel)));
  }

  // ── Biçim: parça seç, bölümlere ayır ──
  function pickSong() {
    const n = st.env.night, a = M.act, sto = st.env.storm; let best = null, bs = -1e9;
    for (const s of SONGS) {
      if (M.last.includes(s)) continue;
      const sc = -Math.abs(s.night - n) * 2.4 - (n < 0.5 ? Math.abs(s.pulse - a) * 1.1 : s.pulse * 0.8) + (sto > 0.4 && s.minor ? 0.8 : 0) + R() * 2.1;
      if (sc > bs) { bs = sc; best = s; }
    }
    M.last.push(best); if (M.last.length > 4) M.last.shift(); return best;
  }
  function startSong(t) {
    const s = (M.song = pickSong()), n = st.env.night;
    if (!s.pA) for (const k of ['A', 'B']) { s['p' + k] = s[k][0].split('|').map((c) => parseChord(c.trim())); s['m' + k] = parseMelody(s[k][1]); }
    M.dark = n > 0.5; mood(M.dark ? 0.68 : 0.92); M.beat = 60 / (s.bpm * (M.dark ? 0.92 : 1) * (0.97 + 0.07 * M.act));
    M.key = s.tr + (R() < 0.3 ? (R() < 0.5 ? -1 : 1) : 0);
    M.comp = M.dark && s.comp === 'piano' ? 'epiano' : s.comp === 'guitar' && M.dark && R() < 0.4 ? 'epiano' : s.comp;
    const L = s.lead.slice(); if (R() < 0.5) L.push(L.shift());
    M.leads = L.filter((x) => x !== M.comp || x === 'guitar' || x === 'piano');
    const f = [{ k: 'A', from: 0, n: 4, role: 'in' }, { k: 'A', from: 0, n: 8, role: 'a', lead: M.leads[0] }, { k: 'B', from: 0, n: 8, role: 'b', lead: R() < 0.55 ? M.leads[1 % M.leads.length] : null }];
    if (!M.dark && R() < 0.6) f.push({ k: 'A', from: 0, n: 8, role: 'solo', lead: null });
    f.push({ k: 'A', from: 0, n: 8, role: 'a2', lead: M.leads[R() < 0.5 ? 0 : M.leads.length - 1] });
    if (R() < 0.4) f.push({ k: 'B', from: 0, n: 4, role: 'b2', lead: M.leads[0] });
    f.push({ k: 'A', from: 4, n: 4, role: 'out' }, { k: 'A', from: 0, n: 1, role: 'end' });
    M.secs = f; M.si = 0; M.bi = 0; M.t = t; M.prev = null; M.resting = false; M.pat = 0;
  }

  // ── Ezgiyi çalma: süsleme, sadeleştirme, küçük zaman kaymaları ──
  function phrase(bars, chords, t, inst, role) {
    // tiz kalan ezgiyi bir sekizli indir
    const o = []; let low = M.dark && (inst === 'clarinet' || inst === 'guitar') ? -12 : 0;
    if (inst !== 'piano' && Math.max(...bars.flat().map((n) => n.m)) + M.key > 82) low = -12;
    bars.forEach((bar, bi) => bar.forEach((n, ni) => {
      if (!n.m) return; let b = n.b, d = n.d, m = n.m; const strong = b === 0 || d >= 1;
      if (role !== 'a' && !strong && R() < 0.22 && o.length) { o[o.length - 1].d += d * M.beat; return; }                      // tekrarda sadeleştir
      if (role !== 'a' && d === 2 && R() < 0.3 && bi < bars.length - 1) { b += 0.5; d -= 0.5; }                                 // geciktir
      const tm = t + (bi * M.song.bar + b) * M.beat + (R() - 0.5) * 0.016, dur = d * M.beat, v = (strong ? 1 : 0.84) * (0.92 + 0.12 * R()) * (1 + 0.12 * Math.sin(Math.PI * (bi * M.song.bar + b) / (bars.length * M.song.bar)));
      // çarpma
      const pv = bar[ni - 1];
      if ((role === 'a' ? R() < 0.16 : R() < 0.3) && d >= 1 && inst !== 'piano' && pv && pv.m && Math.abs(pv.m - m) <= 4) {
        const up = [0, 2, 4, 5, 7, 9, 11].includes((m + 2) % 12) ? 2 : 1;
        o.push({ t: tm - 0.075, d: 0.075, m: m + up + M.key + low, v: v * 0.8, g: 1 });
        if (o.length > 1) { const p = o[o.length - 2]; p.d = Math.min(p.d, tm - 0.075 - p.t); }
      }
      o.push({ t: tm, d: dur, m: m + M.key + low, v, ch: chords[bi] });
    }));
    if (!o.length) return;
    M.low = low; M.mel = bars.map((bar) => bar.filter((n) => n.m && n.d >= 0.75).map((n) => n.m + M.key + low));   // eşlik bu notalardan kaçınır
    if (inst === 'clarinet' || inst === 'accordion') q.push({ t: o[0].t, f: () => blow(inst, o, (inst === 'accordion' ? 0.21 : 0.3) * (M.dark ? 0.8 : 1)) });
    else for (const n of o) q.push({ t: n.t, f: () => {
      const kind = inst === 'guitar' ? 'guitar' : M.dark ? 'epiano' : 'piano', v = n.v * (inst === 'guitar' ? 0.52 : 0.62);
      tone(kind, n.m, n.t, n.d * 1.25, v, CH[kind], 0.25);
      // altına akordan bir ses
      if (inst === 'guitar' && n.d > 0.45 && n.ch && !M.dark) {
        let h = 0; for (let k = 3; k <= 9 && !h; k++) if (n.ch.pcs.includes((((n.m - k - M.key) % 12) + 12) % 12)) h = n.m - k;
        if (h) tone(kind, h, n.t + 0.018, n.d, v * 0.55, CH[kind], 0.2);
      }
      else if (inst === 'piano' && n.d >= 1.4 * M.beat && role !== 'a') tone(kind, n.m + 12, n.t + 0.012, n.d, v * 0.22, CH[kind], 0.3);
    } });
  }

  // ── Bir ölçü yaz ──
  function writeBar() {
    const s = M.song, sec = M.secs[M.si], i = sec.from + M.bi, ch = s['p' + sec.k][i], nxs = M.bi + 1 < sec.n ? s['p' + sec.k][i + 1] : M.secs[M.si + 1] ? s['p' + M.secs[M.si + 1].k][M.secs[M.si + 1].from] : ch, tr = M.key, T = M.t, B = M.beat, len = s.bar * B, a = M.act * (M.dark ? 0.6 : 1), add = (b, f) => { const t = T + b * B; q.push({ t, f: () => f(t) }); };
    if (sec.role === 'end') {                  // bitiş: ana akor, uzun çınlama
      const home = parseChord(s.minor ? 'Am9' : 'C^9'), v = voicing(home, tr, 62);
      v.forEach((m, k) => add(0.12 * k, (t) => tone(M.comp, m, t, 4, 0.5 - k * 0.05, undefined, 0.7)));
      add(0.6, (t) => tone(M.comp, near(home.root + tr, 76), t, 4, 0.26, undefined, 0.7));
      add(0, (t) => { tone('bass', near(home.root + tr, 36), t, 2.4, 0.6, undefined, 0.4); padChord(t, 3.2, padNotes(home, tr), 0.75); });
      M.t = T + len + 3; M.si++; return;
    }
    if (i % 4 === 0) { M.mel = null; M.low = 0; }
    const thin = sec.role === 'in' || sec.role === 'out', solo = !sec.lead && !thin;
    if (M.bi === 0) M.pat = Math.floor(R() * 3);
    // ezgi: dört ölçülük cümleler
    if (sec.lead && i % 4 === 0 && sec.n - M.bi >= 4 && !(sec.role !== 'a' && M.bi === 4 && R() < 0.2) && !(M.dark && sec.role === 'b' && R() < 0.4)) phrase(s['m' + sec.k].slice(i, i + 4), s['p' + sec.k].slice(i, i + 4), T, sec.lead, sec.role);
    const mel = M.mel && M.mel[i % 4], v = voicing(ch, tr, (M.comp === 'guitar' ? 61 : 63) + (M.low ? -4 : 0));
    // eşlik
    const set = s.bossa && !M.dark ? COMP.bossa : COMP[s.bar], pat = thin || (M.dark && M.bi % 2) || (sec.lead && R() < 0.18) ? COMP.sparse[s.bar] : set[M.pat % set.length], kv = (M.dark ? 0.44 : 0.5) * (thin ? 0.85 : 1);
    for (const [b, k, w] of pat) {
      if (b > 0 && w < 0.7 && R() < (M.dark ? 0.3 : 0.12)) continue; const j = (R() - 0.5) * 0.014 / B;
      if (k === 'c') {
        for (let c = 1; c < 4; c++) if (!rubs(v[c], mel)) add(b + j + c * 0.012 / B, (t) => tone(M.comp, v[c], t, B * 0.9, kv * w * (0.8 + 0.1 * R()), undefined, 0.12));
      }
      else if (!rubs(v[k], mel)) add(Math.max(0, b + j), (t) => tone(M.comp, v[k], t, Math.max(B * 1.6, len - b * B - 0.05), kv * w * (0.86 + 0.2 * R()), undefined, 0.22));
    }
    // tek tük parıltılar
    if (solo && R() < 0.5) {
      const hi = near(ch.pcs[(R() * ch.pcs.length) | 0] + tr, 80), b = Math.floor(R() * s.bar * 2) / 2;
      add(b, (t) => tone(M.dark || M.comp === 'epiano' ? 'epiano' : 'piano', hi, t, 1.6, 0.26, undefined, 0.4));
      if (R() < 0.5) add(b + 0.5, (t) => tone('piano', near(ch.pcs[1] + tr, 78), t, 1.6, 0.18, undefined, 0.4));
    }
    // örtü
    if (!(thin && sec.role === 'in' && M.bi < 1)) add(0, (t) => padChord(t, len, padNotes(ch, tr, mel), (M.dark ? 0.8 : 0.62) * (thin ? 0.85 : 1)));
    // bas
    if (sec.role !== 'in' || M.bi >= 2) for (const [b, k, d, w, need] of BASS[s.bar]) {
      if (need > a + 0.12) continue;
      const r = near(ch.bass + tr, 36), nr = near(nxs.bass + tr, 36), m = k === 'R' ? r : k === '5' ? (ch.bass === ch.root ? (r + (ch.iv[2] === 6 ? 6 : 7) > 45 ? r - 5 + (ch.iv[2] === 6 ? -1 : 0) : r + ch.iv[2]) : r) : nr + (nr <= r ? 2 : -1);
      if (k === 'a' && Math.abs(nr - r) < 2) continue;
      add(b, (t) => tone('bass', m < 28 ? m + 12 : m, t, d * B, w * 0.8 * (thin ? 0.8 : 1), undefined, 0.09));
    }
    // fırça davul: limanın hareketiyle girer
    const D = DRUM[s.bar], dl = M.dark ? 0 : thin ? 0 : a < 0.28 ? 0 : a < 0.5 ? 1 : a < 0.72 ? 2 : 3;
    if (dl) {
      for (const b of D.s) add(b, (t) => drum('swish', t, 0.34 + 0.08 * R()));
      for (const b of D.t) add(b, (t) => drum('tap', t + 0.004 * R(), (dl > 1 ? 0.5 : 0.32) * (0.85 + 0.3 * R())));
      if (dl > 1) for (const b of D.k) add(b, (t) => drum('kick', t, 0.62));
      if (dl > 1) for (let b = 0; b < s.bar; b += 0.5) add(b + (b % 1 ? 0.04 : 0), (t) => drum('shake', t, (b % 1 ? 0.34 : 0.2) * (0.8 + 0.4 * R())));
      // kısık telli nabız
      if (dl > 2) for (let b = 0, k = 0; b < s.bar; b += 0.5, k++) {
        const m = v[[0, 2, 1, 3][k % 4]]; add(b, (t) => tone('guitar', m, t, 0.07, (k % 2 ? 0.42 : 0.6) * (0.85 + 0.3 * R()), CH.pulse, 0.03));
      }
    }
    M.t = T + len; if (++M.bi >= sec.n) { M.bi = 0; M.si++; }
  }

  M.tick = (dt = 0.1) => {
    const now = ctx.currentTime; M.act += (st.env.activity - M.act) * Math.min(1, dt / 6);
    if (!bank.has('musicReady')) return;
    if (M.t < 0) M.t = now + (st.quick ? 0.3 : 2.5);
    if (M.t < now) M.t = now + 0.15;           // uzun bir takılma olduysa kaldığı yerden sürdür
    while (M.t < now + LOOK) {
      if (M.resting) { startSong(M.t); continue; }
      // parça arası sessizlik: limanı dinle
      if (M.si >= M.secs.length) { M.resting = true; M.t += (st.quick ? 2 : (14 - 8 * M.act) + R() * 14 + (M.dark ? 8 : 0)); continue; }
      writeBar(); q.sort((x, y) => x.t - y.t);
    }
    while (q.length && q[0].t < now + LOOK - 0.3) {
      const e = q.shift(); if (e.t > now - 0.12) { if (e.t < now) { const d = now + 0.005 - e.t; if (d > 0.05) continue; } e.f(); }
    }
    padLP.frequency.setTargetAtTime((M.dark ? 850 : 1250) + 350 * Math.sin(now * 0.11) + 500 * M.act, now, 1.5);
  };
  M.CH = CH; M.voices = () => live(ctx.currentTime);
  return M;
}

// ───────────────────────────── 5. Çevre sesleri ─────────────────────────────
// Her yatak sürekli çalan bir döngüdür; duyulmayacak kadar kısıldığında tamamen durdurulur.
function createAmbience(ctx, out, verb, bank, st, R, shot) {
  const lay = {};
  const bed = (name, buf, rate, wire) => {
    const g = ctx.createGain(); g.gain.value = 0; (wire ? wire(g) : g).connect(out); lay[name] = { g, buf, rate, src: null, v: 0, off: 0 }; return g;
  };
  bed('water', 'water', 1); bed('sea', 'sea', 1); bed('rain', 'rain', 1); bed('hum', 'hum', 1); bed('city', 'city', 1);
  bed('crickets', 'crickets', 1); bed('ship', 'ship', 1);
  const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 300; wf.Q.value = 0.5;
  bed('wind', 'wind', 1, (g) => { g.connect(wf); return wf; });
  // halatlarda ıslık
  const w1 = ctx.createBiquadFilter(), w2 = ctx.createBiquadFilter(), wm = ctx.createGain(); w1.type = w2.type = 'bandpass';
  w1.Q.value = 16; w2.Q.value = 22; w1.frequency.value = 620; w2.frequency.value = 960;
  bed('rig', 'wind', 1.13, (g) => { g.connect(w1); g.connect(w2); w1.connect(wm); w2.connect(wm); return wm; });
  const A = { acc: 0, t: 0, next: { gull: 3 + R() * 5, splash: 1, halyard: 2, beep: 12 + R() * 20, clank: 6, bell: 30 + R() * 30 }, gust: 0, near: 0 };
  const set = (name, lufs, tau, rate) => {      // hedef düzey LUFS; döngüler -20 LUFS'a eşitlenmiştir
    const L = lay[name], now = ctx.currentTime, v = lufs < -62 ? 0 : dB(lufs + 20);
    if (v > 0 && !L.src) {
      const b = bank.get(ctx, L.buf); if (!b) return; L.src = ctx.createBufferSource(); L.src.buffer = b; L.src.loop = true;
      L.src.playbackRate.value = L.rate; L.src.connect(L.g); L.src.start(now, R() * b.duration);
    }
    if (L.src && v === 0) {
      L.off += 0.1; if (L.off > 6) { try { L.src.stop(); L.src.disconnect(); } catch { /* zaten durmuş */ } L.src = null; L.off = 0; }
    } else L.off = 0;
    if (Math.abs(v - L.v) > 0.002 * (1 + L.v * 5) || (v === 0 && L.v)) { L.v = v; L.g.gain.setTargetAtTime(v, now, tau); }
    if (rate && L.src) L.src.playbackRate.setTargetAtTime(rate, now, 1);
  };
  A.update = (dt) => {
    A.acc += dt; if (A.acc < 0.1) return; dt = A.acc; A.acc = 0; A.t += dt;
    const e = st.env, z = e.zoom, w = Math.max(e.wind, e.storm * 0.9), t = A.t, now = ctx.currentTime, day = 1 - e.night, calm = 1 - Math.min(1, Math.max(e.storm, e.rain) * 1.4);
    // Birbirine uymayan yavaş dalgalar: rüzgârın soluğu
    const g = 0.5 + 0.22 * Math.sin(t * 0.43) + 0.16 * Math.sin(t * 0.97 + 1.3) + 0.12 * Math.sin(t * 2.21 + 0.4);
    A.gust += (g - A.gust) * Math.min(1, dt * 2); const gu = A.gust;
    set('water', -39 + 8 * z + 5 * w + 1.5 * e.tide, 0.8, 0.94 + 0.05 * e.tide + 0.1 * w); set('sea', -45 + 9 * w + 5 * e.storm + 3 * (1 - z), 1.2);
    set('wind', w < 0.04 ? -99 : -53 + 22 * Math.pow(w, 0.7) + 9 * (gu - 0.5) * (0.4 + w), 0.35);
    wf.frequency.setTargetAtTime(190 + 520 * w * (0.45 + gu), now, 0.4);
    set('rig', w < 0.32 ? -99 : -41 + 13 * w + 18 * (gu - 0.55), 0.3);
    w1.frequency.setTargetAtTime(470 + 230 * w + 210 * gu, now, 0.35);
    w2.frequency.setTargetAtTime(760 + 280 * w + 330 * gu, now, 0.5); wm.gain.value = 3.2;
    set('rain', e.rain < 0.02 ? -99 : -45 + 17 * Math.pow(e.rain, 0.6) + 1.5 * z, 1);
    set('hum', -51 + 10 * e.activity + 5 * z + (e.level - 1) * 0.35, 1.2);
    set('city', -52 + e.level * 0.9 + 4 * (1 - z) - 2 * e.night, 2);
    set('crickets', e.night < 0.45 || w > 0.55 || e.rain > 0.25 ? -99 : -55 + 8 * e.night - 5 * e.activity - 10 * w, 2.5);
    A.near += (e.shipNear - A.near) * Math.min(1, dt / 14);   // yanaşıp kalan geminin sesi 15-30 saniyede geri çekilir
    set('ship', e.shipNear < 0.03 ? -99 : -46 + 15 * e.shipNear + 3 * z - 10 * Math.min(A.near, e.shipNear), 0.9);
    // Tek tük olaylar
    const N = A.next; for (const k in N) N[k] -= dt;
    if (N.gull <= 0) {
      const p = R() * 1.6 - 0.8, far = 0.25 + 0.6 * R() * (1.2 - z * 0.5), n = R() < 0.25 ? 2 + (R() * 2 | 0) : 1;
      if (day > 0.5 && calm > 0.4) for (let i = 0; i < n; i++) shot('gull', { pan: p + (R() - 0.5) * 0.5, vol: (i ? 0.6 : 1) * (0.55 + 0.6 * R()) * dB(-9 * far), far: 0.25 + far * 0.6, delay: i * (0.5 + R() * 1.4), amb: 1 });
      N.gull = 7 - Math.log(1 - R() * 0.98) * (day > 0.5 ? 18 : 30);
    }
    if (N.splash <= 0) {
      if (z > 0.15) shot('splash', { pan: R() * 1.4 - 0.7, vol: (0.35 + 0.6 * R()) * (0.35 + 0.65 * z) * (0.8 + w), rate: 0.9 + 0.12 * e.tide, amb: 1 });
      N.splash = 2.2 + R() * (8 - 4 * w);
    }
    if (N.halyard <= 0) {
      if (w > 0.25 && z > 0.2) shot('halyard', { pan: R() * 1.6 - 0.8, vol: (0.4 + 0.6 * R()) * Math.min(1, w * 1.3), far: 0.3, amb: 1 });
      N.halyard = 1.2 + R() * (9 - 7 * w);
    }
    if (N.beep <= 0) {
      if (e.activity > 0.2 && calm > 0.3) shot('beeper', { pan: R() * 1.6 - 0.8, vol: (0.5 + 0.5 * R()) * Math.sqrt(e.activity), far: 0.7, amb: 1 });
      N.beep = 22 + R() * 45;
    }
    if (N.clank <= 0) {
      if (e.activity > 0.12) shot(R() < 0.5 ? 'lock' : 'land', { pan: R() * 1.8 - 0.9, vol: dB(-15 - 6 * R()) * (0.5 + 0.6 * e.activity), far: 0.75, amb: 1 });
      N.clank = 4 + R() * (22 - 15 * e.activity);
    }
    if (N.bell <= 0) {
      if (calm < 0.6 || e.night > 0.5 || R() < 0.35) shot('bell_buoy', { pan: 0.35 + R() * 0.4, vol: 0.3 + 0.2 * w, far: 0.6, amb: 1 });
      N.bell = 45 + R() * 70;
    }
  };
  return A;
}

// ───────────────────────────── 6. Arayüz ─────────────────────────────
// Örnek bankası: önce Worker'da hesaplar; olmazsa ana iş parçacığında, aralara nefes koyarak.
function createBank() {
  const raw = new Map(), bufs = new Map(), wait = []; let left = 1, musicLeft = 1, music = new Set(), started = false, kit = null;
  const count = (names, mus) => { left = names.length; music = new Set(mus); musicLeft = names.filter((n) => music.has(n)).length; };
  const put = (n, r) => { if (r) raw.set(n, r); left--; if (music.has(n)) musicLeft--; if (left <= 0) while (wait.length) wait.pop()(); };
  function local() {
    try {
      kit = kit || dspKit(); const names = kit.names.filter((n) => !raw.has(n) && !bufs.has(n)); count(names, kit.music);
      const go = () => {
        const n = names.shift(); if (!n) { kit = null; return; } let r = null;
        try { r = kit.render(n); } catch { /* bu ses eksik kalır */ } put(n, r); setTimeout(go, 24);
      };
      go();
    } catch { /* ses yok, oyun sürer */ }
  }
  return {
    start(canBlock) {                          // canBlock: Worker yoksa ana iş parçacığında başlayabilir miyiz
      if (started) { if (canBlock === true && this.pending) { this.pending = false; local(); } return; } started = true;
      try {
        const src = 'const kit=(' + dspKit.toString() + ')();postMessage({names:kit.names,music:kit.music});for(const n of kit.names){const r=kit.render(n);postMessage({n,r},r.ch.map(c=>c.buffer));}postMessage({end:1});';
        const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), w = new Worker(url); let got = false;
        w.onmessage = (e) => {
          got = true; const d = e.data; if (d.names) count(d.names, d.music);
          else if (d.end) { w.terminate(); URL.revokeObjectURL(url); } else put(d.n, d.r);
        };
        w.onerror = (e) => { e.preventDefault?.(); w.terminate(); if (!got && !canBlock) this.pending = true; else local(); };
      } catch { if (canBlock) local(); else this.pending = true; }
    },
    pending: false,
    has: (n) => (n === 'musicReady' ? musicLeft <= 0 : raw.has(n) || bufs.has(n)),
    get(ctx, n) {
      let b = bufs.get(n); if (b) return b; const r = raw.get(n); if (!r) return null;
      b = ctx.createBuffer(r.ch.length, r.ch[0].length, r.sr);
      r.ch.forEach((c, i) => (b.copyToChannel ? b.copyToChannel(c, i) : b.getChannelData(i).set(c))); bufs.set(n, b);
      raw.delete(n); return b;
    },
    ready: () => new Promise((ok) => (left <= 0 ? ok() : wait.push(ok))),
    get progress() { return left; },
  };
}

const MAX_SFX = 22;                            // aynı anda en çok efekt sesi
const curve = (v) => Math.pow(Math.max(0, v) / 0.8, 1.6);   // sürgü 0.8 = tasarlanan düzey
const PENTA = [0, 2, 4, 7, 9];                 // kazanç sesi zincirleri için beş sesli dizi
export const coinRate = (step) => Math.pow(2, (PENTA[step % 5] + 12 * Math.floor(step / 5)) / 12);

// Çağıranın verdiği hızı en yakın uyumlu basamağa oturtur: 1.07 gibi ara değerler müzikle çatışmaz
function snapRate(rate, steps) {
  const s = 12 * Math.log2(rate), o = Math.floor(s / 12); let best = 0, d = 99;
  for (const k of [...steps, 12]) if (Math.abs(o * 12 + k - s) < d) { d = Math.abs(o * 12 + k - s); best = o * 12 + k; }
  return Math.pow(2, best / 12);
}

function createEngine(ctx, bank, st) {
  const R = rand(st.seed), G = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  // Çıkış zinciri: toplam → sınırlayıcı → yumuşak tavan (-1,2 dBFS)
  const sum = G(), lim = ctx.createDynamicsCompressor(), post = G(dB(-2.68)),   // -2,68 dB: sınırlayıcının kendi eklediği kazancı geri alır
     clip = ctx.createWaveShaper(), master = G(0);
  lim.threshold.value = -7; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.22;
  const n = 2049, c = new Float32Array(n), lin = 0.66, top = 0.87;
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1) * 2 - 1, a = Math.abs(x) * 2; c[i] = Math.sign(x) * (a <= lin ? a : lin + (top - lin) * Math.tanh((a - lin) / (top - lin)));
  }
  clip.curve = c; const pre = G(0.5); sum.connect(lim); lim.connect(post); post.connect(master); master.connect(pre);
  pre.connect(clip); clip.connect(ctx.destination);
  const verb = G(), rev = ctx.createConvolver(), rout = G(1); rev.normalize = false; verb.connect(rev); rev.connect(rout); rout.connect(sum);
  const music = G(), duck = G(), mverb = G(), sfx = G(), sverb = G(), amb = G(), averb = G(); music.connect(duck);
  duck.connect(sum); mverb.connect(verb); sfx.connect(sum); sverb.connect(verb); amb.connect(sum); averb.connect(verb);
  const E = { ctx, out: clip, music: null, voices: [], lastPlay: {}, combo: 0, comboT: -9, tired: 0 };
  let irSet = false;

  function volumes(tau = 0.05, first = false) {
    const v = st.vol, t = ctx.currentTime, s = (p, x) => { if (first) p.gain.value = x; else p.gain.setTargetAtTime(x, t, tau); };
    master.gain.setTargetAtTime(st.muted || st.held ? 0 : curve(v.master), t, tau); s(music, curve(v.music));
    s(mverb, curve(v.music)); s(sfx, curve(v.sfx)); s(sverb, curve(v.sfx)); s(amb, curve(v.ambience ?? v.sfx));
    s(averb, curve(v.ambience ?? v.sfx));
  }
  // Tonu parçaya uydur: Re üstüne yazılmış sesi, çalan dizinin I, IV ya da V. derecesine en kısa yoldan taşı
  const toward = (from, targets) => {
    let b = 99; for (const x of targets) { const d = ((x - from) % 12 + 18) % 12 - 6; if (Math.abs(d) < Math.abs(b)) b = d; } return b;
  };
  const shift = (tone) => {
    if (!tone) return 1; const k = E.music.key;
    return Math.pow(2, toward(2, tone === 'key' ? [k, k + 5, k + 7] : [k, k + 2, k + 4, k + 5, k + 7, k + 9]) / 12);
  };

  function shot(name, { pan = 0, vol = 1, rate = 1, far = 0, delay = 0, amb: isAmb = 0, loop = false } = {}) {
    const d = SFX[name] || (loop && SFX[name.replace('_loop', '')]); if (!d) return null; const now = ctx.currentTime, t = now + delay, V = E.voices;
    if (!(vol > 0.0005) || !Number.isFinite(rate) || rate <= 0) return null;
    if (!isAmb && !loop) { if (now - (E.lastPlay[name] ?? -9) < (d.gap || 0)) return null; E.lastPlay[name] = now; }
    const b = bank.get(ctx, d.v ? name + ((R() * d.v) | 0) : name); if (!b) return null;
    let same = 0, weak = null;
    for (let i = V.length - 1; i >= 0; i--) {
      const x = V[i]; if (x.end < now) { V.splice(i, 1); continue; } if (x.name === name) same++;
      if (!weak || x.pri < weak.pri || (x.pri === weak.pri && x.end < weak.end)) weak = x;
    }
    const pri = isAmb ? 0 : d.pri || 0;
    if (same >= (d.max || 3)) {
      const o = V.find((x) => x.name === name); if (isAmb) return null; o.kill();
    } else if (V.length >= MAX_SFX) { if (weak.pri > pri) return null; weak.kill(); }
    const s = ctx.createBufferSource(), g = G(vol * dB(d.lufs + 20)), r = Math.min(4, Math.max(0.25, rate * shift(d.tone) * (1 + (d.jit || 0) * (R() * 2 - 1))));
    s.buffer = b; s.loop = loop; s.playbackRate.value = r; s.connect(g); let o = g, p = null;
    if (far > 0) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.3;
      f.frequency.value = 5200 * Math.pow(0.12, Math.min(1, far)); o.connect(f); o = f;
    }
    if (ctx.createStereoPanner) { p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan || 0)); o.connect(p); o = p; }
    o.connect(isAmb ? amb : sfx); const wet = (d.wet || 0) + far * 0.35; let wg = null;
    if (wet > 0) { wg = G(wet); o.connect(wg); wg.connect(isAmb ? averb : sverb); }
    s.start(t);
    const vc = { name, pri, end: loop ? 1e9 : t + b.duration / r, kill() {
      const k = ctx.currentTime; g.gain.setTargetAtTime(0, k, 0.02); try { s.stop(k + 0.15); } catch { /* bitmiş */ }
      const i = V.indexOf(vc); if (i >= 0) V.splice(i, 1);
    }, g, s, p, base: dB(d.lufs + 20) };
    V.push(vc);
    s.onended = () => { o.disconnect(); if (wg) wg.disconnect(); };
    if (d.duck && !isAmb) {
      duck.gain.cancelScheduledValues(t); duck.gain.setTargetAtTime(dB(-d.duck * Math.min(1, vol)), t, 0.12);
      duck.gain.setTargetAtTime(1, t + Math.min(3.4, b.duration * 0.55), 0.9);
    }
    return vc;
  }
  E.play = (name, o = {}) => {
    if (name === 'coin') {                     // art arda gelen kazançlar: perde beşli dizide yükselir, düzey hafifçe geri çekilir
      const now = ctx.currentTime, gap = now - E.comboT; if (gap < SFX.coin.gap) return null;
      E.combo = gap < 0.9 ? Math.min(E.combo + 1, 9) : 0; E.tired = Math.max(0, E.tired - gap * 0.5) + 1; E.comboT = now;
      return shot('coin', { ...o, rate: o.rate > 0 ? snapRate(o.rate, PENTA) : coinRate(E.combo > 6 ? 4 + (E.combo % 3) : E.combo), vol: (o.vol ?? 1) * dB(-Math.min(5, E.tired * 0.5)) });
    }
    if (name === 'perfect' && o.rate > 0) return shot(name, { ...o, rate: snapRate(o.rate, [0, 5, 7]) });   // akor kalır: I, IV, V
    return shot(name, o);
  };
  E.loop = (name, o = {}) => {
    const v = shot(name + '_loop', { ...o, loop: true, vol: Math.max(0.001, o.vol ?? 1) }); if (!v) return null;
    return { set({ vol, rate, pan } = {}) {
      const t = ctx.currentTime; if (vol != null) v.g.gain.setTargetAtTime(vol * v.base, t, 0.06);
      if (rate != null) v.s.playbackRate.setTargetAtTime(Math.max(0.2, rate), t, 0.08);
      if (pan != null && v.p) v.p.pan.setTargetAtTime(pan, t, 0.05);
    }, stop() { v.kill(); } };
  };
  E.music = createMusic(ctx, music, mverb, bank, st, R); const A = createAmbience(ctx, amb, averb, bank, st, R, shot);
  E.tick = (dt) => { if (!irSet && bank.has('ir')) { rev.buffer = bank.get(ctx, 'ir'); irSet = true; } E.music.tick(dt); };
  E.update = (dt) => A.update(dt); E.volumes = volumes; volumes(0.4, true); return E;
}

const unit = (v, d) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);

// opts: { context: hazır (Offline)AudioContext, seed, quick: ilk parçayı bekletmeden başlat, log: notaları kaydet, bank: başka bir örnekten hazır banka }
export function createAudio(opts = {}) {
  const st = { vol: { master: 0.8, music: 0.8, sfx: 0.8, ambience: undefined }, muted: false, held: false, seed: opts.seed || (Date.now() % 1e9) + 1, quick: !!opts.quick, log: !!opts.log, env: { night: 0, rain: 0, wind: 0.2, storm: 0, activity: 0.3, zoom: 0.5, tide: 0, shipNear: 0, level: 1 } };
  const bank = opts.bank || createBank(); let E = null, tries = 0, timer = 0, sleep = 0;
  const safe = (f) => { try { return f(); } catch (e) { if (opts.log) console.warn(e); return null; } };
  if (typeof window !== 'undefined' || opts.context) safe(() => bank.start(!!opts.context));

  function wake() {                            // bağlamı duruma göre uyandır ya da uyut (sessizken işlemci harcamaz)
    if (!E || opts.context) return; clearTimeout(sleep); const c = E.ctx;
    if (st.held || st.muted) sleep = setTimeout(() => safe(() => c.state === 'running' && c.suspend().catch(() => {})), 260);
    else if (c.state !== 'running') c.resume().catch(() => {});
  }
  const api = {
    unlock() {
      return safe(() => {
        if (!E) {
          const AC = opts.context ? null : typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
          if (!opts.context && (!AC || tries++ > 4)) return false;
          const ctx = opts.context || new AC({ latencyHint: 'balanced' }); E = createEngine(ctx, bank, st); bank.start(true);
          if (!opts.context) { timer = setInterval(() => safe(() => { if (E.ctx.state === 'running') E.tick(0.2); }), 200); timer.unref?.(); }
        }
        wake(); return true;
      }) || false;
    },
    setVolume(v = {}) {
      for (const k of ['master', 'music', 'sfx', 'ambience']) if (Number.isFinite(v[k])) st.vol[k] = Math.min(1, Math.max(0, v[k]));
      safe(() => E && E.volumes());
    },
    getVolume: () => ({ ...st.vol }),
    play(name, o) { if (!E || st.muted || st.held) return false; return !!safe(() => E.play(ALIAS[name] || name, o || {})); },
    // Süren sesler ('trolley', 'hoist'): const h = audio.loop('hoist'); h.set({ rate, vol, pan }); h.stop();
    loop(name, o) {
      const h = E && !st.muted && !st.held ? safe(() => E.loop(name, o || {})) : null;
      return { set: (v) => { if (h) safe(() => h.set(v)); }, stop: () => { if (h) safe(() => h.stop()); } };
    },
    update(dt, env) {
      if (env) {
        const e = st.env; e.night = unit(env.night, e.night); e.rain = unit(env.rain, e.rain); e.wind = unit(env.wind, e.wind);
        e.storm = unit(env.storm, e.storm); e.activity = unit(env.activity, e.activity); e.zoom = unit(env.zoom, e.zoom);
        e.shipNear = unit(env.shipNear, e.shipNear); if (Number.isFinite(env.tide)) e.tide = Math.min(1, Math.max(-1, env.tide));
        if (Number.isFinite(env.level)) e.level = Math.min(10, Math.max(1, env.level));
      }
      if (!E || !(dt > 0) || (!opts.context && E.ctx.state !== 'running')) return;
      try { E.update(Math.min(dt, 0.5)); if (opts.context) E.tick(dt); } catch (e) { if (opts.log) console.warn(e); }
    },
    suspend() { st.held = true; safe(() => { if (E) { E.volumes(0.05); wake(); } }); },
    resume() { st.held = false; safe(() => { if (E) { wake(); E.volumes(0.15); } }); },
    get muted() { return st.muted; }, set muted(b) { api.setMuted(b); },
    setMuted(b) { st.muted = !!b; safe(() => { if (E) { E.volumes(0.05); wake(); } }); return st.muted; },
    toggleMute: () => api.setMuted(!st.muted),
    get unlocked() { return !!E && E.ctx.state === 'running'; },
    get song() { return E && E.music.song && !E.music.resting ? E.music.song.name : ''; },          // "çalan parça" yazısı için
    get stats() {
      return E ? { sfx: E.voices.length, music: E.music.voices(), notes: E.music.count, left: bank.progress, state: E.ctx.state } : null;
    },
    ready: () => bank.ready(), names: SOUND_NAMES, bank, _engine: () => E,
    dispose() { clearInterval(timer); clearTimeout(sleep); safe(() => E && !opts.context && E.ctx.close()); E = null; },
  };
  return api;
}
