// 線路を編集する道具。tools.js から呼ばれる。道具ごとに { hint, click, move, down, drag, up, dbl, right, leave }
(function (RA) {
  const M = RA.toolModes = {}, ll = (e) => ({ lon: e.lngLat.lng, lat: e.lngLat.lat });
  const perPx = (view, lat) => 40075016 * Math.cos(lat * Math.PI / 180) / (512 * 2 ** view.map.getZoom()); // 1画素が何mか
  RA.trackDefaults = () => ({ mode: 'rail', level: 0, tracks: 2, aim: 90, fly: true, beside: true, base: 'none', keep: true });
  const gapOf = (e, n) => { const w = (k, s) => (k - 1) * Math.max(3.8, s || 3.8) / 2; return w(e.tracks || 2, e.spacing) + w(n) + 5; }; // 並べるときの、線路の中心どうしの間隔
  // 押す位置を、駅・線路・並び・道路に吸い付ける
  function snap(t, e) {
    const { app } = t, v = app.view, g = app.game, o = t.track, pos = ll(e), hit = v.pick(e.point); if (hit && hit.type === 'station') { const s = g.station(hit.id); return { id: hit.id, lon: s.lon, lat: s.lat, what: s.node ? '線路の端につなぐ' : s.name + '駅につなぐ' }; }
    const px = perPx(v, pos.lat); let best = null; const E = Object.keys(g.edges); if (!t._shapes || t._shapes.of !== g.edges || t._shapes.n !== E.length || t._shapes.rev !== g.undoStack.length) { t._shapes = { of: g.edges, n: E.length, rev: g.undoStack.length, box: new Map(), sh: new Map() }; for (const k of E) { const q = RA.parseEdge(k), P = [g.station(q.a), ...(g.edges[k].via || []).map(([lon, lat]) => ({ lon, lat })), g.station(q.b)]; t._shapes.box.set(k, [Math.min(...P.map((p) => p.lon)), Math.max(...P.map((p) => p.lon)), Math.min(...P.map((p) => p.lat)), Math.max(...P.map((p) => p.lat))]); } }
    const pad = Math.max(90, px * 16) / 90000; for (const [k, b] of t._shapes.box) { if (pos.lon < b[0] - pad || pos.lon > b[1] + pad || pos.lat < b[2] - pad || pos.lat > b[3] + pad) continue; if (!t._shapes.sh.has(k)) t._shapes.sh.set(k, RA.trackShape(g, k)); const at = RA.locate(t._shapes.sh.get(k), pos); if (!best || at.d < best.d) best = { ...at, key: k }; }
    const near = best ? gapOf(g.edges[best.key], o.tracks) : 0; if (best && best.d < (o.beside ? Math.max(near * 0.5, px * 5) : Math.max(6, px * 9)) && RA.parseEdge(best.key).mode === o.mode) return { key: best.key, lon: best.lon, lat: best.lat, what: '線路の途中から分かれる・合わさる' };
    if (o.beside && best) { const gap = near, sh = t._shapes.sh.get(best.key), p = sh.proj.toXZ(pos.lon, pos.lat), side = (p.x - best.p.x) * -best.h.z + (p.z - best.p.z) * best.h.x > 0 ? 1 : -1; if (best.d < gap + Math.max(12, px * 14)) { const q = sh.proj.toLonLat({ x: best.p.x - best.h.z * gap * side, z: best.p.z + best.h.x * gap * side }); return { lon: q[0], lat: q[1], beside: { key: best.key, s: best.s, d: gap * side }, what: 'となりの線路に並べる' }; } }
    const base = !t.flip ? o.base : o.base === 'none' ? 'road' : 'none'; // Ctrl を押している間は、吸い付きの有無が逆になる
    if (base !== 'none') { const q = app.snap.near(base, pos, Math.max(12, px * 14)); if (q) return { lon: q.lon, lat: q.lat, base, what: base === 'road' ? '道路に沿う' : '実在の線路に沿う' }; }
    return pos;
  }
  const midOf = (t, a, b) => { const g = t.app.game; if (a.beside && b.beside && g.edges[a.beside.key] && g.edges[b.beside.key]) { const p = RA.besidePath(g, a.beside, b.beside, a.beside.d); if (p) return p; } if (a.base && b.base === a.base) return t.app.snap.path(a.base, a, b) || []; return []; };
  const args = (t, a, b) => {
    const q = { from: a, to: b, mid: midOf(t, a, b), mode: t.track.mode, level: t.track.level, tracks: t.track.tracks, aim: t.track.aim }; if (!a.base || a.base !== b.base) return q;
    for (const loose of [null, 7, 12, 20, 35]) { const mid = loose ? t.app.snap.path(a.base, a, b, loose) || [] : q.mid; if (!RA.previewTrack(t.app.game, { ...q, mid }).error) return { ...q, mid }; } return q; // 曲線が収まるまで、点を減らしてなめらかにする
  };
  const start = (t, q) => { t.from = q; };

  M.track = {
    hint: (t) => (t.info ? t.info : t.from ? '次の点を押す。右クリックで1つ戻す、Enter・Esc・ダブルクリックで終わり' : '線路を引き始める所を押す(駅・線路の途中・何もない所)'),
    click(t, e) {
      if (e.originalEvent.detail > 1) return; const q = snap(t, e); if (!t.from) { start(t, q); return t.app.refresh(); }
      const a = args(t, t.from, q); if (!t.app.do('drawTrack', { ...a, fly: t.track.fly, chain: true, oneWay: t.track.tracks === 1 && t.track.oneWay })) return; const g = t.app.game, id = g.lastAdded, s = g.station(id); t.pieces.push(t.from);
      const end = !!(q.id || q.key) || !(t.track.keep || e.originalEvent.shiftKey); start(t, end ? null : { id, lon: s.lon, lat: s.lat, ...(q.beside ? { beside: q.beside } : {}), ...(q.base ? { base: q.base } : {}) }); if (end) { t.info = ''; t.app.view.ghost(null); } t.app.refresh();
    },
    move(t, e) {
      const q = snap(t, e), V = t.app.view; if (!t.from) { t.info = q.what || ''; V.ghost(null, { ends: [q] }); return t.say(); }
      const r = RA.previewTrack(t.app.game, args(t, t.from, q)), w = 1.6 + t.track.tracks * 0.9; if (r.error && !r.pts) V.ghost([[t.from.lon, t.from.lat], [q.lon, q.lat]], { bad: true, width: w, ends: [q] }); else V.ghost(r.pts, { bad: !!r.error, width: w, ends: [q] });
      t.info = r.error || `${r.km < 1 ? Math.round(r.km * 1000) + ' m' : r.km.toFixed(2) + ' km'}　${RA.money(r.cost)}　${r.kmh} km/h${r.tight ? '(曲線のため目標より低い)' : ''}${q.what ? '　' + q.what : ''}`; t.say(!!r.error);
    },
    dbl: (t) => M.track.stop(t), enter: (t) => M.track.stop(t), right(t) { if (t.from || t.pieces.length) M.track.back(t); else t.set('select'); },
    stop(t) { t.from = null; t.info = ''; t.pieces = []; t.app.view.ghost(null); t.app.refresh(); },
    back(t) { if (!t.pieces.length) { if (t.from) M.track.stop(t); return true; } const p = t.pieces.pop(), keep = t.pieces; t.app.game.undo(); t.pieces = keep; const g = t.app.game, s = p.id && g.station(p.id); t.from = p.id && !s ? { lon: p.lon, lat: p.lat } : p; t.app.refresh(); return true; },
    leave(t) { t.from = null; t.info = ''; t.pieces = []; t.app.view.ghost(null); },
  };

  // 駅: 線路の途中には1回で置く。何もない所では、1回目で位置、2回目で向き(同じ所をもう一度押すと向きは自動)。押したまま引いても向きが決まる
  const near = (app, pos) => { let h = 0, j = 0; for (const c of app.demand.cells) if (RA.dist(c, pos) < 1) { h += c.homes; j += c.jobs; } return `1km以内に 住む人 ${RA.num(h)}・働く場所 ${RA.num(j)}`; };
  M.station = {
    hint: (t) => t.info || '駅を置く所を押す。線路の上なら1回、何もない所では次に向きを押す',
    at(t, e) { const g = t.app.game, hit = t.app.view.pick(e.point); if (hit && hit.type === 'station') return { id: hit.id, node: !!g.station(hit.id).node }; if (hit && hit.edge) { const q = RA.locate(RA.trackShape(g, hit.edge), ll(e)); return { key: hit.edge, lon: q.lon, lat: q.lat, h: q.h }; } return ll(e); },
    name: (t, p) => t.app.uniqueName(t.app.snap.names(p, t.app.demand)[0]),
    down(t, e) { if (t.place) { e.preventDefault(); return true; } const q = M.station.at(t, e); if (q.id || q.key) return false; e.preventDefault(); t.place = { ...q, p: e.point }; return true; },
    move(t, e) {
      const q = t.place ? ll(e) : M.station.at(t, e), V = t.app.view, L = t.stationLen / 2; if (t.place) t.place.p = V.map.project([t.place.lon, t.place.lat]); if (q.id && !q.node) { t.info = t.app.game.station(q.id).name; V.ghost(null); return t.say(); } const p = q.id ? t.app.game.station(q.id) : q; let h = q.h || null; if (t.place) { const dx = e.point.x - t.place.p.x, dy = e.point.y - t.place.p.y; if (Math.hypot(dx, dy) > 8) { const k = Math.hypot(dx, dy); h = { x: dx / k, z: dy / k }; t.place.dir = Math.atan2(dx, -dy) * 180 / Math.PI; } else delete t.place.dir; p.lon = t.place.lon; p.lat = t.place.lat; }
      const pr = RA.projection(p.lon, p.lat); V.ghost(h ? [pr.toLonLat({ x: h.x * L, z: h.z * L }), pr.toLonLat({ x: -h.x * L, z: -h.z * L })] : null, { width: 9, ends: [p] }); t.info = (t.place && t.place.wait ? '向きを押す(同じ所なら自動・右クリックで取り消し)　' : q.key ? '線路の途中に置く　' : q.node ? 'ここを駅にする　' : '') + near(t.app, p); t.say();
    },
    up(t, e) { const q = t.place; if (!q) return; if (!q.wait && q.dir === undefined) { q.wait = true; return M.station.move(t, e); } t.place = null; const app = t.app; if (app.do('addStation', { lon: q.lon, lat: q.lat, name: M.station.name(t, q), ...(q.dir !== undefined ? { dir: q.dir, len: t.stationLen } : {}) })) M.station.placed(t); },
    click(t, e) { const q = M.station.at(t, e), app = t.app; if (q.id && !q.node) return app.select({ type: 'station', id: q.id }); if (!q.id && !q.key) return; const p = q.id ? app.game.station(q.id) : q; if (app.do('trackStation', { ...(q.id ? { id: q.id } : { key: q.key, lon: q.lon, lat: q.lat }), name: M.station.name(t, p), len: t.stationLen })) M.station.placed(t); },
    placed(t) { const id = t.app.game.lastAdded; t.info = ''; t.app.view.ghost(null); if (t.track.keep) t.app.refresh(); else { t.set('select'); t.app.select({ type: 'station', id }); } },
    right(t) { if (t.place) M.station.leave(t); else return t.set('select'); t.app.hud.render(); }, back(t) { if (!t.place) return false; M.station.right(t); return true; },
    leave(t) { t.place = null; t.info = ''; t.app.view.ghost(null); },
  };

  // 選択。四角で囲む・押して選ぶ(Shift で足し引き)・ダブルクリックで分岐点まで
  const picked = (app) => (app.selection && app.selection.type === 'tracks' ? app.selection : { type: 'tracks', keys: [], stations: [] });
  // rails = { 区間: [番号] }: その区間は、1本ずつ選んでいる。ない区間は全部の線路
  RA.pickTracks = (app, keys, stations = [], rails = {}, all = false) => { const R = {}; for (const k of keys) if (rails[k] && app.game.edges[k] && (all || rails[k].length < RA.railCount(app.game.edges[k]))) R[k] = [...new Set(rails[k])].sort((a, b) => a - b); return app.select(keys.length || stations.length ? { type: 'tracks', keys: [...new Set(keys)], stations: [...new Set(stations)], ...(Object.keys(R).length ? { rails: R } : {}) } : null); };
  // 押した線路を選ぶ。add なら、今の選択に足す・外す。1本ずつ見えているときは1本だけ
  RA.pickOne = function (app, h, add) {
    const s = add && app.selection && app.selection.type === 'tracks' ? app.selection : { keys: [], stations: [] }, n = RA.railCount(app.game.edges[h.edge]), R = { ...(s.rails || {}) }, has = s.keys.includes(h.edge); if (h.rail === undefined || n < 2) { delete R[h.edge]; return RA.pickTracks(app, has ? s.keys.filter((k) => k !== h.edge) : [...s.keys, h.edge], s.stations, R); }
    const now = has ? R[h.edge] || Array.from({ length: n }, (_, i) => i) : [], next = now.includes(h.rail) ? now.filter((i) => i !== h.rail) : [...now, h.rail]; if (!next.length) { delete R[h.edge]; return RA.pickTracks(app, s.keys.filter((k) => k !== h.edge), s.stations, R); } R[h.edge] = next; return RA.pickTracks(app, [...s.keys, h.edge], s.stations, R);
  };
  RA.pickAlong = function (app, h, add) { const s = add && app.selection && app.selection.type === 'tracks' ? app.selection : { keys: [], stations: [] }; if (h.rail === undefined) return RA.pickTracks(app, [...s.keys, ...RA.trackRun(app.game, h.edge)], s.stations, s.rails || {}); const run = RA.railRun(app.game, h.edge, h.rail); return RA.pickTracks(app, [...s.keys, ...Object.keys(run)], s.stations, { ...(s.rails || {}), ...run }); }
  const toggle = (a, x) => (a.includes(x) ? a.filter((y) => y !== x) : [...a, x]);
  M.range = {
    hint: () => '囲むか押して選ぶ。Shift で足し引き、ダブルクリックで分岐点まで、Delete で消す。地図は右ドラッグで動かす',
    down(t, e) { e.preventDefault(); t.box = { a: e.point, el: null }; return true; },
    move(t, e) { const b = t.box; if (!b) return; if (!b.el) { if (Math.hypot(e.point.x - b.a.x, e.point.y - b.a.y) < 6) return; b.el = document.createElement('div'); b.el.className = 'rangebox'; document.getElementById('game').append(b.el); } const x = Math.min(b.a.x, e.point.x), y = Math.min(b.a.y, e.point.y); Object.assign(b.el.style, { left: x + 'px', top: y + 'px', width: Math.abs(e.point.x - b.a.x) + 'px', height: Math.abs(e.point.y - b.a.y) + 'px' }); },
    up(t, e) {
      const b = t.box; t.box = null; if (!b || !b.el) return; b.el.remove(); t._dragged = true; const app = t.app, g = app.game, m = app.view.map, x0 = Math.min(b.a.x, e.point.x), x1 = Math.max(b.a.x, e.point.x), y0 = Math.min(b.a.y, e.point.y), y1 = Math.max(b.a.y, e.point.y), inn = (q) => q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1, nw = m.unproject([x0, y0]), se = m.unproject([x1, y1]);
      const keys = Object.keys(g.edges).filter((k) => { const q = RA.parseEdge(k), P = [g.station(q.a), g.station(q.b)], c = [[P[0].lon, P[0].lat], ...(g.edges[k].via || []), [P[1].lon, P[1].lat]]; if (Math.max(...c.map((z) => z[0])) < nw.lng || Math.min(...c.map((z) => z[0])) > se.lng || Math.max(...c.map((z) => z[1])) < se.lat || Math.min(...c.map((z) => z[1])) > nw.lat) return false; const L = RA.trackLine(RA.trackShape(g, k)).map((z) => m.project(z)); return L.some((p, i) => { if (inn(p)) return true; const o = L[i - 1]; if (!o) return false; let u = 0, v = 1; const dx = p.x - o.x, dy = p.y - o.y; for (const [pp, qq] of [[-dx, o.x - x0], [dx, x1 - o.x], [-dy, o.y - y0], [dy, y1 - o.y]]) { if (!pp) { if (qq < 0) return false; continue; } const r = qq / pp; if (pp < 0) u = Math.max(u, r); else v = Math.min(v, r); } return u <= v; }); });
      const st = RA.realStations(g).filter((s) => inn(m.project([s.lon, s.lat]))).map((s) => s.id), was = e.originalEvent.shiftKey ? picked(app) : { keys: [], stations: [] }; RA.pickTracks(app, [...was.keys, ...keys], [...was.stations, ...st]);
    },
    click(t, e) { const app = t.app, h = app.view.pick(e.point), add = e.originalEvent.shiftKey, s = add ? picked(app) : { keys: [], stations: [] }; if (!h) return add ? null : app.select(null); if (e.originalEvent.detail > 1) return; if (h.type === 'station') return RA.pickTracks(app, s.keys, toggle(s.stations, h.id), s.rails || {}); if (h.edge) RA.pickOne(app, h, add); },
    dbl(t, e) { const h = t.app.view.pick(e.point); if (h && h.edge) RA.pickAlong(t.app, h, e.originalEvent.shiftKey); },
    leave(t) { if (t.box && t.box.el) t.box.el.remove(); t.box = null; },
  };

  M.erase = {
    hint: (t) => t.info || '消す線路・駅を押す。拡大すると線路を1本ずつ消せる(Shift で区間ごと)',
    move(t, e) { const g = t.app.game, h = t.app.view.pick(e.point); if (h && h.edge) { const one = RA.railGhost(t.app.view, g, h), n = one ? (RA.railUse(g).get(h.edge + '#' + h.rail) || []).map((u) => u.line) : RA.linesOn(g, h.edge); if (!one) t.app.view.ghost(RA.trackLine(RA.trackShape(g, h.edge)), { bad: true, width: 9 }); t.info = n.length ? `ここを通る路線: ${n.slice(0, 3).map((l) => l.name).join('、')}${n.length > 3 ? ` ほか${n.length - 3}` : ''}` : one && RA.railCount(g.edges[h.edge]) > 1 ? `左から${h.rail + 1}番目の1本だけを消す(Shift で区間ごと)` : 'この線路を消す'; } else { RA.railGhost(t.app.view, g, null); t.app.view.ghost(null, h && h.type === 'station' ? { bad: true, ends: [g.station(h.id)] } : {}); t.info = h && h.type === 'station' ? g.station(h.id).name + 'を消す' : ''; } t.say(); },
    click(t, e) { const h = t.app.view.pick(e.point), app = t.app; if (!h) return; if (h.type === 'hall') app.do('dropHall', { id: h.id }); else if (h.type === 'station') { if (app.game.station(h.id).node) app.do('dropTracks', { keys: [], stations: [h.id] }); else app.do('removeStation', { id: h.id }); } else if (h.edge) { if (h.rail !== undefined && !e.originalEvent.shiftKey) app.do('dropRails', { rails: { [h.edge]: [h.rail] } }); else app.do('dropTracks', { keys: [h.edge] }); } t.info = ''; app.view.ghost(null); RA.railGhost(app.view, app.game, null); },
    leave(t) { t.info = ''; t.app.view.ghost(null); RA.railGhost(t.app.view, t.app.game, null); },
  };

  // 選んだ路線の停車駅を地図で編集する
  M.stops = {
    hint: () => '駅を押すたびに停車・通過が切り替わる。路線にない駅は近い区間に入る。Shift+クリックでそこを終点に、右クリックで輪にする、Enter で終わり',
    enter(t) { const id = t.lineId; t.set('select'); t.app.select({ type: 'line', id }); },
    click(t, e) { const h = t.app.view.pick(e.point), id = t.lineId; if (!h || h.type !== 'station') return; if (e.originalEvent.shiftKey) t.app.do('endLine', { id, station: h.id }); else t.app.do('toggleStop', { id, station: h.id, follow: t.follow }); },
    right(t) { t.app.do('loopLine', { id: t.lineId, open: RA.isLoop(t.app.game.line(t.lineId).stops), follow: t.follow }); },
  };
  // 通る線路を選び直す
  M.via = { hint: () => '路線を通したい線路を押す', click(t, e) { const m = t.app.view.map, f = m.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ['track-pick', 'line-pick'] }).map((x) => x.properties.edge).find((k) => !t.app.game.edgeKeys(t.app.game.line(t.lineId).stops, t.app.game.line(t.lineId).mode).includes(k)); if (!f) return; if (t.app.do('routeVia', { id: t.lineId, key: f })) t.app.toast('通る線路を変えました'); } };
  // 連絡通路
  M.link = {
    hint: (t) => t.info || '通路でつなぐ相手の駅を押す(500mまで)',
    move(t, e) { const g = t.app.game, a = g.station(t.linkFrom), h = t.app.view.pick(e.point), b = h && h.type === 'station' && !h.node && h.id !== a.id ? g.station(h.id) : ll(e), d = RA.dist(a, b) * 1000; t.app.view.ghost([[a.lon, a.lat], [b.lon, b.lat]], { bad: d > 500 }); t.info = `${Math.round(d)} m　${RA.money(3 + d * 0.04)}${b.name ? '　' + b.name : ''}`; t.say(d > 500); },
    click(t, e) { const h = t.app.view.pick(e.point); if (!h || h.type !== 'station' || h.id === t.linkFrom) return; const a = t.linkFrom; if (t.app.do('addLink', { a, b: h.id })) { t.set('select'); t.app.select({ type: 'station', id: a }); t.app.toast('通路を設計図に加えました'); } },
    leave(t) { t.info = ''; t.app.view.ghost(null); },
  };
  // 駅舎の輪郭
  const draw = (t, more) => { const P = more ? [...t.pts, more] : t.pts; t.app.view.ghost(P.length > 1 ? P : null, { width: 3, ends: t.pts.map(([lon, lat]) => ({ lon, lat })) }); };
  M.hall = {
    hint: (t) => (t.pts && t.pts.length ? (t.pts.length > 2 ? '次の角を押す。最初の角か Enter で閉じる' : '次の角を押す') : '駅舎の角を、順に押していく'),
    close(t) { if (!t.pts || t.pts.length < 3) return; if (t.app.do('setHall', { pts: t.pts, floors: 2 })) { const id = t.app.game.lastAdded; t.pts = []; t.set('select'); t.app.select({ type: 'hall', id }); } },
    click(t, e) { if (e.originalEvent.detail > 1) return; t.pts = t.pts || []; if (t.pts.length > 2) { const q = t.app.view.map.project(t.pts[0]); if (Math.hypot(q.x - e.point.x, q.y - e.point.y) < 12) return M.hall.close(t); } t.pts.push([e.lngLat.lng, e.lngLat.lat]); draw(t); t.app.hud.render(); },
    move(t, e) { if (t.pts && t.pts.length) draw(t, [e.lngLat.lng, e.lngLat.lat]); }, dbl: (t) => M.hall.close(t), right(t) { if (t.pts && t.pts.length) { t.pts.pop(); draw(t); t.app.hud.render(); } }, enter: (t) => M.hall.close(t),
    back(t) { if (!t.pts || !t.pts.length) return false; t.pts.pop(); draw(t); t.app.hud.render(); return true; }, leave(t) { t.pts = []; t.app.view.ghost(null); },
  };
})(window.RA = window.RA || {});
