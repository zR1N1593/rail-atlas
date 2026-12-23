// 駅のまわりの空き地を、駅の規模に合わせて駅前の建物で埋める。
// 地図の建物・道路・水面・公園、線路、駅舎を1枚の白黒の図(1マス3m)に描き、何もない所にだけ、大きい区画から順に置く。
(function (RA) {
  const M = 3, REACH = [0, 80, 130, 190, 270, 350], MOST = [0, 10, 30, 70, 130, 200], TALL = [0, 3, 7, 12, 19, 27]; // 駅の規模ごとの、埋める範囲(m)・棟数・一番高い建物の階数
  const LOTS = [[84, 48], [66, 36], [48, 30], [33, 21], [24, 18], [18, 12], [12, 12]], FROM = [9, 4, 3, 2, 1, 0]; // 区画の大きさ(m)と、規模ごとに使う一番大きい区画
  const TONES = [0xffffff, 0xeee6d8, 0xdfe4e8, 0xd9c8b4, 0xc9d0d4, 0xe8dcd0];
  RA.fillReach = (rank) => REACH[rank];
  // f: 向き(駅の線路の向き), rank: 規模, routes: 線路, tiles: 地図, parts: 駅舎の部品, height: 地面の高さ, gone(ring): 線路にかかって表示しない建物か, taken(x, z): ほかに建物があるか
  RA.fillLots = function ({ f, rank, routes, tiles, parts = [], height, gone = () => false, taken = () => false, seed = 1 }) {
    const R = REACH[rank]; if (!R) return []; const N = Math.ceil(R * 2 / M), c = document.createElement('canvas'); c.width = c.height = N;
    const x = c.getContext('2d', { willReadFrequently: true }), at = (p) => { const a = p.x - f.x, b = p.z - f.z; return [(a * f.s - b * f.c + R) / M, (a * f.c + b * f.s + R) / M]; }, path = (l) => l.forEach((p, i) => { const q = at(p); if (i) x.lineTo(...q); else x.moveTo(...q); }), close = (p, m) => Math.abs(p.x - f.x) < R * 1.45 + m && Math.abs(p.z - f.z) < R * 1.45 + m;
    x.fillStyle = x.strokeStyle = '#000'; x.lineJoin = x.lineCap = 'round';
    for (const t of tiles) {
      for (const b of t.buildings) if (close(b.ring[0], 60) && !gone(b.ring)) { x.beginPath(); path(b.ring); x.closePath(); x.fill(); x.lineWidth = 4 / M; x.stroke(); }
      for (const r of t.roads) if (r.w > 4 || rank < 4) { x.lineWidth = (r.w + 4) / M; x.beginPath(); path(r.line); x.stroke(); } // 大きな駅では、構内の細い通路は埋めてよい
      for (const k of ['water', 'green', 'wood']) for (const poly of t[k]) { x.beginPath(); for (const r of poly) { path(r); x.closePath(); } x.fill('evenodd'); }
    }
    x.lineCap = 'butt';
    for (const r of routes) for (let i = 0; i + 1 < r.pts.length; i++) {
      const p = r.pts[i]; if (!close(p, 30) || p.d < -13) continue; const s = i * 5, k = r.kindAt(s), e = r.extent(s), w = (k === 'cut' || k === 'ground') && RA.corridor ? RA.corridor(r, s) : null, a = (w ? Math.min(w.outL, e.l) : e.l) - 3, b = (w ? Math.max(w.outR, e.r) : e.r) + 3;
      x.lineWidth = (b - a) / M; x.beginPath(); path([r.at(s - 0.5, (a + b) / 2), r.at(s + 5.5, (a + b) / 2)]); x.stroke();
    }
    for (const b of parts) { const w = (u, v) => ({ x: b.f.x + b.f.s * u + b.f.c * v, z: b.f.z - b.f.c * u + b.f.s * v }), [u0, u1] = [Math.min(b.u0, b.u1) - 2.5, Math.max(b.u0, b.u1) + 2.5]; x.beginPath(); path([w(u0, b.v0 - 2.5), w(u1, b.v0 - 2.5), w(u1, b.v1 + 2.5), w(u0, b.v1 + 2.5)]); x.fill(); }
    const px = x.getImageData(0, 0, N, N).data, W = N + 1, sum = new Int32Array(W * W), world = (u, v) => ({ x: f.x + f.s * u + f.c * v, z: f.z - f.c * u + f.s * v });
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = (i + 0.5) * M - R, v = (j + 0.5) * M - R; let no = px[(j * N + i) * 4 + 3] > 12 || Math.hypot(u, v) > R; if (!no) { const p = world(u, v); no = taken(p.x, p.z); }
      sum[(j + 1) * W + i + 1] = sum[j * W + i + 1] + sum[(j + 1) * W + i] - sum[j * W + i] + (no ? 1 : 0);
    }
    const free = (i, j, w, h) => i >= 0 && j >= 0 && i + w <= N && j + h <= N && sum[(j + h) * W + i + w] - sum[j * W + i + w] - sum[(j + h) * W + i] + sum[j * W + i] === 0;
    const cells = []; for (let j = 0; j < N; j += 2) for (let i = 0; i < N; i += 2) cells.push([Math.hypot(i - N / 2, j - N / 2), i, j]); cells.sort((a, b) => a[0] - b[0]); // 駅に近い所から
    const rnd = RA.random(seed), lots = [];
    for (const [a, b] of LOTS.slice(FROM[rank])) for (const [d, ci, cj] of cells) {
      if (lots.length >= MOST[rank]) break;
      for (const [L, D] of a === b ? [[a, b]] : [[a, b], [b, a]]) {
        const w = L / M, h = D / M, i = Math.round(ci - w / 2), j = Math.round(cj - h / 2); if (!free(i, j, w, h) || lots.some((q) => i < q.i + q.w + 1 && i + w + 1 > q.i && j < q.j + q.h + 1 && j + h + 1 > q.j)) continue;
        lots.push({ i, j, w, h, d: d * M, skip: rnd() < (rank < 2 ? 0.4 : 0.07) }); break; // ところどころ空けておく
      }
    }
    const out = [];
    for (const q of lots) {
      const g = 0.7, u0 = q.i * M - R + g, u1 = (q.i + q.w) * M - R - g, v0 = q.j * M - R + g, v1 = (q.j + q.h) * M - R - g, H = [[u0, v0], [u1, v0], [u1, v1], [u0, v1], [(u0 + u1) / 2, (v0 + v1) / 2]].map(([u, v]) => { const p = world(u, v); return height(p.x, p.z); }), lo = Math.min(...H), hi = Math.max(...H); if (q.skip || hi - lo > 6) continue;
      const small = Math.min(u1 - u0, v1 - v0), n = Math.max(2, Math.round(1.5 + TALL[rank] * Math.pow(Math.max(0, 1 - q.d / R), 0.8) * (0.45 + rnd() * 0.55) * Math.min(1, 0.3 + small / 34))), tone = TONES[Math.floor(rnd() * TONES.length)], style = ['tower', 'strip', 'glass'][Math.floor(rnd() * 3)], shop = n > 2, y0 = shop ? hi + 5 : lo - 1, y = hi + (shop ? 5 : 0.5) + (n - 1) * 4.2, box = (mat, a, b, c, d, e, h, o) => out.push({ f, mat, u0: a, u1: b, v0: c, v1: d, y0: e, y1: h, ...o });
      if (shop) box('shop', u0, u1, v0, v1, lo - 1, hi + 5, { tone }); const s = n > 9 && small > 24 ? 2.5 : 0; // 高い建物は、低層部より少し引っ込める
      box(style, u0 + s, u1 - s, v0 + s, v1 - s, y0, y, { tone }); if (s) box('roof', u0 - 0.2, u1 + 0.2, v0 - 0.2, v1 + 0.2, hi + 5, hi + 5.4); box('roof', u0 + s - 0.2, u1 - s + 0.2, v0 + s - 0.2, v1 - s + 0.2, y, y + 0.7);
      if (n > 3) { const L = u1 - u0, D = v1 - v0; box('metal', u0 + L * 0.3, u0 + L * 0.6, v0 + D * 0.3, v0 + D * 0.65, y + 0.7, y + 3.2); }
    }
    return out;
  };
})(window.RA = window.RA || {});
