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
    r.stations.forEach((st, i) => { const s = g.station(line.stops[i]), p = r.proj.toXZ(s.lon, s.lat), q = r.at(st.c); off = Math.max(off, Math.hypot(p.x - q.x, p.z - q.z)); });
    for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], b = r.pts[i]; turn = Math.max(turn, Math.abs(b.h - a.h)); jump = Math.max(jump, Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - 5)); }
    check('線路が全駅の中心を通る', off < 0.5, off.toFixed(3) + 'm');
    check('線路に折れがない', turn < 0.12 && jump < 0.1, '5mで最大' + (turn * 57.3).toFixed(2) + '度 間隔差' + jump.toFixed(3));
    check('経由点で線路が延びる', r.length > 28000, Math.round(r.length) + 'm 制限' + r.limits.map((l) => l.kmh).join(','));
    check('信号の順序', r.signals.every((s, i, a) => !i || s.s > a[i - 1].s), r.signals.length + '基');
    const back = new RA.Route(g, line, { reverse: true });
    check('逆向きも同じ長さ', Math.abs(back.length - r.length) < 1);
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
        check(name + (leader ? '+先行列車' : ''), at && done && ran.length === count && S.maxScore === count * 200 && err < 2.5 && !Object.keys(S.penalties).length && tt[d.from].dep === 36030 && (!RA.isLoop(line.stops) || ran[count - 1].id === d.id), S.stops[S.first].name + '→' + ran.map((x) => x.name).join('→') + ' ' + S.score + '/' + S.maxScore);
      }
    };
    const a = make([3, 1, 2, 5, 0, 4], 'rail', 'elevated');
    go('始発から', a.line, a.g, false, 0, 5); go('途中から', a.line, a.g, false, 2, 3); go('終点の1つ手前から', a.line, a.g, false, 4, 1); go('逆向きの途中から', a.line, a.g, true, 1, 4);
    const p = { ...a.line, pass: [a.ids[1]] }, ids = RA.departures(p).map((x) => x.id); check('通過駅と終点は選べない', !ids.includes(a.ids[1]) && !ids.includes(a.ids[5]) && ids.length === 4); go('通過駅がある路線の途中から', p, a.g, false, 1, 3);
    const t = { ...a.line, tail: { end: true } }; go('引き上げ線がある路線の途中から', t, a.g, false, 4, 2);
    const o = make([3, 1, 2, 5, 0, 4], 'rail', 'elevated', 'loop'), before = o.line.stops.join(); go('環状線の途中から1周', o.line, o.g, false, 2, 6); go('環状線の途中から逆回り', o.line, o.g, true, 2, 6); check('元の路線は変わらない', o.line.stops.join() === before);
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
