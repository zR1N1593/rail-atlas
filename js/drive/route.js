// 編集した路線 → 運転用のデータ(線路の3次元形状、制限速度、信号、駅)
(function (RA) {
  const STEP = 5;
  RA.Route = class {
    constructor(game, line, { reverse = false, terrain = RA.flatTerrain, water = null, proj = null } = {}) {
      const stops = [...line.stops];
      if (reverse) stops.reverse();
      this.lineId = line.id; this.name = line.name; this.color = line.color; this.mode = line.mode; this.cars = line.cars;
      const spec = this.spec = RA.specOf(line); this.look = RA.trainOf(line); // 路線ごとの車両(trains.js)
      this.terrain = terrain;
      this.trainLength = line.cars * spec.carLength;
      this.half = this.trainLength / 2 + 10; // ホーム半分
      // 折り返し線(引き上げ線)があれば、終点の先を列車1本分延ばす
      const loop = RA.isLoop(stops), tail = !loop && line.tail ? (reverse ? line.tail.start : line.tail.end) : false, over = this.half + 80, beyond = tail ? this.half + this.trainLength + 170 : over;
      const al = RA.alignment(game, stops, line.mode, this.half, over, beyond, proj);
      this.proj = al.proj; this.length = al.length;
      // all: 通る駅すべて。stations: 停車する駅(運転と採点に使う)
      const pass = new Set(line.pass || []);
      this.all = stops.map((id, i) => {
        const c = al.stationS[i], node = !!game.station(id).node, half = node ? 5 : this.half; // node: ホームのない分岐点
        return { i, id, name: game.station(id).name, c, s: c + this.trainLength / 2, from: c - half, to: c + half, ...(node ? { node } : {}), pass: i > 0 && i < stops.length - 1 && pass.has(id) };
      });
      this.stations = this.all.filter((x) => !x.pass); this.stations.forEach((x, k) => { x.index = k; });
      const end = this.all[this.all.length - 1]; end.tailTrack = !!tail;
      this.plan = new RA.TrackPlan(this, game, line, stops, reverse);
      if (tail) { const s = end.to + 110 + this.trainLength; this.stations.push({ index: this.stations.length, i: -1, name: '引き上げ線', tail: true, c: s - this.trainLength / 2, s, from: s - this.trainLength, to: s }); }
      const levels = stops.slice(1).map((id, i) => game.edges[RA.edgeKey(stops[i], id, line.mode)].level);
      this.fly = stops.slice(1).map((id, i) => ((game.edges[RA.edgeKey(stops[i], id, line.mode)].fly) || []).map(([t, v]) => [stops[i] < id ? t : 1 - t, v]));
      // 高さの細かい変化(あれば)。[[0〜1の位置, 段], ...] を進行方向にそろえる
      this.lv = stops.slice(1).map((id, i) => { const e = game.edges[RA.edgeKey(stops[i], id, line.mode)]; return !e.lv ? null : stops[i] < id ? e.lv : e.lv.map(([t, v]) => [1 - t, v]).reverse(); });
      this._sample(al, levels, water, game, line);
      this.zones = this._zones();
      // 渡り線は急な曲線と同じ扱いで減速する
      const shift = this.plan.links.filter((l) => l.own).map((l) => { const d = Math.abs(this.plan.offset(l.a, l.s0) - this.plan.offset(l.b, l.s1)), L = l.s1 - l.s0; return { from: l.s0, to: l.s1, radius: L * L / (6 * d || 1) }; });
      const edges = stops.slice(1).map((id, i) => ({ edge: game.edges[RA.edgeKey(stops[i], id, line.mode)], along: stops[i] < id, cap: RA.railVmax ? RA.railVmax(game, line, stops[i], id) : undefined }));
      this.sections = RA.sectionSpeeds(al, RA.curveZones(al.curves, spec), spec, edges); // 区間ごとの最高速度
      this.limits = RA.speedLimits(RA.curveZones([...al.curves, ...shift].sort((a, b) => a.from - b.from), spec), this.sections, spec, this.half, this.length);
      this.signals = this._signals();
    }
    // 駅の先で分かれる路線があるとき、相手と線路が重ならない幅まで離れて走る。戻り値は、点ごとの横のずれ(分かれる所がなければ null)。
    // 相手の路線も同じ計算をするので、足りない分を半分ずつ外へ寄る。split = 分かれ始めてから十分に離れるまでの範囲
    _branch(game, line, al, n) {
      const H = new Float32Array(n), plan = this.plan; this.split = []; if (!plan.away.length) return null;
      const memo = al.proj.lines || (al.proj.lines = new Map()), at = (s) => { const i = RA.clamp(Math.round(s / STEP), 0, n - 1); let k = al.cum.findIndex((c) => c > i * STEP); if (k < 1) k = al.pts.length - 1; const t = RA.clamp((i * STEP - al.cum[k - 1]) / (al.cum[k] - al.cum[k - 1] || 1), 0, 1), a = al.pts[k - 1], b = al.pts[k]; return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }; };
      for (const w of plan.away) {
        const st = this.all[w.k], dir = w.side ? 1 : -1, nb = this.all[w.k + dir]; if (!memo.has(w.line.id)) memo.set(w.line.id, RA.alignment(game, w.line.stops, w.line.mode, 60, 0, 0, al.proj)); const o = memo.get(w.line.id), c = at(st.c), near = o.pts.map((p, i) => [p, i]).filter(([p]) => Math.hypot(p.x - c.x, p.z - c.z) < 2500);
        const gap = (p) => { let m = Infinity; for (const [q, i] of near) { const b = o.pts[i + 1]; if (!b) continue; const dx = b.x - q.x, dz = b.z - q.z, t = RA.clamp(((p.x - q.x) * dx + (p.z - q.z) * dz) / (dx * dx + dz * dz || 1), 0, 1); m = Math.min(m, Math.hypot(p.x - q.x - dx * t, p.z - q.z - dz * t)); } return m; };
        const seg = plan.segs[w.side ? w.k : w.k - 1], need = (seg.n - 1) * seg.gap / 2 + w.wide + 6, from = w.side ? st.to : st.from, limit = Math.max(0, Math.abs((w.side ? nb.from : nb.to) - from) - 60), v = []; let end = 0;
        if (!w.sign) { const s = from + dir * Math.min(400, limit), p = at(s), p2 = at(s + 10); let b = null; for (const [q] of near) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (!b || d < b[0]) b = [d, q]; } w.sign = b && (b[1].x - p.x) * -(p2.z - p.z) + (b[1].z - p.z) * (p2.x - p.x) > 0 ? -1 : 1; } // 相手がいるのと反対の側へ寄る
        for (let q = 0; q <= Math.min(1500, limit); q += STEP) { const s = from + dir * q, d = gap(at(s)); end = q; if (d >= need) break; const [A, B] = plan.span(s), j = w.side ? w.k : w.k - 1, a = plan.offset(-seg.own, s, j), b = plan.offset(seg.n - 1 - seg.own, s, j), half = (b - a) / 2, mid = Math.abs((A + B) / 2 - (a + b) / 2); v.push(Math.max(0, (half + Math.max(half, w.wide) + 6 - d) / 2 - mid)); } // まだ広がっている途中は、その幅で考える
        // 寄せた分は、5mで10cmずつゆっくり戻す。駅の端ではちょうど0から始める
        const room = Math.floor(limit / STEP), wide = v.concat(new Array(Math.max(0, Math.min(90, room - v.length))).fill(0)); for (let i = 1; i < wide.length; i++) wide[i] = Math.max(wide[i], wide[i - 1] - 0.1); for (let i = wide.length - 2; i >= 0; i--) wide[i] = Math.max(wide[i], wide[i + 1] - 0.1); for (let i = 0; i < wide.length; i++) wide[i] = Math.min(wide[i], i * 0.15, (wide.length - 1 - i) * 0.15);
        const soft = wide.map((_, i) => { let a = 0, m = 0; for (let k = Math.max(0, i - 8); k <= i + 8; k++) { a += k < wide.length ? wide[k] : 0; m++; } return a / m * Math.min(1, i / 12); });
        soft.forEach((h, i) => { const k = Math.round((from + dir * i * STEP) / STEP); if (k >= 0 && k < n) H[k] = h * w.sign; }); this.split.push([Math.min(from, from + dir * end), Math.max(from, from + dir * end)]);
      }
      return H;
    }
    _sample(al, levels, water, game, line) {
      const n = Math.floor(al.length / STEP) + 1, pts = this.pts = [];
      for (let i = 0, k = 0; i < n; i++) {
        const s = i * STEP;
        while (k + 2 < al.cum.length && al.cum[k + 1] <= s) k++;
        const t = (s - al.cum[k]) / (al.cum[k + 1] - al.cum[k]), a = al.pts[k], b = al.pts[k + 1];
        pts.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      }
      // 線形は線路の束の中心。そこから自分の列車が通る軌道へ横にずらす(逆向きに走っても、線路の場所は変わらない)
      const base = pts.map((p) => ({ x: p.x, z: p.z })), plan = this.plan, hold = this._branch(game, line, al, n);
      pts.forEach((p, i) => { const a = base[Math.max(0, i - 2)], b = base[Math.min(n - 1, i + 2)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, o = p.own = plan.own(i * STEP), [L, R] = plan.span(i * STEP), [DL, DR] = plan.drawn(i * STEP), v = o - (L + R) / 2 + (hold ? hold[i] : 0); p.x0 = p.x; p.z0 = p.z; p.x += -(b.z - a.z) / l * v; p.z += (b.x - a.x) / l * v; p.L = DL - o; p.R = DR - o; });
      for (const [a, b] of this.split) for (let i = Math.max(0, Math.ceil(a / STEP + 0.01)); i < b / STEP && i < n; i++) pts[i].split = true; // 別の路線と分かれていく途中
      for (const x of this.all) if (x.node) for (let i = Math.max(0, Math.floor((x.c - 350) / STEP)); i <= Math.min(n - 1, (x.c + 350) / STEP); i++) pts[i].fork = true; // 分岐点の前後は、線路が重なったまま分かれていく
      this._profile(levels, water); this._turn();
    }
    _turn() { // 点の並びから、向きと勾配を出す
      this._ver = (this._ver || 0) + 1; const pts = this.pts, n = pts.length; let h = 0;
      pts.forEach((p, i) => { // 向き(北=0, 東=π/2)。連続するように巻き戻しを除く
        const a = pts[Math.max(0, i - 2)], b = pts[Math.min(n - 1, i + 2)];
        let d = Math.atan2(b.x - a.x, -(b.z - a.z)) - h;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        h = p.h = h + d;
        p.g = (b.y - a.y) / ((Math.min(n - 1, i + 2) - Math.max(0, i - 2)) * STEP) * 1000;
      });
    }
    // 同じ線路の上を並んで走る所で、main の路線と高さをそろえる(景色として描く路線に使う)
    follow(main) {
      this._ver = (this._ver || 0) + 1; const P = this.pts, M = main.pts, C = 60, grid = new Map(), n = P.length, to = new Array(n).fill(null), key = (x, z) => Math.floor(x / C) + ',' + Math.floor(z / C);
      M.forEach((p, i) => { const k = key(p.x, p.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
      P.forEach((p, i) => { let bd = 45; const a = Math.floor(p.x / C), b = Math.floor(p.z / C); for (let u = a - 1; u <= a + 1; u++) for (let v = b - 1; v <= b + 1; v++) for (const j of grid.get(u + ',' + v) || []) { const q = M[j], d = Math.hypot(q.x0 - p.x0, q.z0 - p.z0); if (d < bd && d < Math.max(17, (p.R - p.L + q.R - q.L) / 2 + 9) && Math.abs(Math.cos(q.h - p.h)) > 0.97 && Math.abs(q.y - p.y) < 16 && Math.abs(q.want - p.want) < 3) { bd = d; to[i] = q.y - p.y; } } });
      for (let i = 0; i < n;) { if (to[i] === null) { i++; continue; } let j = i; while (j < n && to[j] !== null) j++; if ((j - i) * STEP < 200) to.fill(null, i, j); i = j; } // たまたま近いだけの所は除く
      const R = 60, dy = to.map((v) => v || 0); let near = -1e9, last = 0; // 端では300mかけて元の高さへ戻す
      for (let i = 0; i < n; i++) { if (to[i] !== null) { near = i; last = to[i]; } else if (i - near < R) dy[i] = last * (1 - RA.smooth((i - near) / R)); }
      near = 1e9; for (let i = n - 1; i >= 0; i--) { if (to[i] !== null) { near = i; last = to[i]; } else if (near - i < R) { const v = last * (1 - RA.smooth((near - i) / R)); if (Math.abs(v) > Math.abs(dy[i])) dy[i] = v; } }
      P.forEach((p, i) => { p.y += dy[i]; p.d += dy[i]; }); P.forEach((p, i) => { const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2); p.g = (P[b].y - P[a].y) / ((b - a) * STEP) * 1000; });
      this.zones = this._zones(); return this;
    }
    // 並んで走る別の線路 o と重なる所では、横へ離す(景色として描く路線に使う)。駅ではホームの幅も空ける。
    // 線路の束の中心がもともと同じなら、同じ線路なので動かさない。左右の順番は元のまま保つ。
    // when(自分の点, o の点) が偽の所は動かさない。戻り値は動かした最大の幅
    apart(o, when = () => true) {
      const P = this.pts, n = P.length, near = this._beside(o), plus = new Array(n).fill(0), minus = new Array(n).fill(0); let most = 0;
      near.forEach((q, i) => {
        if (!q || q.same || P[i].split || o.pts[q.j].split || (P[i].fork && o.pts[q.j].fork) || Math.abs(q.dy) > 4.5 || !when(P[i], o.pts[q.j])) return; /* 分かれていく途中は _branch が間隔を決めている */  const need = o._outer(q.j, q.side) + this._outer(i, -q.side * q.dir) - q.x * q.side; if (need <= 0.3) return;
        most = Math.max(most, need); const to = q.side * q.dir > 0 ? plus : minus; for (let k = Math.max(0, i - 14); k <= Math.min(n - 1, i + 14); k++) to[k] = Math.max(to[k], need);
      });
      if (!most) return 0;
      const ease = (v) => { const r = 0.04 * STEP; for (let i = 1; i < n; i++) v[i] = Math.max(v[i], v[i - 1] - r); for (let i = n - 2; i >= 0; i--) v[i] = Math.max(v[i], v[i + 1] - r); const c = [0]; for (const x of v) c.push(c[c.length - 1] + x); return v.map((_, i) => { const a = Math.max(0, i - 12), b = Math.min(n, i + 13); return (c[b] - c[a]) / (b - a); }); };
      const a = ease(plus), b = ease(minus); P.forEach((p, i) => { const v = a[i] - b[i]; p.x += Math.cos(p.h) * v; p.z += Math.sin(p.h) * v; });
      this._turn(); return most;
    }
    // 点ごとに、並んで走る o の一番近い点 { j, x: o から見た横の位置(右が正), dir: 同じ向きなら1, side: 元の並びで o の右なら1・左なら-1, dy: 高さの差, same: 同じ線路 }。far がある点は、自分の路線の近くだけを見る
    _beside(o) { // どちらの線路も動いていなければ、前の結果を使う
      const c = this._near || (this._near = new Map()), v = (this._ver || 0) + '/' + (o._ver || 0) + '/' + (this._far || 0), was = c.get(o); if (was && was.v === v) return was.list; const list = this._look(o); c.set(o, { v, list }); return list;
    }
    _look(o) {
      const wide = (r) => r._wide || (r._wide = RA.most(r.pts, (p) => p.R - p.L) / 2 + 13), C = 60, reach = Math.max(45, wide(this) + wide(o)), ring = Math.ceil(reach / C), mid = (r, p) => { const m = (p.L + p.R) / 2; return { x: p.x + Math.cos(p.h) * m, z: p.z + Math.sin(p.h) * m }; }, T = 4000003;
      if (!o._map || o._map.v !== (o._ver || 0)) { const Q = o.pts.map((p) => mid(o, p)), grid = new Map(); Q.forEach((q, j) => { const k = Math.floor(q.x / C) * T + Math.floor(q.z / C); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(j); }); o._map = { v: o._ver || 0, Q, grid, x0: RA.least(Q, (q) => q.x), x1: RA.most(Q, (q) => q.x), z0: RA.least(Q, (q) => q.z), z1: RA.most(Q, (q) => q.z) }; } const { Q, grid } = o._map, B = o._map;
      return this.pts.map((p) => {
        if (p.far === Infinity) return null; const c = mid(this, p); if (c.x < B.x0 - reach || c.x > B.x1 + reach || c.z < B.z0 - reach || c.z > B.z1 + reach) return null; const a = Math.floor(c.x / C), b = Math.floor(c.z / C); let best = null, bd = reach;
        for (let u = a - ring; u <= a + ring; u++) for (let v = b - ring; v <= b + ring; v++) { const cell = grid.get(u * T + v); if (cell) for (const j of cell) { const q = Q[j], d = Math.hypot(q.x - c.x, q.z - c.z); if (d < bd && Math.abs(Math.cos(o.pts[j].h - p.h)) > 0.97) { bd = d; best = j; } } }
        if (best === null) return null; const m = o.pts[best], x = (c.x - Q[best].x) * Math.cos(m.h) + (c.z - Q[best].z) * Math.sin(m.h);
        // 横へ離す前の間隔。向こうの線形の一番近い線分から、右を正として測る
        let was = Infinity, w0 = 0; for (let j = Math.max(1, best - 5); j <= Math.min(Q.length - 1, best + 5); j++) { const A = o.pts[j - 1], B = o.pts[j], ux = B.x0 - A.x0, uz = B.z0 - A.z0, l = ux * ux + uz * uz || 1, t = RA.clamp(((p.x0 - A.x0) * ux + (p.z0 - A.z0) * uz) / l, 0, 1), dx = p.x0 - A.x0 - ux * t, dz = p.z0 - A.z0 - uz * t, d = Math.hypot(dx, dz); if (d < was) { was = d; w0 = dz * ux - dx * uz; } }
        return { j: best, x, side: Math.sign(w0) || Math.sign(x) || 1, dir: Math.cos(m.h - p.h) > 0 ? 1 : -1, dy: p.y - m.y, same: was < 1.6 && !(p.split && m.split) };
      });
    }
    _outer(i, side) { // 束の中心から、side(右が1)の側で空けておく幅
      const p = this.pts[i], e = this.extent(i * STEP), m = (p.L + p.R) / 2, t = side > 0 ? p.R - m : m - p.L, w = side > 0 ? e.r - m : m - e.l; return w > t + 3.81 ? w : t + 2.9;
    }
    // となりに別の線路が並ぶ側では、間に斜面を作らず平らにつなぐ。gl, gr = 左右のとなりの軌道までの間隔
    beside(o) {
      const flat = (k) => k === 'cut' || k === 'ground', mark = (A, B) => A._beside(B).forEach((q, i) => {
        if (!q || q.same || Math.abs(q.dy) > 1.5 || !flat(A.kindAt(i * STEP)) || !flat(B.kindAt(q.j * STEP))) return; const p = A.pts[i], m = B.pts[q.j], g = Math.abs(q.x) - (p.R - p.L) / 2 - (m.R - m.L) / 2, k = Math.sign(q.x) * q.dir > 0 ? 'gl' : 'gr'; if (g < 26) p[k] = Math.min(p[k] || Infinity, g);
      });
      mark(this, o); mark(o, this); return this;
    }
    // 景色として描く路線 list を、自分の路線と重ならないように並べる。自分の路線は動かさず、遠い方の路線を外へ動かす
    arrange(list) { const it = this.arranging(list); while (!it.next().done); return list; }
    *arranging(list) { // 途中で区切れる形。yield の値は進み具合(0〜1)
      const grid = new Map(), C = 600; this.pts.forEach((p, i) => { if (i % 10) return; const k = Math.floor(p.x / C) + ',' + Math.floor(p.z / C); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p); });
      const far = (p) => { let d = Infinity; const a = Math.floor(p.x / C), b = Math.floor(p.z / C); for (let u = a - 3; u <= a + 3; u++) for (let v = b - 3; v <= b + 3; v++) for (const q of grid.get(u + ',' + v) || []) d = Math.min(d, Math.hypot(q.x - p.x, q.z - p.z)); return d; };
      for (const [k, r] of list.entries()) { let v = 0; r.pts.forEach((p, i) => { if (i % 5 === 0) v = far(p); p.far = v; }); r._far = 1; for (const o of [...list.slice(0, k).reverse(), this]) r.follow(o); yield 0.3 * k / list.length; } // 高さは自分の路線を優先してそろえる
      const exact = (r) => { r._beside(this).forEach((q, i) => { if (q) { const m = this.pts[q.j]; r.pts[i].far = Math.abs((r.pts[i].x0 - m.x0) * Math.cos(m.h) + (r.pts[i].z0 - m.z0) * Math.sin(m.h)); } }); }; list.forEach(exact);
      const pairs = []; for (const [i, a] of list.entries()) { list.forEach((b, j) => { if (i !== j && a._beside(b).some((q) => q && !q.same)) pairs.push([a, b, i > j]); }); yield 0.3 + 0.2 * i / list.length; }
      for (const r of list) r.apart(this);
      for (let n = 0; n < 6; n++) { let most = 0; for (const [a, b, late] of pairs) { most = Math.max(most, a.apart(b, (p, q) => (Math.abs(p.far - q.far) > 0.5 ? p.far > q.far : late))); yield 0.5 + 0.05 * n; } if (!most) break; }
      for (const [k, r] of list.entries()) { r.beside(this); for (const o of list.slice(0, k)) r.beside(o); r.ride([this, ...list.slice(0, k)]); yield 0.8 + 0.2 * k / list.length; } return list;
    }
    // 同じ線路を通る路線の列車は、実際に描いてある線路(先の路線 list のもの)の、同じ番線の上を走らせる。
    // 停まらない駅では、自分の路線の線路は広がらないが、描いてある線路はホームの分だけ広がっているため
    ride(list) {
      const P = this.pts, n = P.length, plan = this.plan, move = [new Array(n).fill(0), new Array(n).fill(0)], done = new Array(n).fill(false); let any = false;
      for (const o of list) this._beside(o).forEach((q, i) => {
        if (!q || !q.same || done[i] || Math.abs(q.dy) > 4.5) return; done[i] = true;
        const s = i * STEP, t = q.j * STEP, k = o.plan.segAt(t), g = o.plan.segs[k], me = o.plan.own(t) + (o.pts[q.j].L + o.pts[q.j].R) / 2, my = plan.segAt(s), mine = plan.segs[my], there = o.plan._near(t), rails = []; for (let r = -g.own; r < g.n - g.own; r++) rails.push(o.plan.offset(r, t, k) - me);
        const all = o.plan.pieces.filter((p) => !p.link && p.from <= t && p.to >= t).map((p) => o.plan.pieceOffset(p, t) - me);
        [1, -1].forEach((dir, d) => {
          const off = dir > 0 ? 0 : this.opposite(s); if (off === null) return; const home = (off - (P[i].L + P[i].R) / 2) * q.dir, now = q.x + home, lane = plan._lane(dir > 0 ? plan.me : plan.opp, s); let to = null;
          const sh = lane.k !== undefined && plan.shapes[lane.k], os = there.u === 1 && o.plan.shapes[there.k], pick = (n, c) => (q.dir > 0 ? RA.clamp(c, 0, n - 1) : n - 1 - RA.clamp(c, 0, n - 1));
          if (sh && os && sh.n === os.n) to = os.offs[pick(os.n, lane.r + sh.own)] - me; // 同じ形の駅: 番線の番号どうし
          else if (!lane.link && mine.n === g.n) to = rails[pick(g.n, lane.r - (lane.k !== undefined ? plan.shift[my][lane.k - my] : 0) + mine.own)]; // 区間の線路の番号どうし
          else if (!lane.link) to = (all.length ? all : rails).reduce((a, b) => (Math.abs(b - home) < Math.abs(a - home) ? b : a));
          if (to !== null) { move[d][i] = (to - now) * q.dir; if (Math.abs(to - now) > 0.05) any = true; }
        });
      });
      this.shiftBy = any ? move.map((v) => { const c = [0]; for (const x of v) c.push(c[c.length - 1] + x); return v.map((_, i) => { const a = Math.max(0, i - 2), b = Math.min(n, i + 3); return (c[b] - c[a]) / (b - a); }); }) : null; return this;
    }
    // 列車が走る横の位置。dir = -1 は対向列車(線路がなければ null)
    lane(s, dir = 1) {
      const o = dir > 0 ? 0 : this.opposite(s); if (o === null || !this.shiftBy) return o;
      const v = this.shiftBy[dir > 0 ? 0 : 1], x = RA.clamp(s / STEP, 0, v.length - 1), i = Math.min(v.length - 2, Math.floor(x)); return o + v[i] + (v[i + 1] - v[i]) * (x - i);
    }
    // 縦断線形: 勾配の上限を守りながら地形に沿わせる。
    // 駅は勾配の上限をほぼ0にするので平らになる。
    _profile(levels, water) {
      const pts = this.pts, n = pts.length, H = RA.levelHeight;
      const raw = pts.map((p, i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, mid = (p.L + p.R) / 2;
        return this.terrain.height(p.x - (b.z - a.z) / l * mid, p.z + (b.x - a.x) / l * mid);
      });
      const smooth = (v, r) => { const c = [0]; for (const x of v) c.push(c[c.length - 1] + x); return v.map((_, i) => { const a = Math.max(0, i - r), b = Math.min(n, i + r + 1); return (c[b] - c[a]) / (b - a); }); };
      const base = smooth(raw, 12), wet = pts.map((p) => !!water && water(p.x, p.z));
      let lv = 0; const grade = [], target = [];
      for (let i = 0; i < n; i++) {
        const s = i * STEP;
        while (lv < levels.length - 1 && s > this.all[lv + 1].to + 30) lv++;
        const st = this.all.some((x) => !x.node && s > x.from - 40 && s < x.to + 40);
        grade.push((st ? 0.5 : this.spec.maxGrade * 0.95) / 1000 * STEP);
        pts[i].want = this._levelHeight(s, H[levels[lv]]); target.push(base[i] + pts[i].want); // want = 地面からの、決めた高さ
      }
      const envelope = (t, sign) => {
        const e = [...t], pick = sign > 0 ? Math.max : Math.min;
        for (let i = 1; i < n; i++) e[i] = pick(e[i], e[i - 1] - sign * grade[i]);
        for (let i = n - 2; i >= 0; i--) e[i] = pick(e[i], e[i + 1] - sign * grade[i + 1]);
        return e;
      };
      // 1) 駅の高さ: 地形に合わせたいが、隣の駅まで勾配の上限で届く範囲に収める
      const G = [0]; for (let i = 1; i < n; i++) G.push(G[i - 1] + grade[i]); // その点までに登れる高さの累計
      const S = this.all.map((x) => RA.clamp(Math.round(x.c / STEP), 0, n - 1)), reach = (i, j) => Math.abs(G[i] - G[j]);
      const at = S.map((i) => (Math.max(...S.map((j) => target[j] - reach(i, j))) + Math.min(...S.map((j) => target[j] + reach(i, j)))) / 2);
      // 2) 駅間: 駅から届く範囲で地形に沿わせる。下から包む線を基本にし(山はトンネル)、高架は少しだけ許す
      const t2 = target.map((v, i) => { let lo = -Infinity, hi = Infinity; S.forEach((j, k) => { const r = reach(i, j); lo = Math.max(lo, at[k] - r); hi = Math.min(hi, at[k] + r); }); return RA.clamp(v, lo, hi); });
      const U = envelope(t2, 1), L = envelope(t2, -1);
      let y = U.map((u, i) => L[i] + Math.min((u - L[i]) * 0.4, 7));
      // 幅30m以上の水面は、地下区間でなければ6m以上の高さで越える
      const need = y.map(() => -Infinity);
      for (let i = 0; i < n; i++) if (wet[i]) { let j = i; while (j < n && wet[j]) j++; if (j - i >= 6) for (let k = i; k < j; k++) if (y[k] > raw[k] - 6) need[k] = raw[k] + 6.5; i = j; }
      if (need.some((v) => v > -Infinity)) y = envelope(y.map((v, i) => Math.max(v, need[i])), 1);
      // 立体交差の地点は、前後を勾配の上限でつなぎながら、決めた高さを守る
      this.fly.forEach((list, i) => { for (const [t, v] of list) { const a = this.all[i], b = this.all[i + 1], c = Math.round((a.c + (b.c - a.c) * t) / STEP), h = this._heightOf(v), up = h > y[c] - raw[c], lim = y.map((q) => q); for (let k = Math.max(0, c - 9); k <= Math.min(n - 1, c + 9); k++) lim[k] = up ? Math.max(y[k], raw[c] + h) : Math.min(y[k], raw[c] + h); y = envelope(lim, up ? 1 : -1); } });
      y = smooth(y, 6);
      pts.forEach((p, i) => { p.y = y[i]; p.d = y[i] - raw[i]; p.wet = wet[i]; }); // d = 地面からの高さ
    }
    // 距離 s、線路中心から右へ offset の位置
    at(s, offset = 0) {
      const max = (this.pts.length - 1) * STEP - 0.001, sc = RA.clamp(s, 0, max), extra = s - sc;
      const i = Math.floor(sc / STEP), t = sc / STEP - i, a = this.pts[i], b = this.pts[i + 1];
      const h = a.h + (b.h - a.h) * t, sn = Math.sin(h), cs = Math.cos(h);
      return { x: a.x + (b.x - a.x) * t + sn * extra + cs * offset, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t - cs * extra + sn * offset, h, g: a.g + (b.g - a.g) * t, d: a.d + (b.d - a.d) * t };
    }
    // その地点の構造物の幅。L,R=両端の軌道、l,r=ホームまで含めた外側(自分の軌道から右が正)
    extent(s) {
      const p = this.pts[RA.clamp(Math.round(s / STEP), 0, this.pts.length - 1)]; let l = p.L - 3.8, r = p.R + 3.8;
      const st = this.all.find((x) => s >= x.from - 1 && s <= x.to + 1); if (st) for (const f of this.platforms(st)) { l = Math.min(l, f.l - 0.4); r = Math.max(r, f.r + 0.4); }
      return { L: p.L, R: p.R, l, r };
    }
    platforms(st) { const o = this.plan.own(st.c); return this.plan.shapes[st.i].platforms.map((p) => ({ ...p, l: p.l - o, r: p.r - o })); }
    // 自分の軌道に面したホームが右にあるか
    doorsRight(st) { if (st.tail) return false; const sh = this.plan.shapes[st.i], k = this.plan.at[st.i] + sh.own; return !sh.platforms.some((p) => p.right === k) && sh.platforms.some((p) => p.left === k); }
    opposite(s) { const o = this.plan.opposite(s); return o === null ? null : o - this.pts[RA.clamp(Math.round(s / STEP), 0, this.pts.length - 1)].own; }
    _signals() {
      const out = [], block = this.spec.block;
      this.stations.forEach((st, i) => {
        if (i > 0) {
          const from = out[out.length - 1].s, home = st.from - 150;
          const gap = home - from;
          if (gap > 200) { const n = Math.max(1, Math.round(gap / block)); for (let k = 1; k <= n; k++) out.push({ s: from + gap * k / n }); }
        }
        out.push({ s: st.s + 15, station: i, terminus: i === this.stations.length - 1 });
      });
      return out;
    }
    // 段から高さへ: 0=地面、+1=高架、-1=地下、その先は1段ごとに +7m / -10m
    _levelHeight(s, normal) {
      let i = 0; while (i < this.lv.length - 1 && s > this.all[i + 1].c) i++;
      const p = this.lv[i]; if (!p || !p.length) return normal;
      const a = this.all[i].c, t = (s - a) / (this.all[i + 1].c - a || 1); let k = 1, hi = p.length - 1; while (k < hi) { const m = (k + hi) >> 1; if (p[m][0] < t) k = m + 1; else hi = m; } // 並びは位置の順なので、半分ずつ絞る
      const A = p[k - 1], B = p[k] || A; return this._heightOf(A[1] + (B[1] - A[1]) * RA.clamp((t - A[0]) / (B[0] - A[0] || 1), 0, 1));
    }
    _heightOf(v) { const H = RA.levelHeight; return v >= 1 ? H.elevated + (v - 1) * 7 : v >= 0 ? H.ground + v * (H.elevated - H.ground) : v >= -1 ? H.ground + v * (H.ground - H.tunnel) : H.tunnel + (v + 1) * 10; }
    _zones() { // 線路の構造: tunnel / cut(切土) / ground(地平・盛土) / viaduct(高架) / bridge(水面の上)
      const kind = (p) => (p.d < -8 ? 'tunnel' : p.wet && p.d > 1 ? 'bridge' : p.d < 0.3 ? 'cut' : p.d < 4.5 ? 'ground' : 'viaduct');
      const runs = [];
      this.pts.forEach((p) => { const k = kind(p), l = runs[runs.length - 1]; if (l && l.kind === k) l.n++; else runs.push({ kind: k, n: 1 }); });
      // 40m未満の細切れは前後の長い方にまとめる(橋は残す)
      for (;;) {
        let m = -1;
        runs.forEach((r, i) => { if (r.n * STEP < 40 && r.kind !== 'bridge' && (m < 0 || r.n < runs[m].n)) m = i; });
        if (m < 0 || runs.length < 2) break;
        const a = runs[m - 1], b = runs[m + 1], to = !b || (a && a.n >= b.n) ? a : b;
        to.n += runs[m].n; runs.splice(m, 1);
        for (let i = runs.length - 1; i > 0; i--) if (runs[i].kind === runs[i - 1].kind) { runs[i - 1].n += runs[i].n; runs.splice(i, 1); }
      }
      let i = 0;
      return runs.map((r, k) => { const from = i * STEP; i += r.n; return { kind: r.kind, from, to: k === runs.length - 1 ? (this.pts.length - 1) * STEP : i * STEP }; });
    }
    // 横に offset 離れた場所の、レール面から見た地面の高さ
    side(s, offset) { const p = this.at(s, offset); return this.terrain.height(p.x, p.z) - p.y; }
    kindAt(s) { const z = this.zones.find((x) => s <= x.to); return (z || this.zones[this.zones.length - 1]).kind; }
    // 編成全体が抜けるまで低い方の制限が続く
    limitAt(front) {
      const L = this.limits; let min = Infinity;
      for (let i = 0; i < L.length; i++) if (L[i].s <= front && (i + 1 < L.length ? L[i + 1].s : Infinity) > front - this.trainLength) min = Math.min(min, L[i].kmh);
      return min;
    }
  };
})(window.RA = window.RA || {});
