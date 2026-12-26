// ダイヤ。運転間隔から1日分の列車を1本ずつ作り、同じ線路を走る列車どうしが重ならないように時刻をずらす。
// 遅い列車は、待避線のある駅で速い列車を先に行かせる。待避線がなければ始発駅の出発を遅らせる。
// 時刻は、その日の0時からの分(深夜は 24*60 を超える)。所要時間は RA.timetable の値を使う。
(function (RA) {
  const GAP = 1.5, HOLD = 12, BUCKET = 60, NICE = [2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 30, 60, 90];
  const at = (l, weekend, min) => { const p = weekend && l.weekend ? l.weekend : l.periods; return p ? p.headway[RA.periodAt(min)] || 0 : RA.inService(min) ? l.headway : 0; };
  const FIRST = 4 * 60, LAST = 28 * 60; // 1日は朝4時から翌朝4時まで
  RA.dirsOf = (l) => (l.oneWay && RA.isLoop(l.stops) ? [1] : [1, -1]); // 片回りの環状線は一方向だけ
  // 出発時刻の列。o = 何分ずらすか
  RA.lineDepartures = function (l, weekend, o = 0) {
    const out = []; let t = FIRST; while (t < LAST && !at(l, weekend, t)) t += 1; if (t >= LAST) return out; t += o % at(l, weekend, t);
    while (t < LAST) { const h = at(l, weekend, t); if (!h) { t = Math.floor(t) + 1; continue; } out.push(t); t += h; } return out;
  };
  // その区間・向きで使う線路。同じ文字列なら同じ線路。単線は両方向で共用
  RA.trackOf = function (g, l, a, b, back) {
    const k = RA.edgeKey(a, b, l.mode), n = (g.edges[k] && g.edges[k].tracks) || 2, own = RA.ownIndex(n); if (n < 2) return { id: k + '#1', single: true };
    const v = l.run && l.run[a + '>' + b]; let i = own; if (v !== undefined) i = v; else if (!l.run) { if (l.pair) { const x = RA.clamp(own + (l.lane || 0), 0, n - 2); i = back ? n - 2 - x : x; } else i = RA.clamp(own + (l.lane || 0), 0, own); }
    i = RA.clamp(i, 0, n - 1); const other = l.run && l.run[b + '>' + a]; return { id: k + '#' + (a < b ? i : n - 1 - i), single: other !== undefined && other === n - 1 - i }; // 行きと帰りが同じ1本なら、単線と同じに扱う
  };
  // 走り方のひな形: 停車順、区間の所要時間、停車時間、待避できる駅
  function shape(g, l, dir) {
    const S = l.builtStops.length > 1 ? l.builtStops : l.stops, n = S.length, stops = dir > 0 ? S : [...S].reverse(), tt = RA.timetable(g, l, stops); // 上りと下りで所要時間が少し違うので、向きごとに計算する
    const arr = tt.at, dw = tt.dw, run = [], track = [], hold = [], pass = new Set(l.pass || []);
    for (let k = 0; k < n - 1; k++) { run.push(arr[k + 1] - arr[k] - dw[k]); track.push(RA.trackOf(g, l, stops[k], stops[k + 1], dir < 0)); }
    for (let k = 0; k < n; k++) { // 前後の区間より線路が多い駅なら待避できる
      const near = [k - 1, k].filter((j) => j >= 0 && j < n - 1).map((j) => (g.edges[RA.edgeKey(stops[j], stops[j + 1], l.mode)] || {}).tracks || 2), most = Math.max(...near), lay = l.layouts && l.layouts[stops[k]];
      hold.push(k > 0 && k < n - 1 && !!lay && RA.layoutTracks(lay) > most);
    }
    return { line: l, dir, stops, dw, run, track, hold, pass: stops.map((x, k) => k > 0 && k < n - 1 && pass.has(x)), minutes: arr[n - 1] - dw[0] };
  }
  class Tracks { // どの線路に、どの列車が、いつ入って出るか
    constructor() { this.m = new Map(); }
    add(T, from = 0) { for (let k = from; k < T.arr.length - 1; k++) { const id = T.s.track[k].id, b = Math.floor(T.dep[k] / BUCKET); if (!this.m.has(id)) this.m.set(id, new Map()); const q = this.m.get(id); if (!q.has(b)) q.set(b, []); q.get(b).push({ e: T.dep[k], x: T.arr[k + 1], T, k }); } }
    cut(T, from = 0) { for (let k = from; k < T.arr.length - 1; k++) { const l = this.m.get(T.s.track[k].id).get(Math.floor(T.dep[k] / BUCKET)), i = l.findIndex((q) => q.T === T && q.k === k); if (i >= 0) l.splice(i, 1); } }
    *near(id, e) { const q = this.m.get(id); if (!q) return; const b = Math.floor(e / BUCKET); for (let i = b - 1; i <= b + 1; i++) for (const o of q.get(i) || []) yield o; }
    // 重なる相手がいれば { o: 相手, d: 何分遅らせればよいか }
    clash(tr, e, x, dir, me) {
      for (const o of this.near(tr.id, e)) {
        if (o.T === me) continue; if (tr.single && o.T.s.dir !== dir) { if (e < o.x + 1 && x > o.e - 1) return { o, d: o.x + 1 - e }; continue; }
        if ((e <= o.e - GAP + 1e-6 && x <= o.x - GAP + 1e-6) || (e >= o.e + GAP - 1e-6 && x >= o.x + GAP - 1e-6)) continue;
        return { o, d: Math.max(o.e + GAP - e, o.x + GAP - x) };
      }
      return null;
    }
    room(id, e) { let d = 30; for (const o of this.near(id, e)) d = Math.min(d, Math.abs(o.e - e)); return d; } // 前後の列車との間
  }
  const half = (v) => Math.ceil(v * 2 - 1e-6) / 2;
  // j 駅の出発から先の時刻を入れ直す
  const times = (T, j = 0) => { const s = T.s; for (let k = j; k < s.run.length; k++) { if (k > j || !k) T.dep[k] = k ? T.arr[k] + s.dw[k] + T.wait[k] : T.arr[0]; T.arr[k + 1] = T.dep[k] + s.run[k]; } const n = s.run.length; T.dep[n] = T.arr[n] + s.dw[n]; };
  // 前の遅い列車 Q を待避線で待たせて、T を先に行かせられるか
  function overtake(tracks, T, o) {
    const Q = o.T, s = Q.s; if (Q.s.dir !== T.s.dir && o.T.s.track[o.k].single) return false; if (T.s.minutes / T.s.stops.length > s.minutes / s.stops.length * 0.97) return false; // T のほうが速いときだけ
    for (let j = o.k; j > 0; j--) {
      if (!s.hold[j]) continue; const t = T.s.stops.indexOf(s.stops[j]); if (t < 0 || t >= T.s.run.length || T.s.track[t].id !== s.track[j].id) return false;
      const wait = half(T.dep[t] + GAP - Q.dep[j]); if (T.arr[t] < Q.arr[j] + GAP) continue; if (wait <= 0) return false; if (Q.wait[j] + wait > HOLD) return false;
      const old = { arr: [...Q.arr], dep: [...Q.dep], wait: [...Q.wait] }; tracks.cut(Q, j); Q.wait[j] += wait; Q.dep[j] += wait; times(Q, j);
      let ok = true; for (let k = j; k < s.run.length && ok; k++) if (tracks.clash(s.track[k], Q.dep[k], Q.arr[k + 1], s.dir, Q)) ok = false;
      if (!ok) Object.assign(Q, old); tracks.add(Q, j); if (ok) { Q.yields = (Q.yields || 0) + 1; return true; } return false;
    }
    return false;
  }
  // 列車を1本入れる。前がつかえていれば、その手前で遅らせる(追い越せない所では、前の列車に続いて走る)
  function place(tracks, s, t0, limit, dry) {
    const n = s.stops.length, T = { s, arr: [t0], dep: [t0], wait: new Array(n).fill(0), late: 0 }; times(T);
    for (let k = 0, turn = 0; k < n - 1; k++) {
      const c = tracks.clash(s.track[k], T.dep[k], T.arr[k + 1], s.dir, T); if (!c) continue; if (++turn > 400) return null;
      if (!dry && overtake(tracks, T, c.o)) { k--; continue; }
      const d = half(c.d); if (k) { T.wait[k] += d; T.dep[k] += d; times(T, k); } else { T.late += d; T.arr[0] += d; times(T); } if (T.late > limit || T.arr[n - 1] - T.dep[0] > s.minutes * 1.8 + 15) return null; k--;
    }
    if (!dry) tracks.add(T); return T;
  }
  const speedOrder = (shapes) => [...shapes].sort((a, b) => a.minutes / a.stops.length - b.minutes / b.stops.length || a.line.id - b.line.id); // 1駅あたりが速い種別が先
  const running = (g) => g.lines.filter((l) => (l.builtStops.length > 1 ? l.builtStops : l.stops).length > 1);

  // 1日分のダイヤ → { trains: [{ line, dir, no, stops, pass, arr, dep, wait }], dropped, yields: 待避した列車の数, slow: 路線ごとの、前につかえて遅れた平均の分 }
  function* diagramSteps(g, weekend) {
    const tracks = new Tracks(), list = [], done = []; let dropped = 0;
    const shapes = []; for (const l of running(g)) { for (const d of RA.dirsOf(l)) shapes.push(shape(g, l, d)); yield; } speedOrder(shapes).forEach((s, rank) => { for (const t of RA.lineDepartures(s.line, weekend, (s.line.offset || [0, 0])[s.dir > 0 ? 0 : 1])) list.push({ s, t, rank }); });
    list.sort((a, b) => a.t - b.t || a.rank - b.rank);
    let nth = 0; for (const { s, t } of list) { if (++nth % 100 === 0) yield; const T = place(tracks, s, t, Math.max(4, at(s.line, weekend, t))); if (T) done.push(T); else dropped++; }
    const no = new Map(), slow = {}, trains = done.sort((a, b) => a.dep[0] - b.dep[0]).map((T) => { const s = T.s, k = s.line.id + '|' + s.dir, c = (no.get(k) || 0) + 1, q = (slow[s.line.id] = slow[s.line.id] || { n: 0, min: 0, at: {} }); no.set(k, c); const stuck = T.wait.reduce((a, w, i) => { if (w && !s.hold[i]) q.at[s.stops[i]] = (q.at[s.stops[i]] || 0) + w; return a + (s.hold[i] ? 0 : w); }, 0); q.n++; q.min += stuck; return { line: s.line.id, dir: s.dir, no: c * 2 - (s.dir > 0 ? 1 : 0), stops: s.stops, pass: s.pass, hold: s.hold, arr: T.arr, dep: T.dep, wait: T.wait }; });
    return { weekend, trains, dropped, yields: done.filter((T) => T.yields).length, slow };
  };
  RA.makeDiagram = function (g, weekend = false) { const it = diagramSteps(g, weekend); let q; do q = it.next(); while (!q.done); return q.value; };
  // 画面を止めずに作る。stop() が真になったら、やめて null
  RA.makeDiagramSlowly = async function (g, weekend, stop) { const it = diagramSteps(g, weekend); for (;;) { const t = performance.now(); let q; do q = it.next(); while (!q.done && performance.now() - t < 40); if (stop()) return null; if (q.done) return q.value; await new Promise((ok) => setTimeout(ok)); } };
  // 今のダイヤ。路線網が変わるまで使い回す
  const hold = (g) => { if (!g._dia) { g._dia = {}; if (!g._diaOn) { g._diaOn = true; g.events.on('changed', (op) => { if (!RA.looksOnly.has(op)) g._dia = null; }); } } return g._dia; }, dayOf = (g, weekend) => (weekend && g.lines.some((l) => l.weekend) ? 1 : 0);
  RA.looksOnly = new Set(['styleLine', 'styleGroup', 'renameStation', 'renameStations', 'fare', 'loan']); // ダイヤが変わらない操作
  RA.isBig = (g) => g.stations.length > 1500; // 計算を分けて進める大きさ
  RA.diagram = function (g, weekend = RA.isWeekend(g.time)) { const c = hold(g), w = dayOf(g, weekend); return c[w] || (c[w] = RA.makeDiagram(g, !!w)); };
  // 時刻表ができるまで待つ(大きい路線網では、画面を止めずに作る)
  RA.diagramWait = async function (g) { const weekend = RA.isWeekend(g.time); for (let n = 0; RA.isBig(g) && n < 5; n++) { const c = hold(g), w = dayOf(g, weekend); if (c[w]) return; const d = await RA.makeDiagramSlowly(g, !!w, () => g._dia !== c || !!c[w]); if (d) c[w] = d; } };
  // 地図の列車用。大きい路線網では、できるまで null を返し、裏で作り始める
  RA.diagramReady = function (g, weekend = RA.isWeekend(g.time)) {
    const c = hold(g), w = dayOf(g, weekend); if (c[w] || !RA.isBig(g)) return RA.diagram(g, weekend);
    if (!c['run' + w]) { c['run' + w] = true; RA.makeDiagramSlowly(g, !!w, () => g._dia !== c || !!c[w]).then((d) => { if (d) c[w] = d; }); } return null;
  };
  // その時刻に走っている列車 → [{ line, train, seg(停車順の番号), t(0〜1), dir }]。seg は路線の並び順で数える
  RA.trainsAt = function (g, min) {
    const out = [], d = min % 1440, look = (dia, m) => {
      const A = dia.trains; if (dia.longest === undefined) dia.longest = A.reduce((a, q) => Math.max(a, q.arr[q.arr.length - 1] - q.dep[0]), 0);
      let lo = 0, hi = A.length; while (lo < hi) { const c = (lo + hi) >> 1; if (A[c].dep[0] < m - dia.longest - 1) lo = c + 1; else hi = c; } // 出発順に並んでいるので、走っていそうな所だけ見る
      for (let i = lo; i < A.length; i++) {
        const q = A[i], n = q.stops.length; if (q.dep[0] - 0.5 > m) break; if (q.arr[n - 1] + 0.5 < m) continue;
        let k = 0; while (k < n - 2 && q.arr[k + 1] + (q.dep[k + 1] - q.arr[k + 1]) <= m) k++; const t = RA.clamp((m - q.dep[k]) / (q.arr[k + 1] - q.dep[k] || 1), 0, 1);
        out.push({ line: q.line, train: q, dir: q.dir, seg: q.dir > 0 ? k : n - 2 - k, t: q.dir > 0 ? t : 1 - t });
      }
    };
    look(RA.diagram(g, RA.isWeekend(min)), d); if (d < LAST - 1440 + 180 && min >= 1440) look(RA.diagram(g, RA.isWeekend(min - 1440)), d + 1440); // 前の日の深夜の列車
    return out;
  };
  // 駅の発車時刻 → [{ min, train, k, to, final }](終着の列車は除く)
  RA.stationBoard = function (g, station, lines, weekend) {
    const ids = new Set(lines), out = [];
    for (const q of RA.diagram(g, weekend).trains) if (ids.has(q.line)) q.stops.forEach((s, k) => { if (s === station && k < q.stops.length - 1 && !q.pass[k]) out.push({ min: q.dep[k], train: q, k, to: q.stops[q.stops.length - 1] }); });
    return out.sort((a, b) => a.min - b.min);
  };
  RA.clockText = (min) => { const m = Math.floor(min + 1e-6); return `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, '0')}`; };

  // --- 自動生成: 混雑に合わせて間隔を決め、同じ線路を走る列車の間が均等になるように出発時刻をずらす
  // target: 一番混む区間の目標の混雑率(1=100%)。headway=false なら間隔は変えず、時刻だけ整える
  RA.autoDiagram = function (g, ids, { target = 1.2, headway = true } = {}) {
    const lines = ids.map((i) => g.line(i)).filter(Boolean), H = RA.balance.headway, share = RA.hourShare(), top = Math.max(...share), note = [];
    const weight = RA.PERIODS.map((p) => { let m = 0; for (let h = p.from; h < p.to; h++) m = Math.max(m, share[h % 24]); return m / top; }), widest = [10, 12, 10, 15, 30];
    if (headway) {
      const plan = new Map(); for (const l of lines) {
        const r = g.result && g.result.lines[l.id], old = l.periods ? l.periods.headway : [l.headway, l.headway * 2, l.headway, l.headway * 2, 0];
        if (!r) { plan.set(l, old.map((h) => Math.min(H.max, h))); note.push(l.name + ': 利用者の計算がまだないので、間隔はそのままです'); continue; }
        plan.set(l, weight.map((w, i) => { if (i === 4 && !old[4]) return 0; const need = RA.peakHeadway(l) * target / Math.max(0.01, r.maxCrowd * w); return [...NICE].reverse().find((h) => h <= Math.min(need, widest[i])) || H.min; }));
      }
      // 同じ線路を通る列車の合計が多すぎるときは、間隔を広げる(1時間に最大24本)
      const users = new Map(); for (const l of running(g)) for (const d of RA.dirsOf(l)) for (const t of shape(g, l, d).track) { if (!users.has(t.id)) users.set(t.id, new Set()); users.get(t.id).add(l); }
      for (let i = 0; i < 5; i++) for (let turn = 0; turn < 12; turn++) {
        let over = null; for (const set of users.values()) { let sum = 0; for (const l of set) { const h = plan.has(l) ? plan.get(l)[i] : l.periods ? l.periods.headway[i] : l.headway; if (h) sum += 60 / h; } if (sum > 24.01 && [...set].some((l) => plan.has(l))) { over = set; break; } }
        if (!over) break; const l = [...over].filter((x) => plan.has(x) && plan.get(x)[i]).sort((a, b) => plan.get(a)[i] - plan.get(b)[i])[0]; if (!l) break; const next = NICE.find((h) => h > plan.get(l)[i]); if (!next) break; plan.get(l)[i] = next; if (turn === 0 && i === 0) note.push(`${l.name}: 線路が混みあうので、朝の本数を抑えました`);
      }
      for (const [l, hs] of plan) { const S = l.stops, make = (v) => ({ headway: v, trains: v.map((h) => (h ? RA.service(RA.timetable(g, l, S), h).trains : 0)) }); l.periods = make(hs); if (l.weekend) l.weekend = make(hs.map((h) => (h ? NICE.find((x) => x >= h * 1.4) || h : 0))); l.headway = Math.min(...hs.filter(Boolean)); }
    }
    // 出発時刻のずらし方。速い種別から順に、朝の2時間で一番ゆとりのある値を選ぶ
    const from = 7 * 60, to = 9.5 * 60, tracks = new Tracks(), mine = new Set(lines.map((l) => l.id)), put = (s, o) => { for (const t of RA.lineDepartures(s.line, false, o)) if (t > from - 120 && t < to) { place(tracks, s, t, 10); } };
    const all = speedOrder(running(g).flatMap((l) => RA.dirsOf(l).map((d) => shape(g, l, d)))), count = new Map(); for (const s of all) for (const t of s.track) count.set(t.id, (count.get(t.id) || new Set()).add(s.line.id));
    for (const s of all) if (!mine.has(s.line.id)) put(s, (s.line.offset || [0, 0])[s.dir > 0 ? 0 : 1]);
    for (const s of all) {
      if (!mine.has(s.line.id)) continue; const l = s.line, i = s.dir > 0 ? 0 : 1, h = at(l, false, from + 1) || RA.peakHeadway(l), shared = s.track.map((t, k) => k).filter((k) => count.get(s.track[k].id).size > 1); let best = 0, bc = Infinity;
      if (shared.length) for (let o = 0; o < h; o += Math.max(0.5, h / 24)) {
        let cost = 0; for (const t of RA.lineDepartures(l, false, o)) { if (t < from || t > to - 60) continue; const p = place(tracks, s, t, 20, true); if (!p) { cost += 60; continue; } cost += p.late * 2 + p.wait.reduce((a, b) => a + b, 0) * 2; for (const k of shared) cost += Math.max(0, h / 2 - tracks.room(s.track[k].id, p.dep[k])) / shared.length; }
        if (cost < bc - 1e-6) { bc = cost; best = o; }
      }
      (l.offset = l.offset || [0, 0])[i] = Math.round(best * 2) / 2; put(s, l.offset[i]);
    }
    return note;
  };
})(window.RA = window.RA || {});
// 運転との連携: 時刻表の列車を、実際に走れる所要時間と合わせて、運転用の時刻(秒)にする
(function (RA) {
  // 運転で使うダイヤ。3Dの線路は設計中の変更もふくむので、着工前の路線は、変更後の停車駅で作り直す
  RA.driveDiagram = function (g, weekend = RA.isWeekend(g.time)) {
    const now = RA.diagram(g, weekend); if (g.lines.every((l) => l.builtStops.length < 2 || l.stops.join() === l.builtStops.join())) return now;
    const w = weekend && g.lines.some((l) => l.weekend) ? 'd1' : 'd0'; return g._dia[w] || (g._dia[w] = RA.makeDiagram(Object.assign(Object.create(Object.getPrototypeOf(g)), g, { lines: g.lines.map((l) => ({ ...l, builtStops: l.stops })) }), w === 'd1'));
  };
  // その路線・向きの列車。k 番目の駅(進む順)を出る順に並べる
  RA.lineTrains = function (g, line, reverse, k = 0, dia = RA.driveDiagram(g)) {
    const stops = (reverse ? [...line.stops].reverse() : line.stops).join(); return dia.trains.filter((q) => q.line === line.id && q.dir === (reverse ? -1 : 1) && q.stops.join() === stops).sort((a, b) => a.dep[k] - b.dep[k]);
  };
  RA.nextTrain = function (g, line, reverse, min, k = 0) { // min 分より後に出る最初の列車。もうなければ、その日の最後の列車
    const L = RA.lineTrains(g, line, reverse, k); return L.find((q) => q.dep[k] >= min) || L[L.length - 1] || null;
  };
  RA.trainTimetable = function (route, train, base, from = 0) { // base: RA.makeTimetable の結果(走れる最短に近い時刻)
    const out = []; let prev = null;
    route.stations.forEach((st, i) => {
      const k = st.tail ? undefined : st.i + (route.first || 0), b = base[i]; if (i < from) { out.push(b); return; } if (i === from) { out.push(prev = { arr: null, dep: Math.max(b.dep, Math.round(train.dep[k] * 60)) }); return; }
      const arr = Math.max(prev.dep + b.arr - base[i - 1].dep, k === undefined ? 0 : Math.floor(train.arr[k] * 12) * 5), stay = b.dep === null ? null : b.dep - b.arr; // 5秒きざみ
      out.push(prev = { arr, dep: stay === null ? null : Math.max(arr + stay, k === undefined ? 0 : Math.floor(train.dep[k] * 12) * 5) });
    });
    return out;
  };
})(window.RA = window.RA || {});
