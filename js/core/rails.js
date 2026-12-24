// 線路1本ずつの管理。区間(edges[])は線路の束で、その中の1本ずつを rails[] で持つ。
//   e.tracks = 本数、e.rails[i] = { dir, vmax }(省略可)。i は、駅IDの小さい側(a)から大きい側(b)を見て、左から 0,1,2…
//   dir: 1=a→b だけ、2=b→a だけ、3=両方向。なければ「おまかせ」(路線の走り方で決まる)。vmax: その線路だけの制限(km/h)
//   路線がどの線路を走るかは line.run['駅>駅'](進む向きに見て左から何本目か)。ここの関数は、線路の番号に直して扱う
(function (RA) {
  const ops = RA.gameOps, count = (e) => (e && e.tracks) || 2, need = (x, y) => (x < y ? 1 : 2), flipDir = (d) => (d === 1 ? 2 : d === 2 ? 1 : d);
  RA.railCount = count; RA.rail = (e, i) => (e.rails && e.rails[i]) || {};
  RA.flipRails = (rails) => rails.map((r) => (r.dir ? { ...r, dir: flipDir(r.dir) } : { ...r })).reverse();
  RA.sizeRails = function (e) { if (!e.rails) return; const n = count(e); while (e.rails.length < n) e.rails.push({}); e.rails.length = n; if (e.rails.every((r) => !r.dir && !r.vmax)) delete e.rails; };
  const pairs = (l) => { const m = new Map(); for (const S of [l.stops, l.builtStops]) S.forEach((b, i) => { if (i && !m.has(S[i - 1] + '>' + b) && !m.has(b + '>' + S[i - 1])) m.set(S[i - 1] + '>' + b, [S[i - 1], b]); }); return [...m.values()]; };
  const ways = (l) => pairs(l).flatMap(([x, y]) => (l.oneWay && RA.isLoop(l.stops) ? [[x, y, false]] : [[x, y, false], [y, x, true]]));
  // 路線 l が x から y へ進むときに走る線路の番号
  RA.railOf = function (g, l, x, y, back) { if (back === undefined) back = !pairs(l).some(([a, b]) => a === x && b === y); const n = count(g.edges[RA.edgeKey(x, y, l.mode)]); return n < 2 ? 0 : +RA.trackOf(g, l, x, y, back).id.split('#')[1]; };
  const put = (g, l, x, y, i) => { const n = count(g.edges[RA.edgeKey(x, y, l.mode)]); l.run[x + '>' + y] = x < y ? i : n - 1 - i; };
  const usersOf = (g, key) => { const k = RA.parseEdge(key); return g.lines.filter((l) => l.mode === k.mode && pairs(l).some(([x, y]) => RA.edgeKey(x, y, l.mode) === key)); };
  // 「内側から何番目」で走っていた路線を、線路の番号で決める形に直す(走る線路は変わらない)
  const pin = (g, l) => { const W = ways(l).map(([x, y, back]) => [x, y, RA.railOf(g, l, x, y, back)]); l.run = { ...(l.run || {}) }; for (const [x, y, i] of W) put(g, l, x, y, i); delete l.lane; delete l.pair; };
  // どの線路を、どの路線が、どちら向きに走るか → Map('区間#番号' → [{ line, dirs }])
  RA.railUse = function (g) { const m = new Map(); for (const l of g.lines) for (const [x, y, back] of ways(l)) { const key = RA.edgeKey(x, y, l.mode); if (!g.edges[key]) continue; const id = key + '#' + RA.railOf(g, l, x, y, back); if (!m.has(id)) m.set(id, []); const u = m.get(id), q = u.find((o) => o.line === l); if (q) q.dirs |= need(x, y); else u.push({ line: l, dirs: need(x, y) }); } return m; };
  // 路線が走る線路の制限(行きと帰りの低いほう)。なければ undefined
  RA.railVmax = function (g, l, x, y) { const e = g.edges[RA.edgeKey(x, y, l.mode)]; if (!e || !e.rails) return undefined; const v = [RA.railOf(g, l, x, y), RA.railOf(g, l, y, x)].map((i) => RA.rail(e, i).vmax || Infinity), m = Math.min(...v); return m < Infinity ? m : undefined; };
  const free = (e, i, d) => { const q = RA.rail(e, i).dir; return !q || !!(q & d); };
  const nearest = (e, from, d) => { let best = -1; for (let i = 0; i < count(e); i++) if (free(e, i, d) && (best < 0 || Math.abs(i - from) < Math.abs(best - from))) best = i; return best; };
  // 線路の向きに合わない路線を、近くの走れる線路へ移す。移せなければ理由を返す
  RA.fixRails = function (g) {
    if (!Object.values(g.edges).some((e) => e.rails && e.rails.some((r) => r.dir === 1 || r.dir === 2))) return null; const moved = new Set();
    for (const l of g.lines) for (const [x, y, back] of ways(l)) {
      const key = RA.edgeKey(x, y, l.mode), e = g.edges[key]; if (!e || !e.rails) continue; const i = RA.railOf(g, l, x, y, back), d = need(x, y); if (free(e, i, d)) continue; const j = nearest(e, i, d);
      if (j < 0) return `「${l.name}」が ${g.station(x).name} から ${g.station(y).name} へ走れる線路がありません(線路の向きが逆です)`; pin(g, l); put(g, l, x, y, j); moved.add(key);
    }
    for (const k of moved) fitStations(g, k); return null;
  };
  // 読み込んだ記録で、向きと走り方が合わない線路は両方向とみなす
  RA.relaxRails = function (g) { for (const l of g.lines) for (const [x, y, back] of ways(l)) { const e = g.edges[RA.edgeKey(x, y, l.mode)]; if (!e || !e.rails) continue; const i = RA.railOf(g, l, x, y, back); if (!free(e, i, need(x, y))) e.rails[i] = { ...e.rails[i], dir: 3 }; } };

  // 区間の両端の駅の番線を、走る線路に合わせる。自分で形を決めた駅は変えない(l.fit = ここで決めた駅)
  function fitStations(g, key) {
    const k = RA.parseEdge(key);
    for (const id of [k.a, k.b]) {
      if (RA.isNode(g, id)) continue; const L = g.lines.filter((l) => l.mode === k.mode && l.run && l.stops.includes(id) && !(l.layouts && l.layouts[id] && !(l.fit && l.fit[id]))); if (!L.length) continue;
      const at = (l) => { const S = RA.isLoop(l.stops) ? l.stops.slice(0, -1) : l.stops, i = S.indexOf(id), loop = RA.isLoop(l.stops); return { l, prev: i ? S[i - 1] : loop ? S[S.length - 1] : undefined, next: i < S.length - 1 ? S[i + 1] : loop ? S[0] : undefined }; }, A = L.map(at), nOf = (q) => Math.max(...[q.prev, q.next].filter((x) => x !== undefined).map((x) => count(g.edges[RA.edgeKey(id, x, k.mode)]))), M = Math.max(...A.map(nOf)), own = RA.ownIndex(M), f = A[0], used = new Set();
      for (const q of A) { // 路線の向きに見た番号
        const [x, y] = q.prev !== undefined ? [q.prev, id] : [id, q.next], e = g.edges[RA.edgeKey(x, y, k.mode)], n = count(e), v = (i) => RA.clamp((x < y ? i : n - 1 - i) - RA.ownIndex(n) + own, 0, M - 1); q.out = v(RA.railOf(g, q.l, x, y, false)); q.back = q.l.oneWay ? q.out : v(RA.railOf(g, q.l, y, x, true));
        q.same = q === f || (q.prev !== undefined && q.prev === f.prev) || (q.next !== undefined && q.next === f.next); q.turn = !q.same && ((q.prev !== undefined && q.prev === f.next) || (q.next !== undefined && q.next === f.prev)); if ((q.same || q.turn) && !(q.l.pass || []).includes(id)) for (const i of [q.out, q.back]) used.add(q.same ? i : M - 1 - i);
      }
      const t = M > 2 && used.size ? RA.platformsFor(M, used) : RA.defaultLayout(M);
      for (const q of A) if (q.same || q.turn) { const l = q.l; l.layouts = { ...(l.layouts || {}) }; l.plat = { ...(l.plat || {}) }; l.fit = { ...(l.fit || {}), [id]: 1 }; if (M > 2) l.layouts[id] = q.same ? t : [...t].reverse().join(''); else delete l.layouts[id]; l.plat[id] = { out: q.out, back: q.back }; }
    }
  }
  const price = (g, keys) => keys.reduce((s, k) => s + (g.edges[k] && g.edges[k].built ? RA.trackCost(g, k) : 0), 0), bill = (g, cost) => (cost > 0 && !g.pay(cost) ? '資金が足りません(' + RA.money(cost) + ')' : undefined);
  const removeOne = (g, key, i) => {
    const e = g.edges[key], L = usersOf(g, key), k = RA.parseEdge(key), was = L.map((l) => { pin(g, l); return ways(l).filter(([x, y]) => RA.edgeKey(x, y, l.mode) === key).map(([x, y, back]) => [x, y, RA.railOf(g, l, x, y, back)]); }), rest = count(e) - 1;
    e.tracks = rest; if (e.rails) { e.rails.splice(i, 1); RA.sizeRails(e); } if (e.cross) { e.cross = e.cross.filter((c) => c.a !== i && c.b !== i).map((c) => ({ ...c, a: c.a > i ? c.a - 1 : c.a, b: c.b > i ? c.b - 1 : c.b })); if (!e.cross.length) delete e.cross; }
    L.forEach((l, n) => { for (const [x, y, r] of was[n]) { const j = r > i ? r - 1 : Math.min(r, rest - 1), m = nearest(e, j, need(x, y)); put(g, l, x, y, m < 0 ? j : m); } }); void k;
  };
  Object.assign(ops, {
    // 区間に線路を1本足す。at = 足したあとの番号(0=左端、本数=右端)
    addRail(g, { key, at }) {
      const e = g.edges[key]; if (!e) return 'その線路は、もうありません'; const n = count(e); if (n >= 16) return '線路は16本までです'; at = RA.clamp(Math.round(+at) || 0, 0, n); const was = price(g, [key]), L = usersOf(g, key), R = L.map((l) => { pin(g, l); return ways(l).filter(([x, y]) => RA.edgeKey(x, y, l.mode) === key).map(([x, y, back]) => [x, y, RA.railOf(g, l, x, y, back)]); });
      e.tracks = n + 1; if (e.rails) e.rails.splice(at, 0, {}); if (e.cross) e.cross = e.cross.map((c) => ({ ...c, a: c.a >= at ? c.a + 1 : c.a, b: c.b >= at ? c.b + 1 : c.b })); L.forEach((l, i) => { for (const [x, y, r] of R[i]) put(g, l, x, y, r >= at ? r + 1 : r); }); fitStations(g, key); g.lastRail = at; return bill(g, price(g, [key]) - was);
    },
    // 線路を1本単位で消す。rails = { 区間: [番号] }。keys と stations は、区間と駅をまるごと
    dropRails(g, { keys = [], stations = [], rails = {} }) {
      const whole = new Set(keys.filter((k) => !rails[k])); for (const k in rails) { const e = g.edges[k]; if (!e) continue; const R = [...new Set(rails[k])].filter((i) => i >= 0 && i < count(e)).sort((a, b) => b - a); if (R.length >= count(e)) { whole.add(k); continue; } for (const i of R) removeOne(g, k, i); }
      for (const k in rails) if (g.edges[k] && !whole.has(k)) fitStations(g, k); if (whole.size || stations.length) return ops.dropTracks(g, { keys: [...whole], stations }); g.editNote = '';
    },
    // 線路1本ずつの向きと制限
    setRails(g, { rails, dir, vmax }) {
      for (const k in rails) { const e = g.edges[k]; if (!e) continue; const m = RA.vehicles[RA.parseEdge(k).mode].maxKmh; e.rails = e.rails ? e.rails.map((r) => ({ ...r })) : []; while (e.rails.length < count(e)) e.rails.push({}); for (const i of rails[k]) { const r = e.rails[i]; if (!r) continue; const d = typeof dir === 'object' && dir ? dir[k] : dir; if (d !== undefined) { if ([1, 2, 3].includes(+d)) r.dir = +d; else delete r.dir; } if (vmax !== undefined) { if (vmax) r.vmax = RA.clamp(Math.round(+vmax / 5) * 5, 25, m); else delete r.vmax; } } RA.sizeRails(e); }
    },
    // 路線が走る線路を選ぶ。from から to へ進むとき、番号 rail の線路を通る
    lineRail(g, { id, from, to, rail }) {
      const l = g.line(id), key = RA.edgeKey(from, to, l.mode), e = g.edges[key]; rail = Math.round(+rail); if (!e || !(rail >= 0 && rail < count(e))) return 'その線路は、もうありません'; if (!free(e, rail, need(from, to))) return 'この線路は、逆向きの一方通行です';
      pin(g, l); put(g, l, from, to, rail); fitStations(g, key);
    },
  });
  // 端から順につながる区間の列に、同じ向きを付ける → Map(区間 → true: 小さい駅から大きい駅へ進む)。枝分かれしていれば null
  RA.orientKeys = function (keys) {
    const P = keys.map((k) => ({ k, ...RA.parseEdge(k) })), deg = new Map(); for (const p of P) for (const x of [p.a, p.b]) deg.set(x, (deg.get(x) || 0) + 1); if ([...deg.values()].some((n) => n > 2)) return null;
    const ends = [...deg].filter(([, n]) => n === 1).map(([x]) => x), out = new Map(); let at = ends.length ? Math.min(...ends) : P[0].a; const left = new Set(P); while (left.size) { const p = [...left].find((q) => q.a === at || q.b === at); if (!p) return null; left.delete(p); out.set(p.k, p.a === at); at = p.a === at ? p.b : p.a; } return out;
  };
  // 1本の線路を、分岐点まで先へたどる → { 区間: [番号] }
  RA.railRun = function (g, key, rail) {
    const O = RA.orientKeys(RA.trackRun(g, key)), out = {}; if (!O) return { [key]: [rail] }; const side = (k, i) => (O.get(k) ? i : count(g.edges[k]) - 1 - i), n0 = count(g.edges[key]), i0 = side(key, rail) - RA.ownIndex(n0);
    for (const k of O.keys()) { const n = count(g.edges[k]), i = i0 + RA.ownIndex(n); if (i >= 0 && i < n) out[k] = [side(k, i)]; } return out;
  };

  // --- 実際の並び(m)。駅の中ではホームの分だけ広がる。地図の拡大表示と、列車の位置に使う
  // 駅の断面を、区間 key の向き(a→b)に見た形で返す → { off(i): 番号 i の線路の位置, extra: [区間につながらない駅の線路], plats: [[左,右]], half }
  const stationForm = function (g, id, key) {
    const k = RA.parseEdge(key), s = g.station(id), e = g.edges[key], n = count(e); if (s.node) return null; let form = null;
    for (const l of g.lines) { if (l.mode !== k.mode) continue; const i = l.stops.findIndex((x, j) => (x === k.a && l.stops[j + 1] === k.b) || (x === k.b && l.stops[j + 1] === k.a)); if (i < 0) continue; const j = l.stops[i] === id ? i : i + 1, lay = l.layouts && l.layouts[id]; const near = [l.stops[j - 1], l.stops[j + 1]].filter((x) => x !== undefined).map((x) => count(g.edges[RA.edgeKey(id, x, l.mode)])); form = { t: lay || RA.defaultLayout(Math.max(...near)), same: l.stops[i] === k.a }; if (lay) break; }
    if (!form) form = { t: RA.defaultLayout(Math.max(...RA.edgesAt(g, id, k.mode).map((x) => count(g.edges[x])))), same: true };
    const sh = RA.layoutShape(form.t, Math.max(3.8, e.spacing || 3.8)), M = sh.n, mid = (sh.offs[0] + sh.offs[M - 1]) / 2, sg = form.same ? 1 : -1, j = (i) => RA.clamp((form.same ? i : n - 1 - i) - RA.ownIndex(n) + RA.ownIndex(M), 0, M - 1), hit = new Set(Array.from({ length: n }, (_, i) => j(i)));
    return { off: (i) => sg * (sh.offs[j(i)] - mid), extra: sh.offs.map((x, m) => (hit.has(m) ? null : sg * (x - mid))).filter((x) => x !== null), plats: sh.platforms.map((p) => [sg * (p.l - mid), sg * (p.r - mid)].sort((a, b) => a - b)), half: (s.len || 160) / 2 };
  };
  RA.railForm = function (g, key) {
    const e = g.edges[key], k = RA.parseEdge(key), sh = RA.trackShape(g, key), n = count(e), gap = Math.max(3.8, e.spacing || 3.8), L = sh.len, A = stationForm(g, k.a, key), B = stationForm(g, k.b, key), cap = (F) => (F ? Math.min(F.half, L * 0.45) : 0), ha = cap(A), hb = cap(B), th = Math.min(160, Math.max(5, (L - ha - hb) * 0.3)), soft = (u) => RA.smooth(RA.clamp(u, 0, 1));
    const off = (i, s) => { const base = (i - (n - 1) / 2) * gap; let v = base; if (A) v += (A.off(i) - base) * soft(1 - (s - ha) / th); if (B) v += (B.off(i) - base) * soft(1 - (L - hb - s) / th); return v; };
    return { sh, n, L, A, B, ha, hb, th, off };
  };
  RA.beside = (sh, s, d) => { const r = RA.trackPoint(sh, s); return sh.proj.toLonLat({ x: r.p.x - r.h.z * d, z: r.p.z + r.h.x * d }); }; // 線路の中心から、右へ d(m)ずれた所
  const steps = (F, a, b) => { const S = [a]; const cuts = new Set([F.ha, F.ha + F.th, F.L - F.hb, F.L - F.hb - F.th]); for (const q of F.sh.segs) { if (q.arc) for (let i = 0, m = Math.max(2, Math.ceil(Math.abs(q.th) / 0.05)); i <= m; i++) cuts.add(q.s0 + (q.s1 - q.s0) * i / m); else cuts.add(q.s1); } for (const [x, y] of [[F.ha, F.ha + F.th], [F.L - F.hb - F.th, F.L - F.hb]]) for (let i = 1; i < 8; i++) cuts.add(x + (y - x) * i / 8); for (const s of [...cuts].sort((x, y) => x - y)) if (s > S[S.length - 1] + 0.5 && s < b - 0.5) S.push(s); S.push(b); return S; };
  RA.railLine = (F, i) => steps(F, 0, F.L).map((s) => RA.beside(F.sh, s, F.off(i, s)));
  // 駅のホーム(区間の側の半分ずつ)と、駅だけにある線路 → { plats: [輪郭], tracks: [線] }
  RA.stationDraw = function (F) {
    const plats = [], tracks = []; for (const [S, near] of [[F.A, true], [F.B, false]]) { if (!S) continue; const h = near ? F.ha : F.hb, at = (d) => (near ? d : F.L - d), U = steps(F, near ? 0 : F.L - h, near ? h : F.L); for (const [l, r] of S.plats) { const P = [...U.map((s) => RA.beside(F.sh, s, l)), ...[...U].reverse().map((s) => RA.beside(F.sh, s, r))]; plats.push([...P, P[0]]); }
      for (const x of S.extra) { let i = 0; for (let j = 1; j < F.n; j++) if (Math.abs(S.off(j) - x) < Math.abs(S.off(i) - x)) i = j; const T = []; for (let q = 0; q <= 12; q++) { const s = at(q < 4 ? h * q / 4 : h + F.th * (q - 4) / 8 * 0.8), u = RA.smooth(RA.clamp((q - 4) / 8, 0, 1)); T.push(RA.beside(F.sh, s, x * (1 - u) + F.off(i, s) * u)); } tracks.push(T); } }
    return { plats, tracks };
  };
})(window.RA = window.RA || {});
