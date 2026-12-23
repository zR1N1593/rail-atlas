// 地面に貼る航空写真(国土地理院の地理院タイル)。日本国内だけ。取れない所は null を返す。
(function (RA) {
  const URL_ = 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/', PARALLEL = 8, KEEP = 140;
  const tx = (lon, z) => (lon + 180) / 360 * 2 ** z, ty = (lat, z) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z;
  const lonOf = (x, z) => x / 2 ** z * 360 - 180, latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
  RA.PhotoSource = class {
    constructor(proj) {
      const [lon, lat] = proj.toLonLat({ x: 0, z: 0 });
      Object.assign(this, { proj, enabled: lon > 122 && lon < 154 && lat > 20 && lat < 46, cache: new Map(), queue: [], busy: 0, used: false });
    }
    // 範囲(m)を覆う写真 → [{ img, x0, z0, x1, z1 }]
    async cover(x0, z0, x1, z1, z) {
      const [lo0, la0] = this.proj.toLonLat({ x: x0, z: z0 }), [lo1, la1] = this.proj.toLonLat({ x: x1, z: z1 }), jobs = [];
      for (let x = Math.floor(tx(lo0, z)); x <= Math.floor(tx(lo1, z)); x++) for (let y = Math.floor(ty(la0, z)); y <= Math.floor(ty(la1, z)); y++) {
        const a = this.proj.toXZ(lonOf(x, z), latOf(y, z)), b = this.proj.toXZ(lonOf(x + 1, z), latOf(y + 1, z));
        jobs.push(this._get(z + '/' + x + '/' + y).then((img) => img && { img, x0: a.x, z0: a.z, x1: b.x, z1: b.z }));
      }
      const got = (await Promise.all(jobs)).filter(Boolean); if (got.length) this.used = true;
      return got;
    }
    _get(key) {
      if (this.cache.has(key)) return this.cache.get(key);
      const p = new Promise((ok) => { this.queue.push([key, ok]); }); this.cache.set(key, p);
      if (this.cache.size > KEEP) this.cache.delete(this.cache.keys().next().value);
      this._pump(); return p;
    }
    _pump() {
      while (this.busy < PARALLEL && this.queue.length) {
        const [key, ok] = this.queue.shift(); this.busy++;
        const load = async (tries) => { try { const r = await fetch(URL_ + key + '.jpg', { signal: AbortSignal.timeout(20000) }); if (!r.ok) return null; return await createImageBitmap(await r.blob()); } catch (e) { return tries > 0 ? load(tries - 1) : null; } };
        load(1).then((img) => { this.busy--; ok(img); this._pump(); });
      }
    }
  };
})(window.RA = window.RA || {});
