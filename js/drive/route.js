// 編集した路線 → 運転用のデータ(線路の3次元形状、制限速度、信号、駅)
(function (RA) {
  const STEP = 5;
  RA.Route = class {
    constructor(game, line, { reverse = false, terrain = RA.flatTerrain, water = null, proj = null } = {}) {
      const stops = [...line.stops];
      if (reverse) stops.reverse();
      this.name = line.name; this.color = line.color; this.mode = line.mode; this.cars = line.cars;
      const spec = this.spec = RA.vehicles[line.mode];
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
        const c = al.stationS[i];
        return { i, id, name: game.station(id).name, c, s: c + this.trainLength / 2, from: c - this.half, to: c + this.half, pass: i > 0 && i < stops.length - 1 && pass.has(id) };
      });
      this.stations = this.all.filter((x) => !x.pass); this.stations.forEach((x, k) => { x.index = k; });
      const end = this.all[this.all.length - 1]; end.tailTrack = !!tail;
      this.plan = new RA.TrackPlan(this, game, line, stops, reverse);
      if (tail) { const s = end.to + 110 + this.trainLength; this.stations.push({ index: this.stations.length, i: -1, name: '引き上げ線', tail: true, c: s - this.trainLength / 2, s, from: s - this.trainLength, to: s }); }
      const levels = stops.slice(1).map((id, i) => game.edges[RA.edgeKey(stops[i], id, line.mode)].level);
      this.fly = stops.slice(1).map((id, i) => ((game.edges[RA.edgeKey(stops[i], id, line.mode)].fly) || []).map(([t, v]) => [stops[i] < id ? t : 1 - t, v]));
      // 高さの細かい変化(あれば)。[[0〜1の位置, 段], ...] を進行方向にそろえる
      this.lv = stops.slice(1).map((id, i) => { const e = game.edges[RA.edgeKey(stops[i], id, line.mode)]; return !e.lv ? null : stops[i] < id ? e.lv : e.lv.map(([t, v]) => [1 - t, v]).reverse(); });
      this._sample(al, levels, water);
      this.zones = this._zones();
      // 渡り線は急な曲線と同じ扱いで減速する
      const shift = this.plan.links.filter((l) => l.own).map((l) => { const d = Math.abs(this.plan.offset(l.a, l.s0) - this.plan.offset(l.b, l.s1)), L = l.s1 - l.s0; return { from: l.s0, to: l.s1, radius: L * L / (6 * d || 1) }; });
      const edges = stops.slice(1).map((id, i) => ({ edge: game.edges[RA.edgeKey(stops[i], id, line.mode)], along: stops[i] < id }));
      this.sections = RA.sectionSpeeds(al, RA.curveZones(al.curves, spec), spec, edges); // 区間ごとの最高速度
      this.limits = RA.speedLimits(RA.curveZones([...al.curves, ...shift].sort((a, b) => a.from - b.from), spec), this.sections, spec, this.half, this.length);
      this.signals = this._signals();
    }
    _sample(al, levels, water) {
      const n = Math.floor(al.length / STEP) + 1, pts = this.pts = [];
      for (let i = 0, k = 0; i < n; i++) {
        const s = i * STEP;
        while (k + 2 < al.cum.length && al.cum[k + 1] <= s) k++;
        const t = (s - al.cum[k]) / (al.cum[k + 1] - al.cum[k]), a = al.pts[k], b = al.pts[k + 1];
        pts.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      }
      // 自分の列車が通る軌道へ横にずらす(渡り線や番線の分だけ線路が動く)
      const base = pts.map((p) => ({ x: p.x, z: p.z })), plan = this.plan;
      pts.forEach((p, i) => { const a = base[Math.max(0, i - 2)], b = base[Math.min(n - 1, i + 2)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, o = p.own = plan.own(i * STEP), [L, R] = plan.span(i * STEP); p.x += -(b.z - a.z) / l * o; p.z += (b.x - a.x) / l * o; p.L = L - o; p.R = R - o; });
      this._profile(levels, water);
      let h = 0;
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
      const P = this.pts, M = main.pts, C = 60, grid = new Map(), n = P.length, to = new Array(n).fill(null), key = (x, z) => Math.floor(x / C) + ',' + Math.floor(z / C);
      M.forEach((p, i) => { const k = key(p.x, p.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
      P.forEach((p, i) => { let bd = 17; const a = Math.floor(p.x / C), b = Math.floor(p.z / C); for (let u = a - 1; u <= a + 1; u++) for (let v = b - 1; v <= b + 1; v++) for (const j of grid.get(u + ',' + v) || []) { const q = M[j], d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd && Math.abs(Math.cos(q.h - p.h)) > 0.97 && Math.abs(q.y - p.y) < 16) { bd = d; to[i] = q.y - p.y; } } });
      for (let i = 0; i < n;) { if (to[i] === null) { i++; continue; } let j = i; while (j < n && to[j] !== null) j++; if ((j - i) * STEP < 200) to.fill(null, i, j); i = j; } // たまたま近いだけの所は除く
      const R = 60, dy = to.map((v) => v || 0); let near = -1e9, last = 0; // 端では300mかけて元の高さへ戻す
      for (let i = 0; i < n; i++) { if (to[i] !== null) { near = i; last = to[i]; } else if (i - near < R) dy[i] = last * (1 - RA.smooth((i - near) / R)); }
      near = 1e9; for (let i = n - 1; i >= 0; i--) { if (to[i] !== null) { near = i; last = to[i]; } else if (near - i < R) { const v = last * (1 - RA.smooth((near - i) / R)); if (Math.abs(v) > Math.abs(dy[i])) dy[i] = v; } }
      P.forEach((p, i) => { p.y += dy[i]; p.d += dy[i]; }); P.forEach((p, i) => { const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2); p.g = (P[b].y - P[a].y) / ((b - a) * STEP) * 1000; });
      this.zones = this._zones(); return this;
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
        const st = this.all.some((x) => s > x.from - 40 && s < x.to + 40);
        grade.push((st ? 0.5 : this.spec.maxGrade * 0.95) / 1000 * STEP);
        target.push(base[i] + this._levelHeight(s, H[levels[lv]]));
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
      const a = this.all[i].c, t = (s - a) / (this.all[i + 1].c - a || 1); let k = 1; while (k < p.length - 1 && p[k][0] < t) k++;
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
