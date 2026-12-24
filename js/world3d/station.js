// 駅舎。規模は1日の乗降客数、形は線路の高さで決める。
//   地平・掘割 → 線路の上をまたぐ橋上駅舎(小さい駅は跨線橋と平屋) / 高架 → 高架下の駅舎 / 地下 → 地上の出入口
// 近くにある駅(同じ名前なら400m、違う名前でも100m以内)は1つの駅とみなし、駅舎どうしを連絡通路でつなぐ。
// planStations は形の計画だけ(描画なし)。Stations が近い駅から順に組み立てる。
(function (RA) {
  const CELL = 40, CLEAR = 7.1, SLAB = 0.8, RANK = [4000, 20000, 42000, 65000, 90000]; // 1日の乗降客数の区切り → 規模 0(小さな駅)〜5(巨大なターミナル)
  const HALL = [3.4, 4.6, 6, 7.4, 9, 11]; // 規模ごとの、橋上駅舎の天井の高さ
  RA.stationRank = (n) => RANK.filter((x) => n >= x).length;

  // すべての路線の線路の位置。建てる場所に線路がないかを調べる
  class Tracks {
    constructor(routes) {
      this.m = new Map(); routes.forEach((r) => { for (let s = 0; s <= r.length; s += 5) { const e = r.extent(s), p = r.at(s, (e.l + e.r) / 2), k = Math.floor(p.x / CELL) + ',' + Math.floor(p.z / CELL); if (!this.m.has(k)) this.m.set(k, []); this.m.get(k).push([p.x, p.z, p.y, (e.r - e.l) / 2 + 1.2, p.d]); } });
    }
    *near(x, z, R) { const n = Math.ceil((R + 30) / CELL), a = Math.floor(x / CELL), b = Math.floor(z / CELL); for (let i = a - n; i <= a + n; i++) for (let j = b - n; j <= b + n; j++) for (const q of this.m.get(i + ',' + j) || []) if (Math.hypot(q[0] - x, q[1] - z) < q[3] + R) yield q; }
    // 点のまわり R m の、高さ y0〜y1 に線路や列車が通らないか
    free(x, z, R, y0, y1) { for (const q of this.near(x, z, R)) if (y1 > q[2] - 2.6 && y0 < q[2] + CLEAR - 0.05) return false; return true; }
  }
  const frame = (x, z, h) => ({ x, z, h, c: Math.cos(h), s: Math.sin(h) }); // u=線路の向き, v=その右
  const world = (f, u, v) => ({ x: f.x + f.s * u + f.c * v, z: f.z - f.c * u + f.s * v });
  const local = (f, p) => { const a = p.x - f.x, b = p.z - f.z; return { u: a * f.s - b * f.c, v: a * f.c + b * f.s }; };
  const each = (f, u0, u1, v0, v1, step, fn) => { const n = Math.max(1, Math.ceil((u1 - u0) / step)), m = Math.max(1, Math.ceil((v1 - v0) / step)); for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) if (fn(world(f, u0 + (u1 - u0) * i / n, v0 + (v1 - v0) * j / m)) === false) return false; return true; };

  const spots = (b) => { const out = []; each(b.f, b.u0, b.u1, b.v0, b.v1, 8, (p) => { out.push(p); }); return out; };

  RA.planStations = function (route) {
    const routes = [route, ...(route.neighbors || [])], T = route.terrain, tracks = new Tracks(routes), count = route.riders || {}, stops = [], plans = [];
    routes.forEach((r, i) => r.all.forEach((st) => { if (st.node) return; const e = r.extent(st.c), p = r.at(st.c, (e.l + e.r) / 2); stops.push({ r, st, main: i === 0, x: p.x, z: p.z, y: p.y, d: p.d, h: p.h, half: r.half, kind: r.kindAt(st.c) === 'tunnel' ? 'under' : p.d >= 4.5 ? 'high' : 'low', plats: r.platforms(st).map((q) => ({ l: q.l, r: q.r, isle: q.left !== null && q.right !== null })) }); }));
    if (route.mode === 'tram') return []; // 路面電車の停留所には駅舎を作らない
    // 同じ駅をまとめる
    const root = stops.map((_, i) => i), find = (i) => { while (root[i] !== i) i = root[i]; return i; }, cells = new Map();
    stops.forEach((a, i) => { const k = [Math.floor(a.x / 400), Math.floor(a.z / 400)]; for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const j of cells.get((k[0] + u) + ',' + (k[1] + v)) || []) { const b = stops[j], d = Math.hypot(a.x - b.x, a.z - b.z); if ((a.r.mode !== 'tram' && b.r.mode !== 'tram') && (a.st.id === b.st.id || d < 100 || (a.st.name === b.st.name && d < 400) || (route.tied && route.tied(a.st.id, b.st.id)))) root[find(i)] = find(j); } const q = k.join(); if (!cells.has(q)) cells.set(q, []); cells.get(q).push(i); });
    const sets = new Map(); stops.forEach((a, i) => { if (a.r.mode === 'tram') return; const k = find(i); if (!sets.has(k)) sets.set(k, []); sets.get(k).push(a); });

    const drawn = (route.halls || []).map((h) => h.pts.map(([lon, lat]) => { const p = route.proj.toXZ(lon, lat); return [p.x, p.z]; })); // 自分で描いた駅舎の中にある駅には、自動の駅舎を作らない
    for (const set of sets.values()) {
      if (drawn.length && set.some((a) => drawn.some((r) => RA.inside(r, a.x, a.z)))) continue;
      set.sort((a, b) => b.main - a.main || (count[b.st.id] || 0) - (count[a.st.id] || 0));
      const ids = [...new Set(set.map((a) => a.st.id))], riders = ids.reduce((n, id) => n + (count[id] || 0), 0), rank = riders ? RA.stationRank(riders) : Math.min(2, new Set(set.map((a) => a.r.color)).size - 1), lines = [...new Map(set.map((a) => [a.r.name, a.r.color])).entries()], first = set[0], rnd = RA.random(Math.abs(first.st.id * 131 + 7));
      const P = { name: first.st.name, x: first.x, z: first.z, riders, rank, lines, parts: [], signs: [], hubs: [], sites: [] };
      const box = (f, mat, u0, u1, v0, v1, y0, y1, o = {}) => P.parts.push({ f, mat, u0, u1, v0, v1, y0, y1, ...o });
      const site = (f, u0, u1, v0, v1) => each(f, u0, u1, v0, v1, 8, (p) => { P.sites.push(p); });
      const free = (f, u0, u1, v0, v1, y0, y1) => each(f, u0, u1, v0, v1, 5, (p) => tracks.free(p.x, p.z, 1.5, y0, y1));
      const land = (f, u0, u1, v0, v1) => { let lo = 1e9, hi = -1e9; each(f, u0, u1, v0, v1, 6, (p) => { const h = T.height(p.x, p.z); lo = Math.min(lo, h); hi = Math.max(hi, h); }); return { lo, hi }; };

      // 平行に並ぶホームは、1つの駅舎でまたぐ
      const groups = [];
      for (const a of set) {
        const g = groups.find((q) => { const f = q.f, p = local(f, a); return q.kind === a.kind && Math.abs(Math.sin(a.h - f.h)) < 0.17 && Math.abs(a.y - q.y) < 4 && Math.abs(p.u) < q.half && p.v > q.v0 - 45 && p.v < q.v1 + 45; });
        const q = g || { f: frame(a.x, a.z, a.h), kind: a.kind, y: a.y, d: a.d, half: a.half, v0: 0, v1: 0, list: [] }; if (!g) groups.push(q);
        q.list.push(a); q.y = Math.max(q.y, a.y);
      }
      for (const g of groups) {
        const home = g.list[0], L = [[12, 20, 40, 62, 105, 160], [18, 36, 70, 110, 165, 210], [0, 0, 0, 0, 0, 0]][g.kind === 'low' ? 0 : g.kind === 'high' ? 1 : 2][rank], full = Math.min(L, g.half * (rank > 3 ? 1.75 : 1.6));
        let made = false; for (const size of g.kind === 'under' ? [1] : rank > 2 ? [1, 0.7, 0.45, 0.28] : [1, 0.6]) { if (made) break; const len = full * size; // 大きいままでは置けないときは、小さくして試す
        // 真ん中に建てられなければ(上や下を別の線路が通るなど)、ホームの範囲で前後にずらす
        for (const k of g.kind === 'under' ? [0] : [0, 0.3, -0.3, 0.55, -0.55, 0.75, -0.75]) {
        const move = k * Math.max(0, g.half - len / 2), e0 = home.r.extent(home.st.c + move), o = home.r.at(home.st.c + move, (e0.l + e0.r) / 2), f = g.f = frame(o.x, o.z, o.h); g.move = move;
        // 駅舎がかかる範囲の、線路とホームの左右の端
        g.v0 = 1e9; g.v1 = -1e9; g.plats = []; for (const a of g.list) for (const s of [-len / 2, 0, len / 2]) { const q = a.st.c + (s + move) * Math.sign(Math.cos(a.h - home.h)), e = a.r.extent(q); for (const x of [e.l, e.r]) { const v = local(f, a.r.at(q, x)).v; g.v0 = Math.min(g.v0, v); g.v1 = Math.max(g.v1, v); } }
        for (const a of g.list) for (const q of a.plats) { const m = local(f, a.r.at(a.st.c + move * Math.sign(Math.cos(a.h - home.h)), (q.l + q.r) / 2)), w = q.r - q.l; if (!g.plats.some((x) => Math.abs(x.v - m.v) < 3)) g.plats.push({ v: m.v, u: m.u, w, isle: q.isle, a, off: (q.l + q.r) / 2 }); }
        g.len = len; if ((g.kind === 'low' ? low : g.kind === 'high' ? high : under)(g)) { made = true; break; }
        } }
      }
      P.f = groups[0].f; P.seed = first.st.id * 17 + 3; if (rank >= 2) tower(groups[0]);
      join(groups);
      if (P.parts.length) plans.push(P);

      // --- 橋上駅舎
      function low(g) {
        const { f } = g, floor = g.y + CLEAR + SLAB, tall = HALL[rank], top = floor + tall, u = g.len / 2, v0 = g.v0 - 2.5, v1 = g.v1 + 2.5;
        if (!free(f, -u, u, v0, v1, floor - SLAB, top)) { g.hub = null; return false; } // 上を別の線路が通っていれば作らない
        box(f, 'dark', -u - 0.6, u + 0.6, v0 - 0.4, v1 + 0.4, floor - SLAB, floor); box(f, rank ? 'glass' : 'panel', -u, u, v0, v1, floor, top); box(f, 'roof', -u - 1.2, u + 1.2, v0 - 1, v1 + 1, top, top + 0.5); if (rank > 1) for (let x = v0 + 5; x < v1 - 7; x += 12) box(f, 'glass', -u * 0.7, u * 0.7, x, x + 5, top + 0.5, top + 1.9); // 明かり取り
        for (const e of [-1, 1]) for (let x = v0 + 6; x < v1 - 4; x += 9) P.parts.push({ f, mat: 'light', u0: e * (u - 1.5) - 0.6, u1: e * (u - 1.5) + 0.6, v0: x - 0.1, v1: x + 0.1, y0: floor - SLAB - 0.08, y1: floor - SLAB });
        for (const p of g.plats) for (const e of rank ? [-1, 1] : [1]) stairs(g, p, e, u, floor); // ホームへの階段
        // 両側の地上への階段。すぐ外に別の線路があれば、その外まで通路を延ばす
        for (const e of [-1, 1]) {
          const w = [4, 6, 8, 10, 15, 20][rank], l = Math.min(u, [5, 7, 10, 13, 24, 36][rank]); let out = 0, ok = false; const edge = e < 0 ? v0 : v1;
          for (; out <= 60; out += 4) { const a = edge + e * out, b = a + e * w, lo = Math.min(a, b), hi = Math.max(a, b), G = land(f, -l, l, lo, hi); if (free(f, -l, l, lo, hi, G.lo - 1, top)) { ok = true; const E = [0, 1.6, 2.5, 3, 4.5, 6][rank]; box(f, 'panel', -l, l, lo, hi, G.lo - 1, top - 0.3); box(f, 'roof', -l - 0.4, l + 0.4, lo - 0.4, hi + 0.4, top - 0.3, top); box(f, 'door', -l * 0.6, l * 0.6, e < 0 ? lo - 0.12 : hi, e < 0 ? lo : hi + 0.12, G.hi - 0.1, G.hi + 3); if (E) box(f, 'metal', -l * 0.75, l * 0.75, e < 0 ? lo - E : hi, e < 0 ? lo : hi + E, G.hi + 3.1, G.hi + 3.4); site(f, -l, l, lo, hi); g['side' + e] = { v: b, y: G.lo }; if (rank) P.signs.push({ f, u: 0, v: b + e * 0.2, y: G.hi + 4.4, face: e > 0 ? 'right' : 'left', w: Math.min(l * 1.6, rank > 3 ? 18 : 9) }); break; } }
          if (ok && out > 0) { const a = Math.min(edge, edge + e * out), b = Math.max(edge, edge + e * out); if (free(f, -3, 3, a, b, floor - SLAB, floor + 3.2)) { box(f, 'dark', -3, 3, a, b, floor - SLAB, floor); box(f, 'glass', -2.6, 2.6, a, b, floor, floor + 3); box(f, 'roof', -3, 3, a, b, floor + 3, floor + 3.3); } }
        }
        if (!rank) { const e = g['side1'] ? 1 : g['side-1'] ? -1 : 0; if (e) house(g, e); }
        for (const e of [-1, 1]) P.signs.push({ f, u: e * (u + 0.15), v: (g.v0 + g.v1) / 2, y: floor + tall * 0.62, face: e > 0 ? 'front' : 'back', w: Math.min(v1 - v0 - 2, [6, 9, 13, 18, 24, 30][rank]) });
        g.hub = { f, u: g.len / 2, v0, v1, floor, ground: land(f, -u, u, v0 - 6, v1 + 6).lo }; return true;
      }
      function stairs(g, p, e, u, floor) {
        const y = p.a.r.at(p.a.st.c).y + 1.05, run = (floor - y) * 1.75, w = Math.min(p.isle ? 3 : 2.2, p.w - 2.6), way = Math.sign(Math.cos(p.a.h - g.f.h)), s = p.a.st.c + g.move * way, at = (k) => local(g.f, p.a.r.at(s + k * way, p.off)), a = e * u, b = e * (u + run); if (Math.abs(g.move + b) > g.half - 6 || w < 1.2) return;
        const m0 = at(a).v, m1 = at(b).v; P.parts.push({ f: g.f, mat: 'panel', ramp: true, u0: a, u1: b, v0: m0 - w / 2, v1: m0 + w / 2, w0: m1 - w / 2, w1: m1 + w / 2, yA: floor, yB: y, h: 2.7 });
      }
      function house(g, e) { // 小さな駅の平屋。切妻屋根
        const { f } = g, a = g['side' + e].v + e * 1.5, b = a + e * 7, lo = Math.min(a, b), hi = Math.max(a, b), G = land(f, -8, 8, lo, hi); if (G.hi - G.lo > 4 || !free(f, -8, 8, lo, hi, G.lo, G.hi + 7)) return;
        box(f, 'plaster', -8, 8, lo, hi, G.lo - 1, G.hi + 3.4); P.parts.push({ f, mat: 'tile', gable: true, u0: -8.8, u1: 8.8, v0: lo - 0.9, v1: hi + 0.9, y0: G.hi + 3.3, y1: G.hi + 5.6 }); box(f, 'door', -1.8, 1.8, e < 0 ? lo - 0.1 : hi, e < 0 ? lo : hi + 0.1, G.hi - 0.1, G.hi + 2.5); P.signs.push({ f, u: 0, v: (e < 0 ? lo : hi) + e * 0.2, y: G.hi + 3.05, face: e > 0 ? 'right' : 'left', w: 4 }); site(f, -8, 8, lo, hi);
      }
      // --- 高架下の駅舎
      function high(g) {
        const { f } = g, u = g.len / 2, v0 = g.v0 - [1, 2.5, 4, 5, 9, 14][rank], v1 = g.v1 + [1, 2.5, 4, 5, 9, 14][rank], G = land(f, -u, u, v0, v1), low = Math.min(...g.list.map((a) => a.y)), under = low - 2.75, tall = Math.min(under - 0.1, G.hi + [4, 5, 6.5, 8, 9.5, 11][rank]);
        g.hub = { f, u, v0, v1, floor: G.hi, ground: G.lo }; if (tall - G.hi < 2.8 || !free(f, -u, u, v0, v1, G.lo, tall)) return false;
        box(f, rank ? 'glass' : 'panel', -u, u, v0, v1, G.lo - 1, tall); box(f, 'roof', -u - 0.4, u + 0.4, v0 - 0.4, v1 + 0.4, tall, tall + 0.4); site(f, -u, u, v0, v1);
        for (const e of [-1, 1]) { const x = e < 0 ? v0 : v1, W = [3, 5, 8, 12, 14, 16][rank], E = [1.4, 2.2, 3.2, 4.2, 5, 6][rank], n = rank > 3 ? [-0.72, -0.25, 0.25, 0.72] : rank > 1 ? [-0.55, 0.55] : [0]; for (const k of n) { const c = k * u; box(f, 'door', c - W / 2, c + W / 2, e < 0 ? x - 0.12 : x, e < 0 ? x : x + 0.12, G.hi - 0.1, G.hi + 3); box(f, 'metal', c - W * 0.7, c + W * 0.7, e < 0 ? x - E : x, e < 0 ? x : x + E, G.hi + 3.15, G.hi + 3.45); } P.signs.push({ f, u: 0, v: x + e * 0.25, y: Math.min(tall - 0.7, G.hi + 4.6), face: e > 0 ? 'right' : 'left', w: Math.min(u * 1.2, [5, 9, 13, 18, 24, 30][rank]) }); }
        if (under - tall > 3.5) for (const e of [-1, 1]) { const x = e < 0 ? v0 : v1 - 3, t = e * (u - 4); if (free(f, t - 2.5, t + 2.5, x, x + 3, tall, under)) box(f, 'panel', t - 2.5, t + 2.5, x, x + 3, tall, under); } // 高い高架では、エレベーターの塔でつなぐ
        return true;
      }
      // --- 地下駅の出入口
      function under(g) {
        const { f } = g, n = [2, 4, 6, 8, 12, 16][rank], G0 = land(f, -5, 5, -5, 5); g.hub = null; let made = 0, at = null;
        for (let i = 0; i < n * 3 && made < n; i++) {
          const e = i % 2 ? 1 : -1, u = (((Math.floor(i / 2) + 0.5) / Math.ceil(n * 0.75)) % 1 - 0.5) * g.half * 1.7, off = 7 + (i % 3) * 5, a = e > 0 ? g.v1 + off : g.v0 - off - 3.4, G = land(f, u - 4, u + 4, a, a + 3.4); if (G.hi - G.lo > 3 || !free(f, u - 4.5, u + 4.5, a - 0.5, a + 4, G.lo - 1, G.hi + 5)) continue; made++;
          box(f, 'glass', u - 4, u + 4, a, a + 3.4, G.lo - 1, G.hi + 2.7); box(f, 'roof', u - 4.6, u + 4.6, a - 0.5, a + 3.9, G.hi + 2.7, G.hi + 3); box(f, 'door', u + 4, u + 4.12, a + 0.5, a + 2.9, G.hi - 0.1, G.hi + 2.4); P.signs.push({ f, u: u + 4.25, v: a + 1.7, y: G.hi + 3.35, face: 'front', w: 3.4 }); site(f, u - 4, u + 4, a, a + 3.4); if (!at) at = world(f, u, a + 1.7);
        }
        if (at) g.hub = { f: frame(at.x, at.z, f.h), u: 4, v0: -1.7, v1: 1.7, floor: G0.hi, ground: G0.lo };
      }
      // --- 大きな駅の駅ビル
      function tower(g) {
        const { f } = g, XL = rank > 2, most = [0, 0, 1, 2, 4, 6][rank], put = []; // most: 駅ビルの棟数。規模が大きいほど、線路の両側に何棟も並ぶ
        let floors = [0, 0, 4, 9, 17, 27][rank] + Math.round(rnd() * [0, 0, 2, 4, 6, 10][rank]); const main = floors;
        for (const [len, dep] of [...(rank > 4 ? [[130, 46], [104, 40]] : []), ...(rank > 3 ? [[92, 34]] : []), ...(XL ? [[78, 28], [60, 22], [44, 16]] : [[48, 18], [36, 14]])]) for (const c of [0, 0.45, -0.45, ...(rank > 3 ? [0.8, -0.8, 1.15, -1.15] : [])].map((k) => k * g.half)) for (const e of rnd() < 0.5 ? [1, -1] : [-1, 1]) {
          const gap = g.kind === 'low' ? 5 : g.kind === 'high' ? 6 : 12, a = e > 0 ? g.v1 + gap : g.v0 - gap - dep, b = a + dep, u0 = c - len / 2, u1 = c + len / 2, G = land(f, u0, u1, a, b), y = G.hi + 5 + floors * 4.2; if (G.hi - G.lo > 7 || put.some((q) => u0 < q[1] + 5 && u1 > q[0] - 5 && a < q[3] + 5 && b > q[2] - 5) || !free(f, u0 - 1, u1 + 1, a - 1, b + 1, G.lo - 2, y)) continue;
          const style = ['tower', 'strip', 'glass'][Math.floor(rnd() * 3)], tone = [0xffffff, 0xeee6d8, 0xdfe4e8, 0xd9c8b4][Math.floor(rnd() * 4)], out = e > 0 ? b : a;
          box(f, 'shop', u0, u1, a, b, G.lo - 1, G.hi + 5, { tone }); box(f, 'metal', u0 - 1.6, u1 + 1.6, e > 0 ? b : a - 3, e > 0 ? b + 3 : a, G.hi + 4.4, G.hi + 5); box(f, style, u0, u1, a, b, G.hi + 5, y, { tone }); box(f, 'roof', u0 - 0.3, u1 + 0.3, a - 0.3, b + 0.3, y, y + 1); box(f, 'metal', c - len * 0.3, c + len * 0.12, a + dep * 0.25, b - dep * 0.25, y + 1, y + 4.5); box(f, 'metal', c + len * 0.2, c + len * 0.36, a + dep * 0.3, b - dep * 0.35, y + 1, y + 3.4);
          site(f, u0, u1, a, b); P.signs.push({ f, u: c, v: out + e * 0.3, y: y - 2.6, face: e > 0 ? 'right' : 'left', w: Math.min(len * 0.5, 22) }, { f, u: c, v: (e > 0 ? a : b) - e * 0.3, y: y - 2.6, face: e > 0 ? 'left' : 'right', w: Math.min(len * 0.4, 18) }); if (g.kind === 'high') { const k = e > 0 ? [g.v1 + 0.3, a] : [b, g.v0 - 0.3], top = g.y + 4.4; box(f, 'glass', c - 6, c + 6, k[0], k[1], G.lo - 1, top); box(f, 'roof', c - 6.4, c + 6.4, k[0], k[1], top, top + 0.4); } // 高架のホームと駅ビルをつなぐ
          put.push([u0, u1, a, b]); if (!P.tower) P.tower = { floors, len, dep, n: 0 }; P.tower.n = put.length; if (put.length >= most) return towerOver(); floors = Math.max(4, Math.round(main * (0.45 + rnd() * 0.4))); // 2棟目からは少し低く
        }
        towerOver();
        function towerOver() {
        if (put.length && rank < 4) return;
        // 横に空きがなければ、橋上駅舎の上に建てる
        const h = g.hub; if (g.kind !== 'low' || !h || h.v1 - h.v0 < 12) return; const n = Math.min(main, [0, 0, 4, 7, 7, 9][rank]), base = h.floor + HALL[rank] + 0.5, u = h.u * 0.86, v0 = h.v0 + 1.5, v1 = h.v1 - 1.5, y = base + n * 4.2; if (!free(f, -u, u, v0, v1, base, y)) return;
        box(f, ['strip', 'glass', 'tower'][Math.floor(rnd() * 3)], -u, u, v0, v1, base, y, { tone: 0xeee6d8 }); box(f, 'roof', -u - 0.3, u + 0.3, v0 - 0.3, v1 + 0.3, y, y + 0.9); box(f, 'metal', -u * 0.5, u * 0.3, v0 + 4, v1 - 4, y + 0.9, y + 4); for (const e of [-1, 1]) P.signs.push({ f, u: e * (u + 0.3), v: (v0 + v1) / 2, y: y - 2.6, face: e > 0 ? 'front' : 'back', w: Math.min((v1 - v0) * 0.6, 20) }); P.tower = { ...(P.tower || { floors: n }), over: true }; }
      }
      // --- 駅舎どうしを連絡通路でつなぐ
      function join(list) {
        const H = list.filter((g) => g.hub).map((g) => g.hub), mid = (h) => world(h.f, 0, (h.v0 + h.v1) / 2), done = H.slice(0, 1); P.links = 0; P.hubCount = H.length; P.hubs = H.map((h) => { const m = mid(h); return { x: Math.round(m.x), z: Math.round(m.z), y: Math.round(h.floor), u: Math.round(h.u), w: Math.round(h.v1 - h.v0) }; });
        for (const h of H.slice(1)) {
          const b = mid(h); let best = null; for (const k of done) { const a = mid(k), d = Math.hypot(a.x - b.x, a.z - b.z); if (!best || d < best.d) best = { k, a, d }; } done.push(h); if (best.d < 3 || best.d > 420) continue;
          const f = frame(best.a.x, best.a.z, Math.atan2(b.x - best.a.x, -(b.z - best.a.z))), rim = (q, dir) => { const c = mid(q), w = Math.min(...[[q.u, Math.abs(Math.cos(f.h - q.f.h))], [(q.v1 - q.v0) / 2, Math.abs(Math.sin(f.h - q.f.h))]].map(([s, k]) => (k < 1e-3 ? 1e9 : s / k))); void c; void dir; return w; }; let u0 = rim(best.k), u1 = best.d - rim(h); if (u1 - u0 < 1) { P.links++; continue; } // もう接している
          const G = land(f, u0, u1, -2, 2), ys = [best.k.floor, h.floor, G.hi + 6]; for (let u = u0; u <= u1; u += 5) { const p = world(f, u, 0); for (const q of tracks.near(p.x, p.z, 3)) ys.push(q[2] + CLEAR + SLAB, q[2] - 2.7 - 3.6); }
          // 高さごとに、通れる範囲を調べる。端が自分の線路に近すぎるときは、18mまで離れた所から上がる
          const clear = (y, a, b) => free(f, a, b, -2.4, 2.4, y - SLAB, y + 3.5), fit = (y) => { let a = u0, b = u1; while (a < u0 + 18 && a < b - 4 && !clear(y, a, a + 3)) a += 2; while (b > u1 - 18 && b > a + 4 && !clear(y, b - 3, b)) b -= 2; return b - a >= 3 && clear(y, a, b) ? { y, a, b, cost: Math.abs(y - best.k.floor) + Math.abs(y - h.floor) + (a - u0 + u1 - b) * 0.5 } : null; };
          const way = ys.filter((y) => y > G.hi - 0.5 && (y > G.hi + 4.5 || u1 - u0 < 45)).map(fit).filter(Boolean).sort((p, q) => p.cost - q.cost)[0]; if (!way) continue; const y = way.y;
          for (const [q, a, b] of [[best.k, u0 - 1, way.a + 1], [h, way.b - 1, u1 + 1]]) if (b - a > 2.5 && q.floor < q.ground + 6) { const E = land(f, a, b, -2, 2), t = E.hi + 3.4; if (free(f, a, b, -2.2, 2.2, E.lo, t)) { box(f, 'glass', a, b, -2.2, 2.2, E.lo - 1, t); box(f, 'roof', a, b, -2.6, 2.6, t, t + 0.3); site(f, a, b, -2, 2); } } // 高架の下を抜ける地上の通路
          u0 = way.a; u1 = way.b;
          box(f, 'dark', u0 - 1, u1 + 1, -2.5, 2.5, y - SLAB, y); box(f, 'glass', u0 - 1, u1 + 1, -2.2, 2.2, y, y + 3); box(f, 'roof', u0 - 1, u1 + 1, -2.6, 2.6, y + 3, y + 3.35);
          for (const [q, u, dir] of [[best.k, u0, 1], [h, u1, -1]]) if (Math.abs(q.floor - y) > 1.5) { const a = Math.min(u, u + dir * 6), base = Math.min(q.ground - 1, q.floor), top = Math.max(y + 3.6, q.floor + 3.6); if (free(f, a, a + 6, -3, 3, base, top)) { box(f, 'panel', a, a + 6, -3, 3, base, top); box(f, 'roof', a - 0.3, a + 6.3, -3.3, 3.3, top, top + 0.4); site(f, a, a + 6, -3, 3); } } // 高さが違えば、昇り降りの塔
          if (y > G.hi + 4) for (let u = u0 + 9; u < u1 - 6; u += 16) { const p = world(f, u, 0), g0 = T.height(p.x, p.z); if (tracks.free(p.x, p.z, 1, g0, y - SLAB)) box(f, 'metal', u - 0.4, u + 0.4, -0.4, 0.4, g0 - 1, y - SLAB); }
          if (y < G.hi + 7) site(f, u0, u1, -2.5, 2.5); P.links++;
        }
      }
    }
    route.sites = plans.flatMap((p) => p.sites); return plans;
  };

  // --- 描画
  const tex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const window_ = (x, a, b, w, h, lit, r) => { if (lit) { x.fillStyle = r() < 0.72 ? `rgb(255,${225 + r() * 25 | 0},${170 + r() * 50 | 0})` : '#1a2028'; x.fillRect(a, b, w, h); return; } const g = x.createLinearGradient(a, b, a + w, b + h), v = r() * 18; g.addColorStop(0, `rgb(${118 + v},${146 + v},${164 + v})`); g.addColorStop(0.55, `rgb(${66 + v},${88 + v},${104 + v})`); g.addColorStop(1, `rgb(${92 + v},${116 + v},${132 + v})`); x.fillStyle = g; x.fillRect(a, b, w, h); };
  const DRAW = { // [幅m, 高さm, 絵]。lit=true は明かりだけの絵
    glass: [12, 4.2, (x, W, H, lit, r) => { x.fillStyle = lit ? '#000' : '#c9ced1'; x.fillRect(0, 0, W, H); for (let i = 0; i < 8; i++) { window_(x, i * W / 8 + 3, H * 0.1, W / 8 - 6, H * 0.52, lit, r); window_(x, i * W / 8 + 3, H * 0.65, W / 8 - 6, H * 0.3, lit, r); } }],
    strip: [12, 4.2, (x, W, H, lit, r) => { x.fillStyle = lit ? '#000' : '#e4e1da'; x.fillRect(0, 0, W, H); for (let i = 0; i < 6; i++) window_(x, i * W / 6 + 1, H * 0.26, W / 6 - 2, H * 0.46, lit, r); if (!lit) { x.fillStyle = 'rgba(0,0,0,.16)'; x.fillRect(0, H * 0.72, W, 5); x.fillRect(0, 0, W, 3); } }],
    tower: [9, 4.2, (x, W, H, lit, r) => { x.fillStyle = lit ? '#000' : '#d8d3c8'; x.fillRect(0, 0, W, H); for (let i = 0; i < 3; i++) window_(x, i * W / 3 + W * 0.06, H * 0.2, W * 0.215, H * 0.58, lit, r); if (!lit) { x.strokeStyle = 'rgba(70,60,50,.25)'; x.lineWidth = 2; for (let i = 0; i <= 3; i++) { x.beginPath(); x.moveTo(i * W / 3, 0); x.lineTo(i * W / 3, H); x.stroke(); } } }],
    shop: [12, 5, (x, W, H, lit, r) => { x.fillStyle = lit ? '#000' : '#8f8a82'; x.fillRect(0, 0, W, H); const C = ['#b3342d', '#1d6a96', '#2f7d4f', '#d39a2a', '#e8e4da', '#40474f']; for (let i = 0; i < 4; i++) { window_(x, i * W / 4 + 5, H * 0.34, W / 4 - 10, H * 0.6, lit, () => 0.3); x.fillStyle = C[Math.floor(r() * C.length)]; if (lit) x.globalAlpha = 0.7; x.fillRect(i * W / 4 + 5, H * 0.14, W / 4 - 10, H * 0.15); x.globalAlpha = 1; } }],
    panel: [4, 4, (x, W, H, lit, r) => { x.fillStyle = lit ? '#000' : '#c4c6c3'; x.fillRect(0, 0, W, H); if (lit) return; x.strokeStyle = '#9da09e'; x.lineWidth = 3; for (let i = 0; i <= 2; i++) { x.strokeRect(i * W / 2, 0, W / 2, H / 2); x.strokeRect(i * W / 2, H / 2, W / 2, H / 2); } for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(80,80,74,${r() * 0.07})`; x.fillRect(r() * W, 0, 1 + r() * 5, H); } }],
    plaster: [8, 3.6, (x, W, H, lit, r) => { x.fillStyle = lit ? '#000' : '#e6ddca'; x.fillRect(0, 0, W, H); for (const i of [0.12, 0.62]) window_(x, W * i, H * 0.3, W * 0.22, H * 0.36, lit, r); if (!lit) { x.fillStyle = '#7b5c43'; x.fillRect(0, H * 0.82, W, H * 0.18); x.fillRect(0, H * 0.14, W, 5); } }],
    door: [3, 3, (x, W, H, lit, r) => { x.fillStyle = lit ? '#ffedc8' : '#2c3338'; x.fillRect(0, 0, W, H); if (lit) return; const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#d9cda8'); g.addColorStop(1, '#6d6a60'); x.fillStyle = g; x.fillRect(W * 0.04, H * 0.05, W * 0.92, H * 0.95); void r; }],
  };
  const PLAIN = { dark: 0x6d7072, roof: 0xa3a8a8, metal: 0xb9bfc0, tile: 0x5a5f66 };
  RA.Stations = class {
    constructor(scene, route, env) {
      this.group = new THREE.Group(); scene.add(this.group); this.env = env; this.route = route; this.city = this.ground = null; this.plans = RA.planStations(route); this.mats = {};
      const glow = { day: 0, dusk: 0.6, night: 1 }[env.time] || 0;
      for (const [k, [w, h, draw]] of Object.entries(DRAW)) { const W = 512, H = Math.max(64, Math.round(512 * h / w)), mk = (lit) => tex(W, H, (x) => draw(x, W, H, lit, RA.random(k.length * 7))), m = new THREE.MeshLambertMaterial({ map: mk(false), vertexColors: true, side: THREE.DoubleSide }); if (glow || k === 'door') { m.emissive.setScalar(k === 'door' ? Math.max(0.35, glow) : glow * 0.85); m.emissiveMap = mk(true); } m.userData.size = [w, h]; this.mats[k] = m; }
      for (const k in PLAIN) { const m = new THREE.MeshLambertMaterial({ color: PLAIN[k], vertexColors: true, side: THREE.DoubleSide }); m.userData.size = [4, 4]; this.mats[k] = m; } this.mats.light = new THREE.MeshBasicMaterial({ color: 0xfff3d6 }); this.mats.light.userData.size = [1, 1]; this.glow = glow;
    }
    _build(P) {
      const sets = {}, g = new THREE.Group(), c = new THREE.Color(), put = (mat, q, uv, n, tone) => { const s = sets[mat] || (sets[mat] = { p: [], n: [], u: [], c: [] }); const e1 = [0, 1, 2].map((i) => q[1][i] - q[0][i]), e2 = [0, 1, 2].map((i) => q[2][i] - q[0][i]), out = (e1[1] * e2[2] - e1[2] * e2[1]) * n[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * n[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * n[2]; for (const i of out >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { // 表と裏を、面の向きに合わせる
         s.p.push(q[i][0] - P.x, q[i][1], q[i][2] - P.z); s.n.push(...n); s.u.push(...uv[i]); s.c.push(tone.r, tone.g, tone.b); } };
      for (const b of P.parts) {
        const [W, H] = this.mats[b.mat].userData.size, f = b.f, at = (u, v, y) => { const p = world(f, u, v); return [p.x, y, p.z]; }, dir = (u, v) => [f.s * u + f.c * v, 0, -f.c * u + f.s * v], tone = c.clone().setHex(b.tone === undefined ? 0xffffff : b.tone), side = (a, z, y0, y1, n, k = 1) => { const L = Math.hypot(a[0] - z[0], a[1] - z[1]) / W, t = tone.clone().multiplyScalar(k); put(b.mat, [at(...a, y0), at(...z, y0), at(...z, y1), at(...a, y1)], [[0, 0], [L, 0], [L, (y1 - y0) / H], [0, (y1 - y0) / H]], n, t); };
        if (b.ramp) { // ホームへ下りる階段の覆い
          const q = (u, v, y) => at(u, v, y), e = Math.sign(b.u1 - b.u0), L = Math.abs(b.u1 - b.u0) / W, h = b.h, n = dir(e, 0), A = [[b.u0, b.v0, b.u1, b.w0, -1], [b.u0, b.v1, b.u1, b.w1, 1]];
          for (const [ua, va, ub, vb, s] of A) put(b.mat, [q(ua, va, b.yA), q(ub, vb, b.yB), q(ub, vb, b.yB + h), q(ua, va, b.yA + h)], [[0, 0], [L, 0], [L, h / H], [0, h / H]], dir(0, s), tone);
          for (const y of [0, h]) put(b.mat, [q(b.u0, b.v0, b.yA + y), q(b.u0, b.v1, b.yA + y), q(b.u1, b.w1, b.yB + y), q(b.u1, b.w0, b.yB + y)], [[0, 0], [0.6, 0], [0.6, L], [0, L]], [0, y ? 1 : -1, 0], tone.clone().multiplyScalar(y ? 1 : 0.6));
          put('door', [q(b.u1, b.w0, b.yB), q(b.u1, b.w1, b.yB), q(b.u1, b.w1, b.yB + h), q(b.u1, b.w0, b.yB + h)], [[0, 0], [0.8, 0], [0.8, 0.9], [0, 0.9]], n, tone); continue;
        }
        if (b.gable) { const m = (b.v0 + b.v1) / 2, k = 0.75; for (const [v, s] of [[b.v0, -1], [b.v1, 1]]) put(b.mat, [at(b.u0, v, b.y0), at(b.u1, v, b.y0), at(b.u1, m, b.y1), at(b.u0, m, b.y1)], [[0, 0], [4, 0], [4, 1], [0, 1]], [dir(0, s * 0.5)[0], 0.85, dir(0, s * 0.5)[2]], tone); for (const u of [b.u0 + 0.8, b.u1 - 0.8]) put('plaster', [at(u, b.v0, b.y0), at(u, b.v1, b.y0), at(u, m, b.y1), at(u, m, b.y1)], [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]], dir(Math.sign(u), 0), tone.clone().multiplyScalar(k)); continue; }
        side([b.u0, b.v0], [b.u1, b.v0], b.y0, b.y1, dir(0, -1), 0.95); side([b.u1, b.v1], [b.u0, b.v1], b.y0, b.y1, dir(0, 1), 1); side([b.u1, b.v0], [b.u1, b.v1], b.y0, b.y1, dir(1, 0), 0.9); side([b.u0, b.v1], [b.u0, b.v0], b.y0, b.y1, dir(-1, 0), 0.9);
        for (const [y, k] of [[b.y0, -1], [b.y1, 1]]) put(PLAIN[b.mat] || b.mat === 'light' ? b.mat : 'roof', [at(b.u0, b.v0, y), at(b.u1, b.v0, y), at(b.u1, b.v1, y), at(b.u0, b.v1, y)], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, k, 0], tone.clone().multiplyScalar(k > 0 ? 1 : 0.75));
      }
      for (const k in sets) { const s = sets[k], geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(s.p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(s.n, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(s.u, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(s.c, 3)); g.add(new THREE.Mesh(geo, this.mats[k])); }
      if (P.signs.length) { // 駅名と、乗り入れる路線の色
        const t = tex(1024, 160, (x, w, h) => { x.fillStyle = '#f7f6f2'; x.fillRect(0, 0, w, h); const n = P.lines.length; P.lines.forEach(([, col], i) => { x.fillStyle = col; x.fillRect(i * w / n, h - 22, w / n, 22); }); x.fillStyle = '#17232e'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = 'bold 100px "BIZ UDPGothic",sans-serif'; x.fillText(P.name + '駅', w / 2, h * 0.44, w * 0.94); }), m = this.glow ? new THREE.MeshBasicMaterial({ map: t }) : new THREE.MeshLambertMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.25 }); P.own = [t, m];
        for (const s of P.signs) { const q = world(s.f, s.u, s.v), b = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.w * 160 / 1024), m); b.position.set(q.x - P.x, s.y, q.z - P.z); b.rotation.y = -s.f.h + { front: Math.PI, back: 0, right: Math.PI / 2, left: -Math.PI / 2 }[s.face]; g.add(b); }
      }
      g.position.set(P.x, 0, P.z); return g;
    }
    update(p, far, deep) { // 近い駅から1コマに1つずつ組み立て、離れたら捨てる
      this.group.visible = !deep; if (deep) return; let best = null, bd = far;
      for (const P of this.plans) { const d = Math.hypot(P.x - p.x, P.z - p.z); if (P.mesh && d > far + 300) { this.group.remove(P.mesh); P.mesh.traverse((m) => { if (m.geometry) m.geometry.dispose(); }); (P.own || []).forEach((q) => q.dispose()); P.mesh = P.own = null; } if (!P.mesh && d < bd) { bd = d; best = P; } }
      if (best) { best.mesh = this._build(best); this.group.add(best.mesh); } else if (this.city) this._fill(p, far);
    }
    // 駅のまわりの空き地を埋める。地図(と PLATEAU の建物)が読めてから、1コマに1駅ずつ
    _fill(p, far) {
      const now = performance.now(), { src, plateau, covered } = this.city;
      for (const P of this.plans) {
        const R = RA.fillReach(P.rank); if (!P.mesh || P.mesh.userData.filled || !R || Math.hypot(P.x - p.x, P.z - p.z) > Math.min(far, 1500)) continue;
        if (!P.lots) {
          const keys = src.keysAround(P, R); if (!keys.every((k) => src.ready.has(k))) { for (const k of keys) src.load(k); continue; } if (!P.since) P.since = now; const [a, b] = plateau.progress([P]); if (a < b && now - P.since < 15000) continue;
          P.lots = RA.fillLots({ f: P.f, rank: P.rank, seed: P.seed, routes: [this.route, ...(this.route.neighbors || [])], tiles: keys.map((k) => src.ready.get(k)), parts: this.plans.filter((q) => Math.hypot(q.x - P.x, q.z - P.z) < 1200).flatMap((q) => [...q.parts, ...(q.lots || [])]), height: (x, z) => this.route.terrain.height(x, z), gone: (ring) => this.city._blocked(ring), taken: (x, z) => covered.has(Math.floor(x / 4) + ',' + Math.floor(z / 4)) });
          this._clearTrees(P.lots);
        }
        P.mesh.userData.filled = true; if (P.lots.length) P.mesh.add(this._build({ x: P.x, z: P.z, parts: P.lots, signs: [] }).translateX(-P.x).translateZ(-P.z)); return;
      }
    }
    _clearTrees(lots) { // 新しく建てた所の木を消し、これから植える木も除く
      if (!this.ground || !lots.length) return; const m = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (const b of lots) if (b.mat !== 'roof' && b.mat !== 'metal') (this.route.sites || (this.route.sites = [])).push(...spots(b)); const now = lots.filter((b) => b.mat !== 'roof' && b.mat !== 'metal');
      for (const c of this.ground.cells.values()) { if (!c.trees) continue; let hit = false; for (let i = 0; i < c.trees.count; i++) { c.trees.getMatrixAt(i, m); const q = { x: c.x0 + m.elements[12], z: c.z0 + m.elements[14] }; if (now.some((b) => { const l = local(b.f, q); return l.u > b.u0 - 3 && l.u < b.u1 + 3 && l.v > b.v0 - 3 && l.v < b.v1 + 3; })) { c.trees.setMatrixAt(i, zero); hit = true; } } if (hit) c.trees.instanceMatrix.needsUpdate = true; }
    }
  };
})(window.RA = window.RA || {});
