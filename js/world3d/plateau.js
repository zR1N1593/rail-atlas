// PLATEAU の建物を列車の近くだけ読み込む。どの地域にデータがあるかは js/data/plateau.js。
// 描画と、OpenStreetMap の建物との使い分けは city.js が行う。
(function (RA) {
  const API = 'https://api.plateauview.mlit.go.jp/datacatalog/3dtiles/', LOAD = 350, DROP = 800, PARALLEL = 6, KX = 111320, KZ = 110570;
  RA.PlateauSource = class {
    constructor(proj, onTile, onDrop, photos = true, bc1 = false) {
      Object.assign(this, { proj, onTile, onDrop, photos, bc1, areas: new Map(), tiles: new Map(), jobs: new Map(), next: 1, busy: 0, used: false, errors: 0, retry: {}, worker: null });
      const [lon0, lat0] = proj.toLonLat({ x: 0, z: 0 }); this.origin = { lon0, lat0, kx: KX * Math.cos(lat0 * Math.PI / 180), kz: KZ };
      try {
        this.blob = URL.createObjectURL(new Blob(['(' + RA.plateauWorker + ')((' + window.DRACO_SOURCE + ')())'], { type: 'text/javascript' }));
        this.workers = [0, 1, 2].map(() => { const w = new Worker(this.blob); w.onmessage = ({ data }) => { const j = this.jobs.get(data.id); this.jobs.delete(data.id); if (j) j(data); }; w.onerror = (e) => { console.warn('PLATEAU: ' + e.message); this.dispose(); }; return w; }); this.worker = this.workers[0];
      } catch (e) { console.warn('PLATEAU を使えません: ' + e.message); }
    }
    decode(url, transform, size = 2048) { return new Promise((ok) => { const id = this.next++; this.jobs.set(id, ok); this.workers[id % 3].postMessage({ id, url, transform, photos: this.photos, bc1: this.bc1 ? size : 0, proj: this.origin }); }); }
    // 自治体1つ分のタイル一覧(末端=一番細かいものだけ)
    async list(slug) {
      if (this.photos && slug.includes('-lod2-notexture-')) { try { const l = await this.list(slug.replace('-notexture-', '-texture-')); if (l.length) return l; } catch (e) { /* 写真つきがない地域 */ } }
      const out = [], json = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
      const mul = (a, b) => { if (!a) return b; if (!b) return a; const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
      const walk = async (n, url, m) => {
        m = mul(m, n.transform); const c = n.content && (n.content.uri || n.content.url), kids = n.children || [];
        if (c && /\.json(\?|$)/.test(c)) { const u = new URL(c, url).href; await walk((await json(u)).root, u, m); }
        else if (c && (!kids.length || (n.refine || '').toUpperCase() === 'ADD')) {
          const R = ((n.content.boundingVolume || n.boundingVolume || {}).region) || (n.boundingVolume || {}).region;
          if (R) { const a = this.proj.toXZ(R[0] * 180 / Math.PI, R[3] * 180 / Math.PI), b = this.proj.toXZ(R[2] * 180 / Math.PI, R[1] * 180 / Math.PI); out.push({ url: new URL(c, url).href, transform: m, x0: a.x, z0: a.z, x1: b.x, z1: b.z, state: 'idle' }); }
        }
        for (const k of kids) await walk(k, url, m);
      };
      const u = slug.startsWith('http') ? slug : API + slug + '/tileset.json'; await walk((await json(u)).root, u, null);
      return out;
    }
    // points: 列車の位置と、その先の線路上の点。先にある点ほど後回しにする
    update(points) {
      if (!this.worker) return;
      const p = points[0];
      const [lon, lat] = this.proj.toLonLat(p), dx = (LOAD + 900) / this.origin.kx, dz = (LOAD + 900) / KZ;
      for (const [slug, w, s, e, n] of RA.plateauIndex) if (!this.areas.has(slug) && lon > w - dx && lon < e + dx && lat > s - dz && lat < n + dz) {
        this.areas.set(slug, []);
        this.list(slug).then((l) => { l.listed = true; this.areas.set(slug, l); }).catch((err) => {
          this.errors++; console.warn("PLATEAU " + slug + ": " + err.message);
          const n = (this.retry[slug] = (this.retry[slug] || 0) + 1); if (n < 4) setTimeout(() => this.areas.delete(slug), 5000 * n); // 通信の失敗は間をおいて再試行
        });
      }
      let best = null, bd = Infinity;
      for (const l of this.areas.values()) for (const t of l) {
        if (t.state !== "idle" && t.state !== "ready") continue;
        let near = Infinity, cost = Infinity; points.forEach((q, i) => { const d = Math.hypot(Math.max(t.x0 - q.x, 0, q.x - t.x1), Math.max(t.z0 - q.z, 0, q.z - t.z1)); near = Math.min(near, d); if (d < LOAD) cost = Math.min(cost, d + i * 80); });
        if (t.state === "idle") { if (cost < bd) { bd = cost; best = t; t.close = points.some((q) => Math.hypot(Math.max(t.x0 - q.x, 0, q.x - t.x1), Math.max(t.z0 - q.z, 0, q.z - t.z1)) < 60); } }
        else if (near > DROP) { t.state = "idle"; this.onDrop(t); t.data = null; }
      }
      if (best && this.busy < PARALLEL) {
        best.state = 'loading'; this.busy++;
        this.decode(best.url, best.transform, best.close ? 4096 : 2048).then(({ out, error }) => {
          this.busy--; if (!this.worker) return;
          if (error) { best.tries = (best.tries || 0) + 1; best.state = "failed"; if (best.tries < 3) setTimeout(() => { best.state = "idle"; }, 4000 * best.tries); this.errors++; console.warn('PLATEAU: ' + error + ' ' + best.url); return; }
          best.state = 'ready'; if (out) { this.used = true; this.onTile(best, out); }
        });
      }
    }
    progress(points) { // 近くの建物タイル [済み, 全体]。一覧を読んでいる間は、その地域を1つと数える
      let a = 0, b = 0; if (!this.worker) return [1, 1];
      for (const [slug, l] of this.areas) { if (!l.listed) { b++; if (this.retry[slug]) a++; continue; } for (const t of l) if (points.some((q) => Math.hypot(Math.max(t.x0 - q.x, 0, q.x - t.x1), Math.max(t.z0 - q.z, 0, q.z - t.z1)) < LOAD)) { b++; if (t.state === 'ready' || t.state === 'failed') a++; } }
      return [a, b];
    }
    dispose() { if (this.workers) this.workers.forEach((w) => w.terminate()); this.worker = null; if (this.blob) URL.revokeObjectURL(this.blob); }
  };
})(window.RA = window.RA || {});
