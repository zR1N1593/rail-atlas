// 旅客配分: 開業済みの路線網に対して、利用者数・区間の混雑・運賃収入(1日分)を求める。
// 流れ: 駅間の最短経路 → 車/徒歩との選択 → 経路に人数を積む → 定員を超えた分は積み残し
(function (RA) {
  RA.assign = function (game, demand) {
    const B = RA.behaviour;
    const lines = game.lines.filter((l) => l.builtStops.length > 1);
    const res = { riders: 0, revenue: 0, leftBehind: 0, lines: {}, stations: {}, upkeep: 0, profit: 0 };
    const stations = game.stations.filter((s) => !s.node && lines.some((l) => l.builtStops.includes(s.id)));
    const S = stations.length, indexOf = new Map(stations.map((s, i) => [s.id, i]));
    stations.forEach((s) => { res.stations[s.id] = 0; });

    // --- グラフ: 0..S-1 は駅、以降は「路線の何番目の停車駅に乗車中」
    const adj = stations.map(() => []);
    const add = (a, b, min, ride) => adj[a].push({ to: b, min, ride });
    for (const l of lines) {
      const tt = RA.timetable(game, l, l.builtStops), base = adj.length, n = l.builtStops.length;
      const r = res.lines[l.id] = { riders: 0, revenue: 0, tt, km: game.lineKm(l, true), load: [new Array(n - 1).fill(0), new Array(n - 1).fill(0)] };
      r.capacity = 60 / RA.peakHeadway(l) * RA.trainCapacity(l); // 人/時/方向
      for (let i = 0; i < n; i++) adj.push([]);
      l.builtStops.forEach((id, i) => {
        const st = indexOf.get(id), skip = i && i < n - 1 && (l.pass || []).includes(id); // 通過駅では乗り降りできない
        const only = l.only && l.only[id]; // 乗車だけ・降車だけの駅
        if (!skip && only !== 'off') add(st, base + i, Math.min(20, RA.meanHeadway(l) / 2) + B.transferMin / 2);
        if (!skip && only !== 'on') add(base + i, st, B.transferMin / 2);
        if (i < n - 1) {
          const m = Math.max(0.1, tt.at[i + 1] - tt.at[i]);
          add(base + i, base + i + 1, m, { l, seg: i, dir: 0 });
          if (!tt.single) add(base + i + 1, base + i, m, { l, seg: i, dir: 1 });
        }
      });
      if (tt.loop) { add(base, base + n - 1, 0); add(base + n - 1, base, 0); }
    }
    // 近くにある別の駅へは、歩いて乗り換えられる
    for (let i = 0; i < S; i++) for (let j = 0; j < i; j++) { const km = RA.dist(stations[i], stations[j]); if (km > 0.6) continue; if (RA.joined(game, stations[i].id, stations[j].id, true)) { const m = Math.max(0.5, km * B.detour / B.walkKmh * 60 - 1); add(i, j, m); add(j, i, m); } else if (km < 0.3) { /* 通路や駅舎でつながる駅は、乗り換えが楽 */ const m = km * B.detour / B.walkKmh * 60 + 1; add(i, j, m); add(j, i, m); } }
    const time = [], prev = [];
    for (let s = 0; s < S; s++) {
      const d = new Array(adj.length).fill(Infinity), p = new Array(adj.length).fill(null), heap = new RA.Heap();
      d[s] = 0; heap.push(0, s);
      while (heap.size) {
        const [k, u] = heap.pop();
        if (k > d[u]) continue;
        for (const e of adj[u]) if (k + e.min < d[e.to]) { d[e.to] = k + e.min; p[e.to] = { from: u, ride: e.ride }; heap.push(d[e.to], e.to); }
      }
      time.push(d); prev.push(p);
    }

    // --- 駅勢圏のマス
    const walkMin = (km) => km * B.detour / B.walkKmh * 60;
    const served = [];
    for (const c of demand.cells) {
      const near = stations.map((s, i) => ({ i, km: RA.dist(c, s) })).filter((x) => x.km <= B.accessKm).sort((a, b) => a.km - b.km).slice(0, 3);
      if (near.length) served.push({ c, near });
    }
    // --- 手段選択
    const flow = Array.from({ length: S }, () => new Float64Array(S));
    for (const o of served) for (const q of served) {
      if (o === q) continue;
      let best = Infinity, bo = 0, bq = 0;
      for (const a of o.near) for (const b of q.near) {
        if (a.i === b.i) continue;
        const m = time[a.i][b.i] + (walkMin(a.km) + walkMin(b.km)) * B.walkWeight;
        if (m < best) { best = m; bo = a.i; bq = b.i; }
      }
      if (best === Infinity) continue;
      const km = RA.dist(o.c, q.c);
      const train = best * B.yenPerMin + game.farePer(RA.dist(stations[bo], stations[bq]));
      const car = (km * B.detour / B.carKmh * 60 + B.carFixedMin) * B.yenPerMin + km * B.detour * B.carYenPerKm + B.carParkingYen;
      const walk = walkMin(km) * B.walkWeight * B.yenPerMin;
      const share = 1 / (1 + Math.exp((train - car) / B.logitYen) + Math.exp((train - walk) / B.logitYen));
      const n = demand.trips(o.c, q.c) * share;
      flow[bo][bq] += n; if (time[bq][bo] < Infinity) flow[bq][bo] += n; // 行きと帰り
    }

    // --- 経路へ積む
    const eachRide = (o, q, fn) => { for (let u = q, p; (p = prev[o][u]); u = p.from) if (p.ride) fn(p.ride); };
    const pairs = [];
    for (let o = 0; o < S; o++) for (let q = 0; q < S; q++) if (flow[o][q] > 0.5) pairs.push([o, q, flow[o][q]]);
    for (const [o, q, n] of pairs) eachRide(o, q, (r) => { res.lines[r.l.id].load[r.dir][r.seg] += n; });
    const H = RA.hourShare(), peak = Math.max(...H);
    for (const id in res.lines) {
      const r = res.lines[id];
      r.crowd = r.load.map((d) => d.map((x) => x * peak / r.capacity)); // ラッシュ時の乗車率
      r.maxCrowd = Math.max(...r.crowd[0], ...r.crowd[1]);
    }
    for (const [o, q, n] of pairs) {
      let worst = 1; const used = new Map(); let total = 0;
      eachRide(o, q, (r) => {
        const x = res.lines[r.l.id];
        worst = Math.max(worst, x.crowd[r.dir][r.seg]);
        const m = x.tt.at[r.seg + 1] - x.tt.at[r.seg];
        used.set(r.l.id, (used.get(r.l.id) || 0) + m); total += m;
      });
      const carried = n * H.reduce((a, h) => a + Math.min(h, peak / worst), 0); // 混む時間帯だけ積み残す
      const rev = carried * game.farePer(RA.dist(stations[o], stations[q])) / 1e8;
      res.riders += carried; res.leftBehind += n - carried; res.revenue += rev;
      res.stations[stations[o].id] += carried;
      for (const [id, m] of used) { res.lines[id].riders += carried; res.lines[id].revenue += rev * m / total; }
    }
    for (const l of lines) { // グリーン料金
      const x = res.lines[l.id]; let trips = 0; for (let h = 0; h < 24; h++) { const w = RA.headwayNow(l, h * 60 + 1); if (w) trips += 120 / w; }
      const q = RA.greenIncome(l, x.riders, trips); x.green = Math.round(q.riders); x.revenue += q.revenue; res.revenue += q.revenue;
    }
    RA.applyUpkeep(game, res);
    return res;
  };
  RA.hourShare = () => { const h = RA.balance.hourly, t = h.reduce((a, b) => a + b, 0); return h.map((x) => x / t); };
})(window.RA = window.RA || {});
