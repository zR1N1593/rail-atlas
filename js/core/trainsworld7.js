// Trainsworld 0.5(TWT7)の線路網を読む。0.4(TWT6)との違い:
//   高さは0.2刻み。線路は軌道(レール)ごとの一覧を持つ。駅は「線路(1から数える)の端から何mの所か」で表され、点とは別の一覧になった。
//   路線は往路・復路の停車順を別に持つ。運転間隔・系統・記号などは、後ろの目印(LAU1 など)つきの区画にある。
(function (RA) {
  RA.parseTWT7 = function (r, lonLat) {
    const version = r.version = [r.u(), r.u(), r.u()], nodes = [], edges = [], stations = new Map(), order = [], lines = [];
    let x = 0, y = 0;
    r.list('点の一覧', () => { x += r.s(); y += r.s(); const level = r.s() / 5; r.u(); nodes.push({ ...lonLat(x, y), x, y, level }); });
    let id = 0;
    r.list('駅の一覧', () => { id += r.u(); r.u(); r.u(); const s = { id, name: r.str() }; stations.set(id, s); order.push(s); });
    let k = 0;
    r.list('ホームの一覧', () => { k += r.u(); const side = r.u(), s = order[k]; if (!s) throw new Error('ホームの駅が見つかりません'); if (side > 3) r.odd('ホームの種類 ' + side); if (side < 2) { r.u(); return; } /* 線路に付いていないホーム。続く数は1つだけ */ const edge = r.u() - 1, track = r.u(), at = r.u() / 1000, len = r.u(); if (!s.platforms) { s.edge = edge; s.at = at; s.length = len; s.platforms = []; } s.platforms.push({ side, edge, track, at, len }); });
    r.u(); let a = 0;
    r.list('線路の一覧', () => {
      a += r.s(); const b = a + r.s(), flags = r.u(), tracks = r.count(64), pts = [], dirs = [];
      if (!nodes[a] || !nodes[b]) throw new Error('線路のつながりを読めません');
      if (flags & ~2023) r.odd('線路のフラグ ' + flags); // 今までの保存データで見たことのない値は、記録に残す
      for (let t = 0; t < tracks; t++) { const o = r.u(), g = flags & 256 ? r.u() : 0; /* 256 のない線路は、軌道の2つ目の数が省かれる */ if (o & ~243 || g & ~896) r.odd('軌道の値 ' + o + ':' + g); dirs.push(o & 3); /* 1=a→b、2=b→a、3=両方向 */ if (g & 256) r.u(); if (g & 512) r.u(); if (o & 16) { r.s(); r.s(); } }
      let px = nodes[a].x, py = nodes[a].y;
      for (let m = r.count(); m > 0; m--) { px += r.s(); py += r.s(); const radius = r.u() / 1000; pts.push({ ...lonLat(px, py), x: px, y: py, radius, level: r.s() / 5 }); }
      edges.push({ a, b, tracks, dirs, tram: !!(flags & 512) && !(flags & 1024), link: tracks === 1 && !pts.length, flags, pts });
    });
    r.list('軌道のつなぎ目', () => { r.u(); for (let m = r.count(1000); m > 0; m--) { r.u(); r.u(); } }); // 軌道どうしのつなぎ目(使わない)
    const list = () => { const o = []; let v = 0; for (let m = r.count(); m > 0; m--) o.push(v += r.s()); return o; }, 
      // 通る線路の列。1つ目は 前の線路×2 との差で「線路×2+向き」、2つ目は「駅で区切った何番目の区間か×17 + 軌道+1」
      route = () => { const o = []; let e = 0; for (let m = r.count(); m > 0; m--) { const v = 2 * e + r.s(), k = r.u(); e = v >> 1; o.push({ e, rev: v & 1, piece: Math.floor(k / 17), t: k % 17 - 1 }); } return o; };
    r.list('路線の一覧', () => {
      const l = { name: r.str(), color: '#' + r.u().toString(16).padStart(6, '0').slice(-6), info: [] }; for (let m = 0; m < 10; m++) l.info.push(r.u());
      l.stops = list(); l.stops.forEach(() => r.u()); l.path = route(); if (r.u()) { l.back = list(); l.backPath = route(); }
      if (l.stops.some((s) => !stations.has(s))) throw new Error('路線「' + l.name + '」を読めません');
      lines.push(l);
    }, 5000);
    if (r.p < r.b.length && r.tag() !== 'LUI1') throw new Error('路線の一覧を正しく読めませんでした');
    const more = extras(r, lines); for (const [id, list] of more.faces) { const s = stations.get(id); if (s) s.faces = list; } return { version, nodes, edges, stations, lines, ...more };
  };

  // 目印つきの区画。長さの記録がないので、目印を探してから、その中身だけを読む。読めない区画は飛ばして unread に残す
  function extras(r, lines) {
    const start = r.p, all = r.b, at = {}, out = { groups: [], order: null, unread: [], faces: [] };
    for (let i = start; i + 4 <= all.length; i++) if (all[i] === 76 && all[i + 3] >= 48 && all[i + 3] <= 57 && all[i + 1] >= 65 && all[i + 1] <= 90 && all[i + 2] >= 65 && all[i + 2] <= 90) { const t = String.fromCharCode(...all.subarray(i, i + 4)); if (at[t] === undefined) at[t] = i + 4; }
    const read = (tag, fn) => { if (at[tag] === undefined) return; r.p = at[tag]; try { fn(); } catch (e) { out.unread.push(tag); } };
    const n = lines.length, ok = (c) => { if (!c) throw new Error(); };
    read('LUI1', () => { r.u(); ok(r.u() === n); const s = lines.map(() => r.str()); lines.forEach((l, i) => { l.symbol = s[i]; }); });
    lines.forEach((l) => { l.trains = [l.info[4], 0, 0, l.info[5], l.info[6]]; l.headway = [0, 0, 0, 0, 0]; l.cars = l.info[9] || 10; });
    read('LAU1', () => { for (let c = r.u(); c > 0; c--) { const l = lines[r.u()]; ok(l); const [a, b, d] = [r.u(), r.u(), r.u()]; l.headway[0] = a / 60; l.headway[3] = b / 60; l.headway[4] = d / 60; } });
    read('LPD1', () => { r.u(); r.u(); for (let c = r.u(); c > 0; c--) { const l = lines[r.u()]; ok(l); [l.trains[1], l.trains[2]] = [r.u(), r.u()]; l.headway[1] = r.u() / 60; l.headway[2] = r.u() / 60; const w = [r.u(), r.u(), r.u(), r.u()]; if (w.some(Boolean)) l.offDay = w; } });
    read('LWE1', () => { for (let c = r.u(); c > 0; c--) { const l = lines[r.u()]; ok(l); r.u(); r.u(); const t = [r.u(), r.u(), r.u()], h = [r.u(), r.u(), r.u()], w = l.offDay || [0, 0, 0, 0]; l.weekend = { trains: [t[0], w[0], w[1], t[1], t[2]], headway: [h[0], w[2], w[3], h[1], h[2]].map((v) => v / 60) }; } });
    read('LGR1', () => { const m = []; for (let c = r.u(); c > 0; c--) m.push([r.u(), r.u()]); const names = new Map(); for (let c = r.u(); c > 0; c--) names.set(r.u(), r.str()); for (const [i, g] of m) { ok(lines[i]); lines[i].group = g; if (!out.groups.some((q) => q.id === g)) out.groups.push({ id: g, name: names.get(g) || lines[i].name }); } });
    read('LOR1', () => { const o = []; for (let c = r.u(); c > 0; c--) o.push(r.u()); ok(o.length <= n && new Set(o).size === o.length && o.every((i) => lines[i])); lines.forEach((l, i) => { if (!o.includes(i)) o.push(i); }); out.order = o; });
    // 駅ごとの、線路 [何本目か, ホームのある側(1=左, 2=右)]
    read('LFC1', () => { const o = []; for (let c = r.u(); c > 0; c--) { const id = r.u(), list = []; for (let m = r.u(); m > 0; m--) { const t = r.u(), side = r.u(); ok(t < 64 && (side === 1 || side === 2)); list.push([t, side]); } o.push([id, list]); } out.faces = o; });
    r.p = all.length; out.sections = Object.keys(at);
    return out;
  }

  // 線路の形(曲線を含む点の列)と、端からの実距離
  RA.twShape = function (tw, corner, G) {
    return tw.edges.map((e) => {
      const g = G(tw.nodes[e.a].y), p = [tw.nodes[e.a], ...corner([tw.nodes[e.a], ...e.pts, tw.nodes[e.b]], g), tw.nodes[e.b]], cum = [0];
      for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y) * g / 1000);
      // 曲線の頂点と半径(m)、その曲線の中ほどの位置。同じ形を組み立て直すのに使う
      const q = [tw.nodes[e.a], ...e.pts, tw.nodes[e.b]], ctl = []; let k = 1;
      for (let i = 1; i < q.length - 1; i++) {
        const a = q[i - 1], c = q[i], b = q[i + 1], la = Math.hypot(c.x - a.x, c.y - a.y) || 1, lb = Math.hypot(b.x - c.x, b.y - c.y) || 1, th = Math.acos(RA.clamp(((c.x - a.x) * (b.x - c.x) + (c.y - a.y) * (b.y - c.y)) / la / lb, -1, 1));
        if (th < 0.01) { ctl.push({ x: c.x, y: c.y, r: 0, s: cum[k] }); k++; continue; }
        const room = Math.min(i > 1 ? la / 2 : la, i < q.length - 2 ? lb / 2 : lb) * g / 1000, t = c.radius ? Math.min(room, c.radius * Math.tan(th / 2)) : room; ctl.push({ x: c.x, y: c.y, r: t / Math.tan(th / 2), s: cum[k + 2] }); k += 5;
      }
      return { p, cum, ctl, len: cum[cum.length - 1] };
    });
  };
  // 駅から駅への道すじを、保存データの記録(線路・向き・軌道)から求める。合わなければ null
  RA.twWalk = function (tw, shapes, ids, path) {
    if (!path || !path.length) return null;
    if (!tw.marks) { tw.marks = tw.edges.map(() => []); for (const s of tw.stations.values()) for (const p of s.platforms || []) { const m = tw.marks[p.edge]; if (m && !m.includes(p.at)) m.push(p.at); } tw.marks.forEach((m) => m.sort((a, b) => a - b)); }
    const cut = (e, k) => (k <= 0 ? 0 : k > tw.marks[e].length ? shapes[e].len : tw.marks[e][k - 1]), at = (id, e, x) => (tw.stations.get(id).platforms || []).some((p) => p.edge === e && p.at === x);
    const out = [], stops = []; let k = 0, legs = [];
    for (const q of path) {
      const E = tw.edges[q.e]; if (!E || q.t < 0 || q.t >= E.tracks || q.piece > tw.marks[q.e].length) return null;
      const lo = cut(q.e, q.piece), hi = cut(q.e, q.piece + 1), leg = { e: q.e, d: q.rev ? 0 : 1, from: q.rev ? hi : lo, to: q.rev ? lo : hi, n: E.tracks, lane: q.rev ? E.tracks - 1 - q.t : q.t }; // lane: 進む向きに見て左から何本目か
      if (!k) { if (!at(ids[0], q.e, leg.from)) return null; stops.push(leg); k = 1; }
      const last = legs[legs.length - 1]; if (last && last.e === leg.e && last.d === leg.d && last.lane === leg.lane) last.to = leg.to; else legs.push({ ...leg });
      if (k < ids.length && at(ids[k], q.e, leg.to)) { out.push({ legs, dir: leg.d, length: legs.reduce((s, l) => s + Math.abs(l.to - l.from), 0) }); stops.push(leg); legs = []; k++; }
    }
    return k === ids.length ? { segs: out, stops } : null;
  };
  // 記録が使えないとき: 駅から駅への道すじ。線路の上の最短を選ぶ。急な角度では曲がれず、向きを変えるのは駅だけ
  RA.twPath = function (tw, shapes, A, B, arrive) {
    const dir = (e, end, out) => { const s = shapes[e].p, n = s.length, a = s[end ? n - 1 : 0]; let i = 1; while (i < n - 1 && Math.hypot(s[end ? n - 1 - i : i].x - a.x, s[end ? n - 1 - i : i].y - a.y) < 3000) i++; const b = s[end ? n - 1 - i : i], l = Math.hypot(b.x - a.x, b.y - a.y) || 1, k = out ? 1 : -1; return [k * (b.x - a.x) / l, k * (b.y - a.y) / l]; };
    if (!tw.touch) { tw.touch = tw.nodes.map(() => []); tw.edges.forEach((e, i) => { tw.touch[e.a].push([i, 0]); tw.touch[e.b].push([i, 1]); }); }
    const heap = new RA.Heap(), best = new Map(), prev = new Map(), direct = A.edge === B.edge ? (B.at >= A.at ? 1 : 0) : -1, back = (d) => (arrive !== undefined && d !== arrive ? 3000 : 0);
    const LA = shapes[A.edge].len; let goal = null, goalCost = direct >= 0 ? Math.abs(B.at - A.at) + back(direct) : Infinity;
    for (const d of [1, 0]) { const c = (d ? LA - A.at : A.at) + back(d), k = A.edge * 2 + d; best.set(k, c); prev.set(k, null); heap.push(c, k); } // k = 線路×2 + 向き(1: a→b)
    while (heap.size) {
      const [c, k] = heap.pop(); if (c > best.get(k) || c >= goalCost) continue;
      const e = k >> 1, d = k & 1, node = d ? tw.edges[e].b : tw.edges[e].a, [ux, uy] = dir(e, d, false);
      for (const [f, end] of tw.touch[node]) {
        if (f === e) continue; const [vx, vy] = dir(f, end, true); if (ux * vx + uy * vy < 0.5) continue; // 60度より急には曲がれない
        const q = f * 2 + (end ? 0 : 1);
        if (f === B.edge) { const t = c + (end ? shapes[f].len - B.at : B.at); if (t < goalCost) { goalCost = t; goal = [k, q]; } }
        const n = c + shapes[f].len + (tw.edges[f].link ? 30 : 0); if (n < (best.has(q) ? best.get(q) : Infinity)) { best.set(q, n); prev.set(q, k); heap.push(n, q); }
      }
    }
    if (goalCost === Infinity) return null;
    const legs = goal ? [] : [{ e: A.edge, d: direct, from: A.at, to: B.at }];
    if (goal) { legs.unshift({ e: goal[1] >> 1, d: goal[1] & 1, from: goal[1] & 1 ? 0 : shapes[B.edge].len, to: B.at }); for (let k = goal[0]; k !== null; k = prev.get(k)) { const e = k >> 1, d = k & 1, first = prev.get(k) === null; legs.unshift({ e, d, from: first ? A.at : d ? 0 : shapes[e].len, to: d ? shapes[e].len : 0 }); } }
    return { legs, dir: legs[legs.length - 1].d, length: legs.reduce((s, l) => s + Math.abs(l.to - l.from), 0) };
  };
  RA.twAt = function (shape, s) { const { p, cum } = shape; let i = 1; while (i < cum.length - 1 && cum[i] < s) i++; const t = RA.clamp((s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), 0, 1), a = p[i - 1], b = p[i]; return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, level: a.level + (b.level - a.level) * t }; };
})(window.RA = window.RA || {});
