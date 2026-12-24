// お金: 建設費の見積もり、維持費、時間経過による収支。
(function (RA) {
  // 線路1区間の建設費。本数と高さで費用が変わる。渡り線は1か所2億円
  RA.trackCost = function (game, key) { const e = game.edges[key], { a, b, mode } = RA.parseEdge(key), deep = e.lv ? Math.max(0, Math.abs(RA.mainLevel(e)) - 1) : 0; return game.edgeKm(a, b, mode) * RA.levels[e.level].perKm * RA.modes[mode].costFactor * (1 + 0.4 * deep) * (0.3 + 0.35 * (e.tracks || 2)) + (e.cross || []).length * 2; };
  // 着工するもの。part = { keys, stations, lines } なら、その分と、つながる駅だけ。外したもの(off)と、線路がそろわない路線は入れない
  RA.buildPlan = function (game, part = null) {
    const E = game.edges, keys = new Set(), stations = new Set(), add = (k) => { if (E[k] && !E[k].built && !E[k].off) keys.add(k); }; let pick = part && new Set(part.lines);
    if (part) { part.keys.forEach(add); for (const l of game.lines) if (pick.has(l.id)) game.edgeKeys(l.stops, l.mode).forEach(add); } else Object.keys(E).forEach(add);
    const st = part ? new Set([...part.stations, ...game.lines.filter((l) => pick.has(l.id)).flatMap((l) => l.stops)]) : null; for (const k of keys) { const q = RA.parseEdge(k); for (const id of [q.a, q.b]) { const s = game.station(id); if (s && s.node && !s.built) stations.add(id); } }
    for (const s of game.stations) if (!s.built && !s.off && (!st || st.has(s.id))) stations.add(s.id);
    const okS = (id) => { const s = game.station(id); return s.built || stations.has(id); }, okE = (k) => E[k] && (E[k].built || keys.has(k)), lines = game.lines.filter((l) => l.stops.join() !== l.builtStops.join() && (!part || pick.has(l.id)) && l.stops.every(okS) && game.edgeKeys(l.stops, l.mode).every(okE));
    return { keys, stations, lines, links: part ? [] : (game.links || []).filter((x) => !x.built), halls: part ? [] : (game.halls || []).filter((x) => !x.built) };
  };
  // 設計図(未着工のもの)の費用明細
  RA.estimate = function (game, part = null) {
    const items = { track: 0, stations: 0, trains: 0, extra: 0 }, count = { km: 0, stations: 0, cars: 0, extra: 0 }, P = RA.buildPlan(game, part), open = new Set(P.lines);
    for (const key of P.keys) { const { a, b, mode } = RA.parseEdge(key); items.track += RA.trackCost(game, key); count.km += game.edgeKm(a, b, mode); }
    for (const id of P.stations) { const s = game.station(id); if (s.node) continue; items.stations += game.stationCost(s); count.stations++; }
    for (const x of P.links) { items.extra += RA.linkCost(game, x); count.extra++; } for (const h of P.halls) { items.extra += RA.hallCost(h); count.extra++; }
    const need = game.carsNeeded((l) => (open.has(l) ? l.stops : l.builtStops));
    for (const m in need) {
      const buy = Math.max(0, need[m] - (game.fleet[m] || 0));
      items.trains += buy * RA.modes[m].carCost; count.cars += buy;
    }
    return { items, count, total: items.track + items.stations + items.trains + items.extra, lines: P.lines.length, waiting: game.lines.filter((l) => l.stops.join() !== l.builtStops.join() && !open.has(l)).length };
  };
  RA.applyUpkeep = function (game, res) {
    const B = RA.balance, scale = B.moneyScale;
    let track = 0;
    for (const [key, e] of Object.entries(game.edges)) {
      if (!e.built) continue;
      const { a, b, mode } = RA.parseEdge(key);
      track += game.edgeKm(a, b, mode) * B.trackUpkeepPerKm;
    }
    let trains = 0;
    for (const l of game.lines) if (l.builtStops.length > 1) trains += game.trainsFor(l, l.builtStops) * l.cars * RA.modes[l.mode].upkeepCar * RA.trainUpkeep(l);
    res.revenue *= scale;
    for (const id in res.lines) res.lines[id].revenue *= scale;
    res.upkeepParts = { track: track * scale, stations: game.stations.filter((s) => s.built && !s.node).length * B.stationUpkeep * scale, trains: trains * scale };
    res.upkeep = res.upkeepParts.track + res.upkeepParts.stations + res.upkeepParts.trains;
    res.profit = res.revenue - res.upkeep;
  };
  // 時間を進める。1日の収入は時間帯別に入る。
  RA.advance = function (game, minutes) {
    const H = RA.hourShare();
    while (minutes > 1e-9) {
      const hour = Math.floor(game.time % 1440 / 60);
      const left = 60 - game.time % 60, dt = Math.min(minutes, left);
      const r = game.result, today = game.today;
      if (r) {
        const inc = r.revenue * H[hour] * dt / 60, out = r.upkeep * dt / 1440;
        today.riders += r.riders * H[hour] * dt / 60;
        today.revenue += inc; today.upkeep += out;
        if (game.mode === 'normal') game.cash += inc - out;
      }
      game.time = dt === left ? Math.round((game.time + dt) / 60) * 60 : game.time + dt;
      minutes -= dt;
      if (dt === left && game.time % 1440 === 0) game.endDay();
    }
  };
})(window.RA = window.RA || {});
