// 旅客配分: 開業済みの路線網に対して、利用者数・区間の混雑・運賃収入(1日分)を求める。
// 流れ: 駅間の最短経路 → 車/徒歩との選択 → 経路に人数を積む → 定員を超えた分は積み残し
// 大きい路線網では時間がかかるので、途中で区切れる形(steps)で書いてある。RA.assign は一気に、RA.assignSlowly は画面を止めずに計算する。
(function (RA) {
  function* steps(game, demand) {
    const B = RA.behaviour;
    const lines = game.lines.filter((l) => l.builtStops.length > 1), on = new Set(lines.flatMap((l) => l.builtStops));
    const res = { riders: 0, revenue: 0, leftBehind: 0, lines: {}, stations: {}, upkeep: 0, profit: 0 };
    const stations = game.stations.filter((s) => !s.node && on.has(s.id));
    const S = stations.length, indexOf = new Map(stations.map((s, i) => [s.id, i]));
    stations.forEach((s) => { res.stations[s.id] = 0; });

    // --- グラフ: 0..S-1 は駅、以降は「路線の何番目の停車駅に乗車中」
    const adj = stations.map(() => []), rideOf = []; let edges = 0, part = 0;
    const add = (a, b, min, ride) => { edges++; adj[a].push([b, min, ride ? rideOf.push(ride) - 1 : -1]); };
    for (const l of lines) {
      const tt = RA.timetable(game, l, l.builtStops), base = adj.length, n = l.builtStops.length, pass = new Set(l.pass || []);
      const r = res.lines[l.id] = { riders: 0, revenue: 0, tt, km: game.lineKm(l, true), load: [new Array(n - 1).fill(0), new Array(n - 1).fill(0)] };
      r.capacity = 60 / RA.peakHeadway(l) * RA.trainCapacity(l); // 人/時/方向
      const wait = Math.min(20, RA.meanHeadway(l) / 2) + B.transferMin / 2;
      for (let i = 0; i < n; i++) adj.push([]);
      l.builtStops.forEach((id, i) => {
        const st = indexOf.get(id), skip = i && i < n - 1 && pass.has(id); // 通過駅では乗り降りできない
        const only = l.only && l.only[id]; // 乗車だけ・降車だけの駅
        if (!skip && only !== 'off') add(st, base + i, wait);
        if (!skip && only !== 'on') add(base + i, st, B.transferMin / 2);
        if (i < n - 1) {
          const m = Math.max(0.1, tt.at[i + 1] - tt.at[i]);
          add(base + i, base + i + 1, m, { l, r, seg: i, dir: 0 });
          if (!tt.single) add(base + i + 1, base + i, m, { l, r, seg: i, dir: 1 });
        }
      });
      if (tt.loop) { add(base, base + n - 1, 0); add(base + n - 1, base, 0); }
      yield 0.2 * ++part / lines.length;
    }
    // 近くにある別の駅へは、歩いて乗り換えられる。600m以内の相手だけを、位置のマス目から探す
    const tied = RA.joinedPairs(game, true), DEG = 0.01, cell = new Map(), key = (a, b) => a * 100003 + b; stations.forEach((s, i) => { const k = key(Math.floor(s.lon / DEG), Math.floor(s.lat / DEG)); if (!cell.has(k)) cell.set(k, []); cell.get(k).push(i); });
    const around = (s, km, fn) => { const nx = Math.ceil(km / (111.32 * DEG * Math.max(0.1, Math.cos(s.lat * Math.PI / 180)))), ny = Math.ceil(km / (110.5 * DEG)), a = Math.floor(s.lon / DEG), b = Math.floor(s.lat / DEG); for (let u = a - nx; u <= a + nx; u++) for (let v = b - ny; v <= b + ny; v++) for (const j of cell.get(key(u, v)) || []) fn(j); };
    for (let i = 0; i < S; i++) {
      const list = []; around(stations[i], 0.6, (j) => { if (j < i) list.push(j); }); list.sort((a, b) => a - b);
      for (const j of list) { const km = RA.dist(stations[i], stations[j]); if (km > 0.6) continue; const t = tied.has(stations[i].id + '|' + stations[j].id); if (!t && km >= 0.3) continue; const m = t ? Math.max(0.5, km * B.detour / B.walkKmh * 60 - 1) : km * B.detour / B.walkKmh * 60 + 1; add(i, j, m); add(j, i, m); } // 通路や駅舎でつながる駅は、乗り換えが楽
    }
    // --- 駅勢圏のマス。ここに出てくる駅だけを、出発駅・到着駅として調べる
    const walkMin = (km) => km * B.detour / B.walkKmh * 60, served = [], uses = new Set();
    for (const c of demand.cells) {
      const near = []; around(c, B.accessKm, (i) => { const km = RA.dist(c, stations[i]); if (km <= B.accessKm) near.push({ i, km }); }); near.sort((a, b) => a.km - b.km || a.i - b.i); near.length = Math.min(3, near.length);
      if (near.length) { served.push({ c, near }); for (const x of near) uses.add(x.i); }
    }
    const U = [...uses].sort((a, b) => a - b), u = new Int32Array(S).fill(-1), M = U.length; U.forEach((s, i) => { u[s] = i; }); for (const q of served) for (const x of q.near) x.u = u[x.i];
    yield;

    // --- 駅間の最短経路。配列に詰めてから、出発駅ごとに調べる
    const N = adj.length, head = new Int32Array(N + 1), to = new Int32Array(edges), from = new Int32Array(edges), cost = new Float64Array(edges), ride = new Int32Array(edges); { let k = 0; for (let a = 0; a < N; a++) { head[a] = k; for (const [b, m, r] of adj[a]) { from[k] = a; to[k] = b; cost[k] = m; ride[k++] = r; } } head[N] = k; }
    const time = new Float64Array(M * M), prev = Array.from({ length: M }), d = new Float64Array(N); let hk = new Float64Array(4096), hv = new Int32Array(4096);
    for (let s = 0; s < M; s++) {
      const p = prev[s] = new Int32Array(N).fill(-1); d.fill(Infinity); let size = 0;
      const push = (k, v) => { if (size === hk.length) { const a = new Float64Array(size * 2), b = new Int32Array(size * 2); a.set(hk); b.set(hv); hk = a; hv = b; } let i = size++; while (i > 0) { const q = (i - 1) >> 1; if (hk[q] <= k) break; hk[i] = hk[q]; hv[i] = hv[q]; i = q; } hk[i] = k; hv[i] = v; };
      d[U[s]] = 0; push(0, U[s]); let left = M;
      while (size) {
        const k = hk[0], v = hv[0]; if (--size) { const a = hk[size], b = hv[size]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= size) break; if (c + 1 < size && hk[c + 1] < hk[c]) c++; if (hk[c] >= a) break; hk[i] = hk[c]; hv[i] = hv[c]; i = c; } hk[i] = a; hv[i] = b; }
        if (k > d[v]) continue; if (v < S && u[v] >= 0 && --left === 0) break; // 調べる駅がすべて決まったら終わり
        for (let e = head[v]; e < head[v + 1]; e++) { const t = k + cost[e], w = to[e]; if (t < d[w]) { d[w] = t; p[w] = e; push(t, w); } }
      }
      for (let q = 0; q < M; q++) time[s * M + q] = d[U[q]];
      if (s % 4 === 3) yield 0.2 + 0.4 * s / M;
    }
    // --- 手段選択
    const flow = new Float64Array(M * M), fare = new Float64Array(M * M).fill(-1), fareOf = (a, b) => { const k = a * M + b; if (fare[k] < 0) fare[k] = game.farePer(RA.dist(stations[U[a]], stations[U[b]])); return fare[k]; };
    for (let i = 0; i < served.length; i++) {
      const o = served[i];
      for (const q of served) {
        if (o === q) continue;
        let best = Infinity, bo = 0, bq = 0;
        for (const a of o.near) for (const b of q.near) {
          if (a.u === b.u) continue;
          const m = time[a.u * M + b.u] + (walkMin(a.km) + walkMin(b.km)) * B.walkWeight;
          if (m < best) { best = m; bo = a.u; bq = b.u; }
        }
        if (best === Infinity) continue;
        const km = RA.dist(o.c, q.c);
        const train = best * B.yenPerMin + fareOf(bo, bq);
        const car = (km * B.detour / B.carKmh * 60 + B.carFixedMin) * B.yenPerMin + km * B.detour * B.carYenPerKm + B.carParkingYen;
        const walk = walkMin(km) * B.walkWeight * B.yenPerMin;
        const share = 1 / (1 + Math.exp((train - car) / B.logitYen) + Math.exp((train - walk) / B.logitYen));
        const n = demand.trips(o.c, q.c) * share;
        flow[bo * M + bq] += n; if (time[bq * M + bo] < Infinity) flow[bq * M + bo] += n; // 行きと帰り
      }
      if (i % 8 === 7) yield 0.6 + 0.2 * i / served.length;
    }

    // --- 経路へ積む
    for (let o = 0; o < M; o++) { const p = prev[o]; for (let q = 0; q < M; q++) { const n = flow[o * M + q]; if (n > 0.5) for (let v = U[q], e; (e = p[v]) >= 0; v = from[e]) if (ride[e] >= 0) { const r = rideOf[ride[e]]; r.r.load[r.dir][r.seg] += n; } } if (o % 16 === 15) yield; }
    const H = RA.hourShare(), peak = Math.max(...H);
    for (const id in res.lines) {
      const r = res.lines[id];
      r.crowd = r.load.map((x) => x.map((v) => v * peak / r.capacity)); // ラッシュ時の乗車率
      r.maxCrowd = r.crowd.reduce((a, x) => x.reduce((m, v) => Math.max(m, v), a), 0);
    }
    const nth = new Map(lines.map((l, i) => [l.id, i])), L = lines.map((l) => res.lines[l.id]), lineOf = new Int32Array(rideOf.length), mins = new Float64Array(rideOf.length), crowd = new Float64Array(rideOf.length); rideOf.forEach((r, i) => { lineOf[i] = nth.get(r.l.id); mins[i] = r.r.tt.at[r.seg + 1] - r.r.tt.at[r.seg]; crowd[i] = r.r.crowd[r.dir][r.seg]; });
    const used = new Float64Array(lines.length), seen = [];
    for (let o = 0; o < M; o++) {
      const p = prev[o]; for (let q = 0; q < M; q++) {
        const n = flow[o * M + q]; if (!(n > 0.5)) continue; let worst = 1, total = 0; seen.length = 0;
        for (let v = U[q], e; (e = p[v]) >= 0; v = from[e]) { const r = ride[e]; if (r < 0) continue; const x = lineOf[r], m = mins[r]; if (crowd[r] > worst) worst = crowd[r]; if (!seen.includes(x)) { seen.push(x); used[x] = 0; } used[x] += m; total += m; }
        let ok = 0; for (const h of H) ok += Math.min(h, peak / worst); const carried = n * ok; // 混む時間帯だけ積み残す
        const rev = carried * fareOf(o, q) / 1e8;
        res.riders += carried; res.leftBehind += n - carried; res.revenue += rev;
        res.stations[stations[U[o]].id] += carried;
        for (const x of seen) { L[x].riders += carried; L[x].revenue += rev * used[x] / total; }
      }
      if (o % 16 === 15) yield 0.85 + 0.15 * o / M;
    }
    for (const l of lines) { // グリーン料金
      const x = res.lines[l.id]; let trips = 0; for (let h = 0; h < 24; h++) { const w = RA.headwayNow(l, h * 60 + 1); if (w) trips += 120 / w; }
      const q = RA.greenIncome(l, x.riders, trips); x.green = Math.round(q.riders); x.revenue += q.revenue; res.revenue += q.revenue;
    }
    RA.applyUpkeep(game, res);
    return res;
  }
  RA.assign = function (game, demand) { const it = steps(game, demand); let q; do q = it.next(); while (!q.done); return q.value; };
  // 画面を止めずに計算する。stop() が真になったら、途中でやめて null を返す
  RA.assignSlowly = async function (game, demand, stop = () => false, onProgress = () => {}) {
    const it = steps(game, demand); let top = 0; for (;;) { const t = performance.now(); let q; do { q = it.next(); if (!q.done && q.value > top) top = q.value; } while (!q.done && performance.now() - t < 20); if (stop()) return null; onProgress(top); if (q.done) return q.value; await new Promise((ok) => setTimeout(ok)); }
  };
  RA.hourShare = () => { const h = RA.balance.hourly, t = h.reduce((a, b) => a + b, 0); return h.map((x) => x / t); };
})(window.RA = window.RA || {});
