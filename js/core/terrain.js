// 標高。Terrarium 形式の標高タイル(全世界、約30m解像度)を読み、路線の座標(m)で高さを返す。
(function (RA) {
  const URL_ = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/', FINE = 12, COARSE = 10;
  const cache = new Map(); // 'z/x/y' → Promise<Float32Array|null>。向きを変えても読み直さない
  const tx = (lon, z) => (lon + 180) / 360 * 2 ** z;
  const ty = (lat, z) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z;

  const fetchTile = (key) => {
    if (!cache.has(key)) cache.set(key, (async () => {
      const r = await fetch(URL_ + key + '.png', { signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(r.status);
      const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const c = document.createElement('canvas'); c.width = c.height = 256;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
      const d = x.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
      for (let i = 0; i < 65536; i++) h[i] = Math.max(0, d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768); // 海は0m
      return h;
    })().catch(() => { cache.delete(key); return null; }));
    return cache.get(key);
  };

  RA.Terrain = class {
    constructor(proj) { this.proj = proj; this.tiles = { [FINE]: new Map(), [COARSE]: new Map() }; this.failed = false; }
    // 線路 pts の周辺を読み込む。onProgress(済み, 全体)
    async prepare(pts, onProgress) {
      const want = new Map(), add = (p, r, z) => {
        const [lo0, la0] = this.proj.toLonLat({ x: p.x - r, z: p.z - r }), [lo1, la1] = this.proj.toLonLat({ x: p.x + r, z: p.z + r });
        for (let x = Math.floor(tx(lo0, z)); x <= Math.floor(tx(lo1, z)); x++) for (let y = Math.floor(ty(la0, z)); y <= Math.floor(ty(la1, z)); y++) want.set(z + '/' + x + '/' + y, [z, x, y]);
      };
      let last = null;
      for (const p of pts) if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 400) { add(p, 2200, FINE); add(p, 10000, COARSE); last = p; }
      add(pts[pts.length - 1], 2200, FINE); add(pts[pts.length - 1], 10000, COARSE);
      let done = 0, ok = 0;
      await Promise.all([...want].map(async ([key, [z, x, y]]) => {
        const h = await fetchTile(key);
        if (h) { ok++; this.tiles[z].set(x * 65536 + y, h); }
        if (onProgress) onProgress(++done, want.size);
      }));
      this.failed = ok < want.size;
      let t = performance.now(); for (const z of [[FINE, 3], [COARSE, 2]]) for (const _ of this._removeBuildings(...z)) if (performance.now() - t > 40) { await new Promise((next) => setTimeout(next)); t = performance.now(); } // 長い路線では時間がかかるので、画面を止めずに進める
      return this;
    }
    // 標高データにはビルの高さが混じる。幅200m弱までの盛り上がりを削った面(最小値→最大値フィルター)を作り、
    // 平らな土地ではその面を、山の斜面では元の値を使う。
    *_removeBuildings(zoom, R) {
      const px = 40075016 * Math.cos(this.proj.toLonLat({ x: 0, z: 0 })[1] * Math.PI / 180) / 2 ** zoom / 256; // 1画素の幅(m)
      const src = this.tiles[zoom], out = new Map(), P = 8, W = 256 + P * 2;
      const filter = (a, low) => {
        for (const [d, e] of [[1, W], [W, 1]]) {
          const b = new Float32Array(a.length);
          for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { let v = a[j * e + i * d]; const k1 = Math.min(W - 1, i + R); for (let k = Math.max(0, i - R); k <= k1; k++) { const q = a[j * e + k * d]; if (low ? q < v : q > v) v = q; } b[j * e + i * d] = v; }
          a = b;
        }
        return a;
      };
      for (const [key, t] of src) {
        const a = new Float32Array(W * W), tx0 = Math.floor(key / 65536), ty0 = key % 65536;
        for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
          const gi = i - P, gj = j - P, n = src.get((tx0 + (gi >> 8)) * 65536 + ty0 + (gj >> 8));
          a[j * W + i] = n ? n[(gj & 255) * 256 + (gi & 255)] : t[RA.clamp(gj, 0, 255) * 256 + RA.clamp(gi, 0, 255)];
        }
        const o = filter(filter(a, true), false), h = new Float32Array(65536);
        for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
          const k = (j + P) * W + i + P, slope = Math.hypot(o[k + 4] - o[k - 4], o[k + 4 * W] - o[k - 4 * W]) / (8 * px), w = RA.clamp((slope - 0.06) / 0.1, 0, 1);
          h[j * 256 + i] = o[k] + (a[k] - o[k]) * w;
        }
        out.set(key, h); yield;
      }
      this.tiles[zoom] = out;
    }
    _sample(x, z, zoom) { // 双線形補間。タイルがなければ null
      const [lon, lat] = this.proj.toLonLat({ x, z }), gx = tx(lon, zoom) * 256 - 0.5, gy = ty(lat, zoom) * 256 - 0.5, i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j, T = this.tiles[zoom];
      const get = (a, b) => { const t = T.get((a >> 8) * 65536 + (b >> 8)); return t ? t[(b & 255) * 256 + (a & 255)] : NaN; };
      const h = (get(i, j) * (1 - u) + get(i + 1, j) * u) * (1 - v) + (get(i, j + 1) * (1 - u) + get(i + 1, j + 1) * u) * v;
      return Number.isNaN(h) ? null : h;
    }
    // 近景用。元データの凹凸(建物など)を周囲40mの平均でならす
    height(x, z) {
      let sum = 0;
      for (const [a, b] of [[0, 0], [40, 0], [-40, 0], [0, 40], [0, -40]]) { const h = this._sample(x + a, z + b, FINE); if (h === null) return this.far(x, z); sum += h; }
      return sum / 5;
    }
    far(x, z) { const h = this._sample(x, z, COARSE); return h === null ? 0 : h; }
  };
  RA.flatTerrain = { height: () => 0, far: () => 0, failed: false };
})(window.RA = window.RA || {});
