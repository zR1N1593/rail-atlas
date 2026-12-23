(function (RA) {
  let failed = 0;
  const log = (t) => document.body.append(t + '\n');
  const check = (name, ok, info) => { if (!ok) failed++; log((ok ? 'PASS ' : 'FAIL ') + name + (info !== undefined ? '  [' + info + ']' : '')); };
  const setup = (cityId, mode, names, lineMode = 'metro', level = 'elevated') => {
    const city = RA.cities.find((c) => c.id === cityId), g = RA.Game.create(city, mode);
    const ids = names.map((n) => { const c = city.centres.find((x) => x[0] === n); g.do('addStation', { lon: c[1], lat: c[2], name: n }); return g.lastAdded; });
    g.do('addLine', { stops: ids, mode: lineMode, level });
    return { g, ids, city, line: g.lines[0] };
  };
  const LINE = ['池袋', '新宿', '渋谷', '品川', '東京', '上野'];
  const t0 = performance.now(), D = new RA.Demand(RA.cities[0]);
  check('需要: マスが作られ計算が速い', D.cells.length > 300 && performance.now() - t0 < 3000, D.cells.length + 'マス ' + Math.round(performance.now() - t0) + 'ms');

  { const { g, line } = setup('tokyo', 'normal', LINE);
    check('着工前は利用者ゼロ', RA.assign(g, D).riders === 0);
    const est = RA.estimate(g), cash = g.cash;
    check('着工できる', g.do('construct') === null, RA.money(est.total));
    check('費用が引かれる', Math.abs(cash - est.total - g.cash) < 1e-6);
    check('二重に着工できない', g.do('construct') !== null);
    const t = performance.now(), r = g.result = RA.assign(g, D);
    check('利用者と利益が出る', r.riders > 50000 && r.profit > 0, RA.num(r.riders) + '人 収入' + RA.money(r.revenue) + ' 利益' + RA.money(r.profit) + '/日 回収' + Math.round(est.total / r.profit) + '日 混雑' + Math.round(r.lines[line.id].maxCrowd * 100) + '% ' + Math.round(performance.now() - t) + 'ms');
    const sum = Object.values(r.lines).reduce((a, x) => a + x.revenue, 0);
    check('路線別収入の合計が全体と一致', Math.abs(sum - r.revenue) < 1e-6);
    const c0 = g.cash; g.time = 0; g.today = { riders: 0, revenue: 0, upkeep: 0, construction: 0, interest: 0 };
    for (let i = 0; i < 1440 / 7; i++) RA.advance(g, Math.min(7, 1440 - i * 7));
    check('1日進めた収支が日次利益と一致', Math.abs(g.cash - c0 - r.profit) < 1e-6 && g.history.length === 1);
    const cheap = r.riders; g.do('fare', { base: 900, perKm: 60 });
    check('値上げで利用者が減る', RA.assign(g, D).riders < cheap * 0.8);
    g.do('fare', { base: 180, perKm: 15 });
    g.do('lineService', { id: line.id, headway: 20 });
    check('減便で利用者が減り混雑する', RA.assign(g, D).riders < cheap);
    const back = RA.Game.fromJSON(JSON.parse(JSON.stringify(g)));
    check('保存して読み戻しても同じ', JSON.stringify(back) === JSON.stringify(g) && RA.assign(back, D).riders === RA.assign(g, D).riders);
  }
  { const { g, ids, line } = setup('tokyo', 'normal', LINE);
    const before = JSON.stringify(g.stations);
    g.do('removeStation', { id: ids[2] });
    check('駅の撤去で路線がつながり直す', g.lines[0].stops.length === 5 && Object.keys(g.edges).length === 4);
    g.undo(); check('元に戻す', JSON.stringify(g.stations) === before && g.lines[0].stops.length === 6);
    g.redo(); check('やり直す', g.lines[0].stops.length === 5); g.undo();
    check('同じ駅は追加できない', g.do('appendStop', { id: line.id, station: ids[2] }) !== null);
    g.do('appendStop', { id: line.id, station: ids[0] });
    check('始発駅を選ぶと環状線', RA.isLoop(g.lines[0].stops));
    g.mode = 'sandbox'; g.do('construct'); g.do('removeStation', { id: ids[2] });
    check('営業中の駅を撤去しても壊れない', RA.assign(g, D).riders >= 0 && g.lines[0].stops[0] === g.lines[0].stops[g.lines[0].stops.length - 1]);
  }
  { const { g } = setup('tokyo', 'normal', LINE, 'metro', 'tunnel');
    g.cash = 10; check('資金不足では着工できない', g.do('construct') !== null && !g.stations[0].built);
    g.do('loan', { amount: 500 }); check('融資', g.cash === 510 && g.loan === 500);
  }
  { // 線路の編集
    const { g, line, ids } = setup('tokyo', 'sandbox', LINE), key = RA.edgeKey(ids[0], ids[1], 'metro'), id = line.id, cur = () => g.line(id);
    check('本数は1〜16、間隔は3.8〜20m', g.do('trackCount', { id, key, tracks: 40, spacing: 99 }) === null && g.edges[key].tracks === 16 && g.edges[key].spacing === 20); g.undo(); check('本数を元に戻す', !g.edges[key].tracks);
    g.do('trackCount', { id, tracks: 4 }); check('全区間をまとめて変える', Object.values(g.edges).every((e) => e.tracks === 4)); const cost4 = RA.estimate(g).items.track; g.do('trackCount', { id, tracks: 2 }); check('本数で費用が変わる', cost4 > RA.estimate(g).items.track * 1.5); g.do('trackCount', { id, tracks: 4 });
    check('渡り線', g.do('addCross', { key, a: 0, b: 1 }) === null && g.edges[key].cross.length === 1); check('同じ軌道への渡り線は断る', g.do('addCross', { key, a: 2, b: 2 }) !== null); g.do('trackCount', { id, key, tracks: 1 }); check('本数を減らすと、なくなった軌道の渡り線も消える', g.edges[key].cross.length === 0);
    check('ホームのない断面は断る', g.do('stationLayout', { id, station: ids[1], layout: 'TT' }) !== null); g.do('stationLayout', { id, station: ids[1], layout: 'TPTTPT' }); g.do('platformFor', { id, station: ids[1], dir: 'back', track: 3 }); check('断面と番線', cur().layouts[ids[1]] === 'TPTTPT' && cur().plat[ids[1]].back === 3); g.do('stationLayout', { id, station: ids[1], layout: 'TPT' }); check('線路を減らすと番線の指定も外れる', cur().plat[ids[1]].back === undefined);
    g.do('construct'); const D0 = RA.assign(g, D), t0 = RA.timetable(g, cur(), cur().stops).oneWay; check('始発駅は通過にできない', g.do('passStop', { id, station: ids[0] }) !== null); g.do('passStop', { id, station: ids[2] }); const D1 = RA.assign(g, D); check('通過駅は乗れず、所要時間が縮む', D0.stations[ids[2]] > 0 && D1.stations[ids[2]] === 0 && RA.timetable(g, cur(), cur().stops).oneWay < t0, t0.toFixed(1) + '→' + RA.timetable(g, cur(), cur().stops).oneWay.toFixed(1) + '分');
    g.do('lineTail', { id, end: 'end', on: true }); g.do('lineLane', { id, lane: -1, pair: true }); const back = RA.Game.fromJSON(JSON.parse(JSON.stringify(g))); check('線路の編集も保存できる', JSON.stringify(back) === JSON.stringify(g)); g.do('removeStation', { id: ids[1] }); check('駅を撤去すると、その駅の設定も消える', !cur().layouts[ids[1]]);
  }
  { // 立体交差
    const g = RA.Game.create(RA.cities[0], 'sandbox'), st = (lon, lat) => { g.do('addStation', { lon, lat }); return g.lastAdded; }, a = [st(139.70, 35.70), st(139.76, 35.70)], b = [st(139.73, 35.68), st(139.73, 35.72)];
    g.do('addLine', { stops: a, mode: 'rail', level: 'ground' }); const A = g.lastAdded; g.do('addLine', { stops: b, mode: 'rail', level: 'ground' }); const c = RA.crossings(g, g.line(A))[0]; check('交差を見つける', c && c.flat && Math.abs(c.t - 0.5) < 0.02 && RA.crossings(g, g.line(A)).length === 1);
    check('上を越える立体交差', g.do('flyover', { key: c.key, t: c.t, level: RA.clearLevel(0, true) }) === null && !RA.crossings(g, g.line(A))[0].flat && Math.abs(RA.edgeLevel(g.edges[c.key], 0.02)) < 0.01); g.undo(); check('立体交差を元に戻す', RA.crossings(g, g.line(A))[0].flat);
    check('駅に近すぎると断る', g.do('flyover', { key: c.key, t: 0.03, level: 1 }) !== null);
  }
  { // 列車は瞬間移動しない(折返し・環状の継ぎ目を含む)
    for (const loop of [false, true]) {
      const { g, ids } = setup('tokyo', 'sandbox', LINE);
      if (loop) g.do('appendStop', { id: g.lines[0].id, station: ids[0] });
      const l = g.lines[0], tt = RA.timetable(g, l, l.stops), n = l.stops.length - 1;
      let max = 0, p = RA.trainPositions(tt, l.headway, 600);
      for (let m = 600.05; m < 600 + tt.lap * 2; m += 0.05) {
        const q = RA.trainPositions(tt, l.headway, m);
        q.forEach((x, i) => { let d = Math.abs(x.seg + x.t - p[i].seg - p[i].t); if (loop) d = Math.min(d, n - d); max = Math.max(max, d); });
        p = q;
      }
      check('列車の動きが連続' + (loop ? '(環状)' : '(往復)'), max < 0.06, max.toFixed(3) + ' ' + tt.trains + '編成');
    }
  }
  for (const c of RA.cities.concat(RA.genericCity(10, 50))) {
    const { g } = setup.call(null, c.id === 'custom' ? 'tokyo' : c.id, 'sandbox', (c.id === 'custom' ? RA.cities[0] : c).centres.slice(0, 5).map((x) => x[0]));
    g.do('construct');
    const d = c.id === 'custom' ? new RA.Demand(c) : new RA.Demand(g.city), r = RA.assign(g, d);
    check('都市: ' + c.name, d.cells.length > 100 && (c.id === 'custom' || r.riders > 10000), RA.num(r.riders) + '人/日 利益' + RA.money(r.profit));
  }
  { // ダイヤ: 追い越しと重なり
    const g = RA.Game.create(RA.cities[0], 'sandbox'), id = []; for (let i = 0; i < 12; i++) { g.do('addStation', { name: 'S' + i, lon: 139.6 + i * 0.015, lat: 35.7 }); id.push(g.lastAdded); }
    g.do('addLine', { stops: id, mode: 'rail', level: 'ground' }); const L = g.lastAdded; g.do('lineService', { id: L, headway: 6 }); g.do('construct');
    check('種別を追加できる', g.do('addService', { id: L, kind: '急行', pass: id.filter((x, i) => i % 4), headway: 12 }) === null && g.lines.length === 2 && g.lines[1].builtStops.length === 12 && g.lines[1].pass.length === 8 && g.lines[0].group === g.lines[1].group);
    const E = g.lines[1].id, same = (d) => { let n = 0; const m = new Map(); for (const q of d.trains) for (let k = 0; k < q.stops.length - 1; k++) { const key = q.stops[k] + '>' + q.stops[k + 1]; if (!m.has(key)) m.set(key, []); m.get(key).push([q.dep[k], q.arr[k + 1]]); } for (const l of m.values()) { l.sort((a, b) => a[0] - b[0]); for (let i = 1; i < l.length; i++) if (l[i][0] - l[i - 1][0] < 1.49 || l[i][1] - l[i - 1][1] < 1.49) n++; } return n; };
    const mean = (d) => { const t = d.trains.filter((q) => q.line === E); return t.reduce((a, q) => a + q.arr[11] - q.dep[0], 0) / t.length; }, a = RA.makeDiagram(g); check('同じ線路の列車が重ならない(待避線なし)', same(a) === 0 && a.dropped === 0 && a.yields === 0, a.trains.length + '本 急行' + mean(a).toFixed(1) + '分');
    for (const l of g.lines) for (const i of [4, 8]) g.do('stationLayout', { id: l.id, station: id[i], layout: 'TPTTPT' }); const b = RA.makeDiagram(g); check('待避線があると各停が道を譲り、急行が速くなる', same(b) === 0 && b.yields > 20 && mean(b) < mean(a) - 1, '待避' + b.yields + '本 急行' + mean(b).toFixed(1) + '分');
    const l1 = g.line(L), q0 = b.trains.find((q) => q.line === L), pos = RA.trainsAt(g, q0.dep[3] + 0.01).find((x) => x.train.dep[0] === q0.dep[0] && x.line === L && x.dir === q0.dir); check('地図の列車が時刻表と合う', pos && pos.seg === (q0.dir > 0 ? 3 : 7));
    check('自動生成と取り消し', g.do('autoDiagram', { target: 1 }) === null && !!g.line(L).periods && (g.undo(), !g.line(L).periods)); const w = RA.stationBoard(g, id[1], [E]); check('通過する駅の時刻表には出ない', w.length === 0 && RA.stationBoard(g, id[4], [E]).length > 100);
    { const n = [g.lines.length, g.stations.length]; check('路線の一斉削除と取り消し', g.do('clearLines', { stations: true }) === null && !g.lines.length && !g.stations.length && !Object.keys(g.edges).length && !g.groups.length && (g.undo(), g.lines.length === n[0] && g.stations.length === n[1])); check('一部の路線だけ削除', g.do('clearLines', { ids: [E], stations: true }) === null && g.lines.length === 1 && g.stations.length === n[1]); g.undo(); }
    check('保存して読み直せる', JSON.stringify(RA.Game.fromJSON(JSON.parse(JSON.stringify(g)))) === JSON.stringify(g)); void l1;
  }

  log(failed ? '=== ' + failed + ' FAILED ===' : '=== ALL PASSED ===');
})(window.RA);
