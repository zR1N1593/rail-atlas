// 運行: 所要時間、必要編成数、ある時刻の列車位置。列車は時刻から直接計算する(個別の状態を持たない)。
(function (RA) {
  // 時間帯の番号(0朝 1日中 2夕方 3夜 4深夜)と、休日か。1日目は月曜日
  RA.periodAt = (min) => { const h = min % 1440 / 60; return RA.PERIODS.findIndex((p) => (h >= p.from && h < p.to) || (h + 24 >= p.from && h + 24 < p.to)); };
  RA.isWeekend = (min) => Math.floor(min / 1440) % 7 >= 5;
  RA.dateOf = (min) => { const d = new Date(2025, 0, 27 + Math.floor(min / 1440)); return `${d.getMonth() + 1}月${d.getDate()}日(${'日月火水木金土'[d.getDay()]})`; };
  // その時刻の運転間隔(分)。0 は運転なし
  RA.headwayNow = (line, min) => { const p = line.periods; if (!p) return RA.inService(min) ? line.headway : 0; return (line.weekend && RA.isWeekend(min) ? line.weekend : p).headway[RA.periodAt(min)]; };
  RA.peakHeadway = (line) => (line.periods ? Math.min(...line.periods.headway.filter(Boolean), 90) : line.headway);
  // 利用者が感じる平均の間隔(時間帯ごとの利用の多さで重みをつける)
  RA.meanHeadway = (line) => { if (!line.periods) return line.headway; return RA.hourShare().reduce((a, w, h) => a + w * (line.periods.headway[RA.periodAt(h * 60 + 1)] || 60), 0); };
  RA.service = (tt, headway) => { const perDir = tt.loop ? Math.max(1, Math.round(tt.oneWay / headway)) : 0, trains = tt.loop ? perDir * (tt.single ? 1 : 2) : Math.max(1, Math.ceil(tt.oneWay * 2 / headway)); return { ...tt, perDir, trains, headway, lap: tt.loop ? tt.oneWay : trains * headway }; };
  RA.timetable = function (game, line, stops) {
    // 区間の所要時間は、線形と区間の最高速度から求める(speed.js)
    const mode = RA.modes[line.mode], run = RA.lineSpeeds(game, line, stops).at, at = [0], pass = new Set(line.pass || []), dw = stops.map((s, i) => (i && i < stops.length - 1 && pass.has(s) ? 0 : mode.dwell)); // 通過駅は停車時間なし
    for (let i = 1; i < stops.length; i++) {
      at.push(at[i - 1] + dw[i - 1] + run[i] - run[i - 1]);
    }
    const oneWay = at[at.length - 1] + mode.dwell, tt = { at, oneWay, loop: RA.isLoop(stops), single: !!line.oneWay && RA.isLoop(stops), dwell: mode.dwell, dw }, h = RA.peakHeadway(line);
    if (tt.loop) { const perDir = Math.ceil(oneWay / h); return { ...tt, perDir, trains: perDir * (tt.single ? 1 : 2), lap: perDir * h }; }
    const trains = Math.max(1, Math.ceil(oneWay * 2 / h));
    return { ...tt, perDir: 0, trains, lap: trains * h };
  };
  RA.inService = (min) => min % 1440 >= RA.balance.serviceStart * 60 && min % 1440 < RA.balance.serviceEnd * 60;
  // → [{seg, t, dir}] seg番目の区間を t(0..1) まで進んだ位置
  RA.trainPositions = function (tt, headway, min) {
    const out = [];
    if (!headway) return out;
    const locate = (phase, dir) => {
      if (phase >= tt.oneWay) phase = tt.oneWay - 1e-6; // 折返し待ち
      const n = tt.at.length;
      if (dir < 0) phase = tt.oneWay - phase;
      for (let i = 0; i < n - 1; i++) {
        if (phase <= tt.at[i + 1] + (dir < 0 ? tt.dw[i + 1] : 0) || i === n - 2) {
          const from = tt.at[i] + tt.dw[i], to = tt.at[i + 1];
          return { seg: i, t: RA.clamp((phase - from) / (to - from), 0, 1), dir };
        }
      }
    };
    for (let k = 0; k < tt.trains; k++) {
      if (tt.loop) {
        const dir = k < tt.perDir ? 1 : -1;
        out.push(locate((min + (k % tt.perDir) * tt.lap / tt.perDir) % tt.lap, dir));
      } else {
        const phase = (min + k * headway) % tt.lap, half = tt.lap / 2;
        out.push(phase < half ? locate(phase, 1) : locate(phase - half, -1));
      }
    }
    return out;
  };
})(window.RA = window.RA || {});
