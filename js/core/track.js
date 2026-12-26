// 線路の編集。線路は路線がなくても引ける(edges[].keep)。路線は線路の上の道すじを選んで走る。
//   分岐点・端点 = ホームのない駅(station.node)。路線では必ず通過(pass)になる。
//   edges[]: keep=路線がなくても残す, aim=目標の速度(km/h。曲線の半径を決める), off=着工から外す
//   links[]=駅どうしの連絡通路 {id,a,b,built}, halls[]=自分で描いた駅舎 {id,pts,floors,built}
(function (RA) {
  const ops = RA.gameOps, r1 = (v) => Math.round(v * 10) / 10, r7 = (v) => Math.round(v * 1e7) / 1e7, LEVELS = [-3, 3];
  const sub = (a, b) => ({ x: a.x - b.x, z: a.z - b.z }), len = (a) => Math.hypot(a.x, a.z), unit = (a) => { const l = len(a) || 1; return { x: a.x / l, z: a.z / l }; }, go = (p, d, k) => ({ x: p.x + d.x * k, z: p.z + d.z * k }), dot = (a, b) => a.x * b.x + a.z * b.z;
  RA.minRadius = { tram: 20, metro: 80, rail: 100, hsr: 300 };
  RA.isNode = (g, id) => { const s = g.station(id); return !!(s && s.node); };
  RA.realStations = (g) => g.stations.filter((s) => !s.node);
  RA.aimRadius = (mode, kmh) => Math.max(RA.minRadius[mode], (kmh / RA.vehicles[mode].curveK) ** 2);
  RA.radiusKmh = (mode, R) => Math.min(RA.vehicles[mode].maxKmh, Math.max(20, Math.floor(RA.vehicles[mode].curveK * Math.sqrt(R) / 5 + 1e-6) * 5));
  // 段 → 地面からの高さ(m)。route.js の _heightOf と同じ
  RA.levelMeters = (v) => { const H = RA.levelHeight; return v >= 1 ? H.elevated + (v - 1) * 7 : v >= 0 ? H.ground + v * (H.elevated - H.ground) : v >= -1 ? H.ground + v * (H.ground - H.tunnel) : H.tunnel + (v + 1) * 10; };
  RA.levelName = (v) => (Math.abs(v) < 0.05 ? '地上' : (v > 0 ? '高架' : '地下') + (Math.abs(Math.abs(v) - 1) < 0.05 ? '' : ' ' + r1(Math.abs(v)) + '段'));
  const levelKey = (v) => (v >= 0.5 ? 'elevated' : v <= -0.5 ? 'tunnel' : 'ground');
  RA.mainLevel = (e) => { if (!e.lv || e.lv.length < 2) return RA.edgeLevel(e, 0.5); let best = 0, most = -1; for (let i = 1; i < e.lv.length; i++) if (e.lv[i][1] === e.lv[i - 1][1] && e.lv[i][0] - e.lv[i - 1][0] > most) { most = e.lv[i][0] - e.lv[i - 1][0]; best = e.lv[i][1]; } return most < 0 ? RA.edgeLevel(e, 0.5) : best; };

  // --- 形。点の列 P(m) と、折れ点ごとの半径
  // 目標の半径に収まるように、折れ点ごとの半径を決める。ends = 両端で曲線に使えない長さ(ホームなど)
  RA.fitRads = function (P, mode, aim, ends = [0, 0]) { // aim: 半径か、番号から半径を返す関数
    const at = typeof aim === 'function' ? aim : () => aim, n = P.length, legs = P.slice(1).map((p, i) => len(sub(p, P[i]))), th = P.map((p, i) => { if (!i || i === n - 1) return 0; const u = unit(sub(p, P[i - 1])), v = unit(sub(P[i + 1], p)); return Math.acos(RA.clamp(dot(u, v), -1, 1)); }), rads = []; let min = Infinity, tight = false, turn = 0;
    for (let i = 1; i < n - 1; i++) {
      const want = at(i), T = Math.tan(th[i] / 2), room = (leg, j, end) => { if (j === undefined || j === 0 || j === n - 1) return Math.max(leg - end, leg * 0.3); const w = T + Math.tan(th[j] / 2); return w > 1e-9 ? leg * T / w : leg; }; // となりの折れ点とは、曲がりの大きさに応じて分け合う
      const a = Math.min(room(legs[i - 1], i - 1, ends[0]), room(legs[i], i + 1, ends[1])), R = T < 1e-4 ? want : Math.min(want, a * 0.999 / T); turn = Math.max(turn, th[i]); rads.push(Math.max(1, r1(R))); if (th[i] > 0.01) { min = Math.min(min, R); if (R < want * 0.98) tight = true; }
    }
    return { rads, min, tight, turn, kmh: min === Infinity ? RA.vehicles[mode].maxKmh : RA.radiusKmh(mode, min) };
  };
  // 線路の実際の形: 直線と円弧の並び。どの点で切っても、形が変わらないように分けられる
  RA.trackShape = function (g, key) {
    const k = RA.parseEdge(key), e = g.edges[key], A = g.station(k.a), B = g.station(k.b), proj = RA.projection(A.lon, A.lat), xz = ([lon, lat]) => proj.toXZ(lon, lat), P = [xz([A.lon, A.lat]), ...(e.via || []).map(xz), xz([B.lon, B.lat])], rads = e.rad || RA.fitRads(P, k.mode, RA.vehicles[k.mode].radius).rads, segs = []; let last = P[0], s = 0, used = 0, from = 0;
    const line = (to, i0, i1) => { const L = len(sub(to, last)); segs.push({ a: last, b: to, s0: s, s1: s + L, i0, i1, u: L > 1e-6 ? unit(sub(to, last)) : null }); s += L; last = to; };
    for (let i = 1; i < P.length - 1; i++) {
      const lIn = len(sub(P[i], P[i - 1])), lOut = len(sub(P[i + 1], P[i])), u = unit(sub(P[i], P[i - 1])), v = unit(sub(P[i + 1], P[i])), r = rads[i - 1], sin = u.x * v.z - u.z * v.x, th = Math.atan2(sin, dot(u, v)), abs = Math.abs(th);
      if (!lIn || !lOut || (r === 0 && lIn - used < 1.5) || abs < 0.002) { used = 0; continue; }
      const T = Math.tan(abs / 2), tan = Math.min(r ? r * T : 12, Math.max(0.01, lIn - used) * (r ? 1 : 0.4), lOut * (r ? 1 : 0.4)), R = tan / T, sg = Math.sign(th), t1 = go(P[i], u, -tan), t2 = go(P[i], v, tan); used = tan;
      line(t1, from, i); segs.push({ arc: true, R, th, i, u, v, a: t1, b: t2, c: { x: t1.x - u.z * R * sg, z: t1.z + u.x * R * sg }, s0: s, s1: s + R * abs }); s += R * abs; last = t2; from = i;
    }
    line(P[P.length - 1], from, P.length - 1); return { key, k, P, rads, segs, proj, len: s };
  };
  const onArc = (q, w) => { const c = Math.cos(w), n = Math.sin(w), d = sub(q.a, q.c); return { x: q.c.x + d.x * c - d.z * n, z: q.c.z + d.x * n + d.z * c }; };
  RA.trackPoint = function (sh, s) { // 距離 s の位置と向き
    s = RA.clamp(s, 0, sh.len); const q = sh.segs.find((x) => s <= x.s1 + 1e-6 && (x.arc || x.u)) || sh.segs.filter((x) => x.arc || x.u).pop(); if (!q) return { p: sh.P[0], h: { x: 0, z: -1 }, q: sh.segs[0] };
    if (!q.arc) return { p: go(q.a, q.u, s - q.s0), h: q.u, q }; const w = q.th * (s - q.s0) / (q.s1 - q.s0 || 1), c = Math.cos(w), n = Math.sin(w); return { p: onArc(q, w), h: { x: q.u.x * c - q.u.z * n, z: q.u.x * n + q.u.z * c }, q };
  };
  RA.trackLine = function (sh) { // 地図に描く点の列(経度・緯度)
    const out = [sh.P[0]]; for (const q of sh.segs) { if (q.arc) { const n = Math.max(2, Math.ceil(Math.abs(q.th) / 0.09)); for (let i = 1; i <= n; i++) out.push(onArc(q, q.th * i / n)); } else out.push(q.b); } return out.map(sh.proj.toLonLat);
  };
  // 線路の上で、地点 {lon,lat} に一番近い所 { s, t, d(m), p, h, lon, lat }
  RA.locate = function (sh, pos) {
    const p = sh.proj.toXZ(pos.lon, pos.lat); let bs = 0, bd = Infinity;
    for (const q of sh.segs) {
      if (q.arc) { const d = sub(p, q.c), a = sub(q.a, q.c); let w = Math.atan2(a.x * d.z - a.z * d.x, dot(a, d)); w = q.th > 0 ? RA.clamp(w, 0, q.th) : RA.clamp(w, q.th, 0); const e = len(sub(p, onArc(q, w))); if (e < bd) { bd = e; bs = q.s0 + Math.abs(w) * q.R; } }
      else if (q.u) { const w = RA.clamp(dot(sub(p, q.a), q.u), 0, q.s1 - q.s0), e = len(sub(p, go(q.a, q.u, w))); if (e < bd) { bd = e; bs = q.s0 + w; } }
    }
    const r = RA.trackPoint(sh, bs), ll = sh.proj.toLonLat(r.p); return { s: bs, t: sh.len ? bs / sh.len : 0, d: bd, p: r.p, h: r.h, lon: ll[0], lat: ll[1] };
  };
  // 線路を1点で切り、間に分岐点(または駅)を入れる。その線路を走る路線は、そこを通過する。戻り値は新しい駅の番号か、だめな理由
  RA.splitTrack = function (g, key, s, props = {}) {
    const e = g.edges[key]; if (!e) return 'その線路は、もうありません'; const sh = RA.trackShape(g, key), { a, b, mode } = sh.k, L = sh.len; if (s < 5 || s > L - 5) return '線路の端に近すぎます(5m以上離してください)';
    const { p, h, q } = RA.trackPoint(sh, s), T = s / L, ll = (x) => sh.proj.toLonLat(x).map(r7), pt = ll(p), via = sh.P.slice(1, -1).map(ll), left = {}, right = {};
    if (q.arc) { const f = Math.abs(q.th) * (s - q.s0) / (q.s1 - q.s0), g2 = Math.abs(q.th) - f; left.via = [...via.slice(0, q.i - 1), ll(go(q.a, q.u, q.R * Math.tan(f / 2)))]; left.rad = [...sh.rads.slice(0, q.i - 1), r1(q.R)]; right.via = [ll(go(q.b, q.v, -q.R * Math.tan(g2 / 2))), ...via.slice(q.i)]; right.rad = [r1(q.R), ...sh.rads.slice(q.i)]; }
    else { const i = q.i0; left.via = via.slice(0, i); left.rad = sh.rads.slice(0, i); right.via = via.slice(i); right.rad = sh.rads.slice(i); }
    const id = g.nextId++; g.stations.push({ id, name: '分岐点', lon: pt[0], lat: pt[1], built: !!e.built && !props.name, node: true, dir: r1(Math.atan2(h.x, -h.z) * 180 / Math.PI), ...props, ...(props.name ? { node: undefined } : {}) }); const N = g.stations[g.stations.length - 1]; if (N.node === undefined) delete N.node;
    const base = { ...e, ...(e.rails ? { rails: e.rails.map((r) => ({ ...r })) } : {}) }; for (const k of ['via', 'rad', 'km', 'lv', 'fly', 'cross']) delete base[k];
    const part = (o, x, y) => { const c = { ...base, ...o }, m = (t) => Math.round((t - x) / (y - x) * 1e4) / 1e4; if (e.km) c.km = e.km * (y - x); if (e.lv && e.lv.length) c.lv = [[0, RA.edgeLevel(e, x)], ...e.lv.filter(([t]) => t > x + 1e-6 && t < y - 1e-6).map(([t, v]) => [m(t), v]), [1, RA.edgeLevel(e, y)]]; for (const [k, at] of [['fly', (f) => f[0]], ['cross', (f) => f.t]]) { const l = (e[k] || []).filter((f) => at(f) >= x && at(f) < y).map((f) => (k === 'fly' ? [m(f[0]), f[1]] : { ...f, t: m(f.t) })); if (l.length) c[k] = l; } return c; };
    // 新しい駅の番号のほうが必ず大きいので、a 側はそのまま、b 側は b→新しい駅 の向きに直す
    const k1 = RA.edgeKey(a, id, mode), k2 = RA.edgeKey(b, id, mode), E2 = part(right, T, 1), rev = (E) => { const n = E.tracks || 2; if (E.rails) E.rails = RA.flipRails(E.rails); for (const k of ['via', 'rad']) if (E[k]) E[k] = [...E[k]].reverse(); if (E.lv) E.lv = E.lv.map(([t, v]) => [Math.round((1 - t) * 1e4) / 1e4, v]).reverse(); if (E.fly) E.fly = E.fly.map(([t, v]) => [1 - t, v]); if (E.cross) E.cross = E.cross.map((c) => ({ ...c, t: 1 - c.t, a: n - 1 - c.a, b: n - 1 - c.b })); return E; };
    delete g.edges[key]; g.edges[k1] = part(left, 0, T); g.edges[k2] = rev(E2);
    for (const l of g.lines) {
      if (l.mode !== mode) continue; let hit = false; const put = (st) => st.flatMap((x, i) => { const y = st[i + 1]; if ((x === a && y === b) || (x === b && y === a)) { hit = true; return [x, id]; } return [x]; }); l.stops = put(l.stops); l.builtStops = put(l.builtStops);
      if (hit) { l.pass = [...new Set([...(l.pass || []), id])]; if (l.run) for (const [x, y] of [[a, b], [b, a]]) { const v = l.run[x + '>' + y]; if (v !== undefined) { l.run[x + '>' + id] = v; l.run[id + '>' + y] = v; delete l.run[x + '>' + y]; } } }
    }
    return id;
  };
  RA.edgesAt = (g, id, mode) => Object.keys(g.edges).filter((k) => { const q = RA.parseEdge(k); return (q.a === id || q.b === id) && (!mode || q.mode === mode); });
  // 駅・分岐点から、線路が出ていく向き
  RA.exitDir = function (g, id, key) { const k = RA.parseEdge(key), e = g.edges[key], s = g.station(id), v = e.via || [], o = g.station(k.a === id ? k.b : k.a), pr = RA.projection(s.lon, s.lat), L = [...(k.a === id ? v : [...v].reverse()).map(([lon, lat]) => pr.toXZ(lon, lat)), pr.toXZ(o.lon, o.lat)]; return unit(L.find((p) => len(p) > 1) || { x: 0, z: -1 }); };
  // 新しい線路が出ていける向き。行き止まりなら先へ、途中の点なら前後どちらへも。自由なら空
  RA.axes = function (g, id, mode) { const s = g.station(id), ks = RA.edgesAt(g, id, mode), out = []; if (s.dir !== undefined && ks.length !== 1) { const w = s.dir * Math.PI / 180, d = { x: Math.sin(w), z: -Math.cos(w) }; return [d, { x: -d.x, z: -d.z }]; } for (const k of ks) { const d = RA.exitDir(g, id, k); out.push({ x: -d.x, z: -d.z }); if (ks.length > 1) out.push(d); } return out; };
  RA.nodeLevel = (g, id, mode) => { for (const k of RA.edgesAt(g, id, mode)) return RA.edgeLevel(g.edges[k], RA.parseEdge(k).a === id ? 0 : 1); return null; };

  // 引く線路の形を決める(まだ置かない)。A, B = { lon, lat, axes, half }, mid = 途中で押した点 → { via, rad, km, kmh, min, tight } か { error }
  RA.planTrack = function (A, B, mid, mode, aim) {
    const pr = RA.projection(A.lon, A.lat), P = [A, ...mid, B].map((q) => pr.toXZ(q.lon, q.lat)); if (P.slice(1).some((p, i) => len(sub(p, P[i])) < 5)) return { error: '点が近すぎます' };
    const want = RA.aimRadius(mode, aim), n = P.length, own = [0, ...mid.map((q) => q.r || 0), 0], /* mid[].r = その点だけの半径(となりの線路に並べるとき) */ lead = (end, toward) => { // 今ある線路の向きに沿って出る
      const axes = end.axes || [], O = end === A ? P[0] : P[n - 1]; if (!axes.length) return null; const d0 = unit(sub(toward, O)), h = axes.reduce((x, y) => (dot(y, d0) > dot(x, d0) ? y : x)); if (dot(h, d0) > 0.99999) return null; if (dot(h, d0) < -0.35) return { error: '今ある線路から折り返す向きには引けません' };
      const D = len(sub(toward, O)), H = end.half || 0; let R = want; /* H: ホームの範囲は曲げない */ for (let k = 0; k < 60; k++, R *= 0.88) { let L = 0; for (let j = 0; j < 30; j++) { const V = go(O, h, H + L), w = Math.acos(RA.clamp(dot(h, unit(sub(toward, V))), -1, 1)); L = R * Math.tan(Math.min(w, 2.9) / 2); if (L > D * 3) break; } const V = go(O, h, H + L), rest = len(sub(toward, V)); if (Number.isFinite(L) && H + L < D * 0.95 && rest > L * 1.02) return { V, R }; if (R < RA.minRadius[mode] * 0.8) break; } return { error: '曲線がきつすぎます(半径' + RA.minRadius[mode] + 'm以上)。もっと先を押してください' };
    };
    let a = null, b = null; for (let i = 0; i < 12; i++) { a = lead(A, mid.length ? P[1] : b ? b.V : P[n - 1]); if (a && a.error) return a; b = lead(B, mid.length ? P[n - 2] : a ? a.V : P[0]); if (b && b.error) return b; if (mid.length || !a || !b) break; }
    const Q = [P[0], ...(a ? [a.V] : []), ...P.slice(1, -1), ...(b ? [b.V] : []), P[n - 1]], f = RA.fitRads(Q, mode, (i) => own[i - (a ? 1 : 0)] || want, [A.half || 0, B.half || 0]); if (f.turn > 2.6) return { error: '線路が折り返してしまいます' }; if (f.min < RA.minRadius[mode] * 0.98) return { error: '曲線がきつすぎます(半径' + Math.round(f.min) + 'm。' + RA.minRadius[mode] + 'm以上必要)' };
    return { via: Q.slice(1, -1).map((p) => pr.toLonLat(p).map(r7)), rad: f.rads, km: Q.slice(1).reduce((s, p, i) => s + len(sub(p, Q[i])), 0) / 1000, kmh: Math.min(f.kmh, RA.vehicles[mode].maxKmh), min: f.min, tight: f.tight };
  };
  // 置く前の見本。from, to は線路の端(endOf と同じ形) → { pts, km, kmh, cost } か { error }
  RA.previewTrack = function (g, { from, to, mid = [], mode, level = 0, tracks = 2, aim }) {
    const end = (q) => { if (q.id) { const s = g.station(q.id); return { lon: s.lon, lat: s.lat, axes: RA.axes(g, q.id, mode), half: s.node ? 0 : (s.len || 120) / 2, lv: RA.nodeLevel(g, q.id, mode), room: s.node ? 15 : (s.len || 200) / 2 + 10 }; } if (q.key && g.edges[q.key]) { const at = RA.locate(RA.trackShape(g, q.key), q); return { lon: at.lon, lat: at.lat, axes: [at.h, { x: -at.h.x, z: -at.h.z }], half: 0, lv: RA.edgeLevel(g.edges[q.key], at.t), room: 15 }; } return { lon: q.lon, lat: q.lat, axes: [], half: 0, lv: null, room: 15 }; };
    const A = end(from), B = end(to), q = RA.planTrack(A, B, mid, mode, aim); if (q.error) return q; const pf = RA.levelProfile(mode, q.km * 1000, A.lv, level, B.lv, [A.room, B.room]), e = { via: q.via, rad: q.rad, km: q.km, level: levelKey(level), tracks, lv: pf.lv || undefined }, key = '1|2|' + mode, G = { edges: { [key]: e }, station: (i) => (i === 1 ? A : B), edgeKm: () => q.km };
    return { pts: RA.trackLine(RA.trackShape(G, key)), km: q.km, kmh: q.kmh, tight: q.tight, cost: RA.trackCost(G, key), error: pf.error };
  };
  // 今ある線路の横に、d(m。右が正)離して並べるときの通り道。a, b = 線路の上の位置 { key, s } → 途中の点 [{ lon, lat, r }]。つながっていなければ null
  RA.besidePath = function (g, a, b, d) {
    const mode = RA.parseEdge(a.key).mode, list = []; // [{ sh, from, to }] を進む順に
    if (a.key === b.key) list.push({ sh: RA.trackShape(g, a.key), from: a.s, to: b.s });
    else { const A = RA.trackShape(g, a.key), B = RA.trackShape(g, b.key); let best = null; for (const [x, s0] of [[A.k.a, 0], [A.k.b, A.len]]) for (const [y, t0] of [[B.k.a, 0], [B.k.b, B.len]]) { const p = x === y ? { stops: [x], keys: [], km: 0 } : RA.findPath(g, x, y, mode, { start: a.key }); if (!p || p.keys.includes(b.key)) continue; const km = p.km * 1000 + Math.abs(a.s - s0) + Math.abs(b.s - t0); if (!best || km < best.km) best = { km, p, s0, t0 }; } if (!best) return null; list.push({ sh: A, from: a.s, to: best.s0 }); best.p.keys.forEach((k, i) => { const sh = RA.trackShape(g, k), f = sh.k.a === best.p.stops[i]; list.push({ sh, from: f ? 0 : sh.len, to: f ? sh.len : 0 }); }); list.push({ sh: B, from: best.t0, to: b.s }); }
    const out = []; for (const { sh, from, to } of list) { const f = to >= from, pick = sh.segs.filter((q) => q.arc && (q.s0 + q.s1) / 2 > Math.min(from, to) && (q.s0 + q.s1) / 2 < Math.max(from, to)); if (!f) pick.reverse(); for (const q of pick) { const sg = Math.sign(q.th), m = { x: q.u.x + q.v.x, z: q.u.z + q.v.z }, k = len(m) || 1, c = Math.cos(q.th / 2), D = d * (f ? 1 : -1), n = { x: -m.z / k, z: m.x / k }, p = go(sh.P[q.i], n, D / c), ll = sh.proj.toLonLat(p); out.push({ lon: ll[0], lat: ll[1], r: Math.max(RA.minRadius[mode], q.R - sg * D) }); } }
    return out;
  };
  // 両端の高さが違うときの縦断。勾配が足りなければ理由を返す
  RA.levelProfile = function (mode, L, from, level, to, ends = [15, 15]) {
    const g = RA.vehicles[mode].maxGrade * 0.85 / 1000, ramp = (x) => (x === null || Math.abs(x - level) < 0.05 ? 0 : Math.abs(RA.levelMeters(level) - RA.levelMeters(x)) / g), a = ramp(from), b = ramp(to), ea = a ? ends[0] : 0, eb = b ? ends[1] : 0; if (!a && !b) return { lv: Math.abs(level) > 1.05 || Math.abs(level % 1) > 0.05 ? [[0, level], [1, level]] : null };
    if (a + b + ea + eb > L) { if (from !== null && to !== null && Math.abs(from - to) > 0.05) { const c = Math.abs(RA.levelMeters(from) - RA.levelMeters(to)) / g; if (c + ends[0] + ends[1] <= L) return { lv: [[0, from], [ends[0] / L, from], [1 - ends[1] / L, to], [1, to]].map(([t, v]) => [Math.round(t * 1e4) / 1e4, v]) }; } return { error: '高さを変えるには、あと' + Math.ceil(a + b + ea + eb - L) + 'mの長さが必要です(勾配の上限 ' + RA.vehicles[mode].maxGrade + '‰)' }; }
    const lv = []; if (a) lv.push([0, from], [ea / L, from], [(ea + a) / L, level]); else lv.push([0, level]); if (b) lv.push([1 - (eb + b) / L, level], [1 - eb / L, to], [1, to]); else lv.push([1, level]); return { lv: lv.map(([t, v]) => [Math.round(t * 1e4) / 1e4, v]) };
  };
  const setLevel = (g, key, level, keep) => { // 区間の高さを変え、選んでいない隣とは坂でつなぐ。坂が入らなければ平らにして false
    const k = RA.parseEdge(key), e = g.edges[key], side = (id) => { const o = RA.edgesAt(g, id, k.mode).filter((x) => !keep.has(x)); return o.length ? RA.edgeLevel(g.edges[o[0]], RA.parseEdge(o[0]).a === id ? 0 : 1) : null; }, end = (id) => (RA.isNode(g, id) ? 15 : (g.station(id).len || 200) / 2 + 10), q = RA.levelProfile(k.mode, g.edgeKm(k.a, k.b, k.mode) * 1000, side(k.a), level, side(k.b), [end(k.a), end(k.b)]);
    e.level = levelKey(level); delete e.fly; const lv = q.error ? (Math.abs(level) > 1.05 ? [[0, level], [1, level]] : null) : q.lv; if (lv) e.lv = lv; else delete e.lv; return !q.error;
  };
  // 線路を動かしたあとの曲線の付け直し
  RA.reshape = function (g, key) { const e = g.edges[key]; delete e.km; if (!e.aim) { delete e.rad; return; } const { mode } = RA.parseEdge(key), sh = RA.trackShape(g, key); e.rad = RA.fitRads(sh.P, mode, RA.aimRadius(mode, e.aim)).rads; };

  // --- 線路の上の道すじ。分岐点では急に向きを変えられない → 駅の番号の列
  RA.trackGraph = function (g, mode) { const m = new Map(); for (const key in g.edges) { const k = RA.parseEdge(key); if (k.mode !== mode) continue; const km = g.edgeKm(k.a, k.b, mode); for (const [x, y] of [[k.a, k.b], [k.b, k.a]]) { if (!m.has(x)) m.set(x, []); m.get(x).push({ to: y, key, km, d: RA.exitDir(g, x, key) }); } } return m; };
  RA.findPath = function (g, a, b, mode, { graph = RA.trackGraph(g, mode), avoid = null, start = null } = {}) {
    const best = new Map(), heap = new RA.Heap(); heap.push(0, { id: a, key: start, prev: null, km: 0 });
    while (heap.size) {
      const [w, q] = heap.pop(), sk = q.id + '/' + q.key; if (best.has(sk)) continue; best.set(sk, w); if (q.id === b && q.prev) { const out = [], keys = []; for (let x = q; x; x = x.prev) { out.unshift(x.id); if (x.prev) keys.unshift(x.key); } return { stops: out, keys, km: q.km }; }
      const E = graph.get(q.id) || [], inn = q.key && E.find((x) => x.key === q.key);
      for (const x of E) { if (x.key === q.key || (avoid && avoid.has(x.to) && x.to !== b)) continue; let more = 0; if (inn) { const c = -dot(inn.d, x.d); if (RA.isNode(g, q.id) ? c < 0.17 : c < -0.9) continue; if (c < 0.17) more = 3; } let loop = false; for (let y = q; y; y = y.prev) if (y.id === x.to && x.to !== b) { loop = true; break; } if (!loop) heap.push(w + x.km + more, { id: x.to, key: x.key, prev: q, km: q.km + x.km }); }
    }
    return null;
  };
  // 停車駅の列 → 通る駅すべてと通過駅。base の路線の、同じ駅間の通り方は引き継ぐ。follow=true なら今ある線路の上を探し、なければ新しい線路を引く
  RA.routeStops = function (g, list, mode, { base = null, follow = true, strict = false } = {}) {
    const known = new Map(); if (base) { const p = new Set(base.pass || []); let from = 0; base.stops.forEach((id, i) => { if (!i || (p.has(id) && i < base.stops.length - 1)) return; const s = base.stops.slice(from, i + 1); known.set(s[0] + '>' + id, s); known.set(id + '>' + s[0], [...s].reverse()); from = i; }); }
    const graph = follow ? RA.trackGraph(g, mode) : null, stops = [list[0]], pass = []; let last = null;
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i]; if (a === b) continue; let s = known.get(a + '>' + b); if (!s && graph) { const p = RA.findPath(g, a, b, mode, { graph, avoid: new Set(list.filter((x) => x !== a && x !== b)), start: last }) || (last && RA.findPath(g, a, b, mode, { graph })); if (p && p.km < Math.max(2, RA.dist(g.station(a), g.station(b)) * 4)) s = p.stops; }
      if (!s) { if (strict) return { error: `${g.station(a).name}から${g.station(b).name}へは、線路がつながっていません` }; s = [a, b]; } pass.push(...s.slice(1, -1)); stops.push(...s.slice(1)); last = s.length > 1 ? RA.edgeKey(s[s.length - 2], s[s.length - 1], mode) : null;
    }
    const loop = stops.length > 3 && stops[0] === stops[stops.length - 1], body = loop ? stops.slice(0, -1) : stops; if (new Set(body).size !== body.length) return { error: '同じ駅や分岐点を2度通る路線は作れません' }; if (body.length < 2) return { error: '路線には2駅以上必要です' }; return { stops, pass: [...new Set(pass)] };
  };
  // 選んだ駅が、別の種類の線路でつながっているなら、その種類。つながっていなければ、もとの種類
  RA.modeFor = function (g, stops, mode) { const ok = (m) => { const graph = RA.trackGraph(g, m); return graph.size > 0 && stops.slice(1).every((b, i) => RA.findPath(g, stops[i], b, m, { graph })); }; return [mode, ...Object.keys(RA.modes).filter((m) => m !== mode)].find(ok) || mode; };
  RA.stopsOf = (l) => { const p = new Set(l.pass || []); return l.stops.filter((id, i) => !i || i === l.stops.length - 1 || !p.has(id)); };
  const setStops = (g, l, list, opt = {}) => { const q = RA.routeStops(g, list, l.mode, { base: opt.fresh ? null : l, ...opt }); if (q.error) return q.error; l.stops = q.stops; if (q.pass.length) l.pass = q.pass; else delete l.pass; const on = new Set([...l.stops, ...l.builtStops]); for (const k of ['layouts', 'plat']) if (l[k]) for (const id in l[k]) if (!on.has(+id)) delete l[k][id]; if (RA.isLoop(l.stops)) delete l.tail; };
  RA.setStops = setStops;
  // 線路が消えた所で路線を切り、一番長く残る部分だけにする
  const keepLongest = (stops, pass, ok) => {
    let S = stops; if (RA.isLoop(S)) { const cut = S.findIndex((x, i) => i < S.length - 1 && !ok(x, S[i + 1])); if (cut < 0) return S; const b = S.slice(0, -1); S = [...b.slice(cut + 1), ...b.slice(0, cut + 1)]; }
    const runs = [[]]; S.forEach((x, i) => { if (i && !ok(S[i - 1], x)) runs.push([]); runs[runs.length - 1].push(x); }); for (const r of runs) { while (r.length && pass.has(r[0])) r.shift(); while (r.length && pass.has(r[r.length - 1])) r.pop(); } const best = runs.reduce((a, b) => (b.length > a.length ? b : a)); return best.length > 1 ? best : [];
  };
  const cutLines = (g, gone) => { let n = 0; for (const l of g.lines) { const ok = (a, b) => !gone.has(RA.edgeKey(a, b, l.mode)), P = new Set(l.pass || []); for (const k of ['stops', 'builtStops']) if (g.edgeKeys(l[k], l.mode).some((x) => gone.has(x))) { l[k] = keepLongest(l[k], P, ok); n++; } } const was = g.lines.length; g.lines = g.lines.filter((l) => l.stops.length > 1); return { n, lost: was - g.lines.length }; };
  // 分岐点から出る線路が2本だけになったら、1本につなぎ直す
  RA.joinTrack = function (g, id) {
    const s = g.station(id), ks = RA.edgesAt(g, id); if (!s || !s.node || ks.length !== 2) return false; const [k1, k2] = ks.map(RA.parseEdge), [e1, e2] = ks.map((k) => g.edges[k]), a = k1.a === id ? k1.b : k1.a, b = k2.a === id ? k2.b : k2.a; if (k1.mode !== k2.mode || a === b || (e1.tracks || 2) !== (e2.tracks || 2) || !!e1.built !== !!e2.built || (e1.spacing || 3.8) !== (e2.spacing || 3.8)) return false; const R1 = e1.rails && (k1.a === a ? e1.rails : RA.flipRails(e1.rails)), R2 = e2.rails && (k2.a === id ? e2.rails : RA.flipRails(e2.rails)); if (JSON.stringify(R1) !== JSON.stringify(R2)) return false; const key = RA.edgeKey(a, b, k1.mode); if (g.edges[key]) return false; if (g.lines.some((l) => [l.stops, l.builtStops].some((S) => S.includes(id) && S.some((x, i) => x === id && !(i && i < S.length - 1 && [S[i - 1], S[i + 1]].includes(a) && [S[i - 1], S[i + 1]].includes(b)))))) return false;
    const L1 = g.edgeKm(a, id, k1.mode), L2 = g.edgeKm(id, b, k1.mode), T = L1 / (L1 + L2 || 1), d1 = RA.exitDir(g, id, ks[0]), d2 = RA.exitDir(g, id, ks[1]), bend = -dot(d1, d2) < 0.9995, S1 = RA.trackShape(g, ks[0]), S2 = RA.trackShape(g, ks[1]), rad = (sh, f) => (f ? sh.rads : [...sh.rads].reverse()), via = [...g.edgeVia(a, id, k1.mode), ...(bend ? [[s.lon, s.lat]] : []), ...g.edgeVia(id, b, k1.mode)], rads = [...rad(S1, k1.a === a), ...(bend ? [RA.minRadius[k1.mode]] : []), ...rad(S2, k2.b === b)], lvOf = (e, f) => { const p = e.lv && e.lv.length > 1 ? e.lv : [[0, RA.edgeLevel(e, 0)], [1, RA.edgeLevel(e, 1)]]; return f ? p : p.map(([t, v]) => [1 - t, v]).reverse(); };
    const e = { ...e1, via, rad: rads }; if (R1) e.rails = a > b ? RA.flipRails(R1) : R1; for (const k of ['km', 'lv', 'fly', 'cross']) delete e[k]; if (!via.length) { delete e.via; delete e.rad; } if (e1.km && e2.km) e.km = e1.km + e2.km; let lv = [...lvOf(e1, k1.a === a).map(([t, v]) => [t * T, v]), ...lvOf(e2, k2.a === id).map(([t, v]) => [T + t * (1 - T), v])]; lv = lv.filter(([t, v], i) => !i || i === lv.length - 1 || v !== lv[i - 1][1] || v !== lv[i + 1][1]); const flat = lv.every((q) => q[1] === lv[0][1]); if (!flat || Math.abs(lv[0][1]) > 1) e.lv = flat ? [[0, lv[0][1]], [1, lv[0][1]]] : lv.map(([t, v]) => [Math.round(t * 1e4) / 1e4, v]); e.level = levelKey(RA.mainLevel(e));
    const n = e.tracks || 2, cr = [...(e1.cross || []).map((c) => (k1.a === a ? { ...c, t: c.t * T } : { ...c, t: (1 - c.t) * T, a: n - 1 - c.a, b: n - 1 - c.b })), ...(e2.cross || []).map((c) => (k2.a === id ? { ...c, t: T + c.t * (1 - T) } : { ...c, t: T + (1 - c.t) * (1 - T), a: n - 1 - c.a, b: n - 1 - c.b }))]; if (cr.length) e.cross = cr; const fl = [...(e1.fly || []).map(([t, v]) => [(k1.a === a ? t : 1 - t) * T, v]), ...(e2.fly || []).map(([t, v]) => [T + (k2.a === id ? t : 1 - t) * (1 - T), v])]; if (fl.length) e.fly = fl;
    if (a > b) { for (const k of ['via', 'rad']) if (e[k]) e[k] = [...e[k]].reverse(); if (e.lv) e.lv = e.lv.map(([t, v]) => [Math.round((1 - t) * 1e4) / 1e4, v]).reverse(); if (e.cross) e.cross = e.cross.map((c) => ({ ...c, t: 1 - c.t, a: n - 1 - c.a, b: n - 1 - c.b })); if (e.fly) e.fly = e.fly.map(([t, v]) => [1 - t, v]); }
    for (const k of ks) delete g.edges[k]; g.edges[key] = e;
    for (const l of g.lines) { for (const k of ['stops', 'builtStops']) l[k] = l[k].filter((x) => x !== id); if (l.pass) { l.pass = l.pass.filter((x) => x !== id); if (!l.pass.length) delete l.pass; } if (l.run) for (const [x, y] of [[a, b], [b, a]]) { const v = l.run[x + '>' + id]; if (v !== undefined) l.run[x + '>' + y] = v; delete l.run[x + '>' + id]; delete l.run[id + '>' + x]; } }
    g.stations = g.stations.filter((x) => x.id !== id); return true;
  };
  const tidy = (g, ids) => { for (const id of ids) { const s = g.station(id); if (!s || !s.node) continue; const n = RA.edgesAt(g, id).length; if (!n) g.stations = g.stations.filter((x) => x.id !== id); else if (n === 2) RA.joinTrack(g, id); } };
  const plan = (g, cost) => (cost > 0 && !g.pay(cost) ? '資金が足りません(' + RA.money(cost) + ')' : null);

  // 線路の端: { id } か { key, lon, lat }(線路の途中) か { lon, lat }(何もない所)
  const endOf = (g, q, mode) => {
    if (q.id) { const s = g.station(q.id); if (!s) return { error: 'その駅は、もうありません' }; if (s.node && RA.edgesAt(g, q.id).some((k) => RA.parseEdge(k).mode !== mode)) return { error: '種類の違う線路にはつなげません' }; return { id: q.id }; }
    if (q.key) { let key = q.key; if (!g.edges[key]) { let bd = 30; key = null; for (const k in g.edges) if (RA.parseEdge(k).mode === mode) { const d = RA.locate(RA.trackShape(g, k), q).d; if (d < bd) { bd = d; key = k; } } } if (!key) return { error: 'その線路は、もうありません' }; if (RA.parseEdge(key).mode !== mode) return { error: '種類の違う線路にはつなげません' }; const at = RA.locate(RA.trackShape(g, key), q), k = RA.parseEdge(key), L = g.edgeKm(k.a, k.b, mode) * 1000; if (at.s < 25) return { id: k.a }; if (at.s > L - 25) return { id: k.b }; const id = RA.splitTrack(g, key, at.s); return typeof id === 'string' ? { error: id } : { id }; }
    const id = g.nextId++; g.stations.push({ id, name: '線路の端', lon: r7(q.lon), lat: r7(q.lat), built: false, node: true }); return { id };
  };
  const reorder = (g, { id, from, to, follow }) => { const l = g.line(id), S = RA.stopsOf(l); if (RA.isLoop(l.stops)) { const b = S.slice(0, -1), [x] = b.splice(from, 1); b.splice(to, 0, x); return setStops(g, l, [...b, b[0]], { follow }); } const [x] = S.splice(from, 1); S.splice(to, 0, x); return setStops(g, l, S, { follow }); };
  Object.assign(ops, {
    // 線路を1本引く。from, to は上の「線路の端」、mid は途中の点。chain: 続けて引いているので、間の点をなくしてつなぐ
    drawTrack(g, { from, to, mid = [], mode = 'rail', level = 0, tracks = 2, aim, spacing, fly = false, chain = false, oneWay = false }) {
      const spec = RA.vehicles[mode]; level = RA.clamp(Math.round(+level) || 0, ...LEVELS); tracks = RA.clamp(Math.round(+tracks) || 2, 1, 16); aim = RA.clamp(Math.round(+aim) || spec.maxKmh, 25, spec.maxKmh);
      const A = endOf(g, from, mode); if (A.error) return A.error; const B = endOf(g, to, mode); if (B.error) return B.error; if (A.id === B.id) return '線路の始まりと終わりが同じ所です';
      const end = (id) => { const s = g.station(id); return { lon: s.lon, lat: s.lat, axes: RA.axes(g, id, mode), half: s.node ? 0 : (s.len || 120) / 2 }; }, q = RA.planTrack(end(A.id), end(B.id), mid, mode, aim); if (q.error) return q.error;
      const L = q.km * 1000, room = (id) => (RA.isNode(g, id) ? 15 : (g.station(id).len || 200) / 2 + 10), pf = RA.levelProfile(mode, L, RA.nodeLevel(g, A.id, mode), level, RA.nodeLevel(g, B.id, mode), [room(A.id), room(B.id)]); if (pf.error) return pf.error;
      const key = RA.edgeKey(A.id, B.id, mode), back = A.id > B.id; if (g.edges[key]) { if (!q.via.length) { return '同じ区間に、もう線路があります。本数を増やすか、途中の点を通してください'; } return dupTrack(g, A.id, B.id, q, pf, mode, tracks, aim, spacing, level); }
      const flip = (v) => (back ? [...v].reverse() : v), e = g.edges[key] = { level: levelKey(level), built: false, keep: true, tracks, aim }; if (q.via.length) { e.via = flip(q.via); e.rad = flip(q.rad); } else { e.via = []; e.rad = []; } if (pf.lv) e.lv = back ? pf.lv.map(([t, v]) => [Math.round((1 - t) * 1e4) / 1e4, v]).reverse() : pf.lv; if (spacing > 3.8) e.spacing = Math.min(20, +spacing); if (oneWay) e.rails = Array.from({ length: tracks }, () => ({ dir: back ? 2 : 1 }));
      g.editNote = ''; if (fly) { let done = 0, flat = 0; for (const c of RA.edgeCrossings(g, [key])) if (c.flat) { const err = RA.bumpLevel(g, key, c.t, RA.clearLevel(Math.round(RA.edgeLevel(g.edges[c.otherKey], c.ot)), level >= 0)); if (err) flat++; else done++; } if (done) g.editNote = `交差を${done}か所、立体交差にしました`; if (flat) g.editNote += `${g.editNote ? '。' : ''}${flat}か所は坂の長さが足りず、平面交差のままです`; }
      g.lastAdded = B.id; g.lastTrack = key; if (chain && RA.isNode(g, A.id) && RA.edgesAt(g, A.id).every((k) => g.edges[k].aim === aim) && RA.joinTrack(g, A.id)) g.lastTrack = RA.edgesAt(g, B.id, mode).pop();
    },
    // 線路の途中に駅を置く、または分岐点を駅にする
    trackStation(g, { key, id, lon, lat, name, len: size }) {
      if (id) { const s = g.station(id); if (!s || !s.node) return '分岐点ではありません'; if (RA.edgesAt(g, id).length > 2) return '線路が分かれる所には駅を置けません'; delete s.node; s.name = String(name || '駅').slice(0, 40); s.built = false; if (size) s.len = size; g.lastAdded = id; return; }
      if (!g.edges[key]) return 'その線路は、もうありません'; const sh = RA.trackShape(g, key), at = RA.locate(sh, { lon, lat }), h = (size || 120) / 2; if (at.s < h || at.s > sh.len - h) return 'ホームが線路の端にかかります。もう少し離すか、短くしてください';
      const e = g.edges[key], lo = RA.edgeLevel(e, (at.s - h) / sh.len), hi = RA.edgeLevel(e, (at.s + h) / sh.len); if (Math.abs(lo - hi) > 0.08) return '坂の途中には駅を置けません'; const r = RA.splitTrack(g, key, at.s, { name: String(name || '駅').slice(0, 40), ...(size ? { len: size } : {}) }); if (typeof r === 'string') return r; g.lastAdded = r;
    },
    splitTrack(g, { key, lon, lat, t }) { const e = g.edges[key]; if (!e) return 'その線路は、もうありません'; const sh = RA.trackShape(g, key), r = RA.splitTrack(g, key, t !== undefined ? sh.len * t : RA.locate(sh, { lon, lat }).s); if (typeof r === 'string') return r; g.lastAdded = r; },
    joinTrack(g, { id }) { if (!RA.joinTrack(g, id)) return 'ここはつなげません(線路が3本以上あるか、本数・種類・着工の状態が違います)'; },
    // 選んだ線路をまとめて変える。すでにある線路は、お金を払って造り替える
    setTracks(g, { keys, level, tracks, mode, vmax, spacing, aim }) {
      keys = keys.filter((k) => g.edges[k]); if (!keys.length) return '線路が選ばれていません'; const set = new Set(keys); let cost = 0, steep = 0; const price = (k) => RA.trackCost(g, k), was = new Map(keys.map((k) => [k, price(k)]));
      if (mode !== undefined) { if (!RA.modes[mode]) return '種類が正しくありません'; const L = g.lines.filter((l) => l.mode !== mode && [...g.edgeKeys(l.stops, l.mode), ...g.edgeKeys(l.builtStops, l.mode)].some((k) => set.has(k))); for (const l of L) if ([...g.edgeKeys(l.stops, l.mode), ...g.edgeKeys(l.builtStops, l.mode)].some((k) => !set.has(k))) return `「${l.name}」の一部だけは変えられません。路線の全区間を選んでください`; const map = new Map(); for (const k of keys) { const q = RA.parseEdge(k), n = RA.edgeKey(q.a, q.b, mode); if (n !== k && g.edges[n]) return '同じ区間に、その種類の線路がもうあります'; map.set(k, n); } const ends = new Set(keys.flatMap((k) => { const q = RA.parseEdge(k); return [q.a, q.b]; })); for (const id of ends) if (RA.isNode(g, id) && RA.edgesAt(g, id).some((k) => !set.has(k))) return '分岐点でつながる線路も、いっしょに選んでください'; for (const [k, n] of map) if (n !== k) { const e = g.edges[k]; delete g.edges[k]; g.edges[n] = e; delete e.vmax; if (e.aim) { e.aim = Math.min(e.aim, RA.vehicles[mode].maxKmh); RA.reshape(g, n); } was.set(n, was.get(k)); } for (const l of L) { l.mode = mode; delete l.train; l.cars = RA.clamp(l.cars, ...RA.modes[mode].cars); } keys = [...map.values()]; set.clear(); keys.forEach((k) => set.add(k)); }
      for (const k of keys) { const e = g.edges[k], m = RA.parseEdge(k).mode; if (tracks !== undefined) { const n = tracks === 'x2' ? Math.min(16, (e.tracks || 2) * 2) : RA.clamp(Math.round(+tracks) || 2, 1, 16); e.tracks = n; RA.sizeRails(e); if (e.cross) { e.cross = e.cross.filter((c) => c.a < n && c.b < n); if (!e.cross.length) delete e.cross; } } if (spacing !== undefined) e.spacing = RA.clamp(+spacing || 3.8, 3.8, 20); if (vmax !== undefined) { if (vmax) e.vmax = RA.clamp(Math.round(+vmax / 5) * 5, 25, RA.vehicles[m].maxKmh); else delete e.vmax; } if (aim !== undefined) { e.aim = RA.clamp(Math.round(+aim) || 60, 25, RA.vehicles[m].maxKmh); RA.reshape(g, k); } }
      if (level !== undefined) for (const k of keys) if (!setLevel(g, k, RA.clamp(Math.round(+level) || 0, ...LEVELS), set)) steep++;
      for (const k of keys) if (g.edges[k].built) { const d = price(k) - (was.get(k) || 0); cost += level !== undefined || mode !== undefined ? price(k) : Math.max(0, d); } g.editNote = steep ? `${steep}区間は、となりの線路との坂が収まりません` : ''; return plan(g, cost);
    },
    dropTracks(g, { keys, stations = [] }) { // 線路と駅を消す。通っていた路線は、切れた所で短くなる
      const gone = new Set(keys.filter((k) => g.edges[k])), ends = new Set([...gone].flatMap((k) => { const q = RA.parseEdge(k); return [q.a, q.b]; })), pick = new Set(stations); for (const id of pick) if (RA.isNode(g, id)) for (const k of RA.edgesAt(g, id)) gone.add(k); const r = cutLines(g, gone); for (const k of gone) delete g.edges[k];
      for (const id of pick) { const s = g.station(id); if (!s) continue; if (!s.node) { const err = ops.removeStation(g, { id }); if (err) return err; } } tidy(g, ends); g.editNote = r.n ? `線路が切れたため、路線を短くしました${r.lost ? `(${r.lost}路線は走れる区間がなく、なくなりました)` : ''}` : '';
    },
    disable(g, { keys = [], stations = [], off = true }) { for (const k of keys) { const e = g.edges[k]; if (e && !e.built) { if (off) e.off = true; else delete e.off; } } for (const id of stations) { const s = g.station(id); if (s && !s.built) { if (off) s.off = true; else delete s.off; } } },
    clearPlans(g) { // 着工していない線路・駅・路線の変更をすべてやめる
      const gone = new Set(Object.keys(g.edges).filter((k) => !g.edges[k].built)); for (const l of g.lines) l.stops = [...l.builtStops]; g.lines = g.lines.filter((l) => l.stops.length > 1); for (const k of gone) delete g.edges[k]; for (const s of g.stations) if (!s.built && RA.edgesAt(g, s.id).length) { s.node = true; s.name = '分岐点'; s.built = true; for (const l of g.lines) if (l.stops.includes(s.id)) l.pass = [...new Set([...(l.pass || []), s.id])]; } g.stations = g.stations.filter((s) => s.built); for (const l of g.lines) if (l.pass) { l.pass = l.pass.filter((x) => l.stops.includes(x)); if (!l.pass.length) delete l.pass; } g.links = g.links.filter((x) => x.built); g.halls = g.halls.filter((x) => x.built);
    },
    stationSize(g, { ids, len: size }) { size = RA.clamp(Math.round(+size) || 0, 30, 420); let cost = 0; for (const id of ids) { const s = g.station(id); if (!s || s.node) continue; if (s.built && s.len && size > s.len) cost += (size - s.len) / 20 * 1.5; s.len = size; } for (const l of g.lines) if (l.stops.some((x) => ids.includes(x))) l.cars = Math.min(l.cars, RA.carLimit(g, l).max); return plan(g, cost); },
    stationDir(g, { id, dir }) { const s = g.station(id); if (g.locked(s)) return '開業した駅は動かせません'; if (dir === null) delete s.dir; else s.dir = ((Math.round(+dir) || 0) % 180 + 180) % 180; if (dir !== null) s.free = true; else delete s.free; },

    // --- 路線の停車駅
    toggleStop(g, { id, station, follow = true }) { // 押すたびに停車・通過。路線にない駅は、一番近い区間へ入れる
      const l = g.line(id), S = RA.stopsOf(l), P = (x) => g.station(x); if (RA.isNode(g, station)) return '分岐点には停車できません'; const loop = RA.isLoop(l.stops), i = S.indexOf(station);
      if (i >= 0) { if (loop && i === 0) { if (S.length < 5) return '環状線の駅を、これ以上減らせません'; const t = [...S.slice(1, -1), S[1]]; return setStops(g, l, t, { follow }); } if (i > 0 && i < S.length - 1) return ops.passStop(g, { id, station }); if (S.length <= 2) return '路線には2駅以上必要です'; return setStops(g, l, i ? S.slice(0, -1) : S.slice(1), { follow }); }
      if (l.stops.includes(station)) return ops.passStop(g, { id, station });
      let best = null; const D = (a, b) => RA.dist(P(a), P(b)), add = (k, c) => { if (!best || c < best.c) best = { k, c }; }; if (!loop) { add(0, D(station, S[0])); add(S.length, D(station, S[S.length - 1])); } for (let k = 1; k < S.length; k++) { const a = D(S[k - 1], station), b = D(station, S[k]), w = D(S[k - 1], S[k]); add(k, (a + b - w) * (Math.max(a, b) < w ? 0.6 : 1)); } return setStops(g, l, [...S.slice(0, best.k), station, ...S.slice(best.k)], { follow });
    },
    stopAll(g, { id }) { const l = g.line(id), p = (l.pass || []).filter((x) => RA.isNode(g, x)); if (p.length === (l.pass || []).length) return '通過している駅はありません'; if (p.length) l.pass = p; else delete l.pass; },
    endLine(g, { id, station, start = false }) { const l = g.line(id); if (RA.isLoop(l.stops)) return '環状線は、先に輪を切ってください'; const i = l.stops.indexOf(station); if (i < 0) return 'この駅は路線に含まれていません'; const S = start ? l.stops.slice(i) : l.stops.slice(0, i + 1); if (S.length < 2) return '路線には2駅以上必要です'; l.stops = S; if (l.pass) { l.pass = l.pass.filter((x) => x !== station && S.includes(x)); if (!l.pass.length) delete l.pass; } if (l.tail) delete l.tail; },
    moveStop(g, { id, from, to, follow = true }) { const err = reorder(g, { id, from, to, follow }); return err && follow && /2度/.test(err) ? 'この順番では、同じ線路を引き返すことになります。「路線を作る」の「今ある線路を使う」を外すと、新しい線路を引いてつなぎます' : err; },
    sortStops(g, { id, follow = true }) { // 一番短く回れる順に並べる(近い順に並べてから、入れ替えて縮める)
      const l = g.line(id), loop = RA.isLoop(l.stops), S = [...new Set(RA.stopsOf(l))], D = (a, b) => RA.dist(g.station(a), g.station(b)), total = (o) => o.slice(1).reduce((s, x, i) => s + D(o[i], x), loop ? D(o[o.length - 1], o[0]) : 0); let best = S, bl = total(S);
      for (const st of S) { let o = [st]; const left = new Set(S); left.delete(st); while (left.size) { const c = o[o.length - 1]; let n = null; for (const x of left) if (n === null || D(c, x) < D(c, n)) n = x; o.push(n); left.delete(n); } let q = total(o); for (let turn = 0, more = true; more && turn < 30; turn++) { more = false; for (let i = 0; i < o.length - 1; i++) for (let j = i + 1; j < o.length; j++) { const p = [...o.slice(0, i), ...o.slice(i, j + 1).reverse(), ...o.slice(j + 1)], w = total(p); if (w < q - 1e-9) { o = p; q = w; more = true; } } } if (q < bl - 1e-9) { best = o; bl = q; } if (S.length > 60) break; }
      if (best.indexOf(S[0]) > best.indexOf(S[S.length - 1])) best = [...best].reverse(); return setStops(g, l, loop ? [...best, best[0]] : best, { follow });
    },
    loopLine(g, { id, open = false, follow = true }) { const l = g.line(id), S = RA.stopsOf(l), loop = RA.isLoop(l.stops); if (open) { if (!loop) return '環状線ではありません'; return setStops(g, l, S.slice(0, -1), { follow }); } if (loop) return 'もう環状線です'; if (S.length < 3) return '環状線には3駅以上必要です'; return setStops(g, l, [...S, S[0]], { follow }); },
    reverseLine(g, { id }) { const l = g.line(id); l.stops.reverse(); l.builtStops.reverse(); if (l.layouts) for (const k in l.layouts) l.layouts[k] = [...l.layouts[k]].reverse().join(''); if (l.plat) for (const k in l.plat) { const p = l.plat[k], t = l.layouts && l.layouts[k], n = t ? RA.layoutTracks(t) : l.fit && l.fit[k] ? 2 : null; l.plat[k] = { ...(p.back !== undefined ? { out: n ? n - 1 - p.back : p.back } : {}), ...(p.out !== undefined ? { back: n ? n - 1 - p.out : p.out } : {}) }; } if (l.tail) l.tail = { start: !!l.tail.end, end: !!l.tail.start }; if (l.offset) l.offset = [l.offset[1], l.offset[0]]; },
    copyLine(g, { id }) { const b = g.line(id), l = JSON.parse(JSON.stringify(b)); l.id = g.nextId++; l.name = (b.name + 'の写し').slice(0, 40); l.builtStops = []; g.lines.splice(g.lines.indexOf(b) + 1, 0, l); g.lastAdded = l.id; },
    // 通る線路を変える。key を通るように組み直す。key を省くと、全区間を一番短い線路に
    routeVia(g, { id, key }) {
      const l = g.line(id), S = RA.stopsOf(l); if (!key) { const q = RA.routeStops(g, S, l.mode, { strict: false }); if (q.error) return q.error; if (q.stops.join() === l.stops.join()) return 'もう一番短い線路を通っています'; return setStops(g, l, S, { fresh: true }); }
      const k = RA.parseEdge(key); if (!g.edges[key] || k.mode !== l.mode) return '種類の違う線路は通れません'; if (g.edgeKeys(l.stops, l.mode).includes(key)) return 'もうこの線路を通っています'; const graph = RA.trackGraph(g, l.mode), at = S.map((x, i) => l.stops.indexOf(x, i === S.length - 1 && i ? l.stops.length - 1 : 0)); let best = null;
      for (let i = 1; i < S.length; i++) for (const [x, y] of [[k.a, k.b], [k.b, k.a]]) { const A = S[i - 1], B = S[i], p = x === A ? { stops: [A], km: 0, keys: [] } : RA.findPath(g, A, x, l.mode, { graph }), q = y === B ? { stops: [B], km: 0 } : RA.findPath(g, y, B, l.mode, { graph, start: key }); if (!p || !q) continue; const path = [...p.stops, ...q.stops]; if (new Set(path).size !== path.length) continue; const all = [...l.stops.slice(0, at[i - 1]), ...path, ...l.stops.slice(at[i] + 1)], body = RA.isLoop(all) ? all.slice(0, -1) : all; if (new Set(body).size !== body.length) continue; let old = 0; for (let j = at[i - 1]; j < at[i]; j++) old += g.edgeKm(l.stops[j], l.stops[j + 1], l.mode); const more = p.km + q.km - old; if (!best || more < best.more) best = { more, all, path }; }
      if (!best) return 'この線路を通る道すじが見つかりません'; const stop = new Set(S); l.stops = best.all; const pass = l.stops.filter((x, i) => i && i < l.stops.length - 1 && !stop.has(x)); if (pass.length) l.pass = [...new Set(pass)]; else delete l.pass;
    },
    lineOption(g, { id, oneWay, shape }) { const l = g.line(id); if (oneWay !== undefined) { if (oneWay && !RA.isLoop(l.stops)) return '片回りにできるのは環状線だけです'; if (oneWay) l.oneWay = true; else delete l.oneWay; } if (shape !== undefined) { if (shape && RA.badgeShapes[shape]) l.shape = shape; else delete l.shape; } },
    stopUse(g, { id, station, use }) { const l = g.line(id); l.only = { ...(l.only || {}) }; if (use === 'on' || use === 'off') l.only[station] = use; else delete l.only[station]; if (!Object.keys(l.only).length) delete l.only; }, // on=乗車だけ, off=降車だけ
    // --- 路線の並びとグループ。before の路線の前に置く(なければ最後)。group: 番号・null(外す)・'with:路線'
    arrangeLine(g, { id, before, group }) {
      const l = g.line(id); if (group !== undefined) { if (typeof group === 'string' && group.startsWith('with:')) { const o = g.line(+group.slice(5)); if (!o || o === l) return 'まとめる相手の路線がありません'; if (!o.group) { o.group = g.nextId++; g.groups.push({ id: o.group, name: o.name }); } group = o.group; } if (group) l.group = +group; else { delete l.group; delete l.kind; } for (const q of g.groups) { const m = g.lines.filter((x) => x.group === q.id); if (m.length === 1 && !group) delete m[0].group; } g.groups = g.groups.filter((q) => g.lines.some((x) => x.group === q.id)); }
      if (before !== undefined) { const rest = g.lines.filter((x) => x !== l), i = before === null ? -1 : rest.findIndex((x) => x.id === before); rest.splice(i < 0 ? rest.length : i, 0, l); g.lines = rest; } else if (l.group) { const rest = g.lines.filter((x) => x !== l); let i = -1; rest.forEach((x, k) => { if (x.group === l.group) i = k; }); if (i >= 0) { rest.splice(i + 1, 0, l); g.lines = rest; } }
    },
    styleGroup(g, { id, name, color, symbol, shape }) { const q = g.groups.find((x) => x.id === id); if (!q) return 'グループがありません'; if (name !== undefined) { if (!name.trim()) return '名前を入力してください'; q.name = name.trim().slice(0, 40); } if (symbol !== undefined) q.symbol = symbol.trim().slice(0, 4); if (shape !== undefined) q.shape = shape; if (color !== undefined) for (const l of g.lines) if (l.group === id) l.color = color; },
    // --- 連絡通路と、自分で描く駅舎
    addLink(g, { a, b }) { const A = g.station(a), B = g.station(b); if (!A || !B || a === b || A.node || B.node) return '2つの駅を選んでください'; const d = RA.dist(A, B); if (d > 0.5) return `通路は500mまでです(${Math.round(d * 1000)}m離れています)`; if (g.links.some((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))) return 'もう通路があります'; g.links = [...g.links, { id: g.nextId++, a, b, built: false }]; },
    dropLink(g, { id }) { g.links = g.links.filter((x) => x.id !== id); },
    setHall(g, { id, pts, floors }) {
      const h = id ? g.halls.find((x) => x.id === id) : { id: g.nextId++, floors: 2, built: false }; if (!h) return 'その駅舎は、もうありません'; if (floors !== undefined) h.floors = RA.clamp(Math.round(+floors) || 1, 1, 12);
      if (pts) { const err = RA.checkHall(g, pts, h.id); if (err) return err; h.pts = pts.map((p) => p.map(r7)); } if (!id) g.halls = [...g.halls, h]; if (id && h.built) { const c = RA.hallCost(h) * 0.5; g.lastAdded = h.id; return plan(g, c); } g.lastAdded = h.id;
    },
    dropHall(g, { id }) { g.halls = g.halls.filter((x) => x.id !== id); },
  });
  // 同じ2点の間に別の道すじの線路を足すときは、間に分岐点を1つ置く
  function dupTrack(g, a, b, q, pf, mode, tracks, aim, spacing, level) {
    const id = g.nextId++, B = g.station(b); g.stations.push({ id, name: '線路の端', lon: B.lon, lat: B.lat, node: true, built: false }); const tmp = RA.edgeKey(a, id, mode), e = g.edges[tmp] = { level: levelKey(level), built: false, keep: true, tracks, aim, via: q.via, rad: q.rad }; if (pf.lv) e.lv = pf.lv; if (spacing > 3.8) e.spacing = Math.min(20, +spacing);
    const sh = RA.trackShape(g, tmp), n = RA.splitTrack(g, tmp, sh.len / 2); if (typeof n === 'string') return n; const old = RA.edgeKey(id, n, mode), E = g.edges[old]; delete g.edges[old]; g.stations = g.stations.filter((x) => x.id !== id); g.edges[RA.edgeKey(b, n, mode)] = E; // b も id も n より小さいので向きは同じ
    g.lastAdded = b; g.lastTrack = RA.edgeKey(b, n, mode); g.editNote = ''; return undefined;
  }
  RA.badgeShapes = { round: '丸', square: '四角', diamond: 'ひし形', pill: '横長', hex: '六角', ring: '輪' };

  // --- 駅舎の輪郭
  const area = (P) => Math.abs(P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p.x * q.z - q.x * p.z; }, 0)) / 2, hallXZ = (pts) => { const pr = RA.projection(pts[0][0], pts[0][1]); return pts.map((p) => pr.toXZ(p[0], p[1])); };
  RA.hallArea = (h) => area(hallXZ(h.pts)); RA.hallCost = (h) => RA.hallArea(h) * h.floors * 0.004;
  RA.inside = (pts, lon, lat) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [x, y] = pts[i], [u, v] = pts[j]; if ((y > lat) !== (v > lat) && lon < (u - x) * (lat - y) / (v - y) + x) c = !c; } return c; };
  const cut = (a, b, c, d) => { const o = (p, q, r) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x)); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };
  RA.hallStations = (g, h) => { const P = hallXZ(h.pts), pr = RA.projection(h.pts[0][0], h.pts[0][1]); return RA.realStations(g).filter((s) => { if (RA.inside(h.pts, s.lon, s.lat)) return true; const p = pr.toXZ(s.lon, s.lat); return P.some((a, i) => { const b = P[(i + 1) % P.length], d = sub(b, a), t = RA.clamp(dot(sub(p, a), d) / (dot(d, d) || 1), 0, 1); return len(sub(p, go(a, d, t))) < 40; }); }); };
  RA.checkHall = function (g, pts, id) {
    if (pts.length < 3 || pts.length > 24) return '駅舎の角は3〜24個です'; const P = hallXZ(pts); for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) if (cut(P[i], P[(i + 1) % P.length], P[j], P[(j + 1) % P.length])) return '輪郭が交わっています'; if (area(P) < 60) return '駅舎が小さすぎます(60m²以上)'; if (P.some((a) => P.some((b) => len(sub(a, b)) > 400))) return '角どうしは400m以内にしてください'; if (!RA.hallStations(g, { pts }).length) return '駅のまわり(40m以内)に描いてください';
    const pr = RA.projection(pts[0][0], pts[0][1]); for (const o of g.halls) if (o.id !== id) { const Q = o.pts.map((p) => pr.toXZ(p[0], p[1])); if (P.some((a, i) => Q.some((c, j) => cut(a, P[(i + 1) % P.length], c, Q[(j + 1) % Q.length]))) || RA.inside(o.pts, ...pts[0]) || RA.inside(pts, ...o.pts[0])) return '駅舎どうしは重ねられません'; } return null;
  };
  RA.linkCost = (g, x) => { const A = g.station(x.a), B = g.station(x.b); return A && B ? 3 + RA.dist(A, B) * 40 : 0; };
  // 2つの駅が、連絡通路か同じ駅舎でつながっているか
  RA.joined = (g, a, b, built = false) => (g.links || []).some((x) => (!built || x.built) && ((x.a === a && x.b === b) || (x.a === b && x.b === a))) || (g.halls || []).some((h) => (!built || h.built) && ((s) => s.has(a) && s.has(b))(new Set(RA.hallStations(g, h).map((s) => s.id))));

  // つながっている駅の組すべて。'小さい番号|大きい番号' と、その逆の両方が入る
  RA.joinedPairs = function (g, built = false) { const out = new Set(), tie = (a, b) => { out.add(a + '|' + b); out.add(b + '|' + a); }; for (const x of g.links || []) if (!built || x.built) tie(x.a, x.b); for (const h of g.halls || []) if (!built || h.built) { const m = RA.hallStations(g, h).map((s) => s.id); m.forEach((a, i) => m.slice(0, i).forEach((b) => tie(a, b))); } return out; };

  // --- 平面交差・坂・分岐の一覧(地図の印と、線路の情報に使う)
  RA.edgeCrossings = function (g, keys) { // keys の線路と、ほかの線路の交差。[{ key, t, otherKey, ot, diff, flat, lon, lat }]
    const all = Object.keys(g.edges); if (!all.length) return []; const o = g.stations[0], c = Math.cos(o.lat * Math.PI / 180), KX = 111.32 * c, KY = 110.57, CELL = 0.4, grid = new Map(), S = new Map(), out = [], mine = keys ? new Set(keys) : null;
    for (const key of all) { const k = RA.parseEdge(key), A = g.station(k.a), B = g.station(k.b), p = [[A.lon, A.lat], ...(g.edges[key].via || []), [B.lon, B.lat]].map(([x, y]) => [(x - o.lon) * KX, (y - o.lat) * KY]), cum = [0]; for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); S.set(key, { k, p, cum, len: cum[cum.length - 1] || 1 }); for (let i = 1; i < p.length; i++) { const [a, b] = [p[i - 1], p[i]]; for (let x = Math.floor(Math.min(a[0], b[0]) / CELL); x <= Math.floor(Math.max(a[0], b[0]) / CELL); x++) for (let y = Math.floor(Math.min(a[1], b[1]) / CELL); y <= Math.floor(Math.max(a[1], b[1]) / CELL); y++) { const q = x + ',' + y; if (!grid.has(q)) grid.set(q, []); grid.get(q).push([key, i]); } } }
    const seen = new Set(); for (const list of grid.values()) for (let u = 0; u < list.length; u++) for (let v = 0; v < u; v++) {
      let [k1, i] = list[u], [k2, j] = list[v]; if (k1 === k2) continue; if (mine) { if (!mine.has(k1)) { if (!mine.has(k2)) continue; [k1, i, k2, j] = [k2, j, k1, i]; } } const id = k1 + i + '/' + k2 + j; if (seen.has(id) || seen.has(k2 + j + '/' + k1 + i)) continue; seen.add(id); const m = S.get(k1), n = S.get(k2); if ([n.k.a, n.k.b].some((x) => x === m.k.a || x === m.k.b)) continue;
      const a = m.p[i - 1], b = m.p[i], c1 = n.p[j - 1], d = n.p[j], r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c1[0], d[1] - c1[1]], z = r[0] * s[1] - r[1] * s[0]; if (Math.abs(z) < 1e-9) continue; const x = ((c1[0] - a[0]) * s[1] - (c1[1] - a[1]) * s[0]) / z, y = ((c1[0] - a[0]) * r[1] - (c1[1] - a[1]) * r[0]) / z; if (x < 0 || x >= 1 || y < 0 || y >= 1 || Math.abs(z) / (Math.hypot(...r) * Math.hypot(...s)) < 0.12) continue;
      const t = (m.cum[i - 1] + x * (m.cum[i] - m.cum[i - 1])) / m.len, ot = (n.cum[j - 1] + y * (n.cum[j] - n.cum[j - 1])) / n.len, diff = RA.edgeLevel(g.edges[k1], t) - RA.edgeLevel(g.edges[k2], ot); out.push({ key: k1, t, otherKey: k2, ot, diff, flat: Math.abs(diff) < 0.85, lon: o.lon + (a[0] + r[0] * x) / KX, lat: o.lat + (a[1] + r[1] * x) / KY });
    }
    return out;
  };
  RA.linesOn = (g, key) => { const m = RA.parseEdge(key).mode; return g.lines.filter((l) => l.mode === m && (g.edgeKeys(l.stops, m).includes(key) || g.edgeKeys(l.builtStops, m).includes(key))); };
  RA.trainsPerHour = (lines) => Math.round(lines.reduce((a, l) => a + 60 / RA.peakHeadway(l), 0) * 10) / 10; // 片方向・いちばん多い時間帯
  // 分岐点・駅の線路のようす: 向き合う線路の組と、平面で横切る列車の割合
  RA.junctionInfo = function (g, id) {
    const ks = RA.edgesAt(g, id), lines = g.lines.filter((l) => l.stops.includes(id)), ways = new Map(); for (const l of lines) l.stops.forEach((x, i) => { if (x !== id) return; const a = l.stops[i - 1], b = l.stops[i + 1]; if (a === undefined || b === undefined) return; const k = [a, b].sort((p, q) => p - q).join('|'); if (!ways.has(k)) ways.set(k, { a, b, lines: [] }); ways.get(k).lines.push(l); });
    const W = [...ways.values()], fork = W.length > 1; return { edges: ks, lines, ways: W, fork, perHour: RA.trainsPerHour(lines), block: fork ? RA.clamp(W.slice().sort((x, y) => RA.trainsPerHour(y.lines) - RA.trainsPerHour(x.lines)).slice(1).reduce((s, w) => s + RA.trainsPerHour(w.lines) * 2 / 60, 0), 0, 9) : 0 }; // 1本が約2分ふさぐとみなす
  };
  // 分岐点から次の分岐点までのひと続きの線路
  RA.trackRun = function (g, key) { const out = new Set([key]), k = RA.parseEdge(key); for (const start of [k.a, k.b]) { let id = start, from = key; for (;;) { const ks = RA.edgesAt(g, id, k.mode); if (ks.length !== 2) break; const n = ks.find((x) => x !== from); if (!n || out.has(n)) break; out.add(n); const q = RA.parseEdge(n); id = q.a === id ? q.b : q.a; from = n; } } return [...out]; };
})(window.RA = window.RA || {});
