// 軌道の配置。路線の各地点に「何本の軌道が、どこに、どんなホームと並ぶか」を決める。
// 軌道は番号 r で呼ぶ: 0=標準で走る軌道(左半分の一番内側)、負=その左、正=その右(+1 が標準の対向線)。
// 駅の断面は 'PTTP' のような文字列(P=ホーム, T=線路、左から順)。区間と駅で本数が違えば、駅の前後で分かれる・合わさる。
(function (RA) {
  const GAP = 3.8, FACE = 1.62, ISLAND = 8, SIDE = 4.58, THROAT = 160;
  RA.ownIndex = (n) => Math.ceil(n / 2) - 1;
  RA.defaultLayout = (n) => { const l = RA.ownIndex(n), r = n - 2 - l; return n === 1 ? 'PT' : 'T'.repeat(l) + 'PTTP' + 'T'.repeat(r); };
  RA.layoutTracks = (s) => (s.match(/T/g) || []).length;
  // 使える断面か。直せるところは直す(ホームの連続は1つに)。だめなら理由
  RA.checkLayout = (s) => { s = String(s).toUpperCase().replace(/[^PT]/g, '').replace(/P+/g, 'P'); const n = RA.layoutTracks(s); return !s.includes('P') ? { error: 'ホームが1つは必要です' } : n < 1 ? { error: '線路が1本は必要です' } : n > 16 ? { error: '線路は16本までです' } : { layout: s }; };
  // 断面 → 軌道の位置とホーム。標準の軌道を 0 とする
  RA.layoutShape = function (layout, gap = GAP) {
    const pos = [], raw = []; let x = 0, last = null;
    [...layout].forEach((c, i) => {
      if (c === 'T') { if (last === 'T') x += gap; else if (last === 'P') x += FACE; pos.push(x); last = 'T'; }
      else { const L = pos.length > 0, R = layout.includes('T', i + 1), w = L && R ? ISLAND : SIDE; if (last === 'T') x += FACE; raw.push({ l: x, r: x + w, left: L ? pos.length - 1 : null, right: R ? pos.length : null }); x += w; last = 'P'; }
    });
    const own = RA.ownIndex(pos.length), o = pos[own];
    return { n: pos.length, own, offs: pos.map((p) => p - o), platforms: raw.map((p) => ({ l: p.l - o, r: p.r - o, left: p.left, right: p.right })) };
  };
  // 線路ごとの、ホームのある側 [[何本目か, 1=左・2=右], ...] → 断面。使えなければ null
  RA.platformsOf = function (n, faces) {
    if (!faces || !faces.length || n < 1) return null; const at = new Set(); for (const [t, side] of faces) { if (t >= n) return null; at.add(side === 1 ? t : t + 1); } let s = ''; for (let i = 0; i <= n; i++) s += (at.has(i) ? 'P' : '') + (i < n ? 'T' : ''); return s;
  };
  // 停まる線路 used(左から何本目か)にだけホームが面する断面。となり合う2本が停まるなら、その間の島式にする
  RA.platformsFor = function (n, used) {
    if (n < 2) return 'PT'; if (n === 2) return 'PTTP'; const at = new Array(n + 1).fill(false); // at[i] = i 本目の左にホームがあるか
    for (let i = 0; i < n; i++) { if (!used.has(i) || at[i]) continue; if (i + 1 < n && used.has(i + 1)) { at[i + 1] = true; i++; } else if (i === 0) at[0] = true; else if (i === n - 1) at[n] = true; else at[used.has(i - 1) ? i : i + 1] = true; }
    let s = ''; for (let i = 0; i <= n; i++) s += (at[i] ? 'P' : '') + (i < n ? 'T' : ''); return s.includes('P') ? s : RA.defaultLayout(n);
  };
  RA.hasFace = (shape, i) => shape.platforms.some((p) => p.left === i || p.right === i);
  const mirror = (s) => [...s].reverse().join('');

  // Trainsworld から読み込んだ駅のホームを、列車が停まる線路に合わせて付け直す(以前の読み方で保存したゲーム用)
  RA.fixPlatforms = function (game) {
    const old = new Set(['TPTTPT', 'TTPTTP', 'PTTPTT', 'PTTPTTP', 'TTPTT']), way = (l, i) => { const a = game.station(l.stops[Math.max(0, i - 1)]), b = game.station(l.stops[Math.min(l.stops.length - 1, i + 1)]); return [(b.lon - a.lon) * Math.cos(a.lat * Math.PI / 180), b.lat - a.lat]; }, at = new Map(); let n = 0;
    for (const l of game.lines) if (l.run || l.plat) l.stops.forEach((id, i) => { const t = l.layouts && l.layouts[id], p = l.plat && l.plat[id]; if (!t || !old.has(t) || !p || (l.pass || []).includes(id)) return; if (!at.has(id)) at.set(id, []); const list = at.get(id); if (!list.some((q) => q.l === l)) list.push({ l, i, p, w: way(l, i), n: RA.layoutTracks(t) }); });
    for (const [id, list] of at) for (const me of list) {
      const used = new Set(); for (const o of list) { if (o.n !== me.n) continue; const same = o.w[0] * me.w[0] + o.w[1] * me.w[1] >= 0; for (const v of [o.p.out, o.p.back]) if (v !== undefined) used.add(same ? v : me.n - 1 - v); }
      const t = RA.platformsFor(me.n, used); if (used.size && t !== me.l.layouts[id]) { me.l.layouts[id] = t; n++; }
    }
    return n;
  };
  // 駅の先で別の路線が分かれていくとき、その相手。side: 1=先の側, 0=手前の側
  // → [{ line, next, tracks: 相手だけが使う駅の線路(進む向きに見て左から) }]
  RA.branchesAt = function (game, line, stops, i, side, n) {
    const id = stops[i], next = side ? stops[i + 1] : stops[i - 1], out = []; if (next === undefined) return out; const here = game.station(id), k = RA.edgeKey(id, next, line.mode), ang = (x) => { const e = game.edges[RA.edgeKey(id, x, line.mode)], v = e && e.via && e.via.length ? (id < x ? e.via[0] : e.via[e.via.length - 1]) : null, s = game.station(x), q = v ? { lon: v[0], lat: v[1] } : s, c = Math.cos(here.lat * Math.PI / 180); return Math.atan2((q.lon - here.lon) * c, q.lat - here.lat); }, a0 = ang(next);
    for (const o of game.lines) {
      if (o.id === line.id || o.mode !== line.mode) continue; const p = o.plat && o.plat[id]; if (!p || p.out === undefined || p.back === undefined) continue;
      o.stops.forEach((x, j) => { if (x !== id) return; for (const d of [1, -1]) { const y = o.stops[j + d]; if (y === undefined || RA.edgeKey(id, y, o.mode) === k || Math.cos(ang(y) - a0) < 0.5) continue; const same = (d > 0) === !!side; out.push({ line: o, next: y, tracks: [p.out, p.back].map((t) => (same ? t : n - 1 - t)) }); } });
    }
    return out;
  };

  RA.TrackPlan = class {
    constructor(route, game, line, stops, reverse) {
      const S = this.stations = route.all, E = stops.slice(1).map((id, i) => game.edges[RA.edgeKey(stops[i], id, line.mode)]);
      this.end = route.length;
      this.segs = E.map((e, i) => { const n = RA.clamp(Math.round(e.tracks || 2), 1, 16); return { n, own: RA.ownIndex(n), gap: Math.max(GAP, +e.spacing || GAP), edge: e, along: stops[i] < stops[i + 1] }; });
      this.shapes = stops.map((id, i) => {
        const near = [this.segs[i - 1], this.segs[i]].filter(Boolean), most = Math.max(...near.map((q) => q.n)); if (S[i].node) return RA.layoutShape('T'.repeat(most), Math.max(...near.map((q) => q.gap))); const l = (line.layouts && line.layouts[id]) || RA.defaultLayout(most);
        return RA.layoutShape(reverse ? mirror(l) : l);
      });
      // 線路別(隣どうしの2本が上り・下り)か、方向別(左半分が同じ向き)か
      const pair = !!line.pair; this.pair = pair;
      const lane = (n, own) => { if (n < 2) return 0; const i = RA.clamp(own + (line.lane || 0), 0, n - 2); return (reverse ? n - 2 - i : i) - own; };
      // run: 区間と向きごとの走る線路 {'駅>駅': 進む向きに見て左から何本目か}。Trainsworld から読み込んだ路線が持つ
      const run = line.run || null, inRun = (q, k) => { const v = run[k]; return v === undefined ? null : RA.clamp(v, 0, q.n - 1); }; this.free = !line.lane && !run;
      this.segs.forEach((q, i) => {
        q.lane = pair ? lane(q.n, q.own) : RA.clamp(line.lane || 0, -q.own, 0); q.opp = Math.min(pair ? q.lane + 1 : 1, q.n - 1 - q.own);
        if (run) { const u = inRun(q, stops[i] + '>' + stops[i + 1]), v = inRun(q, stops[i + 1] + '>' + stops[i]); q.lane = u === null ? 0 : u - q.own; q.opp = v === null ? Math.min(1, q.n - 1 - q.own) : q.n - 1 - v - q.own; }
      });
      this.at = stops.map((id, i) => { // 駅で通る軌道(番線)
        const sh = this.shapes[i], near = (this.segs[i - 1] || this.segs[i]).lane, set = line.plat && line.plat[id], pick = set && (reverse ? set.back : set.out);
        if (pick !== undefined && pick !== null && pick < sh.n) return (reverse ? sh.n - 1 - pick : pick) - sh.own;
        const c = RA.clamp(near, -sh.own, sh.n - 1 - sh.own); if (S[i].pass) return c;
        const ok = []; for (let k = 0; k < sh.n; k++) if (RA.hasFace(sh, k) && (pair || k <= sh.own)) ok.push(k - sh.own);
        return ok.length ? ok.sort((a, b) => Math.abs(a - c) - Math.abs(b - c))[0] : c;
      });
      this.atOpp = stops.map((id, i) => { // 対向列車の番線
        const sh = this.shapes[i], near = this.segs[i - 1] || this.segs[i], set = line.plat && line.plat[id], pick = set && (reverse ? set.out : set.back), hi = sh.n - 1 - sh.own;
        if (pick !== undefined && pick !== null && pick < sh.n) return (reverse ? sh.n - 1 - pick : pick) - sh.own;
        if (pair) return Math.min(this.at[i] + 1, hi); const c = RA.clamp(near.opp, -sh.own, hi), ok = []; for (let k = 0; k < sh.n; k++) if (RA.hasFace(sh, k) && k - sh.own > 0) ok.push(k - sh.own);
        return ok.length && !S[i].pass ? ok.sort((x, y) => Math.abs(x - c) - Math.abs(y - c))[0] : c;
      });
      // 駅の前後で広がる・すぼまる長さ
      S.forEach((st, i) => { const room = (j) => (S[j] ? Math.abs((j > i ? S[j].from - st.to : st.from - S[j].to)) : 0); st.throatA = i ? Math.min(THROAT, Math.max(5, room(i - 1) * 0.3)) : 0; st.throatB = i < S.length - 1 ? Math.min(THROAT, Math.max(5, room(i + 1) * 0.3)) : 0; });
      // 線路別で駅と区間の本数が違うとき、自分の線路どうしがつながるように番号をずらす [区間の始まり側, 終わり側]
      this.shift = this.segs.map((q, i) => [i, i + 1].map((k) => ((pair || run) && this.shapes[k].n !== q.n ? this.at[k] - q.lane : 0)));
      // 駅より先の区間のほうが本数が少なく、余った線路が別の路線へ分かれていくなら、自分の線路へは合流させない(away)
      this.away = []; if (run || line.plat) this.segs.forEach((q, i) => [[i, 1], [i + 1, 0]].forEach(([k, side]) => {
        const sh = this.shapes[k]; if (sh.n <= q.n) return; const mine = new Set([this.at[k], this.atOpp[k]].map((r) => r + sh.own)); let best = null; for (const w of RA.branchesAt(game, line, stops, k, side, sh.n)) { const t = w.tracks.filter((x) => !mine.has(x)); if (t.length === 2 && (!best || t.length > best.tracks.length)) best = { ...w, tracks: t }; }
        if (best) { const mid = (a) => a.reduce((x, y) => x + sh.offs[y], 0) / a.length, e = game.edges[RA.edgeKey(stops[k], best.next, line.mode)], m = (e && e.tracks) || 2; this.away.push({ k, side, line: best.line, tracks: new Set(best.tracks), sign: Math.sign(Math.round(mid([...mine]) - mid(best.tracks))), // 0 = 内側と外側に分かれている(左右は線形で決める)
          wide: (m - 1) * GAP / 2 }); }
      }));
      this.links = []; this._path(); this._extra(line, reverse); this._pieces();
    }
    segAt(s) { const S = this.stations; let i = 0; while (i < S.length - 2 && s > S[i + 1].c) i++; return i; }
    // 駅の影響の強さ u(1=駅の中, 0=駅間)と、その駅
    _near(s, seg) {
      const S = this.stations, i = seg === undefined ? this.segAt(s) : seg, a = S[i], b = S[i + 1], q = this.segs[i];
      if (s <= a.to || !b) return { q, k: i, u: 1 }; if (s >= b.from) return { q, k: i + 1, u: 1 };
      const ua = 1 - (s - a.to) / a.throatB, ub = 1 - (b.from - s) / b.throatA;
      return ua > 0 ? { q, k: i, u: RA.smooth(ua) } : ub > 0 ? { q, k: i + 1, u: RA.smooth(ub) } : { q, k: -1, u: 0 };
    }
    // 軌道 r の位置(標準の軌道の線形から右へ)
    // i を渡すと、区間 i での番号として読む(駅の前後の広がりで使う)
    offset(r, s, i) {
      const { q, k, u } = this._near(s, i), seg = RA.clamp(r, -q.own, q.n - 1 - q.own) * q.gap; if (!u) return seg;
      const sh = this.shapes[k], st = sh.offs[RA.clamp(r + (i === undefined ? 0 : this.shift[i][k - i]) + sh.own, 0, sh.n - 1)]; return seg + (st - seg) * u;
    }
    // 軌道の番号の列(駅 at、区間 lanes)から、走る道すじを作る。違う軌道へ移る所に渡り線を置く
    _way(at, lanes) {
      const S = this.stations, way = { at, segs: [], links: [] }, free = this.free;
      this.segs.forEach((q, i) => {
        const a = S[i], b = S[i + 1], fit = (r) => RA.clamp(r, -q.own, q.n - 1 - q.own), from = fit(at[i] - this.shift[i][0]), to = fit(at[i + 1] - this.shift[i][1]), lane = lanes[i], x0 = a.to + a.throatB, x1 = b.from - b.throatA, room = x1 - x0, len = (d) => Math.min(Math.max(70, 22 * d * q.gap), 220, room * 0.45);
        const keep = free && from === to, mid = !keep && (from === lane || to === lane || (room > 900 && !this.pair)) ? lane : from; // 両端が同じ番線ならそのまま走る
        if (from !== mid) way.links.push({ s0: x0 + 5, s1: x0 + 5 + len(Math.abs(mid - from)), a: from, b: mid });
        if (mid !== to) way.links.push({ s0: x1 - 5 - len(Math.abs(mid - to)), s1: x1 - 5, a: mid, b: to });
        way.segs.push({ from, mid, to });
      });
      return way;
    }
    _path() {
      this.me = this._way(this.at, this.segs.map((q) => q.lane)); this.opp = this._way(this.atOpp, this.segs.map((q) => q.opp));
      for (const l of this.me.links) this.links.push(Object.assign(l, { own: true }));
      for (const l of this.opp.links) if (!this.links.some((m) => m.a === l.a && m.b === l.b && Math.abs(m.s0 - l.s0) < 1)) this.links.push(l);
    }
    // 道すじの、その地点の軌道。渡り線の途中では { link, t }
    _lane(way, s) {
      const i = this.segAt(s), S = this.stations, q = way.segs[i], a = S[i], b = S[i + 1], x0 = a.to + a.throatB, x1 = b.from - b.throatA;
      if (s <= a.to) return { r: way.at[i], k: i }; if (s >= b.from) return { r: way.at[i + 1], k: i + 1 };
      if (s <= x0) return { r: way.at[i] - this.shift[i][0], i }; if (s >= x1) return { r: way.at[i + 1] - this.shift[i][1], i };
      let r = q.from; for (const l of way.links) if (l.s0 >= x0 && l.s1 <= x1) { if (s > l.s0 && s < l.s1) return { link: l, t: (s - l.s0) / (l.s1 - l.s0) }; if (s >= l.s1) r = l.b; }
      return { r };
    }
    ownLane(s) { return this._lane(this.me, s); }
    linkOffset(l, s) { const t = RA.smooth(RA.clamp((s - l.s0) / (l.s1 - l.s0), 0, 1)); return this.offset(l.a, s) * (1 - t) + this.offset(l.b, s) * t; }
    _off(o, s) { return o.link ? this.linkOffset(o.link, s) : this.offset(o.r, s, o.i); }
    own(s) { return this._off(this.ownLane(s), s); }
    // 対向列車の軌道。単線の区間と、自分が同じ軌道にいる(またぐ)所では null
    opposite(s) {
      if (this.segs[this.segAt(s)].n < 2) return null;
      const o = this._lane(this.opp, s), m = this.ownLane(s), x = this._off(o, s), y = this._off(m, s); if (Math.abs(x - y) < 2.5) return null;
      if (m.link && !o.link && o.r >= Math.min(m.link.a, m.link.b) && o.r <= Math.max(m.link.a, m.link.b)) return null;
      return x;
    }
    _extra(line, reverse) { // 自分で置いた渡り線と、折り返し線の渡り線
      const S = this.stations;
      this.segs.forEach((q, i) => { for (const c of q.edge.cross || []) {
        const a = S[i], b = S[i + 1], x0 = a.to + a.throatB, x1 = b.from - b.throatA; if (x1 - x0 < 60 || q.n < 2) continue;
        const flip = (k) => (q.along ? k : q.n - 1 - k), t = q.along ? c.t : 1 - c.t, m = RA.clamp(a.c + (b.c - a.c) * t, x0 + 30, x1 - 30), A = RA.clamp(flip(c.a), 0, q.n - 1) - q.own, B = RA.clamp(flip(c.b), 0, q.n - 1) - q.own; if (A === B) continue;
        const half = Math.min(Math.max(35, 11 * Math.abs(A - B) * q.gap), 110, (x1 - x0) * 0.4), s0 = Math.max(x0, m - half), s1 = Math.min(x1, m + half);
        this.links.push({ s0, s1, a: A, b: B }); if (c.x) this.links.push({ s0, s1, a: B, b: A });
      } });
      const last = S[S.length - 1], n = this.shapes[S.length - 1].n, L = this.end - 10;
      if (last.tailTrack && n > 1) { const r = this.at[S.length - 1], o = r + 1 <= n - 1 - this.shapes[S.length - 1].own ? r + 1 : r - 1, s0 = last.to + 12, s1 = Math.min(L, s0 + 90); this.links.push({ s0, s1, a: r, b: o }, { s0, s1, a: o, b: r }); }
    }
    _pieces() { // 描く軌道の一覧 [{ r または link, from, to }]
      const S = this.stations, out = [], add = (r, from, to, i) => { if (to - from < 0.5) return; const l = out.find((p) => p.r === r && p.i === i && Math.abs(p.to - from) < 0.01); if (l) l.to = to; else out.push({ r, from, to, i }); };
      S.forEach((st, i) => {
        const sh = this.shapes[i], a = -sh.own, b = sh.n - 1 - sh.own, fan = (q, i, e, shp, from, to) => { const d = this.shift[i][e], lo = -shp.own - d, hi = lo + shp.n - 1; const gone = this.away.find((w) => w.k === i + e && w.side === (e ? 0 : 1)); for (let r = Math.min(lo, -q.own); r <= Math.max(hi, q.n - 1 - q.own); r++) if (!gone || !gone.tracks.has(r + d + shp.own)) add(r, from, to, d ? i : undefined); };
        for (let r = a; r <= b; r++) add(r, i ? st.from : 0, i < S.length - 1 ? st.to : this.end); const q = this.segs[i], nx = S[i + 1]; if (!q) return;
        fan(q, i, 0, sh, st.to, st.to + st.throatB); for (let r = -q.own; r <= q.n - 1 - q.own; r++) add(r, st.to + st.throatB, nx.from - nx.throatA);
        fan(q, i, 1, this.shapes[i + 1], nx.from - nx.throatA, nx.from);
      });
      for (const l of this.links) out.push({ link: l, from: l.s0, to: l.s1 });
      this.pieces = out;
    }
    pieceOffset(p, s) { return p.link ? this.linkOffset(p.link, s) : this.offset(p.r, s, p.i); }
    // 実際に描く軌道の左端と右端。別の路線へ分かれていく線路は、駅の外では数えない
    drawn(s) {
      const [A, B] = this.span(s), i = this.segAt(s), a = this.stations[i], b = this.stations[i + 1]; if (!this.away.length || !b || s <= a.to || s >= b.from) return [A, B];
      const near = s < a.to + a.throatB ? [i, 1] : s > b.from - b.throatA ? [i + 1, 0] : null, w = near && this.away.find((x) => x.k === near[0] && x.side === near[1]); if (!w) return [A, B];
      const v = this.pieces.filter((p) => !p.link && p.from <= s && p.to >= s).map((p) => this.pieceOffset(p, s)); return v.length ? [Math.min(...v), Math.max(...v)] : [A, B];
    }
    // その地点の軌道の左端と右端
    span(s) { const { q, k, u } = this._near(s), A = -q.own * q.gap, B = (q.n - 1 - q.own) * q.gap; if (!u) return [A, B]; const o = this.shapes[k].offs, a = A + (o[0] - A) * u, b = B + (o[o.length - 1] - B) * u; return [a, b]; }
  };
})(window.RA = window.RA || {});
