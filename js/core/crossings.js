// 線路どうしの交差。地図上で交わる所を探し、高さの差から平面交差か立体交差かを決める。
(function (RA) {
  const NUM = { ground: 0, elevated: 1, tunnel: -1 };
  // 線路の途中 t(0〜1、駅IDの小さい側から)の高さの段
  RA.edgeLevel = (e, t) => { const p = e.lv; if (!p || p.length < 2) return p && p.length ? p[0][1] : NUM[e.level]; let i = 1; while (i < p.length - 1 && p[i][0] < t) i++; const a = p[i - 1], b = p[i]; return a[1] + (b[1] - a[1]) * RA.clamp((t - a[0]) / (b[0] - a[0] || 1), 0, 1); };
  const shape = (g, key) => { // 点の列と、端からの割合
    const k = RA.parseEdge(key), A = g.station(k.a), B = g.station(k.b), c = Math.cos(g.stations[0].lat * Math.PI / 180), p = [[A.lon, A.lat], ...(g.edges[key].via || []), [B.lon, B.lat]].map(([x, y]) => [x * c * 111.32, y * 110.57]), cum = [0];
    for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    return { key, k, p, cum, len: cum[cum.length - 1] || 1, box: [Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[1]))] };
  };
  // 路線 l の線路と、ほかの線路の交差 → [{ key, t, otherKey, ot, diff, flat, names }]
  RA.crossings = function (g, l) {
    const mine = [...new Set(g.edgeKeys(l.stops, l.mode))], all = Object.keys(g.edges).map((k) => shape(g, k)), by = new Map(all.map((s) => [s.key, s])), out = [];
    const owner = (key) => { const q = g.lines.find((x) => g.edgeKeys(x.stops, x.mode).includes(key)); return q ? q.name : ''; };
    for (const key of mine) for (const o of all) {
      const m = by.get(key); if (o.key === key || (mine.includes(o.key) && o.key < key)) continue;
      if ([o.k.a, o.k.b].some((x) => x === m.k.a || x === m.k.b)) continue; // 駅でつながる線路どうしは交差とみなさない
      if (m.box[1] < o.box[0] || o.box[1] < m.box[0] || m.box[3] < o.box[2] || o.box[3] < m.box[2]) continue;
      for (let i = 1; i < m.p.length; i++) for (let j = 1; j < o.p.length; j++) {
        const [a, b] = [m.p[i - 1], m.p[i]], [c, d] = [o.p[j - 1], o.p[j]], r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], z = r[0] * s[1] - r[1] * s[0]; if (Math.abs(z) < 1e-9) continue;
        const u = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / z, v = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / z; if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        const ang = Math.abs(z) / (Math.hypot(...r) * Math.hypot(...s)); if (ang < 0.12) continue; // ほぼ平行に重なる線路は除く
        const t = (m.cum[i - 1] + u * (m.cum[i] - m.cum[i - 1])) / m.len, ot = (o.cum[j - 1] + v * (o.cum[j] - o.cum[j - 1])) / o.len, diff = RA.edgeLevel(g.edges[key], t) - RA.edgeLevel(g.edges[o.key], ot);
        out.push({ key, t, otherKey: o.key, ot, diff, flat: Math.abs(diff) < 0.85, name: owner(o.key), near: g.station(t < 0.5 ? m.k.a : m.k.b).name });
      }
    }
    return out;
  };
  // 交差の前後だけ高さを変える。勾配の上限を守れる長さで上り下りする
  RA.bumpLevel = function (g, key, t, level) {
    const e = g.edges[key], { a, b, mode } = RA.parseEdge(key), len = g.edgeKm(a, b, mode) * 1000, flat = 45, was = (e.fly || []).filter((q) => Math.abs(q[0] - t) * len < flat), // ここに前に作った立体交差は、いったん取り除いて考える
      old = ((p) => (p.length > 1 ? p : [[0, NUM[e.level]], [1, NUM[e.level]]]))((e.lv || []).filter(([x, v]) => !was.some((q) => v === q[1] && Math.abs(x - q[0]) * len < flat + 5))),
      base = RA.edgeLevel({ lv: old }, t), rise = Math.abs(level - base) * (level < 0 || base < 0 ? 12 : 8), ramp = rise / (RA.vehicles[mode].maxGrade * 0.85 / 1000);
    const T = [t - (flat + ramp) / len, t - flat / len, t + flat / len, t + (flat + ramp) / len]; if (T[0] < 0 || T[3] > 1) return '駅に近すぎて、勾配の上限(' + RA.vehicles[mode].maxGrade + '‰)では上り下りできません(片側 約' + Math.round(flat + ramp) + 'm 必要)';
    const keep = old.filter(([x]) => x < T[0] || x > T[3]), at = (x) => RA.edgeLevel({ lv: old }, x);
    e.lv = [...keep.filter(([x]) => x < T[0]), [T[0], at(T[0])], [T[1], level], [T[2], level], [T[3], at(T[3])], ...keep.filter(([x]) => x > T[3])].map(([x, v]) => [Math.round(x * 1e4) / 1e4, Math.round(v * 100) / 100]);
    e.fly = [...(e.fly || []).filter((q) => Math.abs(q[0] - t) > flat / len), [Math.round(t * 1e4) / 1e4, level]]; // この地点の高さは、ならさずに必ず守る
    return null;
  };
  // 相手の線路の段から、上・下を通るのに必要な段(レール面で約9m以上の差)
  RA.clearLevel = (base, over) => (over ? (base < 0.5 && base > -0.5 ? 1.15 : base + 1.35) : base >= 1.5 ? base - 1.35 : base >= 0.5 ? -0.12 : base - 1);
})(window.RA = window.RA || {});
