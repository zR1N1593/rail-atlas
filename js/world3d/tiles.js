// 沿線の地物データ: OpenFreeMap のベクトルタイル(OpenStreetMap)を読み、建物・道路・水面・緑地を取り出す。
(function (RA) {
  const Z = 14, INDEX = 'https://tiles.openfreemap.org/planet';
  const text = new TextDecoder();

  // --- Mapbox Vector Tile の最小限の読み取り
  class Pbf {
    constructor(buf, pos = 0, end = buf.length) { this.b = buf; this.p = pos; this.e = end; }
    varint() { let r = 0, m = 1, c; do { c = this.b[this.p++]; r += (c & 127) * m; m *= 128; } while (c > 127); return r; }
    fields(fn) {
      while (this.p < this.e) {
        const k = this.varint(), wire = k & 7;
        if (wire === 2) { const n = this.varint(), q = this.p; this.p = q + n; fn(k >> 3, new Pbf(this.b, q, q + n)); }
        else if (wire === 0) fn(k >> 3, this.varint());
        else { const n = wire === 5 ? 4 : 8, v = new DataView(this.b.buffer, this.b.byteOffset + this.p, n); this.p += n; fn(k >> 3, n === 4 ? v.getFloat32(0, true) : v.getFloat64(0, true)); }
      }
    }
    get str() { return text.decode(this.b.subarray(this.p, this.e)); }
    list() { const o = []; while (this.p < this.e) o.push(this.varint()); return o; }
  }
  const geometry = (cmds) => {
    const out = []; let x = 0, y = 0, cur = null;
    for (let i = 0; i < cmds.length;) {
      const c = cmds[i++], op = c & 7;
      if (op === 7) continue;
      for (let n = c >> 3; n > 0; n--) {
        const a = cmds[i++], b = cmds[i++];
        x += (a % 2 ? -(a + 1) / 2 : a / 2); y += (b % 2 ? -(b + 1) / 2 : b / 2);
        if (op === 1) out.push(cur = []);
        cur.push([x, y]);
      }
    }
    return out;
  };
  RA.parseTile = function (bytes, wanted) {
    const layers = {};
    new Pbf(bytes).fields((f, layer) => {
      if (f !== 3) return;
      let name = '', extent = 4096; const keys = [], vals = [], feats = [];
      layer.fields((g, v) => {
        if (g === 1) name = v.str; else if (g === 2) feats.push(v); else if (g === 3) keys.push(v.str); else if (g === 5) extent = v;
        else if (g === 4) v.fields((h, x) => vals.push(h === 1 ? x.str : h === 7 ? !!x : x));
      });
      if (!wanted.includes(name)) return;
      layers[name] = { extent, features: feats.map((ft) => {
        const o = { props: {}, type: 0, geom: [] };
        ft.fields((h, x) => {
          if (h === 2) { const t = x.list(); for (let i = 0; i < t.length; i += 2) o.props[keys[t[i]]] = vals[t[i + 1]]; }
          else if (h === 3) o.type = x; else if (h === 4) o.geom = geometry(x.list());
        });
        return o;
      }) };
    });
    return layers;
  };

  const tx = (lon, z = Z) => (lon + 180) / 360 * 2 ** z;
  const ty = (lat, z = Z) => { const r = lat * Math.PI / 180; return (1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 *  2 ** z; };
  const lonOf = (x, z = Z) => x / 2 ** z * 360 - 180;
  const latOf = (y, z = Z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y /  2 ** z))) * 180 / Math.PI;
  const ROAD = { motorway: 16, trunk: 14, primary: 13, secondary: 10, tertiary: 8, minor: 5, service: 3.5, busway: 6 };

  const tileUrl = async (z, x, y) => {
    RA._tileUrl = RA._tileUrl || (await (await fetch(INDEX, { signal: AbortSignal.timeout(8000) })).json()).tiles[0];
    return RA._tileUrl.replace("{z}", z).replace("{x}", x).replace("{y}", y);
  };
  // 線路が渡る水面を調べる(粗いタイルで十分)。→ (x, z) => 水面か
  RA.loadWater = async function (proj, pts) {
    const ZW = 12, keys = new Set(), polys = [];
    for (const p of pts) { const [lon, lat] = proj.toLonLat(p); keys.add(Math.floor(tx(lon, ZW)) + "/" + Math.floor(ty(lat, ZW))); }
    await Promise.all([...keys].map(async (k) => {
      const [x, y] = k.split("/").map(Number), r = await fetch(await tileUrl(ZW, x, y), { signal: AbortSignal.timeout(20000) });
      const w = RA.parseTile(new Uint8Array(await r.arrayBuffer()), ["water"]).water;
      if (w) for (const f of w.features) {
        const rings = f.geom.map((g) => g.map(([a, b]) => proj.toXZ(lonOf(x + a / w.extent, ZW), latOf(y + b / w.extent, ZW)))), all = rings.flat();
        polys.push({ rings, x0: Math.min(...all.map((q) => q.x)), x1: Math.max(...all.map((q) => q.x)), z0: Math.min(...all.map((q) => q.z)), z1: Math.max(...all.map((q) => q.z)) });
      }
    }));
    // 1km四方のマス目ごとに、かかる水面を覚えておく
    const C = 1000, T = 4000003, cell = new Map(); for (const p of polys) for (let i = Math.floor(p.x0 / C); i <= Math.floor(p.x1 / C); i++) for (let j = Math.floor(p.z0 / C); j <= Math.floor(p.z1 / C); j++) { const k = i * T + j; if (!cell.has(k)) cell.set(k, []); cell.get(k).push(p); }
    return (x, z) => (cell.get(Math.floor(x / C) * T + Math.floor(z / C)) || []).some((p) => {
      if (x < p.x0 || x > p.x1 || z < p.z0 || z > p.z1) return false;
      let inside = false;
      for (const r of p.rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i].z > z !== r[j].z > z && x < (r[j].x - r[i].x) * (z - r[i].z) / (r[j].z - r[i].z) + r[i].x) inside = !inside;
      return inside;
    });
  };

  RA.TileSource = class {
    constructor(proj) { this.proj = proj; this.cache = new Map(); this.ready = new Map(); this.failed = false; this.loading = 0; }
    keysAround(p, radius) {
      const [lon0, lat0] = this.proj.toLonLat({ x: p.x - radius, z: p.z - radius }), [lon1, lat1] = this.proj.toLonLat({ x: p.x + radius, z: p.z + radius }), out = [];
      for (let x = Math.floor(tx(lon0)); x <= Math.floor(tx(lon1)); x++) for (let y = Math.floor(ty(lat0)); y <= Math.floor(ty(lat1)); y++) out.push(x + '/' + y);
      return out;
    }
    async load(key) {
      if (this.cache.has(key)) return this.cache.get(key);
      const job = this._fetch(key).catch(() => { this.failed = true; return null; });
      this.cache.set(key, job);
      return job;
    }
    async _fetch(key) {
      this.loading++;
      try {
        const [x, y] = key.split('/').map(Number); let data = null;
        for (let n = 0; !data; n++) try { // 返事がなければ打ち切り、間をあけて2回までやり直す
          const r = await fetch(await tileUrl(Z, x, y), { signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error(r.status); data = await r.arrayBuffer();
        } catch (e) { if (n >= 2 || this.dead) throw e; await new Promise((ok) => setTimeout(ok, 800 * (n + 1))); }
        const t = this._convert(RA.parseTile(new Uint8Array(data), ['building', 'transportation', 'water', 'park', 'landcover']), x, y); this.ready.set(key, t); return t;
      } finally { this.loading--; }
    }
    _convert(layers, x, y) { // タイル座標 → 路線の座標(m)
      const out = { buildings: [], roads: [], rails: [], water: [], green: [], wood: [] };
      for (const name in layers) {
        const { extent, features } = layers[name], pt = ([a, b]) => this.proj.toXZ(lonOf(x + a / extent), latOf(y + b / extent));
        for (const f of features) {
          const p = f.props;
          if (name === 'building' && f.type === 3 && !p.hide_3d) {
            const min = p.render_min_height || 0;
            for (const ring of f.geom) {
              if (ring.length < 3 || area(ring) <= 0) continue; // 中庭の穴は省略
              const cx = ring.reduce((s, q) => s + q[0], 0) / ring.length, cy = ring.reduce((s, q) => s + q[1], 0) / ring.length;
              if (cx < 0 || cy < 0 || cx >= extent || cy >= extent) continue; // 隣のタイルと二重にしない
              out.buildings.push({ ring: ring.map(pt), h: Math.max(3, p.render_height || 6), min });
            }
          } else if (name === 'transportation' && f.type === 2 && (p.class === 'rail' || p.class === 'transit') && p.brunnel !== 'tunnel') {
            for (const line of f.geom) out.rails.push(line.map(pt)); // 航空写真に写った線路を目立たなくするのに使う
          } else if (name === 'transportation' && f.type === 2 && ROAD[p.class] && p.brunnel !== 'tunnel') {
            for (const line of f.geom) out.roads.push({ line: line.map(pt), w: ROAD[p.class] });
          } else if (f.type === 3 && (name === 'water' || name === 'park' || (name === 'landcover' && ['grass', 'wood', 'farmland', 'wetland'].includes(p.class)))) {
            const polys = [];
            for (const ring of f.geom) if (area(ring) > 0) polys.push([ring]); else if (polys.length) polys[polys.length - 1].push(ring);
            for (const poly of polys) out[name === "water" ? "water" : p.class === "wood" ? "wood" : "green"].push(poly.map((r) => r.map(pt)));
          }
        }
      }
      return out;
    }
  };
  const area = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a; };
})(window.RA = window.RA || {});
