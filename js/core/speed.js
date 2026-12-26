// 区間ごとの最高速度と、それで走ったときの所要時間。
// 区間(駅間の線路)の最高速度 = 決めた値 edges[].vmax、なければ線形から自動。曲線の制限はどちらの場合もそのまま効く
(function (RA) {
  const CELL = 20, BRAKE = 0.55, SLACK = 1.06, LOSS = 25, UNDER = 4.5; // 計算の刻み(m)、ふだんのブレーキの割合、余裕時分、1駅ごとのロス(発車、停車直前の徐行、5秒単位の切り上げ。秒)、制限より控えて走る分(km/h)
  // 曲線の並び → 制限のある範囲 [{from, to, kmh}]。近い曲線どうしはまとめる
  RA.curveZones = function (curves, spec) {
    const zones = [];
    for (const c of curves) {
      const kmh = Math.max(20, Math.floor(spec.curveK * Math.sqrt(c.radius) / 5) * 5); if (kmh >= spec.maxKmh) continue;
      const last = zones[zones.length - 1];
      if (last && c.from - last.to < 200) { last.to = Math.max(last.to, c.to); last.kmh = Math.min(last.kmh, kmh); } else zones.push({ from: c.from, to: c.to, kmh });
    }
    return zones;
  };
  const zoneAt = (zones, s, max) => { let v = max; for (const z of zones) if (s >= z.from && s < z.to) v = Math.min(v, z.kmh); return v; };
  // 細かく区切った範囲(制限 km/h の列)を、速さ v0 で入り v1 で出るときの、区切りごとの秒数
  const run = function (lim, ds, spec, v0, v1, { tail = 0, under = 0 } = {}) {
    const n = lim.length, eff = lim.map((v, k) => { let m = v; const q = Math.ceil(tail / ds[k]); for (let j = Math.max(0, k - q); j < k; j++) m = Math.min(m, lim[j]); return Math.max(10, m - under) / 3.6; }), V = new Array(n + 1);
    V[0] = v0; for (let k = 1; k <= n; k++) V[k] = Math.min(eff[k - 1], k < n ? eff[k] : Infinity); V[n] = Math.min(V[n], v1); V[0] = Math.min(V[0], eff[0]);
    for (let k = n - 1; k >= 0; k--) V[k] = Math.min(V[k], Math.sqrt(V[k + 1] ** 2 + 2 * BRAKE * spec.serviceBrake * ds[k]));
    for (let k = 0; k < n; k++) { const v = V[k], u = v * 3.6, a = Math.max(0.03, spec.startAccel * Math.min(1, spec.baseKmh / Math.max(u, 1)) * Math.min(1, spec.weakFieldKmh / Math.max(u, 1)) - spec.davis[0] - spec.davis[1] * v - spec.davis[2] * v * v); V[k + 1] = Math.min(V[k + 1], Math.sqrt(v * v + 2 * a * ds[k])); }
    return ds.map((d, k) => 2 * d / Math.max(0.5, V[k] + V[k + 1]));
  };
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  // 線形に見合う最高速度: それより上げても、曲線のせいで1%も速くならない所まで下げる(5km/hきざみ)
  const suit = function (cells, ds, spec) {
    const max = spec.maxKmh, time = (v) => sum(run(cells.map((c) => Math.min(c, v)), ds, spec, v / 3.6, v / 3.6)), best = time(max); let v = max;
    while (v > 25 && time(v - 5) <= best * 1.01) v -= 5; return v;
  };
  // 線形 al の駅間ごとに {from, to, auto, set, kmh, curve(一番きつい曲線の制限。なければ null), cells, ds}
  RA.sectionSpeeds = function (al, zones, spec, edges) {
    return edges.map(({ edge, along, cap }, i) => { // cap: 走る線路だけの制限(rails.js)
      const from = al.stationS[i], to = al.stationS[i + 1], n = Math.max(2, Math.ceil((to - from) / CELL)), d = Math.max(0.5, (to - from) / n), cells = Array.from({ length: n }, (_, k) => zoneAt(zones, from + (k + 0.5) * d, spec.maxKmh)), ds = new Array(n).fill(d), low = Math.min(...cells);
      const auto = low >= spec.maxKmh ? spec.maxKmh : suit(along ? cells : [...cells].reverse(), ds, spec), low1 = Math.min((edge && edge.vmax) || Infinity, cap || Infinity), set = low1 < Infinity ? RA.clamp(low1, 25, spec.maxKmh) : null, kmh = set || auto; // 向きによらず同じ値になるよう、駅IDの小さい側から計算する
      return { from, to, auto, set, kmh, curve: low < spec.maxKmh ? low : null, ds };
    });
  };
  // 運転用の制限の列 [{s, kmh}]。区間の変わり目では、駅のホームの中は高い方に合わせる
  RA.speedLimits = function (zones, sections, spec, half, end) {
    const list = sections.map((q, i) => { const a = sections[i - 1], b = sections[i + 1]; return { from: !a ? 0 : q.from + (q.kmh < a.kmh ? half : -half), to: !b ? Infinity : q.to + (q.kmh < b.kmh ? -half : half), kmh: q.kmh }; });
    const cuts = [...new Set([0, ...list.flatMap((q) => [q.from, q.to]), ...zones.flatMap((z) => [z.from, z.to])])].filter((s) => s >= 0 && s < end).sort((a, b) => a - b), out = [];
    for (const s of cuts) { const q = list.find((x) => s >= x.from && s < x.to), kmh = Math.min(q ? q.kmh : spec.maxKmh, zoneAt(zones, s, spec.maxKmh)); if (!out.length || out[out.length - 1].kmh !== kmh) out.push({ s, kmh }); }
    return out;
  };
  // 路線の区間の速度と所要時間(分)。at[i] = 始発駅を出てから i 番目の駅に着く(通過する)までの、停車時間を除いた時間
  const memo = new WeakMap();
  RA.lineSpeeds = function (game, line, stops = line.stops) {
    const spec = RA.specOf(line), E = stops.slice(1).map((id, i) => ({ edge: game.edges[RA.edgeKey(stops[i], id, line.mode)], along: stops[i] < id, cap: RA.railVmax ? RA.railVmax(game, line, stops[i], id) : undefined })), pass = new Set(line.pass || []);
    const key = [line.mode, line.cars, spec.startAccel, spec.serviceBrake, spec.maxKmh, stops.map((id) => { const s = game.station(id); return s.lon + ',' + s.lat + (pass.has(id) ? 'p' : ''); }).join(';'), E.map(({ edge: e, along, cap }) => (e ? [e.vmax || '', cap || '', along ? 1 : 0, (e.via || []).join(), (e.rad || []).join()].join('/') : '')).join(';')].join('|');
    let all = memo.get(game); if (!all) memo.set(game, all = new Map()); if (all.has(key)) return all.get(key); if (all.size > 6000) all.clear();
    const len = line.cars * spec.carLength, al = RA.alignment(game, stops, line.mode, len / 2 + 10), zones = RA.curveZones(al.curves, spec), sections = RA.sectionSpeeds(al, zones, spec, E), at = [0];
    // 終着駅の手前は、信号(減速・注意)でも速度が落ちる。信号の間隔は route.js の _signals と同じ
    let before = sections.length - 1; while (before > 0 && pass.has(stops[before])) before--; const S = al.stationS, home = S[S.length - 1] - len / 2 - 160, start = S[before] + len / 2 + 15, gap = home - start, step = gap > 200 ? gap / Math.max(1, Math.round(gap / spec.block)) : Infinity;
    const limit = (q, s) => Math.min(q.kmh, zoneAt(zones, s, spec.maxKmh), gap > 200 && s > home ? spec.signalKmh[1] : Infinity, s > home - step && s <= home && s > start ? spec.signalKmh[2] : Infinity);
    for (const q of sections) q.cells = q.ds.map((d, k) => limit(q, q.from + len / 2 + (k + 0.5) * d)); // 先頭の位置で読む
    for (let i = 0; i < sections.length;) { // 停車駅から次の停車駅までを、ひと続きで走る
      let j = i + 1; while (j < sections.length && pass.has(stops[j])) j++; const leg = sections.slice(i, j), t = run(leg.flatMap((q) => q.cells), leg.flatMap((q) => q.ds), spec, 0, 0, { tail: len, under: UNDER }); let k = 0;
      leg.forEach((q, m) => { let s = 0; for (let c = 0; c < q.cells.length; c++) s += t[k++]; at.push(at[i + m] + (s * SLACK + (m === leg.length - 1 ? LOSS : 0)) / 60); }); i = j;
    }
    const out = { sections, at }; all.set(key, out); return out;
  };
})(window.RA = window.RA || {});
