// 線形: 駅と経由点の列 → 滑らかな線路。地図の表示と3D運転の両方がこれを使う。
// 座標は最初の駅を原点とした m(x=東, z=南)。駅の前後は直線、折れ点には円曲線を入れる。
(function (RA) {
  RA.projection = (lon0, lat0) => {
    const kx = 111320 * Math.cos(lat0 * Math.PI / 180), kz = 110570;
    return { toXZ: (lon, lat) => ({ x: (lon - lon0) * kx, z: -(lat - lat0) * kz }), toLonLat: (p) => [lon0 + p.x / kx, lat0 - p.z / kz] };
  };
  const sub = (a, b) => ({ x: a.x - b.x, z: a.z - b.z });
  const len = (a) => Math.hypot(a.x, a.z);
  const unit = (a) => { const l = len(a) || 1; return { x: a.x / l, z: a.z / l }; };
  const move = (p, d, k) => ({ x: p.x + d.x * k, z: p.z + d.z * k });

  // halfPlatform: ホーム半分の長さ。extend: 両端の駅の先に延ばす長さ
  RA.alignment = function (game, stops, mode, halfPlatform, extend = 0, extendEnd = extend, useProj = null) {
    const spec = RA.vehicles[mode], first = game.station(stops[0]), proj = useProj || RA.projection(first.lon, first.lat);
    const at = (id) => { const s = game.station(id); return proj.toXZ(s.lon, s.lat); };
    // 駅と経由点を1列に。rads があるのは、曲線の半径まで分かっている(読み込んだ)区間
    const nodes = [{ p: at(stops[0]), stop: true }], rads = stops.slice(1).map((id, i) => game.edgeRad(stops[i], id, mode));
    for (let i = 1; i < stops.length; i++) {
      game.edgeVia(stops[i - 1], stops[i], mode).forEach((v, k) => nodes.push({ p: proj.toXZ(v[0], v[1]), r: rads[i - 1] ? rads[i - 1][k] : undefined }));
      nodes.push({ p: at(stops[i]), stop: true, on: !!rads[i - 1] && (i === stops.length - 1 || !!rads[i]) }); // on: 線路のほうが駅を通っているので、駅で形を変えない
    }
    nodes[0].on = !!rads[0]; let sn = 0; for (const nd of nodes) if (nd.stop) { const s = game.station(stops[sn++]); if (s.free) nd.on = false; nd.half = s.node ? 5 : halfPlatform; if (s.dir !== undefined) { const w = s.dir * Math.PI / 180; nd.dir = { x: Math.sin(w), z: -Math.cos(w) }; } } // free: 手で動かした駅。dir: 駅の向き(度。北から時計回り)
    for (const end of [0, 1]) { const at = () => (end ? nodes.length - 1 : 0), k = () => (end ? nodes.length - 2 : 1); while (nodes[at()].on && nodes[k()] && !nodes[k()].stop && len(sub(nodes[k()].p, nodes[at()].p)) < 30) nodes.splice(k(), 1); } // 始発・終着駅のすぐそばの折れ点は使わない
    let lastTan = 0; const n = nodes.length, loop = RA.isLoop(stops);
    // 駅を「前後の2点」に置き換えて、駅の中心を直線で通す。room = 曲線に使ってよい長さ
    const ctrl = [];
    nodes.forEach((nd, i) => {
      if (!nd.stop) return ctrl.push({ p: nd.p, r: nd.r });
      if (nd.on) {
        const go = (j, k) => { let q = nodes[j]; while (q && len(sub(q.p, nd.p)) < 5) q = nodes[j += k]; return q ? unit(sub(nd.p, q.p)) : null; }; // となりの点からここへの向き
        if (i === 0) { const d = go(1, 1); if (extend) ctrl.push({ p: move(nd.p, d, extend), end: true }); return ctrl.push({ p: nd.p, stop: true }); }
        if (i === n - 1) { const d = go(n - 2, -1); ctrl.push({ p: nd.p, stop: true }); if (extendEnd) ctrl.push({ p: move(nd.p, d, extendEnd), end: true }); return; }
        return ctrl.push({ p: nd.p, mark: true });
      }
      const prev = i > 0 ? nodes[i - 1].p : loop ? nodes[n - 2].p : null, next = i < n - 1 ? nodes[i + 1].p : loop ? nodes[1].p : null;
      const din = prev && unit(sub(nd.p, prev)), dout = next && unit(sub(next, nd.p));
      let t = din && dout ? { x: din.x + dout.x, z: din.z + dout.z } : din || dout;
      t = len(t) < 0.2 ? dout : unit(t); if (nd.dir) { const c = nd.dir.x * t.x + nd.dir.z * t.z; if (Math.abs(c) > 0.5) t = c > 0 ? nd.dir : { x: -nd.dir.x, z: -nd.dir.z }; } const halfPlatform = nd.half;
      const reach = (q) => Math.min(halfPlatform + 200, 0.3 * len(sub(q, nd.p)));
      const back = i > 0 ? reach(prev) : extend, fwd = i < n - 1 ? reach(next) : extendEnd;
      const room = (h) => Math.max(h - halfPlatform, h * 0.2);
      ctrl.push({ p: move(nd.p, t, -back), after: room(back), end: i === 0 });
      ctrl.push({ p: nd.p, stop: true });
      ctrl.push({ p: move(nd.p, t, fwd), before: room(fwd), end: i === n - 1 });
    });
    // 折れ点を円曲線にする
    const pts = [], stationIndex = [], arcs = [], marks = [], next = (i, k) => { let j = i + k; while (ctrl[j] && ctrl[j].mark) j += k; return ctrl[j]; };
    const push = (p) => { const l = pts[pts.length - 1]; if (!l || len(sub(p, l)) > 0.01) pts.push(p); };
    ctrl.forEach((c, i) => {
      if (c.stop) { push(c.p); stationIndex.push(pts.length - 1); return; }
      if (c.mark) { marks.push({ at: stationIndex.length, p: c.p, i: pts.length - 1 }); stationIndex.push(-1); return; }
      const a = next(i, -1), b = next(i, 1);
      if (!a || !b) return push(c.p);
      if (c.r === 0 && len(sub(c.p, a.p)) - lastTan < 1.5) { lastTan = 0; return; } // 手前の曲線の終わりと同じ所にある点
      const u = unit(sub(c.p, a.p)), v = unit(sub(b.p, c.p));
      const cross = u.x * v.z - u.z * v.x, th = Math.atan2(cross, u.x * v.x + u.z * v.z), abs = Math.abs(th);
      if (abs < 0.002) { lastTan = 0; return push(c.p); }
      const legIn = c.before !== undefined ? c.before : len(sub(c.p, a.p)) * 0.5;
      const legOut = c.after !== undefined ? c.after : len(sub(b.p, c.p)) * 0.5;
      const tan = c.r !== undefined ? Math.min(c.r ? c.r * Math.tan(abs / 2) : 12, Math.max(0.01, len(sub(c.p, a.p)) - lastTan) * (c.r ? 1 : 0.4), len(sub(b.p, c.p)) * (c.r ? 1 : 0.4)) : Math.min(spec.radius * Math.tan(abs / 2), legIn, legOut), R = tan / Math.tan(abs / 2);
      lastTan = tan; const start = move(c.p, u, -tan), sgn = Math.sign(th), ctr = { x: start.x - u.z * R * sgn, z: start.z + u.x * R * sgn };
      const steps = Math.max(2, Math.ceil(abs * R / 8)), i0 = pts.length;
      for (let k = 0; k <= steps; k++) {
        const w = th * k / steps, cs = Math.cos(w), sn = Math.sin(w), dx = start.x - ctr.x, dz = start.z - ctr.z;
        push({ x: ctr.x + dx * cs - dz * sn, z: ctr.z + dx * sn + dz * cs });
      }
      arcs.push({ i0: Math.min(i0, pts.length - 1), i1: pts.length - 1, R });
    });
    // 線路の上にある駅は、できた線の一番近い所に印を打つ
    if (marks.length) {
      const add = marks.map((m, k) => {
        const lo = Math.max(0, (k ? marks[k - 1].i : 0) - 1), hi = Math.min(pts.length - 1, (k < marks.length - 1 ? marks[k + 1].i : pts.length - 1) + 1); let best = null, bd = Infinity;
        for (let i = Math.max(1, lo); i <= hi; i++) { const a = pts[i - 1], b = pts[i], d = sub(b, a), t = RA.clamp(((m.p.x - a.x) * d.x + (m.p.z - a.z) * d.z) / (d.x * d.x + d.z * d.z || 1), 0, 1), q = { x: a.x + d.x * t, z: a.z + d.z * t }, e = len(sub(q, m.p)); if (e < bd - 0.01) { bd = e; best = { i, t, q, at: m.at }; } }
        return best;
      }).sort((a, b) => a.i - b.i || a.t - b.t), moved = (i) => i + add.filter((x) => x.i <= i).length;
      stationIndex.forEach((v, k) => { if (v >= 0) stationIndex[k] = moved(v); }); arcs.forEach((a) => { a.i0 = moved(a.i0); a.i1 = moved(a.i1); });
      add.forEach((x, k) => { pts.splice(x.i + k, 0, x.q); stationIndex[x.at] = x.i + k; });
    }
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + len(sub(pts[i], pts[i - 1])));
    return {
      proj, pts, cum, length: cum[cum.length - 1], stationIndex, stationS: stationIndex.map((i) => cum[i]),
      curves: arcs.map((a) => ({ from: cum[a.i0], to: cum[a.i1], radius: a.R })),
    };
  };
})(window.RA = window.RA || {});
