// PLATEAU の建物を、線路に沿って列車の前方から順に先読みする。どの地域にデータがあるかは js/data/plateau.js。
// 描画と、OpenStreetMap の建物との使い分けは city.js が行う。
(function (RA) {
  const API = 'https://api.plateauview.mlit.go.jp/datacatalog/3dtiles/', BASE = 350, WIDE = 1500, PARALLEL = 8, KX = 111320, KZ = 110570;
  const BUDGET = 700e6; // 写真と形に使うメモリーの目安。超えたら先読みを止め、通り過ぎた遠いものから捨てる
  // 線路から BASE(m)以内を先に読み、出発前に待つのもここまで。その外は、列車の WIDE(m)先までを、手が空いたときに小さい写真で読む
  const TRIES = 6; // 読めないタイルをあきらめるまでの回数
  const gap = (t, q) => Math.hypot(Math.max(t.x0 - q.x, 0, q.x - t.x1), Math.max(t.z0 - q.z, 0, q.z - t.z1));
  RA.PlateauSource = class {
    // line: 線路上の点。タイルごとに線路からの距離を先に求め、写真の細かさと読む範囲を決める
    constructor(proj, onTile, onDrop, photos = true, bc1 = false, line = null) {
      Object.assign(this, { proj, onTile, onDrop, photos, bc1, line, areas: new Map(), tiles: new Map(), jobs: new Map(), next: 1, busy: 0, bytes: 0, used: false, errors: 0, crashes: 0, retry: {}, worker: null, scanned: -1e9 });
      const [lon0, lat0] = proj.toLonLat({ x: 0, z: 0 }); this.origin = { lon0, lat0, kx: KX * Math.cos(lat0 * Math.PI / 180), kz: KZ };
      try {
        this.blob = URL.createObjectURL(new Blob(['(' + RA.plateauWorker + ')((' + window.DRACO_SOURCE + ')())'], { type: 'text/javascript' }));
        this.workers = [0, 1, 2].map((i) => {
          const w = new Worker(this.blob), done = (id, data) => { const j = this.jobs.get(id); this.jobs.delete(id); if (j) j.ok(data); };
          w.onmessage = ({ data }) => done(data.id, data);
          w.onerror = (e) => { // 受け持っていた分だけ失敗にして読み直す。何度も続くときは PLATEAU をあきらめる(出ている建物は残す)
            console.warn('PLATEAU: ' + e.message); if (++this.crashes > 8) this.dispose();
            for (const [id, j] of [...this.jobs]) if (j.i === i) done(id, { error: '処理が止まりました' });
          };
          return w;
        });
        this.worker = this.workers[0];
      } catch (e) { console.warn('PLATEAU を使えません: ' + e.message); }
    }
    decode(url, transform, size = 2048) { return new Promise((ok) => { const id = this.next++, i = id % 3; this.jobs.set(id, { ok, i }); this.workers[i].postMessage({ id, url, transform, photos: this.photos, bc1: this.bc1 ? size : 0, proj: this.origin }); }); }
    // 自治体1つ分のタイル一覧(末端=一番細かいものだけ)
    async list(slug) {
      if (this.photos && slug.includes('-lod2-notexture-')) { try { const l = await this.list(slug.replace('-notexture-', '-texture-')); if (l.length) return l; } catch (e) { if (!/^HTTP 4/.test(e.message) && (this.retry[slug] || 0) < 3) throw e; /* 通信の失敗なら読み直す。写真つきがない地域は、写真なしを使う */ } }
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

    _areas(points) { // 列車の前方にかかる地域の一覧を取り寄せる
      const m = RA.range.plateau + 500, dx = m / this.origin.kx, dz = m / KZ, at = points.filter((p, i) => i % 4 === 0 || i === points.length - 1).map((p) => this.proj.toLonLat(p));
      for (const [slug, w, s, e, n] of RA.plateauIndex) if (!this.areas.has(slug) && at.some(([lon, lat]) => lon > w - dx && lon < e + dx && lat > s - dz && lat < n + dz)) {
        this.areas.set(slug, []);
        this.list(slug).then((l) => {
          for (const t of l) t.off = this.line ? this.line.reduce((a, q) => Math.min(a, gap(t, q)), Infinity) : 0; // 線路からの距離
          l.listed = true; this.areas.set(slug, l); this.scanned = -1e9;
        }).catch((err) => {
          this.errors++; console.warn("PLATEAU " + slug + ": " + err.message);
          const n = (this.retry[slug] = (this.retry[slug] || 0) + 1); if (n < TRIES) setTimeout(() => this.areas.delete(slug), 5000 * n); // 通信の失敗は間をおいて再試行
        });
      }
    }
    // points: 列車の位置と、その先の線路上の点(近い順、step m おき)。keep: 列車からこの距離までは、通り過ぎても残す
    update(points, step = 100, keep = 0) {
      if (!this.worker) return; const now = performance.now(); if (now - this.scanned < 200) return; this.scanned = now;
      this._areas(points);
      const LOAD = RA.range.plateau, DROP = Math.max(LOAD + 450, keep), want = [], past = [];
      for (const l of this.areas.values()) for (const t of l) {
        const idle = t.state === 'idle', ready = t.state === 'ready'; if ((!idle && !ready) || (idle && t.off >= LOAD)) continue;
        let near = Infinity, cost = Infinity; for (let i = 0; i < points.length; i++) { const d = gap(t, points[i]); if (d < near) near = d; if (d < LOAD && (t.off < BASE || i * step <= WIDE) && d + i * step * 0.4 < cost) cost = d + i * step * 0.4; }
        if (idle) { if (cost < Infinity) want.push([t.off < BASE ? cost : cost + 5000, t]); }
        else if (near > DROP) this._drop(t);
        else if (near > LOAD + 450) past.push([near, t]);
      }
      if (this.bytes > BUDGET) { past.sort((a, b) => b[0] - a[0]); for (const [, t] of past) { if (this.bytes <= BUDGET * 0.9) break; this._drop(t); } }
      want.sort((a, b) => a[0] - b[0]);
      for (const [cost, t] of want) { if (this.busy >= PARALLEL || (this.bytes > BUDGET && cost > BASE) || (t.off >= BASE && this.bytes > BUDGET * 0.7)) break; /* 残りの3割は線路際のために空けておく */ this._load(t); }
    }
    _drop(t) { t.state = 'idle'; this.bytes -= t.bytes || 0; t.bytes = 0; this.onDrop(t); }
    _load(t) {
      t.state = 'loading'; this.busy++;
      this.decode(t.url, t.transform, t.off < 60 ? 4096 : t.off < BASE ? 2048 : 1024).then(({ out, error }) => {
        this.busy--; if (!this.worker) return; this.scanned = -1e9;
        if (error) { t.tries = (t.tries || 0) + 1; t.state = 'failed'; if (t.tries < TRIES) setTimeout(() => { t.state = 'idle'; }, 4000 * t.tries); this.errors++; console.warn('PLATEAU: ' + error + ' ' + t.url); return; }
        t.state = 'ready'; if (!out) return;
        t.bytes = out.pos.length * 4 * 3.7 + (out.mips ? out.mips.reduce((a, m) => a + m.data.length, 0) : out.bitmap ? out.bitmap.width * out.bitmap.height * 5.3 : 0); this.bytes += t.bytes;
        this.used = true; this.onTile(t, out);
      });
    }
    progress(points) { // points のまわりの建物タイル [済み, 全体]。一覧を読んでいる間は、その地域を1つと数える
      let a = 0, b = 0; if (!this.worker) return [1, 1];
      const full = this.bytes > BUDGET;
      for (const [slug, l] of this.areas) { if (!l.listed) { b++; if (this.retry[slug]) a++; continue; } for (const t of l) if (t.off < BASE && points.some((q) => gap(t, q) < BASE)) { b++; if (t.state === 'ready' || t.tries || full) a++; } }
      return [a, b];
    }
    dispose() { if (this.workers) this.workers.forEach((w) => w.terminate()); this.worker = null; if (this.blob) URL.revokeObjectURL(this.blob); }
  };
})(window.RA = window.RA || {});
