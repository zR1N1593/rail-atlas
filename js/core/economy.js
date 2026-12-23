// お金: 建設費の見積もり、維持費、時間経過による収支。
(function (RA) {
  // 設計図(未着工のもの)の費用明細
  RA.estimate = function (game) {
    const items = { track: 0, stations: 0, trains: 0 }, count = { km: 0, stations: 0, cars: 0 };
    for (const [key, e] of Object.entries(game.edges)) {
      if (e.built) continue;
      const { a, b, mode } = RA.parseEdge(key), km = game.edgeKm(a, b, mode);
      items.track += km * RA.levels[e.level].perKm * RA.modes[mode].costFactor * (0.3 + 0.35 * (e.tracks || 2)) + (e.cross || []).length * 2; // 本数で費用が変わる。渡り線は1か所2億円
      count.km += km;
    }
    for (const s of game.stations) {
      if (s.built) continue;
      items.stations += game.stationCost(s); count.stations++;
    }
    const need = game.carsNeeded((l) => l.stops);
    for (const m in need) {
      const buy = Math.max(0, need[m] - (game.fleet[m] || 0));
      items.trains += buy * RA.modes[m].carCost; count.cars += buy;
    }
    return { items, count, total: items.track + items.stations + items.trains };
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
    res.upkeepParts = { track: track * scale, stations: game.stations.filter((s) => s.built).length * B.stationUpkeep * scale, trains: trains * scale };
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
