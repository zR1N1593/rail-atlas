(function (RA) {
  let failed = 0; const DT = 1 / 30;
  const log = (t) => document.body.append('\n' + t);
  const check = (n, ok, info) => { if (!ok) failed++; log((ok ? 'PASS ' : 'FAIL ') + n + (info !== undefined ? '  [' + info + ']' : '')); };
  const only = new URLSearchParams(location.search).get('mode');
  const make = (idx, mode, level, more) => {
    const c = RA.cities[0], g = RA.Game.create(c, 'sandbox');
    const ids = idx.map((i) => { const x = c.centres[i]; g.do('addStation', { name: x[0], lon: x[1], lat: x[2] }); return g.lastAdded; });
    if (more === 'loop') ids.push(ids[0]);
    g.do('addLine', { stops: ids, mode, level });
    return { g, line: g.lines[0], ids };
  };
  const run = (sim, sec, until) => { for (let i = 0; i < sec / DT; i++) { sim.step(DT); if (until && until()) return true; } return false; };

  if (!only || only === 'base') {
    const { g, line, ids } = make([3, 1, 2, 5, 0, 4], 'rail', 'elevated', 'loop');
    g.do('addVia', { key: RA.edgeKey(ids[0], ids[1], 'rail'), index: 0, lon: 139.69, lat: 35.712 });
    const r = new RA.Route(g, line);
    let off = 0, turn = 0, jump = 0;
    r.stations.forEach((st, i) => { const s = g.station(line.stops[i]), p = r.proj.toXZ(s.lon, s.lat), e = r.extent(st.c), q = r.at(st.c, (e.L + e.R) / 2); off = Math.max(off, Math.hypot(p.x - q.x, p.z - q.z)); });
    for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], b = r.pts[i]; turn = Math.max(turn, Math.abs(b.h - a.h)); jump = Math.max(jump, Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - 5)); }
    check('線路が全駅の中心を通る', off < 0.5, off.toFixed(3) + 'm');
    check('線路に折れがない', turn < 0.12 && jump < 0.1, '5mで最大' + (turn * 57.3).toFixed(2) + '度 間隔差' + jump.toFixed(3));
    check('経由点で線路が延びる', r.length > 28000, Math.round(r.length) + 'm 制限' + r.limits.map((l) => l.kmh).join(','));
    check('信号の順序', r.signals.every((s, i, a) => !i || s.s > a[i - 1].s), r.signals.length + '基');
    const back = new RA.Route(g, line, { reverse: true });
    check('逆向きも同じ長さ', Math.abs(back.length - r.length) < 1);
    { const S = [2000, 9000, 15000].map((s) => { const e = r.extent(s), a = r.at(s, e.L), b = r.at(s, e.R), q = back.pts.reduce((m, p, i) => { const d = Math.hypot(p.x - a.x, p.z - a.z); return d < m[0] ? [d, i * 5] : m; }, [1e9, 0])[1], f = back.extent(q), t = [f.L, f.R].map((o) => back.at(q, o)); return Math.max(Math.min(...t.map((p) => Math.hypot(p.x - a.x, p.z - a.z))), Math.min(...t.map((p) => Math.hypot(p.x - b.x, p.z - b.z)))); }); check('逆向きに走っても線路の場所は同じ', Math.max(...S) < 3.2, S.map((v) => v.toFixed(2)).join(' ')); }
    { // 8m しか離れていない2線と4線
      const G = RA.Game.create(RA.cities[0], 'sandbox'), at = (lon, lat) => { G.do('addStation', { lon, lat }); return G.lastAdded; }, line = (a, b, tracks) => { G.do('addLine', { stops: [a, b], mode: 'rail', level: 'ground' }); G.edges[RA.edgeKey(a, b, 'rail')].tracks = tracks; return G.line(G.lastAdded); }, dy = 8 / 110570;
      const A = line(at(139.70, 35.70), at(139.74, 35.70), 2), B = line(at(139.74, 35.70 + dy), at(139.70, 35.70 + dy), 4);
      for (const reverse of [false, true]) { const m = new RA.Route(G, A, { reverse }), q = new RA.Route(G, B, { proj: m.proj }); m.arrange([q]); let gap = 1e9, turn = 0; q._beside(m).forEach((u, i) => { if (!u) return; const p = q.pts[i], o = m.pts[u.j]; gap = Math.min(gap, Math.abs(u.x) - (p.R - p.L) / 2 - (o.R - o.L) / 2); if (i) turn = Math.max(turn, Math.abs(p.h - q.pts[i - 1].h) * 57.3); }); check('並んだ別の路線と重ならない' + (reverse ? '(逆向き)' : ''), gap > 5.2 && turn < 1.5, '軌道の間隔 最小' + gap.toFixed(1) + 'm 折れ' + turn.toFixed(2) + '度'); }
      const m = new RA.Route(G, A), q = new RA.Route(G, A, { reverse: true, proj: m.proj }), x = q.pts.map((p) => p.x); q.apart(m); check('同じ線路は離さない', q.pts.every((p, i) => Math.abs(p.x - x[i]) < 1e-9)); }
    g.undo(); check('経由点の取り消し', !Object.values(g.edges).some((e) => e.via && e.via.length));

    const m = make([0, 5, 4], 'metro', 'tunnel'); m.g.edges[RA.edgeKey(m.ids[1], m.ids[2], 'metro')].level = 'elevated';
    const t = new RA.Route(m.g, m.line);
    check('地下→高架の勾配', Math.max(...t.pts.map((p) => Math.abs(p.g))) <= 35 && t.zones.map((z) => z.kind).join() === 'tunnel,cut,ground,viaduct', t.zones.map((z) => z.kind + Math.round(z.to - z.from)).join(' '));

    const open = (s) => { const sim = new RA.Simulation(r); sim.train.door = sim.train.doorTarget = 0; sim.train.s = s; return sim; };
    let sim = new RA.Simulation(r); sim.train.setHandle(5); run(sim, 5); check('ドアが開いていると動かない', sim.train.v === 0);
    sim = open(r.stations[0].s); sim.train.setHandle(5); let t0 = sim.time; run(sim, 60, () => sim.train.kmh >= 40); check('0→40km/h', sim.time - t0 > 12 && sim.time - t0 < 25, (sim.time - t0).toFixed(1) + 's');
    sim.train.setHandle(-7); run(sim, 40, () => sim.train.v === 0); check('B7で停止し動かない', !run(sim, 5, () => sim.train.v !== 0));
    sim = open(r.stations[6].s - 5); sim.train.setHandle(1); run(sim, 60, () => sim.safety.state === 'emergency'); check('停止信号を越えると非常ブレーキ', sim.safety.reason === '停止信号冒進');
    run(sim, 20); sim.train.setHandle(-7); sim.safety.acknowledge(); check('停車後に復帰', sim.safety.state === 'ok');
    sim = open(r.stations[0].s + 300); sim.train.setHandle(5); run(sim, 900, () => { sim.safety.idle = 0; return sim.safety.state === 'brake'; }); check('速度を出しすぎるとATSが作動', sim.safety.state === 'brake', Math.round(sim.train.kmh) + 'km/h');
  }
  if (only === 'beside') { // 並んだ別の路線: 間隔・本数・向き・角度・路線の数・高さを変えて、消えも重なりもしないこと
    const K = 111320 * Math.cos(35.7 * Math.PI / 180), build = (list) => { // list: [始点の横位置, 終点の横位置, 線路の本数, 逆向き, 高さ]
      const G = RA.Game.create(RA.cities[0], 'sandbox'), at = (x, y) => { G.do('addStation', { lon: 139.70 + x / K, lat: 35.70 + y / 110570 }); return G.lastAdded; };
      return { G, L: list.map(([y0, y1, tracks, rev, level = 'ground'], i) => { const s = [at(i * 7, y0), at(2500 + i * 60, (y0 + y1) / 2), at(5000 + i * 7, y1)]; if (rev) s.reverse(); G.do('addLine', { stops: s, mode: 'rail', level }); const l = G.line(G.lastAdded); for (const k of G.edgeKeys(l.stops, 'rail')) G.edges[k].tracks = tracks; return l; }) };
    };
    const look = (list, reverse = false) => {
      const { G, L } = build(list), m = new RA.Route(G, L[0], { reverse }), Q = L.slice(1).map((l) => new RA.Route(G, l, { proj: m.proj })); m.arrange(Q); const all = [m, ...Q]; let gap = 1e9, turn = 0, flip = 0;
      all.forEach((a, i) => all.slice(0, i).forEach((b) => a._beside(b).forEach((u, k) => { if (!u || Math.abs(u.dy) > 4.5) return; const p = a.pts[k], o = b.pts[u.j]; gap = Math.min(gap, Math.abs(u.x) - (p.R - p.L) / 2 - (o.R - o.L) / 2); if (Math.sign(u.x) !== u.side) flip++; })));
      for (const r of Q) r.pts.forEach((p, k) => { if (k) turn = Math.max(turn, Math.abs(p.h - r.pts[k - 1].h) * 57.3); }); return { gap, turn, flip, all };
    };
    const sum = (name, cases) => { let gap = 1e9, turn = 0, flip = 0, bad = ''; for (const [c, rev] of cases) { const v = look(c, rev); if (v.gap < 4.5 || v.flip || v.turn > 3) bad = bad || JSON.stringify(c) + ' 間隔' + v.gap.toFixed(1) + ' 逆転' + v.flip + ' 折れ' + v.turn.toFixed(1); gap = Math.min(gap, v.gap); turn = Math.max(turn, v.turn); flip += v.flip; } check(name, !bad, cases.length + '通り 最小間隔' + gap.toFixed(1) + 'm 折れ' + turn.toFixed(2) + '度 ' + bad); };
    const pick = []; for (const d of [2.7, 5.5, 8, 14]) for (const [a, b] of [[1, 1], [2, 2], [2, 4], [4, 2], [3, 8]]) for (const rev of [false, true]) pick.push([[[0, 0, a], [d, d, b, rev]], rev !== (d > 6)]); sum('2路線が並ぶ', pick);
    sum('3路線・4路線が並ぶ', [[[[0, 0, 2], [8, 8, 4], [16, 16, 2, true]]], [[[0, 0, 2], [16, 16, 2], [8, 8, 4, true]]], [[[0, 0, 4], [-9, -9, 2], [9, 9, 2]], true], [[[0, 0, 2], [6, 6, 1], [10, 10, 2], [18, 18, 4]]], [[[0, 0, 2], [18, 18, 4], [10, 10, 2, true], [6, 6, 1]]]]);
    sum('少しずつ近づく', [[[[0, 0, 2], [6, 80, 4]]], [[[0, 0, 2], [90, 8, 2, true]], true]]);
    { const v = look([[0, 0, 2, false, 'ground'], [6, 6, 2, false, 'elevated']]), d = v.all[1]._beside(v.all[0]).filter(Boolean).map((u) => u.dy); check('地上と高架が並んでも、高さは別のまま', Math.min(...d) > 4, Math.min(...d).toFixed(1) + 'm'); }
    { // 急行が、各駅停車だけの駅を通る。走る線路・駅の断面・向きを変えて、列車がいつも線路の上にいること
      let bad = '', n = 0, jump = 0; for (const lay of ['TPTTPT', 'TTPTTP', 'PTTTTP', 'TPTTTPT']) for (const lane of [0, 1]) for (const rev of [false, true]) for (const swap of [false, true]) {
        const G = RA.Game.create(RA.cities[0], 'sandbox'), at = (x) => { G.do('addStation', { lon: 139.70 + x / K, lat: 35.70 }); return G.lastAdded; }, a = at(0), b = at(2500), c = at(5000), add = (s) => { G.do('addLine', { stops: s, mode: 'rail', level: 'ground' }); const l = G.line(G.lastAdded); for (const k of G.edgeKeys(l.stops, 'rail')) G.edges[k].tracks = 4; return l; };
        const local = add([a, b, c]), fast = add(rev ? [c, a] : [a, c]); local.layouts = { [b]: lay }; fast.run = { [a + '>' + c]: lane, [c + '>' + a]: lane };
        const m = new RA.Route(G, swap ? fast : local), q = new RA.Route(G, swap ? local : fast, { proj: m.proj }); m.arrange([q]); n++;
        q._beside(m).forEach((u, i) => { if (!u || !u.same) return; for (const dir of [1, -1]) { const o = q.lane(i * 5, dir), o1 = q.lane(i * 5 + 5, dir); if (o === null) continue; const p = q.pts[i], x = u.x + (o - (p.L + p.R) / 2) * u.dir, t = u.j * 5, d = Math.min(...m.plan.pieces.filter((k) => !k.link && k.from <= t && k.to >= t).map((k) => Math.abs(m.plan.pieceOffset(k, t) - m.plan.own(t) - (m.pts[u.j].L + m.pts[u.j].R) / 2 - x))); if (i * 5 < q.length - 10 && o1 !== null) jump = Math.max(jump, Math.abs(o1 - o)); const link = q.plan.links.some((k) => i * 5 > k.s0 - 40 && i * 5 < k.s1 + 40); if (d > 0.9 && !link) bad = bad || [lay, lane, rev, swap, dir, i * 5, d.toFixed(1)].join(' '); } });
      }
      check('通過する列車も線路の上を走る', !bad && jump < 1, n + '通り 横の動きは5mで最大' + jump.toFixed(2) + 'm ' + bad); }
    { const { G, L } = build([[0, 0, 2], [3000, 3000, 2], [8, 8, 2], [9000, 9000, 2]]), m = new RA.Route(G, L[0]), ids = RA.linesNear(G, L[0], m).map((l) => l.id), one = RA.linesNear(G, L[0], m, 1).map((l) => l.id); check('近くを通る路線だけを選ぶ', ids.join() === [L[2].id].join() && one.length === 1, ids.join()); }
  } else
  if (only === 'tracks') { // 並行線路・ホームの形・番線・渡り線・通過駅・折り返し線
    const near = (r, a, b) => { let worst = 0; for (let s = a; s < b; s += 5) { const p = r.pts[Math.round(s / 5)], q = r.pts[Math.round(s / 5) + 1]; if (p && q) worst = Math.max(worst, Math.abs(q.h - p.h)); } return worst * 57.3; };
    for (const n of [1, 2, 3, 4, 6, 16]) {
      const { g, line } = make([3, 1, 2, 5], 'rail', 'elevated'); Object.values(g.edges).forEach((e) => { e.tracks = n; }); const r = new RA.Route(g, line), mid = (r.all[0].c + r.all[1].c) / 2, ex = r.extent(mid);
      const lanes = r.plan.pieces.filter((p) => !p.link && p.from <= mid && p.to >= mid).length, sh = r.plan.shapes[1];
      check(n + '線: 駅間の本数と幅、駅の断面', lanes === n && Math.abs(ex.R - ex.L - (n - 1) * 3.8) < 0.01 && sh.n === n && RA.hasFace(sh, r.plan.at[1] + sh.own), lanes + '本 幅' + (ex.R - ex.L).toFixed(1) + ' ' + RA.defaultLayout(n));
      let gap = 0; for (const p of r.plan.pieces) for (let s = p.from; s < p.to - 5; s += 5) gap = Math.max(gap, Math.abs(r.plan.pieceOffset(p, s + 5) - r.plan.pieceOffset(p, s))); check(n + '線: 軌道が途切れず滑らか', gap < 1.2, '5mで最大' + gap.toFixed(2) + 'm');
    }
    const drive = (name, setup, more) => {
      const { g, line, ids } = make([3, 1, 2, 5, 0], 'rail', 'elevated'); setup(g, line, ids);
      for (const reverse of [false, true]) {
        const r = new RA.Route(g, line, { reverse }), sim = new RA.Simulation(r, { timetable: RA.makeTimetable(r, 36000) }), S = sim.service; sim.autopilot.enabled = true; const done = run(sim, 5400, () => S.finished), err = Math.max(...S.stops.slice(1).map((x) => Math.abs(x.error === null ? 99 : x.error)));
        check(name + (reverse ? '(逆向き)' : ''), done && err < 5 && !Object.keys(S.penalties).length && more(r, S, reverse), S.score + '/' + S.maxScore + ' 誤差' + err.toFixed(1) + ' 折れ' + near(r, 0, r.length).toFixed(1) + '度 ' + JSON.stringify(S.penalties));
      }
    };
    drive('番線を変えると渡り線で移る', (g, l, ids) => { Object.values(g.edges).forEach((e) => { e.tracks = 4; }); l.plat = { [ids[2]]: { out: 0, back: 3 } }; }, (r) => r.plan.links.filter((k) => k.own).length === 2 && Math.abs(r.plan.at[2]) === 1);
    drive('外側の線を走る', (g, l) => { Object.values(g.edges).forEach((e) => { e.tracks = 4; }); l.lane = -1; }, (r) => r.plan.segs.every((q) => q.lane === -1) && r.plan.links.length === 0);
    drive('線路別の複々線', (g, l) => { Object.values(g.edges).forEach((e) => { e.tracks = 4; }); l.lane = -1; l.pair = true; }, (r, S, rev) => r.plan.segs.every((q) => q.lane === (rev ? 1 : -1)) && r.opposite((r.all[0].c + r.all[1].c) / 2) > 3);
    // 線路別: 本数が変わる境目で渡らない・対向列車と同じ線路にならない
    const apart = (r) => { let m = 1e9; for (let s = 0; s < r.length; s += 5) { const o = r.opposite(s); if (o !== null) m = Math.min(m, Math.abs(o)); } return m; };
    const half = (n) => (g, l, ids) => { Object.values(g.edges).forEach((e) => { e.tracks = 2; }); g.edges[RA.edgeKey(ids[1], ids[2], 'rail')].tracks = n; l.lane = -1; l.pair = true; l.layouts = { [ids[1]]: 'PTTPTT', [ids[2]]: 'PTTPTT' }; l.plat = { [ids[1]]: { out: 0, back: 1 }, [ids[2]]: { out: 0, back: 1 } }; };
    drive('線路別で2線と4線がつながる', half(4), (r) => r.plan.links.length === 0 && apart(r) > 3.5);
    drive('線路別で駅ごとに番線が違う', (g, l, ids) => { Object.values(g.edges).forEach((e) => { e.tracks = 4; }); l.pair = true; l.layouts = { [ids[1]]: 'TPTTPT', [ids[2]]: 'TTPTTP' }; l.plat = { [ids[1]]: { out: 1, back: 2 }, [ids[2]]: { out: 2, back: 3 } }; }, (r) => r.plan.links.filter((k) => k.own).length === 2 && apart(r) > 3.5);
    drive('往復で別々の走る線路(記録どおり)', (g, l, ids) => { Object.values(g.edges).forEach((e) => { e.tracks = 4; }); l.run = {}; ids.forEach((a, i) => { if (i) { l.run[ids[i - 1] + '>' + a] = 0; l.run[a + '>' + ids[i - 1]] = 0; } }); }, (r) => r.plan.segs.every((q) => q.lane === -1 && q.opp === 2) && apart(r) > 11);
    { // 曲線の半径まで分かっている線路: 駅で形が変わらない
      const { g, line, ids } = make([3, 1, 2, 5, 0], 'rail', 'ground'), A = g.station(ids[0]), Z = g.station(ids[4]), P = (t, d) => [A.lon + (Z.lon - A.lon) * t, A.lat + (Z.lat - A.lat) * t + d], poly = [P(0, 0), P(0.3, 0.02), P(0.7, -0.01), P(1, 0)], on = (i, t) => [poly[i][0] + (poly[i + 1][0] - poly[i][0]) * t, poly[i][1] + (poly[i + 1][1] - poly[i][1]) * t];
      [[1, on(0, 0.5)], [2, on(1, 0.5)], [3, on(2, 0.5)]].forEach(([i, q]) => { Object.assign(g.station(ids[i]), { lon: q[0], lat: q[1] }); });
      const set = (i, via) => { const e = g.edges[RA.edgeKey(ids[i], ids[i + 1], 'rail')]; e.via = via; e.rad = via.map(() => 600); }; set(0, []); set(1, [poly[1]]); set(2, [poly[2]]); set(3, []);
      const a = new RA.Route(g, line), h = { ...line, stops: [ids[0], ids[4]], builtStops: [] }, k = RA.edgeKey(ids[0], ids[4], 'rail'); g.edges[k] = { ...g.edges[RA.edgeKey(ids[0], ids[1], 'rail')], via: [poly[1], poly[2]], rad: [600, 600] };
      const b = new RA.Route(g, h); let far = 0; b.pts.forEach((p, i) => { if (i % 10 || i > b.pts.length - 40 || i < 40) return; let m = 1e9; for (const q of a.pts) m = Math.min(m, Math.hypot(p.x - q.x, p.z - q.z)); far = Math.max(far, m); });
      check('停車駅が違っても同じ線路なら形が一致', far < 3 && near(a, 0, a.length) < 3, far.toFixed(2) + 'm'); }
    drive('通過駅', (g, l, ids) => { l.pass = [ids[1], ids[3]]; }, (r, S) => S.stops.length === 3 && r.all.length === 5);
    drive('待避線のある駅(島式2面4線)', (g, l, ids) => { l.layouts = { [ids[2]]: 'TPTTPT' }; l.plat = { [ids[2]]: { out: 0, back: 3 } }; }, (r) => r.plan.links.length === 0 && r.plan.shapes[2].n === 4);
    drive('島式ホーム(右側のドア)', (g, l, ids) => { l.layouts = { [ids[1]]: 'TPT' }; }, (r) => r.doorsRight(r.all.find((x) => r.plan.shapes[x.i].platforms.length === 1)));
    drive('折り返し線', (g, l) => { l.tail = { start: true, end: true }; }, (r, S) => S.stops[S.stops.length - 1].tail && r.plan.links.length === 2);
    drive('区間で本数が変わる', (g, l) => { Object.values(g.edges).forEach((e, i) => { e.tracks = [2, 4, 1, 6][i % 4]; }); }, () => true);
    { const g = RA.Game.create(RA.cities[0], "sandbox"), st = (lon, lat) => { g.do("addStation", { lon, lat }); return g.lastAdded; }, a = [st(139.70, 35.70), st(139.76, 35.70)], b = [st(139.73, 35.68), st(139.73, 35.72)];
      g.do("addLine", { stops: a, mode: "rail", level: "ground" }); const A = g.lastAdded; g.do("addLine", { stops: b, mode: "rail", level: "ground" }); const B = g.lastAdded;
      for (const over of [true, false]) { const c = RA.crossings(g, g.line(A))[0], err = g.do("flyover", { key: c.key, t: c.t, level: RA.clearLevel(0, over) }), p = new RA.Route(g, g.line(A)), q = new RA.Route(g, g.line(B), { proj: p.proj }); let m = [1e9]; p.pts.forEach((u) => q.pts.forEach((v) => { const d = Math.hypot(u.x - v.x, u.z - v.z); if (d < m[0]) m = [d, u.y - v.y]; })); const steep = Math.max(...p.pts.map((u) => Math.abs(u.g))); check("立体交差の高低差と勾配" + (over ? "(上)" : "(下)"), !err && (over ? m[1] > 8.4 : m[1] < -8.4) && steep <= 30.5, m[1].toFixed(1) + "m " + steep.toFixed(1) + "‰"); g.undo(); } }
    { const g = RA.Game.create(RA.cities[0], 'sandbox'), at = (lon, lat) => { g.do('addStation', { lon, lat }); return g.lastAdded; }, line = (a, b) => { g.do('addLine', { stops: [a, b], mode: 'rail', level: 'ground' }); return g.lastAdded; }, A = line(at(139.70, 35.70), at(139.715, 35.70)); line(at(139.7075, 35.69), at(139.7075, 35.71));
      const go = (over) => { const c = RA.crossings(g, g.line(A))[0]; return [g.do('flyover', { key: c.key, t: c.t, level: RA.clearLevel(0, over) }), Math.sign(RA.crossings(g, g.line(A))[0].diff), RA.crossings(g, g.line(A))[0].flat]; }, r = [true, false, true, true, false].map(go); check('立体交差の上下を何度でも入れ替えられる', r.every((x, i) => !x[0] && !x[2] && x[1] === [1, -1, 1, 1, -1][i]), JSON.stringify(r)); }
    const bad = RA.checkLayout('TT'); check('ホームのない駅は断る', !!bad.error); check('断面を整える', RA.checkLayout('ppt tP').layout === 'PTTP');
  } else
  if (only === 'from') { // 途中の駅から出発
    const go = (name, line, g, reverse, k, count) => {
      const list = RA.departures(line, reverse), d = list[k], r = new RA.Route(g, d.line, { reverse }), tt = RA.makeTimetable(r, 36000, d.from);
      for (const leader of [false, true]) {
        const sim = new RA.Simulation(r, { start: 36000, leader, timetable: tt, from: d.from }), S = sim.service, at = S.current.id === d.id && Math.abs(S.distance) < 0.01; sim.autopilot.enabled = true;
        const done = run(sim, 7200, () => S.finished), ran = S.stops.slice(S.first + 1), err = Math.max(...ran.map((x) => Math.abs(x.error === null ? 99 : x.error)));
        check(name + (leader ? '+先行列車' : ''), at && done && ran.length === count && S.maxScore === count * 200 && err < 2.5 && !Object.keys(S.penalties).length && tt[d.from].dep === 36030 && (!RA.isLoop(line.stops) || ran[count - 1].id === line.stops[0]), S.stops[S.first].name + '→' + ran.map((x) => x.name).join('→') + ' ' + S.score + '/' + S.maxScore);
      }
    };
    const a = make([3, 1, 2, 5, 0, 4], 'rail', 'elevated');
    go('始発から', a.line, a.g, false, 0, 5); go('途中から', a.line, a.g, false, 2, 3); go('終点の1つ手前から', a.line, a.g, false, 4, 1); go('逆向きの途中から', a.line, a.g, true, 1, 4);
    const p = { ...a.line, pass: [a.ids[1]] }, ids = RA.departures(p).map((x) => x.id); check('通過駅と終点は選べない', !ids.includes(a.ids[1]) && !ids.includes(a.ids[5]) && ids.length === 4); go('通過駅がある路線の途中から', p, a.g, false, 1, 3);
    const t = { ...a.line, tail: { end: true } }; go('引き上げ線がある路線の途中から', t, a.g, false, 4, 2);
    const o = make([3, 1, 2, 5, 0, 4], 'rail', 'elevated', 'loop'), before = o.line.stops.join(); go('環状線の終点から1周', o.line, o.g, false, 0, 6); go('環状線の途中から終点まで', o.line, o.g, false, 2, 4); go('環状線の途中から逆回り', o.line, o.g, true, 2, 4); check('元の路線は変わらない', o.line.stops.join() === before);
    { // 環状線の終点を変える
      const id = o.line.id, L = () => o.g.line(id), at = o.ids[4], ring = (s) => { const k = s.indexOf(at); return [...s.slice(k, -1), ...s.slice(0, k)].join(); }, was = ring(L().stops), km = o.g.lineKm(L()); o.g.do('construct'); o.g.do('addService', { id, kind: '快速', pass: [o.ids[1]] }); const fast = o.g.lines.find((x) => x.kind).id;
      check('通過する種別がある駅は終点にできない', o.g.do('loopEnd', { id, station: o.ids[1] }) !== null); const err = o.g.do('loopEnd', { id, station: at });
      check('終点を変えても並びと長さは同じ', !err && L().stops[0] === at && RA.isLoop(L().stops) && L().stops.slice(0, -1).join() === was && Math.abs(o.g.lineKm(L()) - km) < 1e-6 && L().stops.join() === L().builtStops.join() && o.g.line(fast).stops.join() === L().stops.join(), err || '');
      const miss = []; for (const rev of [false, true]) RA.departures(L(), rev).forEach((d) => { const q = RA.nextTrain(o.g, d.line, rev, 600, d.from); if (!q) miss.push(d.id); }); check('環状線はどの駅からでも時刻表の列車に乗れる', !miss.length, miss.join());
      go('終点を変えた環状線の途中から', L(), o.g, false, 3, 3); o.g.do('loopEnd', { id }); check('終点の自動', RA.loopEnds(o.g, L()).includes(L().stops[0]) && L().stops[0] === RA.bestLoopEnd(o.g, L())); o.g.undo(); check('終点を元に戻せる', L().stops[0] === at);
    }
  } else
  if (only === 'hills') { // 人工の山・谷・川
    for (const mode of ['tram', 'metro', 'rail', 'hsr']) for (const level of ['ground', 'elevated', 'tunnel']) {
      const { g, line } = make([3, 1, 2, 5, 0, 4], mode, level), spec = RA.vehicles[mode];
      const terrain = { height: (x, z) => 120 + 110 * Math.sin(x / 900) * Math.cos(z / 1100) + 6 * Math.sin(x / 90), far: () => 0 }, water = (x, z) => Math.abs(z - 3000) < 80;
      const r = new RA.Route(g, line, { terrain, water }), steep = Math.max(...r.pts.map((p) => Math.abs(p.g)));
      const flat = Math.max(...r.stations.flatMap((s) => r.pts.slice(Math.ceil(s.from / 5), Math.floor(s.to / 5)).map((p) => Math.abs(p.g))));
      const n = RA.modes[mode].name + ' ' + level;
      check(n + ' 勾配と駅の平らさ', steep <= spec.maxGrade + 0.5 && flat < 3, steep.toFixed(1) + '‰ 駅' + flat.toFixed(1) + '‰ ' + r.zones.map((z) => z.kind[0] + Math.round(z.to - z.from)).join(' ').slice(0, 90));
      check(n + ' 構造が途切れない', r.zones[0].from === 0 && r.zones.every((z, i, a) => !i || z.from === a[i - 1].to));
      if (level !== 'tunnel') check(n + ' 川に沈まない', r.pts.every((p) => !p.wet || p.d < -4 || p.d > 1), '最低' + Math.min(...r.pts.filter((p) => p.wet).map((p) => p.d)).toFixed(1) + 'm');
      const sim = new RA.Simulation(r, { start: 36000, weather: level === 'elevated' ? 'rain' : 'clear', timetable: RA.makeTimetable(r, 36000) }), S = sim.service; sim.autopilot.enabled = true;
      const done = run(sim, 7200, () => S.finished), err = Math.max(...S.stops.slice(1).map((x) => Math.abs(x.error === null ? 99 : x.error)));
      check(n + ' 坂道で完走', done && err < 3 && !Object.keys(S.penalties).length, S.score + '/' + S.maxScore + ' 誤差' + err.toFixed(2) + ' ' + JSON.stringify(S.penalties) + (done ? '' : ' 停止中: 残り' + S.distance.toFixed(1) + 'm ' + sim.train.label() + ' 速度' + sim.train.v.toFixed(2) + ' 勾配' + (sim.train.grade || 0).toFixed(1) + ' ATS ' + sim.safety.state + sim.safety.reason + ' 駅' + S.index + ' ' + S.current.state));
    }
  } else
  for (const mode of only ? [only] : ['tram', 'metro', 'rail', 'hsr']) {
    if (mode === 'base') continue;
    const { g, line } = make([3, 1, 2, 5, 0, 4], mode, mode === 'metro' ? 'tunnel' : 'elevated');
    const r = new RA.Route(g, line), p0 = performance.now(), tt = RA.makeTimetable(r, 36000);
    log(RA.modes[mode].name + ': ダイヤ作成 ' + Math.round(performance.now() - p0) + 'ms');
    for (const [weather, leader] of [['clear', false], ['rain', true]]) {
      const sim = new RA.Simulation(r, { start: 36000, weather, leader, timetable: tt }), S = sim.service; let low = 3;
      sim.autopilot.enabled = true;
      const done = run(sim, 7200, () => { const n = sim.signalling.nextAfter(sim.train.s); if (n && !n.terminus && sim.train.v > 3) low = Math.min(low, n.aspect); return S.finished; });
      const err = Math.max(...S.stops.slice(1).map((x) => Math.abs(x.error === null ? 99 : x.error))), late = Math.max(...S.stops.slice(1).map((x) => x.actualArr - x.arr));
      check(RA.modes[mode].name + ' 完走 ' + weather + (leader ? '+先行列車' : ''), done && err < 2.5 && !Object.keys(S.penalties).length, S.score + '/' + S.maxScore + ' 誤差' + err.toFixed(2) + 'm 遅れ' + Math.round(late) + 's 最低現示' + low + ' ' + JSON.stringify(S.penalties));
    }
  }
  log(failed ? '=== ' + failed + ' FAILED ===' : '=== ALL PASSED ===');
})(window.RA);
