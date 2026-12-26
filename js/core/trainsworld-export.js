// このゲームの路線網を、Trainsworld の保存ファイル(.save)にする。trainsworld.js の読み込みの逆。
//   線路網は TWT6 形式で書く(0.4 の形式。新しい版は古い形式も読める)。書くのは、意味を確かめられた項目だけ。
//   この形式の線路は単線か複線だけ(下位2ビット)。4のビットは着工済みの印。3線以上は複線にして書く。どれも、実際の Trainsworld v0.5.1 で開けることを確かめた
//   gzip( 'TWG1' + 見出しの長さ(u32) + 見出しJSON + 線路網 )。座標はメルカトル図法のmm、高さは整数の段
(function (RA) {
  const R = 6371008.8, D = 180 / Math.PI, BASE = [-73.985, 40.758], YEN = 1.5; // YEN: 向こうの金額1(百万ドル)= 1.5億円
  const CITY = [['tyo', 139.767, 35.681], ['osa', 135.496, 34.702], ['ngo', 136.882, 35.171], ['fuk', 130.421, 33.59], ['spk', 141.351, 43.069], ['nyc', -73.985, 40.758], ['lon', -0.128, 51.507], ['par', 2.352, 48.857]];
  const mm = (p) => ({ x: Math.round(p.lon / D * R * 1000), y: Math.round(Math.log(Math.tan(Math.PI / 4 + p.lat / D / 2)) * R * 1000) }), text = new TextEncoder();
  class Writer {
    constructor() { this.a = []; }
    u(v) { v = Math.max(0, Math.round(v)); do { const c = v % 128; v = Math.floor(v / 128); this.a.push(v ? c + 128 : c); } while (v); return this; }
    s(v) { v = Math.round(v); return this.u(v < 0 ? -v * 2 - 1 : v * 2); }
    raw(b) { for (const x of b) this.a.push(x); return this; }
    str(t, max = 80) { const b = text.encode([...String(t)].slice(0, max).join('')); return this.u(b.length).raw(b); }
    tag(t) { return this.raw(text.encode(t)); }
    list(L) { let v = 0; this.u(L.length); for (const x of L) { this.s(x - v); v = x; } return this; }
  }
  // 区間の途中の点。曲線の頂点と、高さが変わる所。[{ x, y, radius(m), level }]
  function points(g, key, ends, smooth) {
    if (smooth && smooth.has(key)) return smooth.get(key).filter((p, i, L) => { const a = i ? L[i - 1] : ends[0], b = L[i + 1] || ends[1]; return p.radius > 0 || p.level !== a.level || p.level !== b.level; });
    const e = g.edges[key], sh = RA.trackShape(g, key), at = (p) => { const [lon, lat] = sh.proj.toLonLat(p); return mm({ lon, lat }); }, lv = (s) => Math.round(RA.edgeLevel(e, sh.len ? s / sh.len : 0)), out = [], used = new Set();
    for (const q of sh.segs) if (q.arc) { used.add(q.i); out.push({ s: (q.s0 + q.s1) / 2, ...at(sh.P[q.i]), radius: q.R, level: lv((q.s0 + q.s1) / 2) }); }
    for (let i = 1; i < sh.P.length - 1; i++) if (!used.has(i)) { const [lon, lat] = sh.proj.toLonLat(sh.P[i]), s = RA.locate(sh, { lon, lat }).s; out.push({ s, ...at(sh.P[i]), radius: 0, level: lv(s) }); } // ほぼまっすぐな点
    for (const [t] of e.lv || []) { const s = t * sh.len; if (s < 20 || s > sh.len - 20 || out.some((p) => Math.abs(p.s - s) < 20)) continue; const r = RA.trackPoint(sh, s); if (!r.q.arc) out.push({ s, ...at(r.p), radius: 0, level: lv(s) }); }
    out.sort((a, b) => a.s - b.s); for (const p of out) p.f = p.s / (sh.len || 1); return out.filter((p, i) => { const before = i ? out[i - 1] : ends[0], after = out[i + 1] || ends[1]; return p.radius > 0 || p.level !== before.level || p.level !== after.level || !onLine(before, p, after); });
  }
  const onLine = (a, p, b) => { const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1; return Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / l < 300; }; // 30cm未満のずれは、まっすぐとみなす
  // 駅の前後を丸めていない線路(路線を作るときに引いたもの)は、このゲームが描いている線形(alignment)から点を作る → Map(区間 → 点の列)
  function smoothed(g, lines) {
    const out = new Map(); for (const l of lines) {
      const S = stopsFor(l); if (S.slice(1).every((id, i) => { const k = RA.edgeKey(S[i], id, l.mode); return out.has(k) || g.edges[k].rad; })) continue; const al = RA.alignment(g, S, l.mode, l.cars * RA.vehicles[l.mode].carLength / 2 + 10), dir = (i) => { const a = al.pts[Math.max(0, i)], b = al.pts[Math.min(al.pts.length - 1, i + 1)], d = Math.hypot(b.x - a.x, b.z - a.z) || 1; return { x: (b.x - a.x) / d, z: (b.z - a.z) / d }; }, index = (s) => { let i = al.cum.findIndex((c) => c >= s - 1e-6); return i < 0 ? al.cum.length - 1 : i; }, at = (p) => { const [lon, lat] = al.proj.toLonLat(p); return mm({ lon, lat }); };
      S.slice(1).forEach((id, i) => {
        const key = RA.edgeKey(S[i], id, l.mode), e = g.edges[key]; if (out.has(key) || e.rad) return; const s0 = al.stationS[i], s1 = al.stationS[i + 1], fwd = S[i] < id, lv = (s) => { const t = (s - s0) / (s1 - s0 || 1); return Math.round(RA.edgeLevel(e, fwd ? t : 1 - t)); }, P = [];
        for (const c of al.curves) if (c.from >= s0 - 1 && c.to <= s1 + 1) { const a = index(c.from), b = index(c.to), u = dir(a - 1), v = dir(b), th = Math.acos(RA.clamp(u.x * v.x + u.z * v.z, -1, 1)); if (th < 0.004) continue; const k = c.radius * Math.tan(th / 2); P.push({ s: (c.from + c.to) / 2, ...at({ x: al.pts[a].x + u.x * k, z: al.pts[a].z + u.z * k }), radius: c.radius, level: lv((c.from + c.to) / 2) }); }
        for (const [t] of e.lv || []) { const s = s0 + (fwd ? t : 1 - t) * (s1 - s0); if (s < s0 + 20 || s > s1 - 20 || al.curves.some((c) => s > c.from - 5 && s < c.to + 5)) continue; const j = Math.max(1, index(s)), a = al.pts[j - 1], b = al.pts[j], q = (s - al.cum[j - 1]) / (al.cum[j] - al.cum[j - 1] || 1); P.push({ s, ...at({ x: a.x + (b.x - a.x) * q, z: a.z + (b.z - a.z) * q }), radius: 0, level: lv(s) }); }
        P.sort((a, b) => a.s - b.s); for (const p of P) { p.f = (p.s - s0) / (s1 - s0 || 1); if (!fwd) p.f = 1 - p.f; } const L = fwd ? P : P.reverse(); L.straight = l.cars * RA.vehicles[l.mode].carLength + 10; out.set(key, L);
      });
    } return out;
  }
  // 1つの駅に集まる線路を、向こうでの駅ごとに分ける → Map(駅 → [[区間, 何組目か], …])。
  // 向こうの駅は、まっすぐ通り抜ける1つの線路の上にある。通り抜ける路線がある線路どうしと、同じ種類・高さで向きがそろう線路どうしを同じ組にし、ほかは同じ名前の別の駅にする
  function split(g, lines, keys) {
    const at = new Map(), up = new Map(), id = (s, k) => s + '@' + k, root = (x) => { while (up.get(x) !== x) x = up.get(x); return x; }, join = (x, y) => { if (up.has(x) && up.has(y)) up.set(root(y), root(x)); }; for (const k of keys) { const q = RA.parseEdge(k); for (const s of [q.a, q.b]) { if (!at.has(s)) at.set(s, []); at.get(s).push(k); up.set(id(s, k), id(s, k)); } }
    for (const l of lines) { const S = stopsFor(l), key = (i) => RA.edgeKey(S[i], S[i + 1], l.mode); for (let i = 1; i < S.length - 1; i++) join(id(S[i], key(i - 1)), id(S[i], key(i))); if (RA.isLoop(S)) join(id(S[0], key(0)), id(S[0], key(S.length - 2))); }
    const out = new Map(); for (const [s, K] of at) { const node = RA.isNode(g, s), end = (k) => ({ m: RA.parseEdge(k).mode, v: Math.round(RA.edgeLevel(g.edges[k], RA.parseEdge(k).a === s ? 0 : 1)), d: RA.exitDir(g, s, k) }), E = K.map(end); for (let i = 1; i < K.length; i++) for (let j = 0; j < i; j++) if (node || (E[i].m === E[j].m && E[i].v === E[j].v && Math.abs(E[i].d.x * E[j].d.x + E[i].d.z * E[j].d.z) > 0.98)) join(id(s, K[j]), id(s, K[i])); const R = [...new Set(K.map((k) => root(id(s, k))))]; out.set(s, K.map((k) => [k, R.indexOf(root(id(s, k)))])); }
    return out;
  }
  // 線路・駅・路線 → { bytes: 線路網, stations, lines, edges, planned }。着工前のものは、向こうでも設計図になる
  const ASIDE = 14000, /* 同じ駅・同じ高さで分けた線路どうしを横に離す幅(mm)。重なると向こうで不通になる */ BUILT = 4, stopsFor = (l) => (l.builtStops.length > 1 ? l.builtStops : l.stops);
  RA.toTrainsworldTrack = function (g) {
    const lines = g.lines.filter((l) => stopsFor(l).length > 1 && g.edgeKeys(stopsFor(l), l.mode).every((k) => g.edges[k])), keys = Object.keys(g.edges), w = new Writer(), index = new Map(), nodes = [], smooth = smoothed(g, lines);
    const near = split(g, lines, keys), used = new Set(); for (const s of g.stations) for (const [k, n] of near.get(s.id) || []) { const id = s.id + '#' + n; const q = smooth.get(k), straight = Math.min(s.len || (q ? 420 : 120), q ? q.straight : 420); /* ホームの範囲は曲がっていないこと。曲線にかかると向こうで不通になる */ if (used.has(id)) { const n0 = index.get(id); index.set(s.id + '@' + k, n0); nodes[n0].len = Math.min(nodes[n0].len, straight); continue; } used.add(id); index.set(id, nodes.length); index.set(s.id + '@' + k, nodes.length); const level = Math.round(RA.edgeLevel(g.edges[k], RA.parseEdge(k).a === s.id ? 0 : 1)), same = nodes.filter((x) => x.s === s && x.level === level).length, push = same * ASIDE / Math.cos(s.lat / D), d = RA.exitDir(g, s.id, k), side = d.x > 0 || (d.x === 0 && d.z < 0) ? 1 : -1, at = mm(s), dx = Math.round(-d.z * side * push), dy = Math.round(-d.x * side * push); nodes.push({ x: at.x + dx, y: at.y + dy, dx, dy, level, s, len: straight }); } const nodeOf = (id, k) => index.get(id + '@' + k);
    w.tag('TWT6'); const base = new DataView(new ArrayBuffer(16)); base.setFloat64(0, BASE[0], true); base.setFloat64(8, BASE[1], true); w.raw(new Uint8Array(base.buffer)); w.u(0);
    let x = 0, y = 0; w.u(nodes.length); for (const n of nodes) { w.s(n.x - x).s(n.y - y).s(n.level); x = n.x; y = n.y; if (n.s.node) w.u(0); else w.u(2 + (n.s.built ? BUILT : 0)).u(Math.max(20, Math.floor(n.len / 10) * 10)).str(n.s.name); }
    const ahead = new Map(); for (const l of lines) stopsFor(l).slice(1).forEach((id, i) => { const k = RA.edgeKey(stopsFor(l)[i], id, l.mode); if (!ahead.has(k)) ahead.set(k, stopsFor(l)[i] < id); }); // 線路の始点と終点は、最初に通る路線の進む向きにそろえる。ばらばらだと、環状線が向こうで不通になる
    let a = 0; const at = new Map(); w.u(keys.length); keys.forEach((k, i) => { const q = RA.parseEdge(k), fwd = ahead.get(k) !== false, A0 = nodeOf(q.a, k), B0 = nodeOf(q.b, k), A = fwd ? A0 : B0, B = fwd ? B0 : A0, ends = [nodes[A0], nodes[B0]].map((n) => ({ ...n, x: n.x - n.dx, y: n.y - n.dy })), P0 = points(g, k, ends, smooth), P = fwd ? P0 : [...P0].reverse(); at.set(k, i); w.s(A - a).s(B - A).u(Math.min(2, RA.railCount(g.edges[k])) + (g.edges[k].built ? BUILT : 0) + (q.mode === 'tram' ? 512 : 0)).u(P.length); a = A; let px = nodes[A].x, py = nodes[A].y; for (const o of P) { const p = { ...o, x: Math.round(o.x + nodes[A0].dx * (1 - o.f) + nodes[B0].dx * o.f), y: Math.round(o.y + nodes[A0].dy * (1 - o.f) + nodes[B0].dy * o.f) }; w.s(p.x - px).s(p.y - py).u(p.radius * 1000).s(p.level); px = p.x; py = p.y; } });
    const trains = (l) => { const n = RA.timetable(g, l, stopsFor(l)); return l.periods ? l.periods.trains : [0, 1, 2, 3, 4].map((i) => (RA.service(n, [1, 2, 1, 2, 4][i] * l.headway).trains)); };
    w.u(lines.length); for (const l of lines) { const T = trains(l), P = new Set(l.pass || []), S = stopsFor(l), fit = Math.min(...S.filter((id) => !P.has(id)).map((id) => nodes[nodeOf(id, S.indexOf(id) ? RA.edgeKey(S[S.indexOf(id) - 1], id, l.mode) : RA.edgeKey(id, S[1], l.mode))].len)), cars = RA.clamp(Math.floor(fit / 20), 1, l.cars); w.str(l.name).u(parseInt(l.color.slice(1), 16)); for (const v of [0, 0, 0, 1, T[0], T[3], T[4], 300, 1800, cars]) w.u(v); w.list(S.map((id, i) => [id, nodeOf(id, i ? RA.edgeKey(S[i - 1], id, l.mode) : RA.edgeKey(id, S[1], l.mode))]).filter(([id], i) => !i || i === S.length - 1 || !P.has(id)).map((x) => x[1])); w.list(S.slice(1).map((id, i) => at.get(RA.edgeKey(S[i], id, l.mode)) * 2 + ((S[i] < id) === ahead.get(RA.edgeKey(S[i], id, l.mode)) ? 0 : 1))); }
    w.tag('LUI1').u(1).u(lines.length); for (const l of lines) w.str(l.symbol || l.name.slice(0, 1), 4);
    const head = (l) => (l.periods ? [l.periods.headway[0], l.periods.headway[3], l.periods.headway[4]] : [1, 2, 4].map((k) => Math.min(60, k * l.headway))); w.tag('LAU1').u(lines.length); lines.forEach((l, i) => { w.u(i); for (const h of head(l)) w.u(h * 60); });
    const groups = g.groups.filter((q) => lines.some((l) => l.group === q.id)); if (groups.length) { const m = lines.flatMap((l, i) => { const k = groups.findIndex((q) => q.id === l.group); return k < 0 ? [] : [[i, k + 1]]; }); w.tag('LGR1').u(m.length); for (const [i, k] of m) w.u(i).u(k); w.u(groups.length); groups.forEach((q, k) => w.u(k + 1).str(q.name)); }
    const named = nodes.map((n, i) => [i, n.s]).filter(([, s]) => !s.node); w.tag('LSN1').u(named.length); for (const [i, s] of named) w.u(i).str(s.name);
    return { bytes: Uint8Array.from(w.a), stations: new Set(named.map(([, s]) => s.id)).size, lines: lines.length, edges: keys.length, planned: keys.some((k) => !g.edges[k].built) || named.some(([, s]) => !s.built), many: keys.some((k) => RA.railCount(g.edges[k]) > 2), hsr: keys.some((k) => RA.parseEdge(k).mode === 'hsr'), slope: keys.some((k) => (g.edges[k].lv || []).some(([, v]) => Math.abs(v - Math.round(v)) > 0.05)), rails: keys.some((k) => g.edges[k].rails) || lines.some((l) => l.run) };
  };
  // 経営の状態 → 見出し
  RA.toTrainsworldHeader = function (g) {
    const first = g.stations[0] || g.city, back = Math.round(g.city.lon / 15) + 5, zone = back > 12 ? back - 24 : back; let clock = (g.time - zone * 60) * 60; while (clock < 0) clock += 86400;
    const day = Math.floor(clock / 86400) + 1, log = [...g.history.slice(-364), g.today], ledger = log.map((d, i) => ({ day: day - log.length + 1 + i, fares: d.revenue / YEN, running: d.upkeep / YEN, trains: 0, build: d.construction / YEN, rides: Math.round(d.riders) })).filter((d) => d.day > 0);
    const usd = (yen) => Math.round(yen / 150 * 1e4) / 1e4, F = g.fare, fares = { base: usd(F.base), perKm: usd(F.perKm), basis: 'usd' }; if (F.steps && F.steps.length) fares.nodes = [[0, usd(F.base)], ...F.steps.map((s) => [s.km, usd(g.farePer(s.km))]), [200, usd(g.farePer(200))]].filter((n, i, L) => !i || n[0] > L[i - 1][0]);
    const need = g.carsNeeded((l) => l.builtStops), cars = (m) => Math.max(g.fleet[m] || 0, need[m] || 0), near = CITY.map(([id, lon, lat]) => ({ id, d: RA.dist({ lon, lat }, first) })).sort((a, b) => a.d - b.d)[0];
    return { game: 'anitabuilder', format: 1, city: 'nyc', clock, cash: g.mode === 'normal' ? g.cash / YEN : 1e5, ...(g.loan ? { loan: g.loan / YEN } : {}), fleet: cars('rail') + cars('metro') + cars('hsr'), fleetTram: cars('tram'), ledger, fares, mode: g.mode === 'normal' ? 'normal' : 'sandbox', ...(near.d < 90 ? { start: near.id, opened: [near.id] } : {}) };
  };
  // → { file: Blob, …線路網の内訳 }
  RA.toTrainsworld = async function (g) {
    const T = RA.toTrainsworldTrack(g), head = text.encode(JSON.stringify(RA.toTrainsworldHeader(g))), all = new Uint8Array(8 + head.length + T.bytes.length); all.set(text.encode('TWG1')); new DataView(all.buffer).setUint32(4, head.length, true); all.set(head, 8); all.set(T.bytes, 8 + head.length);
    return { ...T, file: new Blob([await new Response(new Blob([all]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()], { type: 'application/gzip' }) };
  };
})(window.RA = window.RA || {});
