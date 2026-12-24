// Kayıt eşitleme: oyun claude.ai üzerinde açıldığında kayıt, oyuncunun kendi hesabında da saklanır (yalnız kendisi görür).
// Başka yerde (ör. kendi sunucunda) bu modül sessizce devre dışı kalır; kayıt tarayıcıda tutulur.
const te = new TextEncoder(), td = new TextDecoder();
async function pack(o) { const s = JSON.stringify(o); if (!self.CompressionStream) return { j: s }; const b = new Uint8Array(await new Response(new Blob([te.encode(s)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); let t = ''; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192)); return { z: btoa(t) }; }
async function unpack(d) { if (d.j) return JSON.parse(d.j); const t = atob(d.z), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return JSON.parse(td.decode(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())); }
export class Cloud {
  constructor() { this.ready = false; this.doc = null; this.busy = false; this.last = 0; }
  // Buluttaki kaydı getirir: { at, save } ya da null
  async open() {
    try {
      const c = window.claude; if (!c?.use) return null; const [user, db] = await Promise.all([c.use('user'), c.use('db')]); if (!user || !db) return null; const id = await user.id(); if (!id) return null;
      this.doc = db.doc(`data/users/${id}/save`); const s = await this.doc.get(); if (s.metadata?.fromCache && !s.exists) { this.doc = null; return null; } if (!s.exists) return { at: 0 }; const d = s.data(); return { at: d.at || 0, save: d.at ? await unpack(d) : null };
    } catch (e) { console.warn('bulut kaydı yok', e?.message); this.doc = null; return null; }
  }
  async put(save, at, force) { if (!this.ready || !this.doc || this.busy || (!force && Date.now() - this.last < 45000)) return; this.busy = true; try { await this.doc.set({ ...(await pack(save)), at, level: save.level }); this.last = Date.now(); } catch (e) { console.warn('buluta yazılamadı', e?.message); if ((this.err = (this.err || 0) + 1) > 3) this.ready = false; } this.busy = false; }
}
