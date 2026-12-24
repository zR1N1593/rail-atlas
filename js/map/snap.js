// 背景の地図にある道路・実在の線路・駅を調べて、線路を吸い付かせる。地図のタイルにある情報だけを使う(追加の通信はしない)
(function (RA) {
  const CELL = 60, ROAD = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'busway']), RAIL = new Set(['rail', 'transit']);
  RA.Snap = class {
    constructor(view) { this.view = view; this.nets = {}; view.map.on('moveend', () => { this.nets = {}; }); view.map.on('sourcedata', (e) => { if (e.tile) this.nets = {}; }); }
    get source() { const l = this.view.map.getStyle().layers.find((x) => x['source-layer'] === 'transportation'); return l && l.source; }
    query(layer) { const src = this.source; if (!src) return []; try { return this.view.map.querySourceFeatures(src, { sourceLayer: layer }); } catch (e) { return []; } }
    // 道路か線路の網。kind: 'road' | 'rail'
    net(kind) {
      if (this.nets[kind]) return this.nets[kind]; const want = kind === 'road' ? ROAD : RAIL, c = this.view.map.getCenter(), pr = RA.projection(c.lng, c.lat), nodes = [], id = new Map(), adj = [], segs = [], grid = new Map(), ends = [];
      const node = (x, z) => { const k = Math.round(x * 1.25) + ',' + Math.round(z * 1.25); if (!id.has(k)) { id.set(k, nodes.length); nodes.push({ x, z }); adj.push([]); } return id.get(k); }, link = (a, b) => { if (a === b) return; const d = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z); adj[a].push([b, d]); adj[b].push([a, d]); };
      const put = (a, b) => { const n = segs.push([a, b]) - 1, A = nodes[a], B = nodes[b]; for (let x = Math.floor(Math.min(A.x, B.x) / CELL); x <= Math.floor(Math.max(A.x, B.x) / CELL); x++) for (let z = Math.floor(Math.min(A.z, B.z) / CELL); z <= Math.floor(Math.max(A.z, B.z) / CELL); z++) { const k = x + ',' + z; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(n); } };
      for (const f of this.query('transportation')) { if (!want.has(f.properties.class)) continue; const L = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : []; for (const line of L) { let last = -1; line.forEach((q, i) => { const p = pr.toXZ(q[0], q[1]), n = node(p.x, p.z); if (i === 0 || i === line.length - 1) ends.push(n); if (last >= 0 && last !== n) { link(last, n); put(last, n); } last = n; }); } }
      const N = { pr, nodes, adj, segs, grid }; for (const e of new Set(ends)) { const p = nodes[e], q = this._on(N, p, 3, e); if (q) { link(e, q.a); link(e, q.b); } } // タイルの境目で切れた線をつなぐ
      return (this.nets[kind] = N);
    }
    _on(N, p, reach, skip = -1) { let best = null, bd = reach; const r = Math.ceil(reach / CELL), a = Math.floor(p.x / CELL), b = Math.floor(p.z / CELL); for (let i = a - r; i <= a + r; i++) for (let j = b - r; j <= b + r; j++) for (const n of N.grid.get(i + ',' + j) || []) { const [s, t] = N.segs[n]; if (s === skip || t === skip) continue; const A = N.nodes[s], B = N.nodes[t], dx = B.x - A.x, dz = B.z - A.z, w = RA.clamp(((p.x - A.x) * dx + (p.z - A.z) * dz) / (dx * dx + dz * dz || 1), 0, 1), x = A.x + dx * w, z = A.z + dz * w, d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = { a: s, b: t, x, z, d }; } } return best; }
    near(kind, pos, reach) { const N = this.net(kind), p = N.pr.toXZ(pos.lon, pos.lat), q = this._on(N, p, reach); if (!q) return null; const ll = N.pr.toLonLat(q); return { lon: ll[0], lat: ll[1], d: q.d }; }
    // 2点の間を、網の上でたどる → 途中の点。たどれなければ null
    path(kind, from, to, loose = kind === 'road' ? 2.5 : 4) {
      const N = this.net(kind), A = this._on(N, N.pr.toXZ(from.lon, from.lat), 25), B = this._on(N, N.pr.toXZ(to.lon, to.lat), 25); if (!A || !B) return null; const D = (p, q) => Math.hypot(p.x - q.x, p.z - q.z), n = N.nodes, dist = new Map(), heap = new RA.Heap(), direct = D(A, B); if ((A.a === B.a && A.b === B.b) || direct < 5) return [];
      // 線路では急に向きを変えられないので、「どこから来たか」もふくめて探す。道路は角を曲がれる
      const id = (p, u) => p * n.length + u, dir = (p, q) => { const l = D(p, q) || 1; return [(q.x - p.x) / l, (q.z - p.z) / l]; }, least = kind === 'road' ? -0.5 : 0.8, turn = (a, b) => a[0] * b[0] + a[1] * b[1]; const goal = new Map([[B.a, D(B, n[B.a])], [B.b, D(B, n[B.b])]]); let best = Infinity, end = null;
      for (const s of [A.a, A.b]) { const d = D(A, n[s]), h = dir(A, n[s]), k = id(s === A.a ? A.b : A.a, s); dist.set(k, d); heap.push(d, { k, u: s, h: d > 0.5 ? h : null }); }
      while (heap.size) { const [d, q] = heap.pop(), { u, h } = q; if (d > dist.get(q.k)) continue; if (d > best || d > direct * 4 + 500) break; if (goal.has(u) && d + goal.get(u) < best && (!h || goal.get(u) < 0.5 || turn(h, dir(n[u], B)) > least)) { best = d + goal.get(u); end = q; } for (const [v, w] of N.adj[u]) { const g = dir(n[u], n[v]), long = w > 1.5; if (h && long && turn(h, g) < least) continue; const k = id(u, v); if (d + w < (dist.has(k) ? dist.get(k) : Infinity)) { dist.set(k, d + w); heap.push(d + w, { k, u: v, h: long ? g : h, prev: q }); } } }
      if (!end) return null; const P = [B]; for (let q = end; q; q = q.prev) P.unshift(n[q.u]); P.unshift(A); // 細かい点は、loose m 以内のずれでまとめる
      const thin = (L) => { if (L.length < 3) return L; const a = L[0], b = L[L.length - 1], dx = b.x - a.x, dz = b.z - a.z, l = dx * dx + dz * dz || 1; let k = 0, m = 0; L.forEach((p, i) => { const w = RA.clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / l, 0, 1), d = Math.hypot(p.x - a.x - dx * w, p.z - a.z - dz * w); if (d > m) { m = d; k = i; } }); return m < loose ? [a, b] : [...thin(L.slice(0, k + 1)).slice(0, -1), ...thin(L.slice(k))]; };
      const T = thin(P).filter((p, i, a) => !i || i === a.length - 1 || D(p, a[i - 1]) > 6); return T.slice(1, -1).map((p) => { const q = N.pr.toLonLat(p); return { lon: q[0], lat: q[1] }; });
    }
    // 実在の駅 → [{ name, lon, lat, d(km) }] 近い順
    stations(pos, km) { const out = new Map(); for (const f of this.query('poi')) { const p = f.properties; if (p.class !== 'railway' || f.geometry.type !== 'Point' || /entrance/.test(p.subclass || '')) continue; const name = p['name:ja'] || p.name, q = { name, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }; if (!name) continue; q.d = RA.dist(pos, q); if (q.d < km && (!out.has(name) || out.get(name).d > q.d)) out.set(name, q); } return [...out.values()].sort((a, b) => a.d - b.d); }
    // 駅名の候補。実在の駅(400m以内)→ 近くの地名 → 都市の中心の名前
    names(pos, demand) { const near = this.stations(pos, 0.4).map((x) => x.name.replace(/駅$/, '')), seen = new Map(); for (const f of this.query('place')) { const p = f.properties; if (f.geometry.type !== 'Point' || ['country', 'state', 'continent'].includes(p.class)) continue; const n = p['name:ja'] || p.name, d = RA.dist(pos, { lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }); if (n && d < 2.5 && (!seen.has(n) || seen.get(n) > d)) seen.set(n, d); } const c = demand && demand.nearestName(pos); return [...new Set([...near, ...[...seen].sort((a, b) => a[1] - b[1]).slice(0, 8).map((x) => x[0]), ...(c ? [c] : [])])]; }
  };
})(window.RA = window.RA || {});
