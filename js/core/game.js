// ゲームの状態と操作。状態の変更は必ず do(op, 引数) を通す(元に戻す・保存・再計算がここに集まる)。
// stops = 設計上の停車駅、builtStops = 実際に営業中の停車駅。着工で stops が builtStops になる。
(function (RA) {
  RA.edgeKey = (a, b, mode) => (a < b ? a + '|' + b : b + '|' + a) + '|' + mode;
  RA.parseEdge = (key) => { const [a, b, mode] = key.split('|'); return { a: +a, b: +b, mode }; };
  const NETWORK = ['stations', 'edges', 'lines', 'groups', 'links', 'halls', 'nextId'];
  const unshape = (g, key) => RA.reshape(g, key); // 手で動かした線路は、読み込んだ曲線の半径と長さを使わない。目標の速度があれば、半径を計算し直す
  const SAVED = [...NETWORK, 'id', 'mode', 'city', 'time', 'cash', 'loan', 'fleet', 'fare', 'today', 'history', 'achieved', 'goal', 'extra'];
  const DEFAULTS = { groups: [], extra: null, links: [], halls: [] }; // あとから増えた項目。古いセーブにはないので補う
  const emptyDay = () => ({ riders: 0, revenue: 0, upkeep: 0, construction: 0, interest: 0 });

  const ops = {
    addStation(g, { lon, lat, name, dir, len }) {
      if (!isFinite(lon) || !isFinite(lat)) return '場所が正しくありません';
      const s = { id: g.nextId++, name: name || '駅' + g.nextId, lon, lat, built: false, ...(dir !== undefined ? { dir: ((dir % 180) + 180) % 180, free: true } : {}), ...(len ? { len } : {}) };
      g.stations.push(s); g.lastAdded = s.id;
    },
    moveStation(g, { id, lon, lat }) {
      const s = g.station(id);
      if (g.locked(s)) return "開業した駅は動かせません";
      const E = RA.edgesAt(g, id); if (E.some((k) => g.locked(g.edges[k])) && s.node) return '開業した線路は動かせません'; s.lon = lon; s.lat = lat; for (const k of E) unshape(g, k);
      if (E.some((k) => g.edges[k].aim)) { delete s.dir; s.free = true; const d = E.map((k) => RA.exitDir(g, id, k)); if (d.length) { const o = d.slice(1).reduce((x, y) => (y.x * d[0].x + y.z * d[0].z < x.x * d[0].x + x.z * d[0].z ? y : x), d[1] || { x: -d[0].x, z: -d[0].z }); const x = d[0].x - o.x, z = d[0].z - o.z; if (Math.hypot(x, z) > 0.2) s.dir = (Math.atan2(x, -z) * 180 / Math.PI + 360) % 180; } }
    },
    renameStations(g, { list }) { for (const { id, name } of list) { const s = g.station(id), n = String(name || '').trim().slice(0, 40); if (!n) return '名前を入力してください'; if (s) s.name = n; } },
    renameStation(g, { id, name }) { if (!name.trim()) return '名前を入力してください'; g.station(id).name = name.trim().slice(0, 40); },
    removeStation(g, { id }) {
      g.links = g.links.filter((x) => x.a !== id && x.b !== id); const own = g.station(id);
      if (own && !own.node && RA.edgesAt(g, id).some((k) => g.edges[k].keep)) { // 線路だけを残して、駅をなくす(路線は通過し、終点なら手前の駅まで短くなる)
        own.node = true; own.name = '分岐点'; delete own.len; for (const l of g.lines) { if (!l.stops.includes(id) && !l.builtStops.includes(id)) continue; l.pass = [...new Set([...(l.pass || []), id])]; const p = new Set(l.pass); for (const k of ['stops', 'builtStops']) { if (RA.isLoop(l[k]) && l[k][0] === id) { const b = l[k].slice(0, -1), i = b.findIndex((x) => !p.has(x)); l[k] = i < 0 ? [] : [...b.slice(i), ...b.slice(0, i), b[i]]; } while (l[k].length && p.has(l[k][0])) l[k].shift(); while (l[k].length && p.has(l[k][l[k].length - 1])) l[k].pop(); if (l[k].length < 2) l[k] = []; } for (const q of ['layouts', 'plat']) if (l[q]) delete l[q][id]; }
        g.lines = g.lines.filter((l) => l.stops.length > 1); RA.joinTrack(g, id); return;
      }
      g.stations = g.stations.filter((s) => s.id !== id);
      for (const l of g.lines) for (const k of ['stops', 'builtStops']) {
        l[k] = l[k].filter((x) => x !== id).filter((x, i, a) => x !== a[i - 1]);
        if (l.pass) { l.pass = l.pass.filter((x) => x !== id); if (!l.pass.length) delete l.pass; } for (const q of ['layouts', 'plat']) if (l[q]) delete l[q][id];
        if (l[k].length < 2) l[k] = k === 'stops' ? l[k] : [];
      }
      // 残った営業区間に線路がない場合は、その路線を設計図に戻す
      for (const l of g.lines) if (!g.tracksBuilt(l.builtStops, l.mode)) l.builtStops = [];
      g.lines = g.lines.filter((l) => l.stops.length > 1);
    },
    // 線路の経由点。edges[key].via は駅IDの小さい側から大きい側への順
    addVia(g, { key, index, lon, lat }) { const e = g.edges[key]; if (g.locked(e)) return "開業した線路は動かせません"; (e.via = e.via || []).splice(index, 0, [lon, lat]); if (e.rad) e.rad = null; unshape(g, key); },
    moveVia(g, { key, index, lon, lat }) { const e = g.edges[key]; if (g.locked(e)) return "開業した線路は動かせません"; e.via[index] = [lon, lat]; unshape(g, key); },
    dropVia(g, { key, index }) { const e = g.edges[key]; if (g.locked(e)) return "開業した線路は動かせません"; e.via.splice(index, 1); if (e.rad) e.rad = null; unshape(g, key); },
    addLine(g, { stops, mode, level, follow = false, levels = {}, cars }) { // follow: 今ある線路の上を通る。levels: 新しく引く区間ごとの構造 {'小さい駅|大きい駅': 'elevated'}
      const n = g.lines.length; let pass = []; if (follow) { const q = RA.routeStops(g, stops, mode, {}); if (q.error) return q.error; stops = q.stops; pass = q.pass; }
      g.lines.push({
        id: g.nextId++, name: (n + 1) + '号線', color: RA.lineColors[n % RA.lineColors.length], mode, level,
        stops: [...stops], builtStops: [], headway: RA.balance.headway.default, cars: RA.modes[mode].defaultCars, ...(pass.length ? { pass } : {}),
      });
      g.edgeKeys(stops, mode).forEach((k) => { const v = levels[k.split('|').slice(0, 2).join('|')]; if (!g.edges[k] && RA.levels[v]) g.edges[k] = { level: v, built: false }; }); if (cars) g.lines[n].cars = RA.clamp(Math.round(+cars), ...RA.modes[mode].cars);
      if (follow) { const l = g.lines[n]; l.cars = Math.min(l.cars, RA.carLimit(g, l).max); } g.lastAdded = g.lines[n].id;
    },
    // 種別を足す: 同じ線路と駅を使い、停車駅・区間・色・ダイヤだけが違う路線を、同じ系統に作る
    addService(g, { id, kind, name, color, symbol, pass = [], from = 0, to, other = false, headway, cars }) {
      const b = g.line(id), loop = RA.isLoop(b.stops), last = b.stops.length - 1; kind = String(kind || '').trim().slice(0, 12); if (!kind) return '種別の名前を入力してください';
      if (loop) { from = 0; to = last; } else { from = RA.clamp(Math.round(+from) || 0, 0, last); to = to === undefined ? last : RA.clamp(Math.round(+to), 0, last); if (to <= from) return '始発駅より先にある終着駅を選んでください'; if ([from, to].some((i) => RA.isNode(g, b.stops[i]))) return '分岐点は始発・終着にできません'; }
      const stops = b.stops.slice(from, to + 1), skip = new Set(pass), l = { id: g.nextId++, name: (String(name || '').trim() || RA.serviceName(b, kind)).slice(0, 40), kind, color: /^#[0-9a-f]{6}$/i.test(color || '') ? color : b.color, mode: b.mode, level: b.level, stops, builtStops: [], cars: b.cars, headway: b.headway };
      l.symbol = String(symbol || '').trim().slice(0, 4) || kind[0];
      const passing = [...new Set(stops.slice(1, -1))].filter((x) => (skip.has(x) || RA.isNode(g, x)) && x !== stops[0]); if (passing.length) l.pass = passing;
      for (const k of ['layouts', 'plat', 'run', 'fit']) if (b[k]) l[k] = JSON.parse(JSON.stringify(b[k])); for (const k of ['lane', 'pair']) if (b[k]) l[k] = b[k]; if (b.train) l.train = { ...b.train };
      if (b.tail) { const t = { start: !!b.tail.start && from === 0, end: !!b.tail.end && to === last }; if (t.start || t.end) l.tail = t; }
      if (!b.group) { b.group = g.nextId++; g.groups.push({ id: b.group, name: b.name }); } l.group = b.group;
      if (other) RA.useOtherTracks(g, l);
      const C = RA.modes[l.mode].cars, H = RA.balance.headway; if (cars) l.cars = RA.clamp(Math.round(+cars) || b.cars, C[0], C[1]); l.cars = Math.min(l.cars, RA.carLimit(g, l).max);
      const h = RA.clamp(Math.round(+headway) || Math.round(RA.peakHeadway(b)), H.min, H.max); l.headway = h;
      if (b.periods) { const k = h / RA.peakHeadway(b); for (const q of ['periods', 'weekend']) if (b[q]) { const hs = b[q].headway.map((v) => (v ? RA.clamp(Math.round(v * k), H.min, H.max) : 0)); l[q] = { headway: hs, trains: hs.map((v) => (v ? RA.service(RA.timetable(g, l, stops), v).trains : 0)) }; } }
      g.lines.splice(g.lines.indexOf(b) + 1, 0, l); g.lastAdded = l.id;
      // 線路ができている区間なら、車両を買ってすぐに走らせる。まだなら設計図のまま
      if (b.builtStops.length && g.tracksBuilt(stops, l.mode)) { l.builtStops = [...stops]; const cost = g.fleetShortfall((x) => x.builtStops); if (!g.pay(cost)) return '車両を買う資金が足りません(' + RA.money(cost) + ')'; g.buyFleet((x) => x.builtStops); }
    },
    appendStop(g, { id, station, atStart, follow = false }) {
      const l = g.line(id), end = atStart ? l.stops[0] : l.stops[l.stops.length - 1]; if (follow && end !== station && !RA.isLoop(l.stops)) { if (RA.isNode(g, station)) return '分岐点には停車できません'; if ((l.pass || []).includes(station)) return ops.passStop(g, { id, station }); const S = RA.stopsOf(l); return RA.setStops(g, l, atStart ? [station, ...S] : [...S, station], { follow }); }
      if (RA.isLoop(l.stops)) return '環状線は延伸できません';
      if (end === station) return '同じ駅は続けて選べません';
      const other = atStart ? l.stops[l.stops.length - 1] : l.stops[0];
      if (l.stops.includes(station) && !(station === other && l.stops.length > 2)) return 'この駅はすでに路線に含まれています';
      if (atStart) l.stops.unshift(station); else l.stops.push(station);
    },
    dropStop(g, { id, index }) {
      const l = g.line(id);
      if (RA.stopsOf(l).length <= 2 && !(l.pass || []).includes(l.stops[index])) return '路線には2駅以上必要です';
      if (g.stations.some((s) => s.node && l.stops.includes(s.id)) || g.edgeKeys(l.stops, l.mode).some((k) => g.edges[k].keep)) { const S = RA.stopsOf(l), k = S.indexOf(l.stops[index]); if (k < 0) return RA.isNode(g, l.stops[index]) ? '分岐点は外せません' : 'この駅は通過しています。線路の上にあるので外せません'; if (k === 0 || k === S.length - 1) return ops.toggleStop(g, { id, station: l.stops[index] }); l.pass = [...(l.pass || []), l.stops[index]]; return; } // 線路の上の駅は、外しても通過になる
      if (RA.isLoop(l.stops) && (index === 0 || index === l.stops.length - 1)) l.stops.pop();
      else l.stops.splice(index, 1);
      l.stops = l.stops.filter((x, i, a) => x !== a[i - 1]);
    },
    // --- 線路の本数・駅の形・番線など。軌道の番号は、線路では駅IDの小さい側から見て、駅では路線の向きに見て、左から 0,1,2…
    trackCount(g, { id, key, tracks, spacing }) { // key を省くと路線の全区間
      const l = g.line(id), keys = key ? [key] : [...new Set(g.edgeKeys(l.stops, l.mode))];
      for (const k of keys) { const e = g.edges[k]; if (g.locked(e)) return '開業した線路は変えられません'; if (tracks !== undefined) { e.tracks = RA.clamp(Math.round(+tracks) || 2, 1, 16); RA.sizeRails(e); if (e.cross) e.cross = e.cross.filter((c) => c.a < e.tracks && c.b < e.tracks); } if (spacing !== undefined) e.spacing = RA.clamp(+spacing || 3.8, 3.8, 20); }
    },
    // 区間の最高速度(km/h)。null で線形からの自動に戻す。key を省くと路線の全区間。編成が足りなくなれば買い足す
    sectionSpeed(g, { id, key, kmh }) {
      const l = g.line(id), keys = new Set(key ? [key] : g.edgeKeys(l.stops, l.mode)), v = kmh === null || kmh === '' ? null : RA.clamp(Math.round(+kmh / 5) * 5 || 0, 25, RA.specOf(l).maxKmh);
      for (const k of keys) { if (!g.edges[k]) return '区間が見つかりません'; if (v) g.edges[k].vmax = v; else delete g.edges[k].vmax; }
      for (const x of g.lines) if (x.periods && g.edgeKeys(x.stops, x.mode).some((k) => keys.has(k))) { const tt = RA.timetable(g, x, x.stops); for (const p of [x.periods, x.weekend]) if (p) p.trains = p.headway.map((h) => (h ? RA.service(tt, h).trains : 0)); }
      const cost = g.fleetShortfall((x) => x.builtStops); if (!g.pay(cost)) return '車両を買う資金が足りません(' + RA.money(cost) + ')'; g.buyFleet((x) => x.builtStops);
    },
    addCross(g, { key, t = 0.5, a, b, x = false }) { // 渡り線。x=true で両方向(シーサス)
      const e = g.edges[key], n = e.tracks || 2; if (g.locked(e)) return '開業した線路は変えられません';
      a = Math.round(a); b = Math.round(b); if (n < 2) return '単線には渡り線を置けません'; if (!(a >= 0 && b >= 0 && a < n && b < n) || a === b) return '別々の軌道を選んでください';
      (e.cross = e.cross || []).push({ t: RA.clamp(+t || 0.5, 0.02, 0.98), a, b, ...(x ? { x: true } : {}) });
    },
    dropCross(g, { key, index }) { const e = g.edges[key]; if (g.locked(e)) return '開業した線路は変えられません'; e.cross.splice(index, 1); if (!e.cross.length) delete e.cross; },
    stationLayout(g, { id, station, layout }) { // 駅の断面。null で自動に戻す
      const l = g.line(id); if (l.fit) delete l.fit[station]; if (!layout) { if (l.layouts) delete l.layouts[station]; if (l.plat) delete l.plat[station]; return; }
      const c = RA.checkLayout(layout); if (c.error) return c.error; const n = RA.layoutTracks(c.layout); (l.layouts = l.layouts || {})[station] = c.layout;
      const p = l.plat && l.plat[station]; if (p) for (const d of ['out', 'back']) if (p[d] >= n) delete p[d];
    },
    platformFor(g, { id, station, dir, track }) { const l = g.line(id); if (l.fit) delete l.fit[station]; const all = (l.plat = l.plat || {}), p = (all[station] = all[station] || {}); if (track === null) delete p[dir]; else p[dir] = Math.round(track); if (!Object.keys(p).length) delete all[station]; },
    passStop(g, { id, station }) { // 停車と通過(経由地点)を切り替える
      const l = g.line(id); if (RA.isNode(g, station)) return '分岐点には停車できません'; if (station === l.stops[0] || station === l.stops[l.stops.length - 1]) return '始発駅と終着駅は通過にできません';
      const p = new Set(l.pass || []); if (p.has(station)) p.delete(station); else p.add(station); if (p.size) l.pass = [...p]; else delete l.pass;
    },
    lineLane(g, { id, lane, pair }) { const l = g.line(id); delete l.run; for (const s in l.fit || {}) for (const k of ['layouts', 'plat']) if (l[k]) delete l[k][s]; delete l.fit; if (lane !== undefined) { lane = RA.clamp(Math.round(+lane) || 0, -8, 8); if (lane) l.lane = lane; else delete l.lane; } if (pair !== undefined) { if (pair) l.pair = true; else delete l.pair; } },
    // 環状線の終点(1周の区切り)を変える。station を省くと自動。同じ系統の環状線もそろえる
    loopEnd(g, { id, station }) {
      const l = g.line(id); if (!RA.isLoop(l.stops)) return '環状線ではありません'; if (station === undefined) station = RA.bestLoopEnd(g, l); if (!l.stops.includes(station)) return 'この駅は路線に含まれていません'; if (!RA.loopEnds(g, l).includes(station)) return '通過する種別がある駅は終点にできません';
      const turn = (s) => { const k = s.indexOf(station); return RA.isLoop(s) && k > 0 ? [...s.slice(k, -1), ...s.slice(0, k), station] : s; };
      for (const x of RA.loopMates(g, l)) { x.stops = turn(x.stops); x.builtStops = turn(x.builtStops); }
    },
    lineTail(g, { id, end, on }) { const l = g.line(id); if (RA.isLoop(l.stops)) return '環状線には折り返し線を置けません'; l.tail = { ...(l.tail || {}), [end]: !!on }; if (!l.tail.start && !l.tail.end) delete l.tail; },
    flyover(g, { key, t, level }) { if (g.locked(g.edges[key])) return '開業した線路は変えられません'; return RA.bumpLevel(g, key, t, level) || undefined; },
    // 時間帯ごとの運転間隔。period を省くと、時間帯別のダイヤを作る・やめる
    // ダイヤの自動生成(diagram.js)。lines を省くと全路線
    autoDiagram(g, { lines, target, headway }) {
      const ids = (lines || g.lines.map((l) => l.id)).filter((x) => g.line(x)); if (!ids.length) return '路線がありません';
      g.diagramNote = RA.autoDiagram(g, ids, { target: RA.clamp(+target || 1.2, 0.3, 3), headway: headway !== false });
      const cost = g.fleetShortfall((x) => x.builtStops); if (!g.pay(cost)) return '車両を買う資金が足りません(' + RA.money(cost) + ')。目標の混雑率を上げると、必要な車両が減ります'; g.buyFleet((x) => x.builtStops);
    },
    linePeriod(g, { id, period, headway, weekend, off }) {
      const l = g.line(id), H = RA.balance.headway;
      if (off) { delete l.periods; delete l.weekend; return; }
      const calc = (h) => (h ? RA.service(RA.timetable(g, l, l.stops), h).trains : 0), make = (hs) => ({ headway: hs, trains: hs.map(calc) });
      if (!l.periods) l.periods = make([l.headway, l.headway * 2, l.headway, l.headway * 2, 0].map((h) => Math.min(h, H.max)));
      if (weekend === 'off') { delete l.weekend; return; }
      if (weekend && !l.weekend) l.weekend = make(l.periods.headway.map((h) => Math.min(H.max, Math.round(h * 1.5))));
      if (period === undefined) return;
      const p = weekend ? l.weekend : l.periods, h = +headway ? RA.clamp(Math.round(+headway), H.min, H.max) : 0;
      if (!weekend && !p.headway.some((x, i) => (i === period ? h : x))) return '1つ以上の時間帯で運転してください';
      p.headway[period] = h; p.trains[period] = calc(h);
    },
    // 他のゲームなどから読んだ路線をまとめて加える。lines は RA.convertTrainsworld の形。同じ key の駅は1つにまとめる
    importLines(g, { lines, built = g.mode !== 'normal', keepNames = false }) {
      const ids = new Map(), used = new Set(g.stations.map((s) => s.name));
      for (const l of lines) {
        const stops = l.stops.map((s) => {
          if (!ids.has(s.key)) { let name = s.name.slice(0, 40); for (let i = 2; !keepNames && used.has(name); i++) name = s.name.slice(0, 36) + i; used.add(name); const id = g.nextId++; ids.set(s.key, id); g.stations.push({ id, name, lon: s.lon, lat: s.lat, built, ...(s.len ? { len: s.len } : {}) }); }
          return ids.get(s.key);
        });
        l.vias.forEach((v, i) => { const a = stops[i], b = stops[i + 1], k = RA.edgeKey(a, b, l.mode); if (g.edges[k]) return; const e = g.edges[k] = { level: l.levels[i], built, via: a < b ? v : [...v].reverse() };
          if (l.profiles) e.lv = a < b ? l.profiles[i] : l.profiles[i].map(([t, q]) => [Math.round((1 - t) * 1000) / 1000, q]).reverse(); if (l.tracks) e.tracks = l.tracks[i]; if (l.spacing) e.spacing = l.spacing; if (l.rads && l.rads[i]) { e.rad = a < b ? l.rads[i] : [...l.rads[i]].reverse(); e.km = l.lens[i] / 1000; } if (l.rails && l.rails[i]) { e.rails = a < b ? l.rails[i] : RA.flipRails(l.rails[i]); RA.sizeRails(e); } });
        let group = null; if (l.group) { const q = g.groups.find((x) => x.name === l.group); group = q ? q.id : g.nextId++; if (!q) g.groups.push({ id: group, name: l.group.slice(0, 40) }); }
        g.lines.push({ id: g.nextId++, name: l.name.slice(0, 40) || '路線', color: l.color, mode: l.mode, level: l.levels[0], stops, builtStops: built ? [...stops] : [], headway: RA.balance.headway.default, cars: l.cars || RA.modes[l.mode].defaultCars,
          ...(l.symbol ? { symbol: l.symbol.slice(0, 4) } : {}), ...(group ? { group } : {}), ...(l.periods ? { periods: l.periods } : {}), ...(l.weekend ? { weekend: l.weekend } : {}), ...(l.run && Object.keys(l.run).length ? { run: Object.fromEntries(Object.entries(l.run).map(([k, v]) => [k.split('>').map((x) => ids.get(+x)).join('>'), v])) } : {}), ...(l.lane ? { lane: l.lane } : {}), ...(l.pair ? { pair: true } : {}), ...(l.layouts ? { layouts: Object.fromEntries(Object.entries(l.layouts).map(([k, v]) => [ids.get(+k), v])) } : {}), ...(l.plat ? { plat: Object.fromEntries(Object.entries(l.plat).map(([k, v]) => [ids.get(+k), v])) } : {}) });
        g.lastAdded = g.lines[g.lines.length - 1].id;
      }
      RA.relaxRails(g); for (const l of g.lines.slice(-lines.length)) if (RA.isLoop(l.stops)) ops.loopEnd(g, { id: l.id }); // 環状線の終点を選ぶ
      if (built) g.buyFleet((l) => l.builtStops);
    },
    removeLine(g, { id }) { g.lines = g.lines.filter((l) => l.id !== id); },
    // 路線をまとめて削除。stations=true なら、どの路線も通らなくなった駅も消す
    clearLines(g, { ids, stations = false }) {
      const gone = new Set(ids || g.lines.map((l) => l.id)); g.lines = g.lines.filter((l) => !gone.has(l.id)); g.groups = g.groups.filter((q) => g.lines.some((l) => l.group === q.id));
      if (stations) { const on = new Set(g.lines.flatMap((l) => [...g.edgeKeys(l.stops, l.mode), ...g.edgeKeys(l.builtStops, l.mode)])); for (const k in g.edges) if (!on.has(k)) delete g.edges[k]; const used = new Set(g.lines.flatMap((l) => [...l.stops, ...l.builtStops])); g.stations = g.stations.filter((s) => used.has(s.id)); }
    },
    styleLine(g, { id, name, color, symbol }) {
      const l = g.line(id); if (symbol !== undefined) l.symbol = symbol.trim().slice(0, 4);
      if (name !== undefined) { if (!name.trim()) return '名前を入力してください'; l.name = name.trim().slice(0, 40); }
      if (color !== undefined) l.color = color;
    },
    lineLevel(g, { id, level }) {
      const l = g.line(id);
      l.level = level;
      for (const k of g.edgeKeys(l.stops, l.mode)) if (!g.edges[k].built) g.edges[k].level = level;
    },
    // 車両を替える。train: RA.cleanTrain の項目(null で標準)、cars: 両数、all: 同じ系統の種別もまとめて
    lineTrain(g, { id, train, cars, all = false }) {
      const l = g.line(id), list = all ? RA.services(g, l).filter((x) => x.mode === l.mode) : [l]; let cost = 0;
      for (const x of list) {
        const n = x.builtStops.length > 1 ? g.trainsFor(x, x.builtStops) : 0, was = RA.trainPrice(x); const t = RA.cleanTrain(x.mode, train || {}); if (t) x.train = t; else delete x.train;
        if (cars !== undefined) { const c = RA.carLimit(g, x), v = Math.round(+cars) || c.min; if (v > c.max) return `${x.name}は${c.max}両までです(${c.short.slice(0, 3).map((s) => s.name).join('、')}のホームが短いため)`; x.cars = RA.clamp(v, c.min, c.max); }
        cost += Math.max(0, RA.trainPrice(x) - was) * RA.modes[x.mode].carCost * n * x.cars; // 性能のよい車両への入れ替え
      }
      cost += g.fleetShortfall((x) => x.builtStops); if (!g.pay(cost)) return '車両を入れ替える資金が足りません(' + RA.money(cost) + ')'; g.buyFleet((x) => x.builtStops);
    },
    // ホームを延ばす。stations の駅を len(m)まで。すでにそれより長い駅は変えない
    platformLength(g, { stations, len }) {
      len = RA.clamp(Math.round(+len) || 0, 30, 420); let cost = 0; for (const id of stations) { const s = g.station(id); if (!s || !s.len || s.len >= len) continue; if (s.built) cost += (len - s.len) / 20 * 1.5; s.len = len; }
      if (!g.pay(cost)) return 'ホームを延ばす資金が足りません(' + RA.money(cost) + ')';
    },
    lineService(g, { id, headway, cars }) {
      const l = g.line(id), H = RA.balance.headway, old = { headway: l.headway, cars: l.cars };
      if (headway !== undefined) l.headway = RA.clamp(Math.round(headway) || H.default, H.min, H.max);
      if (cars !== undefined) { const c = RA.carLimit(g, l); l.cars = RA.clamp(Math.round(cars) || c.min, c.min, c.max); }
      const cost = g.fleetShortfall((x) => x.builtStops);
      if (!g.pay(cost)) { Object.assign(l, old); return '車両を買う資金が足りません(' + RA.money(cost) + ')'; }
      g.buyFleet((x) => x.builtStops);
    },
  };
  RA.gameOps = ops; // 線路の編集(track.js)が、ここに操作を足す
  // 路線網を変えない操作(元に戻す対象外)
  const plainOps = {
    fare(g, { base, perKm, steps }) {
      g.fare = { base: RA.clamp(Math.round(base) || 0, 0, 2000), perKm: RA.clamp(Math.round(perKm * 10) / 10 || 0, 0, 200) };
      const s = (steps || []).map((x) => ({ km: RA.clamp(+x.km || 0, 1, 1000), perKm: RA.clamp(+x.perKm || 0, 0, 200) })).sort((a, b) => a.km - b.km); if (s.length) g.fare.steps = s;
    },
    loan(g, { amount }) {
      if (g.mode !== 'normal') return '資金の制限がないので融資は不要です';
      if (g.loan + amount > RA.balance.loanMax) return '融資の上限です';
      if (g.loan + amount < 0) return '返済する融資がありません';
      if (g.cash + amount < 0) return '返済する資金が足りません';
      g.loan += amount; g.cash += amount;
    },
    construct(g, { keys, stations, lines } = {}) { // 引数を省くと全部。keys などを渡すと、その線路・駅・路線だけ
      const part = keys || stations || lines ? { keys: keys || [], stations: stations || [], lines: lines || [] } : null, P = RA.buildPlan(g, part), est = RA.estimate(g, part);
      const pending = P.keys.size || P.stations.size || P.links.length || P.halls.length || P.lines.length;
      if (!pending) return '着工するものがありません';
      if (!g.pay(est.total)) return '資金が足りません(あと ' + RA.money(est.total - g.cash) + ')';
      g.stations.forEach((s) => { if (P.stations.has(s.id)) s.built = true; });
      for (const k of P.keys) g.edges[k].built = true; for (const x of [...P.links, ...P.halls]) x.built = true;
      P.lines.forEach((l) => { l.builtStops = [...l.stops]; });
      g.buyFleet((l) => l.builtStops);
      g.undoStack = []; g.redoStack = []; // 支払いは取り消せない
    },
  };

  // 同じ系統で、同じ駅を回る環状線(種別)。終点はまとめてそろえる
  RA.loopMates = (g, l) => { const key = (x) => [...new Set(x.stops)].sort((a, b) => a - b).join(); return g.lines.filter((x) => x === l || (l.group && x.group === l.group && RA.isLoop(x.stops) && key(x) === key(l))); };
  RA.loopEnds = (g, l) => { const M = RA.loopMates(g, l); return l.stops.slice(0, -1).filter((id) => !M.some((x) => (x.pass || []).includes(id))); }; // 終点にできる駅: 全種別が停まる駅
  // 環状線の終点に向く駅: 前後の区間より線路が多い(折り返しや待避ができる)駅、ほかの路線が多く通る駅。同点なら今の終点
  RA.bestLoopEnd = function (g, l) {
    const S = l.stops.slice(0, -1), n = S.length, ok = new Set(RA.loopEnds(g, l)), al = RA.alignment(g, l.stops, l.mode, 100), tr = (a, b) => (g.edges[RA.edgeKey(a, b, l.mode)] || {}).tracks || 2; let best = S[0], top = -9;
    S.forEach((id, i) => {
      if (!ok.has(id)) return; const lay = l.layouts && l.layouts[id], more = lay ? RA.layoutTracks(lay) - Math.max(tr(S[(i + n - 1) % n], id), tr(id, S[(i + 1) % n])) : 0;
      const other = new Set(g.lines.filter((x) => x !== l && !(l.group && x.group === l.group) && x.stops.includes(id) && !(x.pass || []).includes(id)).map((x) => x.group || 'l' + x.id)).size, bend = i > 0 && al.curves.some((c) => al.stationS[i] > c.from - 30 && al.stationS[i] < c.to + 30) ? 0.5 : 0, v = RA.clamp(more, 0, 2) * 3 + other - bend; // 曲線の途中の駅は避ける
      if (v > top) { top = v; best = id; }
    });
    return best;
  };
  RA.Game = class {
    static create(city, mode) {
      const g = new RA.Game();
      Object.assign(g, {
        id: 'g' + Date.now().toString(36), mode, city, time: 6 * 60, cash: RA.balance.startCash, loan: 0,
        stations: [], edges: {}, lines: [], nextId: 1, fleet: {}, fare: { ...RA.balance.fare },
        today: emptyDay(), history: [], achieved: {}, goal: 0, groups: [], links: [], halls: [], extra: null,
      });
      return g;
    }
    constructor() { this.events = new RA.Events(); this.undoStack = []; this.redoStack = []; this.result = null; }

    // --- 操作。失敗したら理由の文字列、成功したら null
    do(op, args = {}) {
      if (plainOps[op]) {
        const err = plainOps[op](this, args);
        if (!err) this.events.emit('changed', op);
        return err || null;
      }
      const before = this._snapshot();
      const err = ops[op](this, args);
      if (err) { this._restore(before); return err; }
      this._syncEdges(); const bad = RA.fixRails && RA.fixRails(this); if (bad) { this._restore(before); return bad; }
      this.undoStack.push(before);
      if (this.undoStack.length > 100) this.undoStack.shift();
      this.redoStack = [];
      this.events.emit('changed', op);
      return null;
    }
    undo() { this._swap(this.undoStack, this.redoStack); }
    redo() { this._swap(this.redoStack, this.undoStack); }
    _swap(from, to) {
      if (!from.length) return;
      to.push(this._snapshot());
      this._restore(from.pop());
      this.events.emit('changed', 'undo');
    }
    _snapshot() { return JSON.stringify(Object.fromEntries(NETWORK.map((k) => [k, this[k]]))); }
    _restore(json) { Object.assign(this, JSON.parse(json)); }
    // 路線が使う線路だけを残し、足りない線路を設計図に足す
    _syncEdges() {
      const used = new Set();
      for (const l of this.lines) {
        for (const k of this.edgeKeys(l.stops, l.mode)) { used.add(k); if (!this.edges[k]) this.edges[k] = { level: l.level, built: false }; }
        for (const k of this.edgeKeys(l.builtStops, l.mode)) used.add(k);
      }
      const on = new Set(), have = new Set(this.stations.map((s) => s.id)); for (const k in this.edges) { const p = RA.parseEdge(k); if ((!used.has(k) && !this.edges[k].keep) || !have.has(p.a) || !have.has(p.b)) { delete this.edges[k]; continue; } const q = RA.parseEdge(k); on.add(q.a); on.add(q.b); }

      if (this.stations.some((s) => s.node && !on.has(s.id))) this.stations = this.stations.filter((s) => !s.node || on.has(s.id)); // 線路のない分岐点は残さない
    }

    // --- 参照
    station(id) { // 駅が多いと1つずつ探すのは遅いので、番号からの索引を作っておく(一覧が替わったら作り直す)
      let q = this._at; if (!q || q.list !== this.stations || q.n !== this.stations.length) { q = this._at = { list: this.stations, n: this.stations.length, map: new Map() }; for (const s of this.stations) if (!q.map.has(s.id)) q.map.set(s.id, s); } return q.map.get(id);
    }
    line(id) { return this.lines.find((l) => l.id === id); }
    locked(x) { return x.built && this.mode === "normal"; } // 経営ありでは、開業後の線形は変えられない
    edgeVia(a, b, mode) { const e = this.edges[RA.edgeKey(a, b, mode)], v = (e && e.via) || []; return a < b ? v : [...v].reverse(); }
    edgeRad(a, b, mode) { const e = this.edges[RA.edgeKey(a, b, mode)], v = e && e.rad; return v ? (a < b ? v : [...v].reverse()) : null; } // 読み込んだ線路の、曲線ごとの半径
    edgeKm(a, b, mode) {
      const e = this.edges[RA.edgeKey(a, b, mode)]; if (e && e.km) return e.km;
      const p = [this.station(a), ...this.edgeVia(a, b, mode).map(([lon, lat]) => ({ lon, lat })), this.station(b)];
      return p.slice(1).reduce((sum, q, i) => sum + RA.dist(p[i], q), 0);
    }
    edgeKeys(stops, mode) { return stops.slice(1).map((s, i) => RA.edgeKey(stops[i], s, mode)); }
    tracksBuilt(stops, mode) { return this.edgeKeys(stops, mode).every((k) => this.edges[k] && this.edges[k].built); }
    lineKm(l, built) {
      const st = built ? l.builtStops : l.stops;
      return st.slice(1).reduce((a, s, i) => a + this.edgeKm(st[i], s, l.mode), 0);
    }
    // steps: [{ km, perKm }] その距離から先の1kmあたりの運賃
    farePer(km) { let y = this.fare.base, from = 0, rate = this.fare.perKm; for (const s of this.fare.steps || []) { if (km <= s.km) break; y += (s.km - from) * rate; from = s.km; rate = s.perKm; } return y + (km - from) * rate; }
    stationCost(s) { // 接続する線路のうち最も高い構造に合わせる
      if (s.node) return 0;
      let cost = RA.levels.ground.station * RA.modes.tram.costFactor;
      for (const [key, e] of Object.entries(this.edges)) {
        const k = RA.parseEdge(key);
        if (k.a === s.id || k.b === s.id) cost = Math.max(cost, RA.levels[e.level].station * RA.modes[k.mode].costFactor);
      }
      return cost;
    }
    trainsFor(l, st) { return l.periods ? Math.max(...l.periods.trains) : RA.timetable(this, l, st).trains; }
    carsNeeded(pick) {
      const need = {};
      for (const l of this.lines) {
        const st = pick(l);
        if (st.length > 1) need[l.mode] = (need[l.mode] || 0) + this.trainsFor(l, st) * l.cars;
      }
      return need;
    }
    fleetShortfall(pick) {
      const need = this.carsNeeded(pick);
      return Object.keys(need).reduce((a, m) => a + Math.max(0, need[m] - (this.fleet[m] || 0)) * RA.modes[m].carCost, 0);
    }
    buyFleet(pick) { const need = this.carsNeeded(pick); for (const m in need) this.fleet[m] = Math.max(this.fleet[m] || 0, need[m]); }
    pay(cost) {
      if (this.mode === 'normal') { if (cost > 0 && cost > this.cash) return false; this.cash -= cost; }
      this.today.construction += cost;
      return true;
    }

    endDay() {
      if (this.mode === 'normal') { const i = this.loan * RA.balance.loanRatePerDay; this.cash -= i; this.today.interest = i; }
      this.history.push(this.today);
      if (this.history.length > 365) this.history.shift();
      this.today = emptyDay();
      this.checkGoals();
      this.events.emit('day');
    }
    checkGoals() {
      const riders = this.result ? this.result.riders : 0;
      while (this.goal < RA.goals.length && riders >= RA.goals[this.goal]) {
        this.events.emit('notice', '目標達成: 1日 ' + RA.num(RA.goals[this.goal]) + ' 人');
        this.goal++;
      }
      for (const a of RA.achievements) if (!this.achieved[a.id] && a.test(this)) {
        this.achieved[a.id] = RA.clock(this.time).day;
        this.events.emit('notice', '実績: ' + a.name);
      }
    }

    // --- 保存
    toJSON() { return { format: 'rail-atlas', version: 1, ...Object.fromEntries(SAVED.map((k) => [k, this[k]])) }; }
    static fromJSON(d) {
      if (!d || d.format !== 'rail-atlas' || d.version !== 1) throw new Error('このゲームのセーブデータではありません');
      const g = new RA.Game();
      for (const k of SAVED) { if (d[k] === undefined && k in DEFAULTS) d[k] = Array.isArray(DEFAULTS[k]) ? [] : DEFAULTS[k]; if (d[k] === undefined) throw new Error('セーブデータが壊れています(' + k + ')'); g[k] = d[k]; }
      const ids = new Set(g.stations.map((s) => s.id));
      for (const e of Object.values(g.edges)) {
        if (e.rails && !(Array.isArray(e.rails) && e.rails.length === (e.tracks || 2) && e.rails.every((r) => r && typeof r === 'object'))) delete e.rails;
        if (!RA.levels[e.level] || (e.tracks !== undefined && !(e.tracks >= 1 && e.tracks <= 16)) || (e.cross && !Array.isArray(e.cross)) || (e.vmax !== undefined && !(e.vmax >= 25 && e.vmax <= 400)) || (e.rad && !(Array.isArray(e.rad) && e.via && e.rad.length === e.via.length && e.rad.every((v) => v >= 0))) || (e.via && !e.via.every((v) => v.length === 2 && v.every(Number.isFinite)))) throw new Error("セーブデータが壊れています(線路)");
      }
      for (const l of g.lines) {
        if (!RA.modes[l.mode] || ![...l.stops, ...l.builtStops].every((x) => ids.has(x))) throw new Error('セーブデータが壊れています(路線)');
        for (const p of [l.periods, l.weekend]) if (p && ![p.headway, p.trains].every((a) => Array.isArray(a) && a.length === 5 && a.every(Number.isFinite))) throw new Error('セーブデータが壊れています(ダイヤ)');
        if (!/^#[0-9a-f]{6}$/i.test(l.color)) l.color = RA.lineColors[0];
      }
      if (g.extra && g.extra.source === 'Trainsworld' && !g.extra.platforms) { RA.fixPlatforms(g); g.extra = { ...g.extra, platforms: 2 }; }
      return g;
    }
  };
})(window.RA = window.RA || {});
